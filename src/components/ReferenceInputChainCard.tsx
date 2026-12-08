import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileText,
  ImagePlus,
  Link2,
  Plus,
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
  countReferenceSignals,
  EMPTY_REFERENCE_INPUT,
  REFERENCE_PRESET_PACKS,
} from '../lib/referenceChainStore.ts';
import type { IdeaModelOptionId } from '../lib/ideaModels.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';

interface ReferenceInputChainCardProps {
  value: CampaignReferenceInput;
  onChange: (next: CampaignReferenceInput) => void;
  engineId?: EngineId;
  ideaModelId?: IdeaModelOptionId;
  onIdeaModelChange?: (next: IdeaModelOptionId) => void;
}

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

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textFileInputRef = useRef<HTMLInputElement | null>(null);

  const imageCount = value.items.filter((i) => i.kind === 'image_moodboard').length;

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
              onClick={() => onChange(EMPTY_REFERENCE_INPUT)}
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
        <div className="space-y-3 border-t border-slate-800/80 pt-3">
          {/* Quick Starter Campaign Packs */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-400">Starter Inspiration Packs:</span>
            {REFERENCE_PRESET_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => onChange(pack.data)}
                title={pack.description}
                className="rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors"
              >
                {pack.label}
              </button>
            ))}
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
