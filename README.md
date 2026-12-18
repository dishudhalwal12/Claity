# BaitLens

BaitLens checks whether a YouTube title and thumbnail promise more than the video delivers. It scores the title, inspects the thumbnail, compares both against the transcript, and puts the verdict and the spoiler up front. The web app, the Chrome extension and the Android app all run the same scan.

The core runs locally. The trained title model, the thumbnail heuristics, transcript alignment and the extractive QA span need no API key. AI providers polish the audit wording and answer chat questions when one is configured. When none is configured, the local engine answers and the response says which engine produced the result. Nothing silently substitutes one model for another: a failed provider call is logged with a `[BAITLENS ERROR]` line and returned in the response `errors` list and `llm_error` field.

## Run it

```bash
./start.sh
```

That installs dependencies, trains the bundled demo model if the artifact is missing, then starts the API on http://localhost:8000 and the web app on http://localhost:5173. The `Makefile` splits the same steps into `setup`, `train`, `backend`, `frontend` and `start` targets.

One port note for this workspace: the backend runs on **8019** here because another local service owns 8000, and the Chrome extension defaults to 8019 for the same reason. `start.sh` and the `Makefile` still use 8000. If you see `Backend 404` from the extension, another app is probably on the port in its settings. Set the popup Backend API URL to `http://localhost:8019`, or start uvicorn with `--port 8000` and use 8000 consistently. Interactive API docs are at `/docs`; health is at `/api/health`.

## Repository layout

```
backend/app/api/        FastAPI handlers. Validation, rate limits, responses.
backend/app/services/   Scanner orchestration, YouTube ingest, community signals, LLM calls.
backend/app/ml/         Features, predictor, explainer, spoiler, alignment, QA, NLI, OCR.
backend/tests/          Pytest suites.
backend/artifacts/      Trained model bundle and evaluation report.
frontend/src/           React web app: Analyze, History and Batch, Benchmarks, Report.
frontend/android/       Capacitor project for the Android app.
extension/              Chrome MV3 extension. Plain JavaScript, no build step.
CONTEXT.md              Long-form notes on the system, metrics and verification.
AGENTS.md               Engineering, security and quality standard for this repo.
```

## How a scan works

The title gets a risk score from a model trained on clickbait headlines. Eighteen features describe the text itself, things like capitalisation, punctuation, digits and curiosity bait words. You can run any of the bundled models per scan, and the spoiler view shows which tokens pushed the score up or down.

The thumbnail is downloaded on the server and measured with Pillow. Saturation, shock colours, contrast and edge density roll up into one exaggeration score from 0 to 100. In the full profile, OCR reads any text burned into the thumbnail and blends its bait score into that number.

Captions come from the video. The server tries English manually created and generated tracks first, then translates the primary track (Hindi first when it exists), and only downloads audio for Whisper transcription when no usable caption track can be fetched. The Chrome extension can also send captions it read from the open tab, which avoids server side caption blocks entirely. Alignment between title and transcript uses sentence embeddings in the full profile and TF-IDF in the lite profile. A calibrated NLI check can raise the mismatch score when the transcript contradicts the title.

The three parts combine into one multimodal score: 55 percent title, 30 percent thumbnail, 15 percent mismatch. Verdicts follow the same cutoffs everywhere, at or above 65 for Clickbait and 40 to 64 for Borderline. A separate delivery card reports honesty out of 10, the gap between promise and delivery, padding, and an AI slop score that never feeds back into the clickbait score. The spoiler points at the moment the video actually pays off the title, with a jump link to that timestamp.

When no transcript or description is available, BaitLens says so plainly. The verdict becomes Unverified, mismatch and honesty come back as null instead of invented numbers, and the drawer offers a Transcribe Audio button that runs Whisper on demand. Ask Video answers from whatever context exists and labels it honestly, including description only and no transcript states.

## AI providers

Servers can configure one provider in `backend/.env` (see `backend/.env.example` for commented templates). Google AI Studio uses the `x-goog-api-key` header and structured JSON output. OpenCode Go uses `https://opencode.ai/inference/go/v1/chat/completions` with a Bearer key, a session header and an identifying user agent. OpenCode Console, OpenAI and local servers such as Ollama or LM Studio use the OpenAI compatible shape, using the environment names `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`.

Exactly the configured model is called, once, with a 45 second read timeout by default (`LLM_TIMEOUT_SECONDS` overrides it). There is no model hopping and no silent retry in a different format. Successful replies are cached in memory for an hour. The Chrome extension can also carry your own key per request. That key lives only in `chrome.storage.local`, travels with the scan request, and is never written to the server database, logs or responses. Custom base URLs get an SSRF check: HTTPS to public hosts, or plain HTTP to localhost for local servers.

