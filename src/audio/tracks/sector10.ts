/**
 * Sector 10 — "Apex Overlord" final-stage stratosphere climax FM-rock.
 *
 * `bgm_sector10` — "Stratosphere Apex": 162 BPM in 4/4, D minor lifting into F major — an
 *   high-altitude callback to Sector 1's heroic D minor key at maximum velocity. 4-bar orbital
 *   launch intro (timpani ascent + twin brass proclamation + crystalline starlight bells) →
 *   8-bar A section: blistering 16th overdrive velocity bass, triumphant shred lead anthem,
 *   fanfare brass stabs and starlight bell arpeggios → 8-bar B section where `channelPatches`
 *   shift bass to slap, brass to a second heroic twin-lead and bells to a soaring shimmer pad.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Mid register: C3..B3. */
const midLo = (root: string): number => pitchIn(root, 48);

/** D minor / F major pitch classes with harmonic leading tone (D E F G A Bb C C#). */
const SCALE_PC: ReadonlySet<number> = new Set([2, 4, 5, 7, 9, 10, 0, 1]);

function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** High-velocity 16th apex bass. */
function apexBass(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! ${lo} ${hi} . ${lo} ${lo} ${fifth} . ${lo}! ${lo} ${hi} . ${fifth} ${low} ${lo} .`;
}

/** Apex brake bar. */
function apexBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${hi} . ${fifth} . ${low} . ${lo} ${lo} ${fifth} ${hi} ${lo} - - -`;
}

/** Syncopated fanfare stab. */
const stab = (root: string): string => {
  const r = n(midLo(root));
  return `${r}! - - - . . . . . ${r} - - . ${r} - -`;
};

