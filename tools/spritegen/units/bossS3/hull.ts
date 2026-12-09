// Core Sector 3 boss `boss_s3_rail_fortress`, v0.8 k3 rebuild: an infernal foundry war-engine. A massive armoured
// smelter-locomotive in near-black iron and rust, nose (ram plough, furnace-eye lamps, boiler) to the south facing the
// player, the great crucible furnace amidships (the core: its doors slide open), four turret barbettes around it,
// the smelter tower with two tall stacks and two open molten crucibles at the north end, steam cylinders at the front
// corners, outboard drive wheels (overlay sprites, rolling) and slag chutes pouring over the flanks.
// Track L geometry with oblique lift `O`: roofs are placed by their SCREEN position (sim sockets exact).
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/bosses.ts):
//   core (0,0) r20 · turrets fl (-28,20) fr (28,20) rl (-28,-20) rr (28,-20), r12.
// The boss keeps station at y 90 while the ground scrolls (it drives along the rails) and slides between the three
// rail tracks (x 68 / 135 / 202). Levels (z): wheels 0..24 · frame 6..12 · deck 20 · furnace 20..30 · boiler top 35 ·
// crucibles 34 · stacks 52..66.

import { lathe, ngon, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import {
  AM, AM_DK, AM_HOT, AM_LT, BONE, BONE_DK, BONE_LT, BR, BR_DK, IR, IR_DK, IR_LT, O, RU, RU_DK, RU_LT, ST,
  at, disc, line, oval, sbox, slab,
} from './lib.ts';

export const DECK_Z = 20;
export const BARBETTE_Z = 23;
export const FURNACE_Z = 30;
/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 0],
  turrets: { fl: [-28, 20], fr: [28, 20], rl: [-28, -20], rr: [28, -20] },
} as const;
export const TURRET_IDS = ['fl', 'fr', 'rl', 'rr'] as const;
export type TurretId = (typeof TURRET_IDS)[number];

/** Drive wheels: outboard plane x (screen), driver centres y, radius. Drawn as overlay sprites under the hull. */
export const WHEEL_X = 64;
export const DRIVERS_Y = [-36, -6, 24] as const;
export const WHEEL_R = 11.5;
/** Steam cylinders at the front corners (screen centre of the cylinder roof). */
export const CYLINDERS: readonly (readonly [number, number])[] = [[-60, 50], [60, 50]];
/** Stack mouths (screen px at the stack tops) — the overlay puts smoke here. */
export const STACKS: readonly (readonly [number, number, number])[] = [[-8, -70, 7.5], [14, -64, 5.5]];
/** Open molten crucibles on the smelter deck (screen centre, radius) — glowing weak points. */
export const CRUCIBLES: readonly (readonly [number, number, number])[] = [[-44, -50, 11], [42, -54, 9]];
/** Slag chute mouths (screen px, where the slag pours off the flank) and their side. */
export const CHUTES: readonly (readonly [number, number, number])[] = [[-77, 25, -1], [80, -35, 1]];
/** Furnace-eye headlamps on the nose (screen px). */
export const LAMPS: readonly (readonly [number, number])[] = [[-28, 71], [28, 71]];
/** Furnace vents (glowing slits around the hearth; screen px) — pulse with the furnace. */
export const VENTS: readonly (readonly [number, number])[] = [[-22, -6], [22, -6], [-22, 8], [22, 8]];

export type Variant = 'A' | 'B';

/** Main body outline (screen px at deck height, clockwise): waisted at the furnace (the barbettes overhang it). */
export function bodyOutline(): P2[] {
  return [
    [-44, -40], [44, -40], [44, -34], [40, -30], [40, 30], [46, 36], [46, 60], [36, 68],
    [-36, 68], [-46, 60], [-46, 36], [-40, 30], [-40, -30], [-44, -34],
  ];
}
/** The smelter block (north): broad shoulders. */
export function smelterOutline(): P2[] {
  return [[-56, -74], [34, -74], [54, -66], [58, -42], [50, -34], [-52, -34], [-60, -40], [-60, -66]];
}

