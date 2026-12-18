import type { AskResult, BatchResult, Evaluation, Overview, ScanRecord, ScanResult, SpoilerExample } from "../types";

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${API_BASE}${path}`, init);
  if (!r.ok) { const t = await r.text(); throw new Error(`API ${r.status}: ${t.slice(0, 300)}`); }
  return (await r.json()) as T;
}
const post = <T>(path: string, body: unknown) => req<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  overview: () => req<Overview>("/api/dashboard/overview"),
  benchmarks: () => req<Evaluation>("/api/models/benchmarks"),
  scans: (q = "") => req<{ scans: ScanRecord[]; count: number }>(`/api/scans?limit=200${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  deleteScan: (id: number) => req(`/api/scans/${id}`, { method: "DELETE" }),
  scanText: (headline: string, body: string, channel: string, modelName?: string) => post<ScanResult>("/api/scan/text", { headline, body: body || undefined, channel, model_name: modelName }),
  scanUrl: (url: string) => post<ScanResult>("/api/scan/url", { url }),
  scanYouTube: (payload: { url?: string; title?: string; description?: string; transcript?: string; thumbnail_base64?: string }) => post<ScanResult>("/api/scan/youtube", payload),
  askYouTube: (payload: { video_id?: string; url?: string; question: string }) => post<AskResult>("/api/scan/youtube/ask", payload),
  spoiler: (headline: string, body: string, url?: string) => post<ScanResult>("/api/spoiler", { headline: headline || undefined, body: body || undefined, url: url || undefined }),
  spoilerExamples: () => req<{ examples: SpoilerExample[] }>("/api/spoiler/examples"),
  demoHeadlines: () => req<{ headlines: string[] }>("/api/demo/headlines"),
  batchDemo: () => post<BatchResult>("/api/scan/batch/demo", {}),
  batchFile: async (file: File) => { const fd = new FormData(); fd.append("file", file); return req<BatchResult>("/api/scan/batch", { method: "POST", body: fd }); },
  reportPreview: () => req<{ markdown: string; evaluation: Evaluation }>("/api/research/report-preview"),
  reportUrl: (fmt: string) => `${API_BASE}/api/research/export-report?fmt=${fmt}`,
};

export function downloadText(name: string, text: string, mime = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function downloadSvgAsPng(containerId: string, name: string) {
  const svg = document.querySelector(`#${containerId} svg`);
  if (!svg) return;
  const xml = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = img.width * 2; c.height = img.height * 2;
    const ctx = c.getContext("2d"); if (!ctx) return;
    ctx.fillStyle = "#10111a"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = name; a.click();
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
}
