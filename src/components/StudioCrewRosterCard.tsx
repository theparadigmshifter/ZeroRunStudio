import React, { useState } from 'react';
import { ArrowRight, Coffee, Flame, Users } from 'lucide-react';
import { AGENT_CREW, type AgentCrewId } from '../lib/agentCrew.ts';
import { AgentAvatar } from './AgentAvatar.tsx';

interface StudioCrewRosterCardProps {
  onOpenRoadmap?: () => void;
}

const ENGINE_SHORT_LABELS: Record<string, string> = {
  'satire-commentary': '01 Satire',
  'vintage-comic': '02 Comic',
  'trend-jacking': '03 Trend-Jack',
  'seo-directory': '04 SEO',
};

export const StudioCrewRosterCard: React.FC<StudioCrewRosterCardProps> = ({
  onOpenRoadmap,
}) => {
  const [selectedId, setSelectedId] = useState<AgentCrewId>('creative-director');
  const selected = AGENT_CREW.find((a) => a.id === selectedId) ?? AGENT_CREW[0];

  return (
    <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Users className="h-3.5 w-3.5 text-emerald-400" />
            <span>Marketing Machine Team · {AGENT_CREW.length} Active Sub-Agents</span>
          </div>
          <h2 className="mt-1 text-lg font-semibold text-slate-100">
            Meet Your Studio Crew
          </h2>
        </div>

        {onOpenRoadmap && (
          <button
            type="button"
            onClick={onOpenRoadmap}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
          >
            <span>Company Profiles & Org Directory (On Roadmap)</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Interactive Crew Avatar Strip */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-6">
        {AGENT_CREW.map((member) => {
          const active = member.id === selected.id;
          return (
            <button
              key={member.id}
              type="button"
              onClick={() => setSelectedId(member.id)}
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
      <div className="flex flex-col gap-4 rounded-md border border-slate-800 bg-[#0A0E17] p-4 sm:flex-row sm:items-start">
        <AgentAvatar agentId={selected.id} size="lg" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                {selected.fullName}{' '}
                <span className="font-normal text-slate-400">· {selected.title}</span>
              </h3>
              <p className="font-mono text-[11px] text-slate-500">
                {selected.department} · Engines:{' '}
                {selected.engines.map((e) => ENGINE_SHORT_LABELS[e] ?? e).join(' / ')}
              </p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-300">{selected.personality}</p>

          <p className="font-mono text-xs italic text-emerald-300">
            “{selected.catchphrase}”
          </p>

          <div className="grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400 sm:grid-cols-2">
            <div className="flex items-center gap-1.5">
              <Coffee className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                <strong className="text-slate-300">Fuel:</strong> {selected.fuel}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Flame className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                <strong className="text-slate-300">Pet Peeve:</strong> {selected.petPeeve}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
