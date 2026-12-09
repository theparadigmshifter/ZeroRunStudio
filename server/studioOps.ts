import fs from 'fs';
import path from 'path';
import type {
  StudioBugReportPayload,
  StudioHealthAssetItem,
  StudioHealthReport,
  StudioOptimizeRequest,
  StudioOptimizeResult,
} from '../src/types.ts';
import { getAllStudioEngines } from '../src/lib/engineRegistry.ts';
import {
  DEFAULT_AI_BUDGET,
  getActiveModelQuotaLocks,
  getTodayAiUsageSummary,
  loadStudioState,
  saveStudioState,
  updateStudioConfig,
} from './stateStore.ts';
import { getPublicSocialGates } from './socialGates.ts';

const WORKSPACE_ROOT = process.cwd();
const PUBLIC_UPLOADS_DIR = path.join(WORKSPACE_ROOT, 'public', 'assets', 'aistudio');
const ARCHIVE_DIR = path.join(WORKSPACE_ROOT, '.data', 'pruned-archive');
const STATE_FILE_PATH = path.join(WORKSPACE_ROOT, '.data', 'studio-state.json');
const PRIVATE_MOCKUP_FILE = path.join(WORKSPACE_ROOT, '.data', 'private-roadmap-mockup.json');

function collectCodeTextCorpus(): string {
  const chunks: string[] = [];
  const dirsToScan = [
    path.join(WORKSPACE_ROOT, 'src'),
    path.join(WORKSPACE_ROOT, 'server'),
  ];
  const rootFiles = ['server.ts', 'index.html'];

  const walk = (dir: string, depth = 0) => {
    if (depth > 4 || !fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (/\.(ts|tsx|js|jsx|json|html|css)$/i.test(entry.name)) {
        try {
          chunks.push(fs.readFileSync(full, 'utf-8'));
        } catch {
          // Ignore unreadable file
        }
      }
    }
  };

  for (const d of dirsToScan) walk(d);
  for (const rf of rootFiles) {
    const full = path.join(WORKSPACE_ROOT, rf);
    if (fs.existsSync(full)) {
      try {
        chunks.push(fs.readFileSync(full, 'utf-8'));
      } catch {
        // Ignore
      }
    }
  }
  if (fs.existsSync(PRIVATE_MOCKUP_FILE)) {
    try {
      chunks.push(fs.readFileSync(PRIVATE_MOCKUP_FILE, 'utf-8'));
    } catch {
      // Ignore
    }
  }
  return chunks.join('\n');
}

function classifyPublicAsset(filename: string): StudioHealthAssetItem['kind'] {
  if (/\.md$/i.test(filename)) return 'markdown';
  if (/\.html?$/i.test(filename)) return 'prototype_html';
  if (/\.png$/i.test(filename)) return 'screenshot_png';
  return 'other';
}

function auditMarkdownInventory(): StudioHealthReport['markdownFiles'] {
  const candidates: Array<{ rel: string; note: string }> = [
    { rel: 'CLAUDE.md', note: 'Active agent operating rules (keep concise)' },
    { rel: 'ROADMAP.md', note: 'Static reference roadmap' },
    { rel: 'security_spec.md', note: 'Firestore & auth security spec' },
    { rel: 'docs/PERSONAL_OPERATING_MANUAL.md', note: 'Curated operating manual' },
  ];

  const items: Array<{ path: string; lines: number; bytes: number; note: string }> = [];
  let totalBytes = 0;

  for (const c of candidates) {
    const full = path.join(WORKSPACE_ROOT, c.rel);
    if (!fs.existsSync(full)) continue;
    try {
      const text = fs.readFileSync(full, 'utf-8');
      const bytes = Buffer.byteLength(text, 'utf-8');
      const lines = text.split(/\r?\n/).length;
      totalBytes += bytes;
      items.push({ path: c.rel, lines, bytes, note: c.note });
    } catch {
      // Ignore
    }
  }

  if (fs.existsSync(PUBLIC_UPLOADS_DIR)) {
    for (const name of fs.readdirSync(PUBLIC_UPLOADS_DIR)) {
      if (!/\.md$/i.test(name)) continue;
      const full = path.join(PUBLIC_UPLOADS_DIR, name);
      try {
        const text = fs.readFileSync(full, 'utf-8');
        const bytes = Buffer.byteLength(text, 'utf-8');
        const lines = text.split(/\r?\n/).length;
        totalBytes += bytes;
        items.push({
          path: `public/assets/aistudio/${name}`,
          lines,
          bytes,
          note: 'Raw uploaded brief copied into public dist bundle',
        });
      } catch {
        // Ignore
      }
    }
  }

  items.sort((a, b) => b.bytes - a.bytes);
  return { count: items.length, totalBytes, items };
}

