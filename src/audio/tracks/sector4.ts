/**
 * Sector 4 — "Scorched Dune Bastion" desert FM-rock.
 *
 * `bgm_sector4` — "Mirage Caravan": 142 BPM in 4/4, E Phrygian dominant (E F G# A B C D — Hijaz).
 *   2-bar sirocco intro (timpani tom build, reed cadenza, brass calls) → 8-bar A section: Hijaz
 *   overdrive bass walk (E–F–G#), twin-lead interplay where the desert reed sings a bar and the
 *   naval horn answers, low brass stabs and driving tom rhythms under a metal-shaker PSG pulse →
 *   8-bar B section where `channelPatches` swap the twin leads (horn sings, reed answers) and lift
 *   the brass stabs into a shimmering pad.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Low brass / pad register: A3..G#4. */
const midLo = (root: string): number => pitchIn(root, 57);

/** E Phrygian dominant pitch classes (E F G# A B C D). */
const SCALE_PC: ReadonlySet<number> = new Set([4, 5, 8, 9, 11, 0, 2]);

/** Snap a MIDI number to the nearest in-scale tone (prefers upward on ties). */
function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** [2nd, 3rd] tetrachord intervals per root: Hijaz (1, 4) on E / F, minor (2, 3) or major (2, 4) elsewhere. */
const TETRA: Readonly<Record<string, readonly [number, number]>> = {
  E: [1, 4],
  F: [2, 4],
  D: [2, 3],
  C: [2, 4],
  A: [2, 3],
  B: [1, 3],
};

