import { Router } from 'express';
import type { SocialGateId } from '../../src/types.ts';
import { evaluatePreDeliveryReport } from '../../src/lib/deliveryValidation.ts';
import type { MediaAspect } from '../media/mediaVault.ts';
import {
  cancelPublishJob,
  enqueuePublishJob,
  loadPublishQueue,
  processDuePublishJobs,
  processPublishJob,
  type ProcessPublishDeps,
} from '../queue/publishQueue.ts';
import {
  checkUploadPostJobStatus,
  connectAndVerifySocialGate,
  disconnectSocialGate,
  dispatchRunToGate,
  getPublicSocialGates,
  getUploadPostQuotaSummary,
} from '../socialGates.ts';
import { loadStudioState } from '../stateStore.ts';

function buildQueueDeps(): ProcessPublishDeps {
  return {
    loadContext: (runId: string) => {
      const state = loadStudioState();
      return {
        run: state.runs.find((r) => r.id === runId),
        config: state.config,
        socialGates: state.socialGates ?? [],
        history: state.history,
      };
    },
    dispatch: (job, run) =>
      dispatchRunToGate(job.gateId, run, {
        platforms: job.platforms,
        aspect: job.aspect,
        idempotencyKey: job.idempotencyKey,
        scheduledDate: job.scheduledFor,
      }),
  };
}

export function createSocialGatesRouter(): Router {
  const router = Router();

  // Social & Creator CMS Connection Gates
  router.get('/api/social-gates', (_req, res) => {
    res.json({
      gates: getPublicSocialGates(),
      uploadPostQuota: getUploadPostQuotaSummary(),
    });
  });

  router.post('/api/social-gates/:id/connect', async (req, res) => {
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

  router.delete('/api/social-gates/:id', (req, res) => {
    const id = req.params.id as SocialGateId;
    disconnectSocialGate(id);
    const updatedState = loadStudioState();
    res.json(updatedState);
  });

  router.get('/api/social-gates/uploadPost/status/:requestId', async (req, res) => {
    try {
      const status = await checkUploadPostJobStatus(req.params.requestId);
      res.json(status);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to query Upload-Post status.';
      res.status(400).json({ error: message });
    }
  });

  router.post('/api/social-gates/:id/dispatch', async (req, res) => {
    try {
      const id = req.params.id as SocialGateId;
      const { runId, platforms, aspect, scheduledDate } = (req.body ?? {}) as {
        runId?: string;
        platforms?: string[];
        aspect?: MediaAspect;
        scheduledDate?: string;
      };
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
      const result = await dispatchRunToGate(id, run, {
        platforms,
        aspect,
        scheduledDate,
      });
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Dispatch failed.';
      res.status(400).json({ error: message });
    }
  });

  // Durable Publish Queue Endpoints
  router.get('/api/publish-queue', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      jobs: loadPublishQueue(),
      uploadPostQuota: getUploadPostQuotaSummary(),
    });
  });

  router.post('/api/publish-queue/enqueue', async (req, res) => {
    try {
      const { runId, gateId, platforms, aspect, scheduledFor, dispatchNow } = (req.body ?? {}) as {
        runId?: string;
        gateId?: SocialGateId;
        platforms?: string[];
        aspect?: MediaAspect;
        scheduledFor?: string;
        dispatchNow?: boolean;
      };
      const state = loadStudioState();
      const run = state.runs.find((r) => r.id === runId) ?? state.runs[0];
      if (!run) {
        res.status(404).json({ error: 'Pipeline run not found.' });
        return;
      }
      const gates = state.socialGates ?? [];
      const resolvedGateId: SocialGateId | undefined =
        gateId ??
        gates.find((g) => g.id === 'uploadPost' && g.connected)?.id ??
        gates.find((g) => g.connected)?.id;
      if (!resolvedGateId) {
        res.status(400).json({ error: 'No connected publishing gate found to enqueue.' });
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
          error: `Pre-Delivery Gate blocked enqueue: ${blockingReasons}.`,
          report,
        });
        return;
      }

      const { job, deduplicated } = await enqueuePublishJob({
        runId: run.id,
        gateId: resolvedGateId,
        platforms,
        aspect,
        scheduledFor,
      });

      const finalJob =
        dispatchNow && job.status === 'queued'
          ? (await processPublishJob(job.id, buildQueueDeps())) ?? job
          : job;

      res.json({
        job: finalJob,
        deduplicated,
        uploadPostQuota: getUploadPostQuotaSummary(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to enqueue publish job.';
      res.status(400).json({ error: message });
    }
  });

  router.post('/api/publish-queue/process', async (_req, res) => {
    try {
      const processed = await processDuePublishJobs(buildQueueDeps());
      res.json({
        processed,
        jobs: loadPublishQueue(),
        uploadPostQuota: getUploadPostQuotaSummary(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to process publish queue.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/api/publish-queue/:jobId/cancel', async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Canceled by operator';
    const job = await cancelPublishJob(req.params.jobId, reason);
    if (!job) {
      res.status(404).json({ error: 'Publish job not found.' });
      return;
    }
    res.json({ job, jobs: loadPublishQueue() });
  });

  return router;
}
