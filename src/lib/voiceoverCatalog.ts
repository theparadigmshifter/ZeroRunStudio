export type VoiceoverTierId =
  | 'browser-free'
  | 'gemini-flash-lite-tts'
  | 'gemini-flash-tts';

export type GeminiVoiceName = 'Charon' | 'Fenrir' | 'Kore' | 'Puck' | 'Zephyr';

export interface VoiceoverPersona {
  id: GeminiVoiceName;
  label: string;
  vibe: string;
  bestFor: string;
}

export interface VoiceoverTierSpec {
  id: VoiceoverTierId;
  label: string;
  billingGroup: 'free' | 'paid';
  billingBadge: string;
  modelName: string;
  audioQuality: string;
  pricePer1kCharsUsd: number;
  freeTierAvailable: boolean;
  description: string;
}

export const GEMINI_VOICE_PERSONAS: VoiceoverPersona[] = [
  {
    id: 'Charon',
    label: 'Charon · Dark Noir Baritone',
    vibe: 'Deep, grounded, cinematic low register',
    bestFor: 'Dark Noir Manga, Sci-Fi & Brutalist Commentary',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir · Anime Narrator',
    vibe: 'Sharp, dramatic, gritty storytelling punch',
    bestFor: 'Weird History Anthology & Cyberpunk Trailers',
  },
  {
    id: 'Puck',
    label: 'Puck · Deadpan Satirist',
    vibe: 'Quick, wry, crisp ironic delivery',
    bestFor: 'Gaming & Tech Satire Shorts',
  },
  {
    id: 'Kore',
    label: 'Kore · Precision Editorial',
    vibe: 'Clean, authoritative studio clarity',
    bestFor: 'Tech Breakdowns & Hardware Reviews',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr · Futurist Documentary',
    vibe: 'Cool, poised, atmospheric cadence',
    bestFor: 'Sci-Fi & Cyberpunk Essays',
  },
];

export const VOICEOVER_TIERS: VoiceoverTierSpec[] = [
  {
    id: 'browser-free',
    label: 'Browser Preview / Edge-TTS',
    billingGroup: 'free',
    billingBadge: 'Free · $0.00',
    modelName: 'Web Speech API (CI: edge-tts)',
    audioQuality: 'Instant local preview · No WAV download',
    pricePer1kCharsUsd: 0,
    freeTierAvailable: true,
    description:
      'Zero-cost instant browser readout for pacing checks; pairs with free Microsoft Edge-TTS in GitHub Actions.',
  },
  {
    id: 'gemini-flash-lite-tts',
    label: 'Gemini 3.8 Flash Lite TTS',
    billingGroup: 'free',
    billingBadge: 'Free Tier / Low-Cost Paid',
    modelName: 'gemini-3.8-flash-lite-tts',
    audioQuality: 'Studio 24kHz WAV · Direct Download',
    pricePer1kCharsUsd: 0.008,
    freeTierAvailable: true,
    description:
      'Crisp 24kHz studio WAV narration with selectable personas and style direction. $0.00 on Free Tier (~$0.008 / 1K chars paid).',
  },
  {
    id: 'gemini-flash-tts',
    label: 'Gemini 3.8 Flash TTS · Director',
    billingGroup: 'paid',
    billingBadge: 'Paid Studio · ~$0.02 / 1K chars',
    modelName: 'gemini-3.8-flash-tts',
    audioQuality: 'Flagship 24kHz WAV · Expressive Voice Design',
    pricePer1kCharsUsd: 0.02,
    freeTierAvailable: false,
    description:
      'Flagship expressive voice synthesis driven by our Scriptwriter tone notes and subtle breath/cadence cues.',
  },
];

export interface VoiceoverCostEstimate {
  charCount: number;
  wordCount: number;
  estDurationSec: number;
  tierActualUsd: number;
  tierPaidRefUsd: number;
  monthly30VideosUsd: number;
  elevenLabsBenchmarkUsd: number;
  formulaText: string;
}

export function estimateVoiceoverCost(
  scriptText: string,
  tierId: VoiceoverTierId
): VoiceoverCostEstimate {
  const clean = scriptText.trim();
  const charCount = clean.length;
  const wordCount = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
  const estDurationSec = Math.max(5, Math.round(wordCount * 0.38));

  const tier = VOICEOVER_TIERS.find((t) => t.id === tierId) ?? VOICEOVER_TIERS[0];
  const paidRef = (charCount / 1000) * tier.pricePer1kCharsUsd;
  const actual = tier.freeTierAvailable ? 0 : paidRef;
  const monthly30 = paidRef * 30;
  // External paid TTS benchmark (e.g., ElevenLabs Creator ~$0.18 / 1K chars)
  const elevenLabsRef = (charCount / 1000) * 0.18;

  const formulaText =
    tier.pricePer1kCharsUsd === 0
      ? `${charCount.toLocaleString()} chars × $0.00 / 1K = $0.00`
      : `${charCount.toLocaleString()} chars ÷ 1,000 × $${tier.pricePer1kCharsUsd.toFixed(3)} = $${paidRef.toFixed(4)} / video`;

  return {
    charCount,
    wordCount,
    estDurationSec,
    tierActualUsd: actual,
    tierPaidRefUsd: paidRef,
    monthly30VideosUsd: monthly30,
    elevenLabsBenchmarkUsd: elevenLabsRef,
    formulaText,
  };
}
