export type BuiltInEngineId =
  | 'satire-commentary'
  | 'vintage-comic'
  | 'trend-jacking'
  | 'seo-directory';

export type EngineId = BuiltInEngineId | (string & {});

export type EngineIconKey =
  | 'tv'
  | 'book'
  | 'zap'
  | 'spreadsheet'
  | 'music'
  | 'cpu'
  | 'flame'
  | 'globe'
  | 'sparkles'
  | 'mic';

export interface RevenueEngineDefinition {
  id: EngineId;
  code: string;
  name: string;
  shortLabel: string;
  niche: string;
  monetization: string;
  yieldNote: string;
  summary: string;
  baseArchetype: BuiltInEngineId;
  topicsCovered: string[];
  targetCommunities: string[];
  teamVoiceDirective: string;
  inputLabel: string;
  placeholder: string;
  presets: string[];
  iconKey: EngineIconKey;
  accentColor: string;
  isBuiltIn?: boolean;
  enabled?: boolean;
}

export interface AffiliateConfig {
  amazonTag: string;
  humblePartnerUrl: string;
  beehiivNewsletterUrl: string;
  printfulStoreUrl: string;
  startupWaitlistUrl: string;
}

export interface RevenueStreamAssumptions {
  musicMonthlyStreams: number;
  musicBandcampUnits: number;
  musicSyncDealsPerYear: number;
  pluginMonthlyUnits: number;
  pluginPriceUsd: number;
}

export interface RevenueGoalsConfig {
  monthlyGoalUsd: number;
  earningsByEngine: {
    satireCommentary: number;
    vintageComic: number;
    trendJacking: number;
    seoDirectory: number;
  };
  customEngineEarnings?: Record<string, number>;
  projectionScenario: 'conservative' | 'base' | 'breakout';
  avgViewsPerPost: number;
  blendedRpmUsd: number;
  streamAssumptions?: RevenueStreamAssumptions;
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
  | 'uploadPost'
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
    | 'Phase 0 · Top Priority · Video Instead of Slides'
    | 'Phase 1 · Core $0 Engines'
    | 'Phase 2 · Revenue Retrieval'
    | 'Phase 3 · Funds Management'
    | 'Phase 4 · Colab & Writers Room'
    | 'Phase 5 · Cinema Craft & Exit Plan'
    | 'Phase 6 · Automated Investment Engine'
    | 'Personal';
  title: string;
  detail: string;
  railOrStack: string;
  status: 'do_now' | 'done' | 'in_progress' | 'paused' | 'planned' | 'parked';
  clientId?: string;
  isCustom?: boolean;
  localOnly?: boolean;
  sortOrder?: number;
  progressPercent?: number;
  statusSummary?: string;
  statusCompleted?: string[];
  statusRemaining?: string[];
  statusNextAction?: string;
  statusCheckedAt?: string;
  estimatedDuration?: string;
  estimatedTokens?: number;
  assignedAgents?: string[];
  turnaroundMode?: 'standard' | 'turbo' | 'blitz';
  pausedFromStatus?: 'do_now' | 'in_progress';
  pausedAt?: string;
}

export type QualityTier = 'draft' | 'standard' | 'cinema';

export type ReviewStatus = 'draft' | 'needs_review' | 'approved' | 'locked';

export interface ReviewLogEntry {
  timestamp: string;
  action: 'generated' | 'edited' | 'status_changed';
  fromStatus?: ReviewStatus;
  toStatus: ReviewStatus;
  note: string;
}

export interface AiBudgetConfig {
  dailyCallLimit: number;
  dailyTokenLimit: number;
  monthlyHardUsdCeiling: number;
  paidFallbackOnFreeFail?: boolean;
  leanTokenMode?: boolean;
}

