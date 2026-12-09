// Parts of `boss_c10_mega_fortress` (v0.8 b10): the bastion triple guns, the quad-barrel main gun on the keep crown,
// the furnace core states and shutter leaves, part wrecks, and the render-only searchlight heads.
// Every part is authored facing SOUTH (toward the player) and re-rendered per direction, so the light stays top-left.

import { lathe, rotZ, translate, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import {
  BRASS, BRASS_DK, BRASS_LT, BRICK, BRICK_DK, FURN, FURN_LT, HAZ, IRON, IRON_DK, IRON_LT, O,
  at, block, disc, octo, ring, sbox, slab,
} from './lib.ts';

const PART_SPEC = { castShadow: true, oblique: O, coverage: 7, contrast: 'punchy', edgeStep: 1.2 } as const;

// ── Bastion gun: a heavy casemate turret with three splayed barrels (the sim's 3-way aimed fan) ──────────────────

export const TURRET_SPEC: RenderSpec = { ...PART_SPEC, w: 56, h: 56, ax: 28, ay: 28, shadowReach: 60, maxColours: 16 };

/** Barrel along +y from (x, y0) to length `len`, radius r, at height z (lathe around a y-axis); `brake` = muzzle brake. */
function barrel(x: number, y0: number, len: number, r: number, z: number, m = IRON, brake = true): Mesh {
  const prof: P2[] = [[y0, r], [y0 + len * 0.5, r], [y0 + len * 0.5, r * 0.84], [y0 + len, r * 0.84]];
  const b = lathe(prof, 8, { ...m, cx: x, cz: z, smooth: true });
  if (!brake) return b;
  return [...b, ...lathe([[y0 + len - 4, r * 1.3], [y0 + len, r * 1.3]], 8, { ...IRON_DK, cx: x, cz: z })];
}

/** Bastion gun: a squat casemate with a rounded back and a brass mantlet, three long parallel barrels (a rake). */
export function turretMesh(rot: number): Mesh {
  const m: Mesh = [];
  const body: P2[] = [[-12, -12], [-6, -15], [6, -15], [12, -12], [14, -4], [13, 6], [-13, 6], [-14, -4]];
  m.push(...disc(0, -3, 14, 0, 2.5, BRASS_DK, {}, 20));
  m.push(...block(body, 2.5, 10.5, IRON, IRON, IRON_LT, 3));
  m.push(...block([[-11, 4], [11, 4], [10, 9], [-10, 9]], 2.5, 8.5, BRASS, BRASS, BRASS_LT, 1.5));
  for (const x of [-6, 0, 6]) m.push(...barrel(x, 7, 19, 2.1, 5.5, IRON_LT));
  // commander's hatch (off-centre: gives the facing away at a glance)
  m.push(...block(ring(-5, -8, 3.2, 10), 10.5, 12, BRASS, BRASS, BRASS_LT, 1));
  return rotZ(m, rot);
}
export function turretDecals(rot: number): Decal[] {
  // red-oxide band across the casemate's back
  const c = Math.cos(rot), s = Math.sin(rot);
  const out: Decal[] = [];
  for (let t = -7; t <= 7; t++) {
    const x = t * c + 11 * s, y = t * s - 11 * c;
    out.push({ at: at(x, y, 10.5), on: 'citadel_iron', px: [[0, 0, 'citadel_brick', 3]] });
  }
  return out;
}

// ── Main gun on the keep crown (sim quad): one colossal siege cannon in a round armoured gunhouse ─────────────────

export const QUAD_SPEC: RenderSpec = { ...PART_SPEC, w: 96, h: 96, ax: 48, ay: 48, shadowReach: 90, maxColours: 16 };

export function quadMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, -2, 21, 0, 3, BRASS, { ts: 0.96 }, 24));
  // gunhouse: a broad rounded drum with a flattened front and a heavy bevelled roof
  m.push(...block([[-12, -19], [12, -19], [19, -12], [21, -1], [16, 10], [-16, 10], [-21, -1], [-19, -12]], 3, 13, IRON, IRON, IRON_LT, 4));
  // brass mantlet carrying the barrel, a commander's cupola and a vent block on the roof
  m.push(...block([[-9, 5], [9, 5], [8, 15], [-8, 15]], 4, 12, BRASS, BRASS, BRASS_LT, 2));
  m.push(...block(ring(-11, 0, 3.6, 10), 13, 15.5, BRASS, BRASS, BRASS_LT, 1));
  m.push(...block([[-12, -17], [12, -17], [11, -12], [-11, -12]], 13, 14.5, IRON, IRON_DK, IRON_LT, 1));
  // the colossal barrel: stepped jacket, two dark reinforcing hoops, a big muzzle brake
  m.push(...lathe([[13, 5.2], [23, 5.2], [23, 4.4], [37, 4.4], [37, 3.9], [40, 3.9]], 10, { ...IRON_LT, cx: 0, cz: 8.5, smooth: true }));
  for (const [y0, y1, r] of [[21, 23, 5.9], [30, 31.5, 5.0]] as const) m.push(...lathe([[y0, r], [y1, r]], 10, { ...IRON_DK, cx: 0, cz: 8.5 }));
  m.push(...lathe([[38, 6.2], [43, 6.2]], 10, { ...IRON, cx: 0, cz: 8.5 }));
  return rotZ(m, rot);
}
export function quadDecals(rot: number): Decal[] {
  const c = Math.cos(rot), s = Math.sin(rot);
  const p = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  const out: Decal[] = [];
  // red-oxide spine along the roof (front to back) and the furnace-lit exhaust louvres at the rear (rotate with the turret)
  for (let t = -10; t <= 4; t++) { const [x, y] = p(4, t); out.push({ at: at(x, y, 13), on: 'citadel_iron', px: [[0, 0, 'citadel_brick', 3]] }); }
  for (const t of [-8, -5, -2, 1, 4, 7]) { const [x, y] = p(t, -14.5); out.push({ at: at(x, y, 14.5), px: [[0, 0, 'core_amber', 3]] }); }
  return out;
}

