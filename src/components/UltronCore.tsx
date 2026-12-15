"use client";

import { useEffect, useRef } from "react";
import type { CoreState } from "@/lib/types";

interface UltronCoreProps {
  state: CoreState;
  listeningMode: string;
  audioLevel: number; // 0 to 1
  onClick?: () => void;
}

const STATE_LABELS: Record<
  CoreState,
  { title: string; subtitle: string; dotClass: string }
> = {
  idle: {
    title: "STANDBY",
    subtitle: "Tap the Core to activate the microphone",
    dotClass: "bg-[#8a8694]",
  },
  listening: {
    title: "LISTENING",
    subtitle: "Speak anytime — no wake phrase needed",
    dotClass: "bg-[#ff2a3d] shadow-[0_0_8px_rgba(255,42,61,0.75)]",
  },
  thinking: {
    title: "PROCESSING",
    subtitle: "Synthesizing neural response",
    dotClass: "bg-[#f59e0b] shadow-[0_0_8px_rgba(245,158,11,0.7)]",
  },
  speaking: {
    title: "TRANSMITTING",
    subtitle: "Ultron audio stream active",
    dotClass: "bg-[#ff5c6c] shadow-[0_0_10px_rgba(255,92,108,0.85)]",
  },
  meeting: {
    title: "MEETING MODE",
    subtitle: "Capturing live room audio",
    dotClass: "bg-[#ff2a3d] shadow-[0_0_8px_rgba(255,42,61,0.75)]",
  },
};

interface Point3D {
  x: number;
  y: number;
  z: number;
  spark: boolean;
  sizeBias: number;
}

interface OrbitParticle {
  radius: number;
  angle: number;
  speed: number;
  tiltX: number;
  tiltZ: number;
  size: number;
  brightness: number;
  spark: boolean;
  accentCyan: boolean;
}

interface Shockwave {
  radius: number;
  alpha: number;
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
      spark: i % 13 === 0,
      sizeBias: 0.8 + ((i * 7) % 5) * 0.14,
    });
  }
  return pts;
}

function buildOrbitParticles(count: number): OrbitParticle[] {
  const list: OrbitParticle[] = [];
  for (let i = 0; i < count; i++) {
    const seed = (i * 1.61803398875) % 1;
    const spark = i % 9 === 0;
    list.push({
      radius: 106 + (i % 8) * 6.5,
      angle: (i / count) * Math.PI * 2,
      speed: (0.008 + seed * 0.015) * (i % 2 === 0 ? 1 : -1),
      tiltX: ((i % 5) - 2) * 0.38,
      tiltZ: seed * Math.PI,
      size: spark ? 2.3 : 1.05 + (i % 3) * 0.42,
      brightness: spark ? 1 : 0.52 + seed * 0.38,
      spark,
      accentCyan: i % 19 === 0, // Sparse telemetry accent (<6%)
    });
  }
  return list;
}

