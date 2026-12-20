import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  getRedirectResult,
  setPersistence as firebaseSetPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { auth, db, googleProvider, isFirebaseConfigured } from "../lib/firebase";
import { ensureUserDoc } from "../lib/userStore";
import { setAuthTokenGetter } from "../api/client";

/** Set in sessionStorage immediately before a redirect fallback so the
 *  return leg knows a redirect sign-in was attempted (and can explain a
 *  null/failed result instead of silently looking signed-out). */
export const OAUTH_REDIRECT_FLAG = "baitlens_oauth_redirect_pending";

/** Session keys holding post-auth resume intents. `closeModal()` clears all
 *  of them so a later unrelated sign-in can never fire a stale action (A14). */
const PENDING_SESSION_KEYS = [
  "baitlens_pending_route",
  "baitlens_pending_install",
  "baitlens_pending_copy",
  "baitlens_pending_palette",
  "baitlens_pending_launcher",
] as const;

export interface AuthError {
  readonly code: string;
  readonly message: string;
}

function authErrorFrom(err: unknown, fallbackMessage: string): AuthError {
  const code =
    err !== null && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? String((err as { code: string }).code)
      : "auth/unknown";
  const message = err instanceof Error && err.message ? err.message : fallbackMessage;
  return { code, message };
}

