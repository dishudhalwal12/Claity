#!/usr/bin/env bash
# BaitLens live demo launcher (full profile). Never kills unrelated services.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
BACKEND_PORT="${BAITLENS_PORT:-8019}"
FRONTEND_PORT="${BAITLENS_WEB_PORT:-5173}"

if lsof -nP -i ":${BACKEND_PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[BAITLENS] Port ${BACKEND_PORT} already in use; refusing to kill unknown process." >&2
  exit 1
fi
if lsof -nP -i ":${FRONTEND_PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[BAITLENS] Port ${FRONTEND_PORT} already in use; refusing to kill unknown process." >&2
  exit 1
fi

ENV_ARGS=()
if [ -f "$ROOT/backend/.env" ]; then
  ENV_ARGS=(--env-file "$ROOT/backend/.env")
fi

(cd "$ROOT/backend" && nohup env BAITLENS_MODEL_PROFILE=full .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$BACKEND_PORT" ${ENV_ARGS[@]+"${ENV_ARGS[@]}"} > /tmp/baitlens_backend.log 2>&1 &)
(cd "$ROOT/frontend" && nohup env VITE_API_URL="http://localhost:${BACKEND_PORT}" npm run dev -- --host --port "$FRONTEND_PORT" > /tmp/baitlens_frontend.log 2>&1 &)
sleep 3
echo "Backend:  http://localhost:${BACKEND_PORT}/api/health"
echo "Frontend: http://localhost:${FRONTEND_PORT}"
echo "Logs:     /tmp/baitlens_backend.log, /tmp/baitlens_frontend.log"
