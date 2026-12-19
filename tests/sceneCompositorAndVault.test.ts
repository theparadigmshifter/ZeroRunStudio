import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PipelineRun } from '../src/types.ts';
import { buildBroadcastAss, buildShapedSubtitlesFromScript, SHORTS_MOBILE } from '../src/lib/narratecue/subtitles.ts';
import { buildMultiSceneFilterGraph } from '../server/narratecue/broadcastMix.ts';
import { readPcm16Mono, wavDurationMs } from '../server/narratecue/wavTools.ts';
import { buildSceneStoryboard, renderScenePngBuffer } from '../server/media/sceneRenderer.ts';
import { alignCaptionSegmentsToDuration, generateTransitionSfxWav } from '../server/media/sfxAndTiming.ts';
import {
  computeRenderCacheHash,
  deleteRunMediaArtifacts,
  getCachedMp4Path,
  getCachedThumbPath,
  getRunMediaManifest,
  sanitizeVaultRunId,
  saveRunMediaArtifact,
} from '../server/media/mediaVault.ts';

function makeSatireRunWithBeats(): PipelineRun {
  return {
    id: 'run-cinema-01',
    engineId: 'satire-commentary',
    topicTitle: 'Flagship GPU Launches With Subscription Ray-Tracing',
    sourceCommunity: 'r/gaming',
    topicHash: 'aabbcc112233',
    status: 'passed',
    reviewStatus: 'approved',
    revision: 2,
    finalScore: 9,
    totalLatencyMs: 1100,
    agentSteps: [],
    createdAt: '2026-12-19T18:00:00.000Z',
    artifact: {
      kind: 'satire-commentary',
      angle: 'Monthly fee to render puddles.',
      absurdityDetail: 'Ray-traced water locked behind Pro Plus.',
      drafts: [
        {
          id: 'd1',
          hook: 'You now need a monthly subscription to see reflections.',
          script:
            'You now need a monthly subscription to see reflections in video game puddles. Your graphics card already cost two thousand dollars. Now the shadows are on a lease.',
          wordCount: 28,
          criticScore: 9,
          criticFeedback: 'Razor sharp.',
          passNumber: 1,
        },
      ],
      winningDraftIndex: 0,
      finalScore: 9,
      youtubeTitle: 'Subscription Puddles Are Here',
      tags: ['gaming'],
      pinnedComment: 'Deals below.',
      ttsVoice: 'en-US-ChristopherNeural',
      ttsRate: '+8%',
      captionSegments: [],
      creativeDirection: {
        stylePillar: 'cyberpunk-brutalist',
        aestheticLabel: 'Brutalist Neon',
        inspirations: ['Akira'],
        palette: {
          bgPrimary: '#06090F',
          bgSecondary: '#111827',
          accentPrimary: '#00F0B5',
          accentSecondary: '#F59E0B',
          inkText: '#F8FAFC',
        },
        typographyStyle: 'Bold condensed',
        cameraLanguage: 'Punch-in zoom',
        soundDesignCue: 'Sub drop',
        sceneBeats: [
          {
            beatLabel: 'Hook',
            startPct: 0,
            shotType: 'Tight push-in zoom',
            lighting: 'Neon rim',
            motif: 'hud-reticle',
            focalCaption: 'Monthly subscription for reflections',
          },
          {
            beatLabel: 'Twist',
            startPct: 35,
            shotType: 'Fast pan right',
            lighting: 'Hard contrast',
            motif: 'speed-lines',
            focalCaption: '$2,000 card, leased shadows',
          },
          {
            beatLabel: 'Punchline',
            startPct: 70,
            shotType: 'Wide pull back',
            lighting: 'Rain glow',
            motif: 'skyline-rain',
            focalCaption: 'Cancel to disable puddles',
          },
        ],
        directorScore: 9,
        autoModeApproved: true,
        approvalVerdict: 'Strong visual escalation.',
      },
    },
  };
}