export function UltronCore({ state, audioLevel, onClick, listeningMode }: UltronCoreProps) {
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

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    const isLowPower =
      window.innerWidth < 640 ||
      (typeof navigator.hardwareConcurrency === "number" &&
        navigator.hardwareConcurrency <= 4);

    const spherePoints = buildFibonacciSphere(isLowPower ? 88 : 156);
    const orbitParticles = buildOrbitParticles(isLowPower ? 28 : 52);

    let rafId = 0;
    let rotY = 0;
    let rotX = 0.24;
    let phase = 0;
    let smoothLevel = 0;
    let lastWaveTime = 0;
    let lastFrameTime = performance.now();
    const shockwaves: Shockwave[] = [];

    const drawFrame = (now: number, stepMotion: boolean) => {
      const dt = Math.min(2.2, Math.max(0.4, (now - lastFrameTime) / 16.667));
      lastFrameTime = now;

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
          ? Math.max(levelRef.current, reducedMotion ? 0.35 : 0.26 + Math.abs(Math.sin(phase * 2.6)) * 0.38)
          : currentState === "listening" || currentState === "meeting"
          ? Math.max(levelRef.current, reducedMotion ? 0.2 : 0.14 + Math.abs(Math.sin(phase * 1.8)) * 0.2)
          : currentState === "thinking"
          ? 0.28
          : 0.05;

      smoothLevel += (targetLevel - smoothLevel) * (reducedMotion ? 0.12 : 0.16);

      if (stepMotion && !reducedMotion) {
        const speed =
          currentState === "thinking"
            ? 0.022
            : currentState === "speaking"
            ? 0.018
            : currentState === "listening" || currentState === "meeting"
            ? 0.012
            : 0.0045;

        rotY += (speed + (pointerRef.current.active ? pointerRef.current.x * 0.012 : 0)) * dt;
        const targetRotX =
          0.24 +
          Math.sin(phase * 0.4) * 0.14 +
          (pointerRef.current.active ? pointerRef.current.y * 0.3 : 0);
        rotX += (targetRotX - rotX) * 0.07;
        phase += 0.042 * dt;

        // Restrained shockwave pulses (<= 1.6 cycles/sec, never flashing)
        const waveInterval =
          currentState === "speaking"
            ? 750
            : currentState === "listening" || currentState === "meeting"
            ? 1100
            : currentState === "thinking"
            ? 850
            : 2800;

        if (now - lastWaveTime > waveInterval) {
          lastWaveTime = now;
          shockwaves.push({
            radius: 56,
            alpha: currentState === "idle" ? 0.18 : 0.42,
          });
        }
      }

      // 1. Volumetric crimson/scarlet plasma core with restrained outer halo
      const breath = reducedMotion ? 0 : Math.sin(phase * 0.9) * 2.2;
      const baseRadius = 82 + smoothLevel * 14 + breath;

      const outerHalo = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.3,
        cx,
        cy,
        baseRadius * 1.72
      );
      outerHalo.addColorStop(0, "rgba(255, 224, 230, 0.92)");
      outerHalo.addColorStop(0.18, "rgba(255, 42, 61, 0.72)");
      outerHalo.addColorStop(0.45, "rgba(138, 15, 28, 0.32)");
      outerHalo.addColorStop(0.76, "rgba(138, 15, 28, 0.08)");
      outerHalo.addColorStop(1, "rgba(7, 7, 10, 0)");

      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.72, 0, Math.PI * 2);
      ctx.fillStyle = outerHalo;
      ctx.fill();

      // Hot inner core sphere
      const coreGlow = ctx.createRadialGradient(
        cx,
        cy,
        2,
        cx,
        cy,
        26 + smoothLevel * 8
      );
      coreGlow.addColorStop(0, "rgba(255, 240, 244, 0.95)");
      coreGlow.addColorStop(0.45, "rgba(255, 72, 92, 0.65)");
      coreGlow.addColorStop(1, "rgba(255, 42, 61, 0)");
      ctx.beginPath();
      ctx.arc(cx, cy, 26 + smoothLevel * 8, 0, Math.PI * 2);
      ctx.fillStyle = coreGlow;
      ctx.fill();

      // 2. Smooth expanding radial shockwave rings
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const w = shockwaves[i];
        w.radius += (1.15 + smoothLevel * 1.2) * dt;
        w.alpha *= 0.965;
        if (w.alpha < 0.02 || w.radius > 164) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, w.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 42, 61, ${w.alpha})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // 3. Restrained 3D orbital rings
      const ringBoost = 1 + smoothLevel * 0.45;
      const drawOrbitRing = (
        radius: number,
        tiltX: number,
        tiltZ: number,
        color: string,
        dash: number[],
        width = 1.3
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
        ctx.lineDashOffset = -phase * 16;
        ctx.stroke();
        ctx.restore();
      };

      drawOrbitRing(
        134 + smoothLevel * 8,
        1.1,
        phase * 0.16,
        `rgba(255, 42, 61, ${Math.min(0.65, 0.34 * ringBoost)})`,
        [14, 10],
        1.35
      );
      drawOrbitRing(
        124 + smoothLevel * 6,
        -1.05,
        -phase * 0.22,
        `rgba(225, 29, 46, ${Math.min(0.55, 0.26 * ringBoost)})`,
        [8, 12],
        1.2
      );
      drawOrbitRing(
        144 + smoothLevel * 10,
        0.58,
        phase * 0.09,
        "rgba(242, 241, 244, 0.11)",
        [2, 16],
        1
      );

      // 4. Orbiting 3D particles + bright sparks with trails
      for (const p of orbitParticles) {
        if (stepMotion && !reducedMotion) {
          p.angle += p.speed * (1 + smoothLevel * 1.45) * dt;
        }
        const r = p.radius + smoothLevel * 10;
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
          const depthAlpha =
            Math.max(0.12, Math.min(1, (lz + 140) / 250)) * p.brightness * alphaScale;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.8, p.size * scale * radScale), 0, Math.PI * 2);
          if (p.spark) {
            ctx.fillStyle = p.accentCyan
              ? `rgba(34, 211, 238, ${depthAlpha})`
              : `rgba(255, 215, 222, ${depthAlpha})`;
          } else {
            ctx.fillStyle = `rgba(255, 52, 74, ${depthAlpha})`;
          }
          ctx.fill();
        };

        if (!reducedMotion) {
          drawParticleAt(p.angle - p.speed * 3, 0.25, 0.7);
        }
        drawParticleAt(p.angle, 0.92, 1);
      }

      // 5. Project 3D Fibonacci sphere vertices with smooth audio displacement
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const fov = 340;

      const projected = spherePoints.map((p) => {
        const wave = reducedMotion
          ? 0
          : Math.sin(p.y * 4.4 + phase * 2.8) * Math.cos(p.x * 3.6 - phase * 1.9);
        const disp = 1 + wave * (0.035 + smoothLevel * 0.2);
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
          spark: p.spark,
          sizeBias: p.sizeBias,
        };
      });

      // Geodesic wireframe edges on front hemisphere
      ctx.lineWidth = 0.7;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        if (a.z < -0.2) continue;
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j];
          if (b.z < -0.2) continue;
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const distSq = dx * dx + dy * dy;
          if (distSq < 780) {
            const alpha =
              (1 - distSq / 780) * (0.1 + ((a.z + b.z + 2) / 4) * 0.22);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.strokeStyle = `rgba(255, 42, 61, ${alpha})`;
            ctx.stroke();
          }
        }
      }

      // Depth-sorted 3D nodes (size + brightness attenuated by z-depth)
      projected.sort((a, b) => a.z - b.z);
      for (const p of projected) {
        const depthAlpha = Math.max(0.14, Math.min(1, (p.z + 1.15) / 2));
        const dotR = Math.max(
          0.95,
          (1.45 + smoothLevel * 1.15) * p.sizeBias * p.scale
        );
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, dotR, 0, Math.PI * 2);
        if (p.spark) {
          ctx.fillStyle = `rgba(255, 224, 230, ${depthAlpha * 0.96})`;
        } else {
          ctx.fillStyle = `rgba(255, 48, 68, ${depthAlpha * 0.92})`;
        }
        ctx.fill();
      }

      // 6. Inner precision iris & subtle crimson/white arc reticle
      ctx.beginPath();
      ctx.arc(cx, cy, 21 + smoothLevel * 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 236, 240, 0.72)";
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 30 + smoothLevel * 5.5, phase * 1.1, phase * 1.1 + Math.PI * 0.52);
      ctx.strokeStyle = `rgba(255, 42, 61, ${Math.min(0.95, 0.58 * ringBoost)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        30 + smoothLevel * 5.5,
        phase * 1.1 + Math.PI,
        phase * 1.1 + Math.PI * 1.52
      );
      ctx.strokeStyle = `rgba(255, 42, 61, ${Math.min(0.95, 0.58 * ringBoost)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    };

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      if (now - lastFrameTime > (stateRef.current === "idle" ? 48 : 22)) drawFrame(now, true);
      if (!reducedMotion) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const handleVisibility = () => {
      if (!document.hidden && !rafId && !reducedMotion) {
        lastFrameTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        drawFrame(performance.now(), false);
      } else if (!reducedMotion && !rafId && !document.hidden) {
        lastFrameTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    motionQuery.addEventListener("change", handleMotionChange);

    if (reducedMotion) {
      drawFrame(performance.now(), false);
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibility);
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, []);

  const meta = STATE_LABELS[state];

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute h-64 w-64 rounded-full blur-3xl transition-opacity duration-500 ${
          state === "speaking"
            ? "bg-[#ff2a3d]/30 opacity-100"
            : state === "listening" || state === "meeting"
            ? "bg-[#ff2a3d]/24 opacity-95"
            : state === "thinking"
            ? "bg-[#8a0f1c]/30 opacity-90"
            : "bg-[#8a0f1c]/18 opacity-75"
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
        className="group relative flex items-center justify-center rounded-full transition-transform duration-200 hover:scale-[1.015] active:scale-[0.985]"
      >
        <canvas
          ref={canvasRef}
          className="h-[clamp(220px,32vw,310px)] w-[clamp(220px,32vw,310px)]"
        />
      </button>

      <div className="mt-1 text-center" aria-live="polite">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-[#0c0c10]/90 px-4 py-1 shadow-[0_6px_18px_rgba(0,0,0,0.5)]">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${meta.dotClass}`}
          />
          <span className="font-display text-[11px] font-bold tracking-[0.24em] text-[#f2f1f4]">
            {meta.title}
          </span>
        </div>
        <p className="mt-1.5 font-mono text-[11px] text-[#b2aeb8]">
          {state === "listening" ? listeningMode : meta.subtitle}
        </p>
      </div>
    </div>
  );
}
