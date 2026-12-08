import { NextResponse } from "next/server";
import { askUltron } from "@/lib/server/gemini";
import {
  createCalendarEvent,
  deleteCalendarEventByQuery,
  fetchTodaysCalendarEvents,
  listUpcomingCalendarEvents,
  updateCalendarEventByQuery,
} from "@/lib/server/google-apis";
import {
  CALENDAR_WRITE_SCOPE,
  getValidGoogleAccessToken,
} from "@/lib/server/google-oauth";
import type { CalendarActionResult, MemoryItem } from "@/lib/types";

const CALENDAR_HINT_REGEX =
  /\b(calendar|meeting|schedule|event|appointment|agenda|busy|free|aaj|kal|today|tomorrow|cancel|reschedule|move|shift|baje)\b/i;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      message?: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      relevantMemories?: MemoryItem[];
      currentTimeIso?: string;
      timeZone?: string;
    };

    const message = body.message?.trim();
    if (!message) {
      return NextResponse.json(
        { error: "Message is required." },
        { status: 400 }
      );
    }

    const timeZone = body.timeZone || "Asia/Kolkata";
    const currentTimeIso = body.currentTimeIso || new Date().toISOString();

    // Only pre-fetch Google Calendar when the message is schedule-related (keeps normal chat <2s)
    const googleAuth = await getValidGoogleAccessToken();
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
      const action = aiResult.calendarIntent.action || "create";

      if (!googleAuth) {
        calendarAction = {
          status: "needs_auth",
          intent: aiResult.calendarIntent,
          message:
            "Sign in with Google on the Google Hub to manage your Calendar.",
        };
      } else if (action === "list") {
        try {
          const events = await listUpcomingCalendarEvents(googleAuth.accessToken, 2);
          calendarAction = {
            status: "listed",
            events,
            intent: aiResult.calendarIntent,
            message:
              events.length > 0
                ? `Found ${events.length} upcoming meeting${events.length === 1 ? "" : "s"}.`
                : "Your calendar is clear for the next 48 hours, Boss.",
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
      } else if (action === "delete") {
        try {
          const deleted = await deleteCalendarEventByQuery(
            googleAuth.accessToken,
            aiResult.calendarIntent.query || aiResult.calendarIntent.title || ""
          );
          calendarAction = {
            status: "deleted",
            event: deleted,
            intent: aiResult.calendarIntent,
            message: `Cancelled "${deleted.summary}" from your Calendar.`,
          };
        } catch (err) {
          calendarAction = {
            status: "error",
            intent: aiResult.calendarIntent,
            message: err instanceof Error ? err.message : "Failed to cancel event.",
          };
        }
      } else if (action === "update") {
        try {
          const updated = await updateCalendarEventByQuery(
            googleAuth.accessToken,
            aiResult.calendarIntent,
            timeZone
          );
          calendarAction = {
            status: "updated",
            event: updated,
            intent: aiResult.calendarIntent,
            message: `Updated "${updated.summary}" on your Google Calendar.`,
          };
        } catch (err) {
          calendarAction = {
            status: "error",
            intent: aiResult.calendarIntent,
            message: err instanceof Error ? err.message : "Failed to update event.",
          };
        }
      } else {
        try {
          const created = await createCalendarEvent(
            googleAuth.accessToken,
            aiResult.calendarIntent,
            timeZone
          );
          calendarAction = {
            status: "created",
            event: created,
            intent: aiResult.calendarIntent,
            message: `Event "${created.summary}" added to your Google Calendar.`,
          };
        } catch (err) {
          calendarAction = {
            status: "error",
            intent: aiResult.calendarIntent,
            message:
              err instanceof Error
                ? err.message
                : "Failed to create calendar event.",
          };
        }
      }
    }

    return NextResponse.json({
      reply: aiResult.reply,
      memoriesToSave: aiResult.memoriesToSave,
      calendarAction,
      desktopAction: aiResult.desktopAction,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process chat.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
