/**
 * Upload-Post Unified Publishing Bus Client (`https://api.upload-post.com/api`).
 *
 * Official REST contract:
 * - Auth header: `Authorization: Apikey <API_KEY>`
 * - Native idempotency: `Idempotency-Key: <key>`
 * - Account verify: `GET /api/uploadposts/me` + `GET /api/uploadposts/users`
 * - Video upload: `POST /api/upload` (`multipart/form-data`: `user`, `platform[]`, `title`, `description`, `video`)
 * - Text post: `POST /api/upload_text` (`application/json`: `{ user, platform, title, scheduled_date? }`)
 * - Async status: `GET /api/uploadposts/status?request_id=<id>`
 * - Free tier: 2 profiles, 10 uploads/month.
 */

export const UPLOAD_POST_BASE_URL = 'https://api.upload-post.com/api';
export const UPLOAD_POST_FREE_MONTHLY_LIMIT = 10;

export const UPLOAD_POST_PLATFORMS = [
  'youtube',
  'instagram',
  'x',
  'threads',
  'linkedin',
  'bluesky',
  'facebook',
  'pinterest',
  'tiktok',
  'discord',
  'telegram',
  'mastodon',
  'wordpress',
  'devto',
  'hashnode',
] as const;

const PLATFORM_ALIASES: Record<string, string> = {
  yt: 'youtube',
  youtubeshorts: 'youtube',
  ig: 'instagram',
  reels: 'instagram',
  twitter: 'x',
  xtwitter: 'x',
  bsky: 'bluesky',
  fb: 'facebook',
  wp: 'wordpress',
};

/** Parses comma-separated or array platform targets and normalizes aliases. */
export function parseUploadPostPlatforms(
  raw?: string | string[],
  fallback: string[] = ['youtube', 'x']
): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\s,;]+/)
      : [];

  const normalized = new Set<string>();
  for (const item of list) {
    const clean = item.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!clean) continue;
    normalized.add(PLATFORM_ALIASES[clean] ?? clean);
  }
  return normalized.size > 0 ? Array.from(normalized) : fallback;
}

export interface UploadPostCredentials {
  apiKey: string;
  profileUser: string;
  defaultPlatforms?: string;
}

export interface UploadPostQuotaSummary {
  usedThisMonth: number;
  freeLimit: number;
  remaining: number;
  warning: string | null;
}

export function buildUploadPostQuotaSummary(
  usedThisMonth: number,
  freeLimit: number = UPLOAD_POST_FREE_MONTHLY_LIMIT
): UploadPostQuotaSummary {
  const used = Math.max(0, Math.floor(usedThisMonth));
  const remaining = Math.max(0, freeLimit - used);
  let warning: string | null = null;
  if (used >= freeLimit) {
    warning = `Upload-Post Free Tier monthly cap reached (${used}/${freeLimit} uploads used this month).`;
  } else if (used >= Math.max(1, freeLimit - 2)) {
    warning = `Upload-Post Free Tier nearing monthly cap (${used}/${freeLimit} uploads used, ${remaining} left).`;
  }
  return { usedThisMonth: used, freeLimit, remaining, warning };
}

type FetchFn = typeof fetch;

/** Verifies an Upload-Post API key against `/api/uploadposts/me` and optional profile lookup. */
export async function verifyUploadPostCredentials(params: {
  credentials: UploadPostCredentials;
  fetchImpl?: FetchFn;
}): Promise<{ accountLabel: string; profiles: string[] }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const apiKey = params.credentials.apiKey?.trim();
  const profileUser = params.credentials.profileUser?.trim();
  if (!apiKey) throw new Error('Upload-Post API Key is required.');
  if (!profileUser) throw new Error('Upload-Post Profile Username (`user`) is required.');

  const headers = { Authorization: `Apikey ${apiKey}` };
  const meResp = await fetchFn(`${UPLOAD_POST_BASE_URL}/uploadposts/me`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(8000),
  });
  const meJson = (await meResp.json().catch(() => ({}))) as {
    email?: string;
    plan?: string;
    error?: string;
    message?: string;
  };
  if (!meResp.ok) {
    throw new Error(
      meJson.error || meJson.message || `Upload-Post verification failed (HTTP ${meResp.status}).`
    );
  }

  let profiles: string[] = [];
  try {
    const usersResp = await fetchFn(`${UPLOAD_POST_BASE_URL}/uploadposts/users`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(6000),
    });
    if (usersResp.ok) {
      const usersJson = (await usersResp.json().catch(() => ({}))) as {
        profiles?: Array<{ username?: string }>;
        users?: Array<{ username?: string }>;
      };
      const rawProfiles = usersJson.profiles ?? usersJson.users ?? [];
      profiles = rawProfiles
        .map((p) => p.username?.trim())
        .filter((u): u is string => Boolean(u));
    }
  } catch {
    // Non-fatal: /me already confirmed valid API key
  }

  const platforms = parseUploadPostPlatforms(params.credentials.defaultPlatforms);
  const planBadge = meJson.plan ? ` · ${meJson.plan}` : '';
  return {
    accountLabel: `Upload-Post @${profileUser} (${platforms.join(', ')}${planBadge})`,
    profiles,
  };
}

