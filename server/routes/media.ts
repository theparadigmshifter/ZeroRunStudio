import { Router } from 'express';
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { EngineId, PipelineRun } from '../../src/types.ts';
import type { GeminiVoiceName, VoiceoverTierId } from '../../src/lib/voiceoverCatalog.ts';
import { checkTakeWav } from '../../src/lib/narratecue/audioQc.ts';
import {
  buildBroadcastAss,
  buildShapedSubtitlesFromScript,
  buildSubtitleSrt,
  buildSubtitleVtt,
  NETFLIX_EN,
  SHORTS_MOBILE,
} from '../../src/lib/narratecue/subtitles.ts';
import {
  computeRenderCacheHash,
  getCachedMp4Path,
  getCachedThumbPath,
  getRunMediaManifest,
  saveRunMediaArtifact,
  type MediaAspect,
} from '../media/mediaVault.ts';
import { buildSceneStoryboard } from '../media/sceneRenderer.ts';
import { alignCaptionSegmentsToDuration } from '../media/sfxAndTiming.ts';
import {
  masterVoiceoverWav,
  measureLoudness,
  renderBroadcastMp4,
} from '../narratecue/broadcastMix.ts';
import { wavDurationMs } from '../narratecue/wavTools.ts';
import { buildZip, type ZipEntry } from '../narratecue/zip.ts';
import { loadStudioState } from '../stateStore.ts';
import { synthesizeStudioVoiceover } from '../ttsService.ts';

