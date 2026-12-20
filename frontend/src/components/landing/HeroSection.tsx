import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Chrome,
  Columns2,
  Cpu,
  Globe,
  History,
  ScanSearch,
  Smartphone,
  Terminal,
  Zap,
} from "lucide-react";
import type { View } from "../../App";
import BrandLogo from "../BrandLogo";
import { useOptionalAuth } from "../../context/AuthContext";
import LocalLauncherPanel from "../LocalLauncherPanel";
import BeforeAfterSlider from "./BeforeAfterSlider";
import ExtensionInstallModal from "./ExtensionInstallModal";

export default function HeroSection({
  go,
  requireAuth,
}: {
  readonly go: (v: View) => void;
  readonly requireAuth?: (action?: () => void) => void;
}) {
  const splitRef = useRef<HTMLDivElement>(null);
  const [splitOpen, setSplitOpen] = useState<boolean>(false);
  const [installOpen, setInstallOpen] = useState<boolean>(false);
  const [launcherOpen, setLauncherOpen] = useState<boolean>(false);

  const authCtx = useOptionalAuth();

  // A8 SOP: sign-in success only OPENS the install modal in its Ready state.
  // The folder picker runs exclusively from the modal's own button click
  // (a fresh user gesture) — never from this effect or an auth callback.
  const openInstallReady = () => {
    try {
      window.sessionStorage.removeItem("baitlens_pending_install");
    } catch {
      // storage unavailable
    }
    setInstallOpen(true);
  };

  const handleChromeExtension = () => {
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

  // Resume a pending install/launcher after sign-in by opening the Ready
  // panels only — no picker, no clipboard (A7/A8).
  useEffect(() => {
    if (!authCtx?.user) return;
    try {
      if (window.sessionStorage.getItem("baitlens_pending_install")) {
        openInstallReady();
      }
      if (window.sessionStorage.getItem("baitlens_pending_launcher")) {
        window.sessionStorage.removeItem("baitlens_pending_launcher");
        setLauncherOpen(true);
      }
    } catch {
      // storage unavailable
    }
    // Resume should fire once per sign-in.
  }, [authCtx?.user]);

  useEffect(() => {
    if (!splitOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSplitOpen(false);
    };
    const onDoc = (e: MouseEvent) => {
      if (splitRef.current && !splitRef.current.contains(e.target as Node)) setSplitOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDoc);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDoc);
    };
  }, [splitOpen]);

  // A7 SOP: never write to the clipboard from an auth resume. Signed-out
  // users sign in first, then the Local Launcher panel opens and copying
  // happens on an explicit click inside it.
  const handleCopyScript = () => {
    setSplitOpen(false);
    if (authCtx?.user) {
      setLauncherOpen(true);
      return;
    }
    if (requireAuth) {
      try {
        window.sessionStorage.setItem("baitlens_pending_launcher", "1");
      } catch {
        // storage unavailable: in-memory queue covers email flows.
      }
      authCtx?.openModal("Sign in to get the local launcher command");
      requireAuth(() => setLauncherOpen(true));
    } else {
      setLauncherOpen(true);
    }
  };

  const splitItems: readonly {
    readonly label: string;
    readonly icon: typeof ScanSearch;
    readonly onSelect: () => void;
  }[] = [
    { label: "Analyze YouTube", icon: ScanSearch, onSelect: () => go("analyze") },
    { label: "Compare 2 Videos", icon: Columns2, onSelect: () => go("analyze") },
    { label: "Batch CSV", icon: History, onSelect: () => go("history") },
  ];

  return (
    <section className="bl-hero" aria-labelledby="hero-heading">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 h-full w-full items-center px-5 py-24 [background:radial-gradient(125%_125%_at_50%_10%,#000_40%,#d91644_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-32 bg-gradient-to-b from-transparent to-black"
      />
      <div className="bl-hero-grid" aria-hidden="true" />

      <div className="relative z-[2] mx-auto flex w-[min(100%,1280px)] flex-col items-center px-[clamp(20px,4vw,48px)] text-center">
        <p className="bl-availability bl-hero-line" style={{ "--bl-hero-line": 0 } as React.CSSProperties}>
          <span className="inline-flex min-h-[24px] items-center rounded-full bg-[#f0f0f0] px-2.5 text-[9px] font-semibold tracking-[0.08em] text-[#141414] bl-mono">
            NEW
          </span>
          <span className="text-white/60">Available on</span>
          <span className="inline-flex items-center gap-1.5 text-white/90">
            <Globe size={12} aria-hidden="true" /> Web
          </span>
          <span className="text-white/30">·</span>
          <span className="inline-flex items-center gap-1.5 text-white/90">
            <Chrome size={12} aria-hidden="true" /> Chrome
          </span>
          <span className="text-white/30">·</span>
          <span className="inline-flex items-center gap-1.5 text-white/90">
            <Smartphone size={12} aria-hidden="true" /> Android
          </span>
          <span className="text-white/30">·</span>
          <span className="inline-flex items-center gap-1.5 text-white/90">
            <Cpu size={12} aria-hidden="true" /> Local ML
          </span>
        </p>

        <h1
          id="hero-heading"
          className="bl-hero-line m-0 flex flex-wrap items-center justify-center font-medium text-white"
          style={
            {
              "--bl-hero-line": 1,
              fontSize: "clamp(3rem, 8vw, 6.5rem)",
              lineHeight: 0.96,
              letterSpacing: "-0.065em",
              gap: "0.08em 0.22em",
            } as React.CSSProperties
          }
        >
          <span>Meet</span>
          <span
            className="inline-flex shadow-[0_12px_36px_rgba(255,42,84,0.35)]"
            style={{
              width: "0.82em",
              height: "0.82em",
              transform: "translateY(0.04em)",
            }}
            aria-hidden="true"
          >
            <BrandLogo className="h-full w-full" />
          </span>
          <span>BaitLens</span>
        </h1>

        <p
          className="bl-hero-line mx-auto mt-[30px] max-w-[720px] text-[#dcdcdc]"
          style={
            {
              "--bl-hero-line": 2,
              fontSize: "clamp(17px, 2vw, 20px)",
              lineHeight: 1.55,
              textWrap: "pretty",
            } as React.CSSProperties
          }
        >
          Your feed is lowkey lying to you. BaitLens checks the title, the thumbnail, and what
          actually gets said, with{" "}
          <span className="font-medium text-white">RoBERTa</span>,{" "}
          <span className="font-medium text-white">SBERT</span>,{" "}
          <span className="font-medium text-white">OCR</span>,{" "}
          <span className="font-medium text-white">NLI</span>, and{" "}
          <span className="font-medium text-white">Whisper</span> running on your machine. Then
          it shows you the honest version, so you do not waste 14 minutes. No cap.
        </p>

        <div
          className="bl-hero-line mt-8 flex flex-wrap items-center justify-center gap-3"
          style={{ "--bl-hero-line": 3 } as React.CSSProperties}
        >
          <div ref={splitRef} className="bl-split-btn">
            <button type="button" className="bl-split-btn-main" onClick={() => go("analyze")}>
              Launch Analyzer <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="bl-split-btn-trigger"
              aria-haspopup="menu"
              aria-expanded={splitOpen}
              aria-label="More analyzer options"
              onClick={() => setSplitOpen((o) => !o)}
            >
              <ChevronDown
                size={16}
                aria-hidden="true"
                style={{
                  transform: splitOpen ? "rotate(180deg)" : "none",
                  transition: "transform .42s cubic-bezier(.32,.72,0,1)",
                }}
              />
            </button>
            <div className="bl-split-menu" data-open={splitOpen} role="menu" aria-label="Analyzer options">
              {splitItems.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    className="bl-split-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setSplitOpen(false);
                      item.onSelect();
                    }}
                  >
                    <ItemIcon size={16} aria-hidden="true" className="text-white/55" />
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                className="bl-split-menu-item"
                role="menuitem"
                onClick={handleCopyScript}
              >
                <Terminal size={16} aria-hidden="true" className="text-white/55" />
                Copy ./setup_and_run.sh
              </button>
            </div>
          </div>

          <button type="button" onClick={handleChromeExtension} className="bl-btn bl-btn-glass bl-btn-lg">
            Chrome Extension
          </button>
        </div>
      </div>

      <div
        id="feed-preview"
        className="bl-preview-frame relative z-[2] mx-auto mt-[clamp(56px,7vw,92px)] w-[min(100%,1280px)] scroll-mt-24 px-[clamp(20px,4vw,48px)]"
      >
        <BeforeAfterSlider />
      </div>
      <ExtensionInstallModal open={installOpen} onClose={() => setInstallOpen(false)} />
      <LocalLauncherPanel open={launcherOpen} onClose={() => setLauncherOpen(false)} />
    </section>
  );
}