export interface UploadPostDispatchResult {
  status: string;
  requestId?: string;
  externalUrl?: string;
  mode: 'video' | 'text';
  platforms: string[];
  quotaWarning?: string | null;
}

/**
 * Publishes either a rendered MP4 video (`POST /api/upload` multipart/form-data) or
 * a text post (`POST /api/upload_text` JSON) to one or more connected platforms in one call.
 */
export async function dispatchToUploadPost(params: {
  credentials: UploadPostCredentials;
  title: string;
  description: string;
  platforms?: string[];
  mp4Buffer?: Buffer;
  filename?: string;
  scheduledDate?: string;
  idempotencyKey?: string;
  monthlyUsed?: number;
  fetchImpl?: FetchFn;
}): Promise<UploadPostDispatchResult> {
  const fetchFn = params.fetchImpl ?? fetch;
  const apiKey = params.credentials.apiKey?.trim();
  const profileUser = params.credentials.profileUser?.trim();
  if (!apiKey || !profileUser) {
    throw new Error('Upload-Post credentials require both API Key and Profile Username.');
  }

  const platforms = parseUploadPostPlatforms(
    params.platforms?.length ? params.platforms : params.credentials.defaultPlatforms
  );
  const quota = buildUploadPostQuotaSummary(params.monthlyUsed ?? 0);

  const commonHeaders: Record<string, string> = {
    Authorization: `Apikey ${apiKey}`,
  };
  if (params.idempotencyKey) {
    commonHeaders['Idempotency-Key'] = params.idempotencyKey;
  }

  const hasVideo = Boolean(params.mp4Buffer && params.mp4Buffer.length > 0);

  let resp: Response;
  if (hasVideo && params.mp4Buffer) {
    const form = new FormData();
    form.append('user', profileUser);
    form.append('title', params.title.slice(0, 100));
    if (params.description.trim()) {
      form.append('description', params.description.slice(0, 2200));
    }
    for (const p of platforms) {
      form.append('platform[]', p);
    }
    if (params.scheduledDate) {
      form.append('scheduled_date', params.scheduledDate);
    }
    const videoBlob = new Blob([new Uint8Array(params.mp4Buffer)], { type: 'video/mp4' });
    form.append('video', videoBlob, params.filename || 'zerorun-clip.mp4');

    resp = await fetchFn(`${UPLOAD_POST_BASE_URL}/upload`, {
      method: 'POST',
      headers: commonHeaders,
      body: form,
      signal: AbortSignal.timeout(45_000),
    });
  } else {
    const bodyPayload: Record<string, unknown> = {
      user: profileUser,
      platform: platforms,
      title: (params.description || params.title).slice(0, 1000),
    };
    if (params.scheduledDate) {
      bodyPayload.scheduled_date = params.scheduledDate;
    }
    resp = await fetchFn(`${UPLOAD_POST_BASE_URL}/upload_text`, {
      method: 'POST',
      headers: {
        ...commonHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15_000),
    });
  }

  const json = (await resp.json().catch(() => ({}))) as {
    success?: boolean;
    request_id?: string;
    job_id?: string;
    url?: string;
    error?: string;
    message?: string;
    results?: Record<string, { url?: string; post_url?: string; success?: boolean }>;
  };

  if (!resp.ok || json.success === false) {
    throw new Error(
      json.error || json.message || `Upload-Post dispatch failed (HTTP ${resp.status}).`
    );
  }

  const requestId = json.request_id || json.job_id;
  const firstResultUrl = json.results
    ? Object.values(json.results).find((r) => r?.url || r?.post_url)?.url ??
      Object.values(json.results).find((r) => r?.post_url)?.post_url
    : undefined;
  const externalUrl = json.url || firstResultUrl;

  const mode = hasVideo ? 'video' : 'text';
  const suffix = quota.warning ? ` (${quota.warning})` : '';
  return {
    status: `Dispatched ${mode} via Upload-Post to [${platforms.join(', ')}]${suffix}`,
    requestId,
    externalUrl,
    mode,
    platforms,
    quotaWarning: quota.warning,
  };
}

/** Polls Upload-Post async upload status by `request_id`. */
export async function fetchUploadPostStatus(params: {
  apiKey: string;
  requestId: string;
  fetchImpl?: FetchFn;
}): Promise<Record<string, unknown>> {
  const fetchFn = params.fetchImpl ?? fetch;
  const resp = await fetchFn(
    `${UPLOAD_POST_BASE_URL}/uploadposts/status?request_id=${encodeURIComponent(params.requestId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Apikey ${params.apiKey.trim()}` },
      signal: AbortSignal.timeout(8000),
    }
  );
  const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(
      String(json.error || json.message || `Upload-Post status query failed (HTTP ${resp.status}).`)
    );
  }
  return json;
}
