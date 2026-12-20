import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Download, Trash2, Search } from "lucide-react";
import { api, downloadText } from "../api/client";
import { ErrorBox, VerdictPill } from "../components/shared";
import HistoryAnalytics from "../components/HistoryAnalytics";
import type { BatchRow, ScanRecord } from "../types";

type HistorySort = "newest" | "risk" | "honesty";

function SortToggle({
  sortMode,
  setSortMode,
  includeHonesty = false,
}: {
  sortMode: HistorySort;
  setSortMode: (m: HistorySort) => void;
  includeHonesty?: boolean;
}) {
  return (
    <span className="inline-flex flex-wrap rounded-full border border-white/10 bg-white/[0.04] p-1" role="group" aria-label="Sort order">
      <button
        type="button"
        onClick={() => setSortMode("newest")}
        aria-pressed={sortMode === "newest"}
        className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${
          sortMode === "newest" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
        }`}
      >
        Newest
      </button>
      <button
        type="button"
        onClick={() => setSortMode("risk")}
        aria-pressed={sortMode === "risk"}
        className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${
          sortMode === "risk" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
        }`}
      >
        Highest Risk
      </button>
      {includeHonesty && (
        <button
          type="button"
          onClick={() => setSortMode("honesty")}
          aria-pressed={sortMode === "honesty"}
          className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${
            sortMode === "honesty" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
          }`}
        >
          Lowest Honesty
        </button>
      )}
    </span>
  );
}

function BatchRowCard({ row }: { row: BatchRow }) {
  return (
    <div className="surface-subtle p-4">
      <div className="flex items-center gap-2.5">
        <span className="num text-base font-bold">{row.risk_score}%</span>
        <VerdictPill verdict={row.verdict} />
      </div>
      <p className="mt-2 line-clamp-2 text-sm leading-snug text-white/85">{row.headline}</p>
      <p className="mt-2 text-[12px] text-white/55">{row.tactic}</p>
    </div>
  );
}

function ScanCard({ s, onDelete }: { s: ScanRecord; onDelete: (id: number) => void }) {
  return (
    <div className="surface-subtle p-4">
      <div className="flex items-center gap-2.5">
        <span className="num text-base font-bold">{s.risk_score}%</span>
        <VerdictPill verdict={s.verdict} />
        <button
          type="button"
          aria-label={`Delete scan ${s.id}`}
          className="ml-auto text-white/55 hover:text-[#FCA5A5]"
          onClick={() => onDelete(s.id)}
        >
          <Trash2 size={15} />
        </button>
      </div>
      <p className="mt-2 line-clamp-2 text-sm leading-snug text-white/85" title={s.headline}>
        {s.headline}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
        <span className="chip">{s.channel}</span>
        <span>{s.tactic}</span>
        <span>· {s.model_name}</span>
      </div>
    </div>
  );
}

export default function Batch() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [subTab, setSubTab] = useState<"history" | "batch">("history");
  const [sortMode, setSortMode] = useState<HistorySort>("newest");
  const [verdictFilter, setVerdictFilter] = useState<string>("all");
  const [evidenceFilter, setEvidenceFilter] = useState<"all" | "full" | "packaging_only">("all");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const scans = useQuery({ queryKey: ["scans", debouncedQ], queryFn: () => api.scans(debouncedQ) });
  const batch = useMutation({
    mutationFn: (f?: File) => (f ? api.batchFile(f) : api.batchDemo()),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["scans"] }),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteScan(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["scans"] }),
  });
  const b = batch.data;

  const filteredScans = useMemo(() => {
    const raw = scans.data?.scans ?? [];
    const list = raw.filter((s) => {
      if (verdictFilter !== "all" && s.verdict !== verdictFilter) return false;
      if (evidenceFilter !== "all") {
        const ev = s.extra?.evidence_status;
        if (evidenceFilter === "packaging_only" && ev !== "packaging_only" && s.verdict !== "Unverified") return false;
        if (evidenceFilter === "full" && (ev === "packaging_only" || s.verdict === "Unverified")) return false;
      }
      return true;
    });
    if (sortMode === "risk") return [...list].sort((x, y) => y.risk_score - x.risk_score);
    if (sortMode === "honesty") return [...list].sort((x, y) => y.risk_score - x.risk_score);
    return list;
  }, [scans.data, verdictFilter, evidenceFilter, sortMode]);

  const sortedRows = useMemo(
    () => [...(b?.rows ?? [])].sort((x, y) => (sortMode === "risk" ? y.risk_score - x.risk_score : 0)),
    [b, sortMode],
  );

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pt-6 sm:px-5">
      <h1 className="text-2xl font-bold">History &amp; Batch</h1>
      <p className="mb-4 text-sm text-white/55">
        Every scan persists to SQLite. Upload a CSV with a <code className="text-white">headline</code> column (optional body/source), or load the demo set.
      </p>

      <div className="mb-5 inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1" role="tablist" aria-label="History and batch sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "history"}
          onClick={() => setSubTab("history")}
          className={`rounded-full border px-4 py-2 text-[13px] font-semibold ${
            subTab === "history" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
          }`}
        >
          Scan History ({scans.data?.count ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "batch"}
          onClick={() => setSubTab("batch")}
          className={`rounded-full border px-4 py-2 text-[13px] font-semibold ${
            subTab === "batch" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
          }`}
        >
          Batch CSV
        </button>
      </div>

      {subTab === "history" ? (
        <>
          <HistoryAnalytics scans={scans.data?.scans ?? []} />
          <section className="surface-subtle p-5">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h3 className="text-sm font-semibold">Scan history ({filteredScans.length})</h3>
              <SortToggle sortMode={sortMode} setSortMode={setSortMode} includeHonesty />
              <select
                aria-label="Filter by verdict"
                value={verdictFilter}
                onChange={(e) => setVerdictFilter(e.target.value)}
                className="input w-auto max-w-full py-1.5 text-xs"
              >
                <option value="all">All Verdicts</option>
                <option value="Clickbait">Clickbait</option>
                <option value="Borderline">Borderline</option>
                <option value="Legitimate">Legitimate</option>
                <option value="Unverified">Unverified</option>
              </select>
              <select
                aria-label="Filter by evidence type"
                value={evidenceFilter}
                onChange={(e) => setEvidenceFilter(e.target.value as "all" | "full" | "packaging_only")}
                className="input w-auto max-w-full py-1.5 text-xs"
              >
                <option value="all">All Evidence</option>
                <option value="full">Full Evidence</option>
                <option value="packaging_only">Packaging-Only</option>
              </select>
              <label className="relative w-full sm:ml-auto sm:w-auto">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
                <input
                  className="input w-full pl-9 sm:w-60"
                  placeholder="Search headlines…"
                  aria-label="Search headlines"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </label>
            </div>
            <div className="space-y-2 mb-3">
              <ErrorBox error={scans.error} />
              <ErrorBox error={del.error} />
            </div>
            <div className="space-y-3 md:hidden">
              {filteredScans.map((s) => (
                <ScanCard key={s.id} s={s} onDelete={(id) => del.mutate(id)} />
              ))}
            </div>
            <div className="h-scroll hidden overflow-auto rounded-xl border border-white/10 md:block">
              <table className="w-full min-w-[720px]">
                <thead>
                  <tr>
                    <th>Risk</th>
                    <th>Verdict</th>
                    <th>Headline</th>
                    <th>Channel</th>
                    <th>Tactic</th>
                    <th>Model</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredScans.map((s) => (
                    <tr key={s.id}>
                      <td className="num font-bold">{s.risk_score}%</td>
                      <td>
                        <VerdictPill verdict={s.verdict} />
                      </td>
                      <td className="max-w-[420px] truncate" title={s.headline}>
                        {s.headline}
                      </td>
                      <td>
                        <span className="chip">{s.channel}</span>
                      </td>
                      <td className="text-white/55">{s.tactic}</td>
                      <td className="text-white/55">{s.model_name}</td>
                      <td>
                        <button
                          type="button"
                          aria-label={`Delete scan ${s.id}`}
                          className="text-white/55 hover:text-[#FCA5A5]"
                          onClick={() => del.mutate(s.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!scans.isLoading && !filteredScans.length && (
              <p className="py-6 text-center text-sm text-white/55">No matching scans found.</p>
            )}
          </section>
        </>
      ) : (
        <>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files[0];
              if (f) batch.mutate(f);
            }}
            className={`surface-subtle mb-5 flex flex-col items-center gap-3 p-8 text-center ${
              drag ? "border-white/40 bg-white/[0.06]" : ""
            }`}
          >
            <FileUp size={32} className="text-white/60" />
            <p className="text-sm text-white/70">Drag &amp; drop a CSV here, or</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="btn-primary" onClick={() => fileRef.current?.click()}>
                <FileUp size={15} />
                Upload CSV
              </button>
              <button type="button" className="btn-ghost" disabled={batch.isPending} onClick={() => batch.mutate(undefined)}>
                Load Demo CSV (16 Headlines)
              </button>
              {b && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => downloadText("baitlens-scored.csv", b.scored_csv, "text/csv")}
                >
                  <Download size={15} />
                  Export scored CSV
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) batch.mutate(f);
                e.target.value = "";
              }}
            />
            <ErrorBox error={batch.error} />
          </div>
          {batch.isPending && <p className="mb-4 text-sm text-white/60">Scoring batch…</p>}
          {b && (
            <section className="surface-subtle mb-6 p-5">
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ["Rows", b.stats.count],
                  ["Mean risk", `${b.stats.mean_risk}%`],
                  ["Clickbait", b.stats.clickbait],
                  ["Borderline", b.stats.borderline],
                  ["Legitimate", b.stats.legitimate],
                ].map(([k, v]) => (
                  <div key={String(k)} className="rounded-xl bg-white/[0.04] p-3 text-center">
                    <p className="num text-xl font-bold">{v}</p>
                    <p className="text-[11px] text-white/55">{k}</p>
                  </div>
                ))}
              </div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Results</h3>
                <SortToggle sortMode={sortMode} setSortMode={setSortMode} />
              </div>
              <div className="space-y-3 md:hidden">
                {sortedRows.map((row, i) => (
                  <BatchRowCard key={i} row={row} />
                ))}
              </div>
              <div className="h-scroll hidden max-h-72 overflow-auto rounded-xl border border-white/10 md:block">
                <table className="w-full min-w-[560px]">
                  <thead>
                    <tr>
                      <th>Risk</th>
                      <th>Verdict</th>
                      <th>Headline</th>
                      <th>Tactic</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRows.map((row, i) => (
                      <tr key={i}>
                        <td className="num font-bold">{row.risk_score}%</td>
                        <td>
                          <VerdictPill verdict={row.verdict} />
                        </td>
                        <td className="max-w-[520px] truncate">{row.headline}</td>
                        <td className="text-white/55">{row.tactic}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
