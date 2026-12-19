# Sprint 07 — Automated Revenue Ledger & Guarded Growth

- **Branch:** `sprint/07-revenue-ledger-guarded-growth`
- **Status:** Done
- **Owner Decisions Honored:** `$0/mo` zero-dependency Node 22 architecture; strictly separates realized revenue from modeled projections; keeps Express-to-Cloud-Run deployment documented as a clean future roadmap item.

## 1. Goal
Close the monetization loop with verified inbound payout ingestion, configurable profit-split tagging, and ROAS-gated promotion briefs bounded by hard daily/monthly spend caps, explicit human approval, and immediate Global Kill-Switch freeze.

## 2. Delivered Scope
- **Cryptographic Inbound Webhook Verification & Normalizers ([`server/treasury/webhookVerify.ts`](../../server/treasury/webhookVerify.ts)):**
  - `verifyStripeWebhookSignature` (`Stripe-Signature` HMAC-SHA256 with `crypto.timingSafeEqual` and 300s replay-attack tolerance).
  - `verifyGumroadWebhookSignature` (HMAC-SHA256 / constant-time token check).
  - `verifyBeehiivWebhookSignature` (HMAC-SHA256 timestamped & body verification).
  - Normalizers (`normalizeStripeWebhookEvent`, `normalizeGumroadWebhookEvent`, `normalizeBeehiivWebhookEvent`) + RFC-4180 CSV parser (`parseTreasuryCsv`).
- **Durable Realized Treasury Ledger & Profit-Split Engine ([`server/treasury/treasuryLedger.ts`](../../server/treasury/treasuryLedger.ts)):**
  - Atomic crash-safe `.data/treasury-ledger.json` storage (`writeJsonAtomicSync` + `enqueueFileWrite`).
  - Idempotent event deduplication by `externalEventId` so webhook retries never double-count.
  - Penny-exact integer-cent profit split (default `70% Owner Reserve / 30% Reinvestment Pool / 0% Tax Reserve`) + `buildRealizedEarningsConfigPatch` to update realized engine earnings cleanly without mixing with modeled projections.
- **ROAS-Gated Promotion Briefs & Hard Spend Guardrails ([`server/treasury/promotionGuard.ts`](../../server/treasury/promotionGuard.ts)):**
  - `generateRoasPromotionBriefs`: generates read-only `'proposed'` recommendations from organic winners bounded by realized reinvestment pool headroom.
  - `approvePromotionBrief`: requires explicit human approval, `budgetGuard.enabled === true`, ROAS floor (`minHistoricalRoas`), daily/monthly spend caps, and realized reinvestment pool ceiling.
  - `freezeAllPromotionBriefs`: immediately freezes every `'proposed'` or `'approved'` brief; wired directly into `PUT /api/state/config` in [`server/routes/state.ts`](../../server/routes/state.ts) whenever Global Kill-Switch is engaged.
- **Treasury Express API ([`server/routes/treasury.ts`](../../server/routes/treasury.ts), mounted in [`server.ts`](../../server.ts)):**
  - Raw request body capture (`express.json` + `express.urlencoded` `verify` hook) for exact HMAC verification.
  - Endpoints: `GET /api/treasury/ledger`, `PUT /api/treasury/config`, `POST /api/treasury/entries`, `POST /api/treasury/import-csv`, fail-closed signed webhooks (`POST /api/treasury/webhooks/{stripe,gumroad,beehiiv}`), and `POST /api/treasury/promotions/{generate,:id/approve,:id/reject,freeze}`.
  - Updated [`server/middleware/safety.ts`](../../server/middleware/safety.ts) to exempt HMAC-signed webhook endpoints from static `STUDIO_API_TOKEN` while rate-limiting heavy treasury routes; documented webhook env vars in [`.env.example`](../../.env.example).
- **UI Integration ([`src/components/TreasuryLedgerTab.tsx`](../../src/components/TreasuryLedgerTab.tsx) + [`ReviewPublishQueuePanel.tsx`](../../src/components/ReviewPublishQueuePanel.tsx) + [`src/lib/api.ts`](../../src/lib/api.ts)):**
  - Added the **Treasury & Guarded Growth** tab showing realized net revenue, protected Owner Reserve, Reinvestment Pool, manual payout + CSV import form, and ROAS-gated promotion brief controls.
- **Tests:**
  - Added [`tests/treasuryAndPromotionGuard.test.ts`](../../tests/treasuryAndPromotionGuard.test.ts) (5 new tests covering Stripe/Gumroad/Beehiiv HMAC verification, CSV import, penny-exact profit splits, deduplication, spend cap enforcement, and Kill-Switch freeze; total 70/70 tests passing).

## 3. Future Roadmap Item — Express-to-Cloud-Run Hosting (Deferred per Owner Decision)
When ready to move beyond local + GitHub Actions (`$0/mo`):
1. Add Firebase Admin ID-token verification middleware (`verifyIdToken`) replacing optional `STUDIO_API_TOKEN` for multi-device browser access.
2. Back `.data/` JSON stores with Firestore / GCS bucket persistence (`server/storage/` adapter seam already isolated in Sprint 01).
3. Mount `GEMINI_API_KEY`, `UPLOAD_POST_API_KEY`, and `STRIPE/GUMROAD/BEEHIIV_WEBHOOK_SECRET` via Google Cloud Secret Manager and deploy with `gcloud run deploy --min-instances=0 --max-instances=2`.
