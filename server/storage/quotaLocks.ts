import fs from 'fs';
import path from 'path';
import type { ModelQuotaLock } from '../../src/types.ts';
import { ensureDirSync, writeJsonAtomicSync } from './atomicJson.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const QUOTA_LOCKS_FILE = path.join(DATA_DIR, 'model-quota-locks.json');

export function getActiveModelQuotaLocks(): Record<string, ModelQuotaLock> {
  ensureDirSync(DATA_DIR);
  if (!fs.existsSync(QUOTA_LOCKS_FILE)) return {};
  try {
    const raw = fs.readFileSync(QUOTA_LOCKS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, ModelQuotaLock>;
    const now = Date.now();
    const active: Record<string, ModelQuotaLock> = {};
    let changed = false;
    for (const [k, lock] of Object.entries(parsed ?? {})) {
      if (!lock || !lock.resetsAt) {
        changed = true;
        continue;
      }
      const exp = Date.parse(lock.resetsAt);
      if (Number.isFinite(exp) && exp > now) {
        active[k] = lock;
      } else {
        changed = true;
      }
    }
    if (changed) {
      writeJsonAtomicSync(QUOTA_LOCKS_FILE, active);
    }
    return active;
  } catch {
    return {};
  }
}

export function recordModelQuotaLock(lock: ModelQuotaLock): Record<string, ModelQuotaLock> {
  ensureDirSync(DATA_DIR);
  const current = getActiveModelQuotaLocks();
  const key = lock.model.toLowerCase();
  const existing = current[key];
  // Never downgrade an active 24h daily_quota lock with a short high_demand notice
  if (
    existing &&
    existing.reason === 'daily_quota' &&
    lock.reason === 'high_demand' &&
    Date.parse(existing.resetsAt) > Date.now()
  ) {
    return current;
  }
  const next: Record<string, ModelQuotaLock> = {
    ...current,
    [key]: { ...lock, model: key },
  };
  writeJsonAtomicSync(QUOTA_LOCKS_FILE, next);
  return next;
}

export function clearModelQuotaLock(model: string): Record<string, ModelQuotaLock> {
  ensureDirSync(DATA_DIR);
  const current = getActiveModelQuotaLocks();
  const key = model.toLowerCase();
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  writeJsonAtomicSync(QUOTA_LOCKS_FILE, next);
  return next;
}