function makeComicRun(): PipelineRun {
  return {
    id: 'run-comic-02',
    engineId: 'vintage-comic',
    topicTitle: 'The 1904 Olympic Marathon Was Pure Chaos',
    sourceCommunity: 'r/todayilearned',
    topicHash: 'ddeeff445566',
    status: 'passed',
    finalScore: 9,
    totalLatencyMs: 1200,
    agentSteps: [],
    createdAt: '2026-12-19T18:00:00.000Z',
    artifact: {
      kind: 'vintage-comic',
      episodeTitle: '1904 Marathon Madness',
      eraAndTheme: '1904 Edwardian Weird Sports',
      narrationScript: 'In nineteen oh four, runners chased glory through dust clouds and bizarre detours.',
      wordCount: 14,
      panels: [
        {
          panelNumber: 1,
          sceneDescription: 'Dusty starting line in St Louis',
          halftonePalette: 'sepia-crimson',
          cameraMotion: 'slow zoom in',
          narrationBanner: 'ST. LOUIS, 1904',
          speechBubble: 'Only one water stop!',
          speaker: 'OFFICIAL',
        },
        {
          panelNumber: 2,
          sceneDescription: 'Runner hitching a ride in a car',
          halftonePalette: 'cobalt-cream',
          cameraMotion: 'pan left',
          narrationBanner: 'MILE NINE',
          speechBubble: 'Hop in, pal.',
          speaker: 'DRIVER',
        },
      ],
      posterPrintTitle: '1904 Marathon Chaos Print',
      posterPrintCta: 'Print available.',
      youtubeTitle: 'The Wildest Olympic Marathon',
      tags: ['history'],
    },
  };
}

describe('Multi-scene storyboard & procedural PNG renderer', () => {
  it('builds timed multi-scene storyboards from CreativeDirection beats and ComicPanels', () => {
    const satireScenes = buildSceneStoryboard(makeSatireRunWithBeats(), 12_000);
    assert.equal(satireScenes.length, 3);
    assert.equal(satireScenes[0].startMs, 0);
    assert.equal(satireScenes[2].endMs, 12_000);
    assert.equal(satireScenes[0].cameraMotion, 'zoom-in');
    assert.equal(satireScenes[1].cameraMotion, 'pan-right');
    assert.equal(satireScenes[2].cameraMotion, 'zoom-out');

    const comicScenes = buildSceneStoryboard(makeComicRun(), 10_000);
    assert.equal(comicScenes.length, 2);
    assert.equal(comicScenes[0].beatLabel, 'PANEL 01');
    assert.equal(comicScenes[1].beatLabel, 'PANEL 02');
    assert.notEqual(comicScenes[0].bgPrimary, comicScenes[1].bgPrimary);
  });

  it('encodes valid PNG frames with exact IHDR dimensions and distinct visuals per motif', () => {
    const scenes = buildSceneStoryboard(makeSatireRunWithBeats(), 12_000);
    const png0 = renderScenePngBuffer(scenes[0], { width: 180, height: 320 });
    const png2 = renderScenePngBuffer(scenes[2], { width: 180, height: 320 });

    // Standard PNG magic header
    assert.deepEqual(
      Array.from(png0.subarray(0, 8)),
      [137, 80, 78, 71, 13, 10, 26, 10]
    );
    // IHDR width & height at byte offsets 16..24
    assert.equal(png0.readUInt32BE(16), 180);
    assert.equal(png0.readUInt32BE(20), 320);
    // Distinct motifs produce distinct encoded image buffers
    assert.equal(png0.equals(png2), false);
  });
});

