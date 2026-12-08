import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  Loader2,
  Play,
  Rocket,
  Sliders,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import type {
  EngineId,
  OnlineChannelId,
  PipelineRun,
  StudioConfig,
  StudioState,
} from '../types.ts';
import {
  CREATION_QUALITY_PRESETS,
  CREATION_TEAM_PRESETS,
  ONLINE_CHANNELS,
  PREMADE_CREATION_DEFAULTS,
  type CreationQualityPresetId,
  type CreationTeamPresetId,
  type PremadeCreationBrief,
} from '../lib/videoLibraryMeta.ts';
import { getAllStudioEngines, resolveStudioEngine } from '../lib/engineRegistry.ts';
import { runEnginePipelineStreamApi, updateRunOnlinePostsApi } from '../lib/api.ts';
import { useProcessEta } from '../lib/processEta.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { InlineCardVideoPlayer } from './InlineCardVideoPlayer.tsx';

interface VideoLibraryCreationTabProps {
  config: StudioConfig;
  onStateUpdate: (next: StudioState) => void;
  onOpenInManualEditor: (payload: {
    runId?: string;
    engineId?: EngineId;
    subject?: string;
    angle?: string;
  }) => void;
  onGoToOnlineTab: () => void;
  onPlayRunInSuite: (runId: string) => void;
}

