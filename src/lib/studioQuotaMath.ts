import type { AiUsageEntry, ModelQuotaLock, RoadmapItem, StudioConfig } from '../types.ts';

type TurnaroundMode = NonNullable<RoadmapItem['turnaroundMode']>;

export const FREE_TIER_HYDROGEN_RPD = 20;
export const FREE_TIER_FLASH_LITE_RPD = 500;

export const TURNAROUND_SPEED_MAP: Record<TurnaroundMode, { speedFactor: number; tokenMultiplier: number }> = {
  standard: { speedFactor: 1, tokenMultiplier: 1 },
  turbo: { speedFactor: 1.9, tokenMultiplier: 1.8 },
  blitz: { speedFactor: 3.0, tokenMultiplier: 2.8 },
};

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

export function formatCompactTokensPrecise(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

export function formatResetRemaining(resetsAtIso?: string): string {
  if (!resetsAtIso) return '12am PT';
  const diffMs = Math.max(0, Date.parse(resetsAtIso) - Date.now());
  const totalMins = Math.ceil(diffMs / 60_000);
  if (totalMins < 60) return `~${Math.max(1, totalMins)}m`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `~${hrs}h ${mins}m` : `~${hrs}h`;
}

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

export function estimatePaidQueueUsd(tokens: number): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0;
  return (tokens * 0.25) / 1_000_000;
}

export interface StudioQuotaSummary {
  monthlyHardUsdCeiling: number;
  isPaidWalletMode: boolean;
  paidFallbackOnFreeFail: boolean;
  dailyCallLimit: number;
  dailyTokenLimit: number;
  tokensUsedToday: number;
  callsUsedToday: number;
  tokensRemainingToday: number;
  callsRemainingToday: number;
  hydrogenRemainingToday: number;
  flashLiteRemainingToday: number;
  hydroQuotaLock: ModelQuotaLock | null;
  liteQuotaLock: ModelQuotaLock | null;
  liteHighDemandLock: ModelQuotaLock | null;
  isLocalCapMaxed: boolean;
  isUpstreamFreeMaxed: boolean;
  isWorkBlocked: boolean;
  tokenBalancePct: number;
  // Roadmap queue telemetry
  completionPct: number;
  totalRoadmapItems: number;
  doneCount: number;
  doNowCount: number;
  inProgressCount: number;
  pausedCount: number;
  parkedCount: number;
  activeCount: number;
  activeQueueTokens: number;
  activeQueueCalls: number;
  activeMaxWallHours: number;
  activeMaxRemainingHours: number;
  hasCrewContention: boolean;
  activeQueueFitsBalance: boolean;
}

