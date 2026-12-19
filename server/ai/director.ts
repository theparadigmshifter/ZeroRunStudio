import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentStepTrace,
  CreativeDirection,
  EngineId,
  SceneVisualCue,
  ScriptPolishMeta,
  VisualMotif,
  VisualStylePillar,
} from '../../src/types.ts';
import {
  callJsonAgent,
  trimAtWordBoundary,
  type AgentCallContext,
} from './client.ts';

export const VALID_PILLARS = new Set<VisualStylePillar>([
  'anime-noir',
  'cyberpunk-brutalist',
  'scifi-futurist',
  'dark-noir-manga',
]);

export const VALID_MOTIFS = new Set<VisualMotif>([
  'monolith-grid',
  'speed-lines',
  'noir-venetian',
  'hud-reticle',
  'halftone-slash',
  'skyline-rain',
]);

export const DEFAULT_PALETTES: Record<VisualStylePillar, CreativeDirection['palette']> = {
  'anime-noir': {
    bgPrimary: '#07080F',
    bgSecondary: '#111322',
    accentPrimary: '#FF2A5F',
    accentSecondary: '#38BDF8',
    inkText: '#F8FAFC',
  },
  'cyberpunk-brutalist': {
    bgPrimary: '#06090F',
    bgSecondary: '#101521',
    accentPrimary: '#00F0B5',
    accentSecondary: '#F59E0B',
    inkText: '#F1F5F9',
  },
  'scifi-futurist': {
    bgPrimary: '#050A14',
    bgSecondary: '#0E1729',
    accentPrimary: '#38BDF8',
    accentSecondary: '#A855F7',
    inkText: '#F8FAFC',
  },
  'dark-noir-manga': {
    bgPrimary: '#09090B',
    bgSecondary: '#18181B',
    accentPrimary: '#E11D48',
    accentSecondary: '#FBBF24',
    inkText: '#FAFAF9',
  },
};

export function sanitizeHexColor(val: string | undefined, fallback: string): string {
  return typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val.trim()) ? val.trim() : fallback;
}

export const CHAIN_TONE_GUIDES: Record<string, string> = {
  'satire-commentary':
    'CHAIN 01 (Satirical Tech & Gaming VO): Write like an elite late-night cyberpunk essayist + standup comic. Crisp 2-second cold-open hook with immediate irony, short punchy rhythmic beats for voiceover delivery, zero generic YouTuber hype ("let\'s dive in", "buckle up", "insane"), razor-sharp hardware/culture specificity, strictly 80–115 spoken words.',
  'vintage-comic':
    'CHAIN 02 (Dark-Noir Graphic Novel & Weird History VO): Write like a prestige animated anthology narrator (Cowboy Bebop / Sin City / Akira documentary energy). Drop the listener straight into a vivid sensory scene, escalate bizarre historical irony across beats, and land a haunting or darkly funny closing line, strictly 120–155 spoken words.',
  'trend-jacking':
    'CHAIN 03 (High-Signal X / Threads Voice): Write like a sharp industry insider dropping an instantly quotable observation. Strictly <= 220 characters, zero hashtags, zero emojis, zero corporate stiffness. Polish the reply funnel so it sounds like an understated peer recommendation.',
  'seo-directory':
    'CHAIN 04 (Authoritative Lab-Reviewer Editorial Copy): Write crisp, opinionated hardware/software verdict prose with concrete trade-offs, zero filler adjectives, and sharp buyer clarity.',
};

