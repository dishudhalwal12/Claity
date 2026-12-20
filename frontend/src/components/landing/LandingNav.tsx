import { useEffect, useRef, useState } from "react";
import { ArrowRight, Bookmark, Command, LogOut } from "lucide-react";
import type { View } from "../../App";
import BackendStatusPill from "../BackendStatusPill";
import BrandLogo from "../BrandLogo";
import "../../components/landing/landing.css";

export interface LandingNavUser {
  readonly displayName?: string | null;
  readonly email?: string | null;
  readonly photoURL?: string | null;
}

/**
 * Minimal floating landing header: transparent over the hero beam at
 * scrollY = 0, frosting to blurred black after scrolling past 24px.
 * Workspace views keep the full App header once launched.
 */
export default function LandingNav({
  go,
  user,
  cloudSynced = false,
  onSignIn,
  onLogout,
  onOpenLibrary,
  onOpenPalette,
}: {
  readonly go: (v: View) => void;
  readonly user: LandingNavUser | null;
  readonly cloudSynced?: boolean;
  readonly onSignIn: () => void;
  readonly onLogout: () => void;
  readonly onOpenLibrary: () => void;
  readonly onOpenPalette: () => void;
}) {
  const [userMenuOpen, setUserMenuOpen] = useState<boolean>(false);
  const [scrolled, setScrolled] = useState<boolean>(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    const onDoc = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDoc);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDoc);
    };
  }, [userMenuOpen]);

  const userInitial = (user?.displayName || user?.email || "U").slice(0, 1).toUpperCase();

  return (
    <header className="bl-nav-landing" data-scrolled={scrolled}>
      <div
        className="flex items-center justify-between gap-3"
        style={{
          width: "min(100%, 1280px)",
          margin: "0 auto",
          minHeight: 76,
          padding: "18px clamp(20px, 4vw, 48px)",
          paddingTop: "max(18px, env(safe-area-inset-top))",
        }}
      >
        <button
          type="button"
          onClick={() => go("landing")}
          className="flex shrink-0 items-center gap-2.5"
          aria-label="BaitLens home"
        >
          <BrandLogo className="h-7 w-7 shrink-0 drop-shadow-[0_2px_12px_rgba(255,42,84,0.45)]" />
          <span className="text-[16px] font-semibold tracking-[-0.02em] text-white">BaitLens</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="hidden shrink-0 whitespace-nowrap lg:inline-flex [&_*]:whitespace-nowrap">
            <BackendStatusPill />
          </span>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open command palette"
            className="bl-icon-btn !hidden min-[640px]:!inline-flex"
          >
            <Command size={15} aria-hidden="true" />
          </button>

          {user ? (
            <div ref={userMenuRef} className="relative" data-testid="auth-user-menu">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                aria-expanded={userMenuOpen}
                className="bl-btn bl-btn-glass bl-btn-sm !gap-2 !py-1 !pl-1 !pr-3"
              >
                {user.photoURL ? (
                  <img src={user.photoURL} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#141414]">
                    {userInitial}
                  </span>
                )}
                <span className="hidden max-w-[100px] truncate sm:inline">
                  {user.displayName || user.email || "Account"}
                </span>
              </button>
              {userMenuOpen && (
                <div
                  className="absolute right-0 top-full z-50 mt-2 w-48 space-y-1 rounded-2xl border border-white/12 p-1.5 shadow-[0_28px_56px_-16px_rgba(0,0,0,0.64)]"
                  style={{ background: "rgba(24,24,27,0.94)", backdropFilter: "blur(24px)" }}
                >
                  <p className="truncate px-2.5 py-1 text-[11px] text-white/55">{user.email}</p>
                  {cloudSynced && (
                    <p className="px-2.5 pb-1 text-[11px] font-semibold text-[#34d399]" role="status">
                      Cloud Synced
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenLibrary();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-white/85 hover:bg-white/10"
                  >
                    <Bookmark size={13} aria-hidden="true" /> Saved Library
                  </button>
                  <button
                    type="button"
                    data-testid="auth-logout-btn"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#FCA5A5] hover:bg-[#FF2A54]/15"
                  >
                    <LogOut size={13} aria-hidden="true" /> Log Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button type="button" data-testid="auth-signin-btn" onClick={onSignIn} className="bl-btn bl-btn-glass bl-btn-sm">
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => go("analyze")}
            className="bl-btn bl-btn-primary bl-btn-sm !hidden min-[640px]:!inline-flex"
          >
            Launch App <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
