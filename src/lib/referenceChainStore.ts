import type { CampaignReferenceInput, ReferenceMaterialItem } from '../types.ts';

const STORAGE_KEY = 'zerorun_campaign_reference_chain_v1';

export const EMPTY_REFERENCE_INPUT: CampaignReferenceInput = {
  campaignName: '',
  brandVoiceNotes: '',
  visualDirectives: '',
  doNotInclude: '',
  items: [],
};

export interface ReferencePresetPack {
  id: string;
  label: string;
  description: string;
  data: CampaignReferenceInput;
}

export const REFERENCE_PRESET_PACKS: ReferencePresetPack[] = [
  {
    id: 'anime-noir-tech',
    label: 'Akira × Neo-Noir Tech Critique',
    description: 'High-contrast anime noir pacing with dry, razor-sharp hardware commentary.',
    data: {
      campaignName: 'Neo-Tokyo Hardware Dispatch',
      brandVoiceNotes:
        'Dry, razor-sharp cultural critic. Short rhythmic punchlines with zero corporate fluff or YouTuber hype.',
      visualDirectives:
        'Akira and Ghost in the Shell inspired dark noir framing, wet neon reflections, brutalist Swiss grid typography, crimson/emerald focal accents.',
      doNotInclude: 'No "smash that like button", no generic stock smiles, no buzzwords like "game-changer".',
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
];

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
