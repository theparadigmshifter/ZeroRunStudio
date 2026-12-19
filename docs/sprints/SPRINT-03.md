# Sprint 03 — Multi-Scene Visual Video Compositor & Persistent Media Vault

- **Status:** Done
- **Branch:** `sprint/03-visual-compositor-vault`
- **Model Tier Guidance:** `pro` for FFmpeg multi-scene filtergraph math, procedural PNG renderer & Range streaming · `flash` for unit tests & docs

## 1. Objective
Upgrade Broadcast MP4 rendering from a flat single-color subtitle rectangle into a multi-scene cinema compositor (distinct procedural visual frames per beat/comic panel, Ken Burns `zoompan`, `xfade` beat cuts, beat-synced transition SFX, and audio-aligned captions + timed scene callouts), backed by a persistent per-run Media Vault with content-hash caching and HTTP Range (`206`) streaming.

## 2. Allowed Touchlist
- `server/media/sceneRenderer.ts`, `server/media/sfxAndTiming.ts`, `server/media/mediaVault.ts`
- `server/narratecue/broadcastMix.ts`
- `src/lib/narratecue/subtitles.ts`
- `server/routes/media.ts`
- `scripts/run-headless.ts`
- `tests/sceneCompositorAndVault.test.ts`
- `docs/ARCHITECTURE_MAP.md`, `docs/sprints/SPRINT-03.md`

## 3. Explicit Non-Goals
- No paid external video/image SaaS dependencies (stays strictly `$0/mo` with zero new npm dependencies).
- No frontend `VideoPlaybackSuite.tsx` refactor yet (reserved for Sprint 6).
- No Upload-Post publishing bus yet (reserved for Sprint 4).

## 4. Acceptance Criteria
- [x] `server/media/sceneRenderer.ts` converts `CreativeDirection.sceneBeats`, `ComicPanel[]`, or script sentences into timed `StoryboardScene[]` and encodes distinct procedural cinema PNG frames (`monolith-grid`, `speed-lines`, `noir-venetian`, `hud-reticle`, `halftone-slash`, `skyline-rain`).
- [x] `server/media/sfxAndTiming.ts` aligns caption timings to measured WAV duration and synthesizes cut-aligned whoosh/sub-hit transition SFX WAVs.
- [x] `server/narratecue/broadcastMix.ts` composites multi-scene frames via `zoompan` + `xfade` + `ass=captions.ass` + transition SFX mix and exports Scene 0 PNG thumbnails.
- [x] `server/media/mediaVault.ts` + `server/routes/media.ts` persist per-run MP4s/thumbnails/ASS with content-hash cache hits (`X-ZeroRun-Cache-Hit`) and expose `GET /api/runs/:id/media`, `GET /api/runs/:id/media/mp4` (with HTTP `206` Range streaming), and `GET /api/runs/:id/media/thumb`.
- [x] `scripts/run-headless.ts` uses the upgraded multi-scene compositor and writes thumbnail PNGs.
- [x] Deterministic unit tests passing locally (`npm test`) and full GitHub Actions `npm run verify` green.

## 5. Verification Commands
```bash
npm test
npm run verify
```
