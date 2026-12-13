/**
 * Act & Finale boss themes — Act I/II climax (`bgm_boss_act`) and Act III finale (`bgm_boss_otakebi`).
 *
 * `bgm_boss_act` — "Leviathan Climax": 160 BPM in 4/4, C Phrygian (b2 Db menace, B natural leading
 *   tone). Shared by the S2 Dreadnought and the S4 Twin-Hull Leviathan. 4-bar urgent tension intro
 *   (chromatic bass pulses, semitone brass stabs, timpani → snare roll build) → 8-bar relentless
 *   verse (syncopated overdrive chug, shred riff, double-kick, brass stabs) → 8-bar blazing
 *   double-time chorus where `channelPatches` hand the harmony to fanfare brass and the pad to
 *   crystalline bell 16ths over continuous 16th-note bass. Designed for `setTempoScale` phase
 *   escalation (step and note-off times both scale).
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

/** Relentless verse chug: 16ths with a staccato octave and a fifth kick. */
function bossChug(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth] = [n(b), n(b + 12), n(b + 7)];
  return `${lo}! ${lo} ${lo} . ${lo} ${lo} . ${lo} ${hi} . ${lo} . ${lo} ${fifth} ${lo} .`;
}

/** Brake bar: pump, octave, fifth, b7, root held. */
function bossBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, b7] = [n(b), n(b + 12), n(b + 7), n(b - 2)];
  return `${lo}! ${lo} . ${lo} ${lo} . ${lo} ${hi} . ${lo} . ${fifth} ${b7} ${lo} - -`;
}

/** Double-time chorus: continuous 16ths, octave + fifth lifts. */
function doubleTime(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth] = [n(b), n(b + 12), n(b + 7)];
  return `${lo} ${lo} ${lo} ${lo} ${lo} ${lo} ${lo} ${lo} ${hi} ${hi} ${lo} ${lo} ${fifth} ${fifth} ${lo} ${lo}`;
}

/** Syncopated power-chord stab: 1, the "and of 3", and a 4-and pickup. */
const stab = (root: string): string => {
  const r = n(midLo(root));
  return `${r}! - - - . . . . . ${r} - - . ${r} - -`;
};

/** Double-time brass stabs. */
const stabDouble = (root: string): string => {
  const r = n(midLo(root));
  return `${r}! . ${r} ${r} . ${r} ${r} . ${r}! . ${r} ${r} . ${r} ${r} .`;
};

/** Whole-bar pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

/** Crystalline 16th bell arpeggio (×5 cells + octave crown). */
function bellRun(a: string, b: string, c: string, d: string): string {
  return `${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${d}`;
}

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
  { channel: 0, patch: 'bass_overdrive', volume: 0.9, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.9, pan: 0.05 },
  { channel: 2, patch: 'chord_crunch', volume: 0.6, pan: 0.3 },
  { channel: 3, patch: 'pad_shimmer', volume: 0.85, pan: -0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

// ---------------------------------------------------------------------------
// Intro — urgent tension build
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_tension',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    0: join(
      'C2 - C2 - C2 - C2 - C2 - C2 - C2 - C2 -',
      'Db2 - Db2 - Db2 - Db2 - Db2 - Db2 - Db2 - Db2 -',
      'C2 - C2 - C2 - C2 - C2 - C2 - C2 - C2 -',
      'G1 - G1 - G1 - G1 - G1 - G1 - B1 - B1 -',
    ),
    1: join(
      'C5 - - - - - - - Db5 - - - - - - -',
      'Eb5 - - - - - - - Db5 - - - - - - -',
      'C5 - - - - - - - B4 - - - - - - -',
      'G4 - - - - - - - B4 - D5 - F5 - G5 -',
    ),
    2: join(
      'C2! - - - . . . . C2 - - - . . . .',
      'Db2! - - - . . . . Db2 - - - . . . .',
      'C2! - - - . . . . C2 - - - . . . .',
      'G2! - - - . . . . G2 - - - G2 - G2 -',
    ),
    3: join(
      'C4 - - - - - - - - - - - - - - -',
      'Db4 - - - - - - - - - - - - - - -',
      'C4 - - - - - - - - - - - - - - -',
      'G3 - - - - - - - - - - - - - - -',
    ),
    4: join(
      'k! . . . . . k . k! . . . k . k .',
      'k! . . . . . k . k! . . . k . k .',
      'k! . . . . . k . k! . . . k . k .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      'T! . . . . . . . s . . . . . . .',
      'T! . . . . . t . s . . s . . . .',
      'T! . . t . . t . s . s . s . s .',
      's . s . s s . s s s s s s! s! s! s!',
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
// Loop A — relentless verse
// ---------------------------------------------------------------------------

const A_ROOTS = ['C', 'C', 'Ab', 'G', 'C', 'F', 'Ab', 'G'] as const;

const A_RIFF = [
  'C5 - C5 - . Eb5 - - C5 - . G4 - Ab4 B4 -',
  'C5 C5 C5 C5 . C5 . Eb5 . C5 . G5 . F5 Eb5 -',
  'Ab4 - - - Ab4 - C5 - Eb5 - - - Db5 - C5 -',
  'B4 - - - B4 - D5 - G5 - F5 - D5 - B4 -',
  'G4 G4 . G4 G4 . G4 G4 Ab4 . G4 . F4 . Eb4 .',
  'F4 - - Ab4 - - C5 - - Eb5 - - Db5 - C5 -',
  'Ab5 - - - G5 - - - Eb5 - - - C5 - Db5 -',
  'B4 B4 B4 B4 B4 B4 B4 B4 D5 D5 D5 D5 F5 F5 F5 F5',
];

const A_SNARE = '. . . . s . . g T . . . s . g .';
const A_SNARE_FILL = '. . . . s . s . s s s s s! s! s! s!';
const HATS = 'H h h h S h h h H h h h S h h h';
const HATS_CRASH = 'C h h h S h h h H h h h S h h h';

const A_SECTION: TrackSection = {
  name: 'loop_A_relentless',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? bossBrake(r) : bossChug(r)))),
    1: join(...A_RIFF),
    2: join(...A_ROOTS.map(stab)),
    3: join(...A_ROOTS.map(padHold)),
    4: join(...A_ROOTS.map(() => 'k! . k . k . k . k! . k . k . k k')),
    5: join(...A_ROOTS.map((_, i) => (i === 7 ? A_SNARE_FILL : A_SNARE))),
    6: join(...A_ROOTS.map((_, i) => (i === 0 ? HATS_CRASH : HATS))),
  },
};

