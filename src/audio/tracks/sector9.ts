/**
 * Sector 9 — "Iron Bastion" armored fortress march FM-rock.
 *
 * `bgm_sector9` — "Iron Bastion": 158 BPM in 4/4, F# minor (with E# leading-tone cadence).
 *   2-bar armored klaxon intro (timpani + anvil + power-chord hits + brass warning) → 8-bar A
 *   section: relentless 16th overdrive siege march, tactical military lead, 3-3-2 power-chord
 *   crunch and harmony brass over heavy anvil-punctuated snares → 8-bar B section where
 *   `channelPatches` elevate the lead to shred, crunch to fanfare brass and harmony to a
 *   shimmering pad for the fortress breach.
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
/** Mid register: C3..B3. */
const midLo = (root: string): number => pitchIn(root, 48);

/** F# minor pitch classes with harmonic leading tone (F# G# A B C# D E F). */
const SCALE_PC: ReadonlySet<number> = new Set([6, 8, 9, 11, 1, 2, 4, 5]);

function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Relentless 16th fortress siege bass. */
function siegeBass(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! ${lo} ${lo} . ${lo} ${lo} . ${hi} . ${lo} ${lo} . ${fifth} ${low} ${lo} .`;
}

/** Fortress brake bar. */
function siegeBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${lo} ${hi} . ${fifth} . ${low} . ${fifth} ${low} ${lo} ${lo} - - -`;
}

/** Heavy 3-3-2 power-chord chug. */
const crunch332 = (root: string): string => {
  const c = n(chordLo(root));
  return `${c}! - . ${c}! - . ${c} - ${c}! - . ${c}! - . ${c} .`;
};

/** Fanfare stab. */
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
  g: { patch: 'snare_fm', note: 55, vel: 0.42 },
  T: { patch: 'timpani_sub', note: 36, vel: 1 },
  t: { patch: 'timpani_sub', note: 48, vel: 0.72 },
  a: { patch: 'anvil_clang', note: 66, vel: 0.72 },
  A: { patch: 'anvil_clang', note: 73, vel: 0.92 },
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
  { channel: 1, patch: 'lead_tactical', volume: 0.88, pan: -0.08 },
  { channel: 2, patch: 'chord_crunch', volume: 0.65, pan: 0.28 },
  { channel: 3, patch: 'brass_harmony', volume: 0.75, pan: -0.28 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.92, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const KICK_A = 'k! . k . k . k . k! . k . k . k k';
const KICK_B = 'k! k . k k . k . k! k . k k . k k';
const KICK_FILL = 'k k k k k k k k k k k k k k k k';
const SNARE_A = '. . . . s . . a . . . . s . g .';
const SNARE_B = '. . . . s . a . T . . . s . a A';
const SNARE_FILL = 's . s . s s . s s s s s A! A! A! A!';
const HATS_A = 'H . h . S . h . H . h . S . h h';
const HATS_B = 'H h h h S h h h H h h h S h o h';
const HATS_CRASH = 'C . h . S . h . H . h . S . h h';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

function bastionKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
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
// Intro — armored klaxon
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_bastion',
  bars: 2,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    0: join(
      'F#2! - F#2 - F#2 - F#2 - E2 - E2 - F#2 - F#2 -',
      'D2! - D2 - D2 - D2 - C#2 - C#2 - C#2 - C#2 -',
    ),
    1: join(
      'F#5! - - - . . . . C#5! - - - E5 - - -',
      'D5! - - - A4 - - - C#5! - - - F5 - - -',
    ),
    2: join(crunch332('F#'), crunch332('C#')),
    3: join(
      'A4! - - - . . . . G#4! - - - B4 - - -',
      'F#4! - - - D4 - - - G#4! - - - C#5 - - -',
    ),
    4: join(
      'k! . . . k . k . k! . . . k . k .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'A! . . . T . . . A! . . . s . . .',
      's . s . s s . s s s s s A! A! A! A!',
    ),
    6: join(
      'C . h . h . h . H . h . h h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — F#-minor siege march
// ---------------------------------------------------------------------------

const A_ROOTS = ['F#', 'F#', 'D', 'E', 'F#', 'B', 'D', 'C#'] as const;

const A_LEAD = [
  'F#5! - F#5 - A5 - F#5 - E5 - C#5 - F#5 - - -',
  'F#5 - G#5 - A5 - B5 - A5 - G#5 - F#5 - E5 -',
  'D5! - - - F#5 - - - A5 - - - G#5 - F#5 -',
  'E5! - - - G#5 - - - B5 - A5 - G#5 - E5 -',
  'F#5! - C#5 - F#5 - A5 - C#6 - B5 - A5 - G#5 -',
  'B5! - - - A5 - - - F#5 - - - D5 - B4 -',
  'D5 - F#5 - A5 - D6 - C#6 - B5 - A5 - F#5 -',
  'C#6! - - - - - - - G#5 - - - F5 - - -',
];

const A_HARM = [
  'C#5 - - - - - - - A4 - - - C#5 - - -',
  'C#5 - - - E5 - - - C#5 - - - B4 - - -',
  'A4 - - - D5 - - - F#5 - - - - - - -',
  'B4 - - - E5 - - - G#5 - - - - - - -',
  'C#5 - - - F#5 - - - A5 - - - E5 - - -',
  'F#5 - - - D5 - - - B4 - - - - - - -',
  'A4 - - - D5 - - - F#5 - - - D5 - - -',
  'G#5 - - - - - - - F5 - - - C#5 - - -',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_citadel_wall',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? siegeBrake(r) : siegeBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(crunch332)),
    3: join(...A_HARM),
    ...bastionKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — fortress breach
// ---------------------------------------------------------------------------

const B_ROOTS = ['A', 'E', 'F#', 'D', 'A', 'B', 'D', 'C#'] as const;

const B_LEAD = [
  'A5! - - - C#6 - - - E6 - D6 - C#6 - A5 -',
  'B5! - - - G#5 - - - E5 - G#5 - B5 - E6 -',
  'F#5! - A5 - C#6 - F#6 - E6 - C#6 - A5 - F#5 -',
  'D6! - - - A5 - - - F#5 - A5 - D6 - C#6 -',
  'A5! - C#6 - E6 - - - C#6 - A5 - E5 - A5 -',
  'B5! - - - D6 - - - F#6 - D6 - B5 - F#5 -',
  'D6 - C#6 - B5 - A5 - F#5 - A5 - B5 - D6 -',
  'C#6! - - - - - - - G#5 - F5 - C#5 - - -',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_breach',
  bars: 8,
  channelPatches: { 1: 'lead_shred', 2: 'brass_fanfare', 3: 'pad_shimmer' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? siegeBrake(r) : siegeBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_ROOTS.map(stab)),
    3: join(...B_ROOTS.map(padHold)),
    ...bastionKit('B'),
  },
};

export const BGM_SECTOR9: TrackData = {
  id: 'bgm_sector9',
  title: 'Iron Bastion',
  bpm: 158,
  stepsPerBar: 16,
  key: 'F# minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
