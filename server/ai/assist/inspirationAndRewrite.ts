import { Type } from '@google/genai';
import type {
  CampaignReferenceInput,
  EngineId,
} from '../../../src/types.ts';
import { getIdeaModelOption, type IdeaModelOptionId } from '../../../src/lib/ideaModels.ts';
import { appendAiUsageEntry, clearModelQuotaLock } from '../../stateStore.ts';
import {
  acquireDuplicateGuard,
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
  sleep,
  stripJsonFence,
} from '../client.ts';
import { THINKING_LEVEL_MAP } from './ideas.ts';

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
