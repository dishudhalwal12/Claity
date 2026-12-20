#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
BACKEND_PORT="${BAITLENS_PORT:-8019}"
FRONTEND_PORT="${BAITLENS_WEB_PORT:-5173}"
if [ ! -d backend/.venv ]; then python3 -m venv backend/.venv; fi
backend/.venv/bin/pip install -q -r backend/requirements.txt
if [ ! -f backend/artifacts/model_bundle.joblib ]; then
  (cd backend && .venv/bin/python -m app.ml.trainer)
fi
(cd frontend && npm install --silent)
echo "Starting BaitLens backend  -> http://localhost:${BACKEND_PORT}  (docs: http://localhost:${BACKEND_PORT}/docs)"
echo "Starting BaitLens frontend -> http://localhost:${FRONTEND_PORT}"
(cd backend && BAITLENS_MODEL_PROFILE="${BAITLENS_MODEL_PROFILE:-full}" .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$BACKEND_PORT") &
BPID=$!
(cd frontend && VITE_API_URL="http://localhost:${BACKEND_PORT}" npm run dev -- --port "$FRONTEND_PORT") &
FPID=$!
trap 'kill "$BPID" "$FPID" 2>/dev/null || true' EXIT INT TERM
wait
