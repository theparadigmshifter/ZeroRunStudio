import fs from 'fs';
import path from 'path';
import { Type } from '@google/genai';
import type {
  RoadmapItem,
} from '../../../src/types.ts';
import {
  appendAiUsageEntry,
  clearModelQuotaLock,
  DEFAULT_AI_BUDGET,
  getTodayAiUsageSummary,
  loadStudioState,
} from '../../stateStore.ts';
import {
  assertDailyAiBudget,
  estimatePaidEquivalentUsd,
  FALLBACK_MODEL,
  formatGeminiError,
  getGeminiClient,
  isDailyQuotaError,
  isFreeTierStrictMode,
  isHighDemandError,
  isPaidFallbackEnabled,
  isTransientError,
  markModelDailyQuotaExhausted,
  markModelHighDemand,
  MODEL_NAME,
  PAID_FALLBACK_MODEL,
  prioritizeAvailableAttempts,
  sleep,
  stripJsonFence,
} from '../client.ts';

function collectStudioWorkspaceSnapshot(): string {
  const root = process.cwd();
  const safeList = (relDir: string): string[] => {
    try {
      const abs = path.join(root, relDir);
      if (!fs.existsSync(abs)) return [];
      return fs.readdirSync(abs).slice(0, 40);
    } catch {
      return [];
    }
  };
  let deps: string[] = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    deps = Object.keys(pkg.dependencies ?? {});
  } catch {
    deps = [];
  }

  const state = loadStudioState();
  const activeRuns = state.runs.filter((r) => !r.trashedAt);
  const approvedRuns = activeRuns.filter(
    (r) => r.reviewStatus === 'approved' || r.reviewStatus === 'locked'
  );
  const connectedGates = (state.socialGates ?? []).filter((g) => g.connected);
  const todayUsage = getTodayAiUsageSummary();
  const firebaseConfigured = fs.existsSync(path.join(root, 'firebase-applet-config.json'));

  return [
    `Components (${safeList('src/components').length}): ${safeList('src/components').join(', ')}`,
    `Client Libs: ${safeList('src/lib').join(', ')}`,
    `NarrateCue Shared Media Libs (src/lib/narratecue): ${safeList('src/lib/narratecue').join(', ')}`,
    `Server Modules: ${safeList('server').join(', ')}`,
    `NarrateCue Server Broadcast Modules (server/narratecue): ${safeList('server/narratecue').join(', ')}`,
    `Live Broadcast Media Endpoints: POST /api/audio/qc (peak/RMS/LUFS + clipping/clicks/dropouts/quiet), POST /api/audio/master (trimSilence + atempo stretch + 80Hz HPF/EQ/de-esser/compressor + sidechain-ducked ambient music bed + two-pass -14 LUFS loudnorm), POST /api/runs/:id/export-zip (native zlib PKZIP with Netflix/Shorts SRT, VTT, ASS, script, JSON, WAV), POST /api/runs/:id/render-mp4 (real local FFmpeg H.264/AAC MP4 with burned-in libass ASS captions in 9:16 & 16:9).`,
    `Workflows: ${safeList('.github/workflows').join(', ') || 'none'}`,
    `Dependencies: ${deps.join(', ')}`,
    `Firebase Configured: ${firebaseConfigured}`,
    `Live Studio Metrics: ${activeRuns.length} active runs (${approvedRuns.length} approved/locked), ${connectedGates.length} connected social gates, ${(state.config.hiredAgents ?? []).length} hired crew, ${(state.config.customEngines ?? []).length} custom engines, today AI usage ${todayUsage.tokensToday}/${state.config.aiBudget?.dailyTokenLimit ?? DEFAULT_AI_BUDGET.dailyTokenLimit} tokens.`,
  ].join('\n');
}

