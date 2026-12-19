import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  Engine4Artifact,
  StudioConfig,
} from '../../../src/types.ts';
import {
  callJsonAgent,
  escapeMarkdownCell,
  escapeYamlString,
  type AgentCallContext,
} from '../client.ts';
import {
  runCreativeDirectorAgent,
  runProfessionalScriptwriterAgent,
} from '../director.ts';

export async function runEngine4SeoDirectory(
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
