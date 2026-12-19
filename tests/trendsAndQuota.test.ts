import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeTopicHash } from '../server/trendsProxy.ts';
import {
  computeStudioQuotaSummary,
  formatCompactTokensPrecise,
  formatHoursDuration,
  parseDurationHoursRange,
} from '../src/lib/studioQuotaMath.ts';
import type { AiUsageEntry, ModelQuotaLock, StudioConfig } from '../src/types.ts';

const BASE_CONFIG: StudioConfig = {
  killSwitchActive: false,
  dailyPostCap: 3,
  cronJitterMinutes: 18,
  cronIntervalHours: 6,
  subreddits: ['gaming'],
  affiliates: {
    amazonTag: 'test-20',
    humblePartnerUrl: '',
    beehiivNewsletterUrl: '',
    printfulStoreUrl: '',
    startupWaitlistUrl: '',
  },
  voiceName: 'en-US-ChristopherNeural',
  voiceRate: '+8%',
  revenueGoals: {
    monthlyGoalUsd: 1500,
    earningsByEngine: {
      satireCommentary: 0,
      vintageComic: 0,
      trendJacking: 0,
      seoDirectory: 0,
    },
    customEngineEarnings: {},
    projectionScenario: 'base',
    avgViewsPerPost: 4500,
    blendedRpmUsd: 2.4,
  },
  socialAutoPost: {
    masterEnabled: false,
    youtubeShorts: false,
    xTwitter: false,
    threads: false,
    tiktok: false,
    beehiivNewsletter: false,
  },
  aiBudget: {
    dailyCallLimit: 100,
    dailyTokenLimit: 200_000,
    monthlyHardUsdCeiling: 0,
    paidFallbackOnFreeFail: false,
  },
  roadmapItems: [
    {
      id: 'rm-1',
      phase: 'Phase 1 · Core $0 Engines',
      title: 'Test sprint',
      detail: 'Test detail',
      railOrStack: 'Node',
      status: 'in_progress',
      progressPercent: 50,
      estimatedDuration: '2–4 hrs',
      estimatedTokens: 20_000,
    },
  ],
};

describe('trendsProxy computeTopicHash', () => {
  it('returns a 12-char hex hash invariant to stop words, punctuation, and token order', () => {
    const a = computeTopicHash('The NVIDIA RTX 5090 costs more!');
    const b = computeTopicHash('More costs NVIDIA RTX 5090');
    assert.match(a, /^[0-9a-f]{12}$/);
    assert.equal(a, b);
  });

  it('produces distinct hashes for genuinely different topics', () => {
    assert.notEqual(
      computeTopicHash('GTA 6 delayed until next autumn'),
      computeTopicHash('Open source audio engine hits v2 release')
    );
  });
});

describe('studioQuotaMath', () => {
  it('formats token counts and duration ranges cleanly', () => {
    assert.equal(formatCompactTokensPrecise(0), '0');
    assert.equal(formatCompactTokensPrecise(15_400), '15.4k');
    assert.equal(formatCompactTokensPrecise(1_250_000), '1.25M');
    assert.deepEqual(parseDurationHoursRange('2–4 hrs'), [2, 4]);
    assert.deepEqual(parseDurationHoursRange('30 mins'), [0.5, 0.5]);
    assert.equal(formatHoursDuration(2.5), '~2.5 hrs');
  });

  it('computes today usage, quota locks, and blocked status accurately', () => {
    const nowIso = new Date().toISOString();
    const usage: AiUsageEntry[] = [
      {
        id: 'u1',
        timestamp: nowIso,
        operation: 'engine-pipeline',
        model: 'gemini-4-hydrogen',
        qualityTier: 'standard',
        inputTokens: 10_000,
        outputTokens: 5_000,
        totalTokens: 15_000,
        latencyMs: 900,
        actualCostUsd: 0,
        estimatedPaidEquivalentUsd: 0.01,
        status: 'ok',
      },
    ];
    const locks: Record<string, ModelQuotaLock> = {
      'gemini-3.1-flash-lite': {
        model: 'gemini-3.1-flash-lite',
        reason: 'daily_quota',
        resetsAt: new Date(Date.now() + 3_600_000).toISOString(),
        message: 'Daily quota exhausted',
        recordedAt: nowIso,
      },
    };

    const blockedSummary = computeStudioQuotaSummary(BASE_CONFIG, usage, locks);
    assert.equal(blockedSummary.tokensUsedToday, 15_000);
    assert.equal(blockedSummary.callsUsedToday, 1);
    assert.equal(blockedSummary.isUpstreamFreeMaxed, true);
    assert.equal(blockedSummary.isWorkBlocked, true);

    const paidFallbackSummary = computeStudioQuotaSummary(
      {
        ...BASE_CONFIG,
        aiBudget: { ...BASE_CONFIG.aiBudget!, paidFallbackOnFreeFail: true },
      },
      usage,
      locks
    );
    assert.equal(paidFallbackSummary.isUpstreamFreeMaxed, false);
    assert.equal(paidFallbackSummary.isWorkBlocked, false);
  });
});