// ---------------------------------------------------------------------------
// Loop B — blazing double-time chorus
// ---------------------------------------------------------------------------

const B_ROOTS = ['Eb', 'F', 'G', 'C', 'Ab', 'Eb', 'F', 'G'] as const;

const B_LEAD = [
  'Eb5 F5 G5 Ab5 G5 F5 Eb5 D5 Eb5 F5 G5 Ab5 Bb5 Ab5 G5 F5',
  'F5 G5 Ab5 Bb5 Ab5 G5 F5 Eb5 F5 G5 Ab5 C6 Bb5 Ab5 G5 F5',
  'G5 B5 D6 B5 G5 F5 D5 B4 G4 B4 D5 G5 B5 D6 F6 G6',
  'C6 B5 C6 G5 Eb5 C5 G4 C5 Eb5 G5 C6 Eb6 D6 C6 B5 G5',
  'Ab4 C5 Eb5 Ab5 C6 Eb6 C6 Ab5 G5 Ab5 Bb5 B5 C6 Db6 C6 B5',
  'Eb5 G5 Bb5 Eb6 D6 C6 Bb5 Ab5 G5 F5 Eb5 D5 C5 Bb4 Ab4 G4',
  'F5 Ab5 C6 Eb6 C6 Ab5 F5 Eb5 D5 Eb5 F5 Ab5 C6 Ab5 F5 Eb5',
  'G5 B5 D6 F6 D6 B5 G5 F5 D5 B4 G4 F4 D4 B4 D5 F5',
];

const B_BELLS: Readonly<Record<string, string>> = {
  Eb: bellRun('Eb5', 'G5', 'Bb5', 'Eb6'),
  F: bellRun('F5', 'Ab5', 'C6', 'F6'),
  G: bellRun('G5', 'B5', 'D6', 'G6'),
  C: bellRun('C5', 'Eb5', 'G5', 'C6'),
  Ab: bellRun('Ab4', 'C5', 'Eb5', 'Ab5'),
};

const B_SNARE = 'T . . . s . . . T . s . s . . .';
const B_SNARE_FILL = 's s s s s s s s s s s s s! s! s! s!';
const B_HATS_FILL = 'H h h h S h h h C . . . . . . .';

const B_SECTION: TrackSection = {
  name: 'loop_B_double_time',
  bars: 8,
  channelPatches: { 2: 'brass_fanfare', 3: 'bell_arctic' },
  patterns: {
    0: join(...B_ROOTS.map(doubleTime)),
    1: join(...B_LEAD),
    2: join(...B_ROOTS.map(stabDouble)),
    3: join(...B_ROOTS.map((r) => B_BELLS[r] as string)),
    4: join(
      ...B_ROOTS.map((_, i) => (i === 7 ? 'k k k k k k k k k k k k k k k k' : 'k! k . k k . k . k! k . k k . k k')),
    ),
    5: join(...B_ROOTS.map((_, i) => (i === 7 ? B_SNARE_FILL : B_SNARE))),
    6: join(...B_ROOTS.map((_, i) => (i === 7 ? B_HATS_FILL : i === 0 ? HATS_CRASH : HATS))),
  },
};

export const BGM_BOSS_ACT: TrackData = {
  id: 'bgm_boss_act',
  title: 'Leviathan Climax',
  bpm: 160,
  stepsPerBar: 16,
  key: 'C Phrygian',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};

// ===========================================================================
// bgm_boss_otakebi — "Otakebi" (Final Boss concerto)
// ===========================================================================

/** E minor pitch classes with the harmonic-minor leading tone (E F# G A B C D D#). */
const OTAKEBI_PC: ReadonlySet<number> = new Set([4, 6, 7, 9, 11, 0, 2, 3]);

/** Snap a MIDI number to the nearest Otakebi scale tone (prefers upward on ties). */
function otakebiNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (OTAKEBI_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (OTAKEBI_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Relentless Otakebi chug: 16ths with an octave and a low neighbour pickup. */
function otakebiChug(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), otakebiNote(b + 7), otakebiNote(b - 2)];
  return `${lo}! ${lo} ${lo} . ${lo} ${low} . ${lo} ${hi} . ${lo} . ${lo} ${fifth} ${lo} .`;
}

/** Otakebi brake bar: pump, octave, fifth, low, root held. */
function otakebiBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), otakebiNote(b + 7), otakebiNote(b - 2)];
  return `${lo}! . ${hi} . ${fifth} . ${low} . ${lo} . ${hi} . ${lo} - ${lo} -`;
}

