// Parts of `boss_c10_mega_fortress` (v0.8 b10): the bastion triple guns, the heavy siege cannon on the starboard keep
// barbette, the furnace core states and shutter leaves, part wrecks, and the render-only searchlight heads.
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

/** Rotate a 2D screen point around the origin before oblique lift so a turret stays centred on its drum in all 16 dirs. */
function rot2(p: P2, rot: number): P2 {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
}
const rotPoly = (poly: readonly P2[], rot: number): P2[] => poly.map((p) => rot2(p, rot));

/** Bastion gun: oblique-centred squat casemate with a rounded back, brass mantlet and three compact parallel barrels. */
export function turretMesh(rot: number): Mesh {
  const m: Mesh = [];
  const body: P2[] = [[-11, -11], [-5.5, -13.4], [5.5, -13.4], [11, -11], [12.2, -4], [11.4, 3.8], [-11.4, 3.8], [-12.2, -4]];
  const [dcx, dcy] = rot2([0, -2.6], rot);
  m.push(...disc(dcx, dcy, 12.6, 0, 2.5, BRASS_DK, {}, 20));
  m.push(...block(rotPoly(body, rot), 2.5, 10.5, IRON, IRON, IRON_LT, 2.6));
  m.push(...block(rotPoly([[-9.8, 2.0], [9.8, 2.0], [9.0, 6.0], [-9.0, 6.0]], rot), 2.5, 8.5, BRASS, BRASS, BRASS_LT, 1.4));
  const bz = 5.5;
  const barrels: Mesh = [];
  for (const x of [-5.0, 0, 5.0]) barrels.push(...barrel(x, 2.0, 12.2, 2.0, bz, IRON_LT));
  m.push(...translate(rotZ(barrels, rot), [0, bz * O, 0]));
  // commander's hatch (off-centre: gives the facing away at a glance)
  const [hcx, hcy] = rot2([-4.8, -7.2], rot);
  m.push(...block(ring(hcx, hcy, 3.0, 10), 10.5, 12, BRASS, BRASS, BRASS_LT, 1));
  return m;
}
export function turretDecals(rot: number): Decal[] {
  // red-oxide band across the casemate's back
  const out: Decal[] = [];
  for (let t = -7; t <= 7; t++) {
    const [x, y] = rot2([t, -9.5], rot);
    out.push({ at: at(x, y, 10.5), on: 'citadel_iron', px: [[0, 0, 'citadel_brick', 3]] });
  }
  return out;
}

// ── Main gun on the starboard keep barbette (sim quad at (30, -36)): bold heavy siege cannon in an armoured drum ───

export const QUAD_SPEC: RenderSpec = { ...PART_SPEC, w: 60, h: 60, ax: 30, ay: 30, shadowReach: 60, maxColours: 16 };

