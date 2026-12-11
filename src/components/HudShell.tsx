"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Brain,
  Cpu,
  Globe,
  Sunrise,
  Download,
} from "lucide-react";

const emptySubscribe = () => () => {};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const NAV_ITEMS = [
  { href: "/", label: "Core", icon: Cpu },
  { href: "/memory", label: "Memory", icon: Brain },
  { href: "/google", label: "Google Hub", icon: Globe },
  { href: "/brief", label: "Morning Brief", icon: Sunrise },
] as const;

export function HudShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const standaloneMatched = useSyncExternalStore(
    emptySubscribe,
    () => window.matchMedia("(display-mode: standalone)").matches,
    () => false
  );
  const [installedOverride, setInstalledOverride] = useState(false);
  const isInstalled = standaloneMatched || installedOverride;

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // Ignore SW registration failure in unsupported contexts
        });
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  async function handleInstallClick() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === "accepted") {
      setInstallPrompt(null);
      setInstalledOverride(true);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col ultron-grid-bg text-[#f2f1f4]">
      {/* Subtle atmospheric scan-line overlay behind content */}
      <div
        aria-hidden="true"
        className="ultron-scanlines fixed inset-0 z-0 opacity-60"
      />

      {/* Top HUD Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#07070a]/88 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link
            href="/"
            className="flex items-center gap-3 group rounded-xl py-0.5 pr-2 focus-visible:outline-2 focus-visible:outline-[#ff2a3d]"
          >
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#ff2a3d]/65 bg-[#ff2a3d]/12 shadow-[0_0_14px_rgba(255,42,61,0.3)]">
              <span className="h-3.5 w-3.5 rounded-full bg-[#ff2a3d] shadow-[0_0_10px_rgba(255,42,61,0.75)]" />
              <span className="absolute inset-0 rounded-full border border-[#ff2a3d]/35 scale-115 opacity-70 transition-transform duration-200 group-hover:scale-125" />
            </span>
            <div className="leading-tight">
              <div className="font-display text-sm sm:text-base font-bold tracking-[0.26em] text-[#f2f1f4] glow-red-text">
                ULTRON
              </div>
              <div className="font-mono text-[10px] tracking-[0.18em] text-[#b2aeb8] uppercase">
                Personal Tactical AI
              </div>
            </div>
          </Link>

          {/* Desktop / Tablet Pill Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1 rounded-full border border-white/10 bg-[#0c0c10]/90 p-1 shadow-inner"
          >
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium tracking-wider uppercase transition-colors duration-150 ${
                    active
                      ? "bg-[#ff2a3d]/18 text-[#f2f1f4] border border-[#ff2a3d]/55 shadow-[0_0_16px_rgba(255,42,61,0.22)]"
                      : "text-[#b2aeb8] hover:text-[#f2f1f4] hover:bg-white/[0.05] border border-transparent"
                  }`}
                >
                  <Icon
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? "text-[#ff2a3d]" : "text-[#8a8694]"
                    }`}
                  />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Status + PWA Install */}
          <div className="flex items-center gap-2">
            {installPrompt && !isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                aria-label="Install ULTRON app"
                className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#ff2a3d]/45 bg-[#ff2a3d]/12 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#f2f1f4] hover:bg-[#ff2a3d]/22 transition-colors"
              >
                <Download className="h-3.5 w-3.5 text-[#ff2a3d]" aria-hidden="true" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}
            <div
              className="flex items-center gap-2 rounded-full border border-white/10 bg-[#0c0c10] px-3 py-1.5"
              title="System Online"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[#34d399] shadow-[0_0_6px_rgba(52,211,153,0.6)]"
              />
              <span className="font-mono text-[10px] tracking-[0.16em] text-[#b2aeb8] uppercase">
                Online
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 pb-24 md:pb-8">{children}</main>

      {/* Mobile Bottom Navigation (min 44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#07070a]/95 backdrop-blur-md px-2 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-4 gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-mono uppercase tracking-wider transition-colors ${
                  active
                    ? "bg-[#ff2a3d]/16 text-[#f2f1f4] border border-[#ff2a3d]/45"
                    : "text-[#b2aeb8] hover:text-[#f2f1f4] border border-transparent"
                }`}
              >
                <Icon
                  aria-hidden="true"
                  className={`h-4 w-4 ${
                    active ? "text-[#ff2a3d]" : "text-[#8a8694]"
                  }`}
                />
                <span>{label.split(" ")[0]}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
