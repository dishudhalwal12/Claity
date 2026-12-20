import { useEffect, useState } from "react";
import { Check, Copy, Download, FolderDown, X, Zap } from "lucide-react";
import { installExtension, type InstallMethod } from "../../lib/extensionInstaller";

type BackendState = "checking" | "running" | "down" | "skipped-hosted";

async function checkBackend(signal: AbortSignal): Promise<boolean> {
  const res = await fetch("http://localhost:8019/api/health", { signal });
  return res.ok;
}

/**
 * A8 SOP: opening this modal NEVER calls `showDirectoryPicker()` (no picker
 * inside effects or post-auth callbacks — that throws SecurityError without
 * a fresh user gesture). Both actions run exclusively from button clicks:
 * "Save Unpacked Folder" on Chromium, "Download .zip Package" everywhere.
 */
export default function ExtensionInstallModal({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const [backend, setBackend] = useState<BackendState>("checking");
  const [savedMethod, setSavedMethod] = useState<InstallMethod | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const canSaveFolder =
    typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";

  useEffect(() => {
    if (!open) return;
    setSavedMethod(null);
    setSaveError(null);
    let cancelled = false;
    let probeCleanup: (() => void) | undefined;
    // On public HTTPS origins a loopback fetch only spams the console;
    // show the local-backend guidance without polling (A3).
    if (window.location.protocol !== "http:") {
      setBackend("skipped-hosted");
    } else {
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
      probeCleanup = () => window.clearInterval(id);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      probeCleanup?.();
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveFolder = async () => {
    setSaveError(null);
    setSaving(true);
    try {
      const method = await installExtension();
      setSavedMethod(method);
    } catch (err) {
      // Picker cancelled by the user (AbortError) or unavailable — explicit
      // feedback, and the zip button stays right there as the fallback.
      const msg = err instanceof Error ? err.message : String(err);
      setSaveError(
        msg.includes("AbortError") || msg.toLowerCase().includes("cancel")
          ? "Folder save was cancelled. Use Download .zip Package instead, or try again."
          : `Could not save the unpacked folder (${msg}). Use Download .zip Package instead.`,
      );
    } finally {
      setSaving(false);
    }
  };

  const copy = async (key: string, value: string) => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
    } catch {
      setCopyError("Copy failed — select the text and copy it manually (Ctrl/Cmd+C).");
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

        <p className="mt-4 text-sm leading-relaxed text-white/75" role="status">
          {savedMethod === "folder"
            ? "Saved unpacked folder BaitLens-Extension/. Ready to load, no extraction needed."
            : savedMethod === "zip"
              ? "Downloaded baitlens-extension.zip. Double-click to extract BaitLens-Extension/ first."
              : "Save the unpacked folder, or download the zip — then load it in Chrome in three steps below."}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {canSaveFolder && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveFolder()}
              className="btn-primary py-2 text-sm"
            >
              <FolderDown size={15} aria-hidden="true" />
              {saving ? "Saving folder…" : "Save Unpacked Folder (BaitLens-Extension/)"}
            </button>
          )}
          {/* Native anchor (not a JS-created click): user-gesture downloads
              pass popup/ad blockers that intercept script-created anchors,
              and right-click → "Save link as" works too. JS only updates
              the status copy after the click. */}
          <a
            href="/baitlens-extension.zip"
            download="baitlens-extension.zip"
            onClick={() => setSavedMethod("zip")}
            className={canSaveFolder ? "btn-ghost py-2 text-sm" : "btn-primary py-2 text-sm"}
          >
            <Download size={15} aria-hidden="true" />
            Download .zip Package
          </a>
        </div>
        {saveError && (
          <p className="mt-3 text-xs leading-relaxed text-[#FF8FA3]" role="alert">
            {saveError}
          </p>
        )}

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
        {copyError && (
          <p className="mt-2 text-xs leading-relaxed text-[#FF8FA3]" role="alert">
            {copyError}
          </p>
        )}

        <div className="mt-6 rounded-xl border border-white/10 bg-[#111116] p-4">
          <div className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                background:
                  backend === "running"
                    ? "#34d399"
                    : backend === "checking"
                      ? "#e3b866"
                      : backend === "skipped-hosted"
                        ? "#979797"
                        : "#FF2A54",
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
