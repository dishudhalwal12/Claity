"""Orchestration: prediction + explainer + alignment + spoiler + persistence helpers.

Alignment precedence: SBERT (full) > TF-IDF (lite/fallback).
Spoiler precedence: AI-audit polished > local QA span > TF-IDF extractive.
"""
from __future__ import annotations
import time
from ..ml.predictor import predict_one
from ..ml.explainer import explain, resolve_neutral_rewrite
from ..ml.spoiler import alignment_and_spoiler
from .llm_enhancer import enhance_spoiler, llm_enabled, build_ai_audit
from ..transparency import record_error, current_errors


def _maybe_qa(headline: str, body: str, top_texts: list[str]) -> dict | None:
    """Local extractive QA over retrieved evidence.
    - Lite: QA not enabled (configured engine is TF-IDF) -> None, not an error.
    - Full + QA unavailable/crashing: LOUD [BAITLENS ERROR] (recorded inside
      qa_spoiler) and RuntimeError propagates; caller marks qa source "error".
    - Low-confidence abstention is normal QA behavior -> None (not an error)."""
    from ..ml import qa_spoiler
    from ..ml.model_profile import is_full
    context = "\n".join(top_texts) if top_texts else (body or "")[:4000]
    if not context.strip():
        return None
    if is_full() and not qa_spoiler.available():
        detail = qa_spoiler._state.get("error") or "SQuAD2 QA unavailable in full profile"
        if not any(en.get("component") == "qa" for en in (current_errors() or [])):
            record_error("qa", f"SQuAD2 QA unavailable in full profile: {detail}")
        raise RuntimeError(f"[BAITLENS ERROR] qa: SQuAD2 QA unavailable in full profile: {detail}")
    question = qa_spoiler.build_question(headline)
    # qa_spoiler.extract_answer already enforces confidence >= 0.15.
    return qa_spoiler.extract_answer(question, context[:6000])


def align_and_spoil(headline: str, body: str, segments: list[dict] | None = None) -> dict:
    """TF-IDF alignment/spoiler always; SBERT alignment + QA upgrade in full.
    With timestamped segments, SBERT uses timed chunks (payoff-capable)."""
    al = alignment_and_spoiler(headline, body, segments)
    al["alignment_source"] = "TF-IDF"
    al["qa_spoiler"] = None
    top_texts = al.get("top_sentences") or []
    sem = None
    sbert_failed = False
    try:
        if segments:
            from ..ml.semantic_aligner import semantic_align_timed
            sem = semantic_align_timed(headline, segments)
        if sem is None:
            from ..ml.semantic_aligner import semantic_align
            sem = semantic_align(headline, body)
    except Exception as e:
        record_error("sbert", f"SBERT alignment crash: {type(e).__name__}: {e}")
        sem = None
        sbert_failed = True
    if sem is None:
        # Full profile configures SBERT: unavailable/failed must be EXPLICIT,
        # never silently presented as TF-IDF alignment.
        try:
            from ..ml.model_profile import is_full as _is_full
            if _is_full():
                if not sbert_failed:
                    from ..ml import semantic_aligner as _sa
                    detail = _sa._state.get("error") or "SBERT unavailable in full profile"
                    record_error("sbert", f"SBERT unavailable in full profile: {detail}")
                al["alignment_source"] = "error"
                al["alignment_score"] = None
                al["alignment_label"] = "SBERT error (full profile)"
        except RuntimeError:
            raise
        except Exception as e:
            record_error("sbert", f"SBERT profile check failed: {type(e).__name__}: {e}")
    if sem:
        al["alignment_score"] = sem["alignment_score"]
        al["alignment_label"] = sem["alignment_label"]
        al["top_sentences"] = sem["top_sentences"]
        al["top_chunks"] = sem["top_chunks"]
        al["alignment_source"] = "SBERT"
        top_texts = sem["top_sentences"]
        if sem.get("consecutive_sims") is not None:
            al["consecutive_sims"] = sem["consecutive_sims"]
    try:
        qa = _maybe_qa(headline, body, top_texts)
    except Exception as e:
        if not any(en.get("component") == "qa" for en in (current_errors() or [])):
            record_error("qa", f"SQuAD2 QA crash: {type(e).__name__}: {e}")
        qa = None
        al["qa_spoiler"] = {"span": "", "confidence": 0.0, "sentence": "", "source": "error"}
    if qa:
        al["qa_spoiler"] = qa
        al["spoiler_answer"] = qa["span"]
        al["spoiler_passage"] = qa.get("sentence") or al.get("spoiler_passage", "")
    return al


