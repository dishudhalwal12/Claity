"""Optional provider-agnostic LLM enhancement (Google AI Studio + OpenCode Go/Console + OpenAI-compat).

NO-FALLBACK TRANSPARENCY PASS: exactly ONE configured provider+model is called
per request — no model-chain hopping, no silent retries. Unconfigured AI is a
clean non-error state (`unconfigured`, local ML runs as the configured engine).
Configured-and-failed AI logs `[BAITLENS ERROR]` (provider, model, endpoint,
HTTP status, redacted body) and returns `llm_error` for UI display. Per-request
extension keys are used in-memory only: never persisted, logged, or echoed.
Legacy public signatures (`llm_enabled`, `enhance`, `enhance_spoiler`,
`build_ai_audit`) are preserved for existing callers/test doubles.
"""
from __future__ import annotations
import hashlib, json, os, re, threading, time, uuid
from collections import OrderedDict
import httpx
from ..transparency import redact, record_error

GOOGLE_FREE_DEFAULT_MODEL = "gemini-3.5-flash-lite"
GOOGLE_PAID_DEFAULT_MODEL = "gemini-3.8-flash"
GO_DEFAULT_MODEL = "deepseek-v4.1-flash-fast"  # fast default (45s read timeout below); exact configured model always
GO_BASE = "https://opencode.ai/inference/go/v1"
CONSOLE_BASE = "https://opencode.ai/inference/openai/v1"
GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"
OPENAI_BASE = "https://api.openai.com/v1"
OPENROUTER_BASE = "https://openrouter.ai/api/v1"
GROQ_BASE = "https://api.groq.com/openai/v1"
OPENROUTER_DEFAULT_MODEL = "deepseek/deepseek-chat"
GROQ_DEFAULT_MODEL = "llama-3.3-70b-versatile"

# ---------------------------------------------------------------- cache (LRU, 1h TTL, 500 max)
_cache: "OrderedDict[str, tuple[float, str]]" = OrderedDict()
_cache_lock = threading.Lock()
_CACHE_TTL = 3600.0
_CACHE_MAX = 500
_tls = threading.local()


def _cache_get(key: str) -> str | None:
    with _cache_lock:
        hit = _cache.get(key)
        if not hit:
            return None
        ts, val = hit
        if time.monotonic() - ts > _CACHE_TTL:
            _cache.pop(key, None)
            return None
        _cache.move_to_end(key)
        return val


def _cache_set(key: str, val: str) -> None:
    with _cache_lock:
        _cache[key] = (time.monotonic(), val)
        _cache.move_to_end(key)
        while len(_cache) > _CACHE_MAX:
            _cache.popitem(last=False)


def _clear_llm_cache() -> None:
    with _cache_lock:
        _cache.clear()


def _cache_key(provider: str, model: str, prompt: str, base_url: str = "") -> str:
    return hashlib.sha256(f"{provider}|{base_url}|{model}|{prompt}".encode()).hexdigest()


def _set_last_meta(provider, model, error, state) -> None:
    _tls.last_meta = {"provider": provider, "model": model, "error": error, "state": state}


def _get_last_meta() -> dict:
    return getattr(_tls, "last_meta", None) or {"provider": None, "model": None, "error": None, "state": "unconfigured"}


# ---------------------------------------------------------------- prompt budgeting
def _budget_prompt(text: str, max_chars: int = 12000) -> str:
    if text is None:
        return ""
    if len(text) <= max_chars:
        return text
    marker = "\n[...transcript middle omitted to fit model token budget...]\n"
    keep = max_chars - len(marker)
    head = keep // 2
    tail = keep - head
    return text[:head] + marker + text[-tail:]


# ---------------------------------------------------------------- config resolution (single exact model)
def _cfg_get(cfg, name):
    if cfg is None:
        return None
    if isinstance(cfg, dict):
        return cfg.get(name)
    return getattr(cfg, name, None)


