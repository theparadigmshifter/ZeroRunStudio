import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Film,
  Layers,
  Mic,
  Music,
  Sparkles,
  Upload,
} from 'lucide-react';

type MediaPillarId =
  | 'motion-graphics'
  | 'animation'
  | 'realistic-video'
  | 'music-sfx'
  | 'voiceover';

interface ModelOptionSpec {
  id: string;
  name: string;
  pillar: MediaPillarId;
  access: 'Open-Source (Local/GPU)' | 'Free Tier API' | 'Paid API';
  costPer45sUsd: number;
  costNotes: string;
  qualityScore: number; // out of 10
  speedLabel: string;
  bestFor: string;
  recommended?: boolean;
}

const PILLAR_TABS: Array<{ id: MediaPillarId; label: string; icon: React.ReactNode }> = [
  { id: 'motion-graphics', label: 'Motion Graphics', icon: <Layers className="h-3.5 w-3.5" /> },
  { id: 'animation', label: 'Animation', icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: 'realistic-video', label: 'Realistic Video', icon: <Film className="h-3.5 w-3.5" /> },
  { id: 'music-sfx', label: 'Music & SFX', icon: <Music className="h-3.5 w-3.5" /> },
  { id: 'voiceover', label: 'Voiceover (VO)', icon: <Mic className="h-3.5 w-3.5" /> },
];

