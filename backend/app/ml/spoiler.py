"""Clickbait spoiler engine (Webis-22 style) + headline-body alignment. Pure/local."""
from __future__ import annotations
import re
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

def split_sentences(body: str) -> list[str]:
    parts=re.findall(r"[^.!?]+[.!?]+|[^.!?]+$", body or "")
    return [p.strip() for p in parts if len(p.strip())>15]

def classify_spoiler_type(headline: str) -> str:
    low=(headline or "").lower()
    if re.search(r"\b\d+\s+(ways|reasons|things|tips|facts|secrets|photos|steps)\b", low) or re.search(r"how many", low) or low.count("?")>=2 or re.search(r"\band\b.{0,40}\band\b", low) and re.search(r"\d", low):
        return "Multi-part"
    if re.search(r"\b\d+\b", low) and re.search(r"\b(ways|reasons|things|tips)\b", low): return "Multi-part"
    if "?" in (headline or "") or re.match(r"\s*(why|how|what|when|where|who)\b", low): return "Phrase"
    return "Passage"

# Opening greetings / filler that must never win spoiler ranking.
INTRO_FILLER_RES = [
    re.compile(p, re.I) for p in [
        r"^\W*(all right,? so|hey guys|hi guys|hello everyone|welcome back|today we're going to|today we are going to|in today's video|before we (start|get started)|so,? (hey|hi|welcome)|thanks for (watching|joining))",
        r"\b(make sure to )?(like and|hit that) subscribe",
        r"^\W*(so|well|okay|ok),?\s+(today|in this video|let'?s)",
    ]
]

def is_intro_filler(text: str) -> bool:
    t = (text or "").strip()
    return any(p.search(t) for p in INTRO_FILLER_RES)

def _entity_number_density(sent: str) -> float:
    proper=len(re.findall(r"\b[A-Z][a-z]+\b", sent)); nums=len(re.findall(r"\d", sent))
    info=len(re.findall(r"\b(study|report|officials|found|showed|said|says|according|data|percent|%|billion|million)\b", sent.lower()))
    return proper*0.35+nums*0.25+info*0.5

def alignment_and_spoiler(headline: str, body: str, segments: list[dict] | None = None) -> dict:
    sent_starts: list[float | None] = []
    if segments:
        sents=[]
        for seg in segments:
            seg_text=(seg.get("text") or "") if isinstance(seg, dict) else str(seg)
            for s in split_sentences(seg_text):
                sents.append(s)
                sent_starts.append(float(seg.get("start_sec", seg.get("start", 0.0)) or 0.0) if isinstance(seg, dict) else None)
        if not sents:
            sents=split_sentences(body); sent_starts=[None]*len(sents)
    else:
        sents=split_sentences(body); sent_starts=[None]*len(sents)
    if not sents:
        return {"spoiler_type":classify_spoiler_type(headline),"spoiler_answer":"","spoiler_passage":"","alignment_score":0.0,"alignment_label":"No body text","top_sentences":[]}
    try:
        vec=TfidfVectorizer(stop_words="english",ngram_range=(1,2)); mat=vec.fit_transform([headline]+sents)
        sims=cosine_similarity(mat[0], mat[1:])[0]
    except Exception:
        sims=np.zeros(len(sents))
    scores=[]
    intro_cutoff = int(len(sents)*0.10) if len(sents) >= 10 else 0
    for i,s in enumerate(sents):
        score=float(sims[i])*3.0 + _entity_number_density(s)*0.35 - i*0.04
        if is_intro_filler(s) or i < intro_cutoff:
            score -= 2.0  # opening filler: down-weighted, still eligible if nothing else exists
        scores.append((score,i,s,float(sims[i])))
    scores_sorted=sorted(scores, reverse=True)
    top_idx=sorted([s[1] for s in scores_sorted[:3]])
    top_sents=[sents[i] for i in top_idx]
    max_sim=float(max(sims)) if len(sims) else 0.0
    # alignment combines best sentence similarity + entity overlap
    h_ents=set(re.findall(r"\b[A-Z][a-z]+\b|\d+", headline or "")); b_ents=set(re.findall(r"\b[A-Z][a-z]+\b|\d+", body or ""))
    overlap=len(h_ents & b_ents)/max(1,len(h_ents)) if h_ents else 0.3
    align=float(np.clip( (max_sim*0.75+overlap*0.35)*100, 0, 100))
    # Quick inverse: if headline teaser with no overlap, lower
    if re.search(r"you won't believe|what happened next|this one|here's why", (headline or "").lower()) and overlap<0.2:
        align*=0.55
    stype=classify_spoiler_type(headline)
    best=scores_sorted[0][2]
    if stype=="Multi-part":
        answer=" ".join(top_sents[:3])
    elif stype=="Phrase":
        # phrase = best sentence trimmed to clause containing entities/numbers if possible
        clauses=re.split(r"[,;]|\band\b", best)
        cand=[c.strip() for c in clauses if _entity_number_density(c)>0.8] or clauses
        answer=(cand[0] if cand else best).rstrip(".")
        if len(answer.split())<5: answer=best
    else:
        answer=best
    label="Strongly aligned" if align>=65 else ("Partially aligned — buried detail" if align>=35 else "Misaligned / bait-and-switch risk")
    out={"spoiler_type":stype,"spoiler_answer":answer,"spoiler_passage":best,"alignment_score":round(align,1),
      "alignment_label":label,"top_sentences":top_sents,
      "sentence_scores":[{"sentence":s,"score":round(sc,3),"similarity":round(si,3)} for sc,_,s,si in scores_sorted]}
    if segments:
        out["timed_top_sentences"]=[{"sentence":sents[i],"start_sec":sent_starts[i]} for i in top_idx]
    return out
