"""Optional Firebase ID token verification for /api/me/* routes.

Uses Google's Secure Token X.509 certificates directly (zero firebase-admin
bloat in lite/512MB profile). Verification requires `FIREBASE_PROJECT_ID` to
be configured and `cryptography` (or `PyJWT` with crypto) to be available.

Contract:
- Unconfigured server (`FIREBASE_PROJECT_ID` empty) -> HTTP 503.
- Missing, malformed, forged, or expired Bearer token -> HTTP 401.
- Never accepts a raw client-supplied `uid` as proof of identity.
"""
from __future__ import annotations

import base64
import json
import os
import re
import threading
import time
from dataclasses import dataclass

import httpx
from fastapi import Header, HTTPException

from ..transparency import record_error

_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/"
    "securetoken@system.gserviceaccount.com"
)
_CACHE_LOCK = threading.Lock()
_CERT_CACHE: dict[str, str] = {}
_CERT_EXPIRES_AT = 0.0
_MAX_AGE_RE = re.compile(r"max-age=(\d+)")


@dataclass(frozen=True)
class VerifiedUser:
    uid: str
    email: str | None = None
    name: str | None = None


def firebase_project_id() -> str:
    return (os.getenv("FIREBASE_PROJECT_ID") or "").strip()


def auth_enabled() -> bool:
    return bool(firebase_project_id())


def _b64url_decode(segment: str) -> bytes:
    pad = "=" * ((4 - len(segment) % 4) % 4)
    return base64.urlsafe_b64decode((segment + pad).encode("ascii"))


def _fetch_public_certs() -> dict[str, str]:
    global _CERT_CACHE, _CERT_EXPIRES_AT
    now = time.monotonic()
    with _CACHE_LOCK:
        if _CERT_CACHE and now < _CERT_EXPIRES_AT:
            return dict(_CERT_CACHE)
    resp = httpx.get(_CERTS_URL, timeout=5.0)
    resp.raise_for_status()
    data = resp.json()
    if not isinstance(data, dict) or not data:
        raise ValueError("Empty Firebase public certificate map")
    ttl = 3600.0
    m = _MAX_AGE_RE.search(resp.headers.get("cache-control", ""))
    if m:
        ttl = max(60.0, min(86400.0, float(m.group(1))))
    with _CACHE_LOCK:
        _CERT_CACHE = {str(k): str(v) for k, v in data.items()}
        _CERT_EXPIRES_AT = time.monotonic() + ttl
        return dict(_CERT_CACHE)


def _verify_rs256_signature(signing_input: bytes, signature: bytes, pem_cert: str) -> None:
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import padding, rsa
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="Server-side Firebase token verification requires the cryptography package.",
        ) from exc
    cert = x509.load_pem_x509_certificate(pem_cert.encode("utf-8"))
    pub_key = cert.public_key()
    if not isinstance(pub_key, rsa.RSAPublicKey):
        raise ValueError("Unexpected certificate key type")
    pub_key.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())


def verify_firebase_id_token(token: str) -> VerifiedUser:
    project_id = firebase_project_id()
    if not project_id:
        raise HTTPException(
            status_code=503,
            detail="Server-side Firebase Auth is not configured (set FIREBASE_PROJECT_ID). Use local browser sync.",
        )
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Malformed authentication token.")
    try:
        header = json.loads(_b64url_decode(parts[0]).decode("utf-8"))
        payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
        signature = _b64url_decode(parts[2])
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid token encoding.") from exc

    if header.get("alg") != "RS256" or not header.get("kid"):
        raise HTTPException(status_code=401, detail="Unsupported token algorithm or missing kid.")

    try:
        certs = _fetch_public_certs()
    except Exception as exc:
        record_error("auth", f"Failed to fetch Firebase public certs: {type(exc).__name__}: {exc}")
        raise HTTPException(status_code=503, detail="Unable to reach Firebase signing certificates.") from exc

    pem = certs.get(str(header["kid"]))
    if not pem:
        raise HTTPException(status_code=401, detail="Unknown token signing key.")

    signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
    try:
        _verify_rs256_signature(signing_input, signature, pem)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid token signature.") from exc

    now = int(time.time())
    exp = payload.get("exp")
    iat = payload.get("iat")
    aud = payload.get("aud")
    iss = payload.get("iss")
    sub = payload.get("sub")
    expected_iss = f"https://securetoken.google.com/{project_id}"

    if not isinstance(exp, (int, float)) or exp <= now:
        raise HTTPException(status_code=401, detail="Authentication token has expired.")
    if not isinstance(iat, (int, float)) or iat > now + 300:
        raise HTTPException(status_code=401, detail="Authentication token issued-at time is invalid.")
    if aud != project_id:
        raise HTTPException(status_code=401, detail="Authentication token audience mismatch.")
    if iss != expected_iss:
        raise HTTPException(status_code=401, detail="Authentication token issuer mismatch.")
    if not isinstance(sub, str) or not sub.strip() or len(sub) > 128:
        raise HTTPException(status_code=401, detail="Authentication token subject is invalid.")

    email = payload.get("email") if isinstance(payload.get("email"), str) else None
    name = payload.get("name") if isinstance(payload.get("name"), str) else None
    return VerifiedUser(uid=sub.strip(), email=email, name=name)


def require_user(authorization: str | None = Header(default=None)) -> VerifiedUser:
    if not auth_enabled():
        raise HTTPException(
            status_code=503,
            detail="Server-side Firebase Auth is not configured (set FIREBASE_PROJECT_ID). Use local browser sync.",
        )
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Authorization: Bearer <id_token> header.")
    token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Empty Bearer token.")
    return verify_firebase_id_token(token)
