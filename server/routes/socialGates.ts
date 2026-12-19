import { Router } from 'express';
import type { SocialGateId } from '../../src/types.ts';
import { evaluatePreDeliveryReport } from '../../src/lib/deliveryValidation.ts';
import {
  connectAndVerifySocialGate,
  disconnectSocialGate,
  dispatchRunToGate,
  getPublicSocialGates,
} from '../socialGates.ts';
import { loadStudioState } from '../stateStore.ts';

export function createSocialGatesRouter(): Router {
  const router = Router();

  // Social & Creator CMS Connection Gates
  router.get('/api/social-gates', (_req, res) => {
    res.json({ gates: getPublicSocialGates() });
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

  router.post('/api/social-gates/:id/dispatch', async (req, res) => {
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

  return router;
}
