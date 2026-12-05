/**
 * Sector 1 FM-rock tracks.
 *
 * `bgm_sector1` — "Emerald Sortie": 144 BPM, D minor. 4-bar heroic fanfare intro →
 *   16-bar A/B loop (A: Dm Bb C Dm | Dm Bb Gm A, B: Bb C F A | Bb C A A) with pumping
 *   octave slap bass, a soaring minor-key lead, counter-melody brass, 3-3-2 power-chord
 *   chug and a relentless 16th-note PSG hat / snare-snap drive.
 *
 * `bgm_boss1` — "Colossus Engaged": 160 BPM, E Phrygian. 2-bar tritone klaxon intro →
 *   8-bar anthem (Em F Em F G F Em F) with syncopated metallic bass, octave trills,
 *   16th-note chug and double-kick FM percussion.
 *
 * Pattern grammar: see `TrackSection` (one token per 16th, 16 per bar).
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackChannel, TrackData, TrackSection } from '../types';

// ---------------------------------------------------------------------------
// Shared kit
// ---------------------------------------------------------------------------

const DRUM_KICK = { k: { patch: 'kick_fm', note: 30, vel: 1 } };
const DRUM_SNARE = {
  s: { patch: 'snare_fm', note: 55, vel: 0.95 },
  g: { patch: 'snare_fm', note: 55, vel: 0.4 },
};
const DRUM_PSG = {
  H: { patch: 'psg_hat_closed', note: 60, vel: 0.95 },
  h: { patch: 'psg_hat_closed', note: 60, vel: 0.55 },
  o: { patch: 'psg_hat_open', note: 60, vel: 0.8 },
  S: { patch: 'psg_snare_snap', note: 60, vel: 1 },
  C: { patch: 'psg_crash', note: 60, vel: 1 },
};

function rockChannels(lead: string, volumes: readonly number[]): TrackChannel[] {
  const v = (i: number): number => volumes[i] ?? 1;
  return [
    { channel: 0, patch: 'bass_slap', volume: v(0), pan: 0 },
    { channel: 1, patch: lead, volume: v(1), pan: 0 },
    { channel: 2, patch: 'brass_harmony', volume: v(2), pan: -0.3 },
    { channel: 3, patch: 'chord_crunch', volume: v(3), pan: 0.3 },
    { channel: 4, patch: 'kick_fm', volume: v(4), pan: 0, drums: DRUM_KICK },
    { channel: 5, patch: 'snare_fm', volume: v(5), pan: 0.05, drums: DRUM_SNARE },
    { channel: 6, patch: 'psg_hat_closed', volume: v(6), pan: 0.25, drums: DRUM_PSG },
  ];
}

const n = midiToName;
/** Bass register: A1..G#2. */
const bassLo = (root: string): number => pitchIn(root, 33);
/** Power-chord register (patch adds ×2 ×3 ×4): C2..B2. */
const chordLo = (root: string): number => pitchIn(root, 36);

/** Pumping octave slap: root / octave 8ths with 16th pickups. */
function bassDrive(root: string): string {
  const lo = n(bassLo(root));
  const hi = n(bassLo(root) + 12);
  return `${lo}! . ${hi} . ${lo} ${lo} ${hi} . ${lo}! . ${hi} . ${lo} ${lo} ${hi} .`;
}

/** Turnaround bar: octave pump then a dominant-7 walk (root, 5th, 8ve, b7, 5th, 8ve). */
function bassTurn(root: string): string {
  const b = bassLo(root);
  const [lo, hi, fifth, sev] = [n(b), n(b + 12), n(b + 7), n(b + 10)];
  return `${lo}! . ${hi} . ${lo} ${lo} ${hi} . ${fifth} . ${hi} . ${sev} . ${fifth} ${hi}`;
}

/** 3-3-2 power-chord chug. */
function chug332(root: string): string {
  const r = n(chordLo(root));
  return `${r}! - . ${r} - . ${r} . ${r}! - . ${r} - . ${r} .`;
}

