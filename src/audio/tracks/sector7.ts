/**
 * Sector 7 — "Volcanic Caldera" molten industrial FM-rock.
 *
 * `bgm_sector7` — "Caldera Drive": 148 BPM in 4/4, G Phrygian dominant (G Ab B C D Eb F).
 *   4-bar caldera intro (bars 1–2 double as a balanced, snare-free Refit Bay loop; bars 3–4
 *   build with snare & brass) → 24-bar 3-section loop (38.9 s):
 *   - A (8b): Half-time industrial stomp (snare beat 3 + anvil offbeats), syncopated dotted-8th
 *     molten hook with breathing rests answered by `reed_phrygian`.
 *   - B (8b): Double-time magma chug (`bass_slap` + `synth_brass_edge` punches + `pad_shimmer`).
 *   - C (8b): Vent-breakdown pedal (`synth_brass_edge` lead + `brass_fanfare` + `bell_arctic`),
 *     opening spaciously over deep timpani before erupting back into A.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import type { TrackChannel, TrackData, TrackSection } from '../types';

const join = (...bars: string[]): string => bars.join(' | ');

type CalderaRoot = 'G' | 'Ab' | 'C' | 'F';

interface CalderaChord {
  readonly bassLo: string;
  readonly bassHi: string;
  readonly bass5: string;
  readonly bass3: string;
  readonly crunch: string;
  readonly stab: string;
  readonly stab5: string;
  readonly pad: string;
  readonly bell: readonly [string, string, string, string];
}

/** Explicit diatonic G Phrygian dominant chord tones (zero scale-snapping clashes). */
const CHORDS: Readonly<Record<CalderaRoot, CalderaChord>> = {
  G: {
    bassLo: 'G1',
    bassHi: 'G2',
    bass5: 'D2',
    bass3: 'B1',
    crunch: 'G2',
    stab: 'G3',
    stab5: 'D4',
    pad: 'G3',
    bell: ['G4', 'B4', 'D5', 'G5'],
  },
  Ab: {
    bassLo: 'Ab1',
    bassHi: 'Ab2',
    bass5: 'Eb2',
    bass3: 'C2',
    crunch: 'Ab2',
    stab: 'Ab3',
    stab5: 'Eb4',
    pad: 'Ab3',
    bell: ['Ab4', 'C5', 'Eb5', 'Ab5'],
  },
  C: {
    bassLo: 'C2',
    bassHi: 'C3',
    bass5: 'G2',
    bass3: 'Eb2',
    crunch: 'C2',
    stab: 'C4',
    stab5: 'G4',
    pad: 'C4',
    bell: ['C5', 'Eb5', 'G5', 'C6'],
  },
  F: {
    bassLo: 'F1',
    bassHi: 'F2',
    bass5: 'C2',
    bass3: 'Ab1',
    crunch: 'F2',
    stab: 'F3',
    stab5: 'C4',
    pad: 'F3',
    bell: ['F4', 'Ab4', 'C5', 'F5'],
  },
};

/** Half-time industrial stomp bass: heavy syncopated root + fifth + octave grind. */
function stompBass(root: CalderaRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! - . ${c.bassLo} . . ${c.bassHi} . ${c.bassLo}! - . ${c.bass5} . ${c.bass3} ${c.bass5} .`;
}

/** Double-time magma chug bass: driving 16th pulse with octave and fifth lifts. */
function magmaChugBass(root: CalderaRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! ${c.bassLo} . ${c.bassHi} ${c.bassLo} . ${c.bass5} . ${c.bassLo}! ${c.bassLo} . ${c.bassHi} . ${c.bass5} ${c.bass3} .`;
}

/** Vent-breakdown pedal bass (spacious bars 1–4 of C). */
function pedalBass(root: CalderaRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! - - . . . ${c.bassLo} - ${c.bass5} - - . . . ${c.bassHi} .`;
}

/** Cadence brake bar locking back into G. */
function calderaBrake(root: CalderaRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! . ${c.bassHi} . ${c.bass5} . ${c.bass3} . ${c.bassLo} ${c.bassLo} ${c.bass5} ${c.bassHi} ${c.bassLo}! - - .`;
}

