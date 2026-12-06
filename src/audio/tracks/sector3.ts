/**
 * Sector 3 — "Foundry Rail Corridor" industrial FM-rock.
 *
 * `bgm_sector3` — "Iron Rails Ablaze": 146 BPM in 4/4, F# Phrygian. 2-bar factory klaxon + anvil
 *   intro → 8-bar A section: chugging mechanical train ostinato (16th-note overdrive bass with
 *   b2 / b7 piston pickups), aggressive shred riff, 3-3-2 power-chord chug, rail-tie timpani and
 *   metallic anvil accents → 8-bar B section where `channelPatches` lift the power chords into
 *   sustained orchestral fanfare brass under an octave-up soaring shred line.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Power-chord register (patch adds ×2 ×3 ×4): C2..B2. */
const chordLo = (root: string): number => pitchIn(root, 36);

/** Piston pickup intervals (b2 when in-scale, otherwise 2nd / b3) and b7 for each riff root. */
const PISTON: Readonly<Record<string, readonly [number, number]>> = {
  'F#': [1, -2],
  G: [2, -1],
  E: [3, -2],
};

/** Mechanical train ostinato: chugga-chugga 16ths with b2 / b7 piston pickups. */
function trainChug(root: string): string {
  const b = bassLo(root);
  const [up, down] = PISTON[root] ?? [7, -2];
  const [lo, p, d] = [n(b), n(b + up), n(b + down)];
  return `${lo}! ${lo} . ${lo} ${lo} . ${lo}! . ${p} . ${lo} . ${lo} ${d} . ${lo}`;
}

/** Brake bar: pump, octave, then a b2 grind into a held root. */
function trainBrake(root: string): string {
  const b = bassLo(root);
  const [up] = PISTON[root] ?? [7, -2];
  const [lo, hi, p] = [n(b), n(b + 12), n(b + up)];
  return `${lo}! . ${lo} . ${lo} . ${hi} . ${p} ${p} ${p} ${p} ${lo} - - -`;
}

/** 3-3-2 power-chord chug. */
function chug332(root: string): string {
  const r = n(chordLo(root));
  return `${r}! - . ${r} - . ${r} . ${r}! - . ${r} - . ${r} .`;
}

