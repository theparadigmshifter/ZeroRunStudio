/**
 * Closed-Loop Self-Tuning Engine & Critic Calibration Analyzer.
 *
 * Evaluates published runs against per-engine engagement/retention baselines:
 * - Top performers -> auto-promoted into `winners.json` few-shot memory (with realized metrics).
 * - Bottom performers -> summarized into `AgentRejectionLesson` rules so prompts avoid weak hooks.
 * - Critic vs. Performance Calibration -> measures whether Critic 8–10 scores predict real retention.
 */

import type {
  AgentRejectionLesson,
  EngineId,
  PipelineRun,
  WinnerEntry,
} from '../../src/types.ts';
import { extractEditableFields } from '../../src/lib/deliveryValidation.ts';

export interface RunPerformanceSample {
  runId: string;
  engineId: EngineId;
  topicTitle: string;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  avgViewPct?: number;
  engagementRatePct: number;
  performanceScore: number;
}

export interface CriticCalibrationBucket {
  scoreBucket: string;
  runCount: number;
  avgPerformanceScore: number;
  avgViews: number;
  avgEngagementPct: number;
}

export interface CriticCalibrationReport {
  sampleSize: number;
  pearsonR: number | null;
  hitRatePct: number | null;
  buckets: CriticCalibrationBucket[];
  verdict: string;
}

export interface SelfTuneResult {
  evaluatedRunCount: number;
  skippedLowTrafficCount: number;
  promotedWinners: WinnerEntry[];
  addedLessons: AgentRejectionLesson[];
  nextWinners: WinnerEntry[];
  nextLessons: AgentRejectionLesson[];
  calibration: CriticCalibrationReport;
  samples: RunPerformanceSample[];
  tunedAt: string;
}

const MAX_WINNERS = 40;
const MAX_LESSONS = 40;

/**
 * Computes a normalized 0–100 composite performance score combining:
 * - Reach (log-scaled views)
 * - Engagement quality (likes + 2×comments + 3×shares per view)
 * - Retention (`avgViewPct` when available)
 * - Outbound click-through rate
 */
export function computePerformanceScore(metrics: {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  avgViewPct?: number;
}): { engagementRatePct: number; performanceScore: number } {
  const views = Math.max(0, metrics.views);
  if (views === 0) return { engagementRatePct: 0, performanceScore: 0 };

  const weightedEngagements =
    Math.max(0, metrics.likes) +
    Math.max(0, metrics.comments) * 2 +
    Math.max(0, metrics.shares) * 3;
  const engagementRatePct = Number(((weightedEngagements / views) * 100).toFixed(2));
  const ctrPct = (Math.max(0, metrics.clicks) / views) * 100;

  // Reach score (0..35): 100 views ~14, 1k ~21, 10k ~28, 100k+ ~35
  const reachScore = Math.min(35, Math.log10(Math.max(10, views)) * 7);
  // Engagement score (0..40): 10% weighted engagement saturates
  const engScore = Math.min(40, engagementRatePct * 4);
  // Retention or CTR bonus (0..25)
  const retentionScore =
    typeof metrics.avgViewPct === 'number' && Number.isFinite(metrics.avgViewPct)
      ? Math.min(25, (Math.max(0, metrics.avgViewPct) / 100) * 25)
      : Math.min(25, ctrPct * 5 + Math.min(12, engagementRatePct * 1.5));

  const performanceScore = Number(
    Math.max(0, Math.min(100, reachScore + engScore + retentionScore)).toFixed(1)
  );
  return { engagementRatePct, performanceScore };
}

/** Aggregates a PipelineRun's live OnlinePublicationRecords into a single performance sample. */
export function buildRunPerformanceSample(
  run: PipelineRun,
  avgViewPctOverride?: number
): RunPerformanceSample | null {
  const livePosts = (run.onlinePosts ?? []).filter((p) => p.status === 'live');
  if (livePosts.length === 0) return null;

  let views = 0;
  let likes = 0;
  let comments = 0;
  let shares = 0;
  let clicks = 0;

  for (const post of livePosts) {
    views += Math.max(0, Number(post.views) || 0);
    likes += Math.max(0, Number(post.likes) || 0);
    comments += Math.max(0, Number(post.comments) || 0);
    shares += Math.max(0, Number(post.shares) || 0);
    clicks += Math.max(0, Number(post.clicks) || 0);
  }

  const { engagementRatePct, performanceScore } = computePerformanceScore({
    views,
    likes,
    comments,
    shares,
    clicks,
    avgViewPct: avgViewPctOverride,
  });

  const editable = extractEditableFields(run);
  return {
    runId: run.id,
    engineId: run.engineId,
    topicTitle: run.topicTitle,
    hook: (editable.hook || editable.title || run.topicTitle).slice(0, 480),
    scriptSnippet: (editable.body || editable.title).slice(0, 480),
    criticScore: run.finalScore,
    views,
    likes,
    comments,
    shares,
    clicks,
    avgViewPct: avgViewPctOverride,
    engagementRatePct,
    performanceScore,
  };
}

