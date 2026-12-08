import type { QualityTier, StudioConfig } from '../types.ts';

export const FREE_TIER_MAX_CALLS = 250;
export const FREE_TIER_MAX_TOKENS = 1_000_000;

export const PAID_WALLET_MAX_CALLS = 500;
export const PAID_WALLET_MAX_TOKENS = 5_000_000;
export const PAID_WALLET_DEFAULT_USD_CEILING = 25;

// Highest dial value that squeezes maximum craft inside $0 Free Tier without breaching 20 RPD Hydrogen wall
export const FREE_SUPERCHARGE_DIAL = 80;
export const PAID_WALLET_DIAL = 100;

const STORAGE_KEY = 'zerorun_production_craft_dial_v1';
const CHANGE_EVENT = 'zerorun:production-dial-change';

export interface ProductionDialStop {
  id: 'turd' | 'slop' | 'daily' | 'studio' | 'golden_goose';
  value: number;
  min: number;
  max: number;
  label: string;
  shortLabel: string;
  mappedTier: QualityTier;
  criticBar: number;
  skipRewriteLoop: boolean;
  estTokensPerRun: number;
  estCallsPerRun: number;
  tagline: string;
  freeModelNote: string;
  paidModelNote: string;
}

export const PRODUCTION_DIAL_STOPS: ProductionDialStop[] = [
  {
    id: 'turd',
    value: 0,
    min: 0,
    max: 19,
    label: 'Make a Turd',
    shortLabel: 'Make a Turd',
    mappedTier: 'draft',
    criticBar: 5,
    skipRewriteLoop: true,
    estTokensPerRun: 14_000,
    estCallsPerRun: 4,
    tagline: 'Minimum tokens, zero rewrites, raw single-shot output just to test the pipes.',
    freeModelNote: 'Flash Lite · Single-Pass (No Rewrite)',
    paidModelNote: 'Flash Lite · Single-Pass (Ultra-Cheap)',
  },
  {
    id: 'slop',
    value: 25,
    min: 20,
    max: 39,
    label: 'Rough Slop',
    shortLabel: 'Rough Slop',
    mappedTier: 'draft',
    criticBar: 6,
    skipRewriteLoop: true,
    estTokensPerRun: 24_000,
    estCallsPerRun: 5,
    tagline: 'Quick scrappy draft with basic hook structure and fast turnaround.',
    freeModelNote: 'Flash Lite · Light Pass',
    paidModelNote: 'Flash Lite · Light Pass',
  },
  {
    id: 'daily',
    value: 50,
    min: 40,
    max: 64,
    label: 'Solid Daily',
    shortLabel: 'Solid Daily',
    mappedTier: 'standard',
    criticBar: 8,
    skipRewriteLoop: false,
    estTokensPerRun: 42_000,
    estCallsPerRun: 6,
    tagline: 'Balanced writers room + Ruthless Critic >= 8/10 gate + Director polish.',
    freeModelNote: 'Flash Lite + Guarded Hydrogen · >= 8/10 Gate',
    paidModelNote: 'Gemini 4 Hydrogen + Flash · >= 8/10 Gate',
  },
  {
    id: 'studio',
    value: 75,
    min: 65,
    max: 84,
    label: 'Studio Grade',
    shortLabel: 'Studio Grade',
    mappedTier: 'cinema',
    criticBar: 8,
    skipRewriteLoop: false,
    estTokensPerRun: 68_000,
    estCallsPerRun: 7,
    tagline: 'Elevated pacing, richer scene beats, tighter subtext, and deep visual craft.',
    freeModelNote: 'Max $0 Craft · Flash Lite Backoff + Guarded Hydrogen',
    paidModelNote: 'Gemini 4 Hydrogen (Medium Thinking) · Rich Beats',
  },
  {
    id: 'golden_goose',
    value: 100,
    min: 85,
    max: 100,
    label: 'HER Golden Goose',
    shortLabel: 'HER Golden Goose',
    mappedTier: 'cinema',
    criticBar: 9,
    skipRewriteLoop: false,
    estTokensPerRun: 98_000,
    estCallsPerRun: 9,
    tagline: 'Flagship obsession: 9/10 critic bar, mandatory rewrite polish, cinema-grade beats.',
    freeModelNote: 'Capped safely at $0 (toggle Max Wallet for full Hydrogen High Thinking)',
    paidModelNote: 'Unthrottled Gemini 4 Hydrogen (High Thinking) · 9/10 Bar',
  },
];

