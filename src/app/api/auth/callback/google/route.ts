import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  getAppBaseUrl,
  getGoogleRedirectUri,
  getRequestOrigin,
  isGoogleOAuthConfigured,
  readGoogleSession,
  writeGoogleSession,
} from "@/lib/server/google-oauth";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const origin = getRequestOrigin(request);
  const baseOrigin = getAppBaseUrl(origin);

  if (oauthError) {
    return NextResponse.redirect(
      `${baseOrigin}/google?auth_error=${encodeURIComponent(oauthError)}`
    );
  }

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_OAUTH_STATE_COOKIE);

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(
      `${baseOrigin}/google?auth_error=invalid_oauth_state`
    );
  }

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      `${baseOrigin}/google?auth_error=oauth_not_configured`
    );
  }

  let returnTo = "/google";
  try {
    const parsedState = JSON.parse(
      Buffer.from(state, "base64url").toString("utf8")
    ) as { returnTo?: string };
    if (parsedState.returnTo?.startsWith("/")) {
      returnTo = parsedState.returnTo;
    }
  } catch {
    returnTo = "/google";
  }

  const redirectUri = getGoogleRedirectUri(origin);
  const tokenParams = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenParams.toString(),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(
      `${baseOrigin}/google?auth_error=token_exchange_failed`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  if (!tokenData.access_token) {
    return NextResponse.redirect(
      `${baseOrigin}/google?auth_error=missing_access_token`
    );
  }

  // Fetch user profile
  let email: string | undefined;
  let name: string | undefined;
  let picture: string | undefined;
  try {
    const profileRes = await fetch(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      }
    );
    if (profileRes.ok) {
      const profile = (await profileRes.json()) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      email = profile.email;
      name = profile.name;
      picture = profile.picture;
    }
  } catch {
    // Non-fatal
  }

  const existing = await readGoogleSession();
  const mergedScopes = Array.from(
    new Set([
      ...(existing?.scopes ?? []),
      ...(tokenData.scope ? tokenData.scope.split(" ") : []),
    ])
  );

  await writeGoogleSession({
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || existing?.refreshToken,
    expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    scopes: mergedScopes,
    email: email || existing?.email,
    name: name || existing?.name,
    picture: picture || existing?.picture,
  });

  return NextResponse.redirect(`${baseOrigin}${returnTo}?connected=1`);
}
