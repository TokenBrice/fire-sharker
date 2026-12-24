// Classic Stage 10 final boss `boss_c10_mega_fortress`, v0.8 b10 / w5-a3 rebuild: a towering citadel seen from above,
// trimmed to ~238 px wide (<= 242 px on the 270 px field) so its outworks, galleries, searchlight towers and bastions
// stay readable across its patrol sway instead of being sliced off by the screen edges, while remaining the most
// massive boss in the game.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c10MegaFortress.ts):
//   core (0,36) r17 · quad main gun (30,-36) r14 · bastions (±58,62) and (±58,-54) r12. Core attacks leave the origin.
// Asymmetric corner bastion details break 4-way mirror symmetry: FL carries a heavy flank blast-shield parapet & ammo
// chute, RR carries a brass rangefinder/comms antenna tower, FR carries a radiator grille, RL carries a deck hoist.

import { lathe, rotZ, translate, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import {
  BRASS, BRASS_LT, BRICK, BRICK_DK, FURN, IRON, IRON_DK, IRON_LT, O, PAVE, PAVE_DK, PAVE_LT,
  block, disc, flipX, hash, line, octo, patch, ring, sbox, slab,
} from './lib.ts';

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 36],
  // Starboard keep siege barbette offset off the core's column (matches src/content/classic/bosses/c10MegaFortress.ts).
  quad: [30, -36],
  bastions: [[-58, 62], [58, 62], [-58, -54], [58, -54]],
} as const;

/** Heights (model px). */
export const Z = {
  wing: 16, gallery: 26, tower: 36, t1: 18, rear: 22, bastF: 32, bastR: 38, t2: 38, t3: 56, crown: 72, stack: 96,
} as const;

/** Render-only machinery positions (screen px from the origin); the overlay and the tests use the same numbers. */
export const MACHINE = {
  /** searchlight lenses on the outwork towers (tucked inside ±84 so Phase 1/2 sway never slices them) */
  lamps: [[-80, -90], [80, -90]],
  /** smoke-stack mouths */
  stacks: [[-34, -88], [34, -88]],
  /** spiral battery (built into the keep's front wall just south of the origin, where core attacks leave) */
  battery: [0, 4],
  /** gun-gallery furnace slots on the outworks: [x, y] centres (all inside ±87 px) */
  galleries: [[-85, 2], [-78, 2], [-71, 2], [71, 2], [78, 2], [85, 2]],
  /** furnace grates in the front wall and the slag trench */
  grates: [[-26, 76], [0, 76], [26, 76]],
  /** alarm beacons on the front corner turrets and the crown */
  alarms: [[-85, 21], [85, 21], [0, -58]],
} as const;

export type Stage = 0 | 1 | 2 | 3 | 'wreck';
const lvl = (st: Stage): number => (st === 'wreck' ? 4 : st);

export const HULL_SPEC: RenderSpec = {
  w: 212, h: 252, ax: 106, ay: 132, castShadow: true, oblique: O, coverage: 7, edgeStep: 1.4,
  contrast: 'punchy', shadowReach: 220, maxColours: 30, noCrease: ['core_amber'],
};

/** Both sides of a feature: `f(+1)` builds the right one, `f(-1)` the left one. */
const both = (f: (s: 1 | -1) => Mesh): Mesh => [...f(-1), ...f(1)];
/** Polygon mirrored for side `s` (authored for the right side, s = +1). */
const side = (poly: readonly P2[], s: 1 | -1): P2[] => (s > 0 ? [...poly] : flipX(poly));

/** Drum tower (bastion): brick plinth, iron drum with a bright bevel ring, dark roof and gun-well (part sprite on it). */
export function drum(cx: number, cy: number, r: number, z: number, body: typeof IRON | typeof BRICK = IRON, n = 20): Mesh {
  return [
    ...block(ring(cx, cy, r + 3.5, n), 0, Math.min(12, z - 8), BRICK, PAVE, IRON, 2),
    ...block(ring(cx, cy, r, n), 0, z, body, IRON_DK, IRON, 2.5),
    ...slab(ring(cx, cy, Math.max(4, r - 5), n), z, z + 0.3, IRON_DK),
  ];
}

