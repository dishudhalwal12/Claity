"""YouTube URL ingest + Pillow thumbnail heuristics + multimodal score.

Phase 2 ingest: oEmbed metadata, server-side thumbnail byte download
(canonical i.ytimg.com URL, host-validated), and best-effort caption
fetch via youtube-transcript-api. All upstream failures degrade to
empty visual / unavailable transcript instead of failing the scan.
"""
from __future__ import annotations
import io, os, re, shutil, subprocess, sys, tempfile, time
from urllib.parse import urljoin, urlparse
import httpx
import numpy as np
from PIL import Image, ImageStat
from ..transparency import record_error, log_info

MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 40_000_000
TRANSCRIPT_MAX_CHARS = 15_000
OEMBED_URL = "https://www.youtube.com/oembed"
YOUTUBE_WATCH_URL = "https://www.youtube.com/watch"
YTIMG_BASE = "https://i.ytimg.com/vi"
_VIDEO_ID_RE = re.compile(r"^[\w-]{6,20}$")
_CACHE_TTL_SECONDS = 3600
_oembed_cache: dict = {}
_transcript_cache: dict = {}
_segments_cache: dict = {}
_visual_cache: dict = {}

def _cache_get(cache: dict, key: str):
    hit = cache.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    cache.pop(key, None)
    return None

def _cache_set(cache: dict, key: str, value) -> None:
    cache[key] = (time.monotonic() + _CACHE_TTL_SECONDS, value)

def clear_yt_caches() -> None:
    _oembed_cache.clear(); _transcript_cache.clear(); _segments_cache.clear(); _visual_cache.clear()

YT_RE = re.compile(r"(?:youtube\.com/(?:watch\?v=|shorts/|embed/|live/)|youtu\.be/)([\w-]{6,20})")

def extract_video_id(url: str) -> str | None:
    if not url: return None
    m=YT_RE.search(url); return m.group(1) if m else None

def fetch_oembed(video_id: str) -> dict:
    try:
        r=httpx.get(OEMBED_URL, params={"url":f"{YOUTUBE_WATCH_URL}?v={video_id}","format":"json"}, timeout=3)
        r.raise_for_status(); d=r.json()
        return {"title":d.get("title",""),"author":d.get("author_name",""),"author_url":d.get("author_url",""),"thumbnail_url":d.get("thumbnail_url","")}
    except Exception as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        record_error("oembed", f"YouTube oEmbed failed for {video_id} (HTTP {status}): {type(e).__name__}: {e}")
        return {"title":"","author":"","author_url":"","thumbnail_url":f"{YTIMG_BASE}/{video_id}/hqdefault.jpg"}

def fetch_oembed_cached(video_id: str) -> dict:
    hit = _cache_get(_oembed_cache, video_id)
    if hit is not None:
        return dict(hit)
    result = fetch_oembed(video_id)
    if result.get("title"):
        _cache_set(_oembed_cache, video_id, dict(result))
    return result

def canonical_thumbnail_url(video_id: str) -> str:
    return f"{YTIMG_BASE}/{video_id}/hqdefault.jpg"

def _is_allowed_thumbnail_host(host: str) -> bool:
    host = (host or "").lower()
    return host == "ytimg.com" or host.endswith(".ytimg.com") or host == "googleusercontent.com" or host.endswith(".googleusercontent.com")

def resolve_thumbnail_url(video_id: str, candidate: str) -> str:
    if candidate and _is_allowed_thumbnail_host(urlparse(candidate).hostname or ""):
        return candidate
    return canonical_thumbnail_url(video_id)

