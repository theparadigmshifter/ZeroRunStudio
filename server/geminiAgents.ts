import fs from 'fs';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentRoomDepartment,
  AgentStepTrace,
  AiUsageEntry,
  CampaignReferenceInput,
  CaptionSegment,
  CreativeDirection,
  Engine1Artifact,
  Engine2Artifact,
  Engine3Artifact,
  Engine4Artifact,
  EngineId,
  FieldIdeaSuggestion,
  GeneratedSearchIdea,
  HiredAgentAvatarArchetype,
  HiredStudioAgent,
  IdeaFieldType,
  InterviewMessage,
  PipelineRun,
  QualityTier,
  RecruitApplicant,
  RevenueEngineDefinition,
  ReviewLogEntry,
  ReviewStatus,
  RoadmapItem,
  SatireDraft,
  SceneVisualCue,
  ScriptPolishMeta,
  StudioAiDeepScanResult,
  StudioConfig,
  StudioHealthReport,
  VisualMotif,
  VisualStylePillar,
  WinnerEntry,
} from '../src/types.ts';
import { resolveStudioEngine } from '../src/lib/engineRegistry.ts';
import { getIdeaModelOption, type IdeaModelOptionId } from '../src/lib/ideaModels.ts';
import { computeTopicHash } from './trendsProxy.ts';
import {
  appendAiUsageEntry,
  clearModelQuotaLock,
  DEFAULT_AI_BUDGET,
  getActiveModelQuotaLocks,
  getTodayAiUsageSummary,
  getTodayModelCallCounts,
  loadStudioState,
  recordModelQuotaLock,
} from './stateStore.ts';

const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const PAID_FALLBACK_MODEL = 'gemini-4-neon';

function getGeminiClient(preferPaid = false): GoogleGenAI {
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

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function buildCaptionSegments(script: string, rateStr: string): CaptionSegment[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  const speedMultiplier = rateStr.includes('+8') ? 1.08 : 1.0;
  const secPerWord = 0.36 / speedMultiplier;
  let cursor = 0;
  return words.map((word) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + secPerWord).toFixed(2));
    cursor += secPerWord;
    return { word, startSec, endSec };
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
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

function isDailyQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const is429 = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
  if (!is429) return false;
  return (
    /requests per day|free_tier_requests|GenerateRequestsPerDay|PerDay|quota exceeded for metric/i.test(
      msg
    ) || /retry in\s+\d+h/i.test(msg)
  );
}

function parseRetryDelayMs(msg: string): number {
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

function isHighDemandError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('503') || msg.includes('UNAVAILABLE') || /high demand/i.test(msg);
}

