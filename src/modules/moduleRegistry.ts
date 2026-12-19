/**
 * Optional Side-Studio Module Registry & Feature Toggle Persistence.
 *
 * Keeps specialized side-studio workspaces (`VibeSelectha / JUCE`,
 * `ParadigmShifter DnB`, `PersonalClientMockup`) isolated inside ZeroRunStudio
 * behind explicit feature toggles — defaulting to clean core navigation.
 */

export type StudioModuleId =
  | 'vibeSelectha'
  | 'paradigmShifterDnb'
  | 'personalClientMockup';

export type StudioModuleFlags = Record<StudioModuleId, boolean>;

export interface StudioModuleDefinition {
  id: StudioModuleId;
  label: string;
  badge: string;
  description: string;
  engineIds: string[];
}

export const STUDIO_MODULES_STORAGE_KEY = 'zerorun_studio_modules_v1';

export const DEFAULT_STUDIO_MODULE_FLAGS: StudioModuleFlags = {
  vibeSelectha: false,
  paradigmShifterDnb: false,
  personalClientMockup: false,
};

export const STUDIO_MODULE_DEFINITIONS: StudioModuleDefinition[] = [
  {
    id: 'vibeSelectha',
    label: 'VibeSelectha / JUCE DSP Lab',
    badge: 'Audio Synth',
    description:
      'Enables the Sonic Architects engine, live WebAudio VibeSelectha synthesizer, and C++ JUCE plugin starter kit.',
    engineIds: ['sonic-architects'],
  },
  {
    id: 'paradigmShifterDnb',
    label: 'ParadigmShifter DnB Label Chain',
    badge: 'Music Label',
    description:
      'Enables the Paradigm Shifter DnB engine and music release / playlist outreach distribution chain.',
    engineIds: ['paradigm-shifter-dnb'],
  },
  {
    id: 'personalClientMockup',
    label: 'Personal Client Mockup & Storefront',
    badge: 'Client Kit',
    description:
      'Enables the Personal Client Mockup builder and Live Storefront preview inside the App Roadmap.',
    engineIds: [],
  },
];

export interface MinimalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadStudioModuleFlags(
  storage?: MinimalStorageLike | null
): StudioModuleFlags {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (!store) return { ...DEFAULT_STUDIO_MODULE_FLAGS };
  try {
    const raw = store.getItem(STUDIO_MODULES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STUDIO_MODULE_FLAGS };
    const parsed = JSON.parse(raw) as Partial<Record<StudioModuleId, unknown>>;
    return {
      vibeSelectha: Boolean(parsed?.vibeSelectha),
      paradigmShifterDnb: Boolean(parsed?.paradigmShifterDnb),
      personalClientMockup: Boolean(parsed?.personalClientMockup),
    };
  } catch {
    return { ...DEFAULT_STUDIO_MODULE_FLAGS };
  }
}

export function saveStudioModuleFlags(
  flags: StudioModuleFlags,
  storage?: MinimalStorageLike | null
): StudioModuleFlags {
  const normalized: StudioModuleFlags = {
    vibeSelectha: Boolean(flags.vibeSelectha),
    paradigmShifterDnb: Boolean(flags.paradigmShifterDnb),
    personalClientMockup: Boolean(flags.personalClientMockup),
  };
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (store) {
    try {
      store.setItem(STUDIO_MODULES_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function toggleStudioModule(
  flags: StudioModuleFlags,
  id: StudioModuleId
): StudioModuleFlags {
  return {
    ...flags,
    [id]: !flags[id],
  };
}

/** Returns the owning optional module ID if an engine belongs to a toggleable side module. */
export function getOwningModuleForEngine(engineId: string): StudioModuleId | null {
  for (const mod of STUDIO_MODULE_DEFINITIONS) {
    if (mod.engineIds.includes(engineId)) {
      return mod.id;
    }
  }
  return null;
}

/** True when an engine is gated off because its optional side-studio module is disabled. */
export function isEngineDisabledByModules(
  engineId: string,
  flags: StudioModuleFlags
): boolean {
  const owner = getOwningModuleForEngine(engineId);
  if (!owner) return false;
  return !flags[owner];
}

/** Filters an engine list to core engines + engines whose optional side module is enabled. */
export function filterEnginesByModules<T extends { id: string }>(
  engines: T[],
  flags: StudioModuleFlags
): T[] {
  return engines.filter((eng) => !isEngineDisabledByModules(eng.id, flags));
}

export function countEnabledModules(flags: StudioModuleFlags): number {
  return STUDIO_MODULE_DEFINITIONS.reduce(
    (sum, mod) => sum + (flags[mod.id] ? 1 : 0),
    0
  );
}
