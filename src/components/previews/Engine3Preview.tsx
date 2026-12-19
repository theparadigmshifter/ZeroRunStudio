import React, { useEffect, useState } from 'react';
import { Award, Check, Copy, Edit3, Loader2, Save } from 'lucide-react';
import type { Engine3Artifact, PipelineRun, StudioState } from '../../types.ts';
import { patchRunArtifactApi, updateRunContentApi } from '../../lib/api.ts';
import { CreativeDirectionBanner } from '../CreativeDirectionBanner.tsx';
import { AiRewriteButton } from '../AiRewriteButton.tsx';
import type { PromotePayload } from './shared.ts';

export const Engine3Preview: React.FC<{
  run: PipelineRun;
  artifact: Engine3Artifact;
  onPromoteWinner: (payload: PromotePayload) => Promise<void>;
  onStateUpdate?: (next: StudioState) => void;
}> = ({ run, artifact, onPromoteWinner, onStateUpdate }) => {
  const [promoted, setPromoted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [applyingIdx, setApplyingIdx] = useState<number | null>(null);
  const [editingPost, setEditingPost] = useState(false);
  const [postEdit, setPostEdit] = useState(artifact.selectedPost);
  const [funnelEdit, setFunnelEdit] = useState(artifact.replyFunnelHook);
  const [savingPost, setSavingPost] = useState(false);

  useEffect(() => {
    setPromoted(false);
    setEditingPost(false);
    setPostEdit(artifact.selectedPost);
    setFunnelEdit(artifact.replyFunnelHook);
  }, [run.id, artifact.selectedPost, artifact.replyFunnelHook]);

  const topCandidate =
    artifact.candidates.find((c) => c.verdict === 'publish') ?? artifact.candidates[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(`${artifact.selectedPost}\n\n${artifact.replyFunnelHook}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleUseCandidate = async (idx: number, postText: string) => {
    setApplyingIdx(idx);
    try {
      const updated = await updateRunContentApi(run.id, { body: postText });
      onStateUpdate?.(updated);
    } finally {
      setApplyingIdx(null);
    }
  };

  return (
    <div className="space-y-6">
      <CreativeDirectionBanner
        creativeDirection={artifact.creativeDirection}
        scriptPolish={artifact.scriptPolish}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Selected X / Threads Preview */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-400">
                Ready for {artifact.targetPlatforms.join(' & ')}
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    run.status === 'aborted' ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  {run.status === 'aborted'
                    ? `Held Back (${run.finalScore}/10)`
                    : `Approved (${run.finalScore}/10)`}
                </span>
                {onStateUpdate && (
                  <button
                    type="button"
                    onClick={() => setEditingPost((v) => !v)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-0.5 text-[11px] text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>{editingPost ? 'Close' : 'Edit'}</span>
                  </button>
                )}
              </div>
            </div>

            {editingPost && onStateUpdate ? (
              <div className="mt-4 space-y-3 rounded-lg border border-emerald-500/35 bg-[#0A0E17] p-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-slate-400">Selected Post</label>
                    <AiRewriteButton
                      compact
                      currentText={postEdit}
                      fieldLabel="X / Threads Post"
                      engineId="trend-jacking"
                      context={`Spike: ${artifact.spikeSummary}`}
                      onApply={setPostEdit}
                      onStateUpdate={onStateUpdate}
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={postEdit}
                    onChange={(e) => setPostEdit(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] p-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-slate-400">Auto-Reply Funnel</label>
                    <AiRewriteButton
                      compact
                      currentText={funnelEdit}
                      fieldLabel="Auto-Reply Funnel Hook"
                      engineId="trend-jacking"
                      context={`Post: ${postEdit}`}
                      onApply={setFunnelEdit}
                      onStateUpdate={onStateUpdate}
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={funnelEdit}
                    onChange={(e) => setFunnelEdit(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] p-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingPost}
                    onClick={async () => {
                      setSavingPost(true);
                      try {
                        const updated = await patchRunArtifactApi(
                          run.id,
                          {
                            selectedPost: postEdit.trim(),
                            replyFunnelHook: funnelEdit.trim(),
                          },
                          'Edited Trend-Jacking post and reply funnel.'
                        );
                        onStateUpdate(updated);
                        setEditingPost(false);
                      } finally {
                        setSavingPost(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {savingPost ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                    <span>Save Post</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-slate-800 bg-[#0A0E17] p-4">
                <p className="text-sm leading-relaxed text-slate-100">{artifact.selectedPost}</p>
                <div className="mt-3 border-t border-slate-800 pt-3">
                  <p className="text-[11px] font-medium text-slate-400">Auto-Reply Funnel</p>
                  <p className="mt-1 text-xs text-emerald-300">{artifact.replyFunnelHook}</p>
                </div>
              </div>
            )}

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
                      hook: artifact.selectedPost || topCandidate.postText,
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
            {artifact.candidates.map((cand, idx) => {
              const isSelected = artifact.selectedPost === cand.postText;
              return (
                <div
                  key={idx}
                  className={`rounded-lg border p-4 ${
                    isSelected
                      ? 'border-emerald-500/50 bg-[#111827]'
                      : 'border-slate-800 bg-[#111827]/80'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                    <span
                      className={
                        cand.verdict === 'publish'
                          ? 'text-emerald-400 font-semibold'
                          : 'text-red-400'
                      }
                    >
                      {cand.verdict === 'publish' ? 'Publish Approved' : 'Rejected by Critic'} ·{' '}
                      {cand.criticScore}/10
                      {isSelected ? ' · Active Selected' : ''}
                    </span>
                    <span className="text-slate-400">{cand.charCount} / 230 chars</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-100">{cand.postText}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
                    <p className="text-xs text-slate-400">Reason: {cand.reason}</p>
                    {onStateUpdate && !isSelected && (
                      <button
                        type="button"
                        disabled={applyingIdx === idx}
                        onClick={() => void handleUseCandidate(idx, cand.postText)}
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap"
                      >
                        {applyingIdx === idx ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        <span>Use This Take</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

