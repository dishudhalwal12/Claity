"""QA sweep regressions: concurrency, SSRF redirect, YT-in-scanner, URL matrix,
tactic invariant, whisper cleanup, LLM audit fuzzing."""
import glob, json, threading, types
import pytest


def test_sqlite_concurrent_writers_no_lock_errors():
    from app.db import SessionLocal, ScanRecord
    errors = []

    def worker(n):
        try:
            db = SessionLocal()
            for i in range(8):
                db.add(ScanRecord(headline=f"qa-hammer-{n}-{i}", source="qa", channel="news",
                                  risk_score=1, verdict="Legitimate", probability=0.1, extra={}))
                db.commit()
            db.close()
        except Exception as e:
            errors.append(f"{type(e).__name__}: {e}")

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(8)]
    for t in threads: t.start()
    for t in threads: t.join(timeout=60)
    assert not any(t.is_alive() for t in threads), "writer thread hung"
    assert errors == [], errors
    # cleanup hammer rows from the test DB
    db = SessionLocal()
    db.query(ScanRecord).filter(ScanRecord.headline.like("qa-hammer-%")).delete(synchronize_session=False)
    db.commit(); db.close()


def test_concurrent_predict_one_consistent(monkeypatch):
    monkeypatch.setenv("BAITLENS_MODEL_PROFILE", "full")
    from app.ml import model_profile, transformer_classifier as tc
    model_profile.reset_for_tests(); tc._reset_for_tests()
    monkeypatch.setattr(tc, "predict_proba", lambda text: 0.42)
    from app.ml.predictor import predict_one
    results, errors = [], []

    def work():
        try: results.append(predict_one("A perfectly ordinary headline about local transit funding")["probability"])
        except Exception as e: errors.append(str(e))
    ts = [threading.Thread(target=work) for _ in range(8)]
    for t in ts: t.start()
    for t in ts: t.join(timeout=60)
    assert errors == [] and len(results) == 8
    model_profile.reset_for_tests(); tc._reset_for_tests()


def test_fetch_article_redirect_to_private_ip_blocked(monkeypatch):
    from app.services import url_analyzer as ua

    class FakeResp:
        status_code = 302
        headers = {"location": "http://127.0.0.1:8000/admin"}
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def iter_bytes(self): yield b""

    class FakeClient:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def stream(self, method, url): return FakeResp()

    monkeypatch.setattr(ua.httpx, "Client", FakeClient)
    # example.com must pass initial validation (stub DNS to a public IP)
    real_gai = ua.socket.getaddrinfo
    monkeypatch.setattr(ua.socket, "getaddrinfo",
                        lambda host, port, proto=0: [(2, 1, 6, "", ("93.184.216.34", port))])
    with pytest.raises(ValueError, match="Blocked"):
        ua.fetch_article("https://example.com/start")
    monkeypatch.setattr(ua.socket, "getaddrinfo", real_gai)


def test_youtube_url_in_generic_scanner_clean_400():
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        for u in ["https://www.youtube.com/watch?v=jNQXAC9IVRw", "https://youtu.be/jNQXAC9IVRw?si=x",
                  "https://m.youtube.com/watch?v=jNQXAC9IVRw", "https://www.youtube.com/shorts/jNQXAC9IVRw"]:
            r = c.post("/api/scan/url", json={"url": u})
            assert r.status_code == 400, (u, r.status_code, r.text[:200])
            assert "YouTube Lab" in r.json()["detail"]


@pytest.mark.parametrize("url,expected", [
    ("https://www.youtube.com/watch?v=jNQXAC9IVRw", "jNQXAC9IVRw"),
    ("https://youtu.be/jNQXAC9IVRw?si=abc123XYZ", "jNQXAC9IVRw"),
    ("https://www.youtube.com/shorts/jNQXAC9IVRw?feature=share", "jNQXAC9IVRw"),
    ("https://m.youtube.com/watch?v=jNQXAC9IVRw&t=12s", "jNQXAC9IVRw"),
    ("https://www.youtube.com/live/jNQXAC9IVRw", "jNQXAC9IVRw"),
    ("Me at the zoo https://youtu.be/jNQXAC9IVRw?si=test", "jNQXAC9IVRw"),
])
def test_extract_video_id_matrix(url, expected):
    from app.services.youtube_analyzer import extract_video_id
    assert extract_video_id(url) == expected


