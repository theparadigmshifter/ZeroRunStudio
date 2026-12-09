import type { VibeMasterParams } from '../../types.ts';

export type DnbSubstyle = 'Liquid' | 'Roller' | 'Neuro' | 'Jungle';

export interface PlaybookTip {
  id: string;
  substyle: DnbSubstyle;
  category: 'Sub & Kick' | 'Mud & Space' | 'Arrangement' | 'Drop Impact';
  title: string;
  rule: string;
  quickFix: string;
}

export interface ArrangementSection {
  name: string;
  bars: number;
  energy: number; // 0..1
  cue: string;
}

export interface ArrangementTemplate {
  id: string;
  name: string;
  substyle: DnbSubstyle;
  bpm: number;
  sections: ArrangementSection[];
}

export const DEFAULT_VIBE_MASTER_PARAMS: VibeMasterParams = {
  enabled: true,
  matchLevel: true,
  autoDeclutter: true,
  preset: 'liquid',
  subDb: 1.5,
  mudCutDb: -2.2,
  presenceDb: 0.8,
  airDb: 1.2,
  glue: 34,
  drive: 18,
  targetLufs: -9.0,
};

export const VIBE_MASTER_PRESETS: Record<
  VibeMasterParams['preset'],
  { label: string; summary: string; patch: Partial<VibeMasterParams> }
> = {
  liquid: {
    label: 'Liquid Polish',
    summary: 'Clean 350 Hz pocket, silky 10 kHz air, warm glue',
    patch: {
      subDb: 1.5,
      mudCutDb: -2.2,
      presenceDb: 0.8,
      airDb: 1.4,
      glue: 34,
      drive: 18,
      targetLufs: -9.0,
    },
  },
  roller: {
    label: 'Club Roller',
    summary: 'Tight mono sub push, crisp snare bite, harder soft-clip',
    patch: {
      subDb: 2.6,
      mudCutDb: -3.0,
      presenceDb: 1.8,
      airDb: 0.9,
      glue: 48,
      drive: 34,
      targetLufs: -7.5,
    },
  },
  gentle: {
    label: 'Gentle Glue',
    summary: 'Subtle mastering bus cohesion for late-night sessions',
    patch: {
      subDb: 0.6,
      mudCutDb: -1.2,
      presenceDb: 0.4,
      airDb: 0.7,
      glue: 20,
      drive: 10,
      targetLufs: -10.5,
    },
  },
  flat: {
    label: 'Flat Reference',
    summary: 'Zero EQ coloration — pure diagnostic reference',
    patch: {
      subDb: 0,
      mudCutDb: 0,
      presenceDb: 0,
      airDb: 0,
      glue: 0,
      drive: 0,
      targetLufs: -11.0,
    },
  },
};