export interface AiUsageEntry {
  id: string;
  timestamp: string;
  operation: 'engine-pipeline' | 'workflow-run' | 'search-ideas';
  engineId?: EngineId;
  model: string;
  qualityTier: QualityTier;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latencyMs: number;
  actualCostUsd: number;
  estimatedPaidEquivalentUsd: number;
  status: 'ok' | 'error';
  errorMessage?: string;
}

export type ValidationSeverity = 'block' | 'review' | 'pass';

export interface ValidationFinding {
  id: string;
  severity: ValidationSeverity;
  title: string;
  detail: string;
  targetAction?: 'approve_run' | 'open_gates' | 'open_guardrails' | 'review_script';
  actionLabel?: string;
}

export interface PreDeliveryReport {
  canPublish: boolean;
  blockCount: number;
  reviewCount: number;
  passCount: number;
  findings: ValidationFinding[];
}

export type AgentRoomDepartment =
  | "Writers' Room"
  | 'Producer & Creative Direction'
  | 'Intelligence & Trend Scout'
  | 'Growth & Monetization'
  | 'Quality Control';

export type HiredAgentAvatarArchetype =
  | 'music-producer'
  | 'noir-writer'
  | 'tech-hacker'
  | 'art-director'
  | 'comedy-host'
  | 'archive-scholar';

export interface HiredAgentAvatarSpec {
  archetype: HiredAgentAvatarArchetype;
  accentHex: string;
  bgHex: string;
  skinTone: string;
}

export interface InterviewMessage {
  id: string;
  sender: 'director' | 'applicant';
  text: string;
  timestamp: string;
}

export interface RecruitApplicant {
  id: string;
  fullName: string;
  firstName: string;
  title: string;
  department: AgentRoomDepartment;
  specialty: string;
  matchScore: number;
  yearsExperience: number;
  previousCredits: string[];
  pitchIdea: string;
  sampleLine: string;
  personality: string;
  catchphrase: string;
  fuel: string;
  petPeeve: string;
  systemPromptDirective: string;
  avatar: HiredAgentAvatarSpec;
}

export interface HiredStudioAgent extends RecruitApplicant {
  active: boolean;
  engines: EngineId[];
  hiredForBrief: string;
  hiredAt: string;
}

export type OnlineChannelId =
  | 'youtubeShorts'
  | 'xTwitter'
  | 'threads'
  | 'tiktok'
  | 'beehiivNewsletter';

export interface OnlinePublicationRecord {
  id: string;
  channel: OnlineChannelId;
  status: 'live' | 'removed';
  publishedAt: string;
  removedAt?: string;
  postUrl?: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  estimatedRevenueUsd: number;
  lastSyncedAt: string;
}

export interface AgentRejectionLesson {
  id: string;
  engineId: EngineId;
  topicTitle: string;
  reasonTags: string[];
  note: string;
  avoidRule: string;
  createdAt: string;
}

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
  aiBudget?: AiBudgetConfig;
  defaultQualityTier?: QualityTier;
  roadmapItems: RoadmapItem[];
  hiredAgents?: HiredStudioAgent[];
  customEngines?: RevenueEngineDefinition[];
  engineOverrides?: Record<string, Partial<RevenueEngineDefinition>>;
  engineOrder?: string[];
  rejectedLessons?: AgentRejectionLesson[];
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
  thumbnailUrl?: string;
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

export type ReferenceMaterialKind =
  | 'style_note'
  | 'copy_sample'
  | 'url_reference'
  | 'image_moodboard';

export interface ReferenceMaterialItem {
  id: string;
  kind: ReferenceMaterialKind;
  label: string;
  content: string;
  mimeType?: string;
  imageBase64?: string;
  previewUrl?: string;
}

export interface CampaignReferenceInput {
  campaignName?: string;
  brandVoiceNotes?: string;
  visualDirectives?: string;
  doNotInclude?: string;
  items: ReferenceMaterialItem[];
}