function markModelDailyQuotaExhausted(model: string, err: unknown): void {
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

function markModelHighDemand(model: string, err: unknown): void {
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

const FREE_TIER_HYDROGEN_SOFT_CAP = 16;

function isPaidFallbackEnabled(config?: StudioConfig): boolean {
  try {
    const budget = config?.aiBudget ?? loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
    return Boolean(budget.paidFallbackOnFreeFail) || (budget.monthlyHardUsdCeiling ?? 0) > 0;
  } catch {
    return false;
  }
}

function isFreeTierStrictMode(): boolean {
  try {
    const budget = loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
    return (budget.monthlyHardUsdCeiling ?? 0) === 0;
  } catch {
    return true;
  }
}

function isModelQuotaCoolingDown(model: string): boolean {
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

function prioritizeAvailableAttempts<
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

function formatGeminiError(err: unknown): Error {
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

function stripJsonFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

interface ReferenceContext {
  campaignName?: string;
  writerBrief: string;
  visualBrief: string;
  toneAnchors: string[];
  visualKeywords: string[];
  mustAvoid: string;
}

interface ProductionDialRuntime {
  dial: number;
  label: string;
  criticBar: number;
  skipRewriteLoop: boolean;
  craftDirective: string;
}

function resolveProductionDialRuntime(
  dialInput: number | undefined,
  qualityTier: QualityTier
): ProductionDialRuntime {
  const dial =
    typeof dialInput === 'number' && Number.isFinite(dialInput)
      ? Math.max(0, Math.min(100, Math.round(dialInput)))
      : qualityTier === 'draft'
        ? 15
        : qualityTier === 'cinema'
          ? 80
          : 50;

  if (dial < 20) {
    return {
      dial,
      label: 'Make a Turd',
      criticBar: 5,
      skipRewriteLoop: true,
      craftDirective:
        'PRODUCTION DIAL 0-19 ("Make a Turd" — Minimum-Viable Speed Mode): Keep responses ultra-short, punchy, and lean on output tokens. Deliver a direct single-pass draft with minimal ceremony.',
    };
  }
  if (dial < 40) {
    return {
      dial,
      label: 'Rough Slop',
      criticBar: 6,
      skipRewriteLoop: true,
      craftDirective:
        'PRODUCTION DIAL 20-39 ("Rough Slop" — Fast Scrappy Draft): Prioritize speed and low token burn. Write brisk, functional copy with one clear hook and lean scene cues.',
    };
  }
  if (dial < 65) {
    return {
      dial,
      label: 'Solid Daily',
      criticBar: 8,
      skipRewriteLoop: false,
      craftDirective:
        'PRODUCTION DIAL 40-64 ("Solid Daily" — Balanced Studio Standard): Deliver crisp rhythm, sharp hooks, and clean visual direction ready for daily publishing.',
    };
  }
  if (dial < 85) {
    return {
      dial,
      label: 'Studio Grade',
      criticBar: 8,
      skipRewriteLoop: false,
      craftDirective:
        'PRODUCTION DIAL 65-84 ("Studio Grade" — Elevated Polish): Push for standout phrasing, layered comedic or narrative contrast, vivid camera/lighting beats, and tight pacing with zero filler.',
    };
  }
  return {
    dial,
    label: 'HER Golden Goose',
    criticBar: 9,
    skipRewriteLoop: false,
    craftDirective:
      'PRODUCTION DIAL 85-100 ("HER Golden Goose" — Flagship Auteur Craft): Spare no creative effort. Craft an unforgettable opening 2-second hook, surgical subtext, razor-sharp cadence, and bespoke cinema-grade visual/sound direction worthy of a breakout viral flagship.',
  };
}

interface AgentCallContext {
  qualityTier: QualityTier;
  productionDial?: number;
  operation: AiUsageEntry['operation'];
  engineId?: EngineId;
  engineDefinition?: RevenueEngineDefinition;
  referenceContext?: ReferenceContext | null;
  hiredCrew?: HiredStudioAgent[];
  onCostRecorded?: (usd: number) => void;
}

function sanitizeCameraMotionCue(raw: string | undefined): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Slow Push-In';
  if (/ffmpeg|-vf|zoompan|scale=|crop=|min\(zoom/i.test(cleaned)) {
    if (/zoom.*in|zoom\+|min\(zoom/i.test(cleaned)) return 'Slow Zoom In';
    if (/zoom.*out|zoom-/i.test(cleaned)) return 'Slow Pull-Out';
    if (/pan|x=|iw\//i.test(cleaned)) return 'Pan Across Frame';
    return 'Ken Burns Push-In';
  }
  return cleaned.length > 26 ? `${cleaned.slice(0, 24).trim()}…` : cleaned;
}

function trimAtWordBoundary(text: string, maxLen: number): string {
  const cleaned = text.trim();
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.65 ? slice.slice(0, lastSpace) : slice).trim();
}

function escapeYamlString(val: string | undefined): string {
  return (val ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').trim();
}

function escapeMarkdownCell(val: string | undefined): string {
  return (val ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

const inFlightRequestKeys = new Set<string>();
const recentCompletedRequests = new Map<string, number>();

function estimatePaidEquivalentUsd(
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

function assertDailyAiBudget(config?: StudioConfig): void {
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

function acquireDuplicateGuard(key: string): () => void {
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

async function callJsonAgent<T>(
  ai: GoogleGenAI,
  ctx: AgentCallContext,
  systemInstruction: string,
  prompt: string,
  responseSchema: Record<string, unknown>,
  thinkingLevel: ThinkingLevel,
  options?: {
    inlineParts?: Array<{ inlineData: { mimeType: string; data: string } }>;
    skipReferenceInjection?: boolean;
  }
): Promise<{ data: T; latencyMs: number; model: string }> {
  assertDailyAiBudget();
  const start = Date.now();
  const freeStrict = isFreeTierStrictMode();
  const dialRuntime = resolveProductionDialRuntime(ctx.productionDial, ctx.qualityTier);
  let effectiveThinking = thinkingLevel;
  if (!freeStrict && dialRuntime.dial >= 85) {
    // Paid Wallet + HER Golden Goose: elevate thinking depth across every agent pass
    effectiveThinking =
      thinkingLevel === ThinkingLevel.LOW
        ? ThinkingLevel.MEDIUM
        : thinkingLevel === ThinkingLevel.MEDIUM
          ? ThinkingLevel.HIGH
          : thinkingLevel;
  } else if (ctx.qualityTier === 'cinema' && thinkingLevel === ThinkingLevel.LOW) {
    effectiveThinking = ThinkingLevel.MEDIUM;
  }

  const budgetNow = loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
  const leanTokenMode = Boolean(budgetNow.leanTokenMode);
  if (leanTokenMode && ctx.qualityTier !== 'cinema' && effectiveThinking === ThinkingLevel.MEDIUM) {
    effectiveThinking = ThinkingLevel.LOW;
  }

  let enrichedSystemInstruction = leanTokenMode
    ? `${systemInstruction}\n\nCraft target: ${dialRuntime.label}. Keep output crisp, tight, and token-lean.`
    : `${systemInstruction}\n\n--- PRODUCTION CRAFT TARGET ---\n${dialRuntime.craftDirective}`;
  const refCtx = ctx.referenceContext;
  if (refCtx && !options?.skipReferenceInjection) {
    const isVisualAgent =
      /creative director|storyboard|halftone|visual/i.test(systemInstruction);
    const refLines = [
      '\n\n--- CAMPAIGN REFERENCE INPUT CHAIN (USER INSPIRATION BRIEF) ---',
      refCtx.campaignName
        ? `Campaign: ${refCtx.campaignName}`
        : null,
      isVisualAgent
        ? `Visual Direction Anchor: ${leanTokenMode ? refCtx.visualBrief.slice(0, 220) : refCtx.visualBrief}`
        : `Writer & Voice Anchor: ${leanTokenMode ? refCtx.writerBrief.slice(0, 220) : refCtx.writerBrief}`,
      refCtx.toneAnchors.length > 0
        ? `Tone Anchors: ${refCtx.toneAnchors.slice(0, leanTokenMode ? 4 : 8).join(', ')}`
        : null,
      refCtx.visualKeywords.length > 0
        ? `Visual Motifs & Vibe: ${refCtx.visualKeywords.slice(0, leanTokenMode ? 4 : 8).join(', ')}`
        : null,
      refCtx.mustAvoid
        ? `Strict Avoid List: ${leanTokenMode ? refCtx.mustAvoid.slice(0, 140) : refCtx.mustAvoid}`
        : null,
      'Honor these user-supplied inspiration materials naturally without sounding robotic.',
    ].filter(Boolean);
    enrichedSystemInstruction = `${enrichedSystemInstruction}${refLines.join('\n')}`;
  }

  if (ctx.engineDefinition && !options?.skipReferenceInjection) {
    const eng = ctx.engineDefinition;
    const isCustomOrOverridden = !eng.isBuiltIn || Boolean(eng.teamVoiceDirective?.trim());
    if (isCustomOrOverridden) {
      const voiceDir = eng.teamVoiceDirective
        ? leanTokenMode
          ? eng.teamVoiceDirective.slice(0, 220)
          : eng.teamVoiceDirective
        : null;
      const engineBriefLines = [
        `\n\n--- ACTIVE MODULAR REVENUE ENGINE: ${eng.code}. ${eng.name.toUpperCase()} ---`,
        `Niche Focus: ${eng.niche}`,
        eng.topicsCovered.length > 0 ? `Core Topics Covered: ${eng.topicsCovered.join(', ')}` : null,
        `Monetization & CTA Focus: ${eng.monetization}`,
        voiceDir ? `Team Voice & Domain Directive: ${voiceDir}` : null,
        !eng.isBuiltIn
          ? 'IMPORTANT: Tailor 100% of terminology, references, hooks, titles, tags, and CTAs to this engine domain.'
          : null,
      ].filter(Boolean);
      enrichedSystemInstruction = `${enrichedSystemInstruction}${engineBriefLines.join('\n')}`;
    }
  }

  if (ctx.hiredCrew && ctx.hiredCrew.length > 0 && !options?.skipReferenceInjection) {
    const crewSlice = leanTokenMode ? ctx.hiredCrew.slice(0, 3) : ctx.hiredCrew;
    const crewLines = crewSlice.map((agent) =>
      leanTokenMode
        ? `- ${agent.fullName} (${agent.title}): ${agent.systemPromptDirective.slice(0, 140)}`
        : `- ${agent.fullName} (${agent.title} · ${agent.department}): ${agent.systemPromptDirective} [Voice/Taste: ${agent.personality}]`
    );
    enrichedSystemInstruction = `${enrichedSystemInstruction}\n\n--- ON-DUTY HIRED STUDIO SPECIALISTS ---\n${crewLines.join('\n')}`;
  }

  if (!options?.skipReferenceInjection) {
    try {
      const allLessons = loadStudioState().config.rejectedLessons ?? [];
      if (allLessons.length > 0) {
        const engineSpecific = allLessons.filter((l) => l.engineId === ctx.engineId);
        const globalOther = allLessons.filter((l) => l.engineId !== ctx.engineId);
        const relevant = [...engineSpecific, ...globalOther].slice(0, leanTokenMode ? 4 : 8);
        const lessonLines = relevant.map((l) =>
          leanTokenMode
            ? `- AVOID (${l.reasonTags.slice(0, 2).join(', ') || 'rejected'}): ${l.avoidRule.slice(0, 110)}`
            : `- AVOID (${l.reasonTags.join(', ') || 'rejected draft'}): ${l.avoidRule}${l.note ? ` [Director note on "${l.topicTitle.slice(0, 60)}": ${l.note}]` : ''}`
        );
        enrichedSystemInstruction = `${enrichedSystemInstruction}\n\n--- STUDIO REJECTION MEMORY ---\n${lessonLines.join('\n')}`;
      }
    } catch {
      // Ignore state read failures for rejection memory
    }
  }

  const contentsPayload =
    options?.inlineParts && options.inlineParts.length > 0
      ? { parts: [...options.inlineParts, { text: prompt }] }
      : prompt;

  const paidFallback = isPaidFallbackEnabled();
  const attempts: Array<{ model: string; delayMs: number; useThinking: boolean; isPaidFailover?: boolean }> =
    freeStrict
      ? paidFallback
        ? [
            { model: FALLBACK_MODEL, delayMs: 0, useThinking: false },
            { model: FALLBACK_MODEL, delayMs: 900, useThinking: false },
            { model: MODEL_NAME, delayMs: 300, useThinking: false, isPaidFailover: true },
            { model: PAID_FALLBACK_MODEL, delayMs: 300, useThinking: false, isPaidFailover: true },
          ]
        : [
            { model: FALLBACK_MODEL, delayMs: 0, useThinking: false },
            { model: FALLBACK_MODEL, delayMs: 1400, useThinking: false },
            { model: FALLBACK_MODEL, delayMs: 2800, useThinking: false },
          ]
      : ctx.qualityTier === 'draft' || dialRuntime.dial < 40
        ? [
            { model: FALLBACK_MODEL, delayMs: 0, useThinking: false },
            { model: MODEL_NAME, delayMs: 400, useThinking: false },
            { model: PAID_FALLBACK_MODEL, delayMs: 400, useThinking: false, isPaidFailover: true },
          ]
        : [
            { model: MODEL_NAME, delayMs: 0, useThinking: true },
            { model: FALLBACK_MODEL, delayMs: 600, useThinking: false },
            { model: PAID_FALLBACK_MODEL, delayMs: 400, useThinking: false, isPaidFailover: true },
          ];

  const plannedAttempts = prioritizeAvailableAttempts(attempts);
  const exhaustedInCall = new Set<string>();
  let lastError: unknown;
  let lastHighDemandError: unknown;
  let lastAttemptedModel = plannedAttempts[0].model;
  for (const attempt of plannedAttempts) {
    if (exhaustedInCall.has(attempt.model)) continue;
    lastAttemptedModel = attempt.model;
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const attemptUsesPaid =
        !freeStrict || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: contentsPayload,
        config: {
          systemInstruction: enrichedSystemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
          ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: effectiveThinking } } : {}),
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) {
        throw new Error('Gemini returned an empty response payload.');
      }
      const parsed = JSON.parse(raw) as T;
      try {
        clearModelQuotaLock(attempt.model);
      } catch {
        // Non-fatal
      }
      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((enrichedSystemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const totalTokens = usage?.totalTokenCount ?? inputTokens + outputTokens;

      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      const actualCostUsd = attemptUsesPaid ? paidEquiv : 0;
      ctx.onCostRecorded?.(actualCostUsd);

      try {
        appendAiUsageEntry({
          operation: ctx.operation,
          engineId: ctx.engineId,
          model: attempt.model,
          qualityTier: ctx.qualityTier,
          inputTokens,
          outputTokens,
          totalTokens,
          latencyMs,
          actualCostUsd,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Never fail a completed AI call due to telemetry write error
      }

      return { data: parsed, latencyMs, model: attempt.model };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        exhaustedInCall.add(attempt.model);
        continue;
      }
      if (isHighDemandError(err)) {
        lastHighDemandError = err;
        markModelHighDemand(attempt.model, err);
      }
      if (!isTransientError(err)) {
        const formatted = formatGeminiError(err);
        try {
          appendAiUsageEntry({
            operation: ctx.operation,
            engineId: ctx.engineId,
            model: attempt.model,
            qualityTier: ctx.qualityTier,
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            latencyMs: Date.now() - start,
            actualCostUsd: 0,
            estimatedPaidEquivalentUsd: 0,
            status: 'error',
            errorMessage: formatted.message.slice(0, 180),
          });
        } catch {
          // Ignore telemetry error
        }
        throw formatted;
      }
    }
  }
  const formatted = formatGeminiError(lastHighDemandError ?? lastError);
  try {
    appendAiUsageEntry({
      operation: ctx.operation,
      engineId: ctx.engineId,
      model: lastAttemptedModel,
      qualityTier: ctx.qualityTier,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      latencyMs: Date.now() - start,
      actualCostUsd: 0,
      estimatedPaidEquivalentUsd: 0,
      status: 'error',
      errorMessage: formatted.message.slice(0, 180),
    });
  } catch {
    // Ignore telemetry error
  }
  throw formatted;
}

const VALID_PILLARS = new Set<VisualStylePillar>([
  'anime-noir',
  'cyberpunk-brutalist',
  'scifi-futurist',
  'dark-noir-manga',
]);

const VALID_MOTIFS = new Set<VisualMotif>([
  'monolith-grid',
  'speed-lines',
  'noir-venetian',
  'hud-reticle',
  'halftone-slash',
  'skyline-rain',
]);

const DEFAULT_PALETTES: Record<VisualStylePillar, CreativeDirection['palette']> = {
  'anime-noir': {
    bgPrimary: '#07080F',
    bgSecondary: '#111322',
    accentPrimary: '#FF2A5F',
    accentSecondary: '#38BDF8',
    inkText: '#F8FAFC',
  },
  'cyberpunk-brutalist': {
    bgPrimary: '#06090F',
    bgSecondary: '#101521',
    accentPrimary: '#00F0B5',
    accentSecondary: '#F59E0B',
    inkText: '#F1F5F9',
  },
  'scifi-futurist': {
    bgPrimary: '#050A14',
    bgSecondary: '#0E1729',
    accentPrimary: '#38BDF8',
    accentSecondary: '#A855F7',
    inkText: '#F8FAFC',
  },
  'dark-noir-manga': {
    bgPrimary: '#09090B',
    bgSecondary: '#18181B',
    accentPrimary: '#E11D48',
    accentSecondary: '#FBBF24',
    inkText: '#FAFAF9',
  },
};

function sanitizeHexColor(val: string | undefined, fallback: string): string {
  return typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val.trim()) ? val.trim() : fallback;
}

const CHAIN_TONE_GUIDES: Record<string, string> = {
  'satire-commentary':
    'CHAIN 01 (Satirical Tech & Gaming VO): Write like an elite late-night cyberpunk essayist + standup comic. Crisp 2-second cold-open hook with immediate irony, short punchy rhythmic beats for voiceover delivery, zero generic YouTuber hype ("let\'s dive in", "buckle up", "insane"), razor-sharp hardware/culture specificity, strictly 80–115 spoken words.',
  'vintage-comic':
    'CHAIN 02 (Dark-Noir Graphic Novel & Weird History VO): Write like a prestige animated anthology narrator (Cowboy Bebop / Sin City / Akira documentary energy). Drop the listener straight into a vivid sensory scene, escalate bizarre historical irony across beats, and land a haunting or darkly funny closing line, strictly 120–155 spoken words.',
  'trend-jacking':
    'CHAIN 03 (High-Signal X / Threads Voice): Write like a sharp industry insider dropping an instantly quotable observation. Strictly <= 220 characters, zero hashtags, zero emojis, zero corporate stiffness. Polish the reply funnel so it sounds like an understated peer recommendation.',
  'seo-directory':
    'CHAIN 04 (Authoritative Lab-Reviewer Editorial Copy): Write crisp, opinionated hardware/software verdict prose with concrete trade-offs, zero filler adjectives, and sharp buyer clarity.',
};

async function runProfessionalScriptwriterAgent(params: {
  ai: GoogleGenAI;
  ctx: AgentCallContext;
  engineId: EngineId;
  topicTitle: string;
  draftHook: string;
  draftBody: string;
  secondaryCopy?: string;
}): Promise<{
  polishedHook: string;
  polishedBody: string;
  polishedSecondary: string;
  scriptPolish: ScriptPolishMeta;
  step: AgentStepTrace;
}> {
  const { ai, ctx, engineId, topicTitle, draftHook, draftBody, secondaryCopy = '' } = params;
  const baseGuide =
    CHAIN_TONE_GUIDES[engineId] ??
    CHAIN_TONE_GUIDES[ctx.engineDefinition?.baseArchetype ?? 'satire-commentary'] ??
    CHAIN_TONE_GUIDES['satire-commentary'];
  const chainGuide = ctx.engineDefinition && !ctx.engineDefinition.isBuiltIn
    ? `CHAIN ${ctx.engineDefinition.code} (${ctx.engineDefinition.name} — ${ctx.engineDefinition.niche}): ${ctx.engineDefinition.teamVoiceDirective}\nBase pacing rules: ${baseGuide}`
    : baseGuide;

  const res = await callJsonAgent<{
    polishedHook: string;
    polishedBody: string;
    polishedSecondary: string;
    chainToneProfile: string;
    voDeliveryStyle: string;
    pacingNotes: string;
    emphasisWords: string[];
    polishSummary: string;
  }>(
    ai,
    ctx,
    `You are the Showrunner & Professional Scriptwriter Sub-Agent for ZeroRun Studio. Your sole job is to elevate rough AI drafts into broadcast-grade voiceover scripts and razor-sharp copy tailored to the target chain. Eliminate robotic phrasing, clichés, stiff transitions, and flat cadence. Optimize rhythm for spoken human breath and dramatic timing.\n\n${chainGuide}`,
    `Topic: ${topicTitle}\nCurrent Hook / Lead: ${draftHook}\nCurrent Script / Copy:\n${draftBody}\n${secondaryCopy ? `Secondary Copy (Reply Funnel / CTA):\n${secondaryCopy}` : ''}\n\nRewrite and polish the hook, body, and secondary copy (preserve core factual specifics) and return concrete VO delivery/pacing instructions.`,
    {
      type: Type.OBJECT,
      properties: {
        polishedHook: { type: Type.STRING, description: 'Upgraded 2-3 second hook or headline lead.' },
        polishedBody: { type: Type.STRING, description: 'Broadcast-polished VO script or copy.' },
        polishedSecondary: { type: Type.STRING, description: 'Polished secondary CTA or reply funnel (or empty string if unused).' },
        chainToneProfile: { type: Type.STRING, description: 'Concise label for the calibrated tone profile.' },
        voDeliveryStyle: { type: Type.STRING, description: 'Exact vocal delivery direction (cadence, pitch, attitude).' },
        pacingNotes: { type: Type.STRING, description: 'Breath pauses, beat drops, and emphasis timing.' },
        emphasisWords: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '4-6 punch words that should pop visually in kinetic captions.',
        },
        polishSummary: { type: Type.STRING, description: '1-sentence summary of what was elevated in this pass.' },
      },
      required: [
        'polishedHook',
        'polishedBody',
        'polishedSecondary',
        'chainToneProfile',
        'voDeliveryStyle',
        'pacingNotes',
        'emphasisWords',
        'polishSummary',
      ],
    },
    ThinkingLevel.MEDIUM
  );

  const polishedBody =
    engineId === 'trend-jacking'
      ? trimAtWordBoundary(res.data.polishedBody, 230)
      : res.data.polishedBody.trim();

  const scriptPolish: ScriptPolishMeta = {
    chainToneProfile: res.data.chainToneProfile.trim(),
    voDeliveryStyle: res.data.voDeliveryStyle.trim(),
    pacingNotes: res.data.pacingNotes.trim(),
    emphasisWords: (res.data.emphasisWords ?? []).slice(0, 6),
    polishSummary: res.data.polishSummary.trim(),
  };

  const step: AgentStepTrace = {
    agentName: 'Sub-Agent · Professional Scriptwriter',
    role: `Polishes VO cadence, spoken rhythm, and copy tone for ${engineId}`,
    model: res.model,
    latencyMs: res.latencyMs,
    status: 'completed',
    summary: `${scriptPolish.chainToneProfile}: ${scriptPolish.polishSummary}`,
    outputPayload: {
      chainToneProfile: scriptPolish.chainToneProfile,
      voDeliveryStyle: scriptPolish.voDeliveryStyle,
      pacingNotes: scriptPolish.pacingNotes,
      emphasisWords: scriptPolish.emphasisWords,
      polishedHook: res.data.polishedHook,
      polishedBody,
    },
  };

  return {
    polishedHook: res.data.polishedHook.trim() || draftHook,
    polishedBody: polishedBody || draftBody,
    polishedSecondary: res.data.polishedSecondary.trim() || secondaryCopy,
    scriptPolish,
    step,
  };
}

async function runCreativeDirectorAgent(params: {
  ai: GoogleGenAI;
  ctx: AgentCallContext;
  engineId: EngineId;
  topicTitle: string;
  polishedHook: string;
  polishedBody: string;
  scriptPolish: ScriptPolishMeta;
  criticScore: number;
  isAutoMode: boolean;
}): Promise<{
  creativeDirection: CreativeDirection;
  step: AgentStepTrace;
}> {
  const { ai, ctx, engineId, topicTitle, polishedHook, polishedBody, scriptPolish, criticScore, isAutoMode } =
    params;

  const res = await callJsonAgent<{
    stylePillar: VisualStylePillar;
    aestheticLabel: string;
    inspirations: string[];
    palette: {
      bgPrimary: string;
      bgSecondary: string;
      accentPrimary: string;
      accentSecondary: string;
      inkText: string;
    };
    typographyStyle: string;
    cameraLanguage: string;
    soundDesignCue: string;
    sceneBeats: Array<{
      beatLabel: string;
      startPct: number;
      shotType: string;
      lighting: string;
      motif: VisualMotif;
      focalCaption: string;
    }>;
    directorScore: number;
    autoModeApproved: boolean;
    approvalVerdict: string;
  }>(
    ai,
    ctx,
    `You are the Creative Director Sub-Agent for ZeroRun Studio. You establish a unified, unmistakable, high-taste visual identity drawn from our studio's signature canon: Anime (Akira, Ghost in the Shell, Cowboy Bebop cel-drama), Sci-Fi, Cyberpunk, Dark Noir (high-contrast chiaroscuro rain & ink), Brutalist (monolithic Swiss/concrete typographic grids), and Futurist (kinetic diagonal speed lines & tactical HUD geometry).

In Auto Mode, YOU are the final Creative Approval Gate before publishing. Grade the combined package (VO script sharpness + visual cohesion + originality) strictly from 1 to 10. Set autoModeApproved=true ONLY when directorScore >= 8 AND the upstream Critic score is >= 8 AND the copy has zero generic filler.

Choose stylePillar from: "anime-noir", "cyberpunk-brutalist", "scifi-futurist", "dark-noir-manga".
For sceneBeats, output 4 to 6 chronological beats (startPct progressing smoothly from 0.0 to 0.85) with motif strictly from: "monolith-grid", "speed-lines", "noir-venetian", "hud-reticle", "halftone-slash", "skyline-rain".
Keep palette colors rich dark cinema hex backgrounds (#05080F to #18181B) paired with striking high-contrast cinema accents and crisp readable inkText (#F1F5F9 or #FAFAF9).`,
    `Engine Chain: ${engineId}
Auto Mode Active: ${isAutoMode ? 'YES (Creative Director holds final pre-publish approval authority)' : 'NO (Manual Studio Review)'}
Upstream Critic Score: ${criticScore}/10
Topic: ${topicTitle}
Polished Hook: ${polishedHook}
VO Tone Profile: ${scriptPolish.chainToneProfile} (${scriptPolish.voDeliveryStyle})
Polished Script / Copy:
${polishedBody}`,
    {
      type: Type.OBJECT,
      properties: {
        stylePillar: {
          type: Type.STRING,
          enum: ['anime-noir', 'cyberpunk-brutalist', 'scifi-futurist', 'dark-noir-manga'],
        },
        aestheticLabel: { type: Type.STRING, description: 'Unified art direction title.' },
        inspirations: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '3-4 visual reference pillars (e.g. Anime, Dark Noir, Brutalist, Cyberpunk).',
        },
        palette: {
          type: Type.OBJECT,
          properties: {
            bgPrimary: { type: Type.STRING },
            bgSecondary: { type: Type.STRING },
            accentPrimary: { type: Type.STRING },
            accentSecondary: { type: Type.STRING },
            inkText: { type: Type.STRING },
          },
          required: ['bgPrimary', 'bgSecondary', 'accentPrimary', 'accentSecondary', 'inkText'],
        },
        typographyStyle: { type: Type.STRING },
        cameraLanguage: { type: Type.STRING },
        soundDesignCue: { type: Type.STRING },
        sceneBeats: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              beatLabel: { type: Type.STRING },
              startPct: { type: Type.NUMBER },
              shotType: { type: Type.STRING },
              lighting: { type: Type.STRING },
              motif: {
                type: Type.STRING,
                enum: [
                  'monolith-grid',
                  'speed-lines',
                  'noir-venetian',
                  'hud-reticle',
                  'halftone-slash',
                  'skyline-rain',
                ],
              },
              focalCaption: { type: Type.STRING, description: '3-6 word brutalist graphic callout.' },
            },
            required: ['beatLabel', 'startPct', 'shotType', 'lighting', 'motif', 'focalCaption'],
          },
        },
        directorScore: { type: Type.INTEGER, description: 'Strict 1-10 cohesion and craft score.' },
        autoModeApproved: { type: Type.BOOLEAN },
        approvalVerdict: { type: Type.STRING, description: 'Concise director sign-off or rejection note.' },
      },
      required: [
        'stylePillar',
        'aestheticLabel',
        'inspirations',
        'palette',
        'typographyStyle',
        'cameraLanguage',
        'soundDesignCue',
        'sceneBeats',
        'directorScore',
        'autoModeApproved',
        'approvalVerdict',
      ],
    },
    ThinkingLevel.MEDIUM
  );

  const pillar: VisualStylePillar = VALID_PILLARS.has(res.data.stylePillar)
    ? res.data.stylePillar
    : engineId === 'vintage-comic'
      ? 'dark-noir-manga'
      : 'cyberpunk-brutalist';
  const fallbackPalette = DEFAULT_PALETTES[pillar];

  const directorScore = Math.max(1, Math.min(10, Math.round(res.data.directorScore ?? 8)));
  const approved = Boolean(res.data.autoModeApproved) && directorScore >= 8 && criticScore >= 8;

  const rawBeats = (res.data.sceneBeats ?? []).slice(0, 6);
  const sceneBeats: SceneVisualCue[] =
    rawBeats.length > 0
      ? rawBeats.map((b, idx) => ({
          beatLabel: b.beatLabel?.trim() || `0${idx + 1} · BEAT`,
          startPct:
            typeof b.startPct === 'number' && Number.isFinite(b.startPct)
              ? Math.max(0, Math.min(0.92, Number(b.startPct.toFixed(2))))
              : Number((idx / Math.max(1, rawBeats.length)).toFixed(2)),
          shotType: b.shotType?.trim() || 'Low-angle brutalist push-in',
          lighting: b.lighting?.trim() || 'Chiaroscuro rim light through rain haze',
          motif: VALID_MOTIFS.has(b.motif)
            ? b.motif
            : (['skyline-rain', 'monolith-grid', 'speed-lines', 'hud-reticle'] as VisualMotif[])[
                idx % 4
              ],
          focalCaption: (b.focalCaption?.trim() || polishedHook).slice(0, 48).toUpperCase(),
        }))
      : [
          {
            beatLabel: '01 · COLD OPEN',
            startPct: 0,
            shotType: 'Dutch-tilt anime close-up',
            lighting: 'Hard noir key light',
            motif: 'skyline-rain',
            focalCaption: polishedHook.slice(0, 42).toUpperCase(),
          },
          {
            beatLabel: '02 · ESCALATION',
            startPct: 0.35,
            shotType: 'Brutalist orthographic cut',
            lighting: 'Rim-lit concrete haze',
            motif: 'monolith-grid',
            focalCaption: 'SIGNAL OVER NOISE',
          },
          {
            beatLabel: '03 · TURN',
            startPct: 0.68,
            shotType: 'Kinetic anime whip-pan',
            lighting: 'High-contrast accent strobe',
            motif: 'speed-lines',
            focalCaption: 'REALITY CHECK',
          },
        ];

  const creativeDirection: CreativeDirection = {
    stylePillar: pillar,
    aestheticLabel: res.data.aestheticLabel?.trim() || 'Cyberpunk Brutalist Noir',
    inspirations:
      Array.isArray(res.data.inspirations) && res.data.inspirations.length > 0
        ? res.data.inspirations.slice(0, 5)
        : ['Anime', 'Cyberpunk', 'Dark Noir', 'Brutalist'],
    palette: {
      bgPrimary: sanitizeHexColor(res.data.palette?.bgPrimary, fallbackPalette.bgPrimary),
      bgSecondary: sanitizeHexColor(res.data.palette?.bgSecondary, fallbackPalette.bgSecondary),
      accentPrimary: sanitizeHexColor(res.data.palette?.accentPrimary, fallbackPalette.accentPrimary),
      accentSecondary: sanitizeHexColor(
        res.data.palette?.accentSecondary,
        fallbackPalette.accentSecondary
      ),
      inkText: sanitizeHexColor(res.data.palette?.inkText, fallbackPalette.inkText),
    },
    typographyStyle:
      res.data.typographyStyle?.trim() || 'Brutalist Display Headlines + Mono HUD Telemetry',
    cameraLanguage:
      res.data.cameraLanguage?.trim() || 'Anime whip-pans, 24fps impact frames, noir tilt',
    soundDesignCue:
      res.data.soundDesignCue?.trim() || 'Deep analog synth drone + rain texture + crisp cut clicks',
    sceneBeats,
    directorScore,
    autoModeApproved: approved,
    approvalVerdict:
      res.data.approvalVerdict?.trim() ||
      (approved
        ? 'Approved for unified visual and VO studio release.'
        : 'Held for manual creative review before publishing.'),
  };

  const step: AgentStepTrace = {
    agentName: isAutoMode
      ? 'Sub-Agent · Creative Director (Auto-Gate)'
      : 'Sub-Agent · Creative Director',
    role: isAutoMode
      ? 'Sets anime/noir/brutalist look & holds Auto-Mode pre-publish approval'
      : 'Directs unified anime/sci-fi/noir/brutalist visual look & scene beats',
    model: res.model,
    latencyMs: res.latencyMs,
    status: approved ? 'completed' : isAutoMode ? 'aborted' : 'rewrite_triggered',
    summary: `${creativeDirection.aestheticLabel} (${directorScore}/10) · ${
      approved
        ? isAutoMode
          ? 'Auto-Mode Approved for Post'
          : 'Director Recommended'
        : 'Held for Review'
    }`,
    outputPayload: {
      stylePillar: creativeDirection.stylePillar,
      aestheticLabel: creativeDirection.aestheticLabel,
      inspirations: creativeDirection.inspirations,
      directorScore: creativeDirection.directorScore,
      autoModeApproved: creativeDirection.autoModeApproved,
      approvalVerdict: creativeDirection.approvalVerdict,
      cameraLanguage: creativeDirection.cameraLanguage,
      soundDesignCue: creativeDirection.soundDesignCue,
      sceneBeats: creativeDirection.sceneBeats,
    },
  };

  return { creativeDirection, step };
}

async function runEngine1Satire(
  ai: GoogleGenAI,
  ctx: AgentCallContext,
  topicTitle: string,
  topicSnippet: string,
  sourceCommunity: string,
  config: StudioConfig,
  winners: WinnerEntry[],
  onStepProgress?: (info: { progress: number; step: string; detail: string }) => void
): Promise<{
  status: 'passed' | 'rewritten' | 'aborted';
  finalScore: number;
  steps: AgentStepTrace[];
  artifact: Engine1Artifact;
}> {
  const steps: AgentStepTrace[] = [];

  onStepProgress?.({
    progress: 50,
    step: 'Agent 1 · Extracting Satirical Angle',
    detail: `Analyzing "${topicTitle.slice(0, 64)}"...`,
  });

  // Step 1: Angle Extractor
  const angleRes = await callJsonAgent<{
    angle: string;
    absurdityDetail: string;
    contrastPremise: string;
  }>(
    ai,
    ctx,
    'You are Agent 1 (Angle Extractor) in a deadpan gaming and tech satire writers room. Summarize the thread and isolate the single most absurd, ironic, or hyper-specific detail that exposes industry hype or gamer reality.',
    `Source: ${sourceCommunity}\nTopic: ${topicTitle}\nContext: ${topicSnippet || topicTitle}`,
    {
      type: Type.OBJECT,
      properties: {
        angle: { type: Type.STRING, description: 'Sharp 1-sentence satirical thesis.' },
        absurdityDetail: { type: Type.STRING, description: 'Hyper-specific ironic detail from the topic.' },
        contrastPremise: { type: Type.STRING, description: 'Hype vs reality comparison point.' },
      },
      required: ['angle', 'absurdityDetail', 'contrastPremise'],
    },
    ThinkingLevel.LOW
  );

  steps.push({
    agentName: 'Agent 1 · Angle Extractor',
    role: 'Isolates absurd industry irony and specific detail',
    model: angleRes.model,
    latencyMs: angleRes.latencyMs,
    status: 'completed',
    summary: angleRes.data.angle,
    outputPayload: angleRes.data,
  });

  const fewShotHooks = winners
    .filter((w) => w.engineId === 'satire-commentary')
    .slice(0, 4)
    .map((w, idx) => `Winner ${idx + 1} (Score ${w.criticScore}/10): "${w.hook}"`)
    .join('\n');

  // Step 2: Deadpan Scriptwriter (3 scripts under 115 words)
  const writerPrompt = `Angle: ${angleRes.data.angle}
Absurd Detail: ${angleRes.data.absurdityDetail}
Contrast: ${angleRes.data.contrastPremise}
Topic: ${topicTitle}

${fewShotHooks ? `Reference high-performing hooks from winners.json:\n${fewShotHooks}\n` : ''}
Write 3 distinct 45-second YouTube Shorts / TikTok scripts (strictly under 115 words each). Each must start with a punchy 3-second opening hook, maintain deadpan wit, use sharp pop-culture or hardware parallels, and avoid generic AI clichés ("In today's fast-paced world", "buckle up", "let's dive in").`;

  const writerSchema = {
    type: Type.OBJECT,
    properties: {
      drafts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            hook: { type: Type.STRING, description: 'First 3 seconds opening line.' },
            script: { type: Type.STRING, description: 'Full spoken script under 115 words.' },
          },
          required: ['hook', 'script'],
        },
      },
    },
    required: ['drafts'],
  };

  onStepProgress?.({
    progress: 62,
    step: 'Agent 2 · Writing 3 Deadpan Script Variations',
    detail: `Angle locked: ${angleRes.data.angle.slice(0, 72)}`,
  });

  const writerRes = await callJsonAgent<{ drafts: Array<{ hook: string; script: string }> }>(
    ai,
    ctx,
    'You are Agent 2 (Deadpan Scriptwriter). You write razor-sharp, deadpan 45-second spoken commentary scripts with zero filler and zero enthusiastic YouTuber clichés.',
    writerPrompt,
    writerSchema,
    ThinkingLevel.MEDIUM
  );

  steps.push({
    agentName: 'Agent 2 · Deadpan Scriptwriter',
    role: 'Drafts 3 sub-115-word scripts with winners.json few-shot hooks',
    model: writerRes.model,
    latencyMs: writerRes.latencyMs,
    status: 'completed',
    summary: `Generated ${writerRes.data.drafts.length} deadpan script variations`,
    outputPayload: writerRes.data,
  });

  // Step 3: The Ruthless Critic (Pass 1)
  const criticSchema = {
    type: Type.OBJECT,
    properties: {
      evaluations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            draftIndex: { type: Type.INTEGER },
            score: { type: Type.INTEGER, description: 'Strict score from 1 to 10.' },
            feedback: { type: Type.STRING, description: 'Specific critique of comedic sting and originality.' },
          },
          required: ['draftIndex', 'score', 'feedback'],
        },
      },
      rewriteInstruction: {
        type: Type.STRING,
        description: 'Concrete surgical instruction if max score is below 8.',
      },
    },
    required: ['evaluations', 'rewriteInstruction'],
  };

  const evaluateDrafts = async (
    draftsList: Array<{ hook: string; script: string }>,
    passNumber: 1 | 2
  ) => {
    const formatted = draftsList
      .map((d, i) => `Draft ${i}:\nHook: ${d.hook}\nScript: ${d.script}`)
      .join('\n\n');
    const res = await callJsonAgent<{
      evaluations: Array<{ draftIndex: number; score: number; feedback: string }>;
      rewriteInstruction: string;
    }>(
      ai,
      ctx,
      'You are Agent 3 (The Ruthless Critic). Grade each script strictly from 1 to 10 on comedic sting, originality, and deadpan pacing. Be brutally honest: generic summaries get 4–6; genuine sharp satire earns 8–10. Never inflate scores.',
      `Evaluate these 3 drafts for "${topicTitle}":\n\n${formatted}`,
      criticSchema,
      ThinkingLevel.MEDIUM
    );

    const mapped: SatireDraft[] = draftsList.map((d, idx) => {
      const ev = res.data.evaluations.find((e) => e.draftIndex === idx) ?? res.data.evaluations[idx];
      return {
        id: `p${passNumber}-d${idx}`,
        hook: d.hook,
        script: d.script,
        wordCount: countWords(d.script),
        criticScore: Math.max(1, Math.min(10, Math.round(ev?.score ?? 6))),
        criticFeedback: ev?.feedback ?? 'Needs sharper comedic contrast.',
        passNumber,
      };
    });

    let bestIdx = 0;
    mapped.forEach((d, idx) => {
      if (d.criticScore > mapped[bestIdx].criticScore) {
        bestIdx = idx;
      }
    });

    return {
      mapped,
      bestIdx,
      maxScore: mapped[bestIdx]?.criticScore ?? 0,
      rewriteInstruction: res.data.rewriteInstruction,
      latencyMs: res.latencyMs,
      model: res.model,
    };
  };

  const dialRuntime = resolveProductionDialRuntime(ctx.productionDial, ctx.qualityTier);
  const criticBar = dialRuntime.criticBar;

  onStepProgress?.({
    progress: 72,
    step: 'Agent 3 · Ruthless Critic Scoring Gate',
    detail: dialRuntime.skipRewriteLoop
      ? `Quick single-pass check (${dialRuntime.label} ${dialRuntime.dial}/100 · no rewrite loop)...`
      : `Grading 3 script drafts against >= ${criticBar}/10 (${dialRuntime.label} ${dialRuntime.dial}/100)...`,
  });

  const initialDrafts =
    Array.isArray(writerRes.data.drafts) && writerRes.data.drafts.length > 0
      ? writerRes.data.drafts.slice(0, 3)
      : [
          {
            hook: angleRes.data.angle,
            script: `${angleRes.data.angle} ${angleRes.data.absurdityDetail} ${angleRes.data.contrastPremise}`,
          },
        ];

  const pass1Critic = await evaluateDrafts(initialDrafts, 1);
  let allDrafts = [...pass1Critic.mapped];
  let bestDraft: SatireDraft = pass1Critic.mapped[pass1Critic.bestIdx] ?? pass1Critic.mapped[0];
  let finalScore = pass1Critic.maxScore;
  const passedPass1 = dialRuntime.skipRewriteLoop || finalScore >= criticBar;
  let runStatus: 'passed' | 'rewritten' | 'aborted' = passedPass1 ? 'passed' : 'aborted';

  steps.push({
    agentName: 'Agent 3 · Ruthless Critic (Pass 1)',
    role: dialRuntime.skipRewriteLoop
      ? `Fast single-pass grade (${dialRuntime.label} mode)`
      : `Scores comedic sting 1–10; enforces >= ${criticBar} quality gate`,
    model: pass1Critic.model,
    latencyMs: pass1Critic.latencyMs,
    status: passedPass1 ? 'completed' : 'rewrite_triggered',
    summary: passedPass1
      ? dialRuntime.skipRewriteLoop
        ? `Fast-tracked pass 1 at ${finalScore}/10 (${dialRuntime.label})`
        : `Passed >= ${criticBar}/10 gate with ${finalScore}/10`
      : `Max score ${finalScore}/10 (< ${criticBar}) — triggering mandatory rewrite loop`,
    outputPayload: pass1Critic.mapped,
  });

  // Mandatory Rewrite Loop if maxScore < criticBar (skipped in fast Make a Turd / Rough Slop modes)
  if (!dialRuntime.skipRewriteLoop && finalScore < criticBar) {
    const rewriteRes = await callJsonAgent<{ drafts: Array<{ hook: string; script: string }> }>(
      ai,
      ctx,
      'You are Agent 2 (Deadpan Scriptwriter) executing a mandatory Critic Rewrite. Fix every weakness identified by the Ruthless Critic, tighten the hook to 3 seconds, and cut every bland phrase.',
      `Original Topic: ${topicTitle}\nAngle: ${angleRes.data.angle}\nTarget Score: >= ${criticBar}/10 (${dialRuntime.label})\nCritic Rejection Notes: ${pass1Critic.rewriteInstruction}\nWeak Drafts:\n${pass1Critic.mapped
        .map((d) => `- (${d.criticScore}/10) ${d.script} | Critique: ${d.criticFeedback}`)
        .join('\n')}\n\nProduce 3 sharper, deadpan rewrites under 115 words each.`,
      writerSchema,
      ThinkingLevel.HIGH
    );

    steps.push({
      agentName: 'Agent 2 · Rewrite Pass',
      role: 'Rewrites scripts addressing Critic feedback',
      model: rewriteRes.model,
      latencyMs: rewriteRes.latencyMs,
      status: 'completed',
      summary: `Completed mandatory rewrite pass aiming for >= ${criticBar}/10`,
      outputPayload: rewriteRes.data,
    });

    const rewriteDrafts =
      Array.isArray(rewriteRes.data.drafts) && rewriteRes.data.drafts.length > 0
        ? rewriteRes.data.drafts.slice(0, 3)
        : initialDrafts;
    const pass2Critic = await evaluateDrafts(rewriteDrafts, 2);
    allDrafts = [...allDrafts, ...pass2Critic.mapped];
    if (pass2Critic.maxScore >= finalScore && pass2Critic.mapped[pass2Critic.bestIdx]) {
      bestDraft = pass2Critic.mapped[pass2Critic.bestIdx];
      finalScore = pass2Critic.maxScore;
    }

    if (finalScore >= 8) {
      runStatus = 'rewritten';
      steps.push({
        agentName: 'Agent 3 · Ruthless Critic (Pass 2)',
        role: `Re-evaluates rewritten scripts against >= ${criticBar} threshold`,
        model: pass2Critic.model,
        latencyMs: pass2Critic.latencyMs,
        status: 'completed',
        summary: `Rewrite cleared quality gate at ${finalScore}/10`,
        outputPayload: pass2Critic.mapped,
      });
    } else {
      runStatus = 'aborted';
      steps.push({
        agentName: 'Agent 3 · Quality Gate Abort',
        role: 'Aborts weak topics that remain below 8/10 after rewrite',
        model: pass2Critic.model,
        latencyMs: pass2Critic.latencyMs,
        status: 'aborted',
        summary: `Aborted topic — highest score remained ${finalScore}/10 (< 8)`,
        outputPayload: pass2Critic.mapped,
      });
    }
  }

  onStepProgress?.({
    progress: 78,
    step: 'Sub-Agent · Professional Scriptwriter VO Polish',
    detail: `Elevating cadence, pauses, and deadpan punch for "${topicTitle.slice(0, 52)}"...`,
  });

  // Sub-Agent A: Professional Scriptwriter Polish (Chain 01)
  const polishRes = await runProfessionalScriptwriterAgent({
    ai,
    ctx,
    engineId: 'satire-commentary',
    topicTitle,
    draftHook: bestDraft.hook,
    draftBody: bestDraft.script,
  });
  steps.push(polishRes.step);

  const polishedBestDraft: SatireDraft = {
    ...bestDraft,
    hook: polishRes.polishedHook,
    script: polishRes.polishedBody,
    wordCount: countWords(polishRes.polishedBody),
  };
  const winningIdx = allDrafts.findIndex((d) => d.id === bestDraft.id);
  if (winningIdx >= 0) {
    allDrafts[winningIdx] = polishedBestDraft;
  }

  onStepProgress?.({
    progress: 85,
    step: 'Sub-Agent · Creative Director Look & Auto-Gate',
    detail: 'Designing anime/noir/brutalist visual beats & evaluating publish approval...',
  });

  // Sub-Agent B: Creative Director Look & Approval Gate
  const directorRes = await runCreativeDirectorAgent({
    ai,
    ctx,
    engineId: 'satire-commentary',
    topicTitle,
    polishedHook: polishedBestDraft.hook,
    polishedBody: polishedBestDraft.script,
    scriptPolish: polishRes.scriptPolish,
    criticScore: finalScore,
    isAutoMode: ctx.operation === 'workflow-run',
  });
  steps.push(directorRes.step);

  onStepProgress?.({
    progress: 91,
    step: 'Agent 4 · Packaging Title, Tags & Affiliate Links',
    detail: `Director ${directorRes.creativeDirection.directorScore}/10 · Generating Shorts metadata...`,
  });

  // Step 4: Packaging & Affiliate Pinned Comment
  const pkgRes = await callJsonAgent<{
    youtubeTitle: string;
    tags: string[];
    pinnedComment: string;
  }>(
    ai,
    ctx,
    'You are the Publishing & Monetization Packager. Create a high-CTR YouTube Shorts title (under 65 chars), 6 relevant tags, and a natural deadpan pinned comment linking to the creator storefront or waitlist.',
    `Topic: ${topicTitle}
Winning Script: ${polishedBestDraft.script}
Visual Style: ${directorRes.creativeDirection.aestheticLabel}
Amazon Tag: ${config.affiliates.amazonTag}
Humble Link: ${config.affiliates.humblePartnerUrl}
Startup Waitlist: ${config.affiliates.startupWaitlistUrl}`,
    {
      type: Type.OBJECT,
      properties: {
        youtubeTitle: { type: Type.STRING },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        pinnedComment: { type: Type.STRING },
      },
      required: ['youtubeTitle', 'tags', 'pinnedComment'],
    },
    ThinkingLevel.LOW
  );

  steps.push({
    agentName: 'Agent 4 · Metadata & Affiliate Packager',
    role: 'Generates title, tags, edge-tts params, and pinned comment hook',
    model: pkgRes.model,
    latencyMs: pkgRes.latencyMs,
    status: 'completed',
    summary: pkgRes.data.youtubeTitle,
    outputPayload: pkgRes.data,
  });

  return {
    status: runStatus,
    finalScore,
    steps,
    artifact: {
      kind: 'satire-commentary',
      angle: angleRes.data.angle,
      absurdityDetail: angleRes.data.absurdityDetail,
      drafts: allDrafts,
      winningDraftIndex: winningIdx >= 0 ? winningIdx : 0,
      finalScore,
      youtubeTitle: pkgRes.data.youtubeTitle,
      tags: pkgRes.data.tags.slice(0, 6),
      pinnedComment: pkgRes.data.pinnedComment,
      ttsVoice: config.voiceName,
      ttsRate: config.voiceRate,
      captionSegments: buildCaptionSegments(polishedBestDraft.script, config.voiceRate),
      scriptPolish: polishRes.scriptPolish,
      creativeDirection: directorRes.creativeDirection,
    },
  };
}

