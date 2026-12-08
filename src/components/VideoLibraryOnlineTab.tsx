import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  OnlineChannelId,
  OnlinePublicationRecord,
  PipelineRun,
  StudioConfig,
  StudioState,
} from '../types.ts';
import { ONLINE_CHANNELS, getOnlineChannelMeta } from '../lib/videoLibraryMeta.ts';
import { resolveStudioEngine } from '../lib/engineRegistry.ts';
import { updateRunOnlinePostsApi } from '../lib/api.ts';
import { useProcessEta } from '../lib/processEta.ts';
import { InlineCardVideoPlayer } from './InlineCardVideoPlayer.tsx';

interface VideoLibraryOnlineTabProps {
  runs: PipelineRun[];
  config: StudioConfig;
  onStateUpdate: (next: StudioState) => void;
  onRemixRun: (run: PipelineRun) => void;
  onPlayRunInSuite: (runId: string) => void;
}

interface MetricDraft {
  views: string;
  likes: string;
  comments: string;
  shares: string;
  clicks: string;
  estimatedRevenueUsd: string;
  postUrl: string;
}

function getRunTitle(run: PipelineRun): string {
  const art = run.artifact;
  if (art.kind === 'satire-commentary') return art.youtubeTitle || run.topicTitle;
  if (art.kind === 'vintage-comic') return art.episodeTitle || art.youtubeTitle || run.topicTitle;
  if (art.kind === 'seo-directory') return art.pageTitle || run.topicTitle;
  return run.topicTitle;
}

