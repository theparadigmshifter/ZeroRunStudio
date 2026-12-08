import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Captions,
  ChevronDown,
  Download,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Volume2,
} from 'lucide-react';
import type { PipelineRun, StudioConfig } from '../types.ts';
import {
  downloadProjectAsset,
  isVideoCapableRun,
  type AssetDownloadMode,
  type AssetDownloadProgress,
} from '../lib/assetDownloader.ts';
import { useProcessEta } from '../lib/processEta.ts';

interface DownloadAssetsMenuProps {
  run: PipelineRun;
  config: StudioConfig;
  compact?: boolean;
  align?: 'left' | 'right';
  wavBase64?: string | null;
  aspect?: '9:16' | '16:9';
  onError?: (message: string) => void;
}

export const DownloadAssetsMenu: React.FC<DownloadAssetsMenuProps> = ({
  run,
  config,
  compact = false,
  align = 'right',
  wavBase64,
  aspect = '9:16',
  onError,
}) => {
  const [open, setOpen] = useState(false);
  const [busyMode, setBusyMode] = useState<AssetDownloadMode | null>(null);
  const [progress, setProgress] = useState<AssetDownloadProgress | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const downloadEta = useProcessEta(
    busyMode !== null,
    busyMode === 'broadcast-mp4' ||
      busyMode === 'broadcast-zip' ||
      busyMode === 'full-package' ||
      busyMode === 'video-only'
      ? 14000
      : 4500,
    progress?.percent
  );

  const videoCapable = isVideoCapableRun(run);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handleSelect = async (mode: AssetDownloadMode) => {
    setBusyMode(mode);
    setProgress({ label: 'Preparing download' });
    setLocalError(null);
    try {
      await downloadProjectAsset(
        run,
        config,
        mode,
        (p) => setProgress(p),
        { wavBase64, aspect }
      );
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Asset download failed.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setBusyMode(null);
      setProgress(null);
    }
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={busyMode !== null}
        onClick={() => setOpen((prev) => !prev)}
        title="Download Broadcast MP4, ZIP bundle, audio, or subtitles"
        className={`inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#111827] font-medium text-slate-200 transition-colors hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-60 whitespace-nowrap shrink-0 ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        }`}
      >
        {busyMode ? (
          <>
            <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
            <span className="tabular-nums">
              {progress?.percent !== undefined
                ? `${progress.percent}% · ${downloadEta.compactEta}`
                : `Rendering · ${downloadEta.compactEta}`}
            </span>
          </>
        ) : (
          <>
            <Download className="h-3 w-3 text-emerald-400" />
            <span>Download</span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </>
        )}
      </button>

      {open && (
        <div
          className={`absolute bottom-full z-40 mb-1.5 w-72 rounded-lg border border-slate-700 bg-[#0D1320] p-1.5 shadow-2xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
          role="menu"
        >
          <div className="px-2 py-1.5 border-b border-slate-800 mb-1">
            <p className="text-[11px] font-semibold text-slate-200">Download Broadcast Assets</p>
            <p className="text-[10px] text-slate-400 tabular-nums">
              {busyMode && progress
                ? `${progress.label}${progress.percent !== undefined ? ` (${progress.percent}%)` : ''} · ETA ${downloadEta.etaLabel}`
                : 'FFmpeg MP4, -14 LUFS audio, Netflix SRT/ASS & ZIP'}
            </p>
          </div>

          <div className="space-y-0.5">
            {videoCapable && (
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleSelect('broadcast-mp4')}
                className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-emerald-500/15 disabled:opacity-50"
              >
                <Film className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-300">
                    Broadcast Video (.mp4 · {aspect})
                  </p>
                  <p className="text-[10px] text-slate-400">
                    FFmpeg H.264 + burned-in ASS + -14 LUFS audio
                  </p>
                </div>
              </button>
            )}

            <button
              type="button"
              disabled={busyMode !== null}
              onClick={() => void handleSelect('broadcast-zip')}
              className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              <Archive className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-100">
                  Broadcast Delivery Pack (.zip)
                </p>
                <p className="text-[10px] text-slate-400">
                  Script, Netflix &amp; Shorts SRT, VTT, ASS, JSON{wavBase64 ? ' + WAV' : ''}
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={busyMode !== null}
              onClick={() => void handleSelect('full-package')}
              className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              <FileCode2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-400" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-200">
                  Full Studio Archive (.zip)
                </p>
                <p className="text-[10px] text-slate-400">
                  {videoCapable
                    ? 'Canvas WebM + VO + Brief + SRT/ASS + Artwork'
                    : 'All copy, artwork, brief & metadata'}
                </p>
              </div>
            </button>

            {videoCapable && (
              <>
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void handleSelect('video-only')}
                  className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-slate-800 disabled:opacity-50"
                >
                  <Film className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200">Canvas Cut (.webm)</p>
                    <p className="text-[10px] text-slate-400">Browser-rendered 9:16 preview cut</p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void handleSelect('audio-only')}
                  className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-slate-800 disabled:opacity-50"
                >
                  <Volume2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200">Audio Voiceover (.wav)</p>
                    <p className="text-[10px] text-slate-400">Studio synthesized narration track</p>
                  </div>
                </button>
              </>
            )}

            <div className="my-1 border-t border-slate-800" />

            <div className="grid grid-cols-4 gap-1 px-1 pb-0.5">
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleSelect('script-only')}
                className="inline-flex items-center justify-center gap-1 rounded border border-slate-800 bg-[#111827] px-1.5 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
              >
                <FileText className="h-3 w-3 text-slate-400" />
                <span>Script</span>
              </button>

              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleSelect('captions-srt')}
                className="inline-flex items-center justify-center gap-1 rounded border border-slate-800 bg-[#111827] px-1.5 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
              >
                <Captions className="h-3 w-3 text-slate-400" />
                <span>SRT</span>
              </button>

              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleSelect('captions-ass')}
                className="inline-flex items-center justify-center gap-1 rounded border border-slate-800 bg-[#111827] px-1.5 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
              >
                <Captions className="h-3 w-3 text-emerald-400" />
                <span>ASS</span>
              </button>

              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleSelect('poster-svg')}
                className="inline-flex items-center justify-center gap-1 rounded border border-slate-800 bg-[#111827] px-1.5 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
              >
                <ImageIcon className="h-3 w-3 text-slate-400" />
                <span>Poster</span>
              </button>
            </div>
          </div>

          {localError && (
            <p className="mt-1.5 rounded bg-red-950/50 px-2 py-1 text-[10px] text-red-300">
              {localError}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
