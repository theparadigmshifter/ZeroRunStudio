import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import type {
  AgentRoomDepartment,
  CampaignReferenceInput,
  EngineId,
  IdeaFieldType,
  InterviewMessage,
  OnlineChannelId,
  QualityTier,
  RecruitApplicant,
  ReviewStatus,
  SocialGateId,
  StudioConfig,
  TrendCandidate,
} from './src/types.ts';
import type { IdeaModelOptionId } from './src/lib/ideaModels.ts';
import {
  addWinnerEntry,
  appendHistoryEntry,
  clearAiUsageLog,
  clearHistoryEntries,
  countRunsToday,
  emptyTrashRuns,
  loadMusicDistributionState,
  loadStudioState,
  loadVibeCheckpoints,
  patchRunArtifact,
  permanentlyDeleteRun,
  recordPipelineRun,
  removeHistoryEntry,
  removeWinnerEntry,
  saveMusicDistributionState,
  saveVibeCheckpoints,
  updateRunAgentStep,
  updateRunContent,
  updateRunLifecycle,
  updateRunOnlinePosts,
  updateRunReviewStatus,
  updateStudioConfig,
} from './server/stateStore.ts';
import {
  fetchHackerNewsTrends,
  fetchRedditTrends,
  searchRedditTopics,
} from './server/trendsProxy.ts';
import {
  checkRoadmapItemStatus,
  checkRoadmapItemsStatusBatch,
  executeEnginePipeline,
  generateFieldIdeas,
  generateMusicReleasePack,
  generateRecruitApplicants,
  generateSearchIdeas,
  interviewRecruitApplicant,
  rewriteAgentText,
  runStudioHealthAiScan,
  suggestInspirationPacks,
  triageDriveDocuments,
} from './server/geminiAgents.ts';
import {
  buildStudioBugReport,
  buildStudioHealthReport,
  runStudioOptimize,
} from './server/studioOps.ts';
import { synthesizeStudioVoiceover } from './server/ttsService.ts';
import type { GeminiVoiceName, VoiceoverTierId } from './src/lib/voiceoverCatalog.ts';
import {
  computeSocialConnectionSummary,
  connectAndVerifySocialGate,
  disconnectSocialGate,
  dispatchRunToGate,
  getPublicSocialGates,
} from './server/socialGates.ts';
import { evaluatePreDeliveryReport } from './src/lib/deliveryValidation.ts';
import { checkTakeWav } from './src/lib/narratecue/audioQc.ts';
import {
  buildBroadcastAss,
  buildShapedSubtitlesFromScript,
  buildSubtitleSrt,
  buildSubtitleVtt,
  NETFLIX_EN,
  SHORTS_MOBILE,
} from './src/lib/narratecue/subtitles.ts';
import { buildZip, type ZipEntry } from './server/narratecue/zip.ts';
import { wavDurationMs } from './server/narratecue/wavTools.ts';
import {
  masterVoiceoverWav,
  measureLoudness,
  renderBroadcastMp4,
} from './server/narratecue/broadcastMix.ts';
import { createHash } from 'crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

function computeWorkspaceFingerprint(): {
  fingerprint: string;
  fileCount: number;
  latestModifiedAt: string;
} {
  const rootDir = process.cwd();
  const entries: string[] = [];
  let maxMtimeMs = 0;

  const walk = (relDir: string) => {
    const absDir = join(rootDir, relDir);
    let list: string[];
    try {
      list = readdirSync(absDir).sort();
    } catch {
      return;
    }
    for (const name of list) {
      if (
        name === 'node_modules' ||
        name === 'dist' ||
        name === '.git' ||
        name === '.data' ||
        name === 'public'
      ) {
        continue;
      }
      const relPath = relDir ? `${relDir}/${name}` : name;
      const absPath = join(rootDir, relPath);
      try {
        const st = statSync(absPath);
        if (st.isDirectory()) {
          walk(relPath);
        } else if (/\.(ts|tsx|css|html|json)$/i.test(name)) {
          const mtimeSec = Math.floor(st.mtimeMs / 1000);
          if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
          entries.push(`${relPath}:${st.size}:${mtimeSec}`);
        }
      } catch {
        // Ignore transient file reads
      }
    }
  };

  walk('src');
  walk('server');
  for (const rootFile of ['server.ts', 'package.json']) {
    try {
      const st = statSync(join(rootDir, rootFile));
      if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
      entries.push(`${rootFile}:${st.size}:${Math.floor(st.mtimeMs / 1000)}`);
    } catch {
      // Ignore missing root files
    }
  }

  const fingerprint = createHash('sha256').update(entries.join('\n')).digest('hex').slice(0, 16);
  return {
    fingerprint,
    fileCount: entries.length,
    latestModifiedAt: maxMtimeMs > 0 ? new Date(maxMtimeMs).toISOString() : new Date().toISOString(),
  };
}

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

function extractServerRunMediaMeta(run: import('./src/types.ts').PipelineRun) {
  const art = run.artifact;
  const cd = art.creativeDirection;
  const bgHex = cd?.palette?.bgPrimary || '#070B14';
  const accentHex = cd?.palette?.accentPrimary || '#10B981';

  if (art.kind === 'satire-commentary') {
    const winning = art.drafts?.[art.winningDraftIndex] ?? art.drafts?.[0];
    return {
      title: art.youtubeTitle || run.topicTitle,
      scriptText: winning?.script || art.angle || run.topicTitle,
      segments: art.captionSegments ?? [],
      tag: `${run.sourceCommunity} · SATIRE CUT`,
      bgHex,
      accentHex,
    };
  }
  if (art.kind === 'vintage-comic') {
    return {
      title: art.episodeTitle || art.youtubeTitle || run.topicTitle,
      scriptText: art.narrationScript || run.topicTitle,
      segments: [],
      tag: `${run.sourceCommunity} · GRAPHIC NOIR`,
      bgHex: cd?.palette?.bgPrimary || '#14100B',
      accentHex: cd?.palette?.accentPrimary || '#F59E0B',
    };
  }
  if (art.kind === 'trend-jacking') {
    return {
      title: run.topicTitle,
      scriptText: art.selectedPost || art.spikeSummary || run.topicTitle,
      segments: [],
      tag: `${run.sourceCommunity} · TREND DISPATCH`,
      bgHex,
      accentHex,
    };
  }
  return {
    title: art.pageTitle || run.topicTitle,
    scriptText: art.introVerdict || art.metaDescription || run.topicTitle,
    segments: [],
    tag: 'ZERORUN STUDIO',
    bgHex,
    accentHex,
  };
}

function safeFileSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'run'
  );
}

