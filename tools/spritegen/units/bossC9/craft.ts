// Classic Stage 9 boss `boss_c9_hovercraft_trio`, v0.8 b9 rebuild: THREE heavy arctic assault hovercraft of one family,
// bow up-screen (they glide north over the scrolling glacier; their snow plume trails toward the player).
// Track L geometry with oblique lift `O`: every roof is placed by its SCREEN position so sim sockets land exactly.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c9HovercraftTrio.ts):
//   command craft: core (0,6) r16 · deck guns (±22,-30) · contact box ±42 × ±52
//   escorts: live parts at (±72,14) r22 (each escort sprite is centred on its own part)
// Levels (z): skirt 0-6 · bright rim 8 · deck 12 (escort 10) · barbettes 15 · core collar 16 · fan shroud lips 22 (18).
// Masses (few and big): dark rubber skirt ring → bright steel rim → dark navy deck → signal-colour bow chevron and
// flank bands → two big steel-lipped fan shrouds at the stern. Detail is restrained (racks, a cab, the gun barbettes).

import type { Mesh, P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import {
  GL, HULL, HULL_DK, HULL_LT, O, RIM, RIM_HI, RUB, RUB_LT, STL, STL_DK, YEL, lift, loft, ring, sbox, se, sig, slab, strip,
  type Signal,
} from './lib.ts';

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 6],
  guns: [[-22, -30], [22, -30]],
  escorts: [[-72, 14], [72, 14]],
} as const;

/** Craft geometry (screen px from each craft's own origin), shared by the runtime rig through the tests. */
export const CMD = { rx: 46, ry: 58, cy: 3, deckZ: 12, fans: [[-20, 42], [20, 42]] as const, fanR: 14 } as const;
export const ESC = { rx: 31, ry: 42, cy: 2, deckZ: 10, fans: [[-12, 27], [12, 27]] as const, fanR: 9.5, turret: [0, -17] as const } as const;

export type Variant = 'A' | 'B';

interface Body { rx: number; ry: number; cy: number; deckZ: number; n: number }

/** Skirt (dark rubber loft bulging out to the ground), bright steel bumper rim, sloped navy deck. */
function body(b: Body): Mesh {
  const m: Mesh = [];
  const { rx, ry, cy, deckZ: Z, n } = b;
  const skirtZ = Z * 0.5;
  // rubber skirt: bulges from the hull edge down to a wider ground line (dark, lit only on its upper-left shoulder)
  m.push(...loft(se(0, cy + 1, rx, ry, n), lift(se(0, cy - 1, rx - 3, ry - 3, n), skirtZ), 0, skirtZ, RUB));
  // bright bumper rim (the light ring that separates the craft from both the dark skirt and the deck)
  m.push(...slab(se(0, cy - 1.5, rx - 2.5, ry - 2.5, n), skirtZ - 0.5, Z - 3.5, RIM, { ts: 0.985 }));
  // armoured deck: chamfered navy slab; its sloped south-east flank sits in shade, north-west catches the light
  m.push(...slab(se(0, cy - 3, rx - 6, ry - 6, n), Z - 3.5, Z, HULL_DK, { ts: [0.94, 0.95], side: HULL_DK }));
  return m;
}

/** Raised armour plate (clockwise quad, screen px): navy top with bright lit bevels on its north and west edges. */
function plate(q: readonly P2[], z: number, h: number, m: Mesh): void {
  m.push(...slab(q, z, z + h, HULL, { ts: 0.97, side: HULL_DK }));
  const [a, b, , d] = q as [P2, P2, P2, P2];
  m.push(...strip(a[0], a[1] + 0.5, b[0], b[1] + 0.5, 0.5, z + h, z + h + 0.15, RIM)); // north bevel
  m.push(...strip(a[0] + 0.5, a[1], d[0] + 0.5, d[1], 0.5, z + h, z + h + 0.15, RIM)); // west bevel
}

/** Fan shroud: tall steel-lipped duct with a dark throat (the overlay spins the blades inside it). */
function shroud(cx: number, cy: number, r: number, z0: number, z1: number): Mesh {
  const m: Mesh = [];
  m.push(...slab(se(cx, cy, r - 1.5, r - 1.5, 2, 20), z0, z0 + 1, RUB)); // dark throat floor
  m.push(...ring(cx, cy, r - 2.6, r, z0, z1, RIM, 24, STL_DK));
  m.push(...ring(cx, cy, r - 2.6, r - 1.6, z1, z1 + 0.6, RIM_HI, 24)); // lit lip
  return m;
}

