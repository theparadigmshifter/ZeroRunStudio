import React from 'react';
import { Boxes, X } from 'lucide-react';
import {
  STUDIO_MODULE_DEFINITIONS,
  type StudioModuleFlags,
  type StudioModuleId,
} from './moduleRegistry.ts';

interface ModuleToggleDrawerProps {
  open: boolean;
  flags: StudioModuleFlags;
  onToggle: (id: StudioModuleId) => void;
  onClose: () => void;
}

export const ModuleToggleDrawer: React.FC<ModuleToggleDrawerProps> = ({
  open,
  flags,
  onToggle,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Optional Side-Studio Modules"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#0D121D] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Boxes className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Optional Side-Studio Modules
              </h2>
              <p className="text-[11px] text-slate-400">
                Isolated under <code className="font-mono text-slate-300">src/modules/</code> ·
                lazy-loaded on demand to keep core navigation lean.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close module settings"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-800/80 px-5 py-2">
          {STUDIO_MODULE_DEFINITIONS.map((mod) => {
            const enabled = flags[mod.id];
            return (
              <div
                key={mod.id}
                className="flex items-start justify-between gap-4 py-3.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      {mod.label}
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {mod.badge}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {mod.description}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => onToggle(mod.id)}
                  className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                    enabled
                      ? 'border-emerald-500/60 bg-emerald-500/30'
                      : 'border-slate-700 bg-slate-900'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                      enabled
                        ? 'translate-x-5 bg-emerald-400'
                        : 'translate-x-1 bg-slate-500'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3 text-[11px] text-slate-400">
          <span>Preferences persist locally in this browser.</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
