import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { extractYouTubeUrl, shouldProcessShare } from "../share";
import ShareResult from "../views/ShareResult";
import { api } from "../api/client";
import type { ScanResult } from "../types";

vi.mock("../api/client", () => ({ api: { scanYouTube: vi.fn() } }));
const mockScan = vi.mocked(api.scanYouTube);

const FIXTURE: ScanResult = {
  headline: "EXTREME Challenge Gone Wrong!!! You Won't Believe the Ending",
  risk_score: 88, probability: 0.88, verdict: "Clickbait", tactic: "Exaggerated YouTube / Viral",
  active_model: "Logistic Regression", model_comparison: { "Logistic Regression": 0.88 },
  features: { informativeness_score: 1.2 },
  subscores: { baitness: 9, curiosity_gap: 8, sensationalism: 7, informativeness: 1 },
  tokens: [], explanation: "High clickbait risk", neutral_rewrite: "Challenge ends unexpectedly",
  bait_tokens: ["EXTREME", "Won't Believe"], latency_ms: 12, token_count: 8, model_confidence_f1: 0.95,
  alignment_score: null, spoiler_type: null, spoiler_answer: "",
  video_id: "dQw4w9WgXcQ", author: "Some Channel",
  thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  thumbnail_source: "url", transcript_status: "ok", transcript_char_count: 2048,
  multimodal: { multimodal_misleading_score: 81, title_bait: 88, thumbnail_exaggeration: 70, content_mismatch: 20, title_description_alignment: 80 },
};

function renderShare(text: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ShareResult text={text} onClose={() => undefined} />
    </QueryClientProvider>,
  );
}

describe("extractYouTubeUrl", () => {
  it("extracts watch, youtu.be and shorts URLs from shared text", () => {
    expect(extractYouTubeUrl("check this https://www.youtube.com/watch?v=dQw4w9WgXcQ now")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(extractYouTubeUrl("youtu.be/dQw4w9WgXcQ")).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(extractYouTubeUrl("https://youtube.com/shorts/abc123XYZ9?feature=share")).toContain("youtube.com/shorts/abc123XYZ9");
    expect(extractYouTubeUrl("no link here, just chatter")).toBeNull();
    expect(extractYouTubeUrl(null)).toBeNull();
    expect(extractYouTubeUrl("")).toBeNull();
  });
  it("extracts mobile, live, youtu.be?si and title-prefixed Android share blobs (QA sweep)", () => {
    expect(extractYouTubeUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=12s")).toContain("m.youtube.com/watch");
    expect(extractYouTubeUrl("https://www.youtube.com/live/dQw4w9WgXcQ")).toContain("youtube.com/live/dQw4w9WgXcQ");
    expect(extractYouTubeUrl("Title https://youtu.be/dQw4w9WgXcQ?si=abc123")).toContain("youtu.be/dQw4w9WgXcQ");
    expect(extractYouTubeUrl("Me at the zoo https://youtu.be/jNQXAC9IVRw?si=test")).toContain("youtu.be/jNQXAC9IVRw");
  });
});

describe("shouldProcessShare dedupe", () => {
  it("blocks the same payload inside the window, allows after/new payloads", () => {
    const last = { url: "https://youtu.be/dQw4w9WgXcQ", at: 1000 };
    expect(shouldProcessShare(null, last.url, 1000)).toBe(true);
    expect(shouldProcessShare(last, last.url, 2000)).toBe(false);
    expect(shouldProcessShare(last, last.url, 5000)).toBe(true);
    expect(shouldProcessShare(last, "https://youtu.be/other12345", 1500)).toBe(true);
  });
});

describe("ShareResult", () => {
  beforeEach(() => { mockScan.mockReset(); });

  it("shows an inline error and never calls the API when no YouTube URL is shared", async () => {
    renderShare("just some text without a link");
    expect(await screen.findByText(/No YouTube link found/)).toBeInTheDocument();
    expect(mockScan).not.toHaveBeenCalled();
  });

  it("auto-scans a shared YouTube URL and renders the multimodal verdict", async () => {
    mockScan.mockResolvedValue(FIXTURE);
    renderShare("from youtube https://youtu.be/dQw4w9WgXcQ");
    await waitFor(() => expect(screen.getByTestId("share-multimodal").textContent).toBe("81%"));
    expect(mockScan).toHaveBeenCalledWith({ url: "https://youtu.be/dQw4w9WgXcQ" });
    expect(screen.getByText(/EXTREME Challenge Gone Wrong/)).toBeInTheDocument();
    expect(screen.getByText(/Captions/)).toBeInTheDocument();
  });

  it("renders verdict/risk before the details toggle and expands Model Comparison when clicked", async () => {
    mockScan.mockResolvedValue(FIXTURE);
    renderShare("from youtube https://youtu.be/dQw4w9WgXcQ");
    await waitFor(() => expect(screen.getByTestId("share-multimodal").textContent).toBe("81%"));
    const risk = screen.getByTestId("share-multimodal");
    const toggle = screen.getByRole("button", { name: /Model & Visual Details/ });
    // Risk/verdict must precede the toggle in document order (above the fold on mobile).
    expect(risk.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/Model Comparison/)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "true"));
    expect(await screen.findByText(/Model Comparison/)).toBeInTheDocument();
    expect(screen.getAllByText(/Logistic Regression/).length).toBeGreaterThan(0);
  });

  it("keeps Model & Visual Details collapsed by default and expands on click", async () => {
    mockScan.mockResolvedValue(FIXTURE);
    renderShare("from youtube https://youtu.be/dQw4w9WgXcQ");
    await waitFor(() => expect(screen.getByTestId("share-multimodal").textContent).toBe("81%"));
    const toggle = screen.getByRole("button", { name: /Model & Visual Details/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false"); // collapsed by default
    expect(screen.queryByText(/Shock palette/)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "true"));
    expect(screen.getByText(/Baitness/)).toBeInTheDocument();
  });
});
