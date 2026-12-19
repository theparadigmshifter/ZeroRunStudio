/**
 * Live Post-Publish Metrics Collector (Upload-Post Analytics + YouTube Data API v3).
 * Zero external dependencies — uses Node 22 native `fetch`.
 */

import type {
  OnlineChannelId,
  OnlinePublicationRecord,
  PipelineRun,
} from '../../src/types.ts';
import { UPLOAD_POST_BASE_URL } from '../publishers/uploadPost.ts';
import type { PublishJob } from '../queue/publishQueue.ts';

export interface NormalizedPostMetrics {
  source: 'uploadPost' | 'youtube' | 'manual';
  externalId: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  avgViewPct?: number;
  syncedAt: string;
}

type FetchFn = typeof fetch;

/** Extracts a YouTube 11-char video ID from Shorts, watch, or youtu.be URLs. */
export function extractYouTubeVideoId(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  const patterns = [
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/watch\?[^#]*v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const match = trimmed.match(re);
    if (match?.[1]) return match[1];
  }
  return null;
}

function toNonNegInt(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Fetches per-post analytics from Upload-Post:
 * `GET https://api.upload-post.com/api/uploadposts/post-analytics/<request_id>`
 */
export async function fetchUploadPostAnalytics(params: {
  apiKey: string;
  requestId: string;
  fetchImpl?: FetchFn;
  now?: Date;
}): Promise<NormalizedPostMetrics> {
  const fetchFn = params.fetchImpl ?? fetch;
  const resp = await fetchFn(
    `${UPLOAD_POST_BASE_URL}/uploadposts/post-analytics/${encodeURIComponent(params.requestId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Apikey ${params.apiKey.trim()}` },
      signal: AbortSignal.timeout(10_000),
    }
  );
  const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(
      String(json.error || json.message || `Upload-Post analytics failed (HTTP ${resp.status}).`)
    );
  }

  // Aggregate either top-level metrics or per-platform metrics map
  let views = toNonNegInt(json.views ?? json.impressions ?? json.play_count);
  let likes = toNonNegInt(json.likes ?? json.like_count);
  let comments = toNonNegInt(json.comments ?? json.comment_count);
  let shares = toNonNegInt(json.shares ?? json.reposts ?? json.share_count);
  let clicks = toNonNegInt(json.clicks ?? json.link_clicks);
  let avgViewPct =
    typeof json.avg_view_pct === 'number'
      ? json.avg_view_pct
      : typeof json.retention_pct === 'number'
        ? json.retention_pct
        : undefined;

  const platformsObj =
    (json.platforms as Record<string, Record<string, unknown>> | undefined) ??
    (json.results as Record<string, Record<string, unknown>> | undefined);

  if (platformsObj && typeof platformsObj === 'object' && views === 0) {
    let pctSum = 0;
    let pctCount = 0;
    for (const entry of Object.values(platformsObj)) {
      if (!entry || typeof entry !== 'object') continue;
      views += toNonNegInt(entry.views ?? entry.impressions ?? entry.play_count);
      likes += toNonNegInt(entry.likes ?? entry.like_count);
      comments += toNonNegInt(entry.comments ?? entry.comment_count);
      shares += toNonNegInt(entry.shares ?? entry.reposts ?? entry.share_count);
      clicks += toNonNegInt(entry.clicks ?? entry.link_clicks);
      const pct = Number(entry.avg_view_pct ?? entry.retention_pct);
      if (Number.isFinite(pct) && pct > 0) {
        pctSum += pct;
        pctCount += 1;
      }
    }
    if (pctCount > 0 && avgViewPct === undefined) {
      avgViewPct = Number((pctSum / pctCount).toFixed(1));
    }
  }

  return {
    source: 'uploadPost',
    externalId: params.requestId,
    views,
    likes,
    comments,
    shares,
    clicks,
    avgViewPct,
    syncedAt: (params.now ?? new Date()).toISOString(),
  };
}

/**
 * Fetches live view/like/comment statistics for up to 50 YouTube videos in one batch call.
 */
