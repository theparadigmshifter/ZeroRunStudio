/**
 * Audio QC spot check (ported from NarrateCue shared/audio-qc.ts).
 * Listens to a WAV take and lists what a creator should hear before delivery.
 * Pure, zero-dependency DSP — runs identically in browser and Node.js.
 *
 * Detects:
 * - dropout: exact digital silence (zeros) inside speech, or a long hush (>1.2s)
 * - click: sudden sample-to-sample jump much larger than surrounding ±5 ms
 * - clipping: 3+ consecutive samples at full scale (>= 0.985)
 * - quiet: speech RMS quieter than -32 dBFS
 */

export type QcKind = 'dropout' | 'click' | 'clipping' | 'quiet';

export interface QcFinding {
  kind: QcKind;
  atMs: number;
  ms?: number;
  db?: number;
}

export interface TakeQc {
  /** Version of QC rules. */
  v: number;
  /** Peak sample amplitude in dBFS. */
  peakDb: number;
  /** RMS loudness of speaking windows in dBFS. */
  speechDb: number;
  /** Ordered list of detected defects. */
  findings: QcFinding[];
}

export const QC_VERSION = 1;

const WINDOW_MS = 20;
const SPEECH_BELOW_PEAK = 30;
const ZERO_RUN_MS = 25;
const HUSH_BELOW_PEAK = 50;
const HUSH_MS = 1200;
const CLIP_LEVEL = 0.985;
const CLIP_RUN = 3;
const CLICK_JUMP = 0.25;
const CLICK_RATIO = 10;
const QUIET_DB = -32;
const MERGE_MS = 250;

const db = (v: number): number => (v > 0 ? 20 * Math.log10(v) : -120);

/**
 * Extracts mono samples (-1..1) from a 16-bit integer or 32-bit float PCM WAV.
 * Returns null if the buffer is not a readable PCM WAV.
 */
export function wavSamples(
  wav: Uint8Array
): { samples: Float32Array; sampleRate: number } | null {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (at: number) =>
    String.fromCharCode(wav[at], wav[at + 1], wav[at + 2], wav[at + 3]);

  if (wav.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;

  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  for (let at = 12; at + 8 <= wav.length; ) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;

    if (id === 'fmt ') {
      fmt = {
        format: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    }

    if (id === 'data' && fmt) {
      const end = Math.min(wav.length, body + size);
      const ch = Math.max(1, fmt.channels);
      const isFloat = fmt.format === 3 || (fmt.format === 0xfffe && fmt.bits === 32);
      const step = (fmt.bits / 8) * ch;
      if (!(fmt.bits === 16 || (isFloat && fmt.bits === 32))) return null;

      const n = Math.floor((end - body) / step);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let c = 0; c < ch; c++) {
          const p = body + i * step + c * (fmt.bits / 8);
          sum +=
            fmt.bits === 16 ? view.getInt16(p, true) / 32768 : view.getFloat32(p, true);
        }
        out[i] = sum / ch;
      }
      return { samples: out, sampleRate: fmt.rate };
    }

    at = body + size + (size % 2);
  }
  return null;
}