const OTAKEBI_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
  T: { patch: 'timpani_sub', note: 36, vel: 1 },
  t: { patch: 'timpani_sub', note: 48, vel: 0.7 },
  a: { patch: 'anvil_clang', note: 67, vel: 0.7 },
  A: { patch: 'anvil_clang', note: 74, vel: 0.9 },
};

/** Twin-lead FM shred concerto kit: channels 1 & 2 both shred, brass stabs underneath. */
const OTAKEBI_CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.9, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.85, pan: -0.1 },
  { channel: 2, patch: 'lead_shred', volume: 0.85, pan: 0.1 },
  { channel: 3, patch: 'brass_fanfare', volume: 0.6, pan: -0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: OTAKEBI_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const OTK_KICK_A = 'k! . k . k . k . k! . k . k . k k';
const OTK_KICK_B = 'k! k . k . k . k . k! k . k . k k';
const OTK_KICK_FILL = 'k k k k k k k k k k k k k k k k';
const OTK_SNARE_A = '. . . . s . . . . . . . s . g .';
const OTK_SNARE_B = '. . . . s . . g . . s . s . g .';
const OTK_SNARE_ANVIL = '. . . . s . . a . . a . s . a A';
const OTK_SNARE_FILL = '. . . . s . s . s s s s s! s! s! s!';
const OTK_HATS_A = 'H . h . S . h . H . h . S . h h';
const OTK_HATS_B = 'H . h . S . h . H . h . S h o h';
const OTK_HATS_CRASH = 'C . h . S . h . H . h . S . h h';
const OTK_HATS_FILL = 'H . h . S h h h C . . . . . . .';

/** Eight bars of Otakebi drums: double-kick drive, anvil accents on bar 4, fill on bar 8. */
function otakebiKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const fill = b === 7;
    k.push(fill ? OTK_KICK_FILL : variant === 'A' ? OTK_KICK_A : OTK_KICK_B);
    s.push(fill ? OTK_SNARE_FILL : b === 3 ? OTK_SNARE_ANVIL : variant === 'A' ? OTK_SNARE_A : OTK_SNARE_B);
    h.push(fill ? OTK_HATS_FILL : b === 0 ? OTK_HATS_CRASH : variant === 'A' ? OTK_HATS_A : OTK_HATS_B);
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// --- Intro — orchestral timpani / brass proclamation -----------------------

const OTAKEBI_INTRO: TrackSection = {
  name: 'intro_otakebi',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    0: join(
      'E2! - - - - - - - E2 - - - - - - -',
      'E2 - - - E2 - - - C2 - - - D#2 - - -',
      'E2! - - - - - - - B2 - - - - - - -',
      'C2 - - - B1 - - - E2 - E2 - E2 - E2 -',
    ),
    1: join(
      'E4 - - - - - - - B4 - - - - - - -',
      'C5 - - - - - - - B4 - - - D#5 - - -',
      'E5 - - - - - - - G5 - - - F#5 - - -',
      'E5 - - - D#5 - - - E5 - - - - - - -',
    ),
    2: join(
      'B4 - - - - - - - E5 - - - - - - -',
      'G4 - - - - - - - F#4 - - - B4 - - -',
      'E5 - - - - - - - B5 - - - - - - -',
      'G5 - - - F#5 - - - E5 - - - B4 - - -',
    ),
    3: join(
      'E3 - - - - - - - - - - - - - - -',
      'C3 - - - - - - - - - - - - - - -',
      'B2 - - - - - - - - - - - - - - -',
      'E3 - - - - - - - - - - - - - - -',
    ),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . . .',
      'k! . k . k! . k . k! . k . k . k .',
      'k k k k k k k k k k k k k k k k',
    ),
    5: join(
      'T! . . . . . . . T . . . . . . .',
      'T! . . . . . t . T . . . . . t .',
      'T! . . t . . t . T . . t . . t .',
      's s s s s s s s s! s! s! s! A! A! A! A!',
    ),
    6: join(
      'H . . . h . . . H . . . h . h .',
      'H . h . h . h . H . h . h h h h',
      'H h h h H h h h H h h h H h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

// --- A section — high-speed twin-lead shred chorus -------------------------

const OTAKEBI_A_ROOTS = ['E', 'E', 'G', 'A', 'E', 'C', 'B', 'E'] as const;

const OTAKEBI_LEAD_1 = [
  'E5! - G5 - E5 - B4 - E5 - G5 - B5 - G5 -',
  'E5 - E5 - E5 - G5 - F#5 - E5 - D#5 - B4 -',
  'G5! - B5 - G5 - D5 - B4 - G4 - B4 - D5 -',
  'A4 - C5 - A4 - E5 - C5 - A4 - E5 - G5 -',
  'E5 - E5 - E5 - B5 - A5 - G5 - F#5 - E5 -',
  'C5 - E5 - C5 - G5 - E5 - C5 - G5 - B5 -',
  'B4 - D#5 - B4 - F#5 - D#5 - B4 - D#5 - F#5 -',
  'E5 E5 E5 E5 E5 E5 E5 E5 E5 E5 E5 E5 E5 E5 E5 E5',
];

const OTAKEBI_LEAD_2 = [
  'B4 - E5 - B4 - G4 - B4 - E5 - G5 - E5 -',
  'B4 - B4 - B4 - E5 - D#5 - B4 - A4 - G4 -',
  'D5 - G5 - D5 - B4 - G4 - D4 - G4 - B4 -',
  'E4 - A4 - E4 - C5 - A4 - E4 - C5 - E5 -',
  'B4 - B4 - B4 - G5 - F#5 - E5 - D#5 - B4 -',
  'G4 - C5 - G4 - E5 - C5 - G4 - E5 - G5 -',
  'F#4 - B4 - F#4 - D#5 - B4 - F#4 - B4 - D#5 -',
  'B4 B4 B4 B4 B4 B4 B4 B4 B4 B4 B4 B4 B4 B4 B4 B4',
];

const OTAKEBI_A: TrackSection = {
  name: 'loop_A_shred',
  bars: 8,
  patterns: {
    0: join(...OTAKEBI_A_ROOTS.map((r, i) => (i === 7 ? otakebiBrake(r) : otakebiChug(r)))),
    1: join(...OTAKEBI_LEAD_1),
    2: join(...OTAKEBI_LEAD_2),
    3: join(...OTAKEBI_A_ROOTS.map(stab)),
    ...otakebiKit('A'),
  },
};

// --- B section — soaring heroic bridge -------------------------------------

const OTAKEBI_B_ROOTS = ['A', 'C', 'G', 'D', 'E', 'C', 'A', 'B'] as const;

const OTAKEBI_B_LEAD = [
  'A4 - - - E5 - - - A5 - - - G5 - E5 -',
  'C5 - - - G5 - - - E5 - - - C5 - - -',
  'G4 - - - D5 - - - G5 - - - B5 - - -',
  'D5 - - - A4 - - - F#4 - - - A4 - - -',
  'E5 - - - B4 - - - G4 - - - E4 - - -',
  'C5 - - - E5 - - - G5 - - - C6 - - -',
  'A4 - C5 - E5 - A5 - G5 - E5 - C5 - A4 -',
  'B4 - - - D#5 - - - F#5 - - - B5 - - -',
];

const OTAKEBI_B_BRASS = [
  'E4 - - - - - - - C5 - - - - - - -',
  'G4 - - - - - - - E4 - - - - - - -',
  'B4 - - - - - - - D5 - - - - - - -',
  'A4 - - - - - - - F#4 - - - - - - -',
  'G4 - - - - - - - E4 - - - - - - -',
  'E4 - - - - - - - G4 - - - - - - -',
  'A4 - - - C5 - - - E5 - - - A5 - - -',
  'F#4 - - - - - - - B4 - - - D#5 - - -',
];

const OTAKEBI_B: TrackSection = {
  name: 'loop_B_heroic',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'brass_fanfare', 3: 'pad_shimmer' },
  patterns: {
    0: join(...OTAKEBI_B_ROOTS.map((r, i) => (i === 7 ? otakebiBrake(r) : otakebiChug(r)))),
    1: join(...OTAKEBI_B_LEAD),
    2: join(...OTAKEBI_B_BRASS),
    3: join(...OTAKEBI_B_ROOTS.map(padHold)),
    ...otakebiKit('B'),
  },
};

export const BGM_BOSS_OTAKEBI: TrackData = {
  id: 'bgm_boss_otakebi',
  title: 'Otakebi',
  bpm: 168,
  stepsPerBar: 16,
  key: 'E harmonic minor',
  channels: OTAKEBI_CHANNELS,
  intro: [OTAKEBI_INTRO],
  loop: [OTAKEBI_A, OTAKEBI_B],
};

// ===========================================================================
// bgm_boss_sovereign — "Crimson Sovereign" (Sector 10 Final Boss concerto)
//   170 BPM in 4/4, G harmonic minor (G A Bb C D Eb F#, Neapolitan Ab in Mov A).
//   4-bar dramatic fanfare intro → 3-Movement 32-bar loop (45.2 s):
//   - Movement A (8b Assault, Gm): chromatic thrash bass (Gm Ab Gm F#dim | Gm Cm Eb D),
//     angular 16th shred motif with breathing rests, double-kick thrash drums.
//   - Movement B (8b Cathedral, Eb → D): half-time gothic cathedral toll (`organ_sovereign`
//     + `brass_fanfare` fugato counterpoint over half-time timpani/anvil + pedal bass).
//   - Movement C (16b Coronation Shred): blistering 16th-note twin-lead neoclassical duel
//     (`lead_shred` + `synth_brass_edge` trading 2-bar solos then uniting in 3rds/6ths
//     bars 13–16) over double-kick blitz + tom cascades on bars 8 & 16.
// ===========================================================================

type SovereignRoot = 'G' | 'Ab' | 'F#dim' | 'C' | 'Eb' | 'D';

interface SovereignChord {
  readonly bassLo: string;
  readonly bassHi: string;
  readonly bass5: string;
  readonly bass3: string;
  readonly stab: string;
  readonly stab5: string;
  readonly pad: string;
  readonly bell: readonly [string, string, string, string];
}

/** Explicit G harmonic minor (+ Neapolitan Ab) chord tones — zero snapping clashes. */
const SOV_CHORDS: Readonly<Record<SovereignRoot, SovereignChord>> = {
  G: {
    bassLo: 'G1',
    bassHi: 'G2',
    bass5: 'D2',
    bass3: 'Bb1',
    stab: 'G3',
    stab5: 'D4',
    pad: 'G3',
    bell: ['G4', 'Bb4', 'D5', 'G5'],
  },
  Ab: {
    bassLo: 'Ab1',
    bassHi: 'Ab2',
    bass5: 'Eb2',
    bass3: 'C2',
    stab: 'Ab3',
    stab5: 'Eb4',
    pad: 'Ab3',
    bell: ['Ab4', 'C5', 'Eb5', 'Ab5'],
  },
  'F#dim': {
    bassLo: 'F#1',
    bassHi: 'F#2',
    bass5: 'C2',
    bass3: 'A1',
    stab: 'F#3',
    stab5: 'C4',
    pad: 'F#3',
    bell: ['F#4', 'A4', 'C5', 'Eb5'],
  },
  C: {
    bassLo: 'C2',
    bassHi: 'C3',
    bass5: 'G2',
    bass3: 'Eb2',
    stab: 'C4',
    stab5: 'G4',
    pad: 'C4',
    bell: ['C5', 'Eb5', 'G5', 'C6'],
  },
  Eb: {
    bassLo: 'Eb2',
    bassHi: 'Eb3',
    bass5: 'Bb2',
    bass3: 'G2',
    stab: 'Eb4',
    stab5: 'Bb4',
    pad: 'Eb4',
    bell: ['Eb5', 'G5', 'Bb5', 'Eb6'],
  },
  D: {
    bassLo: 'D2',
    bassHi: 'D3',
    bass5: 'A2',
    bass3: 'F#2',
    stab: 'D4',
    stab5: 'A4',
    pad: 'D4',
    bell: ['D5', 'F#5', 'A5', 'D6'],
  },
};

/** Syncopated 16th chromatic thrash bass (Movement A). */
function sovThrashBass(root: SovereignRoot): string {
  const c = SOV_CHORDS[root];
  return `${c.bassLo}! ${c.bassLo} . ${c.bassHi} ${c.bassLo} . ${c.bass5} ${c.bassLo} ${c.bassLo}! . ${c.bassHi} ${c.bassLo} ${c.bass5} ${c.bass3} ${c.bassLo} .`;
}

/** Cathedral pedal bass (Movement B half-time toll). */
function sovCathedralBass(root: SovereignRoot): string {
  const c = SOV_CHORDS[root];
  return `${c.bassLo}! - - - - - . . ${c.bass5} - - . ${c.bassHi} - . .`;
}

/** Coronation 16th double-time blitz bass (Movement C). */
function sovBlitzBass(root: SovereignRoot): string {
  const c = SOV_CHORDS[root];
  return `${c.bassLo}! ${c.bassLo} ${c.bassLo} ${c.bassHi} ${c.bassLo} ${c.bassLo} ${c.bass5} ${c.bassLo} ${c.bassLo}! ${c.bassLo} ${c.bassHi} ${c.bassLo} ${c.bass5} ${c.bass3} ${c.bassLo} ${c.bassHi}`;
}

/** Sovereign cadence brake bar. */
function sovBrakeBass(root: SovereignRoot): string {
  const c = SOV_CHORDS[root];
  return `${c.bassLo}! . ${c.bassHi} . ${c.bass5} . ${c.bass3} . ${c.bassLo} ${c.bassLo} ${c.bass5} ${c.bassHi} ${c.bassLo}! - - .`;
}

/** Syncopated brass stab for Movement A. */
const sovBrassStab = (root: SovereignRoot): string => {
  const c = SOV_CHORDS[root];
  return `${c.stab}! - . . . . . . . ${c.stab5} - . . ${c.stab}! - .`;
};

/** Whole-bar shimmer pad for Movement B. */
const sovPad = (root: SovereignRoot): string => `${SOV_CHORDS[root].pad} - - - - - - - - - - - - - - -`;

/** Neoclassical 16th crystal bell arpeggio for Movement C. */
function sovBell(root: SovereignRoot): string {
  const [a, b, c, d] = SOV_CHORDS[root].bell;
  return `${a} ${b} ${c} ${d} ${c} ${b} ${a} ${b} ${c} ${d} ${c} ${b} ${a} ${b} ${c} ${d}`;
}

// --- Dedicated Sovereign channels & 3-feel drum kit (zero Otakebi reuse) ---

const SOV_KICK = { k: { patch: 'kick_fm', note: 29, vel: 1 } };
const SOV_SNARE = {
  s: { patch: 'snare_fm', note: 54, vel: 0.96 },
  g: { patch: 'snare_fm', note: 54, vel: 0.42 },
  T: { patch: 'timpani_sub', note: 31, vel: 1 }, // G1 low timpani / tom
  m: { patch: 'timpani_sub', note: 38, vel: 0.85 }, // D2 mid tom
  t: { patch: 'timpani_sub', note: 43, vel: 0.76 }, // G2 high tom
  a: { patch: 'anvil_clang', note: 62, vel: 0.68 }, // D4
  A: { patch: 'anvil_clang', note: 67, vel: 0.9 }, // G4
};
const SOV_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.5 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.76 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.86 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const SOVEREIGN_CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.88, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.86, pan: -0.14 },
  { channel: 2, patch: 'synth_brass_edge', volume: 0.82, pan: 0.14 },
  { channel: 3, patch: 'brass_fanfare', volume: 0.64, pan: -0.3 },
  { channel: 4, patch: 'kick_fm', volume: 0.98, pan: 0, drums: SOV_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: SOV_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.26, drums: SOV_PSG },
];

