"""Model loading + prediction. Falls back to a transparent heuristic if untrained."""
from __future__ import annotations
import json, math
from pathlib import Path
import numpy as np, pandas as pd, joblib
from .features import extract_features, FEATURE_NAMES, subscores_from_features, detect_tactic
from .trainer import make_frame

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
    f=extract_features(headline)
    bundle=load_bundle()
    comparison={}
    if bundle and bundle.get("models"):
        frame=make_frame([headline])
        for name,m in bundle["models"].items():
            try: comparison[name]=round(float(m.predict_proba(frame)[0,1]),4)
            except Exception: pass
        active=model_name if model_name in comparison else bundle.get("best_model")
        prob=comparison.get(active, heuristic_prob(headline,f))
        active_name=active or "heuristic"
    else:
        prob=heuristic_prob(headline,f); active_name=model_name or "heuristic-fallback"
        comparison={active_name: round(float(prob),4)}
    risk=int(round(prob*100))
    verdict="Clickbait" if risk>=65 else ("Borderline" if risk>=40 else "Legitimate")
    evalrep=bundle.get("evaluation",{}) if bundle else {}
    best_f1=evalrep.get("models",{}).get(bundle.get("best_model",""),{}).get("f1") if bundle else None
    return {"headline":headline,"risk_score":risk,"probability":round(float(prob),4),"verdict":verdict,
      "active_model":active_name,"model_comparison":comparison,"features":f,
      "subscores":subscores_from_features(f,float(prob)),"tactic":detect_tactic(headline,f),
      "weights":_cache.get("weights",{}),"confidence_f1":best_f1}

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
