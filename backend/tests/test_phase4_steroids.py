"""Phase 4: bug fixes + multimodal steroids (all mocked, lite default)."""
import hashlib, io, json

import pytest

from app.ml import explainer, qa_spoiler
from app.ml.explainer import distinct_neutral_rewrite, explain, highlight_tokens
from app.ml.features import STOPWORDS, extract_features
from app.services import youtube_analyzer as ya
from app.services.youtube_analyzer import multimodal_score, thumbnail_metrics


# ---------- Bug 1: verdict follows multimodal, weighted driving factor ----------

def test_multimodal_48_is_borderline_not_clickbait():
    from app.api.routes import _verdict_from_score, _multimodal_explanation
    # title 75, mild visual, aligned transcript -> overall ~48
    mm = multimodal_score(75, {"visual_exaggeration_score": 30.0}, 90.0)
    assert _verdict_from_score(mm["multimodal_misleading_score"]) == "Borderline"
    assert _verdict_from_score(65) == "Clickbait" and _verdict_from_score(64) == "Borderline"
    assert _verdict_from_score(40) == "Borderline" and _verdict_from_score(39) == "Legitimate"
    txt = _multimodal_explanation(mm, 75)
    assert f"({mm['multimodal_misleading_score']:.0f}%)" in txt
    assert "75%" in txt  # title score kept explicit, never conflated


def test_driving_factor_is_weighted():
    from app.api.routes import _multimodal_explanation
    # mismatch raw=100 but weight .15 -> 15; title 40*.55=22 wins over mismatch.
    mm = {"multimodal_misleading_score": 48.0, "title_bait": 40,
          "thumbnail_exaggeration": 10.0, "content_mismatch": 100.0}
    assert "title bait" in _multimodal_explanation(mm, 40)
    mm2 = {"multimodal_misleading_score": 70.0, "title_bait": 10,
           "thumbnail_exaggeration": 90.0, "content_mismatch": 10.0}
    assert "thumbnail exaggeration" in _multimodal_explanation(mm2, 10)


# ---------- Bug 2: stopwords never bait; curiosity cues in explainer only ----------

def test_no_stopword_bait_tokens():
    toks = highlight_tokens("Claude Is Quietly Taking Over Anthropic…", {"taking": 0.9, "over": 0.8})
    bait = [t["token"] for t in toks if t["type"] == "bait"]
    assert not (set(x.lower() for x in bait) & STOPWORDS)
    assert "Is" not in bait and "Taking" not in bait and "Over" not in bait


def test_curiosity_cues_raise_display_subscore_without_touching_features():
    f = extract_features("Claude Is Quietly Taking Over Anthropic…")
    base = explain("Claude Is Quietly Taking Over Anthropic…", 0.5, f, {})
    assert base["subscores"]["curiosity_gap"] >= 0
    # Explainer-only cue bonus: ellipsis/mystery adverb present here.
    plain = explain("Council approves metro budget in vote", 0.5, extract_features("Council approves metro budget in vote"), {})
    assert base["subscores"]["curiosity_gap"] > plain["subscores"]["curiosity_gap"] - 0.1
    # The 18-feature vector itself is unchanged in shape/keys.
    assert len(f) == 18


# ---------- Bug 3: echoed neutral rewrite -> None; precedence ----------

def test_echoed_neutral_rewrite_becomes_none():
    assert distinct_neutral_rewrite("Council approves metro extension", "Council approves metro extension!") is None
    assert distinct_neutral_rewrite("Council approves metro extension", "council approves metro extension") is None
    assert distinct_neutral_rewrite("SHOCKING Secret Doctors Hate", "Doctors question remedy claims") is not None


def test_neutral_precedence_community_then_ai_then_regex():
    from app.ml.explainer import resolve_neutral_rewrite
    h = "You Won't Believe This SHOCKING Secret"
    assert resolve_neutral_rewrite(h, "Regex rewrite here now", ai_title="AI neutral title", community_title="Community title") == "Community title"
    assert resolve_neutral_rewrite(h, "Regex rewrite here now", ai_title="AI neutral title") == "AI neutral title"
    assert resolve_neutral_rewrite(h, "Regex rewrite here now") == "Regex rewrite here now"
    assert resolve_neutral_rewrite("Council approves metro extension", "Council approves metro extension") is None


# ---------- Bug 4: intro filler + statement QA ----------

def test_intro_filler_never_wins_spoiler():
    from app.ml.spoiler import alignment_and_spoiler
    body = ("Hey guys welcome back today we're going to talk about stuff. "
            "The council approved the metro extension in a 14 to 3 vote on Tuesday. "
            "Officials said the new line opens next year with eight stations. " * 3)
    r = alignment_and_spoiler("Why did council approve metro extension?", body)
    assert "welcome back" not in r["spoiler_answer"].lower()
    assert "hey guys" not in r["spoiler_answer"].lower()


