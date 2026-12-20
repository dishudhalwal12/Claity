"""BaitLens backend stress suite (isolated scratch DB).

Run:  cd backend && DATABASE_URL=sqlite:////tmp/baitlens_stress.db \
        .venv/bin/python scripts/stress_test.py

Covers: SQLite WAL concurrency storm (50 concurrent mixed requests),
rate-limiter burst verification, and a security/fuzz assault (SSRF,
SQLi, XSS, oversized/malformed payloads, forged JWTs). Prints a JSON
summary with latency percentiles; exits non-zero on any failure.
Uses httpx ASGITransport (no live server, no network beyond the app).
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

os.environ["DATABASE_URL"] = "sqlite:////tmp/baitlens_stress.db"
os.environ["BAITLENS_MODEL_PROFILE"] = "lite"
os.environ["RATE_LIMIT_ENABLED"] = "true"
os.environ["BAITLENS_COMMUNITY_SIGNALS"] = "false"

import httpx  # noqa: E402

from app.db import init_db  # noqa: E402
from app.main import app  # noqa: E402


def pct(sorted_vals: list[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round(q * (len(sorted_vals) - 1)))))
    return round(sorted_vals[idx], 2)


async def main() -> int:
    init_db()
    failures: list[str] = []
    transport = httpx.ASGITransport(app=app)
    limits = httpx.Limits(max_connections=60, max_keepalive_connections=60)

    async with httpx.AsyncClient(
        transport=transport, base_url="http://testserver", limits=limits, timeout=60.0
    ) as client:
        # ---- 1. WAL concurrency storm: 50 concurrent mixed requests ----
        async def one(i: int):
            t0 = time.perf_counter()
            kind = i % 4
            if kind == 0:
                r = await client.post(
                    "/api/scan/feed",
                    json={"items": [{"video_id": f"vid{i:03d}", "title": f"Storm headline number {i} shocks viewers"}]},
                )
            elif kind == 1:
                r = await client.get("/api/scans?limit=5")
            elif kind == 2:
                r = await client.get("/api/channels/summary?limit=5")
            else:
                r = await client.get("/api/health")
            return i, r.status_code, (time.perf_counter() - t0) * 1000, r.text[:400]

        started = time.perf_counter()
        results = await asyncio.gather(*(one(i) for i in range(50)))
        total_s = time.perf_counter() - started
        latencies = sorted(r[2] for r in results)
        storm_500 = [r for r in results if r[1] >= 500]
        locked = [r for r in results if "database is locked" in r[3] or "OperationalError" in r[3]]
        if storm_500:
            failures.append(f"WAL storm produced {len(storm_500)} 5xx responses")
        if locked:
            failures.append(f"WAL storm produced {len(locked)} database-locked errors")
        storm = {
            "requests": len(results),
            "wall_s": round(total_s, 3),
            "req_per_s": round(len(results) / max(total_s, 0.001), 1),
            "p50_ms": pct(latencies, 0.50),
            "p95_ms": pct(latencies, 0.95),
            "p99_ms": pct(latencies, 0.99),
            "status_5xx": len(storm_500),
            "db_locked": len(locked),
        }

        # ---- 2. Security / fuzz assault ----
        ssrf_payloads = [
            "http://127.0.0.1:8019",
            "http://169.254.169.254/latest/meta-data/",
            "http://[::1]",
            "file:///etc/passwd",
            "javascript:alert(1)",
        ]
        fuzz_results = []
        for payload in ssrf_payloads:
            r = await client.post("/api/scan/url", json={"url": payload, "channel": "youtube"})
            bad = r.status_code >= 500 or "Traceback" in r.text
            fuzz_results.append({"kind": "ssrf", "payload": payload[:40], "status": r.status_code, "bad": bad})
            if bad:
                failures.append(f"SSRF payload {payload!r} -> {r.status_code}")

        text_payloads = [
            "' OR 1=1 --",
            "<script>alert(1)</script>",
            "x" * 50000,
            "\U0001f525" * 2000 + " shocking title",
            "Normal headline with - dash and 'quotes'",
        ]
        for payload in text_payloads:
            r = await client.post(
                "/api/scan/text",
                json={"headline": payload, "body": "", "channel": "news"},
            )
            bad = r.status_code >= 500 or "Traceback" in r.text
            fuzz_results.append({"kind": "text-fuzz", "payload": payload[:30], "status": r.status_code, "bad": bad})
            if bad:
                failures.append(f"text fuzz payload {payload[:30]!r} -> {r.status_code}")

        forged = await client.get(
            "/api/me/saved", headers={"Authorization": "Bearer forged.jwt.token"}
        )
        forged_bad = (forged.status_code >= 500 and forged.status_code != 503) or "Traceback" in forged.text
        fuzz_results.append({"kind": "forged-jwt", "payload": "Bearer forged", "status": forged.status_code, "bad": forged_bad})
        if forged_bad or forged.status_code not in (401, 403, 503):
            failures.append(f"forged JWT -> {forged.status_code} (expected 401/403/503)")

        # ---- 3. Rate limiter burst on scan bucket (60/min) ----
        async def scan_once(i: int):
            r = await client.post(
                "/api/scan/text",
                json={"headline": f"Rate limit probe headline {i}", "body": "", "channel": "news"},
            )
            return r.status_code

        burst = await asyncio.gather(*(scan_once(i) for i in range(75)))
        count_429 = sum(1 for s in burst if s == 429)
        count_500 = sum(1 for s in burst if s >= 500)
        health_after = await client.get("/api/health")
        if count_429 == 0:
            failures.append("rate limiter never returned 429 during 75-request burst (limit 60/min)")
        if count_500:
            failures.append(f"rate-limit burst produced {count_500} 5xx responses")
        if health_after.status_code != 200:
            failures.append(f"/api/health returned {health_after.status_code} after burst")
        rate = {"burst": len(burst), "count_429": count_429, "count_500": count_500,
                "health_after": health_after.status_code}


    summary = {
        "wal_storm": storm,
        "rate_limit": rate,
        "fuzz": fuzz_results,
        "fuzz_pass": sum(1 for f in fuzz_results if not f["bad"]),
        "fuzz_total": len(fuzz_results),
        "failures": failures,
    }
    print(json.dumps(summary, indent=2))
    print("STRESS_RESULT:", "PASS" if not failures else f"FAIL ({len(failures)} failures)")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
