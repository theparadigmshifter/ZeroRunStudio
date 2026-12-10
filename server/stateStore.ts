import fs from 'fs';
import path from 'path';
import type {
  AiBudgetConfig,
  AiUsageEntry,
  CaptionSegment,
  HistoryEntry,
  ModelQuotaLock,
  MusicDistributionState,
  OnlineChannelId,
  OnlinePublicationRecord,
  PipelineRun,
  ReviewStatus,
  StudioConfig,
  StudioState,
  VibeCheckpoint,
  WinnerEntry,
} from '../src/types.ts';
import { computeSocialConnectionSummary, getPublicSocialGates } from './socialGates.ts';
import { DEFAULT_CUSTOM_ENGINES, mergeCoreClientEngines } from '../src/lib/engineRegistry.ts';

export const DEFAULT_AI_BUDGET: AiBudgetConfig = {
  dailyCallLimit: 200,
  dailyTokenLimit: 500000,
  monthlyHardUsdCeiling: 0,
  paidFallbackOnFreeFail: true,
};

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'studio-state.json');
const QUOTA_LOCKS_FILE = path.join(DATA_DIR, 'model-quota-locks.json');

export function getActiveModelQuotaLocks(): Record<string, ModelQuotaLock> {
  ensureDataDir();
  if (!fs.existsSync(QUOTA_LOCKS_FILE)) return {};
  try {
    const raw = fs.readFileSync(QUOTA_LOCKS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, ModelQuotaLock>;
    const now = Date.now();
    const active: Record<string, ModelQuotaLock> = {};
    let changed = false;
    for (const [k, lock] of Object.entries(parsed ?? {})) {
      if (!lock || !lock.resetsAt) {
        changed = true;
        continue;
      }
      const exp = Date.parse(lock.resetsAt);
      if (Number.isFinite(exp) && exp > now) {
        active[k] = lock;
      } else {
        changed = true;
      }
    }
    if (changed) {
      fs.writeFileSync(QUOTA_LOCKS_FILE, JSON.stringify(active, null, 2), 'utf-8');
    }
    return active;
  } catch {
    return {};
  }
}

export function recordModelQuotaLock(lock: ModelQuotaLock): Record<string, ModelQuotaLock> {
  ensureDataDir();
  const current = getActiveModelQuotaLocks();
  const key = lock.model.toLowerCase();
  const existing = current[key];
  // Never downgrade an active 24h daily_quota lock with a short high_demand notice
  if (
    existing &&
    existing.reason === 'daily_quota' &&
    lock.reason === 'high_demand' &&
    Date.parse(existing.resetsAt) > Date.now()
  ) {
    return current;
  }
  const next: Record<string, ModelQuotaLock> = {
    ...current,
    [key]: { ...lock, model: key },
  };
  fs.writeFileSync(QUOTA_LOCKS_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

export function clearModelQuotaLock(model: string): Record<string, ModelQuotaLock> {
  ensureDataDir();
  const current = getActiveModelQuotaLocks();
  const key = model.toLowerCase();
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  fs.writeFileSync(QUOTA_LOCKS_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

const DEFAULT_REVENUE_GOALS = {
  monthlyGoalUsd: 1500,
  earningsByEngine: {
    satireCommentary: 0,
    vintageComic: 0,
    trendJacking: 0,
    seoDirectory: 0,
  },
  customEngineEarnings: {} as Record<string, number>,
  projectionScenario: 'base' as const,
  avgViewsPerPost: 4500,
  blendedRpmUsd: 2.4,
  streamAssumptions: {
    musicMonthlyStreams: 18000,
    musicBandcampUnits: 14,
    musicSyncDealsPerYear: 2,
    pluginMonthlyUnits: 18,
    pluginPriceUsd: 39,
  },
};

const DEFAULT_SOCIAL_AUTO_POST = {
  masterEnabled: false,
  youtubeShorts: false,
  xTwitter: false,
  threads: false,
  tiktok: false,
  beehiivNewsletter: false,
};

const NARRATECUE_INTEGRATED_AT = '2026-12-08T04:10:00.000Z';

const NARRATECUE_ROADMAP_UPGRADES: Record<
  string,
  {
    progressPercent: number;
    estimatedDuration: string;
    estimatedTokens: number;
    statusSummary: string;
    statusCompleted: string[];
    statusRemaining: string[];
    statusNextAction: string;
    statusCheckedAt: string;
  }
> = {
  'rm-v1': {
    progressPercent: 70,
    estimatedDuration: '4–6 hrs',
    estimatedTokens: 45000,
    statusSummary:
      'NarrateCue FFmpeg H.264/AAC MP4 renderer with burned-in libass (.ass) captions (9:16 & 16:9) and -14 LUFS audio is live. Next step is upgrading the visual background layer to rich multi-scene motion graphics and Ken Burns panel transitions.',
    statusCompleted: [
      'Server-side FFmpeg H.264/AAC MP4 export (/api/runs/:id/render-mp4) in 9:16 & 16:9',
      'Netflix & Shorts shaped subtitle engine with libass (.ass) burn-in captions',
      'Direct Export Broadcast .mp4 action in Playback Suite & Download menu',
    ],
    statusRemaining: [
      'Multi-scene animated motion-graphics compositor (Remotion or FFmpeg scene xfade)',
      'Animated comic panel Ken Burns zooms & custom AI visual frames inside MP4 render',
    ],
    statusNextAction:
      'Composite per-beat scene cards, animated panel frames, and FFmpeg xfade transitions into renderBroadcastMp4.',
    statusCheckedAt: NARRATECUE_INTEGRATED_AT,
  },
  'rm-v3': {
    progressPercent: 80,
    estimatedDuration: '3–4 hrs',
    estimatedTokens: 32000,
    statusSummary:
      'NarrateCue broadcast audio mastering chain is live: silence trim, pitch-preserving stretch, voice bus EQ/de-esser/compressor, sidechain-ducked ambient music bed, -14 LUFS loudnorm, Pronunciation Dictionary, and automated Audio QC.',
    statusCompleted: [
      'Two-pass EBU R128 -14 LUFS / -1 dBTP mastering (/api/audio/master)',
      'Voice bus EQ, 80Hz highpass, de-esser, compressor & sidechain-ducked ambient bed',
      'Automated Audio QC (clipping/clicks/dropouts/quiet + peak/RMS dB) & Pronunciation Dictionary',
    ],
    statusRemaining: [
      'Swap or layer procedural ambient bed with generative music tracks (Lyria 2 / ACE-Step)',
      'Add beat-synced SFX risers, hits, and whoosh transitions on scene cuts',
    ],
    statusNextAction:
      'Connect generative instrumental music stems (Lyria 2 / ACE-Step) into the existing sidechain ducking bus.',
    statusCheckedAt: NARRATECUE_INTEGRATED_AT,
  },
  'rm-v4': {
    progressPercent: 85,
    estimatedDuration: '2–3 hrs',
    estimatedTokens: 24000,
    statusSummary:
      'Playback Suite now includes Studio VO with Pronunciation overrides, Audio QC, -14 LUFS mastering, Broadcast MP4/ZIP export, and Pre-Delivery Approval Gate. Remaining work is persisting rendered MP4 artifacts per run for instant replay.',
    statusCompleted: [
      'Voiceover Studio with Pronunciation Dictionary, Audio QC badge & -14 LUFS mastering',
      '1-click Broadcast MP4 & Native Broadcast ZIP export directly in Playback Suite',
      'Pre-Delivery Approval Gate (Approve & Lock) wired before external dispatch',
    ],
    statusRemaining: [
      'Persist rendered MP4 artifact URL/cache per run for instant in-suite MP4 playback',
      'Side-by-side revision diff when regenerating script beats after rejection',
    ],
    statusNextAction:
      'Cache rendered MP4 files per run ID so approved videos play back natively in an HTML5 video element.',
    statusCheckedAt: NARRATECUE_INTEGRATED_AT,
  },
};

const DEFAULT_ROADMAP_ITEMS = [
  {
    id: 'rm-v0-nc',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'NarrateCue Core Integration: -14 LUFS Broadcast Audio, QC, Pronunciation, Subtitles & MP4/ZIP',
    detail:
      'Ported NarrateCue modules into ZeroRun Studio: non-destructive Pronunciation Dictionary, automated Audio QC (clipping/clicks/dropouts/quiet), FFmpeg -14 LUFS voice bus mastering + sidechain-ducked ambient bed, Netflix/Shorts SRT/VTT/ASS subtitles, real H.264/AAC MP4 burn-in export, and native zero-dependency ZIP packs.',
    railOrStack: 'FFmpeg loudnorm/libass · Audio QC · Pronunciation Dict · Native zlib ZIP',
    status: 'done' as const,
    progressPercent: 100,
    statusSummary:
      'All NarrateCue Phase 0 audio mastering, QC, pronunciation, subtitle shaping, native ZIP, and FFmpeg H.264/AAC MP4 burn-in capabilities are live and verified end-to-end.',
    statusCompleted: [
      'Audio QC spot-checker + Pronunciation Dictionary (non-destructive TTS overrides)',
      'FFmpeg voice bus EQ/de-esser/compressor + sidechain-ducked bed + -14 LUFS loudnorm',
      'Netflix/Shorts SRT/VTT/ASS subtitle engine + Native ZIP + real H.264/AAC MP4 render',
    ],
    statusRemaining: [],
    statusNextAction: 'Shipped — build multi-scene motion graphics and generative music stems on top of this foundation.',
    statusCheckedAt: NARRATECUE_INTEGRATED_AT,
  },
  {
    id: 'rm-v1',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'Replace Static Slides with Real MP4 Motion-Graphics Render Worker (Fastest Path)',
    detail:
      'FFmpeg H.264/AAC MP4 export with burned-in libass ASS captions and -14 LUFS audio is live via NarrateCue; next upgrade is multi-scene motion graphics (Remotion / animated comic panel Ken Burns transitions) at $0.00/render.',
    railOrStack: 'FFmpeg H.264/libass (Live) · Remotion / Multi-Scene xfade (Next)',
    status: 'paused' as const,
    pausedFromStatus: 'in_progress' as const,
    ...NARRATECUE_ROADMAP_UPGRADES['rm-v1'],
  },
  {
    id: 'rm-v2',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'Hybrid AI Video Clip Generator (Animation & Realistic B-Roll Router)',
    detail: 'Route 3-5 hero beats per video through open-source Wan 2.2 / LTX-Video / HunyuanVideo (self-hosted GPU ~$0.06-$0.18/vid) or Google Veo 3.1 Fast (~$0.40-$1.20/vid), composited seamlessly inside Remotion.',
    railOrStack: 'Veo 3.1 Fast · Wan 2.2 · LTX-Video · Kling · Modal/RunPod',
    status: 'planned' as const,
  },
  {
    id: 'rm-v3',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'Automated Music Bed, SFX & Broadcast Voiceover Mixing Chain',
    detail:
      'FFmpeg voice bus EQ/de-esser/compressor, sidechain-ducked procedural ambient bed, -14 LUFS mastering, Audio QC & Pronunciation Dictionary are live; next add Lyria 2 / ACE-Step generative music stems and beat-synced SFX.',
    railOrStack: 'FFmpeg loudnorm/sidechain (Live) · Lyria 2 · ACE-Step · Beat SFX (Next)',
    status: 'paused' as const,
    pausedFromStatus: 'in_progress' as const,
    ...NARRATECUE_ROADMAP_UPGRADES['rm-v3'],
  },
  {
    id: 'rm-v4',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: '1-Click Render Queue -> Human Pre-Publish Video Approval Gate',
    detail:
      'Playback Suite now runs Studio VO + Audio QC + -14 LUFS Mastering + Broadcast MP4/ZIP export + Pre-Delivery Gate; next persist rendered MP4s per run for instant native replay and revision diffs.',
    railOrStack: 'Broadcast MP4/ZIP (Live) · MP4 Artifact Cache · Revision Diff (Next)',
    status: 'paused' as const,
    pausedFromStatus: 'in_progress' as const,
    ...NARRATECUE_ROADMAP_UPGRADES['rm-v4'],
  },
  {
    id: 'rm-v5',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'Automated Multi-Channel Upload & Pinned Affiliate Funnel (YT Shorts, TikTok, Reels)',
    detail: 'Push approved MP4s directly to YouTube Shorts (Data API v3 + auto pinned comment), TikTok Content Posting API, and Meta Reels / Buffer with per-channel scheduling and Kill-Switch protection.',
    railOrStack: 'YouTube Data API v3 · TikTok Posting API · Meta Graph / Buffer',
    status: 'planned' as const,
  },
  {
    id: 'rm-21',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'Next Up: Parallax Virtual Studio Office Homepage (Crew at Desks & Walking Around)',
    detail: 'Transform the Studio homepage into a layered parallax virtual office where every core and hired agent sits at their desk, sips espresso, walks between the Writers Room and Screening Room, and shows speech bubbles of live tasks.',
    railOrStack: 'Multi-Layer Parallax SVG/Canvas · Live Agent Status & Click-to-Inspect',
    status: 'planned' as const,
  },
  {
    id: 'rm-22',
    phase: 'Phase 0 · Top Priority · Video Instead of Slides' as const,
    title: 'North-Star App Feel: "Playing Zelda to Make Money" Gamified Studio Loop',
    detail: 'Design the entire studio like an adventure RPG: scout trend quests on the map, recruit quirky party members with special abilities, forge viral video artifacts, clear boss Critic Gates, and collect real revenue chests toward your monthly goal.',
    railOrStack: 'Quest Map · Party Recruitment · XP & Revenue Chests · Audio Chimes',
    status: 'planned' as const,
  },
  {
    id: 'rm-1',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: 'Zero-key Reddit & Hacker News Trend Scout',
    detail: 'Live .json and Firebase API ingestion with 48-hour SHA1 topic deduplication.',
    railOrStack: 'Express Proxy · history.json',
    status: 'done' as const,
  },
  {
    id: 'rm-2',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: '4 Parallel Gemini Multi-Agent Engines & Critic Gate',
    detail: 'Satire Commentary, Vintage Comic, Trend-Jacking Bot, and SEO Directories with >= 8/10 rewrite gate.',
    railOrStack: 'Gemini 4 Hydrogen + 3.1 Flash Lite',
    status: 'done' as const,
  },
  {
    id: 'rm-3',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: 'GitHub Actions Cron, Google Drive Sync & Projections',
    detail: 'Autonomous scheduled rendering workflows, Drive ledger backups, and 12-month revenue projections.',
    railOrStack: 'GitHub Actions · edge-tts · FFmpeg · Drive API',
    status: 'done' as const,
  },
  {
    id: 'rm-4',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: 'First Live YouTube Shorts OAuth Auto-Upload',
    detail: 'Authorize YOUTUBE_TOKEN_JSON secret in GitHub repo for hands-free Shorts publishing + pinned affiliate comments.',
    railOrStack: 'YouTube Data API v3',
    status: 'paused' as const,
    pausedFromStatus: 'in_progress' as const,
    progressPercent: 35,
  },
  {
    id: 'rm-5',
    phase: 'Phase 2 · Revenue Retrieval' as const,
    title: 'Output Chain: Automated Payout & Commission Ingestion',
    detail: 'Pull realized payouts from YouTube AdSense, Amazon Associates, Beehiiv Boosts, and Gumroad/Printful into treasury_ledger.json.',
    railOrStack: 'Stripe Connect · Mercury / Wise Webhooks',
    status: 'planned' as const,
  },
  {
    id: 'rm-6',
    phase: 'Phase 2 · Revenue Retrieval' as const,
    title: 'Automated Profit Split & Live Earnings Sync',
    detail: 'Auto-tag net realized payouts (70% Owner Reserve / 30% Growth Pool) and sync directly to the Overview goal tracker.',
    railOrStack: 'Treasury Ledger · Overview API',
    status: 'planned' as const,
  },
  {
    id: 'rm-7',
    phase: 'Phase 3 · Funds Management' as const,
    title: 'Input Chain: Guarded Virtual Card Budgets for Agents',
    detail: 'Issue capped virtual cards per engine funded strictly from realized profits with hard daily/monthly ceilings.',
    railOrStack: 'Stripe Issuing · Privacy.com · PayPal Business',
    status: 'planned' as const,
  },
  {
    id: 'rm-8',
    phase: 'Phase 3 · Funds Management' as const,
    title: 'ROAS-Gated Campaign Boosts & Kill-Switch Freeze',
    detail: 'Treasury Guard agent boosts only proven winners.json performers on X/TikTok/Beehiiv and freezes all cards when Kill-Switch triggers.',
    railOrStack: 'Treasury Guard · Kill-Switch API',
    status: 'planned' as const,
  },
  {
    id: 'rm-9',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Colab Mode: Virtual Writers Room & Inline Co-Authoring',
    detail: 'Interactive split-canvas where you pitch rough hooks, vote on angles, rewrite beats alongside the Scriptwriter and Ruthless Critic, and lock human edits before rendering.',
    railOrStack: 'Multi-Agent Co-Pilot · Diff & Beat Editor',
    status: 'planned' as const,
  },
  {
    id: 'rm-10',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Live Brainstorm Table & Selectable Agent Personas',
    detail: 'Back-and-forth roundtable with Deadpan Critic, Vintage Historian, and Hook Surgeon personas, shared scratchpad notes, and 1-click export to the Playback Suite.',
    railOrStack: 'Gemini Session Context · winners.json',
    status: 'planned' as const,
  },
  {
    id: 'rm-14',
    phase: 'Phase 1 · Core $0 Engines' as const,
    title: '1-Click In-App Workflow Automation & Progress Bar (Free Tier)',
    detail: 'Run Scout -> Multi-Agent -> Playback Queue straight from the app with live SSE progress tracking and $0.00 Free Tier cost telemetry.',
    railOrStack: 'Express SSE · Gemini Free Tier',
    status: 'done' as const,
  },
  {
    id: 'rm-13',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Quality & Cost Tier Toggles (Free Tier live · Colab/Paid pending)',
    detail: 'Draft, Standard, and Cinema quality toggles live for Free Tier workflows; extending per-run token budgets to Colab Writers Room and paid Veo tiers next.',
    railOrStack: 'Model & Render Tier Router · Token Cap',
    status: 'paused' as const,
    pausedFromStatus: 'in_progress' as const,
    progressPercent: 65,
  },
  {
    id: 'rm-11',
    phase: 'Phase 5 · Cinema Craft & Exit Plan' as const,
    title: 'Cinema Craft Guide: Continuity, Pacing & Awesome Video Playbook',
    detail: 'In-app tips, tricks, and prompt templates for AI video continuity (seed/character locking), 2-second visual pattern interrupts, sound risers, and cinematic retention.',
    railOrStack: 'Veo / Gemini Omni · FFmpeg LUTs · Retention Guide',
    status: 'planned' as const,
  },
  {
    id: 'rm-12',
    phase: 'Phase 5 · Cinema Craft & Exit Plan' as const,
    title: 'Sales Agent & Monetized App Exit Strategy (Post-Revenue)',
    detail: 'After revenue streams pass verified 90-day testing, deploy an autonomous Sales Agent for outbound licensing, valuation proof decks (Acquire.com/Flippa), and buyer handoff.',
    railOrStack: 'Verified MRR Ledger · Acquire.com / Outbound Agent',
    status: 'planned' as const,
  },
  {
    id: 'rm-15',
    phase: 'Phase 6 · Automated Investment Engine' as const,
    title: 'Trend-to-Thesis Signal Feed (Content Agent -> Investment Agent)',
    detail: 'Routes high-conviction hardware, AI, gaming, and consumer momentum spikes spotted by Live Trend Scout and Content Agents into structured sector theses and watchlist catalysts.',
    railOrStack: 'Trend Scout · Sentiment Extractor · Catalyst Feed',
    status: 'planned' as const,
  },
  {
    id: 'rm-16',
    phase: 'Phase 6 · Automated Investment Engine' as const,
    title: 'Revenue-Funded Investment Planner & Guarded Execution',
    detail: 'Models automated DCA, index/sector ETF, and trend-weighted investment plans using a configurable percentage of realized studio revenue, paper-tested with max drawdown caps and Kill-Switch protection.',
    railOrStack: 'Treasury Profit Slice · Paper Sim · Alpaca / Broker API',
    status: 'planned' as const,
  },
  {
    id: 'rm-17',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Studio Agent Crew Funny Avatars & Distinct Personalities',
    detail: 'Illustrated character avatars, catchphrases, and personalities for every studio agent (Kuro, Margo, Vex, Pip, Bram, Zed, Nova, and more) across Execution Trace and Overview.',
    railOrStack: 'Agent Crew Registry · Custom Character SVGs',
    status: 'done' as const,
  },
  {
    id: 'rm-18',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Company Directory: Full Agent Profiles, Stats & Org Chart',
    detail: 'Dedicated "Company" page showcasing full team member profiles, historical critic pass-rates, prompt tuning sliders, and custom studio crew hiring.',
    railOrStack: 'Company Profiles View · Per-Agent Telemetry',
    status: 'planned' as const,
  },
  {
    id: 'rm-19',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Reference Input Chain (Text, Links & Moodboard Images)',
    detail: 'Feed brand notes, reference copy, URLs, and visual moodboard images into Sub-Agent 0 so Writers and the Creative Director stay locked to your campaign inspiration.',
    railOrStack: 'Multimodal Gemini Brief Distiller · Studio Input Chain',
    status: 'done' as const,
  },
  {
    id: 'rm-20',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Gamified Agent Recruitment & Interview Room (Studio-in-a-Box)',
    detail: 'Post an open studio role (e.g., "Writer with experience in music"), interview 3 virtual applicants with custom avatars, resumes, and live Q&A pitches, and hire specialists directly into your Writers and Producer rooms.',
    railOrStack: 'Gemini Casting Engine · Active Crew Prompt Injection',
    status: 'done' as const,
  },
  {
    id: 'rm-23',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Way Down the Line: Live Video Chat & Real-Time Interactive Calls with Studio Teammates',
    detail: 'Hop on a live face-to-face video & voice call with your writers, creative director, and hired specialists (e.g. the 05. MUSIC crew) to brainstorm hooks, review cuts together in real time, and direct edits by voice.',
    railOrStack: 'Gemini Live API · Real-Time Animated Avatars · WebRTC Voice/Video',
    status: 'planned' as const,
  },
  {
    id: 'rm-24',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Client Research & Agency Servicing Chain (Brief -> Strategy Plan -> Content Pack)',
    detail: 'Hand your studio team a client name, website, or industry brief and have them research the brand, audience, and competitors, build a complete content & monetization servicing plan, and generate a ready-to-pitch campaign pack.',
    railOrStack: 'Research Scout + Strategist + Multi-Engine Content Packager',
    status: 'planned' as const,
  },
  {
    id: 'rm-25',
    phase: 'Phase 5 · Cinema Craft & Exit Plan' as const,
    title: 'Competitive Intelligence & Platform Benchmarking (Similar Apps, Realistic Projections & Playbook Tips)',
    detail: 'Research existing AI media studios, faceless video automation platforms, and creator agency tools to compare workflows, gather UX/feature inspiration, calibrate realistic RPM and growth projections, and surface proven tips & tricks.',
    railOrStack: 'Gemini Search Grounding · Benchmark Matrix · Projection Calibrator',
    status: 'planned' as const,
  },
  {
    id: 'rm-26',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Rename Video Playback Suite to "Editing Room" with Live Producing Agent',
    detail: 'Rebrand the Video Playback Suite into a tactile Editing Room where the exact writer, creative director, or hired specialist who made the cut sits right beside the timeline so you can chat, request punch-ups, swap pacing, and regenerate beats live.',
    railOrStack: 'Interactive Agent Co-Editor · Timeline Directives · Live Cut Regeneration',
    status: 'planned' as const,
  },
  {
    id: 'rm-27',
    phase: 'Phase 5 · Cinema Craft & Exit Plan' as const,
    title: 'Way Down the Road: Futuristic Control-Room Virtual Studio Visual Overhaul',
    detail: 'Upgrade the interactive parallax virtual studio into a sleek futuristic mission-control room with holographic monitors, ambient desk lighting, and crew stations inspired by https://stockcake.com/i/futuristic-control-room_2269326_1403231.',
    railOrStack: 'Visual Ref: stockcake.com/i/futuristic-control-room_2269326_1403231 · Parallax 3D/WebGL',
    status: 'planned' as const,
  },
  {
    id: 'rm-28',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'HR Department · Studio Team & Agent People Operations',
    detail: 'Dedicated HR hub to manage core and hired studio team members: onboard new specialists, assign departments & engines, review Critic scorecards and workload balance, promote or reassign roles, toggle standby/PTO status, and offboard underperforming personas.',
    railOrStack: 'HR Roster Hub · Onboarding & Performance Reviews · Role Reassignment & Standby Controls',
    status: 'planned' as const,
  },
  {
    id: 'rm-29',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Location-Based Idea & Lead Scout (Local Places, Emails, Socials & Links)',
    detail: 'Search any city, neighborhood, or region to discover local businesses, events, public contact emails, social handles, and website links — automatically turning local intel into hyper-local video ideas, outreach pitches, and sponsorship/affiliate angles.',
    railOrStack: 'Google Maps / Places Grounding · Public Contact & Social Link Extractor · Local Campaign Ideator',
    status: 'planned' as const,
  },
  {
    id: 'rm-30',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Interactive Hover Tips & Contextual Guided Tutorials (Follow-Along Coach)',
    detail: 'Smart hover tooltips across controls plus lightweight, toggleable step-by-step walkthrough tutorials that follow the user across engines, Moodboard, Roadmap, and Editing Room to explain workflows without blocking power users.',
    railOrStack: 'Contextual Tooltip Registry · Spotlight Tour Engine · Dismissible Per-View Progress',
    status: 'planned' as const,
  },
  {
    id: 'rm-31',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    title: 'Retrain & Rename Studio Crew for Cross-Functional Max Performance',
    detail: 'Retrain and rename the current studio crew so pending roadmap tasks ship faster with higher quality inside token budgets — every agent is a deep specialist in their primary department/field, can wear multiple hats across adjacent roles, and shares structured handoffs across the whole team for max performance.',
    railOrStack: 'Cross-Trained Agent Personas · Shared Handoff Protocol · Token-Lean Multi-Hat Routing',
    status: 'paused' as const,
    pausedFromStatus: 'do_now' as const,
  },
  {
    id: 'rm-32',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'zerorun-core',
    title: 'Client-Scoped Roadmaps & Main ZeroRun Client Filter View',
    detail: 'Separate client-specific roadmap milestones into dedicated Client Roadmap tabs inside each client workspace while keeping every item visible and filterable by client on the main ZeroRun App Roadmap.',
    railOrStack: 'Client Roadmap Tabs · Main Roadmap Client Filter · Firestore clientId Sync',
    status: 'done' as const,
  },
  {
    id: 'rm-sonic-studioone',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'sonic-architects',
    title: 'Vibe Selectha × PreSonus Studio One VST3/AU Integration Plan',
    detail: 'Compile the JUCE 8 VST3/AU scaffold from Sonic Architects, validate insert-chain audio routing & host APVTS automation inside PreSonus Studio One, verify .mid arrangement marker drag-and-drop, and test .vibe session checkpoint handoff.',
    railOrStack: 'JUCE 8 CMake VST3/AU · PreSonus Studio One Host Matrix · APVTS & .vibe Manifest',
    status: 'paused' as const,
    pausedFromStatus: 'do_now' as const,
  },
  {
    id: 'rm-sonic-beta',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'sonic-architects',
    title: 'Sonic Architects · 30-Producer DnB Beta Cohort & "Stop Adding Stuff" Launch',
    detail: 'Recruit 30 Drum & Bass producers across Studio One, Ableton, and FL Studio to validate Vibe Selectha Live clutter detection, fair loudness-matched A/B, and OBS Clean Capture clips.',
    railOrStack: 'Sonic Architects Marketing Engine · OBS Clean Capture · Beta Intake',
    status: 'planned' as const,
  },
  {
    id: 'rm-dnb-chain',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'paradigm-shifter-dnb',
    title: 'Paradigm Shifter DnB · Full Release Chain (Spotify Editorial, TikTok Hooks, Bandcamp VIP & Sync)',
    detail: 'Run every upcoming 174 BPM release through the 4-pillar readiness checklist, 28-day Spotify for Artists pitch window, 3 short-form hook clips, Bandcamp VIP stems, and one-stop sync outreach CRM.',
    railOrStack: 'Distribution Chain · Gemini Release Pack · Playlist & Sync Outreach CRM',
    status: 'paused' as const,
    pausedFromStatus: 'in_progress' as const,
  },
  {
    id: 'rm-33',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'zerorun-core',
    title: 'Code & MD Hygiene, App Responsiveness, Lean Token Usage & Studio Ops Triggers',
    detail: 'Audit and prune redundant or unnecessarily loaded Markdown/prototype assets, lazy-load heavy panels for snappy responsiveness, trim AI prompt token payloads, and add quick-action triggers (Health Check / Optimize / Bug Report) to run diagnostics and capture structured issue bundles.',
    railOrStack: 'React.lazy Code Splitting · Prompt Token Trimmer · MD Asset Audit · Studio Ops Bar',
    status: 'done' as const,
  },
  {
    id: 'rm-34',
    phase: 'Phase 2 · Revenue Retrieval' as const,
    clientId: 'zerorun-core',
    title: 'Update 12-Month Modeled Projections for New Live Dev Features',
    detail: 'Upgrade the 12-Month Modeled Projection engine and Earnings Tracker to incorporate all live studio revenue streams—05. MUSIC gear affiliates, 06. Paradigm Shifter DnB (Spotify streams, Bandcamp VIPs, sync placements), 07. Sonic Architects (Vibe Selectha VST3/AU plugin licenses), and custom client engines.',
    railOrStack: 'Multi-Stream RevenueProjections · Live Release & Engine Sync · Scenario Matrix',
    status: 'done' as const,
  },
  {
    id: 'rm-35',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'zerorun-core',
    title: 'Video Watch-Folder Ideation & Integration Planner (Dev & Production)',
    detail: 'Point ZeroRun Studio at a local or Drive folder of user-downloaded videos as a live watch folder; automatically detect new clips, analyze them with multimodal Gemini video understanding, extract both product/dev ideas and content-production concepts, and present a prioritized integration plan ready to promote into client roadmaps or engines.',
    railOrStack: 'Watch Folder Scanner · Gemini Multimodal Video Analysis · Dev & Production Plan Generator',
    status: 'planned' as const,
  },
  {
    id: 'rm-36',
    phase: 'Phase 4 · Colab & Writers Room' as const,
    clientId: 'paradigm-shifter-dnb',
    title: '"Make Music While I Make Money" · DAW Command Center & Studio One Archive Track Builder',
    detail: 'Turn PreSonus Studio One into the studio command center: index archived Studio One projects & stems from local/Drive archives to assemble owned tracks for Paradigm Shifter DnB and ZeroRun content beds while monitoring live content & revenue workflows alongside Vibe Selectha.',
    railOrStack: 'Studio One Archive Indexer · Owned Catalog Stem Builder · DAW Companion Bridge',
    status: 'planned' as const,
  },
];

const DEFAULT_ROADMAP_ESTIMATES: Record<
  string,
  { estimatedDuration: string; estimatedTokens: number; progressPercent?: number }
> = {
  'rm-v0-nc': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-v1': { estimatedDuration: '4–6 hrs', estimatedTokens: 45000, progressPercent: 70 },
  'rm-v2': { estimatedDuration: '2–3 days', estimatedTokens: 120000 },
  'rm-v3': { estimatedDuration: '3–4 hrs', estimatedTokens: 32000, progressPercent: 80 },
  'rm-v4': { estimatedDuration: '2–3 hrs', estimatedTokens: 24000, progressPercent: 85 },
  'rm-v5': { estimatedDuration: '1–2 days', estimatedTokens: 90000 },
  'rm-21': { estimatedDuration: '4–6 hrs', estimatedTokens: 55000 },
  'rm-22': { estimatedDuration: '2–3 days', estimatedTokens: 110000 },
  'rm-1': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-2': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-3': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-4': { estimatedDuration: '4–6 hrs', estimatedTokens: 45000, progressPercent: 35 },
  'rm-5': { estimatedDuration: '1–2 days', estimatedTokens: 80000 },
  'rm-6': { estimatedDuration: '4–6 hrs', estimatedTokens: 48000 },
  'rm-7': { estimatedDuration: '2–3 days', estimatedTokens: 95000 },
  'rm-8': { estimatedDuration: '1 day', estimatedTokens: 65000 },
  'rm-9': { estimatedDuration: '1–2 days', estimatedTokens: 115000 },
  'rm-10': { estimatedDuration: '6–8 hrs', estimatedTokens: 70000 },
  'rm-14': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-13': { estimatedDuration: '3–5 hrs', estimatedTokens: 38000, progressPercent: 65 },
  'rm-11': { estimatedDuration: '3–4 hrs', estimatedTokens: 40000 },
  'rm-12': { estimatedDuration: '2–3 days', estimatedTokens: 105000 },
  'rm-15': { estimatedDuration: '1 day', estimatedTokens: 72000 },
  'rm-16': { estimatedDuration: '2–3 days', estimatedTokens: 125000 },
  'rm-17': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-18': { estimatedDuration: '4–6 hrs', estimatedTokens: 52000 },
  'rm-19': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-20': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-23': { estimatedDuration: '3–5 days', estimatedTokens: 180000 },
  'rm-24': { estimatedDuration: '1–2 days', estimatedTokens: 95000 },
  'rm-25': { estimatedDuration: '4–6 hrs', estimatedTokens: 60000 },
  'rm-26': { estimatedDuration: '4–6 hrs', estimatedTokens: 58000 },
  'rm-27': { estimatedDuration: '2–4 days', estimatedTokens: 140000 },
  'rm-28': { estimatedDuration: '1–2 days', estimatedTokens: 82000 },
  'rm-29': { estimatedDuration: '1–2 days', estimatedTokens: 88000 },
  'rm-30': { estimatedDuration: '6–10 hrs', estimatedTokens: 64000 },
  'rm-31': { estimatedDuration: '4–6 hrs', estimatedTokens: 52000 },
  'rm-32': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-sonic-studioone': { estimatedDuration: '1–2 days', estimatedTokens: 60000, progressPercent: 35 },
  'rm-sonic-beta': { estimatedDuration: '1–2 days', estimatedTokens: 55000 },
  'rm-dnb-chain': { estimatedDuration: '4–6 hrs', estimatedTokens: 42000, progressPercent: 55 },
  'rm-33': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-34': { estimatedDuration: 'Shipped', estimatedTokens: 0, progressPercent: 100 },
  'rm-35': { estimatedDuration: '1–2 days', estimatedTokens: 85000 },
  'rm-36': { estimatedDuration: '2–3 days', estimatedTokens: 95000 },
};

const ENRICHED_DEFAULT_ROADMAP_ITEMS = DEFAULT_ROADMAP_ITEMS.map((item) => {
  const est = DEFAULT_ROADMAP_ESTIMATES[item.id];
  return est
    ? {
        ...item,
        estimatedDuration: est.estimatedDuration,
        estimatedTokens: est.estimatedTokens,
        ...(typeof est.progressPercent === 'number'
          ? { progressPercent: est.progressPercent }
          : {}),
      }
    : item;
});

const DEFAULT_CONFIG: StudioConfig = {
  killSwitchActive: false,
  dailyPostCap: 3,
  cronJitterMinutes: 18,
  cronIntervalHours: 6,
  subreddits: ['GTA6', 'gaming', 'nvidia', 'todayilearned'],
  affiliates: {
    amazonTag: 'zerorun-20',
    humblePartnerUrl: 'https://www.humblebundle.com/?partner=zerorun',
    beehiivNewsletterUrl: 'https://zerorun-dispatch.beehiiv.com/subscribe',
    printfulStoreUrl: 'https://zerorun-prints.gumroad.com',
    startupWaitlistUrl: 'https://yourstartup.example.com/waitlist',
  },
  voiceName: 'en-US-ChristopherNeural',
  voiceRate: '+8%',
  revenueGoals: DEFAULT_REVENUE_GOALS,
  socialAutoPost: DEFAULT_SOCIAL_AUTO_POST,
  aiBudget: DEFAULT_AI_BUDGET,
  defaultQualityTier: 'standard',
  roadmapItems: ENRICHED_DEFAULT_ROADMAP_ITEMS,
  hiredAgents: [],
  customEngines: DEFAULT_CUSTOM_ENGINES,
  engineOverrides: {},
  rejectedLessons: [],
};

const DEFAULT_WINNERS: WinnerEntry[] = [
  {
    id: 'win-seed-1',
    engineId: 'satire-commentary',
    hook: 'Rockstar just confirmed Vice City puddles reflect ray-traced flamingos, yet my 2019 GPU started sweating just reading the press release.',
    scriptSnippet:
      'Keep sentences clipped, contrast absurd marketing buzzwords against real gamer hardware pain, and land a dry final punchline.',
    criticScore: 9,
    notes: 'High retention on hardware vs trailer hype contrast',
    addedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'win-seed-2',
    engineId: 'trend-jacking',
    hook: 'Every AI wrapper launch thread starts with "We rebuilt spreadsheets from first principles" and ends with a $49/mo Notion template.',
    scriptSnippet:
      'Call out industry tropes with surgical precision in under 210 characters—zero hashtags.',
    criticScore: 9,
    notes: 'Strong repost velocity on Hacker News / X crossovers',
    addedAt: '2026-12-02T14:30:00.000Z',
  },
];

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function clampAiBudget(input?: Partial<AiBudgetConfig>, fallback: AiBudgetConfig = DEFAULT_AI_BUDGET): AiBudgetConfig {
  const dailyCallLimit = Math.max(
    1,
    Math.min(500, Math.round(Number(input?.dailyCallLimit ?? fallback.dailyCallLimit) || fallback.dailyCallLimit))
  );
  const dailyTokenLimit = Math.max(
    5000,
    Math.min(
      5000000,
      Math.round(Number(input?.dailyTokenLimit ?? fallback.dailyTokenLimit) || fallback.dailyTokenLimit)
    )
  );
  const monthlyHardUsdCeiling = Math.max(
    0,
    Math.min(
      1000,
      Number(Number(input?.monthlyHardUsdCeiling ?? fallback.monthlyHardUsdCeiling).toFixed(2)) || 0
    )
  );
  const paidFallbackOnFreeFail =
    typeof input?.paidFallbackOnFreeFail === 'boolean'
      ? input.paidFallbackOnFreeFail
      : Boolean(fallback.paidFallbackOnFreeFail);
  const leanTokenMode =
    typeof input?.leanTokenMode === 'boolean'
      ? input.leanTokenMode
      : Boolean(fallback.leanTokenMode);
  return {
    dailyCallLimit,
    dailyTokenLimit,
    monthlyHardUsdCeiling,
    paidFallbackOnFreeFail,
    leanTokenMode,
  };
}

function normalizePipelineRun(run: PipelineRun, voiceName: string): PipelineRun {
  const defaultStatus: ReviewStatus =
    run.reviewStatus ?? (run.status === 'aborted' ? 'draft' : 'needs_review');
  const isVideo =
    run.artifact?.kind === 'satire-commentary' || run.artifact?.kind === 'vintage-comic';
  const syntheticVoiceLabel =
    run.syntheticVoiceLabel ?? (isVideo ? `Synthetic Preview TTS (${voiceName})` : undefined);
  const reviewLog =
    Array.isArray(run.reviewLog) && run.reviewLog.length > 0
      ? run.reviewLog
      : [
          {
            timestamp: run.createdAt,
            action: 'generated' as const,
            toStatus: defaultStatus,
            note: `Generated by ${run.agentSteps?.[0]?.model ?? 'Gemini'} (${run.finalScore}/10 Critic score)`,
          },
        ];

  return {
    ...run,
    reviewStatus: defaultStatus,
    revision: typeof run.revision === 'number' && run.revision >= 1 ? run.revision : 1,
    editedByHuman: Boolean(run.editedByHuman),
    syntheticVoiceLabel,
    reviewLog,
  };
}

function rebuildCaptionSegments(script: string, rateStr: string): CaptionSegment[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  const speedMultiplier = rateStr.includes('+8') ? 1.08 : 1.0;
  const secPerWord = 0.36 / speedMultiplier;
  let cursor = 0;
  return words.map((word) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + secPerWord).toFixed(2));
    cursor += secPerWord;
    return { word, startSec, endSec };
  });
}

export function loadStudioState(): StudioState {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial: StudioState = {
      config: DEFAULT_CONFIG,
      winners: DEFAULT_WINNERS,
      history: [],
      runs: [],
      aiUsageLog: [],
    };
    fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return {
      ...initial,
      socialGates: getPublicSocialGates(),
      modelQuotaLocks: getActiveModelQuotaLocks(),
    };
  }

  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StudioState>;
    const gates = getPublicSocialGates();
    const anyConnected = gates.some((g) => g.connected);
    const mergedSocialAutoPost = {
      ...DEFAULT_SOCIAL_AUTO_POST,
      ...(parsed.config?.socialAutoPost ?? {}),
    };
    if (!anyConnected) {
      mergedSocialAutoPost.masterEnabled = false;
    }

    const mergedConfig: StudioConfig = {
      ...DEFAULT_CONFIG,
      ...(parsed.config ?? {}),
      affiliates: {
        ...DEFAULT_CONFIG.affiliates,
        ...(parsed.config?.affiliates ?? {}),
      },
      revenueGoals: {
        ...DEFAULT_REVENUE_GOALS,
        ...(parsed.config?.revenueGoals ?? {}),
        earningsByEngine: {
          ...DEFAULT_REVENUE_GOALS.earningsByEngine,
          ...(parsed.config?.revenueGoals?.earningsByEngine ?? {}),
        },
        customEngineEarnings: {
          ...(parsed.config?.revenueGoals?.customEngineEarnings ?? {}),
        },
        streamAssumptions: {
          ...DEFAULT_REVENUE_GOALS.streamAssumptions,
          ...(parsed.config?.revenueGoals?.streamAssumptions ?? {}),
        },
      },
      socialAutoPost: mergedSocialAutoPost,
      aiBudget: (() => {
        const clamped = clampAiBudget(parsed.config?.aiBudget, DEFAULT_AI_BUDGET);
        // Auto-upgrade legacy 40-call default so batch roadmap audits don't stall on old defaults
        if (clamped.dailyCallLimit === 40) {
          clamped.dailyCallLimit = DEFAULT_AI_BUDGET.dailyCallLimit;
        }
        if (clamped.dailyTokenLimit === 250000) {
          clamped.dailyTokenLimit = DEFAULT_AI_BUDGET.dailyTokenLimit;
        }
        return clamped;
      })(),
      roadmapItems: (() => {
        const existing = Array.isArray(parsed.config?.roadmapItems)
          ? parsed.config.roadmapItems
          : [];
        if (existing.length === 0) return ENRICHED_DEFAULT_ROADMAP_ITEMS;
        const needsNarrateCueSync = !existing.some((item) => item.id === 'rm-v0-nc');
        const defaultById = new Map(
          ENRICHED_DEFAULT_ROADMAP_ITEMS.map((def) => [def.id, def])
        );
        const hydrated = existing.map((item) => {
          const est = DEFAULT_ROADMAP_ESTIMATES[item.id];
          const next = { ...item };
          if (needsNarrateCueSync) {
            const ncUpgrade = NARRATECUE_ROADMAP_UPGRADES[item.id];
            const def = defaultById.get(item.id);
            if (ncUpgrade && next.status !== 'done') {
              next.detail = def?.detail ?? next.detail;
              next.railOrStack = def?.railOrStack ?? next.railOrStack;
              next.progressPercent = Math.max(
                typeof next.progressPercent === 'number' ? next.progressPercent : 0,
                ncUpgrade.progressPercent
              );
              next.estimatedDuration = ncUpgrade.estimatedDuration;
              next.estimatedTokens = ncUpgrade.estimatedTokens;
              next.statusSummary = ncUpgrade.statusSummary;
              next.statusCompleted = ncUpgrade.statusCompleted;
              next.statusRemaining = ncUpgrade.statusRemaining;
              next.statusNextAction = ncUpgrade.statusNextAction;
              next.statusCheckedAt = ncUpgrade.statusCheckedAt;
            }
          }
          if (typeof next.progressPercent !== 'number') {
            if (typeof est?.progressPercent === 'number') {
              next.progressPercent = est.progressPercent;
            } else if (next.status === 'done') {
              next.progressPercent = 100;
            }
          }
          if (!next.estimatedDuration) {
            next.estimatedDuration =
              est?.estimatedDuration ?? (next.status === 'done' ? 'Shipped' : '2–4 hrs');
          }
          if (typeof next.estimatedTokens !== 'number') {
            next.estimatedTokens =
              est?.estimatedTokens ?? (next.status === 'done' ? 0 : 35000);
          }
          if ((next.id === 'rm-33' || next.id === 'rm-34') && next.status === 'planned') {
            next.status = 'done';
            next.progressPercent = 100;
            next.estimatedDuration = 'Shipped';
            next.estimatedTokens = 0;
          }
          return next;
        });
        const existingIds = new Set(hydrated.map((item) => item.id));
        const missingDefaults = ENRICHED_DEFAULT_ROADMAP_ITEMS.filter(
          (def) => !existingIds.has(def.id)
        );
        const ncShipped = missingDefaults.filter((d) => d.id === 'rm-v0-nc');
        const otherMissing = missingDefaults.filter((d) => d.id !== 'rm-v0-nc');
        return [...ncShipped, ...hydrated, ...otherMissing];
      })(),
      hiredAgents: Array.isArray(parsed.config?.hiredAgents)
        ? parsed.config.hiredAgents
        : [],
      customEngines: Array.isArray(parsed.config?.customEngines)
        ? mergeCoreClientEngines(parsed.config.customEngines)
        : DEFAULT_CUSTOM_ENGINES,
      engineOverrides:
        parsed.config?.engineOverrides && typeof parsed.config.engineOverrides === 'object'
          ? parsed.config.engineOverrides
          : {},
      engineOrder: Array.isArray(parsed.config?.engineOrder)
        ? parsed.config.engineOrder
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .slice(0, 30)
        : [],
      rejectedLessons: Array.isArray(parsed.config?.rejectedLessons)
        ? parsed.config.rejectedLessons.slice(0, 40)
        : [],
    };

    const nowMs = Date.now();
    const rawRuns = Array.isArray(parsed.runs)
      ? parsed.runs.map((r) => normalizePipelineRun(r, mergedConfig.voiceName))
      : [];
    const normalizedRuns = rawRuns.filter((r) => {
      if (!r.trashedAt) return true;
      const expMs = r.trashExpiresAt
        ? Date.parse(r.trashExpiresAt)
        : Date.parse(r.trashedAt) + 3 * 24 * 60 * 60 * 1000;
      return !Number.isFinite(expMs) || nowMs < expMs;
    });

    const loadedState: StudioState = {
      config: mergedConfig,
      winners: Array.isArray(parsed.winners) ? parsed.winners : DEFAULT_WINNERS,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      runs: normalizedRuns,
      aiUsageLog: Array.isArray(parsed.aiUsageLog) ? parsed.aiUsageLog : [],
      socialGates: gates,
      modelQuotaLocks: getActiveModelQuotaLocks(),
    };

    if (normalizedRuns.length !== rawRuns.length) {
      saveStudioState(loadedState);
    }

    return loadedState;
  } catch {
    return {
      config: DEFAULT_CONFIG,
      winners: DEFAULT_WINNERS,
      history: [],
      runs: [],
      aiUsageLog: [],
      socialGates: getPublicSocialGates(),
      modelQuotaLocks: getActiveModelQuotaLocks(),
    };
  }
}

