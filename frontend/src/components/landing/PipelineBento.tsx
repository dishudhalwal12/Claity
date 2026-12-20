import { useEffect, useRef, useState } from "react";
import { Brain, Check, Layers, Pause, Play, RotateCcw, Sigma } from "lucide-react";
import BrandLogo from "../BrandLogo";
import type { Evaluation } from "../../types";

export type BenchmarkData = Pick<
  Evaluation,
  "best_model" | "dataset" | "models" | "adversarial_benchmark_20" | "transformer_test_split"
>;

type KeycapId = "histgb" | "logreg" | "roberta";

const LED_STATES = [
  { pct: "82%", label: "CLICKBAIT", color: "#F87171", glow: "rgba(248,113,113,0.6)" },
  { pct: "51%", label: "BORDERLINE", color: "#FF8FA3", glow: "rgba(255,143,163,0.55)" },
  { pct: "18%", label: "LEGITIMATE", color: "#34D399", glow: "rgba(52,211,153,0.55)" },
] as const;

const DIGIT_FONT: Record<string, readonly string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
};

function DotMatrixText({ text, color }: { readonly text: string; readonly color: string }) {
  const chars = [...text];
  const width = chars.length * 6 - 1;
  const lit: { x: number; y: number }[] = [];
  const all: { x: number; y: number }[] = [];
  chars.forEach((ch, ci) => {
    const rows = DIGIT_FONT[ch] ?? [];
    rows.forEach((rowStr, r) => {
      [...rowStr].forEach((bit, c) => {
        const x = ci * 6 + c;
        all.push({ x, y: r });
        if (bit === "1") lit.push({ x, y: r });
      });
    });
  });
  return (
    <svg viewBox={`-0.6 -0.6 ${width + 1.2} 8.2`} className="h-auto w-full" role="img" aria-label={text}>
      <defs>
        <filter id="bl-led-bloom" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="0.55" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {all.map((p, i) => (
        <circle key={`off-${i}`} cx={p.x} cy={p.y} r={0.4} fill="rgba(255,255,255,0.055)" />
      ))}
      <g filter="url(#bl-led-bloom)">
        {lit.map((p, i) => (
          <circle key={`on-${i}`} cx={p.x} cy={p.y} r={0.42} fill={color} />
        ))}
      </g>
    </svg>
  );
}

function Screw({ className }: { readonly className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute h-3 w-3 rounded-full bg-[#B9BDC7] shadow-[inset_0_1px_2px_rgba(0,0,0,0.55),0_1px_0_rgba(255,255,255,0.35)] ${className}`}
    >
      <span className="absolute left-1/2 top-[2px] h-[8px] w-[1.5px] -translate-x-1/2 rotate-[38deg] rounded bg-black/50" />
    </span>
  );
}

function SpeakerGrill({ glow }: { readonly glow: number }) {
  const dots: { x: number; y: number }[] = [];
  for (let y = 8; y <= 88; y += 8) {
    for (let x = 8; x <= 88; x += 8) {
      if (Math.hypot(x - 48, y - 48) <= 43) dots.push({ x, y });
    }
  }
  return (
    <svg viewBox="0 0 96 96" className="h-[150px] w-[150px]" aria-hidden="true">
      <defs>
        <radialGradient id="bl-grill-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFE3C2" />
          <stop offset="55%" stopColor="#FFB98A" />
          <stop offset="100%" stopColor="#FFB98A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="48" cy="49" r="45" fill="rgba(0,0,0,0.16)" />
      <circle cx="48" cy="48" r="44" fill="url(#bl-grill-glow)" opacity={0.16 + glow * 0.07} />
      <circle cx="48" cy="48" r="44" fill="none" stroke="rgba(0,0,0,0.3)" strokeWidth="1.5" />
      {dots.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={2.3} fill="rgba(20,20,20,0.55)" />
      ))}
    </svg>
  );
}

