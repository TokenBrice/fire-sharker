/**
 * Sector 8 — "Tempest Trench" storm-sea maritime FM-rock.
 *
 * `bgm_sector8` — "Tempest Armada": 142 BPM in 12/8 (12 triplet eighths per bar), A minor lifting
 *   into C major — the stormy naval sequel to Sector 2's 12/8 gallop.
 *   4-bar storm-surge intro (bars 1–2 double as a balanced, snare-free Refit Bay loop; bars 3–4
 *   build with rolling toms & snares) → 24-bar 3-section loop (40.6 s):
 *   - A (8b, A minor): Rolling 12/8 ocean-swell bass, soaring sea-shanty anthem (`lead_heroic`)
 *     with breathing rests answered in 3rds/6ths by `horn_naval`, over authentic storm-march toms.
 *   - B (8b, C major): Squall break (`bass_overdrive` + `lead_shred` + answering `horn_naval`).
 *   - C (8b, A minor → C → Em climax): Lightning-crest `bell_arctic` arpeggios under twin-storm
 *     shanty climax with thunderous 12/8 tom cascades.
 *
 * Pattern grammar: see `TrackSection` (one token per triplet eighth, 12 per bar).
 */
import type { TrackChannel, TrackData, TrackSection } from '../types';

const join = (...bars: string[]): string => bars.join(' | ');

type TempestRoot = 'A' | 'F' | 'G' | 'C' | 'D' | 'E';

interface TempestChord {
  readonly bassLo: string;
  readonly bassHi: string;
  readonly bass5: string;
  readonly bass3: string;
  readonly pad: string;
  readonly bell: readonly [string, string, string];
}

/** Explicit diatonic A-minor / C-major chord tones (zero scale-snapping clashes). */
const CHORDS: Readonly<Record<TempestRoot, TempestChord>> = {
  A: { bassLo: 'A1', bassHi: 'A2', bass5: 'E2', bass3: 'C2', pad: 'A3', bell: ['A4', 'C5', 'E5'] },
  F: { bassLo: 'F1', bassHi: 'F2', bass5: 'C2', bass3: 'A1', pad: 'F3', bell: ['F4', 'A4', 'C5'] },
  G: { bassLo: 'G1', bassHi: 'G2', bass5: 'D2', bass3: 'B1', pad: 'G3', bell: ['G4', 'B4', 'D5'] },
  C: { bassLo: 'C2', bassHi: 'C3', bass5: 'G2', bass3: 'E2', pad: 'C4', bell: ['C5', 'E5', 'G5'] },
  D: { bassLo: 'D2', bassHi: 'D3', bass5: 'A2', bass3: 'F2', pad: 'D4', bell: ['D5', 'F5', 'A5'] },
  E: { bassLo: 'E2', bassHi: 'E3', bass5: 'B2', bass3: 'G2', pad: 'E3', bell: ['E4', 'G4', 'B4'] },
};

/** Rolling 12/8 ocean-swell slap bass (undulating root → 5th → octave wave). */
function oceanSwellBass(root: TempestRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! - ${c.bass5} ${c.bassHi} - ${c.bass5} ${c.bassLo} - ${c.bass3} ${c.bassHi} - ${c.bass5}`;
}

/** Driving 12/8 squall overdrive bass (B/C sections). */
function squallDriveBass(root: TempestRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! . ${c.bassLo} ${c.bassHi} - ${c.bass5} ${c.bassLo}! . ${c.bass3} ${c.bass5} ${c.bassHi} ${c.bass5}`;
}

/** 12/8 turnaround cadence bar. */
function tempestTurn(root: TempestRoot): string {
  const c = CHORDS[root];
  return `${c.bassLo}! - ${c.bass5} ${c.bassHi} . ${c.bass5} ${c.bass3} ${c.bass5} ${c.bassHi} ${c.bassLo}! - .`;
}

/** Whole-bar 12/8 storm shimmer pad. */
const pad12 = (root: TempestRoot): string => `${CHORDS[root].pad} - - - - - - - - - - -`;

/** Rolling 12/8 lightning bell arpeggio. */
function bell12(root: TempestRoot): string {
  const [a, b, c] = CHORDS[root].bell;
  return `${a} ${b} ${c} ${b} ${a} ${c} ${a} ${b} ${c} ${b} ${c} ${a}`;
}