/** Whole-bar fanfare chord. */
const hold16 = (root: string): string => `${n(chordLo(root) + 12)}! - - - - - - - - - - - - - - -`;

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_TOM = {
  T: { patch: 'timpani_sub', note: 34, vel: 1 },
  t: { patch: 'timpani_sub', note: 46, vel: 0.7 },
};
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
  a: { patch: 'anvil_clang', note: 67, vel: 0.7 },
  A: { patch: 'anvil_clang', note: 74, vel: 0.9 },
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.5 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.75 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.85 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
  m: { patch: 'psg_metal', note: 60, vel: 0.7 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.8, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.9, pan: -0.08 },
  { channel: 2, patch: 'chord_crunch', volume: 0.6, pan: 0.3 },
  { channel: 3, patch: 'timpani_sub', volume: 0.75, pan: -0.2, drums: DRUM_TOM },
  { channel: 4, patch: 'kick_fm', volume: 0.95, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

// ---------------------------------------------------------------------------
// Drums
// ---------------------------------------------------------------------------

const KICK_A = 'k! . k k . . k . k! . k k . . k k';
const KICK_B = 'k! . k k . k k . k! . k k . k k k';
const KICK_FILL = 'k . k . k . k . k k k k k k k k';
const TOMS_A = 'T . . t T . t . T . . t T . t t';
const TOMS_B = 'T . t . T . t . T . t . T t t t';
const TOMS_FILL = 'T T t t T T t t T T t t T T t t';
const SNARE_A = '. . . . s . . . . . a . s . . A';
const SNARE_B = '. . . . s . . a . . s . s . a A';
const SNARE_ANVIL = '. . . . s . . a . . a . s . a A';
const SNARE_FILL = '. . . . s . s . s s s s s! s! s! s!';
const HATS_A = 'H h h h S h h h H h h h S h h h';
const HATS_B = 'H h h h S h h h H h h h S h h o';
const HATS_METAL = 'H h h h S h h m H h h h S m h h';
const HATS_CRASH = 'C h h h S h h h H h h h S h h h';
const HATS_FILL = 'H h h h S h h h C . . . . . . .';

/** Eight bars of drums (`B` = denser double-time drive): crash on bar 1, anvil doubles on bar 4, fill on bar 8. */
function kit(variant: 'A' | 'B'): Pick<Record<number, string>, 3 | 4 | 5 | 6> {
  const t: string[] = [];
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const fill = b === 7;
    t.push(fill ? TOMS_FILL : variant === 'A' ? TOMS_A : TOMS_B);
    k.push(fill ? KICK_FILL : variant === 'A' ? KICK_A : KICK_B);
    s.push(fill ? SNARE_FILL : b === 3 ? SNARE_ANVIL : variant === 'A' ? SNARE_A : SNARE_B);
    h.push(fill ? HATS_FILL : b === 0 ? HATS_CRASH : b === 1 ? HATS_METAL : variant === 'A' ? HATS_A : HATS_B);
  }
  return { 3: join(...t), 4: join(...k), 5: join(...s), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — factory klaxon, anvil, timpani build
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_klaxon',
  bars: 2,
  patterns: {
    0: join(
      'F#2! - - - - - - - F#2 - - - - - - -',
      'F#2 - - - F#2 - - - E2 - - - F#2 F#2 F#2 F#2',
    ),
    1: join(
      'F#5 - - - - - - - G5 - - - - - - -',
      'F#5 - - - G5 - - - F#5 - E5 - F#5 - - -',
    ),
    2: join(
      'F#2! - - - . . . . F#2 - - - . . . .',
      'F#2! - - - . . . . E2 - - - F#2 F#2 F#2 F#2',
    ),
    3: join(
      'T! . . . . . . . t . . . . . . .',
      'T! . . t . . t . T . t . T t t t',
    ),
    4: join(
      'k! . . . k . . . k! . . . k . . .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'A! . . . . . a . . . A . . . a .',
      's . s . s . s . s s s s s! s! s! s!',
    ),
    6: join(
      'H . h . H . h . H . h . H h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — train ostinato + shred riff
// ---------------------------------------------------------------------------

const A_ROOTS = ['F#', 'F#', 'G', 'F#', 'F#', 'F#', 'E', 'F#'] as const;

const A_RIFF = [
  'F#4! . F#4 G4 . F#4 . . F#5 - E5 - C#5 - B4 -',
  'F#4 F#4 . F#4 F#4 . G4 . F#4 F#4 . F#4 B4 - A4 -',
  'G4! . G4 . G4 . B4 . C#5 - B4 - G4 - E4 -',
  'F#4! . F#4 G4 . F#4 . . F#5 - E5 - C#5 - B4 -',
  'F#4 F#5 F#4 F#5 F#4 F#5 F#4 F#5 F#4 F#5 F#4 F#5 F#4 F#5 F#4 F#5',
  // Minor-9th trill (root vs b2 an octave up): the foundry's steam whistle.
  'F#4 G5 F#4 G5 F#4 G5 F#4 G5 F#4 G5 F#4 G5 F#4 G5 F#4 G5',
  'E4! - - - B4 - - - G4 - - - E4 - G4 -',
  'F#5 E5 D5 C#5 B4 A4 G4 F#4 E4 F#4 G4 A4 B4 C#5 D5 E5',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_train',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? trainBrake(r) : trainChug(r)))),
    1: join(...A_RIFF),
    2: join(...A_ROOTS.map(chug332)),
    ...kit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — octave-up shred over sustained fanfare brass
// ---------------------------------------------------------------------------

const B_ROOTS = ['G', 'F#', 'G', 'F#', 'E', 'F#', 'G', 'F#'] as const;

const B_LEAD = [
  'G5 - - F#5 - - E5 - - C#5 - - B4 - - -',
  'F#5 - - - - C#5 - B4 - - - F#4 - - - -',
  'G5 - - - - F#5 - - E5 - - - C#5 - - -',
  'F#5 - - - - - - - C#5 - C#5 - C#5 C#5 C#5 C#5',
  'E5 - - - B5 - - - G5 - - - E5 - - -',
  'F#5 - - - - - - - E5 - E5 - E5 - E5 -',
  'G5 G5 G5 G5 G5 G5 G5 G5 F#5 F#5 F#5 F#5 E5 E5 E5 E5',
  'F#5 - - - C#5 - - - B4 - A4 - G4 - F#4 -',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_soar',
  bars: 8,
  channelPatches: { 2: 'brass_fanfare' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? trainBrake(r) : trainChug(r)))),
    1: join(...B_LEAD),
    2: join(...B_ROOTS.map(hold16)),
    ...kit('B'),
  },
};

export const BGM_SECTOR3: TrackData = {
  id: 'bgm_sector3',
  title: 'Iron Rails Ablaze',
  bpm: 146,
  stepsPerBar: 16,
  key: 'F# Phrygian',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
