import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  ExternalLink,
  FileCode2,
  FileText,
  FolderSearch,
  Loader2,
  MapPin,
  Send,
  Sparkles,
  Square,
  StopCircle,
  Upload,
} from 'lucide-react';
import type {
  DriveScannedFile,
  DriveTriageBucket,
  DriveTriageIdea,
  DriveTriageResult,
  EngineId,
  RoadmapItem,
} from '../types.ts';
import {
  readDriveFileContent,
  scanDriveFolderRecursive,
  type RecursiveScanProgress,
} from '../lib/driveApi.ts';

interface DriveRecursiveTriageSectionProps {
  token: string | null;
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

const DEFAULT_TARGET_PATH = 'AI Audio Describer / Claude Chat docs';

const BUCKET_META: Record<
  DriveTriageBucket,
  { label: string; toneClass: string; desc: string }
> = {
  attack_next: {
    label: 'Attack Next',
    toneClass: 'text-emerald-400',
    desc: 'Highest immediate leverage to execute first',
  },
  integrate_zerorun: {
    label: 'Integrate into ZeroRun Studio',
    toneClass: 'text-cyan-400',
    desc: 'Features or content systems to fold into MVP Content',
  },
  paradigm_shifter: {
    label: 'Paradigm Shifter DnB',
    toneClass: 'text-amber-400',
    desc: 'Spotify, TikTok, Bandcamp & sync growth fuel',
  },
  sonic_architects: {
    label: 'Sonic Architects · Vibe Selectha',
    toneClass: 'text-[#3cff6e]',
    desc: 'Plugin DSP, UX, or audio software launch moves',
  },
  park: {
    label: 'Park / Reference Later',
    toneClass: 'text-slate-400',
    desc: 'Good context to keep archived for a later sprint',
  },
};

function formatFileKind(file: DriveScannedFile): string {
  if (file.mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (file.mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (/\.md$/i.test(file.name) || file.mimeType === 'text/markdown') return 'Markdown';
  if (/\.html?$/i.test(file.name) || file.mimeType === 'text/html') return 'HTML';
  if (/\.json$/i.test(file.name)) return 'JSON';
  if (/\.txt$/i.test(file.name) || file.mimeType === 'text/plain') return 'Text';
  return file.mimeType.split('/').pop()?.slice(0, 14) || 'File';
}

export const DriveRecursiveTriageSection: React.FC<DriveRecursiveTriageSectionProps> = ({
  token,
  onDispatchDriveNote,
  onPromoteToRoadmap,
}) => {
  const [folderPath, setFolderPath] = useState(DEFAULT_TARGET_PATH);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<RecursiveScanProgress | null>(null);
  const [resolvedPath, setResolvedPath] = useState<string | null>(null);
  const [foldersVisited, setFoldersVisited] = useState<string[]>([]);
  const [scannedFiles, setScannedFiles] = useState<DriveScannedFile[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [textCache, setTextCache] = useState<Record<string, string>>({});

  const [filterText, setFilterText] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'readable' | 'markdown' | 'gdoc' | 'all'>('readable');

  const [previewFile, setPreviewFile] = useState<DriveScannedFile | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [triaging, setTriaging] = useState(false);
  const [triageProgressText, setTriageProgressText] = useState('');
  const [triageResult, setTriageResult] = useState<DriveTriageResult | null>(null);
  const [activeBucket, setActiveBucket] = useState<DriveTriageBucket | 'all'>('all');
  const [promotedIds, setPromotedIds] = useState<Set<string>>(new Set());
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const uniqueFolders = useMemo(() => {
    const set = new Set(scannedFiles.map((f) => f.folderPath));
    return Array.from(set).sort();
  }, [scannedFiles]);

  const filteredFiles = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return scannedFiles.filter((f) => {
      if (folderFilter !== 'all' && f.folderPath !== folderFilter) return false;
      if (typeFilter === 'readable' && !f.isReadableText) return false;
      if (
        typeFilter === 'markdown' &&
        !(/\.md$/i.test(f.name) || f.mimeType === 'text/markdown')
      ) {
        return false;
      }
      if (
        typeFilter === 'gdoc' &&
        f.mimeType !== 'application/vnd.google-apps.document'
      ) {
        return false;
      }
      if (q) {
        const hay = `${f.name} ${f.relativePath}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scannedFiles, folderFilter, typeFilter, filterText]);

  const handleScan = async (overridePath?: string) => {
    const target = (overridePath ?? folderPath).trim();
    if (!token) {
      setError('Sign in with Google Drive above first to scan folders recursively.');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setScanning(true);
    setError(null);
    setNotice(null);
    setScanProgress({
      foldersScanned: 0,
      filesFound: 0,
      readableFound: 0,
      currentFolder: target || 'My Drive',
    });

    try {
      const result = await scanDriveFolderRecursive({
        token,
        folderPath: target,
        maxDepth: 6,
        maxFiles: 350,
        signal: controller.signal,
        onProgress: (prog) => setScanProgress(prog),
      });
      setResolvedPath(result.resolvedPath);
      setFoldersVisited(result.foldersVisited);
      setScannedFiles(result.files);
      setFolderFilter('all');

      // Pre-select up to 12 most recent readable markdown/Google Docs
      const autoSelected = result.files
        .filter(
          (f) =>
            f.isReadableText &&
            (/\.md$/i.test(f.name) ||
              f.mimeType === 'application/vnd.google-apps.document' ||
              /\.txt$/i.test(f.name))
        )
        .slice(0, 12)
        .map((f) => f.id);
      setSelectedIds(new Set(autoSelected));
      setNotice(
        `Scanned ${result.foldersVisited.length} folder${result.foldersVisited.length === 1 ? '' : 's'} under "${result.resolvedPath}" — found ${result.files.length} files (${result.files.filter((f) => f.isReadableText).length} readable).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Recursive Drive scan failed.';
      setError(msg);
    } finally {
      setScanning(false);
      abortRef.current = null;
    }
  };

  const handleStopScan = () => {
    abortRef.current?.abort();
  };

  const handleLocalFilesDrop = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const addedFiles: DriveScannedFile[] = [];
    const addedText: Record<string, string> = {};

    for (const file of Array.from(fileList).slice(0, 20)) {
      const id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      try {
        const text = await file.text();
        addedText[id] = text;
        addedFiles.push({
          id,
          name: file.name,
          mimeType: file.type || 'text/markdown',
          modifiedTime: new Date(file.lastModified).toISOString(),
          size: String(file.size),
          folderPath: 'Local Drop',
          relativePath: `Local Drop/${file.name}`,
          isReadableText: true,
        });
      } catch {
        // Ignore unreadable binary file
      }
    }

    if (addedFiles.length > 0) {
      setTextCache((prev) => ({ ...prev, ...addedText }));
      setScannedFiles((prev) => [...addedFiles, ...prev]);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        addedFiles.forEach((f) => next.add(f.id));
        return next;
      });
      setResolvedPath((prev) => prev || 'Local Uploaded Docs');
      setNotice(`Loaded ${addedFiles.length} local document${addedFiles.length === 1 ? '' : 's'} ready for Gemini triage.`);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectFilteredBatch = (limitCount = 15) => {
    const readableFiltered = filteredFiles.filter((f) => f.isReadableText).slice(0, limitCount);
    setSelectedIds(new Set(readableFiltered.map((f) => f.id)));
  };

  const handlePreviewDoc = async (file: DriveScannedFile) => {
    setPreviewFile(file);
    if (textCache[file.id]) return;
    if (!token || file.id.startsWith('local-')) return;
    setLoadingPreview(true);
    setError(null);
    try {
      const text = await readDriveFileContent({
        token,
        fileId: file.id,
        mimeType: file.mimeType,
      });
      setTextCache((prev) => ({ ...prev, [file.id]: text.slice(0, 14000) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read document content.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleRunGeminiTriage = async () => {
    const chosen = scannedFiles.filter((f) => selectedIds.has(f.id) && f.isReadableText).slice(0, 16);
    if (chosen.length === 0) {
      setError('Select at least one readable Markdown, text, HTML, or Google Doc to analyze.');
      return;
    }

    setTriaging(true);
    setError(null);
    setNotice(null);

    try {
      const docsPayload: Array<{
        id: string;
        name: string;
        relativePath: string;
        modifiedTime?: string;
        excerpt: string;
      }> = [];
      const nextCache = { ...textCache };

      for (let i = 0; i < chosen.length; i++) {
        const file = chosen[i];
        setTriageProgressText(`Reading ${i + 1}/${chosen.length}: ${file.name}`);
        let rawText = nextCache[file.id];
        if (!rawText && token && !file.id.startsWith('local-')) {
          try {
            rawText = await readDriveFileContent({
              token,
              fileId: file.id,
              mimeType: file.mimeType,
            });
            nextCache[file.id] = rawText.slice(0, 14000);
          } catch {
            continue;
          }
        }
        if (rawText && rawText.trim().length > 0) {
          // Strip heavy HTML/style blocks if auditing HTML prototypes
          const cleaned = /\.html?$/i.test(file.name)
            ? rawText
                .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
            : rawText.trim();
          docsPayload.push({
            id: file.id,
            name: file.name,
            relativePath: file.relativePath,
            modifiedTime: file.modifiedTime,
            excerpt: cleaned.slice(0, 2800),
          });
        }
      }
      setTextCache(nextCache);

      if (docsPayload.length === 0) {
        throw new Error('None of the selected files returned readable text.');
      }

      setTriageProgressText(`Analyzing ${docsPayload.length} documents with Gemini...`);
      const resp = await fetch('/api/drive/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderLabel: resolvedPath || folderPath,
          docs: docsPayload,
        }),
      });
      const data = (await resp.json()) as DriveTriageResult & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Gemini document triage failed.');
      }
      setTriageResult(data);
      setActiveBucket('all');
      setNotice(
        `Triaged ${data.scannedCount} docs into ${data.ideas.length} prioritized recommendations.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete document triage.');
    } finally {
      setTriaging(false);
      setTriageProgressText('');
    }
  };

  const handlePromoteIdea = async (idea: DriveTriageIdea) => {
    setPromotingId(idea.id);
    setError(null);
    try {
      const mappedClientId =
        idea.bucket === 'paradigm_shifter'
          ? 'paradigm-shifter-dnb'
          : idea.bucket === 'sonic_architects'
            ? 'sonic-architects'
            : 'zerorun-core';
      await onPromoteToRoadmap({
        phase: idea.recommendedPhase,
        title: idea.title,
        detail: `${idea.summary} Next action: ${idea.nextAction} (Source: ${idea.sourcePath})`.slice(0, 580),
        railOrStack: `Drive Triage · ${BUCKET_META[idea.bucket].label}`,
        status: idea.bucket === 'attack_next' ? 'paused' : 'planned',
        clientId: mappedClientId,
      });
      setPromotedIds((prev) => new Set(prev).add(idea.id));
      setNotice(`Promoted "${idea.title}" to the App Roadmap.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to promote idea to Roadmap.');
    } finally {
      setPromotingId(null);
    }
  };

  const filteredIdeas = useMemo(() => {
    if (!triageResult) return [];
    if (activeBucket === 'all') return triageResult.ideas;
    return triageResult.ideas.filter((i) => i.bucket === activeBucket);
  }, [triageResult, activeBucket]);

  return (
    <div className="space-y-6">
      {/* Recursive Folder Target Bar */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Recursive Google Drive Project Scanner &amp; Idea Triage
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Walk any nested Drive folder tree (including all subfolders), read Markdown &amp; Google Docs, and sort what to attack next with Gemini.
            </p>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300 whitespace-nowrap shrink-0">
            <Upload className="h-3.5 w-3.5" />
            <span>Drop Local .md / .txt</span>
            <input
              type="file"
              multiple
              accept=".md,.markdown,.txt,.html,.json"
              className="sr-only"
              onChange={(e) => void handleLocalFilesDrop(e.target.files)}
            />
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleScan();
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <FolderSearch className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-cyan-400" />
            <input
              type="text"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              placeholder="e.g. AI Audio Describer / Claude Chat docs"
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] py-2 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          {scanning ? (
            <button
              type="button"
              onClick={handleStopScan}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-red-500/50 bg-red-950/30 px-4 py-2 text-xs font-semibold text-red-200 hover:bg-red-950/50 whitespace-nowrap shrink-0"
            >
              <StopCircle className="h-3.5 w-3.5" />
              <span>Stop Scan</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!token}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FolderSearch className="h-3.5 w-3.5" />
              <span>Scan Folder Tree</span>
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Quick targets:</span>
          {[
            'AI Audio Describer / Claude Chat docs',
            'AI Audio Describer',
            'ZeroRun Studio',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setFolderPath(preset);
                if (token) void handleScan(preset);
              }}
              className="rounded border border-slate-800 bg-[#0A0E17] px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
            >
              {preset}
            </button>
          ))}
        </div>

        {scanning && scanProgress && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-cyan-500/30 bg-cyan-950/20 px-3.5 py-2.5 text-xs text-cyan-200">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
              <span className="truncate font-mono">{scanProgress.currentFolder}</span>
            </div>
            <span className="font-mono text-[11px] text-cyan-300 tabular-nums shrink-0">
              {scanProgress.foldersScanned} folders · {scanProgress.filesFound} files · {scanProgress.readableFound} readable
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 rounded-md border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {notice && !error && (
          <div className="flex items-center gap-2 rounded-md border border-emerald-500/35 bg-emerald-950/20 px-3.5 py-2 text-xs text-emerald-200">
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Scanned Files Table + Inline Preview */}
      {scannedFiles.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827] lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
              <div className="text-xs text-slate-300">
                <span className="font-semibold text-slate-100">
                  {resolvedPath || 'Scanned Files'}
                </span>
                <span className="mx-1.5 text-slate-600">·</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {foldersVisited.length} folders / {filteredFiles.length} shown / {selectedIds.size} selected
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => selectFilteredBatch(15)}
                  className="rounded border border-slate-700 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
                >
                  Select Top 15
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="rounded border border-slate-800 bg-[#0A0E17] px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={triaging || selectedIds.size === 0}
                  onClick={() => void handleRunGeminiTriage()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                >
                  {triaging ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{triaging ? 'Triaging...' : `Analyze Selected (${selectedIds.size})`}</span>
                </button>
              </div>
            </div>

            {/* Filter strip */}
            <div className="grid grid-cols-1 gap-2 border-b border-slate-800/80 bg-[#0D121D] px-4 py-2.5 sm:grid-cols-3">
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by filename or path..."
                className="rounded border border-slate-800 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <select
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                aria-label="Filter by subfolder"
                className="rounded border border-slate-800 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                <option value="all">All Subfolders ({uniqueFolders.length})</option>
                {uniqueFolders.map((fp) => (
                  <option key={fp} value={fp}>
                    {fp}
                  </option>
                ))}
              </select>
              <select
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as 'readable' | 'markdown' | 'gdoc' | 'all')
                }
                aria-label="Filter by document type"
                className="rounded border border-slate-800 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                <option value="readable">Readable Docs &amp; .md</option>
                <option value="markdown">Markdown (.md) Only</option>
                <option value="gdoc">Google Docs Only</option>
                <option value="all">All Discovered Files</option>
              </select>
            </div>

            {triaging && triageProgressText && (
              <div className="flex items-center gap-2 border-b border-emerald-500/20 bg-emerald-950/20 px-4 py-2 font-mono text-[11px] text-emerald-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span className="truncate">{triageProgressText}</span>
              </div>
            )}

            <div className="max-h-[420px] divide-y divide-slate-800/80 overflow-y-auto">
              {filteredFiles.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No files match the current folder or type filter.
                </div>
              ) : (
                filteredFiles.map((file) => {
                  const checked = selectedIds.has(file.id);
                  const active = previewFile?.id === file.id;
                  return (
                    <div
                      key={file.id}
                      className={`flex items-center gap-2.5 px-4 py-2.5 text-xs transition-colors ${
                        active ? 'bg-slate-800/60' : 'hover:bg-slate-800/25'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!file.isReadableText}
                        onClick={() => toggleSelect(file.id)}
                        aria-label={`Select ${file.name} for triage`}
                        className="shrink-0 text-slate-400 hover:text-cyan-300 disabled:opacity-30"
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-cyan-400" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handlePreviewDoc(file)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate font-medium text-slate-100">{file.name}</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400 tabular-nums">
                          {file.folderPath} · {formatFileKind(file)}
                          {file.modifiedTime ? ` · ${file.modifiedTime.slice(0, 10)}` : ''}
                        </p>
                      </button>

                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded p-1 text-slate-500 hover:text-slate-200 shrink-0"
                          aria-label={`Open ${file.name} in Drive`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Inline Document Reader */}
          <div className="flex flex-col rounded-lg border border-slate-800 bg-[#111827] lg:col-span-5">
            <div className="border-b border-slate-800 px-4 py-3">
              <p className="truncate text-xs font-semibold text-slate-100">
                {previewFile ? previewFile.name : 'Document Preview'}
              </p>
              <p className="truncate font-mono text-[11px] text-slate-400">
                {previewFile ? previewFile.relativePath : 'Click any scanned file to inspect its excerpt'}
              </p>
            </div>
            <div className="flex-1 p-4">
              {loadingPreview ? (
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Loading document text...</span>
                </div>
              ) : previewFile && textCache[previewFile.id] ? (
                <div className="space-y-3">
                  <pre className="max-h-[300px] overflow-auto rounded border border-slate-800 bg-[#0A0E17] p-3 font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {textCache[previewFile.id].slice(0, 5000)}
                  </pre>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onDispatchDriveNote(
                          'paradigm-shifter-dnb',
                          previewFile.name.replace(/\.[^.]+$/, ''),
                          textCache[previewFile.id].slice(0, 500)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-950/40"
                    >
                      <Send className="h-3 w-3" />
                      <span>Send to Paradigm Shifter DnB</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onDispatchDriveNote(
                          'sonic-architects',
                          previewFile.name.replace(/\.[^.]+$/, ''),
                          textCache[previewFile.id].slice(0, 500)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/20 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-950/40"
                    >
                      <Send className="h-3 w-3" />
                      <span>Send to Sonic Architects</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex h-56 flex-col items-center justify-center text-center text-xs text-slate-500">
                  <FileCode2 className="mb-2 h-6 w-6 text-slate-600" />
                  <span>Select a scanned Markdown, text, or Google Doc on the left.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gemini Triage Board */}
      {triageResult && (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-5">
          <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-3xl">
              <p className="font-mono text-[11px] text-emerald-400 tabular-nums">
                Gemini Project Triage · {triageResult.scannedCount} Docs Audited · {triageResult.ideas.length} Actionable Ideas · {triageResult.model}
              </p>
              <h3 className="mt-1 text-base font-semibold text-slate-100">
                What to Attack Next &amp; Integrate into ZeroRun Studio
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                {triageResult.executiveSummary}
              </p>
            </div>
          </div>

          {/* Interactive Bucket Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#0A0E17] p-1">
            <button
              type="button"
              onClick={() => setActiveBucket('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeBucket === 'all'
                  ? 'bg-[#111827] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({triageResult.ideas.length})
            </button>
            {(Object.keys(BUCKET_META) as DriveTriageBucket[]).map((bucket) => {
              const count = triageResult.ideas.filter((i) => i.bucket === bucket).length;
              if (count === 0) return null;
              return (
                <button
                  key={bucket}
                  type="button"
                  onClick={() => setActiveBucket(bucket)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeBucket === bucket
                      ? 'bg-[#111827] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {BUCKET_META[bucket].label} ({count})
                </button>
              );
            })}
          </div>

          {/* Triage Idea List (Flat hairline rows, zero-pill metadata) */}
          <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0A0E17]">
            {filteredIdeas.map((idea) => {
              const meta = BUCKET_META[idea.bucket];
              const isPromoted = promotedIds.has(idea.id);
              const isPromoting = promotingId === idea.id;
              return (
                <div
                  key={idea.id}
                  className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold ${meta.toneClass}`}>{meta.label}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">
                        Priority: {idea.priority}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">
                        Effort: {idea.effort.replace('_', ' ')}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="truncate font-mono text-[11px] text-slate-500">
                        {idea.sourcePath}
                      </span>
                    </div>

                    <h4 className="text-sm font-semibold text-slate-100">{idea.title}</h4>
                    <p className="text-xs leading-relaxed text-slate-300">{idea.summary}</p>
                    <p className="text-xs text-slate-400">
                      <span className="font-medium text-slate-300">Next action:</span> {idea.nextAction}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isPromoted || isPromoting}
                      onClick={() => void handlePromoteIdea(idea)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isPromoted
                          ? 'border border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-60'
                      }`}
                    >
                      {isPromoted ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Added to Roadmap</span>
                        </>
                      ) : (
                        <>
                          <MapPin className="h-3.5 w-3.5" />
                          <span>{isPromoting ? 'Adding...' : 'Add to Roadmap'}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onDispatchDriveNote(
                          idea.recommendedEngineId ||
                            (idea.bucket === 'paradigm_shifter'
                              ? 'paradigm-shifter-dnb'
                              : idea.bucket === 'sonic_architects'
                                ? 'sonic-architects'
                                : 'satire-commentary'),
                          idea.title,
                          `${idea.summary}\nNext Action: ${idea.nextAction}\nSource: ${idea.sourcePath}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300 whitespace-nowrap"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send to Engine</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Helpful zero-state before first scan */}
      {scannedFiles.length === 0 && !scanning && (
        <div className="rounded-lg border border-slate-800/80 bg-[#0D121D] p-6 text-xs text-slate-400">
          <div className="flex items-start gap-3">
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
            <div className="space-y-1">
              <p className="font-medium text-slate-200">
                Ready to audit <span className="font-mono text-cyan-300">{folderPath}</span> and all nested subfolders
              </p>
              <p>
                Click <strong className="text-slate-200">Scan Folder Tree</strong> above to traverse every subfolder under your Google Drive path, or drop local <span className="font-mono">.md</span> files directly to triage them with Gemini and promote winning items to your ZeroRun Studio Roadmap or client engines.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
