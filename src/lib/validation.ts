import type { CalendarEventItem, CalendarIntent } from "./types";

export function matches(events: CalendarEventItem[], query: string) {
  const key = query.trim().toLowerCase();
  return key ? events.filter(e => e.summary.toLowerCase().includes(key) && e.etag) : [];
}

export function validIntent(value: unknown): value is CalendarIntent {
  if (!value || typeof value !== "object") return false;
  const i = value as CalendarIntent;
  if (!i.action || !["create","list","update","delete"].includes(i.action)) return false;
  if (Object.values(i).some(v => typeof v !== "string" || v.length > 500)) return false;
  for (const date of [i.startIso,i.endIso]) {
    if (date !== undefined && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(date) || !Number.isFinite(Date.parse(date)))) return false;
  }
  if (i.startIso && i.endIso && Date.parse(i.startIso) >= Date.parse(i.endIso)) return false;
  if (i.action === "list") return !!i.startIso === !!i.endIso;
  if (i.action === "create") return !!(i.title?.trim() && i.startIso && i.endIso);
  if (!(i.query || i.title)?.trim()) return false;
  return i.action === "delete" || !!(i.startIso || i.endIso || i.title || i.description);
}

export function wakeCommand(text: string) {
  return text.match(/^\s*(?:(?:hey|ok|okay|hi)\s+)?(?:ultron|altron|oltron)\b[,\s:.-]*(.*)$/i)?.[1]?.trim() ?? null;
}
