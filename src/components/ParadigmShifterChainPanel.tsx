import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckSquare,
  Copy,
  Disc3,
  Download,
  ExternalLink,
  Loader2,
  Music2,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  MusicDistributionState,
  MusicOutreachChannel,
  MusicOutreachStatus,
  MusicOutreachTarget,
  MusicReleaseChecklist,
  MusicReleaseRecord,
  MusicReleaseStatus,
  MusicSubgenre,
} from '../types.ts';

interface ParadigmShifterChainPanelProps {
  ownerUid?: string | null;
  onSendHookToContentEngine: (title: string, snippet: string) => void;
  onSyncReleaseCloud?: (release: MusicReleaseRecord) => Promise<void>;
  onDeleteReleaseCloud?: (releaseId: string) => Promise<void>;
  onSyncOutreachCloud?: (target: MusicOutreachTarget) => Promise<void>;
  onDeleteOutreachCloud?: (targetId: string) => Promise<void>;
  onLoadCloudMusicState?: () => Promise<MusicDistributionState | null>;
}

const SUBGENRES: MusicSubgenre[] = [
  'Liquid DnB',
  'Roller / Techstep',
  'Neurofunk',
  'Jungle / Halftime',
  'Dancefloor DnB',
];

const RELEASE_STATUSES: Array<{ value: MusicReleaseStatus; label: string }> = [
  { value: 'in_production', label: 'In Production' },
  { value: 'mastered', label: 'Mastered' },
  { value: 'submitted_to_distro', label: 'Submitted to Distro' },
  { value: 'pitched', label: 'Editorial Pitched' },
  { value: 'released', label: 'Released' },
];

const OUTREACH_CHANNELS: MusicOutreachChannel[] = [
  'Spotify Playlist',
  'Sync Agency',
  'TikTok Creator',
  'Label / Promo',
];

const OUTREACH_STATUSES: Array<{ value: MusicOutreachStatus; label: string; tone: string }> = [
  { value: 'to_pitch', label: 'To Pitch', tone: 'text-slate-300' },
  { value: 'pitched', label: 'Pitched', tone: 'text-cyan-300' },
  { value: 'follow_up', label: 'Follow Up', tone: 'text-amber-300' },
  { value: 'placed', label: 'Placed', tone: 'text-emerald-400' },
  { value: 'declined', label: 'Declined', tone: 'text-red-400' },
];

const CHECKLIST_ITEMS: Array<{
  key: keyof MusicReleaseChecklist;
  pillar: 'Master & Rights' | 'Spotify' | 'TikTok / Short-Form' | 'Direct & Sync';
  label: string;
  hint: string;
}> = [
  {
    key: 'master24BitReady',
    pillar: 'Master & Rights',
    label: '24-bit / 44.1kHz WAV Master',
    hint: '-1 dBTP ceiling, club-checked low-end & mono sub',
  },
  {
    key: 'instrumentalAndStemsReady',
    pillar: 'Master & Rights',
    label: 'Instrumental, TV Mix & Stems',
    hint: 'Drums, Bass, Music, FX stems ready for sync & VIPs',
  },
  {
    key: 'isrcAndUpcAssigned',
    pillar: 'Master & Rights',
    label: 'ISRC & UPC Assigned',
    hint: 'Embedded in metadata + matched in distributor',
  },
  {
    key: 'proAndSplitsCleared',
    pillar: 'Master & Rights',
    label: 'PRO & Writer Splits Registered',
    hint: 'ASCAP/BMI/PRS + SoundExchange/MLC registered',
  },
  {
    key: 'oneStopSyncCleared',
    pillar: 'Master & Rights',
    label: '100% One-Stop Sync Cleared',
    hint: 'Master + publishing cleared with zero uncleared samples',
  },
  {
    key: 'spotifyEditorialPitched',
    pillar: 'Spotify',
    label: 'Spotify Editorial Pitched (4w Lead)',
    hint: 'Submitted in Spotify for Artists >= 28 days before drop',
  },
  {
    key: 'tiktok3HooksCut',
    pillar: 'TikTok / Short-Form',
    label: '3 TikTok / Reels Hook Clips Cut',
    hint: '15–30s drop reveal, breakdown, and studio DAW clips',
  },
  {
    key: 'bandcampVipLive',
    pillar: 'Direct & Sync',
    label: 'Bandcamp Direct + VIP / Stems Page',
    hint: 'Lossless download + Bandcamp Friday / VIP pack live',
  },
  {
    key: 'syncOneSheetReady',
    pillar: 'Direct & Sync',
    label: 'Sync One-Sheet & DISCO Link Ready',
    hint: 'BPM, key, mood tags, RIYL & instant download link',
  },
];

