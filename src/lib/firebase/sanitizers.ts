import { serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase.ts';
import type {
  AgentRejectionLesson,
  AiUsageEntry,
  EngineArtifact,
  EngineId,
  HistoryEntry,
  MusicDistributionState,
  MusicOutreachTarget,
  MusicReleaseRecord,
  OnlinePublicationRecord,
  PipelineRun,
  QualityTier,
  ReviewLogEntry,
  ReviewStatus,
  RoadmapItem,
  StudioConfig,
  StudioState,
  VibeCheckpoint,
  WinnerEntry,
} from '../../types.ts';

export const VALID_ARCHETYPES = new Set<string>([
  'satire-commentary',
  'vintage-comic',
  'trend-jacking',
  'seo-directory',
]);
export const ENGINE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
export const VALID_TIERS = new Set<QualityTier>(['draft', 'standard', 'cinema']);
export const VALID_OUTCOMES = new Set<PipelineRun['status']>(['passed', 'rewritten', 'aborted']);
export const VALID_REVIEW_STATUSES = new Set<ReviewStatus>(['draft', 'needs_review', 'approved', 'locked']);
export const VALID_SCENARIOS = new Set<'conservative' | 'base' | 'breakout'>([
  'conservative',
  'base',
  'breakout',
]);
export const VALID_ROADMAP_STATUSES = new Set<RoadmapItem['status']>([
  'do_now',
  'done',
  'in_progress',
  'paused',
  'planned',
  'parked',
]);

export function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : `id_${Date.now().toString(36)}`;
}

export function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, n));
}

export function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

export function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.slice(0, maxLen);
}

export function nonEmptyStr(val: unknown, maxLen: number, fallback: string): string {
  const s = typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

// Each subcollection create/delete evaluates hasValidParentWorkspace (exists + get = 2 lookups).
// Firestore enforces a hard maximum of 20 rule lookups per multi-document batch, so cap each batch at 8 writes.
export const MAX_WRITES_PER_BATCH = 8;

export async function commitChunkedBatch(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_WRITES_PER_BATCH) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + MAX_WRITES_PER_BATCH);
    for (const applyOp of slice) {
      applyOp(batch);
    }
    await batch.commit();
  }
}

export function validEngineId(val: unknown): EngineId {
  if (typeof val === 'string' && ENGINE_ID_REGEX.test(val.trim())) {
    return val.trim() as EngineId;
  }
  return 'satire-commentary';
}

export function validArchetype(val: unknown): 'satire-commentary' | 'vintage-comic' | 'trend-jacking' | 'seo-directory' {
  return typeof val === 'string' && VALID_ARCHETYPES.has(val)
    ? (val as 'satire-commentary' | 'vintage-comic' | 'trend-jacking' | 'seo-directory')
    : 'satire-commentary';
}

export function validTier(val: unknown): QualityTier {
  return typeof val === 'string' && VALID_TIERS.has(val as QualityTier)
    ? (val as QualityTier)
    : 'standard';
}

export function validOutcome(val: unknown): PipelineRun['status'] {
  return typeof val === 'string' && VALID_OUTCOMES.has(val as PipelineRun['status'])
    ? (val as PipelineRun['status'])
    : 'passed';
}

export function validReviewStatus(val: unknown): ReviewStatus {
  return typeof val === 'string' && VALID_REVIEW_STATUSES.has(val as ReviewStatus)
    ? (val as ReviewStatus)
    : 'draft';
}

