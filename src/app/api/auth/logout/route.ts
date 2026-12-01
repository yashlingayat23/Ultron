import { NextResponse } from "next/server";
import { clearGoogleSession } from "@/lib/server/google-oauth";

export async function POST() {
  await clearGoogleSession();
  return NextResponse.json({ ok: true });
}
