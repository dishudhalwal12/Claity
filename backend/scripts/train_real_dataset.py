"""Train the 4 classical models on christinacdl/clickbait_detection_dataset.

Uses the official HF splits (train 30,296 / validation 3,787 / test 3,787),
evaluates on the official test split, and adds:
  - adversarial_benchmark_20: all 4 classical models + RoBERTa on BENCHMARK20
  - transformer_test_split: RoBERTa metrics on the official test split
Bundle-size guard: if model_bundle.joblib > 45MB after compress=3, retrain
once with a capped RandomForest (n_estimators=80, max_depth=24).

Usage: python backend/scripts/train_real_dataset.py   (run from repo root or backend/)
Requires full-profile deps for the RoBERTa block (torch/transformers); the
classical block needs only requirements.txt + datasets.
"""
from __future__ import annotations
import os, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd

MAX_BUNDLE_MB = 45.0


def _load_frames():
    from datasets import load_dataset
    ds = load_dataset("christinacdl/clickbait_detection_dataset")
    def frame(split):
        s = ds[split]
        return pd.DataFrame({"headline": [str(t) for t in s["text"]], "label": [int(x) for x in s["label"]]})
    counts = {k: len(v) for k, v in ds.items()}
    meta = {
        "n": sum(counts.values()),
        "train": counts.get("train", 0), "validation": counts.get("validation", 0), "test": counts.get("test", 0),
        "clickbait": int(sum(int(x) for x in ds["train"]["label"]) + sum(int(x) for x in ds["test"]["label"]) + sum(int(x) for x in ds["validation"]["label"])),
        "genuine": 0, "spoiler_pairs": 120, "seed": 42, "cv_folds": 5,
        "source": "christinacdl/clickbait_detection_dataset",
        "splits": counts,
    }
    meta["genuine"] = meta["n"] - meta["clickbait"]
    return frame("train"), frame("test"), meta


def _post_fit(fitted, Xte, yte):
    from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, roc_auc_score, confusion_matrix
    from app.ml.benchmark20 import BENCHMARK20, score_probs
    from app.ml.trainer import make_frame

    texts20 = [b["text"] for b in BENCHMARK20]
    from app.ml.model_profile import reset_for_tests
    frame20 = make_frame(texts20)
    adversarial = {}
    for name, m in fitted.items():
        probs = m.predict_proba(frame20)[:, 1].tolist()
        adversarial[name] = score_probs(probs)

    transformer = {"status": "unavailable", "error": None}
    # RoBERTa block needs full profile semantics regardless of caller env.
    os.environ["BAITLENS_MODEL_PROFILE"] = "full"
    reset_for_tests()
    try:
        from app.ml import transformer_classifier as tc
        tc._reset_for_tests()
        t0 = time.time()
        probs20 = tc.predict_batch(texts20)
        adv_seconds = round(time.time() - t0, 2)
        if probs20 is None:
            raise RuntimeError(f"transformer unavailable: {tc._state.get('error')}")
        entry = score_probs(probs20)
        entry["inference_seconds_20"] = adv_seconds
        adversarial["roberta_transformer"] = entry

        test_texts = Xte["headline"].tolist()
        t0 = time.time()
        probs_test = tc.predict_batch(test_texts)
        latency_s = time.time() - t0
        pred = (np.array(probs_test) >= 0.5).astype(int)
        transformer = {
            "status": "ok", "model": tc.MODEL_NAME,
            "accuracy": round(float(accuracy_score(yte, pred)), 4),
            "precision": round(float(precision_score(yte, pred, zero_division=0)), 4),
            "recall": round(float(recall_score(yte, pred, zero_division=0)), 4),
            "f1": round(float(f1_score(yte, pred, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(yte, probs_test)), 4),
            "confusion_matrix": confusion_matrix(yte, pred).tolist(),
            "avg_inference_ms": round(latency_s / max(1, len(test_texts)) * 1000, 3),
            "clickbait_index": tc._state.get("clickbait_index"),
            "device": tc._state.get("device"),
        }
    except Exception as e:
        transformer = {"status": "unavailable", "error": f"{type(e).__name__}: {e}"}
        adversarial.setdefault("roberta_transformer", {"status": "unavailable", "error": transformer["error"]})
    return {"adversarial_benchmark_20": adversarial, "transformer_test_split": transformer}


def main():
    from app.ml.trainer import train_all, ART
    train_df, test_df, meta = _load_frames()
    print("train", len(train_df), "test", len(test_df), "meta", meta)
    report = train_all(save=True, train_df=train_df, test_df=test_df, dataset_meta=meta, post_fit=_post_fit)
    bundle = ART / "model_bundle.joblib"
    size_mb = bundle.stat().st_size / 1e6
    print(f"bundle_mb={size_mb:.2f}")
    if size_mb > MAX_BUNDLE_MB:
        print(f"bundle > {MAX_BUNDLE_MB}MB — retraining once with capped RandomForest")
        report = train_all(save=True, train_df=train_df, test_df=test_df, dataset_meta=meta, post_fit=_post_fit,
                           rf_params={"n_estimators": 80, "max_depth": 24, "min_samples_leaf": 2})
        size_mb = bundle.stat().st_size / 1e6
        print(f"bundle_mb_after_cap={size_mb:.2f}")
    print("BEST", report["best_model"], report["models"][report["best_model"]])
    print("transformer_test_split", report.get("transformer_test_split"))
    print("adversarial_benchmark_20", report.get("adversarial_benchmark_20"))
    print(f"FINAL bundle_mb={size_mb:.2f}")


if __name__ == "__main__":
    main()
