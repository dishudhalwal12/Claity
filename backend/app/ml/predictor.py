"""Model loading + prediction. Falls back to a transparent heuristic if untrained."""
from __future__ import annotations
import json, math
from pathlib import Path
import numpy as np, pandas as pd, joblib
from .features import extract_features, FEATURE_NAMES, subscores_from_features, detect_tactic
from .trainer import make_frame
from ..transparency import record_error

ART = Path(__file__).resolve().parents[2] / "artifacts"
_cache: dict = {}

def load_bundle() -> dict | None:
    if "bundle" in _cache: return _cache["bundle"]
    p = ART/"model_bundle.joblib"
    if p.exists():
        try:
            b=joblib.load(p); _cache["bundle"]=b; _cache["weights"]=_extract_weights(b); return b
        except Exception:
            _cache["bundle"]=None; return None
    _cache["bundle"]=None; return None

def _extract_weights(bundle: dict) -> dict[str,float]:
    try:
        lr=bundle["models"].get("Logistic Regression")
        ct=lr.named_steps["features"]; coef=lr.named_steps["clf"].coef_[0]
        names=ct.get_feature_names_out(); w={}
        for n,c in zip(names,coef):
            key=str(n).split("__",1)[-1]; w[key]=float(c)
        return w
    except Exception: return {}

def heuristic_prob(headline: str, f: dict) -> float:
    logit = -2.2 + f["baitness_lexicon_score"]*0.55 + f["curiosity_gap_score"]*0.42 + f["sensationalism_score"]*0.38 \
        + f["exclamation_count"]*0.35 + f["digit_listicle_start"]*0.9 + f["second_person_pronoun_ratio"]*6 \
        - f["informativeness_score"]*0.42 + (1.2 if "?" in headline else 0)
    return 1/(1+math.exp(-logit))

def predict_one(headline: str, model_name: str | None = None) -> dict:
    from .model_profile import get_profile, is_full
    f=extract_features(headline)
    bundle=load_bundle()
    comparison={}
    # Full profile: RoBERTa is a configured component — failure is LOUD and
    # fatal to the score (no silent degradation to Logistic Regression).
    transformer_prob=None
    if is_full():
        from .transformer_classifier import ROBERTA_MODEL_KEY, predict_proba as _tf_predict
        transformer_prob=_tf_predict(headline)
        if transformer_prob is None:
            from .transformer_classifier import _state as _tf_state
            detail=_tf_state.get("error") or "RoBERTa unavailable in full profile"
            record_error("transformer", f"RoBERTa unavailable in full profile: {detail}")
            raise RuntimeError(f"[BAITLENS ERROR] transformer: RoBERTa unavailable in full profile: {detail}")
        comparison[ROBERTA_MODEL_KEY]=round(float(transformer_prob),4)
    if bundle and bundle.get("models"):
        frame=make_frame([headline])
        for name,m in bundle["models"].items():
            try: comparison[name]=round(float(m.predict_proba(frame)[0,1]),4)
            except Exception as e:
                record_error("predictor", f"classical model {name} inference failed: {type(e).__name__}: {e}")
        if model_name and model_name in comparison:
            active=model_name
        elif transformer_prob is not None:
            active="roberta_transformer"
        elif "Logistic Regression" in comparison:
            active="Logistic Regression"  # lite / error fallback (spec)
        else:
            active=bundle.get("best_model")
        if active not in comparison:
            msg=f"active model {active!r} produced no probability (bundle models failed above)"
            record_error("predictor", msg)
            raise RuntimeError(f"[BAITLENS ERROR] predictor: {msg}")
        prob=comparison[active]
        active_name=active or "heuristic"
    else:
        # NO silent heuristic fallback: a missing/unreadable bundle is a loud,
        # explicit error (the score must never be invented by a logit formula).
        msg="model bundle missing or unreadable (artifacts/model_bundle.joblib); refusing heuristic fallback"
        record_error("predictor", msg)
        raise RuntimeError(f"[BAITLENS ERROR] predictor: {msg}")
    risk=int(round(prob*100))
    verdict="Clickbait" if risk>=65 else ("Borderline" if risk>=40 else "Legitimate")
    evalrep=bundle.get("evaluation",{}) if bundle else {}
    if active_name=="roberta_transformer":
        best_f1=(evalrep.get("transformer_test_split") or {}).get("f1")
        if best_f1 is None:
            best_f1=evalrep.get("models",{}).get(bundle.get("best_model",""),{}).get("f1") if bundle else None
    else:
        best_f1=evalrep.get("models",{}).get(bundle.get("best_model",""),{}).get("f1") if bundle else None
    return {"headline":headline,"risk_score":risk,"probability":round(float(prob),4),"verdict":verdict,
      "active_model":active_name,"model_comparison":comparison,"features":f,
      "model_profile":get_profile(),
      "subscores":subscores_from_features(f,float(prob)),"tactic":detect_tactic(headline,f,float(prob)),
      "weights":_cache.get("weights",{}),"confidence_f1":best_f1}