/** Rubble mound: chunks of brick and iron piled in an elliptical heap. Deterministic (integer hash `seed`). */
export function rubble(cx: number, cy: number, rx: number, ry: number, z0: number, h: number, seed: number, n = 26): Mesh {
  const m: Mesh = [];
  for (let i = 0; i < n; i++) {
    const a = hash(i, seed, 1) * Math.PI * 2, d = Math.sqrt(hash(i, seed, 2));
    const x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d;
    const top = z0 + h * (1 - d * d) * (0.6 + 0.4 * hash(i, seed, 3));
    const w = 2.2 + hash(i, seed, 4) * 3.2, l = 2 + hash(i, seed, 5) * 2.6;
    const mat = hash(i, seed, 6) < 0.55 ? BRICK : hash(i, seed, 7) < 0.6 ? IRON : BRICK_DK;
    m.push(...rotZ(slab([[x - w / 2, y - l / 2], [x + w / 2, y - l / 2], [x + w / 2, y + l / 2], [x - w / 2, y + l / 2]], z0, Math.max(z0 + 0.6, top), mat, { ts: 0.75 }), hash(i, seed, 8) * 3, x, y + top * O));
  }
  return m;
}

/** A lying stack section: brick cylinder of length `len` from screen (x, y) at deck height z, pointing at `ang`. */
function fallenStack(x: number, y: number, z: number, len: number, ang: number): Mesh {
  const r = 6;
  const tube = lathe([[0, r], [len - 4, r], [len - 4, r + 0.8], [len - 1, r + 0.8], [len, r]], 10, { ...BRICK, cz: r, smooth: true });
  const band = lathe([[len - 12, r + 0.6], [len - 9, r + 0.6]], 10, { ...BRASS, cz: r });
  return translate(rotZ([...tube, ...band], ang), [x, y + (z + r) * O, z]);
}

