import type {
  CampaignReferenceInput,
  EngineId,
  FieldIdeaSuggestion,
  GeneratedSearchIdea,
  IdeaFieldType,
  PipelineRun,
  QualityTier,
  ReviewStatus,
  SocialGateId,
  StudioConfig,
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
          projectionScenario: cfg.revenueGoals?.projectionScenario ?? 'base',
          avgViewsPerPost: cfg.revenueGoals?.avgViewsPerPost ?? 4500,
          blendedRpmUsd: cfg.revenueGoals?.blendedRpmUsd ?? 2.4,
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
          dailyCallLimit: cfg.aiBudget?.dailyCallLimit ?? 40,
          dailyTokenLimit: cfg.aiBudget?.dailyTokenLimit ?? 250000,
          monthlyHardUsdCeiling: cfg.aiBudget?.monthlyHardUsdCeiling ?? 0,
        },
        defaultQualityTier: cfg.defaultQualityTier ?? 'standard',
        roadmapItems: Array.isArray(cfg.roadmapItems) ? cfg.roadmapItems : [],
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

export async function generateFieldIdeasApi(params: {
  fieldType: IdeaFieldType;
  currentValue?: string;
  context?: string;
  engineId?: EngineId;
  modelOptionId?: IdeaModelOptionId;
  referenceBrief?: string;
}): Promise<FieldIdeasResponse> {
  const resp = await fetch('/api/ideas/field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await resp.json()) as FieldIdeasResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(json.error ?? `Idea generation failed (HTTP ${resp.status})`);
  }
  if (json.state) {
    mirrorStateLocally(json.state);
  }
  return json;
}

