"""Local semantic (SBERT) title<->body alignment (lazy singleton, full only).

Falls back to word-window chunking for unpunctuated auto-captions, and to
None (caller uses TF-IDF alignment) in lite mode or on any failure.
Calibration from the OSS audit: cosine ~0.05 (mismatch) -> 0, ~0.80+ (honest) -> ~100.
"""
from __future__ import annotations
import os, threading
import numpy as np
from .spoiler import split_sentences
from ..transparency import record_error

MODEL_NAME = os.getenv("BAITLENS_SBERT_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
_lock = threading.Lock()
_state: dict = {"tried": False, "ok": False, "model": None, "error": None}


def _load() -> bool:
    if _state["tried"]:
        return _state["ok"]
    with _lock:
        if _state["tried"]:
            return _state["ok"]
        _state["tried"] = True
        try:
            from .model_profile import is_full
            if not is_full():
                _state["error"] = "lite profile"
                return False
            from sentence_transformers import SentenceTransformer
            import torch
            device = "mps" if torch.backends.mps.is_available() else "cpu"
            _state["model"] = SentenceTransformer(MODEL_NAME, device=device)
            _state["ok"] = True
            return True
        except Exception as e:
            _state["error"] = f"{type(e).__name__}: {e}"
            record_error("sbert", f"SBERT load failed ({MODEL_NAME}): {_state['error']}")
            return False


def available() -> bool:
    from .model_profile import is_full
    return is_full() and _load()


def chunk_body(body: str) -> list[str]:
    """Sentence chunks (4 sentences, stride 2); word-window fallback (80/40)
    when sentences are missing/too few or any chunk exceeds ~120 words."""
    sents = split_sentences(body or "")
    chunks: list[str] = []
    for i in range(0, max(1, len(sents)), 2):
        part = sents[i:i + 4]
        if part:
            chunks.append(" ".join(part))
        if i + 4 >= len(sents):
            break
    if len(sents) < 2 or not chunks or any(len(c.split()) > 120 for c in chunks):
        words = (body or "").split()
        if len(words) <= 80:
            return [" ".join(words)] if words else []
        return [" ".join(words[i:i + 80]) for i in range(0, len(words), 40)]
    return chunks


def _align_label(score: float) -> str:
    return "Strongly aligned" if score >= 65 else ("Partially aligned — buried detail" if score >= 35 else "Misaligned / bait-and-switch risk")


def semantic_align(headline: str, body: str) -> dict | None:
    if not body or not available():
        return None
    try:
        chunks = chunk_body(body)
        if not chunks:
            return None
        model = _state["model"]
        emb = model.encode([headline] + chunks, convert_to_numpy=True, normalize_embeddings=True)
        sims = [float(emb[0] @ e) for e in emb[1:]]
        order = sorted(range(len(chunks)), key=lambda i: -sims[i])
        top_idx = sorted(order[:3])
        top_sims = [sims[i] for i in order[:3]]
        eff = 0.7 * top_sims[0] + 0.3 * (sum(top_sims) / len(top_sims))
        score = float(np.clip((eff - 0.05) / 0.70, 0, 1) * 100)
        return {
            "alignment_score": round(score, 1),
            "alignment_label": _align_label(score),
            "top_sentences": [chunks[i] for i in top_idx],
            "top_chunks": [{"chunk": chunks[i], "similarity": round(sims[i], 4)} for i in order[:3]],
            "alignment_source": "SBERT",
        }
    except Exception as e:
        _state["error"] = f"{type(e).__name__}: {e}"
        record_error("sbert", f"SBERT alignment failed ({MODEL_NAME}): {_state['error']}")
        raise RuntimeError(f"[BAITLENS ERROR] sbert: alignment failed: {_state['error']}") from e


def embed_texts(texts: list[str]):
    """SBERT embeddings (full only) or None in lite. Raises (loudly recorded) on inference failure in full."""
    if not texts or not available():
        return None
    try:
        return _state["model"].encode(texts, convert_to_numpy=True, normalize_embeddings=True)
    except Exception as e:
        _state["error"] = f"{type(e).__name__}: {e}"
        record_error("sbert", f"SBERT embedding failed ({MODEL_NAME}): {_state['error']}")
        raise RuntimeError(f"[BAITLENS ERROR] sbert: embedding failed: {_state['error']}") from e


def tfidf_cosine(a: str, b: str) -> float:
    """Lite-mode cosine via TF-IDF (1,2)-grams; 0.0 on any failure."""
    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.metrics.pairwise import cosine_similarity
        if not (a or "").strip() or not (b or "").strip():
            return 0.0
        mat = TfidfVectorizer(ngram_range=(1, 2)).fit_transform([a, b])
        return float(cosine_similarity(mat[0], mat[1])[0][0])
    except Exception:
        return 0.0


def tfidf_rank(query: str, texts: list[str]) -> list[tuple[int, float]]:
    """Lite retrieval ranking [(index, similarity)] best-first."""
    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.metrics.pairwise import cosine_similarity
        if not texts:
            return []
        mat = TfidfVectorizer(ngram_range=(1, 2)).fit_transform([query] + list(texts))
        sims = cosine_similarity(mat[0], mat[1:])[0]
        return sorted(((i, float(s)) for i, s in enumerate(sims)), key=lambda x: -x[1])
    except Exception:
        return [(i, 0.0) for i in range(len(texts))]


def chunk_body_timed(segments: list[dict]) -> list[dict]:
    """Group timestamped segments into ~80-word / ~4-sentence chunks
    carrying {text, start_sec, end_sec}."""
    chunks: list[dict] = []
    cur_texts: list[str] = []; cur_start = None; cur_end = None; cur_words = 0; cur_sents = 0
    def flush():
        if cur_texts:
            chunks.append({"text": " ".join(cur_texts), "start_sec": float(cur_start or 0.0), "end_sec": float(cur_end or 0.0)})
    for seg in segments or []:
        if not isinstance(seg, dict):
            continue
        txt = (seg.get("text") or "").strip()
        if not txt:
            continue
        start = float(seg.get("start_sec", seg.get("start", 0.0)) or 0.0)
        end = float(seg.get("end_sec", seg.get("end", start)) or start)
        if cur_start is None:
            cur_start = start
        cur_texts.append(txt); cur_end = end
        cur_words += len(txt.split()); cur_sents += len(split_sentences(txt))
        if cur_words >= 80 or cur_sents >= 4:
            flush(); cur_texts = []; cur_start = None; cur_end = None; cur_words = 0; cur_sents = 0
    flush()
    if not chunks and segments:
        joined = " ".join(str(s.get("text", "")) for s in segments if isinstance(s, dict))
        if joined.strip():
            chunks = [{"text": joined, "start_sec": 0.0, "end_sec": 0.0}]
    return chunks


def semantic_align_timed(headline: str, segments: list[dict]) -> dict | None:
    """SBERT alignment over timed chunks; mirrors semantic_align keys and
    adds start_sec/end_sec per top chunk plus consecutive-chunk sims."""
    if not segments or not available():
        return None
    try:
        from .spoiler import is_intro_filler
        chunks = chunk_body_timed(segments)
        if len(chunks) > 3 and is_intro_filler(chunks[0]["text"]):
            chunks = chunks[1:]
        if not chunks:
            return None
        model = _state["model"]
        emb = model.encode([headline] + [c["text"] for c in chunks], convert_to_numpy=True, normalize_embeddings=True)
        sims = [float(emb[0] @ e) for e in emb[1:]]
        order = sorted(range(len(chunks)), key=lambda i: -sims[i])
        top_idx = sorted(order[:3])
        top_sims = [sims[i] for i in order[:3]]
        eff = 0.7 * top_sims[0] + 0.3 * (sum(top_sims) / len(top_sims))
        score = float(np.clip((eff - 0.05) / 0.70, 0, 1) * 100)
        consec = [float(emb[i + 1] @ emb[i + 2]) for i in range(len(chunks) - 1)] if len(chunks) > 1 else []
        return {
            "alignment_score": round(score, 1),
            "alignment_label": _align_label(score),
            "top_sentences": [chunks[i]["text"] for i in top_idx],
            "top_chunks": [{"chunk": chunks[i]["text"], "similarity": round(sims[i], 4),
                            "start_sec": chunks[i]["start_sec"], "end_sec": chunks[i]["end_sec"]} for i in order[:3]],
            "alignment_source": "SBERT",
            "consecutive_sims": consec,
        }
    except Exception as e:
        _state["error"] = f"{type(e).__name__}: {e}"
        record_error("sbert", f"SBERT timed alignment failed ({MODEL_NAME}): {_state['error']}")
        raise RuntimeError(f"[BAITLENS ERROR] sbert: timed alignment failed: {_state['error']}") from e


def _reset_for_tests() -> None:
    with _lock:
        _state.update(tried=False, ok=False, model=None, error=None)
