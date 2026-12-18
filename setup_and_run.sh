#!/usr/bin/env bash
# BaitLens one-click setup and launcher.
# Installs dependencies when needed, pre-warms the full-profile models, then
# starts the backend and the web app. Safe to click repeatedly: repeat runs
# skip installs whose inputs have not changed, and reuse servers that are
# already running. Existing backend/.env keys are never overwritten.
set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/backend"
FRONTEND_DIR="$SCRIPT_DIR/frontend"
BACKEND_PORT="${BAITLENS_PORT:-8019}"
FRONTEND_PORT="${BAITLENS_WEB_PORT:-5173}"
SETUP_ONLY=0
NO_OPEN=0
for arg in "$@"; do
  case "$arg" in
    --setup-only) SETUP_ONLY=1 ;;
    --no-open) NO_OPEN=1 ;;
    *) echo "[BAITLENS SETUP] Unknown argument: $arg (supported: --setup-only, --no-open)" >&2; exit 2 ;;
  esac
done

log() { echo "[BAITLENS SETUP] $*"; }
fail() { echo "[BAITLENS ERROR] $*" >&2; exit 1; }

BACKEND_PID=""
FRONTEND_PID=""
cleanup() {
  local status=$?
  if [ -n "${BACKEND_PID:-}" ]; then kill "$BACKEND_PID" 2>/dev/null || true; fi
  if [ -n "${FRONTEND_PID:-}" ]; then kill "$FRONTEND_PID" 2>/dev/null || true; fi
  exit "$status"
}
trap cleanup INT TERM EXIT

# --- Prerequisites (loud, actionable failures) ---
command -v python3 >/dev/null 2>&1 || fail "python3 not found. Install Python 3.10 or newer (macOS: brew install python@3.12; Linux: apt install python3 python3-venv)."
PYVER="$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
python3 - <<'PYEOF' || fail "Python 3.10+ required (found ${PYVER}). Install a newer python3 and retry."
import sys
sys.exit(0 if sys.version_info >= (3, 10) else 1)
PYEOF
command -v node >/dev/null 2>&1 || fail "node not found. Install Node.js 18+ (macOS: brew install node; Linux: apt install nodejs npm)."
command -v npm >/dev/null 2>&1 || fail "npm not found. It ships with Node.js; reinstall Node from https://nodejs.org"
if ! command -v ffmpeg >/dev/null 2>&1; then
  if [ "$(uname -s)" = "Darwin" ]; then
    fail "ffmpeg not found (needed for the Whisper audio fallback). Install it with: brew install ffmpeg"
  else
    fail "ffmpeg not found (needed for the Whisper audio fallback). Install it with: sudo apt install ffmpeg"
  fi
fi
log "python3 ${PYVER}, node $(node --version), ffmpeg present."

# --- Backend environment ---
if [ ! -d "$BACKEND_DIR/.venv" ]; then
  log "creating backend virtualenv at backend/.venv ..."
  python3 -m venv "$BACKEND_DIR/.venv"
fi
VENV_PY="$BACKEND_DIR/.venv/bin/python"
[ -x "$VENV_PY" ] || fail "virtualenv python missing at backend/.venv/bin/python (delete backend/.venv and retry)."

REQ_HASH="$(cat "$BACKEND_DIR/requirements.txt" "$BACKEND_DIR/requirements-full.txt" | python3 -c 'import hashlib,sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())')"
MARKER="$BACKEND_DIR/.venv/.baitlens_full_deps.sha256"
STORED_HASH=""
[ -f "$MARKER" ] && STORED_HASH="$(cat "$MARKER")"
if [ "$STORED_HASH" != "$REQ_HASH" ]; then
  log "installing backend requirements (lite + full) ..."
  "$BACKEND_DIR/.venv/bin/pip" install -q -r "$BACKEND_DIR/requirements.txt" -r "$BACKEND_DIR/requirements-full.txt" \
    || fail "pip install failed. See output above; fix the network/package issue and retry."
  printf '%s' "$REQ_HASH" > "$MARKER"
