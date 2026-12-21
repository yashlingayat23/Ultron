"use client";

import { disconnectDesktop } from "@/lib/desktop";
import { isOwnerProfile, selectProfile, profileKey } from "@/lib/storage";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Brain, Settings,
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
  { href: "/tools", label:"Tools", icon:Settings },
  { href: "/brief", label: "Morning Brief", icon: Sunrise },
] as const;

export function HudShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [profile, setProfile] = useState<string | null>(null);
  const [canSignIn, setCanSignIn] = useState(false);
  const ready = profile !== null;
  const guest = profile === "guest";
  const [online,setOnline] = useState(false);
  const [warning,setWarning] = useState("");
  useEffect(() => {
    let active = true, revision=0;
    const check = async () => {
      const request=++revision;
      try {
        const response = await fetch("/api/auth/status",{cache:"no-store",signal:AbortSignal.timeout(5000)});
        if (!response.ok) throw new Error();
        const status = await response.json();
        if (!active || request!==revision) return;
        const next = status.connected && status.profile
          ? status.profile
          : process.env.NODE_ENV === "development" ? "" : "guest";
        if (isOwnerProfile() && (!status.isOwner || profileKey("") !== "ultron_"+next+"_")) void disconnectDesktop(false).catch(()=>console.warn("Desktop revocation unconfirmed. Restart the agent."));
        selectProfile(next, status.connected === true && status.isOwner === true);
        setProfile(next);
        setCanSignIn(status.signInEnabled === true);
        setOnline(true);
      } catch {
        if (!active || request!==revision) return;
        setOnline(false);
        const fallback = process.env.NODE_ENV === "development" ? "" : "guest";
        // A transient status failure drops local authority without impersonating logout.
        selectProfile(fallback);
        setProfile(fallback);
      }
    };
    const offline = () => setOnline(false);
    const warn = () => setWarning("Storage unavailable. Your changes may not be saved. Export your memories.");
    void check();
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    window.addEventListener("offline",offline);
    window.addEventListener("ultron-storage-error",warn);
    return () => {
      active = false;
      window.removeEventListener("online",check);
      window.removeEventListener("focus", check);
      window.removeEventListener("offline",offline);
      window.removeEventListener("ultron-storage-error",warn);
    };
  }, []);
  const [reminder,setReminder] = useState("");
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      const tasks: {at:number;title:string}[] = JSON.parse(localStorage.getItem(profileKey("reminders")) || "[]");
      setReminder(tasks.filter(t=>t.at<=Date.now()).map(t=>t.title).join(" · "));
    };
    const timer = setInterval(check,10000);
    const frame = requestAnimationFrame(check);
    window.addEventListener("ultron-reminders",check);
    return () => {clearInterval(timer);cancelAnimationFrame(frame);window.removeEventListener("ultron-reminders",check);};
  },[ready, profile]);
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
            className="hidden lg:flex items-center gap-1 rounded-full border border-white/10 bg-[#0c0c10]/90 p-1 shadow-inner"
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
              title="Server connection"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-current"
              />
              <span className="font-mono text-[10px] tracking-[0.16em] text-[#b2aeb8] uppercase">
                {online ? "Online" : "Offline"}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 pb-24 lg:pb-8">
        {ready && reminder && <div role="alert" className="bg-amber-950 p-3 text-center text-sm text-amber-100"><Link href="/tools">Reminder · {reminder} · Manage →</Link></div>}
        {warning && <p role="alert" className="text-center text-amber-300 p-3">{warning}</p>}
        {guest && pathname !== "/google" && (
          <div className="flex flex-wrap items-center justify-center gap-3 px-4 pt-3 text-xs text-zinc-300">
            <span>Local mode · Sign in for your saved workspace.</span>
            {online && canSignIn ? (
              <a className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 font-semibold text-red-200 hover:bg-red-500/20"
                href={"/api/auth/google?mode=identity&returnTo=" + encodeURIComponent(pathname)}>
                Sign in with Google
              </a>
            ) : <Link className="underline" href="/google">Check connection</Link>}
          </div>
        )}
        {ready ? <div key={profile}>{children}</div> : <p role="status" className="p-6 text-center">Loading Ultron…</p>}
      </main>

      {/* Mobile Bottom Navigation (min 44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#07070a]/95 backdrop-blur-md px-2 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 gap-1">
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
