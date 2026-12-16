import { createPrivateKey, createPublicKey, createHmac, sign } from "node:crypto";
import { connection } from "next/server";
import { readGoogleSession } from "@/lib/server/google-oauth";

// Keep the original deployment key stable for already trusted laptops.
// The owner email is a key namespace, not a restriction on the signed-in user.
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
  if (!session || !key || !origin || request.headers.get("origin") !== origin ||
      (session.expiresAt <= Date.now() && !session.refreshToken)) {
    return new Response(null, {status:401});
  }
  const challenge = request.headers.get("X-Ultron-Challenge") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return new Response(null, {status:400});
  const proof = sign(null, Buffer.from(origin + "|" + challenge), key).toString("base64url");
  return Response.json({proof}, {headers:{"Cache-Control":"no-store"}});
}