export function hullMesh(v: Variant = 'A'): Mesh {
  if (v === 'B') return hullMeshB();
  const m: Mesh = [];
  const Z = DECK_Z;

  // ── A. Frame and running boards (the low dark mass that carries everything; outboard of it run the drive wheels)
  m.push(...slab([[-50, -72], [50, -72], [54, -64], [54, 64], [-54, 64], [-54, -64]], 4, 12, IR_DK, { ts: 0.99 }));
  for (const s of [-1, 1] as const) {
    m.push(...sbox(s < 0 ? -54 : 44, -40, s < 0 ? -44 : 54, 40, 8, 13, IR, { ts: [0.86, 0.98], side: IR_DK }));
    m.push(...sbox(s < 0 ? -51 : 45, -36, s < 0 ? -45 : 51, 36, 13, 14.2, BONE_DK, { ts: [0.88, 0.97] })); // pale walkway lip
    // steam cylinders at the front corners: big rust drums with brass end covers, pale-topped valve chest on top
    const [cx, cy] = CYLINDERS[s < 0 ? 0 : 1]!;
    m.push(...lathe([[cy - 8 + 18 * O, 0], [cy - 8 + 18 * O, 7.5], [cy + 10 + 18 * O, 7.5], [cy + 10 + 18 * O, 0]], 14, { ...RU, cx, cz: 11 }));
    m.push(...lathe([[cy + 10 + 18 * O, 6.5], [cy + 12 + 18 * O, 5.8], [cy + 12.6 + 18 * O, 0]], 12, { ...BR, cx, cz: 11 }));
    m.push(...sbox(cx - 4.2, cy - 10, cx + 4.2, cy + 6, 14, 20.5, IR, { ts: [0.86, 0.9] }));
    m.push(...sbox(cx - 3.4, cy - 8.5, cx + 3.4, cy + 4.5, 20.5, 21.8, BONE, { ts: [0.88, 0.9] }));
    m.push(...sbox(s < 0 ? cx + 4 : 42, cy - 8, s < 0 ? -42 : cx - 4, cy + 4, 10, 16, IR_DK));
  }

  // ── B. Main deck: dark foundry-iron chassis with pale bone-cream armoured upper flank decks & forward shoulder cowls
  m.push(...slab(bodyOutline(), 10, Z, IR_DK, { ts: 0.975, side: IR_DK }));
  for (const s of [-1, 1] as const) {
    m.push(...slab(s < 0 ? [[-38, -34], [-18, -34], [-16, 44], [-38, 44]] : [[18, -34], [38, -34], [38, 44], [16, 44]], Z, Z + 2.4, BONE, { ts: [0.86, 0.96], side: IR_DK }));
    // stepped forward armoured shoulder glacis flanking the boiler with crisp dark radiator louvers
    const cowl: P2[] = s < 0
      ? [[-44, 38], [-17, 38], [-17, 60], [-36, 60], [-44, 54]]
      : [[17, 38], [44, 38], [44, 54], [36, 60], [17, 60]];
    m.push(...slab(cowl, Z, Z + 4.2, BONE, { ts: [0.88, 0.9], side: IR_DK }));
    for (const ly of [44, 48, 52]) m.push(...sbox(s < 0 ? -37 : 22, ly, s < 0 ? -22 : 37, ly + 1.8, Z + 4.2, Z + 5.0, IR_DK));
  }

  // ── C. The nose (south): pale bone-cream armoured boiler jacket banded in dark iron & rust, ram plough with pale brow
  //       glacis, glowing firebox grille and furnace-eye lamps
  const bz = 22, br = 13.5;
  m.push(...lathe([[26 + (bz + br) * O, 0], [26 + (bz + br) * O, br], [62 + (bz + br) * O, br], [64 + (bz + br) * O, br - 1.5], [64.5 + (bz + br) * O, 0]], 22, { ...BONE, cz: bz }));
  for (const y of [33, 45, 57]) m.push(...lathe([[y + (bz + br) * O, 0], [y + (bz + br) * O, br + 0.9], [y + 2.6 + (bz + br) * O, br + 0.9], [y + 2.6 + (bz + br) * O, 0]], 22, { ...IR_DK, cz: bz }));
  m.push(...slab([[-48, 62], [48, 62], [42, 80], [14, 94], [-14, 94], [-42, 80]], 0, 14, IR, { ts: [0.84, 0.72], shift: [0, -2], side: IR_DK }));
  m.push(...slab([[-44, 63], [44, 63], [38, 79], [12, 91], [-12, 91], [-38, 79]], 14, 15.6, BONE_DK, { ts: [0.94, 0.9], side: IR_DK })); // pale lower plough bevel rim
  m.push(...slab([[-37, 65], [37, 65], [31, 78], [10, 88], [-10, 88], [-31, 78]], 15.6, 17.8, BONE, { ts: [0.9, 0.82], side: IR_DK }));
  m.push(...slab([[-36, 65], [36, 65], [35, 67.6], [-35, 67.6]], 17.8, 18.4, RU, {}));
  m.push(...sbox(-15, 70, 15, 80, 17.2, 18.2, AM_LT));
  for (const x of [-12, -7, -2, 3, 8, 13]) m.push(...sbox(x - 0.9, 69.5, x + 0.9, 80.5, 18.2, 19.2, IR_DK));
  for (const [lx, ly] of LAMPS) {
    m.push(...disc(lx, ly - 2, 4.4, 14, 19.6, IR_DK, { ts: 0.86 }, 12));
    m.push(...disc(lx, ly - 2, 2.6, 19.6, 20.0, AM_LT, {}, 10));
  }

  // ── D. Turret barbettes (overhanging the waist) and the pale armoured furnace dome collar (core sits in its mouth)
  for (const id of TURRET_IDS) {
    const [sx, sy] = SOCKETS.turrets[id];
    m.push(...disc(sx, sy, 14, 12, BARBETTE_Z, IR, { ts: 0.95, side: IR_DK }, 24));
    m.push(...disc(sx, sy, 14.2, BARBETTE_Z - 1.6, BARBETTE_Z - 0.2, BONE_DK, { ts: 1 }, 24));
    m.push(...disc(sx, sy, 11.5, BARBETTE_Z, BARBETTE_Z + 0.4, IR_DK, {}, 20));
  }
  m.push(...slab(ngon(0, 0, 26, 25, 16, Math.PI / 16), Z, FURNACE_Z - 2, IR_DK, { ts: [0.94, 0.94], side: IR_DK }));
  m.push(...slab(ngon(0, 0, 25, 24, 16, Math.PI / 16), FURNACE_Z - 2, FURNACE_Z, BONE, { ts: [0.93, 0.93], side: BONE_DK }));
  m.push(...slab(ngon(0, 0, 21, 20, 20, Math.PI / 20), FURNACE_Z - 0.4, FURNACE_Z + 0.2, AM, { ts: 1 }));
  m.push(...slab(ngon(0, 0, 19, 18, 20, Math.PI / 20), FURNACE_Z - 4, FURNACE_Z + 0.3, IR_DK, { ts: 1 }));
  for (const [vx, vy] of VENTS) m.push(...sbox(vx - 1.6, vy - 4, vx + 1.6, vy + 4, FURNACE_Z - 0.2, FURNACE_Z + 0.5, AM_LT));

  // ── E. The smelter (north): dark iron lower block topped by a bold pale bone-cream armoured deckhouse roof
  m.push(...slab(smelterOutline(), Z, Z + 9, IR, { ts: [0.97, 0.95], side: IR_DK }));
  const smelterRoof: P2[] = [[-51, -72], [32, -72], [50, -64], [53, -43], [46, -36], [-48, -36], [-55, -42], [-55, -64]];
  m.push(...slab(smelterRoof, Z + 9, Z + 12.2, BONE, { ts: [0.95, 0.94], side: BONE_DK }));
  m.push(...sbox(-28, -68, -17, -40, Z + 12.2, Z + 14.2, BONE_LT, { ts: [0.92, 0.85], side: BONE_DK })); // raised pale port cupola
  m.push(...sbox(-14, -44, 15, -39, Z + 12.2, Z + 13.4, IR_DK)); // dark roof vent channel between stacks and core
  m.push(...sbox(18, -56, 30, -40, Z + 12.2, Z + 15.2, IR, { ts: [0.9, 0.9], side: IR_DK })); // asymmetric starboard vent hood
  m.push(...sbox(20, -54, 28, -42, Z + 15.2, Z + 16.0, BONE_LT, { ts: [0.9, 0.9] }));
  for (let x = -52; x <= 50; x += 8) if (Math.abs(x + 2) > 12) m.push(...sbox(x, -35.2, x + 4.4, -34, Z + 2, Z + 8.5, AM_LT)); // glowing louvres
  for (const [cx, cy, r] of CRUCIBLES) {
    m.push(...disc(cx, cy + 2, r + 3.2, Z + 12, Z + 14, IR_DK, {}, 20));
    m.push(...disc(cx, cy, r + 2, Z + 14, Z + 24, IR, { ts: 0.94, side: IR_DK }, 22));
    m.push(...disc(cx, cy, r + 2.2, Z + 21.5, Z + 23.6, BONE, {}, 22)); // pale rim collar around the molten crucible
    m.push(...disc(cx, cy, r - 0.5, Z + 23.8, Z + 24.3, AM, {}, 20));
    m.push(...disc(cx - 1.2, cy - 1.2, r * 0.55, Z + 24.3, Z + 24.6, AM_HOT, {}, 14));
  }
  for (const [sx, sy, r] of STACKS) {
    const top = r > 7 ? 58 : 50;
    m.push(...oval(sx, sy + (top - 32) * O, r + 3, r + 3, Z + 12, 34, IR_DK, { ts: 0.92 }, 18));
    m.push(...oval(sx, sy, r, r, 32, top, IR, { ts: 0.98 }, 18));
    for (const zb of [top - 18, top - 9]) m.push(...oval(sx, sy + (top - zb) * O, r + 0.8, r + 0.8, zb - 2, zb, RU, {}, 18));
    m.push(...oval(sx, sy, r + 2, r + 2, top - 3, top, BONE, { ts: 0.9 }, 18)); // pale steel/bone stack crown lip
    m.push(...oval(sx, sy, r - 1.6, r - 1.6, top, top + 0.3, IR_DK, {}, 14));
  }

  // ── F. Slag chutes: sloping troughs out over the flanks (asymmetric: left forward from the furnace, right aft from
  //       the right crucible), molten slag running in them
  //  (dark iron troughs; the slag channel runs orange and goes white-hot at the lip)
  m.push(...slab([[-44, 6], [-74, 18], [-76, 28], [-46, 16]], 12, 19, IR_DK, { ts: [0.98, 0.7], side: IR_DK }));
  m.push(...slab([[-44.6, 9], [-74.4, 21], [-75.4, 25.4], [-45.6, 13.4]], 19, 19.4, AM_DK, {}));
  m.push(...slab([[-68, 18.6], [-74.4, 21], [-75.4, 25.4], [-69, 23]], 19.4, 19.6, AM_LT, {}));
  m.push(...slab([[48, -62], [82, -42], [78, -32], [46, -52]], 18, 26, IR_DK, { ts: [0.98, 0.7], side: IR_DK }));
  m.push(...slab([[47.6, -59], [81, -39.6], [79, -34.6], [46.6, -55]], 26, 26.4, AM_DK, {}));
  m.push(...slab([[74, -44.3], [81, -39.6], [79, -34.6], [73, -39.4]], 26.4, 26.6, AM_LT, {}));
  m.push(...sbox(-70, 22, -66, 26, 0, 14, IR_DK));
  m.push(...sbox(68, -40, 72, -36, 0, 20, IR_DK));
  return m;
}

