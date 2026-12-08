"use client";

import { useEffect, useRef } from "react";
import type { CoreState } from "@/lib/types";

interface UltronCoreProps {
  state: CoreState;
  audioLevel: number; // 0 to 1
  onClick?: () => void;
}

const STATE_LABELS: Record<CoreState, { title: string; subtitle: string }> = {
  idle: { title: "STANDBY", subtitle: "Tap the Core to open always-on mic" },
  listening: { title: "ALWAYS LISTENING", subtitle: "Speak anytime — no wake phrase needed" },
  thinking: { title: "PROCESSING", subtitle: "Synthesizing neural response" },
  speaking: { title: "TRANSMITTING", subtitle: "Ultron audio stream active" },
  meeting: { title: "MEETING MODE", subtitle: "Capturing live room audio" },
};

interface Point3D {
  x: number;
  y: number;
  z: number;
}

interface OrbitParticle {
  radius: number;
  angle: number;
  speed: number;
  tiltX: number;
  tiltZ: number;
  size: number;
  isCyan: boolean;
}

interface Shockwave {
  radius: number;
  alpha: number;
  isCyan: boolean;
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
    });
  }
  return pts;
}

function buildOrbitParticles(count: number): OrbitParticle[] {
  const list: OrbitParticle[] = [];
  for (let i = 0; i < count; i++) {
    const seed = (i * 1.61803398875) % 1;
    list.push({
      radius: 108 + (i % 7) * 7,
      angle: (i / count) * Math.PI * 2,
      speed: (0.012 + seed * 0.022) * (i % 2 === 0 ? 1 : -1),
      tiltX: ((i % 5) - 2) * 0.42,
      tiltZ: seed * Math.PI,
      size: 1.2 + (i % 3) * 0.55,
      isCyan: i % 3 === 0,
    });
  }
  return list;
}

const SPHERE_POINTS = buildFibonacciSphere(128);
const ORBIT_PARTICLES = buildOrbitParticles(42);

