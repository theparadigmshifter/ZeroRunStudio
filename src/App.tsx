import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Compass,
  Download,
  FileSpreadsheet,
  Film,
  Flame,
  FolderGit2,
  HardDrive,
  Map,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Tv,
  X,
  Zap,
} from 'lucide-react';
import type { EngineId, StudioConfig, StudioState, TrendCandidate } from './types.ts';
import {
  clearAllHistoryApi,
  deleteHistoryApi,
  deleteWinnerApi,
  fetchStudioState,
  promoteWinnerApi,
  readLocalStateMirror,
  runEnginePipelineApi,
  updateConfigApi,
} from './lib/api.ts';
import { OverviewPanel } from './components/OverviewPanel.tsx';
import { TrendScoutPanel } from './components/TrendScoutPanel.tsx';
import { EngineWorkspace } from './components/EngineWorkspace.tsx';
import { LedgersPanel } from './components/LedgersPanel.tsx';
import { GithubKitPanel } from './components/GithubKitPanel.tsx';
import { GoogleDrivePanel } from './components/GoogleDrivePanel.tsx';
import { RoadmapPanel } from './components/RoadmapPanel.tsx';
import { VideoPlaybackSuite } from './components/VideoPlaybackSuite.tsx';

type StudioView =
  | 'overview'
  | 'scout'
  | 'playback-suite'
  | 'roadmap'
  | 'satire-commentary'
  | 'vintage-comic'
  | 'trend-jacking'
  | 'seo-directory'
  | 'ledgers'
  | 'google-drive'
  | 'github-kit';

const NAV_ITEMS: Array<{
  id: StudioView;
  label: string;
  group: 'command' | 'engines' | 'deploy';
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview & Revenue', group: 'command', icon: Activity },
  { id: 'scout', label: 'Live Trend Scout', group: 'command', icon: Compass },
  { id: 'playback-suite', label: 'Video Playback Suite', group: 'command', icon: Film },
  { id: 'roadmap', label: 'App Roadmap', group: 'command', icon: Map },
  { id: 'satire-commentary', label: '01. Satire Commentary', group: 'engines', icon: Tv },
  { id: 'vintage-comic', label: '02. Vintage Comic', group: 'engines', icon: BookOpen },
  { id: 'trend-jacking', label: '03. Trend-Jacking Bot', group: 'engines', icon: Zap },
  { id: 'seo-directory', label: '04. SEO Directories', group: 'engines', icon: FileSpreadsheet },
  { id: 'ledgers', label: 'Winners & History', group: 'deploy', icon: Flame },
  { id: 'google-drive', label: 'Google Drive', group: 'deploy', icon: HardDrive },
  { id: 'github-kit', label: 'GitHub Actions Kit', group: 'deploy', icon: FolderGit2 },
];

const DEFAULT_FALLBACK_STATE: StudioState = {
  config: {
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
    revenueGoals: {
      monthlyGoalUsd: 1500,
      earningsByEngine: {
        satireCommentary: 0,
        vintageComic: 0,
        trendJacking: 0,
        seoDirectory: 0,
      },
      projectionScenario: 'base',
      avgViewsPerPost: 4500,
      blendedRpmUsd: 2.4,
    },
    socialAutoPost: {
      masterEnabled: true,
      youtubeShorts: true,
      xTwitter: true,
      threads: false,
      tiktok: false,
      beehiivNewsletter: true,
    },
    roadmapItems: [],
  },
  winners: [],
  history: [],
  runs: [],
};

