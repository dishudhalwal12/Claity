# BaitLens

Your feed is lowkey lying to you. BaitLens is the friend who pauses the video, reads the fine print, and tells you whether the title earned your next 14 minutes.

It scores the title, the thumbnail, and the transcript together, extracts the actual answer when captions exist, and says "Unverified" out loud when they do not. The core pipeline runs offline with no API key. An optional LLM layer polishes the promise-versus-delivery audit and grounded Q&A. Keys you paste in stay in memory for that one request. They are never written to SQLite, Firestore, or logs.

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

Sign-in is optional for the landing page itself. The workspace (`/app`, `/batch`, `/channels`, `/benchmarks`, `/report`) sits behind the Firebase sign-in wall: signed-out visits land on the wall screen, and the requested route (or a pending `?yt=` deep link) resumes automatically the moment sign-in completes.

## Chrome MV3 extension

The unpacked extension lives in `extension/`. It does two jobs inside YouTube:

1. **Feed cleaner (`anti_clickbait.js`).** Batches visible cards to `/api/scan/feed` (25 per batch) and formats loud ALL-CAPS or punctuated titles into Title Case. Original thumbnails stay visible until replacement frames finish decoding. Portrait Shorts are skipped. Every modified card gets a top-left dot that toggles between the cleaned card and the original.
2. **In-player sticker and Q&A drawer (`player_sticker.js`).** Mounts inside `#movie_player` so it stays visible in fullscreen and ignores YouTube's autohiding controls. It has two tabs: **Verdict** (risk %, honesty /10, AI slop /10, promise vs. delivery, spoiler, jump link, and a `Transcribe Audio (Whisper)` action when captions are missing) and **Ask Video** (grounded Q&A with clickable timestamp chips). Keyboard events stop in capture phase so `Space`, `K`, `F`, `M`, and `Esc` never fire playback shortcuts while typing.

To avoid YouTube blocking server-side caption fetches (`IpBlocked`), `page_bridge.js` runs in the `MAIN` world on `youtube.com` tabs, intercepts signed `/api/timedtext` URLs, and forwards caption segments, duration, and description through `content.js` and `background.js`.

All LLM traffic goes through the BaitLens backend. API keys entered in the popup stay in `chrome.storage.local` and are attached per request only.

Supported provider presets in `popup.js`:

- Google AI Studio (free tier, `gemini-3.5-flash-lite` default; paid tier, `gemini-3.8-flash` default)
- OpenCode Go (`deepseek-v4.1-flash-fast` default)
- OpenRouter (`deepseek/deepseek-chat` default)
- Groq (`llama-3.3-70b-versatile` default)
- Custom OpenAI-compatible base URL
- Server default (offline ML or server `.env`)

### Local install

1. Start BaitLens with `Start BaitLens.command` or `./setup_and_run.sh`.
2. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked**, and select `extension/`.
3. Open the popup, confirm Backend URL is `http://localhost:8019` (or your hosted API URL), and click **Test Connection**. On the landing page, the **Chrome Extension** button does this for you: Chromium browsers save a ready-to-load `BaitLens-Extension/` folder via the directory picker, and other browsers download `baitlens-extension.zip` (built by `frontend/scripts/bundle-extension.mjs`).

## Web app and Android APK

Routes in `frontend/src/App.tsx` (all workspace routes sit behind the sign-in wall described above):

- `/`: Landing page with the before/after feed wipe slider, tactile hardware pipeline section, the `/#extension` showcase, and verified benchmark numbers.
- `/?yt=<url>`: Preserved through sign-in, then rewritten to `/app?yt=<url>` so links from the extension auto-scan once you are signed in.
- `/app`: Analyzer workbench: optional AI provider drawer, embedded YouTube player with seek-to-citation, packaging before/after comparison, and tabbed evidence (Verdict, Claim Audit with NLI, XAI with token highlights and the 5-model ensemble, Visual Forensics with OCR, Ask Video chat). Headline and side-by-side Compare modes included.
- `/batch`: SQLite scan history with KPI cards (total scans, clickbait rate, average honesty, average AI slop across full scans), SVG/CSS charts, filters, sorting, and CSV batch scoring with formula-injection neutralization.
- `/channels`: Channel credibility tracker backed by `GET /api/channels/summary`, grading each channel A through F using `0.65 * avg_risk_score + 0.35 * (clickbait_rate * 100)` (`A < 25`, `B < 40`, `C < 55`, `D < 70`, `F >= 70`), with watchlist pinning and quick re-scan.
- `/benchmarks`: Live metrics from `backend/artifacts/evaluation_report.json` with ROC curves, F1/AUC bar charts, feature weights, confusion matrices, and Adversarial-20 results.
- `/report`: Downloadable Markdown, CSV, and JSON report pack.

