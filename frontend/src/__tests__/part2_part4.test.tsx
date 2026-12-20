import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "../App";
import ExtensionShowcase from "../components/ExtensionShowcase";
import HistoryAnalytics from "../components/HistoryAnalytics";
import Channels from "../views/Channels";
import { AuthProvider } from "../context/AuthContext";
import { validateApiOverride } from "../api/client";
import type { ChannelsSummaryResponse, ScanRecord } from "../types";

function withProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.history.pushState({}, "", "/");
  vi.restoreAllMocks();
});

describe("validateApiOverride", () => {
  it("accepts https and localhost/127.0.0.1 only", () => {
    expect(validateApiOverride("https://baitlens-api.example.com/").ok).toBe(true);
    expect(validateApiOverride("http://localhost:8019").ok).toBe(true);
    expect(validateApiOverride("http://127.0.0.1:8019").ok).toBe(true);
    expect(validateApiOverride("http://evil.example.com").ok).toBe(false);
    expect(validateApiOverride("javascript:alert(1)").ok).toBe(false);
  });
});

describe("ExtensionShowcase", () => {
  it("toggles Original/Cleaned card and Verdict/Ask Video drawer tabs", () => {
    render(<ExtensionShowcase />);
    expect(screen.getByText(/I Tried This for 30 Days and It Ruined Everything/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Original" }));
    expect(screen.getByText(/I TRIED THIS FOR 30 DAYS AND IT RUINED EVERYTHING!!!/)).toBeInTheDocument();

    expect(screen.getByText(/Promise vs. Delivery:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Ask Video" }));
    expect(screen.getByText(/rate-limited for 24 hours/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /2:39/ }));
    expect(screen.getByText(/Preview jumped to 2:39/)).toBeInTheDocument();
  });
});

describe("Landing + /?yt= redirect + AuthModal", () => {
  it("renders Landing on / with Sample Demo Preview and opens/closes AuthModal", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({ status: "ok", service: "BaitLens", time: 0, model_profile: "full" }),
      }),
    );
    withProviders(<App />);
    expect(screen.getByRole("heading", { name: /Know before you press play\./i })).toBeInTheDocument();
    expect(screen.getAllByText(/Sample Demo Preview/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId("auth-signin-btn"));
    expect(screen.getByTestId("auth-modal")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("auth-modal")).not.toBeInTheDocument();
  });

  it("redirects /?yt=<url> to /app?yt=<url> and triggers Analyze", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "application/json" },
      json: async () => ({
        headline: "Redirected Video",
        risk_score: 22,
        probability: 0.22,
        verdict: "Legitimate",
        tactic: "Informational",
        active_model: "Logistic Regression",
        model_comparison: {},
        features: {},
        subscores: { baitness: 1, curiosity_gap: 1, sensationalism: 1, informativeness: 8 },
        tokens: [],
        explanation: "Clear title.",
        neutral_rewrite: null,
        bait_tokens: [],
        latency_ms: 10,
        token_count: 2,
        model_confidence_f1: 0.95,
        alignment_score: 90,
        spoiler_type: null,
        spoiler_answer: "",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    window.history.pushState({}, "", "/?yt=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ");
    withProviders(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/app"));
    expect(window.location.search).toContain("yt=");
    expect(await screen.findByRole("heading", { name: "Analyze" })).toBeInTheDocument();
  });
});

describe("HistoryAnalytics", () => {
  it("computes KPIs excluding packaging_only from AI Slop average", () => {
    const scans: ScanRecord[] = [
      {
        id: 1,
        headline: "Bait 1",
        source: "src1",
        channel: "youtube",
        risk_score: 80,
        verdict: "Clickbait",
        probability: 0.8,
        baitness: 8,
        curiosity_gap: 7,
        sensationalism: 8,
        informativeness: 2,
        tactic: "Curiosity Gap",
        model_name: "Logistic Regression",
        latency_ms: 12,
        created_at: null,
        extra: { evidence_status: "full", slop: { slop_padding_score: 60 } },
      },
      {
        id: 2,
        headline: "Unverified 2",
        source: "src2",
        channel: "youtube",
        risk_score: 20,
        verdict: "Unverified",
        probability: 0.2,
        baitness: 1,
        curiosity_gap: 1,
        sensationalism: 1,
        informativeness: 5,
        tactic: "Informational",
        model_name: "Logistic Regression",
        latency_ms: 12,
        created_at: null,
        extra: { evidence_status: "packaging_only", slop: { slop_padding_score: 90 } },
      },
    ];
    render(<HistoryAnalytics scans={scans} />);
    expect(screen.getByText("50.0%")).toBeInTheDocument(); // clickbait rate 1/2
    expect(screen.getByText("6.0/10")).toBeInTheDocument(); // only full scan slop
    expect(screen.getByText(/1 full scan\b/)).toBeInTheDocument();
  });
});

describe("Channels view", () => {
  it("renders deterministic grades and lets user expand scanned videos", async () => {
    const payload: ChannelsSummaryResponse = {
      total_channels: 1,
      total_videos: 2,
      grading_formula: "Composite = 0.65 * avg_risk_score + 0.35 * (clickbait_rate * 100)",
      channels: [
        {
          channel_name: "Signal Desk",
          channel_url: null,
          videos_scanned: 2,
          avg_risk_score: 18,
          clickbait_count: 0,
          clickbait_rate: 0,
          avg_slop_score: 2.5,
          credibility_grade: "A",
          last_scanned_at: "2026-12-20T00:00:00Z",
          recent_videos: [
            {
              id: 1,
              headline: "Quarterly transit report",
              source: "https://youtu.be/abcdefghijk",
              risk_score: 18,
              verdict: "Legitimate",
              ai_slop_score_10: 2.5,
              evidence_status: "full",
              created_at: "2026-12-20T00:00:00Z",
            },
          ],
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => payload,
      }),
    );
    const onRescan = vi.fn();
    withProviders(<Channels onRescanUrl={onRescan} />);
    expect(await screen.findByText("Signal Desk")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Videos/i }));
    expect(screen.getByText("Quarterly transit report")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Re-scan/i }));
    expect(onRescan).toHaveBeenCalledWith("https://youtu.be/abcdefghijk");
  });
});