// ── Core: a furnace heart deep in a pit behind an armoured iris (locked), then a white-hot crucible (bay / exposed) ──

export const CORE_SPEC: RenderSpec = { ...PART_SPEC, w: 46, h: 46, ax: 23, ay: 23, shadowReach: 40, maxColours: 16 };

/** Flat annulus (r0..r1) as n quad segments, roofs on screen coordinates. */
function annulus(r0: number, r1: number, z0: number, z1: number, m: typeof IRON | typeof BRASS, n = 24): Mesh {
  const out: Mesh = [];
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
    out.push(...slab([[Math.cos(a0) * r0, Math.sin(a0) * r0], [Math.cos(a0) * r1, Math.sin(a0) * r1], [Math.cos(a1) * r1, Math.sin(a1) * r1], [Math.cos(a1) * r0, Math.sin(a1) * r0]], z0, z1, m));
  }
  return out;
}

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  // brass collar (an open ring), the dark pit and the furnace floor deep inside it
  m.push(...annulus(15.5, 21, -3, 0, BRASS));
  m.push(...disc(0, 0, 16, -11, -10, IRON_DK, {}, 20));
  m.push(...disc(0, 0, 15, -10, -9.6, FURN, {}, 20));
  if (state === 'locked') {
    // a camera iris: six overlapping blades swirling in to a small hub, each a step higher than the last, so the
    //    seams spiral (never spokes); furnace light leaks round the hub
    const P = (ang: number, r: number): P2 => [Math.cos(ang) * r, Math.sin(ang) * r];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const blade: P2[] = [P(a + 1.75, 4.2), P(a + 0.9, 7.5), P(a, 16.6), P(a + 0.6, 16.8), P(a + 1.15, 16.6), P(a + 2.3, 7.2)];
      m.push(...block(blade, -7, -1.6 + k * 0.45, IRON, IRON, IRON_LT, 1.1));
    }
    m.push(...block(ring(0, 0, 3.2, 8), -1, 1.8, BRASS, BRASS, BRASS_LT, 1));
  } else {
    // the furnace heart: recessed dark iron containment ring + 6 radial heat-sink jaws gripping a layered crucible
    m.push(...annulus(11.2, 15.6, -5.5, -1.5, IRON_DK, 20));
    m.push(...disc(0, 0, 10.5, -9.2, -5.0, FURN_LT, { ts: 0.84 }, 18));
    m.push(...disc(0, 0, 5.6, -5.0, -2.4, FURN_LT, { ts: 0.68 }, 12));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.25;
      m.push(...rotZ(sbox(9.2, -1.8, 17.6, 1.8, -4.2, 0.8, k % 2 ? BRASS_DK : IRON, { ts: 0.86 }), a));
    }
  }
  return m;
}
export function coreDecals(state: 'locked' | 'bay' | 'exposed'): Decal[] {
  if (state === 'locked') return [];
  const px: [number, number, string, number][] = [];
  const r = state === 'exposed' ? 2.6 : 1.6;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.hypot(dx + 0.5, dy + 0.5) <= r) px.push([dx, dy, 'core_amber', 4]);
  return [{ at: at(0, 0, 0), px }];
}

