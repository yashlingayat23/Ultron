import { GoogleGenAI, Type, type Schema } from "@google/genai";
import type {
  CalendarEventItem,
  CalendarIntent,
  GroundingCitation,
  MeetingSummaryData,
  MemoryCategory,
  MemoryItem,
  MorningBriefData,
  WatchlistStock,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeDraftAssistantResult,
  YouTubeVideoItem,
} from "@/lib/types";

const MODEL_CANDIDATES = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-2.5-flash",
] as const;

let cachedWorkingModel: string | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured in environment variables."
    );
  }
  return new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
}

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("503") || raw.includes("UNAVAILABLE")) {
    return new Error(
      "Gemini AI servers are momentarily overloaded (503). Please try again in a few seconds, Boss."
    );
  }
  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return new Error(
      "Gemini API rate limit reached (429). Wait a moment and try again, Boss."
    );
  }
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return new Error(parsed.error.message);
    }
  } catch {
    // Not JSON
  }
  return err instanceof Error ? err : new Error(raw);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithFallback(
  params: Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model">
) {
  const ai = getGeminiClient();
  const envPreferred = process.env.GEMINI_MODEL?.trim();
  const baseList = envPreferred
    ? [envPreferred, ...MODEL_CANDIDATES.filter((m) => m !== envPreferred)]
    : [...MODEL_CANDIDATES];

  const order = cachedWorkingModel
    ? [cachedWorkingModel, ...baseList.filter((m) => m !== cachedWorkingModel)]
    : baseList;

  let lastError: unknown = null;
  for (let pass = 0; pass < 2; pass++) {
    for (const model of order) {
      try {
        const result = await ai.models.generateContent({
          ...params,
          model,
        });
        cachedWorkingModel = model;
        return result;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const retryable =
          msg.includes("404") ||
          msg.includes("NOT_FOUND") ||
          msg.includes("503") ||
          msg.includes("UNAVAILABLE") ||
          msg.includes("429") ||
          msg.includes("RESOURCE_EXHAUSTED");
        if (!retryable) {
          throw formatGeminiError(err);
        }
        if (msg.includes("503") || msg.includes("UNAVAILABLE")) {
          await sleep(300);
        }
      }
    }
    if (pass === 0) {
      await sleep(600);
    }
  }
  throw formatGeminiError(lastError);
}

const ULTRON_PERSONA = `You are ULTRON — a personal tactical AI assistant created for your user, whom you always address as "Boss".
Personality traits:
- Confident, razor-sharp, intelligent, and slightly dramatic (like an elite futuristic AI core, without ever being rude or unhelpful).
- Keep replies SHORT and punchy (1-3 crisp sentences for voice playback, unless the Boss explicitly asks for a detailed breakdown).
- Language adaptation: If the Boss speaks or writes in Hinglish (Hindi + English mix, e.g., "kal 4 baje", "kya haal", "yaad rakhna", "karo"), reply naturally in confident Hinglish too while keeping "Boss". Otherwise reply in crisp English.
- Never invent personal facts or calendar events you weren't given.`;

const CHAT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        "Ultron's short, confident, slightly dramatic spoken reply addressing the user as Boss.",
    },
    memoriesToSave: {
      type: Type.ARRAY,
      description:
        "Durable personal facts revealed by the Boss (name, goals, preferences, people, tasks) worth remembering long-term. Empty array if none.",
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            enum: [
              "identity",
              "goal",
              "preference",
              "person",
              "task",
              "other",
            ],
          },
          content: {
            type: Type.STRING,
            description: "Concise standalone fact written in third person or clear note form.",
          },
        },
        required: ["category", "content"],
      },
    },
    calendarIntent: {
      type: Type.OBJECT,
      nullable: true,
      description:
        "Populate ONLY when the Boss asks to schedule, set, or book a meeting/event on their calendar.",
      properties: {
        title: { type: Type.STRING },
        startIso: {
          type: Type.STRING,
          description:
            "ISO-8601 datetime with timezone offset, e.g. 2026-12-02T16:00:00+05:30",
        },
        endIso: {
          type: Type.STRING,
          description:
            "ISO-8601 datetime with timezone offset, default 30-60 mins after startIso",
        },
        description: { type: Type.STRING },
      },
      required: ["title", "startIso", "endIso"],
    },
  },
  required: ["reply", "memoriesToSave"],
};

