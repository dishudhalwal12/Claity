# BaitLens — Clickbait Detection, Spoiling & Media Integrity Platform

Dark-glass + electric-indigo platform replicating the reference UI: floating glass cards with pop-out glowing source circles, a central `XX%` Hero Verdict card with 4 sub-scores and the signature 44-tick coral→white→cyan meter, top chrome (`Live Scanner | Research Lab`) and the solid bottom dock with 7 circular tabs (active = white circle).

**100% local, zero API key required.** Optional env-gated LLM spoiler enrichment (`OPENAI_API_KEY`/`GEMINI_API_KEY`) falls back to the local engine.

## Quick start (one command)
```bash
./start.sh
# Frontend  http://localhost:5173
# Backend   http://localhost:8000/docs   ·   health: http://localhost:8000/health
```
Or manually: `make setup && make train && make start` (see `Makefile`).

## Verified results (seed 42, reproduced by training)
Bundled corpus: 2,400 headlines (1,200 clickbait / 1,200 genuine, incl. borderline shared-template items) + 120 spoiler pairs. Stratified 80/20 + 5-fold CV.

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---|---|---|---|---|
| Logistic Regression (best) | 0.9521 | 0.9780 | 0.9250 | 0.9507 | 0.9953 |
| Linear SVM (Calibrated) | 0.9479 | 0.9778 | 0.9167 | 0.9462 | 0.9953 |
| Random Forest | 0.9417 | 0.9649 | 0.9167 | 0.9402 | 0.9947 |
| HistGradientBoosting (SVD+feats) | 0.9375 | 0.9487 | 0.9250 | 0.9367 | 0.9943 |

Quality gate F1 ≥ 0.88 / ROC-AUC ≥ 0.93 — passed by all four models. Full live numbers: `GET /api/models/benchmarks`, UI `/benchmarks`.

## Architecture
- `backend/app/ml/` — pure features (18), dataset, trainer, explainer, spoiler, predictor (no HTTP/DB imports)
- `backend/app/services/` — scanner orchestration, SSRF-safe URL fetcher, YouTube/Pillow thumbnail analysis, LLM enhancer, Amity academic export
- `backend/app/api/` — thin FastAPI routers → SQLAlchemy 2 + SQLite (`baitlens.db`, auto-seeded; `DATABASE_URL` for Postgres)
- `frontend/` — React 18 + TypeScript strict (zero `any`) + Vite + Tailwind + Recharts + Lucide + TanStack Query; local `@fontsource` fonts only

## Features
- **Live Scanner** — text / URL / pasted body, token highlights (coral bait / cyan informative), neutral rewrite, headline–body alignment, “Save a Click” spoiler, live 4-model scores
- **YouTube Lab** — URL auto-fetch (oEmbed title/author + server-downloaded `hqdefault` thumbnail + captions via `youtube-transcript-api`), or image upload; Pillow shock-palette/saturation/contrast/edge heuristics → multimodal score
- **Spoiler Studio** — Webis-22 style Phrase/Passage/Multi-part extraction, 6 classic examples
- **Batch & History** — CSV upload or 1-click demo, scored-CSV export, searchable persistent history
- **ML Benchmarks & XAI** — comparison table, confusion heatmaps, ROC curves, CV, top-15 features, tactic breakdown, PNG/CSV downloads
- **Academic Report Studio** — 1-click Amity University Online pack (`.md` + `.csv` + `.json` via `GET /api/research/export-report?fmt=…`) with live Chapter 4 tables and APA citations (Chakraborty et al. 2016, Webis-Clickbait-17/22, multimodal research)

## Phase 2 — Hosted API, real YouTube ingest & Android APK
- **YouTube ingest (backend):** URL scans now auto-fetch the oEmbed title/author (oEmbed title wins over manual), download thumbnail bytes server-side from the canonical `i.ytimg.com/hqdefault.jpg` (host-validated, 5s/2MB caps) for Pillow visual scoring, and retrieve English captions via `youtube-transcript-api` for title–transcript alignment. Failures degrade gracefully (`thumbnail_source`/`transcript_status` in the response); nothing upstream can fail the scan. Per-video results are cached 1h; scan endpoints are rate-limited per bucket (scan 60, ask 120, feed 180 req/min/IP since Phase 5; `RATE_LIMIT_ENABLED=false` disables, e.g. in tests).
- **Hosted API (Render):** `backend/Dockerfile` + root `render.yaml` Blueprint — single-worker uvicorn on `$PORT`, `/health` health check, SQLite on a persistent disk at `/var/data`. Deploy: import this repo in Render and apply the Blueprint; all LLM keys stay optional/unset.
- **Android APK (Capacitor):** the React app wrapped with Capacitor (`frontend/capacitor.config.ts`, appId `com.baitlens.app`). `MainActivity` registers an `ACTION_SEND` (`text/plain`) intent filter plus a small `ShareIntentPlugin` that hands shared text (YouTube app → Share → BaitLens) to a full-screen verdict view which auto-calls `POST /api/scan/youtube`.
```bash
cd frontend && CAPACITOR_BUILD=1 VITE_API_URL=https://<your-render-service>.onrender.com npm run build && npx cap sync android
cd android && ./gradlew assembleDebug   # needs JDK 21 + Android SDK; first run downloads Gradle
# APK -> android/app/build/outputs/apk/debug/app-debug.apk  (sideload it)
```
Notes: `VITE_API_URL` is baked in at build time (rebuild the APK to change backends; a LAN demo build can point at `http://<mac-lan-ip>:8000` — cleartext HTTP is enabled in the manifest for this, remove before any store release). The WebView origin is `http://localhost` (`androidScheme: "http"`) so both LAN-http and Render-https APIs are reachable; the backend enables `allow_private_network` CORS for WebView preflights to LAN hosts.

