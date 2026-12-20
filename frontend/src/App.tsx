import { useCallback, useEffect, useRef, useState } from "react";
import { ScanSearch, History, BarChart3, GraduationCap, ShieldAlert, Command, LogOut, Bookmark } from "lucide-react";
import BrandLogo from "./components/BrandLogo";
import SignInWall from "./components/SignInWall";
import Landing from "./views/Landing";
import Analyze from "./views/Analyze";
import Batch from "./views/Batch";
import Channels from "./views/Channels";
import Benchmarks from "./views/Benchmarks";
import Report from "./views/Report";
import ShareResult from "./views/ShareResult";
import BackendStatusPill from "./components/BackendStatusPill";
import LandingNav from "./components/landing/LandingNav";
import AuthModal from "./components/AuthModal";
import AuthErrorBanner from "./components/AuthErrorBanner";
import CommandPalette from "./components/CommandPalette";
import SavedLibraryModal from "./components/SavedLibraryModal";
import { useAuth } from "./context/AuthContext";
import { extractYouTubeUrl, shouldProcessShare, type LastShare } from "./share";
import { ShareIntent, isNativeShareAvailable } from "./native/shareIntent";

export type View = "landing" | "analyze" | "history" | "channels" | "benchmarks" | "report";

const PATHS: Record<View, string> = {
  landing: "/",
  analyze: "/app",
  history: "/batch",
  channels: "/channels",
  benchmarks: "/benchmarks",
  report: "/report",
};

function resolveInitialRoute(): { view: View; redirectedSearch?: string } {
  const path = window.location.pathname;
  const search = window.location.search;
  if (path === "/" && new URLSearchParams(search).has("yt")) {
    return { view: "analyze", redirectedSearch: search };
  }
  const found = Object.entries(PATHS).find(([, p]) => p === path)?.[0] as View | undefined;
  return { view: found ?? "landing" };
}

const NAV_TABS: { id: View; label: string; mobileLabel: string; icon: typeof ScanSearch }[] = [
  { id: "analyze", label: "Analyze", mobileLabel: "Analyze", icon: ScanSearch },
  { id: "history", label: "History & Batch", mobileLabel: "History", icon: History },
  { id: "channels", label: "Channels", mobileLabel: "Channels", icon: ShieldAlert },
  { id: "benchmarks", label: "Benchmarks", mobileLabel: "Bench", icon: BarChart3 },
  { id: "report", label: "Report", mobileLabel: "Report", icon: GraduationCap },
];

