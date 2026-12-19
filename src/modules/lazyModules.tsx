import React, { lazy } from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Code-split lazy entrypoints for optional side-studio modules.
 * Because these are dynamically imported, their bundles only load when the
 * user explicitly enables the corresponding module toggle in ZeroRunStudio.
 */

export const LazyVibeSelecthaLivePanel = lazy(() =>
  import('../components/VibeSelecthaLivePanel.tsx').then((m) => ({
    default: m.VibeSelecthaLivePanel,
  }))
);

export const LazyJucePluginKitPanel = lazy(() =>
  import('../components/JucePluginKitPanel.tsx').then((m) => ({
    default: m.JucePluginKitPanel,
  }))
);

export const LazyParadigmShifterChainPanel = lazy(() =>
  import('../components/ParadigmShifterChainPanel.tsx').then((m) => ({
    default: m.ParadigmShifterChainPanel,
  }))
);

export const LazyPersonalClientMockupView = lazy(() =>
  import('../components/PersonalClientMockupView.tsx').then((m) => ({
    default: m.PersonalClientMockupView,
  }))
);

export const LazyLiveStorefrontMockup = lazy(() =>
  import('../components/LiveStorefrontMockup.tsx').then((m) => ({
    default: m.LiveStorefrontMockup,
  }))
);

export const ModuleLoadingFallback: React.FC<{ label?: string }> = ({
  label = 'Loading optional studio module…',
}) => (
  <div className="flex min-h-[220px] items-center justify-center rounded-lg border border-slate-800 bg-[#111827] text-xs text-slate-400">
    <Loader2 className="mr-2 h-4 w-4 animate-spin text-emerald-400" />
    <span>{label}</span>
  </div>
);
