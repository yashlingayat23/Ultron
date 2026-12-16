import { protectedPost } from "@/lib/server/guard";
import { decryptJson } from "@/lib/server/crypto";
import { getValidGoogleAccessToken, CALENDAR_WRITE_SCOPE } from "@/lib/server/google-oauth";
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "@/lib/server/google-apis";
import { validIntent } from "@/lib/validation";
import type { CalendarIntent, CalendarEventItem } from "@/lib/types";

const used = new Map<string, number>();
export const POST = protectedPost(async request => {
  const auth = await getValidGoogleAccessToken();
  const {ticket} = await request.json();
  const data = decryptJson<{kind:string; subject:string; expires:number; event:CalendarEventItem|null; intent:CalendarIntent; timeZone:string}>(ticket);
  if (!auth || !auth.session.scopes.includes(CALENDAR_WRITE_SCOPE) || !data ||
      data.kind !== "calendar" || auth.session.subject !== data.subject || data.expires < Date.now() ||
      !validIntent(data.intent) || used.has(ticket))
    return Response.json({error:"Confirmation expired or invalid. Request a new preview."},{status:403});
  for (const [key, expiry] of used) if (expiry < Date.now()) used.delete(key);
  used.set(ticket,data.expires);
  const {intent,event,timeZone} = data;
  const token = auth.accessToken;
  try {
    if (intent.action === "create") {
      await createCalendarEvent(token,intent,timeZone);
      return Response.json({message:"Created " + intent.title});
    }
    if (!event?.etag || !event.id) throw new Error();
    if (intent.action === "delete") {
      await deleteCalendarEvent(token,event);
      return Response.json({message:"Cancelled " + event.summary});
    }
    if (intent.action !== "update") throw new Error();
    if (intent.startIso && !intent.endIso) {
      intent.endIso = new Date(Date.parse(intent.startIso) + Date.parse(event.end) - Date.parse(event.start)).toISOString();
    }
    if (!(Date.parse(intent.endIso || event.end) > Date.parse(intent.startIso || event.start))) throw new Error();
    await updateCalendarEvent(token,event,intent,timeZone);
    return Response.json({message:"Updated " + event.summary});
  } catch {
    return Response.json({error:"Could not verify the change. Refresh your calendar before retrying."},{status:409});
  }
}, "account");
