import type { CampaignReferenceInput, ReferenceMaterialItem } from '../types.ts';

const STORAGE_KEY = 'zerorun_campaign_reference_chain_v1';

export const EMPTY_REFERENCE_INPUT: CampaignReferenceInput = {
  campaignName: '',
  brandVoiceNotes: '',
  visualDirectives: '',
  doNotInclude: '',
  items: [],
};

export type InspirationVisualMotif =
  | 'neo-tokyo-rain'
  | 'noir-manga-halftone'
  | 'brutalist-hud'
  | 'vhs-analog-glitch'
  | 'solarpunk-blueprint'
  | 'symmetry-diorama'
  | 'arcade-crt-vector'
  | 'dossier-corkboard';

export type InspirationCategory = 'noir_anime' | 'editorial_tech' | 'retro_weird' | 'ai_fresh';

export interface InspirationVisualPreviewSpec {
  motif: InspirationVisualMotif;
  /** [bg, surface, primary, accent, ink] hex palette */
  palette: [string, string, string, string, string];
  typeSpecimen: string;
  cameraTag: string;
  cadenceLabel: string;
  sampleHook: string;
  vibeTags: string[];
  secondaryMotif?: InspirationVisualMotif;
  secondaryPalette?: [string, string, string, string, string];
}

export interface ReferencePresetPack {
  id: string;
  label: string;
  description: string;
  category: InspirationCategory;
  isAiGenerated?: boolean;
  isMashup?: boolean;
  visual: InspirationVisualPreviewSpec;
  data: CampaignReferenceInput;
}

