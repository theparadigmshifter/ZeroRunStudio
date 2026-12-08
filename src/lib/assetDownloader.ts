import JSZip from 'jszip';
import type { CaptionSegment, ComicPanel, PipelineRun, StudioConfig } from '../types.ts';
import { resolveStudioEngine } from './engineRegistry.ts';
import {
  exportBroadcastZipApi,
  renderBroadcastMp4Api,
  synthesizeVoiceoverApi,
} from './api.ts';
import {
  buildBroadcastAss,
  buildShapedSubtitlesFromScript,
  buildSubtitleSrt,
  buildSubtitleVtt,
  NETFLIX_EN,
  SHORTS_MOBILE,
} from './narratecue/subtitles.ts';

export type AssetDownloadMode =
  | 'full-package'
  | 'broadcast-mp4'
  | 'broadcast-zip'
  | 'video-only'
  | 'audio-only'
  | 'accompanying-zip'
  | 'script-only'
  | 'captions-srt'
  | 'captions-ass'
  | 'poster-svg';

export interface AssetDownloadOptions {
  wavBase64?: string | null;
  aspect?: '9:16' | '16:9';
  addMusicBed?: boolean;
}

export interface AssetDownloadProgress {
  label: string;
  percent?: number;
}

export function isVideoCapableRun(run: PipelineRun): boolean {
  return (
    run.artifact.kind === 'satire-commentary' ||
    run.artifact.kind === 'vintage-comic'
  );
}

