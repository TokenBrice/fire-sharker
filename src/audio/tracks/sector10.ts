/**
 * Sector 10 — "Apex Overlord" final-stage stratosphere climax FM-rock.
 *
 * `bgm_sector10` — "Stratosphere Apex": 162 BPM in 4/4, C minor lifting into Eb major (with B
 *   natural leading tone on V = G). Distinct from Crimson Sovereign's G harmonic minor!
 *   4-bar orbital launch intro (bars 1–2 double as a balanced, snare-free Refit Bay loop with
 *   bar 2's `starBell` splitting cleanly on step 8 across Ab → Bb for zero dissonance) →
 *   24-bar 3-section loop (35.6 s):
 *   - A (8b, C minor): Heroic Toaplan sky-anthem climb (`lead_shred`) with syncopated rests,
 *     answered by `brass_fanfare` stabs and crystalline `bell_arctic` arpeggios.
 *   - B (8b, Eb major): Twin-lead contrapuntal duel (`lead_heroic` on ch2 plays genuine answer
 *     fills on beats 3–4 during ch1's rests, not lockstep shadows).
 *   - C (8b, C minor → Eb → Ab → G): Opens with a 4-bar stratospheric half-time timpani swell
 *     before an explosive 4-bar full reentry into A.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import type { TrackChannel, TrackData, TrackSection } from '../types';

const join = (...bars: string[]): string => bars.join(' | ');

type ApexRoot = 'C' | 'Ab' | 'Bb' | 'Eb' | 'F' | 'G';

interface ApexChord {
  readonly bassLo: string;
  readonly bassHi: string;
  readonly bass5: string;
  readonly bass3: string;
  readonly stab: string;
  readonly stab5: string;
  readonly pad: string;
  readonly bell: readonly [string, string, string, string];
}

/** Explicit diatonic C-minor / Eb-major chord tones (B natural only on V = G). */
const CHORDS: Readonly<Record<ApexRoot, ApexChord>> = {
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
  Bb: {
    bassLo: 'Bb1',
    bassHi: 'Bb2',
    bass5: 'F2',
    bass3: 'D2',
    stab: 'Bb3',
    stab5: 'F4',
    pad: 'Bb3',
    bell: ['Bb4', 'D5', 'F5', 'Bb5'],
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
  F: {
    bassLo: 'F1',
    bassHi: 'F2',
    bass5: 'C2',
    bass3: 'Ab1',
    stab: 'F3',
    stab5: 'C4',
    pad: 'F3',
    bell: ['F4', 'Ab4', 'C5', 'F5'],
  },
  G: {
    bassLo: 'G1',
    bassHi: 'G2',
    bass5: 'D2',
    bass3: 'B1',
    stab: 'G3',
    stab5: 'D4',
    pad: 'G3',
    bell: ['G4', 'B4', 'D5', 'G5'],
  },
};

/** High-velocity 16th stratosphere bass. */
function apexBass(root: ApexRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! ${c.bassLo} ${c.bassHi} . ${c.bassLo} ${c.bassLo} ${c.bass5} . ${c.bassLo}! ${c.bassLo} ${c.bassHi} . ${c.bass5} ${c.bass3} ${c.bassLo} .`;
}

/** Half-time stratospheric swell bass (bars 1–4 of C). */
function swellBass(root: ApexRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! - - - - - . . ${c.bass5} - - - ${c.bassHi} - . .`;
}

/** Apex cadence brake bar. */
function apexBrake(root: ApexRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! . ${c.bassHi} . ${c.bass5} . ${c.bass3} . ${c.bassLo} ${c.bassLo} ${c.bass5} ${c.bassHi} ${c.bassLo}! - - .`;
}

/** Syncopated orbital fanfare stab. */
const apexStab = (root: ApexRoot): string => {
  const c = CHORDS[root];
  return `${c.stab}! - . . . . . . . ${c.stab5} - . . ${c.stab}! - .`;
};

/** Whole-bar shimmer pad. */
const padHold = (root: ApexRoot): string => `${CHORDS[root].pad} - - - - - - - - - - - - - - -`;

/** Full-bar starlight 16th bell arpeggio. */
function starBell(root: ApexRoot): string {
  const [a, b, c, d] = CHORDS[root].bell;
  return `${a} ${b} ${c} ${d} ${c} ${b} ${a} ${b} ${a} ${b} ${c} ${d} ${c} ${b} ${c} ${d}`;
}

/** Split-bar starlight bell arpeggio (first 8 steps = rootA, last 8 steps = rootB). */
function starBellSplit(rootA: ApexRoot, rootB: ApexRoot): string {
  const [a1, b1, c1, d1] = CHORDS[rootA].bell;
  const [a2, b2, c2, d2] = CHORDS[rootB].bell;
  return `${a1} ${b1} ${c1} ${d1} ${c1} ${b1} ${a1} ${b1} ${a2} ${b2} ${c2} ${d2} ${c2} ${b2} ${c2} ${d2}`;
}

// ---------------------------------------------------------------------------
// Kit — stratospheric velocity groove + half-time orbital swell in C
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.42 },
  T: { patch: 'timpani_sub', note: 36, vel: 1 }, // C2
  t: { patch: 'timpani_sub', note: 43, vel: 0.74 }, // G2
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.48 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.76 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.85 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.86, pan: 0 },
  { channel: 1, patch: 'lead_shred', volume: 0.86, pan: -0.1 },
  { channel: 2, patch: 'brass_fanfare', volume: 0.76, pan: 0.22 },
  { channel: 3, patch: 'bell_arctic', volume: 0.62, pan: -0.25 },
  { channel: 4, patch: 'kick_fm', volume: 0.98, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.88, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.78, pan: 0.25, drums: DRUM_PSG },
];

// A: Stratospheric syncopated velocity drive
const KICK_A = 'k! . . k . k . . k! . . k . k . k';
const SNARE_A = '. . . . s! . . g . . . g s! . g .';
const HATS_A = 'H . o . S . h h H . o . S . h h';
const HATS_A_C = 'C . o . S . h h H . o . S . h h';

// B: Twin-lead sprint groove
const KICK_B = 'k! . k . . k k . k! . k . . k k k';
const SNARE_B = '. . . . s! . g . . t . . s! . g g';
const HATS_B = 'H h o h S h h . H h o h S h o h';
const HATS_B_C = 'C h o h S h h . H h o h S h o h';

// C1–4: Stratospheric half-time timpani swell; C5–7: Explosive full reentry
const KICK_C_SWELL = 'k! . . . . . k . . . . . . . k .';
const SNARE_C_SWELL = 'T! . . . . . t . s! . . . . . t .';
const HATS_C_SWELL = 'H . . . h . . . S . . . h . o .';
const KICK_C_REENTRY = 'k! k . k . k k . k! k . k . k k k';
const SNARE_C_REENTRY = 'T . . . s! . g . T . s . s! . g .';
const HATS_C_REENTRY = 'H h h h S h o h H h h h S h o h';

const KICK_FILL = 'k! . k k . k k k k k k k k k k .';
const SNARE_FILL = 'T . t . s . s s T . t . s! s! s! .';
const HATS_FILL = 'H . h . S h h h C . . . . . . .';

function apexKit(variant: 'A' | 'B' | 'C'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    if (b === 7) {
      k.push(KICK_FILL);
      s.push(SNARE_FILL);
      h.push(HATS_FILL);
      continue;
    }
    if (variant === 'A') {
      k.push(KICK_A);
      s.push(SNARE_A);
      h.push(b === 0 ? HATS_A_C : HATS_A);
    } else if (variant === 'B') {
      k.push(KICK_B);
      s.push(SNARE_B);
      h.push(b === 0 ? HATS_B_C : HATS_B);
    } else {
      const reentry = b >= 4;
      k.push(reentry ? KICK_C_REENTRY : KICK_C_SWELL);
      s.push(reentry ? SNARE_C_REENTRY : SNARE_C_SWELL);
      h.push(b === 0 || b === 4 ? HATS_B_C : reentry ? HATS_C_REENTRY : HATS_C_SWELL);
    }
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — 4-bar orbital launch (bars 1–2 double as snare-free Refit Bay loop)
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_apex',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    // Bars 1–2: sustained breathy bass (Cm, then Ab -> Bb split cleanly at step 8!).
    0: join(
      'C2! - - - - - . . C2 - - - G2 - - .',
      'Ab1! - - - - - . . Bb1 - - - F2 - - .',
      'C2! - - . Eb2 - - . F1! - - . Ab1 - - .',
      'G1! - G1 . D2 - G2 . G1 G1 D2 . G1! - - .',
    ),
    1: join(
      'C5! - - - - - . . G5 - - - . . . .',
      'Ab5! - - - - - . . Bb5 - - - . . . .',
      'G5! - - Eb5 - - C5 . Ab5! - - F5 - - C5 .',
      'G5! - - - - - . . B5 - D6 - G5! - - .',
    ),
    // Ch2 (Refit voice): sounds on step 0, balanced proclamation matching Cm / Ab->Bb.
    2: join(
      'G4! - - - - - . . Eb5 - - - . . . .',
      'Eb5! - - - - - . . F5 - - - . . . .',
      'Eb5! - - C5 - - G4 . C5! - - Ab4 - - F4 .',
      'D5! - - - - - . . G5 - - - D5! - - .',
    ),
    // Ch3 (Refit voice): sounds on step 0; bar 2 splits cleanly at step 8 (Ab -> Bb, ZERO dissonance!).
    3: join(
      starBell('C'),
      starBellSplit('Ab', 'Bb'),
      starBellSplit('C', 'F'),
      starBell('G'),
    ),
    4: join(
      'k! . . . . . . . k . . . . . . .',
      'k! . . . . . . . k . . . . . . .',
      'k! . . k . . k . k! . . k . . k .',
      'k! . k k . k k k k k k k k k k .',
    ),
    // Bars 1–2: ZERO snare_fm! Symmetric orbital timpani pulse for Refit Bay.
    5: join(
      'T! . . . . . t . T . . . . . t .',
      'T! . . . . . t . T . . . . . t .',
      'T! . t . T . t . s . . g s . s .',
      'T . t . s . s s T . t . s! s! s! .',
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
// A section — C-minor stratosphere sky-anthem (8 bars)
// ---------------------------------------------------------------------------

const A_ROOTS: readonly ApexRoot[] = ['C', 'C', 'Ab', 'Bb', 'C', 'F', 'Ab', 'G'];

const A_LEAD = [
  'C5! - - Eb5 - - G5 . C6! - G5 Eb5 . . . .',
  'G5! - Eb5 C5 - - G4 . C5 Eb5 G5 C6 . . . .',
  'Ab5! - - Eb5 - - C5 . Eb5 - Ab5! - C6 . . .',
  'Bb5! - - F5 - - D5 . F5 - Bb5! - D6 . . .',
  'Eb6! - - C6 - G5 Eb5 . G5 C6 Eb6! . C6 . . .',
  'F5! - Ab5 C6! - - F6 . C6 - Ab5 F5 . . . .',
  'Eb6! - - C6 - Ab5 Eb5 . Ab5 C6 Eb6 . C6 . . .',
  'D6! - - B5 - G5 D5 . G5 B5 D6! . . . . .',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_stratosphere',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? apexBrake(r) : apexBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_ROOTS.map(apexStab)),
    3: join(...A_ROOTS.map(starBell)),
    ...apexKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — Eb-major twin-lead contrapuntal duel (8 bars, ch2 answers ch1!)
// ---------------------------------------------------------------------------

const B_ROOTS: readonly ApexRoot[] = ['Eb', 'Bb', 'Ab', 'Bb', 'Eb', 'C', 'Ab', 'G'];

// Ch1 soars on beats 1–3 with breathing rests on beats 3–4 for ch2 answer fills.
const B_LEAD_1 = [
  'Eb5! - G5 Bb5! - - Eb6 . Bb5 - . . . . . .',
  'D6! - - Bb5 - F5 D5 . F5 - . . . . . .',
  'C6! - - Ab5 - Eb5 C5 . Eb5 - . . . . . .',
  'D6! - - Bb5 - F5 Bb5 . D6 - . . . . . .',
  'Eb6! - - Bb5 - G5 Eb5 . G5 Bb5 Eb6 . . . . .',
  'C6! - - G5 - Eb5 C5 . Eb5 G5 C6 . . . . .',
  'Ab5! - C6 Eb6! - - C6 . Ab5 - . . . . . .',
  'D6! - - B5 - G5 D5 . G5 - . . . . . .',
];

// Ch2 (`lead_heroic`): genuine contrapuntal answer fills on beats 3–4 (NOT lockstep shadows!).
const B_LEAD_2 = [
  'G4! - - . . . . . . . G5 Bb5 Eb6 Bb5 G5 .',
  'F4! - - . . . . . . . F5 Bb5 D6 Bb5 F5 .',
  'Eb4! - - . . . . . . . Eb5 Ab5 C6 Ab5 Eb5 .',
  'F4! - - . . . . . . . F5 D5 Bb4 D5 F5 .',
  'Bb4! - - . . . . . . . . . G5 Bb5 Eb6 .',
  'G4! - - . . . . . . . . . Eb5 G5 C6 .',
  'Eb4! - - . . . . . . . C5 Eb5 Ab5 C6 Eb6 .',
  'B4! - - . . . . . . . D5 G5 B5 D6 B5 .',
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

// ---------------------------------------------------------------------------
// C section — stratospheric half-time swell (bars 1–4) → explosive reentry (5–8)
// ---------------------------------------------------------------------------

const C_ROOTS: readonly ApexRoot[] = ['Ab', 'Bb', 'C', 'Eb', 'F', 'Ab', 'Bb', 'G'];

const C_LEAD = [
  'Ab5! - - - . . Eb5 - C5 - - Ab4 . . . .',
  'Bb5! - - - . . F5 - D5 - - Bb4 . . . .',
  'C6! - - - . . G5 - Eb5 - - C5 . . . .',
  'Eb6! - - - . . Bb5 - G5 - Eb5 Bb4 . . . .',
  'F5! . Ab5 C6! - F6 C6 Ab5 F5! . Ab5 C6 . . . .',
  'Ab5! . C6 Eb6! - C6 Ab5 Eb5 C5! . Eb5 Ab5 . . . .',
  'Bb5! . D6 F6! - D6 Bb5 F5 D5! . F5 Bb5 . . . .',
  'G5! . B5 D6! - B5 G5 D5 B4! D5 G5 B5 D6! - . .',
];

const C_SYNTH_BRASS = [
  'Eb4! - - - . . . . C4 - - - . . . .',
  'F4! - - - . . . . D4 - - - . . . .',
  'G4! - - - . . . . Eb4 - - - . . . .',
  'Bb4! - - - . . . . G4 - - - . . . .',
  'F4! - . . . . . . . . . . C5 Ab4 F4 .',
  'Ab4! - . . . . . . . . . . Eb5 C5 Ab4 .',
  'Bb4! - . . . . . . . . . . F5 D5 Bb4 .',
  'G4! - . . B4 - . . D5! - - - G5! - . .',
];

const C_SECTION: TrackSection = {
  name: 'loop_C_orbital_break',
  bars: 8,
  channelPatches: { 0: 'bass_slap', 2: 'synth_brass_edge', 3: 'pad_shimmer' },
  patterns: {
    0: join(
      ...C_ROOTS.map((r, i) => (i < 4 ? swellBass(r) : i === 7 ? apexBrake(r) : apexBass(r))),
    ),
    1: join(...C_LEAD),
    2: join(...C_SYNTH_BRASS),
    3: join(...C_ROOTS.map(padHold)),
    ...apexKit('C'),
  },
};

export const BGM_SECTOR10: TrackData = {
  id: 'bgm_sector10',
  title: 'Stratosphere Apex',
  bpm: 162,
  stepsPerBar: 16,
  key: 'C minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION, C_SECTION],
};
