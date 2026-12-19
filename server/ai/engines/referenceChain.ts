import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  CampaignReferenceInput,
  EngineId,
} from '../../../src/types.ts';
import {
  callJsonAgent,
  type AgentCallContext,
  type ReferenceContext,
} from '../client.ts';

export function hasUsableReferenceInput(ref?: CampaignReferenceInput | null): boolean {
  if (!ref) return false;
  return Boolean(
    ref.campaignName?.trim() ||
      ref.brandVoiceNotes?.trim() ||
      ref.visualDirectives?.trim() ||
      ref.doNotInclude?.trim() ||
      (Array.isArray(ref.items) && ref.items.length > 0)
  );
}

export async function runReferenceInputChainAgent(params: {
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