// Feel 1 — Thrash Assault (double-kick thrash drums)
const SOV_KICK_A = 'k! k . k . k k . k! k . k . k k k';
const SOV_SNARE_A = '. . . . s! . . g . . . . s! . g .';
const SOV_SNARE_A4 = '. . . . s! . a . . . a . s! . A .';
const SOV_HATS_A = 'H h . h S . h h H h . h S h o h';
const SOV_HATS_A_C = 'C h . h S . h h H h . h S h o h';

// Feel 2 — Half-Time Gothic Cathedral Toll (timpani + anvil + solemn beat-3 snare)
const SOV_KICK_B = 'k! . . . . . k . . . k . . . . .';
const SOV_SNARE_B = 'T! . . . . . a . s! . . . A . t .';
const SOV_SNARE_B4 = 'T! . . . m . a . s! . t . A! . m .';
const SOV_HATS_B = 'H . . . h . . . S . . . h . o .';
const SOV_HATS_B_C = 'C . . . h . . . S . . . h . o .';

// Feel 3 — Coronation Double-Kick Blitz + Tom Cascades on bars 8 & 16
const SOV_KICK_C = 'k! k k . k k . k k! k k . k k k .';
const SOV_SNARE_C = '. . . . s! . g . . . s . s! . g .';
const SOV_SNARE_C_ACC = '. . . . s! . a . T . s . s! . A .';
const SOV_HATS_C = 'H h h h S h o h H h h h S h o h';
const SOV_HATS_C_C = 'C h h h S h o h H h h h S h o h';

