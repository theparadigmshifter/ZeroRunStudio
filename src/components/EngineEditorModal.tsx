import React, { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  BuiltInEngineId,
  EngineIconKey,
  RevenueEngineDefinition,
  StudioConfig,
  StudioState,
} from '../types.ts';
import {
  BUILT_IN_ENGINES,
  ENGINE_ACCENT_SWATCHES,
  ENGINE_ARCHETYPE_OPTIONS,
  ENGINE_ICON_OPTIONS,
  getNextEngineCode,
  slugifyEngineId,
} from '../lib/engineRegistry.ts';
import { EngineIcon } from './EngineIcon.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';

interface EngineEditorModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialEngine?: RevenueEngineDefinition | null;
  config: StudioConfig;
  onClose: () => void;
  onSaveEngine: (engine: RevenueEngineDefinition) => Promise<void>;
  onDeleteEngine?: (engineId: string) => Promise<void>;
  onResetBuiltIn?: (engineId: string) => Promise<void>;
  onStateUpdate?: (next: StudioState) => void;
}

export const EngineEditorModal: React.FC<EngineEditorModalProps> = ({
  open,
  mode,
  initialEngine,
  config,
  onClose,
  onSaveEngine,
  onDeleteEngine,
  onResetBuiltIn,
  onStateUpdate,
}) => {
  const isBuiltIn = Boolean(initialEngine?.isBuiltIn);

  const [code, setCode] = useState('06');
  const [name, setName] = useState('');
  const [baseArchetype, setBaseArchetype] = useState<BuiltInEngineId>('satire-commentary');
  const [iconKey, setIconKey] = useState<EngineIconKey>('sparkles');
  const [accentColor, setAccentColor] = useState('#06b6d4');
  const [niche, setNiche] = useState('');
  const [topicsText, setTopicsText] = useState('');
  const [communitiesText, setCommunitiesText] = useState('');
  const [monetization, setMonetization] = useState('');
  const [yieldNote, setYieldNote] = useState('');
  const [summary, setSummary] = useState('');
  const [teamVoiceDirective, setTeamVoiceDirective] = useState('');
  const [inputLabel, setInputLabel] = useState('Topic or Story Prompt');
  const [placeholder, setPlaceholder] = useState('');
  const [presetsText, setPresetsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === 'edit' && initialEngine) {
      setCode(initialEngine.code);
      setName(initialEngine.name);
      setBaseArchetype(initialEngine.baseArchetype);
      setIconKey(initialEngine.iconKey);
      setAccentColor(initialEngine.accentColor || '#10b981');
      setNiche(initialEngine.niche);
      setTopicsText(initialEngine.topicsCovered.join(', '));
      setCommunitiesText(initialEngine.targetCommunities.join(', '));
      setMonetization(initialEngine.monetization);
      setYieldNote(initialEngine.yieldNote);
      setSummary(initialEngine.summary);
      setTeamVoiceDirective(initialEngine.teamVoiceDirective);
      setInputLabel(initialEngine.inputLabel);
      setPlaceholder(initialEngine.placeholder);
      setPresetsText(initialEngine.presets.join('\n'));
    } else {
      const nextCode = getNextEngineCode(config);
      setCode(nextCode);
      setName('');
      setBaseArchetype('satire-commentary');
      setIconKey('sparkles');
      setAccentColor('#06b6d4');
      setNiche('');
      setTopicsText('');
      setCommunitiesText('');
      setMonetization('YouTube Shorts · High-Ticket Affiliate Links · Newsletter Funnel');
      setYieldNote('Custom Affiliate & AdSense');
      setSummary('');
      setTeamVoiceDirective(
        'Write with authentic subject-matter expertise, crisp short-form pacing, sharp hooks, and zero generic clichés.'
      );
      setInputLabel('Trending Topic or Angle');
      setPlaceholder('e.g. Enter a niche headline, gear release, or debate...');
      setPresetsText('');
    }
  }, [open, mode, initialEngine, config]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Engine name is required (for example: MUSIC, AI FILMMAKING, or SNEAKER ARCHIVE).');
      return;
    }

    const parsedTopics = topicsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedCommunities = communitiesText
      .split(',')
      .map((s) => s.trim().replace(/^r\//i, ''))
      .filter(Boolean);
    const parsedPresets = presetsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const cleanCode = code.trim() || getNextEngineCode(config);
    const cleanNiche =
      niche.trim() || (parsedTopics.length > 0 ? parsedTopics.join(' · ') : trimmedName);
    const engineId =
      mode === 'edit' && initialEngine ? initialEngine.id : slugifyEngineId(trimmedName);

    const payload: RevenueEngineDefinition = {
      id: engineId,
      code: cleanCode,
      name: trimmedName,
      shortLabel: `${cleanCode}. ${trimmedName}`,
      niche: cleanNiche,
      monetization:
        monetization.trim() || 'YouTube Shorts · Affiliate Links · Newsletter Funnel',
      yieldNote: yieldNote.trim() || 'Modular Revenue Stream',
      summary:
        summary.trim() ||
        `Dedicated multi-agent team covering ${parsedTopics.length > 0 ? parsedTopics.join(', ') : trimmedName}.`,
      baseArchetype: isBuiltIn && initialEngine ? initialEngine.baseArchetype : baseArchetype,
      topicsCovered: parsedTopics.length > 0 ? parsedTopics : [trimmedName],
      targetCommunities: parsedCommunities,
      teamVoiceDirective:
        teamVoiceDirective.trim() ||
        `Specialist studio crew for ${trimmedName}. Cover ${cleanNiche} with sharp insight and strong hooks.`,
      inputLabel: inputLabel.trim() || `${trimmedName} Topic or Story`,
      placeholder:
        placeholder.trim() || `e.g. Latest breaking story or gear launch in ${trimmedName}`,
      presets:
        parsedPresets.length > 0
          ? parsedPresets
          : [
              `Breaking trend in ${parsedTopics[0] ?? trimmedName} sparking heated community debate`,
              `Why the newest release in ${parsedTopics[1] ?? trimmedName} changes the game for creators`,
            ],
      iconKey,
      accentColor,
      isBuiltIn,
      enabled: true,
    };

    setSaving(true);
    setError(null);
    try {
      await onSaveEngine(payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save revenue engine.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialEngine || isBuiltIn || !onDeleteEngine) return;
    setDeleting(true);
    try {
      await onDeleteEngine(initialEngine.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete engine.');
    } finally {
      setDeleting(false);
    }
  };

  const handleReset = async () => {
    if (!initialEngine || !isBuiltIn || !onResetBuiltIn) return;
    const def = BUILT_IN_ENGINES.find((e) => e.id === initialEngine.id);
    if (!def) return;
    setSaving(true);
    try {
      await onResetBuiltIn(initialEngine.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="engine-editor-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#111827] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#0A0E17]"
              style={{ color: accentColor }}
            >
              <EngineIcon iconKey={iconKey} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-emerald-400">
                Modular Revenue Engine Studio
              </p>
              <h2
                id="engine-editor-title"
                className="truncate text-base font-bold text-slate-100"
              >
                {mode === 'create'
                  ? 'Create New Revenue Engine'
                  : `Edit Engine ${code}. ${name || initialEngine?.name}`}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-800 p-1.5 text-slate-400 hover:border-slate-600 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form with Scrollable Body + Pinned Footer */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Code + Name */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">Engine #</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.slice(0, 4))}
                placeholder="06"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-300">
                Engine Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. MUSIC, AI FILMMAKING, RETRO TECH"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Pipeline Archetype Blueprint */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">
                Pipeline Execution Blueprint
              </label>
              {isBuiltIn && (
                <span className="font-mono text-[11px] text-slate-500">
                  Built-in engine keeps its core pipeline blueprint
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ENGINE_ARCHETYPE_OPTIONS.map((arch) => {
                const selected = baseArchetype === arch.id;
                return (
                  <button
                    key={arch.id}
                    type="button"
                    disabled={isBuiltIn}
                    onClick={() => setBaseArchetype(arch.id)}
                    className={`rounded-md border p-3 text-left transition-colors ${
                      selected
                        ? 'border-emerald-500/70 bg-emerald-500/10'
                        : 'border-slate-800 bg-[#0A0E17] hover:border-slate-700'
                    } ${isBuiltIn ? 'opacity-70 cursor-not-allowed' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {arch.label}
                      </span>
                      {arch.isVideo && (
                        <span className="font-mono text-[10px] text-emerald-400 whitespace-nowrap shrink-0">
                          Video Ready
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{arch.outputType}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Icon + Accent Color */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">Studio Icon</label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ENGINE_ICON_OPTIONS.map((opt) => {
                  const active = iconKey === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setIconKey(opt.key)}
                      title={opt.label}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] transition-colors ${
                        active
                          ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-200'
                          : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      <EngineIcon iconKey={opt.key} className="h-3.5 w-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">Accent Color</label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {ENGINE_ACCENT_SWATCHES.map((sw) => {
                  const active = accentColor.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setAccentColor(sw.hex)}
                      title={sw.label}
                      className={`h-7 w-7 rounded-md border-2 transition-transform ${
                        active ? 'border-white scale-110' : 'border-slate-800 hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Topics Covered + Target Communities */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Topics Covered (comma-separated)
              </label>
              <input
                type="text"
                value={topicsText}
                onChange={(e) => setTopicsText(e.target.value)}
                placeholder="Electronic Music, Music Production, Futuristic Music Gear"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Target Communities (comma-separated)
              </label>
              <input
                type="text"
                value={communitiesText}
                onChange={(e) => setCommunitiesText(e.target.value)}
                placeholder="synthesizers, electronicmusic, WeAreTheMusicMakers"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Niche + Monetization + Yield Note */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Niche Headline
              </label>
              <input
                type="text"
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                placeholder="Electronic Music · Music Production · Futuristic Gear"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Yield / Revenue Note
              </label>
              <input
                type="text"
                value={yieldNote}
                onChange={(e) => setYieldNote(e.target.value)}
                placeholder="High-Ticket Synth & Gear Affiliates"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Monetization Channels &amp; Funnel
            </label>
            <input
              type="text"
              value={monetization}
              onChange={(e) => setMonetization(e.target.value)}
              placeholder="YouTube Shorts · Sweetwater & Amazon Gear Links · Sample Pack Funnel"
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Summary with AI Rewrite */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-300">
                Engine Description (shown on Homepage Card)
              </label>
              <AiRewriteButton
                currentText={summary}
                fieldLabel="Revenue Engine Summary"
                agentName="Studio Producer"
                agentRole="Executive Showrunner"
                context={`Engine: ${name} (${topicsText})`}
                onApply={(next) => setSummary(next)}
                onStateUpdate={onStateUpdate}
                compact
              />
            </div>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe what this studio team produces and how it makes money..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Team Voice & Prompt Directive with AI Rewrite */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-300">
                Team Voice &amp; Creative Directive (injected into every AI agent run)
              </label>
              <AiRewriteButton
                currentText={teamVoiceDirective}
                fieldLabel="Engine Team System Directive"
                agentName="Creative Director"
                agentRole="Writers Room Showrunner"
                context={`Engine: ${name} · Topics: ${topicsText}`}
                onApply={(next) => setTeamVoiceDirective(next)}
                onStateUpdate={onStateUpdate}
                compact
              />
            </div>
            <textarea
              rows={3}
              value={teamVoiceDirective}
              onChange={(e) => setTeamVoiceDirective(e.target.value)}
              placeholder="Tell your writers, critic, and creative director how this engine's team thinks, speaks, and monetizes..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Quick Starter Topic Presets */}
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Starter Topic Presets (one per line)
            </label>
            <textarea
              rows={3}
              value={presetsText}
              onChange={(e) => setPresetsText(e.target.value)}
              placeholder={`Why futuristic MPE synth controllers are replacing MIDI keyboards\nHow AI stem hardware is transforming live electronic sets`}
              className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}
          </div>

          {/* Pinned Footer Actions */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-[#0D1320] px-5 py-3.5">
            <div>
              {mode === 'edit' && !isBuiltIn && onDeleteEngine && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/60 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{deleting ? 'Deleting...' : 'Delete Engine'}</span>
                </button>
              )}
              {mode === 'edit' && isBuiltIn && onResetBuiltIn && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleReset()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset to Default</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>{mode === 'create' ? 'Create Engine' : 'Save Changes'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
