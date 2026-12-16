import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Youtube, UploadCloud, ImageIcon } from "lucide-react";
import { api } from "../api/client";
import { ErrorBox } from "../components/shared";

function fileToBase64(file: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
}

export default function YouTubeLab() {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("EXTREME Challenge Gone Wrong!!! You Won't Believe the Ending");
  const [desc, setDesc] = useState("A calm, factual documentary about beekeeping and hive health.");
  const [b64, setB64] = useState<string>("");
  const [preview, setPreview] = useState<string>("");
  const fileRef = useRef<HTMLInputElement>(null);
  const m = useMutation({ mutationFn: () => api.scanYouTube({ url: url || undefined, title, description: desc, thumbnail_base64: b64 || undefined }) });
  const r = m.data;
  const onFile = async (f: File | undefined) => { if (!f) return; setPreview(URL.createObjectURL(f)); setB64(await fileToBase64(f)); };
  const bar = (label: string, val: number, color: string) => (
    <div key={label}><div className="mb-1 flex justify-between text-[12px] text-white/60"><span>{label}</span><span className="num text-white">{val.toFixed(1)}</span></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, val)}%`, background: color }} /></div></div>
  );
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-10 pb-40">
      <h1 className="text-2xl font-bold">YouTube & Thumbnail Lab</h1>
      <p className="mb-5 text-sm text-white/55">Paste a YouTube URL (auto-fetches oEmbed title + thumbnail) or drop a thumbnail image — Pillow computes shock-palette, saturation, brightness, contrast and edge-clutter.</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass space-y-4 p-5">
          <label className="block text-[12px] font-semibold text-white/60">YOUTUBE URL<input className="input mt-1.5" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" /></label>
          <label className="block text-[12px] font-semibold text-white/60">VIDEO TITLE<input className="input mt-1.5" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="block text-[12px] font-semibold text-white/60">DESCRIPTION<input className="input mt-1.5" value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
          <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onFile(e.dataTransfer.files[0]); }}
            onClick={() => fileRef.current?.click()} role="button" tabIndex={0} aria-label="Upload thumbnail"
            className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-white/25 bg-white/[0.03] px-4 py-6 text-center text-white/60 hover:border-[#7C74FF]">
            {preview ? <img src={preview} alt="Thumbnail preview" className="max-h-44 rounded-xl object-contain" /> : <><UploadCloud size={30} /><span className="text-[13px]">Drag & drop a thumbnail, or click to upload</span></>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}><Youtube size={16} />{m.isPending ? "Analysing…" : "Analyse video"}</button>
          <ErrorBox error={m.error} />
        </section>
        <div className="space-y-5">
          {r?.thumbnail_url && !preview && <img src={r.thumbnail_url} alt="YouTube thumbnail" className="glass w-full rounded-[24px] p-2 object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />}
          {r ? <section className="glass p-6 text-center">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/45">Multimodal Misleading Score</p>
            <p className="num my-2 text-[64px] font-medium leading-none">{r.multimodal?.multimodal_misleading_score ?? r.risk_score}%</p>
            <p className="text-sm text-white/70">{r.headline}</p>
            <div className="mt-5 space-y-3 text-left">
              {bar("Title bait", r.multimodal?.title_bait ?? r.risk_score, "#FF5A4E")}
              {bar("Thumbnail exaggeration", r.multimodal?.thumbnail_exaggeration ?? 0, "#7C74FF")}
              {bar("Content mismatch", r.multimodal?.content_mismatch ?? 0, "#5CE1E6")}
            </div>
          </section> : <section className="glass p-8 text-center text-white/50"><ImageIcon className="mx-auto mb-3" size={34} />Visual diagnostics will appear here.</section>}
          {r?.visual && <section className="glass p-5">
            <h3 className="mb-3 text-sm font-semibold">Pillow visual diagnostics</h3>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
              {[["Shock palette", r.visual.shock_palette_ratio], ["Saturation", r.visual.mean_saturation], ["Brightness", r.visual.brightness], ["Contrast", r.visual.contrast], ["Edge density", r.visual.edge_density], ["Visual exaggeration (/100)", r.visual.visual_exaggeration_score / 100]].map(([k, v]) => (
                <div key={String(k)}><p className="text-[11px] text-white/45">{k}</p><p className="num text-lg font-semibold">{typeof v === "number" ? v.toFixed(3) : v}</p></div>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-white/50">Saturation histogram (5 bins): {r.visual.saturation_histogram.join(" · ")}</p>
          </section>}
        </div>
      </div>
    </div>
  );
}