export const DNB_PLAYBOOK_TIPS: PlaybookTip[] = [
  {
    id: 'liq-sub',
    substyle: 'Liquid',
    category: 'Sub & Kick',
    title: 'Carve 50–60 Hz or 95 Hz — Never Both',
    rule: 'At 174 BPM the kick fundamental (~95 Hz) and pure sine sub (42–58 Hz) must live in separate zip codes. High-pass pads and Rhodes at 160 Hz.',
    quickFix: 'High-pass chords at 180 Hz + sidechain sub 3 dB to kick transient (35 ms release).',
  },
  {
    id: 'liq-mud',
    substyle: 'Liquid',
    category: 'Mud & Space',
    title: 'The 280–420 Hz Blanket Rule',
    rule: 'When adding a third melodic layer makes the track feel smaller instead of wider, 350 Hz buildup is masking the snare body.',
    quickFix: 'Mute one pad before reaching for EQ, then apply -2.5 dB dynamic cut at 350 Hz.',
  },
  {
    id: 'rol-drop',
    substyle: 'Roller',
    category: 'Drop Impact',
    title: 'One-Bar Silence Makes the Drop Sound 4 dB Louder',
    rule: 'Rollers hit harder through contrast, not extra synth layers. Pull out the sub and top break for the last 2 beats before bar 33.',
    quickFix: 'Drop to vocal chop + dry snare hit on beat 4 before the main bassline lands.',
  },
  {
    id: 'rol-pocket',
    substyle: 'Roller',
    category: 'Sub & Kick',
    title: 'Keep Everything Below 120 Hz Mono',
    rule: 'Wide chorus on a Reece bass collapses on club rigs and drains headroom before the limiter.',
    quickFix: 'Split bass at 130 Hz: pure mono sine underneath, stereo grit on top.',
  },
  {
    id: 'neu-harsh',
    substyle: 'Neuro',
    category: 'Mud & Space',
    title: 'Tame 2.5–4 kHz Before Slamming the Clipper',
    rule: 'Distorted mid-basses stack harmonics right where ear fatigue begins. If the Selectha flashes CLUTTER, cut 3 kHz on the bass bus, not the drums.',
    quickFix: 'Notch 2.9 kHz by -2 dB on mid-bass so the snare crack owns that pocket.',
  },
  {
    id: 'jun-break',
    substyle: 'Jungle',
    category: 'Arrangement',
    title: 'Switch the Break Every 8 Bars, Not Every 2',
    rule: 'Classic Amen & Think chops hypnotize when the dancer can lock into a 4-bar phrase before the turnaround fill.',
    quickFix: 'Keep bars 1–7 locked, put the pitch-down roll or stutter strictly in bar 8.',
  },
  {
    id: 'all-park',
    substyle: 'Liquid',
    category: 'Arrangement',
    title: 'Stop Adding Stuff — Park the Extra Idea',
    rule: '80% of unfinished 8-bar loops die because the 9th layer killed the groove. Move that extra counter-melody to the Parking Lot for the B-section.',
    quickFix: 'Mute the newest track for 16 bars. If the head still nods harder, park it.',
  },
  {
    id: 'all-switch',
    substyle: 'Roller',
    category: 'Arrangement',
    title: 'The 16-Bar Rule for DJ Playability',
    rule: 'Club DJs mix DnB in 16- and 32-bar phrases. Every 16 bars should introduce or remove one obvious cue.',
    quickFix: 'Export the Arrangement MIDI below and snap your intro/drop/breakdown markers to it.',
  },
];

export const ARRANGEMENT_TEMPLATES: ArrangementTemplate[] = [
  {
    id: 'liquid-club-174',
    name: 'Liquid Club Standard (176 Bars · ~4:02)',
    substyle: 'Liquid',
    bpm: 174,
    sections: [
      { name: 'DJ Intro (Drums + Hat)', bars: 16, energy: 0.35, cue: 'Clean 16-bar mix-in' },
      { name: 'Atmosphere + Chords', bars: 16, energy: 0.55, cue: 'Introduce main hook pad' },
      { name: 'Build / Tension', bars: 16, energy: 0.72, cue: 'Filter sweep + snare roll' },
      { name: 'Drop 1 (Full Sub + Break)', bars: 32, energy: 0.96, cue: 'Switch percussion at bar 17' },
      { name: 'Breakdown (Vocal / Rhodes)', bars: 16, energy: 0.42, cue: 'Drop bass, open reverb' },
      { name: 'Build 2 (Double-Time)', bars: 16, energy: 0.78, cue: 'Riser + 2-beat silence' },
      { name: 'Drop 2 (Switch-Up + Arp)', bars: 32, energy: 1.0, cue: 'Bring parked counter-melody here' },
      { name: 'DJ Outro (Strip Back)', bars: 32, energy: 0.3, cue: 'Remove melody at bar 17' },
    ],
  },
  {
    id: 'roller-vip-174',
    name: 'Club Roller / VIP Cut (144 Bars · ~3:18)',
    substyle: 'Roller',
    bpm: 174,
    sections: [
      { name: 'Stripped Intro', bars: 16, energy: 0.4, cue: 'Tight kick + ghost snare' },
      { name: 'Tease + Reece Swell', bars: 16, energy: 0.68, cue: '1-bar breath before drop' },
      { name: 'Drop 1 (Roller Pocket)', bars: 32, energy: 0.98, cue: 'Heavy mono sub + minimal top' },
      { name: 'Short Break / Reset', bars: 16, energy: 0.48, cue: 'Atmosphere + FX callout' },
      { name: 'Drop 2 (VIP Bass Switch)', bars: 32, energy: 1.0, cue: 'Alternate bass rhythm' },
      { name: 'Clean DJ Outro', bars: 32, energy: 0.32, cue: 'Drums + sub fade' },
    ],
  },
  {
    id: 'tiktok-hook-64',
    name: 'TikTok / Short-Form Showcase (64 Bars · ~1:28)',
    substyle: 'Neuro',
    bpm: 174,
    sections: [
      { name: 'Instant Hook Tease', bars: 8, energy: 0.65, cue: 'Grab attention in first 2s' },
      { name: 'Fake-Out + Vocal Tag', bars: 8, energy: 0.8, cue: 'Cut drums on beat 4' },
      { name: 'Main Drop (Viral Clip)', bars: 32, energy: 1.0, cue: 'Peak energy for 15–30s edit' },
      { name: 'Resolve / Tag Out', bars: 16, energy: 0.45, cue: 'Clean loopable tail' },
    ],
  },
];

