import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { EngineId, PipelineRun, StudioConfig, StudioState } from '../types.ts';
import { getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import { resolveStudioEngine } from '../lib/engineRegistry.ts';
import {
  emptyTrashRunsApi,
  permanentlyDeleteRunApi,
  updateRunLifecycleApi,
  updateRunReviewStatusApi,
} from '../lib/api.ts';
import { PostRunVideoReviewPlayer } from './PostRunVideoReviewPlayer.tsx';
import { DownloadAssetsMenu } from './DownloadAssetsMenu.tsx';

interface VideoLibrarySectionProps {
  runs: PipelineRun[];
  config: StudioConfig;
  onPlayRunInSuite: (runId: string) => void;
  onOpenEngine: (engineId: EngineId) => void;
  onStateUpdate: (nextState: StudioState) => void;
}

type LibraryFilter = 'all' | 'video' | 'approved' | 'needs_review' | 'archived' | 'trash';

function isRunVideoCapable(run: PipelineRun): boolean {
  return (
    run.artifact.kind === 'satire-commentary' ||
    run.artifact.kind === 'vintage-comic'
  );
}

function getRunMeta(
  run: PipelineRun,
  config: StudioConfig
): {
  engineBadge: string;
  title: string;
  subtitle: string;
  isVideoCapable: boolean;
  durationLabel: string;
  bgPrimary: string;
  bgSecondary: string;
  accent: string;
  styleTag: string;
} {
  const art = run.artifact;
  const cd = art.creativeDirection;
  const eng = resolveStudioEngine(run.engineId, config);
  const engineBadge = `${eng.code} · ${eng.name}`;
  const bgPrimary = cd?.palette?.bgPrimary || '#090d16';
  const bgSecondary = cd?.palette?.bgSecondary || '#141e33';
  const accent = cd?.palette?.accentPrimary || eng.accentColor || '#10b981';
  const styleTag =
    cd?.aestheticLabel || (art.kind === 'vintage-comic' ? 'Vintage Halftone' : 'Kinetic Studio');

  if (art.kind === 'satire-commentary') {
    const winningDraft = art.drafts?.[art.winningDraftIndex] ?? art.drafts?.[0];
    const words =
      winningDraft?.wordCount ?? (winningDraft?.script?.split(/\s+/).filter(Boolean).length || 95);
    const estSec = Math.max(15, Math.round(words / 2.6));
    return {
      engineBadge,
      title: art.youtubeTitle || run.topicTitle,
      subtitle: winningDraft?.hook || art.angle || run.topicTitle,
      isVideoCapable: true,
      durationLabel: `0:${String(estSec).padStart(2, '0')} · 9:16`,
      bgPrimary,
      bgSecondary,
      accent,
      styleTag,
    };
  }

  if (art.kind === 'vintage-comic') {
    const words =
      art.wordCount || art.narrationScript?.split(/\s+/).filter(Boolean).length || 120;
    const estSec = Math.max(20, Math.round(words / 2.5));
    return {
      engineBadge,
      title: art.episodeTitle || art.youtubeTitle || run.topicTitle,
      subtitle:
        art.panels?.[0]?.narrationBanner ||
        art.panels?.[0]?.sceneDescription ||
        art.narrationScript?.slice(0, 120) ||
        run.topicTitle,
      isVideoCapable: true,
      durationLabel: `0:${String(estSec).padStart(2, '0')} · ${art.panels?.length ?? 6} panels`,
      bgPrimary: cd?.palette?.bgPrimary || '#14100b',
      bgSecondary: cd?.palette?.bgSecondary || '#241a10',
      accent: cd?.palette?.accentPrimary || eng.accentColor || '#f59e0b',
      styleTag,
    };
  }

  if (art.kind === 'trend-jacking') {
    return {
      engineBadge,
      title: run.topicTitle,
      subtitle: art.selectedPost || art.replyFunnelHook || art.spikeSummary,
      isVideoCapable: false,
      durationLabel: 'Social Thread',
      bgPrimary: '#0b1120',
      bgSecondary: '#162033',
      accent: eng.accentColor || '#38bdf8',
      styleTag: 'Trend-Jack Post',
    };
  }

  return {
    engineBadge,
    title: art.pageTitle || run.topicTitle,
    subtitle: art.metaDescription || art.introVerdict,
    isVideoCapable: false,
    durationLabel: `${art.products?.length ?? 0} products · SEO`,
    bgPrimary: '#0a1219',
    bgSecondary: '#12222d',
    accent: eng.accentColor || '#a855f7',
    styleTag: 'SEO Comparison',
  };
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatTrashCountdown(trashedAt?: string, trashExpiresAt?: string): string {
  const expMs = trashExpiresAt
    ? Date.parse(trashExpiresAt)
    : trashedAt
      ? Date.parse(trashedAt) + 3 * 24 * 60 * 60 * 1000
      : Date.now() + 3 * 24 * 60 * 60 * 1000;
  const diffMs = Math.max(0, expMs - Date.now());
  const totalHours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (totalHours <= 1) return 'Expires in <1h';
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) return `${days}d ${hours}h left`;
  return `${hours}h left`;
}

export const VideoLibrarySection: React.FC<VideoLibrarySectionProps> = ({
  runs,
  config,
  onPlayRunInSuite,
  onOpenEngine,
  onStateUpdate,
}) => {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [inlinePlayingRunId, setInlinePlayingRunId] = useState<string | null>(null);
  const [busyRunId, setBusyRunId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const inlineRun = useMemo(
    () => (inlinePlayingRunId ? runs.find((r) => r.id === inlinePlayingRunId && !r.trashedAt) ?? null : null),
    [inlinePlayingRunId, runs]
  );

  const counts = useMemo(() => {
    let activeAll = 0;
    let video = 0;
    let approved = 0;
    let inReview = 0;
    let archived = 0;
    let trash = 0;
    for (const run of runs) {
      if (run.trashedAt) {
        trash += 1;
        continue;
      }
      if (run.archivedAt) {
        archived += 1;
        continue;
      }
      activeAll += 1;
      if (isRunVideoCapable(run)) {
        video += 1;
      }
      const st = getEffectiveReviewStatus(run);
      if (st === 'approved' || st === 'locked') approved += 1;
      else inReview += 1;
    }
    return { all: activeAll, video, approved, needsReview: inReview, archived, trash };
  }, [runs]);

  const filteredRuns = useMemo(() => {
    return runs.filter((run) => {
      if (filter === 'trash') return Boolean(run.trashedAt);
      if (filter === 'archived') return Boolean(run.archivedAt) && !run.trashedAt;
      if (run.trashedAt || run.archivedAt) return false;
      if (filter === 'all') return true;
      if (filter === 'video') return isRunVideoCapable(run);
      const st = getEffectiveReviewStatus(run);
      if (filter === 'approved') return st === 'approved' || st === 'locked';
      return st !== 'approved' && st !== 'locked';
    });
  }, [runs, filter]);

  const handleQuickApprove = async (runId: string) => {
    setBusyRunId(runId);
    setActionError(null);
    try {
      const next = await updateRunReviewStatusApi(
        runId,
        'approved',
        'Quick-approved from Homepage Video Library'
      );
      onStateUpdate(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not approve project.');
    } finally {
      setBusyRunId(null);
    }
  };

  const handleLifecycle = async (
    runId: string,
    action: 'archive' | 'unarchive' | 'trash' | 'restore'
  ) => {
    setBusyRunId(runId);
    setActionError(null);
    setConfirmDeleteId(null);
    try {
      if (action === 'trash' && inlinePlayingRunId === runId) {
        setInlinePlayingRunId(null);
      }
      const next = await updateRunLifecycleApi(runId, action);
      onStateUpdate(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : `Could not ${action} project.`);
    } finally {
      setBusyRunId(null);
    }
  };

  const handlePermanentDelete = async (runId: string) => {
    if (confirmDeleteId !== runId) {
      setConfirmDeleteId(runId);
      return;
    }
    setBusyRunId(runId);
    setActionError(null);
    try {
      const next = await permanentlyDeleteRunApi(runId);
      setConfirmDeleteId(null);
      onStateUpdate(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not permanently delete project.');
    } finally {
      setBusyRunId(null);
    }
  };

  const handleEmptyTrash = async () => {
    if (!confirmEmptyTrash) {
      setConfirmEmptyTrash(true);
      return;
    }
    setEmptyingTrash(true);
    setActionError(null);
    try {
      const next = await emptyTrashRunsApi();
      setConfirmEmptyTrash(false);
      onStateUpdate(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not empty trash.');
    } finally {
      setEmptyingTrash(false);
    }
  };

  const tabs: Array<{ id: LibraryFilter; label: string; count: number; tone?: 'muted' | 'danger' }> = [
    { id: 'all', label: 'All Active', count: counts.all },
    { id: 'video', label: 'Video Ready', count: counts.video },
    { id: 'approved', label: 'Approved', count: counts.approved },
    { id: 'needs_review', label: 'Drafts / In Review', count: counts.needsReview },
    { id: 'archived', label: 'Archived', count: counts.archived, tone: 'muted' },
    { id: 'trash', label: 'Trash', count: counts.trash, tone: 'danger' },
  ];

  return (
    <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Film className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              Studio Production Shelf · {counts.all} Active
              {counts.archived > 0 ? ` · ${counts.archived} Archived` : ''}
              {counts.trash > 0 ? ` · ${counts.trash} in Trash` : ''}
            </span>
          </div>
          <h2 className="mt-1 text-lg font-semibold text-slate-100">
            Video &amp; Project Library
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenEngine('satire-commentary')}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Video Project</span>
          </button>
        </div>
      </div>

      {/* Filter Bar (Includes Archive & 3-Day Trash Tabs) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const active = filter === tab.id;
            const activeStyle =
              tab.tone === 'danger'
                ? 'border-red-500/60 bg-red-500/15 text-red-300'
                : tab.tone === 'muted'
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                  : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setConfirmDeleteId(null);
                  setConfirmEmptyTrash(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? activeStyle
                    : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {tab.id === 'archived' && <Archive className="h-3 w-3 opacity-80" />}
                {tab.id === 'trash' && <Trash2 className="h-3 w-3 opacity-80" />}
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] opacity-75 tabular-nums">{tab.count}</span>
              </button>
            );
          })}
        </div>

        {filter === 'trash' && counts.trash > 0 && (
          <div className="flex items-center gap-2">
            {confirmEmptyTrash && (
              <button
                type="button"
                onClick={() => setConfirmEmptyTrash(false)}
                className="text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={emptyingTrash}
              onClick={() => void handleEmptyTrash()}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-500/50 bg-red-950/40 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3 w-3" />
              <span>
                {emptyingTrash
                  ? 'Emptying...'
                  : confirmEmptyTrash
                    ? 'Confirm Empty Trash'
                    : 'Empty Trash'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 3-Day Trash Retention Policy Notice */}
      {filter === 'trash' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-950/20 px-3.5 py-2 text-xs text-red-200/90">
          <span>
            Items in Trash are retained for <strong className="text-red-100">3 days (72 hours)</strong>{' '}
            so you can restore accidental deletes before automatic permanent removal.
          </span>
        </div>
      )}

      {/* Direct Inline Video Playback Stage (Play directly inside Homepage Library) */}
      {inlineRun && (
        <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-[#0A0E17] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="font-mono text-[11px] font-semibold text-emerald-400">
              DIRECT LIBRARY PLAYBACK · {resolveStudioEngine(inlineRun.engineId, config).shortLabel}
            </span>
            <div className="flex items-center gap-2">
              <DownloadAssetsMenu
                run={inlineRun}
                config={config}
                compact
                onError={(msg) => setActionError(msg)}
              />
              <button
                type="button"
                onClick={() => setInlinePlayingRunId(null)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
              >
                <X className="h-3 w-3" />
                <span>Close Player</span>
              </button>
            </div>
          </div>
          <PostRunVideoReviewPlayer
            run={inlineRun}
            onStateUpdate={onStateUpdate}
            onGoBackToStart={() => {
              setInlinePlayingRunId(null);
              onOpenEngine(inlineRun.engineId);
            }}
            onOpenPlaybackSuite={() => onPlayRunInSuite(inlineRun.id)}
            onJumpToTrace={() => onOpenEngine(inlineRun.engineId)}
          />
        </div>
      )}

      {actionError && <p className="text-xs text-red-400">{actionError}</p>}

      {/* Project Grid or Empty State */}
      {filteredRuns.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-800 bg-[#0A0E17] p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-200">
            {filter === 'trash'
              ? 'Trash is empty'
              : filter === 'archived'
                ? 'No archived projects yet'
                : runs.length === 0
                  ? 'Your video library is empty — let’s produce your first video'
                  : 'No projects match this filter yet'}
          </p>
          <p className="mx-auto max-w-md text-xs text-slate-400">
            {filter === 'trash'
              ? 'Deleted projects stay here for 3 days so you can restore them anytime.'
              : filter === 'archived'
                ? 'Archive finished or older runs to keep your active production shelf tidy without deleting them.'
                : 'Launch Engine 01 (Satire), Engine 02 (Vintage Comic), or Engine 05 (MUSIC) to generate a full script, storyboard, and playable video right here.'}
          </p>
          {filter !== 'trash' && filter !== 'archived' && (
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenEngine('satire-commentary')}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Create Satire Video</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenEngine('music-electronic-gear')}
                className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
              >
                <span>Create 05. MUSIC Video</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredRuns.slice(0, 9).map((run) => {
            const meta = getRunMeta(run, config);
            const isPlayingNow = inlinePlayingRunId === run.id;
            const isBusy = busyRunId === run.id;
            const isTrashed = Boolean(run.trashedAt);
            const isArchived = Boolean(run.archivedAt);
            const reviewStatus = getEffectiveReviewStatus(run);
            const isApproved = reviewStatus === 'approved' || reviewStatus === 'locked';
            const statusText = isTrashed
              ? formatTrashCountdown(run.trashedAt, run.trashExpiresAt)
              : isArchived
                ? 'Archived'
                : reviewStatus === 'locked'
                  ? 'Locked for Delivery'
                  : reviewStatus === 'approved'
                    ? 'Approved'
                    : reviewStatus === 'needs_review'
                      ? 'Needs Review'
                      : 'Draft';
            const statusColor = isTrashed
              ? 'text-red-400'
              : isArchived
                ? 'text-amber-300'
                : reviewStatus === 'locked' || reviewStatus === 'approved'
                  ? 'text-emerald-400'
                  : reviewStatus === 'needs_review'
                    ? 'text-amber-400'
                    : 'text-slate-400';

            return (
              <article
                key={run.id}
                className={`group relative flex flex-col justify-between rounded-lg border bg-[#0A0E17] transition-colors ${
                  isPlayingNow
                    ? 'border-emerald-500/80 ring-1 ring-emerald-500/30'
                    : isTrashed
                      ? 'border-red-900/60 opacity-90'
                      : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                <div>
                  {/* Stylized 16:9 Video Poster Thumbnail — Direct Inline Playback on Click */}
                  <button
                    type="button"
                    disabled={isTrashed}
                    onClick={() => {
                      if (isTrashed) return;
                      if (meta.isVideoCapable) {
                        setInlinePlayingRunId(isPlayingNow ? null : run.id);
                      } else {
                        onOpenEngine(run.engineId);
                      }
                    }}
                    className="relative block aspect-video w-full overflow-hidden rounded-t-lg border-b border-slate-800 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-default"
                    style={{
                      background: `linear-gradient(135deg, ${meta.bgPrimary} 0%, ${meta.bgSecondary} 100%)`,
                    }}
                  >
                    {/* Subtle halftone grid overlay */}
                    <div
                      className="pointer-events-none absolute inset-0 opacity-20"
                      style={{
                        backgroundImage: `radial-gradient(${meta.accent} 1px, transparent 1px)`,
                        backgroundSize: '14px 14px',
                      }}
                    />

                    {/* Left accent bar */}
                    <div
                      className="absolute left-0 top-0 h-full w-1"
                      style={{ backgroundColor: isTrashed ? '#ef4444' : meta.accent }}
                    />

                    {/* Top metadata strip inside poster */}
                    <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 pt-3 text-[10px] font-mono text-slate-300">
                      <span className="truncate opacity-90">{meta.engineBadge}</span>
                      <span className="whitespace-nowrap shrink-0 rounded bg-black/55 px-1.5 py-0.5 text-slate-200 tabular-nums">
                        {meta.durationLabel}
                      </span>
                    </div>

                    {/* Center visual headline + Play affordance */}
                    <div className="relative z-10 flex h-[calc(100%-56px)] flex-col justify-between px-3.5 py-2.5">
                      <p className="line-clamp-2 text-sm font-bold leading-snug text-white drop-shadow">
                        {meta.title}
                      </p>

                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[10px] text-slate-300/90">
                          {meta.styleTag}
                        </span>
                        {!isTrashed && (
                          <span
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-white transition-transform group-hover:scale-105 whitespace-nowrap shrink-0"
                            style={{ backgroundColor: `${meta.accent}dd` }}
                          >
                            <Play className="h-3 w-3 fill-current" />
                            <span>
                              {meta.isVideoCapable
                                ? isPlayingNow
                                  ? 'Playing'
                                  : 'Play Here'
                                : 'Open'}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {/* Card Details */}
                  <div className="p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <span className={statusColor}>{statusText}</span>
                      <span className="text-slate-400">
                        Critic{' '}
                        <strong className="text-slate-200">{run.finalScore}/10</strong>
                        {run.createdAt ? ` · ${formatShortDate(run.createdAt)}` : ''}
                      </span>
                    </div>

                    <p className="line-clamp-2 text-xs leading-relaxed text-slate-400">
                      {meta.subtitle}
                    </p>
                  </div>
                </div>

                {/* Action Footer (Download Assets + Archive + 3-Day Trash / Restore) */}
                {isTrashed ? (
                  <div className="flex items-center justify-between gap-2 border-t border-red-900/40 px-3.5 py-2.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleLifecycle(run.id, 'restore')}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3 w-3" />
                      )}
                      <span>Restore</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePermanentDelete(run.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-950/30 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{confirmDeleteId === run.id ? 'Confirm Delete' : 'Delete Forever'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-1.5 border-t border-slate-800/80 px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      {meta.isVideoCapable && (
                        <button
                          type="button"
                          onClick={() => setInlinePlayingRunId(isPlayingNow ? null : run.id)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            isPlayingNow
                              ? 'border-emerald-500 bg-emerald-600 text-white'
                              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          }`}
                        >
                          <Play className="h-3 w-3" />
                          <span>{isPlayingNow ? 'Close' : 'Play'}</span>
                        </button>
                      )}

                      {!isApproved && !isArchived && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleQuickApprove(run.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                          )}
                          <span>Approve</span>
                        </button>
                      )}

                      <DownloadAssetsMenu
                        run={run}
                        config={config}
                        compact
                        align="left"
                        onError={(msg) => setActionError(msg)}
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          meta.isVideoCapable
                            ? onPlayRunInSuite(run.id)
                            : onOpenEngine(run.engineId)
                        }
                        title={meta.isVideoCapable ? 'Open in Playback Suite' : 'Open in Studio'}
                        className="rounded-md border border-slate-800 bg-[#111827] p-1.5 text-slate-400 hover:border-slate-600 hover:text-slate-100 transition-colors shrink-0"
                        aria-label="Open project in studio"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleLifecycle(run.id, isArchived ? 'unarchive' : 'archive')
                        }
                        title={isArchived ? 'Restore from Archive' : 'Archive project'}
                        className="rounded-md border border-slate-800 bg-[#111827] p-1.5 text-slate-400 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50 transition-colors shrink-0"
                        aria-label={isArchived ? 'Unarchive project' : 'Archive project'}
                      >
                        {isArchived ? (
                          <ArchiveRestore className="h-3 w-3" />
                        ) : (
                          <Archive className="h-3 w-3" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleLifecycle(run.id, 'trash')}
                        title="Delete draft (moves to Trash with 3-day recovery)"
                        className="inline-flex items-center gap-1 rounded-md border border-red-500/35 bg-red-950/20 px-2 py-1 text-[11px] font-medium text-red-300 hover:border-red-500/60 hover:bg-red-950/40 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        aria-label="Delete draft"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {filteredRuns.length > 9 && (
        <div className="flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            <span>Showing latest 9 of {filteredRuns.length} projects</span>
          </span>
          <button
            type="button"
            onClick={() => onPlayRunInSuite(filteredRuns[0].id)}
            className="font-medium text-emerald-400 hover:text-emerald-300"
          >
            Open Full Playback Suite →
          </button>
        </div>
      )}
    </section>
  );
};