// Dramatic tom cascades + fills
const SOV_KICK_FILL = 'k! . k k . k k . k k k k k k k .';
const SOV_TOM_CASCADE = 't t m m T T s s t m T s! s! A! A! .';
const SOV_SNARE_FILL_B = 'T . m . t . s . s s m t s! s! A! .';
const SOV_HATS_FILL = 'H . h . S h h h C . . . . . . .';

/** Dedicated Sovereign 3-feel drum engine: A (8b thrash), B (8b cathedral), C (16b blitz). */
function sovereignKit(movement: 'A' | 'B' | 'C'): Pick<Record<number, string>, 4 | 5 | 6> {
  const bars = movement === 'C' ? 16 : 8;
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < bars; b++) {
    const isEnd = b === bars - 1;
    const isMidC = movement === 'C' && b === 7;
    if (isEnd || isMidC) {
      k.push(SOV_KICK_FILL);
      s.push(movement === 'B' ? SOV_SNARE_FILL_B : SOV_TOM_CASCADE);
      h.push(SOV_HATS_FILL);
      continue;
    }
    if (movement === 'A') {
      k.push(SOV_KICK_A);
      s.push(b === 3 ? SOV_SNARE_A4 : SOV_SNARE_A);
      h.push(b === 0 ? SOV_HATS_A_C : SOV_HATS_A);
    } else if (movement === 'B') {
      k.push(SOV_KICK_B);
      s.push(b === 3 ? SOV_SNARE_B4 : SOV_SNARE_B);
      h.push(b === 0 ? SOV_HATS_B_C : SOV_HATS_B);
    } else {
      k.push(SOV_KICK_C);
      s.push(b === 3 || b === 11 ? SOV_SNARE_C_ACC : SOV_SNARE_C);
      h.push(b === 0 || b === 8 || b === 12 ? SOV_HATS_C_C : SOV_HATS_C);
    }
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// --- Intro — 4-bar chord-matched imperial fanfare & timpani ascent ---------

const SOVEREIGN_INTRO: TrackSection = {
  name: 'intro_sovereign',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare', 3: 'pad_shimmer' },
  patterns: {
    // Bar 1: Gm | Bar 2: Eb (0–7) -> Cm (8–15) | Bar 3: F#dim | Bar 4: D (V)
    0: join(
      'G1! - - - - - . . G1 - - - D2 - - .',
      'Eb2! - - - - - . . C2! - - - G2 - - .',
      'F#1! - - - C2 - - . F#1! - - - A1 - - .',
      'D2! - D2 . A2 - D2 . D2 D2 A2 . D2! - - .',
    ),
    1: join(
      'G4! - - Bb4 - - D5 - G5! - - - . . . .',
      'Bb5! - - G5 - - Eb5 . G5! - - Eb5 - - C5 .',
      'A5! - - F#5 - - Eb5 . C5! - Eb5 F#5 A5! - . .',
      'D6! - - A5 - F#5 D5 . F#5 A5 D6! - . . . .',
    ),
    2: join(
      'D4! - - G4 - - Bb4 - D5! - - - . . . .',
      'G5! - - Eb5 - - Bb4 . Eb5! - - C5 - - G4 .',
      'F#5! - - C5 - - A4 . A4! - C5 Eb5 F#5! - . .',
      'A5! - - F#5 - D5 A4 . D5 F#5 A5! - . . . .',
    ),
    // Pad matches every chord change cleanly (splits at step 8 in bar 2) — ZERO clashes!
    3: join(
      'G3 - - - - - - - - - - - - - - -',
      'Eb3 - - - - - - - C4 - - - - - - -',
      'F#3 - - - - - - - - - - - - - - -',
      'D4 - - - - - - - - - - - - - - -',
    ),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . k . . k . k! . . k . . k .',
      'k! . k . k! . k . k! . k . k . k .',
      'k! . k k . k k . k k k k k k k .',
    ),
    5: join(
      'T! . . . . . m . T! . . . A! . . .',
      'T! . . m . . t . T! . . m . . A! .',
      'T! . m . t . s . T! . m . s . A .',
      't t m m T T s s t m T s! s! A! A! .',
    ),
    6: join(
      'C . . . h . . . H . . . h . o .',
      'H . h . h . h . H . h . h h o h',
      'H h h h S h h h H h h h S h o h',
      'H h h h S h h h C . . . . . . .',
    ),
  },
};

