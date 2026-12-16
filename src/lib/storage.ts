import type {
  ChatMessage,
  MemoryCategory,
  MemoryItem,
  MemorySource,
  VoicePrefs,
  WatchlistStock,
} from "./types";

let profile = "";
let ownerProfile = false;
export function selectProfile(id: string, owner = false) {
  profile = id ? "ultron_" + id + "_" : "";
  ownerProfile = !!id && id !== "guest" && owner;
}
export function isSignedInProfile() { return !!profile && profile !== "ultron_guest_"; }
export function isOwnerProfile() { return ownerProfile; }
export function profileKey(key: string) { return profile + key; }

const KEYS = {
  memories: "ultron_memories_v1",
  chat: "ultron_chat_history_v1",
  watchlist: "ultron_watchlist_v1",
  voicePrefs: "ultron_voice_prefs_v1",
} as const;

export const DEFAULT_WATCHLIST: WatchlistStock[] = [
  { symbol: "NIFTY 50", name: "Nifty 50 Index", exchange: "NSE" },
  { symbol: "RELIANCE", name: "Reliance Industries", exchange: "NSE" },
  { symbol: "TCS", name: "Tata Consultancy Services", exchange: "NSE" },
  { symbol: "HDFCBANK", name: "HDFC Bank", exchange: "NSE" },
  { symbol: "NVDA", name: "NVIDIA Corp", exchange: "NASDAQ" },
];

export const DEFAULT_VOICE_PREFS: VoicePrefs = {
  speechLang: "en-IN",
  wakeWordEnabled: true,
  alwaysListen: false,
  autoSpeak: true,
};

function safeRead<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(profileKey(key));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(profileKey(key), JSON.stringify(value));
  } catch {
    window.dispatchEvent(new Event("ultron-storage-error"));
  }
}

export function getMemories(): MemoryItem[] {
  return safeRead<MemoryItem[]>(KEYS.memories, []);
}

export function saveMemories(items: MemoryItem[]): void {
  safeWrite(KEYS.memories, items);
  window.dispatchEvent(new Event("ultron-memory-change"));
}

export function addOrUpdateMemories(
  incoming: Array<{
    category: MemoryCategory;
    content: string;
    source?: MemorySource;
  }>
): MemoryItem[] {
  const existing = getMemories();
  const now = new Date().toISOString();
  const updated = [...existing];

  for (const item of incoming) {
    const cleaned = item.content.trim();
    if (!cleaned) continue;

    const normalized = cleaned.toLowerCase();
    const matchIndex = updated.findIndex(
      (m) => m.category === item.category && m.content.toLowerCase() === normalized
    );

    if (matchIndex >= 0) {
      updated[matchIndex] = {
        ...updated[matchIndex],
        content: cleaned,
        category: item.category,
        updatedAt: now,
      };
    } else {
      updated.unshift({
        id:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        category: item.category,
        content: cleaned,
        source: item.source ?? "chat",
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  saveMemories(updated);
  return updated;
}

export function editMemory(
  id: string,
  patch: Partial<Pick<MemoryItem, "content" | "category">>
): MemoryItem[] {
  const now = new Date().toISOString();
  const next = getMemories().map((m) =>
    m.id === id
      ? {
          ...m,
          ...patch,
          updatedAt: now,
        }
      : m
  );
  saveMemories(next);
  return next;
}

export function removeMemory(id: string): MemoryItem[] {
  const next = getMemories().filter((m) => m.id !== id);
  saveMemories(next);
  return next;
}

/**
 * Selects the most relevant memories for a query:
 * Always prioritizes core identity/goal/preference facts plus keyword matches and recent items.
 */
export function getRelevantMemories(query: string, limit = 15): MemoryItem[] {
  const all = getMemories();


  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);

  const scored = all.map((m, idx) => {
    let score = 0;
    const text = `${m.category} ${m.content}`.toLowerCase();
    if (m.category === "identity") score += 6;
    if (m.category === "goal" || m.category === "preference") score += 3;
    if (m.category === "task") score += 2;
    for (const token of tokens) {
      if (text.includes(token)) score += 5;
    }
    // Slight recency boost
    score += Math.max(0, 3 - idx * 0.15);
    return { m, score };
  });

  return scored.filter(x => x.score > 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.m);
}

export function getChatHistory(): ChatMessage[] {
  const history = safeRead<ChatMessage[]>(KEYS.chat, []);
  // Older clients persisted billing denials as assistant answers.
  return history.filter(m => !(m.role === "assistant" &&
    m.content === "Neural core alert, Boss: Cloud AI and cloud voice are available to the workspace owner only."));
}

export function saveChatHistory(messages: ChatMessage[]): void {
  // Keep latest 60 messages to keep storage crisp
  safeWrite(KEYS.chat, messages.slice(-60));
}

export function clearChatHistory(): void {
  safeWrite(KEYS.chat, []);
}

export function getWatchlist(): WatchlistStock[] {
  return safeRead<WatchlistStock[]>(KEYS.watchlist, DEFAULT_WATCHLIST);
}

export function saveWatchlist(stocks: WatchlistStock[]): void {
  safeWrite(KEYS.watchlist, stocks);
}

export function getVoicePrefs(): VoicePrefs {
  const stored = safeRead<Partial<VoicePrefs>>(KEYS.voicePrefs, DEFAULT_VOICE_PREFS);
  const handsFree = isOwnerProfile() && stored.voiceVersion !== 3;
  return {
    ...DEFAULT_VOICE_PREFS,
    ...stored,
    alwaysListen: handsFree || !!stored.alwaysListen,
    wakeWordEnabled: handsFree ? false : stored.wakeWordEnabled !== false,
  };
}

export function saveVoicePrefs(prefs: VoicePrefs): void {
  safeWrite(KEYS.voicePrefs, {...prefs, voiceVersion:3});
}

export function restoreMemories(value: unknown): MemoryItem[] {
  if (!Array.isArray(value) || value.length > 5000 || value.some(m =>
    !m || typeof m.content !== "string" || !m.content.trim() || m.content.length > 10000 ||
    !["identity","goal","preference","person","task","meeting","other"].includes(m.category) ||
    !["manual","meeting","chat"].includes(m.source))) throw new Error("Invalid memory backup.");
  return addOrUpdateMemories(value);
}

export function saveDraft(text: string) { safeWrite("meeting_draft",text); }
export function readDraft() { return safeRead("meeting_draft",""); }
export function archive<T>(key:string, value:T) {
  safeWrite(key, [value,...safeRead<T[]>(key,[])].slice(0,15));
}
export function historyFor<T>(key:string) { return safeRead<T[]>(key,[]); }
