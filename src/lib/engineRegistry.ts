import type {
  BuiltInEngineId,
  EngineIconKey,
  EngineId,
  RevenueEngineDefinition,
  StudioConfig,
} from '../types.ts';

export const BUILT_IN_ENGINE_IDS: BuiltInEngineId[] = [
  'satire-commentary',
  'vintage-comic',
  'trend-jacking',
  'seo-directory',
];

export interface EngineArchetypeOption {
  id: BuiltInEngineId;
  label: string;
  outputType: string;
  description: string;
  isVideo: boolean;
}

export const ENGINE_ARCHETYPE_OPTIONS: EngineArchetypeOption[] = [
  {
    id: 'satire-commentary',
    label: 'Short-Form Video Commentary (9:16)',
    outputType: 'Playable Video + VO + Captions + Pinned Link',
    description:
      'Angle Extractor -> 3 Script Drafts -> Ruthless Critic (>=8/10) -> VO Polish -> Creative Director -> Packager.',
    isVideo: true,
  },
  {
    id: 'vintage-comic',
    label: '6-Panel Visual Storyboard Video',
    outputType: '6-Panel Illustrated Video + Narration + Poster CTA',
    description:
      'Archivist -> 60s Narrator -> 6-Panel Visual Storyboard -> Critic Gate -> Creative Director.',
    isVideo: true,
  },
  {
    id: 'trend-jacking',
    label: 'Rapid Social Trend-Jacking Thread',
    outputType: 'X / Threads Post + Newsletter Auto-Reply Funnel',
    description:
      'Spike Extractor -> 5 Hot Takes -> Anti-Slop Critic Filter -> Funnel Packager.',
    isVideo: false,
  },
  {
    id: 'seo-directory',
    label: 'Programmatic SEO Comparison Page',
    outputType: 'Spec Matrix + Pros/Cons Verdict + FAQ Markdown',
    description:
      'Keyword Architect -> Product Matrix -> Critic Review -> Astro/Hugo Markdown Export.',
    isVideo: false,
  },
];

export const ENGINE_ICON_OPTIONS: Array<{ key: EngineIconKey; label: string }> = [
  { key: 'music', label: 'Music & Synth' },
  { key: 'tv', label: 'Video & Broadcast' },
  { key: 'book', label: 'Comic & Story' },
  { key: 'zap', label: 'Trend Bolt' },
  { key: 'spreadsheet', label: 'SEO Matrix' },
  { key: 'cpu', label: 'Tech & Hardware' },
  { key: 'mic', label: 'Podcast & Audio' },
  { key: 'sparkles', label: 'Creative Lab' },
  { key: 'flame', label: 'Viral Culture' },
  { key: 'globe', label: 'Global Niche' },
];

export const ENGINE_ACCENT_SWATCHES = [
  { label: 'Emerald', hex: '#10b981' },
  { label: 'Synth Cyan', hex: '#06b6d4' },
  { label: 'Amber Gold', hex: '#f59e0b' },
  { label: 'Neon Rose', hex: '#f43f5e' },
  { label: 'Electric Violet', hex: '#8b5cf6' },
  { label: 'Sky Blue', hex: '#38bdf8' },
];

