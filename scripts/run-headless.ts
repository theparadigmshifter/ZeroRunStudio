/**
 * ZeroRunStudio Unified Headless Automation CLI
 *
 * Replaces the split-brain Python pipeline (`scripts/scout_trends.py`, `run_agents.py`,
 * `render_media.py`) by running directly against the shared TypeScript `server/` modules.
 *
 * Usage:
 *   npx tsx scripts/run-headless.ts [--engine=auto|satire-commentary|vintage-comic|trend-jacking|seo-directory]
 *                                   [--max-topics=1] [--quality=standard] [--dry-run] [--skip-render]
 *                                   [--privacy=unlisted|private]
 */

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import type { PipelineRun, QualityTier, TrendCandidate } from '../src/types.ts';
import {
  buildBroadcastAss,
  buildShapedSubtitlesFromScript,
  SHORTS_MOBILE,
} from '../src/lib/narratecue/subtitles.ts';
import { executeEnginePipeline } from '../server/geminiAgents.ts';
import { buildSceneStoryboard } from '../server/media/sceneRenderer.ts';
import { alignCaptionSegmentsToDuration } from '../server/media/sfxAndTiming.ts';
import { renderBroadcastMp4 } from '../server/narratecue/broadcastMix.ts';
import { wavDurationMs } from '../server/narratecue/wavTools.ts';
import { synthesizeStudioVoiceover } from '../server/ttsService.ts';
import { fetchHackerNewsTrends, fetchRedditTrends } from '../server/trendsProxy.ts';
import {
  resolveStagedPrivacy,
  runHeadlessPipeline,
  type StagedPrivacyStatus,
} from '../server/automation/headlessRunner.ts';

dotenv.config();

interface CliArgs {
  engine: string;
  maxTopics: number;
  qualityTier: QualityTier;
  dryRun: boolean;
  skipRender: boolean;
  privacyStatus: StagedPrivacyStatus;
}

function parseArgs(argv: string[]): CliArgs {
  let engine = 'auto';
  let maxTopics = 1;
  let qualityTier: QualityTier = 'standard';
  let dryRun = false;
  let skipRender = false;
  let privacyStatus: StagedPrivacyStatus = 'unlisted';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--skip-render') {
      skipRender = true;
    } else if (arg.startsWith('--engine=')) {
      engine = arg.slice('--engine='.length);
    } else if (arg === '--engine' && next) {
      engine = next;
      i++;
    } else if (arg.startsWith('--max-topics=')) {
      maxTopics = Number(arg.slice('--max-topics='.length)) || 1;
    } else if (arg === '--max-topics' && next) {
      maxTopics = Number(next) || 1;
      i++;
    } else if (arg.startsWith('--quality=')) {
      const q = arg.slice('--quality='.length);
      if (q === 'draft' || q === 'standard' || q === 'cinema') qualityTier = q;
    } else if (arg === '--quality' && next) {
      if (next === 'draft' || next === 'standard' || next === 'cinema') qualityTier = next;
      i++;
    } else if (arg.startsWith('--privacy=')) {
      privacyStatus = resolveStagedPrivacy(arg.slice('--privacy='.length));
    } else if (arg === '--privacy' && next) {
      privacyStatus = resolveStagedPrivacy(next);
      i++;
    }
  }

  return { engine, maxTopics, qualityTier, dryRun, skipRender, privacyStatus };
}

const GEMINI_VOICE_CATALOG = new Set(['Puck', 'Charon', 'Fenrir', 'Kore', 'Zephyr'] as const);
type GeminiVoiceId = 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';

function resolveGeminiVoice(preferred: string | undefined, isComic: boolean): GeminiVoiceId {
  if (preferred && GEMINI_VOICE_CATALOG.has(preferred as GeminiVoiceId)) {
    return preferred as GeminiVoiceId;
  }
  return isComic ? 'Charon' : 'Puck';
}

