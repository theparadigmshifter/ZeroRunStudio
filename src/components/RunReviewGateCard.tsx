import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  History,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  HistoryEntry,
  PipelineRun,
  ReviewStatus,
  SocialGateStatus,
  StudioConfig,
  StudioState,
  ValidationFinding,
} from '../types.ts';
import {
  evaluatePreDeliveryReport,
  extractEditableFields,
  getEffectiveReviewStatus,
} from '../lib/deliveryValidation.ts';
import {
  updateRunContentApi,
  updateRunLifecycleApi,
  updateRunReviewStatusApi,
} from '../lib/api.ts';
import {
  DEFAULT_IDEA_MODEL_ID,
  IDEA_MODEL_OPTIONS,
  type IdeaModelOptionId,
} from '../lib/ideaModels.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';

interface RunReviewGateCardProps {
  run: PipelineRun;
  config: StudioConfig;
  socialGates?: SocialGateStatus[];
  history?: HistoryEntry[];
  onStateUpdate: (nextState: StudioState) => void;
  onOpenGates?: () => void;
  onOpenGuardrails?: () => void;
  compact?: boolean;
}

const STATUS_STEPS: Array<{ id: ReviewStatus; label: string }> = [
  { id: 'draft', label: 'Draft' },
  { id: 'needs_review', label: 'Needs Review' },
  { id: 'approved', label: 'Approved' },
  { id: 'locked', label: 'Locked' },
];

const STATUS_ORDER: Record<ReviewStatus, number> = {
  draft: 0,
  needs_review: 1,
  approved: 2,
  locked: 3,
};