## Chrome extension

Load it unpacked from this exact folder:

```
/Users/dishu/Downloads/BaitLens/extension
```

Open `chrome://extensions`, turn on Developer mode, choose Load unpacked, and select that folder. Pin BaitLens if you want the toolbar button.

On YouTube pages the extension replaces clickbait titles and thumbnails with cleaner ones. Community titles and frames from DeArrow come first. Otherwise the backend scores the visible titles in one batch, and unsubmitted videos get YouTube’s own mid video frame plus a formatted title (emojis removed, shouting capitalisation normalised, acronyms such as NASA and RBI left alone). Every changed card carries a small badge coloured by verdict. Hovering shows the risk percentage and where the clean version came from. Clicking the badge flips that card back to the original without opening the video. Shorts thumbnails stay untouched.

On watch pages a round sticker sits inside the player frame, so it stays visible in fullscreen. It opens a drawer with two tabs. Verdict shows risk, honesty, slop, the promise against delivery, the spoiler with a seek button, and bars for title bait, thumbnail hype and mismatch. Ask Video chats over the transcript with timestamp citations you can click to seek. Typing in the drawer cannot trigger YouTube playback shortcuts, and Escape closes the drawer instead of leaving fullscreen. Captions for both tabs come from the open tab through a small page bridge, falling back to the server loader when the tab has none.

The popup holds four switches (feed replacer, frame replacement, title formatting, sticker), a Quick Check for the current video, and AI plus connection settings. Quick Check also pulls captions from the tab. The Backend API URL defaults to `http://localhost:8019`, and a one time migration moves older stored settings from port 8000 and resets stale off switches.

## Android app

The web app is wrapped with Capacitor as `com.baitlens.app`. Sharing a YouTube link into BaitLens opens a full screen verdict that scans the video automatically, whether the app was cold or already running.

```bash
cd frontend && CAPACITOR_BUILD=1 VITE_API_URL=http://<your-mac-lan-ip>:8019 npm run build && npx cap sync android
cd android && ./gradlew assembleDebug   # JDK 21 required; the first run downloads Gradle
```

The API URL is baked in at build time, so rebuild the APK when the backend address changes. Copy the result to `./app-debug.apk` at the repo root if you want it next to the sources. Cleartext HTTP is enabled in the Android manifest for LAN demos. Turn it off before any store release.

## Model results on the bundled corpus

The repo ships a small demo corpus (2,400 headlines, half bait and half genuine, plus 120 spoiler pairs) so `make train` reproduces a working bundle without downloads. Stratified split, seed 42:

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---|---|---|---|---|
| Logistic Regression | 0.9521 | 0.9780 | 0.9250 | 0.9507 | 0.9953 |
| Linear SVM (Calibrated) | 0.9479 | 0.9778 | 0.9250 | 0.9462 | 0.9953 |
| Random Forest | 0.9417 | 0.9649 | 0.9167 | 0.9402 | 0.9947 |
| HistGradientBoosting | 0.9375 | 0.9487 | 0.9250 | 0.9345 | 0.9943 |

`CONTEXT.md` has the full 37,870 row results for the production bundle, including the transformer numbers. Every model clears the quality gate used in training (F1 at or above 0.88, ROC-AUC at or above 0.93). Live numbers are at `GET /api/models/benchmarks` and on the Benchmarks page.

## Tests

```bash
cd backend && .venv/bin/python -m pytest tests -q   # 97 passed
cd frontend && npm test && npx tsc --noEmit && npm run build   # 21 passed
```

The backend suite runs against a throwaway SQLite file and disables rate limiting unless a test enables it. Lite profile runs stay free of the deep learning imports; the full profile lazy loads them only when a scan actually needs them.

## Deployment notes

`backend/Dockerfile` builds the lite image (the default for Render, see `render.yaml`). `backend/Dockerfile.full` builds the full profile with the deep learning stack. API keys stay optional in both. Set `DATABASE_URL` for Postgres, or let SQLite run on the persistent disk Render provides. Scan endpoints are rate limited per bucket (scan 60, ask 120, feed 180 requests per minute per IP), and `RATE_LIMIT_ENABLED=false` turns that off, which is how the test suite runs.

Training on your own headlines works too:

```bash
cd backend && .venv/bin/python scripts/train_custom.py your.csv   # columns: headline,label
```
