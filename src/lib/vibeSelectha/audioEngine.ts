import type { VibeMasterParams, VibeStateKind } from '../../types.ts';
import { DEFAULT_VIBE_MASTER_PARAMS } from './playbook.ts';

export type AudioSourceMode = 'demo' | 'file' | 'mic';

export interface VibeTelemetryFrame {
  running: boolean;
  sourceMode: AudioSourceMode;
  vibeState: VibeStateKind;
  evidence: string;
  bands: [number, number, number, number, number]; // Sub, LowMid, Mid, HighMid, Air (0..1)
  rms: number;
  peak: number;
  mudRatio: number; // 0..1
  harshRatio: number; // 0..1
  lufsShort: number;
  gainReductionDb: number;
  declutterDb: number;
  spectrum: Uint8Array;
  fileProgress: number; // 0..1
  fileDurationSec: number;
  fileCurrentSec: number;
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function makeSoftClipCurve(drivePercent: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = 1 + (drivePercent / 100) * 18;
  const norm = Math.tanh(k) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = drivePercent <= 1 ? x : Math.tanh(x * k) / norm;
  }
  return curve;
}

export class VibeSelecthaAudioEngine {
  private ctx: AudioContext | null = null;
  private inputGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetInput: GainNode | null = null;

  // Master Chain nodes
  private subFilter: BiquadFilterNode | null = null;
  private mudFilter: BiquadFilterNode | null = null;
  private autoMudFilter: BiquadFilterNode | null = null;
  private presenceFilter: BiquadFilterNode | null = null;
  private autoHarshFilter: BiquadFilterNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private glueComp: DynamicsCompressorNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private makeupGain: GainNode | null = null;
  private wetOutGain: GainNode | null = null;
  private masterOut: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(512));
  private timeData: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(1024 * 4));

  // Source state
  private sourceMode: AudioSourceMode = 'demo';
  private running = false;
  private bpm = 174;
  private clutterStress = false;
  private masterParams: VibeMasterParams = { ...DEFAULT_VIBE_MASTER_PARAMS };

  // Demo sequencer state
  private stepTimer: number | null = null;
  private stepIndex = 0;
  private nextNoteTime = 0;
  private clutterNodes: { stop: () => void } | null = null;

  // File playback state
  private fileBuffer: AudioBuffer | null = null;
  private fileSource: AudioBufferSourceNode | null = null;
  private fileStartCtxTime = 0;
  private fileOffsetSec = 0;
  private filePlaying = false;

  // Mic / DAW line-in state
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  // Smoothed telemetry state
  private smoothBands: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  private smoothDeclutterDb = 0;
  private smoothLufs = -42;

  private ensureContext(): AudioContext {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.inputGain = ctx.createGain();
    this.inputGain.gain.value = 0.85;

    this.dryGain = ctx.createGain();
    this.wetInput = ctx.createGain();
    this.wetOutGain = ctx.createGain();
    this.masterOut = ctx.createGain();
    this.masterOut.gain.value = 0.85;

    this.subFilter = ctx.createBiquadFilter();
    this.subFilter.type = 'lowshelf';
    this.subFilter.frequency.value = 85;

    this.mudFilter = ctx.createBiquadFilter();
    this.mudFilter.type = 'peaking';
    this.mudFilter.frequency.value = 350;
    this.mudFilter.Q.value = 1.1;

    this.autoMudFilter = ctx.createBiquadFilter();
    this.autoMudFilter.type = 'peaking';
    this.autoMudFilter.frequency.value = 340;
    this.autoMudFilter.Q.value = 1.4;
    this.autoMudFilter.gain.value = 0;

    this.presenceFilter = ctx.createBiquadFilter();
    this.presenceFilter.type = 'peaking';
    this.presenceFilter.frequency.value = 3000;
    this.presenceFilter.Q.value = 1.2;

    this.autoHarshFilter = ctx.createBiquadFilter();
    this.autoHarshFilter.type = 'peaking';
    this.autoHarshFilter.frequency.value = 2900;
    this.autoHarshFilter.Q.value = 1.6;
    this.autoHarshFilter.gain.value = 0;

    this.airFilter = ctx.createBiquadFilter();
    this.airFilter.type = 'highshelf';
    this.airFilter.frequency.value = 10000;

    this.glueComp = ctx.createDynamicsCompressor();
    this.glueComp.attack.value = 0.012;
    this.glueComp.release.value = 0.14;
    this.glueComp.knee.value = 8;

    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';

    this.makeupGain = ctx.createGain();

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.78;
    this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    this.timeData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));

    // Wire parallel dry / wet Master Chain for instant click-free A/B
    this.inputGain.connect(this.dryGain);
    this.dryGain.connect(this.masterOut);

    this.inputGain.connect(this.wetInput);
    this.wetInput
      .connect(this.subFilter)
      .connect(this.mudFilter)
      .connect(this.autoMudFilter)
      .connect(this.presenceFilter)
      .connect(this.autoHarshFilter)
      .connect(this.airFilter)
      .connect(this.glueComp)
      .connect(this.shaper)
      .connect(this.makeupGain)
      .connect(this.wetOutGain)
      .connect(this.masterOut);

    this.masterOut.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.applyMasterParams(this.masterParams);
    return ctx;
  }

  public setBpm(nextBpm: number): void {
    this.bpm = Math.max(85, Math.min(200, Math.round(nextBpm)));
  }

  public setClutterStress(active: boolean): void {
    this.clutterStress = active;
    if (!active && this.clutterNodes) {
      this.clutterNodes.stop();
      this.clutterNodes = null;
    } else if (active && this.running && this.sourceMode === 'demo') {
      this.startClutterLayer();
    }
  }

  public applyMasterParams(params: VibeMasterParams): void {
    this.masterParams = { ...params };
    if (!this.ctx || !this.subFilter || !this.mudFilter || !this.presenceFilter || !this.airFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    const ramp = 0.03;

    this.subFilter.gain.setTargetAtTime(params.subDb, now, ramp);
    this.mudFilter.gain.setTargetAtTime(params.mudCutDb, now, ramp);
    this.presenceFilter.gain.setTargetAtTime(params.presenceDb, now, ramp);
    this.airFilter.gain.setTargetAtTime(params.airDb, now, ramp);

    if (this.glueComp) {
      const thresh = -6 - (params.glue / 100) * 18;
      const ratio = 1.2 + (params.glue / 100) * 3.8;
      this.glueComp.threshold.setTargetAtTime(thresh, now, ramp);
      this.glueComp.ratio.setTargetAtTime(ratio, now, ramp);
    }

    if (this.shaper) {
      this.shaper.curve = makeSoftClipCurve(params.drive);
    }

    // Loudness-matched A/B compensation so toggling Master never tricks ears with louder = better
    if (this.makeupGain) {
      const targetBoostDb = params.matchLevel
        ? (params.glue / 100) * 2.2 - params.subDb * 0.22 - params.airDb * 0.15
        : (params.glue / 100) * 3.4 + (params.targetLufs + 11) * 0.45;
      this.makeupGain.gain.setTargetAtTime(
        dbToLinear(Math.max(-6, Math.min(6, targetBoostDb))),
        now,
        ramp
      );
    }

    if (this.dryGain && this.wetOutGain) {
      this.dryGain.gain.setTargetAtTime(params.enabled ? 0 : 1, now, 0.015);
      this.wetOutGain.gain.setTargetAtTime(params.enabled ? 1 : 0, now, 0.015);
    }

    if (!params.autoDeclutter && this.autoMudFilter && this.autoHarshFilter) {
      this.autoMudFilter.gain.setTargetAtTime(0, now, 0.05);
      this.autoHarshFilter.gain.setTargetAtTime(0, now, 0.05);
      this.smoothDeclutterDb = 0;
    }
  }

  public async startDemo(): Promise<void> {
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    this.sourceMode = 'demo';
    this.running = true;
    this.stepIndex = 0;
    this.nextNoteTime = ctx.currentTime + 0.04;
    if (this.masterOut) {
      this.masterOut.gain.setTargetAtTime(0.85, ctx.currentTime, 0.02);
    }
    this.stepTimer = window.setInterval(() => this.scheduleDemoSteps(), 25);
    if (this.clutterStress) {
      this.startClutterLayer();
    }
  }

  public async loadAudioFile(file: File): Promise<{ durationSec: number; peaks: number[] }> {
    const ctx = this.ensureContext();
    const arr = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr);
    this.fileBuffer = decoded;
    this.fileOffsetSec = 0;

    // Extract 120 normalized waveform peaks for the CRT display
    const channel = decoded.getChannelData(0);
    const bars = 120;
    const block = Math.max(1, Math.floor(channel.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * block;
      const end = Math.min(channel.length, start + block);
      for (let j = start; j < end; j += 4) {
        const abs = Math.abs(channel[j]);
        if (abs > max) max = abs;
      }
      peaks.push(Math.min(1, max));
    }
    return { durationSec: decoded.duration, peaks };
  }

  public async startFilePlayback(offsetSec?: number): Promise<void> {
    if (!this.fileBuffer) return;
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();

    const startOffset =
      offsetSec !== undefined
        ? Math.max(0, Math.min(this.fileBuffer.duration - 0.05, offsetSec))
        : this.fileOffsetSec;

    const src = ctx.createBufferSource();
    src.buffer = this.fileBuffer;
    src.loop = true;
    src.connect(this.inputGain!);
    src.start(0, startOffset);

    this.fileSource = src;
    this.fileStartCtxTime = ctx.currentTime - startOffset;
    this.filePlaying = true;
    this.sourceMode = 'file';
    this.running = true;
    if (this.masterOut) {
      this.masterOut.gain.setTargetAtTime(0.9, ctx.currentTime, 0.02);
    }
  }

  public async startMicMonitor(): Promise<void> {
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const src = ctx.createMediaStreamSource(stream);
    src.connect(this.inputGain!);
    // Mute speaker output in Mic mode to prevent feedback loops while analyser still reads full signal
    if (this.masterOut) {
      this.masterOut.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
    }

    this.micStream = stream;
    this.micSource = src;
    this.sourceMode = 'mic';
    this.running = true;
  }

  public stop(): void {
    this.stopCurrentSource();
    this.running = false;
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private stopCurrentSource(): void {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    if (this.clutterNodes) {
      this.clutterNodes.stop();
      this.clutterNodes = null;
    }
    if (this.fileSource) {
      if (this.ctx && this.fileBuffer && this.filePlaying) {
        const elapsed = this.ctx.currentTime - this.fileStartCtxTime;
        this.fileOffsetSec = elapsed % this.fileBuffer.duration;
      }
      try {
        this.fileSource.stop();
        this.fileSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.fileSource = null;
      this.filePlaying = false;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignore
      }
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  private startClutterLayer(): void {
    if (!this.ctx || !this.inputGain || this.clutterNodes) return;
    const ctx = this.ctx;

    // Deliberate 340 Hz muddy saw pad + 2.9 kHz clashing harsh whistle to demonstrate CLUTTER detection & Auto-Declutter
    const mudOsc1 = ctx.createOscillator();
    const mudOsc2 = ctx.createOscillator();
    mudOsc1.type = 'sawtooth';
    mudOsc2.type = 'sawtooth';
    mudOsc1.frequency.value = 330;
    mudOsc2.frequency.value = 356;

    const mudBp = ctx.createBiquadFilter();
    mudBp.type = 'bandpass';
    mudBp.frequency.value = 345;
    mudBp.Q.value = 1.6;

    const mudGain = ctx.createGain();
    mudGain.gain.value = 0.34;

    const harshOsc = ctx.createOscillator();
    harshOsc.type = 'square';
    harshOsc.frequency.value = 2880;
    const harshBp = ctx.createBiquadFilter();
    harshBp.type = 'bandpass';
    harshBp.frequency.value = 2900;
    harshBp.Q.value = 2.0;
    const harshGain = ctx.createGain();
    harshGain.gain.value = 0.14;

    mudOsc1.connect(mudBp);
    mudOsc2.connect(mudBp);
    mudBp.connect(mudGain).connect(this.inputGain);
    harshOsc.connect(harshBp).connect(harshGain).connect(this.inputGain);

    mudOsc1.start();
    mudOsc2.start();
    harshOsc.start();

    this.clutterNodes = {
      stop: () => {
        try {
          mudOsc1.stop();
          mudOsc2.stop();
          harshOsc.stop();
          mudGain.disconnect();
          harshGain.disconnect();
        } catch {
          // Ignore
        }
      },
    };
  }

  private scheduleDemoSteps(): void {
    if (!this.ctx || !this.inputGain || !this.running || this.sourceMode !== 'demo') return;
    const stepDur = 60 / this.bpm / 4; // 16th note at 174 BPM
    while (this.nextNoteTime < this.ctx.currentTime + 0.1) {
      this.triggerDnbStep(this.stepIndex, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private triggerDnbStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.inputGain) return;
    const barStep = step % 16;

    // Classic 2-step DnB Kick (steps 0 and 10)
    if (barStep === 0 || barStep === 10) {
      this.playKick(time, barStep === 0 ? 0.85 : 0.72);
    }
    // Snappy DnB Snare (steps 4 and 12) + ghost snare (step 7, 15)
    if (barStep === 4 || barStep === 12) {
      this.playSnare(time, 0.72);
    } else if (barStep === 7 || barStep === 15) {
      this.playSnare(time, 0.18);
    }
    // Crisp 16th hats
    if (barStep % 2 === 0 || barStep === 11) {
      this.playHat(time, barStep % 4 === 2 ? 0.24 : 0.12);
    }
    // Deep Rolling Sub Bass (F1 -> G#1 -> G1 -> C2)
    if (step === 0 || step === 10 || step === 16 || step === 26) {
      const freq = step === 0 ? 43.65 : step === 10 ? 51.91 : step === 16 ? 49.0 : 58.27;
      this.playSub(time, freq, stepDur * 5.2);
    }
    // Liquid Electric Piano / Pad stab on bar downbeats
    if (step === 0 || step === 16) {
      const chord = step === 0 ? [174.61, 207.65, 261.63, 329.63] : [196.0, 233.08, 293.66, 349.23];
      this.playLiquidChord(time, chord, stepDur * 10);
    }
  }

  private playKick(time: number, gainAmt: number): void {
    if (!this.ctx || !this.inputGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.setValueAtTime(165, time);
    osc.frequency.exponentialRampToValueAtTime(52, time + 0.055);
    g.gain.setValueAtTime(gainAmt, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
    osc.connect(g).connect(this.inputGain);
    osc.start(time);
    osc.stop(time + 0.17);
  }

  private playSnare(time: number, gainAmt: number): void {
    if (!this.ctx || !this.inputGain) return;
    // Tone body (~210 Hz)
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, time);
    osc.frequency.exponentialRampToValueAtTime(155, time + 0.06);
    og.gain.setValueAtTime(gainAmt * 0.55, time);
    og.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
    osc.connect(og).connect(this.inputGain);
    osc.start(time);
    osc.stop(time + 0.1);

    // Filtered noise crack
    const len = Math.floor(this.ctx.sampleRate * 0.12);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(gainAmt * 0.45, time);
    ng.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
    noise.connect(hp).connect(ng).connect(this.inputGain);
    noise.start(time);
    noise.stop(time + 0.12);
  }

  private playHat(time: number, gainAmt: number): void {
    if (!this.ctx || !this.inputGain) return;
    const len = Math.floor(this.ctx.sampleRate * 0.04);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainAmt, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.038);
    src.connect(hp).connect(g).connect(this.inputGain);
    src.start(time);
    src.stop(time + 0.04);
  }

  private playSub(time: number, freq: number, dur: number): void {
    if (!this.ctx || !this.inputGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.42, time + 0.02);
    g.gain.setTargetAtTime(0.001, time + dur * 0.72, 0.09);
    osc.connect(g).connect(this.inputGain);
    osc.start(time);
    osc.stop(time + dur + 0.15);
  }

  private playLiquidChord(time: number, freqs: number[], dur: number): void {
    if (!this.ctx || !this.inputGain) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, time);
    lp.frequency.exponentialRampToValueAtTime(680, time + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.09, time + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    lp.connect(g).connect(this.inputGain);

    freqs.forEach((f) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, time);
      osc.connect(lp);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    });
  }

  public sampleTelemetry(): VibeTelemetryFrame {
    if (!this.analyser || !this.ctx || !this.running) {
      this.smoothBands = this.smoothBands.map((v) => v * 0.86) as [
        number,
        number,
        number,
        number,
        number,
      ];
      return {
        running: false,
        sourceMode: this.sourceMode,
        vibeState: 'idle',
        evidence: 'Press Play Demo, drop a WAV/MP3 bounce, or arm Mic / DAW Loopback.',
        bands: [...this.smoothBands],
        rms: 0,
        peak: 0,
        mudRatio: 0,
        harshRatio: 0,
        lufsShort: -48,
        gainReductionDb: 0,
        declutterDb: 0,
        spectrum: this.freqData,
        fileProgress: 0,
        fileDurationSec: this.fileBuffer?.duration ?? 0,
        fileCurrentSec: this.fileOffsetSec,
      };
    }

    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getFloatTimeDomainData(this.timeData);

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const s = this.timeData[i];
      sumSq += s * s;
      const a = Math.abs(s);
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);
    const instLufs = rms > 0.0001 ? 20 * Math.log10(rms) - 0.8 : -48;
    this.smoothLufs = this.smoothLufs * 0.88 + instLufs * 0.12;

    // Compute 5-band normalized energy using sampleRate & fftSize
    const binHz = this.ctx.sampleRate / this.analyser.fftSize;
    const bandAvg = (loHz: number, hiHz: number): number => {
      const start = Math.max(1, Math.floor(loHz / binHz));
      const end = Math.min(this.freqData.length - 1, Math.ceil(hiHz / binHz));
      if (end <= start) return 0;
      let total = 0;
      for (let i = start; i <= end; i++) total += this.freqData[i];
      return total / ((end - start + 1) * 255);
    };

    const rawBands: [number, number, number, number, number] = [
      bandAvg(30, 120), // Sub
      bandAvg(200, 480), // Low-Mid (mud zone)
      bandAvg(500, 2000), // Mid
      bandAvg(2200, 4500), // High-Mid (harshness zone)
      bandAvg(6500, 16000), // Air
    ];
    for (let i = 0; i < 5; i++) {
      this.smoothBands[i] = this.smoothBands[i] * 0.72 + rawBands[i] * 0.28;
    }

    const totalEnergy =
      this.smoothBands[0] +
      this.smoothBands[1] +
      this.smoothBands[2] +
      this.smoothBands[3] +
      this.smoothBands[4] +
      0.001;
    const mudRatio = Math.min(1, (this.smoothBands[1] / totalEnergy) * 2.1);
    const harshRatio = Math.min(1, (this.smoothBands[3] / totalEnergy) * 2.2);

    // Dynamic Auto-Declutter DSP reaction
    let targetDeclutterDb = 0;
    if (this.masterParams.enabled && this.masterParams.autoDeclutter) {
      const excessMud = Math.max(0, mudRatio - 0.44);
      const excessHarsh = Math.max(0, harshRatio - 0.44);
      targetDeclutterDb = -Math.min(5.5, (excessMud + excessHarsh) * 14);
      if (this.autoMudFilter && this.autoHarshFilter) {
        const now = this.ctx.currentTime;
        this.autoMudFilter.gain.setTargetAtTime(
          -Math.min(5.0, excessMud * 14),
          now,
          0.08
        );
        this.autoHarshFilter.gain.setTargetAtTime(
          -Math.min(4.0, excessHarsh * 11),
          now,
          0.08
        );
      }
    }
    this.smoothDeclutterDb = this.smoothDeclutterDb * 0.85 + targetDeclutterDb * 0.15;

    // Classify Vibe State with human-readable evidence
    let vibeState: VibeStateKind = 'idle';
    let evidence = 'Listening for pocket, low-end balance, and midrange clutter...';

    if (rms < 0.008) {
      vibeState = 'idle';
      evidence = 'Signal very quiet — raise DAW send or start playback.';
    } else if (mudRatio > 0.52 || harshRatio > 0.54 || (this.clutterStress && !this.masterParams.autoDeclutter)) {
      vibeState = 'clutter';
      evidence =
        mudRatio >= harshRatio
          ? `350 Hz mud crowding snare pocket (${Math.round(mudRatio * 100)}% low-mid load) — mute 1 layer or engage Auto-Declutter.`
          : `2.9 kHz harshness spiking (${Math.round(harshRatio * 100)}% presence load) — notch mid-bass before limiting.`;
    } else if (this.smoothBands[0] > 0.34 && this.smoothBands[4] > 0.14 && mudRatio < 0.44) {
      vibeState = 'zone';
      evidence = `Locked in the pocket · Sub ${Math.round(this.smoothBands[0] * 100)}% · Clean 350 Hz floor · ${this.smoothLufs.toFixed(1)} LUFS`;
    } else {
      vibeState = 'groove';
      evidence = `Solid groove momentum · ${this.bpm} BPM · ${this.smoothLufs.toFixed(1)} LUFS · Headroom clean`;
    }

    const gr = this.glueComp ? Math.min(0, this.glueComp.reduction) : 0;
    const duration = this.fileBuffer?.duration ?? 0;
    const currentSec =
      this.sourceMode === 'file' && this.filePlaying && duration > 0
        ? (this.ctx.currentTime - this.fileStartCtxTime) % duration
        : this.fileOffsetSec;

    return {
      running: true,
      sourceMode: this.sourceMode,
      vibeState,
      evidence,
      bands: [...this.smoothBands],
      rms,
      peak,
      mudRatio,
      harshRatio,
      lufsShort: this.smoothLufs,
      gainReductionDb: gr,
      declutterDb: this.smoothDeclutterDb,
      spectrum: this.freqData,
      fileProgress: duration > 0 ? currentSec / duration : 0,
      fileDurationSec: duration,
      fileCurrentSec: currentSec,
    };
  }
}
