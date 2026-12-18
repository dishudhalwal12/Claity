"""Local padding / AI-slop detector (pure, zero API keys, lite-safe).

Score = 0.45*filler + 0.35*repetition + 0.20*payoff_delay (each 0-100).
Repetition: SBERT consecutive-chunk cosine when sims are passed in (full),
else trigram Jaccard over consecutive chunks (lite).
"""
from __future__ import annotations
import re

FILLER_PHRASES = [
    "in today's video", "in todays video", "make sure to like and subscribe",
    "like and subscribe", "hit that subscribe", "you won't believe", "you wont believe",
    "delve into", "delve", "buckle up", "let's dive right in", "lets dive right in",
    "let's dive in", "welcome back", "in this video", "today we're going to",
    "without further ado", "stay tuned", "watch till the end", "watch until the end",
    "you're not going to believe", "you are not going to believe", "game changer",
    "in today's world", "it's important to note", "it is important to note",
    "furthermore", "moreover", "additionally", "in conclusion",
]
_FILLER_RES = [re.compile(re.escape(p), re.I) for p in FILLER_PHRASES]


def _trigrams(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9']+", (text or "").lower())
    if len(words) < 3:
        return set(words)
    return {" ".join(words[i:i + 3]) for i in range(len(words) - 2)}


def _chunk_texts(segments: list[dict]) -> list[str]:
    try:
        from .semantic_aligner import chunk_body_timed
        return [c["text"] for c in chunk_body_timed(segments or [])]
    except Exception:
        return [(s.get("text") or "") if isinstance(s, dict) else str(s) for s in (segments or [])]


def compute_slop(segments: list[dict], payoff_ratio: float | None = None,
                 consecutive_sims: list[float] | None = None) -> dict:
    texts = _chunk_texts(segments)
    full_text = " ".join(texts)
    words = max(1, len(full_text.split()))
    hits = sum(len(p.findall(full_text)) for p in _FILLER_RES)
    filler_density = round(hits * 1000.0 / words, 3)  # hits per 1000 words
    filler_score = min(100.0, filler_density * 25.0)

    if texts and len(texts) > 1:
        if consecutive_sims:
            sims = [max(0.0, min(1.0, float(s))) for s in consecutive_sims]
            repetition_ratio = round(sum(sims) / len(sims), 4) if sims else 0.0
        else:
            tri = [_trigrams(t) for t in texts]
            jac = []
            for a, b in zip(tri, tri[1:]):
                union = a | b
                jac.append(len(a & b) / len(union) if union else 0.0)
            repetition_ratio = round(sum(jac) / len(jac), 4) if jac else 0.0
    else:
        repetition_ratio = 0.0
    repetition_score = repetition_ratio * 100.0

    payoff_delay_score = round(float(payoff_ratio) * 100.0, 1) if payoff_ratio is not None else 0.0
    score = round(min(100.0, max(0.0, 0.45 * filler_score + 0.35 * repetition_score + 0.20 * payoff_delay_score)), 1)
    label = "Crisp" if score < 35 else ("Moderate Fluff" if score <= 65 else "Heavy Padding / AI Slop")
    return {
        "slop_padding_score": score,
        "filler_density": filler_density,
        "repetition_ratio": repetition_ratio,
        "payoff_delay_score": payoff_delay_score,
        "label": label,
    }
