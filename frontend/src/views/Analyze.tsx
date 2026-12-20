import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, GitCompareArrows, Send, Settings2, Type, UploadCloud, Youtube } from "lucide-react";
import { api, getApiMode, HOSTED_UNCONFIGURED_MESSAGE, type LlmConfigInput } from "../api/client";
import { OPEN_BACKEND_PILL_EVENT } from "../components/BackendStatusPill";
import { safeExternalUrl } from "../lib/url";
import { extractYouTubeUrl } from "../share";
import {
  AiAuditPanel,
  ErrorBox,
  DiagnosticsBanner,
  VerdictPill,
  VerdictResultCard,
  TechnicalEvidenceDrawer,
  VerdictSkeleton,
  humanizeModelName,
  scanDocFromResult,
} from "../components/shared";
import { useOptionalAuth } from "../context/AuthContext";
import { loadQaThread, saveQaThread, saveScanDoc, type QaMessage } from "../lib/userStore";
import type { AskResult, ScanResult } from "../types";

const PROVIDER_MODELS: Record<string, readonly string[]> = {
  auto: [],
  opencode_go: ["deepseek-v4.1-flash-fast", "deepseek-v4.1-flash"],
  openrouter: ["deepseek/deepseek-chat", "google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
  google_ai_studio: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-1.5-flash"],
};

interface AskTurn {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly citations?: readonly { readonly timestamp_sec: number; readonly label: string }[];
  readonly source?: string;
  readonly model?: string;
  readonly jumpUrl?: string;
  readonly jumpLabel?: string;
  readonly jumpSec?: number;
}

const QUICK_PROMPTS: readonly string[] = [
  "Is this clickbait?",
  "Spoil the main answer",
  "Key points & timestamps",
  "Any hype or contradictions?",
];

function AskThisVideo({
  videoId,
  url,
  videoTitle,
  onSeek,
  llmConfig,
}: {
  videoId: string;
  url: string;
  videoTitle?: string;
  onSeek?: (sec: number) => void;
  llmConfig?: LlmConfigInput;
}) {
  const authCtx = useOptionalAuth();
  const uid = authCtx?.user?.uid;
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);
  const [lastMeta, setLastMeta] = useState<{ confidence?: number; errors?: AskResult["errors"]; llmError?: string | null }>({});

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    loadQaThread(uid, videoId)
      .then((stored) => {
        if (!cancelled && stored.length > 0) {
          setTurns(stored.map((m) => ({ role: m.role, text: m.text, citations: m.citations, source: m.source, model: m.model })));
        }
      })
      .catch((e: unknown) => {
        // A10: never swallow QA history load failures silently — surface a
        // subtle non-blocking warning; asking still works for this session.
        if (!cancelled) {
          setHistoryWarning(
            `Could not load saved Ask Video history: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [uid, videoId]);

  const persist = async (next: readonly AskTurn[]) => {
    if (!uid) return;
    const messages: QaMessage[] = next.map((t) => ({
      role: t.role,
      text: t.text,
      citations: t.citations,
      source: t.source,
      model: t.model,
      timestamp: Date.now(),
    }));
    try {
      await saveQaThread(uid, { videoId, videoTitle, messages });
    } catch (e) {
      setError(`Thread save failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const ask = async (raw?: string) => {
    const q = (raw ?? question).trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    const history = turns.map((t) => ({ role: t.role, content: t.text }));
    const userTurn: AskTurn = { role: "user", text: q };
    const withUser = [...turns, userTurn];
    setTurns(withUser);
    setQuestion("");
    try {
      const res = await api.askYouTube({
        video_id: videoId,
        url: url || undefined,
        question: q,
        history,
        llm_config: llmConfig,
      });
      const assistant: AskTurn = {
        role: "assistant",
        text: res.answer || "No answer found in the transcript.",
        citations: res.citations,
        source: res.source,
        model: [res.provider_used, res.model_used].filter(Boolean).join(" · ") || undefined,
        jumpUrl: res.jump_url ?? undefined,
        jumpLabel: res.timestamp_label ?? undefined,
        jumpSec: res.timestamp_sec ?? undefined,
      };
      const next = [...withUser, assistant];
      setTurns(next);
      setLastMeta({ confidence: res.confidence, errors: res.errors, llmError: res.llm_error });
      void persist(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setTurns(withUser);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="surface-subtle p-5" aria-label="Ask Video">
      <h4 className="mb-2 text-sm font-semibold">Ask Video</h4>
      {historyWarning && (
        <p className="mb-3 rounded-xl border border-[#FF6B84]/40 bg-[#FF6B84]/10 px-3 py-2 text-[12px] text-[#FF8FA3]" role="alert">
          {historyWarning}
        </p>
      )}
      <div className="mb-3 flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((p) => (
          <button key={p} type="button" className="chip hover:bg-white/10" disabled={loading} onClick={() => void ask(p)}>
            {p}
          </button>
        ))}
      </div>
      <div className="space-y-3" aria-live="polite">
        {turns.map((turn, i) =>
          turn.role === "user" ? (
            <div key={i} className="ml-auto w-fit max-w-[85%] rounded-xl bg-white/10 px-3.5 py-2.5 text-[14px] leading-relaxed text-white/90">
              {turn.text}
            </div>
          ) : (
            <div key={i} className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
              <p className="text-[14px] leading-relaxed text-white/90">{turn.text}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-white/55">
                {turn.model && <span className="tab-frosted rounded-full px-2 py-0.5 text-[11px] font-semibold">{turn.model}</span>}
                {turn.source && <span>· {turn.source}</span>}
                {!turn.citations?.length && turn.jumpUrl && turn.jumpLabel && (
                  onSeek && turn.jumpSec != null ? (
                    <button type="button" className="chip hover:bg-white/10" onClick={() => onSeek(turn.jumpSec ?? 0)}>
                      Jump to {turn.jumpLabel} ↗
                    </button>
                  ) : (
                    <a href={safeExternalUrl(turn.jumpUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="chip hover:bg-white/10">
                      Jump to {turn.jumpLabel} ↗
                    </a>
                  )
                )}
                {(turn.citations ?? []).map((c, ci) =>
                  onSeek ? (
                    <button key={ci} type="button" className="chip num hover:bg-white/10" onClick={() => onSeek(c.timestamp_sec)}>
                      [{c.label}]
                    </button>
                  ) : safeExternalUrl(turn.jumpUrl) ? (
                    <a key={ci} href={safeExternalUrl(turn.jumpUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="chip hover:bg-white/10">
                      [{c.label}]
                    </a>
                  ) : null,
                )}
              </div>
            </div>
          ),
        )}
        {loading && <p className="text-[13px] text-white/55">Searching transcript…</p>}
      </div>
      {error && (
        <div className="mt-3">
          <ErrorBox error={error} />
        </div>
      )}
      {((lastMeta.errors && lastMeta.errors.length > 0) || lastMeta.llmError) && (
        <div className="mt-3">
          <DiagnosticsBanner errors={lastMeta.errors} llmError={lastMeta.llmError} />
        </div>
      )}
      {lastMeta.confidence != null && turns.length > 0 && (
        <p className="num mt-2 text-[12px] text-white/45">Last answer confidence {Math.round(lastMeta.confidence * 100)}%</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          className="input min-w-0 flex-1"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void ask();
          }}
          placeholder="Ask a question or find a moment in this video…"
          aria-label="Ask a question about this video"
        />
        <button type="button" className="btn-ghost" disabled={loading || !question.trim()} onClick={() => void ask()}>
          <Send size={14} /> {loading ? "Searching…" : "Ask"}
        </button>
      </div>
    </section>
  );
}

function PackagingComparisonCard({ r }: { r: ScanResult }) {
  const neutral = r.ai_audit?.neutral_title || r.neutral_rewrite || r.headline;
  const cleanSrc = r.video_id ? `https://i.ytimg.com/vi/${r.video_id}/hq2.jpg` : r.thumbnail_url;
  return (
    <section className="surface-subtle p-5" aria-label="Before and after packaging comparison">
      <h4 className="mb-3 text-sm font-semibold">Packaging, Before &amp; After</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <figure className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <figcaption className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-white/50">Original packaging</figcaption>
          {r.thumbnail_url && <img src={r.thumbnail_url} alt="Original video thumbnail" className="aspect-video w-full rounded-lg object-cover" />}
          <p className="mt-2 text-[14px] font-medium leading-snug text-white/90">{r.headline}</p>
          {r.author && <p className="mt-0.5 text-[12px] text-white/55">{r.author}</p>}
        </figure>
        <figure className="rounded-xl border border-[#34D399]/25 bg-white/[0.03] p-3">
          <figcaption className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6EE7B7]">BaitLens clean frame</figcaption>
          {cleanSrc && <img src={cleanSrc} alt="Clean mid-video frame" className="aspect-video w-full rounded-lg object-cover" />}
          <p className="mt-2 text-[14px] font-medium leading-snug text-white/90">{neutral}</p>
          <p className="mt-0.5 text-[12px] text-white/55">Factual rewrite — no sensational framing</p>
        </figure>
      </div>
    </section>
  );
}

function ClaimAuditPanel({ r }: { r: ScanResult }) {
  const tactics = [r.tactic, r.spoiler_type, r.slop?.label].filter((v): v is string => Boolean(v));
  const bar = (label: string, val: number, color: string) => (
    <div key={label}>
      <div className="mb-1 flex items-center justify-between text-[12px]">
        <span className="text-white/60">{label}</span>
        <span className="num font-semibold text-white/90">{Math.round(val)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, val))}%`, background: color }} />
      </div>
    </div>
  );
  return (
    <section className="surface-subtle space-y-4 p-5" aria-label="Claim and contradiction audit">
      <h4 className="text-sm font-semibold">Claim &amp; Contradiction Audit</h4>
      {r.delivery_card?.promise && (
        <p className="text-[13px] leading-relaxed text-white/85"><span className="font-bold text-white/50">Promise:</span> {r.delivery_card.promise}</p>
      )}
      {r.delivery_card?.delivery && (
        <p className="text-[13px] leading-relaxed text-white/85"><span className="font-bold text-white/50">Delivery:</span> {r.delivery_card.delivery}</p>
      )}
      {r.nli ? (
        <div className="grid gap-2.5">
          {bar("Entailment", r.nli.entailment * 100, "#34D399")}
          {bar("Neutral", r.nli.neutral * 100, "#E4E4E7")}
          {bar("Contradiction", r.nli.contradiction * 100, "#FF2A54")}
          <p className="text-[12px] text-white/55">{r.nli.verdict_label} — local cross-encoder NLI.</p>
        </div>
      ) : (
        <p className="text-[13px] text-white/55">No NLI result for this scan (transcript unavailable).</p>
      )}
      {tactics.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {tactics.map((t) => (
            <span key={t} className="chip border-white/20 bg-white/[0.07] text-[#E4E4E7]">{t}</span>
          ))}
        </div>
      )}
      <AiAuditPanel audit={r.ai_audit} />
    </section>
  );
}

function FeaturesPanel({ r }: { r: ScanResult }) {
  const entries = Object.entries(r.features ?? {})
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 18);
  if (entries.length === 0) return null;
  const maxAbs = Math.max(...entries.map(([, v]) => Math.abs(v)), 0.0001);
  return (
    <section className="surface-subtle p-5" aria-label="Engineered linguistic features">
      <h4 className="mb-3 text-sm font-semibold">18 Engineered Linguistic Features</h4>
      <div className="space-y-2">
        {entries.map(([name, v]) => (
          <div key={name} className="flex items-center gap-3 text-[12px]">
            <span className="w-44 shrink-0 truncate text-white/60" title={name}>{name}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
              <span
                className="block h-full rounded-full"
                style={{ width: `${Math.round((Math.abs(v) / maxAbs) * 100)}%`, background: v < 0 ? "#E4E4E7" : "#FF2A54" }}
              />
            </span>
            <span className="num w-14 shrink-0 text-right font-semibold text-white/85">{v.toFixed(3)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function VisualPanel({ r }: { r: ScanResult }) {
  const v = r.visual;
  const ocr = r.thumbnail_ocr;
  const gauge = (label: string, val: number | null | undefined, pct: number) => (
    <div key={label}>
      <div className="mb-1 flex items-center justify-between text-[12px]">
        <span className="text-white/60">{label}</span>
        <span className="num font-semibold text-white/90">{val == null ? "N/A" : pct.toFixed(0) + "%"}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-[#FF2A54]" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
  return (
    <section className="surface-subtle space-y-4 p-5" aria-label="Visual forensics and OCR">
      <h4 className="text-sm font-semibold">Visual Forensics &amp; OCR</h4>
      {r.thumbnail_url && (
        <img src={r.thumbnail_url} alt="Analyzed thumbnail" className="aspect-video w-full max-w-[420px] rounded-xl object-cover" />
      )}
      {v ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {gauge("Shock palette", v.shock_palette_ratio, v.shock_palette_ratio * 100)}
          {gauge("Saturation", v.mean_saturation, v.mean_saturation * 100)}
          {gauge("Brightness", v.brightness, v.brightness * 100)}
          {gauge("Contrast", v.contrast, v.contrast * 100)}
          {gauge("Edge density", v.edge_density, v.edge_density * 100)}
          {gauge("Visual exaggeration", v.visual_exaggeration_score, v.visual_exaggeration_score)}
        </div>
      ) : (
        <p className="text-[13px] text-white/55">No visual metrics for this scan.</p>
      )}
      <div>
        <h5 className="mb-1.5 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50">Thumbnail OCR (local)</h5>
        {ocr?.status === "error" && ocr.error ? (
          <p className="text-[13px] text-[#FCA5A5]">{ocr.error}</p>
        ) : ocr?.thumbnail_text ? (
          <>
            <p className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[14px] leading-relaxed text-white/90">“{ocr.thumbnail_text}”</p>
            {ocr.thumbnail_text_bait_score != null && (
              <p className="num mt-1.5 text-[12px] text-white/50">Thumbnail-text bait score: {ocr.thumbnail_text_bait_score.toFixed(1)}%</p>
            )}
          </>
        ) : (
          <p className="text-[13px] text-white/55">No readable text detected in the thumbnail.</p>
        )}
      </div>
    </section>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function firstSentence(text: string): string {
  const s = (text.split(". ")[0] ?? text).trim().replace(/\.+$/, "");
  return s ? `${s}.` : "";
}

const EXAMPLES = [
  { label: "Try example: bait headline", text: "You Won't Believe This SHOCKING Secret!!! Number 7 Will Shock You", body: "" },
  { label: "Try example: factual headline", text: "City council approves metro extension in 14-to-3 vote, officials say", body: "" },
  {
    label: "Try example: spoiler question",
    text: "Why did the mayor resign on Tuesday?",
    body: "The mayor resigned on Tuesday after an audit found irregularities in the road contract budget. She submitted her resignation at noon to the governor. The deputy mayor will serve as acting mayor until a by-election is held within ninety days.",
  },
];

function CompareSideCard({
  label,
  res,
  err,
  isWinner,
}: {
  label: string;
  res?: ScanResult;
  err?: string;
  isWinner: boolean;
}) {
  const risk = res ? Math.round(res.multimodal?.multimodal_misleading_score ?? res.risk_score) : null;
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/55">{label}</span>
        {isWinner && <span className="chip border-[#34D399]/35 bg-[#34D399]/10 text-[#6EE7B7]">Lower Risk</span>}
      </div>
      {err ? (
        <ErrorBox error={err} />
      ) : res ? (
        <div className="space-y-2.5 text-xs">
          <p className="break-words text-[14px] font-semibold leading-snug text-[#F5F5F7]">{res.headline}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="num text-2xl font-bold text-[#F5F5F7]">{risk}%</span>
            <VerdictPill verdict={res.verdict} />
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg bg-white/[0.04] p-2">
              <span className="text-white/55">Honesty</span>
              <p className="num font-bold text-white/90">
                {res.delivery_card?.honesty_score_10 != null ? `${res.delivery_card.honesty_score_10}/10` : "N/A"}
              </p>
            </div>
            <div className="rounded-lg bg-white/[0.04] p-2">
              <span className="text-white/55">AI Slop</span>
              <p className="num font-bold text-white/90">
                {res.delivery_card?.ai_slop_score_10 != null ? `${res.delivery_card.ai_slop_score_10}/10` : "N/A"}
              </p>
            </div>
            <div className="rounded-lg bg-white/[0.04] p-2">
              <span className="text-white/55">Title Bait</span>
              <p className="num font-bold text-white/90">{Math.round(res.multimodal?.title_bait ?? res.risk_score)}%</p>
            </div>
            <div className="rounded-lg bg-white/[0.04] p-2">
              <span className="text-white/55">Thumbnail Hype</span>
              <p className="num font-bold text-white/90">
                {res.multimodal?.thumbnail_exaggeration != null ? `${Math.round(res.multimodal.thumbnail_exaggeration)}%` : "N/A"}
              </p>
            </div>
            <div className="col-span-2 rounded-lg bg-white/[0.04] p-2">
              <span className="text-white/55">Content Mismatch</span>
              <p className="num font-bold text-white/90">
                {res.multimodal?.content_mismatch != null ? `${Math.round(res.multimodal.content_mismatch)}%` : "N/A — no transcript"}
              </p>
            </div>
          </div>
          {res.spoiler_answer && (
            <p className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs text-white/80">
              <span className="font-semibold text-white/55">Spoiler: </span>
              {res.spoiler_answer}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-white/55">Enter an item and run comparison.</p>
      )}
    </div>
  );
}

function CompareLab() {
  const [mode, setMode] = useState<"youtube" | "headline">("youtube");
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{
    a?: ScanResult;
    b?: ScanResult;
    aErr?: string;
    bErr?: string;
  } | null>(null);

  const runCompare = async () => {
    const l = left.trim();
    const r = right.trim();
    if (busy || l.length < 3 || r.length < 3) return;
    setBusy(true);
    setResults(null);
    const call = (v: string) =>
      mode === "youtube" ? api.scanYouTube({ url: v }) : api.scanText(v, "", "news");
    const [ra, rb] = await Promise.allSettled([call(l), call(r)]);
    setResults({
      a: ra.status === "fulfilled" ? ra.value : undefined,
      b: rb.status === "fulfilled" ? rb.value : undefined,
      aErr: ra.status === "rejected" ? (ra.reason instanceof Error ? ra.reason.message : String(ra.reason)) : undefined,
      bErr: rb.status === "rejected" ? (rb.reason instanceof Error ? rb.reason.message : String(rb.reason)) : undefined,
    });
    setBusy(false);
  };

  const riskA = results?.a ? Math.round(results.a.multimodal?.multimodal_misleading_score ?? results.a.risk_score) : null;
  const riskB = results?.b ? Math.round(results.b.multimodal?.multimodal_misleading_score ?? results.b.risk_score) : null;
  const recommendation =
    riskA != null && riskB != null
      ? riskA === riskB
        ? `Both items scored ${riskA}% risk. Check transcripts and spoilers before deciding.`
        : riskA < riskB
          ? `Item A scores ${riskB - riskA} points lower risk (${riskA}% vs ${riskB}%). Prefer Item A for more direct framing.`
          : `Item B scores ${riskA - riskB} points lower risk (${riskB}% vs ${riskA}%). Prefer Item B for more direct framing.`
      : null;

  return (
    <section className="surface-subtle space-y-4 p-5" aria-label="Side-by-side comparison lab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-full border border-white/10 bg-white/[0.04] p-0.5" role="group" aria-label="Comparison input mode">
          <button
            type="button"
            onClick={() => {
              setMode("youtube");
              setResults(null);
            }}
            aria-pressed={mode === "youtube"}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              mode === "youtube" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
            }`}
          >
            YouTube URLs
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("headline");
              setResults(null);
            }}
            aria-pressed={mode === "headline"}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              mode === "headline" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
            }`}
          >
            Headlines
          </button>
        </div>
        <p className="text-xs text-white/55">Runs both scans in parallel; errors on one side never clear the other.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[12px] font-semibold text-white/60">
          Item A
          <input
            className="input mt-1.5"
            value={left}
            onChange={(e) => setLeft(e.target.value)}
            placeholder={mode === "youtube" ? "https://www.youtube.com/watch?v=…" : "First headline…"}
          />
        </label>
        <label className="block text-[12px] font-semibold text-white/60">
          Item B
          <input
            className="input mt-1.5"
            value={right}
            onChange={(e) => setRight(e.target.value)}
            placeholder={mode === "youtube" ? "https://www.youtube.com/watch?v=…" : "Second headline…"}
          />
        </label>
      </div>

      <button
        type="button"
        className="btn-primary"
        disabled={busy || left.trim().length < 3 || right.trim().length < 3}
        onClick={() => void runCompare()}
      >
        <GitCompareArrows size={15} /> {busy ? "Comparing…" : "Compare Side by Side"}
      </button>

      {recommendation && (
        <p className="rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-sm font-medium text-[#F5F5F7]">
          {recommendation}
        </p>
      )}

      {results && (
        <div className="grid gap-4 md:grid-cols-2">
          <CompareSideCard
            label="Item A"
            res={results.a}
            err={results.aErr}
            isWinner={riskA != null && riskB != null && riskA < riskB}
          />
          <CompareSideCard
            label="Item B"
            res={results.b}
            err={results.bErr}
            isWinner={riskA != null && riskB != null && riskB < riskA}
          />
        </div>
      )}
    </section>
  );
}

export default function Analyze({
  rescanUrl,
  onClearRescan,
}: {
  rescanUrl?: string | null;
  onClearRescan?: () => void;
}) {
  const [tab, setTab] = useState<"youtube" | "headline" | "compare">("youtube");
  // YouTube state
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [descEdited, setDescEdited] = useState(false);
  const [b64, setB64] = useState("");
  const [preview, setPreview] = useState("");
  const previewRef = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);
  // Headline state
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [model, setModel] = useState("");
  const ev = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const authCtx = useOptionalAuth();
  const uid = authCtx?.user?.uid;
  const healthQ = useQuery({
    queryKey: ["health"],
    queryFn: () => api.health(),
    enabled: typeof api.health === "function",
    retry: 0,
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [provider, setProvider] = useState("auto");
  const [llmModel, setLlmModel] = useState("");
  const [llmKey, setLlmKey] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [resultTab, setResultTab] = useState<"verdict" | "claim" | "xai" | "visual" | "ask">("verdict");
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const getLlmConfig = useCallback((): LlmConfigInput | undefined => {
    if (provider === "auto" && !llmKey && !llmModel) return undefined;
    return {
      ...(provider !== "auto" ? { provider } : {}),
      ...(llmKey ? { api_key: llmKey } : {}),
      ...(llmModel ? { model: llmModel } : {}),
    };
  }, [provider, llmKey, llmModel]);

  const onProviderChange = (p: string) => {
    setProvider(p);
    setLlmModel("");
    setTestMsg(null);
    try {
      setLlmKey(localStorage.getItem(`baitlens_llm_key_${p}`) ?? "");
    } catch {
      setLlmKey("");
    }
  };

  const onKeyChange = (v: string) => {
    setLlmKey(v);
    try {
      const k = `baitlens_llm_key_${provider}`;
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch {
      // Browser storage unavailable; key stays in memory for this session only.
    }
  };

  const testProvider = async () => {
    setTestBusy(true);
    setTestMsg(null);
    try {
      const res = await api.testLlm(getLlmConfig());
      setTestMsg(
        res.ok
          ? `Connected — ${res.provider ?? provider} · ${res.model ?? llmModel ?? "provider default"}`
          : res.configured
            ? `Provider error: ${res.error ?? "request failed"}`
            : "Not configured — add a key above or set server env.",
      );
    } catch (e) {
      setTestMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setTestBusy(false);
    }
  };

  const seekTo = useCallback((sec: number) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({ event: "command", func: "seekTo", args: [sec, true] }),
      "https://www.youtube-nocookie.com",
    );
    win.postMessage(
      JSON.stringify({ event: "command", func: "playVideo", args: [] }),
      "https://www.youtube-nocookie.com",
    );
  }, []);

  const yt = useMutation({
    mutationFn: (payload: {
      url?: string;
      title?: string;
      description?: string;
      thumbnail_base64?: string;
      llm_config?: LlmConfigInput;
      force_whisper?: boolean;
    }) => api.scanYouTube(payload),
  });
  const ytMutate = yt.mutate;
  const buildYtPayload = () => ({
    url: url.trim() || undefined,
    title: title || undefined,
    description: url && !descEdited ? undefined : desc || undefined,
    thumbnail_base64: b64 || undefined,
    llm_config: getLlmConfig(),
  });

  // ?yt=<url> deep link (Chrome extension / shared links): auto-scan once on load.
  const autoScannedRef = useRef(false);
  useEffect(() => {
    if (autoScannedRef.current) return;
    const param = new URLSearchParams(window.location.search).get("yt");
    const valid = param ? extractYouTubeUrl(param) ?? (param.includes("youtube.com") || param.includes("youtu.be") ? null : null) : null;
    if (valid) {
      autoScannedRef.current = true;
      setTab("youtube");
      setUrl(valid);
      ytMutate({ url: valid });
    }
  }, [ytMutate]);

  // Quick re-scan triggered from Channels or Command Palette.
  useEffect(() => {
    if (!rescanUrl) return;
    setTab("youtube");
    setUrl(rescanUrl);
    ytMutate({ url: rescanUrl });
    onClearRescan?.();
  }, [rescanUrl, ytMutate, onClearRescan]);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  // Title A/B comparator state (Headline tab).
  const [abOn, setAbOn] = useState(false);
  const [titleA, setTitleA] = useState("");
  const [titleB, setTitleB] = useState("");
  const [abBusy, setAbBusy] = useState(false);
  const [abResults, setAbResults] = useState<{ a?: ScanResult; b?: ScanResult; aErr?: string; bErr?: string } | null>(null);
  const runAb = async () => {
    if (abBusy || titleA.trim().length < 3 || titleB.trim().length < 3) return;
    setAbBusy(true);
    setAbResults(null);
    const [ra, rb] = await Promise.allSettled([api.scanText(titleA.trim(), "", "news"), api.scanText(titleB.trim(), "", "news")]);
    setAbResults({
      a: ra.status === "fulfilled" ? ra.value : undefined,
      b: rb.status === "fulfilled" ? rb.value : undefined,
      aErr: ra.status === "rejected" ? (ra.reason instanceof Error ? ra.reason.message : String(ra.reason)) : undefined,
      bErr: rb.status === "rejected" ? (rb.reason instanceof Error ? rb.reason.message : String(rb.reason)) : undefined,
    });
    setAbBusy(false);
  };
  const hd = useMutation({
    mutationFn: async (): Promise<ScanResult> =>
      /^https?:\/\//i.test(headline.trim())
        ? api.scanUrl(headline.trim())
        : api.scanText(headline, body, "news", model || undefined),
  });
  const r = tab === "youtube" ? yt.data : tab === "headline" ? hd.data : undefined;
  const activeError = tab === "youtube" ? yt.error : tab === "headline" ? hd.error : null;
  const pending = tab === "youtube" ? yt.isPending : tab === "headline" ? hd.isPending : false;

  const onFile = async (f: File | undefined) => {
    if (!f || !f.type.startsWith("image/")) return;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const nextUrl = URL.createObjectURL(f);
    previewRef.current = nextUrl;
    setPreview(nextUrl);
    setB64(await fileToBase64(f));
  };
  const pickExample = (e: (typeof EXAMPLES)[number]) => {
    setHeadline(e.text);
    setBody(e.body);
  };
  const isYoutube = tab === "youtube";

  // Persist every signed-in scan to Firestore (surfaced, never silent).
  useEffect(() => {
    if (!r?.scan_id || !uid) return;
    const displayRisk = isYoutube ? (r.multimodal?.multimodal_misleading_score ?? r.risk_score) : r.risk_score;
    saveScanDoc(uid, scanDocFromResult(r, displayRisk)).catch((e: unknown) => {
      setSyncNotice(`Cloud sync failed: ${e instanceof Error ? e.message : String(e)}`);
    });
  }, [r, uid, isYoutube]);

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pt-6 sm:px-5">
      <h1 className="text-2xl font-bold">Analyze</h1>
      <p className="mb-4 text-sm text-white/55">
        {tab === "youtube"
          ? "Paste a YouTube link — title, thumbnail and transcript are checked locally."
          : tab === "headline"
            ? "Paste a headline or article URL — scored locally with an explanation and spoiler."
            : "Compare two YouTube videos or two headlines side by side."}
      </p>

      <section className="surface-subtle mb-5 p-4" aria-label="AI provider settings">
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          className="flex w-full items-center justify-between text-sm font-semibold"
        >
          <span className="flex items-center gap-2">
            <Settings2 size={16} aria-hidden="true" /> AI Provider &amp; Connection
            <span className="tab-frosted rounded-full px-2 py-0.5 text-[11px] font-semibold">
              {provider === "auto" ? "Server Default" : provider}
            </span>
          </span>
          <ChevronDown size={16} className={`shrink-0 text-white/50 transition-transform duration-300 ${drawerOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {drawerOpen && (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block text-[12px] font-semibold text-white/60">
              Provider
              <select className="input mt-1.5" value={provider} onChange={(e) => onProviderChange(e.target.value)} aria-label="AI provider">
                <option value="auto">Server Default (.env)</option>
                <option value="opencode_go">OpenCode Go</option>
                <option value="openrouter">OpenRouter</option>
                <option value="groq">Groq</option>
                <option value="google_ai_studio">Google AI Studio / Gemini</option>
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-white/60">
              Model
              <select className="input mt-1.5" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} aria-label="AI model">
                <option value="">Provider default</option>
                {(PROVIDER_MODELS[provider] ?? []).map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-white/60">
              API Key (optional, local only)
              <input
                type="password"
                className="input mt-1.5"
                value={llmKey}
                onChange={(e) => onKeyChange(e.target.value)}
                placeholder="Stored in this browser only — never in Firestore"
                aria-label="Per-request API key"
                autoComplete="off"
              />
            </label>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
              <button type="button" className="btn-ghost" disabled={testBusy} onClick={() => void testProvider()}>
                {testBusy ? "Testing…" : "Test Provider"}
              </button>
              {testMsg && <span className="text-xs text-white/70" role="status">{testMsg}</span>}
            </div>
            <p className="text-[11px] text-white/45 sm:col-span-3">
              Server providers: {healthQ.data?.configured_providers?.length ? healthQ.data.configured_providers.join(", ") : "none configured"} · Active: {healthQ.data?.active_provider ?? "local ML only"}{healthQ.data?.active_model ? ` · ${healthQ.data.active_model}` : ""}
            </p>
          </div>
        )}
      </section>

      <div className="mb-5 inline-flex flex-wrap rounded-full border border-white/10 bg-white/[0.04] p-1" role="tablist" aria-label="Analysis type">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "youtube"}
          onClick={() => setTab("youtube")}
          className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold ${
            tab === "youtube" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
          }`}
        >
          <Youtube size={15} />
          YouTube Video
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "headline"}
          onClick={() => setTab("headline")}
          className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold ${
            tab === "headline" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
          }`}
        >
          <Type size={15} />
          Headline / Article
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "compare"}
          onClick={() => setTab("compare")}
          className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold ${
            tab === "compare" ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
          }`}
        >
          <GitCompareArrows size={15} />
          Compare
        </button>
      </div>

      {tab === "headline" && (
        <div className="mb-4">
          <button
            type="button"
            aria-pressed={abOn}
            onClick={() => setAbOn((o) => !o)}
            className={`chip ${abOn ? "tab-frosted" : "hover:bg-white/10"}`}
          >
            Compare 2 Titles (A/B)
          </button>
        </div>
      )}

      {tab === "compare" ? (
        <CompareLab />
      ) : isYoutube ? (
        <section className="surface-subtle space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">
            YOUTUBE URL
            <input
              className="input mt-1.5"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=…"
            />
          </label>
          <details>
            <summary className="text-[13px] font-semibold text-white/70">Manual overrides (optional)</summary>
            <div className="mt-3 space-y-4">
              <label className="block text-[12px] font-semibold text-white/60">
                Custom title
                <input className="input mt-1.5" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Override the detected title" />
              </label>
              <label className="block text-[12px] font-semibold text-white/60">
                Description
                <input
                  className="input mt-1.5"
                  value={desc}
                  onChange={(e) => {
                    setDesc(e.target.value);
                    setDescEdited(true);
                  }}
                  placeholder="Optional; transcript takes precedence"
                />
              </label>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void onFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Upload thumbnail"
                className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-white/25 bg-white/[0.03] px-4 py-6 text-center text-white/60 hover:border-white/50"
              >
                {preview ? (
                  <img src={preview} alt="Thumbnail preview" className="max-h-44 rounded-xl object-contain" />
                ) : (
                  <>
                    <UploadCloud size={30} />
                    <span className="text-[13px]">Drag &amp; drop a thumbnail, or click to upload</span>
                  </>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
            </div>
          </details>
          <button
            type="button"
            className="btn-primary"
            disabled={yt.isPending || !url.trim()}
            onClick={() => yt.mutate(buildYtPayload())}
          >
            <Youtube size={16} />
            {yt.isPending ? "Analyzing…" : "Analyze Video"}
          </button>
        </section>
      ) : (
        <section className="surface-subtle space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">
            HEADLINE OR ARTICLE URL
            <input
              className="input mt-1.5"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Paste a headline, or an article URL…"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((e) => (
              <button type="button" key={e.label} onClick={() => pickExample(e)} className="chip hover:bg-white/10">
                {e.label.replace("Try example: ", "Try: ")}
              </button>
            ))}
          </div>
          <details>
            <summary className="text-[13px] font-semibold text-white/70">Article body (optional, for alignment + spoiler)</summary>
            <textarea
              className="input mt-3 min-h-[110px]"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Paste article text…"
            />
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <select className="input w-auto max-w-full" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Active model">
              <option value="">Best model (auto)</option>
              {Object.keys(ev.data?.models ?? {}).map((n) => (
                <option key={n} value={n}>
                  {humanizeModelName(n)}
                </option>
              ))}
              {ev.data?.transformer_test_split?.status === "ok" && <option value="roberta_transformer">RoBERTa (Local DL)</option>}
            </select>
            <button
              type="button"
              className="btn-primary"
              disabled={hd.isPending || headline.trim().length < 3}
              onClick={() => hd.mutate()}
            >
              {hd.isPending ? "Scanning…" : "Scan"}
            </button>
          </div>
        </section>
      )}

      {tab === "headline" && abOn && (
        <section className="surface-subtle mt-4 space-y-4 p-5" aria-label="Title A B comparison">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-white/60">
              Title A
              <input className="input mt-1.5" value={titleA} onChange={(e) => setTitleA(e.target.value)} placeholder="First headline…" />
            </label>
            <label className="block text-[12px] font-semibold text-white/60">
              Title B
              <input className="input mt-1.5" value={titleB} onChange={(e) => setTitleB(e.target.value)} placeholder="Second headline…" />
            </label>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={abBusy || titleA.trim().length < 3 || titleB.trim().length < 3}
            onClick={() => void runAb()}
          >
            {abBusy ? "Comparing…" : "Compare Titles"}
          </button>
          {abResults && (
            <div className="grid gap-3 sm:grid-cols-2">
              {(["a", "b"] as const).map((side) => {
                const res = side === "a" ? abResults.a : abResults.b;
                const err = side === "a" ? abResults.aErr : abResults.bErr;
                const other = side === "a" ? abResults.b : abResults.a;
                const winner = !!res && !!other && res.risk_score < other.risk_score;
                return (
                  <div key={side} className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/55">
                        Title {side.toUpperCase()}
                      </span>
                      {winner && (
                        <span className="chip border-[#34D399]/35 bg-[#34D399]/10 text-[#6EE7B7]">Cleaner title</span>
                      )}
                    </div>
                    {err ? (
                      <div className="mt-2">
                        <ErrorBox error={err} />
                      </div>
                    ) : res ? (
                      <>
                        <p className="mt-2 break-words text-[15px] font-medium leading-snug">{res.headline}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2.5">
                          <span className="num text-2xl font-semibold">{Math.round(res.risk_score)}%</span>
                          <VerdictPill verdict={res.verdict} />
                          <span className="text-[12px] text-white/55">{res.tactic}</span>
                        </div>
                        <p className="mt-2 text-[13px] leading-relaxed text-white/70">{firstSentence(res.explanation)}</p>
                        {res.neutral_rewrite && (
                          <p className="mt-2 text-[13px] text-white/60">
                            Neutral rewrite: <span className="text-white/85">{res.neutral_rewrite}</span>
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="mt-2 text-sm text-white/55">No result</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab !== "compare" && (
        <>
          <div className="mt-4">
            {activeError && getApiMode().mode === "unconfigured_hosted" ? (
              <section className="surface-subtle p-5" aria-label="Backend not connected">
                <p className="text-sm leading-relaxed text-white/75">{HOSTED_UNCONFIGURED_MESSAGE}</p>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event(OPEN_BACKEND_PILL_EVENT))}
                  className="btn-primary mt-3 py-1.5 text-xs"
                >
                  Connect Backend
                </button>
              </section>
            ) : (
              <ErrorBox error={activeError} />
            )}
          </div>
          <div className="mt-5">
            {pending ? (
              <VerdictSkeleton
                label={
                  isYoutube
                    ? "Analyzing video, transcript & thumbnail…"
                    : "Scanning headline… first full-profile scan may take a few seconds while models load."
                }
              />
            ) : r ? (
              <div className="space-y-4">
                {isYoutube && r.video_id && (
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
                    <iframe
                      key={r.video_id}
                      ref={iframeRef}
                      title="YouTube video player"
                      src={`https://www.youtube-nocookie.com/embed/${r.video_id}?enablejsapi=1&rel=0`}
                      className="aspect-video w-full"
                      allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  </div>
                )}
                {isYoutube && <PackagingComparisonCard r={r} />}
                {syncNotice && (
                  <p className="text-xs text-[#FF6B84]" role="status">{syncNotice}</p>
                )}
                <div className="inline-flex flex-wrap gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1" role="tablist" aria-label="Evidence sections">
                 {(["verdict", "claim", "xai", "visual", ...(isYoutube && r.video_id ? ["ask"] : [])] as readonly ("verdict" | "claim" | "xai" | "visual" | "ask")[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={resultTab === t}
                      onClick={() => setResultTab(t)}
                      className={`rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold ${resultTab === t ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"}`}
                    >
                      {t === "verdict" ? "Verdict" : t === "claim" ? "Claim Audit" : t === "xai" ? "XAI & Ensemble" : t === "visual" ? "Visual Forensics" : "Ask Video"}
                    </button>
                  ))}
                </div>
                {resultTab === "verdict" && (
                  <div className="space-y-4">
                    {r.evidence_status === "packaging_only" && (
                      <div className="surface-subtle flex flex-wrap items-center gap-3 p-4">
                        <span className="chip border-white/25 bg-white/[0.07] text-[#E4E4E7]">Unverified — No Captions</span>
                        <span className="text-[13px] text-white/70">No transcript was available, so honesty scores are withheld instead of invented.</span>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={yt.isPending}
                          onClick={() => yt.mutate({ ...buildYtPayload(), force_whisper: true })}
                        >
                          {yt.isPending ? "Transcribing…" : "Transcribe Audio (Whisper)"}
                        </button>
                      </div>
                    )}
                    <VerdictResultCard r={r} isYoutube={isYoutube} riskTestId="analyze-risk" onSeek={isYoutube ? seekTo : undefined} />
                  </div>
                )}
                {resultTab === "claim" && <ClaimAuditPanel r={r} />}
                {resultTab === "xai" && (
                  <div className="space-y-4">
                    <FeaturesPanel r={r} />
                    <TechnicalEvidenceDrawer r={r} isYoutube={isYoutube} defaultOpen title="Explainable AI & 5-Model Ensemble" />
                  </div>
                )}
                {resultTab === "visual" && <VisualPanel r={r} />}
                {resultTab === "ask" && isYoutube && r.video_id && (
                  <AskThisVideo key={r.video_id} videoId={r.video_id} url={url} videoTitle={r.headline} onSeek={seekTo} llmConfig={getLlmConfig()} />
                )}
              </div>
            ) : (
              <p className="text-sm text-white/55">
                {isYoutube
                  ? "Paste a YouTube link above to get a verdict, spoiler and evidence."
                  : "Paste a headline above — or tap a Try example chip."}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
