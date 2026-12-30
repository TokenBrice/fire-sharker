import type { TrackId } from '../../types';

// Streamed Classic soundtrack files (`public/audio/classic/`) with their loop points.

/** Crisp non-clipping override gain for the loudness-normalized Classic Mega Drive OST (N21-2 parity). */
export const CLASSIC_OST_OVERRIDE_GAIN = 0.96;

interface ClassicOstOverrideSpec {
  readonly file: string;
  readonly loop: boolean;
  readonly loopStartSec?: number;
  readonly loopEndSec?: number;
}

export const CLASSIC_OST_OVERRIDES: readonly (readonly [TrackId, ClassicOstOverrideSpec])[] = [
  [
    'bgm_classic_s1',
    { file: 'audio/classic/bgm_classic_s1.ogg', loop: true, loopStartSec: 19.643039, loopEndSec: 108.735102 },
  ],
  [
    'bgm_classic_s2',
    { file: 'audio/classic/bgm_classic_s2.ogg', loop: true, loopStartSec: 1.640726, loopEndSec: 44.734059 },
  ],
  [
    'bgm_classic_s3',
    { file: 'audio/classic/bgm_classic_s3.ogg', loop: true, loopStartSec: 14.713741, loopEndSec: 89.058231 },
  ],
  [
    'bgm_classic_s4',
    { file: 'audio/classic/bgm_classic_s4.ogg', loop: true, loopStartSec: 13.377596, loopEndSec: 62.70839 },
  ],
  [
    'bgm_classic_s5',
    { file: 'audio/classic/bgm_classic_s5.ogg', loop: true, loopStartSec: 13.707438, loopEndSec: 99.897007 },
  ],
  [
    'bgm_classic_clear',
    { file: 'audio/classic/bgm_classic_clear.ogg', loop: true, loopStartSec: 13.188277, loopEndSec: 25.554943 },
  ],
  ['bgm_classic_victory', { file: 'audio/classic/bgm_classic_victory.ogg', loop: false }],
  ['bgm_classic_gameover', { file: 'audio/classic/bgm_classic_gameover.ogg', loop: false }],
];
