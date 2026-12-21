export type DesktopActionType =
  | "workday"
  | "inspect" | "screen" | "shortcut" | "click" | "scroll" | "brightness"
  | "project" | "organize" | "shortlist" | "photoshop" | "copy_word"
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

// Only a single explicitly named app can use the short launch path.
export function directOpenApp(raw: string): string | undefined {
  const text = stripWake(raw).replace(/[.!]+$/, "");
  const match = text.match(/^(?:open|launch) (?:the )?((?:google )?chrome|note ?pad|calc(?:ulator)?|paint|whats ?app)$/)
    || text.match(/^((?:google )?chrome|note ?pad|calc(?:ulator)?|paint|whats ?app) (?:kholo|khol do|open karo)$/);
  if (!match) return;
  const name = match[1].replace(/ /g, "");
  return name === "googlechrome" ? "chrome" : name === "calc" ? "calculator" : name;
}

export function parseDesktopCommand(raw: string): DesktopAction | null {
  const text = stripWake(raw).replace(/[.!]+$/, "");
  if (/^(?:explain (?:what['’]s on )?|describe |what['’]s on |what is on |analyze )(?:my |the )?screen\??$/.test(text)) return {type:"screen"};
  if (!text || /[?？]/.test(raw) || /\b(do not|don['’]?t|never|not|mat|nahi|nahin|avoid|without|should|would|could|why|what|how|when|if|explain)\b/.test(text)) return null;
  if (/^start (?:my |the )?workday$/.test(text)) return {type:"workday"};
  const dictation = raw.replace(/^\s*(?:(?:hey\s+)?ultron[,\s]+)?(?:please\s+)?(?:type(?:\s+karo)?|likho)\s+/i, "");
  if (raw !== dictation && dictation.trim()) return {type:"type_text", text:dictation.trim()};
  if (/^write\b/.test(text)) return null;
  if (/^(list|read|show)( the)? (screen controls|visible buttons|screen buttons)$/.test(text)) return {type:"inspect"};
  if (/^copy (this|selection) (and |then )?paste (it )?(in|into|to) (microsoft )?word$/.test(text)) return {type:"copy_word"};
  if (/^(open|launch|start) (adobe )?photoshop( and create a new document)?$/.test(text))
    return {type:"photoshop",key:text.endsWith("document")?"new":"open"};
  if (/^(open|run|start) (my |the )?project( in (vs code|visual studio code))?( and run it)?$/.test(text))
    return {type:"project",key:text.startsWith("open") && !text.endsWith("run it")?"open":"run"};
  if (/^(organize|organise|sort) (my |the )?downloads( folder)?$/.test(text)) return {type:"organize",key:"sort"};
  if (/^undo (downloads |last )?(organization|organisation|sort)$/.test(text)) return {type:"organize",key:"undo"};
  const level = text.match(/^(?:set )?(?:my |screen )?brightness (?:to )?(\d{1,3})(?:%| percent)?$/);
  if (level && +level[1]>=5 && +level[1]<=100) return {type:"brightness",key:level[1]};
  const list = text.match(/^(?:shortlist (.+)|(?:search for|find) (.+?) and shortlist (?:them|results|the results))$/);
  if (list) return {type:"shortlist",query:list[1]||list[2]};
  const checkbox=text.match(/^(?:enable|disable|turn on|turn off) (?:the )?([^?!.,;]{1,80})$/);
  if(checkbox && !/\b(and|then|except|instead)\b/.test(checkbox[1]))return {type:"click",key:checkbox[1]};
  const click = text.match(/^click (?:on )?(?:the )?(.{1,80}?)(?: button)?$/);
  if (click && !/\b(and|then)\b/.test(click[1])) return {type:"click",key:click[1]};
  if (/^scroll (up|down)$/.test(text)) return {type:"scroll",key:text.slice(7)};
  const shortcut = text.match(/^(?:press |go )?(copy|paste|select all|undo|redo|save|new document|find|next tab|previous tab|back|forward|refresh|escape|tab|enter|page up|page down)$/);
  if (shortcut) return {type:"shortcut",key:shortcut[1]};
  if (/^youtube (kholo|khol do|open karo)$/.test(text)) return {type:"open_url", url:"https://www.youtube.com"};
  if (!/^(?:open|start|launch|run|close|exit|quit|kill|go to|visit|search|google|look up|play|find|youtube|new|naya|lock|mute|unmute|pause|resume|volume|increase|decrease|next|previous|awaaz|agla|pichla|gaana|kholo|chrome|notepad|calculator)\b/.test(text)
      && !/(?:kholo|khol do|karo|kar do|chalao|badhao|roko|lagao)$/.test(text)) return null;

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
    case "workday": return "Open approved workday workspace";
    case "screen": return "Explain the selected window with Gemini";
    case "inspect": return "List visible controls";
    case "click": return "Click " + action.key;
    case "scroll": return "Scroll " + action.key;
    case "shortcut": return "Keyboard shortcut · " + action.key;
    case "copy_word": return "Copy selection into a new Word document";
    case "brightness": return "Set brightness to " + action.key + "%";
    case "organize": return action.key === "undo" ? "Undo Downloads organization" : "Organize Downloads";
    case "project": return action.key === "run" ? "Run trusted project and open VS Code" : "Open project in VS Code";
    case "shortlist": return "Shortlist public results for " + action.query;
    case "photoshop": return action.key === "new" ? "New Photoshop document" : "Open Photoshop";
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

export function parseDesktopSteps(text: string): DesktopAction[] {
  const clean = stripWake(text).replace(/[.!]+$/, "");
  if (/^open .*?(?:,| and )/.test(clean) && !/\b(project|photoshop|then)\b/.test(clean)) {
    const names = clean.slice(5).split(/,\s*(?:and )?|\s+and\s+/);
    if (names.length > 5 || names.some(name=>!name || /\b(open|close|run|quit|delete|don't|never|not)\b/.test(name))) return [];
    const apps = names.map(name=>parseDesktopCommand("open "+name));
    return apps.every(a=>a?.type==="open_app" || a?.type==="photoshop") ? apps as DesktopAction[] : [];
  }
  if (/^copy (this|selection) then paste/.test(clean)) {
    const copy = parseDesktopCommand(clean);
    return copy?.type === "copy_word" ? [copy] : [];
  }
  const parts = /^(type|likho|search|google)\s/i.test(text) ? [text] :
    text.split(/\s+(?:and then|then|phir|aur phir)\s+/i);
  if (parts.length > 5) return [];
  const steps = parts.map(parseDesktopCommand);
  if (steps.some(step => !step)) return [];
  return steps as DesktopAction[];
}
