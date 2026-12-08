import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Play,
  Zap,
} from 'lucide-react';
import type {
  EngineId,
  PipelineRun,
  QualityTier,
  SocialGateStatus,
  StudioConfig,
  StudioState,
} from '../types.ts';
import { runAutomatedWorkflowStreamApi } from '../lib/api.ts';
import {
  countReferenceSignals,
  loadSavedReferenceChain,
} from '../lib/referenceChainStore.ts';
import { AgentAvatar } from './AgentAvatar.tsx';

interface WorkflowRunnerCardProps {
  config: StudioConfig;
  socialGates?: SocialGateStatus[];
  onWorkflowComplete: (state: StudioState, run: PipelineRun) => void;
  onOpenView: (view: string) => void;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
}

const QUALITY_TIERS: Array<{
  id: QualityTier;
  label: string;
  costLabel: string;
  modelNote: string;
  description: string;
}> = [
  {
    id: 'draft',
    label: 'Draft · Fast Lite',
    costLabel: '$0.00 / run (Free Tier)',
    modelNote: 'Gemini 3.1 Flash Lite',
    description: 'Fastest turnaround with low token usage for quick idea testing.',
  },
  {
    id: 'standard',
    label: 'Standard · Critic-Gated',
    costLabel: '$0.00 / run (Free Tier)',
    modelNote: 'Gemini 4 Hydrogen + Gate >= 8/10',
    description: 'Full writers-room pass + Ruthless Critic rewrite gate.',
  },
  {
    id: 'cinema',
    label: 'Cinema · Deep Polish',
    costLabel: '$0.00 Free Tier (Est. ~$0.02 on Paid)',
    modelNote: 'Gemini 4 Medium Thinking + Rich Beats',
    description: 'Deeper narrative detail and tighter scene transitions.',
  },
];

const ENGINES: Array<{ id: EngineId; label: string }> = [
  { id: 'satire-commentary', label: '01. Satire Commentary (Short)' },
  { id: 'vintage-comic', label: '02. Vintage Comic (6-Panel)' },
  { id: 'trend-jacking', label: '03. Trend-Jacking (X / Threads)' },
  { id: 'seo-directory', label: '04. SEO Directory (.md)' },
];

