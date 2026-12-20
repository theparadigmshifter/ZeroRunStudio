import type {
  CampaignReferenceInput,
  EngineId,
  FieldIdeaSuggestion,
  GeneratedSearchIdea,
  IdeaFieldType,
  OnlineChannelId,
  PipelineRun,
  QualityTier,
  ReviewStatus,
  SocialGateId,
  StudioAiDeepScanResult,
  StudioBugReportPayload,
  StudioConfig,
  StudioHealthReport,
  StudioOptimizeRequest,
  StudioOptimizeResult,
  StudioState,
  TrendCandidate,
} from '../types.ts';
import type { IdeaModelOptionId } from './ideaModels.ts';

const LOCAL_MIRROR_KEY = 'zerorun_studio_state_mirror_v1';

export function mirrorStateLocally(state: StudioState): void {
  try {
    localStorage.setItem(LOCAL_MIRROR_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function readLocalStateMirror(): StudioState | null {
  try {
    const raw = localStorage.getItem(LOCAL_MIRROR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioState>;
    const cfg = (parsed.config ?? {}) as Partial<StudioConfig>;
    return {
      config: {
        killSwitchActive: cfg.killSwitchActive ?? false,
        dailyPostCap: cfg.dailyPostCap ?? 3,
        cronJitterMinutes: cfg.cronJitterMinutes ?? 18,
        cronIntervalHours: cfg.cronIntervalHours ?? 6,
        subreddits: Array.isArray(cfg.subreddits)
          ? cfg.subreddits
          : ['GTA6', 'gaming', 'nvidia', 'todayilearned'],
        affiliates: {
          amazonTag: cfg.affiliates?.amazonTag ?? 'zerorun-20',
          humblePartnerUrl:
            cfg.affiliates?.humblePartnerUrl ?? 'https://www.humblebundle.com/?partner=zerorun',
          beehiivNewsletterUrl:
            cfg.affiliates?.beehiivNewsletterUrl ?? 'https://zerorun-dispatch.beehiiv.com/subscribe',
          printfulStoreUrl:
            cfg.affiliates?.printfulStoreUrl ?? 'https://zerorun-prints.gumroad.com',
          startupWaitlistUrl:
            cfg.affiliates?.startupWaitlistUrl ?? 'https://yourstartup.example.com/waitlist',
        },
        voiceName: cfg.voiceName ?? 'en-US-ChristopherNeural',
        voiceRate: cfg.voiceRate ?? '+8%',
        revenueGoals: {
          monthlyGoalUsd: cfg.revenueGoals?.monthlyGoalUsd ?? 1500,
          earningsByEngine: {
            satireCommentary: cfg.revenueGoals?.earningsByEngine?.satireCommentary ?? 0,
            vintageComic: cfg.revenueGoals?.earningsByEngine?.vintageComic ?? 0,
            trendJacking: cfg.revenueGoals?.earningsByEngine?.trendJacking ?? 0,
            seoDirectory: cfg.revenueGoals?.earningsByEngine?.seoDirectory ?? 0,
          },
          customEngineEarnings: cfg.revenueGoals?.customEngineEarnings ?? {},
          projectionScenario: cfg.revenueGoals?.projectionScenario ?? 'base',
          avgViewsPerPost: cfg.revenueGoals?.avgViewsPerPost ?? 4500,
          blendedRpmUsd: cfg.revenueGoals?.blendedRpmUsd ?? 2.4,
          streamAssumptions: cfg.revenueGoals?.streamAssumptions,
        },
        socialAutoPost: {
          masterEnabled:
            (Array.isArray(parsed.socialGates) && parsed.socialGates.some((g) => g.connected)
              ? cfg.socialAutoPost?.masterEnabled
              : false) ?? false,
          youtubeShorts: cfg.socialAutoPost?.youtubeShorts ?? false,
          xTwitter: cfg.socialAutoPost?.xTwitter ?? false,
          threads: cfg.socialAutoPost?.threads ?? false,
          tiktok: cfg.socialAutoPost?.tiktok ?? false,
          beehiivNewsletter: cfg.socialAutoPost?.beehiivNewsletter ?? false,
        },
        aiBudget: {
          dailyCallLimit: cfg.aiBudget?.dailyCallLimit ?? 200,
          dailyTokenLimit: cfg.aiBudget?.dailyTokenLimit ?? 500000,
          monthlyHardUsdCeiling: cfg.aiBudget?.monthlyHardUsdCeiling ?? 0,
          paidFallbackOnFreeFail: cfg.aiBudget?.paidFallbackOnFreeFail ?? true,
          leanTokenMode: cfg.aiBudget?.leanTokenMode ?? false,
        },
        defaultQualityTier: cfg.defaultQualityTier ?? 'standard',
        roadmapItems: Array.isArray(cfg.roadmapItems) ? cfg.roadmapItems : [],
        customEngines: Array.isArray(cfg.customEngines) ? cfg.customEngines : undefined,
        engineOverrides: cfg.engineOverrides ?? {},
        engineOrder: Array.isArray(cfg.engineOrder) ? cfg.engineOrder : [],
        rejectedLessons: Array.isArray(cfg.rejectedLessons) ? cfg.rejectedLessons : [],
      },
      winners: Array.isArray(parsed.winners) ? parsed.winners : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      socialGates: Array.isArray(parsed.socialGates) ? parsed.socialGates : [],
      aiUsageLog: Array.isArray(parsed.aiUsageLog) ? parsed.aiUsageLog : [],
    };
  } catch {
    return null;
  }
}

export async function fetchStudioState(): Promise<StudioState> {
  const resp = await fetch('/api/state');
  if (!resp.ok) {
    throw new Error(`Failed to load studio state (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as StudioState;
  mirrorStateLocally(data);
  return data;
}

export async function updateConfigApi(config: Partial<StudioConfig>): Promise<StudioState> {
  const resp = await fetch('/api/state/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? 'Failed to update configuration.');
  }
  const data = (await resp.json()) as StudioState;
  mirrorStateLocally(data);
  return data;
}

export async function scoutTrendsApi(params: {
  source: 'reddit' | 'hackernews' | 'search';
  subreddit?: string;
  query?: string;
  sort?: 'hot' | 'rising';
}): Promise<{ source: string; community: string; items: TrendCandidate[] }> {
  const qs = new URLSearchParams({ source: params.source });
  if (params.subreddit) qs.set('subreddit', params.subreddit);
  if (params.query) qs.set('q', params.query);
  if (params.sort) qs.set('sort', params.sort);

  const resp = await fetch(`/api/trends/scout?${qs.toString()}`);
  const json = (await resp.json()) as {
    source?: string;
    community?: string;
    items?: TrendCandidate[];
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error ?? `Trend feed error (HTTP ${resp.status})`);
  }
  return {
    source: json.source ?? params.source,
    community: json.community ?? '',
    items: json.items ?? [],
  };
}

export async function generateSearchIdeasApi(params: {
  seedTopic?: string;
  targetEngine?: EngineId | 'any';
}): Promise<GeneratedSearchIdea[]> {
  const resp = await fetch('/api/trends/ideas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as {
    ideas?: GeneratedSearchIdea[];
    state?: StudioState;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to generate ideas (HTTP ${resp.status})`);
  }
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json.ideas ?? [];
}

export async function runEnginePipelineApi(params: {
  engineId: EngineId;
  topicTitle: string;
  topicSnippet?: string;
  sourceCommunity?: string;
  bypassDailyCap?: boolean;
  qualityTier?: QualityTier;
  productionDial?: number;
  referenceInput?: CampaignReferenceInput;
}): Promise<{ run: PipelineRun; state: StudioState }> {
  const resp = await fetch('/api/agents/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as {
    run?: PipelineRun;
    state?: StudioState;
    error?: string;
  };
  if (!resp.ok || !json.run || !json.state) {
    throw new Error(json.error ?? `Pipeline execution failed (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json.state);
  return { run: json.run, state: json.state };
}

export async function runEnginePipelineStreamApi(
  params: {
    engineId: EngineId;
    topicTitle: string;
    topicSnippet?: string;
    sourceCommunity?: string;
    bypassDailyCap?: boolean;
    qualityTier?: QualityTier;
    productionDial?: number;
    referenceInput?: CampaignReferenceInput;
  },
  onProgress: (event: WorkflowProgressEvent) => void
): Promise<{ run: PipelineRun; state: StudioState }> {
  const resp = await fetch('/api/engines/run-stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!resp.ok || !resp.body) {
    throw new Error(`Streaming pipeline failed to start (HTTP ${resp.status}).`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: { run: PipelineRun; state: StudioState } | null = null;

  const processChunks = (chunks: string[]) => {
    for (const chunk of chunks) {
      const dataLines = chunk
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim());
      if (dataLines.length === 0) continue;

      const parsed = JSON.parse(dataLines.join('\n')) as {
        type: 'progress' | 'complete' | 'error';
        progress?: number;
        step?: string;
        detail?: string;
        run?: PipelineRun;
        state?: StudioState;
        error?: string;
      };

      if (parsed.type === 'error') {
        throw new Error(parsed.error ?? 'Pipeline execution failed.');
      }

      if (parsed.type === 'progress') {
        onProgress({
          type: 'progress',
          progress: parsed.progress ?? 0,
          step: parsed.step ?? 'Running agent...',
          detail: parsed.detail ?? '',
        });
      }

      if (parsed.type === 'complete' && parsed.run && parsed.state) {
        onProgress({
          type: 'complete',
          progress: 100,
          step: parsed.step ?? 'Production Ready for Review',
          detail: `Completed in ${(parsed.run.totalLatencyMs / 1000).toFixed(1)}s`,
        });
        mirrorStateLocally(parsed.state);
        finalResult = { run: parsed.run, state: parsed.state };
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        processChunks(buffer.split(/\r?\n\r?\n/));
      }
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop() ?? '';
    processChunks(chunks);
  }

  if (!finalResult) {
    throw new Error('Agent stream interrupted before completion. Please try again.');
  }
  return finalResult;
}

export interface WorkflowProgressEvent {
  type: 'progress' | 'complete' | 'error';
  progress?: number;
  step?: string;
  detail?: string;
  run?: PipelineRun;
  state?: StudioState;
  error?: string;
}

export async function runAutomatedWorkflowStreamApi(
  params: {
    engineId: EngineId;
    qualityTier: QualityTier;
    productionDial?: number;
    bypassDailyCap?: boolean;
    referenceInput?: CampaignReferenceInput;
  },
  onEvent: (ev: WorkflowProgressEvent) => void
): Promise<{ run: PipelineRun; state: StudioState }> {
  const resp = await fetch('/api/workflow/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!resp.ok || !resp.body) {
    throw new Error(`Workflow stream failed (HTTP ${resp.status})`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: { run: PipelineRun; state: StudioState } | null = null;

  const processChunks = (rawChunks: string[]) => {
    for (const chunk of rawChunks) {
      const lines = chunk.split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
        const rawJson = line.slice(5).trim();
        if (!rawJson) continue;
        const ev = JSON.parse(rawJson) as WorkflowProgressEvent;
        onEvent(ev);
        if (ev.type === 'error') {
          throw new Error(ev.error ?? 'Workflow execution failed.');
        }
        if (ev.type === 'complete' && ev.run && ev.state) {
          mirrorStateLocally(ev.state);
          finalResult = { run: ev.run, state: ev.state };
        }
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        processChunks(buffer.split(/\r?\n\r?\n/));
      }
      break;
    }
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop() ?? '';
    processChunks(chunks);
  }

  if (!finalResult) {
    throw new Error('Workflow stream interrupted before final output. Please try Draft tier or retry.');
  }
  return finalResult;
}

export async function promoteWinnerApi(params: {
  engineId: EngineId;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  notes: string;
}): Promise<StudioState> {
  const resp = await fetch('/api/state/winners', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? 'Failed to promote winner.');
  }
  mirrorStateLocally(json);
  return json;
}

export async function deleteWinnerApi(id: string): Promise<StudioState> {
  const resp = await fetch(`/api/state/winners/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const json = (await resp.json()) as StudioState;
  mirrorStateLocally(json);
  return json;
}

export async function deleteHistoryApi(topicHash: string): Promise<StudioState> {
  const resp = await fetch(`/api/state/history/${encodeURIComponent(topicHash)}`, {
    method: 'DELETE',
  });
  const json = (await resp.json()) as StudioState;
  mirrorStateLocally(json);
  return json;
}

export async function clearAllHistoryApi(): Promise<StudioState> {
  const resp = await fetch('/api/state/history', { method: 'DELETE' });
  const json = (await resp.json()) as StudioState;
  mirrorStateLocally(json);
  return json;
}

export async function connectSocialGateApi(
  gateId: SocialGateId,
  credentials: Record<string, string>
): Promise<StudioState> {
  const resp = await fetch(`/api/social-gates/${encodeURIComponent(gateId)}/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credentials }),
  });
  const json = (await resp.json()) as StudioState & { error?: string; state?: StudioState };
  if (!resp.ok) {
    if (json.state) mirrorStateLocally(json.state);
    throw new Error(json.error ?? `Gate verification failed (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function disconnectSocialGateApi(gateId: SocialGateId): Promise<StudioState> {
  const resp = await fetch(`/api/social-gates/${encodeURIComponent(gateId)}`, {
    method: 'DELETE',
  });
  const json = (await resp.json()) as StudioState;
  mirrorStateLocally(json);
  return json;
}

export async function dispatchToSocialGateApi(
  gateId: SocialGateId,
  runId?: string
): Promise<{ status: string; externalUrl?: string }> {
  const resp = await fetch(`/api/social-gates/${encodeURIComponent(gateId)}/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runId }),
  });
  const json = (await resp.json()) as { status?: string; externalUrl?: string; error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Publish dispatch failed (HTTP ${resp.status})`);
  }
  return { status: json.status ?? 'Dispatched', externalUrl: json.externalUrl };
}

export async function updateRunReviewStatusApi(
  runId: string,
  status: ReviewStatus,
  note?: string
): Promise<StudioState> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/review`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, note }),
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to update review status (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function updateRunContentApi(
  runId: string,
  patch: { title?: string; hook?: string; body?: string }
): Promise<StudioState> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/content`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to save human edit (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export type RunLifecycleAction = 'archive' | 'unarchive' | 'trash' | 'restore';

export async function updateRunLifecycleApi(
  runId: string,
  action: RunLifecycleAction
): Promise<StudioState> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/lifecycle`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to ${action} project (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function updateRunOnlinePostsApi(
  runId: string,
  payload:
    | { action: 'publish'; channels: OnlineChannelId[]; postUrl?: string; note?: string }
    | { action: 'remove'; postId?: string; channel?: OnlineChannelId; reason?: string }
    | {
        action: 'update_metrics';
        postId: string;
        views?: number;
        likes?: number;
        comments?: number;
        shares?: number;
        clicks?: number;
        estimatedRevenueUsd?: number;
        postUrl?: string;
      }
): Promise<StudioState> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/online`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to update online channel tracking (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function permanentlyDeleteRunApi(runId: string): Promise<StudioState> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
    method: 'DELETE',
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to delete project permanently (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function emptyTrashRunsApi(): Promise<StudioState> {
  const resp = await fetch('/api/runs/trash/empty', { method: 'DELETE' });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to empty trash (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function clearAiUsageLogApi(): Promise<StudioState> {
  const resp = await fetch('/api/usage', { method: 'DELETE' });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to clear AI usage ledger (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export interface SynthesizedVoiceoverResult {
  mimeType: string;
  audioBase64: string;
  model: string;
  voiceName: string;
  charCount: number;
  estimatedPaidUsd: number;
  latencyMs: number;
}

export async function synthesizeVoiceoverApi(params: {
  text: string;
  tierId: 'gemini-flash-lite-tts' | 'gemini-flash-tts';
  voiceName: string;
  styleDirection?: string;
  engineId?: EngineId;
}): Promise<SynthesizedVoiceoverResult> {
  const resp = await fetch('/api/voiceover/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as SynthesizedVoiceoverResult & { error?: string };
  if (!resp.ok || !json.audioBase64) {
    throw new Error(json.error ?? `Voiceover synthesis failed (HTTP ${resp.status})`);
  }
  return json;
}

export interface FieldIdeasResponse {
  ideas: FieldIdeaSuggestion[];
  modelUsed: string;
  thinkingLevel: string;
  latencyMs: number;
  state?: StudioState;
}

async function safeFetchJson<T>(
  url: string,
  init: RequestInit,
  fallbackError: string
): Promise<T> {
  const attemptFetch = async (): Promise<{ ok: boolean; status: number; json: (T & { error?: string }) | null; isHtml: boolean }> => {
    const resp = await fetch(url, init);
    const text = await resp.text();
    const trimmed = text.trim();
    const isHtml = /^<!doctype|^<html/i.test(trimmed);
    if (!trimmed || isHtml) {
      return { ok: false, status: resp.status, json: null, isHtml };
    }
    try {
      const parsed = JSON.parse(trimmed) as T & { error?: string };
      return { ok: resp.ok, status: resp.status, json: parsed, isHtml: false };
    } catch {
      return { ok: false, status: resp.status, json: null, isHtml: false };
    }
  };

  let result = await attemptFetch();
  // Auto-retry once if the dev server was mid-restart and returned an HTML fallback/502 page
  if (!result.json && (result.isHtml || result.status >= 502)) {
    await new Promise((r) => setTimeout(r, 900));
    result = await attemptFetch();
  }

  if (!result.json) {
    throw new Error(
      result.isHtml
        ? `Studio server was momentarily reloading (HTTP ${result.status}) — please click retry.`
        : `${fallbackError} (HTTP ${result.status})`
    );
  }
  if (!result.ok) {
    throw new Error(result.json.error ?? `${fallbackError} (HTTP ${result.status})`);
  }
  return result.json;
}

export async function generateFieldIdeasApi(params: {
  fieldType: IdeaFieldType;
  currentValue?: string;
  context?: string;
  engineId?: EngineId;
  modelOptionId?: IdeaModelOptionId;
  referenceBrief?: string;
}): Promise<FieldIdeasResponse> {
  const json = await safeFetchJson<FieldIdeasResponse>(
    '/api/ideas/field',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    'Idea generation failed'
  );
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json;
}

export interface SuggestInspirationPacksResponse {
  packs: import('./referenceChainStore.ts').ReferencePresetPack[];
  modelUsed: string;
  latencyMs: number;
  state?: StudioState;
}

export async function suggestInspirationPacksApi(params: {
  moodPrompt?: string;
  engineId?: EngineId;
  existingLabels?: string[];
  modelOptionId?: IdeaModelOptionId;
}): Promise<SuggestInspirationPacksResponse> {
  const json = await safeFetchJson<SuggestInspirationPacksResponse>(
    '/api/reference/suggest-packs',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    'AI pack suggestion failed'
  );
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json;
}

export async function updateRunAgentStepApi(
  runId: string,
  stepIndex: number,
  patch: { summary?: string; outputPayload?: unknown }
): Promise<StudioState> {
  const resp = await fetch(
    `/api/runs/${encodeURIComponent(runId)}/steps/${stepIndex}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }
  );
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to save agent step edit (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export async function patchRunArtifactApi(
  runId: string,
  artifactPatch: Record<string, unknown>,
  note?: string
): Promise<StudioState> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/artifact`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ artifactPatch, note }),
  });
  const json = (await resp.json()) as StudioState & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Failed to save artifact edit (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json);
  return json;
}

export interface AiRewriteResponse {
  rewritten: string;
  alternatives: string[];
  note: string;
  modelUsed: string;
  latencyMs: number;
  state?: StudioState;
}

export async function aiRewriteTextApi(params: {
  text: string;
  fieldLabel: string;
  agentName?: string;
  agentRole?: string;
  context?: string;
  direction?: string;
  engineId?: EngineId;
  modelOptionId?: IdeaModelOptionId;
}): Promise<AiRewriteResponse> {
  const resp = await fetch('/api/ai/rewrite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as AiRewriteResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `AI rewrite failed (HTTP ${resp.status})`);
  }
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json;
}

export async function recruitApplicantsApi(params: {
  rolePrompt: string;
  department: import('../types.ts').AgentRoomDepartment;
  targetEngines: EngineId[];
  existingCrewNames: string[];
  modelOptionId?: IdeaModelOptionId;
}): Promise<{
  applicants: import('../types.ts').RecruitApplicant[];
  modelUsed: string;
  latencyMs: number;
  state?: StudioState;
}> {
  const resp = await fetch('/api/studio/recruit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as {
    applicants: import('../types.ts').RecruitApplicant[];
    modelUsed: string;
    latencyMs: number;
    state?: StudioState;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error ?? `Casting call failed (HTTP ${resp.status})`);
  }
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json;
}

export async function interviewApplicantApi(params: {
  applicant: import('../types.ts').RecruitApplicant;
  question: string;
  history?: import('../types.ts').InterviewMessage[];
  rolePrompt?: string;
}): Promise<{
  reply: string;
  bonusPitchLine: string;
  modelUsed: string;
  latencyMs: number;
  state?: StudioState;
}> {
  const resp = await fetch('/api/studio/recruit/interview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as {
    reply: string;
    bonusPitchLine: string;
    modelUsed: string;
    latencyMs: number;
    state?: StudioState;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error ?? `Interview response failed (HTTP ${resp.status})`);
  }
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json;
}

export interface RoadmapStatusCheckResponse {
  item: import('../types.ts').RoadmapItem;
  report: {
    progressPercent: number;
    statusSummary: string;
    statusCompleted: string[];
    statusRemaining: string[];
    statusNextAction: string;
    estimatedDuration: string;
    estimatedTokens: number;
    statusCheckedAt: string;
    modelUsed: string;
    latencyMs: number;
  };
  state: StudioState;
}

export async function requestRoadmapItemStatusApi(
  itemId: string
): Promise<RoadmapStatusCheckResponse> {
  const resp = await fetch(`/api/roadmap/${encodeURIComponent(itemId)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const json = (await resp.json()) as RoadmapStatusCheckResponse & { error?: string };
  if (!resp.ok || !json.state) {
    throw new Error(json.error ?? `Status check failed (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json.state);
  return json;
}

export interface WorkspaceFingerprintResponse {
  fingerprint: string;
  fileCount: number;
  latestModifiedAt: string;
}

export async function fetchWorkspaceFingerprintApi(): Promise<WorkspaceFingerprintResponse> {
  const resp = await fetch('/api/roadmap/workspace-fingerprint', { cache: 'no-store' });
  const text = await resp.text();
  if (!resp.ok || !text.trim() || /^<!doctype|^<html/i.test(text.trim())) {
    throw new Error(`Workspace fingerprint check failed (HTTP ${resp.status})`);
  }
  return JSON.parse(text) as WorkspaceFingerprintResponse;
}

export async function refreshAllRoadmapStatusesApi(): Promise<{
  updatedCount: number;
  modelUsed?: string;
  latencyMs?: number;
  workspaceFingerprint?: string;
  state: StudioState;
}> {
  const resp = await fetch('/api/roadmap/status/refresh-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const json = (await resp.json()) as {
    updatedCount: number;
    modelUsed?: string;
    latencyMs?: number;
    workspaceFingerprint?: string;
    state: StudioState;
    error?: string;
  };
  if (!resp.ok || !json.state) {
    throw new Error(json.error ?? `Batch status check failed (HTTP ${resp.status})`);
  }
  mirrorStateLocally(json.state);
  return json;
}

export interface LoudnessMetrics {
  lufs: number;
  truePeakDb: number;
}

export interface AudioQcResponse {
  qc: import('./narratecue/audioQc.ts').TakeQc;
  loudness: LoudnessMetrics;
  durationMs: number;
}

export async function analyzeAudioQcApi(wavBase64: string): Promise<AudioQcResponse> {
  const resp = await fetch('/api/audio/qc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wavBase64 }),
  });
  const json = (await resp.json()) as AudioQcResponse & { error?: string };
  if (!resp.ok || !json.qc) {
    throw new Error(json.error ?? `Audio QC failed (HTTP ${resp.status})`);
  }
  return json;
}

export interface MasteredAudioResponse {
  mimeType: string;
  audioBase64: string;
  durationMs: number;
  trimmedInMs: number;
  trimmedOutMs: number;
  beforeLoudness: LoudnessMetrics;
  afterLoudness: LoudnessMetrics;
  qc: import('./narratecue/audioQc.ts').TakeQc | null;
  targetLufs: number;
  musicBedApplied: boolean;
}

export async function masterVoiceoverAudioApi(params: {
  wavBase64: string;
  trim?: boolean;
  stretchFactor?: number;
  addMusicBed?: boolean;
  targetLufs?: number;
}): Promise<MasteredAudioResponse> {
  const resp = await fetch('/api/audio/master', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as MasteredAudioResponse & { error?: string };
  if (!resp.ok || !json.audioBase64) {
    throw new Error(json.error ?? `Broadcast mastering failed (HTTP ${resp.status})`);
  }
  return json;
}

export async function exportBroadcastZipApi(params: {
  runId: string;
  wavBase64?: string | null;
  aspect?: '9:16' | '16:9';
}): Promise<Blob> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(params.runId)}/export-zip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      wavBase64: params.wavBase64 || undefined,
      aspect: params.aspect ?? '9:16',
    }),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Broadcast ZIP export failed (HTTP ${resp.status})`);
  }
  return resp.blob();
}

export async function renderBroadcastMp4Api(params: {
  runId: string;
  wavBase64?: string | null;
  aspect?: '9:16' | '16:9';
  addMusicBed?: boolean;
  masterAudio?: boolean;
}): Promise<{ blob: Blob; durationMs: number; loudnessLufs: number | null; audioMastered: boolean }> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(params.runId)}/render-mp4`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      wavBase64: params.wavBase64 || undefined,
      aspect: params.aspect ?? '9:16',
      addMusicBed: params.addMusicBed ?? true,
      masterAudio: params.masterAudio ?? true,
    }),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Broadcast MP4 render failed (HTTP ${resp.status})`);
  }
  const durationMs = Number(resp.headers.get('X-ZeroRun-Duration-Ms') ?? '0') || 0;
  const rawLufs = resp.headers.get('X-ZeroRun-Loudness-Lufs');
  const loudnessLufs = rawLufs !== null && Number.isFinite(Number(rawLufs)) ? Number(rawLufs) : null;
  const audioMastered = resp.headers.get('X-ZeroRun-Audio-Mastered') === '1';
  const blob = await resp.blob();
  return { blob, durationMs, loudnessLufs, audioMastered };
}

export async function fetchStudioHealthApi(): Promise<StudioHealthReport> {
  const resp = await fetch('/api/studio/health');
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Health Check failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as StudioHealthReport;
}

export async function runStudioHealthAiScanApi(): Promise<StudioAiDeepScanResult> {
  const resp = await fetch('/api/studio/health/ai-scan', { method: 'POST' });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `AI Deep Scan failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as StudioAiDeepScanResult;
}

export async function runStudioOptimizeApi(
  req: StudioOptimizeRequest
): Promise<StudioOptimizeResult> {
  const resp = await fetch('/api/studio/optimize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Studio Optimize failed (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as StudioOptimizeResult;
  if (data.state) {
    mirrorStateLocally(data.state);
  }
  return data;
}

export async function fetchStudioBugReportApi(): Promise<StudioBugReportPayload> {
  const resp = await fetch('/api/studio/bug-report');
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Bug Report generation failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as StudioBugReportPayload;
}

export interface PublishQueueJobDto {
  id: string;
  idempotencyKey: string;
  runId: string;
  gateId: SocialGateId;
  platforms?: string[];
  aspect?: '9:16' | '16:9';
  scheduledFor?: string;
  status: 'queued' | 'dispatching' | 'published' | 'failed' | 'canceled';
  attempts: number;
  maxAttempts: number;
  nextAttemptAt?: string;
  lastError?: string;
  statusMessage?: string;
  requestId?: string;
  externalUrl?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface UploadPostQuotaDto {
  usedThisMonth: number;
  freeLimit: number;
  remaining: number;
  warning: string | null;
}

export interface PublishQueueResponseDto {
  jobs: PublishQueueJobDto[];
  uploadPostQuota?: UploadPostQuotaDto;
}

export async function fetchPublishQueueApi(): Promise<PublishQueueResponseDto> {
  const resp = await fetch('/api/publish-queue');
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to load publish queue (HTTP ${resp.status})`);
  }
  return (await resp.json()) as PublishQueueResponseDto;
}

export async function enqueuePublishJobApi(params: {
  runId: string;
  gateId?: SocialGateId;
  platforms?: string[];
  aspect?: '9:16' | '16:9';
  scheduledFor?: string;
  dispatchNow?: boolean;
}): Promise<{ job: PublishQueueJobDto; deduplicated: boolean; uploadPostQuota?: UploadPostQuotaDto }> {
  const resp = await fetch('/api/publish-queue/enqueue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to enqueue publish job (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    job: PublishQueueJobDto;
    deduplicated: boolean;
    uploadPostQuota?: UploadPostQuotaDto;
  };
}

export async function processPublishQueueApi(): Promise<{
  processed: PublishQueueJobDto[];
  jobs: PublishQueueJobDto[];
  uploadPostQuota?: UploadPostQuotaDto;
}> {
  const resp = await fetch('/api/publish-queue/process', { method: 'POST' });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to process publish queue (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    processed: PublishQueueJobDto[];
    jobs: PublishQueueJobDto[];
    uploadPostQuota?: UploadPostQuotaDto;
  };
}

export async function cancelPublishJobApi(
  jobId: string,
  reason = 'Canceled by operator'
): Promise<{ job: PublishQueueJobDto; jobs: PublishQueueJobDto[] }> {
  const resp = await fetch(`/api/publish-queue/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to cancel publish job (HTTP ${resp.status})`);
  }
  return (await resp.json()) as { job: PublishQueueJobDto; jobs: PublishQueueJobDto[] };
}

export interface RunCachedMediaDto {
  cached: boolean;
  mp4Url?: string;
  thumbUrl?: string;
  aspect?: string;
  renderedAt?: string;
}

/** Normalizes the `GET /api/runs/:id/media` manifest payload into a flat UI preview DTO. */
export function normalizeRunMediaManifestResponse(raw: unknown): RunCachedMediaDto {
  if (!raw || typeof raw !== 'object') return { cached: false };
  const payload = raw as {
    available?: boolean;
    cached?: boolean;
    mp4Url?: string;
    thumbUrl?: string;
    aspect?: string;
    renderedAt?: string;
    variants?: Record<
      string,
      { mp4Url?: string; thumbUrl?: string; aspect?: string; renderedAt?: string } | undefined
    >;
  };

  if (payload.variants && typeof payload.variants === 'object') {
    const chosen =
      payload.variants['9:16'] ??
      payload.variants['16:9'] ??
      Object.values(payload.variants).find((v) => Boolean(v?.mp4Url));
    if (payload.available !== false && chosen?.mp4Url) {
      return {
        cached: true,
        mp4Url: chosen.mp4Url,
        thumbUrl: chosen.thumbUrl,
        aspect: chosen.aspect ?? '9:16',
        renderedAt: chosen.renderedAt,
      };
    }
    return { cached: false };
  }

  if (payload.cached && payload.mp4Url) {
    return {
      cached: true,
      mp4Url: payload.mp4Url,
      thumbUrl: payload.thumbUrl,
      aspect: payload.aspect,
      renderedAt: payload.renderedAt,
    };
  }
  return { cached: false };
}

export async function checkRunCachedMediaApi(runId: string): Promise<RunCachedMediaDto> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/media`);
  if (!resp.ok) return { cached: false };
  const raw: unknown = await resp.json().catch(() => null);
  return normalizeRunMediaManifestResponse(raw);
}

export interface CriticCalibrationBucketDto {
  scoreBucket: string;
  runCount: number;
  avgPerformanceScore: number;
  avgViews: number;
  avgEngagementPct: number;
}

export interface AnalyticsCalibrationResponseDto {
  calibration: {
    sampleSize: number;
    pearsonR: number | null;
    hitRatePct: number | null;
    buckets: CriticCalibrationBucketDto[];
    verdict: string;
  };
  evaluatedRunCount: number;
  skippedLowTrafficCount: number;
  winnerCount: number;
  lessonCount: number;
  tunedAt: string;
}

export async function fetchAnalyticsCalibrationApi(
  minViews = 50
): Promise<AnalyticsCalibrationResponseDto> {
  const resp = await fetch(`/api/analytics/calibration?minViews=${encodeURIComponent(String(minViews))}`);
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to load Critic calibration (HTTP ${resp.status})`);
  }
  return (await resp.json()) as AnalyticsCalibrationResponseDto;
}

export async function runAnalyticsTuneApi(params?: {
  dryRun?: boolean;
  syncLive?: boolean;
  minViews?: number;
}): Promise<{
  ok: boolean;
  dryRun: boolean;
  syncedPostCount: number;
  syncErrors: string[];
  result: {
    evaluatedRunCount: number;
    skippedLowTrafficCount: number;
    promotedWinners: unknown[];
    addedLessons: unknown[];
    calibration: AnalyticsCalibrationResponseDto['calibration'];
  };
}> {
  const resp = await fetch('/api/analytics/tune', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params ?? {}),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Analytics self-tuner failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    ok: boolean;
    dryRun: boolean;
    syncedPostCount: number;
    syncErrors: string[];
    result: {
      evaluatedRunCount: number;
      skippedLowTrafficCount: number;
      promotedWinners: unknown[];
      addedLessons: unknown[];
      calibration: AnalyticsCalibrationResponseDto['calibration'];
    };
  };
}

export interface TreasurySplitConfigDto {
  ownerReservePct: number;
  reinvestmentPoolPct: number;
  taxReservePct: number;
}

export interface PromotionBudgetGuardDto {
  enabled: boolean;
  dailySpendCapUsd: number;
  monthlySpendCapUsd: number;
  minHistoricalRoas: number;
  minViewsForPromotion: number;
  minPerformanceScore: number;
}

export interface TreasuryLedgerEntryDto {
  id: string;
  externalEventId: string;
  source: string;
  kind: 'payout' | 'refund' | 'ad_spend';
  description: string;
  engineId?: EngineId;
  grossUsd: number;
  feeUsd: number;
  netUsd: number;
  ownerReserveUsd: number;
  reinvestmentPoolUsd: number;
  taxReserveUsd: number;
  verified: boolean;
  occurredAt: string;
}

export interface PromotionBriefDto {
  id: string;
  runId: string;
  engineId: EngineId;
  topicTitle: string;
  recommendedChannel: string;
  proposedBudgetUsd: number;
  projectedRoas: number;
  historicalRoas: number;
  performanceScore: number;
  views: number;
  rationale: string;
  status: 'proposed' | 'approved' | 'frozen_by_kill_switch' | 'rejected' | 'expired';
  requiresHumanApproval: true;
  createdAt: string;
  approvedAt?: string;
  frozenReason?: string;
}

export interface TreasurySummaryDto {
  totalGrossUsd: number;
  totalFeesUsd: number;
  totalNetUsd: number;
  ownerReserveUsd: number;
  reinvestmentPoolUsd: number;
  taxReserveUsd: number;
  totalAdSpendUsd: number;
  availableReinvestmentUsd: number;
  monthToDateNetUsd: number;
  monthToDateAdSpendUsd: number;
  todayAdSpendUsd: number;
  netByEngine: Record<string, number>;
  netBySource: Record<string, number>;
  entryCount: number;
  verifiedEntryCount: number;
}

export interface TreasuryLedgerResponseDto {
  summary: TreasurySummaryDto;
  splitConfig: TreasurySplitConfigDto;
  budgetGuard: PromotionBudgetGuardDto;
  entries: TreasuryLedgerEntryDto[];
  promotionBriefs: PromotionBriefDto[];
  updatedAt: string;
}

export async function fetchTreasuryLedgerApi(): Promise<TreasuryLedgerResponseDto> {
  const resp = await fetch('/api/treasury/ledger');
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to load treasury ledger (HTTP ${resp.status})`);
  }
  return (await resp.json()) as TreasuryLedgerResponseDto;
}

export async function updateTreasuryConfigApi(patch: {
  splitConfig?: Partial<TreasurySplitConfigDto>;
  budgetGuard?: Partial<PromotionBudgetGuardDto>;
}): Promise<{
  ok: boolean;
  summary: TreasurySummaryDto;
  splitConfig: TreasurySplitConfigDto;
  budgetGuard: PromotionBudgetGuardDto;
}> {
  const resp = await fetch('/api/treasury/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to update treasury config (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    ok: boolean;
    summary: TreasurySummaryDto;
    splitConfig: TreasurySplitConfigDto;
    budgetGuard: PromotionBudgetGuardDto;
  };
}

export async function recordTreasuryEntryApi(payload: {
  source?: string;
  kind?: 'payout' | 'refund' | 'ad_spend';
  description: string;
  grossUsd: number;
  feeUsd?: number;
  engineId?: EngineId;
}): Promise<{ ok: boolean; summary: TreasurySummaryDto; state?: StudioState }> {
  const resp = await fetch('/api/treasury/entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to record treasury entry (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as { ok: boolean; summary: TreasurySummaryDto; state?: StudioState };
  if (data.state) mirrorStateLocally(data.state);
  return data;
}

export async function importTreasuryCsvApi(csvText: string): Promise<{
  ok: boolean;
  importedCount: number;
  deduplicatedCount: number;
  summary: TreasurySummaryDto;
  state?: StudioState;
}> {
  const resp = await fetch('/api/treasury/import-csv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csvText }),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `CSV import failed (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as {
    ok: boolean;
    importedCount: number;
    deduplicatedCount: number;
    summary: TreasurySummaryDto;
    state?: StudioState;
  };
  if (data.state) mirrorStateLocally(data.state);
  return data;
}

export async function generatePromotionBriefsApi(): Promise<{
  ok: boolean;
  created: PromotionBriefDto[];
  skippedReasons: string[];
  promotionBriefs: PromotionBriefDto[];
  summary: TreasurySummaryDto;
}> {
  const resp = await fetch('/api/treasury/promotions/generate', { method: 'POST' });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Failed to generate promotion briefs (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    ok: boolean;
    created: PromotionBriefDto[];
    skippedReasons: string[];
    promotionBriefs: PromotionBriefDto[];
    summary: TreasurySummaryDto;
  };
}

export async function approvePromotionBriefApi(briefId: string): Promise<{
  ok: boolean;
  brief: PromotionBriefDto;
  promotionBriefs: PromotionBriefDto[];
  summary: TreasurySummaryDto;
}> {
  const resp = await fetch(`/api/treasury/promotions/${encodeURIComponent(briefId)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Approval blocked (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    ok: boolean;
    brief: PromotionBriefDto;
    promotionBriefs: PromotionBriefDto[];
    summary: TreasurySummaryDto;
  };
}

export async function rejectPromotionBriefApi(briefId: string): Promise<{
  ok: boolean;
  brief: PromotionBriefDto;
  promotionBriefs: PromotionBriefDto[];
  summary: TreasurySummaryDto;
}> {
  const resp = await fetch(`/api/treasury/promotions/${encodeURIComponent(briefId)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Reject failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as {
    ok: boolean;
    brief: PromotionBriefDto;
    promotionBriefs: PromotionBriefDto[];
    summary: TreasurySummaryDto;
  };
}

