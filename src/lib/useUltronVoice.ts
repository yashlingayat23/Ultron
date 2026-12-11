"use client";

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
  isBusy?: boolean;
  onCommand: (transcript: string) => void;
}

export function useUltronVoice({
  speechLang,
  alwaysListen,
  isBusy = false,
  onCommand,
}: UseUltronVoiceOptions) {
  const speechSupported = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechRecognitionCtor()),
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

  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);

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

  // Auto-arm always-listening on page open if microphone permission was already granted
  useEffect(() => {
    if (!alwaysListen || typeof navigator === "undefined" || !navigator.permissions?.query) {
      return;
    }
    let active = true;
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((perm) => {
        if (active && perm.state === "granted") {
          setMicArmed(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [alwaysListen]);

  const stopMeter = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    setAudioLevel(0);
  }, []);

  const stopMicMeter = useCallback(() => {
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) track.stop();
      micStreamRef.current = null;
    }
    micSourceRef.current?.disconnect();
    micSourceRef.current = null;
    micAnalyserRef.current = null;
  }, []);

  const startAnalyserMeter = useCallback((analyser: AnalyserNode) => {
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length / 255;
      setAudioLevel(Math.min(1, avg * 2.4));
      rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  // Do not open a concurrent getUserMedia stream during SpeechRecognition:
  // Android Chrome & many Windows drivers give SpeechRecognition silence if two audio captures compete.
  const startMicMeter = useCallback(async () => {
    return;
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
        utter.rate = 1.05;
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

        const done = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
          resolve("browser");
        };
        utter.onend = done;
        utter.onerror = done;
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
      try {
        continuousRecRef.current?.abort();
      } catch {
        // ignore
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
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === "suspended") {
          await audioCtxRef.current.resume().catch(() => undefined);
        }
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
                // Ignore stream abort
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

  // Stop listening (also disarms hands-free loop until tapped again)
  const stopListening = useCallback(() => {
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
    stopMicMeter();
    stopMeter();
    isListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript("");
  }, [stopMeter, stopMicMeter]);

  // Start listening: in Always-Listen mode arms the continuous loop; otherwise captures one command
  const startListening = useCallback(() => {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setVoiceError("Microphone requires HTTPS (or localhost). Open the Vercel HTTPS URL.");
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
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

    let finalBuffer = "";
    let latestTranscript = "";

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
      latestTranscript = (finalBuffer + interim).trim();
      setInterimTranscript(latestTranscript);
      if (latestTranscript) {
        setAudioLevel(0.45);
      }
    };

    rec.onerror = (event) => {
      if (event.error === "language-not-supported" && rec.lang !== "en-US") {
        rec.lang = "en-US";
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
      stopMicMeter();
      stopMeter();
      isListeningRef.current = false;
      setIsListening(false);
      activeRecRef.current = null;

      const submitted = (finalBuffer.trim() || latestTranscript).trim();
      setInterimTranscript("");
      if (submitted && !submittedForTurnRef.current) {
        submittedForTurnRef.current = true;
        onCommandRef.current(submitted);
      }
    };

    try {
      rec.start();
      isListeningRef.current = true;
      setIsListening(true);
    } catch {
      stopMicMeter();
      stopMeter();
      isListeningRef.current = false;
      setIsListening(false);
      setVoiceError("Could not start microphone. Tap again to retry.");
    }
  }, [alwaysListen, speechLang, stopMeter, stopMicMeter, stopSpeaking]);

  // Hands-free Always-Listening continuous loop (no wake phrase required)
  useEffect(() => {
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
      if (!isMeetingRecording && !isSpeaking && !activeRecRef.current) {
        isListeningRef.current = false;
        setIsListening(false);
        stopMicMeter();
        stopMeter();
      }
      return;
    }

    let cancelled = false;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let activeLang: string = speechLang;
    const isAndroidOrMobile =
      typeof navigator !== "undefined" &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    const startContinuous = () => {
      if (
        cancelled ||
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

      let latestInterim = "";
      let committed = false;

      rec.onstart = () => {
        isListeningRef.current = true;
        setIsListening(true);
      };

      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = (result[0]?.transcript || "").trim();
          if (result.isFinal) {
            latestInterim = "";
            setInterimTranscript("");
            if (text.length >= 2 && !committed) {
              committed = true;
              try {
                rec.abort();
              } catch {
                // ignore
              }
              onCommandRef.current(text);
              return;
            }
          } else {
            interim += `${text} `;
          }
        }
        const cleaned = interim.trim();
        if (cleaned) {
          latestInterim = cleaned;
          setInterimTranscript(cleaned);
          setAudioLevel(0.42);
        }
      };

      rec.onerror = (event) => {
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
          setVoiceError("Speech recognition network error. Retrying...");
        }
      };

      rec.onend = () => {
        setInterimTranscript("");
        setAudioLevel(0);

        // If recognition ended with pending interim speech (common on mobile) and didn't commit yet
        if (!committed && latestInterim.length >= 2 && !cancelled) {
          committed = true;
          onCommandRef.current(latestInterim);
          return;
        }

        if (
          !cancelled &&
          alwaysListenRef.current &&
          micArmedRef.current &&
          !isMeetingRef.current &&
          !isSpeakingRef.current &&
          !isBusyRef.current
        ) {
          restartTimer = setTimeout(startContinuous, isAndroidOrMobile ? 220 : 300);
        } else {
          isListeningRef.current = false;
          setIsListening(false);
        }
      };

      try {
        rec.start();
      } catch {
        restartTimer = setTimeout(startContinuous, 700);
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
    alwaysListen,
    micArmed,
    speechLang,
    isMeetingRecording,
    isSpeaking,
    isBusy,
    startMicMeter,
    stopMeter,
    stopMicMeter,
  ]);

  // Meeting Mode: continuous speaker-call capture
  const startMeetingMode = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Web Speech API is required for Meeting Mode.");
      return;
    }

    setVoiceError(null);
    stopSpeaking();
    try {
      activeRecRef.current?.abort();
      continuousRecRef.current?.abort();
    } catch {
      // ignore
    }

    setMeetingTranscript("");
    isMeetingRef.current = true;
    setIsMeetingRecording(true);
    void startMicMeter();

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
          stopMicMeter();
          stopMeter();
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
        // ignore
      }
    };

    launchMeetingRec();
  }, [speechLang, startMicMeter, stopMeter, stopMicMeter, stopSpeaking]);

  const stopMeetingMode = useCallback(() => {
    isMeetingRef.current = false;
    setIsMeetingRecording(false);
    setInterimTranscript("");
    stopMicMeter();
    stopMeter();
    try {
      meetingRecRef.current?.stop();
    } catch {
      // ignore
    }
    meetingRecRef.current = null;
  }, [stopMeter, stopMicMeter]);

  useEffect(() => {
    return () => {
      stopMicMeter();
      stopMeter();
    };
  }, [stopMeter, stopMicMeter]);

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
