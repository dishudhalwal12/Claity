import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Smartphone, Chrome, Globe } from "lucide-react";
import { api } from "../api/client";
import { BENCHMARK_SNAPSHOT } from "../data/benchmarkSnapshot";
import ExtensionShowcase from "../components/ExtensionShowcase";
import type { View } from "../App";

interface SampleVerdict {
  id: string;
  label: string;
  title: string;
  verdict: "Clickbait" | "Borderline" | "Legitimate";
  risk: number;
  honesty: number;
  slop: number;
  titleBait: number;
  thumbHype: number;
  mismatch: number;
  promise: string;
  delivery: string;
  spoiler: string;
  timestamp: string;
}

const SAMPLES: SampleVerdict[] = [
  {
    id: "clickbait",
    label: "Clickbait",
    title: "You Won't Believe What This Phone Update BROKE (Delete It NOW!!!)",
    verdict: "Clickbait",
    risk: 82,
    honesty: 2,
    slop: 7,
    titleBait: 91,
    thumbHype: 74,
    mismatch: 66,
    promise: "Implies the update permanently damages phones and should be removed.",
    delivery: "Reports a minor Bluetooth bug affecting a few earbuds, patched in a follow-up.",
    spoiler: "The update only caused temporary Bluetooth disconnects fixed by toggling Bluetooth off and on.",
    timestamp: "4:12",
  },
  {
    id: "sensational",
    label: "Sensational News",
    title: "City Transit Crisis Explained: What Commuters Need to Know Monday",
    verdict: "Borderline",
    risk: 51,
    honesty: 5,
    slop: 4,
    titleBait: 56,
    thumbHype: 44,
    mismatch: 48,
    promise: "Signals a major disruption across the full transit system.",
    delivery: "Covers maintenance on two metro stations adding about 10 minutes to peak trips.",
    spoiler: "Two stations close for signaling upgrades Monday morning; shuttle buses cover the gap.",
    timestamp: "1:54",
  },
  {
    id: "honest",
    label: "Honest Tutorial",
    title: "How SQLite WAL Mode Works (Benchmarks With Concurrent Writers)",
    verdict: "Legitimate",
    risk: 11,
    honesty: 9,
    slop: 2,
    titleBait: 8,
    thumbHype: 14,
    mismatch: 12,
    promise: "Explains write-ahead logging in SQLite and measures write concurrency.",
    delivery: "Walks through WAL checkpoints, busy timeouts, and shows measured insert throughput.",
    spoiler: "Enabling WAL and busy_timeout=5000 lets readers run during writes without lock errors.",
    timestamp: "6:08",
  },
];

const PIPELINE_STAGES = [
  { num: "01", title: "Ingest & Browser Captions", desc: "oEmbed, thumbnails, and signed in-tab captions." },
  { num: "02", title: "Title Models", desc: "18-feature classical ensemble and local RoBERTa." },
  { num: "03", title: "Visual & OCR Check", desc: "Pillow color metrics plus RapidOCR text bait." },
  { num: "04", title: "Alignment, NLI & Slop", desc: "SBERT/TF-IDF match, contradiction check, filler score." },
  { num: "05", title: "Spoiler, Q&A & Audit", desc: "Extractive answer, jump timestamp, optional AI audit." },
];

function samplePillClass(verdict: SampleVerdict["verdict"]): string {
  if (verdict === "Clickbait") return "border-[#EF4444]/40 bg-[#EF4444]/15 text-[#FCA5A5]";
  if (verdict === "Borderline") return "border-dashed border-white/25 bg-white/10 text-[#E4E4E7]";
  return "border-[#34D399]/35 bg-[#34D399]/10 text-[#6EE7B7]";
}

