import fs from 'fs';
import path from 'path';

let tmpCounter = 0;

/** Ensures the parent directory of `targetPath` (or the directory itself when `isDir=true`) exists. */
export function ensureDirSync(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Crash-safe atomic JSON write: writes payload to a unique sibling temp file in the
 * same directory, then atomically renames it over `filePath` so concurrent readers
 * never observe a truncated or partially written JSON file.
 */
export function writeJsonAtomicSync(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  ensureDirSync(dir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${++tmpCounter}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  try {
    fs.writeFileSync(tmpPath, payload, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup errors on already-failed write
    }
    throw err;
  }
}

/** Reads and parses JSON from `filePath`, returning `fallback` if missing or unreadable. */
export function readJsonSafeSync<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const fileWriteChains = new Map<string, Promise<unknown>>();

/**
 * Serializes asynchronous read-modify-write mutations targeting the same file path
 * so concurrent Express/SSE requests never interleave and clobber each other's updates.
 */
export function enqueueFileWrite<T>(filePath: string, task: () => Promise<T> | T): Promise<T> {
  const key = path.resolve(filePath);
  const prev = fileWriteChains.get(key) ?? Promise.resolve();
  const next = prev.then(
    () => task(),
    () => task()
  );
  const tracked = next
    .then(
      () => undefined,
      () => undefined
    )
    .finally(() => {
      if (fileWriteChains.get(key) === tracked) {
        fileWriteChains.delete(key);
      }
    });
  fileWriteChains.set(key, tracked);
  return next;
}
