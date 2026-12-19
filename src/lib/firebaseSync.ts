/**
 * Thin backwards-compatible barrel for Firestore tenant-isolated sync.
 * Modularized under .
 */
export { sanitizeId } from './firebase/sanitizers.ts';
export {
  ensureUserWorkspace,
  loadCloudStudioState,
  syncAiUsageClearFromCloud,
  syncConfigToCloud,
  syncHistoryClearFromCloud,
  syncHistoryDeleteFromCloud,
  syncHistoryUpsertFromCloud,
  syncHistoryUpsertToCloud,
  syncNewAiUsageToCloud,
  syncRunDeleteFromCloud,
  syncRunToCloud,
  syncStateDeltaToCloud,
  syncWinnerAddToCloud,
  syncWinnerDeleteFromCloud,
} from './firebase/workspaceSync.ts';
export {
  deleteMusicOutreachFromCloud,
  deleteMusicReleaseFromCloud,
  deleteVibeCheckpointFromCloud,
  loadMusicDistributionFromCloud,
  loadVibeCheckpointsFromCloud,
  syncMusicOutreachToCloud,
  syncMusicReleaseToCloud,
  syncVibeCheckpointToCloud,
} from './firebase/sideModulesSync.ts';