const RECEIPT_TEETH = (() => {
  const pts: string[] = ["0 0", "100% 0"];
  for (let i = 10; i >= 0; i--) {
    pts.push(`${i * 10}% ${i % 2 === 0 ? "calc(100% - 7px)" : "100%"}`);
  }
  return `polygon(${pts.join(", ")})`;
})();

const PATCH_CABLES = [
  { d: "M64 70 C64 140, 280 106, 280 174", color: "#f2632c" },
  { d: "M280 70 C280 140, 64 106, 64 174", color: "#2d2d34" },
  { d: "M496 70 C496 116, 496 124, 496 174", color: "#c39aef" },
] as const;

const JACKS: readonly { id: string; label: string; route: string; cable: number; x: number; y: number }[] = [
  { id: "title", label: "Title", route: "Route live: Title → SBERT cross-check.", cable: 0, x: 64, y: 58 },
  { id: "frames", label: "Frames", route: "Route live: Frames → RoBERTa visual branch.", cable: 1, x: 280, y: 58 },
  { id: "captions", label: "Captions", route: "Route live: Captions → Q&A grounding.", cable: 2, x: 496, y: 58 },
  { id: "roberta", label: "RoBERTa", route: "Route live: Frames → RoBERTa visual branch.", cable: 1, x: 64, y: 186 },
  { id: "sbert", label: "SBERT", route: "Route live: Title → SBERT cross-check.", cable: 0, x: 280, y: 186 },
  { id: "qa", label: "Q&A Chat", route: "Route live: Captions → Q&A grounding.", cable: 2, x: 496, y: 186 },
];

