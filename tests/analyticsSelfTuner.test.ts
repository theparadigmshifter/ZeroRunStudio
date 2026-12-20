import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AgentRejectionLesson,
  PipelineRun,
  WinnerEntry,
} from '../src/types.ts';
import type { PublishJob } from '../server/queue/publishQueue.ts';
import {
  extractYouTubeVideoId,
  fetchUploadPostAnalytics,
  fetchYouTubeVideoStats,
  resolveYouTubeAccessToken,
  syncLiveMetricsForRuns,
} from '../server/analytics/metricsIngestor.ts';
import {
  computeCriticCalibration,
  computePerformanceScore,
  evaluateAndTuneWinners,
} from '../server/analytics/selfTuner.ts';

function makeSatireRun(params: {
  id: string;
  topicTitle: string;
  hook: string;
  criticScore: number;
  views: number;
  likes: number;
  comments: number;
  shares?: number;
  clicks?: number;
  postUrl?: string;
}): PipelineRun {
  const nowIso = '2026-12-19T12:00:00.000Z';
  return {
    id: params.id,
    engineId: 'satire-commentary',
    topicTitle: params.topicTitle,
    sourceCommunity: 'r/technology',
    topicHash: `hash-${params.id}`,
    status: 'passed',
    createdAt: nowIso,
    totalLatencyMs: 1200,
    finalScore: params.criticScore,
    agentSteps: [],
    artifact: {
      kind: 'satire-commentary',
      angle: params.topicTitle,
      absurdityDetail: params.hook,
      drafts: [
        {
          id: `draft-${params.id}`,
          hook: params.hook,
          script: `${params.hook} Sharp satirical breakdown of hype versus reality.`,
          wordCount: 16,
          criticScore: params.criticScore,
          criticFeedback: 'Solid rhythm.',
          passNumber: 1,
        },
      ],
      winningDraftIndex: 0,
      finalScore: params.criticScore,
      youtubeTitle: params.topicTitle,
      tags: ['satire'],
      pinnedComment: 'Drop your take below.',
      ttsVoice: 'en-US-ChristopherNeural',
      ttsRate: '+8%',
      captionSegments: [],
    },
    onlinePosts: [
      {
        id: `post-${params.id}`,
        channel: 'youtubeShorts',
        status: 'live',
        publishedAt: nowIso,
        ...(params.postUrl ? { postUrl: params.postUrl } : {}),
        views: params.views,
        likes: params.likes,
        comments: params.comments,
        shares: params.shares ?? 0,
        clicks: params.clicks ?? 0,
        estimatedRevenueUsd: 0,
        lastSyncedAt: nowIso,
      },
    ],
  };
}

