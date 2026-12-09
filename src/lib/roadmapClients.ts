import type { RoadmapItem, StudioConfig } from '../types.ts';
import { getAllStudioEngines } from './engineRegistry.ts';

export const ZERORUN_CORE_CLIENT_ID = 'zerorun-core';
export const GLORIOSAS_AREPAS_CLIENT_ID = 'gloriosas-arepas';

export interface RoadmapClientOption {
  id: string;
  label: string;
  accentColor: string;
  localOnly?: boolean;
}

/**
 * Resolves which client/project owns a roadmap item.
 * Legacy items without clientId default cleanly to Gloriosas Arepas (if Personal)
 * or ZeroRun Core.
 */
export function resolveRoadmapClientId(item: RoadmapItem): string {
  if (item.clientId && item.clientId.trim().length > 0) {
    return item.clientId.trim();
  }
  if (
    item.phase === 'Personal' ||
    item.id.includes('arepas') ||
    item.title.toLowerCase().includes('gloriosas arepas')
  ) {
    return GLORIOSAS_AREPAS_CLIENT_ID;
  }
  const haystack = `${item.title} ${item.detail} ${item.railOrStack}`.toLowerCase();
  if (
    haystack.includes('sonic architects') ||
    haystack.includes('vibe selectha') ||
    haystack.includes('studio one') ||
    haystack.includes('studioone')
  ) {
    return 'sonic-architects';
  }
  if (haystack.includes('paradigm shifter')) {
    return 'paradigm-shifter-dnb';
  }
  return ZERORUN_CORE_CLIENT_ID;
}

/**
 * Returns the ordered list of clients available for roadmap assignment and filtering.
 */
export function getRoadmapClientOptions(config: StudioConfig): RoadmapClientOption[] {
  const engines = getAllStudioEngines(config);
  const clientEngines = engines.filter((e) => !e.isBuiltIn);
  const hasPersonal = (config.roadmapItems ?? []).some(
    (i) => i.phase === 'Personal' || resolveRoadmapClientId(i) === GLORIOSAS_AREPAS_CLIENT_ID
  );

  const options: RoadmapClientOption[] = [
    {
      id: ZERORUN_CORE_CLIENT_ID,
      label: 'ZeroRun Core',
      accentColor: '#10b981',
    },
    ...clientEngines.map((eng) => ({
      id: eng.id,
      label: eng.name,
      accentColor: eng.accentColor || '#38bdf8',
    })),
  ];

  if (hasPersonal) {
    options.push({
      id: GLORIOSAS_AREPAS_CLIENT_ID,
      label: 'Gloriosas Arepas (Personal)',
      accentColor: '#f59e0b',
      localOnly: true,
    });
  }

  // Ensure any ad-hoc clientId found on existing items is also represented
  const known = new Set(options.map((o) => o.id));
  for (const item of config.roadmapItems ?? []) {
    const cid = resolveRoadmapClientId(item);
    if (!known.has(cid)) {
      known.add(cid);
      options.push({
        id: cid,
        label: cid,
        accentColor: '#94a3b8',
      });
    }
  }

  return options;
}

export function getRoadmapClientLabel(
  clientId: string,
  options: RoadmapClientOption[]
): string {
  return options.find((o) => o.id === clientId)?.label ?? 'ZeroRun Core';
}
