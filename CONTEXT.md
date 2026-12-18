# BaitLens — Project Context for Technical Report

> Purpose: this document is the factual source material for writing the BaitLens academic/project report (Abstract, Literature/Problem, Architecture, Methodology, Implementation, Testing, Challenges, Limitations, Future Scope). Every metric, path, endpoint, and count below was verified directly against the repository (`backend/artifacts/evaluation_report.json`, `backend/app/api/routes.py`, `backend/app/ml/*`, `backend/app/services/youtube_analyzer.py`, `frontend/capacitor.config.ts`, `frontend/android/.../MainActivity.java`, `frontend/src/views/ShareResult.tsx`, `render.yaml`, `backend/Dockerfile`, and the two test suites). Items are explicitly marked **Implemented & Verified**, **Configured (Pending Deployment)**, or **Planned / Future Scope**. **Phase 3 update:** classical models retrained on the real `christinacdl/clickbait_detection_dataset` (official splits), plus a lazy-loaded local DL layer (RoBERTa / SBERT / QA / faster-whisper) behind `BAITLENS_MODEL_PROFILE=full|lite` and an optional structured cloud-LLM auditor (`ai_audit`). All Phase-3 numbers below were measured by running the training script, both test suites, and live lite/full smoke scans.

---

## 1. Project Overview & Problem Statement

**Problem.** Clickbait headlines and sensational YouTube titles/thumbnails exploit a *curiosity gap*: the packaging promises something the content does not (fully) deliver. Readers waste clicks, platforms amplify misleading framing, and there is no quick, transparent way for an ordinary user to ask *"is this headline honest, and what is it actually hiding?"* before clicking.

**What BaitLens does.** BaitLens is a multimodal clickbait-detection and content-verification platform. Given a headline, a web-article URL, or a YouTube URL, it:

1. estimates clickbait risk (`0–100` with a verdict),
2. explains the verdict with token-level highlights (which words are "bait", which are informative), four sub-scores, a tactic label, and per-model probabilities,
3. generates a *neutral rewrite* of the headline stripped of sensational language, and
4. extracts a one-line *"spoiler"* — the factual core answer taken from the article body/transcript — so the user can get the information without the click ("Save a Click").

For YouTube it additionally downloads the video thumbnail server-side, scores its visual exaggeration with Pillow pixel statistics, retrieves the video captions, and measures title↔content alignment, combining all three signals into a **multimodal misleading score**.

**Target users:** students/researchers studying media integrity and NLP classification, and general web/mobile users who want a quick pre-click check.

**Mode 1 — Web Dashboard (implemented).** A React single-page app with **4 destinations** (sticky top bar on desktop, compact bottom tab bar on mobile; `frontend/src/App.tsx`). Default landing `/` is **Analyze**.

| View | Purpose |
|---|---|
| Analyze | Unified workspace: `YouTube Video` tab (URL-only by default, manual overrides collapsed) and `Headline / Article` tab (auto-detected headline vs URL). Verdict-first hero card (single pill + risk %, takeaway, spoiler, one neutral rewrite, multimodal bars, friendly meta badges) + collapsed “Technical Details & Model Evidence” (tokens, subscores, 5-model comparison, Pillow diagnostics) |
| History & Batch | CSV upload or built-in demo set scoring, scored-CSV export, persistent searchable/sortable scan history |
| ML Benchmarks | Model comparison table, confusion matrices, ROC curves, cross-validation, top features, tactic breakdown |
| Academic Report | One-click export of report packs (Markdown/CSV/JSON) generated from live evaluation metrics |

**Mode 2 — Android APK (emulator-verified; physical-device QA pending).** The same React app packaged with Capacitor (`appId: "com.baitlens.app"`). The Android app registers an `ACTION_SEND` share target so a user can tap **Share → BaitLens** inside the YouTube mobile app; the shared link is auto-scanned and a verdict screen appears immediately (see §3.2 and §6).

---

## 2. System Architecture & Tech Stack

