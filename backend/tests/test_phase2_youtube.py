"""Phase 2: server-side thumbnail download, transcript fetch, title precedence, rate limit."""
import base64, io, sys, types
import pytest
from PIL import Image

import app.api.routes as routes
from app.services import youtube_analyzer as ya


def _jpeg_b64():
    buf = io.BytesIO(); Image.new("RGB", (160, 90), (255, 30, 30)).save(buf, format="JPEG")
    return base64.b64encode(buf.getvalue()).decode()


def _visual():
    return {"shock_palette_ratio": 0.9, "mean_saturation": 0.9, "brightness": 0.8,
            "contrast": 0.5, "edge_density": 0.4, "visual_exaggeration_score": 77.0,
            "saturation_histogram": [0, 0, 0, 0, 1.0]}


# --- thumbnail URL resolution / host validation ---

def test_resolve_thumbnail_url_host_validation():
    vid = "dQw4w9WgXcQ"
    assert ya.resolve_thumbnail_url(vid, "https://evil.example.com/x.jpg") == ya.canonical_thumbnail_url(vid)
    assert ya.resolve_thumbnail_url(vid, "http://127.0.0.1/x.jpg") == ya.canonical_thumbnail_url(vid)
    ok = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
    assert ya.resolve_thumbnail_url(vid, ok) == ok
    ok2 = "https://i9.ytimg.com/vi/x/hqdefault.jpg"
    assert ya.resolve_thumbnail_url(vid, ok2) == ok2
    assert ya.resolve_thumbnail_url(vid, "") == ya.canonical_thumbnail_url(vid)


def test_download_thumbnail_rejects_bad_final_host(monkeypatch):
    class FakeResp:
        status_code = 200
        url = types.SimpleNamespace(host="evil.example.com")
        def iter_bytes(self): yield b"not-an-image"
        def __enter__(self): return self
        def __exit__(self, *a): return False
    class FakeClient:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def stream(self, *a, **k): return FakeResp()
    monkeypatch.setattr(ya.httpx, "Client", FakeClient)
    assert ya.download_thumbnail_bytes("https://i.ytimg.com/vi/x/hqdefault.jpg") is None


# --- transcript fetching via a fake youtube_transcript_api module ---

class _NoTranscriptFound(Exception): pass
class _TranscriptsDisabled(Exception): pass


def _install_fake_transcript_api(monkeypatch, *, manual_fails=False, list_error=None, snippets=("Council approves budget", "in 12 to 3 vote")):
    errors = types.ModuleType("youtube_transcript_api._errors")
    errors.NoTranscriptFound = _NoTranscriptFound
    errors.TranscriptsDisabled = _TranscriptsDisabled

    class Fetched:
        pass
    Fetched.snippets = [types.SimpleNamespace(text=s) for s in snippets]
    class Transcript:
        def fetch(self): return Fetched()
    class TranscriptList:
        def find_manually_created_transcript(self, langs):
            if manual_fails: raise _NoTranscriptFound("none")
            return Transcript()
        def find_generated_transcript(self, langs): return Transcript()
    class Api:
        def list(self, vid):
            if list_error: raise list_error
            return TranscriptList()
    mod = types.ModuleType("youtube_transcript_api")
    mod.YouTubeTranscriptApi = Api
    monkeypatch.setitem(sys.modules, "youtube_transcript_api", mod)
    monkeypatch.setitem(sys.modules, "youtube_transcript_api._errors", errors)


def test_fetch_transcript_prefers_manual_then_generated(monkeypatch):
    _install_fake_transcript_api(monkeypatch)
    text, status = ya.fetch_transcript("dQw4w9WgXcQ")
    assert status == "ok" and "Council approves budget" in text
    _install_fake_transcript_api(monkeypatch, manual_fails=True)
    text, status = ya.fetch_transcript("dQw4w9WgXcQ")
    assert status == "ok" and "12 to 3 vote" in text


def test_fetch_transcript_unavailable_vs_error(monkeypatch, capsys):
    # No-fallback transparency: disabled transcripts report the explicit
    # "no_captions" state (Whisper-audio path); API errors are LOUD + recorded.
    _install_fake_transcript_api(monkeypatch, list_error=_TranscriptsDisabled("off"))
    assert ya.fetch_transcript("dQw4w9WgXcQ") == ("", "no_captions")
    _install_fake_transcript_api(monkeypatch, list_error=RuntimeError("boom"))
    assert ya.fetch_transcript("dQw4w9WgXcQ") == ("", "error")
    err = capsys.readouterr().err
    assert "[BAITLENS ERROR]" in err and "transcript_api" in err


# --- API-level: URL-only scan now ingests thumbnail + transcript; oEmbed title wins ---

def _patch_ingest(monkeypatch, *, visual=None, transcript=("official transcript text about the council budget vote", "ok")):
    monkeypatch.setattr(routes, "fetch_oembed_cached", lambda vid: {
        "title": "OEmbed Real Title From YouTube", "author": "Some Channel",
        "thumbnail_url": "https://evil.example.com/steal.jpg"})
    monkeypatch.setattr(routes, "fetch_thumbnail_visual",
                        lambda vid, url: ((visual if visual is not None else _visual()),
                                          ya.canonical_thumbnail_url(vid)))
    monkeypatch.setattr(routes, "fetch_transcript_cached", lambda vid: transcript)


def test_api_youtube_url_only_ingest_and_title_precedence(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    _patch_ingest(monkeypatch)
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "title": "Manual Title Should Lose",
            "description": "totally unrelated description"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["headline"] == "OEmbed Real Title From YouTube"
        assert d["thumbnail_source"] == "url" and d["visual"]["visual_exaggeration_score"] == 77.0
        assert d["thumbnail_url"] == ya.canonical_thumbnail_url("dQw4w9WgXcQ")
        assert d["transcript_status"] == "ok" and d["transcript_char_count"] > 10
        assert 0 <= d["title_description_alignment"] <= 100


def test_api_youtube_upload_still_wins_over_url_thumbnail(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    _patch_ingest(monkeypatch)
    def _boom(vid, url): raise AssertionError("URL thumbnail must not be fetched when upload present")
    monkeypatch.setattr(routes, "fetch_thumbnail_visual", _boom)
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={
            "url": "https://youtu.be/dQw4w9WgXcQ", "thumbnail_base64": _jpeg_b64()})
        assert r.status_code == 200, r.text
        assert r.json()["thumbnail_source"] == "upload"


def test_api_youtube_ingest_failure_degrades_gracefully(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    _patch_ingest(monkeypatch, visual={}, transcript=("", "unavailable"))
    # fetch_thumbnail_visual stub returns {} visual here -> source none, still 200
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={"url": "https://youtu.be/abc123XYZ9"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["thumbnail_source"] == "none" and d["visual"] == {}
        assert d["transcript_status"] == "unavailable" and d["transcript_char_count"] == 0
        assert d["multimodal"]["multimodal_misleading_score"] >= 0


# --- rate limiter ---

def test_rate_limiter_blocks_after_limit(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    routes._rate_hits.clear()
    req = types.SimpleNamespace(client=types.SimpleNamespace(host="203.0.113.7"))
    for _ in range(routes._RATE_LIMIT_PER_MINUTE):
        routes.rate_limit(req)
    with pytest.raises(routes.HTTPException) as ei:
        routes.rate_limit(req)
    assert ei.value.status_code == 429
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "false")
    routes.rate_limit(req)  # disabled: no raise
    routes._rate_hits.clear()