export const SPARK_DECK: string[] = [
  'Mute your busiest synth track for 8 bars and automate a subtle bandpass filter on the drums instead.',
  'Resample your main chord into audio, reverse the tail, and tuck it 1 beat before every snare on bar 4.',
  'Duplicate the break, pitch it +4 semitones, high-pass at 900 Hz, and blend it -14 dB behind the main kit for air.',
  'Delete every hi-hat hit on beat 1 of the bar — let the kick breathe alone.',
  'Shift your sub bass notes back by 1/16th note on bars 4 and 8 for instant UK roller swing.',
  'Bounce 4 bars of your mix through a room reverb at 100% wet, then chop one 1/8th slice as a transition riser.',
  'Turn off every visual EQ for 5 minutes and balance the kick, snare, and sub strictly in mono.',
  'Take the idea you parked 20 minutes ago and use it ONLY during the second 16 bars of Drop 2.',
];

// ============================================================================
// Binary Standard MIDI File (.mid Type 0) Exporter for DAW Arrangement Markers
// ============================================================================

function writeVarLen(value: number): number[] {
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  let v = value >> 7;
  while (v > 0) {
    buffer <<= 8;
    buffer |= (v & 0x7f) | 0x80;
    v >>= 7;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

function uint32BE(v: number): number[] {
  return [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
}

function uint16BE(v: number): number[] {
  return [(v >>> 8) & 0xff, v & 0xff];
}

function asciiBytes(text: string): number[] {
  return Array.from(text).map((ch) => ch.charCodeAt(0) & 0x7f);
}

/**
 * Generates a valid Standard MIDI File (SMF Type 0) containing tempo,
 * DAW cue markers for every section, and guide root notes on channel 1.
 */
export function buildArrangementMidiFile(
  template: ArrangementTemplate,
  bpmOverride?: number
): Uint8Array {
  const bpm = Math.max(80, Math.min(220, Math.round(bpmOverride || template.bpm)));
  const ppq = 480;
  const ticksPerBar = ppq * 4;
  const usPerQuarter = Math.round(60_000_000 / bpm);

  const track: number[] = [];

  // Track name meta event
  const titleBytes = asciiBytes(`Vibe Selectha - ${template.name}`);
  track.push(0x00, 0xff, 0x03, ...writeVarLen(titleBytes.length), ...titleBytes);

  // Set Tempo meta event
  track.push(
    0x00,
    0xff,
    0x51,
    0x03,
    (usPerQuarter >>> 16) & 0xff,
    (usPerQuarter >>> 8) & 0xff,
    usPerQuarter & 0xff
  );

  // Time signature 4/4
  track.push(0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08);

  // Section markers + guide notes (F1 = 29, G#1 = 32, C2 = 36)
  const guideNotes = [29, 32, 34, 36, 32, 34, 36, 29];
  template.sections.forEach((sec, idx) => {
    const markerText = asciiBytes(`${sec.name} (${sec.bars} bars)`);
    // Marker meta event at delta 0
    track.push(0x00, 0xff, 0x06, ...writeVarLen(markerText.length), ...markerText);

    // Guide MIDI note spanning the section duration so Ableton/FL shows the full clip length
    const note = guideNotes[idx % guideNotes.length];
    const vel = Math.max(40, Math.min(120, Math.round(sec.energy * 115)));
    const durTicks = Math.max(ppq, sec.bars * ticksPerBar);
    track.push(0x00, 0x90, note, vel);
    track.push(...writeVarLen(durTicks), 0x80, note, 0x00);
  });

  // End of track
  track.push(0x00, 0xff, 0x2f, 0x00);

  // Header chunk MThd
  const header = [
    ...asciiBytes('MThd'),
    ...uint32BE(6),
    ...uint16BE(0), // format 0
    ...uint16BE(1), // 1 track
    ...uint16BE(ppq),
  ];

  // Track chunk MTrk
  const trackChunk = [...asciiBytes('MTrk'), ...uint32BE(track.length), ...track];
  return new Uint8Array([...header, ...trackChunk]);
}