function slugifyFilename(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'project';
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

export function extractRunTextAssets(
  run: PipelineRun,
  config: StudioConfig
): {
  title: string;
  hook: string;
  scriptText: string;
  segments: CaptionSegment[];
  panels: ComicPanel[];
  pinnedCta: string;
  markdownContent?: string;
  socialPosts?: string[];
  accentColor: string;
  bgPrimary: string;
  bgSecondary: string;
  engineLabel: string;
} {
  const art = run.artifact;
  const eng = resolveStudioEngine(run.engineId, config);
  const cd = art.creativeDirection;
  const accentColor = cd?.palette?.accentPrimary || eng.accentColor || '#10b981';
  const bgPrimary = cd?.palette?.bgPrimary || '#090d16';
  const bgSecondary = cd?.palette?.bgSecondary || '#141e33';
  const engineLabel = `${eng.code} · ${eng.name}`;

  if (art.kind === 'satire-commentary') {
    const winning = art.drafts?.[art.winningDraftIndex] ?? art.drafts?.[0];
    const scriptText = winning?.script || '';
    const words = scriptText.trim().split(/\s+/).filter(Boolean);
    const segments: CaptionSegment[] =
      art.captionSegments && art.captionSegments.length > 0
        ? art.captionSegments
        : words.map((word, idx) => ({
            word,
            startSec: Number((idx * 0.35).toFixed(2)),
            endSec: Number(((idx + 1) * 0.35).toFixed(2)),
          }));
    return {
      title: art.youtubeTitle || run.topicTitle,
      hook: winning?.hook || art.angle || run.topicTitle,
      scriptText,
      segments,
      panels: [],
      pinnedCta: art.pinnedComment || '',
      accentColor,
      bgPrimary,
      bgSecondary,
      engineLabel,
    };
  }

  if (art.kind === 'vintage-comic') {
    const scriptText = art.narrationScript || '';
    const words = scriptText.trim().split(/\s+/).filter(Boolean);
    const segments: CaptionSegment[] = words.map((word, idx) => ({
      word,
      startSec: Number((idx * 0.36).toFixed(2)),
      endSec: Number(((idx + 1) * 0.36).toFixed(2)),
    }));
    return {
      title: art.episodeTitle || art.youtubeTitle || run.topicTitle,
      hook: art.panels?.[0]?.narrationBanner || art.posterPrintCta || run.topicTitle,
      scriptText,
      segments,
      panels: art.panels ?? [],
      pinnedCta: art.posterPrintCta || '',
      accentColor: cd?.palette?.accentPrimary || '#f59e0b',
      bgPrimary: cd?.palette?.bgPrimary || '#14100b',
      bgSecondary: cd?.palette?.bgSecondary || '#241a10',
      engineLabel,
    };
  }

  if (art.kind === 'trend-jacking') {
    const allPosts = [
      `SELECTED POST:\n${art.selectedPost}`,
      `REPLY FUNNEL:\n${art.replyFunnelHook}`,
      '',
      'ALL CANDIDATE TAKES:',
      ...(art.candidates ?? []).map(
        (c, i) => `${i + 1}. [${c.criticScore}/10 · ${c.verdict}] ${c.postText}`
      ),
    ].join('\n\n');
    return {
      title: run.topicTitle,
      hook: art.selectedPost || art.spikeSummary,
      scriptText: allPosts,
      segments: [],
      panels: [],
      pinnedCta: art.replyFunnelHook || '',
      socialPosts: [art.selectedPost, ...(art.candidates ?? []).map((c) => c.postText)].filter(Boolean),
      accentColor,
      bgPrimary: '#0b1120',
      bgSecondary: '#162033',
      engineLabel,
    };
  }

  return {
    title: art.pageTitle || run.topicTitle,
    hook: art.metaDescription || art.introVerdict,
    scriptText: art.markdownContent || art.introVerdict || '',
    segments: [],
    panels: [],
    pinnedCta: art.targetKeyword || '',
    markdownContent: art.markdownContent || '',
    accentColor,
    bgPrimary: '#0a1219',
    bgSecondary: '#12222d',
    engineLabel,
  };
}

function buildSrtString(segments: CaptionSegment[], scriptText?: string): string {
  if (scriptText?.trim()) {
    const shaped = buildShapedSubtitlesFromScript({
      scriptText,
      segments,
      profile: NETFLIX_EN,
    });
    if (shaped.subtitles.length > 0) {
      return buildSubtitleSrt(shaped.subtitles);
    }
  }
  return segments
    .map(
      (seg, i) =>
        `${i + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.word}\n`
    )
    .join('\n');
}

function buildPosterSvg(run: PipelineRun, config: StudioConfig): string {
  const meta = extractRunTextAssets(run, config);
  const titleLines = meta.title.match(/.{1,28}(\s|$)/g)?.slice(0, 3) ?? [meta.title.slice(0, 36)];
  const subtitleLines = meta.hook.match(/.{1,44}(\s|$)/g)?.slice(0, 2) ?? [];

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${escapeXml(meta.bgPrimary)}" />
      <stop offset="100%" stop-color="${escapeXml(meta.bgSecondary)}" />
    </linearGradient>
    <pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="1.5" fill="${escapeXml(meta.accentColor)}" fill-opacity="0.22" />
    </pattern>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)" />
  <rect width="1280" height="720" fill="url(#dots)" />
  <rect x="0" y="0" width="16" height="720" fill="${escapeXml(meta.accentColor)}" />
  <rect x="64" y="56" width="380" height="44" rx="6" fill="#000000" fill-opacity="0.5" stroke="${escapeXml(meta.accentColor)}" stroke-opacity="0.6" />
  <text x="84" y="85" font-family="monospace" font-size="20" font-weight="700" fill="${escapeXml(meta.accentColor)}">${escapeXml(meta.engineLabel.toUpperCase())}</text>
  ${titleLines
    .map(
      (line, idx) =>
        `<text x="64" y="${210 + idx * 74}" font-family="sans-serif" font-size="58" font-weight="800" fill="#F8FAFC">${escapeXml(line.trim())}</text>`
    )
    .join('\n  ')}
  ${subtitleLines
    .map(
      (line, idx) =>
        `<text x="64" y="${460 + idx * 38}" font-family="sans-serif" font-size="26" fill="#CBD5E1">${escapeXml(line.trim())}</text>`
    )
    .join('\n  ')}
  <text x="64" y="660" font-family="monospace" font-size="18" fill="#94A3B8">ZERORUN STUDIO · CRITIC ${run.finalScore}/10 · ${escapeXml(run.topicHash)}</text>
</svg>`;
}

function buildComicPanelSvg(panel: ComicPanel, accentColor: string): string {
  const bannerLines = (panel.narrationBanner || '').match(/.{1,38}(\s|$)/g)?.slice(0, 3) ?? [];
  const sceneLines = (panel.sceneDescription || '').match(/.{1,42}(\s|$)/g)?.slice(0, 4) ?? [];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350" width="1080" height="1350">
  <rect width="1080" height="1350" fill="#14100B" />
  <rect x="44" y="44" width="992" height="1262" fill="#1E1710" stroke="${escapeXml(accentColor)}" stroke-width="6" />
  <rect x="44" y="44" width="992" height="84" fill="${escapeXml(accentColor)}" />
  <text x="76" y="98" font-family="monospace" font-size="30" font-weight="700" fill="#090D16">PANEL 0${panel.panelNumber} · ${escapeXml((panel.speaker || 'SCENE').slice(0, 34).toUpperCase())}</text>
  ${bannerLines
    .map(
      (line, idx) =>
        `<text x="80" y="${220 + idx * 54}" font-family="sans-serif" font-size="40" font-weight="700" fill="#FEF3C7">${escapeXml(line.trim())}</text>`
    )
    .join('\n  ')}
  ${sceneLines
    .map(
      (line, idx) =>
        `<text x="80" y="${470 + idx * 44}" font-family="sans-serif" font-size="30" fill="#D6D3D1">${escapeXml(line.trim())}</text>`
    )
    .join('\n  ')}
  <rect x="80" y="980" width="920" height="220" rx="12" fill="#FAFAF9" stroke="#090D16" stroke-width="4" />
  <text x="112" y="1060" font-family="sans-serif" font-size="34" font-weight="700" fill="#0F172A">“${escapeXml((panel.speechBubble || '').slice(0, 62))}”</text>
  <text x="80" y="1268" font-family="monospace" font-size="22" fill="#A8A29E">CAMERA: ${escapeXml((panel.cameraMotion || 'SLOW PUSH-IN').slice(0, 56))}</text>
</svg>`;
}

