import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PipelineRun } from '../src/types.ts';
import {
  DEFAULT_STUDIO_MODULE_FLAGS,
  STUDIO_MODULES_STORAGE_KEY,
  countEnabledModules,
  filterEnginesByModules,
  getOwningModuleForEngine,
  isEngineDisabledByModules,
  loadStudioModuleFlags,
  saveStudioModuleFlags,
  toggleStudioModule,
  type MinimalStorageLike,
} from '../src/modules/moduleRegistry.ts';
import {
  computeLineDiff,
  extractRunRevisionPair,
  summarizeDiffStats,
} from '../src/lib/revisionDiff.ts';
import {
  computeBoostedMetrics,
  parseDurationHoursRange,
} from '../src/components/roadmap/roadmapConstants.ts';

function makeMemoryStorage(): MinimalStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('src/modules feature toggle registry', () => {
  it('defaults all optional side-studio modules to disabled and filters side engines out of core nav', () => {
    const flags = { ...DEFAULT_STUDIO_MODULE_FLAGS };
    assert.equal(countEnabledModules(flags), 0);
    assert.equal(getOwningModuleForEngine('sonic-architects'), 'vibeSelectha');
    assert.equal(getOwningModuleForEngine('paradigm-shifter-dnb'), 'paradigmShifterDnb');
    assert.equal(getOwningModuleForEngine('satire-commentary'), null);

    assert.equal(isEngineDisabledByModules('sonic-architects', flags), true);
    assert.equal(isEngineDisabledByModules('paradigm-shifter-dnb', flags), true);
    assert.equal(isEngineDisabledByModules('satire-commentary', flags), false);

    const visible = filterEnginesByModules(
      [
        { id: 'satire-commentary' },
        { id: 'vintage-comic' },
        { id: 'sonic-architects' },
        { id: 'paradigm-shifter-dnb' },
      ],
      flags
    );
    assert.deepEqual(
      visible.map((e) => e.id),
      ['satire-commentary', 'vintage-comic']
    );
  });

  it('persists toggled module flags and falls back safely on malformed storage payloads', () => {
    const storage = makeMemoryStorage();
    const toggled = toggleStudioModule(DEFAULT_STUDIO_MODULE_FLAGS, 'vibeSelectha');
    saveStudioModuleFlags(toggled, storage);

    const reloaded = loadStudioModuleFlags(storage);
    assert.equal(reloaded.vibeSelectha, true);
    assert.equal(reloaded.paradigmShifterDnb, false);
    assert.equal(reloaded.personalClientMockup, false);
    assert.equal(countEnabledModules(reloaded), 1);
    assert.equal(isEngineDisabledByModules('sonic-architects', reloaded), false);

    // Malformed storage returns safe defaults
    storage.setItem(STUDIO_MODULES_STORAGE_KEY, '{broken json');
    const recovered = loadStudioModuleFlags(storage);
    assert.deepEqual(recovered, DEFAULT_STUDIO_MODULE_FLAGS);
  });
});

describe('revisionDiff utility', () => {
  it('computes accurate LCS line diffs and stats for multi-line and single-paragraph scripts', () => {
    const before = 'Hook line one.\nMiddle sentence stays.\nWeak closing line.';
    const after = 'Hook line one.\nMiddle sentence stays.\nPunchier satirical closer!\nBonus CTA.';
    const diff = computeLineDiff(before, after);
    const stats = summarizeDiffStats(diff);

    assert.equal(stats.unchanged, 2);
    assert.equal(stats.removed, 1);
    assert.equal(stats.added, 2);
    assert.ok(diff.some((l) => l.kind === 'removed' && l.text === 'Weak closing line.'));
    assert.ok(diff.some((l) => l.kind === 'added' && l.text === 'Punchier satirical closer!'));

    // Sentence-level fallback for single-paragraph scripts without newlines
    const singleDiff = computeLineDiff(
      'First sentence stays. Second sentence changes.',
      'First sentence stays. Second sentence upgraded!'
    );
    const singleStats = summarizeDiffStats(singleDiff);
    assert.equal(singleStats.unchanged, 1);
    assert.equal(singleStats.removed, 1);
    assert.equal(singleStats.added, 1);
  });

  it('extracts Draft Pass 1 vs Winning Pass 2 comparison pair for satire runs', () => {
    const run: PipelineRun = {
      id: 'run-diff-1',
      engineId: 'satire-commentary',
      topicTitle: 'AI Fridge Update',
      sourceCommunity: 'r/technology',
      topicHash: 'hash-diff-1',
      status: 'rewritten',
      finalScore: 9,
      totalLatencyMs: 900,
      createdAt: '2026-12-19T12:00:00.000Z',
      agentSteps: [],
      artifact: {
        kind: 'satire-commentary',
        angle: 'Smart appliance bloat',
        absurdityDetail: 'Subscription ice cubes',
        drafts: [
          {
            id: 'd1',
            hook: 'Smart fridges now require Wi-Fi.',
            script: 'My fridge asked for a firmware update before dispensing ice.',
            wordCount: 11,
            criticScore: 6,
            criticFeedback: 'Make hook sharper.',
            passNumber: 1,
          },
          {
            id: 'd2',
            hook: 'My refrigerator just paywalled ice cubes behind a $9/mo AI tier.',
            script: 'My fridge asked for a firmware update before dispensing ice.',
            wordCount: 12,
            criticScore: 9,
            criticFeedback: 'Strong punch.',
            passNumber: 2,
          },
        ],
        winningDraftIndex: 1,
        finalScore: 9,
        youtubeTitle: 'Smart Fridge Subscription Satire',
        tags: ['satire'],
        pinnedComment: 'Would you pay for ice?',
        ttsVoice: 'en-US-ChristopherNeural',
        ttsRate: '+8%',
        captionSegments: [],
      },
    };

    const pair = extractRunRevisionPair(run);
    assert.equal(pair.hasRevisionChange, true);
    assert.match(pair.beforeLabel, /Pass 1/);
    assert.match(pair.afterLabel, /Pass 2/);
    const stats = summarizeDiffStats(computeLineDiff(pair.beforeText, pair.afterText));
    assert.equal(stats.unchanged, 1);
    assert.equal(stats.removed, 1);
    assert.equal(stats.added, 1);
  });
});

describe('roadmapConstants extracted math', () => {
  it('parses duration ranges and computes boosted turnaround metrics cleanly', () => {
    assert.deepEqual(parseDurationHoursRange('2-4 hrs'), [2, 4]);
    assert.deepEqual(parseDurationHoursRange('1–2 days'), [8, 16]);

    const standard = computeBoostedMetrics('2-4 hrs', 40000, 'standard', 0, 1);
    const turbo = computeBoostedMetrics('2-4 hrs', 40000, 'turbo', 2, 1);
    assert.ok(turbo.speedFactor > standard.speedFactor);
    assert.ok(turbo.effectiveHours < standard.effectiveHours);
    assert.ok(turbo.effectiveTokens > standard.effectiveTokens);
    assert.equal(turbo.isAccelerated, true);
  });
});
