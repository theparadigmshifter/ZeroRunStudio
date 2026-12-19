import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Cpu,
  Disc3,
  Film,
  Loader2,
  Map,
  Pencil,
  Play,
  Radio,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  CampaignReferenceInput,
  EngineId,
  PipelineRun,
  QualityTier,
  RevenueEngineDefinition,
  StudioConfig,
  StudioState,
  TrendCandidate,
  VibeCheckpoint,
  VibeMasterParams,
} from '../types.ts';
import { resolveStudioEngine } from '../lib/engineRegistry.ts';
import { resolveRoadmapClientId } from '../lib/roadmapClients.ts';
import { ClientRoadmapPanel } from './ClientRoadmapPanel.tsx';
import {
  LazyJucePluginKitPanel,
  LazyParadigmShifterChainPanel,
  LazyVibeSelecthaLivePanel,
  ModuleLoadingFallback,
} from '../modules/lazyModules.tsx';
import type { StudioModuleFlags, StudioModuleId } from '../modules/moduleRegistry.ts';
import { DEFAULT_VIBE_MASTER_PARAMS } from '../lib/vibeSelectha/playbook.ts';
import {
  deleteMusicOutreachFromCloud,
  deleteMusicReleaseFromCloud,
  deleteVibeCheckpointFromCloud,
  loadMusicDistributionFromCloud,
  loadVibeCheckpointsFromCloud,
  syncMusicOutreachToCloud,
  syncMusicReleaseToCloud,
  syncVibeCheckpointToCloud,
} from '../lib/firebaseSync.ts';
import { EngineIcon } from './EngineIcon.tsx';
import {
  Engine1Preview,
  Engine2Preview,
  Engine3Preview,
  Engine4Preview,
} from './EnginePreviews.tsx';
import { SocialAutoPostControls } from './SocialAutoPostControls.tsx';
import { RunReviewGateCard } from './RunReviewGateCard.tsx';
import { AgentAvatar } from './AgentAvatar.tsx';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';
import { EditableAgentStepInspector } from './EditableAgentStepInspector.tsx';
import { PostRunVideoReviewPlayer } from './PostRunVideoReviewPlayer.tsx';
import { ReferenceInputChainCard } from './ReferenceInputChainCard.tsx';
import { resolveAgentProfile } from '../lib/agentCrew.ts';
import { runEnginePipelineStreamApi, updateRunLifecycleApi } from '../lib/api.ts';
import {
  DEFAULT_IDEA_MODEL_ID,
  IDEA_MODEL_OPTIONS,
  type IdeaModelOptionId,
} from '../lib/ideaModels.ts';
import {
  countReferenceSignals,
  loadSavedReferenceChain,
  saveReferenceChain,
  summarizeReferenceBriefForPrompt,
} from '../lib/referenceChainStore.ts';
import {
  estimateProductionRunMetrics,
  isConfigPaidWalletMode,
  loadSavedProductionDial,
  qualityTierFromDial,
  saveProductionDial,
  subscribeProductionDial,
} from '../lib/productionDial.ts';
import { ProductionPowerBar } from './ProductionPowerBar.tsx';
import { useProcessEta } from '../lib/processEta.ts';

