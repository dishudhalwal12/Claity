# BaitLens

BaitLens checks clickbait across YouTube videos, news headlines, and articles. It scores the title, thumbnail, and transcript separately, extracts the factual answer when captions or article text exist, and shows an explicit `Unverified` state when they do not.

The core scoring pipeline runs offline with no API key. An optional LLM layer (Google AI Studio, OpenCode Go, or an OpenAI-compatible endpoint such as Ollama or LM Studio) polishes the Promise vs. Delivery audit and grounded Q&A. Per-request keys passed from the Chrome extension are kept in memory for that call and are never written to SQLite or logs.

```text
YouTube Tab (page_bridge.js)        Web App (React + Vite)      Android APK (Capacitor)
  signed timedtext + metadata         /, /app, /channels,         ACTION_SEND Share Intent
         |                            /batch, /benchmarks,        to ShareResult
         v                            /report
Chrome MV3 Extension <--------------------+---------------------------+
  (background.js proxy)                   |
         |                                v
         +-----------------------> FastAPI Backend (:8019)
                                     |-- routes.py / me_routes.py (rate limits, cache, SQLite WAL)
                                     |-- services/ (scanner, youtube_analyzer, community_signals,
                                     |              llm_enhancer, url_analyzer, auth, academic_export)
                                     +-- ml/ (18-feature ensemble, RoBERTa, SBERT, SQuAD2 QA,
                                              DeBERTa NLI, RapidOCR, slop detector)
```

## Quick start

### One-click launcher (recommended)

Double-click `Start BaitLens.command` on macOS Finder, or run:

```bash
./setup_and_run.sh
```

The script checks `python3` (3.10+), `node` (18+), `npm`, and `ffmpeg`, creates `backend/.venv`, installs `requirements.txt` and `requirements-full.txt`, pre-warms the full-profile models, installs frontend dependencies, and starts:

- Backend API: `http://localhost:8019` (health check at `/api/health`)
- Frontend web app: `http://localhost:5173`

Existing keys in `backend/.env` are left untouched. Repeat runs skip installs when requirement hashes and lockfiles have not changed, and refuse to kill unrelated processes on occupied ports.

### Manual dev servers

Backend (full profile):

```bash
cd backend
BAITLENS_MODEL_PROFILE=full .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8019 --env-file .env
```

Backend (lite profile, classical ML only, fits in 512 MB RAM):

```bash
cd backend
BAITLENS_MODEL_PROFILE=lite .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8019
```

Frontend:

```bash
cd frontend
npm install
VITE_API_URL=http://localhost:8019 npm run dev -- --port 5173
```

## Chrome MV3 extension

The unpacked extension lives in `extension/`. It does two jobs inside YouTube:

1. **Feed cleaner (`anti_clickbait.js`).** Batches visible cards to `/api/scan/feed` (25 per batch), looks up optional community titles and frames, and formats loud ALL-CAPS or punctuated titles into Title Case. Original thumbnails stay visible until replacement frames finish decoding. Portrait Shorts are skipped. Every modified card gets a top-left dot that toggles between the cleaned card and the original.
2. **In-player sticker and Q&A drawer (`player_sticker.js`).** Mounts inside `#movie_player` so it stays visible in fullscreen and ignores YouTube's autohiding controls. It has two tabs: **Verdict** (risk %, honesty /10, AI slop /10, promise vs. delivery, spoiler, jump link, and a `Transcribe Audio (Whisper)` action when captions are missing) and **Ask Video** (grounded Q&A with clickable timestamp chips). Keyboard events stop in capture phase so `Space`, `K`, `F`, `M`, and `Esc` never fire playback shortcuts while typing.

To avoid YouTube blocking server-side caption fetches (`IpBlocked`), `page_bridge.js` runs in the `MAIN` world on `youtube.com` tabs, intercepts signed `/api/timedtext` URLs, and forwards caption segments, duration, and description through `content.js` and `background.js`.

All LLM traffic goes through the BaitLens backend. API keys entered in the popup stay in `chrome.storage.local` and are attached per request only.

Supported provider presets in `popup.js`:
- Google AI Studio (Free tier, `gemini-3.5-flash-lite` default; Paid tier, `gemini-3.8-flash` default)
- OpenCode Go (`deepseek-v4.1-flash-fast` default)
- Custom OpenAI-compatible base URL
- Server default (offline ML or server `.env`)

### Local install

1. Start BaitLens with `Start BaitLens.command` or `./setup_and_run.sh`.
2. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked**, and select `extension/`.
3. Open the popup, confirm Backend URL is `http://localhost:8019` (or your hosted API URL), and click **Test Connection**.

