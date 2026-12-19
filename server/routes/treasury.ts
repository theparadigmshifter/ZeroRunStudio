import express, { type Request } from 'express';
import type { EngineId } from '../../src/types.ts';
import { loadStudioState, updateStudioConfig } from '../stateStore.ts';
import {
  approvePromotionBrief,
  freezeAllPromotionBriefs,
  generateRoasPromotionBriefs,
  rejectPromotionBrief,
} from '../treasury/promotionGuard.ts';
import {
  buildRealizedEarningsConfigPatch,
  loadTreasuryStore,
  recordTreasuryEvent,
  summarizeTreasuryLedger,
  updateTreasuryConfig,
  type PromotionBudgetGuard,
  type TreasurySplitConfig,
  type TreasuryStoreData,
} from '../treasury/treasuryLedger.ts';
import {
  normalizeBeehiivWebhookEvent,
  normalizeGumroadWebhookEvent,
  normalizeStripeWebhookEvent,
  parseTreasuryCsv,
  verifyBeehiivWebhookSignature,
  verifyGumroadWebhookSignature,
  verifyStripeWebhookSignature,
  type TreasuryEntryKind,
  type TreasurySource,
} from '../treasury/webhookVerify.ts';

type RawBodyRequest = Request & { rawBody?: string };

function getRawBody(req: Request): string {
  const raw = (req as RawBodyRequest).rawBody;
  if (typeof raw === 'string') return raw;
  return JSON.stringify(req.body ?? {});
}

function syncOverviewRealizedEarnings(store: TreasuryStoreData) {
  const summary = summarizeTreasuryLedger(store);
  const current = loadStudioState();
  const patch = buildRealizedEarningsConfigPatch(summary, current.config);
  const updatedState = updateStudioConfig(patch);
  return { summary, state: updatedState };
}

