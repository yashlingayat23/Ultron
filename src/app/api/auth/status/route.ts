import {usageSnapshot} from "@/lib/server/guard";
import { connection, NextResponse } from "next/server";
import {
  getGoogleRedirectUri,
  googleSignInEnabled,
  publicGoogleSignInEnabled,
  isOwnerGoogleEmail,
  getRequestOrigin,
  readGoogleSession,
  sessionToStatus,
} from "@/lib/server/google-oauth";

export async function GET(request: Request) {
  await connection();
  const session = await readGoogleSession();
  const redirectUri = getGoogleRedirectUri(getRequestOrigin(request));
  const isOwner = isOwnerGoogleEmail(session?.email);
  return NextResponse.json({
    ...sessionToStatus(session, redirectUri),
    profile: session?.subject,
    isOwner,
    signInEnabled: googleSignInEnabled(),
    publicSignIn: publicGoogleSignInEnabled(),
    usage: isOwner || process.env.NODE_ENV === "development" ? usageSnapshot() : undefined,
  }, {
    headers: { "Cache-Control": "no-store" },
  });
}