export function hullMesh(st: Stage = 0): Mesh {
  const L = lvl(st);
  const m: Mesh = [];

  // 1. Star-point outworks (trimmed to ±101 px → ~203 px hull width: zero Phase 1 clipping at ±32 px sway,
  //    continuous sloped brick/iron retaining wall flanks at ±92..101 so Phase 2/3 sway never slices a turret):
  m.push(...both((s) => {
    const w: Mesh = [];
    w.push(...block(side([[60, -98], [86, -104], [100, -92], [101, -56], [101, -18], [100, 22], [90, 36], [78, 36], [64, 22]], s), 0, Z.wing, BRICK, PAVE_DK, IRON, 4));
    // Continuous crenellated fortress retaining-wall flank (brick buttress wall + armored merlons so Phase 2/3 sway frames cleanly)
    const down = s > 0 ? L >= 2 : L >= 3;
    w.push(...block(side([[91, -84], [101, -82], [101, 14], [91, 16]], s), Z.wing, Z.wing + 4.5, BRICK, BRICK_DK, IRON, 2.0));
    for (const my of [-74, -48, -22, 2]) {
      if (down && (my === -48 || my === -22)) continue; // breach mid-flank battlements when gallery collapses
      w.push(...block(side([[92, my], [100.5, my], [100.5, my + 12], [92, my + 12]], s), Z.wing + 4.5, Z.wing + 8.5, IRON, IRON_DK, IRON_LT, 1.4));
    }
    // gun gallery: compact armored casemate tucked cleanly inside ±90 px between front and rear bastions
    if (!down) {
      w.push(...block(side([[66, -28], [90, -28], [90, -2], [66, -2]], s), Z.wing, Z.gallery, IRON, IRON_DK, IRON, 3));
      // asymmetric roof details on the two galleries (left: recessed vent deck; right: brass ammo cupola)
      if (s < 0) w.push(...block([[-86, -22], [-70, -22], [-70, -12], [-86, -12]], Z.gallery, Z.gallery + 2.5, IRON, IRON_DK, IRON_LT, 1.0));
      else w.push(...block(ring(78, -16, 5.5, 12), Z.gallery, Z.gallery + 3.5, BRASS, IRON_DK, BRASS_LT, 1.2));
    } else w.push(...block(side([[66, -28], [90, -28], [90, -2], [66, -2]], s), Z.wing, Z.wing + 4, IRON, IRON_DK, IRON, 1.5), ...rubble(s * 78, -15, 12, 9, Z.wing, 7, 40 + s));
    // searchlight tower (rear point, tucked inside ±80) and front corner alarm turret (±85)
    if (!down) {
      w.push(...drum(s * 80, -86, 10, Z.tower, BRICK));
      w.push(...block(ring(s * 80, -90, 4.8, 12), Z.tower, Z.tower + 5, BRASS, IRON_DK, BRASS_LT, 1.5));
    } else {
      w.push(...block(ring(s * 80, -86, 12, 20), 0, 12, BRICK, BRICK_DK, BRICK, 2), ...rubble(s * 80, -84, 11, 9, 12, 9, 50 + s));
    }
    w.push(...drum(s * 85, 24, 7, Z.wing + 9, IRON, 14));
    return w;
  }));

  // 2. Enceinte (tier 1): brick walls linking the bastions, a paved deck; a raised rear block carries the stacks.
  m.push(...block(octo(-62, -76, 62, 68, 6), 0, Z.t1, BRICK, PAVE, IRON, 4));
  m.push(...block(octo(-50, -100, 50, -66, 6), 0, Z.rear, BRICK, PAVE, IRON, 4));
  // slag trench at the foot of the front wall (furnace grates glow in it), iron kerbs either side
  m.push(...sbox(-40, 77, 40, 86, -1.2, 0.2, FURN));
  m.push(...sbox(-42, 86, 42, 89, 0, 2, IRON, { ts: [0.99, 0.6] }));

  // 3. Bastions (sim hardpoints): heavy drum towers (front r=21, rear r=19 so RR cleanly clears the starboard quad barbette) — plus ASYMMETRIC per-bastion fortifications!
  for (const [x, y] of SOCKETS.bastions) m.push(...drum(x, y, y < 0 ? 19 : 21, y < 0 ? Z.bastR : Z.bastF));
  // FL (-58, +62): heavy curved armored flank blast-shield parapet wrapping the SW drum rim + beveled ammo locker
  m.push(...block([[-81, 52], [-75, 48], [-74, 66], [-64, 77], [-71, 82], [-81, 70]], Z.t1, Z.bastF + 6, IRON, IRON_LT, BRASS, 2));
  m.push(...block([[-74, 34], [-62, 34], [-62, 48], [-74, 48]], Z.t1, Z.t1 + 6, IRON, IRON_DK, IRON_LT, 1.5));
  m.push(...sbox(-71, 38, -65, 44, Z.t1 + 6, Z.t1 + 7.5, BRASS));
  // RR (+58, -54): asymmetric brass rangefinder / comms antenna mast on the visible SE bastion shoulder
  if (L < 3) {
    m.push(...block(ring(79, -49, 6.5, 12), Z.wing, Z.bastR + 8, IRON, IRON_DK, BRASS, 1.5));
    m.push(...block(ring(79, -49, 2.8, 10), Z.bastR + 8, Z.bastR + 24, BRASS, BRASS_LT, BRASS_LT, 0.8));
    m.push(...sbox(71, -50.4, 87, -47.6, Z.bastR + 20, Z.bastR + 23, BRASS_LT));
  }
  // FR (+58, +62): recessed dark exhaust radiator box on its outer-east shoulder (distinct from FL blast-shield)
  m.push(...block([[76, 52], [84, 54], [83, 72], [75, 70]], Z.t1, Z.bastF - 4, IRON_DK, IRON, IRON_LT, 1.2));
  // RL (-58, -54): heavy armored ammo hoist / deck stanchion tucked on its west flank (distinct from RR antenna mast)
  m.push(...block([[-82, -62], [-74, -62], [-74, -46], [-82, -46]], Z.wing, Z.bastR - 6, IRON, IRON_DK, IRON_LT, 1.5));
  m.push(...sbox(-80, -56, -72, -52, Z.bastR - 6, Z.bastR + 1, BRASS));

  // 4. Keep: a stepped pyramid facing the player: dark iron tier walls, lit paved terraces; each tier throws a long
  //    hard shadow onto the terrace below. The central crown at (0, -36) is an armored command penthouse with furnace
  //    exhaust vents, while the elevated starboard siege barbette sits cleanly on the quad socket at (30, -36).
  m.push(...block(octo(-46, -66, 46, 16, 9), Z.t1, Z.t2, IRON, PAVE, IRON, 4));
  if (L < 3) {
    m.push(...block(octo(-31, -63, 31, -6, 8), Z.t2, Z.t3, IRON, PAVE_LT, IRON, 4));
  } else {
    m.push(...block(octo(-22, -60, 22, -10, 5), Z.t2, L < 4 ? Z.t3 : Z.t2 + 6, IRON, PAVE, IRON, 2));
    m.push(...rubble(-26, -18, 12, 16, Z.t2, 9, 61), ...rubble(24, -14, 11, 11, Z.t2, 8, 62));
  }
  if (L < 4) {
    // Central armored keep crown over (0, -36): stepped command roof plating, flanked vent cowls & brass cupola
    m.push(...block(octo(-18, -54, 14, -22, 5), Z.t3, Z.crown, IRON, IRON_DK, IRON, 3.5));
    m.push(...slab(octo(-19, -55, 15, -21, 5), Z.crown - 7, Z.crown - 5, BRASS));
    // Armored roof plating spine + twin recessed furnace-vent housings covering (0, -36)
    m.push(...block([[-13, -47], [9, -47], [9, -27], [-13, -27]], Z.crown, Z.crown + 2.4, IRON, IRON_DK, IRON_LT, 1.4));
    m.push(...block([[-11, -45], [-4, -45], [-4, -29], [-11, -29]], Z.crown + 2.4, Z.crown + 4.0, IRON, IRON_DK, IRON_LT, 0.9));
    m.push(...block([[0, -45], [7, -45], [7, -29], [0, -29]], Z.crown + 2.4, Z.crown + 4.0, IRON, IRON_DK, IRON_LT, 0.9));
    m.push(...block(ring(-2, -37, 3.8, 12), Z.crown + 2.4, Z.crown + 5.6, BRASS, BRASS_LT, BRASS_LT, 0.9));
    // Elevated starboard siege barbette at SOCKETS.quad = (30, -36), braced into the keep east terrace (clears RR drum)
    const [qx, qy] = SOCKETS.quad;
    m.push(...block([[14, qy - 10], [qx, qy - 10], [qx, qy + 10], [14, qy + 10]], Z.t2, Z.t3, IRON, PAVE_LT, IRON, 2.2));
    m.push(...block(ring(qx, qy, 12.8, 20), Z.t2, Z.t3 + 6, IRON, IRON_DK, IRON_LT, 2.2));
    m.push(...slab(ring(qx, qy, 13.4, 20), Z.t3 + 0.5, Z.t3 + 2.5, BRASS));
    m.push(...disc(qx, qy, 9.8, Z.t3 + 6, Z.t3 + 6.3, IRON_DK, {}, 20));
  } else {
    m.push(...rubble(0, -30, 24, 22, Z.t2 + 4, 15, 70, 42));
    m.push(...rubble(SOCKETS.quad[0], SOCKETS.quad[1], 13, 12, Z.t2 + 2, 10, 71, 18));
  }

  // 5. Spiral battery at the origin (core attacks leave here).
  if (L < 4) {
    m.push(...block([[-11, 0], [11, 0], [11, 8], [-11, 8]], Z.t2, Z.t2 + 3, BRASS, IRON_DK, BRASS_LT, 1.2));
  }

  // 6. Core pit in the enceinte deck at the keep's foot: an armoured collar (core sprite sits in it).
  m.push(...block(ring(0, 36, 22, 24), Z.t1 - 1, Z.t1 + 2, IRON, IRON_DK, IRON, 1.5));

  // 7. Rear smoke stacks: tall brass-banded chimneys; their long shadows sell the height. They topple at stage 2.
  m.push(...both((s) => {
    const k: Mesh = [];
    const fallen = s < 0 ? L >= 2 : L >= 3;
    const top = fallen ? 44 : Z.stack;
    k.push(...block(ring(s * 34, -88, 7, 12), Z.rear, top, BRICK, IRON_DK, BRICK, 1.5));
    if (!fallen) k.push(...slab(ring(s * 34, -88, 7.8, 12), Z.stack - 12, Z.stack - 8, BRASS));
    else if (L < 4) k.push(...fallenStack(s * 44, -84, Z.t1, 36, -s * 1.86));
    return k;
  }));

  // 8. Wreck: blast craters in the bastion roofs and the keep floor glowing through.
  if (L >= 4) {
    for (const [x, y] of SOCKETS.bastions) m.push(...rubble(x + 3, y + 2, 14, 11, y < 0 ? Z.bastR : Z.bastF, 5, 80 + x + y, 14));
    m.push(...rubble(0, 18, 20, 10, Z.t2, 6, 90, 16));
  }
  return m;
}