Every verdict card includes **Save to Collection** (`Watch Later`, `Flagged Bait`, `Research Corpus`, `Verified Good`), Copy Markdown, JSON Evidence download, and Print / Save PDF styles. Signed-in saves also persist to Firestore (`users/{uid}/scans`, `collections`, `watchlist`, `qaThreads`) under owner-only security rules. Press `Cmd+K` (`Ctrl+K`) anywhere to jump between views (sign-in required).

The Capacitor Android app (`frontend/android/`) registers an `ACTION_SEND` share intent in `ShareIntentPlugin.java` so sharing a YouTube link from the mobile YouTube app opens `ShareResult` and scans it automatically.

---

## Technical half: fusion, features, benchmarks, stress results

### Multimodal risk fusion

Full-evidence scans fuse the three subscores as

$$
R_{\text{mm}} = \text{clip}_{[0,100]}\!\left(0.55\,S_{\text{title}} + 0.30\,S_{\text{visual}} + 0.15\,S_{\text{mismatch}}\right)
$$

When transcript and description evidence are absent (`evidence_status = packaging_only`), the mismatch term is dropped and the remaining weights renormalize honestly instead of fabricating a mismatch score:

$$
R_{\text{pkg}} = 0.65\,S_{\text{title}} + 0.35\,S_{\text{visual}}
$$

Honesty (/10), AI Slop (/10), and content-mismatch are reported as `null` in that state and the verdict reads **Unverified**.

### Feature engineering space

- **Lexical/syntactic vector.** Each title is mapped to $\mathbf{x} \in \mathbb{R}^{18}$: caps ratio, punctuation and exclamation density, curiosity-gap triggers, superlative counts, second-person pronouns, sentiment polarity, readability (FK grade), baitness lexicon hits, and related psycholinguistic signals. TF-IDF character and word n-grams feed the classical ensemble alongside $\mathbf{x}$.
- **Semantic alignment.** Title and transcript chunks are embedded in $\mathbb{R}^{384}$ (all-MiniLM-L6-v2, full profile) and aligned with sliding-window cosine similarity; extractive span QA (SQuAD2) localizes the payoff timestamp. Lite profile substitutes TF-IDF cosine.
- **Claim verification.** A cross-encoder NLI model scores premise (transcript) against hypothesis (title claim) into entailment, neutral, and contradiction probabilities, which feed the mismatch subscore and the promise-vs-delivery audit.
- **Visual forensics.** Deterministic Pillow measurements over the thumbnail: HSV saturation statistics, shock-palette ratio, brightness, contrast, Sobel edge density, Laplacian variance, and RapidOCR text extraction with a thumbnail-text bait score, combined into a visual exaggeration score in $[0,100]$.
- **Dual-axis slop.** AI Slop (1-10) quantifies filler density, repetition ratio, and payoff-delay structure independently of clickbait risk, so a boring-but-honest video and a hype-heavy one are never conflated.

### Verified benchmarks

Source: `backend/artifacts/evaluation_report.json`. Dataset `christinacdl/clickbait_detection_dataset`, $n = 37{,}870$ (train 30,296, validation 3,787, test 3,787; 20,020 clickbait, 17,850 genuine; 120 spoiler pairs; seed 42; stratified holdout, 5-fold CV for classical models).