async function runEngine2Comic(
  ai: GoogleGenAI,
  ctx: AgentCallContext,
  topicTitle: string,
  topicSnippet: string,
  config: StudioConfig,
  onStepProgress?: (info: { progress: number; step: string; detail: string }) => void
): Promise<{
  status: 'passed' | 'rewritten' | 'aborted';
  finalScore: number;
  steps: AgentStepTrace[];
  artifact: Engine2Artifact;
}> {
  const steps: AgentStepTrace[] = [];

  onStepProgress?.({
    progress: 55,
    step: 'Agent 1 · Researching Historical Facts & Motif',
    detail: `Digging archival details for "${topicTitle.slice(0, 60)}"...`,
  });

  const researchRes = await callJsonAgent<{
    episodeTitle: string;
    eraAndTheme: string;
    weirdFacts: string[];
    visualMotif: string;
  }>(
    ai,
    ctx,
    'You are the Weird History & Science Researcher for an evergreen 1890s vintage comic-book explainer channel. Uncover bizarre factual ironies, historical rivalries, or strange evolutionary details.',
    `Topic: ${topicTitle}\nContext: ${topicSnippet || topicTitle}`,
    {
      type: Type.OBJECT,
      properties: {
        episodeTitle: { type: Type.STRING },
        eraAndTheme: { type: Type.STRING },
        weirdFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
        visualMotif: { type: Type.STRING },
      },
      required: ['episodeTitle', 'eraAndTheme', 'weirdFacts', 'visualMotif'],
    },
    ThinkingLevel.LOW
  );

  steps.push({
    agentName: 'Agent 1 · History & Science Researcher',
    role: 'Extracts bizarre historical facts and period motif',
    model: researchRes.model,
    latencyMs: researchRes.latencyMs,
    status: 'completed',
    summary: `${researchRes.data.episodeTitle} · ${researchRes.data.eraAndTheme}`,
    outputPayload: researchRes.data,
  });

  onStepProgress?.({
    progress: 74,
    step: 'Agent 2 · Directing 6-Panel Halftone Storyboard',
    detail: `Episode: ${researchRes.data.episodeTitle}`,
  });

  const storyboardRes = await callJsonAgent<{
    narrationScript: string;
    panels: Array<{
      panelNumber: number;
      sceneDescription: string;
      halftonePalette: 'sepia-crimson' | 'slate-ochre' | 'cobalt-cream' | 'charcoal-amber';
      cameraMotion: string;
      narrationBanner: string;
      speechBubble: string;
      speaker: string;
    }>;
    posterPrintTitle: string;
    posterPrintCta: string;
    youtubeTitle: string;
    tags: string[];
  }>(
    ai,
    ctx,
    'You are the 1890s Comic-Book Narrative Director. Write a crisp 60-second documentary narration script (125–155 words) and break it into exactly 6 vivid vintage halftone comic panels with punchy narration banners, period dialogue speech bubbles, concise 2-to-4 word cinematic camera motion labels (such as "Slow Push-In", "Pan Left to Right", "Dutch Tilt Zoom", "Whip Pan", "Slow Pull-Out" — NEVER output raw ffmpeg CLI commands), and a print-on-demand poster CTA.',
    `Episode: ${researchRes.data.episodeTitle}
Era & Theme: ${researchRes.data.eraAndTheme}
Key Facts: ${researchRes.data.weirdFacts.join(' | ')}
Print Store URL: ${config.affiliates.printfulStoreUrl}`,
    {
      type: Type.OBJECT,
      properties: {
        narrationScript: { type: Type.STRING },
        panels: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              panelNumber: { type: Type.INTEGER },
              sceneDescription: { type: Type.STRING },
              halftonePalette: { type: Type.STRING },
              cameraMotion: {
                type: Type.STRING,
                description: 'Concise 2-4 word camera direction like "Slow Push-In" or "Pan Left to Right" (no CLI commands).',
              },
              narrationBanner: { type: Type.STRING },
              speechBubble: { type: Type.STRING },
              speaker: { type: Type.STRING },
            },
            required: [
              'panelNumber',
              'sceneDescription',
              'halftonePalette',
              'cameraMotion',
              'narrationBanner',
              'speechBubble',
              'speaker',
            ],
          },
        },
        posterPrintTitle: { type: Type.STRING },
        posterPrintCta: { type: Type.STRING },
        youtubeTitle: { type: Type.STRING },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'narrationScript',
        'panels',
        'posterPrintTitle',
        'posterPrintCta',
        'youtubeTitle',
        'tags',
      ],
    },
    ThinkingLevel.MEDIUM
  );

  steps.push({
    agentName: 'Agent 2 · Halftone Storyboard Director',
    role: 'Builds 6 vintage comic panels, motion cues, and Printful CTA',
    model: storyboardRes.model,
    latencyMs: storyboardRes.latencyMs,
    status: 'completed',
    summary: `Built 6 halftone comic panels (${countWords(storyboardRes.data.narrationScript)} words)`,
    outputPayload: storyboardRes.data,
  });

  const validPalettes = new Set(['sepia-crimson', 'slate-ochre', 'cobalt-cream', 'charcoal-amber']);
  const panels = storyboardRes.data.panels.slice(0, 6).map((p, idx) => ({
    ...p,
    panelNumber: idx + 1,
    cameraMotion: sanitizeCameraMotionCue(p.cameraMotion),
    halftonePalette: (validPalettes.has(p.halftonePalette)
      ? p.halftonePalette
      : (['sepia-crimson', 'slate-ochre', 'cobalt-cream', 'charcoal-amber'] as const)[
          idx % 4
        ]) as Engine2Artifact['panels'][number]['halftonePalette'],
  }));

  onStepProgress?.({
    progress: 82,
    step: 'Sub-Agent · Professional Scriptwriter VO Polish',
    detail: `Polishing noir graphic-novel narration for "${researchRes.data.episodeTitle}"...`,
  });

  const polishRes = await runProfessionalScriptwriterAgent({
    ai,
    ctx,
    engineId: 'vintage-comic',
    topicTitle,
    draftHook: researchRes.data.episodeTitle,
    draftBody: storyboardRes.data.narrationScript,
    secondaryCopy: storyboardRes.data.posterPrintCta,
  });
  steps.push(polishRes.step);

  onStepProgress?.({
    progress: 89,
    step: 'Sub-Agent · Creative Director Visual Styling',
    detail: 'Applying dark-noir manga, anime chiaroscuro, and brutalist graphic framing...',
  });

  const directorRes = await runCreativeDirectorAgent({
    ai,
    ctx,
    engineId: 'vintage-comic',
    topicTitle,
    polishedHook: polishRes.polishedHook,
    polishedBody: polishRes.polishedBody,
    scriptPolish: polishRes.scriptPolish,
    criticScore: 9,
    isAutoMode: ctx.operation === 'workflow-run',
  });
  steps.push(directorRes.step);

  return {
    status: 'passed',
    finalScore: Math.max(8, directorRes.creativeDirection.directorScore),
    steps,
    artifact: {
      kind: 'vintage-comic',
      episodeTitle: researchRes.data.episodeTitle,
      eraAndTheme: researchRes.data.eraAndTheme,
      narrationScript: polishRes.polishedBody,
      wordCount: countWords(polishRes.polishedBody),
      panels,
      posterPrintTitle: storyboardRes.data.posterPrintTitle,
      posterPrintCta: polishRes.polishedSecondary || storyboardRes.data.posterPrintCta,
      youtubeTitle: storyboardRes.data.youtubeTitle,
      tags: storyboardRes.data.tags.slice(0, 6),
      scriptPolish: polishRes.scriptPolish,
      creativeDirection: directorRes.creativeDirection,
    },
  };
}