function auditPublicArtifacts(corpus: string): StudioHealthReport['publicArtifacts'] {
  if (!fs.existsSync(PUBLIC_UPLOADS_DIR)) {
    return { totalCount: 0, unreferencedCount: 0, reclaimableBytes: 0, items: [] };
  }

  const items: StudioHealthAssetItem[] = [];
  for (const name of fs.readdirSync(PUBLIC_UPLOADS_DIR)) {
    const full = path.join(PUBLIC_UPLOADS_DIR, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const kind = classifyPublicAsset(name);
    const referencedInCode = corpus.includes(name);
    // Only mark unreferenced temporary chat screenshots (image_*.png), duplicate .md uploads,
    // or superseded HTML prototypes as safely prunable — never touch unreferenced personal JPEGs or IMG_* photos.
    const isSafePattern =
      kind === 'markdown' ||
      kind === 'prototype_html' ||
      (kind === 'screenshot_png' && /^image_[a-f0-9]+\.png$/i.test(name));
    const canSafelyPrune = !referencedInCode && isSafePattern;

    let reason = 'Referenced by active app or mockup';
    if (!referencedInCode) {
      if (kind === 'markdown') {
        reason = 'Unreferenced uploaded Markdown copied into production dist/';
      } else if (kind === 'prototype_html') {
        reason = 'Superseded HTML prototype superseded by live React modules';
      } else if (canSafelyPrune) {
        reason = 'Unreferenced temporary chat screenshot copied into dist/';
      } else {
        reason = 'User media asset (kept untouched for safety)';
      }
    }

    items.push({
      relativePath: `public/assets/aistudio/${name}`,
      sizeBytes: stat.size,
      kind,
      referencedInCode,
      canSafelyPrune,
      reason,
    });
  }

  items.sort((a, b) => Number(b.canSafelyPrune) - Number(a.canSafelyPrune) || b.sizeBytes - a.sizeBytes);
  const prunable = items.filter((i) => i.canSafelyPrune);
  return {
    totalCount: items.length,
    unreferencedCount: prunable.length,
    reclaimableBytes: prunable.reduce((acc, i) => acc + i.sizeBytes, 0),
    items,
  };
}

export function buildStudioHealthReport(): StudioHealthReport {
  const state = loadStudioState();
  const corpus = collectCodeTextCorpus();
  const markdownFiles = auditMarkdownInventory();
  const publicArtifacts = auditPublicArtifacts(corpus);
  const todayUsage = getTodayAiUsageSummary();
  const quotaLocks = getActiveModelQuotaLocks();
  const activeLockCount = Object.keys(quotaLocks).length;
  const engines = getAllStudioEngines(state.config);
  const leanTokenMode = Boolean(state.config.aiBudget?.leanTokenMode);

  const okLogs = (state.aiUsageLog ?? []).filter((e) => e.status === 'ok' && e.totalTokens > 0);
  const avgTokensPerCall =
    okLogs.length > 0
      ? Math.round(okLogs.reduce((sum, e) => sum + e.totalTokens, 0) / okLogs.length)
      : 0;

  // Measure reclaimable debug payload bytes in older runs (beyond the 12 most recent)
  let oversizedRunTracesCount = 0;
  let reclaimableRunBytes = 0;
  state.runs.forEach((run, idx) => {
    if (idx < 12) return;
    const traceBytes = Buffer.byteLength(
      JSON.stringify(run.agentSteps.map((s) => s.outputPayload ?? null)),
      'utf-8'
    );
    if (traceBytes > 1200) {
      oversizedRunTracesCount += 1;
      reclaimableRunBytes += traceBytes - 200;
    }
  });

  let stateFileBytes = 0;
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      stateFileBytes = fs.statSync(STATE_FILE_PATH).size;
    }
  } catch {
    // Ignore
  }

  const recommendations: StudioHealthReport['recommendations'] = [];
  if (publicArtifacts.unreferencedCount > 0) {
    const kb = (publicArtifacts.reclaimableBytes / 1024).toFixed(0);
    recommendations.push({
      id: 'rec-prune-assets',
      severity: 'warn',
      title: `Archive ${publicArtifacts.unreferencedCount} unreferenced public asset${publicArtifacts.unreferencedCount === 1 ? '' : 's'} (${kb} KB)`,
      detail:
        'Duplicate Markdown briefs, superseded HTML prototypes, and temporary chat screenshots in public/assets/aistudio/ are copied into every production build without being used by the app.',
      optimizeAction: 'pruneUnreferencedAssets',
    });
  }
  if (!leanTokenMode) {
    recommendations.push({
      id: 'rec-lean-tokens',
      severity: 'warn',
      title: 'Enable Lean Token Mode for Gemini pipelines',
      detail:
        'Compacts injected crew & rejection-memory preambles and trims redundant prompt whitespace, cutting input tokens by ~30–40% per run while preserving output quality.',
      optimizeAction: 'enableLeanTokenMode',
    });
  }
  if (oversizedRunTracesCount > 0) {
    const kb = (reclaimableRunBytes / 1024).toFixed(0);
    recommendations.push({
      id: 'rec-compact-runs',
      severity: 'info',
      title: `Compact trace payloads on ${oversizedRunTracesCount} older run${oversizedRunTracesCount === 1 ? '' : 's'} (${kb} KB)`,
      detail:
        'Keeps scripts, review history, and final artifacts intact while trimming verbose raw intermediate step JSON on runs older than the latest 12.',
      optimizeAction: 'compactRunHistory',
    });
  }
  if (activeLockCount > 0) {
    recommendations.push({
      id: 'rec-quota-locks',
      severity: 'info',
      title: `${activeLockCount} Gemini model${activeLockCount === 1 ? '' : 's'} currently in cooldown`,
      detail:
        'Fallback routing is protecting your $0 Free Tier automatically; keep Lean Token Mode enabled to stretch daily quota.',
    });
  }

  const overallStatus: StudioHealthReport['overallStatus'] =
    recommendations.some((r) => r.severity === 'warn')
      ? 'action_needed'
      : recommendations.length > 0
        ? 'attention'
        : 'healthy';

  return {
    checkedAt: new Date().toISOString(),
    tokenCost: 0,
    overallStatus,
    markdownFiles,
    publicArtifacts,
    tokenEfficiency: {
      leanTokenMode,
      callsToday: todayUsage.callsToday,
      tokensToday: todayUsage.tokensToday,
      avgTokensPerCall,
      activeQuotaLocks: activeLockCount,
      injectedLessonsCount: (state.config.rejectedLessons ?? []).length,
      activeHiredCrewCount: (state.config.hiredAgents ?? []).filter((a) => a.active).length,
    },
    runtimeState: {
      runsCount: state.runs.length,
      oversizedRunTracesCount,
      reclaimableRunBytes,
      historyCount: state.history.length,
      enginesCount: engines.length,
      roadmapCount: (state.config.roadmapItems ?? []).length,
      stateFileBytes,
    },
    recommendations,
  };
}

