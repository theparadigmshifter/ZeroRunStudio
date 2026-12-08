import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Filter,
  Inbox,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Tag,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { SocialGateId, SocialGateStatus } from '../types.ts';
import {
  getWorkspaceAccessToken,
  initWorkspaceAuth,
  workspaceLogout,
  workspaceSignIn,
} from '../lib/driveAuth.ts';
import {
  archiveGmailMessage,
  buildGmailAlias,
  createGmailAliasFilter,
  createOrFindGmailLabel,
  getGmailProfile,
  listGmailFilters,
  listGmailLabels,
  listGmailMessages,
  sendGmailMessage,
  trashGmailMessage,
  type GmailFilter,
  type GmailLabel,
  type GmailMessageSummary,
} from '../lib/gmailApi.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';

export type SocialChannelKey =
  | 'youtubeShorts'
  | 'xTwitter'
  | 'threads'
  | 'tiktok'
  | 'instagramReels'
  | 'beehiivNewsletter'
  | 'redditBrand'
  | 'buffer';

export interface ManagedSocialAccount {
  id: string;
  platform: SocialChannelKey;
  platformLabel: string;
  handle: string;
  displayName: string;
  bio: string;
  gmailAlias: string;
  gmailLabelName: string;
  gmailLabelCreated?: boolean;
  gmailFilterCreated?: boolean;
  status: 'planning' | 'alias_ready' | 'signup_started' | 'verified' | 'linked';
  linkedGateId?: SocialGateId;
  createdAt: string;
}

interface ChannelCatalogEntry {
  key: SocialChannelKey;
  label: string;
  slug: string;
  signupUrl: string;
  gateId?: SocialGateId;
  engines: string;
  handlePrefix: string;
  defaultBio: string;
}

const CHANNEL_CATALOG: ChannelCatalogEntry[] = [
  {
    key: 'youtubeShorts',
    label: 'YouTube Shorts',
    slug: 'youtube',
    signupUrl: 'https://www.youtube.com/create_channel',
    gateId: 'youtubeShorts',
    engines: 'Engine 01 (Satire) · Engine 02 (Comic)',
    handlePrefix: '@zerorun_',
    defaultBio: 'Dry gaming & tech satire in 45 seconds. Zero fluff.',
  },
  {
    key: 'xTwitter',
    label: 'X (Twitter)',
    slug: 'x',
    signupUrl: 'https://x.com/i/flow/signup',
    gateId: 'xTwitter',
    engines: 'Engine 03 (Trend-Jacking Bot)',
    handlePrefix: '@zerorun_',
    defaultBio: 'Sub-230 character tech & hardware commentary. Zero hashtags.',
  },
  {
    key: 'threads',
    label: 'Threads',
    slug: 'threads',
    signupUrl: 'https://www.threads.net/',
    gateId: 'threads',
    engines: 'Engine 03 (Trend-Jacking Bot)',
    handlePrefix: '@zerorun_',
    defaultBio: 'Sharp tech takes, weird science threads & creator dispatches.',
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    slug: 'tiktok',
    signupUrl: 'https://www.tiktok.com/signup',
    gateId: 'tiktok',
    engines: 'Engine 01 (Satire) · Engine 02 (Comic)',
    handlePrefix: '@zerorun_',
    defaultBio: 'Dark noir gaming commentary & strange history reels.',
  },
  {
    key: 'instagramReels',
    label: 'Instagram Reels',
    slug: 'instagram',
    signupUrl: 'https://www.instagram.com/accounts/emailsignup/',
    gateId: 'buffer',
    engines: 'Engine 01 & 02 (via Buffer / Metricool)',
    handlePrefix: '@zerorun_',
    defaultBio: 'Anime-noir vertical cuts on hardware drama & weird history.',
  },
  {
    key: 'beehiivNewsletter',
    label: 'Beehiiv Newsletter',
    slug: 'beehiiv',
    signupUrl: 'https://app.beehiiv.com/sign_up',
    gateId: 'beehiivNewsletter',
    engines: 'Engine 03 Funnel · Engine 04 Digest',
    handlePrefix: 'zerorun-dispatch',
    defaultBio: 'Weekly zero-fluff hardware, gaming & AI roundup.',
  },
  {
    key: 'redditBrand',
    label: 'Reddit Creator Account',
    slug: 'reddit',
    signupUrl: 'https://www.reddit.com/register/',
    engines: 'Trend Scout & Community Distribution',
    handlePrefix: 'u/zerorun_',
    defaultBio: 'Original comic panels, GPU benchmarks & dry industry breakdowns.',
  },
  {
    key: 'buffer',
    label: 'Buffer / Metricool Hub',
    slug: 'scheduler',
    signupUrl: 'https://login.buffer.com/signup',
    gateId: 'buffer',
    engines: 'Multi-Channel Cross-Posting Queue',
    handlePrefix: 'zerorun-hub',
    defaultBio: 'Central social publishing hub for all ZeroRun Studio channels.',
  },
];

