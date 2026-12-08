import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  Loader2,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  ShieldAlert,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { EngineId, ScriptPolishMeta } from '../types.ts';
import {
  estimateVoiceoverCost,
  GEMINI_VOICE_PERSONAS,
  VOICEOVER_TIERS,
  type GeminiVoiceName,
  type VoiceoverTierId,
} from '../lib/voiceoverCatalog.ts';
import {
  masterVoiceoverAudioApi,
  synthesizeVoiceoverApi,
  type LoudnessMetrics,
} from '../lib/api.ts';
import {
  checkTakeWavBase64,
  type TakeQc,
} from '../lib/narratecue/audioQc.ts';
import {
  applyPronunciations,
  loadPronunciations,
  pronunciationsIn,
  savePronunciations,
  type Pronunciation,
} from '../lib/narratecue/pronunciation.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';
import { useProcessEta } from '../lib/processEta.ts';

interface VoiceoverStudioSelectorProps {
  scriptText: string;
  engineId: EngineId;
  scriptPolish?: ScriptPolishMeta;
  selectedTier: VoiceoverTierId;
  selectedVoice: GeminiVoiceName;
  onTierChange: (tier: VoiceoverTierId) => void;
  onVoiceChange: (voice: GeminiVoiceName) => void;
  onStudioAudioReady?: (
    audioUrl: string | null,
    label: string,
    wavBase64?: string | null
  ) => void;
  compact?: boolean;
}