export function saveStudioState(state: StudioState): StudioState {
  ensureDataDir();
  const { socialGates: _omit, modelQuotaLocks: _omitLocks, ...persistable } = state;
  fs.writeFileSync(STATE_FILE, JSON.stringify(persistable, null, 2), 'utf-8');
  return {
    ...persistable,
    socialGates: getPublicSocialGates(),
    modelQuotaLocks: getActiveModelQuotaLocks(),
  };
}

export function updateStudioConfig(nextConfig: Partial<StudioConfig>): StudioState {
  const current = loadStudioState();
  const nextSocial = {
    ...current.config.socialAutoPost,
    ...(nextConfig.socialAutoPost ?? {}),
  };
  const { connectedCount } = computeSocialConnectionSummary(nextSocial);
  if (connectedCount === 0) {
    nextSocial.masterEnabled = false;
  }
  const updated: StudioState = {
    ...current,
    config: {
      ...current.config,
      ...nextConfig,
      affiliates: {
        ...current.config.affiliates,
        ...(nextConfig.affiliates ?? {}),
      },
      revenueGoals: {
        ...current.config.revenueGoals,
        ...(nextConfig.revenueGoals ?? {}),
        earningsByEngine: {
          ...current.config.revenueGoals.earningsByEngine,
          ...(nextConfig.revenueGoals?.earningsByEngine ?? {}),
        },
        customEngineEarnings: {
          ...(current.config.revenueGoals.customEngineEarnings ?? {}),
          ...(nextConfig.revenueGoals?.customEngineEarnings ?? {}),
        },
        streamAssumptions: {
          ...DEFAULT_REVENUE_GOALS.streamAssumptions,
          ...(current.config.revenueGoals.streamAssumptions ?? {}),
          ...(nextConfig.revenueGoals?.streamAssumptions ?? {}),
        },
      },
      socialAutoPost: nextSocial,
      aiBudget: clampAiBudget(nextConfig.aiBudget, current.config.aiBudget ?? DEFAULT_AI_BUDGET),
      ...(nextConfig.engineOverrides !== undefined
        ? { engineOverrides: nextConfig.engineOverrides }
        : {}),
      ...(nextConfig.customEngines !== undefined
        ? { customEngines: nextConfig.customEngines }
        : {}),
      ...(nextConfig.engineOrder !== undefined
        ? {
            engineOrder: nextConfig.engineOrder
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .slice(0, 30),
          }
        : {}),
      ...(nextConfig.rejectedLessons !== undefined
        ? { rejectedLessons: nextConfig.rejectedLessons.slice(0, 40) }
        : {}),
    },
  };
  return saveStudioState(updated);
}

