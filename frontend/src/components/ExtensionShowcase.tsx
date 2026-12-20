import { useState } from "react";
import { Zap, ShieldCheck, MessageSquareText, Tv, Lock, Terminal } from "lucide-react";

const UNDER_THE_HOOD = [
  {
    icon: Tv,
    title: "Feed Anti-Clickbait",
    desc: "Batches visible cards to /api/scan/feed with optional community lookup. Keeps originals visible until clean frames decode and restores in one click.",
  },
  {
    icon: ShieldCheck,
    title: "In-Tab Caption Bridge",
    desc: "Reads signed timedtext URLs, duration, and description directly inside the active YouTube tab so scans avoid server IP blocks.",
  },
  {
    icon: MessageSquareText,
    title: "Fullscreen-Safe Player Mount",
    desc: "Attaches inside #movie_player instead of document.body so the sticker survives fullscreen and autohide. Capture-phase key isolation protects shortcuts.",
  },
  {
    icon: Lock,
    title: "Local-First Keys & Optional AI",
    desc: "Core scoring runs offline with no API key. Optional Google AI Studio or OpenCode Go keys stay in chrome.storage.local and are never saved on the server.",
  },
];

export default function ExtensionShowcase() {
  const [feedMode, setFeedMode] = useState<"cleaned" | "original">("cleaned");
  const [drawerTab, setDrawerTab] = useState<"verdict" | "ask">("verdict");
  const [jumpedTo, setJumpedTo] = useState<string | null>(null);

  return (
    <section id="extension" className="scroll-mt-20 space-y-6" aria-labelledby="extension-heading">
      <div className="max-w-2xl">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/55">Chrome MV3 Extension</p>
        <h2 id="extension-heading" className="mt-1.5 text-2xl font-bold tracking-tight text-[#F5F5F7] sm:text-3xl">
          Works right inside YouTube.
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-white/65">
          The extension tones down noisy feed cards and puts a verdict and Q&amp;A drawer inside the player, including fullscreen mode.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Card A: Feed Cleaner Preview */}
        <article className="glass flex flex-col justify-between p-5">
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#F5F5F7]">Feed Cleaner Preview</h3>
                <p className="text-xs text-white/55">Interactive card comparison</p>
              </div>
              <div className="inline-flex rounded-full border border-white/10 bg-white/[0.04] p-0.5" role="group" aria-label="Feed card state">
                <button
                  type="button"
                  onClick={() => setFeedMode("original")}
                  aria-pressed={feedMode === "original"}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                    feedMode === "original" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  Original
                </button>
                <button
                  type="button"
                  onClick={() => setFeedMode("cleaned")}
                  aria-pressed={feedMode === "cleaned"}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                    feedMode === "cleaned" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  Cleaned
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0B0B10]">
              {/* Stylized 16:9 thumbnail mockup (no external image hotlinks) */}
              <div className="relative aspect-video w-full overflow-hidden">
                {feedMode === "original" ? (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3F1111] via-[#1C0A0C] to-[#0E0E14] p-4">
                    <div className="text-center">
                      <span className="inline-block rounded-lg border border-[#EF4444]/60 bg-[#EF4444]/25 px-3 py-1 text-lg font-extrabold tracking-wide text-[#FCA5A5] sm:text-xl">
                        IT&apos;S OVER?!
                      </span>
                      <p className="mt-2 text-xs font-bold uppercase tracking-[0.18em] text-white/80">
                        SHOCKING RESULT
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#14151C] via-[#101014] to-[#09090D] p-4">
                    <svg viewBox="0 0 240 100" className="h-20 w-48 opacity-80" aria-hidden="true">
                      <rect x="16" y="18" width="208" height="64" rx="10" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
                      <line x1="34" y1="64" x2="206" y2="64" stroke="rgba(255,255,255,0.15)" strokeWidth="1.5" />
                      <polyline points="38,60 76,54 114,44 152,39 196,28" fill="none" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="196" cy="28" r="4" fill="#34D399" />
                    </svg>
                  </div>
                )}

                {feedMode === "cleaned" && (
                  <button
                    type="button"
                    onClick={() => setFeedMode("original")}
                    title="Click to show original"
                    aria-label="Toggle original title and thumbnail"
                    className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full border border-[#EF4444]/80 bg-[#07070A]/85"
                  >
                    <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                  </button>
                )}

                <span className="num absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-[#F5F5F7]">
                  12:41
                </span>
              </div>

              <div className="p-3.5">
                <p className="text-[14px] font-semibold leading-snug text-[#F5F5F7]">
                  {feedMode === "original"
                    ? "I TRIED THIS FOR 30 DAYS AND IT RUINED EVERYTHING!!!"
                    : "I Tried This for 30 Days and It Ruined Everything"}
                </p>
                <p className="mt-1 text-[11px] text-white/55">
                  Demo Channel · 184K views ·{" "}
                  {feedMode === "cleaned" ? (
                    <span className="text-[#FCA5A5]">Clickbait dot · click to show original</span>
                  ) : (
                    <span>Unmodified YouTube card</span>
                  )}
                </p>
              </div>
            </div>
          </div>

          <p className="mt-3 text-[11.5px] leading-relaxed text-white/55">
            Portrait Shorts are left untouched. Original thumbnails stay visible until replacement frames finish decoding.
          </p>
        </article>

        {/* Card B: Fullscreen Player Sticker & Drawer Preview */}
        <article className="glass flex flex-col justify-between p-5">
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#F5F5F7]">Player Sticker &amp; Drawer Preview</h3>
                <p className="text-xs text-white/55">Mounted directly inside #movie_player</p>
              </div>
              <div className="inline-flex rounded-full border border-white/10 bg-white/[0.04] p-0.5" role="tablist" aria-label="Drawer tab preview">
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "verdict"}
                  onClick={() => setDrawerTab("verdict")}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                    drawerTab === "verdict" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  Verdict
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "ask"}
                  onClick={() => setDrawerTab("ask")}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                    drawerTab === "ask" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  Ask Video
                </button>
              </div>
            </div>

            <div className="relative flex min-h-[250px] w-full flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#111118] via-[#09090D] to-[#07070A] p-3 sm:aspect-video">
              {/* Mock drawer inside the 16:9 player */}
              <div className="flex h-full w-full flex-col justify-between">
                <div className="ml-auto flex max-h-[82%] w-full flex-col rounded-xl border border-white/15 bg-[#09090D]/95 p-3 shadow-2xl sm:w-[76%]">
                  <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                    <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#F5F5F7]">
                      <Zap size={12} fill="currentColor" /> BaitLens
                    </span>
                    <span className="text-[10px] text-white/55">
                      {drawerTab === "verdict" ? "Verdict" : "Ask Video"}
                    </span>
                  </div>

                  {drawerTab === "verdict" ? (
                    <div className="space-y-1.5 overflow-y-auto text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="num text-base font-bold text-[#F5F5F7]">78%</span>
                        <span className="chip border-[#EF4444]/40 bg-[#EF4444]/15 py-0.5 text-[10px] text-[#FCA5A5]">
                          Clickbait
                        </span>
                        <span className="chip py-0.5 text-[10px]">Honesty 2/10</span>
                        <span className="chip py-0.5 text-[10px]">AI Slop 6/10</span>
                      </div>
                      <p className="leading-snug text-white/75">
                        <span className="font-semibold text-white/55">Promise vs. Delivery:</span> Title hints at a permanent ban, while the transcript covers a temporary settings change.
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10px] text-white/65">
                          Unverified if captions absent
                        </span>
                        <span className="rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10px] text-white/80">
                          Transcribe Audio (Whisper)
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 overflow-y-auto text-[11px]">
                      <div className="ml-auto max-w-[85%] rounded-lg bg-white/10 px-2.5 py-1 text-white/90">
                        What actually happened to the account?
                      </div>
                      <div className="max-w-[92%] space-y-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-white/80">
                        <p className="leading-snug">
                          The speaker said the account was rate-limited for 24 hours, then restored after verification.
                        </p>
                        <button
                          type="button"
                          onClick={() => setJumpedTo("2:39")}
                          className="inline-flex items-center rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 text-[10px] font-bold text-[#6EE7B7]"
                        >
                          2:39 ↗
                        </button>
                      </div>
                      {jumpedTo && (
                        <p className="text-[10px] text-[#6EE7B7]">Preview jumped to {jumpedTo}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Progress bar + floating round sticker */}
                <div className="flex items-center gap-2 pt-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
                    <div className={`h-full rounded-full bg-[#EF4444] transition-all ${jumpedTo ? "w-2/5" : "w-1/4"}`} />
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerTab((t) => (t === "verdict" ? "ask" : "verdict"))}
                    aria-label="Toggle preview drawer tab"
                    className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#EF4444]/85 bg-[#09090D] text-[#F5F5F7] shadow-lg"
                  >
                    <Zap size={15} fill="currentColor" />
                    <span className="num absolute -right-1 -top-1 rounded-full bg-[#EF4444] px-1 text-[8px] font-bold text-white">
                      78%
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-3 text-[11.5px] leading-relaxed text-white/55">
            Key isolation blocks Space, K, F, M, and Esc while you type or click inside the drawer so playback never jumps.
          </p>
        </article>
      </div>

      {/* 4 concise under-the-hood cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {UNDER_THE_HOOD.map(({ icon: Icon, title, desc }) => (
          <div key={title} className="surface-subtle p-4">
            <Icon size={17} className="text-[#E4E4E7]" aria-hidden="true" />
            <h3 className="mt-2.5 text-sm font-bold text-[#F5F5F7]">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-white/60">{desc}</p>
          </div>
        ))}
      </div>

      {/* 3-step local install bar */}
      <div className="surface-subtle flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-[#F5F5F7]">
          <Terminal size={15} className="text-white/70" aria-hidden="true" />
          <span>Local install</span>
        </div>
        <ol className="flex flex-1 flex-col gap-2 text-xs text-white/70 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
          <li>
            <span className="num mr-1.5 font-bold text-[#F5F5F7]">1.</span>
            Clone repo and run <code className="text-white/90">Start BaitLens.command</code>
          </li>
          <li>
            <span className="num mr-1.5 font-bold text-[#F5F5F7]">2.</span>
            Open <code className="text-white/90">chrome://extensions</code>, enable Developer mode, load{" "}
            <code className="text-white/90">extension/</code>
          </li>
          <li>
            <span className="num mr-1.5 font-bold text-[#F5F5F7]">3.</span>
            Check Backend URL (<code className="text-white/90">:8019</code>) and click Test Connection
          </li>
        </ol>
      </div>
    </section>
  );
}
