import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Coins,
  Crosshair,
  Flame,
  Loader2,
  Lock,
  Pause,
  PauseCircle,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Rocket,
  Sparkles,
  Timer,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  AiUsageEntry,
  ModelQuotaLock,
  RoadmapItem,
  StudioConfig,
  StudioState,
} from '../types.ts';
import {
  fetchStudioState,
  fetchWorkspaceFingerprintApi,
  refreshAllRoadmapStatusesApi,
  requestRoadmapItemStatusApi,
} from '../lib/api.ts';
import { AGENT_CREW } from '../lib/agentCrew.ts';
import {
  computeRemainingWorkEta,
  formatProjectedClockEta,
  formatRemainingHours,
  useProcessEta,
} from '../lib/processEta.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import {
  PersonalClientMockupView,
  PersonalMockupTriggerButton,
  type MockupOrder,
  type PersonalClientMockupData,
} from './PersonalClientMockupView.tsx';
import { LiveStorefrontMockup } from './LiveStorefrontMockup.tsx';
import { VideoChainBlueprint } from './VideoChainBlueprint.tsx';
import {
  getRoadmapClientLabel,
  getRoadmapClientOptions,
  GLORIOSAS_AREPAS_CLIENT_ID,
  resolveRoadmapClientId,
  ZERORUN_CORE_CLIENT_ID,
} from '../lib/roadmapClients.ts';

interface RoadmapPanelProps {
  config: StudioConfig;
  initialClientFilter?: string;
  aiUsageLog?: AiUsageEntry[];
  modelQuotaLocks?: Record<string, ModelQuotaLock>;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onStateUpdate?: (nextState: StudioState) => void;
  onOpenCastingRoom?: () => void;
}

type TurnaroundMode = 'standard' | 'turbo' | 'blitz';

interface TurnaroundPreset {
  id: TurnaroundMode;
  label: string;
  badge: string;
  speedFactor: number;
  tokenMultiplier: number;
  tagline: string;
}