/** Missile rack: a sloped box with tube mouths in rows (signal-coloured warhead caps). */
function rack(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, s: Signal, cols: number, rows: number): Mesh {
  const m: Mesh = [];
  m.push(...sbox(x0, y0, x1, y1, z0, z1, HULL_LT, { ts: [0.92, 0.94], side: HULL_DK }));
  const w = (x1 - x0) / cols, h = (y1 - y0) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const cx = x0 + w * (i + 0.5), cy = y0 + h * (j + 0.5);
    m.push(...sbox(cx - w * 0.3, cy - h * 0.3, cx + w * 0.3, cy + h * 0.3, z1, z1 + 0.8, sig(s, j === 0 ? 1 : 0)));
  }
  return m;
}

/** The command hovercraft (core + twin deck guns). Variant B is the rejected single-fan wedge study. */
export function commandMesh(s: Signal = 'red', v: Variant = 'A'): Mesh {
  const m: Mesh = [];
  const Z = CMD.deckZ;
  if (v === 'B') {
    m.push(...body({ rx: 40, ry: 60, cy: 2, deckZ: Z, n: 4.2 }));
    m.push(...strip(-30, -40, 30, -40, 2.4, Z, Z + 0.6, sig(s, 1)));
    for (const [x, y] of SOCKETS.guns) m.push(...slab(se(x, y, 9, 9, 2, 18), Z, Z + 3, HULL_LT, { side: HULL_DK }));
    m.push(...ring(0, 6, 15, 19, Z, Z + 4, STL, 22, STL_DK));
    m.push(...shroud(0, 42, 20, Z, Z + 12));
    for (const sx of [-1, 1]) m.push(...rack(sx * 34 - 4, -14, sx * 34 + 4, 18, Z, Z + 4, s, 1, 4));
    return m;
  }
  m.push(...body({ rx: CMD.rx, ry: CMD.ry, cy: CMD.cy, deckZ: Z, n: 2.7 }));
  // bow: signal chevron plate and a yellow hazard bumper over the skirt
  m.push(...slab([[-27, -40], [0, -52], [27, -40], [27, -34], [0, -45], [-27, -34]], Z, Z + 0.7, sig(s, 1)));
  m.push(...slab([[-12, -56], [12, -56], [14, -53], [-14, -53]], Z - 3, Z - 1.5, YEL));
  // flank signal bands sweeping aft along both sides (the colour that names this craft at a glance)
  for (const sx of [-1, 1]) {
    m.push(...slab([[sx * 34, -18], [sx * 38, -14], [sx * 38, 30], [sx * 33, 36], [sx * 30, 33], [sx * 31, -14]].map(([x, y]) => [x, y] as P2), Z - 0.2, Z + 0.6, sig(s)));
  }
  // raised armour plates: a bow glacis between the guns and two quarter plates (big lit bevels, few seams)
  plate([[-14, -26], [14, -26], [16, -16], [-16, -16]], Z, 2.4, m);
  for (const sx of [-1, 1]) plate(sx < 0 ? [[-31, 2], [-22, 0], [-22, 30], [-29, 26]] : [[22, 0], [31, 2], [29, 26], [22, 30]], Z, 2.4, m);
  // twin gun barbettes on the bow deck (the sim guns sit on them)
  for (const [x, y] of SOCKETS.guns) {
    m.push(...slab(se(x, y, 10, 10, 2, 20), Z, Z + 3, HULL_LT, { side: HULL_DK }));
    m.push(...ring(x, y, 8.5, 10, Z + 3, Z + 3.5, RIM, 20));
  }
  // wheelhouse between the guns: glazed north face, lit roof
  m.push(...sbox(-7, -46, 7, -32, Z, Z + 6, HULL_LT, { ts: [0.86, 0.9], side: HULL_DK }));
  m.push(...sbox(-5.5, -47.5, 5.5, -45.5, Z + 3, Z + 5.4, GL));
  // missile racks on the flanks, ahead of the bands
  for (const sx of [-1, 1]) m.push(...rack(sx * 28 - 4.5, -24, sx * 28 + 4.5, -4, Z, Z + 4.5, s, 2, 3));
  // core collar: a big bright ring the armoured core sits in
  m.push(...ring(SOCKETS.core[0], SOCKETS.core[1], 15.5, 20, Z, Z + 4, STL, 24, STL_DK));
  // engine deck between the fans and a red stern band
  m.push(...sbox(-6, 24, 6, 52, Z, Z + 2.5, HULL_LT, { side: HULL_DK }));
  m.push(...strip(-30, 55, 30, 55, 1.2, Z - 1, Z - 0.4, sig(s, -1)));
  // fan pylons and shrouds
  for (const [x, y] of CMD.fans) {
    m.push(...strip(x, y - 15, x * 0.4, y - 22, 1.6, Z, Z + 6, HULL_DK));
    m.push(...shroud(x, y, CMD.fanR, Z, Z + 10));
  }
  return m;
}
export const CMD_SPEC: RenderSpec = {
  w: 112, h: 146, ax: 56, ay: 76, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 160, contrast: 'punchy', maxColours: 32,
  noCrease: ['glass', 'marking_yellow'],
};

