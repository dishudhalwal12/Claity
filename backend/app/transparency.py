"""Transparent error reporting (No-Fallback Transparency Pass).

Central structured logger (`[BAITLENS] ts | module | LEVEL | msg` on stderr)
plus a per-request errors collector (contextvar). Every component failure is
logged loudly as `[BAITLENS ERROR] <component>: <detail>` AND appended to the
request's errors list, which routes surface as top-level `errors[]` (and
`llm_error` for AI failures). Secrets are always redacted before logging.
"""
from __future__ import annotations
import contextvars, logging, os, re, sys

_errors_var: contextvars.ContextVar = contextvars.ContextVar("baitlens_errors", default=None)
_configured = False

_SECRET_ENV_KEYS = ("LLM_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OPENCODE_API_KEY")
_SECRET_RE = re.compile(r"(sk-[A-Za-z0-9_\-]{6,}|AIza[A-Za-z0-9_\-]{6,}|Bearer\s+[A-Za-z0-9_\-\.]{6,}|[?&]key=[A-Za-z0-9_\-]+|x-goog-api-key['\"]?\s*[:=]\s*['\"][^'\"]+)")


def configure_logging() -> None:
    """Idempotent: one stderr handler for the `baitlens` logger tree."""
    global _configured
    if _configured:
        return
    root = logging.getLogger("baitlens")
    if not root.handlers:
        handler = logging.StreamHandler(sys.stderr)
        handler.setFormatter(logging.Formatter("[BAITLENS] %(asctime)s | %(name)s | %(levelname)s | %(message)s"))
        root.addHandler(handler)
    root.setLevel(logging.INFO)
    root.propagate = False
    _configured = True


def get_logger(component: str) -> logging.Logger:
    configure_logging()
    # Rebind handler stream to the CURRENT sys.stderr (pytest capture swaps
    # the object between tests; a stale binding would silently lose logs).
    for h in logging.getLogger("baitlens").handlers:
        try:
            h.stream = sys.stderr
        except Exception:
            pass
    return logging.getLogger(f"baitlens.{component}")


def redact(text, extra_secrets=()) -> str:
    s = str(text if text is not None else "")
    secrets = [str(x) for x in (extra_secrets or ()) if x]
    secrets += [os.getenv(k, "") for k in _SECRET_ENV_KEYS]
    for sec in secrets:
        if sec and len(sec) >= 4:
            s = s.replace(sec, "***REDACTED***")
    s = _SECRET_RE.sub("***REDACTED***", s)
    return s[:1000]


def begin_errors() -> list:
    """Start a fresh per-request collector; returns the shared list object."""
    lst: list = []
    _errors_var.set(lst)
    return lst


def current_errors() -> list | None:
    return _errors_var.get()


def record_error(component: str, error, extra_secrets=()) -> dict:
    """Log loudly + append {component, error} to the active collector (deduped)."""
    msg = redact(error, extra_secrets)
    get_logger(component).error("[BAITLENS ERROR] %s: %s", component, msg)
    entry = {"component": component, "error": msg}
    lst = _errors_var.get()
    if lst is not None and entry not in lst:
        lst.append(entry)
    return entry


def log_info(component: str, message) -> None:
    get_logger(component).info("[BAITLENS] %s: %s", component, redact(message))


def run_with_errors(fn, *args, **kwargs):
    """Run fn in a copy of the current context (for ThreadPoolExecutor workers,
    whose threads otherwise lose the collector contextvar)."""
    import contextvars as _cv
    return _cv.copy_context().run(fn, *args, **kwargs)
