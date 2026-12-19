/**
 * Broadcast Subtitles Engine (ported from NarrateCue shared/subtitle-spec.ts,
 * shared/subtitles.ts, shared/shorts.ts, and shared/script.ts).
 *
 * - Netflix-spec line breaking (42 chars/line, max 2 lines, no stranded prepositions/articles)
 * - Word-preserving cue shaping with reading-speed / duration QC diagnostics
 * - SRT, WebVTT, and FFmpeg libass (.ass) styled broadcast caption builders (9:16 & 16:9)
 */

import type { CaptionSegment } from '../../types.ts';

export interface SubtitleProfile {
  id: string;
  name: string;
  maxCharsPerLine: number;
  maxLines: number;
  cps: { adult: number; children: number };
  minDurationMs: number;
  maxDurationMs: number;
  minGapFrames: number;
  closeGapsUnderMs: number;
  language?: string;
}

export const NETFLIX_EN: SubtitleProfile = {
  id: 'netflix-en',
  name: 'Netflix English',
  maxCharsPerLine: 42,
  maxLines: 2,
  cps: { adult: 20, children: 17 },
  minDurationMs: Math.round(5000 / 6),
  maxDurationMs: 7000,
  minGapFrames: 2,
  closeGapsUnderMs: 500,
  language: 'en-US',
};

export const SHORTS_MOBILE: SubtitleProfile = {
  id: 'shorts-9x16',
  name: 'Shorts / Reels 9:16',
  maxCharsPerLine: 28,
  maxLines: 2,
  cps: { adult: 22, children: 18 },
  minDurationMs: 700,
  maxDurationMs: 4500,
  minGapFrames: 2,
  closeGapsUnderMs: 350,
  language: 'en-US',
};

export type Audience = 'adult' | 'children';
export const FALLBACK_FPS = 24;

const SMALL_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'if', 'of', 'to', 'in', 'on', 'at', 'by', 'for',
  'with', 'from', 'into', 'onto', 'as', 'than', 'that', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  'is', 'are', 'was', 'were', 'be', 'not', 'very', 'this', 'these', 'those', 'who', 'which', 'when',
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'y', 'e', 'o', 'u', 'ni', 'pero', 'que', 'de', 'del',
  'al', 'en', 'con', 'por', 'para', 'sin', 'sobre', 'entre', 'hacia', 'hasta', 'desde', 'mi', 'tu', 'su',
  'mis', 'tus', 'sus', 'nuestro', 'nuestra', 'se', 'lo', 'le', 'les', 'me', 'te', 'nos', 'no', 'muy', 'como',
  'cuando', 'donde', 'si', 'es', 'son',
]);

const BREAK_BEFORE = new Set([
  'and', 'or', 'but', 'because', 'so', 'if', 'when', 'while', 'who', 'which', 'that', 'to', 'of', 'in', 'on',
  'with', 'for', 'from', 'y', 'o', 'pero', 'porque', 'que', 'cuando', 'mientras', 'quien', 'de', 'en', 'con',
  'para', 'por', 'sin',
]);

const bare = (w: string) =>
  w.toLowerCase().replace(/^[^a-z0-9\u00c0-\u024f]+|[^a-z0-9\u00c0-\u024f]+$/g, '');