export default function PipelineBento({
  ev,
  isLive,
}: {
  readonly ev: BenchmarkData;
  readonly isLive: boolean;
}) {
  const [activeModel, setActiveModel] = useState<KeycapId>("roberta");
  const [ledIdx, setLedIdx] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(true);
  const [slop, setSlop] = useState<number>(6);
  const [userMsg, setUserMsg] = useState<string | null>(null);
  const [ledMsg, setLedMsg] = useState<string | null>(null);
  const [activeCable, setActiveCable] = useState<number | null>(null);
  const [flapOn, setFlapOn] = useState<boolean>(true);
  const firstCycleRef = useRef<boolean>(true);

  const hist = ev.models.HistGradientBoosting;
  const logreg = ev.models["Logistic Regression"];
  const roberta = ev.transformer_test_split;
  const robertaAdv = ev.adversarial_benchmark_20?.roberta_transformer;
  const histAdv = ev.adversarial_benchmark_20?.HistGradientBoosting;
  const logregAdv = ev.adversarial_benchmark_20?.["Logistic Regression"];

  const keycaps: {
    readonly id: KeycapId;
    readonly name: string;
    readonly f1: string;
    readonly sub: string;
    readonly bg: string;
    readonly skirt: string;
    readonly readout: string;
    readonly Icon: typeof Layers;
  }[] = [
    {
      id: "histgb",
      name: "HistGB",
      f1: hist ? hist.f1.toFixed(4) : "n/a",
      sub: "Classical Best",
      bg: "#e8632e",
      skirt: "#a33b14",
      Icon: Layers,
      readout: `HistGradientBoosting: ${hist ? hist.f1.toFixed(4) : "n/a"} F1 · ${hist ? hist.roc_auc.toFixed(4) : "n/a"} AUC · ${histAdv ? `${histAdv.accuracy_20}/20` : "n/a"} on Adversarial-20.`,
    },
    {
      id: "logreg",
      name: "LogReg",
      f1: logreg ? logreg.f1.toFixed(4) : "n/a",
      sub: "Lite Profile",
      bg: "#f0ede6",
      skirt: "#b7b2a6",
      Icon: Sigma,
      readout: `Logistic Regression: ${logreg ? logreg.f1.toFixed(4) : "n/a"} F1 · ${logreg ? logreg.roc_auc.toFixed(4) : "n/a"} AUC · ${logregAdv ? `${logregAdv.accuracy_20}/20` : "n/a"} on Adversarial-20.`,
    },
    {
      id: "roberta",
      name: "RoBERTa",
      f1: roberta?.f1 ? roberta.f1.toFixed(4) : "n/a",
      sub: `Full · ${robertaAdv ? `${robertaAdv.accuracy_20}/20` : "20/20"} Adv`,
      bg: "#FF2A54",
      skirt: "#9E0F2B",
      Icon: Brain,
      readout: `RoBERTa-Local: ${roberta?.f1 ? roberta.f1.toFixed(4) : "n/a"} F1 · ${roberta?.roc_auc ? roberta.roc_auc.toFixed(4) : "n/a"} AUC · ${robertaAdv ? `${robertaAdv.accuracy_20}/20` : "n/a"} on Adversarial-20.`,
    },
  ];

  const activeCap = keycaps.find((k) => k.id === activeModel) ?? keycaps[2];
  const led = LED_STATES[ledIdx];
  const ledPct = parseInt(led.pct, 10);
  const knobRotate = -135 + ((slop - 1) / 9) * 270;
  const statusText = userMsg ?? ledMsg ?? activeCap.readout;

  useEffect(() => {
    if (!playing) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;
    const id = window.setInterval(() => {
      setLedIdx((i) => (i + 1) % LED_STATES.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, [playing]);

  useEffect(() => {
    if (firstCycleRef.current) {
      firstCycleRef.current = false;
      return;
    }
    setLedMsg(`${led.pct} ${led.label}: 0.55 title, 0.30 visual, 0.15 mismatch.`);
  }, [ledIdx, led.pct, led.label]);

  const resetMachine = () => {
    setActiveModel("roberta");
    setLedIdx(0);
    setSlop(6);
    setUserMsg(null);
    setLedMsg(null);
    setActiveCable(null);
    setFlapOn(true);
    firstCycleRef.current = true;
  };

  return (
    <section
      className="mx-auto w-[min(100%,1280px)] px-[clamp(20px,4vw,48px)] py-[clamp(72px,9vw,120px)]"
      aria-labelledby="bento-heading"
    >
      <div className="mb-8 text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">HOW IT WORKS</p>
        <h2 id="bento-heading" className="mt-2 text-3xl font-bold tracking-tight text-[#F5F5F7] sm:text-4xl">
          Every signal checked in one pass.
        </h2>
      </div>

      <div
        className="rounded-[26px] bg-[#0d0d0d] p-3.5"
        style={{ boxShadow: "0 0 0 1px rgba(255,255,255,0.09), 0 24px 64px -16px rgba(0,0,0,0.65)" }}
      >
        {/* Top row: 868 / 638 / 362 */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[868fr_638fr_362fr]">
          {/* Tile 1: plate + keycap bank */}
          <div className="flex flex-col">
            <div className="relative rounded-[20px] bg-[#eae6de] p-6 text-[#141414] shadow-[inset_0_2px_0_rgba(255,255,255,0.7),inset_0_-3px_6px_rgba(0,0,0,0.08),0_10px_24px_rgba(0,0,0,0.35)]">
              <Screw className="left-3 top-3" />
              <Screw className="bottom-3 right-3" />
              <div className="flex items-center gap-4">
                <BrandLogo className="h-[52px] w-[52px] shrink-0 drop-shadow-[0_6px_16px_rgba(255,42,84,0.45)]" />
                <span className="text-[40px] font-bold leading-none tracking-[-0.04em]">BaitLens</span>
              </div>
              <p className="mt-2.5 text-[15px] font-medium text-[#141414]/70">
                Your clickbait filter on your machine.
              </p>
            </div>

            <div className="mt-3 grid flex-1 grid-cols-3 gap-3 rounded-[20px] bg-[#121215] p-3 shadow-[inset_0_3px_18px_rgba(0,0,0,0.85)]">
              {keycaps.map((cap) => {
                const selected = activeModel === cap.id;
                const CapIcon = cap.Icon;
                return (
                  <button
                    key={cap.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setActiveModel(cap.id);
                      setUserMsg(cap.readout);
                    }}
                    style={{
                      backgroundColor: cap.bg,
                      boxShadow: `inset 0 2px 0 rgba(255,255,255,0.5), inset 2px 0 0 rgba(255,255,255,0.16), inset 0 -10px 0 ${cap.skirt}, 0 12px 20px rgba(0,0,0,0.5)`,
                    }}
                    className={`bl-keycap flex min-h-[155px] flex-col justify-between p-4 text-left text-[#141414] ${
                      selected ? "ring-2 ring-white/90" : ""
                    }`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-[15px] font-extrabold">{cap.name}</span>
                      <span className="flex flex-col items-end gap-1.5">
                        <CapIcon size={18} strokeWidth={2.2} aria-hidden="true" />
                        <span
                          className="h-[5px] w-6 rounded-full"
                          style={{ background: selected ? "#1f7a4d" : "rgba(0,0,0,0.35)" }}
                          aria-hidden="true"
                        />
                      </span>
                    </span>
                    <span className="num block text-[26px] font-extrabold leading-none">{cap.f1}</span>
                    <span className="block text-[11px] font-bold uppercase tracking-[0.08em] leading-tight text-[#141414]/65">
                      {cap.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tile 2: LED dot-matrix screen */}
          <div className="flex min-h-[300px] flex-col">
            <div className="mb-2.5 flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">
              <span>VERDICT ENGINE</span>
              <span className="inline-flex items-center gap-1.5 text-white/70">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: led.color, boxShadow: `0 0 8px ${led.glow}` }} />
                {isLive ? "LIVE" : "SNAPSHOT"}
              </span>
            </div>
            <div
              className="relative flex flex-1 flex-col rounded-[22px] border border-white/[0.14] p-3 shadow-[0_14px_30px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.14)]"
              style={{ background: "linear-gradient(145deg, #2b2b30 0%, #111114 60%, #1d1d22 100%)" }}
            >
              <Screw className="left-2.5 top-2.5 z-10" />
              <Screw className="right-2.5 top-2.5 z-10" />
              <Screw className="bottom-2.5 left-2.5 z-10" />
              <Screw className="bottom-2.5 right-2.5 z-10" />
              <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden rounded-[14px] bg-[#0a0a0d] px-7 py-6 shadow-[inset_0_6px_28px_rgba(0,0,0,0.95)]">
                <div className="bl-led-perf pointer-events-none absolute inset-0" aria-hidden="true" />
                <div
                  className="pointer-events-none absolute inset-0"
                  aria-hidden="true"
                  style={{ background: "radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.55) 100%)" }}
                />
                <div className="relative w-full max-w-[330px]">
                  <DotMatrixText text={led.pct} color={led.color} />
                </div>
                <div className="relative mt-5 h-2 w-full max-w-[300px] overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${ledPct}%`, backgroundColor: led.color, boxShadow: `0 0 12px ${led.glow}` }}
                  />
                </div>
                <p
                  className="relative mt-4 font-mono text-[22px] font-bold tracking-[0.42em]"
                  style={{ color: led.color, textShadow: `0 0 14px ${led.glow}, 0 0 34px ${led.glow}` }}
                  aria-live="polite"
                >
                  {led.label}
                </p>
                <p className="absolute bottom-3 left-0 right-0 text-center font-mono text-[9px] tracking-[0.3em] text-white/25">
                  RoBERTa · SBERT · OCR · NLI
                </p>
              </div>
              <div className="mt-3 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-center text-[11px] font-medium text-white/65">
                0.55 Title · 0.30 Visual · 0.15 Mismatch
              </div>
            </div>
          </div>

          {/* Tile 3: coral slop meter: grill + rotary knob */}
          <div
            className="flex min-h-[300px] flex-col justify-between rounded-[20px] bg-[#f2632c] p-5 text-[#141414]"
            style={{ boxShadow: "inset 0 1px rgba(255,255,255,0.28), inset 0 -2px rgba(0,0,0,0.22), 0 12px 26px rgba(0,0,0,0.35)" }}
          >
            <div className="flex items-start justify-between">
              <span className="pt-0.5 text-base font-extrabold leading-tight">Slop meter</span>
              <span className="h-3 w-3 rounded-full border-2 border-white/85 bg-white/25 shadow-[0_0_10px_rgba(255,255,255,0.55)]" aria-hidden="true" />
            </div>
            <div className="my-1 flex justify-center">
              <SpeakerGrill glow={slop} />
            </div>
            <div className="flex flex-col items-center">
              <div className="relative flex h-[150px] w-[150px] items-center justify-center">
                {Array.from({ length: 12 }).map((_, i) => (
                  <span key={i} className="absolute inset-0" style={{ transform: `rotate(${i * 30}deg)` }} aria-hidden="true">
                    <span className="absolute left-1/2 top-0 h-2.5 w-[3px] -translate-x-1/2 rounded-full bg-black/45" />
                  </span>
                ))}
                <div
                  className="relative h-[128px] w-[128px] rounded-full shadow-[0_20px_30px_rgba(0,0,0,0.42),inset_0_2px_3px_rgba(255,255,255,0.28)]"
                  style={{ background: "linear-gradient(145deg, #373741 0%, #1b1b21 55%, #101014 100%)" }}
                  aria-hidden="true"
                >
                  <div className="bl-knob-ribs absolute inset-[8px] rounded-full opacity-70" />
                  <div
                    className="absolute inset-[26px] rounded-full shadow-[inset_0_2px_5px_rgba(255,255,255,0.16),0_3px_8px_rgba(0,0,0,0.5)]"
                    style={{ background: "linear-gradient(150deg, #2c2c35 0%, #141419 100%)" }}
                  />
                  <span className="absolute inset-0" style={{ transform: `rotate(${knobRotate}deg)` }}>
                    <span className="absolute left-1/2 top-[8px] h-[21px] w-[4px] -translate-x-1/2 rounded-full bg-[#f5f5f7] shadow-[0_0_6px_rgba(255,255,255,0.7)]" />
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={slop}
                  aria-label="AI slop sensitivity"
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    setSlop(v);
                    setUserMsg(`AI Slop sensitivity: ${v}/10. It never changes the clickbait score.`);
                  }}
                  className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                />
              </div>
              <p className="mt-2 max-w-[230px] text-center text-[12px] font-semibold leading-snug text-black/70">
                {`AI Slop ${slop}/10. Scored on its own. It never changes the clickbait score.`}
              </p>
            </div>
          </div>
        </div>

        {/* Bottom row: 660 / 637 / 571 */}
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[660fr_637fr_571fr]">
          {/* Tile 4: lavender claim-audit printer */}
          <div
            className="flex min-h-[270px] flex-col rounded-[20px] bg-[#FF5C77] p-5 text-[#141414]"
            style={{ boxShadow: "inset 0 2px 0 rgba(255,255,255,0.45), 0 12px 26px rgba(0,0,0,0.35)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-extrabold">Claim audit</span>
              <div className="flex gap-1" aria-hidden="true">
                {Array.from({ length: 6 }).map((_, i) => (
                  <span key={i} className="h-4 w-1 rounded-full bg-black/25" />
                ))}
              </div>
            </div>
            <div className="mt-5 rounded-t-xl bg-[#141418] px-3 pb-1 pt-2.5 shadow-[0_6px_14px_rgba(0,0,0,0.3)]">
              <div className="h-3 rounded-full bg-black shadow-[inset_0_2px_6px_rgba(0,0,0,1)]" />
            </div>
            <ul
              className="mx-2 flex flex-1 flex-col justify-center gap-3 bg-[#faf8f2] px-5 pb-5 pt-4 text-[13px] font-semibold text-[#141414]/85 shadow-[0_14px_24px_rgba(0,0,0,0.25)]"
              style={{ clipPath: RECEIPT_TEETH }}
            >
              {[
                "Title claim extracted",
                "Thumbnail OCR scored",
                "Transcript NLI verified",
                "Honest Unverified mode",
              ].map((line) => (
                <li key={line} className="flex items-center gap-2.5">
                  <span className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border-2 border-[#141414]/70 bg-white">
                    <Check size={12} strokeWidth={3.5} aria-hidden="true" />
                  </span>
                  {line}
                </li>
              ))}
            </ul>
          </div>

          {/* Tile 5: ivory patchbay */}
          <div
            className="flex min-h-[270px] flex-col justify-between rounded-[20px] bg-[#eae6de] p-5 text-[#141414]"
            style={{ boxShadow: "inset 0 2px 0 rgba(255,255,255,0.65), 0 12px 26px rgba(0,0,0,0.35)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-extrabold">Live pipeline</span>
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2d2d34]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#FF5C77] ring-1 ring-black/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#34d399]" />
              </div>
            </div>
            <div className="relative my-2">
              <svg viewBox="0 0 560 264" className="w-full" aria-hidden="true">
                <defs>
                  <radialGradient id="bl-jack" cx="35%" cy="30%" r="80%">
                    <stop offset="0%" stopColor="#A8A8B4" />
                    <stop offset="55%" stopColor="#3A3A44" />
                    <stop offset="100%" stopColor="#14141A" />
                  </radialGradient>
                </defs>
                <rect x="18" y="28" width="524" height="202" rx="16" fill="#E7E2D4" stroke="rgba(20,20,20,0.14)" strokeWidth="1.5" />
                <text x="64" y="22" textAnchor="middle" fontSize="15" fontWeight="800" fill="#141414">Title</text>
                <text x="280" y="22" textAnchor="middle" fontSize="15" fontWeight="800" fill="#141414">Frames</text>
                <text x="496" y="22" textAnchor="middle" fontSize="15" fontWeight="800" fill="#141414">Captions</text>
                {PATCH_CABLES.map((c, i) => (
                  <g
                    key={c.d}
                    fill="none"
                    strokeLinecap="round"
                    style={{ opacity: activeCable === null || activeCable === i ? 1 : 0.3, transition: "opacity .25s ease" }}
                  >
                    <path d={c.d} stroke="rgba(0,0,0,0.28)" strokeWidth="17" transform="translate(4 7)" />
                    <path d={c.d} stroke={c.color} strokeWidth="14" />
                    <path d={c.d} stroke="rgba(255,255,255,0.35)" strokeWidth="4.5" transform="translate(-2.5 -3.5)" />
                  </g>
                ))}
                {[64, 280, 496].map((x) => (
                  <g key={`top-${x}`}>
                    <circle cx={x} cy="58" r="18" fill="url(#bl-jack)" stroke="#141414" strokeWidth="2" />
                    <circle cx={x} cy="58" r="7.5" fill="#0B0B0E" />
                    <circle cx={x} cy="58" r="2.5" fill="#8E8E9A" />
                  </g>
                ))}
                {[64, 280, 496].map((x) => (
                  <g key={`bot-${x}`}>
                    <circle cx={x} cy="186" r="18" fill="url(#bl-jack)" stroke="#141414" strokeWidth="2" />
                    <circle cx={x} cy="186" r="7.5" fill="#0B0B0E" />
                    <circle cx={x} cy="186" r="2.5" fill="#8E8E9A" />
                  </g>
                ))}
                <text x="64" y="252" textAnchor="middle" fontSize="15" fontWeight="800" fill="#141414">RoBERTa</text>
                <text x="280" y="252" textAnchor="middle" fontSize="15" fontWeight="800" fill="#141414">SBERT</text>
                <text x="496" y="252" textAnchor="middle" fontSize="15" fontWeight="800" fill="#141414">Q&amp;A Chat</text>
              </svg>
              {JACKS.map((jack) => (
                <button
                  key={jack.id}
                  type="button"
                  aria-label={`${jack.label} socket: ${jack.route}`}
                  aria-pressed={activeCable === jack.cable}
                  onClick={() => {
                    setActiveCable(jack.cable);
                    setUserMsg(jack.route);
                  }}
                  className="absolute h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full cursor-pointer"
                  style={{
                    left: `${(jack.x / 560) * 100}%`,
                    top: `${(jack.y / 264) * 100}%`,
                    background: "transparent",
                    border: activeCable === jack.cable ? "2px solid rgba(242,99,44,0.85)" : "2px solid transparent",
                  }}
                />
              ))}
            </div>
            <p className="text-[11.5px] font-semibold leading-relaxed text-black/60">
              Fusion: R = clip(0.55·S_title + 0.30·S_visual + 0.15·S_mismatch). Without a
              transcript the weights renormalize to 0.65/0.35.
            </p>
          </div>

          {/* Tile 6: graphite split-flap clock */}
          <div
            className="flex min-h-[270px] flex-col justify-between rounded-[20px] bg-[#212126] p-5 text-[#f5f5f7]"
            style={{ boxShadow: "inset 0 2px 14px rgba(0,0,0,0.6), 0 12px 26px rgba(0,0,0,0.4)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-extrabold">Payoff jump</span>
              <button
                type="button"
                role="switch"
                aria-checked={flapOn}
                aria-label="Toggle flap clock"
                onClick={() => {
                  setFlapOn((on) => !on);
                  setUserMsg(flapOn ? "Flap clock idle. Toggle it to relight the payoff display." : "Payoff clock lit: direct timestamp at 02:39.");
                }}
                className="inline-flex h-6 w-11 items-center rounded-full p-0.5"
                style={{
                  justifyContent: flapOn ? "flex-end" : "flex-start",
                  background: flapOn ? "rgba(242,99,44,0.3)" : "rgba(255,255,255,0.08)",
                  boxShadow: flapOn
                    ? "0 0 0 1px rgba(242,99,44,0.6), 0 0 12px rgba(242,99,44,0.45)"
                    : "0 0 0 1px rgba(255,255,255,0.2)",
                }}
              >
                <span className="h-4 w-4 rounded-full" style={{ background: flapOn ? "#f2632c" : "#8e8e96" }} />
              </button>
            </div>
            <div className="my-4 flex items-stretch gap-2">
              {["0", "2"].map((d, i) => (
                <span key={`m-${i}`} className="bl-flap-digit num relative flex h-[118px] flex-1 items-center justify-center rounded-[14px] text-6xl font-bold text-[#F5F5F7]">
                  <span className="absolute left-1.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-black/70 ring-1 ring-white/25" aria-hidden="true" />
                  {d}
                  <span className="absolute right-1.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-black/70 ring-1 ring-white/25" aria-hidden="true" />
                </span>
              ))}
              <span
                className="self-center px-0.5 text-4xl font-bold transition-all duration-300"
                style={
                  flapOn
                    ? { color: "#f2632c", textShadow: "0 0 14px rgba(242,99,44,0.75)" }
                    : { color: "rgba(255,255,255,0.3)", textShadow: "none" }
                }
                aria-hidden="true"
              >
                :
              </span>
              {["3", "9"].map((d, i) => (
                <span key={`s-${i}`} className="bl-flap-digit num relative flex h-[118px] flex-1 items-center justify-center rounded-[14px] text-6xl font-bold text-[#F5F5F7]">
                  <span className="absolute left-1.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-black/70 ring-1 ring-white/25" aria-hidden="true" />
                  {d}
                  <span className="absolute right-1.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-black/70 ring-1 ring-white/25" aria-hidden="true" />
                </span>
              ))}
            </div>
            <div className="flex items-center justify-between text-[12px] text-white/55">
              <span>Direct timestamp</span>
              <span className="font-semibold text-[#f2632c]">Skip padding</span>
            </div>
          </div>
        </div>

        {/* Bottom console toolbar */}
        <div className="flex items-center justify-between gap-3 px-1 pt-4">
          <p className="min-w-0 text-sm leading-snug text-[#dcdcdc]" aria-live="polite">
            {statusText}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="bl-icon-btn"
              aria-label={playing ? "Pause machine animation" : "Play machine animation"}
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            </button>
            <button type="button" className="bl-icon-btn" aria-label="Reset machine" onClick={resetMachine}>
              <RotateCcw size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