def download_thumbnail_bytes(url: str) -> bytes | None:
    try:
        current = url
        with httpx.Client(timeout=4, follow_redirects=False, headers={"User-Agent": "BaitLens/1.0 (+research; headline integrity)"}) as client:
            for _hop in range(5):
                parsed = urlparse(current)
                if parsed.scheme not in ("http", "https") or not _is_allowed_thumbnail_host(parsed.hostname or ""):
                    record_error("thumbnail_download", f"thumbnail host rejected: {parsed.hostname} ({current})")
                    return None
                with client.stream("GET", current) as r:
                    if r.status_code in (301, 302, 303, 307, 308):
                        loc = r.headers.get("location")
                        if not loc:
                            record_error("thumbnail_download", f"thumbnail redirect without Location ({current})")
                            return None
                        current = urljoin(current, loc)
                        continue
                    if r.status_code >= 400:
                        record_error("thumbnail_download", f"thumbnail GET {current} -> HTTP {r.status_code}")
                        return None
                    final_host = getattr(getattr(r, "url", None), "host", None)
                    if final_host and not _is_allowed_thumbnail_host(str(final_host)):
                        record_error("thumbnail_download", f"thumbnail final host rejected: {final_host} ({current})")
                        return None
                    chunks, total = [], 0
                    for chunk in r.iter_bytes():
                        total += len(chunk)
                        if total > MAX_THUMBNAIL_BYTES:
                            record_error("thumbnail_download", f"thumbnail exceeds {MAX_THUMBNAIL_BYTES} bytes: {current}")
                            return None
                        chunks.append(chunk)
                    return b"".join(chunks) or None
        record_error("thumbnail_download", f"thumbnail exceeded max redirects: {url}")
        return None
    except Exception as e:
        record_error("thumbnail_download", f"thumbnail GET {url} failed: {type(e).__name__}: {e}")
        return None

def fetch_thumbnail_visual(video_id: str, thumbnail_url: str) -> tuple[dict, str]:
    """Download the (host-validated) thumbnail and run Pillow metrics. Cached per video."""
    url = resolve_thumbnail_url(video_id, thumbnail_url)
    hit = _cache_get(_visual_cache, video_id)
    if hit is not None:
        return dict(hit), url
    data = download_thumbnail_bytes(url)
    if not data:
        return {}, url
    try:
        visual = analyze_thumbnail_bytes(data)
    except Exception as e:
        record_error("thumbnail_visual", f"Pillow thumbnail analysis failed for {video_id}: {type(e).__name__}: {e}")
        return {}, url
    _cache_set(_visual_cache, video_id, dict(visual))
    return visual, url

def _segments_from_snippets(snippets) -> list[dict]:
    segments: list[dict] = []
    total_chars = 0
    for s in snippets or []:
        if isinstance(s, dict):
            txt = s.get("text", ""); start = s.get("start", 0.0); dur = s.get("duration", 0.0)
        else:
            txt = getattr(s, "text", ""); start = getattr(s, "start", 0.0); dur = getattr(s, "duration", 0.0)
        txt = str(txt or "").strip()
        if not txt:
            continue
        try: start_f = float(start or 0.0)
        except Exception: start_f = 0.0
        try: dur_f = float(dur or 0.0)
        except Exception: dur_f = 0.0
        segments.append({"text": txt, "start_sec": start_f, "end_sec": start_f + dur_f, "duration": dur_f})
        total_chars += len(txt)
        if total_chars >= TRANSCRIPT_MAX_CHARS:
            break
    return segments


def _one_line(text, limit: int = 300) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def _clean_transcript_error(e: Exception) -> str:
    """Condense upstream transcript errors to ONE clean line for UI/logs.
    IpBlocked in particular must never dump the library's multi-line README
    wall (URLs/instructions) into responses."""
    name = type(e).__name__.lstrip("_")
    msg = str(e or "")
    if "IpBlocked" in name or "ipblocked" in msg.lower():
        return "IpBlocked: YouTube blocked server-IP transcript fetch (open via Chrome extension to use browser captions)"
    first = msg.splitlines()[0] if msg else ""
    return f"{name}: {_one_line(first)}"


def normalize_browser_segments(raw) -> list[dict]:
    """Normalize extension-bridge segments [{text,start,duration}] (seconds)
    into the internal timed-segment shape."""
    out: list[dict] = []
    for s in raw or []:
        if not isinstance(s, dict):
            continue
        text = re.sub(r"\s+", " ", str(s.get("text") or "")).strip()
        if not text:
            continue
        try:
            start = float(s.get("start", s.get("start_sec", 0)) or 0)
        except Exception:
            start = 0.0
        try:
            dur = float(s.get("duration", 0) or 0)
        except Exception:
            dur = 0.0
        out.append({"text": text, "start_sec": start, "end_sec": start + dur, "duration": dur})
    return out[:4000]