// ---------------------------------------------------------------------------
// Kit — authentic 12/8 storm-march toms (distinct from Sector 2!)
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.94 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
  T: { patch: 'timpani_sub', note: 33, vel: 1 }, // A1 low tom / storm drum
  t: { patch: 'timpani_sub', note: 40, vel: 0.78 }, // E2 mid tom
  o: { patch: 'timpani_sub', note: 45, vel: 0.68 }, // A2 high tom
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.88 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.48 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.72 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.84 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_slap', volume: 0.86, pan: 0 },
  { channel: 1, patch: 'lead_heroic', volume: 0.86, pan: -0.1 },
  { channel: 2, patch: 'horn_naval', volume: 0.78, pan: 0.26 },
  { channel: 3, patch: 'pad_shimmer', volume: 0.68, pan: -0.28 },
  { channel: 4, patch: 'kick_fm', volume: 0.98, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.88, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.78, pan: 0.25, drums: DRUM_PSG },
];

// A: 12/8 storm-march toms (`T . t s . g T t . s . o`)
const KICK_A = 'k! . . . . k k! . . . k .';
const SNARE_A = 'T . t s . g T t . s . o';
const HATS_A = 'H . h S . h H . h S . o';
const HATS_A_C = 'C . h S . h H . h S . o';

// B: Squall surge 12/8 double-beat push
const KICK_B = 'k! . k . . k k! . k . k k';
const SNARE_B = 'T . . s . g . t . s . o';
const HATS_B = 'H h h S . h H h h S h o';
const HATS_B_C = 'C h h S . h H h h S h o';

// C: Climax hurricane gallop
const KICK_C = 'k! . k k . k k! . k k . k';
const SNARE_C = 'T t . s! . g T t . s! o g';
const HATS_C = 'H h h S h o H h h S h o';
const HATS_C_C = 'C h h S h o H h h S h o';

const KICK_FILL = 'k! . k . k k k . k k k .';
const SNARE_FILL = 'T t o s . s o t s! s! s! .';
const HATS_FILL = 'H . h S h h C . . . . .';

function tempestKit(variant: 'A' | 'B' | 'C'): Pick<Record<number, string>, 4 | 5 | 6> {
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
      k.push(KICK_C);
      s.push(SNARE_C);
      h.push(b === 0 ? HATS_C_C : HATS_C);
    }
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

// ---------------------------------------------------------------------------
// Intro — 4-bar storm surge in 12/8 (bars 1–2 double as snare-free Refit loop)
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_tempest',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    // Bars 1–2: sustained breathy 3 hits/bar for lush Refit Bay loop.
    0: join(
      'A1! - - - - - A1 - - E2 - -',
      'F1! - - - - - F1 - - C2 - -',
      'D2! - - A2 - - G1! - - D2 - -',
      'E2! - - B2 - - E2 . E2 E2 - .',
    ),
    1: join(
      'A4! - - C5 - - E5 - - . . .',
      'F4! - - A4 - - C5 - - . . .',
      'D5! - - F5 - A5 G5 - - D5 - B4',
      'E5! - - - - - B4 - G4 E4 - .',
    ),
    2: join(
      'E4! - - - - - A4 - - C5 - -',
      'C4! - - - - - F4 - - A4 - -',
      'A4! - - D5 - - B4 - - G4 - -',
      'B4! - - - - - G4 - - E4 - .',
    ),
    // Ch3 (Refit voice): sounds on step 0, balanced ocean shimmer in bars 1–2.
    3: join(
      'A3 - - - - - E4 - - - - -',
      'F3 - - - - - C4 - - - - -',
      'D4 - - - - - G3 - - - - -',
      'E3 - - - - - B3 - - - - -',
    ),
    4: join(
      'k! . . . . . k . . . . .',
      'k! . . . . . k . . . . .',
      'k! . . k . . k! . . k . k',
      'k! . k . k k k k k k k .',
    ),
    // Bars 1–2: ZERO snare_fm! Symmetric storm timpani swell for Refit Bay.
    5: join(
      'T! . . . . t T . . . o .',
      'T! . . . . t T . . . o .',
      'T! . t s . g T . t s . o',
      'T t o s . s o t s! s! s! .',
    ),
    6: join(
      'C . . h . . H . . h . .',
      'H . . h . . H . . h . o',
      'H . h S . h H . h S . o',
      'H h h S h h C . . . . .',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — A minor 12/8 sea-shanty anthem (8 bars)
// ---------------------------------------------------------------------------

const A_ROOTS: readonly TempestRoot[] = ['A', 'F', 'G', 'A', 'C', 'G', 'D', 'E'];

const A_LEAD = [
  'A4! - C5 E5 - - A5 - E5 . . .',
  'F5! - - C5 - A4 F4 - A4 C5 . .',
  'G5! - D5 B4 - - D5 - G5 . . .',
  'A5! - E5 C5 - A4 C5 - E5 . . .',
  'C5! - E5 G5 - - C6 - G5 E5 . .',
  'B5! - G5 D5 - B4 G4 - B4 D5 . .',
  'D5! - F5 A5 - - F5 - D5 A4 . .',
  'E5! - - B4 - G4 E4 - G4 B4 . .',
];

// Naval horn answers lead rests in 3rds/6ths (clean chord tones, zero minor-2nds).
const A_HORN = [
  'E4 - - . . . . . . E5 C5 A4',
  'A4 - - . . . . . . . A4 F4',
  'D4 - - . . . . . . B4 G4 D4',
  'E4 - - . . . . . . E5 C5 A4',
  'G4 - - . . . . . . . C5 G4',
  'D4 - - . . . . . . . G4 D4',
  'A4 - - . . . . . . . F4 D4',
  'B4 - - . . . . . . . G4 E4',
];

const A_SECTION: TrackSection = {
  name: 'loop_A_squall',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? tempestTurn(r) : oceanSwellBass(r)))),
    1: join(...A_LEAD),
    2: join(...A_HORN),
    3: join(...A_ROOTS.map(pad12)),
    ...tempestKit('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — C major maelstrom break (8 bars)
// ---------------------------------------------------------------------------

const B_ROOTS: readonly TempestRoot[] = ['C', 'G', 'F', 'G', 'C', 'A', 'F', 'E'];

const B_LEAD = [
  'C5! E5 G5 C6 - - G5 - E5 . . .',
  'D5! G5 B5 D6 - - B5 - G5 . . .',
  'C6! - A5 F5 - - C5 - F5 A5 . .',
  'B5! - G5 D5 - - G4 B4 D5 G5 . .',
  'E5! G5 C6 E6 - - C6 - G5 . . .',
  'A5! - E5 C5 - - A4 C5 E5 A5 . .',
  'F5! A5 C6 F6 - - C6 - A5 F5 . .',
  'E5! - - B4 G4 E4 G4 B4 E5 . . .',
];

const B_HORN = [
  'G4! - - . . . . . . E5 C5 G4',
  'B4! - - . . . . . . D5 B4 G4',
  'A4! - - . . . . . . . F4 C4',
  'G4! - - . . . . . . . D4 B3',
  'C5! - - . . . . . . G5 E5 C5',
  'E4! - - . . . . . . . C5 A4',
  'A4! - - . . . . . . . C5 A4',
  'G4! - - . . . . . . B4 G4 E4',
];

const B_SECTION: TrackSection = {
  name: 'loop_B_maelstrom',
  bars: 8,
  channelPatches: { 0: 'bass_overdrive', 1: 'lead_shred' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? tempestTurn(r) : squallDriveBass(r)))),
    1: join(...B_LEAD),
    2: join(...B_HORN),
    3: join(...B_ROOTS.map(pad12)),
    ...tempestKit('B'),
  },
};