else
  log "backend requirements unchanged (marker hash match), skipping pip install."
fi

if [ ! -f "$BACKEND_DIR/.env" ]; then
  cp "$BACKEND_DIR/.env.example" "$BACKEND_DIR/.env"
  log "created backend/.env from backend/.env.example (add your API keys there; never committed)."
else
  log "backend/.env already present, keeping your existing keys untouched."
fi

# --- Model bundle + pre-warm ---
if [ ! -f "$BACKEND_DIR/artifacts/model_bundle.joblib" ]; then
  fail "model bundle missing at backend/artifacts/model_bundle.joblib. Train it first: cd backend && .venv/bin/python scripts/train_real_dataset.py"
fi
log "model bundle present: backend/artifacts/model_bundle.joblib"
log "pre-warming full-profile models (first run downloads them; later runs reuse the cache) ..."
BAITLENS_PREWARM_ROOT="$BACKEND_DIR" BAITLENS_MODEL_PROFILE=full "$VENV_PY" - <<'PYEOF' || fail "model pre-warm failed (see [BAITLENS ERROR] lines above). Fix the download/dependency issue and retry."
import importlib, os, sys
sys.path.insert(0, os.environ["BAITLENS_PREWARM_ROOT"])
targets = [
    ("RoBERTa classifier", "app.ml.transformer_classifier", "available"),
    ("SBERT embeddings", "app.ml.semantic_aligner", "available"),
    ("SQuAD2 QA", "app.ml.qa_spoiler", "available"),
    ("NLI CrossEncoder", "app.ml.nli_verifier", "available"),
    ("RapidOCR", "app.ml.thumbnail_ocr", "available"),
]
failures = []
for label, mod_name, fn_name in targets:
    print(f"[BAITLENS SETUP] pre-warming {label} ...", flush=True)
    try:
        mod = importlib.import_module(mod_name)
        ok = getattr(mod, fn_name)()
        print(f"[BAITLENS SETUP] {label}: {'ready' if ok else 'UNAVAILABLE'}", flush=True)
        if not ok:
            failures.append(label)
    except Exception as exc:
        print(f"[BAITLENS ERROR] {label} pre-warm failed: {type(exc).__name__}: {exc}", flush=True)
        failures.append(label)
print("[BAITLENS SETUP] pre-warming faster-whisper (base, int8) ...", flush=True)
try:
    from app.services.youtube_analyzer import _get_whisper_model
    _get_whisper_model()
    print("[BAITLENS SETUP] faster-whisper: ready", flush=True)
except Exception as exc:
    print(f"[BAITLENS ERROR] faster-whisper pre-warm failed: {type(exc).__name__}: {exc}", flush=True)
    failures.append("faster-whisper")
if failures:
    print(f"[BAITLENS ERROR] pre-warm failures: {', '.join(failures)}", flush=True)
    sys.exit(1)
print("[BAITLENS SETUP] all full-profile models ready.", flush=True)
PYEOF

# --- Frontend dependencies ---
if [ ! -d "$FRONTEND_DIR/node_modules" ] || [ "$FRONTEND_DIR/package-lock.json" -nt "$FRONTEND_DIR/node_modules/.baitlens_lock_stamp" ]; then
  log "installing frontend dependencies (npm ci) ..."
  (cd "$FRONTEND_DIR" && npm ci) || fail "npm ci failed. See output above and retry."
  touch "$FRONTEND_DIR/node_modules/.baitlens_lock_stamp"
else
  log "frontend node_modules up to date, skipping npm ci."
fi

if [ "$SETUP_ONLY" = "1" ]; then
  log "setup complete (--setup-only: servers not started)."
  exit 0
fi