/** SRT timestamp from whole milliseconds (no floating-point drift). */
export function formatSrtTimeMs(totalMs: number): string {
  const ms = Math.max(0, Math.round(totalMs));
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(
    Math.floor((ms % 3_600_000) / 60_000)
  )}:${pad(Math.floor((ms % 60_000) / 1000))},${pad(ms % 1000, 3)}`;
}

/** WebVTT timestamp from whole milliseconds. */
export function formatVttTimeMs(totalMs: number): string {
  return formatSrtTimeMs(totalMs).replace(',', '.');
}

/**
 * Lays out text in at most `maxLines` lines of at most `maxChars`, choosing
 * the most natural linguistic break. Returns null if it does not fit.
 */
export function breakLines(
  text: string,
  maxChars: number,
  maxLines = 2
): string[] | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= maxChars) return [t];
  if (maxLines < 2) return null;
  const words = t.split(' ');
  let best: { lines: string[]; score: number } | null = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    if (a.length > maxChars || b.length > maxChars) continue;
    const last = words[i - 1];
    const next = words[i];
    let score = Math.abs(a.length - b.length) / 4;
    if (b.length < a.length) score -= 1;
    if (/[.!?;:]$/.test(last)) score -= 16;
    else if (/,$/.test(last)) score -= 12;
    else if (BREAK_BEFORE.has(bare(next))) score -= 4;
    if (SMALL_WORDS.has(bare(last)) && !/[,.!?;:]$/.test(last)) score += 20;
    if (!best || score < best.score) best = { lines: [a, b], score };
  }
  return best?.lines ?? null;
}

/** Splits text into subtitle-sized chunks at sentence ends, clause ends, then word boundaries. */
export function splitForSubtitles(
  text: string,
  maxChars: number,
  maxLines = 2
): string[] {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return [];
  if (breakLines(t, maxChars, maxLines)) return [t];
  for (const pattern of [/(?<=[.!?…])\s+/, /(?<=[,;:])\s+/, /\s+/]) {
    const parts = t.split(pattern);
    if (parts.length < 2) continue;
    const out: string[] = [];
    for (const p of parts) {
      const joined = out.length ? `${out[out.length - 1]} ${p}` : p;
      if (out.length && breakLines(joined, maxChars, maxLines)) {
        out[out.length - 1] = joined;
      } else {
        out.push(p);
      }
    }
    if (out.every((p) => breakLines(p, maxChars, maxLines))) return out;
    if (pattern.source === '\\s+') return out;
    return out.flatMap((p) =>
      breakLines(p, maxChars, maxLines) ? [p] : splitForSubtitles(p, maxChars, maxLines)
    );
  }
  return [t];
}

export interface TimedText {
  startMs: number;
  endMs: number;
  text: string;
}

export interface Subtitle {
  startMs: number;
  endMs: number;
  lines: string[];
}

export type IssueKind =
  | 'too-fast'
  | 'too-short'
  | 'too-long'
  | 'too-wide'
  | 'too-many-lines';

export interface SubtitleIssue {
  index: number;
  startMs: number;
  kind: IssueKind;
  text: string;
  value: number;
  limit: number;
}

export const readingChars = (lines: string[]) => lines.join(' ').length;

/** Shapes timed texts into broadcast-compliant subtitles and reports any remaining spec issues. */
export function shapeSubtitles(
  items: TimedText[],
  profile: SubtitleProfile = NETFLIX_EN,
  opts: { fps?: number | null; audience?: Audience } = {}
): { subtitles: Subtitle[]; issues: SubtitleIssue[] } {
  const fps = opts.fps && opts.fps > 0 ? opts.fps : FALLBACK_FPS;
  const gapMs = Math.ceil((profile.minGapFrames * 1000) / fps);
  const cpsLimit = profile.cps[opts.audience ?? 'adult'];

  const subs: Subtitle[] = [];
  for (const it of [...items].sort((a, b) => a.startMs - b.startMs)) {
    const pieces = splitForSubtitles(it.text, profile.maxCharsPerLine, profile.maxLines);
    const total = pieces.reduce((n, p) => n + p.length, 0) || 1;
    let at = it.startMs;
    pieces.forEach((p, i) => {
      const end =
        i === pieces.length - 1
          ? it.endMs
          : Math.round(at + ((it.endMs - it.startMs) * p.length) / total);
      subs.push({
        startMs: at,
        endMs: Math.max(at + 100, end),
        lines: breakLines(p, profile.maxCharsPerLine, profile.maxLines) ?? [p],
      });
      at = end;
    });
  }

  for (let i = 0; i < subs.length; i++) {
    const s = subs[i];
    const next = subs[i + 1];
    if (next) {
      const gap = next.startMs - s.endMs;
      if (gap < gapMs || gap < profile.closeGapsUnderMs) {
        s.endMs = Math.max(s.startMs + 1, next.startMs - gapMs);
      }
    }
    const room = next ? next.startMs - gapMs : Infinity;
    if (s.endMs - s.startMs < profile.minDurationMs) {
      s.endMs = Math.max(s.endMs, Math.min(s.startMs + profile.minDurationMs, room));
    }
  }

  const issues: SubtitleIssue[] = [];
  subs.forEach((s, index) => {
    const text = s.lines.join(' ');
    const dur = s.endMs - s.startMs;
    const add = (kind: IssueKind, value: number, limit: number) =>
      issues.push({ index, startMs: s.startMs, kind, text, value, limit });

    const widest = Math.max(...s.lines.map((l) => l.length));
    if (s.lines.length > profile.maxLines) add('too-many-lines', s.lines.length, profile.maxLines);
    if (widest > profile.maxCharsPerLine) add('too-wide', widest, profile.maxCharsPerLine);
    if (dur > profile.maxDurationMs) add('too-long', dur, profile.maxDurationMs);
    if (dur < profile.minDurationMs) {
      add('too-short', dur, profile.minDurationMs);
      return;
    }
    const cps = readingChars(s.lines) / (dur / 1000);
    if (cps > cpsLimit) add('too-fast', Math.round(cps * 10) / 10, cpsLimit);
  });

  return { subtitles: subs, issues };
}

/**
 * Converts ZeroRun word-level CaptionSegments (or raw script text + duration) into
 * natural, Netflix/Shorts-shaped TimedText cues.
 */
export function buildShapedSubtitlesFromScript(params: {
  scriptText: string;
  segments?: CaptionSegment[];
  durationMs?: number;
  profile?: SubtitleProfile;
}): { subtitles: Subtitle[]; issues: SubtitleIssue[]; durationMs: number } {
  const profile = params.profile ?? NETFLIX_EN;
  const segments = params.segments ?? [];
  const rawText = params.scriptText.trim();

  if (segments.length > 0) {
    const totalMs =
      params.durationMs && params.durationMs > 0
        ? params.durationMs
        : Math.max(
            2000,
            Math.round((segments[segments.length - 1]?.endSec ?? 10) * 1000)
          );
    const joined = segments.map((s) => s.word).join(' ').trim();
    const startMs = Math.max(0, Math.round((segments[0]?.startSec ?? 0) * 1000));
    const shaped = shapeSubtitles(
      [{ startMs, endMs: totalMs, text: rawText || joined }],
      profile
    );
    return { ...shaped, durationMs: totalMs };
  }

  const words = rawText.split(/\s+/).filter(Boolean);
  const estDurationMs =
    params.durationMs && params.durationMs > 0
      ? params.durationMs
      : Math.max(4000, Math.round(words.length * 360));
  const shaped = shapeSubtitles(
    rawText ? [{ startMs: 0, endMs: estDurationMs, text: rawText }] : [],
    profile
  );
  return { ...shaped, durationMs: estDurationMs };
}

/** Formats shaped subtitles as an SRT file. */
export function buildSubtitleSrt(
  subs: Subtitle[],
  at: (ms: number) => number = (ms) => ms
): string {
  return subs
    .map(
      (s, i) =>
        `${i + 1}\n${formatSrtTimeMs(at(s.startMs))} --> ${formatSrtTimeMs(
          at(s.endMs)
        )}\n${s.lines.join('\n')}\n`
    )
    .join('\n');
}

/** Formats shaped subtitles as a WebVTT file. */
export function buildSubtitleVtt(
  subs: Subtitle[],
  at: (ms: number) => number = (ms) => ms
): string {
  const cues = subs.map((s, i) => {
    const safeLines = s.lines.map((l) =>
      l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    );
    return `${i + 1}\n${formatVttTimeMs(at(s.startMs))} --> ${formatVttTimeMs(
      at(s.endMs)
    )}\n${safeLines.join('\n')}\n`;
  });
  return ['WEBVTT', '', ...cues].join('\n');
}

export interface ParsedCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

const TIME_RE = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function stampToMs(stamp: string): number {
  const m = TIME_RE.exec(stamp.trim());
  if (!m) throw new Error(`Invalid subtitle timestamp: "${stamp}"`);
  const [, h = '0', min, s, frac] = m;
  return (
    Number(h) * 3_600_000 +
    Number(min) * 60_000 +
    Number(s) * 1000 +
    Number(frac.padEnd(3, '0'))
  );
}

/** Parses WebVTT or SRT source into timed cues (milliseconds). */
export function parseCues(source: string): ParsedCue[] {
  const blocks = source
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/);
  const cues: ParsedCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [from, rest] = lines[at].split('-->');
    const to = rest.trim().split(/\s+/)[0];
    const text = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    cues.push({
      index: cues.length + 1,
      startMs: stampToMs(from),
      endMs: stampToMs(to),
      text,
    });
  }
  return cues;
}

/** Sanitizes text for ASS/libass: prevents override-tag injection while preserving newlines. */
export function assText(text: string): string {
  return text
    .replace(/\\/g, '\\\u200b')
    .replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'))
    .replace(/\r?\n/g, '\\N');
}

function assClock(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const h = Math.floor(cs / 360000);
  const m = Math.floor(cs / 6000) % 60;
  const s = Math.floor(cs / 100) % 60;
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

/** Converts #RRGGBB hex to ASS &H00BBGGRR color format. */
function hexToAssColor(hex: string | undefined, fallback = '&H0000E6FF'): string {
  if (!hex) return fallback;
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

/**
 * Builds a broadcast-ready ASS subtitle file for FFmpeg libass burn-in.
 * Adapted from NarrateCue shared/shorts.ts (`buildShortAss`) to support both
 * 9:16 vertical Shorts (720x1280) and 16:9 widescreen (1280x720).
 */
export interface AssSceneCallout {
  startMs: number;
  endMs: number;
  beatLabel: string;
  headline?: string;
}

export function buildBroadcastAss(params: {
  subtitles: Subtitle[];
  title?: string;
  subtitleTag?: string;
  durationMs: number;
  aspect?: '9:16' | '16:9';
  accentHex?: string;
  sceneCallouts?: AssSceneCallout[];
}): string {
  const isVertical = (params.aspect ?? '9:16') === '9:16';
  const playResX = isVertical ? 720 : 1280;
  const playResY = isVertical ? 1280 : 720;
  const accentAss = hexToAssColor(params.accentHex, '&H00B5F000');

  const captionFontSize = isVertical ? 44 : 46;
  const captionMarginV = isVertical ? 260 : 88;
  const titleFontSize = isVertical ? 40 : 42;
  const titleMarginV = isVertical ? 140 : 62;
  const tagFontSize = isVertical ? 24 : 24;
  const tagMarginV = isVertical ? 88 : 28;
  const beatFontSize = isVertical ? 22 : 22;
  const beatMarginV = isVertical ? 470 : 210;
  const focalFontSize = isVertical ? 34 : 36;
  const focalMarginV = isVertical ? 520 : 250;

  const totalMs = Math.max(1000, Math.round(params.durationMs));

  const headerEvents: string[] = [];
  if (params.subtitleTag?.trim()) {
    headerEvents.push(
      `Dialogue: 0,${assClock(0)},${assClock(totalMs)},Badge,,0,0,0,,${assText(
        params.subtitleTag.trim().toUpperCase()
      )}`
    );
  }
  if (params.title?.trim()) {
    const wrappedTitle =
      breakLines(params.title.trim(), isVertical ? 26 : 44, 2)?.join('\n') ??
      params.title.trim().slice(0, 56);
    headerEvents.push(
      `Dialogue: 0,${assClock(0)},${assClock(totalMs)},Title,,0,0,0,,${assText(wrappedTitle)}`
    );
  }

  const sceneEvents: string[] = [];
  for (const callout of params.sceneCallouts ?? []) {
    const start = Math.max(0, callout.startMs);
    const end = Math.min(totalMs, Math.max(start + 200, callout.endMs));
    if (callout.beatLabel?.trim()) {
      sceneEvents.push(
        `Dialogue: 1,${assClock(start)},${assClock(end)},BeatTag,,0,0,0,,${assText(
          `[ ${callout.beatLabel.trim().toUpperCase()} ]`
        )}`
      );
    }
    if (callout.headline?.trim()) {
      const wrappedFocal =
        breakLines(callout.headline.trim(), isVertical ? 26 : 42, 2)?.join('\n') ??
        callout.headline.trim().slice(0, 64);
      sceneEvents.push(
        `Dialogue: 1,${assClock(start)},${assClock(end)},Focal,,0,0,0,,${assText(wrappedFocal)}`
      );
    }
  }

  const captionEvents = params.subtitles.map((s) => {
    const start = Math.max(0, s.startMs);
    const end = Math.min(totalMs, Math.max(start + 120, s.endMs));
    return `Dialogue: 2,${assClock(start)},${assClock(end)},Speech,,0,0,0,,${assText(
      s.lines.join('\n')
    )}`;
  });

  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Speech,DejaVu Sans,${captionFontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,0,0,1,3.5,1.5,2,48,48,${captionMarginV},1`,
    `Style: Title,DejaVu Sans,${titleFontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,3,1,8,56,56,${titleMarginV},1`,
    `Style: Badge,DejaVu Sans,${tagFontSize},${accentAss},${accentAss},&H00000000,&H80000000,1,0,0,0,100,100,1.5,0,1,2,1,8,56,56,${tagMarginV},1`,
    `Style: BeatTag,DejaVu Sans,${beatFontSize},${accentAss},${accentAss},&H00000000,&H80000000,1,0,0,0,100,100,2,0,1,2,1,2,56,56,${beatMarginV},1`,
    `Style: Focal,DejaVu Sans,${focalFontSize},&H00F8FAFC,&H00F8FAFC,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2.5,1,5,64,64,${focalMarginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...headerEvents,
    ...sceneEvents,
    ...captionEvents,
    '',
  ].join('\n');
}