/** Brick courses on the big south walls, rivet rows on the decks, gun slots and grates (restrained). */
export function hullDecals(st: Stage = 0): Decal[] {
  const L = lvl(st);
  const d: Decal[] = [];
  // gun-gallery slots in the outwork casemates' south faces (dark slots, furnace glow inside)
  for (const [x, y] of MACHINE.galleries) if (x > 0 ? L < 2 : L < 3) d.push(patch(x - 2, y - 1, 5, 4, 0, 'citadel_iron', 0), patch(x - 1, y, 3, 2, 0, 'core_amber', 3));
  // furnace grates in the enceinte front wall (between the front bastions)
  for (const [x] of MACHINE.grates) d.push(patch(x - 4, 70, 9, 5, 0, 'citadel_iron', 0), patch(x - 3, 71, 7, 3, 0, 'core_amber', 2), patch(x - 3, 71, 7, 1, 0, 'core_amber', 4));
  // slag trench: bright molten seams
  d.push(line(-38, 80, 38, 80, 0, 'core_amber', 4), line(-38, 83, 38, 83, 0, 'core_amber', 3));
  // rivet rows on the enceinte deck
  for (let x = -54; x <= 54; x += 9) if (Math.abs(x) > 26) d.push({ at: [x, 63 + Z.t1 * O, Z.t1 + 0.02], on: 'citadel_iron', px: [[0, 0, 'citadel_iron', 3]] });
  // spiral battery furnace vent
  if (L < 4) for (const x of [-7, -3, 1, 5]) d.push(patch(x, 2, 2, 4, Z.t2 + 3, 'core_amber', 3));
  // armored central keep roof exhaust louver slats (dresses the crown over (0, -36))
  if (L < 4) {
    for (const y of [-43, -39, -35, -31]) {
      d.push(patch(-10, y, 5, 1, Z.crown + 4.0, 'citadel_iron', 0));
      d.push(patch(1, y, 5, 1, Z.crown + 4.0, 'citadel_iron', 0));
    }
    d.push(patch(-9, -39, 3, 1, Z.crown + 4.0, 'core_amber', 2), patch(2, -39, 3, 1, Z.crown + 4.0, 'core_amber', 2));
  }
  // FR radiator grille slots + left gallery roof vent louvers (asymmetric detailing)
  for (let y = 55; y <= 69; y += 3) d.push(patch(77, y, 5, 1, Z.bastF - 4, 'citadel_iron', 0));
  if (L < 3) for (let y = -20; y <= -14; y += 3) d.push(patch(-83, y, 10, 1, Z.gallery + 2.5, 'citadel_iron', 0));
  return d;
}

/** Shadow-only geometry: the tall front works (front bastions, corner turrets) whose long shadow falls on the floor. */
export function tallMesh(): Mesh {
  return [
    ...drum(-58, 62, 21, Z.bastF), ...drum(58, 62, 21, Z.bastF),
    ...drum(-85, 24, 7, Z.wing + 9, IRON, 14), ...drum(85, 24, 7, Z.wing + 9, IRON, 14),
  ];
}
/** Ground shadow offsets (screen px): the whole hull, and the tall front works (longer). */
export const HULL_SHADOW = [8, 10] as const;
export const TALL_SHADOW = [15, 18] as const;
