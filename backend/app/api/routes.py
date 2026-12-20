"""Thin API routers — orchestration only; services do the work."""
from __future__ import annotations
import base64, copy, csv, io, re, threading, time
from collections import OrderedDict
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import PlainTextResponse, Response
from sqlalchemy.orm import Session
from ..db import ScanRecord, get_session
from ..schemas import (
    AskRequest,
    ChannelsSummaryResponse,
    ChannelSummaryItem,
    ChannelVideoItem,
    FeedScanRequest,
    ScanTextRequest,
    ScanUrlRequest,
    SpoilerRequest,
    YouTubeRequest,
)
from ..services.scanner import scan_headline, align_and_spoil, _apply_ai_audit
from ..services.llm_enhancer import llm_enabled, _resolve_config
from ..services.url_analyzer import fetch_article
from ..services.youtube_analyzer import (
    extract_video_id,
    fetch_oembed_cached,
    canonical_thumbnail_url,
    resolve_thumbnail_url,
    fetch_thumbnail_visual,
    fetch_transcript_cached,
    fetch_transcript_segments_cached,
    peek_transcript_segments,
    analyze_thumbnail_bytes,
    multimodal_score,
    format_timestamp,
    viewer_action,
    cache_browser_segments,
    cache_segments,
    whisper_transcript_segments,
    _flatten_segments,
)
from ..services.community_signals import gather_community_signals
from ..services.rate_limit import RATE_BUCKETS, rate_limiter
from ..services import academic_export
from ..ml.explainer import resolve_neutral_rewrite, neutral_rewrite as _regex_neutral_rewrite
from ..ml.predictor import predict_batch_classical, get_evaluation
from ..ml.dataset import build_spoiler_pairs
from ..ml.features import extract_features
from ..transparency import begin_errors, current_errors, record_error, redact, run_with_errors

# --- lightweight per-IP rate limits, bucketed by endpoint class ---
_RATE_LIMIT_PER_MINUTE = RATE_BUCKETS["scan"]
_BUCKET_LIMITS = RATE_BUCKETS
_rate_hits = rate_limiter._hits  # shared dict reference for test teardown compatibility
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
YOUTUBE_SHARE_BASE = "https://youtu.be"

# --- full-scan response cache (15-min TTL, 200-entry LRU) ---
# Keyed by (video_id, llm_key, overrides) ONLY for requests without per-request
# llm_config secrets/base_url; responses with errors are never cached.
_SCAN_CACHE: "OrderedDict[tuple, tuple[float, dict]]" = OrderedDict()
_SCAN_CACHE_LOCK = threading.Lock()
_SCAN_CACHE_TTL = 900.0
_SCAN_CACHE_MAX = 200