export function buildSettingsFields(config: StudioConfig) {
  const subreddits = (Array.isArray(config.subreddits) ? config.subreddits : [])
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .slice(0, 20)
    .map((s) => s.trim().slice(0, 60));

  const scenario = VALID_SCENARIOS.has(config.revenueGoals?.projectionScenario)
    ? config.revenueGoals.projectionScenario
    : 'base';

  const rawCustomEarnings = config.revenueGoals?.customEngineEarnings;
  const customEngineEarnings: Record<string, number> = {};
  if (rawCustomEarnings && typeof rawCustomEarnings === 'object') {
    for (const [key, val] of Object.entries(rawCustomEarnings).slice(0, 20)) {
      const k = key.trim();
      if (ENGINE_ID_REGEX.test(k)) {
        customEngineEarnings[k] = clampNum(val, 0, 10000000, 0);
      }
    }
  }

  const rawStream = config.revenueGoals?.streamAssumptions;
  const streamAssumptions = rawStream
    ? {
        musicMonthlyStreams: clampNum(rawStream.musicMonthlyStreams, 0, 100000000, 22000),
        musicBandcampUnits: clampNum(rawStream.musicBandcampUnits, 0, 100000, 18),
        musicSyncDealsPerYear: clampNum(rawStream.musicSyncDealsPerYear, 0, 200, 2),
        pluginMonthlyUnits: clampNum(rawStream.pluginMonthlyUnits, 0, 100000, 28),
        pluginPriceUsd: clampNum(rawStream.pluginPriceUsd, 0, 5000, 49),
      }
    : undefined;

  const engineOrder = Array.isArray(config.engineOrder)
    ? config.engineOrder
        .filter((id): id is string => typeof id === 'string' && ENGINE_ID_REGEX.test(id.trim()))
        .map((id) => id.trim())
        .slice(0, 30)
    : undefined;

  return {
    killSwitchActive: Boolean(config.killSwitchActive),
    dailyPostCap: clampInt(config.dailyPostCap, 1, 20, 3),
    cronJitterMinutes: clampInt(config.cronJitterMinutes, 0, 60, 18),
    cronIntervalHours: clampInt(config.cronIntervalHours, 1, 48, 6),
    subreddits,
    voiceName: nonEmptyStr(config.voiceName, 80, 'en-US-ChristopherNeural'),
    voiceRate: nonEmptyStr(config.voiceRate, 16, '+8%'),
    defaultQualityTier: validTier(config.defaultQualityTier),
    affiliates: {
      amazonTag: safeStr(config.affiliates?.amazonTag, 80, 'zerorun-20'),
      humblePartnerUrl: safeStr(config.affiliates?.humblePartnerUrl, 300),
      beehiivNewsletterUrl: safeStr(config.affiliates?.beehiivNewsletterUrl, 300),
      printfulStoreUrl: safeStr(config.affiliates?.printfulStoreUrl, 300),
      startupWaitlistUrl: safeStr(config.affiliates?.startupWaitlistUrl, 300),
    },
    revenueGoals: {
      monthlyGoalUsd: clampNum(config.revenueGoals?.monthlyGoalUsd, 0, 10000000, 1500),
      projectionScenario: scenario,
      avgViewsPerPost: clampNum(config.revenueGoals?.avgViewsPerPost, 100, 10000000, 4500),
      blendedRpmUsd: clampNum(config.revenueGoals?.blendedRpmUsd, 0.01, 500, 2.4),
      earningsByEngine: {
        satireCommentary: clampNum(
          config.revenueGoals?.earningsByEngine?.satireCommentary,
          0,
          10000000,
          0
        ),
        vintageComic: clampNum(
          config.revenueGoals?.earningsByEngine?.vintageComic,
          0,
          10000000,
          0
        ),
        trendJacking: clampNum(
          config.revenueGoals?.earningsByEngine?.trendJacking,
          0,
          10000000,
          0
        ),
        seoDirectory: clampNum(
          config.revenueGoals?.earningsByEngine?.seoDirectory,
          0,
          10000000,
          0
        ),
      },
      customEngineEarnings,
      ...(streamAssumptions ? { streamAssumptions } : {}),
    },
    socialAutoPost: {
      masterEnabled: Boolean(config.socialAutoPost?.masterEnabled),
      youtubeShorts: Boolean(config.socialAutoPost?.youtubeShorts),
      xTwitter: Boolean(config.socialAutoPost?.xTwitter),
      threads: Boolean(config.socialAutoPost?.threads),
      tiktok: Boolean(config.socialAutoPost?.tiktok),
      beehiivNewsletter: Boolean(config.socialAutoPost?.beehiivNewsletter),
    },
    aiBudget: {
      dailyCallLimit: clampInt(config.aiBudget?.dailyCallLimit, 1, 500, 40),
      dailyTokenLimit: clampInt(config.aiBudget?.dailyTokenLimit, 5000, 5000000, 250000),
      monthlyHardUsdCeiling: clampNum(config.aiBudget?.monthlyHardUsdCeiling, 0, 1000, 0),
      paidFallbackOnFreeFail: Boolean(config.aiBudget?.paidFallbackOnFreeFail ?? true),
      leanTokenMode: Boolean(config.aiBudget?.leanTokenMode ?? true),
    },
    ...(Array.isArray(config.customEngines)
      ? {
          customEngines: stripUndefinedDeep(
            config.customEngines
              .filter((e) => Boolean(e) && typeof e === 'object' && !Array.isArray(e))
              .slice(0, 20)
          ),
        }
      : {}),
    ...(config.engineOverrides && typeof config.engineOverrides === 'object'
      ? {
          engineOverrides: stripUndefinedDeep(
            Object.fromEntries(Object.entries(config.engineOverrides).slice(0, 10))
          ),
        }
      : {}),
    ...(engineOrder !== undefined ? { engineOrder } : {}),
    ...(Array.isArray(config.hiredAgents)
      ? {
          hiredAgents: stripUndefinedDeep(
            config.hiredAgents
              .filter((a) => Boolean(a) && typeof a === 'object' && !Array.isArray(a))
              .slice(0, 20)
          ),
        }
      : {}),
    ...(Array.isArray(config.rejectedLessons)
      ? {
          rejectedLessons: stripUndefinedDeep(
            config.rejectedLessons
              .filter((l) => Boolean(l) && typeof l === 'object' && !Array.isArray(l))
              .slice(0, 40)
          ),
        }
      : {}),
  };
}

