import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Coins,
  Flame,
  Loader2,
  PauseCircle,
  Plus,
  Timer,
  Trash2,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import type { AiUsageEntry, RoadmapItem, StudioConfig, StudioState } from '../types.ts';
import { requestRoadmapItemStatusApi } from '../lib/api.ts';
import { AGENT_CREW } from '../lib/agentCrew.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { VideoChainBlueprint } from './VideoChainBlueprint.tsx';

interface RoadmapPanelProps {
  config: StudioConfig;
  aiUsageLog?: AiUsageEntry[];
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
];

const STATUS_CYCLE: Record<RoadmapItem['status'], RoadmapItem['status']> = {
  planned: 'do_now',
  do_now: 'in_progress',
  in_progress: 'done',
  done: 'planned',
  parked: 'planned',
};

const STATUS_LABEL: Record<RoadmapItem['status'], string> = {
  do_now: 'Do Now',
  done: 'Live / Done',
  in_progress: 'In Progress',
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

function computeBoostedMetrics(
  baseDuration: string,
  baseTokens: number,
  mode: TurnaroundMode,
  delegatedCount: number
): {
  effectiveDuration: string;
  effectiveTokens: number;
  speedFactor: number;
  isAccelerated: boolean;
} {
  const preset = TURNAROUND_PRESETS.find((p) => p.id === mode) ?? TURNAROUND_PRESETS[0];
  const clampedAgents = Math.max(0, Math.min(4, delegatedCount));
  const agentSpeedBoost = 1 + clampedAgents * 0.25;
  const agentTokenFactor = 1 + clampedAgents * 0.18;
  const totalSpeed = preset.speedFactor * agentSpeedBoost;
  const effectiveTokens = Math.round(baseTokens * preset.tokenMultiplier * agentTokenFactor);
  const isAccelerated = totalSpeed > 1.05;

  if (!isAccelerated || baseDuration.toLowerCase() === 'shipped') {
    return {
      effectiveDuration: baseDuration,
      effectiveTokens,
      speedFactor: totalSpeed,
      isAccelerated: false,
    };
  }

  // Parse durations like "3–4 days", "1-2 days", "4–6 hrs", "1 day", "45 min"
  const normalized = baseDuration.toLowerCase().replace(/–|—/g, '-');
  const rangeMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*(min|mins|minute|minutes|hr|hrs|hour|hours|day|days)/);
  if (!rangeMatch) {
    return {
      effectiveDuration: `${baseDuration} (${totalSpeed.toFixed(1)}× faster)`,
      effectiveTokens,
      speedFactor: totalSpeed,
      isAccelerated: true,
    };
  }

  const lowRaw = Number(rangeMatch[1]);
  const highRaw = rangeMatch[2] ? Number(rangeMatch[2]) : lowRaw;
  const unit = rangeMatch[3];
  const unitToHours = unit.startsWith('day') ? 8 : unit.startsWith('hr') || unit.startsWith('hour') ? 1 : 1 / 60;

  const lowHours = (lowRaw * unitToHours) / totalSpeed;
  const highHours = (highRaw * unitToHours) / totalSpeed;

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
    effectiveTokens,
    speedFactor: totalSpeed,
    isAccelerated: true,
  };
}

