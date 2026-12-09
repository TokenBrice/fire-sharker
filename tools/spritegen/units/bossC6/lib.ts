// Shared helpers for the Classic Stage 6 boss `boss_c6_super_bomber` (v0.8 b6 / w5-a3, Track L): materials, a
// per-component oblique lift (each component keeps its ROOF on the screen coordinates it is authored at, so sim
// sockets stay exact), and the generic pixel helpers re-exported from the Stage 3 kit.
// Model space = logical px: x right, y down (screen south = toward the bomber's nose), z up toward the camera.

import { translate, type Mesh, type MatOpts, type V3 } from '../../mesh.ts';

export { alphaAt, blank, cleanOrphans, clearPx, hash, inPoly, rampAt, setHex, setPx } from '../bossC3/lib.ts';

/** Oblique lift: screen px per model px of height. Small: the bomber is seen almost straight down from far above. */
export const O = 0.3;
/** Lift a component authored in screen space so its roof at height `zRoof` lands on its authored screen position. */
export const lifted = (m: Mesh, zRoof: number): Mesh => translate(m, [0, zRoof * O, 0]);
/** Model-space anchor for a screen point at height z (for decals). */
export const at = (sx: number, sy: number, z: number): V3 => [sx, sy + z * O, z];

// Materials (ramp names in assets/palettes/units.json). Dark dune-splinter camo (deep olive-drab + dark umber iron)
// reconciles with "DUNE CAMO SUPER-BOMBER" while keeping high dark-on-gold contrast over the bright desert sand.
export const OL = { mat: 'gantry_olive' } as const; // primary dark desert-olive camo upper surfaces
export const OL_LT = { mat: 'gantry_olive', bias: 1 } as const;
export const OL_DK = { mat: 'gantry_olive', bias: -1 } as const;
export const FI = { mat: 'foundry_iron' } as const; // secondary dark umber-iron splinter camo patches
export const FI_LT = { mat: 'foundry_iron', bias: 1 } as const;
export const FI_DK = { mat: 'foundry_iron', bias: -1 } as const;
export const NV = OL; // legacy alias kept for internal helpers
export const NV_LT = OL_LT;
export const NV_DK = OL_DK;
export const ST = { mat: 'naval_steel', bias: 1 } as const; // polished leading edges, armored turrets, spinners
export const ST_MD = { mat: 'naval_steel' } as const;
export const ST_DK = { mat: 'naval_steel', bias: -1 } as const;
export const IV = { mat: 'livery_ivory', bias: 1 } as const; // crisp white desert theater bands
export const IV_MD = { mat: 'livery_ivory' } as const;
export const RD = { mat: 'livery_red', bias: 1 } as const; // red cowl rings, tips, identification stripes
export const RD_MD = { mat: 'livery_red' } as const;
export const GL = { mat: 'glass' } as const;
export const GL_LT = { mat: 'glass', bias: 1 } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const AM = { mat: 'core_amber' } as const;

export type Mat = MatOpts;
