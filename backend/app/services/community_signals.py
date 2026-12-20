"""Free public community signals: community branding, timeline segments, channel RSS.

Every call is strictly optional (2.5s timeout, any failure -> None, never
fails a scan), cached 1 hour per video/channel (24h for handle->channelId
resolution). All network access is SSRF-checked to youtube.com /
sponsor.ajay.app hosts only.
"""
from __future__ import annotations
import hashlib, json, re, time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
import httpx
from ..transparency import record_error, log_info, current_errors, run_with_errors

_TIMEOUT = 2.5
# Public lookup APIs (factual endpoints only).
COMMUNITY_BRANDING_API_URL = "https://sponsor.ajay.app/api/branding"
TIMELINE_SEGMENTS_API_URL = "https://sponsor.ajay.app/api/skipSegments"
_CACHE_TTL = 3600
_HANDLE_TTL = 24 * 3600
_community_branding_cache: dict = {}
_timeline_segments_cache: dict = {}
_channel_cache: dict = {}
_handle_cache: dict = {}


def _cache_get(cache: dict, key: str):
    hit = cache.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    cache.pop(key, None)
    return None


def _cache_set(cache: dict, key: str, value, ttl: int = _CACHE_TTL) -> None:
    cache[key] = (time.monotonic() + ttl, value)


def clear_community_caches() -> None:
    _community_branding_cache.clear(); _timeline_segments_cache.clear(); _channel_cache.clear(); _handle_cache.clear()


def _cosine(a: str, b: str) -> float:
    # SBERT failures in full propagate (already recorded loudly by
    # semantic_aligner); lite uses TF-IDF as its configured engine.
    from ..ml.semantic_aligner import embed_texts, tfidf_cosine
    emb = embed_texts([a, b])
    if emb is not None:
        return float(emb[0] @ emb[1])
    return tfidf_cosine(a, b)


# ---------------- Community branding ----------------

def fetch_community_branding(video_id: str, original_title: str = "") -> dict | None:
    if not video_id:
        return None
    hit = _cache_get(_community_branding_cache, video_id)
    if hit is not None:
        return hit
    result = None
    try:
        r = httpx.get(COMMUNITY_BRANDING_API_URL,
                      params={"videoID": video_id}, timeout=_TIMEOUT)
        if r.status_code != 200:
            record_error("community_branding", f"Community branding HTTP {r.status_code} for {video_id}")
        if r.status_code == 200:
            data = r.json()
            items = data.get("titles") or [] if isinstance(data, dict) else []
            best = None
            for item in items:
                if not isinstance(item, dict) or item.get("original"):
                    continue
                title = str(item.get("title") or "").strip()
                if title.startswith(">"):
                    title = title[1:].strip()
                if not title:
                    continue
                votes = item.get("votes") or 0
                try:
                    votes = int(votes)
                except Exception:
                    votes = 0
                if best is None or votes > best[1]:
                    best = (title, votes)
            if best:
                drift = round((1.0 - _cosine(original_title or "", best[0])) * 100)
                result = {"community_title": best[0], "votes": best[1],
                          "title_drift_score": max(0, min(100, drift))}
    except Exception as e:
        record_error("community_branding", f"Community branding failed for {video_id}: {type(e).__name__}: {e}")
        result = None
    if result is not None:
        _cache_set(_community_branding_cache, video_id, result)
    return result


# ---------------- Timeline segments ----------------

_SB_CATEGORIES = ["sponsor", "intro", "outro", "selfpromo", "filler", "poi_highlight"]
_SB_NONCONTENT = {"sponsor", "intro", "outro", "selfpromo", "filler"}


