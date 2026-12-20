import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  Clock,
  DollarSign,
  ExternalLink,
  Film,
  GitCompare,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react';
import type { PipelineRun, ReviewStatus, StudioState } from '../types.ts';
import {
  cancelPublishJobApi,
  checkRunCachedMediaApi,
  enqueuePublishJobApi,
  fetchAnalyticsCalibrationApi,
  fetchPublishQueueApi,
  processPublishQueueApi,
  runAnalyticsTuneApi,
  updateRunLifecycleApi,
  updateRunReviewStatusApi,
  type AnalyticsCalibrationResponseDto,
  type PublishQueueJobDto,
  type RunCachedMediaDto,
  type UploadPostQuotaDto,
} from '../lib/api.ts';
import {
  evaluatePreDeliveryReport,
  extractEditableFields,
  getEffectiveReviewStatus,
} from '../lib/deliveryValidation.ts';
import {
  computeLineDiff,
  extractRunRevisionPair,
  summarizeDiffStats,
} from '../lib/revisionDiff.ts';
import { TreasuryLedgerTab } from './TreasuryLedgerTab.tsx';

interface ReviewPublishQueuePanelProps {
  state: StudioState;
  onStateUpdate: (next: StudioState) => void;
  onOpenPlaybackRun: (runId: string) => void;
  onOpenSocialGates: () => void;
}

type QueueTab = 'review' | 'publish-queue' | 'calibration' | 'treasury';
type StatusFilter = 'all' | ReviewStatus;

