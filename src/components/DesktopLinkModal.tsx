"use client";

import { isSignedInProfile } from "@/lib/storage";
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
  pairDesktopAgent,
  disconnectDesktop,
  getDesktopLink,
  reconnectDesktop,
  runDesktopAction,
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
      setToken("");
      setStatus((s) => ({ ...s, checking: true }));
      void reconnectDesktop().then(paired => {
        setStatus({checking:false,online:paired,paired});
        onStatusChange?.(paired, paired);
      });
    });
    return () => cancelAnimationFrame(id);
  }, [open, onStatusChange]);

  if (!open || (!isSignedInProfile() && process.env.NODE_ENV !== "development")) return null;

  async function handleSaveAndTest(e: React.FormEvent) {
    e.preventDefault();
    setStatus({checking:true, online:false, paired:false});
    try {
      await pairDesktopAgent(url,token);
      setToken("");
      setStatus({checking:false,online:true,paired:true,note:"Linked for up to 12 hours in this tab."});
      onStatusChange?.(true,true);
    } catch (error) {
      setStatus({checking:false,online:false,paired:false,note:error instanceof Error ? error.message : "Connection failed."});
    }
  }

  async function quickTest(type: "open_app", app: string) {
    const res = await runDesktopAction({ type, app });
    setStatus((s) => ({ ...s, note: res.message }));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-link-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
    >
      <div className="hud-panel hud-panel-red w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#ff2a3d]/50 bg-[#ff2a3d]/12">
              <Laptop className="h-5 w-5 text-[#ff2a3d]" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="desktop-link-title"
                className="font-display text-base font-bold text-[#f2f1f4]"
              >
                Desktop Automation Link
              </h2>
              <p className="text-xs text-[#b2aeb8]">
                Use voice commands with your linked Windows laptop.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Desktop Automation Link modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl p-2 text-[#b2aeb8] hover:bg-white/5 hover:text-[#f2f1f4]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#09090d] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#ff5c6c]">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              1. One-time auto-start install on laptop
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText("npm run agent:install").catch(() => undefined);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 font-mono text-[10px] text-[#f2f1f4] hover:bg-white/5"
            >
              <Copy className="h-3 w-3 text-[#ff5c6c]" aria-hidden="true" />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <code className="block rounded-xl bg-[#07070a] px-3 py-2 font-mono text-xs text-[#f2f1f4]">
            npm run agent:install
          </code>
          <p className="text-[11px] text-[#b2aeb8]">
            Starts the agent silently on <code className="text-[#f2f1f4]">127.0.0.1:47823</code>{" "}
            at Windows sign-in. Trusted laptops reconnect automatically. For manual setup use the current code from desktop-agent/.agent-token.
          </p>
        </div>

        <details className="text-xs text-[#b2aeb8]">
          <summary className="cursor-pointer text-white">Voice commands and local Whisper setup</summary>
          <p className="mt-2">Run <code>npm run agent:setup</code> once with Python 3.12 for advanced commands. Choose Local wake in Core and keep it open or minimized. Say “Hey Ultron, open Chrome”.</p>
          <p className="mt-2">Try “List screen controls”, “Click the Download button”, “Copy this and paste it into Word”, “Set brightness to 50 percent” or “Organize Downloads”. Switch to the target window within three seconds and review any Windows prompt.</p>
        </details>
        {!status.paired && isSignedInProfile() && (
          <button type="button" disabled={status.checking} className="rounded-xl border border-white/20 p-3 text-sm"
            onClick={async () => {
              const paired = await reconnectDesktop(true);
              setStatus({checking:false,online:paired,paired,note:paired ? "Automatic link enabled." : "Allow local network access and check the laptop agent."});
              onStatusChange?.(paired,paired);
            }}>Reconnect automatically</button>
        )}
        <form onSubmit={handleSaveAndTest} className="space-y-3">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#b2aeb8] mb-1">
              Manual pairing code
            </label>
            <input
              aria-label="Pairing code" type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste the current pairing code"
              className="w-full rounded-xl border border-white/15 bg-[#07070a] px-3.5 py-2.5 font-mono text-xs text-[#f2f1f4] focus:border-[#ff2a3d]"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#b2aeb8] mb-1">
              Agent URL
            </label>
            <input
              type="text"
              aria-label="Agent URL" value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#07070a] px-3.5 py-2 font-mono text-xs text-[#b2aeb8] focus:border-[#ff2a3d]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 font-mono text-xs">
              {status.paired ? (
                <span className="inline-flex items-center gap-1 text-[#34d399]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Paired &amp; Online
                </span>
              ) : status.online ? (
                <span className="text-amber-300">Online (check token)</span>
              ) : (
                <span className="text-[#8a8694]">Offline</span>
              )}
            </div>

            <button
              type="submit"
              disabled={status.checking}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#ff2a3d] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#f2f1f4] hover:bg-[#e11d2e] disabled:opacity-50"
            >
              {status.checking ? "Checking..." : "Save & Connect"}
            </button>
          </div>
        </form>

        {status.note && (
          <div className="rounded-xl border border-white/10 bg-[#09090d] px-3 py-2 text-xs text-[#d4d0da]">
            {status.note}
          </div>
        )}

        {status.paired && (
          <div className="border-t border-white/10 pt-3 flex flex-wrap items-center gap-2">
            <button onClick={async () => {
              let note = "Disconnected.";
              try { await disconnectDesktop(); } catch { note = "Cleared locally. Restart the agent to revoke remaining sessions."; }
              setStatus({checking:false,online:false,paired:false,note});
              onStatusChange?.(false,false);
            }}>Disconnect</button>
            <span className="font-mono text-[10px] uppercase text-[#8a8694]">
              Quick Test:
            </span>
            <button
              type="button"
              onClick={() => void quickTest("open_app", "notepad")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-[#f2f1f4] hover:border-[#ff2a3d]/50"
            >
              <Play className="h-3 w-3 text-[#ff2a3d]" aria-hidden="true" />
              Open Notepad
            </button>
            <button
              type="button"
              onClick={() => void quickTest("open_app", "chrome")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-[#f2f1f4] hover:border-[#ff2a3d]/50"
            >
              <Play className="h-3 w-3 text-[#ff2a3d]" aria-hidden="true" />
              Open Chrome
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
