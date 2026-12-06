/**
 * Sector 6 — "Sky Citadel" high-altitude heroic climax FM-rock.
 *
 * `bgm_sector6` — "Otakebi": 152 BPM in 4/4, E minor lifting into its relative G major for the
 *   triumph chorus. 4-bar ascent intro (timpani climb + orchestral brass call + shred answer)
 *   → 8-bar A section: soaring overdrive bass, shred lead anthem, orchestral brass stabs and a
 *   shimmering high-altitude pad over a driving kit → 8-bar B section where `channelPatches`
 *   hand the bass to the slap, the brass to a naval horn and the pad to fanfare brass for the
 *   final G-major ascent into the fortress.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Mid register for chord stabs and pads: C3..B3. */
const midLo = (root: string): number => pitchIn(root, 48);

/** E natural minor / G major pitch classes (E F# G A B C D). */
const SCALE_PC: ReadonlySet<number> = new Set([4, 6, 7, 9, 11, 0, 2]);

/** Snap a MIDI number to the nearest in-scale tone (prefers upward on ties). */
function scaleNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SCALE_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SCALE_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Skyward 16th bass: pump, pump, octave, pump, fifth, low neighbour, pump. */
function skyBass(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! ${lo} . ${lo} ${lo} . ${hi} . ${lo} . ${lo} ${fifth} . ${low} ${lo} .`;
}

/** Brake bar: pump, octave, fifth, low, fifth, low, root held. */
function skyBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), scaleNote(b + 7), scaleNote(b - 2)];
  return `${lo}! . ${hi} . ${fifth} . ${low} . ${fifth} . ${low} . ${lo} - ${lo} -`;
}

/** Syncopated brass stab: 1, the "and of 3", and a 4-and pickup. */
const stab = (root: string): string => {
  const r = n(midLo(root));
  return `${r}! - - - . . . . . ${r} - - . ${r} - -`;
};

/** Whole-bar pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

/** Fanfare brass pulse (three broad tones per bar). */
const brassPulse = (note: string): string => `${note}! - - - ${note} - - - ${note} - - - ${note} - - -`;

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
  { channel: 1, patch: 'lead_shred', volume: 0.85, pan: -0.08 },
  { channel: 2, patch: 'brass_fanfare', volume: 0.8, pan: 0.25 },
  { channel: 3, patch: 'pad_shimmer', volume: 0.7, pan: -0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

// ---------------------------------------------------------------------------
// Drums — high-altitude drive
// ---------------------------------------------------------------------------

const KICK_A = 'k! . k . k . k . k! . k . k . k k';
const KICK_B = 'k! k . k . k . k . k! k . k . k k';
const KICK_FILL = 'k k k k k k k k k k k k k k k k';
const SNARE_A = '. . . . s . . . . . . . s . g .';
const SNARE_B = '. . . . s . . g . . s . s . g .';
const SNARE_FILL = '. . . . s . s . s s s s s! s! s! s!';
const HATS_A = 'H . h . S . h . H . h . S . h h';
const HATS_B = 'H . h . S . h . H . h . S h o h';
const HATS_CRASH = 'C . h . S . h . H . h . S . h h';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

/** Eight bars of drums: crash on bar 1, fill on bar 8. */
function skyKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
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
// Intro — cloud ascent: timpani climb + brass call + shred answer
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_ascent',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    0: join(
      'E2! - E2 - E2 - E2 - E2 - E2 - E2 - E2 -',
      'E2 - E2 - E2 - E2 - E2 - E2 - E2 - E2 -',
      'G2 - G2 - G2 - G2 - A2 - A2 - B2 - B2 -',
      'B2 - B2 - B2 - B2 - B2 - B2 - B2 - B2 -',
    ),
    1: join(
      'E4 - - - - - - - B4 - - - - - - -',
      'E5 - - - - - - - D5 - - - - - - -',
      'B4 - - - E5 - - - G5 - - - F#5 - - -',
      'G5 - - - - - - - E5 - - - - - - -',
    ),
    2: join(
      'B3 - - - - - - - E4 - - - - - - -',
      'G4 - - - - - - - E4 - - - - - - -',
      'D4 - - - G4 - - - B4 - - - D5 - - -',
      'B4 - - - - - - - G4 - - - - - - -',
    ),
    3: join(padHold('E'), padHold('E'), padHold('G'), padHold('D')),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . . .',
      'k! . k . k! . k . k! . k . k . k .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'T! . . . . . . . T . . . . . . .',
      'T! . . . . . t . T . . . . . t .',
      'T! . . t . . t . T . . t . . t .',
      's . s . s s . s s s s s! s! s! s! s!',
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
// A section — E-minor citadel anthem
// ---------------------------------------------------------------------------

const A_ROOTS = ['E', 'G', 'A', 'E', 'E', 'C', 'D', 'B'] as const;

const A_LEAD = [
  'E5! - E5 F#5 - E5 - . B4 - - - D5 - E5 -',
  'G5 - - - F#5 - - - E5 - - - B4 - - -',
  'A4 - B4 - C5 - B4 - A4 - - - E5 - - -',
  'B4! - B4 - D5 - B4 - A4 - G4 - F#4 - G4 -',
  'E5 - - - B5 - - - A5 - G5 - F#5 - E5 -',
  'C5 - - - E5 - - - G5 - - - C6 - B5 -',
  'D5 - F#5 - A5 - - - D6 - - - C6 - A5 -',
  'B5 - - - - - - - F#5 - - - B4 - - -',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_citadel',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? skyBrake(r) : skyBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(stab)),
    3: join(...A_ROOTS.map(padHold)),
    ...skyKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — G-major triumph ascent
// ---------------------------------------------------------------------------

const B_ROOTS = ['G', 'G', 'C', 'D', 'G', 'E', 'C', 'D'] as const;

const B_LEAD = [
  'G5! - - G5 - - A5 - B5 - - - A5 - G5 -',
  'B5 - - - - - - - D6 - - - B5 - - -',
  'C6 - - - B5 - - - G5 - - - E5 - - -',
  'D6 - - - A5 - - - F#5 - - - D5 - - -',
  'G5 - - - B5 - - - D6 - - - G6 - - -',
  'E5 - - - G5 - - - B5 - - - E6 - - -',
  'C6 - B5 - G5 - - - E5 - G5 - C6 - - -',
  'D6 - - - - - - - D5 - F#5 - A5 - - -',
];

const B_HORN = [
  'B4 - - - - - - - D5 - - - - - - -',
  'D5 - - - - - - - G5 - - - - - - -',
  'E5 - - - - - - - C5 - - - - - - -',
  'F#5 - - - D5 - - - A4 - - - - - - -',
  'G5 - - - - - - - B4 - - - D5 - - -',
  'B4 - - - E5 - - - G5 - - - - - - -',
  'G5 - - - - - - - E5 - - - - - - -',
  'A4 - - - - - - - D5 - - - - - - -',
];

const B_BRASS_NOTE: Readonly<Record<string, string>> = { G: 'D5', C: 'E5', D: 'F#5', E: 'G5' };

const B_SECTION: TrackSection = {
  name: 'loop_B_triumph',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'horn_naval', 3: 'brass_fanfare' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? skyBrake(r) : skyBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_HORN),
    3: join(...B_ROOTS.map((r) => brassPulse(B_BRASS_NOTE[r] as string))),
    ...skyKit('B'),
  },
};

export const BGM_SECTOR6: TrackData = {
  id: 'bgm_sector6',
  title: 'Sky Citadel',
  bpm: 152,
  stepsPerBar: 16,
  key: 'E minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
