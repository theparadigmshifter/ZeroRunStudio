import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Check,
  CheckCircle2,
  Coffee,
  Flame,
  Loader2,
  MessageSquare,
  Power,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AgentRoomDepartment,
  EngineId,
  HiredStudioAgent,
  InterviewMessage,
  RecruitApplicant,
  StudioConfig,
  StudioState,
} from '../types.ts';
import { AGENT_CREW } from '../lib/agentCrew.ts';
import { getAllStudioEngines } from '../lib/engineRegistry.ts';
import { interviewApplicantApi, recruitApplicantsApi } from '../lib/api.ts';
import {
  DEFAULT_IDEA_MODEL_ID,
  IDEA_MODEL_OPTIONS,
  type IdeaModelOptionId,
} from '../lib/ideaModels.ts';
import { CustomAgentAvatar } from './AgentAvatar.tsx';
import { AiRewriteButton } from './AiRewriteButton.tsx';
import { useProcessEta } from '../lib/processEta.ts';

interface AgentInterviewRoomProps {
  config: StudioConfig;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onStateUpdate: (next: StudioState) => void;
  onOpenEngine?: (engineId: EngineId) => void;
}

const DEPARTMENTS: AgentRoomDepartment[] = [
  "Writers' Room",
  'Producer & Creative Direction',
  'Intelligence & Trend Scout',
  'Growth & Monetization',
  'Quality Control',
];

const QUICK_ROLE_PRESETS: Array<{
  label: string;
  prompt: string;
  department: AgentRoomDepartment;
  engines: EngineId[];
}> = [
  {
    label: 'Music Culture Writer',
    prompt: 'Writer with experience in music, sample history, hip-hop/synth lore, and punchy 60-second storytelling',
    department: "Writers' Room",
    engines: ['music-electronic-gear', 'satire-commentary'],
  },
  {
    label: 'Retro Anime Art Director',
    prompt: 'Visual producer obsessed with 1990s anime cel lighting, moody rain noir, and scroll-stopping thumbnail framing',
    department: 'Producer & Creative Direction',
    engines: ['satire-commentary', 'vintage-comic'],
  },
  {
    label: 'Finance & Tech Satire Producer',
    prompt: 'Dry satirical producer who turns absurd Silicon Valley earnings calls and crypto/AI hype into viral commentary',
    department: "Writers' Room",
    engines: ['satire-commentary', 'trend-jacking'],
  },
  {
    label: 'Viral Hook & Affiliate Scientist',
    prompt: 'Retention strategist who crafts brutal 3-second opening hooks and seamless high-converting affiliate transitions',
    department: 'Growth & Monetization',
    engines: ['satire-commentary', 'trend-jacking', 'seo-directory'],
  },
];

const QUICK_INTERVIEW_QUESTIONS = [
  'Give me a 1-sentence opening hook for our next video in your signature style.',
  'How would you rescue a boring draft that our Ruthless Critic just scored 5/10?',
  'What creative blind spot do you think most faceless channels miss right now?',
  'Pitch me a 3-episode series we can produce this week with $0 budget.',
];

