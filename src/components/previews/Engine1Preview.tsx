import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Check, Copy, Edit3, Eye, Loader2, Pause, Play, RotateCcw, Save, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { CaptionSegment, Engine1Artifact, PipelineRun, StudioState } from '../../types.ts';
import { patchRunArtifactApi, updateRunContentApi } from '../../lib/api.ts';
import { CreativeDirectionBanner } from '../CreativeDirectionBanner.tsx';
import { VoiceoverStudioSelector } from '../VoiceoverStudioSelector.tsx';
import { AiRewriteButton } from '../AiRewriteButton.tsx';
import type { GeminiVoiceName, VoiceoverTierId } from '../../lib/voiceoverCatalog.ts';
import { buildPreviewSegments, pickBestBrowserVoice, type PromotePayload } from './shared.ts';

export const Engine1Preview: React.FC<{
  run: PipelineRun;
  artifact: Engine1Artifact;
  onPromoteWinner: (payload: PromotePayload) => Promise<void>;
  onStateUpdate?: (next: StudioState) => void;
}> = ({ run, artifact, onPromoteWinner, onStateUpdate }) => {
  const [previewDraftIdx, setPreviewDraftIdx] = useState<number>(
    artifact.winningDraftIndex ?? 0
  );
  const [playing, setPlaying] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [promoted, setPromoted] = useState(false);
  const [copiedComment, setCopiedComment] = useState(false);
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);
  const [applyingDraftId, setApplyingDraftId] = useState<string | null>(null);
  const [voTier, setVoTier] = useState<VoiceoverTierId>('gemini-flash-lite-tts');
  const [voPersona, setVoPersona] = useState<GeminiVoiceName>('Puck');
  const [studioAudioUrl, setStudioAudioUrl] = useState<string | null>(null);
  const [editingDraftIdx, setEditingDraftIdx] = useState<number | null>(null);
  const [draftHookEdit, setDraftHookEdit] = useState('');
  const [draftScriptEdit, setDraftScriptEdit] = useState('');
  const [savingDraftEdit, setSavingDraftEdit] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitleEdit, setMetaTitleEdit] = useState(artifact.youtubeTitle);
  const [metaCommentEdit, setMetaCommentEdit] = useState(artifact.pinnedComment);
  const [savingMetaEdit, setSavingMetaEdit] = useState(false);
  const [confirmDeleteDraftId, setConfirmDeleteDraftId] = useState<string | null>(null);
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeDraft =
    artifact.drafts[previewDraftIdx] ??
    artifact.drafts[artifact.winningDraftIndex] ??
    artifact.drafts[0];

  const segments = useMemo(() => {
    if (
      previewDraftIdx === artifact.winningDraftIndex &&
      artifact.captionSegments.length > 0
    ) {
      return artifact.captionSegments;
    }
    return buildPreviewSegments(activeDraft?.script ?? '', artifact.ttsRate);
  }, [
    previewDraftIdx,
    artifact.winningDraftIndex,
    artifact.captionSegments,
    activeDraft?.script,
    artifact.ttsRate,
  ]);

  const totalDuration =
    segments.length > 0 ? segments[segments.length - 1].endSec : 10;

  const stopAllAudio = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setVoiceActive(false);
  }, []);

  // Stop speech cleanly on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  useEffect(() => {
    setPreviewDraftIdx(artifact.winningDraftIndex ?? 0);
    setPlaying(false);
    setCurrentTime(0);
    setPromoted(false);
    setEditingDraftIdx(null);
    setEditingMeta(false);
    setMetaTitleEdit(artifact.youtubeTitle);
    setMetaCommentEdit(artifact.pinnedComment);
    stopAllAudio();
  }, [run.id, artifact.winningDraftIndex, artifact.youtubeTitle, artifact.pinnedComment, stopAllAudio]);

  useEffect(() => {
    if (!playing) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    timerRef.current = window.setInterval(() => {
      if (studioAudioUrl && audioRef.current && !audioRef.current.paused) {
        const t = audioRef.current.currentTime;
        const dur =
          Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0
            ? audioRef.current.duration
            : totalDuration;
        const mapped = (t / dur) * totalDuration;
        setCurrentTime(Math.min(totalDuration, Number(mapped.toFixed(2))));
        return;
      }
      setCurrentTime((prev) => {
        const next = Number((prev + 0.08).toFixed(2));
        if (next >= totalDuration) {
          setPlaying(false);
          stopAllAudio();
          return totalDuration;
        }
        return next;
      });
    }, 80);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [playing, totalDuration, studioAudioUrl, stopAllAudio]);

  const startVoiceFromTime = useCallback(
    (startSec: number) => {
      if (!activeDraft) return;
      // Prefer synthesized Studio WAV when available
      if (studioAudioUrl && audioRef.current) {
        const el = audioRef.current;
        const dur =
          Number.isFinite(el.duration) && el.duration > 0 ? el.duration : totalDuration;
        el.currentTime = Math.min(dur, (startSec / Math.max(1, totalDuration)) * dur);
        void el
          .play()
          .then(() => {
            setVoiceActive(true);
            setPlaying(true);
          })
          .catch(() => {
            setVoiceActive(false);
          });
        return;
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const remainingText = segments
        .filter((s) => s.endSec >= startSec)
        .map((s) => s.word)
        .join(' ');
      const toSpeak = remainingText || activeDraft.script;
      if (!toSpeak) return;

      const utter = new SpeechSynthesisUtterance(toSpeak);
      const voice = pickBestBrowserVoice();
      if (voice) utter.voice = voice;
      utter.rate = artifact.ttsRate.includes('+8') ? 1.08 : 1.0;
      utter.onend = () => {
        setVoiceActive(false);
      };
      utter.onerror = () => {
        setVoiceActive(false);
      };
      window.speechSynthesis.speak(utter);
      setVoiceActive(true);
      setPlaying(true);
    },
    [activeDraft, artifact.ttsRate, segments, studioAudioUrl, totalDuration]
  );

  const handleToggleCaptionsPlay = () => {
    if (playing) {
      setPlaying(false);
      stopAllAudio();
    } else {
      const startFrom = currentTime >= totalDuration - 0.15 ? 0 : currentTime;
      setCurrentTime(startFrom);
      if (studioAudioUrl && audioRef.current) {
        startVoiceFromTime(startFrom);
      } else {
        setPlaying(true);
      }
    }
  };

  const handleToggleVoiceReadout = () => {
    if (voiceActive || (playing && studioAudioUrl)) {
      stopAllAudio();
      setPlaying(false);
      return;
    }
    const startFrom = currentTime >= totalDuration - 0.15 ? 0 : currentTime;
    setCurrentTime(startFrom);
    startVoiceFromTime(startFrom);
  };

  const handleReset = () => {
    setPlaying(false);
    setCurrentTime(0);
    stopAllAudio();
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
  };

  const handleSelectDraftForPreview = (idx: number) => {
    stopAllAudio();
    setPlaying(false);
    setCurrentTime(0);
    setPreviewDraftIdx(idx);
  };

  const handleApplyDraftAsActive = async (draftIdx: number) => {
    const chosen = artifact.drafts[draftIdx];
    if (!chosen) return;
    setApplyingDraftId(chosen.id);
    try {
      const updated = await updateRunContentApi(run.id, {
        hook: chosen.hook,
        body: chosen.script,
      });
      onStateUpdate?.(updated);
      setPreviewDraftIdx(draftIdx);
    } finally {
      setApplyingDraftId(null);
    }
  };

  const handleDeleteDraft = async (draftIdx: number) => {
    const target = artifact.drafts[draftIdx];
    if (!target || !onStateUpdate || artifact.drafts.length <= 1) return;
    if (confirmDeleteDraftId !== target.id) {
      setConfirmDeleteDraftId(target.id);
      return;
    }
    setDeletingDraftId(target.id);
    try {
      const nextDrafts = artifact.drafts.filter((_, i) => i !== draftIdx);
      const nextWinningIdx =
        draftIdx < artifact.winningDraftIndex
          ? artifact.winningDraftIndex - 1
          : Math.min(artifact.winningDraftIndex, nextDrafts.length - 1);
      const updated = await patchRunArtifactApi(
        run.id,
        { drafts: nextDrafts, winningDraftIndex: Math.max(0, nextWinningIdx) },
        `Deleted Writers' Room Draft ${draftIdx + 1}.`
      );
      onStateUpdate(updated);
      setConfirmDeleteDraftId(null);
      if (editingDraftIdx === draftIdx) setEditingDraftIdx(null);
      if (previewDraftIdx >= nextDrafts.length) {
        setPreviewDraftIdx(Math.max(0, nextDrafts.length - 1));
      } else if (draftIdx < previewDraftIdx) {
        setPreviewDraftIdx((p) => Math.max(0, p - 1));
      }
    } finally {
      setDeletingDraftId(null);
    }
  };

  const activeWordIdx = segments.findIndex(
    (seg) => currentTime >= seg.startSec && currentTime <= seg.endSec
  );

  const handlePromote = async () => {
    if (!activeDraft) return;
    await onPromoteWinner({
      engineId: 'satire-commentary',
      hook: activeDraft.hook,
      scriptSnippet: activeDraft.script,
      criticScore: activeDraft.criticScore,
      notes: `${run.sourceCommunity} · ${artifact.angle}`,
    });
    setPromoted(true);
  };

  const handleCopyComment = async () => {
    await navigator.clipboard.writeText(artifact.pinnedComment);
    setCopiedComment(true);
    setTimeout(() => setCopiedComment(false), 1800);
  };

  const palette = artifact.creativeDirection?.palette ?? {
    bgPrimary: '#06080F',
    bgSecondary: '#111421',
    accentPrimary: '#FF2A5F',
    accentSecondary: '#38BDF8',
    inkText: '#F8FAFC',
  };
  const pct = Math.min(1, Math.max(0, currentTime / Math.max(1, totalDuration)));
  const activeBeat = useMemo(() => {
    const beats = artifact.creativeDirection?.sceneBeats ?? [];
    if (!beats.length) return null;
    let picked = beats[0];
    for (const b of beats) {
      if (pct >= b.startPct) picked = b;
    }
    return picked;
  }, [artifact.creativeDirection?.sceneBeats, pct]);

  const emphasisSet = useMemo(
    () =>
      new Set(
        (artifact.scriptPolish?.emphasisWords ?? []).map((w) =>
          w.toLowerCase().replace(/[^a-z0-9]/g, '')
        )
      ),
    [artifact.scriptPolish?.emphasisWords]
  );

  return (
    <div className="space-y-6">
      <CreativeDirectionBanner
        creativeDirection={artifact.creativeDirection}
        scriptPolish={artifact.scriptPolish}
      />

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
            {activeDraft && run.status !== 'aborted' && (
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

      {/* 2-Column Split: Interactive Writers' Room Drafts + 9:16 Cinema Preview & VO Selector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-200">
              Writers' Room Drafts & Critic Scores
            </h4>
            <span className="font-mono text-[11px] text-slate-400">
              Click any draft to preview or activate
            </span>
          </div>

          <div className="space-y-3">
            {artifact.drafts.map((draft, idx) => {
              const isWinner = idx === artifact.winningDraftIndex;
              const isPreviewing = idx === previewDraftIdx;
              const isApplying = applyingDraftId === draft.id;
              const isEditingThis = editingDraftIdx === idx;
              return (
                <div
                  key={draft.id}
                  onClick={() => {
                    if (!isEditingThis) handleSelectDraftForPreview(idx);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (!isEditingThis && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      handleSelectDraftForPreview(idx);
                    }
                  }}
                  className={`cursor-pointer rounded-lg border p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                    isPreviewing
                      ? 'border-emerald-500/60 bg-[#111827]'
                      : isWinner
                        ? 'border-emerald-500/30 bg-[#111827]/90 hover:border-emerald-500/50'
                        : 'border-slate-800 bg-[#111827]/70 hover:border-slate-600'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-slate-300 tabular-nums">
                      Pass {draft.passNumber} · Draft {idx + 1} · {draft.wordCount} words
                      {isWinner ? ' · Active Winner' : ''}
                      {isPreviewing && !isWinner ? ' · Previewing' : ''}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        draft.criticScore >= 8 ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      Critic Score: {draft.criticScore}/10
                    </span>
                  </div>

                  {isEditingThis ? (
                    <div
                      className="mt-3 space-y-2.5 rounded-md border border-emerald-500/30 bg-[#0A0E17] p-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] text-slate-400">3s Hook</label>
                          <AiRewriteButton
                            compact
                            currentText={draftHookEdit}
                            fieldLabel={`Draft ${idx + 1} · 3s Hook`}
                            agentName="Bram Monotone"
                            agentRole="Deadpan Scriptwriter"
                            context={`Topic: ${run.topicTitle}\nAngle: ${artifact.angle}`}
                            engineId="satire-commentary"
                            onApply={setDraftHookEdit}
                            onStateUpdate={onStateUpdate}
                          />
                        </div>
                        <input
                          type="text"
                          value={draftHookEdit}
                          onChange={(e) => setDraftHookEdit(e.target.value)}
                          className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] text-slate-400">Script Body</label>
                          <AiRewriteButton
                            compact
                            currentText={draftScriptEdit}
                            fieldLabel={`Draft ${idx + 1} · Satire Script`}
                            agentName="Bram Monotone"
                            agentRole="Deadpan Scriptwriter"
                            context={`Topic: ${run.topicTitle}\nHook: ${draftHookEdit}`}
                            engineId="satire-commentary"
                            onApply={setDraftScriptEdit}
                            onStateUpdate={onStateUpdate}
                          />
                        </div>
                        <textarea
                          rows={5}
                          value={draftScriptEdit}
                          onChange={(e) => setDraftScriptEdit(e.target.value)}
                          className="w-full rounded border border-slate-700 bg-[#111827] p-2.5 text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingDraftIdx(null)}
                          className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingDraftEdit}
                          onClick={async () => {
                            if (!onStateUpdate) return;
                            setSavingDraftEdit(true);
                            try {
                              const nextDrafts = artifact.drafts.map((d, dIdx) =>
                                dIdx === idx
                                  ? {
                                      ...d,
                                      hook: draftHookEdit.trim(),
                                      script: draftScriptEdit.trim(),
                                      wordCount: draftScriptEdit
                                        .trim()
                                        .split(/\s+/)
                                        .filter(Boolean).length,
                                    }
                                  : d
                              );
                              const updated = await patchRunArtifactApi(
                                run.id,
                                { drafts: nextDrafts },
                                `Edited Writers' Room Draft ${idx + 1}.`
                              );
                              onStateUpdate(updated);
                              setEditingDraftIdx(null);
                            } finally {
                              setSavingDraftEdit(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {savingDraftEdit ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Save className="h-3 w-3" />
                          )}
                          <span>Save Draft</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="mt-2 text-xs font-medium text-slate-400">
                        3s Hook: <span className="text-slate-200">"{draft.hook}"</span>
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-slate-100">{draft.script}</p>
                    </>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
                    <p className="flex-1 text-xs text-slate-400">
                      Critic Note: {draft.criticFeedback}
                    </p>
                    <div
                      className="flex flex-wrap items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onStateUpdate && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingDraftIdx(null);
                            } else {
                              setDraftHookEdit(draft.hook);
                              setDraftScriptEdit(draft.script);
                              setEditingDraftIdx(idx);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>{isEditingThis ? 'Close' : 'Edit & AI'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectDraftForPreview(idx)}
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          isPreviewing
                            ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                            : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-slate-500 hover:text-white'
                        }`}
                      >
                        <Eye className="h-3 w-3" />
                        <span>{isPreviewing ? 'In Preview' : 'Preview'}</span>
                      </button>

                      {!isWinner && onStateUpdate && (
                        <button
                          type="button"
                          disabled={isApplying}
                          onClick={() => void handleApplyDraftAsActive(idx)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50 whitespace-nowrap"
                        >
                          {isApplying ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          <span>Use as Winner</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(draft.script);
                          setCopiedDraftId(draft.id);
                          setTimeout(() => setCopiedDraftId(null), 1600);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap"
                      >
                        {copiedDraftId === draft.id ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedDraftId === draft.id ? 'Copied' : 'Copy'}</span>
                      </button>

                      {onStateUpdate && (
                        <button
                          type="button"
                          disabled={artifact.drafts.length <= 1 || deletingDraftId === draft.id}
                          onClick={() => void handleDeleteDraft(idx)}
                          onBlur={() => {
                            if (confirmDeleteDraftId === draft.id) {
                              setConfirmDeleteDraftId(null);
                            }
                          }}
                          title={
                            artifact.drafts.length <= 1
                              ? 'Keep at least 1 draft in this run (delete the whole run above to remove all)'
                              : confirmDeleteDraftId === draft.id
                                ? 'Click again to confirm deleting this draft'
                                : 'Delete this draft'
                          }
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap ${
                            confirmDeleteDraftId === draft.id
                              ? 'border-red-500 bg-red-600/30 text-red-100'
                              : 'border-red-500/35 bg-red-950/20 text-red-300 hover:border-red-500/60 hover:bg-red-950/40'
                          }`}
                        >
                          {deletingDraftId === draft.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          <span>
                            {confirmDeleteDraftId === draft.id ? 'Confirm?' : 'Delete'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 9:16 Unified Anime/Noir/Brutalist Vertical Preview + Studio VO Selector */}
        <div className="space-y-4 xl:col-span-5">
          <h4 className="text-sm font-semibold text-slate-200">
            9:16 Director Preview & Voiceover Studio
          </h4>

          <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-4">
            {/* Hidden synced Studio Audio element when WAV is ready */}
            {studioAudioUrl && (
              <audio
                ref={audioRef}
                src={studioAudioUrl}
                onEnded={() => {
                  setVoiceActive(false);
                  setPlaying(false);
                  setCurrentTime(totalDuration);
                }}
              />
            )}

            {/* Stylized Anime / Cyberpunk / Dark Noir Brutalist 9:16 Safe Frame */}
            <div
              className="relative mx-auto flex aspect-[9/16] max-h-[410px] flex-col justify-between overflow-hidden rounded-lg border p-5"
              style={{
                background: `radial-gradient(circle at 80% 18%, ${palette.accentPrimary}26, transparent 48%), linear-gradient(180deg, ${palette.bgPrimary} 0%, ${palette.bgSecondary} 55%, ${palette.bgPrimary} 100%)`,
                borderColor: `${palette.accentPrimary}55`,
              }}
            >
              {/* Brutalist architectural grid overlay */}
              <div
                className="pointer-events-none absolute inset-0 opacity-20"
                style={{
                  backgroundImage: `linear-gradient(${palette.accentSecondary}33 1px, transparent 1px), linear-gradient(90deg, ${palette.accentSecondary}33 1px, transparent 1px)`,
                  backgroundSize: '28px 28px',
                }}
              />
              {/* Scanline atmospheric finish */}
              <div
                className="pointer-events-none absolute inset-0 opacity-15"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(0deg, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 1px, transparent 1px, transparent 4px)',
                }}
              />

              {/* Top HUD Bar */}
              <div className="relative z-10 flex items-center justify-between font-mono text-[10px] tabular-nums">
                <span style={{ color: palette.accentSecondary }}>
                  {activeBeat?.beatLabel ?? '01 · COLD OPEN'}
                </span>
                <span className="text-slate-300">
                  {studioAudioUrl ? `WAV · ${voPersona}` : artifact.ttsVoice}
                </span>
              </div>

              {/* Brutalist Focal Callout */}
              {activeBeat && (
                <div
                  className="relative z-10 mt-2 border-y py-1.5 text-center font-mono text-[10px] tracking-widest"
                  style={{
                    borderColor: `${palette.accentPrimary}55`,
                    color: palette.accentPrimary,
                  }}
                >
                  {activeBeat.focalCaption}
                </div>
              )}

              {/* Kinetic Caption Centerpiece */}
              <div className="relative z-10 my-auto text-center">
                <p
                  className="font-display text-2xl font-extrabold leading-tight tracking-tight"
                  style={{ color: palette.inkText }}
                >
                  {activeWordIdx >= 0 ? (
                    segments
                      .slice(Math.max(0, activeWordIdx - 2), activeWordIdx + 3)
                      .map((seg, offset) => {
                        const realIdx = Math.max(0, activeWordIdx - 2) + offset;
                        const active = realIdx === activeWordIdx;
                        const cleanWord = seg.word.toLowerCase().replace(/[^a-z0-9]/g, '');
                        const isEmphasis = emphasisSet.has(cleanWord);
                        return (
                          <span
                            key={`${seg.word}-${realIdx}`}
                            className={`mx-1 inline-block transition-transform duration-100 ${
                              active ? 'scale-110' : 'opacity-80'
                            }`}
                            style={{
                              color: active
                                ? palette.accentPrimary
                                : isEmphasis
                                  ? palette.accentSecondary
                                  : palette.inkText,
                              textShadow: active
                                ? `0 0 18px ${palette.accentPrimary}80`
                                : 'none',
                            }}
                          >
                            {seg.word}
                          </span>
                        );
                      })
                  ) : (
                    <span className="text-base font-semibold leading-snug text-slate-200">
                      {activeDraft?.hook ?? 'Press Play to preview kinetic captions'}
                    </span>
                  )}
                </p>
                {activeBeat && (
                  <p className="mt-3 font-mono text-[10px] text-slate-400">
                    {activeBeat.shotType}
                  </p>
                )}
              </div>

              {/* Timeline Progress Bar */}
              <div className="relative z-10 space-y-1.5">
                <div className="h-1 w-full overflow-hidden rounded bg-slate-800/90">
                  <div
                    className="h-full transition-all duration-100"
                    style={{
                      width: `${Math.min(100, pct * 100)}%`,
                      backgroundColor: palette.accentPrimary,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                  <span>{currentTime.toFixed(1)}s</span>
                  <span>
                    {artifact.creativeDirection?.stylePillar ?? 'anime-noir'}
                  </span>
                  <span>{totalDuration.toFixed(1)}s</span>
                </div>
              </div>
            </div>

            {/* Player Controls (Bulletproof Pause/Stop/Resume!) */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleToggleCaptionsPlay}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{playing ? 'Pause' : 'Play Captions'}</span>
              </button>
              <button
                type="button"
                onClick={handleToggleVoiceReadout}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  voiceActive
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-slate-500'
                }`}
              >
                {voiceActive ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>Pause Voice</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>{studioAudioUrl ? 'Play Studio VO' : 'Voice Readout'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                aria-label="Reset playback"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* YouTube Metadata & Pinned Affiliate Hook (Editable + AI Rewrite) */}
            <div className="space-y-3 border-t border-slate-800 pt-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-300">Packaging Metadata</span>
                {onStateUpdate && (
                  <button
                    type="button"
                    onClick={() => {
                      setMetaTitleEdit(artifact.youtubeTitle);
                      setMetaCommentEdit(artifact.pinnedComment);
                      setEditingMeta((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>{editingMeta ? 'Cancel' : 'Edit & AI Rewrite'}</span>
                  </button>
                )}
              </div>

              {editingMeta ? (
                <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#0A0E17] p-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] text-slate-400">YouTube Shorts Title</label>
                      <AiRewriteButton
                        compact
                        currentText={metaTitleEdit}
                        fieldLabel="YouTube Shorts Title"
                        agentName="Zed Clickhook"
                        agentRole="Metadata & Affiliate Packager"
                        context={`Topic: ${run.topicTitle}\nAngle: ${artifact.angle}`}
                        engineId="satire-commentary"
                        onApply={setMetaTitleEdit}
                        onStateUpdate={onStateUpdate}
                      />
                    </div>
                    <input
                      type="text"
                      value={metaTitleEdit}
                      onChange={(e) => setMetaTitleEdit(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] text-slate-400">Pinned Top Comment</label>
                      <AiRewriteButton
                        compact
                        currentText={metaCommentEdit}
                        fieldLabel="Pinned Affiliate Comment"
                        agentName="Zed Clickhook"
                        agentRole="Metadata & Affiliate Packager"
                        context={`Title: ${metaTitleEdit}`}
                        engineId="satire-commentary"
                        onApply={setMetaCommentEdit}
                        onStateUpdate={onStateUpdate}
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={metaCommentEdit}
                      onChange={(e) => setMetaCommentEdit(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-[#111827] p-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingMetaEdit}
                      onClick={async () => {
                        if (!onStateUpdate) return;
                        setSavingMetaEdit(true);
                        try {
                          const updated = await patchRunArtifactApi(
                            run.id,
                            {
                              youtubeTitle: metaTitleEdit.trim(),
                              pinnedComment: metaCommentEdit.trim(),
                            },
                            'Updated YouTube Title & Pinned Affiliate Comment.'
                          );
                          onStateUpdate(updated);
                          setEditingMeta(false);
                        } finally {
                          setSavingMetaEdit(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {savingMetaEdit ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      <span>Save Metadata</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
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
                </>
              )}
            </div>
          </div>

          <VoiceoverStudioSelector
            scriptText={activeDraft?.script ?? ''}
            engineId="satire-commentary"
            scriptPolish={artifact.scriptPolish}
            selectedTier={voTier}
            selectedVoice={voPersona}
            onTierChange={setVoTier}
            onVoiceChange={setVoPersona}
            onStudioAudioReady={(url) => setStudioAudioUrl(url)}
            compact
          />
        </div>
      </div>
    </div>
  );
};