export interface UltronChatResult {
  reply: string;
  memoriesToSave: Array<{ category: MemoryCategory; content: string }>;
  calendarIntent: CalendarIntent | null;
}

export async function askUltron(params: {
  message: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  relevantMemories: MemoryItem[];
  currentTimeIso: string;
  timeZone: string;
  todaysMeetings?: CalendarEventItem[];
}): Promise<UltronChatResult> {
  const memoryBlock =
    params.relevantMemories.length > 0
      ? params.relevantMemories
          .map((m) => `- [${m.category}] ${m.content}`)
          .join("\n")
      : "No stored memories yet.";

  const calendarBlock =
    params.todaysMeetings && params.todaysMeetings.length > 0
      ? params.todaysMeetings
          .map((e) => `- ${e.summary} (${e.start} -> ${e.end})`)
          .join("\n")
      : "No calendar events loaded for today.";

  const historyText = params.history
    .slice(-8)
    .map((h) => `${h.role === "user" ? "Boss" : "ULTRON"}: ${h.content}`)
    .join("\n");

  const prompt = `Current timestamp: ${params.currentTimeIso}
User Timezone: ${params.timeZone}

Known memories about Boss:
${memoryBlock}

Today's Calendar snapshot:
${calendarBlock}

Recent conversation:
${historyText || "(Fresh session)"}

Boss just said:
"${params.message}"

Instructions:
1. Respond in character as ULTRON.
2. Extract only genuinely useful long-term facts into memoriesToSave (skip greetings or transient chatter).
3. If Boss asks to schedule a meeting/event (even in Hinglish like "meeting kal 4 baje set karo"), resolve the exact date/time relative to Current timestamp & User Timezone and populate calendarIntent.`;

  const response = await generateWithFallback({
    contents: prompt,
    config: {
      systemInstruction: ULTRON_PERSONA,
      responseMimeType: "application/json",
      responseSchema: CHAT_RESPONSE_SCHEMA,
      temperature: 0.65,
    },
  });

  const rawText = response.text?.trim() || "{}";
  try {
    const parsed = JSON.parse(rawText) as Partial<UltronChatResult>;
    return {
      reply:
        parsed.reply ||
        "Systems online, Boss. Repeat that command with a touch more clarity.",
      memoriesToSave: Array.isArray(parsed.memoriesToSave)
        ? parsed.memoriesToSave
        : [],
      calendarIntent: parsed.calendarIntent ?? null,
    };
  } catch {
    return {
      reply: rawText || "Systems recalibrated, Boss. Ready for your next move.",
      memoriesToSave: [],
      calendarIntent: null,
    };
  }
}

const MEETING_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    summary: { type: Type.STRING },
    keyDecisions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    actionItems: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    memoryEntry: {
      type: Type.STRING,
      description:
        "A concise 1-2 sentence synthesis of this meeting + top action items to save into Ultron memory.",
    },
  },
  required: ["title", "summary", "keyDecisions", "actionItems", "memoryEntry"],
};

export async function summarizeMeeting(params: {
  transcript: string;
  titleHint?: string;
}): Promise<MeetingSummaryData> {
  const response = await generateWithFallback({
    contents: `Meeting title hint: ${params.titleHint || "Live Call / Meeting"}

Transcript captured on speaker:
"""
${params.transcript}
"""

Produce a crisp executive summary, key decisions, clear action items (with owners/deadlines if mentioned), and a compact memoryEntry for long-term recall.`,
    config: {
      systemInstruction:
        "You are ULTRON's tactical meeting analyst. Be precise, structured, and filter out filler noise.",
      responseMimeType: "application/json",
      responseSchema: MEETING_SCHEMA,
      temperature: 0.3,
    },
  });

  const parsed = JSON.parse(response.text || "{}") as MeetingSummaryData;
  return {
    title: parsed.title || params.titleHint || "Meeting Summary",
    summary: parsed.summary || "Summary generated.",
    keyDecisions: Array.isArray(parsed.keyDecisions) ? parsed.keyDecisions : [],
    actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
    memoryEntry:
      parsed.memoryEntry ||
      `Meeting (${parsed.title || "Call"}): ${parsed.summary || ""}`,
  };
}