function computeReadinessPercent(checklist: MusicReleaseChecklist): number {
  const keys = CHECKLIST_ITEMS.map((c) => c.key);
  const done = keys.filter((k) => Boolean(checklist[k])).length;
  return Math.round((done / keys.length) * 100);
}

function getEditorialWindowInfo(releaseDate: string, status: MusicReleaseStatus): {
  daysToRelease: number | null;
  label: string;
  tone: string;
  cutoffDate: string;
} {
  if (!releaseDate) {
    return {
      daysToRelease: null,
      label: 'Set Release Date',
      tone: 'text-slate-400',
      cutoffDate: '—',
    };
  }
  const targetMs = Date.parse(`${releaseDate}T00:00:00Z`);
  if (!Number.isFinite(targetMs)) {
    return {
      daysToRelease: null,
      label: 'Invalid Date',
      tone: 'text-red-400',
      cutoffDate: '—',
    };
  }
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((targetMs - todayUtc) / 86_400_000);
  const cutoffMs = targetMs - 28 * 86_400_000;
  const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);

  if (status === 'released' || days <= 0) {
    return {
      daysToRelease: days,
      label: days === 0 ? 'Release Day Live' : `Released ${Math.abs(days)}d ago`,
      tone: 'text-emerald-400',
      cutoffDate,
    };
  }
  if (days >= 28) {
    return {
      daysToRelease: days,
      label: `Editorial Window Open · ${days}d to drop`,
      tone: 'text-emerald-400',
      cutoffDate,
    };
  }
  if (days >= 10) {
    return {
      daysToRelease: days,
      label: `Pitch ASAP · ${days}d to drop`,
      tone: 'text-amber-400',
      cutoffDate,
    };
  }
  return {
    daysToRelease: days,
    label: `Inside 10d Cutoff · ${days}d to drop`,
    tone: 'text-red-400',
    cutoffDate,
  };
}

function defaultReleaseDatePlus35Days(): string {
  return new Date(Date.now() + 35 * 86_400_000).toISOString().slice(0, 10);
}

