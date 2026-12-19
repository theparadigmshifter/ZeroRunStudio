# Sprint 00 — Verification Harness, CI Gate & Asset Diet

- **Status:** Done
- **Branch:** `sprint/00-verify-harness`
- **Locked Project Decisions (from Owner):**
  1. Keep side-studio modules (`VibeSelectha / JUCE`, `ParadigmShifter DnB`, `PersonalClientMockup`) inside ZeroRunStudio behind an isolated `src/modules/` feature toggle (Sprint 6).
  2. Use **Upload-Post** (unified 22-platform API / free tier: 2 profiles, 10 uploads/mo) as the primary Sprint 4 multi-platform publishing bus.
  3. Primary runtime is **local + GitHub Actions** ($0/mo); leave Express-to-Cloud-Run deployment as a future roadmap item.

## 1. Objective
Establish a fast, deterministic `$0` verification gate (`npm run verify`) backed by Node 22's built-in `node:test` runner (zero extra dependencies), TypeScript, Vite build, and GitHub Actions CI, and prune unreferenced screenshot / legacy HTML prototype bloat from `public/assets/aistudio/` so every future sprint runs cleanly and leanly.

## 2. Allowed Touchlist
- `package.json`, `tsconfig.json`
- `tests/**/*.test.ts`
- `.github/workflows/ci.yml`
- `docs/sprints/TEMPLATE.md`, `docs/sprints/SPRINT-00.md`
- `public/assets/aistudio/` (only unreferenced `image_*.png`, superseded `*.html` prototypes, and duplicate `vibe-selectha-improvement-brief_*.md`; preserved personal JPEGs, `IMG_*` photo, and `PERSONAL_OPERATING_MANUAL_CLAUDE_CODE_*.md`)

## 3. Explicit Non-Goals
- Do not refactor `server/geminiAgents.ts`, `server.ts`, or `server/stateStore.ts` yet (reserved for Sprint 1).
- Do not alter runtime behavior of production routes or UI components.

## 4. Acceptance Criteria
- [x] Zero-dependency Node 22 native TypeScript test runner configured (`npm test`).
- [x] Unified `npm run verify` script added (`npm run lint && npm test && npm run build`).
- [x] 21 deterministic unit tests added and passing across `deliveryValidation`, `subtitles`, `audioQc`, `pronunciation`, `wavTools`, `zip`, `computeTopicHash`, `studioQuotaMath`, and Firestore `DIRTY_DOZEN_PAYLOADS` / `firestore.rules` invariants.
- [x] `.github/workflows/ci.yml` added to run `npm run verify` on push and pull requests.
- [x] 37 confirmed unreferenced screenshots, superseded HTML prototypes, and duplicate brief removed from `public/assets/aistudio/`, reducing directory size from 6.6 MB to 1.9 MB (reclaiming ~4.7 MB from production `dist/`).

## 5. Verification Commands
```bash
npm test
npm run verify
```
