import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { View } from "../../App";

interface UseCaseCard {
  readonly id: number;
  readonly index: string;
  readonly navLabel: string;
  readonly pill: string;
  readonly counter: string;
  readonly bg: string;
  readonly title: string;
  readonly body: string;
}

const USE_CASE_CARDS: readonly UseCaseCard[] = [
  {
    id: 0,
    index: "01",
    navLabel: "Everyday viewers",
    pill: "EVERYDAY VIEWERS",
    counter: "01 / 04",
    bg: "#FF5C77",
    title: "Skip hype, jump to payoff",
    body: "Replace shouting thumbnails on your feed, see Honesty and AI Slop scores, and seek straight to the exact answer timestamp.",
  },
  {
    id: 1,
    index: "02",
    navLabel: "Students & research",
    pill: "STUDENTS & RESEARCH",
    counter: "02 / 04",
    bg: "#61c985",
    title: "Cited answers in seconds",
    body: "Ask multi-turn questions grounded in video captions with clickable M:SS citations, batch-score CSVs, and print clean evidence cards.",
  },
  {
    id: 2,
    index: "03",
    navLabel: "Analysts & auditors",
    pill: "ANALYSTS & AUDITORS",
    counter: "03 / 04",
    bg: "#e3b866",
    title: "Zero fake metrics",
    body: "Cross-check headline claims against spoken content with NLI. When captions are absent, BaitLens flags the video Unverified. It does not invent a score.",
  },
  {
    id: 3,
    index: "04",
    navLabel: "Engineers & MCA",
    pill: "ENGINEERS & MCA",
    counter: "04 / 04",
    bg: "#74b9ff",
    title: "Measured & reproducible",
    body: "Benchmarked on 37,870 rows with Classical ML + RoBERTa, FastAPI + SQLite WAL, Chrome MV3 extension, and Capacitor Android APK.",
  },
];

