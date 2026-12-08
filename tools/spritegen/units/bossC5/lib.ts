// Shared helpers for the Classic Stage 5 boss `boss_c5_hover_tank` (v0.8 wave 3 b5, Track L). The geometry helpers
// (oblique-lift slabs whose ROOFS land on screen coordinates, outline offsetting, pixel helpers) are the Stage 3 boss
// kit, re-exported so both bosses share one convention. Materials below are ramp names in assets/palettes/units.json.
//
// Palette plan (the arena is an olive military complex: grey concrete aprons and olive grass, so nothing olive here):
//   deep blue-grey armour `steel` · bone-white upper armour `canvas_cream` · signal orange `livery_orange`
//   · black rubber skirt and recesses `dark_metal` · amber reactor `core_amber`.

export {
  O, at, yo, slab, sbox, disc, oval, inflate, inPoly, mirrorOutline, line, loft,
  rampAt, setPx, setHex, clearPx, alphaAt, blank, hash, cleanOrphans,
} from '../bossC3/lib.ts';

export const ST = { mat: 'steel' } as const; // deep blue-grey hull armour
export const ST_LT = { mat: 'steel', bias: 1 } as const;
export const ST_DK = { mat: 'steel', bias: -1 } as const;
export const BN = { mat: 'canvas_cream' } as const; // bone-white upper armour
export const BN_LT = { mat: 'canvas_cream', bias: 1 } as const;
export const BN_DK = { mat: 'canvas_cream', bias: -1 } as const;
export const OR = { mat: 'livery_orange' } as const; // signal orange markings
export const OR_LT = { mat: 'livery_orange', bias: 1 } as const;
export const RB = { mat: 'dark_metal' } as const; // rubber skirt, recesses, intake wells
export const RB_LT = { mat: 'dark_metal', bias: 1 } as const;
export const RB_DK = { mat: 'dark_metal', bias: -1 } as const;
export const AM = { mat: 'core_amber' } as const;

/** Direction index -> rotation (d04 = south = 0, d00 west, d08 east), same as the Stage 3 boss. */
export const dirRot = (d: number): number => -((d - 4) * Math.PI) / 8;
