import { connection, NextResponse } from "next/server";

export async function GET() {
  await connection();
  return NextResponse.json(
    {
      ok: true,
      env: {
        ULTRON_OWNER_EMAIL: Boolean(process.env.ULTRON_OWNER_EMAIL?.trim()),
        GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY?.trim()),
        ELEVENLABS_API_KEY: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
        ELEVENLABS_VOICE_ID: Boolean(process.env.ELEVENLABS_VOICE_ID?.trim()),
        GOOGLE_CLIENT_ID: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
        GOOGLE_CLIENT_SECRET: Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim()),
        AUTH_SECRET: Boolean(process.env.AUTH_SECRET?.trim()),
        NEXT_PUBLIC_APP_URL: Boolean(process.env.NEXT_PUBLIC_APP_URL?.trim()),
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
