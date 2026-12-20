import type { CollectionName, SavedScanItem, ScanResult } from "../types";

export const COLLECTIONS: CollectionName[] = [
  "Watch Later",
  "Flagged Bait",
  "Research Corpus",
  "Verified Good",
];

function storageKey(uid: string): string {
  return `baitlens_saved_v1_${uid}`;
}

export function loadLocalSaved(uid: string): SavedScanItem[] {
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedScanItem[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalItem(uid: string, collection: CollectionName, r: ScanResult, source: string): SavedScanItem[] {
  const existing = loadLocalSaved(uid);
  const item: SavedScanItem = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    scan_id: r.scan_id ?? null,
    collection,
    headline: r.headline,
    source,
    channel: r.video_id ? "youtube" : "news",
    risk_score: Math.round(r.multimodal?.multimodal_misleading_score ?? r.risk_score),
    verdict: r.verdict,
    payload: {
      tactic: r.tactic,
      spoiler_answer: r.spoiler_answer,
      honesty_score_10: r.delivery_card?.honesty_score_10 ?? null,
      ai_slop_score_10: r.delivery_card?.ai_slop_score_10 ?? null,
      evidence_status: r.evidence_status ?? null,
    },
    created_at: new Date().toISOString(),
    sync_mode: "local",
  };
  const next = [item, ...existing].slice(0, 300);
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(next));
  } catch {
    // quota or private mode
  }
  return next;
}

export function deleteLocalItem(uid: string, id: number | string): SavedScanItem[] {
  const next = loadLocalSaved(uid).filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function loadWatchlist(uid = "guest"): string[] {
  try {
    const raw = window.localStorage.getItem(`baitlens_watchlist_v1_${uid}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveLocalWatchlist(uid: string, names: readonly string[]): void {
  try {
    window.localStorage.setItem(`baitlens_watchlist_v1_${uid}`, JSON.stringify([...names]));
  } catch {
    // ignore storage errors
  }
}

export function toggleWatchlistChannel(channelName: string, uid = "guest"): string[] {
  const cur = loadWatchlist(uid);
  const key = channelName.toLowerCase();
  const next = cur.some((c) => c.toLowerCase() === key)
    ? cur.filter((c) => c.toLowerCase() !== key)
    : [channelName, ...cur];
  try {
    window.localStorage.setItem(`baitlens_watchlist_v1_${uid}`, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