/** Desert bass walk: root, 2nd, 3rd, root · root, 5th, b7, root (every tone snapped into the Hijaz scale). */
function hijazBass(root: string): string {
  const b = bassLo(root);
  const [sec, third] = TETRA[root] ?? [2, 3];
  const lo = n(b);
  const [s, t, fifth, b7] = [scaleNote(b + sec), scaleNote(b + third), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${lo} ${s} . ${t} . ${lo} . ${lo} - ${fifth} . ${b7} . ${lo}`;
}

/** Turnaround: root, octave, 5th, b7, 5th, 2nd, root held. */
function hijazTurn(root: string): string {
  const b = bassLo(root);
  const [sec] = TETRA[root] ?? [2, 3];
  const [lo, hi] = [n(b), n(b + 12)];
  const [fifth, b7, s] = [scaleNote(b + 7), scaleNote(b - 2), scaleNote(b + sec)];
  return `${lo}! . ${hi} . ${fifth} . ${b7} . ${fifth} . ${s} . ${lo} - ${lo} -`;
}

/** Low brass stab on beats 1 and 3. */
const stab = (root: string): string => {
  const r = n(midLo(root) - 12);
  return `${r}! - - . . . . . ${r} - - . . . . .`;
};

/** Whole-bar pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_TOM = {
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
  m: { patch: 'psg_metal', note: 60, vel: 0.7 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.85, pan: 0 },
  { channel: 1, patch: 'reed_phrygian', volume: 1.05, pan: -0.15 },
  { channel: 2, patch: 'horn_naval', volume: 0.9, pan: 0.2 },
  { channel: 3, patch: 'brass_harmony', volume: 0.55, pan: -0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_TOM },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

// ---------------------------------------------------------------------------
// Drums — driving toms + metal shaker
// ---------------------------------------------------------------------------

const KICK_A = 'k! . . k . k . . k! . . k . k . .';
const KICK_B = 'k! . k . k . k . k! . k . k . k .';
const KICK_FILL = 'k . k . k . k . k k k k k k k k';
const TOMS_A = 'T! . T . t . T . s! . T . t . T .';
const TOMS_B = 'T! . T . t . T . s! . t . T . t s!';
const TOMS_FILL = 'T! . T . t . T . s! s! T . t t s! s!';
const HATS_A = 'H . h . H . h . H . h . H h h h';
const HATS_B = 'H . h . m . h . H . h . m h o h';
const HATS_METAL = 'H . h . m . h . H . h . m h h h';
const HATS_CRASH = 'C . h . H . h . H . h . H h h h';
const HATS_FILL = 'H . h . H h h h C . . . . . . .';

/** Eight bars of drums (`B` = rolling tom drive): crash on bar 1, shaker-metal on odd bars, fills on bars 4 and 8. */
function kit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const t: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const fill = b === 3 || b === 7;
    k.push(b === 7 ? KICK_FILL : variant === 'A' ? KICK_A : KICK_B);
    t.push(fill ? TOMS_FILL : variant === 'A' ? TOMS_A : TOMS_B);
    h.push(b === 7 ? HATS_FILL : b === 0 ? HATS_CRASH : b % 2 === 1 ? HATS_METAL : variant === 'A' ? HATS_A : HATS_B);
  }
  return { 4: join(...k), 5: join(...t), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — sirocco: timpani build, reed cadenza, brass call
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_sirocco',
  bars: 2,
  patterns: {
    0: join(
      'E2! - - - - - - - E2 - F2 - G#2 - - -',
      'E2 - - - E2 - - - B1 - - - E2 F2 E2 B1',
    ),
    1: join(
      'B4 - - - - - - - G#4 - - - - - - -',
      'A4 - - G#4 - - F4 - - E4 - - - - - -',
    ),
    2: join(
      'E4 - - - - - - - B3 - - - - - - -',
      '. . . . . . . . G#4 - - - - - - -',
    ),
    3: join(
      'B3 - - - - - - - E3 - - - - - - -',
      '. . . . . . . . E4 - - - - - - -',
    ),
    4: join(
      'k! . . . . . k . k . . . k . . .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'T! . . . t . . . T! . . . t . t .',
      'T . t . T . t . s s s s s! s! s! s!',
    ),
    6: join(
      'C . . . m . . . C . . . m . h .',
      'H h h h H h h h H h h h H h h h',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — twin-lead interplay (reed sings, horn answers)
// ---------------------------------------------------------------------------

const A_ROOTS = ['E', 'F', 'E', 'E', 'D', 'C', 'D', 'E'] as const;

const A_REED = [
  'E4 - - F4 - - E4 - - B4 - - - - - -',
  'C5 - - B4 - - A4 - - F4 - - G#4 - A4 -',
  'G#4 - - A4 - - B4 - - G#4 - - E4 - - -',
  'B4 - - - - A4 - - G#4 - - F4 - E4 - -',
  'D5 - - C5 - - A4 - - F4 - - D4 - - -',
  'C5 - - - - E5 - - D5 - - C5 - A4 - -',
  'D5 - - - - F5 - - E5 - - D5 - C5 - -',
  'E5 - - B4 - - G#4 - - F4 - E4 - - - -',
];

const A_HORN = [
  '. . . . . . . . B4 - - G#4 - - E4 -',
  'C4 - - - - - - - . . . . C4 - D4 -',
  'E4 - - - - - - - . . . . G#4 - B4 -',
  '. . . . . . . . . . . E4 - F4 G#4 -',
  'D4 - - - - - - - A4 - - - F4 - - -',
  'C4 - - - - - - - E4 - - - D4 - - -',
  '. . . . . . . . D4 - - - F4 - - -',
  'E4 - - - - - - - - - - - - - - -',
];

const A_STAB: Readonly<Record<string, string>> = {
  E: stab('E'),
  F: stab('F'),
  D: stab('D'),
  C: stab('C'),
};

const A_SECTION: TrackSection = {
  name: 'loop_A_caravan',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 6 ? hijazTurn(r) : hijazBass(r)))),
    1: join(...A_REED),
    2: join(...A_HORN),
    3: join(...A_ROOTS.map((r) => A_STAB[r] as string)),
    ...kit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — leads swap (horn sings, reed answers), shimmer pad
// ---------------------------------------------------------------------------

const B_ROOTS = ['A', 'D', 'E', 'E', 'F', 'E', 'D', 'E'] as const;

const B_HORN = [
  'A4 - - - - - - - C5 - - - D5 - - -',
  'D5 - - - - - - - F5 - - - E5 - - -',
  'E5 - - - - - - - B4 - - - G#4 - - -',
  'E5 - - D5 - - C5 - - B4 - - A4 - G#4 -',
  'F5 - - - - - - - E5 - - - D5 - - -',
  'E5 - - - - - - - G#5 - - - B5 - - -',
  'A5 - - - - - - - F5 - - - D5 - - -',
  'E5 - - - - - - - - - - - - - - -',
];

const B_REED = [
  '. . . . . . . . E4 - - - C4 - D4 -',
  'D4 - - - - - - - . . . . A4 - - -',
  '. . . . . . . . B4 - - - G#4 - - -',
  '. . . . . . . . E4 - F4 - G#4 - B4 -',
  'C4 - - - - - - - . . . . C5 - - -',
  '. . . . . . . . B4 - - - E5 - - -',
  'D4 - - - - - - - F4 - - - A4 - - -',
  '. . . . . . . . B4 - G#4 - F4 - E4 -',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_mirage',
  bars: 8,
  channelPatches: { 1: 'horn_naval', 2: 'reed_phrygian', 3: 'pad_shimmer' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? hijazTurn(r) : hijazBass(r)))),
    1: join(...B_HORN),
    2: join(...B_REED),
    3: join(...B_ROOTS.map(padHold)),
    ...kit('B'),
  },
};

export const BGM_SECTOR4: TrackData = {
  id: 'bgm_sector4',
  title: 'Mirage Caravan',
  bpm: 142,
  stepsPerBar: 16,
  key: 'E Phrygian dominant',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
