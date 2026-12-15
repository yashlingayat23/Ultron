import type {
  CalendarEventItem,
  CalendarIntent,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/lib/types";

function getDayBoundsInTimeZone(timeZone: string): {
  timeMin: string;
  timeMax: string;
} {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year:"numeric", month:"2-digit", day:"2-digit" });
  const day = (ms: number) => {
    const parts = Object.fromEntries(format.formatToParts(ms).map(p => [p.type,p.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day);
  };
  const today = day(Date.now());
  function midnight(target: number) {
    let low = target - 86400000, high = target + 86400000;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (day(mid) < target) low = mid + 1;
      else high = mid;
    }
    return low;
  }
  const startUtc = midnight(today);
  const endUtc = midnight(today + 86400000);
  return {
    timeMin: new Date(startUtc).toISOString(),
    timeMax: new Date(endUtc).toISOString(),
  };
}

export async function fetchTodaysCalendarEvents(
  accessToken: string,
  timeZone = "Asia/Kolkata"
): Promise<CalendarEventItem[]> {
  const { timeMin, timeMax } = getDayBoundsInTimeZone(timeZone);
  const url = new URL(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events"
  );
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "250");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar read error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      etag?: string;
      status?: string;
      location?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  return (data.items ?? []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || "(Untitled meeting)",
    start: ev.start?.dateTime || ev.start?.date || "",
    end: ev.end?.dateTime || ev.end?.date || "",
    location: ev.location,
    htmlLink: ev.htmlLink,
    etag: ev.etag,
    status: ev.status,
  }));
}

export async function createCalendarEvent(
  accessToken: string,
  intent: CalendarIntent,
  timeZone = "Asia/Kolkata"
): Promise<CalendarEventItem> {
  const {startIso, endIso, title} = intent;
  if (!title?.trim() || !startIso || !endIso || !(Date.parse(endIso) > Date.parse(startIso))) {
    throw new Error("Provide a title, start and later end time.");
  }

  const body = {
    summary: title,
    description: intent.description || "Scheduled via ULTRON Voice Assistant",
    location: intent.location,
    start: {
      dateTime: startIso,
      timeZone,
    },
    end: {
      dateTime: endIso,
      timeZone,
    },
  };

  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar create error (${res.status}): ${errText}`);
  }

  const ev = (await res.json()) as {
    id: string;
    summary?: string;
    htmlLink?: string;
    location?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  };

  return {
    id: ev.id,
    summary: ev.summary || title,
    start: ev.start?.dateTime || startIso,
    end: ev.end?.dateTime || endIso,
    location: ev.location,
    htmlLink: ev.htmlLink,
  };
}

export async function listUpcomingCalendarEvents(
  accessToken: string,
  daysAhead = 2, range?: {start: string; end: string}
): Promise<CalendarEventItem[]> {
  const timeMin = range?.start ?? new Date().toISOString();
  const timeMax = range?.end ?? new Date(Date.now() + daysAhead * 86_400_000).toISOString();
  const url = new URL(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events"
  );
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "250");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Calendar list error (${res.status})`);
  }
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      etag?: string;
      status?: string;
      location?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };
  return (data.items ?? []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || "(Untitled meeting)",
    start: ev.start?.dateTime || ev.start?.date || "",
    end: ev.end?.dateTime || ev.end?.date || "",
    location: ev.location,
    htmlLink: ev.htmlLink,
    etag: ev.etag,
    status: ev.status,
  }));
}

export async function deleteCalendarEvent(
  accessToken: string, match: CalendarEventItem
): Promise<CalendarEventItem> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
      match.id
    )}`,
    {
      method: "DELETE",
      headers: { "If-Match": match.etag!, Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(`Calendar delete error (${res.status})`);
  }
  return match;
}

export async function updateCalendarEvent(
  accessToken: string, match: CalendarEventItem, intent: CalendarIntent, timeZone: string
): Promise<CalendarEventItem> {
  const patch: Record<string, unknown> = {};
  if (intent.title) patch.summary = intent.title;
  if (intent.description) patch.description = intent.description;
  if (intent.startIso) patch.start = { dateTime: intent.startIso, timeZone };
  if (intent.endIso) patch.end = { dateTime: intent.endIso, timeZone };

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
      match.id
    )}`,
    {
      method: "PATCH",
      headers: {
        "If-Match": match.etag!,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(patch),
    }
  );
  if (!res.ok) {
    throw new Error(`Calendar update error (${res.status})`);
  }
  const ev = (await res.json()) as {
    id: string;
    summary?: string;
    htmlLink?: string;
    location?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  };
  return {
    id: ev.id,
    summary: ev.summary || match.summary,
    start: ev.start?.dateTime || match.start,
    end: ev.end?.dateTime || match.end,
    location: ev.location,
    htmlLink: ev.htmlLink,
  };
}

