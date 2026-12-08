import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Loader2,
  Mic,
  RefreshCw,
  Save,
  Sparkles,
  ThumbsDown,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AgentRejectionLesson,
  EngineId,
  OnlineChannelId,
  PipelineRun,
  StudioConfig,
  StudioState,
} from '../types.ts';
import {
  buildRejectionAvoidRule,
  CREATION_QUALITY_PRESETS,
  CREATION_TEAM_PRESETS,
  ONLINE_CHANNELS,
  PREMADE_CREATION_DEFAULTS,
  REJECTION_REASON_CHIPS,
  type CreationQualityPresetId,
  type CreationTeamPresetId,
} from '../lib/videoLibraryMeta.ts';
import { getAllStudioEngines, resolveStudioEngine } from '../lib/engineRegistry.ts';
import { extractEditableFields, getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import {
  runEnginePipelineStreamApi,
  updateRunContentApi,
  updateRunLifecycleApi,
  updateRunOnlinePostsApi,
  updateRunReviewStatusApi,
} from '../lib/api.ts';
import { useProcessEta } from '../lib/processEta.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';
import { InlineCardVideoPlayer } from './InlineCardVideoPlayer.tsx';

export interface ManualEditorSeed {
  runId?: string;
  engineId?: EngineId;
  subject?: string;
  angle?: string;
  nonce: number;
}

interface VideoLibraryEditorTabProps {
  runs: PipelineRun[];
  config: StudioConfig;
  seed?: ManualEditorSeed | null;
  onStateUpdate: (next: StudioState) => void;
  onSaveConfig?: (patch: Partial<StudioConfig>) => Promise<void> | void;
  onPlayRunInSuite: (runId: string) => void;
  onGoToOnlineTab: () => void;
}

type SegmentId = 'brief' | 'script' | 'voice' | 'preview' | 'memory';

export const VideoLibraryEditorTab: React.FC<VideoLibraryEditorTabProps> = ({
  runs,
  config,
  seed,
  onStateUpdate,
  onSaveConfig,
  onPlayRunInSuite,
  onGoToOnlineTab,
}) => {
  const engines = useMemo(
    () => getAllStudioEngines(config).filter((e) => e.enabled !== false),
    [config]
  );
  const activeRuns = useMemo(
    () => runs.filter((r) => !r.trashedAt && !r.archivedAt),
    [runs]
  );

  // Selected project or fresh subject state
  const [activeRunId, setActiveRunId] = useState<string>(activeRuns[0]?.id ?? '');
  const [engineId, setEngineId] = useState<EngineId>(
    activeRuns[0]?.engineId ?? engines[0]?.id ?? 'satire-commentary'
  );
  const [subject, setSubject] = useState<string>(activeRuns[0]?.topicTitle ?? '');
  const [angleNotes, setAngleNotes] = useState<string>('');
  const [teamPreset, setTeamPreset] = useState<CreationTeamPresetId>('core');
  const [qualityPreset, setQualityPreset] = useState<CreationQualityPresetId>('default');
  const [voiceDirection, setVoiceDirection] = useState<string>(
    'Crisp deadpan delivery, 1.06x pace, punchy pauses before each reveal.'
  );
  const [visualNotes, setVisualNotes] = useState<string>(
    'High-contrast kinetic subtitles with bold scene beats every 3 seconds.'
  );

  // Collapsible single-task segments (all individually collapsible!)
  const [openSegments, setOpenSegments] = useState<Record<SegmentId, boolean>>({
    brief: true,
    script: true,
    voice: false,
    preview: true,
    memory: false,
  });

  // Inline editable copy state for Segment 02
  const activeRun = useMemo(
    () => runs.find((r) => r.id === activeRunId && !r.trashedAt) ?? null,
    [activeRunId, runs]
  );
  const extracted = useMemo(
    () => (activeRun ? extractEditableFields(activeRun) : null),
    [activeRun]
  );

  const [editTitle, setEditTitle] = useState('');
  const [editHook, setEditHook] = useState('');
  const [editBody, setEditBody] = useState('');

  // Async states
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState(0);
  const [genStep, setGenStep] = useState('');
  const [savingEdits, setSavingEdits] = useState(false);
  const [verdictBusy, setVerdictBusy] = useState<'approve' | 'reject' | 'delete' | 'deploy' | null>(
    null
  );

  // Rejection learning drawer state
  const [rejectOpen, setRejectOpen] = useState(false);
  const [selectedRejectChips, setSelectedRejectChips] = useState<string[]>(['generic-slop']);
  const [rejectNote, setRejectNote] = useState('');
  const [lastLearnedLesson, setLastLearnedLesson] = useState<AgentRejectionLesson | null>(null);
  const [deployChannels, setDeployChannels] = useState<OnlineChannelId[]>(['youtubeShorts']);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const qualityMeta =
    CREATION_QUALITY_PRESETS.find((q) => q.id === qualityPreset) ?? CREATION_QUALITY_PRESETS[0];
  const teamMeta =
    CREATION_TEAM_PRESETS.find((t) => t.id === teamPreset) ?? CREATION_TEAM_PRESETS[0];

  const genEta = useProcessEta(generating, qualityMeta.etaMs, genProgress);
  const saveEta = useProcessEta(savingEdits || verdictBusy !== null, 2500);

  // Hydrate from incoming seed (Edit / Remix / Load Premade)
  useEffect(() => {
    if (!seed) return;
    if (seed.runId) {
      const found = runs.find((r) => r.id === seed.runId);
      if (found) {
        setActiveRunId(found.id);
        setEngineId(found.engineId);
        setSubject(found.topicTitle);
        setOpenSegments({
          brief: false,
          script: true,
          voice: false,
          preview: true,
          memory: false,
        });
      }
    } else if (seed.subject) {
      setActiveRunId('');
      if (seed.engineId) setEngineId(seed.engineId);
      setSubject(seed.subject);
      setAngleNotes(seed.angle ?? '');
      setOpenSegments({
        brief: true,
        script: false,
        voice: false,
        preview: false,
        memory: false,
      });
    }
    setRejectOpen(false);
    setNotice(null);
    setErrorMsg(null);
  }, [seed, runs]);

  // Sync editable draft fields when activeRun changes
  useEffect(() => {
    if (extracted) {
      setEditTitle(extracted.title);
      setEditHook(extracted.hook);
      setEditBody(extracted.body);
    } else {
      setEditTitle('');
      setEditHook('');
      setEditBody('');
    }
  }, [activeRun?.id, extracted?.title, extracted?.hook, extracted?.body]);

  const toggleSegment = (id: SegmentId) => {
    setOpenSegments((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setAllSegments = (open: boolean) => {
    setOpenSegments({
      brief: open,
      script: open,
      voice: open,
      preview: open,
      memory: open,
    });
  };

  const handleGenerateOrRemake = async (extraDirection?: string) => {
    const cleanSubject = subject.trim();
    if (!cleanSubject) {
      setErrorMsg('Choose or enter a subject first before generating a draft.');
      setOpenSegments((prev) => ({ ...prev, brief: true }));
      return;
    }

    setGenerating(true);
    setGenProgress(8);
    setGenStep('Briefing writers room with rejection memory...');
    setErrorMsg(null);
    setNotice(null);
    setRejectOpen(false);

    try {
      const combinedAngle = [
        angleNotes.trim(),
        `Team: ${teamMeta.directive}`,
        voiceDirection.trim() ? `Voice & pacing: ${voiceDirection.trim()}` : '',
        visualNotes.trim() ? `Visual direction: ${visualNotes.trim()}` : '',
        extraDirection?.trim() ? `CRITICAL REMAKE FIX: ${extraDirection.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const result = await runEnginePipelineStreamApi(
        {
          engineId,
          topicTitle: cleanSubject,
          topicSnippet: combinedAngle,
          sourceCommunity: 'Manual Colab Editor',
          bypassDailyCap: true,
          qualityTier: qualityMeta.qualityTier,
          productionDial: qualityMeta.productionDial,
        },
        (ev) => {
          if (typeof ev.progress === 'number') setGenProgress(ev.progress);
          if (ev.step) setGenStep(ev.step);
        }
      );

      onStateUpdate(result.state);
      setActiveRunId(result.run.id);
      setNotice(
        `Draft ready (Critic ${result.run.finalScore}/10). Review & polish below or preview in Segment 04.`
      );
      setOpenSegments((prev) => ({
        ...prev,
        brief: false,
        script: true,
        preview: true,
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Draft generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveCopyEdits = async () => {
    if (!activeRun) return;
    setSavingEdits(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const next = await updateRunContentApi(activeRun.id, {
        title: editTitle,
        hook: editHook,
        body: editBody,
      });
      onStateUpdate(next);
      setNotice('Draft edits saved and synced to the live video preview.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save edits.');
    } finally {
      setSavingEdits(false);
    }
  };

  const handleApprove = async () => {
    if (!activeRun) return;
    setVerdictBusy('approve');
    setErrorMsg(null);
    setNotice(null);
    try {
      const next = await updateRunReviewStatusApi(
        activeRun.id,
        'approved',
        'Approved from Manual Editing / Colab Final Draft Gate'
      );
      onStateUpdate(next);
      setNotice('Final draft approved! Ready to deploy online or export.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not approve draft.');
    } finally {
      setVerdictBusy(null);
    }
  };

  const handleDeployApprovedOnline = async () => {
    if (!activeRun || deployChannels.length === 0) return;
    setVerdictBusy('deploy');
    setErrorMsg(null);
    setNotice(null);
    try {
      const next = await updateRunOnlinePostsApi(activeRun.id, {
        action: 'publish',
        channels: deployChannels,
        note: 'Deployed from Manual Editor Final Draft Gate.',
      });
      onStateUpdate(next);
      setNotice('Deployed online & added to Online & Live performance tracking.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not deploy online.');
    } finally {
      setVerdictBusy(null);
    }
  };

  const handleConfirmRejectAndLearn = async () => {
    if (!activeRun) return;
    setVerdictBusy('reject');
    setErrorMsg(null);
    setNotice(null);
    try {
      const reasonLabels = REJECTION_REASON_CHIPS.filter((c) =>
        selectedRejectChips.includes(c.id)
      ).map((c) => c.label);
      const avoidRule = buildRejectionAvoidRule(selectedRejectChips, rejectNote);
      const lesson: AgentRejectionLesson = {
        id: `rej-${Date.now().toString(36)}`,
        engineId: activeRun.engineId,
        topicTitle: activeRun.topicTitle,
        reasonTags: reasonLabels.length > 0 ? reasonLabels : ['Rejected draft'],
        note: rejectNote.trim().slice(0, 220),
        avoidRule: avoidRule.slice(0, 320),
        createdAt: new Date().toISOString(),
      };

      const nextLessons = [lesson, ...(config.rejectedLessons ?? [])].slice(0, 40);
      if (onSaveConfig) {
        await onSaveConfig({ rejectedLessons: nextLessons });
      }

      const next = await updateRunReviewStatusApi(
        activeRun.id,
        'draft',
        `Rejected & learned (${lesson.reasonTags.join(', ')}): ${rejectNote.trim() || 'Sent back for remake'}`
      );
      onStateUpdate(next);
      setLastLearnedLesson(lesson);
      setRejectOpen(false);
      setRejectNote('');
      setNotice(
        'Draft rejected & lesson saved to Agent Rejection Memory. Future runs & remakes will automatically avoid this pattern.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record rejection lesson.');
    } finally {
      setVerdictBusy(null);
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    if (!onSaveConfig) return;
    const nextLessons = (config.rejectedLessons ?? []).filter((l) => l.id !== lessonId);
    await onSaveConfig({ rejectedLessons: nextLessons });
  };

  const handleDeleteDraft = async () => {
    if (!activeRun) return;
    setVerdictBusy('delete');
    setErrorMsg(null);
    try {
      const next = await updateRunLifecycleApi(activeRun.id, 'trash');
      onStateUpdate(next);
      const remaining = next.runs.filter((r) => !r.trashedAt && !r.archivedAt);
      setActiveRunId(remaining[0]?.id ?? '');
      setNotice('Moved draft to 3-day Trash.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to move draft to trash.');
    } finally {
      setVerdictBusy(null);
    }
  };

  const lessons = config.rejectedLessons ?? [];
  const wordCount = editBody.trim().split(/\s+/).filter(Boolean).length;
  const estRuntimeSec = Math.max(8, Math.round(wordCount / 2.6));
  const reviewStatus = activeRun ? getEffectiveReviewStatus(activeRun) : null;
  const isApproved = reviewStatus === 'approved' || reviewStatus === 'locked';

  return (
    <div className="space-y-3">
      {/* Top Subject Picker & Organize Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 bg-[#0A0E17] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <span className="font-mono text-[11px] font-semibold text-cyan-300 shrink-0">
            ACTIVE WORKSPACE:
          </span>
          <select
            value={activeRunId}
            onChange={(e) => {
              const id = e.target.value;
              setActiveRunId(id);
              const found = activeRuns.find((r) => r.id === id);
              if (found) {
                setEngineId(found.engineId);
                setSubject(found.topicTitle);
              }
            }}
            className="min-w-[200px] max-w-sm flex-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="">+ New Custom Subject (Start Fresh)</option>
            {activeRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.topicTitle.slice(0, 65)} ({resolveStudioEngine(r.engineId, config).shortLabel} · {r.finalScore}/10)
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAllSegments(true)}
            className="rounded border border-slate-800 bg-[#111827] px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={() => setAllSegments(false)}
            className="rounded border border-slate-800 bg-[#111827] px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600"
          >
            Collapse All
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-950/25 px-3.5 py-2 text-xs text-emerald-200">
          <span>{notice}</span>
          {lastLearnedLesson && (
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateOrRemake(lastLearnedLesson.avoidRule)}
              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Remake Now With Lesson Applied</span>
            </button>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-md border border-red-500/40 bg-red-950/30 px-3.5 py-2 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {/* =================================================================== */}
      {/* SEGMENT 01 · SUBJECT, TEAM & CREATIVE BRIEF (COLLAPSIBLE)            */}
      {/* =================================================================== */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSegment('brief')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {openSegments.brief ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
            )}
            <span className="font-mono text-[11px] font-bold text-emerald-400">01</span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100">
                Subject, Team &amp; Creative Brief
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {subject.trim()
                  ? `${resolveStudioEngine(engineId, config).shortLabel} · ${subject.trim()}`
                  : 'Pick a subject or premade brief to start collaborating'}
              </p>
            </div>
          </div>
          <span className="font-mono text-[10px] text-slate-400 shrink-0">
            {activeRun ? 'Loaded' : 'Step 1'}
          </span>
        </button>

        {openSegments.brief && (
          <div className="border-t border-slate-800 p-4 space-y-3">
            {/* Quick Premade Subject Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Quick subjects:</span>
              {PREMADE_CREATION_DEFAULTS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setActiveRunId('');
                    setEngineId(p.engineId);
                    setSubject(p.subject);
                    setAngleNotes(p.angle);
                  }}
                  className="rounded border border-slate-800 bg-[#111827] px-2 py-0.5 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
                >
                  {p.title}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Engine</label>
                <select
                  value={engineId}
                  onChange={(e) => setEngineId(e.target.value as EngineId)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {engines.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.code}. {eng.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Team</label>
                <select
                  value={teamPreset}
                  onChange={(e) => setTeamPreset(e.target.value as CreationTeamPresetId)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {CREATION_TEAM_PRESETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Quality</label>
                <select
                  value={qualityPreset}
                  onChange={(e) => setQualityPreset(e.target.value as CreationQualityPresetId)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {CREATION_QUALITY_PRESETS.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label} ({q.etaLabel})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] text-slate-400">Subject / Topic</label>
                <FieldIdeaButton
                  fieldType="topic"
                  engineId={engineId}
                  currentValue={subject}
                  label="Brainstorm Subject"
                  onApply={(val) => setSubject(val)}
                />
              </div>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Enter the story, controversy, product, or beat you want to produce..."
                className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Angle / Colab Notes (optional)
              </label>
              <textarea
                rows={2}
                value={angleNotes}
                onChange={(e) => setAngleNotes(e.target.value)}
                placeholder="Tone, must-hit punchline, specific facts, or things to emphasize..."
                className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">
                {lessons.length > 0
                  ? `${lessons.length} learned rejection rule${lessons.length === 1 ? '' : 's'} will guide this draft`
                  : 'Generates a fresh draft ready to edit in Segment 02'}
              </span>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerateOrRemake()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="tabular-nums">
                      Generating {genProgress}% · {genEta.compactEta}
                    </span>
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>
                      {activeRun ? 'Generate Fresh Draft' : 'Generate First Draft'} ({qualityMeta.etaLabel})
                    </span>
                  </>
                )}
              </button>
            </div>

            {generating && (
              <div className="rounded border border-emerald-500/30 bg-[#111827] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-emerald-300 font-medium">{genStep}</span>
                  <span className="inline-flex items-center gap-1 font-mono text-cyan-300 tabular-nums">
                    <Clock className="h-3 w-3" />
                    {genProgress}% · ETA {genEta.etaLabel}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${Math.max(5, Math.min(100, genProgress))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* SEGMENT 02 · SCRIPT, HOOK & STORYBOARD COLAB (COLLAPSIBLE)           */}
      {/* =================================================================== */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSegment('script')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {openSegments.script ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
            )}
            <span className="font-mono text-[11px] font-bold text-emerald-400">02</span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100">
                Script, Hook &amp; Storyboard Collaboration
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {activeRun
                  ? `${wordCount} words · ~0:${String(estRuntimeSec).padStart(2, '0')} runtime · Rev v${activeRun.revision ?? 1}`
                  : 'Generate or pick a project to edit script and hooks with AI Rewrite'}
              </p>
            </div>
          </div>
          <span className="font-mono text-[10px] text-slate-400 shrink-0 tabular-nums">
            {activeRun ? `${activeRun.finalScore}/10 Critic` : 'Waiting'}
          </span>
        </button>

        {openSegments.script && (
          <div className="border-t border-slate-800 p-4 space-y-3">
            {!activeRun || !extracted ? (
              <p className="text-xs text-slate-400">
                Select an existing project at the top or click <strong>Generate First Draft</strong> in Segment 01 to begin editing.
              </p>
            ) : (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-400">
                      Headline / Video Title
                    </label>
                    <AiRewriteButton
                      currentText={editTitle}
                      fieldLabel="Headline / Video Title"
                      engineId={activeRun.engineId}
                      context={activeRun.topicTitle}
                      onApply={(val) => setEditTitle(val)}
                    />
                  </div>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-400">
                      Opening Hook / CTA
                    </label>
                    <AiRewriteButton
                      currentText={editHook}
                      fieldLabel="Opening Hook / CTA"
                      engineId={activeRun.engineId}
                      context={editTitle}
                      onApply={(val) => setEditHook(val)}
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={editHook}
                    onChange={(e) => setEditHook(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-400">
                      Script / Body Copy ({wordCount} words · ~{estRuntimeSec}s)
                    </label>
                    <AiRewriteButton
                      currentText={editBody}
                      fieldLabel="Script / Body Copy"
                      engineId={activeRun.engineId}
                      context={`${editTitle} | ${editHook}`}
                      onApply={(val) => setEditBody(val)}
                    />
                  </div>
                  <textarea
                    rows={6}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 font-mono text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setOpenSegments((prev) => ({ ...prev, script: false, voice: true }))}
                    className="text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    Collapse &amp; move to Voice/Visuals →
                  </button>
                  <button
                    type="button"
                    disabled={savingEdits}
                    onClick={() => void handleSaveCopyEdits()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                  >
                    {savingEdits ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving · {saveEta.compactEta}</span>
                      </>
                    ) : (
                      <>
                        <Save className="h-3.5 w-3.5" />
                        <span>Save Draft Edits</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* SEGMENT 03 · VOICE, PACING & VISUAL DIRECTION (COLLAPSIBLE)          */}
      {/* =================================================================== */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSegment('voice')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {openSegments.voice ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
            )}
            <span className="font-mono text-[11px] font-bold text-emerald-400">03</span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100">
                Voice, Pacing &amp; Visual Direction
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {activeRun?.artifact.creativeDirection?.aestheticLabel || 'Kinetic Studio'} ·{' '}
                {config.voiceName} ({config.voiceRate})
              </p>
            </div>
          </div>
          <Mic className="h-3.5 w-3.5 text-slate-500 shrink-0" />
        </button>

        {openSegments.voice && (
          <div className="border-t border-slate-800 p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Voiceover Delivery &amp; Pacing Notes
                </label>
                <textarea
                  rows={2}
                  value={voiceDirection}
                  onChange={(e) => setVoiceDirection(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Visual Style &amp; Motion Cut Notes
                </label>
                <textarea
                  rows={2}
                  value={visualNotes}
                  onChange={(e) => setVisualNotes(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {activeRun?.artifact.creativeDirection && (
              <div className="rounded border border-slate-800 bg-[#111827] p-3 text-[11px] text-slate-300 space-y-1">
                <p className="font-semibold text-cyan-300">
                  Active Creative Direction: {activeRun.artifact.creativeDirection.aestheticLabel}
                </p>
                <p className="text-slate-400">
                  Camera: {activeRun.artifact.creativeDirection.cameraLanguage} · Sound:{' '}
                  {activeRun.artifact.creativeDirection.soundDesignCue}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Direction notes are automatically injected when you click Remake in Segment 04.
              </span>
              {activeRun && (
                <button
                  type="button"
                  onClick={() => onPlayRunInSuite(activeRun.id)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] text-slate-200 hover:border-emerald-500/50"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Open Full Audio Mastering &amp; MP4 Suite</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* SEGMENT 04 · FINAL DRAFT PREVIEW & VERDICT GATE (COLLAPSIBLE)        */}
      {/* =================================================================== */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSegment('preview')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {openSegments.preview ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
            )}
            <span className="font-mono text-[11px] font-bold text-emerald-400">04</span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100">
                Final Draft Preview &amp; Verdict Gate
              </p>
              <p className="truncate text-[11px] text-slate-400">
                View in place · Approve · Remake · Reject (teaches agents) · Delete
              </p>
            </div>
          </div>
          {reviewStatus && (
            <span
              className={`font-mono text-[10px] font-semibold uppercase shrink-0 ${
                isApproved ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {reviewStatus.replace('_', ' ')}
            </span>
          )}
        </button>

        {openSegments.preview && (
          <div className="border-t border-slate-800 p-4 space-y-4">
            {!activeRun ? (
              <p className="text-xs text-slate-400">
                Generate or select a draft to preview and run final approval here.
              </p>
            ) : (
              <>
                <div className="mx-auto max-w-2xl overflow-hidden rounded-md border border-slate-800">
                  <InlineCardVideoPlayer
                    run={activeRun}
                    autoPlay={false}
                    onExpandToSuite={() => onPlayRunInSuite(activeRun.id)}
                  />
                </div>

                {/* 5-Action Verdict Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlayRunInSuite(activeRun.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
                    >
                      <Film className="h-3.5 w-3.5 text-sky-400" />
                      <span>View Full Suite</span>
                    </button>

                    <button
                      type="button"
                      disabled={verdictBusy !== null}
                      onClick={() => void handleApprove()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {verdictBusy === 'approve' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>{isApproved ? 'Approved ✓' : 'Approve Draft'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={generating}
                      onClick={() => void handleGenerateOrRemake()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                    >
                      {generating ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span className="tabular-nums">
                            Remaking {genProgress}% · {genEta.compactEta}
                          </span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Remake ({qualityMeta.etaLabel})</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setRejectOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      <span>Reject &amp; Teach Agents</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={verdictBusy !== null}
                    onClick={() => void handleDeleteDraft()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/25 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </div>

                {/* Quick Deploy Approved Draft Online */}
                {isApproved && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-950/15 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-emerald-300 mr-1">
                        Deploy approved cut:
                      </span>
                      {ONLINE_CHANNELS.map((ch) => {
                        const active = deployChannels.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() =>
                              setDeployChannels((prev) =>
                                prev.includes(ch.id)
                                  ? prev.filter((c) => c !== ch.id)
                                  : [...prev, ch.id]
                              )
                            }
                            className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                              active
                                ? ch.accentClass
                                : 'border-slate-800 bg-[#0A0E17] text-slate-400'
                            }`}
                          >
                            {ch.shortLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={verdictBusy !== null || deployChannels.length === 0}
                        onClick={() => void handleDeployApprovedOnline()}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {verdictBusy === 'deploy' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Globe className="h-3 w-3" />
                        )}
                        <span>Publish Online</span>
                      </button>
                      {(activeRun.onlinePosts?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={onGoToOnlineTab}
                          className="text-[11px] text-emerald-300 hover:underline"
                        >
                          View in Online &amp; Live →
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Structured Rejection Learning Drawer */}
                {rejectOpen && (
                  <div className="rounded-md border border-amber-500/40 bg-amber-950/15 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                        <Brain className="h-4 w-4 text-amber-400" />
                        <span>Tell the studio crew what missed so agents learn &amp; never repeat it</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRejectOpen(false)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {REJECTION_REASON_CHIPS.map((chip) => {
                        const active = selectedRejectChips.includes(chip.id);
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() =>
                              setSelectedRejectChips((prev) =>
                                prev.includes(chip.id)
                                  ? prev.filter((id) => id !== chip.id)
                                  : [...prev, chip.id]
                              )
                            }
                            className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                                : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {active ? `✓ ${chip.label}` : chip.label}
                          </button>
                        );
                      })}
                    </div>

                    <textarea
                      rows={2}
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      placeholder="Specific note for the agents (e.g. 'Stop opening with rhetorical questions, lead with the exact dollar absurdity')..."
                      className="w-full rounded border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRejectOpen(false)}
                        className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={verdictBusy !== null}
                        onClick={() => void handleConfirmRejectAndLearn()}
                        className="inline-flex items-center gap-1.5 rounded bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                      >
                        {verdictBusy === 'reject' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        <span>Save Rejection Lesson to Agent Memory</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* SEGMENT 05 · AGENT REJECTION MEMORY (COLLAPSIBLE)                    */}
      {/* =================================================================== */}
      <div className="rounded-lg border border-slate-800 bg-[#0A0E17] overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSegment('memory')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {openSegments.memory ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-amber-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
            )}
            <Brain className="h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100">
                Agent Rejection Memory (Auto-Injected Into Future Prompts)
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {lessons.length === 0
                  ? 'No rejection lessons yet — reject a draft above to train the crew'
                  : `${lessons.length} active avoidance rule${lessons.length === 1 ? '' : 's'} shaping every new script & remake`}
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] text-amber-300 tabular-nums shrink-0">
            {lessons.length}
          </span>
        </button>

        {openSegments.memory && (
          <div className="border-t border-slate-800 p-4 space-y-2">
            {lessons.length === 0 ? (
              <p className="text-xs text-slate-400">
                Whenever you reject a draft in Segment 04, the studio records the exact reasons and injects them into Gemini’s system instructions so writers, critics, and directors automatically improve over time.
              </p>
            ) : (
              lessons.map((lesson) => (
                <div
                  key={lesson.id}
                  className="flex items-start justify-between gap-3 rounded border border-slate-800 bg-[#111827] p-2.5"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                      <span className="text-amber-300 font-semibold">
                        {lesson.reasonTags.join(' · ')}
                      </span>
                      <span className="text-slate-500">
                        · {resolveStudioEngine(lesson.engineId, config).shortLabel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{lesson.avoidRule}</p>
                    {lesson.note && (
                      <p className="text-[11px] text-slate-400 italic">“{lesson.note}”</p>
                    )}
                  </div>
                  {onSaveConfig && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteLesson(lesson.id)}
                      title="Remove learned rule"
                      className="rounded p-1 text-slate-500 hover:bg-red-950/40 hover:text-red-300 shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
