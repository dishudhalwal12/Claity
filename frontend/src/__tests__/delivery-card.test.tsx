import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { VerdictResultCard } from "../components/shared";
import type { ScanResult } from "../types";

const RESULT: ScanResult = {
  headline: "EXTREME Challenge Gone Wrong!!! You Won't Believe the Ending",
  risk_score: 88, probability: 0.88, verdict: "Clickbait", tactic: "Exaggerated YouTube / Viral",
  active_model: "roberta_transformer", model_profile: "full", alignment_source: "SBERT",
  model_comparison: { roberta_transformer: 0.93 },
  features: { informativeness_score: 1.2 },
  subscores: { baitness: 8.6, curiosity_gap: 9.1, sensationalism: 7.7, informativeness: 2.4 },
  tokens: [{ token: "EXTREME", type: "bait", weight: 1 }], explanation: "High clickbait risk",
  neutral_rewrite: "Challenge ends unexpectedly", bait_tokens: ["EXTREME"],
  latency_ms: 12, token_count: 8, model_confidence_f1: 0.9855,
  alignment_score: 22, alignment_label: "Misaligned", spoiler_type: "Passage", spoiler_answer: "It was about bees.",
  video_id: "dQw4w9WgXcQ", author: "Some Channel", thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  thumbnail_source: "url", transcript_status: "ok", transcript_char_count: 2048,
  multimodal: { multimodal_misleading_score: 81, title_bait: 88, thumbnail_exaggeration: 70, content_mismatch: 20, title_description_alignment: 80 },
  visual: { shock_palette_ratio: 0.4, mean_saturation: 0.5, brightness: 0.6, contrast: 0.5, edge_density: 0.3, visual_exaggeration_score: 70, saturation_histogram: [0.2, 0.2, 0.2, 0.2, 0.2] },
  delivery_card: {
    honesty_score_10: 2,
    promise: "Title claims a shocking ending.",
    delivery: "Transcript delivers a calm bee documentary.",
    gap_score: 20, padding_score: 18, ai_slop_score_10: 2, ai_slop_label: "Crisp",
    verdict_short: "Skip — hype outweighs payoff", source: "local_ml",
  },
};

describe("Phase 5 delivery card", () => {
  it("renders honesty, slop, promise and delivery above the fold", () => {
    render(<VerdictResultCard r={RESULT} isYoutube riskTestId="risk" />);
    expect(screen.getByTestId("delivery-card")).toBeInTheDocument();
    expect(screen.getByText(/Honesty 2\/10/)).toBeInTheDocument();
    expect(screen.getByText(/AI Slop 2\/10/)).toBeInTheDocument();
    expect(screen.getByText(/Title claims a shocking ending\./)).toBeInTheDocument();
    expect(screen.getByText(/calm bee documentary/)).toBeInTheDocument();
  });

  it("renders a crimson diagnostics banner when errors/llm_error are present", () => {
    const withErr = {
      ...RESULT,
      llm_error: "google_ai_studio model=gemini-3.5-flash-lite POST https://example.test -> HTTP 401: invalid key",
      errors: [
        { component: "llm", error: "google_ai_studio HTTP 401" },
        { component: "transcript", error: "no transcript available" },
      ],
    } as ScanResult;
    render(<VerdictResultCard r={withErr} isYoutube riskTestId="risk3" />);
    expect(screen.getByTestId("diagnostics-errors")).toBeInTheDocument();
    expect(screen.getByText(/Diagnostics \/ Errors/)).toBeInTheDocument();
    expect(screen.getAllByText(/HTTP 401/).length).toBeGreaterThan(0);
    expect(screen.getByText(/transcript: no transcript available/)).toBeInTheDocument();
  });

  it("renders nothing extra when delivery_card is absent", () => {
    render(<VerdictResultCard r={{ ...RESULT, delivery_card: null }} isYoutube riskTestId="risk2" />);
    expect(screen.queryByTestId("delivery-card")).not.toBeInTheDocument();
  });
});
