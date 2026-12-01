import { connection, NextResponse } from "next/server";
import {
  getGoogleRedirectUri,
  getRequestOrigin,
  readGoogleSession,
  sessionToStatus,
} from "@/lib/server/google-oauth";

export async function GET(request: Request) {
  await connection();
  const session = await readGoogleSession();
  const redirectUri = getGoogleRedirectUri(getRequestOrigin(request));
  return NextResponse.json(sessionToStatus(session, redirectUri), {
    headers: { "Cache-Control": "no-store" },
  });
}
