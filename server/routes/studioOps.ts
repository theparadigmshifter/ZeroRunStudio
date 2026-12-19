import { createHash } from 'crypto';
import { Router } from 'express';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import type {
  AgentRoomDepartment,
  EngineId,
  InterviewMessage,
  MusicDistributionState,
  MusicReleaseRecord,
  RecruitApplicant,
  StudioOptimizeRequest,
  VibeCheckpoint,
} from '../../src/types.ts';
import type { IdeaModelOptionId } from '../../src/lib/ideaModels.ts';
import {
  checkRoadmapItemStatus,
  checkRoadmapItemsStatusBatch,
  generateMusicReleasePack,
  generateRecruitApplicants,
  interviewRecruitApplicant,
  runStudioHealthAiScan,
  triageDriveDocuments,
} from '../geminiAgents.ts';
import {
  loadMusicDistributionState,
  loadStudioState,
  loadVibeCheckpoints,
  saveMusicDistributionState,
  saveVibeCheckpoints,
  updateStudioConfig,
} from '../stateStore.ts';
import {
  buildStudioBugReport,
  buildStudioHealthReport,
  runStudioOptimize,
} from '../studioOps.ts';

function computeWorkspaceFingerprint(): {
  fingerprint: string;
  fileCount: number;
  latestModifiedAt: string;
} {
  const rootDir = process.cwd();
  const entries: string[] = [];
  let maxMtimeMs = 0;

  const walk = (relDir: string) => {
    const absDir = join(rootDir, relDir);
    let list: string[];
    try {
      list = readdirSync(absDir).sort();
    } catch {
      return;
    }
    for (const name of list) {
      if (
        name === 'node_modules' ||
        name === 'dist' ||
        name === '.git' ||
        name === '.data' ||
        name === 'public'
      ) {
        continue;
      }
      const relPath = relDir ? `${relDir}/${name}` : name;
      const absPath = join(rootDir, relPath);
      try {
        const st = statSync(absPath);
        if (st.isDirectory()) {
          walk(relPath);
        } else if (/\.(ts|tsx|css|html|json)$/i.test(name)) {
          const mtimeSec = Math.floor(st.mtimeMs / 1000);
          if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
          entries.push(`${relPath}:${st.size}:${mtimeSec}`);
        }
      } catch {
        // Ignore transient file reads
      }
    }
  };

  walk('src');
  walk('server');
  for (const rootFile of ['server.ts', 'package.json']) {
    try {
      const st = statSync(join(rootDir, rootFile));
      if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
      entries.push(`${rootFile}:${st.size}:${Math.floor(st.mtimeMs / 1000)}`);
    } catch {
      // Ignore missing root files
    }
  }

  const fingerprint = createHash('sha256').update(entries.join('\n')).digest('hex').slice(0, 16);
  return {
    fingerprint,
    fileCount: entries.length,
    latestModifiedAt: maxMtimeMs > 0 ? new Date(maxMtimeMs).toISOString() : new Date().toISOString(),
  };
}

