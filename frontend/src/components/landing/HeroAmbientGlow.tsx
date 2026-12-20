import { useEffect, useRef, useState } from "react";

const VIEW_W = 1271;
const VIEW_H = 599;
const BAR_COUNT = 9;
const BAR_W = 173.70333333333335;

const BARS: readonly { x: number; y: number; h: number }[] = Array.from(
  { length: BAR_COUNT },
  (_, i) => {
    const n = 1 - (Math.abs(i - 4) / 4) ** 1.24;
    const h = 0.98 * VIEW_H * (0.55 + 0.45 * n);
    return { x: i * (VIEW_W / BAR_COUNT), y: VIEW_H - h, h };
  },
);

export default function HeroAmbientGlow() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setProgress(1);
      return;
    }
    let raf = 0;
    let scheduled = false;
    const update = () => {
      scheduled = false;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      const p = Math.max(0, Math.min(1, (vh - rect.top) / Math.max(rect.height, vh)));
      setProgress(p);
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

  return (
    <div ref={wrapRef} className="bl-hero-ambient" aria-hidden="true">
      <div
        className="bl-hero-ambient-rise"
        style={{
          width: "100%",
          height: "100%",
          transformOrigin: "bottom",
          transform: `scaleY(${progress})`,
          transition: "transform 1100ms cubic-bezier(.16, 1, .3, 1)",
          willChange: progress > 0 && progress < 1 ? "transform" : "auto",
        }}
      >
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          style={{ width: "100%", height: "100%", display: "block" }}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="blAmbientGrad" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="rgba(255,42,84,0.28)" />
              <stop offset="0.42" stopColor="#FF7A59" />
              <stop offset="0.62" stopColor="#FF5C77" />
              <stop offset="0.82" stopColor="#FF2A54" />
              <stop offset="1" stopColor="#FF2A54" stopOpacity="0" />
            </linearGradient>
            <filter id="blAmbientBlur" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="15" />
            </filter>
          </defs>
          <g filter="url(#blAmbientBlur)">
            {BARS.map((b, i) => (
              <rect key={i} x={b.x} y={b.y} width={BAR_W} height={b.h} fill="url(#blAmbientGrad)" />
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}
