# Sprint 05 — Closed-Loop Analytics & Real Self-Tuning Memory

- **Branch:** `sprint/05-analytics-self-tuning`
- **Status:** Done
- **Owner Decisions Honored:** `$0/mo` zero-dependency Node 22 native analytics loop; pulls directly from Upload-Post (`GET /api/uploadposts/post-analytics/<request_id>`) and YouTube Data API v3; runs locally via Express API + CLI (`npm run tune`) and weekly in GitHub Actions without paid third-party BI tools.

## 1. Goal
Close the feedback loop between published content and future prompt generation so `winners.json` few-shot memory and `rejectedLessons` self-tune from real audience metrics rather than remaining static seeds.

## 2. Delivered Scope
- **Live Post-Publish Metrics Ingestor ([`server/analytics/metricsIngestor.ts`](../../server/analytics/metricsIngestor.ts)):**
  - `extractYouTubeVideoId` across Shorts, watch, and `youtu.be` URLs.
  - `fetchUploadPostAnalytics` against official `GET /api/uploadposts/post-analytics/<request_id>` with `Authorization: Apikey` and top-level + per-platform aggregation.
  - `fetchYouTubeVideoStats` (batch up to 50 video IDs per request) + `resolveYouTubeAccessToken` (supports direct token, refresh credentials, or `YOUTUBE_TOKEN_JSON` OAuth exchange).
  - `syncLiveMetricsForRuns` non-destructively merges live stats into each run's `onlinePosts` and captures per-run retention (`avgViewPct`).
- **Closed-Loop Self-Tuner & Critic Calibration ([`server/analytics/selfTuner.ts`](../../server/analytics/selfTuner.ts)):**
  - `computePerformanceScore` (0–100 composite combining log-scaled reach, weighted engagement, retention `avgViewPct`, and CTR).
  - `computeCriticCalibration` (Pearson correlation `r`, high-score hit rate, score buckets `<=7`/`8`/`9`/`10`, actionable verdict).
  - `evaluateAndTuneWinners` auto-promotes top-quartile high-traffic runs into `winners.json`, logs bottom-quartile underperformers into `AgentRejectionLesson[]` (`early-drop-off`, `critic-overrated`, `weak-engagement`), skips low-traffic runs below `minViewsThreshold`, preserves manual seed winners, and deduplicates repeat runs idempotently.
- **Analytics Express API ([`server/routes/analytics.ts`](../../server/routes/analytics.ts), mounted in [`server.ts`](../../server.ts)):**
  - `GET /api/analytics/calibration` — live Critic vs. real-performance calibration report.
  - `POST /api/analytics/ingest` — ingest/update live post metrics for any run & channel.
  - `POST /api/analytics/tune` — run self-tuner (supports `dryRun`, `syncLive`, `minViews`), persists to studio state & `data/winners.json`, protected by heavy-endpoint rate limiter in [`server/middleware/safety.ts`](../../server/middleware/safety.ts).
- **Zero-Dep Weekly CLI & GitHub Actions Workflow:**
  - [`scripts/tune-winners.ts`](../../scripts/tune-winners.ts) (`npm run tune`, also runnable natively with `node scripts/tune-winners.ts`) replacing legacy [`scripts/tune_winners.py`](../../scripts/tune_winners.py) stub (which now forwards cleanly). Supports local `.data/` state + optional `data/published_metrics.json` for CI runners, writes `output/tuning-report.json`.
  - Updated [`.github/workflows/weekly-analytics-tune.yml`](../../.github/workflows/weekly-analytics-tune.yml) to Node 22 with `dry_run` / `min_views` inputs, Upload-Post + YouTube secrets, calibration report artifact upload, and automated `data/winners.json` commit.
- **Verification & Tests:**
  - Added [`tests/analyticsSelfTuner.test.ts`](../../tests/analyticsSelfTuner.test.ts) (7 new tests; total 60/60 passing via `npm test`).
  - Verified `node scripts/tune-winners.ts --dry-run` locally and full `npm run verify` (`tsc --noEmit && npm test && vite build`) in GitHub Actions CI.
