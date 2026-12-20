import { AlertTriangle, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";

/**
 * Persistent, dismissible banner for sign-in/OAuth failures (A1). Rendered at
 * the top of every route plus inside the AuthModal and SignInWall so a
 * failed Google return leg can never look like a silent bounce-back.
 */
export default function AuthErrorBanner() {
  const { authError, clearAuthError, signInGoogle, openModal } = useAuth();
  if (!authError) return null;
  return (
    <div
      data-testid="auth-error-banner"
      role="alert"
      className="relative z-[60] mx-auto flex w-full max-w-[1280px] items-start gap-3 border-b border-[#FF2A54]/40 bg-[rgba(46,8,16,0.96)] px-4 py-3 text-sm text-[#FCA5A5] sm:px-5"
    >
      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-relaxed">
        {authError.message}{" "}
        <span className="font-mono text-[12px] opacity-80">[{authError.code}]</span>
      </p>
      <button
        type="button"
        data-testid="auth-error-retry"
        onClick={() => {
          void signInGoogle().catch(() => {
            // authError state already carries the reason; also reopen modal
            // paths remain available via the header Sign In button.
            openModal();
          });
        }}
        className="shrink-0 rounded-full border border-[#FF2A54]/50 bg-[#FF2A54]/15 px-3 py-1 text-xs font-bold text-white hover:bg-[#FF2A54]/25"
      >
        Retry Sign In
      </button>
      <button
        type="button"
        aria-label="Dismiss sign-in error"
        onClick={clearAuthError}
        className="shrink-0 rounded-full p-1 text-[#FCA5A5]/80 hover:text-white"
      >
        <X size={14} />
      </button>
    </div>
  );
}
