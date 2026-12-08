"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Brain,
  Calendar,
  CheckCircle2,
  Ear,
  Laptop,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Square,
  Sunrise,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DesktopLinkModal } from "@/components/DesktopLinkModal";
import { UltronCore } from "@/components/UltronCore";
import {
  autoPairDesktopAgent,
  describeDesktopAction,
  parseDesktopCommand,
  runDesktopAction,
  type DesktopAction,
} from "@/lib/desktop";
import {
  DEFAULT_VOICE_PREFS,
  addOrUpdateMemories,
  clearChatHistory,
  getChatHistory,
  getMemories,
  getRelevantMemories,
  getVoicePrefs,
  saveChatHistory,
  saveVoicePrefs,
} from "@/lib/storage";
import type {
  CalendarActionResult,
  ChatMessage,
  CoreState,
  MeetingSummaryData,
  MemoryCategory,
  VoicePrefs,
} from "@/lib/types";
import { useUltronVoice } from "@/lib/useUltronVoice";

export default function HomePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [prefs, setPrefs] = useState<VoicePrefs>(DEFAULT_VOICE_PREFS);
  const [memoryCount, setMemoryCount] = useState(0);

  // Desktop automation link status
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const [desktopPaired, setDesktopPaired] = useState(false);

  // Meeting Mode UI state
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingPanelOpen, setMeetingPanelOpen] = useState(false);
  const [meetingSummary, setMeetingSummary] =
    useState<MeetingSummaryData | null>(null);
  const [isSummarizingMeeting, setIsSummarizingMeeting] = useState(false);
  const [meetingError, setMeetingError] = useState<string | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setMessages(getChatHistory());
      setPrefs(getVoicePrefs());
      setMemoryCount(getMemories().length);
    });

    const syncDesktopLink = () => {
      void autoPairDesktopAgent().then((res) =>
        setDesktopPaired(res.online && res.paired)
      );
    };
    syncDesktopLink();

    const intervalId = setInterval(syncDesktopLink, 10_000);
    window.addEventListener("focus", syncDesktopLink);
    return () => {
      cancelAnimationFrame(id);
      clearInterval(intervalId);
      window.removeEventListener("focus", syncDesktopLink);
    };
  }, []);

  // Scroll inside the chat container only (never expand or jump the outer page)
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages, isThinking]);

  const updatePrefs = useCallback((patch: Partial<VoicePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  }, []);

  const speakRef = useRef<
    ((text: string) => Promise<"elevenlabs" | "browser" | "none">) | null
  >(null);

  const sendToUltron = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isThinking) return;

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        timestamp: new Date().toISOString(),
      };

      const nextHistory = [...messagesRef.current, userMsg];
      setMessages(nextHistory);
      saveChatHistory(nextHistory);
      setInput("");

      // 1. Instant local fast-path for desktop commands (<50ms, skips Gemini roundtrip)
      const fastAction = parseDesktopCommand(text);
      if (fastAction) {
        const res = await runDesktopAction(fastAction);
        const replyText = res.ok
          ? `${res.message} Done, Boss.`
          : res.message;

        let ttsSource: "elevenlabs" | "browser" | "none" = "none";
        if (prefs.autoSpeak && speakRef.current) {
          ttsSource = await speakRef.current(replyText);
        }

        const assistantMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: replyText,
          timestamp: new Date().toISOString(),
          desktopAction: {
            label: describeDesktopAction(fastAction),
            ok: res.ok,
            message: res.message,
          },
          ttsSource,
        };
        const finalMessages = [...nextHistory, assistantMsg];
        setMessages(finalMessages);
        saveChatHistory(finalMessages);
        return;
      }

      // 2. Gemini Brain
      setIsThinking(true);
      try {
        const relevantMemories = getRelevantMemories(text, 12);
        const timeZone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: nextHistory.slice(-6).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            relevantMemories,
            currentTimeIso: new Date().toISOString(),
            timeZone,
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          memoriesToSave?: Array<{ category: MemoryCategory; content: string }>;
          calendarAction?: CalendarActionResult;
          desktopAction?: DesktopAction | null;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || "Ultron core failed to respond.");
        }

        const savedFacts: string[] = [];
        if (data.memoriesToSave && data.memoriesToSave.length > 0) {
          addOrUpdateMemories(
            data.memoriesToSave.map((m) => ({
              category: m.category,
              content: m.content,
              source: "chat",
            }))
          );
          for (const m of data.memoriesToSave) {
            savedFacts.push(m.content);
          }
          setMemoryCount(getMemories().length);
        }

        let desktopNote = undefined;
        if (data.desktopAction) {
          const dRes = await runDesktopAction(data.desktopAction);
          desktopNote = {
            label: describeDesktopAction(data.desktopAction),
            ok: dRes.ok,
            message: dRes.message,
          };
        }

        const replyText =
          data.reply || "Systems ready, Boss. Give me your next command.";

        setIsThinking(false);

        let ttsSource: "elevenlabs" | "browser" | "none" = "none";
        if (prefs.autoSpeak && speakRef.current) {
          ttsSource = await speakRef.current(replyText);
        }

        const assistantMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: replyText,
          timestamp: new Date().toISOString(),
          memoriesSaved: savedFacts.length > 0 ? savedFacts : undefined,
          calendarAction: data.calendarAction,
          desktopAction: desktopNote,
          ttsSource,
        };

        const finalMessages = [...nextHistory, assistantMsg];
        setMessages(finalMessages);
        saveChatHistory(finalMessages);
      } catch (err) {
        setIsThinking(false);
        const errMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content:
            err instanceof Error
              ? `Neural core alert, Boss: ${err.message}`
              : "Neural core encountered an unexpected anomaly, Boss.",
          timestamp: new Date().toISOString(),
        };
        const finalMessages = [...nextHistory, errMsg];
        setMessages(finalMessages);
        saveChatHistory(finalMessages);
      }
    },
    [isThinking, prefs.autoSpeak]
  );

  const voice = useUltronVoice({
    speechLang: prefs.speechLang,
    alwaysListen: prefs.alwaysListen,
    isBusy: isThinking,
    onCommand: sendToUltron,
  });

  useEffect(() => {
    speakRef.current = voice.speak;
  }, [voice.speak]);

  const coreState: CoreState = voice.isMeetingRecording
    ? "meeting"
    : voice.isSpeaking
    ? "speaking"
    : isThinking
    ? "thinking"
    : voice.isListening
    ? "listening"
    : "idle";

  async function handleStopAndSummarizeMeeting() {
    voice.stopMeetingMode();
    const transcript = voice.meetingTranscript.trim();
    if (transcript.length < 12) {
      setMeetingError(
        "Captured transcript is too short. Let the meeting run longer or paste notes."
      );
      return;
    }

    setIsSummarizingMeeting(true);
    setMeetingError(null);
    try {
      const res = await fetch("/api/meeting/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript,
          titleHint: meetingTitle.trim() || undefined,
        }),
      });
      const data = (await res.json()) as MeetingSummaryData & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to summarize meeting.");
      }

      setMeetingSummary(data);
      addOrUpdateMemories([
        {
          category: "meeting",
          content: `${data.title}: ${data.memoryEntry}`,
          source: "meeting",
        },
        ...data.actionItems.slice(0, 4).map((item) => ({
          category: "task" as const,
          content: `[${data.title}] ${item}`,
          source: "meeting" as const,
        })),
      ]);
      setMemoryCount(getMemories().length);

      if (prefs.autoSpeak) {
        await voice.speak(
          `Meeting summarized and archived to memory, Boss. ${data.summary}`
        );
      }
    } catch (err) {
      setMeetingError(
        err instanceof Error ? err.message : "Meeting summarization failed."
      );
    } finally {
      setIsSummarizingMeeting(false);
    }
  }

  function handleMicPress() {
    if (voice.isSpeaking) {
      voice.stopSpeaking();
      return;
    }
    if (voice.isListening) {
      voice.stopListening();
    } else {
      voice.startListening();
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 pb-8 space-y-4">
      {/* Top Quick Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !prefs.alwaysListen;
              updatePrefs({ alwaysListen: next });
              if (!next) {
                voice.stopListening();
              } else {
                voice.startListening();
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition ${
              prefs.alwaysListen
                ? "border-[#00e5ff]/70 bg-[#00e5ff]/15 text-[#00e5ff] shadow-[0_0_14px_rgba(0,229,255,0.22)]"
                : "border-white/12 bg-black/55 text-[#8b93a7] hover:text-white"
            }`}
          >
            <Ear className="h-3.5 w-3.5" />
            <span>
              Always Listen: {prefs.alwaysListen ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              updatePrefs({
                speechLang: prefs.speechLang === "en-IN" ? "en-US" : "en-IN",
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-black/55 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#8b93a7] hover:text-white transition"
          >
            <span>{prefs.speechLang === "en-IN" ? "EN + Hinglish" : "EN-US"}</span>
          </button>

          <button
            type="button"
            onClick={() => updatePrefs({ autoSpeak: !prefs.autoSpeak })}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition ${
              prefs.autoSpeak
                ? "border-[#ff3046]/45 bg-[#ff3046]/10 text-white"
                : "border-white/12 bg-black/55 text-[#8b93a7]"
            }`}
          >
            {prefs.autoSpeak ? (
              <Volume2 className="h-3.5 w-3.5 text-[#ff3046]" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span>{prefs.autoSpeak ? "Voice ON" : "Muted"}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDesktopModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition ${
              desktopPaired
                ? "border-[#00e5ff]/55 bg-[#00e5ff]/12 text-[#00e5ff]"
                : "border-white/12 bg-black/55 text-[#8b93a7] hover:border-[#00e5ff]/40 hover:text-white"
            }`}
          >
            <Laptop className="h-3.5 w-3.5" />
            <span>{desktopPaired ? "Laptop Linked" : "Link Laptop"}</span>
          </button>

          <Link
            href="/memory"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-black/55 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#8b93a7] hover:border-[#00e5ff]/50 hover:text-white transition"
          >
            <Brain className="h-3.5 w-3.5 text-[#00e5ff]" />
            <span>{memoryCount} Memories</span>
          </Link>
        </div>
      </div>

      {/* Main Split Dashboard: Large 3D AI Orb Left | Fixed-Height Scrollable Chat Right */}
      <div className="grid gap-5 lg:grid-cols-[430px_1fr] items-stretch">
        {/* LEFT PANEL: 3D AI Orb + Core Controls + Redesigned Morning Brief CTA */}
        <section className="hud-panel hud-panel-red relative flex flex-col justify-between rounded-3xl p-5 sm:p-6">
          <div className="flex flex-col items-center">
            <UltronCore
              state={coreState}
              audioLevel={voice.audioLevel}
              onClick={handleMicPress}
            />

            {voice.interimTranscript && (
              <div className="mt-3 w-full rounded-xl border border-[#00e5ff]/40 bg-[#00e5ff]/10 px-3.5 py-2 text-center font-mono text-xs text-[#00e5ff]">
                {voice.interimTranscript}
              </div>
            )}

            {voice.voiceError && (
              <div className="mt-3 w-full rounded-xl border border-[#ff3046]/45 bg-[#ff3046]/12 px-3.5 py-2 text-xs text-[#ff9aa4]">
                {voice.voiceError}
              </div>
            )}
          </div>

          {/* Redesigned Core Action Cluster */}
          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-center gap-3">
              {/* Redesigned Core Mic Button */}
              <button
                type="button"
                onClick={handleMicPress}
                disabled={!voice.speechSupported && !voice.isSpeaking}
                className={`group relative flex h-16 flex-1 items-center justify-center gap-2.5 rounded-2xl border font-display text-xs font-bold uppercase tracking-[0.18em] transition-all active:scale-[0.98] ${
                  voice.isListening
                    ? "border-[#00e5ff] bg-gradient-to-r from-[#ff3046] to-[#d41935] text-white shadow-[0_0_30px_rgba(255,48,70,0.65)]"
                    : voice.isSpeaking
                    ? "border-[#00e5ff]/80 bg-[#00e5ff]/15 text-[#00e5ff] shadow-[0_0_24px_rgba(0,229,255,0.3)]"
                    : "border-[#ff3046]/70 bg-gradient-to-r from-[#ff3046]/25 via-[#ff3046]/15 to-[#00e5ff]/10 text-white shadow-[0_0_24px_rgba(255,48,70,0.28)] hover:border-[#ff3046] hover:shadow-[0_0_32px_rgba(255,48,70,0.48)]"
                } disabled:opacity-45`}
              >
                {voice.isSpeaking ? (
                  <>
                    <Square className="h-4 w-4 fill-current" />
                    <span>Stop Audio</span>
                  </>
                ) : voice.isListening ? (
                  <>
                    <MicOff className="h-5 w-5 animate-pulse" />
                    <span>Listening...</span>
                  </>
                ) : (
                  <>
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ff3046] text-white shadow-[0_0_12px_rgba(255,48,70,0.7)]">
                      <Mic className="h-4 w-4" />
                    </span>
                    <span>Activate Core</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMeetingPanelOpen((prev) => !prev);
                  if (!voice.isMeetingRecording && !meetingPanelOpen) {
                    setMeetingSummary(null);
                    setMeetingError(null);
                  }
                }}
                title="Meeting Mode"
                className={`flex h-16 items-center justify-center gap-2 rounded-2xl border px-4 font-mono text-[11px] uppercase tracking-wider transition ${
                  voice.isMeetingRecording || meetingPanelOpen
                    ? "border-[#ff3046] bg-[#ff3046]/20 text-white shadow-[0_0_20px_rgba(255,48,70,0.3)]"
                    : "border-white/12 bg-black/60 text-[#c9d1e0] hover:border-[#00e5ff]/50 hover:text-white"
                }`}
              >
                <Radio
                  className={`h-4 w-4 ${
                    voice.isMeetingRecording ? "text-[#ff3046] animate-ping" : "text-[#00e5ff]"
                  }`}
                />
                <span>{voice.isMeetingRecording ? "Live" : "Meeting"}</span>
              </button>
            </div>

            {/* Redesigned Morning Brief Button */}
            <Link
              href="/brief"
              className="group flex items-center justify-between rounded-2xl border border-amber-400/35 bg-gradient-to-r from-[#ff3046]/15 via-amber-500/10 to-[#00e5ff]/10 px-4 py-3 transition hover:border-amber-300/65 hover:shadow-[0_0_24px_rgba(251,191,36,0.18)]"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                  <Sunrise className="h-4 w-4" />
                </span>
                <div>
                  <div className="font-display text-xs font-bold uppercase tracking-wider text-white">
                    Morning Brief
                  </div>
                  <div className="font-mono text-[10px] text-[#9aa3b8]">
                    Calendar, YouTube &amp; Watchlist Intel
                  </div>
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 text-amber-300 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          </div>
        </section>

        {/* RIGHT PANEL: Fixed-Height Scrollable Chat Console */}
        <section className="hud-panel flex h-[520px] lg:h-[calc(100dvh-11.5rem)] min-h-[480px] max-h-[700px] flex-col overflow-hidden rounded-3xl">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[#ff3046] shadow-[0_0_8px_#ff3046]" />
              <h2 className="font-display text-xs font-bold uppercase tracking-[0.22em] text-white">
                Tactical Comms
              </h2>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearChatHistory();
                  setMessages([]);
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#8b93a7] hover:bg-white/5 hover:text-[#ff3046] transition"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>

          {/* Internal Scrollable Messages Container */}
          <div
            ref={chatScrollRef}
            className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-3"
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center px-2">
                <p className="font-mono text-xs text-[#8b93a7]">
                  Voice &amp; text channel ready, Boss. Try a command:
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2 max-w-md">
                  {[
                    "Ultron, open Chrome",
                    "Search Next.js 16 on Google",
                    "Meeting kal 4 baje set karo",
                    "What's on my calendar today?",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void sendToUltron(sample)}
                      className="rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-[#d6dce8] hover:border-[#00e5ff]/50 hover:bg-[#00e5ff]/10 transition"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={`flex w-full ${isUser ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        isUser
                          ? "rounded-br-sm border border-[#00e5ff]/35 bg-[#00e5ff]/12 text-white"
                          : "rounded-bl-sm border border-[#ff3046]/30 bg-[#12131d] text-[#f4f5f8]"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-wider">
                        <span className={isUser ? "text-[#00e5ff]" : "text-[#ff3046]"}>
                          {isUser ? "Boss" : "ULTRON"}
                        </span>
                        <span className="text-[#8b93a7]/70">
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      <p className="whitespace-pre-wrap">{msg.content}</p>

                      {msg.desktopAction && (
                        <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px]">
                          <Laptop
                            className={`h-3.5 w-3.5 shrink-0 ${
                              msg.desktopAction.ok ? "text-[#00e5ff]" : "text-[#ff3046]"
                            }`}
                          />
                          <span className="text-[#d6dce8]">
                            {msg.desktopAction.label} — {msg.desktopAction.message}
                          </span>
                        </div>
                      )}

                      {msg.memoriesSaved && msg.memoriesSaved.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                          {msg.memoriesSaved.map((fact, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 rounded-full border border-[#00e5ff]/30 bg-[#00e5ff]/10 px-2.5 py-0.5 font-mono text-[10px] text-[#00e5ff]"
                            >
                              <Brain className="h-2.5 w-2.5" />
                              {fact}
                            </span>
                          ))}
                        </div>
                      )}

                      {msg.calendarAction && (
                        <div className="mt-2.5 rounded-xl border border-white/15 bg-black/50 p-3 text-xs space-y-1.5">
                          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#00e5ff]">
                            <Calendar className="h-3.5 w-3.5" />
                            <span>Google Calendar</span>
                          </div>
                          <p className="text-[#d6dce8]">{msg.calendarAction.message}</p>

                          {msg.calendarAction.events &&
                            msg.calendarAction.events.length > 0 && (
                              <ul className="space-y-1 pt-1">
                                {msg.calendarAction.events.slice(0, 5).map((ev) => (
                                  <li
                                    key={ev.id}
                                    className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-1 text-[11px]"
                                  >
                                    <span className="truncate text-white">{ev.summary}</span>
                                    <span className="shrink-0 font-mono text-[#00e5ff]">
                                      {new Date(ev.start).toLocaleTimeString([], {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}

                          {msg.calendarAction.event?.htmlLink && (
                            <a
                              href={msg.calendarAction.event.htmlLink}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block font-mono text-[11px] text-[#00e5ff] underline"
                            >
                              Open in Google Calendar →
                            </a>
                          )}
                          {msg.calendarAction.status === "needs_auth" && (
                            <a
                              href="/api/auth/google?mode=readonly&returnTo=/"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#00e5ff]/20 border border-[#00e5ff]/50 px-3 py-1 font-mono text-[11px] text-[#00e5ff]"
                            >
                              Sign in with Google
                            </a>
                          )}
                          {msg.calendarAction.status === "needs_write_scope" && (
                            <a
                              href="/api/auth/google?mode=calendar_write&returnTo=/"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff3046]/20 border border-[#ff3046]/50 px-3 py-1 font-mono text-[11px] text-white"
                            >
                              Grant Calendar Write Scope
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {isThinking && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm border border-[#ff3046]/30 bg-[#12131d] px-4 py-3 font-mono text-xs text-[#00e5ff]">
                  ULTRON is calculating response...
                </div>
              </div>
            )}
          </div>

          {/* Docked Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendToUltron(input);
            }}
            className="shrink-0 flex items-center gap-2 border-t border-white/10 bg-black/45 p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Command Ultron... ("Open Chrome", "Meeting kal 4 baje set karo")'
              className="flex-1 rounded-xl border border-white/10 bg-[#05050a] px-3.5 py-2.5 text-sm text-white placeholder:text-[#8b93a7]/65 focus:border-[#00e5ff]/55 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isThinking || !input.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#ff3046] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white shadow-[0_0_18px_rgba(255,48,70,0.4)] hover:bg-[#ff475b] disabled:opacity-40 transition"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>
      </div>

      {/* Expandable Meeting Mode Drawer */}
      {meetingPanelOpen && (
        <section className="hud-panel hud-panel-red rounded-3xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold tracking-wider text-white uppercase">
                Meeting Mode // Live Speaker Capture
              </h2>
              <p className="text-xs text-[#8b93a7]">
                Put your call on speaker. Ultron captures the transcript, summarizes
                decisions &amp; action items, and saves them to Memory.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!voice.isMeetingRecording ? (
                <button
                  type="button"
                  onClick={voice.startMeetingMode}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#ff3046] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white shadow-[0_0_20px_rgba(255,48,70,0.5)] hover:bg-[#ff475b]"
                >
                  <Radio className="h-3.5 w-3.5" />
                  Start Listening
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopAndSummarizeMeeting}
                  disabled={isSummarizingMeeting}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#00e5ff] bg-[#00e5ff]/20 px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#00e5ff] hover:bg-[#00e5ff]/30"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isSummarizingMeeting ? "Summarizing..." : "Stop & Summarize"}
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={meetingTitle}
              onChange={(e) => setMeetingTitle(e.target.value)}
              placeholder="Optional meeting title (e.g. Client Sync)"
              className="rounded-xl border border-white/10 bg-[#09090f] px-3 py-2 text-xs text-white placeholder:text-[#8b93a7]/60 focus:border-[#00e5ff]/60 focus:outline-none"
            />
            {!voice.isMeetingRecording &&
              voice.meetingTranscript.trim().length >= 12 && (
                <button
                  type="button"
                  onClick={handleStopAndSummarizeMeeting}
                  disabled={isSummarizingMeeting}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-2 font-mono text-xs uppercase text-white hover:bg-[#ff3046]/25"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#ff3046]" />
                  {isSummarizingMeeting
                    ? "Generating Summary..."
                    : "Summarize Captured Transcript"}
                </button>
              )}
          </div>

          <textarea
            rows={4}
            value={voice.meetingTranscript}
            onChange={(e) => voice.setMeetingTranscript(e.target.value)}
            placeholder="Live captured speech appears here..."
            className="w-full rounded-xl border border-white/10 bg-[#050509] p-3 font-mono text-xs text-[#d6dce8] placeholder:text-[#8b93a7]/50 focus:border-[#00e5ff]/50 focus:outline-none"
          />

          {meetingError && (
            <p className="text-xs text-[#ff7685]">{meetingError}</p>
          )}

          {meetingSummary && (
            <div className="rounded-xl border border-[#00e5ff]/35 bg-[#00e5ff]/5 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-white">
                  {meetingSummary.title}
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#00e5ff]/15 px-2.5 py-0.5 font-mono text-[10px] text-[#00e5ff]">
                  <CheckCircle2 className="h-3 w-3" />
                  Saved to Memory
                </span>
              </div>
              <p className="text-xs text-[#d6dce8] leading-relaxed">
                {meetingSummary.summary}
              </p>
              {meetingSummary.keyDecisions.length > 0 && (
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#00e5ff]">
                    Key Decisions
                  </div>
                  <ul className="mt-1 list-disc pl-4 text-xs text-[#c7cfdf] space-y-0.5">
                    {meetingSummary.keyDecisions.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
              {meetingSummary.actionItems.length > 0 && (
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#ff3046]">
                    Action Items
                  </div>
                  <ul className="mt-1 list-disc pl-4 text-xs text-[#c7cfdf] space-y-0.5">
                    {meetingSummary.actionItems.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <DesktopLinkModal
        open={desktopModalOpen}
        onClose={() => setDesktopModalOpen(false)}
        onStatusChange={(online, paired) => setDesktopPaired(online && paired)}
      />
    </div>
  );
}
