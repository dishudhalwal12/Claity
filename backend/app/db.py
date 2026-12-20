from __future__ import annotations
import os
from pathlib import Path
from sqlalchemy import create_engine, JSON, Float, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, sessionmaker, Mapped, mapped_column
from datetime import datetime, timezone

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{Path(__file__).resolve().parents[1]/'baitlens.db'}")
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)

if DATABASE_URL.startswith("sqlite"):
    from sqlalchemy import event as _sa_event

    @_sa_event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_connection, _record):
        # WAL + busy timeout: concurrent writers wait instead of raising
        # "database is locked" (QA sweep Suite 1 fix).
        cur = dbapi_connection.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA busy_timeout=5000")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.close()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

class Base(DeclarativeBase): pass

class ScanRecord(Base):
    __tablename__ = "scans"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    headline: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(String(255), default="")
    channel: Mapped[str] = mapped_column(String(32), default="news", index=True)  # news|youtube|social|batch
    risk_score: Mapped[int] = mapped_column(Integer, nullable=False)
    verdict: Mapped[str] = mapped_column(String(32), default="")
    probability: Mapped[float] = mapped_column(Float, default=0.0)
    baitness: Mapped[float] = mapped_column(Float, default=0.0)
    curiosity_gap: Mapped[float] = mapped_column(Float, default=0.0)
    sensationalism: Mapped[float] = mapped_column(Float, default=0.0)
    informativeness: Mapped[float] = mapped_column(Float, default=0.0)
    tactic: Mapped[str] = mapped_column(String(120), default="")
    model_name: Mapped[str] = mapped_column(String(120), default="")
    latency_ms: Mapped[float] = mapped_column(Float, default=0.0)
    extra: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(default=lambda: datetime.now(timezone.utc))


class UserSavedScan(Base):
    __tablename__ = "user_saved_scans"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    scan_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    collection: Mapped[str] = mapped_column(String(64), default="Watch Later", index=True)
    headline: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(String(255), default="")
    channel: Mapped[str] = mapped_column(String(32), default="youtube")
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    verdict: Mapped[str] = mapped_column(String(32), default="")
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(default=lambda: datetime.now(timezone.utc))

def init_db() -> None:
    Base.metadata.create_all(bind=engine)

def get_session():
    db = SessionLocal()
    try: yield db
    finally: db.close()