async function runEngine3TrendJack(
  ai: GoogleGenAI,
  ctx: AgentCallContext,
  topicTitle: string,
  topicSnippet: string,
  config: StudioConfig,
  winners: WinnerEntry[],
  onStepProgress?: (info: { progress: number; step: string; detail: string }) => void
): Promise<{
  status: 'passed' | 'rewritten' | 'aborted';
  finalScore: number;
  steps: AgentStepTrace[];
  artifact: Engine3Artifact;
}> {
  const steps: AgentStepTrace[] = [];
  const fewShot = winners
    .filter((w) => w.engineId === 'trend-jacking')
    .slice(0, 3)
    .map((w) => `- "${w.hook}"`)
    .join('\n');

  onStepProgress?.({
    progress: 58,
    step: 'Agent 1 · Drafting Rapid Trend-Jack Takes',
    detail: `Crafting sharp reactions for "${topicTitle.slice(0, 60)}"...`,
  });

  const writerRes = await callJsonAgent<{
    spikeSummary: string;
    candidates: string[];
    replyFunnelHook: string;
  }>(
    ai,
    ctx,
    'You are an autonomous X and Threads trend-jacking satirist. Write 4 razor-sharp one-liners (strictly <= 230 characters each, zero hashtags, zero emojis) reacting to breaking tech/gaming/startup chatter, plus 1 subtle reply funnel linking to the Beehiiv newsletter or waitlist.',
    `Trend: ${topicTitle}\nContext: ${topicSnippet || topicTitle}\nNewsletter URL: ${config.affiliates.beehiivNewsletterUrl}\nWaitlist URL: ${config.affiliates.startupWaitlistUrl}\n${fewShot ? `Proven winners:\n${fewShot}` : ''}`,
    {
      type: Type.OBJECT,
      properties: {
        spikeSummary: { type: Type.STRING },
        candidates: { type: Type.ARRAY, items: { type: Type.STRING } },
        replyFunnelHook: { type: Type.STRING },
      },
      required: ['spikeSummary', 'candidates', 'replyFunnelHook'],
    },
    ThinkingLevel.LOW
  );

  steps.push({
    agentName: 'Agent 1 · Rapid Trend-Jack Writer',
    role: 'Generates 4 sub-230-char takes with zero hashtags',
    model: writerRes.model,
    latencyMs: writerRes.latencyMs,
    status: 'completed',
    summary: writerRes.data.spikeSummary,
    outputPayload: writerRes.data,
  });

  const rawCandidates =
    Array.isArray(writerRes.data.candidates) && writerRes.data.candidates.length > 0
      ? writerRes.data.candidates.slice(0, 4)
      : [trimAtWordBoundary(writerRes.data.spikeSummary || topicTitle, 220)];

  const criticRes = await callJsonAgent<{
    reviews: Array<{
      index: number;
      score: number;
      verdict: 'publish' | 'rejected';
      reason: string;
    }>;
  }>(
    ai,
    ctx,
    'You are the Anti-Slop Social Critic. Filter out generic corporate replies, try-hard jokes, or bland summaries. Only takes scoring >= 8 receive verdict "publish"; all others receive "rejected".',
    `Evaluate these 4 takes for "${topicTitle}":\n${rawCandidates
      .map((c, i) => `${i}: ${c}`)
      .join('\n')}`,
    {
      type: Type.OBJECT,
      properties: {
        reviews: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              index: { type: Type.INTEGER },
              score: { type: Type.INTEGER },
              verdict: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ['index', 'score', 'verdict', 'reason'],
          },
        },
      },
      required: ['reviews'],
    },
    ThinkingLevel.LOW
  );

  const candidates = rawCandidates.map((postText, idx) => {
    const rev = criticRes.data.reviews.find((r) => r.index === idx) ?? criticRes.data.reviews[idx];
    const score = Math.max(1, Math.min(10, Math.round(rev?.score ?? 6)));
    return {
      postText,
      charCount: postText.length,
      criticScore: score,
      verdict: (score >= 8 ? 'publish' : 'rejected') as 'publish' | 'rejected',
      reason: rev?.reason ?? (score >= 8 ? 'Sharp framing and high repost potential.' : 'Too generic.'),
    };
  });

  let bestIndex = 0;
  candidates.forEach((cand, idx) => {
    if (cand.criticScore > candidates[bestIndex].criticScore) {
      bestIndex = idx;
    }
  });
  const best = candidates[bestIndex];
  const passed = Boolean(best && best.criticScore >= 8);

  steps.push({
    agentName: 'Agent 2 · Anti-Slop Critic Filter',
    role: 'Rejects generic replies and approves >= 8 takes',
    model: criticRes.model,
    latencyMs: criticRes.latencyMs,
    status: passed ? 'completed' : 'aborted',
    summary: passed
      ? `Approved top take at ${best.criticScore}/10 (${candidates.filter((c) => c.verdict === 'rejected').length} rejected)`
      : `All takes scored below 8/10 (best ${best?.criticScore ?? 0}/10) — held back`,
    outputPayload: candidates,
  });

  onStepProgress?.({
    progress: 78,
    step: 'Sub-Agent · Professional Scriptwriter Copy Polish',
    detail: 'Sharpening insider tone and stripping corporate stiffness...',
  });

  const polishRes = await runProfessionalScriptwriterAgent({
    ai,
    ctx,
    engineId: 'trend-jacking',
    topicTitle,
    draftHook: writerRes.data.spikeSummary,
    draftBody: best?.postText ?? '',
    secondaryCopy: writerRes.data.replyFunnelHook,
  });
  steps.push(polishRes.step);

  const finalSelectedPost = trimAtWordBoundary(polishRes.polishedBody || best?.postText || '', 230);
  if (candidates[bestIndex] && finalSelectedPost) {
    candidates[bestIndex] = {
      ...candidates[bestIndex],
      postText: finalSelectedPost,
      charCount: finalSelectedPost.length,
    };
  }

  onStepProgress?.({
    progress: 88,
    step: 'Sub-Agent · Creative Director Brand & Auto-Gate',
    detail: 'Aligning cyberpunk/brutalist thread tone & checking Auto-Mode approval...',
  });

  const directorRes = await runCreativeDirectorAgent({
    ai,
    ctx,
    engineId: 'trend-jacking',
    topicTitle,
    polishedHook: polishRes.polishedHook,
    polishedBody: finalSelectedPost,
    scriptPolish: polishRes.scriptPolish,
    criticScore: best?.criticScore ?? 0,
    isAutoMode: ctx.operation === 'workflow-run',
  });
  steps.push(directorRes.step);

  return {
    status: passed ? 'passed' : 'aborted',
    finalScore: best?.criticScore ?? 0,
    steps,
    artifact: {
      kind: 'trend-jacking',
      spikeSummary: writerRes.data.spikeSummary,
      candidates,
      selectedPost: finalSelectedPost,
      replyFunnelHook: polishRes.polishedSecondary || writerRes.data.replyFunnelHook,
      targetPlatforms: ['X', 'Threads'],
      scriptPolish: polishRes.scriptPolish,
      creativeDirection: directorRes.creativeDirection,
    },
  };
}

async function runEngine4SeoDirectory(
  ai: GoogleGenAI,
  ctx: AgentCallContext,
  topicTitle: string,
  topicSnippet: string,
  config: StudioConfig,
  onStepProgress?: (info: { progress: number; step: string; detail: string }) => void
): Promise<{
  status: 'passed' | 'rewritten' | 'aborted';
  finalScore: number;
  steps: AgentStepTrace[];
  artifact: Engine4Artifact;
}> {
  const steps: AgentStepTrace[] = [];

  onStepProgress?.({
    progress: 58,
    step: 'Agent 1 · Compiling Product Matrix & Buyer FAQs',
    detail: `Researching specs for "${topicTitle.slice(0, 60)}"...`,
  });

  const researchRes = await callJsonAgent<{
    pageTitle: string;
    slug: string;
    targetKeyword: string;
    metaDescription: string;
    introVerdict: string;
    products: Array<{
      name: string;
      bestFor: string;
      priceRange: string;
      keySpec: string;
      pros: string;
      cons: string;
      rating: number;
      affiliateSlotLabel: string;
    }>;
    faqItems: Array<{ question: string; answer: string }>;
  }>(
    ai,
    ctx,
    'You are the Programmatic SEO & Affiliate Comparison Architect. Given a high-intent buyer query, compile an authoritative, scannable comparison directory with 4 realistic products/tools, accurate spec comparisons, honest pros/cons, and conversion-ready affiliate CTA labels.',
    `Buyer Query: ${topicTitle}\nContext & Focus Notes: ${topicSnippet || topicTitle}\nAmazon Associates Tag: ${config.affiliates.amazonTag}\nHumble/SaaS URL: ${config.affiliates.humblePartnerUrl}`,
    {
      type: Type.OBJECT,
      properties: {
        pageTitle: { type: Type.STRING },
        slug: { type: Type.STRING },
        targetKeyword: { type: Type.STRING },
        metaDescription: { type: Type.STRING },
        introVerdict: { type: Type.STRING },
        products: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              bestFor: { type: Type.STRING },
              priceRange: { type: Type.STRING },
              keySpec: { type: Type.STRING },
              pros: { type: Type.STRING },
              cons: { type: Type.STRING },
              rating: { type: Type.NUMBER },
              affiliateSlotLabel: { type: Type.STRING },
            },
            required: [
              'name',
              'bestFor',
              'priceRange',
              'keySpec',
              'pros',
              'cons',
              'rating',
              'affiliateSlotLabel',
            ],
          },
        },
        faqItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              answer: { type: Type.STRING },
            },
            required: ['question', 'answer'],
          },
        },
      },
      required: [
        'pageTitle',
        'slug',
        'targetKeyword',
        'metaDescription',
        'introVerdict',
        'products',
        'faqItems',
      ],
    },
    ThinkingLevel.MEDIUM
  );

  steps.push({
    agentName: 'Agent 1 · Spec & Buyer-Intent Researcher',
    role: 'Compiles product matrix, pricing tiers, and FAQs',
    model: researchRes.model,
    latencyMs: researchRes.latencyMs,
    status: 'completed',
    summary: `Compiled ${researchRes.data.products.length} entries for "${researchRes.data.targetKeyword}"`,
    outputPayload: researchRes.data,
  });

  onStepProgress?.({
    progress: 72,
    step: 'Sub-Agent · Professional Scriptwriter Editorial Polish',
    detail: 'Sharpening verdict authority and removing fluff...',
  });

  const polishRes = await runProfessionalScriptwriterAgent({
    ai,
    ctx,
    engineId: 'seo-directory',
    topicTitle,
    draftHook: researchRes.data.pageTitle,
    draftBody: researchRes.data.introVerdict,
    secondaryCopy: researchRes.data.metaDescription,
  });
  steps.push(polishRes.step);

  const polishedTitle = polishRes.polishedHook || researchRes.data.pageTitle;
  const polishedIntro = polishRes.polishedBody || researchRes.data.introVerdict;
  const polishedMeta = polishRes.polishedSecondary || researchRes.data.metaDescription;

  const mdStart = Date.now();
  const tableRows = researchRes.data.products
    .map(
      (p) =>
        `| ${escapeMarkdownCell(p.name)} | ${escapeMarkdownCell(p.bestFor)} | ${escapeMarkdownCell(p.priceRange)} | ${escapeMarkdownCell(p.keySpec)} | ${Number(p.rating || 8).toFixed(1)}/10 | [${escapeMarkdownCell(p.affiliateSlotLabel)}](https://www.amazon.com/s?k=${encodeURIComponent(p.name)}&tag=${encodeURIComponent(config.affiliates.amazonTag)}) |`
    )
    .join('\n');

  const productBlocks = researchRes.data.products
    .map(
      (p, i) => `### ${i + 1}. ${p.name} (${p.priceRange})\n- **Best for:** ${p.bestFor}\n- **Key Spec:** ${p.keySpec}\n- **Pros:** ${p.pros}\n- **Cons:** ${p.cons}\n`
    )
    .join('\n');

  const faqBlocks = researchRes.data.faqItems
    .map((f) => `### ${f.question}\n${f.answer}`)
    .join('\n\n');

  const finalMarkdown = `---
title: "${escapeYamlString(polishedTitle)}"
slug: "${escapeYamlString(researchRes.data.slug)}"
description: "${escapeYamlString(polishedMeta)}"
keyword: "${escapeYamlString(researchRes.data.targetKeyword)}"
updatedAt: "${new Date().toISOString().slice(0, 10)}"
---

# ${polishedTitle}

${polishedIntro}

## Quick Comparison Matrix

| Product / Tool | Best For | Price | Key Spec | Score | Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
${tableRows}

## Detailed Breakdowns

${productBlocks}

## Frequently Asked Questions

${faqBlocks}
`;

  steps.push({
    agentName: 'Agent 2 · Astro/Hugo Markdown Compiler',
    role: 'Builds escaped static-ready Markdown with affiliate links',
    model: researchRes.model,
    latencyMs: Date.now() - mdStart,
    status: 'completed',
    summary: `Compiled ${researchRes.data.slug}.md (${finalMarkdown.length} bytes) for Cloudflare Pages`,
    outputPayload: { slug: researchRes.data.slug, bytes: finalMarkdown.length },
  });

  onStepProgress?.({
    progress: 86,
    step: 'Sub-Agent · Creative Director Look & Auto-Gate',
    detail: 'Defining brutalist/futurist editorial palette & checking Auto-Mode gate...',
  });

  const directorRes = await runCreativeDirectorAgent({
    ai,
    ctx,
    engineId: 'seo-directory',
    topicTitle,
    polishedHook: polishedTitle,
    polishedBody: polishedIntro,
    scriptPolish: polishRes.scriptPolish,
    criticScore: 9,
    isAutoMode: ctx.operation === 'workflow-run',
  });
  steps.push(directorRes.step);

  return {
    status: 'passed',
    finalScore: Math.max(8, directorRes.creativeDirection.directorScore),
    steps,
    artifact: {
      kind: 'seo-directory',
      ...researchRes.data,
      pageTitle: polishedTitle,
      introVerdict: polishedIntro,
      metaDescription: polishedMeta,
      markdownContent: finalMarkdown,
      scriptPolish: polishRes.scriptPolish,
      creativeDirection: directorRes.creativeDirection,
    },
  };
}

