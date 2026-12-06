/**
 * Sector 2 — "Azure Armada" naval FM-rock.
 *
 * `bgm_sector2` — "Armada Gallop": 134 BPM in 12/8 (dotted-quarter march), D minor with a C# leading
 *   tone. 4-bar heroic brass fanfare intro (timpani + bell sparkle + snare roll) → 8-bar A section
 *   (Dm Bb F C | Dm Bb Gm A) over a short-long octave slap gallop, naval horn lead, oom-pah brass
 *   harmony and crystalline bell arpeggios → 8-bar B section (Bb C D F | G A Bb A) where section
 *   `channelPatches` swap the horn for orchestral fanfare brass, the slap bass for the overdrive
 *   bass, the harmony for a shimmering pad and the bells for a FM tine.
 *
 * Pattern grammar: see `TrackSection` (one token per triplet eighth, 12 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
const hi = (root: string, semis: number): string => n(bassLo(root) + semis);

/** Short-long octave gallop: root (staccato) → octave (dotted) ×3. */
function bassGallop(root: string): string {
  return `${hi(root, 0)} . ${hi(root, 12)} - ${hi(root, 0)} . ${hi(root, 12)} - ${hi(root, 0)} . ${hi(root, 12)} -`;
}

/** Long-short gallop for the B section drive. */
function bassGallopB(root: string): string {
  return `${hi(root, 0)} - ${hi(root, 12)} . ${hi(root, 0)} . ${hi(root, 12)} - ${hi(root, 0)} - ${hi(root, 12)} .`;
}

/** Dominant turnaround: root, octave, 5th, b7, 5th, root, octave. */
function bassTurn(root: string): string {
  return `${hi(root, 0)}! . ${hi(root, 12)} . ${hi(root, 7)} - ${hi(root, 10)} . ${hi(root, 7)} . ${hi(root, 0)} ${hi(root, 12)}`;
}

/** Rolling triplet arpeggio: one 3-note chord cell ×4. */
function arp12(a: string, b: string, c: string): string {
  return `${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c}`;
}

/** Dotted-quarter arpeggio (intro / B-section tine). */
function arpDotted(a: string, b: string, c: string): string {
  return `${a} - ${b} - ${c} - ${a} - ${b} - ${c} -`;
}

/** Whole-bar held note. */
const hold12 = (note: string): string => `${note} - - - - - - - - - - -`;

// ---------------------------------------------------------------------------
// Shared kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
  T: { patch: 'timpani_sub', note: 38, vel: 1 },
  t: { patch: 'timpani_sub', note: 50, vel: 0.7 },
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.5 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.75 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 0.85 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

const CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_slap', volume: 0.9, pan: 0 },
  { channel: 1, patch: 'horn_naval', volume: 0.95, pan: 0.05 },
  { channel: 2, patch: 'brass_harmony', volume: 0.55, pan: -0.3 },
  { channel: 3, patch: 'bell_arctic', volume: 0.8, pan: 0.35 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.95, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.85, pan: 0.25, drums: DRUM_PSG },
];

// ---------------------------------------------------------------------------
// Drums — 12/8 marching gallop
// ---------------------------------------------------------------------------

const KICK_A = 'k! . . k . . k! . . k . k';
const KICK_B = 'k! . k k . . k! . k k . k';
const KICK_FILL = 'k . k . k . k . k k k k';
const SNARE_A = '. . . s . . . g . s . g';
const SNARE_B = '. . . s . g . s . g . g';
const SNARE_FILL = 's . s . s s s s s! s! s! s!';
const HATS_A = 'H h h S h h H h h S h h';
const HATS_B = 'H h h S h o H h h S h o';
const HATS_CRASH = 'C h h S h h H h h S h h';
const HATS_FILL = 'H h h S h h H h h S S S!';

