import { useState } from "react";
import { Zap, Play, Subtitles, Maximize2 } from "lucide-react";

const ARCH_CARDS = [
  {
    num: "01",
    title: "Feed Cleaner",
    desc: "Batched /api/scan/feed scoring, clean Title Case & video frames, Shorts left untouched, render-before-hide safety so thumbnails never go black.",
  },
  {
    num: "02",
    title: "In-Tab Caption Bridge",
    desc: "Reads signed captions, duration, and description right from your active YouTube tab, avoiding server-side IP blocks.",
  },
  {
    num: "03",
    title: "Fullscreen-Safe Mount",
    desc: "Attaches directly to #movie_player (not document.body) so the sticker and Q&A drawer stay visible in fullscreen mode.",
  },
  {
    num: "04",
    title: "Local-First Keys",
    desc: "Core ML works offline with zero API keys; optional Google AI Studio or OpenCode Go keys stay in chrome.storage.local and are never saved on the server.",
  },
] as const;

export default function ExtensionShowcase() {
  const [drawerTab, setDrawerTab] = useState<"verdict" | "ask">("verdict");
  const [missingCaptions, setMissingCaptions] = useState<boolean>(false);
  const [timelineTime, setTimelineTime] = useState<string>("00:00");
  const [progressPct, setProgressPct] = useState<number>(18);

  const seekTo = (label: string, pct: number) => {
    setTimelineTime(label);
    setProgressPct(pct);
  };

  return (
    <section
      id="extension"
      className="mx-auto w-[min(100%,1280px)] scroll-mt-24 px-[clamp(20px,4vw,48px)] py-[clamp(72px,9vw,120px)]"
      aria-labelledby="extension-heading"
    >
      <div className="max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">
          CHROME MV3 EXTENSION
        </p>
        <h2
          id="extension-heading"
          className="mt-2 font-medium leading-none text-white"
          style={{ fontSize: "clamp(38px, 5vw, 64px)", letterSpacing: "-0.055em" }}
        >
          Right inside YouTube.
        </h2>
        <p className="mt-[22px] max-w-[620px] text-[16px] leading-[1.55] text-[#dcdcdc]">
          The feed gets cleaned before you even hover. Open a video and the verdict drawer rides
          along too, even in fullscreen. Most tools give up there.
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left: Interactive Watch-Player Mockup */}
        <div className="flex flex-col justify-between rounded-[12px] border border-[rgba(255,255,255,0.09)] bg-[#121212] p-3.5 lg:col-span-7">
          <div className="relative min-h-[360px] flex-1 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#161820] via-[#0F1117] to-[#0B0C10] p-4">
            {/* Real cropped video still (bundled showcase frame) under a cinematic scrim */}
            <img
              src="/showcase/player-still.webp"
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/15"
              aria-hidden="true"
            />

            {/* Floating Frosted Mini-Drawer */}
            <div
              className="absolute bottom-[62px] right-[14px] z-20 flex flex-col rounded-2xl border border-white/15 bg-[#0C0D12]/92 p-3 shadow-[0_18px_48px_rgba(0,0,0,0.75)] backdrop-blur-xl"
              style={{ width: "min(300px, calc(100% - 28px))" }}
              role="region"
              aria-label="Extension drawer preview"
            >
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#F5F5F7]">
                  <Zap size={12} fill="currentColor" aria-hidden="true" />
                  BaitLens
                </span>
                <div className="inline-flex rounded-full border border-white/10 bg-white/[0.04] p-0.5" role="tablist" aria-label="Player drawer tabs">
                  {(["verdict", "ask"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={drawerTab === tab}
                      onClick={() => setDrawerTab(tab)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition-colors ${
                        drawerTab === tab ? "bg-white/15 text-[#F5F5F7]" : "text-white/55 hover:text-white"
                      }`}
                    >
                      {tab === "verdict" ? "Verdict" : "Ask Video"}
                    </button>
                  ))}
                </div>
              </div>

              {drawerTab === "verdict" ? (
                <div className="space-y-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="num text-base font-extrabold text-[#F5F5F7]">38%</span>
                    {missingCaptions ? (
                      <span className="rounded-full border border-dashed border-white/30 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-[#E4E4E7]">
                        Unverified — No Captions
                      </span>
                    ) : (
                      <span className="rounded-full border border-[#34D399]/40 bg-[#34D399]/15 px-2 py-0.5 text-[10px] font-semibold text-[#6EE7B7]">
                        Legitimate
                      </span>
                    )}
                  </div>

                  {missingCaptions ? (
                    <div className="space-y-2">
                      <p className="leading-snug text-white/70">
                        No transcript or description captured yet. BaitLens will not invent Honesty or Mismatch scores.
                      </p>
                      <span className="inline-flex rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-semibold text-[#F5F5F7]">
                        Transcribe Audio (Whisper)
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-white/80">
                        <span className="rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 num">Honesty 6/10</span>
                        <span className="rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 num">AI Slop 5/10</span>
                      </div>
                      <p className="leading-snug text-white/75">
                        <span className="font-semibold text-white/50">Promise:</span> Explains why the routing fix failed.
                        <br />
                        <span className="font-semibold text-white/50">Delivery:</span> Shows logs and patch steps directly.
                      </p>
                      <button
                        type="button"
                        onClick={() => seekTo("02:39", 26)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#34D399]/40 bg-[#34D399]/15 px-2.5 py-1 text-[10.5px] font-bold text-[#6EE7B7] hover:bg-[#34D399]/25"
                      >
                        Jump 2:39 ↗
                      </button>
                    </>
                  )}

                  <div className="border-t border-white/10 pt-2">
                    <button
                      type="button"
                      aria-pressed={missingCaptions}
                      onClick={() => setMissingCaptions((m) => !m)}
                      className="text-[10px] font-semibold text-white/60 underline decoration-white/25 underline-offset-2 hover:text-white"
                    >
                      {missingCaptions ? "Restore Captions Preview" : "Simulate Missing Captions"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 text-[11px]">
                  <div className="ml-auto max-w-[85%] rounded-lg bg-white/10 px-2.5 py-1 text-white/90">
                    Key points &amp; timestamps?
                  </div>
                  <div className="space-y-1.5 rounded-lg border border-white/10 bg-white/[0.04] p-2.5 text-white/80">
                    <p className="leading-snug">
                      Setup overview starts at{" "}
                      <button
                        type="button"
                        onClick={() => seekTo("00:18", 8)}
                        className="num rounded-full border border-[#34D399]/40 bg-[#34D399]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#6EE7B7] hover:bg-[#34D399]/25"
                      >
                        [00:18]
                      </button>
                      ; root cause and fix appear at{" "}
                      <button
                        type="button"
                        onClick={() => seekTo("02:39", 26)}
                        className="num rounded-full border border-[#34D399]/40 bg-[#34D399]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#6EE7B7] hover:bg-[#34D399]/25"
                      >
                        [02:39]
                      </button>
                      .
                    </p>
                  </div>
                  <p className="text-[9.5px] leading-snug text-white/50">
                    Capture-phase key isolation: typing Space/K/F/M never pauses playback.
                  </p>
                </div>
              )}
            </div>

            {/* Bottom Progress Bar + Controls + Floating Sticker */}
            <div className="absolute inset-x-3 bottom-2.5 z-10 flex items-center gap-3">
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="relative flex h-[5px] w-full gap-[3px]" aria-hidden="true">
                  {[24, 20, 32, 24].map((w, i) => (
                    <span key={i} className="h-full rounded-full bg-white/30" style={{ flexGrow: w }} />
                  ))}
                  <div className="absolute inset-y-0 left-0 overflow-hidden rounded-full" style={{ width: `${progressPct}%` }}>
                    <div className="h-full w-full bg-[#FF0033] transition-all duration-300" />
                  </div>
                  <span
                    className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-[#FF0033] shadow-[0_0_8px_rgba(255,0,51,0.8)] transition-all duration-300"
                    style={{ left: `calc(${progressPct}% - 6px)` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-white/75">
                  <div className="flex items-center gap-2.5">
                    <Play size={12} fill="currentColor" aria-hidden="true" />
                    <span className="num font-mono" data-testid="mock-player-time">
                      {timelineTime} / 12:36
                    </span>
                  </div>
                  <div className="flex items-center gap-2 pr-14 text-white/60">
                    <Subtitles size={13} aria-hidden="true" />
                    <Maximize2 size={12} aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDrawerTab((t) => (t === "verdict" ? "ask" : "verdict"))}
              aria-label="Toggle BaitLens sticker drawer tab"
              className="absolute bottom-[18px] right-[14px] z-30 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#34D399]/80 bg-[#0B0C10] text-[#F5F5F7] shadow-[0_8px_22px_rgba(0,0,0,0.65)] transition-transform hover:scale-105"
            >
              <Zap size={17} fill="currentColor" aria-hidden="true" />
              <span className="num absolute -right-1 -top-1 rounded-full bg-[#34D399] px-1 text-[8.5px] font-extrabold text-[#0D0D10]">
                38%
              </span>
            </button>
          </div>
        </div>

        {/* Right: 4 Concise Architecture Cards */}
        <div className="flex flex-col justify-between gap-3 lg:col-span-5">
          {ARCH_CARDS.map((card) => (
            <div
              key={card.num}
              className="rounded-[16px] border border-[rgba(255,255,255,0.08)] bg-[#212121] px-5 py-[18px]"
            >
              <p className="text-[15px] font-bold text-[#F5F5F7]">
                <span className="num mr-1.5 font-mono text-white/45">{card.num} ·</span>
                {card.title}
              </p>
              <p className="mt-2 text-[13.5px] leading-[1.65] text-[#dcdcdc]">{card.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 3-Step Local Load Strip */}
      <div className="mt-6 grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-xs text-white/75 md:grid-cols-3">
        <div>
          <span className="font-bold text-[#F5F5F7]">1. Start locally.</span> Run{" "}
          <code className="text-white/90">Start BaitLens.command</code> or{" "}
          <code className="text-white/90">./setup_and_run.sh</code> (<code className="text-white/90">:8019</code>).
        </div>
        <div>
          <span className="font-bold text-[#F5F5F7]">2. Load unpacked.</span> Open{" "}
          <code className="text-white/90">chrome://extensions</code>, turn on Developer mode, select{" "}
          <code className="text-white/90">extension/</code>.
        </div>
        <div>
          <span className="font-bold text-[#F5F5F7]">3. Connect &amp; browse.</span> Open the popup, confirm{" "}
          <code className="text-white/90">:8019</code>, click <span className="font-semibold text-[#F5F5F7]">Test Connection</span>.
        </div>
      </div>
    </section>
  );
}
