/**
 * Sector 7 — "Volcanic Caldera" molten industrial FM-rock.
 *
 * `bgm_sector7` — "Caldera Drive": 150 BPM in 4/4, C Phrygian dominant (C Db E F G Ab Bb).
 *   2-bar volcanic eruption intro (anvil + timpani pulse + reed call + brass stab) → 8-bar A
 *   section: pounding overdrive magma ostinato, shredding Phrygian-dominant riff, syncopated
 *   power-chord crunch, and answering reed counter-lines over an anvil-accented driving kit →
 *   8-bar B section where `channelPatches` hand the bass to slap, the chords to fanfare brass
 *   and the reed to a shimmering heat-haze pad for a searing caldera climb.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Power-chord register: C2..B2. */
const chordLo = (root: string): number => pitchIn(root, 36);
/** Mid register for brass/pads: C3..B3. */
const midLo = (root: string): number => pitchIn(root, 48);

/** C Phrygian dominant pitch classes (C Db E F G Ab Bb). */
const SCALE_PC: ReadonlySet<number> = new Set([0, 1, 4, 5, 7, 8, 10]);

/** Snap a MIDI number to the nearest in-scale tone (prefers upward on ties). */
function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Molten magma 16th ostinato: heavy root pump, octave jump, b2/5th tension. */
function magmaBass(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, upper] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b + 1)];
  return `${lo}! ${lo} . ${lo} ${lo} . ${hi} . ${lo} . ${upper} ${lo} . ${fifth} ${lo} .`;
}

/** Magma brake bar: octave, fifth, b2 grind, root lock. */
function magmaBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, upper] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b + 1)];
  return `${lo}! . ${hi} . ${fifth} . ${upper} . ${fifth} . ${upper} . ${lo} - ${lo} -`;
}

/** 3-3-2 molten power-chord crunch. */
const crunch332 = (root: string): string => {
  const c = n(chordLo(root));
  return `${c}! - . ${c}! - . ${c} - ${c}! - . ${c}! - . ${c} .`;
};

/** Syncopated brass stab: 1, "and of 3", 4-and. */
const stab = (root: string): string => {
  const r = n(midLo(root));
  return `${r}! - - - . . . . . ${r} - - . ${r} - -`;
};

