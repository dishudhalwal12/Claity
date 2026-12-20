import { useId, type CSSProperties } from "react";

/**
 * Canonical BaitLens emblem: punky-red gradient rounded square with a bold
 * dark lightning bolt. Used identically in the hero, navbars, footer,
 * auth modal, and (as generated PNG assets) favicons/extension icons.
 */
export default function BrandLogo({
  className,
  style,
}: {
  readonly className?: string;
  readonly style?: CSSProperties;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const gid = `blLogoGrad${uid}`;
  return (
    <svg viewBox="0 0 240 240" className={className} style={style} role="img" aria-label="BaitLens">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF1E42" />
          <stop offset="100%" stopColor="#FF4D6D" />
        </linearGradient>
      </defs>
      <rect width="240" height="240" rx="54" fill={`url(#${gid})`} />
      <path d="M132 34 L80 134 L116 134 L102 206 L164 102 L126 102 Z" fill="#0A0A0D" />
    </svg>
  );
}