## Web app and Android APK

Routes in `frontend/src/App.tsx`:

- `/` — Landing page with interactive sample verdict tabs, pipeline overview, the `/#extension` showcase, and verified benchmark numbers.
- `/?yt=<url>` — Preserves the query string and routes immediately to `/app?yt=<url>` so links from the extension auto-scan once.
- `/app` — Main analyzer (`YouTube Video`, `Headline / Article`, and side-by-side `Compare` tab running both scans in parallel via `Promise.allSettled`).
- `/batch` — SQLite scan history with KPI cards (total scans, clickbait rate, average honesty, average AI slop across full scans), SVG/CSS charts, filters, sorting, and CSV batch scoring with formula-injection neutralization.
- `/channels` — Channel credibility tracker backed by `GET /api/channels/summary`, grading each channel A through F using `0.65 * avg_risk_score + 0.35 * (clickbait_rate * 100)` (`A < 25`, `B < 40`, `C < 55`, `D < 70`, `F >= 70`), with watchlist pinning and quick re-scan.
- `/benchmarks` — Live metrics from `backend/artifacts/evaluation_report.json` with ROC curves, F1/AUC bar charts, feature weights, confusion matrices, and Adversarial-20 results.
- `/report` — Downloadable Markdown, CSV, and JSON report pack.

Every verdict card includes **Save to Collection** (`Watch Later`, `Flagged Bait`, `Research Corpus`, `Verified Good`), Copy Markdown, JSON Evidence download, and Print / Save PDF styles. Press `Cmd+K` (`Ctrl+K`) anywhere to jump between views or trigger account actions.

The Capacitor Android app (`frontend/android/`) registers an `ACTION_SEND` share intent in `ShareIntentPlugin.java` so sharing a YouTube link from the mobile YouTube app opens `ShareResult` and scans it automatically.

## Verified benchmarks

All numbers below come directly from `backend/artifacts/evaluation_report.json`.

Dataset: `christinacdl/clickbait_detection_dataset` (`n = 37,870`; train `30,296`, validation `3,787`, test `3,787`; `20,020` clickbait, `17,850` genuine; `120` spoiler pairs; seed `42`; 5-fold CV).

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC | 5-Fold CV | Avg Inference (ms) |
|---|---:|---:|---:|---:|---:|---|---:|
| Logistic Regression | 0.9527 | 0.9615 | 0.9486 | 0.9550 | 0.9907 | 0.9534 ± 0.0023 | 0.035 |
| Linear SVM (Calibrated) | 0.9525 | 0.9620 | 0.9476 | 0.9547 | 0.9905 | 0.9537 ± 0.0023 | 0.038 |
| Random Forest | 0.9527 | 0.9629 | 0.9471 | 0.9549 | 0.9876 | 0.9510 ± 0.0018 | 0.168 |
| HistGradientBoosting (best classical) | 0.9554 | 0.9626 | 0.9525 | 0.9576 | 0.9908 | 0.9566 ± 0.0015 | 0.106 |
| RoBERTa (`ENTUM-AI/roberta-clickbait-classifier`, MPS) | 0.9847 | 0.9865 | 0.9845 | 0.9855 | 0.9982 | held-out test split | 1.233 |

Adversarial-20 benchmark (20 fixed YouTube titles including 5 Indian/Hinglish cases):
- RoBERTa: `20/20` (Indian `5/5`, 0 FP, 0 FN)
- Logistic Regression: `19/20` (Indian `5/5`, FP `[13]`)
- Linear SVM (Calibrated): `19/20` (Indian `5/5`, FP `[13]`)
- HistGradientBoosting: `18/20` (Indian `5/5`, FP `[13]`, FN `[1]`)
- Random Forest: `17/20` (Indian `4/5`, FP `[13, 15]`, FN `[1]`)

## Deployment and configuration

### Frontend (Vercel)

`frontend/vercel.json` sets SPA fallback rewrites and security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and a `Content-Security-Policy` allowing Firebase Auth, YouTube thumbnails, and configured backend origins).

