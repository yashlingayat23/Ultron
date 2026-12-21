import type { MemoryItem } from "./types";

export const CHAT_BYTES = 64_000;
export const BACKUP_BYTES = 2_000_000;
const encoder = new TextEncoder();

export function serializeChat(input: {
  message: string;
  currentTimeIso: string;
  timeZone: string;
  history: {role: string; content: string}[];
  relevantMemories: MemoryItem[];
}) {
  const history = [...input.history];
  const relevantMemories = [...input.relevantMemories];
  // Keep the current message intact. Drop lowest-ranked facts and oldest turns first.
  for (;;) {
    const body = JSON.stringify({...input, history, relevantMemories});
    if (encoder.encode(body).length <= CHAT_BYTES) return body;
    if (relevantMemories.length && (relevantMemories.length >= history.length || !history.length))
      relevantMemories.pop();
    else if (history.length) history.shift();
    else throw new Error("Message too large. Please shorten it.");
  }
}

export function validateBackup(value: unknown): asserts value is Pick<MemoryItem, "category" | "content" | "source">[] {
  if (!Array.isArray(value) || value.some(m =>
    typeof m?.content !== "string" || !m.content.trim() ||
    !["identity","goal","preference","person","task","meeting","other"].includes(m.category) ||
    !["manual","meeting","chat"].includes(m.source))) throw new Error("Invalid memory backup.");
  if (value.length > 5000 || encoder.encode(JSON.stringify({mode:"save",items:value})).length > BACKUP_BYTES)
    throw new Error("Memory limit reached. Export and remove some memories before adding more.");
}