export function addWinnerEntry(entry: Omit<WinnerEntry, 'id' | 'addedAt'>): StudioState {
  const current = loadStudioState();
  const newWinner: WinnerEntry = {
    ...entry,
    id: `win-${Date.now()}`,
    addedAt: new Date().toISOString(),
  };
  const updated: StudioState = {
    ...current,
    winners: [newWinner, ...current.winners].slice(0, 40),
  };
  return saveStudioState(updated);
}

export function removeWinnerEntry(id: string): StudioState {
  const current = loadStudioState();
  const updated: StudioState = {
    ...current,
    winners: current.winners.filter((w) => w.id !== id),
  };
  return saveStudioState(updated);
}

export function appendHistoryEntry(entry: HistoryEntry): StudioState {
  const current = loadStudioState();
  const filtered = current.history.filter((h) => h.topicHash !== entry.topicHash);
  const updated: StudioState = {
    ...current,
    history: [entry, ...filtered].slice(0, 200),
  };
  return saveStudioState(updated);
}

export function removeHistoryEntry(topicHash: string): StudioState {
  const current = loadStudioState();
  const updated: StudioState = {
    ...current,
    history: current.history.filter((h) => h.topicHash !== topicHash),
  };
  return saveStudioState(updated);
}

export function clearHistoryEntries(): StudioState {
  const current = loadStudioState();
  return saveStudioState({ ...current, history: [] });
}

