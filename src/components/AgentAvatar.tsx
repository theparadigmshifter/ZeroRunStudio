import React from 'react';
import { AGENT_CREW_BY_ID, type AgentCrewId } from '../lib/agentCrew.ts';

interface AgentAvatarProps {
  agentId: AgentCrewId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AgentAvatarProps['size']>, string> = {
  xs: 'h-6 w-6',
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-14 w-14',
};

function renderCharacterSvg(agentId: AgentCrewId, accent: string, bg: string) {
  switch (agentId) {
    case 'reference-curator':
      // Nova: Oversized round art-director glasses, tilted beret, taped swatch card corner
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Floating mini swatch card */}
          <rect x="44" y="8" width="12" height="14" rx="2" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
          <rect x="46" y="10" width="8" height="4" rx="1" fill={accent} />
          <rect x="46" y="16" width="8" height="3" rx="1" fill="#38bdf8" />
          {/* Turtleneck + smock */}
          <path d="M12 64L19 46H45L52 64Z" fill="#1e1b4b" stroke={accent} strokeOpacity="0.4" strokeWidth="1.2" />
          {/* Face */}
          <circle cx="31" cy="33" r="12.5" fill="#f3d4bc" />
          {/* Asymmetrical artist beret */}
          <path d="M15 24C16 14 25 10 36 12C43 13 47 18 45 23C38 19 25 19 15 24Z" fill="#0f172a" stroke={accent} strokeWidth="1.3" />
          <line x1="29" y1="11" x2="31" y2="8" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
          {/* Oversized round art glasses */}
          <circle cx="25.5" cy="32" r="5.2" fill={accent} fillOpacity="0.16" stroke={accent} strokeWidth="1.7" />
          <circle cx="37.5" cy="32" r="5.2" fill={accent} fillOpacity="0.16" stroke={accent} strokeWidth="1.7" />
          <line x1="30.7" y1="32" x2="32.3" y2="32" stroke={accent} strokeWidth="1.6" />
          <circle cx="25.5" cy="32" r="1.7" fill="#0f172a" />
          <circle cx="37.5" cy="32" r="1.7" fill="#0f172a" />
          {/* Inspired smile */}
          <path d="M27 39.5Q31.5 43 36 39" fill="none" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'creative-director':
      // Kuro: Dark-noir anime bangs, cyber visor shades with emerald glint, high trench collar
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Rain diagonal streaks */}
          <path d="M10 8L6 18M56 10L52 22M16 46L12 56" stroke={accent} strokeOpacity="0.22" strokeWidth="1.5" strokeLinecap="round" />
          {/* High noir trench collar */}
          <path d="M12 64L18 44L32 50L46 44L52 64Z" fill="#1e293b" stroke="#334155" strokeWidth="1.5" />
          <path d="M24 47L32 54L40 47" fill="none" stroke={accent} strokeWidth="1.5" />
          {/* Face */}
          <path d="M20 26C20 18 25 14 32 14C39 14 44 18 44 26V34C44 41 38.5 46 32 46C25.5 46 20 41 20 34V26Z" fill="#e2e8f0" />
          {/* Sharp anime dark bangs */}
          <path d="M17 26C17 14 24 9 33 9C43 9 48 15 47 27L43 21L38 25L34 18L27 25L23 20L17 26Z" fill="#0f172a" />
          {/* Cyber visor sunglasses */}
          <path d="M19 26H45L43 33H34L32 30L30 33H21L19 26Z" fill="#020617" stroke={accent} strokeWidth="1.4" />
          <path d="M23 28.5H29M36 28.5H41" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
          {/* Confident smirk */}
          <path d="M28 39Q33 41 37 38" fill="none" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" />
          {/* Tiny viewfinder icon corner */}
          <rect x="46" y="45" width="10" height="8" rx="1.5" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
          <circle cx="51" cy="49" r="2" fill={accent} />
        </svg>
      );

    case 'pro-scriptwriter':
      // Margo: Cat-eye glasses, studio headphones, fountain pen behind ear, knowing smirk
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Headphones band */}
          <path d="M15 31C15 16 22 10 32 10C42 10 49 16 49 31" fill="none" stroke={accent} strokeWidth="3.2" strokeLinecap="round" />
          {/* Shoulders */}
          <path d="M14 64C15 51 22 46 32 46C42 46 49 51 50 64Z" fill="#1e293b" />
          {/* Hair back */}
          <circle cx="32" cy="27" r="15" fill="#1e1b4b" />
          {/* Face */}
          <ellipse cx="32" cy="31" rx="11.5" ry="13.5" fill="#fde6d2" />
          {/* Side-swept bangs */}
          <path d="M20 26C21 16 28 14 37 15C42 16 44 21 44 25C39 20 30 20 20 26Z" fill="#1e1b4b" />
          {/* Studio earcups */}
          <rect x="12" y="25" width="5.5" height="12" rx="2.5" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
          <rect x="46.5" y="25" width="5.5" height="12" rx="2.5" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
          {/* Cat-eye glasses */}
          <path d="M20 28L29 29L28 34H22L20 28ZM44 28L35 29L36 34H42L44 28Z" fill="#0f172a" fillOpacity="0.18" stroke={accent} strokeWidth="1.6" />
          <line x1="29" y1="30" x2="35" y2="30" stroke={accent} strokeWidth="1.5" />
          <circle cx="25" cy="31" r="1.4" fill="#0f172a" />
          <circle cx="39" cy="31" r="1.4" fill="#0f172a" />
          {/* Knowing smile */}
          <path d="M28 39Q32 42 37 38.5" fill="none" stroke="#9f1239" strokeWidth="1.8" strokeLinecap="round" />
          {/* Pen tucked diagonally */}
          <line x1="45" y1="15" x2="55" y2="9" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
          <circle cx="55" cy="9" r="1.5" fill={accent} />
        </svg>
      );

    case 'ruthless-critic':
      // Vex: Judging arched eyebrow, crimson monocle, scowl, giant red pen
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Turtleneck */}
          <path d="M13 64L19 46H45L51 64Z" fill="#0f172a" stroke="#334155" strokeWidth="1.3" />
          <rect x="25" y="43" width="14" height="7" rx="2" fill="#0f172a" />
          {/* Face */}
          <rect x="20" y="15" width="24" height="29" rx="10" fill="#e5d5c5" />
          {/* Slick widow's peak hair */}
          <path d="M19 24C19 14 25 10 32 10C39 10 45 14 45 24L41 18L32 21L23 18L19 24Z" fill="#18181b" />
          {/* Judging eyebrows (one raised, one furrowed) */}
          <path d="M22 25L29 27" stroke="#0f172a" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M35 25Q39 21 43 24" fill="none" stroke="#0f172a" strokeWidth="2.2" strokeLinecap="round" />
          {/* Eyes + crimson monocle */}
          <circle cx="26" cy="30" r="1.6" fill="#0f172a" />
          <circle cx="38.5" cy="30" r="5" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.8" />
          <circle cx="38.5" cy="30" r="1.6" fill="#0f172a" />
          <line x1="43.5" y1="32" x2="45" y2="45" stroke={accent} strokeWidth="1" strokeDasharray="2 1.5" />
          {/* Unimpressed frown */}
          <path d="M27 39Q32 36.5 37 39.5" fill="none" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" />
          {/* Giant red critic pen */}
          <line x1="49" y1="56" x2="57" y2="38" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M57 38L59 34L55 36Z" fill="#fecdd3" />
        </svg>
      );

    case 'angle-extractor':
      // Pip: Caffeinated wide eyes, beanie with radar antenna, glowing conspiracy thread
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Radar waves */}
          <path d="M44 10C48 11 51 14 52 18M46 6C52 8 56 12 57 18" fill="none" stroke={accent} strokeWidth="1.3" strokeOpacity="0.6" strokeLinecap="round" />
          {/* Hoodie */}
          <path d="M12 64C14 50 22 46 32 46C42 46 50 50 52 64Z" fill="#1e293b" />
          {/* Face */}
          <circle cx="32" cy="32" r="13" fill="#f1d3b3" />
          {/* Beanie + antenna */}
          <line x1="37" y1="14" x2="41" y2="7" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <circle cx="41" cy="7" r="2.2" fill={accent} />
          <path d="M18 25C18 15 24 11 32 11C40 11 46 15 46 25Z" fill="#334155" />
          <rect x="17" y="21" width="30" height="5" rx="2.5" fill={accent} />
          {/* Wide caffeinated glasses */}
          <circle cx="26" cy="31" r="5" fill="#fef3c7" stroke="#0f172a" strokeWidth="1.8" />
          <circle cx="38" cy="31" r="5" fill="#fef3c7" stroke="#0f172a" strokeWidth="1.8" />
          <line x1="31" y1="31" x2="33" y2="31" stroke="#0f172a" strokeWidth="1.8" />
          <circle cx="26.5" cy="31" r="2" fill="#0f172a" />
          <circle cx="38.5" cy="31" r="2" fill="#0f172a" />
          {/* Excited "eureka!" mouth */}
          <path d="M28 39Q32 43 36 39" fill="#7c2d12" stroke="#0f172a" strokeWidth="1.4" />
        </svg>
      );

    case 'deadpan-writer':
      // Bram: Half-closed unbothered eyes, messy dark hair, steaming coffee mug
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Sweater */}
          <path d="M12 64C14 51 21 47 32 47C43 47 50 51 52 64Z" fill="#2e1065" stroke={accent} strokeOpacity="0.4" strokeWidth="1.3" />
          {/* Face */}
          <rect x="20" y="16" width="24" height="29" rx="11" fill="#e2d9d0" />
          {/* Messy deadpan hair */}
          <path d="M18 25C18 13 25 10 33 10C41 10 46 15 46 25L42 20L36 23L31 19L24 23L18 25Z" fill="#0f172a" />
          {/* Half-lidded completely unbothered eyes */}
          <rect x="22" y="28" width="7" height="4" rx="1.5" fill="#ffffff" />
          <rect x="35" y="28" width="7" height="4" rx="1.5" fill="#ffffff" />
          <circle cx="25.5" cy="30.5" r="1.5" fill="#0f172a" />
          <circle cx="38.5" cy="30.5" r="1.5" fill="#0f172a" />
          <line x1="21" y1="28.2" x2="30" y2="28.2" stroke="#0f172a" strokeWidth="2.3" strokeLinecap="round" />
          <line x1="34" y1="28.2" x2="43" y2="28.2" stroke="#0f172a" strokeWidth="2.3" strokeLinecap="round" />
          {/* Deadpan flat line mouth */}
          <line x1="27" y1="39" x2="37" y2="38.5" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" />
          {/* Steaming mug */}
          <rect x="44" y="47" width="11" height="11" rx="2" fill="#f8fafc" stroke={accent} strokeWidth="1.4" />
          <path d="M55 49.5H57.5C58.5 49.5 58.5 55 57.5 55H55" fill="none" stroke={accent} strokeWidth="1.4" />
          <path d="M48 44Q49 41 48 39M52 44Q53 41 52 39" fill="none" stroke={accent} strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case 'packager':
      // Zed: Emerald visor, headset boom mic, sly grin, affiliate link badge
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Jacket */}
          <path d="M12 64L18 46H46L52 64Z" fill="#064e3b" />
          <path d="M26 46L32 57L38 46" fill="#0f172a" />
          {/* Face */}
          <circle cx="32" cy="31" r="13" fill="#e9c8a8" />
          {/* Spiky slick hair */}
          <path d="M19 25C19 14 27 10 35 11L45 16L43 24L35 19L26 21L19 25Z" fill="#0f172a" />
          {/* Emerald visor */}
          <rect x="19" y="24" width="26" height="7" rx="3.5" fill={accent} fillOpacity="0.88" stroke="#022c22" strokeWidth="1.4" />
          <line x1="23" y1="26.5" x2="31" y2="26.5" stroke="#ecfdf5" strokeWidth="1.5" strokeLinecap="round" />
          {/* Boom mic */}
          <path d="M19 31Q19 39 28 39" fill="none" stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="29" cy="39" r="2" fill="#0f172a" stroke={accent} strokeWidth="1" />
          {/* Sly grin */}
          <path d="M29 38Q35 42 40 37" fill="none" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" />
          {/* Affiliate $ badge */}
          <circle cx="51" cy="51" r="7" fill="#022c22" stroke={accent} strokeWidth="1.4" />
          <text x="51" y="54.5" textAnchor="middle" fill={accent} fontSize="10" fontWeight="bold" fontFamily="monospace">$</text>
        </svg>
      );

    case 'historian':
      // Prof. Barnaby: Bowler hat, brass loupe monocle, glorious handlebar mustache
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Tweed coat + bowtie */}
          <path d="M12 64L18 47H46L52 64Z" fill="#451a03" stroke={accent} strokeOpacity="0.35" strokeWidth="1.2" />
          <path d="M27 50L32 53L37 50V56L32 53L27 56Z" fill={accent} />
          {/* Face */}
          <circle cx="32" cy="34" r="12.5" fill="#f3d5b5" />
          {/* Tiny Victorian bowler hat */}
          <path d="M20 22C20 13 25 9 32 9C39 9 44 13 44 22Z" fill="#1c1917" />
          <rect x="15" y="21" width="34" height="3.5" rx="1.75" fill="#292524" stroke={accent} strokeWidth="1" />
          {/* Eyes + brass magnifying loupe */}
          <circle cx="26.5" cy="31" r="1.6" fill="#1c1917" />
          <circle cx="37.5" cy="31" r="5" fill="#fef3c7" stroke={accent} strokeWidth="2" />
          <circle cx="37.5" cy="31" r="2.2" fill="#1c1917" />
          {/* Glorious handlebar mustache */}
          <path d="M32 37C29 35 24 36 21 40C24 41 28 40 32 39C36 40 40 41 43 40C40 36 35 35 32 37Z" fill="#e7e5e4" stroke="#78716c" strokeWidth="0.9" />
        </svg>
      );

    case 'storyboard-director':
      // Inky: Green/rose draftsman visor, ink smudge on cheek, giant grin, dip-pen nib
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Halftone corner dots */}
          <circle cx="10" cy="10" r="1.5" fill={accent} fillOpacity="0.35" />
          <circle cx="15" cy="10" r="1.5" fill={accent} fillOpacity="0.35" />
          <circle cx="10" cy="15" r="1.5" fill={accent} fillOpacity="0.35" />
          {/* Artist apron */}
          <path d="M13 64L19 46H45L51 64Z" fill="#1e293b" />
          <rect x="24" y="48" width="16" height="16" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
          {/* Face */}
          <circle cx="32" cy="32" r="13" fill="#f7d7c4" />
          {/* Curly hair tufts */}
          <path d="M18 28C16 18 23 11 32 11C41 11 48 18 46 28Z" fill="#18181b" />
          {/* Draftsman sun-visor */}
          <path d="M18 22H46L49 27H15L18 22Z" fill={accent} fillOpacity="0.88" stroke="#0f172a" strokeWidth="1.4" />
          {/* Bright cartoon eyes */}
          <circle cx="26.5" cy="32" r="2.2" fill="#0f172a" />
          <circle cx="27.2" cy="31.3" r="0.8" fill="#ffffff" />
          <circle cx="37.5" cy="32" r="2.2" fill="#0f172a" />
          <circle cx="38.2" cy="31.3" r="0.8" fill="#ffffff" />
          {/* Ink smudge on cheek */}
          <ellipse cx="40.5" cy="36.5" rx="2.3" ry="1.4" transform="rotate(-15 40.5 36.5)" fill="#0f172a" fillOpacity="0.7" />
          {/* Big grin */}
          <path d="M26 38Q32 44 38 38Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
        </svg>
      );

    case 'trend-jacker':
      // Dash: Speed goggles on forehead, lightning streak hair, cocky grin
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Speed lines */}
          <path d="M6 18H16M4 24H13M48 48H59" stroke={accent} strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
          {/* Racing jacket */}
          <path d="M12 64L19 46H45L52 64Z" fill="#083344" stroke={accent} strokeWidth="1.3" />
          {/* Face */}
          <circle cx="32" cy="33" r="12.5" fill="#f0cba8" />
          {/* Swept-back anime hair + lightning streak */}
          <path d="M17 29L22 12L31 15L42 9L46 21L49 27L42 24H22L17 29Z" fill="#0f172a" />
          <path d="M33 12L37 16L34 18L39 22" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          {/* Speed goggles on forehead */}
          <rect x="20" y="20" width="10" height="6.5" rx="3" fill={accent} stroke="#0f172a" strokeWidth="1.4" />
          <rect x="34" y="20" width="10" height="6.5" rx="3" fill={accent} stroke="#0f172a" strokeWidth="1.4" />
          <line x1="30" y1="23" x2="34" y2="23" stroke="#0f172a" strokeWidth="1.6" />
          {/* Sharp eyes + cocky grin */}
          <circle cx="27" cy="32.5" r="1.8" fill="#0f172a" />
          <circle cx="37" cy="32.5" r="1.8" fill="#0f172a" />
          <path d="M27 39Q33 43 39 37.5" fill="none" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'anti-slop-bouncer':
      // Sarge: Square-jawed bouncer, flat-top buzzcut, dark shades, ear coil, NO SLOP stamp
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Broad bouncer shoulders */}
          <path d="M8 64L14 45H50L56 64Z" fill="#18181b" stroke="#3f3f46" strokeWidth="1.4" />
          <path d="M28 45L32 56L36 45" fill={accent} />
          {/* Square jaw face */}
          <rect x="19" y="17" width="26" height="28" rx="6" fill="#d9b391" />
          {/* Flat-top buzzcut */}
          <path d="M19 22V14H45V22L42 19H22L19 22Z" fill="#09090b" />
          {/* Tactical ear coil */}
          <path d="M46 31Q50 35 47 40Q50 43 47 46" fill="none" stroke={accent} strokeWidth="1.6" />
          {/* Bouncer wrap shades */}
          <rect x="20" y="25" width="11" height="7" rx="1.5" fill="#09090b" stroke={accent} strokeWidth="1.3" />
          <rect x="33" y="25" width="11" height="7" rx="1.5" fill="#09090b" stroke={accent} strokeWidth="1.3" />
          <line x1="31" y1="27.5" x2="33" y2="27.5" stroke={accent} strokeWidth="1.6" />
          {/* Stern mouth */}
          <line x1="27" y1="38.5" x2="37" y2="38.5" stroke="#09090b" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );

    case 'seo-architect':
      // Ada: Hexagonal blueprint glasses, tidy bun with stylus pencil, calm smart smile
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Subtle grid lines */}
          <path d="M8 14H56M14 8V56" stroke={accent} strokeOpacity="0.16" strokeWidth="1" />
          {/* Top hair bun + stylus */}
          <circle cx="32" cy="12" r="6" fill="#1e1b4b" />
          <line x1="22" y1="10" x2="43" y2="14" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          {/* Blazer */}
          <path d="M13 64L19 46H45L51 64Z" fill="#1e293b" stroke={accent} strokeOpacity="0.4" strokeWidth="1.2" />
          {/* Face */}
          <ellipse cx="32" cy="31.5" rx="12" ry="13.5" fill="#e8c3a4" />
          {/* Hair framing */}
          <path d="M20 27C20 17 26 15 32 15C38 15 44 17 44 27C40 22 36 20 32 20C28 20 24 22 20 27Z" fill="#1e1b4b" />
          {/* Hexagonal architect glasses */}
          <polygon points="21,29 24,26.5 29,26.5 31,29 29,33.5 24,33.5" fill={accent} fillOpacity="0.15" stroke={accent} strokeWidth="1.6" />
          <polygon points="33,29 35,26.5 40,26.5 43,29 40,33.5 35,33.5" fill={accent} fillOpacity="0.15" stroke={accent} strokeWidth="1.6" />
          <line x1="31" y1="29.5" x2="33" y2="29.5" stroke={accent} strokeWidth="1.5" />
          <circle cx="26.5" cy="30" r="1.5" fill="#0f172a" />
          <circle cx="38" cy="30" r="1.5" fill="#0f172a" />
          {/* Calm confident smile */}
          <path d="M28 38.5Q32 41.5 36 38.5" fill="none" stroke="#0f172a" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
  }
}

