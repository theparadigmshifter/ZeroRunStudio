import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CloudUpload,
  Download,
  ExternalLink,
  FileText,
  FolderSearch,
  FolderSync,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type { EngineId, PipelineRun, RoadmapItem, StudioState } from '../types.ts';
import { DriveRecursiveTriageSection } from './DriveRecursiveTriageSection.tsx';
import {
  driveLogout,
  getDriveAccessToken,
  googleDriveSignIn,
  initDriveAuth,
} from '../lib/driveAuth.ts';
import {
  deleteDriveFile,
  type DriveFileItem,
  ensureZeroRunFolder,
  listDriveFiles,
  readDriveFileContent,
  upsertDriveBinaryFile,
  upsertDriveTextFile,
} from '../lib/driveApi.ts';

interface PrivatePdfItem {
  filename: string;
  sizeBytes: number;
  updatedAt: string;
}

interface GoogleDrivePanelProps {
  state: StudioState;
  onDispatchDriveNote: (engineId: EngineId, title: string, snippet: string) => void;
  onPromoteToRoadmap: (item: {
    phase: RoadmapItem['phase'];
    title: string;
    detail: string;
    railOrStack: string;
    status: RoadmapItem['status'];
    clientId?: string;
  }) => Promise<void>;
}

type PendingMutation =
  | {
      kind: 'sync-ledgers';
      title: string;
      description: string;
      items: string[];
    }
  | {
      kind: 'export-run';
      run: PipelineRun;
      filename: string;
      content: string;
      mimeType: string;
      title: string;
      description: string;
      items: string[];
    }
  | {
      kind: 'delete-file';
      file: DriveFileItem;
      title: string;
      description: string;
      items: string[];
    }
  | {
      kind: 'upload-private-pdf';
      filename: string;
      destination: 'root' | 'zerorun-folder';
      title: string;
      description: string;
      items: string[];
    }
  | {
      kind: 'delete-private-pdf';
      filename: string;
      title: string;
      description: string;
      items: string[];
    };

function formatDriveMime(mimeType: string): string {
  if (mimeType === 'application/vnd.google-apps.folder') return 'Folder';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType === 'application/json') return 'JSON';
  if (mimeType === 'text/markdown') return 'Markdown';
  if (mimeType.startsWith('text/')) return 'Text';
  return mimeType.split('/').pop() ?? 'File';
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function isSafeHttpsUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function buildRunExportPayload(run: PipelineRun): {
  filename: string;
  content: string;
  mimeType: string;
} {
  const dateTag = run.createdAt.slice(0, 10);
  if (run.artifact.kind === 'seo-directory') {
    return {
      filename: `${run.artifact.slug || 'seo-guide'}-${dateTag}.md`,
      content: run.artifact.markdownContent,
      mimeType: 'text/markdown',
    };
  }
  if (run.artifact.kind === 'satire-commentary') {
    const winner =
      run.artifact.drafts[run.artifact.winningDraftIndex] ?? run.artifact.drafts[0];
    return {
      filename: `satire-${run.topicHash}-${dateTag}.txt`,
      content: [
        `Title: ${run.artifact.youtubeTitle}`,
        `Angle: ${run.artifact.angle}`,
        `Critic Score: ${run.finalScore}/10`,
        `Voice: ${run.artifact.ttsVoice} (${run.artifact.ttsRate})`,
        '',
        '--- Winning Script ---',
        winner?.script ?? '',
        '',
        '--- Pinned Affiliate Comment ---',
        run.artifact.pinnedComment,
      ].join('\n'),
      mimeType: 'text/plain',
    };
  }
  if (run.artifact.kind === 'vintage-comic') {
    const panelsText = run.artifact.panels
      .map(
        (p) =>
          `Panel ${p.panelNumber} [${p.cameraMotion} | ${p.halftonePalette}]\nBanner: ${p.narrationBanner}\nScene: ${p.sceneDescription}\n${p.speaker}: "${p.speechBubble}"`
      )
      .join('\n\n');
    return {
      filename: `comic-${run.topicHash}-${dateTag}.txt`,
      content: [
        `${run.artifact.episodeTitle} (${run.artifact.eraAndTheme})`,
        `YouTube Title: ${run.artifact.youtubeTitle}`,
        '',
        '--- Narration Script ---',
        run.artifact.narrationScript,
        '',
        '--- 6 Halftone Panels ---',
        panelsText,
      ].join('\n'),
      mimeType: 'text/plain',
    };
  }
  return {
    filename: `trend-jack-${run.topicHash}-${dateTag}.txt`,
    content: [
      `Spike: ${run.artifact.spikeSummary}`,
      `Score: ${run.finalScore}/10`,
      '',
      '--- Selected Post ---',
      run.artifact.selectedPost,
      '',
      '--- Reply Funnel ---',
      run.artifact.replyFunnelHook,
    ].join('\n'),
    mimeType: 'text/plain',
  };
}