def fetch_timeline_segments(video_id: str, duration_sec: float | None = None) -> dict | None:
    if not video_id:
        return None
    hit = _cache_get(_timeline_segments_cache, video_id)
    if hit is not None:
        return _with_pct(dict(hit), duration_sec)
    result = None
    try:
        prefix = hashlib.sha256(video_id.encode()).hexdigest()[:4]
        r = httpx.get(f"{TIMELINE_SEGMENTS_API_URL}/{prefix}",
                      params={"categories": json.dumps(_SB_CATEGORIES)}, timeout=_TIMEOUT)
        if r.status_code not in (200, 404):  # 404 = legitimately no segments
            record_error("timeline_segments", f"Timeline segments HTTP {r.status_code} for {video_id}")
        if r.status_code == 200:
            data = r.json()
            segments = []
            for item in data if isinstance(data, list) else []:
                if not isinstance(item, dict) or item.get("videoID") != video_id:
                    continue
                seg = item.get("segment") or []
                if len(seg) < 2:
                    continue
                segments.append({
                    "category": str(item.get("category") or ""),
                    "start": round(float(seg[0]), 3),
                    "end": round(float(seg[1]), 3),
                    "action_type": str(item.get("actionType") or item.get("action_type") or ""),
                })
            segments.sort(key=lambda s: s["start"])
            non_content = round(sum(s["end"] - s["start"] for s in segments if s["category"] in _SB_NONCONTENT), 2)
            highlight = next((s for s in segments if s["category"] == "poi_highlight"), None)
            result = {
                "segments": segments,
                "non_content_seconds": non_content,
                "non_content_pct": None,
                "highlight_sec": highlight["start"] if highlight else None,
                "highlight_url": (f"https://youtu.be/{video_id}?t={int(highlight['start'])}" if highlight else None),
            }
    except Exception as e:
        record_error("timeline_segments", f"Timeline segments lookup failed for {video_id}: {type(e).__name__}: {e}")
        result = None
    if result is not None:
        _cache_set(_timeline_segments_cache, video_id, result)
        return _with_pct(dict(result), duration_sec)
    return None


def _with_pct(result: dict, duration_sec: float | None) -> dict:
    if duration_sec:
        result["non_content_pct"] = round(result["non_content_seconds"] * 100.0 / float(duration_sec), 1)
    return result


# ---------------- Channel track record ----------------

YOUTUBE_RSS_URL = "https://www.youtube.com/feeds/videos.xml"
_MAX_RSS_BYTES = 2_000_000
_EXTERNAL_ID_RES = [
    re.compile(r'"externalId"\s*:\s*"(UC[\w-]+)"'),
    re.compile(r'"channelId"\s*:\s*"(UC[\w-]+)"'),
    re.compile(r"channel/(UC[\w-]+)"),
]


def _fetch_handle_html(url: str) -> str | None:
    """Streamed, size-capped fetch with manual redirect validation; every hop
    must stay on youtube.com."""
    try:
        from urllib.parse import urljoin, urlparse
        current = url
        with httpx.Client(timeout=_TIMEOUT, follow_redirects=False,
                          headers={"User-Agent": "BaitLens/1.0 (+research; headline integrity)"}) as client:
            for _hop in range(5):
                parsed = urlparse(current)
                host = (parsed.hostname or "").lower()
                if parsed.scheme != "https" or host not in {"youtube.com", "www.youtube.com", "m.youtube.com"}:
                    record_error("channel_rss", f"channel handle host rejected: {host} ({current})")
                    return None
                with client.stream("GET", current) as resp:
                    if resp.status_code in (301, 302, 303, 307, 308):
                        loc = resp.headers.get("location")
                        if not loc:
                            record_error("channel_rss", f"channel handle redirect without Location: {current}")
                            return None
                        current = urljoin(current, loc)
                        continue
                    if resp.status_code >= 400:
                        record_error("channel_rss", f"channel handle page HTTP {resp.status_code}: {current}")
                        return None
                    final_host = getattr(getattr(resp, "url", None), "host", None)
                    if final_host and str(final_host).lower() not in {"youtube.com", "www.youtube.com", "m.youtube.com"}:
                        record_error("channel_rss", f"channel handle final host rejected: {final_host} ({current})")
                        return None
                    chunks, total = [], 0
                    for chunk in resp.iter_bytes():
                        total += len(chunk)
                        if total > 1_500_000:
                            chunks.append(chunk[: max(0, 1_500_000 - (total - len(chunk)))])
                            break
                        chunks.append(chunk)
                    return b"".join(chunks).decode("utf-8", "ignore") or None
        record_error("channel_rss", f"channel handle exceeded max redirects: {url}")
        return None
    except Exception as e:
        record_error("channel_rss", f"channel handle fetch failed ({url}): {type(e).__name__}: {e}")
        return None


def resolve_channel_id(author_url: str) -> str | None:
    """author_url (/channel/UC…, /@handle, /c/…, /user/…) -> UC… id or None."""
    if not author_url:
        return None
    try:
        from urllib.parse import urlparse
        parsed = urlparse(str(author_url))
        host = (parsed.hostname or "").lower()
        if host not in {"youtube.com", "www.youtube.com", "m.youtube.com"}:
            return None
        path = parsed.path or ""
        m = re.match(r"^/channel/(UC[\w-]+)/?$", path)
        if m:
            return m.group(1)
        if not re.match(r"^/(@[\w.\-]+|c/[\w.\-]+|user/[\w.\-]+)/?$", path):
            return None
        hit = _cache_get(_handle_cache, path)
        if hit:
            return hit
        html = _fetch_handle_html(f"https://www.youtube.com{path}")
        if not html:
            return None
        for rx in _EXTERNAL_ID_RES:
            m = rx.search(html)
            if m:
                _cache_set(_handle_cache, path, m.group(1), ttl=_HANDLE_TTL)
                return m.group(1)
        return None
    except Exception as e:
        record_error("channel_rss", f"channel id resolution failed for {author_url}: {type(e).__name__}: {e}")
        return None