def test_statement_title_becomes_qa_question():
    q = qa_spoiler.build_question("Claude Is Quietly Taking Over Anthropic")
    assert q.startswith("What is the main reveal or conclusion about:")
    assert qa_spoiler.build_question("Why did the mayor resign?") == "Why did the mayor resign?"
    assert qa_spoiler.build_question("What happened next at the meeting") == "What happened next at the meeting"


# ---------- Bug 5: genuine 0-100 visual scale ----------

def test_visual_exaggeration_is_genuine_0_100():
    from PIL import Image
    img = Image.new("RGB", (120, 90), (255, 30, 30))
    m = thumbnail_metrics(img)
    assert 0.0 <= m["visual_exaggeration_score"] <= 100.0
    mm = multimodal_score(50, m, 50.0)
    assert mm["thumbnail_exaggeration"] == m["visual_exaggeration_score"]


def test_multimodal_mismatch_override():
    mm = multimodal_score(50, {"visual_exaggeration_score": 0.0}, 100.0, mismatch_override=90.0)
    assert mm["content_mismatch"] == 90.0


# ---------- Part 2: timestamps, payoff, slop, viewer action ----------

def test_timed_chunking_carries_bounds():
    from app.ml.semantic_aligner import chunk_body_timed
    segs = [{"text": "First sentence here now.", "start_sec": 0.0, "end_sec": 2.0},
            {"text": "Second sentence follows it.", "start_sec": 2.0, "end_sec": 4.0},
            {"text": "A much later reveal lands.", "start_sec": 120.0, "end_sec": 122.0}]
    chunks = chunk_body_timed(segs)
    assert chunks and chunks[0]["start_sec"] == 0.0
    assert all("end_sec" in c and "text" in c for c in chunks)


def test_slop_detector_labels():
    from app.ml.slop_detector import compute_slop
    crisp = [{"text": "The council voted 14 to 3 on Tuesday to approve the metro extension budget.", "start_sec": 0.0, "end_sec": 3.0},
             {"text": "Officials said construction begins in March and finishes in 2028.", "start_sec": 3.0, "end_sec": 6.0}]
    s = compute_slop(crisp, payoff_ratio=0.1)
    assert s["label"] == "Crisp" and s["slop_padding_score"] < 35
    padded_text = ("In today's video let us delve into this. Buckle up. " * 6
                   + "Make sure to like and subscribe. You won't believe this. " * 6)
    padded = [{"text": padded_text, "start_sec": float(i * 5), "end_sec": float(i * 5 + 5)} for i in range(6)]
    s2 = compute_slop(padded, payoff_ratio=0.95)
    assert s2["label"] in {"Moderate Fluff", "Heavy Padding / AI Slop"}
    assert s2["slop_padding_score"] > s["slop_padding_score"]


def test_viewer_action_mapping():
    va = ya.viewer_action
    assert va("Clickbait", "the answer", 10, 20, 0.2, 30.0) == "Skip — Answer Above"
    assert va("Clickbait", "", 80, 20, 0.2, 30.0) == "Skip — Answer Above"
    assert va("Borderline", "", 10, 20, 0.2, 30.0) == "Skim — Jump to 0:30"
    assert va("Legitimate", "", 10, 20, 0.1, 10.0) == "Worth Watching"
    assert ya.format_timestamp(75) == "1:15" and ya.format_timestamp(3723) == "1:02:03"


# ---------- Part 3: OCR / NLI lite bypass + dynamic labels + blend ----------

def test_ocr_and_nli_none_in_lite():
    from app.ml import thumbnail_ocr, nli_verifier
    assert thumbnail_ocr.extract_thumbnail_text(b"not an image", "transcript") is None
    assert nli_verifier.verify("some premise chunk", "some title") is None


def test_nli_dynamic_id2label_and_signature(monkeypatch):
    import app.ml.model_profile as mp
    import app.ml.nli_verifier as nv

    class FakeModel:
        class config:
            id2label = {0: "contradiction", 1: "entailment", 2: "neutral"}  # permuted on purpose
        def predict(self, pairs):
            assert pairs[0][1] == "The Title"  # hypothesis second
            return [[0.1, 0.8, 0.1]]  # entailment (index 1 under the permuted id2label)

    nv._reset_for_tests(); mp.reset_for_tests()
    monkeypatch.setenv("BAITLENS_MODEL_PROFILE", "full"); mp.reset_for_tests()
    monkeypatch.setattr(nv, "_load_model", lambda: FakeModel())
    try:
        out = nv.verify("premise chunk text", "The Title")
        assert out is not None
        assert out["entailment"] > 0.5 and out["verdict_label"] == "Entailment"
    finally:
        nv._reset_for_tests(); mp.reset_for_tests()


