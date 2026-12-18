"""Phase 5 stress suite: extension backend surface + AI provider overhaul.

All upstream LLM HTTP is mocked (no real keys, no network). Proves: zero key
leakage, Google AI Studio header auth + JSON mode,
OpenCode Go routing, LLM caching,
/scan/feed (<500ms, no transcript), multi-turn /ask (AI + local fallback),
offline delivery_card, bucketed rate limiter, /api/health metadata.

NO-FALLBACK TRANSPARENCY PASS: configured-provider failures make exactly ONE
attempt at the exact model, log [BAITLENS ERROR] loudly, and surface in
llm_error/errors[] — never a silent chain hop or local substitution.
"""
import json, logging, types
from collections import deque

import pytest
from pydantic import ValidationError

from app.api import routes
from app.services import llm_enhancer
from app.schemas import AskRequest, LLMConfig
from app.services import youtube_analyzer as ya

AUDIT_JSON = json.dumps({
    "promise": "Title promises a shocking council scandal.",
    "delivery": "The transcript covers a routine budget vote.",
    "reasoning": "The transcript discusses routine budgeting. No scandal is mentioned.",
    "contradictions": ["No scandal in transcript"],
    "polished_spoiler": "Council approves budget in routine vote.",
    "neutral_titles": ["Council approves budget", "Budget vote recap", "Metro budget approved"],
})
SECRET = "SUPER_SECRET_TEST_KEY_999"


@pytest.fixture(autouse=True)
def _clean_state():
    llm_enhancer._clear_llm_cache()
    routes._rate_hits.clear()
    routes._SCAN_CACHE.clear()
    yield
    llm_enhancer._clear_llm_cache()
    routes._rate_hits.clear()
    routes._SCAN_CACHE.clear()


@pytest.fixture(autouse=True)
def _no_sleep(monkeypatch):
    monkeypatch.setattr(llm_enhancer.time, "sleep", lambda *_a, **_k: None)


def _clear_env(monkeypatch):
    for k in ("LLM_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OPENCODE_API_KEY",
              "LLM_BASE_URL", "OPENAI_BASE_URL", "LLM_MODEL", "OPENAI_MODEL", "GEMINI_MODEL"):
        monkeypatch.delenv(k, raising=False)