export const WorkflowRunnerCard: React.FC<WorkflowRunnerCardProps> = ({
  config,
  socialGates = [],
  onWorkflowComplete,
  onOpenView,
  onSaveConfig,
}) => {
  const [engineId, setEngineId] = useState<EngineId>('satire-commentary');
  const [qualityTier, setQualityTier] = useState<QualityTier>(
    config.defaultQualityTier ?? 'standard'
  );
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stepLabel, setStepLabel] = useState('');
  const [detailLabel, setDetailLabel] = useState('');
  const [lastRun, setLastRun] = useState<PipelineRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [useReferenceChain, setUseReferenceChain] = useState(true);

  const savedReference = loadSavedReferenceChain();
  const savedRefSignalCount = countReferenceSignals(savedReference);

  const selectedMeta =
    QUALITY_TIERS.find((t) => t.id === qualityTier) ?? QUALITY_TIERS[1];

  const connectedGates = socialGates.filter((g) => g.connected);
  const connectedIds = new Set(connectedGates.map((g) => g.id));
  const activeDirectCount = (['youtubeShorts', 'xTwitter', 'threads', 'tiktok', 'beehiivNewsletter'] as const).filter(
    (k) => config.socialAutoPost?.[k] && connectedIds.has(k)
  ).length;
  const connectedCmsCount = connectedGates.filter((g) => g.category === 'creator_cms').length;
  const activeConnectedCount = activeDirectCount + connectedCmsCount;
  const socialAutoActive =
    connectedGates.length > 0 && Boolean(config.socialAutoPost?.masterEnabled) && activeConnectedCount > 0;

  const handleSelectTier = (tier: QualityTier) => {
    setQualityTier(tier);
    void onSaveConfig({ defaultQualityTier: tier });
  };

  const handleRunWorkflow = async () => {
    setRunning(true);
    setError(null);
    setLastRun(null);
    setProgress(8);
    setStepLabel('Starting Autonomous Workflow');
    setDetailLabel(`Initializing ${selectedMeta.label} (${selectedMeta.costLabel})...`);

    try {
      const latestRef = loadSavedReferenceChain();
      const activeRef =
        useReferenceChain && countReferenceSignals(latestRef) > 0 ? latestRef : undefined;
      const result = await runAutomatedWorkflowStreamApi(
        {
          engineId,
          qualityTier,
          bypassDailyCap: true,
          referenceInput: activeRef,
        },
        (ev) => {
          if (typeof ev.progress === 'number') setProgress(ev.progress);
          if (ev.step) setStepLabel(ev.step);
          if (ev.detail) setDetailLabel(ev.detail);
        }
      );
      setLastRun(result.run);
      onWorkflowComplete(result.state, result.run);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Automated workflow run failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-100">
              1-Click Autonomous Workflow Runner
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Scouts live Reddit/HN trends, runs the multi-agent quality gate, and queues ready output directly in the studio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={engineId}
            disabled={running}
            onChange={(e) => setEngineId(e.target.value as EngineId)}
            className="rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            aria-label="Target engine for workflow"
          >
            {ENGINES.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={running || config.killSwitchActive}
            onClick={() => void handleRunWorkflow()}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Running ({progress}%)...</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Run Workflow Now</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Quality & Free-Tier Cost Toggles */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {QUALITY_TIERS.map((tier) => {
          const active = qualityTier === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              disabled={running}
              onClick={() => handleSelectTier(tier.id)}
              className={`rounded-md border p-3 text-left transition-colors ${
                active
                  ? 'border-emerald-500/50 bg-[#0A0E17]'
                  : 'border-slate-800 bg-[#0A0E17]/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">{tier.label}</span>
                <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                  {tier.id === 'cinema' ? '$0.00 Free' : '$0.00'}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-400">{tier.modelNote}</p>
              <p className="mt-1 text-[11px] text-slate-500">{tier.description}</p>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono tabular-nums">
            Selected Tier Cost: <span className="text-emerald-400 font-semibold">{selectedMeta.costLabel}</span>
          </span>
          {savedRefSignalCount > 0 && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useReferenceChain}
                onChange={(e) => setUseReferenceChain(e.target.checked)}
                className="rounded border-slate-700 bg-[#0A0E17] text-emerald-500 focus:ring-emerald-500"
              />
              <AgentAvatar agentId="reference-curator" size="xs" />
              <span>
                Nova Reference Chain ({savedRefSignalCount} signal
                {savedRefSignalCount === 1 ? '' : 's'})
              </span>
            </label>
          )}
        </div>
        <div className="flex items-center gap-2 font-mono">
          <span>
            Social Auto-Post:{' '}
            {connectedGates.length === 0 ? (
              <span className="text-slate-400">Off (No channels connected)</span>
            ) : socialAutoActive ? (
              <span className="text-emerald-400">
                Active ({activeConnectedCount} connected)
              </span>
            ) : (
              <span className="text-amber-400">Draft-Only Mode</span>
            )}
          </span>
          <button
            type="button"
            onClick={() => onOpenView('social-gates')}
            className="text-emerald-400 hover:text-emerald-300 underline underline-offset-2"
          >
            {connectedGates.length === 0 ? 'Connect Gates' : 'Manage Gates'}
          </button>
        </div>
      </div>

      {/* Live Progress Bar */}
      {(running || progress > 0) && (
        <div className="space-y-2 rounded-md border border-slate-800 bg-[#0A0E17] p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-100">{stepLabel || 'Working...'}</span>
            <span className="font-mono font-semibold text-emerald-400 tabular-nums">
              {progress}%
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>

          {detailLabel && <p className="text-xs text-slate-400">{detailLabel}</p>}

          {lastRun && !running && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  Finished "{lastRun.topicTitle.slice(0, 48)}" · Critic {lastRun.finalScore}/10
                  {lastRun.artifact.creativeDirection
                    ? ` · Director ${lastRun.artifact.creativeDirection.directorScore}/10 (${
                        lastRun.reviewStatus === 'approved' ? 'Auto-Approved' : 'Held for Review'
                      })`
                    : ''}{' '}
                  · {(lastRun.totalLatencyMs / 1000).toFixed(1)}s
                </span>
              </span>
              <button
                type="button"
                onClick={() =>
                  onOpenView(
                    lastRun.engineId === 'satire-commentary' || lastRun.engineId === 'vintage-comic'
                      ? 'playback-suite'
                      : lastRun.engineId
                  )
                }
                className="inline-flex items-center gap-1 font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
              >
                <span>
                  {lastRun.engineId === 'satire-commentary' || lastRun.engineId === 'vintage-comic'
                    ? 'Review in Playback Suite'
                    : 'Open Generated Output'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-md border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
    </section>
  );
};
