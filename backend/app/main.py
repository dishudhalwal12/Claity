from __future__ import annotations
import time
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .db import init_db, SessionLocal, ScanRecord
from .api.routes import router, _save
from .services.scanner import scan_headline
from .transparency import configure_logging, current_errors, redact
from fastapi import Request
from fastapi.responses import JSONResponse

configure_logging()

from contextlib import asynccontextmanager
@asynccontextmanager
async def lifespan(app):
    seed_db()
    # Optional full-profile preload (default off; models otherwise lazy-load).
    import os as _os
    if _os.getenv("BAITLENS_PRELOAD_MODELS", "").strip().lower() in {"1", "true", "yes", "on"}:
        try:
            from .ml.model_profile import is_full
            if is_full():
                from .ml.transformer_classifier import available as _tc_available
                from .ml.semantic_aligner import available as _sa_available
                _tc_available(); _sa_available()
        except Exception:
            pass
    yield

app = FastAPI(title="BaitLens API", version="1.0.0", description="Clickbait Detection, Spoiling & Media Integrity Platform", lifespan=lifespan)
# allow_private_network: Android WebView (Chrome) preflights from its
# http://localhost origin to a LAN backend carry
# Access-Control-Request-Private-Network; Starlette rejects those with 400
# unless this is enabled.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=False, allow_methods=["*"], allow_headers=["*"], allow_private_network=True)
app.include_router(router)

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
    """Phase 5 additive health for the Chrome extension Test Connection button:
    model profile + whether a server-side LLM is configured (bool only)."""
    from .ml.model_profile import get_profile
    from .services.llm_enhancer import llm_enabled
    return {"status":"ok","service":"BaitLens","time":time.time(),
            "model_profile": get_profile(), "server_llm_enabled": bool(llm_enabled())}
