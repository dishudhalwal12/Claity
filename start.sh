#!/usr/bin/env bash
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
if [ ! -d backend/.venv ]; then python3.12 -m venv backend/.venv; fi
backend/.venv/bin/pip install -q -r backend/requirements.txt
if [ ! -f backend/artifacts/model_bundle.joblib ]; then
  (cd backend && .venv/bin/python -m app.ml.trainer)
fi
(cd frontend && npm install --silent && npm install-scripts approve esbuild >/dev/null 2>&1 || true)
echo "Starting BaitLens backend  -> http://localhost:8000  (docs: http://localhost:8000/docs)"
echo "Starting BaitLens frontend -> http://localhost:5173"
(cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000) &
BPID=$!
(cd frontend && npm run dev) &
FPID=$!
trap "kill $BPID $FPID 2>/dev/null || true" EXIT INT TERM
wait
