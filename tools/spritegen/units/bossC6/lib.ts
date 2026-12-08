// Shared helpers for the Classic Stage 6 boss `boss_c6_super_bomber` (v0.8 b6, Track L): materials, a per-component
// oblique lift (each component keeps its ROOF on the screen coordinates it is authored at, so sim sockets stay exact),
// and the generic pixel helpers re-exported from the Stage 3 kit.
// Model space = logical px: x right, y down (screen south = toward the bomber's nose), z up toward the camera.

import { translate, type Mesh, type MatOpts, type V3 } from '../../mesh.ts';

export { alphaAt, blank, cleanOrphans, clearPx, hash, inPoly, rampAt, setHex, setPx } from '../bossC3/lib.ts';

/** Oblique lift: screen px per model px of height. Small: the bomber is seen almost straight down from far above. */
export const O = 0.3;
/** Lift a component authored in screen space so its roof at height `zRoof` lands on its authored screen position. */
export const lifted = (m: Mesh, zRoof: number): Mesh => translate(m, [0, zRoof * O, 0]);
/** Model-space anchor for a screen point at height z (for decals). */
export const at = (sx: number, sy: number, z: number): V3 => [sx, sy + z * O, z];

// Materials (ramp names in assets/palettes/units.json). No tan or sand tones anywhere on the aircraft.
export const NV = { mat: 'navy_hull' } as const; // dark navy upper surfaces
export const NV_LT = { mat: 'navy_hull', bias: 1 } as const;
export const NV_DK = { mat: 'navy_hull', bias: -1 } as const;
export const ST = { mat: 'naval_steel', bias: 1 } as const; // polished leading edges, spinners
export const ST_MD = { mat: 'naval_steel' } as const;
export const IV = { mat: 'livery_ivory', bias: 1 } as const; // white identification bands
export const IV_MD = { mat: 'livery_ivory' } as const;
export const RD = { mat: 'livery_red', bias: 1 } as const; // red bands, cowl rings, tips
export const RD_MD = { mat: 'livery_red' } as const;
export const GL = { mat: 'glass' } as const;
export const GL_LT = { mat: 'glass', bias: 1 } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const AM = { mat: 'core_amber' } as const;

export type Mat = MatOpts;
