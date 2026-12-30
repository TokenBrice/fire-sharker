import { paintC3, paintC8 } from './reefs';
import { paintC2 } from './c2';
import { paintC4 } from './c4';
import { paintC5 } from './c5';
import { paintC6 } from './c6';
import { paintC7 } from './c7';
import { paintC9 } from './c9';
import { paintC10 } from './c10';

export type ArenaRow = (row: Uint8Array, y: number) => void;

/** Every authored Classic boss arena. `sea` marks a floor with animated water, which the sea overlay revisits. */
const ARENAS: readonly { readonly stageId: string; readonly paint: ArenaRow; readonly sea: boolean }[] = [
  { stageId: 'classic_s2', paint: paintC2, sea: true },
  { stageId: 'classic_s3', paint: paintC3, sea: true },
  { stageId: 'classic_s4', paint: paintC4, sea: true },
  { stageId: 'classic_s5', paint: paintC5, sea: false },
  { stageId: 'classic_s6', paint: paintC6, sea: false },
  { stageId: 'classic_s7', paint: paintC7, sea: true },
  { stageId: 'classic_s8', paint: paintC8, sea: true },
  { stageId: 'classic_s9', paint: paintC9, sea: false },
  { stageId: 'classic_s10', paint: paintC10, sea: false },
];

export const CLASSIC_ARENAS: Readonly<Partial<Record<string, ArenaRow>>> = Object.fromEntries(
  ARENAS.map(({ stageId, paint }) => [stageId, paint]),
);

// The sea overlay revisits 376 logical rows whenever the weave changes.
// Keep those bands hot, including partially visible tiles at both ends.
export const SEA_ARENAS: ReadonlySet<string> = new Set(ARENAS.filter(({ sea }) => sea).map(({ stageId }) => stageId));
export const EXTRA_SEA_BANDS = 18;