export function clampProductionDial(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function dialFromQualityTier(tier?: QualityTier): number {
  if (tier === 'draft') return 15;
  if (tier === 'cinema') return 80;
  return 50;
}

export function qualityTierFromDial(dial: number): QualityTier {
  const clamped = clampProductionDial(dial);
  if (clamped < 40) return 'draft';
  if (clamped < 65) return 'standard';
  return 'cinema';
}

export function resolveProductionDialStop(dial: number): ProductionDialStop {
  const clamped = clampProductionDial(dial);
  return (
    PRODUCTION_DIAL_STOPS.find((s) => clamped >= s.min && clamped <= s.max) ??
    PRODUCTION_DIAL_STOPS[2]
  );
}

/** Smoothly interpolated token & call estimate for any dial position 0..100 */
export function estimateProductionRunMetrics(
  dial: number,
  isPaidWalletMode: boolean
): {
  tokens: number;
  calls: number;
  estPaidUsd: number;
  costDisplay: string;
  stop: ProductionDialStop;
} {
  const clamped = clampProductionDial(dial);
  const stop = resolveProductionDialStop(clamped);
  const ratio = clamped / 100;
  // Smooth curve from ~14k tokens at 0 up to ~105k tokens at 100 (or ~78k under strict $0 Free Tier)
  const maxTokens = isPaidWalletMode ? 105_000 : 78_000;
  const tokens = Math.round((14_000 + Math.pow(ratio, 1.35) * (maxTokens - 14_000)) / 500) * 500;
  const calls = Math.max(4, Math.min(isPaidWalletMode ? 10 : 8, Math.round(4 + ratio * (isPaidWalletMode ? 6 : 4))));
  // Blended Gemini Flash/Hydrogen paid reference rate (~$0.35 / 1M blended tokens at high thinking, ~$0.18 at lite)
  const ratePerMillion = clamped >= 85 && isPaidWalletMode ? 0.45 : clamped >= 65 ? 0.30 : 0.20;
  const estPaidUsd = Number(((tokens / 1_000_000) * ratePerMillion).toFixed(4));
  const costDisplay = isPaidWalletMode
    ? `~$${estPaidUsd < 0.01 ? estPaidUsd.toFixed(3) : estPaidUsd.toFixed(2)} / run`
    : '$0.00 / run (Free Tier)';
  return { tokens, calls, estPaidUsd, costDisplay, stop };
}

export function isConfigPaidWalletMode(config: StudioConfig): boolean {
  return (config.aiBudget?.monthlyHardUsdCeiling ?? 0) > 0;
}

export function isConfigFreeSupercharged(config: StudioConfig, dial: number): boolean {
  const budget = config.aiBudget;
  return (
    (budget?.monthlyHardUsdCeiling ?? 0) === 0 &&
    (budget?.dailyCallLimit ?? 0) >= FREE_TIER_MAX_CALLS &&
    (budget?.dailyTokenLimit ?? 0) >= FREE_TIER_MAX_TOKENS &&
    dial >= FREE_SUPERCHARGE_DIAL
  );
}

export function isConfigWalletMaxed(config: StudioConfig, dial: number): boolean {
  const budget = config.aiBudget;
  return (
    (budget?.monthlyHardUsdCeiling ?? 0) >= PAID_WALLET_DEFAULT_USD_CEILING &&
    (budget?.dailyCallLimit ?? 0) >= PAID_WALLET_MAX_CALLS &&
    (budget?.dailyTokenLimit ?? 0) >= PAID_WALLET_MAX_TOKENS &&
    dial >= 95
  );
}

export function loadSavedProductionDial(fallbackTier?: QualityTier): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return clampProductionDial(parsed);
    }
  } catch {
    // Ignore storage errors
  }
  return dialFromQualityTier(fallbackTier);
}

export function saveProductionDial(dial: number): number {
  const clamped = clampProductionDial(dial);
  try {
    window.localStorage.setItem(STORAGE_KEY, String(clamped));
    window.dispatchEvent(new CustomEvent<number>(CHANGE_EVENT, { detail: clamped }));
  } catch {
    // Ignore storage errors
  }
  return clamped;
}

export function subscribeProductionDial(callback: (dial: number) => void): () => void {
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<number>).detail;
    if (typeof detail === 'number' && Number.isFinite(detail)) {
      callback(clampProductionDial(detail));
    }
  };
  const storageHandler = (ev: StorageEvent) => {
    if (ev.key === STORAGE_KEY && ev.newValue !== null) {
      const parsed = Number(ev.newValue);
      if (Number.isFinite(parsed)) callback(clampProductionDial(parsed));
    }
  };
  window.addEventListener(CHANGE_EVENT, handler);
  window.addEventListener('storage', storageHandler);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler);
    window.removeEventListener('storage', storageHandler);
  };
}

export function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`;
  return String(tokens);
}
