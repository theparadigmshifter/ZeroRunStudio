import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import type { EngineId, StudioConfig } from './src/types.ts';
import {
  addWinnerEntry,
  appendHistoryEntry,
  clearHistoryEntries,
  countRunsToday,
  loadStudioState,
  recordPipelineRun,
  removeHistoryEntry,
  removeWinnerEntry,
  updateStudioConfig,
} from './server/stateStore.ts';
import { fetchHackerNewsTrends, fetchRedditTrends } from './server/trendsProxy.ts';
import { executeEnginePipeline } from './server/geminiAgents.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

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

  // Live Trend Scout Proxy (Reddit .json & Hacker News Firebase API)
  app.get('/api/trends/scout', async (req, res) => {
    try {
      const source = String(req.query.source ?? 'reddit').toLowerCase();
      const subreddit = String(req.query.subreddit ?? 'GTA6');
      const sort = String(req.query.sort ?? 'hot') === 'rising' ? 'rising' : 'hot';
      const state = loadStudioState();

      if (source === 'hackernews') {
        const items = await fetchHackerNewsTrends(state.history);
        res.json({ source: 'hackernews', community: 'Hacker News', items });
        return;
      }

      const items = await fetchRedditTrends(subreddit, sort, state.history);
      res.json({ source: 'reddit', community: `r/${subreddit.replace(/^r\//i, '')}`, items });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch live trends.';
      res.status(502).json({ error: message });
    }
  });

  // Live Multi-Agent Pipeline Runner
  app.post('/api/agents/run', async (req, res) => {
    try {
      const { engineId, topicTitle, topicSnippet, sourceCommunity, bypassDailyCap } = req.body as {
        engineId?: EngineId;
        topicTitle?: string;
        topicSnippet?: string;
        sourceCommunity?: string;
        bypassDailyCap?: boolean;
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
        config: state.config,
        winners: state.winners,
      });

      const updatedState = recordPipelineRun(run);
      res.json({ run, state: updatedState });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Pipeline execution failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID') ? 400 : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