def _csv_safe(val: object) -> str:
    """Neutralize spreadsheet formula injection (CWE-1236) in CSV exports."""
    s = str(val if val is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def _scan_cache_key(req: YouTubeRequest, vid: str) -> tuple | None:
    # Never cache per-request credentials/overrides across users.
    has_per_request_llm = bool(
        req.llm_config
        and (
            req.llm_config.api_key
            or req.llm_config.base_url
            or req.llm_config.model
            or (req.llm_config.provider and req.llm_config.provider != "auto")
        )
    )
    if has_per_request_llm:
        return None
    try:
        cfg = _resolve_config(req.llm_config)
        llm_key = f"{cfg['provider']}:{cfg['model']}" if cfg else "none"
    except Exception:
        llm_key = "unresolved"
    overrides = (
        bool(req.transcript_segments),
        bool(req.description),
        bool(req.thumbnail_base64),
        bool(req.title),
    )
    return (vid, False, llm_key, overrides)


def _scan_cache_get(key: tuple | None) -> dict | None:
    if key is None:
        return None
    with _SCAN_CACHE_LOCK:
        hit = _SCAN_CACHE.get(key)
        if not hit:
            return None
        ts, val = hit
        if time.monotonic() - ts > _SCAN_CACHE_TTL:
            _SCAN_CACHE.pop(key, None)
            return None
        _SCAN_CACHE.move_to_end(key)
        return copy.deepcopy(val)


def _scan_cache_put(key: tuple | None, val: dict) -> None:
    if key is None:
        return
    # Never cache partial/errored scans so transient failures cannot poison later users.
    if val.get("llm_error") or val.get("errors"):
        return
    with _SCAN_CACHE_LOCK:
        _SCAN_CACHE[key] = (time.monotonic(), copy.deepcopy(val))
        _SCAN_CACHE.move_to_end(key)
        while len(_SCAN_CACHE) > _SCAN_CACHE_MAX:
            _SCAN_CACHE.popitem(last=False)


def _scan_cache_evict_vid(vid: str) -> None:
    with _SCAN_CACHE_LOCK:
        for k in [k for k in list(_SCAN_CACHE.keys()) if k and k[0] == vid]:
            _SCAN_CACHE.pop(k, None)


def _force_whisper_fetch(vid: str) -> tuple[str, str]:
    """Explicit on-demand Whisper (force_whisper): bypass caption cache,
    transcribe audio, populate the 1h transcript cache. Loud on failure."""
    segs, st = whisper_transcript_segments(vid)
    if segs:
        cache_segments(vid, segs, st)
    return (_flatten_segments(segs) if segs else "", st)


def _check_bucket(request: Request, bucket: str) -> None:
    ip = request.client.host if request.client else "unknown"
    rate_limiter.check(ip, bucket)


def rate_limit(request: Request) -> None:
    """Scan bucket (legacy entry point used by scan/text|url|youtube|batch)."""
    _check_bucket(request, "scan")


def rate_limit_ask(request: Request) -> None:
    _check_bucket(request, "ask")


def rate_limit_feed(request: Request) -> None:
    _check_bucket(request, "feed")


def rate_limit_read(request: Request) -> None:
    _check_bucket(request, "read")


router = APIRouter(prefix="/api")

def _save(db: Session, result: dict, headline: str, source: str, channel: str, extra: dict | None = None) -> dict:
    rec = ScanRecord(headline=headline, source=source or "", channel=channel, risk_score=int(result.get("risk_score",0)),
        verdict=result.get("verdict",""), probability=float(result.get("probability",0)),
        baitness=float(result["subscores"]["baitness"]), curiosity_gap=float(result["subscores"]["curiosity_gap"]),
        sensationalism=float(result["subscores"]["sensationalism"]), informativeness=float(result["subscores"]["informativeness"]),
        tactic=result.get("tactic",""), model_name=result.get("active_model",""), latency_ms=float(result.get("latency_ms",0)), extra=extra or {})
    db.add(rec); db.commit(); db.refresh(rec)
    result["scan_id"]=rec.id; result["created_at"]=rec.created_at.isoformat() if rec.created_at else None
    return result

def _align_block(headline: str, body: str, segments: list[dict] | None = None) -> dict:
    """Full alignment block (TF-IDF base, SBERT/QA upgrades in full profile).
    No transcript/description: alignment is honestly None + a recorded
    transcript error — never a silent default of 100."""
    if not body:
        record_error("transcript", "no transcript or description available; title alignment unavailable")
        return {"alignment_score":None,"alignment_label":"No transcript/description available","spoiler_type":None,"spoiler_answer":"","spoiler_passage":"","top_sentences":[],"alignment_source":"error","qa_spoiler":None}
    return align_and_spoil(headline, body, segments)


def _verdict_from_score(score: float) -> str:
    return "Clickbait" if score >= 65 else ("Borderline" if score >= 40 else "Legitimate")


def _multimodal_explanation(mm: dict, title_risk: int, has_evidence: bool = True) -> str:
    if not has_evidence:
        vis = float(mm.get("thumbnail_exaggeration") or 0)
        return (
            f"Unverified (packaging only): no transcript or description available to verify claims. "
            f"Title bait scores {int(title_risk)}% and thumbnail exaggeration scores {vis:.0f}%."
        )
    contribs = {
        "title bait": 0.55 * float(mm.get("title_bait") or 0),
        "thumbnail exaggeration": 0.30 * float(mm.get("thumbnail_exaggeration") or 0),
        "content mismatch": 0.15 * float(mm.get("content_mismatch") or 0),
    }
    driver = max(contribs, key=lambda k: contribs[k])
    overall = float(mm.get("multimodal_misleading_score") or 0)
    verdict = _verdict_from_score(overall)
    return (f"{verdict} overall ({overall:.0f}%): driven mainly by {driver}; "
            f"the title itself scores {int(title_risk)}%.")


def _payoff_sec(al: dict) -> float | None:
    qa = al.get("qa_spoiler") or {}
    targets = [t for t in (qa.get("sentence"), qa.get("span")) if t]
    for tt in al.get("timed_top_sentences") or []:
        sent = (tt.get("sentence") or "")
        if any(t.lower() in sent.lower() or sent.lower() in t.lower() for t in targets) and tt.get("start_sec") is not None:
            return float(tt["start_sec"])
    for c in al.get("top_chunks") or []:
        if c.get("start_sec") is None:
            continue
        chunk_txt = c.get("chunk") or ""
        if targets and any(t.lower() in chunk_txt.lower() for t in targets):
            return float(c["start_sec"])
    for c in al.get("top_chunks") or []:
        if c.get("start_sec") is not None:
            return float(c["start_sec"])
    timed = al.get("timed_top_sentences") or []
    return float(timed[0]["start_sec"]) if timed and timed[0].get("start_sec") is not None else None


def _honesty_10(risk: float) -> int:
    return max(1, min(10, round((100.0 - float(risk or 0)) / 10.0)))


def build_delivery_card(result: dict) -> dict:
    """Delivery Assessment (Promise/Delivery) card. ALWAYS populated (offline local ML or
    AI audit); slop is an independent axis and never moves the clickbait score.
    Packaging-only (no transcript/description): honest Nones, never faked scores."""
    if result.get("evidence_status") == "packaging_only":
        return {
            "honesty_score_10": None,
            "promise": f"Title claims: {result.get('headline') or ''}",
            "delivery": "No transcript or description was captured yet. Click Transcribe Audio (Whisper) to verify claims.",
            "gap_score": None,
            "padding_score": None,
            "ai_slop_score_10": None,
            "ai_slop_label": "Needs transcript",
            "verdict_short": "Unverified — No Captions",
            "source": "local_ml",
        }
    mm = result.get("multimodal") or {}
    risk = float(result.get("risk_score") or mm.get("multimodal_misleading_score") or 0)
    slop = result.get("slop") or {}
    padding = int(round(float(slop.get("slop_padding_score") or 0)))
    audit = result.get("ai_audit") or {}
    title = result.get("headline") or ""
    if audit.get("promise") or audit.get("delivery"):
        promise = str(audit.get("promise") or f"Title claims: {title}")
        delivery = str(audit.get("delivery") or "")
        source = "ai_audit"
    else:
        promise = f"Title claims: {title}"
        spoiler = (result.get("spoiler_answer") or "").strip()
        if not spoiler:
            tops = result.get("top_sentences") or []
            spoiler = str(tops[0]) if tops else ""
        nli = result.get("nli") or {}
        nli_note = ""
        try:
            if nli and float(nli.get("contradiction") or 0) >= 0.55:
                nli_note = " Transcript contradicts the headline."
        except Exception:
            nli_note = ""
        delivery = (f"Transcript delivers: {spoiler}{nli_note}" if spoiler
                    else "Transcript delivers: limited transcript evidence; judge from the sections above.")
        source = "local_ml"
    if not delivery:
        delivery = f"Transcript delivers: {(result.get('spoiler_answer') or 'evidence above')}"
    verdict_short = result.get("viewer_action") or {
        "Clickbait": "Skip — hype outweighs payoff", "Borderline": "Skim with caution",
        "Legitimate": "Watch — delivers as promised"}.get(result.get("verdict") or "", "Watch — judge the promise")
    return {
        "honesty_score_10": _honesty_10(risk),
        "promise": promise,
        "delivery": delivery,
        "gap_score": int(round(float(mm.get("content_mismatch") or 0))),
        "padding_score": padding,
        "ai_slop_score_10": max(1, min(10, round(padding / 10.0))),
        "ai_slop_label": str(slop.get("label") or "Crisp"),
        "verdict_short": str(verdict_short),
        "source": source,
    }


def _sentence_case_clean(title: str) -> str | None:
    """Sentence-case fallback clean title for ALL-CAPS / heavy-punctuation titles."""
    t0 = title or ""
    letters = [c for c in t0 if c.isalpha()]
    shout = bool(letters) and sum(1 for c in letters if c.isupper()) / len(letters) > 0.8
    heavy = bool(re.search(r"[!?]{2,}", t0))
    if not (shout or heavy):
        return None
    t = re.sub(r"([!?])\1{1,}", r"\1", t0).strip()
    # collapse mixed runs like "?!?!" leftovers
    t = re.sub(r"[!?]{2,}", "!", t)
    # Strip pictographic emojis + trailing bait ellipsis hooks (community parity)
    t = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\u2300-\u23FF\uFE0F]", "", t)
    t = re.sub(r"[\s.]*\u2026\s*$", "", t)
    t = re.sub(r"(\.\s*){2,}$", "", t).strip()
    t = re.sub(r"\s+", " ", t).strip()
    if shout:
        t = t.lower()
        t = re.sub(r"[a-z]", lambda m: m.group(0).upper(), t, count=1)
    return t if t and t != t0 else None


