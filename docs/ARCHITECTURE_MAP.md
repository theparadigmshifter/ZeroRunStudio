# ZeroRunStudio — Architecture Map (Token-Lean Index)

> Read this map first at the start of every sprint instead of scanning the full repository.
> Verification gate: `npm run verify` (`tsc --noEmit && npm test && vite build`).

## 1. End-to-End Content Flow
`Scout (trendsProxy)` → `Generate (server/ai/engines)` → `Critic & Director Gate (server/ai/director)` → `Human Review & Lock (server/storage/runContentMutations)` → `Pre-Delivery Validation (src/lib/deliveryValidation)` → `Audio/Subtitle/MP4 Assembly (server/narratecue + media + ttsService)` → `Publish Queue & Upload-Post Bus (server/queue + server/publishers)` → `Closed-Loop Analytics & Self-Tuner (server/analytics + scripts/tune-winners)` → `Realized Treasury Ledger & Guarded Growth (server/treasury)`

## 2. Backend Directory Map (`server.ts` + `server/`)
- **`server.ts`** (~112L): Express bootstrap, JSON/urlencoded rawBody capture, safety/rate-limit middleware, mounts all 10 routers, Vite dev middleware / `dist/` static server.
- **`server/routes/`** (Express Routers):
  - `state.ts`: `/api/state`, `/api/state/config` (Global Kill-Switch cancels pending publish jobs + freezes promotion briefs), `/api/state/winners*`, `/api/state/history*`, `/api/usage`
  - `runs.ts`: `/api/runs/:id/{review,content,lifecycle,online,steps,artifact}`, `/api/runs/trash/empty`, `DELETE /api/runs/:id`
  - `media.ts`: `/api/voiceover/synthesize`, `/api/audio/{qc,master}`, `/api/runs/:id/{export-zip,render-mp4}`, `/api/runs/:id/media{,/mp4,/thumb}` (Media Vault + HTTP Range streaming)
  - `socialGates.ts`: `/api/social-gates*`, `/api/social-gates/uploadPost/status/:requestId`, `/api/publish-queue{,/enqueue,/process,/:jobId/cancel}`
  - `analytics.ts`: `GET /api/analytics/calibration`, `POST /api/analytics/ingest`, `POST /api/analytics/tune`
  - `treasury.ts`: `GET /api/treasury/ledger`, `PUT /api/treasury/config`, `POST /api/treasury/{entries,import-csv}`, signed webhooks `POST /api/treasury/webhooks/{stripe,gumroad,beehiiv}`, `POST /api/treasury/promotions/{generate,:id/approve,:id/reject,freeze}`
  - `trendsAndIdeas.ts`: `/api/trends/{scout,ideas}`, `/api/ideas/field`, `/api/reference/suggest-packs`, `/api/ai/rewrite`
  - `workflows.ts`: `/api/agents/run`, `/api/engines/run-stream` (SSE), `/api/workflow/run` (SSE)
  - `privateDocs.ts`: `/api/private-docs*`, `/api/private-roadmap-mockup*` (gitignored `.data/private-docs`)
  - `studioOps.ts`: `/api/studio/{recruit*,health*,optimize,bug-report}`, `/api/roadmap/*`, `/api/drive/triage`, `/api/music/*`, `/api/vibe/*`
- **`server/ai/`** (re-exported via thin barrel `server/geminiAgents.ts`):
  - `quotaPolicy.ts`: Gemini client, model constants, retry/transient/quota classification, cooldown locks, budget ceilings, duplicate guards.
  - `client.ts`: `callJsonAgent`, production dial resolver, text/caption helpers, re-exports `quotaPolicy`.
  - `director.ts`: `runProfessionalScriptwriterAgent`, `runCreativeDirectorAgent`, visual palettes/motifs.
  - `engines/`: `index.ts` (`executeEnginePipeline`), `satire.ts`, `vintageComic.ts`, `trendJacking.ts`, `seoDirectory.ts`, `referenceChain.ts`.
  - `assist/`: `ideas.ts`, `inspirationAndRewrite.ts`, `recruiting.ts`, `roadmapAudit.ts`, `driveMusicHealth.ts`.
- **`server/storage/` & `server/seeds/`** (re-exported via thin barrel `server/stateStore.ts`):
  - `storage/atomicJson.ts`: `writeJsonAtomicSync` (temp file + rename), `readJsonSafeSync`, `enqueueFileWrite` serializer.
  - `storage/coreState.ts`: `loadStudioState`, `saveStudioState`, config/winners/history/usage/today-count CRUD.
  - `storage/runContentMutations.ts`: review status, content edits, step trace edits, artifact patching.
  - `storage/runLifecycle.ts`: archive/trash/delete/empty-trash, online publication tracking.
  - `storage/quotaLocks.ts`: persisted `.data/model-quota-locks.json`.
  - `storage/extensionStores.ts`: music distribution chain & Vibe checkpoints persistence.
  - `seeds/defaultRoadmap.ts` & `seeds/defaultStudioData.ts`: static default seeds.
