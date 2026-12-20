"""Local transformer title classifier (lazy singleton, full profile only).

Model: ENTUM-AI/roberta-clickbait-classifier. Lite profile: disabled by
configuration (not an error). Full profile: load/inference failures are
logged LOUDLY ([BAITLENS ERROR]) and recorded via transparency.record_error;
callers (predictor) raise instead of silently degrading to classical models.
"""
from __future__ import annotations
import os, threading
from ..transparency import record_error

ROBERTA_MODEL_KEY = "roberta_transformer"
MODEL_NAME = os.getenv("BAITLENS_ROBERTA_MODEL", "ENTUM-AI/roberta-clickbait-classifier")

_lock = threading.Lock()
_state: dict = {"tried": False, "ok": False, "tok": None, "model": None, "device": None, "clickbait_index": 1, "error": None}


def resolve_clickbait_index(id2label) -> int:
    """Negation-aware: 'Non-Clickbait'/'NOT_CLICKBAIT' must NOT match 'bait'."""
    if not id2label:
        return 1
    items = sorted(id2label.items(), key=lambda kv: int(kv[0])) if all(str(k).isdigit() for k in id2label) else list(id2label.items())
    for idx, label in items:
        s = str(label).lower().strip()
        if any(tok in s for tok in ("non-clickbait", "non_clickbait", "not_clickbait", "non clickbait")) or s.startswith(("non", "not")):
            continue
        if "clickbait" in s or "bait" in s:
            return int(idx)
    for idx, label in items:  # bare LABEL_0/LABEL_1 style: assume 1, flagged by caller logs
        if str(label).lower().startswith("label"):
            return int(idx) if str(idx) == "1" else 1
    return 1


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
            import torch
            from transformers import AutoModelForSequenceClassification, AutoTokenizer
            tok = AutoTokenizer.from_pretrained(MODEL_NAME)
            model = AutoModelForSequenceClassification.from_pretrained(MODEL_NAME)
            device = "mps" if torch.backends.mps.is_available() else "cpu"
            model.to(device); model.eval()
            _state.update(tok=tok, model=model, device=device, ok=True,
                          clickbait_index=resolve_clickbait_index(getattr(model.config, "id2label", None)))
            return True
        except Exception as e:  # missing deps, offline, OOM -> LOUD error (no silent fallback)
            _state["error"] = f"{type(e).__name__}: {e}"
            record_error("transformer", f"RoBERTa load failed ({MODEL_NAME}): {_state['error']}")
            return False


def available() -> bool:
    from .model_profile import is_full
    return is_full() and _load()


def predict_proba(text: str) -> float | None:
    probs = predict_batch([text])
    return probs[0] if probs else None


def predict_batch(texts: list[str]) -> list[float] | None:
    """Clickbait probabilities aligned with texts; None when unavailable."""
    if not texts or not available():
        return None
    try:
        import torch
        tok, model, device, ci = _state["tok"], _state["model"], _state["device"], _state["clickbait_index"]
        out: list[float] = []
        with torch.no_grad():
            for i in range(0, len(texts), 32):
                batch = texts[i:i + 32]
                enc = tok(batch, return_tensors="pt", truncation=True, max_length=128, padding=True)
                enc = {k: v.to(device) for k, v in enc.items()}
                logits = model(**enc).logits
                probs = torch.softmax(logits.float(), dim=-1)[:, ci]
                out.extend(float(x) for x in probs.cpu().tolist())
        return out
    except Exception as e:
        _state["error"] = f"{type(e).__name__}: {e}"
        record_error("transformer", f"RoBERTa inference failed ({MODEL_NAME}): {_state['error']}")
        return None


def _reset_for_tests() -> None:
    with _lock:
        _state.update(tried=False, ok=False, tok=None, model=None, device=None, clickbait_index=1, error=None)