export async function fetchYouTubeVideoStats(params: {
  accessToken: string;
  videoIds: string[];
  fetchImpl?: FetchFn;
  now?: Date;
}): Promise<Record<string, NormalizedPostMetrics>> {
  const fetchFn = params.fetchImpl ?? fetch;
  const uniqueIds = Array.from(new Set(params.videoIds.filter(Boolean))).slice(0, 50);
  if (uniqueIds.length === 0) return {};

  const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(
    uniqueIds.join(',')
  )}`;
  const resp = await fetchFn(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${params.accessToken.trim()}` },
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    items?: Array<{
      id?: string;
      statistics?: {
        viewCount?: string;
        likeCount?: string;
        commentCount?: string;
      };
    }>;
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(json.error?.message ?? `YouTube statistics API returned HTTP ${resp.status}.`);
  }

  const syncedAt = (params.now ?? new Date()).toISOString();
  const out: Record<string, NormalizedPostMetrics> = {};
  for (const item of json.items ?? []) {
    if (!item.id) continue;
    out[item.id] = {
      source: 'youtube',
      externalId: item.id,
      views: toNonNegInt(item.statistics?.viewCount),
      likes: toNonNegInt(item.statistics?.likeCount),
      comments: toNonNegInt(item.statistics?.commentCount),
      shares: 0,
      clicks: 0,
      syncedAt,
    };
  }
  return out;
}

/**
 * Resolves a live YouTube OAuth access token from direct token, refresh credentials,
 * or Google authorized_user JSON (`YOUTUBE_TOKEN_JSON`).
 */
export async function resolveYouTubeAccessToken(params: {
  accessToken?: string;
  tokenJson?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  fetchImpl?: FetchFn;
}): Promise<string | null> {
  if (params.accessToken?.trim()) return params.accessToken.trim();

  let refreshToken = params.refreshToken?.trim() ?? '';
  let clientId = params.clientId?.trim() ?? '';
  let clientSecret = params.clientSecret?.trim() ?? '';
  let fallbackToken = '';

  if (params.tokenJson?.trim()) {
    try {
      const parsed = JSON.parse(params.tokenJson) as Record<string, unknown>;
      if (typeof parsed.refresh_token === 'string' && !refreshToken) {
        refreshToken = parsed.refresh_token.trim();
      }
      if (typeof parsed.client_id === 'string' && !clientId) {
        clientId = parsed.client_id.trim();
      }
      if (typeof parsed.client_secret === 'string' && !clientSecret) {
        clientSecret = parsed.client_secret.trim();
      }
      const rawTok = parsed.access_token ?? parsed.token;
      if (typeof rawTok === 'string' && rawTok.trim()) {
        fallbackToken = rawTok.trim();
      }
    } catch {
      // Ignore malformed JSON and fall back to explicit credentials
    }
  }

  if (refreshToken && clientId && clientSecret) {
    const fetchFn = params.fetchImpl ?? fetch;
    const resp = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const json = (await resp.json().catch(() => ({}))) as { access_token?: string };
    if (resp.ok && json.access_token) {
      return json.access_token;
    }
  }

  return fallbackToken || null;
}

function mapPlatformToOnlineChannel(platforms?: string[]): OnlineChannelId {
  const lowered = (platforms ?? []).map((p) => p.toLowerCase());
  if (lowered.some((p) => p.includes('youtube'))) return 'youtubeShorts';
  if (lowered.some((p) => p === 'x' || p.includes('twitter'))) return 'xTwitter';
  if (lowered.some((p) => p.includes('thread'))) return 'threads';
  if (lowered.some((p) => p.includes('tiktok'))) return 'tiktok';
  return 'youtubeShorts';
}

export interface LiveMetricsSyncSummary {
  updatedRuns: PipelineRun[];
  avgViewPctByRunId: Record<string, number>;
  syncedPostCount: number;
  errors: string[];
}

/**
 * Pulls fresh Upload-Post & YouTube metrics for published runs and merges them
 * non-destructively into each run's `onlinePosts` list.
 */
