import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Film,
  Flame,
  FolderGit2,
  GripVertical,
  HardDrive,
  Home,
  Map,
  Menu,
  Pencil,
  Plug,
  Plus,
  RotateCcw,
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
  RoadmapItem,
  StudioConfig,
  StudioState,
  TrendCandidate,
} from './types.ts';
import {
  DEFAULT_CUSTOM_ENGINES,
  getAllStudioEngines,
  isBuiltInEngineId,
  stripEngineCodePrefix,
} from './lib/engineRegistry.ts';
import { installClientErrorCollector } from './lib/clientErrorBuffer.ts';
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
import { EngineWorkspace } from './components/EngineWorkspace.tsx';
import { EngineEditorModal } from './components/EngineEditorModal.tsx';
import { EngineIcon } from './components/EngineIcon.tsx';
import type {
  MockupOrder,
  PersonalClientMockupData,
} from './components/PersonalClientMockupView.tsx';

// Lazy-loaded heavy secondary workspace views for snappier initial load & smaller main bundle
const TrendScoutPanel = lazy(() =>
  import('./components/TrendScoutPanel.tsx').then((m) => ({ default: m.TrendScoutPanel }))
);
const VideoPlaybackSuite = lazy(() =>
  import('./components/VideoPlaybackSuite.tsx').then((m) => ({ default: m.VideoPlaybackSuite }))
);
const AgentInterviewRoom = lazy(() =>
  import('./components/AgentInterviewRoom.tsx').then((m) => ({ default: m.AgentInterviewRoom }))
);
const RoadmapPanel = lazy(() =>
  import('./components/RoadmapPanel.tsx').then((m) => ({ default: m.RoadmapPanel }))
);
const SocialGatesPanel = lazy(() =>
  import('./components/SocialGatesPanel.tsx').then((m) => ({ default: m.SocialGatesPanel }))
);
const LedgersPanel = lazy(() =>
  import('./components/LedgersPanel.tsx').then((m) => ({ default: m.LedgersPanel }))
);
const GoogleDrivePanel = lazy(() =>
  import('./components/GoogleDrivePanel.tsx').then((m) => ({ default: m.GoogleDrivePanel }))
);
const GithubKitPanel = lazy(() =>
  import('./components/GithubKitPanel.tsx').then((m) => ({ default: m.GithubKitPanel }))
);
const LiveStorefrontMockup = lazy(() =>
  import('./components/LiveStorefrontMockup.tsx').then((m) => ({ default: m.LiveStorefrontMockup }))
);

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

const OPEN_TABS_STORAGE_KEY = 'zerorun_open_workspace_tabs_v1';

function buildViewHref(view: StudioView): string {
  return `?view=${encodeURIComponent(view)}`;
}

function readViewFromUrl(): StudioView {
  try {
    const raw = new URLSearchParams(window.location.search).get('view')?.trim();
    if (raw) return raw as StudioView;
  } catch {
    // Ignore URL parsing errors
  }
  return 'overview';
}

