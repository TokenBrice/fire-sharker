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
// ===========================================================================

/** D harmonic minor pitch classes (D E F G A Bb C C#). */
const SOVEREIGN_PC: ReadonlySet<number> = new Set([2, 4, 5, 7, 9, 10, 0, 1]);

function sovereignNote(midi: number): string {
  for (let d = 0; d < 6; d++) {
    if (SOVEREIGN_PC.has(((midi + d) % 12 + 12) % 12)) return n(midi + d);
    if (SOVEREIGN_PC.has(((midi - d) % 12 + 12) % 12)) return n(midi - d);
  }
  return n(midi);
}

/** Blistering double-time sovereign bass. */
function sovereignChug(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), sovereignNote(b + 7), sovereignNote(b - 2)];
  return `${lo}! ${lo} ${lo} ${hi} ${lo} ${lo} ${fifth} ${lo} ${lo}! ${lo} ${hi} ${lo} ${fifth} ${low} ${lo} ${lo}`;
}

/** Sovereign cadence brake bar. */
function sovereignBrake(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, low] = [n(b), n(b + 12), sovereignNote(b + 7), sovereignNote(b - 2)];
  return `${lo}! . ${hi} . ${fifth} . ${low} . ${lo} ${lo} ${fifth} ${hi} ${lo} - ${lo} -`;
}