/** 16th-note machine chug (boss). */
function chug16(root: string): string {
  const r = n(chordLo(root));
  return `${r}! ${r} . ${r} ${r} . ${r} . ${r}! ${r} . ${r} ${r} . ${r} .`;
}

/** Syncopated metallic boss bass; `slide` ends the bar with a Phrygian half-step lift. */
function bassBoss(root: string, slide = false): string {
  const b = bassLo(root);
  const [lo, hi] = [n(b), n(b + 12)];
  const tail = slide ? `${n(b)} ${n(b + 1)}` : `${lo} .`;
  return `${lo}! . ${lo} ${hi} . ${lo} . ${lo} ${hi} . ${lo} ${lo} . ${hi} ${tail}`;
}

const join = (...bars: string[]): string => bars.join(' | ');

// ---------------------------------------------------------------------------
// bgm_sector1 — "Emerald Sortie"
// ---------------------------------------------------------------------------

const S1_KICK = 'k! . . . . . k . k . . . . . k .';
const S1_KICK_FILL = 'k . . . . . k . k . k . k . k .';
const S1_SNARE = '. . . . s . . . . . . . s . . g';
const S1_SNARE_FILL = '. . . . s . . . s . s g s s s! s!';
const S1_HATS = 'H h h h S h h h H h h h S h h h';
const S1_HATS_CRASH = 'C h h h S h h h H h h h S h h h';
const S1_HATS_FILL = 'H h h h S h h h H h o . . . . .';

/** Eight bars of drums: crash on bar 1, fill on bar 8. */
function s1Drums(): Pick<Record<number, string>, 4 | 5 | 6> {
  const k: string[] = [];
  const s: string[] = [];
  const h: string[] = [];
  for (let b = 0; b < 8; b++) {
    const fill = b === 7;
    k.push(fill ? S1_KICK_FILL : S1_KICK);
    s.push(fill ? S1_SNARE_FILL : S1_SNARE);
    h.push(fill ? S1_HATS_FILL : b === 0 ? S1_HATS_CRASH : S1_HATS);
  }
  return { 4: join(...k), 5: join(...s), 6: join(...h) };
}

const SECTOR1_INTRO: TrackSection = {
  name: 'intro_fanfare',
  bars: 4,
  patterns: {
    0: join(
      'D2! - - - - - D2 - D2! - - - D2 - D3 -',
      'Bb1! - - - Bb1 - - - C2! - - - C2 - C3 -',
      bassDrive('D'),
      bassTurn('A'),
    ),
    1: join(
      'D5 - - - - - A4 - D5 - - - F5 - - -',
      'F5 - - - D5 - - - E5 - - - G5 - - -',
      'A5! - - - - - - - - - - - - - - -',
      '. . . . A4 - C#5 - E5 - G5 - E5 - C#5 -',
    ),
    2: join(
      'A4 - - - - - F4 - A4 - - - D5 - - -',
      'D5 - - - Bb4 - - - C5 - - - E5 - - -',
      'F5 - - - - - - - E5 - - - D5 - - -',
      '. . . . . . . . A4 - - - - - - -',
    ),
    3: join(
      'D2! - - - - - D2 - D2! - - - D2 - - -',
      'Bb2! - - - Bb2 - - - C2! - - - C2 - - -',
      'D2! - - - - - - - - - - - D2 - D2 -',
      chug332('A'),
    ),
    4: join(
      'k! . . . . . k . k! . . . k . . .',
      'k! . . . . . k . k! . . . k . . .',
      'k . . . k . . . k . . . k . . .',
      'k . k . k . k . k . k . k . k .',
    ),
    5: join(
      '. . . . . . . . . . . . . . . .',
      '. . . . . . . . . . . . . . . .',
      '. . . . s . . . . . . . s . . .',
      '. . . . s . . . s . s . s s s! s!',
    ),
    6: join(
      'C . . . . . . . C . . . . . . .',
      'C . . . . . . . C . . . . . . .',
      'H . h . H . h . H . h . H . h .',
      'H h h h H h h h H h h h H h h h',
    ),
  },
};

