import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Pin, RefreshCw, Search } from "lucide-react";
import { api } from "../api/client";
import { OfflineApiCard, VerdictPill } from "../components/shared";
import { loadWatchlist, toggleWatchlistChannel } from "../lib/collections";
import { useAuth } from "../context/AuthContext";

function gradeClass(grade: "A" | "B" | "C" | "D" | "F"): string {
  if (grade === "A" || grade === "B") return "border-[#34D399]/35 bg-[#34D399]/10 text-[#6EE7B7]";
  if (grade === "C") return "border-white/25 bg-white/10 text-[#E4E4E7]";
  return "border-[#EF4444]/40 bg-[#EF4444]/15 text-[#FCA5A5]";
}

export default function Channels({ onRescanUrl }: { onRescanUrl: (url: string) => void }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "guest";
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [watchlist, setWatchlist] = useState<string[]>(() => loadWatchlist(uid));
  const [onlyPinned, setOnlyPinned] = useState(false);

  const q = useQuery({
    queryKey: ["channels-summary"],
    queryFn: () => api.channelsSummary(100),
  });

  const pinnedSet = useMemo(() => new Set(watchlist.map((w) => w.toLowerCase())), [watchlist]);

  const filtered = useMemo(() => {
    const raw = q.data?.channels ?? [];
    const term = search.trim().toLowerCase();
    return raw
      .filter((c) => {
        if (onlyPinned && !pinnedSet.has(c.channel_name.toLowerCase())) return false;
        if (term && !c.channel_name.toLowerCase().includes(term)) return false;
        return true;
      })
      .sort((a, b) => {
        const ap = pinnedSet.has(a.channel_name.toLowerCase()) ? 1 : 0;
        const bp = pinnedSet.has(b.channel_name.toLowerCase()) ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return b.videos_scanned - a.videos_scanned;
      });
  }, [q.data, search, onlyPinned, pinnedSet]);

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pt-6 sm:px-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F5F5F7]">Channel Credibility Tracker</h1>
          <p className="mt-1 text-sm text-white/55">
            SQLite aggregation across scanned creators and news desks.
          </p>
        </div>
        {q.data && (
          <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/65">
            {q.data.grading_formula}
          </p>
        )}
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-72">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
          <input
            className="input pl-9"
            placeholder="Search channels…"
            aria-label="Search channels"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button
          type="button"
          aria-pressed={onlyPinned}
          onClick={() => setOnlyPinned((p) => !p)}
          className={`chip ${onlyPinned ? "tab-frosted" : "hover:bg-white/10"}`}
        >
          <Pin size={12} /> Watchlist ({watchlist.length})
        </button>
      </div>

      {q.isError && <OfflineApiCard onRetry={() => void q.refetch()} />}
      {q.isLoading && <p className="text-sm text-white/55">Loading channel summaries…</p>}

      {!q.isLoading && !q.isError && filtered.length === 0 && (
        <div className="surface-subtle p-6 text-center text-sm text-white/60">
          No matching channels yet. Scan YouTube videos or headlines to build credibility profiles.
        </div>
      )}

      <div className="space-y-3">
        {filtered.map((ch) => {
          const isPinned = pinnedSet.has(ch.channel_name.toLowerCase());
          const isOpen = Boolean(expanded[ch.channel_name]);
          return (
            <article key={ch.channel_name} className="surface-subtle p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={`chip num px-3 py-1 text-sm font-extrabold ${gradeClass(ch.credibility_grade)}`}>
                    {ch.credibility_grade}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-bold text-[#F5F5F7]">{ch.channel_name}</h2>
                    <p className="text-xs text-white/55">
                      <span className="num">{ch.videos_scanned}</span> scanned · avg risk{" "}
                      <span className="num">{ch.avg_risk_score.toFixed(1)}%</span> · clickbait{" "}
                      <span className="num">{Math.round(ch.clickbait_rate * 100)}%</span> ({ch.clickbait_count})
                      {ch.avg_slop_score != null ? ` · avg slop ${ch.avg_slop_score.toFixed(1)}/10` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={isPinned}
                    onClick={() => setWatchlist(toggleWatchlistChannel(ch.channel_name, uid))}
                    className={`chip ${isPinned ? "tab-frosted" : "hover:bg-white/10"}`}
                  >
                    <Pin size={12} /> {isPinned ? "Pinned" : "Pin"}
                  </button>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpanded((prev) => ({ ...prev, [ch.channel_name]: !prev[ch.channel_name] }))
                    }
                    className="btn-ghost py-1.5 text-xs"
                  >
                    Videos
                    <ChevronDown size={14} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                  {ch.recent_videos.map((v) => {
                    const canRescan = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)/i.test(v.source);
                    return (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-white/90">{v.headline}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="num font-bold text-[#F5F5F7]">{v.risk_score}%</span>
                            <VerdictPill verdict={v.verdict} />
                            {v.ai_slop_score_10 != null && (
                              <span className="text-white/55">Slop {v.ai_slop_score_10.toFixed(1)}/10</span>
                            )}
                          </div>
                        </div>
                        {canRescan && (
                          <button
                            type="button"
                            onClick={() => onRescanUrl(v.source)}
                            className="btn-ghost py-1 text-[11px]"
                          >
                            <RefreshCw size={12} /> Re-scan
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
