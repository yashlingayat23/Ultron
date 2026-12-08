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

export function getDesktopLink(): DesktopLinkSettings {
  if (typeof window === "undefined") return { url: DEFAULT_AGENT_URL, token: "" };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DesktopLinkSettings>;
      return {
        url: parsed.url?.trim() || DEFAULT_AGENT_URL,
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
    JSON.stringify({ url: settings.url.trim(), token: settings.token.trim() })
  );
  window.dispatchEvent(new Event("ultron-desktop-link-changed"));
}

export async function pingDesktopAgent(
  settings = getDesktopLink()
): Promise<{ online: boolean; paired: boolean; platform?: string }> {
  try {
    const res = await fetch(`${settings.url}/health`, {
      headers: settings.token ? { "X-Ultron-Token": settings.token } : {},
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return { online: false, paired: false };
    const data = (await res.json()) as { paired?: boolean; platform?: string };
    return { online: true, paired: Boolean(data.paired), platform: data.platform };
  } catch {
    return { online: false, paired: false };
  }
}

export async function runDesktopAction(
  action: DesktopAction
): Promise<DesktopActionResult> {
  const settings = getDesktopLink();
  if (!settings.token) {
    return {
      ok: false,
      action,
      message:
        "Desktop Link isn't paired yet, Boss. Run `npm run agent` on your laptop and paste the token in Desktop Link.",
    };
  }
  try {
    const res = await fetch(`${settings.url}/action`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Ultron-Token": settings.token,
      },
      body: JSON.stringify(action),
      signal: AbortSignal.timeout(6000),
    });
    const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, action, message: data.error || "Desktop agent refused the command." };
    }
    return { ok: true, action, message: data.message || "Done." };
  } catch {
    return {
      ok: false,
      action,
      message:
        "I can't reach your laptop, Boss. Start the desktop agent with `npm run agent` (this only works on the laptop running it).",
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
