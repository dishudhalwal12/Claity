import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, ArrowRight, LogIn, LogOut, Zap } from "lucide-react";
import type { View } from "../App";
import { useAuth } from "../context/AuthContext";

interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  action: () => void;
}

export default function CommandPalette({
  open,
  onClose,
  go,
  onQuickSample,
}: {
  open: boolean;
  onClose: () => void;
  go: (v: View) => void;
  onQuickSample: (url: string) => void;
}) {
  const { user, openModal, logout } = useAuth();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => inputRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [
      { id: "landing", label: "Go to Landing Page", hint: "/", action: () => go("landing") },
      { id: "analyze", label: "Go to Analyze", hint: "/app", action: () => go("analyze") },
      { id: "history", label: "Go to History & Batch", hint: "/batch", action: () => go("history") },
      { id: "channels", label: "Go to Channel Credibility", hint: "/channels", action: () => go("channels") },
      { id: "benchmarks", label: "Go to Benchmarks", hint: "/benchmarks", action: () => go("benchmarks") },
      { id: "report", label: "Go to Report Studio", hint: "/report", action: () => go("report") },
      {
        id: "sample-yt",
        label: "Sample YouTube scan",
        hint: "Analyze",
        action: () => onQuickSample("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      },
      {
        id: "ext-section",
        label: "View Chrome Extension Showcase",
        hint: "/#extension",
        action: () => {
          go("landing");
          window.setTimeout(() => document.getElementById("extension")?.scrollIntoView({ behavior: "smooth" }), 50);
        },
      },
    ];
    if (user) {
      base.push({
        id: "logout",
        label: `Log Out (${user.email ?? user.displayName ?? "Account"})`,
        hint: "Auth",
        action: () => void logout(),
      });
    } else {
      base.push({
        id: "signin",
        label: "Sign In / Create Account",
        hint: "Auth",
        action: () => openModal(),
      });
    }
    return base;
  }, [go, onQuickSample, user, openModal, logout]);

  const filtered = useMemo(() => {
    const t = query.trim().toLowerCase();
    if (!t) return items;
    return items.filter((item) => item.label.toLowerCase().includes(t) || item.hint.toLowerCase().includes(t));
  }, [items, query]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-24 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        data-testid="command-palette"
        className="glass-hero w-full max-w-lg overflow-hidden p-2"
      >
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
          <Search size={15} className="text-white/50" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, sample scan, or account action…"
            className="w-full bg-transparent text-sm text-[#F5F5F7] placeholder-[#71717A] outline-none"
          />
          <kbd className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-white/60">
            Esc
          </kbd>
        </div>
        <ul className="max-h-72 overflow-y-auto p-1">
          {filtered.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  item.action();
                  onClose();
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm text-white/85 hover:bg-white/[0.08] hover:text-white"
              >
                <span className="flex items-center gap-2">
                  {item.id === "signin" ? (
                    <LogIn size={14} className="text-white/55" />
                  ) : item.id === "logout" ? (
                    <LogOut size={14} className="text-white/55" />
                  ) : item.id === "sample-yt" ? (
                    <Zap size={14} className="text-white/55" />
                  ) : (
                    <ArrowRight size={14} className="text-white/55" />
                  )}
                  {item.label}
                </span>
                <span className="text-[11px] text-white/50">{item.hint}</span>
              </button>
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="px-3 py-6 text-center text-xs text-white/55">No matching commands.</li>
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
