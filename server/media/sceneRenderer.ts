/**
 * Zero-dependency Multi-Scene Storyboard Builder & Procedural Cinema PNG Renderer.
 *
 * Converts a PipelineRun's `CreativeDirection.sceneBeats`, `ComicPanel[]`, or script
 * beats into an ordered storyboard and encodes distinct true-color RGBA PNG frames
 * (using Node's built-in `zlib.deflateSync` and `zlib.crc32`) tailored to each scene's
 * palette and `VisualMotif` — ready for FFmpeg Ken Burns (`zoompan`) and `xfade`.
 */

import { crc32, deflateSync } from 'zlib';
import type {
  ComicPanel,
  PipelineRun,
  VisualMotif,
  VisualStylePillar,
} from '../../src/types.ts';

export type CameraMotionPreset = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface StoryboardScene {
  index: number;
  total: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  beatLabel: string;
  headline: string;
  subline: string;
  motif: VisualMotif;
  stylePillar: VisualStylePillar;
  cameraMotion: CameraMotionPreset;
  bgPrimary: string;
  bgSecondary: string;
  accentPrimary: string;
  accentSecondary: string;
  inkText: string;
}

const COMIC_PALETTES: Record<
  ComicPanel['halftonePalette'],
  { bgPrimary: string; bgSecondary: string; accentPrimary: string; accentSecondary: string }
> = {
  'sepia-crimson': {
    bgPrimary: '#1A120E',
    bgSecondary: '#2C1B14',
    accentPrimary: '#DC2626',
    accentSecondary: '#F59E0B',
  },
  'slate-ochre': {
    bgPrimary: '#0F172A',
    bgSecondary: '#1E293B',
    accentPrimary: '#D97706',
    accentSecondary: '#38BDF8',
  },
  'cobalt-cream': {
    bgPrimary: '#0B132B',
    bgSecondary: '#1C2541',
    accentPrimary: '#3B82F6',
    accentSecondary: '#FEF3C7',
  },
  'charcoal-amber': {
    bgPrimary: '#111113',
    bgSecondary: '#221E18',
    accentPrimary: '#F59E0B',
    accentSecondary: '#E11D48',
  },
};

const MOTIF_CYCLE: VisualMotif[] = [
  'hud-reticle',
  'speed-lines',
  'monolith-grid',
  'noir-venetian',
  'halftone-slash',
  'skyline-rain',
];

const MOTION_CYCLE: CameraMotionPreset[] = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left'];

function mapCameraMotion(raw: string | undefined, idx: number): CameraMotionPreset {
  const lower = (raw ?? '').toLowerCase();
  if (lower.includes('zoom out') || lower.includes('pull back') || lower.includes('wide')) {
    return 'zoom-out';
  }
  if (lower.includes('left')) return 'pan-left';
  if (lower.includes('right') || lower.includes('track') || lower.includes('pan')) {
    return 'pan-right';
  }
  if (lower.includes('zoom') || lower.includes('push') || lower.includes('close')) {
    return 'zoom-in';
  }
  return MOTION_CYCLE[idx % MOTION_CYCLE.length];
}

function splitScriptSentences(text: string, targetCount: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return ['ZeroRun Studio Cut'];
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length >= 2) {
    return sentences.slice(0, Math.max(2, Math.min(6, targetCount)));
  }
  const words = clean.split(' ');
  const chunks: string[] = [];
  const count = Math.max(2, Math.min(4, targetCount));
  const perChunk = Math.max(1, Math.ceil(words.length / count));
  for (let i = 0; i < words.length; i += perChunk) {
    chunks.push(words.slice(i, i + perChunk).join(' '));
  }
  return chunks.slice(0, count);
}

/**
 * Extracts a multi-scene storyboard from any PipelineRun so FFmpeg composites
 * distinct per-beat frames instead of a static single-color box.
 */
