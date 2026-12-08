import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CaptionSegment,
  Engine1Artifact,
  Engine2Artifact,
  Engine3Artifact,
  Engine4Artifact,
  EngineId,
  PipelineRun,
  StudioState,
} from '../types.ts';
import { patchRunArtifactApi, updateRunContentApi } from '../lib/api.ts';
import { CreativeDirectionBanner } from './CreativeDirectionBanner.tsx';
import { VoiceoverStudioSelector } from './VoiceoverStudioSelector.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';
import type { GeminiVoiceName, VoiceoverTierId } from '../lib/voiceoverCatalog.ts';

interface PromotePayload {
  engineId: EngineId;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  notes: string;
}

function buildPreviewSegments(script: string, rateStr: string): CaptionSegment[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  const speedMultiplier = rateStr.includes('+8') ? 1.08 : 1.0;
  const secPerWord = 0.36 / speedMultiplier;
  let cursor = 0;
  return words.map((word) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + secPerWord).toFixed(2));
    cursor += secPerWord;
    return { word, startSec, endSec };
  });
}

function pickBestBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const preferred = [
    'Google US English',
    'Microsoft Christopher',
    'Daniel',
    'Samantha',
    'Alex',
  ];
  for (const name of preferred) {
    const match = voices.find((v) => v.name.includes(name));
    if (match) return match;
  }
  return voices.find((v) => v.lang.startsWith('en')) ?? voices[0] ?? null;
}