class FakeResp:
    def __init__(self, status_code=200, payload=None, headers=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.headers = headers or {}

    def json(self):
        return self._payload


def _gemini_ok(text):
    return FakeResp(200, {"candidates": [{"content": {"parts": [{"text": text}]}}]})


def _openai_ok(text):
    return FakeResp(200, {"choices": [{"message": {"content": text}}]})


def _install_post(monkeypatch, handler):
    calls = []

    def post(url, timeout=None, headers=None, json=None):
        calls.append({"url": url, "timeout": timeout, "headers": dict(headers or {}), "body": json})
        return handler(url, json, headers or {}, len(calls))

    monkeypatch.setattr(llm_enhancer.httpx, "post", post)
    return calls


def _patch_ingest(monkeypatch, transcript=("official transcript text about the council budget vote extends metro", "ok")):
    monkeypatch.setattr(routes, "fetch_oembed_cached", lambda vid: {
        "title": "OEmbed Real Title From YouTube", "author": "Some Channel",
        "thumbnail_url": "https://i.ytimg.com/vi/x/hqdefault.jpg"})
    monkeypatch.setattr(routes, "fetch_thumbnail_visual",
                        lambda vid, url: ({"visual_exaggeration_score": 40.0},
                                          ya.canonical_thumbnail_url(vid)))
    monkeypatch.setattr(routes, "fetch_transcript_cached", lambda vid: transcript)


# >=4 sentences each so chunk_body_timed flushes one chunk per segment (distinct labels)
SEGMENTS = [
    {"text": "The council voted to extend the metro line. The vote followed a long debate. Supporters praised the plan. The mayor signed the order.", "start_sec": 0.0, "end_sec": 30.0},
    {"text": "Officials said the extension opens next spring. New stations will serve three districts. Trains will run every ten minutes. Fares stay unchanged.", "start_sec": 30.0, "end_sec": 60.0},
    {"text": "Critics warned the project will cost more than budgeted. Auditors demanded a public review. The council promised monthly reports. No vote was scheduled.", "start_sec": 90.0, "end_sec": 120.0},
]


# ------------------------------------------------------------------ zero key leakage

def test_zero_key_leakage_youtube_and_ask(monkeypatch, caplog):
    _clear_env(monkeypatch)
    _patch_ingest(monkeypatch)
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: (SEGMENTS, "ok"))

    def handler(url, body, headers, n):
        prompt = ""
        try:
            prompt = body["messages"][0]["content"]
        except Exception:
            prompt = str(body)
        if "clickbait auditor" in prompt:
            return _openai_ok(AUDIT_JSON)
        return _openai_ok("The metro extension was approved at [00:00] after debate.")
    _install_post(monkeypatch, handler)

    from fastapi.testclient import TestClient
    from app.main import app
    llm_cfg = {"provider": "opencode_go", "api_key": SECRET, "model": "deepseek-v4.1-flash-fast"}
    with caplog.at_level(logging.DEBUG):
        with TestClient(app) as c:
            r = c.post("/api/scan/youtube", json={
                "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "llm_config": llm_cfg})
            assert r.status_code == 200, r.text
            assert SECRET not in r.text
            assert r.json().get("ai_audit"), "per-request key should enable the audit"
            r2 = c.post("/api/scan/youtube/ask", json={
                "video_id": "dQw4w9WgXcQ", "question": "What was approved?",
                "history": [{"role": "user", "content": "hi"}, {"role": "assistant", "content": "hello"}],
                "llm_config": llm_cfg})
            assert r2.status_code == 200, r2.text
            assert SECRET not in r2.text
            assert r2.json()["source"] == "ai_chat"
    assert SECRET not in caplog.text
    # SQLite scans rows (incl. extra JSON) must not contain the key anywhere.
    from app.db import SessionLocal, ScanRecord
    db = SessionLocal()
    try:
        rows = db.query(ScanRecord).filter(ScanRecord.headline == "OEmbed Real Title From YouTube").all()
        assert rows, "youtube scan should have been persisted"
        blob = json.dumps([{"h": r.headline, "extra": r.extra, "m": r.model_name} for r in rows])
        assert SECRET not in blob
    finally:
        db.close()


# ------------------------------------------------------------------ Google AI Studio

def test_google_header_auth_json_mode_and_endpoint(monkeypatch):
    _clear_env(monkeypatch)

    def handler(url, body, headers, n):
        return _gemini_ok(AUDIT_JSON)
    calls = _install_post(monkeypatch, handler)
    cfg = {"provider": "google_ai_studio", "api_key": "TESTKEY123", "tier": "free"}
    audit = llm_enhancer.build_ai_audit("Shocking scandal!", "Clickbait", 80,
                                        ["council budget vote"], None, 50, llm_config=cfg)
    assert audit and audit["promise"].startswith("Title promises")
    assert len(calls) == 1
    call = calls[0]
    assert "?key=" not in call["url"], "API key must never travel in the URL query string"
    assert call["url"].startswith("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent")
    assert call["headers"].get("x-goog-api-key") == "TESTKEY123"
    gen = call["body"]["generationConfig"]
    assert gen["responseMimeType"] == "application/json"
    assert gen["maxOutputTokens"] >= 900


def test_google_429_is_transparent_error_no_chain_hop(monkeypatch, capsys):
    _clear_env(monkeypatch)
    from app.transparency import begin_errors
    errs = begin_errors()

    def handler(url, body, headers, n):
        return FakeResp(429, {"error": "quota exceeded"}, {"Retry-After": "0"})
    calls = _install_post(monkeypatch, handler)
    cfg = {"provider": "google_ai_studio", "api_key": "TESTKEY123", "tier": "free"}
    text, provider, model, err = llm_enhancer._enhance_with_meta("hello?", llm_config=cfg)
    _log = capsys.readouterr().err
    assert text is None
    assert len(calls) == 1, "exactly one attempt at the exact configured model — no chain hop"
    assert "gemini-3.5-flash-lite" in calls[0]["url"] and "gemini-2.5-flash-lite" not in calls[0]["url"]
    assert provider == "google_ai_studio" and model == "gemini-3.5-flash-lite"
    assert err and "429" in err and "gemini-3.5-flash-lite" in err and "TESTKEY123" not in err
    assert "[BAITLENS ERROR]" in _log and "429" in _log
    assert any(e["component"] == "llm" and "429" in e["error"] for e in errs)


# ------------------------------------------------------------------ OpenCode Go

def test_opencode_go_route_and_json_mode_single_attempt(monkeypatch):
    _clear_env(monkeypatch)

    def handler(url, body, headers, n):
        assert "response_format" in body, "json mode must send response_format"
        return _openai_ok(AUDIT_JSON)
    calls = _install_post(monkeypatch, handler)
    cfg = {"provider": "opencode_go", "api_key": "GOKEY", "tier": "free"}
    text = llm_enhancer.enhance("audit please", max_tokens=900, llm_config=cfg, json_mode=True)
    assert text == AUDIT_JSON
    assert len(calls) == 1
    assert calls[0]["url"] == "https://opencode.ai/inference/go/v1/chat/completions"
    assert calls[0]["body"]["model"] == "deepseek-v4.1-flash-fast"
    assert calls[0]["headers"]["Authorization"] == "Bearer GOKEY"
    assert calls[0]["headers"].get("x-opencode-session"), "Go routing requires a session header"


def test_opencode_go_400_is_transparent_no_silent_retry(monkeypatch, capsys):
    _clear_env(monkeypatch)
    from app.transparency import begin_errors
    errs = begin_errors()

    def handler(url, body, headers, n):
        return FakeResp(400, {"error": "response_format unsupported"})
    calls = _install_post(monkeypatch, handler)
    cfg = {"provider": "opencode_go", "api_key": "GOKEY", "tier": "free"}
    text, provider, model, err = llm_enhancer._enhance_with_meta(
        "audit please", max_tokens=900, llm_config=cfg, json_mode=True)
    _log = capsys.readouterr().err
    assert text is None and len(calls) == 1, "no silent retry without response_format"
    assert err and "HTTP 400" in err and "deepseek-v4.1-flash-fast" in err
    assert "[BAITLENS ERROR]" in _log
    assert any(e["component"] == "llm" for e in errs)


def test_opencode_go_429_no_qwen_hop(monkeypatch):
    _clear_env(monkeypatch)

    def handler(url, body, headers, n):
        assert body["model"] == "deepseek-v4.1-flash-fast", "must not hop to another model"
        return FakeResp(429, {"error": "rate limited"}, {"Retry-After": "0"})
    calls = _install_post(monkeypatch, handler)
    cfg = {"provider": "opencode_go", "api_key": "GOKEY"}
    text, provider, model, err = llm_enhancer._enhance_with_meta("hi", llm_config=cfg)
    assert text is None and len(calls) == 1
    assert provider == "opencode_go" and model == "deepseek-v4.1-flash-fast"
    assert err and "429" in err


def test_unconfigured_ai_is_clean_not_error(monkeypatch):
    _clear_env(monkeypatch)
    text, provider, model, err = llm_enhancer._enhance_with_meta("hi")
    assert text is None and provider is None and model is None and err is None
    assert llm_enhancer._get_last_meta()["state"] == "unconfigured"


def test_predictor_missing_bundle_raises_loudly(monkeypatch, capsys):
    from app.ml import predictor
    from app.transparency import begin_errors
    errs = begin_errors()
    monkeypatch.setenv("BAITLENS_MODEL_PROFILE", "lite")
    monkeypatch.setattr(predictor, "load_bundle", lambda: None)
    with pytest.raises(RuntimeError, match="BAITLENS ERROR"):
        predictor.predict_one("Some headline worthy of scoring today")
    _log = capsys.readouterr().err
    assert "[BAITLENS ERROR]" in _log and "predictor" in _log
    assert any(e["component"] == "predictor" for e in errs)


def test_ask_configured_ai_failure_returns_ai_error(monkeypatch, capsys):
    _clear_env(monkeypatch)
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: (SEGMENTS, "ok"))

    def handler(url, body, headers, n):
        return FakeResp(401, {"error": "invalid api key"})
    _install_post(monkeypatch, handler)
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={
            "video_id": "dQw4w9WgXcQ", "question": "What was approved?",
            "llm_config": {"provider": "google_ai_studio", "api_key": "BADKEY", "tier": "free"}})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["source"] == "ai_error", "configured AI failure must NOT silently fall back to local QA"
    assert d["llm_error"] and "401" in d["llm_error"] and "gemini-3.5-flash-lite" in d["llm_error"]
    assert "BADKEY" not in d["llm_error"]
    assert d["errors"] and any(e["component"] == "llm" for e in d["errors"])
    assert d["answer"] == ""
    assert "[BAITLENS ERROR]" in capsys.readouterr().err


