import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { generateMorningBrief } from "@/lib/server/gemini";
import {
  fetchTodaysCalendarEvents,
  fetchYouTubeOverview,
} from "@/lib/server/google-apis";
import { getValidGoogleAccessToken, sessionToStatus } from "@/lib/server/google-oauth";
import type {
  CalendarEventItem,
  WatchlistStock,
  YouTubeChannelStats,
} from "@/lib/types";

async function handle(request: Request) {
  try {
    const body = (await request.json()) as {
      watchlist?: WatchlistStock[];
      timeZone?: string;
    };

    const timeZone = body.timeZone || "Asia/Kolkata";
    const watchlist =
      Array.isArray(body.watchlist)
        ? body.watchlist
        : [
            { symbol: "NIFTY 50", name: "Nifty 50 Index", exchange: "NSE" },
            { symbol: "RELIANCE", name: "Reliance Industries", exchange: "NSE" },
            { symbol: "TCS", name: "Tata Consultancy Services", exchange: "NSE" },
          ];

    let calendarEvents: CalendarEventItem[] = [];
    let youtubeChannel: YouTubeChannelStats | null = null;

    let calendarAvailable = false;
    const auth = await getValidGoogleAccessToken().catch(()=>null);
    if (auth) {
      const scopes = sessionToStatus(auth.session);
      const [calResult, ytResult] = await Promise.allSettled([
        scopes.hasCalendarRead ? fetchTodaysCalendarEvents(auth.accessToken, timeZone) : null,
        scopes.hasYoutubeRead ? fetchYouTubeOverview(auth.accessToken, true) : null,
      ]);
      if (calResult.status === "fulfilled" && calResult.value) {
        calendarAvailable = true;
        calendarEvents = calResult.value;
      }
      if (ytResult.status === "fulfilled" && ytResult.value) {
        youtubeChannel = ytResult.value.channel;
      }
    }

    const brief = await generateMorningBrief({
      watchlist,
      calendarEvents,
      youtubeChannel,
      calendarAvailable,
    });

    return NextResponse.json(brief);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to build Morning Brief.",
      },
      { status: 500 }
    );
  }
}

export const POST = protectedPost(handle);
