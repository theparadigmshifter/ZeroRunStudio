import React, { useCallback, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bug,
  Check,
  Copy,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  RoadmapItem,
  StudioAiDeepScanResult,
  StudioBugReportPayload,
  StudioHealthReport,
  StudioOptimizeResult,
  StudioState,
} from '../types.ts';
import {
  fetchStudioBugReportApi,
  fetchStudioHealthApi,
  runStudioHealthAiScanApi,
  runStudioOptimizeApi,
} from '../lib/api.ts';
import {
  clearClientRuntimeErrors,
  getClientRuntimeErrors,
} from '../lib/clientErrorBuffer.ts';

type OpsTab = 'health' | 'optimize' | 'bug';

interface StudioOpsBarProps {
  activeView: string;
  leanTokenMode: boolean;
  onStateUpdate: (next: StudioState) => void;
  onLogBugToRoadmap: (item: {
    phase: RoadmapItem['phase'];
    title: string;
    detail: string;
    railOrStack: string;
    status: RoadmapItem['status'];
    clientId?: string;
  }) => Promise<void>;
}

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const StudioOpsBar: React.FC<StudioOpsBarProps> = ({
  activeView,
  leanTokenMode,
  onStateUpdate,
  onLogBugToRoadmap,
}) => {
  const [openTab, setOpenTab] = useState<OpsTab | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [healthReport, setHealthReport] = useState<StudioHealthReport | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [scanningAi, setScanningAi] = useState(false);
  const [aiScan, setAiScan] = useState<StudioAiDeepScanResult | null>(null);
  const [aiScanError, setAiScanError] = useState<string | null>(null);

  const [optPruneAssets, setOptPruneAssets] = useState(true);
  const [optLeanTokens, setOptLeanTokens] = useState(true);
  const [optCompactRuns, setOptCompactRuns] = useState(true);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeResult, setOptimizeResult] = useState<StudioOptimizeResult | null>(null);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);

  const [loadingBug, setLoadingBug] = useState(false);
  const [bugPayload, setBugPayload] = useState<StudioBugReportPayload | null>(null);
  const [bugNote, setBugNote] = useState('');
  const [bugCopied, setBugCopied] = useState(false);
  const [bugLogged, setBugLogged] = useState(false);
  const [bugError, setBugError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const report = await fetchStudioHealthApi();
      setHealthReport(report);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to run Health Check.');
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  const loadBugReport = useCallback(async () => {
    setLoadingBug(true);
    setBugError(null);
    try {
      const report = await fetchStudioBugReportApi();
      setBugPayload(report);
    } catch (err) {
      setBugError(err instanceof Error ? err.message : 'Unable to load Bug Report.');
    } finally {
      setLoadingBug(false);
    }
  }, []);

  const handleOpenTab = (tab: OpsTab) => {
    if (openTab === tab) {
      setOpenTab(null);
      return;
    }
    setOpenTab(tab);
    if (tab === 'health' || tab === 'optimize') {
      void loadHealth();
    }
    if (tab === 'bug') {
      void loadBugReport();
    }
  };

  const handleRunAiScan = async () => {
    setScanningAi(true);
    setAiScanError(null);
    try {
      const result = await runStudioHealthAiScanApi();
      setAiScan(result);
    } catch (err) {
      setAiScanError(err instanceof Error ? err.message : 'AI Deep Scan failed.');
    } finally {
      setScanningAi(false);
    }
  };

  const handleApplyOptimize = async () => {
    setOptimizing(true);
    setOptimizeError(null);
    setOptimizeResult(null);
    try {
      const res = await runStudioOptimizeApi({
        pruneUnreferencedAssets: optPruneAssets,
        enableLeanTokenMode: optLeanTokens,
        compactRunHistory: optCompactRuns,
      });
      setOptimizeResult(res);
      if (res.state) {
        onStateUpdate(res.state);
      }
      await loadHealth();
    } catch (err) {
      setOptimizeError(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setOptimizing(false);
    }
  };

  const clientErrors = getClientRuntimeErrors();

  const buildBugMarkdown = (): string => {
    const lines = [
      '# ZeroRun Studio Bug Report',
      `Generated: ${new Date().toISOString()}`,
      `Active View: ${activeView}`,
      `Viewport: ${typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown'}`,
      '',
      '## User Summary',
      bugNote.trim() || '(No summary added)',
      '',
      '## Studio Diagnostics (Sanitized)',
      bugPayload
        ? [
            `- App Version: ${bugPayload.appVersion} (Node ${bugPayload.nodeVersion})`,
            `- Engines: ${bugPayload.activeEnginesCount} · Runs: ${bugPayload.runsCount} · Roadmap Items: ${bugPayload.roadmapCount}`,
            `- Lean Token Mode: ${bugPayload.leanTokenMode ? 'Enabled' : 'Off'}`,
            `- Daily AI Quota: ${bugPayload.dailyQuota.callsToday}/${bugPayload.dailyQuota.dailyCallLimit} calls · ${bugPayload.dailyQuota.tokensToday.toLocaleString()}/${bugPayload.dailyQuota.dailyTokenLimit.toLocaleString()} tokens`,
            `- Active Quota Locks: ${bugPayload.activeQuotaLocks.length}`,
            `- Connected Social Gates: ${bugPayload.connectedSocialGatesCount}`,
          ].join('\n')
        : '- Server diagnostics unavailable',
      '',
      `## Captured Client Errors (${clientErrors.length})`,
      clientErrors.length > 0
        ? clientErrors
            .slice(0, 8)
            .map((e) => `- [${e.timestamp}] (${e.source}) ${e.message}${e.detail ? ` — ${e.detail}` : ''}`)
            .join('\n')
        : '- None captured this session',
      '',
      `## Recent Failed AI Calls (${bugPayload?.recentFailedAiCalls.length ?? 0})`,
      bugPayload && bugPayload.recentFailedAiCalls.length > 0
        ? bugPayload.recentFailedAiCalls
            .map((f) => `- [${f.timestamp}] ${f.operation} (${f.model}): ${f.errorMessage}`)
            .join('\n')
        : '- None',
    ];
    return lines.join('\n');
  };

  const handleCopyBugReport = async () => {
    try {
      await navigator.clipboard.writeText(buildBugMarkdown());
      setBugCopied(true);
      setTimeout(() => setBugCopied(false), 2000);
    } catch {
      setBugError('Clipboard copy failed in this browser context.');
    }
  };

  const handleDownloadBugJson = () => {
    const bundle = {
      generatedAt: new Date().toISOString(),
      activeView,
      viewport:
        typeof window !== 'undefined'
          ? { width: window.innerWidth, height: window.innerHeight }
          : null,
      userSummary: bugNote.trim(),
      server: bugPayload,
      clientErrors,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zerorun-bug-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLogBugRoadmap = async () => {
    setBugError(null);
    const title = bugNote.trim()
      ? `Bug Fix · ${bugNote.trim().slice(0, 120)}`
      : `Bug Fix · ${clientErrors[0]?.message.slice(0, 90) || `Diagnostic check in ${activeView}`}`;
    const detail = [
      bugNote.trim() || 'Logged via Studio Bug Report drawer.',
      clientErrors[0] ? `Latest client error: ${clientErrors[0].message}` : null,
      bugPayload
        ? `Quota: ${bugPayload.dailyQuota.callsToday}/${bugPayload.dailyQuota.dailyCallLimit} calls, Lean Token Mode: ${bugPayload.leanTokenMode ? 'ON' : 'OFF'}.`
        : null,
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 560);

    try {
      await onLogBugToRoadmap({
        phase: 'Phase 4 · Colab & Writers Room',
        title,
        detail,
        railOrStack: `Bug Report · View: ${activeView}`,
        status: 'paused',
        clientId: 'zerorun-core',
      });
      setBugLogged(true);
      setTimeout(() => setBugLogged(false), 2500);
    } catch (err) {
      setBugError(err instanceof Error ? err.message : 'Unable to log bug to roadmap.');
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Single-Row Studio Maintenance Trigger Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#111827] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span className="font-medium text-slate-200">Studio Maintenance</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[11px] tabular-nums">
            Lean Tokens: {leanTokenMode ? 'On' : 'Off'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[11px] tabular-nums">
            0-Token Checks Ready
          </span>
          {clientErrors.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] text-amber-400 tabular-nums">
                {clientErrors.length} captured error{clientErrors.length === 1 ? '' : 's'}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleOpenTab('health')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              openTab === 'health'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-slate-600 hover:text-white'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Health Check</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenTab('optimize')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              openTab === 'optimize'
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-slate-600 hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Optimize</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenTab('bug')}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              openTab === 'bug'
                ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-slate-600 hover:text-white'
            }`}
          >
            <Bug className="h-3.5 w-3.5" />
            <span>Bug Report</span>
          </button>
        </div>
      </div>

      {/* Expandable Diagnostic Panel */}
      {openTab && (
        <div className="rounded-lg border border-slate-800 bg-[#0D121D] p-5 space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-3 text-xs">
              <h3 className="text-sm font-semibold text-slate-100">
                {openTab === 'health'
                  ? 'Studio Health Check'
                  : openTab === 'optimize'
                    ? 'Studio Optimizer'
                    : 'Sanitized Bug Report'}
              </h3>
              <span className="font-mono text-[11px] text-slate-400">
                {openTab === 'health'
                  ? '0 tokens spent · deterministic audit'
                  : openTab === 'optimize'
                    ? 'Non-destructive cleanup & lean token tuning'
                    : 'Secret-free diagnostic bundle'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {openTab === 'health' && (
                <button
                  type="button"
                  onClick={() => void loadHealth()}
                  disabled={loadingHealth}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingHealth ? 'animate-spin' : ''}`} />
                  <span>Re-run</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpenTab(null)}
                className="rounded p-1 text-slate-400 hover:text-white"
                aria-label="Close maintenance panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* HEALTH CHECK VIEW */}
          {openTab === 'health' && (
            <div className="space-y-4">
              {healthError && (
                <p className="text-xs text-rose-400">{healthError}</p>
              )}
              {loadingHealth && !healthReport ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  <span>Inspecting Markdown files, public assets, and token telemetry...</span>
                </div>
              ) : healthReport ? (
                <>
                  {/* 4-column KPI strip */}
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-md border border-slate-800 bg-[#111827] p-3">
                      <p className="text-[11px] text-slate-400">Markdown Docs</p>
                      <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {healthReport.markdownFiles.count} files · {formatKb(healthReport.markdownFiles.totalBytes)}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-[#111827] p-3">
                      <p className="text-[11px] text-slate-400">Reclaimable Public Assets</p>
                      <p className="mt-1 font-mono text-base font-semibold text-amber-300 tabular-nums">
                        {healthReport.publicArtifacts.unreferencedCount} files · {formatKb(healthReport.publicArtifacts.reclaimableBytes)}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-[#111827] p-3">
                      <p className="text-[11px] text-slate-400">Avg Tokens / Call</p>
                      <p className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums">
                        {healthReport.tokenEfficiency.avgTokensPerCall.toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-[#111827] p-3">
                      <p className="text-[11px] text-slate-400">State &amp; Trace Footprint</p>
                      <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {formatKb(healthReport.runtimeState.stateFileBytes)} · {healthReport.runtimeState.runsCount} runs
                      </p>
                    </div>
                  </div>

                  {/* Recommendations */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-300">Audit Findings</p>
                    {healthReport.recommendations.length === 0 ? (
                      <p className="text-xs text-emerald-400">
                        All clear — public bundle is lean, Lean Token Mode is active, and run traces are compact.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-800 rounded-md border border-slate-800 bg-[#111827]">
                        {healthReport.recommendations.map((rec) => (
                          <div
                            key={rec.id}
                            className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="space-y-0.5">
                              <p className="text-xs font-medium text-slate-100">{rec.title}</p>
                              <p className="text-[11px] text-slate-400">{rec.detail}</p>
                            </div>
                            {rec.optimizeAction && (
                              <button
                                type="button"
                                onClick={() => setOpenTab('optimize')}
                                className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
                              >
                                Fix in Optimize
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Markdown Inventory */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-300">Markdown Files Tracked</p>
                    <div className="overflow-x-auto rounded-md border border-slate-800 bg-[#111827]">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-800 text-[11px] text-slate-400">
                          <tr>
                            <th className="px-3 py-2 font-medium">File</th>
                            <th className="px-3 py-2 text-right font-medium">Lines</th>
                            <th className="px-3 py-2 text-right font-medium">Size</th>
                            <th className="px-3 py-2 font-medium">Role</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 text-slate-200">
                          {healthReport.markdownFiles.items.map((md) => (
                            <tr key={md.path}>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-200">{md.path}</td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums">{md.lines}</td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums">{formatKb(md.bytes)}</td>
                              <td className="px-3 py-2 text-[11px] text-slate-400">{md.note}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Opt-in AI Deep Scan */}
                  <div className="flex flex-col gap-3 rounded-md border border-slate-800 bg-[#111827] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-slate-100">Optional AI Deep Scan</p>
                        <p className="text-[11px] text-slate-400">
                          Sends only a compact telemetry summary (~400 tokens) to Gemini 4 Hydrogen for prioritized architecture &amp; token advice.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRunAiScan()}
                        disabled={scanningAi}
                        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {scanningAi ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        <span>{scanningAi ? 'Scanning...' : 'Run AI Deep Scan'}</span>
                      </button>
                    </div>
                    {aiScanError && <p className="text-xs text-rose-400">{aiScanError}</p>}
                    {aiScan && (
                      <div className="space-y-2 border-t border-slate-800 pt-3">
                        <p className="text-xs text-slate-200">{aiScan.summary}</p>
                        <div className="space-y-1.5">
                          {aiScan.topFixes.map((fix, idx) => (
                            <div
                              key={`${fix.title}-${idx}`}
                              className="flex flex-col gap-0.5 text-xs border-t border-slate-800/60 pt-1.5"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-slate-100">{fix.title}</span>
                                <span aria-hidden="true" className="text-slate-600">·</span>
                                <span className="font-mono text-[11px] text-emerald-400">
                                  {fix.impact} impact
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400">{fix.action}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}

          {/* OPTIMIZE VIEW */}
          {openTab === 'optimize' && (
            <div className="space-y-4">
              {optimizeError && <p className="text-xs text-rose-400">{optimizeError}</p>}
              {optimizeResult && (
                <div className="rounded-md border border-emerald-500/40 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-300">
                  {optimizeResult.summary}
                </div>
              )}

              <div className="divide-y divide-slate-800 rounded-md border border-slate-800 bg-[#111827]">
                <label className="flex cursor-pointer items-start gap-3 p-3.5">
                  <input
                    type="checkbox"
                    checked={optPruneAssets}
                    onChange={(e) => setOptPruneAssets(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-[#0A0E17] accent-cyan-500"
                  />
                  <div className="space-y-0.5 text-xs">
                    <p className="font-medium text-slate-100">
                      Archive unreferenced public Markdown, HTML prototypes &amp; temp screenshots
                      {healthReport && (
                        <span className="ml-2 font-mono text-[11px] text-amber-300 tabular-nums">
                          ({healthReport.publicArtifacts.unreferencedCount} files · {formatKb(healthReport.publicArtifacts.reclaimableBytes)})
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Safely moves unreferenced files out of public/ into a recoverable archive folder so Vite production builds stay lean. Referenced photos and live assets are never touched.
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 p-3.5">
                  <input
                    type="checkbox"
                    checked={optLeanTokens}
                    onChange={(e) => setOptLeanTokens(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-[#0A0E17] accent-cyan-500"
                  />
                  <div className="space-y-0.5 text-xs">
                    <p className="font-medium text-slate-100">
                      Enable Lean Token Mode for Gemini pipelines
                      <span className="ml-2 font-mono text-[11px] text-emerald-400">
                        {leanTokenMode ? 'Currently On' : 'Currently Off'}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Caps injected crew directives and rejection-memory notes, trims prompt boilerplate, and keeps non-cinema thinking lean to cut input token spend per run.
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 p-3.5">
                  <input
                    type="checkbox"
                    checked={optCompactRuns}
                    onChange={(e) => setOptCompactRuns(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-[#0A0E17] accent-cyan-500"
                  />
                  <div className="space-y-0.5 text-xs">
                    <p className="font-medium text-slate-100">
                      Compact verbose trace payloads on older runs
                      {healthReport && (
                        <span className="ml-2 font-mono text-[11px] text-slate-400 tabular-nums">
                          ({healthReport.runtimeState.oversizedRunTracesCount} runs · {formatKb(healthReport.runtimeState.reclaimableRunBytes)})
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Trims raw intermediate step JSON on runs older than your latest 12 while keeping final scripts, artifacts, review logs, and scores 100% intact.
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleApplyOptimize()}
                  disabled={optimizing || (!optPruneAssets && !optLeanTokens && !optCompactRuns)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 whitespace-nowrap"
                >
                  {optimizing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sliders className="h-3.5 w-3.5" />
                  )}
                  <span>{optimizing ? 'Optimizing...' : 'Apply Selected Optimizations'}</span>
                </button>
              </div>
            </div>
          )}

          {/* BUG REPORT VIEW */}
          {openTab === 'bug' && (
            <div className="space-y-4">
              {bugError && <p className="text-xs text-rose-400">{bugError}</p>}

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  What happened? (Included in exported report or roadmap ticket)
                </label>
                <textarea
                  rows={2}
                  value={bugNote}
                  onChange={(e) => setBugNote(e.target.value)}
                  placeholder="Describe the issue, clicked button, or unexpected behavior..."
                  className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-md border border-slate-800 bg-[#111827] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-200">
                      Captured Client Errors ({clientErrors.length})
                    </p>
                    {clientErrors.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearClientRuntimeErrors();
                          void loadBugReport();
                        }}
                        className="text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {clientErrors.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No uncaught browser errors recorded during this session.
                    </p>
                  ) : (
                    <div className="max-h-36 space-y-1.5 overflow-y-auto">
                      {clientErrors.slice(0, 6).map((err) => (
                        <div key={err.id} className="border-t border-slate-800/70 pt-1.5 text-[11px]">
                          <p className="font-mono text-rose-300">{err.message}</p>
                          <p className="text-slate-500">
                            {err.source} · {err.timestamp.slice(11, 19)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-md border border-slate-800 bg-[#111827] p-3.5 space-y-2">
                  <p className="text-xs font-medium text-slate-200">Server &amp; AI Snapshot</p>
                  {loadingBug && !bugPayload ? (
                    <p className="text-[11px] text-slate-400">Collecting sanitized telemetry...</p>
                  ) : bugPayload ? (
                    <div className="space-y-1 font-mono text-[11px] text-slate-300 tabular-nums">
                      <p>View: {activeView} · Node {bugPayload.nodeVersion}</p>
                      <p>
                        Quota Today: {bugPayload.dailyQuota.callsToday}/{bugPayload.dailyQuota.dailyCallLimit} calls ·{' '}
                        {bugPayload.dailyQuota.tokensToday.toLocaleString()} tokens
                      </p>
                      <p>
                        Engines: {bugPayload.activeEnginesCount} · Runs: {bugPayload.runsCount} · Locks:{' '}
                        {bugPayload.activeQuotaLocks.length}
                      </p>
                      <p>
                        Failed AI Calls (recent): {bugPayload.recentFailedAiCalls.length}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">Unable to reach server diagnostics.</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  <span>Zero API keys or secrets are included in exported reports.</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyBugReport()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    {bugCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{bugCopied ? 'Copied' : 'Copy Markdown'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadBugJson}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogBugRoadmap()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                  >
                    {bugLogged ? <Check className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
                    <span>{bugLogged ? 'Logged to Roadmap' : 'Log to Roadmap'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