def test_scan_youtube_no_transcript_surfaces_errors(monkeypatch):
    _clear_env(monkeypatch)
    _patch_ingest(monkeypatch, transcript=("", "unavailable"))
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["title_description_alignment"] is None, "no silent alignment default of 100"
        assert d["alignment_source"] == "error"
        assert any(e["component"] == "transcript" for e in d["errors"])
        assert d["llm_error"] is None


# ------------------------------------------------------------------ cache

def test_llm_cache_hit_single_upstream_call(monkeypatch):
    _clear_env(monkeypatch)

    def handler(url, body, headers, n):
        return _openai_ok("cached-answer")
    calls = _install_post(monkeypatch, handler)
    cfg = {"provider": "opencode_go", "api_key": "GOKEY"}
    assert llm_enhancer.enhance("same prompt", llm_config=cfg) == "cached-answer"
    assert llm_enhancer.enhance("same prompt", llm_config=cfg) == "cached-answer"
    assert len(calls) == 1


# ------------------------------------------------------------------ feed endpoint

TITLES_25 = [
    "City council approves metro extension in 14-to-3 vote",
    "You Won't Believe What This Teacher Did!!! Number 3 Will Shock You",
    "Researchers publish sleep study with 400 participants",
    "DOCTORS HATE HIM! One Weird Trick For Weight Loss!!!",
    "Arsenal defeats Liverpool 2-1 in league match on Saturday",
    "7 Ways To Improve Your Morning Experts Don't Want You To Know",
    "WHO releases updated guidelines on childhood vaccination",
    "I Tried A Viral Dance Challenge For 30 Days — It Went Horribly Wrong",
    "Parliament passes education bill after 12 hours of debate",
    "Local Man Discovers Secret Cure Doctors Hate!!!",
    "Scientists grow tomatoes in lunar soil in greenhouse trial",
    "BREAKING: Unbelievable Secret About Your Credit Score!!!",
    "TechNova reports quarterly revenue of $1,500 million, up 18%",
    "What Happened Next At This Wedding Left Everyone Speechless...",
    "New species of frog discovered in Amazon rainforest expedition",
    "HOW TO MAKE $10,000 A WEEK FROM YOUR COUCH?!?!",
    "Central bank holds interest rates steady amid inflation",
    "You Will Never Guess What Happened To This Old House",
    "Team builds solar car that drives 1,000 km on one charge",
    "THEY DON'T WANT YOU TO KNOW ABOUT THIS MIRACLE CURE!!!",
    "Historic treaty signed to protect ocean ecosystems",
    "5 Actors You Forgot Were In These Famous Movies",
    "Electric buses get funding for twelve cities this year",
    "She Adopted 47 Dogs And What Happened Next Shocked Everyone",
    "University launches free coding bootcamp for veterans",
]