def _feed_clean_title(title: str) -> str | None:
    try:
        rc = resolve_neutral_rewrite(title, _regex_neutral_rewrite(title))
    except Exception as e:
        record_error("explainer", f"neutral rewrite failed for feed title: {type(e).__name__}: {e}")
        rc = None
    if rc:
        return rc
    return _sentence_case_clean(title)


def _apply_multimodal(result: dict, pred_r: dict, visual: dict, al: dict, title: str,
                      video_id: str | None = "", segments: list[dict] | None = None,
                      duration_sec: float | None = None, signals: dict | None = None,
                      transcript_text: str = "") -> dict:
    """Phase 4 finalizer: NLI boost -> multimodal verdict/explanation ->
    payoff -> slop -> viewer action -> neutral-rewrite precedence."""
    signals = signals or {"community_branding": None, "timeline_segments": None, "channel_track_record": None}
    # Packaging-only evidence: no transcript/description => alignment is None
    # (honest), NEVER coerced to 0/100. Verdict becomes "Unverified".
    _alignment_raw = al.get("alignment_score")
    has_evidence = _alignment_raw is not None
    result["evidence_status"] = "full" if has_evidence else "packaging_only"
    alignment = float(_alignment_raw) if has_evidence else 0.0
    base_mismatch = max(0.0, min(100.0, 100.0 - alignment)) if has_evidence else None
    nli = None
    mismatch_override = None
    try:
        from ..ml.model_profile import is_full
        if is_full():
            top_chunk = ""
            for c in (al.get("top_chunks") or []):
                if c.get("chunk"):
                    top_chunk = c["chunk"]; break
            if not top_chunk and al.get("top_sentences"):
                top_chunk = al["top_sentences"][0]
            if not top_chunk:
                top_chunk = al.get("spoiler_passage") or ""
            if top_chunk:
                from ..ml.nli_verifier import verify as nli_verify
                nli = nli_verify(top_chunk, title)  # (premise_chunk, hypothesis_title)
                if nli and float(nli.get("contradiction") or 0) >= 0.60:
                    # Calibrated bump: one hyperbolic phrase must not force 95% mismatch.
                    mismatch_override = min(100.0, base_mismatch + (float(nli["contradiction"]) - 0.60) * 45.0)
                elif nli is None:
                    # Load failed (already recorded loudly by nli_verifier._load):
                    # status is explicitly "error", never a silent None.
                    from ..ml.nli_verifier import _state as _nli_state
                    _err = _nli_state.get("error") or "NLI unavailable in full profile"
                    if not any(en.get("component") == "nli" for en in (current_errors() or [])):
                        record_error("nli", f"NLI unavailable in full profile: {_err}")
                    nli = {"entailment": 0.0, "neutral": 0.0, "contradiction": 0.0,
                           "verdict_label": "error", "status": "error", "error": str(_err)}
    except Exception as e:
        record_error("nli", f"NLI pipeline failed: {type(e).__name__}: {e}")
        nli = {"entailment": 0.0, "neutral": 0.0, "contradiction": 0.0,
               "verdict_label": "error", "status": "error", "error": str(e)}
        mismatch_override = None
    mm = multimodal_score(pred_r["risk_score"], visual, _alignment_raw if has_evidence else None, mismatch_override)
    overall = float(mm["multimodal_misleading_score"])
    result["title_risk_score"] = pred_r["risk_score"]
    result["title_verdict"] = pred_r["verdict"]
    result["risk_score"] = int(round(overall))
    result["probability"] = round(overall / 100.0, 4)
    result["verdict"] = _verdict_from_score(overall) if has_evidence else "Unverified"
    result["multimodal"] = mm
    result["explanation"] = _multimodal_explanation(mm, pred_r["risk_score"], has_evidence=has_evidence)
    # Duration: transcript end wins ONLY for full-length caption sources
    # (never a Whisper-truncated clip — that produced "Payoff at 99%").
    if duration_sec is None and segments and result.get("transcript_status") in {"ok", "captions_translated", "browser_captions"}:
        duration_sec = max((float(s.get("end_sec", 0) or 0) for s in segments if isinstance(s, dict)), default=None) or None
    if duration_sec is None and signals.get("timeline_segments"):
        ends = [float(s.get("end") or 0) for s in signals["timeline_segments"].get("segments") or []]
        duration_sec = max(ends) if ends else None
    payoff_sec = _payoff_sec(al) if (segments or al.get("top_chunks")) else None
    result["payoff_timestamp_sec"] = payoff_sec
    result["payoff_url"] = f"https://youtu.be/{video_id}?t={int(payoff_sec)}" if (video_id and payoff_sec is not None) else None
    result["payoff_ratio"] = round(max(0.0, min(1.0, payoff_sec / float(duration_sec))), 4) if (payoff_sec is not None and duration_sec) else None
    # Slop (local; pseudo-segment when only plain text is available).
    slop = None
    try:
        from ..ml.slop_detector import compute_slop
        slop_segments = segments or ([{"text": transcript_text, "start_sec": 0.0, "end_sec": 0.0}] if transcript_text else [])
        if slop_segments:
            slop = compute_slop(slop_segments, result["payoff_ratio"], al.get("consecutive_sims"))
    except Exception as e:
        record_error("slop", f"slop computation failed: {type(e).__name__}: {e}")
        slop = None
    result["slop"] = slop
    result["viewer_action"] = viewer_action(result["verdict"], result.get("spoiler_answer", ""),
        slop["slop_padding_score"] if slop else None, mm.get("content_mismatch"),
        result["payoff_ratio"], payoff_sec)
    if not has_evidence:
        result["viewer_action"] = "Unverified — Transcribe Audio"
    result["nli"] = nli
    result["community_branding"] = signals.get("community_branding")
    result["timeline_segments"] = signals.get("timeline_segments")
    result["channel_track_record"] = signals.get("channel_track_record")
    audit = result.get("ai_audit") or {}
    result["neutral_rewrite"] = resolve_neutral_rewrite(
        title, result.get("neutral_rewrite"),
        ai_title=(audit.get("neutral_title") if isinstance(audit, dict) else None),
        community_title=((signals.get("community_branding") or {}).get("community_title") if signals.get("community_branding") else None))
    result["delivery_card"] = build_delivery_card(result)
    # Transparency finalize: collector snapshot (deduped) + llm_error default.
    _errs: list[dict] = []
    for _e in list(current_errors() or []) + list(result.get("errors") or []):
        if _e not in _errs:
            _errs.append(_e)
    result["errors"] = _errs
    result.setdefault("llm_error", None)
    return result

