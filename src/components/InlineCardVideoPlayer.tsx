import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CaptionSegment, PipelineRun } from '../types.ts';

interface InlineCardVideoPlayerProps {
  run: PipelineRun;
  autoPlay?: boolean;
  onClose?: () => void;
  onExpandToSuite?: () => void;
  className?: string;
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

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const InlineCardVideoPlayer: React.FC<InlineCardVideoPlayerProps> = ({
  run,
  autoPlay = true,
  onClose,
  onExpandToSuite,
  className = '',
}) => {
  const [playing, setPlaying] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const timeRef = useRef<number>(0);

  const spokenText = useMemo(() => {
    if (run.artifact.kind === 'satire-commentary') {
      const winner =
        run.artifact.drafts[run.artifact.winningDraftIndex] ?? run.artifact.drafts[0];
      return winner?.script || run.topicTitle;
    }
    if (run.artifact.kind === 'vintage-comic') {
      return run.artifact.narrationScript || run.topicTitle;
    }
    if (run.artifact.kind === 'trend-jacking') {
      return `${run.artifact.selectedPost} ${run.artifact.replyFunnelHook}`;
    }
    return `${run.artifact.pageTitle}. ${run.artifact.introVerdict}`;
  }, [run.artifact, run.topicTitle]);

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

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const speakFromOffset = useCallback(
    (offsetSec: number) => {
      if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      window.speechSynthesis.cancel();
      const remainingWords = segments
        .filter((seg) => seg.endSec >= offsetSec)
        .map((seg) => seg.word)
        .join(' ')
        .trim();
      const textToSpeak = remainingWords || spokenText;
      if (!textToSpeak) return;
      try {
        const utter = new SpeechSynthesisUtterance(textToSpeak);
        utter.rate = 1.06;
        utter.pitch = 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS playback restriction
      }
    },
    [segments, spokenText, voiceEnabled]
  );

  const drawFrame = useCallback(
    (tSec: number, isPlayingNow: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const pct = Math.min(1, Math.max(0, tSec / Math.max(1, totalDuration)));

      // Background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, palette.bgPrimary);
      bgGrad.addColorStop(0.55, palette.bgSecondary);
      bgGrad.addColorStop(1, palette.bgPrimary);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Ambient drifting glow
      const driftX = w * (0.28 + 0.44 * Math.sin(pct * Math.PI * 2) * 0.5);
      const driftY = h * (0.26 + 0.2 * Math.cos(pct * Math.PI * 2));
      const glow = ctx.createRadialGradient(driftX, driftY, 16, driftX, driftY, w * 0.65);
      glow.addColorStop(0, `${palette.accentPrimary}38`);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Animated subtle studio grid
      ctx.strokeStyle = `${palette.accentSecondary}1c`;
      ctx.lineWidth = 1;
      const step = 42;
      const offset = (tSec * 16) % step;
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

      // Active scene beat HUD
      const beats = run.artifact.creativeDirection?.sceneBeats ?? [];
      let activeBeat = beats[0] ?? null;
      for (const b of beats) {
        if (pct >= b.startPct) activeBeat = b;
      }

      ctx.fillStyle = 'rgba(6, 8, 15, 0.72)';
      ctx.fillRect(0, 0, w, 46);
      ctx.fillStyle = palette.accentSecondary;
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        activeBeat?.beatLabel ?? `LIVE PREVIEW · ${run.engineId.toUpperCase()}`,
        20,
        29
      );

      // Stage Content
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

        const padX = 56;
        const cardY = 64;
        const cardW = w - padX * 2;
        const cardH = h - 186;

        ctx.fillStyle = 'rgba(10, 14, 23, 0.88)';
        ctx.strokeStyle = palette.accentPrimary;
        ctx.lineWidth = 2.5;
        ctx.fillRect(padX, cardY, cardW, cardH);
        ctx.strokeRect(padX, cardY, cardW, cardH);

        ctx.fillStyle = palette.accentPrimary;
        ctx.fillRect(padX, cardY, cardW, 40);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 15px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `PANEL 0${panel.panelNumber} · ${panel.speaker.toUpperCase()}`,
          padX + 18,
          cardY + 26
        );

        ctx.fillStyle = palette.accentSecondary;
        ctx.font = '700 22px system-ui, -apple-system, sans-serif';
        const bannerLines = wrapCanvasText(ctx, panel.narrationBanner, cardW - 36).slice(0, 2);
        bannerLines.forEach((line, idx) => {
          ctx.fillText(line, padX + 18, cardY + 78 + idx * 28);
        });

        ctx.fillStyle = '#E2E8F0';
        ctx.font = '500 17px system-ui, -apple-system, sans-serif';
        const descLines = wrapCanvasText(ctx, panel.sceneDescription, cardW - 36).slice(0, 3);
        descLines.forEach((line, idx) => {
          ctx.fillText(line, padX + 18, cardY + 148 + idx * 24);
        });

        if (panel.speechBubble) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
          ctx.fillRect(padX + 18, cardY + cardH - 70, cardW - 36, 52);
          ctx.fillStyle = '#0F172A';
          ctx.font = '700 16px system-ui, -apple-system, sans-serif';
          const speechLines = wrapCanvasText(ctx, `"${panel.speechBubble}"`, cardW - 64).slice(0, 2);
          speechLines.forEach((line, idx) => {
            ctx.fillText(line, padX + 30, cardY + cardH - 44 + idx * 20);
          });
        }

