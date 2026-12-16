import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Scissors, Link2 } from "lucide-react";
import { api } from "../api/client";
import { ErrorBox } from "../components/shared";
import type { SpoilerExample } from "../types";

export default function SpoilerStudio() {
  const [headline, setHeadline] = useState("Why did the mayor resign on Tuesday?");
  const [body, setBody] = useState("The mayor of Jaipur resigned on Tuesday after a council audit found irregularities in the road contract budget. She submitted her resignation to the governor at noon and said she would cooperate with the inquiry. The deputy mayor will serve as acting mayor until a by-election is held within 90 days.");
  const [url, setUrl] = useState("");
  const ex = useQuery({ queryKey: ["spoiler-examples"], queryFn: api.spoilerExamples });
  const m = useMutation({ mutationFn: () => api.spoiler(headline, body, url || undefined) });
  const r = m.data;
  const pick = (e: SpoilerExample) => { setHeadline(e.headline); setBody(e.body); setUrl(""); };
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-10 pb-40">
      <h1 className="text-2xl font-bold">Clickbait Spoiler Studio</h1>
      <p className="mb-5 text-sm text-white/55">Webis-Clickbait-22 style: answer the headline without the click. The engine types the spoiler (Phrase / Passage / Multi-part) and extracts the factual span.</p>
      <div className="mb-5 flex flex-wrap gap-2">
        {(ex.data?.examples ?? []).map((e, i) => <button key={i} onClick={() => pick(e)} className="chip hover:bg-white/15 max-w-full"><Scissors size={12} /><span className="max-w-[420px] truncate">{e.headline}</span><span className="text-[#5CE1E6]">{e.spoiler_type}</span></button>)}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">CLICKBAIT HEADLINE<input className="input mt-1.5" value={headline} onChange={(e) => setHeadline(e.target.value)} /></label>
          <label className="block text-[12px] font-semibold text-white/60">ARTICLE BODY<textarea className="input mt-1.5 min-h-[170px]" value={body} onChange={(e) => setBody(e.target.value)} /></label>
          <label className="block text-[12px] font-semibold text-white/60">OR ARTICLE URL<input className="input mt-1.5" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
          <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}><Scissors size={16} />{m.isPending ? "Spoiling…" : "Spoil this headline"}</button>
          <button className="btn-ghost ml-2" onClick={() => { setHeadline("7 Ways to Sleep Better Tonight"); setBody(body); }}><Link2 size={14} />Try a listicle (Multi-part)</button>
          <ErrorBox error={m.error} />
        </section>
        <div className="space-y-5">
          {r ? <>
            <section className="glass-lift p-6">
              <p className="mb-2 text-[11px] uppercase tracking-[0.16em] text-white/50">Save a Click — Spoiler</p>
              <span className="chip mb-3 border-[#5CE1E6]/40 text-[#5CE1E6]">{r.spoiler_type}</span>
              <p className="text-[19px] font-medium leading-relaxed">{r.spoiler_answer}</p>
            </section>
            <section className="glass p-5">
              <h3 className="mb-2 text-sm font-semibold">Headline–body alignment</h3>
              <div className="mb-1 flex justify-between text-[12px] text-white/55"><span>{r.alignment_label}</span><span className="num text-white">{r.alignment_score}%</span></div>
              <div className="h-3 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${r.alignment_score ?? 0}%`, background: "linear-gradient(90deg,#FF5A4E,#fff,#5CE1E6)" }} /></div>
              <p className="mt-3 text-[13px] text-white/65">Risk {r.risk_score}% · {r.verdict} · {r.tactic}</p>
              {!!r.top_sentences?.length && <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-white/60">{r.top_sentences.map((s, i) => <li key={i}>{s}</li>)}</ul>}
            </section>
          </> : <section className="glass p-8 text-center text-white/50"><Scissors className="mx-auto mb-3" size={34} />Pick an example or paste your own headline + body.</section>}
        </div>
      </div>
    </div>
  );
}
