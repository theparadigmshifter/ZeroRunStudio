import type {
  EngineId,
  PipelineRun,
  StudioConfig,
  StudioState,
  TrendCandidate,
} from '../types.ts';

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
    return JSON.parse(raw) as StudioState;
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
  source: 'reddit' | 'hackernews';
  subreddit?: string;
  sort?: 'hot' | 'rising';
}): Promise<{ source: string; community: string; items: TrendCandidate[] }> {
  const qs = new URLSearchParams({ source: params.source });
  if (params.subreddit) qs.set('subreddit', params.subreddit);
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

export async function runEnginePipelineApi(params: {
  engineId: EngineId;
  topicTitle: string;
  topicSnippet?: string;
  sourceCommunity?: string;
  bypassDailyCap?: boolean;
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
