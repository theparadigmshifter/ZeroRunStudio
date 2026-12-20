import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildUploadPostQuotaSummary } from '../server/publishers/uploadPost.ts';
import {
  getRunMediaManifest,
  saveRunMediaArtifact,
} from '../server/media/mediaVault.ts';
import {
  normalizeRunMediaManifestResponse,
  type UploadPostQuotaDto,
} from '../src/lib/api.ts';

describe('UI <-> Backend DTO contract parity', () => {
  it('aligns UploadPostQuotaSummary with UploadPostQuotaDto fields', () => {
    const quota: UploadPostQuotaDto = buildUploadPostQuotaSummary(8);
    assert.equal(quota.usedThisMonth, 8);
    assert.equal(quota.freeLimit, 10);
    assert.equal(quota.remaining, 2);
    assert.ok(typeof quota.warning === 'string' && quota.warning.includes('8/10'));

    const healthy: UploadPostQuotaDto = buildUploadPostQuotaSummary(1);
    assert.equal(healthy.warning, null);
  });

  it('normalizes GET /api/runs/:id/media manifest payload into RunCachedMediaDto', () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-media-dto-'));
    try {
      saveRunMediaArtifact({
        runId: 'run-dto-1',
        aspect: '9:16',
        contentHash: 'hash-dto-1',
        mp4Buffer: Buffer.from('\x00\x00\x00\x18ftypisom'),
        thumbnailPng: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        assContent: '[Script Info]\n',
        durationMs: 6000,
        width: 1080,
        height: 1920,
        sceneCount: 3,
        audioMastered: true,
        baseDir,
      });

      const manifest = getRunMediaManifest('run-dto-1', baseDir);
      assert.ok(manifest);

      const serverResponse = { available: true, ...manifest };
      const dto = normalizeRunMediaManifestResponse(serverResponse);
      assert.equal(dto.cached, true);
      assert.equal(dto.aspect, '9:16');
      assert.match(dto.mp4Url ?? '', /\/api\/runs\/run-dto-1\/media\/mp4/);
      assert.match(dto.thumbUrl ?? '', /\/api\/runs\/run-dto-1\/media\/thumb/);

      const missing = normalizeRunMediaManifestResponse({
        available: false,
        runId: 'run-none',
        variants: {},
      });
      assert.equal(missing.cached, false);
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  });
});
