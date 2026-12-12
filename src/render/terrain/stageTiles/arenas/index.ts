import { paintC3, paintC8 } from './reefs';
import { paintC10 } from './c10';

export type ArenaRow = (row: Uint8Array, y: number) => void;

export const CLASSIC_ARENAS: Readonly<Partial<Record<string, ArenaRow>>> = {
  classic_s3: paintC3,
  classic_s8: paintC8,
  classic_s10: paintC10,
};

// The sea overlay revisits 376 logical rows whenever the weave changes.
// Keep those bands hot, including partially visible tiles at both ends.
export const SEA_ARENAS = new Set(['classic_s2', 'classic_s3', 'classic_s4', 'classic_s7', 'classic_s8']);
export const EXTRA_SEA_BANDS = 18;
