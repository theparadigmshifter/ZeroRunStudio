import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Dices,
  Eye,
  FileText,
  ImagePlus,
  Link2,
  Loader2,
  Mic,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CampaignReferenceInput,
  EngineId,
  ReferenceMaterialItem,
  ReferenceMaterialKind,
} from '../types.ts';
import {
  buildChaosMashupPack,
  countReferenceSignals,
  EMPTY_REFERENCE_INPUT,
  REFERENCE_PRESET_PACKS,
  type InspirationCategory,
  type ReferencePresetPack,
} from '../lib/referenceChainStore.ts';
import { suggestInspirationPacksApi } from '../lib/api.ts';
import type { IdeaModelOptionId } from '../lib/ideaModels.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { InspirationPackPreview } from './InspirationPackPreview.tsx';
import { useProcessEta } from '../lib/processEta.ts';

interface ReferenceInputChainCardProps {
  value: CampaignReferenceInput;
  onChange: (next: CampaignReferenceInput) => void;
  engineId?: EngineId;
  ideaModelId?: IdeaModelOptionId;
  onIdeaModelChange?: (next: IdeaModelOptionId) => void;
}

const QUICK_AI_MOOD_SPARKS = [
  '90s skate VHS zine',
  'Midnight Tokyo diner noir',
  'Vintage 1970s sci-fi textbook',
  'Cozy Ghibli conspiracy',
  'Brutalist Wall Street roast',
];

async function compressImageFileToBase64(
  file: File
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image file.'));
    el.src = dataUrl;
  });

  const maxDim = 768;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const stripped = dataUrl.replace(/^data:[^;]+;base64,/, '');
    return { base64: stripped, mimeType: file.type || 'image/jpeg', previewUrl: dataUrl };
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const compressed = canvas.toDataURL('image/jpeg', 0.78);
  return {
    base64: compressed.replace(/^data:[^;]+;base64,/, ''),
    mimeType: 'image/jpeg',
    previewUrl: compressed,
  };
}