| ID | Model | Accuracy | Precision | Recall | F1 | ROC-AUC | 5-Fold CV | Avg Inference (ms) | Adversarial-20 |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|
| M1 | Logistic Regression | 0.9527 | 0.9615 | 0.9486 | 0.9550 | 0.9907 | 0.9534 ± 0.0023 | 0.035 | 19/20 |
| M2 | Linear SVM (Calibrated) | 0.9525 | 0.9620 | 0.9476 | 0.9547 | 0.9905 | 0.9537 ± 0.0023 | 0.038 | 19/20 |
| M3 | Random Forest | 0.9527 | 0.9629 | 0.9471 | 0.9549 | 0.9876 | 0.9510 ± 0.0018 | 0.168 | 17/20 |
| M4 | HistGradientBoosting | 0.9554 | 0.9626 | 0.9525 | 0.9576 | 0.9908 | 0.9566 ± 0.0015 | 0.106 | 18/20 |
| M5 | Transformer Classifier (RoBERTa-125M) | 0.9847 | 0.9865 | 0.9845 | 0.9855 | 0.9982 | held-out test split | 1.233 | 20/20 |

M5 detail: Accuracy 0.9847, Precision 0.9865, Recall 0.9845, F1 0.9855, ROC-AUC 0.9982 on the held-out split (confusion matrix [[1758, 27], [31, 1971]]). Adversarial-20 covers 20 fixed YouTube titles including 5 Indian/Hinglish cases: M5 scores 20/20 (Indian 5/5, 0 FP, 0 FN); M1 and M2 score 19/20 (Indian 5/5, FP [13]); M4 scores 18/20 (Indian 5/5, FP [13], FN [1]); M3 scores 17/20 (Indian 4/5, FP [13, 15], FN [1]).

PR-AUC is not stored in `evaluation_report.json` (ROC-AUC and the ROC curves are), so the table reports the verified ROC-AUC column rather than reconstructed PR values. The downloadable report pack (`/report`) carries the full metric set.

### Architecture and auth flows

```mermaid
flowchart TD
    A[Chrome MV3 in-tab caption bridge] -->|signed timedtext + metadata| B[background.js proxy]
    C[Web app /app] -->|scan + ask requests| D[FastAPI :8019]
    E[Android APK share intent] --> D
    B --> D
    D --> F[Parallel extractors: title features, thumbnail OCR/visual, transcript retrieval, NLI, Whisper fallback]
    F --> G[5-model ensemble + multimodal fusion R_mm]
    G --> H[(SQLite WAL)]
    G --> I[(Firestore when signed in)]
```

```text
Chrome MV3 bridge / Web / APK
        |
        v
   FastAPI :8019
        |
        +--> title extractor: TF-IDF + R18 lexical features -> M1-M5 ensemble
        +--> visual extractor: Pillow HSV/Sobel/Laplacian + RapidOCR
        +--> transcript: SBERT retrieval + SQuAD2 QA + DeBERTa NLI
        +--> fusion: R_mm (or R_pkg when evidence is packaging-only)
        |
        +--> SQLite WAL (history, saved scans)
        +--> Firestore users/{uid}/* (signed-in sync)
```

```mermaid
flowchart TD
    A[Sign-In Wall] --> B{Firebase user?}
    B -->|no| C[Google popup or email/password]
    C --> D[ID token issued]
    D --> B
    B -->|yes| E[Workspace routes unlocked]
    E --> F[SSRF guard: scheme, DNS resolution, redirect re-checks]
    F --> G[Per-request LLM key isolation: memory only]
    G --> H[Rate-limit buckets per IP]
    H --> I[Scan / ask / feed handlers]
```

```text
Signed-out click or deep link
        |
        v
Sign-In Wall (pending action/route queued, ?yt= preserved)
        |
        +--> Google popup / email auth --> ID token --> queue resumes
        |
        v
Workspace: SSRF guard -> rate limiter -> handler
(per-request keys never persist; server keys stay in backend env)
```

### Stress-test results (measured, scratch DB)

Backend stress (`backend/scripts/stress_test.py`, isolated `sqlite:////tmp/baitlens_stress.db`, lite profile, ASGI transport):

