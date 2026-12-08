import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Loader2,
  Mic,
  Pause,
  Play,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { EngineId, ScriptPolishMeta } from '../types.ts';
import {
  estimateVoiceoverCost,
  GEMINI_VOICE_PERSONAS,
  VOICEOVER_TIERS,
  type GeminiVoiceName,
  type VoiceoverTierId,
} from '../lib/voiceoverCatalog.ts';
import { synthesizeVoiceoverApi } from '../lib/api.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';

interface VoiceoverStudioSelectorProps {
  scriptText: string;
  engineId: EngineId;
  scriptPolish?: ScriptPolishMeta;
  selectedTier: VoiceoverTierId;
  selectedVoice: GeminiVoiceName;
  onTierChange: (tier: VoiceoverTierId) => void;
  onVoiceChange: (voice: GeminiVoiceName) => void;
  onStudioAudioReady?: (audioUrl: string | null, label: string) => void;
  compact?: boolean;
}

function base64ToWavBlobUrl(base64: string, mimeType = 'audio/wav'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export const VoiceoverStudioSelector: React.FC<VoiceoverStudioSelectorProps> = ({
  scriptText,
  engineId,
  scriptPolish,
  selectedTier,
  selectedVoice,
  onTierChange,
  onVoiceChange,
  onStudioAudioReady,
  compact = false,
}) => {
  const [styleDirection, setStyleDirection] = useState(
    scriptPolish?.voDeliveryStyle ?? ''
  );
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMeta, setAudioMeta] = useState<{
    model: string;
    voiceName: string;
    latencyMs: number;
    estimatedPaidUsd: number;
  } | null>(null);
  const [isPlayingSample, setIsPlayingSample] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const cacheRef = useRef<Map<string, { url: string; meta: NonNullable<typeof audioMeta> }>>(
    new Map()
  );

  useEffect(() => {
    if (scriptPolish?.voDeliveryStyle) {
      setStyleDirection(scriptPolish.voDeliveryStyle);
    }
  }, [scriptPolish?.voDeliveryStyle]);

  // Clean up object URLs on unmount
  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  const cacheKey = `${selectedTier}:${selectedVoice}:${styleDirection.trim()}:${scriptText.trim().slice(0, 160)}:${scriptText.length}`;

  // Sync cached audio if user switches back to an already-synthesized combo
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    setIsPlayingSample(false);
    setError(null);

    if (selectedTier === 'browser-free') {
      setAudioUrl(null);
      setAudioMeta(null);
      onStudioAudioReady?.(null, 'Browser Free Preview');
      return;
    }

    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setAudioUrl(cached.url);
      setAudioMeta(cached.meta);
      onStudioAudioReady?.(
        cached.url,
        `${cached.meta.model} (${cached.meta.voiceName})`
      );
    } else {
      setAudioUrl(null);
      setAudioMeta(null);
      onStudioAudioReady?.(null, 'Pending Studio VO Render');
    }
  }, [cacheKey, selectedTier, onStudioAudioReady]);

  const estimate = useMemo(
    () => estimateVoiceoverCost(scriptText, selectedTier),
    [scriptText, selectedTier]
  );

  const activeTier =
    VOICEOVER_TIERS.find((t) => t.id === selectedTier) ?? VOICEOVER_TIERS[0];

  const handleSynthesize = async () => {
    if (selectedTier === 'browser-free' || !scriptText.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await synthesizeVoiceoverApi({
        text: scriptText,
        tierId: selectedTier,
        voiceName: selectedVoice,
        styleDirection: styleDirection.trim() || undefined,
        engineId,
      });
      const url = base64ToWavBlobUrl(res.audioBase64, res.mimeType);
      const meta = {
        model: res.model,
        voiceName: res.voiceName,
        latencyMs: res.latencyMs,
        estimatedPaidUsd: res.estimatedPaidUsd,
      };
      cacheRef.current.set(cacheKey, { url, meta });
      setAudioUrl(url);
      setAudioMeta(meta);
      onStudioAudioReady?.(url, `${meta.model} (${meta.voiceName})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to synthesize voiceover.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleSamplePlayback = () => {
    if (selectedTier === 'browser-free') {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (isPlayingSample) {
        window.speechSynthesis.cancel();
        setIsPlayingSample(false);
      } else {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(scriptText);
        utter.rate = 1.05;
        utter.onend = () => setIsPlayingSample(false);
        utter.onerror = () => setIsPlayingSample(false);
        window.speechSynthesis.speak(utter);
        setIsPlayingSample(true);
      }
      return;
    }

    const el = audioElRef.current;
    if (!el || !audioUrl) return;
    if (isPlayingSample) {
      el.pause();
      setIsPlayingSample(false);
    } else {
      void el.play().then(() => setIsPlayingSample(true)).catch(() => setIsPlayingSample(false));
    }
  };

  const handleDownloadWav = () => {
    if (!audioUrl) return;
    const a = document.createElement('a');
    a.href = audioUrl;
    a.download = `zerorun-vo-${selectedVoice.toLowerCase()}-${selectedTier}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mic className="h-4 w-4 text-emerald-400 shrink-0" />
          <h3 className="text-sm font-semibold text-slate-100">
            Voiceover Quality & Cost Selector
          </h3>
        </div>
        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
          {estimate.wordCount} words · {estimate.charCount.toLocaleString()} chars · ~{estimate.estDurationSec}s
        </span>
      </div>

      {/* Free vs Paid Tier Selector */}
      <div className={`grid grid-cols-1 gap-2 ${compact ? '' : 'md:grid-cols-3'}`}>
        {VOICEOVER_TIERS.map((tier) => {
          const active = tier.id === selectedTier;
          const tierEst = estimateVoiceoverCost(scriptText, tier.id);
          return (
            <button
              key={tier.id}
              type="button"
              onClick={() => onTierChange(tier.id)}
              className={`rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                active
                  ? 'border-emerald-500/60 bg-[#0A0E17]'
                  : 'border-slate-800 bg-[#0A0E17]/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">{tier.label}</span>
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                    tier.billingGroup === 'free' ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {tier.pricePer1kCharsUsd === 0
                    ? '$0.00'
                    : tier.freeTierAvailable
                      ? `$0 / ~$${tierEst.tierPaidRefUsd.toFixed(4)}`
                      : `~$${tierEst.tierPaidRefUsd.toFixed(4)}`}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-400">{tier.billingBadge}</p>
              <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">{tier.audioQuality}</p>
            </button>
          );
        })}
      </div>

      {/* Voice Persona & Style Direction (for Studio Gemini TTS tiers) */}
      {selectedTier !== 'browser-free' && (
        <div className={`grid grid-cols-1 gap-3 ${compact ? '' : 'sm:grid-cols-2'}`}>
          <div>
            <label className="block text-[11px] font-medium text-slate-400">
              Studio Voice Persona
            </label>
            <select
              value={selectedVoice}
              onChange={(e) => onVoiceChange(e.target.value as GeminiVoiceName)}
              className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {GEMINI_VOICE_PERSONAS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} — {v.vibe}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                Director Delivery Style
              </label>
              <div className="flex items-center gap-1.5">
                {styleDirection.trim().length > 0 && (
                  <AiRewriteButton
                    compact
                    currentText={styleDirection}
                    fieldLabel="VO Delivery Direction"
                    context={`Engine: ${engineId}\nVoice Persona: ${selectedVoice}`}
                    engineId={engineId}
                    onApply={(text) => setStyleDirection(text)}
                  />
                )}
                <FieldIdeaButton
                  fieldType="vo_direction"
                  label="Generate Style"
                  currentValue={styleDirection}
                  context={`Engine: ${engineId}\nVoice Persona: ${selectedVoice}\nScript excerpt: ${scriptText.slice(0, 350)}`}
                  engineId={engineId}
                  onApply={(text) => setStyleDirection(text)}
                />
              </div>
            </div>
            <input
              type="text"
              value={styleDirection}
              onChange={(e) => setStyleDirection(e.target.value)}
              placeholder="e.g. Dark noir deadpan narrator, crisp pauses"
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Explicit Cost Breakdown Formula */}
      <div className="rounded-md border border-slate-800/90 bg-[#0A0E17] px-3 py-2.5 text-[11px] space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-slate-300">
            Formula ({activeTier.modelName}):{' '}
            <span className="font-mono text-emerald-400">{estimate.formulaText}</span>
          </span>
          <span className="font-mono text-slate-400 tabular-nums">
            30 videos/mo: ${estimate.monthly30VideosUsd.toFixed(2)}
          </span>
        </div>
        <p className="font-mono text-slate-500 tabular-nums">
          External Paid Benchmark (ElevenLabs Creator ~$0.18/1K chars): $
          {estimate.elevenLabsBenchmarkUsd.toFixed(4)} / video · $
          {(estimate.elevenLabsBenchmarkUsd * 30).toFixed(2)} / 30 videos
        </p>
      </div>

      {/* Render & Playback Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {selectedTier !== 'browser-free' && (
            <button
              type="button"
              disabled={generating || !scriptText.trim()}
              onClick={() => void handleSynthesize()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {generating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Synthesizing 24kHz WAV...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{audioUrl ? 'Regenerate Studio VO' : 'Generate Studio VO'}</span>
                </>
              )}
            </button>
          )}

          {(selectedTier === 'browser-free' || audioUrl) && (
            <button
              type="button"
              onClick={handleToggleSamplePlayback}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-100 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              {isPlayingSample ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-amber-400" />
                  <span>Pause VO</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-emerald-400" />
                  <span>
                    {selectedTier === 'browser-free' ? 'Preview Free Voice' : 'Play Studio WAV'}
                  </span>
                </>
              )}
            </button>
          )}

          {audioUrl && (
            <button
              type="button"
              onClick={handleDownloadWav}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download .wav</span>
            </button>
          )}
        </div>

        {audioMeta && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-400 tabular-nums">
            <Volume2 className="h-3.5 w-3.5" />
            <span>
              Ready · {audioMeta.voiceName} · {(audioMeta.latencyMs / 1000).toFixed(1)}s
            </span>
          </span>
        )}
      </div>

      {audioUrl && (
        <audio
          ref={audioElRef}
          src={audioUrl}
          onEnded={() => setIsPlayingSample(false)}
          onPause={() => setIsPlayingSample(false)}
          onPlay={() => setIsPlayingSample(true)}
          className="w-full h-8"
          controls
        />
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-950/30 p-2.5 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