const SECTOR1_A_ROOTS = ['D', 'Bb', 'C', 'D', 'D', 'Bb', 'G', 'A'] as const;
const SECTOR1_B_ROOTS = ['Bb', 'C', 'F', 'A', 'Bb', 'C', 'A', 'A'] as const;

const SECTOR1_A: TrackSection = {
  name: 'loop_A',
  bars: 8,
  patterns: {
    0: join(...SECTOR1_A_ROOTS.map((r, i) => (i === 7 ? bassTurn(r) : bassDrive(r)))),
    1: join(
      'D5 - - - A4 - D5 - F5 - - - E5 - D5 -',
      'F5 - - - - - D5 - Bb4 - - - C5 - D5 -',
      'E5 - - - G5 - - - E5 - C5 - G4 - C5 -',
      'D5 - - - - - - - . . A4 - C5 - D5 -',
      'F5 - - - E5 - F5 - A5 - - - G5 - F5 -',
      'G5 - - - F5 - D5 - F5 - - - D5 - Bb4 -',
      'D5 - - - Bb4 - D5 - G5 - - - F5 - G5 -',
      'A5! - - - - - - - G5 - F5 - E5 - C#5 -',
    ),
    2: join(
      'A4 - - - - - - - F4 - - - - - - -',
      'D4 - - - - - - - F4 - - - - - - -',
      'G4 - - - - - - - E4 - - - - - - -',
      'F4 - - - - - - - A4 - - - - - - -',
      'A4 - - - D5 - - - C5 - - - A4 - - -',
      'D5 - - - - - - - Bb4 - - - - - - -',
      'Bb4 - - - - - - - D5 - - - - - - -',
      'C#5 - - - - - - - E5 - - - C#5 - - -',
    ),
    3: join(...SECTOR1_A_ROOTS.map(chug332)),
    ...s1Drums(),
  },
};

const SECTOR1_B: TrackSection = {
  name: 'loop_B',
  bars: 8,
  patterns: {
    0: join(...SECTOR1_B_ROOTS.map((r, i) => (i === 3 || i === 7 ? bassTurn(r) : bassDrive(r)))),
    1: join(
      'D6! - - - - - C6 - Bb5 - - - A5 - Bb5 -',
      'C6 - - - - - G5 - E5 - - - G5 - C6 -',
      'A5 - - - - - F5 - C6 - - - A5 - F5 -',
      'E5 - - - - - - - C#5 - E5 - A5 - - -',
      'D6! - - - D6 - C6 - D6 - - - F6 - - -',
      'E6 - - - D6 - C6 - G5 - - - C6 - E6 -',
      'C#6! - - - - - - - E6 - - - C#6 - A5 -',
      'A5 - - - - - - - - - - - . . . .',
    ),
    2: join(
      'F5 - - - - - - - D5 - - - - - - -',
      'G5 - - - - - - - E5 - - - - - - -',
      'C5 - - - - - - - F5 - - - - - - -',
      'C#5 - - - - - - - E5 - - - - - - -',
      'F5 - - - Bb5 - - - F5 - - - D5 - - -',
      'G5 - - - - - - - E5 - - - G5 - - -',
      'E5 - - - - - - - A5 - - - E5 - - -',
      'C#5 - - - E5 - - - A5 - - - . . . .',
    ),
    3: join(...SECTOR1_B_ROOTS.map(chug332)),
    ...s1Drums(),
  },
};

export const BGM_SECTOR1: TrackData = {
  id: 'bgm_sector1',
  title: 'Emerald Sortie',
  bpm: 144,
  key: 'D minor',
  channels: rockChannels('lead_heroic', [0.95, 0.85, 0.6, 0.55, 1, 0.85, 0.8]),
  intro: [SECTOR1_INTRO],
  loop: [SECTOR1_A, SECTOR1_B],
};

// ---------------------------------------------------------------------------
// bgm_boss1 — "Colossus Engaged"
// ---------------------------------------------------------------------------