def _legacy_openai_config() -> dict | None:
    """Legacy env OpenAI-compatible resolution (LLM_* > OPENAI_* > OPENCODE_API_KEY)."""
    base = (os.getenv("LLM_BASE_URL") or os.getenv("OPENAI_BASE_URL") or "").strip()
    key = (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY")
           or os.getenv("OPENCODE_API_KEY") or "").strip()
    if not base and os.getenv("OPENAI_API_KEY"):
        base = OPENAI_BASE
    if not base and not key:
        return None
    if not base:
        base = OPENAI_BASE
    model = (os.getenv("LLM_MODEL") or os.getenv("OPENAI_MODEL") or GO_DEFAULT_MODEL).strip()
    headers: dict[str, str] = {}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    ua = (os.getenv("LLM_USER_AGENT") or "").strip()
    if "/inference/go" in base:
        # OpenCode Go routing requirements (docs/console/go): a stable
        # per-conversation x-opencode-session UUID + an identifying UA.
        headers["x-opencode-session"] = str(uuid.uuid4())
        ua = ua or "BaitLens/1.0"
    if ua:
        headers["User-Agent"] = ua
    extra_raw = (os.getenv("LLM_EXTRA_HEADERS") or "").strip()
    if extra_raw:
        try:
            extra = json.loads(extra_raw)
            if isinstance(extra, dict):
                headers.update({str(k): str(v) for k, v in extra.items()})
        except json.JSONDecodeError as e:
            record_error("llm", f"invalid LLM_EXTRA_HEADERS JSON ignored: {e}")
    provider = "opencode_go" if "/inference/go" in base else "openai_compat"
    return {"provider": provider, "base": base.rstrip("/"), "key": key or None,
            "model": model, "headers": headers, "tier": "free"}


def _env_gemini_config() -> dict | None:
    gk = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not gk:
        return None
    model = (os.getenv("LLM_MODEL") or os.getenv("GEMINI_MODEL") or "").strip() or GOOGLE_FREE_DEFAULT_MODEL
    return {"provider": "google_ai_studio", "base": GEMINI_BASE, "key": gk, "model": model,
            "headers": {"x-goog-api-key": gk}, "tier": "free"}


def _env_opencode_go_config() -> dict | None:
    gk = (os.getenv("OPENCODE_GO_API_KEY") or os.getenv("OPENCODE_API_KEY")
          or os.getenv("LLM_API_KEY") or "").strip()
    if not gk:
        return None
    base = (os.getenv("LLM_BASE_URL") or "").strip()
    if "/inference/go" not in base:
        base = GO_BASE
    model = (os.getenv("LLM_MODEL") or "").strip() or GO_DEFAULT_MODEL
    return {"provider": "opencode_go", "base": base.rstrip("/"), "key": gk, "model": model,
            "headers": {"Authorization": f"Bearer {gk}",
                        "x-opencode-session": str(uuid.uuid4()),
                        "User-Agent": (os.getenv("LLM_USER_AGENT") or "BaitLens/1.0").strip()},
            "tier": "free"}


def _env_openrouter_config() -> dict | None:
    gk = (os.getenv("OPENROUTER_API_KEY") or "").strip()
    if not gk:
        return None
    model = (os.getenv("LLM_MODEL") or "").strip() or OPENROUTER_DEFAULT_MODEL
    return {"provider": "openrouter", "base": OPENROUTER_BASE, "key": gk, "model": model,
            "headers": {"Authorization": f"Bearer {gk}",
                        "HTTP-Referer": "https://baitlens.local",
                        "X-Title": "BaitLens"},
            "tier": "free"}


def _env_groq_config() -> dict | None:
    gk = (os.getenv("GROQ_API_KEY") or "").strip()
    if not gk:
        return None
    model = (os.getenv("LLM_MODEL") or "").strip() or GROQ_DEFAULT_MODEL
    return {"provider": "groq", "base": GROQ_BASE, "key": gk, "model": model,
            "headers": {"Authorization": f"Bearer {gk}", "User-Agent": "BaitLens/1.0"},
            "tier": "free"}


