import React from 'react';
import type { InspirationVisualPreviewSpec } from '../lib/referenceChainStore.ts';

interface InspirationPackPreviewProps {
  visual: InspirationVisualPreviewSpec;
  compact?: boolean;
  className?: string;
}

/**
 * Bespoke procedural SVG mini-poster renderer for Starter Inspiration Packs,
 * Chaos Mashups, and live Gemini AI-Suggested packs. Zero broken image URLs,
 * instant $0.00 preview fidelity with palette swatches, motif art, and typography.
 */
export const InspirationPackPreview: React.FC<InspirationPackPreviewProps> = ({
  visual,
  compact = false,
  className = '',
}) => {
  const [bg, surface, primary, accent, ink] = visual.palette;
  const uid = React.useId().replace(/:/g, '');

  const renderMotifArtwork = () => {
    switch (visual.motif) {
      case 'neo-tokyo-rain':
        return (
          <>
            <defs>
              <linearGradient id={`nt-sky-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={bg} />
                <stop offset="100%" stopColor={surface} />
              </linearGradient>
              <radialGradient id={`nt-glow-${uid}`} cx="72%" cy="42%" r="55%">
                <stop offset="0%" stopColor={primary} stopOpacity="0.48" />
                <stop offset="100%" stopColor={bg} stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="320" height="140" fill={`url(#nt-sky-${uid})`} />
            <rect width="320" height="140" fill={`url(#nt-glow-${uid})`} />
            {/* Neo-Tokyo monolithic towers */}
            <rect x="16" y="46" width="26" height="94" fill="#0B1120" stroke={accent} strokeOpacity="0.22" />
            <rect x="46" y="28" width="32" height="112" fill="#0E1528" />
            <rect x="84" y="56" width="24" height="84" fill="#0A101E" />
            <rect x="206" y="22" width="38" height="118" fill="#0E162B" />
            <rect x="252" y="38" width="44" height="102" fill="#0B1222" />
            {/* Neon light trails (Akira bike streak) */}
            <path d="M 0 112 Q 120 96 320 104" stroke={primary} strokeWidth="3" fill="none" opacity="0.92" />
            <path d="M 0 118 Q 130 104 320 111" stroke={primary} strokeWidth="1.2" fill="none" opacity="0.55" />
            <path d="M 0 124 Q 145 113 320 119" stroke={accent} strokeWidth="1.6" fill="none" opacity="0.72" />
            {/* Slanted rain streaks */}
            <g stroke={ink} strokeOpacity="0.22" strokeWidth="0.9">
              <line x1="28" y1="6" x2="18" y2="38" />
              <line x1="78" y1="14" x2="66" y2="52" />
              <line x1="144" y1="4" x2="132" y2="44" />
              <line x1="196" y1="12" x2="184" y2="48" />
              <line x1="264" y1="8" x2="252" y2="46" />
              <line x1="302" y1="22" x2="290" y2="62" />
            </g>
            {/* Glowing vertical kanji-style accent strip */}
            <rect x="218" y="34" width="6" height="44" rx="1" fill={primary} opacity="0.88" />
            <rect x="262" y="48" width="22" height="4" fill={accent} opacity="0.85" />
            <rect x="262" y="56" width="14" height="3" fill={ink} opacity="0.35" />
          </>
        );

      case 'noir-manga-halftone':
        return (
          <>
            <defs>
              <pattern id={`ht-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1.15" fill={ink} fillOpacity="0.16" />
              </pattern>
            </defs>
            <rect width="320" height="140" fill={bg} />
            <rect width="320" height="140" fill={`url(#ht-${uid})`} />
            {/* Dramatic Seinen manga ink panels */}
            <polygon points="0,0 185,0 135,140 0,140" fill={surface} />
            <polygon points="185,0 320,0 320,140 135,140" fill="#12100E" />
            {/* Bold ink diagonal gutter slash */}
            <line x1="186" y1="-4" x2="134" y2="144" stroke={ink} strokeWidth="5" />
            <line x1="186" y1="-4" x2="134" y2="144" stroke={primary} strokeWidth="1.6" />
            {/* Action speed lines bursting from right */}
            <g stroke={primary} strokeOpacity="0.55" strokeWidth="1.2">
              <line x1="320" y1="14" x2="210" y2="44" />
              <line x1="320" y1="42" x2="192" y2="62" />
              <line x1="320" y1="76" x2="178" y2="80" />
              <line x1="320" y1="108" x2="200" y2="96" />
            </g>
            {/* Tungsten spotlight moon */}
            <circle cx="256" cy="54" r="24" fill={primary} opacity="0.9" />
            <circle cx="264" cy="49" r="18" fill={bg} opacity="0.85" />
            {/* Frame border */}
            <rect x="8" y="8" width="304" height="124" fill="none" stroke={ink} strokeOpacity="0.35" strokeWidth="1.2" />
          </>
        );

      case 'brutalist-hud':
        return (
          <>
            <defs>
              <pattern id={`grid-${uid}`} width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke={primary} strokeOpacity="0.16" strokeWidth="0.7" />
              </pattern>
            </defs>
            <rect width="320" height="140" fill={bg} />
            <rect width="320" height="140" fill={`url(#grid-${uid})`} />
            {/* Monolithic Swiss blocks */}
            <rect x="16" y="18" width="128" height="4" fill={primary} />
            <rect x="16" y="26" width="76" height="2" fill={accent} opacity="0.85" />
            {/* Telemetry crosshair */}
            <circle cx="242" cy="68" r="34" fill="none" stroke={primary} strokeOpacity="0.65" strokeWidth="1.2" strokeDasharray="6 4" />
            <circle cx="242" cy="68" r="18" fill="none" stroke={accent} strokeOpacity="0.8" strokeWidth="1" />
            <line x1="242" y1="24" x2="242" y2="112" stroke={primary} strokeOpacity="0.45" strokeWidth="1" />
            <line x1="198" y1="68" x2="286" y2="68" stroke={primary} strokeOpacity="0.45" strokeWidth="1" />
            <circle cx="242" cy="68" r="3.5" fill={accent} />
            {/* Corner HUD brackets */}
            <path d="M 10 22 L 10 10 L 22 10" fill="none" stroke={ink} strokeOpacity="0.55" strokeWidth="1.4" />
            <path d="M 298 10 L 310 10 L 310 22" fill="none" stroke={ink} strokeOpacity="0.55" strokeWidth="1.4" />
            <path d="M 10 118 L 10 130 L 22 130" fill="none" stroke={ink} strokeOpacity="0.55" strokeWidth="1.4" />
            <path d="M 298 130 L 310 130 L 310 118" fill="none" stroke={ink} strokeOpacity="0.55" strokeWidth="1.4" />
            {/* Mini bar chart telemetry */}
            <rect x="20" y="96" width="8" height="22" fill={primary} opacity="0.4" />
            <rect x="32" y="88" width="8" height="30" fill={primary} opacity="0.65" />
            <rect x="44" y="76" width="8" height="42" fill={accent} opacity="0.9" />
            <rect x="56" y="92" width="8" height="26" fill={primary} opacity="0.5" />
          </>
        );

      case 'vhs-analog-glitch':
        return (
          <>
            <defs>
              <pattern id={`scan-${uid}`} width="4" height="4" patternUnits="userSpaceOnUse">
                <rect width="4" height="1.5" fill="#000000" fillOpacity="0.42" />
              </pattern>
            </defs>
            <rect width="320" height="140" fill={bg} />
            {/* SMPTE-inspired glitch color bars */}
            <rect x="0" y="0" width="320" height="10" fill={surface} />
            <rect x="220" y="16" width="18" height="86" fill={primary} opacity="0.35" />
            <rect x="242" y="24" width="18" height="78" fill={accent} opacity="0.32" />
            <rect x="264" y="34" width="18" height="68" fill="#F43F5E" opacity="0.28" />
            <rect x="286" y="42" width="18" height="60" fill={ink} opacity="0.16" />
            {/* Horizontal VHS tracking tear */}
            <rect x="0" y="54" width="320" height="5" fill={accent} opacity="0.22" />
            <rect x="34" y="56" width="140" height="2" fill={primary} opacity="0.78" />
            <rect x="190" y="96" width="110" height="3" fill={ink} opacity="0.32" />
            {/* Chromatic split rec dot */}
            <circle cx="24" cy="24" r="4.5" fill="#EF4444" />
            <circle cx="26" cy="24" r="4.5" fill={accent} opacity="0.35" />
            <rect width="320" height="140" fill={`url(#scan-${uid})`} />
          </>
        );

      case 'symmetry-diorama':
        return (
          <>
            <rect width="320" height="140" fill={bg} />
            {/* Perfectly symmetrical Wes Anderson architectural arches */}
            <rect x="14" y="12" width="292" height="116" rx="4" fill={surface} stroke={primary} strokeOpacity="0.45" strokeWidth="1.4" />
            <rect x="38" y="22" width="244" height="96" rx="2" fill="none" stroke={accent} strokeOpacity="0.4" strokeWidth="1" />
            <path d="M 110 118 L 110 56 A 50 42 0 0 1 210 56 L 210 118 Z" fill={primary} fillOpacity="0.16" stroke={primary} strokeOpacity="0.6" strokeWidth="1.4" />
            <circle cx="160" cy="48" r="14" fill={accent} opacity="0.88" />
            <circle cx="72" cy="68" r="9" fill={primary} opacity="0.4" />
            <circle cx="248" cy="68" r="9" fill={primary} opacity="0.4" />
            {/* Center symmetry guideline */}
            <line x1="160" y1="12" x2="160" y2="128" stroke={ink} strokeOpacity="0.18" strokeDasharray="3 3" />
          </>
        );

      case 'arcade-crt-vector':
        return (
          <>
            <defs>
              <linearGradient id={`arc-sun-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primary} />
                <stop offset="100%" stopColor={accent} />
              </linearGradient>
            </defs>
            <rect width="320" height="140" fill={bg} />
            {/* Retro horizon sun */}
            <circle cx="235" cy="64" r="34" fill={`url(#arc-sun-${uid})`} opacity="0.9" />
            <rect x="195" y="64" width="80" height="4" fill={bg} />
            <rect x="195" y="73" width="80" height="4.5" fill={bg} />
            <rect x="195" y="83" width="80" height="5" fill={bg} />
            {/* Perspective laser floor */}
            <line x1="0" y1="88" x2="320" y2="88" stroke={accent} strokeWidth="1.6" />
            <line x1="0" y1="100" x2="320" y2="100" stroke={accent} strokeOpacity="0.65" strokeWidth="1" />
            <line x1="0" y1="115" x2="320" y2="115" stroke={accent} strokeOpacity="0.45" strokeWidth="1" />
            <line x1="0" y1="132" x2="320" y2="132" stroke={accent} strokeOpacity="0.3" strokeWidth="1" />
            <g stroke={primary} strokeOpacity="0.5" strokeWidth="1">
              <line x1="160" y1="88" x2="20" y2="140" />
              <line x1="160" y1="88" x2="95" y2="140" />
              <line x1="160" y1="88" x2="160" y2="140" />
              <line x1="160" y1="88" x2="225" y2="140" />
              <line x1="160" y1="88" x2="300" y2="140" />
            </g>
          </>
        );

      case 'solarpunk-blueprint':
        return (
          <>
            <defs>
              <pattern id={`bp-${uid}`} width="16" height="16" patternUnits="userSpaceOnUse">
                <path d="M 16 0 L 0 0 0 16" fill="none" stroke={primary} strokeOpacity="0.18" strokeWidth="0.6" />
              </pattern>
            </defs>
            <rect width="320" height="140" fill={bg} />
            <rect width="320" height="140" fill={`url(#bp-${uid})`} />
            {/* Golden astrolabe / organic turbine arcs */}
            <circle cx="242" cy="72" r="42" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1.2" />
            <circle cx="242" cy="72" r="28" fill="none" stroke={primary} strokeOpacity="0.7" strokeWidth="1.2" strokeDasharray="4 3" />
            <path d="M 242 30 Q 268 72 242 114 Q 216 72 242 30 Z" fill={primary} fillOpacity="0.16" stroke={primary} strokeOpacity="0.7" />
            <circle cx="242" cy="72" r="5" fill={accent} />
            {/* Drafting callout line */}
            <path d="M 200 72 L 154 72 L 138 52 L 36 52" fill="none" stroke={accent} strokeOpacity="0.65" strokeWidth="1" />
            <circle cx="36" cy="52" r="2.5" fill={accent} />
          </>
        );

      case 'dossier-corkboard':
      default:
        return (
          <>
            <rect width="320" height="140" fill={bg} />
            {/* Archival manila card rotated subtly */}
            <g transform="rotate(-3 230 70)">
              <rect x="176" y="18" width="124" height="96" rx="2" fill={accent} fillOpacity="0.18" stroke={accent} strokeOpacity="0.45" />
              <rect x="188" y="34" width="66" height="6" fill={ink} fillOpacity="0.55" />
              <rect x="188" y="48" width="96" height="8" fill="#09090B" />
              <rect x="188" y="64" width="84" height="4" fill={ink} fillOpacity="0.35" />
              <rect x="188" y="74" width="54" height="7" fill="#09090B" />
            </g>
            {/* Red evidence string connecting pins */}
            <line x1="48" y1="36" x2="184" y2="28" stroke={primary} strokeWidth="1.4" opacity="0.85" />
            <line x1="184" y1="28" x2="278" y2="96" stroke={primary} strokeWidth="1.2" opacity="0.72" />
            <circle cx="48" cy="36" r="4" fill={primary} />
            <circle cx="184" cy="28" r="3.5" fill={primary} />
            <circle cx="278" cy="96" r="3.5" fill={primary} />
            {/* Stamp rectangle */}
            <g transform="rotate(-8 92 98)">
              <rect x="44" y="84" width="92" height="22" rx="2" fill="none" stroke={primary} strokeWidth="1.6" opacity="0.85" />
            </g>
          </>
        );
    }
  };

  return (
    <div
      className={`relative overflow-hidden rounded-md border border-slate-800/90 select-none ${
        compact ? 'h-20' : 'h-28'
      } ${className}`}
      style={{ backgroundColor: bg }}
    >
      <svg
        viewBox="0 0 320 140"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full block"
        aria-hidden="true"
      >
        {renderMotifArtwork()}
      </svg>

      {/* Top overlay: Camera Tag + Palette Swatches */}
      <div className="pointer-events-none absolute inset-x-2 top-1.5 flex items-center justify-between gap-2">
        <span
          className="rounded bg-black/65 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide backdrop-blur-[2px]"
          style={{ color: ink }}
        >
          {visual.cameraTag}
        </span>
        <span className="flex items-center gap-1 rounded bg-black/60 px-1.5 py-1 backdrop-blur-[2px]">
          {visual.palette.slice(2, 5).map((hex, i) => (
            <span
              key={`${hex}-${i}`}
              className="h-2 w-2 rounded-full border border-white/20"
              style={{ backgroundColor: hex }}
            />
          ))}
        </span>
      </div>

      {/* Bottom overlay: Specimen Title + Sample Hook line */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/65 to-transparent px-2.5 pb-2 pt-5">
        <p
          className="font-mono text-[10px] font-bold tracking-wider uppercase truncate"
          style={{ color: primary }}
        >
          {visual.typeSpecimen}
        </p>
        {!compact && (
          <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-200/90">
            “{visual.sampleHook}”
          </p>
        )}
      </div>
    </div>
  );
};
