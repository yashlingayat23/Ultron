"use client";

import { disconnectDesktop } from "@/lib/desktop";
import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Copy,
  Globe,
  LogOut,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  PlaySquare,
} from "lucide-react";
import type {
  CalendarEventItem,
  GoogleAuthStatus,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeDraftAssistantResult,
  YouTubeVideoItem,
} from "@/lib/types";

export default function GoogleHubPage() {
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Calendar state
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("16:00");
  const [creatingEvent, setCreatingEvent] = useState(false);

  // YouTube state
  const [channel, setChannel] = useState<YouTubeChannelStats | null>(null);
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [topComments, setTopComments] = useState<YouTubeCommentItem[]>([]);
  const [loadingYouTube, setLoadingYouTube] = useState(false);
  const [assistant, setAssistant] =
    useState<YouTubeDraftAssistantResult | null>(null);
  const [generatingAssist, setGeneratingAssist] = useState(false);
  const [editedDrafts, setEditedDrafts] = useState<Record<string, string>>({});
  const [posting, setPosting] = useState<string | null>(null);
  const [postedIds, setPostedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/auth/status", { cache: "no-store" });
      const data = (await res.json()) as GoogleAuthStatus;
      setStatus(data);
    } catch {
      setError("Failed to check Google connection status.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const loadCalendar = useCallback(async () => {
    setLoadingCalendar(true);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch(
        `/api/google/calendar/today?timeZone=${encodeURIComponent(tz)}`
      );
      const data = (await res.json()) as {
        events?: CalendarEventItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Calendar fetch failed.");
      setEvents(data.events ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch calendar."
      );
    } finally {
      setLoadingCalendar(false);
    }
  }, []);

  const loadYouTube = useCallback(async () => {
    setLoadingYouTube(true);
    try {
      const res = await fetch("/api/google/youtube/overview");
      const data = (await res.json()) as {
        channel?: YouTubeChannelStats | null;
        videos?: YouTubeVideoItem[];
        topComments?: YouTubeCommentItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "YouTube fetch failed.");
      setChannel(data.channel ?? null);
      setVideos(data.videos ?? []);
      setTopComments(data.topComments ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load YouTube.");
    } finally {
      setLoadingYouTube(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");

    const params = new URLSearchParams(window.location.search);
    const authErr = params.get("auth_error");
    const errMessages: Record<string, string> = {
      owner_required: "This deployment is limited to the owner. Public sign-in must be enabled by the administrator.",
      verified_email_required: "Sign in using a verified Google email address.",
      integration_account_mismatch: "Connect this integration using the same Google account that signed in to Ultron.",
      sign_in_first: "Sign in to Ultron before connecting a Google integration.",
      access_denied:
        "Google sign-in was cancelled or blocked (add your Gmail to Test Users in Google Cloud Console).",
      invalid_oauth_state:
        "OAuth session expired or state mismatched. Please click Sign in with Google again.",
      oauth_not_configured:
        "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set in environment variables.",
      token_exchange_failed:
        "Google token exchange failed. Check GOOGLE_CLIENT_SECRET and Redirect URI.",
      missing_access_token: "Google did not return an access token.",
    };

    fetch("/api/auth/status", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: GoogleAuthStatus) => {
        if (!active) return;
        setNewDate(`${yyyy}-${mm}-${dd}`);
        if (authErr && !(authErr === "owner_required" && data.publicSignIn)) {
          setError(errMessages[authErr] || `Google OAuth error: ${authErr}`);
        }
        setStatus(data);
        setLoadingStatus(false);
        if (data.connected) {
          if (data.hasCalendarRead) void loadCalendar();
          if (data.hasYoutubeRead) void loadYouTube();
        }
      })
      .catch(() => {
        if (!active) return;
        setError("Failed to check Google connection status.");
        setLoadingStatus(false);
      });

    return () => {
      active = false;
    };
  }, [loadCalendar, loadYouTube]);

  async function handleLogout() {
    await disconnectDesktop(false).catch(() => undefined);
    await fetch("/api/auth/logout", { method: "POST" });
    setEvents([]);
    setChannel(null);
    setVideos([]);
    setTopComments([]);
    setAssistant(null);
    await loadStatus();
    window.location.replace("/google");
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newDate || !newTime) return;
    setCreatingEvent(true);
    setError(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const startDate = new Date(`${newDate}T${newTime}:00`);
      const endDate = new Date(startDate.getTime() + 45 * 60 * 1000);

      const res = await fetch("/api/google/calendar/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timeZone: tz,
          intent: {
            title: newTitle.trim(),
            startIso: startDate.toISOString(),
            endIso: endDate.toISOString(),
          },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to create event.");
      setNewTitle("");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Calendar create failed.");
    } finally {
      setCreatingEvent(false);
    }
  }

  async function handleGenerateYouTubeIdeas() {
    if (!channel) return;
    setGeneratingAssist(true);
    setError(null);
    try {
      const res = await fetch("/api/google/youtube/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, videos, topComments }),
      });
      const data = (await res.json()) as YouTubeDraftAssistantResult & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to generate drafts.");
      data.commentReplies = data.commentReplies.flatMap(r => {
        const original = topComments.find(c => c.commentId === r.commentId);
        return original ? [{...r, author: original.authorDisplayName, originalComment: original.textDisplay}] : [];
      });
      setAssistant(data);
      const map: Record<string, string> = {};
      for (const r of data.commentReplies) {
        map[r.commentId] = r.draftReply;
      }
      setEditedDrafts(map);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "YouTube AI assistant failed."
      );
    } finally {
      setGeneratingAssist(false);
    }
  }

  async function handleApproveAndPostReply(commentId: string) {
    const text = (editedDrafts[commentId] || "").trim();
    if (!text || posting || postedIds[commentId] || !topComments.some(c => c.commentId === commentId)) return;
    setPosting(commentId);
    setError(null);
    try {
      const res = await fetch("/api/google/youtube/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parentCommentId: commentId,
          replyText: text,
          approved: true,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to post reply.");
      setPostedIds((prev) => ({ ...prev, [commentId]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Post reply failed.");
    } finally {
      setPosting(null);
    }
  }

  async function handleCopyDraft(commentId: string, text: string) {
    try { await navigator.clipboard.writeText(text); } catch { setError("Could not copy. Select the text manually."); return; }
    setCopiedId(commentId);
    setTimeout(() => setCopiedId(null), 1800);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-6 pb-12">
      {/* OAuth Status Banner */}
      <section className="hud-panel hud-panel-cyan rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#00e5ff]/50 bg-[#00e5ff]/10">
              <Globe className="h-5 w-5 text-[#00e5ff]" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-wider text-white uppercase">
                Google Command Hub
              </h1>
              <p className="text-xs text-[#8b93a7]">
                {status?.connected ? (status.isOwner ? "Owner account" : "You can control this laptop through the local agent. Cloud AI and cloud voice are owner-only.") : status?.publicSignIn ? "Sign in with any verified Google account." : "Sign in to Ultron first."} Connect Calendar and YouTube separately.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {loadingStatus ? (
              <span className="font-mono text-xs text-[#8b93a7]">
                Checking OAuth...
              </span>
            ) : !status?.configured ? (
              <span className="rounded-xl border border-[#ff3046]/40 bg-[#ff3046]/10 px-3 py-2 font-mono text-xs text-[#ff8a96]">
                Set GOOGLE_CLIENT_ID &amp; GOOGLE_CLIENT_SECRET in .env.local (restart server) or Vercel Env Vars (then redeploy)
              </span>
            ) : !status.signInEnabled ? (
              <p className="text-sm text-amber-200">Google sign-in hasn’t been enabled on this deployment.</p>
            ) : !status.connected ? (
              <a
                href="/api/auth/google?mode=identity&returnTo=/"
                className="inline-flex items-center gap-2 rounded-xl bg-[#00e5ff] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-black shadow-[0_0_20px_rgba(0,229,255,0.45)] hover:bg-[#49eeff]"
              >
                <ShieldCheck className="h-4 w-4" />
                Sign in with Google
              </a>
            ) : (
              <>
                <span className="rounded-xl border border-[#00e5ff]/35 bg-[#00e5ff]/10 px-3 py-1.5 font-mono text-xs text-[#00e5ff]">
                  {status.email || status.name || "Connected"}
                </span>
                {(!status.hasCalendarRead || !status.hasYoutubeRead) && (
                  <a className="rounded-xl bg-cyan-300 px-4 py-2 text-sm font-semibold text-black"
                    href="/api/auth/google?mode=readonly&returnTo=/google">Connect Calendar and YouTube</a>
                )}
                {!status.hasCalendarWrite && (
                  <a
                    href="/api/auth/google?mode=calendar_write&returnTo=/google"
                    className="rounded-xl border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-1.5 font-mono text-xs text-white hover:bg-[#ff3046]/25"
                  >
                    + Enable Calendar Write
                  </a>
                )}
                {!status.hasYoutubeWrite && (
                  <a
                    href="/api/auth/google?mode=youtube_write&returnTo=/google"
                    className="rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-[#d6dce8] hover:border-[#00e5ff]/50"
                  >
                    + Enable YouTube Post
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-black/60 px-3 py-1.5 font-mono text-xs text-[#8b93a7] hover:text-[#ff3046]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>

        {status?.configured && !status.connected && status.redirectUri && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3.5 py-2.5 text-xs">
            <div className="font-mono text-[11px] text-[#8b93a7] break-all">
              Google OAuth Redirect URI:{" "}
              <span className="text-[#00e5ff]">{status.redirectUri}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                handleCopyDraft("oauth-redirect-uri", status.redirectUri!)
              }
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 font-mono text-[11px] text-white hover:bg-white/5"
            >
              <Copy className="h-3 w-3 text-[#00e5ff]" />
              {copiedId === "oauth-redirect-uri" ? "Copied URI" : "Copy URI"}
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-[#ff3046]/40 bg-[#ff3046]/10 px-4 py-2.5 text-xs text-[#ff8a96]">
            {error}
          </div>
        )}
      </section>

      {status?.connected && (status.hasCalendarRead || status.hasYoutubeRead) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Calendar Section */}
          <section className="hud-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#00e5ff]" />
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                  Today&apos;s Meetings
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadCalendar()}
                disabled={loadingCalendar}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 font-mono text-[11px] text-[#8b93a7] hover:text-white"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loadingCalendar ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>

            {loadingCalendar ? <p>Loading calendar…</p> : events.length === 0 ? (
              <p className="rounded-2xl border border-white/10 bg-black/40 p-4 font-mono text-xs text-[#8b93a7]">
                No meetings scheduled for today, Boss.
              </p>
            ) : (
              <div className="space-y-2.5">
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-2xl border border-white/10 bg-black/50 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-white">
                          {ev.summary}
                        </h3>
                        <p className="mt-0.5 font-mono text-[11px] text-[#00e5ff]">
                          {!ev.start.includes("T") ? "All day" : new Date(ev.start).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          {ev.end.includes("T") && "– "}
                          {ev.end.includes("T") && new Date(ev.end).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        {ev.location && (
                          <p className="mt-0.5 text-xs text-[#8b93a7]">
                            {ev.location}
                          </p>
                        )}
                      </div>
                      {ev.htmlLink && (
                        <a
                          href={ev.htmlLink}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-[10px] text-[#8b93a7] underline hover:text-white"
                        >
                          Open
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Create Meeting */}
            <form
              onSubmit={handleCreateEvent}
              className="rounded-2xl border border-white/10 bg-black/40 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#ff3046]">
                <CalendarPlus className="h-4 w-4" />
                <span>Quick Schedule Event</span>
              </div>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Meeting title..."
                className="w-full rounded-xl border border-white/10 bg-[#050509] px-3 py-2 text-xs text-white focus:border-[#00e5ff]/60 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="Meeting date" type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="rounded-xl border border-white/10 bg-[#050509] px-3 py-2 font-mono text-xs text-white"
                />
                <input
                  aria-label="Meeting time" type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="rounded-xl border border-white/10 bg-[#050509] px-3 py-2 font-mono text-xs text-white"
                />
              </div>
              {status.hasCalendarWrite ? (
                <button
                  type="submit"
                  disabled={creatingEvent || !newTitle.trim()}
                  className="w-full rounded-xl bg-[#ff3046] py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#ff475b] disabled:opacity-40"
                >
                  {creatingEvent ? "Scheduling..." : "Create Calendar Event"}
                </button>
              ) : (
                <a
                  href="/api/auth/google?mode=calendar_write&returnTo=/google"
                  className="block w-full rounded-xl border border-[#ff3046]/50 bg-[#ff3046]/15 py-2 text-center font-mono text-xs uppercase tracking-wider text-white hover:bg-[#ff3046]/25"
                >
                  Grant Calendar Write Access to Create
                </a>
              )}
            </form>
          </section>

          {/* YouTube Section */}
          <section className="hud-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PlaySquare className="h-5 w-5 text-[#ff3046]" />
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                  YouTube Studio Intel
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadYouTube()}
                disabled={loadingYouTube}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 font-mono text-[11px] text-[#8b93a7] hover:text-white"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loadingYouTube ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>

            {loadingYouTube ? <p>Loading channel…</p> : !channel ? (
              <p className="rounded-2xl border border-white/10 bg-black/40 p-4 font-mono text-xs text-[#8b93a7]">
                No YouTube channel found on this Google account.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-2xl border border-white/10 bg-black/50 p-3 text-center">
                    <div className="font-display text-lg font-bold text-white">
                      {Number(channel.subscriberCount).toLocaleString()}
                    </div>
                    <div className="font-mono text-[10px] uppercase text-[#00e5ff]">
                      Subscribers
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/50 p-3 text-center">
                    <div className="font-display text-lg font-bold text-white">
                      {Number(channel.viewCount).toLocaleString()}
                    </div>
                    <div className="font-mono text-[10px] uppercase text-[#ff3046]">
                      Total Views
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/50 p-3 text-center">
                    <div className="font-display text-lg font-bold text-white">
                      {Number(channel.videoCount).toLocaleString()}
                    </div>
                    <div className="font-mono text-[10px] uppercase text-[#8b93a7]">
                      Videos
                    </div>
                  </div>
                </div>

                {/* Latest Videos */}
                <div>
                  <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#8b93a7] mb-2">
                    Latest Videos
                  </h3>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {videos.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-xl border border-white/10 bg-black/45 p-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">
                            {v.title}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[#8b93a7]">
                            {Number(v.viewCount).toLocaleString()} views ·{" "}
                            {Number(v.likeCount).toLocaleString()} likes ·{" "}
                            {Number(v.commentCount).toLocaleString()} comments
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateYouTubeIdeas}
                  disabled={generatingAssist}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3046] to-[#cc1b33] py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white shadow-[0_0_20px_rgba(255,48,70,0.4)] hover:opacity-95 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {generatingAssist
                    ? "Analyzing Channel..."
                    : "Suggest Video Ideas & Draft Comment Replies"}
                </button>
              </>
            )}
          </section>
        </div>
      )}

      {/* AI Video Ideas + Draft Comment Replies (Boss Approval Required) */}
      {assistant && (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="hud-panel hud-panel-red rounded-3xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              AI Video Ideas &amp; Titles
            </h2>
            {assistant.videoIdeas.map((idea, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-white/10 bg-black/50 p-3.5 space-y-1.5"
              >
                <div className="text-sm font-semibold text-white">
                  {idea.title}
                </div>
                <div className="text-xs text-[#00e5ff]">Hook: {idea.hook}</div>
                <div className="text-xs text-[#8b93a7]">{idea.whyItWorks}</div>
              </div>
            ))}
          </div>

          <div className="hud-panel hud-panel-cyan rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#00e5ff]" />
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                  Draft Comment Replies
                </h2>
              </div>
              <span className="font-mono text-[10px] uppercase text-[#ff3046]">
                Approval Required
              </span>
            </div>

            {assistant.commentReplies.length === 0 ? (
              <p className="text-xs text-[#8b93a7]">
                No top comments available to draft replies for.
              </p>
            ) : (
              assistant.commentReplies.map((item) => {
                const draft = editedDrafts[item.commentId] ?? item.draftReply;
                const isPosted = postedIds[item.commentId];
                return (
                  <div
                    key={item.commentId}
                    className="rounded-2xl border border-white/10 bg-black/55 p-3.5 space-y-2"
                  >
                    <div className="text-[11px] font-mono text-[#8b93a7]">
                      {item.author}: &ldquo;{item.originalComment}&rdquo;
                    </div>
                    <textarea
                      rows={2}
                      value={draft}
                      onChange={(e) =>
                        setEditedDrafts((prev) => ({
                          ...prev,
                          [item.commentId]: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-white/15 bg-[#050509] p-2.5 text-xs text-white focus:border-[#00e5ff] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyDraft(item.commentId, draft)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 font-mono text-[11px] text-[#d6dce8] hover:bg-white/5"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedId === item.commentId ? "Copied" : "Copy Draft"}
                      </button>

                      {isPosted ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#00e5ff]/15 px-2.5 py-1 font-mono text-[11px] text-[#00e5ff]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Posted
                        </span>
                      ) : status?.hasYoutubeWrite ? (
                        <button
                          type="button"
                          disabled={!!posting || !draft.trim()}
                          onClick={() =>
                            void handleApproveAndPostReply(item.commentId)
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#ff3046] px-3 py-1 font-mono text-[11px] font-semibold text-white hover:bg-[#ff475b]"
                        >
                          <Send className="h-3 w-3" />
                          Approve &amp; Post
                        </button>
                      ) : (
                        <a
                          href="/api/auth/google?mode=youtube_write&returnTo=/google"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#ff3046]/50 bg-[#ff3046]/15 px-2.5 py-1 font-mono text-[11px] text-white"
                        >
                          Grant Post Scope to Publish
                        </a>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
    </div>
  );
}
