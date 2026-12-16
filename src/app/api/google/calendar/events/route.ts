import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { createCalendarEvent } from "@/lib/server/google-apis";
import {
  CALENDAR_WRITE_SCOPE,
  getValidGoogleAccessToken,
} from "@/lib/server/google-oauth";
import type { CalendarIntent } from "@/lib/types";

async function handle(request: Request) {
  const auth = await getValidGoogleAccessToken();
  if (!auth) {
    return NextResponse.json(
      { error: "Not signed in to Google.", code: "needs_auth" },
      { status: 401 }
    );
  }

  if (!auth.session.scopes.includes(CALENDAR_WRITE_SCOPE)) {
    return NextResponse.json(
      {
        error: "Calendar write permission is required.",
        code: "needs_write_scope",
      },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json()) as {
      intent?: CalendarIntent;
      timeZone?: string;
    };
    if (!body.intent?.title || !body.intent.startIso || !body.intent.endIso) {
      return NextResponse.json(
        { error: "title, startIso, and endIso are required." },
        { status: 400 }
      );
    }

    const event = await createCalendarEvent(
      auth.accessToken,
      body.intent,
      body.timeZone || "Asia/Kolkata"
    );
    return NextResponse.json({ event });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to create calendar event.",
      },
      { status: 500 }
    );
  }
}

export const POST = protectedPost(handle, "account");
