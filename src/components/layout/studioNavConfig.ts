import type React from 'react';
import {
  Activity,
  Compass,
  Film,
  Flame,
  FolderGit2,
  HardDrive,
  ListChecks,
  Map,
  Plug,
  UserPlus,
} from 'lucide-react';
import type { EngineId, StudioState } from '../../types.ts';
import { DEFAULT_CUSTOM_ENGINES } from '../../lib/engineRegistry.ts';

export type StaticStudioView =
  | 'overview'
  | 'review-queue'
  | 'scout'
  | 'playback-suite'
  | 'casting-room'
  | 'roadmap'
  | 'social-gates'
  | 'ledgers'
  | 'google-drive'
  | 'github-kit';

export type StudioView = StaticStudioView | EngineId;

export const STATIC_NAV_ITEMS: Array<{
  id: StaticStudioView;
  label: string;
  group: 'command' | 'deploy';
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview & Library', group: 'command', icon: Activity },
  { id: 'review-queue', label: 'Review & Publish Queue', group: 'command', icon: ListChecks },
  { id: 'scout', label: 'Live Trend Scout', group: 'command', icon: Compass },
  { id: 'playback-suite', label: 'Video Playback Suite', group: 'command', icon: Film },
  { id: 'casting-room', label: 'Casting & Crew', group: 'command', icon: UserPlus },
  { id: 'roadmap', label: 'App Roadmap', group: 'command', icon: Map },
  { id: 'social-gates', label: 'Social & CMS Gates', group: 'deploy', icon: Plug },
  { id: 'ledgers', label: 'Ledgers & AI Usage', group: 'deploy', icon: Flame },
  { id: 'google-drive', label: 'Google Drive', group: 'deploy', icon: HardDrive },
  { id: 'github-kit', label: 'GitHub Actions Kit', group: 'deploy', icon: FolderGit2 },
];

export const OPEN_TABS_STORAGE_KEY = 'zerorun_open_workspace_tabs_v1';

export function buildViewHref(view: StudioView): string {
  return `?view=${encodeURIComponent(view)}`;
}

export function readViewFromUrl(): StudioView {
  try {
    const raw = new URLSearchParams(window.location.search).get('view')?.trim();
    if (raw) return raw as StudioView;
  } catch {
    // Ignore URL parsing errors
  }
  return 'overview';
}

export function loadInitialOpenTabs(initialView: StudioView): StudioView[] {
  try {
    const raw = localStorage.getItem(OPEN_TABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((v): v is StudioView => typeof v === 'string' && v.trim().length > 0)
          .slice(0, 12);
        if (cleaned.length > 0) {
          return cleaned.includes(initialView)
            ? cleaned
            : [...cleaned, initialView].slice(-12);
        }
      }
    }
  } catch {
    // Ignore storage issues
  }
  return initialView === 'overview' ? ['overview'] : ['overview', initialView];
}

export const DEFAULT_FALLBACK_STATE: StudioState = {
  config: {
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
    revenueGoals: {
      monthlyGoalUsd: 1500,
      earningsByEngine: {
        satireCommentary: 0,
        vintageComic: 0,
        trendJacking: 0,
        seoDirectory: 0,
      },
      customEngineEarnings: {},
      projectionScenario: 'base',
      avgViewsPerPost: 4500,
      blendedRpmUsd: 2.4,
    },
    socialAutoPost: {
      masterEnabled: false,
      youtubeShorts: false,
      xTwitter: false,
      threads: false,
      tiktok: false,
      beehiivNewsletter: false,
    },
    aiBudget: {
      dailyCallLimit: 200,
      dailyTokenLimit: 500000,
      monthlyHardUsdCeiling: 0,
      paidFallbackOnFreeFail: true,
      leanTokenMode: true,
    },
    roadmapItems: [],
    customEngines: DEFAULT_CUSTOM_ENGINES,
    engineOverrides: {},
    engineOrder: [],
  },
  winners: [],
  history: [],
  runs: [],
  socialGates: [],
  aiUsageLog: [],
};