def fetch_channel_track_record(video_id: str, author_url: str = "", channel_name: str = "") -> dict | None:
    channel_id = resolve_channel_id(author_url)
    if not channel_id:
        return None
    hit = _cache_get(_channel_cache, channel_id)
    if hit is not None:
        return hit
    result = None
    try:
        r = httpx.get(YOUTUBE_RSS_URL,
                      params={"channel_id": channel_id}, timeout=_TIMEOUT)
        if r.status_code != 200:
            record_error("channel_rss", f"YouTube RSS HTTP {r.status_code} for channel {channel_id}")
        if r.status_code == 200 and r.text:
            titles = _parse_rss_titles(r.text)[:12]
            if titles:
                try:
                    from ..ml.predictor import predict_batch
                    scored = predict_batch(titles)
                except Exception as e:
                    # No fake zero-risk rows: scoring failure voids the record.
                    record_error("channel_rss", f"RSS title scoring failed for channel {channel_id}: {type(e).__name__}: {e}")
                    return None
                recent = [{"title": t, "risk_score": (scored[i]["risk_score"] if i < len(scored) else 0),
                           "verdict": (scored[i]["verdict"] if i < len(scored) else "Legitimate")}
                          for i, t in enumerate(titles)]
                result = {
                    "channel_name": channel_name or "",
                    "sample_size": len(recent),
                    "clickbait_count": sum(1 for x in recent if x["verdict"] == "Clickbait"),
                    "avg_risk_score": round(sum(x["risk_score"] for x in recent) / len(recent), 1) if recent else 0.0,
                    "recent_titles": recent,
                }
    except Exception as e:
        record_error("channel_rss", f"channel track record failed for {channel_id}: {type(e).__name__}: {e}")
        result = None
    if result is not None:
        _cache_set(_channel_cache, channel_id, result)
    return result


def _parse_rss_titles(xml_text: str) -> list[str]:
    titles: list[str] = []
    if not xml_text or len(xml_text) > _MAX_RSS_BYTES or "<!DOCTYPE" in xml_text.upper() or "<!ENTITY" in xml_text.upper():
        return titles
    try:
        root = ET.fromstring(xml_text)
        for entry in root.iter():
            if entry.tag.rsplit("}", 1)[-1] != "entry":
                continue
            for child in entry:
                if child.tag.rsplit("}", 1)[-1] == "title" and child.text and child.text.strip():
                    titles.append(child.text.strip())
                    break
    except ET.ParseError as e:
        record_error("channel_rss", f"RSS XML parse failed: {e}")
        return []
    return titles


def _signals_enabled() -> bool:
    import os
    return os.getenv("BAITLENS_COMMUNITY_SIGNALS", "true").strip().lower() not in {"0", "false", "no", "off"}


def gather_community_signals(video_id: str, title: str = "", author_url: str = "",
                             channel_name: str = "", duration_sec: float | None = None) -> dict:
    """Run all three lookups concurrently; each independently optional."""
    out = {"community_branding": None, "timeline_segments": None, "channel_track_record": None}
    if not video_id or not _signals_enabled():
        return out
    try:
        with ThreadPoolExecutor(max_workers=3) as ex:
            # run_with_errors propagates the request errors-collector contextvar
            # into worker threads so their loud failures land in errors[].
            f_de = ex.submit(run_with_errors, fetch_community_branding, video_id, title)
            f_sb = ex.submit(run_with_errors, fetch_timeline_segments, video_id, duration_sec)
            f_ch = ex.submit(run_with_errors, fetch_channel_track_record, video_id, author_url, channel_name)
            for key, fut in (("community_branding", f_de), ("timeline_segments", f_sb), ("channel_track_record", f_ch)):
                try:
                    out[key] = fut.result(timeout=5)
                except Exception as e:
                    out[key] = None
                    errs = current_errors() or []
                    if not any(en.get("component") == key for en in errs):
                        record_error(key, f"{key} lookup crashed: {type(e).__name__}: {e}")
    except Exception as e:
        record_error("community_signals", f"signal gather crashed: {type(e).__name__}: {e}")
        return {"community_branding": None, "timeline_segments": None, "channel_track_record": None}
    return out
