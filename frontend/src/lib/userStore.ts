/**
 * Firestore-backed per-user store for signed-in BaitLens users.
 *
 * Schema (see firestore.rules — owner-only access enforced server-side):
 *   users/{uid}                        profile + preferences
 *   users/{uid}/scans/{scanId}         every analysis result
 *   users/{uid}/collections/{itemId}   saved collection items
 *   users/{uid}/watchlist/{channelSlug} pinned channels
 *   users/{uid}/qaThreads/{videoId}    Ask Video chat threads
 *
 * Guest mode (Firebase unconfigured) is a no-op for reads and a clean
 * thrown error for writes, so callers can surface the reason. Raw API keys
 * are NEVER stored here — per-request keys stay in browser localStorage.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import type { CollectionName } from "../types";

export interface UserPreferences {
  readonly defaultProvider: string;
  readonly defaultModel: string;
  readonly theme: "oled-red";
}

export interface UserProfileInput {
  readonly displayName?: string | null;
  readonly email?: string | null;
  readonly photoURL?: string | null;
}

export interface ScanDocInput {
  readonly scanId: string;
  readonly sourceType: "youtube" | "url" | "headline";
  readonly url?: string;
  readonly videoId?: string;
  readonly title: string;
  readonly channel: string;
  readonly thumbnailUrl?: string;
  readonly riskScore: number;
  readonly verdict: string;
  readonly evidenceStatus?: string;
  readonly honestyScore10?: number | null;
  readonly aiSlopScore10?: number | null;
  readonly titleBait?: number | null;
  readonly thumbnailHype?: number | null;
  readonly contentMismatch?: number | null;
  readonly spoiler?: string;
  readonly payoffTimestampSec?: number | null;
  readonly neutralRewrite?: string;
}

export interface CollectionItemInput {
  readonly scanId?: string | null;
  readonly videoId?: string;
  readonly title: string;
  readonly channel: string;
  readonly riskScore: number;
  readonly verdict: string;
  readonly collectionName: CollectionName;
}

export interface WatchlistInput {
  readonly channel: string;
  readonly lastAvgRisk?: number;
  readonly videosScanned?: number;
  readonly credibilityGrade?: string;
}

export interface QaMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly citations?: readonly { readonly timestamp_sec: number; readonly label: string }[];
  readonly source?: string;
  readonly model?: string;
  readonly timestamp: number;
}

export interface QaThreadInput {
  readonly videoId: string;
  readonly videoTitle?: string;
  readonly messages: readonly QaMessage[];
}

function requireDb() {
  if (!db) throw new Error("Cloud sync is not configured (missing VITE_FIREBASE_* env).");
  return db;
}

function channelSlug(channel: string): string {
  return (
    channel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "channel"
  );
}

function tsToIso(value: unknown): string | undefined {
  if (value && typeof value === "object" && "toDate" in value) {
    const v = value as Timestamp;
    return v.toDate().toISOString();
  }
  return typeof value === "string" ? value : undefined;
}

export async function ensureUserDoc(uid: string, profile: UserProfileInput): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, "users", uid);
  const existing = await getDoc(ref);
  const base: Record<string, unknown> = {
    displayName: profile.displayName ?? null,
    email: profile.email ?? null,
    photoURL: profile.photoURL ?? null,
    lastLoginAt: serverTimestamp(),
    preferences: {
      defaultProvider: "auto",
      defaultModel: "",
      theme: "oled-red",
    } satisfies UserPreferences,
  };
  if (!existing.exists()) {
    base.createdAt = serverTimestamp();
  }
  await setDoc(ref, base, { merge: true });
}

export async function saveScanDoc(uid: string, scan: ScanDocInput): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, "users", uid, "scans", scan.scanId);
  await setDoc(
    ref,
    {
      scanId: scan.scanId,
      sourceType: scan.sourceType,
      url: scan.url ?? null,
      videoId: scan.videoId ?? null,
      title: scan.title,
      channel: scan.channel,
      thumbnailUrl: scan.thumbnailUrl ?? null,
      riskScore: scan.riskScore,
      verdict: scan.verdict,
      evidenceStatus: scan.evidenceStatus ?? null,
      honestyScore10: scan.honestyScore10 ?? null,
      aiSlopScore10: scan.aiSlopScore10 ?? null,
      titleBait: scan.titleBait ?? null,
      thumbnailHype: scan.thumbnailHype ?? null,
      contentMismatch: scan.contentMismatch ?? null,
      spoiler: scan.spoiler ?? null,
      payoffTimestampSec: scan.payoffTimestampSec ?? null,
      neutralRewrite: scan.neutralRewrite ?? null,
      createdAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function saveCollectionItem(uid: string, item: CollectionItemInput): Promise<string> {
  const firestore = requireDb();
  const ref = await addDoc(collection(firestore, "users", uid, "collections"), {
    scanId: item.scanId ?? null,
    videoId: item.videoId ?? null,
    title: item.title,
    channel: item.channel,
    riskScore: item.riskScore,
    verdict: item.verdict,
    collectionName: item.collectionName,
    savedAt: serverTimestamp(),
  });
  return ref.id;
}

export interface StoredCollectionItem extends CollectionItemInput {
  readonly id: string;
  readonly savedAt?: string;
}

export async function loadCollections(uid: string): Promise<StoredCollectionItem[]> {
  if (!db) return [];
  const q = query(collection(db, "users", uid, "collections"), orderBy("savedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      scanId: typeof data.scanId === "string" ? data.scanId : null,
      videoId: typeof data.videoId === "string" ? data.videoId : undefined,
      title: typeof data.title === "string" ? data.title : "",
      channel: typeof data.channel === "string" ? data.channel : "",
      riskScore: typeof data.riskScore === "number" ? data.riskScore : 0,
      verdict: typeof data.verdict === "string" ? data.verdict : "",
      collectionName: (data.collectionName as CollectionName) ?? "Watch Later",
      savedAt: tsToIso(data.savedAt),
    };
  });
}

export async function pinWatchlist(uid: string, input: WatchlistInput): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, "users", uid, "watchlist", channelSlug(input.channel));
  await setDoc(
    ref,
    {
      channel: input.channel,
      pinnedAt: serverTimestamp(),
      lastAvgRisk: input.lastAvgRisk ?? null,
      videosScanned: input.videosScanned ?? null,
      credibilityGrade: input.credibilityGrade ?? null,
    },
    { merge: true },
  );
}

export async function unpinWatchlist(uid: string, channel: string): Promise<void> {
  const firestore = requireDb();
  await deleteDoc(doc(firestore, "users", uid, "watchlist", channelSlug(channel)));
}

/** Cloud watchlist channel names for a user ([] when none / db absent). */
export async function loadWatchlist(uid: string): Promise<string[]> {
  if (!db) return [];
  const snap = await getDocs(collection(db, "users", uid, "watchlist"));
  const names: string[] = [];
  for (const d of snap.docs) {
    const data = d.data() as { channel?: unknown };
    if (typeof data.channel === "string" && data.channel) names.push(data.channel);
  }
  return names;
}

export async function loadQaThread(uid: string, videoId: string): Promise<QaMessage[]> {
  if (!db) return [];
  const snap = await getDoc(doc(db, "users", uid, "qaThreads", videoId));
  if (!snap.exists()) return [];
  const data = snap.data() as { messages?: QaMessage[] };
  return Array.isArray(data.messages) ? data.messages : [];
}

export async function saveQaThread(uid: string, thread: QaThreadInput): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, "users", uid, "qaThreads", thread.videoId);
  await setDoc(
    ref,
    {
      videoId: thread.videoId,
      videoTitle: thread.videoTitle ?? null,
      messages: thread.messages.map((m) => ({ ...m })),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}
