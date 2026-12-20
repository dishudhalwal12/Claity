import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Trash2, X } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { deleteLocalItem, loadLocalSaved } from "../lib/collections";
import { loadCollections, type StoredCollectionItem } from "../lib/userStore";
import type { SavedScanItem } from "../types";
import { VerdictPill } from "./shared";

function firestoreToSaved(item: StoredCollectionItem): SavedScanItem {
  const scanId = item.scanId != null && /^\d+$/.test(item.scanId) ? Number(item.scanId) : null;
  return {
    id: item.id,
    scan_id: scanId,
    collection: item.collectionName,
    headline: item.title,
    source: item.videoId ? `https://youtu.be/${item.videoId}` : "",
    channel: item.channel,
    risk_score: item.riskScore,
    verdict: item.verdict,
    payload: {},
    created_at: item.savedAt ?? "",
    sync_mode: "cloud",
  };
}

function dedupeKey(item: SavedScanItem): string {
  return `${item.headline.trim().toLowerCase()}|${item.collection}|${item.source}|${item.risk_score}`;
}

/**
 * A6: merge Backend + Firestore + local uid-scoped storage, deduplicated, so
 * saved items never vanish when the backend is offline. Backend entries win
 * ties (they carry the canonical payload), then Firestore, then local.
 */
export default function SavedLibraryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "guest";
  const [items, setItems] = useState<SavedScanItem[]>([]);
  const [cloudAvailable, setCloudAvailable] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const merged: SavedScanItem[] = [];
      const seen = new Set<string>();
      const pushAll = (list: readonly SavedScanItem[]) => {
        for (const item of list) {
          const key = dedupeKey(item);
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(item);
        }
      };
      let anyCloud = false;
      if (user) {
        try {
          const res = await api.savedList();
          if (!cancelled) {
            pushAll(res.items.map((x) => ({ ...x, sync_mode: "cloud" as const })));
            anyCloud = true;
          }
        } catch {
          // Backend offline/unauthenticated — Firestore + local still merge.
        }
        try {
          const stored = await loadCollections(user.uid);
          if (!cancelled) {
            pushAll(stored.map(firestoreToSaved));
            if (stored.length > 0) anyCloud = true;
          }
        } catch {
          // Firestore unavailable — local items below still show.
        }
      }
      if (!cancelled) {
        pushAll(loadLocalSaved(uid));
        setItems(merged);
        setCloudAvailable(anyCloud);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, user, uid]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const remove = async (id: number | string) => {
    const item = items.find((x) => x.id === id);
    setItems((prev) => prev.filter((x) => x.id !== id));
    if (typeof id === "string" && id.startsWith("local-")) {
      deleteLocalItem(uid, id);
      return;
    }
    if (item?.sync_mode === "cloud" && user) {
      try {
        await api.savedDelete(id);
      } catch {
        // Backend copy may already be gone; local cleanup below is enough.
      }
      deleteLocalItem(uid, id);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Saved Library" className="glass-hero max-h-[82vh] w-full max-w-2xl overflow-hidden p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#F5F5F7]">Saved Library</h2>
            <p className="text-xs text-white/55">
              {cloudAvailable ? "Backend + cloud + local, merged" : "Local browser sync"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close saved library"
            className="rounded-full border border-white/10 bg-white/[0.05] p-1.5 text-white/70 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
          {loading ? (
            <p className="py-6 text-center text-sm text-white/55">Loading saved items…</p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-white/55">
              No saved verdicts yet. Click Save on any verdict card to add it to a collection.
            </p>
          ) : (
            items.map((item) => (
              <div key={String(item.id)} className="surface-subtle flex items-center justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#F5F5F7]">{item.headline}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="num font-bold text-white/90">{item.risk_score}%</span>
                    <VerdictPill verdict={item.verdict} />
                    <span className="chip">{item.collection}</span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${item.headline}`}
                  onClick={() => void remove(item.id)}
                  className="text-white/50 hover:text-[#FCA5A5]"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