describe('Caption alignment, transition SFX, and FFmpeg multi-scene filtergraph', () => {
  it('aligns caption segments across exact measured audio duration', () => {
    const script = 'First sharp sentence! Second punchline lands right on beat.';
    const segments = alignCaptionSegmentsToDuration(script, 10_000);
    assert.equal(segments.length, 9);
    assert.equal(segments[0].startSec, 0);
    assert.equal(segments[segments.length - 1].endSec, 10);
    for (let i = 1; i < segments.length; i++) {
      assert.ok(segments[i].startSec >= segments[i - 1].startSec);
    }
  });

  it('synthesizes PCM16 transition SFX WAV aligned to cut timestamps', () => {
    const wav = generateTransitionSfxWav({
      cutTimestampsMs: [2000, 4000],
      totalDurationMs: 6000,
      sampleRate: 24_000,
    });
    assert.equal(wavDurationMs(wav), 6000);
    const { samples, sampleRate } = readPcm16Mono(wav);
    // Energy should exist around t=2.0s cut and be zero near start (t=0.1s)
    const quietSlice = samples.subarray(0, Math.round(sampleRate * 0.2));
    const cutSlice = samples.subarray(Math.round(sampleRate * 1.9), Math.round(sampleRate * 2.15));
    const quietPeak = quietSlice.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
    const cutPeak = cutSlice.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
    assert.equal(quietPeak, 0);
    assert.ok(cutPeak > 500, `Expected audible SFX energy at cut, got peak=${cutPeak}`);
  });

  it('builds valid multi-scene zoompan + xfade FFmpeg filtergraph and ASS callouts', () => {
    const scenes = buildSceneStoryboard(makeSatireRunWithBeats(), 12_000);
    const graph = buildMultiSceneFilterGraph({
      scenes,
      totalDurationMs: 12_000,
      width: 720,
      height: 1280,
      fps: 24,
    });

    assert.equal(graph.sceneInputDurationsSec.length, 3);
    assert.equal(graph.cutTimestampsMs.length, 2);
    assert.ok(graph.cutTimestampsMs[0] < graph.cutTimestampsMs[1]);
    assert.ok(graph.filterComplex.includes('zoompan='));
    assert.ok(graph.filterComplex.includes('xfade=transition='));
    assert.ok(graph.filterComplex.endsWith('ass=captions.ass,format=yuv420p[vout]'));

    const shaped = buildShapedSubtitlesFromScript({
      scriptText: 'Short sharp caption test.',
      durationMs: 12_000,
      profile: SHORTS_MOBILE,
    });
    const ass = buildBroadcastAss({
      subtitles: shaped.subtitles,
      title: 'Test Cut',
      durationMs: 12_000,
      aspect: '9:16',
      sceneCallouts: scenes.map((s) => ({
        startMs: s.startMs,
        endMs: s.endMs,
        beatLabel: s.beatLabel,
        headline: s.headline,
      })),
    });
    assert.ok(ass.includes('Style: BeatTag,'));
    assert.ok(ass.includes('[ HOOK ]'));
    assert.ok(ass.includes('[ PUNCHLINE ]'));
  });
});

describe('Persistent per-run Media Vault', () => {
  it('blocks path traversal run IDs', () => {
    assert.equal(sanitizeVaultRunId('../etc/passwd'), null);
    assert.equal(sanitizeVaultRunId('a/b'), null);
    assert.equal(sanitizeVaultRunId(''), null);
    assert.equal(sanitizeVaultRunId('run-valid_123'), 'run-valid_123');
  });

  it('persists MP4, thumbnail PNG, ASS, and manifest atomically with content-hash invalidation', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerorun-vault-'));
    try {
      const hashV1 = computeRenderCacheHash({
        scriptText: 'Version one script',
        title: 'Title',
        aspect: '9:16',
        revision: 1,
        hasVoiceover: false,
        addMusicBed: true,
        masterAudio: true,
        sceneCount: 3,
      });
      const hashV2 = computeRenderCacheHash({
        scriptText: 'Version two edited script',
        title: 'Title',
        aspect: '9:16',
        revision: 2,
        hasVoiceover: false,
        addMusicBed: true,
        masterAudio: true,
        sceneCount: 3,
      });
      assert.notEqual(hashV1, hashV2);

      const saved = saveRunMediaArtifact({
        runId: 'run-vault-42',
        aspect: '9:16',
        mp4Buffer: Buffer.from('FAKE_MP4_BYTES'),
        thumbnailPng: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        assContent: '[Script Info]\n',
        durationMs: 12_000,
        width: 720,
        height: 1280,
        sceneCount: 3,
        audioMastered: true,
        loudness: { lufs: -14.0, truePeakDb: -1.1 },
        contentHash: hashV1,
        baseDir: tmp,
      });

      assert.equal(saved.sceneCount, 3);
      assert.ok(saved.mp4Url.includes('/api/runs/run-vault-42/media/mp4'));
      assert.ok(getCachedMp4Path('run-vault-42', '9:16', tmp));
      assert.ok(getCachedThumbPath('run-vault-42', '9:16', tmp));

      const manifest = getRunMediaManifest('run-vault-42', tmp);
      assert.ok(manifest?.variants['9:16']);
      assert.equal(manifest?.variants['9:16']?.contentHash, hashV1);
      assert.equal(manifest?.variants['9:16']?.loudness?.lufs, -14.0);

      assert.equal(deleteRunMediaArtifacts('run-vault-42', tmp), true);
      assert.equal(getRunMediaManifest('run-vault-42', tmp), null);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
