# BaitLens — Engineering, Security & Quality Standard

Mandatory for every task. Report the Definition of Done (§6) before claiming completion.

## 1. Architecture & Profiles
- **Layers:** API (`backend/app/api/`) = thin handlers (parsing/validation/rate-limit/response mapping only). Services (`backend/app/services/`) = I/O orchestration, caching, concurrency, persistence. Pure ML (`backend/app/ml/`) = deterministic, HTTP/DB-free logic.
- **Profiles:** `lite` (Render 512MB: `requirements.txt`, `Dockerfile`, `render.yaml`) imports zero torch/transformers/sentence-transformers/faster-whisper/rapidocr. `full` (`requirements-full.txt`, `Dockerfile.full`) lazy-loads DL singletons under thread locks.
- **Types:** TypeScript strict — zero `any`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`. Python: PEP 484 hints + Pydantic v2; new response fields additive/optional.
- **No silent fallbacks:** never empty `catch`/`except: pass`, never hop models (Gemini/Go chains, RoBERTa→LR, SBERT→TF-IDF, missing bundle→heuristic, IpBlocked→fake text). Log once `[BAITLENS ERROR] <component>: …` (keys redacted), surface concisely in `errors[]`/`llm_error` (no duplicates, no third-party README walls), render compact expandable diagnostics with retry on clients. Unconfigured AI ⇒ local engine runs explicitly (`local_ml`/`sbert_qa`); configured-and-failed ⇒ `llm_error` (+ `source:"ai_error"` on `/ask`).
- **Ports:** BaitLens backend `http://localhost:8019`, frontend `:5173`. Never kill unrelated :8000 services (e.g. DoomCheck).

## 2. Security (OWASP Top 10:2025 + MV3)
- SSRF: allow only http/https, DNS-resolve and reject loopback/RFC1918/link-local/metadata — except `http://localhost|127.0.0.1` for local Ollama/LM Studio `LLMConfig.base_url`. Re-validate redirects (≤5 hops, `urljoin`), tight timeouts, byte caps.
- Secrets: never persist/log/echo per-request keys (SQLite, logs, responses); never commit `.env`, real cloud API keys, or LAN IPs. Google keys via `x-goog-api-key` header only (never `?key=`); OpenCode Go via `Authorization: Bearer` to `/inference/go/v1/chat/completions` (distinct from `/inference/openai/v1`) with `x-opencode-session` UUID + identifying User-Agent. Extension keys live only in `chrome.storage.local`, attached per-request by the background worker.
- XSS/MV3: extension zero `innerHTML` (`createElement`/`textContent` only), no `FileReader` in service workers (`arrayBuffer()` + chunked `Uint8Array`→`btoa`), Chrome-valid host patterns (no partial-IP wildcards), all fetches proxied via `background.js`, drawer keyboard isolation (capture-phase keys; Escape closes drawer, never exits fullscreen). Frontend: never `dangerouslySetInnerHTML`.
- DB/rate/CORS/hygiene: parameterized ORM only (no SQL/shell/eval interpolation); SQLite WAL + `busy_timeout=5000`; scratch DBs (`DATABASE_URL=sqlite:////tmp/…`) for stress tests; bucketed limits scan 60 / ask 120 / feed 180 per min/IP with JSON 429 (health never blocked); keep PNA CORS for the APK. Never commit `.db`, `*.db-wal/shm/journal`, `*.apk`, `dist/`, `node_modules/`, `.venv/`, `.env`.

## 3. Data Integrity & Honest Scoring
- Missing transcript/description ⇒ `evidence_status:"packaging_only"`, `content_mismatch:null`, honesty/slop `null`, `verdict:"Unverified"`, on-demand `force_whisper` — never fake 100/Legitimate/Worth Watching. `/ask` returns `source:"no_transcript"` (never fake `"tfidf"`).
- Top-level risk/verdict/explanation derive from multimodal score (weighted drivers 0.55/0.30/0.15); title-only values stay in `title_*`. `visual_exaggeration_score` canonically 0–100 backend-side. Payoff ratio only from trusted full durations, clamped [0,1]; real `M:SS` timestamps, never literal placeholders.
- Do not alter the 18-feature distribution without retraining (seed 42, 37,870 rows). Stopword/cue logic in `explainer.py`; NLI order strictly `(premise_chunk, hypothesis_title)` with dynamic `id2label`; `predict_batch` backward-compatible (Phase-4 RSS), `/api/scan/feed` classical-only via `predict_batch_classical`. LLM prompts get deterministic Python-computed metrics only (budgeted, `max_tokens≥1200` audits, 45s read timeout); validate JSON strictly.
- UI never leaks raw model keys — map via `modelBadge()`/`humanizeModelName()`; hide echoed neutral rewrites equal to the title.

## 4. Visual Craft & Extension UX
- Palette: `#07070A→#09090D`, `#F5F5F7` text, crimson `#EF4444/#FCA5A5`, silver `#E4E4E7`, mint `#34D399/#6EE7B7`, off-white primary CTA. Zero orange/amber/cyan/neon-purple.
- Verdict above fold at 390×844; heavy diagnostics collapsed by default; 0px horizontal overflow 390→1280+; visible focus rings; semantic controls; skeleton/offline/retry states.
- Thumbnails: render-before-hide (decode + `naturalWidth>120` + sized box ≥80×45 + `onerror` safety) — never black; exclude portrait Shorts from 16:9 replacement/crop; `#bl-player-root` mounted inside `#movie_player` (never `document.body`), sticker clear of the watermark, survives fullscreen + `.ytp-autohide`.

## 5. Preservation Contracts & Gates
- Preserve: web routes `/ /batch /benchmarks /report`, `?yt=` auto-scan, Report `go` prop, chart IDs, test IDs; APK `com.baitlens.app` share contract (`pendingShare`, `ShareIntentPlugin` cold+warm+dedupe, `ShareResult({text,onClose})`, `descEdited`).
- Gates: `cd backend && .venv/bin/pytest -q` (+ explicit lite run when touching ML/imports); `cd frontend && npx tsc --noEmit && npm test && npm run build`; `node --check extension/*.js`; `grep -rn "innerHTML" extension/` = 0; Playwright 1280×800 + 390×844 (0 console errors, 0px overflow) and extension pixel/fullscreen/keyboard checks when touching UI; `ruff`/`mypy`/`npm run lint` if configured.

## 6. Definition of Done (report every time)
- Exact files created/modified.
- Exact commands run + observed pass counts (pytest/vitest/tsc/build/node-check/innerHTML/Playwright if run).
- Security/hygiene: zero key leakage, zero `innerHTML`, zero `any`/`@ts-ignore`, zero LAN IPs / cloud-key strings in docs, zero stray `*.db-wal/shm` in `git status`.
- Live server confirmation (`:8019/api/health` if restarted) + manual steps (extension Reload, APK rebuild).