Copy `frontend/.env.example` to set:
- `VITE_API_URL` (defaults to `http://localhost:8019`; users can also override in the header status pill with `https://` or `http://localhost`/`127.0.0.1` only)
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`

In Firebase Console, add `localhost` and your Vercel domain under Authorized Domains.

### Backend (Render lite vs. Docker full)

- `render.yaml` + `backend/Dockerfile` run `BAITLENS_MODEL_PROFILE=lite` (512 MB safe, no `torch`, `transformers`, `sentence-transformers`, `faster-whisper`, or `rapidocr-onnxruntime`).
- `backend/Dockerfile.full` installs `ffmpeg` and `requirements-full.txt` for `BAITLENS_MODEL_PROFILE=full`.
- Set `FIREBASE_PROJECT_ID` to enable server-side Firebase ID token verification for `/api/me/*` (returns `401` on invalid/missing tokens, `403` on cross-user access, and `503` when unconfigured; the web app falls back to `localStorage` labeled `"Local browser sync"` when `/api/me/*` returns `503`).
- Optional `CORS_ALLOWED_ORIGINS` comma-separated allowlist (defaults to `*` for local and Android WebView dev compatibility).

### Optional LLM variables (`backend/.env.example`)

- Google AI Studio: `GEMINI_API_KEY` (sent via `x-goog-api-key` header only) and `GEMINI_MODEL`
- OpenCode Go: `LLM_BASE_URL=https://opencode.ai/inference/go/v1`, `LLM_API_KEY`, `LLM_MODEL=deepseek-v4.1-flash-fast` (sent with `Authorization: Bearer`, `x-opencode-session` UUID, and `User-Agent`)
- Local Ollama / LM Studio: `LLM_BASE_URL=http://localhost:11434/v1` or `http://localhost:1234/v1`

## Known limitations and design choices

- **Server-side YouTube caption blocks.** Cloud IPs frequently receive `IpBlocked` from `youtube-transcript-api`. Inside Chrome, the in-tab caption bridge reads captions directly from your browser tab. From the standalone web app or APK, if captions and description are both absent, BaitLens returns `evidence_status: "packaging_only"`, `verdict: "Unverified"`, and `null` for `honesty_score_10`, `content_mismatch`, and `ai_slop_score_10` instead of inventing scores.
- **No silent fallbacks.** Configured AI or full-profile ML failures are logged once as `[BAITLENS ERROR] <component>: ...` with secrets redacted, returned in `errors[]` (and mirrored to `llm_error` for LLM failures), and never cached in the YouTube scan response cache.
- **Lite vs. full profile.** Lite mode skips RoBERTa, SBERT, SQuAD2 QA, DeBERTa NLI, RapidOCR, and Whisper. It runs TF-IDF alignment and the 18-feature classical ensemble only.
- **English-first training data.** Headline models were trained primarily on English news and clickbait headlines, though Adversarial-20 includes 5 Indian/Hinglish examples.

## Models and open-source attributions

### Built & trained from scratch for BaitLens

- **18-feature linguistic extractor** — caps ratio, punctuation density, curiosity-gap triggers, superlatives, sentiment polarity, readability, and related signals computed locally.
- **BaitLens Classical Ensemble** — Logistic Regression, calibrated Linear SVM, Random Forest, and HistGradientBoosting trained on TF-IDF n-grams plus the 18 engineered features (37,870 rows; ROC/PR/F1/confusion-matrix and Adversarial-20 benchmarks in the report pack).
- **BaitLens Multimodal Engine** — weighted fusion of title, visual, and mismatch subscores into the final risk verdict.
- **BaitLens Visual Forensics** — Pillow-based saturation, shock-palette, brightness, contrast, and edge-density measurements over thumbnails.
- **Honest `packaging_only` verifier** — withholds honesty/mismatch scores when no transcript exists instead of inventing them.
- FastAPI + SQLite WAL backend, React workbench, Chrome MV3 extension, and Capacitor Android APK.

### Pretrained open-source base models used locally (transfer learning / benchmarks)

- [`christinacdl/clickbait_detection_dataset`](https://huggingface.co/datasets/christinacdl/clickbait_detection_dataset) — primary training and evaluation corpus (`n = 37,870`).
- [`ENTUM-AI/roberta-clickbait-classifier`](https://huggingface.co/ENTUM-AI/roberta-clickbait-classifier) — local transformer title classifier (full profile).
- [`sentence-transformers/all-MiniLM-L6-v2`](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) — semantic title-to-transcript alignment and chunk retrieval (full profile).
- [`deepset/roberta-base-squad2`](https://huggingface.co/deepset/roberta-base-squad2) — extractive QA spoiler span extraction (full profile).
- [`cross-encoder/nli-deberta-v3-xsmall`](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall) — headline-vs-transcript contradiction checking (full profile).
- [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper) — optional local audio transcription when captions are unavailable (full profile, requires `ffmpeg`).
- [`rapidocr-onnxruntime`](https://github.com/RapidAI/RapidOCR) — optional local thumbnail text extraction (full profile).

Pretrained weights above are used as-is via download (transfer learning); no claim is made that foundation weights were trained from scratch. The `BAITLENS_*_MODEL` environment variables remain configurable with the verified upstream defaults.
