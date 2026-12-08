import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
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
  Home,
  Map,
  Menu,
  Plug,
  Plus,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  CampaignReferenceInput,
  EngineId,
  QualityTier,
  RevenueEngineDefinition,
  StudioConfig,
  StudioState,
  TrendCandidate,
} from './types.ts';
import {
  DEFAULT_CUSTOM_ENGINES,
  getAllStudioEngines,
  isBuiltInEngineId,
} from './lib/engineRegistry.ts';
import {
  clearAiUsageLogApi,
  clearAllHistoryApi,
  deleteHistoryApi,
  deleteWinnerApi,
  fetchStudioState,
  mirrorStateLocally,
  promoteWinnerApi,
  readLocalStateMirror,
  runEnginePipelineApi,
  updateConfigApi,
} from './lib/api.ts';
import { auth, signInWithGoogle, signOutUser } from './firebase.ts';
import {
  ensureUserWorkspace,
  loadCloudStudioState,
  syncAiUsageClearFromCloud,
  syncConfigToCloud,
  syncHistoryClearFromCloud,
  syncHistoryDeleteFromCloud,
  syncHistoryUpsertToCloud,
  syncNewAiUsageToCloud,
  syncRunToCloud,
  syncStateDeltaToCloud,
  syncWinnerAddToCloud,
  syncWinnerDeleteFromCloud,
} from './lib/firebaseSync.ts';
import { FirebaseAuthControl } from './components/FirebaseAuthControl.tsx';
import { OverviewPanel } from './components/OverviewPanel.tsx';
import { TrendScoutPanel } from './components/TrendScoutPanel.tsx';
import { EngineWorkspace } from './components/EngineWorkspace.tsx';
import { LedgersPanel } from './components/LedgersPanel.tsx';
import { GithubKitPanel } from './components/GithubKitPanel.tsx';
import { GoogleDrivePanel } from './components/GoogleDrivePanel.tsx';
import { RoadmapPanel } from './components/RoadmapPanel.tsx';
import { VideoPlaybackSuite } from './components/VideoPlaybackSuite.tsx';
import { SocialGatesPanel } from './components/SocialGatesPanel.tsx';
import { AgentInterviewRoom } from './components/AgentInterviewRoom.tsx';
import { EngineEditorModal } from './components/EngineEditorModal.tsx';
import { EngineIcon } from './components/EngineIcon.tsx';

type StaticStudioView =
  | 'overview'
  | 'scout'
  | 'playback-suite'
  | 'casting-room'
  | 'roadmap'
  | 'social-gates'
  | 'ledgers'
  | 'google-drive'
  | 'github-kit';

type StudioView = StaticStudioView | EngineId;