def _request_config(cfg) -> dict | None:
    """Resolve a per-request LLMConfig to ONE exact provider+model.

    Blank keys are None; provider=="auto" with no key/base/model falls through
    to server env (adjustment: unconfigured is clean, not an error).
    """
    provider = (_cfg_get(cfg, "provider") or "auto").strip().lower()
    key = _cfg_get(cfg, "api_key")
    key = key.strip() if isinstance(key, str) and key.strip() else None
    model = _cfg_get(cfg, "model")
    model = model.strip() if isinstance(model, str) and model.strip() else None
    base_url = _cfg_get(cfg, "base_url")
    base_url = base_url.strip().rstrip("/") if isinstance(base_url, str) and base_url.strip() else None
    tier = (_cfg_get(cfg, "tier") or "free")
    if provider == "google_ai_studio" or (provider == "auto" and base_url and "generativelanguage" in base_url):
        gk = key or (os.getenv("GEMINI_API_KEY") or "").strip() or None
        if not gk:
            return None
        default = GOOGLE_PAID_DEFAULT_MODEL if tier == "paid" else GOOGLE_FREE_DEFAULT_MODEL
        return {"provider": "google_ai_studio", "base": GEMINI_BASE, "key": gk,
                "model": model or default, "headers": {"x-goog-api-key": gk}, "tier": tier}
    if provider == "opencode_go" or (provider == "auto" and base_url and "/inference/go" in base_url):
        gk = key or (os.getenv("OPENCODE_GO_API_KEY") or os.getenv("OPENCODE_API_KEY") or os.getenv("LLM_API_KEY") or "").strip() or None
        if not gk:
            return None
        return {"provider": "opencode_go", "base": GO_BASE, "key": gk,
                "model": model or GO_DEFAULT_MODEL,
                "headers": {"Authorization": f"Bearer {gk}",
                            "x-opencode-session": str(uuid.uuid4()),
                            "User-Agent": (os.getenv("LLM_USER_AGENT") or "BaitLens/1.0").strip()},
                "tier": tier}
    if provider == "openrouter":
        gk = key or (os.getenv("OPENROUTER_API_KEY") or "").strip() or None
        if not gk:
            return None
        return {"provider": "openrouter", "base": (base_url or OPENROUTER_BASE).rstrip("/"), "key": gk,
                "model": model or OPENROUTER_DEFAULT_MODEL,
                "headers": {"Authorization": f"Bearer {gk}",
                            "HTTP-Referer": "https://baitlens.local",
                            "X-Title": "BaitLens"},
                "tier": tier}
    if provider == "groq":
        gk = key or (os.getenv("GROQ_API_KEY") or "").strip() or None
        if not gk:
            return None
        return {"provider": "groq", "base": (base_url or GROQ_BASE).rstrip("/"), "key": gk,
                "model": model or GROQ_DEFAULT_MODEL,
                "headers": {"Authorization": f"Bearer {gk}", "User-Agent": "BaitLens/1.0"},
                "tier": tier}
    if provider in ("opencode_console", "openai_compat"):
        base = base_url or (os.getenv("LLM_BASE_URL") or os.getenv("OPENAI_BASE_URL") or "").strip() or CONSOLE_BASE
        gk = key or (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or os.getenv("OPENCODE_API_KEY") or "").strip() or None
        headers: dict[str, str] = {}
        if gk:
            headers["Authorization"] = f"Bearer {gk}"
        return {"provider": provider, "base": base.rstrip("/"), "key": gk,
                "model": model or (os.getenv("LLM_MODEL") or os.getenv("OPENAI_MODEL") or GO_DEFAULT_MODEL).strip(),
                "headers": headers, "tier": tier}
    if provider == "auto":
        if not key and not base_url and not model:
            return None  # unconfigured -> server env
        if base_url:
            headers = {"Authorization": f"Bearer {key}"} if key else {}
            return {"provider": "openai_compat", "base": base_url.rstrip("/"), "key": key,
                    "model": model or (os.getenv("LLM_MODEL") or GO_DEFAULT_MODEL).strip(),
                    "headers": headers, "tier": tier}
        if key:
            return {"provider": "opencode_console", "base": CONSOLE_BASE, "key": key,
                    "model": model or GO_DEFAULT_MODEL,
                    "headers": {"Authorization": f"Bearer {key}"}, "tier": tier}
    return None


