import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "../App";
import BeforeAfterSlider from "../components/landing/BeforeAfterSlider";
import PipelineBento from "../components/landing/PipelineBento";
import UseCaseDeck from "../components/landing/UseCaseDeck";
import ExtensionShowcase from "../components/landing/ExtensionShowcase";
import LandingNav from "../components/landing/LandingNav";
import HistoryAnalytics from "../components/HistoryAnalytics";
import Channels from "../views/Channels";
import { AuthProvider } from "../context/AuthContext";
import { resolveApiBase, validateApiOverride } from "../api/client";
import { BENCHMARK_SNAPSHOT } from "../data/benchmarkSnapshot";
import type { ChannelsSummaryResponse, ScanRecord } from "../types";

function withProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>,
  );
}

const authState = vi.hoisted(() => ({
  user: null as null | {
    uid: string;
    displayName: string;
    email: string;
    photoURL: string | null;
    getIdToken: () => Promise<string>;
  },
  callback: null as ((u: unknown) => void) | null,
}));

const FAKE_USER = {
  uid: "test-uid",
  displayName: "Test User",
  email: "test@baitlens.local",
  photoURL: null,
  getIdToken: async () => "mock-token",
};

vi.mock("firebase/auth", () => ({
  getAuth: () => ({}),
  GoogleAuthProvider: class MockGoogleProvider {},
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    authState.callback = cb;
    cb(authState.user);
    return () => undefined;
  },
  browserLocalPersistence: {},
  setPersistence: vi.fn(async () => undefined),
  createUserWithEmailAndPassword: vi.fn(async () => ({ user: authState.user })),
  signInWithEmailAndPassword: vi.fn(async () => ({ user: authState.user })),
  signInWithPopup: vi.fn(async () => ({ user: authState.user })),
  signInWithRedirect: vi.fn(async () => undefined),
  getRedirectResult: vi.fn(async () => null),
  signOut: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

vi.mock("../lib/firebase", () => ({
  auth: {},
  db: {},
  googleProvider: {},
  isFirebaseConfigured: true,
  firebaseApp: {},
}));

vi.mock("firebase/firestore", () => ({
  getFirestore: () => ({}),
  doc: (..._args: unknown[]) => ({}),
  collection: (..._args: unknown[]) => ({}),
  setDoc: vi.fn(async () => undefined),
  deleteDoc: vi.fn(async () => undefined),
  addDoc: vi.fn(async () => ({ id: "mock-doc" })),
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => ({}) })),
  getDocs: vi.fn(async () => ({ docs: [] })),
  query: (...args: unknown[]) => args[0],
  orderBy: () => ({}),
  serverTimestamp: () => ({}),
}));

beforeEach(() => {
  window.history.pushState({}, "", "/");
  authState.user = null;
  authState.callback = null;
  vi.restoreAllMocks();
});

describe("validateApiOverride", () => {
  it("accepts https, loopback, and private-LAN http; rejects public http", () => {
    expect(validateApiOverride("https://baitlens-api.example.com/").ok).toBe(true);
    expect(validateApiOverride("http://localhost:8019").ok).toBe(true);
    expect(validateApiOverride("http://127.0.0.1:8019").ok).toBe(true);
    expect(validateApiOverride("http://192.168.1.20:8019").ok).toBe(true);
    expect(validateApiOverride("http://10.0.0.5:8019").ok).toBe(true);
    expect(validateApiOverride("http://172.20.0.5:8019").ok).toBe(true);
    expect(validateApiOverride("http://172.32.0.5:8019").ok).toBe(false);
    expect(validateApiOverride("http://8.8.8.8:8019").ok).toBe(false);
    expect(validateApiOverride("http://evil.example.com").ok).toBe(false);
    expect(validateApiOverride("javascript:alert(1)").ok).toBe(false);
  });

  it("resolveApiBase: public https without env/override is unconfigured_hosted (zero loopback fetch)", () => {
    const res = resolveApiBase({
      location: { protocol: "https:", hostname: "baitlens-rose.vercel.app" },
      envUrl: undefined,
      override: null,
    });
    expect(res).toEqual({ mode: "unconfigured_hosted", base: "" });
  });

  it("resolveApiBase: loopback env baked into a hosted build still resolves unconfigured_hosted", () => {
    const res = resolveApiBase({
      location: { protocol: "https:", hostname: "baitlens-rose.vercel.app" },
      envUrl: "http://localhost:8019",
      override: null,
    });
    expect(res).toEqual({ mode: "unconfigured_hosted", base: "" });
  });

  it("resolveApiBase: LAN page host auto-derives :8019 on the same host (A4)", () => {
    const res = resolveApiBase({
      location: { protocol: "http:", hostname: "192.168.1.20" },
      envUrl: "http://localhost:8019",
      override: null,
    });
    expect(res).toEqual({ mode: "local", base: "http://192.168.1.20:8019" });
  });

  it("resolveApiBase: override wins, then env on public https", () => {
    expect(
      resolveApiBase({
        location: { protocol: "https:", hostname: "baitlens-rose.vercel.app" },
        envUrl: "https://api.example.com",
        override: "http://192.168.1.9:8019",
      }),
    ).toEqual({ mode: "override", base: "http://192.168.1.9:8019" });
    expect(
      resolveApiBase({
        location: { protocol: "https:", hostname: "baitlens-rose.vercel.app" },
        envUrl: "https://api.example.com/",
        override: null,
      }),
    ).toEqual({ mode: "env", base: "https://api.example.com" });
  });
});

