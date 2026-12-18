import { useCallback, useEffect, useRef, useState } from "react";
import { Zap, ScanSearch, History, BarChart3, GraduationCap } from "lucide-react";
import Analyze from "./views/Analyze";
import Batch from "./views/Batch";
import Benchmarks from "./views/Benchmarks";
import Report from "./views/Report";
import ShareResult from "./views/ShareResult";
import { extractYouTubeUrl, shouldProcessShare, type LastShare } from "./share";
import { ShareIntent, isNativeShareAvailable } from "./native/shareIntent";

export type View = "analyze" | "history" | "benchmarks" | "report";
const PATHS: Record<View, string> = { analyze: "/", history: "/batch", benchmarks: "/benchmarks", report: "/report" };
const FROM_PATH = (p: string): View => (Object.entries(PATHS).find(([, v]) => v === p)?.[0] as View) ?? "analyze";

const TABS: { id: View; label: string; mobileLabel: string; icon: typeof ScanSearch }[] = [
  { id: "analyze", label: "Analyze", mobileLabel: "Analyze", icon: ScanSearch },
  { id: "history", label: "History & Batch", mobileLabel: "History", icon: History },
  { id: "benchmarks", label: "Benchmarks", mobileLabel: "Benchmarks", icon: BarChart3 },
  { id: "report", label: "Report", mobileLabel: "Report", icon: GraduationCap },
];

export default function App() {
  const [view, setView] = useState<View>(() => FROM_PATH(window.location.pathname));
  const [shareText, setShareText] = useState<string | null>(null);
  const lastShare = useRef<LastShare | null>(null);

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
      } catch { /* plugin absent (web) — no-op */ }
      try {
        const l = await ShareIntent.addListener("shareReceived", (e) => handleShareText(e.text));
        if (cancelled) void l.remove(); else listener = l;
      } catch { /* plugin absent (web) — no-op */ }
    })();
    return () => { cancelled = true; void listener?.remove(); };
  }, [handleShareText]);

  const go = (v: View) => { setView(v); window.history.pushState({}, "", PATHS[v]); window.scrollTo({ top: 0 }); };
  useEffect(() => {
    const onPop = () => setView(FROM_PATH(window.location.pathname));
    window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop);
  }, []);

  if (shareText !== null) {
    return <ShareResult text={shareText} onClose={() => setShareText(null)} />;
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#07070A]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-12 max-w-[1280px] items-center justify-between px-4 md:h-14 sm:px-5">
          <button onClick={() => go("analyze")} className="flex items-center gap-2" aria-label="BaitLens home">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black"><Zap size={16} fill="currentColor" /></span>
            <span className="text-[16px] font-extrabold tracking-tight">BaitLens</span>
          </button>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {TABS.map(({ id, label }) => {
              const active = view === id;
              return (
                <button key={id} onClick={() => go(id)} aria-current={active ? "page" : undefined}
                  className={`rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors ${active ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"}`}>{label}</button>
              );
            })}
          </nav>
        </div>
      </header>

      <main key={view} className="pb-20 md:pb-10">
        {view === "analyze" && <Analyze />}
        {view === "history" && <Batch />}
        {view === "benchmarks" && <Benchmarks />}
        {view === "report" && <Report go={go} />}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#07070A]/90 backdrop-blur-xl md:hidden" aria-label="Primary mobile">
        <div className="flex">
          {TABS.map(({ id, mobileLabel, icon: Icon }) => {
            const active = view === id;
            return (
              <button key={id} onClick={() => go(id)} aria-label={mobileLabel} aria-current={active ? "page" : undefined}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold ${active ? "text-[#F5F5F7]" : "text-white/55"}`}>
                <Icon size={20} />{mobileLabel}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
