// Shared helpers for the Core Sector 1 boss `boss_s1_colossus` (v0.8 wave 4 k1, Track L). The geometry kit (oblique-lift
// slabs whose ROOFS land on screen coordinates, bevelled blocks, decals, pixel helpers) is the Stage 10 boss kit,
// re-exported so the bosses share one convention; only the oblique lift and the materials are this boss's own.
//
// Palette plan (the stage is the Emerald Foothills, a green valley with a river and a road; the arena floor is grey
// plating): dark gunmetal walls `crane_gunmetal` · bright plate bevels and turret roofs `crane_plate` · red-oxide decks
// `crane_oxide` · tracks and recesses `dark_metal` · hazard yellow `marking_yellow` · amber reactor `core_amber`.
// Nothing olive, nothing green: red-oxide against green is complementary, the gunmetal walls sit under bright bevels.

import { lathe, type Mesh, type P2, type V3 } from '../../mesh.ts';

export {
  at as atC10, block, collectFeet, disc, flipX, hash, inPoly, inflate, line, loft, mirrorOutline, move, octo, oval, patch,
  rampAt, ring, sbox, setPx, alphaAt, blank, cleanOrphans, cloneFrame, setOutline, isOutline, clearPx,
} from '../bossC10/lib.ts';
import { slab as slabC10, block as blockC10 } from '../bossC10/lib.ts';

/**
 * Oblique lift: screen px per model px of height. The C10 kit's `slab`/`block` are built with its own lift (0.45), so
 * this boss uses the same value to keep roofs on their sockets.
 */
export const O = 0.45;
/** Model y for a point that must land on screen y `sy` at height `z`. */
export const yo = (sy: number, z: number): number => sy + z * O;
/** Model-space anchor for a screen point at height z. */
export const at = (sx: number, sy: number, z: number): V3 => [sx, yo(sy, z), z];

export const slab = slabC10;
export const blk = blockC10;

export const GM = { mat: 'crane_gunmetal' } as const; // dark gunmetal walls
export const GM_LT = { mat: 'crane_gunmetal', bias: 1 } as const;
export const GM_DK = { mat: 'crane_gunmetal', bias: -1 } as const;
export const PL = { mat: 'crane_plate' } as const; // bright plate: bevels, turret roofs
export const PL_LT = { mat: 'crane_plate', bias: 1 } as const;
export const PL_DK = { mat: 'crane_plate', bias: -1 } as const;
export const OX = { mat: 'crane_oxide' } as const; // red-oxide decks
export const OX_LT = { mat: 'crane_oxide', bias: 1 } as const;
export const OX_DK = { mat: 'crane_oxide', bias: -1 } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const DK_DK = { mat: 'dark_metal', bias: -1 } as const;
export const HZ = { mat: 'marking_yellow' } as const;
export const AM = { mat: 'core_amber' } as const;
export const IV = { mat: 'livery_ivory' } as const;

/** Gun barrel along +y from y0 (model y) for `len`, radius r, at height z; optional muzzle brake. */
export function barrel(x: number, y0: number, len: number, r: number, z: number, m: { mat: string; bias?: number } = PL, brake = 0): Mesh {
  const out = lathe([[y0, r], [y0 + len, r * 0.9]], 8, { ...m, cx: x, cz: z, smooth: true });
  if (brake > 0) out.push(...lathe([[y0 + len - brake, r * 1.45], [y0 + len, r * 1.45]], 8, { ...GM_DK, cx: x, cz: z }));
  return out;
}

/** Direction index for a 16-frame set (d00 north, d04 east, d08 south, d12 west) -> mesh rotation (authored facing south). */
export const dir16 = (d: number): number => ((d - 8) * Math.PI) / 8;
/** Both sides of a feature: `f(+1)` builds the right one, `f(-1)` the left one. */
export const both = (f: (s: 1 | -1) => Mesh): Mesh => [...f(-1), ...f(1)];
/** Polygon mirrored for side `s` (authored for the right side, s = +1). */
export const sidePoly = (poly: readonly P2[], s: 1 | -1): P2[] => (s > 0 ? [...poly] : [...poly].reverse().map(([x, y]) => [-x, y] as P2));