const MODEL_CATALOG: ModelOptionSpec[] = [
  // Motion Graphics
  {
    id: 'remotion-ffmpeg',
    name: 'Remotion (React→MP4) + FFmpeg',
    pillar: 'motion-graphics',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 local / ~$0.01 serverless Lambda',
    qualityScore: 8.6,
    speedLabel: '12–25s render',
    bestFor: 'Fastest way to replace slides today: kinetic captions, HUD overlays, comic panels, charts & brand templates',
    recommended: true,
  },
  {
    id: 'motion-canvas',
    name: 'Motion Canvas (TypeScript)',
    pillar: 'motion-graphics',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 MIT open-source',
    qualityScore: 8.8,
    speedLabel: '15–30s render',
    bestFor: 'Procedural tech explainers, animated architecture diagrams & code walkthroughs',
  },
  {
    id: 'manim-ce',
    name: 'Manim Community + FFmpeg',
    pillar: 'motion-graphics',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 MIT open-source',
    qualityScore: 8.4,
    speedLabel: '20–40s render',
    bestFor: 'Data visuals, math/finance breakdown shorts, animated comparison curves',
  },
  {
    id: 'ffmpeg-pure',
    name: 'FFmpeg Direct (xfade + ASS + LUT)',
    pillar: 'motion-graphics',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 native CLI (GitHub Actions ready)',
    qualityScore: 7.4,
    speedLabel: '4–8s render',
    bestFor: 'Ultra-fast zero-cost GitHub Actions cron stitching, Ken Burns zoompan & subtitle burn-in',
  },

  // Animation
  {
    id: 'wan-2-2-oss',
    name: 'Wan 2.1 / Wan 2.2 (14B · Apache 2.0)',
    pillar: 'animation',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.14,
    costNotes: '$0 local 24GB GPU · ~$0.14 on RunPod/Modal (4 hero clips)',
    qualityScore: 8.9,
    speedLabel: '~45s / 5s clip',
    bestFor: 'Top open-source stylized anime/noir & comic panel motion (I2V from generated keyframes)',
    recommended: true,
  },
  {
    id: 'cogvideox-animatediff',
    name: 'CogVideoX-5B / Flux + AnimateDiff',
    pillar: 'animation',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.09,
    costNotes: '$0 local 16GB GPU · ~$0.09 serverless GPU',
    qualityScore: 7.9,
    speedLabel: '~25s / clip',
    bestFor: 'Vintage halftone comic loops, LoRA-locked character consistency & stylized loops',
  },
  {
    id: 'kling-2-api',
    name: 'Kling 2.0 / Hailuo MiniMax (API)',
    pillar: 'animation',
    access: 'Paid API',
    costPer45sUsd: 1.4,
    costNotes: '~$0.28–$0.35 per 5s 1080p clip (4–5 clips)',
    qualityScore: 9.3,
    speedLabel: '~60s / clip',
    bestFor: 'Fluid anime/stylized action beats & expressive character animation without GPU ops',
  },
  {
    id: 'veo-3-1-fast-anim',
    name: 'Google Veo 3.1 Fast (Stylized + Audio)',
    pillar: 'animation',
    access: 'Paid API',
    costPer45sUsd: 1.8,
    costNotes: '~$0.15/sec Fast tier (12s hero beats + Remotion)',
    qualityScore: 9.5,
    speedLabel: '~35s / clip',
    bestFor: 'Native Gemini SDK integration, cyberpunk/noir stylization with baked-in ambient SFX',
  },

  // Realistic Video
  {
    id: 'ltx-video-oss',
    name: 'LTX-Video / LTX-2 (Open-Source Real-Time)',
    pillar: 'realistic-video',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.07,
    costNotes: '$0 local GPU · ~$0.07 serverless GPU for 4 B-roll cuts',
    qualityScore: 8.1,
    speedLabel: '4–10s / 5s clip',
    bestFor: 'Fastest open-source photorealistic B-roll generator for rapid trend-jacking shorts',
    recommended: true,
  },
  {
    id: 'hunyuan-video-oss',
    name: 'HunyuanVideo (13B · Open-Source)',
    pillar: 'realistic-video',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.18,
    costNotes: '~$0.18 serverless H100/A100 for 4 hero cuts',
    qualityScore: 8.8,
    speedLabel: '~50s / clip',
    bestFor: 'Cinematic realistic lighting & moody B-roll under open-weights licensing',
  },
  {
    id: 'veo-3-1-fast-real',
    name: 'Google Veo 3.1 Fast / Standard',
    pillar: 'realistic-video',
    access: 'Paid API',
    costPer45sUsd: 2.1,
    costNotes: 'Fast ~$0.15/s · Standard ~$0.35/s (14s hero beats)',
    qualityScore: 9.7,
    speedLabel: '30–60s / clip',
    bestFor: 'Best photorealistic physics, lip-sync & native diegetic audio directly in @google/genai',
  },
  {
    id: 'runway-gen4',
    name: 'Runway Gen-4 Turbo (I2V Reference)',
    pillar: 'realistic-video',
    access: 'Paid API',
    costPer45sUsd: 1.6,
    costNotes: '~$0.25–$0.40 per 5s clip',
    qualityScore: 9.2,
    speedLabel: '~30s / clip',
    bestFor: 'Consistent scene/subject locking across sequential realistic camera angles',
  },

  // Music & SFX
  {
    id: 'lyria-2-realtime',
    name: 'Google Lyria 2 / Lyria RealTime',
    pillar: 'music-sfx',
    access: 'Paid API',
    costPer45sUsd: 0.06,
    costNotes: '~$0.06 per 30–60s custom instrumental stem',
    qualityScore: 9.4,
    speedLabel: 'Real-time / ~10s',
    bestFor: 'Native Gemini SDK scoring: noir synth, lo-fi tension, risers tailored to script tempo',
    recommended: true,
  },
  {
    id: 'ace-step-musicgen',
    name: 'ACE-Step / Meta MusicGen (Open-Source)',
    pillar: 'music-sfx',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 local · ~$0.01 serverless GPU',
    qualityScore: 8.5,
    speedLabel: '6–12s / 60s track',
    bestFor: 'Royalty-free infinite instrumental loops & genre-matched background scores at $0 marginal cost',
  },
  {
    id: 'stable-audio-audioldm',
    name: 'Stable Audio Open + AudioLDM 2 (SFX)',
    pillar: 'music-sfx',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 open-weights',
    qualityScore: 8.2,
    speedLabel: '3–6s / SFX',
    bestFor: '2-second pattern-interrupt SFX: whooshes, camera shutters, glitch hits, vinyl crackle',
  },
  {
    id: 'suno-udio',
    name: 'Suno / Udio (Commercial Plan)',
    pillar: 'music-sfx',
    access: 'Paid API',
    costPer45sUsd: 0.05,
    costNotes: '$10/mo Pro (~500 tracks ≈ $0.02–$0.05/track)',
    qualityScore: 9.5,
    speedLabel: '~15s / track',
    bestFor: 'Full vocal jingles, parody tracks & ultra-catchy sonic branding beds',
  },

  // Voiceover
  {
    id: 'kokoro-82m',
    name: 'Kokoro-82M (Apache 2.0 Local TTS)',
    pillar: 'voiceover',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 local CPU/GPU (runs faster than real-time)',
    qualityScore: 8.9,
    speedLabel: '<2s / 45s script',
    bestFor: 'Best $0 open-source narrator in existence — replaces robotic TTS with broadcast clarity',
    recommended: true,
  },
  {
    id: 'chatterbox-f5',
    name: 'Chatterbox (Resemble) / F5-TTS (Open-Source)',
    pillar: 'voiceover',
    access: 'Open-Source (Local/GPU)',
    costPer45sUsd: 0.0,
    costNotes: '$0 MIT/Apache · supports emotion exaggeration & voice cloning',
    qualityScore: 9.0,
    speedLabel: '4–8s / 45s script',
    bestFor: 'Consistent custom studio host voice cloning with expressive comedic delivery',
  },
  {
    id: 'gemini-flash-tts',
    name: 'Gemini 2.5 Flash / Flash Lite TTS (Already Wired)',
    pillar: 'voiceover',
    access: 'Free Tier API',
    costPer45sUsd: 0.01,
    costNotes: '$0 Free Tier · ~$0.01 paid equivalent per short',
    qualityScore: 9.1,
    speedLabel: '3–5s / script',
    bestFor: 'Already live in Playback Suite — supports director style cues ("dry deadpan", "noir whisper")',
  },
  {
    id: 'elevenlabs-flash',
    name: 'ElevenLabs Flash v2.5 / Multilingual v2',
    pillar: 'voiceover',
    access: 'Paid API',
    costPer45sUsd: 0.14,
    costNotes: '~$0.10–$0.18 per 750-char 45s narration',
    qualityScore: 9.8,
    speedLabel: '1–2s streaming',
    bestFor: 'Flagship broadcast narration once channel ad/affiliate revenue crosses $500/mo',
  },
];