function loadInitialOpenTabs(initialView: StudioView): StudioView[] {
  try {
    const raw = localStorage.getItem(OPEN_TABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((v): v is StudioView => typeof v === 'string' && v.trim().length > 0)
          .slice(0, 12);
        if (cleaned.length > 0) {
          return cleaned.includes(initialView)
            ? cleaned
            : [...cleaned, initialView].slice(-12);
        }
      }
    }
  } catch {
    // Ignore storage issues
  }
  return initialView === 'overview' ? ['overview'] : ['overview', initialView];
}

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
      customEngineEarnings: {},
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
      paidFallbackOnFreeFail: true,
      leanTokenMode: true,
    },
    roadmapItems: [],
    customEngines: DEFAULT_CUSTOM_ENGINES,
    engineOverrides: {},
    engineOrder: [],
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
  const [standalonePreview, setStandalonePreview] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('preview') === 'storefront';
    } catch {
      return false;
    }
  });
  const [standaloneMockup, setStandaloneMockup] = useState<PersonalClientMockupData | null>(null);

  useEffect(() => {
    if (!standalonePreview) return;
    let active = true;
    fetch('/api/private-roadmap-mockup')
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { available?: boolean; data?: PersonalClientMockupData } | null) => {
        if (active && payload?.available && payload.data?.storefront) {
          setStandaloneMockup(payload.data);
        }
      })
      .catch(() => {
        // Ignore if local preview data is unavailable
      });
    return () => {
      active = false;
    };
  }, [standalonePreview]);

  const exitStandalonePreview = (targetView?: StudioView) => {
    setStandalonePreview(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('preview');
      if (targetView) {
        url.searchParams.set('view', targetView);
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history restrictions
    }
    if (targetView) {
      setActiveViewState(targetView);
    }
  };

  const handleStandaloneOrderPlaced = async (newOrder: MockupOrder) => {
    if (!standaloneMockup) return;
    const nextData: PersonalClientMockupData = {
      ...standaloneMockup,
      orders: [newOrder, ...standaloneMockup.orders],
    };
    setStandaloneMockup(nextData);
    try {
      await fetch('/api/private-roadmap-mockup', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: nextData }),
      });
    } catch {
      // Keep local preview responsive
    }
  };

  const [activeView, setActiveViewState] = useState<StudioView>(() => readViewFromUrl());
  const [openTabs, setOpenTabs] = useState<StudioView[]>(() =>
    loadInitialOpenTabs(readViewFromUrl())
  );
  const [tabPickerOpen, setTabPickerOpen] = useState(false);
  const tabPickerRef = useRef<HTMLDivElement | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [roadmapClientFilter, setRoadmapClientFilter] = useState<string>('all');
  const [state, setState] = useState<StudioState>(
    () => readLocalStateMirror() ?? DEFAULT_FALLBACK_STATE
  );
  const stateRef = useRef<StudioState>(state);
  stateRef.current = state;

  const setActiveView = useCallback(
    (nextView: StudioView, options?: { skipHistory?: boolean }) => {
      setActiveViewState(nextView);
      setOpenTabs((prev) => {
        const next = prev.includes(nextView) ? prev : [...prev, nextView].slice(-12);
        try {
          localStorage.setItem(OPEN_TABS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage issues
        }
        return next;
      });
      if (!options?.skipHistory) {
        try {
          const targetHref = buildViewHref(nextView);
          if (window.location.search !== targetHref) {
            window.history.pushState({ view: nextView }, '', targetHref);
          }
        } catch {
          // Ignore history errors in restricted frames
        }
      }
    },
    []
  );

  const closeWorkspaceTab = useCallback(
    (tabToClose: StudioView) => {
      setOpenTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.indexOf(tabToClose);
        const next = prev.filter((t) => t !== tabToClose);
        try {
          localStorage.setItem(OPEN_TABS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage issues
        }
        if (activeView === tabToClose) {
          const fallback = next[Math.max(0, idx - 1)] ?? next[0] ?? 'overview';
          setActiveViewState(fallback);
          try {
            window.history.pushState({ view: fallback }, '', buildViewHref(fallback));
          } catch {
            // Ignore history errors
          }
        }
        return next;
      });
    },
    [activeView]
  );

  const closeOtherTabs = useCallback(() => {
    const next: StudioView[] = [activeView];
    setOpenTabs(next);
    try {
      localStorage.setItem(OPEN_TABS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage issues
    }
  }, [activeView]);

  const handleNavAnchorClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, targetView: StudioView) => {
      // Allow native browser new-tab / new-window shortcuts (Ctrl/Cmd/Shift/middle-click)
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      setActiveView(targetView);
      setMobileMenuOpen(false);
      setTabPickerOpen(false);
    },
    [setActiveView]
  );

  // Sync browser Back / Forward buttons with activeView & open tabs
  useEffect(() => {
    const onPopState = () => {
      const fromUrl = readViewFromUrl();
      setActiveView(fromUrl, { skipHistory: true });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setActiveView]);

  // Close the "+" tab picker dropdown on outside click
  useEffect(() => {
    if (!tabPickerOpen) return;
    const onDown = (ev: MouseEvent) => {
      if (tabPickerRef.current && !tabPickerRef.current.contains(ev.target as Node)) {
        setTabPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [tabPickerOpen]);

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

  // Sidebar Revenue Engines reorder & inline rename state
  const [editingEngines, setEditingEngines] = useState(false);
  const [draggedEngineId, setDraggedEngineId] = useState<string | null>(null);
  const [dragOverEngineId, setDragOverEngineId] = useState<string | null>(null);
  const [renamingEngineId, setRenamingEngineId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Firebase Auth & Cloud Sync state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  useEffect(() => {
    installClientErrorCollector();
  }, []);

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

  const handleMoveEngine = async (engineId: string, direction: -1 | 1) => {
    const currentIds = studioEngines.map((e) => e.id);
    const idx = currentIds.indexOf(engineId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= currentIds.length) return;
    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);
    await handleSaveConfig({ engineOrder: nextIds });
  };

  const handleReorderEngine = async (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const currentIds = studioEngines.map((e) => e.id);
    const fromIdx = currentIds.indexOf(sourceId);
    const toIdx = currentIds.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    await handleSaveConfig({ engineOrder: nextIds });
  };

  const handleStartInlineRename = (eng: RevenueEngineDefinition) => {
    setRenamingEngineId(eng.id);
    setRenameDraft(stripEngineCodePrefix(eng.shortLabel || eng.name));
  };

  const handleCommitInlineRename = async (eng: RevenueEngineDefinition) => {
    const cleaned = stripEngineCodePrefix(renameDraft).trim().slice(0, 60);
    setRenamingEngineId(null);
    setRenameDraft('');
    const currentClean = stripEngineCodePrefix(eng.shortLabel || eng.name);
    if (!cleaned || cleaned === currentClean) return;
    await handleSaveEngine({
      ...eng,
      name: cleaned,
      shortLabel: `${eng.code}. ${cleaned}`,
    });
  };

  const handleResetEngineOrder = async () => {
    await handleSaveConfig({ engineOrder: [] });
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

  const handlePromoteDriveIdeaToRoadmap = async (item: {
    phase: RoadmapItem['phase'];
    title: string;
    detail: string;
    railOrStack: string;
    status: RoadmapItem['status'];
    clientId?: string;
  }) => {
    const existing = stateRef.current.config.roadmapItems ?? [];
    const created: RoadmapItem = {
      id: `rm-drive-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      phase: item.phase,
      title: item.title,
      detail: item.detail,
      railOrStack: item.railOrStack,
      status: item.status,
      ...(item.clientId ? { clientId: item.clientId } : {}),
      isCustom: true,
      sortOrder: 0,
    };
    await handleSaveConfig({ roadmapItems: [created, ...existing] });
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
          <a
            key={item.id}
            href={buildViewHref(item.id)}
            onClick={(e) => handleNavAnchorClick(e, item.id)}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-slate-800/80 text-emerald-400'
                : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
            <span className="truncate">{item.label}</span>
          </a>
        );
      })}
    </div>
  );

  const hasCustomEngineOrder = (state.config.engineOrder?.length ?? 0) > 0;

  const renderSidebarEngines = () => (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 px-3">
        <p className="text-[11px] font-medium text-slate-500">Revenue Engines</p>
        <div className="flex items-center gap-2 shrink-0">
          {editingEngines ? (
            <>
              {hasCustomEngineOrder && (
                <button
                  type="button"
                  onClick={() => void handleResetEngineOrder()}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-slate-200 whitespace-nowrap shrink-0"
                  title="Reset engine order to default"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditingEngines(false);
                  setRenamingEngineId(null);
                  setDraggedEngineId(null);
                  setDragOverEngineId(null);
                }}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
                title="Finish reordering and renaming"
              >
                <Check className="h-3 w-3" />
                <span>Done</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setEditingEngines(true)}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-slate-200 whitespace-nowrap shrink-0"
                title="Reorder or rename revenue engines"
              >
                <Pencil className="h-2.5 w-2.5" />
                <span>Edit</span>
              </button>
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
            </>
          )}
        </div>
      </div>

      {editingEngines && (
        <p className="px-3 pb-0.5 text-[10px] text-slate-500">
          Drag, use arrows, or click a name to rename.
        </p>
      )}

      {studioEngines.map((eng, idx) => {
        const active = activeView === eng.id;
        if (!editingEngines) {
          return (
            <a
              key={eng.id}
              href={buildViewHref(eng.id)}
              onClick={(e) => handleNavAnchorClick(e, eng.id)}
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
            </a>
          );
        }

        const isRenaming = renamingEngineId === eng.id;
        const isDragging = draggedEngineId === eng.id;
        const isDragOver = dragOverEngineId === eng.id && draggedEngineId !== eng.id;
        const displayName = stripEngineCodePrefix(eng.shortLabel || eng.name);

        return (
          <div
            key={eng.id}
            draggable={!isRenaming}
            onDragStart={(e) => {
              setDraggedEngineId(eng.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', eng.id);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverEngineId !== eng.id) {
                setDragOverEngineId(eng.id);
              }
            }}
            onDragLeave={() => {
              if (dragOverEngineId === eng.id) {
                setDragOverEngineId(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const sourceId = draggedEngineId || e.dataTransfer.getData('text/plain');
              setDraggedEngineId(null);
              setDragOverEngineId(null);
              if (sourceId && sourceId !== eng.id) {
                void handleReorderEngine(sourceId, eng.id);
              }
            }}
            onDragEnd={() => {
              setDraggedEngineId(null);
              setDragOverEngineId(null);
            }}
            className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors ${
              isDragOver
                ? 'border-emerald-500/70 bg-emerald-950/25'
                : 'border-slate-800 bg-[#111827]/80 hover:border-slate-700'
            } ${isDragging ? 'opacity-45' : ''}`}
          >
            <GripVertical
              className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-500 active:cursor-grabbing"
              aria-hidden="true"
            />
            <span
              className="shrink-0"
              style={{ color: eng.accentColor || '#94a3b8' }}
            >
              <EngineIcon iconKey={eng.iconKey} className="h-3.5 w-3.5" />
            </span>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
              {eng.code}.
            </span>

            {isRenaming ? (
              <input
                type="text"
                value={renameDraft}
                autoFocus
                maxLength={60}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={() => void handleCommitInlineRename(eng)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCommitInlineRename(eng);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenamingEngineId(null);
                    setRenameDraft('');
                  }
                }}
                aria-label={`Rename ${displayName}`}
                className="min-w-0 flex-1 rounded border border-emerald-500/60 bg-[#0A0E17] px-1.5 py-0.5 text-xs text-slate-100 focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => handleStartInlineRename(eng)}
                className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-200 hover:text-emerald-300"
                title={`Click to rename "${displayName}"`}
              >
                {displayName}
              </button>
            )}

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => void handleMoveEngine(eng.id, -1)}
                aria-label={`Move ${displayName} up`}
                title="Move up"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === studioEngines.length - 1}
                onClick={() => void handleMoveEngine(eng.id, 1)}
                aria-label={`Move ${displayName} down`}
                title="Move down"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const resolveTabMeta = (tabId: StudioView) => {
    const staticItem = STATIC_NAV_ITEMS.find((item) => item.id === tabId);
    if (staticItem) {
      return {
        label: staticItem.label,
        renderIcon: (isActive: boolean) => {
          const Icon = staticItem.icon;
          return (
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}
            />
          );
        },
      };
    }
    const eng = studioEngines.find((e) => e.id === tabId);
    if (eng) {
      return {
        label: eng.shortLabel,
        renderIcon: (isActive: boolean) => (
          <span
            className="shrink-0"
            style={{ color: isActive ? '#34d399' : eng.accentColor || '#94a3b8' }}
          >
            <EngineIcon iconKey={eng.iconKey} className="h-3.5 w-3.5" />
          </span>
        ),
      };
    }
    return null;
  };

  const validOpenTabs = openTabs.filter((id) => Boolean(resolveTabMeta(id)));
  const tabsToRender: StudioView[] =
    validOpenTabs.length > 0 ? validOpenTabs : [activeView];

  const availableTabsToAdd: Array<{ id: StudioView; label: string; section: string }> = [
    ...STATIC_NAV_ITEMS.map((item) => ({
      id: item.id as StudioView,
      label: item.label,
      section: item.group === 'command' ? 'Command' : 'Memory & Deploy',
    })),
    ...studioEngines.map((eng) => ({
      id: eng.id as StudioView,
      label: eng.shortLabel,
      section: 'Revenue Engines',
    })),
  ].filter((entry) => !tabsToRender.includes(entry.id));

  return (
    <div className="flex min-h-screen bg-[#0A0E17] text-[#F1F5F9]">
      {/* Desktop Fixed Sidebar (248px) */}
      <aside className="hidden w-[248px] shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0D121D] lg:flex">
        <div className="p-4 space-y-6">
          <div className="px-3 pt-1">
            <a
              href={buildViewHref('overview')}
              onClick={(e) => handleNavAnchorClick(e, 'overview')}
              className="inline-block font-display text-lg font-bold tracking-tight text-slate-100 hover:text-emerald-400 transition-colors whitespace-nowrap text-left"
              title="Back to Home (Overview & Revenue) · Right-click to open in new tab"
            >
              ZeroRun Studio
            </a>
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
                <a
                  href={buildViewHref('overview')}
                  onClick={(e) => handleNavAnchorClick(e, 'overview')}
                  className="font-display text-lg font-bold text-slate-100 hover:text-emerald-400 transition-colors text-left"
                >
                  ZeroRun Studio
                </a>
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
              <a
                href={buildViewHref('overview')}
                onClick={(e) => handleNavAnchorClick(e, 'overview')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#111827] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                title="Back to Home · Right-click to open in new tab"
              >
                <Home className="h-3.5 w-3.5" />
                <span>Home</span>
              </a>
            )}
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <a
                href={buildViewHref('overview')}
                onClick={(e) => handleNavAnchorClick(e, 'overview')}
                className="font-medium text-slate-300 hover:text-emerald-400 transition-colors whitespace-nowrap"
              >
                ZeroRun Studio
              </a>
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
            <a
              href={buildViewHref('github-kit')}
              onClick={(e) => handleNavAnchorClick(e, 'github-kit')}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export GitHub Kit</span>
              <span className="sm:hidden">Kit</span>
            </a>
          </div>
        </header>

        {/* Browser-Style Workspace Navigational Tab Bar (Left-Click Switch · Middle/Ctrl/Right-Click Open in New Browser Tab) */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0D121D] px-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
            {tabsToRender.map((tabId) => {
              const meta = resolveTabMeta(tabId);
              if (!meta) return null;
              const isActive = activeView === tabId;
              return (
                <div
                  key={tabId}
                  className={`group flex items-center rounded-md border transition-colors shrink-0 ${
                    isActive
                      ? 'border-emerald-500/45 bg-[#111827] text-slate-100'
                      : 'border-transparent bg-transparent text-slate-400 hover:border-slate-800 hover:bg-[#111827]/60 hover:text-slate-200'
                  }`}
                >
                  <a
                    href={buildViewHref(tabId)}
                    onClick={(e) => handleNavAnchorClick(e, tabId)}
                    title={`${meta.label} · Right-click or Ctrl+Click to open in a new browser tab`}
                    className="flex items-center gap-1.5 py-1 pl-2.5 pr-1.5 text-[11px] font-medium whitespace-nowrap"
                  >
                    {meta.renderIcon(isActive)}
                    <span className="max-w-[148px] truncate">{meta.label}</span>
                  </a>
                  {tabsToRender.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeWorkspaceTab(tabId);
                      }}
                      title={`Close ${meta.label} tab`}
                      aria-label={`Close ${meta.label} tab`}
                      className={`mr-1 rounded p-0.5 transition-colors ${
                        isActive
                          ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                          : 'text-slate-500 opacity-70 hover:bg-slate-800 hover:text-white group-hover:opacity-100'
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* "+" Open New In-App Tab Picker */}
            {availableTabsToAdd.length > 0 && (
              <div ref={tabPickerRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setTabPickerOpen((v) => !v)}
                  title="Open another studio view in a tab"
                  aria-label="Open new tab"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-800 bg-[#111827]/70 text-slate-400 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                {tabPickerOpen && (
                  <div className="fixed left-4 right-4 top-24 z-40 max-h-72 overflow-y-auto rounded-lg border border-slate-700 bg-[#111827] p-1.5 shadow-xl sm:absolute sm:left-0 sm:right-auto sm:top-full sm:mt-1.5 sm:w-56">
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Open Tab (Right-click for Browser Tab)
                    </p>
                    {availableTabsToAdd.map((entry) => (
                      <a
                        key={entry.id}
                        href={buildViewHref(entry.id)}
                        onClick={(e) => handleNavAnchorClick(e, entry.id)}
                        className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-xs text-slate-200 transition-colors hover:bg-slate-800 hover:text-emerald-300"
                      >
                        <span className="truncate">{entry.label}</span>
                        <span className="font-mono text-[9px] text-slate-500 shrink-0">
                          {entry.section === 'Revenue Engines' ? 'Engine' : 'View'}
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {tabsToRender.length >= 3 && (
            <button
              type="button"
              onClick={closeOtherTabs}
              className="hidden shrink-0 font-mono text-[10px] text-slate-500 transition-colors hover:text-slate-300 sm:inline"
              title="Close all tabs except the current one"
            >
              Close others
            </button>
          )}
        </div>

        {/* Active Viewport */}
        <main className="mx-auto w-full max-w-[1240px] flex-1 p-4 sm:p-6 lg:p-8">
          <StudioErrorBoundary>
            <Suspense
              fallback={
                <div className="space-y-4 animate-pulse">
                  <div className="h-7 w-56 rounded bg-slate-800/80" />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-28 rounded-lg border border-slate-800 bg-[#111827]/70" />
                    ))}
                  </div>
                </div>
              }
            >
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
                  onLogBugToRoadmap={handlePromoteDriveIdeaToRoadmap}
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
                  initialClientFilter={roadmapClientFilter}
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
                  onPromoteToRoadmap={handlePromoteDriveIdeaToRoadmap}
                />
              ) : activeView === 'github-kit' ? (
                <GithubKitPanel state={state} />
              ) : (
                <EngineWorkspace
                  engineId={activeView}
                  state={state}
                  ownerUid={user?.uid ?? null}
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
                  onOpenMainRoadmapForClient={(clientId) => {
                    setRoadmapClientFilter(clientId);
                    setActiveView('roadmap');
                  }}
                />
              )}
            </Suspense>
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

      {standalonePreview && standaloneMockup?.storefront && (
        <Suspense fallback={null}>
          <LiveStorefrontMockup
            data={standaloneMockup}
            onOrderPlaced={handleStandaloneOrderPlaced}
            onSwitchToManager={() => exitStandalonePreview('roadmap')}
            onClose={() => exitStandalonePreview('roadmap')}
          />
        </Suspense>
      )}
    </div>
  );
}