const BOSS_ROOTS = ['E', 'F', 'E', 'F', 'G', 'F', 'E', 'F'] as const;
const BOSS_KICK = 'k! . k k . . k . k! . k k . . k k';
const BOSS_KICK_FILL = 'k . k . k . k . k k k k k k k k';
const BOSS_SNARE = '. . . . s . . . . . . . s . . .';
const BOSS_SNARE_FILL = '. . . . s . . . s s s s s! s s! s!';
const BOSS_HATS = 'H . h . S . h . H . h . S . h h';
const BOSS_HATS_CRASH = 'C . h . S . h . H . h . S . h h';

const BOSS_INTRO: TrackSection = {
  name: 'intro_klaxon',
  bars: 2,
  patterns: {
    0: join('E2 . E2 . E2 . E2 . E2 . E2 . E2 . E2 .', 'E2 . E2 . E2 . E2 . E2 E2 E2 E2 E2 E2 F2 F2'),
    1: join('E5! - - - - - - - Bb4! - - - - - - -', 'E5! - - - - - - - Bb4! - - - B4 - D5 -'),
    2: join('E4! - - - - - - - Bb3! - - - - - - -', 'E4! - - - - - - - Bb3! - - - - - - -'),
    3: join('E2! - - - - - - - Bb2! - - - - - - -', 'E2! - - - - - - - Bb2! - . Bb2 . Bb2 Bb2 Bb2'),
    4: join('k! . . . k . . . k! . . . k . . .', 'k! . . . k . . . k . k . k k k k'),
    5: join('. . . . . . . . . . . . . . . .', '. . . . . . . . s . s . s s s! s!'),
    6: join('C . . . . . . . C . . . . . . .', 'H . h . H . h . H h h h H h h h'),
  },
};

const BOSS_LOOP: TrackSection = {
  name: 'loop_anthem',
  bars: 8,
  patterns: {
    0: join(...BOSS_ROOTS.map((r, i) => bassBoss(r, i === 7))),
    1: join(
      'E5! - - B4 - - E5 - F5 - - - E5 - D5 -',
      'C5 - - - - - - - . . A4 - C5 - D5 -',
      'E5! - - B4 - - E5 - G5 - - - F5 - E5 -',
      'F5 - - - - - - - A5 - - - G5 - F5 -',
      'B4 B5 B4 B5 B4 B5 B4 B5 C5 C6 C5 C6 C5 C6 C5 C6',
      'C5 C6 C5 C6 C5 C6 C5 C6 A4 A5 A4 A5 A4 A5 A4 A5',
      'B5! - - - - - - - G5 - - - F5 - - -',
      'E5 - - - - - - - - - - - F5! - - -',
    ),
    2: join(
      'B4 - - - - - - - G4 - - - - - - -',
      'A4 - - - - - - - C5 - - - - - - -',
      'B4 - - - - - - - D5 - - - - - - -',
      'C5 - - - - - - - C5 - - - A4 - - -',
      'G4! - . G4 - . G4 . D5! - . D5 - . D5 .',
      'F4! - . F4 - . F4 . C5! - . C5 - . C5 .',
      'E5 - - - - - - - D5 - - - C5 - - -',
      'B4 - - - - - - - - - - - C5 - - -',
    ),
    3: join(...BOSS_ROOTS.map(chug16)),
    4: join(...BOSS_ROOTS.map((_, i) => (i === 7 ? BOSS_KICK_FILL : BOSS_KICK))),
    5: join(...BOSS_ROOTS.map((_, i) => (i === 7 ? BOSS_SNARE_FILL : BOSS_SNARE))),
    6: join(...BOSS_ROOTS.map((_, i) => (i === 0 ? BOSS_HATS_CRASH : BOSS_HATS))),
  },
};

export const BGM_BOSS1: TrackData = {
  id: 'bgm_boss1',
  title: 'Colossus Engaged',
  bpm: 160,
  key: 'E Phrygian',
  channels: rockChannels('lead_heroic', [1, 0.8, 0.55, 0.55, 1, 0.85, 0.75]),
  intro: [BOSS_INTRO],
  loop: [BOSS_LOOP],
};
