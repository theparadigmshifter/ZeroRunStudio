# Sprint 08 — Hardening, Compliance, Viral Commentary Upgrade & 1-Niche Demand Validation

- **Branch:** `sprint/08-hardening-compliance`
- **Status:** Done
- **Owner Decisions Honored:**
  1. **Single-Niche Lock & Viral Upgrade:** Locked `satire-commentary` onto **PC Gaming / GPU / Tech Hype** AND upgraded the satire writers' room into a smarter, sharper, funnier viral commentary engine (3 comedic archetypes, 0–2s scroll-stopper, mid-video turn, closer punch, strict source-grounding).
  2. **GitHub Actions Cadence:** Switched `.github/workflows/engine-pipeline.yml` to **`workflow_dispatch` only** (zero automated bot commits to `main`; outputs uploaded as workflow artifacts).
  3. **Evidence-Only Few-Shot Memory:** Cleared `data/winners.json` (and fresh `DEFAULT_WINNERS`) to `[]` until real YouTube Shorts retention metrics are recorded via `npm run log-metrics`, and restricted LLM few-shot prompt injection strictly to entries with `verifiedMetrics`.

## 1. Goal
Close the highest-severity security, compliance, and silent-failure gaps across the Express server, headless pipeline, and YouTube staging script; replace fabricated few-shot signals with verified retention tracking; upgrade `satire-commentary` for genuinely funny, source-grounded viral retention; and lock the studio onto one niche and one engine for a disciplined 30-day manual demand-validation test.

## 2. Delivered Scope (Part A — Code Hardening & Upgrade)
- **A1. Fail-Closed Server Binding & Auth ([`server/middleware/safety.ts`](../../server/middleware/safety.ts), [`server.ts`](../../server.ts), [`.env.example`](../../.env.example)):**
  - Default Express bind host to `127.0.0.1` (`process.env.HOST || '127.0.0.1'`).
  - Added `isLoopbackBindHost()` and `resolveSafeServerBind()`: fails closed on startup (throws and exits before listening) if bound to any non-loopback host (e.g., `0.0.0.0`) without `STUDIO_API_TOKEN` configured.
- **A2. Fail-Closed TTS Quarantine & Gemini Voice Reconciliation ([`scripts/run-headless.ts`](../../scripts/run-headless.ts), [`server/automation/headlessRunner.ts`](../../server/automation/headlessRunner.ts), [`config/engine_config.json`](../../config/engine_config.json), [`server/seeds/defaultStudioData.ts`](../../server/seeds/defaultStudioData.ts)):**
  - Added `GEMINI_VOICE_CATALOG` (`Puck`, `Charon`, `Fenrir`, `Kore`, `Zephyr`) + `resolveGeminiVoice()` and aligned `voiceName` to `"Puck"` (replacing legacy Edge-TTS `en-US-ChristopherNeural`).
  - Stopped `scripts/run-headless.ts` from rendering voiceless ambient-drone MP4s when Gemini TTS fails: marks runs `{ audioMissing: true, quarantined: true, quarantineReason }`, excludes them from `output/ready_to_render.json`, and writes them to `output/quarantined_runs.json`.
- **A3. Single-Niche Lock, Deterministic Relevance Filter & CI Cleanup ([`server/automation/headlessRunner.ts`](../../server/automation/headlessRunner.ts), [`config/engine_config.json`](../../config/engine_config.json), [`.github/workflows/engine-pipeline.yml`](../../.github/workflows/engine-pipeline.yml)):**
  - Added pure deterministic `isTopicRelevantToNiche(topic, allowKeywords, blockKeywords)` applied before Gemini calls so off-niche stories (math proofs, CVEs, foreign bills) are dropped at 0 token cost.
  - Locked `config/engine_config.json` to `"lockedEngine": "satire-commentary"`, `"dailyPostCap": 2`, empty safe `"affiliates"`, `"socialAutoPost.masterEnabled": false`, and PC Gaming / GPU / Tech Hype allow/block keyword lists.
  - Switched `engine-pipeline.yml` to `workflow_dispatch` only with `permissions: contents: read`, default engine `satire-commentary`, zero bot commits to `main`, and artifact upload of `output/`.