describe("BeforeAfterSlider", () => {
  it("renders real local photographic pair images", () => {
    const { container } = render(<BeforeAfterSlider />);
    const srcs = [...container.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    expect(srcs).toContain("/showcase/card-01-before.webp");
    expect(srcs).toContain("/showcase/card-01-after.webp");
    expect(srcs).toContain("/showcase/card-12-before.webp");
    expect(srcs.every((s) => s?.startsWith("/showcase/"))).toBe(true);
  });

  it("supports keyboard steps and Original/Split/Cleaned snap pills", () => {
    render(<BeforeAfterSlider />);
    const slider = screen.getByRole("slider", {
      name: /Compare original clickbait feed and BaitLens cleaned feed/i,
    });
    expect(slider).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Original" }));
    expect(slider).toHaveAttribute("aria-valuenow", "100");

    fireEvent.click(screen.getByRole("button", { name: "Cleaned" }));
    expect(slider).toHaveAttribute("aria-valuenow", "0");

    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(slider).toHaveAttribute("aria-valuenow", "50");

    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider).toHaveAttribute("aria-valuenow", "55");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider).toHaveAttribute("aria-valuenow", "50");
  });
});

describe("PipelineBento", () => {
  it("toggles model keycaps and displays real benchmark metrics", () => {
    render(<PipelineBento ev={BENCHMARK_SNAPSHOT} isLive={false} />);
    const histBtn = screen.getByRole("button", { name: /HistGB/i });
    const logregBtn = screen.getByRole("button", { name: /LogReg/i });
    const robertaBtn = screen.getByRole("button", { name: /RoBERTa.*0\.9855/ });

    expect(robertaBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/0\.9855 F1/)).toBeInTheDocument();

    fireEvent.click(histBtn);
    expect(histBtn).toHaveAttribute("aria-pressed", "true");
    expect(robertaBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/0\.9576 F1/)).toBeInTheDocument();

    fireEvent.click(logregBtn);
    expect(logregBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/0\.9550 F1/)).toBeInTheDocument();
  });

  it("exposes the rotary slop knob and pause toggle", () => {
    render(<PipelineBento ev={BENCHMARK_SNAPSHOT} isLive={false} />);
    const knob = screen.getByLabelText(/AI slop sensitivity/i);
    fireEvent.change(knob, { target: { value: "8" } });
    expect(screen.getByText(/AI Slop sensitivity: 8\/10/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Pause machine animation/i }));
    expect(screen.getByRole("button", { name: /Play machine animation/i })).toBeInTheDocument();
  });
});

describe("UseCaseDeck", () => {
  it("renders 4 sticky stacked cards and activates via the progress rail", () => {
    render(<UseCaseDeck go={vi.fn()} />);
    expect(screen.getByTestId("usecase-card-01")).toBeInTheDocument();
    expect(screen.getByTestId("usecase-card-04")).toBeInTheDocument();
    expect(screen.getByText("Skip hype, jump to payoff")).toBeInTheDocument();
    expect(screen.getByText("Zero fake metrics")).toBeInTheDocument();
    expect(screen.getByTestId("usecase-progress-01")).toHaveAttribute("aria-current", "true");

    fireEvent.click(screen.getByTestId("usecase-progress-03"));
    expect(screen.getByTestId("usecase-progress-03")).toHaveAttribute("aria-current", "true");
    expect(screen.getByTestId("usecase-card-03")).toHaveAttribute("aria-current", "true");
  });
});