export const GoogleDrivePanel: React.FC<GoogleDrivePanelProps> = ({
  state,
  onDispatchDriveNote,
  onPromoteToRoadmap,
}) => {
  const [driveTab, setDriveTab] = useState<'triage' | 'files'>('triage');
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getDriveAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [statusLink, setStatusLink] = useState<{ label: string; href: string } | null>(null);

  const [privatePdfs, setPrivatePdfs] = useState<PrivatePdfItem[]>([]);
  const [pdfDestination, setPdfDestination] = useState<'root' | 'zerorun-folder'>('root');

  const [selectedFile, setSelectedFile] = useState<DriveFileItem | null>(null);
  const [previewText, setPreviewText] = useState<string>('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [mutating, setMutating] = useState(false);

  const loadPrivatePdfs = async () => {
    try {
      const resp = await fetch('/api/private-docs');
      if (!resp.ok) return;
      const data = (await resp.json()) as { files?: PrivatePdfItem[] };
      setPrivatePdfs(data.files ?? []);
    } catch {
      // Ignore if local private docs folder is empty or unavailable
    }
  };

  const loadFiles = async (activeToken: string, query = searchQuery) => {
    setLoadingFiles(true);
    setError(null);
    try {
      const list = await listDriveFiles({ token: activeToken, query, pageSize: 30 });
      setFiles(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to list Google Drive files.');
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    void loadPrivatePdfs();
    const unsub = initDriveAuth(
      (signedUser, activeToken) => {
        setUser(signedUser);
        setToken(activeToken);
        setNeedsAuth(false);
        void loadFiles(activeToken);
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

  const handleLogin = async (pendingPdfFilename?: string) => {
    setIsLoggingIn(true);
    setError(null);
    try {
      const result = await googleDriveSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      setNeedsAuth(false);
      await loadFiles(result.accessToken);
      if (pendingPdfFilename) {
        promptUploadPrivatePdf(pendingPdfFilename);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in failed or was cancelled.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await driveLogout();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setFiles([]);
    setSelectedFile(null);
    setPreviewText('');
  };

  const handleInspectFile = async (file: DriveFileItem) => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setSelectedFile(file);
    setLoadingPreview(true);
    setPreviewText('');
    setError(null);
    try {
      const text = await readDriveFileContent({
        token,
        fileId: file.id,
        mimeType: file.mimeType,
      });
      setPreviewText(text.slice(0, 8000));
    } catch (err) {
      setPreviewText('');
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read file text (binary or unsupported file type).'
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const promptSyncLedgers = () => {
    setPendingMutation({
      kind: 'sync-ledgers',
      title: 'Sync Studio Ledgers to Google Drive?',
      description:
        'This will create or overwrite 3 JSON files inside your "ZeroRun Studio" Google Drive folder.',
      items: ['winners.json', 'history.json', 'engine_config.json'],
    });
  };

  const promptExportLatestRun = () => {
    const latest = state.runs[0];
    if (!latest) return;
    const payload = buildRunExportPayload(latest);
    setPendingMutation({
      kind: 'export-run',
      run: latest,
      ...payload,
      title: `Save "${payload.filename}" to Google Drive?`,
      description:
        'This will create or overwrite the generated output file inside your "ZeroRun Studio" Google Drive folder.',
      items: [`ZeroRun Studio / ${payload.filename}`],
    });
  };

  const promptDeleteFile = (file: DriveFileItem) => {
    setPendingMutation({
      kind: 'delete-file',
      file,
      title: `Delete "${file.name}" from Google Drive?`,
      description:
        'This permanently deletes the selected file from your Google Drive. This action cannot be undone.',
      items: [file.name],
    });
  };

  const promptUploadPrivatePdf = (filename: string) => {
    const targetLabel =
      pdfDestination === 'root' ? 'My Drive (Root)' : 'ZeroRun Studio folder';
    setPendingMutation({
      kind: 'upload-private-pdf',
      filename,
      destination: pdfDestination,
      title: `Upload "${filename}" to Google Drive?`,
      description: `This will upload the local PDF to ${targetLabel} in your Google Drive (creating or updating it if the same filename already exists there).`,
      items: [`${targetLabel} / ${filename}`],
    });
  };

  const promptDeletePrivatePdf = (filename: string) => {
    setPendingMutation({
      kind: 'delete-private-pdf',
      filename,
      title: `Delete local copy of "${filename}"?`,
      description:
        'This removes the private local PDF file from this workspace (.data/private-docs). Any copy already uploaded to Google Drive will remain untouched.',
      items: [filename],
    });
  };

  const executeConfirmedMutation = async () => {
    if (!pendingMutation) return;
    if (pendingMutation.kind !== 'delete-private-pdf' && !token) return;
    setMutating(true);
    setError(null);
    setStatusNotice(null);
    setStatusLink(null);

    try {
      if (pendingMutation.kind === 'delete-private-pdf') {
        const resp = await fetch(
          `/api/private-docs/${encodeURIComponent(pendingMutation.filename)}`,
          { method: 'DELETE' }
        );
        if (!resp.ok) {
          throw new Error('Could not remove local PDF file.');
        }
        setStatusNotice(`Removed local copy "${pendingMutation.filename}" from private storage.`);
        setPendingMutation(null);
        await loadPrivatePdfs();
        return;
      }

      if (!token) return;

      if (pendingMutation.kind === 'sync-ledgers') {
        const folderId = await ensureZeroRunFolder(token);
        await Promise.all([
          upsertDriveTextFile({
            token,
            folderId,
            name: 'winners.json',
            content: JSON.stringify(state.winners, null, 2),
            mimeType: 'application/json',
          }),
          upsertDriveTextFile({
            token,
            folderId,
            name: 'history.json',
            content: JSON.stringify(state.history, null, 2),
            mimeType: 'application/json',
          }),
          upsertDriveTextFile({
            token,
            folderId,
            name: 'engine_config.json',
            content: JSON.stringify(state.config, null, 2),
            mimeType: 'application/json',
          }),
        ]);
        setStatusNotice('Synced winners.json, history.json, and engine_config.json to ZeroRun Studio in Google Drive.');
      } else if (pendingMutation.kind === 'export-run') {
        const folderId = await ensureZeroRunFolder(token);
        const res = await upsertDriveTextFile({
          token,
          folderId,
          name: pendingMutation.filename,
          content: pendingMutation.content,
          mimeType: pendingMutation.mimeType,
        });
        setStatusNotice(
          `${res.action === 'created' ? 'Created' : 'Updated'} "${pendingMutation.filename}" inside ZeroRun Studio.`
        );
      } else if (pendingMutation.kind === 'upload-private-pdf') {
        const pdfResp = await fetch(
          `/api/private-docs/${encodeURIComponent(pendingMutation.filename)}`
        );
        if (!pdfResp.ok) {
          throw new Error('Failed to load local PDF for upload.');
        }
        const bytes = new Uint8Array(await pdfResp.arrayBuffer());
        const folderId =
          pendingMutation.destination === 'zerorun-folder'
            ? await ensureZeroRunFolder(token)
            : undefined;
        const res = await upsertDriveBinaryFile({
          token,
          folderId,
          name: pendingMutation.filename,
          bytes,
          mimeType: 'application/pdf',
        });
        const targetLabel =
          pendingMutation.destination === 'root' ? 'My Drive' : 'ZeroRun Studio';
        setStatusNotice(
          `${res.action === 'created' ? 'Uploaded' : 'Updated'} "${pendingMutation.filename}" in ${targetLabel}.`
        );
        if (isSafeHttpsUrl(res.file.webViewLink)) {
          setStatusLink({
            label: 'Open PDF in Google Drive',
            href: res.file.webViewLink!,
          });
        }
      } else if (pendingMutation.kind === 'delete-file') {
        await deleteDriveFile({ token, fileId: pendingMutation.file.id });
        if (selectedFile?.id === pendingMutation.file.id) {
          setSelectedFile(null);
          setPreviewText('');
        }
        setStatusNotice(`Deleted "${pendingMutation.file.name}" from Google Drive.`);
      }

      setPendingMutation(null);
      await loadFiles(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive operation failed.');
      setPendingMutation(null);
    } finally {
      setMutating(false);
    }
  };

  const latestRun = state.runs[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Client-Side Google Drive Sync · Back Up Ledgers & Import Briefs
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Google Drive Integration
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-800 bg-[#111827] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDriveTab('triage')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                driveTab === 'triage'
                  ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <FolderSearch className="h-3.5 w-3.5" />
              <span>Project Audit & Triage</span>
            </button>
            <button
              type="button"
              onClick={() => setDriveTab('files')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                driveTab === 'files'
                  ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <FolderSync className="h-3.5 w-3.5" />
              <span>Drive Files & Ledger Sync</span>
            </button>
          </div>

          {!needsAuth && token && (
            <>
              <span className="text-xs text-slate-400">
                {user?.email ?? 'Connected'}
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-950/30 p-4 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-semibold text-red-100">Google Drive Error</p>
            <p className="mt-0.5 text-red-300/90">{error}</p>
          </div>
        </div>
      )}

      {statusNotice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{statusNotice}</span>
          </div>
          {statusLink && (
            <a
              href={statusLink.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/50 bg-emerald-600/25 px-2.5 py-1 text-xs font-semibold text-emerald-100 hover:bg-emerald-600/40"
            >
              <span>{statusLink.label}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}

      {privatePdfs.length > 0 && (
        <div className="rounded-lg border border-emerald-500/30 bg-[#111827] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Private Local PDFs Ready for Google Drive
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Stored only in git-ignored local storage (never tracked in GitHub). Download locally or save directly to Google Drive.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400 whitespace-nowrap">Save to:</span>
              <select
                value={pdfDestination}
                onChange={(e) =>
                  setPdfDestination(e.target.value as 'root' | 'zerorun-folder')
                }
                aria-label="Google Drive upload destination"
                className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="root">My Drive (Root)</option>
                <option value="zerorun-folder">ZeroRun Studio folder</option>
              </select>
            </div>
          </div>

          <div className="mt-3 divide-y divide-slate-800 rounded-md border border-slate-800 bg-[#0A0E17]">
            {privatePdfs.map((pdf) => (
              <div
                key={pdf.filename}
                className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-100">
                    {pdf.filename}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                    PDF · {formatByteSize(pdf.sizeBytes)} · {pdf.updatedAt.slice(0, 10)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={`/api/private-docs/${encodeURIComponent(pdf.filename)}?download=1`}
                    download={pdf.filename}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download PDF</span>
                  </a>

                  {!needsAuth && token ? (
                    <button
                      type="button"
                      onClick={() => promptUploadPrivatePdf(pdf.filename)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                    >
                      <CloudUpload className="h-3.5 w-3.5" />
                      <span>Save to Google Drive</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isLoggingIn}
                      onClick={() => void handleLogin(pdf.filename)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap"
                    >
                      <CloudUpload className="h-3.5 w-3.5" />
                      <span>{isLoggingIn ? 'Signing in...' : 'Sign In & Save to Drive'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => promptDeletePrivatePdf(pdf.filename)}
                    className="rounded-md border border-slate-800 p-1.5 text-slate-400 hover:border-red-500/40 hover:text-red-400"
                    aria-label={`Delete local copy of ${pdf.filename}`}
                    title="Delete local copy after uploading"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {needsAuth || !token ? (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Connect Google Drive to ZeroRun Studio
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
                Sign in with Google to recursively scan{' '}
                <span className="font-mono text-slate-200">AI Audio Describer / Claude Chat docs</span>,
                browse Drive docs, import briefs into engines, and back up your{' '}
                <span className="font-mono text-slate-200">winners.json</span> and{' '}
                <span className="font-mono text-slate-200">history.json</span> ledgers.
              </p>
            </div>

            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleLogin()}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-3 rounded border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 shadow-sm transition-colors hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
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
          </div>
        </div>
      ) : null}

      {driveTab === 'triage' ? (
        <DriveRecursiveTriageSection
          token={!needsAuth && token ? token : null}
          onDispatchDriveNote={onDispatchDriveNote}
          onPromoteToRoadmap={onPromoteToRoadmap}
        />
      ) : !needsAuth && token ? (
        <div className="space-y-6">
          {/* Action Toolbar */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-4 lg:flex-row lg:items-center lg:justify-between">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadFiles(token, searchQuery);
              }}
              className="flex flex-1 gap-2"
            >
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Google Drive files by name..."
                  className="w-full rounded-md border border-slate-700 bg-[#0A0E17] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loadingFiles}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={promptSyncLedgers}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                <FolderSync className="h-3.5 w-3.5" />
                <span>Sync Ledgers to Drive</span>
              </button>

              {latestRun && (
                <button
                  type="button"
                  onClick={promptExportLatestRun}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 whitespace-nowrap shrink-0"
                >
                  <CloudUpload className="h-3.5 w-3.5" />
                  <span>Save Latest Output</span>
                </button>
              )}
            </div>
          </div>

          {/* Master-Detail Drive Browser */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827] lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs">
                <span className="font-semibold text-slate-200">Recent Drive Files</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {files.length} items
                </span>
              </div>

              {loadingFiles ? (
                <div className="divide-y divide-slate-800">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="px-4 py-4 animate-pulse">
                      <div className="h-4 w-2/3 rounded bg-slate-800" />
                      <div className="mt-2 h-3 w-1/3 rounded bg-slate-800/70" />
                    </div>
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  No matching files found in Google Drive.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 max-h-[520px] overflow-y-auto">
                  {files.map((file) => {
                    const active = selectedFile?.id === file.id;
                    return (
                      <div
                        key={file.id}
                        className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                          active ? 'bg-slate-800/60' : 'hover:bg-slate-800/25'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void handleInspectFile(file)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-sm font-medium text-slate-100">
                            {file.name}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                            {formatDriveMime(file.mimeType)}
                            {file.modifiedTime
                              ? ` · ${file.modifiedTime.slice(0, 10)}`
                              : ''}
                          </p>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                              aria-label="Open in Google Drive"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => promptDeleteFile(file)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                            aria-label={`Delete ${file.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* File Content Reader & Engine Import */}
            <div className="flex flex-col rounded-lg border border-slate-800 bg-[#111827] lg:col-span-5">
              <div className="border-b border-slate-800 px-4 py-3">
                <p className="text-xs font-semibold text-slate-200 truncate">
                  {selectedFile ? selectedFile.name : 'Document Preview & Engine Import'}
                </p>
                <p className="text-[11px] text-slate-400">
                  Select a text file, Markdown note, or Google Doc to inspect or feed into an engine.
                </p>
              </div>

              <div className="flex-1 p-4">
                {loadingPreview ? (
                  <p className="text-xs text-slate-400">Reading file from Google Drive...</p>
                ) : selectedFile && previewText ? (
                  <div className="space-y-4">
                    <pre className="max-h-[340px] overflow-auto rounded border border-slate-800 bg-[#0A0E17] p-3 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                      {previewText}
                    </pre>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-slate-400">
                        Send this Drive note to an engine:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            ['satire-commentary', '01. Satire'],
                            ['vintage-comic', '02. Comic'],
                            ['trend-jacking', '03. Trend-Jack'],
                            ['seo-directory', '04. SEO'],
                            ['paradigm-shifter-dnb', '06. Paradigm Shifter DnB'],
                            ['sonic-architects', '07. Sonic Architects'],
                          ] as Array<[EngineId, string]>
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              onDispatchDriveNote(
                                id,
                                selectedFile.name.replace(/\.[^.]+$/, ''),
                                previewText.slice(0, 400)
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300"
                          >
                            <Send className="h-3 w-3" />
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-64 flex-col items-center justify-center text-center text-xs text-slate-500">
                    <FileText className="mb-2 h-6 w-6 text-slate-600" />
                    <span>Click any Drive document on the left to preview its text.</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mandatory Confirmation Modal for Mutating / Destructive Operations */}
      {pendingMutation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-700 bg-[#111827] p-5 shadow-xl">
            <h3 className="text-base font-semibold text-slate-100">
              {pendingMutation.title}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {pendingMutation.description}
            </p>
            <ul className="mt-3 space-y-1 rounded border border-slate-800 bg-[#0A0E17] p-3 font-mono text-xs text-slate-200">
              {pendingMutation.items.map((item) => (
                <li key={item}>{item}</li>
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
                onClick={() => void executeConfirmedMutation()}
                className={`rounded-md px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  pendingMutation.kind === 'delete-file' ||
                  pendingMutation.kind === 'delete-private-pdf'
                    ? 'bg-red-600 hover:bg-red-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {mutating
                  ? 'Applying...'
                  : pendingMutation.kind === 'delete-file'
                    ? 'Delete File'
                    : pendingMutation.kind === 'delete-private-pdf'
                      ? 'Delete Local Copy'
                      : 'Confirm & Write to Drive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
