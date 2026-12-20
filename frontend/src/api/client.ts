import type {
  AskResult,
  BatchResult,
  ChannelsSummaryResponse,
  CollectionName,
  Evaluation,
  HealthResponse,
  Overview,
  SavedScanItem,
  SavedScansResponse,
  ScanRecord,
  ScanResult,
  SpoilerExample,
} from "../types";

export const API_OVERRIDE_KEY = "baitlens_api_override";

export const HOSTED_UNCONFIGURED_MESSAGE =
  "No backend is connected to this hosted site yet. Open http://localhost:5173 locally, or connect a public backend URL with Connect Backend.";

export type ApiMode = "override" | "env" | "local" | "unconfigured_hosted";

export interface ApiResolution {
  readonly mode: ApiMode;
  readonly base: string;
}

export interface ApiLocationLike {
  readonly protocol: string;
  readonly hostname: string;
}

/** True for loopback hosts plus RFC1918 private LAN ranges (192.168/16, 10/8, 172.16/12). */
export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
  const parts = host.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 192 && b === 168) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function urlHostname(raw: string): string | null {
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Pure resolution core (exported for tests). Priority: valid user override →
 * build-time VITE_API_URL → auto-derived local `:8019` on loopback/private-LAN
 * page hosts → `unconfigured_hosted` (empty base, zero network calls) on
 * public HTTPS origins with neither override nor env.
 *
 * One deliberate refinement: a loopback `VITE_API_URL` (the stock local .env)
 * never wins on a non-loopback page — on LAN hosts the same-host `:8019`
 * derivation below applies, and on public HTTPS origins the result is
 * `unconfigured_hosted` rather than a permanently-blocked loopback poll.
 */
export function resolveApiBase(input: {
  readonly location: ApiLocationLike;
  readonly envUrl: string | undefined;
  readonly override: string | null;
}): ApiResolution {
  if (input.override) {
    const check = validateApiOverride(input.override);
    if (check.ok && check.url) return { mode: "override", base: check.url };
  }
  const envUrl = (input.envUrl ?? "").trim().replace(/\/+$/, "");
  const pageHost = input.location.hostname.toLowerCase();
  if (envUrl) {
    const envHost = urlHostname(envUrl);
    // A loopback env URL (stock local .env, accidentally baked into a hosted
    // build) is meaningless from any non-loopback page: on a LAN host the
    // same-host :8019 derivation below is correct, and on a public HTTPS
    // origin the site must fall through to unconfigured_hosted instead of
    // polling a loopback address the browser will always block.
    const envIsLoopbackForRemotePage =
      envHost !== null && isLoopbackHost(envHost) && !isLoopbackHost(pageHost);
    if (!envIsLoopbackForRemotePage) return { mode: "env", base: envUrl };
  }
  if (isPrivateOrLoopbackHost(pageHost)) {
    return { mode: "local", base: `http://${pageHost}:8019` };
  }
  return { mode: "unconfigured_hosted", base: "" };
}

function storedOverride(): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(API_OVERRIDE_KEY) : null;
  } catch {
    return null;
  }
}

export function getApiMode(): ApiResolution {
  const loc: ApiLocationLike =
    typeof window !== "undefined"
      ? { protocol: window.location.protocol, hostname: window.location.hostname }
      : { protocol: "https:", hostname: "" };
  return resolveApiBase({
    location: loc,
    envUrl: import.meta.env.VITE_API_URL as string | undefined,
    override: storedOverride(),
  });
}

export function validateApiOverride(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return { ok: true, url: "" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Enter a valid URL (https://… or http://localhost:8019)." };
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === "https:") {
    return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "") };
  }
  if (parsed.protocol === "http:" && isPrivateOrLoopbackHost(host)) {
    return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "") };
  }
  return {
    ok: false,
    error:
      "Only https:// URLs, or http:// on localhost / 127.0.0.1 / private LAN ranges (192.168.*, 10.*, 172.16–31.*), are allowed.",
  };
}

export function getApiBase(): string {
  return getApiMode().base;
}

export function setApiOverride(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const check = validateApiOverride(raw);
  if (!check.ok) return check;
  try {
    if (!check.url) window.localStorage.removeItem(API_OVERRIDE_KEY);
    else window.localStorage.setItem(API_OVERRIDE_KEY, check.url);
  } catch {
    return { ok: false, error: "Browser storage is unavailable." };
  }
  return check;
}

export function getApiOverride(): string {
  try {
    return window.localStorage.getItem(API_OVERRIDE_KEY) ?? "";
  } catch {
    return "";
  }
}

export const API_BASE = getApiBase();

let authTokenGetter: (() => Promise<string | null>) | null = null;
export function setAuthTokenGetter(fn: (() => Promise<string | null>) | null): void {
  authTokenGetter = fn;
}

