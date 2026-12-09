import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  PipelineRun,
  RevenueEngineDefinition,
  RoadmapItem,
  StudioConfig,
  StudioState,
} from '../types.ts';
import { getAllStudioEngines } from '../lib/engineRegistry.ts';
import {
  computeStudioQuotaSummary,
  estimatePaidQueueUsd,
  formatCompactTokensPrecise,
  formatHoursDuration,
  formatResetRemaining,
  getPacificDateKey,
} from '../lib/studioQuotaMath.ts';
import { formatProjectedClockEta, formatRemainingHours } from '../lib/processEta.ts';
import { EngineIcon } from './EngineIcon.tsx';
import { RevenueProjections } from './RevenueProjections.tsx';
import { SocialAutoPostControls } from './SocialAutoPostControls.tsx';
import { StudioCrewRosterCard } from './StudioCrewRosterCard.tsx';
import { StudioOpsBar } from './StudioOpsBar.tsx';
import { VideoLibrarySection } from './VideoLibrarySection.tsx';
import { WorkflowRunnerCard } from './WorkflowRunnerCard.tsx';

interface OverviewPanelProps {
  state: StudioState;
  onSelectView: (view: string) => void;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onStateUpdate: (nextState: StudioState) => void;
  onPlayRun?: (runId: string) => void;
  onOpenCastingRoom?: () => void;
  onCreateEngine?: () => void;
  onEditEngine?: (engine: RevenueEngineDefinition) => void;
  onLogBugToRoadmap?: (item: {
    phase: RoadmapItem['phase'];
    title: string;
    detail: string;
    railOrStack: string;
    status: RoadmapItem['status'];
    clientId?: string;
  }) => Promise<void>;
}

const INFRA_LAYERS = [
  {
    layer: 'Orchestrator & Cron',
    tooling: 'GitHub Actions / Oracle Free ARM VM',
    cost: '$0/mo · 2,000+ CI min',
    role: 'Schedules workflows with randomized jitter and commits JSON state.',
  },
  {
    layer: 'Multi-Agent Brains',
    tooling: 'Gemini 4 Hydrogen & 3.1 Flash Lite',
    cost: '$0/mo · Free API quota',
    role: 'Runs Angle Extractor, Scriptwriter, Ruthless Critic, and SEO Architect.',
  },
  {
    layer: 'Trend & Data Feeds',
    tooling: 'Reddit .json & Hacker News API',
    cost: '$0/mo · Zero-key endpoints',
    role: 'Pulls rising topics and checks 48-hour semantic deduplication hashes.',
  },
  {
    layer: 'Voice & Visuals',
    tooling: 'edge-tts, FFmpeg & SVG Halftone',
    cost: '$0/mo · Headless local render',
    role: 'Generates neural voiceovers, word timestamps, and 9:16 vertical captions.',
  },
  {
    layer: 'Publishing & Funnel',
    tooling: 'YouTube Data API v3 & Associates',
    cost: '$0/mo · ~6 uploads/day',
    role: 'Uploads clips, pins affiliate comments, and routes Beehiiv/SEO traffic.',
  },
];

