import { GoogleGenAI } from '@google/genai';
import type {
  StudioConfig,
} from '../../src/types.ts';
import {
  DEFAULT_AI_BUDGET,
  getActiveModelQuotaLocks,
  getTodayAiUsageSummary,
  getTodayModelCallCounts,
  loadStudioState,
  recordModelQuotaLock,
} from '../stateStore.ts';

export const MODEL_NAME = 'gemini-4-hydrogen';
export const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const PAID_FALLBACK_MODEL = 'gemini-4-neon';

export function getGeminiClient(preferPaid = false): GoogleGenAI {
  const paidKey =
    process.env.API_KEY && process.env.API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.API_KEY
      : '';
  const freeKey =
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.GEMINI_API_KEY
      : '';
  const apiKey = preferPaid ? paidKey || freeKey : freeKey || paidKey;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your key in the Settings > Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API key not valid') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('401') ||
    msg.includes('403')
  ) {
    return false;
  }
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('500') ||
    msg.includes('429') ||
    msg.includes('404') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('high demand') ||
    msg.includes('temporarily') ||
    msg.includes('empty response payload') ||
    msg.includes('fetch failed') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('ECONNRESET') ||
    err instanceof SyntaxError
  );
}

const modelDailyQuotaUntil = new Map<string, number>();

export function isDailyQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const is429 = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
  if (!is429) return false;
  return (
    /requests per day|free_tier_requests|GenerateRequestsPerDay|PerDay|quota exceeded for metric/i.test(
      msg
    ) || /retry in\s+\d+h/i.test(msg)
  );
}

export function parseRetryDelayMs(msg: string): number {
  const hms = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)?s/i);
  if (hms) {
    const hrs = Number(hms[1] || 0);
    const mins = Number(hms[2] || 0);
    const secs = Number(hms[3] || 0);
    const totalMs = (hrs * 3600 + mins * 60 + secs) * 1000;
    if (totalMs > 0) return Math.min(24 * 3600 * 1000, totalMs);
  }
  return 60 * 60 * 1000; // 1 hour fallback cooldown
}

export function isHighDemandError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('503') || msg.includes('UNAVAILABLE') || /high demand/i.test(msg);
}

export function markModelDailyQuotaExhausted(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  const delayMs = parseRetryDelayMs(msg);
  const untilMs = Date.now() + delayMs;
  modelDailyQuotaUntil.set(model, untilMs);
  const limitMatch = msg.match(/limit:\s*(\d+)/i);
  const limitPerDay = limitMatch?.[1] ? Number(limitMatch[1]) : undefined;
  try {
    recordModelQuotaLock({
      model,
      reason: 'daily_quota',
      limitPerDay,
      resetsAt: new Date(untilMs).toISOString(),
      message: formatGeminiError(err).message,
      recordedAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal persistence
  }
}

export function markModelHighDemand(model: string, err: unknown): void {
  const untilMs = Date.now() + 90_000; // 90s temporary busy indicator
  try {
    recordModelQuotaLock({
      model,
      reason: 'high_demand',
      resetsAt: new Date(untilMs).toISOString(),
      message: formatGeminiError(err).message,
      recordedAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal persistence
  }
}

export const FREE_TIER_HYDROGEN_SOFT_CAP = 16;

export function isPaidFallbackEnabled(config?: StudioConfig): boolean {
  try {
    const budget = config?.aiBudget ?? loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
    return Boolean(budget.paidFallbackOnFreeFail) || (budget.monthlyHardUsdCeiling ?? 0) > 0;
  } catch {
    return false;
  }
}

export function isFreeTierStrictMode(): boolean {
  try {
    const budget = loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
    return (budget.monthlyHardUsdCeiling ?? 0) === 0;
  } catch {
    return true;
  }
}

export function isModelQuotaCoolingDown(model: string): boolean {
  const until = modelDailyQuotaUntil.get(model);
  if (until) {
    if (Date.now() < until) return true;
    modelDailyQuotaUntil.delete(model);
  }
  try {
    const persisted = getActiveModelQuotaLocks()[model.toLowerCase()];
    if (persisted && persisted.reason === 'daily_quota' && Date.parse(persisted.resetsAt) > Date.now()) {
      modelDailyQuotaUntil.set(model, Date.parse(persisted.resetsAt));
      return true;
    }
  } catch {
    // Non-fatal
  }
  // In strict $0 Free Tier mode (without Paid Fallback enabled), proactively protect gemini-4-hydrogen before 20 RPD wall
  if (model === MODEL_NAME && isFreeTierStrictMode() && !isPaidFallbackEnabled()) {
    try {
      const counts = getTodayModelCallCounts();
      const hydroUsed = counts[MODEL_NAME.toLowerCase()] ?? 0;
      if (hydroUsed >= FREE_TIER_HYDROGEN_SOFT_CAP) {
        return true;
      }
    } catch {
      // Non-fatal
    }
  }
  return false;
}

export function prioritizeAvailableAttempts<
  T extends { model: string; delayMs: number; isPaidFailover?: boolean },
>(attempts: T[]): T[] {
  const available = attempts.filter(
    (a) => Boolean(a.isPaidFailover) || !isModelQuotaCoolingDown(a.model)
  );
  if (available.length > 0) {
    // Ensure the first remaining attempt starts immediately with zero unnecessary delay
    return available.map((a, idx) => (idx === 0 ? { ...a, delayMs: 0 } : a));
  }
  // Every model is marked cooling down: keep one unique attempt per model (Flash Lite first)
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const a of attempts) {
    if (!seen.has(a.model)) {
      seen.add(a.model);
      unique.push(unique.length === 0 ? { ...a, delayMs: 0 } : a);
    }
  }
  return unique;
}

export function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  let extracted = raw;
  let codeLabel: string | number = 'Error';
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed.error?.message) {
      extracted = parsed.error.message;
      codeLabel = parsed.error.code ?? parsed.error.status ?? 'Error';
    }
  } catch {
    // Not raw JSON
  }

  if (
    extracted.includes('503') ||
    extracted.includes('UNAVAILABLE') ||
    /high demand/i.test(extracted)
  ) {
    return new Error(
      'Gemini Flash Lite is temporarily busy (high demand). Your $0 Free Tier daily quota is intact — please retry in a few seconds.'
    );
  }

  if (
    extracted.includes('429') ||
    extracted.includes('RESOURCE_EXHAUSTED') ||
    /exceeded your current quota/i.test(extracted)
  ) {
    const limitMatch = extracted.match(/limit:\s*(\d+)/i);
    const modelMatch = extracted.match(/model:\s*([a-z0-9._-]+)/i);
    const hmsMatch = extracted.match(/Please retry in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)?s/i);
    const modelStr = modelMatch?.[1] ?? 'Gemini Free Tier';
    const limitStr = limitMatch?.[1] ? ` (${limitMatch[1]} requests/day)` : '';
    let retryStr = '';
    if (hmsMatch) {
      const h = Number(hmsMatch[1] || 0);
      const m = Number(hmsMatch[2] || 0);
      const s = Math.round(Number(hmsMatch[3] || 0));
      const parts = [h > 0 ? `${h}h` : '', m > 0 ? `${m}m` : '', h === 0 && s > 0 ? `${s}s` : '']
        .filter(Boolean)
        .join(' ');
      if (parts) retryStr = ` Resets in ~${parts} (midnight PT).`;
    }
    return new Error(
      `Free Tier daily request quota reached on ${modelStr}${limitStr}.${retryStr} Wait for reset or select a billing-enabled API key in Settings > Secrets to raise your daily quota.`
    );
  }

  if (codeLabel !== 'Error') {
    return new Error(`Gemini API (${codeLabel}): ${extracted}`);
  }
  return err instanceof Error ? err : new Error(raw);
}


