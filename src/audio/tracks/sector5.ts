/**
 * Sector 5 — "Frostbound Perimeter" crystalline arctic synth-rock.
 *
 * `bgm_sector5` — "Frostbound Perimeter": 138 BPM in 4/4, C# Dorian (C# D# E F# G# A# B).
 *   4-bar glacial intro (timpani build + crystalline bell arpeggios + shredding freeze lead)
 *   → 8-bar A section: driving frosty overdrive bass, shred lead, sparkling `bell_arctic`
 *   16th arpeggios and a shimmering pad over crisp kick / snare / PSG-hat drive → 8-bar aurora
 *   B section where `channelPatches` hand the lead to fanfare brass, the bells to a second
 *   shred line and the pad to crystalline bells.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);

/** C# Dorian pitch classes (C# D# E F# G# A# B). */
const SCALE_PC: ReadonlySet<number> = new Set([1, 3, 4, 6, 8, 10, 11]);

/** Snap a MIDI number to the nearest in-scale tone (prefers upward on ties). */
function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Driving frosty 16th bass: pump, pump, octave, pump, fifth, b7, pump. */
function frostBass(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, b7] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! ${lo} ${lo} . ${lo} ${lo} . ${hi} . ${lo} . ${lo} ${fifth} ${b7} ${lo} .`;
}

/** Brake bar: pump, octave, fifth, b7, fifth, b7, root held. */
function frostBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, b7] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${hi} . ${fifth} . ${b7} . ${fifth} . ${b7} . ${lo} - ${lo} -`;
}

/** Crystalline 16th bell arpeggio (×5 cells + octave crown). */
function bellRun(a: string, b: string, c: string, d: string): string {
  return `${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${d}`;
}

