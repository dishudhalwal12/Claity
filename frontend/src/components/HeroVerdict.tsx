import { Hash, Zap, Shapes, Timer } from "lucide-react";
import type { Subscores } from "../types";

function lerp(a: number, b: number, t: number) { return Math.round(a + (b - a) * t); }
function tickColor(i: number, total = 44): string {
  const t = total <= 1 ? 0 : i / (total - 1);
  if (t < 0.5) { const u = t / 0.5; return `rgb(${lerp(255,255,u)},${lerp(90,255,u)},${lerp(78,255,u)})`; }
  const u = (t - 0.5) / 0.5; return `rgb(${lerp(255,92,u)},${lerp(255,225,u)},${lerp(255,230,u)})`;
}

export function TickMeter({ risk, confidenceF1 }: { risk: number; confidenceF1?: number }) {
  const total = 44; const filled = Math.round((risk / 100) * total);
  return (
    <div>
      <div className="flex items-end gap-[4px]" role="progressbar" aria-valuenow={risk} aria-valuemin={0} aria-valuemax={100} aria-label="Clickbait risk meter">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} data-tick={i} data-filled={i < filled ? "1" : "0"}
            style={{ width: 3, height: 18, borderRadius: 2, background: i < filled ? tickColor(i, total) : "rgba(255,255,255,0.22)", flexShrink: 0 }} />
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-white/45">
        <span>Model Confidence</span>
        <span>F1 Accuracy: <span className="text-white/85 font-semibold num">{confidenceF1 ? `${Math.round(confidenceF1 * 100)}%` : "93%"}</span></span>
      </div>
    </div>
  );
}

interface Props {
  risk: number; verdict?: string; subscores: Subscores; headline?: string; tactic?: string;
  tokens?: number; triggers?: number; entities?: number; latencyMs?: number; confidenceF1?: number; compact?: boolean;
}
export default function HeroVerdict({ risk, verdict, subscores, headline, tactic, tokens, triggers, entities, latencyMs, confidenceF1, compact }: Props) {
  const v = verdict ?? (risk >= 65 ? "Clickbait" : risk >= 40 ? "Borderline" : "Legitimate");
  const pill = v === "Clickbait" ? "bg-[#FF5A4E] text-white" : v === "Borderline" ? "bg-amber-400 text-black" : "bg-[#5CE1E6] text-black";
  const rows: [string, number][] = [["Baitness", subscores.baitness], ["Curiosity Gap", subscores.curiosity_gap], ["Sensationalism", subscores.sensationalism], ["Informativeness", subscores.informativeness]];
  return (
    <section className="glass relative px-6 pt-5 pb-5" aria-label="Hero verdict">
      {/* pop-out signal badges */}
      <div className="absolute -top-4 left-1/2 -translate-x-1/2 flex gap-2 z-10">
        {[["⚡", "#FF5A4E"], ["◎", "#7C74FF"], ["✦", "#5CE1E6"]].map(([g, c], i) => (
          <span key={i} className="floaty flex h-9 w-9 items-center justify-center rounded-full text-[15px] font-bold text-white"
            style={{ background: "rgba(16,17,24,0.92)", border: `1.5px solid ${c}`, boxShadow: `0 0 18px ${c}66, inset 0 1px 0 rgba(255,255,255,0.2)`, animationDelay: `${i * 0.7}s` }}>{g}</span>
        ))}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3 pt-2">
        <div>
          <h2 className="text-[15px] font-semibold text-white">{headline ? "Live Headline Analysis" : "Clickbait Risk Overview"}</h2>
          <p className="text-[11px] text-white/45">Signal Breakdown{tactic ? ` · ${tactic}` : ""}</p>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-white/60 num">
          <span className="flex items-center gap-1"><Hash size={12} /> {tokens ?? "—"} tokens</span>
          <span className="flex items-center gap-1"><Zap size={12} /> {triggers ?? "—"} triggers</span>
          <span className="flex items-center gap-1"><Shapes size={12} /> {entities ?? "—"} entities</span>
          <span className="flex items-center gap-1"><Timer size={12} /> {latencyMs != null ? `${Math.round(latencyMs)} ms` : "—"}</span>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-8">
        <div className="min-w-[170px]">
          <p className="text-[11px] uppercase tracking-[0.14em] text-white/45">Clickbait Risk Score</p>
          <div className="flex items-center gap-3">
            <span className="num font-medium text-white" style={{ fontSize: compact ? 56 : 72, lineHeight: 1 }} data-testid="risk-score">{Math.round(risk)}%</span>
            <span className={`chip ${pill} border-0`}>{v}</span>
          </div>
        </div>
        <dl className="flex-1 space-y-1.5 text-[13px]">
          {rows.map(([label, val]) => (
            <div key={label} className="flex items-baseline justify-between gap-6">
              <dt className="text-white/55">{label}</dt>
              <dd className="num font-semibold text-white w-10 text-right">{val.toFixed(1)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="mt-5"><TickMeter risk={risk} confidenceF1={confidenceF1} /></div>
    </section>
  );
}
