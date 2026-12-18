import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TokenHighlighter from "../components/TokenHighlighter";
import { ModelTable } from "../views/Benchmarks";
import Analyze from "../views/Analyze";
import { AiAuditPanel, modelBadge, transcriptSourceLabel } from "../components/shared";
import { api } from "../api/client";
import type { Evaluation, ScanResult } from "../types";

vi.mock("../api/client", () => ({ api: { scanYouTube: vi.fn(), scanText: vi.fn(), scanUrl: vi.fn(), benchmarks: vi.fn() } }));
const mockYt = vi.mocked(api.scanYouTube);
const mockBench = vi.mocked(api.benchmarks);

const sub = { baitness: 8.6, curiosity_gap: 9.1, sensationalism: 7.7, informativeness: 2.4 };

const RESULT: ScanResult = {
  headline: "EXTREME Challenge Gone Wrong!!! You Won't Believe the Ending",
  risk_score: 88, probability: 0.88, verdict: "Clickbait", tactic: "Exaggerated YouTube / Viral",
  active_model: "roberta_transformer", model_profile: "full", alignment_source: "SBERT",
  model_comparison: { roberta_transformer: 0.93, "Logistic Regression": 0.88 },
  features: { informativeness_score: 1.2 }, subscores: sub,
  tokens: [{ token: "EXTREME", type: "bait", weight: 1 }], explanation: "High clickbait risk",
  neutral_rewrite: "Challenge ends unexpectedly", bait_tokens: ["EXTREME"],
  latency_ms: 12, token_count: 8, model_confidence_f1: 0.9855,
  alignment_score: 22, alignment_label: "Misaligned", spoiler_type: "Passage", spoiler_answer: "It was about bees.",
  video_id: "dQw4w9WgXcQ", author: "Some Channel", thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  thumbnail_source: "url", transcript_status: "ok", transcript_char_count: 2048,
  multimodal: { multimodal_misleading_score: 81, title_bait: 88, thumbnail_exaggeration: 70, content_mismatch: 20, title_description_alignment: 80 },
  visual: { shock_palette_ratio: 0.4, mean_saturation: 0.5, brightness: 0.6, contrast: 0.5, edge_density: 0.3, visual_exaggeration_score: 70, saturation_histogram: [0.2, 0.2, 0.2, 0.2, 0.2] },
  ai_audit: { reasoning: "Title overpromises.", contradictions: ["Secret never revealed"], polished_spoiler: "It was about bees.", neutral_title: "Bee documentary" },
};

function renderAnalyze() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><Analyze /></QueryClientProvider>);
}

describe("TokenHighlighter", () => {
  it("marks bait tokens in coral and informative tokens in emerald-mint", () => {
    render(<TokenHighlighter tokens={[
      { token: "SHOCKING", type: "bait", weight: 1 },
      { token: "Secret", type: "bait", weight: 1 },
      { token: "council", type: "info", weight: -1 },
      { token: "the", type: "neutral", weight: 0 },
    ]} />);
    expect(screen.getByText(/SHOCKING/)).toBeInTheDocument();
    expect(screen.getByText(/council/)).toBeInTheDocument();
    expect(screen.getByText(/Bait trigger/)).toBeInTheDocument();
  });
});

describe("Phase 3 badges + AI audit", () => {
  it("maps model badge and transcript source labels", () => {
    expect(modelBadge("roberta_transformer")).toBe("RoBERTa-Local");
    expect(modelBadge("Logistic Regression")).toBe("Logistic Regression");
    expect(transcriptSourceLabel("whisper_fallback")).toBe("Whisper Fallback");
    expect(transcriptSourceLabel("ok")).toBe("Captions");
  });
  it("renders AI audit panel with contradictions and hides when absent", () => {
    const { rerender } = render(<AiAuditPanel audit={{ reasoning: "Title overpromises.", contradictions: ["Secret never revealed"], polished_spoiler: "It was about bees.", neutral_title: "Bee documentary" }} />);
    expect(screen.getByText(/Cloud AI Audit/)).toBeInTheDocument();
    expect(screen.getByText(/Secret never revealed/)).toBeInTheDocument();
    expect(screen.getByText(/It was about bees\./)).toBeInTheDocument();
    rerender(<AiAuditPanel audit={null} />);
    expect(screen.queryByText(/Cloud AI Audit/)).not.toBeInTheDocument();
  });
  it("contradictionsOnly variant shows just the claim-vs-transcript callout", () => {
    render(<AiAuditPanel contradictionsOnly audit={{ reasoning: "Hidden in this variant.", contradictions: ["Promise unfulfilled"], polished_spoiler: "Hidden spoiler.", neutral_title: "Hidden title." }} />);
    expect(screen.getByText(/Claim vs\. Transcript/)).toBeInTheDocument();
    expect(screen.getByText(/Promise unfulfilled/)).toBeInTheDocument();
    expect(screen.queryByText(/Hidden in this variant\./)).not.toBeInTheDocument();
  });
});

describe("Analyze progressive disclosure", () => {
  it("defaults to YouTube tab and keeps Technical Details collapsed until clicked", async () => {
    mockYt.mockReset(); mockBench.mockReset();
    mockBench.mockResolvedValue({ models: {}, transformer_test_split: { status: "ok" } } as unknown as Evaluation);
    mockYt.mockResolvedValue(RESULT);
    renderAnalyze();
    expect(screen.getByRole("tab", { name: /YouTube Video/ })).toBeInTheDocument();
    const urlInput = screen.getByPlaceholderText(/youtube\.com\/watch/);
    fireEvent.change(urlInput, { target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
    fireEvent.click(screen.getByRole("button", { name: /Analyze Video/ }));
    await waitFor(() => expect(screen.getByTestId("analyze-risk")).toBeInTheDocument(), { timeout: 10000 });
    expect(screen.getByText(/Claim vs\. Transcript/)).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: /Technical Details & Model Evidence/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false"); // collapsed by default
    expect(screen.queryByText(/Pillow Thumbnail Diagnostics/)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "true"));
    expect(screen.getByText(/RoBERTa \(Local DL\)/)).toBeInTheDocument();
    expect(screen.getByText(/Pillow Thumbnail Diagnostics/)).toBeInTheDocument();
  });
});

const EV: Evaluation = {
  best_model: "Logistic Regression",
  models: { "Logistic Regression": { accuracy: 0.9521, precision: 0.978, recall: 0.925, f1: 0.9507, roc_auc: 0.9953, cv_mean: 0.94, cv_std: 0.02, cv_scores: [], confusion_matrix: [[235, 5], [20, 220]], avg_inference_ms: 0.04 } },
  roc_curves: {}, tactic_breakdown: {}, top_features: [], dataset: { n: 2400, clickbait: 1200, genuine: 1200, spoiler_pairs: 120, seed: 42 }, feature_names: [],
};

describe("Benchmarks ModelTable", () => {
  it("renders all metric columns and marks the best model", () => {
    render(<ModelTable ev={EV} />);
    expect(screen.getByText(/Logistic Regression/)).toBeInTheDocument();
    expect(screen.getByText("best")).toBeInTheDocument();
    expect(screen.getByText("0.9507")).toBeInTheDocument();
    expect(screen.getByText(/ROC-AUC/)).toBeInTheDocument();
  });
});
