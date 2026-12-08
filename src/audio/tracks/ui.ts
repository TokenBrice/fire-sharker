/**
 * UI & one-shot stingers — title march, victory fanfare, game-over sting.
 *
 * `bgm_title` — "Fire Sharker Sortie": 128 BPM in 4/4, C major. Iconic Toaplan arcade
 *   attract/title march: 4-bar driving snare + heroic brass intro → 8-bar A section
 *   (C G Am F | C G F G) with marching octave slap bass, brass anthem lead and a
 *   heroic counter-line → 8-bar B section (F G C Am | F G C C) where `channelPatches`
 *   hand the lead to the shred, the counter to fanfare brass and the chug to a shimmer pad.
 *
 * `bgm_victory` — "Medal of the Squadron": 132 BPM in D major, one-shot ~5.5 s. Triumphant
 *   brass fanfare (D → G → A → D6) with shred counter-line, crystalline bell arpeggios,
 *   timpani and a full-kit crash; `loopMode: 'once'` + `thenTrack: 'bgm_debrief'` resolve
 *   cleanly back into the Debrief theme after the final `noteOff` passes.
 *
 * `bgm_gameover` — "Downdraft": 104 BPM in E minor, one-shot ~4.6 s. Descending brass
 *   and bell game-over sting over a dark timpani / snare roll; `loopMode: 'once'` +
 *   `thenTrack: 'bgm_debrief'`.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Power-chord register (patch adds ×2 ×3 ×4): C2..B2. */
const chordLo = (root: string): number => pitchIn(root, 36);
/** Mid register for pads: A3..G#4. */
const midLo = (root: string): number => pitchIn(root, 57);

// ---------------------------------------------------------------------------
// Shared kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
};
const DRUM_TIMPANI = {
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

/** Crystalline 16th bell arpeggio (×5 cells + octave crown). */
function bellRun(a: string, b: string, c: string, d: string): string {
  return `${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${a} ${b} ${c} ${d}`;
}

/** Marching octave slap bass. */
function marchBass(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth] = [n(b), n(b + 12), n(b + 7)];
  return `${lo}! . ${hi} . ${lo} ${lo} ${hi} . ${lo}! . ${hi} . ${lo} ${fifth} ${hi} .`;
}

/** 3-3-2 power-chord chug. */
function chug332(root: string): string {
  const r = n(chordLo(root));
  return `${r}! - . ${r} - . ${r} . ${r}! - . ${r} - . ${r} .`;
}

/** Whole-bar pad. */
const padHold = (root: string): string => `${n(midLo(root))} - - - - - - - - - - - - - - -`;

/** Broad three-tone brass pulse. */
const brassPulse = (note: string): string => `${note}! - - - ${note} - - - ${note} - - - ${note} - - -`;

// ---------------------------------------------------------------------------
// bgm_title — "Fire Sharker Sortie"
// ---------------------------------------------------------------------------

const TITLE_KICK_A = 'k! . . . . . k . k! . . . . . k .';
const TITLE_KICK_B = 'k! . . k . k . . k! . . k . k . .';
const TITLE_KICK_FILL = 'k . k . k . k . k k k k k k k k';
const TITLE_SNARE_A = '. . . . s . . . . . . . s . . .';
const TITLE_SNARE_B = '. . . . s . . . . . s . s . g .';
const TITLE_SNARE_FILL = '. . . . s . s . s s s s s! s! s! s!';
const TITLE_HATS_A = 'H . h . H . h . H . h . H h h h';
const TITLE_HATS_B = 'H . h . H . h . H . h . H h o h';
const TITLE_HATS_CRASH = 'C . h . H . h . H . h . H h h h';
const TITLE_HATS_FILL = 'H . h . H h h h C . . . . . . .';

/** Eight bars of marching drums: crash on bar 1, fill on bar 8. */
function marchKit(variant: 'A' | 'B'): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const fill = b === 7;
    k.push(fill ? TITLE_KICK_FILL : variant === 'A' ? TITLE_KICK_A : TITLE_KICK_B);
    s.push(fill ? TITLE_SNARE_FILL : variant === 'A' ? TITLE_SNARE_A : TITLE_SNARE_B);
    h.push(fill ? TITLE_HATS_FILL : b === 0 ? TITLE_HATS_CRASH : variant === 'A' ? TITLE_HATS_A : TITLE_HATS_B);
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

