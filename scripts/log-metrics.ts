/**
 * ZeroRunStudio Manual YouTube Studio Metrics Intake CLI (`npm run log-metrics`)
 *
 * Records real 48h YouTube Shorts retention metrics after manual publishing and
 * auto-promotes ONLY Shorts clearing the validation bar (>= 100 views, >= 65%
 * Viewed vs. Swiped, >= 70% Avg View Percentage) into `data/winners.json` with
 * `verified: true` and `verifiedMetrics`.
 *
 * Zero external dependencies — runs directly via Node 22 native TypeScript stripping:
 *   npm run log-metrics -- --hook="..." --views=1420 --viewed-pct=72.4 --avg-view-pct=81.5 --subs=18
 */

import { pathToFileURL } from 'url';
import {
  RETENTION_VALIDATION_GATE,
  parseLogMetricsArgs,
  recordManualShortMetrics,
} from '../server/analytics/manualMetrics.ts';

function printUsage(): void {
  console.log(`ZeroRunStudio · Evidence-Only Short Metrics Logger

Usage:
  npm run log-metrics -- \\
    --hook "Your 0-2s opening hook" \\
    --views 1420 \\
    --viewed-pct 72.4 \\
    --avg-view-pct 81.5 \\
    [--subs 18] \\
    [--title "Short title"] \\
    [--script "Core script excerpt or beat structure"] \\
    [--run-id "short-01"] \\
    [--engine "satire-commentary"] \\
    [--video-url "https://youtube.com/shorts/..."] \\
    [--critic-score 9] \\
    [--notes "Strong hardware roast pacing"] \\
    [--dry-run]

Retention Promotion Gate Defaults (override with --min-views, --min-viewed-pct, --min-avg-view-pct):
  - Minimum Views:            ${RETENTION_VALIDATION_GATE.minViews}
  - Viewed vs. Swiped (3s):   ${RETENTION_VALIDATION_GATE.minViewedVsSwipedPct}%
  - Avg View Percentage:      ${RETENTION_VALIDATION_GATE.minAvgViewPct}%

Outputs:
  - Always logs to:           data/published_metrics.json (override: --metrics-log-path)
  - Promotes winner to:       data/winners.json (ONLY when gate passes; override: --winners-path)
`);
}

function main(): void {
  const parsed = parseLogMetricsArgs(process.argv.slice(2));
  if (parsed.help) {
    printUsage();
    return;
  }

  const missing: string[] = [];
  if (!parsed.input.hook || !parsed.input.hook.trim()) missing.push('--hook');
  if (typeof parsed.input.views !== 'number' || !Number.isFinite(parsed.input.views)) {
    missing.push('--views');
  }
  if (
    typeof parsed.input.viewedVsSwipedPct !== 'number' ||
    !Number.isFinite(parsed.input.viewedVsSwipedPct)
  ) {
    missing.push('--viewed-pct');
  }
  if (
    typeof parsed.input.avgViewPct !== 'number' ||
    !Number.isFinite(parsed.input.avgViewPct)
  ) {
    missing.push('--avg-view-pct');
  }

  if (missing.length > 0) {
    console.error(`[log-metrics] Missing required flags: ${missing.join(', ')}\n`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  const result = recordManualShortMetrics(
    {
      runId: parsed.input.runId,
      engineId: parsed.input.engineId,
      title: parsed.input.title,
      hook: parsed.input.hook!,
      scriptSnippet: parsed.input.scriptSnippet,
      criticScore: parsed.input.criticScore,
      views: parsed.input.views!,
      viewedVsSwipedPct: parsed.input.viewedVsSwipedPct!,
      avgViewPct: parsed.input.avgViewPct!,
      subsGained: parsed.input.subsGained ?? 0,
      videoUrl: parsed.input.videoUrl,
      notes: parsed.input.notes,
    },
    {
      winnersPath: parsed.winnersPath,
      metricsLogPath: parsed.metricsLogPath,
      gate: parsed.gate,
      dryRun: parsed.dryRun,
    }
  );

  const modeTag = result.dryRun ? ' [DRY RUN]' : '';
  console.log(`[log-metrics]${modeTag} Recorded Short "${result.record.topicTitle}" (${result.record.runId})`);
  console.log(
    `  Stats: ${result.record.views.toLocaleString('en-US')} views · ${result.record.viewedVsSwipedPct}% viewed vs swiped · ${result.record.avgViewPct}% avg view · +${result.record.subsGained} subs (${result.verdict.subsPer1kViews}/1k)`
  );
  if (result.promoted) {
    console.log(
      `  Retention Gate: PASSED -> ${result.updatedExistingWinner ? 'updated existing' : 'promoted new'} verified winner (${result.winnerEntry?.id}) in winners.json (${result.totalWinnersCount} total).`
    );
  } else {
    console.log(
      `  Retention Gate: HELD (${result.verdict.reasons.join('; ')}) -> logged to published_metrics.json only; NOT injected into LLM few-shot prompts.`
    );
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  main();
}