/** Half-time heavy industrial power-chord hits. */
const stompCrunch = (root: CalderaRoot): string => {
  const r = CHORDS[root].crunch;
  return `${r}! - - . . . ${r} - . . ${r}! - . . . .`;
};

/** Syncopated synth-brass punch answering the lead in B. */
const brassPunch = (root: CalderaRoot): string => {
  const c = CHORDS[root];
  return `${c.stab}! - . . . . . . . ${c.stab5} - . . ${c.stab}! - .`;
};

/** Vent fanfare declaration in C. */
const ventBrass = (root: CalderaRoot): string => {
  const c = CHORDS[root];
  return `${c.stab}! - - - . . ${c.stab5} - . . . . ${c.stab} - . .`;
};

/** Whole-bar shimmer pad. */
const padHold = (root: CalderaRoot): string => `${CHORDS[root].pad} - - - - - - - - - - - - - - -`;

/** Molten crystal bell ostinato for C. */
function ventBell(root: CalderaRoot): string {
  const [a, b, c, d] = CHORDS[root].bell;
  return `${a} . ${b} ${c} ${d} . ${c} ${b} ${a} . ${b} ${c} ${d} ${c} ${b} .`;
}

// ---------------------------------------------------------------------------
// Kit — dedicated volcanic industrial groove (half-time stomp / magma / vent)
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 54, vel: 0.95 },
  g: { patch: 'snare_fm', note: 54, vel: 0.42 },
  T: { patch: 'timpani_sub', note: 31, vel: 1 }, // G1
  t: { patch: 'timpani_sub', note: 43, vel: 0.72 }, // G2
  a: { patch: 'anvil_clang', note: 62, vel: 0.62 }, // D4
  A: { patch: 'anvil_clang', note: 67, vel: 0.85 }, // G4
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.48 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.74 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.84 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.86, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.84, pan: -0.1 },
  { channel: 2, patch: 'chord_crunch', volume: 0.62, pan: 0.28 },
  { channel: 3, patch: 'reed_phrygian', volume: 0.72, pan: -0.28 },
  { channel: 4, patch: 'kick_fm', volume: 0.98, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.88, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.78, pan: 0.25, drums: DRUM_PSG },
];

// A: Half-time industrial stomp (snare beat 3 + anvil offbeats)
const KICK_STOMP = 'k! . . k . . k . . . k . . . k .';
const SNARE_STOMP = '. . . a . . . . s! . . a . . . g';
const SNARE_STOMP_B4 = '. . . a . . t . s! . . a . a . g';
const HATS_STOMP = 'H . . h . . H . S . . h . . o .';
const HATS_STOMP_C = 'C . . h . . H . S . . h . . o .';

// B: Double-time magma chug
const KICK_MAGMA = 'k! k . . k . k . k! . k . k . k k';
const SNARE_MAGMA = '. . . . s! . . g . . a . s! . g .';
const HATS_MAGMA = 'H h . h S . h h H h . h S h o .';
const HATS_MAGMA_C = 'C h . h S . h h H h . h S h o .';

// C: Vent-breakdown pedal (bars 1–4 spacious timpani) -> eruptive drive (bars 5–7)
const KICK_VENT_LO = 'k! . . . . . . k . . k . . . . .';
const SNARE_VENT_LO = 'T! . . . . . t . . . . a . . t .';
const HATS_VENT_LO = 'H . . . h . . . H . . . h . o .';
const KICK_VENT_HI = 'k! . k . . k k . k! . k . k . k .';
const SNARE_VENT_HI = '. . . . s! . a . T . . . s! . a g';
const HATS_VENT_HI = 'H . h h S . h . H . h h S . o h';

const KICK_FILL = 'k! . k . k k . k k . k k k k k .';
const SNARE_FILL = 'T . t . s . s . s s . s s! s! A! .';
const HATS_FILL = 'H . h . S . h h C . . . . . . .';