def test_feed_batch_25_fast_without_transcript(monkeypatch):
    _clear_env(monkeypatch)

    def _boom(*a, **k):
        raise AssertionError("feed scan must not fetch transcripts/oEmbed")
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", _boom)
    monkeypatch.setattr(routes, "fetch_oembed_cached", _boom)
    monkeypatch.setattr(routes, "fetch_transcript_cached", _boom)

    from fastapi.testclient import TestClient
    from app.main import app
    items = [{"video_id": f"vid{i:08d}", "title": t} for i, t in enumerate(TITLES_25)]
    with TestClient(app) as c:
        warm = c.post("/api/scan/feed", json={"items": items[:3]})
        assert warm.status_code == 200, warm.text
        r = c.post("/api/scan/feed", json={"items": items})
        assert r.status_code == 200, r.text
        d = r.json()
        assert len(d["items"]) == 25
        assert d["latency_ms"] < 500, f"feed latency {d['latency_ms']}ms exceeds 500ms"
        for it in d["items"].values():
            assert 0 <= it["risk_score"] <= 100
            assert 1 <= it["honesty_score_10"] <= 10
            assert it["verdict"] in ("Clickbait", "Borderline", "Legitimate")
            assert "clean_title" in it
        # >30 items rejected cleanly
        too_many = items + [{"video_id": f"extra{i}", "title": "Some extra title here"} for i in range(6)]
        assert len(too_many) == 31
        r2 = c.post("/api/scan/feed", json={"items": too_many})
        assert r2.status_code == 422


