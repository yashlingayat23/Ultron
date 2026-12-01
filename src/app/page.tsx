"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Brain,
  CalendarPlus,
  CheckCircle2,
  Ear,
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
import { UltronCore } from "@/components/UltronCore";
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

  // Meeting Mode UI state
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingPanelOpen, setMeetingPanelOpen] = useState(false);
  const [meetingSummary, setMeetingSummary] =
    useState<MeetingSummaryData | null>(null);
  const [isSummarizingMeeting, setIsSummarizingMeeting] = useState(false);
  const [meetingError, setMeetingError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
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
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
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
      setIsThinking(true);

      try {
        const relevantMemories = getRelevantMemories(text, 15);
        const timeZone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: nextHistory.slice(-10).map((m) => ({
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

        const replyText =
          data.reply || "Systems ready, Boss. Give me your next command.";

        let ttsSource: "elevenlabs" | "browser" | "none" = "none";
        setIsThinking(false);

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
    wakeWordEnabled: prefs.wakeWordEnabled,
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
    : voice.isListening || voice.wakeAwake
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
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-5 pb-10">
      {/* Top Quick Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              updatePrefs({ wakeWordEnabled: !prefs.wakeWordEnabled })
            }
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition ${
              prefs.wakeWordEnabled
                ? "border-[#00e5ff]/70 bg-[#00e5ff]/15 text-[#00e5ff] shadow-[0_0_14px_rgba(0,229,255,0.25)]"
                : "border-white/15 bg-black/50 text-[#8b93a7] hover:text-white"
            }`}
          >
            <Ear className="h-3.5 w-3.5" />
            <span>
              Wake &ldquo;Hey Ultron&rdquo;:{" "}
              {prefs.wakeWordEnabled ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              updatePrefs({
                speechLang: prefs.speechLang === "en-IN" ? "en-US" : "en-IN",
              })
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#8b93a7] hover:text-white transition"
          >
            <span>
              Voice: {prefs.speechLang === "en-IN" ? "EN + Hinglish" : "EN-US"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => updatePrefs({ autoSpeak: !prefs.autoSpeak })}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition ${
              prefs.autoSpeak
                ? "border-[#ff3046]/50 bg-[#ff3046]/10 text-white"
                : "border-white/15 bg-black/50 text-[#8b93a7]"
            }`}
          >
            {prefs.autoSpeak ? (
              <Volume2 className="h-3.5 w-3.5 text-[#ff3046]" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span>TTS: {prefs.autoSpeak ? "ON" : "MUTE"}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/memory"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#8b93a7] hover:border-[#00e5ff]/50 hover:text-white transition"
          >
            <Brain className="h-3.5 w-3.5 text-[#00e5ff]" />
            <span>{memoryCount} Memories</span>
          </Link>

          <Link
            href="/brief"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/45 bg-[#ff3046]/15 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-white hover:bg-[#ff3046]/25 transition"
          >
            <Sunrise className="h-3.5 w-3.5 text-[#ff3046]" />
            <span>Morning Brief</span>
          </Link>
        </div>
      </div>

      {/* Center Stage: ULTRON Core + Big Mic + Meeting Mode */}
      <section className="hud-panel hud-panel-red relative overflow-hidden rounded-3xl px-4 py-8 sm:px-8">
        <div className="flex flex-col items-center">
          <UltronCore
            state={coreState}
            audioLevel={voice.audioLevel}
            onClick={handleMicPress}
          />

          {/* Live Transcript Pill */}
          {(voice.interimTranscript || voice.wakeAwake) && (
            <div className="mt-4 max-w-xl rounded-2xl border border-[#00e5ff]/40 bg-[#00e5ff]/10 px-4 py-2 text-center font-mono text-xs text-[#00e5ff]">
              {voice.interimTranscript ||
                "Wake phrase detected — listening for your command, Boss..."}
            </div>
          )}

          {voice.voiceError && (
            <div className="mt-3 rounded-xl border border-[#ff3046]/40 bg-[#ff3046]/10 px-3.5 py-2 text-xs text-[#ff8a96]">
              {voice.voiceError}
            </div>
          )}

          {/* Big Mic Button + Secondary Controls */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={handleMicPress}
              disabled={!voice.speechSupported && !voice.isSpeaking}
              className={`group relative flex h-20 w-20 items-center justify-center rounded-full border-2 transition-all active:scale-95 ${
                voice.isListening
                  ? "border-[#00e5ff] bg-[#ff3046] text-white shadow-[0_0_40px_rgba(255,48,70,0.85),0_0_20px_rgba(0,229,255,0.5)] scale-105"
                  : voice.isSpeaking
                  ? "border-[#00e5ff] bg-[#00e5ff]/20 text-[#00e5ff] shadow-[0_0_28px_rgba(0,229,255,0.45)]"
                  : "border-[#ff3046]/80 bg-gradient-to-b from-[#ff3046]/30 to-[#ff3046]/10 text-white shadow-[0_0_32px_rgba(255,48,70,0.45)] hover:border-[#ff3046] hover:shadow-[0_0_45px_rgba(255,48,70,0.7)]"
              } disabled:opacity-45`}
              aria-label={
                voice.isSpeaking
                  ? "Stop Ultron speaking"
                  : voice.isListening
                  ? "Stop listening"
                  : "Talk to Ultron"
              }
            >
              {voice.isSpeaking ? (
                <Square className="h-7 w-7 fill-current" />
              ) : voice.isListening ? (
                <MicOff className="h-8 w-8" />
              ) : (
                <Mic className="h-8 w-8 text-[#ff3046] group-hover:text-white transition-colors" />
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
              className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-3 font-mono text-xs uppercase tracking-wider transition ${
                voice.isMeetingRecording || meetingPanelOpen
                  ? "border-[#ff3046] bg-[#ff3046]/20 text-white shadow-[0_0_22px_rgba(255,48,70,0.3)]"
                  : "border-white/15 bg-black/60 text-[#8b93a7] hover:border-[#00e5ff]/50 hover:text-white"
              }`}
            >
              <Radio
                className={`h-4 w-4 ${
                  voice.isMeetingRecording
                    ? "text-[#ff3046] animate-ping"
                    : "text-[#00e5ff]"
                }`}
              />
              <span>
                {voice.isMeetingRecording
                  ? "Meeting Live..."
                  : "Meeting Mode"}
              </span>
            </button>
          </div>

          <p className="mt-2 font-mono text-[11px] text-[#8b93a7]">
            {voice.isSpeaking
              ? "Tap button to interrupt audio"
              : voice.isListening
              ? "Tap mic to submit voice command"
              : "Tap the big mic to speak (English or Hinglish)"}
          </p>
        </div>

        {/* Meeting Mode Expandable Drawer */}
        {meetingPanelOpen && (
          <div className="mt-6 rounded-2xl border border-[#ff3046]/35 bg-black/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold tracking-wider text-white uppercase">
                  Meeting Mode // Live Speaker Capture
                </h2>
                <p className="text-xs text-[#8b93a7]">
                  Put your call on speaker. Ultron captures the transcript,
                  writes a clean summary + action items, and saves it to Memory.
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
                    {isSummarizingMeeting
                      ? "Summarizing..."
                      : "Stop & Summarize"}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
              placeholder="Live captured speech appears here... (You can also edit or paste call notes)"
              className="mt-3 w-full rounded-xl border border-white/10 bg-[#050509] p-3 font-mono text-xs text-[#d6dce8] placeholder:text-[#8b93a7]/50 focus:border-[#00e5ff]/50 focus:outline-none"
            />

            {meetingError && (
              <p className="mt-2 text-xs text-[#ff7685]">{meetingError}</p>
            )}

            {meetingSummary && (
              <div className="mt-4 rounded-xl border border-[#00e5ff]/35 bg-[#00e5ff]/5 p-4 space-y-3">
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
          </div>
        )}
      </section>

      {/* Text Command Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendToUltron(input);
        }}
        className="hud-panel flex items-center gap-2 rounded-2xl p-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Command Ultron... e.g. "Meeting kal 4 baje set karo" or "Remember my goal is 100k subs"'
          className="flex-1 bg-transparent px-3 py-2.5 text-sm text-white placeholder:text-[#8b93a7]/65 focus:outline-none"
        />
        <button
          type="submit"
          disabled={isThinking || !input.trim()}
          className="inline-flex items-center gap-2 rounded-xl bg-[#ff3046] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white shadow-[0_0_18px_rgba(255,48,70,0.4)] hover:bg-[#ff475b] disabled:opacity-40 transition"
        >
          <Send className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Transmit</span>
        </button>
      </form>

      {/* Chat History */}
      <section className="hud-panel rounded-3xl p-4 sm:p-6">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#ff3046] shadow-[0_0_8px_#ff3046]" />
            <h2 className="font-display text-xs font-bold uppercase tracking-[0.22em] text-white">
              Transmission Log
            </h2>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearChatHistory();
                setMessages([]);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-[#8b93a7] hover:bg-white/5 hover:text-[#ff3046] transition"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        <div className="mt-4 max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {messages.length === 0 ? (
            <div className="py-10 text-center">
              <p className="font-mono text-xs text-[#8b93a7]">
                No transmissions yet, Boss. Tap the mic or try:
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {[
                  "Hey Ultron, introduce yourself",
                  "Mera naam Yash hai, yaad rakhna",
                  "Meeting kal 4 baje set karo",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void sendToUltron(sample)}
                    className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-[#d6dce8] hover:border-[#ff3046]/50 hover:bg-[#ff3046]/10 transition"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "border border-[#00e5ff]/35 bg-[#00e5ff]/10 text-white"
                      : "border border-[#ff3046]/30 bg-[#12121b] text-[#f4f5f8]"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-wider">
                    <span
                      className={
                        msg.role === "user"
                          ? "text-[#00e5ff]"
                          : "text-[#ff3046]"
                      }
                    >
                      {msg.role === "user" ? "Boss" : "ULTRON"}
                    </span>
                    <span className="text-[#8b93a7]/70">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {/* Auto-saved Memory Chips */}
                  {msg.memoriesSaved && msg.memoriesSaved.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                      {msg.memoriesSaved.map((fact, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 rounded-full border border-[#00e5ff]/30 bg-[#00e5ff]/10 px-2.5 py-0.5 font-mono text-[10px] text-[#00e5ff]"
                        >
                          <Brain className="h-2.5 w-2.5" />
                          Saved: {fact}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Calendar Action Card */}
                  {msg.calendarAction && (
                    <div className="mt-2.5 rounded-xl border border-white/15 bg-black/50 p-3 text-xs">
                      <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#00e5ff]">
                        <CalendarPlus className="h-3.5 w-3.5" />
                        <span>Calendar Action</span>
                      </div>
                      <p className="mt-1 text-[#d6dce8]">
                        {msg.calendarAction.message}
                      </p>
                      {msg.calendarAction.event?.htmlLink && (
                        <a
                          href={msg.calendarAction.event.htmlLink}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 inline-block font-mono text-[11px] text-[#00e5ff] underline"
                        >
                          Open in Google Calendar →
                        </a>
                      )}
                      {msg.calendarAction.status === "needs_auth" && (
                        <a
                          href="/api/auth/google?mode=readonly&returnTo=/"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#00e5ff]/20 border border-[#00e5ff]/50 px-3 py-1 font-mono text-[11px] text-[#00e5ff]"
                        >
                          Sign in with Google
                        </a>
                      )}
                      {msg.calendarAction.status === "needs_write_scope" && (
                        <a
                          href="/api/auth/google?mode=calendar_write&returnTo=/"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#ff3046]/20 border border-[#ff3046]/50 px-3 py-1 font-mono text-[11px] text-white"
                        >
                          Grant Calendar Write Scope
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {isThinking && (
            <div className="flex items-start">
              <div className="rounded-2xl border border-[#ff3046]/30 bg-[#12121b] px-4 py-3 font-mono text-xs text-[#00e5ff]">
                ULTRON is calculating response...
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>
      </section>
    </div>
  );
}