export function quadMesh(rot: number): Mesh {
  const m: Mesh = [];
  // Oblique-centred heavy siege cannon clearing the RR bastion drum/turret at (58, -54) (dist = 33.3 px) across every
  // player-reachable aim pair: tucked rear drum leaves room for a prominent bright brass mantlet + long dual-band barrel.
  const [bcx, bcy] = rot2([0, -2.6], rot);
  m.push(...disc(bcx, bcy, 11.2, 0, 2.2, BRASS, { ts: 0.96 }, 20));
  // gunhouse: heavy bevelled octagonal drum shifted slightly aft so the siege barrel reads long and bold
  m.push(...block(rotPoly([[-7.5, -11.5], [7.5, -11.5], [11.0, -7.2], [11.2, -1.8], [9.0, 4.0], [-9.0, 4.0], [-11.2, -1.8], [-11.0, -7.2]], rot), 2.2, 9.6, IRON, IRON, IRON_LT, 2.6));
  // prominent bright brass mantlet collar + cheek plates framing the heavy siege barrel
  m.push(...block(rotPoly([[-7.2, 1.0], [7.2, 1.0], [6.4, 5.6], [-6.4, 5.6]], rot), 2.8, 9.4, BRASS, BRASS_LT, BRASS_LT, 1.6));
  // commander's brass cupola and rear furnace exhaust block
  const [ccx, ccy] = rot2([-5.6, -2.8], rot);
  m.push(...block(ring(ccx, ccy, 2.4, 10), 9.6, 11.6, BRASS, BRASS_LT, BRASS_LT, 0.8));
  m.push(...block(rotPoly([[-6.8, -10.6], [6.8, -10.6], [6.2, -7.4], [-6.2, -7.4]], rot), 9.6, 10.8, IRON, IRON_DK, IRON_LT, 0.8));
  // heavy wide-bore siege cannon: long stepped steel chase, gleaming mid-barrel brass band, dark flute & dual-band muzzle brake
  const cz = 5.8;
  const gun: Mesh = [
    ...lathe([[3.6, 3.6], [8.0, 3.6], [8.0, 3.0], [12.4, 3.0]], 10, { ...IRON_LT, cx: 0, cz, smooth: true }),
    ...lathe([[7.6, 4.1], [9.4, 4.1]], 10, { ...BRASS_LT, cx: 0, cz }),
    ...lathe([[11.0, 3.5], [12.1, 3.5]], 10, { ...IRON_DK, cx: 0, cz }),
    ...lathe([[12.0, 4.2], [13.4, 4.2]], 10, { ...IRON_LT, cx: 0, cz }),
    ...lathe([[13.3, 4.3], [14.6, 4.3]], 10, { ...BRASS_LT, cx: 0, cz }),
  ];
  m.push(...translate(rotZ(gun, rot), [0, cz * O, 0]));
  return m;
}
export function quadDecals(rot: number): Decal[] {
  const out: Decal[] = [];
  // red-oxide spine along the roof (front to back) and furnace-lit exhaust louvres at the rear
  for (let t = -6; t <= 1; t++) { const [x, y] = rot2([2.4, t], rot); out.push({ at: at(x, y, 9.6), on: 'citadel_iron', px: [[0, 0, 'citadel_brick', 3]] }); }
  for (const t of [-5, -3, -1, 1, 3, 5]) { const [x, y] = rot2([t, -9.0], rot); out.push({ at: at(x, y, 10.8), px: [[0, 0, 'core_amber', 3]] }); }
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
  // Raised riveted brass armored collar + chamfered bronze inner lip + recessed iron well casting deep shadow into the pit
  m.push(...annulus(16.0, 21.0, -4, 3.0, BRASS));
  m.push(...annulus(14.6, 16.2, -4, 2.1, BRASS_DK, 24));
  m.push(...annulus(13.6, 14.8, -9.5, 1.0, IRON_DK, 24));
  // Six heavy brass locking lugs bolted onto the collar rim (give the vault ring 3D relief & cast shadow inward)
  const lugMat = state === 'locked' ? BRASS_LT : BRASS;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    m.push(...rotZ(sbox(15.6, -2.0, 20.6, 2.0, 2.6, 4.4, lugMat, { ts: 0.78 }), a));
  }
  m.push(...disc(0, 0, 15.2, -11, -10, IRON_DK, {}, 20));
  m.push(...disc(0, 0, 14.4, -10, -9.4, FURN, {}, 20));
  if (state === 'locked') {
    // Deep recessed heavy armored iris: 6 stepped overlapping curved shutter blades set down inside the collar,
    // alternating dark-iron / mid-iron facets with a thin lit leading ridge and deliberate spiral gaps leaking furnace amber
    const P = (ang: number, r: number): P2 => [Math.cos(ang) * r, Math.sin(ang) * r];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const topZ = -4.2 + k * 0.72;
      const blade: P2[] = [
        P(a + 1.68, 4.6), P(a + 0.88, 7.6), P(a + 0.08, 14.4),
        P(a + 0.56, 14.6), P(a + 0.96, 14.4), P(a + 2.15, 7.2),
      ];
      const bodyMat = k % 2 === 0 ? IRON_DK : IRON;
      m.push(...block(blade, -8.5, topZ, bodyMat, bodyMat, IRON_LT, 1.3));
    }
    // Stepped armored locking hub: wide dark-iron drum + raised brass center cap
    m.push(...block(ring(0, 0, 5.2, 12), -3.5, 0.8, IRON_DK, IRON, IRON_LT, 1.2));
    m.push(...block(ring(0, 0, 3.0, 10), 0.8, 3.2, BRASS, BRASS_LT, BRASS_LT, 0.9));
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
  if (state === 'locked') {
    // Glowing furnace core lock vent on the hub + subtle recessed ember seepage inside the spiral iris seams
    const seamPx: [number, number, string, number][] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.08;
      const x0 = Math.round(Math.cos(a) * 8), y0 = Math.round(Math.sin(a) * 8);
      seamPx.push([x0, y0, 'core_amber', 2], [x0 + (x0 >= 0 ? 1 : -1), y0, 'core_amber', 2]);
    }
    return [
      { at: at(0, 0, -2.2), px: seamPx },
      { at: at(0, 0, 3.2), px: [[0, 0, 'core_amber', 4], [-1, 0, 'core_amber', 2], [1, 0, 'core_amber', 2], [0, 1, 'core_amber', 2]] },
    ];
  }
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

export const QUAD_WRECK_SPEC: RenderSpec = { ...PART_SPEC, w: 52, h: 52, ax: 26, ay: 26, shadowReach: 44, maxColours: 16 };
/** The starboard barbette with its siege gun shattered: slumped gunhouse, snapped barrel stub, burning breach. */
export function quadWreckMesh(): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 12.2, -1, 1.5, IRON_DK, {}, 20));
  m.push(...disc(1, 1, 6.8, -4, -1, FURN, {}, 14));
  m.push(...rotZ(slab([[-11, -11], [8, -11], [10, -4], [4, 2], [-9, 4], [-12, -3]], 1, 6.8, IRON, { ts: 0.82 }), -0.3, -2, -4));
  m.push(...rotZ(sbox(3, -4, 11.5, 3, 1, 4.2, IRON_LT, { ts: 0.8 }), 0.7, 7, 0));
  m.push(...rotZ(translate(lathe([[0, 2.4], [12, 2.1], [12, 2.9], [14.5, 2.9]], 8, { ...IRON_LT, cz: 0, smooth: true }), [-5, 5, 2.5]), 0.42, -5, 5));
  m.push(...rotZ(translate(lathe([[0, 2.4], [5.5, 2.2]], 8, { ...IRON, cz: 0, smooth: true }), [4, 6, 2.5]), -0.5, 4, 6));
  return m;
}