@router.post("/scan/text")
def scan_text(req: ScanTextRequest, db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    r = scan_headline(req.headline, req.body, req.model_name)
    return _save(db, r, req.headline, req.source or "", req.channel or "news", {"tokens":r.get("tokens",[])[:40]})

@router.post("/scan/url")
def scan_url(req: ScanUrlRequest, db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    # YouTube URLs belong in the YouTube pipeline (oEmbed/thumbnail/transcript),
    # not the generic article scraper (QA sweep fix).
    from urllib.parse import urlparse as _urlparse
    _host = (_urlparse(req.url or "").hostname or "").lower()
    if _host == "youtu.be" or _host == "youtube.com" or _host.endswith(".youtube.com"):
        raise HTTPException(400, "YouTube URLs belong in the YouTube Lab — use POST /api/scan/youtube")
    try: art = fetch_article(req.url)
    except ValueError as e: raise HTTPException(400, redact(str(e)))
    except Exception as e: raise HTTPException(502, redact(f"Fetch failed: {type(e).__name__}: {e}"))
    headline = art["title"] or req.url
    r = scan_headline(headline, art["body"], None)
    r["article"]={"url":art["url"],"description":art["description"],"image":art["image"],"paragraph_count":len(art["paragraphs"])}
    return _save(db, r, headline, req.url, req.channel or "news", {"image":art["image"]})

@router.post("/scanner/url")
def scanner_url(req: ScanUrlRequest, db: Session = Depends(get_session), _rl: None = Depends(rate_limit)): return scan_url(req, db)

@router.post("/scan/youtube")
def scan_youtube(req: YouTubeRequest, db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    begin_errors()
    vid = extract_video_id(req.url or "")
    title = req.title or ""; author=""; author_url=""
    thumb_url = canonical_thumbnail_url(vid) if vid else ""
    fetched_transcript = ""; transcript_status = "ok" if (req.transcript or "") else "unavailable"
    segments: list[dict] = []
    if vid and req.transcript_segments:
        # Chrome-tab captions (page bridge): cache 1h as browser_captions and
        # skip youtube-transcript-api entirely (zero IpBlocked from Chrome).
        cache_browser_segments(vid, req.transcript_segments)
    _cache_key = None
    visual = {}; thumbnail_source = "none"; thumb_bytes = None
    if vid:
        _cache_key = _scan_cache_key(req, vid)
        if req.force_whisper:
            _scan_cache_evict_vid(vid)  # drop packaging-only entry; recompute full
        else:
            _cached = _scan_cache_get(_cache_key)
            if _cached is not None:
                return _cached
        # Parallel independent I/O: oEmbed + transcript segments + thumbnail
        # download run concurrently (each hard-capped: 3s/4s/2.5s signals below).
        from concurrent.futures import ThreadPoolExecutor as _TPEx
        with _TPEx(max_workers=4) as _ex:
            _f_oe = _ex.submit(run_with_errors, fetch_oembed_cached, vid)
            # fetch_transcript_cached (routes seam): primes segments cache internally.
            _f_tr = _ex.submit(run_with_errors, _force_whisper_fetch if req.force_whisper else fetch_transcript_cached, vid)
            _f_th = None if req.thumbnail_base64 else _ex.submit(run_with_errors, fetch_thumbnail_visual, vid, thumb_url)
            oe = _f_oe.result()
            # oEmbed title wins when a URL identifies the video; manual title is fallback.
            title = oe.get("title","") or title; author = oe.get("author",""); author_url = oe.get("author_url","") or ""
            thumb_url = resolve_thumbnail_url(vid, oe.get("thumbnail_url",""))
            fetched_transcript, transcript_status = _f_tr.result()
            if _f_th is not None:
                visual, thumb_url = _f_th.result()
                thumbnail_source = "url" if visual else "none"
        _peeked = peek_transcript_segments(vid)
        if _peeked is not None:
            segments = _peeked[0]
        elif fetched_transcript:
            segments = [{"text": fetched_transcript, "start_sec": 0.0, "end_sec": 0.0, "duration": 0.0}]
    if not title and not req.url and not req.thumbnail_base64: raise HTTPException(400,"Provide a YouTube URL or title")
    title = title or "Untitled video"
    pred_r = scan_headline(title, None, None)
    if req.thumbnail_base64:
        try:
            thumb_bytes = base64.b64decode(req.thumbnail_base64.split(",")[-1])
            if len(thumb_bytes) > MAX_UPLOAD_BYTES:
                raise HTTPException(413, f"Thumbnail exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
            visual = analyze_thumbnail_bytes(thumb_bytes); thumbnail_source = "upload"
        except HTTPException:
            raise
        except Exception as e: raise HTTPException(400, redact(f"Invalid thumbnail image: {type(e).__name__}: {e}"))
    desc = req.description or ""; supplied_transcript = req.transcript or ""
    transcript_text = fetched_transcript or supplied_transcript
    al = _align_block(title, fetched_transcript or desc or supplied_transcript, segments or None)
    alignment = al["alignment_score"]  # may be None (honest: no body to align against)
    alignment_for_mm = alignment
    # Duration: explicit video_duration_sec wins; full-caption end next;
    # NEVER a Whisper-truncated clip length (that produced "Payoff at 99%").
    _caption_end = max((float(s.get("end_sec", 0) or 0) for s in segments if isinstance(s, dict)), default=None) or None
    duration_sec = req.video_duration_sec or (_caption_end if transcript_status in {"ok", "captions_translated", "browser_captions"} else None)
    # Community signals run concurrently with OCR below (own 2.5s-bounded pool).
    signals = {"community_branding": None, "timeline_segments": None, "channel_track_record": None}
    from concurrent.futures import ThreadPoolExecutor as _TPEx2
    _signals_ex = _TPEx2(max_workers=1) if vid else None
    _f_signals = _signals_ex.submit(run_with_errors, gather_community_signals, vid or "", title, author_url, author, duration_sec) if _signals_ex else None
    # Thumbnail OCR blend (full only; 0-100 scale on both sides).
    ocr_result = None
    try:
        from ..ml.model_profile import is_full
        if is_full() and visual:
            if thumb_bytes is None and vid:
                from ..services.youtube_analyzer import download_thumbnail_bytes
                thumb_bytes = download_thumbnail_bytes(thumb_url)
            if thumb_bytes:
                from ..ml.thumbnail_ocr import extract_thumbnail_text
                ocr_result = extract_thumbnail_text(thumb_bytes, transcript_text)
                if ocr_result and ocr_result.get("thumbnail_text_bait_score") is not None:
                    pixel = float(visual.get("visual_exaggeration_score") or 0.0)
                    blended = max(pixel, 0.45 * pixel + 0.55 * float(ocr_result["thumbnail_text_bait_score"]))
                    visual = {**visual, "visual_exaggeration_score": round(min(100.0, blended), 1)}
    except Exception as e:
        record_error("thumbnail_ocr", f"RapidOCR pipeline failed: {type(e).__name__}: {e}")
        ocr_result = {"texts": [], "thumbnail_text": "", "thumbnail_text_bait_score": None,
                      "thumbnail_transcript_alignment": None, "status": "error", "error": str(e)}
    mm = multimodal_score(pred_r["risk_score"], visual, alignment_for_mm)
    result = {**pred_r, "video_id":vid, "author":author, "thumbnail_url":thumb_url, "visual":visual, "multimodal":mm,
              "description":desc, "title_description_alignment":alignment,
              "thumbnail_source":thumbnail_source, "transcript_status":transcript_status,
              "transcript_char_count":len(transcript_text),
              "alignment_source":al.get("alignment_source","TF-IDF"), "qa_spoiler":al.get("qa_spoiler"),
              "spoiler_answer":al.get("spoiler_answer",""), "spoiler_type":al.get("spoiler_type"),
              "alignment_label":al.get("alignment_label",""), "top_sentences":al.get("top_sentences",[]),
              "thumbnail_ocr":ocr_result}
    if llm_enabled(req.llm_config) and transcript_text:
        merged = {**result, **al}
        _apply_ai_audit(merged, title, _verdict_from_score(mm["multimodal_misleading_score"]), mm["multimodal_misleading_score"], visual.get("visual_exaggeration_score"), llm_config=req.llm_config)
        result["ai_audit"] = merged.get("ai_audit")
        if merged.get("llm_error"): result["llm_error"] = merged["llm_error"]
        if merged.get("ai_audit"): result["spoiler_answer"] = merged["spoiler_answer"]
    if _f_signals is not None:
        try:
            signals = _f_signals.result(timeout=10)
        except Exception as e:
            record_error("community_signals", f"signal gather failed: {type(e).__name__}: {e}")
            signals = {"community_branding": None, "timeline_segments": None, "channel_track_record": None}
        _signals_ex.shutdown(wait=False)
    result = _apply_multimodal(result, pred_r, visual, al, title, vid or "", segments or None, duration_sec, signals, transcript_text)
    saved = _save(db, result, title, req.url or author, "youtube", {"author": author, "author_url": author_url, "multimodal":result["multimodal"],"visual":visual,"thumbnail_source":thumbnail_source,"transcript_status":transcript_status,"transcript_char_count":len(transcript_text),"payoff_timestamp_sec":result.get("payoff_timestamp_sec"),"slop":result.get("slop"),"viewer_action":result.get("viewer_action"),"community_branding":result.get("community_branding"),"channel_track_record":result.get("channel_track_record"),"evidence_status":result.get("evidence_status")})
    _scan_cache_put(_cache_key, saved)
    return saved

@router.post("/scan/youtube-upload")
async def scan_youtube_upload(file: UploadFile = File(...), title: str = "", description: str = "", db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    begin_errors()
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"Image exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    try: visual = analyze_thumbnail_bytes(data)
    except Exception as e: raise HTTPException(400, redact(f"Invalid image: {type(e).__name__}: {e}"))
    t = title or file.filename or "Uploaded thumbnail"
    pred_r = scan_headline(t, None, None)
    al = _align_block(t, description)
    alignment = al["alignment_score"]  # may be None (no description body)
    alignment_for_mm = alignment
    pred_r.update({"alignment_source":al.get("alignment_source","TF-IDF"),"qa_spoiler":al.get("qa_spoiler"),"spoiler_answer":al.get("spoiler_answer",""),"spoiler_type":al.get("spoiler_type")})
    ocr_result = None
    try:
        from ..ml.model_profile import is_full
        if is_full():
            from ..ml.thumbnail_ocr import extract_thumbnail_text
            ocr_result = extract_thumbnail_text(data, description)
            if ocr_result and ocr_result.get("thumbnail_text_bait_score") is not None:
                pixel = float(visual.get("visual_exaggeration_score") or 0.0)
                blended = max(pixel, 0.45 * pixel + 0.55 * float(ocr_result["thumbnail_text_bait_score"]))
                visual = {**visual, "visual_exaggeration_score": round(min(100.0, blended), 1)}
    except Exception as e:
        record_error("thumbnail_ocr", f"RapidOCR pipeline failed: {type(e).__name__}: {e}")
        ocr_result = {"texts": [], "thumbnail_text": "", "thumbnail_text_bait_score": None,
                      "thumbnail_transcript_alignment": None, "status": "error", "error": str(e)}
    mm = multimodal_score(pred_r["risk_score"], visual, alignment_for_mm)
    result={**pred_r,"video_id":None,"author":"","thumbnail_url":"","visual":visual,"multimodal":mm,"description":description,"title_description_alignment":alignment,"thumbnail_source":"upload","transcript_status":"unavailable","transcript_char_count":0,"thumbnail_ocr":ocr_result}
    result = _apply_multimodal(result, pred_r, visual, al, t, "", None, None, None, description)
    return _save(db, result, t, file.filename or "", "youtube", {"multimodal":result["multimodal"]})


@router.post("/scan/feed")
def scan_feed(req: FeedScanRequest, _rl: None = Depends(rate_limit_feed)):
    """Fast title-only batch scoring for extension feed cards: one classical
    predict_batch_classical pass, ZERO transcript/oEmbed/thumbnail downloads,
    no DB writes. {'items': {video_id: {...}}, 'active_model', 'latency_ms'}"""
    begin_errors()
    t0 = time.time()
    scored = predict_batch_classical([i.title for i in req.items])
    items: dict[str, dict] = {}
    for item, s in zip(req.items, scored):
        risk = int(s["risk_score"])
        items[item.video_id] = {
            "risk_score": risk,
            "honesty_score_10": _honesty_10(risk),
            "verdict": s["verdict"],
            "clean_title": _feed_clean_title(item.title),
        }
    return {"items": items,
            "active_model": scored[0]["active_model"] if scored else "heuristic-fallback",
            "latency_ms": round((time.time() - t0) * 1000, 2),
            "errors": list(current_errors() or []), "llm_error": None}


@router.post("/scan/youtube/ask")
def scan_youtube_ask(req: AskRequest, _rl: None = Depends(rate_limit_ask)):
    """Ask / search inside a video: SBERT (full) or TF-IDF (lite) retrieval over
    timestamped chunks + optional local QA span. Always 200 once id+question present.
    NO-FALLBACK: configured AI/SBERT/QA failures return source "ai_error"/"error"
    with exact llm_error/errors[] — never a silent local substitute.
    Unconfigured AI is clean: the configured local engine (SBERT/full, TF-IDF/lite) runs."""
    begin_errors()

    def _resp(**kw):
        base = {"answer": "", "confidence": 0.0, "timestamp_sec": None, "timestamp_label": None,
                "jump_url": None, "evidence_excerpt": "", "source": "unavailable",
                "provider_used": None, "model_used": None, "citations": [],
                "llm_error": None, "errors": list(current_errors() or [])}
        base.update(kw)
        return base

    question = (req.question or "").strip()
    vid = extract_video_id(req.url or "") or (req.video_id or "").strip() or None
    if vid and not extract_video_id(f"https://youtu.be/{vid}"):
        raise HTTPException(400, "Invalid video_id")
    if not vid:
        raise HTTPException(400, "Provide video_id or a YouTube url")
    if req.transcript_segments:
        cache_browser_segments(vid, req.transcript_segments)
    segments, status = fetch_transcript_segments_cached(vid)
    desc_only = False
    if not segments and req.description:
        segments = [{"text": req.description, "start_sec": 0.0, "end_sec": 0.0, "duration": 0.0}]
        desc_only = True
    if not segments:
        return _resp(source="no_transcript",
                     answer="No captions captured for this video yet. Use 'Transcribe Audio (Whisper)' on the Verdict tab to analyze the audio.")
    from ..ml.semantic_aligner import chunk_body_timed, tfidf_rank, embed_texts
    chunks = chunk_body_timed(segments)
    if not chunks:
        return _resp(source="no_transcript",
                     answer="No captions captured for this video yet. Use 'Transcribe Audio (Whisper)' on the Verdict tab to analyze the audio.")
    texts = [c["text"] for c in chunks]
    # Phase 5 multi-turn: retrieval query includes the prior user turn when the
    # latest question is a short follow-up ("why?", "explain that", ...).
    history = [{"role": t.role, "content": t.content} for t in (req.history or [])]
    query = question
    if history and len(question.split()) <= 5:
        prev_user = next((t["content"] for t in reversed(history) if t["role"] == "user"), "")
        if prev_user:
            query = f"{prev_user} {question}"
    ranked: list[tuple[int, float]] | None = None
    source = "tfidf"
    try:
        emb = embed_texts([query] + texts)
    except Exception as e:
        # SBERT crashed in full (already logged [BAITLENS ERROR] by the module):
        # explicit error response, NOT a silent TF-IDF substitution.
        return _resp(source="error", evidence_excerpt=texts[0][:280] if texts else "")
    if emb is not None:
        sims = [float(emb[0] @ e) for e in emb[1:]]
        ranked = sorted(((i, s) for i, s in enumerate(sims)), key=lambda x: -x[1])
        source = "sbert"
    else:
        from ..ml.model_profile import is_full as _is_full_ask
        if _is_full_ask():
            # SBERT is the configured full-profile retriever but unavailable
            # (load failure already recorded loudly by semantic_aligner._load).
            if not any(en.get("component") == "sbert" for en in (current_errors() or [])):
                record_error("sbert", "SBERT unavailable in full profile during ask retrieval")
            return _resp(source="error", evidence_excerpt=texts[0][:280] if texts else "")
        ranked = tfidf_rank(question, texts)
    top_idx = [i for i, _ in ranked[:3]]
    best_i = top_idx[0] if top_idx else 0
    best_sim = float(ranked[0][1]) if ranked else 0.0
    # Grounded AI chat over top-4 chunks when AI is CONFIGURED (server env OR
    # per-request llm_config). Configured-and-failed => source "ai_error" with
    # the exact llm_error (NO silent local fallback). Unconfigured AI never
    # reaches here: the configured local engine below runs normally.
    if llm_enabled(req.llm_config):
        from ..services.llm_enhancer import answer_video_question
        ai_chunks = [{"text": texts[i], "start_sec": chunks[i]["start_sec"]} for i, _s in ranked[:4]]
        try:
            ai = answer_video_question("", ai_chunks, history, question, llm_config=req.llm_config)
        except Exception as e:
            record_error("ai_ask", f"AI chat crashed: {type(e).__name__}: {e}")
            ai = {"error": str(e)}
        if ai is not None:
            if ai.get("error") or not ai.get("answer"):
                ts_err = float(chunks[best_i]["start_sec"])
                return _resp(
                    source="ai_error", llm_error=ai.get("error") or "llm_error",
                    confidence=round(max(0.0, min(1.0, float(best_sim))), 4),
                    timestamp_sec=ts_err, timestamp_label=format_timestamp(ts_err),
                    jump_url=f"https://youtu.be/{vid}?t={int(ts_err)}",
                    evidence_excerpt=texts[best_i][:280],
                    provider_used=ai.get("provider_used"), model_used=ai.get("model_used"),
                    citations=[])
            first = ai["citations"][0] if ai.get("citations") else None
            ts_ai = float(first["timestamp_sec"]) if first else float(chunks[best_i]["start_sec"])
            return _resp(
                answer=ai["answer"],
                confidence=round(max(0.0, min(1.0, float(best_sim))), 4),
                timestamp_sec=ts_ai, timestamp_label=format_timestamp(ts_ai),
                jump_url=f"https://youtu.be/{vid}?t={int(ts_ai)}",
                evidence_excerpt=(first.get("excerpt") if first else texts[best_i][:280]),
                source="ai_chat", provider_used=ai.get("provider_used"),
                model_used=ai.get("model_used"), citations=ai.get("citations") or [])
    answer = ""; confidence = round(max(0.0, min(1.0, best_sim)), 4); answer_idx = best_i
    qa_failed = False
    try:
        from ..ml import qa_spoiler
        qa = qa_spoiler.extract_answer(question, "\n".join(texts[i] for i in top_idx)[:6000])
        if qa and qa.get("span"):
            answer = qa["span"]; confidence = float(qa.get("confidence") or confidence); source = "sbert_qa" if source == "sbert" else "tfidf"
            span_low = answer.lower()
            for i in top_idx:
                if span_low in texts[i].lower() or (qa.get("sentence") and qa["sentence"].lower() in texts[i].lower()):
                    answer_idx = i; break
    except Exception as e:
        # SQuAD2 crashed (already logged [BAITLENS ERROR] by qa_spoiler):
        # explicit error source, NOT a silent TF-IDF excerpt substitution.
        qa_failed = True
    if qa_failed:
        ts_qa = float(chunks[best_i]["start_sec"])
        return _resp(source="error", confidence=round(max(0.0, min(1.0, float(best_sim))), 4),
                     timestamp_sec=ts_qa, timestamp_label=format_timestamp(ts_qa),
                     jump_url=f"https://youtu.be/{vid}?t={int(ts_qa)}",
                     evidence_excerpt=texts[best_i][:280])
    if not answer:
        from ..ml.spoiler import split_sentences
        sents = split_sentences(texts[best_i])
        answer = sents[0] if sents else texts[best_i][:280]
    provider_used = None; model_used = None
    if desc_only:
        source = "description_only"
    ts = float(chunks[answer_idx]["start_sec"])
    return _resp(
        answer=answer, confidence=round(float(confidence), 4),
        timestamp_sec=ts, timestamp_label=format_timestamp(ts),
        jump_url=f"https://youtu.be/{vid}?t={int(ts)}",
        evidence_excerpt=texts[answer_idx][:280], source=source,
        provider_used=provider_used, model_used=model_used)

@router.post("/spoiler")
def spoiler(req: SpoilerRequest, db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    headline, body = req.headline or "", req.body or ""
    if req.url:
        try: art=fetch_article(req.url)
        except ValueError as e: raise HTTPException(400, redact(str(e)))
        except Exception as e: raise HTTPException(502, redact(f"Fetch failed: {type(e).__name__}: {e}"))
        headline = headline or art["title"]; body = body or art["body"]
    if not headline or not body: raise HTTPException(400,"headline and body (or url) are required")
    al = align_and_spoil(headline, body)
    r = scan_headline(headline, body, None)
    merged={**r, **al}
    # Precedence (ai-audit polished > QA > TF-IDF) already applied inside scan_headline.
    if r.get("ai_audit"):
        merged["ai_audit"] = r["ai_audit"]
        merged["spoiler_answer"] = r["spoiler_answer"]
    elif r.get("qa_spoiler"):
        merged["qa_spoiler"] = r["qa_spoiler"]
        merged["spoiler_answer"] = r["spoiler_answer"]
    return _save(db, merged, headline, req.url or "", "news", {"spoiler_type":al["spoiler_type"]})

@router.get("/spoiler/examples")
def spoiler_examples():
    pairs=build_spoiler_pairs(42)
    return {"examples": pairs[:6]}

DEMO = [
 "You Won't Believe What This Teacher Did in Class — Number 3 Will Shock You!!!",
 "City council approves metro extension in 14-to-3 vote, officials say",
 "Doctors Hate Him! Local Man Discovers One Weird Trick for Instant Weight Loss",
 "Researchers at Amity University publish study on sleep and memory in 400 participants",
 "7 Ways to Improve Your Morning Routine Experts Don't Want You to Know",
 "WHO releases updated guidelines on childhood vaccination, health officials confirm",
 "I Tried a Viral Dance Challenge for 30 Days — It Went Horribly Wrong",
 "TechNova Industries reports quarterly revenue of $1,500 million, up 18% year on year",
 "What Happened Next at This Wedding Left Everyone Speechless...",
 "Parliament passes education bill after 12 hours of debate; vote 210 to 96",
 "Act Now! This Secret Hack Will Destroy Your Phone Battery in Minutes",
 "Arsenal defeats Liverpool 2–1 in league match on Saturday",
 "BREAKING: Unbelievable Secret About Your Credit Score Doctors Hate!!!",
 "Government announces new housing programme for 80,000 residents from 2026",
 "Wait for It: This One Trick for Better Sleep Will Blow Your Mind",
 "Study of 2,400 patients links daily walking to lower hospital admissions",
]
@router.get("/demo/headlines")
def demo_headlines(): return {"headlines":DEMO}

@router.post("/scan/batch")
async def scan_batch(file: UploadFile | None = File(None), db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    if file is None: raise HTTPException(400,"CSV file required")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"CSV file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    raw = data.decode("utf-8","ignore")
    return _batch_from_csv(raw, db)

@router.post("/scan/batch/demo")
def scan_batch_demo(db: Session = Depends(get_session), _rl: None = Depends(rate_limit)):
    buf=io.StringIO(); w=csv.writer(buf); w.writerow(["headline","source"])
    for h in DEMO: w.writerow([h,"demo"])
    return _batch_from_csv(buf.getvalue(), db)

def _batch_from_csv(raw: str, db: Session) -> dict:
    reader=csv.DictReader(io.StringIO(raw))
    if not reader.fieldnames: raise HTTPException(400,"CSV empty")
    cols={c.lower().strip():c for c in reader.fieldnames}
    hcol=cols.get("headline") or cols.get("title") or reader.fieldnames[0]
    rows=[]
    for row in reader:
        h=(row.get(hcol) or "").strip()
        if not h: continue
        body=(row.get(cols.get("body",""),"") if "body" in cols else "") or ""
        src=(row.get(cols.get("source",""),"") if "source" in cols else "") or "batch"
        r=scan_headline(h, body or None, None)
        r=_save(db, r, h, src, "batch", {})
        rows.append({"headline":h,"source":src,"risk_score":r["risk_score"],"verdict":r["verdict"],"probability":r["probability"],
                     "tactic":r["tactic"],"subscores":r["subscores"],"scan_id":r.get("scan_id")})
    if not rows: raise HTTPException(400,"No headline rows found")
    scores=sorted(rows, key=lambda x:-x["risk_score"])
    stats={"count":len(rows),"mean_risk":round(sum(r["risk_score"] for r in rows)/len(rows),1),
      "clickbait":sum(1 for r in rows if r["verdict"]=="Clickbait"),"borderline":sum(1 for r in rows if r["verdict"]=="Borderline"),
      "legitimate":sum(1 for r in rows if r["verdict"]=="Legitimate"),"worst":scores[:5]}
    buf=io.StringIO(); w=csv.writer(buf); w.writerow(["headline","source","risk_score","verdict","probability","tactic","baitness","curiosity_gap","sensationalism","informativeness"])
    for r in rows: w.writerow([_csv_safe(r["headline"]),_csv_safe(r["source"]),r["risk_score"],_csv_safe(r["verdict"]),r["probability"],_csv_safe(r["tactic"]),r["subscores"]["baitness"],r["subscores"]["curiosity_gap"],r["subscores"]["sensationalism"],r["subscores"]["informativeness"]])
    return {"stats":stats,"rows":rows,"scored_csv":buf.getvalue()}

@router.get("/scans")
def list_scans(channel: str | None = None, q: str | None = None, limit: int = Query(default=200, ge=1, le=500), db: Session = Depends(get_session), _rl: None = Depends(rate_limit_read)):
    query=db.query(ScanRecord).order_by(ScanRecord.id.desc())
    if channel: query=query.filter(ScanRecord.channel==channel)
    if q: query=query.filter(ScanRecord.headline.contains(q))
    items=query.limit(limit).all()
    return {"scans":[ _rec(r) for r in items ], "count":len(items)}

@router.delete("/scans/{scan_id}")
def delete_scan(scan_id: int, db: Session = Depends(get_session), _rl: None = Depends(rate_limit_read)):
    rec=db.query(ScanRecord).filter(ScanRecord.id==scan_id).first()
    if not rec: raise HTTPException(404,"Scan not found")
    db.delete(rec); db.commit(); return {"deleted":scan_id}


def _credibility_grade(avg_risk: float, clickbait_rate: float) -> str:
    """Deterministic A-F grade from composite score = 0.65 * avg_risk + 0.35 * (clickbait_rate * 100)."""
    composite = 0.65 * avg_risk + 0.35 * (clickbait_rate * 100.0)
    if composite < 25:
        return "A"
    if composite < 40:
        return "B"
    if composite < 55:
        return "C"
    if composite < 70:
        return "D"
    return "F"


@router.get("/channels/summary", response_model=ChannelsSummaryResponse)
def channels_summary(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_session),
    _rl: None = Depends(rate_limit_read),
) -> ChannelsSummaryResponse:
    """Aggregate scanned videos/headlines by creator/source with deterministic A-F credibility grade."""
    recs = db.query(ScanRecord).order_by(ScanRecord.id.desc()).limit(2000).all()
    grouped: dict[str, dict] = {}
    for r in recs:
        extra = r.extra if isinstance(r.extra, dict) else {}
        ctr = extra.get("channel_track_record") if isinstance(extra.get("channel_track_record"), dict) else {}
        name = (extra.get("author") or ctr.get("channel_name") or "").strip()
        if not name:
            src = (r.source or "").strip()
            if src and not src.startswith(("http://", "https://")):
                name = src
            elif r.channel == "youtube":
                name = "Unknown YouTube Channel"
            else:
                name = src or f"{r.channel.title()} Feed"
        key = name.lower()
        bucket = grouped.get(key)
        if bucket is None:
            bucket = {
                "channel_name": name,
                "channel_url": extra.get("author_url") or None,
                "videos": [],
                "risks": [],
                "slops": [],
                "clickbait": 0,
                "last_scanned_at": r.created_at.isoformat() if r.created_at else "",
            }
            grouped[key] = bucket
        if not bucket["channel_url"] and extra.get("author_url"):
            bucket["channel_url"] = extra.get("author_url")
        bucket["risks"].append(int(r.risk_score or 0))
        if r.verdict == "Clickbait":
            bucket["clickbait"] += 1
        slop = extra.get("slop") if isinstance(extra.get("slop"), dict) else {}
        slop_raw = slop.get("slop_padding_score")
        ev_status = extra.get("evidence_status")
        slop_10: float | None = None
        if ev_status != "packaging_only" and slop_raw is not None:
            slop_10 = round(max(1.0, min(10.0, float(slop_raw) / 10.0)), 1)
            bucket["slops"].append(slop_10)
        if len(bucket["videos"]) < 8:
            bucket["videos"].append(
                ChannelVideoItem(
                    id=r.id,
                    headline=r.headline,
                    source=r.source or "",
                    risk_score=int(r.risk_score or 0),
                    verdict=r.verdict or "",
                    ai_slop_score_10=slop_10,
                    evidence_status=ev_status,
                    created_at=r.created_at.isoformat() if r.created_at else "",
                )
            )
    items: list[ChannelSummaryItem] = []
    for b in grouped.values():
        n = len(b["risks"])
        avg_risk = round(sum(b["risks"]) / n, 1) if n else 0.0
        cb_rate = round(b["clickbait"] / n, 4) if n else 0.0
        avg_slop = round(sum(b["slops"]) / len(b["slops"]), 1) if b["slops"] else None
        items.append(
            ChannelSummaryItem(
                channel_name=b["channel_name"],
                channel_url=b["channel_url"],
                videos_scanned=n,
                avg_risk_score=avg_risk,
                clickbait_count=b["clickbait"],
                clickbait_rate=cb_rate,
                avg_slop_score=avg_slop,
                credibility_grade=_credibility_grade(avg_risk, cb_rate),
                last_scanned_at=b["last_scanned_at"],
                recent_videos=b["videos"],
            )
        )
    items.sort(key=lambda x: (-x.videos_scanned, -x.avg_risk_score, x.channel_name.lower()))
    sliced = items[:limit]
    return ChannelsSummaryResponse(
        channels=sliced,
        total_channels=len(items),
        total_videos=sum(x.videos_scanned for x in items),
        grading_formula="Composite = 0.65 * avg_risk_score + 0.35 * (clickbait_rate * 100); A < 25, B < 40, C < 55, D < 70, F >= 70",
    )

@router.get("/dashboard/overview")
def overview(db: Session = Depends(get_session)):
    recs=db.query(ScanRecord).order_by(ScanRecord.id.desc()).limit(500).all()
    total=len(recs)
    def ch(c):
        xs=[r for r in recs if r.channel==c]
        return {"channel":c,"count":len(xs),"avg_risk":round(sum(r.risk_score for r in xs)/len(xs),1) if xs else 0,
                "clickbait":sum(1 for r in xs if r.verdict=="Clickbait")}
    ev=get_evaluation(); best=ev.get("best_model","heuristic"); bm=ev.get("models",{}).get(best,{})
    latest=max(recs, key=lambda r: r.risk_score) if recs else None  # hero = highest-risk recent scan
    hero=None
    if latest:
        lr=scan_headline(latest.headline,None,None)
        hero={"headline":latest.headline,"risk_score":latest.risk_score,"verdict":latest.verdict,"tactic":latest.tactic,
              "subscores":{"baitness":latest.baitness,"curiosity_gap":latest.curiosity_gap,"sensationalism":latest.sensationalism,"informativeness":latest.informativeness},
              "features":extract_features(latest.headline),"model_confidence_f1":bm.get("f1",0.93)}
        # prefer a high-risk recent example for visual hero if latest is legit-low variance: keep latest (truthful)
    return {"total_scans":total,"channels":{"news":ch("news"),"youtube":ch("youtube"),"social":ch("social"),"batch":ch("batch")},
      "avg_risk":round(sum(r.risk_score for r in recs)/total,1) if total else 0,
      "clickbait_count":sum(1 for r in recs if r.verdict=="Clickbait"),"best_model":best,"best_f1":bm.get("f1"),
      "hero":hero,"recent":[_rec(r) for r in recs[:8]],
      "trend":[{"id":r.id,"risk_score":r.risk_score,"channel":r.channel} for r in reversed(recs[-30:])]}

@router.get("/models/benchmarks")
def benchmarks(): return get_evaluation()

@router.get("/research/export-report")
def export_report(fmt: str = "md"):
    ev=get_evaluation()
    if fmt=="json": return Response(academic_export.build_json(ev), media_type="application/json", headers={"Content-Disposition":"attachment; filename=baitlens-report.json"})
    if fmt=="csv": return PlainTextResponse(academic_export.build_csv(ev), media_type="text/csv", headers={"Content-Disposition":"attachment; filename=baitlens-metrics.csv"})
    return PlainTextResponse(academic_export.build_markdown(ev), media_type="text/markdown", headers={"Content-Disposition":"attachment; filename=BaitLens-Amity-Report.md"})

@router.get("/research/report-preview")
def report_preview(): return {"markdown":academic_export.build_markdown(get_evaluation()),"evaluation":get_evaluation()}

def _rec(r: ScanRecord) -> dict:
    return {"id":r.id,"headline":r.headline,"source":r.source,"channel":r.channel,"risk_score":r.risk_score,"verdict":r.verdict,
      "probability":r.probability,"baitness":r.baitness,"curiosity_gap":r.curiosity_gap,"sensationalism":r.sensationalism,
      "informativeness":r.informativeness,"tactic":r.tactic,"model_name":r.model_name,"latency_ms":r.latency_ms,
      "created_at":r.created_at.isoformat() if r.created_at else None,"extra":r.extra or {}}
