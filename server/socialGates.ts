import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  PipelineRun,
  SocialAutoPostConfig,
  SocialGateField,
  SocialGateId,
  SocialGateStatus,
} from '../src/types.ts';
import { getCachedMp4Path, type MediaAspect } from './media/mediaVault.ts';
import {
  buildUploadPostQuotaSummary,
  dispatchToUploadPost,
  fetchUploadPostStatus,
  parseUploadPostPlatforms,
  verifyUploadPostCredentials,
  type UploadPostQuotaSummary,
} from './publishers/uploadPost.ts';
import { countMonthlyDispatches } from './queue/publishQueue.ts';
import { writeJsonAtomicSync } from './storage/atomicJson.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const GATES_FILE = path.join(DATA_DIR, 'social-gates.json');

interface GateDefinition {
  id: SocialGateId;
  label: string;
  category: 'direct_api' | 'creator_cms';
  engines: string;
  authType: string;
  docsHint: string;
  fields: SocialGateField[];
  envVars: string[];
}

export const SOCIAL_GATE_DEFINITIONS: GateDefinition[] = [
  {
    id: 'uploadPost',
    label: 'Upload-Post Unified Bus (22 Platforms)',
    category: 'creator_cms',
    engines: 'All Engines · 1-Call Video & Text Delivery (YouTube, IG, X, Threads, LinkedIn, Bluesky...)',
    authType: 'API Key + Profile User',
    docsHint:
      'Recommended unified publishing bus (Free tier: 2 profiles, 10 uploads/mo). Paste your Upload-Post API Key, Profile username, and comma-separated target platforms.',
    fields: [
      {
        key: 'apiKey',
        label: 'Upload-Post API Key',
        placeholder: 'eyJ... or up_live_...',
        secret: true,
        required: true,
      },
      {
        key: 'profileUser',
        label: 'Upload-Post Profile Username (`user`)',
        placeholder: 'zerorun-studio',
        required: true,
      },
      {
        key: 'defaultPlatforms',
        label: 'Default Target Platforms (comma-separated)',
        placeholder: 'youtube,instagram,x,threads',
      },
    ],
    envVars: ['UPLOAD_POST_API_KEY'],
  },
  {
    id: 'youtubeShorts',
    label: 'YouTube Data API v3',
    category: 'direct_api',
    engines: 'Engines 01 & 02 · Shorts & Pinned Comments',
    authType: 'OAuth 2.0 Token',
    docsHint:
      'Provide a Google OAuth Access Token (youtube.upload scope) or Refresh Token + Client ID/Secret to verify your YouTube channel.',
    fields: [
      {
        key: 'accessToken',
        label: 'OAuth Access Token (or leave blank if using Refresh Token)',
        placeholder: 'ya29.a0...',
        secret: true,
      },
      {
        key: 'refreshToken',
        label: 'OAuth Refresh Token (Optional for permanent GitHub/Server sync)',
        placeholder: '1//0g...',
        secret: true,
      },
      {
        key: 'clientId',
        label: 'Google OAuth Client ID (if using Refresh Token)',
        placeholder: '852109009309-....apps.googleusercontent.com',
      },
      {
        key: 'clientSecret',
        label: 'Google OAuth Client Secret (if using Refresh Token)',
        placeholder: 'GOCSPX-...',
        secret: true,
      },
    ],
    envVars: ['YOUTUBE_TOKEN_JSON', 'YOUTUBE_ACCESS_TOKEN'],
  },
  {
    id: 'xTwitter',
    label: 'X (Twitter) API v2',
    category: 'direct_api',
    engines: 'Engine 03 · Trend-Jacking & Reply Funnels',
    authType: 'OAuth 2.0 User Token',
    docsHint:
      'Enter an X API v2 OAuth 2.0 User Access Token (tweet.read, tweet.write, users.read) verified via api.twitter.com/2/users/me.',
    fields: [
      {
        key: 'accessToken',
        label: 'X OAuth 2.0 User Access Token',
        placeholder: 'Bearer / User Context Token',
        secret: true,
        required: true,
      },
    ],
    envVars: ['X_ACCESS_TOKEN', 'TWITTER_ACCESS_TOKEN'],
  },
  {
    id: 'threads',
    label: 'Threads API (Meta)',
    category: 'direct_api',
    engines: 'Engine 03 · Short Commentary Threads',
    authType: 'Threads Graph Token',
    docsHint:
      'Enter a Meta Threads Graph API long-lived User Access Token (threads_basic, threads_content_publish).',
    fields: [
      {
        key: 'accessToken',
        label: 'Threads Access Token',
        placeholder: 'THQWR...',
        secret: true,
        required: true,
      },
    ],
    envVars: ['THREADS_ACCESS_TOKEN'],
  },
  {
    id: 'tiktok',
    label: 'TikTok Content Posting API',
    category: 'direct_api',
    engines: 'Engines 01 & 02 · Vertical Shorts Sync',
    authType: 'OAuth 2.0 Creator Token',
    docsHint:
      'Enter a TikTok Open API v2 User Access Token (user.info.basic, video.publish) verified against open.tiktokapis.com.',
    fields: [
      {
        key: 'accessToken',
        label: 'TikTok Access Token',
        placeholder: 'act.example...',
        secret: true,
        required: true,
      },
    ],
    envVars: ['TIKTOK_ACCESS_TOKEN'],
  },
  {
    id: 'beehiivNewsletter',
    label: 'Beehiiv Newsletter API v2',
    category: 'direct_api',
    engines: 'Engines 03 & 04 · Newsletter Dispatch',
    authType: 'API Key + Publication ID',
    docsHint:
      'Connect your Beehiiv Publication ID (pub_...) and API Key to verify newsletter settings and push campaign drafts.',
    fields: [
      {
        key: 'publicationId',
        label: 'Publication ID',
        placeholder: 'pub_xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
        required: true,
      },
      {
        key: 'apiKey',
        label: 'Beehiiv API Key',
        placeholder: 'bh_...',
        secret: true,
        required: true,
      },
    ],
    envVars: ['BEEHIIV_API_KEY'],
  },
  {
    id: 'buffer',
    label: 'Buffer Publishing Queue',
    category: 'creator_cms',
    engines: 'All Socials · Multi-Channel Creator Scheduler',
    authType: 'Buffer Access Token',
    docsHint:
      'Connect Buffer to queue X, Threads, TikTok, Instagram, and YouTube Shorts posts from one creator calendar.',
    fields: [
      {
        key: 'accessToken',
        label: 'Buffer Access Token',
        placeholder: '1/xxxxxxxx...',
        secret: true,
        required: true,
      },
    ],
    envVars: ['BUFFER_ACCESS_TOKEN'],
  },
  {
    id: 'metricool',
    label: 'Metricool Creator Planner',
    category: 'creator_cms',
    engines: 'All Socials · Multi-Platform Auto-Scheduler',
    authType: 'User Token + Blog ID',
    docsHint:
      'Connect Metricool (X-Mc-Auth token + Brand Blog ID) to schedule creator posts across Shorts, TikTok, Reels, and X.',
    fields: [
      {
        key: 'blogId',
        label: 'Metricool Brand / Blog ID',
        placeholder: '1234567',
        required: true,
      },
      {
        key: 'userToken',
        label: 'Metricool API User Token',
        placeholder: 'X-Mc-Auth token',
        secret: true,
        required: true,
      },
    ],
    envVars: ['METRICOOL_USER_TOKEN'],
  },
  {
    id: 'ghostCms',
    label: 'Ghost CMS',
    category: 'creator_cms',
    engines: 'Engine 04 & Newsletters · Member Blog & SEO',
    authType: 'Admin API Key (id:secret)',
    docsHint:
      'Connect your Ghost publication URL and Admin API Key (from Ghost Integrations) to publish SEO articles as drafts.',
    fields: [
      {
        key: 'siteUrl',
        label: 'Ghost Site URL',
        placeholder: 'https://your-publication.ghost.io',
        required: true,
      },
      {
        key: 'adminApiKey',
        label: 'Ghost Admin API Key (id:secret)',
        placeholder: '65f1a...:8b4c9e...',
        secret: true,
        required: true,
      },
    ],
    envVars: ['GHOST_ADMIN_API_KEY'],
  },
  {
    id: 'wordpress',
    label: 'WordPress REST CMS',
    category: 'creator_cms',
    engines: 'Engine 04 · Programmatic SEO Articles',
    authType: 'Application Password',
    docsHint:
      'Connect any WordPress site via HTTPS URL, Username, and an Application Password to push SEO guides directly to Drafts.',
    fields: [
      {
        key: 'siteUrl',
        label: 'WordPress Site URL',
        placeholder: 'https://yourdomain.com',
        required: true,
      },
      {
        key: 'username',
        label: 'WordPress Username',
        placeholder: 'editor',
        required: true,
      },
      {
        key: 'appPassword',
        label: 'Application Password',
        placeholder: 'xxxx xxxx xxxx xxxx xxxx xxxx',
        secret: true,
        required: true,
      },
    ],
    envVars: ['WORDPRESS_APP_PASSWORD'],
  },
  {
    id: 'webhookBridge',
    label: 'Zapier / Make / n8n / Ayrshare Gate',
    category: 'creator_cms',
    engines: 'Universal Bridge · Publer, Late, Notion, Hootsuite',
    authType: 'HTTPS Webhook URL',
    docsHint:
      'Connect any automation router (Zapier, Make.com, n8n, Ayrshare, Publer, Notion webhook) to manage posts anywhere.',
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook Endpoint URL (HTTPS)',
        placeholder: 'https://hooks.zapier.com/hooks/catch/...',
        required: true,
      },
      {
        key: 'bearerSecret',
        label: 'Optional Authorization Header Secret',
        placeholder: 'Optional shared secret',
        secret: true,
      },
    ],
    envVars: ['CREATOR_WEBHOOK_URL'],
  },
];