export const BUILT_IN_ENGINES: RevenueEngineDefinition[] = [
  {
    id: 'satire-commentary',
    code: '01',
    name: 'Satirical Gaming & Tech Commentary',
    shortLabel: '01. Satire Commentary',
    niche: 'r/GTA6 · r/gaming · r/nvidia',
    monetization: 'YouTube Shorts · Amazon Associates · Waitlist',
    yieldNote: 'Day-1 Affiliate Links',
    summary:
      'Path of least resistance: 3-agent writers room with Ruthless Critic (>= 8/10) quality gate, edge-tts pacing, and pinned affiliate comment.',
    baseArchetype: 'satire-commentary',
    topicsCovered: ['Gaming Drama', 'GPU & PC Hardware', 'Tech Industry Satire'],
    targetCommunities: ['GTA6', 'gaming', 'nvidia'],
    teamVoiceDirective:
      'Deadpan, razor-sharp satirical commentary on tech and gaming absurdity. Crisp short sentences built for 9:16 retention and punchy voiceover delivery.',
    inputLabel: 'Trending Thread or Tech Drama Topic',
    placeholder: 'e.g. NVIDIA announces $1,999 RTX GPU requiring a nuclear power plant',
    presets: [
      'GTA 6 trailer physics breakdown sparks 40-page forum debate on puddle reflections',
      'GPU maker charges $1,599 for 12GB VRAM while marketing AI frame interpolation',
      'Live-service game shuts down servers 14 days after selling $100 deluxe edition',
    ],
    iconKey: 'tv',
    accentColor: '#10b981',
    isBuiltIn: true,
    enabled: true,
  },
  {
    id: 'vintage-comic',
    code: '02',
    name: 'Vintage Comic History & Science',
    shortLabel: '02. Vintage Comic',
    niche: 'r/todayilearned · Historical Rivalries',
    monetization: 'Evergreen AdSense · Printful / Gumroad Posters',
    yieldNote: 'High Evergreen RPM',
    summary:
      'Transforms bizarre historical conflicts and evolutionary facts into 6-panel 1890s halftone comic storyboards with pan/zoom directives.',
    baseArchetype: 'vintage-comic',
    topicsCovered: ['Historical Rivalries', 'Weird Science', 'Dark Etymology'],
    targetCommunities: ['todayilearned', 'history', 'science'],
    teamVoiceDirective:
      '1890s woodcut & vintage editorial narrator. Theatrical, historically vivid storytelling broken into 6 cinematic halftone panels.',
    inputLabel: 'Historical Rivalry, Evolution Fact, or Dark Etymology',
    placeholder: 'e.g. Thomas Edison vs Nikola Tesla and the 1890s War of the Currents',
    presets: [
      'The 1890s War of the Currents: Tesla vs Edison pettiness escalated to public spectacles',
      'How ancient humans bred aggressive wild Aurochs into modern dairy cattle',
      'The bizarre 1904 St. Louis Olympic Marathon that descended into utter chaos',
    ],
    iconKey: 'book',
    accentColor: '#f59e0b',
    isBuiltIn: true,
    enabled: true,
  },
  {
    id: 'trend-jacking',
    code: '03',
    name: 'Autonomous Trend-Jacking Bot',
    shortLabel: '03. Trend-Jacking Bot',
    niche: 'Hacker News · Breaking Tech Drama',
    monetization: 'X & Threads · Beehiiv Boosts · Startup Funnel',
    yieldNote: 'Paid Per Subscriber',
    summary:
      'Rapid writer plus anti-slop critic filter that discards generic takes and pairs sharp one-liners with a newsletter reply funnel.',
    baseArchetype: 'trend-jacking',
    topicsCovered: ['Breaking Startup News', 'Developer Culture', 'AI & Open Source'],
    targetCommunities: ['Hacker News', 'programming', 'startups'],
    teamVoiceDirective:
      'Ultra-concise, zero-fluff insider tech takes. Reject corporate platitudes; pair one killer observation with a natural newsletter funnel.',
    inputLabel: 'Breaking Hacker News or Social Trend Spike',
    placeholder: 'e.g. Major SaaS vendor doubles enterprise pricing after open-source fork trends #1',
    presets: [
      'Open-source database fork overtakes corporate parent on GitHub in 48 hours',
      'Cloud provider charges $400/month for a single checkbox feature previously free',
      'AI coding startup raises $90M to wrap a shell script in a subscription modal',
    ],
    iconKey: 'zap',
    accentColor: '#38bdf8',
    isBuiltIn: true,
    enabled: true,
  },
  {
    id: 'seo-directory',
    code: '04',
    name: 'Programmatic SEO Comparison Directories',
    shortLabel: '04. SEO Directories',
    niche: 'High-Intent Hardware & SaaS Queries',
    monetization: 'Cloudflare Pages · Amazon & SaaS Referrals',
    yieldNote: 'Passive Search Intent',
    summary:
      'Compiles spec matrices, pros/cons verdicts, and FAQs into Astro/Hugo-ready Markdown pages for passive search traffic.',
    baseArchetype: 'seo-directory',
    topicsCovered: ['Hardware Buying Guides', 'SaaS Comparisons', 'High-Intent Specs'],
    targetCommunities: ['buildapc', 'selfhosted', 'SaaS'],
    teamVoiceDirective:
      'Data-first technical reviewer. No fluff filler; lead with clear spec matrices, decisive buyer verdicts, and high-converting affiliate slots.',
    inputLabel: 'High-Intent Comparison Keyword or Buying Query',
    placeholder: 'e.g. Best 1440p OLED Gaming Monitors Under $600 in 2026',
    presets: [
      'Best 1440p Gaming GPUs Under $500 in 2026',
      'Best Quiet Mechanical Keyboards for Developers & Streamers',
      'Best Free Self-Hosted Alternatives to Paid SaaS Analytics Tools',
    ],
    iconKey: 'spreadsheet',
    accentColor: '#8b5cf6',
    isBuiltIn: true,
    enabled: true,
  },
];

