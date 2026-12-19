import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PipelineRun, SocialGateStatus, StudioConfig } from '../src/types.ts';
import {
  buildUploadPostQuotaSummary,
  dispatchToUploadPost,
  fetchUploadPostStatus,
  parseUploadPostPlatforms,
  verifyUploadPostCredentials,
} from '../server/publishers/uploadPost.ts';
import {
  cancelAllPendingJobs,
  countMonthlyDispatches,
  enqueuePublishJob,
  loadPublishQueue,
  processDuePublishJobs,
  processPublishJob,
  type ProcessPublishDeps,
} from '../server/queue/publishQueue.ts';

function makeConfig(overrides: Partial<StudioConfig> = {}): StudioConfig {
  return {
    killSwitchActive: false,
    dailyPostCap: 3,
    cronJitterMinutes: 18,
    cronIntervalHours: 6,
    subreddits: ['gaming'],
    affiliates: {
      amazonTag: 'studio-20',
      humblePartnerUrl: '',
      beehiivNewsletterUrl: '',
      printfulStoreUrl: '',
      startupWaitlistUrl: 'https://studio.example.org/waitlist',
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

function makeApprovedRun(overrides: Partial<PipelineRun> = {}): PipelineRun {
  return {
    id: 'run-pub-100',
    engineId: 'satire-commentary',
    topicTitle: 'GPU Maker Announces Cloud Subscription For Extra FPS',
    sourceCommunity: 'r/gaming',
    topicHash: '998877665544',
    status: 'passed',
    reviewStatus: 'approved',
    revision: 1,
    finalScore: 9,
    totalLatencyMs: 900,
    agentSteps: [],
    createdAt: '2026-12-19T18:00:00.000Z',
    artifact: {
      kind: 'satire-commentary',
      angle: 'Monthly FPS lease',
      absurdityDetail: '60 FPS costs extra',
      drafts: [
        {
          id: 'd1',
          hook: 'Your graphics card now wants rent every month.',
          script:
            'Your graphics card now wants rent every month just to unlock the frames you already paid two thousand dollars to render.',
          wordCount: 21,
          criticScore: 9,
          criticFeedback: 'Punchy.',
          passNumber: 1,
        },
      ],
      winningDraftIndex: 0,
      finalScore: 9,
      youtubeTitle: 'Graphics Card Wants Rent Now',
      tags: ['gaming'],
      pinnedComment: 'Deals below.',
      ttsVoice: 'en-US-ChristopherNeural',
      ttsRate: '+8%',
      captionSegments: [],
    },
    ...overrides,
  };
}

const UPLOAD_POST_GATE: SocialGateStatus = {
  id: 'uploadPost',
  label: 'Upload-Post Unified Bus (22 Platforms)',
  category: 'creator_cms',
  engines: 'All Engines',
  authType: 'API Key + Profile User',
  docsHint: '',
  fields: [],
  connected: true,
  accountLabel: 'Upload-Post @zerorun',
};

describe('Upload-Post unified publishing client', () => {
  it('normalizes platform aliases and computes free-tier monthly quota warnings', () => {
    assert.deepEqual(
      parseUploadPostPlatforms('yt, twitter, IG, threads, yt'),
      ['youtube', 'x', 'instagram', 'threads']
    );
    assert.equal(buildUploadPostQuotaSummary(5).warning, null);
    assert.equal(buildUploadPostQuotaSummary(5).remaining, 5);
    assert.match(buildUploadPostQuotaSummary(8).warning ?? '', /nearing monthly cap/);
    assert.match(buildUploadPostQuotaSummary(10).warning ?? '', /cap reached/);
  });

  it('verifies API key via GET /api/uploadposts/me with Apikey auth header', async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    const mockFetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get('Authorization') });
      if (url.endsWith('/uploadposts/me')) {
        return new Response(JSON.stringify({ email: 'founder@zerorun.dev', plan: 'free' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ profiles: [{ username: 'zerorun' }, { username: 'dnb' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const verified = await verifyUploadPostCredentials({
      credentials: {
        apiKey: 'up_test_key_123',
        profileUser: 'zerorun',
        defaultPlatforms: 'youtube, x',
      },
      fetchImpl: mockFetch,
    });

    assert.equal(calls[0].auth, 'Apikey up_test_key_123');
    assert.ok(verified.accountLabel.includes('@zerorun'));
    assert.deepEqual(verified.profiles, ['zerorun', 'dnb']);
  });

  it('dispatches multipart video to POST /api/upload with Idempotency-Key and platform[] fields', async () => {
    let capturedUrl = '';
    let capturedAuth: string | null = null;
    let capturedIdempotency: string | null = null;
    let capturedForm: FormData | null = null;

    const mockFetch = (async (input: string | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization');
      capturedIdempotency = headers.get('Idempotency-Key');
      capturedForm = init?.body as FormData;
      return new Response(
        JSON.stringify({
          success: true,
          request_id: 'req_vid_999',
          results: { youtube: { url: 'https://youtube.com/shorts/abc123' } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await dispatchToUploadPost({
      credentials: { apiKey: 'up_key', profileUser: 'zerorun' },
      title: 'GPU Rent Short',
      description: 'Satire body copy',
      platforms: ['youtube', 'instagram'],
      mp4Buffer: Buffer.from('FAKE_MP4_PAYLOAD'),
      idempotencyKey: 'idem-run-100',
      monthlyUsed: 8,
      fetchImpl: mockFetch,
    });

    assert.equal(capturedUrl, 'https://api.upload-post.com/api/upload');
    assert.equal(capturedAuth, 'Apikey up_key');
    assert.equal(capturedIdempotency, 'idem-run-100');
    assert.ok(capturedForm instanceof FormData);
    assert.equal((capturedForm as FormData).get('user'), 'zerorun');
    assert.deepEqual((capturedForm as FormData).getAll('platform[]'), ['youtube', 'instagram']);
    assert.ok((capturedForm as FormData).get('video') instanceof Blob);
    assert.equal(res.mode, 'video');
    assert.equal(res.requestId, 'req_vid_999');
    assert.equal(res.externalUrl, 'https://youtube.com/shorts/abc123');
    assert.match(res.quotaWarning ?? '', /8\/10/);
  });

  it('dispatches text-only posts to POST /api/upload_text and polls status endpoint', async () => {
    let capturedUrl = '';
    let capturedBody = '';
    const mockFetch = (async (input: string | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      if (typeof init?.body === 'string') capturedBody = init.body;
      if (capturedUrl.includes('/uploadposts/status')) {
        return new Response(JSON.stringify({ status: 'completed', request_id: 'req_txt_42' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ success: true, request_id: 'req_txt_42', url: 'https://x.com/i/status/42' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await dispatchToUploadPost({
      credentials: { apiKey: 'up_key', profileUser: 'zerorun' },
      title: 'Hot take',
      description: 'AI wrappers rebuilt spreadsheets again.',
      platforms: ['x', 'threads'],
      idempotencyKey: 'idem-text-42',
      fetchImpl: mockFetch,
    });

    assert.equal(capturedUrl, 'https://api.upload-post.com/api/upload_text');
    const parsed = JSON.parse(capturedBody) as { user: string; platform: string[]; title: string };
    assert.equal(parsed.user, 'zerorun');
    assert.deepEqual(parsed.platform, ['x', 'threads']);
    assert.equal(res.mode, 'text');
    assert.equal(res.requestId, 'req_txt_42');

    const status = await fetchUploadPostStatus({
      apiKey: 'up_key',
      requestId: 'req_txt_42',
      fetchImpl: mockFetch,
    });
    assert.equal(status.status, 'completed');
  });
});

describe('Durable Publish Queue', () => {
  it('deduplicates identical enqueue requests by idempotencyKey and tracks monthly quota', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-q-idem-'));
    const qPath = path.join(tmp, 'publish-queue.json');
    try {
      const fixedNow = new Date('2026-12-19T18:00:00.000Z');
      const first = await enqueuePublishJob(
        { runId: 'run-pub-100', gateId: 'uploadPost', platforms: ['youtube', 'x'], now: fixedNow },
        qPath
      );
      const second = await enqueuePublishJob(
        { runId: 'run-pub-100', gateId: 'uploadPost', platforms: ['x', 'youtube'], now: fixedNow },
        qPath
      );

      assert.equal(first.deduplicated, false);
      assert.equal(second.deduplicated, true);
      assert.equal(first.job.id, second.job.id);

      const deps: ProcessPublishDeps = {
        loadContext: () => ({
          run: makeApprovedRun(),
          config: makeConfig(),
          socialGates: [UPLOAD_POST_GATE],
          history: [],
        }),
        dispatch: async () => ({
          status: 'Published via Upload-Post',
          requestId: 'req_001',
          externalUrl: 'https://youtube.com/shorts/001',
        }),
        now: () => fixedNow,
      };

      const done = await processPublishJob(first.job.id, deps, qPath);
      assert.equal(done?.status, 'published');
      assert.equal(done?.requestId, 'req_001');
      assert.equal(countMonthlyDispatches('uploadPost', fixedNow, qPath), 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('blocks unapproved runs via Pre-Delivery Validation and halts immediately on Kill-Switch', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-q-guard-'));
    const qPath = path.join(tmp, 'publish-queue.json');
    try {
      const { job: unapprovedJob } = await enqueuePublishJob(
        { runId: 'run-unapproved', gateId: 'uploadPost' },
        qPath
      );
      let dispatchCalled = false;
      const blocked = await processPublishJob(
        unapprovedJob.id,
        {
          loadContext: () => ({
            run: makeApprovedRun({ id: 'run-unapproved', reviewStatus: 'needs_review' }),
            config: makeConfig(),
            socialGates: [UPLOAD_POST_GATE],
            history: [],
          }),
          dispatch: async () => {
            dispatchCalled = true;
            return { status: 'should not happen' };
          },
        },
        qPath
      );
      assert.equal(dispatchCalled, false);
      assert.equal(blocked?.status, 'failed');
      assert.match(blocked?.lastError ?? '', /Pre-Delivery Gate/);

      // Kill-Switch freezes all pending queued jobs immediately
      const { job: pendingJob } = await enqueuePublishJob(
        { runId: 'run-pub-100', gateId: 'uploadPost' },
        qPath
      );
      const canceledCount = await cancelAllPendingJobs('Global Kill-Switch engaged', qPath);
      assert.equal(canceledCount, 1);
      const reloaded = loadPublishQueue(qPath).find((j) => j.id === pendingJob.id);
      assert.equal(reloaded?.status, 'canceled');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('retries transient dispatch failures with exponential backoff until published', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-q-retry-'));
    const qPath = path.join(tmp, 'publish-queue.json');
    try {
      let clockMs = Date.parse('2026-12-19T18:00:00.000Z');
      const { job } = await enqueuePublishJob(
        { runId: 'run-pub-100', gateId: 'uploadPost', maxAttempts: 3, now: new Date(clockMs) },
        qPath
      );

      let calls = 0;
      const deps: ProcessPublishDeps = {
        loadContext: () => ({
          run: makeApprovedRun(),
          config: makeConfig(),
          socialGates: [UPLOAD_POST_GATE],
          history: [],
        }),
        dispatch: async () => {
          calls += 1;
          if (calls === 1) throw new Error('HTTP 503 upstream busy');
          return { status: 'Published on retry', requestId: 'req_retry_ok' };
        },
        now: () => new Date(clockMs),
      };

      // Attempt 1 fails -> stays queued with +30s backoff
      const firstPass = await processDuePublishJobs(deps, qPath);
      assert.equal(firstPass[0]?.status, 'queued');
      assert.equal(firstPass[0]?.attempts, 1);
      assert.ok(Date.parse(firstPass[0]?.nextAttemptAt ?? '') === clockMs + 30_000);

      // Before backoff expires -> 0 jobs processed
      clockMs += 10_000;
      const tooSoon = await processDuePublishJobs(deps, qPath);
      assert.equal(tooSoon.length, 0);

      // After backoff expires -> succeeds on attempt 2
      clockMs += 25_000;
      const secondPass = await processDuePublishJobs(deps, qPath);
      assert.equal(secondPass[0]?.status, 'published');
      assert.equal(secondPass[0]?.attempts, 2);
      assert.equal(secondPass[0]?.requestId, 'req_retry_ok');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
