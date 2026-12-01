import { NextResponse } from "next/server";
import { askUltron } from "@/lib/server/gemini";
import {
  createCalendarEvent,
  fetchTodaysCalendarEvents,
} from "@/lib/server/google-apis";
import {
  CALENDAR_WRITE_SCOPE,
  getValidGoogleAccessToken,
} from "@/lib/server/google-oauth";
import type { CalendarActionResult, MemoryItem } from "@/lib/types";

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

    // Optionally attach today's meetings if user is signed into Google
    const googleAuth = await getValidGoogleAccessToken();
    let todaysMeetings = undefined;
    if (googleAuth) {
      try {
        todaysMeetings = await fetchTodaysCalendarEvents(
          googleAuth.accessToken,
          timeZone
        );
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
      if (!googleAuth) {
        calendarAction = {
          status: "needs_auth",
          intent: aiResult.calendarIntent,
          message:
            "Sign in with Google on the Google Hub to schedule this on your Calendar.",
        };
      } else if (!googleAuth.session.scopes.includes(CALENDAR_WRITE_SCOPE)) {
        calendarAction = {
          status: "needs_write_scope",
          intent: aiResult.calendarIntent,
          message:
            "Read-only Google access is active. Grant Calendar write permission to create this event.",
        };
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
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process chat.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
