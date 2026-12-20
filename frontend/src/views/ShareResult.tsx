import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, Youtube } from "lucide-react";
import { api } from "../api/client";
import { extractYouTubeUrl } from "../share";
import { ErrorBox, VerdictResultCard, TechnicalEvidenceDrawer, VerdictSkeleton } from "../components/shared";

export default function ShareResult({ text, onClose }: { text: string; onClose: () => void }) {
  const url = useMemo(() => extractYouTubeUrl(text), [text]);
  const q = useQuery({
    queryKey: ["share-scan", url],
    queryFn: () => api.scanYouTube({ url: url ?? undefined }),
    enabled: url !== null,
  });
  const r = q.data;

  return (
    <div className="min-h-screen px-4 pt-4 pb-16">
      <div className="mx-auto w-full max-w-[640px] space-y-4">
        <header className="flex items-center justify-between">
          <button type="button" onClick={onClose} className="glass-soft flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold" aria-label="Back to BaitLens">
            <ArrowLeft size={16} /> Back
          </button>
          <p className="flex items-center gap-2 text-sm font-semibold text-white/80">
            <Youtube size={16} /> BaitLens verdict
          </p>
          <span className="w-16" />
        </header>

        {!url ? (
          <main className="space-y-4">
          <section className="glass space-y-4 p-6 text-center">
            <p className="text-[15px] font-semibold">No YouTube link found in the shared text</p>
            <p className="text-sm text-white/55">Share a YouTube video here and BaitLens will check its title, thumbnail and transcript for clickbait.</p>
            <button type="button" className="btn-primary" onClick={onClose}>Open BaitLens</button>
          </section>
          </main>
        ) : q.isPending ? (
          <main><VerdictSkeleton label="Analyzing video, transcript & thumbnail…" /></main>
        ) : q.isError ? (
          <main className="space-y-4">
            <ErrorBox error={q.error} />
            <button type="button" className="btn-primary" onClick={() => void q.refetch()}>
              <RefreshCw size={16} /> Retry
            </button>
          </main>
        ) : r ? (
          <main className="space-y-4">
            <VerdictResultCard r={r} isYoutube riskTestId="share-multimodal" />
            <TechnicalEvidenceDrawer r={r} isYoutube title="Model & Visual Details" />
          </main>
        ) : null}
      </div>
    </div>
  );
}
