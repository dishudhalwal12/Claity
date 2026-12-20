import { useState } from "react";
import { Bookmark, Check, ChevronDown, Copy, Download, Printer, RefreshCw, Sparkles } from "lucide-react";
import type { AiAudit, CollectionName, ScanError, ScanResult } from "../types";
import { api, ApiError } from "../api/client";
import { downloadTextFile, safeExternalUrl } from "../lib/url";
import { COLLECTIONS, saveLocalItem } from "../lib/collections";
import { useOptionalAuth } from "../context/AuthContext";
import { saveCollectionItem, saveScanDoc, type ScanDocInput } from "../lib/userStore";
import TokenHighlighter from "./TokenHighlighter";

export function modelBadge(activeModel: string): string {
  return activeModel === "roberta_transformer" ? "RoBERTa-Local" : humanizeModelName(activeModel);
}

export function transcriptSourceLabel(status?: string): string {
  if (status === "browser_captions") return "Browser Captions";
  if (status === "whisper_audio") return "Whisper Audio";
  if (status === "whisper_fallback") return "Whisper Fallback";
  if (status === "ok") return "Captions";
  return status ?? "unavailable";
}

export function humanizeModelName(name: string): string {
  const map: Record<string, string> = {
    roberta_transformer: "RoBERTa (Local DL)",
    HistGradientBoosting: "Hist. Gradient Boosting",
    "Linear SVM (Calibrated)": "Linear SVM",
    "Logistic Regression": "Logistic Regression",
    "Random Forest": "Random Forest",
  };
  return map[name] ?? name;
}

export function AiAuditPanel({ audit, contradictionsOnly = false }: { audit?: AiAudit | null; contradictionsOnly?: boolean }) {
  if (!audit) return null;
  if (contradictionsOnly) {
    if (!audit.contradictions?.length) return null;
    return (
      <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3" aria-label="Claim vs transcript contradictions">
        <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/50">Claim vs. Transcript</p>
        <ul className="list-disc pl-5 text-[13px] text-white/80">
          {audit.contradictions.map((c, i) => <li key={i}>{c}</li>)}
        </ul>
      </div>
    );
  }
  return (
    <section className="glass p-5" aria-label="AI audit">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} /> Cloud AI Audit</h3>
      <p className="text-[13px] text-white/80">{audit.reasoning}</p>
      {audit.contradictions?.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-[13px] text-white/80">
          {audit.contradictions.map((c, i) => <li key={i}>{c}</li>)}
        </ul>
      )}
      {audit.polished_spoiler && <p className="mt-2 text-[13px] text-white/85">Spoiler: {audit.polished_spoiler}</p>}
      {audit.neutral_title && <p className="mt-1 text-[13px] text-white/60">Neutral title: {audit.neutral_title}</p>}
    </section>
  );
}

export function VerdictPill({ verdict }: { verdict: string }) {
  const cls = verdict === "Clickbait"
    ? "bg-gradient-to-br from-[#EF4444]/25 to-[#B91C1C]/20 text-[#FCA5A5] border-[#EF4444]/40"
    : verdict === "Borderline"
      ? "bg-white/10 text-[#E4E4E7] border-dashed border-white/25"
      : "bg-[#34D399]/10 text-[#6EE7B7] border-[#34D399]/35";
  return <span className={`chip ${cls}`}>{verdict}</span>;
}

