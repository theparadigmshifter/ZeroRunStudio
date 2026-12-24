import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePreDeliveryReport,
  extractEditableFields,
  getEffectiveReviewStatus,
} from '../src/lib/deliveryValidation.ts';
import type {
  HistoryEntry,
  PipelineRun,
  SocialGateStatus,
  StudioConfig,
} from '../src/types.ts';

function makeConfig(overrides: Partial<StudioConfig> = {}): StudioConfig {
  return {
    killSwitchActive: false,
    dailyPostCap: 3,
    cronJitterMinutes: 18,
    cronIntervalHours: 6,
    subreddits: ['gaming'],
    affiliates: {
      amazonTag: 'custom-tag-20',
      humblePartnerUrl: 'https://www.humblebundle.com/?partner=custom',
      beehiivNewsletterUrl: 'https://dispatch.custom.com/subscribe',
      printfulStoreUrl: 'https://prints.custom.com',
      startupWaitlistUrl: 'https://app.custom.com/waitlist',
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
      masterEnabled: true,
      youtubeShorts: true,
      xTwitter: true,
      threads: false,
      tiktok: false,
      beehiivNewsletter: false,
    },
    roadmapItems: [],
    ...overrides,
  };
}

function makeSatireRun(overrides: Partial<PipelineRun> = {}): PipelineRun {
  return {
    id: 'run-test-1',
    engineId: 'satire-commentary',
    topicTitle: 'GPU vendor launches $2,499 card with fake frames',
    topicHash: 'abc123def456',
    sourceCommunity: 'r/gaming',
    createdAt: '2026-12-19T10:00:00.000Z',
    status: 'passed',
    reviewStatus: 'approved',
    revision: 1,
    editedByHuman: false,
    finalScore: 9,
    totalLatencyMs: 1200,
    agentSteps: [],
    artifact: {
      kind: 'satire-commentary',
      angle: 'Fake frames cost more than rent.',
      absurdityDetail: 'Three out of four pixels are hallucinated.',
      drafts: [
        {
          id: 'draft-1',
          hook: 'They just invented a graphics card that guesses most of the game.',
          script:
            'They just invented a graphics card that guesses most of the game. For two thousand five hundred dollars, your PC now improvises three out of four frames like a student who skimmed the SparkNotes.',
          wordCount: 34,
          criticScore: 9,
          criticFeedback: 'Crisp punchline.',
          passNumber: 1,
        },
      ],
      winningDraftIndex: 0,
      finalScore: 9,
      captionSegments: [],
      youtubeTitle: 'The $2,500 GPU That Guesses Your Game',
      pinnedComment: 'Link below.',
      ttsVoice: 'en-US-ChristopherNeural',
      ttsRate: '+8%',
      tags: ['gaming', 'gpu'],
    },
    ...overrides,
  };
}

const CONNECTED_GATE: SocialGateStatus = {
  id: 'xTwitter',
  label: 'X (Twitter) API v2',
  category: 'direct_api',
  engines: 'Engine 03',
  authType: 'OAuth 2.0',
  docsHint: '',
  fields: [],
  connected: true,
  accountLabel: '@zerorun',
};