function computeTelemetry(runs: PipelineRun[]) {
  const todayPt = getPacificDateKey();
  const runsToday = runs.filter(
    (r) => getPacificDateKey(r.createdAt) === todayPt && r.status !== 'aborted'
  ).length;
  const passed = runs.filter((r) => r.status !== 'aborted').length;
  const passRate = runs.length > 0 ? Math.round((passed / runs.length) * 100) : null;
  const avgLatency =
    runs.length > 0
      ? Math.round(runs.reduce((acc, r) => acc + r.totalLatencyMs, 0) / runs.length)
      : null;
  return { runsToday, passRate, avgLatency };
}

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  state,
  onSelectView,
  onSaveConfig,
  onStateUpdate,
  onPlayRun,
  onOpenCastingRoom,
  onCreateEngine,
  onEditEngine,
  onLogBugToRoadmap,
}) => {
  const studioEngines = getAllStudioEngines(state.config);
  const [draftConfig, setDraftConfig] = useState<StudioConfig>(state.config);
  const [subredditsText, setSubredditsText] = useState(state.config.subreddits.join(', '));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Keep draft inputs aligned when config updates from other panels or Firebase Cloud Sync
  useEffect(() => {
    setDraftConfig(state.config);
    setSubredditsText(state.config.subreddits.join(', '));
  }, [state.config]);

  const { runsToday, passRate, avgLatency } = computeTelemetry(state.runs);
  const quotaSummary = computeStudioQuotaSummary(
    state.config,
    state.aiUsageLog ?? [],
    state.modelQuotaLocks ?? {}
  );
  const aiCallsToday = quotaSummary.callsUsedToday;
  const aiTokensToday = quotaSummary.tokensUsedToday;
  const dailyCallCap = quotaSummary.dailyCallLimit;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const parsedSubs = subredditsText
        .split(',')
        .map((s) => s.trim().replace(/^r\//i, ''))
        .filter(Boolean);
      // Save only guardrail/affiliate/voice fields so other config branches are never overwritten
      await onSaveConfig({
        dailyPostCap: draftConfig.dailyPostCap,
        cronIntervalHours: draftConfig.cronIntervalHours,
        cronJitterMinutes: draftConfig.cronJitterMinutes,
        subreddits: parsedSubs.length > 0 ? parsedSubs : ['GTA6', 'gaming', 'nvidia'],
        affiliates: draftConfig.affiliates,
        voiceName: draftConfig.voiceName,
        voiceRate: draftConfig.voiceRate,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2400);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickKillSwitch = async () => {
    const nextVal = !state.config.killSwitchActive;
    setDraftConfig((prev) => ({ ...prev, killSwitchActive: nextVal }));
    await onSaveConfig({ killSwitchActive: nextVal });
  };

  const workflowSteps = [
    {
      step: '01. Scout Rising Trends',
      detail: 'Pull live Reddit & HN spikes',
      done: state.history.length > 0,
      target: 'scout',
    },
    {
      step: '02. Run Quality-Gated Engine',
      detail: 'Test scripts, comics, or SEO pages',
      done: state.runs.length > 0,
      target: 'satire-commentary',
    },
    {
      step: '03. Automate on GitHub',
      detail: 'Export or push cron workflows',
      done: false,
      target: 'github-kit',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Header + Primary Actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Zero-Cost Multi-Agent Network · Parallel Cash-Flowing Media & Affiliate Engines
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl">
            ZeroRun Command Center
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleQuickKillSwitch}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              state.config.killSwitchActive
                ? 'border-red-500/40 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                : 'border-slate-700 bg-[#111827] text-slate-200 hover:border-slate-600'
            }`}
          >
            {state.config.killSwitchActive ? (
              <>
                <ShieldAlert className="h-4 w-4 text-red-400" />
                <span>Kill-Switch Engaged</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>Guardrails Armed</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectView('scout')}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
          >
            <span>Scout Live Trends</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {state.config.killSwitchActive && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-950/30 p-4 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-medium text-red-100">Global Kill-Switch Active</p>
            <p className="mt-0.5 text-xs text-red-300/90">
              All live pipeline executions are paused to protect channel quotas. Disengage the
              Kill-Switch above when ready to run agents.
            </p>
          </div>
        </div>
      )}

      {/* Studio Maintenance Bar (Health Check · Optimize · Bug Report) */}
      <StudioOpsBar
        activeView="overview"
        leanTokenMode={Boolean(state.config.aiBudget?.leanTokenMode)}
        onStateUpdate={onStateUpdate}
        onLogBugToRoadmap={
          onLogBugToRoadmap ??
          (async (item) => {
            const existing = state.config.roadmapItems ?? [];
            const created: RoadmapItem = {
              id: `rm-bug-${Date.now().toString(36)}`,
              phase: item.phase,
              title: item.title,
              detail: item.detail,
              railOrStack: item.railOrStack,
              status: item.status,
              clientId: item.clientId ?? 'zerorun-core',
              isCustom: true,
              sortOrder: 0,
            };
            await onSaveConfig({ roadmapItems: [created, ...existing] });
          })
        }
      />

      {/* 4-Column Studio Progress & Daily Balance Strip (Synced with Roadmap · 12am PT) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onSelectView('roadmap')}
          className="rounded-lg border border-slate-800 bg-[#111827] p-4 text-left transition-colors hover:border-emerald-500/50"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-400">Overall Completion</p>
            <span className="font-mono text-[10px] text-slate-500">Roadmap →</span>
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {quotaSummary.completionPct}%
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${quotaSummary.completionPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
            {quotaSummary.doneCount}/{quotaSummary.totalRoadmapItems} milestones live
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectView('roadmap')}
          className="rounded-lg border border-cyan-500/30 bg-[#111827] p-4 text-left transition-colors hover:border-cyan-400/70"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-cyan-300">Do Now / In Progress</p>
            <span className="font-mono text-[10px] text-cyan-400/80">Queue →</span>
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-cyan-400 tabular-nums">
            {quotaSummary.doNowCount}{' '}
            <span className="text-sm text-amber-400">/ {quotaSummary.inProgressCount} active</span>
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {quotaSummary.doneCount} live · {quotaSummary.pausedCount} paused ·{' '}
            {quotaSummary.parkedCount} parked
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectView('ledgers')}
          className={`rounded-lg border p-4 text-left transition-colors ${
            quotaSummary.isWorkBlocked
              ? 'border-red-500/60 bg-red-950/20 hover:border-red-400'
              : quotaSummary.liteHighDemandLock || quotaSummary.hydroQuotaLock
                ? 'border-amber-500/45 bg-[#111827] hover:border-amber-400'
                : 'border-slate-800 bg-[#111827] hover:border-emerald-500/50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className={`text-xs ${
                quotaSummary.isWorkBlocked ? 'font-semibold text-red-300' : 'text-slate-400'
              }`}
            >
              {quotaSummary.isPaidWalletMode
                ? `Daily Credit Cap ($${quotaSummary.monthlyHardUsdCeiling}/mo)`
                : 'Daily Free Balance ($0.00)'}
            </p>
            {quotaSummary.isWorkBlocked ? (
              <span className="font-mono text-[10px] font-bold uppercase text-red-400">
                MAXED OUT
              </span>
            ) : (
              <span className="font-mono text-[10px] text-slate-500">Ledger →</span>
            )}
          </div>
          <p
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              quotaSummary.isWorkBlocked
                ? 'text-red-400'
                : quotaSummary.isPaidWalletMode
                  ? 'text-amber-300'
                  : 'text-emerald-400'
            }`}
          >
            {quotaSummary.isWorkBlocked
              ? '0'
              : formatCompactTokensPrecise(quotaSummary.tokensRemainingToday)}{' '}
            <span className="text-xs font-normal text-slate-500">
              / {formatCompactTokensPrecise(quotaSummary.dailyTokenLimit)}
            </span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                quotaSummary.isWorkBlocked
                  ? 'bg-red-500'
                  : quotaSummary.isPaidWalletMode
                    ? 'bg-amber-400'
                    : quotaSummary.tokenBalancePct > 30
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
              }`}
              style={{ width: `${quotaSummary.tokenBalancePct}%` }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[10px] text-slate-400 tabular-nums">
            {quotaSummary.callsRemainingToday}/{quotaSummary.dailyCallLimit} calls left
            {quotaSummary.isPaidWalletMode ? (
              ' · Paid tier · resets 12am PT'
            ) : (
              <>
                {' · Lite '}
                <span
                  className={
                    quotaSummary.flashLiteRemainingToday <= 0
                      ? 'font-semibold text-red-400'
                      : 'text-slate-300'
                  }
                >
                  {quotaSummary.flashLiteRemainingToday}/500
                  {quotaSummary.liteQuotaLock ? ' MAXED' : ''}
                </span>
                {' · Hydro '}
                <span
                  className={
                    quotaSummary.hydrogenRemainingToday <= 0
                      ? 'font-semibold text-red-400'
                      : quotaSummary.hydrogenRemainingToday <= 4
                        ? 'text-amber-400'
                        : 'text-slate-300'
                  }
                >
                  {quotaSummary.hydrogenRemainingToday}/20
                  {quotaSummary.hydroQuotaLock ? ' MAXED' : ''}
                </span>
              </>
            )}
          </p>
          {quotaSummary.isWorkBlocked ? (
            <p className="mt-1 text-[10px] font-medium leading-snug text-red-300">
              Paused until reset (
              {formatResetRemaining(
                quotaSummary.liteQuotaLock?.resetsAt ?? quotaSummary.hydroQuotaLock?.resetsAt
              )}{' '}
              · 12am PT)
            </p>
          ) : quotaSummary.liteQuotaLock && quotaSummary.paidFallbackOnFreeFail && !quotaSummary.isPaidWalletMode ? (
            <p className="mt-1 text-[10px] leading-snug text-emerald-300">
              Free Lite maxed · Paid failover active (Hydrogen / Neon)
            </p>
          ) : quotaSummary.liteHighDemandLock ? (
            <p
              className={`mt-1 text-[10px] leading-snug ${
                quotaSummary.paidFallbackOnFreeFail || quotaSummary.isPaidWalletMode
                  ? 'text-emerald-300'
                  : 'text-amber-300'
              }`}
            >
              {quotaSummary.paidFallbackOnFreeFail || quotaSummary.isPaidWalletMode
                ? 'Flash Lite busy (503) · Auto-failing over to Paid'
                : 'Flash Lite busy (503) · Quota intact'}
            </p>
          ) : quotaSummary.hydroQuotaLock && !quotaSummary.isPaidWalletMode ? (
            <p className="mt-1 text-[10px] leading-snug text-amber-300/90">
              Hydro maxed ({formatResetRemaining(quotaSummary.hydroQuotaLock.resetsAt)}) ·{' '}
              {quotaSummary.paidFallbackOnFreeFail
                ? 'Flash Lite ($0) + Paid failover'
                : 'Running on Flash Lite ($0)'}
            </p>
          ) : !quotaSummary.isPaidWalletMode && quotaSummary.paidFallbackOnFreeFail ? (
            <p className="mt-1 text-[10px] leading-snug text-emerald-400/90">
              Paid failover armed if $0 Free Tier fails
            </p>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => onSelectView('roadmap')}
          className="rounded-lg border border-slate-800 bg-[#111827] p-4 text-left transition-colors hover:border-amber-500/50"
        >
          <p className="text-xs text-slate-400">
            Active Queue Load{' '}
            {quotaSummary.activeCount > 1 ? `(${quotaSummary.activeCount} parallel)` : ''}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
            ~{formatCompactTokensPrecise(quotaSummary.activeQueueTokens)}{' '}
            {quotaSummary.activeMaxWallHours > 0 && (
              <span className="text-xs font-normal text-cyan-300">
                ·{' '}
                {quotaSummary.activeMaxRemainingHours > 0
                  ? `${formatRemainingHours(quotaSummary.activeMaxRemainingHours)} left`
                  : formatHoursDuration(quotaSummary.activeMaxWallHours)}
              </span>
            )}
          </p>
          {quotaSummary.activeMaxRemainingHours > 0 && (
            <p className="mt-0.5 font-mono text-[10px] text-cyan-300/90 tabular-nums">
              ETA {formatProjectedClockEta(quotaSummary.activeMaxRemainingHours)}
            </p>
          )}
          <p
            className={`mt-1.5 text-xs ${
              quotaSummary.activeQueueFitsBalance ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {quotaSummary.activeQueueTokens === 0
              ? 'No active queue load'
              : quotaSummary.activeQueueFitsBalance
                ? quotaSummary.isPaidWalletMode
                  ? `Fits paid cap (~${quotaSummary.activeQueueCalls} calls · ~$${estimatePaidQueueUsd(quotaSummary.activeQueueTokens).toFixed(2)} est.)`
                  : `Fits shared $0 cap (~${quotaSummary.activeQueueCalls} calls${quotaSummary.hasCrewContention ? ' · crew split' : ''})`
                : quotaSummary.activeQueueTokens > quotaSummary.tokensRemainingToday
                  ? `Exceeds daily cap by +${formatCompactTokensPrecise(quotaSummary.activeQueueTokens - quotaSummary.tokensRemainingToday)}`
                  : `Exceeds daily calls by +${quotaSummary.activeQueueCalls - quotaSummary.callsRemainingToday}`}
          </p>
        </button>
      </div>

      {/* Intuitive 3-Step Launch Checklist */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {workflowSteps.map((item) => (
          <button
            key={item.step}
            type="button"
            onClick={() => onSelectView(item.target)}
            className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#111827] px-4 py-3 text-left transition-colors hover:border-emerald-500/50"
          >
            <div className="flex items-center gap-3 min-w-0">
              {item.done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-600" />
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-100">{item.step}</p>
                <p className="truncate text-[11px] text-slate-400">{item.detail}</p>
              </div>
            </div>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </button>
        ))}
      </div>

      {/* Homepage Video & Project Library (with Direct Inline Playback) */}
      <VideoLibrarySection
        runs={state.runs}
        config={state.config}
        onPlayRunInSuite={(runId) => {
          if (onPlayRun) {
            onPlayRun(runId);
          } else {
            onSelectView('playback-suite');
          }
        }}
        onOpenEngine={(engineId) => onSelectView(engineId)}
        onStateUpdate={onStateUpdate}
        onSaveConfig={onSaveConfig}
      />

      {/* 1-Click Automated Workflow Runner with Live Progress & Cost */}
      <WorkflowRunnerCard
        config={state.config}
        socialGates={state.socialGates}
        onWorkflowComplete={(nextState) => onStateUpdate(nextState)}
        onOpenView={onSelectView}
        onSaveConfig={onSaveConfig}
      />

      {/* Earnings, Monthly Goal & 12-Month Projection Curve */}
      <RevenueProjections config={state.config} onSaveConfig={onSaveConfig} />

      {/* 4-Column Telemetry Strip (Real Measured Studio Data) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Daily Quota Guard</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {runsToday} / {state.config.dailyPostCap}
          </p>
          <p className="mt-1 text-xs text-slate-500">Published runs today</p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Critic Quality Gate</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {passRate !== null ? `${passRate}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {state.runs.length} total studio executions
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSelectView('ledgers')}
          className="rounded-lg border border-slate-800 bg-[#111827] p-4 text-left transition-colors hover:border-emerald-500/50"
        >
          <p className="text-xs text-slate-400">AI Budget Ledger (Today)</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {aiCallsToday} / {dailyCallCap}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {aiTokensToday.toLocaleString()} tokens ·{' '}
            {quotaSummary.isPaidWalletMode
              ? 'Paid Credits'
              : quotaSummary.paidFallbackOnFreeFail
                ? '$0 Free + Paid Failover'
                : '$0.00 Free Tier'}
          </p>
        </button>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Self-Tuning Memory</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {state.winners.length} hooks
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {state.history.length} hashes · {avgLatency !== null ? `${avgLatency.toLocaleString()} ms avg` : 'no runs yet'}
          </p>
        </div>
      </div>

      {/* Meet Your Studio Agent Crew (Core 12 + Hired Specialists) */}
      <StudioCrewRosterCard
        config={state.config}
        hiredAgents={state.config.hiredAgents ?? []}
        onToggleHiredAgent={async (agentId) => {
          const next = (state.config.hiredAgents ?? []).map((a) =>
            a.id === agentId ? { ...a, active: !a.active } : a
          );
          await onSaveConfig({ hiredAgents: next });
        }}
        onOpenCastingRoom={onOpenCastingRoom}
        onOpenRoadmap={() => onSelectView('roadmap')}
      />

      {/* Modular Parallel Revenue Engines (Create / Edit / Run) */}
      <section className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Parallel Revenue Engines ({studioEngines.length})
            </h2>
            <p className="text-xs text-slate-400">
              Modular studio desks · Create new niche teams or customize existing engines anytime
            </p>
          </div>
          {onCreateEngine && (
            <button
              type="button"
              onClick={onCreateEngine}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create New Engine</span>
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {studioEngines.map((eng) => {
            const runCount = state.runs.filter((r) => r.engineId === eng.id).length;
            return (
              <div
                key={eng.id}
                className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#111827] p-5 transition-colors hover:border-slate-700"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-800 bg-[#0A0E17]"
                        style={{ color: eng.accentColor || '#10b981' }}
                      >
                        <EngineIcon iconKey={eng.iconKey} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-semibold text-slate-100">
                          {eng.code}. {eng.name}
                        </h3>
                        <p className="truncate text-xs text-slate-400">
                          {eng.niche}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {runCount} runs
                    </span>
                  </div>

                  {eng.topicsCovered.length > 0 && (
                    <p className="mt-2.5 font-mono text-[11px] text-slate-400">
                      Topics: {eng.topicsCovered.join(' · ')}
                    </p>
                  )}

                  <p className="mt-2 text-sm leading-relaxed text-slate-300">{eng.summary}</p>
                  <p className="mt-2 text-[11px] text-slate-500">{eng.monetization}</p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                  <span
                    className="font-mono text-xs"
                    style={{ color: eng.accentColor || '#34d399' }}
                  >
                    $0/mo · {eng.yieldNote}
                  </span>
                  <div className="flex items-center gap-2">
                    {onEditEngine && (
                      <button
                        type="button"
                        onClick={() => onEditEngine(eng)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectView(eng.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Open Studio</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* $0.00 Multi-Agent Architecture Table */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-100">
          Zero-Dollar Infrastructure Architecture
        </h2>
        <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                <th className="px-4 py-3">Pipeline Layer</th>
                <th className="px-4 py-3">Free-Tier Tooling</th>
                <th className="px-4 py-3">Cost & Limits</th>
                <th className="px-4 py-3">Role in System</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-xs sm:text-sm">
              {INFRA_LAYERS.map((row) => (
                <tr key={row.layer} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100 whitespace-nowrap">
                    {row.layer}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">{row.tooling}</td>
                  <td className="px-4 py-3 font-mono text-xs text-emerald-400 whitespace-nowrap">
                    {row.cost}
                  </td>
                  <td className="px-4 py-3 text-slate-400">{row.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Social Auto-Post Publishing Toggles */}
      <SocialAutoPostControls
        socialAutoPost={
          state.config.socialAutoPost ?? {
            masterEnabled: false,
            youtubeShorts: false,
            xTwitter: false,
            threads: false,
            tiktok: false,
            beehiivNewsletter: false,
          }
        }
        socialGates={state.socialGates}
        onSaveConfig={onSaveConfig}
        onOpenGates={() => onSelectView('social-gates')}
      />

      {/* Guardrails & Affiliate Funnel Settings */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-col gap-1 border-b border-slate-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Guardrails & Monetization Endpoints
            </h2>
            <p className="text-xs text-slate-400">
              These parameters govern both live studio runs and your exported GitHub Actions bundle.
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>Saved to studio state</span>
            </span>
          )}
        </div>

        <form onSubmit={handleSave} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Daily Post Cap (per channel)
            </label>
            <select
              value={draftConfig.dailyPostCap}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, dailyPostCap: Number(e.target.value) }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value={1}>1 post / day</option>
              <option value={2}>2 posts / day</option>
              <option value={3}>3 posts / day (Recommended)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Cron Schedule Interval
            </label>
            <select
              value={draftConfig.cronIntervalHours}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, cronIntervalHours: Number(e.target.value) }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value={4}>Every 4 hours</option>
              <option value={6}>Every 6 hours (Recommended)</option>
              <option value={12}>Every 12 hours</option>
              <option value={24}>Every 24 hours</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Cron Timestamp Jitter (minutes)
            </label>
            <input
              type="number"
              min={0}
              max={20}
              value={draftConfig.cronJitterMinutes}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  cronJitterMinutes: Math.min(20, Math.max(0, Number(e.target.value))),
                }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-300">
              Target Subreddits (comma-separated)
            </label>
            <input
              type="text"
              value={subredditsText}
              onChange={(e) => setSubredditsText(e.target.value)}
              placeholder="GTA6, gaming, nvidia, todayilearned"
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Amazon Associates Tag
            </label>
            <input
              type="text"
              value={draftConfig.affiliates.amazonTag}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  affiliates: { ...prev.affiliates, amazonTag: e.target.value },
                }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Beehiiv / Newsletter Funnel URL
            </label>
            <input
              type="url"
              value={draftConfig.affiliates.beehiivNewsletterUrl}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  affiliates: { ...prev.affiliates, beehiivNewsletterUrl: e.target.value },
                }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Startup Waitlist / Storefront URL
            </label>
            <input
              type="url"
              value={draftConfig.affiliates.startupWaitlistUrl}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  affiliates: { ...prev.affiliates, startupWaitlistUrl: e.target.value },
                }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Printful / Gumroad Comic Store URL
            </label>
            <input
              type="url"
              value={draftConfig.affiliates.printfulStoreUrl}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  affiliates: { ...prev.affiliates, printfulStoreUrl: e.target.value },
                }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              edge-tts Neural Voice
            </label>
            <select
              value={draftConfig.voiceName}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, voiceName: e.target.value }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="en-US-ChristopherNeural">en-US-ChristopherNeural (Deadpan)</option>
              <option value="en-US-GuyNeural">en-US-GuyNeural (Documentary)</option>
              <option value="en-GB-RyanNeural">en-GB-RyanNeural (Dry British)</option>
              <option value="en-US-AriaNeural">en-US-AriaNeural (Crisp Editorial)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Speech Pacing Rate
            </label>
            <select
              value={draftConfig.voiceRate}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, voiceRate: e.target.value }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="+0%">+0% (Standard)</option>
              <option value="+8%">+8% (Shorts Recommended)</option>
              <option value="+12%">+12% (Fast Commentary)</option>
            </select>
          </div>

          <div className="flex items-end md:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save Guardrails & Endpoints'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Compact App Roadmap Summary Strip */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        {(() => {
          const items = state.config.roadmapItems ?? [];
          const done = items.filter((i) => i.status === 'done').length;
          const active = items.filter((i) => i.status === 'in_progress').length;
          const planned = items.filter((i) => i.status === 'planned').length;
          const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;

          return (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-semibold text-slate-100">App Roadmap</h2>
                  <span className="font-mono text-xs text-emerald-400 tabular-nums">
                    {pct}% complete
                  </span>
                </div>
                <p className="text-xs text-slate-400 tabular-nums">
                  {done} live · {active} in progress · {planned} planned (Revenue Retrieval & Guarded Agent Funds chains)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectView('roadmap')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-emerald-500/60 hover:text-emerald-400 whitespace-nowrap shrink-0"
              >
                <span>Open Roadmap & To-Dos</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })()}
      </section>
    </div>
  );
};
