import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  enqueueFileWrite,
  readJsonSafeSync,
  writeJsonAtomicSync,
} from '../server/storage/atomicJson.ts';
import * as stateStore from '../server/stateStore.ts';

describe('atomicJson storage primitives', () => {
  it('writes JSON atomically without leaving temporary sibling files behind', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-atomic-'));
    try {
      const target = path.join(dir, 'nested', 'state.json');
      writeJsonAtomicSync(target, { version: 1, items: ['a', 'b'] });

      assert.deepEqual(readJsonSafeSync(target, null), { version: 1, items: ['a', 'b'] });

      writeJsonAtomicSync(target, { version: 2, items: ['a', 'b', 'c'] });
      assert.deepEqual(readJsonSafeSync(target, null), { version: 2, items: ['a', 'b', 'c'] });

      const files = fs.readdirSync(path.dirname(target));
      assert.deepEqual(files, ['state.json']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns fallback when target JSON is missing or corrupted', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-atomic-bad-'));
    try {
      const missing = path.join(dir, 'missing.json');
      assert.deepEqual(readJsonSafeSync(missing, { ok: false }), { ok: false });

      const corrupt = path.join(dir, 'corrupt.json');
      fs.writeFileSync(corrupt, '{bad json', 'utf-8');
      assert.deepEqual(readJsonSafeSync(corrupt, { recovered: true }), { recovered: true });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serializes concurrent async mutations targeting the same file path in FIFO order', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-queue-'));
    try {
      const target = path.join(dir, 'counter.json');
      writeJsonAtomicSync(target, { count: 0, order: [] as number[] });

      await Promise.all(
        [1, 2, 3, 4, 5].map((n) =>
          enqueueFileWrite(target, async () => {
            const current = readJsonSafeSync(target, { count: 0, order: [] as number[] });
            await new Promise((r) => setTimeout(r, (6 - n) * 4));
            writeJsonAtomicSync(target, {
              count: current.count + 1,
              order: [...current.order, n],
            });
          })
        )
      );

      const finalState = readJsonSafeSync(target, { count: 0, order: [] as number[] });
      assert.equal(finalState.count, 5);
      assert.deepEqual(finalState.order, [1, 2, 3, 4, 5]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('continues processing queued writes after an earlier task rejects', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-queue-err-'));
    try {
      const target = path.join(dir, 'recover.json');
      const failed = enqueueFileWrite(target, async () => {
        throw new Error('simulated failure');
      });
      const succeeded = enqueueFileWrite(target, () => {
        writeJsonAtomicSync(target, { recovered: true });
        return 'ok';
      });

      await assert.rejects(failed, /simulated failure/);
      assert.equal(await succeeded, 'ok');
      assert.deepEqual(readJsonSafeSync(target, null), { recovered: true });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('stateStore modular barrel contract', () => {
  it('preserves all expected public exports after Sprint 01 decomposition', () => {
    const requiredExports = [
      'DEFAULT_AI_BUDGET',
      'loadStudioState',
      'saveStudioState',
      'updateStudioConfig',
      'addWinnerEntry',
      'removeWinnerEntry',
      'appendHistoryEntry',
      'removeHistoryEntry',
      'clearHistoryEntries',
      'recordPipelineRun',
      'updateRunReviewStatus',
      'updateRunContent',
      'updateRunAgentStep',
      'patchRunArtifact',
      'appendAiUsageEntry',
      'clearAiUsageLog',
      'getTodayAiUsageSummary',
      'getTodayModelCallCounts',
      'countRunsToday',
      'updateRunLifecycle',
      'permanentlyDeleteRun',
      'emptyTrashRuns',
      'updateRunOnlinePosts',
      'getActiveModelQuotaLocks',
      'recordModelQuotaLock',
      'clearModelQuotaLock',
      'loadMusicDistributionState',
      'saveMusicDistributionState',
      'loadVibeCheckpoints',
      'saveVibeCheckpoints',
    ];
    for (const key of requiredExports) {
      assert.ok(key in stateStore, `Missing stateStore export: ${key}`);
    }
  });
});