export const REFERENCE_PRESET_PACKS: ReferencePresetPack[] = [
  {
    id: 'anime-noir-tech',
    label: 'Akira × Neo-Noir Tech Critique',
    description: 'High-contrast anime noir pacing with dry, razor-sharp hardware commentary.',
    category: 'noir_anime',
    visual: {
      motif: 'neo-tokyo-rain',
      palette: ['#070A12', '#131B2E', '#F43F5E', '#10B981', '#F8FAFC'],
      typeSpecimen: 'NEO-TOKYO // 2029',
      cameraTag: '24mm Anamorphic · Rain',
      cadenceLabel: 'Dry Snark · 2.5s Cut',
      sampleHook: 'They shipped a $1,600 brick with neon tape.',
      vibeTags: ['Anime Noir', 'Wet Neon', 'Sharp Critic'],
    },
    data: {
      campaignName: 'Neo-Tokyo Hardware Dispatch',
      brandVoiceNotes:
        'Dry, razor-sharp cultural critic. Short rhythmic punchlines with zero corporate fluff or YouTuber hype.',
      visualDirectives:
        'Akira and Ghost in the Shell inspired dark noir framing, wet neon reflections, brutalist Swiss grid typography, crimson/emerald focal accents.',
      doNotInclude:
        'No "smash that like button", no generic stock smiles, no buzzwords like "game-changer".',
      items: [
        {
          id: 'preset-ref-1',
          kind: 'style_note',
          label: 'Pacing & Cut Cadence',
          content:
            'Open with an absurd concrete number or hardware contradiction in the first 2.5 seconds. Cut to brutalist focal caption on every ironic reveal.',
        },
      ],
    },
  },
  {
    id: 'dark-noir-manga',
    label: 'Dark Noir Manga History',
    description: '1890s ink grit meets Seinen manga shadows and sudden dramatic close-ups.',
    category: 'noir_anime',
    visual: {
      motif: 'noir-manga-halftone',
      palette: ['#0B0A09', '#1D1A17', '#F59E0B', '#E2E8F0', '#FAF7F0'],
      typeSpecimen: 'CHAPTER IV // 1894',
      cameraTag: 'Ink Slash · Halftone',
      cadenceLabel: 'Deadpan Noir · Beat Pause',
      sampleHook: 'In 1894, two rival inventors sued over a haunted lightbulb.',
      vibeTags: ['Seinen Ink', 'Halftone', 'Weird History'],
    },
    data: {
      campaignName: 'Shadows of Strange History',
      brandVoiceNotes:
        'Deadpan Victorian storyteller uncovering petty rivalries and bizarre scientific disasters with dramatic pauses.',
      visualDirectives:
        'Dark noir manga halftone ink slashes, deep charcoal shadow, amber tungsten highlights, dramatic panel zooms.',
      doNotInclude: 'No textbook dryness, no passive voice, no cheerful cartoon colors.',
      items: [
        {
          id: 'preset-ref-2',
          kind: 'style_note',
          label: 'Story Structure',
          content:
            'Panel 1 establishes year & place; Panel 3 delivers the ridiculous escalation; Panel 6 lands an unforgettable ironic twist.',
        },
      ],
    },
  },
  {
    id: 'brutalist-cyber-funnel',
    label: 'Brutalist Futurist Launch',
    description: 'Industrial sci-fi clarity built for high-conviction tech & buyer conversions.',
    category: 'editorial_tech',
    visual: {
      motif: 'brutalist-hud',
      palette: ['#060B10', '#0F1824', '#06B6D4', '#34D399', '#F1F5F9'],
      typeSpecimen: 'SPEC SHEET // 01',
      cameraTag: 'Orthographic HUD · Grid',
      cadenceLabel: 'Blunt Spec Verdict',
      sampleHook: 'Four layers of fake frames cannot hide 8GB of VRAM.',
      vibeTags: ['Swiss Grid', 'HUD Telemetry', 'Spec Roast'],
    },
    data: {
      campaignName: 'Zero-Fluff Tech Brief',
      brandVoiceNotes:
        'Skeptical senior engineer giving blunt, quotable verdicts backed by real specs and price-to-performance math.',
      visualDirectives:
        'Cyberpunk brutalist telemetry HUD, sharp architectural monolith lines, stark monochrome + electric cyan/emerald accent.',
      doNotInclude: 'No hashtags, no LinkedIn cringe, no vague superlatives.',
      items: [
        {
          id: 'preset-ref-3',
          kind: 'copy_sample',
          label: 'Reference Voice Sample',
          content:
            'They charged $1,599 for a benchmark slide that only works when you turn on four layers of fake frames. Here is the card that actually renders pixels.',
        },
      ],
    },
  },
  {
    id: 'vhs-midnight-broadcast',
    label: '1989 Midnight VHS Broadcast',
    description: 'Pirate cable-access grit, tracking lines, and eerie late-night conspiracy wit.',
    category: 'retro_weird',
    visual: {
      motif: 'vhs-analog-glitch',
      palette: ['#0C0714', '#1E1130', '#A855F7', '#22D3EE', '#F8FAFC'],
      typeSpecimen: 'PLAY ▸ SP 02:14',
      cameraTag: 'CRT Tracking · Scanline',
      cadenceLabel: 'Whispered Pirate Radio',
      sampleHook: 'This broadcast aired once at 3:14 AM and vanished.',
      vibeTags: ['Analog VHS', 'Scanlines', 'Cult Mystery'],
    },
    data: {
      campaignName: 'Channel 99 After Hours',
      brandVoiceNotes:
        'Late-night pirate radio host revealing uncanny internet rabbit holes with hypnotic calm and subtle dark humor.',
      visualDirectives:
        '1989 VHS magnetic tape grain, RGB chromatic split, phosphor scanlines, eerie violet and cyan CRT glow, bold OSD timestamp captions.',
      doNotInclude: 'No jumpscare screaming, no shiny modern gradients, no corporate polish.',
      items: [
        {
          id: 'preset-ref-4',
          kind: 'style_note',
          label: 'Broadcast Rhythm',
          content:
            'Start mid-thought like a found tape recording. Drop a crisp timestamp card before every escalating twist.',
        },
      ],
    },
  },
  {
    id: 'wes-diorama-satire',
    label: 'Symmetrical Pastel Diorama',
    description: 'Razor-centered storybook framing paired with polite, devastatingly dry irony.',
    category: 'retro_weird',
    visual: {
      motif: 'symmetry-diorama',
      palette: ['#1B1418', '#2F2227', '#F4A261', '#E76F51', '#FDF4E3'],
      typeSpecimen: 'ACT I · THE FIASCO',
      cameraTag: 'Locked 1-Point · Pastel',
      cadenceLabel: 'Polite Deadpan Irony',
      sampleHook: 'Naturally, the billionaire forgot to test the door handle.',
      vibeTags: ['Symmetry', 'Warm Film', 'Polite Roast'],
    },
    data: {
      campaignName: 'The Grand Tech Fiasco',
      brandVoiceNotes:
        'Impeccably polite, storybook narrator dismantling modern absurdities with understated literary precision and dry comic timing.',
      visualDirectives:
        'Dead-center 1-point symmetrical framing, warm 35mm Kodak film palette (terracotta, butter yellow, sage), centered Futura chapter cards.',
      doNotInclude: 'No slang overload, no chaotic shaky cam, no neon cyberpunk tropes.',
      items: [
        {
          id: 'preset-ref-5',
          kind: 'style_note',
          label: 'Chapter Card Beat',
          content:
            'Divide the 45-second piece into 3 micro-chapters with crisp centered titles ("I. The Pitch", "II. The Recall", "III. The Invoice").',
        },
      ],
    },
  },
  {
    id: 'arcade-crt-speedrun',
    label: '90s Arcade Vector Speedrun',
    description: 'High-voltage coin-op energy, combo counters, and lightning-fast gaming breakdowns.',
    category: 'retro_weird',
    visual: {
      motif: 'arcade-crt-vector',
      palette: ['#070816', '#131636', '#FACC15', '#EC4899', '#FFFFFF'],
      typeSpecimen: 'INSERT COIN // P1',
      cameraTag: 'Vector Grid · 60fps',
      cadenceLabel: 'Hyper-Punchy Combo',
      sampleHook: 'Frame 14 broke the entire $80M live-service economy.',
      vibeTags: ['Arcade CRT', 'Laser Grid', 'High Energy'],
    },
    data: {
      campaignName: 'Insert Coin Dispatch',
      brandVoiceNotes:
        'Obsessive arcade speedrunner breaking down mechanics, exploits, and industry blunders with electric clarity and zero filler.',
      visualDirectives:
        'Retro 1992 arcade cabinet vector grid, glowing magenta and arcade-gold HUD callouts, curved CRT vignette, pixel-sharp kinetic subtitles.',
      doNotInclude: 'No rambling intros, no slow academic pacing, no muted beige visuals.',
      items: [
        {
          id: 'preset-ref-6',
          kind: 'style_note',
          label: 'Combo Escalation',
          content:
            'Stack 3 escalating proofs like a combo meter (1x, 2x, 3x K.O.) with sharp visual callout numbers on screen.',
        },
      ],
    },
  },
  {
    id: 'solarpunk-maker-lab',
    label: 'Solarpunk Blueprint Lab',
    description: 'Optimistic brass-and-emerald engineering manifesto for makers, tools, and future tech.',
    category: 'editorial_tech',
    visual: {
      motif: 'solarpunk-blueprint',
      palette: ['#071412', '#0F2622', '#34D399', '#FBBF24', '#ECFDF5'],
      typeSpecimen: 'SCHEMATIC // 07',
      cameraTag: 'Drafting Table · Gold',
      cadenceLabel: 'Crisp Maker Wonder',
      sampleHook: 'One $12 open-source board just replaced a $400 subscription.',
      vibeTags: ['Blueprint', 'Solarpunk', 'Builder Craft'],
    },
    data: {
      campaignName: 'Open Schematic Studio',
      brandVoiceNotes:
        'Inventive workshop engineer showing clever hacks, DIY alternatives, and joyful real-world engineering wins.',
      visualDirectives:
        'Deep botanical emerald blueprint grid, crisp hairline drafting arcs, warm brushed-gold focal badges, clean architectural diagram overlays.',
      doNotInclude: 'No doomscrolling cynicism, no vague sci-fi promises without real steps.',
      items: [
        {
          id: 'preset-ref-7',
          kind: 'style_note',
          label: 'Show-The-Build Hook',
          content:
            'Lead with the price drop or time saved in the first sentence, then walk through the exact 3-part build schematic.',
        },
      ],
    },
  },
  {
    id: 'red-string-dossier',
    label: 'Classified Dossier Breakdown',
    description: 'Investigative corkboard journalism with redacted stamps and follow-the-money punch.',
    category: 'editorial_tech',
    visual: {
      motif: 'dossier-corkboard',
      palette: ['#120E0C', '#221B17', '#EF4444', '#D6B88C', '#FAF3E6'],
      typeSpecimen: 'EXHIBIT B // LEAK',
      cameraTag: 'Macro Paper · Red Ink',
      cadenceLabel: 'Forensic Storyteller',
      sampleHook: 'Look closely at footnote 19 of their SEC filing.',
      vibeTags: ['Redacted File', 'Investigative', 'High Trust'],
    },
    data: {
      campaignName: 'Exhibit Zero Investigations',
      brandVoiceNotes:
        'Sharp investigative journalist walking viewers through receipts, filings, and quiet industry cover-ups with calm authority.',
      visualDirectives:
        'Manila archival dossier paper textures over dark desk shadow, crimson wax/stamp highlights, red evidence strings, crisp typewriter annotations.',
      doNotInclude: 'No unverified rumor-mongering, no tabloid exclamation marks, no clickbait caps.',
      items: [
        {
          id: 'preset-ref-8',
          kind: 'style_note',
          label: 'Receipt-First Flow',
          content:
            'Present the smoking-gun receipt in the first 4 seconds, zoom in on the exact clause, and connect the incentive behind it.',
        },
      ],
    },
  },
];

