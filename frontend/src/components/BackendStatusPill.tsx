import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getApiBase, getApiOverride, setApiOverride } from "../api/client";

export default function BackendStatusPill() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => getApiOverride());
  const [err, setErr] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const health = useQuery({
    queryKey: ["backend-health"],
    queryFn: api.health,
    retry: 0,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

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
  const label = health.isLoading ? "Checking…" : isLive ? `Live · ${profileLabel}` : "Backend Unreachable";
  const dotColor = isLive ? "bg-[#34D399]" : health.isLoading ? "bg-[#E4E4E7]" : "bg-[#EF4444]";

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
            Allows <code className="text-white/80">https://</code> or{" "}
            <code className="text-white/80">http://localhost</code> /{" "}
            <code className="text-white/80">127.0.0.1</code> only.
          </p>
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
        </div>
      )}
    </div>
  );
}