/** Eight bars of marching drums (`B` = busier street-beat gallop): crash on bar 1, fill on bar 8. */
function marchDrums(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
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
// Intro — heroic brass fanfare over timpani
// ---------------------------------------------------------------------------

const INTRO: TrackSection = {
  name: 'intro_fanfare',
  bars: 4,
  channelPatches: { 1: 'brass_fanfare' },
  patterns: {
    0: join(
      'D2! - - - - - D2 - - A2 - -',
      'Bb1! - - - - - Bb1 - - F2 - -',
      'A1! - - - - - A1 - - E2 - -',
      'D2! - - - - D2 - D2 - D3 - -',
    ),
    1: join(
      'D4 - - A4 - - D5 - - F5 - -',
      'A5 - - - - - G5 - - F5 - -',
      'E5 - - F5 - - E5 - - C#5 - -',
      'D5 - - - - - - - - - - -',
    ),
    2: join(
      'A3 - - F4 - - A4 - - D5 - -',
      'F4 - - - - - E4 - - D4 - -',
      'A3 - - C#4 - - E4 - - A4 - -',
      'A3 - - - - - - - - - - -',
    ),
    3: join(
      arpDotted('D5', 'F5', 'A5'),
      arpDotted('Bb4', 'D5', 'F5'),
      arpDotted('A4', 'C#5', 'E5'),
      'D5 - F5 - A5 - D6 - - - A5 -',
    ),
    4: join(
      'k! . . . . . k . . . . .',
      'k! . . . . . k . . . . .',
      'k! . . . . . k . . . . .',
      KICK_FILL,
    ),
    5: join(
      'T! . . . . . T! . . . . .',
      'T! . . . . . T! . . t . .',
      'T! . . . . . . . s . s .',
      's . s . s s s s s! s! s! s!',
    ),
    6: join(
      'C . h . h . C . h . h .',
      'H . h . h . H . h . h .',
      'H . h . h . H . h . h .',
      'H h h H h h H h h H h h',
    ),
  },
};

// ---------------------------------------------------------------------------
// A section — rolling octave gallop, naval horn lead
// ---------------------------------------------------------------------------

const A_ROOTS = ['D', 'Bb', 'F', 'C', 'D', 'Bb', 'G', 'A'] as const;

/** Oom-pah brass: chord tone on beats 2 and 4. */
const oomPah = (note: string): string => `. . . ${note} - - . . . ${note} - -`;

const A_SECTION: TrackSection = {
  name: 'loop_A_gallop',
  bars: 8,
  patterns: {
    0: join(...A_ROOTS.map((r, i) => (i === 7 ? bassTurn(r) : bassGallop(r)))),
    1: join(
      'D5 - - A4 - - D5 - - F5 - -',
      'F5 - - D5 - - Bb4 - - D5 - -',
      'C5 - - A4 - - F4 - - A4 - -',
      'G4 - - A4 - - C5 - - E5 - -',
      'D5 - - F5 - - A5 - - F5 - -',
      'G5 - - F5 - - D5 - - Bb4 - -',
      'G4 - - Bb4 - - D5 - - G5 - -',
      'A5 - - E5 - - C#5 - - E5 - -',
    ),
    2: join(
      oomPah('A4'),
      oomPah('F4'),
      oomPah('C4'),
      oomPah('G4'),
      oomPah('A4'),
      oomPah('F4'),
      oomPah('D4'),
      oomPah('E4'),
    ),
    3: join(
      arp12('D5', 'F5', 'A5'),
      arp12('Bb4', 'D5', 'F5'),
      arp12('F4', 'A4', 'C5'),
      arp12('E4', 'G4', 'C5'),
      arp12('A4', 'D5', 'F5'),
      arp12('D5', 'F5', 'Bb5'),
      arp12('G4', 'Bb4', 'D5'),
      'A4 C#5 E5 A4 C#5 E5 A4 C#5 E5 A5 - -',
    ),
    ...marchDrums('A'),
  },
};

// ---------------------------------------------------------------------------
// B section — overdrive bass, fanfare brass, shimmer pad, tine keys
// ---------------------------------------------------------------------------

const B_ROOTS = ['Bb', 'C', 'D', 'F', 'G', 'A', 'Bb', 'A'] as const;
const TINE_ARP: Readonly<Record<string, string>> = {
  Bb: arpDotted('D4', 'F4', 'Bb4'),
  C: arpDotted('E4', 'G4', 'C5'),
  D: arpDotted('F4', 'A4', 'D5'),
  F: arpDotted('A4', 'C5', 'F5'),
  G: arpDotted('Bb4', 'D5', 'G5'),
  A: arpDotted('C#5', 'E5', 'A5'),
};
/** Shimmer pad: the third above each B-section root (lifted an octave under the Bb return). */
const PAD_B: Readonly<Record<string, string>> = { Bb: 'D4', C: 'E4', D: 'F4', F: 'A4', G: 'Bb4', A: 'C#4' };

const B_SECTION: TrackSection = {
  name: 'loop_B_overdrive',
  bars: 8,
  channelPatches: { 0: 'bass_overdrive', 1: 'brass_fanfare', 2: 'pad_shimmer', 3: 'ep_tine' },
  patterns: {
    0: join(...B_ROOTS.map((r, i) => (i === 7 ? bassTurn(r) : bassGallopB(r)))),
    1: join(
      'F5 - - D5 - - Bb4 - - D5 - -',
      'E5 - - G5 - - C5 - - E5 - -',
      'F5 - - A5 - - D5 - - F5 - -',
      'A5 - - - - - C5 - - F5 - -',
      'G5 - - Bb5 - - D5 - - G5 - -',
      'A5 - - E5 - - C#5 - - E5 - -',
      'Bb5 - - A5 - - G5 - - F5 - -',
      'E5 - - C#5 - - A4 - - - - -',
    ),
    2: join(...B_ROOTS.map((r, i) => hold12(i === 6 ? 'D5' : (PAD_B[r] as string)))),
    3: join(...B_ROOTS.map((r) => TINE_ARP[r] as string)),
    ...marchDrums('B'),
  },
};

export const BGM_SECTOR2: TrackData = {
  id: 'bgm_sector2',
  title: 'Armada Gallop',
  bpm: 134,
  key: 'D minor',
  stepsPerBar: 12,
  channels: CHANNELS,
  intro: [INTRO],
  loop: [A_SECTION, B_SECTION],
};
