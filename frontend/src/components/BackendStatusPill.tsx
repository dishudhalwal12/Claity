import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getApiBase, getApiMode, getApiOverride, setApiOverride } from "../api/client";

/** Custom event dispatched by scan errors so the Connect Backend popover can
 *  be opened with one click from anywhere (e.g. Analyze hosted card). */
export const OPEN_BACKEND_PILL_EVENT = "baitlens:open-backend-pill";

export default function BackendStatusPill() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => getApiOverride());
  const [err, setErr] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const resolution = getApiMode();
  const hostedUnconfigured = resolution.mode === "unconfigured_hosted";

  const health = useQuery({
    queryKey: ["backend-health"],
    queryFn: api.health,
    retry: 0,
    // In hosted-unconfigured mode there is no backend URL to poll at all:
    // never fire loopback fetches that spam the console (A3).
    enabled: !hostedUnconfigured,
    refetchInterval: hostedUnconfigured ? false : 30_000,
    staleTime: 15_000,
  });

  useEffect(() => {
    const onOpenRequest = () => {
      setDraft(getApiOverride());
      setErr(null);
      setOpen(true);
    };
    window.addEventListener(OPEN_BACKEND_PILL_EVENT, onOpenRequest);
    return () => window.removeEventListener(OPEN_BACKEND_PILL_EVENT, onOpenRequest);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const isLive = health.isSuccess && health.data.status === "ok";
  const profileLabel = health.data?.model_profile === "full" ? "Full ML" : "Lite ML";
  const label = hostedUnconfigured
    ? "Connect Backend"
    : health.isLoading
      ? "Checking…"
      : isLive
        ? `Live · ${profileLabel}`
        : "Backend Unreachable";
  const dotColor = hostedUnconfigured
    ? "bg-white/40"
    : isLive
      ? "bg-[#34D399]"
      : health.isLoading
        ? "bg-[#E4E4E7]"
        : "bg-[#EF4444]";

  const apply = () => {
    const res = setApiOverride(draft);
    if (!res.ok) {
      setErr(res.error);
      return;
    }
    setErr(null);
    setOpen(false);
    void qc.invalidateQueries();
  };

  const draftIsPlainHttp =
    draft.trim().toLowerCase().startsWith("http://") && window.location.protocol === "https:";
  const pageIsHttps = typeof window !== "undefined" && window.location.protocol === "https:";

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setDraft(getApiOverride());
          setErr(null);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-white/75 hover:bg-white/[0.08] hover:text-white"
        data-testid="backend-status-pill"
      >
        <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
        <span className="hidden sm:inline">{label}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Backend API configuration"
          className="glass-hero absolute right-0 top-full z-50 mt-2 w-72 space-y-3 p-4 text-left"
        >
          {" "}
          {hostedUnconfigured ? (
            <>
              <div>
                <p className="text-xs font-bold text-[#F5F5F7]">Connect a backend</p>
                <p className="mt-1 text-[11px] leading-relaxed text-white/60">
                  This hosted site has no backend wired up yet, so scanning is unavailable here.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <p className="text-[11px] font-bold text-white/85">Option A — public backend URL</p>
                <label className="mt-2 block text-[11px] font-semibold text-white/65">
                  Backend URL
                  <input
                    type="url"
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setErr(null);
                    }}
                    placeholder="https://your-baitlens-api.example.com"
                    className="input mt-1 py-2 text-xs"
                  />
                </label>
                {draftIsPlainHttp && (
                  <p className="mt-2 text-[11px] leading-relaxed text-[#e3b866]" role="alert">
                    HTTPS pages block plain HTTP requests in most browsers. Use an https:// backend URL
                    here, or open http://localhost:5173 locally.
                  </p>
                )}
                {err && <p className="mt-2 text-xs text-[#FCA5A5]">{err}</p>}
                <button type="button" onClick={apply} className="btn-primary mt-3 w-full justify-center py-1.5 text-xs">
                  Save &amp; Test
                </button>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <p className="text-[11px] font-bold text-white/85">Option B — run it locally</p>
                <p className="mt-1 text-[11px] leading-relaxed text-white/60">
                  Running locally on your laptop? Run <code className="text-white/85">./setup_and_run.sh</code>{" "}
                  (or <code className="text-white/85">Start BaitLens.command</code>), then open{" "}
                  <code className="text-white/85">http://localhost:5173</code>. Browsers block HTTPS sites
                  from calling a plain-HTTP local server directly.
                </p>
              </div>
            </>
          ) : (
            <>
              <div>
                <p className="text-xs font-bold text-[#F5F5F7]">Backend endpoint</p>
                <p className="mt-0.5 break-all text-[11px] text-white/55">Active: {getApiBase()}</p>
              </div>
              <label className="block text-[11px] font-semibold text-white/65">
                Custom URL override
                <input
                  type="url"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setErr(null);
                  }}
                  placeholder="https://api.example.com"
                  className="input mt-1 py-2 text-xs"
                />
              </label>
              <p className="text-[11px] leading-relaxed text-white/55">
                Allows <code className="text-white/80">https://</code>,{" "}
                <code className="text-white/80">http://localhost</code> /{" "}
                <code className="text-white/80">127.0.0.1</code>, and private LAN{" "}
                <code className="text-white/80">http://192.168.*</code> URLs.
              </p>
              {draftIsPlainHttp && pageIsHttps && (
                <p className="text-[11px] leading-relaxed text-[#e3b866]" role="alert">
                  HTTPS pages block plain HTTP requests in most browsers. Use an https:// backend URL
                  here, or open http://localhost:5173 locally.
                </p>
              )}
              {err && <p className="text-xs text-[#FCA5A5]">{err}</p>}
              <div className="flex items-center gap-2">
                <button type="button" onClick={apply} className="btn-primary flex-1 justify-center py-1.5 text-xs">
                  Save &amp; Retry
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraft("");
                    setApiOverride("");
                    setErr(null);
                    setOpen(false);
                    void qc.invalidateQueries();
                  }}
                  className="btn-ghost py-1.5 text-xs"
                >
                  Reset
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
