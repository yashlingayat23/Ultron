import { createPrivateKey, createPublicKey, createHmac, sign } from "node:crypto";
import { connection } from "next/server";
import { isOwnerGoogleEmail, readGoogleSession, getValidGoogleAccessToken } from "@/lib/server/google-oauth";

// Keep the original deployment key stable for already trusted laptops.
// Only the configured owner can authorize desktop control.
function signingKey() {
  const secret = process.env.AUTH_SECRET?.trim();
  const owner = process.env.ULTRON_OWNER_EMAIL?.trim().toLowerCase();
  if (!secret || !owner) return null;
  const seed = createHmac("sha256", secret).update("ultron-desktop-v1:" + owner).digest();
  return createPrivateKey({
    format: "der", type: "pkcs8",
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]),
  });
}

export async function GET() {
  await connection();
  const key = signingKey();
  if (!key) return new Response(null, {status:503});
  const publicKey = createPublicKey(key).export({format:"pem", type:"spki"});
  return Response.json({publicKey}, {headers:{"Cache-Control":"no-store"}});
}

export async function POST(request: Request) {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  const session = await readGoogleSession();
  const key = signingKey();
  if (!session || !isOwnerGoogleEmail(session.email) || !key || !origin || request.headers.get("origin") !== origin ||
      (session.expiresAt <= Date.now() && !session.refreshToken)) {
    return new Response(null, {status:401});
  }
  const challenge = request.headers.get("X-Ultron-Challenge") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return new Response(null, {status:400});
  try {
    const valid = await getValidGoogleAccessToken();
    if (!valid?.accessToken || valid.session.expiresAt <= Date.now() + 60000) throw new Error();
    const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers:{Authorization:"Bearer "+valid.accessToken}, cache:"no-store",
      signal:AbortSignal.timeout(4500), redirect:"error",
    });
    if (!response.ok) throw new Error();
    const current = await response.json();
    if (current.sub !== session.subject || current.email_verified !== true || !isOwnerGoogleEmail(current.email))
      throw new Error();
  } catch { return new Response(null,{status:401}); }
  const purpose=request.headers.get("X-Ultron-Purpose")==="revoke"?"revoke-v3|":"owner-v3|";
  const proof = sign(null, Buffer.from(purpose + origin + "|" + challenge), key).toString("base64url");
  return Response.json({proof}, {headers:{"Cache-Control":"no-store"}});
}
