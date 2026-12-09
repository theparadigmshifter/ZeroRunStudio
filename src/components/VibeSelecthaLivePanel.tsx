import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Cpu,
  Download,
  Flame,
  Maximize2,
  Mic,
  Minimize2,
  Music,
  Play,
  Radio,
  RotateCcw,
  Send,
  Shuffle,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { VibeCheckpoint, VibeMasterParams, VibeStateKind } from '../types.ts';
import {
  VibeSelecthaAudioEngine,
  type AudioSourceMode,
  type VibeTelemetryFrame,
} from '../lib/vibeSelectha/audioEngine.ts';
import {
  ARRANGEMENT_TEMPLATES,
  buildArrangementMidiFile,
  DNB_PLAYBOOK_TIPS,
  SPARK_DECK,
  VIBE_MASTER_PRESETS,
  type DnbSubstyle,
} from '../lib/vibeSelectha/playbook.ts';

interface VibeSelecthaLivePanelProps {
  masterParams: VibeMasterParams;
  onChangeMasterParams: (next: VibeMasterParams) => void;
  checkpoints: VibeCheckpoint[];
  onSaveCheckpoint: (cp: VibeCheckpoint) => Promise<void>;
  onDeleteCheckpoint: (id: string) => Promise<void>;
  onJumpToJuceKit: () => void;
  onSendMarketingAngle: (title: string, snippet: string) => void;
}

type RackMode = 'listen' | 'make' | 'finish';
type AvatarStyle = 'wireframe' | 'vector' | 'minimal';

const PARKING_LOT_KEY = 'zerorun_vibe_parking_lot_v1';

const BAND_LABELS = ['SUB', '350Hz', 'MID', '3kHz', 'AIR'] as const;

function drawCrtFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: VibeTelemetryFrame,
  phase: number,
  avatarStyle: AvatarStyle,
  bpm: number
): void {
  const isClutter = frame.vibeState === 'clutter';
  const phosphor = isClutter ? '#ffb000' : '#3cff6e';
  const phosphorDim = isClutter ? 'rgba(255,176,0,0.22)' : 'rgba(60,255,110,0.22)';
  const phosphorGlow = isClutter ? 'rgba(255,176,0,0.55)' : 'rgba(60,255,110,0.55)';

  // Deep 1983 CRT phosphor background
  ctx.fillStyle = '#020402';
  ctx.fillRect(0, 0, width, height);

  // Subtle oscilloscope grid
  ctx.strokeStyle = isClutter ? 'rgba(255,176,0,0.06)' : 'rgba(60,255,110,0.06)';
  ctx.lineWidth = 1;
  const gridStep = 28;
  for (let x = gridStep; x < width; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = gridStep; y < height; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Spectrum bars across bottom 28%
  const specH = height * 0.28;
  const specY = height - 14;
  const barCount = 48;
  const stepBin = Math.max(1, Math.floor((frame.spectrum.length * 0.65) / barCount));
  const barW = (width - 40) / barCount;

  ctx.fillStyle = phosphorDim;
  for (let i = 0; i < barCount; i++) {
    const val = (frame.spectrum[i * stepBin] ?? 0) / 255;
    const h = Math.max(2, val * specH);
    ctx.fillRect(20 + i * barW, specY - h, Math.max(2, barW - 3), h);
  }

  // Beat-reactive head-nod calculation
  const subPump = frame.bands[0];
  const nodY = frame.running
    ? Math.sin(phase * (bpm / 60) * 1.4) * (4 + subPump * 14)
    : Math.sin(phase * 0.9) * 2.5;
  const jitterX = isClutter ? Math.sin(phase * 28) * 3.5 : 0;

  const cx = width * 0.5 + jitterX;
  const cy = height * 0.42 + nodY;
  const r = Math.min(width, height) * 0.19 + subPump * 12;

  ctx.save();
  ctx.strokeStyle = phosphor;
  ctx.fillStyle = phosphor;
  ctx.shadowColor = phosphorGlow;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 1.8;

  if (avatarStyle === 'wireframe') {
    // 1983 CRT Wireframe Studio Twin + Headphones
    ctx.beginPath();
    const sides = 12;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const rx = r * (0.94 + Math.cos(a * 2) * 0.05);
      const ry = r * 1.08;
      const px = cx + Math.cos(a) * rx;
      const py = cy + Math.sin(a) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Wireframe latitude lines
    ctx.lineWidth = 1;
    ctx.strokeStyle = phosphorDim;
    ctx.beginPath();
    ctx.ellipse(cx, cy - r * 0.25, r * 0.88, r * 0.16, 0, 0, Math.PI * 2);
    ctx.ellipse(cx, cy + r * 0.22, r * 0.86, r * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Studio headphones band & ear cups
    ctx.strokeStyle = phosphor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.08, r * 1.15, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.strokeRect(cx - r * 1.24, cy - r * 0.34, r * 0.24, r * 0.72);
    ctx.strokeRect(cx + r * 1.0, cy - r * 0.34, r * 0.24, r * 0.72);

    // Eyes (squint on clutter, open glow on zone)
    const eyeY = cy - r * 0.16;
    const eyeOffset = r * 0.34;
    if (isClutter) {
      ctx.beginPath();
      ctx.moveTo(cx - eyeOffset - 10, eyeY - 5);
      ctx.lineTo(cx - eyeOffset + 8, eyeY + 3);
      ctx.moveTo(cx - eyeOffset + 8, eyeY - 5);
      ctx.lineTo(cx - eyeOffset - 10, eyeY + 3);
      ctx.moveTo(cx + eyeOffset - 8, eyeY - 5);
      ctx.lineTo(cx + eyeOffset + 10, eyeY + 3);
      ctx.moveTo(cx + eyeOffset + 10, eyeY - 5);
      ctx.lineTo(cx + eyeOffset - 8, eyeY + 3);
      ctx.stroke();
    } else {
      const eyeH = frame.vibeState === 'zone' ? 9 + subPump * 6 : 7;
      ctx.strokeRect(cx - eyeOffset - 9, eyeY - eyeH / 2, 18, eyeH);
      ctx.strokeRect(cx + eyeOffset - 9, eyeY - eyeH / 2, 18, eyeH);
      ctx.fillRect(cx - eyeOffset - 3, eyeY - 2, 6, 4);
      ctx.fillRect(cx + eyeOffset - 3, eyeY - 2, 6, 4);
    }

    // Expressive mouth waveform
    ctx.beginPath();
    const mw = r * 0.56;
    const my = cy + r * 0.36;
    if (isClutter) {
      for (let i = 0; i <= 10; i++) {
        const px = cx - mw + (i / 10) * mw * 2;
        const py = my + (i % 2 === 0 ? -6 : 6);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    } else {
      const smileDepth = frame.vibeState === 'zone' ? 16 + subPump * 12 : 8 + frame.rms * 14;
      ctx.moveTo(cx - mw, my);
      ctx.quadraticCurveTo(cx, my + smileDepth, cx + mw, my);
    }
    ctx.stroke();
  } else if (avatarStyle === 'vector') {
    // CRT Lissajous Audio Prism
    ctx.beginPath();
    const pts = 120;
    const freqA = isClutter ? 5 : 3;
    const freqB = isClutter ? 7 : 2;
    for (let i = 0; i <= pts; i++) {
      const t = (i / pts) * Math.PI * 2;
      const amp = r * (0.95 + frame.rms * 0.45);
      const px = cx + Math.sin(t * freqA + phase * 1.4) * amp;
      const py = cy + Math.cos(t * freqB + phase) * amp * 0.85;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Inner core circle
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.25 + subPump * 14, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Minimal Studio Companion Ring
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = phosphorDim;
    ctx.stroke();
    ctx.strokeStyle = phosphor;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.4, cy - r * 0.1);
    ctx.lineTo(cx - r * 0.14, cy - r * 0.1);
    ctx.moveTo(cx + r * 0.14, cy - r * 0.1);
    ctx.lineTo(cx + r * 0.4, cy - r * 0.1);
    ctx.stroke();
  }

  ctx.restore();

  // Subtle CRT scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < height; y += 4) {
    ctx.fillRect(0, y, width, 1);
  }
}

export const VibeSelecthaLivePanel: React.FC<VibeSelecthaLivePanelProps> = ({
  masterParams,
  onChangeMasterParams,
  checkpoints,
  onSaveCheckpoint,
  onDeleteCheckpoint,
  onJumpToJuceKit,
  onSendMarketingAngle,
}) => {
  const engineRef = useRef<VibeSelecthaAudioEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const phaseRef = useRef(0);

  const [rackMode, setRackMode] = useState<RackMode>('listen');
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>('wireframe');
  const [obsCleanMode, setObsCleanMode] = useState(false);

  const [running, setRunning] = useState(false);
  const [sourceMode, setSourceMode] = useState<AudioSourceMode>('demo');
  const [bpm, setBpm] = useState(174);
  const [clutterStress, setClutterStress] = useState(false);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [filePeaks, setFilePeaks] = useState<number[]>([]);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<VibeTelemetryFrame>({
    running: false,
    sourceMode: 'demo',
    vibeState: 'idle',
    evidence: 'Press Play 174 BPM Demo, drop a WAV/MP3 bounce, or arm Mic / DAW Loopback.',
    bands: [0, 0, 0, 0, 0],
    rms: 0,
    peak: 0,
    mudRatio: 0,
    harshRatio: 0,
    lufsShort: -48,
    gainReductionDb: 0,
    declutterDb: 0,
    spectrum: new Uint8Array(512),
    fileProgress: 0,
    fileDurationSec: 0,
    fileCurrentSec: 0,
  });

  // Make mode state
  const [substyleFilter, setSubstyleFilter] = useState<'ALL' | DnbSubstyle>('ALL');
  const [selectedTemplateId, setSelectedTemplateId] = useState(ARRANGEMENT_TEMPLATES[0].id);
  const [sparkIndex, setSparkIndex] = useState(0);
  const [parkingInput, setParkingInput] = useState('');
  const [parkedIdeas, setParkedIdeas] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PARKING_LOT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      // Ignore storage errors
    }
    return [
      'Arpeggiated vocal chop — save for Drop 2 bar 17 switch-up',
      'Half-time Reece swell — keep for 8-bar breakdown only',
    ];
  });

  // Finish checkpoints state
  const [checkpointName, setCheckpointName] = useState('');
  const [checkpointNote, setCheckpointNote] = useState('');
  const [savingCp, setSavingCp] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  useEffect(() => {
    const engine = new VibeSelecthaAudioEngine();
    engineRef.current = engine;
    engine.applyMasterParams(masterParams);
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.applyMasterParams(masterParams);
  }, [masterParams]);

  useEffect(() => {
    engineRef.current?.setBpm(bpm);
  }, [bpm]);

  useEffect(() => {
    engineRef.current?.setClutterStress(clutterStress);
  }, [clutterStress]);

  // Escape key exits OBS Clean Capture Mode
  useEffect(() => {
    if (!obsCleanMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setObsCleanMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [obsCleanMode]);

  // 60fps CRT animation loop + 15fps React HUD sync
  useEffect(() => {
    let rafId = 0;
    let lastHudUpdate = 0;

    const tick = (now: number) => {
      phaseRef.current += 0.032;
      const engine = engineRef.current;
      if (engine) {
        const frame = engine.sampleTelemetry();
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            drawCrtFrame(
              ctx,
              canvas.width,
              canvas.height,
              frame,
              phaseRef.current,
              avatarStyle,
              bpm
            );
          }
        }
        if (now - lastHudUpdate > 66) {
          lastHudUpdate = now;
          setTelemetry(frame);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [avatarStyle, bpm]);

  const handleToggleDemo = async () => {
    setAudioError(null);
    const engine = engineRef.current;
    if (!engine) return;
    if (running && sourceMode === 'demo') {
      engine.stop();
      setRunning(false);
      return;
    }
    try {
      await engine.startDemo();
      setSourceMode('demo');
      setRunning(true);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Unable to start Web Audio synth.');
    }
  };

  const handleFileUpload = async (file: File) => {
    setAudioError(null);
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const { peaks } = await engine.loadAudioFile(file);
      setLoadedFileName(file.name);
      setFilePeaks(peaks);
      await engine.startFilePlayback(0);
      setSourceMode('file');
      setRunning(true);
    } catch (err) {
      setAudioError(
        err instanceof Error
          ? err.message
          : 'Could not decode audio file. Please drop a WAV, MP3, or OGG bounce.'
      );
    }
  };

  const handleToggleMic = async () => {
    setAudioError(null);
    const engine = engineRef.current;
    if (!engine) return;
    if (running && sourceMode === 'mic') {
      engine.stop();
      setRunning(false);
      return;
    }
    try {
      await engine.startMicMonitor();
      setSourceMode('mic');
      setRunning(true);
    } catch (err) {
      setAudioError(
        err instanceof Error
          ? err.message
          : 'Microphone / DAW loopback permission was denied.'
      );
    }
  };

  const handleStopAll = () => {
    engineRef.current?.stop();
    setRunning(false);
  };

  const handleAddParkedIdea = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parkingInput.trim()) return;
    const next = [parkingInput.trim(), ...parkedIdeas].slice(0, 20);
    setParkedIdeas(next);
    setParkingInput('');
    try {
      localStorage.setItem(PARKING_LOT_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage restrictions
    }
  };

  const handleRemoveParkedIdea = (index: number) => {
    const next = parkedIdeas.filter((_, i) => i !== index);
    setParkedIdeas(next);
    try {
      localStorage.setItem(PARKING_LOT_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const selectedTemplate = useMemo(
    () =>
      ARRANGEMENT_TEMPLATES.find((t) => t.id === selectedTemplateId) ??
      ARRANGEMENT_TEMPLATES[0],
    [selectedTemplateId]
  );

  const handleDownloadMidi = () => {
    const bytes = buildArrangementMidiFile(selectedTemplate, bpm);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'audio/midi' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vibe-selectha-${selectedTemplate.id}-${bpm}bpm.mid`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCreateCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCp(true);
    try {
      const cp: VibeCheckpoint = {
        id: `vcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name:
          checkpointName.trim() ||
          `Checkpoint ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        trackLabel:
          sourceMode === 'file' && loadedFileName
            ? loadedFileName
            : sourceMode === 'mic'
              ? 'DAW Loopback / Line-In'
              : `174 BPM Internal Demo (${bpm} BPM)`,
        vibeState: telemetry.vibeState,
        bpm,
        lufsShort: Number(telemetry.lufsShort.toFixed(1)),
        declutterDb: Number(telemetry.declutterDb.toFixed(1)),
        note: checkpointNote.trim() || telemetry.evidence,
        masterParams: { ...masterParams },
        createdAt: new Date().toISOString(),
      };
      await onSaveCheckpoint(cp);
      setCheckpointName('');
      setCheckpointNote('');
      setSavedToast(`Saved checkpoint "${cp.name}"`);
      window.setTimeout(() => setSavedToast(null), 2400);
    } finally {
      setSavingCp(false);
    }
  };

  const handleExportCheckpointJson = (cp: VibeCheckpoint) => {
    const blob = new Blob([JSON.stringify(cp, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.vibe`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const filteredTips = useMemo(
    () =>
      substyleFilter === 'ALL'
        ? DNB_PLAYBOOK_TIPS
        : DNB_PLAYBOOK_TIPS.filter((t) => t.substyle === substyleFilter),
    [substyleFilter]
  );

  const vibeStateMeta: Record<VibeStateKind, { label: string; color: string }> = {
    idle: { label: 'IDLE', color: 'text-slate-400' },
    zone: { label: 'ZONE', color: 'text-[#3cff6e]' },
    groove: { label: 'GROOVE', color: 'text-[#3cff6e]' },
    clutter: { label: 'CLUTTER', color: 'text-[#ffb000]' },
  };

  const stateBadge = vibeStateMeta[telemetry.vibeState];

  return (
    <div className="space-y-6">
      {audioError && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="flex-1">{audioError}</div>
          <button
            type="button"
            onClick={() => setAudioError(null)}
            className="text-red-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Hardware CRT Viewport (Full-Screen OBS Clean Capture Capable) */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void handleFileUpload(dropped);
        }}
        className={
          obsCleanMode
            ? 'fixed inset-0 z-50 flex flex-col bg-[#020402] p-4'
            : 'overflow-hidden rounded-lg border border-emerald-500/35 bg-[#020402]'
        }
      >
        {/* CRT Top Bezel Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 bg-[#050d06] px-4 py-2.5 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-bold tracking-wider text-[#3cff6e]">
              VIBE SELECTHA // CRT-83
            </span>
            <span className="text-emerald-900">·</span>
            <span className={`font-bold ${stateBadge.color}`}>
              STATE: {stateBadge.label}
            </span>
            <span className="text-emerald-900">·</span>
            <span className="text-emerald-300/80 tabular-nums">
              {telemetry.lufsShort.toFixed(1)} LUFS
            </span>
            <span className="text-emerald-900">·</span>
            <span className="text-emerald-300/80 tabular-nums">
              DECLUTTER {telemetry.declutterDb.toFixed(1)} dB
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!obsCleanMode && (
              <div className="hidden sm:inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-[#020402] p-0.5 text-[10px]">
                {(
                  [
                    ['wireframe', 'Wireframe Twin'],
                    ['vector', 'CRT Vector'],
                    ['minimal', 'Minimal'],
                  ] as Array<[AvatarStyle, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAvatarStyle(id)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      avatarStyle === id
                        ? 'bg-[#3cff6e]/20 text-[#3cff6e]'
                        : 'text-emerald-500/60 hover:text-[#3cff6e]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setObsCleanMode((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-[#020402] px-2.5 py-1 text-[10px] font-semibold text-[#3cff6e] hover:bg-[#3cff6e]/15"
              title="Toggle clean frameless CRT view for OBS / TikTok capture (Esc exits)"
            >
              {obsCleanMode ? (
                <>
                  <Minimize2 className="h-3 w-3" />
                  <span>Exit OBS Capture (Esc)</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" />
                  <span>OBS Clean Capture</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live 60fps CRT Phosphor Canvas */}
        <div className={`relative ${obsCleanMode ? 'flex-1 min-h-0' : 'h-[280px] sm:h-[320px]'}`}>
          <canvas
            ref={canvasRef}
            width={920}
            height={360}
            className="h-full w-full block"
          />

          {/* Bottom Evidence Readout Overlay inside CRT */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-[#020402] via-[#020402]/85 to-transparent px-4 py-2.5 font-mono text-[11px]">
            <span
              className={
                telemetry.vibeState === 'clutter'
                  ? 'text-[#ffb000]'
                  : 'text-[#3cff6e]/90'
              }
            >
              {telemetry.evidence}
            </span>
            <span className="text-emerald-500/70 tabular-nums">
              MUD {Math.round(telemetry.mudRatio * 100)}% · GR {telemetry.gainReductionDb.toFixed(1)} dB
            </span>
          </div>
        </div>

        {/* Audio Source & Transport Bar (hidden in OBS Clean Capture) */}
        {!obsCleanMode && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-emerald-500/20 bg-[#050d06] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleDemo()}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  running && sourceMode === 'demo'
                    ? 'bg-[#3cff6e] text-slate-950'
                    : 'border border-emerald-500/45 bg-emerald-950/40 text-[#3cff6e] hover:bg-emerald-900/50'
                }`}
              >
                {running && sourceMode === 'demo' ? (
                  <Square className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>
                  {running && sourceMode === 'demo' ? 'Stop 174 BPM Demo' : 'Play 174 BPM Demo'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setClutterStress((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  clutterStress
                    ? 'border-[#ffb000] bg-[#ffb000]/20 text-[#ffb000]'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-[#ffb000]/60 hover:text-[#ffb000]'
                }`}
                title="Inject muddy 350 Hz pad + 2.9 kHz clash to test CLUTTER detection and Auto-Declutter"
              >
                <Flame className="h-3.5 w-3.5" />
                <span>{clutterStress ? 'Clutter Stress: ON' : 'Stress Test Clutter'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.ogg,.flac"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{loadedFileName ? `File: ${loadedFileName.slice(0, 18)}` : 'Load WAV / MP3'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleMic()}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  running && sourceMode === 'mic'
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300'
                }`}
                title="Monitor live Mic or DAW loopback input (speaker output auto-muted to prevent feedback)"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>{running && sourceMode === 'mic' ? 'DAW / Mic Live' : 'Mic / DAW Line-In'}</span>
              </button>

              {running && (
                <button
                  type="button"
                  onClick={handleStopAll}
                  className="rounded-md border border-slate-700 px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  Stop
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 font-mono text-xs text-emerald-300/80">
              <label htmlFor="vibe-bpm">BPM</label>
              <input
                id="vibe-bpm"
                type="number"
                min={85}
                max={200}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value) || 174)}
                className="w-16 rounded border border-emerald-500/30 bg-[#020402] px-2 py-1 text-center font-mono text-xs text-[#3cff6e] focus:border-[#3cff6e] focus:outline-none tabular-nums"
              />
            </div>
          </div>
        )}

        {/* Clickable Waveform Scrubber when a local WAV/MP3 is loaded */}
        {!obsCleanMode && filePeaks.length > 0 && (
          <div className="border-t border-emerald-500/15 bg-[#020402] px-4 py-2">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Audio file waveform scrubber"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(telemetry.fileProgress * 100)}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                if (telemetry.fileDurationSec > 0) {
                  void engineRef.current?.startFilePlayback(ratio * telemetry.fileDurationSec);
                  setSourceMode('file');
                  setRunning(true);
                }
              }}
              className="flex h-9 cursor-pointer items-center gap-[2px]"
            >
              {filePeaks.map((p, idx) => {
                const barRatio = idx / filePeaks.length;
                const passed = barRatio <= telemetry.fileProgress;
                return (
                  <div
                    key={idx}
                    className="flex-1 rounded-sm transition-colors"
                    style={{
                      height: `${Math.max(12, Math.round(p * 100))}%`,
                      backgroundColor: passed ? '#3cff6e' : 'rgba(60,255,110,0.22)',
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 3-Mode Selector Bar (Listen · Make · Finish) + Cross-Links */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-slate-800 bg-[#111827] p-1 text-xs">
          {(
            [
              ['listen', '01 · Listen', Radio],
              ['make', '02 · Make', Music],
              ['finish', '03 · Finish', Sliders],
            ] as Array<[RackMode, string, React.ComponentType<{ className?: string }>]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRackMode(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 font-semibold transition-colors whitespace-nowrap ${
                rackMode === id
                  ? 'bg-emerald-500/20 text-[#3cff6e] border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onSendMarketingAngle(
                'Stop Adding Stuff: How Vibe Selectha Catches 350 Hz Loop Clutter Live',
                `Live session telemetry: ${bpm} BPM · State: ${telemetry.vibeState.toUpperCase()} · Short-term LUFS: ${telemetry.lufsShort.toFixed(1)} · Auto-Declutter cut: ${telemetry.declutterDb.toFixed(1)} dB · Master preset: ${masterParams.preset}. Capture OBS Clean CRT reaction while toggling Over-Produce Clutter -> Auto-Declutter.`
              )
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Send Clip Angle to Marketing</span>
          </button>
          <button
            type="button"
            onClick={onJumpToJuceKit}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-[#3cff6e] hover:bg-emerald-500/20 whitespace-nowrap"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Open JUCE VST3/AU Kit</span>
          </button>
        </div>
      </div>

      {/* MODE 1: LISTEN */}
      {rackMode === 'listen' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4 lg:col-span-7">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Real-Time 5-Band Mix Diagnostics
                </h3>
                <p className="text-xs text-slate-400">
                  Instant sub-to-air balance with live 350 Hz mud and 3 kHz harshness ratios.
                </p>
              </div>
              <span className={`font-mono text-xs font-bold ${stateBadge.color}`}>
                {stateBadge.label}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-3 pt-2">
              {BAND_LABELS.map((label, idx) => {
                const pct = Math.min(100, Math.round(telemetry.bands[idx] * 100));
                const warn = (idx === 1 && telemetry.mudRatio > 0.5) || (idx === 3 && telemetry.harshRatio > 0.52);
                return (
                  <div
                    key={label}
                    className="flex flex-col items-center rounded-md border border-slate-800 bg-[#0A0E17] p-3"
                  >
                    <div className="flex h-28 w-full items-end justify-center rounded bg-slate-900/90 p-1.5">
                      <div
                        className="w-full rounded-sm transition-all duration-75"
                        style={{
                          height: `${Math.max(4, pct)}%`,
                          backgroundColor: warn ? '#ffb000' : '#3cff6e',
                        }}
                      />
                    </div>
                    <span className="mt-2 font-mono text-[11px] font-semibold text-slate-200">
                      {label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4 lg:col-span-5">
            <h3 className="text-sm font-semibold text-slate-100">
              Quick A/B & Auto-Declutter Guard
            </h3>
            <p className="text-xs leading-relaxed text-slate-400">
              Toggle the loudness-matched Master Chain or Auto-Declutter while running the 174 BPM Demo + Stress Test to verify the twin catches midrange buildup before it kills the drop.
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() =>
                  onChangeMasterParams({ ...masterParams, enabled: !masterParams.enabled })
                }
                className={`flex w-full items-center justify-between rounded-md border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  masterParams.enabled
                    ? 'border-emerald-500/50 bg-emerald-950/25 text-[#3cff6e]'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                }`}
              >
                <span>Master Chain Processing</span>
                <span className="font-mono">{masterParams.enabled ? 'ACTIVE' : 'BYPASSED'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChangeMasterParams({
                    ...masterParams,
                    autoDeclutter: !masterParams.autoDeclutter,
                  })
                }
                className={`flex w-full items-center justify-between rounded-md border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  masterParams.autoDeclutter
                    ? 'border-emerald-500/50 bg-emerald-950/25 text-[#3cff6e]'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                }`}
              >
                <span>Dynamic Auto-Declutter (340 Hz / 2.9 kHz)</span>
                <span className="font-mono">
                  {masterParams.autoDeclutter
                    ? `${telemetry.declutterDb.toFixed(1)} dB`
                    : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChangeMasterParams({
                    ...masterParams,
                    matchLevel: !masterParams.matchLevel,
                  })
                }
                className={`flex w-full items-center justify-between rounded-md border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  masterParams.matchLevel
                    ? 'border-cyan-500/45 bg-cyan-950/20 text-cyan-300'
                    : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                }`}
              >
                <span>Loudness-Matched A/B Trim</span>
                <span className="font-mono">{masterParams.matchLevel ? 'MATCHED' : 'RAW'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: MAKE (Arrangement MIDI + DnB Playbook + Spark Deck + Parking Lot) */}
      {rackMode === 'make' && (
        <div className="space-y-6">
          {/* Arrangement Blueprint + Binary .mid Exporter */}
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  DAW Arrangement Blueprint & Standard MIDI (.mid) Exporter
                </h3>
                <p className="text-xs text-slate-400">
                  Break out of the 8-bar loop — export a real tempo-locked `.mid` marker file straight into Ableton, FL Studio, or Logic.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  aria-label="Arrangement blueprint"
                  className="rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  {ARRANGEMENT_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleDownloadMidi}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export .MID ({bpm} BPM)</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {selectedTemplate.sections.map((sec, idx) => (
                <div
                  key={`${sec.name}-${idx}`}
                  className="flex flex-col justify-between rounded-md border border-slate-800 bg-[#0A0E17] p-2.5"
                >
                  <div>
                    <p className="font-mono text-[10px] text-emerald-400 tabular-nums">
                      {sec.bars} BARS
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-100 leading-tight">
                      {sec.name}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-500 leading-snug">{sec.cue}</p>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-[#3cff6e]"
                      style={{ width: `${Math.round(sec.energy * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Spark Deck + Idea Parking Lot */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3 lg:col-span-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#3cff6e]" />
                  <h3 className="text-sm font-semibold text-slate-100">Session Spark Deck</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSparkIndex((i) => (i + 1) % SPARK_DECK.length)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>Next Spark</span>
                </button>
              </div>
              <div className="rounded-md border border-emerald-500/25 bg-[#0A0E17] p-4">
                <p className="font-mono text-[10px] text-emerald-400">
                  SPARK 0{sparkIndex + 1} / 0{SPARK_DECK.length}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-100">
                  {SPARK_DECK[sparkIndex]}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3 lg:col-span-7">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Idea Parking Lot (&ldquo;Stop Adding Stuff&rdquo;)
                </h3>
                <p className="text-xs text-slate-400">
                  Park extra synth layers and counter-melodies here so they don&apos;t clutter your 8-bar drop. Bring them back for Drop 2.
                </p>
              </div>

              <form onSubmit={handleAddParkedIdea} className="flex gap-2">
                <input
                  type="text"
                  value={parkingInput}
                  onChange={(e) => setParkingInput(e.target.value)}
                  placeholder="Park an extra idea for later (e.g. Acid 303 line for Drop 2)..."
                  className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  Park Idea
                </button>
              </form>

              <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0A0E17]">
                {parkedIdeas.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">Parking lot empty.</p>
                ) : (
                  parkedIdeas.map((idea, idx) => (
                    <div
                      key={`${idea}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-200"
                    >
                      <span>{idea}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveParkedIdea(idx)}
                        className="rounded p-1 text-slate-500 hover:text-red-400"
                        aria-label="Remove parked idea"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* DnB / Jungle Playbook */}
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                DnB & Jungle Production Playbook
              </h3>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(['ALL', 'Liquid', 'Roller', 'Neuro', 'Jungle'] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setSubstyleFilter(style)}
                    className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      substyleFilter === style
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredTips.map((tip) => (
                <div
                  key={tip.id}
                  className="rounded-md border border-slate-800 bg-[#0A0E17] p-4 space-y-1.5"
                >
                  <p className="font-mono text-[10px] text-emerald-400">
                    {tip.substyle} · {tip.category}
                  </p>
                  <p className="text-xs font-semibold text-slate-100">{tip.title}</p>
                  <p className="text-xs leading-relaxed text-slate-400">{tip.rule}</p>
                  <p className="border-t border-slate-800 pt-2 text-[11px] text-emerald-300/90">
                    Quick Fix: {tip.quickFix}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODE 3: FINISH (Master Chain + Checkpoints) */}
      {rackMode === 'finish' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Loudness-Matched Master Chain */}
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Loudness-Matched Master Chain (1:1 JUCE APVTS Mirror)
                </h3>
                <p className="text-xs text-slate-400">
                  Every slider here exports 1:1 into the C++ JUCE VST3/AU plugin processor.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangeMasterParams({ ...masterParams, enabled: !masterParams.enabled })
                  }
                  className={`rounded-md border px-3 py-1 text-xs font-semibold ${
                    masterParams.enabled
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-[#3cff6e]'
                      : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                  }`}
                >
                  {masterParams.enabled ? 'Master ON' : 'Bypassed'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeMasterParams({
                      ...masterParams,
                      matchLevel: !masterParams.matchLevel,
                    })
                  }
                  className={`rounded-md border px-3 py-1 text-xs font-semibold ${
                    masterParams.matchLevel
                      ? 'border-cyan-500/45 bg-cyan-950/20 text-cyan-300'
                      : 'border-slate-700 bg-[#0A0E17] text-slate-400'
                  }`}
                >
                  {masterParams.matchLevel ? 'Match A/B: ON' : 'Match A/B: OFF'}
                </button>
              </div>
            </div>

            {/* Presets */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(VIBE_MASTER_PRESETS) as Array<VibeMasterParams['preset']>).map(
                (key) => {
                  const preset = VIBE_MASTER_PRESETS[key];
                  const active = masterParams.preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        onChangeMasterParams({
                          ...masterParams,
                          ...preset.patch,
                          preset: key,
                        })
                      }
                      className={`rounded-md border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-emerald-500/60 bg-emerald-950/25 text-[#3cff6e]'
                          : 'border-slate-800 bg-[#0A0E17] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <p className="text-xs font-semibold">{preset.label}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400 line-clamp-2">
                        {preset.summary}
                      </p>
                    </button>
                  );
                }
              )}
            </div>

            {/* 7 Precision DSP Controls */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[
                {
                  key: 'subDb' as const,
                  label: 'Sub Weight (85 Hz)',
                  min: -6,
                  max: 6,
                  step: 0.1,
                  unit: 'dB',
                },
                {
                  key: 'mudCutDb' as const,
                  label: 'Mud Cut (350 Hz)',
                  min: -6,
                  max: 3,
                  step: 0.1,
                  unit: 'dB',
                },
                {
                  key: 'presenceDb' as const,
                  label: 'Snare / Presence (3 kHz)',
                  min: -4,
                  max: 4,
                  step: 0.1,
                  unit: 'dB',
                },
                {
                  key: 'airDb' as const,
                  label: 'Top Air (10 kHz)',
                  min: -4,
                  max: 4,
                  step: 0.1,
                  unit: 'dB',
                },
                {
                  key: 'glue' as const,
                  label: 'Bus Glue Comp',
                  min: 0,
                  max: 100,
                  step: 1,
                  unit: '%',
                },
                {
                  key: 'drive' as const,
                  label: 'Soft-Clip Drive',
                  min: 0,
                  max: 100,
                  step: 1,
                  unit: '%',
                },
                {
                  key: 'targetLufs' as const,
                  label: 'Target Loudness',
                  min: -14,
                  max: -6,
                  step: 0.1,
                  unit: 'LUFS',
                },
              ].map((ctrl) => {
                const val = masterParams[ctrl.key];
                return (
                  <div
                    key={ctrl.key}
                    className="rounded-md border border-slate-800 bg-[#0A0E17] p-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <label className="text-slate-300">{ctrl.label}</label>
                      <span className="font-mono text-[#3cff6e] tabular-nums">
                        {val > 0 && ctrl.unit === 'dB' ? `+${val.toFixed(1)}` : val.toFixed(ctrl.step === 1 ? 0 : 1)}{' '}
                        {ctrl.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={ctrl.min}
                      max={ctrl.max}
                      step={ctrl.step}
                      value={val}
                      onChange={(e) =>
                        onChangeMasterParams({
                          ...masterParams,
                          [ctrl.key]: Number(e.target.value),
                        })
                      }
                      className="mt-2 w-full accent-[#3cff6e]"
                    />
                  </div>
                );
              })}

              <div className="flex flex-col justify-between rounded-md border border-slate-800 bg-[#0A0E17] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Auto-Declutter DSP</span>
                  <span className="font-mono text-[#3cff6e] tabular-nums">
                    {masterParams.autoDeclutter ? `${telemetry.declutterDb.toFixed(1)} dB` : 'OFF'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChangeMasterParams({
                      ...masterParams,
                      autoDeclutter: !masterParams.autoDeclutter,
                    })
                  }
                  className={`mt-2 w-full rounded border py-1.5 text-xs font-semibold ${
                    masterParams.autoDeclutter
                      ? 'border-emerald-500/50 bg-emerald-950/30 text-[#3cff6e]'
                      : 'border-slate-700 bg-[#111827] text-slate-400'
                  }`}
                >
                  {masterParams.autoDeclutter ? 'Auto-Declutter Active' : 'Enable Auto-Declutter'}
                </button>
              </div>
            </div>
          </div>

          {/* Saved .vibe Checkpoints */}
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4 lg:col-span-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Session Checkpoints (.vibe)
              </h3>
              <p className="text-xs text-slate-400">
                Snapshot your mix balance and Master Chain settings before experimenting — recall or export anytime.
              </p>
            </div>

            <form onSubmit={handleCreateCheckpoint} className="space-y-2.5">
              <input
                type="text"
                value={checkpointName}
                onChange={(e) => setCheckpointName(e.target.value)}
                placeholder="Checkpoint name (e.g. Drop 1 Locked -8.4 LUFS)"
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                value={checkpointNote}
                onChange={(e) => setCheckpointNote(e.target.value)}
                placeholder="Optional producer note..."
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingCp}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>{savingCp ? 'Saving...' : 'Save Mix Checkpoint'}</span>
              </button>
            </form>

            {savedToast && (
              <div className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{savedToast}</span>
              </div>
            )}

            <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0A0E17] max-h-[340px] overflow-y-auto">
              {checkpoints.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No checkpoints saved yet.
                </div>
              ) : (
                checkpoints.map((cp) => (
                  <div key={cp.id} className="p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-100">
                          {cp.name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {cp.bpm} BPM · {cp.lufsShort} LUFS · {cp.vibeState.toUpperCase()} · {cp.masterParams.preset}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onChangeMasterParams({ ...cp.masterParams })}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2 py-1 text-[10px] font-medium text-emerald-300 hover:border-emerald-500/50"
                          title="Recall this checkpoint's Master Chain"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Recall</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportCheckpointJson(cp)}
                          className="rounded border border-slate-800 p-1 text-slate-400 hover:text-white"
                          title="Export .vibe JSON"
                          aria-label={`Export ${cp.name}`}
                        >
                          <Download className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteCheckpoint(cp.id)}
                          className="rounded border border-slate-800 p-1 text-slate-500 hover:text-red-400"
                          title="Delete checkpoint"
                          aria-label={`Delete ${cp.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">{cp.note}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
