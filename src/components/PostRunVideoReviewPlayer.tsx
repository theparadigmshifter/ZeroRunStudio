import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type { CaptionSegment, PipelineRun, StudioState } from '../types.ts';
import { updateRunContentApi, updateRunReviewStatusApi } from '../lib/api.ts';
import { extractEditableFields, getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import { AiRewriteButton } from './AiRewriteButton.tsx';

interface PostRunVideoReviewPlayerProps {
  run: PipelineRun;
  justCompleted?: boolean;
  onStateUpdate: (next: StudioState) => void;
  onGoBackToStart: () => void;
  onOpenPlaybackSuite: () => void;
  onJumpToTrace?: () => void;
}

function buildWordsTimeline(script: string): CaptionSegment[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  const secPerWord = 0.34;
  let cursor = 0;
  return words.map((word) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + secPerWord).toFixed(2));
    cursor += secPerWord;
    return { word, startSec, endSec };
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export const PostRunVideoReviewPlayer: React.FC<PostRunVideoReviewPlayerProps> = ({
  run,
  justCompleted = false,
  onStateUpdate,
  onGoBackToStart,
  onOpenPlaybackSuite,
  onJumpToTrace,
}) => {
  const effectiveStatus = getEffectiveReviewStatus(run);
  const extracted = useMemo(() => extractEditableFields(run), [run]);

  const [aspect, setAspect] = useState<'9:16' | '16:9'>(
    run.engineId === 'seo-directory' ? '16:9' : '9:16'
  );
  const [playing, setPlaying] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [busyAction, setBusyAction] = useState<'approve' | 'reject' | 'save' | null>(null);
  const [decisionNotice, setDecisionNotice] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const [editingOpen, setEditingOpen] = useState(false);
  const [editTitle, setEditTitle] = useState(extracted.title);
  const [editHook, setEditHook] = useState(extracted.hook);
  const [editBody, setEditBody] = useState(extracted.body);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  const spokenText = useMemo(() => {
    if (run.artifact.kind === 'satire-commentary') {
      const winner =
        run.artifact.drafts[run.artifact.winningDraftIndex] ?? run.artifact.drafts[0];
      return winner?.script ?? extracted.body;
    }
    if (run.artifact.kind === 'vintage-comic') {
      return run.artifact.narrationScript;
    }
    if (run.artifact.kind === 'trend-jacking') {
      return `${run.artifact.selectedPost} ${run.artifact.replyFunnelHook}`;
    }
    return `${run.artifact.pageTitle}. ${run.artifact.introVerdict}`;
  }, [run.artifact, extracted.body]);

  const segments = useMemo(() => {
    if (
      run.artifact.kind === 'satire-commentary' &&
      run.artifact.captionSegments.length > 0
    ) {
      return run.artifact.captionSegments;
    }
    return buildWordsTimeline(spokenText);
  }, [run.artifact, spokenText]);

  const totalDuration = useMemo(() => {
    if (segments.length > 0) return Math.max(6, segments[segments.length - 1].endSec);
    return 12;
  }, [segments]);

  const palette = run.artifact.creativeDirection?.palette ?? {
    bgPrimary: '#06080F',
    bgSecondary: '#111827',
    accentPrimary: '#10B981',
    accentSecondary: '#38BDF8',
    inkText: '#F8FAFC',
  };

  useEffect(() => {
    setEditTitle(extracted.title);
    setEditHook(extracted.hook);
    setEditBody(extracted.body);
    setPlaying(false);
    setCurrentTime(0);
    setDecisionNotice(null);
    setDecisionError(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [run.id, extracted.title, extracted.hook, extracted.body]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Draw animated video frame onto HTML5 Canvas
  const drawFrame = useCallback(
    (tSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const pct = Math.min(1, Math.max(0, tSec / Math.max(1, totalDuration)));

      // Dynamic background gradient with subtle motion drift
      const driftX = w * (0.2 + 0.6 * Math.sin(pct * Math.PI * 2) * 0.35);
      const driftY = h * (0.22 + 0.18 * Math.cos(pct * Math.PI * 2));
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, palette.bgPrimary);
      bgGrad.addColorStop(0.55, palette.bgSecondary);
      bgGrad.addColorStop(1, palette.bgPrimary);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const glow = ctx.createRadialGradient(driftX, driftY, 20, driftX, driftY, w * 0.72);
      glow.addColorStop(0, `${palette.accentPrimary}38`);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Subtle animated grid / kinetic bars
      ctx.strokeStyle = `${palette.accentSecondary}22`;
      ctx.lineWidth = 1;
      const step = 36;
      const offset = (tSec * 14) % step;
      for (let x = -step + offset; x < w + step; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Top HUD strip
      const beats = run.artifact.creativeDirection?.sceneBeats ?? [];
      let activeBeat = beats[0] ?? null;
      for (const b of beats) {
        if (pct >= b.startPct) activeBeat = b;
      }

      ctx.fillStyle = 'rgba(6, 8, 15, 0.72)';
      ctx.fillRect(0, 0, w, 44);
      ctx.fillStyle = palette.accentSecondary;
      ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        activeBeat?.beatLabel ?? `ZERORUN · ${run.engineId.toUpperCase()}`,
        18,
        27
      );
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'right';
      ctx.fillText(`${tSec.toFixed(1)}s / ${totalDuration.toFixed(1)}s`, w - 18, 27);

      // Engine 2: Comic panel stage with smooth Ken Burns zoompan
      if (run.artifact.kind === 'vintage-comic' && run.artifact.panels.length > 0) {
        const panelIdx = Math.min(
          run.artifact.panels.length - 1,
          Math.floor(pct * run.artifact.panels.length)
        );
        const panel = run.artifact.panels[panelIdx];
        const panelPct = (pct * run.artifact.panels.length) % 1;
        const zoom = 1 + panelPct * 0.05;

        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(-w / 2, -h / 2);

        const padX = w * 0.08;
        const cardY = 66;
        const cardW = w - padX * 2;
        const cardH = h - 140;

        ctx.fillStyle = 'rgba(10, 14, 23, 0.85)';
        ctx.strokeStyle = palette.accentPrimary;
        ctx.lineWidth = 2;
        ctx.fillRect(padX, cardY, cardW, cardH);
        ctx.strokeRect(padX, cardY, cardW, cardH);

        // Panel banner
        ctx.fillStyle = palette.accentPrimary;
        ctx.fillRect(padX, cardY, cardW, 38);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 13px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`PANEL 0${panel.panelNumber} · ${panel.speaker.toUpperCase()}`, padX + 14, cardY + 24);

        // Narration banner
        ctx.fillStyle = palette.accentSecondary;
        ctx.font = '700 16px system-ui, -apple-system, sans-serif';
        const bannerLines = wrapCanvasText(ctx, panel.narrationBanner, cardW - 28).slice(0, 3);
        bannerLines.forEach((line, idx) => {
          ctx.fillText(line, padX + 14, cardY + 70 + idx * 22);
        });

        // Scene description
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '400 14px system-ui, -apple-system, sans-serif';
        const sceneLines = wrapCanvasText(ctx, panel.sceneDescription, cardW - 28).slice(0, 5);
        sceneLines.forEach((line, idx) => {
          ctx.fillText(line, padX + 14, cardY + 152 + idx * 20);
        });

        // Speech bubble at bottom of panel
        const bubbleY = cardY + cardH - 94;
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.fillRect(padX + 14, bubbleY, cardW - 28, 78);
        ctx.fillStyle = '#0F172A';
        ctx.font = '700 14px system-ui, -apple-system, sans-serif';
        const speechLines = wrapCanvasText(ctx, `"${panel.speechBubble}"`, cardW - 52).slice(0, 3);
        speechLines.forEach((line, idx) => {
          ctx.fillText(line, padX + 26, bubbleY + 26 + idx * 19);
        });
        ctx.restore();
      } else {
        // Kinetic Typography Video Frame (Engines 1, 3, 4)
        if (activeBeat?.focalCaption) {
          ctx.fillStyle = `${palette.accentPrimary}22`;
          ctx.fillRect(24, 64, w - 48, 30);
          ctx.fillStyle = palette.accentPrimary;
          ctx.font = '700 12px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(activeBeat.focalCaption.slice(0, 56), w / 2, 83);
        }

        const activeWordIdx = segments.findIndex(
          (seg) => tSec >= seg.startSec && tSec <= seg.endSec
        );

        ctx.textAlign = 'center';
        if (activeWordIdx >= 0) {
          const slice = segments.slice(
            Math.max(0, activeWordIdx - 2),
            Math.min(segments.length, activeWordIdx + 3)
          );
          const phrase = slice.map((s) => s.word).join(' ');
          ctx.font = aspect === '9:16' ? '800 32px system-ui, sans-serif' : '800 36px system-ui, sans-serif';
          const lines = wrapCanvasText(ctx, phrase, w - 64);
          const startY = h / 2 - ((lines.length - 1) * 44) / 2;
          lines.forEach((line, idx) => {
            ctx.fillStyle = idx === Math.floor(lines.length / 2) ? palette.accentPrimary : palette.inkText;
            ctx.fillText(line, w / 2, startY + idx * 44);
          });
        } else {
          ctx.font = '800 24px system-ui, sans-serif';
          ctx.fillStyle = palette.inkText;
          const hookLines = wrapCanvasText(ctx, extracted.title || run.topicTitle, w - 68).slice(0, 4);
          const startY = h / 2 - ((hookLines.length - 1) * 34) / 2;
          hookLines.forEach((line, idx) => {
            ctx.fillText(line, w / 2, startY + idx * 34);
          });
          ctx.font = '500 13px ui-monospace, monospace';
          ctx.fillStyle = '#94A3B8';
          ctx.fillText('PRESS PLAY TO WATCH PREVIEW', w / 2, startY + hookLines.length * 34 + 26);
        }
      }

      // Bottom Progress Track
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(0, h - 10, w, 10);
      ctx.fillStyle = palette.accentPrimary;
      ctx.fillRect(0, h - 10, w * pct, 10);
    },
    [aspect, extracted.title, palette, run.artifact, run.engineId, run.topicTitle, segments, totalDuration]
  );

  useEffect(() => {
    drawFrame(currentTime);
  }, [currentTime, drawFrame, aspect]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setPlaying(false);
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
          }
          return totalDuration;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, totalDuration]);

  const speakFrom = (startSec: number) => {
    if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const remaining = segments
      .filter((s) => s.endSec >= startSec)
      .map((s) => s.word)
      .join(' ');
    const text = remaining || spokenText;
    if (!text) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.04;
    window.speechSynthesis.speak(utter);
  };

  const handleTogglePlay = () => {
    if (playing) {
      setPlaying(false);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } else {
      const startFrom = currentTime >= totalDuration - 0.15 ? 0 : currentTime;
      setCurrentTime(startFrom);
      setPlaying(true);
      speakFrom(startFrom);
    }
  };

  const handleRestart = () => {
    setCurrentTime(0);
    setPlaying(true);
    speakFrom(0);
  };

  const handleApprove = async () => {
    setBusyAction('approve');
    setDecisionError(null);
    setDecisionNotice(null);
    try {
      const updated = await updateRunReviewStatusApi(
        run.id,
        'approved',
        'Approved directly from Post-Run Video Review Player.'
      );
      onStateUpdate(updated);
      setDecisionNotice('Approved! This video is signed off and ready for delivery or export.');
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReject = async () => {
    setBusyAction('reject');
    setDecisionError(null);
    setDecisionNotice(null);
    try {
      const updated = await updateRunReviewStatusApi(
        run.id,
        'draft',
        'Rejected at Post-Run Video Review — returned to Draft for rewrite or fresh run.'
      );
      onStateUpdate(updated);
      setDecisionNotice(
        'Marked as Rejected / Draft. Click Edit to rewrite with AI or Go Back to Start for a fresh run.'
      );
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Could not reject run.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveQuickEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('save');
    setDecisionError(null);
    setDecisionNotice(null);
    try {
      const updated = await updateRunContentApi(run.id, {
        title: editTitle,
        hook: editHook,
        body: editBody,
      });
      onStateUpdate(updated);
      setEditingOpen(false);
      setDecisionNotice('Edits saved & synced to the video player!');
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Failed to save edits.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="rounded-lg border border-emerald-500/40 bg-[#111827] overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-emerald-950/20 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="font-semibold text-emerald-400">
              {justCompleted ? 'RUN COMPLETE · READY TO PLAY' : 'PRODUCTION VIDEO REVIEW PLAYER'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-300 tabular-nums">
              Critic {run.finalScore}/10 · {(run.totalLatencyMs / 1000).toFixed(1)}s
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                effectiveStatus === 'approved' || effectiveStatus === 'locked'
                  ? 'text-emerald-300 font-semibold'
                  : effectiveStatus === 'draft'
                    ? 'text-amber-400 font-semibold'
                    : 'text-slate-300'
              }
            >
              Status: {effectiveStatus.replace('_', ' ').toUpperCase()}
            </span>
          </div>
          <h3 className="mt-0.5 text-sm font-bold text-slate-100 truncate">
            {extracted.title || run.topicTitle}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] p-0.5">
            <button
              type="button"
              onClick={() => setAspect('9:16')}
              className={`rounded px-2 py-1 font-mono text-[11px] whitespace-nowrap ${
                aspect === '9:16'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              9:16 Short
            </button>
            <button
              type="button"
              onClick={() => setAspect('16:9')}
              className={`rounded px-2 py-1 font-mono text-[11px] whitespace-nowrap ${
                aspect === '16:9'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              16:9 Wide
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenPlaybackSuite}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0"
          >
            <Film className="h-3.5 w-3.5" />
            <span>Full Playback Suite</span>
          </button>
        </div>
      </div>

      {/* Main Split: Playable Canvas Player + Decision & Quick-Edit Controls */}
      <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-12">
        {/* Video Canvas Player */}
        <div className="lg:col-span-6 space-y-3">
          <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-[#06080F] p-3">
            <canvas
              ref={canvasRef}
              width={aspect === '9:16' ? 360 : 640}
              height={aspect === '9:16' ? 540 : 360}
              onClick={handleTogglePlay}
              className={`cursor-pointer rounded border border-slate-800 ${
                aspect === '9:16' ? 'h-[360px] w-[240px]' : 'w-full max-w-[520px] aspect-video'
              }`}
            />
          </div>

          {/* Transport Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-800 bg-[#0A0E17] px-3 py-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{playing ? 'Pause' : 'Play Video'}</span>
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="rounded border border-slate-700 bg-[#111827] p-1.5 text-slate-300 hover:text-white"
              aria-label="Restart playback"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setVoiceEnabled((v) => {
                  const next = !v;
                  if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] whitespace-nowrap shrink-0 ${
                voiceEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-[#111827] text-slate-400'
              }`}
            >
              {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span>{voiceEnabled ? 'VO On' : 'Muted'}</span>
            </button>

            <input
              type="range"
              min={0}
              max={totalDuration}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCurrentTime(next);
              }}
              className="flex-1 min-w-[90px] accent-emerald-500"
              aria-label="Video timeline scrubber"
            />
            <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
              {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
            </span>
          </div>
        </div>

        {/* Director Decision Controls + Inline Quick Edit */}
        <div className="lg:col-span-6 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-200">
              Director Decision Gate
            </p>
            <p className="text-xs leading-relaxed text-slate-400">
              Preview the assembled video above, then choose your next move: approve for publishing, reject back to draft, edit & AI-rewrite copy, or go back to start a new run.
            </p>

            {/* Primary 4-Action Decision Bar */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleApprove()}
                className={`inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  effectiveStatus === 'approved' || effectiveStatus === 'locked'
                    ? 'border border-emerald-500/60 bg-emerald-600/20 text-emerald-300'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                } disabled:opacity-50`}
              >
                {busyAction === 'approve' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>
                  {effectiveStatus === 'approved' || effectiveStatus === 'locked'
                    ? 'Approved ✓'
                    : 'Approve'}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleReject()}
                className="inline-flex items-center justify-center gap-2 rounded-md border border-red-500/40 bg-red-950/25 px-3.5 py-2.5 text-xs font-semibold text-red-300 hover:bg-red-950/45 disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === 'reject' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <XCircle className="h-4 w-4" />
                )}
                <span>Reject</span>
              </button>

              <button
                type="button"
                onClick={() => setEditingOpen((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-2 rounded-md border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  editingOpen
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300'
                }`}
              >
                <Edit3 className="h-4 w-4" />
                <span>{editingOpen ? 'Close Editor' : 'Edit & AI Rewrite'}</span>
              </button>

              <button
                type="button"
                onClick={onGoBackToStart}
                className="inline-flex items-center justify-center gap-2 rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Go Back to Start</span>
              </button>
            </div>

            {decisionNotice && (
              <p className="rounded-md border border-emerald-500/35 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
                {decisionNotice}
              </p>
            )}
            {decisionError && (
              <p className="rounded-md border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
                {decisionError}
              </p>
            )}

            {/* Quick Summary OR Inline Quick Edit Form */}
            {editingOpen ? (
              <form
                onSubmit={(e) => void handleSaveQuickEdit(e)}
                className="rounded-md border border-slate-700 bg-[#0A0E17] p-3.5 space-y-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-slate-400">Title</label>
                    <AiRewriteButton
                      compact
                      currentText={editTitle}
                      fieldLabel="Video Title"
                      context={`Topic: ${run.topicTitle}`}
                      engineId={run.engineId}
                      onApply={setEditTitle}
                      onStateUpdate={onStateUpdate}
                    />
                  </div>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-slate-400">Opening Hook / CTA</label>
                    <AiRewriteButton
                      compact
                      currentText={editHook}
                      fieldLabel="Opening Hook / CTA"
                      context={`Title: ${editTitle}`}
                      engineId={run.engineId}
                      onApply={setEditHook}
                      onStateUpdate={onStateUpdate}
                    />
                  </div>
                  <input
                    type="text"
                    value={editHook}
                    onChange={(e) => setEditHook(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-slate-400">Script / Spoken Copy</label>
                    <AiRewriteButton
                      compact
                      currentText={editBody}
                      fieldLabel="Video Script"
                      context={`Title: ${editTitle}\nHook: ${editHook}`}
                      engineId={run.engineId}
                      onApply={setEditBody}
                      onStateUpdate={onStateUpdate}
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] p-2.5 text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  {onJumpToTrace && (
                    <button
                      type="button"
                      onClick={onJumpToTrace}
                      className="text-[11px] text-slate-400 hover:text-emerald-300 underline"
                    >
                      Edit individual agent steps below
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={busyAction === 'save'}
                    className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {busyAction === 'save' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>Save & Update Video</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3.5 space-y-2 text-xs">
                <p className="font-mono text-[11px] text-slate-400">
                  Opening Hook / CTA
                </p>
                <p className="text-slate-100 leading-relaxed">
                  {extracted.hook || 'Ready for narration playback.'}
                </p>
                <p className="pt-1 font-mono text-[11px] text-slate-400">
                  Script Excerpt ({spokenText.trim().split(/\s+/).filter(Boolean).length} words)
                </p>
                <p className="text-slate-300 leading-relaxed line-clamp-4">
                  {spokenText}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