export function runStudioOptimize(req: StudioOptimizeRequest): StudioOptimizeResult {
  let prunedFilesCount = 0;
  let prunedBytes = 0;
  let compactedRunsCount = 0;
  let compactedRunBytes = 0;
  let leanTokenModeEnabled = false;

  if (req.pruneUnreferencedAssets) {
    const corpus = collectCodeTextCorpus();
    const audit = auditPublicArtifacts(corpus);
    const prunable = audit.items.filter((i) => i.canSafelyPrune);
    if (prunable.length > 0) {
      if (!fs.existsSync(ARCHIVE_DIR)) {
        fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
      }
      for (const item of prunable) {
        const basename = path.basename(item.relativePath);
        // Prevent path traversal strictly
        const srcFull = path.resolve(PUBLIC_UPLOADS_DIR, basename);
        if (!srcFull.startsWith(path.resolve(PUBLIC_UPLOADS_DIR) + path.sep)) continue;
        if (!fs.existsSync(srcFull)) continue;
        const dstFull = path.join(ARCHIVE_DIR, basename);
        try {
          fs.renameSync(srcFull, dstFull);
          prunedFilesCount += 1;
          prunedBytes += item.sizeBytes;
        } catch {
          // Cross-device fallback: copy then unlink
          try {
            fs.copyFileSync(srcFull, dstFull);
            fs.unlinkSync(srcFull);
            prunedFilesCount += 1;
            prunedBytes += item.sizeBytes;
          } catch {
            // Skip locked file
          }
        }
      }
    }
  }

  let currentState = loadStudioState();

  if (req.enableLeanTokenMode) {
    currentState = updateStudioConfig({
      aiBudget: {
        ...(currentState.config.aiBudget ?? DEFAULT_AI_BUDGET),
        leanTokenMode: true,
      },
    });
    leanTokenModeEnabled = true;
  } else {
    leanTokenModeEnabled = Boolean(currentState.config.aiBudget?.leanTokenMode);
  }

  if (req.compactRunHistory && currentState.runs.length > 12) {
    const nextRuns = currentState.runs.map((run, idx) => {
      if (idx < 12) return run;
      const beforeBytes = Buffer.byteLength(
        JSON.stringify(run.agentSteps.map((s) => s.outputPayload ?? null)),
        'utf-8'
      );
      if (beforeBytes <= 1200) return run;
      compactedRunsCount += 1;
      const compactedSteps = run.agentSteps.map((step) => ({
        ...step,
        outputPayload:
          typeof step.outputPayload === 'string'
            ? step.outputPayload.slice(0, 180)
            : { compacted: true, summary: step.summary.slice(0, 180) },
      }));
      const afterBytes = Buffer.byteLength(
        JSON.stringify(compactedSteps.map((s) => s.outputPayload ?? null)),
        'utf-8'
      );
      compactedRunBytes += Math.max(0, beforeBytes - afterBytes);
      return { ...run, agentSteps: compactedSteps };
    });
    if (compactedRunsCount > 0) {
      currentState = saveStudioState({ ...currentState, runs: nextRuns });
    }
  }

  const parts: string[] = [];
  if (prunedFilesCount > 0) {
    parts.push(`Archived ${prunedFilesCount} unreferenced public assets (${(prunedBytes / 1024).toFixed(0)} KB freed)`);
  }
  if (req.enableLeanTokenMode) {
    parts.push('Enabled Lean Token Mode on Gemini pipelines');
  }
  if (compactedRunsCount > 0) {
    parts.push(`Compacted ${compactedRunsCount} older run traces (${(compactedRunBytes / 1024).toFixed(0)} KB saved)`);
  }

  return {
    appliedAt: new Date().toISOString(),
    prunedFilesCount,
    prunedBytes,
    compactedRunsCount,
    compactedRunBytes,
    leanTokenModeEnabled,
    summary: parts.length > 0 ? parts.join(' · ') : 'Studio is already optimized — no changes needed.',
    state: currentState,
  };
}

