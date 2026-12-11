"use client";

/**
 * Desktop automation client.
 * Talks to the local ULTRON Desktop Agent (desktop-agent/ultron-agent.mjs) on 127.0.0.1.
 * Includes an instant regex "fast path" so common voice commands never wait on the LLM.
 */

export type DesktopActionType =
  | "open_app"
  | "close_app"
  | "new_tab"
  | "new_window"
  | "open_url"
  | "google_search"
  | "youtube_search"
  | "open_folder"
  | "type_text"
  | "media"
  | "lock_screen";

export interface DesktopAction {
  type: DesktopActionType;
  app?: string;
  url?: string;
  query?: string;
  text?: string;
  folder?: string;
  key?: string;
}

export interface DesktopLinkSettings {
  url: string;
  token: string;
}

export interface DesktopActionResult {
  ok: boolean;
  message: string;
  action: DesktopAction;
}

const SETTINGS_KEY = "ultron_desktop_link_v1";
export const DEFAULT_AGENT_URL = "http://127.0.0.1:47823";

export function normalizeAgentUrl(raw?: string): string {
  const cleaned = (raw || "").trim().replace(/[./\s]+$/, "");
  if (!cleaned) return DEFAULT_AGENT_URL;
  const withProto = /^https?:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname) return DEFAULT_AGENT_URL;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return DEFAULT_AGENT_URL;
  }
}

export function getDesktopLink(): DesktopLinkSettings {
  if (typeof window === "undefined") return { url: DEFAULT_AGENT_URL, token: "" };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DesktopLinkSettings>;
      return {
        url: normalizeAgentUrl(parsed.url),
        token: parsed.token?.trim() || "",
      };
    }
  } catch {
    // ignore
  }
  return { url: DEFAULT_AGENT_URL, token: "" };
}

export function saveDesktopLink(settings: DesktopLinkSettings): void {
  window.localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      url: normalizeAgentUrl(settings.url),
      token: settings.token.trim(),
    })
  );
  window.dispatchEvent(new Event("ultron-desktop-link-changed"));
}

export async function pingDesktopAgent(
  settings = getDesktopLink()
): Promise<{ online: boolean; paired: boolean; platform?: string }> {
  try {
    const res = await fetch(`${settings.url}/health`, {
      headers: settings.token ? { "X-Ultron-Token": settings.token } : {},
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return { online: false, paired: false };
    const data = (await res.json()) as { paired?: boolean; platform?: string };
    return { online: true, paired: Boolean(data.paired), platform: data.platform };
  } catch {
    return { online: false, paired: false };
  }
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function isLoopbackUrl(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(url);
}

export async function autoPairDesktopAgent(
  url = getDesktopLink().url
): Promise<{ online: boolean; paired: boolean; platform?: string }> {
  const current = getDesktopLink();
  const normalized = normalizeAgentUrl(url);

  // On a phone, 127.0.0.1 points to the phone itself, not the laptop
  if (isMobileBrowser() && isLoopbackUrl(normalized)) {
    return { online: false, paired: false };
  }

  const candidates = Array.from(new Set([normalized, DEFAULT_AGENT_URL]));

  for (const targetUrl of candidates) {
    const status = await pingDesktopAgent({ url: targetUrl, token: current.token });
    if (status.online && status.paired) {
      if (targetUrl !== current.url) {
        saveDesktopLink({ url: targetUrl, token: current.token });
      }
      return status;
    }
    if (!status.online) continue;

    try {
      const res = await fetch(`${targetUrl}/pair`, {
        method: "POST",
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) return { online: true, paired: false };
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        platform?: string;
      };
      if (data.ok && data.token) {
        saveDesktopLink({ url: targetUrl, token: data.token });
        return { online: true, paired: true, platform: data.platform };
      }
    } catch {
      // try next candidate
    }
    return { online: true, paired: false };
  }

  return { online: false, paired: false };
}

function tryBrowserFallback(action: DesktopAction): DesktopActionResult | null {
  if (typeof window === "undefined") return null;
  let targetUrl: string | null = null;
  let msg = "";

  if (action.type === "google_search" && action.query) {
    targetUrl = `https://www.google.com/search?q=${encodeURIComponent(action.query)}`;
    msg = `Opened Google search for "${action.query}" in a new tab.`;
  } else if (action.type === "youtube_search" && action.query) {
    targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(action.query)}`;
    msg = `Opened YouTube search for "${action.query}" in a new tab.`;
  } else if (action.type === "open_url" && action.url) {
    targetUrl = action.url.startsWith("http") ? action.url : `https://${action.url}`;
    msg = `Opened ${targetUrl} in a new tab.`;
  } else if (action.type === "new_tab") {
    targetUrl = action.url
      ? action.url.startsWith("http")
        ? action.url
        : `https://${action.url}`
      : "https://www.google.com";
    msg = "Opened a new browser tab.";
  } else if (
    isMobileBrowser() &&
    action.type === "open_app" &&
    action.app === "chrome"
  ) {
    targetUrl = "https://www.google.com";
    msg = "Opened a new Chrome tab on mobile.";
  }

  if (!targetUrl) return null;
  window.open(targetUrl, "_blank", "noopener,noreferrer");
  return { ok: true, action, message: msg };
}

export async function runDesktopAction(
  action: DesktopAction
): Promise<DesktopActionResult> {
  let settings = getDesktopLink();

  const onMobileLoopback = isMobileBrowser() && isLoopbackUrl(settings.url);

  if (onMobileLoopback) {
    const fallback = tryBrowserFallback(action);
    if (fallback) return fallback;
    return {
      ok: false,
      action,
      message: `You're on mobile, Boss — desktop actions (${describeDesktopAction(
        action
      )}) only run on your Windows laptop unless you add a remote tunnel URL in Link Laptop.`,
    };
  }

  if (!settings.token) {
    const paired = await autoPairDesktopAgent(settings.url);
    if (paired.paired) {
      settings = getDesktopLink();
    }
  }

  const isRemoteHttps =
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    settings.url.startsWith("http://");

  const offlineHint = isRemoteHttps
    ? "Can't reach the laptop agent from this HTTPS page. Make sure `npm run agent:install` ran, then allow 'Local network access' in your browser's site permissions (icon left of URL) or lower Brave Shields."
    : "I can't reach your laptop agent, Boss. Run `npm run agent:install` once so it stays active automatically.";

  if (!settings.token) {
    const fallback = tryBrowserFallback(action);
    if (fallback) return fallback;
    return {
      ok: false,
      action,
      message: offlineHint,
    };
  }

  const postAction = async (token: string) =>
    fetch(`${settings.url}/action`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Ultron-Token": token,
      },
      body: JSON.stringify(action),
      signal: AbortSignal.timeout(6000),
    });

  try {
    let res = await postAction(settings.token);
    if (res.status === 401) {
      const rePaired = await autoPairDesktopAgent(settings.url);
      if (rePaired.paired) {
        settings = getDesktopLink();
        res = await postAction(settings.token);
      }
    }
    const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, action, message: data.error || "Desktop agent refused the command." };
    }
    return { ok: true, action, message: data.message || "Done." };
  } catch {
    const fallback = tryBrowserFallback(action);
    if (fallback) return fallback;
    return {
      ok: false,
      action,
      message: offlineHint,
    };
  }
}

