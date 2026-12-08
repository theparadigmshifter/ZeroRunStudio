import React, { useMemo, useState } from 'react';
import { ArrowRight, Coffee, Flame, Power, UserPlus, Users } from 'lucide-react';
import { AGENT_CREW, type AgentCrewId } from '../lib/agentCrew.ts';
import { resolveStudioEngine } from '../lib/engineRegistry.ts';
import type { HiredStudioAgent, StudioConfig } from '../types.ts';
import { AgentAvatar, CustomAgentAvatar } from './AgentAvatar.tsx';

interface StudioCrewRosterCardProps {
  config?: StudioConfig;
  hiredAgents?: HiredStudioAgent[];
  onToggleHiredAgent?: (agentId: string) => Promise<void>;
  onOpenCastingRoom?: () => void;
  onOpenRoadmap?: () => void;
}

function formatEngineShortLabel(engineId: string, config?: StudioConfig): string {
  const resolved = resolveStudioEngine(engineId, config);
  return resolved.shortLabel;
}

export const StudioCrewRosterCard: React.FC<StudioCrewRosterCardProps> = ({
  config,
  hiredAgents = [],
  onToggleHiredAgent,
  onOpenCastingRoom,
  onOpenRoadmap,
}) => {
  const [selectedKey, setSelectedKey] = useState<string>('core:creative-director');

  const selectedCore = useMemo(() => {
    if (!selectedKey.startsWith('core:')) return null;
    const id = selectedKey.slice(5) as AgentCrewId;
    return AGENT_CREW.find((a) => a.id === id) ?? AGENT_CREW[0];
  }, [selectedKey]);

  const selectedHired = useMemo(() => {
    if (!selectedKey.startsWith('hired:')) return null;
    const id = selectedKey.slice(6);
    return hiredAgents.find((a) => a.id === id) ?? null;
  }, [selectedKey, hiredAgents]);

  const fallbackCore = selectedCore ?? AGENT_CREW[0];
  const activeHiredCount = hiredAgents.filter((a) => a.active).length;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Users className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              Marketing Machine Team · {AGENT_CREW.length} Core Agents
              {hiredAgents.length > 0
                ? ` + ${activeHiredCount}/${hiredAgents.length} Hired Specialists`
                : ''}
            </span>
          </div>
          <h2 className="mt-1 text-lg font-semibold text-slate-100">
            Meet Your Studio Crew
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenCastingRoom && (
            <button
              type="button"
              onClick={onOpenCastingRoom}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Post Role &amp; Interview Applicants</span>
            </button>
          )}
          {onOpenRoadmap && (
            <button
              type="button"
              onClick={onOpenRoadmap}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <span>Studio Roadmap</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Hired Specialists Row (if any) */}
      {hiredAgents.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-emerald-400">
            Hired Specialists (Custom Studio Recruits)
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {hiredAgents.map((hire) => {
              const key = `hired:${hire.id}`;
              const active = selectedKey === key;
              return (
                <button
                  key={hire.id}
                  type="button"
                  onClick={() => setSelectedKey(key)}
                  className={`flex items-center gap-2.5 rounded-md border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                    active
                      ? 'border-emerald-500/70 bg-slate-900'
                      : 'border-emerald-500/25 bg-[#0A0E17] hover:border-emerald-500/50'
                  }`}
                >
                  <CustomAgentAvatar spec={hire.avatar} title={hire.fullName} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-100">
                      {hire.firstName}
                    </p>
                    <p
                      className={`truncate text-[10px] ${
                        hire.active ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {hire.active ? 'Hired · On-Duty' : 'Hired · Off-Duty'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Core Crew Avatar Strip */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-6">
        {AGENT_CREW.map((member) => {
          const key = `core:${member.id}`;
          const active = selectedKey === key;
          return (
            <button
              key={member.id}
              type="button"
              onClick={() => setSelectedKey(key)}
              className={`flex items-center gap-2.5 rounded-md border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                active
                  ? 'border-emerald-500/70 bg-slate-900'
                  : 'border-slate-800 bg-[#0A0E17] hover:border-slate-600'
              }`}
            >
              <AgentAvatar agentId={member.id} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-100">
                  {member.firstName}
                </p>
                <p className="truncate text-[10px] text-slate-400">{member.department}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Agent Personality Dossier */}
      {selectedHired ? (
        <div className="flex flex-col gap-4 rounded-md border border-emerald-500/30 bg-[#0A0E17] p-4 sm:flex-row sm:items-start">
          <CustomAgentAvatar spec={selectedHired.avatar} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {selectedHired.fullName}{' '}
                  <span className="font-normal text-slate-400">· {selectedHired.title}</span>
                </h3>
                <p className="font-mono text-[11px] text-emerald-400">
                  Hired Specialist · {selectedHired.department} · Engines:{' '}
                  {selectedHired.engines.map((e) => formatEngineShortLabel(e, config)).join(' / ')}
                </p>
              </div>
              {onToggleHiredAgent && (
                <button
                  type="button"
                  onClick={() => void onToggleHiredAgent(selectedHired.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    selectedHired.active
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-[#111827] text-slate-400'
                  }`}
                >
                  <Power className="h-3 w-3" />
                  <span>{selectedHired.active ? 'On-Duty' : 'Off-Duty'}</span>
                </button>
              )}
            </div>

            <p className="text-xs leading-relaxed text-slate-300">{selectedHired.personality}</p>

            <p className="font-mono text-xs italic text-emerald-300">
              “{selectedHired.catchphrase}”
            </p>

            <div className="grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400 sm:grid-cols-2">
              <div className="flex items-center gap-1.5">
                <Coffee className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  <strong className="text-slate-300">Fuel:</strong> {selectedHired.fuel}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Flame className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  <strong className="text-slate-300">Pet Peeve:</strong> {selectedHired.petPeeve}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-md border border-slate-800 bg-[#0A0E17] p-4 sm:flex-row sm:items-start">
          <AgentAvatar agentId={fallbackCore.id} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {fallbackCore.fullName}{' '}
                  <span className="font-normal text-slate-400">· {fallbackCore.title}</span>
                </h3>
                <p className="font-mono text-[11px] text-slate-500">
                  {fallbackCore.department} · Engines:{' '}
                  {fallbackCore.engines.map((e) => formatEngineShortLabel(e, config)).join(' / ')}
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-300">{fallbackCore.personality}</p>

            <p className="font-mono text-xs italic text-emerald-300">
              “{fallbackCore.catchphrase}”
            </p>

            <div className="grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400 sm:grid-cols-2">
              <div className="flex items-center gap-1.5">
                <Coffee className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  <strong className="text-slate-300">Fuel:</strong> {fallbackCore.fuel}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Flame className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  <strong className="text-slate-300">Pet Peeve:</strong> {fallbackCore.petPeeve}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
