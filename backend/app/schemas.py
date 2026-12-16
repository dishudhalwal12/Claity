from pydantic import BaseModel, Field
from typing import Optional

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

class YouTubeRequest(BaseModel):
    url: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = ""
    transcript: Optional[str] = ""
    thumbnail_base64: Optional[str] = None
    channel: str = "youtube"
