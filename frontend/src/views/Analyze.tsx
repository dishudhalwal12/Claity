import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Youtube, Type, UploadCloud } from "lucide-react";
import { api } from "../api/client";
import { ErrorBox, DiagnosticsBanner, VerdictPill, VerdictResultCard, TechnicalEvidenceDrawer, VerdictSkeleton, humanizeModelName } from "../components/shared";
import type { AskResult, ScanResult } from "../types";

function AskThisVideo({ videoId, url }: { videoId: string; url: string }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AskResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = async () => {
    const q = question.trim(); if (!q || loading) return;
    setLoading(true); setError(null);
    try {
      const res = await api.askYouTube({ video_id: videoId, url: url || undefined, question: q });
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e)); setResult(null);
    } finally { setLoading(false); }
  };
  return (
    <section className="surface-subtle p-5" aria-label="Ask this video">
      <h4 className="mb-2 text-sm font-semibold">Ask / Search This Video</h4>
      <div className="flex flex-wrap gap-2">
        <input className="input min-w-0 flex-1" value={question} onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void ask(); }}
          placeholder="Ask a question or find a moment in this video…" aria-label="Ask a question about this video" />
        <button type="button" className="btn-ghost" disabled={loading || !question.trim()} onClick={() => void ask()}>{loading ? "Searching…" : "Ask"}</button>
      </div>
      {error && <div className="mt-3"><ErrorBox error={error} /></div>}
      {result && ((result.errors && result.errors.length > 0) || result.llm_error) && (
        <div className="mt-3"><DiagnosticsBanner errors={result.errors} llmError={result.llm_error} /></div>
      )}
      {result && (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <p className="text-[14px] leading-relaxed text-white/90">{result.answer || "No answer found in the transcript."}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-white/50">
            <span className="num">{Math.round(result.confidence * 100)}% confidence</span>
            <span>· {result.source}</span>
            {result.jump_url && result.timestamp_label && (
              <a href={result.jump_url} target="_blank" rel="noreferrer" className="chip hover:bg-white/10">Jump to {result.timestamp_label} ↗</a>
            )}
          </div>
          {result.evidence_excerpt && <p className="mt-2 text-[12px] leading-relaxed text-white/50">“{result.evidence_excerpt}”</p>}
        </div>
      )}
    </section>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
}

const EXAMPLES = [
  { label: "Try example: bait headline", text: "You Won't Believe This SHOCKING Secret!!! Number 7 Will Shock You", body: "" },
  { label: "Try example: factual headline", text: "City council approves metro extension in 14-to-3 vote, officials say", body: "" },
  { label: "Try example: spoiler question", text: "Why did the mayor resign on Tuesday?", body: "The mayor resigned on Tuesday after an audit found irregularities in the road contract budget. She submitted her resignation at noon to the governor. The deputy mayor will serve as acting mayor until a by-election is held within ninety days." },
];