def _apply_ai_audit(result: dict, headline: str, verdict: str, risk_score, visual_exaggeration_score=None, llm_config=None) -> dict:
    """Attach ai_audit when keys configured (server env OR per-request llm_config);
    polished spoiler wins. Legacy enhance_spoiler polish only when the structured
    audit fails. llm_config is used in-memory only and never stored."""
    try:
        enabled = llm_enabled(llm_config)
    except TypeError:  # legacy stub without llm_config param
        enabled = llm_enabled()
    if not enabled:
        return result
    chunks = result.get("top_chunks") or result.get("top_sentences") or []
    try:
        audit = build_ai_audit(headline, verdict, risk_score, chunks, result.get("qa_spoiler"), visual_exaggeration_score, llm_config=llm_config)
    except TypeError:  # legacy stub without llm_config param
        audit = build_ai_audit(headline, verdict, risk_score, chunks, result.get("qa_spoiler"), visual_exaggeration_score)
    if audit:
        result["ai_audit"] = audit
        result["llm_error"] = None
        if audit.get("polished_spoiler"):
            result["spoiler_answer"] = audit["polished_spoiler"]
    else:
        # NO-FALLBACK: a configured AI failure is surfaced exactly (llm_error +
        # errors[]), never silently papered over with a second AI polish call.
        # The pre-existing local spoiler text stays, clearly accompanied by the
        # llm_error. Legacy stubs (no _last_state attr) keep old behavior.
        state = getattr(build_ai_audit, "_last_state", None)
        err = getattr(build_ai_audit, "_last_error", None)
        if state == "error" and err:
            # Deduped: the single collector entry (component "llm", recorded by
            # llm_enhancer) is mirrored into llm_error — no ai_audit duplicate.
            result["llm_error"] = err
        elif state is None:
            # Legacy test double without transparency attrs: preserve old path.
            try:
                result["spoiler_answer"] = enhance_spoiler(headline, result.get("spoiler_answer", ""), llm_config=llm_config)
            except TypeError:
                result["spoiler_answer"] = enhance_spoiler(headline, result.get("spoiler_answer", ""))
    return result


def scan_headline(headline: str, body: str | None = None, model_name: str | None = None, visual_exaggeration_score=None) -> dict:
    from ..transparency import begin_errors, current_errors
    if current_errors() is None:
        begin_errors()
    t0 = time.time()
    pred = predict_one(headline, model_name)
    weights = pred.pop("weights", {})
    exp = explain(headline, pred["probability"], pred["features"], weights)
    result = {**pred, **exp}
    result["latency_ms"] = round((time.time() - t0) * 1000, 2)
    result["token_count"] = len(headline.split())
    if body:
        al = align_and_spoil(headline, body)
        result.update(al)
        _apply_ai_audit(result, headline, pred["verdict"], pred["risk_score"], visual_exaggeration_score)
        _audit = result.get("ai_audit") or {}
        result["neutral_rewrite"] = resolve_neutral_rewrite(headline, result.get("neutral_rewrite"), ai_title=_audit.get("neutral_title") if isinstance(_audit, dict) else None)
    else:
        result.update({"alignment_score": None, "spoiler_type": None, "spoiler_answer": "", "top_sentences": [], "sentence_scores": [],
                       "alignment_source": None, "qa_spoiler": None})
    conf = pred.get("confidence_f1")
    result["model_confidence_f1"] = round(float(conf), 4) if conf else None
    result["errors"] = list(current_errors() or [])
    result.setdefault("llm_error", None)
    return result


def public_result(r: dict) -> dict:
    return r
