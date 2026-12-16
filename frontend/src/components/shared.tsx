import type { ReactNode } from "react";

export function PopCircle({ children, color, size = 58, className = "" }: { children: ReactNode; color: string; size?: number; className?: string }) {
  return (
    <span className={`floaty flex items-center justify-center rounded-full text-white ${className}`}
      style={{ width: size, height: size, background: "radial-gradient(circle at 32% 28%, rgba(255,255,255,0.22), rgba(16,17,24,0.95) 62%)", border: `1.5px solid ${color}`, boxShadow: `0 0 22px ${color}55, inset 0 1px 0 rgba(255,255,255,0.25)` }}>
      {children}
    </span>
  );
}

export function ChannelCard({ title, icon, color, stats, onClick, children }: { title: string; icon: ReactNode; color: string; stats: [string, string][]; onClick: () => void; children?: ReactNode }) {
  return (
    <button onClick={onClick} className="glass-soft group relative w-full px-5 pt-3 pb-4 text-left transition hover:border-white/25" aria-label={title}>
      <span className="absolute -top-7 left-1/2 -translate-x-1/2"><PopCircle color={color}>{icon}</PopCircle></span>
      <span className="mt-5 flex items-center justify-between">
        <span className="text-[15px] font-medium text-white">{title}</span>
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/35 text-white/80 group-hover:bg-white group-hover:text-black transition">+</span>
      </span>
      {children}
      <span className="mt-6 flex gap-5 text-[12px] text-white/60 num">
        {stats.map(([k, v]) => <span key={k} title={k}>{v}</span>)}
      </span>
    </button>
  );
}

export function VerdictPill({ verdict }: { verdict: string }) {
  const cls = verdict === "Clickbait" ? "bg-[#FF5A4E]/20 text-[#FF9D94] border-[#FF5A4E]/40" : verdict === "Borderline" ? "bg-amber-400/15 text-amber-300 border-amber-400/40" : "bg-[#5CE1E6]/10 text-[#5CE1E6] border-[#5CE1E6]/35";
  return <span className={`chip ${cls}`}>{verdict}</span>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div role="alert" className="rounded-2xl border border-[#FF5A4E]/40 bg-[#FF5A4E]/10 px-4 py-3 text-sm text-[#FFB3AB]">{msg}</div>;
}
