"use client";

import { useEffect, useRef } from "react";
import type { CoreState } from "@/lib/types";

interface UltronCoreProps {
  state: CoreState;
  audioLevel: number; // 0 to 1
  onClick?: () => void;
}

const STATE_LABELS: Record<CoreState, { title: string; subtitle: string }> = {
  idle: { title: "STANDBY", subtitle: 'Say "Hey Ultron" or tap the Core' },
  listening: { title: "LISTENING", subtitle: "Voice channel open, Boss" },
  thinking: { title: "PROCESSING", subtitle: "Synthesizing neural response" },
  speaking: { title: "TRANSMITTING", subtitle: "Ultron audio stream active" },
  meeting: { title: "MEETING MODE", subtitle: "Capturing live room audio" },
};

interface Point3D {
  x: number;
  y: number;
  z: number;
  band: number;
}

function buildFibonacciSphere(count: number): Point3D[] {
  const pts: Point3D[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(1 - y * y);
    const theta = goldenAngle * i;
    pts.push({
      x: Math.cos(theta) * radius,
      y,
      z: Math.sin(theta) * radius,
      band: i % 5,
    });
  }
  return pts;
}

const SPHERE_POINTS = buildFibonacciSphere(110);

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
    let rotY = 0;
    let rotX = 0.25;
    let phase = 0;
    let smoothLevel = 0;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 340;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const currentState = stateRef.current;

      const targetLevel =
        currentState === "speaking"
          ? Math.max(levelRef.current, 0.28 + Math.abs(Math.sin(phase * 3.1)) * 0.42)
          : currentState === "listening" || currentState === "meeting"
          ? Math.max(levelRef.current, 0.16 + Math.abs(Math.sin(phase * 2.2)) * 0.22)
          : currentState === "thinking"
          ? 0.28
          : 0.05;

      smoothLevel += (targetLevel - smoothLevel) * 0.18;

      const speed =
        currentState === "thinking"
          ? 0.028
          : currentState === "speaking"
          ? 0.022
          : currentState === "listening" || currentState === "meeting"
          ? 0.016
          : 0.006;

      rotY += speed;
      rotX = 0.28 + Math.sin(phase * 0.45) * 0.18;
      phase += 0.055;

      // Ambient volumetric plasma glow behind 3D orb
      const baseRadius = 86 + smoothLevel * 14;
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, baseRadius * 1.65);
      if (currentState === "thinking") {
        glow.addColorStop(0, "rgba(220, 250, 255, 0.85)");
        glow.addColorStop(0.26, "rgba(0, 229, 255, 0.65)");
        glow.addColorStop(0.58, "rgba(255, 48, 70, 0.25)");
        glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        glow.addColorStop(0, "rgba(255, 225, 232, 0.9)");
        glow.addColorStop(0.24, "rgba(255, 48, 70, 0.72)");
        glow.addColorStop(0.58, "rgba(255, 20, 56, 0.22)");
        glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      }
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.65, 0, Math.PI * 2);
      ctx.fillStyle = glow;
      ctx.fill();

      // Tilted 3D orbital rings
      const drawOrbitRing = (
        radius: number,
        tiltX: number,
        tiltZ: number,
        color: string,
        dash: number[]
      ) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tiltZ);
        ctx.scale(1, Math.cos(tiltX));
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.setLineDash(dash);
        ctx.lineDashOffset = -phase * 18;
        ctx.stroke();
        ctx.restore();
      };

      drawOrbitRing(
        134 + smoothLevel * 10,
        1.12,
        phase * 0.18,
        "rgba(0, 229, 255, 0.36)",
        [8, 12]
      );
      drawOrbitRing(
        126 + smoothLevel * 8,
        -1.05,
        -phase * 0.24,
        "rgba(255, 48, 70, 0.38)",
        [14, 10]
      );

      // Project 3D Fibonacci sphere vertices with audio-reactive displacement
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const fov = 340;

      const projected = SPHERE_POINTS.map((p, idx) => {
        const wave =
          Math.sin(p.y * 4.5 + phase * 3.2) *
          Math.cos(p.x * 3.5 - phase * 2.1);
        const disp = 1 + wave * (0.04 + smoothLevel * 0.22);
        const px = p.x * disp;
        const py = p.y * disp;
        const pz = p.z * disp;

        // Rotate Y then X
        const x1 = px * cosY - pz * sinY;
        const z1 = pz * cosY + px * sinY;
        const y2 = py * cosX - z1 * sinX;
        const z2 = z1 * cosX + py * sinX;

        const scale = fov / (fov - z2 * baseRadius);
        return {
          sx: cx + x1 * baseRadius * scale,
          sy: cy + y2 * baseRadius * scale,
          z: z2,
          scale,
          isCyan: idx % 4 === 0 || (currentState === "thinking" && idx % 2 === 0),
        };
      });

      // Draw subtle 3D mesh edges between nearby front-ish vertices
      ctx.lineWidth = 0.7;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        if (a.z < -0.25) continue;
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j];
          if (b.z < -0.25) continue;
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const distSq = dx * dx + dy * dy;
          if (distSq < 920) {
            const alpha =
              (1 - distSq / 920) * (0.12 + ((a.z + b.z + 2) / 4) * 0.22);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.strokeStyle =
              a.isCyan && b.isCyan
                ? `rgba(0, 229, 255, ${alpha})`
                : `rgba(255, 48, 70, ${alpha})`;
            ctx.stroke();
          }
        }
      }

      // Depth sort back-to-front and render 3D nodes
      projected.sort((a, b) => a.z - b.z);
      for (const p of projected) {
        const depthAlpha = Math.max(0.14, Math.min(1, (p.z + 1.15) / 2));
        const dotR = Math.max(1.1, (1.8 + smoothLevel * 1.4) * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, dotR, 0, Math.PI * 2);
        ctx.fillStyle = p.isCyan
          ? `rgba(0, 229, 255, ${depthAlpha * 0.9})`
          : `rgba(255, 65, 90, ${depthAlpha * 0.95})`;
        ctx.fill();
      }

      // Inner precision core reticle
      ctx.beginPath();
      ctx.arc(cx, cy, 22 + smoothLevel * 5, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const meta = STATE_LABELS[state];

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <div
        className={`pointer-events-none absolute h-72 w-72 rounded-full blur-3xl transition-all duration-500 ${
          state === "speaking"
            ? "bg-[#ff3046]/35 scale-110"
            : state === "listening" || state === "meeting"
            ? "bg-[#ff3046]/28 scale-105"
            : state === "thinking"
            ? "bg-[#00e5ff]/24 scale-100"
            : "bg-[#ff3046]/15 scale-95"
        }`}
      />

      <button
        type="button"
        onClick={onClick}
        aria-label={`Ultron 3D Core status: ${meta.title}`}
        className="group relative flex items-center justify-center rounded-full transition-transform duration-200 hover:scale-[1.02] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e5ff]"
      >
        <canvas
          ref={canvasRef}
          className="h-[260px] w-[260px] sm:h-[310px] sm:w-[310px]"
        />
      </button>

      <div className="mt-1 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-black/75 px-4 py-1 shadow-[0_0_20px_rgba(0,0,0,0.6)]">
          <span
            className={`h-2 w-2 rounded-full ${
              state === "thinking"
                ? "bg-[#00e5ff] shadow-[0_0_10px_#00e5ff] animate-ping"
                : state === "idle"
                ? "bg-[#ff3046]/70"
                : "bg-[#ff3046] shadow-[0_0_10px_#ff3046] animate-pulse"
            }`}
          />
          <span className="font-display text-[11px] font-bold tracking-[0.26em] text-white">
            {meta.title}
          </span>
        </div>
        <p className="mt-1.5 font-mono text-[11px] text-[#8b93a7]">
          {meta.subtitle}
        </p>
      </div>
    </div>
  );
}