// ---------- Fast-path natural language parser (English + Hinglish) ----------

const APP_ALIASES: Array<[RegExp, string]> = [
  [/\b(google\s+)?chrome\b|\bbrowser\b/, "chrome"],
  [/\bnote\s?pad\b/, "notepad"],
  [/\bcalculator\b|\bcalc\b/, "calculator"],
  [/\b(file\s+)?explorer\b|\bmy\s+files\b|\bfiles\b/, "explorer"],
  [/\bpaint\b/, "paint"],
  [/\b(vs\s?code|visual\s+studio\s+code|code\s+editor)\b/, "vscode"],
  [/\bedge\b/, "edge"],
  [/\bsettings\b/, "settings"],
  [/\btask\s?manager\b/, "taskmanager"],
  [/\b(terminal|command\s+prompt|cmd)\b/, "terminal"],
  [/\bspotify\b/, "spotify"],
  [/\bwhats\s?app\b/, "whatsapp"],
  [/\b(ms\s+)?word\b/, "word"],
  [/\bexcel\b/, "excel"],
  [/\bpower\s?point\b|\bppt\b/, "powerpoint"],
  [/\bcamera\b/, "camera"],
];

const FOLDER_ALIASES: Array<[RegExp, string]> = [
  [/\bdownloads?\b/, "downloads"],
  [/\bdocuments?\b/, "documents"],
  [/\bdesktop\s+folder\b/, "desktop"],
  [/\bpictures?\b|\bphotos?\b/, "pictures"],
  [/\bmusic\b/, "music"],
  [/\bvideos?\s+folder\b/, "videos"],
];

const OPEN_VERBS =
  /\b(open|launch|start|run|kholo|khol\s+do|khol|chalu\s+karo|chalao|open\s+karo|start\s+karo)\b/;
const CLOSE_VERBS = /\b(close|quit|exit|kill|band\s+karo|band\s+kar\s+do|bandh\s+karo)\b/;

