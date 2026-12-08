import fs from 'fs';
import path from 'path';
import type {
  HistoryEntry,
  PipelineRun,
  StudioConfig,
  StudioState,
  WinnerEntry,
} from '../src/types.ts';
import { computeSocialConnectionSummary, getPublicSocialGates } from './socialGates.ts';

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

const DEFAULT_SOCIAL_AUTO_POST = {
  masterEnabled: false,
  youtubeShorts: false,
  xTwitter: false,
  threads: false,
  tiktok: false,
  beehiivNewsletter: false,
};

const DEFAULT_ROADMAP_ITEMS = [
  {
    id: 'rm-1',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: 'Zero-key Reddit & Hacker News Trend Scout',
    detail: 'Live .json and Firebase API ingestion with 48-hour SHA1 topic deduplication.',
    railOrStack: 'Express Proxy · history.json',
    status: 'done' as const,
  },
  {
    id: 'rm-2',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: '4 Parallel Gemini Multi-Agent Engines & Critic Gate',
    detail: 'Satire Commentary, Vintage Comic, Trend-Jacking Bot, and SEO Directories with >= 8/10 rewrite gate.',
    railOrStack: 'Gemini 4 Hydrogen + 3.1 Flash Lite',
    status: 'done' as const,
  },
  {
    id: 'rm-3',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: 'GitHub Actions Cron, Google Drive Sync & Projections',
    detail: 'Autonomous scheduled rendering workflows, Drive ledger backups, and 12-month revenue projections.',
    railOrStack: 'GitHub Actions · edge-tts · FFmpeg · Drive API',
    status: 'done' as const,
  },
  {
    id: 'rm-4',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: 'First Live YouTube Shorts OAuth Auto-Upload',
    detail: 'Authorize YOUTUBE_TOKEN_JSON secret in GitHub repo for hands-free Shorts publishing + pinned affiliate comments.',
    railOrStack: 'YouTube Data API v3',
    status: 'in_progress' as const,
  },
  {
    id: 'rm-5',
    phase: 'Phase 2 · Revenue Retrieval' as const,
    title: 'Output Chain: Automated Payout & Commission Ingestion',
    detail: 'Pull realized payouts from YouTube AdSense, Amazon Associates, Beehiiv Boosts, and Gumroad/Printful into treasury_ledger.json.',
    railOrStack: 'Stripe Connect · Mercury / Wise Webhooks',
    status: 'planned' as const,
  },
  {
    id: 'rm-6',
    phase: 'Phase 2 · Revenue Retrieval' as const,
    title: 'Automated Profit Split & Live Earnings Sync',
    detail: 'Auto-tag net realized payouts (70% Owner Reserve / 30% Growth Pool) and sync directly to the Overview goal tracker.',
    railOrStack: 'Treasury Ledger · Overview API',
    status: 'planned' as const,
  },
  {
    id: 'rm-7',
    phase: 'Phase 3 · Funds Management' as const,
    title: 'Input Chain: Guarded Virtual Card Budgets for Agents',
    detail: 'Issue capped virtual cards per engine funded strictly from realized profits with hard daily/monthly ceilings.',
    railOrStack: 'Stripe Issuing · Privacy.com · PayPal Business',
    status: 'planned' as const,
  },
  {
    id: 'rm-8',
    phase: 'Phase 3 · Funds Management' as const,
    title: 'ROAS-Gated Campaign Boosts & Kill-Switch Freeze',
    detail: 'Treasury Guard agent boosts only proven winners.json performers on X/TikTok/Beehiiv and freezes all cards when Kill-Switch triggers.',
    railOrStack: 'Treasury Guard · Kill-Switch API',
    status: 'planned' as const,
  },
  {
    id: 'rm-9',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Colab Mode: Virtual Writers Room & Inline Co-Authoring',
    detail: 'Interactive split-canvas where you pitch rough hooks, vote on angles, rewrite beats alongside the Scriptwriter and Ruthless Critic, and lock human edits before rendering.',
    railOrStack: 'Multi-Agent Co-Pilot · Diff & Beat Editor',
    status: 'planned' as const,
  },
  {
    id: 'rm-10',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Live Brainstorm Table & Selectable Agent Personas',
    detail: 'Back-and-forth roundtable with Deadpan Critic, Vintage Historian, and Hook Surgeon personas, shared scratchpad notes, and 1-click export to the Playback Suite.',
    railOrStack: 'Gemini Session Context · winners.json',
    status: 'planned' as const,
  },
  {
    id: 'rm-14',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: '1-Click In-App Workflow Automation & Progress Bar (Free Tier)',
    detail: 'Run Scout -> Multi-Agent -> Playback Queue straight from the app with live SSE progress tracking and $0.00 Free Tier cost telemetry.',
    railOrStack: 'Express SSE · Gemini Free Tier',
    status: 'done' as const,
  },
  {
    id: 'rm-13',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Quality & Cost Tier Toggles (Free Tier live · Colab/Paid pending)',
    detail: 'Draft, Standard, and Cinema quality toggles live for Free Tier workflows; extending per-run token budgets to Colab Writers Room and paid Veo tiers next.',
    railOrStack: 'Model & Render Tier Router · Token Cap',
    status: 'in_progress' as const,
  },
  {
    id: 'rm-11',
    phase: 'Phase 5 · Cinema Craft & Exit Plan' as const,
    title: 'Cinema Craft Guide: Continuity, Pacing & Awesome Video Playbook',
    detail: 'In-app tips, tricks, and prompt templates for AI video continuity (seed/character locking), 2-second visual pattern interrupts, sound risers, and cinematic retention.',
    railOrStack: 'Veo / Gemini Omni · FFmpeg LUTs · Retention Guide',
    status: 'planned' as const,
  },
  {
    id: 'rm-12',
    phase: 'Phase 5 · Cinema Craft & Exit Plan' as const,
    title: 'Sales Agent & Monetized App Exit Strategy (Post-Revenue)',
    detail: 'After revenue streams pass verified 90-day testing, deploy an autonomous Sales Agent for outbound licensing, valuation proof decks (Acquire.com/Flippa), and buyer handoff.',
    railOrStack: 'Verified MRR Ledger · Acquire.com / Outbound Agent',
    status: 'planned' as const,
  },
];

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
  socialAutoPost: DEFAULT_SOCIAL_AUTO_POST,
  defaultQualityTier: 'standard',
  roadmapItems: DEFAULT_ROADMAP_ITEMS,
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
    return {
      ...initial,
      socialGates: getPublicSocialGates(),
    };
  }

  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StudioState>;
    const gates = getPublicSocialGates();
    const anyConnected = gates.some((g) => g.connected);
    const mergedSocialAutoPost = {
      ...DEFAULT_SOCIAL_AUTO_POST,
      ...(parsed.config?.socialAutoPost ?? {}),
    };
    if (!anyConnected) {
      mergedSocialAutoPost.masterEnabled = false;
    }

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
        socialAutoPost: mergedSocialAutoPost,
        roadmapItems: (() => {
          const existing = Array.isArray(parsed.config?.roadmapItems)
            ? parsed.config.roadmapItems
            : [];
          if (existing.length === 0) return DEFAULT_ROADMAP_ITEMS;
          const existingIds = new Set(existing.map((item) => item.id));
          const missingDefaults = DEFAULT_ROADMAP_ITEMS.filter(
            (def) => !existingIds.has(def.id)
          );
          return [...existing, ...missingDefaults];
        })(),
      },
      winners: Array.isArray(parsed.winners) ? parsed.winners : DEFAULT_WINNERS,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      socialGates: gates,
    };
  } catch {
    return {
      config: DEFAULT_CONFIG,
      winners: DEFAULT_WINNERS,
      history: [],
      runs: [],
      socialGates: getPublicSocialGates(),
    };
  }
}

export function saveStudioState(state: StudioState): StudioState {
  ensureDataDir();
  const { socialGates: _omit, ...persistable } = state;
  fs.writeFileSync(STATE_FILE, JSON.stringify(persistable, null, 2), 'utf-8');
  return {
    ...persistable,
    socialGates: getPublicSocialGates(),
  };
}

export function updateStudioConfig(nextConfig: Partial<StudioConfig>): StudioState {
  const current = loadStudioState();
  const nextSocial = {
    ...current.config.socialAutoPost,
    ...(nextConfig.socialAutoPost ?? {}),
  };
  const { connectedCount } = computeSocialConnectionSummary(nextSocial);
  if (connectedCount === 0) {
    nextSocial.masterEnabled = false;
  }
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
      socialAutoPost: nextSocial,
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
