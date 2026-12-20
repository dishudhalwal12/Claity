import { useEffect, useState } from "react";
import { useOptionalAuth } from "../../context/AuthContext";
import { ArrowRight, Copy } from "lucide-react";
import BrandLogo from "../BrandLogo";
import LocalLauncherPanel from "../LocalLauncherPanel";
import ExtensionInstallModal from "./ExtensionInstallModal";
import type { View } from "../../App";
import type { BenchmarkData } from "./PipelineBento";

type TileIconKind = "globe" | "browser" | "phone" | "terminal" | "chart" | "doc";

function TileIcon({ kind, cut }: { readonly kind: TileIconKind; readonly cut: string }) {
  const dark = "#141414";
  return (
    <svg
      viewBox="0 0 64 64"
      preserveAspectRatio="xMidYMid meet"
      className="h-[clamp(76px,7vw,96px)] w-[clamp(76px,7vw,96px)]"
      aria-hidden="true"
    >
      {kind === "globe" && (
        <>
          <circle cx="32" cy="32" r="26" fill={dark} />
          <ellipse cx="32" cy="32" rx="11" ry="26" fill="none" stroke={cut} strokeWidth="3" />
          <ellipse cx="32" cy="32" rx="26" ry="11" fill="none" stroke={cut} strokeWidth="3" />
          <line x1="6" y1="32" x2="58" y2="32" stroke={cut} strokeWidth="3" />
        </>
      )}
      {kind === "browser" && (
        <>
          <circle cx="32" cy="32" r="26" fill={dark} />
          <path d="M32 32 L32 8" stroke={cut} strokeWidth="5" strokeLinecap="round" />
          <path d="M32 32 L53 44" stroke={cut} strokeWidth="5" strokeLinecap="round" />
          <path d="M32 32 L11 44" stroke={cut} strokeWidth="5" strokeLinecap="round" />
          <circle cx="32" cy="32" r="11" fill={cut} />
          <circle cx="32" cy="32" r="5" fill={dark} />
        </>
      )}
      {kind === "phone" && (
        <>
          <path d="M21 10 L14 2" stroke={dark} strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M43 10 L50 2" stroke={dark} strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M13 28 C13 15 21 7 32 7 C43 7 51 15 51 28 L51 37 L13 37 Z" fill={dark} />
          <circle cx="24" cy="20" r="3" fill={cut} />
          <circle cx="40" cy="20" r="3" fill={cut} />
          <rect x="25" y="28.5" width="14" height="3.4" rx="1.7" fill={cut} />
          <rect x="18" y="40" width="28" height="7" rx="3" fill={dark} />
        </>
      )}
      {kind === "terminal" && (
        <>
          <rect x="6" y="11" width="52" height="42" rx="7" fill={dark} />
          <polyline points="17,25 28,32.5 17,40" fill="none" stroke={cut} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="33" y1="41" x2="47" y2="41" stroke={cut} strokeWidth="4.5" strokeLinecap="round" />
        </>
      )}
      {kind === "chart" && (
        <>
          <rect x="8" y="30" width="11" height="22" rx="2.5" fill={dark} />
          <rect x="23" y="20" width="11" height="32" rx="2.5" fill={dark} />
          <rect x="38" y="10" width="11" height="42" rx="2.5" fill={dark} />
          <rect x="6" y="52" width="52" height="5" rx="2.5" fill={dark} />
        </>
      )}
      {kind === "doc" && (
        <>
          <rect x="16" y="6" width="32" height="52" rx="5" fill={dark} />
          <polygon points="36,6 48,18 36,18" fill={cut} />
          <rect x="23" y="38" width="4.5" height="8" rx="1" fill={cut} />
          <rect x="29.5" y="32" width="4.5" height="14" rx="1" fill={cut} />
          <rect x="36" y="26" width="4.5" height="20" rx="1" fill={cut} />
        </>
      )}
    </svg>
  );
}

function TileBadge({ label }: { readonly label: string }) {
  return (
    <span className="bl-mono inline-flex min-h-[28px] items-center rounded-full border border-[rgba(20,20,20,0.16)] bg-[rgba(20,20,20,0.06)] px-[11px] text-[10px] font-semibold uppercase tracking-[0.06em] text-[#141414]">
      {label}
    </span>
  );
}

