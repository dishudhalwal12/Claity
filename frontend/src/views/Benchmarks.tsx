import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Download } from "lucide-react";
import { api, downloadSvgAsPng, downloadText } from "../api/client";
import { OfflineApiCard } from "../components/shared";
import type { Evaluation } from "../types";

const COLORS = ["#EF4444", "#E4E4E7", "#34D399", "#A1A1AA", "#71717A"];
type BenchTab = "overview" | "charts" | "errors";
const TABS: { id: BenchTab; label: string }[] = [
  { id: "overview", label: "Overview & Adversarial-20" },
  { id: "charts", label: "Performance Charts" },
  { id: "errors", label: "Error Analysis" },
];

export function ModelTable({ ev }: { ev: Evaluation }) {
  return (
    <div className="h-scroll overflow-auto" role="region" aria-label="Model comparison table, scroll horizontally on small screens"><table className="w-full min-w-[760px]" aria-label="Model comparison">
      <thead><tr><th>Model</th><th>Accuracy</th><th>Precision</th><th>Recall</th><th>F1</th><th>ROC-AUC</th><th>5-Fold CV</th><th>Inference ms</th></tr></thead>
      <tbody>{Object.entries(ev.models).map(([name, m]) => (
        <tr key={name} className={name === ev.best_model ? "bg-white/[0.06]" : ""}>
          <td className="font-semibold text-white">{name}{name === ev.best_model ? <span className="chip ml-2">best</span> : null}</td>
          {[m.accuracy, m.precision, m.recall, m.f1, m.roc_auc].map((v, i) => <td key={i} className="num">{v.toFixed(4)}</td>)}
          <td className="num">{m.cv_mean.toFixed(4)} ± {m.cv_std.toFixed(4)}</td><td className="num">{m.avg_inference_ms.toFixed(3)}</td>
        </tr>))}</tbody></table></div>
  );
}

function ConfusionHeatmap({ ev }: { ev: Evaluation }) {
  const names = Object.keys(ev.models);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {names.map((name) => { const cm = ev.models[name].confusion_matrix; const mx = Math.max(1, ...cm.flat());
        return <div key={name}><p className="mb-1.5 text-[12px] font-semibold text-white/75">{name}</p>
          <div className="grid grid-cols-2 gap-1.5">{cm.flat().map((v, i) => (
            <div key={i} className="grid h-14 place-items-center rounded-xl text-sm font-bold" style={{ background: `rgba(255,255,255,${0.04 + (v / mx) * 0.22})`, color: v / mx > 0.55 ? "#F5F5F7" : "rgba(255,255,255,0.55)" }} title={`${["TN","FP","FN","TP"][i]}: ${v}`}>{v}</div>
          ))}</div>
          <p className="mt-1 text-[10px] text-white/40">TN · FP / FN · TP</p></div>; })}
    </div>
  );
}

