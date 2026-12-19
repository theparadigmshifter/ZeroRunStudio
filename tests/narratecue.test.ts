import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  breakLines,
  formatSrtTimeMs,
  formatVttTimeMs,
  NETFLIX_EN,
  shapeSubtitles,
  SHORTS_MOBILE,
  splitForSubtitles,
} from '../src/lib/narratecue/subtitles.ts';
import {
  applyPronunciations,
  DEFAULT_PRONUNCIATIONS,
  pronunciationsIn,
} from '../src/lib/narratecue/pronunciation.ts';
import { checkTakeWav } from '../src/lib/narratecue/audioQc.ts';
import {
  pcm16Wav,
  readPcm16Mono,
  trimSilence,
  wavDurationMs,
} from '../server/narratecue/wavTools.ts';
import { buildZip } from '../server/narratecue/zip.ts';

function makeSineSamples(opts: {
  sampleRate: number;
  durationSec: number;
  freqHz: number;
  amplitude: number;
}): Float32Array {
  const count = Math.round(opts.sampleRate * opts.durationSec);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = opts.amplitude * Math.sin((2 * Math.PI * opts.freqHz * i) / opts.sampleRate);
  }
  return out;
}

describe('NarrateCue subtitles engine', () => {
  it('formats SRT and VTT timestamps deterministically without float drift', () => {
    assert.equal(formatSrtTimeMs(0), '00:00:00,000');
    assert.equal(formatSrtTimeMs(3_661_045), '01:01:01,045');
    assert.equal(formatVttTimeMs(65_500), '00:01:05.500');
  });

  it('breaks lines within maxChars and avoids stranding articles at line ends', () => {
    const lines = breakLines('They launched the flagship GPU at midnight for gamers.', 34, 2);
    assert.ok(lines && lines.length === 2);
    assert.ok(lines[0].length <= 34 && lines[1].length <= 34);
    assert.ok(!/\bthe$/i.test(lines[0]));
  });

  it('splits long text and flags too-fast captions during shaping', () => {
    const chunks = splitForSubtitles(
      'First sentence lands fast. Second sentence escalates the joke and wraps cleanly across lines.',
      SHORTS_MOBILE.maxCharsPerLine,
      SHORTS_MOBILE.maxLines
    );
    assert.ok(chunks.length >= 2);

    const shaped = shapeSubtitles(
      [{ startMs: 0, endMs: 900, text: 'This subtitle has far too many words for nine hundred milliseconds.' }],
      NETFLIX_EN
    );
    assert.ok(shaped.subtitles.length >= 1);
    assert.ok(shaped.issues.some((i) => i.kind === 'too-fast' || i.kind === 'too-short'));
  });
});

describe('NarrateCue pronunciation dictionary', () => {
  it('replaces whole words case-insensitively while preserving capitalization and phrase precedence', () => {
    const custom = [
      ...DEFAULT_PRONUNCIATIONS,
      { word: 'bows', sayAs: 'bowz' },
      { word: 'bows his head', sayAs: 'bauz his head' },
    ];
    const spoken = applyPronunciations('ZeroRun tests GTA6 on NVIDIA; Bows his head.', custom);
    assert.equal(spoken, 'Zero Run tests G T A six on En-vidia; Bauz his head.');

    const matched = pronunciationsIn('ZeroRun on RTX', DEFAULT_PRONUNCIATIONS);
    assert.deepEqual(
      matched.map((p) => p.word),
      ['ZeroRun', 'RTX']
    );
  });
});

describe('NarrateCue WAV tools and Audio QC', () => {
  it('round-trips PCM16 WAV buffers and trims leading/trailing silence', () => {
    const sr = 16000;
    const silence = new Float32Array(sr * 0.5); // 500ms silence
    const tone = makeSineSamples({ sampleRate: sr, durationSec: 0.6, freqHz: 440, amplitude: 0.4 });
    const combined = new Float32Array(silence.length + tone.length + silence.length);
    combined.set(tone, silence.length);

    const wav = pcm16Wav(combined, sr);
    assert.equal(wavDurationMs(wav), 1600);

    const decoded = readPcm16Mono(wav);
    assert.equal(decoded.sampleRate, sr);
    assert.equal(decoded.samples.length, combined.length);

    const trimmed = trimSilence(wav);
    assert.ok(trimmed.trimmedInMs > 300);
    assert.ok(trimmed.trimmedOutMs > 300);
    assert.ok(wavDurationMs(trimmed.wav) < 1000);
  });

  it('passes clean speech-level audio and detects clipping, quiet audio, and digital dropouts', () => {
    const sr = 24000;
    const clean = pcm16Wav(
      makeSineSamples({ sampleRate: sr, durationSec: 1.0, freqHz: 300, amplitude: 0.35 }),
      sr
    );
    const cleanQc = checkTakeWav(clean);
    assert.ok(cleanQc);
    assert.equal(cleanQc.findings.length, 0);

    const clippedSamples = makeSineSamples({
      sampleRate: sr,
      durationSec: 0.5,
      freqHz: 300,
      amplitude: 1.0,
    });
    for (let i = 1000; i < 1015; i++) clippedSamples[i] = 1.0;
    const clippedQc = checkTakeWav(pcm16Wav(clippedSamples, sr));
    assert.ok(clippedQc?.findings.some((f) => f.kind === 'clipping'));

    const quietQc = checkTakeWav(
      pcm16Wav(
        makeSineSamples({ sampleRate: sr, durationSec: 0.5, freqHz: 300, amplitude: 0.008 }),
        sr
      )
    );
    assert.ok(quietQc?.findings.some((f) => f.kind === 'quiet'));

    const dropoutSamples = makeSineSamples({
      sampleRate: sr,
      durationSec: 1.0,
      freqHz: 300,
      amplitude: 0.35,
    });
    dropoutSamples.fill(0, 8000, 9500); // ~62ms exact digital zero dropout inside audio
    const dropoutQc = checkTakeWav(pcm16Wav(dropoutSamples, sr));
    assert.ok(dropoutQc?.findings.some((f) => f.kind === 'dropout'));
  });
});

describe('NarrateCue native ZIP writer', () => {
  it('writes valid PKZIP signatures and strips zip-slip traversal segments', () => {
    const archive = buildZip([
      { name: '../../evil/script.txt', data: 'Safe payload content repeated repeated repeated.' },
      { name: 'captions/run.srt', data: '1\n00:00:00,000 --> 00:00:01,000\nHello\n' },
    ]);
    assert.equal(archive.readUInt32LE(0), 0x04034b50); // Local file header signature
    assert.ok(archive.includes(Buffer.from('evil/script.txt')));
    assert.ok(!archive.includes(Buffer.from('../')));
    // End of central directory signature appears at tail
    assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  });
});
