import fs from 'fs';
import path from 'path';
import type {
  BuiltInEngineId,
  EngineId,
  HistoryEntry,
  PipelineRun,
  PreDeliveryReport,
  QualityTier,
  StudioConfig,
  TrendCandidate,
  WinnerEntry,
} from '../../src/types.ts';
import {
  evaluatePreDeliveryReport,
  extractEditableFields,
} from '../../src/lib/deliveryValidation.ts';
import { getPacificDateKey } from '../../src/lib/studioQuotaMath.ts';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../storage/atomicJson.ts';

export const ROTATING_CORE_ENGINES: BuiltInEngineId[] = [
  'satire-commentary',
  'vintage-comic',
  'trend-jacking',
  'seo-directory',
];

export type StagedPrivacyStatus = 'private' | 'unlisted';

export interface HeadlessConfigFile {
  killSwitchActive?: boolean;
  dailyPostCap?: number;
  cronJitterMinutes?: number;
  cronIntervalHours?: number;
  subreddits?: string[];
  affiliates?: Partial<StudioConfig['affiliates']>;
  voiceName?: string;
  voiceRate?: string;
  socialAutoPost?: Partial<StudioConfig['socialAutoPost']>;
  rotatingEngines?: BuiltInEngineId[];
  lockedEngine?: BuiltInEngineId;
  nicheAllowKeywords?: string[];
  nicheBlockKeywords?: string[];
}

export interface StagedDeliverable {
  runId: string;
  status: PipelineRun['status'];
  reviewStatus: NonNullable<PipelineRun['reviewStatus']>;
  privacyStatus: StagedPrivacyStatus;
  engineId: EngineId;
  score: number;
  topic: {
    title: string;
    community: string;
    topicHash: string;
    url: string;
    snippet: string;
  };
  title: string;
  hook: string;
  script: string;
  videoPath?: string;
  assPath?: string;
  markdownPath?: string;
  audioMissing?: boolean;
  quarantined?: boolean;
  quarantineReason?: string;
  amazonTag: string;
  validation: Pick<PreDeliveryReport, 'canPublish' | 'blockCount' | 'reviewCount' | 'passCount'>;
}

export interface HeadlessRunOptions {
  engine?: string;
  maxTopics?: number;
  qualityTier?: QualityTier;
  dryRun?: boolean;
  skipRender?: boolean;
  privacyStatus?: StagedPrivacyStatus;
  configPath?: string;
  historyPath?: string;
  winnersPath?: string;
  outputDir?: string;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}

export interface HeadlessRunSummary {
  ok: boolean;
  dryRun: boolean;
  haltReason?: 'kill_switch' | 'daily_cap_reached' | 'no_fresh_topics';
  selectedEngine: EngineId;
  dailyPostCap: number;
  loggedTodayBefore: number;
  remainingQuota: number;
  topicsScouted: number;
  filteredOffNicheCount?: number;
  topicsSelected: number;
  passedCount: number;
  abortedCount: number;
  quarantinedCount?: number;
  stagedDeliverables: StagedDeliverable[];
  quarantinedDeliverables?: StagedDeliverable[];
  plannedTopics?: Array<{ title: string; community: string; topicHash: string }>;
  finishedAt: string;
}

export interface HeadlessPipelineDeps {
  scoutTopics: (params: {
    config: StudioConfig;
    history: HistoryEntry[];
    engineId: EngineId;
  }) => Promise<TrendCandidate[]>;
  executeEngine: (params: {
    engineId: EngineId;
    topicTitle: string;
    topicSnippet: string;
    sourceCommunity: string;
    qualityTier: QualityTier;
    config: StudioConfig;
    winners: WinnerEntry[];
  }) => Promise<PipelineRun>;
  renderVideo?: (params: {
    run: PipelineRun;
    outputDir: string;
    index: number;
  }) => Promise<{
    videoPath?: string;
    assPath?: string;
    audioMissing?: boolean;
    quarantineReason?: string;
  }>;
}

