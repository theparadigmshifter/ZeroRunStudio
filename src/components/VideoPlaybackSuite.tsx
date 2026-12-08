import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Captions,
  CaptionsOff,
  Download,
  FileText,
  Film,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CaptionSegment,
  ComicPanel,
  Engine1Artifact,
  Engine2Artifact,
  EngineId,
  HistoryEntry,
  PipelineRun,
  SocialGateStatus,
  StudioConfig,
  StudioState,
} from '../types.ts';
import { getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import { SocialAutoPostControls } from './SocialAutoPostControls.tsx';
import { RunReviewGateCard } from './RunReviewGateCard.tsx';

interface VideoPlaybackSuiteProps {
  runs: PipelineRun[];
  selectedRunId?: string;
  config: StudioConfig;
  socialGates?: SocialGateStatus[];
  history?: HistoryEntry[];
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onStateUpdate?: (next: StudioState) => void;
  onPromoteWinner?: (params: {
    engineId: EngineId;
    hook: string;
    scriptSnippet: string;
    criticScore: number;
    notes: string;
  }) => Promise<void>;
  onGoToEngine?: (engineId: EngineId) => void;
  onOpenGates?: () => void;
  onOpenGuardrails?: () => void;
  embedded?: boolean;
}

function buildCaptionsFromText(text: string): CaptionSegment[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const step = 0.36;
  let cursor = 0;
  return words.map((word) => {
    const seg = {
      word,
      startSec: Number(cursor.toFixed(2)),
      endSec: Number((cursor + step).toFixed(2)),
    };
    cursor += step;
    return seg;
  });
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const COMIC_COLORS: Record<
  ComicPanel['halftonePalette'],
  { paper: string; banner: string; accent: string; ink: string }
> = {
  'sepia-crimson': { paper: '#F3E8D2', banner: '#450A0A', accent: '#991B1B', ink: '#1C1917' },
  'slate-ochre': { paper: '#F5EFE0', banner: '#78350F', accent: '#B45309', ink: '#0F172A' },
  'cobalt-cream': { paper: '#F4F1EA', banner: '#0F172A', accent: '#1D4ED8', ink: '#090D16' },
  'charcoal-amber': { paper: '#EFEAE1', banner: '#1C1917', accent: '#D97706', ink: '#18181B' },
};

export const VideoPlaybackSuite: React.FC<VideoPlaybackSuiteProps> = ({
  runs,
  selectedRunId,
  config,
  socialGates,
  history = [],
  onSaveConfig,
  onStateUpdate,
  onPromoteWinner,
  onGoToEngine,
  onOpenGates,
  onOpenGuardrails,
  embedded = false,
}) => {
  const safeSocialAutoPost = config.socialAutoPost ?? {
    masterEnabled: false,
    youtubeShorts: false,
    xTwitter: false,
    threads: false,
    tiktok: false,
    beehiivNewsletter: false,
  };
  const videoRuns = useMemo(
    () =>
      runs.filter(
        (r) => r.engineId === 'satire-commentary' || r.engineId === 'vintage-comic'
      ),
    [runs]
  );

  const [activeRunId, setActiveRunId] = useState<string>(
    selectedRunId ?? videoRuns[0]?.id ?? ''
  );
  const [aspect, setAspect] = useState<'9:16' | '16:9'>('9:16');
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<number>(1.0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showCaptions, setShowCaptions] = useState(true);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [promoted, setPromoted] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);

  useEffect(() => {
    if (selectedRunId && videoRuns.some((r) => r.id === selectedRunId)) {
      setActiveRunId(selectedRunId);
    } else if (!videoRuns.some((r) => r.id === activeRunId) && videoRuns[0]) {
      setActiveRunId(videoRuns[0].id);
    }
  }, [selectedRunId, videoRuns, activeRunId]);

  const activeRun = useMemo(
    () => videoRuns.find((r) => r.id === activeRunId) ?? videoRuns[0] ?? null,
    [videoRuns, activeRunId]
  );

  const timelineData = useMemo(() => {
    if (!activeRun) {
      return {
        scriptText: '',
        hook: '',
        title: '',
        segments: [] as CaptionSegment[],
        panels: [] as ComicPanel[],
        duration: 10,
      };
    }
    if (activeRun.artifact.kind === 'satire-commentary') {
      const art = activeRun.artifact as Engine1Artifact;
      const draft = art.drafts[art.winningDraftIndex] ?? art.drafts[0];
      const segments =
        art.captionSegments.length > 0
          ? art.captionSegments
          : buildCaptionsFromText(draft?.script ?? '');
      const duration =
        segments.length > 0 ? segments[segments.length - 1].endSec + 0.6 : 12;
      return {
        scriptText: draft?.script ?? '',
        hook: draft?.hook ?? art.angle,
        title: art.youtubeTitle,
        segments,
        panels: [] as ComicPanel[],
        duration: Math.max(5, duration),
      };
    }

    const art = activeRun.artifact as Engine2Artifact;
    const segments = buildCaptionsFromText(art.narrationScript);
    const duration =
      segments.length > 0 ? segments[segments.length - 1].endSec + 0.8 : 24;
    return {
      scriptText: art.narrationScript,
      hook: art.episodeTitle,
      title: art.youtubeTitle,
      segments,
      panels: art.panels ?? [],
      duration: Math.max(12, duration),
    };
  }, [activeRun]);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const triggerSpeechFromTime = useCallback(
    (timeSec: number, rateVal: number) => {
      if (
        !voiceEnabled ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        !timelineData.segments.length
      ) {
        return;
      }
      window.speechSynthesis.cancel();
      const remainingWords = timelineData.segments
        .filter((s) => s.endSec >= timeSec)
        .map((s) => s.word)
        .join(' ');
      if (!remainingWords) return;
      const utter = new SpeechSynthesisUtterance(remainingWords);
      utter.rate = Math.min(2, Math.max(0.6, rateVal));
      window.speechSynthesis.speak(utter);
    },
    [timelineData.segments, voiceEnabled]
  );

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setPromoted(false);
    setExportError(null);
    stopSpeech();
  }, [activeRun?.id, stopSpeech]);

  useEffect(() => {
    return () => stopSpeech();
  }, [stopSpeech]);

  // Frame painter for the HTML5 playback canvas
  const drawFrame = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !activeRun) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const pct = Math.min(1, Math.max(0, timeSec / Math.max(1, timelineData.duration)));

      ctx.clearRect(0, 0, w, h);

      const activeSegIdx = timelineData.segments.findIndex(
        (seg) => timeSec >= seg.startSec && timeSec <= seg.endSec
      );

      if (activeRun.artifact.kind === 'vintage-comic' && timelineData.panels.length > 0) {
        const panelDuration = timelineData.duration / timelineData.panels.length;
        const panelIdx = Math.min(
          timelineData.panels.length - 1,
          Math.floor(timeSec / Math.max(0.5, panelDuration))
        );
        const panel = timelineData.panels[panelIdx];
        const palette =
          COMIC_COLORS[panel.halftonePalette] ?? COMIC_COLORS['sepia-crimson'];

        // Paper background
        ctx.fillStyle = palette.paper;
        ctx.fillRect(0, 0, w, h);

        // Halftone subtle grid
        ctx.fillStyle = 'rgba(20, 20, 20, 0.06)';
        for (let x = 16; x < w; x += 20) {
          for (let y = 16; y < h; y += 20) {
            ctx.beginPath();
            ctx.arc(x, y, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Subtle Ken Burns zoom frame border
        const panelProgress = (timeSec % panelDuration) / Math.max(0.5, panelDuration);
        const inset = 22 - panelProgress * 6;
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 4;
        ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);

        // Panel banner
        ctx.fillStyle = palette.banner;
        ctx.fillRect(36, 42, w - 72, 68);
        ctx.fillStyle = '#FEF3C7';
        ctx.font = 'bold 18px "JetBrains Mono", monospace';
        ctx.fillText(
          `PANEL 0${panel.panelNumber} · ${panel.cameraMotion.toUpperCase()}`,
          52,
          68
        );
        ctx.font = '600 17px "DM Sans", sans-serif';
        ctx.fillText(panel.narrationBanner.slice(0, 56), 52, 95);

        // Scene illustration card
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(36, 132, w - 72, aspect === '9:16' ? 380 : 185);
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 2;
        ctx.strokeRect(36, 132, w - 72, aspect === '9:16' ? 380 : 185);

        ctx.fillStyle = palette.ink;
        ctx.font = '500 22px "DM Sans", sans-serif';
        const sceneLines = wrapLines(ctx, panel.sceneDescription, w - 120);
        sceneLines.slice(0, aspect === '9:16' ? 9 : 4).forEach((line, idx) => {
          ctx.fillText(line, 58, 178 + idx * 32);
        });

        // Speech bubble
        const bubbleY = aspect === '9:16' ? 540 : 335;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(36, bubbleY, w - 72, 135);
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 3;
        ctx.strokeRect(36, bubbleY, w - 72, 135);

        ctx.fillStyle = palette.accent;
        ctx.font = 'bold 14px "JetBrains Mono", monospace';
        ctx.fillText(panel.speaker.toUpperCase(), 54, bubbleY + 28);

        ctx.fillStyle = '#090D16';
        ctx.font = 'bold 21px "DM Sans", sans-serif';
        const quoteLines = wrapLines(ctx, `"${panel.speechBubble}"`, w - 110);
        quoteLines.slice(0, 3).forEach((line, idx) => {
          ctx.fillText(line, 54, bubbleY + 60 + idx * 28);
        });
      } else {
        // Engine 1: Satire Dark Mission-Control Cinema Frame
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#070A11');
        grad.addColorStop(0.55, '#0B1220');
        grad.addColorStop(1, '#070A11');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Top studio context
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 15px "JetBrains Mono", monospace';
        ctx.fillText(
          `${activeRun.sourceCommunity} · ${config.voiceName}`,
          36,
          48
        );

        // Animated audio bars
        const barCount = 24;
        const barAreaW = w - 72;
        const barStep = barAreaW / barCount;
        for (let b = 0; b < barCount; b++) {
          const amp = playing
            ? 8 + Math.abs(Math.sin(timeSec * 7 + b * 0.7)) * 24
            : 6 + (b % 4) * 4;
          ctx.fillStyle =
            b / barCount <= pct ? 'rgba(16, 185, 129, 0.75)' : 'rgba(51, 65, 85, 0.6)';
          ctx.fillRect(36 + b * barStep, 76 + (32 - amp) / 2, barStep * 0.55, amp);
        }

        // Topic headline banner
        ctx.fillStyle = 'rgba(17, 24, 39, 0.85)';
        ctx.fillRect(36, 134, w - 72, 110);
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(36, 134, w - 72, 110);

        ctx.fillStyle = '#34D399';
        ctx.font = '600 13px "JetBrains Mono", monospace';
        ctx.fillText('HOOK & TOPIC FOCUS', 54, 162);

        ctx.fillStyle = '#E2E8F0';
        ctx.font = '600 20px "DM Sans", sans-serif';
        const hookLines = wrapLines(ctx, timelineData.hook, w - 108);
        hookLines.slice(0, 2).forEach((line, idx) => {
          ctx.fillText(line, 54, 194 + idx * 28);
        });
      }

      // Kinetic Caption Overlay (for both Engine 1 & optionally Engine 2)
      if (showCaptions) {
        const capY =
          activeRun.artifact.kind === 'vintage-comic'
            ? h - 105
            : aspect === '9:16'
              ? h * 0.56
              : h * 0.66;

        ctx.fillStyle = 'rgba(7, 10, 17, 0.82)';
        ctx.fillRect(36, capY - 48, w - 72, 92);

        if (activeSegIdx >= 0) {
          const start = Math.max(0, activeSegIdx - 2);
          const windowSegs = timelineData.segments.slice(start, activeSegIdx + 3);
          ctx.font = 'bold 34px "Bricolage Grotesque", sans-serif';
          const totalWordsWidth = windowSegs.reduce(
            (acc, s) => acc + ctx.measureText(`${s.word} `).width,
            0
          );
          let cursorX = Math.max(52, (w - totalWordsWidth) / 2);
          windowSegs.forEach((seg, offset) => {
            const isCurrent = start + offset === activeSegIdx;
            ctx.fillStyle = isCurrent ? '#34D399' : '#F1F5F9';
            ctx.fillText(seg.word, cursorX, capY + 8);
            cursorX += ctx.measureText(`${seg.word} `).width;
          });
        } else {
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '600 22px "DM Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Press Play to preview kinetic captions', w / 2, capY + 6);
          ctx.textAlign = 'left';
        }
      }

      // Footer timeline scrub indicator inside canvas
      ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
      ctx.fillRect(0, h - 8, w, 8);
      ctx.fillStyle = '#10B981';
      ctx.fillRect(0, h - 8, w * pct, 8);
    },
    [
      activeRun,
      aspect,
      config.voiceName,
      playing,
      showCaptions,
      timelineData.duration,
      timelineData.hook,
      timelineData.panels,
      timelineData.segments,
    ]
  );

  // Redraw canvas whenever currentTime / state changes
  useEffect(() => {
    drawFrame(currentTime);
  }, [currentTime, drawFrame]);

  // Animation playback loop
  useEffect(() => {
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastFrameTsRef.current = null;
      return;
    }

    const tick = (ts: number) => {
      if (lastFrameTsRef.current !== null) {
        const deltaSec = ((ts - lastFrameTsRef.current) / 1000) * speed;
        setCurrentTime((prev) => {
          const next = prev + deltaSec;
          if (next >= timelineData.duration) {
            setPlaying(false);
            stopSpeech();
            return timelineData.duration;
          }
          return next;
        });
      }
      lastFrameTsRef.current = ts;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastFrameTsRef.current = null;
    };
  }, [playing, speed, timelineData.duration, stopSpeech]);

  const togglePlay = () => {
    if (!activeRun) return;
    if (playing) {
      setPlaying(false);
      stopSpeech();
    } else {
      const startFrom = currentTime >= timelineData.duration - 0.2 ? 0 : currentTime;
      setCurrentTime(startFrom);
      setPlaying(true);
      triggerSpeechFromTime(startFrom, speed);
    }
  };

  const handleSeek = (nextSec: number) => {
    const clamped = Math.min(timelineData.duration, Math.max(0, nextSec));
    setCurrentTime(clamped);
    if (playing) {
      triggerSpeechFromTime(clamped, speed);
    }
  };

  const handleDownloadSrt = () => {
    if (!timelineData.segments.length || !activeRun) return;
    const srtBody = timelineData.segments
      .map(
        (seg, i) =>
          `${i + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.word}\n`
      )
      .join('\n');
    const blob = new Blob([srtBody], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zerorun-${activeRun.topicHash}.srt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportWebm = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !activeRun || typeof MediaRecorder === 'undefined') {
      setExportError('Video export requires a browser supporting Canvas MediaRecorder.');
      return;
    }
    setExportError(null);
    setPlaying(false);
    stopSpeech();
    setExportProgress(1);

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const renderDone = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start();
      const total = Math.min(timelineData.duration, 25);
      const fps = 24;
      const step = 1 / fps;
      for (let t = 0; t <= total; t += step) {
        drawFrame(t);
        setCurrentTime(t);
        setExportProgress(Math.min(99, Math.round((t / total) * 100)));
        await new Promise((r) => setTimeout(r, 1000 / fps));
      }
      recorder.stop();
      const blob = await renderDone;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zerorun-${activeRun.engineId}-${activeRun.topicHash}.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to encode WebM video.');
    } finally {
      setExportProgress(null);
    }
  };

  const sceneMarkers = useMemo(() => {
    if (!activeRun) return [];
    if (timelineData.panels.length > 0) {
      const slice = timelineData.duration / timelineData.panels.length;
      return timelineData.panels.map((p, idx) => ({
        label: `Panel ${p.panelNumber}`,
        timeSec: Number((idx * slice).toFixed(2)),
      }));
    }
    return [
      { label: '01 Hook', timeSec: 0 },
      { label: '02 Body', timeSec: Number((timelineData.duration * 0.25).toFixed(2)) },
      { label: '03 Turn', timeSec: Number((timelineData.duration * 0.6).toFixed(2)) },
      { label: '04 CTA', timeSec: Number((timelineData.duration * 0.85).toFixed(2)) },
    ];
  }, [activeRun, timelineData.duration, timelineData.panels]);

  if (videoRuns.length === 0) {
    return (
      <div className="space-y-6">
        {!embedded && (
          <SocialAutoPostControls
            socialAutoPost={safeSocialAutoPost}
            socialGates={socialGates}
            onSaveConfig={onSaveConfig}
            onOpenGates={onOpenGates}
          />
        )}
        <div className="rounded-lg border border-dashed border-slate-800 bg-[#111827]/60 p-10 text-center">
          <Film className="mx-auto h-7 w-7 text-slate-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-100">
            No Generated Videos Ready for Review Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Run Engine 01 (Satire Commentary) or Engine 02 (Vintage Comic) to inspect synchronized
            voiceover, kinetic captions, storyboard pan/zoom, and export `.webm` drafts here.
          </p>
          {onGoToEngine && (
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onGoToEngine('satire-commentary')}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                Open Engine 01 · Satire
              </button>
              <button
                type="button"
                onClick={() => onGoToEngine('vintage-comic')}
                className="rounded-lg border border-slate-700 bg-[#0A0E17] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 whitespace-nowrap"
              >
                Open Engine 02 · Vintage Comic
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!embedded && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">
              Canvas Preview · Synchronized Voiceover · Pre-Publish Approval
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
              Video Playback Suite
            </h1>
          </div>

          <select
            value={activeRun?.id ?? ''}
            onChange={(e) => setActiveRunId(e.target.value)}
            className="max-w-md rounded-md border border-slate-700 bg-[#111827] px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            {videoRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.engineId === 'vintage-comic' ? '02 Comic' : '01 Satire'} · {r.topicTitle.slice(0, 48)}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Playback Stage + Script & Social Controls */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Cinema Canvas Stage */}
        <div className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {activeRun?.sourceCommunity} · Critic {activeRun?.finalScore}/10
            </span>

            <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0A0E17] p-1">
              {(['9:16', '16:9'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspect(ratio)}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    aspect === ratio
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>{ratio}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Canvas Frame */}
          <div className="flex justify-center rounded-lg border border-slate-800 bg-[#070A11] p-3">
            <canvas
              ref={canvasRef}
              width={aspect === '9:16' ? 540 : 960}
              height={aspect === '9:16' ? 960 : 540}
              className={`rounded border border-slate-800/80 ${
                aspect === '9:16' ? 'max-h-[460px] w-auto' : 'w-full max-w-[680px] h-auto'
              }`}
            />
          </div>

          {/* Timeline Scrubbing Slider & Beat Markers */}
          <div className="space-y-2">
            <input
              type="range"
              min={0}
              max={timelineData.duration}
              step={0.05}
              value={currentTime}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
              aria-label="Video playback timeline"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {currentTime.toFixed(1)}s / {timelineData.duration.toFixed(1)}s
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {sceneMarkers.map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    onClick={() => handleSeek(m.timeSec)}
                    className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                      currentTime >= m.timeSec
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Transport Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{playing ? 'Pause' : 'Play Suite'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSeek(currentTime - 3)}
                className="rounded-md border border-slate-700 bg-[#0A0E17] p-2 text-slate-300 hover:text-white"
                aria-label="Rewind 3 seconds"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSeek(currentTime + 3)}
                className="rounded-md border border-slate-700 bg-[#0A0E17] p-2 text-slate-300 hover:text-white"
                aria-label="Forward 3 seconds"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  stopSpeech();
                  setCurrentTime(0);
                }}
                className="rounded-md border border-slate-700 bg-[#0A0E17] p-2 text-slate-300 hover:text-white"
                aria-label="Restart video"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={speed}
                onChange={(e) => {
                  const nextSpeed = Number(e.target.value);
                  setSpeed(nextSpeed);
                  if (playing) triggerSpeechFromTime(currentTime, nextSpeed);
                }}
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-200"
                aria-label="Playback speed"
              >
                <option value={0.85}>0.85x</option>
                <option value={1}>1.0x</option>
                <option value={1.15}>1.15x</option>
                <option value={1.25}>1.25x</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  const next = !voiceEnabled;
                  setVoiceEnabled(next);
                  if (!next) stopSpeech();
                  else if (playing) triggerSpeechFromTime(currentTime, speed);
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  voiceEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                }`}
              >
                {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{voiceEnabled ? 'Voice On' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowCaptions((c) => !c)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  showCaptions
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                }`}
              >
                {showCaptions ? (
                  <Captions className="h-3.5 w-3.5" />
                ) : (
                  <CaptionsOff className="h-3.5 w-3.5" />
                )}
                <span>Captions</span>
              </button>
            </div>
          </div>

          {/* Export Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exportProgress !== null}
                onClick={() => void handleExportWebm()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-semibold text-slate-100 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {exportProgress !== null
                    ? `Rendering Video (${exportProgress}%)...`
                    : 'Export .webm Draft'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSrt}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Download .srt</span>
              </button>
            </div>
            {exportError && <span className="text-xs text-red-400">{exportError}</span>}
            {activeRun &&
              getEffectiveReviewStatus(activeRun) !== 'approved' &&
              getEffectiveReviewStatus(activeRun) !== 'locked' && (
                <span className="font-mono text-[11px] text-amber-400">
                  Preview draft · Approve in Review Gate before publishing
                </span>
              )}
          </div>
        </div>

        {/* Right: Review Gate + Social Publishing Switches + Inspection */}
        <div className="space-y-4 xl:col-span-5">
          {activeRun && onStateUpdate && (
            <RunReviewGateCard
              run={activeRun}
              config={config}
              socialGates={socialGates}
              history={history}
              onStateUpdate={onStateUpdate}
              onOpenGates={onOpenGates}
              onOpenGuardrails={onOpenGuardrails}
              compact
            />
          )}

          <SocialAutoPostControls
            socialAutoPost={safeSocialAutoPost}
            socialGates={socialGates}
            onSaveConfig={onSaveConfig}
            onOpenGates={onOpenGates}
            compact
          />

          {activeRun && (
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">Content Inspection</h3>
                {onPromoteWinner && activeRun.status !== 'aborted' && (
                  <button
                    type="button"
                    disabled={promoted}
                    onClick={async () => {
                      await onPromoteWinner({
                        engineId: activeRun.engineId,
                        hook: timelineData.hook,
                        scriptSnippet: timelineData.scriptText,
                        criticScore: activeRun.finalScore,
                        notes: `${activeRun.sourceCommunity} · Playback Suite Approved`,
                      });
                      setPromoted(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>{promoted ? 'Saved to Winners' : 'Promote Hook'}</span>
                  </button>
                )}
              </div>

              <div>
                <p className="text-[11px] font-medium text-slate-400">Title & Hook</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-100">{timelineData.title}</p>
                <p className="mt-1 text-xs text-emerald-300">"{timelineData.hook}"</p>
              </div>

              <div className="border-t border-slate-800 pt-3">
                <p className="text-[11px] font-medium text-slate-400">Full Narration Script</p>
                <p className="mt-1 max-h-48 overflow-y-auto text-xs leading-relaxed text-slate-300">
                  {timelineData.scriptText}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
