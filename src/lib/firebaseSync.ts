import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import { mergeCoreClientEngines } from './engineRegistry.ts';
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
} from '../types.ts';

const VALID_ARCHETYPES = new Set<string>([
  'satire-commentary',
  'vintage-comic',
  'trend-jacking',
  'seo-directory',
]);
const ENGINE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_TIERS = new Set<QualityTier>(['draft', 'standard', 'cinema']);
const VALID_OUTCOMES = new Set<PipelineRun['status']>(['passed', 'rewritten', 'aborted']);
const VALID_REVIEW_STATUSES = new Set<ReviewStatus>(['draft', 'needs_review', 'approved', 'locked']);
const VALID_SCENARIOS = new Set<'conservative' | 'base' | 'breakout'>([
  'conservative',
  'base',
  'breakout',
]);
const VALID_ROADMAP_STATUSES = new Set<RoadmapItem['status']>([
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

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, n));
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.slice(0, maxLen);
}

function nonEmptyStr(val: unknown, maxLen: number, fallback: string): string {
  const s = typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

function stripUndefinedDeep<T>(value: T): T {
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
const MAX_WRITES_PER_BATCH = 8;

async function commitChunkedBatch(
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

function validEngineId(val: unknown): EngineId {
  if (typeof val === 'string' && ENGINE_ID_REGEX.test(val.trim())) {
    return val.trim() as EngineId;
  }
  return 'satire-commentary';
}

function validArchetype(val: unknown): 'satire-commentary' | 'vintage-comic' | 'trend-jacking' | 'seo-directory' {
  return typeof val === 'string' && VALID_ARCHETYPES.has(val)
    ? (val as 'satire-commentary' | 'vintage-comic' | 'trend-jacking' | 'seo-directory')
    : 'satire-commentary';
}

function validTier(val: unknown): QualityTier {
  return typeof val === 'string' && VALID_TIERS.has(val as QualityTier)
    ? (val as QualityTier)
    : 'standard';
}

function validOutcome(val: unknown): PipelineRun['status'] {
  return typeof val === 'string' && VALID_OUTCOMES.has(val as PipelineRun['status'])
    ? (val as PipelineRun['status'])
    : 'passed';
}

function validReviewStatus(val: unknown): ReviewStatus {
  return typeof val === 'string' && VALID_REVIEW_STATUSES.has(val as ReviewStatus)
    ? (val as ReviewStatus)
    : 'draft';
}

function buildSettingsFields(config: StudioConfig) {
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

function buildWinnerCreatePayload(uid: string, winner: WinnerEntry) {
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

function sanitizeReviewLog(log: ReviewLogEntry[] | undefined): ReviewLogEntry[] {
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

function sanitizeArtifact(artifact: EngineArtifact): EngineArtifact {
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

function sanitizeAgentSteps(steps: PipelineRun['agentSteps']): PipelineRun['agentSteps'] {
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

function buildRunCreatePayload(uid: string, run: PipelineRun) {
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

function buildHistoryCreatePayload(uid: string, entry: HistoryEntry, topicHash: string) {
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

function buildAiUsageCreatePayload(uid: string, entry: AiUsageEntry) {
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

function isLocalOnlyRoadmapItem(item: RoadmapItem): boolean {
  return Boolean(item.localOnly || item.phase === 'Personal');
}

function buildRoadmapMutableFields(item: RoadmapItem) {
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

function buildRoadmapCreatePayload(uid: string, item: RoadmapItem) {
  return {
    ownerId: uid,
    ...buildRoadmapMutableFields(item),
    isCustom: Boolean(item.isCustom),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Ensures /users/{uid} exists before any subcollection write (required by hasValidParentWorkspace).
 */
export async function ensureUserWorkspace(
  user: User,
  options?: { forceReset?: boolean }
): Promise<void> {
  const uid = user.uid;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const displayName = nonEmptyStr(
    user.displayName || user.email?.split('@')[0] || 'Creator',
    120,
    'Creator'
  );

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        displayName,
        role: 'creator',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      if (
        options?.forceReset ||
        existingData?.ownerId !== uid ||
        existingData?.role !== 'creator' ||
        !existingData?.createdAt
      ) {
        await deleteDoc(ref);
        await setDoc(ref, {
          ownerId: uid,
          displayName,
          role: 'creator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (existingData.displayName !== displayName) {
        await updateDoc(ref, {
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Loads the user's cloud studio state using bounded, owner-filtered one-time queries.
 * On first login (no settings/main doc yet), seeds the cloud workspace once from fallbackState.
 */
export async function loadCloudStudioState(
  uid: string,
  fallbackState: StudioState
): Promise<{ state: StudioState; seededCloud: boolean }> {
  const settingsPath = `users/${uid}/settings/main`;
  const settingsRef = doc(db, 'users', uid, 'settings', 'main');

  let settingsSnap;
  try {
    settingsSnap = await getDoc(settingsRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, settingsPath);
  }

  if (!settingsSnap.exists()) {
    // One-time cloud workspace bootstrap from current studio state.
    // 1) Create settings/main first as a standalone write so rule lookup budgets and error paths stay isolated.
    const settingsPayload = {
      ownerId: uid,
      ...buildSettingsFields(fallbackState.config),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      if (auth.currentUser && auth.currentUser.uid === uid) {
        await ensureUserWorkspace(auth.currentUser);
      }
      try {
        await setDoc(settingsRef, settingsPayload);
      } catch (firstErr) {
        console.warn('Primary settings/main create failed; retrying with core payload:', firstErr);
        if (auth.currentUser && auth.currentUser.uid === uid) {
          await ensureUserWorkspace(auth.currentUser, { forceReset: true });
        }
        await setDoc(settingsRef, {
          ownerId: uid,
          killSwitchActive: Boolean(fallbackState.config.killSwitchActive),
          dailyPostCap: clampInt(fallbackState.config.dailyPostCap, 1, 20, 3),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, settingsPath);
    }

    // 2) Seed subcollections in small chunked batches (<= 8 writes per batch) to stay under
    //    Firestore's 20 security-rule get()/exists() calls per multi-document batch limit.
    const seedGroups: Array<{
      path: string;
      ops: Array<(batch: ReturnType<typeof writeBatch>) => void>;
    }> = [
      {
        path: `users/${uid}/roadmapItems`,
        ops: (fallbackState.config.roadmapItems ?? [])
          .filter((i) => !isLocalOnlyRoadmapItem(i))
          .slice(0, 15)
          .map((item) => {
            const itemId = sanitizeId(item.id);
            const payload = buildRoadmapCreatePayload(uid, item);
            return (batch) =>
              batch.set(doc(db, 'users', uid, 'roadmapItems', itemId), payload);
          }),
      },
      {
        path: `users/${uid}/winners`,
        ops: (fallbackState.winners ?? []).slice(0, 10).map((winner) => {
          const wId = sanitizeId(winner.id);
          const payload = buildWinnerCreatePayload(uid, winner);
          return (batch) => batch.set(doc(db, 'users', uid, 'winners', wId), payload);
        }),
      },
      {
        path: `users/${uid}/runs`,
        ops: (fallbackState.runs ?? []).slice(0, 10).map((run) => {
          const rId = sanitizeId(run.id);
          const payload = buildRunCreatePayload(uid, run);
          return (batch) => batch.set(doc(db, 'users', uid, 'runs', rId), payload);
        }),
      },
      {
        path: `users/${uid}/history`,
        ops: (fallbackState.history ?? []).slice(0, 20).map((h) => {
          const hId = sanitizeId(h.topicHash, 64);
          const payload = buildHistoryCreatePayload(uid, h, hId);
          return (batch) => batch.set(doc(db, 'users', uid, 'history', hId), payload);
        }),
      },
      {
        path: `users/${uid}/aiUsage`,
        ops: (fallbackState.aiUsageLog ?? []).slice(0, 25).map((u) => {
          const uId = sanitizeId(u.id);
          const payload = buildAiUsageCreatePayload(uid, u);
          return (batch) => batch.set(doc(db, 'users', uid, 'aiUsage', uId), payload);
        }),
      },
    ];

    for (const group of seedGroups) {
      if (group.ops.length === 0) continue;
      try {
        await commitChunkedBatch(group.ops);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, group.path);
      }
    }

    return { state: fallbackState, seededCloud: true };
  }

  // Fetch subcollections in parallel with strict ownerId filters & bounded limits
  const winnersPath = `users/${uid}/winners`;
  const runsPath = `users/${uid}/runs`;
  const historyPath = `users/${uid}/history`;
  const aiUsagePath = `users/${uid}/aiUsage`;
  const roadmapPath = `users/${uid}/roadmapItems`;

  const [winnersSnap, runsSnap, historySnap, aiUsageSnap, roadmapSnap] = await Promise.all([
    getDocs(
      query(collection(db, 'users', uid, 'winners'), where('ownerId', '==', uid), limit(50))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, winnersPath)),
    getDocs(
      query(collection(db, 'users', uid, 'runs'), where('ownerId', '==', uid), limit(50))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, runsPath)),
    getDocs(
      query(collection(db, 'users', uid, 'history'), where('ownerId', '==', uid), limit(100))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, historyPath)),
    getDocs(
      query(collection(db, 'users', uid, 'aiUsage'), where('ownerId', '==', uid), limit(100))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, aiUsagePath)),
    getDocs(
      query(collection(db, 'users', uid, 'roadmapItems'), where('ownerId', '==', uid), limit(50))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, roadmapPath)),
  ]);

  const s = settingsSnap.data();

  const roadmapItems: RoadmapItem[] = roadmapSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        phase: data.phase as RoadmapItem['phase'],
        title: String(data.title ?? ''),
        detail: String(data.detail ?? ''),
        railOrStack: String(data.railOrStack ?? ''),
        status: (data.status as RoadmapItem['status']) ?? 'planned',
        isCustom: Boolean(data.isCustom),
        ...(typeof data.clientId === 'string' && data.clientId.trim().length > 0
          ? { clientId: data.clientId.trim() }
          : {}),
        ...(typeof data.sortOrder === 'number' ? { sortOrder: data.sortOrder } : {}),
        ...(typeof data.progressPercent === 'number'
          ? { progressPercent: data.progressPercent }
          : {}),
        ...(typeof data.statusSummary === 'string'
          ? { statusSummary: data.statusSummary }
          : {}),
        ...(Array.isArray(data.statusCompleted)
          ? { statusCompleted: data.statusCompleted as string[] }
          : {}),
        ...(Array.isArray(data.statusRemaining)
          ? { statusRemaining: data.statusRemaining as string[] }
          : {}),
        ...(typeof data.statusNextAction === 'string'
          ? { statusNextAction: data.statusNextAction }
          : {}),
        ...(typeof data.statusCheckedAt === 'string'
          ? { statusCheckedAt: data.statusCheckedAt }
          : {}),
        ...(typeof data.estimatedDuration === 'string'
          ? { estimatedDuration: data.estimatedDuration }
          : {}),
        ...(typeof data.estimatedTokens === 'number'
          ? { estimatedTokens: data.estimatedTokens }
          : {}),
        ...(Array.isArray(data.assignedAgents)
          ? { assignedAgents: data.assignedAgents as string[] }
          : {}),
        ...(data.turnaroundMode === 'standard' ||
        data.turnaroundMode === 'turbo' ||
        data.turnaroundMode === 'blitz'
          ? { turnaroundMode: data.turnaroundMode }
          : {}),
        ...(data.pausedFromStatus === 'do_now' || data.pausedFromStatus === 'in_progress'
          ? { pausedFromStatus: data.pausedFromStatus }
          : {}),
        ...(typeof data.pausedAt === 'string' ? { pausedAt: data.pausedAt } : {}),
      };
    })
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

  const winners: WinnerEntry[] = winnersSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        engineId: validEngineId(data.engineId),
        hook: String(data.hook ?? ''),
        scriptSnippet: String(data.scriptSnippet ?? ''),
        criticScore: Number(data.criticScore ?? 8),
        notes: String(data.notes ?? ''),
        addedAt: String(data.addedAt ?? ''),
      };
    })
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));

  const runs: PipelineRun[] = runsSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        engineId: validEngineId(data.engineId),
        topicTitle: String(data.topicTitle ?? ''),
        sourceCommunity: String(data.sourceCommunity ?? ''),
        topicHash: String(data.topicHash ?? d.id),
        status: validOutcome(data.status),
        finalScore: Number(data.finalScore ?? 0),
        totalLatencyMs: Number(data.totalLatencyMs ?? 0),
        qualityTier: validTier(data.qualityTier),
        estimatedCostUsd: Number(data.estimatedCostUsd ?? 0),
        reviewStatus: validReviewStatus(data.reviewStatus),
        revision: Number(data.revision ?? 1),
        editedByHuman: Boolean(data.editedByHuman),
        ...(typeof data.syntheticVoiceLabel === 'string'
          ? { syntheticVoiceLabel: data.syntheticVoiceLabel }
          : {}),
        ...(typeof data.archivedAt === 'string' ? { archivedAt: data.archivedAt } : {}),
        ...(typeof data.trashedAt === 'string' ? { trashedAt: data.trashedAt } : {}),
        ...(typeof data.trashExpiresAt === 'string'
          ? { trashExpiresAt: data.trashExpiresAt }
          : {}),
        ...(Array.isArray(data.onlinePosts)
          ? { onlinePosts: data.onlinePosts as OnlinePublicationRecord[] }
          : {}),
        reviewLog: Array.isArray(data.reviewLog) ? (data.reviewLog as ReviewLogEntry[]) : [],
        agentSteps: Array.isArray(data.agentSteps)
          ? (data.agentSteps as PipelineRun['agentSteps'])
          : [],
        artifact: data.artifact as EngineArtifact,
        createdAt: String(data.runCreatedAt ?? ''),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const history: HistoryEntry[] = historySnap.docs
    .map((d) => {
      const data = d.data();
      return {
        topicHash: String(data.topicHash ?? d.id),
        title: String(data.title ?? ''),
        engineId: validEngineId(data.engineId),
        status: validOutcome(data.status),
        loggedAt: String(data.loggedAt ?? ''),
      };
    })
    .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

  const aiUsageLog: AiUsageEntry[] = aiUsageSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        timestamp: String(data.loggedAt ?? ''),
        operation: data.operation as AiUsageEntry['operation'],
        ...(data.engineId ? { engineId: validEngineId(data.engineId) } : {}),
        model: String(data.model ?? ''),
        qualityTier: validTier(data.qualityTier),
        inputTokens: Number(data.inputTokens ?? 0),
        outputTokens: Number(data.outputTokens ?? 0),
        totalTokens: Number(data.totalTokens ?? 0),
        latencyMs: Number(data.latencyMs ?? 0),
        actualCostUsd: Number(data.actualCostUsd ?? 0),
        estimatedPaidEquivalentUsd: Number(data.estimatedPaidEquivalentUsd ?? 0),
        status: (data.status === 'error' ? 'error' : 'ok') as AiUsageEntry['status'],
        ...(typeof data.errorMessage === 'string' ? { errorMessage: data.errorMessage } : {}),
      };
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const fallbackRoadmap = fallbackState.config.roadmapItems ?? [];
  const fallbackById = new Map(fallbackRoadmap.map((i) => [i.id, i]));
  const needsNarrateCueCloudSync =
    roadmapItems.length > 0 &&
    !roadmapItems.some((i) => i.id === 'rm-v0-nc') &&
    fallbackById.has('rm-v0-nc');

  const mergedRoadmapItems: RoadmapItem[] = (() => {
    if (roadmapItems.length === 0) return fallbackRoadmap;
    const upgraded = roadmapItems.map((item) => {
      if (
        needsNarrateCueCloudSync &&
        item.status !== 'done' &&
        (item.id === 'rm-v1' || item.id === 'rm-v3' || item.id === 'rm-v4')
      ) {
        const fb = fallbackById.get(item.id);
        if (fb) {
          return {
            ...item,
            detail: fb.detail,
            railOrStack: fb.railOrStack,
            progressPercent: Math.max(
              typeof item.progressPercent === 'number' ? item.progressPercent : 0,
              fb.progressPercent ?? 0
            ),
            estimatedDuration: fb.estimatedDuration,
            estimatedTokens: fb.estimatedTokens,
            statusSummary: fb.statusSummary,
            statusCompleted: fb.statusCompleted,
            statusRemaining: fb.statusRemaining,
            statusNextAction: fb.statusNextAction,
            statusCheckedAt: fb.statusCheckedAt,
          };
        }
      }
      return item;
    });
    const existingIds = new Set(upgraded.map((i) => i.id));
    const missing = fallbackRoadmap.filter((d) => !existingIds.has(d.id));
    if (missing.length === 0) return upgraded;
    const ncShipped = missing.filter((d) => d.id === 'rm-v0-nc');
    const otherMissing = missing.filter((d) => d.id !== 'rm-v0-nc');
    return [...ncShipped, ...upgraded, ...otherMissing];
  })();

  const mergedConfig: StudioConfig = {
    killSwitchActive: Boolean(s.killSwitchActive),
    dailyPostCap: Number(s.dailyPostCap ?? 3),
    cronJitterMinutes: Number(s.cronJitterMinutes ?? 18),
    cronIntervalHours: Number(s.cronIntervalHours ?? 6),
    subreddits: Array.isArray(s.subreddits) ? (s.subreddits as string[]) : fallbackState.config.subreddits,
    voiceName: String(s.voiceName ?? fallbackState.config.voiceName),
    voiceRate: String(s.voiceRate ?? fallbackState.config.voiceRate),
    defaultQualityTier: validTier(s.defaultQualityTier),
    affiliates: (s.affiliates as StudioConfig['affiliates']) ?? fallbackState.config.affiliates,
    revenueGoals: {
      ...fallbackState.config.revenueGoals,
      ...((s.revenueGoals as Partial<StudioConfig['revenueGoals']>) ?? {}),
      earningsByEngine: {
        ...fallbackState.config.revenueGoals.earningsByEngine,
        ...(((s.revenueGoals as Partial<StudioConfig['revenueGoals']>)?.earningsByEngine) ?? {}),
      },
      customEngineEarnings: {
        ...(fallbackState.config.revenueGoals.customEngineEarnings ?? {}),
        ...(((s.revenueGoals as Partial<StudioConfig['revenueGoals']>)?.customEngineEarnings) ?? {}),
      },
      ...(fallbackState.config.revenueGoals.streamAssumptions ||
      (s.revenueGoals as Partial<StudioConfig['revenueGoals']>)?.streamAssumptions
        ? {
            streamAssumptions: {
              ...(fallbackState.config.revenueGoals.streamAssumptions ?? {
                musicMonthlyStreams: 22000,
                musicBandcampUnits: 18,
                musicSyncDealsPerYear: 2,
                pluginMonthlyUnits: 28,
                pluginPriceUsd: 49,
              }),
              ...(((s.revenueGoals as Partial<StudioConfig['revenueGoals']>)?.streamAssumptions) ??
                {}),
            },
          }
        : {}),
    },
    socialAutoPost:
      (s.socialAutoPost as StudioConfig['socialAutoPost']) ?? fallbackState.config.socialAutoPost,
    aiBudget: {
      dailyCallLimit:
        (s.aiBudget as Partial<NonNullable<StudioConfig['aiBudget']>> | undefined)
          ?.dailyCallLimit ??
        fallbackState.config.aiBudget?.dailyCallLimit ??
        40,
      dailyTokenLimit:
        (s.aiBudget as Partial<NonNullable<StudioConfig['aiBudget']>> | undefined)
          ?.dailyTokenLimit ??
        fallbackState.config.aiBudget?.dailyTokenLimit ??
        250000,
      monthlyHardUsdCeiling:
        (s.aiBudget as Partial<NonNullable<StudioConfig['aiBudget']>> | undefined)
          ?.monthlyHardUsdCeiling ??
        fallbackState.config.aiBudget?.monthlyHardUsdCeiling ??
        0,
      paidFallbackOnFreeFail:
        (s.aiBudget as Partial<NonNullable<StudioConfig['aiBudget']>> | undefined)
          ?.paidFallbackOnFreeFail ??
        fallbackState.config.aiBudget?.paidFallbackOnFreeFail ??
        true,
      leanTokenMode:
        typeof (s.aiBudget as Partial<NonNullable<StudioConfig['aiBudget']>> | undefined)
          ?.leanTokenMode === 'boolean'
          ? Boolean(
              (s.aiBudget as Partial<NonNullable<StudioConfig['aiBudget']>>).leanTokenMode
            )
          : fallbackState.config.aiBudget?.leanTokenMode ?? true,
    },
    roadmapItems: mergedRoadmapItems,
    customEngines: mergeCoreClientEngines(
      Array.isArray(s.customEngines)
        ? (s.customEngines as StudioConfig['customEngines'])
        : fallbackState.config.customEngines
    ),
    engineOverrides:
      s.engineOverrides && typeof s.engineOverrides === 'object'
        ? (s.engineOverrides as StudioConfig['engineOverrides'])
        : fallbackState.config.engineOverrides,
    engineOrder: Array.isArray(s.engineOrder)
      ? (s.engineOrder as string[])
      : fallbackState.config.engineOrder,
    hiredAgents: Array.isArray(s.hiredAgents)
      ? (s.hiredAgents as StudioConfig['hiredAgents'])
      : fallbackState.config.hiredAgents,
    rejectedLessons: Array.isArray(s.rejectedLessons)
      ? (s.rejectedLessons as AgentRejectionLesson[])
      : fallbackState.config.rejectedLessons,
  };

  if (needsNarrateCueCloudSync || mergedRoadmapItems.length > roadmapItems.length) {
    const prevCloudConfig: StudioConfig = { ...mergedConfig, roadmapItems };
    void syncConfigToCloud(uid, prevCloudConfig, mergedConfig).catch(() => {
      // Non-fatal background cloud roadmap migration
    });
  }

  return {
    state: {
      config: mergedConfig,
      winners,
      history,
      runs,
      // Social API/CMS credentials remain server-side only (never in Firestore)
      socialGates: fallbackState.socialGates ?? [],
      aiUsageLog,
    },
    seededCloud: false,
  };
}

export async function syncConfigToCloud(
  uid: string,
  prevConfig: StudioConfig,
  nextConfig: StudioConfig
): Promise<void> {
  const settingsPath = `users/${uid}/settings/main`;
  const settingsRef = doc(db, 'users', uid, 'settings', 'main');
  const fields = buildSettingsFields(nextConfig);

  try {
    const snap = await getDoc(settingsRef);
    if (snap.exists()) {
      await updateDoc(settingsRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      const createPayload = {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (auth.currentUser && auth.currentUser.uid === uid) {
        await ensureUserWorkspace(auth.currentUser);
      }
      try {
        await setDoc(settingsRef, createPayload);
      } catch (firstErr) {
        console.warn('Primary settings/main write create failed; retrying with core payload:', firstErr);
        if (auth.currentUser && auth.currentUser.uid === uid) {
          await ensureUserWorkspace(auth.currentUser, { forceReset: true });
        }
        await setDoc(settingsRef, {
          ownerId: uid,
          killSwitchActive: Boolean(nextConfig.killSwitchActive),
          dailyPostCap: clampInt(nextConfig.dailyPostCap, 1, 20, 3),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, settingsPath);
  }

  // Diff roadmapItems only when they actually changed (skip strictly localOnly / Personal items)
  const prevItems = new Map(
    (prevConfig.roadmapItems ?? [])
      .filter((i) => !isLocalOnlyRoadmapItem(i))
      .map((i) => [sanitizeId(i.id), i])
  );
  const nextItems = new Map(
    (nextConfig.roadmapItems ?? [])
      .filter((i) => !isLocalOnlyRoadmapItem(i))
      .map((i) => [sanitizeId(i.id), i])
  );

  const promises: Array<Promise<void>> = [];

  for (const [id, item] of nextItems.entries()) {
    const prior = prevItems.get(id);
    if (!prior) {
      const ref = doc(db, 'users', uid, 'roadmapItems', id);
      promises.push(
        setDoc(ref, buildRoadmapCreatePayload(uid, item)).catch((err) =>
          handleFirestoreError(err, OperationType.CREATE, `users/${uid}/roadmapItems/${id}`)
        )
      );
    } else if (
      prior.phase !== item.phase ||
      prior.title !== item.title ||
      prior.detail !== item.detail ||
      prior.railOrStack !== item.railOrStack ||
      prior.status !== item.status ||
      prior.clientId !== item.clientId ||
      prior.sortOrder !== item.sortOrder ||
      prior.progressPercent !== item.progressPercent ||
      prior.statusSummary !== item.statusSummary ||
      prior.statusCheckedAt !== item.statusCheckedAt ||
      prior.estimatedDuration !== item.estimatedDuration ||
      prior.estimatedTokens !== item.estimatedTokens ||
      prior.turnaroundMode !== item.turnaroundMode ||
      prior.pausedFromStatus !== item.pausedFromStatus ||
      prior.pausedAt !== item.pausedAt ||
      JSON.stringify(prior.assignedAgents ?? []) !== JSON.stringify(item.assignedAgents ?? [])
    ) {
      const ref = doc(db, 'users', uid, 'roadmapItems', id);
      promises.push(
        getDoc(ref)
          .then((s) =>
            s.exists()
              ? updateDoc(ref, {
                  ...buildRoadmapMutableFields(item),
                  updatedAt: serverTimestamp(),
                })
              : setDoc(ref, buildRoadmapCreatePayload(uid, item))
          )
          .catch((err) =>
            handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/roadmapItems/${id}`)
          )
      );
    }
  }

  for (const id of prevItems.keys()) {
    if (!nextItems.has(id)) {
      const ref = doc(db, 'users', uid, 'roadmapItems', id);
      promises.push(
        deleteDoc(ref).catch((err) =>
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/roadmapItems/${id}`)
        )
      );
    }
  }

  if (promises.length > 0) {
    await Promise.all(promises);
  }
}

export async function syncWinnerAddToCloud(uid: string, winner: WinnerEntry): Promise<void> {
  const id = sanitizeId(winner.id);
  const path = `users/${uid}/winners/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'winners', id), buildWinnerCreatePayload(uid, winner));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncWinnerDeleteFromCloud(uid: string, winnerId: string): Promise<void> {
  const id = sanitizeId(winnerId);
  const path = `users/${uid}/winners/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'winners', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncRunToCloud(
  uid: string,
  run: PipelineRun,
  prevRun?: PipelineRun
): Promise<void> {
  const id = sanitizeId(run.id);
  const path = `users/${uid}/runs/${id}`;
  const ref = doc(db, 'users', uid, 'runs', id);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildRunCreatePayload(uid, run));
      return;
    }

    const existing = snap.data();
    const existingRevision = Number(existing.revision ?? 1);
    const nextRevision = clampInt(run.revision, 1, 500, existingRevision);

    // Check if this is a human copy revision (Action 2 in firestore.rules)
    const contentChanged =
      nextRevision > existingRevision ||
      (prevRun &&
        (prevRun.topicTitle !== run.topicTitle ||
          JSON.stringify(prevRun.artifact) !== JSON.stringify(run.artifact)));

    if (contentChanged) {
      const existingStatus = validReviewStatus(existing.reviewStatus);
      const enforcedReviewStatus: ReviewStatus =
        existingStatus === 'approved' || existingStatus === 'locked'
          ? 'needs_review'
          : validReviewStatus(run.reviewStatus);

      await updateDoc(ref, {
        topicTitle: nonEmptyStr(run.topicTitle, 250, 'Untitled Topic'),
        artifact: sanitizeArtifact(run.artifact),
        revision: existingRevision + 1,
        editedByHuman: true,
        reviewStatus: enforcedReviewStatus,
        reviewLog: sanitizeReviewLog(run.reviewLog),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    // Check if lifecycle (archive / trash / restore) changed (Action 3 in firestore.rules)
    const lifecycleChanged =
      (existing.archivedAt ?? undefined) !== (run.archivedAt ?? undefined) ||
      (existing.trashedAt ?? undefined) !== (run.trashedAt ?? undefined) ||
      (existing.trashExpiresAt ?? undefined) !== (run.trashExpiresAt ?? undefined);

    if (lifecycleChanged) {
      await updateDoc(ref, {
        archivedAt: run.archivedAt ? run.archivedAt.slice(0, 40) : deleteField(),
        trashedAt: run.trashedAt ? run.trashedAt.slice(0, 40) : deleteField(),
        trashExpiresAt: run.trashExpiresAt ? run.trashExpiresAt.slice(0, 40) : deleteField(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    // Check if onlinePosts changed (Action 4 in firestore.rules)
    const onlineChanged =
      JSON.stringify(existing.onlinePosts ?? []) !== JSON.stringify(run.onlinePosts ?? []);
    if (onlineChanged) {
      await updateDoc(ref, {
        onlinePosts: stripUndefinedDeep((run.onlinePosts ?? []).slice(0, 12)),
        reviewStatus: validReviewStatus(run.reviewStatus),
        reviewLog: sanitizeReviewLog(run.reviewLog),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    // Otherwise check if reviewStatus / reviewLog changed (Action 1 in firestore.rules)
    const nextStatus = validReviewStatus(run.reviewStatus);
    if (
      existing.reviewStatus !== nextStatus ||
      (existing.reviewLog?.length ?? 0) !== (run.reviewLog?.length ?? 0)
    ) {
      await updateDoc(ref, {
        reviewStatus: nextStatus,
        reviewLog: sanitizeReviewLog(run.reviewLog),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncRunDeleteFromCloud(uid: string, runId: string): Promise<void> {
  const id = sanitizeId(runId);
  const path = `users/${uid}/runs/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'runs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncHistoryUpsertToCloud(uid: string, entry: HistoryEntry): Promise<void> {
  const id = sanitizeId(entry.topicHash, 64);
  const path = `users/${uid}/history/${id}`;
  const ref = doc(db, 'users', uid, 'history', id);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        title: nonEmptyStr(entry.title, 250, 'Untitled Topic'),
        engineId: validEngineId(entry.engineId),
        status: validOutcome(entry.status),
        loggedAt: nonEmptyStr(entry.loggedAt, 40, new Date().toISOString()),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, buildHistoryCreatePayload(uid, entry, id));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncHistoryDeleteFromCloud(uid: string, topicHash: string): Promise<void> {
  const id = sanitizeId(topicHash, 64);
  const path = `users/${uid}/history/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'history', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncHistoryClearFromCloud(
  uid: string,
  entries: HistoryEntry[]
): Promise<void> {
  if (entries.length === 0) return;
  const path = `users/${uid}/history`;
  try {
    const ops = entries.slice(0, 100).map((entry) => {
      const ref = doc(db, 'users', uid, 'history', sanitizeId(entry.topicHash, 64));
      return (batch: ReturnType<typeof writeBatch>) => batch.delete(ref);
    });
    await commitChunkedBatch(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncNewAiUsageToCloud(
  uid: string,
  prevUsage: AiUsageEntry[],
  nextUsage: AiUsageEntry[]
): Promise<void> {
  const prevIds = new Set(prevUsage.map((u) => sanitizeId(u.id)));
  const added = nextUsage.filter((u) => !prevIds.has(sanitizeId(u.id)));
  if (added.length === 0) return;

  const path = `users/${uid}/aiUsage`;
  try {
    const ops = added.slice(0, 25).map((entry) => {
      const id = sanitizeId(entry.id);
      const ref = doc(db, 'users', uid, 'aiUsage', id);
      const payload = buildAiUsageCreatePayload(uid, entry);
      return (batch: ReturnType<typeof writeBatch>) => batch.set(ref, payload);
    });
    await commitChunkedBatch(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncAiUsageClearFromCloud(
  uid: string,
  entries: AiUsageEntry[]
): Promise<void> {
  if (entries.length === 0) return;
  const path = `users/${uid}/aiUsage`;
  try {
    const ops = entries.slice(0, 100).map((entry) => {
      const ref = doc(db, 'users', uid, 'aiUsage', sanitizeId(entry.id));
      return (batch: ReturnType<typeof writeBatch>) => batch.delete(ref);
    });
    await commitChunkedBatch(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Diffs previous vs next StudioState (used when child panels like RunReviewGateCard or
 * WorkflowRunnerCard emit a full updated state) and persists ONLY changed docs to Firestore.
 */
export async function syncStateDeltaToCloud(
  uid: string,
  prev: StudioState,
  next: StudioState
): Promise<void> {
  const tasks: Array<Promise<void>> = [];

  // 1. Runs: detect newly created runs, lifecycle/review changes, and permanently deleted runs
  const prevRuns = new Map(prev.runs.map((r) => [r.id, r]));
  const nextRunIds = new Set(next.runs.map((r) => r.id));
  for (const run of next.runs) {
    const prior = prevRuns.get(run.id);
    if (
      !prior ||
      prior.reviewStatus !== run.reviewStatus ||
      prior.revision !== run.revision ||
      (prior.reviewLog?.length ?? 0) !== (run.reviewLog?.length ?? 0) ||
      prior.topicTitle !== run.topicTitle ||
      prior.archivedAt !== run.archivedAt ||
      prior.trashedAt !== run.trashedAt ||
      prior.trashExpiresAt !== run.trashExpiresAt ||
      JSON.stringify(prior.onlinePosts ?? []) !== JSON.stringify(run.onlinePosts ?? [])
    ) {
      tasks.push(syncRunToCloud(uid, run, prior));
    }
  }
  for (const prevRun of prev.runs) {
    if (!nextRunIds.has(prevRun.id)) {
      tasks.push(syncRunDeleteFromCloud(uid, prevRun.id));
    }
  }

  // 2. History: detect newly added/updated hashes
  const prevHistory = new Map(prev.history.map((h) => [h.topicHash, h]));
  for (const h of next.history) {
    const prior = prevHistory.get(h.topicHash);
    if (!prior || prior.loggedAt !== h.loggedAt || prior.status !== h.status) {
      tasks.push(syncHistoryUpsertToCloud(uid, h));
    }
  }

  // 3. AI usage entries: append-only diff
  tasks.push(syncNewAiUsageToCloud(uid, prev.aiUsageLog ?? [], next.aiUsageLog ?? []));

  // 4. Config diff (e.g. if a social gate disconnect flipped socialAutoPost.masterEnabled)
  if (JSON.stringify(prev.config) !== JSON.stringify(next.config)) {
    tasks.push(syncConfigToCloud(uid, prev.config, next.config));
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

// ============================================================================
// Paradigm Shifter DnB · Music Releases & Outreach Cloud Sync
// ============================================================================

function clip(value: string | undefined, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

function buildMusicReleaseFields(release: MusicReleaseRecord): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    title: clip(release.title || 'Untitled Release', 180),
    releaseType: release.releaseType,
    subgenre: release.subgenre,
    bpm: Math.max(60, Math.min(240, Math.round(Number(release.bpm) || 174))),
    musicalKey: clip(release.musicalKey || 'F Minor', 40),
    releaseDate: clip(release.releaseDate || '', 20),
    distributor: clip(release.distributor || 'DistroKid + Bandcamp', 120),
    isrc: clip(release.isrc || '', 40),
    status: release.status,
    moodNotes: clip(release.moodNotes || '', 1000),
    bandcampUrl: clip(release.bandcampUrl || '', 300),
    spotifyUrl: clip(release.spotifyUrl || '', 300),
    checklist: {
      master24BitReady: Boolean(release.checklist?.master24BitReady),
      instrumentalAndStemsReady: Boolean(release.checklist?.instrumentalAndStemsReady),
      isrcAndUpcAssigned: Boolean(release.checklist?.isrcAndUpcAssigned),
      proAndSplitsCleared: Boolean(release.checklist?.proAndSplitsCleared),
      oneStopSyncCleared: Boolean(release.checklist?.oneStopSyncCleared),
      spotifyEditorialPitched: Boolean(release.checklist?.spotifyEditorialPitched),
      tiktok3HooksCut: Boolean(release.checklist?.tiktok3HooksCut),
      bandcampVipLive: Boolean(release.checklist?.bandcampVipLive),
      syncOneSheetReady: Boolean(release.checklist?.syncOneSheetReady),
    },
    releaseUpdatedAt: clip(release.updatedAt || new Date().toISOString(), 40),
  };
  if (release.pitchPack) {
    fields.pitchPack = release.pitchPack;
  }
  return fields;
}

export async function loadMusicDistributionFromCloud(
  uid: string
): Promise<MusicDistributionState | null> {
  const relPath = `users/${uid}/musicReleases`;
  const outPath = `users/${uid}/musicOutreach`;
  try {
    const [relSnap, outSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'users', uid, 'musicReleases'), where('ownerId', '==', uid), limit(100))
      ),
      getDocs(
        query(collection(db, 'users', uid, 'musicOutreach'), where('ownerId', '==', uid), limit(100))
      ),
    ]);

    const releases: MusicReleaseRecord[] = relSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title ?? 'Untitled Release'),
        releaseType: (data.releaseType as MusicReleaseRecord['releaseType']) ?? 'Single',
        subgenre: (data.subgenre as MusicReleaseRecord['subgenre']) ?? 'Roller / Techstep',
        bpm: Number(data.bpm ?? 174),
        musicalKey: String(data.musicalKey ?? 'F Minor'),
        releaseDate: String(data.releaseDate ?? ''),
        distributor: String(data.distributor ?? 'DistroKid + Bandcamp'),
        isrc: String(data.isrc ?? ''),
        status: (data.status as MusicReleaseRecord['status']) ?? 'in_production',
        moodNotes: String(data.moodNotes ?? ''),
        bandcampUrl: String(data.bandcampUrl ?? ''),
        spotifyUrl: String(data.spotifyUrl ?? ''),
        checklist: (data.checklist as MusicReleaseRecord['checklist']) ?? {
          master24BitReady: false,
          instrumentalAndStemsReady: false,
          isrcAndUpcAssigned: false,
          proAndSplitsCleared: false,
          oneStopSyncCleared: false,
          spotifyEditorialPitched: false,
          tiktok3HooksCut: false,
          bandcampVipLive: false,
          syncOneSheetReady: false,
        },
        pitchPack: data.pitchPack as MusicReleaseRecord['pitchPack'] | undefined,
        updatedAt: String(data.releaseUpdatedAt ?? new Date().toISOString()),
      };
    });

    const outreach: MusicOutreachTarget[] = outSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        channel: (data.channel as MusicOutreachTarget['channel']) ?? 'Spotify Playlist',
        contactHandle: String(data.contactHandle ?? ''),
        releaseId: typeof data.releaseId === 'string' ? data.releaseId : undefined,
        status: (data.status as MusicOutreachTarget['status']) ?? 'to_pitch',
        pitchNote: String(data.pitchNote ?? ''),
        nextFollowUpDate: String(data.nextFollowUpDate ?? ''),
        updatedAt: String(data.targetUpdatedAt ?? new Date().toISOString()),
      };
    });

    releases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    outreach.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return {
      releases,
      outreach,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${relPath} | ${outPath}`);
    return null;
  }
}

export async function syncMusicReleaseToCloud(
  uid: string,
  release: MusicReleaseRecord
): Promise<void> {
  const id = sanitizeId(release.id);
  const path = `users/${uid}/musicReleases/${id}`;
  const ref = doc(db, 'users', uid, 'musicReleases', id);
  const fields = buildMusicReleaseFields(release);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMusicReleaseFromCloud(
  uid: string,
  releaseId: string
): Promise<void> {
  const id = sanitizeId(releaseId);
  const path = `users/${uid}/musicReleases/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'musicReleases', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncMusicOutreachToCloud(
  uid: string,
  target: MusicOutreachTarget
): Promise<void> {
  const id = sanitizeId(target.id);
  const path = `users/${uid}/musicOutreach/${id}`;
  const ref = doc(db, 'users', uid, 'musicOutreach', id);
  const fields: Record<string, unknown> = {
    name: clip(target.name || 'Target', 160),
    channel: target.channel,
    contactHandle: clip(target.contactHandle || '', 160),
    status: target.status,
    pitchNote: clip(target.pitchNote || '', 600),
    nextFollowUpDate: clip(target.nextFollowUpDate || '', 20),
    targetUpdatedAt: clip(target.updatedAt || new Date().toISOString(), 40),
  };
  if (target.releaseId) {
    fields.releaseId = sanitizeId(target.releaseId);
  }
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMusicOutreachFromCloud(
  uid: string,
  targetId: string
): Promise<void> {
  const id = sanitizeId(targetId);
  const path = `users/${uid}/musicOutreach/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'musicOutreach', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Sonic Architects · Vibe Selectha Checkpoints Cloud Sync
// ============================================================================

export async function loadVibeCheckpointsFromCloud(uid: string): Promise<VibeCheckpoint[]> {
  const path = `users/${uid}/vibeCheckpoints`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'vibeCheckpoints'), where('ownerId', '==', uid), limit(100))
    );
    const items: VibeCheckpoint[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? 'Checkpoint'),
        trackLabel: String(data.trackLabel ?? ''),
        vibeState: (data.vibeState as VibeCheckpoint['vibeState']) ?? 'groove',
        bpm: Number(data.bpm ?? 174),
        lufsShort: Number(data.lufsShort ?? -9),
        declutterDb: Number(data.declutterDb ?? 0),
        note: String(data.note ?? ''),
        masterParams: data.masterParams as VibeCheckpoint['masterParams'],
        createdAt: String(data.checkpointCreatedAt ?? new Date().toISOString()),
      };
    });
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function syncVibeCheckpointToCloud(
  uid: string,
  cp: VibeCheckpoint
): Promise<void> {
  const id = sanitizeId(cp.id);
  const path = `users/${uid}/vibeCheckpoints/${id}`;
  const ref = doc(db, 'users', uid, 'vibeCheckpoints', id);
  const fields: Record<string, unknown> = {
    name: clip(cp.name || 'Checkpoint', 140),
    trackLabel: clip(cp.trackLabel || '', 160),
    vibeState: cp.vibeState,
    bpm: Math.max(60, Math.min(240, Math.round(Number(cp.bpm) || 174))),
    lufsShort: Number.isFinite(cp.lufsShort) ? Number(cp.lufsShort) : -9,
    declutterDb: Number.isFinite(cp.declutterDb) ? Number(cp.declutterDb) : 0,
    note: clip(cp.note || '', 500),
    masterParams: cp.masterParams,
    checkpointCreatedAt: clip(cp.createdAt || new Date().toISOString(), 40),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteVibeCheckpointFromCloud(
  uid: string,
  checkpointId: string
): Promise<void> {
  const id = sanitizeId(checkpointId);
  const path = `users/${uid}/vibeCheckpoints/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'vibeCheckpoints', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

