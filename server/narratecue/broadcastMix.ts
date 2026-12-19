/**
 * Broadcast Audio Mastering & FFmpeg MP4 Renderer
 * (ported & extended from NarrateCue server/services/mix.ts & server/config/mix.ts).
 *
 * Audio Chain:
 *   voice clips -> harsh-edge fade -> voice bus (80 Hz highpass, 3-band EQ, de-esser, compressor)
 *   -> optional procedural dark-ambient music bed with sidechain ducking (keyed by voice bus)
 *   -> two-pass EBU R128 loudness normalization (-14 LUFS, -1 dBTP, LRA 11 for YouTube/Shorts/TikTok)
 *
 * Video Render:
 *   Atmospheric cinema backdrop + brutalist accent frame + burned-in libass (.ass) subtitles
 *   + mastered AAC audio -> H.264/AAC MP4 with +faststart
 */

import { execFile } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { checkTakeWav, type TakeQc } from '../../src/lib/narratecue/audioQc.ts';
import {
  DEFAULT_TRIM_SETTINGS,
  readPcm16Mono,
  stretchWav,
  trimSilence,
  wavDurationMs,
} from './wavTools.ts';
import {
  renderScenePngBuffer,
  type CameraMotionPreset,
  type StoryboardScene,
} from '../media/sceneRenderer.ts';
import { generateTransitionSfxWav } from '../media/sfxAndTiming.ts';

export interface MixSettings {
  clipFade: {
    ms: number;
    harshAboveDb: number;
  };
  voice: {
    highpassHz: number;
    eq: Array<{ hz: number; widthOct: number; db: number }>;
    deesser: { intensity: number; maxReduction: number; freq: number };
    compressor: {
      thresholdDb: number;
      ratio: number;
      attackMs: number;
      releaseMs: number;
      kneeDb: number;
    };
    vsWorkingLu: number;
  };
  workingLufs: number;
  programme: {
    midLevel: number;
  };
  duck: {
    thresholdDb: number;
    ratio: number;
    attackMs: number;
    releaseMs: number;
  };
  master: {
    lufs: number;
    truePeakDb: number;
    lra: number;
  };
}

/** NarrateCue broadcast default (-23 LUFS EBU R128). */
export const MIX_BROADCAST: MixSettings = {
  clipFade: { ms: 33, harshAboveDb: -30 },
  voice: {
    highpassHz: 80,
    eq: [
      { hz: 180, widthOct: 1.2, db: 2.5 },
      { hz: 600, widthOct: 1.5, db: -1.5 },
      { hz: 3500, widthOct: 1.5, db: 1.5 },
    ],
    deesser: { intensity: 0.4, maxReduction: 0.5, freq: 0.5 },
    compressor: {
      thresholdDb: -24,
      ratio: 3,
      attackMs: 5,
      releaseMs: 120,
      kneeDb: 4,
    },
    vsWorkingLu: 0,
  },
  workingLufs: -18,
  programme: { midLevel: 0.89 },
  duck: { thresholdDb: -24, ratio: 2.5, attackMs: 33, releaseMs: 999 },
  master: { lufs: -23, truePeakDb: -1, lra: 11 },
};

/** YouTube Shorts / TikTok / Reels web delivery spec (-14 LUFS, -1 dBTP). */
export const MIX_WEB: MixSettings = {
  ...MIX_BROADCAST,
  master: { lufs: -14, truePeakDb: -1, lra: 11 },
};

export interface LoudnessReading {
  lufs: number;
  truePeakDb: number;
}

const FFMPEG_BIN = process.env.FFMPEG_PATH || 'ffmpeg';

function runProcess(
  bin: string,
  args: string[],
  label: string,
  cwd?: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        cwd,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 90_000,
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || err.message || 'FFmpeg failed').trim().slice(-600);
          return reject(new Error(`${label}: ${detail}`));
        }
        resolve(`${stdout}\n${stderr}`);
      }
    );
  });
}

