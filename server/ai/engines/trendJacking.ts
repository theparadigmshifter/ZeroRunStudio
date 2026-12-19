import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  Engine3Artifact,
  StudioConfig,
  WinnerEntry,
} from '../../../src/types.ts';
import {
  callJsonAgent,
  trimAtWordBoundary,
  type AgentCallContext,
} from '../client.ts';
import {
  runCreativeDirectorAgent,
  runProfessionalScriptwriterAgent,
} from '../director.ts';

export async function runEngine3TrendJack(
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
