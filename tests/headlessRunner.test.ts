import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { HistoryEntry, PipelineRun, TrendCandidate } from '../src/types.ts';
import { writeJsonAtomicSync, readJsonSafeSync } from '../server/storage/atomicJson.ts';
import {
  computeRemainingDailyQuota,
  isKillSwitchEngaged,
  isTopicRelevantToNiche,
  resolveStagedPrivacy,
  ROTATING_CORE_ENGINES,
  runHeadlessPipeline,
  selectNextEngine,
} from '../server/automation/headlessRunner.ts';

function makeCandidate(hash: string, title: string, score = 100, isDuplicate = false): TrendCandidate {
  return {
    id: `cand-${hash}`,
    source: 'reddit',
    community: 'r/gaming',
    title,
    url: `https://reddit.com/${hash}`,
    score,
    comments: 42,
    snippet: `Snippet for ${title}`,
    topicHash: hash,
    isDuplicate,
    fetchedAt: '2026-12-19T18:00:00.000Z',
  };
}

function makePassedRun(topicTitle: string, topicHash: string): PipelineRun {
  return {
    id: `run-${topicHash}`,
    engineId: 'satire-commentary',
    topicTitle,
    sourceCommunity: 'r/gaming',
    topicHash,
    status: 'passed',
    reviewStatus: 'needs_review',
    revision: 1,
    editedByHuman: false,
    finalScore: 9,
    totalLatencyMs: 950,
    agentSteps: [],
    createdAt: '2026-12-19T18:00:00.000Z',
    artifact: {
      kind: 'satire-commentary',
      angle: 'Absurd hardware markup',
      absurdityDetail: 'Costs more than a used sedan',
      drafts: [
        {
          id: 'd1',
          hook: 'They finally priced a graphics card like a lease.',
          script:
            'They finally priced a graphics card like a car lease, except this one cannot even drive you to the store while your frames hallucinate.',
          wordCount: 25,
          criticScore: 9,
          criticFeedback: 'Sharp.',
          passNumber: 1,
        },
      ],
      winningDraftIndex: 0,
      finalScore: 9,
      youtubeTitle: 'GPU Pricing Officially Entered Car Lease Territory',
      tags: ['gaming', 'gpu'],
      pinnedComment: 'Link below.',
      ttsVoice: 'en-US-ChristopherNeural',
      ttsRate: '+8%',
      captionSegments: [],
    },
  };
}