const ff = (args: string[], what: string, cwd?: string) =>
  runProcess(FFMPEG_BIN, ['-hide_banner', '-loglevel', 'error', '-y', ...args], what, cwd);

const secs = (ms: number) => Math.max(0.05, ms / 1000).toFixed(3);
const lin = (db: number) => Math.pow(10, db / 20).toFixed(6);

/** Measures integrated loudness (LUFS) and true peak (dBTP) via EBU R128. */
export async function measureLoudness(wavPath: string): Promise<LoudnessReading> {
  const log = await runProcess(
    FFMPEG_BIN,
    ['-hide_banner', '-nostats', '-i', wavPath, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
    'Loudness scan'
  );
  const idx = log.lastIndexOf('Summary:');
  const summary = idx >= 0 ? log.slice(idx) : log;
  const lufs = Number(summary.match(/I:\s+(-?[\d.]+)\s+LUFS/)?.[1]);
  const truePeakDb = Number(summary.match(/Peak:\s+(-?[\d.]+)\s+dBFS/)?.[1]);
  return {
    lufs: Number.isFinite(lufs) ? Math.round(lufs * 10) / 10 : -70,
    truePeakDb: Number.isFinite(truePeakDb) ? Math.round(truePeakDb * 10) / 10 : -70,
  };
}

/** Detects if first/last 5 ms of a clip already exceed `harshAboveDb`. */
export function harshEdges(
  wav: Buffer,
  harshAboveDb: number
): { start: boolean; end: boolean } {
  const { samples, sampleRate } = readPcm16Mono(wav);
  const n = Math.min(samples.length, Math.round(sampleRate * 0.005));
  const limit = 32768 * Math.pow(10, harshAboveDb / 20);
  const peak = (from: number, to: number) => {
    let p = 0;
    for (let i = from; i < to; i++) p = Math.max(p, Math.abs(samples[i]));
    return p;
  };
  return {
    start: peak(0, n) > limit,
    end: peak(Math.max(0, samples.length - n), samples.length) > limit,
  };
}

/** NarrateCue voice bus FFmpeg filter chain. */
export function voiceBusFilters(v: MixSettings['voice']): string {
  return [
    `highpass=f=${v.highpassHz}:poles=2`,
    ...v.eq.map((b) => `equalizer=f=${b.hz}:t=o:w=${b.widthOct}:g=${b.db}`),
    `deesser=i=${v.deesser.intensity}:m=${v.deesser.maxReduction}:f=${v.deesser.freq}`,
    `acompressor=threshold=${lin(v.compressor.thresholdDb)}:ratio=${v.compressor.ratio}:attack=${v.compressor.attackMs}:release=${v.compressor.releaseMs}:knee=${Math.pow(
      10,
      v.compressor.kneeDb / 20
    ).toFixed(3)}`,
  ].join(',');
}

/** Sidechain compression ducking filter keyed by the voice bus. */
export function duckFilter(d: MixSettings['duck']): string {
  return `sidechaincompress=threshold=${lin(d.thresholdDb)}:ratio=${d.ratio}:attack=${d.attackMs}:release=${d.releaseMs}`;
}

/** Two-pass EBU R128 loudness normalization to delivery target (outputs 16-bit 48kHz WAV). */
async function twoPassLoudnorm(
  inputPath: string,
  outputPath: string,
  m: MixSettings['master']
): Promise<void> {
  const base = `loudnorm=I=${m.lufs}:TP=${m.truePeakDb}:LRA=${m.lra}`;
  const log = await runProcess(
    FFMPEG_BIN,
    ['-hide_banner', '-nostats', '-i', inputPath, '-af', `${base}:print_format=json`, '-f', 'null', '-'],
    'Loudness pass 1'
  );
  const start = log.lastIndexOf('{');
  const end = log.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const j = JSON.parse(log.slice(start, end + 1)) as Record<string, string>;
      if (j.input_i && j.input_i !== '-inf') {
        await ff(
          [
            '-i',
            inputPath,
            '-af',
            `${base}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`,
            '-ar',
            '48000',
            '-c:a',
            'pcm_s16le',
            outputPath,
          ],
          'Loudness pass 2'
        );
        return;
      }
    } catch {
      // Fallback to single-pass loudnorm if JSON parse fails
    }
  }

  await ff(
    ['-i', inputPath, '-af', base, '-ar', '48000', '-c:a', 'pcm_s16le', outputPath],
    'Loudness fallback'
  );
}

