/**
 * Durable Local Publish Queue (`.data/publish-queue.json`).
 *
 * Guarantees:
 * - Atomic crash-safe persistence + serialized async writes (`atomicJson.ts`).
 * - Idempotency per `(runId, gateId, platforms)` so retries never double-post.
 * - Server-side `evaluatePreDeliveryReport` & Kill-Switch enforcement before every dispatch.
 * - Exponential backoff retries on transient upstream failures.
 */

import crypto from 'crypto';
import path from 'path';
import type {
  HistoryEntry,
  PipelineRun,
  SocialGateId,
  SocialGateStatus,
  StudioConfig,
} from '../../src/types.ts';
import { evaluatePreDeliveryReport } from '../../src/lib/deliveryValidation.ts';
import type { MediaAspect } from '../media/mediaVault.ts';
import {
  enqueueFileWrite,
  readJsonSafeSync,
  writeJsonAtomicSync,
} from '../storage/atomicJson.ts';

export type PublishJobStatus = 'queued' | 'dispatching' | 'published' | 'failed' | 'canceled';

export interface PublishJob {
  id: string;
  idempotencyKey: string;
  runId: string;
  gateId: SocialGateId;
  platforms?: string[];
  aspect?: MediaAspect;
  scheduledFor?: string;
  status: PublishJobStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt?: string;
  lastError?: string;
  statusMessage?: string;
  requestId?: string;
  externalUrl?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface PublishDispatchResult {
  status: string;
  externalUrl?: string;
  requestId?: string;
  retryable?: boolean;
}

export interface ProcessPublishDeps {
  loadContext: (runId: string) => {
    run?: PipelineRun;
    config: StudioConfig;
    socialGates: SocialGateStatus[];
    history: HistoryEntry[];
  };
  dispatch: (job: PublishJob, run: PipelineRun) => Promise<PublishDispatchResult>;
  now?: () => Date;
}

const DEFAULT_QUEUE_PATH = path.resolve(process.cwd(), '.data', 'publish-queue.json');
const MAX_STORED_JOBS = 250;

export function buildPublishIdempotencyKey(params: {
  runId: string;
  gateId: SocialGateId;
  platforms?: string[];
  aspect?: MediaAspect;
}): string {
  const platKey = (params.platforms ?? [])
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');
  const raw = `${params.runId}|${params.gateId}|${platKey}|${params.aspect ?? '9:16'}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

export function loadPublishQueue(queuePath: string = DEFAULT_QUEUE_PATH): PublishJob[] {
  const raw = readJsonSafeSync<unknown>(queuePath, []);
  return Array.isArray(raw) ? (raw as PublishJob[]) : [];
}

function savePublishQueue(jobs: PublishJob[], queuePath: string = DEFAULT_QUEUE_PATH): PublishJob[] {
  const trimmed = jobs.slice(0, MAX_STORED_JOBS);
  writeJsonAtomicSync(queuePath, trimmed);
  return trimmed;
}

/**
 * Enqueues a publish job with idempotency protection:
 * if an active (`queued`/`dispatching`) or already `published` job exists for the same
 * `(runId, gateId, platforms, aspect)` key, returns the existing job without duplicating.
 */
export async function enqueuePublishJob(
  params: {
    runId: string;
    gateId: SocialGateId;
    platforms?: string[];
    aspect?: MediaAspect;
    scheduledFor?: string;
    maxAttempts?: number;
    now?: Date;
  },
  queuePath: string = DEFAULT_QUEUE_PATH
): Promise<{ job: PublishJob; deduplicated: boolean }> {
  return enqueueFileWrite(queuePath, () => {
    const jobs = loadPublishQueue(queuePath);
    const idempotencyKey = buildPublishIdempotencyKey({
      runId: params.runId,
      gateId: params.gateId,
      platforms: params.platforms,
      aspect: params.aspect,
    });

    const existing = jobs.find(
      (j) =>
        j.idempotencyKey === idempotencyKey &&
        (j.status === 'queued' || j.status === 'dispatching' || j.status === 'published')
    );
    if (existing) {
      return { job: existing, deduplicated: true };
    }

    const nowIso = (params.now ?? new Date()).toISOString();
    const job: PublishJob = {
      id: `pub-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      idempotencyKey,
      runId: params.runId,
      gateId: params.gateId,
      platforms: params.platforms?.length ? params.platforms : undefined,
      aspect: params.aspect ?? '9:16',
      scheduledFor: params.scheduledFor,
      status: 'queued',
      attempts: 0,
      maxAttempts: Math.max(1, Math.min(5, params.maxAttempts ?? 3)),
      nextAttemptAt: params.scheduledFor ?? nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    savePublishQueue([job, ...jobs], queuePath);
    return { job, deduplicated: false };
  });
}

