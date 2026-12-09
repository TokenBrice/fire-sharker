// Shared helpers for the Core Sector 4 boss `boss_s4_twin_leviathan` (v0.8 wave 4 task k4, Track L). The geometry
// helpers (oblique-lift slabs whose ROOFS land on screen coordinates, outline offsetting, pixel helpers) are the Stage 3
// boss kit, re-exported so every rebuilt boss shares one convention. Materials are ramp names in units.json.
//
// Palette plan (the arena is scorched sand with dark tarmac runway strips, so nothing tan or sand-coloured):
//   deep blue-grey armour `steel` · cool bone-white superstructure `livery_ivory` · signal orange `livery_orange`
//   · black tracks, wells and recesses `dark_metal` · amber reactors `core_amber`.

export {
  O, at, yo, slab, sbox, disc, oval, inflate, inPoly, line,
  rampAt, setPx, setHex, clearPx, alphaAt, blank, hash, cleanOrphans,
} from '../bossC3/lib.ts';

export const ST = { mat: 'steel' } as const; // deep blue-grey hull armour
export const ST_LT = { mat: 'steel', bias: 1 } as const;
export const ST_DK = { mat: 'steel', bias: -1 } as const;
export const IV = { mat: 'livery_ivory' } as const; // cool bone-white superstructure
export const IV_LT = { mat: 'livery_ivory', bias: 1 } as const;
export const IV_DK = { mat: 'livery_ivory', bias: -1 } as const;
export const OR = { mat: 'livery_orange' } as const; // signal orange markings
export const OR_LT = { mat: 'livery_orange', bias: 1 } as const;
export const DK = { mat: 'dark_metal' } as const; // tracks, wells, recesses
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const DK_DK = { mat: 'dark_metal', bias: -1 } as const;
export const AM = { mat: 'core_amber' } as const;

/** 16-direction frame -> rotation of a mesh authored facing south (d00 north, d04 east, d08 south, d12 west). */
export const dirRot16 = (d: number): number => ((d - 8) * Math.PI) / 8;

/** Mirror a polygon authored in outboard coordinates (u = s * x) onto side `s` keeping a consistent winding. */
export function side(poly: readonly (readonly [number, number])[], s: -1 | 1): [number, number][] {
  const p = poly.map(([u, y]) => [u * s, y] as [number, number]);
  return s < 0 ? p.reverse() : p;
}