- **`server/narratecue/` & `server/media/`** (Broadcast Audio, Multi-Scene Video Compositor & Media Vault):
  - `narratecue/broadcastMix.ts`: two-pass EBU R128 `-14 LUFS` voice bus, sidechain-ducked bed, `buildMultiSceneFilterGraph`, multi-scene Ken Burns + `xfade` `renderBroadcastMp4`.
  - `narratecue/wavTools.ts`: PCM16 WAV builder/reader, duration, silence trim, FFmpeg pitch-preserving stretch.
  - `narratecue/zip.ts`: zero-dependency PKZIP archive builder with zip-slip protection.
  - `media/sceneRenderer.ts`: `buildSceneStoryboard` (CreativeDirection beats + ComicPanels) & zero-dep procedural cinema PNG renderer.
  - `media/sfxAndTiming.ts`: measured-duration caption alignment & procedural scene-cut whoosh/sub-hit SFX WAV synth.
  - `media/mediaVault.ts`: persistent `.data/renders/<runId>/` MP4/thumb/ASS vault with content-hash cache invalidation.
- **`server/analytics/`** (Closed-Loop Metrics & Self-Tuning Memory):
  - `analytics/metricsIngestor.ts`: `extractYouTubeVideoId`, `fetchUploadPostAnalytics` (`GET /api/uploadposts/post-analytics/<request_id>`), `fetchYouTubeVideoStats` (batch Data API v3), `resolveYouTubeAccessToken`, `syncLiveMetricsForRuns`.
  - `analytics/selfTuner.ts`: `computePerformanceScore`, `computeCriticCalibration` (Pearson `r`, hit rate, score buckets), `selectVerifiedFewShotWinners` (evidence-only LLM prompt filter), `evaluateAndTuneWinners` (auto-promotes verified top-quartile hooks to `winners.json`, logs bottom-quartile underperformers to `rejectedLessons`).
  - `analytics/manualMetrics.ts` + `scripts/log-metrics.ts`: Zero-dep `npm run log-metrics` CLI recording real 48h YouTube Studio metrics to `data/published_metrics.json` and promoting ONLY Shorts clearing the retention gate (`>= 100 views`, `>= 65%` Viewed vs. Swiped, `>= 70%` Avg View %) into `data/winners.json`.
- **`server/treasury/`** (Realized Revenue Ledger & Guarded Growth):
  - `treasury/webhookVerify.ts`: HMAC-SHA256 signature verification (Stripe w/ replay window, Gumroad, Beehiiv) + payout normalizers + CSV parser.
  - `treasury/treasuryLedger.ts`: Atomic `.data/treasury-ledger.json` store, idempotent event dedup, penny-exact profit splits (default 70% Owner / 30% Reinvest), realized engine earnings sync.
  - `treasury/promotionGuard.ts`: Read-only ROAS-gated promotion briefs, explicit human approval with hard daily/monthly/pool caps, immediate Global Kill-Switch freeze.
- **Standalone Backend Services, Queue & Middleware:**
  - `server/publishers/uploadPost.ts`: Upload-Post unified 22-platform REST client (`POST /api/upload` multipart MP4, `POST /api/upload_text`, `GET /api/uploadposts/me`, `GET /api/uploadposts/status`, `Idempotency-Key`, free-tier 10/mo quota tracker).
  - `server/queue/publishQueue.ts`: Durable `.data/publish-queue.json` queue with idempotency, exponential backoff retries, Pre-Delivery Gate validation, and Kill-Switch freeze.
  - `server/middleware/safety.ts`: Fail-closed server bind guard (`resolveSafeServerBind` defaults `HOST=127.0.0.1`, refuses non-loopback binding without `STUDIO_API_TOKEN`), optional `STUDIO_API_TOKEN` auth (HMAC-signed webhooks exempt), cross-site browser mutation origin guard, sliding-window heavy-endpoint rate limiter.
  - `server/automation/headlessRunner.ts` + `scripts/run-headless.ts`: Unified TypeScript headless runner (`npm run headless`) enforcing `dailyPostCap`, `lockedEngine` (1-niche validation lock), deterministic pre-LLM niche relevance filter (`isTopicRelevantToNiche`), fail-closed Gemini TTS quarantine (`output/quarantined_runs.json`), Kill-Switch, dry-run planning, and `unlisted`/`private` staging.
  - `scripts/publish_youtube.py`: Compliant YouTube Shorts stager (`containsSyntheticMedia=True`, skips quarantined runs, no auto-comment spam, blocks placeholder affiliate tags & enforces FTC disclosure).
  - `scripts/tune-winners.ts`: Zero-dep Node 22 weekly self-tuning CLI (`npm run tune`) replacing legacy `scripts/tune_winners.py`.
  - `server/socialGates.ts`: gate verification, secret storage (`.data/social-gates.json`), dispatchers (Upload-Post + direct CMS/social gates).
  - `server/trendsProxy.ts`: zero-key Reddit/Lemmy/HN trend scouting + `computeTopicHash` 48h dedup.
  - `server/ttsService.ts`: Gemini 3.8 Flash / Flash-Lite TTS synthesis + usage telemetry (`Puck` / `Charon` / `Fenrir` / `Kore` / `Zephyr`).
  - `server/studioOps.ts`: 0-token health audit, safe asset pruner, bug report builder.

