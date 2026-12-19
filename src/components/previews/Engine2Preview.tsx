import React, { useEffect, useState } from 'react';
import { Copy, Edit3, Loader2, Save } from 'lucide-react';
import type { Engine2Artifact, PipelineRun, StudioState } from '../../types.ts';
import { patchRunArtifactApi } from '../../lib/api.ts';
import { CreativeDirectionBanner } from '../CreativeDirectionBanner.tsx';
import { VoiceoverStudioSelector } from '../VoiceoverStudioSelector.tsx';
import { AiRewriteButton } from '../AiRewriteButton.tsx';
import type { GeminiVoiceName, VoiceoverTierId } from '../../lib/voiceoverCatalog.ts';
import { formatCameraMotionCue, pickBestBrowserVoice, type PromotePayload } from './shared.ts';

export const Engine2Preview: React.FC<{
  run?: PipelineRun;
  artifact: Engine2Artifact;
  onStateUpdate?: (next: StudioState) => void;
}> = ({ run, artifact, onStateUpdate }) => {
  const [boardLook, setBoardLook] = useState<'director-noir' | 'classic-print'>('director-noir');
  const [voTier, setVoTier] = useState<VoiceoverTierId>('gemini-flash-lite-tts');
  const [voPersona, setVoPersona] = useState<GeminiVoiceName>('Charon');
  const [editingComic, setEditingComic] = useState(false);
  const [scriptEdit, setScriptEdit] = useState(artifact.narrationScript);
  const [titleEdit, setTitleEdit] = useState(artifact.youtubeTitle);
  const [ctaEdit, setCtaEdit] = useState(artifact.posterPrintCta);
  const [savingComic, setSavingComic] = useState(false);

  useEffect(() => {
    setScriptEdit(artifact.narrationScript);
    setTitleEdit(artifact.youtubeTitle);
    setCtaEdit(artifact.posterPrintCta);
    setEditingComic(false);
  }, [run?.id, artifact.narrationScript, artifact.youtubeTitle, artifact.posterPrintCta]);

  const palette = artifact.creativeDirection?.palette ?? {
    bgPrimary: '#09090B',
    bgSecondary: '#18181B',
    accentPrimary: '#E11D48',
    accentSecondary: '#FBBF24',
    inkText: '#FAFAF9',
  };

  return (
    <div className="space-y-6">
      <CreativeDirectionBanner
        creativeDirection={artifact.creativeDirection}
        scriptPolish={artifact.scriptPolish}
      />

      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs text-slate-400">
              {artifact.eraAndTheme} · {artifact.wordCount} spoken words
            </p>
            <h3 className="mt-1 text-lg font-bold text-slate-100">{artifact.episodeTitle}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs text-emerald-400 whitespace-nowrap">
              6 Graphic Panels Ready
            </span>
            {run && onStateUpdate && (
              <button
                type="button"
                onClick={() => setEditingComic((v) => !v)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{editingComic ? 'Cancel' : 'Edit Script & AI'}</span>
              </button>
            )}
          </div>
        </div>

        {editingComic && run && onStateUpdate ? (
          <div className="space-y-3 rounded-md border border-emerald-500/30 bg-[#0A0E17] p-3.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-400">Narration Script</label>
                <AiRewriteButton
                  compact
                  currentText={scriptEdit}
                  fieldLabel="Vintage Comic Narration"
                  agentName="Otto Halftone"
                  agentRole="Comic Storyboarder"
                  context={`Episode: ${artifact.episodeTitle}`}
                  engineId="vintage-comic"
                  onApply={setScriptEdit}
                  onStateUpdate={onStateUpdate}
                />
              </div>
              <textarea
                rows={5}
                value={scriptEdit}
                onChange={(e) => setScriptEdit(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#111827] p-2.5 text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-400">YouTube Title</label>
                  <AiRewriteButton
                    compact
                    currentText={titleEdit}
                    fieldLabel="Comic YouTube Title"
                    engineId="vintage-comic"
                    onApply={setTitleEdit}
                    onStateUpdate={onStateUpdate}
                  />
                </div>
                <input
                  type="text"
                  value={titleEdit}
                  onChange={(e) => setTitleEdit(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-400">Print-on-Demand CTA</label>
                  <AiRewriteButton
                    compact
                    currentText={ctaEdit}
                    fieldLabel="Print-on-Demand CTA"
                    engineId="vintage-comic"
                    onApply={setCtaEdit}
                    onStateUpdate={onStateUpdate}
                  />
                </div>
                <input
                  type="text"
                  value={ctaEdit}
                  onChange={(e) => setCtaEdit(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingComic}
                onClick={async () => {
                  setSavingComic(true);
                  try {
                    const updated = await patchRunArtifactApi(
                      run.id,
                      {
                        narrationScript: scriptEdit.trim(),
                        youtubeTitle: titleEdit.trim(),
                        posterPrintCta: ctaEdit.trim(),
                      },
                      'Edited Vintage Comic narration & packaging.'
                    );
                    onStateUpdate(updated);
                    setEditingComic(false);
                  } finally {
                    setSavingComic(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {savingComic ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                <span>Save Comic Copy</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-slate-200">{artifact.narrationScript}</p>
            <p className="border-t border-slate-800 pt-3 font-mono text-xs text-slate-400">
              YouTube Title: <span className="text-slate-200">{artifact.youtubeTitle}</span> · Tags:{' '}
              {artifact.tags.join(', ')}
            </p>
          </>
        )}
      </div>

      <VoiceoverStudioSelector
        scriptText={artifact.narrationScript}
        engineId="vintage-comic"
        scriptPolish={artifact.scriptPolish}
        selectedTier={voTier}
        selectedVoice={voPersona}
        onTierChange={setVoTier}
        onVoiceChange={setVoPersona}
      />

      {/* 6-Panel Director Noir Manga / Classic Halftone Storyboard */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-200">
            6-Panel Visual Storyboard (FFmpeg Ken Burns Directives)
          </h4>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0A0E17] p-1">
              <button
                type="button"
                onClick={() => setBoardLook('director-noir')}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  boardLook === 'director-noir'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Director Noir Cut
              </button>
              <button
                type="button"
                onClick={() => setBoardLook('classic-print')}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  boardLook === 'classic-print'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Classic Halftone
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {artifact.panels.map((panel) =>
            boardLook === 'director-noir' ? (
              <div
                key={panel.panelNumber}
                className="relative flex flex-col justify-between overflow-hidden rounded-md border p-4"
                style={{
                  background: `linear-gradient(160deg, ${palette.bgPrimary} 0%, ${palette.bgSecondary} 100%)`,
                  borderColor: `${palette.accentPrimary}50`,
                }}
              >
                {/* Halftone / brutalist corner accent */}
                <div
                  className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rotate-45 opacity-20"
                  style={{ backgroundColor: palette.accentPrimary }}
                />
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span style={{ color: palette.accentPrimary }} className="font-bold whitespace-nowrap shrink-0">
                      PANEL 0{panel.panelNumber}
                    </span>
                    <span className="truncate text-slate-400" title={panel.cameraMotion}>
                      {formatCameraMotionCue(panel.cameraMotion)}
                    </span>
                  </div>

                  <div
                    className="border-y py-1.5 text-xs font-semibold tracking-wide"
                    style={{
                      borderColor: `${palette.accentSecondary}45`,
                      color: palette.accentSecondary,
                    }}
                  >
                    {panel.narrationBanner}
                  </div>

                  <p className="text-xs leading-relaxed text-slate-300">
                    {panel.sceneDescription}
                  </p>
                </div>

                <div
                  className="relative z-10 mt-3 rounded border bg-black/55 p-3"
                  style={{ borderColor: `${palette.accentPrimary}45` }}
                >
                  <p
                    className="font-mono text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: palette.accentPrimary }}
                  >
                    {panel.speaker}
                  </p>
                  <p className="mt-1 text-xs font-semibold leading-snug text-slate-100">
                    "{panel.speechBubble}"
                  </p>
                </div>
              </div>
            ) : (
              <div
                key={panel.panelNumber}
                className="comic-paper relative flex flex-col justify-between rounded border-2 border-slate-900 p-3.5 text-slate-900 shadow-sm"
              >
                <div className="comic-halftone pointer-events-none absolute inset-0 opacity-35" />
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] font-semibold text-slate-800">
                    <span className="whitespace-nowrap shrink-0">PANEL 0{panel.panelNumber}</span>
                    <span className="truncate" title={panel.cameraMotion}>
                      {formatCameraMotionCue(panel.cameraMotion)}
                    </span>
                  </div>

                  <div className="rounded-sm bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-amber-100">
                    {panel.narrationBanner}
                  </div>

                  <p className="text-xs leading-relaxed text-slate-800">
                    {panel.sceneDescription}
                  </p>
                </div>

                <div className="relative z-10 mt-3 rounded-lg border-2 border-slate-900 bg-white/95 p-2.5">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    {panel.speaker}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold leading-snug text-slate-950">
                    "{panel.speechBubble}"
                  </p>
                </div>
              </div>
            )
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 text-xs text-slate-300">
          <span className="font-medium text-emerald-400">Print-on-Demand Funnel CTA:</span>{' '}
          {artifact.posterPrintCta}
        </div>
      </div>
    </div>
  );
};