def test_feed_clean_title_sentence_case():
    cleaned = routes._feed_clean_title("DOCTORS HATE HIM! One Weird Trick!!!")
    assert cleaned is not None
    assert "!!!" not in cleaned and "???" not in cleaned
    assert cleaned != cleaned.upper()


# ------------------------------------------------------------------ multi-turn ask

def test_ask_multiturn_ai_mode_with_citations(monkeypatch):
    _clear_env(monkeypatch)
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: (SEGMENTS, "ok"))

    def handler(url, body, headers, n):
        return _gemini_ok("The video approves the metro extension [00:00] and warns about costs [01:30].")
    _install_post(monkeypatch, handler)

    from fastapi.testclient import TestClient
    from app.main import app
    history = ([{"role": "user", "content": f"earlier turn {i} " + "x" * 800} for i in range(10)]
               + [{"role": "user", "content": "What did officials say about opening?"},
                  {"role": "assistant", "content": "They gave a spring timeline [00:30]."}])
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={
            "video_id": "dQw4w9WgXcQ", "question": "why?",
            "history": history,
            "llm_config": {"provider": "google_ai_studio", "api_key": "TESTKEY123", "tier": "free"}})
        assert r.status_code == 200, r.text  # over-long history degrades, never 422
        d = r.json()
        assert d["source"] == "ai_chat"
        labels = [c["label"] for c in d["citations"]]
        assert "00:00" in labels and "01:30" in labels
        assert d["timestamp_sec"] == 0
        assert d["jump_url"] == "https://youtu.be/dQw4w9WgXcQ?t=0"
        assert d["provider_used"] == "google_ai_studio"
        assert d["model_used"] == "gemini-3.5-flash-lite"


def test_ask_falls_back_to_local_without_key(monkeypatch):
    _clear_env(monkeypatch)
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: (SEGMENTS, "ok"))
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={
            "video_id": "dQw4w9WgXcQ", "question": "When does the extension open?",
            "history": [{"role": "user", "content": "hi"}]})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["source"] != "ai_chat"
        assert d["timestamp_sec"] is not None
        assert d["jump_url"] and "?t=" in d["jump_url"]
        assert d["answer"]


# ------------------------------------------------------------------ delivery card offline

def test_offline_delivery_card(monkeypatch):
    _clear_env(monkeypatch)
    _patch_ingest(monkeypatch)
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
        assert r.status_code == 200, r.text
        d = r.json()
        card = d["delivery_card"]
        expected_honesty = max(1, min(10, round((100 - d["risk_score"]) / 10)))
        assert card["honesty_score_10"] == expected_honesty
        assert card["promise"].startswith("Title claims:")
        assert card["delivery"].startswith("Transcript delivers:")
        assert 1 <= card["ai_slop_score_10"] <= 10
        assert card["source"] == "local_ml"
        assert "gap_score" in card and "padding_score" in card and card["verdict_short"]


# ------------------------------------------------------------------ bucketed limiter + health

def test_bucketed_rate_limiter_independent(monkeypatch):
    import time as _time
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    req = types.SimpleNamespace(client=types.SimpleNamespace(host="198.51.100.9"))
    # feed bucket tolerates >30 (old single-bucket limit) without 429
    for _ in range(35):
        routes.rate_limit_feed(req)
    # exhaust scan bucket -> 429, but ask bucket still open
    for _ in range(routes._BUCKET_LIMITS["scan"]):
        routes.rate_limit(req)
    with pytest.raises(routes.HTTPException) as ei:
        routes.rate_limit(req)
    assert ei.value.status_code == 429 and "60" in str(ei.value.detail)
    routes.rate_limit_ask(req)  # unaffected bucket

    from fastapi.testclient import TestClient
    from app.main import app
    routes._rate_hits[("scan", "testclient")] = deque([_time.time()] * routes._BUCKET_LIMITS["scan"])
    with TestClient(app) as c:
        r = c.post("/api/scan/text", json={"headline": "Some sufficiently long headline for scanning"})
        assert r.status_code == 429, r.text
        assert "60" in r.json()["detail"]
        h = c.get("/api/health")
        assert h.status_code == 200, "health must never be rate limited"


