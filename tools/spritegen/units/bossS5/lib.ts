// Shared helpers for the Core Sector 5 boss `boss_s5_cryo_carrier` (v0.8 wave 4 task k5, Track L): a colossal arctic
// crawler-carrier driving north over the glacier (bow up-screen, stern toward the player). Model space = logical px:
// x right, y down (screen south), z up. Generic oblique-slab, decal and pixel helpers come from the Stage 3 and Stage 9
// boss kits (read-only reuse).

import { lathe, prism, type MatOpts, type Mesh, type P2 } from '../../mesh.ts';
import { O } from '../bossC3/lib.ts';

export {
  O, alphaAt, at, blank, cleanOrphans, clearPx, disc, hash, inPoly, inflate, line, loft, mirrorOutline, oval, rampAt, sbox, setHex,
  setPx, slab, yo,
} from '../bossC3/lib.ts';
export { lift, ring, se, seR, strip } from '../bossC9/lib.ts';

// ── Materials (ramp names in assets/palettes/units.json; no new ramps) ─────────────────────────────────────────────
// Few big masses: shared gunmetal armour (`crane_gunmetal`), black iron running gear (`citadel_iron`), crisp ice-white
// armoured top plates (`cryo_frost`), restrained signal orange accents, and cold cyan-white (`glass`) only in the cryo-reactor.
export const HULL = { mat: 'crane_gunmetal', bias: -1 } as const; // deep gunmetal armour (dark mass on snow)
export const HULL_LT = { mat: 'crane_gunmetal' } as const;
export const HULL_DK = { mat: 'crane_gunmetal', bias: -2 } as const;
export const IRON = { mat: 'citadel_iron' } as const; // black iron: tracks, recesses, stacks
export const IRON_LT = { mat: 'citadel_iron', bias: 1 } as const;
export const IRON_DK = { mat: 'citadel_iron', bias: -1 } as const;
export const RUB = { mat: 'dark_metal' } as const;
export const RUB_LT = { mat: 'dark_metal', bias: 1 } as const;
export const ORG = { mat: 'livery_orange' } as const; // signal orange
export const ORG_LT = { mat: 'livery_orange', bias: 1 } as const;
export const RED = { mat: 'livery_red' } as const;
export const FROST = { mat: 'cryo_frost', bias: 1 } as const; // ice-white plates and lit rime edges
export const FROST_DK = { mat: 'cryo_frost' } as const; // shaded ice-white plate bevels
export const FROST_HI = { mat: 'cryo_frost', bias: 2 } as const;
export const YEL = { mat: 'marking_yellow' } as const;
export const GL = { mat: 'glass', bias: 1 } as const; // the cryo-reactor (cold cyan-white) and bridge glazing
export const GL_HI = { mat: 'glass', bias: 2 } as const;
export const AMB = { mat: 'core_amber' } as const;

/**
 * Horizontal cylinder lying north-south (a coolant tank, a track roller) whose TOP lands on screen at (cx, y0..y1)
 * at height `zTop`. `r` is the radius; `rz` squashes it vertically. End caps are flat discs drawn by `lathe`.
 */
export function tankNS(cx: number, y0: number, y1: number, r: number, zTop: number, m: MatOpts, rz = 1, segs = 14): Mesh {
  const cz = zTop - r * rz;
  const d = zTop * O; // model y offset so the roof lands on its screen row
  const prof: P2[] = [[y0 + d, 0.01], [y0 + d + 0.01, r * 0.82], [y0 + d + 1.2, r], [y1 + d - 1.2, r], [y1 + d - 0.01, r * 0.82], [y1 + d, 0.01]];
  return lathe(prof, segs, { ...m, cx, cz, rz });
}

/** Vertical cylinder (a vent stack, a mast) whose roof lands on screen at (cx, cy) at height z1. */
export function stack(cx: number, cy: number, r: number, z0: number, z1: number, m: MatOpts, inner?: MatOpts, segs = 16): Mesh {
  const out: Mesh = [];
  const P = (rr: number): P2[] => {
    const p: P2[] = [];
    for (let i = 0; i < segs; i++) { const a = (i / segs) * Math.PI * 2 + Math.PI / segs; p.push([cx + Math.cos(a) * rr, cy + z1 * O + Math.sin(a) * rr]); }
    return p;
  };
  // the outer wall up to the lip, then a dark throat
  const outer = P(r);
  out.push(...prismAt(outer, z0, z1, m));
  if (inner) out.push(...prismAt(P(r * 0.62), z1, z1 + 0.2, inner));
  return out;
}

const prismAt = (poly: readonly P2[], z0: number, z1: number, m: MatOpts): Mesh => prism(poly, z0, z1, { ...m });

/** Deterministic integer hash in [0, 1) for runtime-matching tables. */
export const h01 = (n: number): number => {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
};
