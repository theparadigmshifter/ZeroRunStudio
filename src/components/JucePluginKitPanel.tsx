import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  FileArchive,
  Layers,
  Sliders,
} from 'lucide-react';
import type { VibeCheckpoint, VibeMasterParams, VibePluginMeta } from '../types.ts';
import {
  APVTS_PARAMETER_MAP,
  DEFAULT_VIBE_PLUGIN_META,
  downloadJuceScaffoldZip,
  generateJuceSourceFiles,
} from '../lib/vibeSelectha/juceScaffold.ts';

interface JucePluginKitPanelProps {
  masterParams: VibeMasterParams;
  checkpoints: VibeCheckpoint[];
}

export const JucePluginKitPanel: React.FC<JucePluginKitPanelProps> = ({
  masterParams,
  checkpoints,
}) => {
  const [meta, setMeta] = useState<VibePluginMeta>(DEFAULT_VIBE_PLUGIN_META);
  const [selectedFile, setSelectedFile] = useState<string>('CMakeLists.txt');
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);

  const generatedFiles = useMemo(
    () => generateJuceSourceFiles(meta, masterParams, checkpoints),
    [meta, masterParams, checkpoints]
  );

  const fileNames = useMemo(() => Object.keys(generatedFiles), [generatedFiles]);
  const activeSource = generatedFiles[selectedFile] ?? generatedFiles['CMakeLists.txt'] ?? '';

  const handleDownloadZip = async () => {
    setExporting(true);
    try {
      await downloadJuceScaffoldZip(meta, masterParams, checkpoints);
    } finally {
      setExporting(false);
    }
  };

  const handleExportVibePreset = () => {
    const content = generatedFiles['Presets/vibe-checkpoint.vibe'] ?? '{}';
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meta.pluginName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-preset.vibe`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopySource = () => {
    void navigator.clipboard?.writeText(activeSource);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const formatCurrentVal = (webKey: keyof VibeMasterParams): string => {
    const v = masterParams[webKey];
    if (typeof v === 'boolean') return v ? 'ON (1)' : 'OFF (0)';
    if (typeof v === 'number') return v.toFixed(1);
    return String(v);
  };

  return (
    <div className="space-y-6">
      {/* Hero Export Header */}
      <div className="rounded-lg border border-emerald-500/35 bg-[#111827] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#3cff6e]">
              <Cpu className="h-3.5 w-3.5" />
              <span>SONIC ARCHITECTS · JUCE 8 + CMAKE VST3 / AU BUILD KIT</span>
            </div>
            <h2 className="mt-1 text-lg font-bold tracking-tight text-slate-100">
              Compile Vibe Selectha as a Native DAW Audio Plugin
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
              Downloads a complete C++20 JUCE 8 project with FetchContent, lock-free 350 Hz mud detection, loudness-matched Master Chain DSP, CRT vector editor, and your live Vibe Selectha Master Chain settings baked in as default APVTS values.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportVibePreset}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .vibe Preset</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleDownloadZip()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap"
            >
              <FileArchive className="h-4 w-4" />
              <span>{exporting ? 'Packaging ZIP...' : 'Download JUCE 8 VST3/AU (.zip)'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Metadata Editor + 1:1 APVTS Parameter Matrix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Plugin Build Configuration */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Plugin Identity & Target Formats
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-slate-400">Plugin Name</label>
              <input
                type="text"
                value={meta.pluginName}
                onChange={(e) => setMeta({ ...meta, pluginName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Company Name</label>
              <input
                type="text"
                value={meta.companyName}
                onChange={(e) => setMeta({ ...meta, companyName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400">Bundle Identifier</label>
              <input
                type="text"
                value={meta.bundleId}
                onChange={(e) => setMeta({ ...meta, bundleId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Manufacturer Code (4-char)</label>
              <input
                type="text"
                maxLength={4}
                value={meta.manufacturerCode}
                onChange={(e) => setMeta({ ...meta, manufacturerCode: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Plugin Code (4-char)</label>
              <input
                type="text"
                maxLength={4}
                value={meta.pluginCode}
                onChange={(e) => setMeta({ ...meta, pluginCode: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Semantic Version</label>
              <input
                type="text"
                value={meta.version}
                onChange={(e) => setMeta({ ...meta, version: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pb-1.5">
                <input
                  type="checkbox"
                  checked={meta.useHybridWebViewUi}
                  onChange={(e) =>
                    setMeta({ ...meta, useHybridWebViewUi: e.target.checked })
                  }
                  className="rounded border-slate-700 bg-[#0A0E17] text-emerald-500"
                />
                <span>Link JUCE 8 WebView Bridge</span>
              </label>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3">
            <p className="text-[11px] font-medium text-slate-400 mb-2">Plugin Formats</p>
            <div className="flex flex-wrap gap-3 text-xs text-slate-200">
              {(
                [
                  ['vst3', 'VST3 (Win / macOS)'],
                  ['au', 'Audio Unit (macOS Logic)'],
                  ['standalone', 'Standalone Desktop App'],
                ] as const
              ).map(([fmt, label]) => (
                <label key={fmt} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={meta.formats[fmt]}
                    onChange={(e) =>
                      setMeta({
                        ...meta,
                        formats: { ...meta.formats, [fmt]: e.target.checked },
                      })
                    }
                    className="rounded border-slate-700 bg-[#0A0E17] text-emerald-500"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* 1:1 Web-to-JUCE APVTS Parameter Matrix */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] lg:col-span-7 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#3cff6e]" />
              <h3 className="text-sm font-semibold text-slate-100">
                1:1 Web-to-JUCE APVTS Parameter Map
              </h3>
            </div>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {APVTS_PARAMETER_MAP.length} live params · {checkpoints.length} checkpoints bundled
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#0A0E17] font-mono text-[10px] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">APVTS ID</th>
                  <th className="px-4 py-2.5">Live Web Value</th>
                  <th className="px-4 py-2.5">Range</th>
                  <th className="px-4 py-2.5">C++ DSP Module</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {APVTS_PARAMETER_MAP.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-800/25">
                    <td className="px-4 py-2 font-mono text-emerald-300">{p.id}</td>
                    <td className="px-4 py-2 font-mono text-slate-100 tabular-nums">
                      {formatCurrentVal(p.webKey)}{' '}
                      <span className="text-slate-500">{p.unit !== 'On/Off' ? p.unit : ''}</span>
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-400 tabular-nums">
                      {p.range}
                    </td>
                    <td className="px-4 py-2 text-slate-300">{p.dspTarget}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Interactive C++ & CMake Source Code Inspector */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0D121D] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {fileNames.map((fname) => (
              <button
                key={fname}
                type="button"
                onClick={() => setSelectedFile(fname)}
                className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  selectedFile === fname
                    ? 'bg-emerald-500/20 text-[#3cff6e] border border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {fname}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopySource}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy File'}</span>
          </button>
        </div>

        <div className="p-4">
          <div className="mb-2 flex items-center gap-2 font-mono text-[11px] text-slate-500">
            <Code2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>{selectedFile}</span>
          </div>
          <pre className="max-h-[420px] overflow-auto rounded-md border border-slate-800 bg-[#0A0E17] p-4 font-mono text-xs leading-relaxed text-slate-200">
            {activeSource}
          </pre>
        </div>
      </div>
    </div>
  );
};