| Suite | Result |
|---|---|
| WAL concurrency storm, 50 concurrent mixed requests (`/api/scan/feed`, `/api/scans`, `/api/channels/summary`, `/api/health`) | 46.6 req/s, wall 1.074 s, p50 36.5 ms, p95 1062.9 ms, p99 1068.6 ms (p95+ includes first-hit model warmup in the scratch run), **0** 5xx, **0** database-locked errors |
| Rate limiter burst, 75 posts to the scan bucket (limit 60/min/IP) | **25× HTTP 429**, 0× 5xx, `/api/health` still 200 afterwards |
| SSRF payloads (loopback, link-local metadata IP, IPv6 loopback, `file://`, `javascript:`) | 5/5 clean HTTP 400, no stack traces |
| SQLi / XSS / oversized / emoji fuzz on title intake | SQLi and XSS payloads scanned cleanly (200), 50,000-char title rejected 422, forged Bearer JWT rejected (503 in the scratch env where server auth is unconfigured; 401 when `FIREBASE_PROJECT_ID` is set): **11/11 fuzz probes passed, 0 crashes** |
| Regression suites | `pytest -q` 115 passed (full profile) and 115 passed (`BAITLENS_MODEL_PROFILE=lite`) |

Frontend/UI stress (Playwright, Chrome): 20-point slider drags, snap-pill hammering, 20× keycap/knob/play-pause toggles in the hardware section, and repeated full-page scroll storms produced **0 console errors, 0 page errors, no WebGL context loss, and 0px horizontal overflow** at 1440×900, 1280×800, and 390×844. Sign-in wall penetration: Launch Analyzer, Launch App, Chrome Extension, the copy-script action, Cmd+K, and direct visits to `/app`, `/batch`, `/channels`, `/benchmarks`, and `/report` all block cleanly while signed out.

## Deployment and configuration

### Frontend (Vercel)

`frontend/vercel.json` sets SPA fallback rewrites and security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and a `Content-Security-Policy` allowing Firebase Auth, YouTube thumbnails, and configured backend origins).

Copy `frontend/.env.example` to set:

- `VITE_API_URL` (defaults to `http://localhost:8019`; users can also override in the header status pill with `https://` or `http://localhost`/`127.0.0.1` only)
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`

Firebase setup for sign-in and sync:

1. Authentication → Sign-in method: enable **Email/Password** and **Google**.
2. Authentication → Settings → Authorized domains: add `localhost` and your Vercel domain.
3. Deploy the owner-only rules: `npx firebase-tools deploy --only firestore:rules --project baitlens` (`firestore.rules` at the repo root, `firebase.json` included).
4. Set `FIREBASE_PROJECT_ID` in `backend/.env` so `/api/me/*` verifies ID tokens instead of returning 503.

### Backend (Render lite vs. Docker full)

- `render.yaml` + `backend/Dockerfile` run `BAITLENS_MODEL_PROFILE=lite` (512 MB safe, no `torch`, `transformers`, `sentence-transformers`, `faster-whisper`, or `rapidocr-onnxruntime`).
- `backend/Dockerfile.full` installs `ffmpeg` and `requirements-full.txt` for `BAITLENS_MODEL_PROFILE=full`.
- Set `FIREBASE_PROJECT_ID` to enable server-side Firebase ID token verification for `/api/me/*` (returns `401` on invalid/missing tokens, `403` on cross-user access, and `503` when unconfigured; the web app falls back to `localStorage` labeled "Local browser sync" when `/api/me/*` returns `503`).
- Optional `CORS_ALLOWED_ORIGINS` comma-separated allowlist (defaults to `*` for local and Android WebView dev compatibility).

### Multi-provider LLM configuration (`backend/.env.example`)

One provider per request, resolved exactly. There is no silent hopping between providers or models: a configured failure logs one `[BAITLENS ERROR]` line with secrets redacted and surfaces `llm_error` in the response. An unconfigured provider is a clean state, not an error.

- `LLM_PROVIDER`: `auto` (default legacy chain), `opencode_go`, `openrouter`, `groq`, or `google_ai_studio`. An explicit value pins that provider on the server; a missing key stays unconfigured instead of falling through to another provider.
- `LLM_MODEL`: optional explicit model override for the selected provider.
- OpenCode Go: `OPENCODE_GO_API_KEY`, base `https://opencode.ai/inference/go/v1`, `Authorization: Bearer` plus `x-opencode-session` UUID and `User-Agent: BaitLens/1.0`. Defaults to `deepseek-v4.1-flash-fast`.
- OpenRouter: `OPENROUTER_API_KEY`, base `https://openrouter.ai/api/v1`, `Authorization: Bearer` plus `HTTP-Referer: https://baitlens.local` and `X-Title: BaitLens`. Defaults to `deepseek/deepseek-chat`.
- Groq: `GROQ_API_KEY`, base `https://api.groq.com/openai/v1`, `Authorization: Bearer`. Defaults to `llama-3.3-70b-versatile`.
- Google AI Studio: `GEMINI_API_KEY`, sent only via the `x-goog-api-key` header to `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, never in the URL. Defaults follow the existing free/paid tier handling.
- Legacy `LLM_BASE_URL` / `LLM_API_KEY` / `OPENAI_*` variables still work under `auto` and the `opencode_console`/`openai_compat` provider names.
- `GET /api/health` exposes `configured_providers` (names only), `active_provider`, and `active_model`. `POST /api/llm/test` runs a one-shot connectivity check for the Analyzer drawer.

## Known limitations and design choices

- **Server-side YouTube caption blocks.** Cloud IPs frequently receive `IpBlocked` from `youtube-transcript-api`. Inside Chrome, the in-tab caption bridge reads captions directly from your browser tab. From the standalone web app or APK, if captions and description are both absent, BaitLens returns `evidence_status: "packaging_only"`, `verdict: "Unverified"`, and `null` for `honesty_score_10`, `content_mismatch`, and `ai_slop_score_10` instead of inventing scores.
- **No silent fallbacks.** Configured AI or full-profile ML failures are logged once as `[BAITLENS ERROR] <component>: ...` with secrets redacted, returned in `errors[]` (and mirrored to `llm_error` for LLM failures), and never cached in the YouTube scan response cache.
- **Lite vs. full profile.** Lite mode skips RoBERTa, SBERT, SQuAD2 QA, DeBERTa NLI, RapidOCR, and Whisper. It runs TF-IDF alignment and the 18-feature classical ensemble only.
- **English-first training data.** Headline models were trained primarily on English news and clickbait headlines, though Adversarial-20 includes 5 Indian/Hinglish cases.

## Models and open-source attributions

### Built & trained from scratch for BaitLens

- **18-feature linguistic extractor**: caps ratio, punctuation density, curiosity-gap triggers, superlatives, sentiment polarity, readability, and related signals computed locally.
- **BaitLens Classical Ensemble**: Logistic Regression, calibrated Linear SVM, Random Forest, and HistGradientBoosting trained on TF-IDF n-grams plus the 18 engineered features (37,870 rows; ROC/PR/F1/confusion-matrix and Adversarial-20 benchmarks in the report pack).
- **BaitLens Multimodal Engine**: weighted fusion of title, visual, and mismatch subscores into the final risk verdict.
- **BaitLens Visual Forensics**: Pillow-based saturation, shock-palette, brightness, contrast, and edge-density measurements over thumbnails.
- **Honest `packaging_only` verifier**: withholds honesty/mismatch scores when no transcript exists instead of inventing them.
- FastAPI + SQLite WAL backend, React workbench, Chrome MV3 extension, and Capacitor Android APK.

### Pretrained open-source base models used locally (transfer learning / benchmarks)

- [`christinacdl/clickbait_detection_dataset`](https://huggingface.co/datasets/christinacdl/clickbait_detection_dataset): primary training and evaluation corpus (`n = 37,870`).
- [`ENTUM-AI/roberta-clickbait-classifier`](https://huggingface.co/ENTUM-AI/roberta-clickbait-classifier): local transformer title classifier (full profile).
- [`sentence-transformers/all-MiniLM-L6-v2`](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2): semantic title-to-transcript alignment and chunk retrieval (full profile).
- [`deepset/roberta-base-squad2`](https://huggingface.co/deepset/roberta-base-squad2): extractive QA spoiler span extraction (full profile).
- [`cross-encoder/nli-deberta-v3-xsmall`](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall): headline-vs-transcript contradiction checking (full profile).
- [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper): optional local audio transcription when captions are unavailable (full profile, requires `ffmpeg`).
- [`rapidocr-onnxruntime`](https://github.com/RapidAI/RapidOCR): optional local thumbnail text extraction (full profile).

Pretrained weights above are used as-is via download (transfer learning); no claim is made that foundation weights were trained from scratch. The `BAITLENS_*_MODEL` environment variables remain configurable with the verified upstream defaults.
