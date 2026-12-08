import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  EngineId,
  PipelineRun,
  StudioConfig,
  StudioState,
  TrendCandidate,
} from '../types.ts';
import {
  Engine1Preview,
  Engine2Preview,
  Engine3Preview,
  Engine4Preview,
} from './EnginePreviews.tsx';
import { SocialAutoPostControls } from './SocialAutoPostControls.tsx';
import { RunReviewGateCard } from './RunReviewGateCard.tsx';

interface EngineWorkspaceProps {
  engineId: EngineId;
  state: StudioState;
  prefillTopic: TrendCandidate | null;
  onRunPipeline: (params: {
    engineId: EngineId;
    topicTitle: string;
    topicSnippet?: string;
    sourceCommunity?: string;
    bypassDailyCap?: boolean;
  }) => Promise<PipelineRun>;
  onPromoteWinner: (params: {
    engineId: EngineId;
    hook: string;
    scriptSnippet: string;
    criticScore: number;
    notes: string;
  }) => Promise<void>;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onStateUpdate: (next: StudioState) => void;
  onOpenPlaybackSuite: () => void;
  onOpenGates?: () => void;
  onOpenGuardrails?: () => void;
}

const ENGINE_META: Record<
  EngineId,
  {
    title: string;
    subtitle: string;
    inputLabel: string;
    placeholder: string;
    presets: string[];
  }
> = {
  'satire-commentary': {
    title: 'Engine 01 · Satirical Gaming & Tech Commentary',
    subtitle:
      'Runs Angle Extractor -> Deadpan Scriptwriter (with winners.json few-shots) -> Ruthless Critic (>= 8/10 quality gate, 1 rewrite max).',
    inputLabel: 'Trending Thread or Tech Drama Topic',
    placeholder: 'e.g. NVIDIA announces $1,999 RTX GPU requiring a nuclear power plant',
    presets: [
      'GTA 6 trailer physics breakdown sparks 40-page forum debate on puddle reflections',
      'GPU maker charges $1,599 for 12GB VRAM while marketing AI frame interpolation',
      'Live-service game shuts down servers 14 days after selling $100 deluxe edition',
    ],
  },
  'vintage-comic': {
    title: 'Engine 02 · Vintage Comic-Book Weird History & Science',
    subtitle:
      'Turns historical rivalries, dark etymologies, and strange evolutionary quirks into 60-second scripts and 6 halftone comic panels.',
    inputLabel: 'Historical Rivalry, Evolution Fact, or Dark Etymology',
    placeholder: 'e.g. Thomas Edison vs Nikola Tesla and the 1890s War of the Currents',
    presets: [
      'The 1890s War of the Currents: Tesla vs Edison pettiness escalated to public spectacles',
      'How ancient humans bred aggressive wild Aurochs into modern dairy cattle',
      'The 1904 Olympic Marathon in St. Louis where runners were chased by wild dogs and given rat poison',
    ],
  },
  'trend-jacking': {
    title: 'Engine 03 · Autonomous Trend-Jacking Commentary Bot',
    subtitle:
      'Generates 4 punchy sub-230-char takes and passes them through an Anti-Slop Critic to filter generic replies before funneling to Beehiiv.',
    inputLabel: 'Breaking Tech / Startup / Gaming Spike',
    placeholder: 'e.g. Another startup raises $20M to build an AI calendar wrapper',
    presets: [
      'Open-source local LLM runs on a Mac Mini and beats a $200/mo enterprise SaaS',
      'Major cloud provider rebrands outage as "unscheduled resilience verification"',
      'Game studio lays off QA team then wonders why Day-1 patch is 95 GB',
    ],
  },
  'seo-directory': {
    title: 'Engine 04 · Programmatic Niche Comparison Directories',
    subtitle:
      'Compiles buyer-intent specs, pricing, pros/cons, and affiliate link matrices into Astro/Hugo Markdown ready for Cloudflare Pages.',
    inputLabel: 'High-Intent Buyer Search Query',
    placeholder: 'e.g. Best budget GPUs for GTA 6 under $400',
    presets: [
      'Best budget GPUs for GTA 6 and 1440p gaming under $450',
      'Best open-source AI coding tools for solo founders on $0 budget',
      'Best creator USB and XLR microphones for deadpan voiceover Shorts',
    ],
  },
};