// --- Movement A — 8-bar Gm Chromatic Thrash Assault ------------------------

const SOV_A_ROOTS: readonly SovereignRoot[] = ['G', 'Ab', 'G', 'F#dim', 'G', 'C', 'Eb', 'D'];

const SOV_A_LEAD = [
  'G4! Bb4 D5 G5 . D5 Bb4 G4 D5! G5 Bb5 D6 . . . .',
  'Ab4! C5 Eb5 Ab5 . Eb5 C5 Ab4 C5! Eb5 Ab5 C6 . . . .',
  'G5! . D5 Bb4 G4! Bb4 D5 G5 Bb5! G5 D5 Bb4 . . . .',
  'F#4! A4 C5 Eb5 . C5 A4 F#4 A4! C5 Eb5 F#5 . . . .',
  'G5! Bb5 D6 G6 . D6 Bb5 G5 D5! G5 Bb5 D6 . . . .',
  'C5! Eb5 G5 C6 . G5 Eb5 C5 Eb5! G5 C6 Eb6 . . . .',
  'Eb5! G5 Bb5 Eb6 . Bb5 G5 Eb5 G5! Bb5 Eb6 . . . . .',
  'D6! A5 F#5 D5 . A4 F#4 D4 F#4! A4 D5 F#5 A5! - . .',
];