def cache_segments(video_id: str, segments: list[dict], status: str) -> None:
    """Cache already-normalized timed segments (e.g. forced Whisper) for 1h."""
    if segments and video_id:
        _cache_set(_segments_cache, video_id, ([dict(s) for s in segments], status))
        _cache_set(_transcript_cache, video_id, (_flatten_segments(segments), status))


def cache_browser_segments(video_id: str, raw) -> list[dict]:
    """Cache Chrome-tab captions for 1h as transcript_status=browser_captions.
    Subsequent cached fetches hit this and never call youtube-transcript-api."""
    segs = normalize_browser_segments(raw)
    if segs and video_id:
        _cache_set(_segments_cache, video_id, ([dict(s) for s in segs], "browser_captions"))
        _cache_set(_transcript_cache, video_id, (_flatten_segments(segs), "browser_captions"))
        log_info("transcript", f"using browser_captions segments for {video_id} ({len(segs)} segments, 1h cache)")
    return segs


def _flatten_segments(segments: list[dict]) -> str:
    return re.sub(r"\s+", " ", " ".join(s["text"] for s in segments)).strip()[:TRANSCRIPT_MAX_CHARS]


def fetch_transcript_segments(video_id: str) -> tuple[list[dict], str]:
    """Timestamped caption segments [{text, start_sec, end_sec, duration}].
    Multi-language ladder (never English-only):
      1) English manual/auto (en, en-IN, en-US, en-GB) -> "ok"
      2) primary/auto track (preferring hi, else first) translated to English
         via track.translate('en') -> "captions_translated" (~300-500ms)
      3) zero tracks in ANY language -> "no_captions" (Whisper path upstream)
    Returns (segments, status); never raises."""
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        from youtube_transcript_api._errors import NoTranscriptFound
        api = YouTubeTranscriptApi()
        transcript_list = api.list(video_id)
        en_codes = ["en", "en-IN", "en-US", "en-GB"]
        try:
            transcript = transcript_list.find_manually_created_transcript(en_codes)
        except NoTranscriptFound:
            try:
                transcript = transcript_list.find_generated_transcript(en_codes)
            except NoTranscriptFound:
                transcript = None
        if transcript is not None:
            fetched = transcript.fetch()
            snippets = getattr(fetched, "snippets", fetched)
            segments = _segments_from_snippets(snippets)
            return (segments, "ok") if segments else ([], "unavailable")
        # No English track: try translating candidate tracks (manual first,
        # then hi, then any) — auto tracks raise NotTranslatable via the API,
        # so iterate instead of giving up. Last resort before Whisper: fetch
        # the primary track in its original language (Whisper is ONLY for the
        # zero-tracks case).
        try:
            tracks = list(transcript_list)
        except Exception:
            tracks = []
        if tracks:
            def _rank(t):
                lang = str(getattr(t, "language_code", "")).lower()
                manual = 0 if not getattr(t, "is_generated", False) else 1
                hindi = 0 if lang.startswith("hi") else 1
                return (manual, hindi)
            candidates = sorted(tracks, key=_rank)
            for cand in candidates:
                lang = getattr(cand, "language_code", "?")
                try:
                    fetched = cand.translate("en").fetch()
                except Exception as te:
                    log_info("transcript", f"translate {lang}->en unavailable for {video_id} ({type(te).__name__}); trying next track")
                    continue
                segments = _segments_from_snippets(getattr(fetched, "snippets", fetched))
                if segments:
                    log_info("transcript", f"translated captions for {video_id}: track lang={lang} -> en ({len(segments)} segments)")
                    return segments, "captions_translated"
            try:
                fetched = candidates[0].fetch()
                segments = _segments_from_snippets(getattr(fetched, "snippets", fetched))
                if segments:
                    log_info("transcript", f"using original-language captions for {video_id}: lang={getattr(candidates[0], 'language_code', '?')} ({len(segments)} segments)")
                    return segments, "ok"
            except Exception as oe:
                record_error("transcript_api", f"primary caption fetch failed for {video_id}: {_clean_transcript_error(oe)}")
                # Tracks exist but none are fetchable from this IP (IpBlocked):
                # zero USABLE captions -> logged Whisper-audio path upstream.
                return [], "no_captions"
            return [], "unavailable"
        raise NoTranscriptFound("no caption tracks in any language")
    except NoTranscriptFound as e:
        # Genuinely no English captions: Whisper-audio is the ONLY next step,
        # and it is taken explicitly + logged by the cached wrapper below.
        log_info("transcript", f"no English captions for {video_id} ({type(e).__name__}); Whisper audio path applies")
        return [], "no_captions"
    except Exception as e:
        name = type(e).__name__.lstrip("_")
        if "NoTranscript" in name or "TranscriptsDisabled" in name or "NotTranslatable" in name or "TranslationLanguageNotAvailable" in name:
            log_info("transcript", f"no English captions for {video_id} ({name}); Whisper audio path applies")
            return [], "no_captions"
        record_error("transcript_api", f"youtube-transcript-api failed for {video_id}: {_clean_transcript_error(e)}")
        return [], "error"