export async function syncLiveMetricsForRuns(params: {
  runs: PipelineRun[];
  queueJobs?: PublishJob[];
  uploadPostApiKey?: string;
  youtubeAccessToken?: string;
  fetchImpl?: FetchFn;
  now?: Date;
}): Promise<LiveMetricsSyncSummary> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const avgViewPctByRunId: Record<string, number> = {};
  const errors: string[] = [];
  let syncedPostCount = 0;

  // Shallow-clone runs and onlinePosts so callers get an immutable update
  const runMap = new Map<string, PipelineRun>();
  const clonedRuns = params.runs.map((r) => {
    const copy: PipelineRun = {
      ...r,
      onlinePosts: Array.isArray(r.onlinePosts) ? r.onlinePosts.map((p) => ({ ...p })) : [],
    };
    runMap.set(copy.id, copy);
    return copy;
  });

  // 1) Sync Upload-Post analytics by published queue job requestId
  const apiKey = params.uploadPostApiKey?.trim();
  if (apiKey && Array.isArray(params.queueJobs)) {
    const uploadPostJobs = params.queueJobs.filter(
      (j) => j.status === 'published' && j.gateId === 'uploadPost' && Boolean(j.requestId)
    );
    for (const job of uploadPostJobs) {
      const targetRun = runMap.get(job.runId);
      if (!targetRun || !job.requestId) continue;
      try {
        const stats = await fetchUploadPostAnalytics({
          apiKey,
          requestId: job.requestId,
          fetchImpl: params.fetchImpl,
          now,
        });
        if (typeof stats.avgViewPct === 'number') {
          avgViewPctByRunId[targetRun.id] = stats.avgViewPct;
        }
        const channel = mapPlatformToOnlineChannel(job.platforms);
        const posts = targetRun.onlinePosts ?? [];
        const postId = `post-up-${job.requestId}`;
        const existingIdx = posts.findIndex(
          (p) => p.id === postId || (p.status === 'live' && p.channel === channel)
        );
        if (existingIdx >= 0) {
          const prev = posts[existingIdx];
          posts[existingIdx] = {
            ...prev,
            views: Math.max(prev.views, stats.views),
            likes: Math.max(prev.likes, stats.likes),
            comments: Math.max(prev.comments, stats.comments),
            shares: Math.max(prev.shares, stats.shares),
            clicks: Math.max(prev.clicks, stats.clicks),
            ...(job.externalUrl && !prev.postUrl ? { postUrl: job.externalUrl } : {}),
            lastSyncedAt: stats.syncedAt,
          };
        } else {
          const record: OnlinePublicationRecord = {
            id: postId,
            channel,
            status: 'live',
            publishedAt: job.completedAt ?? job.updatedAt ?? nowIso,
            ...(job.externalUrl ? { postUrl: job.externalUrl } : {}),
            views: stats.views,
            likes: stats.likes,
            comments: stats.comments,
            shares: stats.shares,
            clicks: stats.clicks,
            estimatedRevenueUsd: 0,
            lastSyncedAt: stats.syncedAt,
          };
          posts.push(record);
        }
        targetRun.onlinePosts = posts;
        syncedPostCount += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`Upload-Post analytics (${job.requestId}): ${msg}`);
      }
    }
  }

  // 2) Sync YouTube Data API v3 stats in batches of 50 for all live YouTube URLs
  const ytToken = params.youtubeAccessToken?.trim();
  if (ytToken) {
    const videoIdRefs: Array<{ videoId: string; run: PipelineRun; postIdx: number }> = [];
    for (const run of clonedRuns) {
      const posts = run.onlinePosts ?? [];
      posts.forEach((post, idx) => {
        if (post.status !== 'live' || !post.postUrl) return;
        const vid = extractYouTubeVideoId(post.postUrl);
        if (vid) videoIdRefs.push({ videoId: vid, run, postIdx: idx });
      });
    }

    const uniqueIds = Array.from(new Set(videoIdRefs.map((r) => r.videoId)));
    for (let i = 0; i < uniqueIds.length; i += 50) {
      const batch = uniqueIds.slice(i, i + 50);
      try {
        const statsById = await fetchYouTubeVideoStats({
          accessToken: ytToken,
          videoIds: batch,
          fetchImpl: params.fetchImpl,
          now,
        });
        for (const ref of videoIdRefs) {
          const st = statsById[ref.videoId];
          if (!st) continue;
          const posts = ref.run.onlinePosts ?? [];
          const prev = posts[ref.postIdx];
          if (!prev) continue;
          posts[ref.postIdx] = {
            ...prev,
            views: Math.max(prev.views, st.views),
            likes: Math.max(prev.likes, st.likes),
            comments: Math.max(prev.comments, st.comments),
            lastSyncedAt: st.syncedAt,
          };
          syncedPostCount += 1;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`YouTube statistics batch: ${msg}`);
      }
    }
  }

  return {
    updatedRuns: clonedRuns,
    avgViewPctByRunId,
    syncedPostCount,
    errors,
  };
}
