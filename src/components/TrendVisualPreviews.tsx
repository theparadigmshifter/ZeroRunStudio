import React, { useMemo, useState } from 'react';
import { Eye, Image, Send, Sparkles } from 'lucide-react';
import type { EngineId, TrendCandidate } from '../types.ts';
import { FieldIdeaButton } from './FieldIdeaButton.tsx';

export interface EngineDispatchMeta {
  id: EngineId;
  buttonLabel: string;
  shortLabel: string;
  costLine: string;
  paidNote: string;
}

export const ENGINE_DISPATCH_BUTTONS: EngineDispatchMeta[] = [
  {
    id: 'satire-commentary',
    buttonLabel: 'Engine 1 (Satire)',
    shortLabel: '01 · Satire',
    costLine: '$0.00 Free',
    paidNote: '~$0.01 studio VO opt.',
  },
  {
    id: 'vintage-comic',
    buttonLabel: 'Engine 2',
    shortLabel: '02 · Comic',
    costLine: '$0.00 Free',
    paidNote: '6 SVG panels',
  },
  {
    id: 'trend-jacking',
    buttonLabel: 'Engine 3',
    shortLabel: '03 · Trend',
    costLine: '$0.00 Free',
    paidNote: 'X & Threads copy',
  },
  {
    id: 'seo-directory',
    buttonLabel: 'Engine 4',
    shortLabel: '04 · SEO',
    costLine: '$0.00 Free',
    paidNote: 'Astro .md matrix',
  },
];

type TopicVisualTheme = {
  tag: string;
  accent: string;
  secondary: string;
  bgStart: string;
  bgEnd: string;
  kind: 'hardware' | 'security' | 'corporate' | 'science' | 'gaming' | 'history';
};

function classifyTopicTheme(title: string, community: string): TopicVisualTheme {
  const text = `${title} ${community}`.toLowerCase();
  if (/\b(gpu|nvidia|rtx|chip|cpu|silicon|llm|ai|mac|hardware|vram|server|cloud)\b/.test(text)) {
    return {
      tag: 'SILICON',
      accent: '#00F0B5',
      secondary: '#38BDF8',
      bgStart: '#06111A',
      bgEnd: '#0E1F2F',
      kind: 'hardware',
    };
  }
  if (/\b(linux|kernel|tcp|hack|security|cve|port|ssh|rust|git|bug|exploit|zero-day)\b/.test(text)) {
    return {
      tag: 'KERNEL',
      accent: '#FF2A5F',
      secondary: '#F59E0B',
      bgStart: '#130710',
      bgEnd: '#1E1020',
      kind: 'security',
    };
  }
  if (/\b(ceo|outage|layoff|billion|startup|saas|stock|bank|allstate|amazon|meta|google|microsoft)\b/.test(text)) {
    return {
      tag: 'CORP',
      accent: '#F59E0B',
      secondary: '#FF2A5F',
      bgStart: '#120D08',
      bgEnd: '#1E1710',
      kind: 'corporate',
    };
  }
  if (/\b(math|physics|quantum|space|nasa|biology|evolution|science|paper|theorem|research)\b/.test(text)) {
    return {
      tag: 'SCIENCE',
      accent: '#38BDF8',
      secondary: '#A855F7',
      bgStart: '#060B1A',
      bgEnd: '#121530',
      kind: 'science',
    };
  }
  if (/\b(gta|game|gaming|steam|console|xbox|playstation|nintendo|fps|mod|patch)\b/.test(text)) {
    return {
      tag: 'GAMING',
      accent: '#FF2A5F',
      secondary: '#00F0B5',
      bgStart: '#100816',
      bgEnd: '#1C112B',
      kind: 'gaming',
    };
  }
  return {
    tag: 'DISPATCH',
    accent: '#E11D48',
    secondary: '#FBBF24',
    bgStart: '#0C0C12',
    bgEnd: '#1A1822',
    kind: 'history',
  };
}

function getDomainLabel(url: string, community: string): string {
  try {
    if (url && /^https?:\/\//.test(url)) {
      return new URL(url).hostname.replace(/^www\./, '').slice(0, 16).toUpperCase();
    }
  } catch {
    // fallback
  }
  return community.slice(0, 14).toUpperCase();
}

