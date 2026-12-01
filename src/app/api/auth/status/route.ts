import { connection, NextResponse } from "next/server";
import {
  readGoogleSession,
  sessionToStatus,
} from "@/lib/server/google-oauth";

export async function GET() {
  await connection();
  const session = await readGoogleSession();
  return NextResponse.json(sessionToStatus(session), {
    headers: { "Cache-Control": "no-store" },
  });
}