const TILE_CLASS =
  "group flex min-h-[320px] flex-col rounded-[20px] border border-[rgba(20,20,20,0.16)] p-[clamp(26px,2.6vw,34px)] text-[#141414] transition-transform duration-200 hover:-translate-y-0.5 lg:min-h-[430px]";

const TITLE_CLASS = "text-[clamp(29px,3vw,38px)] font-semibold leading-none tracking-[-0.045em]";
const DESC_CLASS = "mt-3.5 text-[15px] leading-[1.5] text-[#141414]/80";
const LINK_CLASS =
  "inline-flex items-center gap-1 text-sm font-semibold text-[#141414] hover:underline underline-offset-4";

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function PlatformGrid({
  go,
  ev,
  isLive,
  requireAuth,
}: {
  readonly go: (v: View) => void;
  readonly ev: BenchmarkData;
  readonly isLive: boolean;
  readonly requireAuth?: (action?: () => void) => void;
}) {
  const [androidOpen, setAndroidOpen] = useState<boolean>(false);

  const robertaF1 = ev.transformer_test_split?.f1 ? ev.transformer_test_split.f1.toFixed(4) : "0.9855";
  const advScore = ev.adversarial_benchmark_20?.roberta_transformer?.accuracy_20 ?? 20;

  const authCtx = useOptionalAuth();
  const [launcherOpen, setLauncherOpen] = useState<boolean>(false);
  const [installOpen, setInstallOpen] = useState<boolean>(false);

  const openLauncherReady = () => {
    try {
      window.sessionStorage.removeItem("baitlens_pending_copy");
    } catch {
      // storage unavailable
    }
    setLauncherOpen(true);
  };

  const openInstallReady = () => {
    try {
      window.sessionStorage.removeItem("baitlens_pending_install");
    } catch {
      // storage unavailable
    }
    setInstallOpen(true);
  };

  // A7 SOP: sign-in success opens the Local Launcher panel; the clipboard is
  // written only from the panel's own Copy button click. Never auto-copy.
  const gatedCopy = () => {
    if (authCtx?.user) {
      setLauncherOpen(true);
      return;
    }
    if (requireAuth) {
      try {
        window.sessionStorage.setItem("baitlens_pending_copy", "1");
      } catch {
        // storage unavailable: in-memory queue covers email flows.
      }
      authCtx?.openModal("Sign in to get the local launcher command");
      requireAuth(openLauncherReady);
    } else {
      setLauncherOpen(true);
    }
  };

  // A12 SOP: Install Extension goes through the exact same sign-in wall as
  // the Hero Chrome Extension button, then opens the Ready install modal.
  // The folder picker only ever runs from that modal's button click (A8).
  const gatedInstall = () => {
    if (authCtx?.user) {
      setInstallOpen(true);
      return;
    }
    if (requireAuth) {
      try {
        window.sessionStorage.setItem("baitlens_pending_install", "1");
      } catch {
        // storage unavailable: in-memory queue covers email flows.
      }
      authCtx?.openModal("Sign in to download the BaitLens Chrome Extension");
      requireAuth(openInstallReady);
    } else {
      setInstallOpen(true);
    }
  };

  // Resume pending actions after sign-in by opening Ready panels only.
  useEffect(() => {
    if (!authCtx?.user) return;
    try {
      if (window.sessionStorage.getItem("baitlens_pending_copy")) {
        openLauncherReady();
      }
      if (window.sessionStorage.getItem("baitlens_pending_install")) {
        openInstallReady();
      }
    } catch {
      // storage unavailable
    }
    // Resume should fire once per sign-in.
  }, [authCtx?.user]);

  return (
    <section className="mx-auto w-[min(100%,1280px)] px-[clamp(20px,4vw,48px)] py-[clamp(72px,9vw,120px)]" aria-labelledby="platform-heading">
      <div className="text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">EVERYWHERE YOU WATCH</p>
        <h2
          id="platform-heading"
          className="mt-2 font-medium leading-none text-white"
          style={{ fontSize: "clamp(38px, 5vw, 64px)", letterSpacing: "-0.055em" }}
        >
          Use BaitLens on web, browser, or phone.
        </h2>
      </div>

      <div className="mt-[clamp(48px,6vw,72px)] grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-[18px]">
        {/* 1: Web Analyzer */}
        <article className={`${TILE_CLASS} bg-[#FF6B84]`}>
          <div className="flex items-start justify-between">
            <TileIcon kind="globe" cut="#FF6B84" />
            <TileBadge label="READY" />
          </div>
          <div className="mt-auto pt-10">
            <h3 className={TITLE_CLASS}>Web Analyzer</h3>
            <p className={DESC_CLASS}>Titles, thumbnails, and transcripts scored together. Bring receipts.</p>
            <div className="mt-7 flex flex-wrap gap-x-7 gap-y-2.5">
              <button type="button" onClick={() => go("analyze")} className={LINK_CLASS}>
                Open Analyzer <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
              <button type="button" onClick={() => go("history")} className={LINK_CLASS}>
                History &amp; Batch <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
            </div>
          </div>
        </article>

        {/* 2: Chrome */}
        <article className={`${TILE_CLASS} bg-[#61c985]`}>
          <div className="flex items-start justify-between">
            <TileIcon kind="browser" cut="#61c985" />
            <TileBadge label="MV3" />
          </div>
          <div className="mt-auto pt-10">
            <h3 className={TITLE_CLASS}>Chrome</h3>
            <p className={DESC_CLASS}>Feed cleaner, caption bridge &amp; fullscreen Q&amp;A sticker.</p>
            <div className="mt-7 flex flex-wrap gap-x-7 gap-y-2.5">
              <button type="button" onClick={gatedInstall} className={LINK_CLASS}>
                Install Extension <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
              <button type="button" onClick={() => scrollToId("feed-preview")} className={LINK_CLASS}>
                Live Preview <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
            </div>
          </div>
        </article>

        {/* 3: macOS / Linux one-click */}
        <article className={`${TILE_CLASS} bg-[#e3b866]`}>
          <div className="flex items-start justify-between">
            <TileIcon kind="terminal" cut="#e3b866" />
            <TileBadge label="ONE-CLICK" />
          </div>
          <div className="mt-auto pt-10">
            <h3 className={TITLE_CLASS}>macOS / Linux</h3>
            <p className={DESC_CLASS}>Installs deps, pre-warms RoBERTa/SBERT/OCR/NLI/Whisper &amp; launches.</p>
            <div className="mt-7">
              <button
                type="button"
                onClick={gatedCopy}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-3.5 py-2 text-xs font-bold text-[#f5f5f7] hover:bg-black/85"
              >
                <Copy size={13} aria-hidden="true" />
                Copy ./setup_and_run.sh
              </button>
            </div>
          </div>
        </article>

        {/* 4: Benchmarks */}
        <article className={`${TILE_CLASS} bg-[#74b9ff]`}>
          <div className="flex items-start justify-between">
            <TileIcon kind="doc" cut="#74b9ff" />
            <TileBadge label="VERIFIED" />
          </div>
          <div className="mt-auto pt-10">
            <h3 className={TITLE_CLASS}>Benchmarks</h3>
            <p className={`${DESC_CLASS} num`}>
              {ev.dataset.n.toLocaleString()} rows · RoBERTa F1 {robertaF1} · {advScore}/20 Adversarial-20 &amp; export pack.
            </p>
            <div className="mt-7 flex flex-wrap gap-x-7 gap-y-2.5">
              <button type="button" onClick={() => go("benchmarks")} className={LINK_CLASS}>
                View Benchmarks <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
              <button type="button" onClick={() => go("report")} className={LINK_CLASS}>
                Export Report <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
            </div>
          </div>
        </article>

        {/* 5: Android */}
        <article className={`${TILE_CLASS} bg-[#ee9a7d]`}>
          <div className="flex items-start justify-between">
            <TileIcon kind="phone" cut="#ee9a7d" />
            <TileBadge label="AVAILABLE" />
          </div>
          <div className="mt-auto pt-10">
            <h3 className={TITLE_CLASS}>Android</h3>
            <p className={DESC_CLASS}>Capacitor shell with cold &amp; warm Share-from-YouTube intents.</p>
            <div className="mt-7">
              <button
                type="button"
                aria-expanded={androidOpen}
                onClick={() => setAndroidOpen((o) => !o)}
                className={LINK_CLASS}
              >
                How Share Intent Works <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
            </div>
            {androidOpen && (
              <p className="mt-3 rounded-xl bg-black/10 px-3.5 py-2.5 text-[13px] font-medium leading-snug text-[#141414]/85">
                Share video → BaitLens → live verdict. Opens ShareResult automatically on cold or warm launch.
              </p>
            )}
          </div>
        </article>

        {/* 6: Channels */}
        <article className={`${TILE_CLASS} bg-[#8fd4a4]`}>
          <div className="flex items-start justify-between">
            <TileIcon kind="chart" cut="#8fd4a4" />
            <TileBadge label="LIVE DATA" />
          </div>
          <div className="mt-auto pt-10">
            <h3 className={TITLE_CLASS}>Channels</h3>
            <p className={DESC_CLASS}>Aggregated A-F credibility grades, watchlist &amp; recurring tactics.</p>
            <div className="mt-7">
              <button type="button" onClick={() => go("channels")} className={LINK_CLASS}>
                Open Channel Tracker <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">↗</span>
              </button>
            </div>
          </div>
        </article>
      </div>

      {/* Editorial footer */}
      <footer className="mt-20 border-t border-[rgba(255,255,255,0.08)]">
        <div className="grid gap-[clamp(48px,7vw,112px)] py-[clamp(53px,5.6vw,78px)] min-[960px]:grid-cols-[minmax(0,0.8fr)_minmax(380px,1.2fr)]">
          <div>
            <div className="flex items-center gap-2.5">
              <BrandLogo className="h-7 w-7 shrink-0" />
              <span className="text-[16px] font-semibold tracking-[-0.02em] text-white">BaitLens</span>
            </div>
            <p className="mt-4 max-w-[420px] text-sm leading-relaxed text-white/55">
              Local-first clickbait detection and media integrity. Titles, thumbnails, and
              transcripts are checked together on your machine.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => go("analyze")} className="bl-btn bl-btn-primary bl-btn-sm">
                Launch Analyzer <ArrowRight size={14} aria-hidden="true" />
              </button>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[10.5px] font-semibold text-white/60">
                <span className={`h-1.5 w-1.5 rounded-full ${isLive ? "bg-[#34d399]" : "bg-[#979797]"}`} aria-hidden="true" />
                {isLive ? "Live API metrics" : "Bundled snapshot"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            <nav aria-label="Product">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">Product</h3>
              <ul className="mt-4 space-y-2.5 text-sm font-medium text-white/70">
                <li><button type="button" className="hover:text-white" onClick={() => go("analyze")}>Web Analyzer</button></li>
                <li><button type="button" className="hover:text-white" onClick={() => go("channels")}>Channels</button></li>
                <li><button type="button" className="hover:text-white" onClick={() => go("benchmarks")}>Benchmarks</button></li>
              </ul>
            </nav>
            <nav aria-label="Extension">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">Extension</h3>
              <ul className="mt-4 space-y-2.5 text-sm font-medium text-white/70">
                <li><button type="button" className="hover:text-white" onClick={() => scrollToId("feed-preview")}>Feed Preview</button></li>
                <li><button type="button" className="hover:text-white" onClick={() => scrollToId("extension")}>Extension</button></li>
                <li><button type="button" className="hover:text-white" onClick={gatedCopy}>Install Guide</button></li>
              </ul>
            </nav>
            <nav aria-label="Research">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">Research</h3>
              <ul className="mt-4 space-y-2.5 text-sm font-medium text-white/70">
                <li><button type="button" className="hover:text-white" onClick={() => go("benchmarks")}>Benchmarks</button></li>
                <li><button type="button" className="hover:text-white" onClick={() => go("report")}>Report Pack</button></li>
                <li><button type="button" className="hover:text-white" onClick={() => go("channels")}>Channel Tracker</button></li>
              </ul>
            </nav>
          </div>
        </div>
        <div className="border-t border-[rgba(255,255,255,0.08)] py-5 text-[11px] leading-relaxed text-white/40">
          Built on open foundations: RoBERTa, all-MiniLM-L6-v2, SQuAD2, DeBERTa-v3 NLI, RapidOCR,
          Faster-Whisper, christinacdl/clickbait_detection_dataset.
        </div>
      </footer>
      <LocalLauncherPanel open={launcherOpen} onClose={() => setLauncherOpen(false)} />
      <ExtensionInstallModal open={installOpen} onClose={() => setInstallOpen(false)} />
    </section>
  );
}
