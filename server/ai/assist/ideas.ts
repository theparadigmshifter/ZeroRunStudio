import { ThinkingLevel, Type } from '@google/genai';
import type {
  EngineId,
  FieldIdeaSuggestion,
  GeneratedSearchIdea,
  IdeaFieldType,
} from '../../../src/types.ts';
import { getIdeaModelOption, type IdeaModelOptionId } from '../../../src/lib/ideaModels.ts';
import { appendAiUsageEntry, clearModelQuotaLock } from '../../stateStore.ts';
import {
  acquireDuplicateGuard,
  assertDailyAiBudget,
  callJsonAgent,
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
  sleep,
  stripJsonFence,
  type AgentCallContext,
} from '../client.ts';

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

export const THINKING_LEVEL_MAP: Record<string, ThinkingLevel> = {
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
