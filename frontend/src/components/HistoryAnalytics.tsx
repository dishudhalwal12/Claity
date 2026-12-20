import { useMemo } from "react";
import type { ScanRecord } from "../types";

export default function HistoryAnalytics({ scans }: { scans: ScanRecord[] }) {
  const stats = useMemo(() => {
    const total = scans.length;
    const clickbaitCount = scans.filter((s) => s.verdict === "Clickbait").length;
    const borderlineCount = scans.filter((s) => s.verdict === "Borderline").length;
    const legitCount = scans.filter((s) => s.verdict === "Legitimate").length;
    const unverifiedCount = scans.filter((s) => s.verdict === "Unverified").length;
    const clickbaitRate = total ? (clickbaitCount / total) * 100 : 0;

    const fullHonestyValues: number[] = [];
    const fullSlopValues: number[] = [];
    const bins = [0, 0, 0, 0, 0]; // 0-19, 20-39, 40-59, 60-79, 80-100
    const tacticCounts = new Map<string, number>();

    for (const s of scans) {
      const risk = Math.max(0, Math.min(100, Number(s.risk_score || 0)));
      const idx = Math.min(4, Math.floor(risk / 20));
      bins[idx] += 1;

      const tactic = (s.tactic || "Unclassified").trim();
      tacticCounts.set(tactic, (tacticCounts.get(tactic) ?? 0) + 1);

      const extra = s.extra ?? {};
      const evStatus = extra.evidence_status;
      if (evStatus !== "packaging_only" && s.verdict !== "Unverified") {
        fullHonestyValues.push(Math.max(1, Math.min(10, Math.round((100 - risk) / 10))));
        const slopObj = extra.slop as { slop_padding_score?: unknown } | undefined;
        if (slopObj && typeof slopObj.slop_padding_score === "number") {
          fullSlopValues.push(Math.max(1, Math.min(10, Math.round(slopObj.slop_padding_score / 10))));
        }
      }
    }

    const avgHonesty = fullHonestyValues.length
      ? fullHonestyValues.reduce((a, b) => a + b, 0) / fullHonestyValues.length
      : null;
    const avgSlop = fullSlopValues.length
      ? fullSlopValues.reduce((a, b) => a + b, 0) / fullSlopValues.length
      : null;

    const topTactics = Array.from(tacticCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return {
      total,
      clickbaitCount,
      borderlineCount,
      legitCount,
      unverifiedCount,
      clickbaitRate,
      avgHonesty,
      avgSlop,
      fullSlopCount: fullSlopValues.length,
      bins,
      topTactics,
    };
  }, [scans]);

  if (!stats.total) return null;

  const maxBin = Math.max(1, ...stats.bins);
  const maxTactic = Math.max(1, ...stats.topTactics.map(([, c]) => c));
  const distRows = [
    { label: "Clickbait", count: stats.clickbaitCount, color: "#EF4444" },
    { label: "Borderline", count: stats.borderlineCount, color: "#E4E4E7" },
    { label: "Legitimate", count: stats.legitCount, color: "#34D399" },
    { label: "Unverified", count: stats.unverifiedCount, color: "#71717A" },
  ];

  return (
    <section className="mb-5 space-y-4" aria-label="History analytics dashboard">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface-subtle p-4">
          <p className="text-[11px] font-semibold text-white/55">Total Scans</p>
          <p className="num mt-1 text-2xl font-bold text-[#F5F5F7]">{stats.total}</p>
        </div>
        <div className="surface-subtle p-4">
          <p className="text-[11px] font-semibold text-white/55">Clickbait Rate</p>
          <p className="num mt-1 text-2xl font-bold text-[#FCA5A5]">{stats.clickbaitRate.toFixed(1)}%</p>
        </div>
        <div className="surface-subtle p-4">
          <p className="text-[11px] font-semibold text-white/55">Average Honesty</p>
          <p className="num mt-1 text-2xl font-bold text-[#F5F5F7]">
            {stats.avgHonesty != null ? `${stats.avgHonesty.toFixed(1)}/10` : "N/A"}
          </p>
        </div>
        <div className="surface-subtle p-4">
          <p className="text-[11px] font-semibold text-white/55">Average AI Slop</p>
          <p className="num mt-1 text-2xl font-bold text-[#F5F5F7]">
            {stats.avgSlop != null ? `${stats.avgSlop.toFixed(1)}/10` : "N/A"}
          </p>
          <p className="text-[10px] text-white/50">
            {stats.fullSlopCount} full scan{stats.fullSlopCount === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Verdict Distribution */}
        <div className="surface-subtle p-4">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-white/60">
            Verdict Distribution
          </h3>
          <div className="space-y-2.5">
            {distRows.map((row) => {
              const pct = stats.total ? (row.count / stats.total) * 100 : 0;
              return (
                <div key={row.label}>
                  <div className="mb-1 flex justify-between text-xs text-white/75">
                    <span>{row.label}</span>
                    <span className="num text-white/55">
                      {row.count} ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, background: row.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Risk Score Histogram (SVG) */}
        <div className="surface-subtle p-4">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-white/60">
            Risk Score Histogram
          </h3>
          <svg
            viewBox="0 0 260 110"
            className="h-28 w-full"
            role="img"
            aria-label={`Risk score histogram: ${stats.bins.join(", ")}`}
          >
            {["0–19", "20–39", "40–59", "60–79", "80–100"].map((label, i) => {
              const count = stats.bins[i];
              const h = Math.max(4, (count / maxBin) * 72);
              const x = 14 + i * 48;
              const y = 84 - h;
              const fill = i >= 3 ? "#EF4444" : i === 2 ? "#E4E4E7" : "#34D399";
              return (
                <g key={label}>
                  <rect x={x} y={y} width="32" height={h} rx="5" fill={fill} fillOpacity="0.85" />
                  <text x={x + 16} y={y - 4} textAnchor="middle" fill="#F5F5F7" fontSize="9" fontWeight="700">
                    {count}
                  </text>
                  <text x={x + 16} y="100" textAnchor="middle" fill="#A1A1AA" fontSize="8.5">
                    {label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Top Manipulation Tactics */}
        <div className="surface-subtle p-4">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-white/60">
            Top Manipulation Tactics
          </h3>
          <ul className="space-y-2.5">
            {stats.topTactics.map(([name, count]) => (
              <li key={name}>
                <div className="mb-1 flex justify-between gap-2 text-xs text-white/80">
                  <span className="truncate" title={name}>{name}</span>
                  <span className="num shrink-0 text-white/55">{count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-[#E4E4E7]"
                    style={{ width: `${(count / maxTactic) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
