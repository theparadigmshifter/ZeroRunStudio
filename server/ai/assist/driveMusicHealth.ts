import path from 'path';
import { ThinkingLevel, Type } from '@google/genai';
import type {
  RoadmapItem,
  StudioAiDeepScanResult,
  StudioHealthReport,
} from '../../../src/types.ts';
import { appendAiUsageEntry, clearModelQuotaLock } from '../../stateStore.ts';
import {
  assertDailyAiBudget,
  estimatePaidEquivalentUsd,
  FALLBACK_MODEL,
  formatGeminiError,
  getGeminiClient,
  isDailyQuotaError,
  isHighDemandError,
  isPaidFallbackEnabled,
  isTransientError,
  markModelDailyQuotaExhausted,
  markModelHighDemand,
  MODEL_NAME,
  PAID_FALLBACK_MODEL,
  stripJsonFence,
} from '../client.ts';

export interface DriveTriageInputDoc {
  id: string;
  name: string;
  relativePath: string;
  modifiedTime?: string;
  excerpt: string;
}

export async function triageDriveDocuments(params: {
  folderLabel: string;
  docs: DriveTriageInputDoc[];
}): Promise<import('../../../src/types.ts').DriveTriageResult> {
  const safeDocs = params.docs
    .filter((d) => d && typeof d.name === 'string' && d.excerpt.trim().length > 0)
    .slice(0, 18)
    .map((d) => ({
      id: String(d.id).slice(0, 128),
      name: d.name.trim().slice(0, 140),
      relativePath: d.relativePath.trim().slice(0, 260),
      modifiedTime: d.modifiedTime ? String(d.modifiedTime).slice(0, 32) : '',
      excerpt: d.excerpt.trim().slice(0, 2800),
    }));

  if (safeDocs.length === 0) {
    throw new Error('Select at least one readable Drive document with text content to triage.');
  }

  const systemInstruction = `You are a sharp technical product strategist and studio producer reviewing a founder's archived project notes and markdown docs from Google Drive.
The founder operates ZeroRun Studio ("MVP Content" automated multi-engine content studio) plus two active client revenue businesses:
1. "Paradigm Shifter DnB" (engineId: "paradigm-shifter-dnb") — Drum & Bass artist brand focused on Spotify streams, TikTok traffic, direct Bandcamp sales, and sync/music placement.
2. "Sonic Architects" (engineId: "sonic-architects") — Audio plugins and music production software company, flagship plugin "Vibe Selectha" (real-time CRT DnB studio companion & VST3/AU plugin).

Review all provided document excerpts carefully. Extract the highest-leverage ideas, unfinished specs, product improvements, and revenue opportunities.
Classify each idea into one of five buckets:
- "attack_next": Highest leverage immediate priority to execute next
- "integrate_zerorun": Strong feature, workflow, or content idea to integrate into ZeroRun Studio (MVP Content)
- "paradigm_shifter": Music promotion, release, Spotify, TikTok, Bandcamp, or sync idea for Paradigm Shifter DnB
- "sonic_architects": Audio plugin, DSP, UX, or launch idea for Sonic Architects / Vibe Selectha
- "park": Interesting background note or lower-priority idea to park for later

Use concrete titles grounded directly in the provided documents—never hallucinate documents that were not supplied. Return strict JSON matching the schema.`;

  const docsBlock = safeDocs
    .map(
      (d, idx) =>
        `[DOC ${idx + 1}] ${d.relativePath} (${d.modifiedTime || 'date unknown'})\n---\n${d.excerpt}\n---`
    )
    .join('\n\n');

  const prompt = `Folder audited: ${params.folderLabel}\nTotal selected docs: ${safeDocs.length}\n\n${docsBlock}\n\nProduce an executiveSummary (2-3 plain sentences on what to attack first) and 5 to 12 concrete, deduplicated triaged ideas referencing the exact sourceFile and sourcePath.`;

  const attempts: Array<{ model: string; paid: boolean }> = [
    { model: MODEL_NAME, paid: false },
    { model: FALLBACK_MODEL, paid: false },
    { model: PAID_FALLBACK_MODEL, paid: true },
  ];

  const VALID_PHASES = new Set<RoadmapItem['phase']>([
    'Phase 0 · Top Priority · Video Instead of Slides',
    'Phase 1 · Core $0 Engines',
    'Phase 2 · Revenue Retrieval',
    'Phase 3 · Funds Management',
    'Phase 4 · Colab & Writers Room',
    'Phase 5 · Cinema Craft & Exit Plan',
    'Phase 6 · Automated Investment Engine',
  ]);

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const start = Date.now();
      const ai = getGeminiClient(attempt.paid);
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              ideas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    sourceFile: { type: Type.STRING },
                    sourcePath: { type: Type.STRING },
                    bucket: {
                      type: Type.STRING,
                      enum: [
                        'attack_next',
                        'integrate_zerorun',
                        'paradigm_shifter',
                        'sonic_architects',
                        'park',
                      ],
                    },
                    priority: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
                    effort: { type: Type.STRING, enum: ['quick_win', 'sprint', 'deep_build'] },
                    recommendedPhase: { type: Type.STRING },
                    recommendedEngineId: { type: Type.STRING },
                    nextAction: { type: Type.STRING },
                  },
                  required: [
                    'title',
                    'summary',
                    'sourceFile',
                    'sourcePath',
                    'bucket',
                    'priority',
                    'effort',
                    'nextAction',
                  ],
                },
              },
            },
            required: ['executiveSummary', 'ideas'],
          },
        },
      });

      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Drive triage returned an empty response.');
      const parsed = JSON.parse(raw) as {
        executiveSummary?: string;
        ideas?: Array<Record<string, unknown>>;
      };

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        clearModelQuotaLock(attempt.model);
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: attempt.paid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attempt.paid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      const ideas = (Array.isArray(parsed.ideas) ? parsed.ideas : [])
        .slice(0, 14)
        .map((item, idx) => {
          const bucketRaw = String(item.bucket ?? 'integrate_zerorun');
          const bucket = (
            ['attack_next', 'integrate_zerorun', 'paradigm_shifter', 'sonic_architects', 'park'].includes(
              bucketRaw
            )
              ? bucketRaw
              : 'integrate_zerorun'
          ) as import('../../../src/types.ts').DriveTriageBucket;
          const phaseRaw = String(item.recommendedPhase ?? '') as RoadmapItem['phase'];
          const recommendedPhase: RoadmapItem['phase'] = VALID_PHASES.has(phaseRaw)
            ? phaseRaw
            : bucket === 'attack_next'
              ? 'Phase 1 · Core $0 Engines'
              : bucket === 'paradigm_shifter' || bucket === 'sonic_architects'
                ? 'Phase 2 · Revenue Retrieval'
                : 'Phase 4 · Colab & Writers Room';
          const engRaw =
            typeof item.recommendedEngineId === 'string' && item.recommendedEngineId.trim()
              ? item.recommendedEngineId.trim()
              : bucket === 'paradigm_shifter'
                ? 'paradigm-shifter-dnb'
                : bucket === 'sonic_architects'
                  ? 'sonic-architects'
                  : undefined;
          return {
            id: `triage-${Date.now().toString(36)}-${idx}`,
            title: String(item.title ?? 'Untitled Idea').trim().slice(0, 160),
            summary: String(item.summary ?? '').trim().slice(0, 480),
            sourceFile: String(item.sourceFile ?? safeDocs[0].name).trim().slice(0, 140),
            sourcePath: String(item.sourcePath ?? safeDocs[0].relativePath).trim().slice(0, 260),
            bucket,
            priority: (['high', 'medium', 'low'].includes(String(item.priority))
              ? String(item.priority)
              : 'medium') as 'high' | 'medium' | 'low',
            effort: (['quick_win', 'sprint', 'deep_build'].includes(String(item.effort))
              ? String(item.effort)
              : 'sprint') as 'quick_win' | 'sprint' | 'deep_build',
            recommendedPhase,
            recommendedEngineId: engRaw,
            nextAction: String(item.nextAction ?? 'Review and schedule next sprint step.').trim().slice(0, 240),
          };
        });

      return {
        executiveSummary: String(parsed.executiveSummary ?? 'Completed Drive document triage.').trim(),
        scannedCount: safeDocs.length,
        analyzedAt: new Date().toISOString(),
        model: attempt.model,
        ideas,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err)) {
        markModelHighDemand(attempt.model, err);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

// ============================================================================
// Paradigm Shifter DnB · Release Pitch & Distribution Pack Generator (Gemini)
// ============================================================================

export async function generateMusicReleasePack(
  release: import('../../../src/types.ts').MusicReleaseRecord
): Promise<import('../../../src/types.ts').MusicReleasePitchPack> {
  const systemInstruction = `You are an elite Drum & Bass artist manager, Spotify editorial pitch specialist, TikTok music strategist, and sync licensing agent working exclusively for "Paradigm Shifter DnB".
Write sharp, authentic, zero-cliché copy tailored to Drum & Bass culture (174 BPM, Liquid, Roller, Neuro, Jungle).
Rules:
- spotifyEditorialPitch MUST be under 490 characters (Spotify for Artists limit), mentioning exact BPM, subgenre, production textures, and release push without sounding robotic.
- tiktokHooks MUST contain 3 distinct 15-30s vertical video concepts (e.g. drop reveal, CRT Vibe Selectha visual capture, studio breakdown/stem isolate) designed to drive Spotify saves and Bandcamp clicks.
- bandcampDirectCopy should pitch a high-margin direct purchase (24-bit WAV + VIP / stems / early access) concisely.
- syncOneSheet should read like a pro music supervisor pitch noting one-stop clearance status, BPM, key, instrumental/stem availability, and visual scene pairings (gaming trailers, sci-fi action, motorsport, prestige thrillers).`;

  const prompt = `Generate a full distribution & placement pitch pack for this Paradigm Shifter DnB release:
Title: ${release.title}
Type: ${release.releaseType}
Subgenre: ${release.subgenre}
BPM: ${release.bpm}
Musical Key: ${release.musicalKey}
Target Release Date: ${release.releaseDate}
Distributor: ${release.distributor}
ISRC: ${release.isrc || 'Pending'}
One-Stop Sync Cleared: ${release.checklist.oneStopSyncCleared ? 'YES (100% Master & Publishing One-Stop)' : 'In clearance'}
Stems & Instrumental Ready: ${release.checklist.instrumentalAndStemsReady ? 'YES (Full stems + instrumental WAV)' : 'In prep'}
Sonic & Mood Notes: ${release.moodNotes || 'High-energy 174 BPM Drum & Bass with clean sub weight and atmospheric texture.'}`;

  const attempts: Array<{ model: string; paid: boolean }> = [
    { model: MODEL_NAME, paid: false },
    { model: FALLBACK_MODEL, paid: false },
    { model: PAID_FALLBACK_MODEL, paid: true },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const start = Date.now();
      const ai = getGeminiClient(attempt.paid);
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              spotifyEditorialPitch: { type: Type.STRING },
              spotifyMoodTags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              tiktokHooks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    angleTitle: { type: Type.STRING },
                    timestampCue: { type: Type.STRING },
                    visualDirection: { type: Type.STRING },
                    captionHook: { type: Type.STRING },
                  },
                  required: ['angleTitle', 'timestampCue', 'visualDirection', 'captionHook'],
                },
              },
              bandcampDirectCopy: { type: Type.STRING },
              syncOneSheet: { type: Type.STRING },
            },
            required: [
              'spotifyEditorialPitch',
              'spotifyMoodTags',
              'tiktokHooks',
              'bandcampDirectCopy',
              'syncOneSheet',
            ],
          },
        },
      });

      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Music release pack generation returned empty payload.');
      const parsed = JSON.parse(raw) as Partial<import('../../../src/types.ts').MusicReleasePitchPack>;

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        clearModelQuotaLock(attempt.model);
        appendAiUsageEntry({
          operation: 'engine-pipeline',
          engineId: 'paradigm-shifter-dnb',
          model: attempt.model,
          qualityTier: attempt.paid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attempt.paid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      return {
        generatedAt: new Date().toISOString(),
        spotifyEditorialPitch: String(parsed.spotifyEditorialPitch ?? '').trim().slice(0, 500),
        spotifyMoodTags: (Array.isArray(parsed.spotifyMoodTags) ? parsed.spotifyMoodTags : [])
          .map((t) => String(t).trim())
          .filter(Boolean)
          .slice(0, 8),
        tiktokHooks: (Array.isArray(parsed.tiktokHooks) ? parsed.tiktokHooks : [])
          .slice(0, 4)
          .map((h) => ({
            angleTitle: String(h.angleTitle ?? 'Drop Reveal Clip').trim(),
            timestampCue: String(h.timestampCue ?? '0:44 – 1:04 (Pre-drop switch)').trim(),
            visualDirection: String(h.visualDirection ?? '').trim(),
            captionHook: String(h.captionHook ?? '').trim(),
          })),
        bandcampDirectCopy: String(parsed.bandcampDirectCopy ?? '').trim(),
        syncOneSheet: String(parsed.syncOneSheet ?? '').trim(),
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err)) {
        markModelHighDemand(attempt.model, err);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

export async function runStudioHealthAiScan(
  report: StudioHealthReport
): Promise<StudioAiDeepScanResult> {
  assertDailyAiBudget();
  const compactTelemetry = {
    overallStatus: report.overallStatus,
    markdownFiles: report.markdownFiles.items.slice(0, 6).map((m) => ({
      path: m.path,
      lines: m.lines,
      kb: Math.round(m.bytes / 1024),
    })),
    unreferencedPublicAssets: report.publicArtifacts.unreferencedCount,
    reclaimableAssetKb: Math.round(report.publicArtifacts.reclaimableBytes / 1024),
    tokenEfficiency: report.tokenEfficiency,
    runtimeState: {
      runsCount: report.runtimeState.runsCount,
      oversizedRunTracesCount: report.runtimeState.oversizedRunTracesCount,
      stateFileKb: Math.round(report.runtimeState.stateFileBytes / 1024),
      enginesCount: report.runtimeState.enginesCount,
      roadmapCount: report.runtimeState.roadmapCount,
    },
  };

  const schema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      topFixes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            impact: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
            action: { type: Type.STRING },
          },
          required: ['title', 'impact', 'action'],
        },
      },
    },
    required: ['summary', 'topFixes'],
  };

  const prompt = `Audit this compact ZeroRun Studio health snapshot and return 3 to 4 crisp, high-leverage engineering fixes for responsiveness, lean token usage, and workspace hygiene:\n${JSON.stringify(compactTelemetry)}`;

  const attempts = [
    { model: MODEL_NAME, paid: false },
    { model: FALLBACK_MODEL, paid: false },
    ...(isPaidFallbackEnabled() ? [{ model: PAID_FALLBACK_MODEL, paid: true }] : []),
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    const start = Date.now();
    try {
      const ai = getGeminiClient(attempt.paid);
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a pragmatic staff performance engineer. Be direct, concrete, and concise (under 220 words total).',
          responseMimeType: 'application/json',
          responseSchema: schema,
          maxOutputTokens: 700,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const text = response.text?.trim();
      if (!text) throw new Error('Empty AI Deep Scan response.');
      const parsed = JSON.parse(text) as {
        summary?: string;
        topFixes?: Array<{ title?: string; impact?: string; action?: string }>;
      };
      const latencyMs = Date.now() - start;
      const usage = response.usageMetadata;
      const inputTokens = usage?.promptTokenCount ?? Math.ceil(prompt.length / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(text.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        appendAiUsageEntry({
          operation: 'workflow-run',
          model: attempt.model,
          qualityTier: 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attempt.paid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal
      }

      return {
        scannedAt: new Date().toISOString(),
        model: attempt.model,
        summary: String(parsed.summary ?? 'Studio diagnostic scan completed.').trim().slice(0, 400),
        topFixes: (Array.isArray(parsed.topFixes) ? parsed.topFixes : [])
          .slice(0, 5)
          .map((f) => ({
            title: String(f.title ?? 'Optimization').trim().slice(0, 120),
            impact:
              f.impact === 'high' || f.impact === 'medium' || f.impact === 'low'
                ? f.impact
                : 'medium',
            action: String(f.action ?? '').trim().slice(0, 260),
          })),
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        continue;
      }
      if (isHighDemandError(err)) {
        markModelHighDemand(attempt.model, err);
        continue;
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}