// Ch2 (`synth_brass_edge`) answers the rests on beat 4 with biting stabs.
const SOV_A_SYNTH = [
  'D4! - . . . . . . . . . . Bb4 G4 D4 .',
  'Eb4! - . . . . . . . . . . Ab4 Eb4 C4 .',
  'Bb4! - . . . . . . . . . . G4 D4 Bb3 .',
  'C4! - . . . . . . . . . . Eb5 C5 A4 .',
  'Bb4! - . . . . . . . . . . G5 D5 Bb4 .',
  'G4! - . . . . . . . . . . C5 G4 Eb4 .',
  'Bb4! - . . . . . . . . . . Eb5 Bb4 G4 .',
  'A4! - . . F#4 - . . D4! - . . D5! - . .',
];

const SOVEREIGN_A: TrackSection = {
  name: 'loop_A_sovereign_assault',
  bars: 8,
  patterns: {
    0: join(...SOV_A_ROOTS.map((r, i) => (i === 7 ? sovBrakeBass(r) : sovThrashBass(r)))),
    1: join(...SOV_A_LEAD),
    2: join(...SOV_A_SYNTH),
    3: join(...SOV_A_ROOTS.map(sovBrassStab)),
    ...sovereignKit('A'),
  },
};

// --- Movement B — 8-bar Half-Time Gothic Cathedral Toll (Eb → D) -----------

const SOV_B_ROOTS: readonly SovereignRoot[] = ['Eb', 'C', 'G', 'D', 'Eb', 'F#dim', 'C', 'D'];

// Ch1 (`organ_sovereign`): solemn baroque fugato spanning A3..D5 (deep gothic register!).
const SOV_B_ORGAN = [
  'Eb4! - - G4 - - Bb4 . G4 - Eb4 Bb3 . . . .',
  'C4! - - Eb4 - - G4 . Eb4 - C4 G3 . . . .',
  'Bb3! - - D4 - - G4 . Bb4 - G4 D4 . . . .',
  'A3! - - D4 - - F#4 . A4! - F#4 D4 . . . .',
  'G4! - Bb4 Eb5! - - Bb4 . G4 - Eb4 Bb3 . . . .',
  'F#4! - A4 C5! - - Eb5 . C5 - A4 F#4 . . . .',
  'G4! - C5 Eb5! - - C5 . G4 - Eb4 C4 . . . .',
  'F#4! - A4 D5! - - A4 . F#4 - D4 A3 . . . .',
];

// Ch2 (`brass_fanfare`): contrapuntal fugato answer entering during organ rests.
const SOV_B_FUGATO = [
  '. . . . . . . . Bb4! - - G4 Eb4! G4 Bb4 .',
  '. . . . . . . . G4! - - Eb4 C4! Eb4 G4 .',
  '. . . . . . . . D5! - - Bb4 G4! Bb4 D5 .',
  '. . . . . . . . D5! - - A4 F#4! A4 D5 .',
  'Bb4! - - . . . . . . . . . Eb5 Bb4 G4 .',
  'C5! - - . . . . . . . . . Eb5 C5 A4 .',
  'Eb5! - - . . . . . . . . . G5 Eb5 C5 .',
  'D5! - - . . . . . A4! - F#4 D4 A4! D5 F#5 .',
];

const SOVEREIGN_B: TrackSection = {
  name: 'loop_B_cathedral_toll',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 1: 'organ_sovereign', 2: 'brass_fanfare', 3: 'pad_shimmer' },
  patterns: {
    0: join(...SOV_B_ROOTS.map((r, i) => (i === 7 ? sovBrakeBass(r) : sovCathedralBass(r)))),
    1: join(...SOV_B_ORGAN),
    2: join(...SOV_B_FUGATO),
    3: join(...SOV_B_ROOTS.map(sovPad)),
    ...sovereignKit('B'),
  },
};

// --- Movement C — 16-bar Coronation Twin-Lead Neoclassical Shred Duel ------

const SOV_C_ROOTS: readonly SovereignRoot[] = [
  'G', 'Eb', 'C', 'D',
  'G', 'C', 'Eb', 'D',
  'Eb', 'D', 'G', 'C',
  'Eb', 'F#dim', 'C', 'D',
];