- **A4. Platform Compliance, Synthetic Disclosure, Source-Grounding & Viral Commentary Upgrade ([`scripts/publish_youtube.py`](../../scripts/publish_youtube.py), [`src/lib/deliveryValidation.ts`](../../src/lib/deliveryValidation.ts), [`server/ai/engines/satire.ts`](../../server/ai/engines/satire.ts), [`server/ai/engines/vintageComic.ts`](../../server/ai/engines/vintageComic.ts)):**
  - In `publish_youtube.py`: sets `status.containsSyntheticMedia = True`, removes automated top-level Amazon comment spam, skips quarantined/audio-missing items, blocks empty/placeholder tags (`""`, `zerorun-20`, `yourtag-20`, `example-20`), and appends mandatory FTC/Amazon disclosure (`"As an Amazon Associate I earn from qualifying purchases."`) whenever a real tag is configured.
  - In `deliveryValidation.ts`: upgraded `affiliate-placeholder` to hard `'block'` when publishing to an active outbound gate (`requireConnectedGate && connectedGates.length > 0`), keeping `'review'` for local draft staging.
  - Upgraded `server/ai/engines/satire.ts` into a sharp, clever, funny viral commentary writers' room (3 comedic archetypes — Deadpan Roast, Relatable Discord Storyteller, Corporate-Speak Translator — 75–105 words, 0–2s scroll-stopper, mid-video turn, closer punch, `rejectedLessons` avoidance, and strict `SOURCE_GROUNDING_RULE` enforced by both writers and the Critic). Added `SOURCE_GROUNDING_RULE` to `vintageComic.ts` as well.
- **A5. Evidence-Only Few-Shot Memory & Manual YouTube Studio Metrics CLI ([`src/types.ts`](../../src/types.ts), [`server/analytics/selfTuner.ts`](../../server/analytics/selfTuner.ts), [`server/analytics/manualMetrics.ts`](../../server/analytics/manualMetrics.ts), [`scripts/log-metrics.ts`](../../scripts/log-metrics.ts), [`data/winners.json`](../../data/winners.json), [`package.json`](../../package.json)):**
  - Added `WinnerVerifiedMetrics` + `verified?: boolean` to `WinnerEntry` and `selectVerifiedFewShotWinners()` so LLM few-shot prompts ONLY inject entries backed by real retention metrics.
  - Cleared `data/winners.json` and `DEFAULT_WINNERS` to `[]`.
  - Added zero-dep Node 22 CLI `npm run log-metrics` (`scripts/log-metrics.ts` + `server/analytics/manualMetrics.ts`) that logs every published Short to `data/published_metrics.json` and auto-promotes ONLY Shorts clearing the retention gate (`>= 100 views`, `>= 65% Viewed vs. Swiped`, `>= 70% Avg View Percentage`) into `data/winners.json` with `verified: true`.

## 3. Part B — 30-Day Manual Demand-Validation Protocol (Operational Playbook)
1. **Workbench Mode:** Use ZeroRun Studio as your Scout + Script + Voiceover + Fact-Check workbench (`satire-commentary` · PC Gaming / GPU / Tech Hype). Assemble visuals manually in CapCut/DaVinci Resolve (real screenshots, gameplay/hardware clips, or public-domain archival clips) and publish 20–30 Shorts directly in YouTube Studio.
2. **48h Evidence Logging:** After 48 hours per Short, log real YouTube Studio numbers:
   ```bash
   npm run log-metrics -- \
     --title "Short Title" \
     --hook "Your exact 0-2s opening line" \
     --views 1850 --viewed-pct 71.4 --avg-view-pct 82.0 --subs 22
   ```
3. **Founder Hygiene Checklist (Outside Code):**
   - Decide whether to flip `theparadigmshifter/ZeroRunStudio` to Private before storing live channel operational data.
   - Only enable affiliate tags once an active Associate/partner ID is owned (or lead with a Beehiiv newsletter / Gumroad lead magnet).
4. **Go / Pivot Threshold (After 20–30 Shorts):**
   - **GO (scale auto-compositor + Upload-Post schedule):** Median `>= 65–70%` Viewed vs. Swiped (3s hold), `>= 70%` avg view percentage, and `>= 1%` subscribers per 1k views (or repeatable offer clicks).
   - **PIVOT:** Tune hook archetypes, pacing, or sub-niche using logged `published_metrics.json` evidence before scaling automation volume.