def _verdict_for(risk: float) -> str:
    return "Clickbait" if risk >= 65 else ("Borderline" if risk >= 40 else "Legitimate")


def predict_batch(texts: list[str]) -> list[dict]:
    """Batched scoring: one transformer batch in full mode, one classical
    predict_proba call in lite mode (never predict_one per item).
    Returns [{risk_score, probability, verdict, active_model}] aligned with texts."""
    texts = list(texts or [])
    if not texts:
        return []
    from .model_profile import is_full
    probs: list[float] | None = None
    active = "Logistic Regression"
    if is_full():
        from .transformer_classifier import predict_batch as _tf_batch
        probs = _tf_batch(texts)
        if probs is None:
            from .transformer_classifier import _state as _tf_state2
            detail = _tf_state2.get("error") or "RoBERTa batch unavailable in full profile"
            record_error("transformer", f"RoBERTa batch unavailable in full profile: {detail}")
            raise RuntimeError(f"[BAITLENS ERROR] transformer: {detail}")
        active = "roberta_transformer"
    if probs is None:
        bundle = load_bundle()
        lr = (bundle or {}).get("models", {}).get("Logistic Regression") if bundle else None
        if lr is None:
            msg = "model bundle missing or Logistic Regression absent; refusing heuristic fallback"
            record_error("predictor", msg)
            raise RuntimeError(f"[BAITLENS ERROR] predictor: {msg}")
        try:
            frame = make_frame(texts)
            probs = [float(p) for p in lr.predict_proba(frame)[:, 1]]
        except Exception as e:
            record_error("predictor", f"Logistic Regression batch inference failed: {type(e).__name__}: {e}")
            raise RuntimeError(f"[BAITLENS ERROR] predictor: Logistic Regression batch failed: {e}") from e
    out = []
    for p in probs:
        risk = round(float(p) * 100)
        out.append({"risk_score": risk, "probability": round(float(p), 4),
                    "verdict": _verdict_for(risk), "active_model": active})
    return out


def predict_batch_classical(texts: list[str]) -> list[dict]:
    """Feed-fast scoring: classical bundle only (never the transformer), so a
    25-card feed scan stays well under budget in both profiles. Same return
    shape as predict_batch: [{risk_score, probability, verdict, active_model}].
    predict_batch itself is preserved unchanged for Phase 4 RSS scoring."""
    texts = list(texts or [])
    if not texts:
        return []
    probs: list[float] | None = None
    active = "Logistic Regression"
    bundle = load_bundle()
    models = (bundle or {}).get("models", {}) if bundle else {}
    if not models:
        msg = "model bundle missing or unreadable (artifacts/model_bundle.joblib); refusing heuristic fallback"
        record_error("predictor", msg)
        raise RuntimeError(f"[BAITLENS ERROR] predictor: {msg}")
    lr = models.get("Logistic Regression")
    if lr is not None:
        try:
            frame = make_frame(texts)
            probs = [float(p) for p in lr.predict_proba(frame)[:, 1]]
        except Exception as e:
            record_error("predictor", f"Logistic Regression batch inference failed: {type(e).__name__}: {e}")
            raise RuntimeError(f"[BAITLENS ERROR] predictor: Logistic Regression batch failed: {e}") from e
    else:  # bundle present but no LR: use its declared best classical model, loudly.
        try:
            frame = make_frame(texts)
            best = bundle.get("best_model")
            m = models.get(best) if best in models else next(iter(models.values()))
            probs = [float(p) for p in m.predict_proba(frame)[:, 1]]
            active = str(best or "classical")
        except Exception as e:
            record_error("predictor", f"classical batch inference failed: {type(e).__name__}: {e}")
            raise RuntimeError(f"[BAITLENS ERROR] predictor: classical batch failed: {e}") from e
    out = []
    for p in probs:
        risk = round(float(p) * 100)
        out.append({"risk_score": risk, "probability": round(float(p), 4),
                    "verdict": _verdict_for(risk), "active_model": active})
    return out


def get_evaluation() -> dict:
    p=ART/"evaluation_report.json"
    if p.exists():
        try: return json.loads(p.read_text())
        except Exception: pass
    b=load_bundle()
    if b and b.get("evaluation"): return b["evaluation"]
    return {"best_model":"heuristic-fallback","models":{},"roc_curves":{},"tactic_breakdown":{},"top_features":[],
      "dataset":{"n":2400,"clickbait":1200,"genuine":1200,"spoiler_pairs":120,"seed":42},"feature_names":FEATURE_NAMES,
      "note":"Model not trained yet. Run: python -m app.ml.trainer"}