function extractServerRunMediaMeta(run: PipelineRun) {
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

export function createMediaRouter(): Router {
  const router = Router();

  // Studio Voiceover Synthesis (Gemini 3.8 Flash Lite TTS & Gemini 3.8 Flash TTS)
  router.post('/api/voiceover/synthesize', async (req, res) => {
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
  router.post('/api/audio/qc', async (req, res) => {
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
  router.post('/api/audio/master', async (req, res) => {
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
  router.post('/api/runs/:id/export-zip', (req, res) => {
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

  // NarrateCue Multi-Scene FFmpeg Broadcast MP4 Renderer + Persistent Media Vault Cache
  router.post('/api/runs/:id/render-mp4', async (req, res) => {
    try {
      const state = loadStudioState();
      const run = state.runs.find((r) => r.id === req.params.id);
      if (!run) {
        res.status(404).json({ error: 'Pipeline run not found.' });
        return;
      }
      const { wavBase64, aspect, addMusicBed, masterAudio, force } = (req.body ?? {}) as {
        wavBase64?: string;
        aspect?: MediaAspect;
        addMusicBed?: boolean;
        masterAudio?: boolean;
        force?: boolean;
      };
      const media = extractServerRunMediaMeta(run);
      const chosenAspect: MediaAspect = aspect === '16:9' ? '16:9' : '9:16';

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

      const estimatedMs =
        audioDurationMs ??
        Math.max(8_000, Math.min(75_000, media.scriptText.split(/\s+/).filter(Boolean).length * 360));
      const scenes = buildSceneStoryboard(run, estimatedMs);
      const cacheHash = computeRenderCacheHash({
        scriptText: media.scriptText,
        title: media.title,
        aspect: chosenAspect,
        revision: run.revision ?? 1,
        hasVoiceover: Boolean(wavBuffer),
        voiceoverBytes: wavBuffer?.length ?? 0,
        addMusicBed: addMusicBed !== false,
        masterAudio: masterAudio !== false,
        sceneCount: scenes.length,
      });

      const slug = safeFileSlug(media.title);

      // Serve cached MP4 from Media Vault when contentHash matches and force !== true
      if (!force) {
        const existingManifest = getRunMediaManifest(run.id);
        const cached = existingManifest?.variants[chosenAspect];
        const cachedPath = cached?.contentHash === cacheHash ? getCachedMp4Path(run.id, chosenAspect) : null;
        if (cached && cachedPath) {
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="zerorun-${slug}-${chosenAspect.replace(':', 'x')}.mp4"`
          );
          res.setHeader('X-ZeroRun-Duration-Ms', String(cached.durationMs));
          res.setHeader('X-ZeroRun-Audio-Mastered', cached.audioMastered ? '1' : '0');
          res.setHeader('X-ZeroRun-Scene-Count', String(cached.sceneCount));
          res.setHeader('X-ZeroRun-Cache-Hit', '1');
          if (cached.loudness) {
            res.setHeader('X-ZeroRun-Loudness-Lufs', String(cached.loudness.lufs));
          }
          res.send(readFileSync(cachedPath));
          return;
        }
      }

      const alignedSegments = alignCaptionSegmentsToDuration(
        media.scriptText,
        estimatedMs,
        media.segments
      );
      const shaped = buildShapedSubtitlesFromScript({
        scriptText: media.scriptText,
        segments: alignedSegments,
        durationMs: estimatedMs,
        profile: chosenAspect === '9:16' ? SHORTS_MOBILE : NETFLIX_EN,
      });

      const syncedScenes = buildSceneStoryboard(run, shaped.durationMs);
      const assContent = buildBroadcastAss({
        subtitles: shaped.subtitles,
        title: media.title,
        subtitleTag: media.tag,
        durationMs: shaped.durationMs,
        aspect: chosenAspect,
        accentHex: media.accentHex,
        sceneCallouts: syncedScenes.map((s) => ({
          startMs: s.startMs,
          endMs: s.endMs,
          beatLabel: s.beatLabel,
          headline: s.headline,
        })),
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
        scenes: syncedScenes,
        addTransitionSfx: true,
      });

      try {
        saveRunMediaArtifact({
          runId: run.id,
          aspect: chosenAspect,
          mp4Buffer: rendered.mp4Buffer,
          thumbnailPng: rendered.thumbnailPng,
          assContent,
          durationMs: rendered.durationMs,
          width: rendered.width,
          height: rendered.height,
          sceneCount: rendered.sceneCount,
          audioMastered: rendered.audioMastered,
          loudness: rendered.loudness,
          contentHash: cacheHash,
        });
      } catch {
        // Non-fatal: still return freshly rendered MP4 even if disk cache write fails
      }

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="zerorun-${slug}-${chosenAspect.replace(':', 'x')}.mp4"`
      );
      res.setHeader('X-ZeroRun-Duration-Ms', String(rendered.durationMs));
      res.setHeader('X-ZeroRun-Audio-Mastered', rendered.audioMastered ? '1' : '0');
      res.setHeader('X-ZeroRun-Scene-Count', String(rendered.sceneCount));
      res.setHeader('X-ZeroRun-Cache-Hit', '0');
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

  // Media Vault: inspect cached renders for a run
  router.get('/api/runs/:id/media', (req, res) => {
    const manifest = getRunMediaManifest(req.params.id);
    if (!manifest) {
      res.json({ available: false, runId: req.params.id, variants: {} });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ available: true, ...manifest });
  });

  // Media Vault: stream cached MP4 with HTTP Range (206 Partial Content) for native <video> scrubbing
  router.get('/api/runs/:id/media/mp4', (req, res) => {
    const aspect: MediaAspect = req.query.aspect === '16:9' ? '16:9' : '9:16';
    const mp4Path = getCachedMp4Path(req.params.id, aspect);
    if (!mp4Path) {
      res.status(404).json({ error: 'Cached MP4 not found for this run. Render it first.' });
      return;
    }
    const stat = statSync(mp4Path);
    const total = stat.size;
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=300');

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      createReadStream(mp4Path, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    createReadStream(mp4Path).pipe(res);
  });

  // Media Vault: serve cached scene-0 PNG thumbnail
  router.get('/api/runs/:id/media/thumb', (req, res) => {
    const aspect: MediaAspect = req.query.aspect === '16:9' ? '16:9' : '9:16';
    const thumbPath = getCachedThumbPath(req.params.id, aspect);
    if (!thumbPath) {
      res.status(404).json({ error: 'Cached thumbnail not found.' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(readFileSync(thumbPath));
  });

  return router;
}
