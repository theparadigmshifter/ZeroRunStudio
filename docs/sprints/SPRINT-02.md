# Sprint 02 — Local/CI Safety Guardrails & Unified Headless Automation CLI

- **Status:** Done
- **Branch:** `sprint/02-safety-headless-cli`
- **Model Tier Guidance:** `pro` for middleware security & headless orchestration contracts · `flash` for CLI wiring & tests

## 1. Objective
Harden the local Express API against cross-site browser mutations and runaway request spikes without Cloud Run bloat, and retire the split-brain Python pipeline in `.github/workflows/engine-pipeline.yml` by unifying scheduled/manual runs onto a shared TypeScript headless runner (`scripts/run-headless.ts`) that enforces `dailyPostCap`, rotates across all 4 core engines, respects Kill-Switch, and stages outputs safely as `unlisted`/`private`.

## 2. Allowed Touchlist
- `server/middleware/safety.ts`, `server.ts`, `.env.example`
- `server/automation/headlessRunner.ts`, `scripts/run-headless.ts`, `package.json`
- `.github/workflows/engine-pipeline.yml`, `scripts/publish_youtube.py`
- `tests/safetyMiddleware.test.ts`, `tests/headlessRunner.test.ts`
- `docs/ARCHITECTURE_MAP.md`, `docs/sprints/SPRINT-02.md`

## 3. Explicit Non-Goals
- No Cloud Run / Firebase Admin ID token middleware (explicitly deferred per owner decision).
- No multi-scene video compositor changes yet (reserved for Sprint 3).
- No Upload-Post publishing bus integration yet (reserved for Sprint 4).

## 4. Acceptance Criteria
- [x] `server/middleware/safety.ts` enforces optional `STUDIO_API_TOKEN` (constant-time comparison), blocks untrusted cross-site `POST/PUT/PATCH/DELETE` browser origins on `/api/*`, and rate-limits heavy AI/media/dispatch routes.
- [x] `server/automation/headlessRunner.ts` + `scripts/run-headless.ts` run directly against shared `server/` TypeScript modules (`trendsProxy`, `geminiAgents`, `narratecue`, `deliveryValidation`, `atomicJson`).
- [x] `dailyPostCap` enforced against today's Pacific-day entries in `data/history.json` (eliminating the 12-runs/day overshoot bug).
- [x] `engine: auto` rotates fairly across all 4 built-in engines instead of hardcoding `satire-commentary`.
- [x] Unattended pipeline runs and `scripts/publish_youtube.py` stage videos as `unlisted`/`private` by default and enforce `KILL_SWITCH` + `killSwitchActive`.
- [x] Unit tests cover safety middleware, rate limits, Kill-Switch, daily cap, rotation, dry-run, and staging; full GitHub Actions `npm run verify` passes.

## 5. Verification Commands
```bash
npm test
npm run verify
```