def _resolve_config(llm_config=None) -> dict | None:
    if llm_config is not None:
        resolved = _request_config(llm_config)
        if resolved is not None:
            return resolved
        prov = (_cfg_get(llm_config, "provider") or "auto").strip().lower()
        has_override = any(_cfg_get(llm_config, k) for k in ("api_key", "base_url", "model"))
        if prov != "auto" or has_override:
            # Explicit provider selection must not silently hop to another server env provider.
            return None
    # Server env dispatch: an explicit LLM_PROVIDER pins exactly that provider
    # (unconfigured stays unconfigured — never a silent hop to another provider).
    prov_env = (os.getenv("LLM_PROVIDER") or "auto").strip().lower()
    if prov_env == "openrouter":
        return _env_openrouter_config()
    if prov_env == "groq":
        return _env_groq_config()
    if prov_env == "google_ai_studio":
        return _env_gemini_config()
    if prov_env == "opencode_go":
        return _env_opencode_go_config()
    if prov_env in ("opencode_console", "openai_compat"):
        return _legacy_openai_config()
    legacy = _legacy_openai_config()
    if legacy is not None:
        return legacy
    return _env_gemini_config()


def configured_providers() -> list[str]:
    """Names only (never keys) of providers with credentials available via env."""
    out: list[str] = []
    if (os.getenv("OPENCODE_GO_API_KEY") or os.getenv("OPENCODE_API_KEY") or "").strip() or (
        (os.getenv("LLM_API_KEY") or "").strip() and "/inference/go" in (os.getenv("LLM_BASE_URL") or "")
    ):
        out.append("opencode_go")
    if (os.getenv("OPENROUTER_API_KEY") or "").strip():
        out.append("openrouter")
    if (os.getenv("GROQ_API_KEY") or "").strip():
        out.append("groq")
    if (os.getenv("GEMINI_API_KEY") or "").strip():
        out.append("google_ai_studio")
    legacy = _legacy_openai_config()
    if legacy is not None and legacy["provider"] not in out:
        out.append(str(legacy["provider"]))
    return out


def active_provider_model() -> tuple[str | None, str | None]:
    cfg = _resolve_config(None)
    if cfg is None:
        return None, None
    return str(cfg["provider"]), str(cfg["model"])


def llm_enabled(llm_config=None) -> bool:
    return _resolve_config(llm_config) is not None


def _http_timeout() -> httpx.Timeout:
    try:
        read = float(os.getenv("LLM_TIMEOUT_SECONDS", "45"))
    except ValueError:
        read = 45.0
    return httpx.Timeout(connect=10.0, read=read, write=10.0, pool=10.0)