function formatCameraMotionCue(raw: string | undefined): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Slow Push-In';
  if (/ffmpeg|-vf|zoompan|scale=|crop=|min\(zoom/i.test(cleaned)) {
    if (/zoom.*in|zoom\+|min\(zoom/i.test(cleaned)) return 'Slow Zoom In';
    if (/zoom.*out|zoom-/i.test(cleaned)) return 'Slow Pull-Out';
    if (/pan|x=|iw\//i.test(cleaned)) return 'Pan Across Frame';
    return 'Ken Burns Push-In';
  }
  return cleaned.length > 26 ? `${cleaned.slice(0, 24).trim()}…` : cleaned;
}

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

export const Engine2Preview: React.FC<{
  run?: PipelineRun;
  artifact: Engine2Artifact;
  onStateUpdate?: (next: StudioState) => void;
}> = ({ run, artifact, onStateUpdate }) => {
  const [boardLook, setBoardLook] = useState<'director-noir' | 'classic-print'>('director-noir');
  const [voTier, setVoTier] = useState<VoiceoverTierId>('gemini-flash-lite-tts');
  const [voPersona, setVoPersona] = useState<GeminiVoiceName>('Charon');
  const [editingComic, setEditingComic] = useState(false);
  const [scriptEdit, setScriptEdit] = useState(artifact.narrationScript);
  const [titleEdit, setTitleEdit] = useState(artifact.youtubeTitle);
  const [ctaEdit, setCtaEdit] = useState(artifact.posterPrintCta);
  const [savingComic, setSavingComic] = useState(false);

  useEffect(() => {
    setScriptEdit(artifact.narrationScript);
    setTitleEdit(artifact.youtubeTitle);
    setCtaEdit(artifact.posterPrintCta);
    setEditingComic(false);
  }, [run?.id, artifact.narrationScript, artifact.youtubeTitle, artifact.posterPrintCta]);

  const palette = artifact.creativeDirection?.palette ?? {
    bgPrimary: '#09090B',
    bgSecondary: '#18181B',
    accentPrimary: '#E11D48',
    accentSecondary: '#FBBF24',
    inkText: '#FAFAF9',
  };

  return (
    <div className="space-y-6">
      <CreativeDirectionBanner
        creativeDirection={artifact.creativeDirection}
        scriptPolish={artifact.scriptPolish}
      />

      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs text-slate-400">
              {artifact.eraAndTheme} · {artifact.wordCount} spoken words
            </p>
            <h3 className="mt-1 text-lg font-bold text-slate-100">{artifact.episodeTitle}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs text-emerald-400 whitespace-nowrap">
              6 Graphic Panels Ready
            </span>
            {run && onStateUpdate && (
              <button
                type="button"
                onClick={() => setEditingComic((v) => !v)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{editingComic ? 'Cancel' : 'Edit Script & AI'}</span>
              </button>
            )}
          </div>
        </div>

        {editingComic && run && onStateUpdate ? (
          <div className="space-y-3 rounded-md border border-emerald-500/30 bg-[#0A0E17] p-3.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-400">Narration Script</label>
                <AiRewriteButton
                  compact
                  currentText={scriptEdit}
                  fieldLabel="Vintage Comic Narration"
                  agentName="Otto Halftone"
                  agentRole="Comic Storyboarder"
                  context={`Episode: ${artifact.episodeTitle}`}
                  engineId="vintage-comic"
                  onApply={setScriptEdit}
                  onStateUpdate={onStateUpdate}
                />
              </div>
              <textarea
                rows={5}
                value={scriptEdit}
                onChange={(e) => setScriptEdit(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#111827] p-2.5 text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-400">YouTube Title</label>
                  <AiRewriteButton
                    compact
                    currentText={titleEdit}
                    fieldLabel="Comic YouTube Title"
                    engineId="vintage-comic"
                    onApply={setTitleEdit}
                    onStateUpdate={onStateUpdate}
                  />
                </div>
                <input
                  type="text"
                  value={titleEdit}
                  onChange={(e) => setTitleEdit(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-400">Print-on-Demand CTA</label>
                  <AiRewriteButton
                    compact
                    currentText={ctaEdit}
                    fieldLabel="Print-on-Demand CTA"
                    engineId="vintage-comic"
                    onApply={setCtaEdit}
                    onStateUpdate={onStateUpdate}
                  />
                </div>
                <input
                  type="text"
                  value={ctaEdit}
                  onChange={(e) => setCtaEdit(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingComic}
                onClick={async () => {
                  setSavingComic(true);
                  try {
                    const updated = await patchRunArtifactApi(
                      run.id,
                      {
                        narrationScript: scriptEdit.trim(),
                        youtubeTitle: titleEdit.trim(),
                        posterPrintCta: ctaEdit.trim(),
                      },
                      'Edited Vintage Comic narration & packaging.'
                    );
                    onStateUpdate(updated);
                    setEditingComic(false);
                  } finally {
                    setSavingComic(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {savingComic ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                <span>Save Comic Copy</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-slate-200">{artifact.narrationScript}</p>
            <p className="border-t border-slate-800 pt-3 font-mono text-xs text-slate-400">
              YouTube Title: <span className="text-slate-200">{artifact.youtubeTitle}</span> · Tags:{' '}
              {artifact.tags.join(', ')}
            </p>
          </>
        )}
      </div>

      <VoiceoverStudioSelector
        scriptText={artifact.narrationScript}
        engineId="vintage-comic"
        scriptPolish={artifact.scriptPolish}
        selectedTier={voTier}
        selectedVoice={voPersona}
        onTierChange={setVoTier}
        onVoiceChange={setVoPersona}
      />

      {/* 6-Panel Director Noir Manga / Classic Halftone Storyboard */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-200">
            6-Panel Visual Storyboard (FFmpeg Ken Burns Directives)
          </h4>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0A0E17] p-1">
              <button
                type="button"
                onClick={() => setBoardLook('director-noir')}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  boardLook === 'director-noir'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Director Noir Cut
              </button>
              <button
                type="button"
                onClick={() => setBoardLook('classic-print')}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  boardLook === 'classic-print'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Classic Halftone
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {artifact.panels.map((panel) =>
            boardLook === 'director-noir' ? (
              <div
                key={panel.panelNumber}
                className="relative flex flex-col justify-between overflow-hidden rounded-md border p-4"
                style={{
                  background: `linear-gradient(160deg, ${palette.bgPrimary} 0%, ${palette.bgSecondary} 100%)`,
                  borderColor: `${palette.accentPrimary}50`,
                }}
              >
                {/* Halftone / brutalist corner accent */}
                <div
                  className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rotate-45 opacity-20"
                  style={{ backgroundColor: palette.accentPrimary }}
                />
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span style={{ color: palette.accentPrimary }} className="font-bold whitespace-nowrap shrink-0">
                      PANEL 0{panel.panelNumber}
                    </span>
                    <span className="truncate text-slate-400" title={panel.cameraMotion}>
                      {formatCameraMotionCue(panel.cameraMotion)}
                    </span>
                  </div>

                  <div
                    className="border-y py-1.5 text-xs font-semibold tracking-wide"
                    style={{
                      borderColor: `${palette.accentSecondary}45`,
                      color: palette.accentSecondary,
                    }}
                  >
                    {panel.narrationBanner}
                  </div>

                  <p className="text-xs leading-relaxed text-slate-300">
                    {panel.sceneDescription}
                  </p>
                </div>

                <div
                  className="relative z-10 mt-3 rounded border bg-black/55 p-3"
                  style={{ borderColor: `${palette.accentPrimary}45` }}
                >
                  <p
                    className="font-mono text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: palette.accentPrimary }}
                  >
                    {panel.speaker}
                  </p>
                  <p className="mt-1 text-xs font-semibold leading-snug text-slate-100">
                    "{panel.speechBubble}"
                  </p>
                </div>
              </div>
            ) : (
              <div
                key={panel.panelNumber}
                className="comic-paper relative flex flex-col justify-between rounded border-2 border-slate-900 p-3.5 text-slate-900 shadow-sm"
              >
                <div className="comic-halftone pointer-events-none absolute inset-0 opacity-35" />
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] font-semibold text-slate-800">
                    <span className="whitespace-nowrap shrink-0">PANEL 0{panel.panelNumber}</span>
                    <span className="truncate" title={panel.cameraMotion}>
                      {formatCameraMotionCue(panel.cameraMotion)}
                    </span>
                  </div>

                  <div className="rounded-sm bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-amber-100">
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
            )
          )}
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

export const Engine4Preview: React.FC<{
  run?: PipelineRun;
  artifact: Engine4Artifact;
  onStateUpdate?: (next: StudioState) => void;
}> = ({ run, artifact, onStateUpdate }) => {
  const [viewMode, setViewMode] = useState<'rendered' | 'markdown'>('rendered');
  const [copiedMd, setCopiedMd] = useState(false);
  const [editingSeo, setEditingSeo] = useState(false);
  const [seoTitleEdit, setSeoTitleEdit] = useState(artifact.pageTitle);
  const [seoMetaEdit, setSeoMetaEdit] = useState(artifact.metaDescription);
  const [seoVerdictEdit, setSeoVerdictEdit] = useState(artifact.introVerdict);
  const [savingSeo, setSavingSeo] = useState(false);

  useEffect(() => {
    setSeoTitleEdit(artifact.pageTitle);
    setSeoMetaEdit(artifact.metaDescription);
    setSeoVerdictEdit(artifact.introVerdict);
    setEditingSeo(false);
  }, [run?.id, artifact.pageTitle, artifact.metaDescription, artifact.introVerdict]);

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
      <CreativeDirectionBanner
        creativeDirection={artifact.creativeDirection}
        scriptPolish={artifact.scriptPolish}
      />

      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs text-slate-400">
            /{artifact.slug} · Keyword: {artifact.targetKeyword}
          </p>
          <h3 className="mt-1 text-lg font-bold text-slate-100">{artifact.pageTitle}</h3>
          <p className="mt-1 text-xs text-slate-400">{artifact.metaDescription}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {run && onStateUpdate && (
            <button
              type="button"
              onClick={() => setEditingSeo((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{editingSeo ? 'Close Edit' : 'Edit & AI'}</span>
            </button>
          )}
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

      {editingSeo && run && onStateUpdate && (
        <div className="rounded-lg border border-emerald-500/35 bg-[#0A0E17] p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-400">Page Title</label>
                <AiRewriteButton
                  compact
                  currentText={seoTitleEdit}
                  fieldLabel="SEO Page Title"
                  engineId="seo-directory"
                  onApply={setSeoTitleEdit}
                  onStateUpdate={onStateUpdate}
                />
              </div>
              <input
                type="text"
                value={seoTitleEdit}
                onChange={(e) => setSeoTitleEdit(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-400">Meta Description</label>
                <AiRewriteButton
                  compact
                  currentText={seoMetaEdit}
                  fieldLabel="SEO Meta Description"
                  engineId="seo-directory"
                  onApply={setSeoMetaEdit}
                  onStateUpdate={onStateUpdate}
                />
              </div>
              <input
                type="text"
                value={seoMetaEdit}
                onChange={(e) => setSeoMetaEdit(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-slate-400">Intro Verdict</label>
              <AiRewriteButton
                compact
                currentText={seoVerdictEdit}
                fieldLabel="SEO Intro Verdict"
                engineId="seo-directory"
                onApply={setSeoVerdictEdit}
                onStateUpdate={onStateUpdate}
              />
            </div>
            <textarea
              rows={3}
              value={seoVerdictEdit}
              onChange={(e) => setSeoVerdictEdit(e.target.value)}
              className="w-full rounded border border-slate-700 bg-[#111827] p-2.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingSeo}
              onClick={async () => {
                setSavingSeo(true);
                try {
                  const updated = await patchRunArtifactApi(
                    run.id,
                    {
                      pageTitle: seoTitleEdit.trim(),
                      metaDescription: seoMetaEdit.trim(),
                      introVerdict: seoVerdictEdit.trim(),
                    },
                    'Updated SEO directory title, meta description & intro verdict.'
                  );
                  onStateUpdate(updated);
                  setEditingSeo(false);
                } finally {
                  setSavingSeo(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {savingSeo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Save SEO Copy</span>
            </button>
          </div>
        </div>
      )}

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
