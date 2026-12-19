# Sprint 01 — Backend Modularization, Atomic State & Context Map

- **Status:** Done
- **Branch:** `sprint/01-server-modularization`
- **Model Tier Guidance:** `flash` for verbatim extraction & unit tests · `pro` for module boundaries & atomic concurrency design

## 1. Objective
Decompose the three largest server monoliths (`server/geminiAgents.ts` 4,564L, `server/stateStore.ts` 2,107L, `server.ts` 2,010L) into cohesive ~100–520 line modules behind backwards-compatible barrels, upgrade JSON persistence to crash-safe atomic writes + per-file async serialization, and publish `docs/ARCHITECTURE_MAP.md` to slash per-sprint token overhead.

## 2. Allowed Touchlist
- `server.ts`, `server/routes/*.ts`
- `server/stateStore.ts`, `server/storage/*.ts`, `server/seeds/*.ts`
- `server/geminiAgents.ts`, `server/ai/**/*.ts`
- `server/socialGates.ts` (atomic write upgrade only)
- `docs/ARCHITECTURE_MAP.md`, `docs/sprints/SPRINT-01.md`
- `tests/atomicJson.test.ts`

## 3. Explicit Non-Goals
- No behavioral changes to API routes, prompts, or frontend components.
- No new runtime dependencies.

## 4. Acceptance Criteria
- [x] `server/stateStore.ts` decomposed into `server/storage/{atomicJson,coreState,quotaLocks,extensionStores,runContentMutations,runLifecycle}.ts` + `server/seeds/{defaultRoadmap,defaultStudioData}.ts` with 57-line barrel preserving all 33 exports.
- [x] `server/geminiAgents.ts` decomposed into 14 focused modules under `server/ai/{quotaPolicy,client,director,engines/*,assist/*}` with 27-line barrel preserving all 12 public functions + exported interfaces.
- [x] `server.ts` decomposed into 8 Express routers under `server/routes/` (98-line `server.ts` bootstrap; all 54 endpoints preserved).
- [x] Crash-safe `writeJsonAtomicSync` + `enqueueFileWrite` added and applied across stateStore, quotaLocks, extensionStores, and socialGates.
- [x] `docs/ARCHITECTURE_MAP.md` created as the single-read index for future sprints.
- [x] Unit tests for atomic writes, concurrent serialization, and stateStore barrel exports passing + full GitHub Actions `npm run verify` green.

## 5. Verification Commands
```bash
npm test
npm run verify
```