def test_health_api_metadata(monkeypatch):
    _clear_env(monkeypatch)
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.get("/api/health")
        assert r.status_code == 200
        d = r.json()
        assert d["status"] == "ok"
        assert d["model_profile"] in ("full", "lite")
        assert d["server_llm_enabled"] is False
        assert c.get("/health").status_code == 200  # legacy endpoint intact


# ------------------------------------------------------------------ validators / budgeting

def test_blank_key_and_auto_fallthrough_and_ssrf(monkeypatch):
    _clear_env(monkeypatch)
    # blank/whitespace keys normalize to None at schema level
    cfg = LLMConfig(provider="auto", api_key="   ", model="  ")
    assert cfg.api_key is None and cfg.model is None
    # provider auto + no key/base -> no per-request config -> server env (also unset) -> disabled
    assert llm_enhancer.llm_enabled({"provider": "auto", "api_key": "   "}) is False
    assert llm_enhancer.llm_enabled({"provider": "auto"}) is False
    # AskRequest long history/content degrade instead of 422
    req = AskRequest(question="q", history=[{"role": "user", "content": "y" * 900}] * 12)
    assert len(req.history) == 8
    assert len(req.history[0].content) == 600
    # SSRF: private/https targets rejected, localhost http allowed
    with pytest.raises(ValidationError):
        LLMConfig(base_url="https://10.0.0.5/v1")
    with pytest.raises(ValidationError):
        LLMConfig(base_url="https://169.254.169.254/latest/meta-data")
    with pytest.raises(ValidationError):
        LLMConfig(base_url="http://example.com/v1")
    ok = LLMConfig(provider="openai_compat", base_url="http://localhost:11434/v1")
    assert ok.base_url == "http://localhost:11434/v1"


def test_budget_prompt_keeps_head_and_tail():
    text = "HEADMARK " + ("x" * 20000) + " TAILMARK"
    out = llm_enhancer._budget_prompt(text, max_chars=12000)
    assert len(out) <= 12000
    assert out.startswith("HEADMARK")
    assert out.rstrip().endswith("TAILMARK")
    assert llm_enhancer._budget_prompt("short") == "short"


def test_answer_video_question_requires_llm(monkeypatch):
    _clear_env(monkeypatch)
    assert llm_enhancer.answer_video_question("t", SEGMENTS, [], "q?") is None


# ------------------------------------------------------------------ browser captions bridge

BROWSER_SEGS = [
    {"text": "The council voted to extend the metro line. The vote followed a long debate. Supporters praised the plan. The mayor signed the order.", "start": 0.0, "duration": 30.0},
    {"text": "Officials said the extension opens next spring. New stations will serve three districts. Trains will run every ten minutes. Fares stay unchanged.", "start": 30.0, "duration": 30.0},
    {"text": "Critics warned the project will cost more than budgeted. Auditors demanded a public review. The council promised monthly reports. No vote was scheduled.", "start": 90.0, "duration": 30.0},
]


def test_scan_youtube_accepts_browser_transcript_segments(monkeypatch):
    _clear_env(monkeypatch)
    # Stub only oEmbed/thumbnail; let the REAL cached transcript path run so the
    # browser_captions cache seeding is what gets exercised.
    monkeypatch.setattr(routes, "fetch_oembed_cached", lambda vid: {
        "title": "OEmbed Real Title From YouTube", "author": "Some Channel",
        "thumbnail_url": "https://i.ytimg.com/vi/x/hqdefault.jpg"})
    monkeypatch.setattr(routes, "fetch_thumbnail_visual",
                        lambda vid, url: ({"visual_exaggeration_score": 40.0},
                                          ya.canonical_thumbnail_url(vid)))

    def _boom(*a, **k):
        raise AssertionError("browser captions must skip youtube-transcript-api entirely")
    monkeypatch.setattr(ya, "fetch_transcript_segments", _boom)
    ya.clear_yt_caches()
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "transcript_segments": BROWSER_SEGS})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["transcript_status"] == "browser_captions"
        assert d["transcript_char_count"] > 100
        assert d["slop"] is not None
        assert d["payoff_timestamp_sec"] is not None
        assert not any(e["component"] == "transcript_api" for e in d["errors"])