def fetch_transcript(video_id: str) -> tuple[str, str]:
    """Best-effort English captions. Returns (text, status) with status in
    {ok, unavailable, error}; never raises."""
    segments, status = fetch_transcript_segments(video_id)
    if status != "ok":
        return "", status
    text = _flatten_segments(segments)
    return (text, "ok") if text else ("", "unavailable")

# --- local faster-whisper fallback (full profile / ENABLE_WHISPER_FALLBACK) ---
_whisper_model_cache: dict = {}


def _whisper_enabled() -> bool:
    v = os.getenv("ENABLE_WHISPER_FALLBACK")
    if v is not None:
        return v.strip().lower() in {"1", "true", "yes", "on"}
    try:
        from ..ml.model_profile import is_full
        return is_full()
    except Exception:
        return False


def _get_whisper_model():
    if "model" not in _whisper_model_cache:
        from faster_whisper import WhisperModel
        _whisper_model_cache["model"] = WhisperModel("base", device="cpu", compute_type="int8")
    return _whisper_model_cache["model"]


def whisper_transcript_segments(video_id: str) -> tuple[list[dict], str]:
    """yt-dlp bestaudio -> ffmpeg 16kHz float32 NumPy -> faster-whisper (CPU int8).

    Passes a NumPy array (never a file path) to avoid the av>=19
    `metadata_errors` crash in faster-whisper 1.2.1. Never raises."""
    tmpdir = None
    try:
        if not _VIDEO_ID_RE.fullmatch(video_id or ""):
            record_error("whisper", f"invalid video_id rejected: {video_id!r}")
            return [], "error"
        ffmpeg = shutil.which("ffmpeg")
        ytdlp = [sys.executable, "-m", "yt_dlp"]
        if not ffmpeg:
            record_error("whisper", "ffmpeg executable not found on PATH; Whisper transcription impossible")
            return [], "error"
        tmpdir = tempfile.mkdtemp(prefix="baitlens_whisper_")
        out_tpl = os.path.join(tmpdir, "audio.%(ext)s")
        r = subprocess.run(ytdlp + ["--no-cookies", "--no-playlist", "-f", "bestaudio", "-o", out_tpl,
                                    f"{YOUTUBE_WATCH_URL}?v={video_id}"],
                           capture_output=True, text=True, timeout=25)
        if r.returncode != 0:
            record_error("whisper", f"yt-dlp audio download failed for {video_id} (rc={r.returncode}): {_one_line(r.stderr, 300)}")
            return [], "error"
        files = sorted(f for f in os.listdir(tmpdir) if f.startswith("audio."))
        if not files:
            record_error("whisper", f"yt-dlp produced no audio file for {video_id}")
            return [], "error"
        audio_path = os.path.join(tmpdir, files[0])
        pr = subprocess.run([ffmpeg, "-v", "error", "-i", audio_path, "-t", "180",
                             "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"],
                            capture_output=True, timeout=20)
        if pr.returncode != 0 or not pr.stdout:
            _se = pr.stderr.decode("utf-8", "ignore") if isinstance(pr.stderr, bytes) else str(pr.stderr or "")
            record_error("whisper", f"ffmpeg decode failed for {video_id} (rc={pr.returncode}): {_one_line(_se, 300)}")
            return [], "error"
        audio_np = np.frombuffer(pr.stdout, dtype=np.float32).copy()
        if audio_np.size == 0:
            record_error("whisper", f"ffmpeg produced zero audio samples for {video_id}")
            return [], "error"
        model = _get_whisper_model()
        seg_iter, _info = model.transcribe(audio_np, beam_size=1, vad_filter=True)
        collected: list[dict] = []; total = 0
        for s in seg_iter:
            txt = (getattr(s, "text", "") or "").strip()
            if not txt:
                continue
            start_f = float(getattr(s, "start", 0.0) or 0.0); end_f = float(getattr(s, "end", start_f) or start_f)
            collected.append({"text": txt, "start_sec": start_f, "end_sec": end_f, "duration": max(0.0, end_f - start_f)})
            total += len(txt)
            if total >= TRANSCRIPT_MAX_CHARS:
                break
        if collected:
            log_info("whisper", f"Whisper transcribed {video_id} audio ({len(collected)} segments); status=whisper_audio")
            return collected, "whisper_audio"
        record_error("whisper", f"faster-whisper returned no segments for {video_id}")
        return [], "error"
    except Exception as e:
        record_error("whisper", f"faster-whisper pipeline failed for {video_id}: {type(e).__name__}: {e}")
        return [], "error"
    finally:
        if tmpdir:
            shutil.rmtree(tmpdir, ignore_errors=True)


