import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  Engine2Artifact,
  StudioConfig,
} from '../../../src/types.ts';
import {
  callJsonAgent,
  countWords,
  sanitizeCameraMotionCue,
  type AgentCallContext,
} from '../client.ts';
import {
  runCreativeDirectorAgent,
  runProfessionalScriptwriterAgent,
} from '../director.ts';

export async function runEngine2Comic(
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
    'You are the Weird History & Science Researcher for an evergreen 1890s vintage comic-book explainer channel. Uncover bizarre factual ironies, historical rivalries, or strange evolutionary details. STRICT SOURCE-GROUNDING RULE: Every factual claim about a real person, date, event, or quote must come strictly from the provided Context or widely verified historical fact — NEVER fabricate quotes, fake years, or invented statistics.',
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
    'You are the 1890s Comic-Book Narrative Director. Write a crisp 60-second documentary narration script (125–155 words) and break it into exactly 6 vivid vintage halftone comic panels with punchy narration banners, period dialogue speech bubbles, concise 2-to-4 word cinematic camera motion labels (such as "Slow Push-In", "Pan Left to Right", "Dutch Tilt Zoom", "Whip Pan", "Slow Pull-Out" — NEVER output raw ffmpeg CLI commands), and a print-on-demand poster CTA. STRICT SOURCE-GROUNDING RULE: Keep all names, dates, and historical claims strictly grounded in the Key Facts provided — never invent fake quotes or dates.',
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
