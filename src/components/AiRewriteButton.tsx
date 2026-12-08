import React, { useState } from 'react';
import { Check, Loader2, RefreshCw, Wand2, X } from 'lucide-react';
import type { EngineId, StudioState } from '../types.ts';
import {
  DEFAULT_IDEA_MODEL_ID,
  IDEA_MODEL_OPTIONS,
  type IdeaModelOptionId,
} from '../lib/ideaModels.ts';
import { aiRewriteTextApi, type AiRewriteResponse } from '../lib/api.ts';
import { useProcessEta } from '../lib/processEta.ts';

interface AiRewriteButtonProps {
  currentText: string;
  fieldLabel: string;
  agentName?: string;
  agentRole?: string;
  context?: string;
  engineId?: EngineId;
  defaultModelId?: IdeaModelOptionId;
  compact?: boolean;
  onApply: (rewrittenText: string) => void;
  onStateUpdate?: (state: StudioState) => void;
}

const QUICK_DIRECTIONS = [
  'Punchier & tighter',
  'Dry deadpan wit',
  'Shorter & faster pace',
  'Bolder opening hook',
  'More vivid specifics',
];

export const AiRewriteButton: React.FC<AiRewriteButtonProps> = ({
  currentText,
  fieldLabel,
  agentName,
  agentRole,
  context,
  engineId,
  defaultModelId = DEFAULT_IDEA_MODEL_ID,
  compact = false,
  onApply,
  onStateUpdate,
}) => {
  const [open, setOpen] = useState(false);
  const [modelId, setModelId] = useState<IdeaModelOptionId>(defaultModelId);
  const [direction, setDirection] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiRewriteResponse | null>(null);
  const [appliedIdx, setAppliedIdx] = useState<number | null>(null);
  const rewriteEta = useProcessEta(loading, modelId === 'flash-lite' ? 2500 : 4500);

  const runRewrite = async (overrideDirection?: string) => {
    const trimmed = currentText.trim();
    if (!trimmed) {
      setError('Add some text first before rewriting.');
      return;
    }
    setOpen(true);
    setLoading(true);
    setError(null);
    setAppliedIdx(null);
    try {
      const res = await aiRewriteTextApi({
        text: trimmed,
        fieldLabel,
        agentName,
        agentRole,
        context,
        direction: overrideDirection ?? direction,
        engineId,
        modelOptionId: modelId,
      });
      setResult(res);
      if (res.state && onStateUpdate) {
        onStateUpdate(res.state);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI rewrite failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyOption = (text: string, idx: number) => {
    onApply(text);
    setAppliedIdx(idx);
    setTimeout(() => {
      setOpen(false);
      setAppliedIdx(null);
    }, 550);
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            setOpen(true);
            if (!result && currentText.trim()) {
              void runRewrite();
            }
          }
        }}
        className={`inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 font-medium text-emerald-300 transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/20 whitespace-nowrap shrink-0 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
        }`}
        title={`AI Rewrite ${fieldLabel}`}
      >
        {loading ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Wand2 className="h-3 w-3" />
        )}
        <span className="tabular-nums">
          {loading ? `Rewriting · ${rewriteEta.compactEta}` : 'AI Rewrite'}
        </span>
      </button>

      {open && (
        <div className="mt-2 w-full min-w-[280px] max-w-[520px] rounded-md border border-emerald-500/40 bg-[#070B14] p-3 shadow-xl space-y-2.5 z-20">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Wand2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-100 truncate">
                AI Rewrite · {fieldLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label="Close AI Rewrite panel"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Quick tone directions */}
          <div className="flex flex-wrap items-center gap-1">
            {QUICK_DIRECTIONS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={loading}
                onClick={() => {
                  setDirection(preset);
                  void runRewrite(preset);
                }}
                className={`rounded border px-2 py-0.5 text-[11px] transition-colors whitespace-nowrap ${
                  direction === preset
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Custom direction + Model selector + Regenerate */}
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void runRewrite();
                }
              }}
              placeholder="Custom tweak (e.g. 'add music industry irony')..."
              className="flex-1 min-w-[160px] rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value as IdeaModelOptionId)}
              className="rounded border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
              aria-label="Rewrite model"
            >
              {IDEA_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.shortLabel}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => void runRewrite()}
              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {loading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span className="tabular-nums">
                {loading ? `Rewriting · ${rewriteEta.compactEta}` : 'Rewrite'}
              </span>
            </button>
          </div>

          {error && (
            <p className="rounded border border-red-500/30 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-300">
              {error}
            </p>
          )}

          {loading && !result && (
            <div className="flex items-center justify-between gap-2 py-2 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>Rewriting with Gemini ({IDEA_MODEL_OPTIONS.find((m) => m.id === modelId)?.shortLabel})...</span>
              </div>
              <span className="font-mono text-[10px] text-cyan-300 tabular-nums shrink-0">
                ETA {rewriteEta.etaLabel}
              </span>
            </div>
          )}

          {result && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="truncate">{result.note}</span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0 tabular-nums">
                  {result.modelUsed} · {result.latencyMs}ms
                </span>
              </div>

              {[result.rewritten, ...result.alternatives].map((optionText, idx) => (
                <div
                  key={`${idx}-${optionText.slice(0, 18)}`}
                  className="rounded border border-slate-800 bg-[#111827] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-emerald-400">
                      {idx === 0 ? 'Primary Rewrite' : `Alternate Take ${idx}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleApplyOption(optionText, idx)}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
                    >
                      {appliedIdx === idx ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>Applied</span>
                        </>
                      ) : (
                        <span>Use This</span>
                      )}
                    </button>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                    {optionText}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
