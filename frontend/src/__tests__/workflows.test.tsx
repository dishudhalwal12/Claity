import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VerdictResultCard } from "../components/shared";
import SavedLibraryModal from "../components/SavedLibraryModal";
import ExtensionInstallModal from "../components/landing/ExtensionInstallModal";
import { AuthProvider } from "../context/AuthContext";
import { saveLocalItem } from "../lib/collections";
import type { ScanResult } from "../types";

const authState = vi.hoisted(() => ({
  user: null as null | {
    uid: string;
    displayName: string;
    email: string;
    photoURL: string | null;
    getIdToken: () => Promise<string>;
  },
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
  browserLocalPersistence: {},
  setPersistence: vi.fn(async () => undefined),
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    cb(authState.user);
    return () => undefined;
  },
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

vi.mock("../lib/userStore", () => ({
  ensureUserDoc: vi.fn(async () => undefined),
  saveScanDoc: vi.fn(async () => undefined),
  saveCollectionItem: vi.fn(async () => "cloud-doc-id"),
  loadCollections: vi.fn(async () => []),
  pinWatchlist: vi.fn(async () => undefined),
  unpinWatchlist: vi.fn(async () => undefined),
  loadWatchlist: vi.fn(async () => []),
}));

vi.mock("../api/client", () => {
  class ApiError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return {
    ApiError,
    api: {
      savedCreate: vi.fn(async () => ({})),
      savedList: vi.fn(async () => ({ items: [], total: 0 })),
      savedDelete: vi.fn(async () => ({ deleted: 1 })),
      health: vi.fn(async () => ({ status: "ok", model_profile: "full" })),
    },
    setAuthTokenGetter: vi.fn(),
    getApiBase: () => "http://localhost:8019",
    getApiMode: () => ({ mode: "local", base: "http://localhost:8019" }),
    getApiOverride: () => "",
    setApiOverride: () => ({ ok: true, url: "" }),
    validateApiOverride: () => ({ ok: true, url: "" }),
    HOSTED_UNCONFIGURED_MESSAGE: "No backend is connected to this hosted site yet.",
  };
});

function withProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>,
  );
}

function fakeScanResult(overrides: Record<string, unknown> = {}): ScanResult {
  const base = {
    scan_id: 42,
    video_id: "dQw4w9WgXcQ",
    headline: "You Won't Believe This Ending",
    author: "Test Channel",
    verdict: "Clickbait",
    risk_score: 87,
    explanation: "Title promises more than the video delivers.",
    errors: [],
    llm_error: null,
    active_model: "roberta_transformer",
    ...overrides,
  };
  return JSON.parse(JSON.stringify(base)) as ScanResult;
}

beforeEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  authState.user = FAKE_USER;
  vi.restoreAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("offline in test");
    }),
  );
});

describe("Save to Collection fallthrough (A5)", () => {
  it("backend TypeError falls through to Firestore and always dual-writes localStorage", async () => {
    const { api } = await import("../api/client");
    const { saveCollectionItem, saveScanDoc } = await import("../lib/userStore");
    vi.mocked(api.savedCreate).mockRejectedValue(new TypeError("Failed to fetch"));
    vi.mocked(saveCollectionItem).mockResolvedValue("cloud-doc-id");
    vi.mocked(saveScanDoc).mockResolvedValue(undefined);

    withProviders(<VerdictResultCard r={fakeScanResult()} isYoutube riskTestId="risk" />);
    fireEvent.click(screen.getByRole("button", { name: /Save to Collection/i }));
    fireEvent.click(screen.getByRole("button", { name: "Watch Later" }));

    await waitFor(() => expect(screen.getByText(/Saved to Watch Later · Saved to Cloud/)).toBeInTheDocument());
    expect(vi.mocked(saveCollectionItem)).toHaveBeenCalledTimes(1);
    const local = window.localStorage.getItem("baitlens_saved_v1_test-uid");
    expect(local).toContain("You Won't Believe This Ending");
  });

  it("backend + Firestore both failing still saves locally with honest notice", async () => {
    const { api } = await import("../api/client");
    const { saveCollectionItem } = await import("../lib/userStore");
    vi.mocked(api.savedCreate).mockRejectedValue(new TypeError("Failed to fetch"));
    vi.mocked(saveCollectionItem).mockRejectedValue(new Error("firestore unavailable"));

    withProviders(<VerdictResultCard r={fakeScanResult()} isYoutube riskTestId="risk" />);
    fireEvent.click(screen.getByRole("button", { name: /Save to Collection/i }));
    fireEvent.click(screen.getByRole("button", { name: "Watch Later" }));

    await waitFor(() =>
      expect(screen.getByText(/Saved locally — cloud sync unavailable/)).toBeInTheDocument(),
    );
    expect(window.localStorage.getItem("baitlens_saved_v1_test-uid")).toContain("You Won't Believe This Ending");
  });
});

describe("SavedLibraryModal merge (A6)", () => {
  it("merges Firestore + local when backend is down, deduplicated", async () => {
    const { api } = await import("../api/client");
    const { loadCollections } = await import("../lib/userStore");
    vi.mocked(api.savedList).mockRejectedValue(new TypeError("Failed to fetch"));
    vi.mocked(loadCollections).mockResolvedValue([
      {
        id: "cloud-1",
        scanId: "42",
        videoId: "dQw4w9WgXcQ",
        title: "You Won't Believe This Ending",
        channel: "Test Channel",
        riskScore: 87,
        verdict: "Clickbait",
        collectionName: "Watch Later" as const,
        savedAt: "2026-12-20T00:00:00.000Z",
      },
    ]);
    saveLocalItem("test-uid", "Watch Later", fakeScanResult(), "https://youtu.be/dQw4w9WgXcQ");
    saveLocalItem(
      "test-uid",
      "Flagged Bait",
      fakeScanResult({ scan_id: 43, headline: "Local Only Story", risk_score: 12 }),
      "https://youtu.be/dQw4w9WgXcQ",
    );

    withProviders(<SavedLibraryModal open onClose={() => undefined} />);
    expect(await screen.findByText("Local Only Story")).toBeInTheDocument();
    expect(screen.getAllByText("You Won't Believe This Ending")).toHaveLength(1);
  });
});

describe("ExtensionInstallModal gesture safety (A8)", () => {
  it("never calls showDirectoryPicker on open; zip is a native download anchor", async () => {
    const picker = vi.fn(async () => {
      throw new Error("picker must only run from the folder button");
    });
    Object.defineProperty(window, "showDirectoryPicker", { value: picker, configurable: true });

    withProviders(<ExtensionInstallModal open onClose={() => undefined} />);
    expect(screen.getByRole("button", { name: /Save Unpacked Folder/i })).toBeInTheDocument();
    expect(picker).not.toHaveBeenCalled();

    const zipLink = screen.getByRole("link", { name: /Download \.zip Package/i });
    expect(zipLink).toHaveAttribute("href", "/baitlens-extension.zip");
    expect(zipLink).toHaveAttribute("download", "baitlens-extension.zip");
    fireEvent.click(zipLink);
    expect(picker).not.toHaveBeenCalled();
    expect(await screen.findByText(/Downloaded baitlens-extension\.zip/i)).toBeInTheDocument();
    expect(picker).not.toHaveBeenCalled();
  });
});
