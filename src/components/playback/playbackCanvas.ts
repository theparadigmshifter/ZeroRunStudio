import type {
  CaptionSegment,
  CreativeDirection,
  SceneVisualCue,
  VisualStylePillar,
} from '../../types.ts';

export type StyleOverride = 'director' | VisualStylePillar;

export const STYLE_PRESETS: Record<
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

export function buildCaptionsFromText(text: string): CaptionSegment[] {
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

export function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

export function wrapLines(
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

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255,42,95,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function formatCameraMotionCue(raw: string | undefined): string {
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

export function pickBestVoice(): SpeechSynthesisVoice | null {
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
export function paintAtmosphericBackdrop(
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