/** Generates a dark-ambient synth music bed (zero external files) of `durationSec` seconds. */
async function generateAmbientMusicBed(
  outputPath: string,
  durationSec: number
): Promise<void> {
  const dur = Math.max(1, durationSec).toFixed(3);
  const fadeOutStart = Math.max(0, durationSec - 0.8).toFixed(3);
  // Warm dark-noir fifth drone (A1 55Hz + E2 82.4Hz + subtle A2 110Hz shimmer + filtered warmth)
  const expr =
    '0.22*sin(2*PI*55*t)*(0.82+0.18*sin(2*PI*0.25*t))+0.14*sin(2*PI*82.41*t)*(0.8+0.2*cos(2*PI*0.18*t))+0.09*sin(2*PI*164.81*t)*sin(2*PI*0.12*t)';
  await ff(
    [
      '-f',
      'lavfi',
      '-i',
      `aevalsrc=${expr}:s=48000:d=${dur}`,
      '-af',
      `lowpass=f=480,volume=-18dB,afade=t=in:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.8,aformat=channel_layouts=stereo`,
      '-ar',
      '48000',
      '-c:a',
      'pcm_f32le',
      outputPath,
    ],
    'Ambient bed synth'
  );
}

export interface MasterVoiceoverResult {
  wavBuffer: Buffer;
  durationMs: number;
  trimmedInMs: number;
  trimmedOutMs: number;
  beforeLoudness: LoudnessReading;
  afterLoudness: LoudnessReading;
  qc: TakeQc | null;
  targetLufs: number;
  musicBedApplied: boolean;
}

/**
 * Full NarrateCue Broadcast Mastering Pipeline for a single Voiceover WAV:
 * 1. Optional leading/trailing silence trim
 * 2. Optional pitch-preserving time stretch (`atempo`)
 * 3. Harsh-edge 33ms anti-click fade if needed
 * 4. Voice bus EQ + highpass + de-esser + compressor
 * 5. Optional procedural dark-ambient music bed with sidechain ducking
 * 6. Two-pass EBU R128 loudness normalization (default -14 LUFS / -1 dBTP)
 */