export function buildWinnerCreatePayload(uid: string, winner: WinnerEntry) {
  return {
    ownerId: uid,
    engineId: validEngineId(winner.engineId),
    hook: nonEmptyStr(winner.hook, 500, 'Winning Hook'),
    scriptSnippet: safeStr(winner.scriptSnippet, 2500),
    criticScore: clampInt(winner.criticScore, 1, 10, 8),
    notes: safeStr(winner.notes, 300),
    addedAt: nonEmptyStr(winner.addedAt, 40, new Date().toISOString()),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function sanitizeReviewLog(log: ReviewLogEntry[] | undefined): ReviewLogEntry[] {
  if (!Array.isArray(log)) return [];
  return log.slice(-30).map((entry) =>
    stripUndefinedDeep({
      timestamp: nonEmptyStr(entry.timestamp, 40, new Date().toISOString()),
      action: entry.action,
      ...(entry.fromStatus ? { fromStatus: validReviewStatus(entry.fromStatus) } : {}),
      toStatus: validReviewStatus(entry.toStatus),
      note: safeStr(entry.note, 300),
    })
  );
}

export function sanitizeArtifact(artifact: EngineArtifact): EngineArtifact {
  const cleaned = stripUndefinedDeep(artifact) as unknown as Record<string, unknown>;
  const safeKind = validArchetype(cleaned.kind);
  cleaned.kind = safeKind;
  // Ensure keys().size() <= 20 to honor hardened Firestore rule
  const keys = Object.keys(cleaned);
  if (keys.length > 20) {
    const trimmed: Record<string, unknown> = { kind: safeKind };
    for (const k of keys) {
      if (k === 'kind') continue;
      if (Object.keys(trimmed).length >= 20) break;
      trimmed[k] = cleaned[k];
    }
    return trimmed as unknown as EngineArtifact;
  }
  return cleaned as unknown as EngineArtifact;
}

export function sanitizeAgentSteps(steps: PipelineRun['agentSteps']): PipelineRun['agentSteps'] {
  if (!Array.isArray(steps)) return [];
  return steps.slice(0, 12).map((step) =>
    stripUndefinedDeep({
      agentName: nonEmptyStr(step.agentName, 120, 'Agent'),
      role: safeStr(step.role, 120),
      model: safeStr(step.model, 80),
      latencyMs: clampInt(step.latencyMs, 0, 600000, 0),
      status: step.status,
      summary: safeStr(step.summary, 400),
      outputPayload: step.outputPayload ?? null,
    })
  );
}

export function buildRunCreatePayload(uid: string, run: PipelineRun) {
  const engineId = validEngineId(run.engineId);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    engineId,
    topicTitle: nonEmptyStr(run.topicTitle, 250, 'Untitled Topic'),
    sourceCommunity: nonEmptyStr(run.sourceCommunity, 120, 'studio'),
    topicHash: sanitizeId(run.topicHash || run.id, 64),
    status: validOutcome(run.status),
    finalScore: clampInt(run.finalScore, 0, 10, 8),
    totalLatencyMs: clampInt(run.totalLatencyMs, 0, 600000, 0),
    qualityTier: validTier(run.qualityTier),
    estimatedCostUsd: clampNum(run.estimatedCostUsd, 0, 100, 0),
    reviewStatus: validReviewStatus(run.reviewStatus),
    revision: clampInt(run.revision, 1, 500, 1),
    editedByHuman: Boolean(run.editedByHuman),
    reviewLog: sanitizeReviewLog(run.reviewLog),
    agentSteps: sanitizeAgentSteps(run.agentSteps),
    artifact: sanitizeArtifact(run.artifact),
    runCreatedAt: nonEmptyStr(run.createdAt, 40, new Date().toISOString()),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof run.syntheticVoiceLabel === 'string' && run.syntheticVoiceLabel.trim().length > 0) {
    payload.syntheticVoiceLabel = run.syntheticVoiceLabel.trim().slice(0, 160);
  }
  if (typeof run.archivedAt === 'string' && run.archivedAt.trim().length > 0) {
    payload.archivedAt = run.archivedAt.trim().slice(0, 40);
  }
  if (typeof run.trashedAt === 'string' && run.trashedAt.trim().length > 0) {
    payload.trashedAt = run.trashedAt.trim().slice(0, 40);
  }
  if (typeof run.trashExpiresAt === 'string' && run.trashExpiresAt.trim().length > 0) {
    payload.trashExpiresAt = run.trashExpiresAt.trim().slice(0, 40);
  }
  if (Array.isArray(run.onlinePosts) && run.onlinePosts.length > 0) {
    payload.onlinePosts = stripUndefinedDeep(run.onlinePosts.slice(0, 12));
  }
  return payload;
}

export function buildHistoryCreatePayload(uid: string, entry: HistoryEntry, topicHash: string) {
  return {
    ownerId: uid,
    topicHash,
    title: nonEmptyStr(entry.title, 250, 'Untitled Topic'),
    engineId: validEngineId(entry.engineId),
    status: validOutcome(entry.status),
    loggedAt: nonEmptyStr(entry.loggedAt, 40, new Date().toISOString()),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function buildAiUsageCreatePayload(uid: string, entry: AiUsageEntry) {
  const op =
    entry.operation === 'engine-pipeline' ||
    entry.operation === 'workflow-run' ||
    entry.operation === 'search-ideas'
      ? entry.operation
      : 'engine-pipeline';
  const payload: Record<string, unknown> = {
    ownerId: uid,
    operation: op,
    model: nonEmptyStr(entry.model, 80, 'gemini'),
    qualityTier: validTier(entry.qualityTier),
    inputTokens: clampInt(entry.inputTokens, 0, 10000000, 0),
    outputTokens: clampInt(entry.outputTokens, 0, 10000000, 0),
    totalTokens: clampInt(entry.totalTokens, 0, 20000000, 0),
    latencyMs: clampInt(entry.latencyMs, 0, 600000, 0),
    actualCostUsd: clampNum(entry.actualCostUsd, 0, 100, 0),
    estimatedPaidEquivalentUsd: clampNum(entry.estimatedPaidEquivalentUsd, 0, 100, 0),
    status: entry.status === 'error' ? 'error' : 'ok',
    loggedAt: nonEmptyStr(entry.timestamp, 40, new Date().toISOString()),
    createdAt: serverTimestamp(),
  };
  if (typeof entry.engineId === 'string' && ENGINE_ID_REGEX.test(entry.engineId.trim())) {
    payload.engineId = entry.engineId.trim();
  }
  if (typeof entry.errorMessage === 'string' && entry.errorMessage.trim().length > 0) {
    payload.errorMessage = entry.errorMessage.trim().slice(0, 200);
  }
  return payload;
}

export function isLocalOnlyRoadmapItem(item: RoadmapItem): boolean {
  return Boolean(item.localOnly || item.phase === 'Personal');
}

export function buildRoadmapMutableFields(item: RoadmapItem) {
  const fields: Record<string, unknown> = {
    phase: nonEmptyStr(item.phase, 80, 'Phase 1 · Core $0 Engines'),
    title: nonEmptyStr(item.title, 200, 'Milestone'),
    detail: safeStr(item.detail, 600),
    railOrStack: safeStr(item.railOrStack, 160),
    status: VALID_ROADMAP_STATUSES.has(item.status) ? item.status : 'planned',
  };
  if (typeof item.clientId === 'string' && ENGINE_ID_REGEX.test(item.clientId.trim())) {
    fields.clientId = item.clientId.trim();
  }
  if (typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)) {
    fields.sortOrder = clampInt(item.sortOrder, 0, 500, 0);
  }
  if (typeof item.progressPercent === 'number' && Number.isFinite(item.progressPercent)) {
    fields.progressPercent = clampInt(item.progressPercent, 0, 100, 0);
  }
  if (typeof item.statusSummary === 'string' && item.statusSummary.trim().length > 0) {
    fields.statusSummary = item.statusSummary.trim().slice(0, 500);
  }
  if (Array.isArray(item.statusCompleted) && item.statusCompleted.length > 0) {
    fields.statusCompleted = item.statusCompleted
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 8)
      .map((s) => s.trim().slice(0, 200));
  }
  if (Array.isArray(item.statusRemaining) && item.statusRemaining.length > 0) {
    fields.statusRemaining = item.statusRemaining
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 8)
      .map((s) => s.trim().slice(0, 200));
  }
  if (typeof item.statusNextAction === 'string' && item.statusNextAction.trim().length > 0) {
    fields.statusNextAction = item.statusNextAction.trim().slice(0, 240);
  }
  if (typeof item.statusCheckedAt === 'string' && item.statusCheckedAt.trim().length > 0) {
    fields.statusCheckedAt = item.statusCheckedAt.trim().slice(0, 40);
  }
  if (typeof item.estimatedDuration === 'string' && item.estimatedDuration.trim().length > 0) {
    fields.estimatedDuration = item.estimatedDuration.trim().slice(0, 40);
  }
  if (typeof item.estimatedTokens === 'number' && Number.isFinite(item.estimatedTokens)) {
    fields.estimatedTokens = clampInt(item.estimatedTokens, 0, 5000000, 0);
  }
  if (Array.isArray(item.assignedAgents)) {
    fields.assignedAgents = item.assignedAgents
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 32)
      .map((s) => s.trim().slice(0, 64));
  }
  if (
    item.turnaroundMode === 'standard' ||
    item.turnaroundMode === 'turbo' ||
    item.turnaroundMode === 'blitz'
  ) {
    fields.turnaroundMode = item.turnaroundMode;
  }
  if (item.pausedFromStatus === 'do_now' || item.pausedFromStatus === 'in_progress') {
    fields.pausedFromStatus = item.pausedFromStatus;
  }
  if (typeof item.pausedAt === 'string' && item.pausedAt.trim().length > 0) {
    fields.pausedAt = item.pausedAt.trim().slice(0, 40);
  }
  return fields;
}

export function buildRoadmapCreatePayload(uid: string, item: RoadmapItem) {
  return {
    ownerId: uid,
    ...buildRoadmapMutableFields(item),
    isCustom: Boolean(item.isCustom),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