def whisper_transcript(video_id: str) -> tuple[str, str]:
    segments, status = whisper_transcript_segments(video_id)
    if status != "whisper_audio":
        return "", status
    text = _flatten_segments(segments)
    return (text, "whisper_audio") if text else ("", "unavailable")


def fetch_transcript_segments_cached(video_id: str) -> tuple[list[dict], str]:
    """Cached timestamped segments (1h). Falls through to Whisper when
    captions are unavailable and whisper is enabled. Never raises."""
    hit = _cache_get(_segments_cache, video_id)
    if hit is not None:
        return [dict(s) for s in hit[0]], hit[1]
    segments, status = fetch_transcript_segments(video_id)
    if status == "no_captions":
        if _whisper_enabled():
            segments, status = whisper_transcript_segments(video_id)
        else:
            record_error("transcript", f"no English captions for {video_id} and Whisper is not enabled in this profile")
            status = "unavailable"
    if status in {"ok", "unavailable", "whisper_audio", "browser_captions", "captions_translated"}:
        _cache_set(_segments_cache, video_id, ([dict(s) for s in segments], status))
    return segments, status


def peek_transcript_segments(video_id: str):
    """Cached segments without fetching: ([segments], status) or None."""
    hit = _cache_get(_segments_cache, video_id)
    if hit is None:
        return None
    return [dict(s) for s in hit[0]], hit[1]


def fetch_transcript_cached(video_id: str) -> tuple[str, str]:
    # Single fetch path: segments first (primes the segments cache), then flatten.
    segments, status = fetch_transcript_segments_cached(video_id)
    text = _flatten_segments(segments) if status in {"ok", "whisper_audio", "browser_captions", "captions_translated"} else ""
    if status in {"ok", "unavailable", "whisper_audio", "browser_captions", "captions_translated"}:
        _cache_set(_transcript_cache, video_id, (text, status))
    return text, status

