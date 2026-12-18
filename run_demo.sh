#!/usr/bin/env bash
# BaitLens live demo launcher (full profile). Idempotent: kills stale listeners first.
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
LAN_IP="$(ipconfig getifaddr en1 || ipconfig getifaddr en0)"
pkill -f "uvicorn app.main:app" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true
sleep 1
cd "$ROOT/backend" && (BAITLENS_MODEL_PROFILE=full nohup .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 > /tmp/baitlens_backend.log 2>&1 &)
cd "$ROOT/frontend" && (VITE_API_URL="http://${LAN_IP}:8000" nohup npm run dev -- --host --port 5173 > /tmp/baitlens_frontend.log 2>&1 &)
sleep 5
echo "Backend:  http://${LAN_IP}:8000/health"
echo "Frontend: http://${LAN_IP}:5173"
echo "Stop: pkill -f 'uvicorn app.main' ; pkill -f vite"
