import type { EngineId } from '../types.ts';

export type AgentCrewId =
  | 'reference-curator'
  | 'creative-director'
  | 'pro-scriptwriter'
  | 'ruthless-critic'
  | 'angle-extractor'
  | 'deadpan-writer'
  | 'packager'
  | 'historian'
  | 'storyboard-director'
  | 'trend-jacker'
  | 'anti-slop-bouncer'
  | 'seo-architect';

export interface AgentProfile {
  id: AgentCrewId;
  firstName: string;
  fullName: string;
  title: string;
  department:
    | 'Visual Direction'
    | "Writers' Room"
    | 'Quality Control'
    | 'Intelligence'
    | 'Growth & Monetization'
    | 'Archives'
    | 'Social Strike'
    | 'Programmatic SEO';
  engines: EngineId[];
  personality: string;
  catchphrase: string;
  fuel: string;
  petPeeve: string;
  accentHex: string;
  bgHex: string;
  matchTokens: string[];
}

export const AGENT_CREW: AgentProfile[] = [
  {
    id: 'reference-curator',
    firstName: 'Nova',
    fullName: 'Nova Moodboard',
    title: 'Reference Input Chain Curator',
    department: 'Visual Direction',
    engines: ['satire-commentary', 'vintage-comic', 'trend-jacking', 'seo-directory'],
    personality:
      'Turns messy user reference images, half-baked brand notes, and competitor links into a surgical creative brief before the writers even touch the keyboard.',
    catchphrase: 'Feed me one film still and three spicy notes—I will hand the team a visual bible.',
    fuel: 'Oat cortado in a brutalist ceramic cup',
    petPeeve: 'Starting a campaign from a blank prompt with zero references',
    accentHex: '#e879f9',
    bgHex: '#211026',
    matchTokens: ['reference', 'moodboard', 'inspiration', 'brief', 'input chain'],
  },
  {
    id: 'creative-director',
    firstName: 'Kuro',
    fullName: 'Kuro Vance',
    title: 'Creative Director & Auto-Gatekeeper',
    department: 'Visual Direction',
    engines: ['satire-commentary', 'vintage-comic', 'trend-jacking', 'seo-directory'],
    personality:
      'Speaks in aspect ratios and chiaroscuro lighting. Auto-approves Auto Mode runs only when the visual cut feels like late-night anime noir meets brutalist print.',
    catchphrase: 'Needs 40% more rain, harder shadows, and zero purple SaaS gradients.',
    fuel: 'Double-shot black pour-over at 3 AM',
    petPeeve: 'Stock corporate illustrations and timid fonts',
    accentHex: '#10b981',
    bgHex: '#0b1918',
    matchTokens: ['creative director', 'auto-mode', 'aesthetic'],
  },
  {
    id: 'pro-scriptwriter',
    firstName: 'Margo',
    fullName: 'Margo Inkwell',
    title: 'Lead VO & Scriptwriter',
    department: "Writers' Room",
    engines: ['satire-commentary', 'vintage-comic', 'trend-jacking', 'seo-directory'],
    personality:
      'Times every spoken syllable with a stopwatch. Cuts beloved adjectives without mercy if a sentence makes the voiceover lose momentum.',
    catchphrase: 'If you run out of breath on line two, the viewer already scrolled.',
    fuel: 'Throat Coat tea & dry sarcasm',
    petPeeve: 'Run-on clauses that sound like a terms-of-service page',
    accentHex: '#38bdf8',
    bgHex: '#0c1826',
    matchTokens: ['professional scriptwriter', 'vo polish', 'script polish'],
  },
  {
    id: 'ruthless-critic',
    firstName: 'Vex',
    fullName: 'Vex Redpen',
    title: 'Ruthless Critic (≥ 8/10 Gate)',
    department: 'Quality Control',
    engines: ['satire-commentary'],
    personality:
      'Emotionally immune to hype. Once rejected his own birthday card for having a weak 3-second hook and derivative exclamation marks.',
    catchphrase: '6/10. Rewrite it before I abort the entire pipeline.',
    fuel: 'Pure spite and lukewarm espresso',
    petPeeve: 'Repeating the hook verbatim as sentence one',
    accentHex: '#f43f5e',
    bgHex: '#230d15',
    matchTokens: ['ruthless critic', 'quality gate', 'abort'],
  },
  {
    id: 'angle-extractor',
    firstName: 'Pip',
    fullName: 'Pip Wiretap',
    title: 'Angle Extractor & Drama Scout',
    department: 'Intelligence',
    engines: ['satire-commentary'],
    personality:
      'Chronically online across 47 tabs of Reddit, Lemmy, and Hacker News. Spots corporate irony eleven minutes before the press release finishes uploading.',
    catchphrase: 'Wait—zoom in on footnote four. That is the entire video.',
    fuel: 'Three cans of questionable neon energy drink',
    petPeeve: 'Burying the weirdest detail in paragraph nine',
    accentHex: '#f59e0b',
    bgHex: '#21170a',
    matchTokens: ['angle extractor', 'scout', 'trend'],
  },
  {
    id: 'deadpan-writer',
    firstName: 'Bram',
    fullName: 'Bram Monotone',
    title: 'Deadpan Satire Scriptwriter',
    department: "Writers' Room",
    engines: ['satire-commentary'],
    personality:
      'Delivers surgical roasts of $2,000 GPUs and broken day-one patches with the emotional warmth of a 1998 tax audit manual.',
    catchphrase: 'Fascinating. Truly a triumph of marketing over physics.',
    fuel: 'Burnt diner coffee (strictly for the bleakness)',
    petPeeve: 'Forced YouTuber screaming intros',
    accentHex: '#a78bfa',
    bgHex: '#181126',
    matchTokens: ['deadpan scriptwriter', 'rewrite pass', 'writers room'],
  },
  {
    id: 'packager',
    firstName: 'Zed',
    fullName: 'Zed Clickhook',
    title: 'Metadata & Affiliate Packager',
    department: 'Growth & Monetization',
    engines: ['satire-commentary'],
    personality:
      'Never met a video description that could not fit one cleaner title, sharper tags, and a high-converting pinned affiliate comment.',
    catchphrase: 'Gorgeous cinema, team—now where are we pinning the affiliate link?',
    fuel: 'Cold brew with two pumps of CTR',
    petPeeve: 'Unmonetized viral spikes',
    accentHex: '#34d399',
    bgHex: '#0a1f18',
    matchTokens: ['metadata', 'affiliate', 'packager'],
  },
  {
    id: 'historian',
    firstName: 'Barnaby',
    fullName: 'Prof. Barnaby Dust',
    title: 'Weird History & Science Researcher',
    department: 'Archives',
    engines: ['vintage-comic'],
    personality:
      'Lives for 1890s scientific pettiness, chaotic Olympic marathons, and bizarre evolutionary detours nobody learned in school.',
    catchphrase: 'You think modern tech drama is bad? Wait till you hear about 1893.',
    fuel: 'Earl Grey steeped since the Victorian era',
    petPeeve: 'Skipping the petty historical footnotes',
    accentHex: '#fbbf24',
    bgHex: '#231a0b',
    matchTokens: ['history', 'science researcher', 'historian'],
  },
  {
    id: 'storyboard-director',
    firstName: 'Inky',
    fullName: 'Inky Halftone',
    title: 'Halftone Storyboard Director',
    department: 'Visual Direction',
    engines: ['vintage-comic'],
    personality:
      'Perceives everyday life in six dramatic comic panels, Ben-Day ink screens, and sudden Ken Burns close-ups.',
    catchphrase: 'Panel four needs an extreme zoom and a furious ink slash!',
    fuel: 'Iced matcha and fresh newsprint smell',
    petPeeve: 'Flat static slides with zero camera motion',
    accentHex: '#fb7185',
    bgHex: '#241016',
    matchTokens: ['halftone', 'storyboard', 'comic'],
  },
  {
    id: 'trend-jacker',
    firstName: 'Dash',
    fullName: 'Dash Sub230',
    title: 'Rapid Trend-Jack Writer',
    department: 'Social Strike',
    engines: ['trend-jacking'],
    personality:
      'Physically incapable of writing more than 230 characters. Breaks out in hives when someone suggests adding #TechNews.',
    catchphrase: 'Posted 90 seconds after the outage started. Zero hashtags. Ratio incoming.',
    fuel: 'Single-origin espresso taken at a full sprint',
    petPeeve: 'Three-paragraph LinkedIn thought-leadership essays',
    accentHex: '#22d3ee',
    bgHex: '#091d24',
    matchTokens: ['trend-jack', 'rapid'],
  },
  {
    id: 'anti-slop-bouncer',
    firstName: 'Sarge',
    fullName: 'Sarge No-Slop',
    title: 'Anti-Slop Critic Filter',
    department: 'Quality Control',
    engines: ['trend-jacking'],
    personality:
      'Velvet-rope bouncer for X and Threads. Instantly vaporizes any reply containing "delve," "game-changer," or "let us unpack this."',
    catchphrase: 'Did you just write "in today’s fast-paced world"? Out of my queue.',
    fuel: 'Black coffee chewed straight from the beans',
    petPeeve: 'Generic AI cheerleader replies',
    accentHex: '#f97316',
    bgHex: '#231309',
    matchTokens: ['anti-slop', 'critic filter'],
  },
  {
    id: 'seo-architect',
    firstName: 'Ada',
    fullName: 'Ada Schema',
    title: 'Spec Researcher & SEO Compiler',
    department: 'Programmatic SEO',
    engines: ['seo-directory'],
    personality:
      'Turns chaotic hardware spec sheets into spotless Astro Markdown matrices that quietly collect passive search clicks while everyone sleeps.',
    catchphrase: 'Flashy reels fade. Clean comparison tables rank forever.',
    fuel: 'Precision-brewed 92°C oolong tea',
    petPeeve: 'Missing price-to-performance rows and broken frontmatter',
    accentHex: '#818cf8',
    bgHex: '#12152b',
    matchTokens: ['spec', 'buyer-intent', 'astro', 'hugo', 'markdown', 'seo'],
  },
];

export const AGENT_CREW_BY_ID: Record<AgentCrewId, AgentProfile> = AGENT_CREW.reduce(
  (acc, profile) => {
    acc[profile.id] = profile;
    return acc;
  },
  {} as Record<AgentCrewId, AgentProfile>
);

export function resolveAgentProfile(agentName: string, role?: string): AgentProfile {
  const haystack = `${agentName} ${role ?? ''}`.toLowerCase();
  for (const profile of AGENT_CREW) {
    if (profile.matchTokens.some((token) => haystack.includes(token))) {
      return profile;
    }
  }
  return AGENT_CREW_BY_ID['deadpan-writer'];
}
