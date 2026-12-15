import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { generateMorningBrief } from "@/lib/server/gemini";
import {
  fetchTodaysCalendarEvents,
  fetchYouTubeOverview,
} from "@/lib/server/google-apis";
import { getValidGoogleAccessToken } from "@/lib/server/google-oauth";
import type {
  CalendarEventItem,
  MemoryItem,
  WatchlistStock,
  YouTubeChannelStats,
} from "@/lib/types";

async function handle(request: Request) {
  try {
    const body = (await request.json()) as {
      watchlist?: WatchlistStock[];
      timeZone?: string;
      relevantMemories?: MemoryItem[];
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

    const auth = await getValidGoogleAccessToken();
    if (auth) {
      const [calResult, ytResult] = await Promise.allSettled([
        fetchTodaysCalendarEvents(auth.accessToken, timeZone),
        fetchYouTubeOverview(auth.accessToken, true),
      ]);
      if (calResult.status === "fulfilled") {
        calendarEvents = calResult.value;
      }
      if (ytResult.status === "fulfilled") {
        youtubeChannel = ytResult.value.channel;
      }
    }

    const brief = await generateMorningBrief({
      watchlist,
      calendarEvents,
      youtubeChannel,
      timeZone,
      relevantMemories: Array.isArray(body.relevantMemories)
        ? body.relevantMemories
        : [],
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