describe("LandingNav", () => {
  it("renders a minimal bar: brand, Launch App, and no center dropdowns", () => {
    const go = vi.fn();
    withProviders(
      <LandingNav
        go={go}
        user={null}
        onSignIn={vi.fn()}
        onLogout={vi.fn()}
        onOpenLibrary={vi.fn()}
        onOpenPalette={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /BaitLens home/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Workspace/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Launch App/i }));
    expect(go).toHaveBeenCalledWith("analyze");
  });

  it("keeps Sign In contract on the landing header", () => {
    const onSignIn = vi.fn();
    withProviders(
      <LandingNav
        go={vi.fn()}
        user={null}
        onSignIn={onSignIn}
        onLogout={vi.fn()}
        onOpenLibrary={vi.fn()}
        onOpenPalette={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("auth-signin-btn"));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it("Google sign-in is popup-first and does not redirect on success", async () => {
    const { signInWithPopup, signInWithRedirect } = await import("firebase/auth");
    const { useAuth } = await import("../context/AuthContext");
    function Probe() {
      const a = useAuth();
      return (
        <button onClick={() => void a.signInGoogle()}>
          google-probe
        </button>
      );
    }
    withProviders(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "google-probe" }));
    await waitFor(() => expect(vi.mocked(signInWithPopup)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(signInWithRedirect)).not.toHaveBeenCalled();
  });

  it("Google sign-in falls back to redirect only on auth/popup-blocked", async () => {
    const { signInWithPopup, signInWithRedirect } = await import("firebase/auth");
    const blocked = Object.assign(new Error("popup blocked"), { code: "auth/popup-blocked" });
    vi.mocked(signInWithPopup).mockRejectedValueOnce(blocked);
    const { useAuth } = await import("../context/AuthContext");
    function Probe() {
      const a = useAuth();
      return (
        <button onClick={() => void a.signInGoogle()}>
          google-probe
        </button>
      );
    }
    withProviders(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "google-probe" }));
    await waitFor(() => expect(vi.mocked(signInWithRedirect)).toHaveBeenCalledTimes(1));
    expect(window.sessionStorage.getItem("baitlens_oauth_redirect_pending")).toBe("1");
  });

  it("popup-closed-by-user surfaces a visible authError banner", async () => {
    const { signInWithPopup } = await import("firebase/auth");
    const closed = Object.assign(new Error("closed"), { code: "auth/popup-closed-by-user" });
    vi.mocked(signInWithPopup).mockRejectedValueOnce(closed);
    const { useAuth } = await import("../context/AuthContext");
    function Probe() {
      const a = useAuth();
      return (
        <>
          <button onClick={() => void a.signInGoogle()}>google-probe</button>
          {a.authError ? <div data-testid="probe-auth-error">{a.authError.message} [{a.authError.code}]</div> : null}
        </>
      );
    }
    withProviders(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "google-probe" }));
    expect(await screen.findByTestId("probe-auth-error")).toHaveTextContent(
      "Sign-in window was closed before finishing",
    );
    expect(screen.getByTestId("probe-auth-error")).toHaveTextContent("[auth/popup-closed-by-user]");
  });
});

describe("ExtensionShowcase", () => {
  it("switches Verdict/Ask Video tabs, simulates missing captions, and seeks timestamp", () => {
    render(<ExtensionShowcase />);
    expect(screen.getByTestId("mock-player-time")).toHaveTextContent("00:00 / 12:36");
    fireEvent.click(screen.getByRole("button", { name: /Jump 2:39/i }));
    expect(screen.getByTestId("mock-player-time")).toHaveTextContent("02:39 / 12:36");

    fireEvent.click(screen.getByRole("button", { name: /Simulate Missing Captions/i }));
    expect(screen.getByText(/Unverified — No Captions/i)).toBeInTheDocument();
    expect(screen.getByText(/Transcribe Audio \(Whisper\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Ask Video" }));
    expect(screen.getByText(/Capture-phase key isolation/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "[00:18]" }));
    expect(screen.getByTestId("mock-player-time")).toHaveTextContent("00:18 / 12:36");
  });
});

describe("Landing + /?yt= redirect + AuthModal", () => {
  it("renders redesigned Landing on / and opens/closes AuthModal", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({ status: "ok", service: "BaitLens", time: 0, model_profile: "full" }),
      }),
    );
    withProviders(<App />);
    expect(screen.getByRole("heading", { name: /Meet\s+BaitLens/i })).toBeInTheDocument();
    expect(screen.getByTestId("feed-wipe-slider")).toBeInTheDocument();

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
    // Signed out: the deep link is held behind the sign-in wall, not dropped.
    expect(
      await screen.findByRole("heading", { name: /Sign in to access BaitLens Workspace/i }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
    act(() => authState.callback?.(FAKE_USER));
    await waitFor(() => expect(window.location.pathname).toBe("/app"));
    expect(window.location.search).toContain("yt=");
    expect(await screen.findByRole("heading", { name: "Analyze" })).toBeInTheDocument();
  });
});

