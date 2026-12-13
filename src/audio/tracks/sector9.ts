/**
 * Sector 9 — "Iron Bastion" armored fortress march FM-rock.
 *
 * `bgm_sector9` — "Iron Bastion": 156 BPM in 4/4, Bb minor lifting into Db major (with A natural
 *   leading tone on V). 4-bar armored klaxon intro (bars 1–2 double as a balanced, snare-free
 *   Refit Bay loop; bars 3–4 mount a militaristic flam buildup) → 24-bar 3-section loop (36.9 s):
 *   - A (8b, Bb minor): Aggressive `synth_brass_edge` staccato military riff with 16th pickups &
 *     beat-4 rests punched by `chord_crunch` power chords, over a militaristic snare-flam cadence
 *     and synced even-bar anvil accents.
 *   - B (8b, Db major): Fortress breach (`lead_shred` + `synth_brass_edge` stabs + `pad_shimmer`).
 *   - C (8b, descending siege march Bbm → Ab → Gb → F): Gothic cathedral `organ_sovereign`
 *     counterpoint trading blows with `lead_shred` and `brass_fanfare`.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import type { TrackChannel, TrackData, TrackSection } from '../types';

const join = (...bars: string[]): string => bars.join(' | ');

type BastionRoot = 'Bb' | 'Gb' | 'Ab' | 'Db' | 'Eb' | 'F';

interface BastionChord {
  readonly bassLo: string;
  readonly bassHi: string;
  readonly bass5: string;
  readonly bass3: string;
  readonly crunch: string;
  readonly stab: string;
  readonly stab5: string;
  readonly pad: string;
}

/** Explicit diatonic Bb-minor / Db-major chord tones (A natural only on V = F). */
const CHORDS: Readonly<Record<BastionRoot, BastionChord>> = {
  Bb: {
    bassLo: 'Bb1',
    bassHi: 'Bb2',
    bass5: 'F2',
    bass3: 'Db2',
    crunch: 'Bb2',
    stab: 'Bb3',
    stab5: 'F4',
    pad: 'Bb3',
  },
  Gb: {
    bassLo: 'Gb1',
    bassHi: 'Gb2',
    bass5: 'Db2',
    bass3: 'Bb1',
    crunch: 'Gb2',
    stab: 'Gb3',
    stab5: 'Db4',
    pad: 'Gb3',
  },
  Ab: {
    bassLo: 'Ab1',
    bassHi: 'Ab2',
    bass5: 'Eb2',
    bass3: 'C2',
    crunch: 'Ab2',
    stab: 'Ab3',
    stab5: 'Eb4',
    pad: 'Ab3',
  },
  Db: {
    bassLo: 'Db2',
    bassHi: 'Db3',
    bass5: 'Ab2',
    bass3: 'F2',
    crunch: 'Db2',
    stab: 'Db4',
    stab5: 'Ab4',
    pad: 'Db4',
  },
  Eb: {
    bassLo: 'Eb2',
    bassHi: 'Eb3',
    bass5: 'Bb2',
    bass3: 'Gb2',
    crunch: 'Eb2',
    stab: 'Eb4',
    stab5: 'Bb4',
    pad: 'Eb4',
  },
  F: {
    bassLo: 'F1',
    bassHi: 'F2',
    bass5: 'C2',
    bass3: 'A1',
    crunch: 'F2',
    stab: 'F3',
    stab5: 'C4',
    pad: 'F3',
  },
};

/** Relentless 16th armored siege-march bass. */
function siegeBass(root: BastionRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! ${c.bassLo} . ${c.bassLo} ${c.bassHi} . ${c.bassLo} . ${c.bassLo}! ${c.bassLo} . ${c.bass5} . ${c.bass3} ${c.bass5} .`;
}

/** Heavy double-beat siege-organ march bass for Section C. */
function marchOrganBass(root: BastionRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! - ${c.bassLo} . ${c.bass5} - ${c.bassHi} . ${c.bassLo}! - ${c.bass5} . ${c.bass3} - ${c.bassLo} .`;
}

