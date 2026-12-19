import { Router } from 'express';
import type { EngineId, IdeaFieldType } from '../../src/types.ts';
import type { IdeaModelOptionId } from '../../src/lib/ideaModels.ts';
import {
  generateFieldIdeas,
  generateSearchIdeas,
  rewriteAgentText,
  suggestInspirationPacks,
} from '../geminiAgents.ts';
import { loadStudioState } from '../stateStore.ts';
import {
  fetchHackerNewsTrends,
  fetchRedditTrends,
  searchRedditTopics,
} from '../trendsProxy.ts';

export function createTrendsAndIdeasRouter(): Router {
  const router = Router();

  // Live Trend Scout Proxy (Reddit .json, global search, & Hacker News Firebase API)
  router.get('/api/trends/scout', async (req, res) => {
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
  router.post('/api/trends/ideas', async (req, res) => {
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
  router.post('/api/ideas/field', async (req, res) => {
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
  router.post('/api/reference/suggest-packs', async (req, res) => {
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

  // AI Rewrite endpoint for any agent trace field or studio editor field
  router.post('/api/ai/rewrite', async (req, res) => {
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

  return router;
}