interface StackPreset {
  id: 'zero-fast' | 'hybrid-sweetspot' | 'cinema-flagship';
  label: string;
  tagline: string;
  timeToBuild: string;
  visualId: string;
  voId: string;
  musicId: string;
}

const STACK_PRESETS: StackPreset[] = [
  {
    id: 'zero-fast',
    label: '$0 Fastest Live Chain',
    tagline: 'Ship real MP4s in 48 hours using Remotion + Kokoro/Gemini TTS + ACE-Step',
    timeToBuild: '1–2 days',
    visualId: 'remotion-ffmpeg',
    voId: 'kokoro-82m',
    musicId: 'ace-step-musicgen',
  },
  {
    id: 'hybrid-sweetspot',
    label: 'Hybrid AI Sweet Spot',
    tagline: 'Remotion motion graphics + 3–4 Wan 2.2 / LTX-Video hero clips + Lyria bed',
    timeToBuild: '4–6 days',
    visualId: 'wan-2-2-oss',
    voId: 'gemini-flash-tts',
    musicId: 'lyria-2-realtime',
  },
  {
    id: 'cinema-flagship',
    label: 'Flagship Cinema Stack',
    tagline: 'Veo 3.1 Fast hero scenes + ElevenLabs narration + Lyria 2 adaptive score',
    timeToBuild: '1–2 weeks',
    visualId: 'veo-3-1-fast-real',
    voId: 'elevenlabs-flash',
    musicId: 'lyria-2-realtime',
  },
];