function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return Number((num / denom).toFixed(3));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Measures how accurately Critic scores predict realized audience performance. */
export function computeCriticCalibration(samples: RunPerformanceSample[]): CriticCalibrationReport {
  if (samples.length === 0) {
    return {
      sampleSize: 0,
      pearsonR: null,
      hitRatePct: null,
      buckets: [],
      verdict: 'Not enough live post metrics yet. Publish and sync at least 3 runs to calibrate Critic scoring.',
    };
  }

  const bucketLabels = ['<=7', '8', '9', '10'] as const;
  const grouped = new Map<string, RunPerformanceSample[]>();
  for (const label of bucketLabels) grouped.set(label, []);

  for (const s of samples) {
    const rounded = Math.round(s.criticScore);
    const key = rounded >= 10 ? '10' : rounded === 9 ? '9' : rounded === 8 ? '8' : '<=7';
    grouped.get(key)!.push(s);
  }

  const buckets: CriticCalibrationBucket[] = [];
  for (const label of bucketLabels) {
    const list = grouped.get(label)!;
    if (list.length === 0) continue;
    buckets.push({
      scoreBucket: label,
      runCount: list.length,
      avgPerformanceScore: Number(
        (list.reduce((sum, x) => sum + x.performanceScore, 0) / list.length).toFixed(1)
      ),
      avgViews: Math.round(list.reduce((sum, x) => sum + x.views, 0) / list.length),
      avgEngagementPct: Number(
        (list.reduce((sum, x) => sum + x.engagementRatePct, 0) / list.length).toFixed(2)
      ),
    });
  }

  const pearsonR = pearsonCorrelation(
    samples.map((s) => s.criticScore),
    samples.map((s) => s.performanceScore)
  );

  const overallMedian = median(samples.map((s) => s.performanceScore));
  const highCritic = samples.filter((s) => s.criticScore >= 8);
  const hitRatePct =
    highCritic.length > 0
      ? Number(
          (
            (highCritic.filter((s) => s.performanceScore >= overallMedian).length /
              highCritic.length) *
            100
          ).toFixed(1)
        )
      : null;

  let verdict = 'Collecting baseline samples — need at least 3 tracked runs for correlation.';
  if (pearsonR !== null) {
    if (pearsonR >= 0.45) {
      verdict = `Critic scores track real performance well (r=${pearsonR}). Keep >= 8/10 gate active.`;
    } else if (pearsonR >= 0.1) {
      verdict = `Weak positive Critic alignment (r=${pearsonR}). Promote top hooks into winners.json to sharpen calibration.`;
    } else {
      verdict = `Critic scores are miscalibrated against real audience retention (r=${pearsonR}). Review rejected lessons and tighten the opening-hook rubric.`;
    }
  }

  return {
    sampleSize: samples.length,
    pearsonR,
    hitRatePct,
    buckets,
    verdict,
  };
}

/**
 * Filters `winners.json` to ONLY entries backed by verified real-world retention metrics
 * so unverified seed placeholders never poison LLM few-shot prompts.
 */
export function selectVerifiedFewShotWinners(
  winners: WinnerEntry[],
  engineId: EngineId,
  limit = 4
): WinnerEntry[] {
  return winners
    .filter(
      (w) =>
        w.engineId === engineId &&
        w.verified !== false &&
        Boolean(w.verifiedMetrics) &&
        Number(w.verifiedMetrics?.views ?? 0) > 0
    )
    .slice(0, limit);
}

/**
 * Core closed-loop self-tuner:
 * - Promotes top-quartile high-performing runs into `winners.json`.
 * - Logs bottom-quartile underperformers into `rejectedLessons` memory.
 * - Preserves all manually curated entries and deduplicates by run ID / normalized hook.
 */
