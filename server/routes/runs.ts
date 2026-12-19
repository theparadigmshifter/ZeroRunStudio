import { Router } from 'express';
import type { OnlineChannelId, ReviewStatus } from '../../src/types.ts';
import {
  emptyTrashRuns,
  patchRunArtifact,
  permanentlyDeleteRun,
  updateRunAgentStep,
  updateRunContent,
  updateRunLifecycle,
  updateRunOnlinePosts,
  updateRunReviewStatus,
} from '../stateStore.ts';

export function createRunsRouter(): Router {
  const router = Router();

  // Human Review Lifecycle & Safe Edit Endpoints
  const VALID_REVIEW_STATUSES = new Set<ReviewStatus>([
    'draft',
    'needs_review',
    'approved',
    'locked',
  ]);

  router.patch('/api/runs/:id/review', (req, res) => {
    try {
      const { status, note } = (req.body ?? {}) as { status?: ReviewStatus; note?: string };
      if (!status || !VALID_REVIEW_STATUSES.has(status)) {
        res.status(400).json({
          error: 'Valid review status required (draft, needs_review, approved, or locked).',
        });
        return;
      }
      if (note !== undefined && (typeof note !== 'string' || note.length > 240)) {
        res.status(400).json({ error: 'Review note must be a string under 240 characters.' });
        return;
      }
      const updated = updateRunReviewStatus(req.params.id, status, note);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update review status.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  router.patch('/api/runs/:id/content', (req, res) => {
    try {
      const { title, hook, body } = (req.body ?? {}) as {
        title?: string;
        hook?: string;
        body?: string;
      };
      if (title !== undefined && (typeof title !== 'string' || title.length > 200)) {
        res.status(400).json({ error: 'Title must be a string up to 200 characters.' });
        return;
      }
      if (hook !== undefined && (typeof hook !== 'string' || hook.length > 500)) {
        res.status(400).json({ error: 'Hook / CTA must be a string up to 500 characters.' });
        return;
      }
      if (body !== undefined && (typeof body !== 'string' || body.length > 20000)) {
        res.status(400).json({ error: 'Body copy must be a string up to 20,000 characters.' });
        return;
      }
      const updated = updateRunContent(req.params.id, { title, hook, body });
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save human edit.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  router.patch('/api/runs/:id/lifecycle', (req, res) => {
    try {
      const { action } = (req.body ?? {}) as {
        action?: 'archive' | 'unarchive' | 'trash' | 'restore';
      };
      if (
        action !== 'archive' &&
        action !== 'unarchive' &&
        action !== 'trash' &&
        action !== 'restore'
      ) {
        res.status(400).json({
          error: 'Valid lifecycle action required (archive, unarchive, trash, or restore).',
        });
        return;
      }
      const updated = updateRunLifecycle(req.params.id, action);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update project lifecycle.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  const VALID_ONLINE_CHANNELS = new Set<OnlineChannelId>([
    'youtubeShorts',
    'xTwitter',
    'threads',
    'tiktok',
    'beehiivNewsletter',
  ]);

  router.patch('/api/runs/:id/online', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        action?: 'publish' | 'remove' | 'update_metrics';
        channels?: OnlineChannelId[];
        postId?: string;
        channel?: OnlineChannelId;
        postUrl?: string;
        note?: string;
        reason?: string;
        views?: number;
        likes?: number;
        comments?: number;
        shares?: number;
        clicks?: number;
        estimatedRevenueUsd?: number;
      };

      if (body.action === 'publish') {
        const channels = Array.isArray(body.channels)
          ? body.channels.filter((c): c is OnlineChannelId => VALID_ONLINE_CHANNELS.has(c))
          : [];
        if (channels.length === 0) {
          res.status(400).json({ error: 'Select at least one valid online social channel.' });
          return;
        }
        const updated = updateRunOnlinePosts(req.params.id, {
          action: 'publish',
          channels,
          postUrl: typeof body.postUrl === 'string' ? body.postUrl.slice(0, 300) : undefined,
          note: typeof body.note === 'string' ? body.note.slice(0, 220) : undefined,
        });
        res.json(updated);
        return;
      }

      if (body.action === 'remove') {
        const updated = updateRunOnlinePosts(req.params.id, {
          action: 'remove',
          postId: typeof body.postId === 'string' ? body.postId : undefined,
          channel:
            body.channel && VALID_ONLINE_CHANNELS.has(body.channel) ? body.channel : undefined,
          reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : undefined,
        });
        res.json(updated);
        return;
      }

      if (body.action === 'update_metrics' && typeof body.postId === 'string' && body.postId.trim()) {
        const updated = updateRunOnlinePosts(req.params.id, {
          action: 'update_metrics',
          postId: body.postId.trim(),
          views: body.views,
          likes: body.likes,
          comments: body.comments,
          shares: body.shares,
          clicks: body.clicks,
          estimatedRevenueUsd: body.estimatedRevenueUsd,
          postUrl: typeof body.postUrl === 'string' ? body.postUrl : undefined,
        });
        res.json(updated);
        return;
      }

      res.status(400).json({
        error: 'Valid online action required (publish, remove, or update_metrics).',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update online status.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  router.delete('/api/runs/trash/empty', (_req, res) => {
    const updated = emptyTrashRuns();
    res.json(updated);
  });

  router.delete('/api/runs/:id', (req, res) => {
    try {
      const updated = permanentlyDeleteRun(req.params.id);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete project.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // Edit an individual Agent Step trace (summary + structured outputPayload) and sync to run.artifact
  router.patch('/api/runs/:id/steps/:stepIndex', (req, res) => {
    try {
      const stepIndex = Number(req.params.stepIndex);
      if (!Number.isInteger(stepIndex) || stepIndex < 0) {
        res.status(400).json({ error: 'Invalid stepIndex parameter.' });
        return;
      }
      const { summary, outputPayload } = (req.body ?? {}) as {
        summary?: string;
        outputPayload?: unknown;
      };
      const updated = updateRunAgentStep(req.params.id, stepIndex, {
        summary,
        outputPayload,
      });
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update agent step.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // Patch fields directly on a run's structured artifact (inline Engine Preview editors)
  router.patch('/api/runs/:id/artifact', (req, res) => {
    try {
      const { artifactPatch, note } = (req.body ?? {}) as {
        artifactPatch?: Record<string, unknown>;
        note?: string;
      };
      if (!artifactPatch || typeof artifactPatch !== 'object' || Array.isArray(artifactPatch)) {
        res.status(400).json({ error: 'artifactPatch object is required.' });
        return;
      }
      const updated = patchRunArtifact(req.params.id, artifactPatch, note);
      res.json(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to patch run artifact.';
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  return router;
}
