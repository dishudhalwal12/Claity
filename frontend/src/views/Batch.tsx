import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Download, Trash2, Search } from "lucide-react";
import { api, downloadText } from "../api/client";
import { ErrorBox, VerdictPill } from "../components/shared";

export default function Batch() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const scans = useQuery({ queryKey: ["scans", q], queryFn: () => api.scans(q) });
  const batch = useMutation({ mutationFn: (f?: File) => f ? api.batchFile(f) : api.batchDemo(), onSuccess: () => void qc.invalidateQueries({ queryKey: ["scans"] }) });
  const del = useMutation({ mutationFn: (id: number) => api.deleteScan(id), onSuccess: () => void qc.invalidateQueries({ queryKey: ["scans"] }) });
  const b = batch.data;
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-10 pb-40">
      <h1 className="text-2xl font-bold">Batch CSV & History</h1>
      <p className="mb-5 text-sm text-white/55">Upload any CSV with a <code className="text-white">headline</code> column (optional body/source), or load the demo set. Every scan persists to SQLite.</p>
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) batch.mutate(f); }}
        className={`glass mb-5 flex flex-col items-center gap-3 p-8 text-center ${drag ? "border-[#7C74FF]" : ""}`}>
        <FileUp size={32} className="text-white/60" />
        <p className="text-sm text-white/70">Drag & drop a CSV here, or</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn-primary" onClick={() => fileRef.current?.click()}><FileUp size={15} />Upload CSV</button>
          <button className="btn-ghost" disabled={batch.isPending} onClick={() => batch.mutate(undefined)}>Load 50-Headline Demo CSV</button>
          {b && <button className="btn-ghost" onClick={() => downloadText("baitlens-scored.csv", b.scored_csv, "text/csv")}><Download size={15} />Export scored CSV</button>}
        </div>
        <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) batch.mutate(f); }} />
        <ErrorBox error={batch.error} />
      </div>
      {batch.isPending && <p className="mb-4 text-sm text-white/60">Scoring batch…</p>}
      {b && <section className="glass mb-6 p-5">
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[["Rows", b.stats.count], ["Mean risk", `${b.stats.mean_risk}%`], ["Clickbait", b.stats.clickbait], ["Borderline", b.stats.borderline], ["Legitimate", b.stats.legitimate]].map(([k, v]) => (
            <div key={String(k)} className="rounded-xl bg-white/[0.04] p-3 text-center"><p className="num text-xl font-bold">{v}</p><p className="text-[11px] text-white/50">{k}</p></div>
          ))}
        </div>
        <h3 className="mb-2 text-sm font-semibold">Worst offenders</h3>
        <div className="space-y-1.5">{b.stats.worst.map((r, i) => <div key={i} className="flex gap-3 text-[13px]"><span className="num font-bold text-[#FF9D94]">{r.risk_score}%</span><span className="truncate text-white/80">{r.headline}</span></div>)}</div>
        <div className="mt-4 max-h-72 overflow-auto"><table className="w-full"><thead><tr><th>Risk</th><th>Verdict</th><th>Headline</th><th>Tactic</th></tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i}><td className="num font-bold">{r.risk_score}%</td><td><VerdictPill verdict={r.verdict} /></td><td className="max-w-[520px] truncate">{r.headline}</td><td className="text-white/55">{r.tactic}</td></tr>)}</tbody></table></div>
      </section>}
      <section className="glass p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Scan history ({scans.data?.count ?? 0})</h3>
          <label className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
            <input className="input w-64 pl-9" placeholder="Search headlines…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        </div>
        <ErrorBox error={scans.error} />
        <div className="overflow-auto"><table className="w-full min-w-[720px]"><thead><tr><th>Risk</th><th>Verdict</th><th>Headline</th><th>Channel</th><th>Tactic</th><th>Model</th><th></th></tr></thead>
          <tbody>{(scans.data?.scans ?? []).map((s) => (
            <tr key={s.id}><td className="num font-bold">{s.risk_score}%</td><td><VerdictPill verdict={s.verdict} /></td>
              <td className="max-w-[420px] truncate" title={s.headline}>{s.headline}</td><td><span className="chip">{s.channel}</span></td>
              <td className="text-white/55">{s.tactic}</td><td className="text-white/55">{s.model_name}</td>
              <td><button aria-label={`Delete scan ${s.id}`} className="text-white/45 hover:text-[#FF8A80]" onClick={() => del.mutate(s.id)}><Trash2 size={15} /></button></td></tr>
          ))}</tbody></table></div>
        {!scans.isLoading && !scans.data?.scans.length && <p className="py-6 text-center text-sm text-white/45">No scans yet — run the Live Scanner first.</p>}
      </section>
    </div>
  );
}
