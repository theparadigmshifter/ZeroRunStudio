import type { EngineId, OnlineChannelId, QualityTier } from '../types.ts';

export interface OnlineChannelMeta {
  id: OnlineChannelId;
  label: string;
  shortLabel: string;
  accentClass: string;
}

export const ONLINE_CHANNELS: OnlineChannelMeta[] = [
  {
    id: 'youtubeShorts',
    label: 'YouTube Shorts',
    shortLabel: 'YT Shorts',
    accentClass: 'text-red-300 border-red-500/40 bg-red-500/10',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TikTok',
    accentClass: 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10',
  },
  {
    id: 'xTwitter',
    label: 'X / Twitter',
    shortLabel: 'X',
    accentClass: 'text-sky-300 border-sky-500/40 bg-sky-500/10',
  },
  {
    id: 'threads',
    label: 'Threads',
    shortLabel: 'Threads',
    accentClass: 'text-indigo-300 border-indigo-500/40 bg-indigo-500/10',
  },
  {
    id: 'beehiivNewsletter',
    label: 'Beehiiv Dispatch',
    shortLabel: 'Beehiiv',
    accentClass: 'text-amber-300 border-amber-500/40 bg-amber-500/10',
  },
];

export function getOnlineChannelMeta(id: OnlineChannelId): OnlineChannelMeta {
  return ONLINE_CHANNELS.find((c) => c.id === id) ?? ONLINE_CHANNELS[0];
}

export type CreationTeamPresetId = 'core' | 'full' | 'lean';
export type CreationQualityPresetId = 'default' | 'draft' | 'supercharged' | 'cinema';

export interface CreationTeamPreset {
  id: CreationTeamPresetId;
  label: string;
  summary: string;
  directive: string;
}

export const CREATION_TEAM_PRESETS: CreationTeamPreset[] = [
  {
    id: 'core',
    label: 'Core Studio Crew',
    summary: 'Writers Room + Ruthless Critic + Creative Director',
    directive: 'Standard core writers room with ruthless critic gate (>= 8/10) and visual pacing.',
  },
  {
    id: 'full',
    label: 'Full Crew + Hired Specialists',
    summary: 'All core agents + every on-duty hired specialist',
    directive:
      'All-hands studio blitz: weave on-duty specialist domain references, sharp hooks, and maximum craft.',
  },
  {
    id: 'lean',
    label: 'Lean Fast Crew',
    summary: 'Punchy hook writer + fast pass critic',
    directive: 'Fast, tight, high-retention punchy execution with minimal fluff.',
  },
];

export interface CreationQualityPreset {
  id: CreationQualityPresetId;
  label: string;
  qualityTier: QualityTier;
  productionDial: number;
  etaMs: number;
  etaLabel: string;
  costNote: string;
}

export const CREATION_QUALITY_PRESETS: CreationQualityPreset[] = [
  {
    id: 'default',
    label: 'Default · Balanced',
    qualityTier: 'standard',
    productionDial: 65,
    etaMs: 22000,
    etaLabel: '~22s',
    costNote: '$0 Free Tier',
  },
  {
    id: 'draft',
    label: 'Draft · Fast Pass',
    qualityTier: 'draft',
    productionDial: 30,
    etaMs: 13000,
    etaLabel: '~13s',
    costNote: '$0 Fastest',
  },
  {
    id: 'supercharged',
    label: 'Supercharged · $0 Max',
    qualityTier: 'standard',
    productionDial: 78,
    etaMs: 28000,
    etaLabel: '~28s',
    costNote: '$0 Max Craft',
  },
  {
    id: 'cinema',
    label: 'Cinema · Max Wallet',
    qualityTier: 'cinema',
    productionDial: 94,
    etaMs: 36000,
    etaLabel: '~36s',
    costNote: 'Pro / Cinema',
  },
];

export interface PremadeCreationBrief {
  id: string;
  engineId: EngineId;
  title: string;
  subject: string;
  angle: string;
  teamPreset: CreationTeamPresetId;
  qualityPreset: CreationQualityPresetId;
  defaultChannels: OnlineChannelId[];
  sourceCommunity: string;
}