function SampleCard({ sample }: { sample: SampleVerdict }) {
  return (
    <div className={`glass-hero p-5 ${sample.verdict === "Clickbait" ? "verdict-clickbait" : sample.verdict === "Legitimate" ? "verdict-legit" : ""}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="chip border-white/20 bg-white/[0.06] text-[10px] uppercase tracking-[0.12em] text-white/75">
          Sample Demo Preview
        </span>
        <span className={`chip ${samplePillClass(sample.verdict)}`}>{sample.verdict}</span>
      </div>

      <p className="text-[15px] font-semibold leading-snug text-[#F5F5F7]">{sample.title}</p>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <div>
          <p className="text-[11px] text-white/55">Risk</p>
          <p className="num text-3xl font-bold text-[#F5F5F7]">{sample.risk}%</p>
        </div>
        <div className="flex flex-wrap gap-2 pb-1">
          <span className="chip num">Honesty {sample.honesty}/10</span>
          <span className="chip num">AI Slop {sample.slop}/10</span>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {[
          { label: "Title Bait", value: sample.titleBait, color: "#EF4444" },
          { label: "Thumbnail Hype", value: sample.thumbHype, color: "#F5F5F7" },
          { label: "Content Mismatch", value: sample.mismatch, color: "#34D399" },
        ].map((bar) => (
          <div key={bar.label}>
            <div className="mb-1 flex justify-between text-[11px] text-white/60">
              <span>{bar.label}</span>
              <span className="num text-white/85">{bar.value}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${bar.value}%`, background: bar.color }} />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 space-y-1.5 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs leading-relaxed text-white/80">
        <p><span className="font-semibold text-white/55">Promise:</span> {sample.promise}</p>
        <p><span className="font-semibold text-white/55">Delivery:</span> {sample.delivery}</p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs">
        <span className="text-white/80">{sample.spoiler}</span>
        <span className="num shrink-0 rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 text-[11px] font-bold text-[#6EE7B7]">
          Jump {sample.timestamp}
        </span>
      </div>
    </div>
  );
}