// Bars 1–2: ch1 solo | 3–4: ch2 solo | 5–6: ch1 high solo | 7–8: ch2 solo + tom cascade
// Bars 9–12: 1-bar rapid-fire trading | Bars 13–16: twin-lead united in 3rds/6ths!
const SOV_C_LEAD_1 = [
  // Bars 1–2: ch1 blazing neoclassical arpeggio solo
  'G4! Bb4 D5 G5 Bb5 D6 G6 D6 Bb5 G5 D5 Bb4 G4 Bb4 D5 G5',
  'Eb5! G5 Bb5 Eb6 G6 Eb6 Bb5 G5 Eb5 G5 Bb5 Eb6 Bb5 G5 . .',
  // Bars 3–4: ch1 punches & rests while ch2 solos
  'C5! - . . . . . . G5! - . . . . . .',
  'D5! - . . . . . . F#5! - . . . . . .',
  // Bars 5–6: ch1 high neoclassical sweep solo (reaches G6!)
  'D5! G5 Bb5 D6 G6 D6 Bb5 G5 Bb5 D6 G6 D6 Bb5 G5 D5 Bb4',
  'C5! Eb5 G5 C6 Eb6 C6 G5 Eb5 G5 C6 Eb6 G6 Eb6 C6 . .',
  // Bars 7–8: ch1 rests & accents while ch2 shreds into bar-8 tom cascade
  'Eb5! - . . . . . . Bb5! - . . . . . .',
  'D5! - . . F#5! - . . A5! - . . D6! - . .',
  // Bars 9–12: rapid 1-bar solo trades (ch1 on 9 & 11, ch2 on 10 & 12)
  'Eb5! G5 Bb5 Eb6 G6 Eb6 Bb5 G5 Bb5 Eb6 G6 Eb6 Bb5 G5 Eb5 .',
  'D5! - . . . . . . A5! - . . . . . .',
  'G5! Bb5 D6 G6 D6 Bb5 G5 D5 G5 Bb5 D6 G6 D6 Bb5 G5 .',
  'C5! - . . . . . . G5! - . . . . . .',
  // Bars 13–16: UNITED in blistering 16th-note 3rds/6ths coronation finale!
  'Eb5! G5 Bb5 Eb6 G6 Eb6 Bb5 G5 Eb5 G5 Bb5 Eb6 G6 Eb6 Bb5 G5',
  'F#5! A5 C6 Eb6 F#6 Eb6 C6 A5 F#5 A5 C6 Eb6 F#6 Eb6 C6 A5',
  'G5! C6 Eb6 G6 Eb6 C6 G5 Eb5 G5 C6 Eb6 G6 Eb6 C6 G5 Eb5',
  'D5! F#5 A5 D6 F#6 D6 A5 F#5 A5 D6 F#6 A5 D6! - . .',
];

const SOV_C_LEAD_2 = [
  // Bars 1–2: ch2 answers with crisp rhythmic stabs under ch1 solo
  'D4! - . . . . . . Bb4! - . . . . . .',
  'Bb4! - . . . . . . G4! - . . . . . .',
  // Bars 3–4: ch2 blazing 2-bar neoclassical counter-solo
  'C5! Eb5 G5 C6 Eb6 C6 G5 Eb5 C5 Eb5 G5 C6 G5 Eb5 C5 G4',
  'D5! F#5 A5 D6 F#6 D6 A5 F#5 D5 F#5 A5 D6 A5 F#5 . .',
  // Bars 5–6: ch2 rhythmic stabs under ch1 high solo
  'G4! - . . . . . . D5! - . . . . . .',
  'Eb4! - . . . . . . C5! - . . . . . .',
  // Bars 7–8: ch2 shreds into bar-8 tom cascade
  'Eb5! G5 Bb5 Eb6 G6 Eb6 Bb5 G5 Eb5 G5 Bb5 Eb6 Bb5 G5 Eb5 Bb4',
  'F#5! D5 A4 F#4 D4 F#4 A4 D5 F#5 A5 D6 F#6 D6 A5 F#5 .',
  // Bars 9–12: rapid 1-bar trades (ch2 on 10 & 12)
  'Bb4! - . . . . . . G5! - . . . . . .',
  'D5! F#5 A5 D6 F#6 D6 A5 F#5 A5 D6 F#6 D6 A5 F#5 D5 .',
  'D5! - . . . . . . Bb4! - . . . . . .',
  'C5! Eb5 G5 C6 Eb6 C6 G5 Eb5 G5 C6 Eb6 C6 G5 Eb5 C5 .',
  // Bars 13–16: UNITED in 3rds/6ths below ch1 (zero minor-2nd clashes!)
  'Bb4! Eb5 G5 Bb5 Eb6 Bb5 G5 Eb5 Bb4 Eb5 G5 Bb5 Eb6 Bb5 G5 Eb5',
  'C5! F#5 A5 C6 Eb6 C6 A5 F#5 C5 F#5 A5 C6 Eb6 C6 A5 F#5',
  'Eb5! G5 C6 Eb6 C6 G5 Eb5 C5 Eb5 G5 C6 Eb6 C6 G5 Eb5 C5',
  'A4! D5 F#5 A5 D6 A5 F#5 D5 F#5 A5 D6 F#5 A5! - . .',
];

const SOVEREIGN_C: TrackSection = {
  name: 'loop_C_coronation_shred',
  bars: 16,
  channelPatches: { 3: 'bell_arctic' },
  patterns: {
    0: join(...SOV_C_ROOTS.map((r, i) => (i === 7 || i === 15 ? sovBrakeBass(r) : sovBlitzBass(r)))),
    1: join(...SOV_C_LEAD_1),
    2: join(...SOV_C_LEAD_2),
    3: join(...SOV_C_ROOTS.map(sovBell)),
    ...sovereignKit('C'),
  },
};

export const BGM_BOSS_SOVEREIGN: TrackData = {
  id: 'bgm_boss_sovereign',
  title: 'Crimson Sovereign',
  bpm: 170,
  stepsPerBar: 16,
  key: 'G harmonic minor',
  channels: SOVEREIGN_CHANNELS,
  intro: [SOVEREIGN_INTRO],
  loop: [SOVEREIGN_A, SOVEREIGN_B, SOVEREIGN_C],
};