/** Study B (rejected): a squat foundry crawler-fortress — a broad iron block on four corner trucks, a central furnace
 *  dome, a rank of four small stacks at the rear and two ladles slung at the waist. */
function hullMeshB(): Mesh {
  const m: Mesh = [];
  const Z = DECK_Z;
  for (const [x, y] of [[-70, -56], [70, -56], [-70, 52], [70, 52]] as const) m.push(...sbox(x - 12, y - 18, x + 12, y + 18, 0, 12, IR_DK, { ts: 0.94 }));
  m.push(...slab([[-80, -66], [80, -66], [86, -54], [86, 56], [76, 66], [-76, 66], [-86, 56], [-86, -54]], 8, Z, IR, { ts: 0.97, side: IR_DK }));
  m.push(...slab([[-60, -50], [60, -50], [60, 44], [-60, 44]], Z, Z + 6, RU_DK, { ts: 0.94 }));
  m.push(...slab(ngon(0, 0, 25, 23, 8, Math.PI / 8), Z + 6, FURNACE_Z + 6, IR_LT, { ts: 0.9, side: IR_DK }));
  for (const id of TURRET_IDS) { const [sx, sy] = SOCKETS.turrets[id]; m.push(...disc(sx, sy, 14, Z + 6, BARBETTE_Z + 6, RU, { ts: 0.94 }, 24)); }
  for (let i = 0; i < 4; i++) m.push(...oval(-36 + i * 24, -58, 6, 6, Z + 6, 50, IR, { ts: 0.96 }, 14));
  for (const s of [-1, 1]) {
    m.push(...disc(s * 98, 0, 12, 10, 26, IR, { ts: 0.94 }, 20));
    m.push(...disc(s * 98, 0, 10, 25.8, 26.2, AM, {}, 20));
  }
  return m;
}

