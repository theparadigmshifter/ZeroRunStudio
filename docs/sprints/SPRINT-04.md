# Sprint 04 — Durable Publish Queue & Upload-Post Unified Publishing Bus

- **Status:** Done
- **Branch:** `sprint/04-publish-queue-uploadpost`
- **Model Tier Guidance:** `pro` for queue idempotency/retry state machine & Upload-Post OpenAPI multipart contract · `flash` for contract tests & docs

## 1. Objective
Ship fast, reliable multi-platform publishing across 22 platforms through **Upload-Post** (free tier: 2 profiles, 10 uploads/month) backed by a durable local Publish Queue (`.data/publish-queue.json`) with idempotency keys, exponential backoff retries, server-side Pre-Delivery Validation, and instant Global Kill-Switch cancellation.

## 2. Allowed Touchlist
- `src/types.ts` (add `'uploadPost'` to `SocialGateId`)
- `server/publishers/uploadPost.ts`
- `server/queue/publishQueue.ts`
- `server/socialGates.ts`, `server/routes/socialGates.ts`, `server/routes/state.ts`, `server/routes/workflows.ts`, `server/middleware/safety.ts`
- `tests/publishQueueAndUploadPost.test.ts`
- `docs/ARCHITECTURE_MAP.md`, `docs/sprints/SPRINT-04.md`

## 3. Explicit Non-Goals
- No third-party SDK install required (uses Node 22 native `fetch`, `FormData`, `Blob`).
- No post-publish analytics ingestion yet (reserved for Sprint 5).
- No frontend review/queue UI refactor yet (reserved for Sprint 6).

## 4. Acceptance Criteria
- [x] `server/publishers/uploadPost.ts` implements Upload-Post's official REST spec (`Authorization: Apikey`, `Idempotency-Key`, `GET /api/uploadposts/me`, `POST /api/upload` multipart MP4, `POST /api/upload_text` JSON, `GET /api/uploadposts/status`) plus free-tier 10/mo quota tracking.
- [x] `server/queue/publishQueue.ts` persists jobs atomically with `(runId, gateId, platforms, aspect)` idempotency, server-side `evaluatePreDeliveryReport` checks, exponential backoff retries, and instant `cancelAllPendingJobs` on Kill-Switch.
- [x] `uploadPost` registered as a first-class gate in `server/socialGates.ts` automatically reading cached MP4s from the Media Vault for video engines.
- [x] `/api/publish-queue`, `/api/publish-queue/enqueue`, `/api/publish-queue/process`, `/api/publish-queue/:jobId/cancel`, and `/api/social-gates/uploadPost/status/:requestId` wired and rate-limited.
- [x] `/api/workflow/run` enqueues real `PublishJob` records when auto-approved with connected gates instead of printing placeholder "Queued" status.
- [x] Mocked HTTP contract tests & queue state-machine tests passing locally (`npm test`) and in GitHub Actions (`npm run verify`).

## 5. Verification Commands
```bash
npm test
npm run verify
```
