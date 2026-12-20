import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import BrandLogo from "./BrandLogo";

/**
 * Full-page wall shown when a signed-out visitor hits a gated workspace
 * route (/app, /batch, /channels, /benchmarks, /report) directly.
 * After sign-in the requested route unlocks automatically (App effect).
 */
export default function SignInWall({
  onBack,
  onSignIn,
  onGoogle,
}: {
  readonly onBack: () => void;
  readonly onSignIn: () => void;
  readonly onGoogle: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    try {
      await onGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google sign-in failed.";
      setError(
        msg.includes("popup-blocked") || msg.includes("cancelled-popup-request")
          ? "Popup was blocked or closed. Allow popups for this site, or use email sign-in below."
          : msg,
      );
    }
  };

  return (
    <div className="mx-auto flex min-h-[72vh] w-full max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <BrandLogo className="h-14 w-14 drop-shadow-[0_8px_28px_rgba(255,42,84,0.45)]" />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight text-white">
        Sign in to access BaitLens Workspace
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-white/60">
        Analyzer, history, channels, benchmarks, and reports live behind your account. Your keys
        and collections stay private — scanning gear is local-first, always.
      </p>
      <div className="mt-7 flex w-full flex-col gap-3">
        <button
          type="button"
          onClick={() => void handleGoogle()}
          className="h-11 w-full rounded-full bg-[#f0f0f0] text-sm font-medium text-[#141414] transition-colors hover:bg-white"
        >
          Continue with Google
        </button>
        <button
          type="button"
          onClick={onSignIn}
          className="h-11 w-full rounded-full border border-white/15 bg-white/[0.06] text-sm font-medium text-white backdrop-blur-md transition-colors hover:bg-white/[0.11]"
        >
          Sign in with Email
        </button>
        {error && (
          <p className="rounded-xl border border-[#FF2A54]/40 bg-[#FF2A54]/10 px-3 py-2 text-[12.5px] text-[#FF8FA3]" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={onBack}
          className="mt-2 inline-flex items-center justify-center gap-2 text-sm font-medium text-white/60 transition-colors hover:text-white"
        >
          <ArrowLeft size={15} aria-hidden="true" /> Back to Landing Page
        </button>
      </div>
    </div>
  );
}