export async function checkRoadmapItemStatus(params: {
  item: RoadmapItem;
}): Promise<{
  progressPercent: number;
  statusSummary: string;
  statusCompleted: string[];
  statusRemaining: string[];
  statusNextAction: string;
  estimatedDuration: string;
  estimatedTokens: number;
  statusCheckedAt: string;
  modelUsed: string;
  latencyMs: number;
}> {
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const start = Date.now();
  const { item } = params;
  const workspaceSnapshot = collectStudioWorkspaceSnapshot();

  const systemInstruction = `You are the Technical Producer & Engineering Lead for ZeroRun Studio.
Audit an IN-PROGRESS roadmap milestone against the REAL live workspace inventory and studio metrics provided.
Rules:
- Be 100% honest and grounded in what files, libraries, and live features actually exist right now. Never claim something is built if it is not present in the snapshot.
- Calculate a realistic integer progressPercent between 5 and 95 (or 100 only if every part of the milestone is completely live).
- Keep statusSummary crisp and plain-language (1-2 sentences).
- Provide 2-4 concise statusCompleted items (what is already live) and 1-4 concise statusRemaining items (what is still needed to finish).
- Provide a concrete 1-sentence statusNextAction, plus realistic remaining estimatedDuration (e.g. "2–3 hrs", "1–2 days") and estimatedTokens integer (realistic AI build/dev token estimate between 5000 and 250000).`;

  const prompt = [
    `Roadmap Milestone:`,
    `- ID: ${item.id}`,
    `- Phase: ${item.phase}`,
    `- Title: ${item.title}`,
    `- Detail: ${item.detail}`,
    `- Stack / Rail: ${item.railOrStack}`,
    `- Current Status: ${item.status}`,
    `- Prior Progress Estimate: ${typeof item.progressPercent === 'number' ? `${item.progressPercent}%` : 'unset'}`,
    `- Prior Duration Estimate: ${item.estimatedDuration || 'unset'}`,
    `- Prior Token Estimate: ${typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 'unset'}`,
    `- Delegated Agents: ${item.assignedAgents && item.assignedAgents.length > 0 ? item.assignedAgents.join(', ') : 'Solo / Unassigned'}`,
    `- Turnaround Speed Mode: ${item.turnaroundMode ?? 'standard'}`,
    ``,
    `Live ZeroRun Studio Workspace Snapshot:`,
    workspaceSnapshot,
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      progressPercent: {
        type: Type.INTEGER,
        description: 'Grounded completion percentage from 0 to 100.',
      },
      statusSummary: {
        type: Type.STRING,
        description: '1-2 sentence plain-language update on current milestone progress.',
      },
      statusCompleted: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2-4 short items already implemented and live.',
      },
      statusRemaining: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '1-4 short remaining steps needed to reach 100%.',
      },
      statusNextAction: {
        type: Type.STRING,
        description: 'Single concrete next engineering step.',
      },
      estimatedDuration: {
        type: Type.STRING,
        description: 'Remaining estimated duration (e.g., "2–3 hrs", "1 day").',
      },
      estimatedTokens: {
        type: Type.INTEGER,
        description: 'Estimated remaining AI tokens required (integer 0 to 500000).',
      },
    },
    required: [
      'progressPercent',
      'statusSummary',
      'statusCompleted',
      'statusRemaining',
      'statusNextAction',
      'estimatedDuration',
      'estimatedTokens',
    ],
  };

  const strictFree = isFreeTierStrictMode();
  const paidFallback = isPaidFallbackEnabled();
  const attempts: Array<{ model: string; delayMs: number; isPaidFailover?: boolean }> =
    prioritizeAvailableAttempts(
      strictFree
        ? paidFallback
          ? [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 700 },
              { model: MODEL_NAME, delayMs: 250, isPaidFailover: true },
              { model: PAID_FALLBACK_MODEL, delayMs: 250, isPaidFailover: true },
            ]
          : [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 1400 },
              { model: FALLBACK_MODEL, delayMs: 2800 },
            ]
        : [
            { model: FALLBACK_MODEL, delayMs: 0 },
            { model: MODEL_NAME, delayMs: 400 },
            { model: PAID_FALLBACK_MODEL, delayMs: 350, isPaidFailover: true },
          ]
    );
  const exhaustedInCall = new Set<string>();

  let lastError: unknown;
  let lastHighDemandError: unknown;
  for (const attempt of attempts) {
    if (exhaustedInCall.has(attempt.model)) continue;
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const attemptUsesPaid =
        !strictFree || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Status check returned empty payload.');
      const parsed = JSON.parse(raw) as {
        progressPercent?: number;
        statusSummary?: string;
        statusCompleted?: string[];
        statusRemaining?: string[];
        statusNextAction?: string;
        estimatedDuration?: string;
        estimatedTokens?: number;
      };
      try {
        clearModelQuotaLock(attempt.model);
      } catch {
        // Non-fatal
      }

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: attemptUsesPaid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attemptUsesPaid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal usage logging
      }

      const pct = Math.max(
        0,
        Math.min(100, Math.round(Number(parsed.progressPercent ?? item.progressPercent ?? 40)))
      );
      const tokens = Math.max(
        0,
        Math.min(5000000, Math.round(Number(parsed.estimatedTokens ?? item.estimatedTokens ?? 35000)))
      );

      return {
        progressPercent: pct,
        statusSummary: (parsed.statusSummary ?? 'Active work in progress.').trim().slice(0, 480),
        statusCompleted: (Array.isArray(parsed.statusCompleted) ? parsed.statusCompleted : [])
          .map((s) => String(s).trim().slice(0, 180))
          .filter(Boolean)
          .slice(0, 5),
        statusRemaining: (Array.isArray(parsed.statusRemaining) ? parsed.statusRemaining : [])
          .map((s) => String(s).trim().slice(0, 180))
          .filter(Boolean)
          .slice(0, 5),
        statusNextAction: (parsed.statusNextAction ?? '').trim().slice(0, 220),
        estimatedDuration: (parsed.estimatedDuration ?? item.estimatedDuration ?? '2–4 hrs')
          .trim()
          .slice(0, 38),
        estimatedTokens: tokens,
        statusCheckedAt: new Date().toISOString(),
        modelUsed: attempt.model,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        exhaustedInCall.add(attempt.model);
        continue;
      }
      if (isHighDemandError(err)) {
        lastHighDemandError = err;
        markModelHighDemand(attempt.model, err);
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastHighDemandError ?? lastError);
}

