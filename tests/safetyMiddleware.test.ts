import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NextFunction, Request, Response } from 'express';
import {
  createApiSafetyMiddleware,
  createHeavyEndpointRateLimiter,
  createRateLimiter,
  isAllowedOrigin,
  isLoopbackBindHost,
  resolveSafeServerBind,
} from '../server/middleware/safety.ts';

function runMiddleware(
  mw: (req: Request, res: Response, next: NextFunction) => void,
  opts: {
    method?: string;
    path?: string;
    headers?: Record<string, string>;
    ip?: string;
  } = {}
): { nextCalled: boolean; statusCode: number; body: unknown; headers: Record<string, string> } {
  let nextCalled = false;
  let statusCode = 200;
  let body: unknown = null;
  const resHeaders: Record<string, string> = {};

  const req = {
    method: opts.method ?? 'GET',
    path: opts.path ?? '/api/state',
    originalUrl: opts.path ?? '/api/state',
    headers: opts.headers ?? {},
    ip: opts.ip ?? '127.0.0.1',
  } as unknown as Request;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
    setHeader(k: string, v: string) {
      resHeaders[k] = String(v);
    },
  } as unknown as Response;

  mw(req, res, () => {
    nextCalled = true;
  });

  return { nextCalled, statusCode, body, headers: resHeaders };
}

describe('server/middleware/safety origin and token guard', () => {
  it('allows loopback origins and configured extra origins while rejecting external origins', () => {
    assert.equal(isAllowedOrigin('http://localhost:3000'), true);
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true);
    assert.equal(isAllowedOrigin('http://[::1]:3000'), true);
    assert.equal(isAllowedOrigin('https://studio.example.com', ['https://studio.example.com']), true);
    assert.equal(isAllowedOrigin('https://evil.attacker.test'), false);
    assert.equal(isAllowedOrigin('not-a-url'), false);
  });

  it('blocks cross-site browser mutations on /api/* while allowing localhost and non-browser CLI', () => {
    const mw = createApiSafetyMiddleware({ token: '', allowedOrigins: [] });

    const evilPost = runMiddleware(mw, {
      method: 'POST',
      path: '/api/agents/run',
      headers: { origin: 'https://evil.attacker.test' },
    });
    assert.equal(evilPost.nextCalled, false);
    assert.equal(evilPost.statusCode, 403);

    const localPost = runMiddleware(mw, {
      method: 'POST',
      path: '/api/agents/run',
      headers: { origin: 'http://localhost:3000' },
    });
    assert.equal(localPost.nextCalled, true);

    const cliPost = runMiddleware(mw, {
      method: 'POST',
      path: '/api/agents/run',
      headers: {},
    });
    assert.equal(cliPost.nextCalled, true);

    const externalGet = runMiddleware(mw, {
      method: 'GET',
      path: '/api/state',
      headers: { origin: 'https://evil.attacker.test' },
    });
    assert.equal(externalGet.nextCalled, true);
  });

  it('enforces STUDIO_API_TOKEN via Bearer or X-Studio-Token when configured', () => {
    const mw = createApiSafetyMiddleware({ token: 'super-secret-token', allowedOrigins: [] });

    const missing = runMiddleware(mw, { method: 'GET', path: '/api/state' });
    assert.equal(missing.nextCalled, false);
    assert.equal(missing.statusCode, 401);

    const wrong = runMiddleware(mw, {
      method: 'GET',
      path: '/api/state',
      headers: { authorization: 'Bearer wrong-token' },
    });
    assert.equal(wrong.nextCalled, false);
    assert.equal(wrong.statusCode, 401);

    const validBearer = runMiddleware(mw, {
      method: 'GET',
      path: '/api/state',
      headers: { authorization: 'Bearer super-secret-token' },
    });
    assert.equal(validBearer.nextCalled, true);

    const validCustom = runMiddleware(mw, {
      method: 'POST',
      path: '/api/workflow/run',
      headers: { 'x-studio-token': 'super-secret-token' },
    });
    assert.equal(validCustom.nextCalled, true);

    const nonApi = runMiddleware(mw, { method: 'GET', path: '/index.html' });
    assert.equal(nonApi.nextCalled, true);
  });
});

describe('server/middleware/safety rate limiter', () => {
  it('enforces sliding-window limit, sets Retry-After, and resets after window passes', () => {
    let clockMs = 1_000_000;
    const limiter = createRateLimiter({
      windowMs: 10_000,
      maxRequests: 2,
      label: 'Test',
      now: () => clockMs,
    });

    assert.equal(runMiddleware(limiter, { method: 'POST', path: '/api/agents/run' }).nextCalled, true);
    clockMs += 1000;
    assert.equal(runMiddleware(limiter, { method: 'POST', path: '/api/agents/run' }).nextCalled, true);

    const blocked = runMiddleware(limiter, { method: 'POST', path: '/api/agents/run' });
    assert.equal(blocked.nextCalled, false);
    assert.equal(blocked.statusCode, 429);
    assert.ok(Number(blocked.headers['Retry-After']) >= 1);

    clockMs += 10_000;
    assert.equal(runMiddleware(limiter, { method: 'POST', path: '/api/agents/run' }).nextCalled, true);
  });

  it('scopes heavy endpoint limiter only to heavy POST routes', () => {
    let clockMs = 5_000_000;
    const heavy = createHeavyEndpointRateLimiter({ maxRequests: 1, windowMs: 60_000, now: () => clockMs });

    assert.equal(runMiddleware(heavy, { method: 'POST', path: '/api/workflow/run' }).nextCalled, true);
    const secondHeavy = runMiddleware(heavy, { method: 'POST', path: '/api/social-gates/xTwitter/dispatch' });
    assert.equal(secondHeavy.nextCalled, false);
    assert.equal(secondHeavy.statusCode, 429);

    // Lightweight GET endpoints are never blocked by the heavy limiter
    assert.equal(runMiddleware(heavy, { method: 'GET', path: '/api/state' }).nextCalled, true);
  });
});

describe('server/middleware/safety fail-closed server bind host guard', () => {
  it('recognizes loopback bind hosts and rejects wildcard/LAN interfaces', () => {
    assert.equal(isLoopbackBindHost('127.0.0.1'), true);
    assert.equal(isLoopbackBindHost('localhost'), true);
    assert.equal(isLoopbackBindHost('::1'), true);
    assert.equal(isLoopbackBindHost('[::1]'), true);
    assert.equal(isLoopbackBindHost('0.0.0.0'), false);
    assert.equal(isLoopbackBindHost('::'), false);
    assert.equal(isLoopbackBindHost('192.168.1.42'), false);
  });

  it('defaults to 127.0.0.1 and throws on startup if bound non-loopback without STUDIO_API_TOKEN', () => {
    const def = resolveSafeServerBind({});
    assert.equal(def.host, '127.0.0.1');
    assert.equal(def.isLoopback, true);

    assert.throws(
      () => resolveSafeServerBind({ HOST: '0.0.0.0' }),
      /STUDIO_API_TOKEN/
    );
    assert.throws(
      () => resolveSafeServerBind({ HOST: '0.0.0.0', STUDIO_API_TOKEN: '   ' }),
      /STUDIO_API_TOKEN/
    );

    const safeLan = resolveSafeServerBind({
      HOST: '0.0.0.0',
      STUDIO_API_TOKEN: 'prod-token-123',
    });
    assert.equal(safeLan.host, '0.0.0.0');
    assert.equal(safeLan.isLoopback, false);
  });
});
