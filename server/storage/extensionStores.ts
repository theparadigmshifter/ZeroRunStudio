import fs from 'fs';
import path from 'path';
import type { MusicDistributionState, VibeCheckpoint } from '../../src/types.ts';
import {
  getDefaultMusicDistributionState,
  getDefaultVibeCheckpoints,
} from '../seeds/defaultStudioData.ts';
import { ensureDirSync, writeJsonAtomicSync } from './atomicJson.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const MUSIC_CHAIN_FILE = path.join(DATA_DIR, 'music-chain.json');
const VIBE_CHECKPOINTS_FILE = path.join(DATA_DIR, 'vibe-checkpoints.json');

export function loadMusicDistributionState(): MusicDistributionState {
  ensureDirSync(DATA_DIR);
  if (!fs.existsSync(MUSIC_CHAIN_FILE)) {
    const initial = getDefaultMusicDistributionState();
    writeJsonAtomicSync(MUSIC_CHAIN_FILE, initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(MUSIC_CHAIN_FILE, 'utf-8')) as Partial<MusicDistributionState>;
    return {
      releases: Array.isArray(parsed.releases) ? parsed.releases : [],
      outreach: Array.isArray(parsed.outreach) ? parsed.outreach : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return getDefaultMusicDistributionState();
  }
}

export function saveMusicDistributionState(next: MusicDistributionState): MusicDistributionState {
  ensureDirSync(DATA_DIR);
  const payload: MusicDistributionState = {
    releases: Array.isArray(next.releases) ? next.releases.slice(0, 60) : [],
    outreach: Array.isArray(next.outreach) ? next.outreach.slice(0, 120) : [],
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomicSync(MUSIC_CHAIN_FILE, payload);
  return payload;
}

export function loadVibeCheckpoints(): VibeCheckpoint[] {
  ensureDirSync(DATA_DIR);
  if (!fs.existsSync(VIBE_CHECKPOINTS_FILE)) {
    const initial = getDefaultVibeCheckpoints();
    writeJsonAtomicSync(VIBE_CHECKPOINTS_FILE, initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(VIBE_CHECKPOINTS_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as VibeCheckpoint[]).slice(0, 60) : getDefaultVibeCheckpoints();
  } catch {
    return getDefaultVibeCheckpoints();
  }
}

export function saveVibeCheckpoints(checkpoints: VibeCheckpoint[]): VibeCheckpoint[] {
  ensureDirSync(DATA_DIR);
  const sanitized = Array.isArray(checkpoints) ? checkpoints.slice(0, 60) : [];
  writeJsonAtomicSync(VIBE_CHECKPOINTS_FILE, sanitized);
  return sanitized;
}