function buildProductionBriefMarkdown(run: PipelineRun, config: StudioConfig): string {
  const meta = extractRunTextAssets(run, config);
  const eng = resolveStudioEngine(run.engineId, config);
  return [
    `# ${meta.title}`,
    '',
    `- **Engine**: ${eng.code}. ${eng.name} (${eng.niche})`,
    `- **Topic**: ${run.topicTitle}`,
    `- **Source Community**: ${run.sourceCommunity}`,
    `- **Critic Score**: ${run.finalScore}/10`,
    `- **Review Status**: ${run.reviewStatus ?? 'needs_review'}`,
    `- **Created At**: ${run.createdAt}`,
    `- **Run ID / Hash**: ${run.id} / ${run.topicHash}`,
    '',
    '## Opening Hook / Summary',
    meta.hook,
    '',
    '## Pinned Affiliate / Funnel CTA',
    meta.pinnedCta || '—',
    '',
    '## Script / Main Content',
    meta.scriptText,
    '',
  ].join('\n');
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Renders an offscreen animated 9:16 WebM video blob for any video-capable run.
 */
async function renderOffscreenVideoBlob(
  run: PipelineRun,
  config: StudioConfig,
  onProgress?: (p: AssetDownloadProgress) => void
): Promise<Blob> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video export requires a browser supporting Canvas MediaRecorder.');
  }

  const meta = extractRunTextAssets(run, config);
  const w = 540;
  const h = 960;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize offscreen video canvas.');

  const totalSec = Math.min(
    20,
    Math.max(
      8,
      meta.segments.length > 0 ? meta.segments[meta.segments.length - 1].endSec : 12
    )
  );

  const drawAt = (t: number) => {
    const pct = Math.min(1, t / totalSec);
    // Gradient backdrop
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, meta.bgPrimary);
    grad.addColorStop(0.55, meta.bgSecondary);
    grad.addColorStop(1, meta.bgPrimary);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle animated scanline / grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    const offset = (t * 24) % 36;
    for (let y = offset; y < h; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Top bar
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, w, 52);
    ctx.fillStyle = meta.accentColor;
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`ZERORUN · ${meta.engineLabel.toUpperCase()}`, 24, 32);
    ctx.fillStyle = '#94A3B8';
    ctx.textAlign = 'right';
    ctx.fillText(`${t.toFixed(1)}s / ${totalSec.toFixed(1)}s`, w - 24, 32);
    ctx.textAlign = 'left';

    if (meta.panels.length > 0) {
      const idx = Math.min(meta.panels.length - 1, Math.floor(pct * meta.panels.length));
      const panel = meta.panels[idx];
      ctx.fillStyle = 'rgba(10, 14, 23, 0.88)';
      ctx.fillRect(28, 86, w - 56, 480);
      ctx.strokeStyle = meta.accentColor;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(28, 86, w - 56, 480);

      ctx.fillStyle = meta.accentColor;
      ctx.fillRect(28, 86, w - 56, 42);
      ctx.fillStyle = '#090D16';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(
        `PANEL 0${panel.panelNumber} · ${(panel.speaker || 'SCENE').slice(0, 26).toUpperCase()}`,
        44,
        112
      );

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 22px sans-serif';
      wrapCanvasLines(ctx, panel.narrationBanner || meta.title, w - 96)
        .slice(0, 4)
        .forEach((line, li) => ctx.fillText(line, 48, 174 + li * 30));

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '400 17px sans-serif';
      wrapCanvasLines(ctx, panel.sceneDescription || '', w - 96)
        .slice(0, 5)
        .forEach((line, li) => ctx.fillText(line, 48, 326 + li * 26));

      if (panel.speechBubble) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(48, 474, w - 96, 70);
        ctx.fillStyle = '#0F172A';
        ctx.font = '700 16px sans-serif';
        wrapCanvasLines(ctx, `“${panel.speechBubble}”`, w - 120)
          .slice(0, 2)
          .forEach((line, li) => ctx.fillText(line, 62, 502 + li * 22));
      }
    } else {
      // Audio reactive waveform bars
      const bars = 26;
      const barW = (w - 64) / bars;
      for (let b = 0; b < bars; b++) {
        const amp = 10 + Math.abs(Math.sin(t * 7.5 + b * 0.6)) * 34;
        ctx.fillStyle = b / bars <= pct ? meta.accentColor : 'rgba(148,163,184,0.28)';
        ctx.fillRect(32 + b * barW, 110 + (42 - amp) / 2, barW * 0.55, amp);
      }

      // Hook callout box
      ctx.fillStyle = 'rgba(6, 9, 16, 0.86)';
      ctx.fillRect(28, 180, w - 56, 260);
      ctx.strokeStyle = meta.accentColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 180, w - 56, 260);

      ctx.fillStyle = meta.accentColor;
      ctx.font = 'bold 13px monospace';
      ctx.fillText(meta.engineLabel.toUpperCase(), 48, 214);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '800 26px sans-serif';
      wrapCanvasLines(ctx, meta.title, w - 96)
        .slice(0, 3)
        .forEach((line, li) => ctx.fillText(line, 48, 258 + li * 34));

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 16px sans-serif';
      wrapCanvasLines(ctx, meta.hook, w - 96)
        .slice(0, 3)
        .forEach((line, li) => ctx.fillText(line, 48, 368 + li * 22));
    }

    // Kinetic word caption box
    const activeIdx = meta.segments.findIndex((s) => t >= s.startSec && t <= s.endSec + 0.08);
    ctx.fillStyle = 'rgba(5, 7, 13, 0.9)';
    ctx.fillRect(28, 636, w - 56, 130);
    ctx.strokeStyle = 'rgba(148,163,184,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(28, 636, w - 56, 130);

    if (activeIdx >= 0) {
      const start = Math.max(0, activeIdx - 2);
      const win = meta.segments.slice(start, activeIdx + 3);
      ctx.font = '800 28px sans-serif';
      const totalW = win.reduce((acc, s) => acc + ctx.measureText(`${s.word} `).width, 0);
      let cx = Math.max(42, (w - totalW) / 2);
      win.forEach((seg, idx) => {
        const isCurrent = start + idx === activeIdx;
        ctx.fillStyle = isCurrent ? meta.accentColor : '#F8FAFC';
        ctx.fillText(seg.word, cx, 710);
        cx += ctx.measureText(`${seg.word} `).width;
      });
    } else {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(meta.title.slice(0, 36), w / 2, 708);
      ctx.textAlign = 'left';
    }

    // Bottom progress bar
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fillRect(0, h - 10, w, 10);
    ctx.fillStyle = meta.accentColor;
    ctx.fillRect(0, h - 10, w * pct, 10);
  };

  const stream = canvas.captureStream(24);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };
  const donePromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  recorder.start();
  const fps = 20;
  const step = 1 / fps;
  for (let t = 0; t <= totalSec; t += step) {
    drawAt(t);
    onProgress?.({
      label: 'Rendering video',
      percent: Math.min(99, Math.round((t / totalSec) * 100)),
    });
    await new Promise((r) => setTimeout(r, 1000 / fps));
  }
  recorder.stop();
  return donePromise;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function synthesizeAudioBlob(
  run: PipelineRun,
  config: StudioConfig,
  onProgress?: (p: AssetDownloadProgress) => void
): Promise<{ blob: Blob; ext: string }> {
  const meta = extractRunTextAssets(run, config);
  const spokenText = meta.scriptText.trim() || meta.hook.trim() || meta.title;
  onProgress?.({ label: 'Synthesizing voiceover audio' });
  const result = await synthesizeVoiceoverApi({
    text: spokenText.slice(0, 3500),
    tierId: 'gemini-flash-lite-tts',
    voiceName: 'Charon',
    styleDirection: `Clean studio voiceover for ${meta.engineLabel}`,
    engineId: run.engineId,
  });
  const ext = result.mimeType.includes('mp3') || result.mimeType.includes('mpeg') ? 'mp3' : 'wav';
  return {
    blob: base64ToBlob(result.audioBase64, result.mimeType || 'audio/wav'),
    ext,
  };
}