/**
 * Fuses Pack A's visual universe with Pack B's brand voice & cadence into a playable Mashup pack!
 */
export function buildChaosMashupPack(
  visualPack: ReferencePresetPack,
  voicePack: ReferencePresetPack
): ReferencePresetPack {
  const shortA = visualPack.label.split(' ')[0];
  const shortB = voicePack.label.split(' ').slice(-2).join(' ');
  const mashId = `mashup-${visualPack.id}-${voicePack.id}-${Date.now().toString(36).slice(-4)}`;

  return {
    id: mashId,
    label: `${shortA} Visuals × ${shortB} Voice`,
    description: `Chaos Remix: ${visualPack.label} visual art direction driven by ${voicePack.label} writing tone.`,
    category: 'retro_weird',
    isMashup: true,
    visual: {
      motif: visualPack.visual.motif,
      secondaryMotif: voicePack.visual.motif,
      palette: [
        visualPack.visual.palette[0],
        visualPack.visual.palette[1],
        visualPack.visual.palette[2],
        voicePack.visual.palette[2],
        visualPack.visual.palette[4],
      ],
      secondaryPalette: voicePack.visual.palette,
      typeSpecimen: `REMIX // ${shortA.toUpperCase()}`,
      cameraTag: `${visualPack.visual.cameraTag.split('·')[0].trim()} × Remix`,
      cadenceLabel: voicePack.visual.cadenceLabel,
      sampleHook: voicePack.visual.sampleHook,
      vibeTags: [
        visualPack.visual.vibeTags[0] || 'Visual Mash',
        voicePack.visual.vibeTags[2] || voicePack.visual.vibeTags[0] || 'Voice Twist',
        'Chaos Remix',
      ],
    },
    data: {
      campaignName: `${visualPack.data.campaignName || visualPack.label} × ${voicePack.data.campaignName || voicePack.label}`,
      brandVoiceNotes: `${voicePack.data.brandVoiceNotes} (Unexpected contrast: deliver this voice over ${visualPack.label} aesthetics.)`,
      visualDirectives: `${visualPack.data.visualDirectives} Accent tension borrowed from ${voicePack.label}.`,
      doNotInclude: [visualPack.data.doNotInclude, voicePack.data.doNotInclude]
        .filter(Boolean)
        .join(' '),
      items: [
        ...(visualPack.data.items.slice(0, 1) ?? []),
        ...(voicePack.data.items.slice(0, 1) ?? []),
      ].map((it, idx) => ({
        ...it,
        id: `${mashId}-item-${idx}`,
      })),
    },
  };
}

