"""Mocked multi-provider LLM tests: exact endpoint, auth headers, single-error
recording, and no silent provider hopping. No live HTTP is performed."""
from __future__ import annotations

import pytest

from app.services import llm_enhancer as enh

ENV_KEYS = [
    "LLM_PROVIDER", "LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "LLM_EXTRA_HEADERS",
    "LLM_USER_AGENT", "OPENAI_BASE_URL", "OPENAI_API_KEY", "OPENAI_MODEL",
    "OPENCODE_API_KEY", "OPENCODE_GO_API_KEY", "OPENROUTER_API_KEY",
    "GROQ_API_KEY", "GEMINI_API_KEY", "GEMINI_MODEL",
]


class FakeResponse:
    def __init__(self, status_code=200, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload or {"choices": [{"message": {"content": "OK"}}]}
        self.text = text or str(self._payload)[:300]

    def json(self):
        return self._payload


@pytest.fixture(autouse=True)
def clean_llm_env(monkeypatch):
    for k in ENV_KEYS:
        monkeypatch.delenv(k, raising=False)
    enh._clear_llm_cache()
    yield
    enh._clear_llm_cache()


def install_post(monkeypatch, response=None, exc=None):
    calls = []

    def fake_post(url, timeout=None, headers=None, json=None):
        calls.append({"url": url, "headers": dict(headers or {}), "json": json})
        if exc is not None:
            raise exc
        return response if response is not None else FakeResponse()

    monkeypatch.setattr(enh.httpx, "post", fake_post)
    return calls


def test_openrouter_env_key_endpoint_and_headers(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-test")
    calls = install_post(monkeypatch)
    text, provider, model, err = enh._enhance_with_meta(
        "hello", llm_config={"provider": "openrouter"})
    assert err is None and text == "OK"
    assert provider == "openrouter" and model == "deepseek/deepseek-chat"
    assert len(calls) == 1
    assert calls[0]["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert calls[0]["headers"]["Authorization"] == "Bearer sk-or-test"
    assert calls[0]["headers"]["HTTP-Referer"] == "https://baitlens.local"
    assert calls[0]["headers"]["X-Title"] == "BaitLens"
    assert calls[0]["json"]["model"] == "deepseek/deepseek-chat"


def test_groq_per_request_key_endpoint_and_headers(monkeypatch):
    calls = install_post(monkeypatch)
    text, provider, model, err = enh._enhance_with_meta(
        "hello", llm_config={"provider": "groq", "api_key": "gsk-test"})
    assert err is None and text == "OK" and provider == "groq"
    assert model == "llama-3.3-70b-versatile"
    assert calls[0]["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert calls[0]["headers"]["Authorization"] == "Bearer gsk-test"
    assert "HTTP-Referer" not in calls[0]["headers"]


def test_google_key_header_only_never_in_url(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "gkey-secret")
    resp = FakeResponse(payload={"candidates": [{"content": {"parts": [{"text": "GEMINI-OK"}]}}]})
    calls = install_post(monkeypatch, response=resp)
    text, provider, model, err = enh._enhance_with_meta(
        "hello", llm_config={"provider": "google_ai_studio", "model": "gemini-2.5-flash"})
    assert err is None and text == "GEMINI-OK"
    assert provider == "google_ai_studio"
    url = calls[0]["url"]
    assert url.endswith("/models/gemini-2.5-flash:generateContent")
    assert "gkey-secret" not in url and "api_key" not in url
    assert calls[0]["headers"]["x-goog-api-key"] == "gkey-secret"


def test_opencode_go_session_and_ua_headers(monkeypatch):
    monkeypatch.setenv("OPENCODE_GO_API_KEY", "gokey")
    calls = install_post(monkeypatch)
    text, provider, model, err = enh._enhance_with_meta(
        "hello", llm_config={"provider": "opencode_go"})
    assert err is None and text == "OK" and provider == "opencode_go"
    assert calls[0]["url"] == "https://opencode.ai/inference/go/v1/chat/completions"
    assert calls[0]["headers"]["Authorization"] == "Bearer gokey"
    assert calls[0]["headers"]["x-opencode-session"]
    assert calls[0]["headers"]["User-Agent"] == "BaitLens/1.0"


def test_explicit_provider_without_key_is_unconfigured_not_hopping(monkeypatch):
    calls = install_post(monkeypatch)
    result = enh._enhance_with_meta("hello", llm_config={"provider": "groq"})
    assert result == (None, None, None, None)
    assert calls == []


def test_server_env_llm_provider_pins_provider(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    monkeypatch.setenv("GROQ_API_KEY", "gsk-env")
    cfg = enh._resolve_config(None)
    assert cfg is not None and cfg["provider"] == "groq"
    assert cfg["base"] == "https://api.groq.com/openai/v1"


def test_configured_failure_single_attempt_redacted(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-secret")
    calls = install_post(
        monkeypatch,
        response=FakeResponse(status_code=401, payload={}, text="bad key sk-or-secret"),
    )
    text, provider, model, err = enh._enhance_with_meta(
        "hello", llm_config={"provider": "openrouter"})
    assert text is None and provider == "openrouter"
    assert err is not None and "openrouter" in err and "401" in err
    assert "sk-or-secret" not in err
    assert len(calls) == 1


def test_configured_providers_names_only(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-x")
    monkeypatch.setenv("GROQ_API_KEY", "gsk-x")
    monkeypatch.setenv("GEMINI_API_KEY", "g-x")
    names = enh.configured_providers()
    assert "openrouter" in names and "groq" in names and "google_ai_studio" in names
    assert all("sk-" not in n and "gsk" not in n for n in names)
