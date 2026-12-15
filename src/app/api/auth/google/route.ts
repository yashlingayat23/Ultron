import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  CALENDAR_WRITE_SCOPE,
  GOOGLE_OAUTH_STATE_COOKIE,
  READONLY_SCOPES,
  YOUTUBE_WRITE_SCOPE,
  getGoogleRedirectUri,
  getRequestOrigin,
  isGoogleOAuthConfigured,
} from "@/lib/server/google-oauth";

export async function GET(request: Request) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
      },
      { status: 500 }
    );
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") || "readonly";
  const returnTo = url.searchParams.get("returnTo") || "/google";

  const scopes: string[] = mode === "identity" ? ["openid", "email", "profile"] : [...READONLY_SCOPES];
  if (mode === "memory") scopes.push("https://www.googleapis.com/auth/drive.appdata");
  if (mode === "mail") scopes.push("https://www.googleapis.com/auth/gmail.readonly");
  if (mode === "calendar_write") {
    scopes.push(CALENDAR_WRITE_SCOPE);
  } else if (mode === "youtube_write") {
    scopes.push(YOUTUBE_WRITE_SCOPE);
  } else if (mode === "full") {
    scopes.push(CALENDAR_WRITE_SCOPE, YOUTUBE_WRITE_SCOPE);
  }

  const statePayload = JSON.stringify({
    nonce: crypto.randomBytes(16).toString("hex"),
    returnTo: returnTo.startsWith("/") ? returnTo : "/google",
  });
  const encodedState = Buffer.from(statePayload, "utf8").toString("base64url");

  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_OAUTH_STATE_COOKIE, encodedState, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });

  const redirectUri = getGoogleRedirectUri(getRequestOrigin(request));
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID!.trim());
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", scopes.join(" "));
  authUrl.searchParams.set("access_type", "offline");
  if (mode !== "identity") authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", encodedState);

  return NextResponse.redirect(authUrl.toString());
}
