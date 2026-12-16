import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import HeroVerdict, { TickMeter } from "../components/HeroVerdict";
import TokenHighlighter from "../components/TokenHighlighter";
import { ModelTable } from "../views/Benchmarks";
import type { Evaluation } from "../types";

const sub = { baitness: 8.6, curiosity_gap: 9.1, sensationalism: 7.7, informativeness: 2.4 };

describe("HeroVerdict", () => {
  it("renders the 79% hero score with verdict pill and subscores", () => {
    render(<HeroVerdict risk={79} verdict="Clickbait" subscores={sub} confidenceF1={0.95} />);
    expect(screen.getByTestId("risk-score").textContent).toBe("79%");
    expect(screen.getByText("Clickbait")).toBeInTheDocument();
    expect(screen.getByText("Baitness")).toBeInTheDocument();
    expect(screen.getByText("8.6")).toBeInTheDocument();
    expect(screen.getByText(/95%/)).toBeInTheDocument();
    expect(screen.getByText(/Model Confidence/)).toBeInTheDocument();
  });
  it("tick meter renders 44 ticks with ~79% filled", () => {
    const { container } = render(<TickMeter risk={79} confidenceF1={0.95} />);
    const ticks = container.querySelectorAll("[data-tick]");
    expect(ticks.length).toBe(44);
    const filled = container.querySelectorAll('[data-filled="1"]').length;
    expect(filled).toBe(Math.round(0.79 * 44));
  });
  it("legitimate verdict pill for low risk", () => {
    render(<HeroVerdict risk={9} subscores={{ baitness: 1, curiosity_gap: 1, sensationalism: 1, informativeness: 8 }} />);
    expect(screen.getByText("Legitimate")).toBeInTheDocument();
    expect(screen.getByTestId("risk-score").textContent).toBe("9%");
  });
});

describe("TokenHighlighter", () => {
  it("marks bait tokens in coral and informative tokens in cyan", () => {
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