export type IdeaFieldType =
  | 'title'
  | 'hook'
  | 'body'
  | 'topic'
  | 'context'
  | 'vo_direction'
  | 'roadmap_title'
  | 'reference_brief';

export interface FieldIdeaSuggestion {
  id: string;
  text: string;
  angle: string;
  whyItWorks: string;
  secondaryText?: string;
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

export type VisualStylePillar =
  | 'anime-noir'
  | 'cyberpunk-brutalist'
  | 'scifi-futurist'
  | 'dark-noir-manga';

export type VisualMotif =
  | 'monolith-grid'
  | 'speed-lines'
  | 'noir-venetian'
  | 'hud-reticle'
  | 'halftone-slash'
  | 'skyline-rain';

export interface SceneVisualCue {
  beatLabel: string;
  startPct: number;
  shotType: string;
  lighting: string;
  motif: VisualMotif;
  focalCaption: string;
}

export interface CreativeDirection {
  stylePillar: VisualStylePillar;
  aestheticLabel: string;
  inspirations: string[];
  palette: {
    bgPrimary: string;
    bgSecondary: string;
    accentPrimary: string;
    accentSecondary: string;
    inkText: string;
  };
  typographyStyle: string;
  cameraLanguage: string;
  soundDesignCue: string;
  sceneBeats: SceneVisualCue[];
  directorScore: number;
  autoModeApproved: boolean;
  approvalVerdict: string;
}

export interface ScriptPolishMeta {
  chainToneProfile: string;
  voDeliveryStyle: string;
  pacingNotes: string;
  emphasisWords: string[];
  polishSummary: string;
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
  scriptPolish?: ScriptPolishMeta;
  creativeDirection?: CreativeDirection;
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
  scriptPolish?: ScriptPolishMeta;
  creativeDirection?: CreativeDirection;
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
  scriptPolish?: ScriptPolishMeta;
  creativeDirection?: CreativeDirection;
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
  scriptPolish?: ScriptPolishMeta;
  creativeDirection?: CreativeDirection;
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
  reviewStatus?: ReviewStatus;
  revision?: number;
  editedByHuman?: boolean;
  syntheticVoiceLabel?: string;
  reviewLog?: ReviewLogEntry[];
  archivedAt?: string;
  trashedAt?: string;
  trashExpiresAt?: string;
  onlinePosts?: OnlinePublicationRecord[];
  agentSteps: AgentStepTrace[];
  artifact: EngineArtifact;
  createdAt: string;
}

export interface WinnerVerifiedMetrics {
  views: number;
  viewedVsSwipedPct: number;
  avgViewPct: number;
  subsGained: number;
  source: 'youtube_studio_manual' | 'youtube_analytics_api' | 'upload_post_api';
  videoUrl?: string;
  loggedAt?: string;
}

export interface WinnerEntry {
  id: string;
  engineId: EngineId;
  hook: string;
  scriptSnippet: string;
  criticScore: number;
  notes: string;
  addedAt: string;
  verified?: boolean;
  verifiedMetrics?: WinnerVerifiedMetrics;
}

export interface HistoryEntry {
  topicHash: string;
  title: string;
  engineId: EngineId;
  status: 'passed' | 'rewritten' | 'aborted';
  loggedAt: string;
}

export interface ModelQuotaLock {
  model: string;
  reason: 'daily_quota' | 'high_demand';
  limitPerDay?: number;
  resetsAt: string;
  message: string;
  recordedAt: string;
}

export interface StudioState {
  config: StudioConfig;
  winners: WinnerEntry[];
  history: HistoryEntry[];
  runs: PipelineRun[];
  socialGates?: SocialGateStatus[];
  aiUsageLog?: AiUsageEntry[];
  modelQuotaLocks?: Record<string, ModelQuotaLock>;
}

// ============================================================================
// Recursive Google Drive Audit & Idea Triage
// ============================================================================

export interface DriveScannedFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  folderPath: string;
  relativePath: string;
  isReadableText: boolean;
}