interface CachedAudioEntry {
  url: string;
  wavBase64: string;
  meta: {
    model: string;
    voiceName: string;
    latencyMs: number;
    estimatedPaidUsd: number;
    mastered?: boolean;
    musicBedApplied?: boolean;
    loudness?: LoudnessMetrics;
    trimmedMs?: number;
  };
  qc: TakeQc | null;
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
  const [mastering, setMastering] = useState(false);
  const synthEta = useProcessEta(generating, 7000);
  const masterEta = useProcessEta(mastering, 4500);
  const [addMusicBed, setAddMusicBed] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMeta, setAudioMeta] = useState<CachedAudioEntry['meta'] | null>(null);
  const [audioQc, setAudioQc] = useState<TakeQc | null>(null);
  const [isPlayingSample, setIsPlayingSample] = useState(false);

  // Pronunciation dictionary state (non-destructive: transforms TTS speech only)
  const [pronunciations, setPronunciations] = useState<Pronunciation[]>(() =>
    loadPronunciations()
  );
  const [showPronDrawer, setShowPronDrawer] = useState(false);
  const [newWord, setNewWord] = useState('');
  const [newSayAs, setNewSayAs] = useState('');

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const cacheRef = useRef<Map<string, CachedAudioEntry>>(new Map());

  useEffect(() => {
    if (scriptPolish?.voDeliveryStyle) {
      setStyleDirection(scriptPolish.voDeliveryStyle);
    }
  }, [scriptPolish?.voDeliveryStyle]);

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

  const matchedPronunciations = useMemo(
    () => pronunciationsIn(scriptText, pronunciations),
    [scriptText, pronunciations]
  );

  const spokenText = useMemo(
    () => applyPronunciations(scriptText, pronunciations),
    [scriptText, pronunciations]
  );

  const cacheKey = `${selectedTier}:${selectedVoice}:${styleDirection.trim()}:${spokenText.trim().slice(0, 160)}:${spokenText.length}`;

  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    setIsPlayingSample(false);
    setError(null);

    if (selectedTier === 'browser-free') {
      setAudioUrl(null);
      setAudioBase64(null);
      setAudioMeta(null);
      setAudioQc(null);
      onStudioAudioReady?.(null, 'Browser Free Preview', null);
      return;
    }

    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setAudioUrl(cached.url);
      setAudioBase64(cached.wavBase64);
      setAudioMeta(cached.meta);
      setAudioQc(cached.qc);
      onStudioAudioReady?.(
        cached.url,
        `${cached.meta.mastered ? 'Mastered -14 LUFS · ' : ''}${cached.meta.voiceName}`,
        cached.wavBase64
      );
    } else {
      setAudioUrl(null);
      setAudioBase64(null);
      setAudioMeta(null);
      setAudioQc(null);
      onStudioAudioReady?.(null, 'Pending Studio VO Render', null);
    }
  }, [cacheKey, selectedTier, onStudioAudioReady]);

  const estimate = useMemo(
    () => estimateVoiceoverCost(scriptText, selectedTier),
    [scriptText, selectedTier]
  );

  const activeTier =
    VOICEOVER_TIERS.find((t) => t.id === selectedTier) ?? VOICEOVER_TIERS[0];

  const handleAddPronunciation = (e: React.FormEvent) => {
    e.preventDefault();
    const w = newWord.trim();
    const s = newSayAs.trim();
    if (!w || !s) return;
    const next = [
      ...pronunciations.filter((p) => p.word.toLowerCase() !== w.toLowerCase()),
      { word: w, sayAs: s },
    ];
    setPronunciations(next);
    savePronunciations(next);
    setNewWord('');
    setNewSayAs('');
  };

  const handleRemovePronunciation = (word: string) => {
    const next = pronunciations.filter(
      (p) => p.word.toLowerCase() !== word.toLowerCase()
    );
    setPronunciations(next);
    savePronunciations(next);
  };

  const handleSynthesize = async () => {
    if (selectedTier === 'browser-free' || !spokenText.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await synthesizeVoiceoverApi({
        text: spokenText,
        tierId: selectedTier,
        voiceName: selectedVoice,
        styleDirection: styleDirection.trim() || undefined,
        engineId,
      });
      const url = base64ToWavBlobUrl(res.audioBase64, res.mimeType);
      const qc = checkTakeWavBase64(res.audioBase64);
      const meta: CachedAudioEntry['meta'] = {
        model: res.model,
        voiceName: res.voiceName,
        latencyMs: res.latencyMs,
        estimatedPaidUsd: res.estimatedPaidUsd,
        mastered: false,
      };
      const prev = cacheRef.current.get(cacheKey);
      if (prev) URL.revokeObjectURL(prev.url);
      cacheRef.current.set(cacheKey, { url, wavBase64: res.audioBase64, meta, qc });
      setAudioUrl(url);
      setAudioBase64(res.audioBase64);
      setAudioMeta(meta);
      setAudioQc(qc);
      onStudioAudioReady?.(url, `${meta.model} (${meta.voiceName})`, res.audioBase64);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to synthesize voiceover.');
    } finally {
      setGenerating(false);
    }
  };

  const handleBroadcastMaster = async () => {
    if (!audioBase64 || mastering) return;
    setMastering(true);
    setError(null);
    try {
      const res = await masterVoiceoverAudioApi({
        wavBase64: audioBase64,
        trim: true,
        addMusicBed,
        targetLufs: -14,
      });
      const url = base64ToWavBlobUrl(res.audioBase64, res.mimeType);
      const nextMeta: CachedAudioEntry['meta'] = {
        model: audioMeta?.model ?? activeTier.modelName,
        voiceName: audioMeta?.voiceName ?? selectedVoice,
        latencyMs: audioMeta?.latencyMs ?? 0,
        estimatedPaidUsd: audioMeta?.estimatedPaidUsd ?? 0,
        mastered: true,
        musicBedApplied: res.musicBedApplied,
        loudness: res.afterLoudness,
        trimmedMs: res.trimmedInMs + res.trimmedOutMs,
      };
      const nextQc = res.qc ?? checkTakeWavBase64(res.audioBase64);
      const prev = cacheRef.current.get(cacheKey);
      if (prev) URL.revokeObjectURL(prev.url);
      cacheRef.current.set(cacheKey, {
        url,
        wavBase64: res.audioBase64,
        meta: nextMeta,
        qc: nextQc,
      });
      setAudioUrl(url);
      setAudioBase64(res.audioBase64);
      setAudioMeta(nextMeta);
      setAudioQc(nextQc);
      onStudioAudioReady?.(
        url,
        `Mastered ${res.afterLoudness.lufs} LUFS · ${nextMeta.voiceName}`,
        res.audioBase64
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broadcast mastering failed.');
    } finally {
      setMastering(false);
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
        const utter = new SpeechSynthesisUtterance(spokenText);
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
    const suffix = audioMeta?.mastered ? 'mastered-14lufs' : selectedTier;
    a.download = `zerorun-vo-${selectedVoice.toLowerCase()}-${suffix}.wav`;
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
            Voiceover Studio &amp; Broadcast Mastering
          </h3>
        </div>
        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
          {estimate.wordCount} words · ~{estimate.estDurationSec}s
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

      {/* Voice Persona & Style Direction */}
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

      {/* Non-Destructive Pronunciation Dictionary */}
      <div className="rounded-md border border-slate-800 bg-[#0A0E17]">
        <button
          type="button"
          onClick={() => setShowPronDrawer((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-slate-300 hover:text-white"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <BookOpen className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span>Pronunciation Dictionary</span>
          </span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {matchedPronunciations.length > 0
              ? `${matchedPronunciations.length} active in script · ${pronunciations.length} saved`
              : `${pronunciations.length} saved`}
          </span>
        </button>

        {showPronDrawer && (
          <div className="border-t border-slate-800 px-3 py-2.5 space-y-2.5">
            <p className="text-[11px] text-slate-400">
              Guides how TTS speaks brand names or acronyms without modifying written scripts or captions.
            </p>
            <form onSubmit={handleAddPronunciation} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                placeholder="Written word (e.g. GTA6)"
                className="sm:col-span-5 rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                value={newSayAs}
                onChange={(e) => setNewSayAs(e.target.value)}
                placeholder="Say as (e.g. G T A six)"
                className="sm:col-span-5 rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newWord.trim() || !newSayAs.trim()}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded bg-cyan-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>

            {pronunciations.length > 0 && (
              <div className="max-h-28 overflow-y-auto divide-y divide-slate-800/80 rounded border border-slate-800/80 bg-[#111827]/70">
                {pronunciations.map((rule) => {
                  const isActive = matchedPronunciations.some(
                    (m) => m.word.toLowerCase() === rule.word.toLowerCase()
                  );
                  return (
                    <div
                      key={rule.word}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0 truncate font-mono">
                        <span className={isActive ? 'text-emerald-300 font-semibold' : 'text-slate-200'}>
                          {rule.word}
                        </span>
                        <span className="mx-1.5 text-slate-500">→</span>
                        <span className="text-slate-300">{rule.sayAs}</span>
                        {isActive && (
                          <span className="ml-2 text-[10px] text-emerald-400">[in script]</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePronunciation(rule.word)}
                        aria-label={`Remove ${rule.word}`}
                        className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-red-300 shrink-0"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Explicit Cost Breakdown Formula */}
      <div className="rounded-md border border-slate-800/90 bg-[#0A0E17] px-3 py-2 text-[11px] space-y-1">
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
          ElevenLabs Benchmark: ${estimate.elevenLabsBenchmarkUsd.toFixed(4)} / video · $
          {(estimate.elevenLabsBenchmarkUsd * 30).toFixed(2)} / 30 videos
        </p>
      </div>

      {/* Render & Playback Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {selectedTier !== 'browser-free' && (
            <button
              type="button"
              disabled={generating || mastering || !scriptText.trim()}
              onClick={() => void handleSynthesize()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {generating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="tabular-nums">Synthesizing · {synthEta.compactEta}</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{audioUrl ? 'Regenerate VO' : 'Generate Studio VO'}</span>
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
                    {selectedTier === 'browser-free' ? 'Preview Free Voice' : 'Play WAV'}
                  </span>
                </>
              )}
            </button>
          )}

          {audioUrl && (
            <button
              type="button"
              onClick={handleDownloadWav}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>.wav</span>
            </button>
          )}
        </div>

        {audioMeta && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-400 tabular-nums">
            <Volume2 className="h-3.5 w-3.5" />
            <span>
              {audioMeta.mastered ? 'Mastered' : 'Raw'} · {audioMeta.voiceName}
            </span>
          </span>
        )}
      </div>

      {/* Broadcast Mastering (-14 LUFS) & Automated Audio QC Panel */}
      {audioUrl && audioBase64 && (
        <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-200">
                Broadcast Master (-14 LUFS) &amp; Audio QC
              </span>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={addMusicBed}
                onChange={(e) => setAddMusicBed(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <Music className="h-3 w-3 text-slate-400" />
              <span>Ducked Ambient Bed</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={mastering || generating}
              onClick={() => void handleBroadcastMaster()}
              className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {mastering ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="tabular-nums">Mastering -14 LUFS · {masterEta.compactEta}</span>
                </>
              ) : (
                <>
                  <Sliders className="h-3.5 w-3.5" />
                  <span>
                    {audioMeta?.mastered
                      ? 'Re-Master (-14 LUFS)'
                      : 'Master to -14 LUFS (FFmpeg)'}
                  </span>
                </>
              )}
            </button>

            {audioQc && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-slate-400">
                  Peak <strong className="text-slate-200">{audioQc.peakDb} dB</strong>
                </span>
                <span className="text-slate-400">
                  RMS <strong className="text-slate-200">{audioQc.speechDb} dB</strong>
                </span>
                {audioMeta?.loudness && (
                  <span className="text-emerald-400">
                    {audioMeta.loudness.lufs} LUFS · {audioMeta.loudness.truePeakDb} dBTP
                  </span>
                )}
              </div>
            )}
          </div>

          {audioQc && (
            <div
              className={`flex items-start gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                audioQc.findings.length === 0
                  ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
              }`}
            >
              {audioQc.findings.length === 0 ? (
                <>
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>
                    Audio QC Passed — no clipping, clicks, dropouts, or low-level speech detected
                    {audioMeta?.trimmedMs ? ` (trimmed ${audioMeta.trimmedMs}ms silence)` : ''}.
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>
                    Audio QC flagged {audioQc.findings.length} issue(s):{' '}
                    {audioQc.findings
                      .slice(0, 4)
                      .map((f) => `${f.kind} @ ${(f.atMs / 1000).toFixed(1)}s`)
                      .join(', ')}
                    . Run Broadcast Master or regenerate VO.
                  </span>
                </>
              )}
            </div>
          )}

          <audio
            ref={audioElRef}
            src={audioUrl}
            onEnded={() => setIsPlayingSample(false)}
            onPause={() => setIsPlayingSample(false)}
            onPlay={() => setIsPlayingSample(true)}
            className="w-full h-8"
            controls
          />
        </div>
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

