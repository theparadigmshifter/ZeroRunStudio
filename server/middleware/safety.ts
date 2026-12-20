import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Returns true only for local loopback bind addresses (`127.0.0.1`, `localhost`, `::1`). */
export function isLoopbackBindHost(host: string): boolean {
  const normalized = String(host ?? '').trim().toLowerCase();
  return LOOPBACK_HOSTS.has(normalized);
}

/**
 * Resolves the Express listen host (default `127.0.0.1`) and fails closed on startup
 * if configured to bind a non-loopback interface (e.g. `0.0.0.0`) without `STUDIO_API_TOKEN`.
 */
export function resolveSafeServerBind(env: NodeJS.ProcessEnv = process.env): {
  host: string;
  isLoopback: boolean;
} {
  const host = (env.HOST ?? '').trim() || '127.0.0.1';
  const isLoopback = isLoopbackBindHost(host);
  const apiToken = (env.STUDIO_API_TOKEN ?? '').trim();

  if (!isLoopback && !apiToken) {
    throw new Error(
      `Refusing to bind ZeroRun Studio to non-loopback host "${host}" without STUDIO_API_TOKEN configured. Set STUDIO_API_TOKEN or bind HOST=127.0.0.1.`
    );
  }

  return { host, isLoopback };
}

/** Extracts normalized `scheme://host[:port]` origin string, or null if invalid. */
export function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** Collects extra allowed origins from APP_URL and comma-separated ALLOWED_ORIGINS env vars. */
export function resolveAllowedOriginsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const rawList: string[] = [];
  if (env.APP_URL) rawList.push(env.APP_URL);
  if (env.ALLOWED_ORIGINS) {
    rawList.push(...env.ALLOWED_ORIGINS.split(','));
  }
  const normalized = new Set<string>();
  for (const item of rawList) {
    const origin = normalizeOrigin(item);
    if (origin) normalized.add(origin);
  }
  return Array.from(normalized);
}

/**
 * Checks whether a browser `Origin` header is allowed to mutate local Studio APIs.
 * Always permits loopback origins (`localhost`, `127.0.0.1`, `[::1]`) and any explicitly
 * configured origins (`APP_URL` / `ALLOWED_ORIGINS`).
 */
export function isAllowedOrigin(origin: string, allowedExtra: string[] = []): boolean {
  const norm = normalizeOrigin(origin);
  if (!norm) return false;
  try {
    const parsed = new URL(norm);
    if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      return true;
    }
  } catch {
    return false;
  }
  return allowedExtra.some((allowed) => normalizeOrigin(allowed) === norm);
}

/** Constant-time token comparison to avoid timing side-channels. */
export function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Extracts bearer or X-Studio-Token header value from an Express request. */
export function extractApiToken(req: Pick<Request, 'headers'>): string {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) return match[1].trim();
  }
  const studioHeader = req.headers['x-studio-token'];
  if (typeof studioHeader === 'string' && studioHeader.trim()) {
    return studioHeader.trim();
  }
  return '';
}

export interface ApiSafetyOptions {
  /** Optional static API token. Defaults to `process.env.STUDIO_API_TOKEN`. */
  token?: string;
  /** Additional allowed browser origins beyond localhost/loopback. */
  allowedOrigins?: string[];
}

/**
 * Lightweight local/CI safety middleware for `/api/*`:
 * 1. If `STUDIO_API_TOKEN` is configured, enforces Bearer or `X-Studio-Token` auth.
 * 2. Blocks cross-site browser CSRF mutations (`POST`/`PUT`/`PATCH`/`DELETE`) coming
 *    from untrusted `Origin` headers while allowing localhost and configured `APP_URL`.
 */