export async function runProfessionalScriptwriterAgent(params: {
  ai: GoogleGenAI;
  ctx: AgentCallContext;
  engineId: EngineId;
  topicTitle: string;
  draftHook: string;
  draftBody: string;
  secondaryCopy?: string;
}): Promise<{
  polishedHook: string;
  polishedBody: string;
  polishedSecondary: string;
  scriptPolish: ScriptPolishMeta;
  step: AgentStepTrace;
}> {
  const { ai, ctx, engineId, topicTitle, draftHook, draftBody, secondaryCopy = '' } = params;
  const baseGuide =
    CHAIN_TONE_GUIDES[engineId] ??
    CHAIN_TONE_GUIDES[ctx.engineDefinition?.baseArchetype ?? 'satire-commentary'] ??
    CHAIN_TONE_GUIDES['satire-commentary'];
  const chainGuide = ctx.engineDefinition && !ctx.engineDefinition.isBuiltIn
    ? `CHAIN ${ctx.engineDefinition.code} (${ctx.engineDefinition.name} — ${ctx.engineDefinition.niche}): ${ctx.engineDefinition.teamVoiceDirective}\nBase pacing rules: ${baseGuide}`
    : baseGuide;

  const res = await callJsonAgent<{
    polishedHook: string;
    polishedBody: string;
    polishedSecondary: string;
    chainToneProfile: string;
    voDeliveryStyle: string;
    pacingNotes: string;
    emphasisWords: string[];
    polishSummary: string;
  }>(
    ai,
    ctx,
    `You are the Showrunner & Professional Scriptwriter Sub-Agent for ZeroRun Studio. Your sole job is to elevate rough AI drafts into broadcast-grade voiceover scripts and razor-sharp copy tailored to the target chain. Eliminate robotic phrasing, clichés, stiff transitions, and flat cadence. Optimize rhythm for spoken human breath and dramatic timing.\n\n${chainGuide}`,
    `Topic: ${topicTitle}\nCurrent Hook / Lead: ${draftHook}\nCurrent Script / Copy:\n${draftBody}\n${secondaryCopy ? `Secondary Copy (Reply Funnel / CTA):\n${secondaryCopy}` : ''}\n\nRewrite and polish the hook, body, and secondary copy (preserve core factual specifics) and return concrete VO delivery/pacing instructions.`,
    {
      type: Type.OBJECT,
      properties: {
        polishedHook: { type: Type.STRING, description: 'Upgraded 2-3 second hook or headline lead.' },
        polishedBody: { type: Type.STRING, description: 'Broadcast-polished VO script or copy.' },
        polishedSecondary: { type: Type.STRING, description: 'Polished secondary CTA or reply funnel (or empty string if unused).' },
        chainToneProfile: { type: Type.STRING, description: 'Concise label for the calibrated tone profile.' },
        voDeliveryStyle: { type: Type.STRING, description: 'Exact vocal delivery direction (cadence, pitch, attitude).' },
        pacingNotes: { type: Type.STRING, description: 'Breath pauses, beat drops, and emphasis timing.' },
        emphasisWords: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '4-6 punch words that should pop visually in kinetic captions.',
        },
        polishSummary: { type: Type.STRING, description: '1-sentence summary of what was elevated in this pass.' },
      },
      required: [
        'polishedHook',
        'polishedBody',
        'polishedSecondary',
        'chainToneProfile',
        'voDeliveryStyle',
        'pacingNotes',
        'emphasisWords',
        'polishSummary',
      ],
    },
    ThinkingLevel.MEDIUM
  );

  const polishedBody =
    engineId === 'trend-jacking'
      ? trimAtWordBoundary(res.data.polishedBody, 230)
      : res.data.polishedBody.trim();

  const scriptPolish: ScriptPolishMeta = {
    chainToneProfile: res.data.chainToneProfile.trim(),
    voDeliveryStyle: res.data.voDeliveryStyle.trim(),
    pacingNotes: res.data.pacingNotes.trim(),
    emphasisWords: (res.data.emphasisWords ?? []).slice(0, 6),
    polishSummary: res.data.polishSummary.trim(),
  };

  const step: AgentStepTrace = {
    agentName: 'Sub-Agent · Professional Scriptwriter',
    role: `Polishes VO cadence, spoken rhythm, and copy tone for ${engineId}`,
    model: res.model,
    latencyMs: res.latencyMs,
    status: 'completed',
    summary: `${scriptPolish.chainToneProfile}: ${scriptPolish.polishSummary}`,
    outputPayload: {
      chainToneProfile: scriptPolish.chainToneProfile,
      voDeliveryStyle: scriptPolish.voDeliveryStyle,
      pacingNotes: scriptPolish.pacingNotes,
      emphasisWords: scriptPolish.emphasisWords,
      polishedHook: res.data.polishedHook,
      polishedBody,
    },
  };

  return {
    polishedHook: res.data.polishedHook.trim() || draftHook,
    polishedBody: polishedBody || draftBody,
    polishedSecondary: res.data.polishedSecondary.trim() || secondaryCopy,
    scriptPolish,
    step,
  };
}

