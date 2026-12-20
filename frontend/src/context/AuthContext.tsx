import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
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
    await signInWithPopup(auth, googleProvider);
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
