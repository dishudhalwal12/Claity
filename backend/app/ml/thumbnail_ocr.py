"""Local thumbnail OCR (lazy singleton, full profile only).

rapidocr-onnxruntime (CPU ONNX, ~15 MB). Returns None in lite mode, on any
failure, or when no text is detected — callers blend its bait score into
the Pillow visual score only when text exists.
"""
from __future__ import annotations
import io, re, threading
from ..transparency import record_error

_lock = threading.Lock()
_state: dict = {"tried": False, "ok": False, "engine": None, "error": None}


def _load_engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR()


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
            _state["engine"] = _load_engine()
            _state["ok"] = True
            return True
        except Exception as e:
            _state["error"] = f"{type(e).__name__}: {e}"
            record_error("thumbnail_ocr", f"RapidOCR load failed: {_state['error']}")
            return False


def available() -> bool:
    from .model_profile import is_full
    return is_full() and _load()


def _run_ocr(engine, image_bytes: bytes) -> list[str]:
    import numpy as np
    from PIL import Image
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    arr = np.asarray(img)[:, :, ::-1]  # RGB -> BGR for the engine
    result, _elapsed = engine(arr)
    texts: list[str] = []
    for item in result or []:
        # RapidOCR rows: [box, text, probability]
        try:
            txt = str(item[1]).strip()
        except Exception:
            continue
        if txt:
            texts.append(txt)
    return texts


def extract_thumbnail_text(image_bytes: bytes, transcript_text: str = "") -> dict | None:
    """{texts, thumbnail_text, thumbnail_text_bait_score (0-100),
    thumbnail_transcript_alignment (0-100-band cosine*100 smoothed)|None} or None."""
    if not image_bytes or not available():
        return None
    try:
        texts = _run_ocr(_state["engine"], image_bytes)
        joined = re.sub(r"\s+", " ", " ".join(texts)).strip()[:300]
        if not joined:
            return None
        bait = None
        try:
            from .predictor import predict_one
            bait = float(predict_one(joined)["risk_score"])  # canonical 0-100
        except Exception as e:
            # Bait scoring is an optional blend on top of the OCR text itself:
            # record loudly, degrade to no bait score (never raise out of OCR).
            record_error("thumbnail_ocr", f"OCR text bait scoring failed: {type(e).__name__}: {e}")
            bait = None
        alignment = None
        if transcript_text:
            try:
                from .semantic_aligner import embed_texts, tfidf_cosine
                emb = embed_texts([joined, transcript_text[:4000]])
                cos = float(emb[0] @ emb[1]) if emb is not None else tfidf_cosine(joined, transcript_text[:4000])
                alignment = round(max(0.0, min(1.0, cos)) * 100, 1)
            except Exception as e:
                record_error("thumbnail_ocr", f"OCR transcript alignment failed: {type(e).__name__}: {e}")
                alignment = None
        return {
            "texts": texts,
            "thumbnail_text": joined,
            "thumbnail_text_bait_score": round(bait, 1) if bait is not None else None,
            "thumbnail_transcript_alignment": alignment,
        }
    except Exception as e:
        _state["error"] = f"{type(e).__name__}: {e}"
        record_error("thumbnail_ocr", f"RapidOCR inference failed: {_state['error']}")
        raise RuntimeError(f"[BAITLENS ERROR] thumbnail_ocr: RapidOCR inference failed: {_state['error']}") from e


def _reset_for_tests() -> None:
    with _lock:
        _state.update(tried=False, ok=False, engine=None, error=None)