export async function cancelPublishJob(
  jobId: string,
  reason = 'Canceled by operator',
  queuePath: string = DEFAULT_QUEUE_PATH
): Promise<PublishJob | null> {
  return enqueueFileWrite(queuePath, () => {
    const jobs = loadPublishQueue(queuePath);
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) return null;
    const current = jobs[idx];
    if (current.status === 'published') return current;
    const nowIso = new Date().toISOString();
    const updated: PublishJob = {
      ...current,
      status: 'canceled',
      lastError: reason,
      updatedAt: nowIso,
      completedAt: nowIso,
    };
    const next = [...jobs];
    next[idx] = updated;
    savePublishQueue(next, queuePath);
    return updated;
  });
}

/** Immediately cancels every queued job (triggered when Global Kill-Switch engages). */
export async function cancelAllPendingJobs(
  reason = 'Global Kill-Switch engaged',
  queuePath: string = DEFAULT_QUEUE_PATH
): Promise<number> {
  return enqueueFileWrite(queuePath, () => {
    const jobs = loadPublishQueue(queuePath);
    let canceledCount = 0;
    const nowIso = new Date().toISOString();
    const next = jobs.map((j) => {
      if (j.status !== 'queued') return j;
      canceledCount += 1;
      return {
        ...j,
        status: 'canceled' as const,
        lastError: reason,
        updatedAt: nowIso,
        completedAt: nowIso,
      };
    });
    if (canceledCount > 0) {
      savePublishQueue(next, queuePath);
    }
    return canceledCount;
  });
}

function updateJobRecord(
  jobId: string,
  updater: (job: PublishJob) => PublishJob,
  queuePath: string
): Promise<PublishJob | null> {
  return enqueueFileWrite(queuePath, () => {
    const jobs = loadPublishQueue(queuePath);
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) return null;
    const updated = updater(jobs[idx]);
    const next = [...jobs];
    next[idx] = updated;
    savePublishQueue(next, queuePath);
    return updated;
  });
}

/**
 * Executes a single queued publish job with full server-side Kill-Switch,
 * Pre-Delivery Validation Gate, and exponential backoff retry semantics.
 */
