import React from 'react';
import { Radio, ShieldOff } from 'lucide-react';
import type { SocialAutoPostConfig, StudioConfig } from '../types.ts';

interface SocialAutoPostControlsProps {
  socialAutoPost: SocialAutoPostConfig;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
  compact?: boolean;
}

const CHANNELS: Array<{
  key: keyof Omit<SocialAutoPostConfig, 'masterEnabled'>;
  label: string;
  engines: string;
}> = [
  { key: 'youtubeShorts', label: 'YouTube Shorts', engines: 'Engines 01 & 02' },
  { key: 'xTwitter', label: 'X (Twitter)', engines: 'Engine 03' },
  { key: 'threads', label: 'Threads', engines: 'Engine 03' },
  { key: 'tiktok', label: 'TikTok', engines: 'Engines 01 & 02' },
  { key: 'beehiivNewsletter', label: 'Beehiiv Funnel', engines: 'Engines 03 & 04' },
];

export const SocialAutoPostControls: React.FC<SocialAutoPostControlsProps> = ({
  socialAutoPost,
  onSaveConfig,
  compact = false,
}) => {
  const toggleField = (key: keyof SocialAutoPostConfig) => {
    const next: SocialAutoPostConfig = {
      ...socialAutoPost,
      [key]: !socialAutoPost[key],
    };
    void onSaveConfig({ socialAutoPost: next });
  };

  const masterOn = socialAutoPost.masterEnabled;

  return (
    <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            {masterOn ? (
              <Radio className="h-4 w-4 text-emerald-400" />
            ) : (
              <ShieldOff className="h-4 w-4 text-amber-400" />
            )}
            <h3 className="text-sm font-semibold text-slate-100">
              Post to Socials · Publishing Switches
            </h3>
          </div>
          <p className="text-xs text-slate-400">
            {masterOn
              ? 'Active channels publish automatically after passing quality gates.'
              : 'Draft-Only Review Mode: automated social posting is paused across all channels.'}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={masterOn}
          onClick={() => toggleField('masterEnabled')}
          className={`inline-flex items-center gap-2.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            masterOn
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
          }`}
        >
          <span>{masterOn ? 'Auto-Post: ON' : 'Auto-Post: OFF'}</span>
          <span
            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
              masterOn ? 'bg-emerald-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                masterOn ? 'translate-x-3.5' : 'translate-x-0.5'
              }`}
            />
          </span>
        </button>
      </div>

      <div
        className={`grid gap-2.5 ${
          compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5'
        }`}
      >
        {CHANNELS.map((ch) => {
          const channelOn = socialAutoPost[ch.key];
          const effectiveOn = masterOn && channelOn;
          return (
            <button
              key={ch.key}
              type="button"
              role="switch"
              aria-checked={channelOn}
              onClick={() => toggleField(ch.key)}
              className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors ${
                effectiveOn
                  ? 'border-emerald-500/35 bg-[#0A0E17] text-slate-100 hover:border-emerald-500/60'
                  : 'border-slate-800 bg-[#0A0E17]/70 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-100">{ch.label}</p>
                <p className="truncate font-mono text-[11px] text-slate-500">{ch.engines}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`font-mono text-[11px] font-medium ${
                    effectiveOn
                      ? 'text-emerald-400'
                      : channelOn && !masterOn
                        ? 'text-amber-400'
                        : 'text-slate-500'
                  }`}
                >
                  {effectiveOn ? 'ON' : channelOn && !masterOn ? 'PAUSED' : 'OFF'}
                </span>
                <span
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    channelOn ? (masterOn ? 'bg-emerald-500' : 'bg-amber-500/70') : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                      channelOn ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