def thumbnail_metrics(img: Image.Image) -> dict:
    im=img.convert("RGB"); small=im.resize((120,90))
    arr=np.asarray(small).astype(float)/255.0
    mx=arr.max(axis=2); mn=arr.min(axis=2)
    saturation=np.where(mx==0,0,(mx-mn)/np.maximum(mx,1e-9))
    r,g,b=arr[:,:,0],arr[:,:,1],arr[:,:,2]
    # shock palette: high saturation + high value red/yellow/neon
    shock_mask=(saturation>0.65)&(mx>0.55)&(((r>0.7)&(g<0.5))|((r>0.75)&(g>0.7)&(b<0.45))|((g>0.7)&(b>0.6)))
    shock=float(shock_mask.mean())
    brightness=float(arr.mean())
    gray=np.asarray(small.convert("L")).astype(float)
    contrast=float(gray.std()/128.0)
    # edge density via gradients
    gx=np.abs(np.diff(gray,axis=1)); gy=np.abs(np.diff(gray,axis=0))
    edge=float((gx>25).mean()*0.5+(gy>25).mean()*0.5)
    hist,_=np.histogram(saturation, bins=[0,0.2,0.4,0.6,0.8,1.01]); hist=(hist/max(1,hist.sum())).round(4).tolist()
    visual=float(np.clip(shock*55 + max(0,brightness-0.62)*45 + max(0,contrast-0.55)*35 + edge*28, 0, 100))
    return {"shock_palette_ratio":round(shock,4),"mean_saturation":round(float(saturation.mean()),4),
      "brightness":round(brightness,4),"contrast":round(contrast,4),"edge_density":round(edge,4),
      "visual_exaggeration_score":round(visual,1),"saturation_histogram":hist}

def decode_image(data: bytes) -> Image.Image:
    im=Image.open(io.BytesIO(data)); im.load(); return im

def analyze_thumbnail_bytes(data: bytes) -> dict:
    return thumbnail_metrics(decode_image(data))

def multimodal_score(title_risk: int, visual: dict, title_desc_alignment: float | None, mismatch_override: float | None = None) -> dict:
    # visual_exaggeration_score is canonically 0-100 (see thumbnail_metrics).
    vis=visual.get("visual_exaggeration_score",0.0) if visual else 0.0
    if title_desc_alignment is None:
        # Packaging-only evidence: NO invented mismatch. Risk comes strictly
        # from available packaging signals (title + thumbnail).
        score=float(np.clip(title_risk*0.65 + float(vis)*0.35,0,100))
        return {"multimodal_misleading_score":round(score,1),"title_bait":title_risk,"thumbnail_exaggeration":round(float(vis),1),
          "content_mismatch":None,"title_description_alignment":None}
    mismatch=float(mismatch_override) if mismatch_override is not None else 100-title_desc_alignment
    mismatch=float(np.clip(mismatch,0,100))
    score=float(np.clip(title_risk*0.55 + vis*0.30 + mismatch*0.15,0,100))
    return {"multimodal_misleading_score":round(score,1),"title_bait":title_risk,"thumbnail_exaggeration":round(float(vis),1),
      "content_mismatch":round(float(mismatch),1),"title_description_alignment":round(float(title_desc_alignment),1)}


def format_timestamp(sec: float | None) -> str:
    if sec is None:
        return "0:00"
    s = max(0, int(round(float(sec))))
    h, rem = divmod(s, 3600); m, ss = divmod(rem, 60)
    return f"{h}:{m:02d}:{ss:02d}" if h else f"{m}:{ss:02d}"


def viewer_action(verdict: str, spoiler_answer: str = "", slop_score: float | None = None,
                  content_mismatch: float | None = None, payoff_ratio: float | None = None,
                  payoff_timestamp_sec: float | None = None) -> str:
    """Crisp viewer advice derived from verdict + spoiler/slop/mismatch/payoff."""
    slop = float(slop_score) if slop_score is not None else 0.0
    mismatch = float(content_mismatch) if content_mismatch is not None else 0.0
    if verdict == "Clickbait" and ((spoiler_answer or "").strip() or slop >= 65 or mismatch >= 65):
        return "Skip — Answer Above"
    def _skim() -> str:
        if payoff_timestamp_sec is not None:
            return f"Skim — Jump to {format_timestamp(float(payoff_timestamp_sec))}"
        return "Skim — Check Spoiler"
    if verdict == "Borderline" or (payoff_ratio is not None and payoff_ratio >= 0.6 and payoff_timestamp_sec is not None):
        return _skim()
    if verdict == "Legitimate" and slop < 35:
        return "Worth Watching"
    if verdict == "Clickbait":
        return "Skip — Answer Above"
    return "Worth Watching"
