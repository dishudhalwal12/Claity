"""Pydantic v2 request and response schemas for the BaitLens API."""
from __future__ import annotations

from typing import Literal, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator

from .services.url_analyzer import assert_url_allowed

ChannelType = Literal["news", "youtube", "social", "batch"]
CollectionType = Literal["Watch Later", "Flagged Bait", "Research Corpus", "Verified Good"]


class LLMConfig(BaseModel):
    """Optional per-request LLM override (extension user key). NEVER persisted/logged."""

    provider: Optional[
        Literal[
            "auto",
            "google_ai_studio",
            "opencode_go",
            "opencode_console",
            "openai_compat",
            "openrouter",
            "groq",
        ]
    ] = None
    api_key: Optional[str] = Field(default=None, max_length=256)
    model: Optional[str] = Field(default=None, max_length=128)
    base_url: Optional[str] = Field(default=None, max_length=256)
    tier: Optional[Literal["free", "paid"]] = "free"

    @field_validator("api_key", "model", mode="before")
    @classmethod
    def _blank_to_none(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip() or None
        return v

    @field_validator("base_url", mode="before")
    @classmethod
    def _ssrf_check(cls, v: object) -> str | None:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        u = str(v).strip()
        parsed = urlparse(u)
        host = (parsed.hostname or "").lower().strip("[]")
        if parsed.scheme == "http":
            if host not in {"localhost", "127.0.0.1", "::1"}:
                raise ValueError("http base_url only allowed for localhost/127.0.0.1 (SSRF guard)")
            return u.rstrip("/")
        if parsed.scheme == "https":
            try:
                assert_url_allowed(u, allow_localhost=False)
            except ValueError as e:
                raise ValueError(f"base_url host blocked (SSRF guard): {e}") from e
            return u.rstrip("/")
        raise ValueError("base_url must be https:// or http://localhost")


class LLMTestRequest(BaseModel):
    llm_config: Optional[LLMConfig] = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = ""

    @field_validator("content", mode="before")
    @classmethod
    def _truncate_content(cls, v: object) -> str:
        return str(v)[:600] if v is not None else ""


class ScanTextRequest(BaseModel):
    headline: str = Field(..., min_length=3, max_length=600)
    body: Optional[str] = Field(default=None, max_length=100_000)
    source: Optional[str] = Field(default="", max_length=255)
    channel: ChannelType = "news"
    model_name: Optional[str] = Field(default=None, max_length=120)


class ScanUrlRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=2048)
    channel: ChannelType = "news"


class SpoilerRequest(BaseModel):
    headline: Optional[str] = Field(default=None, max_length=600)
    body: Optional[str] = Field(default=None, max_length=100_000)
    url: Optional[str] = Field(default=None, max_length=2048)


class AskRequest(BaseModel):
    video_id: Optional[str] = Field(default=None, max_length=64)
    url: Optional[str] = Field(default=None, max_length=2048)
    question: str = Field(..., min_length=1, max_length=500)
    history: list[ChatTurn] = Field(default_factory=list)
    llm_config: Optional[LLMConfig] = None
    # Browser-extracted caption segments [{text, start, duration}] from the
    # Chrome extension page bridge (skips server transcript fetch entirely).
    transcript_segments: Optional[list[dict]] = Field(default=None, max_length=10_000)
    description: Optional[str] = Field(default=None, max_length=20_000)

    @field_validator("history", mode="before")
    @classmethod
    def _truncate_history(cls, v: object) -> object:
        if isinstance(v, (list, tuple)):
            return list(v)[-8:]
        return v


class YouTubeRequest(BaseModel):
    url: Optional[str] = Field(default=None, max_length=2048)
    title: Optional[str] = Field(default=None, max_length=600)
    description: Optional[str] = Field(default="", max_length=20_000)
    transcript: Optional[str] = Field(default="", max_length=250_000)
    thumbnail_base64: Optional[str] = Field(default=None, max_length=12_000_000)
    channel: ChannelType = "youtube"
    llm_config: Optional[LLMConfig] = None
    transcript_segments: Optional[list[dict]] = Field(default=None, max_length=10_000)
    # True full duration from the browser bridge (lengthSeconds); never
    # derived from a truncated Whisper clip.
    video_duration_sec: Optional[float] = Field(default=None, ge=0.0, le=86400.0)
    force_whisper: bool = False


class FeedItem(BaseModel):
    video_id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=600)


class FeedScanRequest(BaseModel):
    items: list[FeedItem] = Field(..., max_length=30)


class ChannelVideoItem(BaseModel):
    id: int
    headline: str
    source: str
    risk_score: int
    verdict: str
    ai_slop_score_10: Optional[float] = None
    evidence_status: Optional[str] = None
    created_at: str


class ChannelSummaryItem(BaseModel):
    channel_name: str
    channel_url: Optional[str] = None
    videos_scanned: int
    avg_risk_score: float
    clickbait_count: int
    clickbait_rate: float
    avg_slop_score: Optional[float] = None
    credibility_grade: Literal["A", "B", "C", "D", "F"]
    last_scanned_at: str
    recent_videos: list[ChannelVideoItem] = Field(default_factory=list)


class ChannelsSummaryResponse(BaseModel):
    channels: list[ChannelSummaryItem]
    total_channels: int
    total_videos: int
    grading_formula: str


class SaveScanRequest(BaseModel):
    scan_id: Optional[int] = None
    collection: CollectionType = "Watch Later"
    headline: str = Field(..., min_length=1, max_length=600)
    source: str = Field(default="", max_length=255)
    channel: ChannelType = "youtube"
    risk_score: int = Field(default=0, ge=0, le=100)
    verdict: str = Field(default="", max_length=64)
    payload: dict = Field(default_factory=dict)


class SavedScanItem(BaseModel):
    id: int
    scan_id: Optional[int] = None
    collection: str
    headline: str
    source: str
    channel: str
    risk_score: int
    verdict: str
    payload: dict = Field(default_factory=dict)
    created_at: str


class SavedScansResponse(BaseModel):
    items: list[SavedScanItem]
    total: int
