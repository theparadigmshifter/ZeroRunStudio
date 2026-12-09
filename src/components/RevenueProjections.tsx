import React, { useEffect, useMemo, useState } from 'react';
import { Check, DollarSign, Edit3, Target, TrendingUp } from 'lucide-react';
import type {
  MusicDistributionState,
  RevenueEngineDefinition,
  RevenueGoalsConfig,
  RevenueStreamAssumptions,
  StudioConfig,
} from '../types.ts';
import { getAllStudioEngines } from '../lib/engineRegistry.ts';

interface RevenueProjectionsProps {
  config: StudioConfig;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
}

type ProjectionStreamFilter = 'all' | 'content' | 'music' | 'plugins';

interface ScenarioPreset {
  label: string;
  avgViewsPerPost: number;
  blendedRpmUsd: number;
  compoundingRate: number;
  streamAssumptions: RevenueStreamAssumptions;
}

const SCENARIO_PRESETS: Record<RevenueGoalsConfig['projectionScenario'], ScenarioPreset> = {
  conservative: {
    label: 'Conservative',
    avgViewsPerPost: 1800,
    blendedRpmUsd: 1.35,
    compoundingRate: 0.14,
    streamAssumptions: {
      musicMonthlyStreams: 6000,
      musicBandcampUnits: 5,
      musicSyncDealsPerYear: 1,
      pluginMonthlyUnits: 6,
      pluginPriceUsd: 29,
    },
  },
  base: {
    label: 'Base',
    avgViewsPerPost: 4500,
    blendedRpmUsd: 2.4,
    compoundingRate: 0.22,
    streamAssumptions: {
      musicMonthlyStreams: 18000,
      musicBandcampUnits: 14,
      musicSyncDealsPerYear: 2,
      pluginMonthlyUnits: 18,
      pluginPriceUsd: 39,
    },
  },
  breakout: {
    label: 'Breakout',
    avgViewsPerPost: 14000,
    blendedRpmUsd: 3.6,
    compoundingRate: 0.29,
    streamAssumptions: {
      musicMonthlyStreams: 65000,
      musicBandcampUnits: 45,
      musicSyncDealsPerYear: 5,
      pluginMonthlyUnits: 55,
      pluginPriceUsd: 49,
    },
  },
};

const BUILT_IN_EARNINGS_KEY_MAP: Record<
  string,
  keyof RevenueGoalsConfig['earningsByEngine']
> = {
  'satire-commentary': 'satireCommentary',
  'vintage-comic': 'vintageComic',
  'trend-jacking': 'trendJacking',
  'seo-directory': 'seoDirectory',
};

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: val >= 100 ? 0 : 2,
  }).format(val);
}

function getEngineLoggedAmount(
  engine: RevenueEngineDefinition,
  goals: RevenueGoalsConfig
): number {
  const builtInKey = BUILT_IN_EARNINGS_KEY_MAP[engine.id];
  if (builtInKey) {
    return Number(goals.earningsByEngine[builtInKey] ?? 0) || 0;
  }
  return Number(goals.customEngineEarnings?.[engine.id] ?? 0) || 0;
}

const DEFAULT_GOALS: RevenueGoalsConfig = {
  monthlyGoalUsd: 1500,
  earningsByEngine: {
    satireCommentary: 0,
    vintageComic: 0,
    trendJacking: 0,
    seoDirectory: 0,
  },
  customEngineEarnings: {},
  projectionScenario: 'base',
  avgViewsPerPost: 4500,
  blendedRpmUsd: 2.4,
  streamAssumptions: SCENARIO_PRESETS.base.streamAssumptions,
};

