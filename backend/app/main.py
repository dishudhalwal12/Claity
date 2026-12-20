from __future__ import annotations
import os
import time
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from .db import init_db, SessionLocal, ScanRecord
from .api.routes import router, _save
from .api.me_routes import me_router
from .services.auth import auth_enabled
from .schemas import LLMTestRequest
from .services.scanner import scan_headline
from .transparency import configure_logging, current_errors, record_error, redact

configure_logging()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    seed_db()
    # Optional full-profile preload (default off; models otherwise lazy-load).
    if os.getenv("BAITLENS_PRELOAD_MODELS", "").strip().lower() in {"1", "true", "yes", "on"}:
        try:
            from .ml.model_profile import is_full
            if is_full():
                from .ml.transformer_classifier import available as _tc_available
                from .ml.semantic_aligner import available as _sa_available
                _tc_available()
                _sa_available()
        except Exception as e:
            record_error("preload", f"Optional model preload failed: {type(e).__name__}: {e}")
    yield

app = FastAPI(title="BaitLens API", version="1.0.0", description="Clickbait Detection, Spoiling & Media Integrity Platform", lifespan=lifespan)
# allow_private_network: Android WebView (Chrome) preflights from its
# http://localhost origin to a LAN backend carry
# Access-Control-Request-Private-Network; Starlette rejects those with 400
# unless this is enabled.
_cors_raw = (os.getenv("CORS_ALLOWED_ORIGINS") or "").strip()
_cors_origins = [o.strip() for o in _cors_raw.split(",") if o.strip()] if _cors_raw else ["*"]
app.add_middleware(CORSMiddleware, allow_origins=_cors_origins, allow_credentials=False, allow_methods=["*"], allow_headers=["*"], allow_private_network=True)
app.include_router(router)
app.include_router(me_router)

SEED = [
 ("You Won't Believe What This Teacher Did in Class — Number 3 Will Shock You!!!","news","Demo News"),
 ("City council approves metro extension in 14-to-3 vote, officials say","news","City Wire"),
 ("Doctors Hate Him! Local Man Discovers One Weird Trick for Instant Weight Loss","social","Social Feed"),
 ("Researchers at Amity University publish study on sleep and memory in 400 participants","news","Science Desk"),
 ("7 Ways to Improve Your Morning Routine Experts Don't Want You to Know","social","Social Feed"),
 ("I Tried a Viral Dance Challenge for 30 Days — It Went Horribly Wrong","youtube","YouTube"),
 ("WHO releases updated guidelines on childhood vaccination, health officials confirm","news","Health Desk"),
 ("What Happened Next at This Wedding Left Everyone Speechless...","social","Social Feed"),
 ("TechNova Industries reports quarterly revenue of $1,500 million, up 18% year on year","news","Finance Desk"),
 ("Arsenal defeats Liverpool 2–1 in league match on Saturday","news","Sports Desk"),
 ("BREAKING: Unbelievable Secret About Your Credit Score Doctors Hate!!!","social","Social Feed"),
 ("Parliament passes education bill after 12 hours of debate; vote 210 to 96","news","Policy Desk"),
]

def seed_db():
    init_db()
    db=SessionLocal()
    try:
        if db.query(ScanRecord).count()==0:
            for h,ch,src in SEED:
                r=scan_headline(h,None,None)
                _save(db,r,h,src,ch,{})
    finally: db.close()

@app.exception_handler(RuntimeError)
async def _baitlens_component_error_handler(request: Request, exc: RuntimeError):
    """No-fallback transparency: loud component failures (missing bundle,
    RoBERTa/SBERT unavailable in full, ...) surface as HTTP 503 JSON carrying
    the exact error + collected errors[] — never a silent substitute score."""
    msg = str(exc)
    if not msg.startswith("[BAITLENS ERROR]"):
        raise exc
    return JSONResponse(status_code=503, content={
        "detail": redact(msg),
        "errors": list(current_errors() or [{"component": "core", "error": redact(msg)}]),
        "llm_error": None,
    })

@app.get("/health")
def health(): return {"status":"ok","service":"BaitLens","time":time.time()}

@app.get("/api/health")
def health_api():
    """Health endpoint for web/extension/APK status pill: model profile +
    boolean flags for optional server LLM and Firebase Auth verification."""
    from .ml.model_profile import get_profile
    from .services.llm_enhancer import active_provider_model, configured_providers, llm_enabled
    active_provider, active_model = active_provider_model()
    return {
        "status": "ok",
        "service": "BaitLens",
        "time": time.time(),
        "model_profile": get_profile(),
        "server_llm_enabled": bool(llm_enabled()),
        "auth_enabled": bool(auth_enabled()),
        "configured_providers": configured_providers(),
        "active_provider": active_provider,
        "active_model": active_model,
    }


@app.post("/api/llm/test")
def llm_test(req: LLMTestRequest):
    """One-shot provider connectivity check for the Analyzer drawer.

    Uses the exact resolved provider+model (per-request override or server
    env). Keys are never echoed; failures return a single redacted error.
    """
    from .services.llm_enhancer import _enhance_with_meta
    text, provider, model, err = _enhance_with_meta(
        "Reply with OK.", max_tokens=8, llm_config=req.llm_config)
    return {
        "ok": bool(text),
        "configured": provider is not None,
        "provider": provider,
        "model": model,
        "error": err,
    }