function calderaKit(variant: 'A' | 'B' | 'C'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    if (b === 7) {
      k.push(KICK_FILL);
      s.push(SNARE_FILL);
      h.push(HATS_FILL);
      continue;
    }
    if (variant === 'A') {
      k.push(KICK_STOMP);
      s.push(b === 3 ? SNARE_STOMP_B4 : SNARE_STOMP);
      h.push(b === 0 ? HATS_STOMP_C : HATS_STOMP);
    } else if (variant === 'B') {
      k.push(KICK_MAGMA);
      s.push(SNARE_MAGMA);
      h.push(b === 0 ? HATS_MAGMA_C : HATS_MAGMA);
    } else {
      const hi = b >= 4;
      k.push(hi ? KICK_VENT_HI : KICK_VENT_LO);
      s.push(hi ? SNARE_VENT_HI : SNARE_VENT_LO);
      h.push(b === 0 || b === 4 ? HATS_STOMP_C : hi ? HATS_VENT_HI : HATS_VENT_LO);
    }
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — 4-bar caldera awakening (bars 1–2 double as snare-free Refit Bay loop)
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_caldera',
  bars: 4,
  channelPatches: { 1: 'synth_brass_edge', 2: 'brass_fanfare' },
  patterns: {
    // Bars 1–2: sustained breathy bass (3 hits/bar) for balanced Refit RMS; bars 3–4 ramp in.
    0: join(
      'G1! - - - - - . . G1 - - - D2 - - .',
      'Ab1! - - - - - . . Ab1 - - - Eb2 - - .',
      'C2! - - . C2 - G2 . Ab1! - - . Ab1 - Eb2 .',
      'G1! - G1 . D2 - G2 . G1 G1 D2 . G1! - - .',
    ),
    1: join(
      'G4! - - B4 - - D5 - . . . . . . . .',
      'Ab4! - - C5 - - Eb5 - . . . . . . . .',
      'C5! - - Eb5 - - G5 - Ab5! - - Eb5 - - C5 .',
      'D5! - - B4 - - G4 . B4 D5 G5 . D5! - - .',
    ),
    2: join(
      'G3! - - - - - . . D4 - - - . . . .',
      'Ab3! - - - - - . . Eb4 - - - . . . .',
      'C4! - - - . . . . Ab3! - - - . . . .',
      'G3! - - - . . B3 - D4! - - - . . . .',
    ),
    // Ch3 (Refit voice): sounds on step 0, lush balanced Phrygian call in bars 1–2.
    3: join(
      'D4! - - - B4 - - - G4 - - - D4 - - .',
      'Eb4! - - - C5 - - - Ab4 - - - Eb4 - - .',
      'G4! - - . Eb4 - C4 . Eb4! - - . C4 - Ab3 .',
      'B4! - - . G4 - D4 . G4 - B4 - D5 - - .',
    ),
    4: join(
      'k! . . . . . . . k . . . . . . .',
      'k! . . . . . . . k . . . . . . .',
      'k! . . k . . k . k! . . k . . k .',
      'k! . k . k k . k k k k k k k k .',
    ),
    // Bars 1–2: ZERO snare_fm! Symmetric timpani + gentle beat-4 anvil for Refit Bay.
    5: join(
      'T! . . . . . t . T . . . a . . .',
      'T! . . . . . t . T . . . a . . .',
      'T! . . a . . t . s! . . a . s . g',
      's . s . s s . s s s s s s! s! A! .',
    ),
    6: join(
      'C . . . h . . . H . . . h . . .',
      'H . . . h . . . H . . . h . o .',
      'H . h . S . h . H . h . S . o h',
      'H h h h S h h h C . . . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — G Phrygian dominant half-time industrial stomp (8 bars)
// ---------------------------------------------------------------------------

const A_ROOTS: readonly CalderaRoot[] = ['G', 'Ab', 'G', 'F', 'G', 'C', 'Ab', 'G'];

const A_LEAD = [
  'G4! - - B4 - - D5 . G5! - - D5 . . . .',
  'Ab4! - - C5 - - Eb5 . Ab5! - - Eb5 C5 . . .',
  'G5! - - D5 - B4 G4 . B4 - D5! - . . . .',
  'F5! - - C5 - Ab4 F4 . Ab4 - C5! - . . . .',
  'G4! - B4 D5! - - G5 . F5 - D5 B4 - . . .',
  'C5! - - Eb5 - - G5 . C6! - - G5 Eb5 . . .',
  'Ab5! - - Eb5 - C5 Ab4 . C5 Eb5 Ab5 . Eb5 - . .',
  'D5! - - B4 - G4 D4 . G4 B4 D5! - . . . .',
];

// Reed answers during lead rests (steps 12–15) and weaves clean chord-tone counterpoint.
const A_REED = [
  '. . . . . . . . . . . . B4 D5 G5 .',
  '. . . . . . . . . . . . . Ab4 C5 Eb5',
  'D4 - - . . . . . . . . . D5 B4 G4 .',
  'C4 - - . . . . . . . . . C5 Ab4 F4 .',
  '. . . . . . . . . . . . D5 B4 G4 .',
  'Eb4 - - . . . . . . . . . . G4 C5 Eb5',
  'Eb4 - - . . . . . . . . . . C5 Ab4 .',
  'B4 - - . . . . . . . . . D5 B4 G4 .',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_stomp',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? calderaBrake(r) : stompBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(stompCrunch)),
    3: join(...A_REED),
    ...calderaKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — double-time magma chug surge (8 bars)
// ---------------------------------------------------------------------------

const B_ROOTS: readonly CalderaRoot[] = ['C', 'Ab', 'G', 'G', 'F', 'Ab', 'C', 'G'];

const B_LEAD = [
  'C5! - - Eb5 - G5 C6 . G5 - - Eb5 . . . .',
  'Ab5! - - Eb5 - C5 Ab4 . C5 - Eb5 Ab5 - . . .',
  'G5! - - D5 - - B4 . G4 B4 D5! - G5 - . .',
  'B5! - - G5 - D5 B4 . D5 G5 B5 . G5 - . .',
  'F5! - - C5 - Ab4 F4 . C5 - Ab5! - F5 - . .',
  'Eb5! - - C5 - Ab4 Eb4 . Ab4 C5 Eb5! - Ab5 . . .',
  'G5! - - Eb5 - C5 G4 . C5 Eb5 G5 C6 - . . .',
  'D6! - - B5 - G5 D5 . B4 D5 G5! - . . . .',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_magma',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'synth_brass_edge', 3: 'pad_shimmer' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? calderaBrake(r) : magmaChugBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_ROOTS.map(brassPunch)),
    3: join(...B_ROOTS.map(padHold)),
    ...calderaKit('B'),
  },
};

// ---------------------------------------------------------------------------
// C section — caldera vent-breakdown pedal & re-eruption (8 bars)
// ---------------------------------------------------------------------------

const C_ROOTS: readonly CalderaRoot[] = ['G', 'G', 'Ab', 'Ab', 'C', 'F', 'Ab', 'G'];

const C_LEAD = [
  'G5! - - - . . D5 - B4 - - G4 . . . .',
  'D5! - - G5 - - B5 . G5 - D5 B4 . . . .',
  'Ab5! - - - . . Eb5 - C5 - - Ab4 . . . .',
  'Eb5! - - Ab5 - - C6 . Ab5 - Eb5 C5 . . . .',
  'C5! - Eb5 G5! - - C6 . G5 - Eb5 C5 - . . .',
  'F5! - Ab5 C6! - - F6 . C6 - Ab5 F5 . . . .',
  'Eb5! - - C5 - Ab4 Eb5 . Ab5 - C6 Eb6 . C6 . .',
  'D6! - - B5 - G5 D5 . G5 B5 D6! - . . . .',
];

const C_SECTION: TrackSection = {
  name: 'loop_C_vent',
  bars: 8,
  channelPatches: { 1: 'synth_brass_edge', 2: 'brass_fanfare', 3: 'bell_arctic' },
  patterns: {
    0: join(
      ...C_ROOTS.map((r, i) => (i < 4 ? pedalBass(r) : i === 7 ? calderaBrake(r) : magmaChugBass(r))),
    ),
    1: join(...C_LEAD),
    2: join(...C_ROOTS.map(ventBrass)),
    3: join(...C_ROOTS.map(ventBell)),
    ...calderaKit('C'),
  },
};

export const BGM_SECTOR7: TrackData = {
  id: 'bgm_sector7',
  title: 'Caldera Drive',
  bpm: 148,
  stepsPerBar: 16,
  key: 'G Phrygian dominant',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION, C_SECTION],
};
