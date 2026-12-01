"use client";

import { useEffect, useRef } from "react";
import type { CoreState } from "@/lib/types";

interface UltronCoreProps {
  state: CoreState;
  audioLevel: number; // 0 to 1
  onClick?: () => void;
}

const STATE_LABELS: Record<CoreState, { title: string; subtitle: string }> = {
  idle: { title: "STANDBY", subtitle: 'Say "Hey Ultron" or tap mic' },
  listening: { title: "LISTENING", subtitle: "Voice channel open, Boss" },
  thinking: { title: "PROCESSING", subtitle: "Synthesizing neural response" },
  speaking: { title: "TRANSMITTING", subtitle: "Ultron audio stream active" },
  meeting: { title: "MEETING MODE", subtitle: "Capturing live room audio" },
};

export function UltronCore({ state, audioLevel, onClick }: UltronCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(audioLevel);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    levelRef.current = audioLevel;
  }, [audioLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    let smoothLevel = 0;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 280;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const currentState = stateRef.current;

      // Smooth audio level + organic synthesis when speaking/listening
      const targetLevel =
        currentState === "speaking"
          ? Math.max(levelRef.current, 0.3 + Math.abs(Math.sin(phase * 3.1)) * 0.45)
          : currentState === "listening" || currentState === "meeting"
          ? Math.max(levelRef.current, 0.2 + Math.abs(Math.sin(phase * 2.2)) * 0.25)
          : currentState === "thinking"
          ? 0.28
          : 0.06;

      smoothLevel += (targetLevel - smoothLevel) * 0.18;
      phase +=
        currentState === "speaking"
          ? 0.09
          : currentState === "listening" || currentState === "meeting"
          ? 0.065
          : currentState === "thinking"
          ? 0.08
          : 0.025;

      // Outer cyan telemetry halo
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 114 + smoothLevel * 14, 0, Math.PI * 2);
      ctx.strokeStyle =
        currentState === "thinking"
          ? "rgba(0, 229, 255, 0.65)"
          : "rgba(0, 229, 255, 0.24)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 10]);
      ctx.lineDashOffset = -phase * 28;
      ctx.stroke();
      ctx.restore();

      // Audio-reactive radial equalizer bars
      const bars = 48;
      const baseRadius = 76 + smoothLevel * 8;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 + phase * 0.25;
        const wave =
          Math.sin(i * 0.65 + phase * 4.5) * 0.5 +
          Math.cos(i * 1.1 - phase * 3.2) * 0.5;
        const barLen =
          currentState === "idle"
            ? 4 + Math.abs(wave) * 5
            : 8 + Math.abs(wave) * (24 * smoothLevel + 8);

        const x1 = cx + Math.cos(angle) * baseRadius;
        const y1 = cy + Math.sin(angle) * baseRadius;
        const x2 = cx + Math.cos(angle) * (baseRadius + barLen);
        const y2 = cy + Math.sin(angle) * (baseRadius + barLen);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle =
          i % 4 === 0
            ? `rgba(0, 229, 255, ${0.4 + smoothLevel * 0.5})`
            : `rgba(255, 48, 70, ${0.55 + smoothLevel * 0.45})`;
        ctx.lineWidth = i % 4 === 0 ? 2 : 2.5;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      // Inner red reactor gradient orb
      const orbRadius = 56 + smoothLevel * 12;
      const grad = ctx.createRadialGradient(
        cx,
        cy,
        4,
        cx,
        cy,
        orbRadius * 1.45
      );
      grad.addColorStop(0, "rgba(255, 225, 230, 0.96)");
      grad.addColorStop(0.28, "rgba(255, 48, 70, 0.95)");
      grad.addColorStop(0.65, "rgba(255, 22, 54, 0.35)");
      grad.addColorStop(1, "rgba(255, 48, 70, 0)");

      ctx.beginPath();
      ctx.arc(cx, cy, orbRadius * 1.45, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Core iris ring
      ctx.beginPath();
      ctx.arc(cx, cy, 34 + smoothLevel * 6, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Inner cyan precision reticle
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        44 + smoothLevel * 7,
        phase,
        phase + Math.PI * 0.65
      );
      ctx.strokeStyle = "rgba(0, 229, 255, 0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        44 + smoothLevel * 7,
        phase + Math.PI,
        phase + Math.PI * 1.65
      );
      ctx.strokeStyle = "rgba(0, 229, 255, 0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const meta = STATE_LABELS[state];
  const coreScale =
    state === "speaking"
      ? 1 + audioLevel * 0.08
      : state === "listening" || state === "meeting"
      ? 1.04
      : 1;

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      {/* Ambient radial glow */}
      <div
        className={`pointer-events-none absolute h-72 w-72 rounded-full blur-3xl transition-all duration-500 ${
          state === "speaking"
            ? "bg-[#ff3046]/35 scale-110"
            : state === "listening" || state === "meeting"
            ? "bg-[#ff3046]/30 scale-105"
            : state === "thinking"
            ? "bg-[#00e5ff]/20 scale-100"
            : "bg-[#ff3046]/15 scale-95"
        }`}
      />

      {/* Interactive Core */}
      <button
        type="button"
        onClick={onClick}
        aria-label={`Ultron core status: ${meta.title}`}
        style={{ transform: `scale(${coreScale})` }}
        className={`relative flex items-center justify-center rounded-full transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e5ff] ${
          state === "listening" || state === "meeting"
            ? "animate-core-listen"
            : state === "idle"
            ? "animate-core-breathe"
            : ""
        }`}
      >
        <div className="pointer-events-none absolute inset-3 rounded-full border border-[#ff3046]/25 animate-spin-slow" />
        <div className="pointer-events-none absolute inset-7 rounded-full border border-dashed border-[#00e5ff]/25 animate-spin-reverse" />
        <canvas
          ref={canvasRef}
          className="h-[240px] w-[240px] sm:h-[280px] sm:w-[280px]"
        />
      </button>

      {/* Core Telemetry Status */}
      <div className="mt-2 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/70 px-3.5 py-1">
          <span
            className={`h-2 w-2 rounded-full ${
              state === "thinking"
                ? "bg-[#00e5ff] shadow-[0_0_10px_#00e5ff] animate-ping"
                : state === "idle"
                ? "bg-[#ff3046]/70"
                : "bg-[#ff3046] shadow-[0_0_10px_#ff3046] animate-pulse"
            }`}
          />
          <span className="font-display text-[11px] font-semibold tracking-[0.25em] text-white">
            {meta.title}
          </span>
        </div>
        <p className="mt-1.5 font-mono text-xs text-[#8b93a7]">
          {meta.subtitle}
        </p>
      </div>
    </div>
  );
}
