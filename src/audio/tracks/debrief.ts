/**
 * `bgm_debrief` — "Squadron Briefing": post-sortie Tactical Debrief theme. 118 BPM, A minor,
 * 8-bar cool tactical FM groove. Am7 | Fmaj7 | Dm7 | E7 (×2): syncopated slap-bass groove,
 * FM tine e-piano arpeggios, soft brass guide-tone pad, laid-back tactical lead and a light PSG hat shuffle.
 */
import { midiToName, pitchIn } from '../sequencer';
import type { TrackData, TrackSection } from '../types';

const n = midiToName;
const join = (...bars: string[]): string => bars.join(' | ');

/** Chord-tone pickup above the root: b7 on Am7 / Dm7 / E7, major 6th on Fmaj7 (never a b7). */
const PICKUP: Readonly<Record<string, number>> = { A: 10, F: 9, D: 10, E: 10 };

/** Syncopated groove: root, octave, 5th and a chord-tone pickup. */
function grooveBass(root: string): string {
  const b = pitchIn(root, 33);
  const [lo, hi, fifth, pick] = [n(b), n(b + 12), n(b + 7), n(b + (PICKUP[root] ?? 7))];
  return `${lo}! - . ${lo} . . ${hi} . . ${lo} . ${fifth} - . ${pick} .`;
}

const ROOTS = ['A', 'F', 'D', 'E', 'A', 'F', 'D', 'E'] as const;

const ARP: Readonly<Record<string, string>> = {
  A: 'A3 - C4 - E4 - G4 - E4 - C4 - A3 - C4 -',
  F: 'F3 - A3 - C4 - E4 - C4 - A3 - F3 - A3 -',
  D: 'D3 - F3 - A3 - C4 - A3 - F3 - D3 - F3 -',
  E: 'E3 - G#3 - B3 - D4 - B3 - G#3 - E3 - G#3 -',
};
const ARP_E_B9 = 'E3 - G#3 - B3 - D4 - F4 - D4 - B3 - G#3 -';

const PAD: Readonly<Record<string, string>> = {
  A: 'E4 - - - - - - - G4 - - - - - - -',
  F: 'A4 - - - - - - - E4 - - - - - - -',
  D: 'F4 - - - - - - - C5 - - - - - - -',
  E: 'G#4 - - - - - - - D5 - - - B4 - - -',
};

const KICK = 'k! . . . . . . k . . k . . . . .';
const SNARE = '. . . . s . . . . . . . s . . .';
const HATS = 'H . h . H . h h H . h . H . h o';

const DEBRIEF_LOOP: TrackSection = {
  name: 'loop_briefing',
  bars: 8,
  patterns: {
    0: join(...ROOTS.map(grooveBass)),
    1: join(
      '. . . . E5 - - - G5 - A5 - . . G5 -',
      'E5 - - - - - - - C5 - - - . . . .',
      '. . . . D5 - - - F5 - A5 - . . C6 -',
      'B5 - - - - - - - G#5 - - - . . . .',
      '. . . . A5 - - - C6 - B5 - A5 - G5 -',
      'A5 - - - - - - - E5 - - - . . G5 -',
      'F5 - - - E5 - D5 - C5 - - - D5 - - -',
      'E5 - - - - - - - . . . . . . . .',
    ),
    2: join(...ROOTS.map((r) => PAD[r] as string)),
    3: join(...ROOTS.map((r, i) => (i === 7 ? ARP_E_B9 : (ARP[r] as string)))),
    4: join(...ROOTS.map(() => KICK)),
    5: join(...ROOTS.map(() => SNARE)),
    6: join(...ROOTS.map((_, i) => (i === 7 ? 'H . h . H . h h H h h h o . . .' : HATS))),
  },
};

export const BGM_DEBRIEF: TrackData = {
  id: 'bgm_debrief',
  title: 'Squadron Briefing',
  bpm: 118,
  key: 'A minor',
  channels: [
    { channel: 0, patch: 'bass_slap', volume: 0.85, pan: 0 },
    { channel: 1, patch: 'lead_tactical', volume: 0.75, pan: 0.1 },
    { channel: 2, patch: 'brass_harmony', volume: 0.42, pan: -0.3 },
    { channel: 3, patch: 'ep_tine', volume: 0.6, pan: 0.3 },
    { channel: 4, patch: 'kick_fm', volume: 0.85, pan: 0, drums: { k: { patch: 'kick_fm', note: 30, vel: 1 } } },
    { channel: 5, patch: 'snare_fm', volume: 0.6, pan: 0.05, drums: { s: { patch: 'snare_fm', note: 55, vel: 0.9 } } },
    {
      channel: 6,
      patch: 'psg_hat_closed',
      volume: 0.6,
      pan: 0.25,
      drums: {
        H: { patch: 'psg_hat_closed', note: 60, vel: 0.9 },
        h: { patch: 'psg_hat_closed', note: 60, vel: 0.5 },
        o: { patch: 'psg_hat_open', note: 60, vel: 0.7 },
      },
    },
  ],
  intro: [],
  loop: [DEBRIEF_LOOP],
};
