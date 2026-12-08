import React, { useState } from 'react';
import { Download, Plus, Search, Trash2 } from 'lucide-react';
import type { EngineId, StudioState } from '../types.ts';

interface LedgersPanelProps {
  state: StudioState;
  onAddWinner: (params: {
    engineId: EngineId;
    hook: string;
    scriptSnippet: string;
    criticScore: number;
    notes: string;
  }) => Promise<void>;
  onDeleteWinner: (id: string) => Promise<void>;
  onDeleteHistory: (hash: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export const LedgersPanel: React.FC<LedgersPanelProps> = ({
  state,
  onAddWinner,
  onDeleteWinner,
  onDeleteHistory,
  onClearHistory,
}) => {
  const [activeTab, setActiveTab] = useState<'winners' | 'history'>('winners');
  const [search, setSearch] = useState('');
  const [newHook, setNewHook] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newEngine, setNewEngine] = useState<EngineId>('satire-commentary');
  const [adding, setAdding] = useState(false);

  const downloadJson = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHook.trim()) return;
    setAdding(true);
    try {
      await onAddWinner({
        engineId: newEngine,
        hook: newHook.trim(),
        scriptSnippet: newHook.trim(),
        criticScore: 9,
        notes: newNotes.trim() || 'Added manually to few-shot pool',
      });
      setNewHook('');
      setNewNotes('');
    } finally {
      setAdding(false);
    }
  };

  const filteredWinners = state.winners.filter((w) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      w.hook.toLowerCase().includes(q) ||
      w.notes.toLowerCase().includes(q) ||
      w.engineId.toLowerCase().includes(q)
    );
  });

  const filteredHistory = state.history.filter((h) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      h.title.toLowerCase().includes(q) ||
      h.topicHash.toLowerCase().includes(q) ||
      h.engineId.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Self-Tuning Few-Shot Memory & 48-Hour Topic Deduplication
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Winners & History Ledgers
          </h1>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadJson(
              activeTab === 'winners' ? 'winners.json' : 'history.json',
              activeTab === 'winners' ? state.winners : state.history
            )
          }
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#111827] px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download {activeTab === 'winners' ? 'winners.json' : 'history.json'}</span>
        </button>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('winners')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'winners'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            winners.json ({state.winners.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'history'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            history.json ({state.history.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search hooks, titles, or hashes..."
              className="w-full rounded-md border border-slate-700 bg-[#111827] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          {activeTab === 'history' && state.history.length > 0 && (
            <button
              type="button"
              onClick={() => void onClearHistory()}
              className="rounded-md border border-red-500/30 bg-red-950/20 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-950/40 whitespace-nowrap shrink-0"
            >
              Clear History
            </button>
          )}
        </div>
      </div>

      {activeTab === 'winners' ? (
        <div className="space-y-5">
          <form
            onSubmit={handleAdd}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#111827] p-4 lg:grid-cols-12"
          >
            <div className="lg:col-span-3">
              <select
                value={newEngine}
                onChange={(e) => setNewEngine(e.target.value as EngineId)}
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="satire-commentary">Engine 01 · Satire</option>
                <option value="trend-jacking">Engine 03 · Trend-Jack</option>
              </select>
            </div>
            <div className="lg:col-span-5">
              <input
                type="text"
                value={newHook}
                onChange={(e) => setNewHook(e.target.value)}
                placeholder="Add a high-performing 3-second hook for few-shot injection..."
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Retention note..."
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <button
                type="submit"
                disabled={adding || !newHook.trim()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Hook</span>
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827]">
            {filteredWinners.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No winning hooks stored yet. Promote any passing run or add one above.
              </div>
            ) : (
              filteredWinners.map((w) => (
                <div
                  key={w.id}
                  className="flex items-start justify-between gap-4 p-4 hover:bg-slate-800/20"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-100">"{w.hook}"</p>
                    <p className="font-mono text-xs text-slate-400 tabular-nums">
                      {w.engineId} · Score {w.criticScore}/10 · {w.notes} ·{' '}
                      {w.addedAt.slice(0, 10)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteWinner(w.id)}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400 transition-colors shrink-0"
                    aria-label="Remove winner hook"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                <th className="px-4 py-3">Topic Hash</th>
                <th className="px-4 py-3">Topic Title</th>
                <th className="px-4 py-3">Engine</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Logged At</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Deduplication ledger is empty. Running any engine logs its topic hash here for
                    48 hours.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((h) => (
                  <tr key={h.topicHash} className="hover:bg-slate-800/25">
                    <td className="px-4 py-3 font-mono text-xs text-slate-300 tabular-nums">
                      {h.topicHash}
                    </td>
                    <td className="px-4 py-3 text-slate-100 max-w-md truncate">{h.title}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{h.engineId}</td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <span
                        className={
                          h.status === 'aborted'
                            ? 'text-red-400'
                            : h.status === 'rewritten'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }
                      >
                        {h.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {h.loggedAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void onDeleteHistory(h.topicHash)}
                        className="rounded p-1 text-slate-500 hover:text-red-400"
                        aria-label="Delete history entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
