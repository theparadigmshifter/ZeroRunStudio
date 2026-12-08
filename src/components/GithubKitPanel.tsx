import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { EngineId, StudioState } from '../types.ts';
import { downloadGithubKitZip, generateGithubKitFiles } from '../lib/githubKit.ts';

interface GithubKitPanelProps {
  state: StudioState;
}

const ENGINE_OPTIONS: Array<{ id: EngineId; label: string }> = [
  { id: 'satire-commentary', label: '01. Satirical Commentary' },
  { id: 'vintage-comic', label: '02. Vintage Comic History' },
  { id: 'trend-jacking', label: '03. Trend-Jacking Bot' },
  { id: 'seo-directory', label: '04. SEO Directories' },
];

export const GithubKitPanel: React.FC<GithubKitPanelProps> = ({ state }) => {
  const [selectedEngines, setSelectedEngines] = useState<EngineId[]>([
    'satire-commentary',
    'vintage-comic',
    'trend-jacking',
    'seo-directory',
  ]);
  const [activePath, setActivePath] = useState<string>(
    '.github/workflows/engine-pipeline.yml'
  );
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const files = useMemo(
    () =>
      generateGithubKitFiles({
        config: state.config,
        winners: state.winners,
        history: state.history,
        selectedEngines,
      }),
    [state.config, state.winners, state.history, selectedEngines]
  );

  const activeFile = files.find((f) => f.path === activePath) ?? files[0];

  const toggleEngine = (id: EngineId) => {
    setSelectedEngines((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((item) => item !== id) : prev;
      }
      return [...prev, id];
    });
  };

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadGithubKitZip(files);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Ready-to-Push Repository Bundle · Synced with Your Guardrails & Winners
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            GitHub Actions Automation Kit
          </h1>
        </div>
        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleDownloadZip()}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" />
          <span>{downloading ? 'Bundling .zip...' : 'Download Complete .zip Kit'}</span>
        </button>
      </div>

      {/* Kit Parameters Summary & Engine Toggles */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400">Included Engines:</span>
            {ENGINE_OPTIONS.map((opt) => {
              const checked = selectedEngines.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleEngine(opt.id)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    checked
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-[#0A0E17] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="font-mono text-xs text-slate-400 tabular-nums">
            Schedule: every {state.config.cronIntervalHours}h · Jitter: 0–
            {state.config.cronJitterMinutes}m · Cap: {state.config.dailyPostCap}/day
          </div>
        </div>
      </div>

      {/* Master-Detail Code Inspector */}
      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-800 bg-[#111827] lg:grid-cols-12">
        {/* File Tree List */}
        <div className="border-b border-slate-800 lg:col-span-4 lg:border-b-0 lg:border-r">
          <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-slate-300">
            Repository Files ({files.length})
          </div>
          <div className="divide-y divide-slate-800/60 max-h-[540px] overflow-y-auto">
            {files.map((file) => {
              const selected = file.path === activeFile?.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setActivePath(file.path)}
                  className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors ${
                    selected ? 'bg-slate-800/70' : 'hover:bg-slate-800/30'
                  }`}
                >
                  <FileCode2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      selected ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <p
                      className={`truncate font-mono text-xs font-medium ${
                        selected ? 'text-emerald-300' : 'text-slate-200'
                      }`}
                    >
                      {file.path}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-1">
                      {file.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Code Viewer */}
        <div className="flex flex-col bg-[#0A0E17] lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div>
              <p className="font-mono text-xs font-semibold text-slate-100">
                {activeFile?.path}
              </p>
              <p className="text-[11px] text-slate-400">{activeFile?.description}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy File'}</span>
            </button>
          </div>
          <pre className="max-h-[500px] flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
            {activeFile?.content}
          </pre>
        </div>
      </div>
    </div>
  );
};
