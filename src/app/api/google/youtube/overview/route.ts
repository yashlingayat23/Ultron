import { NextResponse } from "next/server";
import { fetchYouTubeOverview } from "@/lib/server/google-apis";
import { getValidGoogleAccessToken } from "@/lib/server/google-oauth";

export async function GET() {
  const auth = await getValidGoogleAccessToken();
  if (!auth) {
    return NextResponse.json(
      { error: "Not signed in to Google." },
      { status: 401 }
    );
  }

  try {
    const data = await fetchYouTubeOverview(auth.accessToken);
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch YouTube data.",
      },
      { status: 500 }
    );
  }
}
