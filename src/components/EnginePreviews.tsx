import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import type {
  Engine1Artifact,
  Engine2Artifact,
  Engine3Artifact,
  Engine4Artifact,
  EngineId,
  PipelineRun,
} from '../types.ts';

interface PromotePayload {
  engineId: EngineId;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  notes: string;
}

export const Engine1Preview: React.FC<{
  run: PipelineRun;
  artifact: Engine1Artifact;
  onPromoteWinner: (payload: PromotePayload) => Promise<void>;
}> = ({ run, artifact, onPromoteWinner }) => {
  const winningDraft =
    artifact.drafts[artifact.winningDraftIndex] ?? artifact.drafts[0];
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [promoted, setPromoted] = useState(false);
  const [copiedComment, setCopiedComment] = useState(false);
  const timerRef = useRef<number | null>(null);

  const totalDuration =
    artifact.captionSegments.length > 0
      ? artifact.captionSegments[artifact.captionSegments.length - 1].endSec
      : 10;

  useEffect(() => {
    if (!playing) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    timerRef.current = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = Number((prev + 0.08).toFixed(2));
        if (next >= totalDuration) {
          setPlaying(false);
          return totalDuration;
        }
        return next;
      });
    }, 80);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [playing, totalDuration]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setPromoted(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [run.id]);

  const activeWordIdx = artifact.captionSegments.findIndex(
    (seg) => currentTime >= seg.startSec && currentTime <= seg.endSec
  );

  const handleSpeakPreview = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !winningDraft) {
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(winningDraft.script);
    utter.rate = artifact.ttsRate.includes('+8') ? 1.08 : 1.0;
    window.speechSynthesis.speak(utter);
    setCurrentTime(0);
    setPlaying(true);
  };

  const handlePromote = async () => {
    if (!winningDraft) return;
    await onPromoteWinner({
      engineId: 'satire-commentary',
      hook: winningDraft.hook,
      scriptSnippet: winningDraft.script,
      criticScore: winningDraft.criticScore,
      notes: `${run.sourceCommunity} · ${artifact.angle}`,
    });
    setPromoted(true);
  };

  const handleCopyComment = async () => {
    await navigator.clipboard.writeText(artifact.pinnedComment);
    setCopiedComment(true);
    setTimeout(() => setCopiedComment(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Angle & Status Summary */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-400">
              Agent 1 Angle Extraction · {run.sourceCommunity}
            </p>
            <h3 className="text-base font-semibold text-slate-100">{artifact.angle}</h3>
            <p className="text-sm text-slate-300">{artifact.absurdityDetail}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${
                run.status === 'aborted'
                  ? 'text-red-400'
                  : run.status === 'rewritten'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              {run.status === 'aborted'
                ? `Aborted at Quality Gate (${artifact.finalScore}/10)`
                : run.status === 'rewritten'
                  ? `Passed on Rewrite (${artifact.finalScore}/10)`
                  : `Passed Gate (${artifact.finalScore}/10)`}
            </span>
            {winningDraft && run.status !== 'aborted' && (
              <button
                type="button"
                disabled={promoted}
                onClick={() => void handlePromote()}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Award className="h-3.5 w-3.5" />
                <span>{promoted ? 'Added to winners.json' : 'Promote Hook to Winners'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2-Column Split: Script Drafts + 9:16 Kinetic Shorts Player */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          <h4 className="text-sm font-semibold text-slate-200">
            Writers' Room Drafts & Critic Scores
          </h4>
          <div className="space-y-3">
            {artifact.drafts.map((draft, idx) => {
              const isWinner = idx === artifact.winningDraftIndex;
              return (
                <div
                  key={draft.id}
                  className={`rounded-lg border p-4 ${
                    isWinner
                      ? 'border-emerald-500/40 bg-[#111827]'
                      : 'border-slate-800 bg-[#111827]/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-slate-300 tabular-nums">
                      Pass {draft.passNumber} · Draft {idx + 1} · {draft.wordCount} words
                      {isWinner ? ' · Selected Winner' : ''}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        draft.criticScore >= 8 ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      Critic Score: {draft.criticScore}/10
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-medium text-slate-400">
                    3s Hook: <span className="text-slate-200">"{draft.hook}"</span>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-100">{draft.script}</p>
                  <p className="mt-2 border-t border-slate-800 pt-2 text-xs text-slate-400">
                    Critic Note: {draft.criticFeedback}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* 9:16 Vertical Shorts Kinetic Preview + Monetization Packaging */}
        <div className="space-y-4 xl:col-span-5">
          <h4 className="text-sm font-semibold text-slate-200">
            9:16 Kinetic Caption Preview & Monetization
          </h4>
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
            {/* Simulated 9:16 Safe Frame */}
            <div className="mx-auto flex aspect-[9/16] max-h-[380px] flex-col justify-between rounded-lg border border-slate-800 bg-[#070A11] p-5">
              <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                <span>{artifact.ttsVoice}</span>
                <span>Rate {artifact.ttsRate}</span>
              </div>

              <div className="my-auto text-center">
                <p className="font-display text-xl font-bold leading-snug text-white">
                  {activeWordIdx >= 0 ? (
                    artifact.captionSegments
                      .slice(Math.max(0, activeWordIdx - 2), activeWordIdx + 3)
                      .map((seg, offset) => {
                        const realIdx = Math.max(0, activeWordIdx - 2) + offset;
                        const active = realIdx === activeWordIdx;
                        return (
                          <span
                            key={`${seg.word}-${realIdx}`}
                            className={`mx-1 inline-block transition-transform duration-100 ${
                              active ? 'scale-110 text-emerald-400' : 'text-slate-300'
                            }`}
                          >
                            {seg.word}
                          </span>
                        );
                      })
                  ) : (
                    <span className="text-slate-300">
                      {winningDraft?.hook ?? 'Press Play to preview kinetic captions'}
                    </span>
                  )}
                </p>
              </div>

              <div className="space-y-2">
                <div className="h-1 w-full overflow-hidden rounded bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-100"
                    style={{
                      width: `${Math.min(100, (currentTime / Math.max(1, totalDuration)) * 100)}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                  <span>{currentTime.toFixed(1)}s</span>
                  <span>{totalDuration.toFixed(1)}s</span>
                </div>
              </div>
            </div>

            {/* Player Controls */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (currentTime >= totalDuration) setCurrentTime(0);
                  setPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{playing ? 'Pause Captions' : 'Play Captions'}</span>
              </button>
              <button
                type="button"
                onClick={handleSpeakPreview}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Voice Readout</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setCurrentTime(0);
                  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                aria-label="Reset playback"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* YouTube Metadata & Pinned Affiliate Hook */}
            <div className="mt-5 space-y-3 border-t border-slate-800 pt-4 text-xs">
              <div>
                <span className="text-slate-400">YouTube Shorts Title</span>
                <p className="mt-0.5 font-medium text-slate-100">{artifact.youtubeTitle}</p>
              </div>
              <div>
                <span className="text-slate-400">Tags</span>
                <p className="mt-0.5 font-mono text-slate-300">{artifact.tags.join(' · ')}</p>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    Pinned Top Comment (commentThreads.insert)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyComment()}
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                  >
                    {copiedComment ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedComment ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="mt-1 rounded border border-slate-800 bg-[#0A0E17] p-2.5 text-slate-200">
                  {artifact.pinnedComment}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const PALETTE_STYLES: Record<
  Engine2Artifact['panels'][number]['halftonePalette'],
  { accent: string; bannerBg: string; bannerText: string }
> = {
  'sepia-crimson': {
    accent: 'border-red-900/70',
    bannerBg: 'bg-red-950 text-amber-100',
    bannerText: 'text-red-950',
  },
  'slate-ochre': {
    accent: 'border-amber-900/70',
    bannerBg: 'bg-amber-900 text-amber-50',
    bannerText: 'text-slate-900',
  },
  'cobalt-cream': {
    accent: 'border-slate-900',
    bannerBg: 'bg-slate-900 text-amber-100',
    bannerText: 'text-slate-950',
  },
  'charcoal-amber': {
    accent: 'border-stone-900',
    bannerBg: 'bg-stone-900 text-amber-200',
    bannerText: 'text-stone-950',
  },
};

export const Engine2Preview: React.FC<{
  artifact: Engine2Artifact;
}> = ({ artifact }) => {
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs text-slate-400">
              {artifact.eraAndTheme} · {artifact.wordCount} spoken words
            </p>
            <h3 className="mt-1 text-lg font-bold text-slate-100">{artifact.episodeTitle}</h3>
          </div>
          <span className="font-mono text-xs text-emerald-400 whitespace-nowrap shrink-0">
            6 Halftone Panels Ready
          </span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-200">{artifact.narrationScript}</p>
        <p className="mt-3 border-t border-slate-800 pt-3 font-mono text-xs text-slate-400">
          YouTube Title: <span className="text-slate-200">{artifact.youtubeTitle}</span> · Tags:{' '}
          {artifact.tags.join(', ')}
        </p>
      </div>

      {/* 6-Panel 1890s Vintage Comic Storyboard */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-200">
            1890s Vintage Halftone Storyboard (FFmpeg Ken Burns Directives)
          </h4>
          <span className="font-mono text-xs text-slate-400">
            Print Merch: {artifact.posterPrintTitle}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {artifact.panels.map((panel) => {
            const theme = PALETTE_STYLES[panel.halftonePalette] ?? PALETTE_STYLES['sepia-crimson'];
            return (
              <div
                key={panel.panelNumber}
                className={`comic-paper relative flex flex-col justify-between rounded border-2 ${theme.accent} p-3.5 text-slate-900 shadow-sm`}
              >
                <div className="comic-halftone pointer-events-none absolute inset-0 opacity-35" />
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center justify-between font-mono text-[11px] font-semibold text-slate-800">
                    <span>PANEL 0{panel.panelNumber}</span>
                    <span>{panel.cameraMotion}</span>
                  </div>

                  <div className={`rounded-sm px-2.5 py-1.5 text-xs font-semibold ${theme.bannerBg}`}>
                    {panel.narrationBanner}
                  </div>

                  <p className="text-xs leading-relaxed text-slate-800">
                    {panel.sceneDescription}
                  </p>
                </div>

                <div className="relative z-10 mt-3 rounded-lg border-2 border-slate-900 bg-white/95 p-2.5">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    {panel.speaker}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold leading-snug text-slate-950">
                    "{panel.speechBubble}"
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 text-xs text-slate-300">
          <span className="font-medium text-emerald-400">Print-on-Demand Funnel CTA:</span>{' '}
          {artifact.posterPrintCta}
        </div>
      </div>
    </div>
  );
};

export const Engine3Preview: React.FC<{
  run: PipelineRun;
  artifact: Engine3Artifact;
  onPromoteWinner: (payload: PromotePayload) => Promise<void>;
}> = ({ run, artifact, onPromoteWinner }) => {
  const [promoted, setPromoted] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setPromoted(false);
  }, [run.id]);

  const topCandidate =
    artifact.candidates.find((c) => c.verdict === 'publish') ?? artifact.candidates[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(`${artifact.selectedPost}\n\n${artifact.replyFunnelHook}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Selected X / Threads Preview */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Ready for {artifact.targetPlatforms.join(' & ')}
              </span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  run.status === 'aborted' ? 'text-red-400' : 'text-emerald-400'
                }`}
              >
                {run.status === 'aborted'
                  ? `Held Back (${run.finalScore}/10)`
                  : `Approved (${run.finalScore}/10)`}
              </span>
            </div>

            <div className="mt-4 rounded-lg border border-slate-800 bg-[#0A0E17] p-4">
              <p className="text-sm leading-relaxed text-slate-100">{artifact.selectedPost}</p>
              <div className="mt-3 border-t border-slate-800 pt-3">
                <p className="text-[11px] font-medium text-slate-400">Auto-Reply Funnel</p>
                <p className="mt-1 text-xs text-emerald-300">{artifact.replyFunnelHook}</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied Thread' : 'Copy Post + Reply'}</span>
              </button>
              {topCandidate && run.status !== 'aborted' && (
                <button
                  type="button"
                  disabled={promoted}
                  onClick={async () => {
                    await onPromoteWinner({
                      engineId: 'trend-jacking',
                      hook: topCandidate.postText,
                      scriptSnippet: artifact.replyFunnelHook,
                      criticScore: topCandidate.criticScore,
                      notes: artifact.spikeSummary,
                    });
                    setPromoted(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Award className="h-3.5 w-3.5" />
                  <span>{promoted ? 'Saved to winners.json' : 'Promote to Winners'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* All 4 Critic-Scored Candidates */}
        <div className="space-y-3 lg:col-span-7">
          <h4 className="text-sm font-semibold text-slate-200">
            Anti-Slop Critic Evaluation ({artifact.spikeSummary})
          </h4>
          <div className="space-y-2.5">
            {artifact.candidates.map((cand, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-slate-800 bg-[#111827] p-4"
              >
                <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                  <span
                    className={
                      cand.verdict === 'publish' ? 'text-emerald-400 font-semibold' : 'text-red-400'
                    }
                  >
                    {cand.verdict === 'publish' ? 'Publish Approved' : 'Rejected by Critic'} ·{' '}
                    {cand.criticScore}/10
                  </span>
                  <span className="text-slate-400">{cand.charCount} / 230 chars</span>
                </div>
                <p className="mt-2 text-sm text-slate-100">{cand.postText}</p>
                <p className="mt-1.5 text-xs text-slate-400">Reason: {cand.reason}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const Engine4Preview: React.FC<{
  artifact: Engine4Artifact;
}> = ({ artifact }) => {
  const [viewMode, setViewMode] = useState<'rendered' | 'markdown'>('rendered');
  const [copiedMd, setCopiedMd] = useState(false);

  const handleDownloadMd = () => {
    const blob = new Blob([artifact.markdownContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.slug || 'directory-guide'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs text-slate-400">
            /{artifact.slug} · Keyword: {artifact.targetKeyword}
          </p>
          <h3 className="mt-1 text-lg font-bold text-slate-100">{artifact.pageTitle}</h3>
          <p className="mt-1 text-xs text-slate-400">{artifact.metaDescription}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A0E17] p-1">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'rendered'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Rendered Matrix
            </button>
            <button
              type="button"
              onClick={() => setViewMode('markdown')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'markdown'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Astro Markdown
            </button>
          </div>
          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.md</span>
          </button>
        </div>
      </div>

      {viewMode === 'rendered' ? (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 text-sm leading-relaxed text-slate-200">
            {artifact.introVerdict}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                  <th className="px-4 py-3">Product / Tool</th>
                  <th className="px-4 py-3">Best For</th>
                  <th className="px-4 py-3">Key Spec</th>
                  <th className="px-4 py-3 text-right">Price</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3 text-right">Affiliate Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs sm:text-sm">
                {artifact.products.map((prod) => (
                  <tr key={prod.name} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-100">{prod.name}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        + {prod.pros} · − {prod.cons}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{prod.bestFor}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">{prod.keySpec}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 tabular-nums whitespace-nowrap">
                      {prod.priceRange}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                      {prod.rating.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-emerald-400 whitespace-nowrap">
                        <span>{prod.affiliateSlotLabel}</span>
                        <ExternalLink className="h-3 w-3" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
            <h4 className="text-sm font-semibold text-slate-100">Buyer FAQs</h4>
            <div className="divide-y divide-slate-800">
              {artifact.faqItems.map((faq) => (
                <div key={faq.question} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium text-slate-100">{faq.question}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{faq.answer}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-[#0A0E17] p-4">
          <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="font-mono text-xs text-slate-400">{artifact.slug}.md</span>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(artifact.markdownContent);
                setCopiedMd(true);
                setTimeout(() => setCopiedMd(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              {copiedMd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedMd ? 'Copied Markdown' : 'Copy Markdown'}</span>
            </button>
          </div>
          <pre className="max-h-[480px] overflow-auto font-mono text-xs leading-relaxed text-slate-200">
            {artifact.markdownContent}
          </pre>
        </div>
      )}
    </div>
  );
};