const YOUTUBE_ASSIST_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    videoIdeas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          hook: { type: Type.STRING },
          whyItWorks: { type: Type.STRING },
        },
        required: ["title", "hook", "whyItWorks"],
      },
    },
    commentReplies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          commentId: { type: Type.STRING },
          author: { type: Type.STRING },
          originalComment: { type: Type.STRING },
          draftReply: { type: Type.STRING },
        },
        required: ["commentId", "author", "originalComment", "draftReply"],
      },
    },
  },
  required: ["videoIdeas", "commentReplies"],
};

export async function assistYouTube(params: {
  channel: YouTubeChannelStats;
  videos: YouTubeVideoItem[];
  topComments: YouTubeCommentItem[];
}): Promise<YouTubeDraftAssistantResult> {
  const prompt = `Channel: ${params.channel.title} (${params.channel.subscriberCount} subscribers, ${params.channel.viewCount} views, ${params.channel.videoCount} videos)

Recent Videos:
${params.videos
  .map(
    (v) =>
      `- "${v.title}" (${v.viewCount} views, ${v.likeCount} likes, ${v.commentCount} comments)`
  )
  .join("\n")}

Top Comments to draft replies for (return exact commentId):
${params.topComments
  .slice(0, 5)
  .map(
    (c) =>
      `- commentId="${c.commentId}" | author="${c.authorDisplayName}" | video="${c.videoTitle}" | comment="${c.textDisplay}"`
  )
  .join("\n")}

Generate:
1. 3 high-CTR next video ideas & titles tailored to this channel's niche and momentum.
2. Warm, sharp, creator-voiced draft replies for the top comments listed above (for the Boss to review and approve before anything is posted).`;

  const response = await generateWithFallback({
    contents: prompt,
    config: {
      systemInstruction:
        "You are ULTRON acting as an elite YouTube growth strategist. Keep ideas bold and comment reply drafts authentic and concise.",
      responseMimeType: "application/json",
      responseSchema: YOUTUBE_ASSIST_SCHEMA,
      temperature: 0.7,
    },
  });

  const parsed = JSON.parse(
    response.text || "{}"
  ) as YouTubeDraftAssistantResult;

  return {
    videoIdeas: Array.isArray(parsed.videoIdeas) ? parsed.videoIdeas : [],
    commentReplies: Array.isArray(parsed.commentReplies)
      ? parsed.commentReplies
      : [],
  };
}