/** Whole-bar pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
  T: { patch: 'timpani_sub', note: 36, vel: 1 },
  t: { patch: 'timpani_sub', note: 48, vel: 0.7 },
  a: { patch: 'anvil_clang', note: 67, vel: 0.65 },
  A: { patch: 'anvil_clang', note: 72, vel: 0.9 },
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.5 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.75 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.85 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.88, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.86, pan: -0.1 },
  { channel: 2, patch: 'chord_crunch', volume: 0.65, pan: 0.28 },
  { channel: 3, patch: 'reed_phrygian', volume: 0.72, pan: -0.28 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const KICK_A = 'k! . k . k . . k k! . k . k . k .';
const KICK_B = 'k! k . k . k . k k! k . k . k k .';
const KICK_FILL = 'k k k k k k k k k k k k k k k k';
const SNARE_A = '. . . . s . . a . . . . s . g .';
const SNARE_B = '. . . . s . . g . . a . s . a A';
const SNARE_FILL = '. . . . s . s . s s s s s! s! A! A!';
const HATS_A = 'H . h . S . h . H . h . S . o h';
const HATS_B = 'H h h h S . h h H h h h S h o h';
const HATS_CRASH = 'C . h . S . h . H . h . S . o h';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

function calderaKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const fill = b === 7;
    k.push(fill ? KICK_FILL : variant === 'A' ? KICK_A : KICK_B);
    s.push(fill ? SNARE_FILL : variant === 'A' ? SNARE_A : SNARE_B);
    h.push(fill ? HATS_FILL : b === 0 ? HATS_CRASH : variant === 'A' ? HATS_A : HATS_B);
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — caldera eruption
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_caldera',
  bars: 2,
  channelPatches: { 2: 'brass_fanfare' },
  patterns: {
    0: join(
      'C2! - C2 - C2 - Db2 - C2 - C2 - Bb1 - C2 -',
      'Db2! - Db2 - C2 - Bb1 - G1 - G1 - G1 - G1 -',
    ),
    1: join(
      'C5! - - - Db5 - E5 - F5 - G5 - E5 - Db5 -',
      'C5! - - - Bb4 - Ab4 - G4 - - - - - - -',
    ),
    2: join(
      'C4! - - - . . . . Db4! - - - . . . .',
      'C4! - - - . . . . G3! - - - G3 - G3 -',
    ),
    3: join(
      '. . . . . . . . G4 - F4 - E4 - Db4 -',
      'C4 - Db4 - E4 - G4 - Bb4 - G4 - E4 - C4 -',
    ),
    4: join(
      'k! . . . k . k . k! . . . k . k .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'T! . . a . . t . T! . . a . . t .',
      's . s . s s . s s s s s A! A! A! A!',
    ),
    6: join(
      'C . h . h . h . H . h . h h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — C Phrygian dominant magma drive
// ---------------------------------------------------------------------------

const A_ROOTS = ['C', 'Db', 'C', 'Bb', 'C', 'F', 'Ab', 'G'] as const;

const A_LEAD = [
  'C5! - C5 Db5 - E5 - . G5 - F5 - E5 - Db5 -',
  'Db5! - - - F5 - - - Ab5 - G5 - F5 - E5 -',
  'C5 - G4 - C5 - Db5 - E5 - F5 - G5 - E5 -',
  'Bb4! - - - Ab4 - G4 - F4 - G4 - Bb4 - C5 -',
  'C5! - E5 - G5 - Bb5 - Ab5 - G5 - F5 - E5 -',
  'F5! - - - Ab5 - - - C6 - Bb5 - Ab5 - F5 -',
  'Ab5 - - - G5 - F5 - E5 - F5 - G5 - Ab5 -',
  'G5! - - - - - - - F5 - E5 - Db5 - C5 -',
];

const A_REED = [
  '. . . . . . . . E4 - Db4 - C4 - Bb3 -',
  'F4 - - - Ab4 - - - Db5 - C5 - Bb4 - Ab4 -',
  '. . . . . . . . G4 - F4 - E4 - Db4 -',
  'Bb4 - Ab4 - G4 - F4 - E4 - F4 - G4 - Bb4 -',
  '. . . . . . . . C5 - Bb4 - Ab4 - G4 -',
  'Ab4 - - - C5 - - - F5 - - - C5 - Ab4 -',
  'C5 - - - Bb4 - Ab4 - G4 - - - C5 - - -',
  'G4 - - - - - - - E4 - F4 - G4 - - -',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_caldera',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? magmaBrake(r) : magmaBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(crunch332)),
    3: join(...A_REED),
    ...calderaKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — eruption surge
// ---------------------------------------------------------------------------

const B_ROOTS = ['F', 'Db', 'C', 'C', 'Ab', 'Bb', 'Db', 'G'] as const;

const B_LEAD = [
  'F5! - - - Ab5 - - - C6 - Bb5 - Ab5 - G5 -',
  'Ab5 - - - F5 - - - Db5 - F5 - Ab5 - Bb5 -',
  'G5! - - - E5 - - - C5 - E5 - G5 - Bb5 -',
  'C6 - - - Bb5 - Ab5 - G5 - F5 - E5 - C5 -',
  'Ab5! - - - C6 - - - Bb5 - Ab5 - G5 - F5 -',
  'Bb5 - - - Ab5 - - - G5 - F5 - E5 - Db5 -',
  'Db5 - F5 - Ab5 - C6 - Bb5 - Ab5 - F5 - Db5 -',
  'G5! - - - - - - - Bb5 - Ab5 - G5 - E5 -',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_eruption',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'brass_fanfare', 3: 'pad_shimmer' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? magmaBrake(r) : magmaBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_ROOTS.map(stab)),
    3: join(...B_ROOTS.map(padHold)),
    ...calderaKit('B'),
  },
};

export const BGM_SECTOR7: TrackData = {
  id: 'bgm_sector7',
  title: 'Caldera Drive',
  bpm: 150,
  stepsPerBar: 16,
  key: 'C Phrygian dominant',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