export type DriveTriageBucket =
  | 'attack_next'
  | 'integrate_zerorun'
  | 'paradigm_shifter'
  | 'sonic_architects'
  | 'park';

export interface DriveTriageIdea {
  id: string;
  title: string;
  summary: string;
  sourceFile: string;
  sourcePath: string;
  bucket: DriveTriageBucket;
  priority: 'high' | 'medium' | 'low';
  effort: 'quick_win' | 'sprint' | 'deep_build';
  recommendedPhase: RoadmapItem['phase'];
  recommendedEngineId?: EngineId;
  nextAction: string;
  promotedToRoadmap?: boolean;
}

export interface DriveTriageResult {
  executiveSummary: string;
  scannedCount: number;
  analyzedAt: string;
  model: string;
  ideas: DriveTriageIdea[];
}

// ============================================================================
// Paradigm Shifter DnB · Music Management & Distribution Chain
// ============================================================================

export type MusicSubgenre =
  | 'Liquid DnB'
  | 'Roller / Techstep'
  | 'Neurofunk'
  | 'Jungle / Halftime'
  | 'Dancefloor DnB';

export type MusicReleaseStatus =
  | 'in_production'
  | 'mastered'
  | 'submitted_to_distro'
  | 'pitched'
  | 'released';

export interface MusicReleaseChecklist {
  master24BitReady: boolean;
  instrumentalAndStemsReady: boolean;
  isrcAndUpcAssigned: boolean;
  proAndSplitsCleared: boolean;
  oneStopSyncCleared: boolean;
  spotifyEditorialPitched: boolean;
  tiktok3HooksCut: boolean;
  bandcampVipLive: boolean;
  syncOneSheetReady: boolean;
}

export interface MusicReleasePitchPack {
  generatedAt: string;
  spotifyEditorialPitch: string;
  spotifyMoodTags: string[];
  tiktokHooks: Array<{
    angleTitle: string;
    timestampCue: string;
    visualDirection: string;
    captionHook: string;
  }>;
  bandcampDirectCopy: string;
  syncOneSheet: string;
}

export interface MusicReleaseRecord {
  id: string;
  title: string;
  releaseType: 'Single' | 'EP' | 'VIP / Remix' | 'LP';
  subgenre: MusicSubgenre;
  bpm: number;
  musicalKey: string;
  releaseDate: string; // YYYY-MM-DD
  distributor: string;
  isrc: string;
  status: MusicReleaseStatus;
  moodNotes: string;
  bandcampUrl: string;
  spotifyUrl: string;
  checklist: MusicReleaseChecklist;
  pitchPack?: MusicReleasePitchPack;
  updatedAt: string;
}

export type MusicOutreachChannel =
  | 'Spotify Playlist'
  | 'Sync Agency'
  | 'TikTok Creator'
  | 'Label / Promo';

export type MusicOutreachStatus =
  | 'to_pitch'
  | 'pitched'
  | 'follow_up'
  | 'placed'
  | 'declined';

export interface MusicOutreachTarget {
  id: string;
  name: string;
  channel: MusicOutreachChannel;
  contactHandle: string;
  releaseId?: string;
  status: MusicOutreachStatus;
  pitchNote: string;
  nextFollowUpDate: string;
  updatedAt: string;
}

export interface MusicDistributionState {
  releases: MusicReleaseRecord[];
  outreach: MusicOutreachTarget[];
  updatedAt: string;
}

// ============================================================================
// Sonic Architects · Vibe Selectha Live & JUCE VST3/AU Plugin
// ============================================================================

export type VibeStateKind = 'idle' | 'zone' | 'groove' | 'clutter';

export interface VibeMasterParams {
  enabled: boolean;
  matchLevel: boolean;
  autoDeclutter: boolean;
  preset: 'liquid' | 'roller' | 'gentle' | 'flat';
  subDb: number;
  mudCutDb: number;
  presenceDb: number;
  airDb: number;
  glue: number;
  drive: number;
  targetLufs: number;
}