export function evaluateAndTuneWinners(params: {
  runs: PipelineRun[];
  existingWinners: WinnerEntry[];
  existingLessons: AgentRejectionLesson[];
  avgViewPctByRunId?: Record<string, number>;
  minViewsThreshold?: number;
  now?: Date;
}): SelfTuneResult {
  const minViews = Math.max(1, params.minViewsThreshold ?? 50);
  const nowIso = (params.now ?? new Date()).toISOString();

  const allSamples: RunPerformanceSample[] = [];
  let skippedLowTrafficCount = 0;

  for (const run of params.runs) {
    const sample = buildRunPerformanceSample(run, params.avgViewPctByRunId?.[run.id]);
    if (!sample) continue;
    if (sample.views < minViews) {
      skippedLowTrafficCount += 1;
      continue;
    }
    allSamples.push(sample);
  }

  const calibration = computeCriticCalibration(allSamples);

  // Group qualifying samples by engineId so each engine tunes against its own baseline
  const byEngine = new Map<EngineId, RunPerformanceSample[]>();
  for (const s of allSamples) {
    const list = byEngine.get(s.engineId) ?? [];
    list.push(s);
    byEngine.set(s.engineId, list);
  }

  const existingWinnerIds = new Set(params.existingWinners.map((w) => w.id));
  const existingWinnerHooks = new Set(
    params.existingWinners.map((w) => w.hook.trim().toLowerCase())
  );
  const existingLessonIds = new Set(params.existingLessons.map((l) => l.id));

  const promotedWinners: WinnerEntry[] = [];
  const addedLessons: AgentRejectionLesson[] = [];

  for (const [, engineSamples] of byEngine.entries()) {
    const sorted = [...engineSamples].sort((a, b) => b.performanceScore - a.performanceScore);
    const med = median(sorted.map((s) => s.performanceScore));

    // Top quartile (at least 1 winner if score >= 55 and >= median)
    const topCount = Math.max(1, Math.ceil(sorted.length * 0.25));
    const topCandidates = sorted
      .slice(0, topCount)
      .filter((s) => s.performanceScore >= Math.max(50, med));

    for (const s of topCandidates) {
      const autoId = `win-auto-${s.runId}`;
      const normHook = s.hook.trim().toLowerCase();
      if (existingWinnerIds.has(autoId) || existingWinnerHooks.has(normHook)) continue;

      const retentionPart =
        typeof s.avgViewPct === 'number' ? `, ${s.avgViewPct}% avg view` : '';
      const entry: WinnerEntry = {
        id: autoId,
        engineId: s.engineId,
        hook: s.hook,
        scriptSnippet: s.scriptSnippet,
        criticScore: Math.max(8, Math.min(10, Math.round(s.criticScore))),
        notes: `Auto-promoted from live analytics: ${s.views.toLocaleString('en-US')} views, ${s.engagementRatePct}% eng${retentionPart} (perf ${s.performanceScore}/100).`,
        addedAt: nowIso,
        verified: true,
        verifiedMetrics: {
          views: s.views,
          viewedVsSwipedPct: 0,
          avgViewPct: typeof s.avgViewPct === 'number' ? s.avgViewPct : 0,
          subsGained: 0,
          source: 'upload_post_api',
          loggedAt: nowIso,
        },
      };
      promotedWinners.push(entry);
      existingWinnerIds.add(autoId);
      existingWinnerHooks.add(normHook);
    }

    // Bottom quartile underperformers (only when >= 2 samples exist for this engine)
    if (sorted.length >= 2) {
      const bottomCount = Math.max(1, Math.floor(sorted.length * 0.25));
      const bottomCandidates = sorted
        .slice(-bottomCount)
        .filter((s) => s.performanceScore < Math.min(45, med));

      for (const s of bottomCandidates) {
        const lessonId = `lesson-auto-${s.runId}`;
        if (existingLessonIds.has(lessonId)) continue;

        const reasonTags: string[] = ['low-live-performance'];
        if (s.engagementRatePct < 2.0) reasonTags.push('weak-engagement');
        if (typeof s.avgViewPct === 'number' && s.avgViewPct < 45) reasonTags.push('early-drop-off');
        if (s.criticScore >= 8) reasonTags.push('critic-overrated');

        const avoidRule =
          typeof s.avgViewPct === 'number' && s.avgViewPct < 45
            ? `Tighten opening 3-second hook; "${s.topicTitle.slice(0, 60)}" lost viewers early (${s.avgViewPct}% retention).`
            : `Avoid flat payoff framing used in "${s.topicTitle.slice(0, 60)}" (${s.views} views, ${s.engagementRatePct}% engagement despite Critic ${s.criticScore}/10).`;

        const lesson: AgentRejectionLesson = {
          id: lessonId,
          engineId: s.engineId,
          topicTitle: s.topicTitle.slice(0, 120),
          reasonTags,
          note: `Auto-logged underperformer (perf ${s.performanceScore}/100, ${s.views} views, ${s.engagementRatePct}% eng).`,
          avoidRule,
          createdAt: nowIso,
        };
        addedLessons.push(lesson);
        existingLessonIds.add(lessonId);
      }
    }
  }

  const nextWinners = [...promotedWinners, ...params.existingWinners].slice(0, MAX_WINNERS);
  const nextLessons = [...addedLessons, ...params.existingLessons].slice(0, MAX_LESSONS);

  return {
    evaluatedRunCount: allSamples.length,
    skippedLowTrafficCount,
    promotedWinners,
    addedLessons,
    nextWinners,
    nextLessons,
    calibration,
    samples: allSamples,
    tunedAt: nowIso,
  };
}