/** An escort hovercraft (no sim sub-parts: one hit circle r22 at its origin; the turret is render-only). */
export function escortMesh(s: Signal, v: Variant = 'A'): Mesh {
  const m: Mesh = [];
  const Z = ESC.deckZ;
  if (v === 'B') {
    m.push(...body({ rx: 27, ry: 44, cy: 2, deckZ: Z, n: 4.2 }));
    m.push(...strip(-18, -30, 18, -30, 2, Z, Z + 0.6, sig(s, 1)));
    m.push(...slab(se(0, -17, 8, 8, 2, 18), Z, Z + 2.5, HULL_LT, { side: HULL_DK }));
    for (const sx of [-1, 1]) m.push(...rack(sx * 20 - 3, -12, sx * 20 + 3, 12, Z, Z + 3.5, s, 1, 4));
    m.push(...shroud(0, 26, 14, Z, Z + 9));
    return m;
  }
  m.push(...body({ rx: ESC.rx, ry: ESC.ry, cy: ESC.cy, deckZ: Z, n: 2.7 }));
  m.push(...slab([[-18, -27], [0, -37], [18, -27], [18, -22], [0, -31], [-18, -22]], Z, Z + 0.7, sig(s, 1)));
  m.push(...slab([[-8, -40], [8, -40], [10, -38], [-10, -38]], Z - 3, Z - 1.5, YEL));
  for (const sx of [-1, 1]) {
    m.push(...slab([[sx * 23, -10], [sx * 25.5, -7], [sx * 25.5, 18], [sx * 22, 23], [sx * 20, 21], [sx * 20.5, -7]].map(([x, y]) => [x, y] as P2), Z - 0.2, Z + 0.6, sig(s)));
  }
  for (const sx of [-1, 1]) plate(sx < 0 ? [[-19, 10], [-9, 10], [-8, 20], [-18, 20]] : [[9, 10], [19, 10], [18, 20], [8, 20]], Z, 2, m);
  // turret barbette (render-only turret), glazed cab, racks
  m.push(...slab(se(ESC.turret[0], ESC.turret[1], 8, 8, 2, 18), Z, Z + 2.5, HULL_LT, { side: HULL_DK }));
  m.push(...ring(ESC.turret[0], ESC.turret[1], 6.6, 8, Z + 2.5, Z + 3, RIM, 18));
  m.push(...sbox(-5, -4, 5, 9, Z, Z + 4, HULL_LT, { ts: [0.86, 0.88], side: HULL_DK }));
  m.push(...sbox(-3.8, -5.2, 3.8, -3.6, Z + 2, Z + 3.6, GL));
  for (const sx of [-1, 1]) m.push(...rack(sx * 15 - 3, -12, sx * 15 + 3, 5, Z, Z + 3.5, s, 1, 3));
  m.push(...sbox(-3.5, 14, 3.5, 35, Z, Z + 2, HULL_LT, { side: HULL_DK }));
  m.push(...strip(-20, 39.5, 20, 39.5, 1, Z - 1, Z - 0.4, sig(s, -1)));
  for (const [x, y] of ESC.fans) {
    m.push(...strip(x, y - 10, x * 0.4, y - 15, 1.2, Z, Z + 4, HULL_DK));
    m.push(...shroud(x, y, ESC.fanR, Z, Z + 8));
  }
  return m;
}
export const ESC_SPEC: RenderSpec = {
  w: 76, h: 100, ax: 38, ay: 50, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 120, contrast: 'punchy', maxColours: 32,
  noCrease: ['glass', 'marking_yellow'],
};
/** Square frame for the spin-out rotations (the escort turned about its origin). */
export const ESC_ROT_SPEC: RenderSpec = { ...ESC_SPEC, w: 104, h: 104, ax: 52, ay: 52 };

export { RUB_LT };