function hasUsableReferenceInput(ref?: CampaignReferenceInput | null): boolean {
  if (!ref) return false;
  return Boolean(
    ref.campaignName?.trim() ||
      ref.brandVoiceNotes?.trim() ||
      ref.visualDirectives?.trim() ||
      ref.doNotInclude?.trim() ||
      (Array.isArray(ref.items) && ref.items.length > 0)
  );
}

async function runReferenceInputChainAgent(params: {
  ai: GoogleGenAI;
  ctx: AgentCallContext;
  referenceInput: CampaignReferenceInput;
  engineId: EngineId;
  topicTitle: string;
}): Promise<{
  context: ReferenceContext;
  step: AgentStepTrace;
}> {
  const { ai, ctx, referenceInput, engineId, topicTitle } = params;
  const items = Array.isArray(referenceInput.items) ? referenceInput.items.slice(0, 8) : [];

  const inlineParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
  const textMaterialLines: string[] = [];

  if (referenceInput.campaignName?.trim()) {
    textMaterialLines.push(`Campaign Name: ${referenceInput.campaignName.trim()}`);
  }
  if (referenceInput.brandVoiceNotes?.trim()) {
    textMaterialLines.push(`Brand Voice & Copy Notes: ${referenceInput.brandVoiceNotes.trim()}`);
  }
  if (referenceInput.visualDirectives?.trim()) {
    textMaterialLines.push(`Visual & Aesthetic Inspiration: ${referenceInput.visualDirectives.trim()}`);
  }
  if (referenceInput.doNotInclude?.trim()) {
    textMaterialLines.push(`Explicit Do-Not-Include Guardrails: ${referenceInput.doNotInclude.trim()}`);
  }

  for (const item of items) {
    if (item.kind === 'image_moodboard' && item.imageBase64 && item.mimeType && inlineParts.length < 3) {
      const cleanedBase64 = item.imageBase64.replace(/^data:[^;]+;base64,/, '');
      if (cleanedBase64.length > 20) {
        inlineParts.push({
          inlineData: {
            mimeType: item.mimeType,
            data: cleanedBase64,
          },
        });
      }
      textMaterialLines.push(`[Visual Moodboard Image] ${item.label}: ${item.content || 'Attached moodboard frame'}`);
    } else if (item.content?.trim()) {
      textMaterialLines.push(`[${item.kind}] ${item.label}: ${item.content.trim().slice(0, 1400)}`);
    }
  }

  const res = await callJsonAgent<{
    writerBrief: string;
    visualBrief: string;
    toneAnchors: string[];
    visualKeywords: string[];
    mustAvoid: string;
    distilledSummary: string;
  }>(
    ai,
    ctx,
    `You are Nova Moodboard, the Reference Input Chain Curator for ZeroRun Studio.
Your job is to distill raw user-supplied campaign materials (notes, copy excerpts, links, and any attached moodboard images) into TWO crisp, high-signal inspiration briefs:
1. writerBrief: Concrete voice, framing, rhythm, and messaging takeaways for the Writers' Room and Lead VO Scriptwriter.
2. visualBrief: Concrete lighting, palette mood, typography energy, and shot cues for the Creative Director (harmonized with anime, sci-fi, cyberpunk, dark noir, brutalist, and futurist craft).
Keep every directive vivid, practical, and tailored to engine "${engineId}".`,
    `Target Topic: ${topicTitle}\nEngine: ${engineId}\nAttached Moodboard Images: ${inlineParts.length}\n\nUSER REFERENCE MATERIALS:\n${textMaterialLines.join('\n')}`,
    {
      type: Type.OBJECT,
      properties: {
        writerBrief: { type: Type.STRING },
        visualBrief: { type: Type.STRING },
        toneAnchors: { type: Type.ARRAY, items: { type: Type.STRING } },
        visualKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
        mustAvoid: { type: Type.STRING },
        distilledSummary: { type: Type.STRING },
      },
      required: [
        'writerBrief',
        'visualBrief',
        'toneAnchors',
        'visualKeywords',
        'mustAvoid',
        'distilledSummary',
      ],
    },
    ThinkingLevel.LOW,
    { inlineParts, skipReferenceInjection: true }
  );

  const context: ReferenceContext = {
    campaignName: referenceInput.campaignName?.trim() || undefined,
    writerBrief: res.data.writerBrief?.trim() || referenceInput.brandVoiceNotes?.trim() || '',
    visualBrief: res.data.visualBrief?.trim() || referenceInput.visualDirectives?.trim() || '',
    toneAnchors: (res.data.toneAnchors ?? []).slice(0, 5),
    visualKeywords: (res.data.visualKeywords ?? []).slice(0, 5),
    mustAvoid: res.data.mustAvoid?.trim() || referenceInput.doNotInclude?.trim() || '',
  };

  const step: AgentStepTrace = {
    agentName: 'Sub-Agent 0 · Reference Input Chain',
    role: `Distills user campaign materials (${items.length} items${inlineParts.length > 0 ? `, ${inlineParts.length} moodboard img` : ''}) for Writers & Creative Director`,
    model: res.model,
    latencyMs: res.latencyMs,
    status: 'completed',
    summary:
      res.data.distilledSummary?.trim() ||
      `Distilled ${items.length} reference materials into Writer & Creative Director briefs.`,
    outputPayload: {
      campaignName: context.campaignName ?? 'Active Campaign Brief',
      moodboardImagesAnalyzed: inlineParts.length,
      writerBrief: context.writerBrief,
      visualBrief: context.visualBrief,
      toneAnchors: context.toneAnchors,
      visualKeywords: context.visualKeywords,
      mustAvoid: context.mustAvoid,
    },
  };

  return { context, step };
}

export async function executeEnginePipeline(params: {
  engineId: EngineId;
  topicTitle: string;
  topicSnippet?: string;
  sourceCommunity?: string;
  qualityTier?: QualityTier;
  productionDial?: number;
  operation?: AiUsageEntry['operation'];
  referenceInput?: CampaignReferenceInput;
  config: StudioConfig;
  winners: WinnerEntry[];
  onStepProgress?: (info: { progress: number; step: string; detail: string }) => void;
}): Promise<PipelineRun> {
  assertDailyAiBudget(params.config);
  const ai = getGeminiClient();
  const startedAt = Date.now();
  const topicTitle = params.topicTitle.trim();
  const topicSnippet = (params.topicSnippet ?? '').trim();
  const sourceCommunity = (params.sourceCommunity ?? 'Manual Input').trim();
  const topicHash = computeTopicHash(topicTitle);
  const tier: QualityTier = params.qualityTier ?? params.config.defaultQualityTier ?? 'standard';
  const dialRuntime = resolveProductionDialRuntime(params.productionDial, tier);
  const releaseLock = acquireDuplicateGuard(
    `${params.operation ?? 'engine-pipeline'}:${params.engineId}:${topicHash}:${tier}:${dialRuntime.dial}`
  );

  const engineDef = resolveStudioEngine(params.engineId, params.config);
  const effectiveArchetype = engineDef.baseArchetype;

  const activeHiredCrew = (params.config.hiredAgents ?? []).filter(
    (agent) => agent.active && agent.engines.includes(params.engineId)
  );

  let accumulatedCostUsd = 0;

  const ctx: AgentCallContext = {
    qualityTier: tier,
    productionDial: dialRuntime.dial,
    operation: params.operation ?? 'engine-pipeline',
    engineId: params.engineId,
    engineDefinition: engineDef,
    referenceContext: null,
    hiredCrew: activeHiredCrew,
    onCostRecorded: (usd) => {
      accumulatedCostUsd += usd;
    },
  };

  let result:
    | Awaited<ReturnType<typeof runEngine1Satire>>
    | Awaited<ReturnType<typeof runEngine2Comic>>
    | Awaited<ReturnType<typeof runEngine3TrendJack>>
    | Awaited<ReturnType<typeof runEngine4SeoDirectory>>;

  let referenceStep: AgentStepTrace | null = null;

  try {
    if (hasUsableReferenceInput(params.referenceInput)) {
      params.onStepProgress?.({
        progress: 48,
        step: 'Sub-Agent 0 · Reference Input Chain (Nova)',
        detail: 'Distilling user reference materials & moodboard cues for Writers and Creative Director...',
      });
      const distilled = await runReferenceInputChainAgent({
        ai,
        ctx,
        referenceInput: params.referenceInput!,
        engineId: effectiveArchetype,
        topicTitle,
      });
      ctx.referenceContext = distilled.context;
      referenceStep = distilled.step;
    }

    if (effectiveArchetype === 'satire-commentary') {
      result = await runEngine1Satire(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        params.config,
        params.winners,
        params.onStepProgress
      );
    } else if (effectiveArchetype === 'vintage-comic') {
      result = await runEngine2Comic(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        params.config,
        params.onStepProgress
      );
    } else if (effectiveArchetype === 'trend-jacking') {
      result = await runEngine3TrendJack(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        params.config,
        params.winners,
        params.onStepProgress
      );
    } else {
      result = await runEngine4SeoDirectory(
        ai,
        ctx,
        topicTitle,
        topicSnippet,
        params.config,
        params.onStepProgress
      );
    }
    if (referenceStep) {
      result.steps = [referenceStep, ...result.steps];
    }
  } finally {
    releaseLock();
  }

  const createdAt = new Date().toISOString();
  const isAutoMode = params.operation === 'workflow-run';
  const director = result.artifact.creativeDirection;
  const directorApprovedAuto =
    isAutoMode &&
    result.status !== 'aborted' &&
    Boolean(director?.autoModeApproved) &&
    (director?.directorScore ?? 0) >= 8 &&
    result.finalScore >= 8;

  const initialReviewStatus: ReviewStatus =
    result.status === 'aborted'
      ? 'draft'
      : directorApprovedAuto
        ? 'approved'
        : 'needs_review';
  const isVideoEngine =
    effectiveArchetype === 'satire-commentary' || effectiveArchetype === 'vintage-comic';

  const reviewLog: ReviewLogEntry[] = [
    {
      timestamp: createdAt,
      action: 'generated',
      toStatus: result.status === 'aborted' ? 'draft' : 'needs_review',
      note: `Multi-agent pipeline completed (Critic ${result.finalScore}/10 · Director ${director?.directorScore ?? 8}/10 · ${dialRuntime.label} ${dialRuntime.dial}/100).`,
    },
  ];

  if (directorApprovedAuto && director) {
    reviewLog.push({
      timestamp: createdAt,
      action: 'status_changed',
      fromStatus: 'needs_review',
      toStatus: 'approved',
      note: `Creative Director Auto-Mode Approved (${director.aestheticLabel} · ${director.directorScore}/10): ${director.approvalVerdict}`,
    });
  } else if (isAutoMode && director && !director.autoModeApproved) {
    reviewLog.push({
      timestamp: createdAt,
      action: 'status_changed',
      fromStatus: 'needs_review',
      toStatus: 'needs_review',
      note: `Creative Director held Auto-Mode post (${director.directorScore}/10): ${director.approvalVerdict}`,
    });
  }

  return {
    id: `run-${Date.now()}`,
    engineId: params.engineId,
    topicTitle,
    sourceCommunity,
    topicHash,
    status: result.status,
    finalScore: result.finalScore,
    totalLatencyMs: Date.now() - startedAt,
    qualityTier: tier,
    estimatedCostUsd: Number(accumulatedCostUsd.toFixed(4)),
    reviewStatus: initialReviewStatus,
    revision: 1,
    editedByHuman: false,
    syntheticVoiceLabel: isVideoEngine
      ? `Synthetic Preview TTS (${params.config.voiceName})`
      : undefined,
    reviewLog,
    agentSteps: result.steps,
    artifact: result.artifact,
    createdAt,
  };
}

export async function generateSearchIdeas(params: {
  seedTopic?: string;
  targetEngine?: EngineId | 'any';
  existingSubreddits: string[];
}): Promise<GeneratedSearchIdea[]> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const seed = (params.seedTopic ?? '').trim() || 'tech drama, weird history, AI tools, gaming value';
  const releaseLock = acquireDuplicateGuard(
    `search-ideas:${params.targetEngine ?? 'any'}:${seed.toLowerCase().slice(0, 64)}`
  );
  const engineHint =
    params.targetEngine && params.targetEngine !== 'any'
      ? `Focus strictly on engine "${params.targetEngine}".`
      : 'Mix recommendations cleanly across satire-commentary, vintage-comic, trend-jacking, and seo-directory.';

  const searchCtx: AgentCallContext = {
    qualityTier: 'draft',
    operation: 'search-ideas',
    engineId: params.targetEngine && params.targetEngine !== 'any' ? params.targetEngine : undefined,
  };

  try {
    const res = await callJsonAgent<{
      ideas: Array<{
        subject: string;
        searchQuery: string;
        subreddit: string;
        recommendedEngine: EngineId;
        hookConcept: string;
        monetizationNote: string;
      }>;
    }>(
      ai,
      searchCtx,
      'You are a viral niche & search intelligence strategist for ZeroRun Studio. Propose 6 fresh, under-exploited subject ideas, Reddit search keywords, and subreddit leads that spark debate or high-intent buyer clicks.',
      `Seed interest / vibe: ${seed}\nCurrently tracked subreddits (propose NEW adjacent angles): ${params.existingSubreddits.join(', ')}\n${engineHint}\nKeep searchQuery concise (2-4 words ideal for Reddit search) and subreddit clean without r/.`,
      {
        type: Type.OBJECT,
        properties: {
          ideas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                subject: { type: Type.STRING },
                searchQuery: { type: Type.STRING },
                subreddit: { type: Type.STRING },
                recommendedEngine: {
                  type: Type.STRING,
                  enum: ['satire-commentary', 'vintage-comic', 'trend-jacking', 'seo-directory'],
                },
                hookConcept: { type: Type.STRING },
                monetizationNote: { type: Type.STRING },
              },
              required: [
                'subject',
                'searchQuery',
                'subreddit',
                'recommendedEngine',
                'hookConcept',
                'monetizationNote',
              ],
            },
          },
        },
        required: ['ideas'],
      },
      ThinkingLevel.LOW
    );

    return (res.data.ideas ?? []).slice(0, 6).map((item, idx) => ({
      id: `idea-${Date.now()}-${idx}`,
      subject: item.subject,
      searchQuery: item.searchQuery,
      subreddit: item.subreddit.replace(/^r\//i, '').trim() || 'technology',
      recommendedEngine: item.recommendedEngine,
      hookConcept: item.hookConcept,
      monetizationNote: item.monetizationNote,
    }));
  } finally {
    releaseLock();
  }
}

const THINKING_LEVEL_MAP: Record<string, ThinkingLevel> = {
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
  XHIGH: ThinkingLevel.XHIGH,
};

const FIELD_PROMPTS: Record<IdeaFieldType, string> = {
  title:
    'Generate 3 sharper, high-CTR titles (under 75 chars each) with crisp tension and zero clickbait fluff.',
  hook:
    'Generate 3 scroll-stopping 3-second opening hooks or sharp CTAs (under 150 chars each) built for immediate voiceover impact.',
  body:
    'Generate 3 polished, spoken-rhythm script or deliverable body rewrites with vivid specifics, crisp beats, and a clean ending punchline.',
  topic:
    'Generate 3 timely, high-irony or high-curiosity topic pitches tailored specifically to the target engine.',
  context:
    'Generate 3 sharp background context angles or specific details that elevate the topic into an unforgettable story.',
  vo_direction:
    'Generate 3 concise voiceover delivery & pacing style directions (e.g. cadence, emotional texture, micro-pauses) for studio TTS.',
  roadmap_title:
    'Generate 3 practical, high-leverage ZeroRun Studio roadmap milestones. Include a concise title in "text" and a 1-sentence acceptance/implementation detail in "secondaryText".',
  reference_brief:
    'Generate 3 distinctive campaign visual & voice direction briefs inspired by anime, sci-fi, cyberpunk, dark noir, brutalist, and futurist craft.',
};

