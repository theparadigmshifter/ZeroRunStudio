import { Router } from 'express';
import type { EngineId, StudioConfig } from '../../src/types.ts';
import { cancelAllPendingJobs } from '../queue/publishQueue.ts';
import { freezeAllPromotionBriefs } from '../treasury/promotionGuard.ts';
import {
  addWinnerEntry,
  appendHistoryEntry,
  clearAiUsageLog,
  clearHistoryEntries,
  loadStudioState,
  removeHistoryEntry,
  removeWinnerEntry,
  updateStudioConfig,
} from '../stateStore.ts';

export function createStateRouter(): Router {
  const router = Router();

  // Studio State & Ledger Endpoints
  router.get('/api/state', (_req, res) => {
    const state = loadStudioState();
    res.json(state);
  });

  router.put('/api/state/config', async (req, res) => {
    const body = req.body as Partial<StudioConfig>;
    const updated = updateStudioConfig(body);
    if (updated.config.killSwitchActive) {
      await Promise.all([
        cancelAllPendingJobs('Global Kill-Switch engaged'),
        freezeAllPromotionBriefs('Global Kill-Switch engaged'),
      ]);
    }
    res.json(updated);
  });

  router.post('/api/state/winners', (req, res) => {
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

  router.delete('/api/state/winners/:id', (req, res) => {
    const updated = removeWinnerEntry(req.params.id);
    res.json(updated);
  });

  router.post('/api/state/history', (req, res) => {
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

  router.delete('/api/state/history/:hash', (req, res) => {
    const updated = removeHistoryEntry(req.params.hash);
    res.json(updated);
  });

  router.delete('/api/state/history', (_req, res) => {
    const updated = clearHistoryEntries();
    res.json(updated);
  });

  router.delete('/api/usage', (_req, res) => {
    const updated = clearAiUsageLog();
    res.json(updated);
  });

  return router;
}
