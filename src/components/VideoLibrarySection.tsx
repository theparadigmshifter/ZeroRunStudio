import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Loader2,
  Play,
  Plus,
  Sparkles,
} from 'lucide-react';
import type { EngineId, PipelineRun, StudioState } from '../types.ts';
import { getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import { updateRunReviewStatusApi } from '../lib/api.ts';

interface VideoLibrarySectionProps {
  runs: PipelineRun[];
  onPlayRun: (runId: string) => void;
  onOpenEngine: (engineId: EngineId) => void;
  onStateUpdate: (nextState: StudioState) => void;
}

type LibraryFilter = 'all' | 'video' | 'approved' | 'needs_review' | 'draft';

const ENGINE_LABELS: Record<EngineId, string> = {
  'satire-commentary': '01 · Satire Video',
  'vintage-comic': '02 · Vintage Comic',
  'trend-jacking': '03 · Trend-Jack',
  'seo-directory': '04 · SEO Directory',
};

function getRunMeta(run: PipelineRun): {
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
  const bgPrimary = cd?.palette?.bgPrimary || '#090d16';
  const bgSecondary = cd?.palette?.bgSecondary || '#141e33';
  const accent = cd?.palette?.accentPrimary || '#10b981';
  const styleTag =
    cd?.aestheticLabel || (art.kind === 'vintage-comic' ? 'Vintage Halftone' : 'Kinetic Studio');

  if (art.kind === 'satire-commentary') {
    const winningDraft = art.drafts?.[art.winningDraftIndex] ?? art.drafts?.[0];
    const words =
      winningDraft?.wordCount ?? (winningDraft?.script?.split(/\s+/).filter(Boolean).length || 95);
    const estSec = Math.max(15, Math.round(words / 2.6));
    return {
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
      accent: cd?.palette?.accentPrimary || '#f59e0b',
      styleTag,
    };
  }

  if (art.kind === 'trend-jacking') {
    return {
      title: run.topicTitle,
      subtitle: art.selectedPost || art.replyFunnelHook || art.spikeSummary,
      isVideoCapable: false,
      durationLabel: 'Social Thread',
      bgPrimary: '#0b1120',
      bgSecondary: '#162033',
      accent: '#38bdf8',
      styleTag: 'Trend-Jack Post',
    };
  }

  return {
    title: art.pageTitle || run.topicTitle,
    subtitle: art.metaDescription || art.introVerdict,
    isVideoCapable: false,
    durationLabel: `${art.products?.length ?? 0} products · SEO`,
    bgPrimary: '#0a1219',
    bgSecondary: '#12222d',
    accent: '#a855f7',
    styleTag: 'SEO Comparison',
  };
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const VideoLibrarySection: React.FC<VideoLibrarySectionProps> = ({
  runs,
  onPlayRun,
  onOpenEngine,
  onStateUpdate,
}) => {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const counts = useMemo(() => {
    let video = 0;
    let approved = 0;
    let needsReview = 0;
    let draft = 0;
    for (const run of runs) {
      if (run.engineId === 'satire-commentary' || run.engineId === 'vintage-comic') {
        video += 1;
      }
      const st = getEffectiveReviewStatus(run);
      if (st === 'approved' || st === 'locked') approved += 1;
      else if (st === 'needs_review') needsReview += 1;
      else draft += 1;
    }
    return { all: runs.length, video, approved, needsReview, draft };
  }, [runs]);

  const filteredRuns = useMemo(() => {
    return runs.filter((run) => {
      if (filter === 'all') return true;
      if (filter === 'video') {
        return run.engineId === 'satire-commentary' || run.engineId === 'vintage-comic';
      }
      const st = getEffectiveReviewStatus(run);
      if (filter === 'approved') return st === 'approved' || st === 'locked';
      if (filter === 'needs_review') return st === 'needs_review';
      return st === 'draft';
    });
  }, [runs, filter]);

  const handleQuickApprove = async (runId: string) => {
    setApprovingId(runId);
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
      setApprovingId(null);
    }
  };

  const tabs: Array<{ id: LibraryFilter; label: string; count: number }> = [
    { id: 'all', label: 'All Projects', count: counts.all },
    { id: 'video', label: 'Video Ready', count: counts.video },
    { id: 'approved', label: 'Approved', count: counts.approved },
    { id: 'needs_review', label: 'Needs Review', count: counts.needsReview },
    { id: 'draft', label: 'Draft', count: counts.draft },
  ];

  return (
    <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Film className="h-3.5 w-3.5 text-emerald-400" />
            <span>Studio Production Shelf · {runs.length} Projects Built</span>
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

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 pb-3">
        {tabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {actionError && <p className="text-xs text-red-400">{actionError}</p>}

      {/* Project Grid or Empty State */}
      {filteredRuns.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-800 bg-[#0A0E17] p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-200">
            {runs.length === 0
              ? 'Your video library is empty — let’s produce your first video'
              : 'No projects match this filter yet'}
          </p>
          <p className="mx-auto max-w-md text-xs text-slate-400">
            Launch Engine 01 (Satire Video) or Engine 02 (Vintage Comic) to generate a full script,
            storyboard, and playable video draft right here on your studio shelf.
          </p>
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
              onClick={() => onOpenEngine('vintage-comic')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-emerald-500/50 whitespace-nowrap shrink-0"
            >
              <span>Create Vintage Comic Video</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredRuns.slice(0, 9).map((run) => {
            const meta = getRunMeta(run);
            const reviewStatus = getEffectiveReviewStatus(run);
            const isApproved = reviewStatus === 'approved' || reviewStatus === 'locked';
            const statusText =
              reviewStatus === 'locked'
                ? 'Locked for Delivery'
                : reviewStatus === 'approved'
                  ? 'Approved'
                  : reviewStatus === 'needs_review'
                    ? 'Needs Review'
                    : 'Draft';
            const statusColor =
              reviewStatus === 'locked' || reviewStatus === 'approved'
                ? 'text-emerald-400'
                : reviewStatus === 'needs_review'
                  ? 'text-amber-400'
                  : 'text-slate-400';

            return (
              <article
                key={run.id}
                className="group flex flex-col justify-between overflow-hidden rounded-lg border border-slate-800 bg-[#0A0E17] transition-colors hover:border-slate-700"
              >
                <div>
                  {/* Stylized 16:9 Video Poster Thumbnail */}
                  <button
                    type="button"
                    onClick={() =>
                      meta.isVideoCapable
                        ? onPlayRun(run.id)
                        : onOpenEngine(run.engineId)
                    }
                    className="relative block aspect-video w-full overflow-hidden border-b border-slate-800 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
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
                      style={{ backgroundColor: meta.accent }}
                    />

                    {/* Top metadata strip inside poster */}
                    <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 pt-3 text-[10px] font-mono text-slate-300">
                      <span className="truncate opacity-90">{ENGINE_LABELS[run.engineId]}</span>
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
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-white transition-transform group-hover:scale-105 whitespace-nowrap shrink-0"
                          style={{ backgroundColor: `${meta.accent}dd` }}
                        >
                          <Play className="h-3 w-3 fill-current" />
                          <span>{meta.isVideoCapable ? 'Play' : 'Open'}</span>
                        </span>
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

                {/* Action Footer */}
                <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 px-3.5 py-2.5">
                  <div className="flex items-center gap-1.5">
                    {meta.isVideoCapable && (
                      <button
                        type="button"
                        onClick={() => onPlayRun(run.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3" />
                        <span>Play Suite</span>
                      </button>
                    )}

                    {!isApproved && (
                      <button
                        type="button"
                        disabled={approvingId === run.id}
                        onClick={() => void handleQuickApprove(run.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        {approvingId === run.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                        )}
                        <span>Approve</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenEngine(run.engineId)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-100 whitespace-nowrap shrink-0"
                  >
                    <span>Edit</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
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
            onClick={() => onPlayRun(filteredRuns[0].id)}
            className="font-medium text-emerald-400 hover:text-emerald-300"
          >
            Open Full Playback Suite →
          </button>
        </div>
      )}
    </section>
  );
};