async function req<T>(path: string, init?: RequestInit, opts?: { auth?: boolean; timeoutMs?: number }): Promise<T> {
  // Hosted-without-backend mode must never touch the network: polling
  // http://localhost:8019 from a public HTTPS origin is exactly what caused
  // the Chrome "loopback address space" console spam. Fail fast with copy
  // the UI can act on instead.
  if (getApiMode().mode === "unconfigured_hosted") {
    throw new Error(HOSTED_UNCONFIGURED_MESSAGE);
  }
  const ctl = new AbortController();
  const timeoutMs = opts?.timeoutMs ?? 60_000;
  const timer = window.setTimeout(() => ctl.abort(), timeoutMs);
  const headers = new Headers(init?.headers);
  if (opts?.auth && authTokenGetter) {
    const token = await authTokenGetter();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  try {
    const r = await fetch(`${getApiBase()}${path}`, {
      ...init,
      headers,
      signal: init?.signal ?? ctl.signal,
    });
    if (!r.ok) {
      let detail = "";
      const ct = r.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        try {
          const body = (await r.json()) as { detail?: unknown };
          detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? "");
        } catch {
          detail = "";
        }
      } else {
        detail = (await r.text()).slice(0, 240);
      }
      throw new ApiError(r.status, detail || `Request failed with HTTP ${r.status}`);
    }
    return (await r.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Request timed out. Check that the BaitLens backend is running.");
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(`API ${status}: ${message}`);
    this.status = status;
    this.name = "ApiError";
  }
}

const post = <T>(path: string, body: unknown, opts?: { auth?: boolean; timeoutMs?: number }) =>
  req<T>(
    path,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    opts,
  );

export interface LlmConfigInput {
  readonly provider?: string;
  readonly api_key?: string;
  readonly model?: string;
  readonly base_url?: string;
  readonly tier?: "free" | "paid";
}

export const api = {
  health: () => req<HealthResponse>("/api/health", undefined, { timeoutMs: 5_000 }),
  overview: () => req<Overview>("/api/dashboard/overview"),
  benchmarks: () => req<Evaluation>("/api/models/benchmarks"),
  scans: (q = "") => req<{ scans: ScanRecord[]; count: number }>(`/api/scans?limit=200${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  deleteScan: (id: number) => req<{ deleted: number }>(`/api/scans/${id}`, { method: "DELETE" }),
  channelsSummary: (limit = 100) => req<ChannelsSummaryResponse>(`/api/channels/summary?limit=${limit}`),
  scanText: (headline: string, body: string, channel: string, modelName?: string) =>
    post<ScanResult>("/api/scan/text", { headline, body: body || undefined, channel, model_name: modelName }),
  scanUrl: (url: string) => post<ScanResult>("/api/scan/url", { url }),
  scanYouTube: (payload: {
    url?: string;
    title?: string;
    description?: string;
    transcript?: string;
    thumbnail_base64?: string;
    llm_config?: LlmConfigInput;
    force_whisper?: boolean;
  }) => post<ScanResult>("/api/scan/youtube", payload, { timeoutMs: 120_000 }),
  askYouTube: (payload: {
    video_id?: string;
    url?: string;
    question: string;
    llm_config?: LlmConfigInput;
    history?: { role: string; content: string }[];
  }) => post<AskResult>("/api/scan/youtube/ask", payload),
  testLlm: (llmConfig?: LlmConfigInput) =>
    post<{ ok: boolean; configured: boolean; provider: string | null; model: string | null; error: string | null }>(
      "/api/llm/test",
      { llm_config: llmConfig },
      { timeoutMs: 60_000 },
    ),
  spoiler: (headline: string, body: string, url?: string) =>
    post<ScanResult>("/api/spoiler", { headline: headline || undefined, body: body || undefined, url: url || undefined }),
  spoilerExamples: () => req<{ examples: SpoilerExample[] }>("/api/spoiler/examples"),
  demoHeadlines: () => req<{ headlines: string[] }>("/api/demo/headlines"),
  batchDemo: () => post<BatchResult>("/api/scan/batch/demo", {}),
  batchFile: async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<BatchResult>("/api/scan/batch", { method: "POST", body: fd });
  },
  reportPreview: () => req<{ markdown: string; evaluation: Evaluation }>("/api/research/report-preview"),
  reportUrl: (fmt: string) => `${getApiBase()}/api/research/export-report?fmt=${encodeURIComponent(fmt)}`,
  savedList: () => req<SavedScansResponse>("/api/me/saved", undefined, { auth: true }),
  savedCreate: (body: {
    scan_id?: number | null;
    collection: CollectionName;
    headline: string;
    source: string;
    channel: string;
    risk_score: number;
    verdict: string;
    payload: Record<string, unknown>;
  }) => post<SavedScanItem>("/api/me/saved", body, { auth: true }),
  savedDelete: (id: number | string) => req<{ deleted: number }>(`/api/me/saved/${id}`, { method: "DELETE" }, { auth: true }),
};

export function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const p = new URL(raw).protocol;
    return p === "https:" || p === "http:" ? raw : null;
  } catch {
    return null;
  }
}

export function downloadText(name: string, text: string, mime = "text/plain"): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function downloadSvgAsPng(containerId: string, name: string): boolean {
  const svg = document.querySelector(`#${containerId} svg.recharts-surface`) ?? document.querySelector(`#${containerId} svg:not(.lucide)`);
  if (!svg) return false;
  const rect = svg.getBoundingClientRect();
  const xml = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  img.onload = () => {
    const w = Math.max(1, img.width || rect.width || 640);
    const h = Math.max(1, img.height || rect.height || 320);
    const c = document.createElement("canvas");
    c.width = w * 2;
    c.height = h * 2;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#101014";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = name;
    a.click();
  };
  img.onerror = () => {
    // Non-fatal export failure; caller may fall back to CSV/JSON.
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  return true;
}