export function createStudioOpsRouter(): Router {
  const router = Router();

  // Gamified Agent Recruitment: Post an open role and receive 3 virtual applicants
  router.post('/api/studio/recruit', async (req, res) => {
    try {
      const {
        rolePrompt,
        department = "Writers' Room",
        targetEngines = ['satire-commentary', 'vintage-comic'],
        existingCrewNames = [],
        modelOptionId,
      } = (req.body ?? {}) as {
        rolePrompt?: string;
        department?: AgentRoomDepartment;
        targetEngines?: EngineId[];
        existingCrewNames?: string[];
        modelOptionId?: IdeaModelOptionId;
      };
      if (!rolePrompt || !rolePrompt.trim()) {
        res.status(400).json({ error: 'rolePrompt is required to call applicants.' });
        return;
      }
      const result = await generateRecruitApplicants({
        rolePrompt,
        department,
        targetEngines:
          Array.isArray(targetEngines) && targetEngines.length > 0
            ? targetEngines
            : ['satire-commentary'],
        existingCrewNames: Array.isArray(existingCrewNames) ? existingCrewNames : [],
        modelOptionId,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Recruitment casting failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Gamified Agent Recruitment: Live in-character Q&A interview with an applicant
  router.post('/api/studio/recruit/interview', async (req, res) => {
    try {
      const { applicant, question, history, rolePrompt } = (req.body ?? {}) as {
        applicant?: RecruitApplicant;
        question?: string;
        history?: InterviewMessage[];
        rolePrompt?: string;
      };
      if (!applicant || !applicant.fullName || !question || !question.trim()) {
        res.status(400).json({ error: 'applicant and question are required.' });
        return;
      }
      const result = await interviewRecruitApplicant({
        applicant,
        question,
        history,
        rolePrompt,
      });
      res.json({ ...result, state: loadStudioState() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Interview response failed.';
      const statusCode =
        message.includes('GEMINI_API_KEY')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Lightweight 0-token workspace fingerprint for Smart Change-Triggered Roadmap Auto-Sync
  router.get('/api/roadmap/workspace-fingerprint', (_req, res) => {
    try {
      res.json(computeWorkspaceFingerprint());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to read workspace fingerprint.';
      res.status(500).json({ error: message });
    }
  });

  // Batch Live Status Check for ALL Active (Do Now + In Progress) Roadmap Items in ONE Gemini Call
  router.post('/api/roadmap/status/refresh-all', async (_req, res) => {
    try {
      const state = loadStudioState();
      const activeItems = (state.config.roadmapItems ?? []).filter(
        (i) => i.status === 'do_now' || i.status === 'in_progress'
      );
      if (activeItems.length === 0) {
        res.json({
          updatedCount: 0,
          workspaceFingerprint: computeWorkspaceFingerprint().fingerprint,
          state,
        });
        return;
      }

      const batch = await checkRoadmapItemsStatusBatch({ items: activeItems });
      const reportById = new Map(batch.reports.map((r) => [r.id, r]));
      const nextRoadmapItems = state.config.roadmapItems.map((i) => {
        const rep = reportById.get(i.id);
        if (!rep) return i;
        return {
          ...i,
          progressPercent: rep.progressPercent,
          statusSummary: rep.statusSummary,
          statusCompleted: rep.statusCompleted,
          statusRemaining: rep.statusRemaining,
          statusNextAction: rep.statusNextAction,
          estimatedDuration: rep.estimatedDuration,
          estimatedTokens: rep.estimatedTokens,
          statusCheckedAt: rep.statusCheckedAt,
        };
      });

      const updatedState = updateStudioConfig({ roadmapItems: nextRoadmapItems });
      res.json({
        updatedCount: reportById.size,
        modelUsed: batch.modelUsed,
        latencyMs: batch.latencyMs,
        workspaceFingerprint: computeWorkspaceFingerprint().fingerprint,
        state: updatedState,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to refresh active roadmap statuses.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Live Status Check & Progress Audit for Roadmap Items
  router.post('/api/roadmap/:id/status', async (req, res) => {
    try {
      const itemId = req.params.id;
      const state = loadStudioState();
      const target = (state.config.roadmapItems ?? []).find((i) => i.id === itemId);
      if (!target) {
        res.status(404).json({ error: `Roadmap item "${itemId}" not found.` });
        return;
      }

      const report = await checkRoadmapItemStatus({ item: target });
      const nextRoadmapItems = state.config.roadmapItems.map((i) =>
        i.id === itemId
          ? {
              ...i,
              progressPercent: report.progressPercent,
              statusSummary: report.statusSummary,
              statusCompleted: report.statusCompleted,
              statusRemaining: report.statusRemaining,
              statusNextAction: report.statusNextAction,
              estimatedDuration: report.estimatedDuration,
              estimatedTokens: report.estimatedTokens,
              statusCheckedAt: report.statusCheckedAt,
            }
          : i
      );

      const updatedState = updateStudioConfig({ roadmapItems: nextRoadmapItems });
      const updatedItem = updatedState.config.roadmapItems.find((i) => i.id === itemId);
      res.json({ item: updatedItem, report, state: updatedState });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to check roadmap item status.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 400
          : message.includes('Budget Ceiling') || message.includes('Token Ceiling')
            ? 429
            : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Google Drive Recursive Project Audit & Gemini Idea Triage
  router.post('/api/drive/triage', async (req, res) => {
    try {
      const body = req.body as {
        folderLabel?: string;
        docs?: Array<{
          id: string;
          name: string;
          relativePath: string;
          modifiedTime?: string;
          excerpt: string;
        }>;
      };
      if (!body || !Array.isArray(body.docs) || body.docs.length === 0) {
        res.status(400).json({ error: 'At least one readable document excerpt is required.' });
        return;
      }
      const result = await triageDriveDocuments({
        folderLabel: typeof body.folderLabel === 'string' && body.folderLabel.trim()
          ? body.folderLabel.trim().slice(0, 180)
          : 'Google Drive Audit',
        docs: body.docs,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to triage Drive documents.';
      res.status(500).json({ error: message });
    }
  });

  // Paradigm Shifter DnB · Music Management & Distribution Chain
  router.get('/api/music/chain', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(loadMusicDistributionState());
  });

  router.put('/api/music/chain', (req, res) => {
    const body = req.body as Partial<MusicDistributionState>;
    if (!body || !Array.isArray(body.releases) || !Array.isArray(body.outreach)) {
      res.status(400).json({ error: 'Valid releases and outreach arrays are required.' });
      return;
    }
    const saved = saveMusicDistributionState({
      releases: body.releases,
      outreach: body.outreach,
      updatedAt: new Date().toISOString(),
    });
    res.json(saved);
  });

  router.post('/api/music/generate-pack', async (req, res) => {
    try {
      const body = req.body as { release?: MusicReleaseRecord };
      if (!body?.release || typeof body.release.title !== 'string' || !body.release.title.trim()) {
        res.status(400).json({ error: 'A valid release record is required.' });
        return;
      }
      const pack = await generateMusicReleasePack(body.release);
      res.json({ pack });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate music release pack.';
      res.status(500).json({ error: message });
    }
  });

  // Sonic Architects · Vibe Selectha Checkpoints
  router.get('/api/vibe/checkpoints', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ checkpoints: loadVibeCheckpoints() });
  });

  router.put('/api/vibe/checkpoints', (req, res) => {
    const body = req.body as { checkpoints?: VibeCheckpoint[] };
    if (!body || !Array.isArray(body.checkpoints)) {
      res.status(400).json({ error: 'Valid checkpoints array is required.' });
      return;
    }
    const saved = saveVibeCheckpoints(body.checkpoints);
    res.json({ checkpoints: saved });
  });

  // Studio Maintenance: Health Check (0-token), Opt-In AI Deep Scan, Safe Optimize, Bug Report
  router.get('/api/studio/health', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(buildStudioHealthReport());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to run studio health check.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/api/studio/health/ai-scan', async (_req, res) => {
    try {
      const report = buildStudioHealthReport();
      const result = await runStudioHealthAiScan(report);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to run AI Deep Scan.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/api/studio/optimize', (req, res) => {
    try {
      const body = (req.body ?? {}) as StudioOptimizeRequest;
      const result = runStudioOptimize({
        pruneUnreferencedAssets: Boolean(body.pruneUnreferencedAssets),
        enableLeanTokenMode: Boolean(body.enableLeanTokenMode),
        compactRunHistory: Boolean(body.compactRunHistory),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply studio optimizations.';
      res.status(500).json({ error: message });
    }
  });

  router.get('/api/studio/bug-report', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(buildStudioBugReport());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate bug report.';
      res.status(500).json({ error: message });
    }
  });

  return router;
}
