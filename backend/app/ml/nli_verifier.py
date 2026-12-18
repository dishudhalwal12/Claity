"""Local NLI contradiction cross-encoder (lazy singleton, full only).

Model: cross-encoder/nli-deberta-v3-xsmall (~90 MB, MPS/CPU).
Signature is strict: verify(premise_chunk, hypothesis_title) — premise
(transcript chunk) first, title as hypothesis, so the CrossEncoder pair
is (chunk, title). Label indices are resolved dynamically from
model.config.id2label — never hardcoded. Returns None in lite/on error.
"""
from __future__ import annotations
import os, threading
from ..transparency import record_error

MODEL_NAME = os.getenv("BAITLENS_NLI_MODEL", "cross-encoder/nli-deberta-v3-xsmall")
_lock = threading.Lock()
_state: dict = {"tried": False, "ok": False, "model": None, "labels": None, "error": None}


def _load_model():
    from sentence_transformers import CrossEncoder
    return CrossEncoder(MODEL_NAME, max_length=512)


def _resolve_labels(id2label) -> dict[int, str]:
    """Map model label index -> canonical entailment|neutral|contradiction
    by substring, so permuted id2label orders still map correctly."""
    out: dict[int, str] = {}
    if not id2label:
        return out
    for idx, label in id2label.items():
        s = str(label).lower()
        try:
            i = int(idx)
        except Exception:
            continue
        if "contradict" in s:
            out[i] = "contradiction"
        elif "entail" in s:
            out[i] = "entailment"
        elif "neutral" in s:
            out[i] = "neutral"
    return out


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
            model = _load_model()
            labels = _resolve_labels(getattr(getattr(model, "config", None), "id2label", None))
            if not labels:
                _state["error"] = "no usable id2label on loaded CrossEncoder"
                record_error("nli", f"NLI label resolution failed ({MODEL_NAME}): {_state['error']}")
                return False
            _state.update(model=model, labels=labels, ok=True)
            return True
        except Exception as e:
            _state["error"] = f"{type(e).__name__}: {e}"
            record_error("nli", f"NLI CrossEncoder load failed ({MODEL_NAME}): {_state['error']}")
            return False


def available() -> bool:
    from .model_profile import is_full
    return is_full() and _load()


def verify(premise_chunk: str, hypothesis_title: str) -> dict | None:
    """Score (chunk, title) offline -> {entailment, neutral, contradiction,
    verdict_label} with 0-1 softmax scores, or None."""
    if not (premise_chunk or "").strip() or not (hypothesis_title or "").strip() or not available():
        return None
    try:
        import numpy as np
        model, labels = _state["model"], _state["labels"]
        scores = model.predict([(premise_chunk, hypothesis_title)])
        arr = np.asarray(scores, dtype=float).reshape(-1)
        # softmax (CrossEncoder may already emit softmax probs; re-normalizing
        # a probability vector through softmax would distort it, so detect range).
        if arr.min() < 0 or arr.sum() > 1.5:
            e = np.exp(arr - arr.max())
            probs = e / e.sum()
        else:
            probs = arr / arr.sum() if arr.sum() > 0 else arr
        scores_by_label = {"entailment": 0.0, "neutral": 0.0, "contradiction": 0.0}
        for idx, canonical in labels.items():
            if 0 <= idx < len(probs):
                scores_by_label[canonical] = float(probs[idx])
        verdict_label = max(scores_by_label, key=lambda k: scores_by_label[k]).capitalize()
        return {
            "entailment": round(scores_by_label["entailment"], 4),
            "neutral": round(scores_by_label["neutral"], 4),
            "contradiction": round(scores_by_label["contradiction"], 4),
            "verdict_label": verdict_label,
        }
    except Exception as e:
        _state["error"] = f"{type(e).__name__}: {e}"
        record_error("nli", f"NLI inference failed ({MODEL_NAME}): {_state['error']}")
        raise RuntimeError(f"[BAITLENS ERROR] nli: CrossEncoder inference failed: {_state['error']}") from e


def _reset_for_tests() -> None:
    with _lock:
        _state.update(tried=False, ok=False, model=None, labels=None, error=None)