describe('deliveryValidation', () => {
  it('defaults review status to draft when aborted and needs_review otherwise', () => {
    const aborted = makeSatireRun({ reviewStatus: undefined, status: 'aborted' });
    const passed = makeSatireRun({ reviewStatus: undefined, status: 'passed' });
    assert.equal(getEffectiveReviewStatus(aborted), 'draft');
    assert.equal(getEffectiveReviewStatus(passed), 'needs_review');
  });

  it('extracts editable fields and word count accurately', () => {
    const fields = extractEditableFields(makeSatireRun());
    assert.equal(fields.title, 'The $2,500 GPU That Guesses Your Game');
    assert.ok(fields.hook.includes('graphics card'));
    assert.ok(fields.wordCount >= 30);
  });

  it('allows publishing when approved, kill-switch disengaged, gate connected, and score >= 8', () => {
    const report = evaluatePreDeliveryReport({
      run: makeSatireRun(),
      config: makeConfig(),
      socialGates: [CONNECTED_GATE],
    });
    assert.equal(report.canPublish, true);
    assert.equal(report.blockCount, 0);
  });

  it('blocks publishing when Global Kill-Switch is engaged', () => {
    const report = evaluatePreDeliveryReport({
      run: makeSatireRun(),
      config: makeConfig({ killSwitchActive: true }),
      socialGates: [CONNECTED_GATE],
    });
    assert.equal(report.canPublish, false);
    assert.ok(report.findings.some((f) => f.id === 'kill-switch' && f.severity === 'block'));
  });

  it('blocks publishing when run is still needs_review or draft', () => {
    const report = evaluatePreDeliveryReport({
      run: makeSatireRun({ reviewStatus: 'needs_review' }),
      config: makeConfig(),
      socialGates: [CONNECTED_GATE],
    });
    assert.equal(report.canPublish, false);
    assert.ok(report.findings.some((f) => f.id === 'human-approval' && f.severity === 'block'));
  });

  it('blocks publishing when no social/CMS gate is connected and requireConnectedGate is true', () => {
    const report = evaluatePreDeliveryReport({
      run: makeSatireRun(),
      config: makeConfig(),
      socialGates: [{ ...CONNECTED_GATE, connected: false }],
      requireConnectedGate: true,
    });
    assert.equal(report.canPublish, false);
    assert.ok(report.findings.some((f) => f.id === 'connected-gate' && f.severity === 'block'));
  });

  it('blocks unapproved runs below Critic 8/10, but turns into advisory review when human-approved', () => {
    const unapproved = evaluatePreDeliveryReport({
      run: makeSatireRun({ reviewStatus: 'needs_review', finalScore: 6 }),
      config: makeConfig(),
      socialGates: [CONNECTED_GATE],
    });
    assert.ok(unapproved.findings.some((f) => f.id === 'critic-score' && f.severity === 'block'));

    const humanApproved = evaluatePreDeliveryReport({
      run: makeSatireRun({ reviewStatus: 'approved', finalScore: 6 }),
      config: makeConfig(),
      socialGates: [CONNECTED_GATE],
    });
    assert.equal(humanApproved.canPublish, true);
    assert.ok(humanApproved.findings.some((f) => f.id === 'critic-score' && f.severity === 'review'));
  });

  it('hard-blocks placeholder affiliate config on active outbound gates and warns on local draft staging', () => {
    const recentHistory: HistoryEntry[] = [
      {
        topicHash: 'abc123def456',
        title: 'Earlier GPU satire',
        engineId: 'satire-commentary',
        status: 'passed',
        loggedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      },
    ];
    const placeholderConfig = makeConfig({
      affiliates: {
        amazonTag: 'zerorun-20',
        humblePartnerUrl: '',
        beehiivNewsletterUrl: '',
        printfulStoreUrl: '',
        startupWaitlistUrl: 'https://yourstartup.example.com/waitlist',
      },
    });

    const outboundReport = evaluatePreDeliveryReport({
      run: makeSatireRun(),
      config: placeholderConfig,
      socialGates: [CONNECTED_GATE],
      history: recentHistory,
      requireConnectedGate: true,
    });
    assert.equal(outboundReport.canPublish, false);
    assert.ok(
      outboundReport.findings.some((f) => f.id === 'affiliate-placeholder' && f.severity === 'block')
    );
    assert.ok(
      outboundReport.findings.some((f) => f.id === 'duplicate-window' && f.severity === 'review')
    );

    const draftReport = evaluatePreDeliveryReport({
      run: makeSatireRun(),
      config: placeholderConfig,
      socialGates: [],
      history: recentHistory,
      requireConnectedGate: false,
    });
    assert.ok(
      draftReport.findings.some((f) => f.id === 'affiliate-placeholder' && f.severity === 'review')
    );
  });
});
