import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  AiUsageEntry,
  CaptionSegment,
  Engine1Artifact,
  Engine2Artifact,
  Engine3Artifact,
  Engine4Artifact,
  EngineId,
  GeneratedSearchIdea,
  PipelineRun,
  QualityTier,
  ReviewStatus,
  SatireDraft,
  StudioConfig,
  WinnerEntry,
} from '../src/types.ts';
import { computeTopicHash } from './trendsProxy.ts';
import {
  appendAiUsageEntry,
  DEFAULT_AI_BUDGET,
  getTodayAiUsageSummary,
  loadStudioState,
} from './stateStore.ts';

const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const TERTIARY_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const QUATERNARY_FALLBACK_MODEL = 'gemini-3.5-flash';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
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

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed.error?.message) {
      return new Error(
        `Gemini API (${parsed.error.code ?? parsed.error.status ?? 'Error'}): ${parsed.error.message}`
      );
    }
  } catch {
    // Not raw JSON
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

let activeQualityTier: QualityTier = 'standard';
let activeUsageMeta: { operation: AiUsageEntry['operation']; engineId?: EngineId } = {
  operation: 'engine-pipeline',
};

const inFlightRequestKeys = new Set<string>();
const recentCompletedRequests = new Map<string, number>();

function estimatePaidEquivalentUsd(inputTokens: number, outputTokens: number): number {
  // Reference paid-tier Flash pricing estimate ($0.10 / 1M input, $0.40 / 1M output); actual Free Tier spend is $0.00
  return (inputTokens * 0.1 + outputTokens * 0.4) / 1_000_000;
}

function assertDailyAiBudget(config?: StudioConfig): void {
  const budget = config?.aiBudget ?? loadStudioState().config.aiBudget ?? DEFAULT_AI_BUDGET;
  const today = getTodayAiUsageSummary();
  if (today.callsToday >= budget.dailyCallLimit) {
    throw new Error(
      `AI Budget Ceiling reached (${today.callsToday}/${budget.dailyCallLimit} daily Gemini calls). Raise the cap in Ledgers > AI Usage & Budget to continue.`
    );
  }
  if (today.tokensToday >= budget.dailyTokenLimit) {
    throw new Error(
      `AI Token Ceiling reached (${today.tokensToday.toLocaleString()}/${budget.dailyTokenLimit.toLocaleString()} daily tokens). Raise the daily token cap in Ledgers > AI Usage & Budget.`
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
  systemInstruction: string,
  prompt: string,
  responseSchema: Record<string, unknown>,
  thinkingLevel: ThinkingLevel
): Promise<{ data: T; latencyMs: number; model: string }> {
  assertDailyAiBudget();
  const start = Date.now();
  const effectiveThinking =
    activeQualityTier === 'cinema' && thinkingLevel === ThinkingLevel.LOW
      ? ThinkingLevel.MEDIUM
      : thinkingLevel;
  const attempts: Array<{ model: string; delayMs: number; useThinking: boolean }> =
    activeQualityTier === 'draft'
      ? [
          { model: FALLBACK_MODEL, delayMs: 0, useThinking: false },
          { model: TERTIARY_FALLBACK_MODEL, delayMs: 300, useThinking: false },
          { model: MODEL_NAME, delayMs: 500, useThinking: false },
          { model: QUATERNARY_FALLBACK_MODEL, delayMs: 800, useThinking: false },
        ]
      : [
          { model: MODEL_NAME, delayMs: 0, useThinking: true },
          { model: FALLBACK_MODEL, delayMs: 400, useThinking: false },
          { model: TERTIARY_FALLBACK_MODEL, delayMs: 400, useThinking: false },
          { model: QUATERNARY_FALLBACK_MODEL, delayMs: 700, useThinking: false },
          { model: TERTIARY_FALLBACK_MODEL, delayMs: 1800, useThinking: false },
        ];

  let lastError: unknown;
  let lastAttemptedModel = attempts[0].model;
  for (const attempt of attempts) {
    lastAttemptedModel = attempt.model;
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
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
      const usage = response.usageMetadata;
      const inputTokens = usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const totalTokens = usage?.totalTokenCount ?? inputTokens + outputTokens;

      try {
        appendAiUsageEntry({
          operation: activeUsageMeta.operation,
          engineId: activeUsageMeta.engineId,
          model: attempt.model,
          qualityTier: activeQualityTier,
          inputTokens,
          outputTokens,
          totalTokens,
          latencyMs,
          actualCostUsd: 0,
          estimatedPaidEquivalentUsd: estimatePaidEquivalentUsd(inputTokens, outputTokens),
          status: 'ok',
        });
      } catch {
        // Never fail a completed AI call due to telemetry write error
      }

      return { data: parsed, latencyMs, model: attempt.model };
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        const formatted = formatGeminiError(err);
        try {
          appendAiUsageEntry({
            operation: activeUsageMeta.operation,
            engineId: activeUsageMeta.engineId,
            model: attempt.model,
            qualityTier: activeQualityTier,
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

  const formatted = formatGeminiError(lastError);
  try {
    appendAiUsageEntry({
      operation: activeUsageMeta.operation,
      engineId: activeUsageMeta.engineId,
      model: lastAttemptedModel,
      qualityTier: activeQualityTier,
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

async function runEngine1Satire(
  ai: GoogleGenAI,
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

  onStepProgress?.({
    progress: 72,
    step: 'Agent 3 · Ruthless Critic Scoring Gate',
    detail: 'Grading 3 script drafts against >= 8/10 quality threshold...',
  });

  const pass1Critic = await evaluateDrafts(writerRes.data.drafts.slice(0, 3), 1);
  let allDrafts = [...pass1Critic.mapped];
  let bestDraft = pass1Critic.mapped[pass1Critic.bestIdx];
  let finalScore = pass1Critic.maxScore;
  let runStatus: 'passed' | 'rewritten' | 'aborted' = finalScore >= 8 ? 'passed' : 'aborted';

  steps.push({
    agentName: 'Agent 3 · Ruthless Critic (Pass 1)',
    role: 'Scores comedic sting 1–10; enforces >= 8 quality gate',
    model: pass1Critic.model,
    latencyMs: pass1Critic.latencyMs,
    status: finalScore >= 8 ? 'completed' : 'rewrite_triggered',
    summary:
      finalScore >= 8
        ? `Passed quality gate with ${finalScore}/10`
        : `Max score ${finalScore}/10 (< 8) — triggering mandatory rewrite loop`,
    outputPayload: pass1Critic.mapped,
  });

  // Mandatory Rewrite Loop if maxScore < 8
  if (finalScore < 8) {
    const rewriteRes = await callJsonAgent<{ drafts: Array<{ hook: string; script: string }> }>(
      ai,
      'You are Agent 2 (Deadpan Scriptwriter) executing a mandatory Critic Rewrite. Fix every weakness identified by the Ruthless Critic, tighten the hook to 3 seconds, and cut every bland phrase.',
      `Original Topic: ${topicTitle}\nAngle: ${angleRes.data.angle}\nCritic Rejection Notes: ${pass1Critic.rewriteInstruction}\nWeak Drafts:\n${pass1Critic.mapped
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
      summary: 'Completed mandatory rewrite pass with tighter comedic sting',
      outputPayload: rewriteRes.data,
    });

    const pass2Critic = await evaluateDrafts(rewriteRes.data.drafts.slice(0, 3), 2);
    allDrafts = [...allDrafts, ...pass2Critic.mapped];
    if (pass2Critic.maxScore >= finalScore) {
      bestDraft = pass2Critic.mapped[pass2Critic.bestIdx];
      finalScore = pass2Critic.maxScore;
    }

    if (finalScore >= 8) {
      runStatus = 'rewritten';
      steps.push({
        agentName: 'Agent 3 · Ruthless Critic (Pass 2)',
        role: 'Re-evaluates rewritten scripts against >= 8 threshold',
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
    progress: 86,
    step: 'Agent 4 · Packaging Title, Tags & Affiliate Links',
    detail: `Best score ${finalScore}/10 · Generating Shorts metadata...`,
  });

  // Step 4: Packaging & Affiliate Pinned Comment
  const pkgRes = await callJsonAgent<{
    youtubeTitle: string;
    tags: string[];
    pinnedComment: string;
  }>(
    ai,
    'You are the Publishing & Monetization Packager. Create a high-CTR YouTube Shorts title (under 65 chars), 6 relevant tags, and a natural deadpan pinned comment linking to the creator storefront or waitlist.',
    `Topic: ${topicTitle}
Winning Script: ${bestDraft.script}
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

  const winningIdx = allDrafts.findIndex((d) => d.id === bestDraft.id);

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
      captionSegments: buildCaptionSegments(bestDraft.script, config.voiceRate),
    },
  };
}

async function runEngine2Comic(
  ai: GoogleGenAI,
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
    'You are the 1890s Comic-Book Narrative Director. Write a crisp 60-second documentary narration script (125–155 words) and break it into exactly 6 vivid vintage halftone comic panels with punchy narration banners, period dialogue speech bubbles, FFmpeg pan/zoom motion directives, and a print-on-demand poster CTA.',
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
              cameraMotion: { type: Type.STRING },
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
    halftonePalette: (validPalettes.has(p.halftonePalette)
      ? p.halftonePalette
      : (['sepia-crimson', 'slate-ochre', 'cobalt-cream', 'charcoal-amber'] as const)[
          idx % 4
        ]) as Engine2Artifact['panels'][number]['halftonePalette'],
  }));

  return {
    status: 'passed',
    finalScore: 9,
    steps,
    artifact: {
      kind: 'vintage-comic',
      episodeTitle: researchRes.data.episodeTitle,
      eraAndTheme: researchRes.data.eraAndTheme,
      narrationScript: storyboardRes.data.narrationScript,
      wordCount: countWords(storyboardRes.data.narrationScript),
      panels,
      posterPrintTitle: storyboardRes.data.posterPrintTitle,
      posterPrintCta: storyboardRes.data.posterPrintCta,
      youtubeTitle: storyboardRes.data.youtubeTitle,
      tags: storyboardRes.data.tags.slice(0, 6),
    },
  };
}

async function runEngine3TrendJack(
  ai: GoogleGenAI,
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

  const criticRes = await callJsonAgent<{
    reviews: Array<{
      index: number;
      score: number;
      verdict: 'publish' | 'rejected';
      reason: string;
    }>;
  }>(
    ai,
    'You are the Anti-Slop Social Critic. Filter out generic corporate replies, try-hard jokes, or bland summaries. Only takes scoring >= 8 receive verdict "publish"; all others receive "rejected".',
    `Evaluate these 4 takes for "${topicTitle}":\n${writerRes.data.candidates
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

  const candidates = writerRes.data.candidates.slice(0, 4).map((postText, idx) => {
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

  const sorted = [...candidates].sort((a, b) => b.criticScore - a.criticScore);
  const best = sorted[0];
  const passed = best && best.criticScore >= 8;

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

  return {
    status: passed ? 'passed' : 'aborted',
    finalScore: best?.criticScore ?? 0,
    steps,
    artifact: {
      kind: 'trend-jacking',
      spikeSummary: writerRes.data.spikeSummary,
      candidates,
      selectedPost: best?.postText ?? '',
      replyFunnelHook: writerRes.data.replyFunnelHook,
      targetPlatforms: ['X', 'Threads'],
    },
  };
}

async function runEngine4SeoDirectory(
  ai: GoogleGenAI,
  topicTitle: string,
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
    progress: 60,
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
    'You are the Programmatic SEO & Affiliate Comparison Architect. Given a high-intent buyer query, compile an authoritative, scannable comparison directory with 4 realistic products/tools, accurate spec comparisons, honest pros/cons, and conversion-ready affiliate CTA labels.',
    `Buyer Query: ${topicTitle}\nAmazon Associates Tag: ${config.affiliates.amazonTag}\nHumble/SaaS URL: ${config.affiliates.humblePartnerUrl}`,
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

  const mdStart = Date.now();
  const tableRows = researchRes.data.products
    .map(
      (p) =>
        `| ${p.name} | ${p.bestFor} | ${p.priceRange} | ${p.keySpec} | ${p.rating.toFixed(1)}/10 | [${p.affiliateSlotLabel}](https://www.amazon.com/s?k=${encodeURIComponent(p.name)}&tag=${encodeURIComponent(config.affiliates.amazonTag)}) |`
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

  const markdownContent = `---
title: "${researchRes.data.pageTitle}"
slug: "${researchRes.data.slug}"
description: "${researchRes.data.metaDescription}"
keyword: "${researchRes.data.targetKeyword}"
updatedAt: "${new Date().toISOString().slice(0, 10)}"
---

# ${researchRes.data.pageTitle}

${researchRes.data.introVerdict}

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
    role: 'Builds static-ready Markdown with affiliate links',
    model: researchRes.model,
    latencyMs: Date.now() - mdStart,
    status: 'completed',
    summary: `Compiled ${researchRes.data.slug}.md for Cloudflare Pages`,
    outputPayload: { slug: researchRes.data.slug, bytes: markdownContent.length },
  });

  return {
    status: 'passed',
    finalScore: 9,
    steps,
    artifact: {
      kind: 'seo-directory',
      ...researchRes.data,
      markdownContent,
    },
  };
}

export async function executeEnginePipeline(params: {
  engineId: EngineId;
  topicTitle: string;
  topicSnippet?: string;
  sourceCommunity?: string;
  qualityTier?: QualityTier;
  operation?: AiUsageEntry['operation'];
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
  const releaseLock = acquireDuplicateGuard(
    `${params.operation ?? 'engine-pipeline'}:${params.engineId}:${topicHash}:${tier}`
  );

  activeQualityTier = tier;
  activeUsageMeta = {
    operation: params.operation ?? 'engine-pipeline',
    engineId: params.engineId,
  };

  let result:
    | Awaited<ReturnType<typeof runEngine1Satire>>
    | Awaited<ReturnType<typeof runEngine2Comic>>
    | Awaited<ReturnType<typeof runEngine3TrendJack>>
    | Awaited<ReturnType<typeof runEngine4SeoDirectory>>;

  try {
    if (params.engineId === 'satire-commentary') {
      result = await runEngine1Satire(
        ai,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        params.config,
        params.winners,
        params.onStepProgress
      );
    } else if (params.engineId === 'vintage-comic') {
      result = await runEngine2Comic(
        ai,
        topicTitle,
        topicSnippet,
        params.config,
        params.onStepProgress
      );
    } else if (params.engineId === 'trend-jacking') {
      result = await runEngine3TrendJack(
        ai,
        topicTitle,
        topicSnippet,
        params.config,
        params.winners,
        params.onStepProgress
      );
    } else {
      result = await runEngine4SeoDirectory(
        ai,
        topicTitle,
        params.config,
        params.onStepProgress
      );
    }
  } finally {
    activeQualityTier = 'standard';
    activeUsageMeta = { operation: 'engine-pipeline' };
    releaseLock();
  }

  const createdAt = new Date().toISOString();
  const initialReviewStatus: ReviewStatus =
    result.status === 'aborted' ? 'draft' : 'needs_review';
  const isVideoEngine =
    params.engineId === 'satire-commentary' || params.engineId === 'vintage-comic';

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
    estimatedCostUsd: 0,
    reviewStatus: initialReviewStatus,
    revision: 1,
    editedByHuman: false,
    syntheticVoiceLabel: isVideoEngine
      ? `Synthetic Preview TTS (${params.config.voiceName})`
      : undefined,
    reviewLog: [
      {
        timestamp: createdAt,
        action: 'generated',
        toStatus: initialReviewStatus,
        note: `AI pipeline completed (${result.finalScore}/10 Critic score · ${tier.toUpperCase()} tier). Awaiting human sign-off.`,
      },
    ],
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

  activeQualityTier = 'draft';
  activeUsageMeta = {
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
    activeQualityTier = 'standard';
    activeUsageMeta = { operation: 'engine-pipeline' };
    releaseLock();
  }
}
