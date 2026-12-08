import React, { useState } from 'react';
import { Crown, Flame, Loader2, Rocket, ShieldCheck, Wallet, Zap } from 'lucide-react';
import type { QualityTier, StudioConfig } from '../types.ts';
import {
  clampProductionDial,
  estimateProductionRunMetrics,
  formatCompactTokens,
  FREE_SUPERCHARGE_DIAL,
  FREE_TIER_MAX_CALLS,
  FREE_TIER_MAX_TOKENS,
  isConfigFreeSupercharged,
  isConfigPaidWalletMode,
  isConfigWalletMaxed,
  PAID_WALLET_DEFAULT_USD_CEILING,
  PAID_WALLET_DIAL,
  PAID_WALLET_MAX_CALLS,
  PAID_WALLET_MAX_TOKENS,
  PRODUCTION_DIAL_STOPS,
  qualityTierFromDial,
} from '../lib/productionDial.ts';

interface ProductionPowerBarProps {
  config: StudioConfig;
  dial: number;
  disabled?: boolean;
  compact?: boolean;
  onDialChange: (nextDial: number, mappedTier: QualityTier) => void;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
}

export const ProductionPowerBar: React.FC<ProductionPowerBarProps> = ({
  config,
  dial,
  disabled = false,
  compact = false,
  onDialChange,
  onSaveConfig,
}) => {
  const [togglingMode, setTogglingMode] = useState<'free' | 'wallet' | 'fallback' | null>(null);

  const clampedDial = clampProductionDial(dial);
  const isPaidWallet = isConfigPaidWalletMode(config);
  const isPaidFallbackOn = Boolean(config.aiBudget?.paidFallbackOnFreeFail);
  const isFreeMaxOn = isConfigFreeSupercharged(config, clampedDial);
  const isWalletMaxOn = isConfigWalletMaxed(config, clampedDial);
  const metrics = estimateProductionRunMetrics(clampedDial, isPaidWallet);
  const { stop } = metrics;

  const isTurdZone = clampedDial < 20;
  const isGoldenGooseZone = clampedDial >= 85;

  const handleSliderInput = (raw: number) => {
    const next = clampProductionDial(raw);
    const mapped = qualityTierFromDial(next);
    onDialChange(next, mapped);
  };

  const handleSliderCommit = (raw: number) => {
    const next = clampProductionDial(raw);
    const mapped = qualityTierFromDial(next);
    if (mapped !== config.defaultQualityTier) {
      void onSaveConfig({ defaultQualityTier: mapped });
    }
  };

  const handleToggleFreeSupercharge = async () => {
    setTogglingMode('free');
    try {
      if (isFreeMaxOn) {
        // Turn off supercharge -> return to balanced Solid Daily (50) inside $0 Free Tier
        onDialChange(50, 'standard');
        await onSaveConfig({
          defaultQualityTier: 'standard',
          aiBudget: {
            dailyCallLimit: FREE_TIER_MAX_CALLS,
            dailyTokenLimit: FREE_TIER_MAX_TOKENS,
            monthlyHardUsdCeiling: 0,
            paidFallbackOnFreeFail: isPaidFallbackOn,
          },
        });
      } else {
        // Max out inside $0 Free Tier safely
        onDialChange(FREE_SUPERCHARGE_DIAL, 'cinema');
        await onSaveConfig({
          defaultQualityTier: 'cinema',
          aiBudget: {
            dailyCallLimit: FREE_TIER_MAX_CALLS,
            dailyTokenLimit: FREE_TIER_MAX_TOKENS,
            monthlyHardUsdCeiling: 0,
            paidFallbackOnFreeFail: isPaidFallbackOn,
          },
        });
      }
    } finally {
      setTogglingMode(null);
    }
  };

  const handleToggleMaxWallet = async () => {
    setTogglingMode('wallet');
    try {
      if (isWalletMaxOn) {
        // Turn off Max Wallet -> restore strict $0.00 Free Tier & Solid Daily (50)
        onDialChange(50, 'standard');
        await onSaveConfig({
          defaultQualityTier: 'standard',
          aiBudget: {
            dailyCallLimit: FREE_TIER_MAX_CALLS,
            dailyTokenLimit: FREE_TIER_MAX_TOKENS,
            monthlyHardUsdCeiling: 0,
            paidFallbackOnFreeFail: isPaidFallbackOn,
          },
        });
      } else {
        // Unlock Paid API Credits & crank dial straight to 100 (HER Golden Goose)
        const nextCeiling = Math.max(
          PAID_WALLET_DEFAULT_USD_CEILING,
          config.aiBudget?.monthlyHardUsdCeiling ?? 0
        );
        onDialChange(PAID_WALLET_DIAL, 'cinema');
        await onSaveConfig({
          defaultQualityTier: 'cinema',
          aiBudget: {
            dailyCallLimit: PAID_WALLET_MAX_CALLS,
            dailyTokenLimit: PAID_WALLET_MAX_TOKENS,
            monthlyHardUsdCeiling: nextCeiling,
            paidFallbackOnFreeFail: isPaidFallbackOn,
          },
        });
      }
    } finally {
      setTogglingMode(null);
    }
  };

  const handleTogglePaidFallback = async () => {
    setTogglingMode('fallback');
    try {
      const current = config.aiBudget ?? {
        dailyCallLimit: FREE_TIER_MAX_CALLS,
        dailyTokenLimit: FREE_TIER_MAX_TOKENS,
        monthlyHardUsdCeiling: 0,
      };
      await onSaveConfig({
        aiBudget: {
          ...current,
          paidFallbackOnFreeFail: !isPaidFallbackOn,
        },
      });
    } finally {
      setTogglingMode(null);
    }
  };

  const accentTextClass = isGoldenGooseZone
    ? isPaidWallet
      ? 'text-amber-300'
      : 'text-cyan-300'
    : isTurdZone
      ? 'text-orange-400'
      : clampedDial >= 65
        ? 'text-emerald-300'
        : 'text-slate-100';

  const trackGradient = isPaidWallet
    ? 'linear-gradient(90deg, #78350f 0%, #64748b 35%, #10b981 68%, #f59e0b 100%)'
    : 'linear-gradient(90deg, #78350f 0%, #64748b 35%, #10b981 72%, #22d3ee 100%)';

  return (
    <div
      className={`rounded-md border bg-[#0A0E17] ${
        isPaidWallet
          ? 'border-amber-500/40'
          : isFreeMaxOn
            ? 'border-cyan-500/40'
            : 'border-slate-800'
      } ${compact ? 'p-3.5 space-y-3' : 'p-4 space-y-3.5'}`}
    >
      {/* Header Row: Current Dial Readout + Supercharge ($0 Max) & Max Wallet (Paid) Toggles */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            {isGoldenGooseZone ? (
              <Crown className={`h-3.5 w-3.5 shrink-0 ${isPaidWallet ? 'text-amber-400' : 'text-cyan-400'}`} />
            ) : isTurdZone ? (
              <Flame className="h-3.5 w-3.5 shrink-0 text-orange-400" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            )}
            <span className="text-xs font-semibold text-slate-300">
              Production Quality Scale
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className={`text-xs font-bold ${accentTextClass}`}>
              {stop.label}
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
              ({clampedDial}/100)
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {stop.tagline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={disabled || togglingMode !== null}
            onClick={() => void handleToggleFreeSupercharge()}
            title={
              isFreeMaxOn
                ? 'Click to step down from $0 Supercharge to balanced Solid Daily'
                : 'Lock $0.00 Free Tier (250 calls / 1.0M tokens/day) and push production quality to the highest safe $0 ceiling'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isFreeMaxOn
                ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400 hover:bg-cyan-500/20'
            }`}
          >
            {togglingMode === 'free' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className={`h-3.5 w-3.5 ${isFreeMaxOn ? 'text-emerald-300' : 'text-cyan-300'}`} />
            )}
            <span>{isFreeMaxOn ? 'Supercharged · $0 Max (ON)' : 'Supercharge ($0 Max)'}</span>
          </button>

          <button
            type="button"
            disabled={disabled || togglingMode !== null}
            onClick={() => void handleToggleMaxWallet()}
            title={
              isWalletMaxOn
                ? 'Click to turn off Max Wallet and restore $0.00 Free Tier safety lock'
                : 'Unlock Paid API Credits (500 calls / 5.0M tokens/day, $25+/mo ceiling) and crank quality to 100 (HER Golden Goose)'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isWalletMaxOn
                ? 'border-amber-400/80 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
                : 'border-amber-500/45 bg-amber-500/10 text-amber-200 hover:border-amber-400 hover:bg-amber-500/20'
            }`}
          >
            {togglingMode === 'wallet' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wallet className={`h-3.5 w-3.5 ${isWalletMaxOn ? 'text-amber-300' : 'text-amber-400'}`} />
            )}
            <span>{isWalletMaxOn ? 'Max Wallet · Paid (ON)' : 'Max Wallet (Paid)'}</span>
          </button>

          <button
            type="button"
            disabled={disabled || togglingMode !== null}
            onClick={() => void handleTogglePaidFallback()}
            title={
              isPaidFallbackOn
                ? 'Paid Fallback is ON: always tries $0 Free Tier (Flash Lite) first, then automatically fails over to paid Hydrogen / Neon tokens only if Free Tier hits 503 busy or 429 quota'
                : 'Paid Fallback is OFF: strict $0 Free Tier only (pauses if Flash Lite is busy or out of quota)'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isPaidFallbackOn
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-slate-700 bg-[#111827] text-slate-400 hover:border-slate-500 hover:text-slate-200'
            }`}
          >
            {togglingMode === 'fallback' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className={`h-3.5 w-3.5 ${isPaidFallbackOn ? 'text-emerald-300' : 'text-slate-500'}`} />
            )}
            <span>{isPaidFallbackOn ? 'Paid Fallback: ON' : 'Paid Fallback: OFF'}</span>
          </button>
        </div>
      </div>

      {/* Continuous Quality Slider: "Make a Turd" (0) <-> "HER Golden Goose" (100) */}
      <div className="space-y-2 pt-0.5">
        <div className="flex items-center justify-between gap-3 text-[11px] font-semibold">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              handleSliderInput(0);
              handleSliderCommit(0);
            }}
            className={`transition-colors disabled:opacity-50 ${
              isTurdZone ? 'text-orange-400' : 'text-slate-400 hover:text-orange-300'
            }`}
          >
            0 · Make a Turd
          </button>
          <span className="hidden sm:inline font-mono text-[10px] text-slate-500">
            Slide to tune token spend, critic strictness &amp; rewrite craft
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              handleSliderInput(100);
              handleSliderCommit(100);
            }}
            className={`transition-colors disabled:opacity-50 ${
              isGoldenGooseZone
                ? isPaidWallet
                  ? 'text-amber-300'
                  : 'text-cyan-300'
                : 'text-slate-400 hover:text-amber-300'
            }`}
          >
            100 · HER Golden Goose
          </button>
        </div>

        <div className="relative flex items-center py-1">
          <div
            className="pointer-events-none absolute inset-x-0 h-2 rounded-full opacity-80"
            style={{ background: trackGradient }}
          />
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={clampedDial}
            disabled={disabled}
            aria-label="Production quality scale from Make a Turd to HER Golden Goose"
            onChange={(e) => handleSliderInput(Number(e.target.value))}
            onMouseUp={(e) => handleSliderCommit(Number((e.target as HTMLInputElement).value))}
            onTouchEnd={(e) => handleSliderCommit(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => handleSliderCommit(Number((e.target as HTMLInputElement).value))}
            className="relative z-10 h-2 w-full cursor-pointer appearance-none rounded-full bg-transparent accent-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* 5 Clickable Milestone Detents */}
        <div className="grid grid-cols-5 gap-1.5">
          {PRODUCTION_DIAL_STOPS.map((preset) => {
            const active = stop.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  handleSliderInput(preset.value);
                  handleSliderCommit(preset.value);
                }}
                className={`rounded border px-2 py-1 text-center text-[11px] font-medium transition-colors disabled:opacity-50 truncate ${
                  active
                    ? preset.id === 'golden_goose'
                      ? isPaidWallet
                        ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                        : 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                      : preset.id === 'turd'
                        ? 'border-orange-500/60 bg-orange-500/15 text-orange-200'
                        : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-800 bg-[#111827]/70 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Model Routing, Critic Gate & Cost Telemetry Strip (clean unboxed metadata) */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span>
            Routing:{' '}
            <span className="text-slate-200">
              {isPaidWallet
                ? stop.paidModelNote
                : isPaidFallbackOn
                  ? `${stop.freeModelNote} + Paid Failover`
                  : stop.freeModelNote}
            </span>
          </span>
          <span aria-hidden="true" className="text-slate-700">
            ·
          </span>
          <span>
            Critic Gate:{' '}
            <span className="text-slate-200">
              {stop.skipRewriteLoop ? 'Pass 1 Fast' : `>= ${stop.criticBar}/10`}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span>
            Est. <span className="text-slate-200">~{formatCompactTokens(metrics.tokens)} tok</span> ·{' '}
            <span className="text-slate-200">~{metrics.calls} calls</span>
          </span>
          <span aria-hidden="true" className="text-slate-700">
            ·
          </span>
          <span
            className={`font-semibold ${
              isPaidWallet ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {metrics.costDisplay}
          </span>
        </div>
      </div>
    </div>
  );
};