export const RevenueProjections: React.FC<RevenueProjectionsProps> = ({
  config,
  onSaveConfig,
}) => {
  const studioEngines = useMemo(() => getAllStudioEngines(config), [config]);
  const rawGoals = config?.revenueGoals;
  const scenarioKey = rawGoals?.projectionScenario ?? 'base';
  const presetForScenario = SCENARIO_PRESETS[scenarioKey] ?? SCENARIO_PRESETS.base;

  const goals: RevenueGoalsConfig = useMemo(
    () => ({
      monthlyGoalUsd: rawGoals?.monthlyGoalUsd ?? DEFAULT_GOALS.monthlyGoalUsd,
      earningsByEngine: {
        satireCommentary: rawGoals?.earningsByEngine?.satireCommentary ?? 0,
        vintageComic: rawGoals?.earningsByEngine?.vintageComic ?? 0,
        trendJacking: rawGoals?.earningsByEngine?.trendJacking ?? 0,
        seoDirectory: rawGoals?.earningsByEngine?.seoDirectory ?? 0,
      },
      customEngineEarnings: {
        ...(rawGoals?.customEngineEarnings ?? {}),
      },
      projectionScenario: scenarioKey,
      avgViewsPerPost: rawGoals?.avgViewsPerPost ?? presetForScenario.avgViewsPerPost,
      blendedRpmUsd: rawGoals?.blendedRpmUsd ?? presetForScenario.blendedRpmUsd,
      streamAssumptions: {
        ...presetForScenario.streamAssumptions,
        ...(rawGoals?.streamAssumptions ?? {}),
      },
    }),
    [rawGoals, scenarioKey, presetForScenario]
  );

  const [liveReleaseCount, setLiveReleaseCount] = useState<number>(1);
  const [streamFilter, setStreamFilter] = useState<ProjectionStreamFilter>('all');
  const [editing, setEditing] = useState(false);
  const [editingAssumptions, setEditingAssumptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [draft, setDraft] = useState<RevenueGoalsConfig>(goals);
  const [assumptionsDraft, setAssumptionsDraft] = useState<{
    avgViewsPerPost: number;
    blendedRpmUsd: number;
    streamAssumptions: RevenueStreamAssumptions;
  }>({
    avgViewsPerPost: goals.avgViewsPerPost,
    blendedRpmUsd: goals.blendedRpmUsd,
    streamAssumptions: goals.streamAssumptions ?? SCENARIO_PRESETS.base.streamAssumptions,
  });
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  // Sync live Paradigm Shifter DnB release count so projections reflect real studio catalog
  useEffect(() => {
    let active = true;
    fetch('/api/music/chain')
      .then((r) => (r.ok ? (r.json() as Promise<MusicDistributionState>) : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.releases)) return;
        setLiveReleaseCount(Math.max(1, data.releases.length));
      })
      .catch(() => {
        // Keep baseline release multiplier if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const totalLogged = useMemo(
    () => studioEngines.reduce((sum, eng) => sum + getEngineLoggedAmount(eng, goals), 0),
    [studioEngines, goals]
  );

  const progressPct =
    goals.monthlyGoalUsd > 0
      ? Math.min(100, Math.round((totalLogged / goals.monthlyGoalUsd) * 100))
      : 0;

  const hasMusicClient = studioEngines.some((e) => e.id === 'paradigm-shifter-dnb');
  const hasPluginClient = studioEngines.some((e) => e.id === 'sonic-architects');
  const activeContentEnginesCount = Math.max(
    1,
    studioEngines.filter((e) => e.id !== 'paradigm-shifter-dnb' && e.id !== 'sonic-architects').length
  );

  // Transparent Multi-Stream Compounding Model:
  // 1) Content & Affiliates: (dailyPostCap * 30 * avgViewsPerPost * evergreenFactor / 1000) * blendedRpmUsd
  // 2) Music & Sync (Paradigm Shifter DnB): Spotify ($0.0038/stream * catalog growth) + Bandcamp VIPs ($9 net/unit) + Sync ($650/deal pro-rated)
  // 3) Plugin Licenses (Sonic Architects · Vibe Selectha): Beta launch Month 2 -> steady unit ramp * license price
  const projection = useMemo(() => {
    const preset = SCENARIO_PRESETS[goals.projectionScenario] ?? SCENARIO_PRESETS.base;
    const stream = goals.streamAssumptions ?? preset.streamAssumptions;
    const monthlyPosts = Math.max(1, config.dailyPostCap || 3) * 30;
    const baseMonthlyViews = monthlyPosts * goals.avgViewsPerPost;
    const releaseFactor = 1 + Math.min(4, Math.max(0, liveReleaseCount - 1)) * 0.18;

    const months = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const evergreenFactor = 1 + (m - 1) * preset.compoundingRate;
      const contentViews = Math.round(baseMonthlyViews * evergreenFactor);
      const contentRevenue = Math.round((contentViews / 1000) * goals.blendedRpmUsd);

      const musicCatalogLift = 1 + (m - 1) * 0.12;
      const streamingRev =
        stream.musicMonthlyStreams * releaseFactor * musicCatalogLift * 0.0038;
      const bandcampRev = stream.musicBandcampUnits * (1 + (m - 1) * 0.08) * 9;
      const syncMonthlyAvg = (stream.musicSyncDealsPerYear * 650) / 12;
      const musicRevenue = hasMusicClient
        ? Math.round(streamingRev + bandcampRev + (m >= 3 ? syncMonthlyAvg : 0))
        : 0;

      // Vibe Selectha VST3/AU: Month 1 beta cohort (0 paid), Month 2 soft launch (40%), scaling linearly with word-of-mouth
      const pluginRamp = m === 1 ? 0 : m === 2 ? 0.45 : 0.7 + (m - 2) * 0.14;
      const pluginRevenue = hasPluginClient
        ? Math.round(stream.pluginMonthlyUnits * pluginRamp * stream.pluginPriceUsd)
        : 0;

      const totalRevenue = contentRevenue + musicRevenue + pluginRevenue;
      const selectedRevenue =
        streamFilter === 'content'
          ? contentRevenue
          : streamFilter === 'music'
            ? musicRevenue
            : streamFilter === 'plugins'
              ? pluginRevenue
              : totalRevenue;

      return {
        month: m,
        label: `M${m}`,
        views: contentViews,
        contentRevenue,
        musicRevenue,
        pluginRevenue,
        totalRevenue,
        revenue: selectedRevenue,
      };
    });

    const cumulative12m = months.reduce((sum, item) => sum + item.revenue, 0);
    const cumulativeContent = months.reduce((sum, item) => sum + item.contentRevenue, 0);
    const cumulativeMusic = months.reduce((sum, item) => sum + item.musicRevenue, 0);
    const cumulativePlugins = months.reduce((sum, item) => sum + item.pluginRevenue, 0);
    const month12 = months[11];
    const month12RunRate = month12?.revenue ?? 0;
    const goalHitMonth =
      months.find((m) => m.revenue >= goals.monthlyGoalUsd)?.month ?? null;
    const maxY = Math.max(goals.monthlyGoalUsd * 1.15, month12RunRate * 1.1, 500);

    return {
      months,
      cumulative12m,
      cumulativeContent,
      cumulativeMusic,
      cumulativePlugins,
      month12RunRate,
      month12Content: month12?.contentRevenue ?? 0,
      month12Music: month12?.musicRevenue ?? 0,
      month12Plugins: month12?.pluginRevenue ?? 0,
      goalHitMonth,
      maxY,
    };
  }, [
    config.dailyPostCap,
    goals.avgViewsPerPost,
    goals.blendedRpmUsd,
    goals.monthlyGoalUsd,
    goals.projectionScenario,
    goals.streamAssumptions,
    hasMusicClient,
    hasPluginClient,
    liveReleaseCount,
    streamFilter,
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
      streamAssumptions: { ...preset.streamAssumptions },
    };
    setDraft(nextGoals);
    setAssumptionsDraft({
      avgViewsPerPost: preset.avgViewsPerPost,
      blendedRpmUsd: preset.blendedRpmUsd,
      streamAssumptions: { ...preset.streamAssumptions },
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
        streamAssumptions: {
          musicMonthlyStreams: Math.max(
            0,
            Math.round(assumptionsDraft.streamAssumptions.musicMonthlyStreams)
          ),
          musicBandcampUnits: Math.max(
            0,
            Math.round(assumptionsDraft.streamAssumptions.musicBandcampUnits)
          ),
          musicSyncDealsPerYear: Math.max(
            0,
            Math.round(assumptionsDraft.streamAssumptions.musicSyncDealsPerYear)
          ),
          pluginMonthlyUnits: Math.max(
            0,
            Math.round(assumptionsDraft.streamAssumptions.pluginMonthlyUnits)
          ),
          pluginPriceUsd: Math.max(
            1,
            Math.round(assumptionsDraft.streamAssumptions.pluginPriceUsd)
          ),
        },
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

  const updateDraftEngineAmount = (engine: RevenueEngineDefinition, value: number) => {
    const clean = Math.max(0, Number.isFinite(value) ? value : 0);
    const builtInKey = BUILT_IN_EARNINGS_KEY_MAP[engine.id];
    if (builtInKey) {
      setDraft((prev) => ({
        ...prev,
        earningsByEngine: {
          ...prev.earningsByEngine,
          [builtInKey]: clean,
        },
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        customEngineEarnings: {
          ...(prev.customEngineEarnings ?? {}),
          [engine.id]: clean,
        },
      }));
    }
  };

  // SVG chart coordinates
  const svgW = 640;
  const svgH = 220;
  const padL = 52;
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
    padT + plotH - Math.min(1, goals.monthlyGoalUsd / projection.maxY) * plotH;

  const activePoint =
    hoveredMonth !== null
      ? points.find((p) => p.month === hoveredMonth) ?? points[11]
      : points[11];

  const streamAccent =
    streamFilter === 'music'
      ? '#f59e0b'
      : streamFilter === 'plugins'
        ? '#06b6d4'
        : '#10b981';

  const currentAssumptions =
    goals.streamAssumptions ?? SCENARIO_PRESETS.base.streamAssumptions;

  return (
    <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 5 cols: Realized Earnings & Dynamic All-Engine Goal Tracker */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-5">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-emerald-400">
                Realized Logged Revenue · All {studioEngines.length} Active Engines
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
              <span>Earnings &amp; monthly goal updated</span>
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

              <div className="grid max-h-64 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {studioEngines.map((eng) => (
                  <div key={eng.id}>
                    <label className="block truncate text-[11px] text-slate-400" title={eng.shortLabel}>
                      {eng.shortLabel} ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={getEngineLoggedAmount(eng, draft)}
                      onChange={(e) => updateDraftEngineAmount(eng, Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                ))}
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
              {studioEngines.map((eng) => {
                const amount = getEngineLoggedAmount(eng, goals);
                return (
                  <div
                    key={eng.id}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span className="truncate text-slate-300" title={eng.name}>
                      {eng.shortLabel}
                    </span>
                    <span className="font-mono font-medium text-slate-100 tabular-nums shrink-0">
                      {formatCurrency(amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
            <span>Synced to sidebar order &amp; live engines</span>
          </span>
          <span className="font-mono text-slate-300 tabular-nums">
            Cap {config.dailyPostCap}/day
          </span>
        </div>
      </div>

      {/* Right 7 cols: Multi-Stream 12-Month Modeled Projection */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-7">
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                <h2 className="text-base font-semibold text-slate-100">
                  12-Month Multi-Stream Projection
                </h2>
                <span className="font-mono text-[11px] text-amber-400">
                  · Hypothesis (Not Actual Revenue)
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                {streamFilter === 'content'
                  ? `Content (${activeContentEnginesCount} engines): (${config.dailyPostCap * 30} posts/mo × ${goals.avgViewsPerPost.toLocaleString()} views × Evergreen ÷ 1k) × $${goals.blendedRpmUsd.toFixed(2)} RPM`
                  : streamFilter === 'music'
                    ? `Music & Sync (${liveReleaseCount} release${liveReleaseCount === 1 ? '' : 's'}): ${currentAssumptions.musicMonthlyStreams.toLocaleString()} streams/mo + ${currentAssumptions.musicBandcampUnits} VIP packs + ${currentAssumptions.musicSyncDealsPerYear} sync/yr`
                    : streamFilter === 'plugins'
                      ? `Sonic Architects VST3/AU: ${currentAssumptions.pluginMonthlyUnits} units/mo ramp × $${currentAssumptions.pluginPriceUsd} license (launch M2)`
                      : `Combined: Content RPM + Paradigm Shifter DnB (${liveReleaseCount} live release${liveReleaseCount === 1 ? '' : 's'}) + Vibe Selectha VST3/AU`}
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
                    streamAssumptions: { ...currentAssumptions },
                  });
                  setEditingAssumptions((v) => !v);
                }}
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
              >
                {editingAssumptions ? 'Close' : 'Edit Assumptions'}
              </button>
            </div>
          </div>

          {/* Interactive Stream Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Streams' },
                { id: 'content', label: `Content & Affiliates (${activeContentEnginesCount})` },
                { id: 'music', label: 'Music & Sync (DnB)' },
                { id: 'plugins', label: 'Plugin Licenses (VST3)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStreamFilter(tab.id)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  streamFilter === tab.id
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-[#0A0E17] text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Editable Assumptions Drawer */}
          {editingAssumptions && (
            <form
              onSubmit={handleSaveAssumptions}
              className="space-y-3 rounded-md border border-slate-800 bg-[#0A0E17] p-3.5"
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] text-slate-400">Avg Views / Post</label>
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={assumptionsDraft.avgViewsPerPost}
                    onChange={(e) =>
                      setAssumptionsDraft((p) => ({
                        ...p,
                        avgViewsPerPost: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1 font-mono text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Blended RPM ($)</label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.1}
                    value={assumptionsDraft.blendedRpmUsd}
                    onChange={(e) =>
                      setAssumptionsDraft((p) => ({
                        ...p,
                        blendedRpmUsd: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1 font-mono text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Spotify Streams / Mo</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={assumptionsDraft.streamAssumptions.musicMonthlyStreams}
                    onChange={(e) =>
                      setAssumptionsDraft((p) => ({
                        ...p,
                        streamAssumptions: {
                          ...p.streamAssumptions,
                          musicMonthlyStreams: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1 font-mono text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Bandcamp VIP Units / Mo</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={assumptionsDraft.streamAssumptions.musicBandcampUnits}
                    onChange={(e) =>
                      setAssumptionsDraft((p) => ({
                        ...p,
                        streamAssumptions: {
                          ...p.streamAssumptions,
                          musicBandcampUnits: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1 font-mono text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Sync Deals / Yr</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={assumptionsDraft.streamAssumptions.musicSyncDealsPerYear}
                    onChange={(e) =>
                      setAssumptionsDraft((p) => ({
                        ...p,
                        streamAssumptions: {
                          ...p.streamAssumptions,
                          musicSyncDealsPerYear: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1 font-mono text-xs text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400">VST3 Units</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={assumptionsDraft.streamAssumptions.pluginMonthlyUnits}
                      onChange={(e) =>
                        setAssumptionsDraft((p) => ({
                          ...p,
                          streamAssumptions: {
                            ...p.streamAssumptions,
                            pluginMonthlyUnits: Number(e.target.value),
                          },
                        }))
                      }
                      className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">Price ($)</label>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={assumptionsDraft.streamAssumptions.pluginPriceUsd}
                      onChange={(e) =>
                        setAssumptionsDraft((p) => ({
                          ...p,
                          streamAssumptions: {
                            ...p.streamAssumptions,
                            pluginPriceUsd: Number(e.target.value),
                          },
                        }))
                      }
                      className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Stream Assumptions'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Active Hover Telemetry Line */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-2 text-slate-300">
            <span>
              Month {activePoint.month} Estimate:{' '}
              <strong style={{ color: streamAccent }}>
                {formatCurrency(activePoint.revenue)}/mo
              </strong>
            </span>
            {streamFilter === 'all' && (
              <span className="text-[11px] text-slate-400">
                (Content {formatCurrency(activePoint.contentRevenue)} · Music{' '}
                {formatCurrency(activePoint.musicRevenue)} · Plugin{' '}
                {formatCurrency(activePoint.pluginRevenue)})
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-amber-400">
            <Target className="h-3.5 w-3.5" />
            <span>Goal Line: {formatCurrency(goals.monthlyGoalUsd)}</span>
          </span>
        </div>

        {/* Interactive 12-Month SVG Line Chart */}
        <div className="mt-2 w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-52 w-full min-w-[440px] select-none"
            onMouseLeave={() => setHoveredMonth(null)}
          >
            <defs>
              <linearGradient id="projAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={streamAccent} stopOpacity="0.28" />
                <stop offset="100%" stopColor={streamAccent} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padT + plotH - ratio * plotH;
              const val = Math.round(projection.maxY * ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="#1e293b"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {val >= 1000 ? `$${(val / 1000).toFixed(1)}k` : `$${val}`}
                  </text>
                </g>
              );
            })}

            {/* Monthly Goal Line */}
            <line
              x1={padL}
              y1={goalLineY}
              x2={svgW - padR}
              y2={goalLineY}
              stroke="#f59e0b"
              strokeWidth="1.25"
              strokeDasharray="4 4"
            />

            <path d={areaPath} fill="url(#projAreaGrad)" />
            <path
              d={linePath}
              fill="none"
              stroke={streamAccent}
              strokeWidth="2.25"
              strokeLinejoin="round"
            />

            {points.map((pt) => {
              const isHovered = activePoint.month === pt.month;
              return (
                <g
                  key={pt.month}
                  onMouseEnter={() => setHoveredMonth(pt.month)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 5 : 3}
                    fill={isHovered ? streamAccent : '#0A0E17'}
                    stroke={streamAccent}
                    strokeWidth="2"
                  />
                  <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                  <text
                    x={pt.x}
                    y={svgH - 8}
                    textAnchor="middle"
                    fill={isHovered ? '#f8fafc' : '#64748b'}
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* 3 KPI Summary Readout */}
        <div className="mt-3 grid grid-cols-3 gap-3 border-t border-slate-800 pt-3">
          <div>
            <p className="text-[11px] text-slate-400">Modeled M12 Run-Rate</p>
            <p
              className="mt-0.5 font-mono text-lg font-bold tabular-nums"
              style={{ color: streamAccent }}
            >
              {formatCurrency(projection.month12RunRate)}/mo
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">Modeled 12-Mo Total</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-slate-100 tabular-nums">
              {formatCurrency(projection.cumulative12m)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">Modeled Target Hit</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-slate-100 tabular-nums">
              {projection.goalHitMonth ? `Month ${projection.goalHitMonth}` : 'Beyond M12'}
            </p>
          </div>
        </div>

        {/* Live Multi-Stream Breakdown Table */}
        <div className="mt-4 overflow-x-auto rounded-md border border-slate-800 bg-[#0A0E17]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">Revenue Stream</th>
                <th className="px-3 py-2 font-medium">Live Driver</th>
                <th className="px-3 py-2 text-right font-medium">M12 Run-Rate</th>
                <th className="px-3 py-2 text-right font-medium">12-Mo Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono text-[11px] tabular-nums">
              <tr
                onClick={() => setStreamFilter('content')}
                className={`cursor-pointer transition-colors hover:bg-slate-800/40 ${
                  streamFilter === 'content' ? 'bg-emerald-950/20' : ''
                }`}
              >
                <td className="px-3 py-2 font-sans text-xs font-medium text-emerald-300">
                  Content &amp; Affiliates
                </td>
                <td className="px-3 py-2 font-sans text-slate-400">
                  {activeContentEnginesCount} engines · {config.dailyPostCap}/day cap
                </td>
                <td className="px-3 py-2 text-right text-slate-100">
                  {formatCurrency(projection.month12Content)}/mo
                </td>
                <td className="px-3 py-2 text-right text-slate-200">
                  {formatCurrency(projection.cumulativeContent)}
                </td>
              </tr>
              <tr
                onClick={() => setStreamFilter('music')}
                className={`cursor-pointer transition-colors hover:bg-slate-800/40 ${
                  streamFilter === 'music' ? 'bg-amber-950/20' : ''
                }`}
              >
                <td className="px-3 py-2 font-sans text-xs font-medium text-amber-300">
                  Paradigm Shifter DnB
                </td>
                <td className="px-3 py-2 font-sans text-slate-400">
                  {liveReleaseCount} live release{liveReleaseCount === 1 ? '' : 's'} · Spotify, VIPs &amp; Sync
                </td>
                <td className="px-3 py-2 text-right text-slate-100">
                  {formatCurrency(projection.month12Music)}/mo
                </td>
                <td className="px-3 py-2 text-right text-slate-200">
                  {formatCurrency(projection.cumulativeMusic)}
                </td>
              </tr>
              <tr
                onClick={() => setStreamFilter('plugins')}
                className={`cursor-pointer transition-colors hover:bg-slate-800/40 ${
                  streamFilter === 'plugins' ? 'bg-cyan-950/20' : ''
                }`}
              >
                <td className="px-3 py-2 font-sans text-xs font-medium text-cyan-300">
                  Sonic Architects · Vibe Selectha
                </td>
                <td className="px-3 py-2 font-sans text-slate-400">
                  VST3/AU licenses · ${currentAssumptions.pluginPriceUsd} price
                </td>
                <td className="px-3 py-2 text-right text-slate-100">
                  {formatCurrency(projection.month12Plugins)}/mo
                </td>
                <td className="px-3 py-2 text-right text-slate-200">
                  {formatCurrency(projection.cumulativePlugins)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
