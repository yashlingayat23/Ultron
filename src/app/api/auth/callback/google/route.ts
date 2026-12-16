import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  canSignInWithGoogleEmail,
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
  let integrationSubject: string | undefined;
  try {
    const parsedState = JSON.parse(
      Buffer.from(state, "base64url").toString("utf8")
    ) as { returnTo?: string; integrationSubject?: string };
    integrationSubject = parsedState.integrationSubject;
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
  let subject: string | undefined;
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
        sub?: string;
        email_verified?: boolean;
        email?: string;
        name?: string;
        picture?: string;
      };
      subject = profile.sub;
      email = profile.email_verified === true ? profile.email?.trim().toLowerCase() : undefined;
      name = profile.name;
      picture = profile.picture;
    }
  } catch {
    // Non-fatal
  }

  if (!subject || !email) {
    return NextResponse.redirect(baseOrigin + "/google?auth_error=verified_email_required");
  }
  if (!canSignInWithGoogleEmail(email)) {
    return NextResponse.redirect(baseOrigin + "/google?auth_error=owner_required");
  }
  const existing = await readGoogleSession();
  if (integrationSubject && (existing?.subject !== integrationSubject || subject !== integrationSubject)) {
    return NextResponse.redirect(baseOrigin + "/google?auth_error=integration_account_mismatch");
  }
  const sameAccount = existing?.subject === subject;
  await writeGoogleSession({
    subject,
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || (sameAccount ? existing?.refreshToken : undefined),
    expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    scopes: tokenData.scope?.split(" ") ?? [],
    email,
    name,
    picture,
  });

  return NextResponse.redirect(`${baseOrigin}${returnTo}?connected=1`);
}
