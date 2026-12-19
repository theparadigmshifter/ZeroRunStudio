/**
 * Automated Revenue Ledger & Configurable Profit-Split Engine (`.data/treasury-ledger.json`).
 *
 * Guarantees:
 * - Strict separation of REALIZED revenue vs. modeled projections.
 * - Atomic crash-safe persistence (`writeJsonAtomicSync` + `enqueueFileWrite`).
 * - Idempotent event recording keyed by `externalEventId` (webhook retries never double-count).
 * - Penny-exact profit split tagging (default: 70% Owner Reserve / 30% Reinvestment Pool / 0% Tax).
 */

import path from 'path';
import type { EngineId, StudioConfig } from '../../src/types.ts';
import {
  enqueueFileWrite,
  readJsonSafeSync,
  writeJsonAtomicSync,
} from '../storage/atomicJson.ts';
import type {
  NormalizedTreasuryEvent,
  TreasuryEntryKind,
  TreasurySource,
} from './webhookVerify.ts';

export interface TreasurySplitConfig {
  ownerReservePct: number;
  reinvestmentPoolPct: number;
  taxReservePct: number;
}

export interface TreasuryLedgerEntry {
  id: string;
  externalEventId: string;
  source: TreasurySource;
  kind: TreasuryEntryKind;
  description: string;
  engineId?: EngineId;
  runId?: string;
  grossUsd: number;
  feeUsd: number;
  netUsd: number;
  ownerReserveUsd: number;
  reinvestmentPoolUsd: number;
  taxReserveUsd: number;
  currency: string;
  verified: boolean;
  occurredAt: string;
  recordedAt: string;
}

export interface PromotionBudgetGuard {
  enabled: boolean;
  dailySpendCapUsd: number;
  monthlySpendCapUsd: number;
  minHistoricalRoas: number;
  minViewsForPromotion: number;
  minPerformanceScore: number;
}

export type PromotionBriefStatus =
  | 'proposed'
  | 'approved'
  | 'frozen_by_kill_switch'
  | 'rejected'
  | 'expired';

export interface PromotionBrief {
  id: string;
  runId: string;
  engineId: EngineId;
  topicTitle: string;
  recommendedChannel: string;
  proposedBudgetUsd: number;
  projectedRoas: number;
  historicalRoas: number;
  performanceScore: number;
  views: number;
  rationale: string;
  status: PromotionBriefStatus;
  requiresHumanApproval: true;
  createdAt: string;
  approvedAt?: string;
  approvedBy?: string;
  frozenReason?: string;
}

export interface TreasuryStoreData {
  splitConfig: TreasurySplitConfig;
  budgetGuard: PromotionBudgetGuard;
  entries: TreasuryLedgerEntry[];
  promotionBriefs: PromotionBrief[];
  updatedAt: string;
}

export interface TreasurySummary {
  totalGrossUsd: number;
  totalFeesUsd: number;
  totalNetUsd: number;
  ownerReserveUsd: number;
  reinvestmentPoolUsd: number;
  taxReserveUsd: number;
  totalAdSpendUsd: number;
  availableReinvestmentUsd: number;
  monthToDateNetUsd: number;
  monthToDateAdSpendUsd: number;
  todayAdSpendUsd: number;
  netByEngine: Record<string, number>;
  netBySource: Record<string, number>;
  entryCount: number;
  verifiedEntryCount: number;
}

export const DEFAULT_TREASURY_SPLIT: TreasurySplitConfig = {
  ownerReservePct: 70,
  reinvestmentPoolPct: 30,
  taxReservePct: 0,
};

export const DEFAULT_PROMOTION_GUARD: PromotionBudgetGuard = {
  enabled: false,
  dailySpendCapUsd: 10,
  monthlySpendCapUsd: 50,
  minHistoricalRoas: 1.5,
  minViewsForPromotion: 500,
  minPerformanceScore: 60,
};

const DEFAULT_TREASURY_PATH = path.resolve(process.cwd(), '.data', 'treasury-ledger.json');
const MAX_ENTRIES = 1000;
const MAX_BRIEFS = 100;

