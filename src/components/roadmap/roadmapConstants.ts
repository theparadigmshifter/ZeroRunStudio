import type { RoadmapItem } from '../../types.ts';

export type TurnaroundMode = 'standard' | 'turbo' | 'blitz';

export interface TurnaroundPreset {
  id: TurnaroundMode;
  label: string;
  badge: string;
  speedFactor: number;
  tokenMultiplier: number;
  tagline: string;
}

export const TURNAROUND_PRESETS: TurnaroundPreset[] = [
  {
    id: 'standard',
    label: 'Standard',
    badge: '1× tokens',
    speedFactor: 1,
    tokenMultiplier: 1,
    tagline: 'Normal cadence · base token budget',
  },
  {
    id: 'turbo',
    label: 'Turbo Boost',
    badge: '1.8× tokens · ~2× faster',
    speedFactor: 1.9,
    tokenMultiplier: 1.8,
    tagline: 'Extra reasoning & parallel passes',
  },
  {
    id: 'blitz',
    label: 'Blitz Sprint',
    badge: '2.8× tokens · ~3× faster',
    speedFactor: 3.0,
    tokenMultiplier: 2.8,
    tagline: 'Max token overdrive for fastest ship',
  },
];

export const PHASES: RoadmapItem['phase'][] = [
  'Phase 0 · Top Priority · Video Instead of Slides',
  'Phase 1 · Core $0 Engines',
  'Phase 2 · Revenue Retrieval',
  'Phase 3 · Funds Management',
  'Phase 4 · Colab & Writers Room',
  'Phase 5 · Cinema Craft & Exit Plan',
  'Phase 6 · Automated Investment Engine',
  'Personal',
];

export const STATUS_CYCLE: Record<RoadmapItem['status'], RoadmapItem['status']> = {
  planned: 'do_now',
  do_now: 'in_progress',
  in_progress: 'done',
  paused: 'in_progress',
  done: 'planned',
  parked: 'planned',
};

export const STATUS_LABEL: Record<RoadmapItem['status'], string> = {
  do_now: 'Do Now',
  done: 'Live / Done',
  in_progress: 'In Progress',
  paused: 'Paused',
  planned: 'Planned',
  parked: 'Parked',
};

export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