export async function generateFieldIdeas(params: {
  fieldType: IdeaFieldType;
  currentValue?: string;
  context?: string;
  engineId?: EngineId;
  modelOptionId?: IdeaModelOptionId;
  referenceBrief?: string;
}): Promise<{
  ideas: FieldIdeaSuggestion[];
  modelUsed: string;
  thinkingLevel: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const option = getIdeaModelOption(params.modelOptionId);
  const start = Date.now();

  const systemInstruction = `You are the ZeroRun Studio Idea & Copy Ideation Desk (Margo Inkwell & Kuro Vance collaborating).
${FIELD_PROMPTS[params.fieldType] ?? FIELD_PROMPTS.title}
Return exactly 3 distinct, non-repetitive options with clearly different creative angles.
Avoid generic AI clichés ("delve", "game-changer", "in today's fast-paced world", "unleash").`;

  const promptParts = [
    params.engineId ? `Target Engine: ${params.engineId}` : null,
    params.currentValue?.trim()
      ? `Current Field Draft:\n${params.currentValue.trim().slice(0, 2200)}`
      : 'Current Field Draft: (empty — generate fresh options)',
    params.context?.trim()
      ? `Surrounding Run / Form Context:\n${params.context.trim().slice(0, 2200)}`
      : null,
    params.referenceBrief?.trim()
      ? `Active Campaign Reference Input Chain:\n${params.referenceBrief.trim().slice(0, 1500)}`
      : null,
  ].filter(Boolean);

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      ideas: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            text: { type: Type.STRING, description: 'Ready-to-paste value for the text field.' },
            angle: { type: Type.STRING, description: 'Short 2-4 word label for this take.' },
            whyItWorks: { type: Type.STRING, description: '1 short sentence explaining the edge.' },
            secondaryText: {
              type: Type.STRING,
              description: 'Optional companion field text (e.g. roadmap acceptance detail).',
            },
          },
          required: ['text', 'angle', 'whyItWorks'],
        },
      },
    },
    required: ['ideas'],
  };

  const thinkingEnum = THINKING_LEVEL_MAP[option.thinkingLevel];
  const strictFree = isFreeTierStrictMode();
  const paidFallback = isPaidFallbackEnabled();
  const useThinking = !strictFree && option.model === 'gemini-4-hydrogen' && Boolean(thinkingEnum);

  // Try Flash Lite ($0) first in Free Tier; if Paid Fallback is enabled and Flash Lite hits 503/429, fail over to Hydrogen -> Neon
  const attempts: Array<{ model: string; useThinking: boolean; delayMs: number; isPaidFailover?: boolean }> = strictFree
    ? paidFallback
      ? [
          { model: FALLBACK_MODEL, useThinking: false, delayMs: 0 },
          { model: FALLBACK_MODEL, useThinking: false, delayMs: 700 },
          { model: MODEL_NAME, useThinking: false, delayMs: 250, isPaidFailover: true },
          { model: PAID_FALLBACK_MODEL, useThinking: false, delayMs: 250, isPaidFailover: true },
        ]
      : [
          { model: FALLBACK_MODEL, useThinking: false, delayMs: 0 },
          { model: FALLBACK_MODEL, useThinking: false, delayMs: 900 },
          { model: FALLBACK_MODEL, useThinking: false, delayMs: 2100 },
        ]
    : prioritizeAvailableAttempts([
        { model: option.model, useThinking, delayMs: 0 },
        {
          model: option.model === FALLBACK_MODEL ? MODEL_NAME : FALLBACK_MODEL,
          useThinking: false,
          delayMs: 450,
        },
        { model: PAID_FALLBACK_MODEL, useThinking: false, delayMs: 350, isPaidFailover: true },
      ]);

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const attemptUsesPaid =
        !strictFree || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: promptParts.join('\n\n'),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
          ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: thinkingEnum } } : {}),
        },
      });

      clearModelQuotaLock(attempt.model);
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) {
        throw new Error('Gemini returned an empty idea payload.');
      }
      const parsed = JSON.parse(raw) as {
        ideas?: Array<{
          text: string;
          angle: string;
          whyItWorks: string;
          secondaryText?: string;
        }>;
      };

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + promptParts.join('').length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const totalTokens = usage?.totalTokenCount ?? inputTokens + outputTokens;
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);

      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          engineId: params.engineId,
          model: attempt.model,
          qualityTier:
            strictFree && !attemptUsesPaid
              ? 'draft'
              : option.id === 'hydrogen-deep' || option.id === 'hydrogen-max'
                ? 'cinema'
                : 'standard',
          inputTokens,
          outputTokens,
          totalTokens,
          latencyMs,
          actualCostUsd: attemptUsesPaid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal telemetry write
      }

      const ideas: FieldIdeaSuggestion[] = (parsed.ideas ?? []).slice(0, 3).map((item, idx) => ({
        id: `fidea-${Date.now()}-${idx}`,
        text: (item.text ?? '').trim(),
        angle: (item.angle ?? `Option ${idx + 1}`).trim(),
        whyItWorks: (item.whyItWorks ?? '').trim(),
        secondaryText: item.secondaryText?.trim() || undefined,
      }));

      return {
        ideas: ideas.filter((i) => i.text.length > 0),
        modelUsed: attempt.model,
        thinkingLevel: attempt.useThinking ? option.thinkingLevel : 'NONE',
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err) || isTransientError(err)) {
        if (isHighDemandError(err)) markModelHighDemand(attempt.model, err);
        continue;
      }
      throw formatGeminiError(err);
    }
  }

  throw formatGeminiError(lastError);
}

const VALID_PACK_MOTIFS = [
  'neo-tokyo-rain',
  'noir-manga-halftone',
  'brutalist-hud',
  'vhs-analog-glitch',
  'solarpunk-blueprint',
  'symmetry-diorama',
  'arcade-crt-vector',
  'dossier-corkboard',
] as const;

type PackMotif = (typeof VALID_PACK_MOTIFS)[number];

function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export interface SuggestedInspirationPackPayload {
  id: string;
  label: string;
  description: string;
  category: 'ai_fresh';
  isAiGenerated: true;
  visual: {
    motif: PackMotif;
    palette: [string, string, string, string, string];
    typeSpecimen: string;
    cameraTag: string;
    cadenceLabel: string;
    sampleHook: string;
    vibeTags: string[];
  };
  data: CampaignReferenceInput;
}

export async function suggestInspirationPacks(params: {
  moodPrompt?: string;
  engineId?: EngineId;
  existingLabels?: string[];
  modelOptionId?: IdeaModelOptionId;
}): Promise<{
  packs: SuggestedInspirationPackPayload[];
  modelUsed: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const option = getIdeaModelOption(params.modelOptionId);
  const strictFree = isFreeTierStrictMode();
  const start = Date.now();

  const systemInstruction = `You are Nova Moodboard & Kuro Vance inside ZeroRun Studio's Creative Direction Lab.
Invent 3 wildly creative, hyper-distinctive visual & voice "Starter Inspiration Packs" for short-form video / media campaigns.
Each pack MUST feel like a memorable art-house, genre-cinema, zine, or cult-internet universe (NEVER generic corporate marketing or clichés).
Pick bold, contrasting color palettes (dark rich bg & surface hexes, vivid primary & accent hexes, legible light ink hex), a punchy sample opening hook, sharp brand voice notes, concrete visual directives, and a strict avoid list.
For visual.motif, pick the closest match from: neo-tokyo-rain, noir-manga-halftone, brutalist-hud, vhs-analog-glitch, solarpunk-blueprint, symmetry-diorama, arcade-crt-vector, dossier-corkboard.`;

  const promptParts = [
    params.moodPrompt?.trim()
      ? `User Creative Mood / Direction Request: "${params.moodPrompt.trim().slice(0, 300)}"`
      : 'User Creative Mood: Surprise me with 3 radically different, high-taste, fun creative worlds.',
    params.engineId ? `Active Studio Engine: ${params.engineId}` : null,
    params.existingLabels && params.existingLabels.length > 0
      ? `Already in deck (do NOT repeat these concepts): ${params.existingLabels.slice(0, 12).join(', ')}`
      : null,
  ].filter(Boolean);

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      packs: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            label: { type: Type.STRING, description: 'Punchy 3-5 word pack title.' },
            description: { type: Type.STRING, description: '1 vivid sentence selling the vibe.' },
            motif: { type: Type.STRING, enum: [...VALID_PACK_MOTIFS] },
            bgHex: { type: Type.STRING, description: 'Dark 6-digit hex background e.g. #0A0C16' },
            surfaceHex: { type: Type.STRING, description: 'Dark 6-digit hex surface e.g. #161B2E' },
            primaryHex: { type: Type.STRING, description: 'Bold 6-digit hex primary accent e.g. #F43F5E' },
            accentHex: { type: Type.STRING, description: 'Contrasting 6-digit hex secondary accent e.g. #22D3EE' },
            inkHex: { type: Type.STRING, description: 'High-contrast light text hex e.g. #F8FAFC' },
            typeSpecimen: { type: Type.STRING, description: 'Short uppercase poster stamp e.g. TAPE 04 // 1991' },
            cameraTag: { type: Type.STRING, description: 'Short 2-4 word lens/texture tag e.g. 16mm Fisheye · Grain' },
            cadenceLabel: { type: Type.STRING, description: 'Short 2-4 word voice pacing label.' },
            sampleHook: { type: Type.STRING, description: 'One killer 1-line example opening hook under 85 chars.' },
            vibeTags: { type: Type.ARRAY, items: { type: Type.STRING } },
            campaignName: { type: Type.STRING },
            brandVoiceNotes: { type: Type.STRING },
            visualDirectives: { type: Type.STRING },
            doNotInclude: { type: Type.STRING },
            starterNoteLabel: { type: Type.STRING },
            starterNoteContent: { type: Type.STRING },
          },
          required: [
            'label',
            'description',
            'motif',
            'bgHex',
            'surfaceHex',
            'primaryHex',
            'accentHex',
            'inkHex',
            'typeSpecimen',
            'cameraTag',
            'cadenceLabel',
            'sampleHook',
            'vibeTags',
            'campaignName',
            'brandVoiceNotes',
            'visualDirectives',
            'doNotInclude',
            'starterNoteLabel',
            'starterNoteContent',
          ],
        },
      },
    },
    required: ['packs'],
  };

  const paidFallback = isPaidFallbackEnabled();
  const primaryModel = strictFree ? FALLBACK_MODEL : option.model;
  const attempts: Array<{ model: string; delayMs: number; isPaidFailover?: boolean }> = strictFree
    ? paidFallback
      ? [
          { model: FALLBACK_MODEL, delayMs: 0 },
          { model: FALLBACK_MODEL, delayMs: 700 },
          { model: MODEL_NAME, delayMs: 250, isPaidFailover: true },
          { model: PAID_FALLBACK_MODEL, delayMs: 250, isPaidFailover: true },
        ]
      : [
          { model: FALLBACK_MODEL, delayMs: 0 },
          { model: FALLBACK_MODEL, delayMs: 900 },
          { model: FALLBACK_MODEL, delayMs: 2200 },
        ]
    : prioritizeAvailableAttempts([
        { model: primaryModel, delayMs: 0 },
        { model: primaryModel === FALLBACK_MODEL ? MODEL_NAME : FALLBACK_MODEL, delayMs: 450 },
        { model: PAID_FALLBACK_MODEL, delayMs: 350, isPaidFailover: true },
      ]);

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const attemptUsesPaid =
        !strictFree || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: promptParts.join('\n\n'),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
        },
      });

      clearModelQuotaLock(attempt.model);
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Gemini returned an empty inspiration pack payload.');

      const parsed = JSON.parse(raw) as {
        packs?: Array<Record<string, unknown>>;
      };

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + promptParts.join('').length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const totalTokens = usage?.totalTokenCount ?? inputTokens + outputTokens;
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);

      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          engineId: params.engineId,
          model: attempt.model,
          qualityTier: strictFree && !attemptUsesPaid ? 'draft' : 'standard',
          inputTokens,
          outputTokens,
          totalTokens,
          latencyMs,
          actualCostUsd: attemptUsesPaid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal telemetry write
      }

      const stamp = Date.now().toString(36);
      const packs: SuggestedInspirationPackPayload[] = (parsed.packs ?? [])
        .slice(0, 3)
        .map((item, idx) => {
          const rawMotif = String(item.motif ?? '');
          const motif: PackMotif = (VALID_PACK_MOTIFS as readonly string[]).includes(rawMotif)
            ? (rawMotif as PackMotif)
            : VALID_PACK_MOTIFS[idx % VALID_PACK_MOTIFS.length];
          const id = `ai-pack-${stamp}-${idx}`;
          const label = String(item.label ?? `Nova Pack ${idx + 1}`).trim().slice(0, 56);
          return {
            id,
            label,
            description: String(item.description ?? '').trim().slice(0, 160),
            category: 'ai_fresh' as const,
            isAiGenerated: true as const,
            visual: {
              motif,
              palette: [
                sanitizeHex(item.bgHex, '#0B0F1A'),
                sanitizeHex(item.surfaceHex, '#171E31'),
                sanitizeHex(item.primaryHex, '#10B981'),
                sanitizeHex(item.accentHex, '#38BDF8'),
                sanitizeHex(item.inkHex, '#F8FAFC'),
              ] as [string, string, string, string, string],
              typeSpecimen: String(item.typeSpecimen ?? label.toUpperCase()).trim().slice(0, 28),
              cameraTag: String(item.cameraTag ?? 'Studio Cut · Custom').trim().slice(0, 28),
              cadenceLabel: String(item.cadenceLabel ?? 'Sharp Editorial').trim().slice(0, 28),
              sampleHook: String(item.sampleHook ?? 'Watch the first 3 seconds closely.').trim().slice(0, 96),
              vibeTags: Array.isArray(item.vibeTags)
                ? item.vibeTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 3)
                : ['AI Fresh', 'Custom Vibe'],
            },
            data: {
              campaignName: String(item.campaignName ?? label).trim().slice(0, 72),
              brandVoiceNotes: String(item.brandVoiceNotes ?? '').trim(),
              visualDirectives: String(item.visualDirectives ?? '').trim(),
              doNotInclude: String(item.doNotInclude ?? '').trim(),
              items: [
                {
                  id: `${id}-note-0`,
                  kind: 'style_note' as const,
                  label: String(item.starterNoteLabel ?? 'Signature Beat').trim().slice(0, 42),
                  content: String(item.starterNoteContent ?? '').trim(),
                },
              ].filter((n) => n.content.length > 0),
            },
          };
        })
        .filter((p) => p.label.length > 0 && p.data.visualDirectives.length > 0);

      return {
        packs,
        modelUsed: attempt.model,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err) || isTransientError(err)) {
        if (isHighDemandError(err)) markModelHighDemand(attempt.model, err);
        continue;
      }
      throw formatGeminiError(err);
    }
  }

  throw formatGeminiError(lastError);
}

