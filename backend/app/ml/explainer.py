"""Explainable token highlighting + neutral rewrite (pure).

Phase 4: stopword filtering and extra curiosity cues live HERE (explainer
layer) — never in features.py — so the trained 18-feature classical bundle
sees the exact same feature distribution it was trained on. The cue bonus
adjusts only the DISPLAYED curiosity_gap subscore returned by explain().
"""
from __future__ import annotations
import re
from .features import BAIT_LEXICON, STOPWORDS, extract_features, subscores_from_features

BAIT_WORDS = set()
for p in BAIT_LEXICON: BAIT_WORDS.update(p.split())
BAIT_WORDS |= {"shocking","secret","viral","insane","unbelievable","speechless","stunned","miracle","banned","exposed"}
BAIT_WORDS -= STOPWORDS
# Explainer-layer stopword guard (features.STOPWORDS stays untouched):
# filler verbs that must never surface as bait triggers.
_EXPLAINER_STOPWORDS = STOPWORDS | {"taking", "getting", "making", "doing", "saying", "going"}
INFO_WORDS = {"study","report","researchers","officials","according","data","survey","participants","revenue","budget","policy","guidelines","published","government","council","parliament","ministry","university","journal","results","found","show","shows","said","says"}

# Curiosity-gap cues scored at the explainer layer only (display subscores).
MYSTERY_ADVERBS = {"quietly", "secretly", "silently", "suddenly", "finally", "actually"}

REPLACEMENTS = [
 (r"you won't believe",""),(r"you wont believe",""),(r"what happened next",""),(r"doctors hate","researchers question"),
 (r"gone wrong",""),(r"will shock you",""),(r"will leave you stunned",""),(r"left everyone speechless",""),(r"speechless","silent"),
 (r"shocking","notable"),(r"unbelievable","unusual"),(r"insane","unusual"),(r"secret","unknown detail"),(r"miracle","remedy"),
 (r"you need to see",""),(r"watch till the end",""),(r"wait for it",""),(r"before it's too late",""),(r"act now",""),
]
def neutral_rewrite(headline: str) -> str:
    t=headline or ""
    for pat,repl in REPLACEMENTS: t=re.sub(pat,repl,t,flags=re.I)
    # drop teaser suffix after em dash / colon teaser
    if "—" in t:
        left,right=t.split("—",1)
        if len(left.split())>=4 and re.search(r"you|shock|stun|believe|speechless",right,re.I): t=left
    t=re.sub(r"[!?]{1,3}","",t); t=re.sub(r"\.\.\.","",t)
    # lower ALL-CAPS words, title-case normalisation
    def _fix(m):
        w=m.group(0); return w.capitalize() if w.isupper() and len(w)>1 else w
    t=re.sub(r"\b[A-Z]{2,}\b",_fix,t)
    t=re.sub(r"\s+"," ",t).strip(" ,.-")
    # remove leading listicle teaser remnants like "Top 10 Things About X You Never Knew"
    t=re.sub(r"\byou never knew\b.*$","",t,flags=re.I).strip()
    if len(t.split())<4:
        t=(t.rstrip(".")+" , officials report").replace(" ,",",")
    return t[0].upper()+t[1:] if t else "Headline details reported by officials."


def _normalized_key(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", (s or "").lower())).strip()


def distinct_neutral_rewrite(headline: str, candidate: str | None) -> str | None:
    """Return candidate only if it is non-empty and not a case/punctuation
    echo of the original headline; else None (UI hides the row)."""
    if not candidate or not str(candidate).strip():
        return None
    if _normalized_key(str(candidate)) == _normalized_key(headline or ""):
        return None
    return str(candidate).strip()


def resolve_neutral_rewrite(headline: str, regex_candidate: str | None,
                            ai_title: str | None = None, dearrow_title: str | None = None) -> str | None:
    """Precedence: DeArrow community title > AI neutral title > regex rewrite,
    each only when distinct from the original headline."""
    for cand in (dearrow_title, ai_title, regex_candidate):
        out = distinct_neutral_rewrite(headline, cand)
        if out:
            return out
    return None


def highlight_tokens(headline: str, model_weights: dict[str,float] | None = None) -> list[dict]:
    toks=re.findall(r"[A-Za-z][A-Za-z'\-]*|\d+(?:[.,]\d+)?%?|[^\sA-Za-z0-9]", headline or "")
    out=[]; low_text=(headline or "").lower()
    for tok in toks:
        low=tok.lower().strip(".,!?")
        w=(model_weights or {}).get(low,0.0)
        if low in _EXPLAINER_STOPWORDS or not re.search(r"[A-Za-z0-9]", tok):
            out.append({"token":tok,"type":"neutral","weight":round(float(w),4)}); continue
        # bigram check skipped per-token; lexicon phrase membership approximated by word
        is_bait = low in BAIT_WORDS or w>0.25 or any(low==p for p in BAIT_WORDS)
        # Sensational verbs count as bait cues at the explainer layer.
        if low in MYSTERY_ADVERBS and re.search(rf"\b{re.escape(low)}\b", low_text):
            is_bait = is_bait or low in {"quietly", "secretly"}
        is_info = low in INFO_WORDS or tok[:1].isupper() and tok not in {"You","This","What","Why","How","Top","Watch"} or tok[0].isdigit()
        # proper noun mid-headline informative
        if is_bait and low not in INFO_WORDS: kind="bait"
        elif is_info: kind="info"
        else: kind="neutral"
        out.append({"token":tok,"type":kind,"weight":round(float(w),4)})
    return out


def _curiosity_cue_bonus(headline: str, f: dict) -> float:
    t = headline or ""
    low_toks = set(re.findall(r"[a-z']+", t.lower()))
    bonus = 0.0
    if "…" in t or "..." in t:
        bonus += 1.0
    bonus += min(1.4, 0.7 * len(low_toks & {"quietly", "secretly", "silently"}))
    if f.get("all_caps_word_ratio", 0) > 0.05:
        bonus += 0.8
    if f.get("digit_listicle_start", 0) > 0:
        bonus += 0.7
    if re.search(r"\b\d+(\.\d+)?\s*(%|percent|million|billion|trillion)\b", t.lower()):
        bonus += 0.5
    return bonus


def explain(headline: str, prob: float, features: dict | None = None, weights: dict | None = None) -> dict:
    f=features or extract_features(headline)
    toks=highlight_tokens(headline, weights)
    bait_toks=[t["token"] for t in toks if t["type"]=="bait"]
    if prob>=0.65:
        txt=f"High clickbait risk ({prob:.0%}): sensational trigger language" + (f" including '{', '.join(bait_toks[:4])}'" if bait_toks else "") + " creates a curiosity gap that the headline does not resolve."
    elif prob>=0.4:
        txt="Borderline headline: some promotional or emotional phrasing is present, but informative content is also detectable."
    else:
        txt=f"Low clickbait risk ({prob:.0%}): the headline carries concrete, verifiable information and little sensational trigger language."
    # Display-layer subscores: base formula + explainer-only curiosity cues.
    subs = subscores_from_features(f, prob)
    subs["curiosity_gap"] = round(min(10.0, subs["curiosity_gap"] + _curiosity_cue_bonus(headline or "", f)), 1)
    return {"tokens":toks,"explanation":txt,
            "neutral_rewrite":distinct_neutral_rewrite(headline or "", neutral_rewrite(headline or "")),
            "bait_tokens":bait_toks,"subscores":subs}