function CardArtwork({ id }: { readonly id: number }) {
  const common = {
    viewBox: "0 0 88 88",
    className: "hidden h-[clamp(130px,15vw,200px)] w-[clamp(130px,15vw,200px)] shrink-0 opacity-80 sm:block",
    fill: "none",
    stroke: "#141414",
    strokeWidth: 0.75,
    "aria-hidden": true,
  } as const;
  if (id === 0) {
    return (
      <svg {...common}>
        <path d="M8 44 Q44 12 80 44 Q44 76 8 44 Z" />
        <circle cx="44" cy="44" r="15" />
        <polygon points="40.5,36.5 53,44 40.5,51.5" />
        <line x1="44" y1="4" x2="44" y2="18" />
        <line x1="44" y1="70" x2="44" y2="84" />
        <line x1="26" y1="44" x2="14" y2="44" strokeDasharray="3 3" />
        <line x1="74" y1="44" x2="62" y2="44" strokeDasharray="3 3" />
        <circle cx="20" cy="22" r="2" fill="#141414" stroke="none" />
        <circle cx="68" cy="66" r="2" fill="#141414" stroke="none" />
        <path d="M14 66 H30" />
        <path d="M58 22 H74" />
      </svg>
    );
  }
  if (id === 1) {
    return (
      <svg {...common}>
        <rect x="12" y="12" width="46" height="62" rx="6" />
        <line x1="22" y1="27" x2="48" y2="27" />
        <line x1="22" y1="39" x2="48" y2="39" />
        <line x1="22" y1="51" x2="38" y2="51" />
        <line x1="22" y1="63" x2="44" y2="63" />
        <circle cx="70" cy="28" r="9" />
        <circle cx="70" cy="62" r="9" />
        <line x1="61" y1="28" x2="58" y2="28" />
        <line x1="70" y1="37" x2="70" y2="53" />
        <line x1="58" y1="45" x2="70" y2="45" strokeDasharray="3 3" />
        <circle cx="70" cy="28" r="2" fill="#141414" stroke="none" />
        <circle cx="70" cy="62" r="2" fill="#141414" stroke="none" />
      </svg>
    );
  }
  if (id === 2) {
    return (
      <svg {...common}>
        <path d="M22 24 H37 A7 7 0 1 1 51 24 H66 V39 A7 7 0 1 0 66 53 V68 H51 A7 7 0 1 1 37 68 H22 V53 A7 7 0 1 1 22 39 Z" />
        <circle cx="44" cy="46" r="5" />
        <path d="M22 39 H15" strokeDasharray="3 3" />
        <path d="M73 53 H66" strokeDasharray="3 3" />
        <circle cx="16" cy="20" r="2" fill="#141414" stroke="none" />
        <circle cx="72" cy="72" r="2" fill="#141414" stroke="none" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <polygon points="44,10 78,27 44,44 10,27" />
      <polyline points="10,44 44,61 78,44" />
      <polyline points="10,61 44,78 78,61" />
      <line x1="44" y1="44" x2="44" y2="78" strokeDasharray="3 3" />
      <circle cx="44" cy="27" r="3" />
      <circle cx="18" cy="70" r="2" fill="#141414" stroke="none" />
      <circle cx="70" cy="70" r="2" fill="#141414" stroke="none" />
    </svg>
  );
}

export default function UseCaseDeck({ go }: { readonly go: (v: View) => void }) {
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);

  const scrollToCard = useCallback((idx: number) => {
    setActiveIdx(idx);
    const el = cardRefs.current[idx];
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, []);

  // Scroll-driven covered dim/scale physics (direct style writes, no re-render).
  useEffect(() => {
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    let raf = 0;
    let scheduled = false;
    const update = () => {
      scheduled = false;
      const step = window.innerWidth < 960 ? 52 : 64;
      const rects = cardRefs.current.map((el) => el?.getBoundingClientRect() ?? null);
      rects.forEach((rect, i) => {
        const el = cardRefs.current[i];
        const next = rects[i + 1];
        if (!el || !rect || !next) return;
        const topI = 96 + i * step;
        const covered = Math.max(0, Math.min(1, (topI + rect.height - next.top) / Math.max(rect.height, 1)));
        el.style.setProperty("--covered", covered.toFixed(3));
      });
    };
    const onScroll = () => {
      if (!scheduled) {
        scheduled = true;
        raf = window.requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // Active card tracking for the progress rail.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = cardRefs.current.indexOf(entry.target as HTMLLIElement);
            if (idx >= 0) setActiveIdx(idx);
          }
        }
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: 0 },
    );
    cardRefs.current.forEach((el) => {
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, []);

  const setCardRef = (idx: number) => (el: HTMLLIElement | null) => {
    cardRefs.current[idx] = el;
  };

  return (
    <section
      className="mx-auto grid w-[min(100%,1280px)] grid-cols-1 items-start gap-10 px-[clamp(20px,4vw,48px)] py-[clamp(80px,10vw,136px)] min-[960px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[960px]:gap-[clamp(40px,6vw,96px)]"
      aria-labelledby="usecase-heading"
    >
      {/* Left sticky aside */}
      <div className="min-[960px]:sticky min-[960px]:top-24">
        <h2
          id="usecase-heading"
          className="m-0 font-medium leading-none text-white"
          style={{ fontSize: "clamp(38px, 5vw, 64px)", lineHeight: 1, letterSpacing: "-0.055em" }}
        >
          BaitLens
          <br />
          for every viewer.
        </h2>
        <p className="mt-6 text-lg font-semibold text-white">Four kinds of people. One shared enemy: the 14-minute yap.</p>
        <p className="mt-3 max-w-[440px] text-[16px] leading-[1.55] text-[#dcdcdc]">
          BaitLens reads the title, the thumbnail, and the transcript before you commit. You get
          the spoiler and the receipts. The scores do not flinch, and everything runs offline on your machine.
        </p>

        <div className="mt-7 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => go("analyze")}
            className="bl-btn bl-btn-primary h-11 px-6 text-sm"
          >
            Launch Analyzer <ArrowRight size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => go("benchmarks")}
            className="bl-btn bl-btn-secondary h-11 px-6 text-sm"
          >
            Explore Benchmarks <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>

        <ol className="relative mt-12 list-none border-l border-white/10 p-0" aria-label="Use case progress">
          {USE_CASE_CARDS.map((card) => {
            const active = activeIdx === card.id;
            return (
              <li key={card.id} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute -left-px top-2 h-[calc(100%-16px)] transition-opacity duration-200"
                  style={{
                    width: 2,
                    background: "#61c985",
                    opacity: active ? 1 : 0,
                  }}
                />
                <button
                  type="button"
                  data-testid={`usecase-progress-${card.index}`}
                  aria-current={active}
                  onClick={() => scrollToCard(card.id)}
                  className={`flex w-full items-baseline gap-3.5 py-2.5 pl-5 pr-2 text-left text-sm transition-colors duration-200 ${
                    active ? "font-medium text-white" : "text-[#979797] hover:text-white/85"
                  }`}
                >
                  <span className="bl-mono text-xs font-semibold">{card.index}</span>
                  <span>{card.navLabel}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Right sticky stack */}
      <ol className="m-0 grid list-none gap-6 p-0">
        {USE_CASE_CARDS.map((card, idx) => (
          <li
            key={card.id}
            ref={setCardRef(idx)}
            data-testid={`usecase-card-${card.index}`}
            aria-current={activeIdx === card.id}
            onClick={() => scrollToCard(card.id)}
            className="bl-sticky-card flex min-h-[380px] cursor-pointer flex-col overflow-hidden rounded-[28px] border border-[rgba(20,20,20,0.16)] text-[#141414] shadow-[0_-20px_40px_-28px_rgba(0,0,0,0.72)]"
            style={{
              backgroundColor: card.bg,
              top: `calc(96px + ${idx} * var(--bl-card-step, 64px))`,
              zIndex: 10 + idx,
              padding: "0 clamp(26px, 3vw, 40px) clamp(26px, 3vw, 36px)",
              display: "grid",
              gridTemplateRows: "var(--bl-card-step, 64px) 1fr auto",
            }}
          >
            <div className="flex items-center justify-between">
              <span className="bl-mono inline-flex min-h-[28px] items-center rounded-full border border-[rgba(20,20,20,0.16)] bg-[rgba(20,20,20,0.06)] px-[11px] text-[10px] font-semibold uppercase tracking-[0.06em]">
                {card.pill}
              </span>
              <span className="bl-mono text-xs font-semibold opacity-60" aria-hidden="true">
                {card.counter}
              </span>
            </div>
            <div className="flex items-end justify-between gap-4 pb-2">
              <div className="min-w-0">
                <h3 className="m-0 max-w-[12ch] text-[clamp(34px,4vw,56px)] font-semibold leading-[0.98] tracking-[-0.055em]">
                  {card.title}
                </h3>
                <p className="mt-4 max-w-[34ch] text-base leading-[1.5] text-[#141414]/75">{card.body}</p>
              </div>
              <CardArtwork id={card.id} />
            </div>
            <div aria-hidden="true" />
          </li>
        ))}
      </ol>
    </section>
  );
}
