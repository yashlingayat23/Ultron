"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Laptop,
  Play,
  Terminal,
  X,
} from "lucide-react";
import {
  DEFAULT_AGENT_URL,
  autoPairDesktopAgent,
  getDesktopLink,
  pingDesktopAgent,
  runDesktopAction,
  saveDesktopLink,
} from "@/lib/desktop";

interface DesktopLinkModalProps {
  open: boolean;
  onClose: () => void;
  onStatusChange?: (online: boolean, paired: boolean) => void;
}

export function DesktopLinkModal({
  open,
  onClose,
  onStatusChange,
}: DesktopLinkModalProps) {
  const [url, setUrl] = useState(DEFAULT_AGENT_URL);
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<{
    checking: boolean;
    online: boolean;
    paired: boolean;
    note?: string;
  }>({ checking: false, online: false, paired: false });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const saved = getDesktopLink();
      setUrl(saved.url);
      setToken(saved.token);
      setStatus((s) => ({ ...s, checking: true }));
      void autoPairDesktopAgent(saved.url).then((res) => {
        const latest = getDesktopLink();
        setToken(latest.token);
        setStatus({
          checking: false,
          online: res.online,
          paired: res.paired,
          note:
            res.online && res.paired
              ? "Auto-paired with your local ULTRON Desktop Agent!"
              : undefined,
        });
        onStatusChange?.(res.online, res.paired);
      });
    });
    return () => cancelAnimationFrame(id);
  }, [open, onStatusChange]);

  if (!open) return null;

  async function handleSaveAndTest(e: React.FormEvent) {
    e.preventDefault();
    const next = { url: url.trim() || DEFAULT_AGENT_URL, token: token.trim() };
    saveDesktopLink(next);
    setStatus({ checking: true, online: false, paired: false });
    const res = await pingDesktopAgent(next);
    setStatus({
      checking: false,
      online: res.online,
      paired: res.paired,
      note: !res.online
        ? "Agent not reachable. Run `npm run agent` on your laptop first."
        : !res.paired
        ? "Agent is running, but the pairing token didn't match."
        : "Laptop paired and ready for voice commands!",
    });
    onStatusChange?.(res.online, res.paired);
  }

  async function quickTest(type: "open_app", app: string) {
    const res = await runDesktopAction({ type, app });
    setStatus((s) => ({ ...s, note: res.message }));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <div className="hud-panel hud-panel-cyan w-full max-w-lg rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#00e5ff]/50 bg-[#00e5ff]/10">
              <Laptop className="h-5 w-5 text-[#00e5ff]" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Desktop Automation Link
              </h2>
              <p className="text-xs text-[#8b93a7]">
                Control Chrome, Notepad, apps &amp; searches on this laptop.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-[#8b93a7] hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl border border-white/10 bg-black/55 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#00e5ff]">
              <Terminal className="h-3.5 w-3.5" />
              1. One-time auto-start install on laptop
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText("npm run agent:install").catch(() => undefined);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-0.5 font-mono text-[10px] text-white hover:bg-white/5"
            >
              <Copy className="h-3 w-3 text-[#00e5ff]" />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <code className="block rounded-xl bg-[#050509] px-3 py-2 font-mono text-xs text-[#d6dce8]">
            npm run agent:install
          </code>
          <p className="text-[11px] text-[#8b93a7]">
            Starts the agent silently on <code className="text-white">127.0.0.1:47823</code>{" "}
            and auto-starts whenever Windows boots. ULTRON auto-pairs on open.
          </p>
        </div>

        <form onSubmit={handleSaveAndTest} className="space-y-3">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#8b93a7] mb-1">
              2. Pairing Token
            </label>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste token printed by npm run agent..."
              className="w-full rounded-xl border border-white/15 bg-[#050509] px-3.5 py-2.5 font-mono text-xs text-white focus:border-[#00e5ff] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#8b93a7] mb-1">
              Agent URL
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#050509] px-3.5 py-2 font-mono text-xs text-[#8b93a7] focus:border-[#00e5ff] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 font-mono text-xs">
              {status.paired ? (
                <span className="inline-flex items-center gap-1 text-[#00e5ff]">
                  <CheckCircle2 className="h-4 w-4" />
                  Paired &amp; Online
                </span>
              ) : status.online ? (
                <span className="text-amber-300">Online (check token)</span>
              ) : (
                <span className="text-[#8b93a7]">Offline</span>
              )}
            </div>

            <button
              type="submit"
              disabled={status.checking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-black hover:bg-[#5ceeff] disabled:opacity-50"
            >
              {status.checking ? "Checking..." : "Save & Connect"}
            </button>
          </div>
        </form>

        {status.note && (
          <div className="rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-[#d6dce8]">
            {status.note}
          </div>
        )}

        {status.paired && (
          <div className="border-t border-white/10 pt-3 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-[#8b93a7]">
              Quick Test:
            </span>
            <button
              type="button"
              onClick={() => void quickTest("open_app", "notepad")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-white hover:border-[#00e5ff]/50"
            >
              <Play className="h-3 w-3 text-[#00e5ff]" />
              Open Notepad
            </button>
            <button
              type="button"
              onClick={() => void quickTest("open_app", "chrome")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-white hover:border-[#00e5ff]/50"
            >
              <Play className="h-3 w-3 text-[#00e5ff]" />
              Open Chrome
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