/** Rivet rows and brass plates (decals), plus the slag-glow lip on each chute mouth. */
export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v === 'B') return d;
  // rivet lines along the flank plates (lit dots on the dark plate)
  for (const s of [-1, 1]) for (let y = -26; y <= 26; y += 6) d.push({ at: at(s * 44, y, DECK_Z + 1.6), on: 'rust', px: [[0, 0, 'rust', 3]] });
  // brass builder's plate on the smokebox door and a rust warning band across the ram
  d.push(line(-5, 64, 5, 64, 35, 'brass_bronze', 3));
  d.push(line(-20, 70, 20, 70, 17, 'rust', 3));
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 196, h: 190, ax: 98, ay: 92,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 260, contrast: 'punchy', maxColours: 30,
  noCrease: ['core_amber'],
};

/** Mesh subset above `z` (the tall works: stacks, crucibles, the smelter) — its silhouette is the long ground shadow. */
export const tallMesh = (mesh: Mesh, z: number): Mesh => mesh.filter((t) => Math.max(t.p[0][2], t.p[1][2], t.p[2][2]) > z);

/** Re-export for parts (keeps the material list in one place). */
export { AM, AM_HOT, BR, BR_DK, IR, IR_DK, IR_LT, RU, RU_DK, RU_LT, ST };