describe('metricsIngestor', () => {
  it('extracts YouTube 11-char video IDs across Shorts, watch, and youtu.be URLs', () => {
    assert.equal(
      extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share'),
      'dQw4w9WgXcQ'
    );
    assert.equal(
      extractYouTubeVideoId('https://www.youtube.com/watch?v=AbC123_-XyZ&t=12s'),
      'AbC123_-XyZ'
    );
    assert.equal(extractYouTubeVideoId('https://youtu.be/9bZkp7q19f0'), '9bZkp7q19f0');
    assert.equal(extractYouTubeVideoId('https://x.com/zerorun/status/12345'), null);
    assert.equal(extractYouTubeVideoId(undefined), null);
  });

  it('fetches Upload-Post analytics with Apikey auth and aggregates per-platform maps', async () => {
    let seenUrl = '';
    let seenAuth = '';
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      seenUrl = String(input);
      seenAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
      return new Response(
        JSON.stringify({
          platforms: {
            youtube: { views: 4200, likes: 310, comments: 28, shares: 19, avg_view_pct: 74 },
            x: { impressions: 1800, likes: 90, comments: 12, reposts: 31, link_clicks: 44, retention_pct: 62 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const metrics = await fetchUploadPostAnalytics({
      apiKey: 'up_test_key',
      requestId: 'req_abc123',
      fetchImpl: mockFetch,
      now: new Date('2026-12-19T15:00:00.000Z'),
    });

    assert.match(seenUrl, /\/uploadposts\/post-analytics\/req_abc123$/);
    assert.equal(seenAuth, 'Apikey up_test_key');
    assert.equal(metrics.views, 6000);
    assert.equal(metrics.likes, 400);
    assert.equal(metrics.comments, 40);
    assert.equal(metrics.shares, 50);
    assert.equal(metrics.clicks, 44);
    assert.equal(metrics.avgViewPct, 68);
  });

  it('resolves YouTube OAuth token via refresh_token JSON and fetches batch video stats', async () => {
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.fresh_token' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'dQw4w9WgXcQ',
              statistics: { viewCount: '12500', likeCount: '940', commentCount: '82' },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const token = await resolveYouTubeAccessToken({
      tokenJson: JSON.stringify({
        refresh_token: '1//ref',
        client_id: 'cid',
        client_secret: 'csec',
      }),
      fetchImpl: mockFetch,
    });
    assert.equal(token, 'ya29.fresh_token');

    const stats = await fetchYouTubeVideoStats({
      accessToken: token!,
      videoIds: ['dQw4w9WgXcQ'],
      fetchImpl: mockFetch,
    });
    assert.equal(stats['dQw4w9WgXcQ'].views, 12500);
    assert.equal(stats['dQw4w9WgXcQ'].likes, 940);
    assert.equal(stats['dQw4w9WgXcQ'].comments, 82);
  });

  it('syncs Upload-Post and YouTube live metrics non-destructively into runs', async () => {
    const run = makeSatireRun({
      id: 'run-sync-1',
      topicTitle: 'GPU Pricing Satire',
      hook: 'My GPU costs more than my rent.',
      criticScore: 9,
      views: 100,
      likes: 10,
      comments: 1,
      postUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    });
    const job: PublishJob = {
      id: 'pub-1',
      idempotencyKey: 'idem-1',
      runId: 'run-sync-1',
      gateId: 'uploadPost',
      platforms: ['youtube', 'x'],
      status: 'published',
      attempts: 1,
      maxAttempts: 3,
      requestId: 'req_live_1',
      externalUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:01:00.000Z',
      completedAt: '2026-12-19T12:01:00.000Z',
    };

    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/uploadposts/post-analytics/req_live_1')) {
        return new Response(
          JSON.stringify({ views: 3400, likes: 290, comments: 30, shares: 22, avg_view_pct: 79.5 }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'dQw4w9WgXcQ',
              statistics: { viewCount: '5100', likeCount: '410', commentCount: '45' },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const synced = await syncLiveMetricsForRuns({
      runs: [run],
      queueJobs: [job],
      uploadPostApiKey: 'up_key',
      youtubeAccessToken: 'ya29.tok',
      fetchImpl: mockFetch,
    });

    assert.equal(synced.errors.length, 0);
    assert.equal(synced.syncedPostCount, 2);
    assert.equal(synced.avgViewPctByRunId['run-sync-1'], 79.5);
    const updatedPost = synced.updatedRuns[0].onlinePosts?.[0];
    assert.equal(updatedPost?.views, 5100);
    assert.equal(updatedPost?.likes, 410);
    assert.equal(updatedPost?.shares, 22);
  });
});

describe('selfTuner & Critic calibration', () => {
  it('computes higher composite performance scores for high-retention, high-engagement posts', () => {
    const strong = computePerformanceScore({
      views: 15000,
      likes: 1200,
      comments: 95,
      shares: 110,
      clicks: 240,
      avgViewPct: 82,
    });
    const weak = computePerformanceScore({
      views: 120,
      likes: 1,
      comments: 0,
      shares: 0,
      clicks: 0,
      avgViewPct: 22,
    });
    assert.ok(strong.performanceScore > 75);
    assert.ok(weak.performanceScore < 30);
    assert.ok(strong.engagementRatePct > weak.engagementRatePct);
  });

  it('detects positive vs. miscalibrated Critic correlation', () => {
    const aligned = computeCriticCalibration([
      {
        runId: 'r1',
        engineId: 'satire-commentary',
        topicTitle: 'A',
        hook: 'A',
        scriptSnippet: 'A',
        criticScore: 6,
        views: 120,
        likes: 2,
        comments: 0,
        shares: 0,
        clicks: 0,
        engagementRatePct: 1.67,
        performanceScore: 22,
      },
      {
        runId: 'r2',
        engineId: 'satire-commentary',
        topicTitle: 'B',
        hook: 'B',
        scriptSnippet: 'B',
        criticScore: 8,
        views: 1400,
        likes: 90,
        comments: 8,
        shares: 5,
        clicks: 12,
        engagementRatePct: 8.64,
        performanceScore: 58,
      },
      {
        runId: 'r3',
        engineId: 'satire-commentary',
        topicTitle: 'C',
        hook: 'C',
        scriptSnippet: 'C',
        criticScore: 10,
        views: 25000,
        likes: 2200,
        comments: 150,
        shares: 180,
        clicks: 400,
        engagementRatePct: 12.16,
        performanceScore: 92,
      },
    ]);

    assert.ok((aligned.pearsonR ?? 0) > 0.9);
    assert.match(aligned.verdict, /track real performance well/i);
    assert.equal(aligned.hitRatePct, 100);
    assert.equal(aligned.buckets.length, 3);
  });

  it('auto-promotes top performers to winners.json, logs underperformers to lessons, and deduplicates repeat runs', () => {
    const seedWinner: WinnerEntry = {
      id: 'win-seed-1',
      engineId: 'satire-commentary',
      hook: 'Existing manual seed winner hook.',
      scriptSnippet: 'Manual seed snippet.',
      criticScore: 9,
      notes: 'Manual seed',
      addedAt: '2026-12-01T00:00:00.000Z',
    };
    const existingLessons: AgentRejectionLesson[] = [];

    const runs: PipelineRun[] = [
      makeSatireRun({
        id: 'run-top',
        topicTitle: 'AI Subscription Fatigue',
        hook: 'They launched an AI subscription to cancel your other AI subscriptions.',
        criticScore: 9,
        views: 22000,
        likes: 1950,
        comments: 140,
        shares: 190,
        clicks: 310,
      }),
      makeSatireRun({
        id: 'run-mid',
        topicTitle: 'Browser Tab Overload',
        hook: 'Chrome just asked for 32 GB of RAM to render one plain-text invoice.',
        criticScore: 8,
        views: 1800,
        likes: 95,
        comments: 8,
        shares: 6,
      }),
      makeSatireRun({
        id: 'run-low',
        topicTitle: 'Generic Tech News Recap',
        hook: 'Here is a calm summary of quarterly enterprise cloud earnings.',
        criticScore: 9,
        views: 90,
        likes: 1,
        comments: 0,
        shares: 0,
      }),
      makeSatireRun({
        id: 'run-tiny-traffic',
        topicTitle: 'Too Early To Judge',
        hook: 'Just posted five minutes ago.',
        criticScore: 9,
        views: 12,
        likes: 1,
        comments: 0,
      }),
    ];

    const first = evaluateAndTuneWinners({
      runs,
      existingWinners: [seedWinner],
      existingLessons,
      avgViewPctByRunId: {
        'run-top': 84,
        'run-mid': 56,
        'run-low': 28,
      },
      minViewsThreshold: 50,
      now: new Date('2026-12-19T16:00:00.000Z'),
    });

    assert.equal(first.evaluatedRunCount, 3);
    assert.equal(first.skippedLowTrafficCount, 1);
    assert.equal(first.promotedWinners.length, 1);
    assert.equal(first.promotedWinners[0].id, 'win-auto-run-top');
    assert.match(first.promotedWinners[0].notes, /22,000 views/);
    assert.match(first.promotedWinners[0].notes, /84% avg view/);

    // Preserves manual seed winner
    assert.ok(first.nextWinners.some((w) => w.id === 'win-seed-1'));

    // Logs bottom performer with early-drop-off & critic-overrated tags
    assert.equal(first.addedLessons.length, 1);
    assert.equal(first.addedLessons[0].id, 'lesson-auto-run-low');
    assert.ok(first.addedLessons[0].reasonTags.includes('early-drop-off'));
    assert.ok(first.addedLessons[0].reasonTags.includes('critic-overrated'));

    // Idempotency: re-running with nextWinners & nextLessons produces zero duplicates
    const second = evaluateAndTuneWinners({
      runs,
      existingWinners: first.nextWinners,
      existingLessons: first.nextLessons,
      avgViewPctByRunId: { 'run-top': 84, 'run-mid': 56, 'run-low': 28 },
      minViewsThreshold: 50,
    });
    assert.equal(second.promotedWinners.length, 0);
    assert.equal(second.addedLessons.length, 0);
    assert.equal(second.nextWinners.length, first.nextWinners.length);
    assert.equal(second.nextLessons.length, first.nextLessons.length);
  });
});

describe('Sprint 08 evidence-only few-shot memory & manual metrics intake', () => {
  it('selectVerifiedFewShotWinners excludes unverified seed rows and verified:false entries', async () => {
    const { selectVerifiedFewShotWinners } = await import('../server/analytics/selfTuner.ts');
    const winners: WinnerEntry[] = [
      {
        id: 'seed-unverified',
        engineId: 'satire-commentary',
        hook: 'Seed hook with no metrics',
        scriptSnippet: 'Snippet',
        criticScore: 9,
        notes: 'Seed',
        addedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'explicit-false',
        engineId: 'satire-commentary',
        hook: 'Archived hook',
        scriptSnippet: 'Snippet',
        criticScore: 9,
        notes: 'Archived',
        addedAt: '2026-12-02T00:00:00Z',
        verified: false,
        verifiedMetrics: {
          views: 5000,
          viewedVsSwipedPct: 72,
          avgViewPct: 81,
          subsGained: 40,
          source: 'youtube_studio_manual',
        },
      },
      {
        id: 'verified-real',
        engineId: 'satire-commentary',
        hook: 'Nvidia priced the 5090 like a used Honda Civic.',
        scriptSnippet: 'Real verified Short script.',
        criticScore: 9,
        notes: 'Real 48h Short',
        addedAt: '2026-12-19T00:00:00Z',
        verified: true,
        verifiedMetrics: {
          views: 3200,
          viewedVsSwipedPct: 71.5,
          avgViewPct: 82.0,
          subsGained: 42,
          source: 'youtube_studio_manual',
        },
      },
      {
        id: 'other-engine-verified',
        engineId: 'vintage-comic',
        hook: 'In 1954 a comic book hero fought a literal parking meter.',
        scriptSnippet: 'Comic script',
        criticScore: 9,
        notes: 'Other engine',
        addedAt: '2026-12-19T00:00:00Z',
        verified: true,
        verifiedMetrics: {
          views: 2500,
          viewedVsSwipedPct: 68,
          avgViewPct: 75,
          subsGained: 25,
          source: 'youtube_studio_manual',
        },
      },
    ];

    const selected = selectVerifiedFewShotWinners(winners, 'satire-commentary', 5);
    assert.equal(selected.length, 1);
    assert.equal(selected[0].id, 'verified-real');
  });

  it('recordManualShortMetrics logs all Shorts and only promotes entries clearing the retention gate', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const {
      evaluateRetentionGate,
      parseLogMetricsArgs,
      recordManualShortMetrics,
    } = await import('../server/analytics/manualMetrics.ts');
    const { readJsonSafeSync } = await import('../server/storage/atomicJson.ts');

    const failVerdict = evaluateRetentionGate({
      views: 450,
      viewedVsSwipedPct: 52.3,
      avgViewPct: 61.0,
      subsGained: 2,
    });
    assert.equal(failVerdict.passed, false);
    assert.equal(failVerdict.reasons.length, 2);

    const passVerdict = evaluateRetentionGate({
      views: 1500,
      viewedVsSwipedPct: 71.2,
      avgViewPct: 78.5,
      subsGained: 21,
    });
    assert.equal(passVerdict.passed, true);
    assert.equal(passVerdict.subsPer1kViews, 14);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-metrics-'));
    try {
      const winnersPath = path.join(tmp, 'winners.json');
      const metricsLogPath = path.join(tmp, 'published_metrics.json');

      // 1) Below retention bar -> logged to published_metrics.json, NOT winners.json
      const held = recordManualShortMetrics(
        {
          runId: 'short-01',
          title: 'Weak Hook GPU Short',
          hook: 'Today we are looking at GPU specs.',
          views: 300,
          viewedVsSwipedPct: 48,
          avgViewPct: 55,
          subsGained: 1,
        },
        { winnersPath, metricsLogPath }
      );
      assert.equal(held.promoted, false);
      assert.equal(held.totalLoggedCount, 1);
      assert.equal(held.totalWinnersCount, 0);
      assert.equal(fs.existsSync(metricsLogPath), true);
      assert.equal(readJsonSafeSync<WinnerEntry[]>(winnersPath, []).length, 0);

      // 2) Clears retention bar -> promoted into winners.json with verified: true + verifiedMetrics
      const promoted = recordManualShortMetrics(
        {
          runId: 'short-02',
          title: 'RTX 5090 Power Cable Roast',
          hook: 'My GPU now needs its own circuit breaker and a fire extinguisher.',
          scriptSnippet: 'Deadpan hardware roast script.',
          views: 2400,
          viewedVsSwipedPct: 73.5,
          avgViewPct: 84.2,
          subsGained: 34,
          videoUrl: 'https://youtube.com/shorts/abc123',
        },
        { winnersPath, metricsLogPath }
      );
      assert.equal(promoted.promoted, true);
      assert.equal(promoted.updatedExistingWinner, false);
      assert.equal(promoted.totalLoggedCount, 2);
      assert.equal(promoted.totalWinnersCount, 1);

      const savedWinners = readJsonSafeSync<WinnerEntry[]>(winnersPath, []);
      assert.equal(savedWinners.length, 1);
      assert.equal(savedWinners[0].verified, true);
      assert.equal(savedWinners[0].verifiedMetrics?.source, 'youtube_studio_manual');
      assert.equal(savedWinners[0].verifiedMetrics?.viewedVsSwipedPct, 73.5);
      assert.equal(savedWinners[0].verifiedMetrics?.avgViewPct, 84.2);

      // 3) Re-logging updated 7d stats for same runId updates in place without duplicating
      const updated = recordManualShortMetrics(
        {
          runId: 'short-02',
          title: 'RTX 5090 Power Cable Roast',
          hook: 'My GPU now needs its own circuit breaker and a fire extinguisher.',
          views: 4100,
          viewedVsSwipedPct: 74.0,
          avgViewPct: 85.1,
          subsGained: 61,
        },
        { winnersPath, metricsLogPath }
      );
      assert.equal(updated.promoted, true);
      assert.equal(updated.updatedExistingWinner, true);
      assert.equal(updated.totalLoggedCount, 2);
      assert.equal(updated.totalWinnersCount, 1);
      assert.equal(readJsonSafeSync<WinnerEntry[]>(winnersPath, [])[0].verifiedMetrics?.views, 4100);

      // 4) CLI argument parser supports both --flag=value and --flag value forms
      const parsed = parseLogMetricsArgs([
        '--hook',
        'Test hook',
        '--views=1200',
        '--viewed-pct',
        '70.5',
        '--avg-view-pct=79.0',
        '--subs=15',
        '--dry-run',
      ]);
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.input.hook, 'Test hook');
      assert.equal(parsed.input.views, 1200);
      assert.equal(parsed.input.viewedVsSwipedPct, 70.5);
      assert.equal(parsed.input.avgViewPct, 79.0);
      assert.equal(parsed.input.subsGained, 15);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
