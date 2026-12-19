import { Type } from '@google/genai';
import type {
  AgentRoomDepartment,
  EngineId,
  HiredAgentAvatarArchetype,
  InterviewMessage,
  RecruitApplicant,
} from '../../../src/types.ts';
import { getIdeaModelOption, type IdeaModelOptionId } from '../../../src/lib/ideaModels.ts';
import { appendAiUsageEntry } from '../../stateStore.ts';
import {
  assertDailyAiBudget,
  estimatePaidEquivalentUsd,
  FALLBACK_MODEL,
  formatGeminiError,
  getGeminiClient,
  isDailyQuotaError,
  isTransientError,
  markModelDailyQuotaExhausted,
  MODEL_NAME,
  prioritizeAvailableAttempts,
  sleep,
  stripJsonFence,
} from '../client.ts';
import { THINKING_LEVEL_MAP } from './ideas.ts';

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