const MAX_WAV_BASE64_LEN = 24 * 1024 * 1024;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Studio State & Ledger Endpoints
  app.get('/api/state', (_req, res) => {
    const state = loadStudioState();
    res.json(state);
  });

  app.put('/api/state/config', (req, res) => {
    const body = req.body as Partial<StudioConfig>;
    const updated = updateStudioConfig(body);
    res.json(updated);
  });

  app.post('/api/state/winners', (req, res) => {
    const { engineId, hook, scriptSnippet, criticScore, notes } = req.body as {
      engineId?: EngineId;
      hook?: string;
      scriptSnippet?: string;
      criticScore?: number;
      notes?: string;
    };
    if (!engineId || !hook) {
      res.status(400).json({ error: 'engineId and hook are required.' });
      return;
    }
    const updated = addWinnerEntry({
      engineId,
      hook,
      scriptSnippet: scriptSnippet ?? '',
      criticScore: Number(criticScore) || 8,
      notes: notes ?? 'Promoted from studio run',
    });
    res.json(updated);
  });

  app.delete('/api/state/winners/:id', (req, res) => {
    const updated = removeWinnerEntry(req.params.id);
    res.json(updated);
  });

  app.post('/api/state/history', (req, res) => {
    const { topicHash, title, engineId, status } = req.body as {
      topicHash?: string;
      title?: string;
      engineId?: EngineId;
      status?: 'passed' | 'rewritten' | 'aborted';
    };
    if (!topicHash || !title || !engineId) {
      res.status(400).json({ error: 'topicHash, title, and engineId are required.' });
      return;
    }
    const updated = appendHistoryEntry({
      topicHash,
      title,
      engineId,
      status: status ?? 'passed',
      loggedAt: new Date().toISOString(),
    });
    res.json(updated);
  });

  app.delete('/api/state/history/:hash', (req, res) => {
    const updated = removeHistoryEntry(req.params.hash);
    res.json(updated);
  });

  app.delete('/api/state/history', (_req, res) => {
    const updated = clearHistoryEntries();
    res.json(updated);
  });

  // Human Review Lifecycle & Safe Edit Endpoints
  const VALID_REVIEW_STATUSES = new Set<ReviewStatus>([
    'draft',
    'needs_review',
    'approved',
    'locked',
  ]);

  app.patch('/api/runs/:id/review', (req, res) => {
    try {
      const { status, note } = (req.body ?? {}) as { status?: ReviewStatus; note?: string };
      if (!status || !VALID_REVIEW_STATUSES.has(status)) {
        res.status(400).json({
          error: 'Valid review status required (draft, needs_review, approved, or locked).',
        });
        return;
      }
      if (note !== undefined && (typeof note !== 'string' || note.length > 240)) {
        res.status(400).json({ error: 'Review note must be a string under 240 characters.' });
        return;
      }
      const updated = updateRunReviewStatus(req.params.id, status, note);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update review status.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  app.patch('/api/runs/:id/content', (req, res) => {
    try {
      const { title, hook, body } = (req.body ?? {}) as {
        title?: string;
        hook?: string;
        body?: string;
      };
      if (title !== undefined && (typeof title !== 'string' || title.length > 200)) {
        res.status(400).json({ error: 'Title must be a string up to 200 characters.' });
        return;
      }
      if (hook !== undefined && (typeof hook !== 'string' || hook.length > 500)) {
        res.status(400).json({ error: 'Hook / CTA must be a string up to 500 characters.' });
        return;
      }
      if (body !== undefined && (typeof body !== 'string' || body.length > 20000)) {
        res.status(400).json({ error: 'Body copy must be a string up to 20,000 characters.' });
        return;
      }
      const updated = updateRunContent(req.params.id, { title, hook, body });
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save human edit.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  app.patch('/api/runs/:id/lifecycle', (req, res) => {
    try {
      const { action } = (req.body ?? {}) as {
        action?: 'archive' | 'unarchive' | 'trash' | 'restore';
      };
      if (
        action !== 'archive' &&
        action !== 'unarchive' &&
        action !== 'trash' &&
        action !== 'restore'
      ) {
        res.status(400).json({
          error: 'Valid lifecycle action required (archive, unarchive, trash, or restore).',
        });
        return;
      }
      const updated = updateRunLifecycle(req.params.id, action);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update project lifecycle.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  const VALID_ONLINE_CHANNELS = new Set<OnlineChannelId>([
    'youtubeShorts',
    'xTwitter',
    'threads',
    'tiktok',
    'beehiivNewsletter',
  ]);

  app.patch('/api/runs/:id/online', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        action?: 'publish' | 'remove' | 'update_metrics';
        channels?: OnlineChannelId[];
        postId?: string;
        channel?: OnlineChannelId;
        postUrl?: string;
        note?: string;
        reason?: string;
        views?: number;
        likes?: number;
        comments?: number;
        shares?: number;
        clicks?: number;
        estimatedRevenueUsd?: number;
      };

      if (body.action === 'publish') {
        const channels = Array.isArray(body.channels)
          ? body.channels.filter((c): c is OnlineChannelId => VALID_ONLINE_CHANNELS.has(c))
          : [];
        if (channels.length === 0) {
          res.status(400).json({ error: 'Select at least one valid online social channel.' });
          return;
        }
        const updated = updateRunOnlinePosts(req.params.id, {
          action: 'publish',
          channels,
          postUrl: typeof body.postUrl === 'string' ? body.postUrl.slice(0, 300) : undefined,
          note: typeof body.note === 'string' ? body.note.slice(0, 220) : undefined,
        });
        res.json(updated);
        return;
      }

      if (body.action === 'remove') {
        const updated = updateRunOnlinePosts(req.params.id, {
          action: 'remove',
          postId: typeof body.postId === 'string' ? body.postId : undefined,
          channel:
            body.channel && VALID_ONLINE_CHANNELS.has(body.channel) ? body.channel : undefined,
          reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : undefined,
        });
        res.json(updated);
        return;
      }

      if (body.action === 'update_metrics' && typeof body.postId === 'string' && body.postId.trim()) {
        const updated = updateRunOnlinePosts(req.params.id, {
          action: 'update_metrics',
          postId: body.postId.trim(),
          views: body.views,
          likes: body.likes,
          comments: body.comments,
          shares: body.shares,
          clicks: body.clicks,
          estimatedRevenueUsd: body.estimatedRevenueUsd,
          postUrl: typeof body.postUrl === 'string' ? body.postUrl : undefined,
        });
        res.json(updated);
        return;
      }

      res.status(400).json({
        error: 'Valid online action required (publish, remove, or update_metrics).',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update online status.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  app.delete('/api/runs/trash/empty', (_req, res) => {
    const updated = emptyTrashRuns();
    res.json(updated);
  });

  app.delete('/api/runs/:id', (req, res) => {
    try {
      const updated = permanentlyDeleteRun(req.params.id);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete project.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  app.delete('/api/usage', (_req, res) => {
    const updated = clearAiUsageLog();
    res.json(updated);
  });

  // Studio Voiceover Synthesis (Gemini 3.8 Flash Lite TTS & Gemini 3.8 Flash TTS)
  app.post('/api/voiceover/synthesize', async (req, res) => {
    try {
      const { text, tierId, voiceName, styleDirection, engineId } = (req.body ?? {}) as {
        text?: string;
        tierId?: VoiceoverTierId;
        voiceName?: GeminiVoiceName;
        styleDirection?: string;
        engineId?: EngineId;
      };
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Script text is required to synthesize voiceover.' });
        return;
      }
      if (tierId !== 'gemini-flash-lite-tts' && tierId !== 'gemini-flash-tts') {
        res.status(400).json({
          error: 'Studio synthesis requires tierId "gemini-flash-lite-tts" or "gemini-flash-tts".',
        });
        return;
      }
      const audio = await synthesizeStudioVoiceover({
        text,
        tierId,
        voiceName: voiceName ?? 'Charon',
        styleDirection,
        engineId,
      });
      res.json(audio);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Voiceover synthesis failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID') ? 400 : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // NarrateCue Audio QC Spot Check (peak dB, speech RMS dB, LUFS, clipping/clicks/dropouts/quiet)
  app.post('/api/audio/qc', async (req, res) => {
    const work = mkdtempSync(join(tmpdir(), 'zerorun-nc-qc-'));
    try {
      const { wavBase64 } = (req.body ?? {}) as { wavBase64?: string };
      if (
        !wavBase64 ||
        typeof wavBase64 !== 'string' ||
        wavBase64.length > MAX_WAV_BASE64_LEN
      ) {
        res.status(400).json({ error: 'Valid base64 WAV audio is required for Audio QC.' });
        return;
      }
      const wavBuffer = Buffer.from(wavBase64, 'base64');
      const qc = checkTakeWav(wavBuffer);
      if (!qc) {
        res.status(400).json({ error: 'Audio buffer is not a readable 16-bit or 32-bit PCM WAV.' });
        return;
      }
      const wavPath = join(work, 'qc.wav');
      writeFileSync(wavPath, wavBuffer);
      const loudness = await measureLoudness(wavPath);
      let durationMs = 0;
      try {
        durationMs = wavDurationMs(wavBuffer);
      } catch {
        durationMs = 0;
      }
      res.json({ qc, loudness, durationMs });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Audio QC inspection failed.',
      });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  // NarrateCue Broadcast Mastering (-14 LUFS / -1 dBTP, EQ/de-esser/compressor, optional ducked music bed)
  app.post('/api/audio/master', async (req, res) => {
    try {
      const { wavBase64, trim, stretchFactor, addMusicBed, targetLufs } = (req.body ?? {}) as {
        wavBase64?: string;
        trim?: boolean;
        stretchFactor?: number;
        addMusicBed?: boolean;
        targetLufs?: number;
      };
      if (
        !wavBase64 ||
        typeof wavBase64 !== 'string' ||
        wavBase64.length > MAX_WAV_BASE64_LEN
      ) {
        res.status(400).json({ error: 'Valid base64 WAV audio is required for mastering.' });
        return;
      }
      const wavBuffer = Buffer.from(wavBase64, 'base64');
      if (wavBuffer.length < 44) {
        res.status(400).json({ error: 'Audio payload is too short to be a WAV file.' });
        return;
      }
      const result = await masterVoiceoverWav({
        wavBuffer,
        trim: trim !== false,
        stretchFactor: typeof stretchFactor === 'number' ? stretchFactor : undefined,
        addMusicBed: Boolean(addMusicBed),
        targetLufs: typeof targetLufs === 'number' ? targetLufs : -14,
      });
      res.json({
        mimeType: 'audio/wav',
        audioBase64: result.wavBuffer.toString('base64'),
        durationMs: result.durationMs,
        trimmedInMs: result.trimmedInMs,
        trimmedOutMs: result.trimmedOutMs,
        beforeLoudness: result.beforeLoudness,
        afterLoudness: result.afterLoudness,
        qc: result.qc,
        targetLufs: result.targetLufs,
        musicBedApplied: result.musicBedApplied,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Broadcast mastering failed.',
      });
    }
  });

  // NarrateCue Native Zero-Dependency Broadcast ZIP Export (Script + Netflix/Shorts SRT + VTT + ASS + JSON + optional WAV)
  app.post('/api/runs/:id/export-zip', (req, res) => {
    try {
      const state = loadStudioState();
      const run = state.runs.find((r) => r.id === req.params.id);
      if (!run) {
        res.status(404).json({ error: 'Pipeline run not found.' });
        return;
      }
      const { wavBase64, aspect } = (req.body ?? {}) as {
        wavBase64?: string;
        aspect?: '9:16' | '16:9';
      };
      const media = extractServerRunMediaMeta(run);
      const chosenAspect: '9:16' | '16:9' = aspect === '16:9' ? '16:9' : '9:16';

      let wavBuffer: Buffer | null = null;
      let audioDurationMs: number | undefined;
      if (
        typeof wavBase64 === 'string' &&
        wavBase64.length > 60 &&
        wavBase64.length <= MAX_WAV_BASE64_LEN
      ) {
        wavBuffer = Buffer.from(wavBase64, 'base64');
        try {
          audioDurationMs = wavDurationMs(wavBuffer);
        } catch {
          audioDurationMs = undefined;
        }
      }

      const netflix = buildShapedSubtitlesFromScript({
        scriptText: media.scriptText,
        segments: media.segments,
        durationMs: audioDurationMs,
        profile: NETFLIX_EN,
      });
      const shorts = buildShapedSubtitlesFromScript({
        scriptText: media.scriptText,
        segments: media.segments,
        durationMs: audioDurationMs,
        profile: SHORTS_MOBILE,
      });
      const assContent = buildBroadcastAss({
        subtitles: chosenAspect === '9:16' ? shorts.subtitles : netflix.subtitles,
        title: media.title,
        subtitleTag: media.tag,
        durationMs: shorts.durationMs,
        aspect: chosenAspect,
        accentHex: media.accentHex,
      });

      const entries: ZipEntry[] = [
        { name: 'script.txt', data: media.scriptText },
        { name: 'captions-netflix-en.srt', data: buildSubtitleSrt(netflix.subtitles) },
        { name: 'captions-shorts-9x16.srt', data: buildSubtitleSrt(shorts.subtitles) },
        { name: 'captions.vtt', data: buildSubtitleVtt(netflix.subtitles) },
        { name: `captions-${chosenAspect.replace(':', 'x')}.ass`, data: assContent },
        {
          name: 'metadata.json',
          data: JSON.stringify(
            {
              id: run.id,
              engineId: run.engineId,
              topicTitle: run.topicTitle,
              sourceCommunity: run.sourceCommunity,
              finalScore: run.finalScore,
              createdAt: run.createdAt,
              subtitleQc: {
                netflixCueCount: netflix.subtitles.length,
                netflixIssueCount: netflix.issues.length,
                shortsCueCount: shorts.subtitles.length,
                shortsIssueCount: shorts.issues.length,
              },
              artifact: run.artifact,
            },
            null,
            2
          ),
        },
      ];

      if (wavBuffer && wavBuffer.length > 44) {
        entries.push({ name: 'audio/voiceover-master.wav', data: wavBuffer });
      }

      const zipBuf = buildZip(entries);
      const slug = safeFileSlug(media.title);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="zerorun-${slug}-broadcast-pack.zip"`
      );
      res.send(zipBuf);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Broadcast ZIP export failed.',
      });
    }
  });

  // NarrateCue Real FFmpeg Broadcast MP4 Renderer (H.264 + AAC + Burned-in ASS Captions + -14 LUFS Mastering)
  app.post('/api/runs/:id/render-mp4', async (req, res) => {
    try {
      const state = loadStudioState();
      const run = state.runs.find((r) => r.id === req.params.id);
      if (!run) {
        res.status(404).json({ error: 'Pipeline run not found.' });
        return;
      }
      const { wavBase64, aspect, addMusicBed, masterAudio } = (req.body ?? {}) as {
        wavBase64?: string;
        aspect?: '9:16' | '16:9';
        addMusicBed?: boolean;
        masterAudio?: boolean;
      };
      const media = extractServerRunMediaMeta(run);
      const chosenAspect: '9:16' | '16:9' = aspect === '16:9' ? '16:9' : '9:16';

      let wavBuffer: Buffer | undefined;
      let audioDurationMs: number | undefined;
      if (
        typeof wavBase64 === 'string' &&
        wavBase64.length > 60 &&
        wavBase64.length <= MAX_WAV_BASE64_LEN
      ) {
        wavBuffer = Buffer.from(wavBase64, 'base64');
        try {
          audioDurationMs = wavDurationMs(wavBuffer);
        } catch {
          audioDurationMs = undefined;
        }
      }

      const shaped = buildShapedSubtitlesFromScript({
        scriptText: media.scriptText,
        segments: media.segments,
        durationMs: audioDurationMs,
        profile: chosenAspect === '9:16' ? SHORTS_MOBILE : NETFLIX_EN,
      });

      const assContent = buildBroadcastAss({
        subtitles: shaped.subtitles,
        title: media.title,
        subtitleTag: media.tag,
        durationMs: shaped.durationMs,
        aspect: chosenAspect,
        accentHex: media.accentHex,
      });

      const rendered = await renderBroadcastMp4({
        assContent,
        durationMs: shaped.durationMs,
        aspect: chosenAspect,
        bgHex: media.bgHex,
        accentHex: media.accentHex,
        wavBuffer,
        masterAudio: masterAudio !== false,
        addMusicBed: addMusicBed !== false,
      });

      const slug = safeFileSlug(media.title);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="zerorun-${slug}-${chosenAspect.replace(':', 'x')}.mp4"`
      );
      res.setHeader('X-ZeroRun-Duration-Ms', String(rendered.durationMs));
      res.setHeader('X-ZeroRun-Audio-Mastered', rendered.audioMastered ? '1' : '0');
      if (rendered.loudness) {
        res.setHeader('X-ZeroRun-Loudness-Lufs', String(rendered.loudness.lufs));
      }
      res.send(rendered.mp4Buffer);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Broadcast MP4 render failed.',
      });
    }
  });

  // Social & Creator CMS Connection Gates
  app.get('/api/social-gates', (_req, res) => {
    res.json({ gates: getPublicSocialGates() });
  });

  app.post('/api/social-gates/:id/connect', async (req, res) => {
    try {
      const id = req.params.id as SocialGateId;
      const credentials = (req.body?.credentials ?? req.body ?? {}) as Record<string, string>;
      await connectAndVerifySocialGate(id, credentials);
      const updatedState = loadStudioState();
      res.json(updatedState);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to verify gate credentials.';
      res.status(400).json({ error: message, state: loadStudioState() });
    }
  });

  app.delete('/api/social-gates/:id', (req, res) => {
    const id = req.params.id as SocialGateId;
    disconnectSocialGate(id);
    const updatedState = loadStudioState();
    res.json(updatedState);
  });

  app.post('/api/social-gates/:id/dispatch', async (req, res) => {
    try {
      const id = req.params.id as SocialGateId;
      const { runId } = (req.body ?? {}) as { runId?: string };
      const state = loadStudioState();
      const run = state.runs.find((r) => r.id === runId) ?? state.runs[0];
      if (!run) {
        res.status(404).json({ error: 'No generated studio run found to publish.' });
        return;
      }
      const report = evaluatePreDeliveryReport({
        run,
        config: state.config,
        socialGates: state.socialGates,
        history: state.history,
        requireConnectedGate: true,
      });
      if (!report.canPublish) {
        const blockingReasons = report.findings
          .filter((f) => f.severity === 'block')
          .map((f) => f.title)
          .join('; ');
        res.status(400).json({
          error: `Pre-Delivery Gate blocked publishing: ${blockingReasons}.`,
          report,
        });
        return;
      }
      const result = await dispatchRunToGate(id, run);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Dispatch failed.';
      res.status(400).json({ error: message });
    }
  });

  // Live Trend Scout Proxy (Reddit .json, global search, & Hacker News Firebase API)
  app.get('/api/trends/scout', async (req, res) => {
    try {
      const source = String(req.query.source ?? 'reddit').toLowerCase();
      const subreddit = String(req.query.subreddit ?? 'GTA6');
      const q = String(req.query.q ?? '');
      const sort = String(req.query.sort ?? 'hot') === 'rising' ? 'rising' : 'hot';
      const state = loadStudioState();

      if (source === 'hackernews') {
        const items = await fetchHackerNewsTrends(state.history);
        res.json({ source: 'hackernews', community: 'Hacker News', items });
        return;
      }

      if (source === 'search') {
        const items = await searchRedditTopics(q, sort, state.history);
        res.json({ source: 'search', community: `Search: "${q.trim()}"`, items });
        return;
      }

      const items = await fetchRedditTrends(subreddit, sort, state.history);
      res.json({ source: 'reddit', community: `r/${subreddit.replace(/^r\//i, '')}`, items });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch live trends.';
      res.status(502).json({ error: message });
    }
  });

  // AI Search Idea & New Subject Generator
  app.post('/api/trends/ideas', async (req, res) => {
    try {
      const { seedTopic, targetEngine } = (req.body ?? {}) as {
        seedTopic?: string;
        targetEngine?: EngineId | 'any';
      };
      const state = loadStudioState();
      const ideas = await generateSearchIdeas({
        seedTopic,
        targetEngine,
        existingSubreddits: state.config.subreddits,
      });
      res.json({ ideas, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate search ideas.';
      const statusCode =
        message.includes('Budget Ceiling') || message.includes('Token Ceiling') || message.includes('Duplicate AI')
          ? 429
          : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Contextual Field Idea Auto-Generator with Selectable Model & Reasoning Depth
  app.post('/api/ideas/field', async (req, res) => {
    try {
      const {
        fieldType,
        currentValue,
        context,
        engineId,
        modelOptionId,
        referenceBrief,
      } = (req.body ?? {}) as {
        fieldType?: IdeaFieldType;
        currentValue?: string;
        context?: string;
        engineId?: EngineId;
        modelOptionId?: IdeaModelOptionId;
        referenceBrief?: string;
      };
      if (!fieldType) {
        res.status(400).json({ error: 'fieldType is required.' });
        return;
      }
      const result = await generateFieldIdeas({
        fieldType,
        currentValue,
        context,
        engineId,
        modelOptionId,
        referenceBrief,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate field ideas.';
      const statusCode =
        message.includes('Budget Ceiling') || message.includes('Token Ceiling')
          ? 429
          : message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
            ? 400
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Nova Moodboard AI Starter Inspiration Pack Suggestions
  app.post('/api/reference/suggest-packs', async (req, res) => {
    try {
      const { moodPrompt, engineId, existingLabels, modelOptionId } = (req.body ?? {}) as {
        moodPrompt?: string;
        engineId?: EngineId;
        existingLabels?: string[];
        modelOptionId?: IdeaModelOptionId;
      };
      const result = await suggestInspirationPacks({
        moodPrompt,
        engineId,
        existingLabels,
        modelOptionId,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to suggest inspiration packs.';
      const statusCode =
        message.includes('Budget Ceiling') ||
        message.includes('Token Ceiling') ||
        message.includes('quota reached')
          ? 429
          : message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
            ? 400
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Live Multi-Agent Pipeline Runner
  app.post('/api/agents/run', async (req, res) => {
    try {
      const {
        engineId,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        bypassDailyCap,
        qualityTier,
        productionDial,
        referenceInput,
      } = req.body as {
        engineId?: EngineId;
        topicTitle?: string;
        topicSnippet?: string;
        sourceCommunity?: string;
        bypassDailyCap?: boolean;
        qualityTier?: QualityTier;
        productionDial?: number;
        referenceInput?: CampaignReferenceInput;
      };

      if (!engineId || !topicTitle || !topicTitle.trim()) {
        res.status(400).json({ error: 'engineId and topicTitle are required.' });
        return;
      }

      const state = loadStudioState();

      if (state.config.killSwitchActive) {
        res.status(409).json({
          error:
            'Kill-Switch is engaged. Disengage the Global Kill-Switch in Guardrails before running pipelines.',
        });
        return;
      }

      const runsToday = countRunsToday(state.runs);
      if (!bypassDailyCap && runsToday >= state.config.dailyPostCap) {
        res.status(429).json({
          error: `Daily Quota Guard reached (${runsToday}/${state.config.dailyPostCap} published runs today). Raise the cap or enable Studio Override to test.`,
        });
        return;
      }

      const run = await executeEnginePipeline({
        engineId,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        qualityTier,
        productionDial,
        referenceInput,
        operation: 'engine-pipeline',
        config: state.config,
        winners: state.winners,
      });

      const updatedState = recordPipelineRun(run);
      res.json({ run, state: updatedState });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Pipeline execution failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling') || message.includes('Duplicate AI')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Live SSE streaming engine runner with real-time per-agent progress visibility
  app.post('/api/engines/run-stream', async (req, res) => {
    req.setTimeout?.(0);
    res.setTimeout?.(0);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const keepaliveTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 3500);

    try {
      const {
        engineId,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        bypassDailyCap = false,
        qualityTier,
        productionDial,
        referenceInput,
      } = (req.body ?? {}) as {
        engineId?: EngineId;
        topicTitle?: string;
        topicSnippet?: string;
        sourceCommunity?: string;
        bypassDailyCap?: boolean;
        qualityTier?: QualityTier;
        productionDial?: number;
        referenceInput?: CampaignReferenceInput;
      };

      if (!engineId || !topicTitle) {
        sendEvent({ type: 'error', error: 'engineId and topicTitle are required.' });
        res.end();
        return;
      }

      const state = loadStudioState();
      if (state.config.killSwitchActive) {
        sendEvent({
          type: 'error',
          error: 'Kill-Switch is engaged in Guardrails. Disengage it before running agents.',
        });
        res.end();
        return;
      }

      const runsToday = countRunsToday(state.runs);
      if (!bypassDailyCap && runsToday >= state.config.dailyPostCap) {
        sendEvent({
          type: 'error',
          error: `Daily Quota Guard reached (${runsToday}/${state.config.dailyPostCap} published runs today). Raise the cap or enable Studio Override to test.`,
        });
        res.end();
        return;
      }

      const activeCrew = (state.config.hiredAgents ?? []).filter(
        (a) => a.active && a.engines.includes(engineId)
      );

      sendEvent({
        type: 'progress',
        progress: 10,
        step: 'Initializing Studio Room & Brief',
        detail: `Topic locked: "${topicTitle.slice(0, 76)}"${activeCrew.length > 0 ? ` · Hired crew on duty: ${activeCrew.map((a) => a.firstName).join(', ')}` : ''}`,
      });

      const run = await executeEnginePipeline({
        engineId,
        topicTitle,
        topicSnippet,
        sourceCommunity,
        qualityTier,
        productionDial,
        referenceInput,
        operation: 'engine-pipeline',
        config: state.config,
        winners: state.winners,
        onStepProgress: (info) =>
          sendEvent({
            type: 'progress',
            progress: info.progress,
            step: info.step,
            detail: info.detail,
          }),
      });

      sendEvent({
        type: 'progress',
        progress: 96,
        step: 'Assembling Video Player & Syncing Captions',
        detail: `Critic ${run.finalScore}/10 · Director ${run.artifact.creativeDirection?.directorScore ?? 8}/10 · Preparing playback stage...`,
      });

      const updatedState = recordPipelineRun(run);
      sendEvent({
        type: 'complete',
        progress: 100,
        step: 'Production Ready for Review',
        run,
        state: updatedState,
      });
      res.end();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Pipeline execution failed.';
      sendEvent({ type: 'error', error: message });
      res.end();
    } finally {
      clearInterval(keepaliveTimer);
    }
  });

  // 1-Click Automated End-to-End Workflow Runner (SSE progress stream)
  app.post('/api/workflow/run', async (req, res) => {
    req.setTimeout?.(0);
    res.setTimeout?.(0);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const keepaliveTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 4000);

    try {
      const {
        engineId = 'satire-commentary',
        qualityTier = 'standard',
        productionDial,
        bypassDailyCap = true,
        referenceInput,
      } = (req.body ?? {}) as {
        engineId?: EngineId;
        qualityTier?: QualityTier;
        productionDial?: number;
        bypassDailyCap?: boolean;
        referenceInput?: CampaignReferenceInput;
      };

      const state = loadStudioState();
      const isPaidWallet = (state.config.aiBudget?.monthlyHardUsdCeiling ?? 0) > 0;
      const dialVal =
        typeof productionDial === 'number' && Number.isFinite(productionDial)
          ? Math.max(0, Math.min(100, Math.round(productionDial)))
          : qualityTier === 'draft'
            ? 15
            : qualityTier === 'cinema'
              ? 80
              : 50;
      const dialLabel =
        dialVal < 20
          ? 'Make a Turd'
          : dialVal < 40
            ? 'Rough Slop'
            : dialVal < 65
              ? 'Solid Daily'
              : dialVal < 85
                ? 'Studio Grade'
                : 'HER Golden Goose';
      const socialSummary = computeSocialConnectionSummary(state.config.socialAutoPost);
      const socialDetail =
        socialSummary.connectedCount === 0
          ? 'Off (No channels connected)'
          : socialSummary.isEffectivelyActive
            ? `Active (${socialSummary.activeConnectedCount} connected)`
            : 'Draft-Only Mode';

      sendEvent({
        type: 'progress',
        progress: 12,
        step: 'Preflight Guardrails & Social Switches',
        detail: `Craft: ${dialLabel} (${dialVal}/100 · ${isPaidWallet ? `Paid Wallet $${state.config.aiBudget?.monthlyHardUsdCeiling}/mo` : '$0.00 Free Tier'}) · Social Auto-Post: ${socialDetail}`,
      });

      if (state.config.killSwitchActive) {
        sendEvent({
          type: 'error',
          error: 'Kill-Switch is engaged. Disengage it before running workflows.',
        });
        res.end();
        return;
      }

      const runsToday = countRunsToday(state.runs);
      if (!bypassDailyCap && runsToday >= state.config.dailyPostCap) {
        sendEvent({
          type: 'error',
          error: `Daily post cap (${state.config.dailyPostCap}/day) reached.`,
        });
        res.end();
        return;
      }

      sendEvent({
        type: 'progress',
        progress: 34,
        step: 'Scouting Live Reddit & Hacker News Trends',
        detail: 'Pulling fresh rising discussions and checking 48h history.json deduplication...',
      });

      let candidates: TrendCandidate[] = [];
      const firstSub = state.config.subreddits[0] ?? 'GTA6';
      try {
        if (engineId === 'trend-jacking' || engineId === 'seo-directory') {
          candidates = await fetchHackerNewsTrends(state.history);
        } else {
          candidates = await fetchRedditTrends(firstSub, 'hot', state.history);
        }
      } catch {
        // Fall back to Hacker News if Reddit rate-limits
      }

      if (candidates.length === 0) {
        try {
          candidates = await fetchHackerNewsTrends(state.history);
        } catch {
          // Use resilient fallback topic below if external network blocked
        }
      }

      const fresh = candidates.filter((c) => !c.isDuplicate);
      const picked: TrendCandidate = fresh[0] ??
        candidates[0] ?? {
          id: `auto-${Date.now()}`,
          source: 'hackernews',
          community: 'Automated Scout',
          title:
            engineId === 'vintage-comic'
              ? 'The 1890s War of the Currents: Tesla vs Edison pettiness escalated to public spectacles'
              : engineId === 'seo-directory'
                ? 'Best budget GPUs for 1440p gaming and AI inference under $450'
                : 'GPU maker announces $1,599 flagship card with AI frame interpolation',
          url: '',
          score: 100,
          comments: 25,
          snippet: 'Automated workflow fallback topic when live feed queue is quiet.',
          topicHash: `auto-${Date.now().toString(36)}`,
          isDuplicate: false,
          fetchedAt: new Date().toISOString(),
        };

      sendEvent({
        type: 'progress',
        progress: 44,
        step: `Running ${engineId} Multi-Agent Pipeline`,
        detail: `Topic locked (${picked.community}): "${picked.title.slice(0, 72)}"`,
      });

      const run = await executeEnginePipeline({
        engineId,
        topicTitle: picked.title,
        topicSnippet: picked.snippet,
        sourceCommunity: picked.community,
        qualityTier,
        productionDial: dialVal,
        referenceInput,
        operation: 'workflow-run',
        config: state.config,
        winners: state.winners,
        onStepProgress: (info) =>
          sendEvent({
            type: 'progress',
            progress: info.progress,
            step: info.step,
            detail: info.detail,
          }),
      });

      sendEvent({
        type: 'progress',
        progress: 94,
        step: 'Packaging Output & Updating History Ledger',
        detail: `Critic ${run.finalScore}/10 · Director ${run.artifact.creativeDirection?.directorScore ?? 8}/10 · Syncing captions & creative beats...`,
      });

      const updatedState = recordPipelineRun(run);
      const directorApproved = run.reviewStatus === 'approved';

      sendEvent({
        type: 'complete',
        progress: 100,
        step: directorApproved
          ? socialSummary.isEffectivelyActive
            ? 'Workflow Complete · Creative Director Auto-Approved & Queued for Publishing'
            : 'Workflow Complete · Creative Director Auto-Approved (Draft-Only · No Channels Connected)'
          : 'Workflow Complete · Creative Director Held Output for Manual Review',
        run,
        state: updatedState,
      });
      res.end();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Automated workflow run failed.';
      sendEvent({ type: 'error', error: message });
      res.end();
    } finally {
      clearInterval(keepaliveTimer);
    }
  });

  // Edit an individual Agent Step trace (summary + structured outputPayload) and sync to run.artifact
  app.patch('/api/runs/:id/steps/:stepIndex', (req, res) => {
    try {
      const stepIndex = Number(req.params.stepIndex);
      if (!Number.isInteger(stepIndex) || stepIndex < 0) {
        res.status(400).json({ error: 'Invalid stepIndex parameter.' });
        return;
      }
      const { summary, outputPayload } = (req.body ?? {}) as {
        summary?: string;
        outputPayload?: unknown;
      };
      const updated = updateRunAgentStep(req.params.id, stepIndex, {
        summary,
        outputPayload,
      });
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update agent step.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // Patch fields directly on a run's structured artifact (inline Engine Preview editors)
  app.patch('/api/runs/:id/artifact', (req, res) => {
    try {
      const { artifactPatch, note } = (req.body ?? {}) as {
        artifactPatch?: Record<string, unknown>;
        note?: string;
      };
      if (!artifactPatch || typeof artifactPatch !== 'object' || Array.isArray(artifactPatch)) {
        res.status(400).json({ error: 'artifactPatch object is required.' });
        return;
      }
      const updated = patchRunArtifact(req.params.id, artifactPatch, note);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to patch run artifact.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // AI Rewrite endpoint for any agent trace field or studio editor field
  app.post('/api/ai/rewrite', async (req, res) => {
    try {
      const {
        text,
        fieldLabel,
        agentName,
        agentRole,
        context,
        direction,
        engineId,
        modelOptionId,
      } = (req.body ?? {}) as {
        text?: string;
        fieldLabel?: string;
        agentName?: string;
        agentRole?: string;
        context?: string;
        direction?: string;
        engineId?: EngineId;
        modelOptionId?: IdeaModelOptionId;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'text is required for AI rewrite.' });
        return;
      }
      const result = await rewriteAgentText({
        text,
        fieldLabel: fieldLabel || 'Studio Copy',
        agentName,
        agentRole,
        context,
        direction,
        engineId,
        modelOptionId,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI rewrite failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Gamified Agent Recruitment: Post an open role and receive 3 virtual applicants
  app.post('/api/studio/recruit', async (req, res) => {
    try {
      const {
        rolePrompt,
        department = "Writers' Room",
        targetEngines = ['satire-commentary', 'vintage-comic'],
        existingCrewNames = [],
        modelOptionId,
      } = (req.body ?? {}) as {
        rolePrompt?: string;
        department?: AgentRoomDepartment;
        targetEngines?: EngineId[];
        existingCrewNames?: string[];
        modelOptionId?: IdeaModelOptionId;
      };
      if (!rolePrompt || !rolePrompt.trim()) {
        res.status(400).json({ error: 'rolePrompt is required to call applicants.' });
        return;
      }
      const result = await generateRecruitApplicants({
        rolePrompt,
        department,
        targetEngines:
          Array.isArray(targetEngines) && targetEngines.length > 0
            ? targetEngines
            : ['satire-commentary'],
        existingCrewNames: Array.isArray(existingCrewNames) ? existingCrewNames : [],
        modelOptionId,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Recruitment casting failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Gamified Agent Recruitment: Live in-character Q&A interview with an applicant
  app.post('/api/studio/recruit/interview', async (req, res) => {
    try {
      const { applicant, question, history, rolePrompt } = (req.body ?? {}) as {
        applicant?: RecruitApplicant;
        question?: string;
        history?: InterviewMessage[];
        rolePrompt?: string;
      };
      if (!applicant || !applicant.fullName || !question || !question.trim()) {
        res.status(400).json({ error: 'applicant and question are required.' });
        return;
      }
      const result = await interviewRecruitApplicant({
        applicant,
        question,
        history,
        rolePrompt,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Interview response failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Lightweight 0-token workspace fingerprint for Smart Change-Triggered Roadmap Auto-Sync
  app.get('/api/roadmap/workspace-fingerprint', (_req, res) => {
    try {
      res.json(computeWorkspaceFingerprint());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to read workspace fingerprint.';
      res.status(500).json({ error: message });
    }
  });

  // Batch Live Status Check for ALL Active (Do Now + In Progress) Roadmap Items in ONE Gemini Call
  app.post('/api/roadmap/status/refresh-all', async (_req, res) => {
    try {
      const state = loadStudioState();
      const activeItems = (state.config.roadmapItems ?? []).filter(
        (i) => i.status === 'do_now' || i.status === 'in_progress'
      );
      if (activeItems.length === 0) {
        res.json({
          updatedCount: 0,
          workspaceFingerprint: computeWorkspaceFingerprint().fingerprint,
          state,
        });
        return;
      }

      const batch = await checkRoadmapItemsStatusBatch({ items: activeItems });
      const reportById = new Map(batch.reports.map((r) => [r.id, r]));
      const nextRoadmapItems = state.config.roadmapItems.map((i) => {
        const rep = reportById.get(i.id);
        if (!rep) return i;
        return {
          ...i,
          progressPercent: rep.progressPercent,
          statusSummary: rep.statusSummary,
          statusCompleted: rep.statusCompleted,
          statusRemaining: rep.statusRemaining,
          statusNextAction: rep.statusNextAction,
          estimatedDuration: rep.estimatedDuration,
          estimatedTokens: rep.estimatedTokens,
          statusCheckedAt: rep.statusCheckedAt,
        };
      });

      const updatedState = updateStudioConfig({ roadmapItems: nextRoadmapItems });
      res.json({
        updatedCount: reportById.size,
        modelUsed: batch.modelUsed,
        latencyMs: batch.latencyMs,
        workspaceFingerprint: computeWorkspaceFingerprint().fingerprint,
        state: updatedState,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to refresh active roadmap statuses.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Live Status Check & Progress Audit for Roadmap Items
  app.post('/api/roadmap/:id/status', async (req, res) => {
    try {
      const itemId = req.params.id;
      const state = loadStudioState();
      const target = (state.config.roadmapItems ?? []).find((i) => i.id === itemId);
      if (!target) {
        res.status(404).json({ error: `Roadmap item "${itemId}" not found.` });
        return;
      }

      const report = await checkRoadmapItemStatus({ item: target });
      const nextRoadmapItems = state.config.roadmapItems.map((i) =>
        i.id === itemId
          ? {
              ...i,
              progressPercent: report.progressPercent,
              statusSummary: report.statusSummary,
              statusCompleted: report.statusCompleted,
              statusRemaining: report.statusRemaining,
              statusNextAction: report.statusNextAction,
              estimatedDuration: report.estimatedDuration,
              estimatedTokens: report.estimatedTokens,
              statusCheckedAt: report.statusCheckedAt,
            }
          : i
      );

      const updatedState = updateStudioConfig({ roadmapItems: nextRoadmapItems });
      const updatedItem = updatedState.config.roadmapItems.find((i) => i.id === itemId);
      res.json({ item: updatedItem, report, state: updatedState });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to check roadmap item status.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Generic Private Local PDFs (stored in gitignored .data/private-docs)
  const PRIVATE_DOCS_DIR = path.resolve(process.cwd(), '.data', 'private-docs');
  const SAFE_PDF_FILENAME_RE = /^[a-zA-Z0-9._-]+\.pdf$/;

  const resolveSafePrivatePdf = (rawFilename: string): string | null => {
    if (!rawFilename || rawFilename !== path.basename(rawFilename)) return null;
    if (rawFilename.includes('..') || !SAFE_PDF_FILENAME_RE.test(rawFilename)) return null;
    const resolved = path.resolve(PRIVATE_DOCS_DIR, rawFilename);
    if (!resolved.startsWith(PRIVATE_DOCS_DIR + path.sep)) return null;
    return resolved;
  };

  app.get('/api/private-docs', (_req, res) => {
    try {
      let names: string[] = [];
      try {
        names = readdirSync(PRIVATE_DOCS_DIR);
      } catch {
        res.json({ files: [] });
        return;
      }
      const files = names
        .filter((name) => SAFE_PDF_FILENAME_RE.test(name) && !name.includes('..'))
        .map((filename) => {
          const resolved = resolveSafePrivatePdf(filename);
          if (!resolved) return null;
          try {
            const st = statSync(resolved);
            if (!st.isFile()) return null;
            return {
              filename,
              sizeBytes: st.size,
              updatedAt: st.mtime.toISOString(),
            };
          } catch {
            return null;
          }
        })
        .filter((item): item is { filename: string; sizeBytes: number; updatedAt: string } => Boolean(item))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ files });
    } catch {
      res.status(500).json({ error: 'Unable to list local private PDFs.' });
    }
  });

  app.get('/api/private-docs/:filename', (req, res) => {
    const filename = req.params.filename;
    const resolved = resolveSafePrivatePdf(filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid PDF filename.' });
      return;
    }
    try {
      const st = statSync(resolved);
      if (!st.isFile()) {
        res.status(404).json({ error: 'PDF file not found.' });
        return;
      }
      const bytes = readFileSync(resolved);
      const isDownload = req.query.download === '1';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${filename}"`
      );
      res.send(bytes);
    } catch {
      res.status(404).json({ error: 'PDF file not found.' });
    }
  });

  app.delete('/api/private-docs/:filename', (req, res) => {
    const filename = req.params.filename;
    const resolved = resolveSafePrivatePdf(filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid PDF filename.' });
      return;
    }
    try {
      const st = statSync(resolved);
      if (!st.isFile()) {
        res.status(404).json({ error: 'PDF file not found.' });
        return;
      }
      unlinkSync(resolved);
      res.json({ ok: true, deleted: filename });
    } catch {
      res.status(404).json({ error: 'PDF file not found.' });
    }
  });

  // Generic Private Local Roadmap Client Mock-Up (stored only in gitignored .data/private-docs)
  const PRIVATE_MOCKUP_FILE = path.resolve(PRIVATE_DOCS_DIR, 'personal-mockup.json');
  const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i;

  const resolveSafePrivateMedia = (rawFilename: string): string | null => {
    if (!rawFilename || rawFilename !== path.basename(rawFilename)) return null;
    if (rawFilename.includes('..') || !SAFE_MEDIA_FILENAME_RE.test(rawFilename)) return null;
    const resolved = path.resolve(PRIVATE_DOCS_DIR, rawFilename);
    if (!resolved.startsWith(PRIVATE_DOCS_DIR + path.sep)) return null;
    return resolved;
  };

  app.get('/api/private-roadmap-mockup', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const st = statSync(PRIVATE_MOCKUP_FILE);
      if (!st.isFile()) {
        res.json({ available: false });
        return;
      }
      const parsed = JSON.parse(readFileSync(PRIVATE_MOCKUP_FILE, 'utf-8')) as Record<string, unknown>;
      res.json({ available: true, data: parsed });
    } catch {
      res.json({ available: false });
    }
  });

  app.put('/api/private-roadmap-mockup', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { data?: unknown };
    if (!body || typeof body.data !== 'object' || body.data === null || Array.isArray(body.data)) {
      res.status(400).json({ error: 'Valid mockup data object is required.' });
      return;
    }
    const serialized = JSON.stringify(body.data, null, 2);
    if (serialized.length > 512 * 1024) {
      res.status(413).json({ error: 'Mockup payload exceeds size limit.' });
      return;
    }
    try {
      writeFileSync(PRIVATE_MOCKUP_FILE, serialized, 'utf-8');
      res.json({ ok: true, data: body.data });
    } catch {
      res.status(500).json({ error: 'Unable to save local mockup state.' });
    }
  });

  app.get('/api/private-roadmap-mockup/media/:filename', (req, res) => {
    const filename = req.params.filename;
    const resolved = resolveSafePrivateMedia(filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    try {
      const st = statSync(resolved);
      if (!st.isFile()) {
        res.status(404).json({ error: 'Media asset not found.' });
        return;
      }
      const ext = path.extname(filename).toLowerCase();
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/jpeg';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(readFileSync(resolved));
    } catch {
      res.status(404).json({ error: 'Media asset not found.' });
    }
  });

  // Google Drive Recursive Project Audit & Gemini Idea Triage
  app.post('/api/drive/triage', async (req, res) => {
    try {
      const body = req.body as {
        folderLabel?: string;
        docs?: Array<{
          id: string;
          name: string;
          relativePath: string;
          modifiedTime?: string;
          excerpt: string;
        }>;
      };
      if (!body || !Array.isArray(body.docs) || body.docs.length === 0) {
        res.status(400).json({ error: 'At least one readable document excerpt is required.' });
        return;
      }
      const result = await triageDriveDocuments({
        folderLabel: typeof body.folderLabel === 'string' && body.folderLabel.trim()
          ? body.folderLabel.trim().slice(0, 180)
          : 'Google Drive Audit',
        docs: body.docs,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to triage Drive documents.';
      res.status(500).json({ error: message });
    }
  });

  // Paradigm Shifter DnB · Music Management & Distribution Chain
  app.get('/api/music/chain', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(loadMusicDistributionState());
  });

  app.put('/api/music/chain', (req, res) => {
    const body = req.body as Partial<import('./src/types.ts').MusicDistributionState>;
    if (!body || !Array.isArray(body.releases) || !Array.isArray(body.outreach)) {
      res.status(400).json({ error: 'Valid releases and outreach arrays are required.' });
      return;
    }
    const saved = saveMusicDistributionState({
      releases: body.releases,
      outreach: body.outreach,
      updatedAt: new Date().toISOString(),
    });
    res.json(saved);
  });

  app.post('/api/music/generate-pack', async (req, res) => {
    try {
      const body = req.body as { release?: import('./src/types.ts').MusicReleaseRecord };
      if (!body?.release || typeof body.release.title !== 'string' || !body.release.title.trim()) {
        res.status(400).json({ error: 'A valid release record is required.' });
        return;
      }
      const pack = await generateMusicReleasePack(body.release);
      res.json({ pack });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate music release pack.';
      res.status(500).json({ error: message });
    }
  });

  // Sonic Architects · Vibe Selectha Checkpoints
  app.get('/api/vibe/checkpoints', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ checkpoints: loadVibeCheckpoints() });
  });

  app.put('/api/vibe/checkpoints', (req, res) => {
    const body = req.body as { checkpoints?: import('./src/types.ts').VibeCheckpoint[] };
    if (!body || !Array.isArray(body.checkpoints)) {
      res.status(400).json({ error: 'Valid checkpoints array is required.' });
      return;
    }
    const saved = saveVibeCheckpoints(body.checkpoints);
    res.json({ checkpoints: saved });
  });

  // Studio Maintenance: Health Check (0-token), Opt-In AI Deep Scan, Safe Optimize, Bug Report
  app.get('/api/studio/health', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(buildStudioHealthReport());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to run studio health check.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/studio/health/ai-scan', async (_req, res) => {
    try {
      const report = buildStudioHealthReport();
      const result = await runStudioHealthAiScan(report);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to run AI Deep Scan.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/studio/optimize', (req, res) => {
    try {
      const body = (req.body ?? {}) as import('./src/types.ts').StudioOptimizeRequest;
      const result = runStudioOptimize({
        pruneUnreferencedAssets: Boolean(body.pruneUnreferencedAssets),
        enableLeanTokenMode: Boolean(body.enableLeanTokenMode),
        compactRunHistory: Boolean(body.compactRunHistory),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply studio optimizations.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/studio/bug-report', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(buildStudioBugReport());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate bug report.';
      res.status(500).json({ error: message });
    }
  });

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== 'production') {
    // Serve a clean no-op /@vite/client shim so HMR WebSocket never attempts to connect in AI Studio preview
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) { return url; }
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZeroRun Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