describe('headlessRunner policy helpers', () => {
  it('detects Kill-Switch from either env var or config file', () => {
    assert.equal(isKillSwitchEngaged({ killSwitchActive: false }, {}), false);
    assert.equal(isKillSwitchEngaged({ killSwitchActive: true }, {}), true);
    assert.equal(isKillSwitchEngaged({ killSwitchActive: false }, { KILL_SWITCH: 'true' }), true);
  });

  it('enforces dailyPostCap against Pacific-day history entries', () => {
    const now = new Date('2026-12-19T20:00:00.000Z'); // 12:00 PM PT on 2026-12-19
    const history: HistoryEntry[] = [
      { topicHash: 'h1', title: 'Today 1', engineId: 'satire-commentary', status: 'passed', loggedAt: '2026-12-19T17:00:00.000Z' },
      { topicHash: 'h2', title: 'Today 2', engineId: 'vintage-comic', status: 'passed', loggedAt: '2026-12-19T18:30:00.000Z' },
      { topicHash: 'h3', title: 'Yesterday', engineId: 'trend-jacking', status: 'passed', loggedAt: '2026-12-18T18:00:00.000Z' },
    ];

    const q = computeRemainingDailyQuota(history, 3, 3, now);
    assert.equal(q.loggedToday, 2);
    assert.equal(q.remainingCap, 1);
    assert.equal(q.allowedThisRun, 1);

    const capped = computeRemainingDailyQuota(history, 2, 3, now);
    assert.equal(capped.remainingCap, 0);
    assert.equal(capped.allowedThisRun, 0);
  });

  it('rotates fairly across all 4 core engines when engine is auto, and honors explicit engine', () => {
    assert.equal(selectNextEngine('seo-directory', []), 'seo-directory');

    // Picks unseen engines first
    const h1: HistoryEntry[] = [
      { topicHash: 'a', title: 'T1', engineId: 'satire-commentary', status: 'passed', loggedAt: '2026-12-19T10:00:00Z' },
    ];
    assert.equal(selectNextEngine('auto', h1), 'vintage-comic');

    // Once all 4 have run, advances round-robin from most recent
    const allSeen: HistoryEntry[] = [
      { topicHash: 'd', title: 'T4', engineId: 'seo-directory', status: 'passed', loggedAt: '2026-12-19T14:00:00Z' },
      { topicHash: 'c', title: 'T3', engineId: 'trend-jacking', status: 'passed', loggedAt: '2026-12-19T13:00:00Z' },
      { topicHash: 'b', title: 'T2', engineId: 'vintage-comic', status: 'passed', loggedAt: '2026-12-19T12:00:00Z' },
      { topicHash: 'a', title: 'T1', engineId: 'satire-commentary', status: 'passed', loggedAt: '2026-12-19T11:00:00Z' },
    ];
    assert.equal(selectNextEngine('auto', allSeen, ROTATING_CORE_ENGINES), 'satire-commentary');
  });

  it('clamps unattended staging privacy to private or unlisted (never public)', () => {
    assert.equal(resolveStagedPrivacy('private'), 'private');
    assert.equal(resolveStagedPrivacy('unlisted'), 'unlisted');
    assert.equal(resolveStagedPrivacy('public'), 'unlisted');
    assert.equal(resolveStagedPrivacy(undefined), 'unlisted');
  });
});