export const ReviewPublishQueuePanel: React.FC<ReviewPublishQueuePanelProps> = ({
  state,
  onStateUpdate,
  onOpenPlaybackRun,
  onOpenSocialGates,
}) => {
  const [activeTab, setActiveTab] = useState<QueueTab>('review');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('needs_review');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectedRunId, setInspectedRunId] = useState<string | null>(null);
  const [cachedMedia, setCachedMedia] = useState<RunCachedMediaDto | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Publish queue state
  const [jobs, setJobs] = useState<PublishQueueJobDto[]>([]);
  const [quota, setQuota] = useState<UploadPostQuotaDto | null>(null);
  const [loadingQueue, setLoadingQueue] = useState(false);

  // Calibration state
  const [calibration, setCalibration] = useState<AnalyticsCalibrationResponseDto | null>(null);
  const [loadingCalibration, setLoadingCalibration] = useState(false);

  const activeRuns = useMemo(
    () => state.runs.filter((r) => !r.archivedAt && !r.trashedAt),
    [state.runs]
  );

  const filteredRuns = useMemo(() => {
    if (statusFilter === 'all') return activeRuns;
    return activeRuns.filter((r) => getEffectiveReviewStatus(r) === statusFilter);
  }, [activeRuns, statusFilter]);

  const inspectedRun: PipelineRun | null = useMemo(() => {
    if (inspectedRunId) {
      return activeRuns.find((r) => r.id === inspectedRunId) ?? filteredRuns[0] ?? null;
    }
    return filteredRuns[0] ?? null;
  }, [activeRuns, filteredRuns, inspectedRunId]);

  const loadQueue = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const res = await fetchPublishQueueApi();
      setJobs(res.jobs);
      setQuota(res.uploadPostQuota ?? null);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not load publish queue.',
      });
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  const loadCalibration = useCallback(async () => {
    setLoadingCalibration(true);
    try {
      const res = await fetchAnalyticsCalibrationApi(50);
      setCalibration(res);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not load Critic calibration.',
      });
    } finally {
      setLoadingCalibration(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (activeTab === 'calibration' && !calibration) {
      void loadCalibration();
    }
  }, [activeTab, calibration, loadCalibration]);

  useEffect(() => {
    let cancelled = false;
    if (!inspectedRun) {
      setCachedMedia(null);
      return;
    }
    checkRunCachedMediaApi(inspectedRun.id)
      .then((res) => {
        if (!cancelled) setCachedMedia(res);
      })
      .catch(() => {
        if (!cancelled) setCachedMedia({ cached: false });
      });
    return () => {
      cancelled = true;
    };
  }, [inspectedRun]);

  const toggleSelect = (runId: string) => {
    setSelectedIds((prev) =>
      prev.includes(runId) ? prev.filter((id) => id !== runId) : [...prev, runId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredRuns.length && filteredRuns.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredRuns.map((r) => r.id));
    }
  };

  const handleBatchApprove = async () => {
    if (selectedIds.length === 0) return;
    setBusyAction('batch-approve');
    setNotice(null);
    try {
      let latestState: StudioState | null = null;
      for (const id of selectedIds) {
        latestState = await updateRunReviewStatusApi(
          id,
          'approved',
          'Batch approved in Review & Publish Queue.'
        );
      }
      if (latestState) onStateUpdate(latestState);
      setNotice({
        kind: 'ok',
        text: `Approved ${selectedIds.length} run${selectedIds.length > 1 ? 's' : ''}.`,
      });
      setSelectedIds([]);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Batch approve failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBatchReject = async () => {
    if (selectedIds.length === 0) return;
    setBusyAction('batch-reject');
    setNotice(null);
    try {
      let latestState: StudioState | null = null;
      for (const id of selectedIds) {
        latestState = await updateRunLifecycleApi(id, 'archive');
      }
      if (latestState) onStateUpdate(latestState);
      setNotice({
        kind: 'ok',
        text: `Archived ${selectedIds.length} rejected run${selectedIds.length > 1 ? 's' : ''}.`,
      });
      setSelectedIds([]);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Batch archive failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnqueueRun = async (run: PipelineRun, dispatchNow = false) => {
    setBusyAction(`enqueue-${run.id}`);
    setNotice(null);
    try {
      const res = await enqueuePublishJobApi({
        runId: run.id,
        dispatchNow,
      });
      if (res.uploadPostQuota) setQuota(res.uploadPostQuota);
      await loadQueue();
      setNotice({
        kind: 'ok',
        text: res.deduplicated
          ? `Already queued (${res.job.status}) — idempotency guard prevented duplicate post.`
          : `Enqueued "${run.topicTitle.slice(0, 48)}" (${res.job.status}) via ${res.job.gateId}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to enqueue run.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleProcessQueue = async () => {
    setBusyAction('process-queue');
    setNotice(null);
    try {
      const res = await processPublishQueueApi();
      setJobs(res.jobs);
      if (res.uploadPostQuota) setQuota(res.uploadPostQuota);
      setNotice({
        kind: 'ok',
        text: `Processed ${res.processed.length} due publish job${res.processed.length === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to process queue.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setBusyAction(`cancel-${jobId}`);
    setNotice(null);
    try {
      const res = await cancelPublishJobApi(jobId);
      setJobs(res.jobs);
      setNotice({ kind: 'ok', text: `Canceled job ${jobId}.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Cancel failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunTuner = async (dryRun: boolean, syncLive: boolean) => {
    setBusyAction(dryRun ? 'tune-dry' : 'tune-live');
    setNotice(null);
    try {
      const res = await runAnalyticsTuneApi({ dryRun, syncLive });
      await loadCalibration();
      setNotice({
        kind: 'ok',
        text: `${dryRun ? 'Dry-run' : 'Live'} tune complete: evaluated ${res.result.evaluatedRunCount} runs, promoted ${res.result.promotedWinners.length} winners, logged ${res.result.addedLessons.length} lessons (synced ${res.syncedPostCount} live posts).`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Analytics tuner failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const diffPreview = useMemo(() => {
    if (!inspectedRun) return null;
    const pair = extractRunRevisionPair(inspectedRun);
    const lines = computeLineDiff(pair.beforeText, pair.afterText);
    const stats = summarizeDiffStats(lines);
    return { pair, lines, stats };
  }, [inspectedRun]);

  const inspectedReport = useMemo(() => {
    if (!inspectedRun) return null;
    return evaluatePreDeliveryReport({
      run: inspectedRun,
      config: state.config,
      socialGates: state.socialGates,
      history: state.history,
      requireConnectedGate: true,
    });
  }, [inspectedRun, state.config, state.socialGates, state.history]);

  const queuedCount = jobs.filter((j) => j.status === 'queued' || j.status === 'dispatching').length;
  const needsReviewCount = activeRuns.filter(
    (r) => getEffectiveReviewStatus(r) === 'needs_review'
  ).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-5 py-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-emerald-400" />
            <h1 className="text-base font-bold text-slate-100">
              Unified Review, Publish Queue &amp; Calibration
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Daily creator flow: <span className="text-slate-200">Review &amp; Diff</span> →{' '}
            <span className="text-slate-200">Verify Cached MP4</span> →{' '}
            <span className="text-slate-200">Upload-Post Queue</span> →{' '}
            <span className="text-slate-200">Critic Calibration</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {state.config.killSwitchActive && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/40 px-2.5 py-1 text-xs font-semibold text-red-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              Kill-Switch Active (Queue Frozen)
            </span>
          )}
          <button
            type="button"
            onClick={onOpenSocialGates}
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
          >
            Social &amp; Upload-Post Gates
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('review')}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'review'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
          }`}
        >
          <GitCompare className="h-3.5 w-3.5" />
          <span>Review &amp; Diff Queue ({needsReviewCount})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('publish-queue');
            void loadQueue();
          }}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'publish-queue'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
          }`}
        >
          <Send className="h-3.5 w-3.5" />
          <span>Upload-Post &amp; CMS Queue ({queuedCount} active)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('calibration')}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'calibration'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" />
          <span>Critic Calibration &amp; Self-Tuner</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('treasury')}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'treasury'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
          }`}
        >
          <DollarSign className="h-3.5 w-3.5" />
          <span>Treasury &amp; Guarded Growth</span>
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-red-500/40 bg-red-950/30 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* TAB 1: REVIEW & DIFF QUEUE */}
      {activeTab === 'review' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Left Column: Batch Selection List */}
          <div className="xl:col-span-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#111827] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['needs_review', 'approved', 'locked', 'draft', 'all'] as StatusFilter[]).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setStatusFilter(st);
                        setSelectedIds([]);
                      }}
                      className={`rounded px-2 py-1 text-[11px] font-medium ${
                        statusFilter === st
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {st.replace('_', ' ')}
                    </button>
                  )
                )}
              </div>

              <button
                type="button"
                onClick={toggleSelectAll}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
              >
                {selectedIds.length === filteredRuns.length && filteredRuns.length > 0 ? (
                  <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                <span>Select all</span>
              </button>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-2">
                <span className="text-xs font-medium text-emerald-200">
                  {selectedIds.length} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleBatchApprove()}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Batch Approve</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleBatchReject()}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                  >
                    <Archive className="h-3 w-3" />
                    <span>Batch Archive</span>
                  </button>
                </div>
              </div>
            )}

            <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
              {filteredRuns.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 bg-[#111827]/60 p-8 text-center text-xs text-slate-400">
                  No runs in <span className="font-mono text-slate-300">{statusFilter}</span>.
                </div>
              ) : (
                filteredRuns.map((run) => {
                  const eff = getEffectiveReviewStatus(run);
                  const isChecked = selectedIds.includes(run.id);
                  const isInspected = inspectedRun?.id === run.id;
                  const fields = extractEditableFields(run);
                  return (
                    <div
                      key={run.id}
                      className={`flex items-start gap-2.5 rounded-lg border p-3 transition-colors ${
                        isInspected
                          ? 'border-emerald-500/50 bg-emerald-950/15'
                          : 'border-slate-800 bg-[#111827] hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSelect(run.id)}
                        className="mt-0.5 text-slate-400 hover:text-emerald-400"
                        aria-label={`Select ${run.topicTitle}`}
                      >
                        {isChecked ? (
                          <CheckSquare className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setInspectedRunId(run.id)}
                        className="min-w-0 flex-1 text-left space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-100">
                            {fields.title || run.topicTitle}
                          </span>
                          <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {run.finalScore}/10
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span className="font-mono">{run.engineId}</span>
                          <span>·</span>
                          <span className="capitalize">{eff.replace('_', ' ')}</span>
                          <span>·</span>
                          <span>{fields.wordCount} words</span>
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Side-by-Side Diff + Cached MP4 + Enqueue */}
          <div className="xl:col-span-7 space-y-4">
            {!inspectedRun || !diffPreview ? (
              <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
                Select a run on the left to inspect script revisions, cached MP4, and pre-delivery gates.
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-100">
                        {inspectedRun.topicTitle}
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        {inspectedRun.engineId} · Rev {inspectedRun.revision ?? 1} · Critic{' '}
                        {inspectedRun.finalScore}/10 · Status:{' '}
                        <span className="font-semibold text-slate-200">
                          {getEffectiveReviewStatus(inspectedRun).replace('_', ' ')}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenPlaybackRun(inspectedRun.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
                      >
                        <Film className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Open in Playback Suite</span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          busyAction !== null ||
                          state.config.killSwitchActive ||
                          !inspectedReport?.canPublish
                        }
                        onClick={() => void handleEnqueueRun(inspectedRun, false)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
                        title={
                          inspectedReport?.canPublish
                            ? 'Enqueue via Upload-Post / connected gate'
                            : 'Approve run and connect a publishing gate first'
                        }
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Enqueue Publish Job</span>
                      </button>
                    </div>
                  </div>

                  {/* Pre-Delivery Gate Pill Strip */}
                  {inspectedReport && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`rounded px-2 py-0.5 font-semibold ${
                          inspectedReport.canPublish
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {inspectedReport.canPublish
                          ? 'Pre-Delivery Gate: READY'
                          : 'Pre-Delivery Gate: BLOCKED'}
                      </span>
                      {inspectedReport.findings
                        .filter((f) => f.severity === 'block')
                        .slice(0, 3)
                        .map((f, idx) => (
                          <span
                            key={idx}
                            className="rounded border border-red-500/30 bg-red-950/30 px-2 py-0.5 text-red-200"
                          >
                            {f.title}
                          </span>
                        ))}
                    </div>
                  )}
                </div>

                {/* Cached Media Vault MP4 Preview */}
                {cachedMedia?.cached && cachedMedia.mp4Url && (
                  <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">
                        Cached Media Vault MP4 ({cachedMedia.aspect ?? '9:16'})
                      </span>
                      {cachedMedia.renderedAt && (
                        <span className="font-mono text-[10px] text-slate-400">
                          Rendered {new Date(cachedMedia.renderedAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <video
                      controls
                      preload="metadata"
                      poster={cachedMedia.thumbUrl}
                      src={cachedMedia.mp4Url}
                      className="max-h-[300px] w-full rounded-lg border border-slate-800 bg-black object-contain"
                    />
                  </div>
                )}

                {/* Side-by-Side / Unified Revision Diff */}
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <GitCompare className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-xs font-semibold text-slate-100">
                        Script Revision Diff
                      </h3>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-emerald-400">+{diffPreview.stats.added}</span>
                      <span className="text-red-400">-{diffPreview.stats.removed}</span>
                      <span className="text-slate-400">={diffPreview.stats.unchanged}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                    <div className="rounded bg-slate-900/80 px-2.5 py-1.5">
                      Before: <span className="text-slate-200">{diffPreview.pair.beforeLabel}</span>
                    </div>
                    <div className="rounded bg-slate-900/80 px-2.5 py-1.5">
                      After: <span className="text-slate-200">{diffPreview.pair.afterLabel}</span>
                    </div>
                  </div>

                  <div className="max-h-[280px] overflow-y-auto rounded-lg border border-slate-800 bg-[#0A0E17] p-2.5 font-mono text-[11px] leading-relaxed">
                    {diffPreview.lines.length === 0 ? (
                      <p className="text-slate-500">No script text available for diff.</p>
                    ) : (
                      diffPreview.lines.map((line, i) => (
                        <div
                          key={i}
                          className={`rounded px-2 py-0.5 ${
                            line.kind === 'added'
                              ? 'bg-emerald-500/15 text-emerald-200'
                              : line.kind === 'removed'
                                ? 'bg-red-500/15 text-red-200 line-through'
                                : 'text-slate-300'
                          }`}
                        >
                          <span className="mr-2 inline-block w-3 select-none opacity-60">
                            {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                          </span>
                          {line.text}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LIVE PUBLISH QUEUE */}
      {activeTab === 'publish-queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-100">
                Upload-Post Free-Tier Monthly Quota
              </div>
              {quota ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <div className="h-2 w-44 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full ${
                          quota.warning ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((quota.usedThisMonth / Math.max(1, quota.freeLimit)) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="font-mono text-[11px] text-slate-300">
                      {quota.usedThisMonth} / {quota.freeLimit} dispatches ({quota.remaining} left this month)
                    </span>
                  </div>
                  {quota.warning && (
                    <p className="text-[11px] text-amber-300">{quota.warning}</p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">Quota loads with publish queue.</p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingQueue}
                onClick={() => void loadQueue()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null || state.config.killSwitchActive}
                onClick={() => void handleProcessQueue()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Process Due Jobs</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            {jobs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Publish queue is empty. Approve a run and click <strong>Enqueue Publish Job</strong>.
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            job.status === 'published'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : job.status === 'failed'
                                ? 'bg-red-500/20 text-red-300'
                                : job.status === 'canceled'
                                  ? 'bg-slate-800 text-slate-400'
                                  : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {job.status}
                        </span>
                        <span className="font-mono text-slate-200">{job.gateId}</span>
                        {job.platforms && job.platforms.length > 0 && (
                          <span className="text-slate-400">
                            → {job.platforms.join(', ')}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-slate-500">
                          run: {job.runId}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                        <span>
                          Attempts: {job.attempts}/{job.maxAttempts}
                        </span>
                        {job.requestId && (
                          <span className="font-mono text-slate-300">
                            req: {job.requestId}
                          </span>
                        )}
                        {job.lastError && (
                          <span className="text-red-300">{job.lastError}</span>
                        )}
                        {job.statusMessage && !job.lastError && (
                          <span className="text-slate-300">{job.statusMessage}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {job.externalUrl && (
                        <a
                          href={job.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-emerald-300 hover:border-emerald-500/50"
                        >
                          <span>Live Post</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {job.status === 'queued' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleCancelJob(job.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-red-500/50 hover:text-red-300"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CRITIC CALIBRATION & SELF-TUNER */}
      {activeTab === 'calibration' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                Performance vs. Critic Score Calibration
              </h2>
              <p className="text-[11px] text-slate-400">
                Measures whether Critic 8–10 scores predict real Upload-Post &amp; YouTube retention.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleRunTuner(true, false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-50"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Dry-Run Tuner</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleRunTuner(false, true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busyAction === 'tune-live' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Sync Live &amp; Tune Winners</span>
              </button>
            </div>
          </div>

          {loadingCalibration && !calibration ? (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
              <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-emerald-400" />
              Loading Critic calibration report…
            </div>
          ) : calibration ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
                  <div className="text-[11px] text-slate-400">Evaluated Runs</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-100">
                    {calibration.evaluatedRunCount}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
                  <div className="text-[11px] text-slate-400">Pearson Correlation (r)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                    {calibration.calibration.pearsonR !== null
                      ? calibration.calibration.pearsonR.toFixed(3)
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
                  <div className="text-[11px] text-slate-400">Critic ≥8 Hit Rate</div>
                  <div className="mt-1 font-mono text-lg font-bold text-sky-300">
                    {calibration.calibration.hitRatePct !== null
                      ? `${calibration.calibration.hitRatePct}%`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
                  <div className="text-[11px] text-slate-400">Memory (Winners / Lessons)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-100">
                    {calibration.winnerCount} / {calibration.lessonCount}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3 text-xs text-slate-200">
                <strong className="text-emerald-300">Verdict:</strong>{' '}
                {calibration.calibration.verdict}
              </div>

              {calibration.calibration.buckets.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#0D121D] text-[11px] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Critic Bucket</th>
                        <th className="px-4 py-2.5">Runs</th>
                        <th className="px-4 py-2.5">Avg Perf Score</th>
                        <th className="px-4 py-2.5">Avg Views</th>
                        <th className="px-4 py-2.5">Avg Engagement</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 font-mono">
                      {calibration.calibration.buckets.map((b) => (
                        <tr key={b.scoreBucket}>
                          <td className="px-4 py-2.5 font-semibold text-slate-200">
                            {b.scoreBucket}/10
                          </td>
                          <td className="px-4 py-2.5 text-slate-300">{b.runCount}</td>
                          <td className="px-4 py-2.5 text-emerald-300">
                            {b.avgPerformanceScore}/100
                          </td>
                          <td className="px-4 py-2.5 text-slate-200">
                            {b.avgViews.toLocaleString('en-US')}
                          </td>
                          <td className="px-4 py-2.5 text-sky-300">{b.avgEngagementPct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* TAB 4: REALIZED TREASURY LEDGER & GUARDED GROWTH */}
      {activeTab === 'treasury' && (
        <TreasuryLedgerTab
          killSwitchActive={state.config.killSwitchActive}
          onStateUpdate={onStateUpdate}
        />
      )}
    </div>
  );
};