def test_tactic_verdict_invariant_25_headlines():
    from app.ml.predictor import predict_one
    headlines = [
        "You Won't Believe What This Teacher Did — Number 3 Will Shock You!!!",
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
        "Something remarkable just happened and nobody is talking about it",
        "This is the story everyone will be discussing tonight at dinner",
        "An announcement was made today regarding the upcoming schedule",
        "Officials responded to questions about the new policy on Tuesday",
        "The committee published its annual report on water quality findings",
        "Local farmers expect a strong harvest this season, ministry says",
        "New train timetable takes effect from April, railway officials confirm",
        "Scientists discovered a new species of frog in the rainforest canopy",
        "The university announced scholarships for 500 students next year",
    ]
    assert len(headlines) == 25
    for h in headlines:
        r = predict_one(h)
        if r["verdict"] in {"Clickbait", "Borderline"}:
            assert r["tactic"] != "Informational / Genuine", (h, r["verdict"], r["probability"])


def test_whisper_tempdir_cleaned(monkeypatch):
    from app.services import youtube_analyzer as ya
    import numpy as np

    class FakeSeg:
        def __init__(self, text): self.text = text

    class FakeModel:
        def transcribe(self, audio, beam_size=1, vad_filter=None):
            return [FakeSeg("hello world")], None

    monkeypatch.setattr(ya, "_get_whisper_model", lambda: FakeModel())
    monkeypatch.setattr(ya.shutil, "which", lambda name: "/usr/bin/ffmpeg")
    before = set(glob.glob("/tmp/baitlens_whisper_*"))

    def fake_run(cmd, capture_output=True, text=False, timeout=None):
        joined = " ".join(cmd)
        if "yt_dlp" in joined:
            path = cmd[cmd.index("-o") + 1].replace("%(ext)s", "webm")
            open(path, "wb").write(b"x")
            return types.SimpleNamespace(returncode=0, stdout="", stderr="")
        return types.SimpleNamespace(returncode=0, stdout=np.zeros(800, dtype=np.float32).tobytes(), stderr=b"")

    monkeypatch.setattr(ya.subprocess, "run", fake_run)
    text, status = ya.whisper_transcript("jNQXAC9IVRw")
    assert status == "whisper_audio" and text == "hello world"
    after = set(glob.glob("/tmp/baitlens_whisper_*"))
    assert after == before, (before, after)


def test_llm_audit_fuzz_never_crashes_and_preserves_spoiler(monkeypatch):
    from app.services import llm_enhancer as llm
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    cases = [
        "not json at all",
        '{"reasoning": "unterminated...',
        "```json\n{\"reasoning\": \"x\"}\n```",          # missing polished_spoiler
        '{"polished_spoiler": "only this"}',              # missing reasoning
        "", None,
        '{"reasoning": 42, "polished_spoiler": ["a"]}',   # wrong types -> coerced/none
    ]
    for raw in cases:
        monkeypatch.setattr(llm, "enhance", lambda prompt, max_tokens=None, _r=raw: _r)
        out = llm.build_ai_audit("T", "Clickbait", 90, [], None, None)  # must not raise
        assert out is None or isinstance(out, dict)
    # scanner precedence: failed audit keeps existing (QA/TF-IDF) spoiler text
    from app.services.scanner import _apply_ai_audit
    monkeypatch.setattr(llm, "build_ai_audit", lambda *a, **k: None)
    monkeypatch.setattr("app.services.scanner.build_ai_audit", lambda *a, **k: None)
    monkeypatch.setattr("app.services.scanner.enhance_spoiler", lambda h, ans: ans)
    result = {"spoiler_answer": "an audit found irregularities", "top_sentences": ["evidence sentence"]}
    _apply_ai_audit(result, "Why did the mayor resign?", "Clickbait", 90, None)
    assert result["spoiler_answer"] == "an audit found irregularities"
    assert "ai_audit" not in result
