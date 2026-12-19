/**
 * ZeroRunStudio Closed-Loop Weekly Analytics & Self-Tuning CLI
 *
 * Replaces the legacy `scripts/tune_winners.py` stub by pulling live Upload-Post
 * and YouTube Data API v3 performance stats, calibrating Critic scores against real
 * engagement/retention, auto-promoting top-quartile hooks to `data/winners.json`,
 * and recording bottom-quartile underperformers in `rejectedLessons`.
 *
 * Usage:
 *   npx tsx scripts/tune-winners.ts [--dry-run] [--min-views=50] [--metrics-file=data/published_metrics.json]
 *   node scripts/tune-winners.ts [--dry-run] [--min-views=50]
 */

import fs from 'fs';
import path from 'path';
import type {
  AgentRejectionLesson,
  EngineId,
  OnlineChannelId,
  PipelineRun,
  WinnerEntry,
} from '../src/types.ts';
import {
  resolveYouTubeAccessToken,
  syncLiveMetricsForRuns,
} from '../server/analytics/metricsIngestor.ts';
import { evaluateAndTuneWinners } from '../server/analytics/selfTuner.ts';
import { loadPublishQueue, type PublishJob } from '../server/queue/publishQueue.ts';
import { getStoredGateCredentials } from '../server/socialGates.ts';
import { loadStudioState, saveStudioState, STATE_FILE } from '../server/storage/coreState.ts';
import {
  ensureDirSync,
  readJsonSafeSync,
  writeJsonAtomicSync,
} from '../server/storage/atomicJson.ts';

interface CliArgs {
  dryRun: boolean;
  minViews: number;
  metricsFile: string;
}

interface ExternalMetricRecord {
  runId: string;
  engineId?: EngineId;
  topicTitle?: string;
  hook?: string;
  scriptSnippet?: string;
  criticScore?: number;
  channel?: OnlineChannelId;
  postUrl?: string;
  uploadPostRequestId?: string;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  clicks?: number;
  avgViewPct?: number;
}

function loadLocalDotEnv(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Non-fatal
  }
}

export function parseTuneCliArgs(argv: string[]): CliArgs {
  let dryRun = false;
  let minViews = 50;
  let metricsFile = path.resolve(process.cwd(), 'data', 'published_metrics.json');

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--min-views=')) {
      const parsed = Number(arg.slice('--min-views='.length));
      if (Number.isFinite(parsed) && parsed >= 1) minViews = Math.round(parsed);
    } else if (arg.startsWith('--metrics-file=')) {
      const target = arg.slice('--metrics-file='.length).trim();
      if (target) metricsFile = path.resolve(process.cwd(), target);
    }
  }

  return { dryRun, minViews, metricsFile };
}

function mergeUniqueWinners(primary: WinnerEntry[], secondary: WinnerEntry[]): WinnerEntry[] {
  const seen = new Set<string>();
  const out: WinnerEntry[] = [];
  for (const w of [...primary, ...secondary]) {
    if (!w || typeof w.id !== 'string' || seen.has(w.id)) continue;
    seen.add(w.id);
    out.push(w);
  }
  return out;
}

function buildSyntheticRunFromExternalMetric(rec: ExternalMetricRecord, nowIso: string): PipelineRun {
  const engineId: EngineId = rec.engineId ?? 'satire-commentary';
  const title = rec.topicTitle || rec.hook || `Published Run ${rec.runId}`;
  const hook = rec.hook || title;
  const snippet = rec.scriptSnippet || hook;
  const criticScore =
    typeof rec.criticScore === 'number' && Number.isFinite(rec.criticScore) ? rec.criticScore : 8;

  const artifact: PipelineRun['artifact'] =
    engineId === 'trend-jacking'
      ? {
          kind: 'trend-jacking',
          spikeSummary: title,
          candidates: [
            {
              postText: snippet,
              charCount: snippet.length,
              criticScore,
              verdict: 'publish',
              reason: 'Imported from published metrics.',
            },
          ],
          selectedPost: snippet,
          replyFunnelHook: hook,
          targetPlatforms: ['x'],
        }
      : {
          kind: 'satire-commentary',
          angle: title,
          absurdityDetail: hook,
          drafts: [
            {
              id: `draft-${rec.runId}`,
              hook,
              script: snippet,
              wordCount: snippet.trim().split(/\s+/).filter(Boolean).length,
              criticScore,
              criticFeedback: 'Imported from published metrics.',
              passNumber: 1,
            },
          ],
          winningDraftIndex: 0,
          finalScore: criticScore,
          youtubeTitle: title,
          tags: [],
          pinnedComment: '',
          ttsVoice: 'en-US-ChristopherNeural',
          ttsRate: '+8%',
          captionSegments: [],
        };

  return {
    id: rec.runId,
    engineId,
    topicTitle: title,
    sourceCommunity: 'published_metrics',
    topicHash: rec.runId,
    status: 'passed',
    createdAt: nowIso,
    totalLatencyMs: 0,
    finalScore: criticScore,
    agentSteps: [],
    artifact,
    onlinePosts: [
      {
        id: `post-ext-${rec.runId}`,
        channel: rec.channel ?? 'youtubeShorts',
        status: 'live',
        publishedAt: nowIso,
        ...(rec.postUrl ? { postUrl: rec.postUrl } : {}),
        views: Math.max(0, Number(rec.views) || 0),
        likes: Math.max(0, Number(rec.likes) || 0),
        comments: Math.max(0, Number(rec.comments) || 0),
        shares: Math.max(0, Number(rec.shares) || 0),
        clicks: Math.max(0, Number(rec.clicks) || 0),
        estimatedRevenueUsd: 0,
        lastSyncedAt: nowIso,
      },
    ],
  };
}