export const SHUTTER_SPEC: RenderSpec = { ...PART_SPEC, w: 20, h: 36, ax: 10, ay: 18, shadowReach: 20, maxColours: 16 };
/** Sliding blast leaf (side -1 = left leaf, its sealing edge on the right): heavy iron with a hazard-striped lip. */
export function shutterMesh(s: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...block([[-9, -16], [9, -16], [9, 16], [-9, 16]], 0, 3, IRON, IRON, IRON_LT, 1.5));
  for (const y of [-11, -3, 5]) m.push(...block([[-7, y], [7, y], [7, y + 3], [-7, y + 3]], 3, 4.4, IRON, IRON, IRON_LT, 0.8));
  m.push(...sbox(s < 0 ? 5 : -9, -16, s < 0 ? 9 : -5, 16, 3, 3.6, HAZ));
  return m;
}

// ── Wrecks ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export const TURRET_WRECK_SPEC: RenderSpec = { ...PART_SPEC, w: 52, h: 52, ax: 26, ay: 26, shadowReach: 40, maxColours: 16 };
export function turretWreckMesh(k: 0 | 1): Mesh {
  const m: Mesh = [];
  // the bastion roof blown open: a ragged dark crater with buckled plates and a broken barrel stub
  const rag: P2[] = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const r = 15 + ((i * 7 + k * 3) % 5) - 2;
    return [Math.cos(a) * r, Math.sin(a) * r] as P2;
  });
  m.push(...slab(rag, -1, 1, IRON_DK));
  m.push(...disc(0, 0, 10, -4, -1, FURN, {}, 12));
  for (const [x, y, w, h, a] of [[-12, -8, 9, 5, 0.5], [8, -11, 8, 4, -0.4], [10, 7, 7, 4, 0.9], [-9, 9, 8, 5, -0.7]] as const) {
    m.push(...rotZ(sbox(x - w / 2, y - h / 2, x + w / 2, y + h / 2, 1, 3.5, k ? BRICK : IRON_LT, { ts: 0.8 }), a, x, y));
  }
  m.push(...rotZ(sbox(-2, 4, 2, 18, 2, 5, IRON), k ? 0.5 : -0.4, 0, 4));
  return m;
}

export const QUAD_WRECK_SPEC: RenderSpec = { ...PART_SPEC, w: 76, h: 70, ax: 38, ay: 36, shadowReach: 60, maxColours: 16 };
/** The crown with its main gun shattered: a slumped gunhouse, one barrel snapped and lying askew, a burning breach. */
export function quadWreckMesh(): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 19, -1, 1.5, IRON_DK, {}, 20));
  m.push(...disc(2, 2, 10, -5, -1, FURN, {}, 14));
  m.push(...rotZ(slab([[-17, -18], [12, -18], [15, -8], [6, 2], [-14, 6], [-19, -6]], 1, 9, IRON, { ts: 0.82 }), -0.3, -4, -6));
  m.push(...rotZ(sbox(6, -6, 18, 4, 1, 5, IRON_LT, { ts: 0.8 }), 0.7, 12, 0));
  m.push(...rotZ(translate(lathe([[0, 3.2], [24, 2.8], [24, 3.8], [28, 3.8]], 8, { ...IRON_LT, cz: 0, smooth: true }), [-8, 8, 3]), 0.42, -8, 8));
  m.push(...rotZ(translate(lathe([[0, 3.2], [8, 2.9]], 8, { ...IRON, cz: 0, smooth: true }), [7, 10, 3]), -0.5, 7, 10));
  return m;
}
