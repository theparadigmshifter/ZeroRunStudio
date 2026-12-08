import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Award,
  Captions,
  CaptionsOff,
  Download,
  FileText,
  Film,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CaptionSegment,
  ComicPanel,
  CreativeDirection,
  Engine1Artifact,
  Engine2Artifact,
  EngineId,
  HistoryEntry,
  PipelineRun,
  SceneVisualCue,
  SocialGateStatus,
  StudioConfig,
  StudioState,
  VisualStylePillar,
} from '../types.ts';
import { getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import { resolveStudioEngine } from '../lib/engineRegistry.ts';
import { renderBroadcastMp4Api, updateRunLifecycleApi } from '../lib/api.ts';
import {
  buildShapedSubtitlesFromScript,
  buildSubtitleSrt,
  NETFLIX_EN,
} from '../lib/narratecue/subtitles.ts';
import type { GeminiVoiceName, VoiceoverTierId } from '../lib/voiceoverCatalog.ts';
import { SocialAutoPostControls } from './SocialAutoPostControls.tsx';
import { RunReviewGateCard } from './RunReviewGateCard.tsx';
import { CreativeDirectionBanner } from './CreativeDirectionBanner.tsx';
import { VoiceoverStudioSelector } from './VoiceoverStudioSelector.tsx';
import { DownloadAssetsMenu } from './DownloadAssetsMenu.tsx';
import { useProcessEta } from '../lib/processEta.ts';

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

type StyleOverride = 'director' | VisualStylePillar;

const STYLE_PRESETS: Record<
  VisualStylePillar,
  {
    label: string;
    bgPrimary: string;
    bgSecondary: string;
    accentPrimary: string;
    accentSecondary: string;
    inkText: string;
  }
> = {
  'anime-noir': {
    label: 'Anime Noir',
    bgPrimary: '#06070E',
    bgSecondary: '#121325',
    accentPrimary: '#FF2A5F',
    accentSecondary: '#38BDF8',
    inkText: '#F8FAFC',
  },
  'cyberpunk-brutalist': {
    label: 'Cyberpunk Brutalist',
    bgPrimary: '#05090E',
    bgSecondary: '#0E1624',
    accentPrimary: '#00F0B5',
    accentSecondary: '#F59E0B',
    inkText: '#F1F5F9',
  },
  'scifi-futurist': {
    label: 'Sci-Fi Futurist',
    bgPrimary: '#040814',
    bgSecondary: '#0D1B33',
    accentPrimary: '#38BDF8',
    accentSecondary: '#A855F7',
    inkText: '#F8FAFC',
  },
  'dark-noir-manga': {
    label: 'Dark Noir Manga',
    bgPrimary: '#09090B',
    bgSecondary: '#18181B',
    accentPrimary: '#E11D48',
    accentSecondary: '#FBBF24',
    inkText: '#FAFAF9',
  },
};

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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255,42,95,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function formatCameraMotionCue(raw: string | undefined): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'SLOW PUSH-IN';
  if (/ffmpeg|-vf|zoompan|scale=|crop=|min\(zoom/i.test(cleaned)) {
    if (/zoom.*in|zoom\+|min\(zoom/i.test(cleaned)) return 'SLOW ZOOM IN';
    if (/zoom.*out|zoom-/i.test(cleaned)) return 'SLOW PULL-OUT';
    if (/pan|x=|iw\//i.test(cleaned)) return 'PAN ACROSS FRAME';
    return 'KEN BURNS PUSH-IN';
  }
  return cleaned.length > 26 ? `${cleaned.slice(0, 24).trim().toUpperCase()}…` : cleaned.toUpperCase();
}

function pickBestVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  for (const pref of ['Google US English', 'Microsoft Christopher', 'Daniel', 'Samantha']) {
    const hit = voices.find((v) => v.name.includes(pref));
    if (hit) return hit;
  }
  return voices.find((v) => v.lang.startsWith('en')) ?? voices[0] ?? null;
}

/**
 * Procedural Anime / Cyberpunk / Dark Noir / Brutalist / Futurist Visual Layer Renderer
 */
function paintAtmosphericBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  timeSec: number,
  motif: SceneVisualCue['motif'],
  palette: CreativeDirection['palette']
) {
  // Base obsidian cinema gradient
  const bgGrad = ctx.createLinearGradient(0, 0, w * 0.35, h);
  bgGrad.addColorStop(0, palette.bgPrimary);
  bgGrad.addColorStop(0.52, palette.bgSecondary);
  bgGrad.addColorStop(1, palette.bgPrimary);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Volumetric atmospheric rim light
  const glowX = w * (0.72 + Math.sin(timeSec * 0.6) * 0.08);
  const glowY = h * 0.24;
  const rad = ctx.createRadialGradient(glowX, glowY, 12, glowX, glowY, Math.max(w, h) * 0.62);
  rad.addColorStop(0, hexToRgba(palette.accentPrimary, 0.28));
  rad.addColorStop(0.45, hexToRgba(palette.accentSecondary, 0.1));
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  if (motif === 'skyline-rain') {
    // Neo-Tokyo brutalist skyline silhouettes
    ctx.fillStyle = 'rgba(2, 4, 10, 0.72)';
    const cols = 14;
    const colW = w / cols;
    for (let i = 0; i < cols; i++) {
      const seedH = ((i * 53 + 19) % 100) / 100;
      const bH = h * (0.18 + seedH * 0.28);
      const bx = i * colW;
      ctx.fillRect(bx - 1, h - bH, colW + 2, bH);
      // Sparse glowing spire windows
      if (i % 3 === 1) {
        ctx.fillStyle = hexToRgba(palette.accentPrimary, 0.55);
        ctx.fillRect(bx + colW * 0.25, h - bH + 14, colW * 0.45, 3);
        ctx.fillStyle = 'rgba(2, 4, 10, 0.72)';
      }
    }
    // Animated noir diagonal rain streaks
    ctx.strokeStyle = hexToRgba(palette.accentSecondary, 0.28);
    ctx.lineWidth = 1.25;
    for (let i = 0; i < 42; i++) {
      const rx = ((i * 73 + timeSec * 190) % (w + 160)) - 80;
      const ry = ((i * 117 + timeSec * 460) % (h + 160)) - 80;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 14, ry + 34);
      ctx.stroke();
    }
  } else if (motif === 'speed-lines') {
    // Anime / Manga kinetic radial speed lines
    const cx = w * 0.5;
    const cy = h * 0.44;
    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2 + Math.sin(timeSec * 3) * 0.03;
      const innerR = Math.min(w, h) * (0.24 + ((i * 17) % 10) * 0.015);
      const outerR = Math.max(w, h) * 0.85;
      ctx.strokeStyle =
        i % 5 === 0
          ? hexToRgba(palette.accentPrimary, 0.36)
          : hexToRgba(palette.inkText, 0.14);
      ctx.lineWidth = i % 5 === 0 ? 2.4 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
      ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
      ctx.stroke();
    }
  } else if (motif === 'noir-venetian') {
    // High-contrast dark noir Venetian blind light slashes
    ctx.fillStyle = hexToRgba(palette.inkText, 0.055);
    const shift = (timeSec * 12) % 48;
    for (let y = -h * 0.3; y < h * 1.2; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y + shift);
      ctx.lineTo(w, y - 90 + shift);
      ctx.lineTo(w, y - 66 + shift);
      ctx.lineTo(0, y + 24 + shift);
      ctx.closePath();
      ctx.fill();
    }
  } else if (motif === 'hud-reticle') {
    // Sci-Fi Futurist tactical HUD rings & crosshairs
    const cx = w * 0.5;
    const cy = h * 0.42;
    const r1 = Math.min(w, h) * 0.28;
    const r2 = Math.min(w, h) * 0.36;
    ctx.strokeStyle = hexToRgba(palette.accentSecondary, 0.28);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r1, timeSec * 0.8, timeSec * 0.8 + Math.PI * 1.3);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(palette.accentPrimary, 0.34);
    ctx.beginPath();
    ctx.arc(cx, cy, r2, -timeSec * 0.5, -timeSec * 0.5 + Math.PI * 0.75);
    ctx.stroke();

    // Crosshair lines
    ctx.strokeStyle = hexToRgba(palette.accentSecondary, 0.14);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();
  } else if (motif === 'halftone-slash') {
    // Dark-Noir Manga bold diagonal slash + halftone dot screen
    ctx.fillStyle = hexToRgba(palette.accentPrimary, 0.16);
    ctx.beginPath();
    ctx.moveTo(w * 0.65, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w * 0.32, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = hexToRgba(palette.inkText, 0.08);
    for (let x = 18; x < w; x += 22) {
      for (let y = 18; y < h; y += 22) {
        const radius = 1.2 + ((x + y) % 3) * 0.6;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Brutalist Swiss / Perspective Monolith Grid
    const horizonY = h * 0.64;
    ctx.strokeStyle = hexToRgba(palette.accentSecondary, 0.2);
    ctx.lineWidth = 1;
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + i * 26, horizonY);
      ctx.lineTo(w * 0.5 + i * 150, h);
      ctx.stroke();
    }
    for (let row = 0; row < 8; row++) {
      const t = ((row + (timeSec * 1.4) % 1) / 8);
      const y = horizonY + Math.pow(t, 1.8) * (h - horizonY);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Monolithic brutalist slab silhouette
    ctx.fillStyle = hexToRgba(palette.accentPrimary, 0.12);
    ctx.fillRect(w * 0.08, h * 0.14, 10, h * 0.5);
    ctx.fillRect(w * 0.92 - 10, h * 0.18, 10, h * 0.42);
  }
  ctx.restore();

  // Subtle CRT/Cinema micro-scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  // Brutalist corner registration brackets
  const pad = 20;
  const brk = 18;
  ctx.strokeStyle = hexToRgba(palette.accentPrimary, 0.72);
  ctx.lineWidth = 2;
  ctx.beginPath();
  // TL
  ctx.moveTo(pad, pad + brk);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + brk, pad);
  // TR
  ctx.moveTo(w - pad - brk, pad);
  ctx.lineTo(w - pad, pad);
  ctx.lineTo(w - pad, pad + brk);
  // BL
  ctx.moveTo(pad, h - pad - brk);
  ctx.lineTo(pad, h - pad);
  ctx.lineTo(pad + brk, h - pad);
  // BR
  ctx.moveTo(w - pad - brk, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.lineTo(w - pad, h - pad - brk);
  ctx.stroke();
}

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
        (r) =>
          !r.trashedAt &&
          (r.artifact.kind === 'satire-commentary' ||
            r.artifact.kind === 'vintage-comic')
      ),
    [runs]
  );

  const [activeRunId, setActiveRunId] = useState<string>(
    selectedRunId ?? videoRuns[0]?.id ?? ''
  );
  const [aspect, setAspect] = useState<'9:16' | '16:9'>('9:16');
  const [styleOverride, setStyleOverride] = useState<StyleOverride>('director');
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<number>(1.0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showCaptions, setShowCaptions] = useState(true);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [promoted, setPromoted] = useState(false);

  // Studio Voiceover Tier & Synthesized WAV state
  const [voTier, setVoTier] = useState<VoiceoverTierId>('gemini-flash-lite-tts');
  const [voPersona, setVoPersona] = useState<GeminiVoiceName>('Charon');
  const [studioAudioUrl, setStudioAudioUrl] = useState<string | null>(null);
  const [studioAudioBase64, setStudioAudioBase64] = useState<string | null>(null);
  const [studioAudioLabel, setStudioAudioLabel] = useState<string>('Browser Free Preview');
  const [renderingMp4, setRenderingMp4] = useState(false);
  const [mp4SuccessNote, setMp4SuccessNote] = useState<string | null>(null);
  const mp4RenderEta = useProcessEta(renderingMp4, 14000);
  const webmExportEta = useProcessEta(exportProgress !== null, 18000, exportProgress ?? 0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const studioAudioElRef = useRef<HTMLAudioElement | null>(null);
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
        creativeDirection: undefined as CreativeDirection | undefined,
        emphasisWords: new Set<string>(),
      };
    }
    const emphasisSet = new Set(
      (activeRun.artifact.scriptPolish?.emphasisWords ?? []).map((w) =>
        w.toLowerCase().replace(/[^a-z0-9]/g, '')
      )
    );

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
        creativeDirection: art.creativeDirection,
        emphasisWords: emphasisSet,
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
      creativeDirection: art.creativeDirection,
      emphasisWords: emphasisSet,
    };
  }, [activeRun]);

  const resolvedPalette = useMemo((): CreativeDirection['palette'] => {
    if (styleOverride !== 'director') {
      const p = STYLE_PRESETS[styleOverride];
      return {
        bgPrimary: p.bgPrimary,
        bgSecondary: p.bgSecondary,
        accentPrimary: p.accentPrimary,
        accentSecondary: p.accentSecondary,
        inkText: p.inkText,
      };
    }
    if (timelineData.creativeDirection?.palette) {
      return timelineData.creativeDirection.palette;
    }
    const fallbackKey: VisualStylePillar =
      activeRun?.engineId === 'vintage-comic' ? 'dark-noir-manga' : 'anime-noir';
    const p = STYLE_PRESETS[fallbackKey];
    return {
      bgPrimary: p.bgPrimary,
      bgSecondary: p.bgSecondary,
      accentPrimary: p.accentPrimary,
      accentSecondary: p.accentSecondary,
      inkText: p.inkText,
    };
  }, [styleOverride, timelineData.creativeDirection, activeRun?.engineId]);

  const resolvedBeats = useMemo((): SceneVisualCue[] => {
    if (timelineData.creativeDirection?.sceneBeats?.length) {
      return timelineData.creativeDirection.sceneBeats;
    }
    return [
      {
        beatLabel: '01 · COLD OPEN',
        startPct: 0,
        shotType: 'Low-angle neo-noir push-in',
        lighting: 'Hard rim key light + rain',
        motif: 'skyline-rain',
        focalCaption: timelineData.hook.slice(0, 36).toUpperCase() || 'COLD OPEN',
      },
      {
        beatLabel: '02 · ESCALATION',
        startPct: 0.28,
        shotType: 'Brutalist grid wide shot',
        lighting: 'High-contrast cyan/crimson split',
        motif: 'monolith-grid',
        focalCaption: 'SYSTEM OVERLOAD',
      },
      {
        beatLabel: '03 · IMPACT TURN',
        startPct: 0.6,
        shotType: 'Anime radial whip-pan',
        lighting: '24fps strobe accent flare',
        motif: 'speed-lines',
        focalCaption: 'REALITY CHECK',
      },
      {
        beatLabel: '04 · SIGN-OFF',
        startPct: 0.84,
        shotType: 'Futurist HUD lock-on',
        lighting: 'Deep noir chiaroscuro',
        motif: 'hud-reticle',
        focalCaption: 'ZERORUN DISPATCH',
      },
    ];
  }, [timelineData.creativeDirection?.sceneBeats, timelineData.hook]);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (studioAudioElRef.current) {
      studioAudioElRef.current.pause();
    }
  }, []);

  const triggerSpeechFromTime = useCallback(
    (timeSec: number, rateVal: number) => {
      if (!voiceEnabled) return;

      // Prefer real 24kHz Gemini Studio WAV when generated
      if (studioAudioUrl && studioAudioElRef.current) {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
        const el = studioAudioElRef.current;
        el.playbackRate = Math.min(2, Math.max(0.5, rateVal));
        const dur =
          Number.isFinite(el.duration) && el.duration > 0
            ? el.duration
            : timelineData.duration;
        el.currentTime = Math.min(dur, (timeSec / Math.max(1, timelineData.duration)) * dur);
        void el.play().catch(() => {
          // Ignore browser autoplay gate
        });
        return;
      }

      if (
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
      const voice = pickBestVoice();
      if (voice) utter.voice = voice;
      utter.rate = Math.min(2, Math.max(0.6, rateVal));
      window.speechSynthesis.speak(utter);
    },
    [studioAudioUrl, timelineData.duration, timelineData.segments, voiceEnabled]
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

  // Frame painter for the Unified Anime / Sci-Fi / Cyberpunk / Dark Noir / Brutalist Canvas Engine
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

      let activeBeat = resolvedBeats[0];
      for (const b of resolvedBeats) {
        if (pct >= b.startPct) activeBeat = b;
      }

      const activeSegIdx = timelineData.segments.findIndex(
        (seg) => timeSec >= seg.startSec && timeSec <= seg.endSec
      );

      // Paint unified atmospheric backdrop
      paintAtmosphericBackdrop(
        ctx,
        w,
        h,
        timeSec,
        activeBeat?.motif ?? 'skyline-rain',
        resolvedPalette
      );

      // Top HUD Telemetry Strip
      ctx.fillStyle = resolvedPalette.accentSecondary;
      ctx.font = 'bold 13px "JetBrains Mono", monospace';
      ctx.fillText(
        `${activeBeat?.beatLabel ?? '01 · SCENE'}  //  ${(
          timelineData.creativeDirection?.aestheticLabel ??
          STYLE_PRESETS[styleOverride === 'director' ? 'anime-noir' : styleOverride].label
        )
          .slice(0, 32)
          .toUpperCase()}`,
        36,
        50
      );

      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillText(
        `${activeRun.sourceCommunity} · ${studioAudioUrl ? studioAudioLabel : config.voiceName}`,
        36,
        72
      );

      if (activeRun.artifact.kind === 'vintage-comic' && timelineData.panels.length > 0) {
        const panelDuration = timelineData.duration / timelineData.panels.length;
        const panelIdx = Math.min(
          timelineData.panels.length - 1,
          Math.floor(timeSec / Math.max(0.5, panelDuration))
        );
        const panel = timelineData.panels[panelIdx];
        const panelProgress = (timeSec % panelDuration) / Math.max(0.5, panelDuration);
        const zoomOffset = panelProgress * 8;

        // Dark Noir Manga / Graphic Novel Panel Frame
        const panelTop = 96;
        const panelH = aspect === '9:16' ? 430 : 210;
        ctx.save();
        ctx.fillStyle = 'rgba(7, 9, 15, 0.82)';
        ctx.fillRect(36 - zoomOffset * 0.3, panelTop, w - 72 + zoomOffset * 0.6, panelH);
        ctx.strokeStyle = resolvedPalette.accentPrimary;
        ctx.lineWidth = 3;
        ctx.strokeRect(36 - zoomOffset * 0.3, panelTop, w - 72 + zoomOffset * 0.6, panelH);

        // Brutalist Banner inside Panel
        ctx.fillStyle = resolvedPalette.accentPrimary;
        ctx.fillRect(36, panelTop, w - 72, 46);
        ctx.fillStyle = '#05070D';
        ctx.font = 'bold 15px "JetBrains Mono", monospace';
        ctx.fillText(
          `PANEL 0${panel.panelNumber} · ${formatCameraMotionCue(panel.cameraMotion)}`,
          52,
          panelTop + 29,
          w - 104
        );

        // Narration Banner
        ctx.fillStyle = resolvedPalette.accentSecondary;
        ctx.font = '700 17px "DM Sans", sans-serif';
        const bannerLines = wrapLines(ctx, panel.narrationBanner.toUpperCase(), w - 112);
        bannerLines.slice(0, 2).forEach((line, idx) => {
          ctx.fillText(line, 52, panelTop + 76 + idx * 24);
        });

        // Scene Art Direction Description
        ctx.fillStyle = resolvedPalette.inkText;
        ctx.font = '500 20px "DM Sans", sans-serif';
        const sceneLines = wrapLines(ctx, panel.sceneDescription, w - 112);
        sceneLines.slice(0, aspect === '9:16' ? 8 : 3).forEach((line, idx) => {
          ctx.fillText(line, 52, panelTop + 132 + idx * 30);
        });
        ctx.restore();

        // Dark Noir Graphic Speech Box
        const bubbleY = aspect === '9:16' ? 548 : 322;
        ctx.fillStyle = 'rgba(9, 11, 18, 0.94)';
        ctx.fillRect(36, bubbleY, w - 72, 118);
        ctx.strokeStyle = resolvedPalette.accentSecondary;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(36, bubbleY, w - 72, 118);

        ctx.fillStyle = resolvedPalette.accentPrimary;
        ctx.font = 'bold 13px "JetBrains Mono", monospace';
        ctx.fillText(`// ${panel.speaker.toUpperCase()}`, 54, bubbleY + 26);

        ctx.fillStyle = resolvedPalette.inkText;
        ctx.font = 'bold 20px "DM Sans", sans-serif';
        const quoteLines = wrapLines(ctx, `"${panel.speechBubble}"`, w - 110);
        quoteLines.slice(0, 3).forEach((line, idx) => {
          ctx.fillText(line, 54, bubbleY + 56 + idx * 26);
        });
      } else {
        // Engine 1: Anime / Cyberpunk / Dark Noir Brutalist Cinema Composition
        // Reactive Audio Spectrum Bar
        const barCount = 30;
        const barAreaW = w - 72;
        const barStep = barAreaW / barCount;
        for (let b = 0; b < barCount; b++) {
          const wave = playing
            ? 8 + Math.abs(Math.sin(timeSec * 8.5 + b * 0.55)) * 28
            : 5 + ((b * 7) % 14);
          ctx.fillStyle =
            b / barCount <= pct
              ? resolvedPalette.accentPrimary
              : hexToRgba(resolvedPalette.accentSecondary, 0.35);
          ctx.fillRect(36 + b * barStep, 92 + (32 - wave) / 2, barStep * 0.52, wave);
        }

        // Brutalist Graphic Callout Block
        const cardY = 148;
        const cardH = aspect === '9:16' ? 176 : 124;
        ctx.fillStyle = 'rgba(6, 9, 16, 0.84)';
        ctx.fillRect(36, cardY, w - 72, cardH);
        ctx.strokeStyle = hexToRgba(resolvedPalette.accentPrimary, 0.7);
        ctx.lineWidth = 2;
        ctx.strokeRect(36, cardY, w - 72, cardH);

        // High-impact Brutalist Focal Callout Header
        ctx.fillStyle = resolvedPalette.accentPrimary;
        ctx.font = 'bold 13px "JetBrains Mono", monospace';
        ctx.fillText(
          `${activeBeat?.focalCaption ?? 'SIGNAL OVER NOISE'}`,
          54,
          cardY + 28
        );

        // Hook Display Copy
        ctx.fillStyle = resolvedPalette.inkText;
        ctx.font = '700 22px "Bricolage Grotesque", "DM Sans", sans-serif';
        const hookLines = wrapLines(ctx, timelineData.hook, w - 108);
        hookLines.slice(0, aspect === '9:16' ? 3 : 2).forEach((line, idx) => {
          ctx.fillText(line, 54, cardY + 62 + idx * 30);
        });

        // Shot & Lighting Camera Note
        if (activeBeat) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
          ctx.font = '500 12px "JetBrains Mono", monospace';
          ctx.fillText(
            `SHOT: ${activeBeat.shotType.slice(0, 44)}`,
            54,
            cardY + cardH - 16
          );
        }
      }

      // Beat-Synced Kinetic Caption Stage with Chromatic Accent Pop
      if (showCaptions) {
        const capY =
          activeRun.artifact.kind === 'vintage-comic'
            ? h - 102
            : aspect === '9:16'
              ? h * 0.62
              : h * 0.72;

        ctx.fillStyle = 'rgba(5, 7, 13, 0.88)';
        ctx.fillRect(32, capY - 52, w - 64, 102);
        ctx.strokeStyle = hexToRgba(resolvedPalette.accentSecondary, 0.45);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(32, capY - 52, w - 64, 102);

        if (activeSegIdx >= 0) {
          const start = Math.max(0, activeSegIdx - 2);
          const windowSegs = timelineData.segments.slice(start, activeSegIdx + 3);
          ctx.font = '800 34px "Bricolage Grotesque", sans-serif';
          const totalWordsWidth = windowSegs.reduce(
            (acc, s) => acc + ctx.measureText(`${s.word} `).width,
            0
          );
          let cursorX = Math.max(48, (w - totalWordsWidth) / 2);
          windowSegs.forEach((seg, offset) => {
            const isCurrent = start + offset === activeSegIdx;
            const clean = seg.word.toLowerCase().replace(/[^a-z0-9]/g, '');
            const isEmphasis = timelineData.emphasisWords.has(clean);
            const wordW = ctx.measureText(seg.word).width;

            if (isCurrent) {
              // Subtle anime/cyberpunk chromatic shadow offset
              ctx.fillStyle = hexToRgba(resolvedPalette.accentSecondary, 0.55);
              ctx.fillText(seg.word, cursorX + 2, capY + 11);
              ctx.fillStyle = resolvedPalette.accentPrimary;
              ctx.fillText(seg.word, cursorX, capY + 9);
              // Underline kinetic accent bar
              ctx.fillRect(cursorX, capY + 20, wordW, 4);
            } else {
              ctx.fillStyle = isEmphasis
                ? resolvedPalette.accentSecondary
                : resolvedPalette.inkText;
              ctx.fillText(seg.word, cursorX, capY + 9);
            }
            cursorX += ctx.measureText(`${seg.word} `).width;
          });
        } else {
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '600 20px "DM Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Press Play Suite to preview kinetic captions & voiceover', w / 2, capY + 6);
          ctx.textAlign = 'left';
        }
      }

      // Footer Cinema Timeline Progress Bar
      ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
      ctx.fillRect(0, h - 8, w, 8);
      ctx.fillStyle = resolvedPalette.accentPrimary;
      ctx.fillRect(0, h - 8, w * pct, 8);
    },
    [
      activeRun,
      aspect,
      config.voiceName,
      playing,
      resolvedBeats,
      resolvedPalette,
      showCaptions,
      studioAudioLabel,
      studioAudioUrl,
      styleOverride,
      timelineData.creativeDirection?.aestheticLabel,
      timelineData.duration,
      timelineData.emphasisWords,
      timelineData.hook,
      timelineData.panels,
      timelineData.segments,
    ]
  );

  // Redraw canvas whenever currentTime / state changes
  useEffect(() => {
    drawFrame(currentTime);
  }, [currentTime, drawFrame]);

  // Animation playback loop (syncs to Studio WAV audio when active!)
  useEffect(() => {
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastFrameTsRef.current = null;
      return;
    }

    const tick = (ts: number) => {
      if (
        voiceEnabled &&
        studioAudioUrl &&
        studioAudioElRef.current &&
        !studioAudioElRef.current.paused
      ) {
        const el = studioAudioElRef.current;
        const dur =
          Number.isFinite(el.duration) && el.duration > 0 ? el.duration : timelineData.duration;
        const syncedSec = (el.currentTime / dur) * timelineData.duration;
        setCurrentTime(Math.min(timelineData.duration, syncedSec));
      } else if (lastFrameTsRef.current !== null) {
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
  }, [playing, speed, studioAudioUrl, timelineData.duration, stopSpeech, voiceEnabled]);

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
    if ((!timelineData.segments.length && !timelineData.scriptText.trim()) || !activeRun) return;
    const shaped = buildShapedSubtitlesFromScript({
      scriptText: timelineData.scriptText,
      segments: timelineData.segments,
      durationMs: Math.round(timelineData.duration * 1000),
      profile: NETFLIX_EN,
    });
    const srtBody =
      shaped.subtitles.length > 0
        ? buildSubtitleSrt(shaped.subtitles)
        : timelineData.segments
            .map(
              (seg, i) =>
                `${i + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.word}\n`
            )
            .join('\n');
    const blob = new Blob([srtBody], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zerorun-${activeRun.topicHash}-netflix.srt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRenderBroadcastMp4 = async () => {
    if (!activeRun || renderingMp4) return;
    setRenderingMp4(true);
    setExportError(null);
    setMp4SuccessNote(null);
    try {
      const res = await renderBroadcastMp4Api({
        runId: activeRun.id,
        wavBase64: studioAudioBase64,
        aspect,
        addMusicBed: true,
        masterAudio: true,
      });
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zerorun-${activeRun.engineId}-${activeRun.topicHash}-${aspect.replace(':', 'x')}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      const durStr = res.durationMs ? `${(res.durationMs / 1000).toFixed(1)}s` : '';
      const lufsStr = res.loudnessLufs !== null ? ` · ${res.loudnessLufs} LUFS` : '';
      setMp4SuccessNote(`Exported H.264 MP4 (${aspect}${durStr ? ` · ${durStr}` : ''}${lufsStr})`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Broadcast MP4 render failed.');
    } finally {
      setRenderingMp4(false);
    }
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
    return resolvedBeats.map((b) => ({
      label: b.beatLabel,
      timeSec: Number((b.startPct * timelineData.duration).toFixed(2)),
    }));
  }, [activeRun, resolvedBeats, timelineData.duration, timelineData.panels]);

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
            voiceover, kinetic captions, -14 LUFS broadcast mastering, and export H.264 MP4 or WebM cuts here.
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
      {/* Hidden synchronized Studio WAV player */}
      {studioAudioUrl && (
        <audio
          ref={studioAudioElRef}
          src={studioAudioUrl}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(timelineData.duration);
          }}
        />
      )}

      {!embedded && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">
              Anime / Noir / Brutalist Canvas Engine · Gemini 3.8 Studio VO · Pre-Publish Gate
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
            {videoRuns.map((r) => {
              const eng = resolveStudioEngine(r.engineId, config);
              return (
                <option key={r.id} value={r.id}>
                  {eng.shortLabel} · {r.topicTitle.slice(0, 48)}
                  {r.archivedAt ? ' [Archived]' : ''}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {activeRun && (
        <CreativeDirectionBanner
          creativeDirection={activeRun.artifact.creativeDirection}
          scriptPolish={activeRun.artifact.scriptPolish}
          compact
        />
      )}

      {/* Playback Stage + Studio VO + Review Gate */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Cinema Canvas Stage */}
        <div className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {activeRun?.sourceCommunity} · Critic {activeRun?.finalScore}/10
              {activeRun?.artifact.creativeDirection
                ? ` · Director ${activeRun.artifact.creativeDirection.directorScore}/10`
                : ''}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {/* Visual Aesthetic Pillar Selector */}
              <select
                value={styleOverride}
                onChange={(e) => setStyleOverride(e.target.value as StyleOverride)}
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 font-mono text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                aria-label="Visual aesthetic look"
              >
                <option value="director">Director Cut (Auto)</option>
                <option value="anime-noir">Anime Noir</option>
                <option value="cyberpunk-brutalist">Cyberpunk Brutalist</option>
                <option value="scifi-futurist">Sci-Fi Futurist</option>
                <option value="dark-noir-manga">Dark Noir Manga</option>
              </select>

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
          </div>

          {/* Canvas Frame */}
          <div className="flex justify-center rounded-lg border border-slate-800 bg-[#05070D] p-3">
            <canvas
              ref={canvasRef}
              width={aspect === '9:16' ? 540 : 960}
              height={aspect === '9:16' ? 960 : 540}
              className={`rounded border border-slate-800/80 ${
                aspect === '9:16' ? 'max-h-[480px] w-auto' : 'w-full max-w-[680px] h-auto'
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
                <span>{voiceEnabled ? (studioAudioUrl ? 'WAV On' : 'Voice On') : 'Muted'}</span>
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

          {/* Unified Download Assets + Lifecycle Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {activeRun && (
                <DownloadAssetsMenu
                  run={activeRun}
                  config={config}
                  align="left"
                  wavBase64={studioAudioBase64}
                  aspect={aspect}
                  onError={(msg) => setExportError(msg)}
                />
              )}
              <button
                type="button"
                disabled={renderingMp4 || !activeRun}
                onClick={() => void handleRenderBroadcastMp4()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {renderingMp4 ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="tabular-nums">Rendering MP4 · {mp4RenderEta.compactEta}</span>
                  </>
                ) : (
                  <>
                    <Film className="h-3.5 w-3.5" />
                    <span>Export Broadcast .mp4</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={exportProgress !== null}
                onClick={() => void handleExportWebm()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="tabular-nums">
                  {exportProgress !== null
                    ? `Recording ${exportProgress}% · ${webmExportEta.compactEta}`
                    : 'Canvas .webm'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSrt}
                title="Download Netflix-spec shaped SRT captions"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>.srt</span>
              </button>
            </div>

            {activeRun && onStateUpdate && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const next = await updateRunLifecycleApi(
                        activeRun.id,
                        activeRun.archivedAt ? 'unarchive' : 'archive'
                      );
                      onStateUpdate(next);
                    } catch (err) {
                      setExportError(err instanceof Error ? err.message : 'Archive failed.');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-amber-500/50 hover:text-amber-300 whitespace-nowrap shrink-0"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>{activeRun.archivedAt ? 'Unarchive' : 'Archive'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const next = await updateRunLifecycleApi(activeRun.id, 'trash');
                      onStateUpdate(next);
                    } catch (err) {
                      setExportError(err instanceof Error ? err.message : 'Send to trash failed.');
                    }
                  }}
                  title="Send to Trash (3-day retention)"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-red-500/50 hover:text-red-300 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Trash</span>
                </button>
              </div>
            )}

            {mp4SuccessNote && (
              <span className="font-mono text-[11px] text-emerald-400">{mp4SuccessNote}</span>
            )}
            {exportError && <span className="text-xs text-red-400">{exportError}</span>}
          </div>
        </div>

        {/* Right: Studio Voiceover Selector + Review Gate + Social Publishing + Inspection */}
        <div className="space-y-4 xl:col-span-5">
          {activeRun && (
            <VoiceoverStudioSelector
              scriptText={timelineData.scriptText}
              engineId={activeRun.engineId}
              scriptPolish={activeRun.artifact.scriptPolish}
              selectedTier={voTier}
              selectedVoice={voPersona}
              onTierChange={setVoTier}
              onVoiceChange={setVoPersona}
              onStudioAudioReady={(url, label, wavBase64) => {
                setStudioAudioUrl(url);
                setStudioAudioBase64(wavBase64 ?? null);
                setStudioAudioLabel(label);
              }}
              compact
            />
          )}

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
