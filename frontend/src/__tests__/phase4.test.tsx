import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Analyze from "../views/Analyze";
import { api } from "../api/client";
import type { Evaluation, ScanResult } from "../types";

vi.mock("../api/client", () => ({ api: { scanYouTube: vi.fn(), scanText: vi.fn(), scanUrl: vi.fn(), benchmarks: vi.fn(), askYouTube: vi.fn() } }));
const mockYt = vi.mocked(api.scanYouTube);
const mockText = vi.mocked(api.scanText);
const mockBench = vi.mocked(api.benchmarks);
const mockAsk = vi.mocked(api.askYouTube);

function makeResult(over: Partial<ScanResult> = {}): ScanResult {
  return {
    headline: "EXTREME Challenge Gone Wrong!!! You Won't Believe the Ending",
    risk_score: 81, probability: 0.81, verdict: "Clickbait", tactic: "Exaggerated YouTube / Viral",
    active_model: "roberta_transformer", model_profile: "full", alignment_source: "SBERT",
    model_comparison: { roberta_transformer: 0.93, "Logistic Regression": 0.88 },
    features: {}, subscores: { baitness: 8.6, curiosity_gap: 9.1, sensationalism: 7.7, informativeness: 2.4 },
    tokens: [{ token: "EXTREME", type: "bait", weight: 1 }], explanation: "High clickbait risk",
    neutral_rewrite: null, bait_tokens: ["EXTREME"],
    latency_ms: 12, token_count: 8, model_confidence_f1: 0.98,
    alignment_score: 22, spoiler_type: "Passage", spoiler_answer: "It was about bees.",
    video_id: "dQw4w9WgXcQ", author: "Some Channel", thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    transcript_status: "ok", transcript_char_count: 2048,
    multimodal: { multimodal_misleading_score: 81, title_bait: 88, thumbnail_exaggeration: 70, content_mismatch: 20, title_description_alignment: 80 },
    visual: { shock_palette_ratio: 0.4, mean_saturation: 0.5, brightness: 0.6, contrast: 0.5, edge_density: 0.3, visual_exaggeration_score: 7.8, saturation_histogram: [0.2, 0.2, 0.2, 0.2, 0.2] },
    ai_audit: { reasoning: "Title overpromises.", contradictions: ["Secret never revealed"], polished_spoiler: "It was about bees.", neutral_title: "Bee documentary" },
    payoff_timestamp_sec: 75, payoff_url: "https://youtu.be/dQw4w9WgXcQ?t=75", payoff_ratio: 0.5,
    viewer_action: "Skim — Jump to MM:SS",
    community_branding: { community_title: "Bee keeper tries backyard hives", votes: 42, title_drift_score: 63 },
    ...over,
  };
}

function renderAnalyze() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><Analyze /></QueryClientProvider>);
}

async function scanViaForm(result: ScanResult) {
  mockYt.mockResolvedValue(result);
  renderAnalyze();
  fireEvent.change(screen.getByPlaceholderText(/youtube\.com\/watch/), { target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  fireEvent.click(screen.getByRole("button", { name: /Analyze Video/ }));
  await waitFor(() => expect(screen.getByTestId("analyze-risk")).toBeInTheDocument(), { timeout: 10000 });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, "", "/");
  mockBench.mockResolvedValue({ models: {}, transformer_test_split: { status: "ok" } } as unknown as Evaluation);
});

describe("Phase 4 Analyze", () => {
  it("auto-scans when ?yt= deep link is present", async () => {
    mockYt.mockResolvedValue(makeResult());
    window.history.pushState({}, "", "/?yt=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ");
    renderAnalyze();
    await waitFor(() => expect(mockYt).toHaveBeenCalledWith({ url: "https://youtu.be/dQw4w9WgXcQ" }));
    await waitFor(() => expect(screen.getByTestId("analyze-risk")).toBeInTheDocument());
  });

  it("renders viewer chip, community title pill, jump button; hides null neutral rewrite", async () => {
    await scanViaForm(makeResult({ ai_audit: { reasoning: "Title overpromises.", contradictions: ["Secret never revealed"], polished_spoiler: "It was about bees.", neutral_title: "" } }));
    expect(screen.getByText(/Skim — Jump to 1:15/)).toBeInTheDocument();
    expect(screen.getByText(/Community Title/)).toBeInTheDocument();
    expect(screen.getByText(/Bee keeper tries backyard hives/)).toBeInTheDocument();
    expect(screen.queryByText(/Neutral rewrite:/)).not.toBeInTheDocument();
    const jump = screen.getByRole("button", { name: /Jump to 1:15/ });
    expect(jump).toBeInTheDocument(); // seeks the embedded player via onSeek
    expect(screen.getByText(/Payoff at 50% into video/)).toBeInTheDocument();
  });

  it("drawer shows raw 0-100 Pillow visual exaggeration (no x100 heuristic)", async () => {
    await scanViaForm(makeResult());
    fireEvent.click(screen.getByRole("tab", { name: /XAI & Ensemble/ }));
    await waitFor(() => expect(screen.getByText(/Pillow Thumbnail Diagnostics/)).toBeInTheDocument());
    expect(screen.getByText("7.8")).toBeInTheDocument();
  });

  it("Ask-this-video widget calls the ask endpoint and shows jump link", async () => {
    mockAsk.mockResolvedValue({
      answer: "The audit found irregularities in the road contract.",
      confidence: 0.87, timestamp_sec: 42, timestamp_label: "0:42",
      jump_url: "https://youtu.be/dQw4w9WgXcQ?t=42", evidence_excerpt: "The audit found irregularities.", source: "sbert_qa",
    });
    await scanViaForm(makeResult());
    fireEvent.click(screen.getByRole("tab", { name: /Ask Video/ }));
    const input = screen.getByPlaceholderText(/Ask a question or find a moment/);
    fireEvent.change(input, { target: { value: "What did the audit find?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/ }));
    expect(await screen.findByText(/audit found irregularities in the road contract/)).toBeInTheDocument();
    expect(mockAsk).toHaveBeenCalledWith(expect.objectContaining({ question: "What did the audit find?" }));
    expect(screen.getByRole("button", { name: /Jump to 0:42/ })).toBeInTheDocument();
  });

  it("A/B comparator declares the lower-risk title cleaner", async () => {
    renderAnalyze();
    fireEvent.click(screen.getByRole("tab", { name: /Headline \/ Article/ }));
    fireEvent.click(screen.getByRole("button", { name: /Compare 2 Titles/ }));
    mockText
      .mockResolvedValueOnce(makeResult({ headline: "SHOCKING Secret Doctors Hate!!!", risk_score: 88, verdict: "Clickbait", neutral_rewrite: "Doctors question remedy claims" }))
      .mockResolvedValueOnce(makeResult({ headline: "City council approves metro extension in 14-to-3 vote", risk_score: 12, verdict: "Legitimate", neutral_rewrite: null }));
    fireEvent.change(screen.getByPlaceholderText(/First headline/), { target: { value: "SHOCKING Secret Doctors Hate!!!" } });
    fireEvent.change(screen.getByPlaceholderText(/Second headline/), { target: { value: "City council approves metro extension in 14-to-3 vote" } });
    fireEvent.click(screen.getByRole("button", { name: /Compare Titles/ }));
    await waitFor(() => expect(screen.getAllByText(/Cleaner title/)).toHaveLength(1));
    expect(screen.getByText(/City council approves metro extension in 14-to-3 vote/)).toBeInTheDocument();
  });
});
