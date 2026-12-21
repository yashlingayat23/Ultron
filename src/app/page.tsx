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
import {directOpenApp} from "@/lib/desktopCommands";
import {
  beginDesktopTurn,
  pingDesktopAgent,
  reconnectDesktop,
  describeDesktopAction,
  parseDesktopSteps,
  runDesktopAction,
} from "@/lib/desktop";
import {
  DEFAULT_VOICE_PREFS,
  addOrUpdateMemories,
  clearChatHistory,
  getChatHistory, archive, saveDraft, readDraft, historyFor,
  getMemories,
  isSignedInProfile,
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
import { planOptions } from "@/lib/desktopPlan";
import { updateLease } from "@/lib/micLease";
import { attachBackgroundWake,reserveBrowserMic } from "@/lib/backgroundWake";

export default function HomePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [actionHint,setActionHint] = useState("");
  const [requestError,setRequestError] = useState("");
  const [prefs, setPrefs] = useState<VoicePrefs>(DEFAULT_VOICE_PREFS);
  const [memoryCount, setMemoryCount] = useState(0);

  // Desktop automation link status
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const turn = useRef<AbortController | null>(null);
  const [desktopPaired, setDesktopPaired] = useState(false);

  // Meeting Mode UI state
  const [past,setPast] = useState<MeetingSummaryData[]>([]);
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
      setPast(historyFor("meetings"));
      setMessages(getChatHistory());
      setPrefs(getVoicePrefs());
      setMemoryCount(getMemories().length);
    });

    let active = true;
    let sync=0;
    let releaseBrowser:(()=>void)|undefined;
    const syncDesktopLink = async () => {
      const request=++sync;
      const paired = await reconnectDesktop();
      if (active && request===sync){
        if(!paired){
          const {nativeMic}=await pingDesktopAgent();
          if(!active || request!==sync)return;
          if(!releaseBrowser){
            updateLease(!!nativeMic);
            if(nativeMic)releaseBrowser=reserveBrowserMic(()=>{
              releaseBrowser=undefined;
              if(active)updateLease(true);
            });
          }
        }else{
          releaseBrowser?.();
          releaseBrowser=undefined;
        }
        setDesktopPaired(paired);
      }
    };
    const revoked=()=>{releaseBrowser?.();releaseBrowser=undefined;sync++;updateLease(true);setDesktopPaired(false);turn.current?.abort();void syncDesktopLink();};
    window.addEventListener("ultron-revoked",revoked);
    void syncDesktopLink();
    const timer = setInterval(syncDesktopLink, 15000);
    window.addEventListener("focus", syncDesktopLink);
    window.addEventListener("online", syncDesktopLink);
    return () => {
      active = false;
      releaseBrowser?.();
      updateLease(false);
      window.removeEventListener("ultron-revoked",revoked);
      clearInterval(timer);
      cancelAnimationFrame(id);
      window.removeEventListener("focus", syncDesktopLink);
      window.removeEventListener("online", syncDesktopLink);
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

  const busy = useRef(false);
  const stopAudio = useRef<() => void>(() => {});
  const onLink = useCallback((online:boolean,paired:boolean) => setDesktopPaired(online && paired), []);
  useEffect(() => () => turn.current?.abort(), []);

  const sendToUltron = useCallback(
    async (rawText: string, started=Date.now()) => {
      const text = rawText.trim();
      if (!text || busy.current) return;
      busy.current = true;
      setRequestError("");
      setIsThinking(true);
      stopAudio.current();
      const controller = new AbortController();
      turn.current = controller;

      const web = /^(?:web|research)\s+/i.test(text);
      const goal = text.match(/^(?:hey )?(?:ultron[, ]+)?plan (?:a )?(?:desktop|laptop) task[,: ]+(.+)$/i)?.[1];
      let steps = web ? [] : parseDesktopSteps(text);
      const userMsg: ChatMessage = {
        localOnly: !!goal || steps.length > 0,
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        timestamp: new Date().toISOString(),
      };

      const previous = messagesRef.current;
      const nextHistory = [...previous, userMsg].slice(-59);
      setMessages(nextHistory);
      setInput("");

      try {
        if (steps.some(step=>step.type==="type_text"))
          throw new Error("Typing into other apps is unavailable. Use Live in Act mode and say Session draft followed by your text.");
        const control=steps.length===1 && ["shortcut","click","scroll"].includes(steps[0].type);
        if (!control && steps.some(step=>["click","scroll","shortcut"].includes(step.type)))
          throw new Error("Submit a single control command at a time.");
        if (steps.some(step=>step.type==="shortcut" && !["page up","page down"].includes(step.key||"")))
          throw new Error("Only Page Up and Page Down are supported in a focused local document.");
        if (steps.some(step=>step.type==="click") && (!control || !/\b(enable|disable|turn on|turn off) /i.test(text)))
          throw new Error("Use enable or disable with one exact local checkbox name. General clicks are unavailable.");
        const direct = !goal && steps.length === 1 && steps[0].type === "open_app" &&
          directOpenApp(text) === steps[0].app;
        if (goal || steps.length) await beginDesktopTurn(controller.signal,started,control || direct ? text : "");
        if (goal) {
          const response = await fetch("/api/desktop/plan", {
            method:"POST",headers:{"Content-Type":"application/json"},
            signal:controller.signal,body:JSON.stringify({goal}),
          });
          const plan = await response.json();
          if (!response.ok) throw new Error(plan.error || "Could not plan this task.");
          const commands: string[] = plan.steps;
          if (!Array.isArray(commands) || !commands.length || commands.length > 5 ||
              commands.some(item=>!planOptions.includes(item) || parseDesktopSteps(item).length !== 1))
            throw new Error("No complete supported plan. Try individual commands.");
          steps = commands.flatMap(parseDesktopSteps);
        }
        if (steps.length) {
          const batch = !!goal || steps.length > 1;
          if (batch && !window.confirm("Run these steps in order?\n\n" + steps.map((step,i)=>
            (i+1)+". "+describeDesktopAction(step)).join("\n"))) throw new Error("Plan cancelled.");
          const results = [];
          for (const step of steps) {
            const sensitive = ["close_app","lock_screen","media","open_url","new_tab"].includes(step.type);
            const detail = describeDesktopAction(step) + " " + (step.type === "new_tab" ? step.url || "" : "");
            const approved = !sensitive || window.confirm(detail);
            if (controller.signal.aborted) return;
            setActionHint(step.type==="workday"?"Workday · Approve local interruption listening in Windows. Speak to stop.":["inspect","click","scroll","shortcut","copy_word"].includes(step.type)
              ? "Switch to the target window within 3 seconds, then check the Windows prompt."
              : describeDesktopAction(step) + " · Check Windows for a confirmation.");
            const outcome = approved ? await runDesktopAction(step,controller.signal) : {ok:false,message:"Cancelled."};
            if (controller.signal.aborted) return;
            results.push(outcome);
            if (!outcome.ok) break;
          }
          const result = {ok:results.every(r=>r.ok),message:results.map(r=>r.message).join(" ")};
          const answer: ChatMessage = {id:crypto.randomUUID(),role:"assistant",content:result.message,localOnly:true,
            timestamp:new Date().toISOString(),desktopAction:{label:steps.slice(0,results.length).map(describeDesktopAction).join(" → "),...result}};
          const final = [...nextHistory,answer];
          messagesRef.current = final;
          setMessages(final);
          saveChatHistory(final);
          if (prefs.autoSpeak) {
            const privateOutput = steps.some(step=>["inspect","screen","shortlist","click","shortcut","copy_word","scroll"].includes(step.type));
            void speakRef.current?.(privateOutput ? (result.ok ? "Done. Check the details in Core." : "Please check the laptop command in Core.") : result.message);
          }
          return;
        }
        const relevantMemories = getRelevantMemories(text, 12);
        const timeZone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

        const res = await fetch(web ? "/api/research" : "/api/chat", {
          signal:controller.signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(web ? {web:true,prompt:text} : {
            message: text,
            history: nextHistory.slice(0,-1).filter(m=>!m.localOnly && !m.desktopAction).slice(-6).map((m) => ({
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
          answer?: string;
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

        const replyText = data.answer || data.reply || "Please repeat that.";
        if (prefs.autoSpeak) void speakRef.current?.(replyText.split("\n\nSources\n")[0]);

        const assistantMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: replyText,
          timestamp: new Date().toISOString(),
          memoriesSaved: savedFacts.length > 0 ? savedFacts : undefined,
          calendarAction: data.calendarAction,
        };

        const finalMessages = [...nextHistory, assistantMsg];
        messagesRef.current = finalMessages;
        setMessages(finalMessages);
        saveChatHistory(finalMessages);
      } catch (err) {
        if (controller.signal.aborted) return;
        setRequestError(err instanceof Error ? err.message : "Request failed. Try again.");
        messagesRef.current = previous;
        setMessages(previous);
        setInput(draft => draft || text);
      } finally {
        busy.current = false;
        setActionHint("");
        setIsThinking(false);
      }
    },
    [prefs.autoSpeak]
  );

  const [confirming,setConfirming] = useState(false);
  const voice = useUltronVoice({
    speechLang: prefs.speechLang,
    alwaysListen: prefs.alwaysListen,
    localWake: prefs.localWake,
    wakeWordEnabled: prefs.wakeWordEnabled,
    isBusy: isThinking || confirming || isSummarizingMeeting,
    onCommand: sendToUltron,
  });

  const handleWake = useRef<(command:string,started:number)=>void>(()=>{});
  useEffect(() => {
    handleWake.current = (command,started) => {
      if (!command) {
        if (!voice.micArmed && !voice.isListening) voice.startListening();
      } else if (parseDesktopSteps(command).length) {
        void sendToUltron(command,started);
      } else {
        // Review before sending a background transcript to a cloud provider.
        setInput(command);
      }
    };
  },[sendToUltron,voice]);

  useEffect(() => {
    if (!desktopPaired || !isSignedInProfile()) return;
    return attachBackgroundWake((command,started)=>handleWake.current(command,started));
  },[desktopPaired]);

  useEffect(() => {
    speakRef.current = voice.speak;
    stopAudio.current = voice.stopSpeaking;
  }, [voice.speak,voice.stopSpeaking]);

  useEffect(() => {
    if (voice.meetingTranscript) saveDraft(voice.meetingTranscript);
  }, [voice.meetingTranscript]);

  const coreState: CoreState = voice.isMeetingRecording
    ? "meeting"
    : voice.isSpeaking
    ? "speaking"
    : isThinking
    ? "thinking"
    : voice.isListening
    ? "listening"
    : "idle";

  async function confirmCalendar(id:string,ticket?:string) {
    if (confirming || busy.current) return;
    setConfirming(true);
    busy.current = true;
    let message = "Cancelled. No changes made.";
    try {
      if (ticket) {
        const response = await fetch("/api/google/calendar/confirm", {method:"POST",
          headers:{"Content-Type":"application/json"}, body:JSON.stringify({ticket})});
        const result = await response.json();
        message = result.message || result.error;
      }
    } catch { message = "Could not verify the result. Check Google Calendar."; }
    finally {
      const next = messagesRef.current.map(m => m.id === id ? {...m,content:message,calendarAction:undefined} : m);
      messagesRef.current = next;
      setMessages(next);
      saveChatHistory(next);
      busy.current = false;
      setConfirming(false);
    }
  }

  async function handleStopAndSummarizeMeeting() {
    if (isSummarizingMeeting) return;
    setIsSummarizingMeeting(true);
    const transcript = (await voice.stopMeetingMode()).trim();
    if (transcript.length < 12) {
      setIsSummarizingMeeting(false);
      setMeetingError(
        "Captured transcript is too short. Let the meeting run longer or paste notes."
      );
      return;
    }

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

      archive("meetings",data);
      setPast(historyFor("meetings"));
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
    if (voice.isMeetingRecording || isThinking || confirming || isSummarizingMeeting) return;
    if (voice.isSpeaking) {
      voice.stopSpeaking();
      return;
    }
    if (voice.isListening || voice.micArmed) {
      voice.stopListening();
    } else {
      voice.startListening();
    }
  }

  useEffect(() => {
    const key = (event:KeyboardEvent) => {
      if (event.key === "Escape") {
        voice.stopSpeaking();
        voice.stopListening();
        setDesktopModalOpen(false);
      }
      if (event.ctrlKey && event.code === "Space" && !event.repeat && !desktopModalOpen) {
        event.preventDefault();
        handleMicPress();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown",key);
  });

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-4 pt-4 pb-8 space-y-4">
      {/* Unified Status Chips Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs rounded-xl border border-white/15 px-3 py-2">
            <Ear size={15}/> Voice mode
            <select className="bg-[#121217]" value={!prefs.alwaysListen ? "manual" : prefs.localWake ? "local" : prefs.wakeWordEnabled ? "wake" : "continuous"}
              onChange={e => {
                voice.stopListening();
                updatePrefs({alwaysListen:e.target.value !== "manual",wakeWordEnabled:["local","wake"].includes(e.target.value),localWake:e.target.value === "local"});
              }}>
              <option value="manual">Push to talk</option>
              <option value="wake">Hey Ultron</option>
              {isSignedInProfile() && <option value="local">Local wake · Whisper</option>}
              <option value="continuous">Always listen</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() =>
              updatePrefs({
                speechLang: prefs.speechLang === "en-IN" ? "en-US" : "en-IN",
              })
            }
            aria-label={`Switch speech language, currently ${
              prefs.speechLang === "en-IN" ? "English plus Hinglish" : "English US"
            }`}
            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-2 rounded-xl border border-white/10 bg-[#0c0c10] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[#b2aeb8] hover:border-white/20 hover:text-[#f2f1f4] transition-colors"
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#b2aeb8]" />
            <span>{prefs.speechLang === "en-IN" ? "EN + Hinglish" : "EN-US"}</span>
          </button>

          <button
            type="button"
            aria-pressed={prefs.autoSpeak}
            onClick={() => updatePrefs({ autoSpeak: !prefs.autoSpeak })}
            className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-2 rounded-xl border px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors ${
              prefs.autoSpeak
                ? "border-[#ff2a3d]/45 bg-[#ff2a3d]/10 text-[#f2f1f4]"
                : "border-white/10 bg-[#0c0c10] text-[#b2aeb8] hover:border-white/20 hover:text-[#f2f1f4]"
            }`}
          >
            {prefs.autoSpeak ? (
              <Volume2 className="h-3.5 w-3.5 text-[#ff2a3d]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[#8a8694]" aria-hidden="true" />
            )}
            <span>{prefs.autoSpeak ? "Voice ON" : "Muted"}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(isSignedInProfile() || process.env.NODE_ENV === "development") && <button
            type="button"
            onClick={() => setDesktopModalOpen(true)}
            className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-2 rounded-xl border px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors ${
              desktopPaired
                ? "border-white/16 bg-[#121217] text-[#f2f1f4] hover:border-[#ff2a3d]/45"
                : "border-white/10 bg-[#0c0c10] text-[#b2aeb8] hover:border-white/20 hover:text-[#f2f1f4]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                desktopPaired
                  ? "bg-[#22d3ee] shadow-[0_0_6px_rgba(34,211,238,0.65)]"
                  : "bg-[#8a8694]"
              }`}
            />
            <Laptop className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{desktopPaired ? "Laptop Linked" : "Link Laptop"}</span>
          </button>}

          <Link
            href="/memory"
            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-2 rounded-xl border border-white/10 bg-[#0c0c10] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[#b2aeb8] hover:border-[#ff2a3d]/45 hover:text-[#f2f1f4] transition-colors"
          >
            <Brain className="h-3.5 w-3.5 text-[#ff2a3d]" aria-hidden="true" />
            <span>{memoryCount} Memories</span>
          </Link>
        </div>
      </div>

      {/* Main Split Dashboard: 3D AI Orb Left | Fixed-Height Scrollable Comms Right */}
      <div className="grid gap-5 lg:grid-cols-[minmax(340px,420px)_1fr] items-stretch">
        {/* LEFT PANEL: 3D AI Orb + Core Controls + Morning Brief Card */}
        <section className="hud-panel hud-panel-red relative flex flex-col justify-between rounded-3xl p-5 sm:p-6">
          {/* Subtle corner HUD ticks */}
          <span aria-hidden="true" className="pointer-events-none absolute top-3 left-3 h-3 w-3 border-t border-l border-[#ff2a3d]/45 rounded-tl-sm" />
          <span aria-hidden="true" className="pointer-events-none absolute top-3 right-3 h-3 w-3 border-t border-r border-[#ff2a3d]/45 rounded-tr-sm" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-3 left-3 h-3 w-3 border-b border-l border-[#ff2a3d]/45 rounded-bl-sm" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-3 right-3 h-3 w-3 border-b border-r border-[#ff2a3d]/45 rounded-br-sm" />

          <div className="flex flex-col items-center">
            <UltronCore
              state={coreState}
              audioLevel={voice.audioLevel}
              listeningMode={!prefs.alwaysListen ? "Push to talk" : prefs.localWake ? "Hey Ultron · Local English · Keep Core open" : prefs.wakeWordEnabled ? "Say Hey Ultron, then your command" : "Listening continuously · Tap to pause"}
              onClick={handleMicPress}
            />

            {voice.interimTranscript && (
              <div className="mt-3 w-full rounded-xl border border-[#ff2a3d]/35 bg-[#ff2a3d]/10 px-3.5 py-2 text-center font-mono text-xs text-[#f2f1f4]">
                {voice.interimTranscript}
              </div>
            )}

            {voice.voiceError && (
              <div
                role="alert"
                className="mt-3 w-full rounded-xl border border-[#ff2a3d]/50 bg-[#ff2a3d]/14 px-3.5 py-2 text-xs text-[#ffd1d6]"
              >
                {voice.voiceError}
              </div>
            )}
          </div>

          {/* Core Action Cluster */}
          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-center gap-3">
              {/* Primary Listen Button */}
              <button
                type="button"
                onClick={handleMicPress}
                disabled={!voice.speechSupported && !voice.isSpeaking}
                className={`group relative flex min-h-[56px] h-14 flex-1 items-center justify-center gap-2.5 rounded-2xl border font-display text-xs font-bold uppercase tracking-[0.18em] transition-all active:scale-[0.985] ${
                  voice.isListening
                    ? "animate-ultron-breath border-[#ff5c6c] bg-gradient-to-r from-[#ff2a3d] to-[#b81424] text-[#f2f1f4] shadow-[0_0_24px_rgba(255,42,61,0.35)]"
                    : voice.isSpeaking
                    ? "border-[#ff2a3d]/70 bg-[#ff2a3d]/18 text-[#f2f1f4] shadow-[0_0_18px_rgba(255,42,61,0.22)]"
                    : "border-[#ff2a3d]/60 bg-gradient-to-r from-[#ff2a3d]/22 to-[#8a0f1c]/28 text-[#f2f1f4] shadow-[0_0_18px_rgba(255,42,61,0.18)] hover:border-[#ff2a3d] hover:bg-[#ff2a3d]/28"
                } disabled:opacity-45`}
              >
                {voice.isSpeaking ? (
                  <>
                    <Square className="h-4 w-4 fill-current text-[#ff5c6c]" aria-hidden="true" />
                    <span>Stop Audio</span>
                  </>
                ) : voice.isListening ? (
                  <>
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                    <span>Pause mic</span>
                  </>
                ) : (
                  <>
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ff2a3d] text-[#f2f1f4] shadow-[0_0_10px_rgba(255,42,61,0.5)]">
                      <Mic className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span>Activate Core</span>
                  </>
                )}
              </button>

              {/* Secondary Meeting Button */}
              <button
                type="button"
                onClick={() => {
                  setMeetingPanelOpen((prev) => !prev);
                  if (!voice.isMeetingRecording && !meetingPanelOpen) {
                    setMeetingSummary(null);
                    setMeetingError(null);
                  }
                }}
                aria-expanded={meetingPanelOpen}
                title="Meeting Mode"
                className={`flex min-h-[56px] h-14 items-center justify-center gap-2 rounded-2xl border px-4 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  voice.isMeetingRecording || meetingPanelOpen
                    ? "border-[#ff2a3d]/65 bg-[#ff2a3d]/18 text-[#f2f1f4]"
                    : "border-white/12 bg-[#0c0c10] text-[#b2aeb8] hover:border-white/25 hover:text-[#f2f1f4]"
                }`}
              >
                <Radio
                  aria-hidden="true"
                  className={`h-4 w-4 ${
                    voice.isMeetingRecording ? "text-[#ff2a3d]" : "text-[#8a8694]"
                  }`}
                />
                <span>{voice.isMeetingRecording ? "Live" : "Meeting"}</span>
              </button>
            </div>

            {/* Redesigned Morning Brief Card */}
            <Link
              href="/brief"
              className="group flex min-h-[56px] items-center justify-between rounded-2xl border border-[#f59e0b]/30 bg-gradient-to-r from-[#ff2a3d]/12 via-[#f59e0b]/10 to-[#121217] px-4 py-3 transition-colors hover:border-[#f59e0b]/60 hover:bg-[#161318]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#f59e0b]/35 bg-[#f59e0b]/12 text-[#fbbf24]">
                  <Sunrise className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-xs font-bold uppercase tracking-wider text-[#f2f1f4]">
                    Morning Brief
                  </div>
                  <div className="truncate font-mono text-[10px] text-[#b2aeb8]">
                    Calendar, YouTube &amp; Watchlist Intel
                  </div>
                </div>
              </div>
              <ArrowUpRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#fbbf24] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              />
            </Link>
          </div>
        </section>

        {/* RIGHT PANEL: Fixed-Height Scrollable Tactical Comms */}
        <section className="hud-panel flex h-[480px] sm:h-[520px] lg:h-[calc(100dvh-11.5rem)] min-h-[440px] max-h-[700px] flex-col overflow-hidden rounded-3xl">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[#ff2a3d] shadow-[0_0_8px_rgba(255,42,61,0.7)]"
              />
              <h2 className="font-display text-xs font-bold uppercase tracking-[0.22em] text-[#f2f1f4]">
                Tactical Comms
              </h2>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  turn.current?.abort();
                  messagesRef.current = [];
                  voice.stopSpeaking();
                  clearChatHistory();
                  setRequestError("");
                  setMessages([]);
                }}
                aria-label="Clear chat history"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#b2aeb8] hover:bg-white/[0.05] hover:text-[#ff5c6c] transition-colors"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {/* Internal Scrollable Messages Container */}
          <div
            ref={chatScrollRef}
            aria-live="polite"
            aria-label="Conversation history"
            className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-3.5"
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center px-2">
                <p className="font-mono text-xs text-[#b2aeb8]">
                  Voice &amp; text channel ready, Boss. Try a command:
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2 max-w-md">
                  {[
                    "Web latest space news",
                    "Ultron, open Chrome",
                    "Search Next.js 16 on Google",
                    "Meeting kal 4 baje set karo",
                    "What's on my calendar today?",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void sendToUltron(sample)}
                      className="min-h-[40px] rounded-full border border-white/12 bg-[#121217] px-3.5 py-1.5 text-xs text-[#f2f1f4] hover:border-[#ff2a3d]/55 hover:bg-[#ff2a3d]/10 transition-colors"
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
                    className={`animate-msg-rise flex w-full ${
                      isUser ? "justify-end" : "justify-start"
                    }`}
                  >
                    <div
                      className={`max-w-[86%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        isUser
                          ? "rounded-br-sm border border-[#ff2a3d]/35 bg-[#1d1015] text-[#f2f1f4]"
                          : "rounded-bl-sm border border-white/10 border-l-2 border-l-[#ff2a3d] bg-[#121217] text-[#f2f1f4]"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.14em]">
                        <span
                          className={
                            isUser
                              ? "text-[#e5b3ba] font-semibold"
                              : "text-[#ff5c6c] font-semibold"
                          }
                        >
                          {isUser ? "Boss" : "ULTRON"}
                        </span>
                        <span className="text-[#8a8694]">
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.content}</p>

                      {msg.desktopAction && (
                        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-white/10 bg-[#09090d] px-3 py-1.5 font-mono text-[11px]">
                          <Laptop
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 shrink-0 ${
                              msg.desktopAction.ok ? "text-[#34d399]" : "text-[#ff2a3d]"
                            }`}
                          />
                          <span className="text-[#b2aeb8]">
                            {msg.desktopAction.label} — {msg.desktopAction.message}
                          </span>
                        </div>
                      )}

                      {msg.memoriesSaved && msg.memoriesSaved.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                          {msg.memoriesSaved.map((fact, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-0.5 font-mono text-[10px] text-[#b2aeb8]"
                            >
                              <Brain className="h-2.5 w-2.5 text-[#ff5c6c]" aria-hidden="true" />
                              <span>{fact}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {msg.calendarAction && (
                        <div className="mt-2.5 rounded-xl border border-white/12 bg-[#09090d] p-3 text-xs space-y-1.5">
                          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#ff5c6c]">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Google Calendar</span>
                          </div>
                          <p className="text-[#d4d0da]">{msg.calendarAction.message}</p>

                          {msg.calendarAction.choices?.length ? <div className="grid gap-2">
                            {msg.calendarAction.choices.map(choice => <button key={choice.ticket} disabled={confirming || isThinking}
                              className="rounded-lg p-3 text-left bg-red-950 border border-red-500/40 break-words"
                              onClick={() => void confirmCalendar(msg.id,choice.ticket)}>Confirm {choice.label}</button>)}
                            <button disabled={confirming || isThinking} onClick={() => void confirmCalendar(msg.id)}>Cancel</button>
                          </div> : null}
                          {msg.calendarAction.events &&
                            msg.calendarAction.events.length > 0 && (
                              <ul className="space-y-1 pt-1">
                                {msg.calendarAction.events.slice(0, 5).map((ev) => (
                                  <li
                                    key={ev.id}
                                    className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[11px]"
                                  >
                                    <span className="truncate text-[#f2f1f4]">
                                      {ev.summary}
                                    </span>
                                    <span className="shrink-0 font-mono text-[#b2aeb8]">
                                      {!ev.start.includes("T") ? ev.start + " · All day" : new Date(ev.start).toLocaleString([], {
                                        day:"numeric", month:"short",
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
                              className="inline-block font-mono text-[11px] text-[#ff5c6c] underline hover:text-[#ff8591]"
                            >
                              Open in Google Calendar →
                            </a>
                          )}
                          {msg.calendarAction.status === "needs_auth" && (
                            <a
                              href="/api/auth/google?mode=readonly&returnTo=/"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ff2a3d]/50 bg-[#ff2a3d]/15 px-3 py-1.5 font-mono text-[11px] text-[#f2f1f4] hover:bg-[#ff2a3d]/25"
                            >
                              Sign in with Google
                            </a>
                          )}
                          {msg.calendarAction.status === "needs_write_scope" && (
                            <a
                              href="/api/auth/google?mode=calendar_write&returnTo=/"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ff2a3d]/50 bg-[#ff2a3d]/20 px-3 py-1.5 font-mono text-[11px] text-[#f2f1f4] hover:bg-[#ff2a3d]/30"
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
                <div className="rounded-2xl rounded-bl-sm border border-white/10 border-l-2 border-l-[#ff2a3d] bg-[#121217] px-4 py-3 font-mono text-xs text-[#b2aeb8]">
                  {actionHint || "ULTRON is calculating response..."}
                </div>
              </div>
            )}
          </div>

          {/* Docked Command Input */}
          {requestError && (
            <div role="alert" className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-amber-200">
              <span>{requestError}</span>
              <button type="button" className="underline" onClick={()=>setRequestError("")}>Dismiss</button>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendToUltron(input);
            }}
            className="shrink-0 flex items-center gap-2 border-t border-white/10 bg-[#09090d]/80 p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Command Ultron"
              placeholder='Command Ultron... ("Open Chrome", "Meeting kal 4 baje set karo")'
              className="min-h-[44px] flex-1 rounded-xl border border-white/12 bg-[#07070a] px-3.5 py-2.5 text-sm text-[#f2f1f4] placeholder:text-[#8a8694] focus:border-[#ff2a3d]/70"
            />
            <button
              type="submit"
              disabled={isThinking || !input.trim()}
              aria-label="Send command"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#ff2a3d] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#f2f1f4] shadow-[0_0_16px_rgba(255,42,61,0.32)] hover:bg-[#e11d2e] disabled:opacity-40 transition-colors"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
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
                  disabled={isSummarizingMeeting || isThinking}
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

          {!voice.isMeetingRecording && <div className="flex gap-3 text-xs">
            <button onClick={() => voice.setMeetingTranscript(readDraft())}>Restore last transcript</button>
            <button onClick={() => {saveDraft("");voice.setMeetingTranscript("");}}>Discard transcript</button>
            {past.length > 0 && <select aria-label="Meeting archive" className="bg-black" value="" onChange={e => setMeetingSummary(past[Number(e.target.value)])}>
              <option value="" disabled>Meeting history</option>{past.map((m,i) => <option key={i} value={i}>{m.title}</option>)}
            </select>}
          </div>}
          <textarea
            aria-label="Meeting transcript"
            readOnly={voice.isMeetingRecording}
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
        onStatusChange={onLink}
      />
    </div>
  );
}