export default function App() {
  const { user, openModal, logout, cloudSynced, requireAuth, signInGoogle, loading: authLoading } = useAuth();
  const initialRef = useRef(resolveInitialRoute());
  const pendingYtRef = useRef<string | undefined>(initialRef.current.redirectedSearch);
  const pendingRouteRef = useRef<View | null>(null);
  const [view, setView] = useState<View>(initialRef.current.view);
  const [shareText, setShareText] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [rescanUrl, setRescanUrl] = useState<string | null>(null);
  const lastShare = useRef<LastShare | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // /?yt=<url> deep links are preserved in pendingYtRef and rewritten to
  // /app?yt=<url> the moment authentication resolves (signed-in users go
  // straight through; signed-out visitors complete sign-in first).

  const handleShareText = useCallback((text: string | null | undefined) => {
    if (!text) return;
    const key = extractYouTubeUrl(text) ?? text.trim();
    const now = Date.now();
    if (!shouldProcessShare(lastShare.current, key, now)) return;
    lastShare.current = { url: key, at: now };
    setShareText(text);
  }, []);

  // Android Share Intent (Capacitor): cold start via getInitialShare(), warm start via shareReceived.
  useEffect(() => {
    if (!isNativeShareAvailable()) return;
    let cancelled = false;
    let listener: { remove: () => Promise<void> } | undefined;
    void (async () => {
      try {
        const initial = await ShareIntent.getInitialShare();
        if (!cancelled) handleShareText(initial.text);
      } catch {
        // plugin absent on web
      }
      try {
        const l = await ShareIntent.addListener("shareReceived", (e) => handleShareText(e.text));
        if (cancelled) void l.remove();
        else listener = l;
      } catch {
        // plugin absent on web
      }
    })();
    return () => {
      cancelled = true;
      void listener?.remove();
    };
  }, [handleShareText]);

  const requestPalette = useCallback(() => {
    if (!user) {
      try {
        window.sessionStorage.setItem("baitlens_pending_palette", "1");
      } catch {
        // storage unavailable: in-memory queue covers email sign-in.
      }
      requireAuth(() => setPaletteOpen(true));
      return;
    }
    setPaletteOpen(true);
  }, [user, requireAuth]);

  // Cmd+K / Ctrl+K global command palette (gated behind sign-in).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!user) requestPalette();
        else setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user, requestPalette]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [userMenuOpen]);

  const goDirect = useCallback((v: View) => {
    // A13: explicit navigation home cancels any queued post-auth route.
    if (v === "landing") {
      pendingRouteRef.current = null;
      try {
        window.sessionStorage.removeItem("baitlens_pending_route");
      } catch {
        // storage unavailable
      }
    }
    setView(v);
    setUserMenuOpen(false);
    window.history.pushState({}, "", PATHS[v]);
    window.scrollTo({ top: 0 });
  }, []);

  // Sign-in wall: every workspace route requires a verified Firebase user.
  // Signed-out navigation queues the destination and resumes after sign-in.
  const go = useCallback(
    (v: View) => {
      if (v !== "landing" && !user) {
        // Persist across a full-page Google redirect (memory queue dies on reload).
        try {
          window.sessionStorage.setItem("baitlens_pending_route", v);
        } catch {
          // storage unavailable: in-memory queue still covers email sign-in.
        }
        requireAuth(() => goDirect(v));
        return;
      }
      goDirect(v);
    },
    [user, requireAuth, goDirect],
  );

  const triggerRescan = useCallback(
    (url: string) => {
      setRescanUrl(url);
      go("analyze");
    },
    [go],
  );

  // Resume direct gated visits and ?yt= deep links once auth resolves.
  useEffect(() => {
    if (authLoading) return;
    if (user) {
      if (pendingYtRef.current) {
        const search = pendingYtRef.current;
        pendingYtRef.current = undefined;
        pendingRouteRef.current = null;
        window.history.replaceState({}, "", `/app${search}`);
        setView("analyze");
        window.scrollTo({ top: 0 });
      } else if (pendingRouteRef.current) {
        const target = pendingRouteRef.current;
        pendingRouteRef.current = null;
        goDirect(target);
      } else {
        // Survive a full-page redirect sign-in (memory queue was lost).
        try {
          const stored = window.sessionStorage.getItem("baitlens_pending_route");
          const storedPalette = window.sessionStorage.getItem("baitlens_pending_palette");
          if (storedPalette) {
            window.sessionStorage.removeItem("baitlens_pending_palette");
            setPaletteOpen(true);
          }
          if (stored === "analyze" || stored === "history" || stored === "channels" || stored === "benchmarks" || stored === "report") {
            window.sessionStorage.removeItem("baitlens_pending_route");
            goDirect(stored);
            return;
          }
        } catch {
          // storage unavailable: nothing to resume.
        }
      }
      return;
    }
    if (view !== "landing") pendingRouteRef.current = view;
  }, [user, authLoading, view, goDirect]);

  useEffect(() => {
    const onPop = () => setView(resolveInitialRoute().view);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  if (shareText !== null) {
    return <ShareResult text={shareText} onClose={() => setShareText(null)} />;
  }

  const userInitial = (user?.displayName || user?.email || "U").slice(0, 1).toUpperCase();

  return (
    <div className="min-h-screen">
      {/* Landing nav is fixed (76px bar at top): offset the banner below it
          so auth errors never render underneath the nav. Workspace header
          is sticky in-flow, so no offset is needed there. */}
      <div className={view === "landing" ? "pt-[84px]" : ""}>
        <AuthErrorBanner />
      </div>
      {view === "landing" ? (
        <LandingNav
          go={go}
          user={user}
          cloudSynced={cloudSynced}
          onSignIn={() => openModal()}
          onLogout={() => void logout()}
          onOpenLibrary={() => setLibraryOpen(true)}
          onOpenPalette={requestPalette}
        />
      ) : (
      <header
        className="sticky top-0 z-40 border-b border-white/[0.08] bg-black/85 backdrop-blur-xl"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex h-12 max-w-[1280px] items-center justify-between gap-2 px-4 md:h-14 sm:px-5">
          <button type="button" onClick={() => go("landing")} className="flex shrink-0 items-center gap-2" aria-label="BaitLens home">
            <BrandLogo className="h-8 w-8 shrink-0" />
            <span className="text-[16px] font-extrabold tracking-tight">BaitLens</span>
          </button>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
            {NAV_TABS.map(({ id, label }) => {
              const active = view === id;
              return (
                <button
                  type="button"
                  key={id}
                  onClick={() => go(id)}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                    active ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <BackendStatusPill />
            <button
              type="button"
              onClick={requestPalette}
              aria-label="Open command palette"
              className="hidden items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-white/70 hover:bg-white/[0.08] hover:text-white sm:flex"
            >
              <Command size={12} /> K
            </button>

            {user ? (
              <div ref={userMenuRef} className="relative" data-testid="auth-user-menu">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((o) => !o)}
                  aria-expanded={userMenuOpen}
                  className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1 pl-1 pr-2.5 text-xs font-semibold text-[#F5F5F7]"
                >
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="h-6 w-6 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#07070A]">
                      {userInitial}
                    </span>
                  )}
                  <span className="hidden max-w-[100px] truncate sm:inline">
                    {user.displayName || user.email || "Account"}
                  </span>
                </button>
                {userMenuOpen && (
                  <div className="glass-hero absolute right-0 top-full z-50 mt-2 w-48 space-y-1 p-1.5">
                    <p className="truncate px-2.5 py-1 text-[11px] text-white/55">{user.email}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setLibraryOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-white/85 hover:bg-white/10"
                    >
                      <Bookmark size={13} /> Saved Library
                    </button>
                    <button
                      type="button"
                      data-testid="auth-logout-btn"
                      onClick={() => {
                        setUserMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/15"
                    >
                      <LogOut size={13} /> Log Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                data-testid="auth-signin-btn"
                onClick={() => openModal()}
                className="rounded-full border border-white/15 bg-[#F5F5F7] px-3 py-1.5 text-xs font-bold text-[#07070A] hover:opacity-90"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>
      )}

      <main key={view} className="pb-24 lg:pb-12">
        {view !== "landing" && !authLoading && !user ? (
          <SignInWall onBack={() => goDirect("landing")} onSignIn={() => openModal()} onGoogle={signInGoogle} />
        ) : view !== "landing" && authLoading ? (
          <div className="flex min-h-[60vh] items-center justify-center text-sm text-white/55" role="status">
            Loading BaitLens…
          </div>
        ) : (
          <>
            {view === "landing" && <Landing go={go} requireAuth={requireAuth} />}
            {view === "analyze" && <Analyze rescanUrl={rescanUrl} onClearRescan={() => setRescanUrl(null)} />}
            {view === "history" && <Batch />}
            {view === "channels" && <Channels onRescanUrl={triggerRescan} />}
            {view === "benchmarks" && <Benchmarks />}
            {view === "report" && <Report go={go} />}
          </>
        )}
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-black/90 backdrop-blur-xl lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Primary mobile"
      >
        <div className="flex">
          {NAV_TABS.map(({ id, mobileLabel, icon: Icon }) => {
            const active = view === id;
            return (
              <button
                type="button"
                key={id}
                onClick={() => go(id)}
                aria-label={mobileLabel}
                aria-current={active ? "page" : undefined}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold ${
                  active ? "text-[#F5F5F7]" : "text-white/55"
                }`}
              >
                <Icon size={18} />
                {mobileLabel}
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal />
      <SavedLibraryModal open={libraryOpen} onClose={() => setLibraryOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} go={go} onQuickSample={triggerRescan} />
    </div>
  );
}