export const DEFAULT_MUSIC_ENGINE: RevenueEngineDefinition = {
  id: 'music-electronic-gear',
  code: '05',
  name: 'MUSIC',
  shortLabel: '05. MUSIC',
  niche: 'Electronic Music · Music Production · Futuristic Music Gear',
  monetization: 'YouTube Shorts · Sweetwater & Amazon Gear Links · Sample Pack Funnel',
  yieldNote: 'High-Ticket Synth & Gear Affiliates',
  summary:
    'Electronic music & production studio team covering futuristic synths, DAW workflows, modular Eurorack hardware, spatial sound design, and electronic music culture.',
  baseArchetype: 'satire-commentary',
  topicsCovered: ['Electronic Music', 'Music Production', 'Futuristic Music Gear'],
  targetCommunities: ['synthesizers', 'electronicmusic', 'WeAreTheMusicMakers', 'edmproduction'],
  teamVoiceDirective:
    'You are the 05. MUSIC specialist desk covering Electronic Music, Music Production, and Futuristic Music Gear. Write with genuine producer & sound-designer fluency (analog/FM synthesis, Eurorack patching, grooveboxes, polyrhythmic drum programming, MPE expressive controllers, AI stem tools, tactile studio ergonomics). Keep pacing kinetic and engaging for short-form video, avoid generic music-blog clichés, and naturally tie into gear/plugin affiliate links.',
  inputLabel: 'Electronic Music, Production Workflow, or Futuristic Gear Topic',
  placeholder:
    'e.g. Why this $1,800 sci-fi modular groovebox has electronic producers rethinking live sets',
  presets: [
    'Why futuristic MPE holographic synth controllers are replacing traditional MIDI keyboards in 2026',
    'Bedroom producers vs $2,000 minimalist pocket synths: genius design or expensive studio sculpture?',
    'How real-time neural stem separation hardware is transforming live electronic DJ & modular sets',
  ],
  iconKey: 'music',
  accentColor: '#06b6d4',
  isBuiltIn: false,
  enabled: true,
};

export const DEFAULT_CUSTOM_ENGINES: RevenueEngineDefinition[] = [DEFAULT_MUSIC_ENGINE];

export function isBuiltInEngineId(id: string): id is BuiltInEngineId {
  return (BUILT_IN_ENGINE_IDS as string[]).includes(id);
}

export function getAllStudioEngines(config?: StudioConfig): RevenueEngineDefinition[] {
  const overrides = config?.engineOverrides ?? {};
  const builtIns = BUILT_IN_ENGINES.map((eng) => {
    const ov = overrides[eng.id];
    if (!ov) return eng;
    return {
      ...eng,
      ...ov,
      id: eng.id,
      isBuiltIn: true,
    };
  });

  const customs =
    config?.customEngines !== undefined ? config.customEngines : DEFAULT_CUSTOM_ENGINES;

  return [
    ...builtIns,
    ...customs.map((eng) => ({
      ...eng,
      isBuiltIn: false,
      enabled: eng.enabled ?? true,
    })),
  ];
}

export function resolveStudioEngine(
  engineId: EngineId,
  config?: StudioConfig
): RevenueEngineDefinition {
  const all = getAllStudioEngines(config);
  return all.find((e) => e.id === engineId) ?? all[0];
}

export function isVideoCapableEngine(engineId: EngineId, config?: StudioConfig): boolean {
  const eng = resolveStudioEngine(engineId, config);
  return eng.baseArchetype === 'satire-commentary' || eng.baseArchetype === 'vintage-comic';
}

export function getNextEngineCode(config?: StudioConfig): string {
  const all = getAllStudioEngines(config);
  let maxNum = all.length;
  for (const eng of all) {
    const parsed = Number.parseInt(eng.code, 10);
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1).padStart(2, '0');
}

export function slugifyEngineId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const suffix = Date.now().toString(36).slice(-4);
  return slug ? `engine-${slug}-${suffix}` : `engine-custom-${suffix}`;
}
