import type { TokenHL } from "../types";

export default function TokenHighlighter({ tokens }: { tokens: TokenHL[] }) {
  if (!tokens.length) return <p className="text-sm text-white/45">Run a scan to see token-level attribution.</p>;
  return (
    <div>
      <p className="leading-loose text-[17px]" aria-label="Highlighted headline tokens">
        {tokens.map((t, i) => {
          const bait = t.type === "bait"; const info = t.type === "info";
          return (
            <span key={i} title={bait ? "Clickbait trigger" : info ? "Informative signal" : t.token}
              style={bait ? { color: "#FCA5A5", background: "rgba(239,68,68,0.16)", borderRadius: 6, padding: "1px 4px", fontWeight: 700 }
                : info ? { color: "#6EE7B7", background: "rgba(52,211,153,0.12)", borderRadius: 6, padding: "1px 4px" }
                : undefined}>{t.token}{" "}</span>
          );
        })}
      </p>
      <div className="mt-3 flex gap-4 text-[11px] text-white/55">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#EF4444]" />Bait trigger</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#34D399]" />Informative</span>
      </div>
    </div>
  );
}
