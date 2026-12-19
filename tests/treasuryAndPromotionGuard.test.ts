import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PipelineRun } from '../src/types.ts';
import {
  normalizeBeehiivWebhookEvent,
  normalizeGumroadWebhookEvent,
  normalizeStripeWebhookEvent,
  parseTreasuryCsv,
  verifyBeehiivWebhookSignature,
  verifyGumroadWebhookSignature,
  verifyStripeWebhookSignature,
} from '../server/treasury/webhookVerify.ts';
import {
  computeProfitSplit,
  loadTreasuryStore,
  normalizeTreasurySplitConfig,
  recordTreasuryEvent,
  summarizeTreasuryLedger,
  updateTreasuryConfig,
} from '../server/treasury/treasuryLedger.ts';
import {
  approvePromotionBrief,
  freezeAllPromotionBriefs,
  generateRoasPromotionBriefs,
} from '../server/treasury/promotionGuard.ts';

function makeTempLedgerPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-treasury-'));
  return path.join(dir, 'treasury-ledger.json');
}

function makeWinningRun(id: string, views = 18000): PipelineRun {
  const nowIso = '2026-12-19T12:00:00.000Z';
  return {
    id,
    engineId: 'satire-commentary',
    topicTitle: 'Viral GPU Pricing Satire',
    sourceCommunity: 'r/nvidia',
    topicHash: `hash-${id}`,
    status: 'passed',
    finalScore: 9,
    totalLatencyMs: 1100,
    createdAt: nowIso,
    agentSteps: [],
    artifact: {
      kind: 'satire-commentary',
      angle: 'GPU pricing absurdity',
      absurdityDetail: 'Requires a second mortgage',
      drafts: [
        {
          id: `draft-${id}`,
          hook: 'My new GPU costs more than my first car.',
          script: 'My new GPU costs more than my first car and still runs shaders for 20 minutes.',
          wordCount: 16,
          criticScore: 9,
          criticFeedback: 'Sharp hook.',
          passNumber: 1,
        },
      ],
      winningDraftIndex: 0,
      finalScore: 9,
      youtubeTitle: 'Viral GPU Pricing Satire',
      tags: ['gaming'],
      pinnedComment: 'Drop your GPU specs below.',
      ttsVoice: 'en-US-ChristopherNeural',
      ttsRate: '+8%',
      captionSegments: [],
    },
    onlinePosts: [
      {
        id: `post-${id}`,
        channel: 'youtubeShorts',
        status: 'live',
        publishedAt: nowIso,
        views,
        likes: Math.round(views * 0.08),
        comments: Math.round(views * 0.006),
        shares: Math.round(views * 0.008),
        clicks: Math.round(views * 0.015),
        estimatedRevenueUsd: 0,
        lastSyncedAt: nowIso,
      },
    ],
  };
}

