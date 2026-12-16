import { useEffect, useState } from "react";
import { Zap, Search, Bell, LayoutGrid, ScanSearch, Youtube, Scissors, FolderUp, BarChart3, GraduationCap, Settings } from "lucide-react";
import Overview from "./views/Overview";
import Scanner from "./views/Scanner";
import YouTubeLab from "./views/YouTubeLab";
import SpoilerStudio from "./views/SpoilerStudio";
import Batch from "./views/Batch";
import Benchmarks from "./views/Benchmarks";
import Report from "./views/Report";

export type View = "overview" | "scanner" | "youtube" | "spoiler" | "batch" | "benchmarks" | "report";
const PATHS: Record<View, string> = { overview: "/", scanner: "/scanner", youtube: "/youtube", spoiler: "/spoiler", batch: "/batch", benchmarks: "/benchmarks", report: "/report" };
const FROM_PATH = (p: string): View => (Object.entries(PATHS).find(([, v]) => v === p)?.[0] as View) ?? "overview";
const TITLES: Record<View, string> = { overview: "Overview", scanner: "Scanner", youtube: "YouTube Lab", spoiler: "Spoiler", batch: "Batch CSV", benchmarks: "ML Benchmarks", report: "Academic Report" };

const DOCK: { id: View; icon: typeof LayoutGrid; label: string }[] = [
  { id: "overview", icon: LayoutGrid, label: "Overview" },
  { id: "scanner", icon: ScanSearch, label: "Live Scanner" },
  { id: "youtube", icon: Youtube, label: "YouTube Lab" },
  { id: "spoiler", icon: Scissors, label: "Spoiler Studio" },
  { id: "batch", icon: FolderUp, label: "Batch & History" },
  { id: "benchmarks", icon: BarChart3, label: "ML Benchmarks" },
  { id: "report", icon: GraduationCap, label: "Academic Report" },
];

export default function App() {
  const [view, setView] = useState<View>(() => FROM_PATH(window.location.pathname));
  const [mode, setMode] = useState<"live" | "research">("live");
  const [sample, setSample] = useState<string>("");

  const go = (v: View) => { setView(v); window.history.pushState({}, "", PATHS[v]); window.scrollTo({ top: 0 }); };
  useEffect(() => {
    const onPop = () => setView(FROM_PATH(window.location.pathname));
    window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop);
  }, []);
  const trySample = (h: string) => { setSample(h); go("scanner"); };
  const research = mode === "research";

  return (
    <div className="min-h-screen">
      {/* top chrome */}
      <header className="fixed inset-x-0 top-0 z-40">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-4">
          <button onClick={() => go("overview")} className="flex items-center gap-2" aria-label="BaitLens home">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-white text-black shadow-[0_0_22px_rgba(124,116,255,0.65)]"><Zap size={18} fill="currentColor" /></span>
            <span className="text-[17px] font-extrabold tracking-tight">BaitLens</span>
            <span className="text-[9px] font-bold text-white/50">AI</span>
          </button>
          <nav className="glass-soft flex items-center gap-1 rounded-full px-2 py-1.5 text-[13px]" aria-label="Mode switcher">
            <button onClick={() => setMode("live")} className={`rounded-full px-4 py-1.5 font-semibold ${!research ? "text-white" : "text-white/45"}`}>{!research && "• "}Live Scanner</button>
            <button onClick={() => { setMode("research"); go("benchmarks"); }} className={`rounded-full px-4 py-1.5 font-semibold ${research ? "text-white" : "text-white/45"}`}>{research && "• "}Research Lab</button>
          </nav>
          <div className="flex items-center gap-2">
            <button onClick={() => go("scanner")} aria-label="Search / quick scan" className="glass flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><Search size={17} /></button>
            <button onClick={() => go("batch")} aria-label="Recent alerts / history" className="glass relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
              <Bell size={17} /><span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-white" />
            </button>
          </div>
        </div>
      </header>

      <main key={view} className="pt-16">
        {view === "overview" && <Overview go={go} trySample={trySample} />}
        {view === "scanner" && <Scanner key={sample} initialHeadline={sample || undefined} />}
        {view === "youtube" && <YouTubeLab />}
        {view === "spoiler" && <SpoilerStudio />}
        {view === "batch" && <Batch />}
        {view === "benchmarks" && <Benchmarks />}
        {view === "report" && <Report />}
      </main>

      {/* bottom dock */}
      <footer className="fixed inset-x-0 bottom-0 z-40">
        <div className="mx-auto mb-3 flex max-w-[1440px] items-center justify-between gap-4 rounded-[28px] bg-[#06060A]/92 px-6 py-3 backdrop-blur-xl border border-white/[0.07] shadow-[0_-8px_40px_rgba(0,0,0,0.55)] mx-3 sm:mx-6" style={{ marginLeft: "max(12px, env(safe-area-inset-left))", marginRight: "max(12px, env(safe-area-inset-right))" }}>
          <span className="min-w-[110px] text-[20px] font-semibold tracking-tight">{TITLES[view]}</span>
          <nav className="flex items-center gap-2" aria-label="Primary">
            {DOCK.map(({ id, icon: Icon, label }) => {
              const active = view === id;
              return (
                <button key={id} onClick={() => go(id)} aria-label={label} title={label} aria-current={active ? "page" : undefined}
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition ${active ? "bg-white text-black shadow-[0_0_24px_rgba(255,255,255,0.35)]" : "bg-[#181820] text-white hover:bg-white/15"}`}>
                  <Icon size={19} />
                </button>
              );
            })}
          </nav>
          <span className="flex min-w-[110px] items-center justify-end gap-2">
            <button onClick={() => go("report")} aria-label="Settings / report" className="flex h-11 w-11 items-center justify-center rounded-full bg-[#181820] hover:bg-white/15"><Settings size={17} /></button>
            <span className="hidden items-center gap-2 sm:flex">
              <span className="flex h-10 w-10 items-center justify-center rounded-full font-extrabold text-black" style={{ background: "linear-gradient(135deg,#FF8A5C,#7C74FF 55%,#5CE1E6)" }}>B</span>
              <span className="text-[13px] font-semibold">BaitLens</span>
            </span>
          </span>
        </div>
      </footer>
    </div>
  );
}
