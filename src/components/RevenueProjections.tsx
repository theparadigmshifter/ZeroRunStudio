import React, { useMemo, useState } from 'react';
import { Check, DollarSign, Edit3, Target, TrendingUp } from 'lucide-react';
import type { RevenueGoalsConfig, StudioConfig } from '../types.ts';

interface RevenueProjectionsProps {
  config: StudioConfig;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
}

const SCENARIO_PRESETS: Record<
  RevenueGoalsConfig['projectionScenario'],
  { label: string; avgViewsPerPost: number; blendedRpmUsd: number; compoundingRate: number }
> = {
  conservative: {
    label: 'Conservative',
    avgViewsPerPost: 1800,
    blendedRpmUsd: 1.35,
    compoundingRate: 0.14,
  },
  base: {
    label: 'Base',
    avgViewsPerPost: 4500,
    blendedRpmUsd: 2.4,
    compoundingRate: 0.22,
  },
  breakout: {
    label: 'Breakout',
    avgViewsPerPost: 14000,
    blendedRpmUsd: 3.6,
    compoundingRate: 0.29,
  },
};

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: val >= 100 ? 0 : 2,
  }).format(val);
}

const DEFAULT_GOALS: RevenueGoalsConfig = {
  monthlyGoalUsd: 1500,
  earningsByEngine: {
    satireCommentary: 0,
    vintageComic: 0,
    trendJacking: 0,
    seoDirectory: 0,
  },
  projectionScenario: 'base',
  avgViewsPerPost: 4500,
  blendedRpmUsd: 2.4,
};

