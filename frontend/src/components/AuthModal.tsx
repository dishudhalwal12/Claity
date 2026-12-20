import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Lock, Mail, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import AuthErrorBanner from "./AuthErrorBanner";
import BrandLogo from "./BrandLogo";

type AuthMode = "signin" | "signup";

export default function AuthModal() {
  const { modalOpen, closeModal, configured, syncError, modalHint, signInGoogle, signInEmail, signUpEmail, resetPassword } =
    useAuth();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [pwInvalid, setPwInvalid] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!modalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    window.setTimeout(() => firstInputRef.current?.focus(), 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      prevFocus?.focus();
    };
  }, [modalOpen, closeModal]);

  if (!modalOpen) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    const badEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
    const badPw = password.length < 6;
    setEmailInvalid(badEmail);
    setPwInvalid(badPw);
    if (badEmail || badPw) {
      setError(badEmail ? "Enter a valid email address." : "Password must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signin") await signInEmail(trimmedEmail, password);
      else await signUpEmail(trimmedEmail, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await signInGoogle();
    } catch (err) {
      // popup-closed/cancelled are handled inside signInGoogle and surfaced
      // via the persistent authError banner; anything reaching here also
      // feeds the banner, so keep the inline copy short.
      const msg = err instanceof Error ? err.message : "Google sign-in failed.";
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailInvalid(true);
      setError("Enter your email address first to receive a password reset link.");
      return;
    }
    setBusy(true);
    try {
      await resetPassword(trimmedEmail);
      setNotice("Password reset email sent. Check your inbox.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset email.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        data-testid="auth-modal"
        className="glass-hero w-full max-w-md p-6"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-9 w-9 shrink-0" />
            <div>
              <h2 id="auth-modal-title" className="text-lg font-bold text-[#F5F5F7]">
                Sign in to BaitLens
              </h2>
            <p className="mt-1 text-xs text-white/55">
              Optional account for saved collections. Scanning works without signing in.
            </p>
            {modalHint && (
              <p className="mt-1 text-xs font-semibold text-[#FF8FA3]" role="status">
                {modalHint}
              </p>
            )}
          </div>
          <button
            ref={firstInputRef}
            type="button"
            onClick={closeModal}
            aria-label="Close sign in modal"
            className="rounded-full border border-white/10 bg-white/[0.05] p-1.5 text-white/70 hover:text-white"
          >
            <X size={16} />
          </button>
          </div>
        </div>

        <div className="mb-3">
          <AuthErrorBanner />
        </div>

        {!configured ? (
          <div className="space-y-3 rounded-xl border border-white/15 bg-white/[0.04] p-4 text-sm text-white/75">
            <p className="font-semibold text-[#F5F5F7]">Firebase Auth is not configured</p>
            <p className="text-xs leading-relaxed text-white/60">
              Set the six <code className="text-white/90">VITE_FIREBASE_*</code> environment variables
              in <code className="text-white/90">frontend/.env</code> or Vercel project settings to enable
              Google and email sign-in. Guest scanning and local browser collections remain available.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogle()}
              className="btn-ghost w-full justify-center py-2.5"
            >
              Continue with Google
            </button>

            <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.14em] text-white/45">
              <span className="h-px flex-1 bg-white/10" />
              <span>or email</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>

            <div className="inline-flex w-full rounded-full border border-white/10 bg-white/[0.04] p-1" role="tablist">
              {(["signin", "signup"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`flex-1 rounded-full border py-1.5 text-xs font-semibold ${
                    mode === m ? "tab-frosted" : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  {m === "signin" ? "Sign In" : "Create Account"}
                </button>
              ))}
            </div>

            <form onSubmit={(e) => void submit(e)} className="space-y-3" noValidate>
              <label className="block text-xs font-semibold text-white/70">
                Email
                <div className="relative mt-1.5">
                  <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    aria-invalid={emailInvalid}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailInvalid(false);
                    }}
                    placeholder="you@example.com"
                    className={`input !pl-11 ${emailInvalid ? "border-[#EF4444]/60" : ""}`}
                  />
                </div>
              </label>

              <label className="block text-xs font-semibold text-white/70">
                Password
                <div className="relative mt-1.5">
                  <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
                  <input
                    type={showPw ? "text" : "password"}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    value={password}
                    aria-invalid={pwInvalid}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setPwInvalid(false);
                    }}
                    placeholder="At least 6 characters"
                    className={`input !pl-11 !pr-11 ${pwInvalid ? "border-[#EF4444]/60" : ""}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/55 hover:text-white"
                  >
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              {syncError && !error && (
                <p role="alert" className="rounded-xl border border-[#e3b866]/40 bg-[#e3b866]/10 px-3 py-2 text-xs text-[#e3b866]">
                  {syncError}
                </p>
              )}
              {error && (
                <p role="alert" className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                  {error}
                </p>
              )}
              {notice && (
                <p role="status" className="rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-3 py-2 text-xs text-[#6EE7B7]">
                  {notice}
                </p>
              )}

              <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-2.5">
                {busy ? "Please wait…" : mode === "signin" ? "Sign In" : "Create Account"}
              </button>

              {mode === "signin" && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => void handleReset()}
                    className="text-xs text-white/60 hover:text-white"
                  >
                    Forgot password?
                  </button>
                </div>
              )}
            </form>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