export const VideoLibraryOnlineTab: React.FC<VideoLibraryOnlineTabProps> = ({
  runs,
  config,
  onStateUpdate,
  onRemixRun,
  onPlayRunInSuite,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'removed'>('all');
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});
  const [playingRunId, setPlayingRunId] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [metricDraft, setMetricDraft] = useState<MetricDraft | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [deployOpen, setDeployOpen] = useState(false);
  const [deployRunId, setDeployRunId] = useState<string>('');
  const [deployChannels, setDeployChannels] = useState<OnlineChannelId[]>(['youtubeShorts']);
  const [deployUrl, setDeployUrl] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const actionEta = useProcessEta(busyKey !== null, 2500);

  const onlineRuns = useMemo(() => {
    return runs.filter(
      (r) => !r.trashedAt && Array.isArray(r.onlinePosts) && r.onlinePosts.length > 0
    );
  }, [runs]);

  const publishableRuns = useMemo(() => {
    return runs.filter((r) => !r.trashedAt && !r.archivedAt);
  }, [runs]);

  const visibleRuns = useMemo(() => {
    return onlineRuns.filter((r) => {
      const posts = r.onlinePosts ?? [];
      if (statusFilter === 'live') return posts.some((p) => p.status === 'live');
      if (statusFilter === 'removed') return posts.some((p) => p.status === 'removed');
      return true;
    });
  }, [onlineRuns, statusFilter]);

  const totals = useMemo(() => {
    let livePosts = 0;
    let removedPosts = 0;
    let views = 0;
    let engagement = 0;
    let revenue = 0;
    for (const run of onlineRuns) {
      for (const post of run.onlinePosts ?? []) {
        if (post.status === 'live') livePosts += 1;
        else removedPosts += 1;
        views += post.views || 0;
        engagement += (post.likes || 0) + (post.comments || 0) + (post.shares || 0);
        revenue += post.estimatedRevenueUsd || 0;
      }
    }
    return { livePosts, removedPosts, views, engagement, revenue };
  }, [onlineRuns]);

  const toggleExpanded = (runId: string) => {
    setExpandedRunIds((prev) => ({ ...prev, [runId]: prev[runId] === false ? true : false }));
  };

  const isExpanded = (runId: string) => expandedRunIds[runId] !== false;

  const startEditMetrics = (post: OnlinePublicationRecord) => {
    setEditingPostId(post.id);
    setMetricDraft({
      views: String(post.views ?? 0),
      likes: String(post.likes ?? 0),
      comments: String(post.comments ?? 0),
      shares: String(post.shares ?? 0),
      clicks: String(post.clicks ?? 0),
      estimatedRevenueUsd: String(post.estimatedRevenueUsd ?? 0),
      postUrl: post.postUrl ?? '',
    });
  };

  const handleSaveMetrics = async (runId: string, postId: string) => {
    if (!metricDraft) return;
    setBusyKey(`metrics-${postId}`);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const next = await updateRunOnlinePostsApi(runId, {
        action: 'update_metrics',
        postId,
        views: Number(metricDraft.views) || 0,
        likes: Number(metricDraft.likes) || 0,
        comments: Number(metricDraft.comments) || 0,
        shares: Number(metricDraft.shares) || 0,
        clicks: Number(metricDraft.clicks) || 0,
        estimatedRevenueUsd: Number(metricDraft.estimatedRevenueUsd) || 0,
        postUrl: metricDraft.postUrl,
      });
      onStateUpdate(next);
      setEditingPostId(null);
      setMetricDraft(null);
      setFeedback('Performance stats saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save metrics.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveFromSocial = async (
    runId: string,
    postId?: string,
    channel?: OnlineChannelId
  ) => {
    const key = postId ? `rm-${postId}` : `rm-all-${runId}`;
    if (confirmRemoveKey !== key) {
      setConfirmRemoveKey(key);
      return;
    }
    setBusyKey(key);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const next = await updateRunOnlinePostsApi(runId, {
        action: 'remove',
        postId,
        channel,
        reason: postId
          ? `Removed ${channel ?? 'post'} from socials via Online & Live tab.`
          : 'Removed from all live social channels.',
      });
      onStateUpdate(next);
      setConfirmRemoveKey(null);
      setFeedback('Marked removed from socials.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove from socials.');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePublishChannels = async (
    runId: string,
    channels: OnlineChannelId[],
    postUrl?: string
  ) => {
    if (!runId || channels.length === 0) return;
    setBusyKey(`pub-${runId}`);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const next = await updateRunOnlinePostsApi(runId, {
        action: 'publish',
        channels,
        postUrl,
      });
      onStateUpdate(next);
      setDeployUrl('');
      setDeployOpen(false);
      setFeedback('Marked live online & tracking enabled.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish online.');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleDeployChannel = (ch: OnlineChannelId) => {
    setDeployChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );
  };

  return (
    <div className="space-y-4">
      {/* Aggregate Online Performance KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3">
          <p className="text-[11px] text-slate-400">Live Online Posts</p>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-400 tabular-nums">
            {totals.livePosts}
          </p>
          <p className="text-[10px] text-slate-500 tabular-nums">
            {totals.removedPosts} removed
          </p>
        </div>
        <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3">
          <p className="text-[11px] text-slate-400">Tracked Views</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
            {totals.views.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-500">Across live channels</p>
        </div>
        <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3">
          <p className="text-[11px] text-slate-400">Total Engagements</p>
          <p className="mt-1 font-mono text-xl font-semibold text-sky-300 tabular-nums">
            {totals.engagement.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-500">Likes · Comments · Shares</p>
        </div>
        <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3">
          <p className="text-[11px] text-slate-400">Tracked Revenue</p>
          <p className="mt-1 font-mono text-xl font-semibold text-amber-300 tabular-nums">
            ${totals.revenue.toFixed(2)}
          </p>
          <p className="text-[10px] text-slate-500">Realized &amp; est. payouts</p>
        </div>
      </div>

      {/* Collapsible Single-Task Segment: Log / Deploy a Project Online */}
      <div className="rounded-md border border-slate-800 bg-[#0A0E17]">
        <button
          type="button"
          onClick={() => {
            setDeployOpen((v) => !v);
            if (!deployRunId && publishableRuns[0]) {
              setDeployRunId(publishableRuns[0].id);
            }
          }}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            {deployOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            )}
            <Send className="h-3.5 w-3.5 text-emerald-400" />
            <span>Deploy / Log Existing Project as Live Online</span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            {publishableRuns.length} ready in library
          </span>
        </button>

        {deployOpen && (
          <div className="border-t border-slate-800 p-3.5 space-y-3">
            {publishableRuns.length === 0 ? (
              <p className="text-xs text-slate-400">
                Create a video in the Creation or Manual Editor tab first, then deploy it here.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Select Project
                    </label>
                    <select
                      value={deployRunId || publishableRuns[0]?.id || ''}
                      onChange={(e) => setDeployRunId(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      {publishableRuns.map((r) => (
                        <option key={r.id} value={r.id}>
                          {getRunTitle(r).slice(0, 70)} ({resolveStudioEngine(r.engineId, config).shortLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Live Post URL (optional)
                    </label>
                    <input
                      type="url"
                      value={deployUrl}
                      onChange={(e) => setDeployUrl(e.target.value)}
                      placeholder="https://youtube.com/shorts/..."
                      className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ONLINE_CHANNELS.map((ch) => {
                      const active = deployChannels.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => toggleDeployChannel(ch.id)}
                          className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? ch.accentClass
                              : 'border-slate-800 bg-[#111827] text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          {ch.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={busyKey !== null || deployChannels.length === 0}
                    onClick={() =>
                      void handlePublishChannels(
                        deployRunId || publishableRuns[0]?.id,
                        deployChannels,
                        deployUrl
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {busyKey?.startsWith('pub-') ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Publishing · {actionEta.compactEta}</span>
                      </>
                    ) : (
                      <>
                        <Globe className="h-3.5 w-3.5" />
                        <span>Mark Live &amp; Track</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(['all', 'live', 'removed'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setStatusFilter(f)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                statusFilter === f
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:text-slate-200'
              }`}
            >
              {f === 'all' ? 'All Tracked' : f === 'live' ? 'Live Now' : 'Removed from Socials'}
            </button>
          ))}
        </div>

        {feedback && <span className="text-xs text-emerald-400">{feedback}</span>}
        {errorMsg && <span className="text-xs text-red-400">{errorMsg}</span>}
      </div>

      {/* Online Projects List (Each Collapsible) */}
      {visibleRuns.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-800 bg-[#0A0E17] p-8 text-center space-y-2">
          <TrendingUp className="mx-auto h-6 w-6 text-slate-600" />
          <p className="text-sm font-medium text-slate-200">
            No content tracked online yet
          </p>
          <p className="mx-auto max-w-md text-xs text-slate-400">
            Deploy a project from Current Projects, run Go Auto in Creation with social channels selected, or log an existing project above to track views, engagement, remixes, and takedowns.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRuns.map((run) => {
            const eng = resolveStudioEngine(run.engineId, config);
            const posts = run.onlinePosts ?? [];
            const liveCount = posts.filter((p) => p.status === 'live').length;
            const runViews = posts.reduce((s, p) => s + (p.views || 0), 0);
            const runRev = posts.reduce((s, p) => s + (p.estimatedRevenueUsd || 0), 0);
            const open = isExpanded(run.id);
            const isPlaying = playingRunId === run.id;

            return (
              <div
                key={run.id}
                className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden"
              >
                {/* Collapsible Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleExpanded(run.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {open ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-100">
                        {getRunTitle(run)}
                      </p>
                      <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {eng.shortLabel} · {liveCount} live channel{liveCount === 1 ? '' : 's'} ·{' '}
                        {runViews.toLocaleString()} views · ${runRev.toFixed(2)}
                      </p>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPlayingRunId(isPlaying ? null : run.id)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                        isPlaying
                          ? 'border-emerald-500 bg-emerald-600 text-white'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      }`}
                    >
                      <Play className="h-3 w-3" />
                      <span>{isPlaying ? 'Stop' : 'Play Here'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemixRun(run)}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Remix</span>
                    </button>

                    {liveCount > 0 && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleRemoveFromSocial(run.id)}
                        className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/25 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-950/50 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>
                          {confirmRemoveKey === `rm-all-${run.id}`
                            ? 'Confirm Remove All'
                            : 'Remove All'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* In-place Video Player when toggled */}
                {isPlaying && (
                  <div className="border-t border-slate-800 bg-black p-2">
                    <div className="mx-auto max-w-xl overflow-hidden rounded border border-slate-800">
                      <InlineCardVideoPlayer
                        run={run}
                        autoPlay
                        onClose={() => setPlayingRunId(null)}
                        onExpandToSuite={() => onPlayRunInSuite(run.id)}
                      />
                    </div>
                  </div>
                )}

                {/* Per-Channel Performance & Controls */}
                {open && (
                  <div className="border-t border-slate-800 p-3.5 space-y-2.5">
                    {posts.map((post) => {
                      const chMeta = getOnlineChannelMeta(post.channel);
                      const isEditing = editingPostId === post.id && metricDraft !== null;
                      const isLive = post.status === 'live';

                      return (
                        <div
                          key={post.id}
                          className={`rounded-md border p-3 space-y-2 ${
                            isLive
                              ? 'border-slate-800 bg-[#111827]'
                              : 'border-red-900/40 bg-red-950/10 opacity-85'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${chMeta.accentClass}`}
                              >
                                {chMeta.label}
                              </span>
                              <span
                                className={`font-mono text-[11px] font-semibold ${
                                  isLive ? 'text-emerald-400' : 'text-red-400'
                                }`}
                              >
                                {isLive ? 'LIVE' : 'REMOVED'}
                              </span>
                              {post.postUrl && (
                                <a
                                  href={post.postUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:underline"
                                >
                                  <span>View Post</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  isEditing ? setEditingPostId(null) : startEditMetrics(post)
                                }
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-200 hover:border-emerald-500/50"
                              >
                                <RefreshCw className="h-3 w-3" />
                                <span>{isEditing ? 'Cancel' : 'Update Stats'}</span>
                              </button>

                              {isLive ? (
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() =>
                                    void handleRemoveFromSocial(run.id, post.id, post.channel)
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/30 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/60"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>
                                    {confirmRemoveKey === `rm-${post.id}`
                                      ? 'Confirm Takedown'
                                      : 'Remove from Social'}
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() =>
                                    void handlePublishChannels(run.id, [post.channel], post.postUrl)
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Re-publish</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Metrics Summary or Inline Editor */}
                          {isEditing && metricDraft ? (
                            <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3 lg:grid-cols-6">
                              {(
                                [
                                  ['views', 'Views'],
                                  ['likes', 'Likes'],
                                  ['comments', 'Comments'],
                                  ['shares', 'Shares'],
                                  ['clicks', 'Clicks'],
                                  ['estimatedRevenueUsd', 'Rev ($)'],
                                ] as const
                              ).map(([field, label]) => (
                                <label key={field} className="block">
                                  <span className="block text-[10px] text-slate-400 mb-0.5">
                                    {label}
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    step={field === 'estimatedRevenueUsd' ? '0.01' : '1'}
                                    value={metricDraft[field]}
                                    onChange={(e) =>
                                      setMetricDraft((prev) =>
                                        prev ? { ...prev, [field]: e.target.value } : prev
                                      )
                                    }
                                    className="w-full rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                                  />
                                </label>
                              ))}
                              <div className="col-span-2 sm:col-span-3 lg:col-span-6 flex flex-wrap items-center gap-2 pt-1">
                                <input
                                  type="url"
                                  value={metricDraft.postUrl}
                                  onChange={(e) =>
                                    setMetricDraft((prev) =>
                                      prev ? { ...prev, postUrl: e.target.value } : prev
                                    )
                                  }
                                  placeholder="Post URL (optional)"
                                  className="flex-1 min-w-[200px] rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => void handleSaveMetrics(run.id, post.id)}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                                >
                                  {busyKey === `metrics-${post.id}` ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Save className="h-3 w-3" />
                                  )}
                                  <span>Save Stats</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px] text-slate-300 sm:grid-cols-6 tabular-nums">
                              <div>
                                <span className="block text-[10px] text-slate-500">Views</span>
                                <strong>{post.views.toLocaleString()}</strong>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-500">Likes</span>
                                <strong>{post.likes.toLocaleString()}</strong>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-500">Comments</span>
                                <strong>{post.comments.toLocaleString()}</strong>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-500">Shares</span>
                                <strong>{post.shares.toLocaleString()}</strong>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-500">Clicks</span>
                                <strong>{post.clicks.toLocaleString()}</strong>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-500">Est. Rev</span>
                                <strong className="text-amber-300">
                                  ${post.estimatedRevenueUsd.toFixed(2)}
                                </strong>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Quick Add Channel to This Run */}
                    {ONLINE_CHANNELS.some((c) => !posts.some((p) => p.channel === c.id)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-slate-400">
                        <span>Deploy to more socials:</span>
                        {ONLINE_CHANNELS.filter(
                          (c) => !posts.some((p) => p.channel === c.id)
                        ).map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handlePublishChannels(run.id, [ch.id])}
                            className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#111827] px-2 py-0.5 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
                          >
                            <Plus className="h-3 w-3" />
                            <span>{ch.shortLabel}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
