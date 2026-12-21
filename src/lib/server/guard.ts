import { CHAT_BYTES, BACKUP_BYTES } from "../payload";
import { isOwnerGoogleEmail, readGoogleSession } from "./google-oauth";
import { usage } from "./usage";

export function protectedPost(handler: (request: Request) => Promise<Response>) {
  return async function POST(request: Request) {
    const fail = (error: string, status: number) => Response.json({ error }, { status });
    const url = new URL(request.url);
    const local = process.env.NODE_ENV === "development" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const origin = request.headers.get("origin");
    if (!origin || origin !== (local ? url.origin : process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") || url.origin))
      return fail("Use the configured Ultron site.", 403);
    const session = await readGoogleSession();
    if (!local && (!session || (!session.refreshToken && session.expiresAt <= Date.now())))
      return fail("Sign in with Google in Google Hub.", 401);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
      return fail("JSON required.", 415);
    const blocked = usage.consume(isOwnerGoogleEmail(session?.email) ? undefined : session?.subject);
    if (blocked) return Response.json({error:blocked.error}, {
      status:429, headers:{"Retry-After":String(blocked.retryAfter)},
    });
    const max = url.pathname === "/api/research" ? 3000000 : url.pathname === "/api/google/memory" ? BACKUP_BYTES : url.pathname.includes("/meeting/") ? 256000 : CHAT_BYTES;
    const reader = request.body?.getReader();
    if (!reader) return fail("Missing body.", 400);
    let size = 0;
    const chunks: Uint8Array[] = [];
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > max) {
          void reader.cancel();
          return fail("Request too large.", 413);
        }
        chunks.push(value);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      const data = JSON.parse(body);
      if (!data || typeof data !== "object" || Array.isArray(data)) return fail("Invalid body.", 400);
      const response = await handler(new Request(request.url, {
        method: "POST", headers: request.headers, body, signal: request.signal,
      }));
      if (response.status >= 500) return fail("Service unavailable. Check your connection and provider settings.", response.status);
      return response;
    } catch (error) {
      return error instanceof SyntaxError ? fail("Invalid JSON.", 400) : fail("Request failed.", 500);
    }
  };
}