/** Whole-bar pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

/** Starlight 16th bell arpeggio. */
function starBell(a: string, b: string, c: string, d: string): string {
  return `${a} ${b} ${c} ${d} ${c} ${b} ${a} ${b} ${a} ${b} ${c} ${d} ${c} ${b} ${c} ${d}`;
}

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.42 },
  T: { patch: 'timpani_sub', note: 36, vel: 1 },
  t: { patch: 'timpani_sub', note: 48, vel: 0.72 },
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
  { channel: 1, patch: 'lead_shred', volume: 0.88, pan: -0.1 },
  { channel: 2, patch: 'brass_fanfare', volume: 0.78, pan: 0.22 },
  { channel: 3, patch: 'bell_arctic', volume: 0.65, pan: -0.25 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const KICK_A = 'k! . k . k . k . k! . k . k . k k';
const KICK_B = 'k! k . k k . k . k! k . k k . k k';
const KICK_FILL = 'k k k k k k k k k k k k k k k k';
const SNARE_A = '. . . . s . . g . . . . s . g .';
const SNARE_B = '. . . . s . . g . . s . s . g .';
const SNARE_FILL = 's . s . s s . s s s s s s! s! s! s!';
const HATS_A = 'H . h . S . h . H . h . S . o h';
const HATS_B = 'H h h h S h h h H h h h S h o h';
const HATS_CRASH = 'C . h . S . h . H . h . S . o h';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

function apexKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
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
// Intro — orbital launch
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_apex',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    0: join(
      'D2! - D2 - D2 - D2 - D2 - D2 - D2 - D2 -',
      'Bb1! - Bb1 - Bb1 - Bb1 - C2 - C2 - C2 - C2 -',
      'D2! - D2 - D2 - D2 - F2 - F2 - G2 - G2 -',
      'A2! - A2 - A2 - A2 - A2 - A2 - A2 - A2 -',
    ),
    1: join(
      'D5! - - - - - - - A5 - - - - - - -',
      'Bb5! - - - - - - - G5 - - - C6 - - -',
      'A5! - - - F5 - - - D5 - F5 - A5 - G5 -',
      'A5! - - - - - - - C#6 - - - A5 - - -',
    ),
    2: join(
      'A4! - - - - - - - F5 - - - - - - -',
      'F5! - - - - - - - E5 - - - G5 - - -',
      'F5! - - - D5 - - - A4 - D5 - F5 - E5 -',
      'E5! - - - - - - - G5 - - - E5 - - -',
    ),
    3: join(
      starBell('D5', 'F5', 'A5', 'D6'),
      starBell('Bb4', 'D5', 'F5', 'Bb5'),
      starBell('D5', 'F5', 'A5', 'D6'),
      starBell('A4', 'C#5', 'E5', 'A5'),
    ),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . k . k . k! . . . k . k .',
      'k! . k . k! . k . k! . k . k . k .',
      'k k k k k k k k k k k k k k k k',
    ),
    5: join(
      'T! . . . . . t . T . . . . . t .',
      'T! . . t . . t . T . . t . . t .',
      'T! . t . T . t . s . s . s . s .',
      's . s . s s . s s s s s s! s! s! s!',
    ),
    6: join(
      'H . . . h . . . H . . . h . h .',
      'H . h . h . h . H . h . h h h h',
      'H h h h H h h h H h h h H h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — D-minor stratosphere velocity
// ---------------------------------------------------------------------------

const A_ROOTS = ['D', 'D', 'Bb', 'C', 'D', 'G', 'Bb', 'A'] as const;

const A_LEAD = [
  'D5! - F5 - A5 - D6 - C6 - A5 - F5 - A5 -',
  'D6 - - - C6 - Bb5 - A5 - G5 - F5 - E5 -',
  'Bb5! - - - A5 - G5 - F5 - - - D5 - F5 -',
  'C6! - - - Bb5 - A5 - G5 - - - E5 - G5 -',
  'D6! - - - A5 - - - F5 - A5 - D6 - E6 -',
  'G5! - Bb5 - D6 - - - C6 - Bb5 - A5 - G5 -',
  'Bb5 - - - A5 - G5 - F5 - G5 - A5 - Bb5 -',
  'A5! - - - - - - - E5 - G5 - A5 - C#6 -',
];

const A_BELLS: Readonly<Record<string, string>> = {
  D: starBell('D5', 'F5', 'A5', 'D6'),
  Bb: starBell('Bb4', 'D5', 'F5', 'Bb5'),
  C: starBell('C5', 'E5', 'G5', 'C6'),
  G: starBell('G4', 'Bb4', 'D5', 'G5'),
  A: starBell('A4', 'C#5', 'E5', 'A5'),
};

const A_SECTION: TrackSection = {
  name: 'loop_A_stratosphere',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? apexBrake(r) : apexBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(stab)),
    3: join(...A_ROOTS.map((r) => A_BELLS[r] as string)),
    ...apexKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — F-major heroic twin-lead climax
// ---------------------------------------------------------------------------

const B_ROOTS = ['F', 'C', 'Bb', 'C', 'F', 'D', 'Bb', 'A'] as const;

const B_LEAD_1 = [
  'F5! - A5 - C6 - F6 - E6 - C6 - A5 - C6 -',
  'E6! - - - C6 - - - G5 - C6 - E6 - G6 -',
  'D6! - - - Bb5 - - - F5 - Bb5 - D6 - F6 -',
  'E6 - D6 - C6 - Bb5 - A5 - G5 - C6 - E6 -',
  'F6! - - - C6 - - - A5 - C6 - F6 - G6 -',
  'D6! - - - A5 - - - F5 - A5 - D6 - C6 -',
  'Bb5 - D6 - F6 - D6 - Bb5 - D6 - F6 - G6 -',
  'A6! - - - - - - - E6 - C#6 - A5 - - -',
];

const B_LEAD_2 = [
  'C5! - F5 - A5 - C6 - C6 - A5 - F5 - A5 -',
  'C6! - - - G5 - - - E5 - G5 - C6 - E6 -',
  'Bb5! - - - F5 - - - D5 - F5 - Bb5 - D6 -',
  'C6 - Bb5 - G5 - G5 - F5 - E5 - G5 - C6 -',
  'C6! - - - A5 - - - F5 - A5 - C6 - E6 -',
  'A5! - - - F5 - - - D5 - F5 - A5 - A5 -',
  'F5 - Bb5 - D6 - Bb5 - F5 - Bb5 - D6 - E6 -',
  'E6! - - - - - - - C#6 - A5 - E5 - - -',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_overlord_approach',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'lead_heroic', 3: 'pad_shimmer' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? apexBrake(r) : apexBass(r)))),
    1: join(...B_LEAD_1),
    2: join(...B_LEAD_2),
    3: join(...B_ROOTS.map(padHold)),
    ...apexKit('B'),
  },
};

export const BGM_SECTOR10: TrackData = {
  id: 'bgm_sector10',
  title: 'Stratosphere Apex',
  bpm: 162,
  stepsPerBar: 16,
  key: 'D minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
