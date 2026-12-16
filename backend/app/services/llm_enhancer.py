"""Optional env-gated LLM enhancement. Falls back silently when unset/unreachable."""
from __future__ import annotations
import os, httpx

def llm_enabled() -> bool:
    return bool(os.getenv("OPENAI_API_KEY") or os.getenv("GEMINI_API_KEY"))

def enhance(prompt: str) -> str | None:
    key = os.getenv("OPENAI_API_KEY")
    if key:
        base = (os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
        try:
            r = httpx.post(f"{base}/chat/completions", timeout=12,
                headers={"Authorization": f"Bearer {key}"},
                json={"model": model, "messages":[{"role":"user","content":prompt}], "temperature":0.3})
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"]
        except Exception: return None
    gk = os.getenv("GEMINI_API_KEY")
    if gk:
        model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
        try:
            r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gk}", timeout=12,
                json={"contents":[{"parts":[{"text":prompt}]}]})
            r.raise_for_status()
            return r.json()["candidates"][0]["content"]["parts"][0]["text"]
        except Exception: return None
    return None

def enhance_spoiler(headline: str, local_answer: str) -> str:
    if not llm_enabled(): return local_answer
    out = enhance(f"Rewrite this clickbait spoiler as one crisp factual sentence answering the headline. Headline: {headline}\nEvidence: {local_answer}")
    return out.strip() if out else local_answer
