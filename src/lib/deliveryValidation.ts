import type {
  HistoryEntry,
  PipelineRun,
  PreDeliveryReport,
  ReviewStatus,
  SocialGateStatus,
  StudioConfig,
  ValidationFinding,
} from '../types.ts';

export function getEffectiveReviewStatus(run: PipelineRun): ReviewStatus {
  if (run.reviewStatus) return run.reviewStatus;
  return run.status === 'aborted' ? 'draft' : 'needs_review';
}

export function extractEditableFields(run: PipelineRun): {
  title: string;
  hook: string;
  body: string;
  wordCount: number;
} {
  const a = run.artifact;
  if (a.kind === 'satire-commentary') {
    const draft = a.drafts[a.winningDraftIndex] ?? a.drafts[0];
    const body = draft?.script ?? '';
    return {
      title: a.youtubeTitle || run.topicTitle,
      hook: draft?.hook ?? '',
      body,
      wordCount: body.trim().split(/\s+/).filter(Boolean).length,
    };
  }
  if (a.kind === 'vintage-comic') {
    const body = a.narrationScript ?? '';
    return {
      title: a.youtubeTitle || a.episodeTitle,
      hook: a.posterPrintCta ?? '',
      body,
      wordCount: body.trim().split(/\s+/).filter(Boolean).length,
    };
  }
  if (a.kind === 'trend-jacking') {
    const body = a.selectedPost ?? '';
    return {
      title: run.topicTitle,
      hook: a.replyFunnelHook ?? '',
      body,
      wordCount: body.trim().split(/\s+/).filter(Boolean).length,
    };
  }
  const body = a.markdownContent ?? '';
  return {
    title: a.pageTitle || run.topicTitle,
    hook: a.introVerdict ?? '',
    body,
    wordCount: body.trim().split(/\s+/).filter(Boolean).length,
  };
}

/**
 * Shared Pre-Delivery Validation Engine (runs identically on client UI and server dispatch routes).
 * Enforces Block / Review / Pass findings per the Personal Operating Manual.
 */
