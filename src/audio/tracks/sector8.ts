/**
 * Sector 8 — "Tempest Trench" storm-sea maritime FM-rock.
 *
 * `bgm_sector8` — "Tempest Armada": 154 BPM in 4/4, A minor lifting into C major for the squall
 *   chorus. 4-bar storm-surge intro (timpani swell + naval horn fanfare + shred counter-call) →
 *   8-bar A section: galloping slap bass, soaring heroic maritime lead, naval horn counter-theme
 *   and stormy shimmer pad over rolling maritime toms → 8-bar B section where `channelPatches`
 *   shift bass to overdrive, lead to shred and pad to crystalline lightning bell arpeggios.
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

/** A natural minor / C major pitch classes (A B C D E F G). */
const SCALE_PC: ReadonlySet<number> = new Set([9, 11, 0, 2, 4, 5, 7]);

function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Galloping storm-sea bassline. */
function tempestGallop(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${lo} ${lo} ${hi} . ${lo} ${lo} ${fifth} . ${lo} ${lo} ${low} . ${lo} .`;
}

/** Tempest brake bar. */
function tempestBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${hi} . ${fifth} . ${low} . ${lo} ${lo} ${fifth} ${hi} ${lo} - - -`;
}

/** Whole-bar storm pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

/** Lightning 16th bell arpeggio. */
function stormBell(a: string, b: string, c: string, d: string): string {
  return `${a} ${b} ${c} ${d} ${a} ${b} ${c} ${d} ${a} ${b} ${c} ${d} ${c} ${b} ${a} ${b}`;
}

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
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
  { channel: 0, patch: 'bass_slap', volume: 0.88, pan: 0 },
  { channel: 1, patch: 'lead_heroic', volume: 0.88, pan: -0.1 },
  { channel: 2, patch: 'horn_naval', volume: 0.78, pan: 0.25 },
  { channel: 3, patch: 'pad_shimmer', volume: 0.68, pan: -0.28 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const KICK_A = 'k! . . k k . k . k! . . k k . k k';
const KICK_B = 'k! k . k k . k . k! k . k k . k k';
const KICK_FILL = 'k k k k k k k k k k k k k k k k';
const SNARE_A = '. . . . s . . t T . . . s . g .';
const SNARE_B = '. . . . s . g . T . t . s . s g';
const SNARE_FILL = 'T . t . s . s . s s s s s! s! s! s!';
const HATS_A = 'H . h h S . h . H . h h S . o h';
const HATS_B = 'H h h h S h h h H h h h S h o h';
const HATS_CRASH = 'C . h h S . h . H . h h S . o h';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

function tempestKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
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
// Intro — storm surge
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_storm',
  bars: 4,
  channelPatches: { 1: 'lead_shred' },
  patterns: {
    0: join(
      'A1! - A1 - A1 - A1 - A1 - A1 - A1 - A1 -',
      'F2! - F2 - F2 - F2 - G2 - G2 - G2 - G2 -',
      'A1! - A1 - A1 - A1 - C2 - C2 - D2 - D2 -',
      'E2! - E2 - E2 - E2 - E2 - E2 - E2 - E2 -',
    ),
    1: join(
      'A4 - C5 - E5 - A5 - . . . . . . . .',
      'F5 - E5 - D5 - C5 - G5 - F5 - E5 - D5 -',
      'A4 - C5 - E5 - G5 - A5 - G5 - E5 - C5 -',
      'E5! - - - - - - - B4 - D5 - E5 - G5 -',
    ),
    2: join(
      'A4! - - - - - - - E5 - - - - - - -',
      'F4! - - - - - - - G4 - - - - - - -',
      'A4! - - - C5 - - - D5 - - - - - - -',
      'E5! - - - - - - - B4 - - - - - - -',
    ),
    3: join(padHold('A'), padHold('F'), padHold('A'), padHold('E')),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . k . k . k! . . . k . k .',
      'k! . k . k! . k . k! . k . k . k .',
      'k . k . k . k . k k k k k k k k',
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
// A section — A-minor squall gallop
// ---------------------------------------------------------------------------

const A_ROOTS = ['A', 'A', 'F', 'G', 'A', 'C', 'D', 'E'] as const;

const A_LEAD = [
  'A5! - - G5 - E5 - . C5 - D5 - E5 - G5 -',
  'A5 - - - G5 - E5 - D5 - C5 - A4 - - -',
  'F5! - - - E5 - D5 - C5 - - - A4 - C5 -',
  'G5! - - - F5 - E5 - D5 - - - B4 - D5 -',
  'A5! - - - E5 - - - C5 - E5 - A5 - B5 -',
  'C6! - - - B5 - A5 - G5 - - - E5 - G5 -',
  'D5 - F5 - A5 - - - G5 - F5 - E5 - D5 -',
  'E5! - - - - - - - B4 - D5 - E5 - - -',
];

const A_HORN = [
  'E4 - - - - - - - C5 - - - - - - -',
  'E5 - - - - - - - C5 - - - A4 - - -',
  'A4 - - - C5 - - - F4 - - - - - - -',
  'B4 - - - D5 - - - G4 - - - - - - -',
  'C5 - - - - - - - E5 - - - - - - -',
  'G4 - - - C5 - - - E5 - - - - - - -',
  'F4 - - - A4 - - - D5 - - - - - - -',
  'G4 - - - - - - - E4 - - - - - - -',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_squall',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? tempestBrake(r) : tempestGallop(r)))),
    1: join(...A_LEAD),
    2: join(...A_HORN),
    3: join(...A_ROOTS.map(padHold)),
    ...tempestKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — C-major maelstrom break
// ---------------------------------------------------------------------------

const B_ROOTS = ['C', 'G', 'F', 'G', 'C', 'A', 'F', 'E'] as const;

const B_LEAD = [
  'C6! - B5 - G5 - E5 - C5 - E5 - G5 - C6 -',
  'B5! - - - G5 - - - D5 - G5 - B5 - D6 -',
  'A5! - - - F5 - - - C5 - F5 - A5 - C6 -',
  'B5 - A5 - G5 - F5 - E5 - D5 - G5 - B5 -',
  'C6! - - - E6 - - - D6 - C6 - B5 - G5 -',
  'A5! - - - C6 - - - B5 - A5 - E5 - C5 -',
  'F5 - A5 - C6 - A5 - F5 - A5 - C6 - D6 -',
  'E6! - - - - - - - B5 - G5 - E5 - - -',
];

const B_HORN = [
  'G4! - - - . . . . C5 - - - E5 - - -',
  'D5! - - - . . . . B4 - - - G4 - - -',
  'C5! - - - . . . . A4 - - - F4 - - -',
  'D5! - - - B4 - - - G4 - - - B4 - - -',
  'E5! - - - . . . . G5 - - - E5 - - -',
  'C5! - - - . . . . A4 - - - E4 - - -',
  'A4! - - - C5 - - - F5 - - - C5 - - -',
  'B4! - - - - - - - E4 - G4 - B4 - - -',
];

const B_BELLS: Readonly<Record<string, string>> = {
  C: stormBell('C5', 'E5', 'G5', 'C6'),
  G: stormBell('G4', 'B4', 'D5', 'G5'),
  F: stormBell('F4', 'A4', 'C5', 'F5'),
  A: stormBell('A4', 'C5', 'E5', 'A5'),
  E: stormBell('E4', 'G4', 'B4', 'E5'),
};

const B_SECTION: TrackSection = {
  name: 'loop_B_maelstrom',
  bars: 8,
  channelPatches: { 0: 'bass_overdrive', 1: 'lead_shred', 3: 'bell_arctic' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? tempestBrake(r) : tempestGallop(r)))),
    1: join(...B_LEAD),
    2: join(...B_HORN),
    3: join(...B_ROOTS.map((r) => B_BELLS[r] as string)),
    ...tempestKit('B'),
  },
};

export const BGM_SECTOR8: TrackData = {
  id: 'bgm_sector8',
  title: 'Tempest Armada',
  bpm: 154,
  stepsPerBar: 16,
  key: 'A minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