const inFlightRequestKeys = new Set<string>();
const recentCompletedRequests = new Map<string, number>();

export function estimatePaidEquivalentUsd(
  inputTokens: number,
  outputTokens: number,
  model?: string
): number {
  const lower = (model ?? '').toLowerCase();
  if (lower.includes('neon') || lower.includes('carbon') || lower.includes('pro')) {
    return (inputTokens * 1.25 + outputTokens * 5.0) / 1_000_000;
  }
  // Reference paid-tier Flash/Hydrogen pricing estimate ($0.10 / 1M input, $0.40 / 1M output)
  return (inputTokens * 0.1 + outputTokens * 0.4) / 1_000_000;
}

export function assertDailyAiBudget(config?: StudioConfig): void {
  const budget = config?.aiBudget ?? loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
  const today = getTodayAiUsageSummary();
  // When Paid Fallback is enabled, allow spilling above the Free Tier cap up to a 500-call / 5M-token safety rail
  const effectiveCallLimit = budget.paidFallbackOnFreeFail
    ? Math.max(budget.dailyCallLimit, 500)
    : budget.dailyCallLimit;
  const effectiveTokenLimit = budget.paidFallbackOnFreeFail
    ? Math.max(budget.dailyTokenLimit, 5_000_000)
    : budget.dailyTokenLimit;

  if (today.callsToday >= effectiveCallLimit) {
    throw new Error(
      `AI Budget Ceiling reached (${today.callsToday}/${effectiveCallLimit} daily Gemini calls). Raise the cap in Ledgers > AI Usage & Budget to continue.`
    );
  }
  if (today.tokensToday >= effectiveTokenLimit) {
    throw new Error(
      `AI Token Ceiling reached (${today.tokensToday.toLocaleString()}/${effectiveTokenLimit.toLocaleString()} daily tokens). Raise the daily token cap in Ledgers > AI Usage & Budget.`
    );
  }
}

export function acquireDuplicateGuard(key: string): () => void {
  const now = Date.now();
  // Prune stale entries older than 30s
  for (const [k, ts] of recentCompletedRequests.entries()) {
    if (now - ts > 30_000) recentCompletedRequests.delete(k);
  }
  if (inFlightRequestKeys.has(key)) {
    throw new Error('Duplicate AI request already in progress for this exact topic. Wait for the active run to finish.');
  }
  const lastCompleted = recentCompletedRequests.get(key);
  if (lastCompleted && now - lastCompleted < 6000) {
    throw new Error('Duplicate AI request guard: this exact request just completed seconds ago.');
  }
  inFlightRequestKeys.add(key);
  return () => {
    inFlightRequestKeys.delete(key);
    recentCompletedRequests.set(key, Date.now());
  };
}