# --- Port checks (never kill unrelated services) ---
backend_is_baitlens() {
  curl -fsS --max-time 3 "http://localhost:${BACKEND_PORT}/api/health" 2>/dev/null | grep -q '"BaitLens"'
}
port_listening() {
  if command -v lsof >/dev/null 2>&1; then lsof -nP -i ":$1" -sTCP:LISTEN >/dev/null 2>&1;
  else python3 -c 'import socket,sys; s=socket.socket(); s.settimeout(1); sys.exit(0 if s.connect_ex(("127.0.0.1", int(sys.argv[1]))) == 0 else 1)' "$1"; fi
}

BACKEND_ALREADY=0
if backend_is_baitlens; then
  BACKEND_ALREADY=1
  log "BaitLens backend already responding on port ${BACKEND_PORT} (reusing it)."
elif port_listening "$BACKEND_PORT"; then
  fail "port ${BACKEND_PORT} is occupied by another process. Stop it, or rerun with BAITLENS_PORT=<free-port> (for example 8019). Nothing was killed."
fi

FRONTEND_ALREADY=0
if curl -fsS --max-time 3 "http://localhost:${FRONTEND_PORT}/" >/dev/null 2>&1; then
  FRONTEND_ALREADY=1
  log "something already responds on frontend port ${FRONTEND_PORT} (reusing it)."
elif port_listening "$FRONTEND_PORT"; then
  fail "port ${FRONTEND_PORT} is occupied by another process. Stop it, or rerun with BAITLENS_WEB_PORT=<free-port> (default 5173)."
fi

# --- Launch backend ---
if [ "$BACKEND_ALREADY" = "0" ]; then
  ENV_ARGS=()
  [ -f "$BACKEND_DIR/.env" ] && ENV_ARGS=(--env-file "$BACKEND_DIR/.env")
  log "starting backend on :${BACKEND_PORT} (log: /tmp/baitlens_backend.log) ..."
  (cd "$BACKEND_DIR" && exec env BAITLENS_MODEL_PROFILE=full "$BACKEND_DIR/.venv/bin/uvicorn" app.main:app --host 0.0.0.0 --port "$BACKEND_PORT" ${ENV_ARGS[@]+"${ENV_ARGS[@]}"}) > >(tee -a /tmp/baitlens_backend.log) 2>&1 &
  BACKEND_PID=$!
fi

# --- Launch frontend ---
if [ "$FRONTEND_ALREADY" = "0" ]; then
  log "starting frontend on :${FRONTEND_PORT} (log: /tmp/baitlens_frontend.log) ..."
  (cd "$FRONTEND_DIR" && exec env VITE_API_URL="http://localhost:${BACKEND_PORT}" npm run dev -- --host --port "$FRONTEND_PORT") > >(tee -a /tmp/baitlens_frontend.log) 2>&1 &
  FRONTEND_PID=$!
fi

# --- Wait for backend health (up to 60s) ---
log "waiting for backend health on :${BACKEND_PORT} ..."
for _ in $(seq 1 60); do
  if curl -fsS --max-time 3 "http://localhost:${BACKEND_PORT}/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
curl -fsS --max-time 5 "http://localhost:${BACKEND_PORT}/api/health" >/dev/null 2>&1 \
  || fail "backend did not become healthy within 60s. See /tmp/baitlens_backend.log."

echo ""
echo "Web App URL:          http://localhost:${FRONTEND_PORT}"
echo "Backend API & Health: http://localhost:${BACKEND_PORT}/api/health"
echo "Chrome Extension path: ${SCRIPT_DIR}/extension"
echo "Log locations:        /tmp/baitlens_backend.log, /tmp/baitlens_frontend.log"
echo "Stop:                 Ctrl+C ends both servers started by this script."
echo ""

if [ "$NO_OPEN" = "0" ]; then
  if [ "$(uname -s)" = "Darwin" ]; then open "http://localhost:${FRONTEND_PORT}" 2>/dev/null || true;
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "http://localhost:${FRONTEND_PORT}" 2>/dev/null || true; fi
fi

if [ -n "${BACKEND_PID:-}" ] || [ -n "${FRONTEND_PID:-}" ]; then
  wait
else
  log "both servers were already running; nothing to supervise. Exiting."
fi
