/**
 * Unified Studio State Store barrel.
 * Keeps all existing imports from `./server/stateStore.ts` backwards-compatible
 * while backing storage is modularized across `server/storage/` and `server/seeds/`.
 */

export {
  DEFAULT_AI_BUDGET,
  getDefaultMusicDistributionState,
  getDefaultVibeCheckpoints,
} from './seeds/defaultStudioData.ts';

export {
  clearModelQuotaLock,
  getActiveModelQuotaLocks,
  recordModelQuotaLock,
} from './storage/quotaLocks.ts';

export {
  loadMusicDistributionState,
  loadVibeCheckpoints,
  saveMusicDistributionState,
  saveVibeCheckpoints,
} from './storage/extensionStores.ts';

export {
  addWinnerEntry,
  appendAiUsageEntry,
  appendHistoryEntry,
  clearAiUsageLog,
  clearHistoryEntries,
  countRunsToday,
  getPacificDateKey,
  getTodayAiUsageSummary,
  getTodayModelCallCounts,
  loadStudioState,
  recordPipelineRun,
  removeHistoryEntry,
  removeWinnerEntry,
  saveStudioState,
  updateStudioConfig,
} from './storage/coreState.ts';

export {
  patchRunArtifact,
  updateRunAgentStep,
  updateRunContent,
  updateRunReviewStatus,
} from './storage/runContentMutations.ts';

export {
  emptyTrashRuns,
  permanentlyDeleteRun,
  updateRunLifecycle,
  updateRunOnlinePosts,
} from './storage/runLifecycle.ts';
