"""Tests for audit fixes, /api/channels/summary, and Firebase token auth (/api/me/*)."""
from __future__ import annotations

import io
import socket
import types

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api import routes
from app.db import SessionLocal, ScanRecord, UserSavedScan
from app.main import app
from app.schemas import LLMConfig
from app.services import auth as auth_svc

client = TestClient(app)


def test_channels_summary_deterministic_grades():
    db = SessionLocal()
    created_ids: list[int] = []
    try:
        r1 = ScanRecord(
            headline="Breaking shocking secret trick!!!",
            source="https://youtube.com/watch?v=chgrade1111",
            channel="youtube",
            risk_score=82,
            verdict="Clickbait",
            probability=0.82,
            extra={
                "author": "TestGradeBait",
                "author_url": "https://www.youtube.com/@testgradebait",
                "evidence_status": "full",
                "slop": {"slop_padding_score": 70},
            },
        )
        r2 = ScanRecord(
            headline="How HTTP/3 works in detail",
            source="https://youtube.com/watch?v=chgrade2222",
            channel="youtube",
            risk_score=12,
            verdict="Legitimate",
            probability=0.12,
            extra={
                "author": "TestGradeLegit",
                "evidence_status": "packaging_only",
                "slop": {"slop_padding_score": 90},
            },
        )
        db.add_all([r1, r2])
        db.commit()
        created_ids = [r1.id, r2.id]
        resp = client.get("/api/channels/summary")
        assert resp.status_code == 200
        body = resp.json()
        assert "grading_formula" in body
        by_name = {c["channel_name"]: c for c in body["channels"]}
        assert by_name["TestGradeBait"]["credibility_grade"] == "F"
        assert by_name["TestGradeBait"]["avg_slop_score"] == 7.0
        assert by_name["TestGradeLegit"]["credibility_grade"] == "A"
        # Packaging-only rows must not contribute slop scores.
        assert by_name["TestGradeLegit"]["avg_slop_score"] is None
    finally:
        if created_ids:
            db.query(ScanRecord).filter(ScanRecord.id.in_(created_ids)).delete()
            db.commit()
        db.close()


def test_me_routes_503_when_firebase_unconfigured(monkeypatch):
    monkeypatch.delenv("FIREBASE_PROJECT_ID", raising=False)
    r = client.get("/api/me/saved")
    assert r.status_code == 503
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["auth_enabled"] is False


def test_me_routes_401_on_missing_or_bad_token(monkeypatch):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "demo-baitlens")
    assert client.get("/api/me/saved").status_code == 401
    assert client.get("/api/me/saved", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401


def test_me_routes_crud_and_cross_user_403(monkeypatch):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "demo-baitlens")

    def fake_verify(token: str) -> auth_svc.VerifiedUser:
        if token == "tok-alice":
            return auth_svc.VerifiedUser(uid="alice-uid", email="alice@example.com")
        if token == "tok-bob":
            return auth_svc.VerifiedUser(uid="bob-uid", email="bob@example.com")
        from fastapi import HTTPException
        raise HTTPException(status_code=401, detail="Invalid token.")

    monkeypatch.setattr(auth_svc, "verify_firebase_id_token", fake_verify)

    created = client.post(
        "/api/me/saved",
        headers={"Authorization": "Bearer tok-alice"},
        json={
            "collection": "Flagged Bait",
            "headline": "You won't believe this test",
            "source": "https://youtu.be/abcdefghijk",
            "channel": "youtube",
            "risk_score": 88,
            "verdict": "Clickbait",
        },
    )
    assert created.status_code == 201
    item_id = created.json()["id"]

    # Bob cannot see or delete Alice's saved item.
    bob_list = client.get("/api/me/saved", headers={"Authorization": "Bearer tok-bob"})
    assert bob_list.status_code == 200
    assert all(x["id"] != item_id for x in bob_list.json()["items"])
    bob_del = client.delete(f"/api/me/saved/{item_id}", headers={"Authorization": "Bearer tok-bob"})
    assert bob_del.status_code == 403

    # Alice can delete her own item.
    alice_del = client.delete(f"/api/me/saved/{item_id}", headers={"Authorization": "Bearer tok-alice"})
    assert alice_del.status_code == 200

    # Ensure cleanup if anything failed earlier.
    db = SessionLocal()
    try:
        db.query(UserSavedScan).filter(UserSavedScan.uid.in_(["alice-uid", "bob-uid"])).delete()
        db.commit()
    finally:
        db.close()


def test_scan_cache_never_caches_errors_or_per_request_llm():
    routes._SCAN_CACHE.clear()
    req_with_key = routes.YouTubeRequest(
        url="https://youtu.be/cacheguard1",
        llm_config=LLMConfig(provider="google_ai_studio", api_key="AIzaTestDummyKey"),
    )
    assert routes._scan_cache_key(req_with_key, "cacheguard1") is None

    routes._scan_cache_put(("vid1", False, "none", (False, False, False, False)), {"risk_score": 50, "llm_error": "boom"})
    assert routes._scan_cache_get(("vid1", False, "none", (False, False, False, False))) is None
    routes._scan_cache_put(("vid2", False, "none", (False, False, False, False)), {"risk_score": 50, "errors": [{"component": "x", "error": "y"}]})
    assert routes._scan_cache_get(("vid2", False, "none", (False, False, False, False))) is None


def test_csv_formula_injection_neutralized():
    db = SessionLocal()
    try:
        res = routes._batch_from_csv("headline,source\n=cmd|' /C calc'!A0,test\n", db)
        assert "'=cmd|" in res["scored_csv"]
    finally:
        db.close()


def test_llm_config_blocks_dns_to_private_ip(monkeypatch):
    def fake_getaddrinfo(host, port, proto=0):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 0))]

    monkeypatch.setattr("app.services.url_analyzer.socket.getaddrinfo", fake_getaddrinfo)
    with pytest.raises(ValidationError):
        LLMConfig(provider="openai_compat", base_url="https://rebind.example.com/v1")


def test_packaging_only_explanation_and_padding_none():
    mm = {"multimodal_misleading_score": 52, "title_bait": 60, "thumbnail_exaggeration": 35, "content_mismatch": None}
    exp = routes._multimodal_explanation(mm, 60, has_evidence=False)
    assert "Unverified (packaging only)" in exp
    card = routes.build_delivery_card({"evidence_status": "packaging_only", "headline": "Test Title"})
    assert card["padding_score"] is None
    assert card["honesty_score_10"] is None
    assert card["ai_slop_score_10"] is None


def test_transformer_lite_profile_skips_torch_import(monkeypatch):
    import sys
    from app.ml import transformer_classifier as tc
    monkeypatch.setenv("BAITLENS_MODEL_PROFILE", "lite")
    from app.ml import model_profile
    model_profile.get_profile.cache_clear() if hasattr(model_profile.get_profile, "cache_clear") else None
    tc._reset_for_tests()
    before = "torch" in sys.modules
    assert tc._load() is False
    if not before:
        assert "torch" not in sys.modules
    tc._reset_for_tests()
    model_profile.get_profile.cache_clear() if hasattr(model_profile.get_profile, "cache_clear") else None


def test_health_endpoints_unaffected_by_rate_limit(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    for _ in range(5):
        assert client.get("/health").status_code == 200
        assert client.get("/api/health").status_code == 200