async function main(): Promise<void> {
  loadLocalDotEnv();
  const args = parseTuneCliArgs(process.argv.slice(2));
  const now = new Date();
  const nowIso = now.toISOString();

  const winnersPath = path.resolve(process.cwd(), 'data', 'winners.json');
  const reportPath = path.resolve(process.cwd(), 'output', 'tuning-report.json');
  const hasLocalState = fs.existsSync(STATE_FILE);

  const diskWinnersRaw = readJsonSafeSync<unknown>(winnersPath, []);
  const diskWinners = Array.isArray(diskWinnersRaw) ? (diskWinnersRaw as WinnerEntry[]) : [];

  const studioState = hasLocalState ? loadStudioState() : null;
  const existingWinners = mergeUniqueWinners(studioState?.winners ?? [], diskWinners);
  const existingLessons: AgentRejectionLesson[] = studioState?.config.rejectedLessons ?? [];

  const runs: PipelineRun[] = studioState ? studioState.runs.map((r) => ({ ...r })) : [];
  const queueJobs: PublishJob[] = fs.existsSync(
    path.resolve(process.cwd(), '.data', 'publish-queue.json')
  )
    ? loadPublishQueue()
    : [];

  const avgViewPctOverrides: Record<string, number> = {};

  // Optional external metrics file (enables GitHub Actions runs even when .data/ is gitignored)
  if (fs.existsSync(args.metricsFile)) {
    const extRaw = readJsonSafeSync<unknown>(args.metricsFile, []);
    if (Array.isArray(extRaw)) {
      for (const item of extRaw as ExternalMetricRecord[]) {
        if (!item || typeof item.runId !== 'string') continue;
        if (typeof item.avgViewPct === 'number' && Number.isFinite(item.avgViewPct)) {
          avgViewPctOverrides[item.runId] = item.avgViewPct;
        }
        if (item.uploadPostRequestId) {
          queueJobs.push({
            id: `ext-job-${item.runId}`,
            idempotencyKey: `ext-${item.runId}`,
            runId: item.runId,
            gateId: 'uploadPost',
            platforms: item.channel === 'xTwitter' ? ['x'] : ['youtube'],
            status: 'published',
            attempts: 1,
            maxAttempts: 1,
            requestId: item.uploadPostRequestId,
            externalUrl: item.postUrl,
            createdAt: nowIso,
            updatedAt: nowIso,
            completedAt: nowIso,
          });
        }
        const existingRun = runs.find((r) => r.id === item.runId);
        if (!existingRun) {
          runs.push(buildSyntheticRunFromExternalMetric(item, nowIso));
        }
      }
    }
  }

  // Pull fresh Upload-Post + YouTube live stats when credentials are present
  const upCreds = hasLocalState ? getStoredGateCredentials('uploadPost') : {};
  const uploadPostApiKey = upCreds.apiKey || process.env.UPLOAD_POST_API_KEY || '';
  const ytCreds = hasLocalState ? getStoredGateCredentials('youtubeShorts') : {};
  const youtubeAccessToken =
    (await resolveYouTubeAccessToken({
      accessToken: ytCreds.accessToken || process.env.YOUTUBE_ACCESS_TOKEN,
      refreshToken: ytCreds.refreshToken,
      clientId: ytCreds.clientId,
      clientSecret: ytCreds.clientSecret,
      tokenJson: process.env.YOUTUBE_TOKEN_JSON,
    })) ?? undefined;

  const syncSummary = await syncLiveMetricsForRuns({
    runs,
    queueJobs,
    uploadPostApiKey: uploadPostApiKey || undefined,
    youtubeAccessToken,
    now,
  });

  const mergedAvgViewPct = {
    ...avgViewPctOverrides,
    ...syncSummary.avgViewPctByRunId,
  };

  const result = evaluateAndTuneWinners({
    runs: syncSummary.updatedRuns,
    existingWinners,
    existingLessons,
    avgViewPctByRunId: mergedAvgViewPct,
    minViewsThreshold: args.minViews,
    now,
  });

  if (!args.dryRun) {
    if (result.promotedWinners.length > 0 || !fs.existsSync(winnersPath)) {
      writeJsonAtomicSync(winnersPath, result.nextWinners);
    }
    if (studioState) {
      saveStudioState({
        ...studioState,
        runs: syncSummary.updatedRuns,
        winners: result.nextWinners,
        config: {
          ...studioState.config,
          rejectedLessons: result.nextLessons,
        },
      });
    }
  }

  const report = {
    tunedAt: result.tunedAt,
    dryRun: args.dryRun,
    minViewsThreshold: args.minViews,
    syncedPostCount: syncSummary.syncedPostCount,
    syncErrors: syncSummary.errors,
    evaluatedRunCount: result.evaluatedRunCount,
    skippedLowTrafficCount: result.skippedLowTrafficCount,
    promotedCount: result.promotedWinners.length,
    addedLessonsCount: result.addedLessons.length,
    totalWinners: result.nextWinners.length,
    totalLessons: result.nextLessons.length,
    calibration: result.calibration,
  };

  ensureDirSync(path.dirname(reportPath));
  writeJsonAtomicSync(reportPath, report);

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err: unknown) => {
  console.error('[tune-winners] Fatal error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