export const FeedPreviewThumb: React.FC<{
  item: TrendCandidate;
}> = ({ item }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const theme = useMemo(
    () => classifyTopicTheme(item.title, item.community),
    [item.title, item.community]
  );
  const domain = useMemo(() => getDomainLabel(item.url, item.community), [item.url, item.community]);

  if (item.thumbnailUrl && !imgFailed) {
    return (
      <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md border border-slate-700/80 bg-[#070B13] sm:h-[70px] sm:w-28">
        <img
          src={item.thumbnailUrl}
          alt={item.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
        <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
          {theme.tag}
        </span>
      </div>
    );
  }

  return (
    <div
      className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md border border-slate-700/80 sm:h-[70px] sm:w-28"
      title={`Editorial visual preview · ${theme.tag}`}
    >
      <svg
        viewBox="0 0 112 70"
        className="h-full w-full"
        role="img"
        aria-label={`${theme.tag} preview`}
      >
        <defs>
          <linearGradient id={`bg-${item.topicHash}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.bgStart} />
            <stop offset="100%" stopColor={theme.bgEnd} />
          </linearGradient>
        </defs>
        <rect width="112" height="70" fill={`url(#bg-${item.topicHash})`} />

        {/* Brutalist architectural grid */}
        <path
          d="M0 18 H112 M0 36 H112 M0 54 H112 M28 0 V70 M56 0 V70 M84 0 V70"
          stroke={theme.secondary}
          strokeOpacity="0.12"
          strokeWidth="0.7"
        />

        {/* Topic-specific vector motif */}
        {theme.kind === 'hardware' && (
          <g transform="translate(64, 14)">
            <rect
              x="4"
              y="4"
              width="28"
              height="28"
              rx="3"
              fill="#070B13"
              stroke={theme.accent}
              strokeWidth="1.5"
            />
            <rect x="11" y="11" width="14" height="14" fill={theme.accent} fillOpacity="0.3" />
            <path
              d="M10 0 V4 M18 0 V4 M26 0 V4 M10 32 V36 M18 32 V36 M26 32 V36 M0 10 H4 M0 18 H4 M0 26 H4 M32 10 H36 M32 18 H36 M32 26 H36"
              stroke={theme.secondary}
              strokeWidth="1.3"
            />
          </g>
        )}

        {theme.kind === 'security' && (
          <g transform="translate(62, 10)">
            <polygon
              points="20,2 38,10 38,26 20,40 2,26 2,10"
              fill="#070B13"
              stroke={theme.accent}
              strokeWidth="1.6"
            />
            <path d="M12 20 L18 26 L30 14" stroke={theme.secondary} strokeWidth="2" fill="none" />
          </g>
        )}

        {theme.kind === 'corporate' && (
          <g transform="translate(62, 12)">
            <rect x="2" y="20" width="8" height="22" fill={theme.secondary} fillOpacity="0.35" />
            <rect x="14" y="10" width="8" height="32" fill={theme.accent} fillOpacity="0.45" />
            <rect x="26" y="4" width="10" height="38" fill={theme.accent} fillOpacity="0.8" />
            <path d="M0 32 L14 22 L24 26 L38 8" stroke="#F8FAFC" strokeWidth="1.5" fill="none" />
          </g>
        )}

        {theme.kind === 'science' && (
          <g transform="translate(80, 32)">
            <ellipse
              rx="22"
              ry="9"
              fill="none"
              stroke={theme.accent}
              strokeWidth="1.2"
              transform="rotate(-28)"
            />
            <ellipse
              rx="22"
              ry="9"
              fill="none"
              stroke={theme.secondary}
              strokeWidth="1.2"
              transform="rotate(28)"
            />
            <circle r="4" fill={theme.accent} />
          </g>
        )}

        {theme.kind === 'gaming' && (
          <g transform="translate(62, 16)">
            <rect
              x="2"
              y="6"
              width="36"
              height="22"
              rx="9"
              fill="#070B13"
              stroke={theme.accent}
              strokeWidth="1.6"
            />
            <path d="M11 17 H17 M14 14 V20" stroke={theme.secondary} strokeWidth="1.8" />
            <circle cx="28" cy="15" r="2" fill={theme.accent} />
            <circle cx="32" cy="19" r="2" fill={theme.secondary} />
          </g>
        )}

        {theme.kind === 'history' && (
          <g transform="translate(62, 10)">
            <path
              d="M6 0 L38 0 L24 44 L0 44 Z"
              fill={theme.accent}
              fillOpacity="0.22"
              stroke={theme.accent}
              strokeWidth="1.2"
            />
            <circle cx="22" cy="20" r="9" fill="none" stroke={theme.secondary} strokeWidth="1.4" />
            <path d="M22 14 V20 L26 23" stroke="#F8FAFC" strokeWidth="1.4" fill="none" />
          </g>
        )}

        {/* Corner framing accent */}
        <path
          d="M5 13 V5 H13 M107 57 V65 H99"
          stroke={theme.accent}
          strokeWidth="1.5"
          fill="none"
        />

        {/* Crisp Editorial Label */}
        <rect x="6" y="7" width="44" height="13" rx="2" fill={theme.accent} fillOpacity="0.2" />
        <text
          x="10"
          y="16"
          fill={theme.accent}
          fontSize="7.5"
          fontWeight="700"
          fontFamily="monospace"
        >
          {theme.tag}
        </text>
        <text
          x="7"
          y="59"
          fill="#CBD5E1"
          fontSize="7"
          fontWeight="600"
          fontFamily="monospace"
          opacity="0.88"
        >
          {domain.slice(0, 13)}
        </text>
      </svg>
    </div>
  );
};

export const EngineImageIdeasDrawer: React.FC<{
  item: TrendCandidate;
  onDispatchToEngine: (engineId: EngineId, topic: TrendCandidate) => void;
}> = ({ item, onDispatchToEngine }) => {
  const [customConcept, setCustomConcept] = useState<string>('');
  const theme = useMemo(
    () => classifyTopicTheme(item.title, item.community),
    [item.title, item.community]
  );

  const shortTitle = item.title.length > 44 ? `${item.title.slice(0, 44)}…` : item.title;
  const punchWords = item.title
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 3)
    .join(' ')
    .toUpperCase() || 'BREAKING SIGNAL';

  const engineCards: Array<{
    engineId: EngineId;
    title: string;
    format: string;
    pillar: string;
    costBreakdown: string;
    artPrompt: string;
    renderMockup: () => React.ReactNode;
  }> = [
    {
      engineId: 'satire-commentary',
      title: '01 · Satire Short Cover',
      format: '9:16 Vertical · Anime Noir',
      pillar: 'Akira Rain × Brutalist HUD',
      costBreakdown: '$0.00 Canvas · ~$0.01 VO · ~$0.04 paid img opt.',
      artPrompt: `Low-angle neo-noir skyline in diagonal rain, brutalist focal callout "${punchWords}", crimson/cyan rim light on dark obsidian.`,
      renderMockup: () => (
        <div className="relative flex h-28 flex-col justify-between overflow-hidden rounded border border-rose-500/40 bg-gradient-to-br from-[#070811] via-[#151226] to-[#060911] p-2.5">
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'repeating-linear-gradient(-25deg, #38BDF8 0px, #38BDF8 1px, transparent 1px, transparent 10px)',
            }}
          />
          <div className="relative z-10 flex items-center justify-between font-mono text-[9px] text-sky-300">
            <span>9:16 · ANIME NOIR</span>
            <span className="text-rose-400">24FPS</span>
          </div>
          <div className="relative z-10 border-y border-rose-500/50 py-1 text-center font-mono text-[10px] font-bold tracking-wider text-rose-400">
            {punchWords}
          </div>
          <p className="relative z-10 line-clamp-2 text-[10px] font-bold leading-tight text-slate-100">
            {shortTitle}
          </p>
        </div>
      ),
    },
    {
      engineId: 'vintage-comic',
      title: '02 · Graphic Novel Panel',
      format: '6-Panel Storyboard · Noir Manga',
      pillar: 'Dark Noir Halftone Slash',
      costBreakdown: '$0.00 SVG Panels · ~$0.04/panel paid opt.',
      artPrompt: `High-contrast graphic novel panel with diagonal scarlet slash, halftone dot shadows, and bold narrator caption box.`,
      renderMockup: () => (
        <div className="relative flex h-28 flex-col justify-between overflow-hidden rounded border border-amber-500/45 bg-[#09090D] p-2.5">
          <div
            className="pointer-events-none absolute -right-4 -top-4 h-24 w-24 rotate-12 bg-rose-600/25"
          />
          <div className="relative z-10 flex items-center justify-between font-mono text-[9px]">
            <span className="font-bold text-rose-400">PANEL 01 / 06</span>
            <span className="text-amber-300">HALFTONE</span>
          </div>
          <div className="relative z-10 rounded-sm bg-amber-400/15 border border-amber-400/40 px-1.5 py-1 text-[9px] font-semibold text-amber-200 line-clamp-2">
            "{shortTitle}"
          </div>
          <div className="relative z-10 flex items-center justify-between font-mono text-[9px] text-slate-400">
            <span>KEN BURNS PUSH</span>
            <span className="text-slate-200">NOIR INK</span>
          </div>
        </div>
      ),
    },
    {
      engineId: 'trend-jacking',
      title: '03 · Brutalist Quote Card',
      format: 'X / Threads Visual Reply',
      pillar: 'Cyberpunk Swiss Grid',
      costBreakdown: '$0.00 Free · Instant Text/Card',
      artPrompt: `Monolithic black Swiss-grid quote card with crisp emerald telemetry accent and sub-230 char punchline.`,
      renderMockup: () => (
        <div className="relative flex h-28 flex-col justify-between overflow-hidden rounded border border-emerald-500/40 bg-[#050A0E] p-2.5">
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'linear-gradient(#00F0B533 1px, transparent 1px), linear-gradient(90deg, #00F0B533 1px, transparent 1px)',
              backgroundSize: '14px 14px',
            }}
          />
          <div className="relative z-10 flex items-center justify-between font-mono text-[9px] text-emerald-400">
            <span>@ZERORUN · X/THREADS</span>
            <span>&lt;230c</span>
          </div>
          <p className="relative z-10 line-clamp-2 border-l-2 border-emerald-400 pl-2 text-[10px] font-semibold leading-snug text-slate-100">
            {shortTitle}
          </p>
          <span className="relative z-10 font-mono text-[9px] text-slate-400">
            + Subtle Beehiiv Reply Hook
          </span>
        </div>
      ),
    },
    {
      engineId: 'seo-directory',
      title: '04 · Futurist Matrix Hero',
      format: '16:9 Blog / Comparison Banner',
      pillar: 'Sci-Fi Futurist Spec HUD',
      costBreakdown: '$0.00 Free · Astro/Hugo .md',
      artPrompt: `Clean dark editorial comparison banner with glowing cyan spec telemetry bars, top-pick verdict badge, and buyer FAQ schema.`,
      renderMockup: () => (
        <div className="relative flex h-28 flex-col justify-between overflow-hidden rounded border border-sky-500/40 bg-gradient-to-br from-[#040916] to-[#0D1A30] p-2.5">
          <div className="flex items-center justify-between font-mono text-[9px] text-sky-300">
            <span>BUYER MATRIX · 2026</span>
            <span className="text-emerald-400">9.4/10</span>
          </div>
          <p className="line-clamp-2 text-[10px] font-bold leading-tight text-slate-100">
            {shortTitle}
          </p>
          <div className="space-y-1">
            <div className="h-1.5 w-5/6 rounded-sm bg-sky-400/70" />
            <div className="h-1.5 w-3/5 rounded-sm bg-purple-400/60" />
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="border-t border-slate-800/80 bg-[#070B13] px-4 py-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Image className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="font-semibold text-slate-100">
            Per-Engine Image Ideas & Art Direction Preview
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            · Theme: {theme.tag}
          </span>
        </div>

        <FieldIdeaButton
          fieldType="reference_brief"
          label="Generate Custom Image Ideas"
          currentValue={customConcept}
          context={`Thread Title: ${item.title}\nCommunity: ${item.community}\nSnippet: ${item.snippet}\nGenerate concrete thumbnail and visual key-frame image prompts across anime noir, cyberpunk brutalist, and dark noir manga styles.`}
          onApply={(text) => setCustomConcept(text)}
        />
      </div>

      {customConcept && (
        <div className="rounded-md border border-emerald-500/35 bg-[#111827] px-3 py-2 text-xs text-slate-200 flex items-start gap-2">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase text-emerald-400">
              Custom Visual Concept Applied
            </span>
            <p className="mt-0.5 leading-relaxed">{customConcept}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {engineCards.map((card) => (
          <div
            key={card.engineId}
            className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#111827] p-3 space-y-2.5"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">{card.title}</span>
                <span className="font-mono text-[10px] text-slate-400 truncate">{card.pillar}</span>
              </div>
              {card.renderMockup()}
              <p className="text-[11px] leading-relaxed text-slate-400">{card.artPrompt}</p>
            </div>

            <div className="space-y-2 border-t border-slate-800/80 pt-2">
              <p className="font-mono text-[10px] text-emerald-400 tabular-nums">
                {card.costBreakdown}
              </p>
              <button
                type="button"
                onClick={() =>
                  onDispatchToEngine(card.engineId, {
                    ...item,
                    snippet: customConcept
                      ? `${item.snippet}\nVisual Concept: ${customConcept}`
                      : item.snippet,
                  })
                }
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap"
              >
                <Send className="h-3 w-3" />
                <span>Send to {card.title.split('·')[0].trim()} Studio</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const ImageIdeasToggleButton: React.FC<{
  open: boolean;
  onToggle: () => void;
}> = ({ open, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    className={`inline-flex w-full items-center justify-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
      open
        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
        : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300'
    }`}
  >
    <Eye className="h-3 w-3" />
    <span>{open ? 'Hide Ideas' : 'Image Ideas'}</span>
  </button>
);
