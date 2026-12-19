import express from 'express';
import path from 'path';
import type { OnlineChannelId, WinnerEntry } from '../../src/types.ts';
import {
  resolveYouTubeAccessToken,
  syncLiveMetricsForRuns,
} from '../analytics/metricsIngestor.ts';
import { evaluateAndTuneWinners } from '../analytics/selfTuner.ts';
import { loadPublishQueue } from '../queue/publishQueue.ts';
import { getStoredGateCredentials } from '../socialGates.ts';
import {
  loadStudioState,
  saveStudioState,
  updateRunOnlinePosts,
} from '../stateStore.ts';
import { readJsonSafeSync, writeJsonAtomicSync } from '../storage/atomicJson.ts';

const VALID_CHANNELS = new Set<OnlineChannelId>([
  'youtubeShorts',
  'xTwitter',
  'threads',
  'tiktok',
  'beehiivNewsletter',
]);

const WINNERS_JSON_PATH = path.resolve(process.cwd(), 'data', 'winners.json');

function mergeUniqueWinners(primary: WinnerEntry[], secondary: WinnerEntry[]): WinnerEntry[] {
  const seenIds = new Set<string>();
  const out: WinnerEntry[] = [];
  for (const w of [...primary, ...secondary]) {
    if (!w || typeof w.id !== 'string' || seenIds.has(w.id)) continue;
    seenIds.add(w.id);
    out.push(w);
  }
  return out;
}

export function createAnalyticsRouter(): express.Router {
  const router = express.Router();

  router.get('/api/analytics/calibration', (req, res) => {
    try {
      const state = loadStudioState();
      const rawMin = Number(req.query?.minViews);
      const minViewsThreshold = Number.isFinite(rawMin) && rawMin >= 1 ? Math.round(rawMin) : 50;

      const evalResult = evaluateAndTuneWinners({
        runs: state.runs,
        existingWinners: state.winners,
        existingLessons: state.config.rejectedLessons ?? [],
        minViewsThreshold,
      });

      const sortedSamples = [...evalResult.samples].sort(
        (a, b) => b.performanceScore - a.performanceScore
      );

      res.json({
        calibration: evalResult.calibration,
        evaluatedRunCount: evalResult.evaluatedRunCount,
        skippedLowTrafficCount: evalResult.skippedLowTrafficCount,
        topSamples: sortedSamples.slice(0, 5),
        bottomSamples: sortedSamples.slice(-5).reverse(),
        winnerCount: state.winners.length,
        lessonCount: (state.config.rejectedLessons ?? []).length,
        tunedAt: evalResult.tunedAt,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to compute Critic calibration.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/api/analytics/ingest', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        runId?: string;
        channel?: OnlineChannelId;
        postId?: string;
        postUrl?: string;
        views?: number;
        likes?: number;
        comments?: number;
        shares?: number;
        clicks?: number;
        estimatedRevenueUsd?: number;
      };

      const runId = typeof body.runId === 'string' ? body.runId.trim() : '';
      if (!runId) {
        res.status(400).json({ error: 'runId is required.' });
        return;
      }

      const channel = body.channel;
      if (!channel || !VALID_CHANNELS.has(channel)) {
        res.status(400).json({
          error: `channel must be one of: ${Array.from(VALID_CHANNELS).join(', ')}`,
        });
        return;
      }

      let state = loadStudioState();
      let targetRun = state.runs.find((r) => r.id === runId);
      if (!targetRun) {
        res.status(404).json({ error: `Run ${runId} not found.` });
        return;
      }

      let postId = body.postId?.trim();
      if (!postId) {
        const existingPost = (targetRun.onlinePosts ?? []).find(
          (p) => p.channel === channel && p.status === 'live'
        );
        if (existingPost) {
          postId = existingPost.id;
        } else {
          state = updateRunOnlinePosts(runId, {
            action: 'publish',
            channels: [channel],
            postUrl: body.postUrl,
            note: `Registered live post on ${channel} via analytics ingest.`,
          });
          targetRun = state.runs.find((r) => r.id === runId);
          postId = (targetRun?.onlinePosts ?? []).find((p) => p.channel === channel)?.id;
        }
      }

      if (!postId) {
        res.status(500).json({ error: 'Failed to resolve live post record for metrics ingest.' });
        return;
      }

      state = updateRunOnlinePosts(runId, {
        action: 'update_metrics',
        postId,
        views: body.views,
        likes: body.likes,
        comments: body.comments,
        shares: body.shares,
        clicks: body.clicks,
        estimatedRevenueUsd: body.estimatedRevenueUsd,
        postUrl: body.postUrl,
      });

      const updatedRun = state.runs.find((r) => r.id === runId);
      res.json({ ok: true, run: updatedRun, state });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to ingest analytics metrics.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/api/analytics/tune', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        dryRun?: boolean;
        syncLive?: boolean;
        minViews?: number;
      };
      const dryRun = Boolean(body.dryRun);
      const syncLive = Boolean(body.syncLive);
      const minViewsThreshold =
        typeof body.minViews === 'number' && Number.isFinite(body.minViews) && body.minViews >= 1
          ? Math.round(body.minViews)
          : 50;

      const state = loadStudioState();
      const diskWinnersRaw = readJsonSafeSync<unknown>(WINNERS_JSON_PATH, []);
      const diskWinners = Array.isArray(diskWinnersRaw) ? (diskWinnersRaw as WinnerEntry[]) : [];
      const mergedExistingWinners = mergeUniqueWinners(state.winners, diskWinners);

      let workingRuns = state.runs;
      let avgViewPctByRunId: Record<string, number> = {};
      let syncedPostCount = 0;
      let syncErrors: string[] = [];

      if (syncLive) {
        const upCreds = getStoredGateCredentials('uploadPost');
        const uploadPostApiKey = upCreds.apiKey || process.env.UPLOAD_POST_API_KEY || '';
        const ytCreds = getStoredGateCredentials('youtubeShorts');
        const youtubeAccessToken =
          (await resolveYouTubeAccessToken({
            accessToken: ytCreds.accessToken || process.env.YOUTUBE_ACCESS_TOKEN,
            refreshToken: ytCreds.refreshToken,
            clientId: ytCreds.clientId,
            clientSecret: ytCreds.clientSecret,
            tokenJson: process.env.YOUTUBE_TOKEN_JSON,
          })) ?? undefined;

        const syncRes = await syncLiveMetricsForRuns({
          runs: state.runs,
          queueJobs: loadPublishQueue(),
          uploadPostApiKey: uploadPostApiKey || undefined,
          youtubeAccessToken,
        });
        workingRuns = syncRes.updatedRuns;
        avgViewPctByRunId = syncRes.avgViewPctByRunId;
        syncedPostCount = syncRes.syncedPostCount;
        syncErrors = syncRes.errors;
      }

      const result = evaluateAndTuneWinners({
        runs: workingRuns,
        existingWinners: mergedExistingWinners,
        existingLessons: state.config.rejectedLessons ?? [],
        avgViewPctByRunId,
        minViewsThreshold,
      });

      if (!dryRun) {
        saveStudioState({
          ...state,
          runs: workingRuns,
          winners: result.nextWinners,
          config: {
            ...state.config,
            rejectedLessons: result.nextLessons,
          },
        });
        writeJsonAtomicSync(WINNERS_JSON_PATH, result.nextWinners);
      }

      res.json({
        ok: true,
        dryRun,
        syncLive,
        syncedPostCount,
        syncErrors,
        result,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to run analytics self-tuner.';
      res.status(500).json({ error: message });
    }
  });

  return router;
}