export const AgentAvatar: React.FC<AgentAvatarProps> = ({
  agentId,
  size = 'sm',
  className = '',
}) => {
  const profile = AGENT_CREW_BY_ID[agentId];
  return (
    <span
      title={`${profile.fullName} — ${profile.title}`}
      className={`inline-flex shrink-0 overflow-hidden rounded-lg border border-slate-700/80 ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: profile.bgHex,
        boxShadow: `inset 0 0 0 1px ${profile.accentHex}33`,
      }}
    >
      {renderCharacterSvg(agentId, profile.accentHex, profile.bgHex)}
    </span>
  );
};

interface CustomAgentAvatarProps {
  spec: import('../types.ts').HiredAgentAvatarSpec;
  title?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

function renderCustomArchetypeSvg(spec: import('../types.ts').HiredAgentAvatarSpec) {
  const accent = spec.accentHex || '#10b981';
  const bg = spec.bgHex || '#0f172a';
  const skin = spec.skinTone || '#e5be9e';

  switch (spec.archetype) {
    case 'music-producer':
      // Studio headphones, tinted amber shades, vinyl waveform badge, cool smirk
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Background equalizer bars */}
          <rect x="8" y="14" width="3" height="10" rx="1" fill={accent} fillOpacity="0.35" />
          <rect x="13" y="10" width="3" height="14" rx="1" fill={accent} fillOpacity="0.5" />
          <rect x="50" y="12" width="3" height="12" rx="1" fill={accent} fillOpacity="0.4" />
          {/* Hoodie */}
          <path d="M10 64L18 46H46L54 64Z" fill="#1e293b" stroke={accent} strokeOpacity="0.5" strokeWidth="1.2" />
          {/* Headphone band */}
          <path d="M16 32C16 14 23 11 32 11C41 11 48 14 48 32" fill="none" stroke="#0f172a" strokeWidth="4.5" />
          <path d="M16 32C16 14 23 11 32 11C41 11 48 14 48 32" fill="none" stroke={accent} strokeWidth="1.6" />
          {/* Ear cups */}
          <rect x="13" y="26" width="6" height="12" rx="3" fill="#0f172a" stroke={accent} strokeWidth="1.3" />
          <rect x="45" y="26" width="6" height="12" rx="3" fill="#0f172a" stroke={accent} strokeWidth="1.3" />
          {/* Face */}
          <ellipse cx="32" cy="33" rx="12" ry="13.5" fill={skin} />
          {/* Curly top hair */}
          <path d="M21 24C21 16 27 14 32 14C37 14 43 16 43 24C39 20 25 20 21 24Z" fill="#1e1b4b" />
          {/* Tinted producer shades */}
          <rect x="21.5" y="27" width="9.5" height="6" rx="2" fill={accent} fillOpacity="0.45" stroke="#0f172a" strokeWidth="1.4" />
          <rect x="33" y="27" width="9.5" height="6" rx="2" fill={accent} fillOpacity="0.45" stroke="#0f172a" strokeWidth="1.4" />
          <line x1="31" y1="29.5" x2="33" y2="29.5" stroke="#0f172a" strokeWidth="1.5" />
          {/* Smirk + mini mic */}
          <path d="M28 39.5Q33 42.5 37 38.5" fill="none" stroke="#0f172a" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case 'noir-writer':
      // Tilted press fedora, trench collar, dramatic shadow eyebrow, pencil behind ear
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Trench coat collar */}
          <path d="M11 64L18 45H46L53 64Z" fill="#334155" />
          <path d="M23 45L32 56L41 45" fill="#0f172a" />
          {/* Face */}
          <ellipse cx="32" cy="34" rx="12" ry="13" fill={skin} />
          {/* Pencil behind ear */}
          <line x1="42" y1="26" x2="50" y2="20" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" />
          {/* Fedora */}
          <path d="M13 24Q32 19 51 24Q32 27 13 24Z" fill="#0f172a" />
          <path d="M20 23L23 11Q32 9 41 11L44 23Z" fill="#1e293b" />
          <rect x="21" y="19.5" width="22" height="3" fill={accent} />
          {/* Sharp eyes */}
          <line x1="23" y1="29" x2="29.5" y2="30" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="34.5" y1="30" x2="41" y2="29" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="26.5" cy="32.5" r="1.5" fill="#0f172a" />
          <circle cx="37.5" cy="32.5" r="1.5" fill="#0f172a" />
          {/* Dry wry line */}
          <path d="M28 40.5L36 39.5" stroke="#0f172a" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case 'tech-hacker':
      // Neon visor glasses, high-collar cyber jacket, floating code chevron
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          <path d="M9 14L13 18L9 22" fill="none" stroke={accent} strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="15" y1="22" x2="20" y2="22" stroke={accent} strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
          {/* Cyber jacket */}
          <path d="M10 64L17 44H47L54 64Z" fill="#0f172a" stroke={accent} strokeOpacity="0.6" strokeWidth="1.3" />
          {/* Face */}
          <ellipse cx="32" cy="32" rx="12" ry="13" fill={skin} />
          {/* Spiky hair */}
          <path d="M19 27L22 14L28 19L33 11L38 19L44 15L45 27C41 21 23 21 19 27Z" fill="#0f172a" />
          {/* Wrap-around neon visor */}
          <rect x="19.5" y="26.5" width="25" height="7" rx="3" fill="#0f172a" stroke={accent} strokeWidth="1.7" />
          <line x1="23" y1="30" x2="41" y2="30" stroke={accent} strokeWidth="1.5" strokeDasharray="3 2" />
          {/* Confident grin */}
          <path d="M27.5 39Q32 42 36.5 39" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'art-director':
      // Asymmetric scarf, oversized geometric frames, floating palette dots
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          <circle cx="51" cy="14" r="3" fill={accent} />
          <circle cx="51" cy="22" r="2.2" fill="#f59e0b" />
          {/* Turtleneck + scarf */}
          <path d="M12 64L19 45H45L52 64Z" fill="#1e293b" />
          <path d="M21 44H43L39 54H25Z" fill={accent} fillOpacity="0.8" />
          {/* Face */}
          <ellipse cx="32" cy="31.5" rx="11.5" ry="13" fill={skin} />
          {/* Styled beret */}
          <path d="M18 22C21 12 39 10 46 19C40 22 25 22 18 22Z" fill={accent} />
          {/* Asymmetric frames (one round, one square) */}
          <circle cx="26.5" cy="30.5" r="4.5" fill="none" stroke="#0f172a" strokeWidth="1.8" />
          <rect x="33.5" y="26" width="9" height="9" rx="1.5" fill="none" stroke="#0f172a" strokeWidth="1.8" />
          <circle cx="26.5" cy="30.5" r="1.4" fill="#0f172a" />
          <circle cx="38" cy="30.5" r="1.4" fill="#0f172a" />
          {/* Expressive smile */}
          <path d="M28 38.5Q32 41.5 36 38.5" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'comedy-host':
      // Broadcast headset mic, big expressive grin, star sparkle, loud jacket lapel
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          <path d="M50 11L51.5 15L55.5 16.5L51.5 18L50 22L48.5 18L44.5 16.5L48.5 15Z" fill={accent} />
          {/* Show blazer */}
          <path d="M11 64L18 46H46L53 64Z" fill="#1e293b" />
          <path d="M26 46L32 58L38 46" fill={accent} fillOpacity="0.85" />
          {/* Face */}
          <ellipse cx="32" cy="32" rx="12" ry="13.5" fill={skin} />
          {/* Swept pompadour hair */}
          <path d="M19 26C18 14 29 10 41 14C46 16 45 23 43 26C39 20 26 20 19 26Z" fill="#27272a" />
          {/* Raised eyebrows & bright eyes */}
          <path d="M23 26.5Q26.5 24 29.5 26.5" fill="none" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M34.5 26.5Q37.5 24 41 26.5" fill="none" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="26.5" cy="30.5" r="1.7" fill="#0f172a" />
          <circle cx="37.5" cy="30.5" r="1.7" fill="#0f172a" />
          {/* Headset boom mic */}
          <path d="M44 33Q43 41 35 41" fill="none" stroke="#0f172a" strokeWidth="1.6" />
          <circle cx="34.5" cy="41" r="1.8" fill={accent} />
          {/* Big host grin */}
          <path d="M26.5 37.5Q32 43 37.5 37.5Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1.3" />
        </svg>
      );

    case 'archive-scholar':
    default:
      // Round wire spectacles, tweed bowtie, tidy side-part, magnifying lens icon
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <rect width="64" height="64" rx="12" fill={bg} />
          {/* Tweed jacket + bowtie */}
          <path d="M12 64L19 46H45L52 64Z" fill="#334155" />
          <polygon points="27,47 32,50 27,53" fill={accent} />
          <polygon points="37,47 32,50 37,53" fill={accent} />
          <circle cx="32" cy="50" r="1.6" fill="#0f172a" />
          {/* Face */}
          <ellipse cx="32" cy="32" rx="12" ry="13" fill={skin} />
          {/* Scholarly side-part hair */}
          <path d="M20 27C20 16 26 14 33 14C40 14 44 18 44 27C40 21 35 20 29 21C25 22 22 24 20 27Z" fill="#3f3f46" />
          {/* Wire spectacles */}
          <circle cx="26.5" cy="31" r="4.3" fill={accent} fillOpacity="0.14" stroke={accent} strokeWidth="1.5" />
          <circle cx="37.5" cy="31" r="4.3" fill={accent} fillOpacity="0.14" stroke={accent} strokeWidth="1.5" />
          <line x1="30.8" y1="31" x2="33.2" y2="31" stroke={accent} strokeWidth="1.4" />
          <circle cx="26.5" cy="31" r="1.4" fill="#0f172a" />
          <circle cx="37.5" cy="31" r="1.4" fill="#0f172a" />
          {/* Thoughtful smile */}
          <path d="M28.5 39Q32 41 35.5 39" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
  }
}

export const CustomAgentAvatar: React.FC<CustomAgentAvatarProps> = ({
  spec,
  title,
  size = 'sm',
  className = '',
}) => {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 overflow-hidden rounded-lg border border-slate-700/80 ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: spec.bgHex || '#0f172a',
        boxShadow: `inset 0 0 0 1px ${(spec.accentHex || '#10b981')}44`,
      }}
    >
      {renderCustomArchetypeSvg(spec)}
    </span>
  );
};

