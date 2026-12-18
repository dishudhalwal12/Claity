from pydantic import BaseModel, Field, field_validator
from typing import Literal, Optional
import ipaddress
from urllib.parse import urlparse


def _host_is_private_or_metadata(host: str) -> bool:
    """True for private/link-local/loopback/reserved IPs and cloud-metadata hosts."""
    h = (host or "").strip().lower().strip("[]")
    if not h or h == "metadata.google.internal" or h.endswith((".internal", ".local")):
        return True
    try:
        ip = ipaddress.ip_address(h)
    except ValueError:
        return False
    return bool(ip.is_private or ip.is_link_local or ip.is_loopback
                or ip.is_reserved or ip.is_multicast or ip.is_unspecified)


class LLMConfig(BaseModel):
    """Optional per-request LLM override (extension user key). NEVER persisted/logged."""
    provider: Optional[Literal["auto", "google_ai_studio", "opencode_go",
                               "opencode_console", "openai_compat"]] = None
    api_key: Optional[str] = Field(default=None, max_length=256)
    model: Optional[str] = Field(default=None, max_length=128)
    base_url: Optional[str] = Field(default=None, max_length=256)
    tier: Optional[Literal["free", "paid"]] = "free"

    @field_validator("api_key", "model", mode="before")
    @classmethod
    def _blank_to_none(cls, v):
        if isinstance(v, str):
            return v.strip() or None
        return v

    @field_validator("base_url", mode="before")
    @classmethod
    def _ssrf_check(cls, v):
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        u = str(v).strip()
        parsed = urlparse(u)
        host = (parsed.hostname or "").lower()
        if parsed.scheme == "http":
            if host not in {"localhost", "127.0.0.1", "::1"}:
                raise ValueError("http base_url only allowed for localhost/127.0.0.1 (SSRF guard)")
        elif parsed.scheme == "https":
            if not host or _host_is_private_or_metadata(host):
                raise ValueError("base_url host is private/link-local/metadata (SSRF guard)")
        else:
            raise ValueError("base_url must be https:// or http://localhost")
        return u.rstrip("/")


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = ""

    @field_validator("content", mode="before")
    @classmethod
    def _truncate_content(cls, v):
        return str(v)[:600] if v is not None else ""


class ScanTextRequest(BaseModel):
    headline: str = Field(..., min_length=3, max_length=600)
    body: Optional[str] = None
    source: Optional[str] = ""
    channel: str = "news"
    model_name: Optional[str] = None


class ScanUrlRequest(BaseModel):
    url: str
    channel: str = "news"


class SpoilerRequest(BaseModel):
    headline: Optional[str] = None
    body: Optional[str] = None
    url: Optional[str] = None


class AskRequest(BaseModel):
    video_id: Optional[str] = None
    url: Optional[str] = None
    question: str = Field(..., min_length=1, max_length=500)
    history: list[ChatTurn] = Field(default_factory=list)
    llm_config: Optional[LLMConfig] = None
    # Browser-extracted caption segments [{text, start, duration}] from the
    # Chrome extension page bridge (skips server transcript fetch entirely).
    transcript_segments: Optional[list[dict]] = None
    description: Optional[str] = None

    @field_validator("history", mode="before")
    @classmethod
    def _truncate_history(cls, v):
        if isinstance(v, (list, tuple)):
            return list(v)[-8:]
        return v


class YouTubeRequest(BaseModel):
    url: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = ""
    transcript: Optional[str] = ""
    thumbnail_base64: Optional[str] = None
    channel: str = "youtube"
    llm_config: Optional[LLMConfig] = None
    transcript_segments: Optional[list[dict]] = None
    # True full duration from the browser bridge (lengthSeconds); never
    # derived from a truncated Whisper clip.
    video_duration_sec: Optional[float] = None
    force_whisper: bool = False


class FeedItem(BaseModel):
    video_id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=600)


class FeedScanRequest(BaseModel):
    items: list[FeedItem] = Field(..., max_length=30)
