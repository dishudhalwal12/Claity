import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Download } from "lucide-react";
import { api, downloadSvgAsPng, downloadText } from "../api/client";
import { ErrorBox } from "../components/shared";
import type { Evaluation } from "../types";

const COLORS = ["#FF5A4E", "#7C74FF", "#5CE1E6", "#B9B8FF", "#FFC24E"];

export function ModelTable({ ev }: { ev: Evaluation }) {
  return (
    <div className="overflow-auto"><table className="w-full min-w-[760px]" aria-label="Model comparison">
      <thead><tr><th>Model</th><th>Accuracy</th><th>Precision</th><th>Recall</th><th>F1</th><th>ROC-AUC</th><th>5-Fold CV</th><th>Inference ms</th></tr></thead>
      <tbody>{Object.entries(ev.models).map(([name, m]) => (
        <tr key={name} className={name === ev.best_model ? "bg-[#5CE1E6]/[0.07]" : ""}>
          <td className="font-semibold text-white">{name}{name === ev.best_model ? <span className="chip ml-2 border-[#5CE1E6]/40 text-[#5CE1E6]">best</span> : null}</td>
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
            <div key={i} className="num flex h-14 items-center justify-center rounded-xl text-sm font-bold" style={{ background: `rgba(124,116,255,${0.12 + (v / mx) * 0.75})`, color: v / mx > 0.55 ? "#fff" : "#C9C9FF" }} title={`${["TN","FP","FN","TP"][i]}: ${v}`}>{v}</div>
          ))}</div>
          <p className="mt-1 text-[10px] text-white/40">TN · FP / FN · TP</p></div>; })}
    </div>
  );
}