export async function rewriteAgentText(params: {
  text: string;
  fieldLabel: string;
  agentName?: string;
  agentRole?: string;
  context?: string;
  direction?: string;
  engineId?: EngineId;
  modelOptionId?: IdeaModelOptionId;
}): Promise<{
  rewritten: string;
  alternatives: string[];
  note: string;
  modelUsed: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const option = getIdeaModelOption(params.modelOptionId);
  const start = Date.now();

  const systemInstruction = `You are a surgical senior editor inside ZeroRun Studio collaborating with ${params.agentName || 'the studio crew'} (${params.agentRole || 'Writers & Producers Room'}).
Rewrite the supplied field text to be noticeably sharper, clearer, and more compelling while preserving all factual details and the required format/length scale of the field.
Never add filler clichés ("delve", "game-changer", "in today's world", "unleash").
Return 1 flagship primary rewrite and 2 distinct alternate takes.`;

  const prompt = [
    `Field being edited: ${params.fieldLabel}`,
    params.engineId ? `Target Engine: ${params.engineId}` : null,
    params.direction?.trim()
      ? `Rewrite Direction / Tone Instruction: ${params.direction.trim()}`
      : 'Rewrite Direction: Make it punchier, cleaner, more specific, and better paced.',
    params.context?.trim()
      ? `Surrounding Context:\n${params.context.trim().slice(0, 1800)}`
      : null,
    `Original Text:\n${params.text.trim().slice(0, 4000)}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      rewritten: { type: Type.STRING, description: 'The primary upgraded rewrite ready to paste directly into the field.' },
      alternatives: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2 distinct alternative rewrites with different angles.',
      },
      note: { type: Type.STRING, description: '1 concise sentence explaining what improved.' },
    },
    required: ['rewritten', 'alternatives', 'note'],
  };

  const thinkingEnum = THINKING_LEVEL_MAP[option.thinkingLevel];
  const useThinking = option.model === 'gemini-4-hydrogen' && Boolean(thinkingEnum);
  const attempts: Array<{ model: string; useThinking: boolean; delayMs: number }> = [
    { model: option.model, useThinking, delayMs: 0 },
    {
      model: option.model === FALLBACK_MODEL ? MODEL_NAME : FALLBACK_MODEL,
      useThinking: false,
      delayMs: 350,
    },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
          ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: thinkingEnum } } : {}),
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Gemini returned an empty rewrite response.');
      const parsed = JSON.parse(raw) as {
        rewritten?: string;
        alternatives?: string[];
        note?: string;
      };
      const usage = response.usageMetadata;
      const inputTokens = usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          engineId: params.engineId,
          model: attempt.model,
          qualityTier: option.id === 'flash-lite' ? 'draft' : 'standard',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: 0,
          estimatedPaidEquivalentUsd: estimatePaidEquivalentUsd(inputTokens, outputTokens),
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      const rewritten = (parsed.rewritten ?? '').trim() || params.text.trim();
      const alternatives = (parsed.alternatives ?? [])
        .map((a) => String(a ?? '').trim())
        .filter((a) => a.length > 0 && a !== rewritten)
        .slice(0, 2);

      return {
        rewritten,
        alternatives,
        note: (parsed.note ?? 'Tightened pacing and specificity.').trim(),
        modelUsed: attempt.model,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

const AVATAR_PALETTES: Array<{ accentHex: string; bgHex: string; skinTone: string }> = [
  { accentHex: '#10b981', bgHex: '#064e3b', skinTone: '#f1c27d' },
  { accentHex: '#f59e0b', bgHex: '#451a03', skinTone: '#e0ac69' },
  { accentHex: '#38bdf8', bgHex: '#0c4a6e', skinTone: '#c68642' },
  { accentHex: '#f43f5e', bgHex: '#4c0519', skinTone: '#f6d5b8' },
  { accentHex: '#a78bfa', bgHex: '#2e1065', skinTone: '#8d5524' },
  { accentHex: '#2dd4bf', bgHex: '#134e4a', skinTone: '#e6b89c' },
];

const VALID_ARCHETYPES: HiredAgentAvatarArchetype[] = [
  'music-producer',
  'noir-writer',
  'tech-hacker',
  'art-director',
  'comedy-host',
  'archive-scholar',
];

export async function generateRecruitApplicants(params: {
  rolePrompt: string;
  department: AgentRoomDepartment;
  targetEngines: EngineId[];
  existingCrewNames: string[];
  modelOptionId?: IdeaModelOptionId;
}): Promise<{
  applicants: RecruitApplicant[];
  modelUsed: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const option = getIdeaModelOption(params.modelOptionId ?? 'hydrogen-creative');
  const start = Date.now();

  const systemInstruction = `You are the Head of Talent & Casting for ZeroRun Studio — an independent "Studio in a Box" staffed by funny, razor-sharp, memorable creative agents.
Given a hiring brief from the Studio Owner, generate EXACTLY 3 distinct virtual applicants applying for the job.
Make each applicant genuinely hilarious, lovable, and concretely skilled at the requested domain — with contrasting creative philosophies (e.g. one chaotic genius, one methodical veteran, one avant-garde wild card).
Each applicant must include:
- A memorable, punchy fictional name (do NOT reuse any existing crew names).
- Realistic-meets-funny previous credits (3 items).
- A concrete, specific campaign/show pitch idea tailored to ZeroRun Studio's engines (${params.targetEngines.join(', ')}).
- An audition sample line (a 1-2 sentence hook or script line proving their voice).
- A sharp systemPromptDirective (2 concise sentences instructing how this agent contributes when active in the Writers' or Producer Room).
- Pick the best matching visual archetype from: music-producer, noir-writer, tech-hacker, art-director, comedy-host, archive-scholar.`;

  const prompt = `Open Studio Role Posting: "${params.rolePrompt.trim()}"
Target Room / Department: ${params.department}
Target Production Engines: ${params.targetEngines.join(', ')}
Existing Studio Crew (do NOT duplicate names): ${params.existingCrewNames.join(', ')}

Return 3 unforgettable candidates ready for a live casting interview.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      applicants: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            fullName: { type: Type.STRING },
            firstName: { type: Type.STRING },
            title: { type: Type.STRING },
            specialty: { type: Type.STRING },
            matchScore: { type: Type.NUMBER, description: 'Integer between 82 and 98' },
            yearsExperience: { type: Type.NUMBER, description: 'Integer between 2 and 19' },
            previousCredits: { type: Type.ARRAY, items: { type: Type.STRING } },
            pitchIdea: { type: Type.STRING },
            sampleLine: { type: Type.STRING },
            personality: { type: Type.STRING },
            catchphrase: { type: Type.STRING },
            fuel: { type: Type.STRING },
            petPeeve: { type: Type.STRING },
            systemPromptDirective: { type: Type.STRING },
            archetype: {
              type: Type.STRING,
              enum: VALID_ARCHETYPES,
            },
          },
          required: [
            'fullName',
            'firstName',
            'title',
            'specialty',
            'matchScore',
            'yearsExperience',
            'previousCredits',
            'pitchIdea',
            'sampleLine',
            'personality',
            'catchphrase',
            'fuel',
            'petPeeve',
            'systemPromptDirective',
            'archetype',
          ],
        },
      },
    },
    required: ['applicants'],
  };

  const thinkingEnum = THINKING_LEVEL_MAP[option.thinkingLevel];
  const useThinking = option.model === 'gemini-4-hydrogen' && Boolean(thinkingEnum);
  const attempts: Array<{ model: string; useThinking: boolean; delayMs: number }> = [
    { model: option.model, useThinking, delayMs: 0 },
    {
      model: option.model === FALLBACK_MODEL ? MODEL_NAME : FALLBACK_MODEL,
      useThinking: false,
      delayMs: 350,
    },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
          ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: thinkingEnum } } : {}),
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Gemini returned an empty casting response.');
      const parsed = JSON.parse(raw) as {
        applicants?: Array<{
          fullName: string;
          firstName: string;
          title: string;
          specialty: string;
          matchScore: number;
          yearsExperience: number;
          previousCredits: string[];
          pitchIdea: string;
          sampleLine: string;
          personality: string;
          catchphrase: string;
          fuel: string;
          petPeeve: string;
          systemPromptDirective: string;
          archetype: HiredAgentAvatarArchetype;
        }>;
      };
      const usage = response.usageMetadata;
      const inputTokens = usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: 'standard',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: 0,
          estimatedPaidEquivalentUsd: estimatePaidEquivalentUsd(inputTokens, outputTokens),
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      const seedOffset = Date.now() % AVATAR_PALETTES.length;
      const applicants: RecruitApplicant[] = (parsed.applicants ?? []).slice(0, 3).map((item, idx) => {
        const pal = AVATAR_PALETTES[(seedOffset + idx * 2) % AVATAR_PALETTES.length];
        const safeArchetype: HiredAgentAvatarArchetype = VALID_ARCHETYPES.includes(item.archetype)
          ? item.archetype
          : VALID_ARCHETYPES[idx % VALID_ARCHETYPES.length];
        return {
          id: `app-${Date.now()}-${idx}`,
          fullName: (item.fullName || `Candidate ${idx + 1}`).trim(),
          firstName: (item.firstName || (item.fullName || 'Candidate').split(' ')[0]).trim(),
          title: (item.title || 'Specialist Agent').trim(),
          department: params.department,
          specialty: (item.specialty || params.rolePrompt).trim(),
          matchScore: Math.max(75, Math.min(99, Math.round(Number(item.matchScore) || 90))),
          yearsExperience: Math.max(1, Math.min(25, Math.round(Number(item.yearsExperience) || 5))),
          previousCredits: (item.previousCredits ?? []).slice(0, 4).map((c) => String(c).trim()).filter(Boolean),
          pitchIdea: (item.pitchIdea || '').trim(),
          sampleLine: (item.sampleLine || '').trim(),
          personality: (item.personality || '').trim(),
          catchphrase: (item.catchphrase || '').trim(),
          fuel: (item.fuel || 'Cold brew').trim(),
          petPeeve: (item.petPeeve || 'Generic AI copy').trim(),
          systemPromptDirective: (item.systemPromptDirective || '').trim(),
          avatar: {
            archetype: safeArchetype,
            accentHex: pal.accentHex,
            bgHex: pal.bgHex,
            skinTone: pal.skinTone,
          },
        };
      });

      if (applicants.length === 0) {
        throw new Error('Casting engine returned zero applicants.');
      }

      return {
        applicants,
        modelUsed: attempt.model,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

export async function interviewRecruitApplicant(params: {
  applicant: RecruitApplicant;
  question: string;
  history?: InterviewMessage[];
  rolePrompt?: string;
}): Promise<{
  reply: string;
  bonusPitchLine: string;
  modelUsed: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const start = Date.now();
  const { applicant } = params;

  const systemInstruction = `You are roleplaying as ${applicant.fullName}, interviewing for a spot at ZeroRun Studio ("${params.rolePrompt || applicant.specialty}").
Your Title: ${applicant.title} (${applicant.department})
Your Personality: ${applicant.personality}
Your Catchphrase: ${applicant.catchphrase}
Your Pet Peeve: ${applicant.petPeeve}
Your Pitch Idea: ${applicant.pitchIdea}
Answer the Studio Owner's interview question in character — funny, sharp, concrete, and genuinely impressive (2-4 punchy sentences max). Also provide a 1-sentence spontaneous bonus hook/pitch line that shows off your craft.`;

  const transcript = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.sender === 'director' ? 'Studio Owner' : applicant.firstName}: ${m.text}`)
    .join('\n');

  const prompt = [
    transcript ? `Recent Interview Exchange:\n${transcript}` : null,
    `Studio Owner's Question:\n${params.question.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reply: { type: Type.STRING, description: 'In-character interview response (2-4 crisp sentences).' },
      bonusPitchLine: { type: Type.STRING, description: 'A sharp 1-sentence audition hook or creative angle.' },
    },
    required: ['reply', 'bonusPitchLine'],
  };

  const attempts = prioritizeAvailableAttempts([
    { model: FALLBACK_MODEL, delayMs: 0 },
    { model: FALLBACK_MODEL, delayMs: 1200 },
    { model: FALLBACK_MODEL, delayMs: 2600 },
    { model: MODEL_NAME, delayMs: 400 },
  ]);
  const exhaustedInCall = new Set<string>();

  let lastError: unknown;
  for (const attempt of attempts) {
    if (exhaustedInCall.has(attempt.model)) continue;
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Applicant went silent in the interview.');
      const parsed = JSON.parse(raw) as { reply?: string; bonusPitchLine?: string };
      const usage = response.usageMetadata;
      const inputTokens = usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: 0,
          estimatedPaidEquivalentUsd: estimatePaidEquivalentUsd(inputTokens, outputTokens),
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      return {
        reply: (parsed.reply ?? '').trim(),
        bonusPitchLine: (parsed.bonusPitchLine ?? '').trim(),
        modelUsed: attempt.model,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        exhaustedInCall.add(attempt.model);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

function collectStudioWorkspaceSnapshot(): string {
  const root = process.cwd();
  const safeList = (relDir: string): string[] => {
    try {
      const abs = path.join(root, relDir);
      if (!fs.existsSync(abs)) return [];
      return fs.readdirSync(abs).slice(0, 40);
    } catch {
      return [];
    }
  };
  let deps: string[] = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    deps = Object.keys(pkg.dependencies ?? {});
  } catch {
    deps = [];
  }

  const state = loadStudioState();
  const activeRuns = state.runs.filter((r) => !r.trashedAt);
  const approvedRuns = activeRuns.filter(
    (r) => r.reviewStatus === 'approved' || r.reviewStatus === 'locked'
  );
  const connectedGates = (state.socialGates ?? []).filter((g) => g.connected);
  const todayUsage = getTodayAiUsageSummary();
  const firebaseConfigured = fs.existsSync(path.join(root, 'firebase-applet-config.json'));

  return [
    `Components (${safeList('src/components').length}): ${safeList('src/components').join(', ')}`,
    `Client Libs: ${safeList('src/lib').join(', ')}`,
    `NarrateCue Shared Media Libs (src/lib/narratecue): ${safeList('src/lib/narratecue').join(', ')}`,
    `Server Modules: ${safeList('server').join(', ')}`,
    `NarrateCue Server Broadcast Modules (server/narratecue): ${safeList('server/narratecue').join(', ')}`,
    `Live Broadcast Media Endpoints: POST /api/audio/qc (peak/RMS/LUFS + clipping/clicks/dropouts/quiet), POST /api/audio/master (trimSilence + atempo stretch + 80Hz HPF/EQ/de-esser/compressor + sidechain-ducked ambient music bed + two-pass -14 LUFS loudnorm), POST /api/runs/:id/export-zip (native zlib PKZIP with Netflix/Shorts SRT, VTT, ASS, script, JSON, WAV), POST /api/runs/:id/render-mp4 (real local FFmpeg H.264/AAC MP4 with burned-in libass ASS captions in 9:16 & 16:9).`,
    `Workflows: ${safeList('.github/workflows').join(', ') || 'none'}`,
    `Dependencies: ${deps.join(', ')}`,
    `Firebase Configured: ${firebaseConfigured}`,
    `Live Studio Metrics: ${activeRuns.length} active runs (${approvedRuns.length} approved/locked), ${connectedGates.length} connected social gates, ${(state.config.hiredAgents ?? []).length} hired crew, ${(state.config.customEngines ?? []).length} custom engines, today AI usage ${todayUsage.tokensToday}/${state.config.aiBudget?.dailyTokenLimit ?? DEFAULT_AI_BUDGET.dailyTokenLimit} tokens.`,
  ].join('\n');
}

export async function checkRoadmapItemStatus(params: {
  item: RoadmapItem;
}): Promise<{
  progressPercent: number;
  statusSummary: string;
  statusCompleted: string[];
  statusRemaining: string[];
  statusNextAction: string;
  estimatedDuration: string;
  estimatedTokens: number;
  statusCheckedAt: string;
  modelUsed: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const start = Date.now();
  const { item } = params;
  const workspaceSnapshot = collectStudioWorkspaceSnapshot();

  const systemInstruction = `You are the Technical Producer & Engineering Lead for ZeroRun Studio.
Audit an IN-PROGRESS roadmap milestone against the REAL live workspace inventory and studio metrics provided.
Rules:
- Be 100% honest and grounded in what files, libraries, and live features actually exist right now. Never claim something is built if it is not present in the snapshot.
- Calculate a realistic integer progressPercent between 5 and 95 (or 100 only if every part of the milestone is completely live).
- Keep statusSummary crisp and plain-language (1-2 sentences).
- Provide 2-4 concise statusCompleted items (what is already live) and 1-4 concise statusRemaining items (what is still needed to finish).
- Provide a concrete 1-sentence statusNextAction, plus realistic remaining estimatedDuration (e.g. "2–3 hrs", "1–2 days") and estimatedTokens integer (realistic AI build/dev token estimate between 5000 and 250000).`;

  const prompt = [
    `Roadmap Milestone:`,
    `- ID: ${item.id}`,
    `- Phase: ${item.phase}`,
    `- Title: ${item.title}`,
    `- Detail: ${item.detail}`,
    `- Stack / Rail: ${item.railOrStack}`,
    `- Current Status: ${item.status}`,
    `- Prior Progress Estimate: ${typeof item.progressPercent === 'number' ? `${item.progressPercent}%` : 'unset'}`,
    `- Prior Duration Estimate: ${item.estimatedDuration || 'unset'}`,
    `- Prior Token Estimate: ${typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 'unset'}`,
    `- Delegated Agents: ${item.assignedAgents && item.assignedAgents.length > 0 ? item.assignedAgents.join(', ') : 'Solo / Unassigned'}`,
    `- Turnaround Speed Mode: ${item.turnaroundMode ?? 'standard'}`,
    ``,
    `Live ZeroRun Studio Workspace Snapshot:`,
    workspaceSnapshot,
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      progressPercent: {
        type: Type.INTEGER,
        description: 'Grounded completion percentage from 0 to 100.',
      },
      statusSummary: {
        type: Type.STRING,
        description: '1-2 sentence plain-language update on current milestone progress.',
      },
      statusCompleted: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2-4 short items already implemented and live.',
      },
      statusRemaining: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '1-4 short remaining steps needed to reach 100%.',
      },
      statusNextAction: {
        type: Type.STRING,
        description: 'Single concrete next engineering step.',
      },
      estimatedDuration: {
        type: Type.STRING,
        description: 'Remaining estimated duration (e.g., "2–3 hrs", "1 day").',
      },
      estimatedTokens: {
        type: Type.INTEGER,
        description: 'Estimated remaining AI tokens required (integer 0 to 500000).',
      },
    },
    required: [
      'progressPercent',
      'statusSummary',
      'statusCompleted',
      'statusRemaining',
      'statusNextAction',
      'estimatedDuration',
      'estimatedTokens',
    ],
  };

  const strictFree = isFreeTierStrictMode();
  const paidFallback = isPaidFallbackEnabled();
  const attempts: Array<{ model: string; delayMs: number; isPaidFailover?: boolean }> =
    prioritizeAvailableAttempts(
      strictFree
        ? paidFallback
          ? [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 700 },
              { model: MODEL_NAME, delayMs: 250, isPaidFailover: true },
              { model: PAID_FALLBACK_MODEL, delayMs: 250, isPaidFailover: true },
            ]
          : [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 1400 },
              { model: FALLBACK_MODEL, delayMs: 2800 },
            ]
        : [
            { model: FALLBACK_MODEL, delayMs: 0 },
            { model: MODEL_NAME, delayMs: 400 },
            { model: PAID_FALLBACK_MODEL, delayMs: 350, isPaidFailover: true },
          ]
    );
  const exhaustedInCall = new Set<string>();

  let lastError: unknown;
  let lastHighDemandError: unknown;
  for (const attempt of attempts) {
    if (exhaustedInCall.has(attempt.model)) continue;
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const attemptUsesPaid =
        !strictFree || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Status check returned empty payload.');
      const parsed = JSON.parse(raw) as {
        progressPercent?: number;
        statusSummary?: string;
        statusCompleted?: string[];
        statusRemaining?: string[];
        statusNextAction?: string;
        estimatedDuration?: string;
        estimatedTokens?: number;
      };
      try {
        clearModelQuotaLock(attempt.model);
      } catch {
        // Non-fatal
      }

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: attemptUsesPaid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attemptUsesPaid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal usage logging
      }

      const pct = Math.max(
        0,
        Math.min(100, Math.round(Number(parsed.progressPercent ?? item.progressPercent ?? 40)))
      );
      const tokens = Math.max(
        0,
        Math.min(5000000, Math.round(Number(parsed.estimatedTokens ?? item.estimatedTokens ?? 35000)))
      );

      return {
        progressPercent: pct,
        statusSummary: (parsed.statusSummary ?? 'Active work in progress.').trim().slice(0, 480),
        statusCompleted: (Array.isArray(parsed.statusCompleted) ? parsed.statusCompleted : [])
          .map((s) => String(s).trim().slice(0, 180))
          .filter(Boolean)
          .slice(0, 5),
        statusRemaining: (Array.isArray(parsed.statusRemaining) ? parsed.statusRemaining : [])
          .map((s) => String(s).trim().slice(0, 180))
          .filter(Boolean)
          .slice(0, 5),
        statusNextAction: (parsed.statusNextAction ?? '').trim().slice(0, 220),
        estimatedDuration: (parsed.estimatedDuration ?? item.estimatedDuration ?? '2–4 hrs')
          .trim()
          .slice(0, 38),
        estimatedTokens: tokens,
        statusCheckedAt: new Date().toISOString(),
        modelUsed: attempt.model,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        exhaustedInCall.add(attempt.model);
        continue;
      }
      if (isHighDemandError(err)) {
        lastHighDemandError = err;
        markModelHighDemand(attempt.model, err);
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastHighDemandError ?? lastError);
}