function roundUsd(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

/** Normalizes profit-split percentages so they stay bounded in [0, 100] and sum cleanly to 100%. */
export function normalizeTreasurySplitConfig(
  input?: Partial<TreasurySplitConfig>
): TreasurySplitConfig {
  const rawOwner = Math.max(
    0,
    Math.min(100, Number(input?.ownerReservePct ?? DEFAULT_TREASURY_SPLIT.ownerReservePct))
  );
  const rawReinvest = Math.max(
    0,
    Math.min(100, Number(input?.reinvestmentPoolPct ?? DEFAULT_TREASURY_SPLIT.reinvestmentPoolPct))
  );
  const rawTax = Math.max(
    0,
    Math.min(100, Number(input?.taxReservePct ?? DEFAULT_TREASURY_SPLIT.taxReservePct))
  );

  const sum = rawOwner + rawReinvest + rawTax;
  if (!Number.isFinite(sum) || sum <= 0) {
    return { ...DEFAULT_TREASURY_SPLIT };
  }

  const ownerReservePct = Math.round((rawOwner / sum) * 100);
  const taxReservePct = Math.round((rawTax / sum) * 100);
  const reinvestmentPoolPct = Math.max(0, 100 - ownerReservePct - taxReservePct);
  return { ownerReservePct, reinvestmentPoolPct, taxReservePct };
}

/** Normalizes promotion budget guardrails with safe hard bounds. */
export function normalizePromotionBudgetGuard(
  input?: Partial<PromotionBudgetGuard>
): PromotionBudgetGuard {
  return {
    enabled: Boolean(input?.enabled ?? DEFAULT_PROMOTION_GUARD.enabled),
    dailySpendCapUsd: Math.max(
      0,
      Math.min(
        500,
        roundUsd(Number(input?.dailySpendCapUsd ?? DEFAULT_PROMOTION_GUARD.dailySpendCapUsd))
      )
    ),
    monthlySpendCapUsd: Math.max(
      0,
      Math.min(
        5000,
        roundUsd(Number(input?.monthlySpendCapUsd ?? DEFAULT_PROMOTION_GUARD.monthlySpendCapUsd))
      )
    ),
    minHistoricalRoas: Math.max(
      1.0,
      Math.min(
        20,
        roundUsd(Number(input?.minHistoricalRoas ?? DEFAULT_PROMOTION_GUARD.minHistoricalRoas))
      )
    ),
    minViewsForPromotion: Math.max(
      50,
      Math.min(
        1_000_000,
        Math.round(Number(input?.minViewsForPromotion ?? DEFAULT_PROMOTION_GUARD.minViewsForPromotion))
      )
    ),
    minPerformanceScore: Math.max(
      20,
      Math.min(
        95,
        Math.round(Number(input?.minPerformanceScore ?? DEFAULT_PROMOTION_GUARD.minPerformanceScore))
      )
    ),
  };
}

/**
 * Splits a realized net dollar amount into Owner Reserve, Reinvestment Pool, and Tax Reserve
 * using integer-cent math so the parts ALWAYS sum exactly to `netUsd`.
 */
export function computeProfitSplit(
  netUsd: number,
  split: TreasurySplitConfig
): { ownerReserveUsd: number; reinvestmentPoolUsd: number; taxReserveUsd: number } {
  const norm = normalizeTreasurySplitConfig(split);
  const totalCents = Math.round(netUsd * 100);
  const taxCents = Math.round((totalCents * norm.taxReservePct) / 100);
  const reinvestCents = Math.round((totalCents * norm.reinvestmentPoolPct) / 100);
  const ownerCents = totalCents - taxCents - reinvestCents;
  return {
    ownerReserveUsd: roundUsd(ownerCents / 100),
    reinvestmentPoolUsd: roundUsd(reinvestCents / 100),
    taxReserveUsd: roundUsd(taxCents / 100),
  };
}

export function loadTreasuryStore(storePath: string = DEFAULT_TREASURY_PATH): TreasuryStoreData {
  const raw = readJsonSafeSync<Partial<TreasuryStoreData> | null>(storePath, null);
  return {
    splitConfig: normalizeTreasurySplitConfig(raw?.splitConfig),
    budgetGuard: normalizePromotionBudgetGuard(raw?.budgetGuard),
    entries: Array.isArray(raw?.entries) ? (raw.entries as TreasuryLedgerEntry[]) : [],
    promotionBriefs: Array.isArray(raw?.promotionBriefs)
      ? (raw.promotionBriefs as PromotionBrief[])
      : [],
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export function saveTreasuryStore(
  store: TreasuryStoreData,
  storePath: string = DEFAULT_TREASURY_PATH
): TreasuryStoreData {
  const next: TreasuryStoreData = {
    splitConfig: normalizeTreasurySplitConfig(store.splitConfig),
    budgetGuard: normalizePromotionBudgetGuard(store.budgetGuard),
    entries: store.entries.slice(0, MAX_ENTRIES),
    promotionBriefs: store.promotionBriefs.slice(0, MAX_BRIEFS),
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomicSync(storePath, next);
  return next;
}

/**
 * Records a normalized treasury event idempotently (deduplicated by `externalEventId`).
 */
export async function recordTreasuryEvent(
  event: NormalizedTreasuryEvent,
  storePath: string = DEFAULT_TREASURY_PATH,
  now: Date = new Date()
): Promise<{ entry: TreasuryLedgerEntry; deduplicated: boolean; store: TreasuryStoreData }> {
  return enqueueFileWrite(storePath, () => {
    const store = loadTreasuryStore(storePath);
    const existing = store.entries.find((e) => e.externalEventId === event.externalEventId);
    if (existing) {
      return { entry: existing, deduplicated: true, store };
    }

    const gross = roundUsd(Math.abs(event.grossUsd));
    const fee = roundUsd(Math.max(0, event.feeUsd));
    let netUsd = 0;
    let split = { ownerReserveUsd: 0, reinvestmentPoolUsd: 0, taxReserveUsd: 0 };

    if (event.kind === 'payout') {
      netUsd = roundUsd(gross - fee);
      split = computeProfitSplit(netUsd, store.splitConfig);
    } else if (event.kind === 'refund') {
      netUsd = roundUsd(-(gross - fee));
      split = computeProfitSplit(netUsd, store.splitConfig);
    } else {
      // ad_spend draws strictly from the reinvestment pool (never touches owner reserve)
      netUsd = roundUsd(-gross);
      split = {
        ownerReserveUsd: 0,
        reinvestmentPoolUsd: roundUsd(-gross),
        taxReserveUsd: 0,
      };
    }

    const entry: TreasuryLedgerEntry = {
      id: `tr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      externalEventId: event.externalEventId,
      source: event.source,
      kind: event.kind,
      description: event.description.slice(0, 180),
      ...(event.engineId ? { engineId: event.engineId } : {}),
      ...(event.runId ? { runId: event.runId } : {}),
      grossUsd: gross,
      feeUsd: fee,
      netUsd,
      ownerReserveUsd: split.ownerReserveUsd,
      reinvestmentPoolUsd: split.reinvestmentPoolUsd,
      taxReserveUsd: split.taxReserveUsd,
      currency: (event.currency || 'USD').toUpperCase(),
      verified: Boolean(event.verified),
      occurredAt: event.occurredAt || now.toISOString(),
      recordedAt: now.toISOString(),
    };

    const nextStore = saveTreasuryStore(
      {
        ...store,
        entries: [entry, ...store.entries],
      },
      storePath
    );

    return { entry, deduplicated: false, store: nextStore };
  });
}

export async function updateTreasuryConfig(
  patch: {
    splitConfig?: Partial<TreasurySplitConfig>;
    budgetGuard?: Partial<PromotionBudgetGuard>;
  },
  storePath: string = DEFAULT_TREASURY_PATH
): Promise<TreasuryStoreData> {
  return enqueueFileWrite(storePath, () => {
    const store = loadTreasuryStore(storePath);
    return saveTreasuryStore(
      {
        ...store,
        splitConfig: patch.splitConfig
          ? normalizeTreasurySplitConfig({ ...store.splitConfig, ...patch.splitConfig })
          : store.splitConfig,
        budgetGuard: patch.budgetGuard
          ? normalizePromotionBudgetGuard({ ...store.budgetGuard, ...patch.budgetGuard })
          : store.budgetGuard,
      },
      storePath
    );
  });
}

/** Summarizes realized revenue, profit splits, and available reinvestment balance. */
export function summarizeTreasuryLedger(
  store: TreasuryStoreData,
  now: Date = new Date()
): TreasurySummary {
  const monthPrefix = now.toISOString().slice(0, 7);
  const dayPrefix = now.toISOString().slice(0, 10);

  let totalGrossUsd = 0;
  let totalFeesUsd = 0;
  let totalNetUsd = 0;
  let ownerReserveUsd = 0;
  let reinvestmentPoolUsd = 0;
  let taxReserveUsd = 0;
  let totalAdSpendUsd = 0;
  let monthToDateNetUsd = 0;
  let monthToDateAdSpendUsd = 0;
  let todayAdSpendUsd = 0;
  let verifiedEntryCount = 0;

  const netByEngine: Record<string, number> = {};
  const netBySource: Record<string, number> = {};

  for (const e of store.entries) {
    if (e.verified) verifiedEntryCount += 1;

    if (e.kind === 'ad_spend') {
      totalAdSpendUsd += e.grossUsd;
      reinvestmentPoolUsd += e.reinvestmentPoolUsd; // negative draw
      if (e.occurredAt.startsWith(monthPrefix)) monthToDateAdSpendUsd += e.grossUsd;
      if (e.occurredAt.startsWith(dayPrefix)) todayAdSpendUsd += e.grossUsd;
      continue;
    }

    totalGrossUsd += e.kind === 'refund' ? -e.grossUsd : e.grossUsd;
    totalFeesUsd += e.feeUsd;
    totalNetUsd += e.netUsd;
    ownerReserveUsd += e.ownerReserveUsd;
    reinvestmentPoolUsd += e.reinvestmentPoolUsd;
    taxReserveUsd += e.taxReserveUsd;

    if (e.occurredAt.startsWith(monthPrefix)) {
      monthToDateNetUsd += e.netUsd;
    }

    const engKey = e.engineId ?? 'unattributed';
    netByEngine[engKey] = roundUsd((netByEngine[engKey] ?? 0) + e.netUsd);
    netBySource[e.source] = roundUsd((netBySource[e.source] ?? 0) + e.netUsd);
  }

  // Also reserve budget committed by currently approved promotion briefs
  const committedApprovedSpend = store.promotionBriefs
    .filter((b) => b.status === 'approved')
    .reduce((sum, b) => sum + b.proposedBudgetUsd, 0);

  return {
    totalGrossUsd: roundUsd(totalGrossUsd),
    totalFeesUsd: roundUsd(totalFeesUsd),
    totalNetUsd: roundUsd(totalNetUsd),
    ownerReserveUsd: roundUsd(ownerReserveUsd),
    reinvestmentPoolUsd: roundUsd(reinvestmentPoolUsd),
    taxReserveUsd: roundUsd(taxReserveUsd),
    totalAdSpendUsd: roundUsd(totalAdSpendUsd),
    availableReinvestmentUsd: roundUsd(Math.max(0, reinvestmentPoolUsd - committedApprovedSpend)),
    monthToDateNetUsd: roundUsd(monthToDateNetUsd),
    monthToDateAdSpendUsd: roundUsd(monthToDateAdSpendUsd),
    todayAdSpendUsd: roundUsd(todayAdSpendUsd),
    netByEngine,
    netBySource,
    entryCount: store.entries.length,
    verifiedEntryCount,
  };
}

/**
 * Builds a partial `revenueGoals` update from realized treasury entries so the Overview
 * dashboard displays verified realized engine earnings without overwriting projections.
 */
export function buildRealizedEarningsConfigPatch(
  summary: TreasurySummary,
  currentConfig: StudioConfig
): Partial<StudioConfig> {
  const prev = currentConfig.revenueGoals;
  const customEngineEarnings: Record<string, number> = {
    ...(prev.customEngineEarnings ?? {}),
  };

  for (const [engId, amount] of Object.entries(summary.netByEngine)) {
    if (
      engId !== 'satire-commentary' &&
      engId !== 'vintage-comic' &&
      engId !== 'trend-jacking' &&
      engId !== 'seo-directory' &&
      engId !== 'unattributed'
    ) {
      customEngineEarnings[engId] = Math.max(0, roundUsd(amount));
    }
  }

  return {
    revenueGoals: {
      ...prev,
      earningsByEngine: {
        satireCommentary: Math.max(
          0,
          roundUsd(summary.netByEngine['satire-commentary'] ?? prev.earningsByEngine.satireCommentary)
        ),
        vintageComic: Math.max(
          0,
          roundUsd(summary.netByEngine['vintage-comic'] ?? prev.earningsByEngine.vintageComic)
        ),
        trendJacking: Math.max(
          0,
          roundUsd(summary.netByEngine['trend-jacking'] ?? prev.earningsByEngine.trendJacking)
        ),
        seoDirectory: Math.max(
          0,
          roundUsd(summary.netByEngine['seo-directory'] ?? prev.earningsByEngine.seoDirectory)
        ),
      },
      customEngineEarnings,
    },
  };
}