export const ReferenceInputChainCard: React.FC<ReferenceInputChainCardProps> = ({
  value,
  onChange,
  engineId,
  ideaModelId,
  onIdeaModelChange,
}) => {
  const signalCount = countReferenceSignals(value);
  const [expanded, setExpanded] = useState(signalCount > 0);
  const [itemKind, setItemKind] = useState<Exclude<ReferenceMaterialKind, 'image_moodboard'>>(
    'style_note'
  );
  const [itemLabel, setItemLabel] = useState('');
  const [itemContent, setItemContent] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Visual Starter Pack Deck state
  const [activePackId, setActivePackId] = useState<string | null>(() => {
    const matched = REFERENCE_PRESET_PACKS.find(
      (p) => p.data.campaignName && p.data.campaignName === value.campaignName
    );
    return matched?.id ?? null;
  });
  const [categoryFilter, setCategoryFilter] = useState<'all' | InspirationCategory>('all');
  const [showAllPacks, setShowAllPacks] = useState(false);
  const [aiPacks, setAiPacks] = useState<ReferencePresetPack[]>([]);
  const [mashupPacks, setMashupPacks] = useState<ReferencePresetPack[]>([]);
  const [showAiPromptBar, setShowAiPromptBar] = useState(false);
  const [aiMoodPrompt, setAiMoodPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const aiPacksEta = useProcessEta(aiLoading, 5000);
  const [aiError, setAiError] = useState<string | null>(null);
  const [deckNotice, setDeckNotice] = useState<string | null>(null);
  const [rollingDice, setRollingDice] = useState(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textFileInputRef = useRef<HTMLInputElement | null>(null);

  const imageCount = value.items.filter((i) => i.kind === 'image_moodboard').length;

  const allPacks = useMemo(
    () => [...aiPacks, ...mashupPacks, ...REFERENCE_PRESET_PACKS],
    [aiPacks, mashupPacks]
  );

  const filteredPacks = useMemo(() => {
    if (categoryFilter === 'all') return allPacks;
    return allPacks.filter((p) => p.category === categoryFilter);
  }, [allPacks, categoryFilter]);

  const visiblePacks = showAllPacks ? filteredPacks : filteredPacks.slice(0, 4);

  const applyPack = (pack: ReferencePresetPack, mode: 'full' | 'visual' | 'voice' = 'full') => {
    setActivePackId(pack.id);
    if (mode === 'visual') {
      onChange({
        ...value,
        visualDirectives: pack.data.visualDirectives,
      });
      setDeckNotice(`Borrowed visual art direction from "${pack.label}" — kept your current voice.`);
      return;
    }
    if (mode === 'voice') {
      onChange({
        ...value,
        brandVoiceNotes: pack.data.brandVoiceNotes,
      });
      setDeckNotice(`Borrowed writer voice & cadence from "${pack.label}" — kept your current visuals.`);
      return;
    }
    // Preserve any uploaded user moodboard images when switching starter packs
    const preservedImages = value.items.filter((i) => i.kind === 'image_moodboard');
    onChange({
      ...pack.data,
      items: [...preservedImages, ...pack.data.items].slice(0, 8),
    });
    setDeckNotice(`Armed "${pack.label}" — Nova will brief Writers & Creative Director.`);
  };

  const handleSurpriseRandom = () => {
    const pool = allPacks.filter((p) => p.id !== activePackId);
    const candidates = pool.length > 0 ? pool : allPacks;
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    if (!picked) return;
    setRollingDice(true);
    setTimeout(() => setRollingDice(false), 360);
    setCategoryFilter('all');
    applyPack(picked, 'full');
    setDeckNotice(`Rolled "${picked.label}" (${picked.visual.cameraTag} · ${picked.visual.cadenceLabel}).`);
  };

  const handleChaosMashup = () => {
    const pool = allPacks.filter((p) => !p.isMashup);
    if (pool.length < 2) return;
    const firstIdx = Math.floor(Math.random() * pool.length);
    let secondIdx = Math.floor(Math.random() * (pool.length - 1));
    if (secondIdx >= firstIdx) secondIdx += 1;
    const mash = buildChaosMashupPack(pool[firstIdx], pool[secondIdx]);
    setMashupPacks((prev) => [mash, ...prev].slice(0, 3));
    setCategoryFilter('all');
    applyPack(mash, 'full');
    setDeckNotice(
      `Chaos Mashup: ${pool[firstIdx].label} visuals fused with ${pool[secondIdx].label} voice!`
    );
  };

  const handleAiSuggestPacks = async (customMood?: string) => {
    if (aiLoading) return;
    const promptToSend = (customMood ?? aiMoodPrompt).trim();
    setAiLoading(true);
    setAiError(null);
    setDeckNotice(null);
    try {
      const res = await suggestInspirationPacksApi({
        moodPrompt: promptToSend || undefined,
        engineId,
        existingLabels: allPacks.map((p) => p.label),
        modelOptionId: ideaModelId,
      });
      if (res.packs.length === 0) {
        setAiError('Nova returned 0 packs — try a slightly different mood prompt.');
        return;
      }
      setAiPacks((prev) => [...res.packs, ...prev].slice(0, 6));
      setCategoryFilter('ai_fresh');
      setShowAllPacks(true);
      applyPack(res.packs[0], 'full');
      setDeckNotice(
        `Nova dreamed up ${res.packs.length} fresh visual packs via ${res.modelUsed} (${(res.latencyMs / 1000).toFixed(1)}s) and armed "${res.packs[0].label}".`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate AI inspiration packs.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAddTextItem = () => {
    if (!itemContent.trim()) return;
    const nextItem: ReferenceMaterialItem = {
      id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: itemKind,
      label:
        itemLabel.trim() ||
        (itemKind === 'url_reference'
          ? 'Reference URL'
          : itemKind === 'copy_sample'
            ? 'Copy / Script Sample'
            : 'Campaign Style Note'),
      content: itemContent.trim(),
    };
    onChange({
      ...value,
      items: [...value.items, nextItem].slice(0, 8),
    });
    setItemLabel('');
    setItemContent('');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    if (imageCount >= 3) {
      setUploadError('Up to 3 visual moodboard images can be attached per campaign.');
      return;
    }
    try {
      const { base64, mimeType, previewUrl } = await compressImageFileToBase64(file);
      const nextItem: ReferenceMaterialItem = {
        id: `img-${Date.now()}`,
        kind: 'image_moodboard',
        label: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Moodboard Still',
        content: `Moodboard visual reference (${file.name})`,
        mimeType,
        imageBase64: base64,
        previewUrl,
      };
      onChange({
        ...value,
        items: [...value.items, nextItem].slice(0, 8),
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process image.');
    }
  };

  const handleTextFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    try {
      const text = await file.text();
      if (!text.trim()) return;
      const nextItem: ReferenceMaterialItem = {
        id: `doc-${Date.now()}`,
        kind: 'copy_sample',
        label: file.name.slice(0, 42),
        content: text.trim().slice(0, 2000),
      };
      onChange({
        ...value,
        items: [...value.items, nextItem].slice(0, 8),
      });
    } catch {
      setUploadError('Could not read uploaded text/markdown file.');
    }
  };

  const removeItem = (id: string) => {
    onChange({
      ...value,
      items: value.items.filter((i) => i.id !== id),
    });
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0A0E17] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2.5 text-left min-w-0"
        >
          <AgentAvatar agentId="reference-curator" size="sm" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-100">
                Reference Input Chain (Nova Moodboard)
              </span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  signalCount > 0 ? 'text-emerald-400' : 'text-slate-500'
                }`}
              >
                {signalCount > 0
                  ? `· Armed (${signalCount} signal${signalCount === 1 ? '' : 's'} feeding Writers & Creative Director)`
                  : '· Optional campaign inspiration materials'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              Feed brand voice notes, copy samples, links, or moodboard images into Sub-Agent 0 before writers start.
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {signalCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setActivePackId(null);
                setDeckNotice(null);
                onChange(EMPTY_REFERENCE_INPUT);
              }}
              className="rounded border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] text-slate-400 hover:border-red-500/50 hover:text-red-300"
            >
              Clear Chain
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
          >
            <span>{expanded ? 'Hide Chain' : 'Add References'}</span>
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3.5 border-t border-slate-800/80 pt-3">
          {/* Visual Starter Inspiration Packs Deck */}
          <div className="space-y-2.5 rounded-lg border border-slate-800/90 bg-[#111827]/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-100">
                  Starter Inspiration Packs
                </span>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {allPacks.length} visual worlds
                </span>
              </div>

              {/* Creative Action Toolbar: Random Roll, Chaos Mashup, AI Suggest */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSurpriseRandom}
                  title="Roll a surprise inspiration pack and arm it immediately"
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-400/70 hover:text-cyan-200 whitespace-nowrap shrink-0"
                >
                  <Dices
                    className={`h-3.5 w-3.5 text-cyan-400 transition-transform duration-300 ${
                      rollingDice ? 'rotate-180 scale-110' : ''
                    }`}
                  />
                  <span>Surprise Me</span>
                </button>

                <button
                  type="button"
                  onClick={handleChaosMashup}
                  title="Fuse one pack's visual art direction with a completely different pack's writer voice"
                  className="inline-flex items-center gap-1.5 rounded-md border border-fuchsia-500/40 bg-fuchsia-500/10 px-2.5 py-1 text-[11px] font-semibold text-fuchsia-200 transition-colors hover:border-fuchsia-400 hover:bg-fuchsia-500/20 whitespace-nowrap shrink-0"
                >
                  <Shuffle className="h-3.5 w-3.5 text-fuchsia-300" />
                  <span>Chaos Mashup</span>
                </button>

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => {
                    if (!showAiPromptBar) {
                      setShowAiPromptBar(true);
                    } else {
                      void handleAiSuggestPacks();
                    }
                  }}
                  title="Ask Nova (Gemini) to invent 3 bespoke visual & voice inspiration packs"
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/50 bg-emerald-600/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-600/30 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {aiLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                  )}
                  <span className="tabular-nums">
                    {aiLoading ? `Dreaming · ${aiPacksEta.compactEta}` : 'AI Suggest Packs'}
                  </span>
                </button>
              </div>
            </div>

            {/* Expandable Nova AI Vibe Lab Bar */}
            {showAiPromptBar && (
              <div className="rounded-md border border-emerald-500/30 bg-[#0A0E17] p-2.5 space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={aiMoodPrompt}
                    onChange={(e) => setAiMoodPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAiSuggestPacks();
                      }
                    }}
                    placeholder='Describe a wild vibe (e.g. "90s skate VHS meets Wall Street roast") or leave blank for wild AI surprise...'
                    className="flex-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void handleAiSuggestPacks()}
                      className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                    >
                      {aiLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span className="tabular-nums">
                        {aiLoading ? `Generating 3 · ${aiPacksEta.compactEta}` : 'Generate 3 Packs'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAiPromptBar(false)}
                      className="rounded border border-slate-700 px-2 py-1.5 text-[11px] text-slate-400 hover:text-slate-200"
                    >
                      Hide
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-medium text-slate-500">Quick sparks:</span>
                  {QUICK_AI_MOOD_SPARKS.map((spark) => (
                    <button
                      key={spark}
                      type="button"
                      disabled={aiLoading}
                      onClick={() => {
                        setAiMoodPrompt(spark);
                        void handleAiSuggestPacks(spark);
                      }}
                      className="rounded border border-slate-800 bg-[#111827] px-2 py-0.5 text-[10px] text-slate-300 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50"
                    >
                      {spark}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Category Filter Strip + Expand/Collapse */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: `All (${allPacks.length})` },
                    { id: 'noir_anime', label: 'Noir & Anime' },
                    { id: 'editorial_tech', label: 'Editorial & Tech' },
                    { id: 'retro_weird', label: 'Retro & Weird' },
                    ...(aiPacks.length > 0
                      ? [{ id: 'ai_fresh' as const, label: `AI Fresh (${aiPacks.length})` }]
                      : []),
                  ] as Array<{ id: 'all' | InspirationCategory; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      categoryFilter === tab.id
                        ? 'bg-emerald-600/25 text-emerald-200 border border-emerald-500/50'
                        : 'text-slate-400 border border-transparent hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filteredPacks.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllPacks((v) => !v)}
                  className="font-mono text-[11px] text-slate-400 hover:text-emerald-300 transition-colors"
                >
                  {showAllPacks ? 'Show fewer' : `Show all ${filteredPacks.length} packs →`}
                </button>
              )}
            </div>

            {aiError && (
              <div className="flex items-center justify-between gap-2 rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-200">
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => setAiError(null)}
                  className="text-[10px] text-red-300/80 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            )}

            {deckNotice && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1.5 text-[11px] text-emerald-200">
                <span>{deckNotice}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSurpriseRandom}
                    className="font-mono text-[10px] text-cyan-300 hover:underline"
                  >
                    Re-roll
                  </button>
                  <button
                    type="button"
                    onClick={handleChaosMashup}
                    className="font-mono text-[10px] text-fuchsia-300 hover:underline"
                  >
                    Mash again
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckNotice(null)}
                    className="text-[10px] text-slate-400 hover:text-white"
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            {/* Visual Preview Pack Cards Grid */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {visiblePacks.map((pack) => {
                const isActive =
                  activePackId === pack.id ||
                  (Boolean(pack.data.campaignName) &&
                    value.campaignName === pack.data.campaignName &&
                    value.visualDirectives === pack.data.visualDirectives);

                return (
                  <div
                    key={pack.id}
                    className={`group flex flex-col justify-between rounded-lg border p-2 transition-all ${
                      isActive
                        ? 'border-emerald-400/80 bg-[#0A0E17] ring-1 ring-emerald-500/30'
                        : 'border-slate-800 bg-[#0A0E17] hover:border-slate-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => applyPack(pack, 'full')}
                      className="text-left focus:outline-none"
                    >
                      <InspirationPackPreview visual={pack.visual} />

                      <div className="mt-2 flex items-start justify-between gap-1.5">
                        <p className="text-xs font-semibold leading-snug text-slate-100 group-hover:text-emerald-300 transition-colors">
                          {pack.label}
                        </p>
                        {isActive ? (
                          <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                            <Check className="h-3 w-3" />
                            <span>On</span>
                          </span>
                        ) : pack.isAiGenerated ? (
                          <span className="mt-0.5 shrink-0 font-mono text-[9px] font-semibold uppercase text-emerald-300">
                            AI
                          </span>
                        ) : pack.isMashup ? (
                          <span className="mt-0.5 shrink-0 font-mono text-[9px] font-semibold uppercase text-fuchsia-300">
                            Mix
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                        {pack.description}
                      </p>
                    </button>

                    {/* Footer: Cadence + Mix-and-Match 1-Click Borrow Controls */}
                    <div className="mt-2 flex items-center justify-between gap-1 border-t border-slate-800/80 pt-1.5">
                      <span className="truncate font-mono text-[10px] text-slate-500">
                        {pack.visual.cadenceLabel}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => applyPack(pack, 'visual')}
                          title={`Borrow ONLY visual style from ${pack.label}`}
                          className="inline-flex items-center gap-0.5 rounded border border-slate-800 bg-[#111827] px-1.5 py-0.5 text-[10px] text-slate-400 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"
                        >
                          <Eye className="h-2.5 w-2.5" />
                          <span>Look</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPack(pack, 'voice')}
                          title={`Borrow ONLY writer voice from ${pack.label}`}
                          className="inline-flex items-center gap-0.5 rounded border border-slate-800 bg-[#111827] px-1.5 py-0.5 text-[10px] text-slate-400 transition-colors hover:border-amber-500/50 hover:text-amber-300"
                        >
                          <Mic className="h-2.5 w-2.5" />
                          <span>Voice</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Core Campaign Brief Fields */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Campaign Name (optional)
              </label>
              <input
                type="text"
                value={value.campaignName ?? ''}
                onChange={(e) => onChange({ ...value, campaignName: e.target.value })}
                placeholder="e.g. Neo-Tokyo Hardware Dispatch"
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Do Not Include (Avoid List)
              </label>
              <input
                type="text"
                value={value.doNotInclude ?? ''}
                onChange={(e) => onChange({ ...value, doNotInclude: e.target.value })}
                placeholder="e.g. No clickbait screaming, no corporate stock aesthetics"
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">
                  Brand Voice & Writer Tone Reference
                </label>
                <FieldIdeaButton
                  fieldType="vo_direction"
                  label="Generate Voice"
                  currentValue={value.brandVoiceNotes}
                  context={`Campaign: ${value.campaignName || 'ZeroRun Campaign'}`}
                  engineId={engineId}
                  modelOptionId={ideaModelId}
                  onModelChange={onIdeaModelChange}
                  onApply={(text) => onChange({ ...value, brandVoiceNotes: text })}
                />
              </div>
              <textarea
                rows={2}
                value={value.brandVoiceNotes ?? ''}
                onChange={(e) => onChange({ ...value, brandVoiceNotes: e.target.value })}
                placeholder="Describe desired voice, pacing, irony level, or creator references..."
                className="w-full rounded-md border border-slate-700 bg-[#111827] p-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">
                  Visual & Creative Director Inspiration
                </label>
                <FieldIdeaButton
                  fieldType="reference_brief"
                  label="Generate Visual Brief"
                  currentValue={value.visualDirectives}
                  context={`Campaign: ${value.campaignName || 'ZeroRun Campaign'} · Voice: ${value.brandVoiceNotes || ''}`}
                  engineId={engineId}
                  modelOptionId={ideaModelId}
                  onModelChange={onIdeaModelChange}
                  onApply={(text) => onChange({ ...value, visualDirectives: text })}
                />
              </div>
              <textarea
                rows={2}
                value={value.visualDirectives ?? ''}
                onChange={(e) => onChange({ ...value, visualDirectives: e.target.value })}
                placeholder="e.g. Akira rain reflections, dark noir manga ink shadows, brutalist Swiss typography..."
                className="w-full rounded-md border border-slate-700 bg-[#111827] p-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Add Reference Material Item Bar (Text, Copy Excerpt, URL, Text File, or Moodboard Image) */}
          <div className="rounded-md border border-slate-800 bg-[#111827] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-200">
                Attach Campaign Inspiration Materials ({value.items.length}/8)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={textFileInputRef}
                  type="file"
                  accept=".txt,.md,.json,.csv"
                  onChange={(e) => void handleTextFileUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => textFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300"
                >
                  <Upload className="h-3 w-3" />
                  <span>Import .txt/.md</span>
                </button>

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={imageCount >= 3}
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-45"
                >
                  <ImagePlus className="h-3 w-3" />
                  <span>Add Moodboard Image ({imageCount}/3)</span>
                </button>
              </div>
            </div>

            {uploadError && (
              <p className="text-[11px] text-amber-300">{uploadError}</p>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <select
                value={itemKind}
                onChange={(e) =>
                  setItemKind(e.target.value as Exclude<ReferenceMaterialKind, 'image_moodboard'>)
                }
                className="sm:col-span-3 rounded border border-slate-700 bg-[#0A0E17] px-2 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="style_note">Style / Vibe Note</option>
                <option value="copy_sample">Copy / Script Sample</option>
                <option value="url_reference">Reference URL</option>
              </select>
              <input
                type="text"
                value={itemLabel}
                onChange={(e) => setItemLabel(e.target.value)}
                placeholder="Short label..."
                className="sm:col-span-3 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                value={itemContent}
                onChange={(e) => setItemContent(e.target.value)}
                placeholder={
                  itemKind === 'url_reference'
                    ? 'https://example.com/campaign-inspo'
                    : 'Paste script snippet, scene note, or hook reference...'
                }
                className="sm:col-span-4 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!itemContent.trim() || value.items.length >= 8}
                onClick={handleAddTextItem}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>

            {/* Attached Reference Material Cards */}
            {value.items.length > 0 && (
              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                {value.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-2.5 rounded border border-slate-800 bg-[#0A0E17] p-2.5"
                  >
                    {item.kind === 'image_moodboard' && item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt={item.label}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 shrink-0 rounded border border-slate-700 object-cover"
                      />
                    ) : (
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-800 bg-[#111827] text-slate-400">
                        {item.kind === 'url_reference' ? (
                          <Link2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 text-sky-400" />
                        )}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-200">{item.label}</p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                        {item.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                      aria-label={`Remove ${item.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