export const VideoLibraryCreationTab: React.FC<VideoLibraryCreationTabProps> = ({
  config,
  onStateUpdate,
  onOpenInManualEditor,
  onGoToOnlineTab,
  onPlayRunInSuite,
}) => {
  const engines = useMemo(
    () => getAllStudioEngines(config).filter((e) => e.enabled !== false),
    [config]
  );
  const activeHiredCount = (config.hiredAgents ?? []).filter((a) => a.active).length;

  // Collapsible segments
  const [premadeOpen, setPremadeOpen] = useState(true);
  const [goAutoOpen, setGoAutoOpen] = useState(true);

  // Go Auto selector settings
  const [selectedEngine, setSelectedEngine] = useState<EngineId>(
    engines[0]?.id ?? 'satire-commentary'
  );
  const [teamPreset, setTeamPreset] = useState<CreationTeamPresetId>('core');
  const [qualityPreset, setQualityPreset] = useState<CreationQualityPresetId>('default');
  const [postChannels, setPostChannels] = useState<OnlineChannelId[]>(['youtubeShorts']);
  const [draftOnly, setDraftOnly] = useState(false);
  const [subject, setSubject] = useState('');
  const [angleNotes, setAngleNotes] = useState('');

  // Execution state
  const [running, setRunning] = useState(false);
  const [runningLabel, setRunningLabel] = useState('');
  const [progress, setProgress] = useState(0);
  const [stepLabel, setStepLabel] = useState('');
  const [stepDetail, setStepDetail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdRun, setCreatedRun] = useState<PipelineRun | null>(null);
  const [createdPostedChannels, setCreatedPostedChannels] = useState<OnlineChannelId[]>([]);
  const [playingCreated, setPlayingCreated] = useState(false);

  const selectedQualityMeta =
    CREATION_QUALITY_PRESETS.find((q) => q.id === qualityPreset) ?? CREATION_QUALITY_PRESETS[0];
  const selectedTeamMeta =
    CREATION_TEAM_PRESETS.find((t) => t.id === teamPreset) ?? CREATION_TEAM_PRESETS[0];

  const genEta = useProcessEta(running, selectedQualityMeta.etaMs, progress);

  const togglePostChannel = (id: OnlineChannelId) => {
    setDraftOnly(false);
    setPostChannels((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const triggerGoAutoChain = async (override?: {
    engineId: EngineId;
    topicTitle: string;
    angle: string;
    team: CreationTeamPresetId;
    quality: CreationQualityPresetId;
    channels: OnlineChannelId[];
    sourceCommunity?: string;
    label: string;
  }) => {
    const engId = override?.engineId ?? selectedEngine;
    const eng = resolveStudioEngine(engId, config);
    const topicTitle = (
      override?.topicTitle ||
      subject.trim() ||
      eng.presets[0] ||
      `Studio ${eng.name} Breakthrough`
    ).trim();
    const tPreset =
      CREATION_TEAM_PRESETS.find((t) => t.id === (override?.team ?? teamPreset)) ??
      selectedTeamMeta;
    const qPreset =
      CREATION_QUALITY_PRESETS.find((q) => q.id === (override?.quality ?? qualityPreset)) ??
      selectedQualityMeta;
    const targetChannels = override
      ? override.channels
      : draftOnly
        ? []
        : postChannels;

    setRunning(true);
    setRunningLabel(override?.label ?? 'Go Auto Full Generation Chain');
    setProgress(6);
    setStepLabel('Dispatching studio crew...');
    setStepDetail(`${tPreset.label} · ${qPreset.label}`);
    setErrorMsg(null);
    setCreatedRun(null);
    setCreatedPostedChannels([]);
    setPlayingCreated(false);

    try {
      const combinedSnippet = [
        override?.angle ?? angleNotes.trim(),
        `Team directive: ${tPreset.directive}`,
      ]
        .filter(Boolean)
        .join(' | ');

      const result = await runEnginePipelineStreamApi(
        {
          engineId: engId,
          topicTitle,
          topicSnippet: combinedSnippet,
          sourceCommunity: override?.sourceCommunity ?? 'Studio Go Auto',
          bypassDailyCap: true,
          qualityTier: qPreset.qualityTier,
          productionDial: qPreset.productionDial,
        },
        (ev) => {
          if (typeof ev.progress === 'number') setProgress(ev.progress);
          if (ev.step) setStepLabel(ev.step);
          if (ev.detail) setStepDetail(ev.detail);
        }
      );

      let latestState = result.state;
      let finalRun = result.run;

      if (targetChannels.length > 0) {
        setStepLabel('Deploying to selected online channels...');
        setProgress(96);
        latestState = await updateRunOnlinePostsApi(result.run.id, {
          action: 'publish',
          channels: targetChannels,
          note: `Auto-deployed via Go Auto (${tPreset.label} · ${qPreset.label}).`,
        });
        finalRun = latestState.runs.find((r) => r.id === result.run.id) ?? result.run;
        setCreatedPostedChannels(targetChannels);
      }

      onStateUpdate(latestState);
      setCreatedRun(finalRun);
      setProgress(100);
      setStepLabel('Production Complete');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Go Auto generation failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleLoadPremade = (brief: PremadeCreationBrief) => {
    setSelectedEngine(brief.engineId);
    setSubject(brief.subject);
    setAngleNotes(brief.angle);
    setTeamPreset(brief.teamPreset);
    setQualityPreset(brief.qualityPreset);
    setDraftOnly(false);
    setPostChannels(brief.defaultChannels);
    setGoAutoOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Collapsible Segment 01: Premade Defaults Ready for Review or Deployment */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => setPremadeOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2">
            {premadeOpen ? (
              <ChevronDown className="h-4 w-4 text-emerald-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-500" />
            )}
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <div>
              <span className="text-xs font-semibold text-slate-100">
                Premade Defaults — Loaded &amp; Ready for Review or 1-Click Deployment
              </span>
              <p className="text-[11px] text-slate-400">
                Pre-configured hooks, studio crews, quality targets, and social channels ready to launch immediately.
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] text-emerald-400 tabular-nums shrink-0">
            {PREMADE_CREATION_DEFAULTS.length} ready
          </span>
        </button>

        {premadeOpen && (
          <div className="border-t border-slate-800 p-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {PREMADE_CREATION_DEFAULTS.map((brief) => {
              const eng = resolveStudioEngine(brief.engineId, config);
              const qMeta =
                CREATION_QUALITY_PRESETS.find((q) => q.id === brief.qualityPreset) ??
                CREATION_QUALITY_PRESETS[0];
              const tMeta =
                CREATION_TEAM_PRESETS.find((t) => t.id === brief.teamPreset) ??
                CREATION_TEAM_PRESETS[0];

              return (
                <div
                  key={brief.id}
                  className="flex flex-col justify-between rounded-md border border-slate-800 bg-[#111827] p-3.5 space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span className="text-emerald-400">{eng.shortLabel}</span>
                      <span className="text-slate-400 tabular-nums">
                        {qMeta.label} · {qMeta.etaLabel}
                      </span>
                    </div>
                    <h4 className="text-xs font-semibold text-slate-100 leading-snug">
                      {brief.title}
                    </h4>
                    <p className="line-clamp-2 text-[11px] text-slate-400 leading-relaxed">
                      {brief.subject}
                    </p>
                    <p className="text-[10px] font-mono text-slate-500">
                      Team: {tMeta.label} · Post to:{' '}
                      {brief.defaultChannels
                        .map((c) => ONLINE_CHANNELS.find((o) => o.id === c)?.shortLabel ?? c)
                        .join(', ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/80">
                    <button
                      type="button"
                      disabled={running}
                      onClick={() =>
                        void triggerGoAutoChain({
                          engineId: brief.engineId,
                          topicTitle: brief.subject,
                          angle: brief.angle,
                          team: brief.teamPreset,
                          quality: brief.qualityPreset,
                          channels: brief.defaultChannels,
                          sourceCommunity: brief.sourceCommunity,
                          label: `Deploying "${brief.title}"`,
                        })
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <Rocket className="h-3 w-3" />
                      <span>Deploy Now</span>
                    </button>

                    <button
                      type="button"
                      disabled={running}
                      onClick={() => handleLoadPremade(brief)}
                      className="rounded border border-slate-700 bg-[#0A0E17] px-2 py-1.5 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap"
                    >
                      Review Settings
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onOpenInManualEditor({
                          engineId: brief.engineId,
                          subject: brief.subject,
                          angle: brief.angle,
                        })
                      }
                      title="Open in Manual Editor"
                      className="rounded border border-slate-700 bg-[#0A0E17] p-1.5 text-slate-400 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Segment 02: Go Auto Full Gen Chain */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => setGoAutoOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2">
            {goAutoOpen ? (
              <ChevronDown className="h-4 w-4 text-emerald-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-500" />
            )}
            <Zap className="h-4 w-4 text-amber-400" />
            <div>
              <span className="text-xs font-semibold text-slate-100">
                Go Auto — Full Generation &amp; Deployment Chain
              </span>
              <p className="text-[11px] text-slate-400">
                Configure team, quality, and destinations, then trigger the complete script → critic → creative director → publish chain.
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
            ETA {selectedQualityMeta.etaLabel} · {selectedQualityMeta.costNote}
          </span>
        </button>

        {goAutoOpen && (
          <div className="border-t border-slate-800 p-4 space-y-4">
            {/* Selector Grid: Engine, Team, Quality */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Studio Engine
                </label>
                <select
                  value={selectedEngine}
                  onChange={(e) => setSelectedEngine(e.target.value as EngineId)}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {engines.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.code}. {eng.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1 text-[11px] font-medium text-slate-400 mb-1">
                  <Users className="h-3 w-3 text-cyan-400" />
                  <span>
                    Team ({activeHiredCount > 0 ? `+${activeHiredCount} hired active` : 'Core ready'})
                  </span>
                </label>
                <select
                  value={teamPreset}
                  onChange={(e) => setTeamPreset(e.target.value as CreationTeamPresetId)}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {CREATION_TEAM_PRESETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-slate-500">{selectedTeamMeta.summary}</p>
              </div>

              <div>
                <label className="flex items-center gap-1 text-[11px] font-medium text-slate-400 mb-1">
                  <Sliders className="h-3 w-3 text-amber-400" />
                  <span>Quality &amp; Budget</span>
                </label>
                <select
                  value={qualityPreset}
                  onChange={(e) => setQualityPreset(e.target.value as CreationQualityPresetId)}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {CREATION_QUALITY_PRESETS.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label} ({q.costNote} · {q.etaLabel})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Subject & Optional Angle */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-medium text-slate-400">
                    Subject / Topic (blank uses engine default)
                  </label>
                  <FieldIdeaButton
                    fieldType="topic"
                    engineId={selectedEngine}
                    currentValue={subject}
                    label="Suggest Subject"
                    onApply={(val) => setSubject(val)}
                  />
                </div>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={resolveStudioEngine(selectedEngine, config).placeholder}
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Creative Angle / Direction (optional)
                </label>
                <input
                  type="text"
                  value={angleNotes}
                  onChange={(e) => setAngleNotes(e.target.value)}
                  placeholder="e.g. Fast-paced deadpan roast, emphasize hardware absurdity..."
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Post To Destinations */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400">Post To Destinations</span>
                <button
                  type="button"
                  onClick={() => {
                    setDraftOnly((v) => !v);
                    if (!draftOnly) setPostChannels([]);
                  }}
                  className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    draftOnly
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {draftOnly ? '✓ Studio Draft Only' : 'Save as Draft Only'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {ONLINE_CHANNELS.map((ch) => {
                  const active = !draftOnly && postChannels.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => togglePostChannel(ch.id)}
                      className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? ch.accentClass
                          : 'border-slate-800 bg-[#111827] text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {active ? `✓ ${ch.label}` : ch.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary Trigger Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
              <div className="text-[11px] text-slate-400">
                {(config.rejectedLessons?.length ?? 0) > 0 ? (
                  <span className="text-emerald-400">
                    {config.rejectedLessons?.length} learned rejection rule
                    {config.rejectedLessons?.length === 1 ? '' : 's'} active in prompt memory
                  </span>
                ) : (
                  <span>Full streaming Gemini pipeline · Critic Gate ≥ 8/10</span>
                )}
              </div>

              <button
                type="button"
                disabled={running}
                onClick={() => void triggerGoAutoChain()}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors"
              >
                {running ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="tabular-nums">
                      Running {progress}% · {genEta.compactEta}
                    </span>
                  </>
                ) : (
                  <>
                    <Rocket className="h-3.5 w-3.5" />
                    <span>
                      Go Auto — Trigger Full Gen Chain ({selectedQualityMeta.etaLabel})
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Live Progress & ETA Bar */}
            {running && (
              <div className="rounded-md border border-emerald-500/30 bg-[#111827] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-300">
                    {runningLabel}: {stepLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-300 tabular-nums">
                    <Clock className="h-3 w-3" />
                    <span>
                      {progress}% · ETA {genEta.etaLabel}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, progress))}%` }}
                  />
                </div>
                {stepDetail && <p className="text-[11px] text-slate-400">{stepDetail}</p>}
              </div>
            )}

            {errorMsg && (
              <div className="rounded-md border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                {errorMsg}
              </div>
            )}

            {/* Newly Completed Run Preview */}
            {createdRun && !running && (
              <div className="rounded-md border border-emerald-500/40 bg-[#111827] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      Ready: {createdRun.topicTitle} (Critic {createdRun.finalScore}/10)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPlayingCreated((v) => !v)}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      <Play className="h-3 w-3" />
                      <span>{playingCreated ? 'Close Player' : 'Play Here'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenInManualEditor({ runId: createdRun.id })}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/50"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Polish in Manual Editor</span>
                    </button>
                    {createdPostedChannels.length > 0 && (
                      <button
                        type="button"
                        onClick={onGoToOnlineTab}
                        className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20"
                      >
                        <span>Track Live Online →</span>
                      </button>
                    )}
                  </div>
                </div>

                {playingCreated && (
                  <div className="mx-auto max-w-xl overflow-hidden rounded border border-slate-800">
                    <InlineCardVideoPlayer
                      run={createdRun}
                      autoPlay
                      onClose={() => setPlayingCreated(false)}
                      onExpandToSuite={() => onPlayRunInSuite(createdRun.id)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