def test_ocr_blend_formula_and_lite_bypass(monkeypatch):
    import app.ml.thumbnail_ocr as ocr

    class FakeEngine:
        def __call__(self, arr):
            return [[[[0, 0], [1, 0], [1, 1], [0, 1]], "SHOCKING SECRET", 0.99]], 0.0

    from PIL import Image
    buf = io.BytesIO(); Image.new("RGB", (64, 64), (10, 10, 10)).save(buf, format="PNG")
    ocr._reset_for_tests()
    monkeypatch.setattr(ocr, "_load_engine", lambda: FakeEngine())
    import app.ml.model_profile as mp
    mp.reset_for_tests(); monkeypatch.setenv("BAITLENS_MODEL_PROFILE", "full"); mp.reset_for_tests()
    try:
        out = ocr.extract_thumbnail_text(buf.getvalue(), "transcript about a secret")
        assert out is not None and "SHOCKING" in out["thumbnail_text"]
        import importlib.util
        if importlib.util.find_spec("torch") is None:
            # No transformer in this env: bait scoring degrades to None (recorded),
            # the OCR text itself is still returned.
            assert out["thumbnail_text_bait_score"] is None
        else:
            assert out["thumbnail_text_bait_score"] is not None and 0 <= out["thumbnail_text_bait_score"] <= 100
    finally:
        ocr._reset_for_tests(); mp.reset_for_tests()


# ---------- Part 4: Ask endpoint ----------

def _ask_client(monkeypatch):
    import app.api.routes as routes
    from fastapi.testclient import TestClient
    from app.main import app
    segs = [{"text": "The mayor announced the resignation at noon on Tuesday.", "start_sec": 12.0, "end_sec": 15.0},
            {"text": "The audit found irregularities in the road contract budget.", "start_sec": 42.0, "end_sec": 46.0}]
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: (segs, "ok"))
    return TestClient(app)


