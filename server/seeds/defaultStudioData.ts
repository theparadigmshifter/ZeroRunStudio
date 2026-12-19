import type {
  AiBudgetConfig,
  MusicDistributionState,
  StudioConfig,
  VibeCheckpoint,
  WinnerEntry,
} from '../../src/types.ts';
import { DEFAULT_CUSTOM_ENGINES } from '../../src/lib/engineRegistry.ts';
import { ENRICHED_DEFAULT_ROADMAP_ITEMS } from './defaultRoadmap.ts';

export const DEFAULT_AI_BUDGET: AiBudgetConfig = {
  dailyCallLimit: 200,
  dailyTokenLimit: 500000,
  monthlyHardUsdCeiling: 0,
  paidFallbackOnFreeFail: true,
};

export const DEFAULT_REVENUE_GOALS = {
  monthlyGoalUsd: 1500,
  earningsByEngine: {
    satireCommentary: 0,
    vintageComic: 0,
    trendJacking: 0,
    seoDirectory: 0,
  },
  customEngineEarnings: {} as Record<string, number>,
  projectionScenario: 'base' as const,
  avgViewsPerPost: 4500,
  blendedRpmUsd: 2.4,
  streamAssumptions: {
    musicMonthlyStreams: 18000,
    musicBandcampUnits: 14,
    musicSyncDealsPerYear: 2,
    pluginMonthlyUnits: 18,
    pluginPriceUsd: 39,
  },
};

export const DEFAULT_SOCIAL_AUTO_POST = {
  masterEnabled: false,
  youtubeShorts: false,
  xTwitter: false,
  threads: false,
  tiktok: false,
  beehiivNewsletter: false,
};

export const DEFAULT_CONFIG: StudioConfig = {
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
  aiBudget: DEFAULT_AI_BUDGET,
  defaultQualityTier: 'standard',
  roadmapItems: ENRICHED_DEFAULT_ROADMAP_ITEMS,
  hiredAgents: [],
  customEngines: DEFAULT_CUSTOM_ENGINES,
  engineOverrides: {},
  rejectedLessons: [],
};

export const DEFAULT_WINNERS: WinnerEntry[] = [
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

export function getDefaultMusicDistributionState(): MusicDistributionState {
  const nowIso = new Date().toISOString();
  const in35Days = new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const in14Days = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  return {
    releases: [
      {
        id: 'rel-paradigm-signal',
        title: 'Paradigm Signal (174 VIP)',
        releaseType: 'Single',
        subgenre: 'Liquid DnB',
        bpm: 174,
        musicalKey: 'F minor',
        releaseDate: in35Days,
        distributor: 'DistroKid / Label Engine',
        isrc: 'US-PSH-26-00101',
        status: 'mastered',
        moodNotes:
          'Deep rolling liquid sub at 44 Hz, lush Rhodes breakdown, crisp chopped amen top, vocal texture pad. Built for late-night drives, gaming trailers, and Spotify Liquid DnB editorial.',
        bandcampUrl: 'https://paradigmshifterdnb.bandcamp.com',
        spotifyUrl: '',
        checklist: {
          master24BitReady: true,
          instrumentalAndStemsReady: true,
          isrcAndUpcAssigned: true,
          proAndSplitsCleared: true,
          oneStopSyncCleared: true,
          spotifyEditorialPitched: false,
          tiktok3HooksCut: false,
          bandcampVipLive: false,
          syncOneSheetReady: false,
        },
        updatedAt: nowIso,
      },
      {
        id: 'rel-neon-subroutine',
        title: 'Neon Subroutine',
        releaseType: 'Single',
        subgenre: 'Roller / Techstep',
        bpm: 174,
        musicalKey: 'F# minor',
        releaseDate: in14Days,
        distributor: 'DistroKid',
        isrc: 'US-PSH-26-00102',
        status: 'submitted_to_distro',
        moodNotes:
          'Dark minimal roller, tight 90 Hz punchy kick + mono sub split, subtle neuro mid-bass movement, clean 32-bar DJ intro and 3:25 streaming edit.',
        bandcampUrl: 'https://paradigmshifterdnb.bandcamp.com',
        spotifyUrl: '',
        checklist: {
          master24BitReady: true,
          instrumentalAndStemsReady: true,
          isrcAndUpcAssigned: true,
          proAndSplitsCleared: true,
          oneStopSyncCleared: true,
          spotifyEditorialPitched: true,
          tiktok3HooksCut: true,
          bandcampVipLive: false,
          syncOneSheetReady: true,
        },
        updatedAt: nowIso,
      },
    ],
    outreach: [
      {
        id: 'out-spotify-liquid',
        name: 'Spotify for Artists · Editorial Pitch (Massive Drum & Bass / Liquid)',
        channel: 'Spotify Playlist',
        contactHandle: 'artists.spotify.com (4+ weeks pre-release)',
        releaseId: 'rel-paradigm-signal',
        status: 'to_pitch',
        pitchNote: 'Submit 28+ days ahead with exact subgenre, F minor liquid mood, and Bandcamp/TikTok push plan.',
        nextFollowUpDate: in7Days,
        updatedAt: nowIso,
      },
      {
        id: 'out-sync-gaming',
        name: 'Sci-Fi & Racing Game Sync Supervisors (One-Stop Stems)',
        channel: 'Sync Agency',
        contactHandle: 'Music Supervisor Pitch List · One-Stop Master + Pub',
        releaseId: 'rel-neon-subroutine',
        status: 'pitched',
        pitchNote: 'Sent 24-bit WAV + instrumental + 4 stems (drums/bass/other/vox) with 100% one-stop clearance.',
        nextFollowUpDate: in7Days,
        updatedAt: nowIso,
      },
      {
        id: 'out-tiktok-dnb-creators',
        name: 'DnB Mix / CRT Visualizer Short-Form Series',
        channel: 'TikTok Creator',
        contactHandle: '@paradigmshifterdnb + 10 DnB shuffle / DJ creators',
        releaseId: 'rel-neon-subroutine',
        status: 'follow_up',
        pitchNote: 'Pair Vibe Selectha CRT Clean Capture visual with 15s drop-switch reveal and pre-save link in bio.',
        nextFollowUpDate: in7Days,
        updatedAt: nowIso,
      },
    ],
    updatedAt: nowIso,
  };
}

export function getDefaultVibeCheckpoints(): VibeCheckpoint[] {
  return [
    {
      id: 'vibe-cp-liquid-174',
      name: 'Liquid 174 · Clean Drop Baseline',
      trackLabel: 'Demo Beat 174 BPM',
      vibeState: 'zone',
      bpm: 174,
      lufsShort: -9.4,
      declutterDb: -0.8,
      note: 'Sub sits cleanly around 45 Hz; auto-declutter only kisses 350 Hz when pads swell.',
      masterParams: {
        enabled: true,
        matchLevel: true,
        autoDeclutter: true,
        preset: 'liquid',
        subDb: 1.5,
        mudCutDb: -2.0,
        presenceDb: 1.0,
        airDb: 1.5,
        glue: 0.35,
        drive: 0.2,
        targetLufs: -9.0,
      },
      createdAt: new Date().toISOString(),
    },
  ];
}
