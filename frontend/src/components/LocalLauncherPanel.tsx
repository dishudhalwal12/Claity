import { useState } from "react";
import { Check, Copy, Terminal, X } from "lucide-react";

const COMMANDS: readonly { readonly id: string; readonly label: string; readonly command: string }[] = [
  { id: "sh", label: "./setup_and_run.sh", command: "./setup_and_run.sh" },
  { id: "cmd", label: "Start BaitLens.command", command: "./Start BaitLens.command" },
];

async function copyWithFallback(value: string, input: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Clipboard permission denied (e.g. non-secure context): fall back to a
    // selection + execCommand copy so the click still does something.
    try {
      if (input) {
        input.focus();
        input.select();
        return document.execCommand("copy");
      }
    } catch {
      return false;
    }
    return false;
  }
}

/**
 * A7 SOP: post-auth resume never calls the clipboard from an effect. This
 * panel is shown after sign-in (or immediately when already signed in) and
 * copying only happens on an explicit fresh click, with a selectable
 * read-only input and explicit error feedback as fallback.
 */
export default function LocalLauncherPanel({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [inputs, setInputs] = useState<Record<string, HTMLInputElement | null>>({});

  if (!open) return null;

  const handleCopy = async (id: string, command: string) => {
    setCopyError(null);
    const ok = await copyWithFallback(command, inputs[id] ?? null);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
    } else {
      setCopyError("Copy failed — select the command text above and copy it manually (Ctrl/Cmd+C).");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Local launcher ready">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-md rounded-[20px] border border-white/12 bg-[#0A0A0D] p-6 shadow-[0_36px_90px_-20px_rgba(0,0,0,0.85)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close local launcher panel"
          className="bl-icon-btn absolute right-4 top-4 !h-8 !w-8"
        >
          <X size={15} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] bg-white/[0.06] text-white">
            <Terminal size={19} aria-hidden="true" />
          </span>
          <h3 className="text-lg font-semibold text-white">Local Launcher Ready</h3>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-white/70">
          Run one of these from the BaitLens repo folder to start the local backend on :8019, then open the
          analyzer. Tap Copy Command — nothing is copied automatically.
        </p>
        <div className="mt-4 space-y-3">
          {COMMANDS.map((c) => (
            <div key={c.id}>
              <input
                ref={(el) => {
                  setInputs((prev) => ({ ...prev, [c.id]: el }));
                }}
                readOnly
                value={c.command}
                aria-label={c.label}
                className="input w-full font-mono text-sm"
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                onClick={() => void handleCopy(c.id, c.command)}
                className="btn-primary mt-2 py-1.5 text-xs"
              >
                {copiedId === c.id ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copiedId === c.id ? "Copied ✓" : `Copy Command (${c.label})`}
              </button>
            </div>
          ))}
        </div>
        {copyError && (
          <p className="mt-3 text-xs leading-relaxed text-[#FF8FA3]" role="alert">
            {copyError}
          </p>
        )}
      </div>
    </div>
  );
}
