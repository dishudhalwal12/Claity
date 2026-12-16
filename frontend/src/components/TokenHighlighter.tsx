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
              style={bait ? { color: "#FF8A80", background: "rgba(255,90,78,0.16)", borderRadius: 6, padding: "1px 4px", fontWeight: 700 }
                : info ? { color: "#5CE1E6", background: "rgba(92,225,230,0.10)", borderRadius: 6, padding: "1px 4px" }
                : undefined}>{t.token}{" "}</span>
          );
        })}
      </p>
      <div className="mt-3 flex gap-4 text-[11px] text-white/55">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#FF5A4E]" />Bait trigger</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#5CE1E6]" />Informative</span>
      </div>
    </div>
  );
}