function populateAccompanyingFiles(zip: JSZip, run: PipelineRun, config: StudioConfig): void {
  const meta = extractRunTextAssets(run, config);
  zip.file('README-PRODUCTION-BRIEF.md', buildProductionBriefMarkdown(run, config));
  zip.file('script.txt', meta.scriptText || meta.hook);
  zip.file('poster-thumbnail.svg', buildPosterSvg(run, config));
  zip.file(
    'metadata.json',
    JSON.stringify(
      {
        id: run.id,
        engineId: run.engineId,
        topicTitle: run.topicTitle,
        sourceCommunity: run.sourceCommunity,
        topicHash: run.topicHash,
        finalScore: run.finalScore,
        reviewStatus: run.reviewStatus,
        createdAt: run.createdAt,
        artifact: run.artifact,
        agentSteps: run.agentSteps,
      },
      null,
      2
    )
  );

  if (meta.segments.length > 0 || meta.scriptText.trim()) {
    const netflix = buildShapedSubtitlesFromScript({
      scriptText: meta.scriptText,
      segments: meta.segments,
      profile: NETFLIX_EN,
    });
    const shorts = buildShapedSubtitlesFromScript({
      scriptText: meta.scriptText,
      segments: meta.segments,
      profile: SHORTS_MOBILE,
    });
    zip.file('captions.srt', buildSrtString(meta.segments, meta.scriptText));
    zip.file('captions.vtt', buildSubtitleVtt(netflix.subtitles));
    zip.file(
      'captions-9x16.ass',
      buildBroadcastAss({
        subtitles: shorts.subtitles,
        title: meta.title,
        subtitleTag: `${run.sourceCommunity} · ${meta.engineLabel}`,
        durationMs: shorts.durationMs,
        aspect: '9:16',
        accentHex: meta.accentColor,
      })
    );
  }
  if (meta.markdownContent) {
    zip.file('article.md', meta.markdownContent);
  }
  if (meta.socialPosts && meta.socialPosts.length > 0) {
    zip.file('social-posts.txt', meta.socialPosts.join('\n\n---\n\n'));
  }
  if (meta.panels.length > 0) {
    const panelsFolder = zip.folder('storyboard-panels');
    panelsFolder?.file('panels.json', JSON.stringify(meta.panels, null, 2));
    meta.panels.forEach((p) => {
      panelsFolder?.file(
        `panel-0${p.panelNumber}.svg`,
        buildComicPanelSvg(p, meta.accentColor)
      );
    });
  }
}