export interface VibeCheckpoint {
  id: string;
  name: string;
  trackLabel: string;
  vibeState: VibeStateKind;
  bpm: number;
  lufsShort: number;
  declutterDb: number;
  note: string;
  masterParams: VibeMasterParams;
  createdAt: string;
}

export interface VibePluginMeta {
  pluginName: string;
  companyName: string;
  bundleId: string;
  manufacturerCode: string;
  pluginCode: string;
  version: string;
  formats: {
    vst3: boolean;
    au: boolean;
    standalone: boolean;
  };
  useHybridWebViewUi: boolean;
}

// ============================================================================
// Studio Maintenance: Health Check · Optimize · Bug Report
// ============================================================================

export interface StudioHealthAssetItem {
  relativePath: string;
  sizeBytes: number;
  kind: 'markdown' | 'prototype_html' | 'screenshot_png' | 'other';
  referencedInCode: boolean;
  canSafelyPrune: boolean;
  reason: string;
}

export interface StudioHealthReport {
  checkedAt: string;
  tokenCost: 0;
  overallStatus: 'healthy' | 'attention' | 'action_needed';
  markdownFiles: {
    count: number;
    totalBytes: number;
    items: Array<{ path: string; lines: number; bytes: number; note: string }>;
  };
  publicArtifacts: {
    totalCount: number;
    unreferencedCount: number;
    reclaimableBytes: number;
    items: StudioHealthAssetItem[];
  };
  tokenEfficiency: {
    leanTokenMode: boolean;
    callsToday: number;
    tokensToday: number;
    avgTokensPerCall: number;
    activeQuotaLocks: number;
    injectedLessonsCount: number;
    activeHiredCrewCount: number;
  };
  runtimeState: {
    runsCount: number;
    oversizedRunTracesCount: number;
    reclaimableRunBytes: number;
    historyCount: number;
    enginesCount: number;
    roadmapCount: number;
    stateFileBytes: number;
  };
  recommendations: Array<{
    id: string;
    severity: 'info' | 'warn';
    title: string;
    detail: string;
    optimizeAction?: 'pruneUnreferencedAssets' | 'enableLeanTokenMode' | 'compactRunHistory';
  }>;
}

export interface StudioAiDeepScanResult {
  scannedAt: string;
  model: string;
  summary: string;
  topFixes: Array<{
    title: string;
    impact: 'high' | 'medium' | 'low';
    action: string;
  }>;
}

export interface StudioOptimizeRequest {
  pruneUnreferencedAssets?: boolean;
  enableLeanTokenMode?: boolean;
  compactRunHistory?: boolean;
}

export interface StudioOptimizeResult {
  appliedAt: string;
  prunedFilesCount: number;
  prunedBytes: number;
  compactedRunsCount: number;
  compactedRunBytes: number;
  leanTokenModeEnabled: boolean;
  summary: string;
  state: StudioState;
}

export interface ClientRuntimeErrorEntry {
  id: string;
  timestamp: string;
  source: 'window_error' | 'unhandled_rejection' | 'api_error';
  message: string;
  detail?: string;
  view?: string;
}

export interface StudioBugReportPayload {
  generatedAt: string;
  appVersion: string;
  nodeVersion: string;
  uptimeSec: number;
  activeEnginesCount: number;
  runsCount: number;
  roadmapCount: number;
  leanTokenMode: boolean;
  dailyQuota: {
    callsToday: number;
    tokensToday: number;
    dailyCallLimit: number;
    dailyTokenLimit: number;
  };
  activeQuotaLocks: Array<{ model: string; reason: string; resetsAt: string }>;
  recentFailedAiCalls: Array<{
    timestamp: string;
    operation: string;
    model: string;
    errorMessage: string;
  }>;
  connectedSocialGatesCount: number;
}


