import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Circle,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import type { RoadmapItem, StudioConfig } from '../types.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';
import { VideoChainBlueprint } from './VideoChainBlueprint.tsx';

interface RoadmapPanelProps {
  config: StudioConfig;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onOpenCastingRoom?: () => void;
}

const PHASES: RoadmapItem['phase'][] = [
  'Phase 0 · Top Priority · Video Instead of Slides',
  'Phase 1 · Core $0 Engines',
  'Phase 2 · Revenue Retrieval',
  'Phase 3 · Funds Management',
  'Phase 4 · Colab & Writers Room',
  'Phase 5 · Cinema Craft & Exit Plan',
  'Phase 6 · Automated Investment Engine',
];

const STATUS_ORDER: Record<RoadmapItem['status'], RoadmapItem['status']> = {
  planned: 'in_progress',
  in_progress: 'done',
  done: 'planned',
};

const STATUS_LABEL: Record<RoadmapItem['status'], string> = {
  done: 'Live / Done',
  in_progress: 'In Progress',
  planned: 'Planned',
};

export const RoadmapPanel: React.FC<RoadmapPanelProps> = ({
  config,
  onSaveConfig,
  onOpenCastingRoom,
}) => {
  const items = config.roadmapItems ?? [];
  const [filter, setFilter] = useState<'all' | RoadmapItem['status']>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newDetail, setNewDetail] = useState('');
  const [newPhase, setNewPhase] = useState<RoadmapItem['phase']>(
    'Phase 0 · Top Priority · Video Instead of Slides'
  );
  const [newRail, setNewRail] = useState('');
  const [saving, setSaving] = useState(false);

  const doneCount = items.filter((i) => i.status === 'done').length;
  const inProgressCount = items.filter((i) => i.status === 'in_progress').length;
  const plannedCount = items.filter((i) => i.status === 'planned').length;
  const completionPct =
    items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  const handleCycleStatus = async (id: string) => {
    const nextItems = items.map((item) =>
      item.id === id ? { ...item, status: STATUS_ORDER[item.status] } : item
    );
    await onSaveConfig({ roadmapItems: nextItems });
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      const created: RoadmapItem = {
        id: `rm-custom-${Date.now()}`,
        phase: newPhase,
        title: newTitle.trim(),
        detail: newDetail.trim() || 'Custom development task or revenue milestone.',
        railOrStack: newRail.trim() || 'ZeroRun Studio',
        status: 'planned',
        isCustom: true,
      };
      await onSaveConfig({ roadmapItems: [...items, created] });
      setNewTitle('');
      setNewDetail('');
      setNewRail('');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    await onSaveConfig({ roadmapItems: items.filter((i) => i.id !== id) });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Top Priority: Real Video Render Chain · Studio-in-a-Box & Revenue Milestones
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Product Roadmap & To-Do Tracker
          </h1>
        </div>
        <span className="font-mono text-xs text-emerald-400 tabular-nums">
          Monthly Target: ${config.revenueGoals.monthlyGoalUsd.toLocaleString()}/mo
        </span>
      </div>

      {/* Top Priority Video Instead of Slides Blueprint & Cost Calculator */}
      <VideoChainBlueprint blendedRpmUsd={config.revenueGoals.blendedRpmUsd} />

      {/* 4-Column Progress Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Overall Completion</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {completionPct}%
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Live / Done</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {doneCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Shipped milestones</p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">In Progress</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {inProgressCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active build / setup</p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs text-slate-400">Planned Queue</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-300 tabular-nums">
            {plannedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Upcoming chains & tools</p>
        </div>
      </div>

      {/* Filter Tabs + Add Custom To-Do */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
          {(
            [
              ['all', `All (${items.length})`],
              ['done', `Live (${doneCount})`],
              ['in_progress', `In Progress (${inProgressCount})`],
              ['planned', `Planned (${plannedCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === key
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-400">
          Click any milestone status to cycle Planned → In Progress → Live
        </span>
      </div>

      {/* Add To-Do Form */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">Add Roadmap Milestone</span>
          <FieldIdeaButton
            fieldType="roadmap_title"
            label="Auto-Generate Milestone Ideas"
            currentValue={newTitle}
            context={`Phase: ${newPhase}\nExisting items: ${items
              .slice(-6)
              .map((i) => i.title)
              .join('; ')}`}
            onApply={(title, detail) => {
              setNewTitle(title);
              if (detail) setNewDetail(detail);
            }}
          />
        </div>

        <form onSubmit={handleAddItem} className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-3">
            <select
              value={newPhase}
              onChange={(e) => setNewPhase(e.target.value as RoadmapItem['phase'])}
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              {PHASES.map((phase) => (
                <option key={phase} value={phase}>
                  {phase}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="New milestone or to-do..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-3">
            <input
              type="text"
              value={newDetail}
              onChange={(e) => setNewDetail(e.target.value)}
              placeholder="Goal or acceptance note..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-1">
            <input
              type="text"
              value={newRail}
              onChange={(e) => setNewRail(e.target.value)}
              placeholder="Stack"
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={saving || !newTitle.trim()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Task</span>
            </button>
          </div>
        </form>
      </div>

      {/* Grouped Phase Sections */}
      <div className="space-y-6">
        {PHASES.map((phase) => {
          const phaseItems = items.filter(
            (i) => i.phase === phase && (filter === 'all' || i.status === filter)
          );
          if (phaseItems.length === 0) return null;

          return (
            <section key={phase} className="space-y-2.5">
              <h2 className="text-sm font-semibold text-slate-200">{phase}</h2>
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827]">
                {phaseItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-800/20"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => void handleCycleStatus(item.id)}
                        className="mt-0.5 shrink-0 transition-transform hover:scale-110"
                        aria-label={`Toggle status for ${item.title}`}
                      >
                        {item.status === 'done' ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : item.status === 'in_progress' ? (
                          <Clock className="h-4 w-4 text-amber-400" />
                        ) : (
                          <Circle className="h-4 w-4 text-slate-500" />
                        )}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <p
                          className={`text-sm font-medium ${
                            item.status === 'done' ? 'text-slate-200' : 'text-slate-100'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs leading-relaxed text-slate-400">
                          {item.detail}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {item.railOrStack}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
                      {item.id === 'rm-20' && onOpenCastingRoom && (
                        <button
                          type="button"
                          onClick={onOpenCastingRoom}
                          className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
                        >
                          <Users className="h-3.5 w-3.5" />
                          <span>Open Interview Room</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCycleStatus(item.id)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          item.status === 'done'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : item.status === 'in_progress'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                              : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {STATUS_LABEL[item.status]}
                      </button>

                      {item.isCustom && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCustom(item.id)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
