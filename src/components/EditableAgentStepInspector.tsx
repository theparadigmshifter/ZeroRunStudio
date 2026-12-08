import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentStepTrace, EngineId, PipelineRun, StudioState } from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';
import { resolveAgentProfile } from '../lib/agentCrew.ts';
import { updateRunAgentStepApi } from '../lib/api.ts';

interface EditableAgentStepInspectorProps {
  run: PipelineRun;
  stepIndex: number;
  step: AgentStepTrace;
  onSelectStep: (nextIndex: number) => void;
  onClose: () => void;
  onStateUpdate: (next: StudioState) => void;
}

function deepClone<T>(val: T): T {
  try {
    return JSON.parse(JSON.stringify(val ?? null)) as T;
  } catch {
    return val;
  }
}

function formatFieldLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

export const EditableAgentStepInspector: React.FC<EditableAgentStepInspectorProps> = ({
  run,
  stepIndex,
  step,
  onSelectStep,
  onClose,
  onStateUpdate,
}) => {
  const crew = resolveAgentProfile(step.agentName, step.role);
  const [summaryDraft, setSummaryDraft] = useState(step.summary);
  const [payloadDraft, setPayloadDraft] = useState<unknown>(() => deepClone(step.outputPayload));
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const [rawJsonText, setRawJsonText] = useState('');
  const [rawJsonError, setRawJsonError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSummaryDraft(step.summary);
    const cloned = deepClone(step.outputPayload);
    setPayloadDraft(cloned);
    setRawJsonText(JSON.stringify(cloned ?? {}, null, 2));
    setRawJsonError(null);
    setDirty(false);
    setSaveError(null);
    setSavedNotice(false);
  }, [run.id, stepIndex, step.summary, step.outputPayload]);

  const markPayload = (nextPayload: unknown) => {
    setPayloadDraft(nextPayload);
    setRawJsonText(JSON.stringify(nextPayload ?? {}, null, 2));
    setDirty(true);
    setSavedNotice(false);
  };

  const handleToggleRawJson = () => {
    if (rawJsonMode) {
      try {
        const parsed = JSON.parse(rawJsonText);
        setPayloadDraft(parsed);
        setRawJsonError(null);
        setRawJsonMode(false);
      } catch (err) {
        setRawJsonError(
          err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.'
        );
      }
    } else {
      setRawJsonText(JSON.stringify(payloadDraft ?? {}, null, 2));
      setRawJsonError(null);
      setRawJsonMode(true);
    }
  };

  const handleSave = async () => {
    let payloadToSave = payloadDraft;
    if (rawJsonMode) {
      try {
        payloadToSave = JSON.parse(rawJsonText);
        setRawJsonError(null);
      } catch (err) {
        setRawJsonError(
          err instanceof Error ? `Fix JSON before saving: ${err.message}` : 'Invalid JSON.'
        );
        return;
      }
    }
    setSaving(true);
    setSaveError(null);
    try {
      const updatedState = await updateRunAgentStepApi(run.id, stepIndex, {
        summary: summaryDraft,
        outputPayload: payloadToSave,
      });
      onStateUpdate(updatedState);
      setDirty(false);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save step edits.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setSummaryDraft(step.summary);
    const cloned = deepClone(step.outputPayload);
    setPayloadDraft(cloned);
    setRawJsonText(JSON.stringify(cloned ?? {}, null, 2));
    setRawJsonError(null);
    setDirty(false);
    setSaveError(null);
  };

  const stepContext = `Topic: ${run.topicTitle}\nEngine: ${run.engineId}\nAgent: ${step.agentName} (${crew.fullName} — ${crew.title})\nSummary: ${summaryDraft}`;

  // Recursive editor for any object, string array, or object array inside outputPayload
  const renderEditableValue = (
    value: unknown,
    fieldKey: string,
    onChange: (nextVal: unknown) => void,
    depth = 0
  ): React.ReactNode => {
    const label = formatFieldLabel(fieldKey);

    // 1. Plain string -> editable textarea with AI Rewrite
    if (typeof value === 'string') {
      const isLong = value.length > 90 || value.includes('\n');
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-mono text-[11px] text-slate-400">{label}</label>
            <AiRewriteButton
              compact
              currentText={value}
              fieldLabel={`${step.agentName} · ${label}`}
              agentName={crew.fullName}
              agentRole={crew.title}
              context={stepContext}
              engineId={run.engineId as EngineId}
              onApply={(rewritten) => onChange(rewritten)}
              onStateUpdate={onStateUpdate}
            />
          </div>
          {isLong ? (
            <textarea
              rows={Math.min(8, Math.max(3, Math.ceil(value.length / 75)))}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          ) : (
            <input
              type="text"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          )}
        </div>
      );
    }

    // 2. Number -> numeric input
    if (typeof value === 'number') {
      return (
        <div className="space-y-1">
          <label className="block font-mono text-[11px] text-slate-400">{label}</label>
          <input
            type="number"
            value={Number.isFinite(value) ? value : 0}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-28 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
          />
        </div>
      );
    }

    // 3. Boolean -> toggle checkbox
    if (typeof value === 'boolean') {
      return (
        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={value}
            onChange={(e) => onChange(e.target.checked)}
            className="rounded border-slate-600 bg-[#0A0E17] text-emerald-500 focus:ring-emerald-500"
          />
          <span className="font-mono text-[11px] text-slate-400">{label}</span>
        </label>
      );
    }

    // 4. Array
    if (Array.isArray(value)) {
      const allStrings = value.every((item) => typeof item === 'string');

      if (allStrings) {
        const list = value as string[];
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-slate-400">
                {label} ({list.length})
              </span>
              <div className="flex items-center gap-1.5">
                {list.length > 0 && (
                  <AiRewriteButton
                    compact
                    currentText={list.join(', ')}
                    fieldLabel={`${step.agentName} · ${label} (comma-separated)`}
                    agentName={crew.fullName}
                    agentRole={crew.title}
                    context={`${stepContext}\nReturn a comma-separated list of crisp items.`}
                    engineId={run.engineId as EngineId}
                    onApply={(rewritten) => {
                      const nextList = rewritten
                        .split(/[\n,]+/)
                        .map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim())
                        .filter(Boolean);
                      if (nextList.length > 0) onChange(nextList);
                    }}
                    onStateUpdate={onStateUpdate}
                  />
                )}
                <button
                  type="button"
                  onClick={() => onChange([...list, ''])}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-500 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add</span>
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {list.map((item, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={item}
                    onChange={(e) => {
                      const next = [...list];
                      next[idx] = e.target.value;
                      onChange(next);
                    }}
                    className="flex-1 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => onChange(list.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                    aria-label={`Remove item ${idx + 1}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      }

      // Array of objects (e.g. drafts, evaluated drafts, comic panels, candidates, products, FAQ)
      return (
        <div className="space-y-2.5">
          <p className="font-mono text-[11px] text-slate-400">
            {label} ({value.length} items — editable)
          </p>
          <div className="space-y-3">
            {value.map((item, idx) => {
              if (item && typeof item === 'object' && !Array.isArray(item)) {
                const record = item as Record<string, unknown>;
                const itemTitle =
                  typeof record.panelNumber === 'number'
                    ? `Panel ${record.panelNumber}`
                    : typeof record.name === 'string'
                      ? record.name
                      : typeof record.beatLabel === 'string'
                        ? record.beatLabel
                        : `Item ${idx + 1}`;
                const scoreText =
                  typeof record.criticScore === 'number'
                    ? ` · Critic ${record.criticScore}/10`
                    : '';

                return (
                  <div
                    key={idx}
                    className="rounded-md border border-slate-800 bg-[#0A0E17]/90 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-1.5">
                      <span className="font-mono text-[11px] font-semibold text-emerald-400">
                        {itemTitle}
                        {scoreText}
                      </span>
                      {typeof record.wordCount === 'number' && (
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {record.wordCount} words
                        </span>
                      )}
                    </div>
                    <div className="space-y-2.5">
                      {Object.entries(record)
                        .filter(([k]) => k !== 'id' && k !== 'passNumber' && k !== 'wordCount' && k !== 'charCount')
                        .map(([subKey, subVal]) => (
                          <div key={subKey}>
                            {renderEditableValue(
                              subVal,
                              subKey,
                              (nextSubVal) => {
                                const nextArr = [...value];
                                const updatedItem = { ...record, [subKey]: nextSubVal };
                                if (subKey === 'script' && typeof nextSubVal === 'string') {
                                  updatedItem.wordCount = nextSubVal
                                    .trim()
                                    .split(/\s+/)
                                    .filter(Boolean).length;
                                }
                                if (subKey === 'postText' && typeof nextSubVal === 'string') {
                                  updatedItem.charCount = nextSubVal.length;
                                }
                                nextArr[idx] = updatedItem;
                                onChange(nextArr);
                              },
                              depth + 1
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                );
              }
              return (
                <div key={idx} className="text-xs text-slate-300">
                  {String(item)}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    // 5. Nested plain object
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      return (
        <div
          className={`space-y-2.5 ${
            depth > 0 ? 'rounded-md border border-slate-800 bg-[#0A0E17]/70 p-3' : ''
          }`}
        >
          {depth > 0 && (
            <p className="font-mono text-[11px] font-semibold text-slate-300">{label}</p>
          )}
          {Object.entries(obj).map(([k, v]) => (
            <div key={k}>
              {renderEditableValue(
                v,
                k,
                (nextV) => onChange({ ...obj, [k]: nextV }),
                depth + 1
              )}
            </div>
          ))}
        </div>
      );
    }

    return <p className="text-xs text-slate-500 italic">Empty</p>;
  };

  return (
    <div className="mt-4 rounded-md border border-emerald-500/40 bg-[#0A0E17] p-4 space-y-4">
      {/* Inspector Header & Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-start gap-3 min-w-0">
          <AgentAvatar agentId={crew.id} size="md" />
          <div className="min-w-0">
            <p className="font-mono text-[11px] text-emerald-400 tabular-nums">
              Step {stepIndex + 1} of {run.agentSteps.length} · {step.model} ·{' '}
              {step.latencyMs.toLocaleString()} ms
            </p>
            <h4 className="mt-0.5 text-sm font-semibold text-slate-100">
              {step.agentName}
            </h4>
            <p className="text-xs text-slate-400">
              {crew.fullName} ({crew.title}) — "{crew.catchphrase}"
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={stepIndex <= 0}
            onClick={() => onSelectStep(stepIndex - 1)}
            className="rounded border border-slate-700 bg-[#111827] p-1.5 text-slate-300 hover:text-white disabled:opacity-40"
            aria-label="Previous agent step"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={stepIndex >= run.agentSteps.length - 1}
            onClick={() => onSelectStep(stepIndex + 1)}
            className="rounded border border-slate-700 bg-[#111827] p-1.5 text-slate-300 hover:text-white disabled:opacity-40"
            aria-label="Next agent step"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          {dirty && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs text-slate-300 hover:text-white whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => void handleSave()}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              dirty
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : savedNotice
                  ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border border-slate-700 bg-[#111827] text-slate-400'
            } disabled:opacity-60`}
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : savedNotice ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>
              {saving ? 'Saving...' : savedNotice ? 'Saved & Synced' : 'Save Edits'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleRawJson}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
              rawJsonMode
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-[#111827] text-slate-300 hover:text-white'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{rawJsonMode ? 'Structured' : 'Raw JSON'}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(
                JSON.stringify(payloadDraft ?? step, null, 2)
              );
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs text-slate-300 hover:text-white whitespace-nowrap"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 bg-[#111827] p-1.5 text-slate-400 hover:text-white"
            aria-label="Close inspector"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {saveError && (
        <p className="rounded border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
          {saveError}
        </p>
      )}

      {/* Editable Full Agent Summary */}
      <div className="rounded-md border border-slate-800/80 bg-[#111827]/70 p-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-slate-400">
            Full Agent Summary (Editable)
          </label>
          <AiRewriteButton
            compact
            currentText={summaryDraft}
            fieldLabel={`${step.agentName} · Summary`}
            agentName={crew.fullName}
            agentRole={crew.title}
            context={stepContext}
            engineId={run.engineId as EngineId}
            onApply={(rewritten) => {
              setSummaryDraft(rewritten);
              setDirty(true);
              setSavedNotice(false);
            }}
            onStateUpdate={onStateUpdate}
          />
        </div>
        <textarea
          rows={2}
          value={summaryDraft}
          onChange={(e) => {
            setSummaryDraft(e.target.value);
            setDirty(true);
            setSavedNotice(false);
          }}
          className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
        />
      </div>

      {/* Editable Payload Body */}
      {rawJsonMode ? (
        <div className="space-y-1.5">
          {rawJsonError && (
            <p className="text-xs text-red-400">{rawJsonError}</p>
          )}
          <textarea
            rows={14}
            value={rawJsonText}
            onChange={(e) => {
              setRawJsonText(e.target.value);
              setDirty(true);
              setSavedNotice(false);
            }}
            className="w-full rounded-md border border-slate-800 bg-[#070A11] p-3 font-mono text-[11px] leading-relaxed text-slate-200 focus:border-emerald-500 focus:outline-none"
          />
        </div>
      ) : Array.isArray(payloadDraft) ? (
        <div className="rounded-md border border-slate-800/80 bg-[#111827]/60 p-3">
          {renderEditableValue(payloadDraft, 'outputItems', (next) => markPayload(next))}
        </div>
      ) : payloadDraft && typeof payloadDraft === 'object' ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {Object.entries(payloadDraft as Record<string, unknown>).map(([k, v]) => {
            const isFullWidth =
              Array.isArray(v) ||
              (typeof v === 'object' && v !== null) ||
              (typeof v === 'string' && v.length > 160);
            return (
              <div
                key={k}
                className={`rounded-md border border-slate-800/80 bg-[#111827]/70 p-3 ${
                  isFullWidth ? 'lg:col-span-2' : ''
                }`}
              >
                {renderEditableValue(v, k, (nextVal) => {
                  markPayload({
                    ...(payloadDraft as Record<string, unknown>),
                    [k]: nextVal,
                  });
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-500 italic">No structured output payload recorded for this step.</p>
      )}

      {dirty && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-xs text-amber-300">
          <span>
            Unsaved edits — click <strong>Save Edits</strong> to persist and sync live to previews & captions.
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save & Sync</span>
          </button>
        </div>
      )}
    </div>
  );
};