export function buildSceneStoryboard(run: PipelineRun, totalDurationMs: number): StoryboardScene[] {
  const safeTotalMs = Math.max(3000, Math.round(totalDurationMs));
  const art = run.artifact;
  const cd = art.creativeDirection;

  const basePalette = {
    bgPrimary: cd?.palette?.bgPrimary || '#070B14',
    bgSecondary: cd?.palette?.bgSecondary || '#121B2E',
    accentPrimary: cd?.palette?.accentPrimary || '#10B981',
    accentSecondary: cd?.palette?.accentSecondary || '#38BDF8',
    inkText: cd?.palette?.inkText || '#F8FAFC',
  };
  const stylePillar: VisualStylePillar = cd?.stylePillar ?? 'cyberpunk-brutalist';

  // 1. Engine 2 (Vintage Comic): prefer the 6 comic panels directly
  if (art.kind === 'vintage-comic' && Array.isArray(art.panels) && art.panels.length >= 2) {
    const panels = art.panels.slice(0, 8);
    const total = panels.length;
    return panels.map((panel, idx) => {
      const startMs = Math.round((idx * safeTotalMs) / total);
      const endMs = idx === total - 1 ? safeTotalMs : Math.round(((idx + 1) * safeTotalMs) / total);
      const pal = COMIC_PALETTES[panel.halftonePalette] ?? basePalette;
      return {
        index: idx,
        total,
        startMs,
        endMs,
        durationMs: Math.max(800, endMs - startMs),
        beatLabel: `PANEL 0${panel.panelNumber || idx + 1}`,
        headline: (panel.narrationBanner || panel.sceneDescription || run.topicTitle).slice(0, 72),
        subline: panel.speechBubble ? `${panel.speaker || 'NARRATOR'}: ${panel.speechBubble}`.slice(0, 96) : '',
        motif: idx % 2 === 0 ? 'halftone-slash' : 'noir-venetian',
        stylePillar: 'dark-noir-manga',
        cameraMotion: mapCameraMotion(panel.cameraMotion, idx),
        bgPrimary: pal.bgPrimary,
        bgSecondary: pal.bgSecondary,
        accentPrimary: pal.accentPrimary,
        accentSecondary: pal.accentSecondary,
        inkText: '#FAFAF9',
      };
    });
  }

  // 2. Creative Direction sceneBeats (available on all modern runs)
  if (cd?.sceneBeats && cd.sceneBeats.length >= 2) {
    const beats = [...cd.sceneBeats]
      .sort((a, b) => (a.startPct ?? 0) - (b.startPct ?? 0))
      .slice(0, 6);
    const total = beats.length;
    return beats.map((beat, idx) => {
      const startPct = idx === 0 ? 0 : Math.max(0, Math.min(95, Number(beat.startPct) || Math.round((idx / total) * 100)));
      const nextPct =
        idx === total - 1
          ? 100
          : Math.max(
              startPct + 8,
              Math.min(98, Number(beats[idx + 1]?.startPct) || Math.round(((idx + 1) / total) * 100))
            );
      const startMs = Math.round((startPct / 100) * safeTotalMs);
      const endMs = idx === total - 1 ? safeTotalMs : Math.round((nextPct / 100) * safeTotalMs);
      return {
        index: idx,
        total,
        startMs,
        endMs,
        durationMs: Math.max(900, endMs - startMs),
        beatLabel: (beat.beatLabel || `BEAT 0${idx + 1}`).toUpperCase().slice(0, 28),
        headline: (beat.focalCaption || run.topicTitle).slice(0, 72),
        subline: `${beat.shotType || 'CINEMA CUT'} · ${beat.lighting || 'HIGH CONTRAST'}`.slice(0, 72),
        motif: beat.motif || MOTIF_CYCLE[idx % MOTIF_CYCLE.length],
        stylePillar,
        cameraMotion: mapCameraMotion(beat.shotType, idx),
        bgPrimary: basePalette.bgPrimary,
        bgSecondary: basePalette.bgSecondary,
        accentPrimary: idx % 2 === 0 ? basePalette.accentPrimary : basePalette.accentSecondary,
        accentSecondary: idx % 2 === 0 ? basePalette.accentSecondary : basePalette.accentPrimary,
        inkText: basePalette.inkText,
      };
    });
  }

  // 3. Fallback: derive 3-4 rhythmic beats from the winning script or copy
  const scriptSource =
    art.kind === 'satire-commentary'
      ? (art.drafts[art.winningDraftIndex] ?? art.drafts[0])?.script || art.angle || run.topicTitle
      : art.kind === 'vintage-comic'
        ? art.narrationScript || art.episodeTitle
        : art.kind === 'trend-jacking'
          ? `${art.selectedPost}. ${art.replyFunnelHook}`
          : art.introVerdict || art.pageTitle || run.topicTitle;

  const chunks = splitScriptSentences(scriptSource, 4);
  const labels = ['COLD OPEN', 'ESCALATION', 'TWIST', 'PUNCHLINE'];
  const total = chunks.length;

  return chunks.map((chunk, idx) => {
    const startMs = Math.round((idx * safeTotalMs) / total);
    const endMs = idx === total - 1 ? safeTotalMs : Math.round(((idx + 1) * safeTotalMs) / total);
    return {
      index: idx,
      total,
      startMs,
      endMs,
      durationMs: Math.max(900, endMs - startMs),
      beatLabel: labels[idx] ?? `BEAT 0${idx + 1}`,
      headline: chunk.slice(0, 72),
      subline: run.sourceCommunity,
      motif: MOTIF_CYCLE[idx % MOTIF_CYCLE.length],
      stylePillar,
      cameraMotion: MOTION_CYCLE[idx % MOTION_CYCLE.length],
      bgPrimary: basePalette.bgPrimary,
      bgSecondary: basePalette.bgSecondary,
      accentPrimary: idx % 2 === 0 ? basePalette.accentPrimary : basePalette.accentSecondary,
      accentSecondary: idx % 2 === 0 ? basePalette.accentSecondary : basePalette.accentPrimary,
      inkText: basePalette.inkText,
    };
  });
}

function parseHexRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex ?? '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput) >>> 0, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/** Encodes raw RGB (3 bytes/pixel) raster into a standard non-interlaced PNG buffer. */
export function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // Filter type 0 (None)
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 3 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(
  buf: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) return;
  const idx = (y * width + x) * 3;
  const a = Math.min(1, alpha);
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
}

function fillRect(
  buf: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  rgb: [number, number, number],
  alpha: number
): void {
  const sx = Math.max(0, Math.floor(x0));
  const sy = Math.max(0, Math.floor(y0));
  const ex = Math.min(width, Math.ceil(x0 + w));
  const ey = Math.min(height, Math.ceil(y0 + h));
  for (let y = sy; y < ey; y++) {
    for (let x = sx; x < ex; x++) {
      blendPixel(buf, width, height, x, y, rgb[0], rgb[1], rgb[2], alpha);
    }
  }
}

/**
 * Renders a visually distinct procedural cinema frame PNG for a single StoryboardScene.
 * Runs in pure Node.js with zero native/npm dependencies (~20–40ms per frame).
 */
export function renderScenePngBuffer(
  scene: StoryboardScene,
  dims: { width: number; height: number }
): Buffer {
  const { width, height } = dims;
  const rgb = new Uint8Array(width * height * 3);

  const bg1 = parseHexRgb(scene.bgPrimary, [7, 11, 20]);
  const bg2 = parseHexRgb(scene.bgSecondary, [18, 27, 46]);
  const acc1 = parseHexRgb(scene.accentPrimary, [16, 185, 129]);
  const acc2 = parseHexRgb(scene.accentSecondary, [56, 189, 248]);

  const cx = width * (0.35 + ((scene.index * 19) % 30) / 100);
  const cy = height * (0.32 + ((scene.index * 13) % 24) / 100);
  const maxDist = Math.hypot(width, height) * 0.65;

  // Base gradient + atmospheric radial glow + motif pattern
  for (let y = 0; y < height; y++) {
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const dist = Math.hypot(x - cx, y - cy);
      const glow = Math.max(0, 1 - dist / maxDist);
      const glowSq = glow * glow;

      // Vignette darkens corners for cinematic depth
      const vx = tx - 0.5;
      const vy = ty - 0.5;
      const vig = Math.max(0.58, 1 - (vx * vx + vy * vy) * 1.15);

      let r = (bg1[0] * (1 - ty) + bg2[0] * ty + acc1[0] * glowSq * 0.24) * vig;
      let g = (bg1[1] * (1 - ty) + bg2[1] * ty + acc1[1] * glowSq * 0.24) * vig;
      let b = (bg1[2] * (1 - ty) + bg2[2] * ty + acc1[2] * glowSq * 0.24) * vig;

      // Motif-specific geometric layers
      if (scene.motif === 'monolith-grid') {
        const gridStep = 48;
        if (x % gridStep < 2 || y % gridStep < 2) {
          r += acc1[0] * 0.12;
          g += acc1[1] * 0.12;
          b += acc1[2] * 0.12;
        }
      } else if (scene.motif === 'noir-venetian') {
        const stripe = ((y + Math.floor(x * 0.28)) % 44);
        if (stripe < 18) {
          r *= 0.62;
          g *= 0.62;
          b *= 0.62;
        }
      } else if (scene.motif === 'halftone-slash') {
        const dx = (x % 16) - 8;
        const dy = (y % 16) - 8;
        const dotR = 2.2 + ty * 2.8;
        if (dx * dx + dy * dy < dotR * dotR) {
          r += acc2[0] * 0.13;
          g += acc2[1] * 0.13;
          b += acc2[2] * 0.13;
        }
        const slashDist = Math.abs((x - width * 0.5) * 0.8 + (y - height * 0.45) * 0.45);
        if (slashDist < 18) {
          r += acc1[0] * 0.28;
          g += acc1[1] * 0.28;
          b += acc1[2] * 0.28;
        }
      } else if (scene.motif === 'speed-lines') {
        const ang = Math.atan2(y - cy, x - cx);
        const ray = Math.abs(Math.sin(ang * 24 + scene.index));
        if (ray > 0.94 && dist > 110) {
          r += acc2[0] * 0.22;
          g += acc2[1] * 0.22;
          b += acc2[2] * 0.22;
        }
      } else if (scene.motif === 'hud-reticle') {
        if (y % 4 === 0) {
          r *= 0.9;
          g *= 0.9;
          b *= 0.9;
        }
        if (Math.abs(dist - 150) < 2.2 || Math.abs(dist - 240) < 1.6) {
          r += acc1[0] * 0.42;
          g += acc1[1] * 0.42;
          b += acc1[2] * 0.42;
        }
      } else if (scene.motif === 'skyline-rain') {
        const rain = (x * 3 + y) % 59;
        if (rain === 0 && (y + x) % 13 < 6) {
          r += acc2[0] * 0.25;
          g += acc2[1] * 0.25;
          b += acc2[2] * 0.25;
        }
      }

      const idx = (y * width + x) * 3;
      rgb[idx] = Math.max(0, Math.min(255, Math.round(r)));
      rgb[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      rgb[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
  }

  // Skyline silhouette blocks for skyline-rain motif
  if (scene.motif === 'skyline-rain') {
    const colCount = 12;
    const colW = Math.ceil(width / colCount);
    for (let c = 0; c < colCount; c++) {
      const hFrac = 0.14 + (((c * 37 + scene.index * 17) % 19) / 100);
      const bH = Math.round(height * hFrac);
      fillRect(rgb, width, height, c * colW, height - bH - 220, colW - 4, bH, [4, 7, 14], 0.72);
      // Neon roof trim
      fillRect(rgb, width, height, c * colW, height - bH - 220, colW - 4, 3, acc1, 0.75);
    }
  }

  // Brutalist cinema top bar + beat progress bar + frame border + lower caption scrim
  const isVertical = height > width;
  const pad = isVertical ? 28 : 32;
  const progressFrac = Math.min(1, (scene.index + 1) / Math.max(1, scene.total));

  // Top progress track
  fillRect(rgb, width, height, 0, 0, width, 8, [15, 23, 42], 0.85);
  fillRect(rgb, width, height, 0, 0, Math.round(width * progressFrac), 8, acc1, 0.95);

  // Subtle accent cinema border
  fillRect(rgb, width, height, pad, pad, width - pad * 2, 2, acc1, 0.45);
  fillRect(rgb, width, height, pad, height - pad - 2, width - pad * 2, 2, acc1, 0.45);
  fillRect(rgb, width, height, pad, pad, 2, height - pad * 2, acc1, 0.45);
  fillRect(rgb, width, height, width - pad - 2, pad, 2, height - pad * 2, acc1, 0.45);

  // Corner brackets (HUD cinema touch)
  const brk = 26;
  fillRect(rgb, width, height, pad, pad, brk, 4, acc2, 0.9);
  fillRect(rgb, width, height, pad, pad, 4, brk, acc2, 0.9);
  fillRect(rgb, width, height, width - pad - brk, pad, brk, 4, acc2, 0.9);
  fillRect(rgb, width, height, width - pad - 4, pad, 4, brk, acc2, 0.9);

  // Lower third caption safe-zone scrim
  const bandY = isVertical ? height - 370 : height - 175;
  const bandH = isVertical ? 225 : 130;
  fillRect(rgb, width, height, pad + 8, bandY, width - (pad + 8) * 2, bandH, [3, 6, 12], 0.78);
  fillRect(rgb, width, height, pad + 8, bandY, width - (pad + 8) * 2, 3, acc1, 0.85);

  return encodeRgbPng(width, height, rgb);
}