export async function masterVoiceoverWav(opts: {
  wavBuffer: Buffer;
  trim?: boolean;
  stretchFactor?: number;
  addMusicBed?: boolean;
  targetLufs?: number;
}): Promise<MasterVoiceoverResult> {
  const targetLufs =
    typeof opts.targetLufs === 'number' &&
    Number.isFinite(opts.targetLufs) &&
    opts.targetLufs >= -24 &&
    opts.targetLufs <= -10
      ? opts.targetLufs
      : MIX_WEB.master.lufs;

  const settings: MixSettings = {
    ...MIX_WEB,
    master: { ...MIX_WEB.master, lufs: targetLufs },
  };

  let workingWav = opts.wavBuffer;
  let trimmedInMs = 0;
  let trimmedOutMs = 0;

  // Normalize non-16-bit or stereo WAV into clean 16-bit mono via FFmpeg if needed before trim
  const work = mkdtempSync(join(tmpdir(), 'zerorun-nc-master-'));
  try {
    const rawIn = join(work, 'raw.wav');
    writeFileSync(rawIn, workingWav);
    const beforeLoudness = await measureLoudness(rawIn);

    try {
      readPcm16Mono(workingWav);
    } catch {
      const normPath = join(work, 'norm16.wav');
      await ff(
        ['-i', rawIn, '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', normPath],
        'Normalize input WAV'
      );
      workingWav = readFileSync(normPath);
    }

    if (opts.trim !== false) {
      const trimmed = trimSilence(workingWav, DEFAULT_TRIM_SETTINGS);
      workingWav = trimmed.wav;
      trimmedInMs = trimmed.trimmedInMs;
      trimmedOutMs = trimmed.trimmedOutMs;
    }

    if (
      typeof opts.stretchFactor === 'number' &&
      Number.isFinite(opts.stretchFactor) &&
      Math.abs(opts.stretchFactor - 1) >= 0.01
    ) {
      const clamped = Math.min(1.5, Math.max(0.75, opts.stretchFactor));
      workingWav = await stretchWav(workingWav, clamped);
    }

    const durMs = Math.max(250, wavDurationMs(workingWav));
    const harsh = harshEdges(workingWav, settings.clipFade.harshAboveDb);
    const voiceIn = join(work, 'voice-in.wav');
    writeFileSync(voiceIn, workingWav);

    const fadeFilters = [
      harsh.start && `afade=t=in:d=${settings.clipFade.ms / 1000}`,
      harsh.end &&
        durMs > settings.clipFade.ms * 2 &&
        `afade=t=out:st=${secs(durMs - settings.clipFade.ms)}:d=${settings.clipFade.ms / 1000}`,
    ].filter(Boolean) as string[];

    const busChain = [
      ...fadeFilters,
      'aresample=48000',
      'aformat=channel_layouts=mono',
      voiceBusFilters(settings.voice),
    ].join(',');

    const busPre = join(work, 'voice-bus.wav');
    await ff(
      ['-i', voiceIn, '-af', busChain, '-ar', '48000', '-c:a', 'pcm_f32le', busPre],
      'Voice bus'
    );

    let preMasterPath = busPre;

    if (opts.addMusicBed) {
      const busLoud = await measureLoudness(busPre);
      const voiceGainDb = Number.isFinite(busLoud.lufs) && busLoud.lufs > -60
        ? Math.max(-18, Math.min(24, settings.workingLufs - busLoud.lufs))
        : 0;
      const voiceLeveled = join(work, 'voice-lvl.wav');
      await ff(
        [
          '-i',
          busPre,
          '-af',
          `volume=${voiceGainDb.toFixed(2)}dB`,
          '-ar',
          '48000',
          '-c:a',
          'pcm_f32le',
          voiceLeveled,
        ],
        'Voice gain stage'
      );

      const bedPath = join(work, 'bed.wav');
      await generateAmbientMusicBed(bedPath, durMs / 1000 + 0.35);

      const duckedBed = join(work, 'bed-ducked.wav');
      const duckScript = join(work, 'duck.filter');
      writeFileSync(
        duckScript,
        `[0:a]stereotools=mlev=${settings.programme.midLevel}[bed];` +
          `[1:a]pan=stereo|c0=c0|c1=c0[key];` +
          `[bed][key]${duckFilter(settings.duck)}[out]`
      );
      await ff(
        [
          '-i',
          bedPath,
          '-i',
          voiceLeveled,
          '-filter_complex_script',
          duckScript,
          '-map',
          '[out]',
          '-ar',
          '48000',
          '-c:a',
          'pcm_f32le',
          duckedBed,
        ],
        'Music bed ducking'
      );

      const summed = join(work, 'sum.wav');
      const sumScript = join(work, 'sum.filter');
      writeFileSync(
        sumScript,
        `[1:a]pan=stereo|c0=c0|c1=c0[vo];[0:a][vo]amix=inputs=2:normalize=0:duration=first[out]`
      );
      await ff(
        [
          '-i',
          duckedBed,
          '-i',
          voiceLeveled,
          '-filter_complex_script',
          sumScript,
          '-map',
          '[out]',
          '-ar',
          '48000',
          '-c:a',
          'pcm_f32le',
          summed,
        ],
        'Mix sum'
      );
      preMasterPath = summed;
    }

    const masteredPath = join(work, 'mastered.wav');
    await twoPassLoudnorm(preMasterPath, masteredPath, settings.master);

    const outBuffer = readFileSync(masteredPath);
    const afterLoudness = await measureLoudness(masteredPath);
    const qc = checkTakeWav(outBuffer);

    return {
      wavBuffer: outBuffer,
      durationMs: wavDurationMs(outBuffer),
      trimmedInMs,
      trimmedOutMs,
      beforeLoudness,
      afterLoudness,
      qc,
      targetLufs,
      musicBedApplied: Boolean(opts.addMusicBed),
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Sanitizes a hex color into FFmpeg `0xRRGGBB` format. */
function toFfmpegHex(hex: string | undefined, fallback: string): string {
  const clean = (hex ?? '').replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? `0x${clean}` : fallback;
}

export interface RenderMp4Result {
  mp4Buffer: Buffer;
  thumbnailPng?: Buffer;
  durationMs: number;
  width: number;
  height: number;
  sceneCount: number;
  audioMastered: boolean;
  loudness?: LoudnessReading;
}

const XFADE_TRANSITIONS = ['fade', 'wipeleft', 'smoothleft', 'slideleft', 'dissolve'] as const;

function zoompanExprForMotion(
  motion: CameraMotionPreset,
  frames: number,
  width: number,
  height: number,
  fps: number
): string {
  const safeFrames = Math.max(24, Math.round(frames));
  if (motion === 'zoom-out') {
    return `zoompan=z='max(1.12-0.12*on/${safeFrames},1.0)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${safeFrames}:s=${width}x${height}:fps=${fps}`;
  }
  if (motion === 'pan-right') {
    return `zoompan=z='1.08':x='min(iw-iw/zoom,(iw-iw/zoom)*on/${safeFrames})':y='ih/2-(ih/zoom/2)':d=${safeFrames}:s=${width}x${height}:fps=${fps}`;
  }
  if (motion === 'pan-left') {
    return `zoompan=z='1.08':x='max(0,(iw-iw/zoom)*(1-on/${safeFrames}))':y='ih/2-(ih/zoom/2)':d=${safeFrames}:s=${width}x${height}:fps=${fps}`;
  }
  return `zoompan=z='min(1.0+0.12*on/${safeFrames},1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${safeFrames}:s=${width}x${height}:fps=${fps}`;
}

/**
 * Pure deterministic FFmpeg filtergraph builder for multi-scene Ken Burns + `xfade`
 * composition + burned-in `.ass` subtitles. Exported for unit-testing exact timeline math.
 */
export function buildMultiSceneFilterGraph(params: {
  scenes: StoryboardScene[];
  totalDurationMs: number;
  width: number;
  height: number;
  fps?: number;
  transitionSec?: number;
}): {
  filterComplex: string;
  sceneInputDurationsSec: number[];
  cutTimestampsMs: number[];
  transitionSec: number;
} {
  const fps = params.fps ?? 24;
  const scenes = params.scenes;
  const totalSec = Math.max(2, params.totalDurationMs / 1000);
  const rawTotal = scenes.reduce((acc, s) => acc + Math.max(0.6, s.durationMs / 1000), 0) || totalSec;
  const scaledDurs = scenes.map((s) => (Math.max(0.6, s.durationMs / 1000) / rawTotal) * totalSec);
  const minDur = Math.min(...scaledDurs);
  const transitionSec = Number(
    Math.min(params.transitionSec ?? 0.35, Math.max(0.15, minDur * 0.3)).toFixed(3)
  );

  const sceneInputDurationsSec = scaledDurs.map((d, idx) =>
    Number((idx < scenes.length - 1 ? d + transitionSec : d).toFixed(3))
  );

  const lines: string[] = [];
  for (let i = 0; i < scenes.length; i++) {
    const frames = Math.max(24, Math.round(sceneInputDurationsSec[i] * fps));
    const zp = zoompanExprForMotion(scenes[i].cameraMotion, frames, params.width, params.height, fps);
    lines.push(`[${i}:v]scale=${params.width}:${params.height},${zp},setsar=1,setpts=PTS-STARTPTS[v${i}]`);
  }

  const cutTimestampsMs: number[] = [];
  let prevLabel = 'v0';
  let elapsedSec = 0;
  for (let i = 0; i < scenes.length - 1; i++) {
    elapsedSec += scaledDurs[i];
    const offsetSec = Number(elapsedSec.toFixed(3));
    cutTimestampsMs.push(Math.round(offsetSec * 1000));
    const trans = XFADE_TRANSITIONS[i % XFADE_TRANSITIONS.length];
    const outLabel = i === scenes.length - 2 ? 'vmerged' : `vx${i}`;
    lines.push(
      `[${prevLabel}][v${i + 1}]xfade=transition=${trans}:duration=${transitionSec}:offset=${offsetSec}[${outLabel}]`
    );
    prevLabel = outLabel;
  }

  lines.push(`[${prevLabel}]ass=captions.ass,format=yuv420p[vout]`);

  return {
    filterComplex: lines.join(';\n'),
    sceneInputDurationsSec,
    cutTimestampsMs,
    transitionSec,
  };
}

/**
 * Renders a real Broadcast H.264/AAC MP4 video using local `/usr/bin/ffmpeg`:
 * - Multi-scene procedural cinema PNG frames with Ken Burns (`zoompan`) & `xfade` cuts
 *   when `scenes` are provided (falls back cleanly to atmospheric backdrop if omitted)
 * - Optional beat-synced transition SFX whoosh/sub-hit cues mixed under the voice bus
 * - Burned-in styled `.ass` subtitles & scene callouts via `libass`
 * - Broadcast-mastered `-14 LUFS` voiceover audio (or procedural dark-ambient bed when no VO supplied)
 */
export async function renderBroadcastMp4(opts: {
  assContent: string;
  durationMs: number;
  aspect?: '9:16' | '16:9';
  bgHex?: string;
  accentHex?: string;
  wavBuffer?: Buffer;
  masterAudio?: boolean;
  addMusicBed?: boolean;
  scenes?: StoryboardScene[];
  addTransitionSfx?: boolean;
}): Promise<RenderMp4Result> {
  const isVertical = (opts.aspect ?? '9:16') === '9:16';
  const width = isVertical ? 720 : 1280;
  const height = isVertical ? 1280 : 720;
  const bgColor = toFfmpegHex(opts.bgHex, '0x070B14');
  const accentColor = toFfmpegHex(opts.accentHex, '0x10B981');

  const work = mkdtempSync(join(tmpdir(), 'zerorun-nc-mp4-'));
  try {
    let audioPath = join(work, 'audio.wav');
    let finalDurationMs = Math.max(3000, Math.min(90_000, Math.round(opts.durationMs)));
    let audioMastered = false;
    let loudness: LoudnessReading | undefined;

    if (opts.wavBuffer && opts.wavBuffer.length > 44) {
      if (opts.masterAudio !== false) {
        const mastered = await masterVoiceoverWav({
          wavBuffer: opts.wavBuffer,
          trim: true,
          addMusicBed: opts.addMusicBed ?? true,
          targetLufs: MIX_WEB.master.lufs,
        });
        writeFileSync(audioPath, mastered.wavBuffer);
        finalDurationMs = Math.max(2000, mastered.durationMs);
        audioMastered = true;
        loudness = mastered.afterLoudness;
      } else {
        writeFileSync(audioPath, opts.wavBuffer);
        try {
          finalDurationMs = Math.max(2000, wavDurationMs(opts.wavBuffer));
        } catch {
          // Keep requested duration
        }
        loudness = await measureLoudness(audioPath);
      }
    } else {
      await generateAmbientMusicBed(audioPath, finalDurationMs / 1000);
    }

    writeFileSync(join(work, 'captions.ass'), opts.assContent, 'utf8');
    const outMp4 = join(work, 'output.mp4');

    const activeScenes = (opts.scenes ?? []).slice(0, 8);
    let thumbnailPng: Buffer | undefined;

    if (activeScenes.length >= 2) {
      const graph = buildMultiSceneFilterGraph({
        scenes: activeScenes,
        totalDurationMs: finalDurationMs,
        width,
        height,
        fps: 24,
      });

      const inputArgs: string[] = [];
      for (let i = 0; i < activeScenes.length; i++) {
        const pngBuf = renderScenePngBuffer(activeScenes[i], { width, height });
        if (i === 0) thumbnailPng = pngBuf;
        const pngPath = join(work, `scene_${i}.png`);
        writeFileSync(pngPath, pngBuf);
        inputArgs.push('-loop', '1', '-t', String(graph.sceneInputDurationsSec[i]), '-i', pngPath);
      }

      // Optionally mix beat-synced transition SFX gently under the mastered audio
      let finalAudioPath = audioPath;
      if (opts.addTransitionSfx !== false && graph.cutTimestampsMs.length > 0) {
        const sfxPath = join(work, 'sfx.wav');
        const mixedPath = join(work, 'audio_with_sfx.wav');
        const sfxBuf = generateTransitionSfxWav({
          cutTimestampsMs: graph.cutTimestampsMs,
          totalDurationMs: finalDurationMs,
        });
        writeFileSync(sfxPath, sfxBuf);
        await ff(
          [
            '-i',
            audioPath,
            '-i',
            sfxPath,
            '-filter_complex',
            '[0:a][1:a]amix=inputs=2:normalize=0:duration=first[aout]',
            '-map',
            '[aout]',
            '-ar',
            '48000',
            '-c:a',
            'pcm_s16le',
            mixedPath,
          ],
          'Transition SFX mix',
          work
        );
        finalAudioPath = mixedPath;
      }

      const audioInputIdx = activeScenes.length;
      const filterScriptPath = join(work, 'scenes.ff');
      writeFileSync(filterScriptPath, graph.filterComplex, 'utf8');

      await ff(
        [
          ...inputArgs,
          '-i',
          finalAudioPath,
          '-filter_complex_script',
          filterScriptPath,
          '-map',
          '[vout]',
          '-map',
          `${audioInputIdx}:a:0`,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '22',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-ar',
          '48000',
          '-shortest',
          '-movflags',
          '+faststart',
          outMp4,
        ],
        'Multi-scene Broadcast MP4 render',
        work
      );

      return {
        mp4Buffer: readFileSync(outMp4),
        thumbnailPng,
        durationMs: finalDurationMs,
        width,
        height,
        sceneCount: activeScenes.length,
        audioMastered,
        loudness,
      };
    }

    // Fallback single-scene backdrop render
    if (activeScenes.length === 1) {
      thumbnailPng = renderScenePngBuffer(activeScenes[0], { width, height });
    }
    const durSec = (finalDurationMs / 1000).toFixed(3);
    const framePad = isVertical ? 28 : 32;
    const captionBandY = isVertical ? height - 360 : height - 170;
    const captionBandH = isVertical ? 210 : 125;

    const vf = [
      `drawbox=x=0:y=0:w=iw:h=8:color=${accentColor}@0.9:t=fill`,
      `drawbox=x=${framePad}:y=${framePad}:w=iw-${framePad * 2}:h=ih-${framePad * 2}:color=${accentColor}@0.35:t=2`,
      `drawbox=x=${framePad + 8}:y=${captionBandY}:w=iw-${(framePad + 8) * 2}:h=${captionBandH}:color=0x03060C@0.78:t=fill`,
      `drawbox=x=${framePad + 8}:y=${captionBandY}:w=iw-${(framePad + 8) * 2}:h=2:color=${accentColor}@0.75:t=fill`,
      'ass=captions.ass',
      'format=yuv420p',
    ].join(',');

    await ff(
      [
        '-f',
        'lavfi',
        '-i',
        `color=c=${bgColor}:s=${width}x${height}:r=24:d=${durSec}`,
        '-i',
        audioPath,
        '-vf',
        vf,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-shortest',
        '-movflags',
        '+faststart',
        outMp4,
      ],
      'Broadcast MP4 render',
      work
    );

    return {
      mp4Buffer: readFileSync(outMp4),
      thumbnailPng,
      durationMs: finalDurationMs,
      width,
      height,
      sceneCount: 1,
      audioMastered,
      loudness,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