export function recordPipelineRun(run: PipelineRun): StudioState {
  const current = loadStudioState();
  const normalizedRun = normalizePipelineRun(run, current.config.voiceName);
  const historyItem: HistoryEntry = {
    topicHash: normalizedRun.topicHash,
    title: normalizedRun.topicTitle,
    engineId: normalizedRun.engineId,
    status: normalizedRun.status,
    loggedAt: normalizedRun.createdAt,
  };
  const filteredHistory = current.history.filter((h) => h.topicHash !== normalizedRun.topicHash);
  const updated: StudioState = {
    ...current,
    runs: [normalizedRun, ...current.runs].slice(0, 50),
    history: [historyItem, ...filteredHistory].slice(0, 200),
  };
  return saveStudioState(updated);
}

export function updateRunReviewStatus(
  runId: string,
  toStatus: ReviewStatus,
  note?: string
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const fromStatus = target.reviewStatus ?? 'needs_review';
  const defaultNote =
    toStatus === 'locked'
      ? 'Locked for external publishing & export.'
      : toStatus === 'approved'
        ? 'Human review passed and approved.'
        : toStatus === 'needs_review'
          ? 'Returned to Needs Review.'
          : 'Moved back to Draft.';

  const updatedRun: PipelineRun = {
    ...target,
    reviewStatus: toStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'status_changed' as const,
        fromStatus,
        toStatus,
        note: (note ?? '').trim() || defaultNote,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function updateRunContent(
  runId: string,
  patch: { title?: string; hook?: string; body?: string }
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const prevStatus = target.reviewStatus ?? 'needs_review';
  const demoted = prevStatus === 'approved' || prevStatus === 'locked';
  const nextStatus: ReviewStatus = demoted ? 'needs_review' : prevStatus;

  const nextTitle = patch.title !== undefined ? patch.title.trim() : undefined;
  const nextHook = patch.hook !== undefined ? patch.hook.trim() : undefined;
  const nextBody = patch.body !== undefined ? patch.body.trim() : undefined;

  let nextTopicTitle = target.topicTitle;
  const art = target.artifact;
  let nextArtifact = art;

  if (art.kind === 'satire-commentary') {
    const winningIndex = art.winningDraftIndex;
    const drafts = art.drafts.map((d, dIdx) => {
      if (dIdx !== winningIndex) return d;
      const script = nextBody !== undefined ? nextBody : d.script;
      return {
        ...d,
        hook: nextHook !== undefined ? nextHook : d.hook,
        script,
        wordCount: script.split(/\s+/).filter(Boolean).length,
      };
    });
    const winningScript = drafts[winningIndex]?.script ?? '';
    nextArtifact = {
      ...art,
      youtubeTitle: nextTitle !== undefined ? nextTitle : art.youtubeTitle,
      drafts,
      captionSegments:
        nextBody !== undefined
          ? rebuildCaptionSegments(winningScript, art.ttsRate)
          : art.captionSegments,
    };
  } else if (art.kind === 'vintage-comic') {
    const narrationScript = nextBody !== undefined ? nextBody : art.narrationScript;
    nextArtifact = {
      ...art,
      youtubeTitle: nextTitle !== undefined ? nextTitle : art.youtubeTitle,
      posterPrintCta: nextHook !== undefined ? nextHook : art.posterPrintCta,
      narrationScript,
      wordCount: narrationScript.split(/\s+/).filter(Boolean).length,
    };
  } else if (art.kind === 'trend-jacking') {
    if (nextTitle !== undefined && nextTitle.length > 0) {
      nextTopicTitle = nextTitle;
    }
    const selectedPost = nextBody !== undefined ? nextBody : art.selectedPost;
    nextArtifact = {
      ...art,
      selectedPost,
      replyFunnelHook: nextHook !== undefined ? nextHook : art.replyFunnelHook,
    };
  } else if (art.kind === 'seo-directory') {
    nextArtifact = {
      ...art,
      pageTitle: nextTitle !== undefined ? nextTitle : art.pageTitle,
      introVerdict: nextHook !== undefined ? nextHook : art.introVerdict,
      markdownContent: nextBody !== undefined ? nextBody : art.markdownContent,
    };
  }

  const nextRevision = (target.revision ?? 1) + 1;
  const updatedRun: PipelineRun = {
    ...target,
    topicTitle: nextTopicTitle,
    artifact: nextArtifact,
    revision: nextRevision,
    editedByHuman: true,
    reviewStatus: nextStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'edited' as const,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: demoted
          ? `Human edit saved (v${nextRevision}) — status automatically returned to Needs Review.`
          : `Human edit saved (v${nextRevision}).`,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function updateRunAgentStep(
  runId: string,
  stepIndex: number,
  patch: { summary?: string; outputPayload?: unknown }
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  if (stepIndex < 0 || stepIndex >= target.agentSteps.length) {
    throw new Error('Agent step index out of bounds.');
  }

  const existingStep = target.agentSteps[stepIndex];
  const nextSummary =
    patch.summary !== undefined ? patch.summary.trim() : existingStep.summary;
  const nextPayload =
    patch.outputPayload !== undefined ? patch.outputPayload : existingStep.outputPayload;

  const nextSteps = target.agentSteps.map((s, sIdx) =>
    sIdx === stepIndex
      ? {
          ...s,
          summary: nextSummary,
          outputPayload: nextPayload,
        }
      : s
  );

  // Sync edited fields back into the run's live artifact so Previews & Playback stay 100% consistent
  let nextArtifact = target.artifact;
  const payloadObj =
    nextPayload && typeof nextPayload === 'object' && !Array.isArray(nextPayload)
      ? (nextPayload as Record<string, unknown>)
      : null;

  if (nextArtifact.kind === 'satire-commentary') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.angle === 'string') updated.angle = payloadObj.angle;
      if (typeof payloadObj.absurdityDetail === 'string') {
        updated.absurdityDetail = payloadObj.absurdityDetail;
      }
      if (typeof payloadObj.youtubeTitle === 'string') {
        updated.youtubeTitle = payloadObj.youtubeTitle;
      }
      if (typeof payloadObj.pinnedComment === 'string') {
        updated.pinnedComment = payloadObj.pinnedComment;
      }
      if (Array.isArray(payloadObj.tags)) {
        updated.tags = payloadObj.tags.map((t) => String(t).trim()).filter(Boolean);
      }
      if (Array.isArray(payloadObj.drafts)) {
        const editedDrafts = payloadObj.drafts as Array<Record<string, unknown>>;
        updated.drafts = updated.drafts.map((existingDraft, dIdx) => {
          const match = editedDrafts[dIdx];
          if (!match || typeof match !== 'object') return existingDraft;
          const nextScript =
            typeof match.script === 'string' ? match.script : existingDraft.script;
          return {
            ...existingDraft,
            hook: typeof match.hook === 'string' ? match.hook : existingDraft.hook,
            script: nextScript,
            wordCount: nextScript.trim().split(/\s+/).filter(Boolean).length,
            criticFeedback:
              typeof match.criticFeedback === 'string'
                ? match.criticFeedback
                : existingDraft.criticFeedback,
            criticScore:
              typeof match.criticScore === 'number'
                ? match.criticScore
                : existingDraft.criticScore,
          };
        });
        const winScript = updated.drafts[updated.winningDraftIndex]?.script ?? '';
        if (winScript) {
          updated.captionSegments = rebuildCaptionSegments(winScript, updated.ttsRate);
        }
      }
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        const winIdx = updated.winningDraftIndex;
        updated.drafts = updated.drafts.map((d, dIdx) =>
          dIdx === winIdx
            ? {
                ...d,
                script: payloadObj.polishedScript as string,
                wordCount: (payloadObj.polishedScript as string).trim().split(/\s+/).filter(Boolean).length,
              }
            : d
        );
        updated.captionSegments = rebuildCaptionSegments(
          payloadObj.polishedScript as string,
          updated.ttsRate
        );
      }
      if (typeof payloadObj.stylePillar === 'string' && updated.creativeDirection) {
        updated.creativeDirection = {
          ...updated.creativeDirection,
          ...(payloadObj as Partial<typeof updated.creativeDirection>),
        };
      }
    } else if (Array.isArray(nextPayload)) {
      // Agent 3 Ruthless Critic stores evaluated drafts array directly
      const evaluated = nextPayload as Array<Record<string, unknown>>;
      if (evaluated.length > 0 && evaluated[0] && 'script' in evaluated[0]) {
        updated.drafts = updated.drafts.map((existingDraft, dIdx) => {
          const match =
            evaluated.find((e) => e.id === existingDraft.id) ?? evaluated[dIdx];
          if (!match) return existingDraft;
          const nextScript =
            typeof match.script === 'string' ? match.script : existingDraft.script;
          return {
            ...existingDraft,
            hook: typeof match.hook === 'string' ? match.hook : existingDraft.hook,
            script: nextScript,
            wordCount: nextScript.trim().split(/\s+/).filter(Boolean).length,
            criticScore:
              typeof match.criticScore === 'number'
                ? match.criticScore
                : existingDraft.criticScore,
            criticFeedback:
              typeof match.criticFeedback === 'string'
                ? match.criticFeedback
                : existingDraft.criticFeedback,
          };
        });
        const winScript = updated.drafts[updated.winningDraftIndex]?.script ?? '';
        if (winScript) {
          updated.captionSegments = rebuildCaptionSegments(winScript, updated.ttsRate);
        }
      }
    }
    nextArtifact = updated;
  } else if (nextArtifact.kind === 'vintage-comic') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.episodeTitle === 'string') updated.episodeTitle = payloadObj.episodeTitle;
      if (typeof payloadObj.eraAndTheme === 'string') updated.eraAndTheme = payloadObj.eraAndTheme;
      if (typeof payloadObj.narrationScript === 'string') {
        updated.narrationScript = payloadObj.narrationScript;
        updated.wordCount = payloadObj.narrationScript.trim().split(/\s+/).filter(Boolean).length;
      }
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        updated.narrationScript = payloadObj.polishedScript;
        updated.wordCount = payloadObj.polishedScript.trim().split(/\s+/).filter(Boolean).length;
      }
      if (typeof payloadObj.youtubeTitle === 'string') updated.youtubeTitle = payloadObj.youtubeTitle;
      if (typeof payloadObj.posterPrintTitle === 'string') {
        updated.posterPrintTitle = payloadObj.posterPrintTitle;
      }
      if (typeof payloadObj.posterPrintCta === 'string') {
        updated.posterPrintCta = payloadObj.posterPrintCta;
      }
      if (Array.isArray(payloadObj.tags)) {
        updated.tags = payloadObj.tags.map((t) => String(t).trim()).filter(Boolean);
      }
      if (Array.isArray(payloadObj.panels)) {
        updated.panels = payloadObj.panels as typeof updated.panels;
      }
    } else if (Array.isArray(nextPayload)) {
      const maybePanels = nextPayload as Array<Record<string, unknown>>;
      if (maybePanels.length > 0 && maybePanels[0] && 'sceneDescription' in maybePanels[0]) {
        updated.panels = maybePanels as unknown as typeof updated.panels;
      }
    }
    nextArtifact = updated;
  } else if (nextArtifact.kind === 'trend-jacking') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.spikeSummary === 'string') updated.spikeSummary = payloadObj.spikeSummary;
      if (typeof payloadObj.selectedPost === 'string') updated.selectedPost = payloadObj.selectedPost;
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        updated.selectedPost = payloadObj.polishedScript;
      }
      if (typeof payloadObj.replyFunnelHook === 'string') {
        updated.replyFunnelHook = payloadObj.replyFunnelHook;
      }
      if (Array.isArray(payloadObj.candidates)) {
        updated.candidates = payloadObj.candidates as typeof updated.candidates;
      }
    } else if (Array.isArray(nextPayload)) {
      const maybeCandidates = nextPayload as Array<Record<string, unknown>>;
      if (maybeCandidates.length > 0 && maybeCandidates[0] && 'postText' in maybeCandidates[0]) {
        updated.candidates = maybeCandidates.map((c) => ({
          postText: String(c.postText ?? ''),
          charCount: String(c.postText ?? '').length,
          criticScore: Number(c.criticScore ?? 8),
          verdict: c.verdict === 'rejected' ? 'rejected' : 'publish',
          reason: String(c.reason ?? ''),
        }));
      }
    }
    nextArtifact = updated;
  } else if (nextArtifact.kind === 'seo-directory') {
    const updated = { ...nextArtifact };
    if (payloadObj) {
      if (typeof payloadObj.pageTitle === 'string') updated.pageTitle = payloadObj.pageTitle;
      if (typeof payloadObj.metaDescription === 'string') {
        updated.metaDescription = payloadObj.metaDescription;
      }
      if (typeof payloadObj.targetKeyword === 'string') {
        updated.targetKeyword = payloadObj.targetKeyword;
      }
      if (typeof payloadObj.introVerdict === 'string') updated.introVerdict = payloadObj.introVerdict;
      if (typeof payloadObj.polishedScript === 'string' && payloadObj.polishedScript.trim()) {
        updated.introVerdict = payloadObj.polishedScript;
      }
      if (Array.isArray(payloadObj.products)) {
        updated.products = payloadObj.products as typeof updated.products;
      }
      if (Array.isArray(payloadObj.faqItems)) {
        updated.faqItems = payloadObj.faqItems as typeof updated.faqItems;
      }
    }
    nextArtifact = updated;
  }

  const prevStatus = target.reviewStatus ?? 'needs_review';
  const demoted = prevStatus === 'approved' || prevStatus === 'locked';
  const nextStatus: ReviewStatus = demoted ? 'needs_review' : prevStatus;
  const nextRevision = (target.revision ?? 1) + 1;

  const updatedRun: PipelineRun = {
    ...target,
    agentSteps: nextSteps,
    artifact: nextArtifact,
    revision: nextRevision,
    editedByHuman: true,
    reviewStatus: nextStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'edited' as const,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: `Edited ${existingStep.agentName} output (v${nextRevision}).`,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function patchRunArtifact(
  runId: string,
  artifactPatch: Record<string, unknown>,
  note?: string
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const art = target.artifact;
  let nextArtifact = art;

  if (art.kind === 'satire-commentary') {
    const nextDrafts = Array.isArray(artifactPatch.drafts)
      ? (artifactPatch.drafts as typeof art.drafts).map((d) => ({
          ...d,
          wordCount: d.script.trim().split(/\s+/).filter(Boolean).length,
        }))
      : art.drafts;
    const nextWinIdx =
      typeof artifactPatch.winningDraftIndex === 'number'
        ? Math.max(0, Math.min(nextDrafts.length - 1, artifactPatch.winningDraftIndex))
        : art.winningDraftIndex;
    const winScript = nextDrafts[nextWinIdx]?.script ?? '';
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'satire-commentary',
      drafts: nextDrafts,
      winningDraftIndex: nextWinIdx,
      captionSegments:
        Array.isArray(artifactPatch.drafts) && winScript
          ? rebuildCaptionSegments(winScript, art.ttsRate)
          : art.captionSegments,
    };
  } else if (art.kind === 'vintage-comic') {
    const nextScript =
      typeof artifactPatch.narrationScript === 'string'
        ? artifactPatch.narrationScript
        : art.narrationScript;
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'vintage-comic',
      narrationScript: nextScript,
      wordCount: nextScript.trim().split(/\s+/).filter(Boolean).length,
    };
  } else if (art.kind === 'trend-jacking') {
    const nextCandidates = Array.isArray(artifactPatch.candidates)
      ? (artifactPatch.candidates as typeof art.candidates).map((c) => ({
          ...c,
          charCount: c.postText.length,
        }))
      : art.candidates;
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'trend-jacking',
      candidates: nextCandidates,
    };
  } else if (art.kind === 'seo-directory') {
    nextArtifact = {
      ...art,
      ...(artifactPatch as Partial<typeof art>),
      kind: 'seo-directory',
    };
  }

  const prevStatus = target.reviewStatus ?? 'needs_review';
  const demoted = prevStatus === 'approved' || prevStatus === 'locked';
  const nextStatus: ReviewStatus = demoted ? 'needs_review' : prevStatus;
  const nextRevision = (target.revision ?? 1) + 1;

  const updatedRun: PipelineRun = {
    ...target,
    artifact: nextArtifact,
    revision: nextRevision,
    editedByHuman: true,
    reviewStatus: nextStatus,
    reviewLog: [
      {
        timestamp: new Date().toISOString(),
        action: 'edited' as const,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: (note ?? '').trim() || `Inline studio editor update saved (v${nextRevision}).`,
      },
      ...(target.reviewLog ?? []),
    ].slice(0, 30),
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function appendAiUsageEntry(
  entry: Omit<AiUsageEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): AiUsageEntry {
  const current = loadStudioState();
  const record: AiUsageEntry = {
    id: entry.id ?? `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: entry.timestamp ?? new Date().toISOString(),
    operation: entry.operation,
    engineId: entry.engineId,
    model: entry.model,
    qualityTier: entry.qualityTier,
    inputTokens: Math.max(0, Math.round(entry.inputTokens)),
    outputTokens: Math.max(0, Math.round(entry.outputTokens)),
    totalTokens: Math.max(0, Math.round(entry.totalTokens)),
    latencyMs: Math.max(0, Math.round(entry.latencyMs)),
    actualCostUsd: Number(entry.actualCostUsd.toFixed(6)),
    estimatedPaidEquivalentUsd: Number(entry.estimatedPaidEquivalentUsd.toFixed(6)),
    status: entry.status,
    errorMessage: entry.errorMessage,
  };
  const nextLog = [record, ...(current.aiUsageLog ?? [])].slice(0, 200);
  saveStudioState({ ...current, aiUsageLog: nextLog });
  return record;
}

export function clearAiUsageLog(): StudioState {
  const current = loadStudioState();
  return saveStudioState({ ...current, aiUsageLog: [] });
}

export function getPacificDateKey(input: Date | string = new Date()): string {
  const dt = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

export function getTodayAiUsageSummary(): {
  callsToday: number;
  tokensToday: number;
  actualCostUsdToday: number;
  estimatedPaidEquivalentUsdToday: number;
} {
  const state = loadStudioState();
  const todayPt = getPacificDateKey();
  const todayEntries = (state.aiUsageLog ?? []).filter(
    (e) => e.timestamp && getPacificDateKey(e.timestamp) === todayPt
  );
  return todayEntries.reduce(
    (acc, item) => ({
      callsToday: acc.callsToday + 1,
      tokensToday: acc.tokensToday + (item.totalTokens || 0),
      actualCostUsdToday: Number((acc.actualCostUsdToday + (item.actualCostUsd || 0)).toFixed(6)),
      estimatedPaidEquivalentUsdToday: Number(
        (acc.estimatedPaidEquivalentUsdToday + (item.estimatedPaidEquivalentUsd || 0)).toFixed(6)
      ),
    }),
    {
      callsToday: 0,
      tokensToday: 0,
      actualCostUsdToday: 0,
      estimatedPaidEquivalentUsdToday: 0,
    }
  );
}

export function getTodayModelCallCounts(): Record<string, number> {
  const state = loadStudioState();
  const todayPt = getPacificDateKey();
  const counts: Record<string, number> = {};
  for (const entry of state.aiUsageLog ?? []) {
    if (!entry.timestamp || getPacificDateKey(entry.timestamp) !== todayPt) continue;
    const key = (entry.model || 'unknown').toLowerCase();
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export function countRunsToday(runs: PipelineRun[]): number {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  return runs.filter(
    (r) => r.createdAt.startsWith(todayPrefix) && r.status !== 'aborted'
  ).length;
}

const TRASH_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;

export function updateRunLifecycle(
  runId: string,
  action: 'archive' | 'unarchive' | 'trash' | 'restore'
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error(`Run ${runId} not found.`);
  }
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + TRASH_RETENTION_MS).toISOString();
  const existing = current.runs[idx];
  const updated: PipelineRun = { ...existing };

  if (action === 'archive') {
    updated.archivedAt = nowIso;
    delete updated.trashedAt;
    delete updated.trashExpiresAt;
  } else if (action === 'unarchive') {
    delete updated.archivedAt;
  } else if (action === 'trash') {
    updated.trashedAt = nowIso;
    updated.trashExpiresAt = expiresIso;
    delete updated.archivedAt;
  } else if (action === 'restore') {
    delete updated.trashedAt;
    delete updated.trashExpiresAt;
    delete updated.archivedAt;
  }

  const nextRuns = [...current.runs];
  nextRuns[idx] = updated;
  return saveStudioState({ ...current, runs: nextRuns });
}

export function permanentlyDeleteRun(runId: string): StudioState {
  const current = loadStudioState();
  const exists = current.runs.some((r) => r.id === runId);
  if (!exists) {
    throw new Error(`Run ${runId} not found.`);
  }
  return saveStudioState({
    ...current,
    runs: current.runs.filter((r) => r.id !== runId),
  });
}

export function emptyTrashRuns(): StudioState {
  const current = loadStudioState();
  return saveStudioState({
    ...current,
    runs: current.runs.filter((r) => !r.trashedAt),
  });
}

export type OnlinePostsMutation =
  | {
      action: 'publish';
      channels: OnlineChannelId[];
      postUrl?: string;
      note?: string;
    }
  | {
      action: 'remove';
      postId?: string;
      channel?: OnlineChannelId;
      reason?: string;
    }
  | {
      action: 'update_metrics';
      postId: string;
      views?: number;
      likes?: number;
      comments?: number;
      shares?: number;
      clicks?: number;
      estimatedRevenueUsd?: number;
      postUrl?: string;
    };

export function updateRunOnlinePosts(
  runId: string,
  mutation: OnlinePostsMutation
): StudioState {
  const current = loadStudioState();
  const idx = current.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    throw new Error('Pipeline run not found.');
  }
  const target = normalizePipelineRun(current.runs[idx], current.config.voiceName);
  const existingPosts: OnlinePublicationRecord[] = Array.isArray(target.onlinePosts)
    ? [...target.onlinePosts]
    : [];
  const nowIso = new Date().toISOString();
  let nextPosts = existingPosts;
  let nextReviewStatus: ReviewStatus = target.reviewStatus ?? 'needs_review';
  let logNote = '';

  if (mutation.action === 'publish') {
    const channels = Array.from(new Set(mutation.channels)).slice(0, 8);
    if (channels.length === 0) {
      throw new Error('Select at least one online channel to publish.');
    }
    for (const ch of channels) {
      const existingIdx = nextPosts.findIndex((p) => p.channel === ch);
      if (existingIdx >= 0) {
        const prev = nextPosts[existingIdx];
        nextPosts[existingIdx] = {
          ...prev,
          status: 'live',
          publishedAt: prev.status === 'live' ? prev.publishedAt : nowIso,
          removedAt: undefined,
          postUrl: mutation.postUrl?.trim() || prev.postUrl,
          lastSyncedAt: nowIso,
        };
      } else {
        nextPosts.push({
          id: `post-${ch}-${Date.now().toString(36)}`,
          channel: ch,
          status: 'live',
          publishedAt: nowIso,
          ...(mutation.postUrl?.trim() ? { postUrl: mutation.postUrl.trim() } : {}),
          views: 0,
          likes: 0,
          comments: 0,
          shares: 0,
          clicks: 0,
          estimatedRevenueUsd: 0,
          lastSyncedAt: nowIso,
        });
      }
    }
    if (nextReviewStatus === 'approved' || nextReviewStatus === 'needs_review') {
      nextReviewStatus = 'locked';
    }
    logNote =
      mutation.note?.trim() ||
      `Published online to ${channels.join(', ')} and added to Live tracking.`;
  } else if (mutation.action === 'remove') {
    let removedCount = 0;
    nextPosts = nextPosts.map((p) => {
      const matches =
        (mutation.postId && p.id === mutation.postId) ||
        (mutation.channel && p.channel === mutation.channel) ||
        (!mutation.postId && !mutation.channel && p.status === 'live');
      if (!matches || p.status === 'removed') return p;
      removedCount += 1;
      return {
        ...p,
        status: 'removed' as const,
        removedAt: nowIso,
        lastSyncedAt: nowIso,
      };
    });
    logNote =
      mutation.reason?.trim() ||
      (removedCount > 0
        ? `Removed from ${removedCount} social channel${removedCount > 1 ? 's' : ''}.`
        : 'Marked removed from socials.');
  } else if (mutation.action === 'update_metrics') {
    const clampInt = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(100000000, Math.round(n))) : fallback;
    };
    const clampUsd = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(1000000, Number(n.toFixed(2)))) : fallback;
    };
    nextPosts = nextPosts.map((p) => {
      if (p.id !== mutation.postId) return p;
      return {
        ...p,
        views: mutation.views !== undefined ? clampInt(mutation.views, p.views) : p.views,
        likes: mutation.likes !== undefined ? clampInt(mutation.likes, p.likes) : p.likes,
        comments:
          mutation.comments !== undefined ? clampInt(mutation.comments, p.comments) : p.comments,
        shares: mutation.shares !== undefined ? clampInt(mutation.shares, p.shares) : p.shares,
        clicks: mutation.clicks !== undefined ? clampInt(mutation.clicks, p.clicks) : p.clicks,
        estimatedRevenueUsd:
          mutation.estimatedRevenueUsd !== undefined
            ? clampUsd(mutation.estimatedRevenueUsd, p.estimatedRevenueUsd)
            : p.estimatedRevenueUsd,
        ...(mutation.postUrl !== undefined
          ? { postUrl: mutation.postUrl.trim().slice(0, 300) || undefined }
          : {}),
        lastSyncedAt: nowIso,
      };
    });
    logNote = 'Updated live online performance metrics.';
  }

  const updatedRun: PipelineRun = {
    ...target,
    reviewStatus: nextReviewStatus,
    onlinePosts: nextPosts.slice(0, 12),
    reviewLog: logNote
      ? [
          {
            timestamp: nowIso,
            action: 'status_changed' as const,
            fromStatus: target.reviewStatus ?? 'needs_review',
            toStatus: nextReviewStatus,
            note: logNote.slice(0, 240),
          },
          ...(target.reviewLog ?? []),
        ].slice(0, 30)
      : target.reviewLog,
  };

  const nextRuns = [...current.runs];
  nextRuns[idx] = updatedRun;
  return saveStudioState({ ...current, runs: nextRuns });
}

// ============================================================================
// Paradigm Shifter DnB · Music Distribution Chain Local Store
// ============================================================================

const MUSIC_CHAIN_FILE = path.join(DATA_DIR, 'music-chain.json');
const VIBE_CHECKPOINTS_FILE = path.join(DATA_DIR, 'vibe-checkpoints.json');

export function getDefaultMusicDistributionState(): MusicDistributionState {
  const nowIso = new Date().toISOString();
  const in35Days = new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const in14Days = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  return {
    releases: [
      {
        id: 'rel-paradigm-signal',
        title: 'Paradigm Signal (174 VIP)',
        releaseType: 'Single',
        subgenre: 'Liquid DnB',
        bpm: 174,
        musicalKey: 'F minor',
        releaseDate: in35Days,
        distributor: 'DistroKid / Label Engine',
        isrc: 'US-PSH-26-00101',
        status: 'mastered',
        moodNotes:
          'Deep rolling liquid sub at 44 Hz, lush Rhodes breakdown, crisp chopped amen top, vocal texture pad. Built for late-night drives, gaming trailers, and Spotify Liquid DnB editorial.',
        bandcampUrl: 'https://paradigmshifterdnb.bandcamp.com',
        spotifyUrl: '',
        checklist: {
          master24BitReady: true,
          instrumentalAndStemsReady: true,
          isrcAndUpcAssigned: true,
          proAndSplitsCleared: true,
          oneStopSyncCleared: true,
          spotifyEditorialPitched: false,
          tiktok3HooksCut: false,
          bandcampVipLive: false,
          syncOneSheetReady: false,
        },
        updatedAt: nowIso,
      },
      {
        id: 'rel-neon-subroutine',
        title: 'Neon Subroutine',
        releaseType: 'Single',
        subgenre: 'Roller / Techstep',
        bpm: 174,
        musicalKey: 'F# minor',
        releaseDate: in14Days,
        distributor: 'DistroKid',
        isrc: 'US-PSH-26-00102',
        status: 'submitted_to_distro',
        moodNotes:
          'Dark minimal roller, tight 90 Hz punchy kick + mono sub split, subtle neuro mid-bass movement, clean 32-bar DJ intro and 3:25 streaming edit.',
        bandcampUrl: 'https://paradigmshifterdnb.bandcamp.com',
        spotifyUrl: '',
        checklist: {
          master24BitReady: true,
          instrumentalAndStemsReady: true,
          isrcAndUpcAssigned: true,
          proAndSplitsCleared: true,
          oneStopSyncCleared: true,
          spotifyEditorialPitched: true,
          tiktok3HooksCut: true,
          bandcampVipLive: false,
          syncOneSheetReady: true,
        },
        updatedAt: nowIso,
      },
    ],
    outreach: [
      {
        id: 'out-spotify-liquid',
        name: 'Spotify for Artists · Editorial Pitch (Massive Drum & Bass / Liquid)',
        channel: 'Spotify Playlist',
        contactHandle: 'artists.spotify.com (4+ weeks pre-release)',
        releaseId: 'rel-paradigm-signal',
        status: 'to_pitch',
        pitchNote: 'Submit 28+ days ahead with exact subgenre, F minor liquid mood, and Bandcamp/TikTok push plan.',
        nextFollowUpDate: in7Days,
        updatedAt: nowIso,
      },
      {
        id: 'out-sync-gaming',
        name: 'Sci-Fi & Racing Game Sync Supervisors (One-Stop Stems)',
        channel: 'Sync Agency',
        contactHandle: 'Music Supervisor Pitch List · One-Stop Master + Pub',
        releaseId: 'rel-neon-subroutine',
        status: 'pitched',
        pitchNote: 'Sent 24-bit WAV + instrumental + 4 stems (drums/bass/other/vox) with 100% one-stop clearance.',
        nextFollowUpDate: in7Days,
        updatedAt: nowIso,
      },
      {
        id: 'out-tiktok-dnb-creators',
        name: 'DnB Mix / CRT Visualizer Short-Form Series',
        channel: 'TikTok Creator',
        contactHandle: '@paradigmshifterdnb + 10 DnB shuffle / DJ creators',
        releaseId: 'rel-neon-subroutine',
        status: 'follow_up',
        pitchNote: 'Pair Vibe Selectha CRT Clean Capture visual with 15s drop-switch reveal and pre-save link in bio.',
        nextFollowUpDate: in7Days,
        updatedAt: nowIso,
      },
    ],
    updatedAt: nowIso,
  };
}

export function loadMusicDistributionState(): MusicDistributionState {
  ensureDataDir();
  if (!fs.existsSync(MUSIC_CHAIN_FILE)) {
    const initial = getDefaultMusicDistributionState();
    fs.writeFileSync(MUSIC_CHAIN_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(MUSIC_CHAIN_FILE, 'utf-8')) as Partial<MusicDistributionState>;
    return {
      releases: Array.isArray(parsed.releases) ? parsed.releases : [],
      outreach: Array.isArray(parsed.outreach) ? parsed.outreach : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return getDefaultMusicDistributionState();
  }
}

export function saveMusicDistributionState(next: MusicDistributionState): MusicDistributionState {
  ensureDataDir();
  const payload: MusicDistributionState = {
    releases: Array.isArray(next.releases) ? next.releases.slice(0, 60) : [],
    outreach: Array.isArray(next.outreach) ? next.outreach.slice(0, 120) : [],
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(MUSIC_CHAIN_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  return payload;
}

export function getDefaultVibeCheckpoints(): VibeCheckpoint[] {
  return [
    {
      id: 'vibe-cp-liquid-174',
      name: 'Liquid 174 · Clean Drop Baseline',
      trackLabel: 'Demo Beat 174 BPM',
      vibeState: 'zone',
      bpm: 174,
      lufsShort: -9.4,
      declutterDb: -0.8,
      note: 'Sub sits cleanly around 45 Hz; auto-declutter only kisses 350 Hz when pads swell.',
      masterParams: {
        enabled: true,
        matchLevel: true,
        autoDeclutter: true,
        preset: 'liquid',
        subDb: 1.5,
        mudCutDb: -2.0,
        presenceDb: 1.0,
        airDb: 1.5,
        glue: 0.35,
        drive: 0.2,
        targetLufs: -9.0,
      },
      createdAt: new Date().toISOString(),
    },
  ];
}

export function loadVibeCheckpoints(): VibeCheckpoint[] {
  ensureDataDir();
  if (!fs.existsSync(VIBE_CHECKPOINTS_FILE)) {
    const initial = getDefaultVibeCheckpoints();
    fs.writeFileSync(VIBE_CHECKPOINTS_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(VIBE_CHECKPOINTS_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as VibeCheckpoint[]).slice(0, 60) : getDefaultVibeCheckpoints();
  } catch {
    return getDefaultVibeCheckpoints();
  }
}

export function saveVibeCheckpoints(checkpoints: VibeCheckpoint[]): VibeCheckpoint[] {
  ensureDataDir();
  const sanitized = Array.isArray(checkpoints) ? checkpoints.slice(0, 60) : [];
  fs.writeFileSync(VIBE_CHECKPOINTS_FILE, JSON.stringify(sanitized, null, 2), 'utf-8');
  return sanitized;
}