/** Runs full Audio QC inspection on mono floating-point samples. */
export function checkTakeAudio(samples: Float32Array, sampleRate: number): TakeQc {
  const findings: QcFinding[] = [];
  const toMs = (i: number) => Math.round((i * 1000) / sampleRate);
  const add = (f: QcFinding) => {
    const last = [...findings].reverse().find((x) => x.kind === f.kind);
    if (last && f.atMs - (last.atMs + (last.ms ?? 0)) < MERGE_MS) {
      if (f.ms != null) last.ms = f.atMs + f.ms - last.atMs;
      return;
    }
    findings.push(f);
  };

  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    peak = Math.max(peak, Math.abs(samples[i]));
  }

  // Loudness per 20 ms window; speech is where windows are within SPEECH_BELOW_PEAK of peak.
  const win = Math.max(1, Math.round((sampleRate * WINDOW_MS) / 1000));
  const levels: number[] = [];
  for (let w = 0; w * win < samples.length; w++) {
    let s = 0;
    const end = Math.min(samples.length, (w + 1) * win);
    for (let i = w * win; i < end; i++) s += samples[i] * samples[i];
    levels.push(db(Math.sqrt(s / Math.max(1, end - w * win))));
  }

  const peakDb = db(peak);
  const speaking = levels.map(
    (l) => peak > 0 && l >= Math.max(-90, peakDb - SPEECH_BELOW_PEAK)
  );
  const first = speaking.indexOf(true);
  const last = speaking.lastIndexOf(true);

  let speechPower = 0;
  let speechWindows = 0;
  levels.forEach((l, w) => {
    if (speaking[w]) {
      speechPower += Math.pow(10, l / 10);
      speechWindows++;
    }
  });
  const speechDb = speechWindows
    ? Math.round(10 * Math.log10(speechPower / speechWindows) * 10) / 10
    : -120;

  if (first >= 0) {
    const from = first * win;
    const to = Math.min(samples.length, (last + 1) * win);

    // Dropouts: exact zeros inside speech.
    const zeroRun = Math.round((sampleRate * ZERO_RUN_MS) / 1000);
    for (let i = from, run = 0; i <= to; i++) {
      if (i < to && samples[i] === 0) {
        run++;
        continue;
      }
      if (run >= zeroRun) add({ kind: 'dropout', atMs: toMs(i - run), ms: toMs(run) });
      run = 0;
    }

    // Dropouts: a long hush between speaking parts.
    const hushWindows = Math.ceil(HUSH_MS / WINDOW_MS);
    for (let w = first, run = 0; w <= last + 1; w++) {
      if (w <= last && levels[w] < peakDb - HUSH_BELOW_PEAK) {
        run++;
        continue;
      }
      if (run >= hushWindows) {
        add({ kind: 'dropout', atMs: (w - run) * WINDOW_MS, ms: run * WINDOW_MS });
      }
      run = 0;
    }
  }

  // Clicks: one jump far bigger than surrounding jumps (±5 ms).
  const span = Math.max(4, Math.round(sampleRate * 0.005));
  const jumps = new Float32Array(samples.length);
  for (let i = 1; i < samples.length; i++) {
    jumps[i] = Math.abs(samples[i] - samples[i - 1]);
  }
  let around = 0;
  for (let i = 1; i < Math.min(samples.length, 2 * span + 1); i++) around += jumps[i];
  for (let i = 1; i < samples.length; i++) {
    const lo = i - span - 1;
    const hi = i + span;
    if (i > span + 1 && hi < samples.length) around += jumps[hi] - jumps[lo];
    if (jumps[i] < CLICK_JUMP) continue;
    const others = (around - jumps[i]) / Math.max(1, 2 * span);
    if (jumps[i] > CLICK_RATIO * others) add({ kind: 'click', atMs: toMs(i) });
  }

  // Clipping: CLIP_RUN or more consecutive samples at full scale.
  for (let i = 0, run = 0; i <= samples.length; i++) {
    if (i < samples.length && Math.abs(samples[i]) >= CLIP_LEVEL) {
      run++;
      continue;
    }
    if (run >= CLIP_RUN) add({ kind: 'clipping', atMs: toMs(i - run) });
    run = 0;
  }

  // De-duplicate clicks that occur right on clipping/dropout edges.
  const edges = findings
    .filter((f) => f.kind !== 'click')
    .flatMap((f) => [f.atMs, f.atMs + (f.ms ?? 0)]);
  for (let k = findings.length - 1; k >= 0; k--) {
    const f = findings[k];
    if (f.kind === 'click' && edges.some((e) => Math.abs(e - f.atMs) < 50)) {
      findings.splice(k, 1);
    }
  }

  if (speechWindows && speechDb < QUIET_DB) {
    findings.push({ kind: 'quiet', atMs: first * WINDOW_MS, db: speechDb });
  }

  return {
    v: QC_VERSION,
    peakDb: Math.round(peakDb * 10) / 10,
    speechDb,
    findings: findings.sort((a, b) => a.atMs - b.atMs),
  };
}

/** Runs Audio QC directly on a raw WAV buffer; returns null if unreadable. */
export function checkTakeWav(wav: Uint8Array): TakeQc | null {
  const pcm = wavSamples(wav);
  return pcm ? checkTakeAudio(pcm.samples, pcm.sampleRate) : null;
}

/** Decode base64 WAV string in browser or Node and run QC. */
export function checkTakeWavBase64(base64: string): TakeQc | null {
  try {
    let bytes: Uint8Array;
    if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(base64, 'base64'));
    } else {
      const binary = atob(base64);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    }
    return checkTakeWav(bytes);
  } catch {
    return null;
  }
}