export function UltronCore({ state, audioLevel, onClick }: UltronCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(audioLevel);
  const pointerRef = useRef({ x: 0, y: 0, active: false });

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
    let lastWaveTime = 0;
    const shockwaves: Shockwave[] = [];

    const render = (now: number) => {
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
          ? Math.max(levelRef.current, 0.3 + Math.abs(Math.sin(phase * 3.1)) * 0.42)
          : currentState === "listening" || currentState === "meeting"
          ? Math.max(levelRef.current, 0.18 + Math.abs(Math.sin(phase * 2.2)) * 0.24)
          : currentState === "thinking"
          ? 0.32
          : 0.06;

      smoothLevel += (targetLevel - smoothLevel) * 0.18;

      const speed =
        currentState === "thinking"
          ? 0.032
          : currentState === "speaking"
          ? 0.024
          : currentState === "listening" || currentState === "meeting"
          ? 0.017
          : 0.0065;

      rotY += speed + (pointerRef.current.active ? pointerRef.current.x * 0.018 : 0);
      const targetRotX =
        0.26 +
        Math.sin(phase * 0.45) * 0.16 +
        (pointerRef.current.active ? pointerRef.current.y * 0.35 : 0);
      rotX += (targetRotX - rotX) * 0.08;
      phase += 0.055;

      // Trigger expanding energy shockwaves on voice peaks or thinking pulses
      const waveInterval =
        currentState === "speaking"
          ? 420
          : currentState === "listening" || currentState === "meeting"
          ? 680
          : currentState === "thinking"
          ? 520
          : 2200;

      if (now - lastWaveTime > waveInterval) {
        lastWaveTime = now;
        shockwaves.push({
          radius: 56,
          alpha: currentState === "idle" ? 0.28 : 0.65,
          isCyan: currentState === "thinking" || shockwaves.length % 3 === 0,
        });
      }

      // 1. Ambient volumetric plasma glow
      const baseRadius = 82 + smoothLevel * 15;
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, baseRadius * 1.75);
      if (currentState === "thinking") {
        glow.addColorStop(0, "rgba(230, 252, 255, 0.9)");
        glow.addColorStop(0.24, "rgba(0, 229, 255, 0.7)");
        glow.addColorStop(0.56, "rgba(255, 48, 70, 0.26)");
        glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        glow.addColorStop(0, "rgba(255, 232, 238, 0.95)");
        glow.addColorStop(0.22, "rgba(255, 48, 70, 0.78)");
        glow.addColorStop(0.56, "rgba(255, 18, 52, 0.24)");
        glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      }
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.75, 0, Math.PI * 2);
      ctx.fillStyle = glow;
      ctx.fill();

      // 2. Expanding radial shockwave rings
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const w = shockwaves[i];
        w.radius += 1.45 + smoothLevel * 1.6;
        w.alpha *= 0.962;
        if (w.alpha < 0.02 || w.radius > 165) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, w.radius, 0, Math.PI * 2);
        ctx.strokeStyle = w.isCyan
          ? `rgba(0, 229, 255, ${w.alpha})`
          : `rgba(255, 48, 70, ${w.alpha})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // 3. Dual tilted 3D orbital gyroscope rings
      const drawOrbitRing = (
        radius: number,
        tiltX: number,
        tiltZ: number,
        color: string,
        dash: number[],
        width = 1.4
      ) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tiltZ);
        ctx.scale(1, Math.cos(tiltX));
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.lineDashOffset = -phase * 22;
        ctx.stroke();
        ctx.restore();
      };

      drawOrbitRing(
        136 + smoothLevel * 10,
        1.1,
        phase * 0.2,
        "rgba(0, 229, 255, 0.42)",
        [10, 10],
        1.5
      );
      drawOrbitRing(
        126 + smoothLevel * 8,
        -1.06,
        -phase * 0.26,
        "rgba(255, 48, 70, 0.45)",
        [16, 8],
        1.5
      );
      drawOrbitRing(
        146 + smoothLevel * 12,
        0.55,
        phase * 0.11,
        "rgba(255, 255, 255, 0.14)",
        [2, 14],
        1.1
      );

      // 4. Orbiting 3D micro-particles with motion trails
      for (const p of ORBIT_PARTICLES) {
        p.angle += p.speed * (1 + smoothLevel * 1.9);
        const r = p.radius + smoothLevel * 12;
        const cosT = Math.cos(p.tiltX);
        const sinT = Math.sin(p.tiltX);
        const cosZ = Math.cos(p.tiltZ);
        const sinZ = Math.sin(p.tiltZ);

        const drawParticleAt = (ang: number, alphaScale: number, radScale: number) => {
          const lx = Math.cos(ang) * r;
          const ly = Math.sin(ang) * r * cosT;
          const lz = Math.sin(ang) * r * sinT;
          const rx = lx * cosZ - ly * sinZ;
          const ry = lx * sinZ + ly * cosZ;
          const scale = 340 / (340 - lz);
          const sx = cx + rx * scale;
          const sy = cy + ry * scale;
          const depthAlpha = Math.max(0.15, Math.min(1, (lz + 140) / 260)) * alphaScale;
          ctx.beginPath();
          ctx.arc(sx, sy, p.size * scale * radScale, 0, Math.PI * 2);
          ctx.fillStyle = p.isCyan
            ? `rgba(0, 229, 255, ${depthAlpha})`
            : `rgba(255, 65, 90, ${depthAlpha})`;
          ctx.fill();
        };

        // Subtle trailing ghost + bright head
        drawParticleAt(p.angle - p.speed * 3.5, 0.3, 0.72);
        drawParticleAt(p.angle, 0.92, 1);
      }

      // 5. Project 3D Fibonacci sphere vertices with audio-reactive displacement
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const fov = 340;

      const projected = SPHERE_POINTS.map((p, idx) => {
        const wave =
          Math.sin(p.y * 4.8 + phase * 3.4) *
          Math.cos(p.x * 3.8 - phase * 2.3);
        const disp = 1 + wave * (0.045 + smoothLevel * 0.24);
        const px = p.x * disp;
        const py = p.y * disp;
        const pz = p.z * disp;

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

      // Geodesic wireframe edges on front hemisphere
      ctx.lineWidth = 0.75;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        if (a.z < -0.25) continue;
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j];
          if (b.z < -0.25) continue;
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const distSq = dx * dx + dy * dy;
          if (distSq < 880) {
            const alpha =
              (1 - distSq / 880) * (0.14 + ((a.z + b.z + 2) / 4) * 0.26);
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

      // Depth-sorted 3D nodes
      projected.sort((a, b) => a.z - b.z);
      for (const p of projected) {
        const depthAlpha = Math.max(0.15, Math.min(1, (p.z + 1.15) / 2));
        const dotR = Math.max(1.1, (1.75 + smoothLevel * 1.45) * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, dotR, 0, Math.PI * 2);
        ctx.fillStyle = p.isCyan
          ? `rgba(0, 229, 255, ${depthAlpha * 0.92})`
          : `rgba(255, 68, 92, ${depthAlpha * 0.96})`;
        ctx.fill();
      }

      // 6. Inner precision iris & counter-rotating arc reticle
      ctx.beginPath();
      ctx.arc(cx, cy, 22 + smoothLevel * 5, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 31 + smoothLevel * 6, phase * 1.4, phase * 1.4 + Math.PI * 0.55);
      ctx.strokeStyle = "rgba(0, 229, 255, 0.85)";
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        31 + smoothLevel * 6,
        phase * 1.4 + Math.PI,
        phase * 1.4 + Math.PI * 1.55
      );
      ctx.strokeStyle = "rgba(0, 229, 255, 0.85)";
      ctx.lineWidth = 1.8;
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
            ? "bg-[#ff3046]/38 scale-110"
            : state === "listening" || state === "meeting"
            ? "bg-[#ff3046]/30 scale-105"
            : state === "thinking"
            ? "bg-[#00e5ff]/25 scale-100"
            : "bg-[#ff3046]/16 scale-95"
        }`}
      />

      <button
        type="button"
        onClick={onClick}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          pointerRef.current = {
            x: ((e.clientX - rect.left) / rect.width - 0.5) * 2,
            y: ((e.clientY - rect.top) / rect.height - 0.5) * 2,
            active: true,
          };
        }}
        onPointerLeave={() => {
          pointerRef.current.active = false;
        }}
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
