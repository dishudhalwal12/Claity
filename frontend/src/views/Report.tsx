import { useQuery } from "@tanstack/react-query";
import { FileDown, GraduationCap } from "lucide-react";
import { api } from "../api/client";
import { ErrorBox } from "../components/shared";
import { ModelTable } from "./Benchmarks";

const CITATIONS = [
 "Biyani, P., Tsioutsiouliklis, K., & Blackmer, J. (2016). “8 amazing secrets for getting more clicks”: Detecting clickbaits in news streams using article layout. Proceedings of HCOMP.",
 "Chakraborty, A., Paranjape, B., Kakarla, S., & Ganguly, N. (2016). Stop clickbaiting! Surveying clickbaits in Twitter. ICWSM.",
 "Hagen, M., et al. (2022). Webis-Clickbait-22: A dataset for clickbait spoiling. CLEF 2022 Working Notes.",
 "Kulkarni, S., et al. (2020). YouTube clickbait detection using multimodal features. arXiv.",
 "Potthast, M., Köpsel, S., Stein, B., & Hagen, M. (2016). Clickbait corpus 2016. Webis.",
 "Potthast, M., et al. (2017). Webis-Clickbait-17. CLEF.",
];

export default function Report() {
  const q = useQuery({ queryKey: ["report"], queryFn: api.reportPreview });
  const ev = q.data?.evaluation;
  const md = q.data?.markdown ?? "";
  const ch4 = md.includes("## Chapter 4") ? md.slice(md.indexOf("## Chapter 4"), md.indexOf("## Chapter 5")) : "";
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-10 pb-40">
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
      <ErrorBox error={q.error} />
      {ev && <section className="glass mb-6 p-5"><h3 className="mb-3 text-sm font-semibold">Table 3 — Model comparison (live)</h3><ModelTable ev={ev} /></section>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="glass p-6">
          <h3 className="mb-3 text-sm font-semibold">Chapter 4 preview (auto-generated)</h3>
          <pre className="max-h-[640px] overflow-auto whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-white/80">{ch4 || (q.isLoading ? "Loading…" : "—")}</pre>
        </section>
        <aside className="space-y-5">
          <section className="glass p-5">
            <h3 className="mb-2 text-sm font-semibold">Pack contents</h3>
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-white/65">
              <li>Title page, Certificate & Declaration templates</li>
              <li>~600-word Abstract + Keywords</li>
              <li>Ch. 1 Introduction outline</li>
              <li>Ch. 2 Literature Review (APA)</li>
              <li>Ch. 3 Methodology (dataset / 18 features / 4 models)</li>
              <li>Ch. 4 Results with real metrics & confusion matrices</li>
              <li>Ch. 5 Findings · Ch. 6: 12 Recommendations, 7 Limitations</li>
              <li>APA Bibliography</li>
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