// ---------------------------------------------------------------------------
// C section — lightning-crest hurricane crown (8 bars, bell_arctic arpeggios)
// ---------------------------------------------------------------------------

const C_ROOTS: readonly TempestRoot[] = ['F', 'G', 'A', 'C', 'D', 'F', 'G', 'E'];

const C_LEAD = [
  'F5! - A5 C6 - A5 F5 - C5 . . .',
  'G5! - B5 D6 - B5 G5 - D5 . . .',
  'A5! - - E5 C5 A4 C5 E5 A5 . . .',
  'C6! - G5 E5 - C5 E5 G5 C6 . . .',
  'D6! - A5 F5 - D5 F5 A5 D6 . . .',
  'F6! - C6 A5 - F5 A5 C6 F6 . . .',
  'D6! - B5 G5 - D5 G5 B5 D6 . . .',
  'E5! - - B4 - G4 E4 - B4 E5 . .',
];

const C_HORN = [
  'C5! - - . . . . . . A4 F4 C4',
  'D5! - - . . . . . . B4 G4 D4',
  'E5! - - . . . . . . E4 A4 C5',
  'G4! - - . . . . . . G5 E5 C5',
  'A4! - - . . . . . . A5 F5 D5',
  'C5! - - . . . . . . C5 A4 F4',
  'B4! - - . . . . . . B4 G4 D4',
  'B4! - - . . . . . . . G4 E4',
];

const C_SECTION: TrackSection = {
  name: 'loop_C_gale_crown',
  bars: 8,
  channelPatches: { 0: 'bass_overdrive', 1: 'lead_shred', 3: 'bell_arctic' },
  patterns: {
    0: join(...C_ROOTS.map((r, i) => (i === 7 ? tempestTurn(r) : squallDriveBass(r)))),
    1: join(...C_LEAD),
    2: join(...C_HORN),
    3: join(...C_ROOTS.map(bell12)),
    ...tempestKit('C'),
  },
};

export const BGM_SECTOR8: TrackData = {
  id: 'bgm_sector8',
  title: 'Tempest Armada',
  bpm: 142,
  stepsPerBar: 12,
  key: 'A minor',
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION, C_SECTION],
};