const TURNAROUND_PRESETS: TurnaroundPreset[] = [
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

const PHASES: RoadmapItem['phase'][] = [
  'Phase 0 · Top Priority · Video Instead of Slides',
  'Phase 1 · Core $0 Engines',
  'Phase 2 · Revenue Retrieval',
  'Phase 3 · Funds Management',
  'Phase 4 · Colab & Writers Room',
  'Phase 5 · Cinema Craft & Exit Plan',
  'Phase 6 · Automated Investment Engine',
  'Personal',
];

const STATUS_CYCLE: Record<RoadmapItem['status'], RoadmapItem['status']> = {
  planned: 'do_now',
  do_now: 'in_progress',
  in_progress: 'done',
  paused: 'in_progress',
  done: 'planned',
  parked: 'planned',
};

const STATUS_LABEL: Record<RoadmapItem['status'], string> = {
  do_now: 'Do Now',
  done: 'Live / Done',
  in_progress: 'In Progress',
  paused: 'Paused',
  planned: 'Planned',
  parked: 'Parked',
};

function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

function formatRelativeChecked(iso?: string): string {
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

type RoadmapSortMode = 'manual' | 'best_now' | 'eta_asc' | 'tokens_asc' | 'tokens_desc';

function parseDurationHoursRange(rawDuration: string): [number, number] | null {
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

function formatHoursDuration(hours: number): string {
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

function computeBoostedMetrics(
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

const FREE_TIER_HYDROGEN_RPD = 20;
const FREE_TIER_FLASH_LITE_RPD = 500;
const FREE_TIER_MAX_DAILY_CALLS = 250;
const FREE_TIER_MAX_DAILY_TOKENS = 1_000_000;
const PAID_WALLET_MAX_DAILY_CALLS = 500;
const PAID_WALLET_MAX_DAILY_TOKENS = 5_000_000;
const PAID_WALLET_DEFAULT_USD_CEILING = 25;

function getPacificDateKey(input: Date | string = new Date()): string {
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

function estimatePaidQueueUsd(tokens: number): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0;
  // Blended Flash paid-tier reference rate (~$0.10/1M input, ~$0.40/1M output -> ~$0.25/1M blended)
  return (tokens * 0.25) / 1_000_000;
}

function findMaxFreeCombo(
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

function computeBestNowScore(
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

export const RoadmapPanel: React.FC<RoadmapPanelProps> = ({
  config,
  initialClientFilter = 'all',
  aiUsageLog = [],
  modelQuotaLocks = {},
  onSaveConfig,
  onStateUpdate,
  onOpenCastingRoom,
}) => {
  const items = useMemo(() => config.roadmapItems ?? [], [config.roadmapItems]);
  const clientOptions = useMemo(() => getRoadmapClientOptions(config), [config]);
  const [clientFilter, setClientFilter] = useState<string>(initialClientFilter || 'all');
  const [filter, setFilter] = useState<'all' | RoadmapItem['status']>('all');
  const [sortMode, setSortMode] = useState<RoadmapSortMode>('manual');
  const [newTitle, setNewTitle] = useState('');
  const [newDetail, setNewDetail] = useState('');
  const [newPhase, setNewPhase] = useState<RoadmapItem['phase']>(
    'Phase 0 · Top Priority · Video Instead of Slides'
  );
  const [newClientId, setNewClientId] = useState<string>(
    initialClientFilter && initialClientFilter !== 'all'
      ? initialClientFilter
      : ZERORUN_CORE_CLIENT_ID
  );
  const [newRail, setNewRail] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [newTokens, setNewTokens] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialClientFilter) {
      setClientFilter(initialClientFilter);
      if (initialClientFilter !== 'all') {
        setNewClientId(initialClientFilter);
      }
    }
  }, [initialClientFilter]);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshAllNotice, setRefreshAllNotice] = useState<string | null>(null);
  const [refreshAllError, setRefreshAllError] = useState<string | null>(null);
  const [raisingCap, setRaisingCap] = useState(false);
  const [supercharging, setSupercharging] = useState(false);
  const [expandedReportIds, setExpandedReportIds] = useState<Record<string, boolean>>({});
  const [expandedDelegateIds, setExpandedDelegateIds] = useState<Record<string, boolean>>({});
  const [statusErrors, setStatusErrors] = useState<Record<string, string>>({});
  const [personalMockup, setPersonalMockup] = useState<PersonalClientMockupData | null>(null);
  const [showPersonalMockup, setShowPersonalMockup] = useState(false);
  const [showLiveStorefront, setShowLiveStorefront] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/private-roadmap-mockup')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { available?: boolean; data?: PersonalClientMockupData } | null) => {
        if (active && payload?.available && payload.data) {
          setPersonalMockup(payload.data);
        }
      })
      .catch(() => {
        // Optional local-only preview not present
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUpdatePersonalMockup = async (nextData: PersonalClientMockupData) => {
    setPersonalMockup(nextData);
    try {
      await fetch('/api/private-roadmap-mockup', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: nextData }),
      });
    } catch {
      // Keep optimistic local UI state
    }
  };

  const handlePlaceStorefrontOrder = async (newOrder: MockupOrder) => {
    if (!personalMockup) return;
    const nextData: PersonalClientMockupData = {
      ...personalMockup,
      orders: [newOrder, ...personalMockup.orders],
    };
    await handleUpdatePersonalMockup(nextData);
  };

  const singleCheckEta = useProcessEta(Boolean(checkingId), 4500);

  // Smart Change-Triggered Auto-Refresh ("Auto-Sync on Change" — OFF by default until activated)
  const [autoSyncOnChange, setAutoSyncOnChange] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('zerorun_roadmap_autosync_on_change_v2');
      return saved === '1';
    } catch {
      return false;
    }
  });
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<string | null>(null);
  const lastSyncedFpRef = useRef<string | null>(
    (() => {
      try {
        return localStorage.getItem('zerorun_roadmap_last_synced_fp_v1');
      } catch {
        return null;
      }
    })()
  );
  const lastAutoTriggerMsRef = useRef<number>(0);

  const toggleAutoSyncOnChange = () => {
    setAutoSyncOnChange((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('zerorun_roadmap_autosync_on_change_v2', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      setRefreshAllNotice(
        next
          ? 'Auto-Sync on Change ON: watches local workspace files (0 tokens) every 25s and refreshes active progress bars only when code changes.'
          : 'Auto-Sync on Change OFF — Roadmap tasks stay paused and zero background AI checks will run unless you activate them.'
      );
      return next;
    });
  };

  // Build unified studio roster for delegation (Hired Specialists first + Core Studio Crew)
  const delegatableAgents = useMemo(() => {
    const hired = (config.hiredAgents ?? []).map((a) => ({
      id: a.id,
      name: a.firstName,
      role: a.title,
      accentHex: a.avatar?.accentHex ?? '#10b981',
      isHired: true,
    }));
    const core = AGENT_CREW.map((a) => ({
      id: a.id,
      name: a.firstName,
      role: a.title,
      accentHex: a.accentHex,
      isHired: false,
    }));
    return [...hired, ...core];
  }, [config.hiredAgents]);

  const agentLookup = useMemo(() => {
    const map = new Map<string, (typeof delegatableAgents)[number]>();
    for (const ag of delegatableAgents) {
      map.set(ag.id, ag);
      map.set(ag.name.toLowerCase(), ag);
    }
    return map;
  }, [delegatableAgents]);

  const clientScopedItems = useMemo(
    () =>
      clientFilter === 'all'
        ? items
        : items.filter((i) => resolveRoadmapClientId(i) === clientFilter),
    [items, clientFilter]
  );
  const doNowItems = useMemo(
    () => clientScopedItems.filter((i) => i.status === 'do_now'),
    [clientScopedItems]
  );
  const activeStatusItems = useMemo(
    () => items.filter((i) => i.status === 'do_now' || i.status === 'in_progress'),
    [items]
  );
  const batchRefreshEta = useProcessEta(
    refreshingAll,
    3500 + Math.max(1, activeStatusItems.length) * 1400
  );
  const doneCount = clientScopedItems.filter((i) => i.status === 'done').length;
  const inProgressCount = clientScopedItems.filter((i) => i.status === 'in_progress').length;
  const pausedCount = clientScopedItems.filter((i) => i.status === 'paused').length;
  const plannedCount = clientScopedItems.filter((i) => i.status === 'planned').length;
  const parkedCount = clientScopedItems.filter((i) => i.status === 'parked').length;
  const completionPct =
    clientScopedItems.length > 0 ? Math.round((doneCount / clientScopedItems.length) * 100) : 0;

  // Live daily token & Free Tier request quota calculation (aligned to midnight Pacific Time)
  const monthlyHardUsdCeiling = config.aiBudget?.monthlyHardUsdCeiling ?? 0;
  const isPaidWalletMode = monthlyHardUsdCeiling > 0;
  const paidFallbackOnFreeFail = Boolean(config.aiBudget?.paidFallbackOnFreeFail);
  const dailyCallLimit = config.aiBudget?.dailyCallLimit ?? 200;
  const dailyTokenLimit = config.aiBudget?.dailyTokenLimit ?? 500000;
  const todayUsage = useMemo(() => {
    const todayPt = getPacificDateKey();
    let tokens = 0;
    let calls = 0;
    let hydrogenCalls = 0;
    let flashLiteCalls = 0;
    for (const entry of aiUsageLog) {
      if (!entry.timestamp || getPacificDateKey(entry.timestamp) !== todayPt) continue;
      tokens += Number(entry.totalTokens) || 0;
      calls += 1;
      const modelLower = (entry.model ?? '').toLowerCase();
      if (modelLower.includes('hydrogen')) hydrogenCalls += 1;
      else if (modelLower.includes('flash-lite')) flashLiteCalls += 1;
    }
    return { tokens, calls, hydrogenCalls, flashLiteCalls };
  }, [aiUsageLog]);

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
  const formatResetRemaining = (resetsAtIso?: string): string => {
    if (!resetsAtIso) return '12am PT';
    const diffMs = Math.max(0, Date.parse(resetsAtIso) - Date.now());
    const totalMins = Math.ceil(diffMs / 60_000);
    if (totalMins < 60) return `~${Math.max(1, totalMins)}m`;
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `~${hrs}h ${mins}m` : `~${hrs}h`;
  };

  const hydroQuotaLock = findActiveLock('hydrogen', 'daily_quota');
  const liteQuotaLock = findActiveLock('flash-lite', 'daily_quota');
  const liteHighDemandLock = findActiveLock('flash-lite', 'high_demand');

  const tokensUsedToday = todayUsage.tokens;
  const callsUsedToday = todayUsage.calls;
  const tokensRemainingToday = Math.max(0, dailyTokenLimit - tokensUsedToday);
  const callsRemainingToday = Math.max(0, dailyCallLimit - callsUsedToday);
  const hydrogenRemainingToday = hydroQuotaLock
    ? 0
    : Math.max(0, FREE_TIER_HYDROGEN_RPD - todayUsage.hydrogenCalls);
  const flashLiteRemainingToday = liteQuotaLock
    ? 0
    : Math.max(0, FREE_TIER_FLASH_LITE_RPD - todayUsage.flashLiteCalls);

  const effectiveCallCeiling = paidFallbackOnFreeFail
    ? Math.max(dailyCallLimit, PAID_WALLET_MAX_DAILY_CALLS)
    : dailyCallLimit;
  const effectiveTokenCeiling = paidFallbackOnFreeFail
    ? Math.max(dailyTokenLimit, PAID_WALLET_MAX_DAILY_TOKENS)
    : dailyTokenLimit;
  const isLocalCapMaxed =
    tokensUsedToday >= effectiveTokenCeiling || callsUsedToday >= effectiveCallCeiling;
  const isUpstreamFreeMaxed =
    !isPaidWalletMode &&
    !paidFallbackOnFreeFail &&
    (Boolean(liteQuotaLock) || flashLiteRemainingToday <= 0);
  const isWorkBlocked = isLocalCapMaxed || isUpstreamFreeMaxed;
  const isAutoSync503Paused =
    Boolean(liteHighDemandLock) && !isPaidWalletMode && !paidFallbackOnFreeFail;
  const tokenBalancePct = isWorkBlocked
    ? 0
    : dailyTokenLimit > 0
      ? Math.round((tokensRemainingToday / dailyTokenLimit) * 100)
      : 100;

  // Live multi-task workload model: recalculates EVERY card when crew, mode, or active statuses change
  const studioWorkload = useMemo(() => {
    const activeItems = items.filter((i) => i.status === 'do_now' || i.status === 'in_progress');
    const activeCount = activeItems.length;
    const agentActiveLoad = new Map<string, number>();

    for (const activeItem of activeItems) {
      for (const agId of activeItem.assignedAgents ?? []) {
        agentActiveLoad.set(agId, (agentActiveLoad.get(agId) ?? 0) + 1);
      }
    }

    const byId = new Map<
      string,
      {
        metrics: ReturnType<typeof computeBoostedMetrics>;
        effectiveCrewUnits: number;
        sharedCrewCount: number;
        concurrentTasks: number;
      }
    >();

    let activeTokens = 0;
    let activeCalls = 0;
    let activeMaxWallHours = 0;
    let activeMaxRemainingHours = 0;
    let totalSharedAssignments = 0;

    for (const item of items) {
      const isDone = item.status === 'done';
      const isActive = item.status === 'do_now' || item.status === 'in_progress';
      const baseDuration = item.estimatedDuration ?? (isDone ? 'Shipped' : '2–4 hrs');
      const baseTokens =
        typeof item.estimatedTokens === 'number' ? item.estimatedTokens : isDone ? 0 : 35000;
      const assigned = item.assignedAgents ?? [];

      let effectiveCrewUnits = 0;
      let sharedCrewCount = 0;
      for (const agId of assigned) {
        const currentLoad = agentActiveLoad.get(agId) ?? 0;
        const divisor = isActive ? Math.max(1, currentLoad) : currentLoad + 1;
        effectiveCrewUnits += 1 / divisor;
        if ((isActive && currentLoad > 1) || (!isActive && currentLoad > 0)) {
          sharedCrewCount += 1;
        }
      }

      const concurrentTasks = isActive ? Math.max(1, activeCount) : Math.max(1, activeCount + 1);
      const metrics = computeBoostedMetrics(
        baseDuration,
        baseTokens,
        item.turnaroundMode ?? 'standard',
        effectiveCrewUnits,
        isDone ? 1 : concurrentTasks
      );

      byId.set(item.id, {
        metrics,
        effectiveCrewUnits,
        sharedCrewCount,
        concurrentTasks: isDone ? 1 : concurrentTasks,
      });

      if (isActive) {
        activeTokens += metrics.effectiveTokens;
        activeCalls += metrics.estimatedCalls;
        activeMaxWallHours = Math.max(activeMaxWallHours, metrics.effectiveHours);
        const itemPct = Math.max(
          0,
          Math.min(100, item.progressPercent ?? (item.status === 'in_progress' ? 35 : 0))
        );
        const itemRemHours = Math.max(0, metrics.effectiveHours * (1 - itemPct / 100));
        activeMaxRemainingHours = Math.max(activeMaxRemainingHours, itemRemHours);
        if (sharedCrewCount > 0) totalSharedAssignments += 1;
      }
    }

    return {
      byId,
      agentActiveLoad,
      activeCount,
      activeTokens,
      activeCalls,
      activeMaxWallHours,
      activeMaxRemainingHours,
      hasCrewContention: totalSharedAssignments > 0,
    };
  }, [items]);

  const activeQueueTokens = studioWorkload.activeTokens;
  const activeQueueCalls = studioWorkload.activeCalls;
  const activeQueueFitsBalance =
    activeQueueTokens <= tokensRemainingToday && activeQueueCalls <= callsRemainingToday;

  const persistOrder = async (nextItems: RoadmapItem[], activeId?: string) => {
    if (activeId) setMutatingId(activeId);
    try {
      const withOrder = nextItems.map((item, idx) => ({ ...item, sortOrder: idx }));
      await onSaveConfig({ roadmapItems: withOrder });
    } finally {
      if (activeId) setMutatingId(null);
    }
  };

  const handleSetStatus = async (id: string, nextStatus: RoadmapItem['status']) => {
    const nextItems = items.map((item) => {
      if (item.id !== id) return item;
      const nextProgress =
        nextStatus === 'done'
          ? 100
          : nextStatus === 'in_progress' && typeof item.progressPercent !== 'number'
            ? 25
            : item.progressPercent;
      return {
        ...item,
        status: nextStatus,
        ...(typeof nextProgress === 'number' ? { progressPercent: nextProgress } : {}),
      };
    });
    await persistOrder(nextItems, id);
  };

  const handleCycleStatus = async (id: string) => {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    await handleSetStatus(id, STATUS_CYCLE[target.status]);
  };

  const handleToggleDoNow = async (item: RoadmapItem) => {
    await handleSetStatus(item.id, item.status === 'do_now' ? 'planned' : 'do_now');
  };

  const handlePauseItem = async (item: RoadmapItem) => {
    const resumeTarget: 'do_now' | 'in_progress' =
      item.status === 'do_now' ? 'do_now' : 'in_progress';
    const preservedProgress =
      typeof item.progressPercent === 'number'
        ? item.progressPercent
        : item.status === 'in_progress'
          ? 35
          : 15;
    const nextItems = items.map((entry) =>
      entry.id === item.id
        ? {
            ...entry,
            status: 'paused' as const,
            pausedFromStatus: resumeTarget,
            pausedAt: new Date().toISOString(),
            progressPercent: preservedProgress,
          }
        : entry
    );
    await persistOrder(nextItems, item.id);
  };

  const handleResumeItem = async (item: RoadmapItem) => {
    const resumeTarget: 'do_now' | 'in_progress' = item.pausedFromStatus ?? 'in_progress';
    const nextItems = items.map((entry) => {
      if (entry.id !== item.id) return entry;
      const { pausedFromStatus: _prevFrom, pausedAt: _prevAt, ...rest } = entry;
      return {
        ...rest,
        status: resumeTarget,
      };
    });
    await persistOrder(nextItems, item.id);
  };

  const handlePauseAllActive = async () => {
    if (activeStatusItems.length === 0) return;
    setSupercharging(true);
    setRefreshAllError(null);
    try {
      const nowIso = new Date().toISOString();
      let pausedNow = 0;
      const nextItems = items.map((entry) => {
        if (entry.status !== 'do_now' && entry.status !== 'in_progress') return entry;
        pausedNow += 1;
        const resumeTarget: 'do_now' | 'in_progress' =
          entry.status === 'do_now' ? 'do_now' : 'in_progress';
        const preservedProgress =
          typeof entry.progressPercent === 'number'
            ? entry.progressPercent
            : entry.status === 'in_progress'
              ? 35
              : 15;
        return {
          ...entry,
          status: 'paused' as const,
          pausedFromStatus: resumeTarget,
          pausedAt: nowIso,
          progressPercent: preservedProgress,
        };
      });
      await persistOrder(nextItems);
      setRefreshAllNotice(
        `Paused ${pausedNow} active task${pausedNow === 1 ? '' : 's'} (progress saved) — full studio crew & daily balance are now free to route to any selected task.`
      );
    } finally {
      setSupercharging(false);
    }
  };

  const handleResumeAllPaused = async () => {
    if (pausedCount === 0) return;
    setSupercharging(true);
    setRefreshAllError(null);
    try {
      let resumedNow = 0;
      const nextItems = items.map((entry) => {
        if (entry.status !== 'paused') return entry;
        resumedNow += 1;
        const resumeTarget: 'do_now' | 'in_progress' = entry.pausedFromStatus ?? 'in_progress';
        const { pausedFromStatus: _prevFrom, pausedAt: _prevAt, ...rest } = entry;
        return {
          ...rest,
          status: resumeTarget,
        };
      });
      await persistOrder(nextItems);
      setRefreshAllNotice(
        `Resumed ${resumedNow} paused task${resumedNow === 1 ? '' : 's'} back into your active queue.`
      );
    } finally {
      setSupercharging(false);
    }
  };

  const handleSoloFocusItem = async (target: RoadmapItem) => {
    if (target.status === 'done') return;
    setSupercharging(true);
    setRefreshAllError(null);
    try {
      const nowIso = new Date().toISOString();
      const baseDuration = target.estimatedDuration ?? '2–4 hrs';
      const baseTokens =
        typeof target.estimatedTokens === 'number' ? target.estimatedTokens : 35000;
      const allAgentIds = delegatableAgents.map((a) => a.id);

      // Compute highest speed & crew for this single task with ZERO other active tasks
      const modesBySpeed: TurnaroundMode[] = ['blitz', 'turbo', 'standard'];
      let best: {
        mode: TurnaroundMode;
        assignedAgents: string[];
        metrics: ReturnType<typeof computeBoostedMetrics>;
      } = {
        mode: 'standard',
        assignedAgents: [],
        metrics: computeBoostedMetrics(baseDuration, baseTokens, 'standard', 0, 1),
      };

      for (const mode of modesBySpeed) {
        for (let crewCount = allAgentIds.length; crewCount >= 0; crewCount -= 1) {
          const metrics = computeBoostedMetrics(baseDuration, baseTokens, mode, crewCount, 1);
          const fits =
            metrics.effectiveTokens <= tokensRemainingToday &&
            metrics.estimatedCalls <= callsRemainingToday;
          if (!fits) continue;
          if (
            metrics.speedFactor > best.metrics.speedFactor ||
            (metrics.speedFactor === best.metrics.speedFactor &&
              metrics.effectiveTokens < best.metrics.effectiveTokens)
          ) {
            best = {
              mode,
              assignedAgents: allAgentIds.slice(0, crewCount),
              metrics,
            };
          }
          break;
        }
      }

      let pausedOthers = 0;
      const nextItems = items.map((entry) => {
        if (entry.id === target.id) {
          const { pausedFromStatus: _prevFrom, pausedAt: _prevAt, ...rest } = entry;
          return {
            ...rest,
            status: 'do_now' as const,
            turnaroundMode: best.mode,
            assignedAgents: best.assignedAgents,
          };
        }
        if (entry.status === 'do_now' || entry.status === 'in_progress') {
          pausedOthers += 1;
          const resumeTarget: 'do_now' | 'in_progress' =
            entry.status === 'do_now' ? 'do_now' : 'in_progress';
          const preservedProgress =
            typeof entry.progressPercent === 'number'
              ? entry.progressPercent
              : entry.status === 'in_progress'
                ? 35
                : 15;
          return {
            ...entry,
            status: 'paused' as const,
            pausedFromStatus: resumeTarget,
            pausedAt: nowIso,
            progressPercent: preservedProgress,
          };
        }
        return entry;
      });

      await persistOrder(nextItems, target.id);
      const modeLabel =
        best.mode === 'blitz' ? 'Blitz' : best.mode === 'turbo' ? 'Turbo' : 'Standard';
      setRefreshAllNotice(
        `${pausedOthers > 0 ? `Paused ${pausedOthers} other active task${pausedOthers === 1 ? '' : 's'} and routed` : 'Routed'} full power to "${target.title}" (${modeLabel} + ${best.assignedAgents.length} crew · ${best.metrics.speedFactor.toFixed(1)}× speed · ~${formatCompactTokens(best.metrics.effectiveTokens)} tokens).`
      );
    } finally {
      setSupercharging(false);
    }
  };

  const handleTogglePark = async (item: RoadmapItem) => {
    await handleSetStatus(item.id, item.status === 'parked' ? 'planned' : 'parked');
  };

  const handleSetTurnaroundMode = async (id: string, mode: TurnaroundMode) => {
    const nextItems = items.map((item) =>
      item.id === id ? { ...item, turnaroundMode: mode } : item
    );
    await persistOrder(nextItems, id);
  };

  const handleToggleAssignedAgent = async (itemId: string, agentId: string) => {
    const nextItems = items.map((item) => {
      if (item.id !== itemId) return item;
      const current = item.assignedAgents ?? [];
      const exists = current.includes(agentId);
      const nextAgents = exists
        ? current.filter((a) => a !== agentId)
        : current.length < 32
          ? [...current, agentId]
          : current;
      return { ...item, assignedAgents: nextAgents };
    });
    await persistOrder(nextItems, itemId);
  };

  const handleAssignWholeTeam = async (itemId: string) => {
    const allIds = delegatableAgents.slice(0, 32).map((a) => a.id);
    const nextItems = items.map((item) =>
      item.id === itemId ? { ...item, assignedAgents: allIds } : item
    );
    await persistOrder(nextItems, itemId);
  };

  const computeItemMaxFreePlan = (item: RoadmapItem) => {
    const allIds = delegatableAgents.slice(0, 32).map((a) => a.id);
    const isItemActive = item.status === 'do_now' || item.status === 'in_progress';
    const concurrentTasks = isItemActive
      ? Math.max(1, studioWorkload.activeCount)
      : Math.max(1, studioWorkload.activeCount + 1);

    // Count load across OTHER active tasks and recompute their exact tokens/calls without this item's contention
    const otherActiveItems = activeStatusItems.filter((a) => a.id !== item.id);
    const otherAgentLoad = new Map<string, number>();
    for (const activeItem of otherActiveItems) {
      for (const agId of activeItem.assignedAgents ?? []) {
        otherAgentLoad.set(agId, (otherAgentLoad.get(agId) ?? 0) + 1);
      }
    }

    let otherActiveTokens = 0;
    let otherActiveCalls = 0;
    for (const other of otherActiveItems) {
      const otherAssigned = other.assignedAgents ?? [];
      const otherEffCrew = otherAssigned.reduce(
        (sum, agId) => sum + 1 / Math.max(1, otherAgentLoad.get(agId) ?? 1),
        0
      );
      const otherMetrics = computeBoostedMetrics(
        other.estimatedDuration ?? '2–4 hrs',
        typeof other.estimatedTokens === 'number' ? other.estimatedTokens : 35000,
        other.turnaroundMode ?? 'standard',
        otherEffCrew,
        concurrentTasks
      );
      otherActiveTokens += otherMetrics.effectiveTokens;
      otherActiveCalls += otherMetrics.estimatedCalls;
    }

    const headroomTokens = Math.max(0, tokensRemainingToday - otherActiveTokens);
    const headroomCalls = Math.max(0, callsRemainingToday - otherActiveCalls);

    const orderedAgentIds = [...allIds].sort(
      (a, b) => (otherAgentLoad.get(a) ?? 0) - (otherAgentLoad.get(b) ?? 0)
    );

    const baseDuration = item.estimatedDuration ?? '2–4 hrs';
    const baseTokens = typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 35000;
    const best = findMaxFreeCombo(
      baseDuration,
      baseTokens,
      headroomTokens,
      headroomCalls,
      orderedAgentIds,
      concurrentTasks,
      (agId) => 1 / ((otherAgentLoad.get(agId) ?? 0) + 1)
    );

    const currentMode = item.turnaroundMode ?? 'standard';
    const currentAssigned = item.assignedAgents ?? [];
    const hasBoostOrCrew = currentMode !== 'standard' || currentAssigned.length > 0;
    const isMaxedActive =
      hasBoostOrCrew &&
      currentMode === best.mode &&
      currentAssigned.length === best.assignedAgents.length &&
      currentAssigned.every((id) => best.assignedAgents.includes(id));

    return { best, isMaxedActive };
  };

  const handleSuperchargeItem = async (item: RoadmapItem) => {
    const { best, isMaxedActive } = computeItemMaxFreePlan(item);

    if (isMaxedActive) {
      const nextItems = items.map((entry) =>
        entry.id === item.id
          ? {
              ...entry,
              turnaroundMode: 'standard' as const,
              assignedAgents: [],
            }
          : entry
      );
      await persistOrder(nextItems, item.id);
      setRefreshAllError(null);
      setRefreshAllNotice(
        `Turned off Max in ${isPaidWalletMode ? 'wallet' : '$0'} cap for "${item.title}" (reset to Standard speed · 0 crew).`
      );
      return;
    }

    const nextItems = items.map((entry) =>
      entry.id === item.id
        ? {
            ...entry,
            turnaroundMode: best.mode,
            assignedAgents: best.assignedAgents,
          }
        : entry
    );
    await persistOrder(nextItems, item.id);
    setRefreshAllError(null);
    if (best.mode === 'standard' && best.assignedAgents.length === 0) {
      setRefreshAllNotice(
        `"${item.title}" is already at the highest boost that fits today's remaining balance.`
      );
      return;
    }
    setRefreshAllNotice(
      `Supercharged "${item.title}" to ${best.mode === 'blitz' ? 'Blitz' : best.mode === 'turbo' ? 'Turbo' : 'Standard'} + ${best.assignedAgents.length} crew (${best.metrics.speedFactor.toFixed(1)}× speed · ~${formatCompactTokens(best.metrics.effectiveTokens)} tokens · ~${best.metrics.estimatedCalls} calls within shared cap).`
    );
  };

  const superchargeTargets = useMemo(() => {
    const prioritized = [
      ...items.filter((i) => i.status === 'do_now'),
      ...items.filter((i) => i.status === 'in_progress'),
    ];
    if (prioritized.length > 0) return prioritized;
    return items.filter((i) => i.status === 'planned').slice(0, 4);
  }, [items]);

  const buildTierSuperchargePlan = (capTokens: number, capCalls: number) => {
    const allIds = delegatableAgents.slice(0, 32).map((a) => a.id);
    const targetCount = superchargeTargets.length;
    const remainingBudgetTokens = Math.max(0, capTokens - tokensUsedToday);
    const remainingBudgetCalls = Math.max(0, capCalls - callsUsedToday);

    // Partition studio crew across concurrent tasks (zero crew contention when targetCount <= crew size)
    const dedicatedSlices = new Map<string, string[]>();
    const sliceLoad = new Map<string, number>();
    superchargeTargets.forEach((t) => dedicatedSlices.set(t.id, []));
    if (targetCount > 0 && allIds.length > 0) {
      if (targetCount === 1) {
        dedicatedSlices.set(superchargeTargets[0].id, allIds);
        allIds.forEach((agId) => sliceLoad.set(agId, 1));
      } else {
        allIds.forEach((agId, idx) => {
          const target = superchargeTargets[idx % targetCount];
          dedicatedSlices.get(target.id)?.push(agId);
          sliceLoad.set(agId, (sliceLoad.get(agId) ?? 0) + 1);
        });
        superchargeTargets.forEach((t, idx) => {
          const slice = dedicatedSlices.get(t.id);
          if (slice && slice.length === 0) {
            const agId = allIds[idx % allIds.length];
            slice.push(agId);
            sliceLoad.set(agId, (sliceLoad.get(agId) ?? 0) + 1);
          }
        });
      }
    }

    const baseCostById = new Map<string, { tokens: number; calls: number }>();
    let reservedBaseTokens = 0;
    let reservedBaseCalls = 0;
    for (const target of superchargeTargets) {
      const baseTok = typeof target.estimatedTokens === 'number' ? target.estimatedTokens : 35000;
      const baseMetrics = computeBoostedMetrics(
        target.estimatedDuration ?? '2–4 hrs',
        baseTok,
        'standard',
        0,
        Math.max(1, targetCount)
      );
      baseCostById.set(target.id, {
        tokens: baseMetrics.effectiveTokens,
        calls: baseMetrics.estimatedCalls,
      });
      reservedBaseTokens += baseMetrics.effectiveTokens;
      reservedBaseCalls += baseMetrics.estimatedCalls;
    }

    const planById = new Map<
      string,
      {
        mode: TurnaroundMode;
        assignedAgents: string[];
        effectiveTokens: number;
        estimatedCalls: number;
        speedFactor: number;
      }
    >();

    let spentTokens = 0;
    let spentCalls = 0;
    let remainingBaseTokens = reservedBaseTokens;
    let remainingBaseCalls = reservedBaseCalls;

    for (const target of superchargeTargets) {
      const baseTok = typeof target.estimatedTokens === 'number' ? target.estimatedTokens : 35000;
      const baseReserve = baseCostById.get(target.id) ?? { tokens: baseTok, calls: 1 };
      remainingBaseTokens = Math.max(0, remainingBaseTokens - baseReserve.tokens);
      remainingBaseCalls = Math.max(0, remainingBaseCalls - baseReserve.calls);

      const headroomTokens = Math.max(0, remainingBudgetTokens - spentTokens - remainingBaseTokens);
      const headroomCalls = Math.max(0, remainingBudgetCalls - spentCalls - remainingBaseCalls);
      const sliceAgents = dedicatedSlices.get(target.id) ?? [];

      const best = findMaxFreeCombo(
        target.estimatedDuration ?? '2–4 hrs',
        baseTok,
        headroomTokens,
        headroomCalls,
        sliceAgents,
        Math.max(1, targetCount),
        (agId) => 1 / Math.max(1, sliceLoad.get(agId) ?? 1)
      );
      planById.set(target.id, {
        mode: best.mode,
        assignedAgents: best.assignedAgents,
        effectiveTokens: best.metrics.effectiveTokens,
        estimatedCalls: best.metrics.estimatedCalls,
        speedFactor: best.metrics.speedFactor,
      });
      spentTokens += best.metrics.effectiveTokens;
      spentCalls += best.metrics.estimatedCalls;
    }

    return { planById, totalTokens: spentTokens, totalCalls: spentCalls };
  };

  const optimalSuperchargePlan = useMemo(
    () => buildTierSuperchargePlan(FREE_TIER_MAX_DAILY_TOKENS, FREE_TIER_MAX_DAILY_CALLS),
    [delegatableAgents, superchargeTargets, tokensUsedToday, callsUsedToday]
  );

  const optimalWalletPlan = useMemo(
    () => buildTierSuperchargePlan(PAID_WALLET_MAX_DAILY_TOKENS, PAID_WALLET_MAX_DAILY_CALLS),
    [delegatableAgents, superchargeTargets, tokensUsedToday, callsUsedToday]
  );

  const isSupercharged = useMemo(() => {
    const budget = config.aiBudget;
    const capMaxed =
      (budget?.dailyCallLimit ?? 0) >= FREE_TIER_MAX_DAILY_CALLS &&
      (budget?.dailyTokenLimit ?? 0) >= FREE_TIER_MAX_DAILY_TOKENS &&
      (budget?.monthlyHardUsdCeiling ?? 0) === 0;
    if (!capMaxed || superchargeTargets.length === 0) return false;
    return superchargeTargets.every((item) => {
      const targetPlan = optimalSuperchargePlan.planById.get(item.id);
      if (!targetPlan) return true;
      const assigned = item.assignedAgents ?? [];
      return (
        (item.turnaroundMode ?? 'standard') === targetPlan.mode &&
        assigned.length === targetPlan.assignedAgents.length &&
        assigned.every((id) => targetPlan.assignedAgents.includes(id))
      );
    });
  }, [config.aiBudget, superchargeTargets, optimalSuperchargePlan]);

  const isWalletSupercharged = useMemo(() => {
    const budget = config.aiBudget;
    const walletMaxed =
      (budget?.dailyCallLimit ?? 0) >= PAID_WALLET_MAX_DAILY_CALLS &&
      (budget?.dailyTokenLimit ?? 0) >= PAID_WALLET_MAX_DAILY_TOKENS &&
      (budget?.monthlyHardUsdCeiling ?? 0) > 0;
    if (!walletMaxed || superchargeTargets.length === 0) return false;
    return superchargeTargets.every((item) => {
      const targetPlan = optimalWalletPlan.planById.get(item.id);
      if (!targetPlan) return true;
      const assigned = item.assignedAgents ?? [];
      return (
        (item.turnaroundMode ?? 'standard') === targetPlan.mode &&
        assigned.length === targetPlan.assignedAgents.length &&
        assigned.every((id) => targetPlan.assignedAgents.includes(id))
      );
    });
  }, [config.aiBudget, superchargeTargets, optimalWalletPlan]);

  const hasAnyActiveBoost = useMemo(
    () =>
      superchargeTargets.some(
        (item) =>
          (item.turnaroundMode ?? 'standard') !== 'standard' ||
          (item.assignedAgents?.length ?? 0) > 0
      ),
    [superchargeTargets]
  );

  const handleSuperchargeDev = async () => {
    if (supercharging) return;
    setSupercharging(true);
    setRefreshAllError(null);
    try {
      const nextBudget = {
        dailyCallLimit: FREE_TIER_MAX_DAILY_CALLS,
        dailyTokenLimit: FREE_TIER_MAX_DAILY_TOKENS,
        monthlyHardUsdCeiling: 0,
        paidFallbackOnFreeFail,
      };
      const { planById, totalTokens: spentSoFar, totalCalls: callsSoFar } = optimalSuperchargePlan;

      const nextItems = items.map((item, idx) => {
        const planned = planById.get(item.id);
        if (!planned) return { ...item, sortOrder: idx };
        return {
          ...item,
          sortOrder: idx,
          turnaroundMode: planned.mode,
          assignedAgents: planned.assignedAgents,
        };
      });

      await onSaveConfig({
        aiBudget: nextBudget,
        roadmapItems: nextItems,
      });

      const boostedCount = planById.size;
      const topSpeed =
        boostedCount > 0
          ? Math.max(...Array.from(planById.values()).map((p) => p.speedFactor))
          : 1;
      const pctOfCap =
        FREE_TIER_MAX_DAILY_TOKENS > 0
          ? Math.min(999, Math.round(((tokensUsedToday + spentSoFar) / FREE_TIER_MAX_DAILY_TOKENS) * 100))
          : 0;
      const splitNote =
        boostedCount > 1 ? ` with zero-overlap crew split across ${boostedCount} active tasks` : '';

      setRefreshAllNotice(
        boostedCount > 0
          ? `Supercharge Dev ($0 Max) active: locked $0.00 Free Tier (${FREE_TIER_MAX_DAILY_CALLS} calls / 1.0M tokens/day) and boosted ${boostedCount} ${boostedCount === 1 ? 'task' : 'tasks'}${splitNote} up to ${topSpeed.toFixed(1)}× speed (~${formatCompactTokens(spentSoFar)} tokens · ~${callsSoFar} calls · ${pctOfCap}% of daily cap).`
          : `Supercharge Dev ($0 Max) active: locked $0.00 Free Tier (${FREE_TIER_MAX_DAILY_CALLS} calls / 1.0M tokens/day).`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Supercharge Dev failed.';
      setRefreshAllError(msg);
    } finally {
      setSupercharging(false);
    }
  };

  const handleSuperchargeWallet = async () => {
    if (supercharging) return;
    setSupercharging(true);
    setRefreshAllError(null);
    try {
      const targetUsdCeiling = Math.max(
        PAID_WALLET_DEFAULT_USD_CEILING,
        config.aiBudget?.monthlyHardUsdCeiling ?? 0
      );
      const nextBudget = {
        dailyCallLimit: PAID_WALLET_MAX_DAILY_CALLS,
        dailyTokenLimit: PAID_WALLET_MAX_DAILY_TOKENS,
        monthlyHardUsdCeiling: targetUsdCeiling,
        paidFallbackOnFreeFail,
      };
      const { planById, totalTokens: spentSoFar, totalCalls: callsSoFar } = optimalWalletPlan;

      const nextItems = items.map((item, idx) => {
        const planned = planById.get(item.id);
        if (!planned) return { ...item, sortOrder: idx };
        return {
          ...item,
          sortOrder: idx,
          turnaroundMode: planned.mode,
          assignedAgents: planned.assignedAgents,
        };
      });

      await onSaveConfig({
        aiBudget: nextBudget,
        roadmapItems: nextItems,
      });

      const boostedCount = planById.size;
      const topSpeed =
        boostedCount > 0
          ? Math.max(...Array.from(planById.values()).map((p) => p.speedFactor))
          : 1;
      const estUsd = estimatePaidQueueUsd(spentSoFar);
      const pctOfCap =
        PAID_WALLET_MAX_DAILY_TOKENS > 0
          ? Math.min(999, Math.round(((tokensUsedToday + spentSoFar) / PAID_WALLET_MAX_DAILY_TOKENS) * 100))
          : 0;

      setRefreshAllNotice(
        boostedCount > 0
          ? `Max Wallet active: unlocked Paid Credits ($${targetUsdCeiling}/mo ceiling · ${PAID_WALLET_MAX_DAILY_CALLS} calls / 5.0M tokens/day · primary Hydrogen + Flash routing) and maxed ${boostedCount} ${boostedCount === 1 ? 'task' : 'tasks'} up to ${topSpeed.toFixed(1)}× speed (~${formatCompactTokens(spentSoFar)} tokens · ~${callsSoFar} calls · ~$${estUsd.toFixed(2)} est. · ${pctOfCap}% of cap).`
          : `Max Wallet active: unlocked Paid Credits ($${targetUsdCeiling}/mo ceiling · 500 calls / 5.0M tokens/day).`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Max Wallet failed.';
      setRefreshAllError(msg);
    } finally {
      setSupercharging(false);
    }
  };

  const handleResetActiveBoosts = async (restoreFreeTier = false) => {
    if (supercharging) return;
    setSupercharging(true);
    try {
      const targetIds = new Set(superchargeTargets.map((t) => t.id));
      const nextItems = items.map((item, idx) =>
        targetIds.has(item.id)
          ? { ...item, sortOrder: idx, turnaroundMode: 'standard' as const, assignedAgents: [] }
          : { ...item, sortOrder: idx }
      );
      if (restoreFreeTier) {
        await onSaveConfig({
          aiBudget: {
            dailyCallLimit: FREE_TIER_MAX_DAILY_CALLS,
            dailyTokenLimit: FREE_TIER_MAX_DAILY_TOKENS,
            monthlyHardUsdCeiling: 0,
            paidFallbackOnFreeFail,
          },
          roadmapItems: nextItems,
        });
        setRefreshAllNotice(
          'Turned off Max Wallet: restored $0.00 Free Tier ceiling and reset active boosts to Standard speed (0 crew).'
        );
      } else {
        await onSaveConfig({ roadmapItems: nextItems });
        setRefreshAllNotice('Reset active roadmap boosts back to Standard speed (0 delegated crew).');
      }
    } finally {
      setSupercharging(false);
    }
  };

  const handleTogglePaidFallback = async () => {
    if (supercharging) return;
    setSupercharging(true);
    setRefreshAllError(null);
    try {
      const nextVal = !paidFallbackOnFreeFail;
      const current = config.aiBudget ?? {
        dailyCallLimit: FREE_TIER_MAX_DAILY_CALLS,
        dailyTokenLimit: FREE_TIER_MAX_DAILY_TOKENS,
        monthlyHardUsdCeiling: 0,
      };
      await onSaveConfig({
        aiBudget: {
          ...current,
          paidFallbackOnFreeFail: nextVal,
        },
      });
      setStatusErrors({});
      setRefreshAllNotice(
        nextVal
          ? 'Paid Fallback ON: every call still tries $0 Free Tier (Flash Lite) first, and automatically fails over to paid Hydrogen / Neon tokens only when Free Tier hits 503 busy or 429 daily quota.'
          : 'Paid Fallback OFF: strict $0.00 Free Tier only — requests will pause if Flash Lite is busy or daily free quota is maxed.'
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to toggle Paid Fallback.';
      setRefreshAllError(msg);
    } finally {
      setSupercharging(false);
    }
  };

  const handleRequestStatus = async (item: RoadmapItem) => {
    if (isWorkBlocked) return;
    setCheckingId(item.id);
    setStatusErrors((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    try {
      const res = await requestRoadmapItemStatusApi(item.id);
      if (onStateUpdate) {
        onStateUpdate(res.state);
      } else {
        await onSaveConfig({ roadmapItems: res.state.config.roadmapItems });
      }
      setExpandedReportIds((prev) => ({ ...prev, [item.id]: true }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Status check failed.';
      setStatusErrors((prev) => ({ ...prev, [item.id]: msg }));
      if (onStateUpdate) {
        void fetchStudioState().then(onStateUpdate).catch(() => {});
      }
    } finally {
      setCheckingId(null);
    }
  };

  const handleQuickRaiseBudgetCap = async () => {
    setRaisingCap(true);
    try {
      const current = config.aiBudget ?? {
        dailyCallLimit: 200,
        dailyTokenLimit: 500000,
        monthlyHardUsdCeiling: 0,
      };
      const nextCalls = Math.min(500, Math.max(200, current.dailyCallLimit + 100));
      const nextTokens = Math.min(5000000, Math.max(500000, current.dailyTokenLimit + 250000));
      await onSaveConfig({
        aiBudget: {
          ...current,
          dailyCallLimit: nextCalls,
          dailyTokenLimit: nextTokens,
        },
      });
      setRefreshAllError(null);
      setStatusErrors({});
      setRefreshAllNotice(
        `Daily AI budget cap raised to ${nextCalls} calls / ${formatCompactTokens(nextTokens)} tokens ($0.00 Free Tier).`
      );
    } finally {
      setRaisingCap(false);
    }
  };

  const handleRefreshAllActive = async (options?: { isAuto?: boolean; detectedFp?: string }) => {
    if (refreshingAll || activeStatusItems.length === 0 || isWorkBlocked) return;
    if (!options?.isAuto) {
      setRefreshAllNotice(null);
      setRefreshAllError(null);
      setStatusErrors({});
    }
    setRefreshingAll(true);
    try {
      const res = await refreshAllRoadmapStatusesApi();
      const syncedFp = res.workspaceFingerprint ?? options?.detectedFp ?? null;
      if (syncedFp) {
        lastSyncedFpRef.current = syncedFp;
        try {
          localStorage.setItem('zerorun_roadmap_last_synced_fp_v1', syncedFp);
        } catch {
          // Ignore storage errors
        }
      }
      if (onStateUpdate) {
        onStateUpdate(res.state);
      } else {
        await onSaveConfig({ roadmapItems: res.state.config.roadmapItems });
      }
      if (options?.isAuto) {
        setLastAutoSyncAt(new Date().toISOString());
        setRefreshAllError(null);
        setRefreshAllNotice(
          `Auto-synced ${res.updatedCount} active progress bar${res.updatedCount === 1 ? '' : 's'} after workspace changes (1 call · 0-token file watch).`
        );
      } else {
        setRefreshAllNotice(
          `Refreshed ${res.updatedCount} active progress statuses in 1 Gemini call.`
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Batch status refresh failed.';
      // Keep manual errors prominent; on background auto-sync, surface gently without losing baseline
      setRefreshAllError(options?.isAuto ? `Auto-Sync paused: ${msg}` : msg);
      if (onStateUpdate) {
        void fetchStudioState().then(onStateUpdate).catch(() => {});
      }
    } finally {
      setRefreshingAll(false);
    }
  };

  // Keep latest auto-sync handler & guards fresh without restarting the 25s interval
  const autoSyncStateRef = useRef({
    activeCount: 0,
    isBlocked: false,
    isBusy503: false,
    isRunning: false,
    triggerRefresh: (_fp: string) => {},
  });
  autoSyncStateRef.current = {
    activeCount: activeStatusItems.length,
    isBlocked: isWorkBlocked,
    isBusy503: isAutoSync503Paused,
    isRunning: refreshingAll || Boolean(checkingId),
    triggerRefresh: (fp: string) => {
      void handleRefreshAllActive({ isAuto: true, detectedFp: fp });
    },
  };

  // Zero-token local workspace file watcher (25s while tab visible + on tab refocus)
  useEffect(() => {
    if (!autoSyncOnChange) return;
    let cancelled = false;

    const checkForWorkspaceChanges = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const snap = autoSyncStateRef.current;
      if (snap.activeCount === 0 || snap.isBlocked || snap.isBusy503 || snap.isRunning) return;

      try {
        const res = await fetchWorkspaceFingerprintApi();
        if (cancelled || !res.fingerprint) return;

        // First observation establishes baseline without spending a Gemini call
        if (!lastSyncedFpRef.current) {
          lastSyncedFpRef.current = res.fingerprint;
          try {
            localStorage.setItem('zerorun_roadmap_last_synced_fp_v1', res.fingerprint);
          } catch {
            // Ignore storage errors
          }
          return;
        }

        if (res.fingerprint !== lastSyncedFpRef.current) {
          const now = Date.now();
          // 45s cooldown prevents repeated calls mid-edit
          if (now - lastAutoTriggerMsRef.current < 45_000) return;
          lastAutoTriggerMsRef.current = now;
          autoSyncStateRef.current.triggerRefresh(res.fingerprint);
        }
      } catch {
        // Silent ignore on transient local server reload
      }
    };

    void checkForWorkspaceChanges();
    const timer = window.setInterval(() => {
      void checkForWorkspaceChanges();
    }, 25_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForWorkspaceChanges();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [autoSyncOnChange]);

  /**
   * Moves an item up or down relative to its siblings inside the same phase (or inside Do Now queue).
   */
  const handleMoveItem = async (
    id: string,
    direction: 'up' | 'down',
    scope: 'phase' | 'do_now'
  ) => {
    const source = items.find((i) => i.id === id);
    if (!source) return;

    const siblingIndices: number[] = [];
    items.forEach((item, idx) => {
      if (scope === 'do_now') {
        if (item.status === 'do_now') siblingIndices.push(idx);
      } else if (
        item.phase === source.phase &&
        (filter === 'all' || item.status === filter)
      ) {
        siblingIndices.push(idx);
      }
    });

    const currentPos = siblingIndices.findIndex((idx) => items[idx].id === id);
    if (currentPos === -1) return;
    const swapPos = direction === 'up' ? currentPos - 1 : currentPos + 1;
    if (swapPos < 0 || swapPos >= siblingIndices.length) return;

    const fromIdx = siblingIndices[currentPos];
    const toIdx = siblingIndices[swapPos];
    const nextItems = [...items];
    const [moved] = nextItems.splice(fromIdx, 1);
    nextItems.splice(toIdx, 0, moved);
    await persistOrder(nextItems, id);
  };

  const handleChangeClient = async (id: string, nextClientId: string) => {
    const nextItems = items.map((item) =>
      item.id === id
        ? {
            ...item,
            clientId: nextClientId,
            ...(nextClientId === GLORIOSAS_AREPAS_CLIENT_ID ? { localOnly: true } : {}),
          }
        : item
    );
    await persistOrder(nextItems, id);
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      const parsedTokens = Number(newTokens.replace(/[^0-9]/g, ''));
      const effectiveClientId =
        newPhase === 'Personal' ? GLORIOSAS_AREPAS_CLIENT_ID : newClientId || ZERORUN_CORE_CLIENT_ID;
      const created: RoadmapItem = {
        id: `rm-custom-${Date.now()}`,
        phase: newPhase,
        clientId: effectiveClientId,
        title: newTitle.trim(),
        detail: newDetail.trim() || 'Custom development task or revenue milestone.',
        railOrStack: newRail.trim() || getRoadmapClientLabel(effectiveClientId, clientOptions),
        status: 'planned',
        isCustom: true,
        ...(newPhase === 'Personal' || effectiveClientId === GLORIOSAS_AREPAS_CLIENT_ID
          ? { localOnly: true }
          : {}),
        sortOrder: items.length,
        estimatedDuration: newDuration.trim() || '2–4 hrs',
        estimatedTokens:
          Number.isFinite(parsedTokens) && parsedTokens > 0
            ? Math.min(5_000_000, Math.round(parsedTokens))
            : 35000,
        turnaroundMode: 'standard',
        assignedAgents: [],
      };
      await persistOrder([...items, created]);
      setNewTitle('');
      setNewDetail('');
      setNewRail('');
      setNewDuration('');
      setNewTokens('');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    await persistOrder(
      items.filter((i) => i.id !== id),
      id
    );
  };

  const renderStatusIcon = (status: RoadmapItem['status']) => {
    if (status === 'do_now') return <Flame className="h-4 w-4 text-cyan-400" />;
    if (status === 'done') return <CheckCircle2 className="h-4 w-4 text-emerald-400" />;
    if (status === 'in_progress') return <Clock className="h-4 w-4 text-amber-400" />;
    if (status === 'paused') return <Pause className="h-4 w-4 text-indigo-400" />;
    if (status === 'parked') return <PauseCircle className="h-4 w-4 text-slate-500" />;
    return <Circle className="h-4 w-4 text-slate-500" />;
  };

  const sortedFlatEntries = useMemo(() => {
    const filtered = clientScopedItems.filter((i) => filter === 'all' || i.status === filter);
    const enriched = filtered.map((item) => {
      const isDone = item.status === 'done';
      const isActive = item.status === 'do_now' || item.status === 'in_progress';
      const baseDuration = item.estimatedDuration ?? (isDone ? 'Shipped' : '2–4 hrs');
      const baseTokens =
        typeof item.estimatedTokens === 'number' ? item.estimatedTokens : isDone ? 0 : 35000;
      const workload = studioWorkload.byId.get(item.id);
      const metrics =
        workload?.metrics ??
        computeBoostedMetrics(baseDuration, baseTokens, item.turnaroundMode ?? 'standard', 0, 1);
      const fitsBalance = isActive
        ? activeQueueFitsBalance
        : activeQueueTokens + metrics.effectiveTokens <= tokensRemainingToday &&
          activeQueueCalls + metrics.estimatedCalls <= callsRemainingToday;
      const best = computeBestNowScore(
        item,
        metrics.effectiveHours,
        metrics.effectiveTokens,
        fitsBalance
      );
      return { item, metrics, best };
    });

    if (sortMode === 'best_now') {
      enriched.sort((a, b) => b.best.score - a.best.score);
    } else if (sortMode === 'eta_asc') {
      enriched.sort((a, b) => {
        const aDone = a.item.status === 'done' ? 1 : 0;
        const bDone = b.item.status === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return a.metrics.effectiveHours - b.metrics.effectiveHours;
      });
    } else if (sortMode === 'tokens_asc') {
      enriched.sort((a, b) => {
        const aDone = a.item.status === 'done' ? 1 : 0;
        const bDone = b.item.status === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return a.metrics.effectiveTokens - b.metrics.effectiveTokens;
      });
    } else if (sortMode === 'tokens_desc') {
      enriched.sort((a, b) => {
        const aDone = a.item.status === 'done' ? 1 : 0;
        const bDone = b.item.status === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return b.metrics.effectiveTokens - a.metrics.effectiveTokens;
      });
    }

    return enriched;
  }, [
    clientScopedItems,
    filter,
    sortMode,
    studioWorkload,
    activeQueueFitsBalance,
    activeQueueTokens,
    activeQueueCalls,
    tokensRemainingToday,
    callsRemainingToday,
  ]);

  const renderRow = (
    item: RoadmapItem,
    indexInGroup: number,
    groupLength: number,
    scope: 'phase' | 'do_now' | 'sorted',
    rankMeta?: { rank: number; reason?: string }
  ) => {
    const isDoNow = item.status === 'do_now';
    const isInProgress = item.status === 'in_progress';
    const isActiveItem = isDoNow || isInProgress;
    const isPaused = item.status === 'paused';
    const isDone = item.status === 'done';
    const isParked = item.status === 'parked';
    const isBusy = mutatingId === item.id;
    const isChecking = checkingId === item.id;

    const baseDuration = item.estimatedDuration ?? (isDone ? 'Shipped' : '2–4 hrs');
    const baseTokens =
      typeof item.estimatedTokens === 'number' ? item.estimatedTokens : isDone ? 0 : 35000;
    const turnaroundMode: TurnaroundMode = item.turnaroundMode ?? 'standard';
    const assignedAgents = item.assignedAgents ?? [];

    const itemWorkload = studioWorkload.byId.get(item.id);
    const effectiveCrewUnits = itemWorkload?.effectiveCrewUnits ?? assignedAgents.length;
    const sharedCrewCount = itemWorkload?.sharedCrewCount ?? 0;
    const concurrentTasks = itemWorkload?.concurrentTasks ?? 1;
    const {
      effectiveDuration,
      effectiveHours,
      effectiveTokens,
      estimatedCalls,
      speedFactor,
      isAccelerated,
    } =
      itemWorkload?.metrics ??
      computeBoostedMetrics(
        baseDuration,
        baseTokens,
        turnaroundMode,
        effectiveCrewUnits,
        concurrentTasks
      );

    const projectedQueueTokens = isActiveItem
      ? activeQueueTokens
      : activeQueueTokens + effectiveTokens;
    const projectedQueueCalls = isActiveItem
      ? activeQueueCalls
      : activeQueueCalls + estimatedCalls;
    const fitsBalance =
      projectedQueueTokens <= tokensRemainingToday && projectedQueueCalls <= callsRemainingToday;
    const tokenOverflow = Math.max(0, projectedQueueTokens - tokensRemainingToday);
    const callOverflow = Math.max(0, projectedQueueCalls - callsRemainingToday);
    const pctOfDailyBalance =
      dailyTokenLimit > 0 && projectedQueueTokens > 0
        ? Math.min(
            999,
            Math.round(((tokensUsedToday + projectedQueueTokens) / dailyTokenLimit) * 100)
          )
        : 0;

    const showProgressBar =
      isInProgress || isPaused || (isDoNow && typeof item.progressPercent === 'number');
    const progressPct = Math.max(
      0,
      Math.min(100, item.progressPercent ?? (isDone ? 100 : isInProgress ? 35 : 0))
    );
    const hasReport = Boolean(
      item.statusSummary ||
        (item.statusCompleted && item.statusCompleted.length > 0) ||
        (item.statusRemaining && item.statusRemaining.length > 0)
    );
    const isReportExpanded = Boolean(expandedReportIds[item.id]);
    const isDelegateExpanded = Boolean(expandedDelegateIds[item.id]);
    const rowError = statusErrors[item.id];

    const resolvedAgentNames = assignedAgents.map((id) => {
      const found = agentLookup.get(id) ?? agentLookup.get(id.toLowerCase());
      return found ? found.name : id;
    });

    const hasDelegationOrBoost = assignedAgents.length > 0 || turnaroundMode !== 'standard';

    return (
      <div
        key={`${scope}-${item.id}`}
        className={`flex flex-col gap-3 p-4 transition-colors ${
          isDoNow
            ? 'bg-cyan-950/20 hover:bg-cyan-950/30'
            : isPaused
              ? 'bg-indigo-950/20 hover:bg-indigo-950/30'
              : isParked
                ? 'bg-[#0A0E17]/40 opacity-70 hover:opacity-95'
                : 'hover:bg-slate-800/20'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {/* Up / Down Reorder Arrows (or Rank Badge in Sorted View) */}
            {scope === 'sorted' && rankMeta ? (
              <div
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-800 bg-[#0A0E17] font-mono text-[11px] font-semibold text-cyan-300 tabular-nums"
                title="Switch sort to Phase Order to manually reorder with arrows"
              >
                #{rankMeta.rank}
              </div>
            ) : (
              <div className="mt-0.5 flex flex-col gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={isBusy || indexInGroup === 0}
                  onClick={() =>
                    void handleMoveItem(item.id, 'up', scope === 'do_now' ? 'do_now' : 'phase')
                  }
                  title="Move up"
                  aria-label={`Move ${item.title} up`}
                  className="rounded border border-slate-800 bg-[#0A0E17] p-0.5 text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-100 disabled:opacity-25 disabled:cursor-not-allowed"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={isBusy || indexInGroup === groupLength - 1}
                  onClick={() =>
                    void handleMoveItem(item.id, 'down', scope === 'do_now' ? 'do_now' : 'phase')
                  }
                  title="Move down"
                  aria-label={`Move ${item.title} down`}
                  className="rounded border border-slate-800 bg-[#0A0E17] p-0.5 text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-100 disabled:opacity-25 disabled:cursor-not-allowed"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleCycleStatus(item.id)}
              className="mt-1 shrink-0 transition-transform hover:scale-110"
              aria-label={`Toggle status for ${item.title}`}
            >
              {renderStatusIcon(item.status)}
            </button>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className={`text-sm font-medium ${
                    isParked
                      ? 'text-slate-400 line-through decoration-slate-600'
                      : isDone
                        ? 'text-slate-200'
                        : 'text-slate-100'
                  }`}
                >
                  {item.title}
                </p>
                {(scope === 'do_now' || scope === 'sorted') && (
                  <span className="font-mono text-[10px] text-slate-500">{item.phase}</span>
                )}
                {(() => {
                  const rowClientId = resolveRoadmapClientId(item);
                  const rowClientOpt = clientOptions.find((c) => c.id === rowClientId);
                  return (
                    <select
                      value={rowClientId}
                      disabled={isBusy}
                      onChange={(e) => void handleChangeClient(item.id, e.target.value)}
                      aria-label={`Assign client for ${item.title}`}
                      title="Assign or move this milestone to a specific client"
                      className="rounded border border-slate-800 bg-[#0A0E17] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 focus:border-emerald-500 focus:outline-none"
                      style={
                        rowClientId !== ZERORUN_CORE_CLIENT_ID && rowClientOpt?.accentColor
                          ? { color: rowClientOpt.accentColor }
                          : undefined
                      }
                    >
                      {clientOptions.map((opt) => (
                        <option key={opt.id} value={opt.id} className="text-slate-100">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  );
                })()}
                {(item.localOnly || item.phase === 'Personal') && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                    <Lock className="h-2.5 w-2.5" />
                    <span>Local Only</span>
                  </span>
                )}
                {scope === 'sorted' && sortMode === 'best_now' && rankMeta?.reason && (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                    <Sparkles className="h-2.5 w-2.5" />
                    <span>{rankMeta.reason}</span>
                  </span>
                )}
              </div>

              <p className="text-xs leading-relaxed text-slate-400">{item.detail}</p>

              {/* Stack + Estimated Duration + Token Cost/Balance + Delegated Crew Strip */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[11px] text-slate-500">
                <span>{item.railOrStack}</span>
                <span className="text-slate-700">·</span>
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <Timer className="h-3 w-3 text-slate-400" />
                  <span>
                    Est.{' '}
                    <strong className={isAccelerated ? 'text-cyan-300 font-semibold' : 'font-normal'}>
                      {effectiveDuration}
                    </strong>
                    {isAccelerated && (
                      <span className="ml-1.5 text-slate-500 line-through">{baseDuration}</span>
                    )}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-slate-300 tabular-nums">
                  <Coins className="h-3 w-3 text-amber-400/80" />
                  <span>
                    {isDone && effectiveTokens === 0
                      ? '0 tokens (done)'
                      : `~${formatCompactTokens(effectiveTokens)} tokens`}
                  </span>
                </span>
                {!isDone && effectiveTokens > 0 && (
                  <span
                    className={`tabular-nums ${
                      fitsBalance ? 'text-emerald-400/90' : 'text-amber-400'
                    }`}
                  >
                    {fitsBalance
                      ? isActiveItem && studioWorkload.activeCount > 1
                        ? `Fits shared balance (${studioWorkload.activeCount} active: ${pctOfDailyBalance}% cap · ~${estimatedCalls} calls · ${isPaidWalletMode ? `~$${estimatePaidQueueUsd(effectiveTokens).toFixed(2)}` : '$0.00'})`
                        : `Fits balance (${pctOfDailyBalance}% cap · ~${estimatedCalls} calls · ${isPaidWalletMode ? `~$${estimatePaidQueueUsd(effectiveTokens).toFixed(2)} Paid` : '$0.00 Free Tier'})`
                      : tokenOverflow > 0
                        ? `${isActiveItem && studioWorkload.activeCount > 1 ? `Shared queue (${studioWorkload.activeCount} active)` : 'Exceeds'} cap by +${formatCompactTokens(tokenOverflow)} tokens`
                        : `Exceeds daily call cap by +${callOverflow} calls`}
                  </span>
                )}
                {resolvedAgentNames.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-violet-300">
                    <Users className="h-3 w-3" />
                    <span>
                      {delegatableAgents.length > 0 &&
                      assignedAgents.length >= delegatableAgents.length
                        ? `Delegated: Full Studio Team (${assignedAgents.length} agents)`
                        : resolvedAgentNames.length > 5
                          ? `Delegated: ${resolvedAgentNames.slice(0, 4).join(', ')} +${resolvedAgentNames.length - 4} more`
                          : `Delegated: ${resolvedAgentNames.join(', ')}`}
                      {sharedCrewCount > 0 && (
                        <span className="ml-1 text-amber-300/90">
                          · {effectiveCrewUnits.toFixed(1)} eff. (split across {studioWorkload.activeCount} active)
                        </span>
                      )}
                    </span>
                  </span>
                )}
                {(turnaroundMode !== 'standard' || assignedAgents.length > 0) && (
                  <span className="inline-flex items-center gap-1 text-cyan-300">
                    <Zap className="h-3 w-3" />
                    <span>
                      {turnaroundMode === 'blitz'
                        ? 'Blitz'
                        : turnaroundMode === 'turbo'
                          ? 'Turbo'
                          : 'Crew Boost'}{' '}
                      ({speedFactor.toFixed(1)}× speed)
                    </span>
                  </span>
                )}
              </div>

              {/* Delegation & Token Boost Control Drawer */}
              {isDelegateExpanded && !isDone && (
                <div className="mt-2 rounded-md border border-violet-500/35 bg-[#0A0E17] p-3.5 text-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Zap className="h-3.5 w-3.5 text-cyan-400" />
                      <span className="font-semibold text-slate-100">
                        Delegate &amp; Token Boost Turnaround
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-slate-400">
                        Result:{' '}
                        <span className="text-cyan-300 font-semibold">{effectiveDuration}</span> ·{' '}
                        <span className="text-amber-300">
                          ~{formatCompactTokens(effectiveTokens)} tokens
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDelegateIds((prev) => ({ ...prev, [item.id]: false }))
                        }
                        className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white"
                      >
                        Done
                      </button>
                    </div>
                  </div>

                  {/* Speed / Token Spend Multiplier */}
                  <div className="space-y-1.5">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      Spend More Tokens for Faster Turnaround
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {TURNAROUND_PRESETS.map((preset) => {
                        const active = turnaroundMode === preset.id;
                        const preview = computeBoostedMetrics(
                          baseDuration,
                          baseTokens,
                          preset.id,
                          effectiveCrewUnits,
                          concurrentTasks
                        );
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetTurnaroundMode(item.id, preset.id)}
                            className={`rounded-md border p-2.5 text-left transition-colors ${
                              active
                                ? preset.id === 'blitz'
                                  ? 'border-cyan-400/80 bg-cyan-500/15'
                                  : preset.id === 'turbo'
                                    ? 'border-amber-400/80 bg-amber-500/15'
                                    : 'border-emerald-500/60 bg-emerald-500/10'
                                : 'border-slate-800 bg-[#111827] hover:border-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-semibold text-slate-100">{preset.label}</span>
                              <span className="font-mono text-[10px] text-cyan-300">
                                {preview.effectiveDuration}
                              </span>
                            </div>
                            <p className="mt-0.5 font-mono text-[10px] text-amber-300/90">
                              {preset.badge} · ~{formatCompactTokens(preview.effectiveTokens)}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-400">{preset.tagline}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Delegate to Studio Agents */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        Delegate to Studio Crew ({assignedAgents.length}/{delegatableAgents.length} · up to full team parallel boost)
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {(() => {
                          const { isMaxedActive } = computeItemMaxFreePlan(item);
                          return (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSuperchargeItem(item)}
                              title={
                                isMaxedActive
                                  ? `Click to turn off ${isPaidWalletMode ? 'Max in wallet cap' : 'Max in $0 cap'} and reset this task to Standard speed with 0 crew`
                                  : `Auto-pick the highest speed boost & crew size that fits inside today's ${isPaidWalletMode ? 'paid wallet' : '$0.00 free'} token balance`
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                                isMaxedActive
                                  ? isPaidWalletMode
                                    ? 'border-amber-400/80 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                                    : 'border-cyan-400/80 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                                  : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200'
                              }`}
                            >
                              <Rocket
                                className={`h-3 w-3 ${isMaxedActive ? (isPaidWalletMode ? 'text-amber-300' : 'text-cyan-300') : 'text-slate-400'}`}
                              />
                              <span>
                                {isPaidWalletMode
                                  ? isMaxedActive
                                    ? 'Max in wallet cap · ON'
                                    : 'Max in wallet cap'
                                  : isMaxedActive
                                    ? 'Max in $0 cap · ON'
                                    : 'Max in $0 cap'}
                              </span>
                            </button>
                          );
                        })()}
                        {assignedAgents.length < delegatableAgents.length && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAssignWholeTeam(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-violet-500/50 bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Users className="h-3 w-3" />
                            <span>Assign whole team ({delegatableAgents.length})</span>
                          </button>
                        )}
                        {assignedAgents.length > 0 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              const nextItems = items.map((i) =>
                                i.id === item.id ? { ...i, assignedAgents: [] } : i
                              );
                              await persistOrder(nextItems, item.id);
                            }}
                            className="text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
                          >
                            Clear crew
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {delegatableAgents.map((agent) => {
                        const selected = assignedAgents.includes(agent.id);
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleAssignedAgent(item.id, agent.id)}
                            title={`${agent.name} — ${agent.role}`}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors disabled:opacity-40 ${
                              selected
                                ? 'border-violet-400/80 bg-violet-500/20 text-violet-100 font-medium'
                                : 'border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: agent.accentHex }}
                            />
                            <span>{agent.name}</span>
                            <span className="text-[10px] text-slate-400">
                              · {agent.role.split('&')[0].trim().slice(0, 18)}
                            </span>
                            {agent.isHired && (
                              <span className="font-mono text-[9px] text-emerald-400">HIRED</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Progress Bar for In-Progress, Paused (progress saved), and checked Do Now items */}
              {showProgressBar && (() => {
                const workEta = computeRemainingWorkEta(effectiveHours, progressPct);
                return (
                  <div
                    className={`mt-2 max-w-xl rounded-md border px-3 py-2 ${
                      isPaused
                        ? 'border-indigo-500/35 bg-indigo-950/30'
                        : 'border-slate-800/90 bg-[#0A0E17]/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-medium ${
                            isPaused ? 'text-indigo-200' : 'text-slate-300'
                          }`}
                        >
                          {isPaused
                            ? 'Paused · progress saved'
                            : isDoNow
                              ? 'Active Progress'
                              : 'Build Progress'}
                        </span>
                        {progressPct < 100 && workEta.remainingHours > 0 && (
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${
                              isPaused ? 'text-indigo-300/90' : 'text-cyan-300'
                            }`}
                            title={
                              isPaused
                                ? `Estimated work remaining once resumed: ${workEta.remainingLabel}`
                                : `Projected completion at current crew & speed boost: ${workEta.finishClockLabel}`
                            }
                          >
                            <Timer className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              {isPaused
                                ? `${workEta.remainingLabel} (paused)`
                                : workEta.combinedLabel}
                            </span>
                          </span>
                        )}
                        {isPaused && item.pausedAt ? (
                          <span className="font-mono text-[10px] text-indigo-300/75">
                            Paused {formatRelativeChecked(item.pausedAt)}
                          </span>
                        ) : item.statusCheckedAt ? (
                          <span className="font-mono text-[10px] text-slate-500">
                            Checked {formatRelativeChecked(item.statusCheckedAt)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            isPaused
                              ? 'text-indigo-300'
                              : isDoNow
                                ? 'text-cyan-300'
                                : 'text-amber-300'
                          }`}
                        >
                          {progressPct}%
                        </span>
                        {hasReport && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReportIds((prev) => ({
                                ...prev,
                                [item.id]: !prev[item.id],
                              }))
                            }
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-slate-100 whitespace-nowrap"
                          >
                            <span>{isReportExpanded ? 'Hide report' : 'View report'}</span>
                            {isReportExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isPaused
                            ? 'bg-indigo-400/80'
                            : isDoNow
                              ? 'bg-gradient-to-r from-cyan-500 to-emerald-400'
                              : 'bg-gradient-to-r from-amber-500 to-emerald-400'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Inline Error Notice for Status Request */}
              {rowError && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-red-400">
                  <span>Status check error: {rowError}</span>
                  {(rowError.includes('Budget Ceiling') || rowError.includes('Token Ceiling')) && (
                    <button
                      type="button"
                      disabled={raisingCap}
                      onClick={() => void handleQuickRaiseBudgetCap()}
                      className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      {raisingCap ? 'Raising...' : 'Raise Daily Cap (+100 calls)'}
                    </button>
                  )}
                </div>
              )}

              {/* Live Status Report Drawer */}
              {hasReport && isReportExpanded && (
                <div className="mt-2 rounded-md border border-amber-500/25 bg-[#0A0E17] p-3 text-xs space-y-2.5">
                  {item.statusSummary && (
                    <p className="leading-relaxed text-slate-200">{item.statusSummary}</p>
                  )}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {item.statusCompleted && item.statusCompleted.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
                          Already Live
                        </p>
                        <ul className="space-y-1 text-slate-300">
                          {item.statusCompleted.map((line, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {item.statusRemaining && item.statusRemaining.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-amber-400">
                          Remaining to 100%
                        </p>
                        <ul className="space-y-1 text-slate-300">
                          {item.statusRemaining.map((line, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <Clock className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  {item.statusNextAction && (
                    <div className="rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[11px] text-slate-300">
                      <span className="font-semibold text-cyan-300">Next Step: </span>
                      {item.statusNextAction}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-9 sm:pl-0">
            {item.id === 'rm-20' && onOpenCastingRoom && (
              <button
                type="button"
                onClick={onOpenCastingRoom}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
              >
                <Users className="h-3.5 w-3.5" />
                <span>Interview Room</span>
              </button>
            )}

            {/* Delegate & Token Boost Button */}
            {!isDone && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  setExpandedDelegateIds((prev) => ({
                    ...prev,
                    [item.id]: !prev[item.id],
                  }))
                }
                title="Delegate to studio agents or spend more tokens for faster turnaround"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  hasDelegationOrBoost || isDelegateExpanded
                    ? 'border-violet-400/70 bg-violet-500/20 text-violet-200'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-violet-500/60 hover:text-violet-200'
                }`}
              >
                {turnaroundMode !== 'standard' ? (
                  <Zap className="h-3 w-3 text-cyan-300" />
                ) : (
                  <UserPlus className="h-3 w-3" />
                )}
                <span>
                  {(() => {
                    const isAllHands =
                      delegatableAgents.length > 0 &&
                      assignedAgents.length >= delegatableAgents.length;
                    if (isAllHands && turnaroundMode !== 'standard') {
                      return `All Hands · ${turnaroundMode === 'blitz' ? 'Blitz' : 'Turbo'}`;
                    }
                    if (isAllHands) {
                      return `All Hands (${assignedAgents.length})`;
                    }
                    if (assignedAgents.length > 0 && turnaroundMode !== 'standard') {
                      return `${assignedAgents.length} Crew · ${turnaroundMode === 'blitz' ? 'Blitz' : 'Turbo'}`;
                    }
                    if (assignedAgents.length > 0) {
                      return `${assignedAgents.length} Delegated`;
                    }
                    if (turnaroundMode !== 'standard') {
                      return turnaroundMode === 'blitz' ? 'Blitz 2.8×' : 'Turbo 1.8×';
                    }
                    return 'Delegate / Boost';
                  })()}
                </span>
              </button>
            )}

            {/* Request Live Status Button for In-Progress (and Do Now) items */}
            {(isInProgress || isDoNow) && (
              <button
                type="button"
                disabled={isChecking || isBusy || isWorkBlocked}
                onClick={() => void handleRequestStatus(item)}
                title={
                  isWorkBlocked
                    ? 'Daily quota maxed out — cannot run AI status checks until midnight PT reset or Max Wallet (Paid)'
                    : 'Audit live workspace & update progress report'
                }
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 ${
                  isWorkBlocked
                    ? 'border-red-500/40 bg-red-950/30 text-red-300 cursor-not-allowed'
                    : 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                {isChecking ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Activity className="h-3 w-3" />
                )}
                <span className="tabular-nums">
                  {isChecking
                    ? `Checking · ${singleCheckEta.compactEta}`
                    : isWorkBlocked
                      ? 'Maxed Out'
                      : 'Request Status'}
                </span>
              </button>
            )}

            {/* Pause / Resume Without Losing Progress */}
            {(isInProgress || isDoNow) && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handlePauseItem(item)}
                title="Pause task without losing progress, status report, or delegated crew"
                className="inline-flex items-center gap-1 rounded-md border border-indigo-500/45 bg-indigo-500/15 px-2 py-1 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Pause className="h-3 w-3" />
                <span>Pause</span>
              </button>
            )}

            {isPaused && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleResumeItem(item)}
                title={`Resume back to ${item.pausedFromStatus === 'do_now' ? 'Do Now' : 'In Progress'} at ${progressPct}%`}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/50 bg-emerald-600/25 px-2.5 py-1 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-600/35 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3 w-3" />
                <span>Resume</span>
              </button>
            )}

            {/* Solo Focus: Pause all other active tasks & route 100% power to this task */}
            {!isDone && (
              <button
                type="button"
                disabled={isBusy || supercharging}
                onClick={() => void handleSoloFocusItem(item)}
                title="Pause all other active tasks (saving progress) and route full studio crew & max speed inside your cap to this task"
                className="inline-flex items-center gap-1 rounded-md border border-cyan-500/45 bg-cyan-500/10 px-2 py-1 text-xs font-semibold text-cyan-200 transition-colors hover:border-cyan-400 hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Crosshair className="h-3 w-3 text-cyan-300" />
                <span>Solo Focus</span>
              </button>
            )}

            {/* Do Now Quick Action (hidden for Live / Done items) */}
            {!isDone && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleToggleDoNow(item)}
                title={isDoNow ? 'Remove from Do Now queue' : 'Prioritize to Do Now queue'}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isDoNow
                    ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-cyan-500/60 hover:text-cyan-300'
                }`}
              >
                <Flame className="h-3 w-3" />
                <span>Do Now</span>
              </button>
            )}

            {/* Park Quick Action */}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleTogglePark(item)}
              title={isParked ? 'Unpark back to Planned' : 'Park for later'}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isParked
                  ? 'border-slate-500 bg-slate-800 text-slate-200'
                  : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
              }`}
            >
              <PauseCircle className="h-3 w-3" />
              <span>{isParked ? 'Unpark' : 'Park'}</span>
            </button>

            {/* Status Cycle Button */}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleCycleStatus(item.id)}
              className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                item.status === 'do_now'
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                  : item.status === 'done'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : item.status === 'in_progress'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      : item.status === 'paused'
                        ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300'
                        : item.status === 'parked'
                          ? 'border-slate-700 bg-slate-900 text-slate-400'
                          : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-slate-500'
              }`}
            >
              {STATUS_LABEL[item.status]}
            </button>

            {item.isCustom && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleDeleteCustom(item.id)}
                className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                aria-label={`Delete ${item.title}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Top Priority: Real Video Render Chain · Studio-in-a-Box &amp; Revenue Milestones
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Product Roadmap &amp; To-Do Tracker
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={supercharging || Boolean(mutatingId)}
            onClick={() => void (isSupercharged ? handleResetActiveBoosts(false) : handleSuperchargeDev())}
            title={
              isSupercharged
                ? 'Click to turn off Supercharge Dev ($0 Max) and reset active tasks to Standard speed with 0 crew'
                : "Lock $0.00 Free Tier (250 calls / 1.0M tokens/day), split crew cleanly across concurrent active tasks, and auto-boost each task to the fastest speed that fits within today's shared free balance"
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isSupercharged
                ? 'border-emerald-400/80 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                : 'border-slate-700 bg-[#111827] text-slate-200 hover:border-cyan-400/70 hover:text-cyan-100'
            }`}
          >
            {supercharging ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className={`h-3.5 w-3.5 ${isSupercharged ? 'text-emerald-300' : 'text-cyan-400'}`} />
            )}
            <span>
              {supercharging
                ? 'Updating...'
                : isSupercharged
                  ? 'Supercharged · $0 Max (ON)'
                  : 'Supercharge Dev ($0 Max)'}
            </span>
          </button>
          <button
            type="button"
            disabled={supercharging || Boolean(mutatingId)}
            onClick={() =>
              void (isWalletSupercharged
                ? handleResetActiveBoosts(true)
                : handleSuperchargeWallet())
            }
            title={
              isWalletSupercharged
                ? 'Click to turn off Max Wallet, restore $0.00 Free Tier ceiling, and reset active boosts'
                : 'Max out API credits (500 calls / 5.0M tokens/day, $25+/mo ceiling, full Hydrogen + Flash routing) and Blitz-boost every active task'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isWalletSupercharged
                ? 'border-amber-400/80 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                : 'border-slate-700 bg-[#111827] text-slate-200 hover:border-amber-400/70 hover:text-amber-200'
            }`}
          >
            {supercharging ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wallet className={`h-3.5 w-3.5 ${isWalletSupercharged ? 'text-amber-300' : 'text-amber-400'}`} />
            )}
            <span>
              {supercharging
                ? 'Updating...'
                : isWalletSupercharged
                  ? 'Max Wallet · Paid (ON)'
                  : 'Max Wallet (Paid)'}
            </span>
          </button>
          <button
            type="button"
            disabled={supercharging || Boolean(mutatingId)}
            onClick={() => void handleTogglePaidFallback()}
            title={
              paidFallbackOnFreeFail
                ? 'Paid Fallback is ON: always tries $0 Free Tier (Flash Lite) first, then automatically fails over to paid Hydrogen / Neon tokens only when Free Tier fails (503 busy or 429 quota)'
                : 'Paid Fallback is OFF: strict $0.00 Free Tier only — click to enable automatic failover to paid tokens when Free Tier fails'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              paidFallbackOnFreeFail
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500 hover:text-white'
            }`}
          >
            <Zap
              className={`h-3.5 w-3.5 ${paidFallbackOnFreeFail ? 'text-emerald-300' : 'text-slate-500'}`}
            />
            <span>{paidFallbackOnFreeFail ? 'Paid Fallback: ON' : 'Paid Fallback: OFF'}</span>
          </button>
          {activeStatusItems.length > 0 ? (
            <button
              type="button"
              disabled={supercharging || Boolean(mutatingId)}
              onClick={() => void handlePauseAllActive()}
              title="Pause every active task (saving progress) so you can reroute full crew & token budget to a single task"
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/50 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition-colors hover:border-indigo-400 hover:bg-indigo-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Pause className="h-3.5 w-3.5 text-indigo-300" />
              <span>Pause All ({activeStatusItems.length})</span>
            </button>
          ) : pausedCount > 0 ? (
            <button
              type="button"
              disabled={supercharging || Boolean(mutatingId)}
              onClick={() => void handleResumeAllPaused()}
              title="Resume all paused tasks back to their saved Do Now / In Progress statuses"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors hover:border-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5 text-emerald-300" />
              <span>Resume Paused ({pausedCount})</span>
            </button>
          ) : null}
          {hasAnyActiveBoost && (
            <button
              type="button"
              disabled={supercharging || Boolean(mutatingId)}
              onClick={() => void handleResetActiveBoosts(isWalletSupercharged)}
              title="Reset active roadmap items back to Standard speed and 0 delegated crew"
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <span>Reset Boosts</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleAutoSyncOnChange}
            title={
              autoSyncOnChange
                ? `Smart Auto-Sync is ON: watches local code changes every 25s (0 tokens) and refreshes active progress bars only when files change.${paidFallbackOnFreeFail ? ' Paid Fallback is armed for uninterrupted sync.' : ' Automatically pauses during quota caps or 503 busy spikes.'}${lastAutoSyncAt ? ` Last auto-sync: ${formatRelativeChecked(lastAutoSyncAt)}.` : ''}`
                : 'Auto-Sync is OFF (recommended): no background AI checks will run on Roadmap tasks unless you activate Auto-Sync or click Refresh manually.'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              !autoSyncOnChange
                ? 'border-slate-700 bg-[#0A0E17] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                : isWorkBlocked || isAutoSync503Paused
                  ? 'border-amber-500/45 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                  : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            <Radio
              className={`h-3.5 w-3.5 ${
                !autoSyncOnChange
                  ? 'text-slate-500'
                  : isWorkBlocked || isAutoSync503Paused
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            />
            <span>
              {!autoSyncOnChange
                ? 'Auto-Sync: OFF'
                : isWorkBlocked
                  ? 'Auto-Sync: Paused (Cap)'
                  : isAutoSync503Paused
                    ? 'Auto-Sync: Paused (503)'
                    : 'Auto-Sync: On Change'}
            </span>
          </button>
          <button
            type="button"
            disabled={
              Boolean(refreshingAll) ||
              Boolean(checkingId) ||
              activeStatusItems.length === 0 ||
              isWorkBlocked
            }
            onClick={() => void handleRefreshAllActive()}
            title={
              isWorkBlocked
                ? 'Daily quota maxed out — cannot run AI checks until midnight PT reset or Max Wallet (Paid)'
                : 'Audit live workspace and refresh progress for every Do Now and In Progress item'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isWorkBlocked
                ? 'border-red-500/45 bg-red-950/35 text-red-200 cursor-not-allowed'
                : 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
            <span className="tabular-nums">
              {refreshingAll
                ? `Refreshing ${activeStatusItems.length} · ${batchRefreshEta.compactEta}`
                : isWorkBlocked
                  ? 'Maxed Out · Paused'
                  : `Refresh All Active (${activeStatusItems.length})`}
            </span>
          </button>
          <span className="font-mono text-xs text-emerald-400 tabular-nums">
            Monthly Target: ${config.revenueGoals.monthlyGoalUsd.toLocaleString()}/mo
          </span>
        </div>
      </div>

      {refreshAllError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/40 bg-red-950/30 px-3.5 py-2 text-xs text-red-200">
          <span>{refreshAllError}</span>
          <div className="flex items-center gap-2">
            {(refreshAllError.includes('Budget Ceiling') ||
              refreshAllError.includes('Token Ceiling')) && (
              <button
                type="button"
                disabled={raisingCap}
                onClick={() => void handleQuickRaiseBudgetCap()}
                className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                {raisingCap ? 'Raising...' : 'Raise Daily Cap (+100 calls)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setRefreshAllError(null)}
              className="text-[11px] text-red-300/80 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {refreshAllNotice && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-950/25 px-3.5 py-2 text-xs text-emerald-200">
          <span>{refreshAllNotice}</span>
          <button
            type="button"
            onClick={() => setRefreshAllNotice(null)}
            className="text-[11px] text-emerald-300/80 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4-Column Progress & Token Balance Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Overall Completion</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {completionPct}%
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>

        <div className="rounded-lg border border-cyan-500/30 bg-[#111827] p-4">
          <p className="text-xs text-cyan-300">Do Now / In Progress</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-cyan-400 tabular-nums">
            {doNowItems.length}{' '}
            <span className="text-sm text-amber-400">/ {inProgressCount} active</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {doneCount} live · {pausedCount} paused · {parkedCount} parked
          </p>
        </div>

        <div
          className={`rounded-lg border p-4 ${
            isWorkBlocked
              ? 'border-red-500/60 bg-red-950/20'
              : liteHighDemandLock || hydroQuotaLock
                ? 'border-amber-500/45 bg-[#111827]'
                : 'border-slate-800 bg-[#111827]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className={`text-xs ${isWorkBlocked ? 'text-red-300 font-semibold' : 'text-slate-400'}`}>
              {isPaidWalletMode
                ? `Daily Credit Cap ($${monthlyHardUsdCeiling}/mo)`
                : 'Daily Free Balance ($0.00)'}
            </p>
            {isWorkBlocked && (
              <span className="font-mono text-[10px] font-bold uppercase text-red-400">
                MAXED OUT
              </span>
            )}
          </div>
          <p
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              isWorkBlocked
                ? 'text-red-400'
                : isPaidWalletMode
                  ? 'text-amber-300'
                  : 'text-emerald-400'
            }`}
          >
            {isWorkBlocked ? '0' : formatCompactTokens(tokensRemainingToday)}{' '}
            <span className="text-xs font-normal text-slate-500">
              / {formatCompactTokens(dailyTokenLimit)}
            </span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                isWorkBlocked
                  ? 'bg-red-500'
                  : isPaidWalletMode
                    ? 'bg-amber-400'
                    : tokenBalancePct > 30
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
              }`}
              style={{ width: `${tokenBalancePct}%` }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[10px] text-slate-400 tabular-nums">
            {callsRemainingToday}/{dailyCallLimit} calls left
            {isPaidWalletMode ? (
              ' · Paid tier unlocked · resets 12am PT'
            ) : (
              <>
                {' · Lite '}
                <span className={flashLiteRemainingToday <= 0 ? 'text-red-400 font-semibold' : 'text-slate-300'}>
                  {flashLiteRemainingToday}/500{liteQuotaLock ? ' MAXED' : ''}
                </span>
                {' · Hydro '}
                <span
                  className={
                    hydrogenRemainingToday <= 0
                      ? 'text-red-400 font-semibold'
                      : hydrogenRemainingToday <= 4
                        ? 'text-amber-400'
                        : 'text-slate-300'
                  }
                >
                  {hydrogenRemainingToday}/20{hydroQuotaLock ? ' MAXED' : ''}
                </span>
              </>
            )}
          </p>
          {isWorkBlocked ? (
            <p className="mt-1.5 text-[11px] font-medium leading-snug text-red-300">
              Maxed out — AI tasks paused until reset (
              {formatResetRemaining(liteQuotaLock?.resetsAt ?? hydroQuotaLock?.resetsAt)} · 12am PT).
              {!isPaidWalletMode ? ' Enable Paid Fallback or Max Wallet to resume.' : ''}
            </p>
          ) : liteQuotaLock && paidFallbackOnFreeFail && !isPaidWalletMode ? (
            <p className="mt-1.5 text-[11px] leading-snug text-emerald-300">
              Free Flash Lite maxed ({formatResetRemaining(liteQuotaLock.resetsAt)}) · Paid failover
              active (Hydrogen / Neon).
            </p>
          ) : liteHighDemandLock ? (
            <p
              className={`mt-1.5 text-[11px] leading-snug ${
                paidFallbackOnFreeFail || isPaidWalletMode ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {paidFallbackOnFreeFail || isPaidWalletMode
                ? 'Flash Lite busy (503) · Auto-failing over to Paid (Hydrogen / Neon).'
                : `Flash Lite busy (Google 503 high demand) · Quota intact — retry in a moment.${
                    hydroQuotaLock ? ` Hydro maxed (${formatResetRemaining(hydroQuotaLock.resetsAt)}).` : ''
                  }`}
            </p>
          ) : hydroQuotaLock && !isPaidWalletMode ? (
            <p className="mt-1.5 text-[11px] leading-snug text-amber-300/90">
              Hydrogen maxed ({formatResetRemaining(hydroQuotaLock.resetsAt)} · 12am PT) ·{' '}
              {paidFallbackOnFreeFail
                ? 'Running Flash Lite ($0) + Paid failover armed.'
                : 'Running on Flash Lite ($0).'}
            </p>
          ) : !isPaidWalletMode && paidFallbackOnFreeFail ? (
            <p className="mt-1.5 text-[11px] leading-snug text-emerald-400/90">
              Paid failover armed (Hydrogen / Neon) if $0 Free Tier fails.
            </p>
          ) : null}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">
            Active Queue Load {studioWorkload.activeCount > 1 ? `(${studioWorkload.activeCount} parallel)` : ''}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
            ~{formatCompactTokens(activeQueueTokens)}{' '}
            {studioWorkload.activeMaxWallHours > 0 && (
              <span className="text-xs font-normal text-cyan-300">
                ·{' '}
                {studioWorkload.activeMaxRemainingHours > 0
                  ? `${formatRemainingHours(studioWorkload.activeMaxRemainingHours)} left`
                  : formatHoursDuration(studioWorkload.activeMaxWallHours)}
              </span>
            )}
          </p>
          {studioWorkload.activeMaxRemainingHours > 0 && (
            <p className="mt-0.5 font-mono text-[10px] text-cyan-300/90 tabular-nums">
              ETA {formatProjectedClockEta(studioWorkload.activeMaxRemainingHours)}
            </p>
          )}
          <p
            className={`mt-1 text-xs ${
              activeQueueFitsBalance ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {activeQueueTokens === 0
              ? 'No active queue load'
              : activeQueueFitsBalance
                ? isPaidWalletMode
                  ? `Fits paid cap (~${activeQueueCalls} calls · ~$${estimatePaidQueueUsd(activeQueueTokens).toFixed(2)} est.)`
                  : `Fits shared $0 cap (~${activeQueueCalls} calls${studioWorkload.hasCrewContention ? ' · crew split' : ''})`
                : activeQueueTokens > tokensRemainingToday
                  ? `Exceeds daily cap by +${formatCompactTokens(activeQueueTokens - tokensRemainingToday)}`
                  : `Exceeds daily calls by +${activeQueueCalls - callsRemainingToday}`}
          </p>
        </div>
      </div>

      {/* Client Filter Bar (View All Clients or Isolate a Specific Client) */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#111827] p-1.5">
        <span className="px-2 text-[11px] font-medium text-slate-400">Client View:</span>
        <button
          type="button"
          onClick={() => setClientFilter('all')}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            clientFilter === 'all'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          All Clients ({items.length})
        </button>
        {clientOptions.map((opt) => {
          const count = items.filter((i) => resolveRoadmapClientId(i) === opt.id).length;
          const active = clientFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setClientFilter(opt.id);
                setNewClientId(opt.id);
              }}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-700 text-white border border-slate-500'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              <span>{opt.label}</span>
              <span className="ml-1 font-mono text-[11px] opacity-80 tabular-nums">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Filter Tabs & Sort Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
          {(
            [
              ['all', `All (${clientScopedItems.length})`],
              ['do_now', `Do Now (${doNowItems.length})`],
              ['in_progress', `In Progress (${inProgressCount})`],
              ['paused', `Paused (${pausedCount})`],
              ['planned', `Planned (${plannedCount})`],
              ['parked', `Parked (${parkedCount})`],
              ['done', `Live (${doneCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === key
                  ? key === 'do_now'
                    ? 'bg-cyan-600 text-white'
                    : key === 'paused'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Sort Controls */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
          <span className="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-slate-400">
            <ArrowUpDown className="h-3 w-3 text-slate-500" />
            <span>Sort:</span>
          </span>
          {(
            [
              ['manual', 'Phase Order'],
              ['best_now', 'Best to Do Now'],
              ['eta_asc', 'Fastest ETA'],
              ['tokens_asc', 'Lowest Tokens'],
              ['tokens_desc', 'Highest Tokens'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setSortMode(mode)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                sortMode === mode
                  ? mode === 'best_now'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Add To-Do Form */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-200">Add Roadmap Milestone</span>
            <select
              value={newClientId}
              onChange={(e) => setNewClientId(e.target.value)}
              aria-label="Client owner for new milestone"
              className="rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              {clientOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  Client: {opt.label}
                </option>
              ))}
            </select>
          </div>
          <FieldIdeaButton
            fieldType="roadmap_title"
            label="Auto-Generate Milestone Ideas"
            currentValue={newTitle}
            context={`Phase: ${newPhase}\nClient: ${getRoadmapClientLabel(newClientId, clientOptions)}\nExisting items: ${clientScopedItems
              .slice(-6)
              .map((i) => i.title)
              .join('; ')}`}
            onApply={(title, detail) => {
              setNewTitle(title);
              if (detail) setNewDetail(detail);
            }}
          />
        </div>

        <form onSubmit={handleAddItem} className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-3">
            <select
              value={newPhase}
              onChange={(e) => setNewPhase(e.target.value as RoadmapItem['phase'])}
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              {PHASES.map((phase) => (
                <option key={phase} value={phase}>
                  {phase}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="New milestone or to-do..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-3">
            <input
              type="text"
              value={newDetail}
              onChange={(e) => setNewDetail(e.target.value)}
              placeholder="Goal or acceptance note..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-1">
            <input
              type="text"
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value)}
              placeholder="2–3 hrs"
              title="Estimated task duration"
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-1">
            <input
              type="text"
              value={newTokens}
              onChange={(e) => setNewTokens(e.target.value)}
              placeholder="35000"
              title="Estimated token cost"
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-1">
            <button
              type="submit"
              disabled={saving || !newTitle.trim()}
              className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-emerald-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>
        </form>
      </div>

      {/* Pinned Do Now Queue (shown in Phase Order mode) */}
      {sortMode === 'manual' &&
        doNowItems.length > 0 &&
        (filter === 'all' || filter === 'do_now') && (
          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-cyan-300">
                Do Now · Immediate Action Queue ({doNowItems.length})
              </h2>
            </div>
            <div className="divide-y divide-cyan-900/40 rounded-lg border border-cyan-500/40 bg-[#111827]">
              {doNowItems.map((item, idx) =>
                renderRow(item, idx, doNowItems.length, 'do_now')
              )}
            </div>
          </section>
        )}

      {/* Sorted Ranked View OR Grouped Phase Sections */}
      {sortMode !== 'manual' ? (
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {sortMode === 'best_now' ? (
                <Sparkles className="h-4 w-4 text-cyan-400" />
              ) : (
                <ArrowUpDown className="h-4 w-4 text-emerald-400" />
              )}
              <h2 className="text-sm font-semibold text-slate-100">
                {sortMode === 'best_now'
                  ? `Recommended Order · Best to Do Now (${sortedFlatEntries.length})`
                  : sortMode === 'eta_asc'
                    ? `Sorted by Fastest ETA First (${sortedFlatEntries.length})`
                    : sortMode === 'tokens_asc'
                      ? `Sorted by Lowest Token Cost First (${sortedFlatEntries.length})`
                      : `Sorted by Highest Token Cost First (${sortedFlatEntries.length})`}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setSortMode('manual')}
              className="text-xs text-slate-400 hover:text-slate-100"
            >
              Reset to Phase Order
            </button>
          </div>
          <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827]">
            {sortedFlatEntries.map(({ item, best }, idx) =>
              renderRow(item, idx, sortedFlatEntries.length, 'sorted', {
                rank: idx + 1,
                reason: best.reason,
              })
            )}
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {PHASES.map((phase) => {
            const phaseItems = clientScopedItems.filter(
              (i) => i.phase === phase && (filter === 'all' || i.status === filter)
            );
            if (phaseItems.length === 0) return null;

            return (
              <section key={phase} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-200">{phase}</h2>
                    {phase === 'Personal' && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                        <Lock className="h-2.5 w-2.5" />
                        <span>Private · Local Only</span>
                      </span>
                    )}
                  </div>
                  {phase === 'Personal' && personalMockup && (
                    <div className="flex flex-wrap items-center gap-2">
                      {personalMockup.storefront && (
                        <button
                          type="button"
                          onClick={() => setShowLiveStorefront(true)}
                          className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Rocket className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {personalMockup.uiLabels?.openLiveSiteButton ??
                              'Open Live Storefront'}
                          </span>
                        </button>
                      )}
                      <PersonalMockupTriggerButton
                        isOpen={showPersonalMockup}
                        onOpen={() => setShowPersonalMockup((prev) => !prev)}
                        label={
                          showPersonalMockup
                            ? personalMockup.uiLabels?.closePreviewLabel ?? 'Hide Preview'
                            : personalMockup.uiLabels?.previewBannerTitle ??
                              'Open Client Preview'
                        }
                      />
                    </div>
                  )}
                </div>

                {phase === 'Personal' && personalMockup && showPersonalMockup && (
                  <PersonalClientMockupView
                    data={personalMockup}
                    onUpdateData={handleUpdatePersonalMockup}
                    onOpenLiveSite={() => setShowLiveStorefront(true)}
                    onClose={() => setShowPersonalMockup(false)}
                  />
                )}

                <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827]">
                  {phaseItems.map((item, idx) =>
                    renderRow(item, idx, phaseItems.length, 'phase')
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {showLiveStorefront && personalMockup?.storefront && (
        <LiveStorefrontMockup
          data={personalMockup}
          onOrderPlaced={handlePlaceStorefrontOrder}
          onSwitchToManager={() => {
            setShowLiveStorefront(false);
            setShowPersonalMockup(true);
          }}
          onClose={() => setShowLiveStorefront(false)}
        />
      )}

      {/* Top Priority Video Instead of Slides Blueprint & Cost Calculator */}
      <VideoChainBlueprint blendedRpmUsd={config.revenueGoals.blendedRpmUsd} />
    </div>
  );
};