export const PREMADE_CREATION_DEFAULTS: PremadeCreationBrief[] = [
  {
    id: 'premade-satire-gpu',
    engineId: 'satire-commentary',
    title: 'GPU Marketing vs. Real Frame Rates',
    subject: 'New $1,999 graphics card promises 4x AI frames while requiring a dedicated power plant',
    angle: 'Deadpan satire contrasting glossy keynote graphs with a gamer melting their bedroom breaker.',
    teamPreset: 'core',
    qualityPreset: 'default',
    defaultChannels: ['youtubeShorts', 'tiktok'],
    sourceCommunity: 'r/nvidia',
  },
  {
    id: 'premade-comic-heist',
    engineId: 'vintage-comic',
    title: 'The 1911 Mona Lisa Stroll-Out Heist',
    subject: 'How a handyman casually hid in a Louvre broom closet and walked out with the Mona Lisa under his coat',
    angle: '6-panel pulp noir comic narration with crisp historical punchlines and vintage halftone drama.',
    teamPreset: 'full',
    qualityPreset: 'supercharged',
    defaultChannels: ['youtubeShorts', 'tiktok'],
    sourceCommunity: 'r/todayilearned',
  },
  {
    id: 'premade-music-dnb',
    engineId: 'music-electronic-gear',
    title: 'Why 90s Jungle Breaks Still Wreck Modern Mixes',
    subject: 'The 6-second Amen Break drum solo from 1969 that accidentally built modern Drum & Bass and Electronic music',
    angle: 'Producer breakdown of transient snap, hardware sampler grit, and why modern quantized loops feel sterile.',
    teamPreset: 'full',
    qualityPreset: 'default',
    defaultChannels: ['youtubeShorts', 'xTwitter'],
    sourceCommunity: 'r/edmproduction',
  },
  {
    id: 'premade-trend-saas',
    engineId: 'trend-jacking',
    title: 'AI Wrapper Launch Thread Roast',
    subject: 'Another $49/month AI productivity app launches as a glorified prompt box over a notes page',
    angle: 'Sharp, zero-hashtag contrarian take built for high quote-tweet velocity and reply funnel conversion.',
    teamPreset: 'lean',
    qualityPreset: 'draft',
    defaultChannels: ['xTwitter', 'threads'],
    sourceCommunity: 'Hacker News',
  },
  {
    id: 'premade-seo-handhelds',
    engineId: 'seo-directory',
    title: 'Best Pocket Retro Handhelds Under $120 (2026)',
    subject: 'Comparing the top pocketable Linux and Android retro gaming handhelds under $120 for commuters',
    angle: 'Honest spec-vs-ergonomics buyer verdict with clear affiliate slots and FAQ answers.',
    teamPreset: 'core',
    qualityPreset: 'default',
    defaultChannels: ['beehiivNewsletter', 'xTwitter'],
    sourceCommunity: 'r/SBCGaming',
  },
];

export const REJECTION_REASON_CHIPS: Array<{ id: string; label: string; rule: string }> = [
  {
    id: 'generic-slop',
    label: 'Too generic / AI slop',
    rule: 'Cut cliché buzzwords, generic filler intros, and predictable AI phrasing; use specific concrete details.',
  },
  {
    id: 'weak-hook',
    label: 'Weak opening hook',
    rule: 'Open on the sharpest conflict, absurdity, or payoff in the first 6 words — never warm up slowly.',
  },
  {
    id: 'wrong-tone',
    label: 'Wrong tone / pacing',
    rule: 'Tighten sentence cadence to match the studio voice — dry, punchy, and rhythmically varied.',
  },
  {
    id: 'off-brand-visuals',
    label: 'Off-brand visuals',
    rule: 'Keep visual beats bold, high-contrast, and aligned with the campaign palette instead of bland slides.',
  },
  {
    id: 'too-wordy',
    label: 'Too long / wordy',
    rule: 'Trim 20-30% of excess explanation; keep lines short and spoken-ready for rapid short-form retention.',
  },
  {
    id: 'off-topic',
    label: 'Missed the real angle',
    rule: 'Stay locked onto the user’s core premise and real-world tension rather than drifting into tangents.',
  },
];

export function buildRejectionAvoidRule(selectedChipIds: string[], customNote: string): string {
  const chipRules = REJECTION_REASON_CHIPS.filter((c) => selectedChipIds.includes(c.id)).map(
    (c) => c.rule
  );
  const noteClean = customNote.trim();
  if (chipRules.length === 0 && !noteClean) {
    return 'Avoid repeating the flat hook, pacing, and phrasing from the rejected draft.';
  }
  return [...chipRules, noteClean ? `Director instruction: ${noteClean}` : null]
    .filter(Boolean)
    .join(' ');
}
