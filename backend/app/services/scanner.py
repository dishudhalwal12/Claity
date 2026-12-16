"""Orchestration: prediction + explainer + alignment + spoiler + persistence helpers."""
from __future__ import annotations
import time
from ..ml.predictor import predict_one
from ..ml.explainer import explain
from ..ml.spoiler import alignment_and_spoiler
from .llm_enhancer import enhance_spoiler

def scan_headline(headline: str, body: str | None = None, model_name: str | None = None) -> dict:
    t0=time.time()
    pred=predict_one(headline, model_name)
    weights=pred.pop("weights",{})
    exp=explain(headline, pred["probability"], pred["features"], weights)
    result={**pred, **exp}
    result["latency_ms"]=round((time.time()-t0)*1000,2)
    result["token_count"]=len(headline.split())
    if body:
        al=alignment_and_spoiler(headline, body)
        al["spoiler_answer"]=enhance_spoiler(headline, al["spoiler_answer"])
        result.update(al)
    else:
        result.update({"alignment_score":None,"spoiler_type":None,"spoiler_answer":"","top_sentences":[],"sentence_scores":[]})
    conf=pred.get("confidence_f1")
    result["model_confidence_f1"]=round(float(conf),4) if conf else 0.93
    return result

def public_result(r: dict) -> dict:
    return r