export const AgentInterviewRoom: React.FC<AgentInterviewRoomProps> = ({
  config,
  onSaveConfig,
  onStateUpdate,
  onOpenEngine,
}) => {
  const hiredAgents = config.hiredAgents ?? [];
  const engineChoices = useMemo(
    () =>
      getAllStudioEngines(config).map((e) => ({
        id: e.id,
        label: `${e.code} · ${e.name}`,
      })),
    [config]
  );

  // Step 1: Job Post Form
  const [rolePrompt, setRolePrompt] = useState(
    'Writer with experience in music, studio production lore, and punchy 60-second storytelling'
  );
  const [department, setDepartment] = useState<AgentRoomDepartment>("Writers' Room");
  const [targetEngines, setTargetEngines] = useState<EngineId[]>([
    'music-electronic-gear',
    'satire-commentary',
  ]);
  const [modelOptionId, setModelOptionId] = useState<IdeaModelOptionId>(DEFAULT_IDEA_MODEL_ID);
  const [callingApplicants, setCallingApplicants] = useState(false);
  const [castingError, setCastingError] = useState<string | null>(null);
  const [lastCastingMeta, setLastCastingMeta] = useState<string | null>(null);

  // Step 2 & 3: Applicants + Live Interview Stage
  const [applicants, setApplicants] = useState<RecruitApplicant[]>([]);
  const [interviewingId, setInterviewingId] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<Record<string, InterviewMessage[]>>({});
  const [bonusPitches, setBonusPitches] = useState<Record<string, string>>({});
  const [questionInput, setQuestionInput] = useState('');
  const [sendingQuestion, setSendingQuestion] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const castingEta = useProcessEta(callingApplicants, 6500);
  const interviewEta = useProcessEta(sendingQuestion, 3500);

  // Step 4: Hired Roster Inline Editing
  const [savingHireId, setSavingHireId] = useState<string | null>(null);
  const [justHiredNotice, setJustHiredNotice] = useState<string | null>(null);
  const [expandedHiredId, setExpandedHiredId] = useState<string | null>(null);
  const [editingDirective, setEditingDirective] = useState<Record<string, string>>({});
  const [editingCatchphrase, setEditingCatchphrase] = useState<Record<string, string>>({});
  const [savingRosterId, setSavingRosterId] = useState<string | null>(null);

  const existingCrewNames = useMemo(
    () => [
      ...AGENT_CREW.map((a) => a.fullName),
      ...hiredAgents.map((a) => a.fullName),
    ],
    [hiredAgents]
  );

  const hiredNameSet = useMemo(
    () => new Set(hiredAgents.map((a) => a.fullName.toLowerCase())),
    [hiredAgents]
  );

  const selectedApplicant = useMemo(
    () => applicants.find((a) => a.id === interviewingId) ?? null,
    [applicants, interviewingId]
  );

  const toggleTargetEngine = (engineId: EngineId) => {
    setTargetEngines((prev) => {
      if (prev.includes(engineId)) {
        return prev.length > 1 ? prev.filter((e) => e !== engineId) : prev;
      }
      return [...prev, engineId];
    });
  };

  const handleCallApplicants = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!rolePrompt.trim()) {
      setCastingError('Describe the role or specialty you want to hire for first.');
      return;
    }
    setCallingApplicants(true);
    setCastingError(null);
    setInterviewError(null);
    try {
      const resp = await recruitApplicantsApi({
        rolePrompt: rolePrompt.trim(),
        department,
        targetEngines,
        existingCrewNames,
        modelOptionId,
      });
      if (resp.state) {
        onStateUpdate(resp.state);
      }
      setApplicants(resp.applicants);
      setInterviewingId(resp.applicants[0]?.id ?? null);
      setTranscripts({});
      setBonusPitches({});
      setLastCastingMeta(
        `${resp.applicants.length} applicants in lobby · ${resp.modelUsed} · ${resp.latencyMs.toLocaleString()} ms`
      );
    } catch (err) {
      setCastingError(err instanceof Error ? err.message : 'Failed to call applicants.');
    } finally {
      setCallingApplicants(false);
    }
  };

  const handleAskQuestion = async (rawQuestion?: string) => {
    if (!selectedApplicant) return;
    const question = (rawQuestion ?? questionInput).trim();
    if (!question) return;

    const currentHistory = transcripts[selectedApplicant.id] ?? [];
    const directorMsg: InterviewMessage = {
      id: `dir-${Date.now()}`,
      sender: 'director',
      text: question,
      timestamp: new Date().toISOString(),
    };

    setTranscripts((prev) => ({
      ...prev,
      [selectedApplicant.id]: [...currentHistory, directorMsg],
    }));
    setQuestionInput('');
    setSendingQuestion(true);
    setInterviewError(null);

    try {
      const resp = await interviewApplicantApi({
        applicant: selectedApplicant,
        question,
        history: [...currentHistory, directorMsg],
        rolePrompt,
      });
      if (resp.state) {
        onStateUpdate(resp.state);
      }
      const applicantMsg: InterviewMessage = {
        id: `app-${Date.now()}`,
        sender: 'applicant',
        text: resp.reply,
        timestamp: new Date().toISOString(),
      };
      setTranscripts((prev) => ({
        ...prev,
        [selectedApplicant.id]: [...(prev[selectedApplicant.id] ?? []), applicantMsg],
      }));
      if (resp.bonusPitchLine) {
        setBonusPitches((prev) => ({
          ...prev,
          [selectedApplicant.id]: resp.bonusPitchLine,
        }));
      }
    } catch (err) {
      setInterviewError(err instanceof Error ? err.message : 'Applicant could not respond.');
    } finally {
      setSendingQuestion(false);
    }
  };

  const handleHireApplicant = async (applicant: RecruitApplicant) => {
    if (hiredNameSet.has(applicant.fullName.toLowerCase())) return;
    setSavingHireId(applicant.id);
    try {
      const newHire: HiredStudioAgent = {
        ...applicant,
        id: `hire-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        active: true,
        engines: [...targetEngines],
        hiredForBrief: rolePrompt.trim(),
        hiredAt: new Date().toISOString(),
      };
      await onSaveConfig({ hiredAgents: [newHire, ...hiredAgents] });
      setJustHiredNotice(
        `${applicant.fullName} joined ${applicant.department} and is now On-Duty in your live pipelines.`
      );
      setTimeout(() => setJustHiredNotice(null), 5000);
    } finally {
      setSavingHireId(null);
    }
  };

  const handleToggleAgentActive = async (agentId: string) => {
    const next = hiredAgents.map((a) =>
      a.id === agentId ? { ...a, active: !a.active } : a
    );
    await onSaveConfig({ hiredAgents: next });
  };

  const handleToggleAgentEngine = async (agentId: string, engineId: EngineId) => {
    const next = hiredAgents.map((a) => {
      if (a.id !== agentId) return a;
      const exists = a.engines.includes(engineId);
      const nextEngines = exists
        ? a.engines.length > 1
          ? a.engines.filter((e) => e !== engineId)
          : a.engines
        : [...a.engines, engineId];
      return { ...a, engines: nextEngines };
    });
    await onSaveConfig({ hiredAgents: next });
  };

  const handleSaveRosterEdits = async (agent: HiredStudioAgent) => {
    setSavingRosterId(agent.id);
    try {
      const nextDirective = (editingDirective[agent.id] ?? agent.systemPromptDirective).trim();
      const nextCatchphrase = (editingCatchphrase[agent.id] ?? agent.catchphrase).trim();
      const next = hiredAgents.map((a) =>
        a.id === agent.id
          ? {
              ...a,
              systemPromptDirective: nextDirective || a.systemPromptDirective,
              catchphrase: nextCatchphrase || a.catchphrase,
            }
          : a
      );
      await onSaveConfig({ hiredAgents: next });
    } finally {
      setSavingRosterId(null);
    }
  };

  const handleReleaseAgent = async (agentId: string) => {
    const next = hiredAgents.filter((a) => a.id !== agentId);
    await onSaveConfig({ hiredAgents: next });
  };

  const activeHireCount = hiredAgents.filter((a) => a.active).length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-emerald-400">
            Studio in a Box · Gamified Casting & Virtual Interview Room
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Recruit & Interview Specialist Agents
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Post an open studio role, audition 3 virtual applicants with custom resumes & pitch ideas,
            interview them live, and hire your winner directly into your Writers&apos; or Producer Room.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
          <span>
            Core Crew: <strong className="text-slate-100">{AGENT_CREW.length}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Hired Specialists:{' '}
            <strong className="text-emerald-400">
              {activeHireCount} on-duty / {hiredAgents.length} total
            </strong>
          </span>
        </div>
      </div>

      {justHiredNotice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{justHiredNotice}</span>
          </div>
          {onOpenEngine && targetEngines[0] && (
            <button
              type="button"
              onClick={() => onOpenEngine(targetEngines[0])}
              className="rounded-md border border-emerald-500/50 bg-emerald-600/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-600/35 whitespace-nowrap shrink-0"
            >
              Test in Engine →
            </button>
          )}
        </div>
      )}

      {/* STEP 1 · Post an Open Studio Role */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-400">Step 1 · Open Casting Brief</p>
            <h2 className="text-base font-semibold text-slate-100">
              Who are you hiring for your studio?
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_ROLE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setRolePrompt(preset.prompt);
                  setDepartment(preset.department);
                  setTargetEngines(preset.engines);
                }}
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleCallApplicants} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-300">
                Role Posting & Experience Required
              </label>
              <AiRewriteButton
                currentText={rolePrompt}
                fieldLabel="Studio Role Casting Brief"
                agentName="Casting Producer"
                agentRole="Studio Talent Recruiter"
                onApply={(next) => setRolePrompt(next)}
                onStateUpdate={onStateUpdate}
                compact
              />
            </div>
            <textarea
              rows={2}
              value={rolePrompt}
              onChange={(e) => setRolePrompt(e.target.value)}
              placeholder='e.g. "Writer with experience in music, sample breakdowns, and deadpan commentary"'
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Assign Room / Department
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value as AgentRoomDepartment)}
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Target Revenue Engines
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {engineChoices.map((eng) => {
                  const checked = targetEngines.includes(eng.id);
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => toggleTargetEngine(eng.id)}
                      className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        checked
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-[#0A0E17] text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      {eng.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Casting AI Model (Free Tier)
              </label>
              <select
                value={modelOptionId}
                onChange={(e) => setModelOptionId(e.target.value as IdeaModelOptionId)}
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {IDEA_MODEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.costLabel})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs text-slate-400">
              {lastCastingMeta ? (
                <span className="font-mono text-emerald-400">{lastCastingMeta}</span>
              ) : (
                <span>
                  Generates 3 distinct virtual applicants with resumes, custom pitch ideas, and live Q&amp;A.
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={callingApplicants}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {callingApplicants ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="tabular-nums">Calling 3 Applicants · {castingEta.compactEta}</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Call 3 Virtual Applicants</span>
                </>
              )}
            </button>
          </div>

          {castingError && (
            <p className="text-xs text-red-400">{castingError}</p>
          )}
        </form>
      </section>

      {/* STEP 2 · 3 Virtual Applicants Audition Deck */}
      {applicants.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-medium text-emerald-400">
                Step 2 · Applicant Resumes & Signature Pitches
              </p>
              <h2 className="text-lg font-semibold text-slate-100">
                3 Candidates Waiting in the Lobby
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Click <strong className="text-slate-200">Interview</strong> to audition live or{' '}
              <strong className="text-slate-200">Hire to Studio</strong> immediately.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {applicants.map((cand) => {
              const isSelected = interviewingId === cand.id;
              const isHired = hiredNameSet.has(cand.fullName.toLowerCase());
              const isHiring = savingHireId === cand.id;
              return (
                <div
                  key={cand.id}
                  className={`flex flex-col justify-between rounded-lg border p-5 transition-colors ${
                    isSelected
                      ? 'border-emerald-500/70 bg-[#111827]'
                      : 'border-slate-800 bg-[#111827]/80 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-3.5">
                    {/* Top Candidate Identity */}
                    <div className="flex items-start gap-3">
                      <CustomAgentAvatar
                        spec={cand.avatar}
                        title={`${cand.fullName} — ${cand.title}`}
                        size="lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-sm font-bold text-slate-100">
                            {cand.fullName}
                          </h3>
                          <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                            {cand.matchScore}% match
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">{cand.title}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {cand.department} · {cand.yearsExperience} yrs exp
                        </p>
                      </div>
                    </div>

                    {/* Catchphrase */}
                    <p className="font-mono text-xs italic text-emerald-300">
                      “{cand.catchphrase}”
                    </p>

                    {/* Resume Credits */}
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-slate-400">Resume &amp; Credits</p>
                      <ul className="space-y-1 text-xs text-slate-300">
                        {cand.previousCredits.map((credit, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <Briefcase className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
                            <span>{credit}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Pitch Idea */}
                    <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold text-emerald-400">
                        Signature Pitch for Your Studio
                      </p>
                      <p className="text-xs leading-relaxed text-slate-200">{cand.pitchIdea}</p>
                      <div className="border-t border-slate-800/80 pt-2">
                        <p className="text-[10px] font-medium text-slate-500">Audition Line</p>
                        <p className="mt-0.5 text-xs italic text-slate-300">“{cand.sampleLine}”</p>
                      </div>
                    </div>

                    {/* Quirks */}
                    <div className="space-y-1 text-[11px] text-slate-400">
                      <div className="flex items-center gap-1.5">
                        <Coffee className="h-3 w-3 shrink-0 text-slate-500" />
                        <span className="truncate">
                          <strong className="text-slate-300">Fuel:</strong> {cand.fuel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Flame className="h-3 w-3 shrink-0 text-slate-500" />
                        <span className="truncate">
                          <strong className="text-slate-300">Pet Peeve:</strong> {cand.petPeeve}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="mt-4 flex items-center gap-2 border-t border-slate-800 pt-3.5">
                    <button
                      type="button"
                      onClick={() => setInterviewingId(cand.id)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isSelected
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>{isSelected ? 'In Interview' : 'Interview'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isHired || isHiring}
                      onClick={() => void handleHireApplicant(cand)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isHired
                          ? 'border border-emerald-500/40 bg-emerald-950/40 text-emerald-300 cursor-default'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-60'
                      }`}
                    >
                      {isHired ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Hired</span>
                        </>
                      ) : isHiring ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Hiring...</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>Hire to Studio</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* STEP 3 · Live In-Character Interview Desk */}
      {selectedApplicant && (
        <section className="rounded-lg border border-emerald-500/30 bg-[#111827] p-5 space-y-4">
          <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <CustomAgentAvatar spec={selectedApplicant.avatar} size="md" />
              <div>
                <p className="text-xs font-medium text-emerald-400">
                  Step 3 · Live Interview Chair
                </p>
                <h2 className="text-base font-semibold text-slate-100">
                  Auditioning {selectedApplicant.fullName}{' '}
                  <span className="font-normal text-slate-400">
                    · {selectedApplicant.title}
                  </span>
                </h2>
              </div>
            </div>

            <button
              type="button"
              disabled={
                hiredNameSet.has(selectedApplicant.fullName.toLowerCase()) ||
                savingHireId === selectedApplicant.id
              }
              onClick={() => void handleHireApplicant(selectedApplicant)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>
                {hiredNameSet.has(selectedApplicant.fullName.toLowerCase())
                  ? 'Hired to Studio'
                  : `Hire ${selectedApplicant.firstName} to ${selectedApplicant.department}`}
              </span>
            </button>
          </div>

          {/* Quick Interview Prompts */}
          <div className="flex flex-wrap gap-2">
            {QUICK_INTERVIEW_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sendingQuestion}
                onClick={() => void handleAskQuestion(q)}
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-200 transition-colors disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Interview Transcript */}
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-md border border-slate-800 bg-[#0A0E17] p-4">
            {(transcripts[selectedApplicant.id] ?? []).length === 0 ? (
              <p className="text-xs text-slate-400">
                <strong className="text-slate-200">{selectedApplicant.firstName}</strong> just sat
                down across from you with a fresh notebook. Click a quick interview prompt above or
                ask anything about their creative process, style, or ideas.
              </p>
            ) : (
              (transcripts[selectedApplicant.id] ?? []).map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 ${
                    msg.sender === 'director' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.sender === 'applicant' && (
                    <CustomAgentAvatar spec={selectedApplicant.avatar} size="xs" />
                  )}
                  <div
                    className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.sender === 'director'
                        ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-100'
                        : 'bg-[#111827] border border-slate-800 text-slate-200'
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-semibold text-slate-400">
                      {msg.sender === 'director' ? 'You (Studio Director)' : selectedApplicant.fullName}
                    </p>
                    <p>{msg.text}</p>
                  </div>
                </div>
              ))
            )}
            {sendingQuestion && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>{selectedApplicant.firstName} is thinking of an answer...</span>
                <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                  ETA {interviewEta.etaLabel}
                </span>
              </div>
            )}
          </div>

          {bonusPitches[selectedApplicant.id] && (
            <div className="rounded-md border border-slate-800 bg-[#0A0E17] px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-emerald-400">Live Audition Line: </span>
              <span className="italic text-slate-200">
                “{bonusPitches[selectedApplicant.id]}”
              </span>
            </div>
          )}

          {/* Custom Question Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskQuestion();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder={`Ask ${selectedApplicant.firstName} a question...`}
              className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingQuestion || !questionInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Ask</span>
            </button>
          </form>

          {interviewError && <p className="text-xs text-red-400">{interviewError}</p>}
        </section>
      )}

      {/* STEP 4 · Your Hired Studio Roster (Active Pipeline Prompt Injection) */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              <span>Hired Specialists · Live Pipeline Prompt Injection</span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-100">
              Your Custom Studio Roster ({hiredAgents.length})
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            On-duty hires automatically shape every run on their assigned engines.
          </p>
        </div>

        {hiredAgents.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-800 bg-[#0A0E17] p-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">No custom specialists hired yet</p>
            <p className="text-xs text-slate-400">
              Post a role above (like &ldquo;Writer with experience in music&rdquo;) to call 3
              applicants and hire your favorite into the Writers&apos; or Producer Room.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {hiredAgents.map((agent) => {
              const expanded = expandedHiredId === agent.id;
              const directiveVal = editingDirective[agent.id] ?? agent.systemPromptDirective;
              const catchphraseVal = editingCatchphrase[agent.id] ?? agent.catchphrase;
              return (
                <div
                  key={agent.id}
                  className="rounded-md border border-slate-800 bg-[#0A0E17] p-4 space-y-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <CustomAgentAvatar spec={agent.avatar} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-100">
                            {agent.fullName}
                          </h3>
                          <span className="text-xs text-slate-400">· {agent.title}</span>
                          <span
                            className={`font-mono text-[11px] font-medium ${
                              agent.active ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            · {agent.active ? 'On-Duty' : 'Off-Duty'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          {agent.department} · Specialty: {agent.specialty}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleAgentActive(agent.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          agent.active
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-slate-700 bg-[#111827] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{agent.active ? 'On-Duty' : 'Off-Duty'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedHiredId(expanded ? null : agent.id)}
                        className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
                      >
                        {expanded ? 'Hide Directive' : 'Edit Directive'}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleReleaseAgent(agent.id)}
                        title="Release agent from studio roster"
                        className="rounded-md border border-slate-800 p-1.5 text-slate-500 hover:border-red-500/40 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Assigned Engines Toggle Row */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500 mr-1">Assigned Engines:</span>
                    {engineChoices.map((eng) => {
                      const assigned = agent.engines.includes(eng.id);
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          onClick={() => void handleToggleAgentEngine(agent.id, eng.id)}
                          className={`rounded border px-2 py-0.5 font-mono transition-colors whitespace-nowrap shrink-0 ${
                            assigned
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-slate-800 bg-[#111827] text-slate-500 hover:text-slate-300'
                          }`}
                        >
                          {eng.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Expanded Editable System Prompt & Catchphrase */}
                  {expanded && (
                    <div className="space-y-3 border-t border-slate-800 pt-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-medium text-slate-300">
                            Live System Prompt Directive (injected into every assigned run)
                          </label>
                          <AiRewriteButton
                            currentText={directiveVal}
                            fieldLabel="Specialist System Directive"
                            agentName={agent.fullName}
                            agentRole={agent.title}
                            onApply={(next) =>
                              setEditingDirective((prev) => ({ ...prev, [agent.id]: next }))
                            }
                            onStateUpdate={onStateUpdate}
                            compact
                          />
                        </div>
                        <textarea
                          rows={3}
                          value={directiveVal}
                          onChange={(e) =>
                            setEditingDirective((prev) => ({
                              ...prev,
                              [agent.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-medium text-slate-300">
                            Signature Catchphrase
                          </label>
                          <AiRewriteButton
                            currentText={catchphraseVal}
                            fieldLabel="Agent Catchphrase"
                            agentName={agent.fullName}
                            agentRole={agent.title}
                            onApply={(next) =>
                              setEditingCatchphrase((prev) => ({ ...prev, [agent.id]: next }))
                            }
                            onStateUpdate={onStateUpdate}
                            compact
                          />
                        </div>
                        <input
                          type="text"
                          value={catchphraseVal}
                          onChange={(e) =>
                            setEditingCatchphrase((prev) => ({
                              ...prev,
                              [agent.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingRosterId === agent.id}
                          onClick={() => void handleSaveRosterEdits(agent)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {savingRosterId === agent.id ? 'Saving...' : 'Save Agent Updates'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