export function DiagnosticsBanner({ errors, llmError }: { errors?: ScanError[]; llmError?: string | null }) {
  if ((!errors || errors.length === 0) && !llmError) return null;
  return (
    <div role="alert" data-testid="diagnostics-errors" className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-3">
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#FCA5A5]">Diagnostics / Errors</p>
      {llmError && <p className="text-[13px] leading-relaxed text-[#FCA5A5]">AI: {llmError}</p>}
      {errors && errors.filter((e) => e.error !== llmError).length > 0 && (
        <ul className="list-disc pl-5 text-[12px] leading-relaxed text-[#FCA5A5]/90">
          {errors.filter((e) => e.error !== llmError).map((e, i) => <li key={i}>{e.component}: {e.error}</li>)}
        </ul>
      )}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div role="alert" className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">{msg}</div>;
}

function SlimBar({ label, val, color = "#F5F5F7" }: { label: string; val: number; color?: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-white/55"><span>{label}</span><span className="num text-white/85">{val.toFixed(0)}%</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, Math.max(0, val))}%`, background: color }} /></div>
    </div>
  );
}

/**
 * Shared hero verdict used by Analyze and ShareResult.
 * Verdict header (risk % + pill) is FIRST in the DOM so it stays above the
 * fold on mobile; the thumbnail is a compact strip beside the headline on
 * <sm and a 2-column split on sm+.
 */
export function formatMmSs(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return "0:00";
  const s = Math.max(0, Math.round(sec)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
}

function normKey(s: string): string { return s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); }

function ViewerActionChip({ r }: { r: ScanResult }) {
  if (!r.viewer_action) return null;
  const isSkim = r.viewer_action.startsWith("Skim");
  const label = isSkim && r.payoff_timestamp_sec != null ? `Skim — Jump to ${formatMmSs(r.payoff_timestamp_sec)}` : r.viewer_action;
  const cls = r.viewer_action.startsWith("Skip")
    ? "bg-gradient-to-br from-[#EF4444]/25 to-[#B91C1C]/20 text-[#FCA5A5] border-[#EF4444]/40"
    : r.viewer_action.startsWith("Worth")
      ? "bg-[#34D399]/10 text-[#6EE7B7] border-[#34D399]/35"
      : "bg-white/10 text-[#E4E4E7] border-white/25";
  return <span className={`chip ${cls}`} aria-label="Viewer action">{label}</span>;
}

function TimelineSegmentsStrip({ r }: { r: ScanResult }) {
  const sb = r.timeline_segments;
  if (!sb || !sb.segments?.length) return null;
  const denom = Math.max(...sb.segments.map((s) => s.end), 1);
  const colorFor = (cat: string) => cat === "sponsor" || cat === "filler" ? "rgba(239,68,68,0.65)" : cat === "poi_highlight" ? "#34D399" : "rgba(255,255,255,0.28)";
  return (
    <div className="mt-4">
      <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.07]" role="img" aria-label="Timeline segments">
        {sb.segments.map((s, i) => (
          <span key={i} title={`${s.category} ${formatMmSs(s.start)}–${formatMmSs(s.end)}`} className="absolute top-0 h-full" style={{ left: `${(s.start / denom) * 100}%`, width: `${Math.max(0.6, ((s.end - s.start) / denom) * 100)}%`, background: colorFor(s.category) }} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-white/45">
        <span>Timeline segments: {sb.non_content_seconds.toFixed(0)}s non-content{sb.non_content_pct != null ? ` (${sb.non_content_pct}%)` : ""}</span>
        {safeExternalUrl(sb.highlight_url) && sb.highlight_sec != null && (
          <a href={safeExternalUrl(sb.highlight_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="chip hover:bg-white/10">Skip to Highlight ({formatMmSs(sb.highlight_sec)})</a>
        )}
      </div>
    </div>
  );
}

function buildEvidenceMarkdown(r: ScanResult, displayRisk: number): string {
  const lines = [
    `# BaitLens Evidence Card`,
    ``,
    `- **Title / Headline:** ${r.headline}`,
    `- **Verdict:** ${r.verdict} (${Math.round(displayRisk)}% risk)`,
    `- **Tactic:** ${r.tactic}`,
    `- **Model:** ${modelBadge(r.active_model)}`,
  ];
  if (r.delivery_card?.honesty_score_10 != null) {
    lines.push(`- **Honesty:** ${r.delivery_card.honesty_score_10}/10`);
  }
  if (r.delivery_card?.ai_slop_score_10 != null) {
    lines.push(`- **AI Slop:** ${r.delivery_card.ai_slop_score_10}/10 (${r.delivery_card.ai_slop_label})`);
  }
  if (r.spoiler_answer) {
    lines.push(`- **Spoiler:** ${r.spoiler_answer}`);
  }
  if (r.explanation) {
    lines.push(``, r.explanation);
  }
  return lines.join("\n");
}

export function scanDocFromResult(r: ScanResult, displayRisk: number): ScanDocInput {
  return {
    scanId: String(r.scan_id ?? r.video_id ?? r.headline),
    sourceType: r.video_id ? "youtube" : r.article?.url ? "url" : "headline",
    url: (r.video_id ? `https://youtu.be/${r.video_id}` : r.article?.url) || undefined,
    videoId: r.video_id || undefined,
    title: r.headline,
    channel: r.author ?? "",
    thumbnailUrl: r.thumbnail_url || undefined,
    riskScore: Math.round(displayRisk),
    verdict: r.verdict,
    evidenceStatus: r.evidence_status,
    honestyScore10: r.delivery_card?.honesty_score_10 ?? null,
    aiSlopScore10: r.delivery_card?.ai_slop_score_10 ?? null,
    titleBait: r.multimodal?.title_bait ?? null,
    thumbnailHype: r.multimodal?.thumbnail_exaggeration ?? null,
    contentMismatch: r.multimodal?.content_mismatch ?? null,
    spoiler: r.spoiler_answer,
    payoffTimestampSec: r.payoff_timestamp_sec ?? null,
    neutralRewrite: r.ai_audit?.neutral_title || r.neutral_rewrite || undefined,
  };
}

export function VerdictResultCard({
  r,
  isYoutube,
  riskTestId,
  onSeek,
}: {
  r: ScanResult;
  isYoutube: boolean;
  riskTestId: string;
  onSeek?: (sec: number) => void;
}) {
  const authCtx = useOptionalAuth();
  const user = authCtx?.user ?? null;
  const [neutralOpen, setNeutralOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const displayRisk = isYoutube ? (r.multimodal?.multimodal_misleading_score ?? r.risk_score) : r.risk_score;
  const takeaway = r.ai_audit?.reasoning || r.explanation;
  const neutral = r.ai_audit?.neutral_title || r.neutral_rewrite;
  const heroTint = r.verdict === "Clickbait" ? "verdict-clickbait" : r.verdict === "Legitimate" ? "verdict-legit" : "";
  const metaBits = [modelBadge(r.active_model)];
  if (r.alignment_source) metaBits.push(r.alignment_source === "SBERT" ? "SBERT" : r.alignment_source === "error" ? "Alignment error" : "TF-IDF alignment");
  if (isYoutube) metaBits.push(transcriptSourceLabel(r.transcript_status));
  if (r.transcript_char_count) metaBits.push(`(${r.transcript_char_count} chars)`);
  if (r.model_profile) metaBits.push(r.model_profile === "lite" ? "Lite profile" : "Full profile");
  if (r.alignment_score != null) metaBits.push(`Alignment ${Math.round(r.alignment_score)}%`);

  const saveToCollection = async (collection: CollectionName) => {
    const uid = user?.uid ?? "guest";
    const source = r.video_id ? `https://youtu.be/${r.video_id}` : r.article?.url ?? "";
    const persistCloud = async (): Promise<boolean> => {
      if (!user) return false;
      try {
        await saveScanDoc(user.uid, scanDocFromResult(r, displayRisk));
        await saveCollectionItem(user.uid, {
          scanId: r.scan_id != null ? String(r.scan_id) : null,
          videoId: r.video_id || undefined,
          title: r.headline,
          channel: r.author ?? "",
          riskScore: Math.round(displayRisk),
          verdict: r.verdict,
          collectionName: collection,
        });
        return true;
      } catch (err) {
        setSavedNotice(
          `Cloud save failed: ${err instanceof Error ? err.message : String(err)} — saved locally instead`,
        );
        return false;
      }
    };
    if (user) {
      try {
        await api.savedCreate({
          scan_id: r.scan_id ?? null,
          collection,
          headline: r.headline,
          source,
          channel: r.video_id ? "youtube" : "news",
          risk_score: Math.round(displayRisk),
          verdict: r.verdict,
          payload: { tactic: r.tactic, spoiler_answer: r.spoiler_answer },
        });
        const cloudOk = await persistCloud();
        setSavedNotice(cloudOk ? `Saved to ${collection} · Cloud Synced` : `Saved to ${collection}`);
        setSaveOpen(false);
        return;
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 503)) {
          setSavedNotice(err instanceof Error ? err.message : "Save failed");
          return;
        }
      }
      if (await persistCloud()) {
        setSavedNotice(`Saved to ${collection} · Cloud Synced`);
        setSaveOpen(false);
        return;
      }
    }
    saveLocalItem(uid, collection, r, source);
    if (!savedNotice) setSavedNotice(`Saved to ${collection} (Local browser sync)`);
    setSaveOpen(false);
  };

  const copyMd = async () => {
    try {
      await navigator.clipboard.writeText(buildEvidenceMarkdown(r, displayRisk));
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      setSavedNotice("Clipboard unavailable in this browser context.");
    }
  };

  const safePayoffUrl = safeExternalUrl(r.payoff_url);
  return (
    <section className={`glass-hero ${heroTint} p-5`} aria-label="Verdict">
      <div className="flex flex-wrap items-center gap-3">
        <span className="num text-4xl font-semibold" data-testid={riskTestId}>{Math.round(displayRisk)}%</span>
        <VerdictPill verdict={r.verdict} />
        {r.evidence_status === "packaging_only" && <span className="chip border-white/25 bg-white/[0.07] text-[#E4E4E7]">Unverified — No Captions</span>}
        <ViewerActionChip r={r} />
      </div>
      {isYoutube && r.thumbnail_url ? (
        <div className="mt-3 flex items-start gap-3">
          <img src={r.thumbnail_url} alt="Video thumbnail" className="h-20 w-36 shrink-0 rounded-xl object-cover sm:aspect-video sm:h-auto sm:w-64" />
          <div className="min-w-0 flex-1">
            <p className="break-words text-[15px] font-medium leading-snug">{r.headline}</p>
            {r.author && <p className="mt-0.5 text-[12px] text-white/55">{r.author}</p>}
          </div>
        </div>
      ) : (
        <div className="mt-2 min-w-0">
          <p className="break-words text-[15px] font-medium leading-snug">{r.headline}</p>
          {r.author && <p className="mt-0.5 text-[12px] text-white/55">{r.author}</p>}
        </div>
      )}
      {takeaway && <p className="mt-3 text-[14px] leading-relaxed text-white/85">{takeaway}</p>}
      {((r.errors && r.errors.length > 0) || r.llm_error) && (
        <div className="mt-4"><DiagnosticsBanner errors={r.errors} llmError={r.llm_error} /></div>
      )}
      {r.delivery_card && (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] p-3" data-testid="delivery-card">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip border-white/20 bg-white/[0.07] text-[#E4E4E7]">{r.delivery_card.honesty_score_10 != null ? `Honesty ${r.delivery_card.honesty_score_10}/10` : "Honesty N/A — no transcript"}</span>
            <span className="chip border-white/20 bg-white/[0.07] text-[#E4E4E7]">{r.delivery_card.ai_slop_score_10 != null ? `AI Slop ${r.delivery_card.ai_slop_score_10}/10 · ${r.delivery_card.ai_slop_label}` : `AI Slop N/A · ${r.delivery_card.ai_slop_label || "Needs transcript"}`}</span>
            {r.delivery_card.gap_score != null && <span className="chip border-white/20 bg-white/[0.07] text-[#E4E4E7]">Gap {r.delivery_card.gap_score}</span>}
            {r.delivery_card.verdict_short && <span className="text-[12px] text-white/60">{r.delivery_card.verdict_short}</span>}
          </div>
          {r.delivery_card.promise && (
            <p className="mt-2 text-[13px] leading-relaxed text-white/80"><span className="font-bold text-white/50">Promise:</span> {r.delivery_card.promise}</p>
          )}
          {r.delivery_card.delivery && (
            <p className="mt-1 text-[13px] leading-relaxed text-white/80"><span className="font-bold text-white/50">Delivery:</span> {r.delivery_card.delivery}</p>
          )}
        </div>
      )}
      {r.spoiler_answer && (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/50">Spoiler{r.spoiler_type ? ` · ${r.spoiler_type}` : ""}</p>
          <p className="text-[14px] leading-relaxed text-white/90">{r.spoiler_answer}</p>
          {(r.payoff_url || r.payoff_ratio != null) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {r.payoff_timestamp_sec != null && onSeek ? (
                <button type="button" onClick={() => onSeek(r.payoff_timestamp_sec ?? 0)} className="chip hover:bg-white/10">
                  Jump to {formatMmSs(r.payoff_timestamp_sec)} ↗
                </button>
              ) : (
                safePayoffUrl && r.payoff_timestamp_sec != null && (
                  <a href={safePayoffUrl} target="_blank" rel="noopener noreferrer" className="chip hover:bg-white/10">Jump to {formatMmSs(r.payoff_timestamp_sec)} ↗</a>
                )
              )}
              {r.payoff_ratio != null && <span className="text-[11px] text-white/45">Payoff at {Math.round(r.payoff_ratio * 100)}% into video</span>}
            </div>
          )}
        </div>
      )}
      <div className="mt-3"><AiAuditPanel audit={r.ai_audit} contradictionsOnly /></div>
      {r.community_branding?.community_title && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-white/60">
          <span className="chip border-white/20 bg-white/[0.07] text-[#E4E4E7]">Community Title</span>
          <span className="text-white/85">{r.community_branding.community_title}</span>
          <span className="text-[11px] text-white/40">({r.community_branding.votes} votes · drift {r.community_branding.title_drift_score}%)</span>
        </p>
      )}
      {neutral && normKey(neutral) !== normKey(r.headline) && (
        <div className="mt-3 text-[13px] text-white/60">
          <p>Neutral rewrite: <span className="text-white/85">{neutral}</span></p>
          {(r.ai_audit?.neutral_titles?.length ?? 0) > 1 && (
            <div className="mt-1">
              <button type="button" onClick={() => setNeutralOpen((o) => !o)} aria-expanded={neutralOpen} className="text-[12px] font-semibold text-white/60 hover:text-white">{r.ai_audit?.neutral_titles?.length ?? 0} factual alternatives</button>
              {neutralOpen && (
                <ul className="mt-1 list-disc pl-5 text-white/75">
                  {(r.ai_audit?.neutral_titles ?? []).map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      {isYoutube && (
        <div className="mt-4 grid gap-2.5">
          <SlimBar label="Title Bait" val={r.multimodal?.title_bait ?? r.risk_score} color="#EF4444" />
          {r.multimodal?.thumbnail_exaggeration != null
            ? <SlimBar label="Thumbnail Hype" val={r.multimodal.thumbnail_exaggeration} />
            : <p className="text-[12px] text-white/55">Thumbnail Hype — N/A</p>}
          {r.multimodal?.content_mismatch != null
            ? <SlimBar label="Content Mismatch" val={r.multimodal.content_mismatch} color="#34D399" />
            : <p className="text-[12px] text-white/55">Content Mismatch — N/A — no transcript</p>}
          {r.slop && <SlimBar label="Fluff / AI Slop" val={r.slop.slop_padding_score} color="#E4E4E7" />}
        </div>
      )}
      <TimelineSegmentsStrip r={r} />
      <div className="no-print mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
        <div className="relative">
          <button type="button" onClick={() => setSaveOpen((o) => !o)} className="chip hover:bg-white/10">
            <Bookmark size={12} /> Save to Collection
          </button>
          {saveOpen && (
            <div className="glass-hero absolute left-0 bottom-full z-30 mb-1.5 w-44 p-1.5">
              {COLLECTIONS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => void saveToCollection(col)}
                  className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-white/85 hover:bg-white/10"
                >
                  {col}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" onClick={() => void copyMd()} className="chip hover:bg-white/10">
          {copiedMd ? <Check size={12} /> : <Copy size={12} />} {copiedMd ? "Copied Markdown" : "Copy Markdown"}
        </button>
        <button
          type="button"
          onClick={() => downloadTextFile("baitlens-evidence.json", JSON.stringify(r, null, 2), "application/json")}
          className="chip hover:bg-white/10"
        >
          <Download size={12} /> JSON Evidence
        </button>
        <button type="button" onClick={() => window.print()} className="chip hover:bg-white/10">
          <Printer size={12} /> Print / PDF
        </button>
      </div>
      {savedNotice && <p className="mt-2 text-xs text-[#6EE7B7]" role="status">{savedNotice}</p>}
      <p className="mt-3 text-[12px] leading-relaxed text-white/55">{metaBits.join(" · ")}</p>
    </section>
  );
}

/** Collapsed-by-default evidence drawer shared by Analyze and ShareResult. */
export function TechnicalEvidenceDrawer({ r, isYoutube, title = "Technical Details & Model Evidence", defaultOpen = false }: { r: ScanResult; isYoutube: boolean; title?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const comparisons = Object.entries(r.model_comparison ?? {});
  return (
    <section className="surface-subtle p-5">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between text-sm font-semibold">
        {title}
        <ChevronDown size={16} className={`shrink-0 text-white/50 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-4 space-y-5">
          <div>
            <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Linguistic Subscores</h4>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <SlimBar label="Baitness" val={r.subscores.baitness * 10} />
              <SlimBar label="Curiosity Gap" val={r.subscores.curiosity_gap * 10} />
              <SlimBar label="Sensationalism" val={r.subscores.sensationalism * 10} />
              <SlimBar label="Informativeness" val={r.subscores.informativeness * 10} color="#34D399" />
            </div>
          </div>
          <div>
            <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Token Highlights</h4>
            <TokenHighlighter tokens={r.tokens} />
          </div>
          {comparisons.length > 0 && (
            <div>
              <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Model Comparison</h4>
              <div className="space-y-2.5">
                {comparisons.map(([name, p]) => (
                  <div key={name} className="flex flex-col gap-1.5 text-[12px] sm:flex-row sm:items-center sm:gap-3">
                    <div className="flex items-center justify-between gap-3 sm:contents">
                      <span className={`sm:w-44 sm:shrink-0 ${name === r.active_model ? "font-bold text-white" : "text-white/60"}`}>{humanizeModelName(name)}{name === r.active_model ? " ●" : ""}</span>
                      <span className="num shrink-0 text-right sm:order-3 sm:w-10">{Math.round(p * 100)}%</span>
                    </div>
                    <span className="block h-1.5 overflow-hidden rounded-full bg-white/10 sm:order-2 sm:flex-1"><span className="block h-full rounded-full bg-white/80" style={{ width: `${Math.round(p * 100)}%` }} /></span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {r.nli && (
            <div>
              <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Offline NLI Fact-Check</h4>
              <div className="grid gap-2.5">
                <SlimBar label="Entailment" val={r.nli.entailment * 100} color="#34D399" />
                <SlimBar label="Neutral" val={r.nli.neutral * 100} />
                <SlimBar label="Contradiction" val={r.nli.contradiction * 100} color="#EF4444" />
              </div>
              <p className="mt-2 text-[12px] text-white/55">{r.nli.verdict_label} — local cross-encoder, no cloud key.</p>
              {r.nli.status === "error" && r.nli.error && <p className="mt-1 text-[12px] text-[#FCA5A5]">{r.nli.error}</p>}
            </div>
          )}
          {r.thumbnail_ocr?.status === "error" && r.thumbnail_ocr.error && (
            <div>
              <h4 className="mb-1 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Thumbnail OCR (local)</h4>
              <p className="text-[12px] text-[#FCA5A5]">{r.thumbnail_ocr.error}</p>
            </div>
          )}
          {r.thumbnail_ocr?.thumbnail_text && (
            <div>
              <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Thumbnail OCR (local)</h4>
              <p className="text-[13px] leading-relaxed text-white/80">“{r.thumbnail_ocr.thumbnail_text}”</p>
              {r.thumbnail_ocr.thumbnail_text_bait_score != null && (
                <p className="mt-1 text-[12px] text-white/50">Thumbnail-text bait score: <span className="num text-white/85">{r.thumbnail_ocr.thumbnail_text_bait_score.toFixed(1)}%</span></p>
              )}
            </div>
          )}
          {r.channel_track_record && (
            <div>
              <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Channel Track Record</h4>
              <p className="text-[13px] text-white/80">{r.channel_track_record.clickbait_count} of {r.channel_track_record.sample_size} recent uploads flagged · avg {r.channel_track_record.avg_risk_score}% risk</p>
              {r.channel_track_record.recent_titles.length > 0 && (
                <details className="mt-2">
                  <summary className="text-[12px] font-semibold text-white/60">Recent titles</summary>
                  <ul className="mt-1.5 space-y-1 text-[12px] text-white/60">
                    {r.channel_track_record.recent_titles.map((t, i) => (
                      <li key={i}><span className="num text-white/85">{t.risk_score}%</span> · {t.verdict} — {t.title}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          {isYoutube && r.visual && (
            <div>
              <h4 className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Pillow Thumbnail Diagnostics</h4>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                {[["Shock palette", r.visual.shock_palette_ratio], ["Saturation", r.visual.mean_saturation], ["Brightness", r.visual.brightness], ["Contrast", r.visual.contrast], ["Edge density", r.visual.edge_density], ["Visual exaggeration (/100)", r.visual.visual_exaggeration_score]].map(([k, v]) => (
                  <div key={String(k)}><p className="text-[11px] text-white/45">{k}</p><p className="num text-lg font-semibold">{typeof v === "number" ? (String(k).startsWith("Visual exaggeration") ? v.toFixed(1) : v.toFixed(3)) : v}</p></div>
                ))}
              </div>
              <p className="mt-3 text-[12px] text-white/50">Saturation histogram (5 bins): {r.visual.saturation_histogram.join(" · ")}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Frosted shimmer skeleton matching the verdict card shape. */
export function VerdictSkeleton({ label = "Analyzing video, transcript & thumbnail…" }: { label?: string }) {
  return (
    <section className="glass-hero space-y-4 p-5" aria-label="Loading">
      <div className="flex items-center gap-3">
        <div className="shimmer h-10 w-20 rounded-lg" />
        <div className="shimmer h-6 w-24 rounded-full" />
      </div>
      <div className="flex items-start gap-3">
        <div className="shimmer h-20 w-36 shrink-0 rounded-xl sm:h-32 sm:w-56" />
        <div className="min-w-0 flex-1 space-y-2 pt-1">
          <div className="shimmer h-4 w-full rounded" />
          <div className="shimmer h-4 w-2/3 rounded" />
          <div className="shimmer h-3 w-1/3 rounded" />
        </div>
      </div>
      <div className="shimmer h-4 w-5/6 rounded" />
      <div className="shimmer h-4 w-3/5 rounded" />
      <p className="pt-1 text-sm text-white/60">{label}</p>
    </section>
  );
}

/** Clean offline / backend-unreachable card with retry. */
export function OfflineApiCard({ onRetry }: { onRetry?: () => void }) {
  return (
    <section className="surface-subtle flex flex-col items-start gap-3 p-5" aria-label="Backend unreachable">
      <p className="text-sm leading-relaxed text-white/70">Backend API unreachable — start BaitLens API to load benchmarks/reports</p>
      {onRetry && (
        <button type="button" className="btn-ghost" onClick={onRetry}><RefreshCw size={14} /> Retry</button>
      )}
    </section>
  );
}
