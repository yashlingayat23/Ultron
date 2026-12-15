import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { summarizeMeeting } from "@/lib/server/gemini";

async function handle(request: Request) {
  try {
    const body = (await request.json()) as {
      transcript?: string;
      titleHint?: string;
    };

    const transcript = body.transcript?.trim();
    if (!transcript || transcript.length < 12) {
      return NextResponse.json(
        {
          error:
            "Captured transcript is too short to summarize. Speak or capture more meeting audio first.",
        },
        { status: 400 }
      );
    }

    const summary = await summarizeMeeting({
      transcript,
      titleHint: body.titleHint,
    });
    return NextResponse.json(summary);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to summarize meeting.",
      },
      { status: 500 }
    );
  }
}

export const POST = protectedPost(handle);