def test_ask_accepts_browser_transcript_segments(monkeypatch):
    _clear_env(monkeypatch)
    ya.clear_yt_caches()

    def _boom(*a, **k):
        raise AssertionError("browser captions must skip youtube-transcript-api entirely")
    monkeypatch.setattr(ya, "fetch_transcript_segments", _boom)
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={
            "video_id": "dQw4w9WgXcQ", "question": "When does the extension open?",
            "transcript_segments": BROWSER_SEGS})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["answer"]
        assert d["timestamp_sec"] is not None
        assert d["source"] != "error"


def test_ip_blocked_error_is_one_clean_line(monkeypatch, capsys):
    import sys, types as _types
    from app.transparency import begin_errors
    errs = begin_errors()

    class _IpBlocked(Exception):
        pass

    fake = _types.ModuleType("youtube_transcript_api")
    fake.YouTubeTranscriptApi = object
    fake_mod = _types.ModuleType("youtube_transcript_api._errors")

    class _ErrApi:
        def list(self, vid):
            raise _IpBlocked("IpBlocked: the IP is blocked\n" + ("see https://github.com/jdepoix/youtube-transcript-api README " * 40))
    fake.YouTubeTranscriptApi = lambda: _ErrApi()
    fake_mod.NoTranscriptFound = type("NoTranscriptFound", (Exception,), {})
    monkeypatch.setitem(sys.modules, "youtube_transcript_api", fake)
    monkeypatch.setitem(sys.modules, "youtube_transcript_api._errors", fake_mod)
    segs, status = ya.fetch_transcript_segments("dQw4w9WgXcQ")
    assert segs == [] and status == "error"
    assert errs, "failure must be recorded"
    msg = errs[-1]["error"]
    assert "IpBlocked: YouTube blocked server-IP transcript fetch (open via Chrome extension to use browser captions)" in msg
    assert "github.com" not in msg and "\n" not in msg and len(msg) < 200
    assert "[BAITLENS ERROR]" in capsys.readouterr().err


# ------------------------------------------------------------------ speed/transparency fixes (live test)

def test_translated_hindi_captions_to_english(monkeypatch):
    import sys, types as _t
    from app.services import youtube_analyzer as _ya

    class _NoT(Exception):
        pass

    class _Fetched:
        snippets = [_t.SimpleNamespace(text="Namaste dosto, swagat hai", start=0, duration=5),
                    _t.SimpleNamespace(text="Aaj hum haathiyon ke baare me baat karenge", start=5, duration=5)]

    class _Track:
        language_code = "hi"
        is_generated = True

        def translate(self, lang):
            assert lang == "en"
            return self

        def fetch(self):
            return _Fetched()

    class _List:
        def find_manually_created_transcript(self, langs):
            raise _NoT("none")

        def find_generated_transcript(self, langs):
            raise _NoT("none")

        def __iter__(self):
            return iter([_Track()])

    class _Api:
        def list(self, vid):
            return _List()

    errors = _t.ModuleType("youtube_transcript_api._errors")
    errors.NoTranscriptFound = _NoT
    mod = _t.ModuleType("youtube_transcript_api")
    mod.YouTubeTranscriptApi = _Api
    monkeypatch.setitem(sys.modules, "youtube_transcript_api", mod)
    monkeypatch.setitem(sys.modules, "youtube_transcript_api._errors", errors)
    segs, status = _ya.fetch_transcript_segments("xi0CwRmkuYk")
    assert status == "captions_translated"
    assert len(segs) == 2 and segs[0]["start_sec"] == 0 and segs[1]["start_sec"] == 5


def test_viewer_action_formats_real_timestamp():
    from app.services.youtube_analyzer import viewer_action
    out = viewer_action("Borderline", "", 10, 20, 0.8, 159.0)
    assert out == "Skim — Jump to 2:39"
    assert "MM:SS" not in out
    out2 = viewer_action("Borderline", "", 10, 20, None, None)
    assert out2 == "Skim — Check Spoiler"
    assert "MM:SS" not in out2


