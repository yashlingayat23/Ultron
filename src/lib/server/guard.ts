import { isOwnerGoogleEmail, readGoogleSession } from "./google-oauth";

const globalUsage = globalThis as typeof globalThis & {
  ultronUsage?: {day:string;minute:number;count:number;burst:number}
};
const usage = globalUsage.ultronUsage ??= { day: "", minute: 0, count: 0, burst: 0 };
export function usageSnapshot() {
  const today = new Date().toISOString().slice(0,10);
  return {count:usage.day === today ? usage.count : 0, limit:Number(process.env.ULTRON_DAILY_LIMIT) || 300};
}

export function protectedPost(handler: (request: Request) => Promise<Response>, access: "owner" | "account" = "owner") {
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
    if (!local && access === "owner" && !isOwnerGoogleEmail(session?.email))
      return fail("Cloud AI and cloud voice are available to the workspace owner only.", 403);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
      return fail("JSON required.", 415);
    const day = new Date().toISOString().slice(0, 10);
    const minute = Math.floor(Date.now() / 60000);
    if (usage.day !== day) Object.assign(usage, { day, count: 0 });
    if (usage.minute !== minute) Object.assign(usage, { minute, burst: 0 });
    if (++usage.burst > 30 || ++usage.count > (Number(process.env.ULTRON_DAILY_LIMIT) || 300))
      return fail("Request limit reached. Try again later.", 429);
    const max = url.pathname === "/api/research" ? 3000000 : url.pathname === "/api/google/memory" ? 2000000 : url.pathname.includes("/meeting/") ? 256000 : 64000;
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