const STATIC_NAV_ITEMS: Array<{
  id: StaticStudioView;
  label: string;
  group: 'command' | 'deploy';
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview & Library', group: 'command', icon: Activity },
  { id: 'scout', label: 'Live Trend Scout', group: 'command', icon: Compass },
  { id: 'playback-suite', label: 'Video Playback Suite', group: 'command', icon: Film },
  { id: 'casting-room', label: 'Casting & Crew', group: 'command', icon: UserPlus },
  { id: 'roadmap', label: 'App Roadmap', group: 'command', icon: Map },
  { id: 'social-gates', label: 'Social & CMS Gates', group: 'deploy', icon: Plug },
  { id: 'ledgers', label: 'Ledgers & AI Usage', group: 'deploy', icon: Flame },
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
      masterEnabled: false,
      youtubeShorts: false,
      xTwitter: false,
      threads: false,
      tiktok: false,
      beehiivNewsletter: false,
    },
    aiBudget: {
      dailyCallLimit: 200,
      dailyTokenLimit: 500000,
      monthlyHardUsdCeiling: 0,
    },
    roadmapItems: [],
    customEngines: DEFAULT_CUSTOM_ENGINES,
    engineOverrides: {},
  },
  winners: [],
  history: [],
  runs: [],
  socialGates: [],
  aiUsageLog: [],
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class StudioErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Render error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-lg border border-red-500/40 bg-[#111827] p-6 text-slate-100">
          <h2 className="text-base font-semibold text-red-300">Studio Panel Recovery</h2>
          <p className="mt-1 text-xs text-slate-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.removeItem('zerorun_studio_state_mirror_v1');
              } catch {
                // ignore
              }
              window.location.reload();
            }}
            className="mt-4 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Reset Local Cache & Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<StudioView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [state, setState] = useState<StudioState>(
    () => readLocalStateMirror() ?? DEFAULT_FALLBACK_STATE
  );
  const stateRef = useRef<StudioState>(state);
  stateRef.current = state;

  const [loadingState, setLoadingState] = useState(true);
  const [serverStateLoaded, setServerStateLoaded] = useState(false);
  const [prefillTopics, setPrefillTopics] = useState<
    Partial<Record<EngineId, TrendCandidate>>
  >({});
  const [selectedPlaybackRunId, setSelectedPlaybackRunId] = useState<string | undefined>(
    undefined
  );
  const [engineModal, setEngineModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    engine: RevenueEngineDefinition | null;
  }>({ open: false, mode: 'create', engine: null });

  // Firebase Auth & Cloud Sync state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  useEffect(() => {
    fetchStudioState()
      .then((loaded) => setState(loaded))
      .catch(() => {
        // Keep local mirror fallback if transient startup occurs
      })
      .finally(() => {
        setLoadingState(false);
        setServerStateLoaded(true);
      });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        syncedUidRef.current = null;
      }
    });
    return () => unsubscribe();
  }, []);

  const syncWithCloud = useCallback(async (firebaseUser: User) => {
    setCloudSyncing(true);
    setAuthError(null);
    try {
      await ensureUserWorkspace(firebaseUser);
      const { state: cloudState, seededCloud } = await loadCloudStudioState(
        firebaseUser.uid,
        stateRef.current
      );
      if (!seededCloud) {
        setState(cloudState);
        mirrorStateLocally(cloudState);
        // Keep local Express runner aligned with the signed-in user's cloud guardrails
        void updateConfigApi(cloudState.config).catch(() => {
          // Non-blocking alignment with local Express cache
        });
      }
      syncedUidRef.current = firebaseUser.uid;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync failed.';
      setAuthError(msg.length > 220 ? `${msg.slice(0, 220)}…` : msg);
    } finally {
      setCloudSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !serverStateLoaded || !user) return;
    if (syncedUidRef.current === user.uid) return;
    void syncWithCloud(user);
  }, [authReady, serverStateLoaded, user, syncWithCloud]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') return;
      if (code === 'auth/popup-blocked') {
        setAuthError('Browser blocked the Google sign-in popup. Please allow popups and try again.');
        return;
      }
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthError(null);
    try {
      await signOutUser();
      syncedUidRef.current = null;
      const localState = await fetchStudioState();
      setState(localState);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to sign out.');
    }
  };

  const runCloudTask = useCallback(
    async (task: (uid: string) => Promise<void>) => {
      if (!authReady || !user) return;
      setCloudSyncing(true);
      try {
        await task(user.uid);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to persist change to Firestore.';
        setAuthError(msg.length > 220 ? `${msg.slice(0, 220)}…` : msg);
      } finally {
        setCloudSyncing(false);
      }
    },
    [authReady, user]
  );

  const handleStateUpdate = useCallback(
    (next: StudioState) => {
      const prev = stateRef.current;
      setState(next);
      void runCloudTask((uid) => syncStateDeltaToCloud(uid, prev, next));
    },
    [runCloudTask]
  );

  const studioEngines = getAllStudioEngines(state.config);
  const activeEngineDef = studioEngines.find((e) => e.id === activeView);
  const currentNavLabel =
    STATIC_NAV_ITEMS.find((item) => item.id === activeView)?.label ??
    activeEngineDef?.shortLabel ??
    'Overview & Library';

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const runsToday = state.runs.filter(
    (r) => r.createdAt.startsWith(todayPrefix) && r.status !== 'aborted'
  ).length;

  const handleSaveConfig = async (next: Partial<StudioConfig>) => {
    const prevConfig = stateRef.current.config;
    const updated = await updateConfigApi(next);
    setState(updated);
    void runCloudTask((uid) => syncConfigToCloud(uid, prevConfig, updated.config));
  };

  const handleSaveEngine = async (engine: RevenueEngineDefinition) => {
    const currentConfig = stateRef.current.config;
    if (isBuiltInEngineId(engine.id)) {
      const nextOverrides = {
        ...(currentConfig.engineOverrides ?? {}),
        [engine.id]: {
          ...engine,
          isBuiltIn: true,
        },
      };
      await handleSaveConfig({ engineOverrides: nextOverrides });
    } else {
      const existing =
        currentConfig.customEngines !== undefined
          ? currentConfig.customEngines
          : DEFAULT_CUSTOM_ENGINES;
      const exists = existing.some((e) => e.id === engine.id);
      const nextCustom = exists
        ? existing.map((e) => (e.id === engine.id ? { ...engine, isBuiltIn: false } : e))
        : [...existing, { ...engine, isBuiltIn: false }];
      await handleSaveConfig({ customEngines: nextCustom });
      if (!exists) {
        setActiveView(engine.id);
      }
    }
  };

  const handleDeleteEngine = async (engineId: string) => {
    const currentConfig = stateRef.current.config;
    const existing =
      currentConfig.customEngines !== undefined
        ? currentConfig.customEngines
        : DEFAULT_CUSTOM_ENGINES;
    const nextCustom = existing.filter((e) => e.id !== engineId);
    await handleSaveConfig({ customEngines: nextCustom });
    if (activeView === engineId) {
      setActiveView('overview');
    }
  };

  const handleResetBuiltInEngine = async (engineId: string) => {
    const currentConfig = stateRef.current.config;
    const nextOverrides = { ...(currentConfig.engineOverrides ?? {}) };
    delete nextOverrides[engineId];
    await handleSaveConfig({ engineOverrides: nextOverrides });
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
    qualityTier?: QualityTier;
    productionDial?: number;
    referenceInput?: CampaignReferenceInput;
  }) => {
    const prev = stateRef.current;
    const { run, state: updatedState } = await runEnginePipelineApi(params);
    setState(updatedState);
    void runCloudTask(async (uid) => {
      const tasks: Array<Promise<void>> = [syncRunToCloud(uid, run)];
      const matchingHistory = updatedState.history.find((h) => h.topicHash === run.topicHash);
      if (matchingHistory) {
        tasks.push(syncHistoryUpsertToCloud(uid, matchingHistory));
      }
      tasks.push(
        syncNewAiUsageToCloud(uid, prev.aiUsageLog ?? [], updatedState.aiUsageLog ?? [])
      );
      await Promise.all(tasks);
    });
    return run;
  };

  const handlePromoteWinner = async (params: {
    engineId: EngineId;
    hook: string;
    scriptSnippet: string;
    criticScore: number;
    notes: string;
  }) => {
    const prevIds = new Set(stateRef.current.winners.map((w) => w.id));
    const updated = await promoteWinnerApi(params);
    setState(updated);
    const created = updated.winners.find((w) => !prevIds.has(w.id)) ?? updated.winners[0];
    if (created) {
      void runCloudTask((uid) => syncWinnerAddToCloud(uid, created));
    }
  };

  const handleDeleteWinner = async (id: string) => {
    const updated = await deleteWinnerApi(id);
    setState(updated);
    void runCloudTask((uid) => syncWinnerDeleteFromCloud(uid, id));
  };

  const handleDeleteHistory = async (topicHash: string) => {
    const updated = await deleteHistoryApi(topicHash);
    setState(updated);
    void runCloudTask((uid) => syncHistoryDeleteFromCloud(uid, topicHash));
  };

  const handleClearHistory = async () => {
    const prevHistory = stateRef.current.history;
    const updated = await clearAllHistoryApi();
    setState(updated);
    void runCloudTask((uid) => syncHistoryClearFromCloud(uid, prevHistory));
  };

  const handleClearAiUsage = async () => {
    const prevUsage = stateRef.current.aiUsageLog ?? [];
    const updated = await clearAiUsageLogApi();
    setState(updated);
    void runCloudTask((uid) => syncAiUsageClearFromCloud(uid, prevUsage));
  };

  const renderSidebarLinks = (group: 'command' | 'deploy', title: string) => (
    <div className="space-y-1">
      <p className="px-3 text-[11px] font-medium text-slate-500">{title}</p>
      {STATIC_NAV_ITEMS.filter((item) => item.group === group).map((item) => {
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

  const renderSidebarEngines = () => (
    <div className="space-y-1">
      <div className="flex items-center justify-between px-3">
        <p className="text-[11px] font-medium text-slate-500">Revenue Engines</p>
        <button
          type="button"
          onClick={() => {
            setEngineModal({ open: true, mode: 'create', engine: null });
            setMobileMenuOpen(false);
          }}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
          title="Create a new Revenue Engine"
        >
          <Plus className="h-3 w-3" />
          <span>New</span>
        </button>
      </div>
      {studioEngines.map((eng) => {
        const active = activeView === eng.id;
        return (
          <button
            key={eng.id}
            type="button"
            onClick={() => {
              setActiveView(eng.id);
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-slate-800/80 text-emerald-400'
                : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
            }`}
          >
            <span
              className="shrink-0"
              style={{ color: active ? '#34d399' : eng.accentColor || '#94a3b8' }}
            >
              <EngineIcon iconKey={eng.iconKey} className="h-4 w-4" />
            </span>
            <span className="truncate">{eng.shortLabel}</span>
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
            <button
              type="button"
              onClick={() => {
                setActiveView('overview');
                setMobileMenuOpen(false);
              }}
              className="font-display text-lg font-bold tracking-tight text-slate-100 hover:text-emerald-400 transition-colors whitespace-nowrap text-left"
              title="Back to Home (Overview & Revenue)"
            >
              ZeroRun Studio
            </button>
          </div>

          <nav className="space-y-5">
            {renderSidebarLinks('command', 'Command')}
            {renderSidebarEngines()}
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

      {/* Mobile & Tablet Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-64 flex-col justify-between overflow-y-auto border-r border-slate-800 bg-[#0D121D] p-4">
            <div className="space-y-6">
              <div className="flex items-center justify-between px-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('overview');
                    setMobileMenuOpen(false);
                  }}
                  className="font-display text-lg font-bold text-slate-100 hover:text-emerald-400 transition-colors text-left"
                >
                  ZeroRun Studio
                </button>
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
                {renderSidebarEngines()}
                {renderSidebarLinks('deploy', 'Memory & Deploy')}
              </nav>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Strict 1-Row Top Bar Contract */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-slate-800 bg-[#0A0E17]/95 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="rounded-md border border-slate-800 p-1.5 text-slate-300 hover:border-slate-600 hover:text-white lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            {activeView !== 'overview' && (
              <button
                type="button"
                onClick={() => {
                  setActiveView('overview');
                  setMobileMenuOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#111827] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                title="Back to Home"
              >
                <Home className="h-3.5 w-3.5" />
                <span>Home</span>
              </button>
            )}
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <button
                type="button"
                onClick={() => {
                  setActiveView('overview');
                  setMobileMenuOpen(false);
                }}
                className="font-medium text-slate-300 hover:text-emerald-400 transition-colors whitespace-nowrap"
              >
                ZeroRun Studio
              </button>
              <span aria-hidden="true">/</span>
              <span className="text-slate-100 font-medium truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <FirebaseAuthControl
              user={user}
              authReady={authReady}
              syncing={cloudSyncing}
              authError={authError}
              onSignIn={() => void handleGoogleSignIn()}
              onSignOut={() => void handleGoogleSignOut()}
              onManualSync={() => {
                if (user) void syncWithCloud(user);
              }}
              onDismissError={() => setAuthError(null)}
            />
            <button
              type="button"
              onClick={() => setActiveView('github-kit')}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export GitHub Kit</span>
              <span className="sm:hidden">Kit</span>
            </button>
          </div>
        </header>

        {/* Active Viewport */}
        <main className="mx-auto w-full max-w-[1240px] flex-1 p-4 sm:p-6 lg:p-8">
          <StudioErrorBoundary>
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
              onStateUpdate={handleStateUpdate}
              onPlayRun={(runId) => {
                setSelectedPlaybackRunId(runId);
                setActiveView('playback-suite');
              }}
              onOpenCastingRoom={() => setActiveView('casting-room')}
              onCreateEngine={() =>
                setEngineModal({ open: true, mode: 'create', engine: null })
              }
              onEditEngine={(engine) =>
                setEngineModal({ open: true, mode: 'edit', engine })
              }
            />
          ) : activeView === 'scout' ? (
            <TrendScoutPanel
              config={state.config}
              onDispatchToEngine={handleDispatchToEngine}
              onSaveConfig={handleSaveConfig}
            />
          ) : activeView === 'playback-suite' ? (
            <VideoPlaybackSuite
              runs={state.runs}
              selectedRunId={selectedPlaybackRunId}
              config={state.config}
              socialGates={state.socialGates}
              history={state.history}
              onSaveConfig={handleSaveConfig}
              onStateUpdate={handleStateUpdate}
              onPromoteWinner={handlePromoteWinner}
              onGoToEngine={(eid) => setActiveView(eid)}
              onOpenGates={() => setActiveView('social-gates')}
              onOpenGuardrails={() => setActiveView('overview')}
            />
          ) : activeView === 'casting-room' ? (
            <AgentInterviewRoom
              config={state.config}
              onSaveConfig={handleSaveConfig}
              onStateUpdate={handleStateUpdate}
              onOpenEngine={(eid) => setActiveView(eid)}
            />
          ) : activeView === 'roadmap' ? (
            <RoadmapPanel
              config={state.config}
              aiUsageLog={state.aiUsageLog ?? []}
              modelQuotaLocks={state.modelQuotaLocks ?? {}}
              onSaveConfig={handleSaveConfig}
              onStateUpdate={handleStateUpdate}
              onOpenCastingRoom={() => setActiveView('casting-room')}
            />
          ) : activeView === 'social-gates' ? (
            <SocialGatesPanel
              gates={state.socialGates ?? []}
              runs={state.runs}
              config={state.config}
              history={state.history}
              onStateUpdate={handleStateUpdate}
            />
          ) : activeView === 'ledgers' ? (
            <LedgersPanel
              state={state}
              onAddWinner={handlePromoteWinner}
              onDeleteWinner={handleDeleteWinner}
              onDeleteHistory={handleDeleteHistory}
              onClearHistory={handleClearHistory}
              onSaveConfig={handleSaveConfig}
              onClearAiUsage={handleClearAiUsage}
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
              onStateUpdate={handleStateUpdate}
              onOpenPlaybackSuite={() => setActiveView('playback-suite')}
              onOpenGates={() => setActiveView('social-gates')}
              onOpenGuardrails={() => setActiveView('overview')}
              onOpenCastingRoom={() => setActiveView('casting-room')}
              onEditEngine={(engine) =>
                setEngineModal({ open: true, mode: 'edit', engine })
              }
            />
          )}
          </StudioErrorBoundary>
        </main>
      </div>

      {/* Modular Revenue Engine Create / Edit Modal */}
      <EngineEditorModal
        open={engineModal.open}
        mode={engineModal.mode}
        initialEngine={engineModal.engine}
        config={state.config}
        onClose={() => setEngineModal((prev) => ({ ...prev, open: false }))}
        onSaveEngine={handleSaveEngine}
        onDeleteEngine={handleDeleteEngine}
        onResetBuiltIn={handleResetBuiltInEngine}
        onStateUpdate={handleStateUpdate}
      />
    </div>
  );
}