interface EngineWorkspaceProps {
  engineId: EngineId;
  state: StudioState;
  ownerUid?: string | null;
  prefillTopic: TrendCandidate | null;
  onRunPipeline: (params: {
    engineId: EngineId;
    topicTitle: string;
    topicSnippet?: string;
    sourceCommunity?: string;
    bypassDailyCap?: boolean;
    qualityTier?: QualityTier;
    productionDial?: number;
    referenceInput?: CampaignReferenceInput;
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
  onOpenCastingRoom?: () => void;
  onEditEngine?: (engine: RevenueEngineDefinition) => void;
  onOpenMainRoadmapForClient?: (clientId: string) => void;
  moduleFlags?: StudioModuleFlags;
  onEnableModule?: (id: StudioModuleId) => void;
}

export const EngineWorkspace: React.FC<EngineWorkspaceProps> = ({
  engineId,
  state,
  ownerUid = null,
  prefillTopic,
  onRunPipeline,
  onPromoteWinner,
  onSaveConfig,
  onStateUpdate,
  onOpenPlaybackSuite,
  onOpenGates,
  onOpenGuardrails,
  onOpenCastingRoom,
  onEditEngine,
  onOpenMainRoadmapForClient,
  moduleFlags,
  onEnableModule,
}) => {
  const isParadigmShifter = engineId === 'paradigm-shifter-dnb';
  const isSonicArchitects = engineId === 'sonic-architects';

  const [musicTab, setMusicTab] = useState<'chain' | 'content' | 'roadmap'>('chain');
  const [sonicTab, setSonicTab] = useState<'vibe-live' | 'juce-kit' | 'content' | 'roadmap'>('vibe-live');
  const [customClientTab, setCustomClientTab] = useState<'content' | 'roadmap'>('content');
  const [vibeMasterParams, setVibeMasterParams] = useState<VibeMasterParams>(
    DEFAULT_VIBE_MASTER_PARAMS
  );
  const [vibeCheckpoints, setVibeCheckpoints] = useState<VibeCheckpoint[]>([]);

  useEffect(() => {
    if (prefillTopic) {
      if (isParadigmShifter) setMusicTab('content');
      if (isSonicArchitects) setSonicTab('content');
      setCustomClientTab('content');
    } else {
      if (isParadigmShifter) setMusicTab('chain');
      if (isSonicArchitects) setSonicTab('vibe-live');
      setCustomClientTab('content');
    }
  }, [engineId, prefillTopic, isParadigmShifter, isSonicArchitects]);

  useEffect(() => {
    if (!isSonicArchitects) return;
    let active = true;
    const loadCheckpoints = async () => {
      try {
        const resp = await fetch('/api/vibe/checkpoints');
        const localData = resp.ok
          ? ((await resp.json()) as { checkpoints?: VibeCheckpoint[] }).checkpoints ?? []
          : [];
        let merged = localData;
        if (ownerUid) {
          const cloudData = await loadVibeCheckpointsFromCloud(ownerUid).catch(() => []);
          if (cloudData.length > 0) {
            merged = cloudData;
          } else if (localData.length > 0) {
            await Promise.all(
              localData.map((cp) => syncVibeCheckpointToCloud(ownerUid, cp).catch(() => {}))
            );
          }
        }
        if (active) {
          setVibeCheckpoints(merged);
        }
      } catch {
        // Ignore checkpoint load failure
      }
    };
    void loadCheckpoints();
    return () => {
      active = false;
    };
  }, [isSonicArchitects, ownerUid]);

  const handleSaveVibeCheckpoint = async (cp: VibeCheckpoint) => {
    const next = [cp, ...vibeCheckpoints];
    setVibeCheckpoints(next);
    await fetch('/api/vibe/checkpoints', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkpoints: next }),
    }).catch(() => {});
    if (ownerUid) {
      void syncVibeCheckpointToCloud(ownerUid, cp).catch(() => {});
    }
  };

  const handleDeleteVibeCheckpoint = async (id: string) => {
    const next = vibeCheckpoints.filter((c) => c.id !== id);
    setVibeCheckpoints(next);
    await fetch('/api/vibe/checkpoints', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkpoints: next }),
    }).catch(() => {});
    if (ownerUid) {
      void deleteVibeCheckpointFromCloud(ownerUid, id).catch(() => {});
    }
  };

  const engineDef = resolveStudioEngine(engineId, state.config);
  const isOtherClientEngine = !engineDef.isBuiltIn && !isParadigmShifter && !isSonicArchitects;
  const clientRoadmapCount = (state.config.roadmapItems ?? []).filter(
    (item) => resolveRoadmapClientId(item) === engineId
  ).length;
  const meta = {
    title: `Engine ${engineDef.code} · ${engineDef.name}`,
    subtitle: engineDef.summary,
    inputLabel: engineDef.inputLabel,
    placeholder: engineDef.placeholder,
    presets:
      engineDef.presets.length > 0
        ? engineDef.presets
        : [`Breaking story in ${engineDef.name}`],
  };
  const engineRuns = state.runs.filter((r) => r.engineId === engineId && !r.trashedAt);
  const activeHiredForEngine = (state.config.hiredAgents ?? []).filter(
    (a) => a.active && a.engines.includes(engineId)
  );

  const [topicTitle, setTopicTitle] = useState(
    prefillTopic?.title ?? meta.presets[0]
  );
  const [topicSnippet, setTopicSnippet] = useState(prefillTopic?.snippet ?? '');
  const [sourceCommunity, setSourceCommunity] = useState(
    prefillTopic?.community ?? 'Manual Prompt'
  );
  const [bypassDailyCap, setBypassDailyCap] = useState(true);
  const [productionDial, setProductionDial] = useState<number>(() =>
    loadSavedProductionDial(state.config.defaultQualityTier)
  );
  const qualityTier: QualityTier = qualityTierFromDial(productionDial);
  const isPaidWallet = isConfigPaidWalletMode(state.config);
  const dialMetrics = estimateProductionRunMetrics(productionDial, isPaidWallet);
  const [ideaModelId, setIdeaModelId] = useState<IdeaModelOptionId>(DEFAULT_IDEA_MODEL_ID);
  const [referenceInput, setReferenceInput] = useState<CampaignReferenceInput>(() =>
    loadSavedReferenceChain()
  );
  const [running, setRunning] = useState(false);
  const [liveProgress, setLiveProgress] = useState(0);
  const [liveStep, setLiveStep] = useState('');
  const [liveDetail, setLiveDetail] = useState('');
  const [liveLog, setLiveLog] = useState<Array<{ time: string; step: string; detail: string; progress: number }>>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const pipelineEta = useProcessEta(
    running,
    Math.max(12000, dialMetrics.calls * 3500 + (countReferenceSignals(referenceInput) > 0 ? 3500 : 0)),
    liveProgress
  );
  const [confirmDeleteRunId, setConfirmDeleteRunId] = useState<string | null>(null);
  const [deletingRunId, setDeletingRunId] = useState<string | null>(null);
  const [justCompletedRunId, setJustCompletedRunId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'active' | 'start'>('active');
  const [error, setError] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    engineRuns[0]?.id ?? null
  );
  const [selectedStepIdx, setSelectedStepIdx] = useState<number | null>(null);
  const topFormRef = useRef<HTMLFormElement | null>(null);
  const traceSectionRef = useRef<HTMLDivElement | null>(null);

  const handleReferenceChange = (next: CampaignReferenceInput) => {
    setReferenceInput(next);
    saveReferenceChain(next);
  };

  useEffect(() => {
    return subscribeProductionDial((next) => setProductionDial(next));
  }, []);

  const handleDialChange = (nextDial: number) => {
    const saved = saveProductionDial(nextDial);
    setProductionDial(saved);
  };

  useEffect(() => {
    if (!running) return;
    setElapsedSec(0);
    const interval = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [running]);

  useEffect(() => {
    if (prefillTopic) {
      setTopicTitle(prefillTopic.title);
      setTopicSnippet(prefillTopic.snippet);
      setSourceCommunity(prefillTopic.community);
      setViewMode('start');
    } else {
      setTopicTitle(meta.presets[0] ?? '');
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
    viewMode === 'start'
      ? null
      : engineRuns.find((r) => r.id === selectedRunId) ?? engineRuns[0] ?? null;

  useEffect(() => {
    setSelectedStepIdx(null);
  }, [activeRun?.id]);

  const inspectedStep =
    activeRun && selectedStepIdx !== null
      ? activeRun.agentSteps[selectedStepIdx] ?? null
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    setRunning(true);
    setViewMode('active');
    setError(null);
    setJustCompletedRunId(null);
    setLiveProgress(8);
    setLiveStep('Dispatching Studio Crew');
    setLiveDetail(`Preparing brief for "${topicTitle.trim().slice(0, 72)}"...`);
    setLiveLog([
      {
        time: new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        step: 'Studio Room Opened',
        detail: `Engine: ${engineId} · Craft: ${dialMetrics.stop.label} (${productionDial}/100 · ${dialMetrics.costDisplay})`,
        progress: 8,
      },
    ]);
    try {
      const hasRefs = countReferenceSignals(referenceInput) > 0;
      const streamed = await runEnginePipelineStreamApi(
        {
          engineId,
          topicTitle: topicTitle.trim(),
          topicSnippet: topicSnippet.trim() || undefined,
          sourceCommunity,
          bypassDailyCap,
          qualityTier,
          productionDial,
          referenceInput: hasRefs ? referenceInput : undefined,
        },
        (evt) => {
          setLiveProgress(evt.progress ?? 0);
          if (evt.step) setLiveStep(evt.step);
          if (evt.detail) setLiveDetail(evt.detail);
          if (evt.step) {
            const stamp = new Date().toLocaleTimeString([], {
              hour12: false,
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            setLiveLog((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.step === evt.step && last.detail === (evt.detail ?? '')) {
                return prev;
              }
              return [
                ...prev,
                {
                  time: stamp,
                  step: evt.step ?? 'Agent Update',
                  detail: evt.detail ?? '',
                  progress: evt.progress ?? 0,
                },
              ];
            });
          }
        }
      );
      onStateUpdate(streamed.state);
      setSelectedRunId(streamed.run.id);
      setJustCompletedRunId(streamed.run.id);
    } catch (err) {
      // Fallback to non-streaming callback if SSE fails before starting
      const msg = err instanceof Error ? err.message : 'Pipeline run failed.';
      if (msg.includes('Streaming pipeline failed to start')) {
        try {
          const hasRefs = countReferenceSignals(referenceInput) > 0;
          const created = await onRunPipeline({
            engineId,
            topicTitle: topicTitle.trim(),
            topicSnippet: topicSnippet.trim() || undefined,
            sourceCommunity,
            bypassDailyCap,
            qualityTier,
            productionDial,
            referenceInput: hasRefs ? referenceInput : undefined,
          });
          setSelectedRunId(created.id);
          setJustCompletedRunId(created.id);
        } catch (fallbackErr) {
          setError(fallbackErr instanceof Error ? fallbackErr.message : 'Pipeline run failed.');
        }
      } else {
        setError(msg);
      }
    } finally {
      setRunning(false);
    }
  };

  const handleGoBackToStart = () => {
    setViewMode('start');
    setJustCompletedRunId(null);
    topFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const expectedStages = (() => {
    const hasRefs = countReferenceSignals(referenceInput) > 0;
    const arch = engineDef.baseArchetype;
    const base =
      arch === 'satire-commentary'
        ? [
            { label: 'Angle Extractor (Pip)', minPct: 45 },
            { label: 'Writers Room Scriptwriter (Bram)', minPct: 58 },
            { label: 'Ruthless Critic Gate (Vex)', minPct: 72 },
            { label: 'Pro Scriptwriter Polish (Margo)', minPct: 82 },
            { label: 'Creative Director (Kuro)', minPct: 89 },
            { label: 'Metadata & Affiliate Packager (Zed)', minPct: 95 },
          ]
        : arch === 'vintage-comic'
          ? [
              { label: 'Archivist & Research (Barnaby)', minPct: 50 },
              { label: '6-Panel Storyboarder (Inky)', minPct: 68 },
              { label: 'Pro Scriptwriter Polish (Margo)', minPct: 82 },
              { label: 'Creative Director (Kuro)', minPct: 90 },
              { label: 'Final Panel Packager', minPct: 96 },
            ]
          : arch === 'trend-jacking'
            ? [
                { label: 'Spike Extractor & 4 Takes (Dash)', minPct: 55 },
                { label: 'Anti-Slop Critic Gate (Sarge)', minPct: 72 },
                { label: 'Pro Scriptwriter Polish (Margo)', minPct: 84 },
                { label: 'Creative Director (Kuro)', minPct: 92 },
              ]
            : [
                { label: 'Directory Architect & Spec Matrix (Ada)', minPct: 58 },
                { label: 'Pro Scriptwriter Polish (Margo)', minPct: 78 },
                { label: 'Creative Director (Kuro)', minPct: 90 },
              ];
    return hasRefs
      ? [{ label: 'Reference Input Chain (Nova)', minPct: 35 }, ...base]
      : base;
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-400">
            <span style={{ color: engineDef.accentColor || '#10b981' }}>
              <EngineIcon iconKey={engineDef.iconKey} className="h-3.5 w-3.5 inline" />
            </span>
            <span>{engineDef.niche}</span>
            {engineDef.topicsCovered.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {engineDef.topicsCovered.join(' / ')}
                </span>
              </>
            )}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            {meta.title}
          </h1>
          <p className="mt-1 text-sm text-slate-400">{meta.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onEditEngine && (
            <button
              type="button"
              onClick={() => onEditEngine(engineDef)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
            >
              <Pencil className="h-3.5 w-3.5 text-slate-400" />
              <span>Edit Engine</span>
            </button>
          )}
          {onOpenCastingRoom && (
            <button
              type="button"
              onClick={onOpenCastingRoom}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                {activeHiredForEngine.length > 0
                  ? `${activeHiredForEngine.length} Hired Specialist${activeHiredForEngine.length > 1 ? 's' : ''} On-Duty · Recruit`
                  : 'Recruit Specialist for Room'}
              </span>
            </button>
          )}
        </div>
      </div>

      {isParadigmShifter && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setMusicTab('chain')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              musicTab === 'chain'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Disc3 className="h-3.5 w-3.5" />
            <span>Distribution &amp; Placement Chain</span>
          </button>
          <button
            type="button"
            onClick={() => setMusicTab('content')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              musicTab === 'content'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Content &amp; Campaign Engine</span>
          </button>
          <button
            type="button"
            onClick={() => setMusicTab('roadmap')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              musicTab === 'roadmap'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Map className="h-3.5 w-3.5" />
            <span>Client Roadmap ({clientRoadmapCount})</span>
          </button>
        </div>
      )}

      {isSonicArchitects && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setSonicTab('vibe-live')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              sonicTab === 'vibe-live'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-[#3cff6e]'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Vibe Selectha Live</span>
          </button>
          <button
            type="button"
            onClick={() => setSonicTab('juce-kit')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              sonicTab === 'juce-kit'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-[#3cff6e]'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>JUCE VST3/AU Plugin Kit</span>
          </button>
          <button
            type="button"
            onClick={() => setSonicTab('content')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              sonicTab === 'content'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-[#3cff6e]'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Marketing &amp; Beta Engine</span>
          </button>
          <button
            type="button"
            onClick={() => setSonicTab('roadmap')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              sonicTab === 'roadmap'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-[#3cff6e]'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Map className="h-3.5 w-3.5" />
            <span>Client Roadmap ({clientRoadmapCount})</span>
          </button>
        </div>
      )}

      {isOtherClientEngine && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setCustomClientTab('content')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              customClientTab === 'content'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Content &amp; Campaign Engine</span>
          </button>
          <button
            type="button"
            onClick={() => setCustomClientTab('roadmap')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              customClientTab === 'roadmap'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Map className="h-3.5 w-3.5" />
            <span>Client Roadmap ({clientRoadmapCount})</span>
          </button>
        </div>
      )}

      {isParadigmShifter && musicTab === 'chain' ? (
        moduleFlags && !moduleFlags.paradigmShifterDnb ? (
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-200">
              ParadigmShifter DnB Label Chain module is currently disabled.
            </p>
            <p className="text-xs text-slate-400">
              Isolated under <code className="font-mono text-slate-300">src/modules/</code> to keep core navigation lean.
            </p>
            {onEnableModule && (
              <button
                type="button"
                onClick={() => onEnableModule('paradigmShifterDnb')}
                className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Enable ParadigmShifter DnB Module
              </button>
            )}
          </div>
        ) : (
          <Suspense fallback={<ModuleLoadingFallback label="Loading ParadigmShifter DnB Label Chain…" />}>
            <LazyParadigmShifterChainPanel
              ownerUid={ownerUid}
              onLoadCloudMusicState={
                ownerUid ? () => loadMusicDistributionFromCloud(ownerUid) : undefined
              }
              onSyncReleaseCloud={
                ownerUid ? (rel) => syncMusicReleaseToCloud(ownerUid, rel) : undefined
              }
              onDeleteReleaseCloud={
                ownerUid ? (id) => deleteMusicReleaseFromCloud(ownerUid, id) : undefined
              }
              onSyncOutreachCloud={
                ownerUid ? (target) => syncMusicOutreachToCloud(ownerUid, target) : undefined
              }
              onDeleteOutreachCloud={
                ownerUid ? (id) => deleteMusicOutreachFromCloud(ownerUid, id) : undefined
              }
              onSendHookToContentEngine={(title, snippet) => {
                setTopicTitle(title);
                setTopicSnippet(snippet);
                setSourceCommunity('Paradigm Shifter Release Pack');
                setViewMode('start');
                setMusicTab('content');
              }}
            />
          </Suspense>
        )
      ) : (isParadigmShifter && musicTab === 'roadmap') ||
        (isSonicArchitects && sonicTab === 'roadmap') ||
        (isOtherClientEngine && customClientTab === 'roadmap') ? (
        <ClientRoadmapPanel
          engine={engineDef}
          config={state.config}
          onSaveConfig={onSaveConfig}
          onOpenMasterRoadmap={onOpenMainRoadmapForClient}
        />
      ) : isSonicArchitects && sonicTab === 'vibe-live' ? (
        moduleFlags && !moduleFlags.vibeSelectha ? (
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-200">
              VibeSelectha / JUCE DSP Lab module is currently disabled.
            </p>
            <p className="text-xs text-slate-400">
              Isolated under <code className="font-mono text-slate-300">src/modules/</code> to keep core navigation lean.
            </p>
            {onEnableModule && (
              <button
                type="button"
                onClick={() => onEnableModule('vibeSelectha')}
                className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Enable VibeSelectha / JUCE Module
              </button>
            )}
          </div>
        ) : (
          <Suspense fallback={<ModuleLoadingFallback label="Loading VibeSelectha Live Synth…" />}>
            <LazyVibeSelecthaLivePanel
              masterParams={vibeMasterParams}
              onChangeMasterParams={setVibeMasterParams}
              checkpoints={vibeCheckpoints}
              onSaveCheckpoint={handleSaveVibeCheckpoint}
              onDeleteCheckpoint={handleDeleteVibeCheckpoint}
              onJumpToJuceKit={() => setSonicTab('juce-kit')}
              onSendMarketingAngle={(title, snippet) => {
                setTopicTitle(title);
                setTopicSnippet(snippet);
                setSourceCommunity('Vibe Selectha Live Session');
                setViewMode('start');
                setSonicTab('content');
              }}
            />
          </Suspense>
        )
      ) : isSonicArchitects && sonicTab === 'juce-kit' ? (
        moduleFlags && !moduleFlags.vibeSelectha ? (
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-200">
              VibeSelectha / JUCE DSP Lab module is currently disabled.
            </p>
            {onEnableModule && (
              <button
                type="button"
                onClick={() => onEnableModule('vibeSelectha')}
                className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Enable VibeSelectha / JUCE Module
              </button>
            )}
          </div>
        ) : (
          <Suspense fallback={<ModuleLoadingFallback label="Loading JUCE C++ Plugin Kit…" />}>
            <LazyJucePluginKitPanel
              masterParams={vibeMasterParams}
              checkpoints={vibeCheckpoints}
            />
          </Suspense>
        )
      ) : (
        <>
      {activeHiredForEngine.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-950/15 px-3.5 py-2 text-xs">
          <span className="text-emerald-300">
            <strong>On-Duty Hired Crew in this Room:</strong>{' '}
            {activeHiredForEngine.map((a) => `${a.fullName} (${a.title})`).join(' · ')}
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            Auto-injected into agent prompts
          </span>
        </div>
      )}

      {/* Topic Input & Pipeline Trigger Form */}
      <form
        ref={topFormRef}
        onSubmit={handleSubmit}
        className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-300">
                {meta.inputLabel}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={ideaModelId}
                  onChange={(e) => setIdeaModelId(e.target.value as IdeaModelOptionId)}
                  aria-label="Idea generator model"
                  className="rounded border border-slate-700 bg-[#0A0E17] px-2 py-0.5 font-mono text-[11px] text-slate-300 focus:border-emerald-500 focus:outline-none"
                >
                  {IDEA_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      Idea Model: {opt.shortLabel}
                    </option>
                  ))}
                </select>
                <FieldIdeaButton
                  fieldType="topic"
                  label="Auto-Generate Topic"
                  currentValue={topicTitle}
                  context={`Engine: ${meta.title}\nContext: ${topicSnippet}`}
                  engineId={engineId}
                  modelOptionId={ideaModelId}
                  onModelChange={setIdeaModelId}
                  referenceBrief={summarizeReferenceBriefForPrompt(referenceInput)}
                  onApply={(text) => {
                    setTopicTitle(text);
                    setSourceCommunity('Studio Idea Desk');
                  }}
                />
              </div>
            </div>
            <input
              type="text"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder={meta.placeholder}
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={running || !topicTitle.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="tabular-nums">
                    Running {liveProgress}% · {pipelineEta.compactEta}
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>Run Agent Pipeline</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Production Chain Quality Dial ("Make a Turd" -> "HER Golden Goose") + $0 Max / Max Wallet */}
        <ProductionPowerBar
          compact
          config={state.config}
          dial={productionDial}
          disabled={running}
          onDialChange={(nextDial) => handleDialChange(nextDial)}
          onSaveConfig={onSaveConfig}
        />

        {/* Optional Context Snippet + Presets */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-slate-400">
                Thread Context / Additional Notes (optional)
              </label>
              <div className="flex items-center gap-1.5">
                {topicSnippet.trim().length > 0 && (
                  <AiRewriteButton
                    compact
                    currentText={topicSnippet}
                    fieldLabel="Thread Context / Angle Notes"
                    context={`Topic: ${topicTitle}\nEngine: ${meta.title}`}
                    engineId={engineId}
                    defaultModelId={ideaModelId}
                    onApply={(text) => setTopicSnippet(text)}
                    onStateUpdate={onStateUpdate}
                  />
                )}
                <FieldIdeaButton
                  fieldType="context"
                  label="Generate Angle Notes"
                  currentValue={topicSnippet}
                  context={`Topic: ${topicTitle}\nEngine: ${meta.title}`}
                  engineId={engineId}
                  modelOptionId={ideaModelId}
                  onModelChange={setIdeaModelId}
                  referenceBrief={summarizeReferenceBriefForPrompt(referenceInput)}
                  onApply={(text) => setTopicSnippet(text)}
                />
              </div>
            </div>
            <input
              type="text"
              value={topicSnippet}
              onChange={(e) => setTopicSnippet(e.target.value)}
              placeholder="Paste thread summary or specific details to anchor the angle..."
              className="w-full rounded-md border border-slate-800 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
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

        {/* Sub-Agent 0: Reference Input Chain (User Inspiration Materials -> Writers & Creative Director) */}
        <ReferenceInputChainCard
          value={referenceInput}
          onChange={handleReferenceChange}
          engineId={engineId}
          ideaModelId={ideaModelId}
          onIdeaModelChange={setIdeaModelId}
        />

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

      {/* Live Multi-Agent Progress Console OR Completed Production Stage */}
      {running ? (() => {
        const activeAgentProfile = resolveAgentProfile(liveStep, liveDetail);
        return (
          <div className="rounded-lg border border-emerald-500/40 bg-[#111827] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <AgentAvatar agentId={activeAgentProfile.id} size="md" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-emerald-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    <span>LIVE AGENT PIPELINE · {liveProgress}%</span>
                    <span className="text-slate-600">·</span>
                    <span className="tabular-nums text-cyan-300">ETA {pipelineEta.etaLabel}</span>
                    <span className="text-slate-600">·</span>
                    <span className="tabular-nums text-slate-400">Elapsed {elapsedSec}s</span>
                  </div>
                  <h3 className="mt-0.5 text-sm font-bold text-slate-100">
                    {liveStep || 'Executing Studio Agents...'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-300">
                    {liveDetail || `Running multi-step Gemini inference for "${topicTitle}"...`}
                  </p>
                </div>
              </div>

              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                {dialMetrics.stop.label} ({productionDial}/100) · {isPaidWallet ? dialMetrics.costDisplay : '$0.00 Free'}
              </span>
            </div>

            {/* Real Progress Bar */}
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${Math.max(8, Math.min(100, liveProgress))}%` }}
              />
            </div>

            {/* Live Ordered Agent Stage Checklist */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {expectedStages.map((stage, idx) => {
                const prevMin = idx === 0 ? 10 : expectedStages[idx - 1].minPct;
                const isDone = liveProgress >= stage.minPct + 5;
                const isActive = !isDone && liveProgress >= prevMin;
                return (
                  <div
                    key={stage.label}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs transition-colors ${
                      isDone
                        ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-200'
                        : isActive
                          ? 'border-amber-500/50 bg-amber-950/20 text-amber-200'
                          : 'border-slate-800 bg-[#0A0E17] text-slate-500'
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : isActive ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    )}
                    <span className="truncate font-medium">{stage.label}</span>
                  </div>
                );
              })}
            </div>

            {/* Live Activity Feed */}
            <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3 space-y-1.5 max-h-40 overflow-y-auto">
              <p className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                Real-Time Agent Stream
              </p>
              {liveLog.map((entry, idx) => (
                <div
                  key={`${entry.time}-${idx}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 text-xs border-b border-slate-800/50 pb-1 last:border-0"
                >
                  <span className="text-slate-200">
                    <span className="font-mono text-[11px] text-emerald-400 mr-2">
                      [{entry.time}]
                    </span>
                    <strong className="font-medium">{entry.step}</strong>
                    {entry.detail ? (
                      <span className="text-slate-400"> — {entry.detail}</span>
                    ) : null}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                    {entry.progress}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })() : activeRun ? (
        <div className="space-y-6">
          {/* Ready-to-Play Post-Run Video Player + Approve / Reject / Edit / Go Back to Start */}
          <PostRunVideoReviewPlayer
            run={activeRun}
            justCompleted={justCompletedRunId === activeRun.id}
            onStateUpdate={onStateUpdate}
            onGoBackToStart={handleGoBackToStart}
            onOpenPlaybackSuite={onOpenPlaybackSuite}
            onJumpToTrace={() => {
              setSelectedStepIdx(0);
              traceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />

          {/* Trace Bar */}
          <div
            ref={traceSectionRef}
            className="rounded-lg border border-slate-800 bg-[#111827] p-4"
          >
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

              <div className="flex flex-wrap items-center gap-2">
                {engineRuns.length > 1 && (
                  <select
                    value={activeRun.id}
                    onChange={(e) => {
                      setConfirmDeleteRunId(null);
                      setSelectedRunId(e.target.value);
                    }}
                    className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                  >
                    {engineRuns.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.createdAt.slice(11, 19)} UTC · {r.topicTitle.slice(0, 42)} ({r.status})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={deletingRunId === activeRun.id}
                  onClick={async () => {
                    if (confirmDeleteRunId !== activeRun.id) {
                      setConfirmDeleteRunId(activeRun.id);
                      return;
                    }
                    setDeletingRunId(activeRun.id);
                    try {
                      const nextState = await updateRunLifecycleApi(activeRun.id, 'trash');
                      onStateUpdate(nextState);
                      setConfirmDeleteRunId(null);
                      const remaining = nextState.runs.filter(
                        (r) => r.engineId === engineId && !r.trashedAt
                      );
                      setSelectedRunId(remaining[0]?.id ?? null);
                    } finally {
                      setDeletingRunId(null);
                    }
                  }}
                  onBlur={() => {
                    if (confirmDeleteRunId === activeRun.id) {
                      setConfirmDeleteRunId(null);
                    }
                  }}
                  title="Delete this draft (moves to 3-day Trash)"
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                    confirmDeleteRunId === activeRun.id
                      ? 'border-red-500 bg-red-600/30 text-red-100'
                      : 'border-red-500/35 bg-red-950/20 text-red-300 hover:border-red-500/60 hover:bg-red-950/40'
                  }`}
                >
                  {deletingRunId === activeRun.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {confirmDeleteRunId === activeRun.id ? 'Confirm Delete' : 'Delete Draft'}
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {activeRun.agentSteps.map((step, i) => {
                const isSelected = selectedStepIdx === i;
                const crewProfile = resolveAgentProfile(step.agentName, step.role);
                return (
                  <button
                    key={`${step.agentName}-${i}`}
                    type="button"
                    onClick={() => {
                      setSelectedStepIdx((prev) => (prev === i ? null : i));
                    }}
                    aria-expanded={isSelected}
                    className={`group rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isSelected
                        ? 'border-emerald-500/70 bg-slate-900/90'
                        : 'border-slate-800 bg-[#0A0E17] hover:border-slate-600 hover:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <AgentAvatar agentId={crewProfile.id} size="sm" />
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-200 truncate">
                            {step.agentName}
                          </span>
                          <span className="block font-mono text-[10px] text-slate-500 truncate">
                            {crewProfile.fullName} · {crewProfile.department}
                          </span>
                        </div>
                      </div>
                      {step.status === 'aborted' ? (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                      ) : step.status === 'rewrite_triggered' ? (
                        <Clock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                    </div>
                    <p className="mt-2 text-xs text-slate-400 line-clamp-2">{step.summary}</p>
                    <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
                      <span className="truncate">
                        {step.model} · {step.latencyMs.toLocaleString()} ms
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 shrink-0 transition-colors ${
                          isSelected
                            ? 'text-emerald-400'
                            : 'text-slate-400 group-hover:text-emerald-300'
                        }`}
                      >
                        <span>{isSelected ? 'Viewing' : 'Inspect'}</span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${
                            isSelected ? 'rotate-180' : ''
                          }`}
                        />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Editable Interactive Agent Step Output Inspector */}
            {inspectedStep && selectedStepIdx !== null && (
              <EditableAgentStepInspector
                run={activeRun}
                stepIndex={selectedStepIdx}
                step={inspectedStep}
                onSelectStep={(nextIdx) => setSelectedStepIdx(nextIdx)}
                onClose={() => setSelectedStepIdx(null)}
                onStateUpdate={onStateUpdate}
              />
            )}
          </div>

          {/* Quick Social Toggles & Playback Suite Action */}
          <div className="space-y-4">
            {(activeRun.artifact.kind === 'satire-commentary' ||
              activeRun.artifact.kind === 'vintage-comic') && (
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
              onStateUpdate={onStateUpdate}
            />
          )}
          {activeRun.artifact.kind === 'vintage-comic' && (
            <Engine2Preview
              run={activeRun}
              artifact={activeRun.artifact}
              onStateUpdate={onStateUpdate}
            />
          )}
          {activeRun.artifact.kind === 'trend-jacking' && (
            <Engine3Preview
              run={activeRun}
              artifact={activeRun.artifact}
              onPromoteWinner={onPromoteWinner}
              onStateUpdate={onStateUpdate}
            />
          )}
          {activeRun.artifact.kind === 'seo-directory' && (
            <Engine4Preview
              run={activeRun}
              artifact={activeRun.artifact}
              onStateUpdate={onStateUpdate}
            />
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-800 bg-[#111827]/50 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-300">
            {engineRuns.length > 0
              ? `Ready to launch a fresh ${meta.title.split('·')[1]?.trim() ?? 'engine'} run`
              : `Ready to test ${meta.title.split('·')[1]?.trim() ?? 'this engine'}`}
          </p>
          <p className="mx-auto max-w-md text-xs text-slate-500">
            Enter or tweak your topic above and click Run Agent Pipeline to watch every agent work live and play the finished video.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleSubmit({ preventDefault: () => {} } as React.FormEvent)}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Run Pipeline Now</span>
            </button>
            {engineRuns.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('active');
                  setSelectedRunId(engineRuns[0].id);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0A0E17] px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
              >
                <Film className="h-3.5 w-3.5" />
                <span>Resume Latest Run ({engineRuns.length})</span>
              </button>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