export const RoadmapPanel: React.FC<RoadmapPanelProps> = ({
  config,
  aiUsageLog = [],
  onSaveConfig,
  onStateUpdate,
  onOpenCastingRoom,
}) => {
  const items = useMemo(() => config.roadmapItems ?? [], [config.roadmapItems]);
  const [filter, setFilter] = useState<'all' | RoadmapItem['status']>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newDetail, setNewDetail] = useState('');
  const [newPhase, setNewPhase] = useState<RoadmapItem['phase']>(
    'Phase 0 · Top Priority · Video Instead of Slides'
  );
  const [newRail, setNewRail] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [newTokens, setNewTokens] = useState('');
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [expandedReportIds, setExpandedReportIds] = useState<Record<string, boolean>>({});
  const [expandedDelegateIds, setExpandedDelegateIds] = useState<Record<string, boolean>>({});
  const [statusErrors, setStatusErrors] = useState<Record<string, string>>({});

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

  const doNowItems = useMemo(() => items.filter((i) => i.status === 'do_now'), [items]);
  const doneCount = items.filter((i) => i.status === 'done').length;
  const inProgressCount = items.filter((i) => i.status === 'in_progress').length;
  const plannedCount = items.filter((i) => i.status === 'planned').length;
  const parkedCount = items.filter((i) => i.status === 'parked').length;
  const completionPct =
    items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  // Live daily token budget & balance calculation
  const dailyTokenLimit = config.aiBudget?.dailyTokenLimit ?? 250000;
  const tokensUsedToday = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    return aiUsageLog.reduce((sum, entry) => {
      if (entry.timestamp?.startsWith(todayPrefix)) {
        return sum + (Number(entry.totalTokens) || 0);
      }
      return sum;
    }, 0);
  }, [aiUsageLog]);
  const tokensRemainingToday = Math.max(0, dailyTokenLimit - tokensUsedToday);
  const tokenBalancePct =
    dailyTokenLimit > 0 ? Math.round((tokensRemainingToday / dailyTokenLimit) * 100) : 100;

  const activeQueueTokens = useMemo(() => {
    return items
      .filter((i) => i.status === 'do_now' || i.status === 'in_progress')
      .reduce((sum, item) => {
        const baseTok = typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 35000;
        const { effectiveTokens } = computeBoostedMetrics(
          item.estimatedDuration ?? '2–4 hrs',
          baseTok,
          item.turnaroundMode ?? 'standard',
          item.assignedAgents?.length ?? 0
        );
        return sum + effectiveTokens;
      }, 0);
  }, [items]);

  const activeQueueFitsBalance = activeQueueTokens <= tokensRemainingToday;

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
        : current.length < 4
          ? [...current, agentId]
          : current;
      return { ...item, assignedAgents: nextAgents };
    });
    await persistOrder(nextItems, itemId);
  };

  const handleRequestStatus = async (item: RoadmapItem) => {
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
    } finally {
      setCheckingId(null);
    }
  };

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

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      const parsedTokens = Number(newTokens.replace(/[^0-9]/g, ''));
      const created: RoadmapItem = {
        id: `rm-custom-${Date.now()}`,
        phase: newPhase,
        title: newTitle.trim(),
        detail: newDetail.trim() || 'Custom development task or revenue milestone.',
        railOrStack: newRail.trim() || 'ZeroRun Studio',
        status: 'planned',
        isCustom: true,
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
    if (status === 'parked') return <PauseCircle className="h-4 w-4 text-slate-500" />;
    return <Circle className="h-4 w-4 text-slate-500" />;
  };

  const renderRow = (
    item: RoadmapItem,
    indexInGroup: number,
    groupLength: number,
    scope: 'phase' | 'do_now'
  ) => {
    const isDoNow = item.status === 'do_now';
    const isInProgress = item.status === 'in_progress';
    const isDone = item.status === 'done';
    const isParked = item.status === 'parked';
    const isBusy = mutatingId === item.id;
    const isChecking = checkingId === item.id;

    const baseDuration = item.estimatedDuration ?? (isDone ? 'Shipped' : '2–4 hrs');
    const baseTokens =
      typeof item.estimatedTokens === 'number' ? item.estimatedTokens : isDone ? 0 : 35000;
    const turnaroundMode: TurnaroundMode = item.turnaroundMode ?? 'standard';
    const assignedAgents = item.assignedAgents ?? [];

    const { effectiveDuration, effectiveTokens, speedFactor, isAccelerated } =
      computeBoostedMetrics(baseDuration, baseTokens, turnaroundMode, assignedAgents.length);

    const fitsBalance = effectiveTokens <= tokensRemainingToday;
    const pctOfDailyBalance =
      dailyTokenLimit > 0 && effectiveTokens > 0
        ? Math.min(999, Math.round((effectiveTokens / dailyTokenLimit) * 100))
        : 0;

    const showProgressBar =
      isInProgress || (isDoNow && typeof item.progressPercent === 'number');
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
            : isParked
              ? 'bg-[#0A0E17]/40 opacity-70 hover:opacity-95'
              : 'hover:bg-slate-800/20'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {/* Up / Down Reorder Arrows */}
            <div className="mt-0.5 flex flex-col gap-0.5 shrink-0">
              <button
                type="button"
                disabled={isBusy || indexInGroup === 0}
                onClick={() => void handleMoveItem(item.id, 'up', scope)}
                title="Move up"
                aria-label={`Move ${item.title} up`}
                className="rounded border border-slate-800 bg-[#0A0E17] p-0.5 text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-100 disabled:opacity-25 disabled:cursor-not-allowed"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={isBusy || indexInGroup === groupLength - 1}
                onClick={() => void handleMoveItem(item.id, 'down', scope)}
                title="Move down"
                aria-label={`Move ${item.title} down`}
                className="rounded border border-slate-800 bg-[#0A0E17] p-0.5 text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-100 disabled:opacity-25 disabled:cursor-not-allowed"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>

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
                {scope === 'do_now' && (
                  <span className="font-mono text-[10px] text-slate-500">{item.phase}</span>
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
                      ? `Fits balance (${pctOfDailyBalance}% of daily cap · $0.00 Free Tier)`
                      : `Exceeds today's balance by +${formatCompactTokens(
                          effectiveTokens - tokensRemainingToday
                        )}`}
                  </span>
                )}
                {resolvedAgentNames.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-violet-300">
                    <Users className="h-3 w-3" />
                    <span>Delegated: {resolvedAgentNames.join(', ')}</span>
                  </span>
                )}
                {turnaroundMode !== 'standard' && (
                  <span className="inline-flex items-center gap-1 text-cyan-300">
                    <Zap className="h-3 w-3" />
                    <span>
                      {turnaroundMode === 'blitz' ? 'Blitz' : 'Turbo'} ({speedFactor.toFixed(1)}× speed)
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
                          assignedAgents.length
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
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        Delegate to Other Studio Agents ({assignedAgents.length}/4 · +25% speed / +18% tokens each)
                      </p>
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
                          className="text-[11px] text-slate-400 hover:text-slate-200"
                        >
                          Clear crew
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {delegatableAgents.map((agent) => {
                        const selected = assignedAgents.includes(agent.id);
                        const atLimit = !selected && assignedAgents.length >= 4;
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            disabled={isBusy || atLimit}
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

              {/* Progress Bar for In-Progress (and checked Do Now) items */}
              {showProgressBar && (
                <div className="mt-2 max-w-xl rounded-md border border-slate-800/90 bg-[#0A0E17]/80 px-3 py-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-300">
                        {isDoNow ? 'Active Progress' : 'Build Progress'}
                      </span>
                      {item.statusCheckedAt && (
                        <span className="font-mono text-[10px] text-slate-500">
                          Checked {formatRelativeChecked(item.statusCheckedAt)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          isDoNow ? 'text-cyan-300' : 'text-amber-300'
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
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-slate-100"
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
                        isDoNow
                          ? 'bg-gradient-to-r from-cyan-500 to-emerald-400'
                          : 'bg-gradient-to-r from-amber-500 to-emerald-400'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Inline Error Notice for Status Request */}
              {rowError && (
                <p className="mt-1 text-xs text-red-400">Status check error: {rowError}</p>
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
                  {assignedAgents.length > 0 && turnaroundMode !== 'standard'
                    ? `${assignedAgents.length} Crew · ${turnaroundMode === 'blitz' ? 'Blitz' : 'Turbo'}`
                    : assignedAgents.length > 0
                      ? `${assignedAgents.length} Delegated`
                      : turnaroundMode !== 'standard'
                        ? turnaroundMode === 'blitz'
                          ? 'Blitz 2.8×'
                          : 'Turbo 1.8×'
                        : 'Delegate / Boost'}
                </span>
              </button>
            )}

            {/* Request Live Status Button for In-Progress (and Do Now) items */}
            {(isInProgress || isDoNow) && (
              <button
                type="button"
                disabled={isChecking || isBusy}
                onClick={() => void handleRequestStatus(item)}
                title="Audit live workspace & update progress report"
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isChecking ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Activity className="h-3 w-3" />
                )}
                <span>{isChecking ? 'Checking...' : 'Request Status'}</span>
              </button>
            )}

            {/* Do Now Quick Action */}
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
        <span className="font-mono text-xs text-emerald-400 tabular-nums">
          Monthly Target: ${config.revenueGoals.monthlyGoalUsd.toLocaleString()}/mo
        </span>
      </div>

      {/* Top Priority Video Instead of Slides Blueprint & Cost Calculator */}
      <VideoChainBlueprint blendedRpmUsd={config.revenueGoals.blendedRpmUsd} />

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
            {doneCount} live · {parkedCount} parked
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Daily Token Balance</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {formatCompactTokens(tokensRemainingToday)}{' '}
            <span className="text-xs font-normal text-slate-500">
              / {formatCompactTokens(dailyTokenLimit)}
            </span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                tokenBalancePct > 30 ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
              style={{ width: `${tokenBalancePct}%` }}
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Active Queue Est. Cost</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
            ~{formatCompactTokens(activeQueueTokens)}
          </p>
          <p
            className={`mt-1 text-xs ${
              activeQueueFitsBalance ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {activeQueueTokens === 0
              ? 'No active queue load'
              : activeQueueFitsBalance
                ? 'Fits today’s token balance ($0.00)'
                : `~${Math.ceil(activeQueueTokens / Math.max(1, dailyTokenLimit))}d of daily free cap`}
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
          {(
            [
              ['all', `All (${items.length})`],
              ['do_now', `Do Now (${doNowItems.length})`],
              ['in_progress', `In Progress (${inProgressCount})`],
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
                    : 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-400">
          Delegate to crew or boost tokens on any task to accelerate turnaround
        </span>
      </div>

      {/* Add To-Do Form */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">Add Roadmap Milestone</span>
          <FieldIdeaButton
            fieldType="roadmap_title"
            label="Auto-Generate Milestone Ideas"
            currentValue={newTitle}
            context={`Phase: ${newPhase}\nExisting items: ${items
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

      {/* Pinned Do Now Queue (when active) */}
      {doNowItems.length > 0 && (filter === 'all' || filter === 'do_now') && (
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

      {/* Grouped Phase Sections */}
      <div className="space-y-6">
        {PHASES.map((phase) => {
          const phaseItems = items.filter(
            (i) => i.phase === phase && (filter === 'all' || i.status === filter)
          );
          if (phaseItems.length === 0) return null;

          return (
            <section key={phase} className="space-y-2.5">
              <h2 className="text-sm font-semibold text-slate-200">{phase}</h2>
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827]">
                {phaseItems.map((item, idx) =>
                  renderRow(item, idx, phaseItems.length, 'phase')
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
