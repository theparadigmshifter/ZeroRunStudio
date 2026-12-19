/**
 * Persistent Per-Run Media Vault (`.data/renders/<runId>/`).
 *
 * Caches rendered Broadcast H.264/AAC MP4s, PNG thumbnails, and `.ass` subtitle
 * tracks atomically on disk keyed by `(runId, aspect)` with automatic content-hash
 * cache invalidation whenever script copy, revision, or render options change.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { LoudnessReading } from '../narratecue/broadcastMix.ts';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../storage/atomicJson.ts';

export type MediaAspect = '9:16' | '16:9';

export interface CachedMediaVariant {
  aspect: MediaAspect;
  mp4Filename: string;
  thumbFilename?: string;
  assFilename: string;
  sizeBytes: number;
  durationMs: number;
  width: number;
  height: number;
  sceneCount: number;
  audioMastered: boolean;
  loudness?: LoudnessReading;
  contentHash: string;
  renderedAt: string;
  mp4Url: string;
  thumbUrl?: string;
}

export interface RunMediaManifest {
  runId: string;
  updatedAt: string;
  variants: Partial<Record<MediaAspect, CachedMediaVariant>>;
}

const DEFAULT_VAULT_ROOT = path.resolve(process.cwd(), '.data', 'renders');
const SAFE_RUN_ID_RE = /^[a-zA-Z0-9._-]{1,96}$/;

let binTmpCounter = 0;

function writeBinaryAtomicSync(filePath: string, data: Buffer): void {
  ensureDirSync(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${++binTmpCounter}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

/** Validates a run ID for safe directory storage (blocks path traversal). */
export function sanitizeVaultRunId(rawRunId: string): string | null {
  if (!rawRunId || rawRunId !== path.basename(rawRunId)) return null;
  if (rawRunId.includes('..') || !SAFE_RUN_ID_RE.test(rawRunId)) return null;
  return rawRunId;
}

function resolveRunDir(runId: string, baseDir: string = DEFAULT_VAULT_ROOT): string | null {
  const safeId = sanitizeVaultRunId(runId);
  if (!safeId) return null;
  const root = path.resolve(baseDir);
  const target = path.resolve(root, safeId);
  if (!target.startsWith(root + path.sep)) return null;
  return target;
}

function aspectSlug(aspect: MediaAspect): string {
  return aspect === '16:9' ? '16x9' : '9x16';
}

/** Deterministic content hash used to auto-invalidate cached MP4s on edits. */
export function computeRenderCacheHash(params: {
  scriptText: string;
  title: string;
  aspect: MediaAspect;
  revision?: number;
  hasVoiceover: boolean;
  voiceoverBytes?: number;
  addMusicBed: boolean;
  masterAudio: boolean;
  sceneCount: number;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(params))
    .digest('hex')
    .slice(0, 16);
}

export function getRunMediaManifest(
  runId: string,
  baseDir: string = DEFAULT_VAULT_ROOT
): RunMediaManifest | null {
  const runDir = resolveRunDir(runId, baseDir);
  if (!runDir) return null;
  const manifestPath = path.join(runDir, 'manifest.json');
  const manifest = readJsonSafeSync<RunMediaManifest | null>(manifestPath, null);
  if (!manifest || !manifest.variants) return null;

  // Filter out variants whose MP4 file was removed on disk
  const validVariants: Partial<Record<MediaAspect, CachedMediaVariant>> = {};
  for (const aspect of ['9:16', '16:9'] as const) {
    const v = manifest.variants[aspect];
    if (v && fs.existsSync(path.join(runDir, v.mp4Filename))) {
      validVariants[aspect] = v;
    }
  }
  if (Object.keys(validVariants).length === 0) return null;
  return { ...manifest, variants: validVariants };
}

export function saveRunMediaArtifact(params: {
  runId: string;
  aspect: MediaAspect;
  mp4Buffer: Buffer;
  thumbnailPng?: Buffer;
  assContent: string;
  durationMs: number;
  width: number;
  height: number;
  sceneCount: number;
  audioMastered: boolean;
  loudness?: LoudnessReading;
  contentHash: string;
  baseDir?: string;
}): CachedMediaVariant {
  const baseDir = params.baseDir ?? DEFAULT_VAULT_ROOT;
  const runDir = resolveRunDir(params.runId, baseDir);
  if (!runDir) {
    throw new Error(`Invalid runId for Media Vault: "${params.runId}"`);
  }
  ensureDirSync(runDir);

  const slug = aspectSlug(params.aspect);
  const mp4Filename = `master-${slug}.mp4`;
  const assFilename = `captions-${slug}.ass`;
  const thumbFilename = params.thumbnailPng ? `thumb-${slug}.png` : undefined;

  writeBinaryAtomicSync(path.join(runDir, mp4Filename), params.mp4Buffer);
  writeBinaryAtomicSync(path.join(runDir, assFilename), Buffer.from(params.assContent, 'utf8'));
  if (params.thumbnailPng && thumbFilename) {
    writeBinaryAtomicSync(path.join(runDir, thumbFilename), params.thumbnailPng);
  }

  const encodedId = encodeURIComponent(params.runId);
  const variant: CachedMediaVariant = {
    aspect: params.aspect,
    mp4Filename,
    thumbFilename,
    assFilename,
    sizeBytes: params.mp4Buffer.length,
    durationMs: params.durationMs,
    width: params.width,
    height: params.height,
    sceneCount: params.sceneCount,
    audioMastered: params.audioMastered,
    loudness: params.loudness,
    contentHash: params.contentHash,
    renderedAt: new Date().toISOString(),
    mp4Url: `/api/runs/${encodedId}/media/mp4?aspect=${encodeURIComponent(params.aspect)}`,
    thumbUrl: thumbFilename
      ? `/api/runs/${encodedId}/media/thumb?aspect=${encodeURIComponent(params.aspect)}`
      : undefined,
  };

  const existing = getRunMediaManifest(params.runId, baseDir);
  const nextManifest: RunMediaManifest = {
    runId: params.runId,
    updatedAt: variant.renderedAt,
    variants: {
      ...(existing?.variants ?? {}),
      [params.aspect]: variant,
    },
  };
  writeJsonAtomicSync(path.join(runDir, 'manifest.json'), nextManifest);
  return variant;
}

export function getCachedMp4Path(
  runId: string,
  aspect: MediaAspect = '9:16',
  baseDir: string = DEFAULT_VAULT_ROOT
): string | null {
  const runDir = resolveRunDir(runId, baseDir);
  if (!runDir) return null;
  const target = path.join(runDir, `master-${aspectSlug(aspect)}.mp4`);
  return fs.existsSync(target) ? target : null;
}

export function getCachedThumbPath(
  runId: string,
  aspect: MediaAspect = '9:16',
  baseDir: string = DEFAULT_VAULT_ROOT
): string | null {
  const runDir = resolveRunDir(runId, baseDir);
  if (!runDir) return null;
  const target = path.join(runDir, `thumb-${aspectSlug(aspect)}.png`);
  return fs.existsSync(target) ? target : null;
}

export function deleteRunMediaArtifacts(
  runId: string,
  baseDir: string = DEFAULT_VAULT_ROOT
): boolean {
  const runDir = resolveRunDir(runId, baseDir);
  if (!runDir || !fs.existsSync(runDir)) return false;
  fs.rmSync(runDir, { recursive: true, force: true });
  return true;
}
