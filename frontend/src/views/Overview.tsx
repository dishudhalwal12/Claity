import { useQuery } from "@tanstack/react-query";
import { Newspaper, Youtube, Share2, FlaskConical, Play } from "lucide-react";
import { api } from "../api/client";
import HeroVerdict from "../components/HeroVerdict";
import { ChannelCard, ErrorBox, VerdictPill } from "../components/shared";
import type { View } from "../App";

const FALLBACK_HERO = { headline: "You Won't Believe What This Teacher Did — Number 3 Will Shock You!!!", risk_score: 79, verdict: "Clickbait", tactic: "Curiosity Gap",
  subscores: { baitness: 8.6, curiosity_gap: 9.1, sensationalism: 7.7, informativeness: 2.4 }, features: {}, model_confidence_f1: 0.95 };

export default function Overview({ go, trySample }: { go: (v: View) => void; trySample: (h: string) => void }) {
  const q = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const demo = useQuery({ queryKey: ["demo"], queryFn: api.demoHeadlines });
  const d = q.data;
  const hero = d?.hero ?? FALLBACK_HERO;
  const ch = (c: string) => d?.channels[c] ?? { count: 0, avg_risk: 0, clickbait: 0 };
  const samples = demo.data?.headlines.slice(0, 4) ?? ["You Won't Believe What This Teacher Did in Class — Number 3 Will Shock You!!!", "City council approves metro extension in 14-to-3 vote, officials say", "Doctors Hate Him! One Weird Trick for Instant Weight Loss", "WHO releases updated guidelines on childhood vaccination"];
  const card = (channel: string, goView: View) => ({ onClick: () => go(goView), stats: [[`Scans`, `◆ ${ch(channel).count}`], [`Avg risk`, `▣ ${Math.round(ch(channel).avg_risk)}%`], [`Clickbait`, `✦ ${ch(channel).clickbait}`]] as [string, string][] });
  return (
    <div className="mx-auto w-full max-w-[1280px] px-5 pt-14 pb-36">
      <ErrorBox error={q.error} />
      <div className="grid items-start gap-x-6 gap-y-12 lg:grid-cols-[280px_1fr_280px]">
        <div className="space-y-12 pt-4">
          <ChannelCard title="News Headlines" icon={<Newspaper size={24} />} color="#5CE1E6" {...card("news", "scanner")}>
            <p className="mt-1 text-[12px] text-white/50">Live wire & RSS headlines</p>
          </ChannelCard>
          <ChannelCard title="Social & Viral Posts" icon={<Share2 size={24} />} color="#B9B8FF" {...card("social", "scanner")}>
            <p className="mt-1 text-[12px] text-white/50">X / Reddit / FB patterns</p>
          </ChannelCard>
        </div>
        <div>
          <HeroVerdict risk={hero.risk_score} verdict={hero.verdict} subscores={hero.subscores} headline={hero.headline} tactic={hero.tactic}
            tokens={hero.headline.split(/\s+/).length} triggers={Math.round(hero.subscores.baitness)} entities={Math.max(1, Math.round(hero.subscores.informativeness))}
            latencyMs={14} confidenceF1={hero.model_confidence_f1 ?? d?.best_f1 ?? 0.95} />
          <p className="mt-4 line-clamp-2 px-2 text-center text-[13px] text-white/70">“{hero.headline}”</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {samples.map((s) => (
              <button key={s} onClick={() => trySample(s)} className="chip hover:bg-white/15 max-w-full"><Play size={11} /><span className="max-w-[340px] truncate">{s}</span></button>
            ))}
          </div>
          {d && <p className="mt-3 text-center text-[12px] text-white/45 num">{d.total_scans} scans persisted · Best model <b className="text-white/80">{d.best_model}</b> · F1 {d.best_f1 ? `${Math.round(d.best_f1 * 100)}%` : "—"}</p>}
        </div>
        <div className="space-y-12 pt-4">
          <ChannelCard title="YouTube & Thumbnails" icon={<Youtube size={24} />} color="#FF5A4E" {...card("youtube", "youtube")}>
            <p className="mt-1 text-[12px] text-white/50">Title + thumbnail mismatch</p>
          </ChannelCard>
          <ChannelCard title="Batch & Dataset Lab" icon={<FlaskConical size={24} />} color="#7C74FF" {...card("batch", "batch")}>
            <p className="mt-1 text-[12px] text-white/50">CSV corpus & benchmarks</p>
          </ChannelCard>
        </div>
      </div>

      {/* floating source badges strip */}
      <div className="relative mt-16 flex items-end justify-center gap-3">
        {[{ label: "▶", c: "#FF5A4E" }, { label: "≡", c: "#5CE1E6" }, { label: "X", c: "#B9B8FF" }, { label: "◉", c: "#7C74FF" }].map((s, i) => (
          <span key={i} className="glass-soft floaty flex h-14 w-14 items-center justify-center rounded-[16px] text-xl font-bold" style={{ borderColor: `${s.c}66`, animationDelay: `${i * 0.6}s`, transform: `translateY(${i % 2 ? 8 : 0}px)` }}>{s.label}</span>
        ))}
        <span className="absolute -top-3 left-1/2 ml-16 rounded-full bg-[#FF5A4E] px-2.5 py-0.5 text-[11px] font-bold text-white shadow-lg">{d?.total_scans ?? 183}</span>
      </div>

      {d && d.recent.length > 0 && (
        <section className="glass mt-14 p-5">
          <h3 className="mb-1 text-sm font-semibold">Recent scans</h3>
          <p className="mb-3 text-[12px] text-white/45">Persisted to SQLite on every scan — open Batch & History to search, filter or delete.</p>
          <div className="space-y-2">
            {d.recent.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-[13px]">
                <span className="num w-12 font-bold">{r.risk_score}%</span><VerdictPill verdict={r.verdict} />
                <span className="min-w-0 flex-1 truncate text-white/80">{r.headline}</span>
                <span className="chip">{r.channel}</span><span className="text-white/40 text-[11px]">{r.tactic}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