export function evaluatePreDeliveryReport(params: {
  run: PipelineRun;
  config: StudioConfig;
  socialGates?: SocialGateStatus[];
  history?: HistoryEntry[];
  requireConnectedGate?: boolean;
}): PreDeliveryReport {
  const { run, config, socialGates = [], history = [], requireConnectedGate = true } = params;
  const findings: ValidationFinding[] = [];
  const reviewStatus = getEffectiveReviewStatus(run);
  const content = extractEditableFields(run);
  const connectedGates = socialGates.filter((g) => g.connected);

  // 1. Global Kill-Switch check (Block)
  if (config.killSwitchActive) {
    findings.push({
      id: 'kill-switch',
      severity: 'block',
      title: 'Global Kill-Switch is engaged',
      detail: 'Automated publishing is halted until you disengage the Kill-Switch in Guardrails.',
      targetAction: 'open_guardrails',
      actionLabel: 'Open Guardrails',
    });
  } else {
    findings.push({
      id: 'kill-switch',
      severity: 'pass',
      title: 'Guardrails armed',
      detail: 'Global Kill-Switch is disengaged and daily post caps are active.',
    });
  }

  // 2. Approval Sign-Off Gate (Human Approval or Creative Director Auto-Mode Approval)
  const directorApprovedAuto =
    reviewStatus === 'approved' &&
    !run.editedByHuman &&
    Boolean(run.artifact.creativeDirection?.autoModeApproved) &&
    Boolean(
      run.reviewLog?.some((l) => l.note.includes('Creative Director Auto-Mode Approved'))
    );

  if (reviewStatus === 'approved' || reviewStatus === 'locked') {
    findings.push({
      id: 'human-approval',
      severity: 'pass',
      title:
        reviewStatus === 'locked'
          ? `Locked for delivery (v${run.revision ?? 1})`
          : directorApprovedAuto
            ? `Creative Director approved (Auto Mode · ${run.artifact.creativeDirection?.directorScore ?? run.finalScore}/10)`
            : `Human approved (v${run.revision ?? 1})`,
      detail: run.editedByHuman
        ? 'Human edits reviewed and signed off before publishing.'
        : directorApprovedAuto
          ? run.artifact.creativeDirection?.approvalVerdict ||
            'Approved automatically by the Creative Director sub-agent in Auto Mode.'
          : 'AI draft explicitly reviewed and approved by a human.',
    });
  } else {
    findings.push({
      id: 'human-approval',
      severity: 'block',
      title:
        reviewStatus === 'draft'
          ? 'Run is still in Draft status'
          : 'Approval required before publishing',
      detail:
        'Review the copy and click Approve or Lock first (or run Auto Mode for Creative Director sign-off).',
      targetAction: 'approve_run',
      actionLabel: 'Review & Approve',
    });
  }

  // 3. Content Completeness (Block)
  if (!content.body.trim() || content.body.trim().length < 15) {
    findings.push({
      id: 'content-empty',
      severity: 'block',
      title: 'Output copy is empty or incomplete',
      detail: 'Add or regenerate script/post copy before exporting or publishing.',
      targetAction: 'review_script',
      actionLabel: 'Edit Copy',
    });
  } else {
    findings.push({
      id: 'content-empty',
      severity: 'pass',
      title: 'Deliverable text verified',
      detail: `${content.wordCount} words ready across title, hook, and body.`,
    });
  }

  // 4. Connected Publishing Gate check (Block when publishing)
  if (requireConnectedGate && connectedGates.length === 0) {
    findings.push({
      id: 'connected-gate',
      severity: 'block',
      title: 'No Social API or Creator CMS gate connected',
      detail:
        'Connect at least one verified channel (YouTube, X, Buffer, Metricool, Ghost, WordPress, or Webhook) before automated publishing.',
      targetAction: 'open_gates',
      actionLabel: 'Connect Gates',
    });
  } else if (connectedGates.length > 0) {
    findings.push({
      id: 'connected-gate',
      severity: 'pass',
      title: `${connectedGates.length} publishing gate${connectedGates.length === 1 ? '' : 's'} connected`,
      detail: `Verified routes: ${connectedGates.map((g) => g.label).join(', ')}.`,
    });
  }

  // 5. Critic Quality Gate check (Block if < 8 and not explicitly human-approved, Review if human overrode)
  if (run.finalScore < 8) {
    if (reviewStatus === 'approved' || reviewStatus === 'locked') {
      findings.push({
        id: 'critic-score',
        severity: 'review',
        title: `Critic scored ${run.finalScore}/10 (human override)`,
        detail:
          'Automated Critic scored below 8/10, cleared via explicit human approval. Double-check opening hook sting.',
        targetAction: 'review_script',
        actionLabel: 'Inspect Hook',
      });
    } else {
      findings.push({
        id: 'critic-score',
        severity: 'block',
        title: `Below Critic threshold (${run.finalScore}/10 < 8/10)`,
        detail:
          'Edit the copy to tighten the hook or explicitly approve after human review.',
        targetAction: 'review_script',
        actionLabel: 'Edit Script',
      });
    }
  } else {
    findings.push({
      id: 'critic-score',
      severity: 'pass',
      title: `Critic quality gate passed (${run.finalScore}/10)`,
      detail: 'Cleared the >= 8/10 originality and pacing benchmark.',
    });
  }

  // 6. Pacing / Length Check (Review)
  if (run.engineId === 'satire-commentary' && content.wordCount > 130) {
    findings.push({
      id: 'pacing-window',
      severity: 'review',
      title: `Shorts script is long (${content.wordCount} words)`,
      detail:
        'Target <= 115 words for crisp 45-second Shorts pacing so text is never rushed or truncated.',
      targetAction: 'review_script',
      actionLabel: 'Trim Script',
    });
  } else if (run.engineId === 'trend-jacking' && content.body.length > 260) {
    findings.push({
      id: 'pacing-window',
      severity: 'review',
      title: `Social post nears character limit (${content.body.length} chars)`,
      detail: 'Keep X/Threads posts under 240 characters for punchy repost velocity.',
      targetAction: 'review_script',
      actionLabel: 'Shorten Post',
    });
  }

  // 7. Synthetic Voice / AI Provenance Notice (Review for video engines)
  if (run.engineId === 'satire-commentary' || run.engineId === 'vintage-comic') {
    findings.push({
      id: 'synthetic-voice',
      severity: 'review',
      title: 'Synthetic preview voice & AI disclosure check',
      detail: `${run.syntheticVoiceLabel ?? `Synthetic TTS (${config.voiceName})`} — verify pacing and platform AI-disclosure toggle before upload.`,
    });
  }

  // 8. Affiliate Endpoint Placeholder Check (Block on active outbound gate, Review for local draft)
  const amazonTagNorm = (config.affiliates.amazonTag ?? '').trim().toLowerCase();
  const waitlistUrlNorm = (config.affiliates.startupWaitlistUrl ?? '').trim().toLowerCase();
  const hasPlaceholderUrl =
    waitlistUrlNorm.includes('example.com') ||
    amazonTagNorm === 'zerorun-20' ||
    amazonTagNorm === 'yourtag-20';
  if (hasPlaceholderUrl) {
    const isOutboundPublish = requireConnectedGate && connectedGates.length > 0;
    findings.push({
      id: 'affiliate-placeholder',
      severity: isOutboundPublish ? 'block' : 'review',
      title: isOutboundPublish
        ? 'Blocked: default affiliate tag or example.com URL active'
        : 'Default affiliate tag or example waitlist URL active',
      detail:
        'Replace or clear default Amazon tag (zerorun-20) and example.com waitlist URL in Guardrails before outbound publishing so links remain FTC/Associates compliant.',
      targetAction: 'open_guardrails',
      actionLabel: 'Update Links',
    });
  }

  // 9. Recent 48h Duplicate Topic Check (Review if duplicate logged by another run)
  const matchingHistory = history.filter(
    (h) =>
      h.topicHash === run.topicHash &&
      h.loggedAt !== run.createdAt &&
      Date.now() - Date.parse(h.loggedAt) < 48 * 60 * 60 * 1000
  );
  if (matchingHistory.length > 0) {
    findings.push({
      id: 'duplicate-window',
      severity: 'review',
      title: 'Similar topic hash logged within last 48 hours',
      detail: `Hash ${run.topicHash} appeared in recent history. Verify angle differentiation before publishing.`,
    });
  }

  const blockCount = findings.filter((f) => f.severity === 'block').length;
  const reviewCount = findings.filter((f) => f.severity === 'review').length;
  const passCount = findings.filter((f) => f.severity === 'pass').length;

  return {
    canPublish: blockCount === 0,
    blockCount,
    reviewCount,
    passCount,
    findings,
  };
}