export const ParadigmShifterChainPanel: React.FC<ParadigmShifterChainPanelProps> = ({
  ownerUid,
  onSendHookToContentEngine,
  onSyncReleaseCloud,
  onDeleteReleaseCloud,
  onSyncOutreachCloud,
  onDeleteOutreachCloud,
  onLoadCloudMusicState,
}) => {
  const [chain, setChain] = useState<MusicDistributionState>({
    releases: [],
    outreach: [],
    updatedAt: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(null);
  const [generatingPack, setGeneratingPack] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Add Release form
  const [showNewReleaseForm, setShowNewReleaseForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newReleaseType, setNewReleaseType] = useState<MusicReleaseRecord['releaseType']>('Single');
  const [newSubgenre, setNewSubgenre] = useState<MusicSubgenre>('Roller / Techstep');
  const [newBpm, setNewBpm] = useState(174);
  const [newKey, setNewKey] = useState('F Minor');
  const [newDate, setNewDate] = useState(defaultReleaseDatePlus35Days);
  const [newDistributor, setNewDistributor] = useState('DistroKid + Bandcamp');
  const [newMoodNotes, setNewMoodNotes] = useState('');

  // Outreach filters & add form
  const [channelFilter, setChannelFilter] = useState<'ALL' | MusicOutreachChannel>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MusicOutreachStatus>('ALL');
  const [showAddOutreach, setShowAddOutreach] = useState(false);
  const [targetName, setTargetName] = useState('');
  const [targetChannel, setTargetChannel] = useState<MusicOutreachChannel>('Spotify Playlist');
  const [targetHandle, setTargetHandle] = useState('');
  const [targetNote, setTargetNote] = useState('');
  const [targetFollowUp, setTargetFollowUp] = useState(() =>
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  );

  const persistChain = useCallback(async (next: MusicDistributionState) => {
    setChain(next);
    setSaving(true);
    try {
      const resp = await fetch('/api/music/chain', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Failed to save music chain state.');
      }
      const saved = (await resp.json()) as MusicDistributionState;
      setChain(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save music distribution state.');
    } finally {
      setSaving(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch('/api/music/chain');
        const localData: MusicDistributionState = resp.ok
          ? ((await resp.json()) as MusicDistributionState)
          : { releases: [], outreach: [], updatedAt: new Date().toISOString() };

        let merged = localData;
        if (ownerUid && onLoadCloudMusicState) {
          const cloudData = await onLoadCloudMusicState().catch(() => null);
          if (cloudData && (cloudData.releases.length > 0 || cloudData.outreach.length > 0)) {
            merged = cloudData;
            // Align local cache with cloud data
            void fetch('/api/music/chain', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(cloudData),
            }).catch(() => {});
          } else if (localData.releases.length > 0 && onSyncReleaseCloud) {
            // Seed initial starter releases/outreach to user's Firestore workspace
            await Promise.all([
              ...localData.releases.map((r) => onSyncReleaseCloud(r).catch(() => {})),
              ...(onSyncOutreachCloud
                ? localData.outreach.map((o) => onSyncOutreachCloud(o).catch(() => {}))
                : []),
            ]);
          }
        }

        if (active) {
          setChain(merged);
          setSelectedReleaseId((prev) =>
            prev && merged.releases.some((r) => r.id === prev)
              ? prev
              : merged.releases[0]?.id ?? null
          );
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load music chain.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [ownerUid, onLoadCloudMusicState, onSyncReleaseCloud, onSyncOutreachCloud]);

  const activeRelease = useMemo(
    () =>
      chain.releases.find((r) => r.id === selectedReleaseId) ?? chain.releases[0] ?? null,
    [chain.releases, selectedReleaseId]
  );

  const avgReadiness = useMemo(() => {
    if (chain.releases.length === 0) return 0;
    const sum = chain.releases.reduce(
      (acc, r) => acc + computeReadinessPercent(r.checklist),
      0
    );
    return Math.round(sum / chain.releases.length);
  }, [chain.releases]);

  const placedCount = useMemo(
    () => chain.outreach.filter((t) => t.status === 'placed').length,
    [chain.outreach]
  );

  const filteredOutreach = useMemo(
    () =>
      chain.outreach.filter((t) => {
        if (channelFilter !== 'ALL' && t.channel !== channelFilter) return false;
        if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
        return true;
      }),
    [chain.outreach, channelFilter, statusFilter]
  );

  const copyText = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  };

  const updateActiveRelease = async (updater: (rel: MusicReleaseRecord) => MusicReleaseRecord) => {
    if (!activeRelease) return;
    const updated = { ...updater(activeRelease), updatedAt: new Date().toISOString() };
    const next: MusicDistributionState = {
      ...chain,
      releases: chain.releases.map((r) => (r.id === updated.id ? updated : r)),
      updatedAt: new Date().toISOString(),
    };
    await persistChain(next);
    if (ownerUid && onSyncReleaseCloud) {
      void onSyncReleaseCloud(updated).catch(() => {});
    }
  };

  const handleToggleChecklist = async (key: keyof MusicReleaseChecklist) => {
    await updateActiveRelease((rel) => ({
      ...rel,
      checklist: {
        ...rel.checklist,
        [key]: !rel.checklist[key],
      },
    }));
  };

  const handleCreateRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const now = new Date().toISOString();
    const created: MusicReleaseRecord = {
      id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      title: newTitle.trim(),
      releaseType: newReleaseType,
      subgenre: newSubgenre,
      bpm: Math.max(80, Math.min(220, Number(newBpm) || 174)),
      musicalKey: newKey.trim() || 'F Minor',
      releaseDate: newDate || defaultReleaseDatePlus35Days(),
      distributor: newDistributor.trim() || 'DistroKid + Bandcamp',
      isrc: '',
      status: 'in_production',
      moodNotes:
        newMoodNotes.trim() ||
        'High-impact 174 BPM drum & bass cut built for club systems, racing/cyberpunk sync, and late-night playlists.',
      bandcampUrl: '',
      spotifyUrl: '',
      checklist: {
        master24BitReady: false,
        instrumentalAndStemsReady: false,
        isrcAndUpcAssigned: false,
        proAndSplitsCleared: false,
        oneStopSyncCleared: false,
        spotifyEditorialPitched: false,
        tiktok3HooksCut: false,
        bandcampVipLive: false,
        syncOneSheetReady: false,
      },
      updatedAt: now,
    };
    const next: MusicDistributionState = {
      ...chain,
      releases: [created, ...chain.releases],
      updatedAt: now,
    };
    await persistChain(next);
    if (ownerUid && onSyncReleaseCloud) {
      void onSyncReleaseCloud(created).catch(() => {});
    }
    setSelectedReleaseId(created.id);
    setNewTitle('');
    setNewMoodNotes('');
    setShowNewReleaseForm(false);
  };

  const handleDeleteRelease = async (releaseId: string) => {
    const remaining = chain.releases.filter((r) => r.id !== releaseId);
    const next: MusicDistributionState = {
      ...chain,
      releases: remaining,
      updatedAt: new Date().toISOString(),
    };
    await persistChain(next);
    if (ownerUid && onDeleteReleaseCloud) {
      void onDeleteReleaseCloud(releaseId).catch(() => {});
    }
    if (selectedReleaseId === releaseId) {
      setSelectedReleaseId(remaining[0]?.id ?? null);
    }
  };

  const handleGeneratePitchPack = async () => {
    if (!activeRelease) return;
    setGeneratingPack(true);
    setError(null);
    try {
      const resp = await fetch('/api/music/generate-pack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ release: activeRelease }),
      });
      const data = (await resp.json()) as {
        release?: MusicReleaseRecord;
        error?: string;
      };
      if (!resp.ok || !data.release) {
        throw new Error(data.error ?? 'Failed to generate AI Release Pack.');
      }
      const updatedRel = data.release;
      const next: MusicDistributionState = {
        ...chain,
        releases: chain.releases.map((r) => (r.id === updatedRel.id ? updatedRel : r)),
        updatedAt: new Date().toISOString(),
      };
      setChain(next);
      if (ownerUid && onSyncReleaseCloud) {
        void onSyncReleaseCloud(updatedRel).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Release Pack generation failed.');
    } finally {
      setGeneratingPack(false);
    }
  };

  const handleDownloadOneSheet = () => {
    if (!activeRelease?.pitchPack) return;
    const text = [
      `PARADIGM SHIFTER DnB — SYNC LICENSING ONE-SHEET`,
      `================================================`,
      `Track: ${activeRelease.title} (${activeRelease.releaseType})`,
      `Subgenre: ${activeRelease.subgenre} | BPM: ${activeRelease.bpm} | Key: ${activeRelease.musicalKey}`,
      `Release Date: ${activeRelease.releaseDate} | ISRC: ${activeRelease.isrc || 'Pending'}`,
      `Clearance: ${activeRelease.checklist.oneStopSyncCleared ? '100% One-Stop Master + Publishing' : 'Clearance in progress'}`,
      `Mood Tags: ${activeRelease.pitchPack.spotifyMoodTags.join(', ')}`,
      '',
      activeRelease.pitchPack.syncOneSheet,
      '',
      `--- SPOTIFY EDITORIAL PITCH (${activeRelease.pitchPack.spotifyEditorialPitch.length}/500 chars) ---`,
      activeRelease.pitchPack.spotifyEditorialPitch,
      '',
      `--- BANDCAMP DIRECT SALES COPY ---`,
      activeRelease.pitchPack.bandcampDirectCopy,
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeRelease.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-sync-onesheet.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleAddOutreach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetName.trim()) return;
    const now = new Date().toISOString();
    const created: MusicOutreachTarget = {
      id: `out-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: targetName.trim(),
      channel: targetChannel,
      contactHandle: targetHandle.trim() || 'Direct submission',
      releaseId: activeRelease?.id,
      status: 'to_pitch',
      pitchNote: targetNote.trim() || 'Send private streaming link + one-stop sync sheet.',
      nextFollowUpDate: targetFollowUp,
      updatedAt: now,
    };
    const next: MusicDistributionState = {
      ...chain,
      outreach: [created, ...chain.outreach],
      updatedAt: now,
    };
    await persistChain(next);
    if (ownerUid && onSyncOutreachCloud) {
      void onSyncOutreachCloud(created).catch(() => {});
    }
    setTargetName('');
    setTargetHandle('');
    setTargetNote('');
    setShowAddOutreach(false);
  };

  const handleUpdateOutreachStatus = async (
    targetId: string,
    status: MusicOutreachStatus
  ) => {
    const now = new Date().toISOString();
    let updatedTarget: MusicOutreachTarget | null = null;
    const next: MusicDistributionState = {
      ...chain,
      outreach: chain.outreach.map((t) => {
        if (t.id !== targetId) return t;
        updatedTarget = { ...t, status, updatedAt: now };
        return updatedTarget;
      }),
      updatedAt: now,
    };
    await persistChain(next);
    if (ownerUid && updatedTarget && onSyncOutreachCloud) {
      void onSyncOutreachCloud(updatedTarget).catch(() => {});
    }
  };

  const handleDeleteOutreach = async (targetId: string) => {
    const next: MusicDistributionState = {
      ...chain,
      outreach: chain.outreach.filter((t) => t.id !== targetId),
      updatedAt: new Date().toISOString(),
    };
    await persistChain(next);
    if (ownerUid && onDeleteOutreachCloud) {
      void onDeleteOutreachCloud(targetId).catch(() => {});
    }
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
        Loading Paradigm Shifter DnB distribution chain...
      </div>
    );
  }

  const activeReadiness = activeRelease
    ? computeReadinessPercent(activeRelease.checklist)
    : 0;
  const windowInfo = activeRelease
    ? getEditorialWindowInfo(activeRelease.releaseDate, activeRelease.status)
    : null;

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="flex-1">{error}</div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top KPI Strip (Flat Hairline Grid, Tabular Numbers) */}
      <div className="grid grid-cols-2 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#111827] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Release Pipeline</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {chain.releases.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Singles, EPs & VIP cuts
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Avg Chain Readiness</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-400 tabular-nums">
            {avgReadiness}%
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Master · Spotify · TikTok · Sync
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Outreach Targets</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {chain.outreach.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Playlists · Sync · Creators · Labels
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-medium text-slate-400">Confirmed Placements</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {placedCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {saving ? 'Saving changes...' : ownerUid ? 'Synced locally + cloud' : 'Local ledger active'}
          </p>
        </div>
      </div>

      {/* Release Selector & Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Rail: Releases */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] lg:col-span-4 flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <Disc3 className="h-4 w-4 text-amber-400" />
              <h2 className="text-xs font-semibold text-slate-100">Release Catalog</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowNewReleaseForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              <Plus className="h-3 w-3" />
              <span>New Release</span>
            </button>
          </div>

          {showNewReleaseForm && (
            <form
              onSubmit={handleCreateRelease}
              className="border-b border-slate-800 bg-[#0A0E17] p-4 space-y-3"
            >
              <p className="text-xs font-semibold text-amber-300">Add Track / EP to Chain</p>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Track title (e.g. Sub-Zero Protocol)"
                className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newSubgenre}
                  onChange={(e) => setNewSubgenre(e.target.value as MusicSubgenre)}
                  className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                >
                  {SUBGENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <select
                  value={newReleaseType}
                  onChange={(e) =>
                    setNewReleaseType(e.target.value as MusicReleaseRecord['releaseType'])
                  }
                  className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="Single">Single</option>
                  <option value="EP">EP</option>
                  <option value="VIP / Remix">VIP / Remix</option>
                  <option value="LP">LP</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  value={newBpm}
                  onChange={(e) => setNewBpm(Number(e.target.value))}
                  min={80}
                  max={220}
                  placeholder="BPM"
                  className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="Key (e.g. F Min)"
                  className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="rounded-md border border-slate-700 bg-[#111827] px-2 py-1.5 font-mono text-[11px] text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={newDistributor}
                onChange={(e) => setNewDistributor(e.target.value)}
                placeholder="Distributor (DistroKid, Amuse, Bandcamp...)"
                className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <textarea
                rows={2}
                value={newMoodNotes}
                onChange={(e) => setNewMoodNotes(e.target.value)}
                placeholder="Sonic vibe, instruments, RIYL artists, sync mood..."
                className="w-full rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewReleaseForm(false)}
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Add to Pipeline
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-800/80 flex-1 overflow-y-auto max-h-[640px]">
            {chain.releases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No releases yet. Click &ldquo;New Release&rdquo; to launch your first 4-pillar drop plan.
              </div>
            ) : (
              chain.releases.map((rel) => {
                const isSelected = activeRelease?.id === rel.id;
                const pct = computeReadinessPercent(rel.checklist);
                const win = getEditorialWindowInfo(rel.releaseDate, rel.status);
                return (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => setSelectedReleaseId(rel.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-100">
                          {rel.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                          {rel.subgenre} · {rel.bpm} BPM · {rel.musicalKey}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums shrink-0">
                        {pct}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-amber-400 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-medium ${win.tone}`}>{win.label}</span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {rel.releaseDate}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail: Selected Release 4-Pillar Chain */}
        <div className="space-y-6 lg:col-span-8">
          {activeRelease ? (
            <>
              {/* Metadata & Editorial Countdown */}
              <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                      <span className="text-amber-400 font-semibold">
                        {activeRelease.releaseType}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeRelease.subgenre}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{activeRelease.bpm} BPM</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeRelease.musicalKey}</span>
                    </div>
                    <h3 className="mt-1 text-xl font-bold tracking-tight text-slate-100">
                      {activeRelease.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={activeRelease.status}
                      onChange={(e) =>
                        void updateActiveRelease((rel) => ({
                          ...rel,
                          status: e.target.value as MusicReleaseStatus,
                        }))
                      }
                      aria-label="Release stage"
                      className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-amber-500 focus:outline-none"
                    >
                      {RELEASE_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRelease(activeRelease.id)}
                      className="rounded-md border border-slate-800 p-1.5 text-slate-500 hover:border-red-500/40 hover:text-red-400"
                      title="Delete release from pipeline"
                      aria-label={`Delete ${activeRelease.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Editable Metadata Strip */}
                <div className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] text-slate-400">Release Date</label>
                    <input
                      type="date"
                      value={activeRelease.releaseDate}
                      onChange={(e) =>
                        void updateActiveRelease((rel) => ({
                          ...rel,
                          releaseDate: e.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-800 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">ISRC Code</label>
                    <input
                      type="text"
                      value={activeRelease.isrc}
                      onChange={(e) =>
                        void updateActiveRelease((rel) => ({
                          ...rel,
                          isrc: e.target.value,
                        }))
                      }
                      placeholder="US-PS1-26-00001"
                      className="mt-1 w-full rounded-md border border-slate-800 bg-[#0A0E17] px-2.5 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">Distributor</label>
                    <input
                      type="text"
                      value={activeRelease.distributor}
                      onChange={(e) =>
                        void updateActiveRelease((rel) => ({
                          ...rel,
                          distributor: e.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-800 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-800 bg-[#0A0E17] px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-amber-400 shrink-0" />
                    <span className={`font-medium ${windowInfo?.tone ?? 'text-slate-300'}`}>
                      {windowInfo?.label}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Spotify Editorial Cutoff (T-28d): {windowInfo?.cutoffDate}
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400">
                    Sonic Direction, Mood & RIYL Notes (feeds AI Pitch Pack)
                  </label>
                  <textarea
                    rows={2}
                    value={activeRelease.moodNotes}
                    onChange={(e) =>
                      void updateActiveRelease((rel) => ({
                        ...rel,
                        moodNotes: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-800 bg-[#0A0E17] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* 4-Pillar Distribution & Rights Readiness Matrix */}
              <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      4-Pillar Release Readiness Chain
                    </h3>
                    <p className="text-xs text-slate-400">
                      Check off each gate before drop day to maximize Spotify algorithmic push, TikTok lift, Bandcamp margin, and one-stop sync velocity.
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                    {activeReadiness}% Ready
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CHECKLIST_ITEMS.map((item) => {
                    const checked = Boolean(activeRelease.checklist[item.key]);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => void handleToggleChecklist(item.key)}
                        className={`flex items-start gap-2.5 rounded-md border p-3 text-left transition-colors ${
                          checked
                            ? 'border-emerald-500/35 bg-emerald-950/15'
                            : 'border-slate-800 bg-[#0A0E17] hover:border-slate-700'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
                            <span>{item.pillar}</span>
                          </div>
                          <p
                            className={`text-xs font-medium ${
                              checked ? 'text-emerald-200' : 'text-slate-200'
                            }`}
                          >
                            {item.label}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{item.hint}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* AI Release Pack Generator (Spotify + 3 TikTok Hooks + Bandcamp + Sync One-Sheet) */}
              <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      AI Release Pack · Spotify, TikTok, Bandcamp & Sync
                    </h3>
                    <p className="text-xs text-slate-400">
                      Generate a 500-char Spotify editorial pitch, 3 TikTok/Reels hook concepts, Bandcamp VIP copy, and a one-stop sync sheet tailored to this track.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeRelease.pitchPack && (
                      <button
                        type="button"
                        onClick={handleDownloadOneSheet}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download One-Sheet</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={generatingPack}
                      onClick={() => void handleGeneratePitchPack()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 whitespace-nowrap"
                    >
                      {generatingPack ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Generating Pack...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>
                            {activeRelease.pitchPack ? 'Regenerate Pack' : 'Generate AI Release Pack'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {activeRelease.pitchPack ? (
                  <div className="space-y-4 border-t border-slate-800 pt-4">
                    {/* Spotify Editorial Pitch */}
                    <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                          <Music2 className="h-3.5 w-3.5" />
                          <span>Spotify for Artists Editorial Pitch</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              activeRelease.pitchPack.spotifyEditorialPitch.length <= 500
                                ? 'text-slate-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {activeRelease.pitchPack.spotifyEditorialPitch.length} / 500 chars
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText('spotify', activeRelease.pitchPack!.spotifyEditorialPitch)
                            }
                            className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                          >
                            {copiedKey === 'spotify' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedKey === 'spotify' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-200">
                        {activeRelease.pitchPack.spotifyEditorialPitch}
                      </p>
                      {activeRelease.pitchPack.spotifyMoodTags.length > 0 && (
                        <p className="font-mono text-[11px] text-slate-400">
                          Mood / Editorial Tags: {activeRelease.pitchPack.spotifyMoodTags.join(' · ')}
                        </p>
                      )}
                    </div>

                    {/* 3 TikTok / Reels Hook Concepts */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-200">
                        TikTok / Reels / Shorts Hook Clips (Dispatch to Content Engine)
                      </p>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        {activeRelease.pitchPack.tiktokHooks.map((hook, idx) => (
                          <div
                            key={`${hook.angleTitle}-${idx}`}
                            className="flex flex-col justify-between rounded-md border border-slate-800 bg-[#0A0E17] p-3.5 space-y-2.5"
                          >
                            <div className="space-y-1.5">
                              <p className="font-mono text-[10px] text-amber-400">
                                Hook 0{idx + 1} · {hook.timestampCue}
                              </p>
                              <p className="text-xs font-semibold text-slate-100">
                                {hook.angleTitle}
                              </p>
                              <p className="text-[11px] leading-relaxed text-slate-400">
                                {hook.visualDirection}
                              </p>
                              <p className="border-t border-slate-800 pt-2 text-[11px] text-slate-200">
                                &ldquo;{hook.captionHook}&rdquo;
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                onSendHookToContentEngine(
                                  `${activeRelease.title} — ${hook.angleTitle}`,
                                  `Cue: ${hook.timestampCue}\nVisual: ${hook.visualDirection}\nCaption Hook: ${hook.captionHook}\nSubgenre: ${activeRelease.subgenre} (${activeRelease.bpm} BPM)`
                                )
                              }
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                            >
                              <Send className="h-3 w-3" />
                              <span>Send to Content Engine</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Bandcamp + Sync One-Sheet */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-cyan-300">
                            Bandcamp Direct / VIP Stems Copy
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText('bandcamp', activeRelease.pitchPack!.bandcampDirectCopy)
                            }
                            className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                          >
                            {copiedKey === 'bandcamp' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedKey === 'bandcamp' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-300 whitespace-pre-line">
                          {activeRelease.pitchPack.bandcampDirectCopy}
                        </p>
                      </div>

                      <div className="rounded-md border border-slate-800 bg-[#0A0E17] p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-emerald-300">
                            Sync Licensing One-Sheet
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText('sync', activeRelease.pitchPack!.syncOneSheet)
                            }
                            className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                          >
                            {copiedKey === 'sync' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedKey === 'sync' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-300 whitespace-pre-line">
                          {activeRelease.pitchPack.syncOneSheet}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-dashed border-slate-800 bg-[#0A0E17]/60 p-6 text-center text-xs text-slate-500">
                    Click &ldquo;Generate AI Release Pack&rdquo; to craft your 500-char Spotify pitch, 3 TikTok drop hooks, Bandcamp VIP copy, and sync one-sheet for <span className="text-slate-300 font-medium">{activeRelease.title}</span>.
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-10 text-center text-xs text-slate-400">
              Add a release on the left to manage its 4-pillar distribution chain.
            </div>
          )}
        </div>
      </div>

      {/* Playlist, TikTok & Sync Outreach CRM */}
      <div className="rounded-lg border border-slate-800 bg-[#111827]">
        <div className="flex flex-col gap-3 border-b border-slate-800 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Playlist, TikTok & Sync Licensing Outreach CRM
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Track Spotify curators, sync music supervisors, TikTok edit creators, and promo pools in one pipeline.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={channelFilter}
              onChange={(e) =>
                setChannelFilter(e.target.value as 'ALL' | MusicOutreachChannel)
              }
              aria-label="Filter outreach by channel"
              className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">All Channels</option>
              {OUTREACH_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | MusicOutreachStatus)
              }
              aria-label="Filter outreach by status"
              className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">All Stages</option>
              {OUTREACH_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowAddOutreach((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Target</span>
            </button>
          </div>
        </div>

        {showAddOutreach && (
          <form
            onSubmit={handleAddOutreach}
            className="grid grid-cols-1 gap-3 border-b border-slate-800 bg-[#0A0E17] p-4 sm:grid-cols-12"
          >
            <input
              type="text"
              required
              value={targetName}
              onChange={(e) => setTargetName(e.target.value)}
              placeholder="Curator / Sync Brief / Creator name"
              className="sm:col-span-3 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <select
              value={targetChannel}
              onChange={(e) => setTargetChannel(e.target.value as MusicOutreachChannel)}
              className="sm:col-span-2 rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              {OUTREACH_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={targetHandle}
              onChange={(e) => setTargetHandle(e.target.value)}
              placeholder="Contact / SubmitHub / @handle"
              className="sm:col-span-2 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <input
              type="text"
              value={targetNote}
              onChange={(e) => setTargetNote(e.target.value)}
              placeholder="Pitch angle / sync fit note"
              className="sm:col-span-3 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <div className="sm:col-span-2 flex items-center gap-2">
              <input
                type="date"
                value={targetFollowUp}
                onChange={(e) => setTargetFollowUp(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#111827] px-2 py-1.5 font-mono text-[11px] text-slate-200 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 shrink-0"
              >
                Save
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-800/80">
          {filteredOutreach.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No outreach targets match this filter.
            </div>
          ) : (
            filteredOutreach.map((target) => {
              const linkedRelease = chain.releases.find((r) => r.id === target.releaseId);
              const statusMeta =
                OUTREACH_STATUSES.find((s) => s.value === target.status) ??
                OUTREACH_STATUSES[0];
              return (
                <div
                  key={target.id}
                  className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-100">{target.name}</span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-[11px] text-amber-400">
                        {target.channel}
                      </span>
                      {linkedRelease && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span className="text-[11px] text-slate-400">
                            {linkedRelease.title}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">{target.pitchNote}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      Contact: {target.contactHandle} · Follow-up: {target.nextFollowUpDate || 'TBD'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={target.status}
                      onChange={(e) =>
                        void handleUpdateOutreachStatus(
                          target.id,
                          e.target.value as MusicOutreachStatus
                        )
                      }
                      aria-label={`Status for ${target.name}`}
                      className={`rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium focus:border-amber-500 focus:outline-none ${statusMeta.tone}`}
                    >
                      {OUTREACH_STATUSES.map((s) => (
                        <option key={s.value} value={s.value} className="text-slate-100">
                          {s.label}
                        </option>
                      ))}
                    </select>
                    {target.contactHandle.startsWith('https://') && (
                      <a
                        href={target.contactHandle}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                        aria-label={`Open ${target.name}`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteOutreach(target.id)}
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                      aria-label={`Delete ${target.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
