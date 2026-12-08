/**
 * WAV PCM16 utilities: builder, reader, leading/trailing silence trimmer, and
 * pitch-preserving FFmpeg `atempo` time-stretcher (ported from NarrateCue
 * server/services/tts/wav.ts, trim.ts, and stretch.ts).
 */

import { spawn } from 'child_process';

export interface TrimSettings {
  /** Anything quieter than this (peak, dBFS) counts as silence. */
  thresholdDb: number;
  /** Kept before first sound so word attack is never clipped. */
  padInMs: number;
  /** Kept after last sound so word tail decays naturally. */
  padOutMs: number;
}

export const DEFAULT_TRIM_SETTINGS: TrimSettings = {
  thresholdDb: -42,
  padInMs: 45,
  padOutMs: 120,
};

/** Wraps mono Float32 samples (-1..1) into a standard 16-bit PCM mono WAV buffer. */
export function pcm16Wav(samples: Float32Array, sampleRate: number): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Reads a 16-bit PCM mono WAV (supports arbitrary RIFF chunk layout). */
export function readPcm16Mono(wav: Buffer): {
  samples: Int16Array;
  sampleRate: number;
} {
  if (
    wav.length < 44 ||
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new Error('Input buffer is not a valid WAV file.');
  }
  let pos = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  while (pos + 8 <= wav.length) {
    const id = wav.toString('ascii', pos, pos + 4);
    const size = wav.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(pos + 10);
      sampleRate = wav.readUInt32LE(pos + 12);
      bits = wav.readUInt16LE(pos + 22);
    } else if (id === 'data') {
      if (bits !== 16 || channels < 1 || channels > 2) {
        throw new Error(
          `Expected 16-bit mono/stereo PCM WAV, got ${bits}-bit, ${channels} ch`
        );
      }
      const end = Math.min(wav.length, pos + 8 + size);
      const byteLen = end - (pos + 8);
      const frameCount = Math.floor(byteLen / (2 * channels));
      const samples = new Int16Array(frameCount);
      for (let i = 0; i < frameCount; i++) {
        if (channels === 1) {
          samples[i] = wav.readInt16LE(pos + 8 + i * 2);
        } else {
          const l = wav.readInt16LE(pos + 8 + i * 4);
          const r = wav.readInt16LE(pos + 8 + i * 4 + 2);
          samples[i] = Math.round((l + r) / 2);
        }
      }
      return { samples, sampleRate };
    }
    pos += 8 + size + (size & 1);
  }
  throw new Error('WAV file contains no audio data chunk.');
}

/** Computes duration in whole milliseconds for any valid 16-bit mono/stereo WAV. */
export function wavDurationMs(wav: Buffer): number {
  const { samples, sampleRate } = readPcm16Mono(wav);
  if (!sampleRate) return 0;
  return Math.round((samples.length / sampleRate) * 1000);
}

/**
 * Removes leading and trailing silence from a 16-bit PCM WAV while keeping attack/decay pads.
 */
export function trimSilence(
  wav: Buffer,
  s: TrimSettings = DEFAULT_TRIM_SETTINGS
): { wav: Buffer; trimmedInMs: number; trimmedOutMs: number } {
  const { samples, sampleRate } = readPcm16Mono(wav);
  const limit = 32768 * Math.pow(10, s.thresholdDb / 20);
  let first = -1;
  let last = -1;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > limit) {
      first = i;
      break;
    }
  }
  if (first < 0) return { wav, trimmedInMs: 0, trimmedOutMs: 0 };
  for (let i = samples.length - 1; i >= first; i--) {
    if (Math.abs(samples[i]) > limit) {
      last = i;
      break;
    }
  }

  const start = Math.max(0, first - Math.round((s.padInMs / 1000) * sampleRate));
  const end = Math.min(
    samples.length,
    last + 1 + Math.round((s.padOutMs / 1000) * sampleRate)
  );
  if (start === 0 && end === samples.length) {
    return { wav, trimmedInMs: 0, trimmedOutMs: 0 };
  }

  const header = pcm16Wav(new Float32Array(0), sampleRate);
  const data = Buffer.from(
    samples.buffer,
    samples.byteOffset + start * 2,
    (end - start) * 2
  );
  header.writeUInt32LE(36 + data.length, 4);
  header.writeUInt32LE(data.length, 40);
  return {
    wav: Buffer.concat([header, data]),
    trimmedInMs: Math.round((start / sampleRate) * 1000),
    trimmedOutMs: Math.round(((samples.length - end) / sampleRate) * 1000),
  };
}

/**
 * Time-stretches a 16-bit PCM WAV without changing pitch via FFmpeg `atempo`.
 * `factor` = 1.1 makes speech 10% faster; valid range 0.5–2.0.
 */
export function stretchWav(wav: Buffer, factor: number): Promise<Buffer> {
  if (!Number.isFinite(factor) || factor < 0.5 || factor > 2.0) {
    return Promise.reject(
      new Error(`Stretch factor ${factor} is outside allowed range 0.5–2.0.`)
    );
  }
  if (Math.abs(factor - 1) < 0.002) {
    return Promise.resolve(wav);
  }

  const { samples, sampleRate } = readPcm16Mono(wav);
  const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);

  return new Promise((resolve, reject) => {
    const ff = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        's16le',
        '-ar',
        String(sampleRate),
        '-ac',
        '1',
        '-i',
        'pipe:0',
        '-filter:a',
        `atempo=${factor.toFixed(4)}`,
        '-f',
        's16le',
        '-ar',
        String(sampleRate),
        '-ac',
        '1',
        'pipe:1',
      ],
      { shell: false }
    );
    const out: Buffer[] = [];
    let err = '';
    ff.stdout.on('data', (d: Buffer) => out.push(d));
    ff.stderr.on('data', (d: Buffer) => (err += d.toString()));
    ff.on('error', reject);
    ff.on('close', (code) => {
      if (code !== 0) {
        return reject(
          new Error(`FFmpeg time-stretch failed: ${err.trim() || `exit ${code}`}`)
        );
      }
      const data = Buffer.concat(out);
      const header = pcm16Wav(new Float32Array(0), sampleRate);
      header.writeUInt32LE(36 + data.length, 4);
      header.writeUInt32LE(data.length, 40);
      resolve(Buffer.concat([header, data]));
    });
    ff.stdin.on('error', () => {
      // Handled by close handler
    });
    ff.stdin.end(pcm);
  });
}