        ctx.restore();
      } else {
        // Kinetic typography & waveform visualizer
        const title =
          run.artifact.kind === 'satire-commentary'
            ? run.artifact.youtubeTitle || run.topicTitle
            : run.artifact.kind === 'seo-directory'
              ? run.artifact.pageTitle
              : run.topicTitle;

        ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
        ctx.font = '800 28px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        const titleLines = wrapCanvasText(ctx, title, w - 120).slice(0, 2);
        titleLines.forEach((line, idx) => {
          ctx.fillText(line, w / 2, 114 + idx * 36);
        });

        // Subtle live equalizer bars
        const barCount = 24;
        const barW = 6;
        const barGap = 8;
        const totalBarsW = barCount * (barW + barGap) - barGap;
        const startX = (w - totalBarsW) / 2;
        for (let i = 0; i < barCount; i++) {
          const amp = isPlayingNow
            ? 8 + Math.abs(Math.sin(tSec * 6.5 + i * 0.65)) * 28
            : 6 + Math.abs(Math.sin(i * 0.7)) * 10;
          ctx.fillStyle = i % 2 === 0 ? `${palette.accentPrimary}cc` : `${palette.accentSecondary}aa`;
          ctx.fillRect(startX + i * (barW + barGap), 205 - amp / 2, barW, amp);
        }
      }

      // Synchronized kinetic caption window (6-word rolling chunk with active word highlight)
      const activeIdx = Math.max(
        0,
        segments.findIndex((seg) => tSec >= seg.startSec && tSec <= seg.endSec)
      );
      const resolvedIdx =
        activeIdx === -1
          ? Math.min(segments.length - 1, Math.floor(pct * segments.length))
          : activeIdx;
      const chunkStart = Math.floor(resolvedIdx / 6) * 6;
      const chunk = segments.slice(chunkStart, chunkStart + 6);

      if (chunk.length > 0) {
        ctx.fillStyle = 'rgba(6, 8, 15, 0.84)';
        ctx.fillRect(48, h - 134, w - 96, 66);
        ctx.strokeStyle = `${palette.accentPrimary}66`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(48, h - 134, w - 96, 66);

        ctx.font = '800 24px system-ui, -apple-system, sans-serif';
        const wordsWithSpaces = chunk.map((c, idx) => ({
          word: c.word,
          active: chunkStart + idx === resolvedIdx,
        }));
        const fullLine = wordsWithSpaces.map((wObj) => wObj.word).join(' ');
        let drawX = w / 2 - ctx.measureText(fullLine).width / 2;
        ctx.textAlign = 'left';
        for (const item of wordsWithSpaces) {
          ctx.fillStyle = item.active ? palette.accentPrimary : palette.inkText;
          ctx.fillText(item.word, drawX, h - 92);
          drawX += ctx.measureText(`${item.word} `).width;
        }
      }
    },
    [palette, run.artifact, run.engineId, run.topicTitle, segments, totalDuration]
  );

  // Start / stop playback loop
  useEffect(() => {
    drawFrame(timeRef.current, playing);
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      const nextT = timeRef.current + dt;
      if (nextT >= totalDuration) {
        timeRef.current = totalDuration;
        setCurrentTime(totalDuration);
        drawFrame(totalDuration, false);
        setPlaying(false);
        stopSpeech();
        return;
      }
      timeRef.current = nextT;
      setCurrentTime(nextT);
      drawFrame(nextT, true);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [drawFrame, playing, stopSpeech, totalDuration]);

  // Auto-play on mount or run change
  useEffect(() => {
    timeRef.current = 0;
    setCurrentTime(0);
    drawFrame(0, autoPlay);
    if (autoPlay) {
      setPlaying(true);
      speakFromOffset(0);
    } else {
      setPlaying(false);
      stopSpeech();
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopSpeech();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.id]);

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      stopSpeech();
    } else {
      const startAt = timeRef.current >= totalDuration - 0.15 ? 0 : timeRef.current;
      timeRef.current = startAt;
      setCurrentTime(startAt);
      setPlaying(true);
      speakFromOffset(startAt);
    }
  };

  const handleRestart = () => {
    timeRef.current = 0;
    setCurrentTime(0);
    setPlaying(true);
    speakFromOffset(0);
  };

  const handleToggleMute = () => {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    if (!next) {
      stopSpeech();
    } else if (playing) {
      // Speak from current offset using explicit speech helper
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const remainingWords = segments
          .filter((seg) => seg.endSec >= timeRef.current)
          .map((seg) => seg.word)
          .join(' ')
          .trim();
        if (remainingWords) {
          try {
            const utter = new SpeechSynthesisUtterance(remainingWords);
            utter.rate = 1.06;
            window.speechSynthesis.speak(utter);
          } catch {
            // ignore
          }
        }
      }
    }
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    timeRef.current = val;
    setCurrentTime(val);
    drawFrame(val, playing);
    if (playing) {
      speakFromOffset(val);
    }
  };

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden bg-[#06080F] select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        width={960}
        height={540}
        onClick={togglePlay}
        className="h-full w-full cursor-pointer object-cover"
      />

      {/* Top-right compact overlay buttons (Expand / Close) */}
      <div className="absolute right-2 top-2 z-20 flex items-center gap-1">
        {onExpandToSuite && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              stopSpeech();
              setPlaying(false);
              onExpandToSuite();
            }}
            title="Open in Full Playback Suite"
            className="rounded border border-slate-700/80 bg-black/75 p-1 text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors"
            aria-label="Open in Full Playback Suite"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              stopSpeech();
              setPlaying(false);
              onClose();
            }}
            title="Stop and close in-place player"
            className="rounded border border-slate-700/80 bg-black/75 p-1 text-slate-200 hover:border-red-500/60 hover:text-red-300 transition-colors"
            aria-label="Close player"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Bottom In-Place Transport Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-2.5 pb-2 pt-5"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            title="Restart"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-700 bg-black/60 text-slate-300 hover:text-white transition-colors"
            aria-label="Restart"
          >
            <RotateCcw className="h-3 w-3" />
          </button>

          <input
            type="range"
            min={0}
            max={totalDuration}
            step={0.1}
            value={Math.min(totalDuration, currentTime)}
            onChange={handleScrub}
            aria-label="Seek video timeline"
            className="h-1 flex-1 cursor-pointer accent-emerald-500"
          />

          <span className="font-mono text-[10px] text-slate-200 tabular-nums shrink-0">
            {formatClock(currentTime)} / {formatClock(totalDuration)}
          </span>

          <button
            type="button"
            onClick={handleToggleMute}
            title={voiceEnabled ? 'Mute voiceover' : 'Unmute voiceover'}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-700 bg-black/60 text-slate-300 hover:text-white transition-colors"
            aria-label={voiceEnabled ? 'Mute' : 'Unmute'}
          >
            {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5 text-slate-500" />}
          </button>
        </div>
      </div>
    </div>
  );
};
