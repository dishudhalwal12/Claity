from __future__ import annotations
import time
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .db import init_db, SessionLocal, ScanRecord
from .api.routes import router, _save
from .services.scanner import scan_headline

from contextlib import asynccontextmanager
@asynccontextmanager
async def lifespan(app):
    seed_db()
    yield

app = FastAPI(title="BaitLens API", version="1.0.0", description="Clickbait Detection, Spoiling & Media Integrity Platform", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=False, allow_methods=["*"], allow_headers=["*"])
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

@app.get("/health")
def health(): return {"status":"ok","service":"BaitLens","time":time.time()}