export async function processPublishJob(
  jobId: string,
  deps: ProcessPublishDeps,
  queuePath: string = DEFAULT_QUEUE_PATH
): Promise<PublishJob | null> {
  const nowFn = deps.now ?? (() => new Date());
  const jobs = loadPublishQueue(queuePath);
  const job = jobs.find((j) => j.id === jobId);
  if (!job || job.status !== 'queued') return job ?? null;

  const ctx = deps.loadContext(job.runId);
  const nowIso = nowFn().toISOString();

  // 1. Hard Kill-Switch abort
  if (ctx.config.killSwitchActive) {
    return updateJobRecord(
      jobId,
      (j) => ({
        ...j,
        status: 'canceled',
        lastError: 'Halted by Global Kill-Switch before dispatch.',
        updatedAt: nowIso,
        completedAt: nowIso,
      }),
      queuePath
    );
  }

  // 2. Run existence & Pre-Delivery Validation Gate check
  if (!ctx.run) {
    return updateJobRecord(
      jobId,
      (j) => ({
        ...j,
        status: 'failed',
        lastError: `Run "${j.runId}" not found.`,
        updatedAt: nowIso,
        completedAt: nowIso,
      }),
      queuePath
    );
  }

  const report = evaluatePreDeliveryReport({
    run: ctx.run,
    config: ctx.config,
    socialGates: ctx.socialGates,
    history: ctx.history,
    requireConnectedGate: true,
  });
  if (!report.canPublish) {
    const reasons = report.findings
      .filter((f) => f.severity === 'block')
      .map((f) => f.title)
      .join('; ');
    return updateJobRecord(
      jobId,
      (j) => ({
        ...j,
        status: 'failed',
        lastError: `Blocked by Pre-Delivery Gate: ${reasons}`,
        updatedAt: nowIso,
        completedAt: nowIso,
      }),
      queuePath
    );
  }

  // 3. Transition queued -> dispatching
  const dispatchingJob = await updateJobRecord(
    jobId,
    (j) => ({
      ...j,
      status: 'dispatching',
      attempts: j.attempts + 1,
      updatedAt: nowIso,
    }),
    queuePath
  );
  if (!dispatchingJob) return null;

  // 4. Execute upstream publisher
  try {
    const result = await deps.dispatch(dispatchingJob, ctx.run);
    const doneIso = nowFn().toISOString();
    return updateJobRecord(
      jobId,
      (j) => ({
        ...j,
        status: 'published',
        statusMessage: result.status,
        externalUrl: result.externalUrl,
        requestId: result.requestId,
        lastError: undefined,
        updatedAt: doneIso,
        completedAt: doneIso,
      }),
      queuePath
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream dispatch error.';
    const failNow = nowFn();
    const failIso = failNow.toISOString();
    const canRetry = dispatchingJob.attempts < dispatchingJob.maxAttempts;
    const backoffMs = 30_000 * Math.pow(2, Math.max(0, dispatchingJob.attempts - 1));
    return updateJobRecord(
      jobId,
      (j) => ({
        ...j,
        status: canRetry ? 'queued' : 'failed',
        lastError: message.slice(0, 300),
        nextAttemptAt: canRetry ? new Date(failNow.getTime() + backoffMs).toISOString() : undefined,
        updatedAt: failIso,
        completedAt: canRetry ? undefined : failIso,
      }),
      queuePath
    );
  }
}

/** Drains all due queued jobs in chronological order. */
export async function processDuePublishJobs(
  deps: ProcessPublishDeps,
  queuePath: string = DEFAULT_QUEUE_PATH
): Promise<PublishJob[]> {
  const nowMs = (deps.now ?? (() => new Date()))().getTime();
  const due = loadPublishQueue(queuePath)
    .filter((j) => {
      if (j.status !== 'queued') return false;
      const dueMs = j.nextAttemptAt ? Date.parse(j.nextAttemptAt) : 0;
      return !Number.isFinite(dueMs) || dueMs <= nowMs;
    })
    .reverse(); // Oldest first

  const processed: PublishJob[] = [];
  for (const job of due) {
    const result = await processPublishJob(job.id, deps, queuePath);
    if (result) processed.push(result);
  }
  return processed;
}

/** Counts published dispatches for a specific gate during the current UTC calendar month (`YYYY-MM`). */
export function countMonthlyDispatches(
  gateId: SocialGateId,
  now: Date = new Date(),
  queuePath: string = DEFAULT_QUEUE_PATH
): number {
  const monthPrefix = now.toISOString().slice(0, 7); // YYYY-MM
  return loadPublishQueue(queuePath).filter(
    (j) =>
      j.gateId === gateId &&
      j.status === 'published' &&
      (j.completedAt ?? j.updatedAt).startsWith(monthPrefix)
  ).length;
}