export function hasActiveReferenceMaterials(ref?: CampaignReferenceInput | null): boolean {
  if (!ref) return false;
  return Boolean(
    ref.campaignName?.trim() ||
      ref.brandVoiceNotes?.trim() ||
      ref.visualDirectives?.trim() ||
      ref.doNotInclude?.trim() ||
      (ref.items && ref.items.length > 0)
  );
}

export function countReferenceSignals(ref?: CampaignReferenceInput | null): number {
  if (!ref) return 0;
  let count = ref.items?.length ?? 0;
  if (ref.brandVoiceNotes?.trim()) count += 1;
  if (ref.visualDirectives?.trim()) count += 1;
  if (ref.doNotInclude?.trim()) count += 1;
  return count;
}

export function loadSavedReferenceChain(): CampaignReferenceInput {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_REFERENCE_INPUT;
    const parsed = JSON.parse(raw) as Partial<CampaignReferenceInput>;
    return {
      campaignName: parsed.campaignName ?? '',
      brandVoiceNotes: parsed.brandVoiceNotes ?? '',
      visualDirectives: parsed.visualDirectives ?? '',
      doNotInclude: parsed.doNotInclude ?? '',
      items: Array.isArray(parsed.items)
        ? parsed.items.filter((i): i is ReferenceMaterialItem => Boolean(i && i.id && i.kind))
        : [],
    };
  } catch {
    return EMPTY_REFERENCE_INPUT;
  }
}

export function saveReferenceChain(ref: CampaignReferenceInput): void {
  try {
    // Persist text/URL items; omit heavy base64 image payloads from localStorage to stay fast & quota-safe
    const persistable: CampaignReferenceInput = {
      ...ref,
      items: ref.items.filter((item) => item.kind !== 'image_moodboard'),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Ignore storage quota issues
  }
}

export function summarizeReferenceBriefForPrompt(ref?: CampaignReferenceInput | null): string {
  if (!ref || !hasActiveReferenceMaterials(ref)) return '';
  const parts: string[] = [];
  if (ref.campaignName?.trim()) parts.push(`Campaign: ${ref.campaignName.trim()}`);
  if (ref.brandVoiceNotes?.trim()) parts.push(`Voice/Tone: ${ref.brandVoiceNotes.trim()}`);
  if (ref.visualDirectives?.trim()) parts.push(`Visual Inspiration: ${ref.visualDirectives.trim()}`);
  if (ref.doNotInclude?.trim()) parts.push(`Avoid: ${ref.doNotInclude.trim()}`);
  for (const item of ref.items.slice(0, 6)) {
    parts.push(`[${item.kind}] ${item.label}: ${item.content.slice(0, 260)}`);
  }
  return parts.join('\n');
}