export function createApiSafetyMiddleware(opts: ApiSafetyOptions = {}) {
  const configuredToken = (opts.token ?? process.env.STUDIO_API_TOKEN ?? '').trim();
  const allowedOrigins = opts.allowedOrigins ?? resolveAllowedOriginsFromEnv();

  return function apiSafetyMiddleware(req: Request, res: Response, next: NextFunction): void {
    const reqPath = req.path || req.originalUrl || '';
    if (!reqPath.startsWith('/api/')) {
      next();
      return;
    }

    const isSignedWebhook = reqPath.startsWith('/api/treasury/webhooks/');
    if (configuredToken && !isSignedWebhook) {
      const provided = extractApiToken(req);
      if (!provided || !constantTimeTokenMatch(provided, configuredToken)) {
        res.status(401).json({
          error: 'Unauthorized: valid STUDIO_API_TOKEN required (Bearer or X-Studio-Token).',
        });
        return;
      }
    }

    if (MUTATING_METHODS.has(req.method.toUpperCase())) {
      const originHeader = req.headers['origin'];
      if (typeof originHeader === 'string' && originHeader.trim()) {
        if (!isAllowedOrigin(originHeader, allowedOrigins)) {
          res.status(403).json({
            error: `Blocked cross-site mutation from untrusted origin (${originHeader}). Configure ALLOWED_ORIGINS if intentional.`,
          });
          return;
        }
      }
    }

    next();
  };
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  label?: string;
  /** Injectable clock for deterministic unit testing. */
  now?: () => number;
  /** Optional predicate to select which requests are rate-limited. */
  match?: (req: Request) => boolean;
}

/**
 * Zero-dependency sliding-window in-memory rate limiter for high-cost AI, media render,
 * and external publishing dispatch routes.
 */
export function createRateLimiter(opts: RateLimiterOptions) {
  const { windowMs, maxRequests, label = 'API', now = Date.now, match } = opts;
  const buckets = new Map<string, number[]>();
  let lastPruneMs = now();

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (match && !match(req)) {
      next();
      return;
    }

    const currentMs = now();
    const cutoff = currentMs - windowMs;

    // Periodically clear expired buckets so memory stays bounded
    if (currentMs - lastPruneMs > windowMs) {
      for (const [k, stamps] of buckets.entries()) {
        const fresh = stamps.filter((t) => t > cutoff);
        if (fresh.length === 0) buckets.delete(k);
        else buckets.set(k, fresh);
      }
      lastPruneMs = currentMs;
    }

    const clientKey =
      (typeof req.ip === 'string' && req.ip) ||
      (typeof req.headers['x-forwarded-for'] === 'string' &&
        req.headers['x-forwarded-for'].split(',')[0].trim()) ||
      'local';

    const existing = (buckets.get(clientKey) ?? []).filter((t) => t > cutoff);
    if (existing.length >= maxRequests) {
      const oldestInWindow = existing[0] ?? currentMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestInWindow + windowMs - currentMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `${label} rate limit exceeded (${maxRequests} requests per ${Math.round(windowMs / 1000)}s). Retry in ${retryAfterSec}s.`,
        retryAfterSec,
      });
      return;
    }

    existing.push(currentMs);
    buckets.set(clientKey, existing);
    next();
  };
}

const HEAVY_ENDPOINT_PATTERNS = [
  /^\/api\/agents\/run$/,
  /^\/api\/engines\/run-stream$/,
  /^\/api\/workflow\/run$/,
  /^\/api\/voiceover\/synthesize$/,
  /^\/api\/runs\/[^/]+\/render-mp4$/,
  /^\/api\/social-gates\/[^/]+\/dispatch$/,
  /^\/api\/publish-queue\/(enqueue|process)$/,
  /^\/api\/analytics\/tune$/,
  /^\/api\/treasury\/(import-csv|promotions\/generate)$/,
];

/** Default rate limiter protecting expensive AI generation, FFmpeg rendering, and external dispatch. */
export function createHeavyEndpointRateLimiter(opts: Partial<RateLimiterOptions> = {}) {
  return createRateLimiter({
    windowMs: opts.windowMs ?? 60_000,
    maxRequests: opts.maxRequests ?? 30,
    label: opts.label ?? 'Studio heavy pipeline',
    now: opts.now,
    match: (req) =>
      req.method.toUpperCase() === 'POST' &&
      HEAVY_ENDPOINT_PATTERNS.some((re) => re.test(req.path || '')),
  });
}