export async function downloadProjectAsset(
  run: PipelineRun,
  config: StudioConfig,
  mode: AssetDownloadMode,
  onProgress?: (p: AssetDownloadProgress) => void,
  options?: AssetDownloadOptions
): Promise<void> {
  const meta = extractRunTextAssets(run, config);
  const slug = slugifyFilename(meta.title);
  const aspect = options?.aspect ?? '9:16';

  if (mode === 'broadcast-mp4') {
    onProgress?.({ label: 'Rendering Broadcast MP4 (FFmpeg + ASS)' });
    const res = await renderBroadcastMp4Api({
      runId: run.id,
      wavBase64: options?.wavBase64,
      aspect,
      addMusicBed: options?.addMusicBed ?? true,
      masterAudio: true,
    });
    triggerBlobDownload(res.blob, `zerorun-${slug}-${aspect.replace(':', 'x')}.mp4`);
    return;
  }

  if (mode === 'broadcast-zip') {
    onProgress?.({ label: 'Building Native Broadcast ZIP' });
    const blob = await exportBroadcastZipApi({
      runId: run.id,
      wavBase64: options?.wavBase64,
      aspect,
    });
    triggerBlobDownload(blob, `zerorun-${slug}-broadcast-pack.zip`);
    return;
  }

  if (mode === 'script-only') {
    const isMd = run.artifact.kind === 'seo-directory';
    const blob = new Blob([meta.scriptText || meta.hook], {
      type: isMd ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    triggerBlobDownload(blob, `zerorun-${slug}-script.${isMd ? 'md' : 'txt'}`);
    return;
  }

  if (mode === 'captions-srt') {
    if (meta.segments.length === 0 && !meta.scriptText.trim()) {
      throw new Error('No timed captions available for this project.');
    }
    const blob = new Blob([buildSrtString(meta.segments, meta.scriptText)], {
      type: 'text/plain;charset=utf-8',
    });
    triggerBlobDownload(blob, `zerorun-${slug}-netflix.srt`);
    return;
  }

  if (mode === 'captions-ass') {
    if (meta.segments.length === 0 && !meta.scriptText.trim()) {
      throw new Error('No timed captions available for this project.');
    }
    const shaped = buildShapedSubtitlesFromScript({
      scriptText: meta.scriptText,
      segments: meta.segments,
      profile: aspect === '9:16' ? SHORTS_MOBILE : NETFLIX_EN,
    });
    const ass = buildBroadcastAss({
      subtitles: shaped.subtitles,
      title: meta.title,
      subtitleTag: `${run.sourceCommunity} · ${meta.engineLabel}`,
      durationMs: shaped.durationMs,
      aspect,
      accentHex: meta.accentColor,
    });
    const blob = new Blob([ass], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `zerorun-${slug}-${aspect.replace(':', 'x')}.ass`);
    return;
  }

  if (mode === 'poster-svg') {
    const blob = new Blob([buildPosterSvg(run, config)], {
      type: 'image/svg+xml;charset=utf-8',
    });
    triggerBlobDownload(blob, `zerorun-${slug}-poster.svg`);
    return;
  }

  if (mode === 'video-only') {
    if (!isVideoCapableRun(run)) {
      throw new Error('This project is a text/SEO asset rather than a video project.');
    }
    const videoBlob = await renderOffscreenVideoBlob(run, config, onProgress);
    triggerBlobDownload(videoBlob, `zerorun-${slug}-video.webm`);
    return;
  }

  if (mode === 'audio-only') {
    const { blob, ext } = await synthesizeAudioBlob(run, config, onProgress);
    triggerBlobDownload(blob, `zerorun-${slug}-voiceover.${ext}`);
    return;
  }

  if (mode === 'accompanying-zip') {
    onProgress?.({ label: 'Packing accompanying assets' });
    const zip = new JSZip();
    populateAccompanyingFiles(zip, run, config);
    const out = await zip.generateAsync({ type: 'blob' });
    triggerBlobDownload(out, `zerorun-${slug}-assets.zip`);
    return;
  }

  // Full production package (.zip) — includes accompanying assets + video + audio (gracefully falls back if audio/video unavailable)
  const zip = new JSZip();
  populateAccompanyingFiles(zip, run, config);

  if (isVideoCapableRun(run)) {
    try {
      const videoBlob = await renderOffscreenVideoBlob(run, config, (p) =>
        onProgress?.({ label: 'Rendering video for package', percent: p.percent })
      );
      zip.file(`video/zerorun-${slug}.webm`, videoBlob);
    } catch (err) {
      zip.file(
        'video/VIDEO-RENDER-NOTE.txt',
        `Offscreen video render skipped: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    try {
      const { blob, ext } = await synthesizeAudioBlob(run, config, () =>
        onProgress?.({ label: 'Synthesizing voiceover for package' })
      );
      zip.file(`audio/zerorun-${slug}-voiceover.${ext}`, blob);
    } catch (err) {
      zip.file(
        'audio/VOICEOVER-NOTE.txt',
        `Studio TTS voiceover was not attached (${err instanceof Error ? err.message : 'unavailable'}). Use script.txt with edge-tts or Voiceover Studio.`
      );
    }
  }

  onProgress?.({ label: 'Zipping full production package' });
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `zerorun-${slug}-full-package.zip`);
}
