import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { FEED_SHOWCASE_CARDS, verdictDotColor, type FeedShowcaseCard } from "./feedShowcaseData";

function FeedCard({
  card,
  mode,
  className,
}: {
  readonly card: FeedShowcaseCard;
  readonly mode: "before" | "after";
  readonly className: string;
}) {
  const dot = verdictDotColor(card.verdict);
  return (
    <div className={className}>
      <div className="relative aspect-video w-full overflow-hidden rounded-[10px] bg-[#141418]">
        <img
          src={mode === "before" ? card.beforeImage : card.afterImage}
          alt=""
          draggable={false}
          className="block h-full w-full object-cover"
        />
        {mode === "after" && (
          <span
            className="absolute left-1.5 top-1.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-white/20 bg-[rgba(10,10,14,0.88)]"
            title={`${card.verdict} (${card.risk}%)`}
            aria-hidden="true"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: dot }} />
          </span>
        )}
        <span className="num absolute bottom-1.5 right-1.5 rounded bg-[rgba(0,0,0,0.82)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-white">
          {card.duration}
        </span>
      </div>
      <p className="mt-2 line-clamp-2 h-[35px] overflow-hidden text-[13px] font-medium leading-[1.32] text-[#f1f1f1]">
        {mode === "before" ? card.beforeTitle : card.afterTitle}
      </p>
      <p className="mt-1 truncate text-[11.5px] leading-tight text-[#979797]">
        {card.channel} · {card.meta}
      </p>
    </div>
  );
}

export default function BeforeAfterSlider() {
  const [split, setSplit] = useState<number>(52);
  const [dragging, setDragging] = useState<boolean>(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const interactedRef = useRef<boolean>(false);

  const cancelSweep = useCallback(() => {
    interactedRef.current = true;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(Math.max(0, Math.min(100, pct)));
  }, []);

  // One-shot intro sweep: 52 -> 26 -> 50 over 1.6s unless reduced-motion or user interacts.
  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setSplit(50);
      return;
    }
    const start = performance.now();
    const duration = 1600;
    const ease = (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t);

    const tick = (now: number) => {
      if (interactedRef.current) return;
      const elapsed = now - start;
      if (elapsed >= duration) {
        setSplit(50);
        rafRef.current = null;
        return;
      }
      const p = elapsed / duration;
      if (p < 0.5) {
        setSplit(52 - 26 * ease(p * 2));
      } else {
        setSplit(26 + 24 * ease((p - 0.5) * 2));
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const onStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button") && !(e.target as HTMLElement).closest('[data-testid="feed-wipe-slider"]')) {
      return;
    }
    cancelSweep();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const onStagePointerEnd = () => {
    setDragging(false);
  };

  const onSliderKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      cancelSweep();
      setSplit((s) => Math.max(0, s - 5));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      cancelSweep();
      setSplit((s) => Math.min(100, s + 5));
    } else if (e.key === "Home") {
      e.preventDefault();
      cancelSweep();
      setSplit(0);
    } else if (e.key === "End") {
      e.preventDefault();
      cancelSweep();
      setSplit(100);
    }
  };

  const snap = (value: number) => {
    cancelSweep();
    setSplit(value);
  };

  return (
    <div className="mx-auto overflow-hidden rounded-[12px] border border-[rgba(255,255,255,0.09)] bg-[#121212] text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_36px_90px_-20px_rgba(0,0,0,0.75)]">
      {/* Top Window Chrome Bar */}
      <div className="flex h-[44px] flex-nowrap items-center justify-between gap-3 border-b border-[rgba(255,255,255,0.07)] bg-[#18181b] px-[14px]">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f56]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#27c93f]" />
          </div>
          <span className="hidden items-center gap-2 truncate text-[11px] font-medium text-white/60 md:inline-flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#ef4444]" aria-hidden="true" />
              Before: Clickbait Original
            </span>
            <span aria-hidden="true" className="text-white/35">← →</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#34d399]" aria-hidden="true" />
              After: BaitLens Cleaned
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5" role="group" aria-label="Feed comparison presets">
            {[
              { label: "Original", val: 100 },
              { label: "Split", val: 50 },
              { label: "Cleaned", val: 0 },
            ].map((item) => {
              const active = Math.abs(split - item.val) < 1;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => snap(item.val)}
                  aria-pressed={active}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active ? "bg-white/15 text-[#F5F5F7]" : "text-white/55 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <span className="hidden text-[11px] text-white/45 md:inline">Drag bar ⇄</span>
        </div>
      </div>

      {/* Dual-Layer Pixel-Aligned Wipe Stage (no floating badges: the grid stays unobstructed) */}
      <div
        ref={stageRef}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={onStagePointerEnd}
        onPointerCancel={onStagePointerEnd}
        className={`relative select-none overflow-hidden bg-[#0F0F12] ${dragging ? "cursor-grabbing" : "cursor-ew-resize"}`}
        style={{ touchAction: "pan-y" }}
      >
        {/* Bottom Layer: After (BaitLens Cleaned) */}
        <div className="grid w-full grid-cols-2 gap-x-3 gap-y-4 p-3 sm:p-4 md:grid-cols-4">
          {FEED_SHOWCASE_CARDS.map((card, idx) => (
            <FeedCard
              key={`after-${card.id}`}
              card={card}
              mode="after"
              className={idx >= 6 ? "hidden md:block" : "block"}
            />
          ))}
        </div>

        {/* Top Layer: Before (Clickbait Original) */}
        <div
          className="pointer-events-none absolute inset-0 z-[15] grid h-full w-full grid-cols-2 gap-x-3 gap-y-4 bg-[#0F0F12] p-3 sm:p-4 md:grid-cols-4"
          style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
          aria-hidden="true"
        >
          {FEED_SHOWCASE_CARDS.map((card, idx) => (
            <FeedCard
              key={`before-${card.id}`}
              card={card}
              mode="before"
              className={idx >= 6 ? "hidden md:block" : "block"}
            />
          ))}
        </div>

        {/* Vertical Divider Line */}
        <div className="bl-wipe-line" style={{ left: `${split}%` }} />

        {/* Accessible Drag Handle */}
        <button
          type="button"
          role="slider"
          tabIndex={0}
          data-testid="feed-wipe-slider"
          aria-label="Compare original clickbait feed and BaitLens cleaned feed"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split)}
          onKeyDown={onSliderKeyDown}
          className="absolute top-1/2 z-30 flex h-[38px] w-[38px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#F5F5F7] text-[#0D0D10] shadow-[0_6px_22px_rgba(0,0,0,0.65)] transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          style={{ left: `${split}%` }}
        >
          <ChevronLeft size={14} strokeWidth={2.5} className="-mr-1" aria-hidden="true" />
          <ChevronRight size={14} strokeWidth={2.5} className="-ml-1" aria-hidden="true" />
        </button>
      </div>

      {/* Footer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#131317] px-4 py-2.5 text-xs text-white/55">
        <p>Drag the handle. Left is the cooked thumbnail begging for the click. Right is what the video actually delivers.</p>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-white/80">
            <span className="h-2 w-2 rounded-full bg-[#EF4444]" aria-hidden="true" />
            Clickbait ≥65%
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-white/80">
            <span className="h-2 w-2 rounded-full bg-[#E4E4E7]" aria-hidden="true" />
            Borderline 40-64%
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-white/80">
            <span className="h-2 w-2 rounded-full bg-[#34D399]" aria-hidden="true" />
            Legitimate &lt;40%
          </span>
        </div>
      </div>
    </div>
  );
}