export async function runCreativeDirectorAgent(params: {
  ai: GoogleGenAI;
  ctx: AgentCallContext;
  engineId: EngineId;
  topicTitle: string;
  polishedHook: string;
  polishedBody: string;
  scriptPolish: ScriptPolishMeta;
  criticScore: number;
  isAutoMode: boolean;
}): Promise<{
  creativeDirection: CreativeDirection;
  step: AgentStepTrace;
}> {
  const { ai, ctx, engineId, topicTitle, polishedHook, polishedBody, scriptPolish, criticScore, isAutoMode } =
    params;

  const res = await callJsonAgent<{
    stylePillar: VisualStylePillar;
    aestheticLabel: string;
    inspirations: string[];
    palette: {
      bgPrimary: string;
      bgSecondary: string;
      accentPrimary: string;
      accentSecondary: string;
      inkText: string;
    };
    typographyStyle: string;
    cameraLanguage: string;
    soundDesignCue: string;
    sceneBeats: Array<{
      beatLabel: string;
      startPct: number;
      shotType: string;
      lighting: string;
      motif: VisualMotif;
      focalCaption: string;
    }>;
    directorScore: number;
    autoModeApproved: boolean;
    approvalVerdict: string;
  }>(
    ai,
    ctx,
    `You are the Creative Director Sub-Agent for ZeroRun Studio. You establish a unified, unmistakable, high-taste visual identity drawn from our studio's signature canon: Anime (Akira, Ghost in the Shell, Cowboy Bebop cel-drama), Sci-Fi, Cyberpunk, Dark Noir (high-contrast chiaroscuro rain & ink), Brutalist (monolithic Swiss/concrete typographic grids), and Futurist (kinetic diagonal speed lines & tactical HUD geometry).

In Auto Mode, YOU are the final Creative Approval Gate before publishing. Grade the combined package (VO script sharpness + visual cohesion + originality) strictly from 1 to 10. Set autoModeApproved=true ONLY when directorScore >= 8 AND the upstream Critic score is >= 8 AND the copy has zero generic filler.

Choose stylePillar from: "anime-noir", "cyberpunk-brutalist", "scifi-futurist", "dark-noir-manga".
For sceneBeats, output 4 to 6 chronological beats (startPct progressing smoothly from 0.0 to 0.85) with motif strictly from: "monolith-grid", "speed-lines", "noir-venetian", "hud-reticle", "halftone-slash", "skyline-rain".
Keep palette colors rich dark cinema hex backgrounds (#05080F to #18181B) paired with striking high-contrast cinema accents and crisp readable inkText (#F1F5F9 or #FAFAF9).`,
    `Engine Chain: ${engineId}
Auto Mode Active: ${isAutoMode ? 'YES (Creative Director holds final pre-publish approval authority)' : 'NO (Manual Studio Review)'}
Upstream Critic Score: ${criticScore}/10
Topic: ${topicTitle}
Polished Hook: ${polishedHook}
VO Tone Profile: ${scriptPolish.chainToneProfile} (${scriptPolish.voDeliveryStyle})
Polished Script / Copy:
${polishedBody}`,
    {
      type: Type.OBJECT,
      properties: {
        stylePillar: {
          type: Type.STRING,
          enum: ['anime-noir', 'cyberpunk-brutalist', 'scifi-futurist', 'dark-noir-manga'],
        },
        aestheticLabel: { type: Type.STRING, description: 'Unified art direction title.' },
        inspirations: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '3-4 visual reference pillars (e.g. Anime, Dark Noir, Brutalist, Cyberpunk).',
        },
        palette: {
          type: Type.OBJECT,
          properties: {
            bgPrimary: { type: Type.STRING },
            bgSecondary: { type: Type.STRING },
            accentPrimary: { type: Type.STRING },
            accentSecondary: { type: Type.STRING },
            inkText: { type: Type.STRING },
          },
          required: ['bgPrimary', 'bgSecondary', 'accentPrimary', 'accentSecondary', 'inkText'],
        },
        typographyStyle: { type: Type.STRING },
        cameraLanguage: { type: Type.STRING },
        soundDesignCue: { type: Type.STRING },
        sceneBeats: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              beatLabel: { type: Type.STRING },
              startPct: { type: Type.NUMBER },
              shotType: { type: Type.STRING },
              lighting: { type: Type.STRING },
              motif: {
                type: Type.STRING,
                enum: [
                  'monolith-grid',
                  'speed-lines',
                  'noir-venetian',
                  'hud-reticle',
                  'halftone-slash',
                  'skyline-rain',
                ],
              },
              focalCaption: { type: Type.STRING, description: '3-6 word brutalist graphic callout.' },
            },
            required: ['beatLabel', 'startPct', 'shotType', 'lighting', 'motif', 'focalCaption'],
          },
        },
        directorScore: { type: Type.INTEGER, description: 'Strict 1-10 cohesion and craft score.' },
        autoModeApproved: { type: Type.BOOLEAN },
        approvalVerdict: { type: Type.STRING, description: 'Concise director sign-off or rejection note.' },
      },
      required: [
        'stylePillar',
        'aestheticLabel',
        'inspirations',
        'palette',
        'typographyStyle',
        'cameraLanguage',
        'soundDesignCue',
        'sceneBeats',
        'directorScore',
        'autoModeApproved',
        'approvalVerdict',
      ],
    },
    ThinkingLevel.MEDIUM
  );

  const pillar: VisualStylePillar = VALID_PILLARS.has(res.data.stylePillar)
    ? res.data.stylePillar
    : engineId === 'vintage-comic'
      ? 'dark-noir-manga'
      : 'cyberpunk-brutalist';
  const fallbackPalette = DEFAULT_PALETTES[pillar];

  const directorScore = Math.max(1, Math.min(10, Math.round(res.data.directorScore ?? 8)));
  const approved = Boolean(res.data.autoModeApproved) && directorScore >= 8 && criticScore >= 8;

  const rawBeats = (res.data.sceneBeats ?? []).slice(0, 6);
  const sceneBeats: SceneVisualCue[] =
    rawBeats.length > 0
      ? rawBeats.map((b, idx) => ({
          beatLabel: b.beatLabel?.trim() || `0${idx + 1} · BEAT`,
          startPct:
            typeof b.startPct === 'number' && Number.isFinite(b.startPct)
              ? Math.max(0, Math.min(0.92, Number(b.startPct.toFixed(2))))
              : Number((idx / Math.max(1, rawBeats.length)).toFixed(2)),
          shotType: b.shotType?.trim() || 'Low-angle brutalist push-in',
          lighting: b.lighting?.trim() || 'Chiaroscuro rim light through rain haze',
          motif: VALID_MOTIFS.has(b.motif)
            ? b.motif
            : (['skyline-rain', 'monolith-grid', 'speed-lines', 'hud-reticle'] as VisualMotif[])[
                idx % 4
              ],
          focalCaption: (b.focalCaption?.trim() || polishedHook).slice(0, 48).toUpperCase(),
        }))
      : [
          {
            beatLabel: '01 · COLD OPEN',
            startPct: 0,
            shotType: 'Dutch-tilt anime close-up',
            lighting: 'Hard noir key light',
            motif: 'skyline-rain',
            focalCaption: polishedHook.slice(0, 42).toUpperCase(),
          },
          {
            beatLabel: '02 · ESCALATION',
            startPct: 0.35,
            shotType: 'Brutalist orthographic cut',
            lighting: 'Rim-lit concrete haze',
            motif: 'monolith-grid',
            focalCaption: 'SIGNAL OVER NOISE',
          },
          {
            beatLabel: '03 · TURN',
            startPct: 0.68,
            shotType: 'Kinetic anime whip-pan',
            lighting: 'High-contrast accent strobe',
            motif: 'speed-lines',
            focalCaption: 'REALITY CHECK',
          },
        ];

  const creativeDirection: CreativeDirection = {
    stylePillar: pillar,
    aestheticLabel: res.data.aestheticLabel?.trim() || 'Cyberpunk Brutalist Noir',
    inspirations:
      Array.isArray(res.data.inspirations) && res.data.inspirations.length > 0
        ? res.data.inspirations.slice(0, 5)
        : ['Anime', 'Cyberpunk', 'Dark Noir', 'Brutalist'],
    palette: {
      bgPrimary: sanitizeHexColor(res.data.palette?.bgPrimary, fallbackPalette.bgPrimary),
      bgSecondary: sanitizeHexColor(res.data.palette?.bgSecondary, fallbackPalette.bgSecondary),
      accentPrimary: sanitizeHexColor(res.data.palette?.accentPrimary, fallbackPalette.accentPrimary),
      accentSecondary: sanitizeHexColor(
        res.data.palette?.accentSecondary,
        fallbackPalette.accentSecondary
      ),
      inkText: sanitizeHexColor(res.data.palette?.inkText, fallbackPalette.inkText),
    },
    typographyStyle:
      res.data.typographyStyle?.trim() || 'Brutalist Display Headlines + Mono HUD Telemetry',
    cameraLanguage:
      res.data.cameraLanguage?.trim() || 'Anime whip-pans, 24fps impact frames, noir tilt',
    soundDesignCue:
      res.data.soundDesignCue?.trim() || 'Deep analog synth drone + rain texture + crisp cut clicks',
    sceneBeats,
    directorScore,
    autoModeApproved: approved,
    approvalVerdict:
      res.data.approvalVerdict?.trim() ||
      (approved
        ? 'Approved for unified visual and VO studio release.'
        : 'Held for manual creative review before publishing.'),
  };

  const step: AgentStepTrace = {
    agentName: isAutoMode
      ? 'Sub-Agent · Creative Director (Auto-Gate)'
      : 'Sub-Agent · Creative Director',
    role: isAutoMode
      ? 'Sets anime/noir/brutalist look & holds Auto-Mode pre-publish approval'
      : 'Directs unified anime/sci-fi/noir/brutalist visual look & scene beats',
    model: res.model,
    latencyMs: res.latencyMs,
    status: approved ? 'completed' : isAutoMode ? 'aborted' : 'rewrite_triggered',
    summary: `${creativeDirection.aestheticLabel} (${directorScore}/10) · ${
      approved
        ? isAutoMode
          ? 'Auto-Mode Approved for Post'
          : 'Director Recommended'
        : 'Held for Review'
    }`,
    outputPayload: {
      stylePillar: creativeDirection.stylePillar,
      aestheticLabel: creativeDirection.aestheticLabel,
      inspirations: creativeDirection.inspirations,
      directorScore: creativeDirection.directorScore,
      autoModeApproved: creativeDirection.autoModeApproved,
      approvalVerdict: creativeDirection.approvalVerdict,
      cameraLanguage: creativeDirection.cameraLanguage,
      soundDesignCue: creativeDirection.soundDesignCue,
      sceneBeats: creativeDirection.sceneBeats,
    },
  };

  return { creativeDirection, step };
}