| Layer | Technology (verified from repo files) |
|---|---|
| **Backend** | Python 3.12, FastAPI (routers in `backend/app/api/routes.py`, app factory + `/health` + DB seeding in `backend/app/main.py`), Uvicorn, Pydantic request models (`backend/app/schemas.py`) |
| **Database / Caching** | SQLAlchemy 2 ORM → SQLite by default (`backend/baitlens.db`; `DATABASE_URL` env var can point elsewhere). One `scans` table stores every scan (headline, scores, verdict, tactic, model, latency, JSON `extra`). Seeded with 12 demo scans on first startup. In-process 1-hour TTL caches in `youtube_analyzer.py` for oEmbed, transcript, and thumbnail-visual results (single-worker assumption) |
| **ML / NLP** | scikit-learn, pandas, NumPy, joblib. Four pipelines over Word TF-IDF + Char TF-IDF + 18 engineered features, serialized to `backend/artifacts/model_bundle.joblib` (12.58MB, `compress=3`); metrics in `evaluation_report.json` (see §4). **Full profile adds local DL** (lazy-loaded, `backend/app/ml/transformer_classifier.py` ENTUM-AI/roberta-clickbait-classifier ≤550MB cap from audit; `semantic_aligner.py` all-MiniLM-L6-v2; `qa_spoiler.py` deepset/roberta-base-squad2), routed by `BAITLENS_MODEL_PROFILE` (`model_profile.py`; default `full`, Render sets `lite`). DL deps live in `backend/requirements-full.txt` + `backend/Dockerfile.full` (ffmpeg included); lite `requirements.txt` unchanged |
| **YouTube / Web Ingestion** | YouTube public **oEmbed** endpoint (title/author/thumbnail URL, no API key), `i.ytimg.com` thumbnail download via httpx (host-validated), `youtube-transcript-api` ≥1.0,<2.0 for captions, Pillow for thumbnail analysis. Generic articles: httpx streaming fetch + BeautifulSoup4/lxml with SSRF guards (`backend/app/services/url_analyzer.py`) |
| **Optional LLM layer** | Detection is fully offline/local. When `OPENAI_API_KEY` or `GEMINI_API_KEY` is set, `llm_enhancer.build_ai_audit()` returns a structured JSON audit (`reasoning`, `contradictions`, `polished_spoiler`, `neutral_title`, `max_tokens>=450`) surfaced as the optional `ai_audit` response field; otherwise the legacy one-line spoiler polish (or pure local answer) applies. Defaults `gpt-4o-mini` / `gemini-2.0-flash`; keys only from env, none in repo |
| **Frontend (web)** | React 18 + TypeScript (strict), Vite 6, Tailwind CSS, TanStack Query, Recharts, Lucide icons, local Fontsource fonts. API base from `VITE_API_URL`, defaulting to `http://localhost:8000` (`frontend/src/api/client.ts`) |
| **Android / Capacitor APK** | Capacitor 9.2 (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`) wrapping the same React build (`webDir: "dist"`, `androidScheme: "http"`), custom Java `ShareIntentPlugin`, `ACTION_SEND` manifest filter. Debug APK built with Gradle (JDK 21 + Android SDK) |
| **Deployment config** | `backend/Dockerfile` (python:3.12-slim, lite deps only, copies `app/` + `artifacts/`, single-worker uvicorn on `$PORT`) + root `render.yaml` (Render Blueprint: Docker web service `baitlens-api`, health check `/health`, 1 GB persistent disk at `/var/data`, `DATABASE_URL=sqlite:////var/data/baitlens.db`, `RATE_LIMIT_ENABLED=true`, **`BAITLENS_MODEL_PROFILE=lite`** for 512MB safety). Full profile: `backend/Dockerfile.full` (installs `requirements-full.txt` + ffmpeg, `BAITLENS_MODEL_PROFILE=full`) for local runs / Hugging Face Spaces (16GB CPU Docker). **Status: Configured (Pending Deployment)** — no Render/Space service provisioned yet; Docker builds not exercised locally (daemon unavailable) |

**Dependencies (exact ranges):** `backend/requirements.txt` (lite) — FastAPI ≥0.115,<1.0; Uvicorn ≥0.30,<1.0; Pydantic ≥2.9,<3.0; SQLAlchemy ≥2.0,<3.0; scikit-learn ≥1.5,<2.0; pandas ≥2.2,<3.0; NumPy ≥1.26,<3.0; BeautifulSoup4 ≥4.12,<5.0; httpx ≥0.27,<1.0; Pillow ≥10.4,<12.0; joblib ≥1.4,<2.0; python-multipart ≥0.0.9,<1.0; lxml ≥5.3,<7.0; youtube-transcript-api ≥1.0,<2.0; pytest ≥8.3,<9.0 (tests). `backend/requirements-full.txt` additionally: torch ≥2.6,<3 (installed 2.15.0), transformers ≥4.40,<6 (5.27.1), sentence-transformers ≥3,<7 (6.3.0), datasets ≥2.18,<6 (5.2.0), faster-whisper ≥1.0,<2 (1.2.1), yt-dlp ≥2024.11 (2026.12.12) — verified versions from the Phase-3 install.
Frontend (`frontend/package.json`): React ^18.3.1, Vite ^6.0.7, TypeScript ^5.7.2, Tailwind (via postcss/autoprefixer), Recharts ^2.15.0, TanStack Query ^5.62.0, Capacitor ^9.2.0.

**Plain-English flow (for the Architecture Diagram and DFD):**

*Architecture diagram boxes:* `User (Web Browser / Android APK)` → `React Frontend (4 views + ShareResult)` → `FastAPI Backend (:8000 → <HOSTED_API_URL> when deployed)` → splits into `ML Predictor (joblib bundle)` and `Services (YouTube oEmbed/thumbnail/transcript, Article fetcher, Scanner orchestration)` → `SQLite scans table`. External systems on the side: `YouTube oEmbed`, `i.ytimg.com`, caption tracks (via youtube-transcript-api), target article websites, and the optional LLM API (spoiler polish only).

*DFD narration:* (1) User submits headline/URL/shared link. (2) Frontend calls the appropriate `POST /api/scan/*` endpoint. (3) Backend extracts content (oEmbed/thumbnail/transcript or article scrape). (4) Predictor scores the title with all four models (best model drives the verdict) and computes features/subscores/tactic. (5) Explainer highlights tokens and builds the neutral rewrite; spoiler engine aligns title↔body and extracts the answer sentence. (6) Multimodal score combines title risk, visual exaggeration, and misalignment for YouTube. (7) Result is persisted to SQLite and returned as JSON; the UI renders the verdict. Batch mode repeats steps 3–7 per CSV row.

---

## 3. End-to-End Workflows (Step-by-Step)

### 3.1 YouTube URL Pipeline — `POST /api/scan/youtube`

1. **Parse `video_id`** with a regex accepting `youtube.com/watch?v=`, `/shorts/`, `/embed/`, `/live/`, and `youtu.be/` forms (`extract_video_id` in `youtube_analyzer.py`).
2. **Fetch oEmbed metadata** (`GET https://www.youtube.com/oembed?format=json`, 5s timeout): title, author, thumbnail URL. Results with a title are cached 1 hour (`fetch_oembed_cached`). On failure, title/author are empty and the thumbnail URL falls back to the canonical `https://i.ytimg.com/vi/{id}/hqdefault.jpg`.
3. **Title precedence:** if a `video_id` is present and oEmbed returns a title, it **wins** over any manually supplied title; the manual title is used only when there is no URL or oEmbed fails. (This matters for the share flow, where only a URL arrives.)
4. **Score the title** via `scan_headline` → classical-ML prediction + explainer (see §4). This runs on the title only.
5. **Thumbnail visual analysis:**
   - If the client uploaded `thumbnail_base64`, it is decoded and analyzed (**upload wins**; invalid images → HTTP 400) and `thumbnail_source = "upload"`.
   - Otherwise the backend downloads bytes itself: the oEmbed `thumbnail_url` is accepted only if its host is `ytimg.com`/`*.ytimg.com` or `googleusercontent.com`/`*.googleusercontent.com` (`resolve_thumbnail_url`); otherwise the canonical `i.ytimg.com` URL is used. Download uses httpx streaming with a **5s timeout, 2 MB cap**, and the **final host after redirects is re-validated**; the bytes go through Pillow `analyze_thumbnail_bytes` (cached 1h per video). Success sets `thumbnail_source = "url"`; any failure leaves `visual = {}` and `thumbnail_source = "none"` — the scan never fails because of the thumbnail.
6. **Transcript fetch** (`youtube-transcript-api`): list captions for the video, prefer **manually created English**, fall back to **auto-generated English**, join snippets, collapse whitespace, **truncate to 15,000 characters**. `ok` and `unavailable` (no/disabled captions) results are cached 1h; transient `error` results are not cached. All failures are caught — transcript problems never fail the scan.
7. **Alignment:** body precedence is *fetched transcript → supplied description → supplied transcript → empty body (= alignment 100)*, scored by the TF-IDF alignment in `ml/spoiler.py`.
8. **Multimodal score** combines title risk, visual exaggeration, and mismatch (formula in §4).
9. **Response additions (backward compatible):** `thumbnail_source` (`url|upload|none`), `transcript_status` (`ok|unavailable|error`), `transcript_char_count`, plus `video_id`, `author`, `thumbnail_url`, `visual`, `multimodal`, `title_description_alignment`. The scan is saved to SQLite (channel `youtube`).
10. **Rate limiting:** all scan POST endpoints share a per-IP limiter of **30 requests/minute** (`rate_limit` dependency in `routes.py`; `RATE_LIMIT_ENABLED=false` disables it, as set in `backend/tests/conftest.py`).

The sibling endpoint `POST /api/scan/youtube-upload` accepts a multipart thumbnail file (+ optional title/description), always reports `thumbnail_source: "upload"`, `transcript_status: "unavailable"`, `transcript_char_count: 0`.

### 3.2 Android Share-to-Verdict Flow

1. In the YouTube app the user taps **Share → BaitLens**. Android delivers an `ACTION_SEND` intent (`text/plain`) to `MainActivity` (registered in `AndroidManifest.xml`; `launchMode="singleTask"`).
2. **Static intent capture:** `MainActivity.onCreate` and `onNewIntent` immediately copy `Intent.EXTRA_TEXT` into `ShareIntentPlugin.pendingShare` (static field) — see Challenge 1 in §6 for why plugin-instance state alone was unreliable.
3. **Plugin bridge:** the Java `ShareIntentPlugin` (registered via `registerPlugin(ShareIntentPlugin.class)` in `MainActivity`) exposes `getInitialShare()` for cold starts (consumes the pending share once) and emits `shareReceived` events from its `handleOnNewIntent` for warm starts.
4. **JS handling (`App.tsx`):** on native platforms only (`Capacitor.isNativePlatform()`), the app awaits `getInitialShare()` then subscribes to `shareReceived`. Each payload is processed through `extractYouTubeUrl` (first YouTube URL in the text; watch/shorts/embed/live/`youtu.be`) and **deduplicated** (`shouldProcessShare`: same URL within a 3-second window is ignored, guarding against double delivery from cold+warm paths).
5. **Verdict screen (`ShareResult.tsx`):** a full-screen mobile view (no dock/chrome) that auto-fires `api.scanYouTube({ url })` via TanStack Query and renders the thumbnail, a single verdict pill + multimodal %, 3 slim bars, friendly meta badges, and collapsed Model & Visual Details (subscores, tokens, Pillow metrics). Shared text with no YouTube URL, loading, and API/network errors each have inline states (Retry / Open BaitLens actions).
6. **API URL:** the APK embeds `VITE_API_URL` **at build time** (`CAPACITOR_BUILD=1 VITE_API_URL=<HOSTED_API_URL> npm run build`, relative asset paths via `base: "./"` in `vite.config.ts`). For local/LAN demos the same build can point at `http://<LOCAL_LAN_IP>:8000`; changing backends requires an APK rebuild.

### 3.3 Generic Article URL, Spoiler, and Batch Pipelines

- **Article URL (`POST /api/scan/url`, alias `/scanner/url`):** SSRF-guarded fetch (`url_analyzer.py`): http/https only, blocked hosts and private/loopback/link-local/reserved IPs rejected (including DNS-resolution check), 8s timeout, 2 MB cap. BeautifulSoup extracts `og:title`/`<title>`, description, `og:image`, and paragraphs ≥40 chars (≤30 kept; `<article>` subset preferred when present). The extracted title+body go through the same `scan_headline` + alignment/spoiler path; the response adds an `article` summary. Note: a YouTube URL pasted into this field is treated as a generic web page — the YouTube endpoint is the correct path.
- **Spoiler (`POST /api/spoiler`, `ml/spoiler.py`):** headline+body (pasted or fetched from URL) → sentence split → TF-IDF cosine similarity of headline vs. each sentence (1–2 grams) combined with an entity/number-density score (position-penalized) → top sentences; alignment score from best similarity + entity overlap (teaser headlines with low overlap are penalized ×0.55); answer type classified by regex as **Phrase / Passage / Multi-part**; the optional LLM enhancer may rephrase the extracted answer into one crisp sentence.
- **Batch (`POST /api/scan/batch`, `/scan/batch/demo`):** CSV with a `headline` (or `title`, or first) column plus optional `body`/`source` columns; every row is scanned/scored and persisted (channel `batch`); response contains per-row scores, aggregate stats (count, mean risk, verdict counts, worst 5), and a ready-to-download scored CSV string. The demo endpoint scores the built-in 16-headline set (`DEMO` in `routes.py`).

---

## 4. Clickbait Detection & Scoring Methodology

### Feature representation

Each headline is represented by **Word TF-IDF** (1–2 grams, sublinear, `max_features=1800`, `min_df=2`), **Char TF-IDF** (`char_wb`, 3–5 grams, `max_features=1200`, `min_df=2`), and the **18 engineered features** below (standard-scaled), concatenated in a scikit-learn `ColumnTransformer` (`backend/app/ml/trainer.py::_text_numeric`). Random Forest uses reduced TF-IDF sizes (1400/900); HistGradientBoosting instead uses word TF-IDF (`max_features=2500`) compressed by TruncatedSVD (60 components) + the numeric features.

**The 18 engineered features** (`backend/app/ml/features.py::FEATURE_NAMES`, computed by `extract_features`):

`baitness_lexicon_score`, `curiosity_gap_score`, `sensationalism_score`, `informativeness_score`, `exclamation_count`, `question_mark_count`, `ellipsis_or_combo_punct`, `all_caps_word_ratio`, `title_case_ratio`, `digit_listicle_start`, `second_person_pronoun_ratio`, `first_person_clickbait_ratio`, `word_count`, `avg_word_length`, `char_count`, `sentiment_extremity`, `readability_fk_grade`, `stopword_ratio`.

In plain terms: a ~70-phrase bait lexicon (e.g. "you won't believe", "what happened next", "doctors hate", with per-phrase weights), curiosity-gap regex patterns, sensational-word and superlative counts, punctuation/capitalisation/title-case ratios, listicle starts ("7 Ways…"), first/second-person pronoun ratios, length/readability (Flesch–Kincaid), sentiment extremity, stopword ratio — and an *informativeness proxy* that rewards proper nouns, numbers, dates, percentages and money amounts (concrete, verifiable content scores as legitimate).

### Training dataset (transparency note)

**Phase 3: real corpus.** `backend/scripts/train_real_dataset.py` loads **`christinacdl/clickbait_detection_dataset`** from Hugging Face and trains on the **official splits — train 30,296 / validation 3,787 / test 3,787 (37,870 total; 20,020 clickbait / 17,850 genuine)**, evaluated on the official 3,787-row test split with 5-fold CV on train. *Domain caveat (from the Phase-3 OSS audit,* `/tmp/baitlens_oss_audit/AUDIT_REPORT.md`): this corpus is the classic ~2015 BuzzFeed/news headline collection — only ~1.7% of rows carry YouTube markers — so it is **not YouTube-native**; quote metrics as headline-corpus results, complemented by the Adversarial-20 YouTube benchmark below. The old synthetic generator (`backend/app/ml/dataset.py`, 2,400 rows + 120 spoiler pairs, seed 42) is retained **only** for spoiler examples/tests; `scripts/train_custom.py` (CSV) still works. Bundle: `model_bundle.joblib` **12.58MB** (`compress=3`; under the 45MB GitHub-safety guard, so the capped-RF retrain was not needed).

### Models and exact evaluation metrics

Source: `backend/artifacts/evaluation_report.json` (official test split, 3,787 rows). Best classical = **HistGradientBoosting**.

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC | 5-fold CV mean ± std |
|---|---|---|---|---|---|---|
| Logistic Regression | 0.9527 | 0.9615 | 0.9486 | 0.9550 | 0.9907 | 0.9534 ± 0.0023 |
| Linear SVM (Calibrated) | 0.9525 | 0.9620 | 0.9476 | 0.9547 | 0.9905 | 0.9537 ± 0.0023 |
| Random Forest | 0.9527 | 0.9629 | 0.9471 | 0.9549 | 0.9876 | 0.9510 ± 0.0018 |
| **HistGradientBoosting (SVD+features)** (best classical) | **0.9554** | 0.9626 | 0.9525 | **0.9576** | **0.9908** | 0.9566 ± 0.0015 |
| **RoBERTa transformer** (full profile, `transformer_test_split`) | **0.9847** | 0.9865 | 0.9845 | **0.9855** | **0.9982** | — (1.233ms/sample MPS batch) |

Confusion matrices (TN, FP / FN, TP): LR `[[1709,76],[103,1899]]`; Linear SVM `[[1710,75],[105,1897]]`; Random Forest `[[1712,73],[106,1896]]`; HistGradientBoosting `[[1711,74],[95,1907]]`; RoBERTa `[[1758,27],[31,1971]]`. Quality gate enforced in tests: F1 ≥ 0.88 and ROC-AUC ≥ 0.93 (best classical passes: 0.9576 / 0.9908). `evaluation_report.json` keeps exactly 4 classical entries under `models`; RoBERTa lives under `transformer_test_split` + `adversarial_benchmark_20`.

**Adversarial-20 YouTube benchmark** (fixed 20-item audit set, `backend/app/ml/benchmark20.py`; Indian/Hinglish subset = ids 4,7,15,18,20): Logistic Regression **19/20** (Indian 5/5, FP=[13]); Linear SVM **19/20** (5/5, FP=[13]); Random Forest 17/20 (4/5, FP=[13,15], FN=[1]); HistGradientBoosting 18/20 (5/5, FP=[13], FN=[1]); **RoBERTa 20/20 (5/5, no FP/FN)**. Small-n caveat: validate on a larger Indian YouTube set before treating 20/20 as settled.

**Fallback heuristic:** if `model_bundle.joblib` is missing/unreadable, `predictor.py::heuristic_prob` computes a transparent weighted logit over the same features and squashes it through a sigmoid:
`logit = −2.2 + 0.55·baitness + 0.42·curiosity + 0.38·sensationalism + 0.35·exclamations + 0.9·listicle_start + 6·second_person_ratio − 0.42·informativeness + (1.2 if "?" in headline)`.

### Scoring outputs

- **Risk & verdict:** `risk_score = round(probability × 100)`; **≥65 → Clickbait, 40–64 → Borderline, <40 → Legitimate**. Model probabilities are always returned (`model_comparison`: 4 classical, plus `roberta_transformer` as 5th in full profile). Active model: explicit request → RoBERTa (full, when loaded) → Logistic Regression (lite/error fallback). `model_profile` (`full|lite`) is included in every prediction. Tactic labels are verdict-consistent: `features.detect_tactic(text, feats, prob)` never returns *Informational / Genuine* for prob ≥ 0.40 (falls back to *Sensational / General Bait*).
- **Sub-scores (0–10, derived from features+probability, not separate models):** baitness `min(10, lexicon·0.7 + p·3)`, curiosity `min(10, curiosity·0.8 + p·2.5)`, sensationalism `min(10, sensational·0.85 + p·1.8)`, informativeness `min(10, informative·(1.15 − p·0.45))`.
- **Multimodal YouTube score (exact):**
  `multimodal = clip(0.55·title_risk + 0.30·visual_exaggeration + 0.15·(100 − title_content_alignment), 0, 100)`
  returned alongside its three components (`title_bait`, `thumbnail_exaggeration`, `content_mismatch`).
- **Pillow thumbnail metrics:** shock-palette ratio (saturated red/yellow/neon pixel fraction), mean saturation, brightness, contrast (grayscale σ/128), edge density (gradient fraction), 5-bin saturation histogram, and `visual_exaggeration = clip(shock·55 + max(0, brightness−0.62)·45 + max(0, contrast−0.55)·35 + edge·28, 0, 100)` on a 120×90 downscale.
- **Alignment & spoiler:** TF-IDF (1–2g, English stopwords) cosine between headline and each body sentence, plus proper-noun/number/informative-word density; alignment `clip((0.75·best_similarity + 0.35·entity_overlap)·100)` with a ×0.55 penalty for teaser headlines with <0.2 entity overlap; labels ≥65 *Strongly aligned*, ≥35 *Partially aligned — buried detail*, else *Misaligned / bait-and-switch risk*. **Full profile upgrades:** SBERT (`semantic_aligner.py`, all-MiniLM-L6-v2) replaces the alignment score via chunked embeddings (4-sentence chunks stride 2, word-window 80/40 fallback for unpunctuated captions; calibrated ~0.05→0, ~0.80+→100; `alignment_source: "SBERT"`), and extractive QA (`qa_spoiler.py`, deepset/roberta-base-squad2, confidence ≥0.15, span ≤30 tokens) can replace the spoiler answer (`qa_spoiler` field). Precedence: AI-audit polish > QA span > TF-IDF extractive answer (Phrase = best clause, Passage = best sentence, Multi-part = top-3 sentences).
- **Explainability:** per-token highlights (`bait`/`info`/`neutral` with Logistic-Regression lexicon weights; coral = bait, cyan = informative), a templated one-sentence explanation citing flagged bait tokens, a regex-driven **neutral rewrite** (bait phrases removed/substituted, punctuation normalised), and a regex **tactic label** (Listicle/Number Bait, Curiosity Gap, Emotional Hyperbole, Forward-Referencing Teaser, False Urgency/Shock, Exaggerated YouTube/Viral, or Informational/Genuine).

---

## 5. API Reference Summary

Base: FastAPI router prefix `/api` (`routes.py`); `/health` is at the app root. All scan POSTs are rate-limited (30/min/IP, §3.1).

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness: `{status, service, time}` |
| POST | `/api/scan/text` | Score headline (+optional body/source/channel/model) |
| POST | `/api/scan/url` | Fetch article (SSRF-guarded), score title+body, alignment+spoiler |
| POST | `/api/scanner/url` | Alias of `/scan/url` (same handler) |
| POST | `/api/scan/youtube` | YouTube ingest pipeline (§3.1) → title risk + visual + multimodal |
| POST | `/api/scan/youtube-upload` | `multipart` thumbnail upload scan (no transcript) |
| POST | `/api/spoiler` | Headline (+body or URL) → spoiler answer + alignment |
| GET | `/api/spoiler/examples` | First 6 bundled spoiler example pairs |
| GET | `/api/demo/headlines` | Built-in 16 demo headlines |
| POST | `/api/scan/batch` | `multipart` CSV (`headline` column required) → per-row scores + scored CSV |
| POST | `/api/scan/batch/demo` | Score the built-in demo set |
| GET | `/api/scans` | History list (`?channel=&q=&limit=`, default limit 200) |
| DELETE | `/api/scans/{scan_id}` | Delete one history record |
| GET | `/api/dashboard/overview` | Totals by channel, hero scan, recent scans, trend |
| GET | `/api/models/benchmarks` | Full evaluation report (the JSON behind §4) |
| GET | `/api/research/export-report?fmt=md\|csv\|json` | Downloadable academic report pack |
| GET | `/api/research/report-preview` | Report Markdown preview + evaluation payload |

**Example — `POST /api/scan/youtube`**

Request:
```json
{ "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "channel": "youtube" }
```
Response (selected fields; full payload also contains `features`, `tokens`, `explanation`, `neutral_rewrite`, `model_comparison`, sub-scores, and `scan_id`). Values below are from a real local run against that video:
```json
{
  "headline": "Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)",
  "author": "Rick Astley",
  "video_id": "dQw4w9WgXcQ",
  "risk_score": 100,
  "verdict": "Clickbait",
  "active_model": "Logistic Regression",
  "thumbnail_url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  "thumbnail_source": "url",
  "visual": { "visual_exaggeration_score": 2.7 },
  "transcript_status": "ok",
  "transcript_char_count": 2089,
  "title_description_alignment": 19.4,
  "multimodal": {
    "multimodal_misleading_score": 67.9,
    "title_bait": 100,
    "thumbnail_exaggeration": 2.7,
    "content_mismatch": 80.6,
    "title_description_alignment": 19.4
  }
}
```

---

## 6. Verification, Testing & Engineering Challenges Solved

**Automated tests (re-run and verified for this document):**

- **Backend: 42 passed** (`pytest`, verified in both the full venv and a fresh lite-only venv with no torch installed). The 29 Phase-3 tests plus `backend/tests/test_qa_sweep.py` (13): threaded SQLite writers (no `database is locked`), concurrent `predict_one` consistency, redirect-to-private-IP SSRF block, YouTube-in-Scanner clean 400, `extract_video_id` 6-format matrix (watch/Shorts/mobile/live/`?si=`/title-prefixed blob), 25-headline tactic invariant, whisper temp-dir cleanup, LLM-audit fuzz (malformed/truncated/fenced/missing/`None`) + spoiler-preservation precedence. QA-sweep fixes behind them: WAL + `busy_timeout=5000` pragmas in `db.py`; manual redirect loop re-validating every hop in `url_analyzer.fetch_article`; YouTube-host 400 in `routes.scan_url`; `m.youtube.com` preserved in `share.ts` extractor. `backend/tests/test_all.py` (9) and `test_phase2_youtube.py` (8) unchanged and passing (incl. quality gate: best classical F1 0.9576 / ROC-AUC 0.9908 on the real test split, exactly 4 models under `models`). New `backend/tests/test_phase3_ml.py` (12): lite/full profile routing + invalid-profile fail-safe, negation-aware `id2label`, tactic-vs-verdict consistency, SBERT word-window chunking (300-word caption → 8 windows) + scoring/retrieval with a stub embedder, QA confidence-threshold fallback both ways, whisper NumPy-path (writable float32, beam_size=1, ffmpeg timeout 20s, `audio.%(ext)s` template) + cleanup + graceful degradation, LLM audit JSON parsing/fences/garbage/no-key, benchmark20 integrity. Test runs isolate the DB, disable rate limiting, and force `BAITLENS_MODEL_PROFILE=lite` (`conftest.py`) so no DL downloads occur.
- **Frontend: 12 passed** (`vitest`); `tsc --noEmit` clean; production build succeeds. UI-refactor tests cover badge/label helpers, AiAuditPanel (full + contradictions-only), Analyze/ShareResult collapsed-by-default details expanding on click, and the share-extractor matrix (mobile/live/`?si=`/title-prefixed blob). Post-refactor Playwright (desktop 1280×800 + mobile 390×844): 24/24 checks, zero console/page/API errors, 0px horizontal overflow. Phase-3 APK rebuilt (5.7MB) with the refactored UI.

**QA sweep (live, throwaway DB on port 8011; port 8000 was free, nothing occupying it):** dual-profile boot (lite: LogisticRegression, zero torch/transformers imports verified in-process; full: RoBERTa active, cold first scan 2.96s); 8-way concurrency hammer all-200 (wall 2.98s, no lock/MPS errors); rate limiter clean JSON 429 after 30/min with `/health` unaffected; all YouTube URL formats + hostile inputs (emoji/Devanagari/XSS/SQLi/25k-char) handled with zero 500s; SSRF battery all clean 400s; Playwright/Chromium E2E over all 8 views 26/26 checks (zero page errors; the only failed requests were the intentional malformed-CSV 400 and the report-download abort); mobile 390px zero horizontal overflow; PNA preflight `OPTIONS` → 200 + `Access-Control-Allow-Private-Network: true`; Phase-3 APK rebuilt (5.9MB, JDK 21 + cached Gradle 9.9.2 offline, Phase-3 strings verified in bundle, previously-used LAN API URL baked in — value not recorded here); no emulator attached during sweep (physical-device share QA still manual); Docker daemon unavailable so images were statically validated only (`render.yaml` parses; `BAITLENS_MODEL_PROFILE=lite` present); persistent DB row count unchanged (17) after cleanup.

**Phase-3 live smoke scans (verified):** lite text scan → `active_model: Logistic Regression`, `model_profile: lite`, 4-model comparison, benchmarks endpoint still 4 classical models + `transformer_test_split` (acc 0.9847 / F1 0.9855) + RoBERTa adversarial 20/20. Full text scan → `active_model: roberta_transformer` (0.9981 on the demo bait headline), 5-model comparison. Full body scan → `alignment_source: SBERT` (100.0 on the mayor-resignation fixture) with QA span "an audit found irregularities in the road contract budget of four million dollars" (confidence 0.3797). Full YouTube scan of `jNQXAC9IVRw` ("Me at the zoo") → `transcript_status: ok` (official captions, 217 chars), SBERT alignment 27.4, multimodal 45.5. Direct live `whisper_transcript('jNQXAC9IVRw')` → `whisper_fallback` in 4.9s with correct transcript ("...really, really, really long puns..." — beam_size=1 mishears *trunks*). `ai_audit` was `None` in smoke (no API keys in env) — verified via mocked unit tests only.

**Live checks performed during Phase 2 development:**

- *API:* URL-only scan of a real YouTube video returned the oEmbed title, server-downloaded thumbnail metrics (visual exaggeration 2.7), and a fetched English transcript (2,089 chars, `transcript_status: "ok"`), giving multimodal 67.9% (see §5 example). Mocked-ingest API tests cover the failure branches deterministically.
- *Android Emulator (API 37, `Medium_Phone_API_37.0` AVD):* the debug APK was installed and driven with `adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT <youtube-url>`. Cold-start share rendered the verdict screen (thumbnail, multimodal %, component bars, `Thumbnail: url · Transcript: ok` line) from a real backend scan (`POST /api/scan/youtube 200` in the backend log); warm-start shares while the app was running also routed correctly, and a non-YouTube share showed the inline error. Emulator runs used an `adb reverse` tunnel to a local backend; the shipped APK example in README uses `<HOSTED_API_URL>` (Render) or `http://<LOCAL_LAN_IP>:8000` for LAN demos. **Physical-device YouTube-app share QA has not been done yet.**

### Challenges Faced & Solutions

1. **Cold-start `ACTION_SEND` intent drop.** Symptom: shares that *launched* the app showed the normal home screen — `getInitialShare()` returned `{}`. Root cause: the Capacitor bridge fires `onNewIntent(getIntent())` during activity creation, before JS registers a listener, and plugin `load()`-time capture of the launch intent proved unreliable (listener events fired before any JS listener existed were simply dropped). **Solution:** capture the extra *statically in the Activity itself* — `MainActivity.onCreate` copies `Intent.EXTRA_TEXT` into `ShareIntentPlugin.pendingShare` before `super.onCreate`, and `onNewIntent` updates it (plus `setIntent`); the plugin's `handleOnNewIntent` also retains the payload, and `getInitialShare()` consumes the static value exactly once. JS additionally dedupes (same URL <3s apart) because cold and warm paths can both deliver. Verified on emulator cold and warm starts.
2. **WebView mixed-content blocking.** With the default Capacitor `https` scheme the page origin is `https://localhost`, so fetches to a plain-http LAN backend were blocked ("Mixed Content … requested an insecure resource"). **Solution:** `server.androidScheme: "http"` in `capacitor.config.ts` — the `http://localhost` WebView origin can call both http LAN backends and the https Render API without mixed-content violations.
3. **Starlette CORS Private-Network-Access 400.** Android WebView (Chrome) sends `Access-Control-Request-Private-Network: true` preflights from its `http://localhost` origin to LAN backends; Starlette's `CORSMiddleware` *rejects* such preflights with HTTP 400 unless explicitly enabled, so fetches failed before any request reached the backend (confirmed by curl: 400 without the flag, 200 + `Access-Control-Allow-Private-Network: true` with it). **Solution:** `allow_private_network=True` in `backend/app/main.py`.
4. **Capacitor 9 / JDK 21 build requirement.** The generated Android template targets Java 21 (`invalid source release: 21` under JDK 17). **Solution:** build with JDK 21 + Android SDK (`JAVA_HOME` → `openjdk@21`); documented in README. (Related environment note: the Gradle wrapper distribution download timed out in the dev sandbox, so APKs were built with a locally cached Gradle 9.9.2 binary; on a normal networked machine `./gradlew` fetches its pinned distribution automatically.)

---

## 7. Implementation Status Matrix

| Subsystem | Status | Evidence / Notes |
|---|---|---|
| FastAPI REST API + SQLite persistence | **Implemented & Verified** | 17 endpoints (§5); 17 backend tests pass; DB auto-seeds 12 demo scans |
| Classical-ML pipeline (4 models + explainer) | **Implemented & Verified** | Metrics from `evaluation_report.json` (§4); quality-gate test enforced. *Caveat: synthetic corpus* |
| Web dashboard (4 views) | **Implemented & Verified** | 12 frontend tests pass; `tsc` clean; production build succeeds; Playwright 24/24 at desktop+mobile |
| YouTube server-side ingest (oEmbed + thumbnail download + transcript) | **Implemented & Verified** | Live URL-only scan returned real visual metrics + transcript (§5, §6); mocked failure-branch tests |
| Android APK share intent (Capacitor) | **Implemented & Verified (emulator)** | API 37 emulator cold/warm share tests passed (§6) |
| Physical-device share QA (real YouTube app → APK) | **Planned / Future Scope** | Not yet done; needs a real phone + reachable backend |
| Render cloud deployment | **Configured (Pending Deployment)** | `backend/Dockerfile` + `render.yaml` committed and YAML-validated; no service provisioned yet; Docker image build not exercised locally |
| Real-world corpus retraining | **Implemented & Verified** | `scripts/train_real_dataset.py` on christinacdl official splits (see §4); bundle 12.58MB. Caveat: headline corpus, not YouTube-native |
| Local DL layer (RoBERTa/SBERT/QA/whisper) | **Implemented & Verified** | Full-profile smoke scans pass (§6); lite profile is the Render default |
| Cloud AI auditor (`ai_audit`) | **Implemented & Verified (mocked)** | Unit-tested JSON path; live call needs a user API key (none in repo/env during verification) |
| OCR / vision-language thumbnail analysis | **Planned / Future Scope** | Current visual scoring is Pillow pixel statistics only |
| Play Store release | **Planned / Future Scope** | Debug APK is sideload-only; cleartext LAN HTTP is enabled for demos and must be removed for store release |

---

## 8. Known Limitations & Future Scope

1. **Headline-corpus domain bias.** Classical metrics (best F1 0.9576) are measured on `christinacdl/clickbait_detection_dataset` — a real annotated corpus, but the classic ~2015 BuzzFeed/news headline collection (~1.7% YouTube-marker rows), not YouTube titles. The Adversarial-20 + RoBERTa results (20/20) mitigate but rest on n=20; a larger licensed Indian/YouTube title set is the top methodological next step. (The former synthetic corpus remains only for spoiler examples/tests.)
2. **Pixel-only thumbnails.** Visual exaggeration uses hand-weighted Pillow statistics (shock palette, saturation, brightness, contrast, edges) — no OCR of thumbnail text and no vision-language model, so text-in-image bait ("LAST ONE SHOCKED ME") is invisible except through edge/clutter side effects.
3. **English-centric heuristics.** The bait lexicon, curiosity regexes, sensational word lists, and informativeness vocabulary target English headlines; other languages degrade to TF-IDF/punctuation cues only.
4. **Generic URL fetching limits.** Article extraction is static-HTML only (BeautifulSoup): JavaScript-rendered, paywalled, or consent-walled pages extract poorly (paragraphs ≥40 chars from raw HTML). SSRF checks validate the *initial* URL (scheme, blocked hosts, DNS resolution to private IPs, 8s/2MB caps) but **redirect targets are not re-validated** (`follow_redirects=True`), a known residual SSRF-hardening item.
5. **Cloud hardening (pre-deployment).** The Render configuration is ready but undeployed. Before any public launch: provision the service, decide on auth (currently none; CORS is `*` with credentials off), move the in-process rate limiter/cache to shared storage if scaling beyond one worker (`Dockerfile` pins `--workers 1`, which the caches assume), consider Postgres via `DATABASE_URL` instead of SQLite-on-disk, and remove the manifest's cleartext-HTTP allowance if only the https hosted API will be used.
6. **Transcript dependency.** `youtube-transcript-api` is best-effort: captions may be disabled, rate-limited, or changed upstream — the system degrades to description/no-alignment rather than failing, but multimodal scores for caption-less videos rest on title+thumbnail only.
7. **Share-flow edge cases.** Only the first YouTube URL in shared text is scanned; non-YouTube shares show an inline error by design. `VITE_API_URL` is baked into the APK at build time, so pointing the app at a new backend requires a rebuild.

---

## 9. Repository Structure Map

```text
CONTEXT.md                     # This report source document
README.md                      # Quickstart, features, Phase 2 notes
start.sh / Makefile            # One-command local launch / setup targets
render.yaml                    # Render Blueprint (Configured, Pending Deployment)
backend/
  Dockerfile                   # Production API container (uvicorn, port $PORT)
  requirements.txt             # Python dependencies incl. youtube-transcript-api
  app/main.py                  # FastAPI app, CORS+PNA, health, DB seeding
  app/api/routes.py            # All REST endpoints and rate limiter
  app/schemas.py               # Pydantic request models for scans
  app/db.py                    # SQLAlchemy models, SQLite session factory
  app/ml/features.py           # 18 engineered features, lexicons, tactics
  app/ml/dataset.py            # Synthetic 2,400-headline corpus generator
  app/ml/trainer.py            # Trains 4 models, writes bundle+report
  app/ml/predictor.py          # Prediction, 4-model comparison, heuristic fallback
  app/ml/explainer.py          # Token highlights, neutral rewrite generator
  app/ml/spoiler.py            # TF-IDF alignment and spoiler extraction
  app/ml/model_profile.py      # BAITLENS_MODEL_PROFILE=full|lite routing
  app/ml/benchmark20.py        # Fixed 20-item adversarial YouTube benchmark
  app/ml/transformer_classifier.py # RoBERTa title classifier (full, lazy)
  app/ml/semantic_aligner.py   # SBERT alignment + word-window chunking (full, lazy)
  app/ml/qa_spoiler.py         # Extractive QA spoiler (full, lazy)
  app/services/scanner.py      # Scan orchestration: predict+explain+align
  app/services/youtube_analyzer.py  # oEmbed, thumbnail download, transcripts, multimodal
  app/services/url_analyzer.py # SSRF-guarded article fetcher/extractor
  app/services/llm_enhancer.py # Optional env-gated LLM spoiler polish
  app/services/academic_export.py   # Report pack (md/csv/json) generation
  artifacts/model_bundle.joblib     # Trained 4-model bundle on real data (12.58 MB, compress=3)
  artifacts/evaluation_report.json  # Exact metrics used in Section 4
  artifacts/bundled_dataset.csv     # Real train+test headlines written by last training run
  scripts/train_custom.py      # Retrain from custom headline,label CSV
  scripts/train_real_dataset.py # Phase-3: christinacdl official splits + Adversarial-20 + RoBERTa eval
  requirements-full.txt        # Full-profile DL deps (torch/transformers/SBERT/whisper/yt-dlp)
  Dockerfile.full              # Full-profile image (ffmpeg + full deps) for Spaces/local
  tests/test_all.py            # 9 core backend tests
  tests/test_phase2_youtube.py # 8 Phase-2 ingest/rate-limit tests
  tests/test_phase3_ml.py      # 12 Phase-3 profile/SBERT/QA/whisper/LLM-audit tests
frontend/
  capacitor.config.ts          # appId com.baitlens.app, webDir dist, http scheme
  package.json                 # React/Vite/Capacitor dependencies and scripts
  vite.config.ts               # Dev server port 5173; Capacitor relative base
  src/App.tsx                  # Shell, 7-view dock, Android share wiring
  src/api/client.ts            # API_BASE (VITE_API_URL) and fetch client
  src/types.ts                 # TypeScript contracts for API responses
  src/share.ts                 # YouTube URL extraction and share dedupe
  src/native/shareIntent.ts    # Typed bridge to Java ShareIntentPlugin
  src/views/ShareResult.tsx    # Mobile share-to-verdict screen
  src/views/Analyze.tsx        # Unified YouTube + Headline workspace (default landing)
  src/views/Batch.tsx          # CSV batch scoring and scan history UI
  src/views/Benchmarks.tsx     # Model tables, ROC/confusion charts UI
  src/views/Report.tsx         # Academic report preview/export UI
  src/components/TokenHighlighter.tsx # Coral/cyan token highlight rendering
  android/app/src/main/AndroidManifest.xml  # SEND intent-filter, cleartext demo flag
  android/.../com/baitlens/app/MainActivity.java  # Static share capture, plugin registration
  android/.../com/baitlens/app/ShareIntentPlugin.java # Cold/warm share payload bridge
```

## 10. Phase 4 — Bug Fixes + Multimodal Steroids (Implemented & Verified)

**Live-scan bug fixes.** YouTube verdicts now derive from `multimodal_misleading_score` (≥65 Clickbait / 40–64 Borderline / <40 Legitimate) with `risk_score`/`probability` matching it and title-only values preserved as `title_risk_score`/`title_verdict`; the explanation names the driving factor by weighted contribution (0.55 title / 0.30 thumbnail / 0.15 mismatch). Stopword bait triggers are filtered in `explainer.py` only (curiosity cues — ellipsis, mystery adverbs, ALL-CAPS, exaggerated numbers — adjust display subscores there too; `features.py` and the trained 18-feature bundle are untouched, so no train/serve skew). An echoed neutral rewrite collapses to `null` (precedence: DeArrow → AI `neutral_title` → distinct regex rewrite) and the UI hides the row. Spoiler ranking skips opening filler and statement titles are converted to QA queries. `visual_exaggeration_score` is genuinely 0–100 end-to-end (the old tile divided by 100); the frontend renders it raw.

**Timestamped payoff + slop meter.** Caption/Whisper segments (`{text, start_sec, end_sec}`) are cached 1h alongside flattened text; timed SBERT/TF-IDF chunks yield `payoff_timestamp_sec`, `payoff_url` (`youtu.be/{id}?t=…`), and `payoff_ratio`. New `backend/app/ml/slop_detector.py` computes a local 0–100 `slop_padding_score` (filler density + SBERT/trigram repetition + payoff delay → Crisp / Moderate Fluff / Heavy Padding) and a **Viewer Action** chip (Skip — Answer Above / Skim — Jump to MM:SS / Worth Watching).

**Full-profile diagnostics (lazy, `None` in lite).** `thumbnail_ocr.py` (RapidOCR ONNX) extracts thumbnail text, scores its bait with the title classifier, and blends it into the visual score (`max(pixel, 0.45·pixel + 0.55·text_bait)`, all 0–100). `nli_verifier.py` (`cross-encoder/nli-deberta-v3-xsmall`, dynamic `id2label`, `verify(premise_chunk, hypothesis_title)`) flags contradictions ≥0.55 and boosts content mismatch — fully offline. Both deps/models live only in `requirements-full.txt`/`Dockerfile.full`; lite (512MB Render) is unchanged.

**Ask endpoint + community signals.** `POST /api/scan/youtube/ask` retrieves top-3 timestamped chunks (SBERT/full, TF-IDF/lite), runs local QA, and returns answer + jump link. `community_signals.py` adds DeArrow community titles (+drift), SponsorBlock segments via k-anonymity (sha256[:4]), and channel track records from zero-key YouTube RSS — including `@handle`→`UC…` resolution (SSRF-checked, streamed/capped, cached 24h) and one-batch RSS scoring (`transformer_classifier.predict_batch` in full, batched `predict_proba` in lite). All run concurrently, time out at 2.5s, and never fail a scan.

**Provider-agnostic AI layer.** `llm_enhancer.py` accepts any OpenAI-compatible endpoint (`LLM_BASE_URL`/`LLM_API_KEY`/`LLM_MODEL`, legacy `OPENAI_*` honored, keyless local servers supported, `LLM_EXTRA_HEADERS`/`LLM_USER_AGENT`) with native Gemini fallback; the audit schema adds `promise`, `delivery`, and 3 `neutral_titles`. Examples in `backend/.env.example`.

**Frontend + extension.** The shared verdict card gained the Viewer Action chip, DeArrow pill, Jump-to-Answer button, SponsorBlock strip, Fluff/AI-Slop bar, and an inline transcript Q&A widget (Analyze only); the collapsed drawer gained NLI bars, OCR text, and channel track record. Analyze supports `?yt=` deep-link auto-scan and a Headline-tab Title A/B comparator. A Manifest-V3 Chrome extension (`extension/`: frosted “Check BaitLens” pill on watch pages, right-click menu, popup quick-check with configurable web/API URLs) deep-links into the same auto-scan.

**Verified counts:** backend 65 pytest tests (42 pre-Phase-4 + 23 Phase-4), frontend 18 vitest tests (13 + 5 Phase-4), `tsc` clean, Playwright 0 console errors / 0px overflow at 390×844 and 1280×800, live full-profile smoke scan confirming verdict↔score agreement, stopword-free triggers, DeArrow/NLI/payoff/slop/Ask end-to-end. APK rebuilt with JDK 21 preserving the build-time LAN API URL.

## 11. Phase 5 — Chrome Extension Rebuild, Backend & AI Provider Overhaul (Implemented & Verified)

**Pre-submission fixes (verified present).** Analyze thumbnail dropzone wired to the shared upload handler; Batch demo label reads `Load Demo CSV (16 Headlines)` with frosted drag border; Benchmarks confusion-matrix export is `PNG` → `baitlens-confusion-matrices.png` (container is div-based heatmaps, so rasterization of that container remains a known follow-up); `modelBadge` returns `RoBERTa-Local` / humanized classical names; token bait highlight standardized to crimson scale; WAL/SHM gitignored and removed; plain Dockerfile pins lite profile.

**AI provider overhaul (`llm_enhancer.py`, `schemas.py`).** Per-request `LLMConfig` (provider/model/api_key/base_url/tier) on `YouTubeRequest` + `AskRequest`; keys used in-memory only (never in SQLite, logs, or responses — proven by mock-key grep tests). Blank/whitespace keys normalize to `None` and `provider=auto` falls through to server env. Custom `base_url` SSRF guard: http only for localhost/127.0.0.1, https rejects private/link-local/metadata hosts. Google AI Studio chains (free: 3.5-flash-lite → 2.5-flash-lite → 3.8-flash; paid: 3.8-flash first) with `x-goog-api-key` header auth (never URL query) and `responseMimeType: application/json` structured mode; OpenCode Go (`/inference/go/v1`) chain DeepSeek-V4.1-Flash-Fast → Qwen3.8-Flash → GLM-5.3-Flash → MiniMax-M3.1-Flash → Gemini-4-Argon with `response_format` json_object + one 400-retry without it; OpenCode Console/OpenAI-compat for the rest (keyless local supported). 429/503/404 per-model backoff (Retry-After ≤3s honored, else 0.4–1.0s jitter, ≤15s total), 1h/500-entry LRU response cache keyed by provider+model+prompt hash, and `_budget_prompt` (12k chars, head+tail) protect free-tier quotas. Legacy call signatures (`enhance`, `enhance_spoiler`, `build_ai_audit`, `llm_enabled`) remain backward-compatible, including signature-tolerant shims for older test doubles.

**Backend extension surface.** `build_delivery_card` attaches a top-level YTBait-style card to every `/api/scan/youtube` response (and uploads): honesty 1–10 from multimodal risk, promise/delivery from AI audit when present else deterministic local strings (spoiler/top chunk + NLI contradiction note), gap score, padding score, independent AI-slop 1–10, verdict_short, source `ai_audit|local_ml` — populated with zero API keys. `POST /api/scan/feed` scores ≤30 titles in one classical batch (`predictor.predict_batch_classical`; the Phase-4 `predict_batch` contract used by the RSS scorer is unchanged) with zero transcript/oEmbed/thumbnail fetches, returning per-video risk/honesty/verdict/clean_title (regex neutral rewrite, else sentence-case cleanup for ALL-CAPS/heavy-punctuation, else null). `/api/scan/youtube/ask` is multi-turn: history validators truncate to last 8 turns / 600 chars (never 422), retrieval folds the prior user turn into short follow-ups, top-4 chunks go to `answer_video_question` for grounded `[MM:SS]`-cited answers (`source=ai_chat`, provider/model attribution, citations mapped to real chunk timestamps), with the exact pre-Phase-5 local SBERT/QA fallback when no LLM is configured. Rate limiting is bucketed per endpoint class (scan 60 / ask 120 / feed 180 per min/IP; legacy `_RATE_LIMIT_PER_MINUTE` = scan bucket so Phase-2 tests pass unedited). `GET /api/health` adds `model_profile` + `server_llm_enabled` next to legacy `/health`.

**Extension rebuild (`extension/`, MV3 v2.0.0, no build step).** Pillow icons (16/48/128). `background.js` is the sole fetch gateway: context menu, LRU (2,000 / 30 min) + in-flight dedupe, DeArrow branding by 4-hex SHA-256 prefix bucket (best locked/voted non-original title + thumbnail timestamp + randomTime), DeArrow thumbnails converted via `arrayBuffer()` + chunked `Uint8Array`→base64 (service workers have no FileReader) with `hq2.jpg` fallback, and backend feed/youtube/ask/health calls attaching the user's saved `llmConfig`. `anti_clickbait.js` runs spec selectors on all YouTube pages with 60ms-throttled scans + MutationObserver + `yt-navigate-finish` rechecks, batches discoveries (150ms debounce, ≤25/call) to `/scan/feed`, replaces thumbnails non-destructively (original hidden, sibling `.bl-clean-thumb`, load-gated swap) and titles (DeArrow → backend clean_title → local formatter), and stamps an 18px verdict-dot toggle that restores originals without navigation; storage toggles apply live without reload. `player_sticker.js` mounts `#bl-player-root` inside `#movie_player` (never body; re-mounted on navigate/fullscreenchange/player DOM swaps) with a 44px frosted sticker (bottom 72px, verdict-tinted ring, score pill) and a 360px Verdict/Ask drawer (honesty/slop/promise-delivery/spoiler/jump-to-seek/3 bars/full report; quick chips, per-video multi-turn chat, source badges, clickable citation pills that seek the player). Keys stop at capture phase (Escape closes drawer, never exits fullscreen), clicks stop in bubble phase after target handlers — typing Space/K/F/M never reaches YouTube. `popup.html/js` is pure DOM construction (zero unsafe markup injection across `extension/`): feature toggles, current-video Quick Check via the worker, and provider/model/key/URL settings with Test Connection (`Connected · Full/Lite ML Profile`).

**Frontend + APK.** `types.ts` adds `DeliveryCard`/`Citation` and optional `AskResult.provider_used/model_used/citations`; `VerdictResultCard` renders a compact Honesty/Slop/Gap + Promise/Delivery block above the fold when present (technical drawer stays collapsed). APK rebuilt with JDK 21 (`cap sync` + Gradle) against the build-time LAN backend; root `app-debug.apk` refreshed.

**Verified counts (Dec 18):** backend **97 pytest** (65 pre-Phase-5 + 32 new in `tests/test_phase5_extension_ai.py`: zero-leakage, Google header/JSON/429, OpenCode Go route/400-retry/429, cache, feed 25<500ms + 31→422, multi-turn AI + fallback, offline delivery_card, buckets, health, SSRF/blank-key, budgeting) — lite suite fully green; in an explicit `BAITLENS_MODEL_PROFILE=full` run 79/81 pass, the 2 failures being pre-existing lite-assumption tests (`test_ocr_and_nli_none_in_lite`, Phase-2 ingest visual-score expectation under OCR blending) on untouched code paths. Frontend **21 vitest** (18 + 2 delivery-card + 1 diagnostics-banner), `tsc` clean, build OK. Live 50-request concurrency hammer (full profile, isolated temp DB on port 8019, deleted after): 50/50 valid JSON, zero 500s, feed p50 91ms/p95 111ms, ask p50 2.7s, youtube p50 5.9s. Chromium MV3 E2E (Playwright, headed, route-intercepted YouTube harness + live backend): **10/10** — SW boot clean, feed replacement, show-original without navigation, SPA recycle re-processing, sticker inside `#movie_player` (72px above bar) and inside real `document.fullscreenElement` after a genuine click-gesture fullscreen, zero keyboard-shortcut leaks while typing, real `/ask` answer rendered with citation chip seeking the player, Escape closes drawer, popup saves Google-Free settings + Test Connection shows Connected, zero banned-markup-API hits in `extension/`. Web check: 0 console errors, 0px horizontal overflow at 1280×800 and 390×844. Tree left **uncommitted** for review. **No-Fallback Transparency Pass (later Dec 18):** all silent fallbacks removed — single exact AI model per call (unconfigured = clean state), missing bundle/RoBERTa/SBERT/QA/OCR/NLI failures raise/record `[BAITLENS ERROR]` with explicit `errors[]`/`llm_error` + component status `error`, honest `None` alignment when no transcript exists, `whisper_audio` status for the explicit caption-less Whisper path, extension DeArrow-only thumbnails (originals kept + console.warn on failure) and no local title reformatter; crimson Diagnostics banners in web verdict card, Ask widget, sticker drawer/chat, and popup. Counts now backend **97 pytest**, frontend **21 vitest**.

*Status key (used throughout): **Implemented & Verified** = runs today and is covered by the tests/checks in §6 · **Configured (Pending Deployment)** = configuration committed, external provisioning/build still outstanding · **Planned / Future Scope** = designed-for or documented, not yet built.*
