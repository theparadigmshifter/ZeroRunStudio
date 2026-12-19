import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  Engine1Artifact,
  SatireDraft,
  StudioConfig,
  WinnerEntry,
} from '../../../src/types.ts';
import {
  buildCaptionSegments,
  callJsonAgent,
  countWords,
  resolveProductionDialRuntime,
  type AgentCallContext,
} from '../client.ts';
import {
  runCreativeDirectorAgent,
  runProfessionalScriptwriterAgent,
} from '../director.ts';

export async function runEngine1Satire(
  ai: GoogleGenAI,
  ctx: AgentCallContext,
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
    ctx,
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
    ctx,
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
      ctx,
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

  const dialRuntime = resolveProductionDialRuntime(ctx.productionDial, ctx.qualityTier);
  const criticBar = dialRuntime.criticBar;

  onStepProgress?.({
    progress: 72,
    step: 'Agent 3 · Ruthless Critic Scoring Gate',
    detail: dialRuntime.skipRewriteLoop
      ? `Quick single-pass check (${dialRuntime.label} ${dialRuntime.dial}/100 · no rewrite loop)...`
      : `Grading 3 script drafts against >= ${criticBar}/10 (${dialRuntime.label} ${dialRuntime.dial}/100)...`,
  });

  const initialDrafts =
    Array.isArray(writerRes.data.drafts) && writerRes.data.drafts.length > 0
      ? writerRes.data.drafts.slice(0, 3)
      : [
          {
            hook: angleRes.data.angle,
            script: `${angleRes.data.angle} ${angleRes.data.absurdityDetail} ${angleRes.data.contrastPremise}`,
          },
        ];

  const pass1Critic = await evaluateDrafts(initialDrafts, 1);
  let allDrafts = [...pass1Critic.mapped];
  let bestDraft: SatireDraft = pass1Critic.mapped[pass1Critic.bestIdx] ?? pass1Critic.mapped[0];
  let finalScore = pass1Critic.maxScore;
  const passedPass1 = dialRuntime.skipRewriteLoop || finalScore >= criticBar;
  let runStatus: 'passed' | 'rewritten' | 'aborted' = passedPass1 ? 'passed' : 'aborted';

  steps.push({
    agentName: 'Agent 3 · Ruthless Critic (Pass 1)',
    role: dialRuntime.skipRewriteLoop
      ? `Fast single-pass grade (${dialRuntime.label} mode)`
      : `Scores comedic sting 1–10; enforces >= ${criticBar} quality gate`,
    model: pass1Critic.model,
    latencyMs: pass1Critic.latencyMs,
    status: passedPass1 ? 'completed' : 'rewrite_triggered',
    summary: passedPass1
      ? dialRuntime.skipRewriteLoop
        ? `Fast-tracked pass 1 at ${finalScore}/10 (${dialRuntime.label})`
        : `Passed >= ${criticBar}/10 gate with ${finalScore}/10`
      : `Max score ${finalScore}/10 (< ${criticBar}) — triggering mandatory rewrite loop`,
    outputPayload: pass1Critic.mapped,
  });

  // Mandatory Rewrite Loop if maxScore < criticBar (skipped in fast Make a Turd / Rough Slop modes)
  if (!dialRuntime.skipRewriteLoop && finalScore < criticBar) {
    const rewriteRes = await callJsonAgent<{ drafts: Array<{ hook: string; script: string }> }>(
      ai,
      ctx,
      'You are Agent 2 (Deadpan Scriptwriter) executing a mandatory Critic Rewrite. Fix every weakness identified by the Ruthless Critic, tighten the hook to 3 seconds, and cut every bland phrase.',
      `Original Topic: ${topicTitle}\nAngle: ${angleRes.data.angle}\nTarget Score: >= ${criticBar}/10 (${dialRuntime.label})\nCritic Rejection Notes: ${pass1Critic.rewriteInstruction}\nWeak Drafts:\n${pass1Critic.mapped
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
      summary: `Completed mandatory rewrite pass aiming for >= ${criticBar}/10`,
      outputPayload: rewriteRes.data,
    });

    const rewriteDrafts =
      Array.isArray(rewriteRes.data.drafts) && rewriteRes.data.drafts.length > 0
        ? rewriteRes.data.drafts.slice(0, 3)
        : initialDrafts;
    const pass2Critic = await evaluateDrafts(rewriteDrafts, 2);
    allDrafts = [...allDrafts, ...pass2Critic.mapped];
    if (pass2Critic.maxScore >= finalScore && pass2Critic.mapped[pass2Critic.bestIdx]) {
      bestDraft = pass2Critic.mapped[pass2Critic.bestIdx];
      finalScore = pass2Critic.maxScore;
    }

    if (finalScore >= 8) {
      runStatus = 'rewritten';
      steps.push({
        agentName: 'Agent 3 · Ruthless Critic (Pass 2)',
        role: `Re-evaluates rewritten scripts against >= ${criticBar} threshold`,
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
    progress: 78,
    step: 'Sub-Agent · Professional Scriptwriter VO Polish',
    detail: `Elevating cadence, pauses, and deadpan punch for "${topicTitle.slice(0, 52)}"...`,
  });

  // Sub-Agent A: Professional Scriptwriter Polish (Chain 01)
  const polishRes = await runProfessionalScriptwriterAgent({
    ai,
    ctx,
    engineId: 'satire-commentary',
    topicTitle,
    draftHook: bestDraft.hook,
    draftBody: bestDraft.script,
  });
  steps.push(polishRes.step);

  const polishedBestDraft: SatireDraft = {
    ...bestDraft,
    hook: polishRes.polishedHook,
    script: polishRes.polishedBody,
    wordCount: countWords(polishRes.polishedBody),
  };
  const winningIdx = allDrafts.findIndex((d) => d.id === bestDraft.id);
  if (winningIdx >= 0) {
    allDrafts[winningIdx] = polishedBestDraft;
  }

  onStepProgress?.({
    progress: 85,
    step: 'Sub-Agent · Creative Director Look & Auto-Gate',
    detail: 'Designing anime/noir/brutalist visual beats & evaluating publish approval...',
  });

  // Sub-Agent B: Creative Director Look & Approval Gate
  const directorRes = await runCreativeDirectorAgent({
    ai,
    ctx,
    engineId: 'satire-commentary',
    topicTitle,
    polishedHook: polishedBestDraft.hook,
    polishedBody: polishedBestDraft.script,
    scriptPolish: polishRes.scriptPolish,
    criticScore: finalScore,
    isAutoMode: ctx.operation === 'workflow-run',
  });
  steps.push(directorRes.step);

  onStepProgress?.({
    progress: 91,
    step: 'Agent 4 · Packaging Title, Tags & Affiliate Links',
    detail: `Director ${directorRes.creativeDirection.directorScore}/10 · Generating Shorts metadata...`,
  });

  // Step 4: Packaging & Affiliate Pinned Comment
  const pkgRes = await callJsonAgent<{
    youtubeTitle: string;
    tags: string[];
    pinnedComment: string;
  }>(
    ai,
    ctx,
    'You are the Publishing & Monetization Packager. Create a high-CTR YouTube Shorts title (under 65 chars), 6 relevant tags, and a natural deadpan pinned comment linking to the creator storefront or waitlist.',
    `Topic: ${topicTitle}
Winning Script: ${polishedBestDraft.script}
Visual Style: ${directorRes.creativeDirection.aestheticLabel}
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
      captionSegments: buildCaptionSegments(polishedBestDraft.script, config.voiceRate),
      scriptPolish: polishRes.scriptPolish,
      creativeDirection: directorRes.creativeDirection,
    },
  };
}
