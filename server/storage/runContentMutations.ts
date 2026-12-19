import type { PipelineRun, ReviewStatus, StudioState } from '../../src/types.ts';
import {
  loadStudioState,
  normalizePipelineRun,
  rebuildCaptionSegments,
  saveStudioState,
} from './coreState.ts';

export function updateRunReviewStatus(
  runId: string,
  toStatus: ReviewStatus,
  note?: string
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const fromStatus = target.reviewStatus ?? 'needs_review';
  const defaultNote =
    toStatus === 'locked'
      ? 'Locked for external publishing & export.'
      : toStatus === 'approved'
        ? 'Human review passed and approved.'
        : toStatus === 'needs_review'
          ? 'Returned to Needs Review.'
          : 'Moved back to Draft.';

  const updatedRun: PipelineRun = {
    ...target,
    reviewStatus: toStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'status_changed' as const,
        fromStatus,
        toStatus,
        note: (note ?? '').trim() || defaultNote,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function updateRunContent(
  runId: string,
  patch: { title?: string; hook?: string; body?: string }
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const prevStatus = target.reviewStatus ?? 'needs_review';
  const demoted = prevStatus === 'approved' || prevStatus === 'locked';
  const nextStatus: ReviewStatus = demoted ? 'needs_review' : prevStatus;

  const nextTitle = patch.title !== undefined ? patch.title.trim() : undefined;
  const nextHook = patch.hook !== undefined ? patch.hook.trim() : undefined;
  const nextBody = patch.body !== undefined ? patch.body.trim() : undefined;

  let nextTopicTitle = target.topicTitle;
  const art = target.artifact;
  let nextArtifact = art;

  if (art.kind === 'satire-commentary') {
    const winningIndex = art.winningDraftIndex;
    const drafts = art.drafts.map((d, dIdx) => {
      if (dIdx !== winningIndex) return d;
      const script = nextBody !== undefined ? nextBody : d.script;
      return {
        ...d,
        hook: nextHook !== undefined ? nextHook : d.hook,
        script,
        wordCount: script.split(/\s+/).filter(Boolean).length,
      };
    });
    const winningScript = drafts[winningIndex]?.script ?? '';
    nextArtifact = {
      ...art,
      youtubeTitle: nextTitle !== undefined ? nextTitle : art.youtubeTitle,
      drafts,
      captionSegments:
        nextBody !== undefined
          ? rebuildCaptionSegments(winningScript, art.ttsRate)
          : art.captionSegments,
    };
  } else if (art.kind === 'vintage-comic') {
    const narrationScript = nextBody !== undefined ? nextBody : art.narrationScript;
    nextArtifact = {
      ...art,
      youtubeTitle: nextTitle !== undefined ? nextTitle : art.youtubeTitle,
      posterPrintCta: nextHook !== undefined ? nextHook : art.posterPrintCta,
      narrationScript,
      wordCount: narrationScript.split(/\s+/).filter(Boolean).length,
    };
  } else if (art.kind === 'trend-jacking') {
    if (nextTitle !== undefined && nextTitle.length > 0) {
      nextTopicTitle = nextTitle;
    }
    const selectedPost = nextBody !== undefined ? nextBody : art.selectedPost;
    nextArtifact = {
      ...art,
      selectedPost,
      replyFunnelHook: nextHook !== undefined ? nextHook : art.replyFunnelHook,
    };
  } else if (art.kind === 'seo-directory') {
    nextArtifact = {
      ...art,
      pageTitle: nextTitle !== undefined ? nextTitle : art.pageTitle,
      introVerdict: nextHook !== undefined ? nextHook : art.introVerdict,
      markdownContent: nextBody !== undefined ? nextBody : art.markdownContent,
    };
  }

  const nextRevision = (target.revision ?? 1) + 1;
  const updatedRun: PipelineRun = {
    ...target,
    topicTitle: nextTopicTitle,
    artifact: nextArtifact,
    revision: nextRevision,
    editedByHuman: true,
    reviewStatus: nextStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'edited' as const,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: demoted
          ? `Human edit saved (v${nextRevision}) — status automatically returned to Needs Review.`
          : `Human edit saved (v${nextRevision}).`,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function updateRunAgentStep(
  runId: string,
  stepIndex: number,
  patch: { summary?: string; outputPayload?: unknown }
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  if (stepIndex < 0 || stepIndex >= target.agentSteps.length) {
    throw new Error('Agent step index out of bounds.');
  }

  const existingStep = target.agentSteps[stepIndex];
  const nextSummary =
    patch.summary !== undefined ? patch.summary.trim() : existingStep.summary;
  const nextPayload =
    patch.outputPayload !== undefined ? patch.outputPayload : existingStep.outputPayload;

  const nextSteps = target.agentSteps.map((s, sIdx) =>
    sIdx === stepIndex
      ? {
          ...s,
          summary: nextSummary,
          outputPayload: nextPayload,
        }
      : s
  );

  // Sync edited fields back into the run's live artifact so Previews & Playback stay 100% consistent
  let nextArtifact = target.artifact;
  const payloadObj =
    nextPayload && typeof nextPayload === 'object' && !Array.isArray(nextPayload)
      ? (nextPayload as Record<string, unknown>)
      : null;

  if (nextArtifact.kind === 'satire-commentary') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.angle === 'string') updated.angle = payloadObj.angle;
      if (typeof payloadObj.absurdityDetail === 'string') {
        updated.absurdityDetail = payloadObj.absurdityDetail;
      }
      if (typeof payloadObj.youtubeTitle === 'string') {
        updated.youtubeTitle = payloadObj.youtubeTitle;
      }
      if (typeof payloadObj.pinnedComment === 'string') {
        updated.pinnedComment = payloadObj.pinnedComment;
      }
      if (Array.isArray(payloadObj.tags)) {
        updated.tags = payloadObj.tags.map((t) => String(t).trim()).filter(Boolean);
      }
      if (Array.isArray(payloadObj.drafts)) {
        const editedDrafts = payloadObj.drafts as Array<Record<string, unknown>>;
        updated.drafts = updated.drafts.map((existingDraft, dIdx) => {
          const match = editedDrafts[dIdx];
          if (!match || typeof match !== 'object') return existingDraft;
          const nextScript =
            typeof match.script === 'string' ? match.script : existingDraft.script;
          return {
            ...existingDraft,
            hook: typeof match.hook === 'string' ? match.hook : existingDraft.hook,
            script: nextScript,
            wordCount: nextScript.trim().split(/\s+/).filter(Boolean).length,
            criticFeedback:
              typeof match.criticFeedback === 'string'
                ? match.criticFeedback
                : existingDraft.criticFeedback,
            criticScore:
              typeof match.criticScore === 'number'
                ? match.criticScore
                : existingDraft.criticScore,
          };
        });
        const winScript = updated.drafts[updated.winningDraftIndex]?.script ?? '';
        if (winScript) {
          updated.captionSegments = rebuildCaptionSegments(winScript, updated.ttsRate);
        }
      }
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        const winIdx = updated.winningDraftIndex;
        updated.drafts = updated.drafts.map((d, dIdx) =>
          dIdx === winIdx
            ? {
                ...d,
                script: payloadObj.polishedScript as string,
                wordCount: (payloadObj.polishedScript as string).trim().split(/\s+/).filter(Boolean).length,
              }
            : d
        );
        updated.captionSegments = rebuildCaptionSegments(
          payloadObj.polishedScript as string,
          updated.ttsRate
        );
      }
      if (typeof payloadObj.stylePillar === 'string' && updated.creativeDirection) {
        updated.creativeDirection = {
          ...updated.creativeDirection,
          ...(payloadObj as Partial<typeof updated.creativeDirection>),
        };
      }
    } else if (Array.isArray(nextPayload)) {
      // Agent 3 Ruthless Critic stores evaluated drafts array directly
      const evaluated = nextPayload as Array<Record<string, unknown>>;
      if (evaluated.length > 0 && evaluated[0] && 'script' in evaluated[0]) {
        updated.drafts = updated.drafts.map((existingDraft, dIdx) => {
          const match =
            evaluated.find((e) => e.id === existingDraft.id) ?? evaluated[dIdx];
          if (!match) return existingDraft;
          const nextScript =
            typeof match.script === 'string' ? match.script : existingDraft.script;
          return {
            ...existingDraft,
            hook: typeof match.hook === 'string' ? match.hook : existingDraft.hook,
            script: nextScript,
            wordCount: nextScript.trim().split(/\s+/).filter(Boolean).length,
            criticScore:
              typeof match.criticScore === 'number'
                ? match.criticScore
                : existingDraft.criticScore,
            criticFeedback:
              typeof match.criticFeedback === 'string'
                ? match.criticFeedback
                : existingDraft.criticFeedback,
          };
        });
        const winScript = updated.drafts[updated.winningDraftIndex]?.script ?? '';
        if (winScript) {
          updated.captionSegments = rebuildCaptionSegments(winScript, updated.ttsRate);
        }
      }
    }
    nextArtifact = updated;
  } else if (nextArtifact.kind === 'vintage-comic') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.episodeTitle === 'string') updated.episodeTitle = payloadObj.episodeTitle;
      if (typeof payloadObj.eraAndTheme === 'string') updated.eraAndTheme = payloadObj.eraAndTheme;
      if (typeof payloadObj.narrationScript === 'string') {
        updated.narrationScript = payloadObj.narrationScript;
        updated.wordCount = payloadObj.narrationScript.trim().split(/\s+/).filter(Boolean).length;
      }
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        updated.narrationScript = payloadObj.polishedScript;
        updated.wordCount = payloadObj.polishedScript.trim().split(/\s+/).filter(Boolean).length;
      }
      if (typeof payloadObj.youtubeTitle === 'string') updated.youtubeTitle = payloadObj.youtubeTitle;
      if (typeof payloadObj.posterPrintTitle === 'string') {
        updated.posterPrintTitle = payloadObj.posterPrintTitle;
      }
      if (typeof payloadObj.posterPrintCta === 'string') {
        updated.posterPrintCta = payloadObj.posterPrintCta;
      }
      if (Array.isArray(payloadObj.tags)) {
        updated.tags = payloadObj.tags.map((t) => String(t).trim()).filter(Boolean);
      }
      if (Array.isArray(payloadObj.panels)) {
        updated.panels = payloadObj.panels as typeof updated.panels;
      }
    } else if (Array.isArray(nextPayload)) {
      const maybePanels = nextPayload as Array<Record<string, unknown>>;
      if (maybePanels.length > 0 && maybePanels[0] && 'sceneDescription' in maybePanels[0]) {
        updated.panels = maybePanels as unknown as typeof updated.panels;
      }
    }
    nextArtifact = updated;
  } else if (nextArtifact.kind === 'trend-jacking') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.spikeSummary === 'string') updated.spikeSummary = payloadObj.spikeSummary;
      if (typeof payloadObj.selectedPost === 'string') updated.selectedPost = payloadObj.selectedPost;
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        updated.selectedPost = payloadObj.polishedScript;
      }
      if (typeof payloadObj.replyFunnelHook === 'string') {
        updated.replyFunnelHook = payloadObj.replyFunnelHook;
      }
      if (Array.isArray(payloadObj.candidates)) {
        updated.candidates = payloadObj.candidates as typeof updated.candidates;
      }
    } else if (Array.isArray(nextPayload)) {
      const maybeCandidates = nextPayload as Array<Record<string, unknown>>;
      if (maybeCandidates.length > 0 && maybeCandidates[0] && 'postText' in maybeCandidates[0]) {
        updated.candidates = maybeCandidates.map((c) => ({
          postText: String(c.postText ?? ''),
          charCount: String(c.postText ?? '').length,
          criticScore: Number(c.criticScore ?? 8),
          verdict: c.verdict === 'rejected' ? 'rejected' : 'publish',
          reason: String(c.reason ?? ''),
        }));
      }
    }
    nextArtifact = updated;
  } else if (nextArtifact.kind === 'seo-directory') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.pageTitle === 'string') updated.pageTitle = payloadObj.pageTitle;
      if (typeof payloadObj.metaDescription === 'string') {
        updated.metaDescription = payloadObj.metaDescription;
      }
      if (typeof payloadObj.targetKeyword === 'string') {
        updated.targetKeyword = payloadObj.targetKeyword;
      }
      if (typeof payloadObj.introVerdict === 'string') updated.introVerdict = payloadObj.introVerdict;
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        updated.introVerdict = payloadObj.polishedScript;
      }
      if (Array.isArray(payloadObj.products)) {
        updated.products = payloadObj.products as typeof updated.products;
      }
      if (Array.isArray(payloadObj.faqItems)) {
        updated.faqItems = payloadObj.faqItems as typeof updated.faqItems;
      }
    }
    nextArtifact = updated;
  }

  const prevStatus = target.reviewStatus ?? 'needs_review';
  const demoted = prevStatus === 'approved' || prevStatus === 'locked';
  const nextStatus: ReviewStatus = demoted ? 'needs_review' : prevStatus;
  const nextRevision = (target.revision ?? 1) + 1;

  const updatedRun: PipelineRun = {
    ...target,
    agentSteps: nextSteps,
    artifact: nextArtifact,
    revision: nextRevision,
    editedByHuman: true,
    reviewStatus: nextStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'edited' as const,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: `Edited ${existingStep.agentName} output (v${nextRevision}).`,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function patchRunArtifact(
  runId: string,
  artifactPatch: Record<string, unknown>,
  note?: string
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const art = target.artifact;
  let nextArtifact = art;

  if (art.kind === 'satire-commentary') {
    const nextDrafts = Array.isArray(artifactPatch.drafts)
      ? (artifactPatch.drafts as typeof art.drafts).map((d) => ({
          ...d,
          wordCount: d.script.trim().split(/\s+/).filter(Boolean).length,
        }))
      : art.drafts;
    const nextWinIdx =
      typeof artifactPatch.winningDraftIndex === 'number'
        ? Math.max(0, Math.min(nextDrafts.length - 1, artifactPatch.winningDraftIndex))
        : art.winningDraftIndex;
    const winScript = nextDrafts[nextWinIdx]?.script ?? '';
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'satire-commentary',
      drafts: nextDrafts,
      winningDraftIndex: nextWinIdx,
      captionSegments:
        Array.isArray(artifactPatch.drafts) && winScript
          ? rebuildCaptionSegments(winScript, art.ttsRate)
          : art.captionSegments,
    };
  } else if (art.kind === 'vintage-comic') {
    const nextScript =
      typeof artifactPatch.narrationScript === 'string'
        ? artifactPatch.narrationScript
        : art.narrationScript;
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'vintage-comic',
      narrationScript: nextScript,
      wordCount: nextScript.trim().split(/\s+/).filter(Boolean).length,
    };
  } else if (art.kind === 'trend-jacking') {
    const nextCandidates = Array.isArray(artifactPatch.candidates)
      ? (artifactPatch.candidates as typeof art.candidates).map((c) => ({
          ...c,
          charCount: c.postText.length,
        }))
      : art.candidates;
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'trend-jacking',
      candidates: nextCandidates,
    };
  } else if (art.kind === 'seo-directory') {
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'seo-directory',
    };
  }

  const prevStatus = target.reviewStatus ?? 'needs_review';
  const demoted = prevStatus === 'approved' || prevStatus === 'locked';
  const nextStatus: ReviewStatus = demoted ? 'needs_review' : prevStatus;
  const nextRevision = (target.revision ?? 1) + 1;

  const updatedRun: PipelineRun = {
    ...target,
    artifact: nextArtifact,
    revision: nextRevision,
    editedByHuman: true,
    reviewStatus: nextStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'edited' as const,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: (note ?? '').trim() || `Inline studio editor update saved (v${nextRevision}).`,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}