function stripWake(text: string): string {
  return text
    .toLowerCase()
    .replace(/^\s*(hey|hi|ok|okay)?\s*(ultron|altron|oltron|eltron|electron)[,\s:.-]*/i, "")
    .replace(/\b(please|pls|plz|boss|zara|jaldi)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseDesktopCommand(raw: string): DesktopAction | null {
  const text = stripWake(raw);
  if (!text) return null;

  // Google search: "search for X on google", "google X", "X google pe search karo"
  const looksLikeOpen = /^google\s/.test(text) && OPEN_VERBS.test(text);
  let m = looksLikeOpen
    ? null
    : text.match(/^(?:search|google|look\s+up)\s+(?:for\s+)?(.+?)(?:\s+on\s+google)?$/) ||
      text.match(/^(.+?)\s+(?:google\s+(?:pe|par|me|mein)\s+)?(?:search|dhundo|dhoondo)\s*(?:karo|kar\s+do)?$/);
  if (m && !/\byoutube\b/.test(text)) {
    const q = m[1].replace(/\s+on\s+google$/, "").replace(/^google\s+/, "").trim();
    if (q && !/^(on|in)$/.test(q)) return { type: "google_search", query: q };
  }

  // YouTube search
  m =
    text.match(/(?:search|play|find)\s+(?:for\s+)?(.+?)\s+on\s+youtube$/) ||
    text.match(/^youtube\s+(?:pe|par|me|mein|on)?\s*(.+?)(?:\s+(?:search|chalao|lagao)\s*(?:karo)?)?$/) ||
    text.match(/^(.+?)\s+youtube\s+(?:pe|par|me|mein)\s+(?:search|chalao|lagao|dhundo)\s*(?:karo)?$/);
  if (m && m[1]?.trim()) return { type: "youtube_search", query: m[1].trim() };

  // New tab / window
  if (/\bnew\s+tab\b|\bnaya\s+tab\b/.test(text)) {
    const urlMatch = text.match(/\b([a-z0-9-]+\.(?:com|in|org|net|io|dev|ai|app|co)(?:\/\S*)?)\b/);
    return { type: "new_tab", url: urlMatch?.[1] };
  }
  if (/\bnew\s+(chrome\s+)?window\b|\bnaya\s+window\b/.test(text)) return { type: "new_window" };

  // Open website: "open youtube.com", "go to github.com", "open youtube"
  const siteMatch = text.match(
    /\b(?:open|go\s+to|visit|kholo)\s+([a-z0-9-]+\.(?:com|in|org|net|io|dev|ai|app|co)(?:\/\S*)?)/
  );
  if (siteMatch) return { type: "open_url", url: siteMatch[1] };
  const knownSites: Record<string, string> = {
    youtube: "https://www.youtube.com",
    gmail: "https://mail.google.com",
    github: "https://github.com",
    linkedin: "https://www.linkedin.com",
    instagram: "https://www.instagram.com",
    "google calendar": "https://calendar.google.com",
    "google drive": "https://drive.google.com",
    chatgpt: "https://chat.openai.com",
    netflix: "https://www.netflix.com",
  };
  if (OPEN_VERBS.test(text)) {
    for (const [name, url] of Object.entries(knownSites)) {
      if (new RegExp(`\\b${name}\\b`).test(text)) return { type: "open_url", url };
    }
  }

  // Type text: "type hello world", "likho hello world"
  m = text.match(/^(?:type|write|likho|type\s+karo)\s+(.+)$/);
  if (m) return { type: "type_text", text: raw.replace(/^.*?\b(type|write|likho)\b\s*/i, "").trim() };

  // Media / volume / lock
  if (/\b(volume\s+up|increase\s+volume|awaaz\s+badhao|volume\s+badhao)\b/.test(text))
    return { type: "media", key: "volume_up" };
  if (/\b(volume\s+down|decrease\s+volume|awaaz\s+kam\s+karo|volume\s+kam)\b/.test(text))
    return { type: "media", key: "volume_down" };
  if (/\b(mute|unmute)\b/.test(text)) return { type: "media", key: "mute" };
  if (/\b(next\s+(song|track)|agla\s+gaana)\b/.test(text)) return { type: "media", key: "next" };
  if (/\b(previous\s+(song|track)|pichla\s+gaana)\b/.test(text)) return { type: "media", key: "previous" };
  if (/\b(pause|resume|play\s+music|gaana\s+(chalao|roko))\b/.test(text))
    return { type: "media", key: "play_pause" };
  if (/\b(lock\s+(my\s+)?(screen|laptop|computer|pc)|laptop\s+lock\s+karo)\b/.test(text))
    return { type: "lock_screen" };

  // Folders
  if (OPEN_VERBS.test(text)) {
    for (const [re, folder] of FOLDER_ALIASES) {
      if (re.test(text)) return { type: "open_folder", folder };
    }
  }

  // Close apps
  if (CLOSE_VERBS.test(text)) {
    for (const [re, app] of APP_ALIASES) {
      if (re.test(text)) return { type: "close_app", app };
    }
  }

  // Open apps
  if (OPEN_VERBS.test(text) || /^(chrome|notepad|calculator)$/.test(text)) {
    for (const [re, app] of APP_ALIASES) {
      if (re.test(text)) return { type: "open_app", app };
    }
  }

  return null;
}

export function describeDesktopAction(action: DesktopAction): string {
  switch (action.type) {
    case "open_app":
      return `Opening ${action.app}`;
    case "close_app":
      return `Closing ${action.app}`;
    case "new_tab":
      return "New Chrome tab";
    case "new_window":
      return "New Chrome window";
    case "open_url":
      return `Opening ${action.url}`;
    case "google_search":
      return `Google: ${action.query}`;
    case "youtube_search":
      return `YouTube: ${action.query}`;
    case "open_folder":
      return `Opening ${action.folder}`;
    case "type_text":
      return "Typing text";
    case "media":
      return `Media: ${action.key}`;
    case "lock_screen":
      return "Locking screen";
  }
}