interface StoredGateRecord {
  connected: boolean;
  accountLabel?: string;
  lastVerifiedAt?: string;
  lastError?: string;
  credentials?: Record<string, string>;
}

type StoredGatesMap = Partial<Record<SocialGateId, StoredGateRecord>>;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadStoredGates(): StoredGatesMap {
  ensureDataDir();
  if (!fs.existsSync(GATES_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(GATES_FILE, 'utf-8')) as StoredGatesMap;
  } catch {
    return {};
  }
}

function saveStoredGates(map: StoredGatesMap): void {
  writeJsonAtomicSync(GATES_FILE, map);
}

/** Server-only credential lookup for internal routes/workers; never return raw secrets to clients. */
export function getStoredGateCredentials(id: SocialGateId): Record<string, string> {
  const stored = loadStoredGates();
  return { ...(stored[id]?.credentials ?? {}) };
}

function assertSafeExternalHttpsUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('URL must start with https://');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host === '::1' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    throw new Error('Private or loopback hostnames are not allowed.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function createGhostAdminJwt(adminApiKey: string): string {
  const parts = adminApiKey.trim().split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Ghost Admin API Key must be formatted as "id:secret".');
  }
  const [id, secretHex] = parts;
  const iat = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: id })).toString(
    'base64url'
  );
  const payload = Buffer.from(
    JSON.stringify({ iat, exp: iat + 300, aud: '/admin/' })
  ).toString('base64url');
  const hmac = crypto
    .createHmac('sha256', Buffer.from(secretHex, 'hex'))
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${hmac}`;
}

export function getPublicSocialGates(): SocialGateStatus[] {
  const stored = loadStoredGates();
  return SOCIAL_GATE_DEFINITIONS.map((def) => {
    const rec = stored[def.id];
    const hasEnv = def.envVars.some((name) => Boolean(process.env[name]?.trim()));
    const connected = Boolean(rec?.connected || hasEnv);
    return {
      id: def.id,
      label: def.label,
      category: def.category,
      engines: def.engines,
      authType: def.authType,
      docsHint: def.docsHint,
      fields: def.fields,
      connected,
      accountLabel: rec?.accountLabel ?? (hasEnv ? 'Configured via Server Env' : undefined),
      lastVerifiedAt: rec?.lastVerifiedAt,
      lastError: rec?.lastError,
    };
  });
}

export function computeSocialConnectionSummary(
  socialAutoPost?: SocialAutoPostConfig
): {
  connectedCount: number;
  activeConnectedCount: number;
  isEffectivelyActive: boolean;
} {
  const gates = getPublicSocialGates();
  const connectedIds = new Set(gates.filter((g) => g.connected).map((g) => g.id));
  const connectedCount = connectedIds.size;

  if (!socialAutoPost?.masterEnabled || connectedCount === 0) {
    return {
      connectedCount,
      activeConnectedCount: 0,
      isEffectivelyActive: false,
    };
  }

  const directChannelKeys: Array<keyof Omit<SocialAutoPostConfig, 'masterEnabled'>> = [
    'youtubeShorts',
    'xTwitter',
    'threads',
    'tiktok',
    'beehiivNewsletter',
  ];
  const connectedDirectActive = directChannelKeys.filter(
    (k) => socialAutoPost[k] && connectedIds.has(k)
  ).length;
  const connectedCmsCount = gates.filter(
    (g) => g.connected && g.category === 'creator_cms'
  ).length;

  const activeConnectedCount = connectedDirectActive + connectedCmsCount;
  return {
    connectedCount,
    activeConnectedCount,
    isEffectivelyActive: activeConnectedCount > 0,
  };
}

export async function connectAndVerifySocialGate(
  id: SocialGateId,
  rawCredentials: Record<string, string>
): Promise<{ gate: SocialGateStatus; gates: SocialGateStatus[] }> {
  const def = SOCIAL_GATE_DEFINITIONS.find((d) => d.id === id);
  if (!def) {
    throw new Error(`Unknown social/CMS gate: ${id}`);
  }

  const creds: Record<string, string> = {};
  for (const field of def.fields) {
    const val = (rawCredentials[field.key] ?? '').trim();
    if (field.required && !val) {
      throw new Error(`${field.label} is required.`);
    }
    if (val) creds[field.key] = val;
  }

  let accountLabel = 'Verified Connection';

  try {
    if (id === 'uploadPost') {
      const verified = await verifyUploadPostCredentials({
        credentials: {
          apiKey: creds.apiKey,
          profileUser: creds.profileUser,
          defaultPlatforms: creds.defaultPlatforms,
        },
      });
      accountLabel = verified.accountLabel;
    } else if (id === 'youtubeShorts') {
      let token = creds.accessToken ?? '';
      if (!token && creds.refreshToken && creds.clientId && creds.clientSecret) {
        const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: creds.clientId,
            client_secret: creds.clientSecret,
            refresh_token: creds.refreshToken,
            grant_type: 'refresh_token',
          }),
          signal: AbortSignal.timeout(8000),
        });
        const tokenJson = (await tokenResp.json().catch(() => ({}))) as {
          access_token?: string;
          error_description?: string;
          error?: string;
        };
        if (!tokenResp.ok || !tokenJson.access_token) {
          throw new Error(
            tokenJson.error_description || tokenJson.error || `OAuth refresh failed (${tokenResp.status})`
          );
        }
        token = tokenJson.access_token;
      }

      if (!token) {
        throw new Error('Provide an OAuth Access Token or Refresh Token + Client credentials.');
      }

      const ytResp = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const ytJson = (await ytResp.json().catch(() => ({}))) as {
        items?: Array<{ snippet?: { title?: string } }>;
        error?: { message?: string };
      };
      if (!ytResp.ok) {
        throw new Error(ytJson.error?.message ?? `YouTube API returned HTTP ${ytResp.status}`);
      }
      accountLabel = ytJson.items?.[0]?.snippet?.title || 'YouTube Channel Verified';
    } else if (id === 'xTwitter') {
      const resp = await fetch('https://api.twitter.com/2/users/me', {
        headers: { Authorization: `Bearer ${creds.accessToken}` },
        signal: AbortSignal.timeout(8000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        data?: { username?: string };
        detail?: string;
        title?: string;
      };
      if (!resp.ok || !json.data) {
        throw new Error(json.detail || json.title || `X API returned HTTP ${resp.status}`);
      }
      accountLabel = `@${json.data.username ?? 'x-account'}`;
    } else if (id === 'threads') {
      const resp = await fetch(
        `https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(
          creds.accessToken
        )}`,
        { signal: AbortSignal.timeout(8000) }
      );
      const json = (await resp.json().catch(() => ({}))) as {
        username?: string;
        id?: string;
        error?: { message?: string };
      };
      if (!resp.ok || !json.id) {
        throw new Error(json.error?.message ?? `Threads API returned HTTP ${resp.status}`);
      }
      accountLabel = json.username ? `@${json.username}` : `Threads ID ${json.id}`;
    } else if (id === 'tiktok') {
      const resp = await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',
        {
          headers: { Authorization: `Bearer ${creds.accessToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const json = (await resp.json().catch(() => ({}))) as {
        data?: { user?: { display_name?: string } };
        error?: { message?: string; code?: string };
      };
      if (!resp.ok || (json.error?.code && json.error.code !== 'ok')) {
        throw new Error(json.error?.message ?? `TikTok API returned HTTP ${resp.status}`);
      }
      accountLabel = json.data?.user?.display_name || 'TikTok Creator Verified';
    } else if (id === 'beehiivNewsletter') {
      const resp = await fetch(
        `https://api.beehiiv.com/v2/publications/${encodeURIComponent(creds.publicationId)}`,
        {
          headers: { Authorization: `Bearer ${creds.apiKey}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const json = (await resp.json().catch(() => ({}))) as {
        data?: { name?: string };
        errors?: Array<{ message?: string }>;
      };
      if (!resp.ok) {
        throw new Error(
          json.errors?.[0]?.message ?? `Beehiiv API returned HTTP ${resp.status}`
        );
      }
      accountLabel = json.data?.name || creds.publicationId;
    } else if (id === 'buffer') {
      const resp = await fetch(
        `https://api.bufferapp.com/1/user.json?access_token=${encodeURIComponent(creds.accessToken)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      const json = (await resp.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        error?: string;
      };
      if (!resp.ok || json.error) {
        throw new Error(json.error ?? `Buffer API returned HTTP ${resp.status}`);
      }
      accountLabel = json.name || `Buffer (${json.id ?? 'connected'})`;
    } else if (id === 'metricool') {
      const resp = await fetch(
        `https://app.metricool.com/api/admin/simpleProfiles?blogId=${encodeURIComponent(
          creds.blogId
        )}`,
        {
          headers: { 'X-Mc-Auth': creds.userToken },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!resp.ok) {
        throw new Error(`Metricool API returned HTTP ${resp.status}`);
      }
      accountLabel = `Metricool Blog #${creds.blogId}`;
    } else if (id === 'ghostCms') {
      const baseUrl = assertSafeExternalHttpsUrl(creds.siteUrl);
      const jwt = createGhostAdminJwt(creds.adminApiKey);
      const resp = await fetch(`${baseUrl}/ghost/api/admin/site/`, {
        headers: { Authorization: `Ghost ${jwt}` },
        signal: AbortSignal.timeout(8000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        site?: { title?: string };
        errors?: Array<{ message?: string }>;
      };
      if (!resp.ok) {
        throw new Error(json.errors?.[0]?.message ?? `Ghost Admin API returned HTTP ${resp.status}`);
      }
      accountLabel = json.site?.title || baseUrl;
      creds.siteUrl = baseUrl;
    } else if (id === 'wordpress') {
      const baseUrl = assertSafeExternalHttpsUrl(creds.siteUrl);
      const basic = Buffer.from(`${creds.username}:${creds.appPassword}`).toString('base64');
      const resp = await fetch(`${baseUrl}/wp-json/wp/v2/users/me`, {
        headers: { Authorization: `Basic ${basic}` },
        signal: AbortSignal.timeout(8000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        name?: string;
        slug?: string;
        message?: string;
      };
      if (!resp.ok) {
        throw new Error(json.message ?? `WordPress REST API returned HTTP ${resp.status}`);
      }
      accountLabel = `${json.name || creds.username} @ ${new URL(baseUrl).hostname}`;
      creds.siteUrl = baseUrl;
    } else if (id === 'webhookBridge') {
      const webhookUrl = assertSafeExternalHttpsUrl(creds.webhookUrl);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (creds.bearerSecret) {
        headers.Authorization = `Bearer ${creds.bearerSecret}`;
      }
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          event: 'zerorun.gate_verify',
          studio: 'ZeroRun Studio',
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        throw new Error(`Webhook endpoint returned HTTP ${resp.status}`);
      }
      accountLabel = `Webhook (${new URL(webhookUrl).hostname})`;
      creds.webhookUrl = webhookUrl;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Verification request failed.';
    const stored = loadStoredGates();
    stored[id] = {
      connected: false,
      lastError: message,
      lastVerifiedAt: new Date().toISOString(),
    };
    saveStoredGates(stored);
    throw new Error(message);
  }

  const stored = loadStoredGates();
  stored[id] = {
    connected: true,
    accountLabel,
    lastVerifiedAt: new Date().toISOString(),
    credentials: creds,
  };
  saveStoredGates(stored);

  const gates = getPublicSocialGates();
  const gate = gates.find((g) => g.id === id)!;
  return { gate, gates };
}

export function disconnectSocialGate(id: SocialGateId): SocialGateStatus[] {
  const stored = loadStoredGates();
  delete stored[id];
  saveStoredGates(stored);
  return getPublicSocialGates();
}

function buildRunPostPayload(run: PipelineRun): { title: string; bodyText: string; tags: string[] } {
  const a = run.artifact;
  if (a.kind === 'satire-commentary') {
    const draft = a.drafts[a.winningDraftIndex] ?? a.drafts[0];
    return {
      title: a.youtubeTitle || run.topicTitle,
      bodyText: `${draft?.hook ?? ''}\n\n${draft?.script ?? ''}\n\n${a.pinnedComment}`.trim(),
      tags: a.tags,
    };
  }
  if (a.kind === 'vintage-comic') {
    return {
      title: a.youtubeTitle || a.episodeTitle,
      bodyText: `${a.narrationScript}\n\n${a.posterPrintCta}`.trim(),
      tags: a.tags,
    };
  }
  if (a.kind === 'trend-jacking') {
    return {
      title: run.topicTitle,
      bodyText: `${a.selectedPost}\n\n${a.replyFunnelHook}`.trim(),
      tags: a.targetPlatforms,
    };
  }
  return {
    title: a.pageTitle,
    bodyText: a.markdownContent,
    tags: [a.targetKeyword],
  };
}

export function getUploadPostQuotaSummary(): UploadPostQuotaSummary {
  const used = countMonthlyDispatches('uploadPost');
  return buildUploadPostQuotaSummary(used);
}

export async function checkUploadPostJobStatus(requestId: string): Promise<Record<string, unknown>> {
  const stored = loadStoredGates();
  const apiKey = stored.uploadPost?.credentials?.apiKey || process.env.UPLOAD_POST_API_KEY || '';
  if (!apiKey) {
    throw new Error('Upload-Post is not connected.');
  }
  return fetchUploadPostStatus({ apiKey, requestId });
}

export async function dispatchRunToGate(
  id: SocialGateId,
  run: PipelineRun,
  options?: {
    platforms?: string[];
    aspect?: MediaAspect;
    idempotencyKey?: string;
    scheduledDate?: string;
  }
): Promise<{ status: string; externalUrl?: string; requestId?: string }> {
  const stored = loadStoredGates();
  const rec = stored[id];
  const envUploadPostKey = id === 'uploadPost' ? process.env.UPLOAD_POST_API_KEY?.trim() : '';
  const envUploadPostUser = id === 'uploadPost' ? process.env.UPLOAD_POST_USER?.trim() : '';

  const creds: Record<string, string> | undefined =
    rec?.connected && rec.credentials
      ? rec.credentials
      : envUploadPostKey && envUploadPostUser
        ? {
            apiKey: envUploadPostKey,
            profileUser: envUploadPostUser,
            defaultPlatforms: process.env.UPLOAD_POST_PLATFORMS || 'youtube,x',
          }
        : undefined;

  if (!creds) {
    throw new Error(`${id} is not connected with verified credentials.`);
  }

  const payload = buildRunPostPayload(run);

  if (id === 'uploadPost') {
    const isVideoEngine =
      run.artifact.kind === 'satire-commentary' || run.artifact.kind === 'vintage-comic';
    const aspect: MediaAspect = options?.aspect ?? '9:16';
    const cachedMp4Path = isVideoEngine ? getCachedMp4Path(run.id, aspect) : null;
    const mp4Buffer = cachedMp4Path ? fs.readFileSync(cachedMp4Path) : undefined;
    const platforms = parseUploadPostPlatforms(
      options?.platforms?.length ? options.platforms : creds.defaultPlatforms,
      isVideoEngine ? ['youtube', 'instagram'] : ['x', 'threads']
    );
    const monthlyUsed = countMonthlyDispatches('uploadPost');
    const result = await dispatchToUploadPost({
      credentials: {
        apiKey: creds.apiKey,
        profileUser: creds.profileUser,
        defaultPlatforms: creds.defaultPlatforms,
      },
      title: payload.title,
      description: payload.bodyText,
      platforms,
      mp4Buffer,
      filename: `zerorun-${run.id}-${aspect.replace(':', 'x')}.mp4`,
      scheduledDate: options?.scheduledDate,
      idempotencyKey: options?.idempotencyKey,
      monthlyUsed,
    });
    return {
      status: result.status,
      externalUrl: result.externalUrl,
      requestId: result.requestId,
    };
  }

  if (id === 'webhookBridge') {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (creds.bearerSecret) headers.Authorization = `Bearer ${creds.bearerSecret}`;
    const resp = await fetch(creds.webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        event: 'zerorun.publish_content',
        runId: run.id,
        engineId: run.engineId,
        criticScore: run.finalScore,
        title: payload.title,
        body: payload.bodyText,
        tags: payload.tags,
        createdAt: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      throw new Error(`Webhook dispatch failed (HTTP ${resp.status})`);
    }
    return { status: 'Dispatched JSON payload to automation webhook.' };
  }

  if (id === 'ghostCms') {
    const jwt = createGhostAdminJwt(creds.adminApiKey);
    const resp = await fetch(`${creds.siteUrl}/ghost/api/admin/posts/`, {
      method: 'POST',
      headers: {
        Authorization: `Ghost ${jwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        posts: [
          {
            title: payload.title,
            status: 'draft',
            mobiledoc: JSON.stringify({
              version: '0.3.1',
              markups: [],
              atoms: [],
              cards: [['markdown', { markdown: payload.bodyText }]],
              sections: [[10, 0]],
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(10000),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      posts?: Array<{ url?: string; id?: string }>;
      errors?: Array<{ message?: string }>;
    };
    if (!resp.ok) {
      throw new Error(json.errors?.[0]?.message ?? `Ghost post creation failed (${resp.status})`);
    }
    return {
      status: 'Created draft post in Ghost CMS.',
      externalUrl: json.posts?.[0]?.url,
    };
  }

  if (id === 'wordpress') {
    const basic = Buffer.from(`${creds.username}:${creds.appPassword}`).toString('base64');
    const resp = await fetch(`${creds.siteUrl}/wp-json/wp/v2/posts`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: payload.title,
        content: payload.bodyText,
        status: 'draft',
      }),
      signal: AbortSignal.timeout(10000),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      link?: string;
      message?: string;
    };
    if (!resp.ok) {
      throw new Error(json.message ?? `WordPress draft failed (HTTP ${resp.status})`);
    }
    return {
      status: 'Created draft post in WordPress.',
      externalUrl: json.link,
    };
  }

  if (id === 'xTwitter') {
    const resp = await fetch('https://api.twitter.com/2/tweets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: payload.bodyText.slice(0, 280) }),
      signal: AbortSignal.timeout(10000),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      data?: { id?: string };
      detail?: string;
    };
    if (!resp.ok || !json.data?.id) {
      throw new Error(json.detail ?? `X post failed (HTTP ${resp.status})`);
    }
    return {
      status: 'Published post to X.',
      externalUrl: `https://x.com/i/web/status/${json.data.id}`,
    };
  }

  if (id === 'beehiivNewsletter') {
    const resp = await fetch(
      `https://api.beehiiv.com/v2/publications/${encodeURIComponent(creds.publicationId)}/posts`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: payload.title,
          subtitle: `Generated via ZeroRun (${run.engineId})`,
          body_content: payload.bodyText,
          status: 'draft',
        }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!resp.ok) {
      throw new Error(`Beehiiv draft creation failed (HTTP ${resp.status})`);
    }
    return { status: 'Created draft issue in Beehiiv.' };
  }

  throw new Error(
    `${id} media upload runs via the rendered MP4 pipeline (GitHub Actions / Playback Suite export).`
  );
}
