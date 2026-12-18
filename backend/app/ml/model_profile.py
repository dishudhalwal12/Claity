"""Model profile routing: BAITLENS_MODEL_PROFILE=full|lite.

full (local / HF Spaces): RoBERTa title classifier, SBERT alignment, QA
spoiler and faster-whisper fallback are available (lazy-loaded).
lite (512MB Render): classical ML only; every DL loader short-circuits.
Unset defaults to full; any unrecognised value falls back to lite (safe).
"""
from __future__ import annotations
import os

_cached: str | None = None


def get_profile() -> str:
    global _cached
    if _cached is None:
        v = (os.getenv("BAITLENS_MODEL_PROFILE") or "full").strip().lower()
        _cached = v if v in {"full", "lite"} else "lite"
    return _cached


def is_full() -> bool:
    return get_profile() == "full"


def reset_for_tests() -> None:
    global _cached
    _cached = None
