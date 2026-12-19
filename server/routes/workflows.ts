import { Router } from 'express';
import type {
  CampaignReferenceInput,
  EngineId,
  QualityTier,
  TrendCandidate,
} from '../../src/types.ts';
import { evaluatePreDeliveryReport } from '../../src/lib/deliveryValidation.ts';
import { executeEnginePipeline } from '../geminiAgents.ts';
import { enqueuePublishJob, type PublishJob } from '../queue/publishQueue.ts';
import { computeSocialConnectionSummary } from '../socialGates.ts';
import {
  countRunsToday,
  loadStudioState,
  recordPipelineRun,
} from '../stateStore.ts';
import { fetchHackerNewsTrends, fetchRedditTrends } from '../trendsProxy.ts';

export function createWorkflowsRouter(): Router {
  const router = Router();

  // Live Multi-Agent Pipeline Runner
  router.post('/api/agents/run', async (req, res) => {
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
  router.post('/api/engines/run-stream', async (req, res) => {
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
  router.post('/api/workflow/run', async (req, res) => {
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

      let publishJob: PublishJob | undefined;
      if (directorApproved && socialSummary.isEffectivelyActive) {
        const preDelivery = evaluatePreDeliveryReport({
          run,
          config: updatedState.config,
          socialGates: updatedState.socialGates,
          history: updatedState.history,
          requireConnectedGate: true,
        });
        const gates = updatedState.socialGates ?? [];
        const preferredGate =
          gates.find((g) => g.id === 'uploadPost' && g.connected) ??
          gates.find((g) => g.connected);
        if (preDelivery.canPublish && preferredGate) {
          const enqueued = await enqueuePublishJob({
            runId: run.id,
            gateId: preferredGate.id,
          });
          publishJob = enqueued.job;
        }
      }

      sendEvent({
        type: 'complete',
        progress: 100,
        step: directorApproved
          ? publishJob
            ? `Workflow Complete · Approved & Enqueued (${publishJob.gateId} · ${publishJob.id})`
            : 'Workflow Complete · Creative Director Auto-Approved (Draft-Only · No Channels Connected)'
          : 'Workflow Complete · Creative Director Held Output for Manual Review',
        run,
        publishJob,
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

  return router;
}