/** Whole-bar pad. */
const padHold = (note: string): string => `${note} - - - - - - - - - - - - - - -`;

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
  T: { patch: 'timpani_sub', note: 36, vel: 1 },
  t: { patch: 'timpani_sub', note: 48, vel: 0.7 },
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.5 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.75 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.85 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.85, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.85, pan: 0.06 },
  { channel: 2, patch: 'bell_arctic', volume: 0.75, pan: 0.35 },
  { channel: 3, patch: 'pad_shimmer', volume: 0.7, pan: -0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

// ---------------------------------------------------------------------------
// Drums — crisp glacial drive
// ---------------------------------------------------------------------------

const KICK_A = 'k! . k . k . k . k! . k . k . k k';
const KICK_B = 'k! . k k . k k . k! . k k . k k k';
const KICK_FILL = 'k k k k k k k k k k k k k k k k';
const SNARE_A = '. . . . s . . . . . . . s . g .';
const SNARE_B = '. . . . s . . g . . s . s . g .';
const SNARE_FILL = '. . . . s . s . s s s s s! s! s! s!';
const HATS_A = 'H . h . H . h . H . h . H h h h';
const HATS_B = 'H . h . H . h . H . h . H h o h';
const HATS_CRASH = 'C . h . H . h . H . h . H h h h';
const HATS_FILL = 'H . h . H h h h C . . . . . . .';

/** Eight bars of drums: crash on bar 1, fill on bar 8. */
function frostKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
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
// Intro — glacial build: timpani, bells and a freeze lead
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_glacier',
  bars: 4,
  patterns: {
    0: join(
      'C#2! - C#2 - C#2 - C#2 - C#2 - C#2 - C#2 - C#2 -',
      'C#2 - C#2 - C#2 - C#2 - C#2 - C#2 - C#2 - C#2 -',
      'E2 - E2 - E2 - E2 - F#2 - F#2 - F#2 - F#2 -',
      'G#2 - G#2 - G#2 - G#2 - B1 - B1 - C#2 - C#2 -',
    ),
    1: join(
      'G#4 - - - - - - - E4 - - - - - - -',
      'F#4 - - - - - - - D#4 - - - - - - -',
      'E4 - - - - - - - G#4 - - - - - - -',
      'B4 - - - - - - - C#5 - - - - - - -',
    ),
    2: join(
      bellRun('C#5', 'E5', 'G#5', 'B5'),
      bellRun('C#5', 'E5', 'G#5', 'C#6'),
      bellRun('E5', 'G#5', 'B5', 'E6'),
      bellRun('F#5', 'A#5', 'C#6', 'F#6'),
    ),
    3: join(padHold('C#4'), padHold('C#4'), padHold('E4'), padHold('F#4')),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . k .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'T! . . . . . . . T . . . . . . .',
      'T! . . . . . t . T . . . . . t .',
      'T! . . t . . t . T . . t . . t .',
      's . s . s . s . s s s s s! s! s! s!',
    ),
    6: join(
      'H . . . h . . . H . . . h . h .',
      'H . h . h . h . H . h . h h h h',
      'H h h h H h h h H h h h H h h h',
      'H h h h H h h h H h h h H h h h',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — frost drive + sparkling bells
// ---------------------------------------------------------------------------

const A_ROOTS = ['C#', 'F#', 'G#', 'C#', 'E', 'F#', 'G#', 'C#'] as const;

const A_LEAD = [
  'G#4! - G#4 A#4 - G#4 - . E4 - - - D#4 - E4 -',
  'F#4 - F#4 - G#4 - A#4 - B4 - A#4 - G#4 - F#4 -',
  'E4! - E4 F#4 - E4 - . C#4 - - - D#4 - E4 -',
  'D#4 - D#4 - E4 - F#4 - G#4 - F#4 - E4 - D#4 -',
  'C#5 - - - B4 - - - G#4 - - - E4 - F#4 -',
  'E5 - - - B4 - - - G#4 - - - E4 - - -',
  'F#4 G#4 A#4 B4 C#5 B4 A#4 G#4 F#4 - E4 - D#4 - E4 -',
  'G#4 - - - - - - - E4 - F#4 - G#4 - A#4 -',
];

const A_BELLS: Readonly<Record<string, string>> = {
  'C#': bellRun('C#5', 'E5', 'G#5', 'B5'),
  'F#': bellRun('F#5', 'A#5', 'C#6', 'F#6'),
  'G#': bellRun('G#4', 'B4', 'D#5', 'G#5'),
  E: bellRun('E5', 'G#5', 'B5', 'E6'),
};

const A_PAD: Readonly<Record<string, string>> = {
  'C#': padHold('G#4'),
  'F#': padHold('C#5'),
  'G#': padHold('D#5'),
  E: padHold('B4'),
};

const A_SECTION: TrackSection = {
  name: 'loop_A_perimeter',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? frostBrake(r) : frostBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map((r) => A_BELLS[r] as string)),
    3: join(...A_ROOTS.map((r) => A_PAD[r] as string)),
    ...frostKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — aurora lift: brass lead, second shred, bell pad
// ---------------------------------------------------------------------------

const B_ROOTS = ['A#', 'G#', 'F#', 'E', 'C#', 'F#', 'G#', 'G#'] as const;

const B_LEAD = [
  'A#4 - - - G#4 - A#4 - B4 - - - A#4 - G#4 -',
  'G#4 - - - E4 - G#4 - B4 - - - D#5 - B4 -',
  'F#4 - - - E4 - F#4 - A#4 - - - G#4 - F#4 -',
  'E4 - - - B4 - - - G#4 - - - E4 - - -',
  'C#5 - - - B4 - G#4 - E4 - - - D#4 - E4 -',
  'F#4 - - - A#4 - - - C#5 - - - F#5 - - -',
  'G#4 - - - B4 - - - D#5 - - - G#5 - - -',
  'G#4 - A#4 - B4 - C#5 - D#5 - C#5 - B4 - A#4 -',
];

const B_COUNTER = [
  '. . . . C#5 . . . . . . . E5 . F#5 .',
  'E5 . . . B4 . . . . . . . G#4 . A#4 .',
  '. . . . A#4 . . . . . . . C#5 . D#5 .',
  'B4 . . . G#4 . . . E4 . . . B4 . . .',
  'G#4 . A#4 . B4 . . . C#5 . . . E5 . D#5 .',
  'C#5 . . . A#4 . . . F#4 . . . A#4 . B4 .',
  'B4 . . . D#5 . . . G#5 . . . D#5 . B4 .',
  'G#5 . F#5 . E5 . D#5 . C#5 . B4 . A#4 . G#4 .',
];

const B_BELLS: Readonly<Record<string, string>> = {
  'A#': bellRun('A#4', 'C#5', 'E5', 'A#5'),
  'G#': bellRun('G#4', 'B4', 'D#5', 'G#5'),
  'F#': bellRun('F#4', 'A#4', 'C#5', 'F#5'),
  E: bellRun('E4', 'G#4', 'B4', 'E5'),
  'C#': bellRun('C#5', 'E5', 'G#5', 'C#6'),
};

const B_SECTION: TrackSection = {
  name: 'loop_B_aurora',
  bars: 8,
  channelPatches: { 1: 'brass_fanfare', 2: 'lead_shred', 3: 'bell_arctic' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? frostBrake(r) : frostBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_COUNTER),
    3: join(...B_ROOTS.map((r) => B_BELLS[r] as string)),
    ...frostKit('B'),
  },
};

export const BGM_SECTOR5: TrackData = {
  id: 'bgm_sector5',
  title: 'Frostbound Perimeter',
  bpm: 138,
  stepsPerBar: 16,
  key: 'C# Dorian',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
