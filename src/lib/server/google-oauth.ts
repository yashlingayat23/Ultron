import { cookies } from "next/headers";
import { decryptJson, encryptJson } from "./crypto";
import type { GoogleAuthStatus } from "@/lib/types";

export const GOOGLE_SESSION_COOKIE = "ultron_google_session";
export const GOOGLE_OAUTH_STATE_COOKIE = "ultron_google_oauth_state";

export const READONLY_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
] as const;

export const CALENDAR_WRITE_SCOPE =
  "https://www.googleapis.com/auth/calendar.events";

export const YOUTUBE_WRITE_SCOPE =
  "https://www.googleapis.com/auth/youtube.force-ssl";

export interface StoredGoogleSession {
  subject: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  scopes: string[];
  email?: string;
  name?: string;
  picture?: string;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function getRequestOrigin(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const proto =
      forwardedProto || (forwardedHost.includes("localhost") ? "http" : "https");
    return `${proto}://${forwardedHost}`;
  }
  return new URL(request.url).origin;
}

export function getAppBaseUrl(requestOrigin: string): string {
  const cleanOrigin = requestOrigin.replace(/\/+$/, "");
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (!envUrl) return cleanOrigin;

  const requestIsLocal =
    cleanOrigin.includes("localhost") || cleanOrigin.includes("127.0.0.1");
  const envIsLocal =
    envUrl.includes("localhost") || envUrl.includes("127.0.0.1");

  // Never override a deployed HTTPS origin with a localhost env var
  if (envIsLocal && !requestIsLocal) {
    return cleanOrigin;
  }
  return envUrl;
}

export function getGoogleRedirectUri(requestOrigin: string): string {
  return `${getAppBaseUrl(requestOrigin)}/api/auth/callback/google`;
}

export async function readGoogleSession(): Promise<StoredGoogleSession | null> {
  const store = await cookies();
  const raw = store.get(GOOGLE_SESSION_COOKIE)?.value;
  if (!raw) return null;
  const session = decryptJson<StoredGoogleSession>(raw);
  if (!session?.subject || !session.accessToken || !canSignInWithGoogleEmail(session.email)) return null;
  return session;
}

export function isOwnerGoogleEmail(email?: string): boolean {
  const owner = process.env.ULTRON_OWNER_EMAIL?.trim().toLowerCase();
  return !!owner && email?.toLowerCase() === owner;
}

export function publicGoogleSignInEnabled(): boolean {
  return process.env.ULTRON_ALLOW_PUBLIC_SIGN_IN !== "false";
}

export function canSignInWithGoogleEmail(email?: string): boolean {
  return !!email && (publicGoogleSignInEnabled() || isOwnerGoogleEmail(email));
}

export function googleSignInEnabled(): boolean {
  return isGoogleOAuthConfigured() && (publicGoogleSignInEnabled() || !!process.env.ULTRON_OWNER_EMAIL?.trim());
}

export async function writeGoogleSession(
  session: StoredGoogleSession
): Promise<void> {
  const store = await cookies();
  const sealed = encryptJson(session);
  store.set(GOOGLE_SESSION_COOKIE, sealed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export async function clearGoogleSession(): Promise<void> {
  const store = await cookies();
  store.delete(GOOGLE_SESSION_COOKIE);
}

export function sessionToStatus(
  session: StoredGoogleSession | null,
  redirectUri?: string
): GoogleAuthStatus {
  const scopes = session?.scopes ?? [];
  return {
    connected: Boolean(session?.accessToken && (session.refreshToken || session.expiresAt > Date.now())),
    configured: isGoogleOAuthConfigured(),
    redirectUri,
    email: session?.email,
    name: session?.name,
    picture: session?.picture,
    scopes,
    hasCalendarRead:
      scopes.includes("https://www.googleapis.com/auth/calendar.readonly") ||
      scopes.includes(CALENDAR_WRITE_SCOPE),
    hasCalendarWrite: scopes.includes(CALENDAR_WRITE_SCOPE),
    hasYoutubeRead:
      scopes.includes("https://www.googleapis.com/auth/youtube.readonly") ||
      scopes.includes(YOUTUBE_WRITE_SCOPE),
    hasYoutubeWrite: scopes.includes(YOUTUBE_WRITE_SCOPE),
  };
}

export async function getValidGoogleAccessToken(): Promise<{
  accessToken: string;
  session: StoredGoogleSession;
} | null> {
  const session = await readGoogleSession();
  if (!session) return null;

  // Refresh if token expires within 90 seconds
  if (Date.now() < session.expiresAt - 90_000) {
    return { accessToken: session.accessToken, session };
  }

  if (!session.refreshToken || !isGoogleOAuthConfigured()) {
    return null;
  }

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
    refresh_token: session.refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (!res.ok) {
    if (res.status === 400) await clearGoogleSession();
    return null;
  }

  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
  };

  if (!data.access_token) return null;

  const updated: StoredGoogleSession = {
    ...session,
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    scopes: data.scope ? data.scope.split(" ") : session.scopes,
  };

  await writeGoogleSession(updated);
  return { accessToken: updated.accessToken, session: updated };
}