export const RunReviewGateCard: React.FC<RunReviewGateCardProps> = ({
  run,
  config,
  socialGates = [],
  history = [],
  onStateUpdate,
  onOpenGates,
  onOpenGuardrails,
  compact = false,
}) => {
  const effectiveStatus = getEffectiveReviewStatus(run);
  const extracted = useMemo(() => extractEditableFields(run), [run]);
  const report = useMemo(
    () =>
      evaluatePreDeliveryReport({
        run,
        config,
        socialGates,
        history,
        requireConnectedGate: true,
      }),
    [run, config, socialGates, history]
  );

  const [editing, setEditing] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [titleInput, setTitleInput] = useState(extracted.title);
  const [hookInput, setHookInput] = useState(extracted.hook);
  const [bodyInput, setBodyInput] = useState(extracted.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ideaModelId, setIdeaModelId] = useState<IdeaModelOptionId>(DEFAULT_IDEA_MODEL_ID);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitleInput(extracted.title);
    setHookInput(extracted.hook);
    setBodyInput(extracted.body);
    setEditing(false);
    setError(null);
    setNotice(null);
  }, [run.id, extracted.title, extracted.hook, extracted.body]);

  const handleStatusChange = async (nextStatus: ReviewStatus) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateRunReviewStatusApi(run.id, nextStatus);
      onStateUpdate(updated);
      setNotice(
        nextStatus === 'locked'
          ? 'Run locked for publishing and export.'
          : nextStatus === 'approved'
            ? 'Human approval recorded. Ready for delivery or lock.'
            : 'Status returned to Needs Review.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update review status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const wasApprovedOrLocked = effectiveStatus === 'approved' || effectiveStatus === 'locked';
    try {
      const updated = await updateRunContentApi(run.id, {
        title: titleInput,
        hook: hookInput,
        body: bodyInput,
      });
      onStateUpdate(updated);
      setEditing(false);
      setNotice(
        wasApprovedOrLocked
          ? 'Edit saved — status automatically returned to Needs Review for fresh sign-off.'
          : 'Human edit saved.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save edits.');
    } finally {
      setBusy(false);
    }
  };

  const handleFindingAction = (finding: ValidationFinding) => {
    if (finding.targetAction === 'approve_run') {
      void handleStatusChange('approved');
    } else if (finding.targetAction === 'review_script') {
      setEditing(true);
    } else if (finding.targetAction === 'open_gates') {
      onOpenGates?.();
    } else if (finding.targetAction === 'open_guardrails') {
      onOpenGuardrails?.();
    }
  };

  const servedModel = run.agentSteps[0]?.model ?? 'gemini';
  const revision = run.revision ?? 1;
  const wordCount = bodyInput.trim().split(/\s+/).filter(Boolean).length;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#111827] p-4 sm:p-5 space-y-4">
      {/* Header + Review Actions */}
      <div
        className={`flex flex-col gap-3 ${
          compact ? '' : 'lg:flex-row lg:items-start lg:justify-between'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${
                report.canPublish ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <h3 className="text-sm font-semibold text-slate-100">
              Human Review & Pre-Delivery Gate
            </h3>
            <span className="font-mono text-xs text-slate-500">·</span>
            <span
              className={`font-mono text-xs font-semibold whitespace-nowrap ${
                effectiveStatus === 'locked'
                  ? 'text-emerald-300'
                  : effectiveStatus === 'approved'
                    ? 'text-emerald-400'
                    : effectiveStatus === 'needs_review'
                      ? 'text-amber-400'
                      : 'text-slate-400'
              }`}
            >
              {STATUS_STEPS.find((s) => s.id === effectiveStatus)?.label}
            </span>
          </div>

          <p className="font-mono text-[11px] leading-relaxed text-slate-400 tabular-nums break-words">
            v{revision} · {run.editedByHuman ? 'Human-edited' : 'AI draft'} · {servedModel} ·{' '}
            {(run.qualityTier ?? 'standard').toUpperCase()} tier
            {run.syntheticVoiceLabel ? ` · ${run.syntheticVoiceLabel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(effectiveStatus === 'draft' || effectiveStatus === 'needs_review') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStatusChange('approved')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>Approve Run</span>
            </button>
          )}

          {effectiveStatus === 'approved' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStatusChange('locked')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Lock for Delivery</span>
            </button>
          )}

          {(effectiveStatus === 'approved' || effectiveStatus === 'locked') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStatusChange('needs_review')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-50 whitespace-nowrap"
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>{effectiveStatus === 'locked' ? 'Unlock' : 'Unapprove'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => setEditing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50 whitespace-nowrap"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>{editing ? 'Cancel Edit' : 'Edit Copy'}</span>
          </button>

          {!run.trashedAt && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                setBusy(true);
                setError(null);
                try {
                  const updated = await updateRunLifecycleApi(run.id, 'trash');
                  setConfirmDelete(false);
                  onStateUpdate(updated);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not delete draft.');
                } finally {
                  setBusy(false);
                }
              }}
              onBlur={() => setConfirmDelete(false)}
              title="Delete draft (moves to 3-day Trash)"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap ${
                confirmDelete
                  ? 'border-red-500 bg-red-600/30 text-red-100'
                  : 'border-red-500/35 bg-red-950/20 text-red-300 hover:border-red-500/60 hover:bg-red-950/40'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmDelete ? 'Confirm Delete' : 'Delete Draft'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Linear Status Progression Track */}
      <div className="grid grid-cols-4 gap-1.5 border-y border-slate-800/80 py-2.5">
        {STATUS_STEPS.map((step, idx) => {
          const currentIdx = STATUS_ORDER[effectiveStatus];
          const reached = idx <= currentIdx;
          const active = step.id === effectiveStatus;
          return (
            <div key={step.id} className="space-y-1">
              <div
                className={`h-1 w-full rounded-full ${
                  active
                    ? step.id === 'locked' || step.id === 'approved'
                      ? 'bg-emerald-400'
                      : step.id === 'needs_review'
                        ? 'bg-amber-400'
                        : 'bg-slate-400'
                    : reached
                      ? 'bg-emerald-700'
                      : 'bg-slate-800'
                }`}
              />
              <p
                className={`font-mono text-[11px] truncate ${
                  active ? 'text-slate-100 font-semibold' : reached ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {step.label}
              </p>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/35 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* Inline Human Edit Drawer */}
      {editing && (
        <form
          onSubmit={(e) => void handleSaveEdit(e)}
          className="space-y-3 rounded-md border border-slate-700 bg-[#0A0E17] p-3.5"
        >
          {(effectiveStatus === 'approved' || effectiveStatus === 'locked') && (
            <div className="flex items-start gap-2 rounded border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>
                Saving edits creates v{revision + 1} and automatically returns status to{' '}
                <strong>Needs Review</strong> so approved copy is never silently modified.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <span className="text-[11px] font-medium text-slate-300">
              Inline Copy Editor · Auto-Generate Ideas Enabled
            </span>
            <div className="flex items-center gap-2">
              <label
                htmlFor={`idea-model-${run.id}`}
                className="text-[11px] text-slate-400 whitespace-nowrap"
              >
                Idea Model:
              </label>
              <select
                id={`idea-model-${run.id}`}
                value={ideaModelId}
                onChange={(e) => setIdeaModelId(e.target.value as IdeaModelOptionId)}
                className="rounded border border-slate-700 bg-[#111827] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                {IDEA_MODEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.speedNote})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">Title</label>
                <div className="flex items-center gap-1.5">
                  {titleInput.trim().length > 0 && (
                    <AiRewriteButton
                      compact
                      currentText={titleInput}
                      fieldLabel="Run Title"
                      context={`Topic: ${run.topicTitle}\nHook: ${hookInput}`}
                      engineId={run.engineId}
                      defaultModelId={ideaModelId}
                      onApply={(text) => setTitleInput(text)}
                      onStateUpdate={onStateUpdate}
                    />
                  )}
                  <FieldIdeaButton
                    fieldType="title"
                    label="Generate Titles"
                    currentValue={titleInput}
                    context={`Topic: ${run.topicTitle}\nHook: ${hookInput}\nBody: ${bodyInput.slice(0, 600)}`}
                    engineId={run.engineId}
                    modelOptionId={ideaModelId}
                    onModelChange={setIdeaModelId}
                    onApply={(text) => setTitleInput(text)}
                  />
                </div>
              </div>
              <input
                type="text"
                maxLength={200}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">
                  Opening Hook / CTA
                </label>
                <div className="flex items-center gap-1.5">
                  {hookInput.trim().length > 0 && (
                    <AiRewriteButton
                      compact
                      currentText={hookInput}
                      fieldLabel="Opening Hook / CTA"
                      context={`Topic: ${run.topicTitle}\nTitle: ${titleInput}`}
                      engineId={run.engineId}
                      defaultModelId={ideaModelId}
                      onApply={(text) => setHookInput(text)}
                      onStateUpdate={onStateUpdate}
                    />
                  )}
                  <FieldIdeaButton
                    fieldType="hook"
                    label="Generate Hooks"
                    currentValue={hookInput}
                    context={`Topic: ${run.topicTitle}\nTitle: ${titleInput}\nBody: ${bodyInput.slice(0, 600)}`}
                    engineId={run.engineId}
                    modelOptionId={ideaModelId}
                    onModelChange={setIdeaModelId}
                    onApply={(text) => setHookInput(text)}
                  />
                </div>
              </div>
              <input
                type="text"
                maxLength={500}
                value={hookInput}
                onChange={(e) => setHookInput(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <div className="flex flex-wrap items-center gap-2">
                <label className="font-medium">Script / Deliverable Body</label>
                {bodyInput.trim().length > 0 && (
                  <AiRewriteButton
                    compact
                    currentText={bodyInput}
                    fieldLabel="Script / Deliverable Body"
                    context={`Topic: ${run.topicTitle}\nTitle: ${titleInput}\nHook: ${hookInput}`}
                    engineId={run.engineId}
                    defaultModelId={ideaModelId}
                    onApply={(text) => setBodyInput(text)}
                    onStateUpdate={onStateUpdate}
                  />
                )}
                <FieldIdeaButton
                  fieldType="body"
                  label="Generate Fresh Body"
                  currentValue={bodyInput}
                  context={`Topic: ${run.topicTitle}\nTitle: ${titleInput}\nHook: ${hookInput}`}
                  engineId={run.engineId}
                  modelOptionId={ideaModelId}
                  onModelChange={setIdeaModelId}
                  onApply={(text) => setBodyInput(text)}
                />
              </div>
              <span className="font-mono tabular-nums">
                {wordCount} words · {bodyInput.length} chars
              </span>
            </div>
            <textarea
              rows={compact ? 5 : 6}
              maxLength={20000}
              value={bodyInput}
              onChange={(e) => setBodyInput(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-[#111827] p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>Save Revision v{revision + 1}</span>
            </button>
          </div>
        </form>
      )}

      {/* Pre-Delivery Validation Report */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-300">Pre-Delivery Validation Checks</span>
          <span className="font-mono text-[11px] tabular-nums">
            <span className={report.blockCount > 0 ? 'text-red-400 font-semibold' : 'text-slate-500'}>
              {report.blockCount} Block
            </span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span className={report.reviewCount > 0 ? 'text-amber-400' : 'text-slate-500'}>
              {report.reviewCount} Review
            </span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span className="text-emerald-400">{report.passCount} Pass</span>
          </span>
        </div>

        <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0A0E17]">
          {report.findings
            .filter((f) => (!compact ? true : f.severity !== 'pass'))
            .map((finding) => (
              <div
                key={finding.id}
                className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {finding.severity === 'block' ? (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  ) : finding.severity === 'review' ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200">
                      <span
                        className={`mr-2 font-mono text-[10px] uppercase ${
                          finding.severity === 'block'
                            ? 'text-red-400'
                            : finding.severity === 'review'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {finding.severity}
                      </span>
                      {finding.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{finding.detail}</p>
                  </div>
                </div>

                {finding.targetAction && finding.actionLabel && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleFindingAction(finding)}
                    className="rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    {finding.actionLabel}
                  </button>
                )}
              </div>
            ))}
          {compact && report.blockCount === 0 && report.reviewCount === 0 && (
            <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>All pre-delivery checks passed. Ready for export or publishing.</span>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Review Audit Trail */}
      {(run.reviewLog?.length ?? 0) > 0 && (
        <div className="border-t border-slate-800/80 pt-2">
          <button
            type="button"
            onClick={() => setShowLog((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-200"
          >
            <History className="h-3.5 w-3.5" />
            <span>Review Audit Log ({run.reviewLog?.length})</span>
            {showLog ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>

          {showLog && (
            <div className="mt-2 space-y-1.5 font-mono text-[11px] text-slate-400">
              {run.reviewLog?.slice(0, 8).map((entry, idx) => (
                <div
                  key={`${entry.timestamp}-${idx}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800/60 pb-1 last:border-0"
                >
                  <span className="text-slate-300">{entry.note}</span>
                  <span className="text-slate-500 tabular-nums">
                    {entry.timestamp.slice(0, 19).replace('T', ' ')} UTC
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
