"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const emptySubscribe = () => () => {};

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
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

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
  wakeWordEnabled: boolean;
  onCommand: (transcript: string) => void;
}

export function useUltronVoice({
  speechLang,
  wakeWordEnabled,
  onCommand,
}: UseUltronVoiceOptions) {
  const speechSupported = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechRecognitionCtor()),
    () => false
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMeetingRecording, setIsMeetingRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [meetingTranscript, setMeetingTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [wakeAwake, setWakeAwake] = useState(false);

  const onCommandRef = useRef(onCommand);
  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const activeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const meetingRecRef = useRef<SpeechRecognitionLike | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);

  const isSpeakingRef = useRef(false);
  const isListeningRef = useRef(false);
  const isMeetingRef = useRef(false);
  const wakeEnabledRef = useRef(wakeWordEnabled);
  const wakeAwakeRef = useRef(false);

  useEffect(() => {
    wakeEnabledRef.current = wakeWordEnabled;
  }, [wakeWordEnabled]);

  const stopMeter = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    setAudioLevel(0);
  }, []);

  const startAnalyserMeter = useCallback((analyser: AnalyserNode) => {
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length / 255;
      setAudioLevel(Math.min(1, avg * 2.2));
      rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const stopSpeaking = useCallback(() => {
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
        utter.rate = 1.02;
        utter.pitch = 0.88;

        isSpeakingRef.current = true;
        setIsSpeaking(true);

        let pulsePhase = 0;
        const pulse = () => {
          if (!isSpeakingRef.current) return;
          pulsePhase += 0.18;
          setAudioLevel(0.35 + Math.abs(Math.sin(pulsePhase)) * 0.45);
          rafRef.current = requestAnimationFrame(pulse);
        };
        rafRef.current = requestAnimationFrame(pulse);

        utter.onend = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
          resolve("browser");
        };
        utter.onerror = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
          resolve("browser");
        };

        window.speechSynthesis.speak(utter);
      });
    },
    [speechLang, stopMeter]
  );

  const speak = useCallback(
    async (text: string): Promise<"elevenlabs" | "browser" | "none"> => {
      const cleaned = text.trim();
      if (!cleaned) return "none";

      stopSpeaking();
      // Pause wake listener while speaking to prevent self-trigger
      try {
        wakeRecRef.current?.stop();
      } catch {
        // Ignore
      }

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: cleaned }),
        });

        if (!res.ok) {
          return await speakWithBrowserFallback(cleaned);
        }

        if (!audioElRef.current) {
          audioElRef.current = new Audio();
          audioElRef.current.crossOrigin = "anonymous";
        }
        const audio = audioElRef.current;

        if (!audioCtxRef.current) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === "suspended") {
          await audioCtxRef.current.resume().catch(() => undefined);
        }
        if (!sourceNodeRef.current) {
          sourceNodeRef.current =
            audioCtxRef.current.createMediaElementSource(audio);
          analyserRef.current = audioCtxRef.current.createAnalyser();
          analyserRef.current.fftSize = 128;
          sourceNodeRef.current.connect(analyserRef.current);
          analyserRef.current.connect(audioCtxRef.current.destination);
        }

        // Stream via MediaSource when supported for ultra-fast first-byte audio,
        // fallback cleanly to Blob URL on iOS Safari.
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
                // Ignore abort when user stops playback mid-stream
              }
            },
            { once: true }
          );
        } else {
          const blob = await res.blob();
          objectUrl = URL.createObjectURL(blob);
          audio.src = objectUrl;
        }

        isSpeakingRef.current = true;
        setIsSpeaking(true);
        if (analyserRef.current) {
          startAnalyserMeter(analyserRef.current);
        }

        await new Promise<void>((resolve) => {
          const finish = () => {
            audio.removeEventListener("ended", finish);
            audio.removeEventListener("error", finish);
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            stopMeter();
            resolve();
          };
          audio.addEventListener("ended", finish);
          audio.addEventListener("error", finish);
          audio.play().catch(finish);
        });

        return "elevenlabs";
      } catch {
        return await speakWithBrowserFallback(cleaned);
      }
    },
    [speakWithBrowserFallback, startAnalyserMeter, stopMeter, stopSpeaking]
  );

  // One-shot / push-to-talk command capture
  const stopListening = useCallback(() => {
    try {
      activeRecRef.current?.stop();
    } catch {
      // Ignore
    }
    activeRecRef.current = null;
    isListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript("");
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        "Web Speech API is unavailable in this browser. Try Chrome or Edge, or type below."
      );
      return;
    }

    setVoiceError(null);
    stopSpeaking();
    try {
      wakeRecRef.current?.stop();
    } catch {
      // Ignore
    }

    const rec = new Ctor();
    rec.lang = speechLang;
    rec.continuous = false;
    rec.interimResults = true;
    activeRecRef.current = rec;
    isListeningRef.current = true;
    setIsListening(true);
    setInterimTranscript("");

    let finalBuffer = "";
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
      setInterimTranscript((finalBuffer + interim).trim());
    };

    rec.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted") {
        setVoiceError(`Mic error: ${event.error}`);
      }
    };

    rec.onend = () => {
      isListeningRef.current = false;
      setIsListening(false);
      activeRecRef.current = null;
      const submitted = finalBuffer.trim();
      setInterimTranscript("");
      if (submitted) {
        onCommandRef.current(submitted);
      }
    };

    try {
      rec.start();
    } catch {
      isListeningRef.current = false;
      setIsListening(false);
    }
  }, [speechLang, stopSpeaking]);

  // Wake phrase ("Hey Ultron") continuous listener when enabled & app is open
  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || !wakeWordEnabled || isListening || isMeetingRecording || isSpeaking) {
      try {
        wakeRecRef.current?.stop();
      } catch {
        // Ignore
      }
      wakeRecRef.current = null;
      return;
    }

    let cancelled = false;

    const startWakeLoop = () => {
      if (
        cancelled ||
        !wakeEnabledRef.current ||
        isListeningRef.current ||
        isMeetingRef.current ||
        isSpeakingRef.current
      ) {
        return;
      }

      const rec = new Ctor();
      rec.lang = speechLang;
      rec.continuous = true;
      rec.interimResults = true;
      wakeRecRef.current = rec;

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = (result[0]?.transcript || "").trim();
          const lower = text.toLowerCase();

          // Check if wake phrase was triggered (includes common speech-to-text variants like "hey electron")
          const wakeMatch = lower.match(
            /(?:\b(?:hey|hi|ok|okay)\s+(?:ultron|altron|oltron|eltron|ultran|electron)\b|\b(?:ultron|altron|oltron)\b)[,\s:]*(.*)/i
          );

          if (wakeMatch && result.isFinal) {
            const trailingCommand = (wakeMatch[1] || "").trim();
            if (trailingCommand.length >= 2) {
              wakeAwakeRef.current = false;
              setWakeAwake(false);
              onCommandRef.current(trailingCommand);
            } else {
              wakeAwakeRef.current = true;
              setWakeAwake(true);
            }
            return;
          }

          if (wakeAwakeRef.current && result.isFinal && text.length >= 2) {
            wakeAwakeRef.current = false;
            setWakeAwake(false);
            onCommandRef.current(text);
          }
        }
      };

      rec.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError("Microphone permission denied for wake phrase.");
          cancelled = true;
        }
      };

      rec.onend = () => {
        if (
          !cancelled &&
          wakeEnabledRef.current &&
          !isListeningRef.current &&
          !isMeetingRef.current &&
          !isSpeakingRef.current
        ) {
          setTimeout(startWakeLoop, 400);
        }
      };

      try {
        rec.start();
      } catch {
        // Retry slightly later
        setTimeout(startWakeLoop, 800);
      }
    };

    startWakeLoop();

    return () => {
      cancelled = true;
      try {
        wakeRecRef.current?.stop();
      } catch {
        // Ignore
      }
      wakeRecRef.current = null;
    };
  }, [wakeWordEnabled, speechLang, isListening, isMeetingRecording, isSpeaking]);

  // Meeting Mode: continuous speaker-call capture
  const startMeetingMode = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Web Speech API is required for Meeting Mode.");
      return;
    }

    setVoiceError(null);
    stopSpeaking();
    stopListening();
    try {
      wakeRecRef.current?.stop();
    } catch {
      // Ignore
    }

    setMeetingTranscript("");
    isMeetingRef.current = true;
    setIsMeetingRecording(true);

    const launchMeetingRec = () => {
      if (!isMeetingRef.current) return;
      const rec = new Ctor();
      rec.lang = speechLang;
      rec.continuous = true;
      rec.interimResults = true;
      meetingRecRef.current = rec;

      rec.onresult = (event) => {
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
          setMeetingTranscript((prev) => prev + finals);
        }
        setInterimTranscript(interim.trim());
      };

      rec.onerror = (event) => {
        if (event.error === "not-allowed") {
          setVoiceError("Microphone permission denied.");
          isMeetingRef.current = false;
          setIsMeetingRecording(false);
        }
      };

      rec.onend = () => {
        if (isMeetingRef.current) {
          setTimeout(launchMeetingRec, 250);
        }
      };

      try {
        rec.start();
      } catch {
        // Ignore
      }
    };

    launchMeetingRec();
  }, [speechLang, stopListening, stopSpeaking]);

  const stopMeetingMode = useCallback(() => {
    isMeetingRef.current = false;
    setIsMeetingRecording(false);
    setInterimTranscript("");
    try {
      meetingRecRef.current?.stop();
    } catch {
      // Ignore
    }
    meetingRecRef.current = null;
  }, []);

  return {
    speechSupported,
    isListening,
    isSpeaking,
    isMeetingRecording,
    interimTranscript,
    meetingTranscript,
    setMeetingTranscript,
    audioLevel,
    voiceError,
    wakeAwake,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    startMeetingMode,
    stopMeetingMode,
  };
}