export default function Landing({ go }: { go: (v: View) => void }) {
  const [activeSampleId, setActiveSampleId] = useState<string>("clickbait");
  const activeSample = SAMPLES.find((s) => s.id === activeSampleId) ?? SAMPLES[0];

  const benchQuery = useQuery({
    queryKey: ["benchmarks"],
    queryFn: api.benchmarks,
    retry: 0,
    staleTime: 60_000,
  });

  const liveEv = benchQuery.data;
  const ev = liveEv ?? BENCHMARK_SNAPSHOT;
  const bestClassical = ev.models[ev.best_model];
  const robertaAdv = ev.adversarial_benchmark_20?.roberta_transformer;

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-16 px-4 pt-8 pb-10 sm:px-5 sm:pt-12">
      {/* Hero */}
      <section className="grid items-center gap-8 lg:grid-cols-[1.05fr_0.95fr]" aria-labelledby="hero-heading">
        <div>
          <p className="chip mb-4 border-white/15 bg-white/[0.05] text-[11px] text-white/75">
            Local-first clickbait &amp; media integrity
          </p>
          <h1 id="hero-heading" className="text-4xl font-extrabold tracking-tight text-[#F5F5F7] sm:text-5xl sm:leading-[1.08]">
            Know before you press play.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-white/65">
            BaitLens checks YouTube titles, thumbnails, and transcripts together to score hype, pull the actual answer, and flag missing evidence honestly.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => go("analyze")} className="btn-primary px-5 py-3 text-sm">
              Launch Analyzer <ArrowRight size={15} />
            </button>
            <a href="#extension" className="btn-ghost px-5 py-3 text-sm">
              See How It Works
            </a>
          </div>
          <p className="mt-4 text-xs text-white/55">
            Runs offline on CPU/MPS. No API key required for core scoring.
          </p>
        </div>

        <SampleCard sample={SAMPLES[0]} />
      </section>

      {/* Interactive Sample Verdict Walkthrough */}
      <section className="space-y-5" aria-labelledby="walkthrough-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/55">Interactive Preview</p>
            <h2 id="walkthrough-heading" className="mt-1 text-2xl font-bold tracking-tight text-[#F5F5F7]">
              Compare how verdicts change
            </h2>
          </div>
          <div className="inline-flex flex-wrap rounded-full border border-white/10 bg-white/[0.04] p-1" role="tablist" aria-label="Sample verdicts">
            {SAMPLES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={s.id === activeSampleId}
                onClick={() => setActiveSampleId(s.id)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
                  s.id === activeSampleId ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="max-w-3xl">
          <SampleCard sample={activeSample} />
        </div>
      </section>

      {/* 5-Stage Pipeline Strip */}
      <section className="space-y-4" aria-labelledby="pipeline-heading">
        <h2 id="pipeline-heading" className="text-lg font-bold text-[#F5F5F7]">
          Five-stage multimodal pipeline
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {PIPELINE_STAGES.map((stage) => (
            <div key={stage.num} className="surface-subtle p-4">
              <p className="num text-[11px] font-bold tracking-[0.14em] text-white/55">{stage.num}</p>
              <h3 className="mt-1.5 text-sm font-bold text-[#F5F5F7]">{stage.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-white/60">{stage.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Chrome MV3 Extension Showcase */}
      <ExtensionShowcase />

      {/* Verified Benchmark Strip */}
      <section className="glass space-y-4 p-6" aria-labelledby="bench-strip-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="bench-strip-heading" className="text-lg font-bold text-[#F5F5F7]">
              Verified evaluation metrics
            </h2>
            <p className="text-xs text-white/55">
              Source: <code className="text-white/80">evaluation_report.json</code>{" "}
              {liveEv ? "(live API)" : "(Bundled Benchmark Snapshot)"}
            </p>
          </div>
          <button type="button" onClick={() => go("benchmarks")} className="btn-ghost py-1.5 text-xs">
            Open Benchmarks <ArrowRight size={13} />
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[11px] text-white/55">Dataset size</p>
            <p className="num mt-1 text-2xl font-bold text-[#F5F5F7]">{ev.dataset.n.toLocaleString()}</p>
            <p className="mt-0.5 text-[11px] text-white/55">5-fold CV, seed {ev.dataset.seed}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[11px] text-white/55">Best classical ({ev.best_model})</p>
            <p className="num mt-1 text-2xl font-bold text-[#F5F5F7]">
              {bestClassical ? bestClassical.f1.toFixed(4) : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-white/55">
              Held-out F1 · AUC {bestClassical ? bestClassical.roc_auc.toFixed(4) : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[11px] text-white/55">RoBERTa-Local</p>
            <p className="num mt-1 text-2xl font-bold text-[#F5F5F7]">
              {ev.transformer_test_split?.f1 ? ev.transformer_test_split.f1.toFixed(4) : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-white/55">
              Adversarial-20: {robertaAdv ? `${robertaAdv.accuracy_20}/20` : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[11px] text-white/55">Runtime profiles</p>
            <p className="mt-1 text-lg font-bold text-[#F5F5F7]">Full / Lite 512 MB</p>
            <p className="mt-0.5 text-[11px] text-white/55">DL stack isolated from lite</p>
          </div>
        </div>
      </section>

      {/* Ecosystem Summary & Footer */}
      <footer className="space-y-6 border-t border-white/10 pt-8">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="surface-subtle p-4">
            <Globe size={17} className="text-[#E4E4E7]" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-bold text-[#F5F5F7]">Web Workbench</h3>
            <p className="mt-1 text-xs leading-relaxed text-white/60">
              Analyze, Compare Lab, Channel Credibility Tracker, History analytics, Benchmarks, and Printable Evidence Cards.
            </p>
          </div>
          <div className="surface-subtle p-4">
            <Chrome size={17} className="text-[#E4E4E7]" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-bold text-[#F5F5F7]">Chrome MV3 Extension</h3>
            <p className="mt-1 text-xs leading-relaxed text-white/60">
              Feed cleaner, in-tab caption bridge, and fullscreen-safe #movie_player verdict and Q&amp;A drawer.
            </p>
          </div>
          <div className="surface-subtle p-4">
            <Smartphone size={17} className="text-[#E4E4E7]" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-bold text-[#F5F5F7]">Capacitor Android APK</h3>
            <p className="mt-1 text-xs leading-relaxed text-white/60">
              Native Share Intent receives YouTube links directly from the YouTube app and scans them automatically.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-white/55">
          <p>
            BaitLens uses open-source models and public research datasets including{" "}
            <code className="text-white/75">christinacdl/clickbait_detection_dataset</code> and{" "}
            <code className="text-white/75">ENTUM-AI/roberta-clickbait-classifier</code>.
          </p>
          <div className="flex flex-wrap gap-4">
            <button type="button" onClick={() => go("analyze")} className="hover:text-white">Analyze</button>
            <button type="button" onClick={() => go("channels")} className="hover:text-white">Channels</button>
            <button type="button" onClick={() => go("benchmarks")} className="hover:text-white">Benchmarks</button>
            <button type="button" onClick={() => go("report")} className="hover:text-white">Report</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
