/**
 * ROAS-Gated Promotion Briefs & Hard Spend Guardrails.
 *
 * Safety-first design:
 * 1. Always starts as READ-ONLY `'proposed'` briefs — never spends autonomously.
 * 2. Requires explicit human approval AND `budgetGuard.enabled === true`.
 * 3. Enforces hard daily cap, monthly cap, realized reinvestment pool ceiling, and min ROAS.
 * 4. Immediately frozen across all briefs when Global Kill-Switch is engaged.
 */

import path from 'path';
import type { PipelineRun } from '../../src/types.ts';
import { buildRunPerformanceSample } from '../analytics/selfTuner.ts';
import { enqueueFileWrite } from '../storage/atomicJson.ts';
import {
  loadTreasuryStore,
  saveTreasuryStore,
  summarizeTreasuryLedger,
  type PromotionBrief,
  type TreasuryStoreData,
} from './treasuryLedger.ts';

const DEFAULT_TREASURY_PATH = path.resolve(process.cwd(), '.data', 'treasury-ledger.json');

function roundUsd(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

/**
 * Generates read-only `'proposed'` promotion briefs from organic top-performing runs.
 * Does NOT approve or trigger any spend.
 */
export async function generateRoasPromotionBriefs(params: {
  runs: PipelineRun[];
  killSwitchActive: boolean;
  storePath?: string;
  now?: Date;
}): Promise<{ created: PromotionBrief[]; skippedReasons: string[]; store: TreasuryStoreData }> {
  const storePath = params.storePath ?? DEFAULT_TREASURY_PATH;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  return enqueueFileWrite(storePath, () => {
    const store = loadTreasuryStore(storePath);
    const skippedReasons: string[] = [];

    if (params.killSwitchActive) {
      skippedReasons.push('Global Kill-Switch is active — promotion brief generation paused.');
      return { created: [], skippedReasons, store };
    }

    const summary = summarizeTreasuryLedger(store, now);
    const guard = store.budgetGuard;

    if (summary.availableReinvestmentUsd < 2) {
      skippedReasons.push(
        `Available realized reinvestment pool is $${summary.availableReinvestmentUsd.toFixed(2)} (need at least $2.00 realized before proposing boosts).`
      );
      return { created: [], skippedReasons, store };
    }

    // Compute historical realized ROAS across past ad spend (fallback 1.8x if no spend yet, gated conservatively)
    const historicalRoas =
      summary.totalAdSpendUsd > 0
        ? roundUsd(summary.totalNetUsd / summary.totalAdSpendUsd)
        : roundUsd(Math.max(guard.minHistoricalRoas, 1.8));

    const existingActiveRunIds = new Set(
      store.promotionBriefs
        .filter((b) => b.status === 'proposed' || b.status === 'approved')
        .map((b) => b.runId)
    );

    const candidates = params.runs
      .map((r) => buildRunPerformanceSample(r))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .filter((s) => {
        if (existingActiveRunIds.has(s.runId)) return false;
        if (s.views < guard.minViewsForPromotion) return false;
        if (s.performanceScore < guard.minPerformanceScore) return false;
        return true;
      })
      .sort((a, b) => b.performanceScore - a.performanceScore)
      .slice(0, 3);

    if (candidates.length === 0) {
      skippedReasons.push(
        `No new organic runs meet promotion threshold (>= ${guard.minViewsForPromotion} views and >= ${guard.minPerformanceScore}/100 performance score).`
      );
      return { created: [], skippedReasons, store };
    }

    const remainingDaily = Math.max(0, roundUsd(guard.dailySpendCapUsd - summary.todayAdSpendUsd));
    const remainingMonthly = Math.max(
      0,
      roundUsd(guard.monthlySpendCapUsd - summary.monthToDateAdSpendUsd)
    );
    let budgetHeadroom = Math.min(
      summary.availableReinvestmentUsd,
      remainingDaily > 0 ? remainingDaily : guard.dailySpendCapUsd,
      remainingMonthly > 0 ? remainingMonthly : guard.monthlySpendCapUsd
    );

    const created: PromotionBrief[] = [];
    for (const sample of candidates) {
      if (budgetHeadroom < 2) break;
      const proposedBudgetUsd = roundUsd(Math.min(budgetHeadroom, Math.max(2, guard.dailySpendCapUsd * 0.5)));
      const projectedRoas = roundUsd(
        Math.min(6, Math.max(1.1, historicalRoas * (sample.performanceScore / 70)))
      );
      const recommendedChannel =
        sample.engineId === 'trend-jacking'
          ? 'X / Threads Boost'
          : sample.engineId === 'seo-directory'
            ? 'Beehiiv Boosts'
            : 'YouTube Shorts Promote';

      const brief: PromotionBrief = {
        id: `promo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        runId: sample.runId,
        engineId: sample.engineId,
        topicTitle: sample.topicTitle.slice(0, 120),
        recommendedChannel,
        proposedBudgetUsd,
        projectedRoas,
        historicalRoas,
        performanceScore: sample.performanceScore,
        views: sample.views,
        rationale: `Organic winner (${sample.views.toLocaleString('en-US')} views, ${sample.engagementRatePct}% eng, perf ${sample.performanceScore}/100). Read-only recommendation bounded by $${proposedBudgetUsd.toFixed(2)} cap from realized reinvestment pool.`,
        status: 'proposed',
        requiresHumanApproval: true,
        createdAt: nowIso,
      };
      created.push(brief);
      budgetHeadroom = roundUsd(budgetHeadroom - proposedBudgetUsd);
    }

    if (created.length === 0) {
      skippedReasons.push('Budget headroom under daily/monthly caps is below $2.00.');
      return { created: [], skippedReasons, store };
    }

    const nextStore = saveTreasuryStore(
      {
        ...store,
        promotionBriefs: [...created, ...store.promotionBriefs],
      },
      storePath
    );

    return { created, skippedReasons, store: nextStore };
  });
}

/**
 * Explicit 1-click human approval of a promotion brief.
 * Enforces Kill-Switch, explicit opt-in (`guard.enabled`), ROAS floor, daily/monthly hard caps,
 * and realized reinvestment pool ceiling.
 */
export async function approvePromotionBrief(params: {
  briefId: string;
  killSwitchActive: boolean;
  approvedBy?: string;
  storePath?: string;
  now?: Date;
}): Promise<{ brief: PromotionBrief; store: TreasuryStoreData }> {
  const storePath = params.storePath ?? DEFAULT_TREASURY_PATH;
  const now = params.now ?? new Date();

  return enqueueFileWrite(storePath, () => {
    const store = loadTreasuryStore(storePath);
    const idx = store.promotionBriefs.findIndex((b) => b.id === params.briefId);
    if (idx === -1) {
      throw new Error(`Promotion brief ${params.briefId} not found.`);
    }

    const target = store.promotionBriefs[idx];

    if (params.killSwitchActive) {
      const frozen: PromotionBrief = {
        ...target,
        status: 'frozen_by_kill_switch',
        frozenReason: 'Global Kill-Switch is active — all promotion approvals are blocked.',
      };
      const nextBriefs = [...store.promotionBriefs];
      nextBriefs[idx] = frozen;
      saveTreasuryStore({ ...store, promotionBriefs: nextBriefs }, storePath);
      throw new Error('Global Kill-Switch is active — promotion brief frozen.');
    }

    if (target.status !== 'proposed') {
      throw new Error(`Promotion brief is "${target.status}" and cannot be approved.`);
    }

    const guard = store.budgetGuard;
    if (!guard.enabled) {
      throw new Error(
        'Paid promotion guardrail is currently OFF (read-only mode). Enable paid promotion caps first before approving.'
      );
    }

    if (target.historicalRoas < guard.minHistoricalRoas) {
      throw new Error(
        `Historical ROAS (${target.historicalRoas}x) is below required floor (${guard.minHistoricalRoas}x).`
      );
    }

    const summary = summarizeTreasuryLedger(store, now);
    const approvedToday = store.promotionBriefs
      .filter((b) => b.status === 'approved' && (b.approvedAt ?? '').startsWith(now.toISOString().slice(0, 10)))
      .reduce((sum, b) => sum + b.proposedBudgetUsd, 0);
    const approvedMonth = store.promotionBriefs
      .filter((b) => b.status === 'approved' && (b.approvedAt ?? '').startsWith(now.toISOString().slice(0, 7)))
      .reduce((sum, b) => sum + b.proposedBudgetUsd, 0);

    if (summary.todayAdSpendUsd + approvedToday + target.proposedBudgetUsd > guard.dailySpendCapUsd) {
      throw new Error(
        `Daily spend cap ($${guard.dailySpendCapUsd.toFixed(2)}) would be exceeded by $${target.proposedBudgetUsd.toFixed(2)} brief.`
      );
    }

    if (
      summary.monthToDateAdSpendUsd + approvedMonth + target.proposedBudgetUsd >
      guard.monthlySpendCapUsd
    ) {
      throw new Error(
        `Monthly spend cap ($${guard.monthlySpendCapUsd.toFixed(2)}) would be exceeded by $${target.proposedBudgetUsd.toFixed(2)} brief.`
      );
    }

    if (target.proposedBudgetUsd > summary.availableReinvestmentUsd) {
      throw new Error(
        `Insufficient realized reinvestment pool ($${summary.availableReinvestmentUsd.toFixed(2)} available vs $${target.proposedBudgetUsd.toFixed(2)} required).`
      );
    }

    const approved: PromotionBrief = {
      ...target,
      status: 'approved',
      approvedAt: now.toISOString(),
      approvedBy: params.approvedBy?.trim() || 'studio-owner',
    };
    const nextBriefs = [...store.promotionBriefs];
    nextBriefs[idx] = approved;
    const nextStore = saveTreasuryStore({ ...store, promotionBriefs: nextBriefs }, storePath);

    return { brief: approved, store: nextStore };
  });
}

export async function rejectPromotionBrief(
  briefId: string,
  reason = 'Rejected by operator',
  storePath: string = DEFAULT_TREASURY_PATH
): Promise<{ brief: PromotionBrief; store: TreasuryStoreData }> {
  return enqueueFileWrite(storePath, () => {
    const store = loadTreasuryStore(storePath);
    const idx = store.promotionBriefs.findIndex((b) => b.id === briefId);
    if (idx === -1) {
      throw new Error(`Promotion brief ${briefId} not found.`);
    }
    const updated: PromotionBrief = {
      ...store.promotionBriefs[idx],
      status: 'rejected',
      frozenReason: reason,
    };
    const nextBriefs = [...store.promotionBriefs];
    nextBriefs[idx] = updated;
    const nextStore = saveTreasuryStore({ ...store, promotionBriefs: nextBriefs }, storePath);
    return { brief: updated, store: nextStore };
  });
}

/**
 * Immediately freezes every proposed or approved promotion brief (called by Global Kill-Switch).
 */
export async function freezeAllPromotionBriefs(
  reason = 'Global Kill-Switch engaged',
  storePath: string = DEFAULT_TREASURY_PATH
): Promise<{ frozenCount: number; store: TreasuryStoreData }> {
  return enqueueFileWrite(storePath, () => {
    const store = loadTreasuryStore(storePath);
    let frozenCount = 0;
    const nextBriefs = store.promotionBriefs.map((b) => {
      if (b.status === 'proposed' || b.status === 'approved') {
        frozenCount += 1;
        return {
          ...b,
          status: 'frozen_by_kill_switch' as const,
          frozenReason: reason,
        };
      }
      return b;
    });
    const nextStore = saveTreasuryStore({ ...store, promotionBriefs: nextBriefs }, storePath);
    return { frozenCount, store: nextStore };
  });
}
