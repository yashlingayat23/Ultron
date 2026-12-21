"use client";

import { getVoicePrefs } from "./storage";
import { wakeCommand } from "./validation";
import { captureMic, micReady, micLease, subscribeMic } from "./micLease";
import { listenLocally } from "./localVoice";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const emptySubscribe = () => () => {};

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export interface UseUltronVoiceOptions {
  speechLang: "en-IN" | "en-US";
  alwaysListen: boolean;
  localWake?: boolean;
  wakeWordEnabled?: boolean;
  isBusy?: boolean;
  onCommand: (transcript: string, started?:number) => void;
}

export function useUltronVoice({
  speechLang,
  alwaysListen,
  localWake = false,
  wakeWordEnabled = true,
  isBusy = false,
  onCommand,
}: UseUltronVoiceOptions) {
  const ready=useSyncExternalStore(subscribeMic,micReady,()=>false);
  const lease=useSyncExternalStore(subscribeMic,micLease,()=>"");
  const speechSupported = useSyncExternalStore(
    emptySubscribe,
    () => localWake ? !!navigator.mediaDevices && !!window.AudioWorkletNode : Boolean(getSpeechRecognitionCtor()),
    () => false
  );

  const [micArmed, setMicArmed] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMeetingRecording, setIsMeetingRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [meetingTranscript, setMeetingTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const onCommandRef = useRef(onCommand);
  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const activeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const continuousRecRef = useRef<SpeechRecognitionLike | null>(null);
  const meetingRecRef = useRef<SpeechRecognitionLike | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);

  const isSpeakingRef = useRef(false);
  const isListeningRef = useRef(false);
  const isMeetingRef = useRef(false);
  const isBusyRef = useRef(isBusy);
  const alwaysListenRef = useRef(alwaysListen);
  const micArmedRef = useRef(micArmed);
  const submittedForTurnRef = useRef(false);

  useEffect(() => {
    isBusyRef.current = isBusy;
  }, [isBusy]);

  useEffect(() => {
    alwaysListenRef.current = alwaysListen;
  }, [alwaysListen]);

  useEffect(() => {
    micArmedRef.current = micArmed;
  }, [micArmed]);

  const playback = useRef<AbortController | null>(null);
  const meetingText = useRef("");
  const wakeUntil = useRef(0);
  useEffect(() => { meetingText.current = meetingTranscript; }, [meetingTranscript]);

  const stopMeter = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    setAudioLevel(0);
  }, []);

  const startAnalyserMeter = useCallback((analyser: AnalyserNode) => {
    const data = new Uint8Array(analyser.frequencyBinCount);
    let last = 0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length / 255;
      if (performance.now() - last > 80) { setAudioLevel(Math.min(1, avg * 2.4)); last = performance.now(); }
      rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const stopSpeaking = useCallback(() => {
    playback.current?.abort();
    playback.current = null;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    stopMeter();
  }, [stopMeter]);

  const speakWithBrowserFallback = useCallback(
    (text: string): Promise<"browser"> => {
      return new Promise((resolve) => {
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
          resolve("browser");
          return;
        }
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = speechLang;
        utter.rate = getVoicePrefs().rate || 1;
        utter.pitch = 0.88;

        isSpeakingRef.current = true;
        setIsSpeaking(true);

        let lastFrame = 0;
        let pulsePhase = 0;
        const pulse = () => {
          if (!isSpeakingRef.current) return;
          if (performance.now() - lastFrame < 80) { rafRef.current = requestAnimationFrame(pulse); return; }
          lastFrame = performance.now();
          pulsePhase += 0.5;
          setAudioLevel(0.35 + Math.abs(Math.sin(pulsePhase)) * 0.45);
          rafRef.current = requestAnimationFrame(pulse);
        };
        rafRef.current = requestAnimationFrame(pulse);

        const done = () => {
          resolve("browser");
        };
        playback.current?.signal.addEventListener("abort", done, {once:true});
        utter.onend = done;
        utter.onerror = done;
        window.speechSynthesis.speak(utter);
      });
    },
    [speechLang]
  );

  const speak = useCallback(
    async (text: string): Promise<"elevenlabs" | "browser" | "none"> => {
      const cleaned = text.trim();
      if (!cleaned) return "none";

      stopSpeaking();
      const session = new AbortController();
      playback.current = session;
      isSpeakingRef.current = true;
      setIsSpeaking(true);
      try {
        continuousRecRef.current?.abort();
      } catch {
        // ignore
      }

      try {
        if (cleaned.length > 2500 || getVoicePrefs().engine === "browser" || !navigator.onLine) return await speakWithBrowserFallback(cleaned);
        const res = await fetch("/api/tts", {
          signal:session.signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: cleaned }),
        });

        if (session.signal.aborted) return "none";
        if (!res.ok) {
          return await speakWithBrowserFallback(cleaned);
        }

        if (!audioElRef.current) {
          audioElRef.current = new Audio();
          audioElRef.current.crossOrigin = "anonymous";
        }
        const audio = audioElRef.current;
        audio.playbackRate = getVoicePrefs().rate || 1;

        if (!audioCtxRef.current) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === "suspended") {
          await audioCtxRef.current.resume().catch(() => undefined);
        }
        if (session.signal.aborted) return "none";
        if (!sourceNodeRef.current) {
          sourceNodeRef.current = audioCtxRef.current.createMediaElementSource(audio);
          analyserRef.current = audioCtxRef.current.createAnalyser();
          analyserRef.current.fftSize = 128;
          sourceNodeRef.current.connect(analyserRef.current);
          analyserRef.current.connect(audioCtxRef.current.destination);
        }

        let objectUrl = "";
        const canStreamMpeg =
          typeof MediaSource !== "undefined" &&
          MediaSource.isTypeSupported("audio/mpeg") &&
          Boolean(res.body);

        if (canStreamMpeg && res.body) {
          const mediaSource = new MediaSource();
          objectUrl = URL.createObjectURL(mediaSource);
          audio.src = objectUrl;

          const reader = res.body.getReader();
          session.signal.addEventListener("abort", () => void reader.cancel().catch(() => {}), {once:true});
          mediaSource.addEventListener(
            "sourceopen",
            async () => {
              try {
                const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
                const appendChunk = (chunk: Uint8Array) =>
                  new Promise<void>((resolve, reject) => {
                    const onEnd = () => {
                      sourceBuffer.removeEventListener("updateend", onEnd);
                      sourceBuffer.removeEventListener("error", onErr);
                      resolve();
                    };
                    const onErr = () => {
                      sourceBuffer.removeEventListener("updateend", onEnd);
                      sourceBuffer.removeEventListener("error", onErr);
                      reject(new Error("SourceBuffer error"));
                    };
                    sourceBuffer.addEventListener("updateend", onEnd);
                    sourceBuffer.addEventListener("error", onErr);
                    const buf = new ArrayBuffer(chunk.byteLength);
                    new Uint8Array(buf).set(chunk);
                    sourceBuffer.appendBuffer(buf);
                  });

                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  if (value && value.byteLength > 0) {
                    await appendChunk(value);
                  }
                }
                if (mediaSource.readyState === "open") {
                  mediaSource.endOfStream();
                }
              } catch {
                if (!session.signal.aborted) audio.dispatchEvent(new Event("error"));
              }
            },
            { once: true }
          );
        } else {
          const blob = await res.blob();
          if (session.signal.aborted) return "none";
          objectUrl = URL.createObjectURL(blob);
          audio.src = objectUrl;
        }

        isSpeakingRef.current = true;
        setIsSpeaking(true);
        if (analyserRef.current) {
          startAnalyserMeter(analyserRef.current);
        }

        const played = await new Promise<boolean>((resolve) => {
          const success = () => finish(true);
          const failed = () => finish(false);
          const timer = setTimeout(failed, 180000);
          function finish(ok:boolean) {
            clearTimeout(timer);
            audio.removeEventListener("ended", success);
            audio.removeEventListener("error", failed);
            session.signal.removeEventListener("abort", failed);
            URL.revokeObjectURL(objectUrl);
            resolve(ok);
          }
          session.signal.addEventListener("abort", failed, {once:true});
          audio.addEventListener("ended", success);
          audio.addEventListener("error", failed);
          audio.play().catch(failed);
        });
        if (session.signal.aborted) return "none";
        if (!played) {
          audio.pause();
          stopMeter();
          return await speakWithBrowserFallback(cleaned);
        }
        return "elevenlabs";
      } catch {
        if (session.signal.aborted) return "none";
        return await speakWithBrowserFallback(cleaned);
      } finally {
        if (playback.current === session) {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
        }
      }
    },
    [speakWithBrowserFallback, startAnalyserMeter, stopMeter, stopSpeaking]
  );

  // Stop listening (also disarms hands-free loop until tapped again)
  const stopListening = useCallback(() => {
    wakeUntil.current = 0;
    micArmedRef.current = false;
    setMicArmed(false);
    try {
      activeRecRef.current?.stop();
    } catch {
      // ignore
    }
    try {
      continuousRecRef.current?.abort();
    } catch {
      // ignore
    }
    continuousRecRef.current = null;
    stopMeter();
    isListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript("");
  }, [stopMeter]);

  // Start listening: in Always-Listen mode arms the continuous loop; otherwise captures one command
  const startListening = useCallback(() => {
    if (!micReady()) {setVoiceError("Microphone in use or waiting for the desktop agent.");return;}
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setVoiceError("Microphone requires HTTPS (or localhost). Open the Vercel HTTPS URL.");
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (localWake && alwaysListen) {
      setVoiceError(null);
      setMicArmed(true);
      return;
    }
    if (!Ctor) {
      setVoiceError(
        "Speech recognition isn't supported in this browser. Use Chrome, Edge, or Safari."
      );
      return;
    }

    setVoiceError(null);
    stopSpeaking();

    if (alwaysListen) {
      setMicArmed(true);
      return;
    }

    try {
      continuousRecRef.current?.abort();
    } catch {
      // ignore
    }
    continuousRecRef.current = null;

    const rec = new Ctor();
    rec.lang = speechLang;
    rec.continuous = false;
    rec.interimResults = true;
    activeRecRef.current = rec;
    submittedForTurnRef.current = false;
    setInterimTranscript("");

    const validMic=captureMic();
    const started=Date.now();
    let finalBuffer = "";


    rec.onstart = () => {
      isListeningRef.current = true;
      setIsListening(true);
    };

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || "";
        if (res.isFinal) {
          finalBuffer += `${text} `;
        } else {
          interim += text;
        }
      }
      const latestTranscript = (finalBuffer + interim).trim();
      setInterimTranscript(latestTranscript);
      if (latestTranscript) {
        setAudioLevel(0.45);
      }
    };

    rec.onerror = (event) => {
      if (event.error === "language-not-supported" && rec.lang !== "en-US") {
        setVoiceError("This language is unavailable. Switch to EN-US and retry.");
        return;
      }
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError(
          "Microphone permission blocked. Allow mic access in browser site settings and retry."
        );
      } else if (event.error === "audio-capture") {
        setVoiceError("No working microphone detected on this device.");
      } else if (event.error === "network") {
        setVoiceError("Speech service network hiccup. Check connection or type below.");
      } else if (event.error !== "no-speech" && event.error !== "aborted") {
        setVoiceError(`Mic error: ${event.error}`);
      }
    };

    rec.onend = () => {
      if(activeRecRef.current!==rec || !validMic())return;
      stopMeter();
      isListeningRef.current = false;
      setIsListening(false);
      activeRecRef.current = null;

      const submitted = finalBuffer.trim();
      setInterimTranscript("");
      if (submitted && !submittedForTurnRef.current && !isMeetingRef.current) {
        submittedForTurnRef.current = true;
        onCommandRef.current(submitted,started);
      }
    };

    try {
      rec.start();
      isListeningRef.current = true;
      setIsListening(true);
    } catch {
      stopMeter();
      isListeningRef.current = false;
      setIsListening(false);
      setVoiceError("Could not start microphone. Tap again to retry.");
    }
  }, [alwaysListen, localWake, speechLang, stopMeter, stopSpeaking]);

  // Arm once at launch or after a mode change. Explicit pauses survive renders.
  useEffect(() => {
    if (!alwaysListen || !speechSupported) return;
    const frame = requestAnimationFrame(() => {
      setVoiceError(null);
      setMicArmed(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [alwaysListen, localWake, wakeWordEnabled, speechSupported]);

  useEffect(()=>subscribeMic(()=>{
    isMeetingRef.current=false;
    for(const rec of [continuousRecRef.current,activeRecRef.current,meetingRecRef.current]){
      try{rec?.abort();}catch{}
    }
    setIsListening(false);
    setIsMeetingRecording(false);
  }),[]);

  // Hands-free loop
  useEffect(() => {
    const validMic=captureMic();
    if (!ready || !micReady() || (localWake && !lease))return;
    if (localWake && alwaysListen && micArmed && !isMeetingRecording && !isSpeaking && !isBusy) {
      return listenLocally(() => {
        setVoiceError(null);
        setIsListening(true);
      }, (text,started) => {
        if (validMic() && micArmedRef.current && !isBusyRef.current && !isSpeakingRef.current && !isMeetingRef.current)
          onCommandRef.current(text,started);
      }, message => {
        setVoiceError(message);
        setMicArmed(false);
        setIsListening(false);
      });
    }
    const Ctor = getSpeechRecognitionCtor();
    if (
      !Ctor ||
      !alwaysListen ||
      !micArmed ||
      isMeetingRecording ||
      isSpeaking ||
      isBusy
    ) {
      try {
        continuousRecRef.current?.abort();
      } catch {
        // ignore
      }
      continuousRecRef.current = null;
      const frame = requestAnimationFrame(() => {
        if (activeRecRef.current) return;
        isListeningRef.current = false;
        setIsListening(false);
        if (!isSpeakingRef.current) stopMeter();
      });
      return () => cancelAnimationFrame(frame);
    }

    let failures = 0;
    let cancelled = false;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let activeLang: string = speechLang;
    const isAndroidOrMobile =
      typeof navigator !== "undefined" &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    const startContinuous = () => {
      if (
        cancelled || !micReady() ||
        !alwaysListenRef.current ||
        !micArmedRef.current ||
        isMeetingRef.current ||
        isSpeakingRef.current ||
        isBusyRef.current
      ) {
        return;
      }

      const rec = new Ctor();
      rec.lang = activeLang;
      // On Android Chrome, continuous=true frequently stalls after one phrase or drops audio;
      // continuous=false with clean auto-restart on onend is rock-solid on mobile.
      rec.continuous = !isAndroidOrMobile;
      rec.interimResults = true;
      continuousRecRef.current = rec;


      const started=Date.now();
      let committed = false;

      rec.onstart = () => {
        if (cancelled) return;
        setVoiceError(null);
        isListeningRef.current = true;
        setIsListening(true);
      };

      rec.onresult = (event) => {
        if (!validMic() || cancelled || !micArmedRef.current || isBusyRef.current || isSpeakingRef.current || isMeetingRef.current) return;
        failures = 0;
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = (result[0]?.transcript || "").trim();
          if (result.isFinal) {

            setInterimTranscript("");
            if (text.length >= 2 && !committed) {
              const command = wakeWordEnabled && Date.now() > wakeUntil.current ? wakeCommand(text) : text;
              if (command === null) continue;
              if (!command) {
                wakeUntil.current = Date.now() + 8000;
                setInterimTranscript("Listening for your command…");
                continue;
              }
              wakeUntil.current = 0;
              committed = true;
              try {
                rec.abort();
              } catch {
                // ignore
              }
              if(validMic())onCommandRef.current(command,started);
              return;
            }
          } else {
            interim += `${text} `;
          }
        }
        const cleaned = interim.trim();
        if (cleaned) {

          setInterimTranscript(cleaned);
          setAudioLevel(0.42);
        }
      };

      rec.onerror = (event) => {
        if (cancelled) return;
        if (event.error === "language-not-supported" && activeLang !== "en-US") {
          activeLang = "en-US";
          return;
        }
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError(
            "Microphone permission blocked. Allow mic access in browser site settings."
          );
          setMicArmed(false);
          cancelled = true;
        } else if (event.error === "audio-capture") {
          setVoiceError("No working microphone detected (or another app is holding the mic).");
          setMicArmed(false);
          cancelled = true;
        } else if (event.error === "network") {
          failures++;
          setVoiceError("Speech service unavailable. Retrying automatically…");
        }
      };

      rec.onend = () => {
        if (cancelled) return;
        setInterimTranscript("");
        setAudioLevel(0);

        if (
          !cancelled &&
          alwaysListenRef.current &&
          micArmedRef.current &&
          !isMeetingRef.current &&
          !isSpeakingRef.current &&
          !isBusyRef.current
        ) {
          restartTimer = setTimeout(startContinuous, failures ? Math.min(30000, 1500 * failures) : isAndroidOrMobile ? 220 : 300);
        } else {
          isListeningRef.current = false;
          setIsListening(false);
        }
      };

      try {
        rec.start();
      } catch {
        if (++failures < 4) restartTimer = setTimeout(startContinuous, 700 * failures);
        else { setMicArmed(false); setVoiceError("Microphone unavailable."); }
      }
    };

    startContinuous();

    return () => {
      cancelled = true;
      if (restartTimer) clearTimeout(restartTimer);
      try {
        continuousRecRef.current?.abort();
      } catch {
        // ignore
      }
      continuousRecRef.current = null;
    };
  }, [
    ready,
    lease,
    alwaysListen,
    localWake,
    wakeWordEnabled,
    micArmed,
    speechLang,
    isMeetingRecording,
    isSpeaking,
    isBusy,
    stopMeter,
  ]);

  // Meeting Mode: continuous speaker-call capture
  const startMeetingMode = useCallback(() => {
    if(!micReady()){setVoiceError("Microphone lease unavailable.");return;}
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Web Speech API is required for Meeting Mode.");
      return;
    }

    setVoiceError(null);
    stopSpeaking();
    try {
      if (activeRecRef.current) activeRecRef.current.onend = null;
      activeRecRef.current?.abort();
      activeRecRef.current = null;
      continuousRecRef.current?.abort();
    } catch {
      // ignore
    }

    meetingText.current = "";
    setMeetingTranscript("");
    isMeetingRef.current = true;
    setIsMeetingRecording(true);

    const currentLease=captureMic();
    const launchMeetingRec = () => {
      if (!isMeetingRef.current || !currentLease()) return;
      const rec = new Ctor();
      rec.lang = speechLang;
      rec.continuous = true;
      rec.interimResults = true;
      meetingRecRef.current = rec;

      rec.onresult = (event) => {
        if(!currentLease() || meetingRecRef.current!==rec)return;
        let finals = "";
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || "";
          if (res.isFinal) {
            const stamp = new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
            finals += `[${stamp}] ${text.trim()}\n`;
          } else {
            interim += text;
          }
        }
        if (finals) {
          meetingText.current += finals;
          setMeetingTranscript(meetingText.current);
        }
        setInterimTranscript(interim.trim());
      };

      rec.onerror = (event) => {
        if(!currentLease() || meetingRecRef.current!==rec)return;
        if (!["no-speech","aborted"].includes(event.error)) {
          setVoiceError("Meeting microphone error — " + event.error);
          isMeetingRef.current = false;
          setIsMeetingRecording(false);
          stopMeter();
        }
      };

      rec.onend = () => {
        if (isMeetingRef.current) {
          setTimeout(() => { if (meetingRecRef.current === rec) launchMeetingRec(); }, 250);
        }
      };

      try {
        rec.start();
      } catch {
        isMeetingRef.current = false;
        setIsMeetingRecording(false);
        setVoiceError("Could not start meeting microphone.");
      }
    };

    launchMeetingRec();
  }, [speechLang, stopMeter, stopSpeaking]);

  const stopMeetingMode = useCallback(async () => {
    isMeetingRef.current = false;
    const rec = meetingRecRef.current;
    if (rec) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 2000);
        rec.onend = () => { clearTimeout(timer); resolve(); };
        try { rec.stop(); } catch { clearTimeout(timer); resolve(); }
      });
      rec.onresult = null;
      rec.onend = null;
      meetingRecRef.current = null;
    }
    setIsMeetingRecording(false);
    setInterimTranscript("");
    stopMeter();
    return meetingText.current;
  }, [stopMeter]);

  useEffect(() => {
    return () => {
      isMeetingRef.current = false;
      for (const rec of [meetingRecRef.current, activeRecRef.current]) {
        if (!rec) continue;
        rec.onend = rec.onresult = rec.onerror = null;
        try { rec.abort(); } catch {}
      }
      meetingRecRef.current = activeRecRef.current = null;
      stopSpeaking();
      void audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
      sourceNodeRef.current = null;
      audioElRef.current = null;
    };
  }, [stopSpeaking]);

  return {
    speechSupported,
    micArmed,
    isListening,
    isSpeaking,
    isMeetingRecording,
    interimTranscript,
    meetingTranscript,
    setMeetingTranscript,
    audioLevel,
    voiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    startMeetingMode,
    stopMeetingMode,
  };
}
