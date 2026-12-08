export type EngineId =
  | 'satire-commentary'
  | 'vintage-comic'
  | 'trend-jacking'
  | 'seo-directory';

export interface AffiliateConfig {
  amazonTag: string;
  humblePartnerUrl: string;
  beehiivNewsletterUrl: string;
  printfulStoreUrl: string;
  startupWaitlistUrl: string;
}

export interface RevenueGoalsConfig {
  monthlyGoalUsd: number;
  earningsByEngine: {
    satireCommentary: number;
    vintageComic: number;
    trendJacking: number;
    seoDirectory: number;
  };
  projectionScenario: 'conservative' | 'base' | 'breakout';
  avgViewsPerPost: number;
  blendedRpmUsd: number;
}

export interface SocialAutoPostConfig {
  masterEnabled: boolean;
  youtubeShorts: boolean;
  xTwitter: boolean;
  threads: boolean;
  tiktok: boolean;
  beehiivNewsletter: boolean;
}

export type SocialGateId =
  | 'youtubeShorts'
  | 'xTwitter'
  | 'threads'
  | 'tiktok'
  | 'beehiivNewsletter'
  | 'buffer'
  | 'metricool'
  | 'ghostCms'
  | 'wordpress'
  | 'webhookBridge';

export interface SocialGateField {
  key: string;
  label: string;
  placeholder: string;
  secret?: boolean;
  required?: boolean;
}

export interface SocialGateStatus {
  id: SocialGateId;
  label: string;
  category: 'direct_api' | 'creator_cms';
  engines: string;
  authType: string;
  docsHint: string;
  fields: SocialGateField[];
  connected: boolean;
  accountLabel?: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface RoadmapItem {
  id: string;
  phase:
    | 'Phase 1 · Core $0 Engines'
    | 'Phase 2 · Revenue Retrieval'
    | 'Phase 3 · Funds Management'
    | 'Phase 4 · Colab & Writers Room'
    | 'Phase 5 · Cinema Craft & Exit Plan';
  title: string;
  detail: string;
  railOrStack: string;
  status: 'done' | 'in_progress' | 'planned';
  isCustom?: boolean;
}

export type QualityTier = 'draft' | 'standard' | 'cinema';

export interface StudioConfig {
  killSwitchActive: boolean;
  dailyPostCap: number;
  cronJitterMinutes: number;
  cronIntervalHours: number;
  subreddits: string[];
  affiliates: AffiliateConfig;
  voiceName: string;
  voiceRate: string;
  revenueGoals: RevenueGoalsConfig;
  socialAutoPost: SocialAutoPostConfig;
  defaultQualityTier?: QualityTier;
  roadmapItems: RoadmapItem[];
}

export interface TrendCandidate {
  id: string;
  source: 'reddit' | 'hackernews';
  community: string;
  title: string;
  url: string;
  score: number;
  comments: number;
  snippet: string;
  topicHash: string;
  isDuplicate: boolean;
  fetchedAt: string;
}

export interface GeneratedSearchIdea {
  id: string;
  subject: string;
  searchQuery: string;
  subreddit: string;
  recommendedEngine: EngineId;
  hookConcept: string;
  monetizationNote: string;
}

export interface AgentStepTrace {
  agentName: string;
  role: string;
  model: string;
  latencyMs: number;
  status: 'completed' | 'rewrite_triggered' | 'aborted' | 'error';
  summary: string;
  outputPayload: unknown;
}

export interface SatireDraft {
  id: string;
  hook: string;
  script: string;
  wordCount: number;
  criticScore: number;
  criticFeedback: string;
  passNumber: 1 | 2;
}

export interface CaptionSegment {
  word: string;
  startSec: number;
  endSec: number;
}

export interface Engine1Artifact {
  kind: 'satire-commentary';
  angle: string;
  absurdityDetail: string;
  drafts: SatireDraft[];
  winningDraftIndex: number;
  finalScore: number;
  youtubeTitle: string;
  tags: string[];
  pinnedComment: string;
  ttsVoice: string;
  ttsRate: string;
  captionSegments: CaptionSegment[];
}

export interface ComicPanel {
  panelNumber: number;
  sceneDescription: string;
  halftonePalette: 'sepia-crimson' | 'slate-ochre' | 'cobalt-cream' | 'charcoal-amber';
  cameraMotion: string;
  narrationBanner: string;
  speechBubble: string;
  speaker: string;
}

export interface Engine2Artifact {
  kind: 'vintage-comic';
  episodeTitle: string;
  eraAndTheme: string;
  narrationScript: string;
  wordCount: number;
  panels: ComicPanel[];
  posterPrintTitle: string;
  posterPrintCta: string;
  youtubeTitle: string;
  tags: string[];
}

export interface TrendTakeCandidate {
  postText: string;
  charCount: number;
  criticScore: number;
  verdict: 'publish' | 'rejected';
  reason: string;
}

export interface Engine3Artifact {
  kind: 'trend-jacking';
  spikeSummary: string;
  candidates: TrendTakeCandidate[];
  selectedPost: string;
  replyFunnelHook: string;
  targetPlatforms: string[];
}

export interface ComparisonProduct {
  name: string;
  bestFor: string;
  priceRange: string;
  keySpec: string;
  pros: string;
  cons: string;
  rating: number;
  affiliateSlotLabel: string;
}

export interface Engine4Artifact {
  kind: 'seo-directory';
  pageTitle: string;
  slug: string;
  metaDescription: string;
  targetKeyword: string;
  introVerdict: string;
  products: ComparisonProduct[];
  faqItems: Array<{ question: string; answer: string }>;
  markdownContent: string;
}

export type EngineArtifact =
  | Engine1Artifact
  | Engine2Artifact
  | Engine3Artifact
  | Engine4Artifact;

export interface PipelineRun {
  id: string;
  engineId: EngineId;
  topicTitle: string;
  sourceCommunity: string;
  topicHash: string;
  status: 'passed' | 'rewritten' | 'aborted';
  finalScore: number;
  totalLatencyMs: number;
  qualityTier?: QualityTier;
  estimatedCostUsd?: number;
  agentSteps: AgentStepTrace[];
  artifact: EngineArtifact;
  createdAt: string;
}

export interface WinnerEntry {
  id: string;
  engineId: EngineId;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  notes: string;
  addedAt: string;
}

export interface HistoryEntry {
  topicHash: string;
  title: string;
  engineId: EngineId;
  status: 'passed' | 'rewritten' | 'aborted';
  loggedAt: string;
}

export interface StudioState {
  config: StudioConfig;
  winners: WinnerEntry[];
  history: HistoryEntry[];
  runs: PipelineRun[];
  socialGates?: SocialGateStatus[];
}