# ---------------------------------------------------------------- single provider call
def _call_once(cfg: dict, prompt: str, max_tokens: int | None, json_mode: bool):
    """Exactly one upstream attempt. Returns (text|None, url, error_detail|None)."""
    model = cfg["model"]
    headers = {"Content-Type": "application/json", **(cfg.get("headers") or {})}
    if cfg["provider"] == "google_ai_studio":
        gen: dict = {"temperature": 0.2 if json_mode else 0.3}
        if max_tokens:
            gen["maxOutputTokens"] = int(max_tokens)
        if json_mode:
            gen["responseMimeType"] = "application/json"
        body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": gen}
        url = f"{cfg['base']}/models/{model}:generateContent"
        r = httpx.post(url, timeout=_http_timeout(), headers=headers, json=body)
        status = getattr(r, "status_code", 500)
        if status >= 400:
            return None, url, f"HTTP {status}: {_resp_snippet(r)}"
        try:
            parts = r.json()["candidates"][0]["content"]["parts"]
            text = "".join(p.get("text", "") for p in parts)
            if not text:
                return None, url, f"empty response content: {_resp_snippet(r)}"
            return text, url, None
        except Exception as e:
            return None, url, f"invalid response JSON ({type(e).__name__}: {e}): {_resp_snippet(r)}"
    body = {"model": model, "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.2 if json_mode else 0.3}
    if max_tokens:
        body["max_tokens"] = int(max_tokens)
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    url = f"{cfg['base']}/chat/completions"
    r = httpx.post(url, timeout=_http_timeout(), headers=headers, json=body)
    status = getattr(r, "status_code", 500)
    if status >= 400:
        return None, url, f"HTTP {status}: {_resp_snippet(r)}"
    try:
        content = r.json()["choices"][0]["message"]["content"]
        if not content:
            return None, url, f"empty response content: {_resp_snippet(r)}"
        return content, url, None
    except Exception as e:
        return None, url, f"invalid response JSON ({type(e).__name__}: {e}): {_resp_snippet(r)}"


def _resp_snippet(r) -> str:
    try:
        return str(r.text)[:300]
    except Exception:
        try:
            return str(r.json())[:300]
        except Exception:
            return "<unreadable response body>"


def _enhance_with_meta(prompt: str, max_tokens: int | None = None, llm_config=None,
                       json_mode: bool = False) -> tuple[str | None, str | None, str | None, str | None]:
    """(text, provider, model, llm_error). One attempt at the exact model.

    Unconfigured -> (None, None, None, None) with state="unconfigured" (NOT an error).
    Configured failure -> logged [BAITLENS ERROR] + llm_error string (redacted).
    """
    cfg = _resolve_config(llm_config)
    if cfg is None:
        _set_last_meta(None, None, None, "unconfigured")
        return None, None, None, None
    prompt = _budget_prompt(prompt)
    provider, model = cfg["provider"], cfg["model"]
    ckey = _cache_key(provider, model, prompt, cfg.get("base", ""))
    cached = _cache_get(ckey)
    if cached is not None:
        _set_last_meta(provider, model, None, "ok")
        return cached, provider, model, None
    try:
        text, url, detail = _call_once(cfg, prompt, max_tokens, json_mode)
    except Exception as e:  # timeout / network / DNS
        msg = redact(
            f"{provider} model={model} POST {cfg['base']} failed: {type(e).__name__}: {e}",
            [cfg.get("key")])
        record_error("llm", msg)
        _set_last_meta(provider, model, msg, "error")
        return None, provider, model, msg
    if text:
        _cache_set(ckey, text)
        _set_last_meta(provider, model, None, "ok")
        return text, provider, model, None
    msg = redact(f"{provider} model={model} POST {url} -> {detail}", [cfg.get("key")])
    record_error("llm", msg)
    _set_last_meta(provider, model, msg, "error")
    return None, provider, model, msg


def enhance(prompt: str, max_tokens: int | None = None, llm_config=None, json_mode: bool = False) -> str | None:
    text, _, _, _ = _enhance_with_meta(prompt, max_tokens=max_tokens, llm_config=llm_config, json_mode=json_mode)
    return text


def _enhance_compat(prompt: str, max_tokens: int | None = None, llm_config=None, json_mode: bool = False):
    """Call enhance() tolerating legacy stubs with the old (prompt, max_tokens)
    signature. Returns (text, meta) where meta carries provider/model/error."""
    _set_last_meta(None, None, None, "unconfigured")
    try:
        text = enhance(prompt, max_tokens=max_tokens, llm_config=llm_config, json_mode=json_mode)
    except TypeError:
        text = enhance(prompt, max_tokens=max_tokens)
        meta = _get_last_meta()
        if meta["state"] == "unconfigured":
            meta = {"provider": None, "model": None, "error": None,
                    "state": "ok" if text else "error"}
        return text, meta
    return text, _get_last_meta()


def enhance_spoiler(headline: str, local_answer: str, llm_config=None) -> str:
    if not llm_enabled(llm_config):
        return local_answer
    out, _meta = _enhance_compat(
        f"Rewrite this clickbait spoiler as one crisp factual sentence answering the headline. Headline: {headline}\nEvidence: {local_answer}",
        llm_config=llm_config)
    return out.strip() if out else local_answer


def _parse_audit(raw: str | None) -> dict | None:
    if not raw:
        return None
    txt = raw.strip()
    if txt.startswith("```"):
        txt = txt.strip("`")
        if txt.lower().startswith("json"):
            txt = txt[4:]
        txt = txt.strip()
    try:
        d = json.loads(txt)
    except Exception:
        i, j = txt.find("{"), txt.rfind("}")
        if i < 0 or j <= i:
            return None
        try:
            d = json.loads(txt[i:j + 1])
        except Exception:
            return None
    if not isinstance(d, dict):
        return None
    reasoning = str(d.get("reasoning") or "").strip()
    polished = str(d.get("polished_spoiler") or "").strip()
    if not reasoning or not polished:
        return None
    contradictions = d.get("contradictions") or []
    if not isinstance(contradictions, list):
        contradictions = [str(contradictions)]
    neutral_titles_raw = d.get("neutral_titles") or []
    if isinstance(neutral_titles_raw, str):
        neutral_titles_raw = [neutral_titles_raw]
    if not isinstance(neutral_titles_raw, list):
        neutral_titles_raw = []
    neutral_titles = [str(t).strip() for t in neutral_titles_raw if str(t).strip()][:3]
    neutral_title = str(d.get("neutral_title") or "").strip()
    if not neutral_title and neutral_titles:
        neutral_title = neutral_titles[0]
    if neutral_title and neutral_title not in neutral_titles:
        neutral_titles = [neutral_title] + neutral_titles
    return {
        "promise": str(d.get("promise") or "").strip(),
        "delivery": str(d.get("delivery") or "").strip(),
        "reasoning": reasoning,
        "contradictions": [str(c).strip() for c in contradictions if str(c).strip()],
        "polished_spoiler": polished,
        "neutral_title": neutral_title,
        "neutral_titles": neutral_titles[:3],
    }


def build_ai_audit_detailed(title: str, verdict: str, risk_score, top_chunks, qa_spoiler,
                            visual_exaggeration_score=None, llm_config=None) -> tuple[dict | None, str | None]:
    """(audit|None, llm_error|None). Unconfigured -> (None, None). Configured
    failure (HTTP/network/invalid JSON) -> (None, redacted error), logged loud."""
    if not llm_enabled(llm_config):
        build_ai_audit._last_error = None
        build_ai_audit._last_state = "unconfigured"
        return None, None
    chunks_txt = ""
    for c in (top_chunks or []):
        chunks_txt += f"- {c if isinstance(c, str) else c.get('chunk', '')}\n"
    qa_txt = ""
    if isinstance(qa_spoiler, dict) and qa_spoiler.get("span"):
        qa_txt = f"Local QA spoiler: {qa_spoiler['span']} (confidence {qa_spoiler.get('confidence')})\n"
    prompt = (
        "You are BaitLens, a clickbait auditor. Compare the title's claims against the transcript evidence. "
        "Reply with ONLY a JSON object, no markdown, with keys: "
        "promise (1 sentence: what the title/thumbnail promises), "
        "delivery (1 sentence: what the transcript actually delivers), "
        "reasoning (exactly 2 sentences cross-modal fact-check), "
        "contradictions (list of specific exaggerated/unfulfilled claims, empty list if honest), "
        "polished_spoiler (one concise plain-English factual spoiler sentence), "
        "neutral_titles (list of exactly 3 factual non-clickbait rewrites of the title, most neutral first).\n"
        f"Title: {title}\nLocal verdict: {verdict} (risk {risk_score}/100)\n"
        f"Visual exaggeration score: {visual_exaggeration_score}\n{qa_txt}"
        f"Top transcript evidence:\n{chunks_txt or '(none)'}"
    )
    # 2500: thinking models (DeepSeek etc.) burn reasoning tokens against the
    # same budget — 900 truncates the JSON mid-string on live Go models.
    text, meta = _enhance_compat(prompt, max_tokens=2500, llm_config=llm_config, json_mode=True)
    audit = _parse_audit(text) if text else None
    if audit:
        build_ai_audit._last_error = None
        build_ai_audit._last_state = "ok"
        return audit, None
    err = meta.get("error")
    if not err:
        where = f"{meta.get('provider') or 'llm'} model={meta.get('model') or '?'}"
        snippet = re.sub(r"\s+", " ", str(text or ""))[:300]
        cfg = _resolve_config(llm_config)
        extra_sec = [cfg["key"]] if (cfg and cfg.get("key")) else None
        err = redact(f"ai_audit: {where} returned invalid JSON audit: {snippet}", extra_secrets=extra_sec)
        record_error("llm", err)  # single component: deduped with the llm_error mirror
    build_ai_audit._last_error = err
    build_ai_audit._last_state = "error"
    return None, err


def build_ai_audit(title: str, verdict: str, risk_score, top_chunks, qa_spoiler, visual_exaggeration_score=None, llm_config=None) -> dict | None:
    """Backward-compatible wrapper. Failure detail in build_ai_audit._last_error."""
    audit, _err = build_ai_audit_detailed(title, verdict, risk_score, top_chunks, qa_spoiler,
                                          visual_exaggeration_score, llm_config=llm_config)
    return audit


build_ai_audit._last_error = None
build_ai_audit._last_state = "unconfigured"


def _fmt_mmss(sec: float) -> str:
    sec = max(0, int(sec or 0))
    return f"{sec // 60:02d}:{sec % 60:02d}"


def answer_video_question(title: str, chunks, history, question: str, llm_config=None,
                          max_tokens: int = 2000) -> dict | None:
    """Grounded multi-turn Q&A over timestamped transcript chunks.

    Unconfigured -> None (routes run the configured local engine).
    Configured failure -> {"error": llm_error, ...} dict (NO silent local fallback).
    Success -> {answer, citations, provider_used, model_used}.
    """
    if not llm_enabled(llm_config):
        return None
    norm: list[dict] = []
    for c in (chunks or []):
        if isinstance(c, dict):
            text = str(c.get("text") or c.get("chunk") or "")
            start = c.get("start_sec", c.get("start", 0)) or 0
        else:
            text, start = str(c), 0
        if text.strip():
            norm.append({"text": text, "start_sec": float(start), "label": _fmt_mmss(float(start))})
    if not norm:
        return None
    hist_txt = ""
    for turn in (history or [])[-6:]:
        role = turn.get("role") if isinstance(turn, dict) else getattr(turn, "role", None)
        content = turn.get("content") if isinstance(turn, dict) else getattr(turn, "content", "")
        if role and content:
            hist_txt += f"{role}: {content}\n"
    chunks_txt = "\n".join(f"[{c['label']}] {c['text']}" for c in norm)
    prompt = (
        "You are BaitLens answering questions about a YouTube video using ONLY the timestamped transcript excerpts below. "
        "Never invent facts outside the transcript. Cite evidence inline as [MM:SS] using the exact labels shown. "
        "Answer concisely in 1-3 sentences.\n\n"
        f"Video title: {title}\n"
        + (f"Conversation so far:\n{hist_txt}\n" if hist_txt else "")
        + f"Transcript excerpts:\n{chunks_txt}\n\nQuestion: {question}"
    )
    prompt = _budget_prompt(prompt)
    text, provider, model, err = _enhance_with_meta(prompt, max_tokens=max_tokens, llm_config=llm_config)
    if not text:
        return {"answer": "", "citations": [], "provider_used": provider,
                "model_used": model, "error": err or "llm_error"}
    by_label = {c["label"]: c for c in norm}
    citations: list[dict] = []
    seen: set[str] = set()
    for label in re.findall(r"\[(\d{1,3}:\d{2})\]", text):
        c = by_label.get(label)
        if c and label not in seen:
            seen.add(label)
            citations.append({"timestamp_sec": int(c["start_sec"]), "label": label,
                              "excerpt": c["text"][:200]})
    if not citations:
        c = norm[0]
        citations = [{"timestamp_sec": int(c["start_sec"]), "label": c["label"],
                      "excerpt": c["text"][:200]}]
    return {"answer": text.strip(), "citations": citations,
            "provider_used": provider, "model_used": model}