export async function checkRoadmapItemsStatusBatch(params: {
  items: RoadmapItem[];
}): Promise<{
  reports: Array<{
    id: string;
    progressPercent: number;
    statusSummary: string;
    statusCompleted: string[];
    statusRemaining: string[];
    statusNextAction: string;
    estimatedDuration: string;
    estimatedTokens: number;
    statusCheckedAt: string;
  }>;
  modelUsed: string;
  latencyMs: number;
}> {
  if (params.items.length === 0) {
    return { reports: [], modelUsed: FALLBACK_MODEL, latencyMs: 0 };
  }
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const start = Date.now();
  const workspaceSnapshot = collectStudioWorkspaceSnapshot();

  const systemInstruction = `You are the Technical Producer & Engineering Lead for ZeroRun Studio.
Audit a batch of ACTIVE roadmap milestones against the REAL live workspace inventory and studio metrics provided.
Rules:
- Return one entry in "reports" for EVERY milestone ID listed in the prompt (exact same "id").
- Be 100% honest and grounded in what files, libraries, and live features actually exist right now. Never claim something is built if it is not present in the snapshot.
- Calculate a realistic integer progressPercent between 5 and 95 (or 100 only if every part is completely live).
- Keep statusSummary crisp and plain-language (1-2 sentences).
- Provide 2-3 concise statusCompleted items and 1-3 concise statusRemaining items per milestone.
- Provide a concrete 1-sentence statusNextAction, plus realistic remaining estimatedDuration (e.g. "2–3 hrs", "1–2 days") and estimatedTokens integer (5000 to 250000).`;

  const milestonesList = params.items
    .map(
      (item, idx) =>
        `${idx + 1}. [ID: ${item.id}] (${item.status}) ${item.title}\n   Phase: ${item.phase}\n   Detail: ${item.detail}\n   Stack: ${item.railOrStack}\n   Prior: ${typeof item.progressPercent === 'number' ? `${item.progressPercent}%` : 'unset'} | ${item.estimatedDuration || 'unset'} | ${typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 'unset'} tokens`
    )
    .join('\n');

  const prompt = [
    `Active Roadmap Milestones to Audit (${params.items.length}):`,
    milestonesList,
    ``,
    `Live ZeroRun Studio Workspace Snapshot:`,
    workspaceSnapshot,
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reports: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            progressPercent: { type: Type.INTEGER },
            statusSummary: { type: Type.STRING },
            statusCompleted: { type: Type.ARRAY, items: { type: Type.STRING } },
            statusRemaining: { type: Type.ARRAY, items: { type: Type.STRING } },
            statusNextAction: { type: Type.STRING },
            estimatedDuration: { type: Type.STRING },
            estimatedTokens: { type: Type.INTEGER },
          },
          required: [
            'id',
            'progressPercent',
            'statusSummary',
            'statusCompleted',
            'statusRemaining',
            'statusNextAction',
            'estimatedDuration',
            'estimatedTokens',
          ],
        },
      },
    },
    required: ['reports'],
  };

  const strictFree = isFreeTierStrictMode();
  const paidFallback = isPaidFallbackEnabled();
  const attempts: Array<{ model: string; delayMs: number; isPaidFailover?: boolean }> =
    prioritizeAvailableAttempts(
      strictFree
        ? paidFallback
          ? [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 700 },
              { model: MODEL_NAME, delayMs: 250, isPaidFailover: true },
              { model: PAID_FALLBACK_MODEL, delayMs: 250, isPaidFailover: true },
            ]
          : [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 1400 },
              { model: FALLBACK_MODEL, delayMs: 2800 },
            ]
        : [
            { model: FALLBACK_MODEL, delayMs: 0 },
            { model: MODEL_NAME, delayMs: 400 },
            { model: PAID_FALLBACK_MODEL, delayMs: 350, isPaidFailover: true },
          ]
    );
  const exhaustedInCall = new Set<string>();

  let lastError: unknown;
  let lastHighDemandError: unknown;
  for (const attempt of attempts) {
    if (exhaustedInCall.has(attempt.model)) continue;
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const attemptUsesPaid =
        !strictFree || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Batch status audit returned empty payload.');
      const parsed = JSON.parse(raw) as {
        reports?: Array<{
          id?: string;
          progressPercent?: number;
          statusSummary?: string;
          statusCompleted?: string[];
          statusRemaining?: string[];
          statusNextAction?: string;
          estimatedDuration?: string;
          estimatedTokens?: number;
        }>;
      };
      try {
        clearModelQuotaLock(attempt.model);
      } catch {
        // Non-fatal
      }

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: attemptUsesPaid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attemptUsesPaid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal usage logging
      }

      const checkedAt = new Date().toISOString();
      const byId = new Map(params.items.map((it) => [it.id, it]));
      const reports = (Array.isArray(parsed.reports) ? parsed.reports : [])
        .filter((r) => typeof r?.id === 'string' && byId.has(r.id))
        .map((r) => {
          const orig = byId.get(r.id!)!;
          return {
            id: orig.id,
            progressPercent: Math.max(
              0,
              Math.min(100, Math.round(Number(r.progressPercent ?? orig.progressPercent ?? 40)))
            ),
            statusSummary: (r.statusSummary ?? 'Active work in progress.').trim().slice(0, 480),
            statusCompleted: (Array.isArray(r.statusCompleted) ? r.statusCompleted : [])
              .map((s) => String(s).trim().slice(0, 180))
              .filter(Boolean)
              .slice(0, 5),
            statusRemaining: (Array.isArray(r.statusRemaining) ? r.statusRemaining : [])
              .map((s) => String(s).trim().slice(0, 180))
              .filter(Boolean)
              .slice(0, 5),
            statusNextAction: (r.statusNextAction ?? '').trim().slice(0, 220),
            estimatedDuration: (r.estimatedDuration ?? orig.estimatedDuration ?? '2–4 hrs')
              .trim()
              .slice(0, 38),
            estimatedTokens: Math.max(
              0,
              Math.min(5000000, Math.round(Number(r.estimatedTokens ?? orig.estimatedTokens ?? 35000)))
            ),
            statusCheckedAt: checkedAt,
          };
        });

      return { reports, modelUsed: attempt.model, latencyMs };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        exhaustedInCall.add(attempt.model);
        continue;
      }
      if (isHighDemandError(err)) {
        lastHighDemandError = err;
        markModelHighDemand(attempt.model, err);
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastHighDemandError ?? lastError);
}

// ============================================================================
// Google Drive Recursive Project Audit & Idea Triage (Gemini)
// ============================================================================

export interface DriveTriageInputDoc {
  id: string;
  name: string;
  relativePath: string;
  modifiedTime?: string;
  excerpt: string;
}

export async function triageDriveDocuments(params: {
  folderLabel: string;
  docs: DriveTriageInputDoc[];
}): Promise<import('../src/types.ts').DriveTriageResult> {
  const safeDocs = params.docs
    .filter((d) => d && typeof d.name === 'string' && d.excerpt.trim().length > 0)
    .slice(0, 18)
    .map((d) => ({
      id: String(d.id).slice(0, 128),
      name: d.name.trim().slice(0, 140),
      relativePath: d.relativePath.trim().slice(0, 260),
      modifiedTime: d.modifiedTime ? String(d.modifiedTime).slice(0, 32) : '',
      excerpt: d.excerpt.trim().slice(0, 2800),
    }));

  if (safeDocs.length === 0) {
    throw new Error('Select at least one readable Drive document with text content to triage.');
  }

  const systemInstruction = `You are a sharp technical product strategist and studio producer reviewing a founder's archived project notes and markdown docs from Google Drive.
The founder operates ZeroRun Studio ("MVP Content" automated multi-engine content studio) plus two active client revenue businesses:
1. "Paradigm Shifter DnB" (engineId: "paradigm-shifter-dnb") — Drum & Bass artist brand focused on Spotify streams, TikTok traffic, direct Bandcamp sales, and sync/music placement.
2. "Sonic Architects" (engineId: "sonic-architects") — Audio plugins and music production software company, flagship plugin "Vibe Selectha" (real-time CRT DnB studio companion & VST3/AU plugin).

Review all provided document excerpts carefully. Extract the highest-leverage ideas, unfinished specs, product improvements, and revenue opportunities.
Classify each idea into one of five buckets:
- "attack_next": Highest leverage immediate priority to execute next
- "integrate_zerorun": Strong feature, workflow, or content idea to integrate into ZeroRun Studio (MVP Content)
- "paradigm_shifter": Music promotion, release, Spotify, TikTok, Bandcamp, or sync idea for Paradigm Shifter DnB
- "sonic_architects": Audio plugin, DSP, UX, or launch idea for Sonic Architects / Vibe Selectha
- "park": Interesting background note or lower-priority idea to park for later

Use concrete titles grounded directly in the provided documents—never hallucinate documents that were not supplied. Return strict JSON matching the schema.`;

  const docsBlock = safeDocs
    .map(
      (d, idx) =>
        `[DOC ${idx + 1}] ${d.relativePath} (${d.modifiedTime || 'date unknown'})\n---\n${d.excerpt}\n---`
    )
    .join('\n\n');

  const prompt = `Folder audited: ${params.folderLabel}\nTotal selected docs: ${safeDocs.length}\n\n${docsBlock}\n\nProduce an executiveSummary (2-3 plain sentences on what to attack first) and 5 to 12 concrete, deduplicated triaged ideas referencing the exact sourceFile and sourcePath.`;

  const attempts: Array<{ model: string; paid: boolean }> = [
    { model: MODEL_NAME, paid: false },
    { model: FALLBACK_MODEL, paid: false },
    { model: PAID_FALLBACK_MODEL, paid: true },
  ];

  const VALID_PHASES = new Set<RoadmapItem['phase']>([
    'Phase 0 · Top Priority · Video Instead of Slides',
    'Phase 1 · Core $0 Engines',
    'Phase 2 · Revenue Retrieval',
    'Phase 3 · Funds Management',
    'Phase 4 · Colab & Writers Room',
    'Phase 5 · Cinema Craft & Exit Plan',
    'Phase 6 · Automated Investment Engine',
  ]);

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const start = Date.now();
      const ai = getGeminiClient(attempt.paid);
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              ideas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    sourceFile: { type: Type.STRING },
                    sourcePath: { type: Type.STRING },
                    bucket: {
                      type: Type.STRING,
                      enum: [
                        'attack_next',
                        'integrate_zerorun',
                        'paradigm_shifter',
                        'sonic_architects',
                        'park',
                      ],
                    },
                    priority: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
                    effort: { type: Type.STRING, enum: ['quick_win', 'sprint', 'deep_build'] },
                    recommendedPhase: { type: Type.STRING },
                    recommendedEngineId: { type: Type.STRING },
                    nextAction: { type: Type.STRING },
                  },
                  required: [
                    'title',
                    'summary',
                    'sourceFile',
                    'sourcePath',
                    'bucket',
                    'priority',
                    'effort',
                    'nextAction',
                  ],
                },
              },
            },
            required: ['executiveSummary', 'ideas'],
          },
        },
      });

      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Drive triage returned an empty response.');
      const parsed = JSON.parse(raw) as {
        executiveSummary?: string;
        ideas?: Array<Record<string, unknown>>;
      };

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        clearModelQuotaLock(attempt.model);
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: attempt.paid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attempt.paid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      const ideas = (Array.isArray(parsed.ideas) ? parsed.ideas : [])
        .slice(0, 14)
        .map((item, idx) => {
          const bucketRaw = String(item.bucket ?? 'integrate_zerorun');
          const bucket = (
            ['attack_next', 'integrate_zerorun', 'paradigm_shifter', 'sonic_architects', 'park'].includes(
              bucketRaw
            )
              ? bucketRaw
              : 'integrate_zerorun'
          ) as import('../src/types.ts').DriveTriageBucket;
          const phaseRaw = String(item.recommendedPhase ?? '') as RoadmapItem['phase'];
          const recommendedPhase: RoadmapItem['phase'] = VALID_PHASES.has(phaseRaw)
            ? phaseRaw
            : bucket === 'attack_next'
              ? 'Phase 1 · Core $0 Engines'
              : bucket === 'paradigm_shifter' || bucket === 'sonic_architects'
                ? 'Phase 2 · Revenue Retrieval'
                : 'Phase 4 · Colab & Writers Room';
          const engRaw =
            typeof item.recommendedEngineId === 'string' && item.recommendedEngineId.trim()
              ? item.recommendedEngineId.trim()
              : bucket === 'paradigm_shifter'
                ? 'paradigm-shifter-dnb'
                : bucket === 'sonic_architects'
                  ? 'sonic-architects'
                  : undefined;
          return {
            id: `triage-${Date.now().toString(36)}-${idx}`,
            title: String(item.title ?? 'Untitled Idea').trim().slice(0, 160),
            summary: String(item.summary ?? '').trim().slice(0, 480),
            sourceFile: String(item.sourceFile ?? safeDocs[0].name).trim().slice(0, 140),
            sourcePath: String(item.sourcePath ?? safeDocs[0].relativePath).trim().slice(0, 260),
            bucket,
            priority: (['high', 'medium', 'low'].includes(String(item.priority))
              ? String(item.priority)
              : 'medium') as 'high' | 'medium' | 'low',
            effort: (['quick_win', 'sprint', 'deep_build'].includes(String(item.effort))
              ? String(item.effort)
              : 'sprint') as 'quick_win' | 'sprint' | 'deep_build',
            recommendedPhase,
            recommendedEngineId: engRaw,
            nextAction: String(item.nextAction ?? 'Review and schedule next sprint step.').trim().slice(0, 240),
          };
        });

      return {
        executiveSummary: String(parsed.executiveSummary ?? 'Completed Drive document triage.').trim(),
        scannedCount: safeDocs.length,
        analyzedAt: new Date().toISOString(),
        model: attempt.model,
        ideas,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err)) {
        markModelHighDemand(attempt.model, err);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

// ============================================================================
// Paradigm Shifter DnB · Release Pitch & Distribution Pack Generator (Gemini)
// ============================================================================

export async function generateMusicReleasePack(
  release: import('../src/types.ts').MusicReleaseRecord
): Promise<import('../src/types.ts').MusicReleasePitchPack> {
  const systemInstruction = `You are an elite Drum & Bass artist manager, Spotify editorial pitch specialist, TikTok music strategist, and sync licensing agent working exclusively for "Paradigm Shifter DnB".
Write sharp, authentic, zero-cliché copy tailored to Drum & Bass culture (174 BPM, Liquid, Roller, Neuro, Jungle).
Rules:
- spotifyEditorialPitch MUST be under 490 characters (Spotify for Artists limit), mentioning exact BPM, subgenre, production textures, and release push without sounding robotic.
- tiktokHooks MUST contain 3 distinct 15-30s vertical video concepts (e.g. drop reveal, CRT Vibe Selectha visual capture, studio breakdown/stem isolate) designed to drive Spotify saves and Bandcamp clicks.
- bandcampDirectCopy should pitch a high-margin direct purchase (24-bit WAV + VIP / stems / early access) concisely.
- syncOneSheet should read like a pro music supervisor pitch noting one-stop clearance status, BPM, key, instrumental/stem availability, and visual scene pairings (gaming trailers, sci-fi action, motorsport, prestige thrillers).`;

  const prompt = `Generate a full distribution & placement pitch pack for this Paradigm Shifter DnB release:
Title: ${release.title}
Type: ${release.releaseType}
Subgenre: ${release.subgenre}
BPM: ${release.bpm}
Musical Key: ${release.musicalKey}
Target Release Date: ${release.releaseDate}
Distributor: ${release.distributor}
ISRC: ${release.isrc || 'Pending'}
One-Stop Sync Cleared: ${release.checklist.oneStopSyncCleared ? 'YES (100% Master & Publishing One-Stop)' : 'In clearance'}
Stems & Instrumental Ready: ${release.checklist.instrumentalAndStemsReady ? 'YES (Full stems + instrumental WAV)' : 'In prep'}
Sonic & Mood Notes: ${release.moodNotes || 'High-energy 174 BPM Drum & Bass with clean sub weight and atmospheric texture.'}`;

  const attempts: Array<{ model: string; paid: boolean }> = [
    { model: MODEL_NAME, paid: false },
    { model: FALLBACK_MODEL, paid: false },
    { model: PAID_FALLBACK_MODEL, paid: true },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const start = Date.now();
      const ai = getGeminiClient(attempt.paid);
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              spotifyEditorialPitch: { type: Type.STRING },
              spotifyMoodTags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              tiktokHooks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    angleTitle: { type: Type.STRING },
                    timestampCue: { type: Type.STRING },
                    visualDirection: { type: Type.STRING },
                    captionHook: { type: Type.STRING },
                  },
                  required: ['angleTitle', 'timestampCue', 'visualDirection', 'captionHook'],
                },
              },
              bandcampDirectCopy: { type: Type.STRING },
              syncOneSheet: { type: Type.STRING },
            },
            required: [
              'spotifyEditorialPitch',
              'spotifyMoodTags',
              'tiktokHooks',
              'bandcampDirectCopy',
              'syncOneSheet',
            ],
          },
        },
      });

      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Music release pack generation returned empty payload.');
      const parsed = JSON.parse(raw) as Partial<import('../src/types.ts').MusicReleasePitchPack>;

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        clearModelQuotaLock(attempt.model);
        appendAiUsageEntry({
          operation: 'engine-pipeline',
          engineId: 'paradigm-shifter-dnb',
          model: attempt.model,
          qualityTier: attempt.paid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attempt.paid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      return {
        generatedAt: new Date().toISOString(),
        spotifyEditorialPitch: String(parsed.spotifyEditorialPitch ?? '').trim().slice(0, 500),
        spotifyMoodTags: (Array.isArray(parsed.spotifyMoodTags) ? parsed.spotifyMoodTags : [])
          .map((t) => String(t).trim())
          .filter(Boolean)
          .slice(0, 8),
        tiktokHooks: (Array.isArray(parsed.tiktokHooks) ? parsed.tiktokHooks : [])
          .slice(0, 4)
          .map((h) => ({
            angleTitle: String(h.angleTitle ?? 'Drop Reveal Clip').trim(),
            timestampCue: String(h.timestampCue ?? '0:44 – 1:04 (Pre-drop switch)').trim(),
            visualDirection: String(h.visualDirection ?? '').trim(),
            captionHook: String(h.captionHook ?? '').trim(),
          })),
        bandcampDirectCopy: String(parsed.bandcampDirectCopy ?? '').trim(),
        syncOneSheet: String(parsed.syncOneSheet ?? '').trim(),
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err)) {
        markModelHighDemand(attempt.model, err);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

export async function runStudioHealthAiScan(
  report: StudioHealthReport
): Promise<StudioAiDeepScanResult> {
  assertDailyAiBudget();
  const compactTelemetry = {
    overallStatus: report.overallStatus,
    markdownFiles: report.markdownFiles.items.slice(0, 6).map((m) => ({
      path: m.path,
      lines: m.lines,
      kb: Math.round(m.bytes / 1024),
    })),
    unreferencedPublicAssets: report.publicArtifacts.unreferencedCount,
    reclaimableAssetKb: Math.round(report.publicArtifacts.reclaimableBytes / 1024),
    tokenEfficiency: report.tokenEfficiency,
    runtimeState: {
      runsCount: report.runtimeState.runsCount,
      oversizedRunTracesCount: report.runtimeState.oversizedRunTracesCount,
      stateFileKb: Math.round(report.runtimeState.stateFileBytes / 1024),
      enginesCount: report.runtimeState.enginesCount,
      roadmapCount: report.runtimeState.roadmapCount,
    },
  };

  const schema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      topFixes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            impact: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
            action: { type: Type.STRING },
          },
          required: ['title', 'impact', 'action'],
        },
      },
    },
    required: ['summary', 'topFixes'],
  };

  const prompt = `Audit this compact ZeroRun Studio health snapshot and return 3 to 4 crisp, high-leverage engineering fixes for responsiveness, lean token usage, and workspace hygiene:\n${JSON.stringify(compactTelemetry)}`;

  const attempts = [
    { model: MODEL_NAME, paid: false },
    { model: FALLBACK_MODEL, paid: false },
    ...(isPaidFallbackEnabled() ? [{ model: PAID_FALLBACK_MODEL, paid: true }] : []),
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    const start = Date.now();
    try {
      const ai = getGeminiClient(attempt.paid);
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a pragmatic staff performance engineer. Be direct, concrete, and concise (under 220 words total).',
          responseMimeType: 'application/json',
          responseSchema: schema,
          maxOutputTokens: 700,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const text = response.text?.trim();
      if (!text) throw new Error('Empty AI Deep Scan response.');
      const parsed = JSON.parse(text) as {
        summary?: string;
        topFixes?: Array<{ title?: string; impact?: string; action?: string }>;
      };
      const latencyMs = Date.now() - start;
      const usage = response.usageMetadata;
      const inputTokens = usage?.promptTokenCount ?? Math.ceil(prompt.length / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(text.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        appendAiUsageEntry({
          operation: 'workflow-run',
          model: attempt.model,
          qualityTier: 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attempt.paid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      return {
        scannedAt: new Date().toISOString(),
        model: attempt.model,
        summary: String(parsed.summary ?? 'Studio diagnostic scan completed.').trim().slice(0, 400),
        topFixes: (Array.isArray(parsed.topFixes) ? parsed.topFixes : [])
          .slice(0, 5)
          .map((f) => ({
            title: String(f.title ?? 'Optimization').trim().slice(0, 120),
            impact:
              f.impact === 'high' || f.impact === 'medium' || f.impact === 'low'
                ? f.impact
                : 'medium',
            action: String(f.action ?? '').trim().slice(0, 260),
          })),
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err)) {
        markModelHighDemand(attempt.model, err);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}




