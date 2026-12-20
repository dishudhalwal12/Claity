"""Thread-safe bucketed in-memory rate limiter with stale-IP eviction."""
from __future__ import annotations

import os
import threading
import time
from fastapi import HTTPException, Request

RATE_BUCKETS: dict[str, int] = {
    "scan": 60,
    "ask": 120,
    "feed": 180,
    "me": 120,
    "read": 240,
}

_WINDOW_SECONDS = 60.0
_MAX_TRACKED_KEYS = 4096


class RateLimiter:
    """Sliding-window per-(bucket, client_ip) limiter."""

    def __init__(self, buckets: dict[str, int] | None = None) -> None:
        self._buckets = buckets or RATE_BUCKETS
        self._lock = threading.Lock()
        self._hits: dict[tuple[str, str], list[float]] = {}
        self._last_evict = time.time()

    def _evict_stale(self, now: float) -> None:
        if now - self._last_evict < _WINDOW_SECONDS and len(self._hits) < _MAX_TRACKED_KEYS:
            return
        cutoff = now - _WINDOW_SECONDS
        stale = [k for k, ts_list in self._hits.items() if not ts_list or ts_list[-1] <= cutoff]
        for k in stale:
            self._hits.pop(k, None)
        while len(self._hits) > _MAX_TRACKED_KEYS:
            oldest = next(iter(self._hits))
            self._hits.pop(oldest, None)
        self._last_evict = now

    def check(self, client_ip: str, bucket: str) -> None:
        if os.getenv("RATE_LIMIT_ENABLED", "true").strip().lower() not in {"1", "true", "yes", "on"}:
            return
        limit = self._buckets.get(bucket, self._buckets["scan"])
        now = time.time()
        cutoff = now - _WINDOW_SECONDS
        key = (bucket, client_ip or "anon")
        with self._lock:
            self._evict_stale(now)
            hits = [t for t in self._hits.get(key, ()) if t > cutoff]
            if len(hits) >= limit:
                self._hits[key] = hits
                raise HTTPException(
                    status_code=429,
                    detail=f"Rate limit exceeded ({limit}/min for {bucket}). Try again shortly.",
                )
            hits.append(now)
            self._hits[key] = hits

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


rate_limiter = RateLimiter()


def enforce_rate_limit(request: Request | None, bucket: str = "scan") -> None:
    ip = request.client.host if (request and request.client) else "anon"
    rate_limiter.check(ip, bucket)