const TITLE_CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_slap', volume: 0.9, pan: 0 },
  { channel: 1, patch: 'brass_fanfare', volume: 0.9, pan: 0.1 },
  { channel: 2, patch: 'horn_naval', volume: 0.7, pan: -0.1 },
  { channel: 3, patch: 'chord_crunch', volume: 0.5, pan: 0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const TITLE_INTRO: TrackSection = {
  name: 'intro_march',
  bars: 4,
  channelPatches: { 2: 'lead_shred' },
  patterns: {
    0: join(
      'C2! - - - - - - - C2 - - - - - - -',
      'C2 - - - C2 - - - G2 - - - - - - -',
      'C2! - - - - - - - C2 - - - - - - -',
      'G2 - - - G2 - - - C2 - C2 - C2 - C2 -',
    ),
    1: join(
      'C4 - - - - - - - E4 - - - - - - -',
      'G4 - - - - - - - E4 - - - - - - -',
      'C5 - - - - - - - G4 - - - - - - -',
      'E4 - - - G4 - - - C5 - - - - - - -',
    ),
    2: join(
      '. . . . G4 . . . . . . . C5 . E5 .',
      'G4 . . . . . . . E4 . . . G4 . . .',
      '. . . . E5 . . . G5 . . . C5 . . .',
      'G4 . E4 . C4 . . . E4 . G4 . C5 - - -',
    ),
    3: join(
      'C3! - - - . . . . C3 - - - . . . .',
      'G2! - - - . . . . G2 - - - . . . .',
      'C3! - - - . . . . C3 - - - . . . .',
      'G2! - - - G2 - - - C3 - C3 - C3 - - -',
    ),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . . .',
      'k! . k . k! . k . k! . k . k . k .',
      'k . k . k . k . k k k k k k k k',
    ),
    5: join(
      's . s . s . s . s . s . s . s .',
      's . s . s . s . s . s . s . s g',
      's . s . s . s . s . s . s . s .',
      's s s s s s s s s! s! s! s! s! s! s! s!',
    ),
    6: join(
      'H . h . H . h . H . h . H h h h',
      'H . h . H . h . H . h . H h h h',
      'H . h . H . h . H . h . H h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

const TITLE_A_ROOTS = ['C', 'G', 'A', 'F', 'C', 'G', 'F', 'G'] as const;

const TITLE_A_LEAD = [
  'C5 - - - G4 - - - E4 - - - G4 - - -',
  'G4 - - - D5 - - - B4 - - - G4 - - -',
  'A4 - - - E5 - - - C5 - - - A4 - - -',
  'F4 - - - C5 - - - A4 - - - F4 - - -',
  'C5 - - - E5 - - - G5 - - - E5 - - -',
  'D5 - - - B4 - - - G4 - - - D5 - - -',
  'F4 - A4 - C5 - - - A4 - F4 - C5 - - -',
  'G4 - - - B4 - - - D5 - - - G5 - - -',
];

const TITLE_A_HARMONY = [
  'E4 - G4 - C5 - - - E5 - - - G5 - - -',
  'B4 - - - G4 - - - D4 - - - G4 - - -',
  'C5 - E5 - A5 - - - E5 - C5 - A4 - - -',
  'A4 - - - F4 - - - C4 - - - F4 - - -',
  'G4 - C5 - E5 - - - G5 - - - E5 - - -',
  'D5 - B4 - G4 - - - B4 - D5 - G5 - - -',
  'C5 - A4 - F4 - - - A4 - C5 - F5 - - -',
  'B4 - G4 - D4 - - - G4 - B4 - D5 - - -',
];

const TITLE_A: TrackSection = {
  name: 'loop_A_attract',
  bars: 8,
  patterns: {
    0: join(...TITLE_A_ROOTS.map(marchBass)),
    1: join(...TITLE_A_LEAD),
    2: join(...TITLE_A_HARMONY),
    3: join(...TITLE_A_ROOTS.map(chug332)),
    ...marchKit('A'),
  },
};

const TITLE_B_ROOTS = ['F', 'G', 'C', 'A', 'F', 'G', 'C', 'C'] as const;

const TITLE_B_LEAD = [
  'F5 - - - C5 - - - A4 - - - C5 - - -',
  'G5 - - - D5 - - - B4 - - - D5 - - -',
  'C5 - - - E5 - - - G5 - - - C6 - - -',
  'A4 - C5 - E5 - - - A5 - - - G5 - - -',
  'F5 - A5 - C6 - - - A5 - F5 - C5 - - -',
  'G5 - B5 - D6 - - - B5 - G5 - D5 - - -',
  'C6 - - - G5 - - - E5 - - - C5 - - -',
  'C5 - E5 - G5 - - - C6 - - - - - - -',
];

const TITLE_B_BRASS: Readonly<Record<string, string>> = { F: 'A4', G: 'B4', C: 'E5', A: 'C5' };

const TITLE_B: TrackSection = {
  name: 'loop_B_sortie',
  bars: 8,
  channelPatches: { 1: 'lead_shred', 2: 'brass_fanfare', 3: 'pad_shimmer' },
  patterns: {
    0: join(...TITLE_B_ROOTS.map(marchBass)),
    1: join(...TITLE_B_LEAD),
    2: join(...TITLE_B_ROOTS.map((r) => brassPulse(TITLE_B_BRASS[r] as string))),
    3: join(...TITLE_B_ROOTS.map(padHold)),
    ...marchKit('B'),
  },
};

export const BGM_TITLE: TrackData = {
  id: 'bgm_title',
  title: 'Fire Sharker Sortie',
  bpm: 128,
  stepsPerBar: 16,
  key: 'C major',
  loopMode: 'loop',
  channels: TITLE_CHANNELS,
  intro: [TITLE_INTRO],
  loop: [TITLE_A, TITLE_B],
};

// ---------------------------------------------------------------------------
// bgm_victory — "Medal of the Squadron" (one-shot → bgm_debrief)
// ---------------------------------------------------------------------------

const VICTORY_CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_overdrive', volume: 0.9, pan: 0 },
  { channel: 1, patch: 'brass_fanfare', volume: 0.95, pan: 0.05 },
  { channel: 2, patch: 'lead_shred', volume: 0.8, pan: -0.1 },
  { channel: 3, patch: 'bell_arctic', volume: 0.75, pan: 0.3 },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_TIMPANI },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const VICTORY_INTRO: TrackSection = {
  name: 'intro_fanfare',
  bars: 3,
  patterns: {
    0: join(
      'D2! - - - - - - - D2 - - - - - - -',
      'G2 - - - - - - - A2 - - - - - - -',
      'D2 - - - D2 - - - D2 - - - - - - -',
    ),
    1: join(
      'D5 - - - - - - - F#5 - - - - - - -',
      'G5 - - - - - - - A5 - - - - - - -',
      'D6 - - - - - - - D6 - - - - - - -',
    ),
    2: join(
      'A4 - - - - - - - D5 - - - - - - -',
      'B4 - - - - - - - C#5 - - - - - - -',
      'D5 - - - F#5 - - - A5 - - - - - - -',
    ),
    3: join(bellRun('D5', 'F#5', 'A5', 'D6'), bellRun('G4', 'B4', 'D5', 'G5'), bellRun('D5', 'F#5', 'A5', 'D6')),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . . .',
      'k! . k . k! . k . k k k k k k k k',
    ),
    5: join(
      'T! . . . . . . . T . . . . . . .',
      'T! . . . . . t . T . . . . . t .',
      's s s s s s s s s! s! s! s! s! s! s! s!',
    ),
    6: join(
      'H . h . H . h . H . h . H h h h',
      'H . h . H . h . H . h . H h o h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

export const BGM_VICTORY: TrackData = {
  id: 'bgm_victory',
  title: 'Medal of the Squadron',
  bpm: 132,
  stepsPerBar: 16,
  key: 'D major',
  loopMode: 'once',
  thenTrack: 'bgm_debrief',
  channels: VICTORY_CHANNELS,
  intro: [VICTORY_INTRO],
  loop: [],
};

// ---------------------------------------------------------------------------
// bgm_gameover — "Downdraft" (one-shot → bgm_debrief)
// ---------------------------------------------------------------------------

const GAMEOVER_CHANNELS: TrackChannel[] = [
  { channel: 0, patch: 'bass_slap', volume: 0.9, pan: 0 },
  { channel: 1, patch: 'brass_fanfare', volume: 0.9, pan: 0.05 },
  { channel: 2, patch: 'bell_arctic', volume: 0.8, pan: -0.2 },
  { channel: 3, patch: 'timpani_sub', volume: 0.8, pan: -0.15, drums: DRUM_TIMPANI },
  { channel: 4, patch: 'kick_fm', volume: 1, pan: 0, drums: DRUM_KICK },
  { channel: 5, patch: 'snare_fm', volume: 0.9, pan: 0.05, drums: DRUM_SNARE },
  { channel: 6, patch: 'psg_hat_closed', volume: 0.8, pan: 0.25, drums: DRUM_PSG },
];

const GAMEOVER_INTRO: TrackSection = {
  name: 'intro_downdraft',
  bars: 2,
  patterns: {
    0: join(
      'E2! - - - - - - - E2 - - - - - - -',
      'C2 - - - - - - - B1 - - - - - - -',
    ),
    1: join(
      'E4 - - - - - - - D4 - - - - - - -',
      'C4 - - - - - - - B3 - - - - - - -',
    ),
    2: join(
      'E5 . D5 . C5 . B4 . A4 . G4 . F#4 . E4 .',
      'E5 . B4 . G4 . E4 . B3 . E4 . G4 . B4 .',
    ),
    3: join(
      'T! . . . . . . . T . . . . . . .',
      'T! . . . t . . . T . . . . . . .',
    ),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . . . . .',
    ),
    5: join(
      '. . . . s . . . . . . . s . . .',
      's . s . s . s . s s s s s! s! s! s!',
    ),
    6: join(
      'H . h . H . h . H . h . H h h h',
      'H h h h H h h h C . . . . . . .',
    ),
  },
};

export const BGM_GAMEOVER: TrackData = {
  id: 'bgm_gameover',
  title: 'Downdraft',
  bpm: 104,
  stepsPerBar: 16,
  key: 'E minor',
  loopMode: 'once',
  thenTrack: 'bgm_debrief',
  channels: GAMEOVER_CHANNELS,
  intro: [GAMEOVER_INTRO],
  loop: [],
};