export function buildStudioBugReport(): StudioBugReportPayload {
  const state = loadStudioState();
  const todayUsage = getTodayAiUsageSummary();
  const budget = state.config.aiBudget ?? DEFAULT_AI_BUDGET;
  const locks = getActiveModelQuotaLocks();
  const gates = getPublicSocialGates();
  const engines = getAllStudioEngines(state.config);

  const recentFailedAiCalls = (state.aiUsageLog ?? [])
    .filter((e) => e.status === 'error')
    .slice(0, 5)
    .map((e) => ({
      timestamp: e.timestamp,
      operation: e.operation,
      model: e.model,
      errorMessage: (e.errorMessage ?? 'Unknown AI error').slice(0, 200),
    }));

  let appVersion = '1.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(WORKSPACE_ROOT, 'package.json'), 'utf-8')) as {
      version?: string;
    };
    if (pkg.version) appVersion = pkg.version;
  } catch {
    // Ignore
  }

  return {
    generatedAt: new Date().toISOString(),
    appVersion,
    nodeVersion: process.version,
    uptimeSec: Math.round(process.uptime()),
    activeEnginesCount: engines.length,
    runsCount: state.runs.length,
    roadmapCount: (state.config.roadmapItems ?? []).length,
    leanTokenMode: Boolean(budget.leanTokenMode),
    dailyQuota: {
      callsToday: todayUsage.callsToday,
      tokensToday: todayUsage.tokensToday,
      dailyCallLimit: budget.dailyCallLimit,
      dailyTokenLimit: budget.dailyTokenLimit,
    },
    activeQuotaLocks: Object.values(locks).map((l) => ({
      model: l.model,
      reason: l.reason,
      resetsAt: l.resetsAt,
    })),
    recentFailedAiCalls,
    connectedSocialGatesCount: gates.filter((g) => g.connected).length,
  };
}
