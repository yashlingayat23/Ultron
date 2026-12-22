"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  Plus,
  Sunrise,
  Volume2,
  X,
  PlaySquare,
} from "lucide-react";
import {
  DEFAULT_WATCHLIST,
  getWatchlist, getVoicePrefs, archive, historyFor,
  saveWatchlist,
} from "@/lib/storage";
import type { MorningBriefData, WatchlistStock } from "@/lib/types";
import { useUltronVoice } from "@/lib/useUltronVoice";

export default function MorningBriefPage() {
  const [watchlist, setWatchlist] =
    useState<WatchlistStock[]>(DEFAULT_WATCHLIST);
  const [symbolInput, setSymbolInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [brief, setBrief] = useState<MorningBriefData | null>(null);
  const [past,setPast] = useState<MorningBriefData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const voice = useUltronVoice({
    speechLang: "en-IN",
    alwaysListen: false,
    onCommand: () => {},
  });

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setPast(historyFor("briefs"));
      setWatchlist(getWatchlist());
    });
    return () => cancelAnimationFrame(id);
  }, []);

  function addTicker(e: React.FormEvent) {
    e.preventDefault();
    const sym = symbolInput.trim().toUpperCase();
    if (!sym) return;
    if (watchlist.some((s) => s.symbol.toUpperCase() === sym)) {
      setSymbolInput("");
      setNameInput("");
      return;
    }
    const next = [
      ...watchlist,
      { symbol: sym, name: nameInput.trim() || sym },
    ];
    setWatchlist(next);
    saveWatchlist(next);
    setSymbolInput("");
    setNameInput("");
  }

  function removeTicker(symbol: string) {
    const next = watchlist.filter((s) => s.symbol !== symbol);
    setWatchlist(next);
    saveWatchlist(next);
  }

  async function runMorningBrief() {
    setLoading(true);
    setError(null);
    try {
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          watchlist: watchlist.map(({symbol,exchange})=>({symbol:symbol.slice(0,30),exchange})),
          timeZone,
        }),
      });
      const data = (await res.json()) as MorningBriefData & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate Morning Brief.");
      }
      setBrief(data);
      archive("briefs",data);
      setPast(historyFor("briefs"));
      if (getVoicePrefs().autoSpeak) void voice.speak(data.spokenSummary);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Morning Brief generation failed."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-6 pb-12">
      {/* Hero Launch Card */}
      <section className="hud-panel hud-panel-red rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#ff3046]/60 bg-[#ff3046]/15 shadow-[0_0_20px_rgba(255,48,70,0.35)]">
              <Sunrise className="h-6 w-6 text-[#ff3046]" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-wider text-white uppercase">
                Pre-Market Morning Brief
              </h1>
              <p className="text-xs text-[#8b93a7]">
                One tap for today&apos;s Calendar, YouTube numbers, and live
                watchlist news from public feeds.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void runMorningBrief()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#ff3046] px-6 py-3 font-display text-xs font-bold uppercase tracking-widest text-white shadow-[0_0_26px_rgba(255,48,70,0.55)] hover:bg-[#ff475b] disabled:opacity-50 transition"
          >
            <Sunrise className="h-4 w-4" />
            {loading ? "Briefing In Progress..." : "Launch Morning Brief"}
          </button>
        </div>

        {past.length > 0 && <select aria-label="Past briefs" className="mt-4 p-2 bg-black text-xs" value="" onChange={e => setBrief(past[Number(e.target.value)])}>
          <option value="" disabled>Brief history</option>{past.map((b,i) => <option key={i} value={i}>{new Date(b.generatedAt).toLocaleString()}</option>)}
        </select>}
        {brief && <p className="text-xs mt-2">Generated {new Date(brief.generatedAt).toLocaleString()}</p>}
        {/* Watchlist Editor */}
        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[#00e5ff] mb-2">
            Market Watchlist
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {watchlist.map((stock) => (
              <span
                key={stock.symbol}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-3 py-1 font-mono text-xs text-white"
              >
                <span>{stock.symbol}</span>
                <button
                  type="button"
                  onClick={() => removeTicker(stock.symbol)}
                  aria-label={`Remove ${stock.symbol}`}
                  className="text-[#8b93a7] hover:text-[#ff3046]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>

          <form onSubmit={addTicker} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={symbolInput}
              onChange={(e) => setSymbolInput(e.target.value)}
              placeholder="Ticker (e.g. TATAMOTORS, AAPL)"
              className="rounded-xl border border-white/10 bg-black/60 px-3 py-2 font-mono text-xs text-white placeholder:text-[#8b93a7]/60 focus:border-[#00e5ff]/60 focus:outline-none"
            />
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Company name (optional)"
              className="flex-1 min-w-[160px] rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs text-white placeholder:text-[#8b93a7]/60 focus:border-[#00e5ff]/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!symbolInput.trim()}
              className="inline-flex items-center gap-1 rounded-xl border border-[#00e5ff]/50 bg-[#00e5ff]/15 px-3.5 py-2 font-mono text-xs text-[#00e5ff] hover:bg-[#00e5ff]/25 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Stock
            </button>
          </form>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-[#ff3046]/40 bg-[#ff3046]/10 px-4 py-2.5 text-xs text-[#ff8a96]">
            {error}
          </div>
        )}
      </section>

      {/* Brief Output */}
      {brief && (
        <div className="space-y-4">
          {/* Mandatory Disclaimer */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="flex items-center gap-2 font-mono font-semibold uppercase tracking-wider">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>{brief.disclaimer}</span>
            </div>
            <button
              type="button"
              onClick={() => voice.isSpeaking ? voice.stopSpeaking() : void voice.speak(brief.spokenSummary)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/40 bg-black/40 px-3 py-1.5 font-mono text-[11px] text-white hover:bg-black/70"
            >
              <Volume2 className="h-3.5 w-3.5 text-[#ff3046]" />
              {voice.isSpeaking ? "Stop audio" : "Replay audio"}
            </button>
          </div>

          {/* Greeting */}
          <div className="hud-panel rounded-3xl p-5">
            <p className="font-display text-sm text-[#00e5ff]">
              {brief.greeting}
            </p>
            <p className="mt-2 text-sm text-[#e7ebf3] leading-relaxed">
              {brief.marketBrief}
            </p>
          </div>

          {/* Calendar & YouTube Snapshot */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="hud-panel rounded-2xl p-5 space-y-2">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#00e5ff]">
                <Calendar className="h-4 w-4" />
                <span>Calendar Telemetry</span>
              </div>
              <p className="text-sm text-[#d6dce8] leading-relaxed">
                {brief.calendarSummary}
              </p>
            </div>

            <div className="hud-panel rounded-2xl p-5 space-y-2">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#ff3046]">
                <PlaySquare className="h-4 w-4" />
                <span>YouTube Numbers</span>
              </div>
              <p className="text-sm text-[#d6dce8] leading-relaxed">
                {brief.youtubeSummary}
              </p>
            </div>
          </div>

          {/* Stock Highlights */}
          {brief.stockHighlights.length > 0 && (
            <div className="hud-panel rounded-3xl p-5 space-y-3">
              <h2 className="font-display text-xs font-bold uppercase tracking-[0.2em] text-white">
                Watchlist Intel ({brief.disclaimer})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {brief.stockHighlights.map((item, i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-white/10 bg-black/50 p-3.5"
                  >
                    <div className="font-mono text-xs font-bold text-[#00e5ff]">
                      {item.symbol}
                    </div>
                    <div className="mt-1 text-sm font-medium text-white">
                      {item.headline}
                    </div>
                    <p className="mt-1 text-xs text-[#8b93a7]">{item.note}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(!brief.youtubeChannel || brief.calendarSummary.includes("Calendar unavailable")) && (
            <a className="text-sm text-cyan-300 underline" href="/api/auth/google?mode=readonly&returnTo=/brief">
              Connect Calendar and YouTube (read only)
            </a>
          )}
          {/* Grounding Citations */}
          {brief.citations.length > 0 && (
            <div className="hud-panel rounded-2xl p-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b93a7] mb-2">
                Dated reports and sources
              </div>
              <div className="flex flex-wrap gap-2">
                {brief.citations.map((c, idx) => (
                  <a
                    key={idx}
                    href={c.uri}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/50 px-3 py-1 text-[11px] text-[#00e5ff] hover:border-[#00e5ff]/50"
                  >
                    <span className="max-w-[200px] truncate">{c.title}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