export function createTreasuryRouter(): express.Router {
  const router = express.Router();

  router.get('/api/treasury/ledger', (_req, res) => {
    try {
      const store = loadTreasuryStore();
      const summary = summarizeTreasuryLedger(store);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        summary,
        splitConfig: store.splitConfig,
        budgetGuard: store.budgetGuard,
        entries: store.entries,
        promotionBriefs: store.promotionBriefs,
        updatedAt: store.updatedAt,
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load treasury ledger.',
      });
    }
  });

  router.put('/api/treasury/config', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        splitConfig?: Partial<TreasurySplitConfig>;
        budgetGuard?: Partial<PromotionBudgetGuard>;
      };
      const store = await updateTreasuryConfig(body);
      res.json({
        ok: true,
        summary: summarizeTreasuryLedger(store),
        splitConfig: store.splitConfig,
        budgetGuard: store.budgetGuard,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update treasury config.',
      });
    }
  });

  router.post('/api/treasury/entries', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        externalEventId?: string;
        source?: TreasurySource;
        kind?: TreasuryEntryKind;
        description?: string;
        grossUsd?: number;
        feeUsd?: number;
        engineId?: EngineId;
        runId?: string;
        occurredAt?: string;
      };
      const grossUsd = Number(body.grossUsd);
      if (!Number.isFinite(grossUsd) || grossUsd <= 0) {
        res.status(400).json({ error: 'grossUsd must be a positive number.' });
        return;
      }

      const kind: TreasuryEntryKind =
        body.kind === 'refund' || body.kind === 'ad_spend' ? body.kind : 'payout';
      const externalEventId =
        typeof body.externalEventId === 'string' && body.externalEventId.trim()
          ? body.externalEventId.trim()
          : `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

      const { entry, deduplicated, store } = await recordTreasuryEvent({
        externalEventId,
        source: body.source ?? 'manual_api',
        kind,
        description: (body.description ?? 'Manual realized entry').trim().slice(0, 180),
        grossUsd,
        feeUsd: Number.isFinite(Number(body.feeUsd)) ? Math.max(0, Number(body.feeUsd)) : 0,
        currency: 'USD',
        engineId: body.engineId,
        runId: body.runId,
        verified: false,
        occurredAt:
          body.occurredAt && !Number.isNaN(Date.parse(body.occurredAt))
            ? new Date(body.occurredAt).toISOString()
            : new Date().toISOString(),
      });

      const { summary, state } = syncOverviewRealizedEarnings(store);
      res.json({ ok: true, entry, deduplicated, summary, state });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to record treasury entry.',
      });
    }
  });

  router.post('/api/treasury/import-csv', async (req, res) => {
    try {
      const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
      const events = parseTreasuryCsv(csvText);
      if (events.length === 0) {
        res.status(400).json({
          error: 'No valid rows found in CSV. Include at least a `grossUsd` header column and 1 data row.',
        });
        return;
      }

      let importedCount = 0;
      let deduplicatedCount = 0;
      let latestStore = loadTreasuryStore();
      for (const evt of events) {
        const resRecord = await recordTreasuryEvent(evt);
        latestStore = resRecord.store;
        if (resRecord.deduplicated) deduplicatedCount += 1;
        else importedCount += 1;
      }

      const { summary, state } = syncOverviewRealizedEarnings(latestStore);
      res.json({
        ok: true,
        importedCount,
        deduplicatedCount,
        summary,
        entries: latestStore.entries,
        state,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'CSV import failed.',
      });
    }
  });

  // === Verified Inbound Webhooks (Fail-Closed HMAC Verification) ===

  router.post('/api/treasury/webhooks/stripe', async (req, res) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET is not configured on this server.' });
      return;
    }
    const check = verifyStripeWebhookSignature({
      rawBody: getRawBody(req),
      signatureHeader: req.header('stripe-signature'),
      secret,
    });
    if (!check.valid) {
      res.status(401).json({ error: check.reason ?? 'Invalid Stripe signature.' });
      return;
    }

    const event = normalizeStripeWebhookEvent((req.body ?? {}) as Record<string, unknown>);
    if (!event) {
      res.json({ ok: true, ignored: true });
      return;
    }

    const { entry, deduplicated, store } = await recordTreasuryEvent(event);
    const { summary } = syncOverviewRealizedEarnings(store);
    res.json({ ok: true, entry, deduplicated, summary });
  });

  router.post('/api/treasury/webhooks/gumroad', async (req, res) => {
    const secret = process.env.GUMROAD_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({ error: 'GUMROAD_WEBHOOK_SECRET is not configured on this server.' });
      return;
    }
    const check = verifyGumroadWebhookSignature({
      rawBody: getRawBody(req),
      signatureHeader: req.header('x-gumroad-signature') ?? req.header('x-signature-256'),
      tokenHeader: req.header('x-gumroad-webhook-token'),
      secret,
    });
    if (!check.valid) {
      res.status(401).json({ error: check.reason ?? 'Invalid Gumroad signature.' });
      return;
    }

    const event = normalizeGumroadWebhookEvent((req.body ?? {}) as Record<string, unknown>);
    if (!event) {
      res.json({ ok: true, ignored: true });
      return;
    }

    const { entry, deduplicated, store } = await recordTreasuryEvent(event);
    const { summary } = syncOverviewRealizedEarnings(store);
    res.json({ ok: true, entry, deduplicated, summary });
  });

  router.post('/api/treasury/webhooks/beehiiv', async (req, res) => {
    const secret = process.env.BEEHIIV_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({ error: 'BEEHIIV_WEBHOOK_SECRET is not configured on this server.' });
      return;
    }
    const check = verifyBeehiivWebhookSignature({
      rawBody: getRawBody(req),
      signatureHeader: req.header('x-beehiiv-signature') ?? req.header('x-webhook-signature'),
      timestampHeader: req.header('x-beehiiv-timestamp'),
      secret,
    });
    if (!check.valid) {
      res.status(401).json({ error: check.reason ?? 'Invalid Beehiiv signature.' });
      return;
    }

    const event = normalizeBeehiivWebhookEvent((req.body ?? {}) as Record<string, unknown>);
    if (!event) {
      res.json({ ok: true, ignored: true });
      return;
    }

    const { entry, deduplicated, store } = await recordTreasuryEvent(event);
    const { summary } = syncOverviewRealizedEarnings(store);
    res.json({ ok: true, entry, deduplicated, summary });
  });

  // === ROAS-Gated Promotion Briefs (Read-Only First -> Explicit Human Approval) ===

  router.post('/api/treasury/promotions/generate', async (_req, res) => {
    try {
      const state = loadStudioState();
      const result = await generateRoasPromotionBriefs({
        runs: state.runs,
        killSwitchActive: state.config.killSwitchActive,
      });
      res.json({
        ok: true,
        created: result.created,
        skippedReasons: result.skippedReasons,
        promotionBriefs: result.store.promotionBriefs,
        summary: summarizeTreasuryLedger(result.store),
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate promotion briefs.',
      });
    }
  });

  router.post('/api/treasury/promotions/:id/approve', async (req, res) => {
    try {
      const state = loadStudioState();
      const approvedBy = typeof req.body?.approvedBy === 'string' ? req.body.approvedBy : undefined;
      const { brief, store } = await approvePromotionBrief({
        briefId: req.params.id,
        killSwitchActive: state.config.killSwitchActive,
        approvedBy,
      });
      res.json({
        ok: true,
        brief,
        promotionBriefs: store.promotionBriefs,
        summary: summarizeTreasuryLedger(store),
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to approve promotion brief.',
      });
    }
  });

  router.post('/api/treasury/promotions/:id/reject', async (req, res) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Rejected by operator';
      const { brief, store } = await rejectPromotionBrief(req.params.id, reason);
      res.json({
        ok: true,
        brief,
        promotionBriefs: store.promotionBriefs,
        summary: summarizeTreasuryLedger(store),
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to reject promotion brief.',
      });
    }
  });

  router.post('/api/treasury/promotions/freeze', async (req, res) => {
    try {
      const reason =
        typeof req.body?.reason === 'string' ? req.body.reason : 'Frozen manually by operator';
      const { frozenCount, store } = await freezeAllPromotionBriefs(reason);
      res.json({
        ok: true,
        frozenCount,
        promotionBriefs: store.promotionBriefs,
        summary: summarizeTreasuryLedger(store),
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to freeze promotion briefs.',
      });
    }
  });

  return router;
}
