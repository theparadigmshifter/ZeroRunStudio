import type {
  AgentStepTrace,
  AiUsageEntry,
  CampaignReferenceInput,
  EngineId,
  PipelineRun,
  QualityTier,
  ReviewLogEntry,
  ReviewStatus,
  StudioConfig,
  WinnerEntry,
} from '../../../src/types.ts';
import { resolveStudioEngine } from '../../../src/lib/engineRegistry.ts';
import { computeTopicHash } from '../../trendsProxy.ts';
import {
  acquireDuplicateGuard,
  assertDailyAiBudget,
  getGeminiClient,
  resolveProductionDialRuntime,
  type AgentCallContext,
} from '../client.ts';
import { hasUsableReferenceInput, runReferenceInputChainAgent } from './referenceChain.ts';
import { runEngine1Satire } from './satire.ts';
import { runEngine2Comic } from './vintageComic.ts';
import { runEngine3TrendJack } from './trendJacking.ts';
import { runEngine4SeoDirectory } from './seoDirectory.ts';

export async function executeEnginePipeline(params: {
  engineId: EngineId;
  topicTitle: string;
  topicSnippet?: string;
  sourceCommunity?: string;
  qualityTier?: QualityTier;
  productionDial?: number;
  operation?: AiUsageEntry['operation'];
  referenceInput?: CampaignReferenceInput;
  config: StudioConfig;
  winners: WinnerEntry[];
  onStepProgress?: (info: { progress: number; step: string; detail: string }) => void;
}): Promise<PipelineRun> {
  assertDailyAiBudget(params.config);
  const ai = getGeminiClient();
  const startedAt = Date.now();
  const topicTitle = params.topicTitle.trim();
  const topicSnippet = (params.topicSnippet ?? '').trim();
  const sourceCommunity = (params.sourceCommunity ?? 'Manual Input').trim();
  const topicHash = computeTopicHash(topicTitle);
  const tier: QualityTier = params.qualityTier ?? params.config.defaultQualityTier ?? 'standard';
  const dialRuntime = resolveProductionDialRuntime(params.productionDial, tier);
  const releaseLock = acquireDuplicateGuard(
    `${params.operation ?? 'engine-pipeline'}:${params.engineId}:${topicHash}:${tier}:${dialRuntime.dial}`
  );

  const engineDef = resolveStudioEngine(params.engineId, params.config);
  const effectiveArchetype = engineDef.baseArchetype;

  const activeHiredCrew = (params.config.hiredAgents ?? []).filter(
    (agent) => agent.active && agent.engines.includes(params.engineId)
  );

  let accumulatedCostUsd = 0;

  const ctx: AgentCallContext = {
    qualityTier: tier,
    productionDial: dialRuntime.dial,
    operation: params.operation ?? 'engine-pipeline',
    engineId: params.engineId,
    engineDefinition: engineDef,
    referenceContext: null,
    hiredCrew: activeHiredCrew,
    onCostRecorded: (usd) => {
      accumulatedCostUsd += usd;
    },
  };

  let result:
    | Awaited<ReturnType<typeof runEngine1Satire>>
    | Awaited<ReturnType<typeof runEngine2Comic>>
    | Awaited<ReturnType<typeof runEngine3TrendJack>>
    | Awaited<ReturnType<typeof runEngine4SeoDirectory>>;

  let referenceStep: AgentStepTrace | null = null;

  try {
    if (hasUsableReferenceInput(params.referenceInput)) {
      params.onStepProgress?.({
        progress: 48,
        step: 'Sub-Agent 0 · Reference Input Chain (Nova)',
        detail: 'Distilling user reference materials & moodboard cues for Writers and Creative Director...',
      });
      const distilled = await runReferenceInputChainAgent({
        ai,
        ctx,
        referenceInput: params.referenceInput!,
        engineId: effectiveArchetype,
        topicTitle,
      });
      ctx.referenceContext = distilled.context;
      referenceStep = distilled.step;
    }

    if (effectiveArchetype === 'satire-commentary') {
      result = await runEngine1Satire(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        params.config,
        params.winners,
        params.onStepProgress
      );
    } else if (effectiveArchetype === 'vintage-comic') {
      result = await runEngine2Comic(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        params.config,
        params.onStepProgress
      );
    } else if (effectiveArchetype === 'trend-jacking') {
      result = await runEngine3TrendJack(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        params.config,
        params.winners,
        params.onStepProgress
      );
    } else {
      result = await runEngine4SeoDirectory(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        params.config,
        params.onStepProgress
      );
    }
    if (referenceStep) {
      result.steps = [referenceStep, ...result.steps];
    }
  } finally {
    releaseLock();
  }

  const createdAt = new Date().toISOString();
  const isAutoMode = params.operation === 'workflow-run';
  const director = result.artifact.creativeDirection;
  const directorApprovedAuto =
    isAutoMode &&
    result.status !== 'aborted' &&
    Boolean(director?.autoModeApproved) &&
    (director?.directorScore ?? 0) >= 8 &&
    result.finalScore >= 8;

  const initialReviewStatus: ReviewStatus =
    result.status === 'aborted'
      ? 'draft'
      : directorApprovedAuto
        ? 'approved'
        : 'needs_review';
  const isVideoEngine =
    effectiveArchetype === 'satire-commentary' || effectiveArchetype === 'vintage-comic';

  const reviewLog: ReviewLogEntry[] = [
    {
      timestamp: createdAt,
      action: 'generated',
      toStatus: result.status === 'aborted' ? 'draft' : 'needs_review',
      note: `Multi-agent pipeline completed (Critic ${result.finalScore}/10 · Director ${director?.directorScore ?? 8}/10 · ${dialRuntime.label} ${dialRuntime.dial}/100).`,
    },
  ];

  if (directorApprovedAuto && director) {
    reviewLog.push({
      timestamp: createdAt,
      action: 'status_changed',
      fromStatus: 'needs_review',
      toStatus: 'approved',
      note: `Creative Director Auto-Mode Approved (${director.aestheticLabel} · ${director.directorScore}/10): ${director.approvalVerdict}`,
    });
  } else if (isAutoMode && director && !director.autoModeApproved) {
    reviewLog.push({
      timestamp: createdAt,
      action: 'status_changed',
      fromStatus: 'needs_review',
      toStatus: 'needs_review',
      note: `Creative Director held Auto-Mode post (${director.directorScore}/10): ${director.approvalVerdict}`,
    });
  }

  return {
    id: `run-${Date.now()}`,
    engineId: params.engineId,
    topicTitle,
    sourceCommunity,
    topicHash,
    status: result.status,
    finalScore: result.finalScore,
    totalLatencyMs: Date.now() - startedAt,
    qualityTier: tier,
    estimatedCostUsd: Number(accumulatedCostUsd.toFixed(4)),
    reviewStatus: initialReviewStatus,
    revision: 1,
    editedByHuman: false,
    syntheticVoiceLabel: isVideoEngine
      ? `Synthetic Preview TTS (${params.config.voiceName})`
      : undefined,
    reviewLog,
    agentSteps: result.steps,
    artifact: result.artifact,
    createdAt,
  };
}