export function formatRelativeChecked(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export type RoadmapSortMode = 'manual' | 'best_now' | 'eta_asc' | 'tokens_asc' | 'tokens_desc';

export function parseDurationHoursRange(rawDuration: string): [number, number] | null {
  const normalized = rawDuration.toLowerCase().replace(/–|—/g, '-');
  const rangeMatch = normalized.match(
    /(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*(min|mins|minute|minutes|hr|hrs|hour|hours|day|days)/
  );
  if (!rangeMatch) return null;
  const lowRaw = Number(rangeMatch[1]);
  const highRaw = rangeMatch[2] ? Number(rangeMatch[2]) : lowRaw;
  const unit = rangeMatch[3];
  const unitToHours = unit.startsWith('day')
    ? 8
    : unit.startsWith('hr') || unit.startsWith('hour')
      ? 1
      : 1 / 60;
  return [lowRaw * unitToHours, highRaw * unitToHours];
}

export function formatHoursDuration(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0 min';
  if (hours < 1) {
    const mins = Math.max(10, Math.round((hours * 60) / 5) * 5);
    return `~${mins} min`;
  }
  if (hours < 8) {
    const rounded = Math.max(0.5, Math.round(hours * 2) / 2);
    return `~${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)} hrs`;
  }
  const days = Math.max(0.5, Math.round((hours / 8) * 2) / 2);
  return `~${Number.isInteger(days) ? String(days) : days.toFixed(1)} ${days === 1 ? 'day' : 'days'}`;
}

export function computeBoostedMetrics(
  baseDuration: string,
  baseTokens: number,
  mode: TurnaroundMode,
  effectiveCrewUnits: number,
  concurrentActiveTasks = 1
): {
  effectiveDuration: string;
  effectiveHours: number;
  effectiveTokens: number;
  estimatedCalls: number;
  speedFactor: number;
  isAccelerated: boolean;
} {
  const preset = TURNAROUND_PRESETS.find((p) => p.id === mode) ?? TURNAROUND_PRESETS[0];
  const clampedCrew = Math.max(0, Math.min(32, effectiveCrewUnits));
  const tier1 = Math.min(4, clampedCrew);
  const tier2 = Math.min(4, Math.max(0, clampedCrew - 4));
  const tier3 = Math.max(0, clampedCrew - 8);
  const agentSpeedBoost = 1 + tier1 * 0.25 + tier2 * 0.18 + tier3 * 0.12;
  const agentTokenFactor = 1 + tier1 * 0.18 + tier2 * 0.14 + tier3 * 0.1;

  // Multi-task coordination overhead when multiple tasks run simultaneously
  const extraConcurrent = Math.max(0, concurrentActiveTasks - 1);
  const concurrencySpeedPenalty = 1 / (1 + Math.min(0.25, extraConcurrent * 0.05));
  const concurrencyTokenFactor = 1 + Math.min(0.24, extraConcurrent * 0.06);

  const rawSpeed = preset.speedFactor * agentSpeedBoost * concurrencySpeedPenalty;
  const totalSpeed = Math.max(0.75, rawSpeed);
  const effectiveTokens = Math.round(
    baseTokens * preset.tokenMultiplier * agentTokenFactor * concurrencyTokenFactor
  );
  const estimatedCalls = effectiveTokens > 0 ? Math.max(1, Math.ceil(effectiveTokens / 12000)) : 0;
  const isAccelerated = totalSpeed > 1.05;

  const parsedRange = parseDurationHoursRange(baseDuration);
  const baseMidHours = parsedRange
    ? (parsedRange[0] + parsedRange[1]) / 2
    : baseDuration.toLowerCase() === 'shipped'
      ? 0
      : 4;

  if (baseDuration.toLowerCase() === 'shipped' || (!isAccelerated && totalSpeed >= 0.99)) {
    return {
      effectiveDuration: baseDuration,
      effectiveHours: baseMidHours,
      effectiveTokens,
      estimatedCalls,
      speedFactor: totalSpeed,
      isAccelerated: false,
    };
  }

  if (!parsedRange) {
    return {
      effectiveDuration: isAccelerated
        ? `${baseDuration} (${totalSpeed.toFixed(1)}× faster)`
        : baseDuration,
      effectiveHours: baseMidHours / totalSpeed,
      effectiveTokens,
      estimatedCalls,
      speedFactor: totalSpeed,
      isAccelerated,
    };
  }

  const lowHours = parsedRange[0] / totalSpeed;
  const highHours = parsedRange[1] / totalSpeed;

  const formatHoursRange = (loH: number, hiH: number): string => {
    if (hiH < 1) {
      const loM = Math.max(10, Math.round((loH * 60) / 5) * 5);
      const hiM = Math.max(loM, Math.round((hiH * 60) / 5) * 5);
      return loM === hiM ? `~${loM} min` : `~${loM}–${hiM} min`;
    }
    if (hiH < 8) {
      const lo = Math.max(0.5, Math.round(loH * 2) / 2);
      const hi = Math.max(lo, Math.round(hiH * 2) / 2);
      const loStr = Number.isInteger(lo) ? String(lo) : lo.toFixed(1);
      const hiStr = Number.isInteger(hi) ? String(hi) : hi.toFixed(1);
      return loStr === hiStr ? `~${loStr} hrs` : `~${loStr}–${hiStr} hrs`;
    }
    const loD = Math.max(0.5, Math.round((loH / 8) * 2) / 2);
    const hiD = Math.max(loD, Math.round((hiH / 8) * 2) / 2);
    const loStr = Number.isInteger(loD) ? String(loD) : loD.toFixed(1);
    const hiStr = Number.isInteger(hiD) ? String(hiD) : hiD.toFixed(1);
    return loStr === hiStr
      ? `~${loStr} ${loD === 1 ? 'day' : 'days'}`
      : `~${loStr}–${hiStr} days`;
  };

  return {
    effectiveDuration: formatHoursRange(lowHours, highHours),
    effectiveHours: (lowHours + highHours) / 2,
    effectiveTokens,
    estimatedCalls,
    speedFactor: totalSpeed,
    isAccelerated,
  };
}

export const FREE_TIER_HYDROGEN_RPD = 20;
export const FREE_TIER_FLASH_LITE_RPD = 500;
export const FREE_TIER_MAX_DAILY_CALLS = 250;
export const FREE_TIER_MAX_DAILY_TOKENS = 1_000_000;
export const PAID_WALLET_MAX_DAILY_CALLS = 500;
export const PAID_WALLET_MAX_DAILY_TOKENS = 5_000_000;
export const PAID_WALLET_DEFAULT_USD_CEILING = 25;

export function getPacificDateKey(input: Date | string = new Date()): string {
  const dt = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

export function estimatePaidQueueUsd(tokens: number): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0;
  // Blended Flash paid-tier reference rate (~$0.10/1M input, ~$0.40/1M output -> ~$0.25/1M blended)
  return (tokens * 0.25) / 1_000_000;
}

export function findMaxFreeCombo(
  baseDuration: string,
  baseTokens: number,
  budgetTokens: number,
  budgetCalls: number,
  candidateAgentIds: string[],
  concurrentActiveTasks = 1,
  agentShareWeight?: (agentId: string) => number
): {
  mode: TurnaroundMode;
  assignedAgents: string[];
  effectiveCrewUnits: number;
  metrics: ReturnType<typeof computeBoostedMetrics>;
  fits: boolean;
} {
  const maxAgents = Math.min(32, candidateAgentIds.length);
  const modes: TurnaroundMode[] = ['blitz', 'turbo', 'standard'];

  const cumulativeCrewUnits: number[] = [0];
  for (let i = 0; i < maxAgents; i++) {
    const w = agentShareWeight ? agentShareWeight(candidateAgentIds[i]) : 1;
    cumulativeCrewUnits.push(cumulativeCrewUnits[i] + w);
  }

  let best: {
    mode: TurnaroundMode;
    agentCount: number;
    effectiveCrewUnits: number;
    metrics: ReturnType<typeof computeBoostedMetrics>;
  } | null = null;

  for (const mode of modes) {
    for (let count = maxAgents; count >= 0; count--) {
      const crewUnits = cumulativeCrewUnits[count];
      const metrics = computeBoostedMetrics(
        baseDuration,
        baseTokens,
        mode,
        crewUnits,
        concurrentActiveTasks
      );
      if (metrics.effectiveTokens <= budgetTokens && metrics.estimatedCalls <= budgetCalls) {
        if (
          !best ||
          metrics.speedFactor > best.metrics.speedFactor + 0.001 ||
          (Math.abs(metrics.speedFactor - best.metrics.speedFactor) <= 0.001 &&
            metrics.effectiveTokens < best.metrics.effectiveTokens)
        ) {
          best = { mode, agentCount: count, effectiveCrewUnits: crewUnits, metrics };
        }
        break;
      }
    }
  }

  if (!best) {
    const fallback = computeBoostedMetrics(
      baseDuration,
      baseTokens,
      'standard',
      0,
      concurrentActiveTasks
    );
    return {
      mode: 'standard',
      assignedAgents: [],
      effectiveCrewUnits: 0,
      metrics: fallback,
      fits: fallback.effectiveTokens <= budgetTokens && fallback.estimatedCalls <= budgetCalls,
    };
  }

  return {
    mode: best.mode,
    assignedAgents: candidateAgentIds.slice(0, best.agentCount),
    effectiveCrewUnits: best.effectiveCrewUnits,
    metrics: best.metrics,
    fits: true,
  };
}

export function computeBestNowScore(
  item: RoadmapItem,
  effectiveHours: number,
  effectiveTokens: number,
  fitsBalance: boolean
): { score: number; reason: string } {
  if (item.status === 'done') return { score: -500, reason: 'Shipped' };
  if (item.status === 'parked') return { score: -100, reason: 'Parked' };
  if (item.status === 'paused') {
    const savedPct = Math.max(0, Math.min(100, item.progressPercent ?? 0));
    return {
      score: Math.round(55 + savedPct * 0.25 + (fitsBalance ? 10 : 0)),
      reason: `Paused at ${savedPct}% · Resume anytime`,
    };
  }

  let score = 0;
  if (item.status === 'do_now') score += 110;
  else if (item.status === 'in_progress') {
    score += 85 + Math.round((item.progressPercent ?? 35) * 0.35);
  } else {
    score += 40;
  }

  const phaseIdx = PHASES.indexOf(item.phase);
  const phaseBonus = phaseIdx === 0 ? 34 : phaseIdx === 1 ? 24 : phaseIdx === 2 ? 18 : phaseIdx === 4 ? 14 : 8;
  score += phaseBonus;

  if (fitsBalance) score += 20;
  // Quick-win speed & token efficiency bonus
  const speedBonus = Math.max(0, 24 - Math.min(24, effectiveHours * 1.1));
  const tokenBonus = Math.max(0, 12 - effectiveTokens / 18000);
  score += speedBonus + tokenBonus;

  let reason = 'High priority';
  if (item.status === 'in_progress' && (item.progressPercent ?? 0) >= 60) {
    reason = 'Close to finish · High momentum';
  } else if (item.status === 'do_now' && fitsBalance) {
    reason = 'Do Now · Fits today’s balance';
  } else if (effectiveHours <= 5 && fitsBalance) {
    reason = 'Quick win · Fits today’s balance';
  } else if (phaseIdx === 0) {
    reason = 'Phase 0 core priority';
  } else if (fitsBalance) {
    reason = 'Fits today’s balance';
  } else {
    reason = 'Multi-day build';
  }

  return { score: Math.round(score), reason };
}

