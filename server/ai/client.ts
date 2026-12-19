import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type {
  AiUsageEntry,
  CaptionSegment,
  EngineId,
  HiredStudioAgent,
  QualityTier,
  RevenueEngineDefinition,
} from '../../src/types.ts';
import {
  appendAiUsageEntry,
  clearModelQuotaLock,
  DEFAULT_AI_BUDGET,
  loadStudioState,
} from '../stateStore.ts';
import {
  assertDailyAiBudget,
  estimatePaidEquivalentUsd,
  FALLBACK_MODEL,
  formatGeminiError,
  getGeminiClient,
  isDailyQuotaError,
  isFreeTierStrictMode,
  isHighDemandError,
  isPaidFallbackEnabled,
  isTransientError,
  markModelDailyQuotaExhausted,
  markModelHighDemand,
  MODEL_NAME,
  PAID_FALLBACK_MODEL,
  prioritizeAvailableAttempts,
} from './quotaPolicy.ts';

export {
  acquireDuplicateGuard,
  assertDailyAiBudget,
  estimatePaidEquivalentUsd,
  FALLBACK_MODEL,
  formatGeminiError,
  getGeminiClient,
  isDailyQuotaError,
  isFreeTierStrictMode,
  isHighDemandError,
  isModelQuotaCoolingDown,
  isPaidFallbackEnabled,
  isTransientError,
  markModelDailyQuotaExhausted,
  markModelHighDemand,
  MODEL_NAME,
  PAID_FALLBACK_MODEL,
  parseRetryDelayMs,
  prioritizeAvailableAttempts,
} from './quotaPolicy.ts';

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function buildCaptionSegments(script: string, rateStr: string): CaptionSegment[] {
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

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


export function stripJsonFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export interface ReferenceContext {
  campaignName?: string;
  writerBrief: string;
  visualBrief: string;
  toneAnchors: string[];
  visualKeywords: string[];
  mustAvoid: string;
}

export interface ProductionDialRuntime {
  dial: number;
  label: string;
  criticBar: number;
  skipRewriteLoop: boolean;
  craftDirective: string;
}

export function resolveProductionDialRuntime(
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

export interface AgentCallContext {
  qualityTier: QualityTier;
  productionDial?: number;
  operation: AiUsageEntry['operation'];
  engineId?: EngineId;
  engineDefinition?: RevenueEngineDefinition;
  referenceContext?: ReferenceContext | null;
  hiredCrew?: HiredStudioAgent[];
  onCostRecorded?: (usd: number) => void;
}

export function sanitizeCameraMotionCue(raw: string | undefined): string {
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

export function trimAtWordBoundary(text: string, maxLen: number): string {
  const cleaned = text.trim();
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.65 ? slice.slice(0, lastSpace) : slice).trim();
}

export function escapeYamlString(val: string | undefined): string {
  return (val ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').trim();
}

export function escapeMarkdownCell(val: string | undefined): string {
  return (val ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}


export async function callJsonAgent<T>(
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