describe('Treasury webhook signature verification & normalization', () => {
  it('verifies valid Stripe HMAC-SHA256 signatures and rejects tampered or replayed payloads', () => {
    const secret = 'whsec_test_secret_123';
    const rawBody = JSON.stringify({
      id: 'evt_stripe_1',
      type: 'checkout.session.completed',
      created: 1766180000,
      data: {
        object: {
          amount_total: 4900,
          currency: 'usd',
          description: 'ZeroRun Comic Pack',
          metadata: { engineId: 'vintage-comic' },
        },
      },
    });
    const ts = 1766180010;
    const v1 = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${rawBody}`, 'utf8')
      .digest('hex');

    const ok = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},v1=${v1}`,
      secret,
      nowSec: ts + 15,
    });
    assert.equal(ok.valid, true);

    const tampered = verifyStripeWebhookSignature({
      rawBody: rawBody.replace('4900', '9900'),
      signatureHeader: `t=${ts},v1=${v1}`,
      secret,
      nowSec: ts + 15,
    });
    assert.equal(tampered.valid, false);

    const replayed = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},v1=${v1}`,
      secret,
      nowSec: ts + 999,
      toleranceSec: 300,
    });
    assert.equal(replayed.valid, false);

    const normalized = normalizeStripeWebhookEvent(JSON.parse(rawBody));
    assert.equal(normalized?.grossUsd, 49);
    assert.equal(normalized?.engineId, 'vintage-comic');
    assert.equal(normalized?.verified, true);
  });

  it('verifies Gumroad and Beehiiv HMAC signatures and normalizes payout payloads', () => {
    const gumSecret = 'gum_secret_xyz';
    const gumBody = JSON.stringify({
      sale_id: 'sale_77',
      price: 1900,
      gumroad_fee: 190,
      product_name: 'Noir Print Poster',
    });
    const gumSig = crypto.createHmac('sha256', gumSecret).update(gumBody).digest('hex');
    assert.equal(
      verifyGumroadWebhookSignature({
        rawBody: gumBody,
        signatureHeader: `sha256=${gumSig}`,
        secret: gumSecret,
      }).valid,
      true
    );
    assert.equal(
      verifyGumroadWebhookSignature({
        rawBody: gumBody,
        signatureHeader: 'sha256=deadbeef',
        secret: gumSecret,
      }).valid,
      false
    );
    const gumNorm = normalizeGumroadWebhookEvent(JSON.parse(gumBody));
    assert.equal(gumNorm?.grossUsd, 19);
    assert.equal(gumNorm?.feeUsd, 1.9);

    const bhSecret = 'beehiiv_secret_99';
    const bhBody = JSON.stringify({
      event_id: 'bh_evt_1',
      data: { amount_usd: 125.5, campaign_name: 'Q4 Sponsor Boost' },
    });
    const bhSig = crypto.createHmac('sha256', bhSecret).update(`1766180000.${bhBody}`).digest('hex');
    assert.equal(
      verifyBeehiivWebhookSignature({
        rawBody: bhBody,
        signatureHeader: bhSig,
        timestampHeader: '1766180000',
        secret: bhSecret,
      }).valid,
      true
    );
    const bhNorm = normalizeBeehiivWebhookEvent(JSON.parse(bhBody));
    assert.equal(bhNorm?.grossUsd, 125.5);
    assert.equal(bhNorm?.source, 'beehiiv');
  });

  it('parses manual CSV payout imports cleanly with quoted descriptions and fees', () => {
    const csv = [
      'date,source,description,grossUsd,feeUsd,engineId,externalId',
      '2026-12-18,youtube_adsense,"Shorts AdSense, Dec",120.00,0,satire-commentary,yt-dec-1',
      '2026-12-19,affiliate,Amazon Gear Commissions,80.00,2.50,seo-directory,amz-dec-2',
    ].join('\n');
    const parsed = parseTreasuryCsv(csv);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].grossUsd, 120);
    assert.equal(parsed[0].description, 'Shorts AdSense, Dec');
    assert.equal(parsed[1].feeUsd, 2.5);
    assert.equal(parsed[1].engineId, 'seo-directory');
  });
});

describe('Treasury ledger profit-split math & idempotency', () => {
  it('splits realized revenue penny-exact to 70/30 default and deduplicates repeat webhook events', async () => {
    const storePath = makeTempLedgerPath();
    const norm = normalizeTreasurySplitConfig({ ownerReservePct: 70, reinvestmentPoolPct: 30, taxReservePct: 0 });
    assert.equal(norm.ownerReservePct + norm.reinvestmentPoolPct + norm.taxReservePct, 100);

    const pennyCheck = computeProfitSplit(33.33, { ownerReservePct: 60, reinvestmentPoolPct: 25, taxReservePct: 15 });
    assert.equal(
      Number((pennyCheck.ownerReserveUsd + pennyCheck.reinvestmentPoolUsd + pennyCheck.taxReserveUsd).toFixed(2)),
      33.33
    );

    const first = await recordTreasuryEvent(
      {
        externalEventId: 'evt_dup_1',
        source: 'stripe',
        kind: 'payout',
        description: 'Print Bundle',
        grossUsd: 100,
        feeUsd: 3.2,
        currency: 'USD',
        engineId: 'satire-commentary',
        verified: true,
        occurredAt: '2026-12-19T12:00:00.000Z',
      },
      storePath
    );
    assert.equal(first.deduplicated, false);
    assert.equal(first.entry.netUsd, 96.8);
    assert.equal(first.entry.ownerReserveUsd, 67.76);
    assert.equal(first.entry.reinvestmentPoolUsd, 29.04);

    // Duplicate retry MUST NOT double-count
    const second = await recordTreasuryEvent(
      {
        externalEventId: 'evt_dup_1',
        source: 'stripe',
        kind: 'payout',
        description: 'Print Bundle',
        grossUsd: 100,
        feeUsd: 3.2,
        currency: 'USD',
        engineId: 'satire-commentary',
        verified: true,
        occurredAt: '2026-12-19T12:00:00.000Z',
      },
      storePath
    );
    assert.equal(second.deduplicated, true);

    const summary = summarizeTreasuryLedger(loadTreasuryStore(storePath), new Date('2026-12-19T15:00:00.000Z'));
    assert.equal(summary.entryCount, 1);
    assert.equal(summary.totalNetUsd, 96.8);
    assert.equal(summary.ownerReserveUsd, 67.76);
    assert.equal(summary.availableReinvestmentUsd, 29.04);
  });
});

describe('ROAS-gated promotion briefs & Global Kill-Switch freeze', () => {
  it('generates read-only briefs, enforces guard + hard caps on approval, and freezes immediately on Kill-Switch', async () => {
    const storePath = makeTempLedgerPath();
    const now = new Date('2026-12-19T15:00:00.000Z');

    // Seed $100 realized net ($30 reinvestment pool)
    await recordTreasuryEvent(
      {
        externalEventId: 'evt-seed-100',
        source: 'stripe',
        kind: 'payout',
        description: 'Initial sales',
        grossUsd: 100,
        feeUsd: 0,
        currency: 'USD',
        engineId: 'satire-commentary',
        verified: true,
        occurredAt: now.toISOString(),
      },
      storePath,
      now
    );

    const gen = await generateRoasPromotionBriefs({
      runs: [makeWinningRun('run-win-1', 20000)],
      killSwitchActive: false,
      storePath,
      now,
    });
    assert.equal(gen.created.length, 1);
    assert.equal(gen.created[0].status, 'proposed');
    assert.equal(gen.created[0].requiresHumanApproval, true);
    const briefId = gen.created[0].id;

    // 1) Approval MUST fail while guard.enabled is false (read-only mode)
    await assert.rejects(
      () => approvePromotionBrief({ briefId, killSwitchActive: false, storePath, now }),
      /read-only mode/i
    );

    // 2) Enable guard with tight daily cap $3 -> brief ($5) MUST be blocked by daily cap
    await updateTreasuryConfig(
      { budgetGuard: { enabled: true, dailySpendCapUsd: 3, monthlySpendCapUsd: 20 } },
      storePath
    );
    await assert.rejects(
      () => approvePromotionBrief({ briefId, killSwitchActive: false, storePath, now }),
      /Daily spend cap/i
    );

    // 3) Raise daily cap to $10 -> explicit human approval succeeds
    await updateTreasuryConfig(
      { budgetGuard: { enabled: true, dailySpendCapUsd: 10, monthlySpendCapUsd: 50 } },
      storePath
    );
    const approved = await approvePromotionBrief({
      briefId,
      killSwitchActive: false,
      approvedBy: 'owner',
      storePath,
      now,
    });
    assert.equal(approved.brief.status, 'approved');

    // 4) Global Kill-Switch immediately freezes all proposed/approved briefs
    const frozen = await freezeAllPromotionBriefs('Global Kill-Switch engaged', storePath);
    assert.equal(frozen.frozenCount, 1);
    assert.equal(frozen.store.promotionBriefs[0].status, 'frozen_by_kill_switch');
  });
});