export async function fetchYouTubeOverview(accessToken: string, channelOnly = false): Promise<{
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoItem[];
  topComments: YouTubeCommentItem[];
}> {
  const chUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
  chUrl.searchParams.set("part", "snippet,statistics,contentDetails");
  chUrl.searchParams.set("mine", "true");

  const chRes = await fetch(chUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!chRes.ok) {
    const errText = await chRes.text();
    throw new Error(`YouTube channel error (${chRes.status}): ${errText}`);
  }

  const chJson = (await chRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
  };

  const rawChannel = chJson.items?.[0];
  if (!rawChannel) {
    return { channel: null, videos: [], topComments: [] };
  }

  const channel: YouTubeChannelStats = {
    id: rawChannel.id,
    title: rawChannel.snippet?.title || "My Channel",
    customUrl: rawChannel.snippet?.customUrl,
    thumbnail:
      rawChannel.snippet?.thumbnails?.medium?.url ||
      rawChannel.snippet?.thumbnails?.default?.url,
    subscriberCount: rawChannel.statistics?.subscriberCount || "0",
    viewCount: rawChannel.statistics?.viewCount || "0",
    videoCount: rawChannel.statistics?.videoCount || "0",
  };

  const uploadsId = rawChannel.contentDetails?.relatedPlaylists?.uploads;
  if (channelOnly || !uploadsId) {
    return { channel, videos: [], topComments: [] };
  }

  const plUrl = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
  plUrl.searchParams.set("part", "snippet,contentDetails");
  plUrl.searchParams.set("playlistId", uploadsId);
  plUrl.searchParams.set("maxResults", "6");

  const plRes = await fetch(plUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!plRes.ok) {
    return { channel, videos: [], topComments: [] };
  }

  const plJson = (await plRes.json()) as {
    items?: Array<{
      contentDetails?: { videoId?: string };
      snippet?: {
        title?: string;
        publishedAt?: string;
        thumbnails?: { medium?: { url?: string } };
      };
    }>;
  };

  const videoIds = (plJson.items ?? [])
    .map((i) => i.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));

  if (videoIds.length === 0) {
    return { channel, videos: [], topComments: [] };
  }

  const vidUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  vidUrl.searchParams.set("part", "snippet,statistics");
  vidUrl.searchParams.set("id", videoIds.join(","));

  const vidRes = await fetch(vidUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  const vidJson = vidRes.ok
    ? ((await vidRes.json()) as {
        items?: Array<{
          id: string;
          snippet?: {
            title?: string;
            publishedAt?: string;
            thumbnails?: { medium?: { url?: string } };
          };
          statistics?: {
            viewCount?: string;
            likeCount?: string;
            commentCount?: string;
          };
        }>;
      })
    : { items: [] };

  const videos: YouTubeVideoItem[] = (vidJson.items ?? []).map((v) => ({
    id: v.id,
    title: v.snippet?.title || "Untitled Video",
    publishedAt: v.snippet?.publishedAt || "",
    thumbnail: v.snippet?.thumbnails?.medium?.url,
    viewCount: v.statistics?.viewCount || "0",
    likeCount: v.statistics?.likeCount || "0",
    commentCount: v.statistics?.commentCount || "0",
  }));

  // Fetch top comments across latest 3 videos
  const topComments: YouTubeCommentItem[] = [];
  await Promise.all(
    videos.slice(0, 3).map(async (video) => {
      try {
        const cUrl = new URL(
          "https://www.googleapis.com/youtube/v3/commentThreads"
        );
        cUrl.searchParams.set("part", "snippet");
        cUrl.searchParams.set("videoId", video.id);
        cUrl.searchParams.set("order", "relevance");
        cUrl.searchParams.set("maxResults", "4");

        const cRes = await fetch(cUrl.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });
        if (!cRes.ok) return;
        const cJson = (await cRes.json()) as {
          items?: Array<{
            id: string;
            snippet?: {
              topLevelComment?: {
                id?: string;
                snippet?: {
                  authorDisplayName?: string;
                  authorProfileImageUrl?: string;
                  textOriginal?: string;
                  textDisplay?: string;
                  likeCount?: number;
                  publishedAt?: string;
                };
              };
            };
          }>;
        };

        for (const item of cJson.items ?? []) {
          const top = item.snippet?.topLevelComment;
          if (!top?.id || !top.snippet) continue;
          topComments.push({
            commentId: top.id,
            videoId: video.id,
            videoTitle: video.title,
            authorDisplayName: top.snippet.authorDisplayName || "Viewer",
            authorProfileImageUrl: top.snippet.authorProfileImageUrl,
            textDisplay:
              top.snippet.textOriginal || top.snippet.textDisplay || "",
            likeCount: top.snippet.likeCount ?? 0,
            publishedAt: top.snippet.publishedAt || "",
          });
        }
      } catch {
        // Comments might be disabled on some videos
      }
    })
  );

  topComments.sort((a, b) => b.likeCount - a.likeCount);

  return {
    channel,
    videos,
    topComments: topComments.slice(0, 8),
  };
}

export async function postYouTubeCommentReply(
  accessToken: string,
  parentId: string,
  textOriginal: string
): Promise<{ id: string }> {
  const url = new URL("https://www.googleapis.com/youtube/v3/comments");
  url.searchParams.set("part", "snippet");

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      snippet: {
        parentId,
        textOriginal,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`YouTube reply error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string };
  return { id: data.id };
}