## Tests
```bash
cd backend && .venv/bin/python -m pytest tests -v   # 97 passed (65 pre-Phase-5 + 32 Phase 5/transparency)
cd frontend && npm run test && npx tsc --noEmit && npm run build  # 21 passed, 0 TS errors
```
## Chrome Extension (Phase 4)
1. Open `chrome://extensions` and enable **Developer mode** (top right).
2. Click **Load unpacked** and select the repo's `extension/` folder.
3. Pin **BaitLens Checker**; on any `youtube.com/watch` page use the frosted
   “Check BaitLens” pill or right‑click → “Check with BaitLens” to open the
   web app auto‑scan. Configure web/API URLs in the extension popup.

Custom corpus training: `cd backend && .venv/bin/python scripts/train_custom.py your.csv` (columns `headline,label`).
Android share flow verified on an emulator (`adb shell am start -a android.intent.action.SEND ... --es android.intent.extra.TEXT <youtube-url>`): cold-start share renders the verdict with real thumbnail/transcript data.

## Phase 5 — Full Chrome Extension, Backend & AI Provider Overhaul
- **Extension rebuild (`extension/`, MV3 v2.0.0, no build step):** DeArrow-style anti-clickbait replacement on Home/Search/Sidebar/Watch (community titles/thumbnails via k-anonymity hash-prefix buckets, `hq2.jpg` frame fallback, verdict badge with non-navigating show-original toggle, live ON/OFF from popup), plus a **fullscreen-safe floating Q&A sticker** mounted inside `#movie_player` (verdict drawer with Promise/Delivery card, spoiler + seek, and a multi-turn Ask Video chat with clickable timestamp citations; capture-phase keyboard isolation so typing never triggers YouTube shortcuts). The background service worker is the single fetch gateway (LRU cache + in-flight dedupe); the popup (pure DOM construction, zero unsafe markup injection) holds toggles, Quick Check, and provider/key/URL settings. Icons generated with Pillow in `extension/icons/`.
- **Backend for the extension:** `POST /api/scan/feed` (title-only classical batch, no transcript/thumbnail downloads), top-level **`delivery_card`** on `/api/scan/youtube` (Honesty /10, Promise, Delivery, Gap, Padding, independent AI-Slop /10 — always populated, offline included), multi-turn `/api/scan/youtube/ask` (history ≤8 turns, grounded AI answers with `[MM:SS]` citations + provider/model attribution, local SBERT/QA fallback), bucketed rate limits (scan 60 / ask 120 / feed 180 per min/IP), and `GET /api/health` metadata (`model_profile`, `server_llm_enabled`) alongside legacy `/health`.
- **AI providers:** Google AI Studio (free chain `gemini-3.5-flash-lite` → `gemini-2.5-flash-lite` → `gemini-3.8-flash`; paid chain reversed; `x-goog-api-key` header auth, structured-JSON `responseMimeType`) and OpenCode Go (`/inference/go/v1`, DeepSeek/Qwen/GLM/MiniMax/Gemini-Argon chain, `response_format` with 400-retry), plus OpenCode Console/OpenAI-compatible endpoints. Per-request user keys from the extension are honored in-memory only — never persisted, logged, or echoed (SSRF-validated custom base URLs; blank keys fall through to server env). 429/503/404 model fallback with backoff, 1-hour response cache, and 12k-char prompt budgeting included.
- **Verified (Dec 18):** backend 97 pytest (lite suite; see CONTEXT.md §11 for the full-profile note), frontend 21 vitest + `tsc` clean + build OK, 50-request live concurrency hammer 50/50 valid (feed p50 91 ms), Chromium MV3 extension E2E 10/10 (feed replacement, show-original, SPA recycle, real fullscreen sticker, zero keyboard leaks, citation seek, Escape, popup Test Connection), web check 0 console errors / 0px overflow at 1280×800 and 390×844, APK rebuilt with JDK 21. Live dev stack in this workspace: backend :8019 (Chrome extension default), frontend :5173; packaging-only evidence + on-demand force_whisper transcription included.