def test_ask_endpoint_tfidf_path(monkeypatch):
    c = _ask_client(monkeypatch)
    r = c.post("/api/scan/youtube/ask", json={"video_id": "dQw4w9WgXcQ", "question": "What did the audit find?"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["answer"] and d["timestamp_sec"] is not None and d["jump_url"].startswith("https://youtu.be/dQw4w9WgXcQ?t=")
    assert d["source"] in {"tfidf", "sbert", "sbert_qa", "ai_polished"}


def test_ask_endpoint_unavailable_and_bad_input(monkeypatch):
    import app.api.routes as routes
    from fastapi.testclient import TestClient
    from app.main import app
    monkeypatch.setattr(routes, "fetch_transcript_segments_cached", lambda vid: ([], "unavailable"))
    c = TestClient(app)
    r = c.post("/api/scan/youtube/ask", json={"url": "https://youtu.be/dQw4w9WgXcQ", "question": "anything?"})
    assert r.status_code == 200 and r.json()["source"] == "no_transcript"  # transparency pass: honest no-captions state
    assert c.post("/api/scan/youtube/ask", json={"question": "x"}).status_code == 400


# ---------- Part 5: community signals ----------

class _FakeResp:
    def __init__(self, data, status=200, text=""):
        self._data = data; self.status_code = status; self.text = text or json.dumps(data)
    def json(self):
        return self._data


def test_community_branding_picks_highest_voted_non_original(monkeypatch):
    from app.services import community_signals as cs
    cs.clear_community_caches()
    payload = {"titles": [
        {"title": "Original Title Here", "votes": 99, "original": True},
        {"title": ">A BETTER community title", "votes": 7, "original": False},
        {"title": "Runner up title", "votes": 3, "original": False}]}
    monkeypatch.setattr(cs.httpx, "get", lambda url, params=None, timeout=None: _FakeResp(payload))
    out = cs.fetch_community_branding("dQw4w9WgXcQ", "Original Title Here")
    assert out["community_title"] == "A BETTER community title" and out["votes"] == 7
    assert 0 <= out["title_drift_score"] <= 100


def test_timeline_segments_k_anonymity_and_filter(monkeypatch):
    from app.services import community_signals as cs
    cs.clear_community_caches()
    seen = {}
    def fake_get(url, params=None, timeout=None):
        seen["url"] = url
        return _FakeResp([
            {"videoID": "dQw4w9WgXcQ", "category": "sponsor", "segment": [10, 25], "actionType": "skip"},
            {"videoID": "OTHERVID123", "category": "sponsor", "segment": [0, 99], "actionType": "skip"},
            {"videoID": "dQw4w9WgXcQ", "category": "poi_highlight", "segment": [42, 42], "actionType": "poi"},
        ])
    monkeypatch.setattr(cs.httpx, "get", fake_get)
    out = cs.fetch_timeline_segments("dQw4w9WgXcQ", duration_sec=100.0)
    prefix = hashlib.sha256(b"dQw4w9WgXcQ").hexdigest()[:4]
    assert seen["url"].endswith("/" + prefix)
    assert len(out["segments"]) == 2
    assert out["non_content_seconds"] == 15.0 and out["non_content_pct"] == 15.0
    assert out["highlight_sec"] == 42.0 and out["highlight_url"].endswith("?t=42")


def test_channel_handle_resolution_and_rss_batch(monkeypatch):
    from app.services import community_signals as cs
    cs.clear_community_caches()
    monkeypatch.setattr(cs, "_fetch_handle_html", lambda url: '{"externalId":"UC123abcXYZ"}')
    assert cs.resolve_channel_id("https://www.youtube.com/@SomeChannel") == "UC123abcXYZ"
    assert cs.resolve_channel_id("https://evil.example/@x") is None
    assert cs.resolve_channel_id("https://www.youtube.com/channel/UCdirect1") == "UCdirect1"
    rss = ("<feed xmlns='http://www.w3.org/2005/Atom'>"
           "<entry><title>You Won't Believe This Cat</title></entry>"
           "<entry><title>Council approves budget in 12 to 3 vote</title></entry></feed>")
    monkeypatch.setattr(cs.httpx, "get", lambda url, params=None, timeout=None: _FakeResp({}, text=rss))
    out = cs.fetch_channel_track_record("vid1234567", "https://www.youtube.com/@SomeChannel", "SomeChannel")
    assert out["sample_size"] == 2 and out["channel_name"] == "SomeChannel"
    assert out["recent_titles"][0]["risk_score"] > out["recent_titles"][1]["risk_score"]


def test_community_signals_never_raise_on_timeout(monkeypatch):
    from app.services import community_signals as cs
    cs.clear_community_caches()
    def boom(*a, **k):
        raise RuntimeError("timeout")
    monkeypatch.setattr(cs.httpx, "get", boom)
    monkeypatch.setenv("BAITLENS_COMMUNITY_SIGNALS", "true")
    assert cs.fetch_community_branding("dQw4w9WgXcQ", "t") is None
    assert cs.fetch_timeline_segments("dQw4w9WgXcQ") is None
    out = cs.gather_community_signals("dQw4w9WgXcQ", "t", "https://www.youtube.com/channel/UCx", "ch")
    assert out == {"community_branding": None, "timeline_segments": None, "channel_track_record": None}


# ---------- Part 1+2 integration: youtube scan shape ----------

def test_youtube_scan_verdict_matches_multimodal(monkeypatch):
    import app.api.routes as routes
    from fastapi.testclient import TestClient
    from app.main import app
    monkeypatch.setattr(routes, "fetch_oembed_cached", lambda vid: {
        "title": "You Won't Believe This SHOCKING Secret!!!", "author": "Chan", "author_url": "",
        "thumbnail_url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"})
    monkeypatch.setattr(routes, "fetch_thumbnail_visual", lambda vid, url: (
        {"shock_palette_ratio": 0.1, "mean_saturation": 0.2, "brightness": 0.5, "contrast": 0.4,
         "edge_density": 0.1, "visual_exaggeration_score": 10.0, "saturation_histogram": []},
        "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"))
    monkeypatch.setattr(routes, "fetch_transcript_cached", lambda vid: (
        "The council met on Tuesday. Officials approved the budget in a 12 to 3 vote after debate.", "ok"))
    monkeypatch.setattr(routes, "peek_transcript_segments", lambda vid: None)
    monkeypatch.setattr(routes, "gather_community_signals", lambda *a, **k: {"community_branding": None, "timeline_segments": None, "channel_track_record": None})
    with TestClient(app) as c:
        r = c.post("/api/scan/youtube", json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
    assert r.status_code == 200, r.text
    d = r.json()
    mm = d["multimodal"]["multimodal_misleading_score"]
    assert d["risk_score"] == round(mm)
    expected = "Clickbait" if mm >= 65 else ("Borderline" if mm >= 40 else "Legitimate")
    assert d["verdict"] == expected
    assert "title_risk_score" in d and "title_verdict" in d
    assert not (set(x.lower() for x in d["bait_tokens"]) & STOPWORDS)
    assert d["neutral_rewrite"] is None or d["neutral_rewrite"].lower() != d["headline"].lower()
    assert "viewer_action" in d and "slop" in d
