/**
 * Unified Gemini Agents barrel.
 * Preserves all existing imports from `./server/geminiAgents.ts` while
 * domain logic lives in focused modules under `server/ai/`.
 */

export { executeEnginePipeline } from './ai/engines/index.ts';
export { generateFieldIdeas, generateSearchIdeas } from './ai/assist/ideas.ts';
export {
  rewriteAgentText,
  suggestInspirationPacks,
  type SuggestedInspirationPackPayload,
} from './ai/assist/inspirationAndRewrite.ts';
export {
  generateRecruitApplicants,
  interviewRecruitApplicant,
} from './ai/assist/recruiting.ts';
export {
  checkRoadmapItemStatus,
  checkRoadmapItemsStatusBatch,
} from './ai/assist/roadmapAudit.ts';
export {
  generateMusicReleasePack,
  runStudioHealthAiScan,
  triageDriveDocuments,
  type DriveTriageInputDoc,
} from './ai/assist/driveMusicHealth.ts';