export default function App() {
  const [activeView, setActiveView] = useState<StudioView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [state, setState] = useState<StudioState>(
    () => readLocalStateMirror() ?? DEFAULT_FALLBACK_STATE
  );
  const [loadingState, setLoadingState] = useState(true);
  const [prefillTopics, setPrefillTopics] = useState<
    Partial<Record<EngineId, TrendCandidate>>
  >({});

  useEffect(() => {
    fetchStudioState()
      .then((loaded) => setState(loaded))
      .catch(() => {
        // Keep local mirror fallback if transient startup occurs
      })
      .finally(() => setLoadingState(false));
  }, []);

  const currentNav = NAV_ITEMS.find((item) => item.id === activeView) ?? NAV_ITEMS[0];

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const runsToday = state.runs.filter(
    (r) => r.createdAt.startsWith(todayPrefix) && r.status !== 'aborted'
  ).length;

  const handleSaveConfig = async (next: Partial<StudioConfig>) => {
    const updated = await updateConfigApi(next);
    setState(updated);
  };

  const handleDispatchToEngine = (engineId: EngineId, topic: TrendCandidate) => {
    setPrefillTopics((prev) => ({ ...prev, [engineId]: topic }));
    setActiveView(engineId);
    setMobileMenuOpen(false);
  };

  const handleDispatchDriveNote = (
    engineId: EngineId,
    title: string,
    snippet: string
  ) => {
    const candidate: TrendCandidate = {
      id: `drive-${Date.now()}`,
      source: 'reddit',
      community: 'Google Drive',
      title,
      url: '',
      score: 0,
      comments: 0,
      snippet,
      topicHash: `drive-${Date.now().toString(36)}`,
      isDuplicate: false,
      fetchedAt: new Date().toISOString(),
    };
    handleDispatchToEngine(engineId, candidate);
  };

  const handleRunPipeline = async (params: {
    engineId: EngineId;
    topicTitle: string;
    topicSnippet?: string;
    sourceCommunity?: string;
    bypassDailyCap?: boolean;
  }) => {
    const { run, state: updatedState } = await runEnginePipelineApi(params);
    setState(updatedState);
    return run;
  };

  const handlePromoteWinner = async (params: {
    engineId: EngineId;
    hook: string;
    scriptSnippet: string;
    criticScore: number;
    notes: string;
  }) => {
    const updated = await promoteWinnerApi(params);
    setState(updated);
  };

  const handleDeleteWinner = async (id: string) => {
    const updated = await deleteWinnerApi(id);
    setState(updated);
  };

  const handleDeleteHistory = async (topicHash: string) => {
    const updated = await deleteHistoryApi(topicHash);
    setState(updated);
  };

  const handleClearHistory = async () => {
    const updated = await clearAllHistoryApi();
    setState(updated);
  };

  const renderSidebarLinks = (group: 'command' | 'engines' | 'deploy', title: string) => (
    <div className="space-y-1">
      <p className="px-3 text-[11px] font-medium text-slate-500">{title}</p>
      {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
        const Icon = item.icon;
        const active = activeView === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveView(item.id);
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-slate-800/80 text-emerald-400'
                : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0A0E17] text-[#F1F5F9]">
      {/* Desktop Fixed Sidebar (248px) */}
      <aside className="hidden w-[248px] shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0D121D] lg:flex">
        <div className="p-4 space-y-6">
          <div className="px-3 pt-1">
            <span className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap">
              ZeroRun Studio
            </span>
          </div>

          <nav className="space-y-5">
            {renderSidebarLinks('command', 'Command')}
            {renderSidebarLinks('engines', 'Revenue Engines')}
            {renderSidebarLinks('deploy', 'Memory & Deploy')}
          </nav>
        </div>

        <div className="border-t border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Daily Quota</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {runsToday} / {state.config.dailyPostCap}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              void handleSaveConfig({ killSwitchActive: !state.config.killSwitchActive })
            }
            className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
              state.config.killSwitchActive
                ? 'border-red-500/40 bg-red-950/30 text-red-300'
                : 'border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-700'
            }`}
          >
            <span className="truncate">
              {state.config.killSwitchActive ? 'Kill-Switch: Engaged' : 'Kill-Switch: Armed'}
            </span>
            {state.config.killSwitchActive ? (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-400" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col justify-between border-r border-slate-800 bg-[#0D121D] p-4">
            <div className="space-y-6">
              <div className="flex items-center justify-between px-2">
                <span className="font-display text-lg font-bold text-slate-100">
                  ZeroRun Studio
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded p-1 text-slate-400 hover:text-white"
                  aria-label="Close navigation"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="space-y-5">
                {renderSidebarLinks('command', 'Command')}
                {renderSidebarLinks('engines', 'Revenue Engines')}
                {renderSidebarLinks('deploy', 'Memory & Deploy')}
              </nav>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Strict 1-Row Top Bar Contract */}
        <header className="flex h-14 items-center justify-between gap-8 border-b border-slate-800 bg-[#0A0E17]/95 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md border border-slate-800 p-1.5 text-slate-300 hover:text-white lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="font-medium text-slate-300 whitespace-nowrap">ZeroRun Studio</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-100 font-medium truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('github-kit')}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export GitHub Kit</span>
            </button>
          </div>
        </header>

        {/* Active Viewport */}
        <main className="mx-auto w-full max-w-[1240px] flex-1 p-4 sm:p-6 lg:p-8">
          {loadingState && state.runs.length === 0 && state.winners.length === 0 ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-8 w-64 rounded bg-slate-800" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 rounded-lg bg-slate-800/70" />
                ))}
              </div>
            </div>
          ) : activeView === 'overview' ? (
            <OverviewPanel
              state={state}
              onSelectView={(v) => setActiveView(v as StudioView)}
              onSaveConfig={handleSaveConfig}
            />
          ) : activeView === 'scout' ? (
            <TrendScoutPanel
              config={state.config}
              onDispatchToEngine={handleDispatchToEngine}
            />
          ) : activeView === 'playback-suite' ? (
            <VideoPlaybackSuite
              runs={state.runs}
              config={state.config}
              onSaveConfig={handleSaveConfig}
              onPromoteWinner={handlePromoteWinner}
              onGoToEngine={(eid) => setActiveView(eid)}
            />
          ) : activeView === 'roadmap' ? (
            <RoadmapPanel
              config={state.config}
              onSaveConfig={handleSaveConfig}
            />
          ) : activeView === 'ledgers' ? (
            <LedgersPanel
              state={state}
              onAddWinner={handlePromoteWinner}
              onDeleteWinner={handleDeleteWinner}
              onDeleteHistory={handleDeleteHistory}
              onClearHistory={handleClearHistory}
            />
          ) : activeView === 'google-drive' ? (
            <GoogleDrivePanel
              state={state}
              onDispatchDriveNote={handleDispatchDriveNote}
            />
          ) : activeView === 'github-kit' ? (
            <GithubKitPanel state={state} />
          ) : (
            <EngineWorkspace
              engineId={activeView}
              state={state}
              prefillTopic={prefillTopics[activeView] ?? null}
              onRunPipeline={handleRunPipeline}
              onPromoteWinner={handlePromoteWinner}
              onSaveConfig={handleSaveConfig}
              onOpenPlaybackSuite={() => setActiveView('playback-suite')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
