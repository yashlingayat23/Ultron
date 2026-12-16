import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";
import { postYouTubeCommentReply } from "@/lib/server/google-apis";
import {
  YOUTUBE_WRITE_SCOPE,
  getValidGoogleAccessToken,
} from "@/lib/server/google-oauth";

async function handle(request: Request) {
  const auth = await getValidGoogleAccessToken();
  if (!auth) {
    return NextResponse.json(
      { error: "Not signed in to Google.", code: "needs_auth" },
      { status: 401 }
    );
  }

  if (!auth.session.scopes.includes(YOUTUBE_WRITE_SCOPE)) {
    return NextResponse.json(
      {
        error:
          "YouTube write scope is required to post comments directly. Grant permission or copy the draft reply.",
        code: "needs_write_scope",
      },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json()) as {
      parentCommentId?: string;
      replyText?: string;
      approved?: boolean;
    };

    if (body.approved !== true) {
      return NextResponse.json(
        { error: "Explicit Boss approval is required before posting." },
        { status: 400 }
      );
    }

    if (!body.parentCommentId || !body.replyText?.trim()) {
      return NextResponse.json(
        { error: "parentCommentId and replyText are required." },
        { status: 400 }
      );
    }

    const posted = await postYouTubeCommentReply(
      auth.accessToken,
      body.parentCommentId,
      body.replyText.trim()
    );
    return NextResponse.json({ posted });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to post reply.",
      },
      { status: 500 }
    );
  }
}

export const POST = protectedPost(handle, "account");