const CHAIN_STAGES = [
  {
    step: '01 · Idea & Script',
    status: 'Live Now',
    statusColor: 'text-emerald-400',
    detail: 'Scout + Writers Room + Critic >=8/10 + Beat JSON',
  },
  {
    step: '02 · Media Gen',
    status: 'Next Sprint',
    statusColor: 'text-amber-400',
    detail: 'Remotion visuals + AI B-roll + VO + Lyria/ACE-Step music',
  },
  {
    step: '03 · MP4 Render',
    status: 'Next Sprint',
    statusColor: 'text-amber-400',
    detail: 'FFmpeg/Remotion worker (-14 LUFS ducking + burned captions)',
  },
  {
    step: '04 · Approval Gate',
    status: 'Live UI',
    statusColor: 'text-emerald-400',
    detail: 'Play real MP4 in Playback Suite -> Approve & Lock',
  },
  {
    step: '05 · Auto-Upload',
    status: 'API Ready',
    statusColor: 'text-sky-400',
    detail: 'YT Shorts v3 + pinned link · TikTok · Meta Reels',
  },
];

export const VideoChainBlueprint: React.FC<{
  blendedRpmUsd?: number;
}> = ({ blendedRpmUsd = 2.4 }) => {
  const [expanded, setExpanded] = useState(false);
  const [activePillar, setActivePillar] = useState<MediaPillarId>('motion-graphics');
  const [durationMultiplier, setDurationMultiplier] = useState<number>(1); // 0.67=30s, 1=45s, 2.5=2-3min
  const [videosPerMonth, setVideosPerMonth] = useState<number>(30);

  const [selectedVisualId, setSelectedVisualId] = useState<string>('remotion-ffmpeg');
  const [selectedVoId, setSelectedVoId] = useState<string>('kokoro-82m');
  const [selectedMusicId, setSelectedMusicId] = useState<string>('ace-step-musicgen');

  const visualOptions = useMemo(
    () =>
      MODEL_CATALOG.filter(
        (m) =>
          m.pillar === 'motion-graphics' ||
          m.pillar === 'animation' ||
          m.pillar === 'realistic-video'
      ),
    []
  );
  const voOptions = useMemo(() => MODEL_CATALOG.filter((m) => m.pillar === 'voiceover'), []);
  const musicOptions = useMemo(() => MODEL_CATALOG.filter((m) => m.pillar === 'music-sfx'), []);

  const selectedVisual =
    visualOptions.find((m) => m.id === selectedVisualId) ?? visualOptions[0];
  const selectedVo = voOptions.find((m) => m.id === selectedVoId) ?? voOptions[0];
  const selectedMusic =
    musicOptions.find((m) => m.id === selectedMusicId) ?? musicOptions[0];

  const calc = useMemo(() => {
    const visualCost = selectedVisual.costPer45sUsd * durationMultiplier;
    const voCost = selectedVo.costPer45sUsd * durationMultiplier;
    const musicCost = selectedMusic.costPer45sUsd * Math.min(1.5, durationMultiplier);
    // Gemini Free Tier scripting + $0 local / ~$0.01 Remotion render overhead
    const renderOverhead = selectedVisual.id === 'remotion-ffmpeg' ? 0 : 0.01;
    const perVideoUsd = visualCost + voCost + musicCost + renderOverhead;
    const monthlyUsd = perVideoUsd * videosPerMonth;
    const avgQuality = Number(
      (
        selectedVisual.qualityScore * 0.5 +
        selectedVo.qualityScore * 0.3 +
        selectedMusic.qualityScore * 0.2
      ).toFixed(1)
    );
    const rpm = Math.max(0.5, blendedRpmUsd);
    const breakEvenViewsPerVideo =
      perVideoUsd <= 0 ? 0 : Math.ceil((perVideoUsd / rpm) * 1000);
    return {
      perVideoUsd,
      monthlyUsd,
      avgQuality,
      breakEvenViewsPerVideo,
    };
  }, [selectedVisual, selectedVo, selectedMusic, durationMultiplier, videosPerMonth, blendedRpmUsd]);

  const applyPreset = (preset: StackPreset) => {
    setSelectedVisualId(preset.visualId);
    setSelectedVoId(preset.voId);
    setSelectedMusicId(preset.musicId);
  };

  const pillarModels = useMemo(
    () => MODEL_CATALOG.filter((m) => m.pillar === activePillar),
    [activePillar]
  );

  return (
    <section className="rounded-lg border border-emerald-500/40 bg-[#111827] overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-emerald-950/20 px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
            <Clapperboard className="h-4 w-4 shrink-0" />
            <span>TOP PRIORITY · VIDEO INSTEAD OF SLIDES ARCHITECTURE</span>
          </div>
          <h2 className="mt-1 text-base font-bold text-slate-100">
            Idea → Real Video Render → Approval → Upload Chain & Cost-vs-Quality Blueprint
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Fastest path to working end-to-end MP4 production, comparing open-source tools and API models across Motion Graphics, Animation, Realistic Video, Music & VO.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Collapse Blueprint</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Expand Blueprint</span>
            </>
          )}
        </button>
      </div>

      {expanded && (
        <div className="p-5 space-y-6">
          {/* 1. End-to-End 5-Stage Pipeline Strip */}
          <div>
            <p className="mb-2.5 text-xs font-semibold text-slate-300">
              End-to-End Automation Chain (Fastest Path to Working MP4s)
            </p>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
              {CHAIN_STAGES.map((stage, idx) => (
                <div
                  key={stage.step}
                  className="relative rounded-md border border-slate-800 bg-[#0A0E17] p-3"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[11px] font-semibold text-slate-200">
                      {stage.step}
                    </span>
                    <span className={`font-mono text-[10px] ${stage.statusColor}`}>
                      {stage.status}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                    {stage.detail}
                  </p>
                  {idx < CHAIN_STAGES.length - 1 && (
                    <ArrowRight className="hidden md:block absolute -right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-600 z-10" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 2. Fastest 3-Sprint Implementation Plan */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="rounded-md border border-emerald-500/30 bg-[#0A0E17] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] font-semibold text-emerald-400">
                  Sprint 1 · Ship in 48h
                </span>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                  $0.00 / vid
                </span>
              </div>
              <p className="mt-1.5 text-xs font-semibold text-slate-100">
                Remotion + FFmpeg Motion-Graphics MP4s
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Zero external video API wait or billing. Render React motion-graphics templates (kinetic word captions, animated comic frames, HUD callouts) + Kokoro-82M / Gemini Flash TTS + ACE-Step music bed → Approve in Playback Suite → YouTube Data API v3 upload.
              </p>
            </div>

            <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] font-semibold text-amber-400">
                  Sprint 2 · Week 1 Upgrade
                </span>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                  ~$0.15–$0.35 / vid
                </span>
              </div>
              <p className="mt-1.5 text-xs font-semibold text-slate-100">
                Hybrid AI Video B-Roll (Wan 2.2 / LTX-Video)
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Keep Remotion as the fast compositor, but generate 3–4 hero 5-second video cuts on serverless GPU (RunPod/Modal running open-source Wan 2.2 for animation or LTX-Video for realistic B-roll) plus Lyria 2 score. Massive retention jump at pennies per video.
              </p>
            </div>

            <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] font-semibold text-sky-400">
                  Sprint 3 · Post-Revenue
                </span>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                  ~$1.50–$2.80 / vid
                </span>
              </div>
              <p className="mt-1.5 text-xs font-semibold text-slate-100">
                Veo 3.1 + ElevenLabs + Multi-Platform Auto-Post
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Fund Veo 3.1 Fast/Standard hero scenes and ElevenLabs narration strictly from realized revenue (30% Growth Pool), pushing approved MP4s simultaneously to YouTube Shorts, TikTok Content API, and Meta Reels.
              </p>
            </div>
          </div>

          {/* 3. Interactive Cost vs. Quality Calculator */}
          <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-semibold text-slate-100">
                  Interactive Cost vs. Quality Stack Calculator
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {STACK_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selectedVisualId === preset.visualId &&
                      selectedVoId === preset.voId &&
                      selectedMusicId === preset.musicId
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500'
                    }`}
                    title={preset.tagline}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Selectors Grid */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
              <div className="md:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Video / Animation / Motion Engine
                </label>
                <select
                  value={selectedVisualId}
                  onChange={(e) => setSelectedVisualId(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {visualOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (${m.costPer45sUsd.toFixed(2)} · {m.qualityScore}/10)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Voiceover Model
                </label>
                <select
                  value={selectedVoId}
                  onChange={(e) => setSelectedVoId(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {voOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (${m.costPer45sUsd.toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Music & SFX Model
                </label>
                <select
                  value={selectedMusicId}
                  onChange={(e) => setSelectedMusicId(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {musicOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (${m.costPer45sUsd.toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Length</label>
                  <select
                    value={durationMultiplier}
                    onChange={(e) => setDurationMultiplier(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-700 bg-[#111827] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value={0.67}>30s Short</option>
                    <option value={1}>45s Short</option>
                    <option value={1.35}>60s Short</option>
                    <option value={2.6}>2.5m Video</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Vol / Mo</label>
                  <select
                    value={videosPerMonth}
                    onChange={(e) => setVideosPerMonth(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-700 bg-[#111827] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value={15}>15 / mo</option>
                    <option value={30}>30 / mo</option>
                    <option value={60}>60 / mo</option>
                    <option value={90}>90 / mo</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Live Cost vs Quality Readout */}
            <div className="grid grid-cols-2 gap-3 border-t border-slate-800 pt-3.5 sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-slate-400">Est. Cost / Video</p>
                <p className="mt-0.5 font-mono text-lg font-semibold text-emerald-400 tabular-nums">
                  ${calc.perVideoUsd.toFixed(2)}
                </p>
                <p className="text-[11px] text-slate-500">Scripting $0 Free Tier</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">
                  Monthly Total ({videosPerMonth} vids)
                </p>
                <p className="mt-0.5 font-mono text-lg font-semibold text-slate-100 tabular-nums">
                  ${calc.monthlyUsd.toFixed(2)}
                </p>
                <p className="text-[11px] text-slate-500">Marginal media spend</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Composite Quality</p>
                <p className="mt-0.5 font-mono text-lg font-semibold text-amber-400 tabular-nums">
                  {calc.avgQuality}/10
                </p>
                <p className="text-[11px] text-slate-500">Visual 50% · VO 30% · Music 20%</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">
                  Break-Even Views (@ ${blendedRpmUsd.toFixed(2)} RPM)
                </p>
                <p className="mt-0.5 font-mono text-lg font-semibold text-sky-400 tabular-nums">
                  {calc.breakEvenViewsPerVideo === 0
                    ? '0 views ($0)'
                    : `${calc.breakEvenViewsPerVideo.toLocaleString()} views`}
                </p>
                <p className="text-[11px] text-slate-500">Per video to cover cost</p>
              </div>
            </div>
          </div>

          {/* 4. 5-Pillar Model & Open-Source Tool Comparison Matrix */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-200">
                Model & Open-Source Tool Matrix (All 5 Production Pillars)
              </p>
              <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-800 bg-[#0A0E17] p-1">
                {PILLAR_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActivePillar(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activePillar === tab.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-md border border-slate-800 bg-[#0A0E17]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] text-slate-400">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Model / Tool</th>
                    <th className="px-3.5 py-2.5 font-medium">Access</th>
                    <th className="px-3.5 py-2.5 font-medium">Cost / 45s Short</th>
                    <th className="px-3.5 py-2.5 font-medium">Quality</th>
                    <th className="px-3.5 py-2.5 font-medium">Speed</th>
                    <th className="px-3.5 py-2.5 font-medium">Best Role in ZeroRun</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {pillarModels.map((model) => (
                    <tr key={model.id} className="hover:bg-slate-800/20">
                      <td className="px-3.5 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{model.name}</span>
                          {model.recommended && (
                            <span className="font-mono text-[10px] text-emerald-400">
                              · Top Pick
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-300 whitespace-nowrap">
                        {model.access}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-200 tabular-nums">
                        <div>${model.costPer45sUsd.toFixed(2)}</div>
                        <div className="text-[10px] text-slate-500">{model.costNotes}</div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-amber-400 tabular-nums whitespace-nowrap">
                        {model.qualityScore}/10
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-400 whitespace-nowrap">
                        {model.speedLabel}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-300 leading-relaxed min-w-[240px]">
                        {model.bestFor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>
                  Approval & Upload rails: Render MP4 → Playback Suite Approval Gate → YouTube Data API v3, TikTok Content API & Meta Reels via Social Gates.
                </span>
              </div>
              <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                <Upload className="h-3 w-3" />
                <span>Kill-Switch enforced pre-upload</span>
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