const SOVEREIGN_INTRO: TrackSection = {
  name: 'intro_sovereign',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare', 2: 'brass_fanfare' },
  patterns: {
    0: join(
      'D2! - - - - - - - D2 - - - D2 - D2 -',
      'Bb1! - - - - - - - C2 - - - C#2 - - -',
      'D2! - - - F2 - - - G2 - - - Bb2 - - -',
      'A2! - A2 - A2 - A2 - A2 - A2 - A2 - A2 -',
    ),
    1: join(
      'D5! - - - - - - - A5 - - - - - - -',
      'Bb5! - - - A5 - - - G5 - - - C#6 - - -',
      'D6! - - - - - - - C6 - Bb5 - A5 - G5 -',
      'A5! - - - G5 - F5 - E5 - G5 - C#6 - - -',
    ),
    2: join(
      'A4! - - - - - - - F5 - - - - - - -',
      'F5! - - - E5 - - - D5 - - - A5 - - -',
      'A5! - - - - - - - G5 - F5 - E5 - D5 -',
      'E5! - - - D5 - C#5 - A4 - E5 - A5 - - -',
    ),
    3: join(padHold('D'), padHold('Bb'), padHold('G'), padHold('A')),
    4: join(
      'k! . . . k . k . k! . . . k . k .',
      'k! . k . k . k . k! . k . k . k .',
      'k! . k . k! . k . k! . k . k . k .',
      'k k k k k k k k k k k k k k k k',
    ),
    5: join(
      'T! . . . . . t . T! . . . A! . . .',
      'T! . . t . . t . T! . . t . . A! .',
      'T! . t . T . t . s . s . A . A .',
      's s s s s s s s s! s! s! s! A! A! A! A!',
    ),
    6: join(
      'C . . . h . . . H . . . h . h .',
      'H . h . h . h . H . h . h h h h',
      'H h h h H h h h H h h h H h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

const SOV_A_ROOTS = ['D', 'D', 'Bb', 'C', 'D', 'G', 'Bb', 'A'] as const;

const SOV_A_LEAD_1 = [
  'D5! - F5 - A5 - D6 - C#6 - D6 - A5 - F5 -',
  'D5 - E5 - F5 - G5 - A5 - Bb5 - A5 - G5 -',
  'Bb5! - D6 - Bb5 - F5 - D5 - Bb4 - D5 - F5 -',
  'C6! - E6 - C6 - G5 - E5 - C5 - E5 - G5 -',
  'D6! - C6 - Bb5 - A5 - G5 - F5 - E5 - D5 -',
  'G5! - Bb5 - D6 - G6 - F6 - D6 - Bb5 - G5 -',
  'Bb5 - A5 - G5 - F5 - G5 - A5 - Bb5 - D6 -',
  'C#6 C#6 C#6 C#6 A5 A5 A5 A5 E6 E6 E6 E6 C#6 C#6 A5 A5',
];

const SOV_A_LEAD_2 = [
  'A4! - D5 - F5 - A5 - A5 - A5 - F5 - D5 -',
  'A4 - C#5 - D5 - E5 - F5 - G5 - F5 - E5 -',
  'F5! - Bb5 - F5 - D5 - Bb4 - F4 - Bb4 - D5 -',
  'G5! - C6 - G5 - E5 - C5 - G4 - C5 - E5 -',
  'A5! - A5 - G5 - F5 - E5 - D5 - C#5 - A4 -',
  'D5! - G5 - Bb5 - D6 - C6 - Bb5 - G5 - D5 -',
  'F5 - F5 - E5 - D5 - E5 - F5 - G5 - Bb5 -',
  'A5 A5 A5 A5 E5 E5 E5 E5 C#6 C#6 C#6 C#6 A5 A5 E5 E5',
];

const SOVEREIGN_A: TrackSection = {
  name: 'loop_A_sovereign_assault',
  bars: 8,
  patterns: {
    0: join(...SOV_A_ROOTS.map((r, i) => (i === 7 ? sovereignBrake(r) : sovereignChug(r)))),
    1: join(...SOV_A_LEAD_1),
    2: join(...SOV_A_LEAD_2),
    3: join(...SOV_A_ROOTS.map(stabDouble)),
    ...otakebiKit('A'),
  },
};

const SOV_B_ROOTS = ['Bb', 'C', 'D', 'F', 'G', 'A', 'Bb', 'A'] as const;

const SOV_B_LEAD = [
  'Bb5! - - - F5 - - - D5 - F5 - Bb5 - D6 -',
  'C6! - - - G5 - - - E5 - G5 - C6 - E6 -',
  'D6! - - - A5 - - - F5 - A5 - D6 - F6 -',
  'F6! - E6 - C6 - A5 - F5 - A5 - C6 - F6 -',
  'G6! - - - D6 - - - Bb5 - D6 - G6 - F6 -',
  'E6! - - - C#6 - - - A5 - C#6 - E6 - A6 -',
  'Bb5 - D6 - F6 - D6 - Bb5 - D6 - F6 - G6 -',
  'A6! - - - G6 - E6 - C#6 - - - A5 - - -',
];

const SOV_B_BRASS = [
  'F5! - - - . . . . D5 - - - Bb4 - - -',
  'G5! - - - . . . . E5 - - - C5 - - -',
  'A5! - - - . . . . F5 - - - D5 - - -',
  'C6! - - - A5 - - - F5 - - - A5 - - -',
  'D6! - - - Bb5 - - - G5 - - - Bb5 - - -',
  'C#6! - - - A5 - - - E5 - - - A5 - - -',
  'D6! - - - Bb5 - - - F5 - - - Bb5 - - -',
  'E6! - - - C#6 - - - A5 - - - E5 - - -',
];

const SOV_B_BELLS: Readonly<Record<string, string>> = {
  Bb: bellRun('Bb4', 'D5', 'F5', 'Bb5'),
  C: bellRun('C5', 'E5', 'G5', 'C6'),
  D: bellRun('D5', 'F5', 'A5', 'D6'),
  F: bellRun('F5', 'A5', 'C6', 'F6'),
  G: bellRun('G5', 'Bb5', 'D6', 'G6'),
  A: bellRun('A5', 'C#6', 'E6', 'A6'),
};

const SOVEREIGN_B: TrackSection = {
  name: 'loop_B_crimson_coronation',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'brass_fanfare', 3: 'bell_arctic' },
  patterns: {
    0: join(...SOV_B_ROOTS.map((r, i) => (i === 7 ? sovereignBrake(r) : sovereignChug(r)))),
    1: join(...SOV_B_LEAD),
    2: join(...SOV_B_BRASS),
    3: join(...SOV_B_ROOTS.map((r) => SOV_B_BELLS[r] as string)),
    ...otakebiKit('B'),
  },
};

export const BGM_BOSS_SOVEREIGN: TrackData = {
  id: 'bgm_boss_sovereign',
  title: 'Crimson Sovereign',
  bpm: 172,
  stepsPerBar: 16,
  key: 'D harmonic minor',
  channels: OTAKEBI_CHANNELS,
  intro: [SOVEREIGN_INTRO],
  loop: [SOVEREIGN_A, SOVEREIGN_B],
};
