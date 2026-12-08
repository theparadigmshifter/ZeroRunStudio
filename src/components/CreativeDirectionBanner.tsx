import React from 'react';
import { CheckCircle2, Clapperboard, Feather, ShieldAlert } from 'lucide-react';
import type { CreativeDirection, ScriptPolishMeta } from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';

interface CreativeDirectionBannerProps {
  creativeDirection?: CreativeDirection;
  scriptPolish?: ScriptPolishMeta;
  compact?: boolean;
}

export const CreativeDirectionBanner: React.FC<CreativeDirectionBannerProps> = ({
  creativeDirection,
  scriptPolish,
  compact = false,
}) => {
  if (!creativeDirection && !scriptPolish) return null;

  return (
    <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-4">
      {creativeDirection && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AgentAvatar agentId="creative-director" size="sm" />
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Clapperboard className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>Kuro Vance · Creative Director Sub-Agent</span>
                </div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {creativeDirection.aestheticLabel}
                </h3>
                <p className="text-xs text-slate-400">
                  Inspirations: {creativeDirection.inspirations.join(' · ')}
                </p>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1 text-right">
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums ${
                  creativeDirection.autoModeApproved ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {creativeDirection.autoModeApproved ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                <span>
                  Director {creativeDirection.directorScore}/10 ·{' '}
                  {creativeDirection.autoModeApproved ? 'Auto-Gate Approved' : 'Held for Review'}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                {[
                  creativeDirection.palette.bgPrimary,
                  creativeDirection.palette.bgSecondary,
                  creativeDirection.palette.accentPrimary,
                  creativeDirection.palette.accentSecondary,
                ].map((hex, i) => (
                  <span
                    key={`${hex}-${i}`}
                    title={hex}
                    className="h-3.5 w-5 rounded-sm border border-slate-700"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-300">{creativeDirection.approvalVerdict}</p>

          {!compact && (
            <div className="grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-3 text-xs sm:grid-cols-3">
              <div>
                <p className="text-[11px] text-slate-500">Camera & Cut Language</p>
                <p className="mt-0.5 text-slate-300">{creativeDirection.cameraLanguage}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Typography Direction</p>
                <p className="mt-0.5 text-slate-300">{creativeDirection.typographyStyle}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Sound Design Cue</p>
                <p className="mt-0.5 text-slate-300">{creativeDirection.soundDesignCue}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {scriptPolish && (
        <div
          className={`space-y-1.5 text-xs ${
            creativeDirection ? 'border-t border-slate-800 pt-3' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 text-slate-400">
            <AgentAvatar agentId="pro-scriptwriter" size="xs" />
            <Feather className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>Margo Inkwell · Lead Scriptwriter · {scriptPolish.chainToneProfile}</span>
          </div>
          <p className="text-slate-200">{scriptPolish.polishSummary}</p>
          <p className="text-slate-400">
            <span className="text-slate-300 font-medium">VO Delivery:</span>{' '}
            {scriptPolish.voDeliveryStyle} ·{' '}
            <span className="text-slate-300 font-medium">Pacing:</span> {scriptPolish.pacingNotes}
          </p>
          {scriptPolish.emphasisWords.length > 0 && (
            <p className="font-mono text-[11px] text-emerald-400">
              Emphasis Beats: {scriptPolish.emphasisWords.join(' · ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