export const RevenueProjections: React.FC<RevenueProjectionsProps> = ({
  config,
  onSaveConfig,
}) => {
  const rawGoals = config?.revenueGoals;
  const goals: RevenueGoalsConfig = {
    monthlyGoalUsd: rawGoals?.monthlyGoalUsd ?? DEFAULT_GOALS.monthlyGoalUsd,
    earningsByEngine: {
      satireCommentary: rawGoals?.earningsByEngine?.satireCommentary ?? 0,
      vintageComic: rawGoals?.earningsByEngine?.vintageComic ?? 0,
      trendJacking: rawGoals?.earningsByEngine?.trendJacking ?? 0,
      seoDirectory: rawGoals?.earningsByEngine?.seoDirectory ?? 0,
    },
    projectionScenario: rawGoals?.projectionScenario ?? 'base',
    avgViewsPerPost: rawGoals?.avgViewsPerPost ?? 4500,
    blendedRpmUsd: rawGoals?.blendedRpmUsd ?? 2.4,
  };
  const [editing, setEditing] = useState(false);
  const [editingAssumptions, setEditingAssumptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [draft, setDraft] = useState<RevenueGoalsConfig>(goals);
  const [assumptionsDraft, setAssumptionsDraft] = useState({
    avgViewsPerPost: goals.avgViewsPerPost,
    blendedRpmUsd: goals.blendedRpmUsd,
  });
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const totalLogged =
    goals.earningsByEngine.satireCommentary +
    goals.earningsByEngine.vintageComic +
    goals.earningsByEngine.trendJacking +
    goals.earningsByEngine.seoDirectory;

  const progressPct =
    goals.monthlyGoalUsd > 0
      ? Math.min(100, Math.round((totalLogged / goals.monthlyGoalUsd) * 100))
      : 0;

  // Transparent compounding model:
  // Monthly posts = dailyPostCap * 30 across active workflows.
  // Evergreen library retention adds compounding back-catalog views each month.
  const projection = useMemo(() => {
    const preset = SCENARIO_PRESETS[goals.projectionScenario] ?? SCENARIO_PRESETS.base;
    const monthlyPosts = Math.max(1, config.dailyPostCap || 3) * 30;
    const baseMonthlyViews = monthlyPosts * goals.avgViewsPerPost;

    const months = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const evergreenFactor = 1 + (m - 1) * preset.compoundingRate;
      const monthlyViews = Math.round(baseMonthlyViews * evergreenFactor);
      const monthlyRevenue = Math.round((monthlyViews / 1000) * goals.blendedRpmUsd);
      return {
        month: m,
        label: `M${m}`,
        views: monthlyViews,
        revenue: monthlyRevenue,
      };
    });

    const cumulative12m = months.reduce((sum, item) => sum + item.revenue, 0);
    const month12RunRate = months[11]?.revenue ?? 0;
    const goalHitMonth =
      months.find((m) => m.revenue >= goals.monthlyGoalUsd)?.month ?? null;
    const maxY = Math.max(
      goals.monthlyGoalUsd * 1.15,
      month12RunRate * 1.1,
      500
    );

    return { months, cumulative12m, month12RunRate, goalHitMonth, maxY };
  }, [
    config.dailyPostCap,
    goals.avgViewsPerPost,
    goals.blendedRpmUsd,
    goals.monthlyGoalUsd,
    goals.projectionScenario,
  ]);

  const handleScenarioChange = async (
    scenario: RevenueGoalsConfig['projectionScenario']
  ) => {
    const preset = SCENARIO_PRESETS[scenario];
    const nextGoals: RevenueGoalsConfig = {
      ...goals,
      projectionScenario: scenario,
      avgViewsPerPost: preset.avgViewsPerPost,
      blendedRpmUsd: preset.blendedRpmUsd,
    };
    setDraft(nextGoals);
    setAssumptionsDraft({
      avgViewsPerPost: preset.avgViewsPerPost,
      blendedRpmUsd: preset.blendedRpmUsd,
    });
    await onSaveConfig({ revenueGoals: nextGoals });
  };

  const handleSaveAssumptions = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextGoals: RevenueGoalsConfig = {
        ...goals,
        avgViewsPerPost: Math.max(100, Math.round(assumptionsDraft.avgViewsPerPost)),
        blendedRpmUsd: Math.max(0.1, Number(assumptionsDraft.blendedRpmUsd.toFixed(2))),
      };
      await onSaveConfig({ revenueGoals: nextGoals });
      setEditingAssumptions(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEarnings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({ revenueGoals: draft });
      setEditing(false);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  // SVG chart coordinates
  const svgW = 640;
  const svgH = 220;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const points = projection.months.map((item, i) => {
    const x = padL + (i / 11) * plotW;
    const y = padT + plotH - (item.revenue / projection.maxY) * plotH;
    return { ...item, x, y };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
    padT + plotH
  ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const goalLineY =
    padT +
    plotH -
    Math.min(1, goals.monthlyGoalUsd / projection.maxY) * plotH;

  const activePoint =
    hoveredMonth !== null
      ? points.find((p) => p.month === hoveredMonth) ?? points[11]
      : points[11];

  return (
    <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 5 cols: Earnings & Monthly Goal Tracker */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-5">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-emerald-400">
                Realized Logged Revenue · Actual Payouts
              </p>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono text-3xl font-bold text-slate-100 tabular-nums">
                  {formatCurrency(totalLogged)}
                </span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  / {formatCurrency(goals.monthlyGoalUsd)} target
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDraft(goals);
                setEditing((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{editing ? 'Close' : 'Log Earnings'}</span>
            </button>
          </div>

          {/* Goal Progress Bar */}
          <div className="space-y-1.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-xs text-slate-400 tabular-nums">
              <span>{progressPct}% of monthly target</span>
              <span className="text-emerald-400">100% Net Margin</span>
            </div>
          </div>

          {savedFlag && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>Earnings & monthly goal updated</span>
            </div>
          )}

          {editing ? (
            <form
              onSubmit={handleSaveEarnings}
              className="space-y-3 border-t border-slate-800 pt-4"
            >
              <div>
                <label className="block text-xs text-slate-300">
                  Monthly Revenue Goal (USD)
                </label>
                <input
                  type="number"
                  min={50}
                  step={50}
                  value={draft.monthlyGoalUsd}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      monthlyGoalUsd: Math.max(0, Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-400">
                    01. Satire & Affiliates ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.earningsByEngine.satireCommentary}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        earningsByEngine: {
                          ...prev.earningsByEngine,
                          satireCommentary: Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">
                    02. Comic AdSense/Prints ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.earningsByEngine.vintageComic}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        earningsByEngine: {
                          ...prev.earningsByEngine,
                          vintageComic: Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">
                    03. Beehiiv & Social ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.earningsByEngine.trendJacking}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        earningsByEngine: {
                          ...prev.earningsByEngine,
                          trendJacking: Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">
                    04. SEO Directories ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.earningsByEngine.seoDirectory}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        earningsByEngine: {
                          ...prev.earningsByEngine,
                          seoDirectory: Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Earnings & Target'}
              </button>
            </form>
          ) : (
            <div className="divide-y divide-slate-800/80 border-t border-slate-800 pt-2 text-xs">
              {[
                {
                  name: '01. Satire Shorts & Associates',
                  amount: goals.earningsByEngine.satireCommentary,
                },
                {
                  name: '02. Vintage Comic & Prints',
                  amount: goals.earningsByEngine.vintageComic,
                },
                {
                  name: '03. Trend-Jack & Beehiiv Boosts',
                  amount: goals.earningsByEngine.trendJacking,
                },
                {
                  name: '04. SEO Comparison Directories',
                  amount: goals.earningsByEngine.seoDirectory,
                },
              ].map((row) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between py-2.5"
                >
                  <span className="text-slate-300">{row.name}</span>
                  <span className="font-mono font-medium text-slate-100 tabular-nums">
                    {formatCurrency(row.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
            <span>Log real payouts as channels monetize</span>
          </span>
          <span className="font-mono text-slate-300 tabular-nums">
            Cap {config.dailyPostCap}/day
          </span>
        </div>
      </div>

      {/* Right 7 cols: Interactive 12-Month Compounding Projection */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-100">
                12-Month Modeled Projection
              </h2>
              <span className="font-mono text-[11px] text-amber-400">
                · Hypothesis (Not Actual Revenue)
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
              Formula: ({config.dailyPostCap * 30} posts/mo × {goals.avgViewsPerPost.toLocaleString()}{' '}
              views × Evergreen Factor ÷ 1,000) × ${goals.blendedRpmUsd.toFixed(2)} RPM
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A0E17] p-1">
              {(['conservative', 'base', 'breakout'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => void handleScenarioChange(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    goals.projectionScenario === key
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {SCENARIO_PRESETS[key].label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setAssumptionsDraft({
                  avgViewsPerPost: goals.avgViewsPerPost,
                  blendedRpmUsd: goals.blendedRpmUsd,
                });
                setEditingAssumptions((v) => !v);
              }}
              className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-emerald-500/60 hover:text-emerald-300 whitespace-nowrap"
            >
              {editingAssumptions ? 'Close Inputs' : 'Edit Assumptions'}
            </button>
          </div>
        </div>

        {editingAssumptions && (
          <form
            onSubmit={handleSaveAssumptions}
            className="mt-3 grid grid-cols-1 gap-3 rounded-md border border-slate-800 bg-[#0A0E17] p-3 sm:grid-cols-3 sm:items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-400">
                Assumed Avg Views / Post
              </label>
              <input
                type="number"
                min={100}
                step={250}
                value={assumptionsDraft.avgViewsPerPost}
                onChange={(e) =>
                  setAssumptionsDraft((prev) => ({
                    ...prev,
                    avgViewsPerPost: Math.max(100, Number(e.target.value)),
                  }))
                }
                className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">
                Assumed Blended RPM ($)
              </label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={assumptionsDraft.blendedRpmUsd}
                onChange={(e) =>
                  setAssumptionsDraft((prev) => ({
                    ...prev,
                    blendedRpmUsd: Math.max(0.1, Number(e.target.value)),
                  }))
                }
                className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? 'Updating...' : 'Apply Assumptions'}
            </button>
          </form>
        )}

        {/* SVG Area + Line Chart */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between font-mono text-xs text-slate-300 tabular-nums">
            <span>
              Month {activePoint.month} Estimate:{' '}
              <strong className="text-emerald-400">
                {formatCurrency(activePoint.revenue)}/mo
              </strong>{' '}
              · {(activePoint.views / 1000).toFixed(0)}k views
            </span>
            <span className="inline-flex items-center gap-1 text-amber-400">
              <Target className="h-3.5 w-3.5" />
              <span>Goal Line: {formatCurrency(goals.monthlyGoalUsd)}</span>
            </span>
          </div>

          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-52 w-full overflow-visible"
            role="img"
            aria-label="12-month projected revenue curve"
          >
            <defs>
              <linearGradient id="zerorunArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padT + plotH - ratio * plotH;
              const val = Math.round(projection.maxY * ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={y}
                    y2={y}
                    stroke="#1F2937"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    ${val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                  </text>
                </g>
              );
            })}

            {/* Monthly Goal Threshold */}
            <line
              x1={padL}
              x2={svgW - padR}
              y1={goalLineY}
              y2={goalLineY}
              stroke="#D97706"
              strokeWidth="1.25"
              strokeDasharray="4 4"
            />

            {/* Area & Line */}
            <path d={areaPath} fill="url(#zerorunArea)" />
            <path
              d={linePath}
              fill="none"
              stroke="#10B981"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Data Points & X Axis Labels */}
            {points.map((pt) => {
              const isSelected = activePoint.month === pt.month;
              return (
                <g
                  key={pt.month}
                  onMouseEnter={() => setHoveredMonth(pt.month)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 5 : 3}
                    fill={isSelected ? '#34D399' : '#10B981'}
                    stroke="#0A0E17"
                    strokeWidth="1.5"
                  />
                  <rect
                    x={pt.x - 18}
                    y={padT}
                    width={36}
                    height={plotH + padB}
                    fill="transparent"
                  />
                  <text
                    x={pt.x}
                    y={svgH - 6}
                    textAnchor="middle"
                    fill={isSelected ? '#F1F5F9' : '#64748B'}
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Summary Metrics & Scenario Assumption Table */}
        <div className="mt-4 space-y-4 border-t border-slate-800 pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <p className="text-[11px] text-slate-400">Modeled M12 Run-Rate</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-emerald-400 tabular-nums">
                {formatCurrency(projection.month12RunRate)}/mo
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Modeled 12-Mo Total</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-slate-100 tabular-nums">
                {formatCurrency(projection.cumulative12m)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Modeled Target Hit</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-slate-100 tabular-nums">
                {projection.goalHitMonth
                  ? `Month ${projection.goalHitMonth}`
                  : 'Scale Cadence'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-slate-800 bg-[#0A0E17]">
            <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500">
                  <th className="px-3 py-1.5 font-medium">Scenario Case</th>
                  <th className="px-3 py-1.5 font-medium text-right">Avg Views</th>
                  <th className="px-3 py-1.5 font-medium text-right">RPM</th>
                  <th className="px-3 py-1.5 font-medium text-right">Catalog Lift</th>
                  <th className="px-3 py-1.5 font-medium text-right">M12 Est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(['conservative', 'base', 'breakout'] as const).map((key) => {
                  const p = SCENARIO_PRESETS[key];
                  const monthlyPosts = Math.max(1, config.dailyPostCap || 3) * 30;
                  const m12Est = Math.round(
                    ((monthlyPosts * p.avgViewsPerPost * (1 + 11 * p.compoundingRate)) / 1000) *
                      p.blendedRpmUsd
                  );
                  const active = goals.projectionScenario === key;
                  return (
                    <tr
                      key={key}
                      className={active ? 'bg-emerald-950/20 text-slate-100' : 'text-slate-400'}
                    >
                      <td className="px-3 py-1.5 font-sans font-medium">
                        {p.label}
                        {active ? <span className="ml-1.5 text-emerald-400">· active</span> : null}
                      </td>
                      <td className="px-3 py-1.5 text-right">{p.avgViewsPerPost.toLocaleString()}</td>
                      <td className="px-3 py-1.5 text-right">${p.blendedRpmUsd.toFixed(2)}</td>
                      <td className="px-3 py-1.5 text-right">+{Math.round(p.compoundingRate * 100)}%/mo</td>
                      <td className="px-3 py-1.5 text-right font-semibold text-slate-200">
                        {formatCurrency(m12Est)}/mo
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
};
