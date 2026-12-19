/**
 * Audio-Aligned Caption Timing & Procedural Beat-Synced Transition SFX Synthesizer.
 * Zero external dependencies — pure TypeScript DSP generating standard 16-bit PCM WAV.
 */

import type { CaptionSegment } from '../../src/types.ts';
import { pcm16Wav } from '../narratecue/wavTools.ts';

/**
 * Re-times word-level caption segments so they span the actual measured voiceover
 * duration naturally — weighting word length and sentence-ending punctuation pauses
 * instead of assuming a flat 0.36s/word rate.
 */
export function alignCaptionSegmentsToDuration(
  scriptText: string,
  targetDurationMs: number,
  existingSegments?: CaptionSegment[]
): CaptionSegment[] {
  const safeDurationSec = Math.max(1.5, targetDurationMs / 1000);

  // If valid pre-existing segments already cover roughly the same duration, linearly rescale them
  if (existingSegments && existingSegments.length > 0) {
    const rawEnd = existingSegments[existingSegments.length - 1]?.endSec ?? 0;
    if (rawEnd > 0.5) {
      const scale = safeDurationSec / rawEnd;
      return existingSegments.map((seg) => ({
        word: seg.word,
        startSec: Number((seg.startSec * scale).toFixed(3)),
        endSec: Number((seg.endSec * scale).toFixed(3)),
      }));
    }
  }

  const words = scriptText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  // Weight each word by syllable-like character count + natural punctuation pause
  const weights = words.map((w) => {
    const cleanLen = w.replace(/[^a-zA-Z0-9]/g, '').length;
    const base = Math.max(2, Math.min(12, cleanLen));
    const pauseBonus = /[.!?]$/.test(w) ? 4.5 : /[,;:—-]$/.test(w) ? 2.2 : 0;
    return base + pauseBonus;
  });

  const totalWeight = weights.reduce((sum, v) => sum + v, 0) || 1;
  let cursorSec = 0;

  return words.map((word, idx) => {
    const durSec = (weights[idx] / totalWeight) * safeDurationSec;
    const startSec = Number(cursorSec.toFixed(3));
    const endSec =
      idx === words.length - 1
        ? Number(safeDurationSec.toFixed(3))
        : Number((cursorSec + durSec).toFixed(3));
    cursorSec += durSec;
    return { word, startSec, endSec };
  });
}

/**
 * Synthesizes a deterministic PCM16 WAV track containing subtle, broadcast-safe
 * scene transition whoosh + low sub-hit SFX aligned to every scene cut timestamp.
 */
export function generateTransitionSfxWav(params: {
  cutTimestampsMs: number[];
  totalDurationMs: number;
  sampleRate?: number;
  gain?: number;
}): Buffer {
  const sampleRate = params.sampleRate ?? 48_000;
  const gain = Math.max(0.02, Math.min(0.35, params.gain ?? 0.14));
  const totalSamples = Math.max(sampleRate, Math.round((params.totalDurationMs / 1000) * sampleRate));
  const out = new Float32Array(totalSamples);

  // Deterministic PRNG (LCG) for repeatable filtered whoosh noise
  let seed = 0x51a7c3d1;
  const nextNoise = (): number => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  const sfxLenSec = 0.34;
  const sfxSamples = Math.round(sfxLenSec * sampleRate);

  for (const cutMs of params.cutTimestampsMs) {
    if (!Number.isFinite(cutMs) || cutMs <= 150 || cutMs >= params.totalDurationMs - 150) {
      continue;
    }
    const centerSample = Math.round((cutMs / 1000) * sampleRate);
    const startSample = Math.max(0, centerSample - Math.round(sfxSamples * 0.55));
    let lpState = 0;

    for (let i = 0; i < sfxSamples; i++) {
      const idx = startSample + i;
      if (idx >= totalSamples) break;

      const u = i / sfxSamples; // 0..1 across whoosh
      // Smooth bell envelope peaking slightly after center
      const env = Math.sin(Math.PI * u) * Math.sin(Math.PI * u);

      // Swept low-pass filtered noise whoosh
      const cutoff = 0.04 + 0.18 * Math.sin(Math.PI * u);
      lpState += cutoff * (nextNoise() - lpState);
      const whoosh = lpState * env * 0.65;

      // Subtle low cinematic sub-thump (68 Hz -> 38 Hz pitch drop)
      const t = i / sampleRate;
      const freq = 68 - 30 * u;
      const subEnv = Math.exp(-u * 6.5) * Math.min(1, u * 18);
      const subHit = Math.sin(2 * Math.PI * freq * t) * subEnv * 0.55;

      out[idx] = Math.max(-0.9, Math.min(0.9, out[idx] + (whoosh + subHit) * gain));
    }
  }

  return pcm16Wav(out, sampleRate);
}