function clearPendingSessionKeys(): void {
  try {
    for (const key of PENDING_SESSION_KEYS) window.sessionStorage.removeItem(key);
  } catch {
    // storage unavailable: nothing to clear.
  }
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configured: boolean;
  cloudSynced: boolean;
  syncError: string | null;
  authError: AuthError | null;
  clearAuthError: () => void;
  modalOpen: boolean;
  modalHint: string | null;
  openModal: (hint?: string) => void;
  closeModal: () => void;
  signInGoogle: () => Promise<void>;
  requireAuth: (action?: () => void) => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [cloudSynced, setCloudSynced] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<AuthError | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalHint, setModalHint] = useState<string | null>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      setAuthTokenGetter(null);
      return;
    }
    // Explicit local persistence (also set at init in lib/firebase.ts; this
    // guarded call keeps the guarantee if init ordering ever changes).
    // Private browsing may reject it — log cleanly, never throw.
    if (typeof firebaseSetPersistence === "function") {
      void firebaseSetPersistence(auth, browserLocalPersistence).catch((err: unknown) => {
        console.warn(
          "[BaitLens] setPersistence(browserLocalPersistence) unavailable:",
          err instanceof Error ? err.message : String(err),
        );
      });
    }
    // Complete a redirect-fallback Google sign-in when returning from Google.
    // A pending-flag + null result (or a thrown error) is surfaced as a
    // visible authError — never swallowed into a silent "signed out" look.
    if (typeof getRedirectResult === "function") {
      let sawPendingRedirect = false;
      try {
        sawPendingRedirect = window.sessionStorage.getItem(OAUTH_REDIRECT_FLAG) === "1";
      } catch {
        sawPendingRedirect = false;
      }
      void getRedirectResult(auth)
        .then((result) => {
          if (result?.user) {
            setUser(result.user);
            setAuthError(null);
          } else if (sawPendingRedirect && !auth?.currentUser) {
            setAuthError({
              code: "auth/redirect-incomplete",
              message:
                "Google sign-in could not complete in this browser session: the sign-in popup was blocked or third-party storage is partitioned. Allow popups for this site (check your popup/ad blocker), then Retry Sign In — or use Email & Password below.",
            });
          }
          if (sawPendingRedirect) {
            try {
              window.sessionStorage.removeItem(OAUTH_REDIRECT_FLAG);
            } catch {
              // storage unavailable
            }
          }
        })
        .catch((err: unknown) => {
          console.error("[BaitLens] getRedirectResult failed:", err);
          const parsed = authErrorFrom(err, "Google sign-in failed.");
          setAuthError(
            sawPendingRedirect
              ? {
                  code: parsed.code,
                  message: `${parsed.message} Google sign-in could not complete in this browser session: the sign-in popup was blocked or third-party storage is partitioned. Allow popups for this site (check your popup/ad blocker), then Retry Sign In — or use Email & Password below.`,
                }
              : parsed,
          );
          try {
            window.sessionStorage.removeItem(OAUTH_REDIRECT_FLAG);
          } catch {
            // storage unavailable
          }
        });
    }
    const unsub = onAuthStateChanged(auth, (next) => {
      setUser(next);
      setLoading(false);
      if (next) {
        setAuthError(null);
        if (pendingActionRef.current) {
          const resume = pendingActionRef.current;
          pendingActionRef.current = null;
          resume();
        }
      }
      if (next && db) {
        ensureUserDoc(next.uid, {
          displayName: next.displayName,
          email: next.email,
          photoURL: next.photoURL,
        })
          .then(() => {
            setCloudSynced(true);
            setSyncError(null);
          })
          .catch((err: unknown) => {
            // Firestore sync warnings stay separate from auth failures and
            // never sign the user out.
            setCloudSynced(false);
            setSyncError(
              err instanceof Error
                ? `Cloud sync failed: ${err.message} (deploy firestore.rules if needed)`
                : "Cloud sync failed",
            );
          });
      } else {
        setCloudSynced(false);
        setSyncError(null);
      }
    });
    setAuthTokenGetter(async () => (auth?.currentUser ? auth.currentUser.getIdToken() : null));
    return () => {
      unsub();
      setAuthTokenGetter(null);
    };
  }, []);

  const signInGoogle = useCallback(async () => {
    if (!auth || !googleProvider) {
      setAuthError({
        code: "auth/not-configured",
        message: "Firebase Auth is not configured in this build.",
      });
      throw new Error("Firebase Auth is not configured in this build.");
    }
    // Popup-first: keeps the user on the page (React state and pending
    // actions survive) and avoids cross-origin storage partitioning between
    // this origin and the Firebase auth domain. Redirect is only a fallback
    // for environments where popups cannot work at all.
    try {
      await signInWithPopup(auth, googleProvider);
      setAuthError(null);
      return;
    } catch (err: unknown) {
      const parsed = authErrorFrom(err, "Google sign-in failed.");
      if (parsed.code === "auth/popup-closed-by-user" || parsed.code === "auth/cancelled-popup-request") {
        setAuthError({
          code: parsed.code,
          message: "Sign-in window was closed before finishing. Click Continue with Google to try again.",
        });
        return;
      }
      if (parsed.code === "auth/popup-blocked" || parsed.code === "auth/operation-not-supported-in-this-environment") {
        try {
          window.sessionStorage.setItem(OAUTH_REDIRECT_FLAG, "1");
        } catch {
          // storage unavailable: return leg falls back to generic handling.
        }
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      setAuthError(parsed);
      throw err instanceof Error ? err : new Error(parsed.message);
    }
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    if (!auth) throw new Error("Firebase Auth is not configured in this build.");
    await signInWithEmailAndPassword(auth, email, password);
    setModalOpen(false);
    setModalHint(null);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    if (!auth) throw new Error("Firebase Auth is not configured in this build.");
    await createUserWithEmailAndPassword(auth, email, password);
    setModalOpen(false);
    setModalHint(null);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (!auth) throw new Error("Firebase Auth is not configured in this build.");
    await sendPasswordResetEmail(auth, email);
  }, []);

  const requireAuth = useCallback(
    (action?: () => void) => {
      if (user) {
        action?.();
        return;
      }
      pendingActionRef.current = action ?? null;
      setModalOpen(true);
    },
    [user],
  );

  const logout = useCallback(async () => {
    setCloudSynced(false);
    setSyncError(null);
    setAuthError(null);
    if (!auth) return;
    await firebaseSignOut(auth);
  }, []);

  const openModal = useCallback((hint?: string) => {
    setModalHint(hint ?? null);
    setModalOpen(true);
  }, []);

  // Explicit cancel (A14): drop the queued action and every sessionStorage
  // resume flag so a later, unrelated sign-in never fires stale intents.
  const closeModal = useCallback(() => {
    pendingActionRef.current = null;
    clearPendingSessionKeys();
    setModalHint(null);
    setModalOpen(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      configured: isFirebaseConfigured,
      cloudSynced,
      syncError,
      authError,
      clearAuthError,
      modalOpen,
      modalHint,
      openModal,
      closeModal,
      signInGoogle,
      signInEmail,
      signUpEmail,
      resetPassword,
      logout,
      requireAuth,
    }),
    [
      user,
      loading,
      cloudSynced,
      syncError,
      authError,
      clearAuthError,
      modalOpen,
      modalHint,
      openModal,
      closeModal,
      signInGoogle,
      signInEmail,
      signUpEmail,
      resetPassword,
      logout,
      requireAuth,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
