"""Local extractive QA spoiler (lazy singleton, full profile only).

Model: deepset/roberta-base-squad2. Title becomes the question, retrieved
transcript chunks become the context. Returns None (caller keeps the TF-IDF
spoiler) in lite mode, on failure, or below the confidence threshold.
"""
from __future__ import annotations
import os, re, threading
from .spoiler import split_sentences
from ..transparency import record_error

MODEL_NAME = os.getenv("BAITLENS_QA_MODEL", "deepset/roberta-base-squad2")
CONFIDENCE_THRESHOLD = 0.15
_lock = threading.Lock()
_state: dict = {"tried": False, "ok": False, "tok": None, "model": None, "device": None, "error": None}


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
            from transformers import AutoModelForQuestionAnswering, AutoTokenizer
            tok = AutoTokenizer.from_pretrained(MODEL_NAME)
            model = AutoModelForQuestionAnswering.from_pretrained(MODEL_NAME)
            device = "mps" if torch.backends.mps.is_available() else "cpu"
            model.to(device); model.eval()
            _state.update(tok=tok, model=model, device=device, ok=True)
            return True
        except Exception as e:
            _state["error"] = f"{type(e).__name__}: {e}"
            record_error("qa", f"SQuAD2 QA load failed ({MODEL_NAME}): {_state['error']}")
            return False


def build_question(title: str) -> str:
    """Statement titles become an explicit QA query (QA abstains on statements);
    questions / wh-led titles pass through unchanged."""
    t = (title or "").strip()
    if not t:
        return t
    if t.endswith("?") or re.match(r"\s*(why|how|what|when|where|who|which|is|are|did|do|can|will)\b", t, re.I):
        return t
    return f"What is the main reveal or conclusion about: {t}?"


def available() -> bool:
    from .model_profile import is_full
    return is_full() and _load()


def extract_answer(question: str, context: str) -> dict | None:
    """{span, confidence, sentence} or None when unavailable/low-confidence."""
    if not question or not context or not available():
        return None
    try:
        import torch
        tok, model, device = _state["tok"], _state["model"], _state["device"]
        enc = tok(question, context, return_tensors="pt", truncation="only_second", max_length=512)
        seq_ids = enc.sequence_ids(0)
        inputs = {k: v.to(device) for k, v in enc.items()}
        with torch.no_grad():
            out = model(**inputs)
        start_logits, end_logits = out.start_logits[0].cpu(), out.end_logits[0].cpu()
        s_idx = [int(i) for i in torch.argsort(start_logits, descending=True)[:15].tolist() if int(i) != 0]
        e_idx = [int(i) for i in torch.argsort(end_logits, descending=True)[:15].tolist() if int(i) != 0]
        best = (-1e18, 0, 0)
        for s in s_idx:
            for e in e_idx:
                if e < s or (e - s) > 30:  # span length bound (tokens)
                    continue
                if seq_ids[s] != 1 or seq_ids[e] != 1:
                    continue
                sc = float(start_logits[s] + end_logits[e])
                if sc > best[0]:
                    best = (sc, s, e)
        _, s, e = best
        span = tok.decode(enc["input_ids"][0][s:e + 1], skip_special_tokens=True).strip()
        conf = float(torch.softmax(start_logits, dim=-1)[s] * torch.softmax(end_logits, dim=-1)[e])
        if not span or conf < CONFIDENCE_THRESHOLD:
            return None
        sentence = next((sent for sent in split_sentences(context) if span.lower() in sent.lower()), "")
        return {"span": span, "confidence": round(conf, 4), "sentence": sentence or span, "source": "local_qa"}
    except Exception as ex:
        _state["error"] = f"{type(ex).__name__}: {ex}"
        record_error("qa", f"SQuAD2 QA inference failed ({MODEL_NAME}): {_state['error']}")
        raise RuntimeError(f"[BAITLENS ERROR] qa: SQuAD2 inference failed: {_state['error']}") from ex


def _reset_for_tests() -> None:
    with _lock:
        _state.update(tried=False, ok=False, tok=None, model=None, device=None, error=None)