/** Fortress cadence brake bar. */
function siegeBrake(root: BastionRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! . ${c.bassHi} . ${c.bass5} . ${c.bass3} . ${c.bassLo} ${c.bassLo} ${c.bass5} ${c.bassHi} ${c.bassLo}! - - .`;
}

/** Staccato power-chord punch answering beat-4 rests in Section A. */
const bastionCrunch = (root: BastionRoot): string => {
  const r = CHORDS[root].crunch;
  return `${r}! - . . . . ${r} . . . . . ${r}! . ${r}! .`;
};

/** Syncopated synth-brass punch for Section B. */
const breachBrass = (root: BastionRoot): string => {
  const c = CHORDS[root];
  return `${c.stab}! - . . . . . . . ${c.stab5} - . ${c.stab}! . ${c.stab5} .`;
};

/** Whole-bar pad. */
const padHold = (root: BastionRoot): string => `${CHORDS[root].pad} - - - - - - - - - - - - - - -`;

// ---------------------------------------------------------------------------
// Kit — militaristic snare-flam cadence + synced bar-2/4/6/8 anvil accents
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 56, vel: 0.96 },
  f: { patch: 'snare_fm', note: 59, vel: 0.54 }, // tight military flam grace
  g: { patch: 'snare_fm', note: 56, vel: 0.42 },
  T: { patch: 'timpani_sub', note: 34, vel: 1 }, // Bb1
  t: { patch: 'timpani_sub', note: 41, vel: 0.72 }, // F2
  a: { patch: 'anvil_clang', note: 65, vel: 0.64 }, // F4
  A: { patch: 'anvil_clang', note: 70, vel: 0.88 }, // Bb4
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.48 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.75 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.85 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.86, pan: 0 },
  { channel: 1, patch: 'synth_brass_edge', volume: 0.86, pan: -0.08 },
  { channel: 2, patch: 'chord_crunch', volume: 0.62, pan: 0.28 },
  { channel: 3, patch: 'brass_harmony', volume: 0.72, pan: -0.28 },
  { channel: 4, patch: 'kick_fm', volume: 0.98, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.78, pan: 0.25, drums: DRUM_PSG },
];

// A: Militaristic snare-flam cadence + synced bar-2/4/6/8 anvils
const KICK_A_ODD = 'k! . . . k . k . k! . . k . . k .';
const KICK_A_EVEN = 'k! . . k . . k . k! . . . k . k .';
const SNARE_A_ODD = '. . . f s! . . g . . . f s! . g .';
const SNARE_A_EVEN = '. . . f s! . . . . . f s! a . A .';
const HATS_A = 'H . h . S . h . H . h h S . h .';
const HATS_A_C = 'C . h . S . h . H . h h S . h .';

// B: Breach double-flam velocity drive + synced bar-2/4/6/8 anvils
const KICK_B = 'k! . k . k . . k k! . k . k . k .';
const SNARE_B_ODD = '. . . f s! . g . . . f s! . . g .';
const SNARE_B_EVEN = '. . . f s! . g . . . a . s! . A .';
const HATS_B = 'H h . h S . h h H h . h S . o h';
const HATS_B_C = 'C h . h S . h h H h . h S . o h';

// C: Heavy iron cathedral march (timpani + military flam + even-bar anvil)
const KICK_C = 'k! . . . . . k . k! . . k . . k .';
const SNARE_C_ODD = 'T . . f s! . . . T . . f s! . g .';
const SNARE_C_EVEN = 'T . . f s! . a . T . . f s! . A .';
const HATS_C = 'H . . h S . h . H . . h S . o .';
const HATS_C_C = 'C . . h S . h . H . . h S . o .';

const KICK_FILL = 'k! . k . k . k k k k . k k k k .';
const SNARE_FILL = 'f s! . s f s! . s s s f s! A! . A! .';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

function bastionKit(variant: 'A' | 'B' | 'C'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const evenBar = b % 2 === 1;
    if (b === 7) {
      k.push(KICK_FILL);
      s.push(SNARE_FILL);
      h.push(HATS_FILL);
      continue;
    }
    if (variant === 'A') {
      k.push(evenBar ? KICK_A_EVEN : KICK_A_ODD);
      s.push(evenBar ? SNARE_A_EVEN : SNARE_A_ODD);
      h.push(b === 0 ? HATS_A_C : HATS_A);
    } else if (variant === 'B') {
      k.push(KICK_B);
      s.push(evenBar ? SNARE_B_EVEN : SNARE_B_ODD);
      h.push(b === 0 ? HATS_B_C : HATS_B);
    } else {
      k.push(KICK_C);
      s.push(evenBar ? SNARE_C_EVEN : SNARE_C_ODD);
      h.push(b === 0 ? HATS_C_C : HATS_C);
    }
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — 4-bar armored klaxon (bars 1–2 double as snare-free Refit Bay loop)
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_bastion',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    // Bars 1–2: sustained breathy bass (3 hits/bar) on Bbm → Gb (ZERO chord clash!).
    0: join(
      'Bb1! - - - - - . . Bb1 - - - F2 - - .',
      'Gb1! - - - - - . . Gb1 - - - Db2 - - .',
      'Eb2! - - . Bb2 - Eb2 . Gb1! - - . Db2 - Gb1 .',
      'F1! - F1 . C2 - F2 . F1 F1 C2 . F1! - - .',
    ),
    1: join(
      'Bb4! - - Db5 - - F5 - . . . . . . . .',
      'Gb4! - - Bb4 - - Db5 - . . . . . . . .',
      'Eb5! - - Gb5 - - Bb5 - Gb5! - - Db5 - - Bb4 .',
      'F5! - - C5 - - A4 . C5 F5 A5 . F5! - - .',
    ),
    // Matched exact chord roots (Bb / Gb / Eb->Gb / F) so zero clashes!
    2: join(
      'Bb2! - - - . . . . Bb2 - - - . . . .',
      'Gb2! - - - . . . . Gb2 - - - . . . .',
      'Eb2! - - - . . . . Gb2! - - - . . . .',
      'F2! - - - . . . . F2! . F2! . F2! - . .',
    ),
    // Ch3 (Refit voice): sounds on step 0, balanced armored brass harmony in bars 1–2.
    3: join(
      'F4! - - - Db4 - - - Bb3 - - - F4 - - .',
      'Db4! - - - Bb3 - - - Gb3 - - - Db4 - - .',
      'Bb4! - - . Gb4 - Eb4 . Bb4! - - . Gb4 - Db4 .',
      'C5! - - . A4 - F4 . A4 - C5 - F5 - - .',
    ),
    4: join(
      'k! . . . . . . . k . . . . . . .',
      'k! . . . . . . . k . . . . . . .',
      'k! . . k . . k . k! . . k . . k .',
      'k! . k . k . k k k k k k k k k .',
    ),
    // Bars 1–2: ZERO snare_fm! Symmetric timpani + gentle beat-4 anvil for Refit Bay.
    5: join(
      'T! . . . . . t . T . . . a . . .',
      'T! . . . . . t . T . . . a . . .',
      'T! . . f s! . . g T! . . f s! . a .',
      'f s! . s f s! . s s s f s! A! . A! .',
    ),
    6: join(
      'C . . . h . . . H . . . h . . .',
      'H . . . h . . . H . . . h . o .',
      'H . h . S . h . H . h . S . o h',
      'H h h h S h h h C . . . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — Bb-minor armored siege march (8 bars, synth_brass_edge lead)
// ---------------------------------------------------------------------------

const A_ROOTS: readonly BastionRoot[] = ['Bb', 'Bb', 'Gb', 'Ab', 'Bb', 'Eb', 'Gb', 'F'];

const A_LEAD = [
  'Bb4! . Bb4 Db5 - F5! - Db5 Bb4 . F4 Bb4 . . . .',
  'Db5! - - F5 - Bb5! . F5 Db5 . Bb4 Db5 . . . .',
  'Gb5! - - Db5 - Bb4 Gb4 . Bb4 - Db5! . . . . .',
  'Ab5! - - Eb5 - C5 Ab4 . C5 - Eb5! . . . . .',
  'Bb4! . Db5 F5! - - Bb5 . F5 - Db5 Bb4 . . . .',
  'Eb5! - - Gb5 - Bb5! . Gb5 Eb5 . Bb4 Eb5 . . . .',
  'Gb5! - - Db5 - Bb4 Gb5 . Bb5 - Db6! . . . . .',
  'C6! - - A5 - F5 C5 . F5 A5 C6! . . . . .',
];

const A_HARM = [
  'F4! - - . . . . . . . . . F4 Db4 Bb3 .',
  'Bb4! - - . . . . . . . . . F4 Db4 Bb3 .',
  'Db4! - - . . . . . . . . . Gb4 Db4 Bb3 .',
  'Eb4! - - . . . . . . . . . Ab4 Eb4 C4 .',
  'F4! - - . . . . . . . . . F4 Db4 Bb3 .',
  'Bb4! - - . . . . . . . . . Gb4 Eb4 Bb3 .',
  'Db4! - - . . . . . . . . . Gb4 Db4 Bb3 .',
  'A4! - - . . . . . . . . . F4 C4 A3 .',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_citadel_wall',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? siegeBrake(r) : siegeBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(bastionCrunch)),
    3: join(...A_HARM),
    ...bastionKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — Db-major fortress breach (8 bars, lead_shred + synth_brass_edge)
// ---------------------------------------------------------------------------

const B_ROOTS: readonly BastionRoot[] = ['Db', 'Ab', 'Bb', 'Gb', 'Db', 'Eb', 'Gb', 'F'];

const B_LEAD = [
  'Db5! - F5 Ab5! - - Db6 . Ab5 - F5 Db5 . . . .',
  'Eb5! - - C5 - Ab4 Eb5 . Ab5 - C6! . Eb6 . . .',
  'F5! - Db5 Bb4! - - F5 . Bb5 - Db6! . Bb5 . . .',
  'Gb5! - - Db5 - Bb4 Gb4 . Bb4 Db5 Gb5 . Db5 . . .',
  'Ab5! - F5 Db5! - F5 Ab5 . Db6 - F6! . Db6 . . .',
  'Eb6! - - Bb5 - Gb5 Eb5 . Gb5 Bb5 Eb6 . Bb5 . . .',
  'Db6! - - Bb5 - Gb5 Db5 . Gb5 Bb5 Db6! . Bb5 . . .',
  'C6! - - A5 - F5 C5 . A4 C5 F5! . . . . .',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_breach',
  bars: 8,
  channelPatches: { 1: 'lead_shred', 2: 'synth_brass_edge', 3: 'pad_shimmer' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? siegeBrake(r) : siegeBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_ROOTS.map(breachBrass)),
    3: join(...B_ROOTS.map(padHold)),
    ...bastionKit('B'),
  },
};

// ---------------------------------------------------------------------------
// C section — gothic siege-march bridge (8 bars, organ_sovereign counterpoint)
// ---------------------------------------------------------------------------

const C_ROOTS: readonly BastionRoot[] = ['Bb', 'Ab', 'Gb', 'F', 'Eb', 'Db', 'Gb', 'F'];

const C_LEAD = [
  'Bb5! - - F5 - - Db5 . F5 Bb5 Db6 . . . . .',
  'Ab5! - - Eb5 - - C5 . Eb5 Ab5 C6 . . . . .',
  'Gb5! - - Db5 - - Bb4 . Db5 Gb5 Bb5 . . . . .',
  'F5! - - C5 - A4 F4 . A4 C5 F5! . . . . .',
  'Gb5! - Bb5 Eb6! - - Bb5 . Gb5 - Eb5 Bb4 . . . .',
  'F5! - Ab5 Db6! - - Ab5 . F5 - Db5 Ab4 . . . .',
  'Bb5! - Db6 Gb5! - - Db5 . Bb4 Db5 Gb5 . Db5 . . .',
  'C6! - - A5 - F5 C5 . F5 A5 C6! . F6 . . .',
];

// Cathedral organ_sovereign trades Gothic counterpoint in lead gaps + dark chords.
const C_ORGAN = [
  'Bb3! - - - . . . . . . . . F4 Db4 Bb3 .',
  'Ab3! - - - . . . . . . . . Eb4 C4 Ab3 .',
  'Gb3! - - - . . . . . . . . Db4 Bb3 Gb3 .',
  'F3! - - - . . . . . . . . C4 A3 F3 .',
  'Eb4! - - - . . . . . . . . Bb4 Gb4 Eb4 .',
  'Db4! - - - . . . . . . . . Ab4 F4 Db4 .',
  'Gb3! - - - . . . . . . . . Bb4 Db4 Gb4 .',
  'F3! - - - C4 - - - F4! - - - C4 - - .',
];

const C_BRASS = [
  'F4! - - - . . . . Db4 - - - . . . .',
  'Eb4! - - - . . . . C4 - - - . . . .',
  'Db4! - - - . . . . Bb3 - - - . . . .',
  'C4! - - - . . . . A3 - - - . . . .',
  'Bb4! - - - . . . . Gb4 - - - . . . .',
  'Ab4! - - - . . . . F4 - - - . . . .',
  'Db4! - - - . . . . Bb3 - - - . . . .',
  'A4! - - - . . . . C5! - - - F5 - - .',
];

const C_SECTION: TrackSection = {
  name: 'loop_C_siege_organ',
  bars: 8,
  channelPatches: { 1: 'lead_shred', 2: 'organ_sovereign', 3: 'brass_fanfare' },
  patterns: {
    0: join(...C_ROOTS.map((r, i) => (i === 7 ? siegeBrake(r) : marchOrganBass(r)))),
    1: join(...C_LEAD),
    2: join(...C_ORGAN),
    3: join(...C_BRASS),
    ...bastionKit('C'),
  },
};

export const BGM_SECTOR9: TrackData = {
  id: 'bgm_sector9',
  title: 'Iron Bastion',
  bpm: 156,
  stepsPerBar: 16,
  key: 'Bb minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION, C_SECTION],
};
