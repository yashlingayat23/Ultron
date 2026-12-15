import {usageSnapshot} from "@/lib/server/guard";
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
  return NextResponse.json({...sessionToStatus(session, redirectUri), profile:session?.subject, usage:session || process.env.NODE_ENV === "development" ? usageSnapshot() : undefined, ownerConfigured:!!process.env.ULTRON_OWNER_EMAIL?.trim() || process.env.NODE_ENV === "development"}, {
    headers: { "Cache-Control": "no-store" },
  });
}
