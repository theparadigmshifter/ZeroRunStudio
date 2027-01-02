/**
 * Evidence-Only Manual YouTube Studio Short Metrics Intake & Retention Gate.
 *
 * Used by `npm run log-metrics` (`scripts/log-metrics.ts`) during the 30-day
 * 1-niche manual demand-validation test.
 *
 * Every logged Short is persisted to `data/published_metrics.json` for audit
 * history and Critic calibration, and ONLY Shorts clearing the retention gate
 * (default: >= 100 views, >= 65% Viewed vs. Swiped, >= 70% Avg View Percentage)
 * are promoted into `data/winners.json` with `verified: true` and `verifiedMetrics`.
 */

import path from 'path';
import type { EngineId, WinnerEntry, WinnerVerifiedMetrics } from '../../src/types.ts';
import { readJsonSafeSync, writeJsonAtomicSync } from '../storage/atomicJson.ts';

export interface RetentionGateConfig {
  minViews: number;
  minViewedVsSwipedPct: number;
  minAvgViewPct: number;
}

export const RETENTION_VALIDATION_GATE: Readonly<RetentionGateConfig> = {
  minViews: 100,
  minViewedVsSwipedPct: 65,
  minAvgViewPct: 70,
};

export interface ManualShortMetricsInput {
  runId?: string;
  engineId?: EngineId;
  title?: string;
  hook: string;
  scriptSnippet?: string;
  criticScore?: number;
  views: number;
  viewedVsSwipedPct: number;
  avgViewPct: number;
  subsGained?: number;
  videoUrl?: string;
  notes?: string;
  source?: WinnerVerifiedMetrics['source'];
  loggedAt?: string;
}

export interface ManualMetricLogRecord {
  runId: string;
  engineId: EngineId;
  topicTitle: string;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  channel: 'youtubeShorts';
  postUrl?: string;
  views: number;
  viewedVsSwipedPct: number;
  avgViewPct: number;
  subsGained: number;
  source: WinnerVerifiedMetrics['source'];
  promotedToWinners: boolean;
  gateReasons: string[];
  notes: string;
  loggedAt: string;
}

export interface RetentionGateVerdict {
  passed: boolean;
  reasons: string[];
  subsPer1kViews: number;
}

export interface RecordManualMetricsOptions {
  winnersPath?: string;
  metricsLogPath?: string;
  gate?: Partial<RetentionGateConfig>;
  dryRun?: boolean;
  maxWinners?: number;
}

export interface RecordManualMetricsResult {
  record: ManualMetricLogRecord;
  verdict: RetentionGateVerdict;
  promoted: boolean;
  updatedExistingWinner: boolean;
  winnerEntry: WinnerEntry | null;
  totalLoggedCount: number;
  totalWinnersCount: number;
  dryRun: boolean;
}

const DEFAULT_MAX_WINNERS = 40;

function normalizeKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function slugifyRunId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return cleaned || 'short';
}