const ACCOUNTS_STORAGE_KEY = 'zerorun_managed_social_accounts_v1';

function loadAccounts(): ManagedSocialAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ManagedSocialAccount[]) : [];
  } catch {
    return [];
  }
}

function saveAccounts(items: ManagedSocialAccount[]): void {
  try {
    localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

type PendingGmailMutation =
  | {
      kind: 'setup-routing';
      account: ManagedSocialAccount;
      title: string;
      description: string;
      details: string[];
    }
  | {
      kind: 'send-email';
      to: string;
      subject: string;
      body: string;
      title: string;
      description: string;
      details: string[];
    }
  | {
      kind: 'archive-message';
      message: GmailMessageSummary;
      title: string;
      description: string;
      details: string[];
    }
  | {
      kind: 'trash-message';
      message: GmailMessageSummary;
      title: string;
      description: string;
      details: string[];
    };

interface SocialAccountsGmailManagerProps {
  mode: 'accounts' | 'gmail';
  gates: SocialGateStatus[];
  onLinkGate: (gateId: SocialGateId) => void;
  onOpenGmailTab: () => void;
}

export const SocialAccountsGmailManager: React.FC<SocialAccountsGmailManagerProps> = ({
  mode,
  gates,
  onLinkGate,
  onOpenGmailTab,
}) => {
  // Workspace / Gmail auth (in-memory token only)
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Gmail live state
  const [gmailAddress, setGmailAddress] = useState<string>('');
  const [labels, setLabels] = useState<GmailLabel[]>([]);
  const [filters, setFilters] = useState<GmailFilter[]>([]);
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageSummary | null>(null);
  const [loadingGmail, setLoadingGmail] = useState(false);
  const [gmailSearch, setGmailSearch] = useState('');
  const [selectedAccountFilterId, setSelectedAccountFilterId] = useState<string>('all');

  // Managed social accounts state
  const [accounts, setAccounts] = useState<ManagedSocialAccount[]>(() => loadAccounts());
  const [platform, setPlatform] = useState<SocialChannelKey>('youtubeShorts');
  const [brandSlug, setBrandSlug] = useState('zerorun');
  const [handleInput, setHandleInput] = useState('@zerorun_satire');
  const [displayNameInput, setDisplayNameInput] = useState('ZeroRun Satire');
  const [bioInput, setBioInput] = useState(CHANNEL_CATALOG[0].defaultBio);
  const [customEmailInput, setCustomEmailInput] = useState('');

  // Compose email drawer state
  const [showCompose, setShowCompose] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  // Feedback & confirmation modal
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingMutation, setPendingMutation] = useState<PendingGmailMutation | null>(null);
  const [mutating, setMutating] = useState(false);

  const selectedCatalog = useMemo(
    () => CHANNEL_CATALOG.find((c) => c.key === platform) ?? CHANNEL_CATALOG[0],
    [platform]
  );

  const computedAlias = useMemo(() => {
    if (customEmailInput.trim()) return customEmailInput.trim();
    const base = gmailAddress || user?.email || 'yourname@gmail.com';
    const tag = `${brandSlug.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'studio'}-${selectedCatalog.slug}`;
    return buildGmailAlias(base, tag);
  }, [customEmailInput, gmailAddress, user?.email, brandSlug, selectedCatalog.slug]);

  const loadGmailState = async (activeToken: string, queryOverride?: string) => {
    setLoadingGmail(true);
    setError(null);
    try {
      const [profile, labelList, filterList, msgList] = await Promise.all([
        getGmailProfile(activeToken),
        listGmailLabels(activeToken),
        listGmailFilters(activeToken).catch(() => [] as GmailFilter[]),
        listGmailMessages({
          token: activeToken,
          query: queryOverride !== undefined ? queryOverride : gmailSearch,
          maxResults: 15,
        }),
      ]);
      setGmailAddress(profile.emailAddress);
      setLabels(labelList);
      setFilters(filterList);
      setMessages(msgList);
      if (msgList.length > 0 && !selectedMessage) {
        setSelectedMessage(msgList[0]);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read Gmail mailbox. Try signing in with Google again.'
      );
    } finally {
      setLoadingGmail(false);
    }
  };

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (signedUser, activeToken) => {
        setUser(signedUser);
        setToken(activeToken);
        setNeedsAuth(false);
        void loadGmailState(activeToken);
      },
      (maybeUser) => {
        setUser(maybeUser);
        setToken(null);
        setNeedsAuth(true);
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistAccounts = (next: ManagedSocialAccount[]) => {
    setAccounts(next);
    saveAccounts(next);
  };

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setError(null);
    try {
      const res = await workspaceSignIn();
      setUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
      await loadGmailState(res.accessToken);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google sign-in failed or was cancelled.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await workspaceLogout();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setGmailAddress('');
    setMessages([]);
    setLabels([]);
    setFilters([]);
    setSelectedMessage(null);
  };

  const handlePlatformChange = (nextKey: SocialChannelKey) => {
    setPlatform(nextKey);
    const meta = CHANNEL_CATALOG.find((c) => c.key === nextKey) ?? CHANNEL_CATALOG[0];
    const cleanBrand = brandSlug.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'zerorun';
    setHandleInput(
      meta.handlePrefix.startsWith('@') || meta.handlePrefix.startsWith('u/')
        ? `${meta.handlePrefix}${meta.slug}`
        : `${cleanBrand}-${meta.slug}`
    );
    setDisplayNameInput(`ZeroRun ${meta.label}`);
    setBioInput(meta.defaultBio);
    setCustomEmailInput('');
  };

  const handleCreateAccountPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!handleInput.trim()) return;
    const labelName = `ZeroRun/${selectedCatalog.label.split(' ')[0]}`;
    const created: ManagedSocialAccount = {
      id: `acct-${Date.now()}`,
      platform,
      platformLabel: selectedCatalog.label,
      handle: handleInput.trim(),
      displayName: displayNameInput.trim() || selectedCatalog.label,
      bio: bioInput.trim(),
      gmailAlias: computedAlias,
      gmailLabelName: labelName,
      status: 'alias_ready',
      linkedGateId: selectedCatalog.gateId,
      createdAt: new Date().toISOString(),
    };
    persistAccounts([created, ...accounts]);
    setNotice(
      `Created ${created.platformLabel} account profile (${created.handle}) with dedicated Gmail alias ${created.gmailAlias}.`
    );
  };

  const updateAccountStatus = (id: string, status: ManagedSocialAccount['status']) => {
    persistAccounts(accounts.map((a) => (a.id === id ? { ...a, status } : a)));
  };

  const removeAccount = (id: string) => {
    persistAccounts(accounts.filter((a) => a.id !== id));
  };

  const copyValue = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1600);
  };

  // Confirmation triggers for all mutating Gmail actions (mandatory per Workspace skill)
  const promptSetupGmailRouting = (account: ManagedSocialAccount) => {
    if (!token) {
      onOpenGmailTab();
      return;
    }
    setPendingMutation({
      kind: 'setup-routing',
      account,
      title: `Create Gmail Label & Auto-Filter for ${account.platformLabel}?`,
      description:
        'This will create a dedicated Gmail label and automatic routing filter in your Gmail account so every signup, verification code, and sponsorship email sent to this alias is organized automatically.',
      details: [
        `Label: ${account.gmailLabelName}`,
        `Filter Criteria: to:${account.gmailAlias}`,
        `Action: Apply label "${account.gmailLabelName}"`,
      ],
    });
  };

  const promptSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeTo.trim() || !composeSubject.trim() || !composeBody.trim()) return;
    setPendingMutation({
      kind: 'send-email',
      to: composeTo.trim(),
      subject: composeSubject.trim(),
      body: composeBody.trim(),
      title: 'Send Email from Connected Gmail?',
      description:
        'This will send a real email from your connected Gmail account to the recipient below.',
      details: [
        `From: ${gmailAddress || user?.email || 'Connected Gmail'}`,
        `To: ${composeTo.trim()}`,
        `Subject: ${composeSubject.trim()}`,
      ],
    });
  };

  const promptArchiveMessage = (message: GmailMessageSummary) => {
    setPendingMutation({
      kind: 'archive-message',
      message,
      title: 'Archive Message in Gmail?',
      description:
        'This removes the INBOX label from the selected message in your Gmail account.',
      details: [`Subject: ${message.subject}`, `From: ${message.from}`],
    });
  };

  const promptTrashMessage = (message: GmailMessageSummary) => {
    setPendingMutation({
      kind: 'trash-message',
      message,
      title: 'Move Message to Gmail Trash?',
      description:
        'This moves the selected email into your Gmail Trash folder.',
      details: [`Subject: ${message.subject}`, `From: ${message.from}`],
    });
  };

  const executeConfirmedGmailMutation = async () => {
    if (!pendingMutation || !token) return;
    setMutating(true);
    setError(null);
    setNotice(null);
    try {
      if (pendingMutation.kind === 'setup-routing') {
        const { account } = pendingMutation;
        const { label } = await createOrFindGmailLabel(token, account.gmailLabelName);
        const existingFilters = await listGmailFilters(token).catch(() => [] as GmailFilter[]);
        const alreadyFiltered = existingFilters.some(
          (f) => f.criteria?.to?.toLowerCase() === account.gmailAlias.toLowerCase()
        );
        if (!alreadyFiltered) {
          await createGmailAliasFilter({
            token,
            aliasEmail: account.gmailAlias,
            labelId: label.id,
          });
        }
        persistAccounts(
          accounts.map((a) =>
            a.id === account.id
              ? {
                  ...a,
                  gmailLabelCreated: true,
                  gmailFilterCreated: true,
                  status: a.status === 'planning' ? 'alias_ready' : a.status,
                }
              : a
          )
        );
        setNotice(
          `Gmail label "${account.gmailLabelName}" and auto-routing filter for ${account.gmailAlias} are live.`
        );
        await loadGmailState(token);
      } else if (pendingMutation.kind === 'send-email') {
        await sendGmailMessage({
          token,
          to: pendingMutation.to,
          subject: pendingMutation.subject,
          body: pendingMutation.body,
        });
        setShowCompose(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setNotice(`Email sent to ${pendingMutation.to}.`);
        await loadGmailState(token);
      } else if (pendingMutation.kind === 'archive-message') {
        await archiveGmailMessage(token, pendingMutation.message.id);
        setNotice(`Archived "${pendingMutation.message.subject}".`);
        await loadGmailState(token);
      } else if (pendingMutation.kind === 'trash-message') {
        await trashGmailMessage(token, pendingMutation.message.id);
        if (selectedMessage?.id === pendingMutation.message.id) {
          setSelectedMessage(null);
        }
        setNotice(`Moved "${pendingMutation.message.subject}" to Trash.`);
        await loadGmailState(token);
      }
      setPendingMutation(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gmail action failed.');
      setPendingMutation(null);
    } finally {
      setMutating(false);
    }
  };

  const renderGoogleSignInButton = () => (
    <button
      type="button"
      disabled={isLoggingIn}
      onClick={() => void handleLogin()}
      className="inline-flex h-10 items-center gap-3 rounded border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 shadow-sm transition-colors hover:bg-slate-100 disabled:opacity-60"
    >
      <svg
        version="1.1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        className="h-4 w-4 shrink-0"
      >
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
        <path fill="none" d="M0 0h48v48H0z" />
      </svg>
      <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
    </button>
  );

  const renderConfirmationModal = () =>
    pendingMutation && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        role="dialog"
        aria-modal="true"
      >
        <div className="w-full max-w-md rounded-lg border border-slate-700 bg-[#111827] p-5 shadow-xl">
          <h3 className="text-base font-semibold text-slate-100">{pendingMutation.title}</h3>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            {pendingMutation.description}
          </p>
          <ul className="mt-3 space-y-1 rounded border border-slate-800 bg-[#0A0E17] p-3 font-mono text-xs text-slate-200">
            {pendingMutation.details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={mutating}
              onClick={() => setPendingMutation(null)}
              className="rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={mutating}
              onClick={() => void executeConfirmedGmailMutation()}
              className={`rounded-md px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                pendingMutation.kind === 'trash-message'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {mutating ? 'Applying...' : 'Confirm Action'}
            </button>
          </div>
        </div>
      </div>
    );

  // MODE 1: Interactive Social Account Creator & Linker
  if (mode === 'accounts') {
    return (
      <div className="space-y-6">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{notice}</span>
          </div>
        )}

        {/* Interactive Account Creation Wizard */}
        <form
          onSubmit={handleCreateAccountPlan}
          className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-emerald-400">
                <UserPlus className="h-3.5 w-3.5" />
                <span>Interactive Channel Launcher · Dedicated Gmail +Alias Provisioning</span>
              </div>
              <h2 className="mt-0.5 text-base font-semibold text-slate-100">
                Create & Link a New Social Media Channel Account
              </h2>
            </div>

            {!token && (
              <button
                type="button"
                onClick={onOpenGmailTab}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 whitespace-nowrap shrink-0"
              >
                <Mail className="h-3.5 w-3.5 text-emerald-400" />
                <span>Connect Gmail for Auto-Aliases</span>
              </button>
            )}
          </div>

          {/* Channel Picker Grid */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {CHANNEL_CATALOG.map((ch) => {
              const active = ch.key === platform;
              return (
                <button
                  key={ch.key}
                  type="button"
                  onClick={() => handlePlatformChange(ch.key)}
                  className={`rounded-md border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-emerald-500/70 bg-emerald-500/10 text-slate-100'
                      : 'border-slate-800 bg-[#0A0E17] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <p className="text-xs font-semibold truncate">{ch.label}</p>
                  <p className="mt-0.5 text-[10px] text-slate-400 truncate">{ch.engines}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Brand / Alias Prefix
              </label>
              <input
                type="text"
                value={brandSlug}
                onChange={(e) => setBrandSlug(e.target.value)}
                placeholder="zerorun"
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Display / Channel Name
              </label>
              <input
                type="text"
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="ZeroRun Satire"
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">
                  Target Handle
                </label>
                <FieldIdeaButton
                  fieldType="title"
                  label="Handle Ideas"
                  currentValue={handleInput}
                  context={`Platform: ${selectedCatalog.label}. Propose crisp, memorable channel handles/names for ZeroRun Studio.`}
                  onApply={(text) => setHandleInput(text.slice(0, 32))}
                />
              </div>
              <input
                type="text"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="@zerorun_satire"
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Dedicated Gmail Signup Alias (routes straight to your Gmail inbox)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="email"
                  value={customEmailInput}
                  onChange={(e) => setCustomEmailInput(e.target.value)}
                  placeholder={computedAlias}
                  className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-emerald-300 placeholder:text-emerald-400/80 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void copyValue('new-alias', computedAlias)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 hover:border-slate-500 whitespace-nowrap"
                >
                  {copiedId === 'new-alias' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === 'new-alias' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">
                  Channel Bio / Positioning Line
                </label>
                <FieldIdeaButton
                  fieldType="hook"
                  label="Bio Ideas"
                  currentValue={bioInput}
                  context={`Write a sharp 1-sentence profile bio for a ${selectedCatalog.label} channel (${displayNameInput}).`}
                  onApply={(text) => setBioInput(text)}
                />
              </div>
              <input
                type="text"
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                placeholder="Sharp, deadpan gaming & tech commentary..."
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
            <span className="font-mono text-[11px] text-slate-400">
              Signup Email: <strong className="text-slate-200">{computedAlias}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={selectedCatalog.signupUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap"
              >
                <span>Open {selectedCatalog.label} Signup</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Channel Account & Track</span>
              </button>
            </div>
          </div>
        </form>

        {/* Created & Tracked Social Channel Accounts */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-100">
              Managed Social Accounts ({accounts.length})
            </h2>
            <span className="text-xs text-slate-400">
              4-step onboarding: Gmail Alias → Platform Signup → Verify Email → Link API Gate
            </span>
          </div>

          {accounts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 bg-[#111827]/60 p-8 text-center text-xs text-slate-400">
              No managed social accounts yet. Pick a channel above to generate a dedicated Gmail alias, open signup, auto-create its Gmail filter, and link its API gate.
            </div>
          ) : (
            <div className="space-y-3">
              {accounts.map((acct) => {
                const catalog =
                  CHANNEL_CATALOG.find((c) => c.key === acct.platform) ?? CHANNEL_CATALOG[0];
                const matchingGate = acct.linkedGateId
                  ? gates.find((g) => g.id === acct.linkedGateId)
                  : undefined;
                const gateConnected = Boolean(matchingGate?.connected);

                return (
                  <div
                    key={acct.id}
                    className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-100">
                            {acct.displayName}
                          </h3>
                          <span className="font-mono text-xs text-emerald-400">{acct.handle}</span>
                          <span className="text-xs text-slate-500">· {acct.platformLabel}</span>
                        </div>
                        <p className="text-xs text-slate-400">{acct.bio}</p>
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-300">
                          <span>Email: {acct.gmailAlias}</span>
                          <button
                            type="button"
                            onClick={() => void copyValue(acct.id, acct.gmailAlias)}
                            className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                          >
                            {copiedId === acct.id ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedId === acct.id ? 'Copied' : 'Copy'}</span>
                          </button>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">Label: {acct.gmailLabelName}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={gateConnected ? 'linked' : acct.status}
                          onChange={(e) =>
                            updateAccountStatus(
                              acct.id,
                              e.target.value as ManagedSocialAccount['status']
                            )
                          }
                          className="rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                        >
                          <option value="planning">1. Planning</option>
                          <option value="alias_ready">2. Alias Ready</option>
                          <option value="signup_started">3. Signup Opened</option>
                          <option value="verified">4. Email Verified</option>
                          <option value="linked">5. API Linked</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => removeAccount(acct.id)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                          aria-label={`Remove ${acct.displayName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Interactive Action Row */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
                      <button
                        type="button"
                        onClick={() => promptSetupGmailRouting(acct)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          acct.gmailFilterCreated
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300'
                        }`}
                      >
                        <Filter className="h-3.5 w-3.5" />
                        <span>
                          {acct.gmailFilterCreated
                            ? 'Gmail Label & Filter Active'
                            : token
                              ? 'Create Gmail Label & Filter'
                              : 'Connect Gmail to Auto-Route'}
                        </span>
                      </button>

                      <a
                        href={catalog.signupUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => updateAccountStatus(acct.id, 'signup_started')}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap"
                      >
                        <span>Sign Up on {acct.platformLabel}</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAccountFilterId(acct.id);
                          setGmailSearch(`to:${acct.gmailAlias}`);
                          onOpenGmailTab();
                          if (token) {
                            void loadGmailState(token, `to:${acct.gmailAlias}`);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 whitespace-nowrap"
                      >
                        <Inbox className="h-3.5 w-3.5" />
                        <span>Check Verification Emails</span>
                      </button>

                      {acct.linkedGateId && (
                        <button
                          type="button"
                          onClick={() => onLinkGate(acct.linkedGateId!)}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                            gateConnected
                              ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'bg-emerald-600 text-white hover:bg-emerald-500'
                          }`}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>
                            {gateConnected ? 'API Gate Connected' : 'Link API Gate Credentials'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {renderConfirmationModal()}
      </div>
    );
  }

  // MODE 2: Live Gmail Account Email & Verification Manager
  const studioLabels = labels.filter((l) => l.name.toLowerCase().startsWith('zerorun'));

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {needsAuth || !token ? (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-center">
          <h2 className="text-lg font-semibold text-slate-100">
            Connect Gmail to Manage Social Account Emails
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-400">
            Sign in with Google to auto-create dedicated{' '}
            <span className="font-mono text-slate-200">ZeroRun/*</span> Gmail labels and routing
            filters for each social channel alias, read signup verification codes, and reply or
            manage account emails directly from the studio.
          </p>
          <div className="mt-6 flex justify-center">{renderGoogleSignInButton()}</div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Gmail Account Bar */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs">
                <Mail className="h-4 w-4 text-emerald-400" />
                <span className="font-semibold text-slate-100">
                  {gmailAddress || user?.email || 'Connected Gmail'}
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  · {studioLabels.length} ZeroRun labels · {filters.length} filters
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Use Gmail `+alias` routing so every created social account stays organized under one master Gmail inbox.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCompose((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{showCompose ? 'Close Compose' : 'Compose Email'}</span>
              </button>
              <button
                type="button"
                disabled={loadingGmail}
                onClick={() => void loadGmailState(token)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingGmail ? 'animate-spin' : ''}`} />
                <span>Refresh Inbox</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          {/* Compose Email Form */}
          {showCompose && (
            <form
              onSubmit={promptSendEmail}
              className="rounded-lg border border-emerald-500/35 bg-[#111827] p-4 space-y-3"
            >
              <p className="text-xs font-semibold text-slate-100">
                Compose & Send Account Email (requires confirmation before sending)
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <input
                  type="email"
                  required
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="Recipient email (e.g. partnerships@brand.com)"
                  className="rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="text"
                  required
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Subject line"
                  className="rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <textarea
                rows={4}
                required
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Write your message..."
                className="w-full rounded-md border border-slate-700 bg-[#0A0E17] p-3 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCompose(false)}
                  className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Review & Send</span>
                </button>
              </div>
            </form>
          )}

          {/* Account Alias Filter Strip + Search */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedAccountFilterId('all');
                  setGmailSearch('');
                  void loadGmailState(token, '');
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  selectedAccountFilterId === 'all'
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-800 bg-[#0A0E17] text-slate-300 hover:text-white'
                }`}
              >
                All Inbox
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedAccountFilterId('verify');
                  const q = '(verify OR verification OR "confirm your email" OR code)';
                  setGmailSearch(q);
                  void loadGmailState(token, q);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  selectedAccountFilterId === 'verify'
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-800 bg-[#0A0E17] text-slate-300 hover:text-white'
                }`}
              >
                Verification Codes
              </button>
              {accounts.map((acct) => (
                <button
                  key={acct.id}
                  type="button"
                  onClick={() => {
                    setSelectedAccountFilterId(acct.id);
                    const q = `to:${acct.gmailAlias}`;
                    setGmailSearch(q);
                    void loadGmailState(token, q);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    selectedAccountFilterId === acct.id
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-800 bg-[#0A0E17] text-slate-300 hover:text-white'
                  }`}
                >
                  <Tag className="h-3 w-3" />
                  <span>{acct.platformLabel}</span>
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadGmailState(token, gmailSearch);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={gmailSearch}
                  onChange={(e) => setGmailSearch(e.target.value)}
                  placeholder="Search Gmail (e.g. to:user+zerorun-youtube@gmail.com or from:youtube)"
                  className="w-full rounded-md border border-slate-700 bg-[#0A0E17] py-2 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loadingGmail}
                className="rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                Search
              </button>
            </form>
          </div>

          {/* Master-Detail Gmail Inbox */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827] lg:col-span-6">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs">
                <span className="font-semibold text-slate-200">Account Messages</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {messages.length} loaded
                </span>
              </div>

              {loadingGmail ? (
                <div className="flex items-center gap-2 p-6 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  <span>Reading Gmail messages...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No messages matched this filter yet. Once you start signing up with a channel alias, verification emails will appear here.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 max-h-[500px] overflow-y-auto">
                  {messages.map((msg) => {
                    const active = selectedMessage?.id === msg.id;
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => setSelectedMessage(msg)}
                        className={`block w-full px-4 py-3 text-left transition-colors ${
                          active ? 'bg-slate-800/60' : 'hover:bg-slate-800/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-100">
                            {msg.subject}
                          </span>
                          {msg.detectedCode && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-400 shrink-0">
                              <KeyRound className="h-3 w-3" />
                              {msg.detectedCode}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">{msg.from}</p>
                        <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">{msg.snippet}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Message Inspector */}
            <div className="flex flex-col rounded-lg border border-slate-800 bg-[#111827] lg:col-span-6">
              {selectedMessage ? (
                <div className="flex flex-1 flex-col p-4 space-y-3">
                  <div className="border-b border-slate-800 pb-3 space-y-1">
                    <h3 className="text-sm font-semibold text-slate-100">
                      {selectedMessage.subject}
                    </h3>
                    <p className="text-xs text-slate-400">From: {selectedMessage.from}</p>
                    {selectedMessage.to && (
                      <p className="font-mono text-[11px] text-emerald-400">
                        To: {selectedMessage.to}
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-slate-500">{selectedMessage.date}</p>
                  </div>

                  {selectedMessage.detectedCode && (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-950/25 px-3 py-2 text-xs">
                      <span className="text-emerald-200">
                        Verification Code Detected:{' '}
                        <strong className="font-mono text-emerald-300">
                          {selectedMessage.detectedCode}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void copyValue(`code-${selectedMessage.id}`, selectedMessage.detectedCode!)
                        }
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                      >
                        {copiedId === `code-${selectedMessage.id}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>
                          {copiedId === `code-${selectedMessage.id}` ? 'Copied' : 'Copy Code'}
                        </span>
                      </button>
                    </div>
                  )}

                  <pre className="max-h-[300px] flex-1 overflow-auto rounded border border-slate-800 bg-[#0A0E17] p-3 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {selectedMessage.bodyText || selectedMessage.snippet}
                  </pre>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setComposeTo(
                          selectedMessage.from.match(/<([^>]+)>/)?.[1] ?? selectedMessage.from
                        );
                        setComposeSubject(
                          selectedMessage.subject.startsWith('Re:')
                            ? selectedMessage.subject
                            : `Re: ${selectedMessage.subject}`
                        );
                        setShowCompose(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Reply</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => promptArchiveMessage(selectedMessage)}
                        className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>Archive</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => promptTrashMessage(selectedMessage)}
                        className="inline-flex items-center gap-1.5 rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Trash</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex h-72 flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                  <Inbox className="mb-2 h-6 w-6 text-slate-600" />
                  <span>Select an email on the left to inspect verification codes or reply.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {renderConfirmationModal()}
    </div>
  );
};