export const EngineWorkspace: React.FC<EngineWorkspaceProps> = ({
  engineId,
  state,
  prefillTopic,
  onRunPipeline,
  onPromoteWinner,
  onSaveConfig,
  onStateUpdate,
  onOpenPlaybackSuite,
  onOpenGates,
  onOpenGuardrails,
}) => {
  const meta = ENGINE_META[engineId];
  const engineRuns = state.runs.filter((r) => r.engineId === engineId);

  const [topicTitle, setTopicTitle] = useState(
    prefillTopic?.title ?? meta.presets[0]
  );
  const [topicSnippet, setTopicSnippet] = useState(prefillTopic?.snippet ?? '');
  const [sourceCommunity, setSourceCommunity] = useState(
    prefillTopic?.community ?? 'Manual Prompt'
  );
  const [bypassDailyCap, setBypassDailyCap] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    engineRuns[0]?.id ?? null
  );

  useEffect(() => {
    if (prefillTopic) {
      setTopicTitle(prefillTopic.title);
      setTopicSnippet(prefillTopic.snippet);
      setSourceCommunity(prefillTopic.community);
    } else {
      setTopicTitle(ENGINE_META[engineId].presets[0]);
      setTopicSnippet('');
      setSourceCommunity('Manual Prompt');
    }
    setError(null);
  }, [engineId, prefillTopic]);

  useEffect(() => {
    const latest = state.runs.find((r) => r.engineId === engineId);
    if (latest && !state.runs.some((r) => r.id === selectedRunId && r.engineId === engineId)) {
      setSelectedRunId(latest.id);
    }
  }, [engineId, state.runs, selectedRunId]);

  const activeRun =
    engineRuns.find((r) => r.id === selectedRunId) ?? engineRuns[0] ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const created = await onRunPipeline({
        engineId,
        topicTitle: topicTitle.trim(),
        topicSnippet: topicSnippet.trim() || undefined,
        sourceCommunity,
        bypassDailyCap,
      });
      setSelectedRunId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pipeline run failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-400">
          Live Gemini 4 Hydrogen Execution · Quality-Gated Multi-Agent Loop
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
          {meta.title}
        </h1>
        <p className="mt-1 text-sm text-slate-400">{meta.subtitle}</p>
      </div>

      {/* Topic Input & Pipeline Trigger Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label className="block text-xs font-medium text-slate-300">
              {meta.inputLabel}
            </label>
            <input
              type="text"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder={meta.placeholder}
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={running || !topicTitle.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Running Agents...</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                <span>Run Agent Pipeline</span>
              </>
            )}
          </button>
        </div>

        {/* Optional Context Snippet + Presets */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <label className="block text-xs text-slate-400">
              Thread Context / Additional Notes (optional)
            </label>
            <input
              type="text"
              value={topicSnippet}
              onChange={(e) => setTopicSnippet(e.target.value)}
              placeholder="Paste thread summary or specific details to anchor the angle..."
              className="mt-1 w-full rounded-md border border-slate-800 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-col justify-end lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bypassDailyCap}
                  onChange={(e) => setBypassDailyCap(e.target.checked)}
                  className="rounded border-slate-700 bg-[#0A0E17] text-emerald-500 focus:ring-emerald-500"
                />
                <span>Studio Test Override (bypass {state.config.dailyPostCap}/day cap)</span>
              </label>
              <span className="font-mono text-xs text-slate-500">
                Source: {sourceCommunity}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            <span>Quick Topics:</span>
          </span>
          {meta.presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setTopicTitle(preset);
                setTopicSnippet('');
                setSourceCommunity('Curated Seed');
              }}
              className="max-w-xs truncate rounded-md border border-slate-800 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 hover:text-white transition-colors"
            >
              {preset}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-950/30 p-4 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-semibold text-red-100">Execution Blocked or Failed</p>
            <p className="mt-0.5 text-red-300/90">{error}</p>
          </div>
        </div>
      )}

      {/* Multi-Agent Execution Trace */}
      {running ? (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center gap-3 text-sm font-medium text-slate-200">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            <span>
              Executing sequential Gemini 4 Hydrogen agents & quality gate for "{topicTitle}"...
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            This runs real multi-step inference (and an automatic rewrite loop if the Critic scores
            below 8/10).
          </p>
        </div>
      ) : activeRun ? (
        <div className="space-y-6">
          {/* Trace Bar */}
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-200">Execution Trace</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  Total Latency: {activeRun.totalLatencyMs.toLocaleString()} ms
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-mono text-slate-400">
                  hash {activeRun.topicHash}
                </span>
              </div>

              {engineRuns.length > 1 && (
                <select
                  value={activeRun.id}
                  onChange={(e) => setSelectedRunId(e.target.value)}
                  className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  {engineRuns.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.createdAt.slice(11, 19)} UTC · {r.topicTitle.slice(0, 42)} ({r.status})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {activeRun.agentSteps.map((step, i) => (
                <div
                  key={`${step.agentName}-${i}`}
                  className="rounded-md border border-slate-800 bg-[#0A0E17] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 truncate">
                      {step.agentName}
                    </span>
                    {step.status === 'aborted' ? (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                    ) : step.status === 'rewrite_triggered' ? (
                      <Clock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400 line-clamp-2">{step.summary}</p>
                  <p className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums">
                    {step.model} · {step.latencyMs.toLocaleString()} ms
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Social Toggles & Playback Suite Action */}
          <div className="space-y-4">
            {(activeRun.engineId === 'satire-commentary' ||
              activeRun.engineId === 'vintage-comic') && (
              <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-300">
                  Want to scrub scenes, test 16:9 vs 9:16, or export a `.webm` draft before publishing?
                </p>
                <button
                  type="button"
                  onClick={onOpenPlaybackSuite}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>Open in Video Playback Suite</span>
                </button>
              </div>
            )}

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
              onOpenGates={onOpenGates}
            />
          </div>

          <RunReviewGateCard
            run={activeRun}
            config={state.config}
            socialGates={state.socialGates}
            history={state.history}
            onStateUpdate={onStateUpdate}
            onOpenGates={onOpenGates}
            onOpenGuardrails={onOpenGuardrails}
          />

          {/* Engine-Specific Preview */}
          {activeRun.artifact.kind === 'satire-commentary' && (
            <Engine1Preview
              run={activeRun}
              artifact={activeRun.artifact}
              onPromoteWinner={onPromoteWinner}
            />
          )}
          {activeRun.artifact.kind === 'vintage-comic' && (
            <Engine2Preview artifact={activeRun.artifact} />
          )}
          {activeRun.artifact.kind === 'trend-jacking' && (
            <Engine3Preview
              run={activeRun}
              artifact={activeRun.artifact}
              onPromoteWinner={onPromoteWinner}
            />
          )}
          {activeRun.artifact.kind === 'seo-directory' && (
            <Engine4Preview artifact={activeRun.artifact} />
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-800 bg-[#111827]/50 p-10 text-center">
          <p className="text-sm font-medium text-slate-300">
            Ready to test {meta.title.split('·')[1]?.trim() ?? 'this engine'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            We've preloaded a sample topic above—run the pipeline now or dispatch a live thread
            from Trend Scout.
          </p>
          <button
            type="button"
            onClick={() => void handleSubmit({ preventDefault: () => {} } as React.FormEvent)}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Sample Topic Now</span>
          </button>
        </div>
      )}
    </div>
  );
};
