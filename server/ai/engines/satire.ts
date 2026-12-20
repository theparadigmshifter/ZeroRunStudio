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
import { selectVerifiedFewShotWinners } from '../../analytics/selfTuner.ts';

const SOURCE_GROUNDING_RULE =
  'STRICT SOURCE-GROUNDING RULE: Every factual claim about a real person, company, product, price, spec, or event MUST come strictly from the provided Source Snippet. NEVER fabricate quotes, fake benchmarks, invented prices, or hallucinated dates. Comedic exaggeration is welcome ONLY when unmistakably framed as humor/metaphor, never disguised as a real fact.';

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
    step: 'Agent 1 · Mining Viral Comedy Angle & Mid-Video Twist',
    detail: `Analyzing "${topicTitle.slice(0, 64)}"...`,
  });

  // Step 1: Viral Comedy & Angle Architect
  const angleRes = await callJsonAgent<{
    angle: string;
    absurdityDetail: string;
    contrastPremise: string;
    relatablePainPoint: string;
    midVideoTwist: string;
  }>(
    ai,
    ctx,
    `You are Agent 1 (Viral Comedy & Angle Architect) for a sharp, funny, high-retention PC gaming & tech commentary Shorts channel. Your job is NOT to summarize news — it is to uncover the clever, hilarious human truth that makes gamers smirk, watch to the end, and argue in the comments. ${SOURCE_GROUNDING_RULE}`,
    `Source: ${sourceCommunity}\nTopic: ${topicTitle}\nSource Snippet: ${topicSnippet || topicTitle}`,
    {
      type: Type.OBJECT,
      properties: {
        angle: {
          type: Type.STRING,
          description: 'Sharp 1-sentence clever comedic thesis that immediately hooks viewers.',
        },
        absurdityDetail: {
          type: Type.STRING,
          description: 'Hyper-specific ironic detail grounded strictly in the provided snippet.',
        },
        contrastPremise: {
          type: Type.STRING,
          description: 'Corporate marketing fantasy vs. real-world gamer/user experience.',
        },
        relatablePainPoint: {
          type: Type.STRING,
          description: 'Shared gamer/tech frustration everyone recognizes immediately.',
        },
        midVideoTwist: {
          type: Type.STRING,
          description: 'Second-half escalation or "wait, it gets better" comedic turn around second 15.',
        },
      },
      required: ['angle', 'absurdityDetail', 'contrastPremise', 'relatablePainPoint', 'midVideoTwist'],
    },
    ThinkingLevel.LOW
  );

  steps.push({
    agentName: 'Agent 1 · Viral Comedy Architect',
    role: 'Extracts clever comedic thesis, relatable pain point & mid-video twist',
    model: angleRes.model,
    latencyMs: angleRes.latencyMs,
    status: 'completed',
    summary: angleRes.data.angle,
    outputPayload: angleRes.data,
  });

  // Evidence-only few-shot injection: only entries backed by real verified retention metrics
  const verifiedWinners = selectVerifiedFewShotWinners(winners, 'satire-commentary', 4);
  const fewShotHooks = verifiedWinners
    .map((w, idx) => {
      const m = w.verifiedMetrics;
      const metricTag = m
        ? `${m.views.toLocaleString('en-US')} views, ${m.viewedVsSwipedPct || 'n/a'}% stayed, ${m.avgViewPct}% avg view`
        : `Score ${w.criticScore}/10`;
      return `Verified Winner ${idx + 1} (${metricTag}): "${w.hook}"`;
    })
    .join('\n');

  const avoidRules = (config.rejectedLessons ?? [])
    .filter((l) => l.engineId === 'satire-commentary')
    .slice(0, 4)
    .map((l) => `- ${l.avoidRule}`)
    .join('\n');

  // Step 2: Clever Viral Commentary Writer (3 distinct high-retention comedic archetypes under 105 words)
  const writerPrompt = `Topic: ${topicTitle}
Source Snippet (ONLY factual source allowed): ${topicSnippet || topicTitle}
Comedic Thesis: ${angleRes.data.angle}
Grounded Absurd Detail: ${angleRes.data.absurdityDetail}
Hype vs. Reality Contrast: ${angleRes.data.contrastPremise}
Relatable Pain Point: ${angleRes.data.relatablePainPoint}
Mid-Video Twist (~15s re-hook): ${angleRes.data.midVideoTwist}

${fewShotHooks ? `Verified high-retention hooks from real published Shorts (study rhythm & curiosity gap, never copy verbatim):\n${fewShotHooks}\n` : ''}${avoidRules ? `Avoid these previously underperforming patterns:\n${avoidRules}\n` : ''}Write 3 genuinely funny, clever, high-retention 35–45 second Shorts commentary scripts (STRICTLY 75–105 words each — tight, punchy, spoken rhythm):
- Draft 0 [Deadpan Roast & Escalation]: Dry, surgical wit that escalates the irony to a hilarious logical extreme.
- Draft 1 [Relatable "Wait, Seriously?" Friend-in-Discord]: Sharp conversational energy with a punchy mid-video twist ("Oh, and here's the best part...") and a comment-sparking closer.
- Draft 2 [Corporate-Speak Translator]: Translates slick PR buzzwords into blunt gamer truth with rapid rhythm and a clever loopable final line.

NON-NEGOTIABLE VIRAL SHORTS CRAFT:
1. 0–2s Pattern-Interrupt Hook (first 8–12 words): Drop the viewer straight into tension, irony, or a bold comedic observation. NEVER use intros ("So today", "Hey guys", "In today's world", "Let's talk about", "Buckle up").
2. Spoken Rhythm: Mix short 5–10 word punchlines with tight setup beats. Write for the ear, not an essay.
3. Mid-Video Re-Hook: Include a clear turn or escalation halfway through so viewers stay to the end.
4. Closer Punch: End on a crisp zinger or deadpan question that makes viewers want to comment or rewatch.
5. ${SOURCE_GROUNDING_RULE}`;

  const writerSchema = {
    type: Type.OBJECT,
    properties: {
      drafts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            hook: { type: Type.STRING, description: 'First 2-3 seconds scroll-stopper opening line.' },
            script: { type: Type.STRING, description: 'Full spoken viral commentary script (75–105 words).' },
          },
          required: ['hook', 'script'],
        },
      },
    },
    required: ['drafts'],
  };

  onStepProgress?.({
    progress: 62,
    step: 'Agent 2 · Writing 3 Viral Clever Commentary Variations',
    detail: `Thesis locked: ${angleRes.data.angle.slice(0, 72)}`,
  });

  const writerRes = await callJsonAgent<{ drafts: Array<{ hook: string; script: string }> }>(
    ai,
    ctx,
    `You are Agent 2 (Viral Comedy & Commentary Writer). You craft clever, laugh-out-loud, hyper-watchable 40-second Shorts commentary scripts that feel like the sharpest, funniest friend in Discord — zero corporate filler, zero generic AI clichés, and 100% grounded in the source snippet. ${SOURCE_GROUNDING_RULE}`,
    writerPrompt,
    writerSchema,
    ThinkingLevel.MEDIUM
  );

  steps.push({
    agentName: 'Agent 2 · Viral Commentary Writer',
    role: 'Drafts 3 distinct comedic archetypes (Deadpan, Relatable Story, PR Translator) under 105 words',
    model: writerRes.model,
    latencyMs: writerRes.latencyMs,
    status: 'completed',
    summary: `Generated ${writerRes.data.drafts.length} clever commentary variations`,
    outputPayload: writerRes.data,
  });

  // Step 3: Ruthless Retention & Comedy Critic (Pass 1)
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
            feedback: {
              type: Type.STRING,
              description: 'Specific critique of 0-2s scroll-stop hook, comedic sting, mid-video turn, closer, and factual grounding.',
            },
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
      `You are Agent 3 (Ruthless Retention & Comedy Critic). Grade each script strictly from 1 to 10 on: (1) 0–2s scroll-stop hook strength, (2) genuine comedic cleverness & originality (news summaries or generic snark cap at 5/10), (3) mid-video twist & tight spoken cadence under 105 words, (4) comment-worthy closer punch, and (5) STRICT SOURCE-GROUNDING — automatically penalize to <= 5/10 if ANY factual claim, quote, price, benchmark, or date was fabricated outside the provided source snippet. Never inflate scores.`,
      `Source Snippet (ground truth):\n${topicSnippet || topicTitle}\n\nEvaluate these 3 drafts for "${topicTitle}":\n\n${formatted}`,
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
        criticFeedback: ev?.feedback ?? 'Needs sharper comedic contrast and scroll-stop hook.',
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
    step: 'Agent 3 · Ruthless Retention & Comedy Critic Gate',
    detail: dialRuntime.skipRewriteLoop
      ? `Quick single-pass check (${dialRuntime.label} ${dialRuntime.dial}/100 · no rewrite loop)...`
      : `Grading 3 commentary drafts against >= ${criticBar}/10 (${dialRuntime.label} ${dialRuntime.dial}/100)...`,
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
    agentName: 'Agent 3 · Retention & Comedy Critic (Pass 1)',
    role: dialRuntime.skipRewriteLoop
      ? `Fast single-pass grade (${dialRuntime.label} mode)`
      : `Scores hook, comedy, pacing & source-grounding 1–10; enforces >= ${criticBar} gate`,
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
      `You are Agent 2 (Viral Comedy Writer) executing a mandatory Critic Rewrite. Fix every weakness flagged by the Critic: sharpen the 0–2s scroll-stopper, punch up the mid-video twist, land a memorable closer, cut every bland phrase, and keep every factual claim strictly grounded in the Source Snippet. ${SOURCE_GROUNDING_RULE}`,
      `Original Topic: ${topicTitle}\nSource Snippet (ground truth): ${topicSnippet || topicTitle}\nComedic Thesis: ${angleRes.data.angle}\nTarget Score: >= ${criticBar}/10 (${dialRuntime.label})\nCritic Rejection Notes: ${pass1Critic.rewriteInstruction}\nWeak Drafts:\n${pass1Critic.mapped
        .map((d) => `- (${d.criticScore}/10) ${d.script} | Critique: ${d.criticFeedback}`)
        .join('\n')}\n\nProduce 3 sharper, funnier, strictly source-grounded rewrites (75–105 words each).`,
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