def test_scan_youtube_response_cache_hit(monkeypatch):
    _clear_env(monkeypatch)
    _patch_ingest(monkeypatch)
    ya.clear_yt_caches()
    routes._SCAN_CACHE.clear()
    calls = {"oe": 0}
    _orig_oe = routes.fetch_oembed_cached

    def _counting_oe(vid):
        calls["oe"] += 1
        return _orig_oe(vid)
    monkeypatch.setattr(routes, "fetch_oembed_cached", _counting_oe)
    from fastapi.testclient import TestClient
    from app.main import app
    payload = {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
               "transcript_segments": BROWSER_SEGS}
    with TestClient(app) as c:
        r1 = c.post("/api/scan/youtube", json=payload)
        assert r1.status_code == 200, r1.text
        oe_after_first = calls["oe"]
        r2 = c.post("/api/scan/youtube", json=payload)
        assert r2.status_code == 200, r2.text
    assert calls["oe"] == oe_after_first, "2nd identical scan must be served from cache (no oEmbed recompute)"
    assert r2.json()["scan_id"] == r1.json()["scan_id"]


def test_ask_uses_server_env_llm_without_per_request_config(monkeypatch):
    _clear_env(monkeypatch)
    monkeypatch.setenv("LLM_BASE_URL", "https://opencode.ai/inference/go/v1")
    monkeypatch.setenv("LLM_API_KEY", "SERVER_ENV_KEY")
    monkeypatch.setenv("LLM_MODEL", "deepseek-v4.1-flash-fast")
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: (SEGMENTS, "ok"))

    def handler(url, body, headers, n):
        assert headers.get("x-opencode-session"), "Go session header required"
        return _openai_ok("The extension opens next spring [00:30].")
    _install_post(monkeypatch, handler)
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={
            "video_id": "dQw4w9WgXcQ", "question": "When does it open?"})
        assert r.status_code == 200, r.text
        d = r.json()
    assert d["source"] == "ai_chat"
    assert d["provider_used"] == "opencode_go"
    assert d["model_used"] == "deepseek-v4.1-flash-fast"


# ------------------------------------------------------------------ packaging-only honesty model

def test_packaging_only_when_no_transcript_or_description(monkeypatch):
    _clear_env(monkeypatch)
    _patch_ingest(monkeypatch, transcript=("", "unavailable"))
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
        assert r.status_code == 200, r.text
        d = r.json()
    assert d["evidence_status"] == "packaging_only"
    assert d["verdict"] == "Unverified"
    assert d["title_verdict"] in ("Clickbait", "Borderline", "Legitimate")
    assert d["multimodal"]["content_mismatch"] is None
    assert d["viewer_action"] == "Unverified — Transcribe Audio"
    card = d["delivery_card"]
    assert card["honesty_score_10"] is None
    assert card["ai_slop_score_10"] is None
    assert card["ai_slop_label"] == "Needs transcript"
    assert card["gap_score"] is None
    assert card["delivery"].startswith("No transcript or description was captured yet.")
    assert "MM:SS" not in (d.get("viewer_action") or "")


def test_ask_no_transcript_returns_no_transcript_source(monkeypatch):
    _clear_env(monkeypatch)
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: ([], "unavailable"))
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={"video_id": "dQw4w9WgXcQ", "question": "What happens?"})
        assert r.status_code == 200, r.text
        d = r.json()
    assert d["source"] == "no_transcript"
    assert "Transcribe Audio (Whisper)" in d["answer"]


def test_ask_description_only_context(monkeypatch):
    _clear_env(monkeypatch)
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: ([], "unavailable"))
    from fastapi.testclient import TestClient
    from app.main import app
    desc = ("The council voted to extend the metro line. Officials said the extension "
            "opens next spring with new stations. Trains will run every ten minutes.")
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube/ask", json={
            "video_id": "dQw4w9WgXcQ", "question": "When does it open?", "description": desc})
        assert r.status_code == 200, r.text
        d = r.json()
    assert d["source"] == "description_only"
    assert d["answer"]


def test_force_whisper_bypasses_caption_cache(monkeypatch):
    _clear_env(monkeypatch)
    _patch_ingest(monkeypatch, transcript=("", "unavailable"))
    monkeypatch.setattr(routes, "whisper_transcript_segments",
                        lambda vid: (SEGMENTS, "whisper_audio"))
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "force_whisper": True})
        assert r.status_code == 200, r.text
        d = r.json()
    assert d["transcript_status"] == "whisper_audio"
    assert d["evidence_status"] == "full"
    assert d["verdict"] in ("Clickbait", "Borderline", "Legitimate")
    assert d["multimodal"]["content_mismatch"] is not None
