import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, FileDown, GraduationCap } from "lucide-react";
import { api } from "../api/client";
import { OfflineApiCard } from "../components/shared";
import type { View } from "../App";

const CITATIONS = [
 "Biyani, P., Tsioutsiouliklis, K., & Blackmer, J. (2016). “8 amazing secrets for getting more clicks”: Detecting clickbaits in news streams using article layout. Proceedings of HCOMP.",
 "Chakraborty, A., Paranjape, B., Kakarla, S., & Ganguly, N. (2016). Stop clickbaiting! Surveying clickbaits in Twitter. ICWSM.",
 "Hagen, M., et al. (2022). Webis-Clickbait-22: A dataset for clickbait spoiling. CLEF 2022 Working Notes.",
 "Kulkarni, S., et al. (2020). YouTube clickbait detection using multimodal features. arXiv.",
 "Potthast, M., Köpsel, S., Stein, B., & Hagen, M. (2016). Clickbait corpus 2016. Webis.",
 "Potthast, M., et al. (2017). Webis-Clickbait-17. CLEF.",
];

export default function Report({ go }: { go: (v: View) => void }) {
  const q = useQuery({ queryKey: ["report"], queryFn: api.reportPreview });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyErr, setCopyErr] = useState<string | null>(null);
  const ev = q.data?.evaluation;
  const md = q.data?.markdown ?? "";
  const ch4Start = md.indexOf("## Chapter 4");
  const ch5Start = md.indexOf("## Chapter 5");
  const ch4 = ch4Start >= 0 ? md.slice(ch4Start, ch5Start > ch4Start ? ch5Start : undefined) : "";

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(ch4 || md);
      setCopyErr(null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyErr("Clipboard unavailable — select and copy the text below.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pt-6 sm:px-5">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><GraduationCap /> Academic Report Studio</h1>
          <p className="text-sm text-white/55">Amity University Online project format — Chapter 4 auto-populated from the live trained models.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={api.reportUrl("md")} download><FileDown size={15} />Report Pack (.md)</a>
          <a className="btn-ghost" href={api.reportUrl("csv")} download>Metrics (.csv)</a>
          <a className="btn-ghost" href={api.reportUrl("json")} download>Evaluation (.json)</a>
        </div>
      </div>
      {q.isError && <div className="mb-6"><OfflineApiCard onRetry={() => void q.refetch()} /></div>}
      {ev && <section className="glass mb-6 flex flex-wrap items-center justify-between gap-3 p-5">
        <p className="text-sm text-white/70">Model comparison lives in Benchmarks (same live <code className="text-white/90">evaluation_report.json</code> source).</p>
        <button type="button" className="btn-ghost" onClick={() => go("benchmarks")}>View Benchmarks</button>
      </section>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="glass self-start p-6">
          <button type="button" onClick={() => setPreviewOpen((o) => !o)} aria-expanded={previewOpen} className="flex w-full items-center justify-between text-sm font-semibold">
            Preview Chapter 4 Draft
            <ChevronDown size={16} className={`shrink-0 text-white/50 transition-transform duration-300 ${previewOpen ? "rotate-180" : ""}`} />
          </button>
          {previewOpen && (
            <div className="mt-4">
              <button type="button" className="btn-ghost mb-3 !py-1.5" onClick={() => void copyMarkdown()}>
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy Markdown"}
              </button>
              {copyErr && <p className="mb-2 text-xs text-[#FCA5A5]">{copyErr}</p>}
              <pre className="whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-white/80">{ch4 || (q.isLoading ? "Loading…" : "—")}</pre>
            </div>
          )}
        </section>
        <aside className="space-y-5">
          <section className="glass p-5">
            <h3 className="mb-2 text-sm font-semibold">Pack contents</h3>
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-white/65">
              <li>Front matter, abstract, Ch. 1–6 with live metrics</li>
              <li>Dataset, 18 features, hybrid classical + DL methodology</li>
              <li>APA bibliography</li>
            </ul>
          </section>
          <section className="glass p-5">
            <h3 className="mb-2 text-sm font-semibold">Key APA references</h3>
            <ul className="space-y-2.5 text-[12px] leading-relaxed text-white/65">{CITATIONS.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