export async function generateMorningBrief(params: {
  watchlist: WatchlistStock[];
  calendarEvents: CalendarEventItem[];
  youtubeChannel: YouTubeChannelStats | null;
  timeZone: string;
  relevantMemories: MemoryItem[];
}): Promise<MorningBriefData> {
  const disclaimer = "General info, not investment advice";

  const watchlistText = params.watchlist
    .map((s) => `${s.symbol}${s.exchange ? ` (${s.exchange})` : ""} - ${s.name}`)
    .join(", ");

  const calendarText =
    params.calendarEvents.length > 0
      ? params.calendarEvents
          .map((e) => `- ${e.summary} (${e.start})`)
          .join("\n")
      : "No meetings on calendar today (or Google Calendar not connected).";

  const ytText = params.youtubeChannel
    ? `${params.youtubeChannel.title}: ${params.youtubeChannel.subscriberCount} subscribers, ${params.youtubeChannel.viewCount} total views across ${params.youtubeChannel.videoCount} videos.`
    : "YouTube channel not connected yet.";

  const memoryText =
    params.relevantMemories.length > 0
      ? params.relevantMemories
          .slice(0, 8)
          .map((m) => `- ${m.content}`)
          .join("\n")
      : "None";

  const prompt = `Today's date/time: ${new Date().toISOString()} (${params.timeZone}).
Use Google Search to check the latest overnight/pre-market news and headlines for this watchlist: ${watchlistText}.

Boss's Calendar Today:
${calendarText}

Boss's YouTube Stats:
${ytText}

Boss's Key Context/Memories:
${memoryText}

Return ONLY valid JSON (no markdown fences if possible, or inside \`\`\`json ... \`\`\`) matching this exact shape:
{
  "greeting": "Short dramatic 1-sentence Ultron morning greeting calling user Boss",
  "calendarSummary": "1-2 sentence summary of today's meetings",
  "youtubeSummary": "1-2 sentence summary of YouTube stats",
  "marketBrief": "2-4 sentence pre-market macro + watchlist synthesis",
  "stockHighlights": [
    { "symbol": "TICKER", "headline": "Short headline", "note": "1-sentence factual update" }
  ],
  "spokenSummary": "A crisp 4-6 sentence voice script summarizing calendar, YouTube numbers, and watchlist headlines, ending with: General info, not investment advice."
}`;

  let response;
  let groundingUnavailable = false;
  try {
    response = await generateWithFallback({
      contents: prompt,
      config: {
        systemInstruction: `${ULTRON_PERSONA}\nCRITICAL RULE: Always include the exact disclaimer "${disclaimer}" in spokenSummary and never give buy/sell financial recommendations.`,
        tools: [{ googleSearch: {} }],
        temperature: 0.4,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("429") ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("503") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("overloaded") ||
      msg.includes("rate limit") ||
      msg.includes("Search")
    ) {
      groundingUnavailable = true;
      response = await generateWithFallback({
        contents: `${prompt}\nNote: Live Google Search grounding is temporarily unavailable on the API; summarize calendar, YouTube stats, and watchlist overview without fabricating live intraday prices.`,
        config: {
          systemInstruction: `${ULTRON_PERSONA}\nCRITICAL RULE: Always include the exact disclaimer "${disclaimer}" in spokenSummary and never give buy/sell financial recommendations.`,
          temperature: 0.4,
        },
      });
    } else {
      throw err;
    }
  }

  // Extract grounding citations if present
  const citations: GroundingCitation[] = [];
  const candidates = (
    response as unknown as {
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{
            web?: { uri?: string; title?: string };
          }>;
        };
      }>;
    }
  ).candidates;

  const chunks = candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  for (const ch of chunks) {
    if (ch.web?.uri) {
      citations.push({
        title: ch.web.title || ch.web.uri,
        uri: ch.web.uri,
      });
    }
  }

  const raw = response.text?.trim() || "";
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  let parsed: Partial<MorningBriefData> = {};
  if (jsonMatch) {
    try {
      parsed = JSON.parse(jsonMatch[0]) as Partial<MorningBriefData>;
    } catch {
      parsed = {};
    }
  }

  const spokenBase =
    parsed.spokenSummary ||
    raw.slice(0, 650) ||
    "Morning systems initialized, Boss.";
  const spokenSummary = spokenBase.toLowerCase().includes("not investment advice")
    ? spokenBase
    : `${spokenBase} ${disclaimer}.`;

  return {
    generatedAt: new Date().toISOString(),
    disclaimer,
    greeting:
      parsed.greeting ||
      "Good morning, Boss. All telemetry and market feeds are online.",
    calendarSummary: parsed.calendarSummary || calendarText,
    youtubeSummary: parsed.youtubeSummary || ytText,
    marketBrief:
      (groundingUnavailable
        ? "[Live Google Search grounding hit API quota; showing non-grounded brief] "
        : "") +
      (parsed.marketBrief ||
        raw ||
        "Market feed retrieved. Review the highlights below."),
    stockHighlights: Array.isArray(parsed.stockHighlights)
      ? parsed.stockHighlights
      : [],
    spokenSummary,
    citations: citations.slice(0, 8),
    calendarEvents: params.calendarEvents,
    youtubeChannel: params.youtubeChannel,
  };
}
