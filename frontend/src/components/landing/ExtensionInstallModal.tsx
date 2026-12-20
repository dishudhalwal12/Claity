import { useEffect, useState } from "react";
import { Check, Copy, FolderOpen, X, Zap } from "lucide-react";
import type { InstallMethod } from "../../lib/extensionInstaller";

type BackendState = "checking" | "running" | "down";

async function checkBackend(signal: AbortSignal): Promise<boolean> {
  const res = await fetch("http://localhost:8019/api/health", { signal });
  return res.ok;
}

export default function ExtensionInstallModal({
  open,
  method,
  onClose,
}: {
  readonly open: boolean;
  readonly method: InstallMethod;
  readonly onClose: () => void;
}) {
  const [backend, setBackend] = useState<BackendState>("checking");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const probe = async () => {
      const ctl = new AbortController();
      const timer = window.setTimeout(() => ctl.abort(), 2500);
      try {
        const ok = await checkBackend(ctl.signal);
        if (!cancelled) setBackend(ok ? "running" : "down");
      } catch {
        if (!cancelled) setBackend("down");
      } finally {
        window.clearTimeout(timer);
      }
    };
    void probe();
    const id = window.setInterval(() => void probe(), 3000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
    } catch {
      // Clipboard unavailable; leave the text visible for manual copying.
    }
  };

  const copyBtn = (key: string, label: string, value: string) => (
    <button
      type="button"
      onClick={() => void copy(key, value)}
      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 font-mono text-[12px] font-semibold text-white/85 transition-colors hover:bg-white/[0.12]"
    >
      {copiedKey === key ? <Check size={13} className="text-[#34d399]" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      {copiedKey === key ? "Copied ✓" : label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Install BaitLens Chrome extension">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-md rounded-[20px] border border-white/12 bg-[#0A0A0D] p-6 shadow-[0_36px_90px_-20px_rgba(0,0,0,0.85)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close install instructions"
          className="bl-icon-btn absolute right-4 top-4 !h-8 !w-8"
        >
          <X size={15} aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] text-[#141414] shadow-[0_4px_16px_rgba(255,42,84,0.4)]" style={{ background: "linear-gradient(135deg, #FF1E42 0%, #FF4D6D 100%)" }}>
            <Zap size={20} fill="currentColor" aria-hidden="true" />
          </span>
          <h3 className="text-lg font-semibold text-white">Load BaitLens in Chrome</h3>
        </div>

        <p className="mt-4 flex items-start gap-2 text-sm leading-relaxed text-white/75" role="status">
          <FolderOpen size={16} className="mt-0.5 shrink-0 text-[#FF4D6D]" aria-hidden="true" />
          {method === "folder"
            ? "Saved unpacked folder BaitLens-Extension/. Ready to load, no extraction needed."
            : "Downloaded baitlens-extension.zip. Double-click to extract BaitLens-Extension/ first."}
        </p>

        <ol className="mt-5 space-y-3 text-sm text-white/75">
          <li className="flex flex-wrap items-center gap-2">
            <span className="num font-semibold text-white">1.</span>
            Open <span className="font-mono text-white">chrome://extensions</span>
            {copyBtn("url", "Copy link", "chrome://extensions")}
          </li>
          <li>
            <span className="num font-semibold text-white">2.</span> Turn on <span className="font-medium text-white">Developer mode</span> (top right).
          </li>
          <li>
            <span className="num font-semibold text-white">3.</span> Click <span className="font-medium text-white">Load unpacked</span> and pick{" "}
            <span className="font-mono text-white">BaitLens-Extension</span>.
          </li>
        </ol>

        <div className="mt-6 rounded-xl border border-white/10 bg-[#111116] p-4">
          <div className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                background: backend === "running" ? "#34d399" : backend === "checking" ? "#e3b866" : "#FF2A54",
                boxShadow: backend === "running" ? "0 0 10px rgba(52,211,153,0.8)" : "none",
              }}
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-white" role="status">
              {backend === "running"
                ? "Backend running on :8019. You are ready to scan."
                : backend === "checking"
                  ? "Checking local backend…"
                  : "Backend not running yet. Start it below"}
            </p>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-white/55">
            Start the local server from the BaitLens repo, then the extension connects automatically:
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {copyBtn("sh", "./setup_and_run.sh", "./setup_and_run.sh")}
            {copyBtn("cmd", "Start BaitLens.command", "./Start BaitLens.command")}
          </div>
        </div>
      </div>
    </div>
  );
}
