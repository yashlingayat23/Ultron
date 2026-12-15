import { protectedPost } from "@/lib/server/guard";
import { NextResponse } from "next/server";

async function handle(request: Request) {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim();

    if (!apiKey || !voiceId) {
      return NextResponse.json(
        {
          fallback: true,
          error:
            "ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID is not configured on the server.",
        },
        { status: 503 }
      );
    }

    const body = (await request.json()) as { text?: string };
    const text = body.text?.trim();
    if (!text) {
      return NextResponse.json(
        { error: "Text is required for TTS." },
        { status: 400 }
      );
    }

    const PREMADE_FALLBACK_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";

    const callElevenLabs = async (targetVoiceId: string) => {
      const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
        targetVoiceId
      )}/stream?optimize_streaming_latency=4&output_format=mp3_22050_32`;

      return fetch(endpoint, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: text.slice(0, 2500),
          model_id: "eleven_multilingual_v2",
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.8,
            style: 0.3,
            use_speaker_boost: true,
          },
        }),
        signal: AbortSignal.any([request.signal,AbortSignal.timeout(30000)]),
      });
    };

    let elevenRes = await callElevenLabs(voiceId);
    let usedFallbackVoice = false;

    if (elevenRes.status === 402 && voiceId !== PREMADE_FALLBACK_VOICE_ID) {
      elevenRes = await callElevenLabs(PREMADE_FALLBACK_VOICE_ID);
      usedFallbackVoice = true;
    }

    if (!elevenRes.ok || !elevenRes.body) {
      const errDetail = await elevenRes.text().catch(() => "");
      return NextResponse.json(
        {
          fallback: true,
          error: `ElevenLabs error (${elevenRes.status}): ${errDetail.slice(0, 200)}`,
        },
        { status: 502 }
      );
    }

    return new Response(elevenRes.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        ...(usedFallbackVoice
          ? { "X-Ultron-Voice-Fallback": "premade-george" }
          : {}),
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        fallback: true,
        error: error instanceof Error ? error.message : "TTS streaming error",
      },
      { status: 500 }
    );
  }
}

export const POST = protectedPost(handle);