## 3. Shared Domain Contracts (`src/lib/` & `src/types.ts`)
- `src/types.ts`: Canonical shared domain types for client and server (including `WinnerVerifiedMetrics`).
- `src/lib/deliveryValidation.ts`: Canonical Pre-Delivery Validation Engine (`block` / `review` / `pass`) shared by UI & server (hard-blocks placeholder affiliate tags on active outbound gates).
- `src/lib/revisionDiff.ts`: Zero-dep LCS line/sentence diff & `PipelineRun` revision comparison helper.
- `src/lib/engineRegistry.ts`: Built-in + custom engine definitions.
- `src/lib/studioQuotaMath.ts`: Daily token/call quota & roadmap workload math.
- `src/lib/narratecue/{subtitles,audioQc,pronunciation}.ts`: Pure browser+Node broadcast caption/DSP/TTS helpers.
- `src/lib/firebaseSync.ts` (thin 31L barrel) → `src/lib/firebase/{sanitizers,workspaceSync,sideModulesSync}.ts` + `firestore.rules` + `security_spec.md`.

## 4. Frontend Directory Map (`src/App.tsx`, `src/modules/`, `src/components/`)
- **`src/App.tsx`**: Lean shell with lazy-loaded workspace views, `StudioErrorBoundary` (`components/layout/StudioErrorBoundary.tsx`), nav config (`components/layout/studioNavConfig.ts`), and `Side Modules (N/3)` toggle drawer.
- **`src/modules/`** (Isolated Optional Side-Studio Feature Toggles — off by default for clean core navigation):
  - `moduleRegistry.ts`: `vibeSelectha`, `paradigmShifterDnb`, `personalClientMockup` toggle flags, localStorage persistence, engine filter helpers.
  - `lazyModules.tsx`: Code-split `React.lazy` entrypoints (`LazyVibeSelecthaLivePanel`, `LazyJucePluginKitPanel`, `LazyParadigmShifterChainPanel`, `LazyPersonalClientMockupView`, `LazyLiveStorefrontMockup`).
  - `ModuleToggleDrawer.tsx`: 1-click toggle drawer accessible from sidebar footer.
- **Modularized Core Panels:**
  - `components/ReviewPublishQueuePanel.tsx` + `components/TreasuryLedgerTab.tsx`: Unified Review & Diff Queue, Upload-Post/CMS Publish Queue + monthly quota bar, Critic Calibration & Self-Tuner, and Realized Treasury Ledger & ROAS-Gated Promotion Briefs.
  - `components/EnginePreviews.tsx` (thin 9L barrel) → `components/previews/{shared,Engine1Preview,Engine2Preview,Engine3Preview,Engine4Preview}.tsx`.
  - `components/VideoPlaybackSuite.tsx` + `components/playback/playbackCanvas.ts` (canvas motif presets & caption helpers).
  - `components/RoadmapPanel.tsx` + `components/roadmap/roadmapConstants.ts` (turnaround presets, quota constants, priority scoring).

## 5. Automation, CI & Tests
- **Tests (`tests/*.test.ts`):** Run via `npm test` (zero-dep Node 22 `node:test`).
- **CI (`.github/workflows/ci.yml`):** Runs `npm run verify` on push/PR.
- **Workflow Pipelines (`.github/workflows/`):** `engine-pipeline.yml` (`workflow_dispatch`-only during 30-day 1-niche validation, default `satire-commentary`, read-only permissions with artifact upload and zero bot commits to `main`), `weekly-analytics-tune.yml` (Node 22 zero-dep `scripts/tune-winners.ts` pulling Upload-Post/YouTube live metrics, calibrating Critic scoring, and updating `data/winners.json`).
- **Sprint Specs (`docs/sprints/`):** `TEMPLATE.md` + `SPRINT-00.md` .. `SPRINT-08.md`.

## 6. Locked Architectural Decisions
1. Side-studio modules (`VibeSelectha / JUCE`, `ParadigmShifter DnB`, `PersonalClientMockup`) live inside ZeroRunStudio behind isolated `src/modules/` lazy feature toggles (Shipped in Sprint 6).
2. Primary multi-platform publishing bus is **Upload-Post** unified API (Shipped in Sprint 4).
3. Primary runtime is **local + GitHub Actions** ($0/mo); Cloud Run deployment remains a future roadmap item.
4. 30-Day 1-Niche Demand Validation Lock: `satire-commentary` locked onto PC Gaming / GPU / Tech Hype with evidence-only `winners.json` (`npm run log-metrics`) and `workflow_dispatch`-only CI (Shipped in Sprint 8).
