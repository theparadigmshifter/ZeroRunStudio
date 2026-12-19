import type { CaptionSegment, EngineId } from '../../types.ts';

export interface PromotePayload {
  engineId: EngineId;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  notes: string;
}

export function buildPreviewSegments(script: string, rateStr: string): CaptionSegment[] {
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

export function pickBestBrowserVoice(): SpeechSynthesisVoice | null {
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

export function formatCameraMotionCue(raw: string | undefined): string {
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
