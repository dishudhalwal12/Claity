import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { auth, db, googleProvider, isFirebaseConfigured } from "../lib/firebase";
import { ensureUserDoc } from "../lib/userStore";
import { setAuthTokenGetter } from "../api/client";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configured: boolean;
  cloudSynced: boolean;
  syncError: string | null;
  modalOpen: boolean;
  openModal: () => void;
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
  const [modalOpen, setModalOpen] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      setAuthTokenGetter(null);
      return;
    }
    // Complete a redirect-based Google sign-in when returning from Google.
    if (typeof getRedirectResult === "function") {
      void getRedirectResult(auth)
        .then((result) => {
          if (result?.user) setUser(result.user);
        })
        .catch(() => undefined);
    }
    const unsub = onAuthStateChanged(auth, (next) => {
      setUser(next);
      setLoading(false);
      if (next && pendingActionRef.current) {
        const resume = pendingActionRef.current;
        pendingActionRef.current = null;
        resume();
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
    if (!auth || !googleProvider) throw new Error("Firebase Auth is not configured in this build.");
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code ?? "";
      const message = err instanceof Error ? err.message : "";
      if (code === "auth/popup-blocked" || message.includes("popup-blocked")) {
        // Firefox (and strict popup blockers) kill Firebase's async popup.
        // A full-page redirect has no popup to block; on return, the
        // getRedirectResult call in the auth effect signs the user in.
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    }
    setModalOpen(false);
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    if (!auth) throw new Error("Firebase Auth is not configured in this build.");
    await signInWithEmailAndPassword(auth, email, password);
    setModalOpen(false);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    if (!auth) throw new Error("Firebase Auth is not configured in this build.");
    await createUserWithEmailAndPassword(auth, email, password);
    setModalOpen(false);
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
    if (!auth) return;
    await firebaseSignOut(auth);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      configured: isFirebaseConfigured,
      cloudSynced,
      syncError,
      modalOpen,
      openModal: () => setModalOpen(true),
      closeModal: () => setModalOpen(false),
      signInGoogle,
      signInEmail,
      signUpEmail,
      resetPassword,
      logout,
      requireAuth,
    }),
    [user, loading, cloudSynced, syncError, modalOpen, signInGoogle, signInEmail, signUpEmail, resetPassword, logout, requireAuth],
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