export default function Benchmarks() {
  const q = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const ev = q.data;
  const rocData = useMemo(() => {
    if (!ev) return [];
    const names = Object.keys(ev.roc_curves);
    const n = Math.max(0, ...names.map((k) => ev.roc_curves[k].fpr.length));
    return Array.from({ length: n }, (_, i) => {
      const row: Record<string, number> = { fpr: ev.roc_curves[names[0]]?.fpr[i] ?? i / Math.max(1, n - 1) };
      names.forEach((k) => { row[k] = ev.roc_curves[k].tpr[i] ?? 0; }); return row;
    });
  }, [ev]);
  const f1Data = useMemo(() => ev ? Object.entries(ev.models).map(([name, m]) => ({ name, f1: m.f1, roc: m.roc_auc, cv: m.cv_mean })) : [], [ev]);
  const featData = useMemo(() => ev ? [...ev.top_features].reverse().map((f) => ({ term: f.term.length > 26 ? f.term.slice(0, 26) + "…" : f.term, w: Math.abs(f.weight), orig: f.weight })) : [], [ev]);
  const tacticData = useMemo(() => ev ? Object.entries(ev.tactic_breakdown).map(([tactic, v]) => ({ tactic, count: v.count, avg: v.avg_bait_prob })) : [], [ev]);
  const dlCsv = () => { if (!ev) return; const lines = ["model,accuracy,precision,recall,f1,roc_auc,cv_mean,cv_std,avg_inference_ms", ...Object.entries(ev.models).map(([n, m]) => [n, m.accuracy, m.precision, m.recall, m.f1, m.roc_auc, m.cv_mean, m.cv_std, m.avg_inference_ms].join(","))]; downloadText("baitlens-benchmarks.csv", lines.join("\n"), "text/csv"); };
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-10 pb-40">
      <h1 className="text-2xl font-bold">ML Benchmarks & Explainability</h1>
      <p className="mb-5 text-sm text-white/55">Live <code className="text-white">evaluation_report.json</code> — stratified 80/20 holdout, 5-fold CV, seed 42.{ev ? <> Best: <b className="text-white">{ev.best_model}</b> · dataset n={ev.dataset.n} (clickbait {ev.dataset.clickbait} / genuine {ev.dataset.genuine}) · {ev.dataset.spoiler_pairs} spoiler pairs.</> : ""}</p>
      <ErrorBox error={q.error} />
      {q.isLoading && <p className="text-white/55">Loading benchmarks…</p>}
      {ev?.note && <div className="glass mb-4 p-4 text-sm text-amber-200">{ev.note}</div>}
      {ev && <>
        <section className="glass mb-6 p-5">
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">Model comparison</h3>
            <span className="flex gap-2"><button className="btn-ghost !py-1.5" onClick={dlCsv}><Download size={13} />CSV</button></span></div>
          <ModelTable ev={ev} />
        </section>
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="glass p-5" id="cm-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">Confusion matrices</h3><button className="btn-ghost !py-1.5" onClick={dlCsv}><Download size={13} />CSV</button></div><ConfusionHeatmap ev={ev} /></section>
          <section className="glass p-5" id="roc-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">ROC curves</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("roc-chart", "baitlens-roc.png")}><Download size={13} />PNG</button></div>
            <ResponsiveContainer width="100%" height={260}><LineChart data={rocData}>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" /><XAxis dataKey="fpr" type="number" domain={[0, 1]} tick={{ fill: "#9a9ab0", fontSize: 11 }} label={{ value: "FPR", fill: "#9a9ab0", position: "insideBottom", offset: -2 }} />
              <YAxis domain={[0, 1]} tick={{ fill: "#9a9ab0", fontSize: 11 }} /><Tooltip contentStyle={{ background: "#14151f", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {Object.keys(ev.roc_curves).map((n, i) => <Line key={n} dataKey={n} stroke={COLORS[i % COLORS.length]} dot={false} strokeWidth={2} />)}
            </LineChart></ResponsiveContainer></section>
          <section className="glass p-5" id="f1-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">F1 · ROC-AUC · CV by model</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("f1-chart", "baitlens-f1.png")}><Download size={13} />PNG</button></div>
            <ResponsiveContainer width="100%" height={250}><BarChart data={f1Data}>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" /><XAxis dataKey="name" tick={{ fill: "#9a9ab0", fontSize: 10 }} interval={0} angle={-18} textAnchor="end" height={55} />
              <YAxis domain={[0.8, 1]} tick={{ fill: "#9a9ab0", fontSize: 11 }} /><Tooltip contentStyle={{ background: "#14151f", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 12 }} /><Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="f1" name="F1" fill="#FF5A4E" radius={[6, 6, 0, 0]} /><Bar dataKey="roc" name="ROC-AUC" fill="#5CE1E6" radius={[6, 6, 0, 0]} /><Bar dataKey="cv" name="CV mean" fill="#7C74FF" radius={[6, 6, 0, 0]} />
            </BarChart></ResponsiveContainer></section>
          <section className="glass p-5" id="feat-chart"><div className="mb-3 flex justify-between"><h3 className="text-sm font-semibold">Top 15 feature importances</h3><button className="btn-ghost !py-1.5" onClick={() => downloadSvgAsPng("feat-chart", "baitlens-features.png")}><Download size={13} />PNG</button></div>
            <ResponsiveContainer width="100%" height={290}><BarChart data={featData} layout="vertical" margin={{ left: 90 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" /><XAxis type="number" tick={{ fill: "#9a9ab0", fontSize: 11 }} /><YAxis type="category" dataKey="term" tick={{ fill: "#cfcfe0", fontSize: 10 }} width={85} />
              <Tooltip contentStyle={{ background: "#14151f", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 12 }} />
              <Bar dataKey="w" name="|weight|" fill="#7C74FF" radius={[0, 6, 6, 0]} />
            </BarChart></ResponsiveContainer></section>
        </div>
        <section className="glass mt-6 p-5"><h3 className="mb-3 text-sm font-semibold">Tactic / category breakdown</h3>
          <div className="overflow-auto"><table className="w-full"><thead><tr><th>Group</th><th>Count (test)</th><th>Mean bait prob.</th><th>Clickbait share</th></tr></thead>
            <tbody>{tacticData.map((t) => <tr key={t.tactic}><td>{t.tactic}</td><td className="num">{t.count}</td><td className="num">{t.avg.toFixed(3)}</td><td className="num">{(ev.tactic_breakdown[t.tactic].clickbait_share * 100).toFixed(1)}%</td></tr>)}</tbody></table></div>
        </section>
      </>}
    </div>
  );
}
