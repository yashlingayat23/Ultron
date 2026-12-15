import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { assistYouTube } from "@/lib/server/gemini";
import type {
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/lib/types";

async function handle(request: Request) {
  try {
    const body = (await request.json()) as {
      channel?: YouTubeChannelStats;
      videos?: YouTubeVideoItem[];
      topComments?: YouTubeCommentItem[];
    };

    if (!body.channel) {
      return NextResponse.json(
        { error: "Channel stats are required." },
        { status: 400 }
      );
    }

    const result = await assistYouTube({
      channel: body.channel,
      videos: body.videos ?? [],
      topComments: body.topComments ?? [],
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate YouTube suggestions.",
      },
      { status: 500 }
    );
  }
}

export const POST = protectedPost(handle);