describe("Sign-In Wall", () => {
  it.each(["/app", "/batch", "/channels", "/benchmarks", "/report"])(
    "blocks direct visit to %s while signed out",
    async (path) => {
      window.history.pushState({}, "", path);
      withProviders(<App />);
      expect(
        await screen.findByRole("heading", { name: /Sign in to access BaitLens Workspace/i }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Analyze" })).not.toBeInTheDocument();
      cleanup();
    },
  );

  it("signed-in direct visit to /app renders the workspace", async () => {
    authState.user = FAKE_USER;
    window.history.pushState({}, "", "/app");
    withProviders(<App />);
    expect(await screen.findByRole("heading", { name: "Analyze" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Sign in to access BaitLens Workspace/i }),
    ).not.toBeInTheDocument();
  });

  it("Launch Analyzer opens the sign-in modal instead of routing", async () => {
    withProviders(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: /Launch Analyzer/ }))[0]);
    expect(await screen.findByTestId("auth-modal")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("Chrome Extension opens the sign-in modal instead of installing", async () => {
    withProviders(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Chrome Extension/ }));
    expect(await screen.findByTestId("auth-modal")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("Copy setup script is gated behind sign-in", async () => {
    withProviders(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /More analyzer options/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Copy \.\/setup_and_run\.sh/ }));
    expect(await screen.findByTestId("auth-modal")).toBeInTheDocument();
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
    expect(screen.getByText("50.0%")).toBeInTheDocument();
    expect(screen.getByText("6.0/10")).toBeInTheDocument();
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

describe("Auth error visibility + pending lifecycle (A1, A13, A14)", () => {
  it("getRedirectResult rejection renders the top-level auth error banner with code + retry", async () => {
    const { getRedirectResult } = await import("firebase/auth");
    const failure = Object.assign(new Error("domain not authorized"), {
      code: "auth/unauthorized-domain",
    });
    vi.mocked(getRedirectResult).mockRejectedValueOnce(failure);
    withProviders(<App />);
    const banner = await screen.findByTestId("auth-error-banner");
    expect(banner).toHaveTextContent("auth/unauthorized-domain");
    expect(screen.getByTestId("auth-error-retry")).toBeInTheDocument();
  });

  it("closing AuthModal clears pending session flags so later sign-in fires nothing stale (A14)", async () => {
    withProviders(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: /Launch Analyzer/ }))[0]);
    expect(await screen.findByTestId("auth-modal")).toBeInTheDocument();
    expect(window.sessionStorage.getItem("baitlens_pending_route")).toBe("analyze");
    fireEvent.click(screen.getByRole("button", { name: /Close sign in modal/i }));
    await waitFor(() => expect(screen.queryByTestId("auth-modal")).not.toBeInTheDocument());
    expect(window.sessionStorage.getItem("baitlens_pending_route")).toBeNull();
    expect(window.sessionStorage.getItem("baitlens_pending_install")).toBeNull();
    expect(window.sessionStorage.getItem("baitlens_pending_copy")).toBeNull();
    expect(window.sessionStorage.getItem("baitlens_pending_palette")).toBeNull();
  });

  it("explicit navigation back to landing clears the queued route (A13)", async () => {
    window.history.pushState({}, "", "/app");
    withProviders(<App />);
    expect(await screen.findByText(/Sign in to access BaitLens Workspace/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Back to Landing Page/i }));
    expect(await screen.findByText(/Your feed is lowkey lying/i)).toBeInTheDocument();
    act(() => {
      authState.callback?.(FAKE_USER);
    });
    // Still on landing after auth resolves — no stale jump to /app.
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(screen.getByText(/Your feed is lowkey lying/i)).toBeInTheDocument();
  });

  it("PlatformGrid Install Extension enforces the same sign-in wall as Hero (A12)", async () => {
    withProviders(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Install Extension/i }));
    expect(await screen.findByTestId("auth-modal")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });
});