export default function Analyze() {
  const [tab, setTab] = useState<"youtube" | "headline">("youtube");
  // YouTube state
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [descEdited, setDescEdited] = useState(false);
  const [b64, setB64] = useState("");
  const [preview, setPreview] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  // Headline state
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [model, setModel] = useState("");
  const ev = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });

  const yt = useMutation({ mutationFn: (payload: { url?: string; title?: string; description?: string; thumbnail_base64?: string }) => api.scanYouTube(payload) });
  const ytMutate = yt.mutate; // stable across renders (React Query guarantee)
  const buildYtPayload = () => ({ url: url.trim() || undefined, title: title || undefined, description: (url && !descEdited) ? undefined : (desc || undefined), thumbnail_base64: b64 || undefined });
  // ?yt=<url> deep link (Chrome extension / shared links): auto-scan once on load.
  const autoScannedRef = useRef(false);
  useEffect(() => {
    if (autoScannedRef.current) return;
    const param = new URLSearchParams(window.location.search).get("yt");
    if (param && (param.includes("youtube.com") || param.includes("youtu.be"))) {
      autoScannedRef.current = true;
      setTab("youtube"); setUrl(param);
      ytMutate({ url: param });
    }
  }, [ytMutate]);
  // Title A/B comparator state (Headline tab).
  const [abOn, setAbOn] = useState(false);
  const [titleA, setTitleA] = useState("");
  const [titleB, setTitleB] = useState("");
  const [abBusy, setAbBusy] = useState(false);
  const [abResults, setAbResults] = useState<{ a?: ScanResult; b?: ScanResult; aErr?: string; bErr?: string } | null>(null);
  const runAb = async () => {
    if (abBusy || titleA.trim().length < 3 || titleB.trim().length < 3) return;
    setAbBusy(true); setAbResults(null);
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
    mutationFn: async (): Promise<ScanResult> => /^https?:\/\//i.test(headline.trim())
      ? api.scanUrl(headline.trim())
      : api.scanText(headline, body, "news", model || undefined),
  });
  const r = tab === "youtube" ? yt.data : hd.data;
  const activeError = tab === "youtube" ? yt.error : hd.error;
  const pending = tab === "youtube" ? yt.isPending : hd.isPending;

  const onFile = async (f: File | undefined) => { if (!f || !f.type.startsWith("image/")) return; setPreview(URL.createObjectURL(f)); setB64(await fileToBase64(f)); };
  const pickExample = (e: (typeof EXAMPLES)[number]) => { setHeadline(e.text); setBody(e.body); };
  const isYoutube = tab === "youtube";

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pt-6 sm:px-5">
      <h1 className="text-2xl font-bold">Analyze</h1>
      <p className="mb-4 text-sm text-white/55">{isYoutube ? "Paste a YouTube link — title, thumbnail and transcript are checked locally." : "Paste a headline or article URL — scored locally with an explanation and spoiler."}</p>

      <div className="mb-5 inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1" role="tablist" aria-label="Analysis type">
        <button role="tab" aria-selected={isYoutube} onClick={() => setTab("youtube")} className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold ${isYoutube ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"}`}><Youtube size={15} />YouTube Video</button>
        <button role="tab" aria-selected={!isYoutube} onClick={() => setTab("headline")} className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold ${!isYoutube ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"}`}><Type size={15} />Headline / Article</button>
      </div>

      {!isYoutube && (
        <div className="mb-4">
          <button type="button" aria-pressed={abOn} onClick={() => setAbOn((o) => !o)} className={`chip ${abOn ? "tab-frosted" : "hover:bg-white/10"}`}>Compare 2 Titles (A/B)</button>
        </div>
      )}

      {isYoutube ? (
        <section className="surface-subtle space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">YOUTUBE URL
            <input className="input mt-1.5" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
          </label>
          <details>
            <summary className="text-[13px] font-semibold text-white/70">Manual overrides (optional)</summary>
            <div className="mt-3 space-y-4">
              <label className="block text-[12px] font-semibold text-white/60">Custom title<input className="input mt-1.5" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Override the detected title" /></label>
              <label className="block text-[12px] font-semibold text-white/60">Description<input className="input mt-1.5" value={desc} onChange={(e) => { setDesc(e.target.value); setDescEdited(true); }} placeholder="Optional; transcript takes precedence" /></label>
              <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onFile(e.dataTransfer.files?.[0]); }} onClick={() => fileRef.current?.click()} role="button" tabIndex={0} aria-label="Upload thumbnail"
                className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-white/25 bg-white/[0.03] px-4 py-6 text-center text-white/60 hover:border-white/50">
                {preview ? <img src={preview} alt="Thumbnail preview" className="max-h-44 rounded-xl object-contain" /> : <><UploadCloud size={30} /><span className="text-[13px]">Drag &amp; drop a thumbnail, or click to upload</span></>}
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
            </div>
          </details>
          <button className="btn-primary" disabled={yt.isPending || !url.trim()} onClick={() => yt.mutate(buildYtPayload())}><Youtube size={16} />{yt.isPending ? "Analyzing…" : "Analyze Video"}</button>
        </section>
      ) : (
        <section className="surface-subtle space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">HEADLINE OR ARTICLE URL
            <input className="input mt-1.5" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Paste a headline, or an article URL…" />
          </label>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((e) => <button key={e.label} onClick={() => pickExample(e)} className="chip hover:bg-white/10">{e.label.replace("Try example: ", "Try: ")}</button>)}
          </div>
          <details>
            <summary className="text-[13px] font-semibold text-white/70">Article body (optional, for alignment + spoiler)</summary>
            <textarea className="input mt-3 min-h-[110px]" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Paste article text…" />
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <select className="input w-auto" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Active model">
              <option value="">Best model (auto)</option>
              {Object.keys(ev.data?.models ?? {}).map((n) => <option key={n} value={n}>{humanizeModelName(n)}</option>)}
              {ev.data?.transformer_test_split?.status === "ok" && <option value="roberta_transformer">RoBERTa (Local DL)</option>}
            </select>
            <button className="btn-primary" disabled={hd.isPending || headline.trim().length < 3} onClick={() => hd.mutate()}>{hd.isPending ? "Scanning…" : "Scan"}</button>
          </div>
        </section>
      )}

      {!isYoutube && abOn && (
        <section className="surface-subtle mt-4 space-y-4 p-5" aria-label="Title A B comparison">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-white/60">Title A
              <input className="input mt-1.5" value={titleA} onChange={(e) => setTitleA(e.target.value)} placeholder="First headline…" />
            </label>
            <label className="block text-[12px] font-semibold text-white/60">Title B
              <input className="input mt-1.5" value={titleB} onChange={(e) => setTitleB(e.target.value)} placeholder="Second headline…" />
            </label>
          </div>
          <button type="button" className="btn-primary" disabled={abBusy || titleA.trim().length < 3 || titleB.trim().length < 3} onClick={() => void runAb()}>{abBusy ? "Comparing…" : "Compare Titles"}</button>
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
                      <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/50">Title {side.toUpperCase()}</span>
                      {winner && <span className="chip border-[#34D399]/35 bg-[#34D399]/10 text-[#6EE7B7]">Cleaner title</span>}
                    </div>
                    {err ? <div className="mt-2"><ErrorBox error={err} /></div> : res ? (
                      <>
                        <p className="mt-2 text-[15px] font-medium leading-snug">{res.headline}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2.5">
                          <span className="num text-2xl font-semibold">{Math.round(res.risk_score)}%</span>
                          <VerdictPill verdict={res.verdict} />
                          <span className="text-[12px] text-white/50">{res.tactic}</span>
                        </div>
                        <p className="mt-2 text-[13px] leading-relaxed text-white/70">{res.explanation.split(". ")[0]}.</p>
                        {res.neutral_rewrite && <p className="mt-2 text-[13px] text-white/60">Neutral rewrite: <span className="text-white/85">{res.neutral_rewrite}</span></p>}
                      </>
                    ) : <p className="mt-2 text-sm text-white/50">No result</p>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <div className="mt-4"><ErrorBox error={activeError} /></div>
      <div className="mt-5">
        {pending ? (
          <VerdictSkeleton label={isYoutube ? "Analyzing video, transcript & thumbnail…" : "Scanning headline… first full-profile scan may take a few seconds while models load."} />
        ) : r ? (
          <div className="space-y-4">
            <VerdictResultCard r={r} isYoutube={isYoutube} riskTestId="analyze-risk" />
            {isYoutube && r.video_id && <AskThisVideo videoId={r.video_id} url={url} />}
            <TechnicalEvidenceDrawer r={r} isYoutube={isYoutube} />
          </div>
        ) : (
          <p className="text-sm text-white/50">{isYoutube ? "Paste a YouTube link above to get a verdict, spoiler and evidence." : "Paste a headline above — or tap a Try example chip."}</p>
        )}
      </div>
    </div>
  );
}
