import fs from 'fs';
import path from 'path';
import type {
  HistoryEntry,
  PipelineRun,
  StudioConfig,
  StudioState,
  WinnerEntry,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'studio-state.json');

const DEFAULT_REVENUE_GOALS = {
  monthlyGoalUsd: 1500,
  earningsByEngine: {
    satireCommentary: 0,
    vintageComic: 0,
    trendJacking: 0,
    seoDirectory: 0,
  },
  projectionScenario: 'base' as const,
  avgViewsPerPost: 4500,
  blendedRpmUsd: 2.4,
};

const DEFAULT_CONFIG: StudioConfig = {
  killSwitchActive: false,
  dailyPostCap: 3,
  cronJitterMinutes: 18,
  cronIntervalHours: 6,
  subreddits: ['GTA6', 'gaming', 'nvidia', 'todayilearned'],
  affiliates: {
    amazonTag: 'zerorun-20',
    humblePartnerUrl: 'https://www.humblebundle.com/?partner=zerorun',
    beehiivNewsletterUrl: 'https://zerorun-dispatch.beehiiv.com/subscribe',
    printfulStoreUrl: 'https://zerorun-prints.gumroad.com',
    startupWaitlistUrl: 'https://yourstartup.example.com/waitlist',
  },
  voiceName: 'en-US-ChristopherNeural',
  voiceRate: '+8%',
  revenueGoals: DEFAULT_REVENUE_GOALS,
};

const DEFAULT_WINNERS: WinnerEntry[] = [
  {
    id: 'win-seed-1',
    engineId: 'satire-commentary',
    hook: 'Rockstar just confirmed Vice City puddles reflect ray-traced flamingos, yet my 2019 GPU started sweating just reading the press release.',
    scriptSnippet:
      'Keep sentences clipped, contrast absurd marketing buzzwords against real gamer hardware pain, and land a dry final punchline.',
    criticScore: 9,
    notes: 'High retention on hardware vs trailer hype contrast',
    addedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'win-seed-2',
    engineId: 'trend-jacking',
    hook: 'Every AI wrapper launch thread starts with "We rebuilt spreadsheets from first principles" and ends with a $49/mo Notion template.',
    scriptSnippet:
      'Call out industry tropes with surgical precision in under 210 characters—zero hashtags.',
    criticScore: 9,
    notes: 'Strong repost velocity on Hacker News / X crossovers',
    addedAt: '2026-12-02T14:30:00.000Z',
  },
];

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadStudioState(): StudioState {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial: StudioState = {
      config: DEFAULT_CONFIG,
      winners: DEFAULT_WINNERS,
      history: [],
      runs: [],
    };
    fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }

  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StudioState>;
    return {
      config: {
        ...DEFAULT_CONFIG,
        ...(parsed.config ?? {}),
        affiliates: {
          ...DEFAULT_CONFIG.affiliates,
          ...(parsed.config?.affiliates ?? {}),
        },
        revenueGoals: {
          ...DEFAULT_REVENUE_GOALS,
          ...(parsed.config?.revenueGoals ?? {}),
          earningsByEngine: {
            ...DEFAULT_REVENUE_GOALS.earningsByEngine,
            ...(parsed.config?.revenueGoals?.earningsByEngine ?? {}),
          },
        },
      },
      winners: Array.isArray(parsed.winners) ? parsed.winners : DEFAULT_WINNERS,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    };
  } catch {
    return {
      config: DEFAULT_CONFIG,
      winners: DEFAULT_WINNERS,
      history: [],
      runs: [],
    };
  }
}

export function saveStudioState(state: StudioState): StudioState {
  ensureDataDir();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  return state;
}

export function updateStudioConfig(nextConfig: Partial<StudioConfig>): StudioState {
  const current = loadStudioState();
  const updated: StudioState = {
    ...current,
    config: {
      ...current.config,
      ...nextConfig,
      affiliates: {
        ...current.config.affiliates,
        ...(nextConfig.affiliates ?? {}),
      },
      revenueGoals: {
        ...current.config.revenueGoals,
        ...(nextConfig.revenueGoals ?? {}),
        earningsByEngine: {
          ...current.config.revenueGoals.earningsByEngine,
          ...(nextConfig.revenueGoals?.earningsByEngine ?? {}),
        },
      },
    },
  };
  return saveStudioState(updated);
}

export function addWinnerEntry(entry: Omit<WinnerEntry, 'id' | 'addedAt'>): StudioState {
  const current = loadStudioState();
  const newWinner: WinnerEntry = {
    ...entry,
    id: `win-${Date.now()}`,
    addedAt: new Date().toISOString(),
  };
  const updated: StudioState = {
    ...current,
    winners: [newWinner, ...current.winners].slice(0, 40),
  };
  return saveStudioState(updated);
}

export function removeWinnerEntry(id: string): StudioState {
  const current = loadStudioState();
  const updated: StudioState = {
    ...current,
    winners: current.winners.filter((w) => w.id !== id),
  };
  return saveStudioState(updated);
}

export function appendHistoryEntry(entry: HistoryEntry): StudioState {
  const current = loadStudioState();
  const filtered = current.history.filter((h) => h.topicHash !== entry.topicHash);
  const updated: StudioState = {
    ...current,
    history: [entry, ...filtered].slice(0, 200),
  };
  return saveStudioState(updated);
}

export function removeHistoryEntry(topicHash: string): StudioState {
  const current = loadStudioState();
  const updated: StudioState = {
    ...current,
    history: current.history.filter((h) => h.topicHash !== topicHash),
  };
  return saveStudioState(updated);
}

export function clearHistoryEntries(): StudioState {
  const current = loadStudioState();
  return saveStudioState({ ...current, history: [] });
}

export function recordPipelineRun(run: PipelineRun): StudioState {
  const current = loadStudioState();
  const historyItem: HistoryEntry = {
    topicHash: run.topicHash,
    title: run.topicTitle,
    engineId: run.engineId,
    status: run.status,
    loggedAt: run.createdAt,
  };
  const filteredHistory = current.history.filter((h) => h.topicHash !== run.topicHash);
  const updated: StudioState = {
    ...current,
    runs: [run, ...current.runs].slice(0, 50),
    history: [historyItem, ...filteredHistory].slice(0, 200),
  };
  return saveStudioState(updated);
}

export function countRunsToday(runs: PipelineRun[]): number {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  return runs.filter(
    (r) => r.createdAt.startsWith(todayPrefix) && r.status !== 'aborted'
  ).length;
}
