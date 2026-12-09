import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Flame,
  Map,
  Pause,
  PauseCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import type { RevenueEngineDefinition, RoadmapItem, StudioConfig } from '../types.ts';
import { resolveRoadmapClientId } from '../lib/roadmapClients.ts';

interface ClientRoadmapPanelProps {
  engine: RevenueEngineDefinition;
  config: StudioConfig;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onOpenMasterRoadmap?: (clientId: string) => void;
}

const STATUS_OPTIONS: Array<{ value: RoadmapItem['status']; label: string }> = [
  { value: 'do_now', label: 'Do Now' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'paused', label: 'Paused' },
  { value: 'planned', label: 'Planned' },
  { value: 'parked', label: 'Parked' },
  { value: 'done', label: 'Live / Done' },
];

function renderStatusIcon(status: RoadmapItem['status']) {
  if (status === 'do_now') return <Flame className="h-4 w-4 text-cyan-400" />;
  if (status === 'done') return <CheckCircle2 className="h-4 w-4 text-emerald-400" />;
  if (status === 'in_progress') return <Clock className="h-4 w-4 text-amber-400" />;
  if (status === 'paused') return <Pause className="h-4 w-4 text-indigo-400" />;
  if (status === 'parked') return <PauseCircle className="h-4 w-4 text-slate-500" />;
  return <Circle className="h-4 w-4 text-slate-500" />;
}

export const ClientRoadmapPanel: React.FC<ClientRoadmapPanelProps> = ({
  engine,
  config,
  onSaveConfig,
  onOpenMasterRoadmap,
}) => {
  const allItems = useMemo(() => config.roadmapItems ?? [], [config.roadmapItems]);
  const clientItems = useMemo(
    () => allItems.filter((item) => resolveRoadmapClientId(item) === engine.id),
    [allItems, engine.id]
  );

  const [statusFilter, setStatusFilter] = useState<'all' | RoadmapItem['status']>('all');
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [railOrStack, setRailOrStack] = useState('');
  const [initialStatus, setInitialStatus] = useState<RoadmapItem['status']>('do_now');
  const [saving, setSaving] = useState(false);

  const visibleItems = useMemo(
    () =>
      statusFilter === 'all'
        ? clientItems
        : clientItems.filter((item) => item.status === statusFilter),
    [clientItems, statusFilter]
  );

  const doneCount = clientItems.filter((i) => i.status === 'done').length;
  const activeCount = clientItems.filter(
    (i) => i.status === 'do_now' || i.status === 'in_progress'
  ).length;
  const completionPct =
    clientItems.length > 0 ? Math.round((doneCount / clientItems.length) * 100) : 0;

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const created: RoadmapItem = {
        id: `rm-${engine.id.slice(0, 12)}-${Date.now().toString(36)}`,
        phase: 'Phase 4 · Colab & Writers Room',
        clientId: engine.id,
        title: title.trim(),
        detail: detail.trim() || `Client roadmap milestone for ${engine.name}.`,
        railOrStack: railOrStack.trim() || engine.niche,
        status: initialStatus,
        isCustom: true,
        sortOrder: 0,
        estimatedDuration: '2–4 hrs',
        estimatedTokens: 35000,
        turnaroundMode: 'standard',
        assignedAgents: [],
      };
      await onSaveConfig({ roadmapItems: [created, ...allItems] });
      setTitle('');
      setDetail('');
      setRailOrStack('');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: RoadmapItem['status']) => {
    setSaving(true);
    try {
      const updated = allItems.map((item) =>
        item.id === id
          ? {
              ...item,
              status: nextStatus,
              ...(nextStatus === 'done' ? { progressPercent: 100 } : {}),
            }
          : item
      );
      await onSaveConfig({ roadmapItems: updated });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setSaving(true);
    try {
      await onSaveConfig({ roadmapItems: allItems.filter((item) => item.id !== id) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Client Roadmap Header & Master Link */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
            <Map className="h-3.5 w-3.5" style={{ color: engine.accentColor || '#10b981' }} />
            <span>DEDICATED CLIENT ROADMAP</span>
            <span aria-hidden="true">·</span>
            <span>{engine.shortLabel}</span>
          </div>
          <h2 className="mt-1 text-base font-bold text-slate-100">
            {engine.name} Milestones & Integration Plan
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Items added here stay scoped to {engine.name} and also appear under the client filter on the main ZeroRun App Roadmap.
          </p>
        </div>

        {onOpenMasterRoadmap && (
          <button
            type="button"
            onClick={() => onOpenMasterRoadmap(engine.id)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open in Main ZeroRun Roadmap</span>
          </button>
        )}
      </div>

      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Client Milestones</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {clientItems.length}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Active (Do Now / WIP)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-400 tabular-nums">
            {activeCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Shipped / Done</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {doneCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Completion</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {completionPct}%
          </p>
        </div>
      </div>

      {/* Add Client Milestone Form */}
      <form
        onSubmit={handleAddMilestone}
        className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3"
      >
        <p className="text-xs font-semibold text-slate-200">
          Add Milestone for {engine.name}
        </p>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`New ${engine.name} milestone...`}
            className="lg:col-span-4 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <input
            type="text"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="Deliverable, DAW/platform target, or acceptance criteria..."
            className="lg:col-span-4 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <input
            type="text"
            value={railOrStack}
            onChange={(e) => setRailOrStack(e.target.value)}
            placeholder="Stack / tool (optional)"
            className="lg:col-span-2 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <div className="lg:col-span-2 flex items-center gap-2">
            <select
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as RoadmapItem['status'])}
              aria-label="Initial milestone status"
              className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>
      </form>

      {/* Status Filter Row */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1 w-fit">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            statusFilter === 'all'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          All ({clientItems.length})
        </button>
        {STATUS_OPTIONS.map((opt) => {
          const count = clientItems.filter((i) => i.status === opt.value).length;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === opt.value
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {opt.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Client Milestones List */}
      <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827]">
        {visibleItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No roadmap items for {engine.name} match this status yet. Add one above or promote docs from Google Drive Project Audit & Triage.
          </div>
        ) : (
          visibleItems.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <span className="mt-0.5 shrink-0">{renderStatusIcon(item.status)}</span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-semibold text-slate-100">{item.title}</p>
                  <p className="text-xs leading-relaxed text-slate-400">{item.detail}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {item.railOrStack}
                    {item.estimatedDuration ? ` · ${item.estimatedDuration}` : ''}
                    {typeof item.progressPercent === 'number'
                      ? ` · ${item.progressPercent}%`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={item.status}
                  disabled={saving}
                  onChange={(e) =>
                    void handleStatusChange(item.id, e.target.value as RoadmapItem['status'])
                  }
                  aria-label={`Status for ${item.title}`}
                  className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {item.isCustom && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete(item.id)}
                    className="rounded-md border border-slate-800 p-1.5 text-slate-500 hover:border-red-500/40 hover:text-red-400"
                    title="Delete custom milestone"
                    aria-label={`Delete ${item.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
