import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ScanSearch, Link2, Sparkles, Scissors, AlignLeft } from "lucide-react";
import { api } from "../api/client";
import HeroVerdict from "../components/HeroVerdict";
import TokenHighlighter from "../components/TokenHighlighter";
import { ErrorBox } from "../components/shared";
import type { ScanResult } from "../types";

export default function Scanner({ initialHeadline }: { initialHeadline?: string }) {
  const [headline, setHeadline] = useState(initialHeadline ?? "You Won't Believe What This Teacher Did in Class — Number 3 Will Shock You!!!");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const ev = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const m = useMutation({
    mutationFn: async (): Promise<ScanResult> => url.trim() ? api.scanUrl(url.trim()) : api.scanText(headline, body, "news", model || undefined),
  });
  const r: ScanResult | undefined = m.data;
  const compEntries = r ? Object.entries(r.model_comparison) : [];
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-10 pb-40">
      <h1 className="text-2xl font-bold">Live Scanner</h1>
      <p className="mb-5 text-sm text-white/55">Headline text, a live URL, or headline + article body — scored locally by all four trained models.</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">HEADLINE<input className="input mt-1.5" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Paste a headline…" /></label>
          <label className="block text-[12px] font-semibold text-white/60">ARTICLE URL (optional — overrides headline)<input className="input mt-1.5" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/story" /></label>
          <label className="block text-[12px] font-semibold text-white/60">ARTICLE BODY (optional paste)<textarea className="input mt-1.5 min-h-[110px]" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Paste article text for alignment + spoiler…" /></label>
          <div className="flex flex-wrap items-center gap-3">
            <select className="input w-auto" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Active model">
              <option value="">Best model (auto)</option>
              {Object.keys(ev.data?.models ?? {}).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}><ScanSearch size={16} />{m.isPending ? "Scanning…" : "Scan headline"}</button>
            <button className="btn-ghost" onClick={() => { setUrl(""); setBody(""); setHeadline("City council approves metro extension in 14-to-3 vote, officials say"); }}><Link2 size={15} />Try a legitimate headline</button>
          </div>
          <ErrorBox error={m.error} />
          <div className="rounded-xl bg-white/[0.04] p-3 text-[12px] text-white/55">
            SSRF guard blocks private/loopback/metadata IPs · 8s timeout · 2MB cap. Try a public URL or paste body text when offline.
          </div>
        </section>
        <div className="space-y-5">
          {r ? <>
            <HeroVerdict risk={r.risk_score} verdict={r.verdict} subscores={r.subscores} headline={r.headline} tactic={r.tactic} tokens={r.token_count} triggers={r.bait_tokens.length} entities={Math.round(r.features.informativeness_score ?? 0)} latencyMs={r.latency_ms} confidenceF1={r.model_confidence_f1} />
            <section className="glass p-5">
              <h3 className="mb-2 text-sm font-semibold">Token-level explainability</h3>
              <TokenHighlighter tokens={r.tokens} />
              <p className="mt-3 text-[13px] text-white/70">{r.explanation}</p>
              <div className="mt-4 rounded-xl border border-[#5CE1E6]/25 bg-[#5CE1E6]/[0.06] p-3">
                <p className="mb-1 flex items-center gap-2 text-[12px] font-bold text-[#5CE1E6]"><Sparkles size={14} /> De-clickbaited neutral rewrite</p>
                <p className="text-[14px] text-white/90">{r.neutral_rewrite}</p>
              </div>
            </section>
            {compEntries.length > 0 && (
              <section className="glass p-5">
                <h3 className="mb-3 text-sm font-semibold">Live 4-model comparison</h3>
                <div className="space-y-2">
                  {compEntries.map(([name, p]) => (
                    <div key={name} className="flex items-center gap-3 text-[12px]">
                      <span className={`w-44 ${name === r.active_model ? "text-white font-bold" : "text-white/60"}`}>{name}{name === r.active_model ? " ●" : ""}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full" style={{ width: `${Math.round(p * 100)}%`, background: "linear-gradient(90deg,#FF5A4E,#fff,#5CE1E6)" }} /></span>
                      <span className="num w-12 text-right">{Math.round(p * 100)}%</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {r.alignment_score != null && (
              <section className="glass p-5">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><AlignLeft size={16} /> Headline–body alignment: <span className="num">{r.alignment_score}%</span></h3>
                <p className="text-[13px] text-white/65">{r.alignment_label}</p>
              </section>
            )}
            {r.spoiler_answer && (
              <section className="glass-lift p-5">
                <h3 className="mb-1 flex items-center gap-2 text-sm font-bold"><Scissors size={16} /> Save a Click — Spoiler <span className="chip">{r.spoiler_type}</span></h3>
                <p className="text-[15px] leading-relaxed text-white/92">{r.spoiler_answer}</p>
              </section>
            )}
          </> : <section className="glass p-8 text-center text-white/50"><ScanSearch className="mx-auto mb-3" size={36} />Press “Scan headline” to run the hybrid TF-IDF + 18-feature pipeline.</section>}
        </div>
      </div>
    </div>
  );
}
