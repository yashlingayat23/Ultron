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
    <div className="min-h-dvh flex flex-col ultron-grid-bg text-[#f4f5f8]">
      {/* Top HUD Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#05050a]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-3 group">
            <span className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[#ff3046]/60 bg-[#ff3046]/10 shadow-[0_0_16px_rgba(255,48,70,0.4)]">
              <span className="h-3.5 w-3.5 rounded-full bg-[#ff3046] shadow-[0_0_12px_#ff3046]" />
              <span className="absolute inset-0 rounded-full border border-[#00e5ff]/40 scale-110 opacity-60 group-hover:scale-125 transition-transform" />
            </span>
            <div>
              <div className="font-display text-sm sm:text-base font-bold tracking-[0.26em] text-white glow-red-text">
                ULTRON
              </div>
              <div className="font-mono text-[10px] tracking-[0.18em] text-[#00e5ff]/80 uppercase">
                Personal Tactical AI
              </div>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1.5 rounded-full border border-white/10 bg-black/50 p-1">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium tracking-wider uppercase transition-all ${
                    active
                      ? "bg-[#ff3046]/20 text-white border border-[#ff3046]/60 shadow-[0_0_18px_rgba(255,48,70,0.28)]"
                      : "text-[#8b93a7] hover:text-white hover:bg-white/5 border border-transparent"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      active ? "text-[#ff3046]" : "text-[#00e5ff]/70"
                    }`}
                  />
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Status + PWA Install */}
          <div className="flex items-center gap-2">
            {installPrompt && !isInstalled && (
              <button
                onClick={handleInstallClick}
                className="flex items-center gap-1.5 rounded-full border border-[#00e5ff]/50 bg-[#00e5ff]/10 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#00e5ff] hover:bg-[#00e5ff]/20 transition"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/60 px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-[#00e5ff] shadow-[0_0_8px_#00e5ff] animate-pulse" />
              <span className="font-mono text-[10px] tracking-widest text-[#8b93a7] uppercase">
                Online
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-24 md:pb-8">{children}</main>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#05050a]/95 backdrop-blur-xl px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-4 gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-mono uppercase tracking-wider transition ${
                  active
                    ? "bg-[#ff3046]/15 text-white border border-[#ff3046]/45"
                    : "text-[#8b93a7] hover:text-white"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${
                    active ? "text-[#ff3046]" : "text-[#00e5ff]/75"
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
