import type {
  OnlineChannelId,
  OnlinePublicationRecord,
  PipelineRun,
  ReviewStatus,
  StudioState,
} from '../../src/types.ts';
import { loadStudioState, normalizePipelineRun, saveStudioState } from './coreState.ts';

const TRASH_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;

export function updateRunLifecycle(
  runId: string,
  action: 'archive' | 'unarchive' | 'trash' | 'restore'
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error(`Run ${runId} not found.`);
  }
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + TRASH_RETENTION_MS).toISOString();
  const existing = current.runs[idx];
  const updated: PipelineRun = { ...existing };

  if (action === 'archive') {
    updated.archivedAt = nowIso;
    delete updated.trashedAt;
    delete updated.trashExpiresAt;
  } else if (action === 'unarchive') {
    delete updated.archivedAt;
  } else if (action === 'trash') {
    updated.trashedAt = nowIso;
    updated.trashExpiresAt = expiresIso;
    delete updated.archivedAt;
  } else if (action === 'restore') {
    delete updated.trashedAt;
    delete updated.trashExpiresAt;
    delete updated.archivedAt;
  }

  const nextRuns = [...current.runs];
  nextRuns[idx] = updated;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function permanentlyDeleteRun(runId: string): StudioState {
  const current = loadStudioState();
  const exists = current.runs.some((r) => r.id === runId);
  if (!exists) {
    throw new Error(`Run ${runId} not found.`);
  }
  return saveStudioState({
    ...current,
    runs: current.runs.filter((r) => r.id !== runId),
  });
}

export function emptyTrashRuns(): StudioState {
  const current = loadStudioState();
  return saveStudioState({
    ...current,
    runs: current.runs.filter((r) => !r.trashedAt),
  });
}

export type OnlinePostsMutation =
  | {
      action: 'publish';
      channels: OnlineChannelId[];
      postUrl?: string;
      note?: string;
    }
  | {
      action: 'remove';
      postId?: string;
      channel?: OnlineChannelId;
      reason?: string;
    }
  | {
      action: 'update_metrics';
      postId: string;
      views?: number;
      likes?: number;
      comments?: number;
      shares?: number;
      clicks?: number;
      estimatedRevenueUsd?: number;
      postUrl?: string;
    };

export function updateRunOnlinePosts(
  runId: string,
  mutation: OnlinePostsMutation
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const existingPosts: OnlinePublicationRecord[] = Array.isArray(target.onlinePosts)
    ? [...target.onlinePosts]
    : [];
  const nowIso = new Date().toISOString();
  let nextPosts = existingPosts;
  let nextReviewStatus: ReviewStatus = target.reviewStatus ?? 'needs_review';
  let logNote = '';

  if (mutation.action === 'publish') {
    const channels = Array.from(new Set(mutation.channels)).slice(0, 8);
    if (channels.length === 0) {
      throw new Error('Select at least one online channel to publish.');
    }
    for (const ch of channels) {
      const existingIdx = nextPosts.findIndex((p) => p.channel === ch);
      if (existingIdx >= 0) {
        const prev = nextPosts[existingIdx];
        nextPosts[existingIdx] = {
          ...prev,
          status: 'live',
          publishedAt: prev.status === 'live' ? prev.publishedAt : nowIso,
          removedAt: undefined,
          postUrl: mutation.postUrl?.trim() || prev.postUrl,
          lastSyncedAt: nowIso,
        };
      } else {
        nextPosts.push({
          id: `post-${ch}-${Date.now().toString(36)}`,
          channel: ch,
          status: 'live',
          publishedAt: nowIso,
          ...(mutation.postUrl?.trim() ? { postUrl: mutation.postUrl.trim() } : {}),
          views: 0,
          likes: 0,
          comments: 0,
          shares: 0,
          clicks: 0,
          estimatedRevenueUsd: 0,
          lastSyncedAt: nowIso,
        });
      }
    }
    if (nextReviewStatus === 'approved' || nextReviewStatus === 'needs_review') {
      nextReviewStatus = 'locked';
    }
    logNote =
      mutation.note?.trim() ||
      `Published online to ${channels.join(', ')} and added to Live tracking.`;
  } else if (mutation.action === 'remove') {
    let removedCount = 0;
    nextPosts = nextPosts.map((p) => {
      const matches =
        (mutation.postId && p.id === mutation.postId) ||
        (mutation.channel && p.channel === mutation.channel) ||
        (!mutation.postId && !mutation.channel && p.status === 'live');
      if (!matches || p.status === 'removed') return p;
      removedCount += 1;
      return {
        ...p,
        status: 'removed' as const,
        removedAt: nowIso,
        lastSyncedAt: nowIso,
      };
    });
    logNote =
      mutation.reason?.trim() ||
      (removedCount > 0
        ? `Removed from ${removedCount} social channel${removedCount > 1 ? 's' : ''}.`
        : 'Marked removed from socials.');
  } else if (mutation.action === 'update_metrics') {
    const clampInt = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(100000000, Math.round(n))) : fallback;
    };
    const clampUsd = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(1000000, Number(n.toFixed(2)))) : fallback;
    };
    nextPosts = nextPosts.map((p) => {
      if (p.id !== mutation.postId) return p;
      return {
        ...p,
        views: mutation.views !== undefined ? clampInt(mutation.views, p.views) : p.views,
        likes: mutation.likes !== undefined ? clampInt(mutation.likes, p.likes) : p.likes,
        comments:
          mutation.comments !== undefined ? clampInt(mutation.comments, p.comments) : p.comments,
        shares: mutation.shares !== undefined ? clampInt(mutation.shares, p.shares) : p.shares,
        clicks: mutation.clicks !== undefined ? clampInt(mutation.clicks, p.clicks) : p.clicks,
        estimatedRevenueUsd:
          mutation.estimatedRevenueUsd !== undefined
            ? clampUsd(mutation.estimatedRevenueUsd, p.estimatedRevenueUsd)
            : p.estimatedRevenueUsd,
        ...(mutation.postUrl !== undefined
          ? { postUrl: mutation.postUrl.trim().slice(0, 300) || undefined }
          : {}),
        lastSyncedAt: nowIso,
      };
    });
    logNote = 'Updated live online performance metrics.';
  }

  const updatedRun: PipelineRun = {
    ...target,
    reviewStatus: nextReviewStatus,
    onlinePosts: nextPosts.slice(0, 12),
    reviewLog: logNote
      ? [
          {
            timestamp: nowIso,
            action: 'status_changed' as const,
            fromStatus: target.reviewStatus ?? 'needs_review',
            toStatus: nextReviewStatus,
            note: logNote.slice(0, 240),
          },
          ...(target.reviewLog ?? []),
        ].slice(0, 30)
      : target.reviewLog,
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

// ============================================================================
// Paradigm Shifter DnB · Music Distribution Chain Local Store
// ============================================================================
