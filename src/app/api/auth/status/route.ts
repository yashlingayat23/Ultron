import { usage } from "@/lib/server/usage";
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
    usage: session || process.env.NODE_ENV === "development"
      ? usage.snapshot(isOwner ? undefined : session?.subject) : undefined,
  }, {
    headers: { "Cache-Control": "no-store" },
  });
}
