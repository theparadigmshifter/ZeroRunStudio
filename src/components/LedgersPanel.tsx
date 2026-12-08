import React, { useMemo, useState } from 'react';
import { Check, Cpu, Download, Plus, Save, Search, Trash2 } from 'lucide-react';
import type { AiBudgetConfig, EngineId, StudioConfig, StudioState } from '../types.ts';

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
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  onClearAiUsage: () => Promise<void>;
}

const DEFAULT_BUDGET: AiBudgetConfig = {
  dailyCallLimit: 40,
  dailyTokenLimit: 250000,
  monthlyHardUsdCeiling: 0,
  paidFallbackOnFreeFail: true,
};

export const LedgersPanel: React.FC<LedgersPanelProps> = ({
  state,
  onAddWinner,
  onDeleteWinner,
  onDeleteHistory,
  onClearHistory,
  onSaveConfig,
  onClearAiUsage,
}) => {
  const [activeTab, setActiveTab] = useState<'winners' | 'history' | 'usage'>('winners');
  const [search, setSearch] = useState('');
  const [newHook, setNewHook] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newEngine, setNewEngine] = useState<EngineId>('satire-commentary');
  const [adding, setAdding] = useState(false);

  const currentBudget = state.config.aiBudget ?? DEFAULT_BUDGET;
  const [budgetDraft, setBudgetDraft] = useState<AiBudgetConfig>(currentBudget);
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetSaved, setBudgetSaved] = useState(false);

  React.useEffect(() => {
    setBudgetDraft(state.config.aiBudget ?? DEFAULT_BUDGET);
  }, [state.config.aiBudget]);

  const usageLog = state.aiUsageLog ?? [];

  const usageStats = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayItems = usageLog.filter((e) => e.timestamp.startsWith(todayPrefix));
    const callsToday = todayItems.length;
    const tokensToday = todayItems.reduce((sum, e) => sum + (e.totalTokens || 0), 0);
    const actualCostToday = todayItems.reduce((sum, e) => sum + (e.actualCostUsd || 0), 0);
    const paidEquivToday = todayItems.reduce(
      (sum, e) => sum + (e.estimatedPaidEquivalentUsd || 0),
      0
    );
    const paidEquivTotal = usageLog.reduce(
      (sum, e) => sum + (e.estimatedPaidEquivalentUsd || 0),
      0
    );
    return {
      callsToday,
      tokensToday,
      actualCostToday,
      paidEquivToday,
      paidEquivTotal,
    };
  }, [usageLog]);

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

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    setBudgetSaved(false);
    try {
      await onSaveConfig({ aiBudget: budgetDraft });
      setBudgetSaved(true);
      setTimeout(() => setBudgetSaved(false), 2200);
    } finally {
      setSavingBudget(false);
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

  const filteredUsage = usageLog.filter((u) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      u.model.toLowerCase().includes(q) ||
      u.operation.toLowerCase().includes(q) ||
      (u.engineId ?? '').toLowerCase().includes(q) ||
      u.status.toLowerCase().includes(q)
    );
  });

  const downloadFilename =
    activeTab === 'winners'
      ? 'winners.json'
      : activeTab === 'history'
        ? 'history.json'
        : 'ai-usage-ledger.json';

  const downloadPayload =
    activeTab === 'winners'
      ? state.winners
      : activeTab === 'history'
        ? state.history
        : usageLog;

  const callPct = Math.min(
    100,
    Math.round((usageStats.callsToday / Math.max(1, currentBudget.dailyCallLimit)) * 100)
  );
  const tokenPct = Math.min(
    100,
    Math.round((usageStats.tokensToday / Math.max(1, currentBudget.dailyTokenLimit)) * 100)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Self-Tuning Few-Shot Memory · 48h Topic Deduplication · Centralized AI Budget Ledger
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Ledgers & AI Usage
          </h1>
        </div>
        <button
          type="button"
          onClick={() => downloadJson(downloadFilename, downloadPayload)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#111827] px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download {downloadFilename}</span>
        </button>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1 w-fit">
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
          <button
            type="button"
            onClick={() => setActiveTab('usage')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'usage'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>AI Usage & Budget ({usageLog.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'usage'
                  ? 'Filter by model, engine, or status...'
                  : 'Search hooks, titles, or hashes...'
              }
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
          {activeTab === 'usage' && usageLog.length > 0 && (
            <button
              type="button"
              onClick={() => void onClearAiUsage()}
              className="rounded-md border border-red-500/30 bg-red-950/20 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-950/40 whitespace-nowrap shrink-0"
            >
              Clear Usage Log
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
      ) : activeTab === 'history' ? (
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
      ) : (
        <div className="space-y-5">
          {/* 4-Column Budget & Usage Summary */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-2">
              <p className="text-xs text-slate-400">Daily Gemini Calls</p>
              <p className="font-mono text-xl font-semibold text-slate-100 tabular-nums">
                {usageStats.callsToday} / {currentBudget.dailyCallLimit}
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full ${
                    callPct >= 85 ? 'bg-red-500' : callPct >= 60 ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${callPct}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-2">
              <p className="text-xs text-slate-400">Daily Token Usage</p>
              <p className="font-mono text-xl font-semibold text-slate-100 tabular-nums">
                {usageStats.tokensToday.toLocaleString()}
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full ${
                    tokenPct >= 85 ? 'bg-red-500' : tokenPct >= 60 ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${tokenPct}%` }}
                />
              </div>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                Cap: {currentBudget.dailyTokenLimit.toLocaleString()} tokens/day
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <p className="text-xs text-slate-400">Actual Free-Tier Spend</p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-emerald-400 tabular-nums">
                ${usageStats.actualCostToday.toFixed(2)}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                Hard ceiling: ${currentBudget.monthlyHardUsdCeiling.toFixed(2)}/mo
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <p className="text-xs text-slate-400">Paid-Tier Equivalent Est.</p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                ${usageStats.paidEquivToday.toFixed(4)}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                Rolling log total: ${usageStats.paidEquivTotal.toFixed(4)}
              </p>
            </div>
          </div>

          {/* Budget Ceilings Form */}
          <form
            onSubmit={handleSaveBudget}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#111827] p-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          >
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Daily Call Ceiling
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={budgetDraft.dailyCallLimit}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    dailyCallLimit: Math.max(1, Number(e.target.value)),
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Daily Token Ceiling
              </label>
              <input
                type="number"
                min={5000}
                max={5000000}
                step={5000}
                value={budgetDraft.dailyTokenLimit}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    dailyTokenLimit: Math.max(5000, Number(e.target.value)),
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Monthly Hard USD Ceiling
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                step={1}
                value={budgetDraft.monthlyHardUsdCeiling}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    monthlyHardUsdCeiling: Math.max(0, Number(e.target.value)),
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingBudget}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                {budgetSaved ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Caps Saved</span>
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingBudget ? 'Saving...' : 'Save Budget Caps'}</span>
                  </>
                )}
              </button>
            </div>

            <label className="sm:col-span-2 lg:col-span-4 flex items-center gap-2.5 border-t border-slate-800/80 pt-3 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(budgetDraft.paidFallbackOnFreeFail)}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    paidFallbackOnFreeFail: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-[#0A0E17] accent-emerald-500"
              />
              <span>
                <span className="font-semibold text-slate-100">
                  Fallback to Paid Tokens if $0 Free Tier fails
                </span>{' '}
                <span className="text-slate-400">
                  — Always tries $0 Flash Lite first; automatically fails over to paid Hydrogen / Neon only on 503 busy or 429 daily quota errors.
                </span>
              </span>
            </label>
          </form>

          {/* Usage Table */}
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 font-medium text-slate-400">
                  <th className="px-4 py-3">Timestamp (UTC)</th>
                  <th className="px-4 py-3">Operation</th>
                  <th className="px-4 py-3">Model · Tier</th>
                  <th className="px-4 py-3 text-right">Tokens (In / Out)</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3 text-right">Paid Equiv.</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                {filteredUsage.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center font-sans text-slate-400">
                      No Gemini calls logged yet. Every pipeline run, workflow run, and search idea
                      request records real token usage and latency here.
                    </td>
                  </tr>
                ) : (
                  filteredUsage.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-800/25">
                      <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                        {entry.timestamp.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                        {entry.operation}
                        {entry.engineId ? (
                          <span className="text-slate-500"> · {entry.engineId}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                        {entry.model} <span className="text-slate-500">· {entry.qualityTier}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-200 whitespace-nowrap">
                        {entry.inputTokens.toLocaleString()} / {entry.outputTokens.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-400 whitespace-nowrap">
                        {entry.latencyMs.toLocaleString()} ms
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300 whitespace-nowrap">
                        ${entry.estimatedPaidEquivalentUsd.toFixed(5)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={
                            entry.status === 'ok' ? 'text-emerald-400' : 'text-red-400'
                          }
                          title={entry.errorMessage}
                        >
                          {entry.status === 'ok' ? 'ok ($0.00)' : 'error'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
