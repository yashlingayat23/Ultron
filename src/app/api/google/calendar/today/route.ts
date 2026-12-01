import { NextResponse } from "next/server";
import { fetchTodaysCalendarEvents } from "@/lib/server/google-apis";
import { getValidGoogleAccessToken } from "@/lib/server/google-oauth";

export async function GET(request: Request) {
  const auth = await getValidGoogleAccessToken();
  if (!auth) {
    return NextResponse.json(
      { error: "Not signed in to Google." },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const timeZone = url.searchParams.get("timeZone") || "Asia/Kolkata";

  try {
    const events = await fetchTodaysCalendarEvents(auth.accessToken, timeZone);
    return NextResponse.json({ events });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to fetch calendar.",
      },
      { status: 500 }
    );
  }
}
