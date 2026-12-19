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
import { auth, db, handleFirestoreError, OperationType } from '../../firebase.ts';
import { mergeCoreClientEngines } from '../engineRegistry.ts';
import type {
  AgentRejectionLesson,
  AiUsageEntry,
  EngineArtifact,
  HistoryEntry,
  OnlinePublicationRecord,
  PipelineRun,
  ReviewLogEntry,
  ReviewStatus,
  RoadmapItem,
  StudioConfig,
  StudioState,
  WinnerEntry,
} from '../../types.ts';
import {
  VALID_ROADMAP_STATUSES,
  buildAiUsageCreatePayload,
  buildHistoryCreatePayload,
  buildRoadmapCreatePayload,
  buildRoadmapMutableFields,
  buildRunCreatePayload,
  buildSettingsFields,
  buildWinnerCreatePayload,
  clampInt,
  clampNum,
  commitChunkedBatch,
  isLocalOnlyRoadmapItem,
  nonEmptyStr,
  safeStr,
  sanitizeArtifact,
  sanitizeId,
  sanitizeReviewLog,
  stripUndefinedDeep,
  validEngineId,
  validOutcome,
  validReviewStatus,
  validTier,
} from './sanitizers.ts';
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