/**
 * Deterministic pre-LLM niche relevance filter.
 * Drops off-niche topics (e.g. math proofs, CVEs, foreign bills) before burning Gemini quota.
 */
export function isTopicRelevantToNiche(
  topic: Pick<TrendCandidate, 'title' | 'snippet' | 'community'>,
  allowKeywords?: string[],
  blockKeywords?: string[]
): { relevant: boolean; reason?: string } {
  const haystack = `${topic.title ?? ''} ${topic.snippet ?? ''} ${topic.community ?? ''}`.toLowerCase();

  const blocks = (blockKeywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean);
  for (const kw of blocks) {
    if (haystack.includes(kw)) {
      return { relevant: false, reason: `blocked_keyword:${kw}` };
    }
  }

  const allows = (allowKeywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (allows.length > 0) {
    const matched = allows.some((kw) => haystack.includes(kw));
    if (!matched) {
      return { relevant: false, reason: 'missing_allow_keyword' };
    }
  }

  return { relevant: true };
}

/** Checks both GitHub/process env `KILL_SWITCH` and `config.killSwitchActive`. */
export function isKillSwitchEngaged(
  config: Pick<HeadlessConfigFile, 'killSwitchActive'>,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return String(env.KILL_SWITCH ?? '').toLowerCase() === 'true' || Boolean(config.killSwitchActive);
}

/** Counts history entries logged on the current Pacific calendar day. */
export function countTodayHistoryEntries(
  history: HistoryEntry[],
  now: Date = new Date()
): number {
  const todayKey = getPacificDateKey(now);
  if (!todayKey) return 0;
  return history.filter((entry) => entry.loggedAt && getPacificDateKey(entry.loggedAt) === todayKey)
    .length;
}

/** Computes how many additional topics may run today without breaching `dailyPostCap`. */
export function computeRemainingDailyQuota(
  history: HistoryEntry[],
  dailyPostCap: number,
  requestedMax: number,
  now: Date = new Date()
): { loggedToday: number; remainingCap: number; allowedThisRun: number } {
  const safeCap = Math.max(0, Math.floor(Number.isFinite(dailyPostCap) ? dailyPostCap : 3));
  const safeRequested = Math.max(1, Math.floor(Number.isFinite(requestedMax) ? requestedMax : 1));
  const loggedToday = countTodayHistoryEntries(history, now);
  const remainingCap = Math.max(0, safeCap - loggedToday);
  return {
    loggedToday,
    remainingCap,
    allowedThisRun: Math.min(safeRequested, remainingCap),
  };
}

/**
 * Selects the engine for a headless run:
 * - Explicit engine ID (anything other than empty/`'auto'`) is honored directly.
 * - `'auto'` rotates fairly across `engines` by picking the next engine after the most
 *   recent entry in `history` (or the least-recently-used engine if not yet run).
 */
export function selectNextEngine(
  requestedEngine: string | undefined,
  history: HistoryEntry[],
  engines: BuiltInEngineId[] = ROTATING_CORE_ENGINES
): EngineId {
  const pool = engines.length > 0 ? engines : ROTATING_CORE_ENGINES;
  const trimmed = (requestedEngine ?? '').trim();
  if (trimmed && trimmed.toLowerCase() !== 'auto') {
    return trimmed as EngineId;
  }

  // Prefer any engine from the rotation pool that has never been run yet
  const seen = new Set(history.map((h) => h.engineId));
  const unseen = pool.find((eng) => !seen.has(eng));
  if (unseen) return unseen;

  // Otherwise advance round-robin from the most recent entry in the pool
  const latestPoolEntry = history.find((h) => (pool as string[]).includes(h.engineId));
  if (!latestPoolEntry) return pool[0];
  const idx = pool.indexOf(latestPoolEntry.engineId as BuiltInEngineId);
  return pool[(idx + 1) % pool.length];
}

/** Normalizes a partial `config/engine_config.json` into a full `StudioConfig`. */
export function buildStudioConfigFromFile(raw: HeadlessConfigFile): StudioConfig {
  return {
    killSwitchActive: Boolean(raw.killSwitchActive),
    dailyPostCap: typeof raw.dailyPostCap === 'number' && raw.dailyPostCap >= 0 ? raw.dailyPostCap : 3,
    cronJitterMinutes: raw.cronJitterMinutes ?? 18,
    cronIntervalHours: raw.cronIntervalHours ?? 6,
    subreddits:
      Array.isArray(raw.subreddits) && raw.subreddits.length > 0
        ? raw.subreddits
        : ['GTA6', 'gaming', 'nvidia', 'todayilearned'],
    affiliates: {
      amazonTag: raw.affiliates?.amazonTag ?? 'zerorun-20',
      humblePartnerUrl: raw.affiliates?.humblePartnerUrl ?? '',
      beehiivNewsletterUrl: raw.affiliates?.beehiivNewsletterUrl ?? '',
      printfulStoreUrl: raw.affiliates?.printfulStoreUrl ?? '',
      startupWaitlistUrl: raw.affiliates?.startupWaitlistUrl ?? '',
    },
    voiceName: raw.voiceName ?? 'en-US-ChristopherNeural',
    voiceRate: raw.voiceRate ?? '+8%',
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
      masterEnabled: Boolean(raw.socialAutoPost?.masterEnabled),
      youtubeShorts: Boolean(raw.socialAutoPost?.youtubeShorts),
      xTwitter: Boolean(raw.socialAutoPost?.xTwitter),
      threads: Boolean(raw.socialAutoPost?.threads),
      tiktok: Boolean(raw.socialAutoPost?.tiktok),
      beehiivNewsletter: Boolean(raw.socialAutoPost?.beehiivNewsletter),
    },
    roadmapItems: [],
  };
}

function safeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'guide'
  );
}

/** Sanitizes headless staging privacy so unattended runs never default to `public`. */
export function resolveStagedPrivacy(requested?: string): StagedPrivacyStatus {
  return requested === 'private' ? 'private' : 'unlisted';
}

export async function runHeadlessPipeline(
  opts: HeadlessRunOptions,
  deps: HeadlessPipelineDeps
): Promise<HeadlessRunSummary> {
  const now = opts.now ?? new Date();
  const env = opts.env ?? process.env;
  const configPath = opts.configPath ?? path.resolve(process.cwd(), 'config/engine_config.json');
  const historyPath = opts.historyPath ?? path.resolve(process.cwd(), 'data/history.json');
  const winnersPath = opts.winnersPath ?? path.resolve(process.cwd(), 'data/winners.json');
  const outputDir = opts.outputDir ?? path.resolve(process.cwd(), 'output');

  const rawCfg = readJsonSafeSync<HeadlessConfigFile>(configPath, {});
  const config = buildStudioConfigFromFile(rawCfg);
  const history = readJsonSafeSync<HistoryEntry[]>(historyPath, []);
  const winners = readJsonSafeSync<WinnerEntry[]>(winnersPath, []);

  const requestedEngine = opts.engine ?? rawCfg.lockedEngine;
  const selectedEngine = selectNextEngine(requestedEngine, history, rawCfg.rotatingEngines);
  const quota = computeRemainingDailyQuota(
    history,
    config.dailyPostCap,
    opts.maxTopics ?? 1,
    now
  );

  const finalize = (summary: HeadlessRunSummary): HeadlessRunSummary => {
    if (!opts.dryRun) {
      ensureDirSync(outputDir);
      writeJsonAtomicSync(path.join(outputDir, 'ready_to_render.json'), summary.stagedDeliverables);
      if ((summary.quarantinedDeliverables?.length ?? 0) > 0) {
        writeJsonAtomicSync(
          path.join(outputDir, 'quarantined_runs.json'),
          summary.quarantinedDeliverables
        );
      }
      writeJsonAtomicSync(path.join(outputDir, 'headless-summary.json'), summary);
    }
    return summary;
  };

  if (isKillSwitchEngaged(config, env)) {
    return finalize({
      ok: true,
      dryRun: Boolean(opts.dryRun),
      haltReason: 'kill_switch',
      selectedEngine,
      dailyPostCap: config.dailyPostCap,
      loggedTodayBefore: quota.loggedToday,
      remainingQuota: quota.remainingCap,
      topicsScouted: 0,
      filteredOffNicheCount: 0,
      topicsSelected: 0,
      passedCount: 0,
      abortedCount: 0,
      quarantinedCount: 0,
      stagedDeliverables: [],
      quarantinedDeliverables: [],
      finishedAt: now.toISOString(),
    });
  }

  if (quota.allowedThisRun <= 0) {
    return finalize({
      ok: true,
      dryRun: Boolean(opts.dryRun),
      haltReason: 'daily_cap_reached',
      selectedEngine,
      dailyPostCap: config.dailyPostCap,
      loggedTodayBefore: quota.loggedToday,
      remainingQuota: 0,
      topicsScouted: 0,
      filteredOffNicheCount: 0,
      topicsSelected: 0,
      passedCount: 0,
      abortedCount: 0,
      quarantinedCount: 0,
      stagedDeliverables: [],
      quarantinedDeliverables: [],
      finishedAt: now.toISOString(),
    });
  }

  const scouted = await deps.scoutTopics({ config, history, engineId: selectedEngine });
  const seenHashes = new Set<string>();
  const freshTopics: TrendCandidate[] = [];
  let filteredOffNicheCount = 0;

  for (const item of [...scouted].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))) {
    if (item.isDuplicate || seenHashes.has(item.topicHash)) continue;
    const relevance = isTopicRelevantToNiche(
      item,
      rawCfg.nicheAllowKeywords,
      rawCfg.nicheBlockKeywords
    );
    if (!relevance.relevant) {
      filteredOffNicheCount += 1;
      continue;
    }
    seenHashes.add(item.topicHash);
    freshTopics.push(item);
    if (freshTopics.length >= quota.allowedThisRun) break;
  }

  if (freshTopics.length === 0) {
    return finalize({
      ok: true,
      dryRun: Boolean(opts.dryRun),
      haltReason: 'no_fresh_topics',
      selectedEngine,
      dailyPostCap: config.dailyPostCap,
      loggedTodayBefore: quota.loggedToday,
      remainingQuota: quota.remainingCap,
      topicsScouted: scouted.length,
      filteredOffNicheCount,
      topicsSelected: 0,
      passedCount: 0,
      abortedCount: 0,
      quarantinedCount: 0,
      stagedDeliverables: [],
      quarantinedDeliverables: [],
      finishedAt: now.toISOString(),
    });
  }

  if (opts.dryRun) {
    return {
      ok: true,
      dryRun: true,
      selectedEngine,
      dailyPostCap: config.dailyPostCap,
      loggedTodayBefore: quota.loggedToday,
      remainingQuota: quota.remainingCap,
      topicsScouted: scouted.length,
      filteredOffNicheCount,
      topicsSelected: freshTopics.length,
      passedCount: 0,
      abortedCount: 0,
      quarantinedCount: 0,
      stagedDeliverables: [],
      quarantinedDeliverables: [],
      plannedTopics: freshTopics.map((t) => ({
        title: t.title,
        community: t.community,
        topicHash: t.topicHash,
      })),
      finishedAt: now.toISOString(),
    };
  }

  const privacyStatus = resolveStagedPrivacy(opts.privacyStatus);
  const qualityTier: QualityTier = opts.qualityTier ?? 'standard';
  const updatedHistory: HistoryEntry[] = [...history];
  const stagedDeliverables: StagedDeliverable[] = [];
  const quarantinedDeliverables: StagedDeliverable[] = [];
  let passedCount = 0;
  let abortedCount = 0;

  ensureDirSync(outputDir);

  for (let i = 0; i < freshTopics.length; i++) {
    if (isKillSwitchEngaged(config, env)) break;
    const topic = freshTopics[i];

    const run = await deps.executeEngine({
      engineId: selectedEngine,
      topicTitle: topic.title,
      topicSnippet: topic.snippet,
      sourceCommunity: topic.community,
      qualityTier,
      config,
      winners,
    });

    updatedHistory.unshift({
      topicHash: topic.topicHash,
      title: topic.title,
      engineId: selectedEngine,
      status: run.status,
      loggedAt: now.toISOString(),
    });

    if (run.status === 'aborted') {
      abortedCount += 1;
      continue;
    }
    passedCount += 1;

    const editable = extractEditableFields(run);
    const validation = evaluatePreDeliveryReport({
      run,
      config,
      history: updatedHistory,
      requireConnectedGate: false,
    });

    let markdownPath: string | undefined;
    if (run.artifact.kind === 'seo-directory') {
      const slug = safeSlug(run.artifact.slug || topic.topicHash);
      markdownPath = path.join(outputDir, `${slug}.md`);
      fs.writeFileSync(markdownPath, run.artifact.markdownContent || editable.body, 'utf-8');
    }

    let videoPath: string | undefined;
    let assPath: string | undefined;
    let audioMissing = false;
    let quarantineReason: string | undefined;
    const isVideoEngine =
      run.artifact.kind === 'satire-commentary' || run.artifact.kind === 'vintage-comic';
    if (isVideoEngine && !opts.skipRender && deps.renderVideo) {
      const media = await deps.renderVideo({ run, outputDir, index: i });
      videoPath = media.videoPath;
      assPath = media.assPath;
      audioMissing = Boolean(media.audioMissing);
      quarantineReason = media.quarantineReason;
    }

    const deliverable: StagedDeliverable = {
      runId: run.id,
      status: run.status,
      reviewStatus: run.reviewStatus ?? 'needs_review',
      privacyStatus,
      engineId: selectedEngine,
      score: run.finalScore,
      topic: {
        title: topic.title,
        community: topic.community,
        topicHash: topic.topicHash,
        url: topic.url,
        snippet: topic.snippet,
      },
      title: editable.title,
      hook: editable.hook,
      script: editable.body,
      videoPath,
      assPath,
      markdownPath,
      ...(audioMissing
        ? {
            audioMissing: true,
            quarantined: true,
            quarantineReason: quarantineReason ?? 'Audio synthesis failed (TTS missing).',
          }
        : {}),
      amazonTag: config.affiliates.amazonTag,
      validation: {
        canPublish: audioMissing ? false : validation.canPublish,
        blockCount: validation.blockCount + (audioMissing ? 1 : 0),
        reviewCount: validation.reviewCount,
        passCount: validation.passCount,
      },
    };

    if (audioMissing) {
      quarantinedDeliverables.push(deliverable);
    } else {
      stagedDeliverables.push(deliverable);
    }
  }

  writeJsonAtomicSync(historyPath, updatedHistory.slice(0, 200));

  return finalize({
    ok: true,
    dryRun: false,
    selectedEngine,
    dailyPostCap: config.dailyPostCap,
    loggedTodayBefore: quota.loggedToday,
    remainingQuota: Math.max(0, quota.remainingCap - (passedCount + abortedCount)),
    topicsScouted: scouted.length,
    filteredOffNicheCount,
    topicsSelected: freshTopics.length,
    passedCount,
    abortedCount,
    quarantinedCount: quarantinedDeliverables.length,
    stagedDeliverables,
    quarantinedDeliverables,
    finishedAt: now.toISOString(),
  });
}