export default function Benchmarks() {
  const q = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const [tab, setTab] = useState<BenchTab>("overview");
  const ev = q.data;
  const f1Data = useMemo(() => ev ? Object.entries(ev.models).map(([name, m]) => ({ name, f1: m.f1, roc: m.roc_auc, cv: m.cv_mean })) : [], [ev]);
  const f1MinDomain = useMemo(() => {
    if (!f1Data.length) return 0.8;
    const minVal = Math.min(...f1Data.flatMap((d) => [d.f1, d.roc, d.cv]));
    return Math.max(0, Math.min(0.8, Math.floor(minVal * 20) / 20 - 0.05));
  }, [f1Data]);
  const featData = useMemo(() => ev ? [...ev.top_features].reverse().map((f) => ({ term: f.term.length > 14 ? f.term.slice(0, 14) + "…" : f.term, fullTerm: f.term, w: Math.abs(f.weight), orig: f.weight })) : [], [ev]);
  const tacticData = useMemo(() => ev ? Object.entries(ev.tactic_breakdown).map(([tactic, v]) => ({ tactic, count: v.count, avg: v.avg_bait_prob })) : [], [ev]);
  const dlCsv = () => { if (!ev) return; const lines = ["model,accuracy,precision,recall,f1,roc_auc,cv_mean,cv_std,avg_inference_ms", ...Object.entries(ev.models).map(([n, m]) => [n, m.accuracy, m.precision, m.recall, m.f1, m.roc_auc, m.cv_mean, m.cv_std, m.avg_inference_ms].join(","))]; downloadText("baitlens-benchmarks.csv", lines.join("\n"), "text/csv"); };
  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pt-6 sm:px-5">
      <h1 className="text-2xl font-bold">ML Benchmarks &amp; Explainability</h1>
      <p className="mb-4 text-sm text-white/55">Live <code className="text-white">evaluation_report.json</code> — official test split, 5-fold CV, seed 42.{ev ? <> Best classical: <b className="text-white">{ev.best_model}</b> · dataset n={ev.dataset.n} (clickbait {ev.dataset.clickbait} / genuine {ev.dataset.genuine}) · {ev.dataset.spoiler_pairs} spoiler pairs.</> : ""}</p>
      {q.isError && <div className="mb-4"><OfflineApiCard onRetry={() => void q.refetch()} /></div>}
      {q.isLoading && (
        <div className="surface-subtle space-y-3 p-5" role="status" aria-label="Loading benchmarks">
          <div className="shimmer h-4 w-1/3 rounded" />
          <div className="shimmer h-24 w-full rounded-xl" />
          <div className="shimmer h-24 w-full rounded-xl" />
          <p className="text-sm text-white/55">Loading benchmarks…</p>
        </div>
      )}
      {ev?.note && <div className="glass mb-4 p-4 text-sm">{ev.note}</div>}
      {ev && <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Benchmark sections">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`rounded-full border px-4 py-2 text-[13px] font-semibold ${tab === t.id ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"}`}>{t.label}</button>
            ))}
          </div>
          <button type="button" className="btn-ghost" onClick={dlCsv}><Download size={13} />CSV</button>
        </div>

        {tab === "overview" && <>
          <section className="glass mb-6 p-5">
            <h3 className="mb-3 text-sm font-semibold">Model comparison</h3>
            <ModelTable ev={ev} />
          </section>
          {ev.adversarial_benchmark_20 && (
            <section className="glass mb-6 p-5"><h3 className="mb-3 text-sm font-semibold">Adversarial-20 YouTube benchmark (fixed audit set)</h3>
              <div className="h-scroll overflow-auto"><table className="w-full min-w-[560px]"><thead><tr><th>Model</th><th>Accuracy /20</th><th>Indian/Hinglish /5</th><th>FP</th><th>FN</th></tr></thead>
              <tbody>{Object.entries(ev.adversarial_benchmark_20).map(([n, s]) => (
                <tr key={n}><td className="font-semibold text-white">{n}</td><td className="num">{s.accuracy_20}</td><td className="num">{s.indian_correct}/{s.indian_n}</td><td className="num">{s.fp.join(", ") || "—"}</td><td className="num">{s.fn.join(", ") || "—"}</td></tr>
              ))}</tbody></table></div>
              {ev.transformer_test_split?.status === "ok" && <p className="mt-2 text-[12px] text-white/50">RoBERTa official test split: accuracy {ev.transformer_test_split.accuracy} · F1 {ev.transformer_test_split.f1} · ROC-AUC {ev.transformer_test_split.roc_auc}</p>}
            </section>
          )}
        </>}

        {tab === "charts" && <div className="grid gap-6 lg:grid-cols-2">
          <section className="glass p-5" id="roc-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">ROC curves</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("roc-chart", "baitlens-roc.png")}><Download size={13} />PNG</button></div>
            <ResponsiveContainer width="100%" height={260}><LineChart>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" /><XAxis dataKey="fpr" type="number" domain={[0, 1]} tick={{ fill: "#A1A1AA", fontSize: 11 }} label={{ value: "FPR", fill: "#A1A1AA", position: "insideBottom", offset: -2 }} />
              <YAxis domain={[0, 1]} tick={{ fill: "#A1A1AA", fontSize: 11 }} /><Tooltip contentStyle={{ background: "#101014", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {Object.keys(ev.roc_curves).map((n, i) => {
                const c = ev.roc_curves[n];
                const pts = c.fpr.map((fpr, idx) => ({ fpr, [n]: c.tpr[idx] ?? 0 }));
                return <Line key={n} data={pts} dataKey={n} stroke={COLORS[i % COLORS.length]} dot={false} strokeWidth={2} />;
              })}
            </LineChart></ResponsiveContainer></section>
          <section className="glass p-5" id="f1-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">F1 · ROC-AUC · CV by model</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("f1-chart", "baitlens-f1.png")}><Download size={13} />PNG</button></div>
            <ResponsiveContainer width="100%" height={250}><BarChart data={f1Data}>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" /><XAxis dataKey="name" tick={{ fill: "#A1A1AA", fontSize: 10 }} interval={0} angle={-18} textAnchor="end" height={55} />
              <YAxis domain={[f1MinDomain, 1]} tick={{ fill: "#A1A1AA", fontSize: 11 }} /><Tooltip contentStyle={{ background: "#101014", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="f1" name="F1" fill="#EF4444" radius={[6, 6, 0, 0]} /><Bar dataKey="roc" name="ROC-AUC" fill="#34D399" radius={[6, 6, 0, 0]} /><Bar dataKey="cv" name="CV mean" fill="#A1A1AA" radius={[6, 6, 0, 0]} />
            </BarChart></ResponsiveContainer></section>
          <section className="glass p-5 lg:col-span-2" id="feat-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">Top 15 feature importances</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("feat-chart", "baitlens-features.png")}><Download size={13} />PNG</button></div>
            <ResponsiveContainer width="100%" height={290}><BarChart data={featData} layout="vertical" margin={{ left: 64, right: 12 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" /><XAxis type="number" tick={{ fill: "#A1A1AA", fontSize: 11 }} /><YAxis type="category" dataKey="term" tick={{ fill: "#E4E4E7", fontSize: 9 }} width={62} />
              <Tooltip contentStyle={{ background: "#101014", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12 }} formatter={(value: number, _name: string, item: { payload?: { fullTerm?: string } }) => [value, item?.payload?.fullTerm ?? "|weight|"]} />
              <Bar dataKey="w" name="|weight|" fill="#E4E4E7" radius={[0, 6, 6, 0]} />
            </BarChart></ResponsiveContainer></section>
        </div>}

        {tab === "errors" && <>
          <section className="glass mb-6 p-5" id="cm-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">Confusion matrices</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("cm-chart", "baitlens-confusion-matrices.png")}><Download size={13} />PNG</button></div><ConfusionHeatmap ev={ev} /></section>
          <section className="glass p-5"><h3 className="mb-3 text-sm font-semibold">Tactic / category breakdown</h3>
            <div className="h-scroll overflow-auto"><table className="w-full min-w-[480px]"><thead><tr><th>Group</th><th>Count (test)</th><th>Mean bait prob.</th><th>Clickbait share</th></tr></thead>
              <tbody>{tacticData.map((t) => <tr key={t.tactic}><td>{t.tactic}</td><td className="num">{t.count}</td><td className="num">{(ev.tactic_breakdown[t.tactic].avg_bait_prob).toFixed(3)}</td><td className="num">{(ev.tactic_breakdown[t.tactic].clickbait_share * 100).toFixed(1)}%</td></tr>)}</tbody></table></div>
          </section>
        </>}
      </>}
    </div>
  );
}