describe('runHeadlessPipeline end-to-end guardrails', () => {
  it('halts cleanly on Kill-Switch without scouting or calling AI', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-hl-kill-'));
    try {
      const configPath = path.join(tmp, 'engine_config.json');
      const historyPath = path.join(tmp, 'history.json');
      const winnersPath = path.join(tmp, 'winners.json');
      const outputDir = path.join(tmp, 'output');
      writeJsonAtomicSync(configPath, { killSwitchActive: true, dailyPostCap: 3 });
      writeJsonAtomicSync(historyPath, []);
      writeJsonAtomicSync(winnersPath, []);

      let scoutCalled = false;
      const summary = await runHeadlessPipeline(
        { configPath, historyPath, winnersPath, outputDir, env: {} },
        {
          scoutTopics: async () => {
            scoutCalled = true;
            return [];
          },
          executeEngine: async () => {
            throw new Error('should not execute');
          },
        }
      );

      assert.equal(summary.haltReason, 'kill_switch');
      assert.equal(scoutCalled, false);
      assert.equal(summary.stagedDeliverables.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('halts cleanly when dailyPostCap is already reached today', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-hl-cap-'));
    try {
      const now = new Date('2026-12-19T21:00:00.000Z');
      const configPath = path.join(tmp, 'engine_config.json');
      const historyPath = path.join(tmp, 'history.json');
      const winnersPath = path.join(tmp, 'winners.json');
      const outputDir = path.join(tmp, 'output');
      writeJsonAtomicSync(configPath, { killSwitchActive: false, dailyPostCap: 2 });
      writeJsonAtomicSync(historyPath, [
        { topicHash: 'h1', title: 'A', engineId: 'satire-commentary', status: 'passed', loggedAt: '2026-12-19T17:00:00.000Z' },
        { topicHash: 'h2', title: 'B', engineId: 'vintage-comic', status: 'passed', loggedAt: '2026-12-19T19:00:00.000Z' },
      ]);
      writeJsonAtomicSync(winnersPath, []);

      const summary = await runHeadlessPipeline(
        { configPath, historyPath, winnersPath, outputDir, maxTopics: 3, env: {}, now },
        {
          scoutTopics: async () => {
            throw new Error('should not scout when daily cap reached');
          },
          executeEngine: async () => {
            throw new Error('should not execute');
          },
        }
      );

      assert.equal(summary.haltReason, 'daily_cap_reached');
      assert.equal(summary.loggedTodayBefore, 2);
      assert.equal(summary.remainingQuota, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('supports --dry-run planning without calling Gemini or mutating history.json', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-hl-dry-'));
    try {
      const configPath = path.join(tmp, 'engine_config.json');
      const historyPath = path.join(tmp, 'history.json');
      const winnersPath = path.join(tmp, 'winners.json');
      const outputDir = path.join(tmp, 'output');
      writeJsonAtomicSync(configPath, { killSwitchActive: false, dailyPostCap: 3 });
      writeJsonAtomicSync(historyPath, []);
      writeJsonAtomicSync(winnersPath, []);

      let executed = false;
      const summary = await runHeadlessPipeline(
        { configPath, historyPath, winnersPath, outputDir, dryRun: true, maxTopics: 2, env: {} },
        {
          scoutTopics: async () => [
            makeCandidate('dup1', 'Duplicate Topic', 500, true),
            makeCandidate('fresh1', 'Fresh Topic One', 300, false),
            makeCandidate('fresh2', 'Fresh Topic Two', 200, false),
          ],
          executeEngine: async () => {
            executed = true;
            return makePassedRun('x', 'x');
          },
        }
      );

      assert.equal(summary.dryRun, true);
      assert.equal(executed, false);
      assert.equal(summary.topicsSelected, 2);
      assert.equal(summary.plannedTopics?.[0].topicHash, 'fresh1');
      assert.deepEqual(readJsonSafeSync(historyPath, null), []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('executes pipeline, stages unlisted media deliverable, and atomically updates history.json', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-hl-run-'));
    try {
      const now = new Date('2026-12-19T21:00:00.000Z');
      const configPath = path.join(tmp, 'engine_config.json');
      const historyPath = path.join(tmp, 'history.json');
      const winnersPath = path.join(tmp, 'winners.json');
      const outputDir = path.join(tmp, 'output');
      writeJsonAtomicSync(configPath, { killSwitchActive: false, dailyPostCap: 3 });
      writeJsonAtomicSync(historyPath, []);
      writeJsonAtomicSync(winnersPath, []);

      const summary = await runHeadlessPipeline(
        {
          configPath,
          historyPath,
          winnersPath,
          outputDir,
          engine: 'satire-commentary',
          maxTopics: 1,
          privacyStatus: 'unlisted',
          env: {},
          now,
        },
        {
          scoutTopics: async () => [makeCandidate('abc123', 'GPU Prices Hit Orbit', 900, false)],
          executeEngine: async ({ topicTitle }) => makePassedRun(topicTitle, 'abc123'),
          renderVideo: async ({ outputDir: out, index }) => ({
            videoPath: path.join(out, `clip_${index}.mp4`),
            assPath: path.join(out, `clip_${index}.ass`),
          }),
        }
      );

      assert.equal(summary.passedCount, 1);
      assert.equal(summary.stagedDeliverables.length, 1);
      assert.equal(summary.stagedDeliverables[0].privacyStatus, 'unlisted');
      assert.equal(summary.stagedDeliverables[0].reviewStatus, 'needs_review');
      assert.ok(summary.stagedDeliverables[0].videoPath?.endsWith('clip_0.mp4'));

      const persistedHistory = readJsonSafeSync<HistoryEntry[]>(historyPath, []);
      assert.equal(persistedHistory.length, 1);
      assert.equal(persistedHistory[0].topicHash, 'abc123');
      assert.equal(fs.existsSync(path.join(outputDir, 'ready_to_render.json')), true);
      assert.equal(fs.existsSync(path.join(outputDir, 'headless-summary.json')), true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('drops off-niche topics before Gemini calls and honors lockedEngine', async () => {
    const allow = ['gpu', 'nvidia', 'rtx', 'steam', 'gaming', 'fps'];
    const block = ['cve-', 'parliament', 'theorem', 'proof'];

    assert.equal(
      isTopicRelevantToNiche(
        { title: 'Nvidia RTX 5090 pricing hits new absurd record', snippet: 'PC gaming GPUs', community: 'r/nvidia' },
        allow,
        block
      ).relevant,
      true
    );
    assert.equal(
      isTopicRelevantToNiche(
        { title: 'New proof of a classical number theory theorem', snippet: 'arXiv math paper', community: 'Hacker News' },
        allow,
        block
      ).relevant,
      false
    );
    assert.equal(
      isTopicRelevantToNiche(
        { title: 'CVE-2026-9999 Nvidia driver privilege escalation', snippet: 'Security advisory', community: 'Hacker News' },
        allow,
        block
      ).relevant,
      false
    );

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-hl-niche-'));
    try {
      const configPath = path.join(tmp, 'engine_config.json');
      const historyPath = path.join(tmp, 'history.json');
      const winnersPath = path.join(tmp, 'winners.json');
      const outputDir = path.join(tmp, 'output');
      writeJsonAtomicSync(configPath, {
        killSwitchActive: false,
        dailyPostCap: 2,
        lockedEngine: 'satire-commentary',
        nicheAllowKeywords: allow,
        nicheBlockKeywords: block,
      });
      writeJsonAtomicSync(historyPath, []);
      writeJsonAtomicSync(winnersPath, []);

      const executedTitles: string[] = [];
      const summary = await runHeadlessPipeline(
        { configPath, historyPath, winnersPath, outputDir, engine: 'auto', maxTopics: 2, env: {} },
        {
          scoutTopics: async () => [
            makeCandidate('off1', 'EU Parliament debates digital tax bill', 900, false),
            makeCandidate('off2', 'CVE-2026-1234 in GPU firmware', 850, false),
            makeCandidate('on1', 'Steam Deck 2 rumors and RTX GPU frame gen', 700, false),
          ],
          executeEngine: async ({ topicTitle }) => {
            executedTitles.push(topicTitle);
            return makePassedRun(topicTitle, 'on1');
          },
        }
      );

      assert.equal(summary.selectedEngine, 'satire-commentary');
      assert.equal(summary.filteredOffNicheCount, 2);
      assert.deepEqual(executedTitles, ['Steam Deck 2 rumors and RTX GPU frame gen']);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('quarantines TTS-failed runs and excludes them from ready_to_render.json', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-hl-tts-'));
    try {
      const now = new Date('2026-12-19T21:00:00.000Z');
      const configPath = path.join(tmp, 'engine_config.json');
      const historyPath = path.join(tmp, 'history.json');
      const winnersPath = path.join(tmp, 'winners.json');
      const outputDir = path.join(tmp, 'output');
      writeJsonAtomicSync(configPath, { killSwitchActive: false, dailyPostCap: 2 });
      writeJsonAtomicSync(historyPath, []);
      writeJsonAtomicSync(winnersPath, []);

      const summary = await runHeadlessPipeline(
        {
          configPath,
          historyPath,
          winnersPath,
          outputDir,
          engine: 'satire-commentary',
          maxTopics: 1,
          env: {},
          now,
        },
        {
          scoutTopics: async () => [makeCandidate('ttsfail1', 'GPU Hype Train', 500, false)],
          executeEngine: async ({ topicTitle }) => makePassedRun(topicTitle, 'ttsfail1'),
          renderVideo: async () => ({
            audioMissing: true,
            quarantineReason: 'Gemini TTS quota exhausted',
          }),
        }
      );

      assert.equal(summary.stagedDeliverables.length, 0);
      assert.equal(summary.quarantinedCount, 1);
      assert.equal(summary.quarantinedDeliverables?.[0].audioMissing, true);
      assert.equal(summary.quarantinedDeliverables?.[0].quarantined, true);

      const readyToRender = readJsonSafeSync<unknown[]>(
        path.join(outputDir, 'ready_to_render.json'),
        []
      );
      const quarantinedFile = readJsonSafeSync<Array<{ audioMissing?: boolean }>>(
        path.join(outputDir, 'quarantined_runs.json'),
        []
      );
      assert.equal(readyToRender.length, 0);
      assert.equal(quarantinedFile.length, 1);
      assert.equal(quarantinedFile[0].audioMissing, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