export function computeStudioQuotaSummary(
  config: StudioConfig,
  aiUsageLog: AiUsageEntry[] = [],
  modelQuotaLocks: Record<string, ModelQuotaLock> = {}
): StudioQuotaSummary {
  const monthlyHardUsdCeiling = config.aiBudget?.monthlyHardUsdCeiling ?? 0;
  const isPaidWalletMode = monthlyHardUsdCeiling > 0;
  const paidFallbackOnFreeFail = Boolean(config.aiBudget?.paidFallbackOnFreeFail);
  const dailyCallLimit = config.aiBudget?.dailyCallLimit ?? 200;
  const dailyTokenLimit = config.aiBudget?.dailyTokenLimit ?? 500000;

  const todayPt = getPacificDateKey();
  let tokensUsedToday = 0;
  let callsUsedToday = 0;
  let hydrogenCalls = 0;
  let flashLiteCalls = 0;

  for (const entry of aiUsageLog) {
    if (!entry.timestamp || getPacificDateKey(entry.timestamp) !== todayPt) continue;
    tokensUsedToday += Number(entry.totalTokens) || 0;
    callsUsedToday += 1;
    const modelLower = (entry.model ?? '').toLowerCase();
    if (modelLower.includes('hydrogen')) hydrogenCalls += 1;
    else if (modelLower.includes('flash-lite')) flashLiteCalls += 1;
  }

  const nowMs = Date.now();
  const findActiveLock = (needle: string, reason: ModelQuotaLock['reason']): ModelQuotaLock | null => {
    for (const [k, lock] of Object.entries(modelQuotaLocks)) {
      if (!k.toLowerCase().includes(needle)) continue;
      if (lock.reason !== reason) continue;
      const exp = Date.parse(lock.resetsAt);
      if (Number.isFinite(exp) && exp > nowMs) return lock;
    }
    return null;
  };

  const hydroQuotaLock = findActiveLock('hydrogen', 'daily_quota');
  const liteQuotaLock = findActiveLock('flash-lite', 'daily_quota');
  const liteHighDemandLock = findActiveLock('flash-lite', 'high_demand');

  const tokensRemainingToday = Math.max(0, dailyTokenLimit - tokensUsedToday);
  const callsRemainingToday = Math.max(0, dailyCallLimit - callsUsedToday);
  const hydrogenRemainingToday = hydroQuotaLock
    ? 0
    : Math.max(0, FREE_TIER_HYDROGEN_RPD - hydrogenCalls);
  const flashLiteRemainingToday = liteQuotaLock
    ? 0
    : Math.max(0, FREE_TIER_FLASH_LITE_RPD - flashLiteCalls);

  const effectiveCallCeiling = paidFallbackOnFreeFail
    ? Math.max(dailyCallLimit, 500)
    : dailyCallLimit;
  const effectiveTokenCeiling = paidFallbackOnFreeFail
    ? Math.max(dailyTokenLimit, 5_000_000)
    : dailyTokenLimit;
  const isLocalCapMaxed =
    tokensUsedToday >= effectiveTokenCeiling || callsUsedToday >= effectiveCallCeiling;
  const isUpstreamFreeMaxed =
    !isPaidWalletMode &&
    !paidFallbackOnFreeFail &&
    (Boolean(liteQuotaLock) || flashLiteRemainingToday <= 0);
  const isWorkBlocked = isLocalCapMaxed || isUpstreamFreeMaxed;
  const tokenBalancePct = isWorkBlocked
    ? 0
    : dailyTokenLimit > 0
      ? Math.round((tokensRemainingToday / dailyTokenLimit) * 100)
      : 100;

  // Roadmap queue workload (identical to RoadmapPanel)
  const items: RoadmapItem[] = config.roadmapItems ?? [];
  const doneCount = items.filter((i) => i.status === 'done').length;
  const doNowCount = items.filter((i) => i.status === 'do_now').length;
  const inProgressCount = items.filter((i) => i.status === 'in_progress').length;
  const pausedCount = items.filter((i) => i.status === 'paused').length;
  const parkedCount = items.filter((i) => i.status === 'parked').length;
  const completionPct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  const activeItems = items.filter((i) => i.status === 'do_now' || i.status === 'in_progress');
  const activeCount = activeItems.length;
  const agentActiveLoad = new Map<string, number>();
  for (const activeItem of activeItems) {
    for (const agId of activeItem.assignedAgents ?? []) {
      agentActiveLoad.set(agId, (agentActiveLoad.get(agId) ?? 0) + 1);
    }
  }

  let activeQueueTokens = 0;
  let activeQueueCalls = 0;
  let activeMaxWallHours = 0;
  let activeMaxRemainingHours = 0;
  let hasCrewContention = false;

  for (const item of activeItems) {
    const baseDuration = item.estimatedDuration ?? '2–4 hrs';
    const baseTokens = typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 35000;
    const assigned = item.assignedAgents ?? [];

    let effectiveCrewUnits = 0;
    for (const agId of assigned) {
      const load = Math.max(1, agentActiveLoad.get(agId) ?? 1);
      if (load > 1) hasCrewContention = true;
      effectiveCrewUnits += 1 / load;
    }

    const mode: TurnaroundMode = item.turnaroundMode ?? 'standard';
    const preset = TURNAROUND_SPEED_MAP[mode] ?? TURNAROUND_SPEED_MAP.standard;
    const clampedCrew = Math.max(0, Math.min(32, effectiveCrewUnits));
    const tier1 = Math.min(4, clampedCrew);
    const tier2 = Math.min(4, Math.max(0, clampedCrew - 4));
    const tier3 = Math.max(0, clampedCrew - 8);
    const agentSpeedBoost = 1 + tier1 * 0.25 + tier2 * 0.18 + tier3 * 0.12;
    const agentTokenFactor = 1 + tier1 * 0.18 + tier2 * 0.14 + tier3 * 0.1;

    const extraConcurrent = Math.max(0, activeCount - 1);
    const concurrencySpeedPenalty = 1 / (1 + Math.min(0.25, extraConcurrent * 0.05));
    const concurrencyTokenFactor = 1 + Math.min(0.24, extraConcurrent * 0.06);

    const totalSpeed = Math.max(0.75, preset.speedFactor * agentSpeedBoost * concurrencySpeedPenalty);
    const effectiveTokens = Math.round(
      baseTokens * preset.tokenMultiplier * agentTokenFactor * concurrencyTokenFactor
    );
    const estimatedCalls = effectiveTokens > 0 ? Math.max(1, Math.ceil(effectiveTokens / 12000)) : 0;

    const parsedRange = parseDurationHoursRange(baseDuration);
    const baseMidHours = parsedRange ? (parsedRange[0] + parsedRange[1]) / 2 : 4;
    const effectiveHours = baseMidHours / totalSpeed;
    const itemPct = Math.max(0, Math.min(100, item.progressPercent ?? (item.status === 'in_progress' ? 35 : 0)));
    const remainingHours = Math.max(0, effectiveHours * (1 - itemPct / 100));

    activeQueueTokens += effectiveTokens;
    activeQueueCalls += estimatedCalls;
    if (effectiveHours > activeMaxWallHours) {
      activeMaxWallHours = effectiveHours;
    }
    if (remainingHours > activeMaxRemainingHours) {
      activeMaxRemainingHours = remainingHours;
    }
  }

  const activeQueueFitsBalance =
    !isWorkBlocked &&
    activeQueueTokens <= tokensRemainingToday &&
    activeQueueCalls <= callsRemainingToday;

  return {
    monthlyHardUsdCeiling,
    isPaidWalletMode,
    paidFallbackOnFreeFail,
    dailyCallLimit,
    dailyTokenLimit,
    tokensUsedToday,
    callsUsedToday,
    tokensRemainingToday,
    callsRemainingToday,
    hydrogenRemainingToday,
    flashLiteRemainingToday,
    hydroQuotaLock,
    liteQuotaLock,
    liteHighDemandLock,
    isLocalCapMaxed,
    isUpstreamFreeMaxed,
    isWorkBlocked,
    tokenBalancePct,
    completionPct,
    totalRoadmapItems: items.length,
    doneCount,
    doNowCount,
    inProgressCount,
    pausedCount,
    parkedCount,
    activeCount,
    activeQueueTokens,
    activeQueueCalls,
    activeMaxWallHours,
    activeMaxRemainingHours,
    hasCrewContention,
    activeQueueFitsBalance,
  };
}
