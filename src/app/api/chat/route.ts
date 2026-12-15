import { matches, validIntent } from "@/lib/validation";
import { encryptJson } from "@/lib/server/crypto";
import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { askUltron } from "@/lib/server/gemini";
import {
  fetchTodaysCalendarEvents,
  listUpcomingCalendarEvents,
} from "@/lib/server/google-apis";
import {
  CALENDAR_WRITE_SCOPE,
  getValidGoogleAccessToken,
} from "@/lib/server/google-oauth";
import type { CalendarActionResult, MemoryItem } from "@/lib/types";

const CALENDAR_HINT_REGEX =
  /\b(calendar|meeting|schedule|event|appointment|agenda|busy|free|aaj|kal|today|tomorrow|cancel|reschedule|move|shift|baje)\b/i;

async function handle(request: Request) {
  try {
    const body = (await request.json()) as {
      message?: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      relevantMemories?: MemoryItem[];
      currentTimeIso?: string;
      timeZone?: string;
    };

    const message = body.message?.trim();
    if (!message || message.length > 8000) {
      return NextResponse.json(
        { error: "Enter a message up to 8,000 characters." },
        { status: 400 }
      );
    }

    const timeZone = body.timeZone || "Asia/Kolkata";
    const currentTimeIso = body.currentTimeIso || new Date().toISOString();

    // Only pre-fetch Google Calendar when the message is schedule-related (keeps normal chat <2s)
    let googleAuth = CALENDAR_HINT_REGEX.test(message) ? await getValidGoogleAccessToken() : null;
    let todaysMeetings = undefined;
    if (googleAuth && CALENDAR_HINT_REGEX.test(message)) {
      try {
        todaysMeetings = await Promise.race([
          fetchTodaysCalendarEvents(googleAuth.accessToken, timeZone),
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
        ]);
      } catch {
        todaysMeetings = undefined;
      }
    }

    const aiResult = await askUltron({
      message,
      history: Array.isArray(body.history) ? body.history : [],
      relevantMemories: Array.isArray(body.relevantMemories)
        ? body.relevantMemories
        : [],
      currentTimeIso,
      timeZone,
      todaysMeetings,
    });

    let calendarAction: CalendarActionResult | undefined = undefined;

    if (aiResult.calendarIntent) {
      const intent = aiResult.calendarIntent;
      if (!validIntent(intent)) return NextResponse.json({reply:"Please specify the event title, date and time. No changes were made."});
      const action = intent.action;
      if (!googleAuth && !CALENDAR_HINT_REGEX.test(message)) googleAuth = await getValidGoogleAccessToken();

      if (!googleAuth) {
        calendarAction = {
          status: "needs_auth",
          intent: aiResult.calendarIntent,
          message:
            "Sign in with Google on the Google Hub to manage your Calendar.",
        };
      } else if (action === "list") {
        try {
          const events = await listUpcomingCalendarEvents(googleAuth.accessToken, 2, intent.startIso && intent.endIso ? {start:intent.startIso,end:intent.endIso} : undefined);
          calendarAction = {
            status: "listed",
            events,
            intent: aiResult.calendarIntent,
            message:
              events.length > 0
                ? `Found ${events.length} upcoming meeting${events.length === 1 ? "" : "s"}.`
                : "No events found in that period.",
          };
        } catch (err) {
          calendarAction = {
            status: "error",
            intent: aiResult.calendarIntent,
            message: err instanceof Error ? err.message : "Failed to read calendar.",
          };
        }
      } else if (!googleAuth.session.scopes.includes(CALENDAR_WRITE_SCOPE)) {
        calendarAction = {
          status: "needs_write_scope",
          intent: aiResult.calendarIntent,
          message:
            "Read-only Google access is active. Grant Calendar write permission to create or modify events.",
        };
      } else {
        const events = action === "create" ? [null] : matches(
          await listUpcomingCalendarEvents(googleAuth.accessToken, 30), intent.query || intent.title || "");
        const subject = googleAuth.session.subject;
        const choices = events.slice(0,10).map(event => {
          const label = [action, event?.summary, event?.start, action !== "delete" && intent.title,
            action !== "delete" && intent.startIso, action !== "delete" && intent.endIso,
            action !== "delete" && intent.description, action === "create" && intent.location].filter(Boolean).join(" · ");
          const ticket = encryptJson({kind:"calendar",subject, intent, event,
            timeZone, expires:Date.now()+180000});
          return {label,ticket};
        });
        calendarAction = {status:choices.length ? "pending" : "error", choices,
          message:choices.length ? "Confirm the exact calendar change below." : "No matching event found in the next 30 days. No changes made."};
      }
    }

    return NextResponse.json({
      reply: calendarAction?.message || aiResult.reply,
      memoriesToSave: aiResult.memoriesToSave,
      calendarAction,
      desktopAction: null,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process chat.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = protectedPost(handle);
