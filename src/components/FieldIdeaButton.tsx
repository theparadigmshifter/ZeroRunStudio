import React, { useState } from 'react';
import { Check, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { EngineId, FieldIdeaSuggestion, IdeaFieldType } from '../types.ts';
import {
  DEFAULT_IDEA_MODEL_ID,
  IDEA_MODEL_OPTIONS,
  type IdeaModelOptionId,
} from '../lib/ideaModels.ts';
import { generateFieldIdeasApi } from '../lib/api.ts';
import {
  loadSavedReferenceChain,
  summarizeReferenceBriefForPrompt,
} from '../lib/referenceChainStore.ts';
import { useProcessEta } from '../lib/processEta.ts';

interface FieldIdeaButtonProps {
  fieldType: IdeaFieldType;
  label?: string;
  currentValue?: string;
  context?: string;
  engineId?: EngineId;
  modelOptionId?: IdeaModelOptionId;
  onModelChange?: (nextModelId: IdeaModelOptionId) => void;
  showModelPickerInDrawer?: boolean;
  referenceBrief?: string;
  onApply: (text: string, secondaryText?: string) => void;
}

export const FieldIdeaButton: React.FC<FieldIdeaButtonProps> = ({
  fieldType,
  label = 'Auto-Generate',
  currentValue,
  context,
  engineId,
  modelOptionId,
  onModelChange,
  showModelPickerInDrawer = true,
  referenceBrief,
  onApply,
}) => {
  const [internalModel, setInternalModel] = useState<IdeaModelOptionId>(
    modelOptionId ?? DEFAULT_IDEA_MODEL_ID
  );
  const activeModel = modelOptionId ?? internalModel;

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<FieldIdeaSuggestion[]>([]);
  const [meta, setMeta] = useState<{ model: string; level: string; latencyMs: number } | null>(
    null
  );
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const ideaEta = useProcessEta(loading, activeModel === 'flash-lite' ? 2500 : 4500);

  const handleModelSelect = (next: IdeaModelOptionId) => {
    setInternalModel(next);
    onModelChange?.(next);
  };

  const generate = async (overrideModel?: IdeaModelOptionId) => {
    const chosenModel = overrideModel ?? activeModel;
    setOpen(true);
    setLoading(true);
    setError(null);
    setAppliedId(null);
    try {
      const effectiveRefBrief =
        referenceBrief ?? summarizeReferenceBriefForPrompt(loadSavedReferenceChain());
      const res = await generateFieldIdeasApi({
        fieldType,
        currentValue,
        context,
        engineId,
        modelOptionId: chosenModel,
        referenceBrief: effectiveRefBrief || undefined,
      });
      setIdeas(res.ideas);
      setMeta({
        model: res.modelUsed,
        level: res.thinkingLevel,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate ideas.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={loading}
        onClick={() => void generate()}
        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/10 disabled:opacity-50 whitespace-nowrap shrink-0"
      >
        {loading ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
        <span className="tabular-nums">
          {loading ? `Generating · ${ideaEta.compactEta}` : label}
        </span>
      </button>

      {open && (
        <div className="rounded-md border border-emerald-500/35 bg-[#070B13] p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-emerald-300">Idea Suggestions</span>
              {meta && (
                <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                  {meta.model} · {meta.level} · {meta.latencyMs.toLocaleString()} ms
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {showModelPickerInDrawer && (
                <select
                  value={activeModel}
                  onChange={(e) => {
                    const next = e.target.value as IdeaModelOptionId;
                    handleModelSelect(next);
                    void generate(next);
                  }}
                  aria-label="Idea generator model"
                  className="rounded border border-slate-700 bg-[#111827] px-2 py-0.5 font-mono text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  {IDEA_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.shortLabel} · {opt.speedNote}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={() => void generate()}
                className="rounded border border-slate-700 bg-[#111827] p-1 text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-50"
                title="Regenerate 3 new ideas"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded border border-slate-700 bg-[#111827] p-1 text-slate-400 hover:text-white"
                aria-label="Close ideas"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded border border-red-500/35 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-200">
              {error}
            </p>
          )}

          {loading ? (
            <div className="flex items-center justify-between gap-2 py-2 text-[11px] text-slate-400">
              <div className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>Crafting 3 sharper takes...</span>
              </div>
              <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                ETA {ideaEta.etaLabel}
              </span>
            </div>
          ) : (
            <div className="space-y-2">
              {ideas.map((idea) => {
                const isApplied = appliedId === idea.id;
                return (
                  <div
                    key={idea.id}
                    className="rounded border border-slate-800 bg-[#111827] p-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold text-emerald-400">
                        {idea.angle}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onApply(idea.text, idea.secondaryText);
                          setAppliedId(idea.id);
                        }}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          isApplied
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-emerald-600 text-white hover:bg-emerald-500'
                        }`}
                      >
                        {isApplied && <Check className="h-3 w-3" />}
                        <span>{isApplied ? 'Applied' : 'Use Idea'}</span>
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-100">
                      {idea.text}
                    </p>
                    {idea.secondaryText && (
                      <p className="text-[11px] text-slate-300">
                        Detail: {idea.secondaryText}
                      </p>
                    )}
                    {idea.whyItWorks && (
                      <p className="text-[11px] text-slate-500">{idea.whyItWorks}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