export async function checkRoadmapItemsStatusBatch(params: {
  items: RoadmapItem[];
}): Promise<{
  reports: Array<{
    id: string;
    progressPercent: number;
    statusSummary: string;
    statusCompleted: string[];
    statusRemaining: string[];
    statusNextAction: string;
    estimatedDuration: string;
    estimatedTokens: number;
    statusCheckedAt: string;
  }>;
  modelUsed: string;
  latencyMs: number;
}> {
  if (params.items.length === 0) {
    return { reports: [], modelUsed: FALLBACK_MODEL, latencyMs: 0 };
  }
  assertDailyAiBudget();
  const ai = getGeminiClient();
  const start = Date.now();
  const workspaceSnapshot = collectStudioWorkspaceSnapshot();

  const systemInstruction = `You are the Technical Producer & Engineering Lead for ZeroRun Studio.
Audit a batch of ACTIVE roadmap milestones against the REAL live workspace inventory and studio metrics provided.
Rules:
- Return one entry in "reports" for EVERY milestone ID listed in the prompt (exact same "id").
- Be 100% honest and grounded in what files, libraries, and live features actually exist right now. Never claim something is built if it is not present in the snapshot.
- Calculate a realistic integer progressPercent between 5 and 95 (or 100 only if every part is completely live).
- Keep statusSummary crisp and plain-language (1-2 sentences).
- Provide 2-3 concise statusCompleted items and 1-3 concise statusRemaining items per milestone.
- Provide a concrete 1-sentence statusNextAction, plus realistic remaining estimatedDuration (e.g. "2–3 hrs", "1–2 days") and estimatedTokens integer (5000 to 250000).`;

  const milestonesList = params.items
    .map(
      (item, idx) =>
        `${idx + 1}. [ID: ${item.id}] (${item.status}) ${item.title}\n   Phase: ${item.phase}\n   Detail: ${item.detail}\n   Stack: ${item.railOrStack}\n   Prior: ${typeof item.progressPercent === 'number' ? `${item.progressPercent}%` : 'unset'} | ${item.estimatedDuration || 'unset'} | ${typeof item.estimatedTokens === 'number' ? item.estimatedTokens : 'unset'} tokens`
    )
    .join('\n');

  const prompt = [
    `Active Roadmap Milestones to Audit (${params.items.length}):`,
    milestonesList,
    ``,
    `Live ZeroRun Studio Workspace Snapshot:`,
    workspaceSnapshot,
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reports: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            progressPercent: { type: Type.INTEGER },
            statusSummary: { type: Type.STRING },
            statusCompleted: { type: Type.ARRAY, items: { type: Type.STRING } },
            statusRemaining: { type: Type.ARRAY, items: { type: Type.STRING } },
            statusNextAction: { type: Type.STRING },
            estimatedDuration: { type: Type.STRING },
            estimatedTokens: { type: Type.INTEGER },
          },
          required: [
            'id',
            'progressPercent',
            'statusSummary',
            'statusCompleted',
            'statusRemaining',
            'statusNextAction',
            'estimatedDuration',
            'estimatedTokens',
          ],
        },
      },
    },
    required: ['reports'],
  };

  const strictFree = isFreeTierStrictMode();
  const paidFallback = isPaidFallbackEnabled();
  const attempts: Array<{ model: string; delayMs: number; isPaidFailover?: boolean }> =
    prioritizeAvailableAttempts(
      strictFree
        ? paidFallback
          ? [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 700 },
              { model: MODEL_NAME, delayMs: 250, isPaidFailover: true },
              { model: PAID_FALLBACK_MODEL, delayMs: 250, isPaidFailover: true },
            ]
          : [
              { model: FALLBACK_MODEL, delayMs: 0 },
              { model: FALLBACK_MODEL, delayMs: 1400 },
              { model: FALLBACK_MODEL, delayMs: 2800 },
            ]
        : [
            { model: FALLBACK_MODEL, delayMs: 0 },
            { model: MODEL_NAME, delayMs: 400 },
            { model: PAID_FALLBACK_MODEL, delayMs: 350, isPaidFailover: true },
          ]
    );
  const exhaustedInCall = new Set<string>();

  let lastError: unknown;
  let lastHighDemandError: unknown;
  for (const attempt of attempts) {
    if (exhaustedInCall.has(attempt.model)) continue;
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const attemptUsesPaid =
        !strictFree || Boolean(attempt.isPaidFailover) || attempt.model === PAID_FALLBACK_MODEL;
      const attemptClient = attemptUsesPaid ? getGeminiClient(true) : ai;
      const response = await attemptClient.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: responseSchema as never,
        },
      });
      const latencyMs = Date.now() - start;
      const raw = stripJsonFence(response.text ?? '');
      if (!raw) throw new Error('Batch status audit returned empty payload.');
      const parsed = JSON.parse(raw) as {
        reports?: Array<{
          id?: string;
          progressPercent?: number;
          statusSummary?: string;
          statusCompleted?: string[];
          statusRemaining?: string[];
          statusNextAction?: string;
          estimatedDuration?: string;
          estimatedTokens?: number;
        }>;
      };
      try {
        clearModelQuotaLock(attempt.model);
      } catch {
        // Non-fatal
      }

      const usage = response.usageMetadata;
      const inputTokens =
        usage?.promptTokenCount ?? Math.ceil((systemInstruction.length + prompt.length) / 4);
      const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(raw.length / 4);
      const paidEquiv = estimatePaidEquivalentUsd(inputTokens, outputTokens, attempt.model);
      try {
        appendAiUsageEntry({
          operation: 'search-ideas',
          model: attempt.model,
          qualityTier: attemptUsesPaid ? 'standard' : 'draft',
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokenCount ?? inputTokens + outputTokens,
          latencyMs,
          actualCostUsd: attemptUsesPaid ? paidEquiv : 0,
          estimatedPaidEquivalentUsd: paidEquiv,
          status: 'ok',
        });
      } catch {
        // Non-fatal usage logging
      }

      const checkedAt = new Date().toISOString();
      const byId = new Map(params.items.map((it) => [it.id, it]));
      const reports = (Array.isArray(parsed.reports) ? parsed.reports : [])
        .filter((r) => typeof r?.id === 'string' && byId.has(r.id))
        .map((r) => {
          const orig = byId.get(r.id!)!;
          return {
            id: orig.id,
            progressPercent: Math.max(
              0,
              Math.min(100, Math.round(Number(r.progressPercent ?? orig.progressPercent ?? 40)))
            ),
            statusSummary: (r.statusSummary ?? 'Active work in progress.').trim().slice(0, 480),
            statusCompleted: (Array.isArray(r.statusCompleted) ? r.statusCompleted : [])
              .map((s) => String(s).trim().slice(0, 180))
              .filter(Boolean)
              .slice(0, 5),
            statusRemaining: (Array.isArray(r.statusRemaining) ? r.statusRemaining : [])
              .map((s) => String(s).trim().slice(0, 180))
              .filter(Boolean)
              .slice(0, 5),
            statusNextAction: (r.statusNextAction ?? '').trim().slice(0, 220),
            estimatedDuration: (r.estimatedDuration ?? orig.estimatedDuration ?? '2–4 hrs')
              .trim()
              .slice(0, 38),
            estimatedTokens: Math.max(
              0,
              Math.min(5000000, Math.round(Number(r.estimatedTokens ?? orig.estimatedTokens ?? 35000)))
            ),
            statusCheckedAt: checkedAt,
          };
        });

      return { reports, modelUsed: attempt.model, latencyMs };
    } catch (err) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        markModelDailyQuotaExhausted(attempt.model, err);
        exhaustedInCall.add(attempt.model);
        continue;
      }
      if (isHighDemandError(err)) {
        lastHighDemandError = err;
        markModelHighDemand(attempt.model, err);
      }
      if (!isTransientError(err)) throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastHighDemandError ?? lastError);
}

// ============================================================================
// Google Drive Recursive Project Audit & Idea Triage (Gemini)
// ============================================================================
