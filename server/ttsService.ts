import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_VOICE_PERSONAS,
  VOICEOVER_TIERS,
  type GeminiVoiceName,
  type VoiceoverTierId,
} from '../src/lib/voiceoverCatalog.ts';
import { appendAiUsageEntry } from './stateStore.ts';
import type { EngineId } from '../src/types.ts';

// Single module-scope v1beta TTS client per Gemini Speech SDK guidelines
let cachedTtsClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getTtsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your key in the Settings > Secrets panel.'
    );
  }
  if (!cachedTtsClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

const VALID_VOICES = new Set<GeminiVoiceName>(GEMINI_VOICE_PERSONAS.map((v) => v.id));

export async function synthesizeStudioVoiceover(params: {
  text: string;
  tierId: Exclude<VoiceoverTierId, 'browser-free'>;
  voiceName: GeminiVoiceName;
  styleDirection?: string;
  engineId?: EngineId;
}): Promise<{
  mimeType: string;
  audioBase64: string;
  model: string;
  voiceName: GeminiVoiceName;
  charCount: number;
  estimatedPaidUsd: number;
  latencyMs: number;
}> {
  const cleanText = params.text.trim().slice(0, 3500);
  if (!cleanText) {
    throw new Error('Script text is required for voiceover synthesis.');
  }

  const voiceName: GeminiVoiceName = VALID_VOICES.has(params.voiceName)
    ? params.voiceName
    : 'Charon';

  const model =
    params.tierId === 'gemini-flash-tts'
      ? 'gemini-3.8-flash-tts'
      : 'gemini-3.8-flash-lite-tts';

  const tierSpec = VOICEOVER_TIERS.find((t) => t.id === params.tierId) ?? VOICEOVER_TIERS[1];
  const styleText =
    params.styleDirection?.trim() ||
    (voiceName === 'Charon'
      ? 'Dark noir documentary narrator, deep grounded resonance, unhurried punchy cadence'
      : voiceName === 'Fenrir'
        ? 'Cinematic anime thriller narrator, sharp dramatic intensity, crisp enunciation'
        : voiceName === 'Puck'
          ? 'Razor-sharp deadpan tech satirist, dry ironic wit, clean rhythmic pauses'
          : voiceName === 'Kore'
            ? 'Clear, authoritative studio broadcaster, crisp modern diction'
            : 'Cool futurist sci-fi essayist, sleek calm delivery with subtle gravitas');

  const ttsAi = getTtsClient();
  const startedAt = Date.now();

  try {
    const response = await ttsAi.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style: styleText.slice(0, 200),
              },
            } as never,
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const latencyMs = Date.now() - startedAt;
    const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const audioBase64 = inlineData?.data;

    if (!audioBase64) {
      throw new Error(`Gemini TTS (${model}) returned no audio payload. Try again or switch tier.`);
    }

    const estimatedPaidUsd = (cleanText.length / 1000) * tierSpec.pricePer1kCharsUsd;
    const estInputTokens = Math.ceil(cleanText.length / 4);
    const estOutputTokens = Math.ceil(audioBase64.length / 120);

    try {
      appendAiUsageEntry({
        operation: 'engine-pipeline',
        engineId: params.engineId,
        model,
        qualityTier: params.tierId === 'gemini-flash-tts' ? 'cinema' : 'standard',
        inputTokens: estInputTokens,
        outputTokens: estOutputTokens,
        totalTokens: estInputTokens + estOutputTokens,
        latencyMs,
        actualCostUsd: 0,
        estimatedPaidEquivalentUsd: estimatedPaidUsd,
        status: 'ok',
      });
    } catch {
      // Never block audio return on telemetry write
    }

    return {
      mimeType: inlineData?.mimeType || 'audio/wav',
      audioBase64,
      model,
      voiceName,
      charCount: cleanText.length,
      estimatedPaidUsd,
      latencyMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    try {
      appendAiUsageEntry({
        operation: 'engine-pipeline',
        engineId: params.engineId,
        model,
        qualityTier: params.tierId === 'gemini-flash-tts' ? 'cinema' : 'standard',
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        latencyMs: Date.now() - startedAt,
        actualCostUsd: 0,
        estimatedPaidEquivalentUsd: 0,
        status: 'error',
        errorMessage: msg.slice(0, 180),
      });
    } catch {
      // Ignore telemetry error
    }
    throw err;
  }
}
