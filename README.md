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
- **YouTube Lab** — URL oEmbed + `hqdefault` thumbnail, or image upload; Pillow shock-palette/saturation/contrast/edge heuristics → multimodal score
- **Spoiler Studio** — Webis-22 style Phrase/Passage/Multi-part extraction, 6 classic examples
- **Batch & History** — CSV upload or 1-click demo, scored-CSV export, searchable persistent history
- **ML Benchmarks & XAI** — comparison table, confusion heatmaps, ROC curves, CV, top-15 features, tactic breakdown, PNG/CSV downloads
- **Academic Report Studio** — 1-click Amity University Online pack (`.md` + `.csv` + `.json` via `GET /api/research/export-report?fmt=…`) with live Chapter 4 tables and APA citations (Chakraborty et al. 2016, Webis-Clickbait-17/22, multimodal research)

## Tests
```bash
cd backend && .venv/bin/python -m pytest tests -v   # 9 passed
cd frontend && npm run test && npx tsc --noEmit && npm run build  # 5 passed, 0 TS errors
```
Custom corpus training: `cd backend && .venv/bin/python scripts/train_custom.py your.csv` (columns `headline,label`).
