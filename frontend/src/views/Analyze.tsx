import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Youtube, Type, UploadCloud, GitCompareArrows } from "lucide-react";
import { api } from "../api/client";
import { safeExternalUrl } from "../lib/url";
import { extractYouTubeUrl } from "../share";
import {
  ErrorBox,
  DiagnosticsBanner,
  VerdictPill,
  VerdictResultCard,
  TechnicalEvidenceDrawer,
  VerdictSkeleton,
  humanizeModelName,
} from "../components/shared";
import type { AskResult, ScanResult } from "../types";

function AskThisVideo({ videoId, url }: { videoId: string; url: string }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AskResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = async () => {
    const q = question.trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.askYouTube({ video_id: videoId, url: url || undefined, question: q });
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResult(null);
    } finally {
      setLoading(false);
    }
  };
  const safeJump = safeExternalUrl(result?.jump_url);
  return (
    <section className="surface-subtle p-5" aria-label="Ask this video">
      <h4 className="mb-2 text-sm font-semibold">Ask / Search This Video</h4>
      <div className="flex flex-wrap gap-2">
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
          {loading ? "Searching…" : "Ask"}
        </button>
      </div>
      {error && (
        <div className="mt-3">
          <ErrorBox error={error} />
        </div>
      )}
      {result && ((result.errors && result.errors.length > 0) || result.llm_error) && (
        <div className="mt-3">
          <DiagnosticsBanner errors={result.errors} llmError={result.llm_error} />
        </div>
      )}
      {result && (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <p className="text-[14px] leading-relaxed text-white/90">{result.answer || "No answer found in the transcript."}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-white/55">
            <span className="num">{Math.round(result.confidence * 100)}% confidence</span>
            <span>· {result.source}</span>
            {safeJump && result.timestamp_label && (
              <a href={safeJump} target="_blank" rel="noopener noreferrer" className="chip hover:bg-white/10">
                Jump to {result.timestamp_label} ↗
              </a>
            )}
          </div>
          {result.evidence_excerpt && <p className="mt-2 text-[12px] leading-relaxed text-white/55">“{result.evidence_excerpt}”</p>}
        </div>
      )}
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

  const yt = useMutation({
    mutationFn: (payload: { url?: string; title?: string; description?: string; thumbnail_base64?: string }) =>
      api.scanYouTube(payload),
  });
  const ytMutate = yt.mutate;
  const buildYtPayload = () => ({
    url: url.trim() || undefined,
    title: title || undefined,
    description: url && !descEdited ? undefined : desc || undefined,
    thumbnail_base64: b64 || undefined,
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
            <ErrorBox error={activeError} />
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
                <VerdictResultCard r={r} isYoutube={isYoutube} riskTestId="analyze-risk" />
                {isYoutube && r.video_id && <AskThisVideo key={r.video_id} videoId={r.video_id} url={url} />}
                <TechnicalEvidenceDrawer r={r} isYoutube={isYoutube} />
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