function finiteNonNegative(value: number | undefined, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

/**
 * Evaluates whether a published Short clears the 30-day validation retention bar.
 */
export function evaluateRetentionGate(
  metrics: {
    views: number;
    viewedVsSwipedPct: number;
    avgViewPct: number;
    subsGained?: number;
  },
  gateOverride?: Partial<RetentionGateConfig>
): RetentionGateVerdict {
  const gate: RetentionGateConfig = {
    minViews: gateOverride?.minViews ?? RETENTION_VALIDATION_GATE.minViews,
    minViewedVsSwipedPct:
      gateOverride?.minViewedVsSwipedPct ?? RETENTION_VALIDATION_GATE.minViewedVsSwipedPct,
    minAvgViewPct: gateOverride?.minAvgViewPct ?? RETENTION_VALIDATION_GATE.minAvgViewPct,
  };

  const views = finiteNonNegative(metrics.views);
  const viewedVsSwipedPct = finiteNonNegative(metrics.viewedVsSwipedPct);
  const avgViewPct = finiteNonNegative(metrics.avgViewPct);
  const subsGained = finiteNonNegative(metrics.subsGained);
  const subsPer1kViews = views > 0 ? Number(((subsGained / views) * 1000).toFixed(2)) : 0;

  const reasons: string[] = [];
  if (views < gate.minViews) {
    reasons.push(`views ${views} < min ${gate.minViews}`);
  }
  if (viewedVsSwipedPct < gate.minViewedVsSwipedPct) {
    reasons.push(
      `viewed-vs-swiped ${viewedVsSwipedPct}% < min ${gate.minViewedVsSwipedPct}%`
    );
  }
  if (avgViewPct < gate.minAvgViewPct) {
    reasons.push(`avg-view ${avgViewPct}% < min ${gate.minAvgViewPct}%`);
  }

  return {
    passed: reasons.length === 0,
    reasons,
    subsPer1kViews,
  };
}

/**
 * Logs real YouTube Studio Short metrics to `data/published_metrics.json` and
 * promotes the Short into `data/winners.json` ONLY when it clears the retention gate.
 */
export function recordManualShortMetrics(
  input: ManualShortMetricsInput,
  options: RecordManualMetricsOptions = {}
): RecordManualMetricsResult {
  const hook = String(input.hook ?? '').trim();
  if (!hook) {
    throw new Error('hook is required to record Short metrics.');
  }

  const nowIso = input.loggedAt ?? new Date().toISOString();
  const engineId: EngineId = input.engineId ?? 'satire-commentary';
  const topicTitle = String(input.title ?? '').trim() || hook.slice(0, 90);
  const runId =
    String(input.runId ?? '').trim() ||
    `manual-${slugifyRunId(topicTitle)}-${nowIso.slice(0, 10)}`;
  const scriptSnippet = String(input.scriptSnippet ?? '').trim() || hook;
  const criticScore = Math.max(
    1,
    Math.min(10, Math.round(finiteNonNegative(input.criticScore, 8)))
  );
  const views = Math.round(finiteNonNegative(input.views));
  const viewedVsSwipedPct = Number(finiteNonNegative(input.viewedVsSwipedPct).toFixed(1));
  const avgViewPct = Number(finiteNonNegative(input.avgViewPct).toFixed(1));
  const subsGained = Math.round(finiteNonNegative(input.subsGained));
  const source: WinnerVerifiedMetrics['source'] = input.source ?? 'youtube_studio_manual';
  const videoUrl = String(input.videoUrl ?? '').trim() || undefined;
  const userNotes = String(input.notes ?? '').trim();

  const verdict = evaluateRetentionGate(
    { views, viewedVsSwipedPct, avgViewPct, subsGained },
    options.gate
  );

  const summaryNote = [
    `Verified YouTube Studio metrics: ${views.toLocaleString('en-US')} views`,
    `${viewedVsSwipedPct}% viewed vs swiped`,
    `${avgViewPct}% avg view`,
    `+${subsGained} subs (${verdict.subsPer1kViews}/1k)`,
    userNotes ? `| ${userNotes}` : '',
  ]
    .filter(Boolean)
    .join(', ')
    .replace(', | ', ' | ');

  const record: ManualMetricLogRecord = {
    runId,
    engineId,
    topicTitle,
    hook,
    scriptSnippet: scriptSnippet.slice(0, 360),
    criticScore,
    channel: 'youtubeShorts',
    ...(videoUrl ? { postUrl: videoUrl } : {}),
    views,
    viewedVsSwipedPct,
    avgViewPct,
    subsGained,
    source,
    promotedToWinners: verdict.passed,
    gateReasons: verdict.reasons,
    notes: summaryNote,
    loggedAt: nowIso,
  };

  const winnersPath =
    options.winnersPath ?? path.resolve(process.cwd(), 'data', 'winners.json');
  const metricsLogPath =
    options.metricsLogPath ?? path.resolve(process.cwd(), 'data', 'published_metrics.json');
  const maxWinners = options.maxWinners ?? DEFAULT_MAX_WINNERS;
  const dryRun = Boolean(options.dryRun);

  const existingLogsRaw = readJsonSafeSync<unknown>(metricsLogPath, []);
  const existingLogs: ManualMetricLogRecord[] = Array.isArray(existingLogsRaw)
    ? (existingLogsRaw as ManualMetricLogRecord[])
    : [];

  // Upsert by runId so re-logging updated 48h/7d metrics refreshes the record cleanly
  const logIdx = existingLogs.findIndex((r) => r && r.runId === runId);
  const nextLogs = [...existingLogs];
  if (logIdx >= 0) {
    nextLogs[logIdx] = record;
  } else {
    nextLogs.unshift(record);
  }

  const existingWinnersRaw = readJsonSafeSync<unknown>(winnersPath, []);
  const existingWinners: WinnerEntry[] = Array.isArray(existingWinnersRaw)
    ? (existingWinnersRaw as WinnerEntry[])
    : [];

  let winnerEntry: WinnerEntry | null = null;
  let updatedExistingWinner = false;
  let nextWinners = [...existingWinners];

  if (verdict.passed) {
    const winnerId = `win-manual-${runId}`;
    const normHook = normalizeKey(hook);
    const verifiedMetrics: WinnerVerifiedMetrics = {
      views,
      viewedVsSwipedPct,
      avgViewPct,
      subsGained,
      source,
      ...(videoUrl ? { videoUrl } : {}),
      loggedAt: nowIso,
    };

    winnerEntry = {
      id: winnerId,
      engineId,
      hook,
      scriptSnippet: scriptSnippet.slice(0, 360),
      criticScore,
      notes: summaryNote,
      addedAt: nowIso,
      verified: true,
      verifiedMetrics,
    };

    const existingIdx = nextWinners.findIndex(
      (w) =>
        w &&
        (w.id === winnerId ||
          (w.engineId === engineId && normalizeKey(w.hook) === normHook))
    );
    if (existingIdx >= 0) {
      winnerEntry.id = nextWinners[existingIdx].id;
      nextWinners[existingIdx] = winnerEntry;
      updatedExistingWinner = true;
    } else {
      nextWinners.unshift(winnerEntry);
      nextWinners = nextWinners.slice(0, maxWinners);
    }
  }

  if (!dryRun) {
    writeJsonAtomicSync(metricsLogPath, nextLogs);
    if (verdict.passed) {
      writeJsonAtomicSync(winnersPath, nextWinners);
    }
  }

  return {
    record,
    verdict,
    promoted: verdict.passed,
    updatedExistingWinner,
    winnerEntry,
    totalLoggedCount: nextLogs.length,
    totalWinnersCount: nextWinners.length,
    dryRun,
  };
}

export interface ParsedLogMetricsCliArgs {
  help: boolean;
  dryRun: boolean;
  input: Partial<ManualShortMetricsInput>;
  gate: Partial<RetentionGateConfig>;
  winnersPath?: string;
  metricsLogPath?: string;
}

/**
 * Parses CLI flags for `scripts/log-metrics.ts`.
 * Supports both `--flag=value` and `--flag value` styles.
 */
export function parseLogMetricsArgs(argv: string[]): ParsedLogMetricsCliArgs {
  const result: ParsedLogMetricsCliArgs = {
    help: false,
    dryRun: false,
    input: {
      engineId: 'satire-commentary',
      subsGained: 0,
      criticScore: 8,
    },
    gate: {},
  };

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') {
      result.help = true;
      continue;
    }
    if (raw === '--dry-run') {
      result.dryRun = true;
      continue;
    }

    let key = raw;
    let value: string | undefined;
    const eqIdx = raw.indexOf('=');
    if (eqIdx > 0) {
      key = raw.slice(0, eqIdx);
      value = raw.slice(eqIdx + 1);
    } else if (raw.startsWith('--') && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      value = argv[++i];
    }

    if (value === undefined) continue;

    switch (key) {
      case '--run-id':
        result.input.runId = value;
        break;
      case '--engine':
        result.input.engineId = value as EngineId;
        break;
      case '--title':
        result.input.title = value;
        break;
      case '--hook':
        result.input.hook = value;
        break;
      case '--script':
        result.input.scriptSnippet = value;
        break;
      case '--views':
        result.input.views = Number(value);
        break;
      case '--viewed-pct':
      case '--viewed-vs-swiped':
        result.input.viewedVsSwipedPct = Number(value);
        break;
      case '--avg-view-pct':
        result.input.avgViewPct = Number(value);
        break;
      case '--subs':
      case '--subs-gained':
        result.input.subsGained = Number(value);
        break;
      case '--critic-score':
        result.input.criticScore = Number(value);
        break;
      case '--video-url':
        result.input.videoUrl = value;
        break;
      case '--notes':
        result.input.notes = value;
        break;
      case '--min-views':
        result.gate.minViews = Number(value);
        break;
      case '--min-viewed-pct':
        result.gate.minViewedVsSwipedPct = Number(value);
        break;
      case '--min-avg-view-pct':
        result.gate.minAvgViewPct = Number(value);
        break;
      case '--winners-path':
        result.winnersPath = path.resolve(value);
        break;
      case '--metrics-log-path':
        result.metricsLogPath = path.resolve(value);
        break;
      default:
        break;
    }
  }

  return result;
}