async function renderStagedVideo(params: {
  run: PipelineRun;
  outputDir: string;
  index: number;
}): Promise<{
  videoPath?: string;
  assPath?: string;
  audioMissing?: boolean;
  quarantineReason?: string;
}> {
  const { run, outputDir, index } = params;
  const art = run.artifact;
  const scriptText =
    art.kind === 'satire-commentary'
      ? (art.drafts[art.winningDraftIndex] ?? art.drafts[0])?.script ?? ''
      : art.kind === 'vintage-comic'
        ? art.narrationScript
        : '';

  if (!scriptText.trim()) return {};

  let wavBuffer: Buffer | undefined;
  let measuredDurationMs: number | undefined;
  const preferredVoice = art.kind === 'satire-commentary' ? art.ttsVoice : undefined;
  const voiceName = resolveGeminiVoice(preferredVoice, art.kind === 'vintage-comic');
  try {
    const tts = await synthesizeStudioVoiceover({
      text: scriptText,
      tierId: 'gemini-flash-lite-tts',
      voiceName,
      engineId: run.engineId,
    });
    wavBuffer = Buffer.from(tts.audioBase64, 'base64');
    if (wavBuffer.length < 1024) {
      throw new Error('Synthesized voiceover buffer was unexpectedly empty.');
    }
    try {
      measuredDurationMs = wavDurationMs(wavBuffer);
    } catch {
      measuredDurationMs = undefined;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(
      `[headless] Gemini TTS failed (${msg.slice(0, 140)}); quarantining run instead of rendering voiceless MP4.`
    );
    return {
      audioMissing: true,
      quarantineReason: `TTS synthesis failed (${msg.slice(0, 140)})`,
    };
  }

  const words = scriptText.trim().split(/\s+/).filter(Boolean).length;
  const targetDurationMs =
    measuredDurationMs ?? Math.max(8_000, Math.min(75_000, Math.round(words * 360)));
  const alignedSegments = alignCaptionSegmentsToDuration(
    scriptText,
    targetDurationMs,
    art.kind === 'satire-commentary' ? art.captionSegments : undefined
  );
  const shaped = buildShapedSubtitlesFromScript({
    scriptText,
    segments: alignedSegments,
    durationMs: targetDurationMs,
    profile: SHORTS_MOBILE,
  });
  const scenes = buildSceneStoryboard(run, shaped.durationMs);
  const cd = art.creativeDirection;
  const assContent = buildBroadcastAss({
    subtitles: shaped.subtitles,
    title: run.topicTitle,
    subtitleTag: `${run.sourceCommunity} · ZERORUN`,
    durationMs: shaped.durationMs,
    aspect: '9:16',
    accentHex: cd?.palette?.accentPrimary || '#10B981',
    sceneCallouts: scenes.map((s) => ({
      startMs: s.startMs,
      endMs: s.endMs,
      beatLabel: s.beatLabel,
      headline: s.headline,
    })),
  });

  const rendered = await renderBroadcastMp4({
    assContent,
    durationMs: shaped.durationMs,
    aspect: '9:16',
    bgHex: cd?.palette?.bgPrimary || '#070B14',
    accentHex: cd?.palette?.accentPrimary || '#10B981',
    wavBuffer,
    masterAudio: true,
    addMusicBed: true,
    scenes,
    addTransitionSfx: true,
  });

  const videoPath = path.join(outputDir, `clip_${index}.mp4`);
  const assPath = path.join(outputDir, `clip_${index}.ass`);
  fs.writeFileSync(videoPath, rendered.mp4Buffer);
  fs.writeFileSync(assPath, assContent, 'utf-8');
  if (rendered.thumbnailPng) {
    fs.writeFileSync(path.join(outputDir, `clip_${index}_thumb.png`), rendered.thumbnailPng);
  }
  return { videoPath, assPath };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  const summary = await runHeadlessPipeline(
    {
      engine: args.engine,
      maxTopics: args.maxTopics,
      qualityTier: args.qualityTier,
      dryRun: args.dryRun,
      skipRender: args.skipRender,
      privacyStatus: args.privacyStatus,
    },
    {
      scoutTopics: async ({ config, history, engineId }) => {
        const candidates: TrendCandidate[] = [];
        if (engineId === 'trend-jacking' || engineId === 'seo-directory') {
          try {
            candidates.push(...(await fetchHackerNewsTrends(history)));
          } catch (err) {
            console.warn('[headless] Hacker News scout failed:', err);
          }
        }
        for (const sub of config.subreddits) {
          try {
            candidates.push(...(await fetchRedditTrends(sub, 'hot', history)));
          } catch (err) {
            console.warn(`[headless] r/${sub} scout warning:`, err);
          }
        }
        if (candidates.length < 3) {
          try {
            candidates.push(...(await fetchHackerNewsTrends(history)));
          } catch (err) {
            console.warn('[headless] Fallback Hacker News scout failed:', err);
          }
        }
        return candidates;
      },
      executeEngine: ({ engineId, topicTitle, topicSnippet, sourceCommunity, qualityTier, config, winners }) =>
        executeEnginePipeline({
          engineId,
          topicTitle,
          topicSnippet,
          sourceCommunity,
          qualityTier,
          operation: 'workflow-run',
          config,
          winners,
        }),
      renderVideo: renderStagedVideo,
    }
  );

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('[headless] Fatal error:', err);
  process.exit(1);
});
