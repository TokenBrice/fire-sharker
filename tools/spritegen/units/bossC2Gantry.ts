// Classic Stage 2 Boss: `boss_c2_gantry` — Harbor Hollow-Arch Gantry-Crawler Fortress, Track L.
// Rebuilt at 1 art px = 1 logical px through tools/spritegen at the EXACT legacy footprint and socket layout:
//   Hull 160x144 (anchor 80,72), true hollow central archway + open outer caterpillar tread slots
//   Core (0,-16) 30x28 + sliding shutters 13x24
//   Shoulder turrets (-52,-30) & (+52,-30) 24x24, 9-frame +-90 deg direction sets (d00=west, d04=south, d08=east)
//   Lower-leg rail-bunker pods (-52,+42) & (+52,+42) 22x28
//   Animated caterpillar treads (-70,+34) & (+70,+34) 14x66 (2 frames)
//   Battle scars (-40,-16) & (+40,-16) 46x82 (3 progressive tiers)
//   Forward crimson missile-crawler (0,+72) 38x36
//   Wrecked turret sockets 20x20 (2 variants)
//   Split blackened defeat hulk 92x86
// Colour caps: <= 24 colours on hull; <= 16 colours on every sub-part.

import { box, lathe, ngon, prism, rotZ, type Mesh, type P2, type V3 } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const OLIVE = { mat: 'gantry_olive' };
const OLIVE_LT = { mat: 'gantry_olive', bias: 1 };
const OLIVE_DK = { mat: 'gantry_olive', bias: -1 };
const STEEL = { mat: 'steel' };
const STEEL_LT = { mat: 'steel', bias: 1 };
const DARK = { mat: 'dark_metal' };
const DARK_DK = { mat: 'dark_metal', bias: -1 };
const YEL = { mat: 'marking_yellow', bias: 1 };
const CREAM = { mat: 'canvas_cream', bias: 2 };
const AMBER = { mat: 'core_amber' };
const AMBER_HOT = { mat: 'core_amber', bias: 1 };
const RED = { mat: 'livery_red' };
const RED_LT = { mat: 'livery_red', bias: 1 };

function mirrorX(pts: readonly P2[]): P2[] {
  return pts.map(([x, y]) => [-x, y] as P2).reverse();
}

/** Heavy horizontal rear piston drum (axis along X) with riveted steel collars and glowing amber exhaust end-cap. */
function pistonDrum(x0: number, x1: number, cy: number, cz: number, r: number, capOnLeft: boolean): Mesh {
  const m: Mesh = [];
  const segs = 12;
  const ring = (x: number, rad: number, k: number): { p: V3; n: V3 } => {
    const a = (Math.PI * k) / segs;
    const c = Math.cos(a), s = Math.sin(a);
    return { p: [x, cy + c * rad, cz + s * rad], n: [0, c, s] };
  };
  const cyl = (xa: number, xb: number, rad: number, mat: { mat: string; bias?: number }): void => {
    for (let k = 0; k < segs; k++) {
      const a = ring(xa, rad, k), b = ring(xa, rad, k + 1), c = ring(xb, rad, k + 1), d = ring(xb, rad, k);
      m.push({ p: [a.p, b.p, c.p], n: [a.n, b.n, c.n], mat: mat.mat, bias: mat.bias ?? 0 });
      m.push({ p: [a.p, c.p, d.p], n: [a.n, c.n, d.n], mat: mat.mat, bias: mat.bias ?? 0 });
    }
  };
  cyl(x0, x1, r, DARK);
  const len = x1 - x0;
  for (let t = 0.25; t < 0.85; t += 0.25) {
    const sx = x0 + len * t;
    cyl(sx - 0.8, sx + 0.8, r + 0.35, { ...DARK, bias: 1 });
  }
  const collars = [x0 + 1, (x0 + x1) * 0.5 - 2, x1 - 5];
  for (const cx of collars) cyl(cx, cx + 4, r + 1.4, STEEL);
  const ex0 = capOnLeft ? x0 - 3.2 : x1;
  const ex1 = capOnLeft ? x0 : x1 + 3.2;
  cyl(ex0, ex1, r * 0.92, AMBER);
  cyl(capOnLeft ? ex0 - 0.8 : ex1 - 0.8, capOnLeft ? ex0 + 0.8 : ex1 + 0.8, r * 0.62, AMBER_HOT);
  return m;
}

/** Diagonal steel lattice truss girder beam spanning [x0..x1], [y0..y1], elevated at [z0..z1]. */
function latticeGirder(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, bays: number): Mesh {
  const m: Mesh = [];
  // Deep shadowed recess under the elevated gantry truss
  m.push(...box(x0, y0, x1, y1, z0 - 3.0, z0, DARK_DK));
  // Heavy raised steel flange chords
  m.push(...box(x0, y0, x1, y0 + 2.0, z0, z1, STEEL_LT));
  m.push(...box(x0, y1 - 2.0, x1, y1, z0, z1, STEEL_LT));
  const bw = (x1 - x0) / bays;
  for (let i = 0; i <= bays; i++) {
    const px = x0 + i * bw;
    m.push(...box(px - 0.9, y0 + 1.5, px + 0.9, y1 - 1.5, z0, z1 - 0.4, STEEL));
    if (i < bays) {
      const nx = px + bw;
      const diagA: P2[] = [[px + 0.8, y0 + 2.0], [px + 2.5, y0 + 2.0], [nx - 0.8, y1 - 2.0], [nx - 2.5, y1 - 2.0]];
      const diagB: P2[] = [[nx - 2.5, y0 + 2.0], [nx - 0.8, y0 + 2.0], [px + 2.5, y1 - 2.0], [px + 0.8, y1 - 2.0]];
      m.push(...prism(diagA, z0, z1 - 0.7, STEEL));
      m.push(...prism(diagB, z0, z1 - 1.2, { ...STEEL, bias: -1 }));
    }
  }
  return m;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Main Gantry Hull (160x144 logical, anchor 80,72)
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2HullMesh(): Mesh {
  const m: Mesh = [];

  // ── A. Twin walking leg pylons (with real open outer tread slots x=+-66..+-75, y=+3..+66) ──
  for (const side of [-1, 1] as const) {
    const S = (x: number) => side * x;
    const poly = (pts: readonly P2[]): P2[] => (side < 0 ? [...pts] : mirrorX(pts));

    // Upper leg base slab (z = 0..5.5)
    const upperLeg: P2[] = [
      [-78, -51], [-72, -59], [-30, -59], [-26, -55], [-26, 3], [-78, 3],
    ];
    m.push(...prism(poly(upperLeg), 0, 5.5, { ...OLIVE, topScale: [0.97, 0.98] }));

    // Lower inner leg pier inboard of tread slot (z = 0..5.5)
    const lowerInner: P2[] = [
      [-65, 3], [-26, 3], [-26, 63], [-31, 69.5], [-65, 69.5],
    ];
    m.push(...prism(poly(lowerInner), 0, 5.5, { ...OLIVE, topScale: [0.97, 0.98] }));

    // Outer tread-guard armored frame & bolted steel bumper
    m.push(...box(Math.min(S(78.5), S(74.5)), 2.5, Math.max(S(78.5), S(74.5)), 66.5, 0, 6.8, STEEL));
    const toe: P2[] = [[-78, 65.5], [-64, 65.5], [-64, 69.5], [-72, 69.5]];
    m.push(...prism(poly(toe), 0, 6.8, STEEL));
    m.push(...box(Math.min(S(78.5), S(64)), 0.5, Math.max(S(78.5), S(64)), 3.5, 0, 7.0, STEEL));

    // Towering longitudinal crane gantry rail beam along each leg inner edge (z = 5.5..12.2 -> casts shadow!)
    m.push(...box(Math.min(S(31.5), S(27.5)), -55, Math.max(S(31.5), S(27.5)), 65, 5.5, 11.8, STEEL));
    for (let ry = -48; ry <= 58; ry += 12) {
      m.push(...box(Math.min(S(32.5), S(26.5)), ry - 1.1, Math.max(S(32.5), S(26.5)), ry + 1.1, 11.2, 12.6, STEEL_LT));
    }

    // ── Mid-Leg Harbor Gantry Machinery Deck (y = -5..+25, replaces flat rectangle!) ──
    // Stepped armored bulkhead housing + recessed ventilation grate + crane cable winch drum
    m.push(...box(Math.min(S(63), S(33)), -5, Math.max(S(63), S(33)), 25, 5.5, 7.2, OLIVE_DK));
    // Upper armored service deck plate with beveled step
    m.push(...box(Math.min(S(61), S(35)), -3, Math.max(S(61), S(35)), 9, 7.2, 9.6, { ...OLIVE_LT, topScale: [0.92, 0.88] }));
    // Dark recessed ventilation louvres inside the upper mid-leg deck
    m.push(...box(Math.min(S(58), S(38)), -1, Math.max(S(58), S(38)), 7, 8.8, 9.8, DARK_DK));
    for (const ly of [0.5, 3.2, 5.8]) {
      m.push(...box(Math.min(S(57), S(39)), ly, Math.max(S(57), S(39)), ly + 1.2, 9.7, 10.6, STEEL));
    }
    // Lower mid-leg hydraulic winch drum & steel pipe manifold (y = +11..+23)
    m.push(...box(Math.min(S(61), S(35)), 11.5, Math.max(S(61), S(35)), 23.5, 7.2, 9.0, { ...OLIVE, topScale: [0.94, 0.92] }));
    // Cylindrical steel winch spool + riveted end flanges + dark cable groove
    m.push(...box(Math.min(S(57), S(39)), 13.6, Math.max(S(57), S(39)), 21.4, 9.0, 12.2, { ...STEEL, topScale: [0.9, 0.84] }));
    m.push(...box(Math.min(S(52), S(44)), 15.0, Math.max(S(52), S(44)), 20.0, 11.8, 12.6, DARK));
    // Twin hydraulic feed pipes linking winch to lower rail-pod bay
    m.push(...box(Math.min(S(43), S(41)), 21.0, Math.max(S(43), S(41)), 27.5, 6.2, 8.2, STEEL_LT));
    m.push(...box(Math.min(S(55), S(53)), 21.0, Math.max(S(55), S(53)), 27.5, 6.2, 8.2, STEEL_LT));
    // Flank yellow safety stencil strip on mid-leg deck edge
    m.push(...box(Math.min(S(62.5), S(60.5)), 12.0, Math.max(S(62.5), S(60.5)), 23.0, 7.2, 8.6, YEL));
    // Heavy harbor mooring bollard lugs near outer lower leg corner
    m.push(...prism(ngon(S(71), -4, 2.2, 2.2, 8), 5.5, 8.8, STEEL_LT));

    // Recessed rail-bunker pod bay at y = +27..+57 (for tread_l/r at (+-52, +42))
    m.push(...box(Math.min(S(63), S(32)), 27, Math.max(S(63), S(32)), 57, 2.8, 5.8, DARK));
    m.push(...box(Math.min(S(62), S(59.2)), 27, Math.max(S(62), S(59.2)), 57, 5.6, 8.8, STEEL_LT));
    m.push(...box(Math.min(S(36.2), S(33.5)), 27, Math.max(S(36.2), S(33.5)), 57, 5.6, 8.8, STEEL_LT));
    for (let sy = 31; sy <= 53; sy += 6) {
      m.push(...box(Math.min(S(58), S(37)), sy - 0.8, Math.max(S(58), S(37)), sy + 0.8, 5.6, 6.5, OLIVE_DK));
    }
  }

  // ── B. Central Spanning Bridge Deck above the Hollow Arch (x = -30..+30, y = -59..+14) ──
  m.push(...box(-28, -59, 28, 13, 3.5, 7.8, OLIVE));
  for (const side of [-1, 1] as const) {
    const haunch: P2[] =
      side < 0
        ? [[-27, 12], [-10, 12], [-17, 17], [-22, 24], [-25, 34], [-27, 34]]
        : [[27, 12], [27, 34], [25, 34], [22, 24], [17, 17], [10, 12]];
    m.push(...prism(haunch, 2.5, 8.2, { ...OLIVE, topScale: 0.92 }));
    // Riveted steel arch-rib flange reinforcing the curved haunch inner edge
    const rib: P2[] =
      side < 0
        ? [[-12, 12.5], [-9, 12.5], [-16, 17.5], [-21.5, 24.5], [-24.5, 33.5], [-26.2, 33.5], [-23.5, 23.5], [-18, 16.5]]
        : [[9, 12.5], [12, 12.5], [18, 16.5], [23.5, 23.5], [26.2, 33.5], [24.5, 33.5], [21.5, 24.5], [16, 17.5]];
    m.push(...prism(rib, 5.0, 9.4, STEEL));
  }

  // Upper louvered central heat-sink radiator deck (y = -58..-34)
  m.push(...box(-25, -58, 25, -33, 7.8, 11.2, { ...STEEL, topScale: [0.96, 0.94] }));
  m.push(...box(-22, -55, 22, -36, 9.2, 11.3, DARK_DK));
  for (let ly = -54; ly <= -38; ly += 3.5) {
    m.push(...box(-21, ly, 21, ly + 1.4, 11.2, 12.6, OLIVE_LT));
  }
  m.push(...box(-1.6, -56, 1.6, -35, 11.2, 13.8, STEEL_LT));

  // Recessed armored Core Furnace Bay housing (centered at (0, -16), hosts 30x28 core sprite)
  m.push(...box(-19, -32, 19, 0, 7.8, 12.4, { ...STEEL, topScale: [0.95, 0.95] }));
  m.push(...box(-15.5, -29.5, 15.5, -2.5, 8.0, 12.5, DARK_DK));
  // Twin vertical armored coolant conduits flanking the core furnace
  for (const cx of [-23, 23]) {
    m.push(...lathe([[-31, 2.2], [0, 2.2]], 10, { ...DARK, cx, cz: 9.8, rz: 0.85, halfTop: true }));
    for (let cy = -28; cy <= -4; cy += 8) {
      m.push(...box(cx - 2.4, cy - 0.9, cx + 2.4, cy + 0.9, 10.8, 12.4, STEEL));
    }
  }

  // Towering Harbor Gantry-Crane Lattice Girder Bridge spanning above the arch (y = +0..+9.5, z = 10..19.5!)
  m.push(...latticeGirder(-30, 30, 0.0, 9.5, 10.0, 19.0, 5));
  // Overhead crane trolley carriage block perched on the lattice girder (left trolley + right hoist bumper)
  m.push(...box(-16, 1.0, -7, 8.4, 18.8, 21.8, { ...STEEL_LT, topScale: [0.9, 0.86] }));
  m.push(...box(-14.6, 2.2, -8.4, 7.2, 21.6, 22.4, YEL));
  m.push(...box(-14.6, 4.1, -8.4, 5.3, 22.2, 22.6, DARK));
  m.push(...box(11.5, 1.5, 17.5, 8.0, 18.8, 21.2, { ...STEEL, topScale: [0.88, 0.86] }));

  // Bold hazard yellow-and-black apron band along the arch brow (y = +9.5..+14) + deep overhang cornice
  m.push(...box(-26, 9.5, 26, 13.8, 7.8, 10.4, DARK_DK));
  m.push(...box(-22, 13.4, 22, 15.0, 4.0, 6.2, DARK_DK));
  for (let hx = -24; hx <= 20; hx += 6) {
    const stripe: P2[] = [[hx, 10.0], [hx + 3.2, 10.0], [hx + 1.6, 13.4], [hx - 1.6, 13.4]];
    m.push(...prism(stripe, 9.8, 10.8, YEL));
  }
  for (const lx of [-23, 23]) {
    m.push(...prism(ngon(lx, 15.0, 2.2, 2.2, 8), 7.8, 10.6, AMBER_HOT));
  }

  // ── C. Tall Asymmetric Raised Shoulder Turret Superstructures (z up to 19 -> bold cast shadows!) ──
  // Port (-52, -30): Tall Square Stepped Armored Bunker with corner gussets & recessed cooling vents
  m.push(...box(-73, -51, -31, -9, 5.5, 13.5, { ...STEEL, topScale: [0.92, 0.92] }));
  m.push(...box(-69, -47, -35, -13, 13.5, 18.2, { ...OLIVE_LT, topScale: [0.84, 0.84] }));
  for (const [bx, by] of [[-70, -48], [-34, -48], [-70, -12], [-34, -12]] as const) {
    m.push(...box(bx - 2.4, by - 2.4, bx + 2.4, by + 2.4, 13.5, 17.0, STEEL_LT));
  }
  // Recessed dark side ventilation slits & armor panel ridges on port bunker parapet
  m.push(...box(-62, -43, -57, -40.8, 17.8, 18.6, DARK));
  m.push(...box(-47, -43, -42, -40.8, 17.8, 18.6, DARK));
  m.push(...box(-62, -19.2, -57, -17, 17.8, 18.6, DARK));
  m.push(...box(-47, -19.2, -42, -17, 17.8, 18.6, DARK));
  m.push(...prism(ngon(-52, -30, 10.2, 10.2, 14), 17.8, 19.2, STEEL));
  m.push(...prism(ngon(-52, -30, 6.8, 6.8, 12), 18.8, 19.4, DARK_DK));

  // Starboard (+52, -30): Tall Circular Riveted Armored Barbette Well with 8 radial bolt lugs
  m.push(...box(31, -51, 73, -9, 5.5, 11.5, { ...OLIVE, topScale: [0.92, 0.92] }));
  m.push(...prism(ngon(52, -30, 18.8, 18.8, 16), 11.5, 17.6, { ...STEEL, topScale: 0.88 }));
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = 52 + Math.cos(a) * 16.5, ly = -30 + Math.sin(a) * 16.5;
    m.push(...box(lx - 1.3, ly - 1.3, lx + 1.3, ly + 1.3, 17.2, 18.8, STEEL_LT));
  }
  m.push(...prism(ngon(52, -30, 14.2, 14.2, 16), 17.2, 18.6, OLIVE_DK));
  m.push(...prism(ngon(52, -30, 7.5, 7.5, 12), 18.2, 18.8, DARK_DK));

  // ── D. Twin Massive Rear Piston-Drum Crane Winches protruding above top rim (tall z=12..21!) ──
  m.push(...pistonDrum(-70, -29, -62.5, 12.0, 8.2, true));
  m.push(...pistonDrum(29, 70, -62.5, 12.0, 8.2, false));

  // ── E. Lower-Leg Iconic Hazard Plates: Checkerboard (right leg) + Amber/Red Chevrons (left leg) ──
  m.push(...box(32, 57.5, 63, 68.2, 5.5, 6.8, STEEL));
  m.push(...box(33, 58.5, 62, 67.2, 6.4, 7.2, DARK_DK));
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 7; c++) {
      if (((r + c) & 1) === 0) {
        m.push(...box(34 + c * 4, 59.5 + r * 3.7, 37.6 + c * 4, 62.8 + r * 3.7, 7.0, 7.8, CREAM));
      }
    }
  }
  m.push(...box(-63, 57.5, -32, 68.2, 5.5, 6.8, STEEL));
  m.push(...box(-62, 58.5, -33, 67.2, 6.4, 7.2, DARK_DK));
  for (let cx = -60; cx <= -38; cx += 6) {
    const ch: P2[] = [[cx, 59.5], [cx + 3.2, 59.5], [cx + 1.6, 66.2], [cx - 1.6, 66.2]];
    m.push(...prism(ch, 7.0, 7.8, AMBER));
  }

  // ── F. Twin Protruding Forward Armored Rail-Prongs jutting into the hollow arch throat ──
  for (const side of [-1, 1] as const) {
    const prong: P2[] =
      side < 0
        ? [[-27, 30], [-18, 36], [-18, 60], [-22.5, 71.5], [-27, 71.5]]
        : [[27, 30], [27, 71.5], [22.5, 71.5], [18, 60], [18, 36]];
    m.push(...prism(prong, 2.0, 10.5, { ...STEEL, topScale: [0.85, 0.94] }));
    // Segmented armored rib bands across each prong
    m.push(...box(Math.min(side * 26.2, side * 18.8), 41, Math.max(side * 26.2, side * 18.8), 45, 9.8, 11.4, DARK));
    m.push(...box(Math.min(side * 26.2, side * 18.8), 57, Math.max(side * 26.2, side * 18.8), 63, 10.0, 11.6, OLIVE_LT));
  }

  // ── G. Glowing Amber-Orange Sensor/Laser Bridge Bar spanning the hollow arch throat (y = +53) ──
  m.push(...box(-19, 51.8, 19, 54.2, 6.5, 8.0, AMBER_HOT));
  for (const nx of [-18.5, 18.5]) {
    m.push(...prism(ngon(nx, 53.0, 2.8, 2.8, 8), 7.5, 10.6, AMBER));
  }

  return m;
}

export const BOSS_C2_HULL_SPEC: RenderSpec = {
  w: 160,
  h: 144,
  ax: 80,
  ay: 72,
  coverage: 7,
  edgeStep: 1.8,
  noCrease: ['marking_yellow', 'canvas_cream', 'core_amber'],
};

export function bossC2HullFrame(): { mesh: Mesh; decals: Decal[] } {
  const decals: Decal[] = [
    {
      at: [0, 53, 8.0],
      on: 'core_amber',
      px: [
        [-14, 0, 'core_amber', 4], [-12, 0, 'core_amber', 4], [-8, 0, 'core_amber', 4],
        [-4, 0, 'core_amber', 4], [0, 0, 'core_amber', 4], [4, 0, 'core_amber', 4],
        [8, 0, 'core_amber', 4], [12, 0, 'core_amber', 4], [14, 0, 'core_amber', 4],
      ],
    },
  ];
  return { mesh: bossC2HullMesh(), decals };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Shoulder Rotary Twin-Barrel Turrets (24x24, 9-frame +-90 deg direction sets)
//    Base mesh authored pointing SOUTH (+y); d00=west, d04=south, d08=east.
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2TurretMesh(mirror: boolean): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, -1.5, 7.8, 7.6, 12), 0, 2.4, { ...DARK, topScale: 0.9 }));
  const house: P2[] = [
    [-3.4, -8.2], [3.4, -8.2], [6.4, -5.0], [6.4, 0.0], [3.4, 2.8], [-3.4, 2.8], [-6.4, 0.0], [-6.4, -5.0],
  ];
  m.push(...prism(house, 2.2, 6.4, { ...OLIVE_LT, topScale: [0.78, 0.78], topShift: [0, -0.4] }));
  m.push(...box(-3.2, -6.2, 3.2, -0.8, 6.2, 7.6, { ...STEEL, topScale: 0.85 }));
  const cx = mirror ? -2.2 : 2.2;
  const sx = mirror ? 2.2 : -2.2;
  m.push(...prism(ngon(cx, -3.5, 1.8, 1.8, 8), 7.4, 9.0, STEEL_LT));
  m.push(...box(sx - 1.1, -2.5, sx + 1.1, -1.1, 7.4, 8.4, AMBER_HOT));
  m.push(...box(-4.8, 1.2, 4.8, 4.0, 3.2, 6.0, STEEL));
  for (const bx of [-2.4, 2.4]) {
    m.push(...lathe([[3.2, 1.2], [9.8, 1.2]], 10, { ...STEEL_LT, cx: bx, cz: 4.6 }));
    m.push(...lathe([[8.4, 1.7], [10.6, 1.7]], 10, { ...DARK, cx: bx, cz: 4.6 }));
  }
  return m;
}

export const BOSS_C2_TURRET_SPEC: RenderSpec = {
  w: 24,
  h: 24,
  ax: 12,
  ay: 12,
  coverage: 7,
  edgeStep: 1.4,
  noCrease: ['core_amber'],
};

/** 9-frame lower half-circle: d00 = west (-x), d04 = south (+y), d08 = east (+x). */
export function bossC2TurretFrame(mirror: boolean, k: number): Mesh {
  return rotZ(bossC2TurretMesh(mirror), ((4 - k) * Math.PI) / 8);
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Lower-Leg Armored Rail-Bunker Cannon Pods (22x28, beefy twin straight-down muzzles)
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2RailPodMesh(mirror: boolean): Mesh {
  const m: Mesh = [];
  // Heavy rail-runner clamps gripping the hull steel rails
  m.push(...box(-10.5, -11.5, -8.0, 8.0, 0.5, 4.8, STEEL));
  m.push(...box(8.0, -11.5, 10.5, 8.0, 0.5, 4.8, STEEL));
  // Beefy armored bunker sled body filling the rail bay cleanly
  const body: P2[] = [
    [-7.0, -12.6], [7.0, -12.6], [9.2, -9.4], [9.2, 5.8], [6.6, 8.6], [-6.6, 8.6], [-9.2, 5.8], [-9.2, -9.4],
  ];
  m.push(...prism(body, 1.0, 7.6, { ...OLIVE, topScale: [0.85, 0.87] }));
  // Raised armored louver hood
  m.push(...box(-5.6, -9.2, 5.6, 1.4, 7.4, 10.2, { ...STEEL, topScale: 0.88 }));
  for (const ly of [-7.4, -4.8, -2.2]) {
    m.push(...box(-4.0, ly, 4.0, ly + 1.1, 9.8, 10.8, DARK));
  }
  // Glowing amber thermal sensor slit
  m.push(...box(-2.8, 3.2, 2.8, 5.2, 7.4, 8.8, AMBER_HOT));
  // Outer hazard yellow stripe
  const hx = mirror ? 6.6 : -8.4;
  m.push(...box(hx, -8.5, hx + 1.8, 4.8, 6.4, 8.2, YEL));
  // Heavy twin cannon mantlet + twin straight-down mortar barrels
  m.push(...box(-6.0, 6.2, 6.0, 9.0, 3.0, 6.6, DARK));
  for (const bx of [-3.6, 3.6]) {
    m.push(...lathe([[7.8, 1.85], [12.8, 1.85]], 10, { ...STEEL_LT, cx: bx, cz: 4.4 }));
    m.push(...lathe([[11.6, 2.2], [13.4, 2.2]], 10, { ...DARK, cx: bx, cz: 4.4 }));
  }
  return m;
}

export const BOSS_C2_RAIL_POD_SPEC: RenderSpec = {
  w: 24,
  h: 28,
  ax: 12,
  ay: 14,
  coverage: 7,
  edgeStep: 1.4,
  noCrease: ['marking_yellow', 'core_amber'],
};

// ─────────────────────────────────────────────────────────────────────────────
// 4. Forward Crimson Armored Missile-Crawler (38x36, wedge bow points SOUTH +y)
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2CrawlerMesh(): Mesh {
  const m: Mesh = [];
  // Twin armored caterpillar tracks
  for (const side of [-1, 1] as const) {
    const x0 = side < 0 ? -17.5 : 11.5;
    const x1 = side < 0 ? -11.5 : 17.5;
    for (let y = -14; y < 10; y += 3) {
      m.push(...box(x0, y, x1, y + 2.8, 0, 3.8, { ...DARK, bias: ((y + 14) / 3) % 2 === 0 ? 1 : 0, topScale: [0.88, 1] }));
    }
    // Armored red side fender skirts shielding the forward tracks
    const skirt: P2[] =
      side < 0
        ? [[-16.8, -1.0], [-11.0, 1.5], [-7.0, 11.5], [-11.5, 12.2], [-17.2, 5.5]]
        : [[16.8, -1.0], [17.2, 5.5], [11.5, 12.2], [7.0, 11.5], [11.0, 1.5]];
    m.push(...prism(skirt, 3.4, 5.8, { ...RED, topScale: 0.85 }));
  }
  // Armored wedge hull
  const hull: P2[] = [
    [-10.5, -15.5], [10.5, -15.5], [13.2, -11.0], [12.8, 5.5], [0, 17.2], [-12.8, 5.5], [-13.2, -11.0],
  ];
  m.push(...prism(hull, 0.5, 6.4, { ...RED, topScale: [0.86, 0.9] }));
  // Layered sloped upper glacis plate + dorsal spine ridge
  const glacis: P2[] = [
    [-8.4, -12.0], [8.4, -12.0], [10.0, 2.5], [0, 12.2], [-10.0, 2.5],
  ];
  m.push(...prism(glacis, 6.2, 9.4, { ...RED_LT, topScale: [0.78, 0.82] }));
  m.push(...box(-1.2, 0.0, 1.2, 11.5, 9.2, 10.6, { ...RED_LT, topScale: [0.6, 0.9] }));
  // Rear engine vent grille & twin glowing exhaust stubs
  m.push(...box(-7.0, -15.0, 7.0, -12.2, 5.4, 6.8, DARK));
  for (const ex of [-5.0, 5.0]) {
    m.push(...box(ex - 1.4, -17.2, ex + 1.4, -14.2, 3.5, 5.8, DARK));
    m.push(...box(ex - 0.8, -17.4, ex + 0.8, -16.2, 4.4, 5.6, AMBER));
  }
  // Glowing golden-amber central cyclops sensor eye in a heavy dark ring
  m.push(...prism(ngon(0, -4.0, 4.8, 4.8, 12), 8.8, 11.0, DARK));
  m.push(...prism(ngon(0, -4.0, 2.8, 2.8, 10), 10.6, 12.2, AMBER_HOT));
  // Twin glowing amber missile-launcher ports flanking the wedge nose
  for (const mx of [-5.2, 5.2]) {
    m.push(...box(mx - 1.6, 2.0, mx + 1.6, 7.2, 7.4, 9.8, DARK));
    m.push(...box(mx - 1.0, 3.0, mx + 1.0, 6.2, 9.4, 10.4, AMBER_HOT));
  }
  // Heavy polished steel ram blade on the bow tip
  const ram: P2[] = [[-3.6, 11.2], [3.6, 11.2], [0, 17.4]];
  m.push(...prism(ram, 2.0, 7.4, { ...STEEL_LT, topScale: 0.72 }));
  return m;
}

export const BOSS_C2_CRAWLER_SPEC: RenderSpec = {
  w: 38,
  h: 36,
  ax: 19,
  ay: 18,
  coverage: 7,
  edgeStep: 1.5,
  noCrease: ['core_amber'],
};

export function bossC2CrawlerFrame(): { mesh: Mesh; decals: Decal[] } {
  const decals: Decal[] = [
    { at: [-1.2, -4.8, 12.2], on: 'core_amber', px: [[0, 0, 'core_amber', 4], [1, 0, 'core_amber', 4]] },
  ];
  return { mesh: bossC2CrawlerMesh(), decals };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Core Furnace Set: Locked (30x28), Bay (30x28), Exposed (30x28), Shutters (13x24)
// ─────────────────────────────────────────────────────────────────────────────

function coreFrameMesh(): Mesh {
  const m: Mesh = [];
  m.push(...box(-14.5, -13.5, 14.5, 13.5, 0, 4.4, { ...STEEL, topScale: [0.94, 0.94] }));
  m.push(...box(-12.2, -11.2, 12.2, 11.2, 3.0, 4.5, DARK_DK));
  return m;
}

function coreTurbineInteriorMesh(superheated: boolean): Mesh {
  const m: Mesh = [];
  const struts: P2[][] = [
    [[-12, -11], [-10, -11], [-4, -5], [-6, -5]],
    [[10, -11], [12, -11], [6, -5], [4, -5]],
    [[-12, 11], [-10, 11], [-4, 5], [-6, 5]],
    [[10, 11], [12, 11], [6, 5], [4, 5]],
  ];
  for (const s of struts) m.push(...prism(s, 3.8, 5.6, STEEL));
  m.push(...prism(ngon(0, 0, 9.8, 9.2, 16), 3.8, 6.0, STEEL));
  m.push(...prism(ngon(0, 0, 8.0, 7.6, 16), 5.6, 7.0, superheated ? AMBER : { ...AMBER, bias: -1 }));
  // Radial glowing turbine vane fins inside the furnace chamber
  m.push(...box(-7.5, -0.9, 7.5, 0.9, 6.9, 7.8, superheated ? AMBER_HOT : AMBER));
  m.push(...box(-0.9, -7.2, 0.9, 7.2, 6.9, 7.8, superheated ? AMBER_HOT : AMBER));
  m.push(...prism(ngon(0, 0, 5.6, 5.3, 14), 6.8, 8.4, superheated ? AMBER_HOT : AMBER));
  m.push(...prism(ngon(0, 0, 3.4, 3.2, 12), 8.2, 9.8, { ...AMBER, bias: 2 }));
  return m;
}

function shutterLeafMesh(side: 'left' | 'right', ox: number, w: number, h: number): Mesh {
  const m: Mesh = [];
  const x0 = ox, x1 = ox + w;
  const y0 = -h * 0.5, y1 = h * 0.5;
  m.push(...box(x0, y0, x1, y1, 4.2, 7.6, { ...OLIVE_LT, topScale: [0.92, 0.94] }));
  // Diagonal armored locking ribs + central heavy bolt latch bar
  m.push(...box(x0 + 1.0, -2.2, x1 - 1.0, 2.2, 7.4, 8.8, STEEL_LT));
  m.push(...box(x0 + 1.5, y0 + 2.5, x1 - 1.5, y0 + 4.4, 7.4, 8.4, STEEL));
  m.push(...box(x0 + 1.5, y1 - 4.4, x1 - 1.5, y1 - 2.5, 7.4, 8.4, STEEL));
  const hx0 = side === 'left' ? x1 - 2.6 : x0 + 0.4;
  const hx1 = side === 'left' ? x1 - 0.4 : x0 + 2.6;
  for (let y = y0 + 2; y < y1 - 3; y += 5) {
    m.push(...box(hx0, y, hx1, y + 2.4, 7.4, 8.8, YEL));
  }
  return m;
}

export const BOSS_C2_CORE_SPEC: RenderSpec = {
  w: 30,
  h: 28,
  ax: 15,
  ay: 14,
  coverage: 7,
  edgeStep: 1.4,
  noCrease: ['core_amber', 'marking_yellow'],
};

export const BOSS_C2_SHUTTER_SPEC: RenderSpec = {
  w: 13,
  h: 24,
  ax: 6,
  ay: 12,
  coverage: 7,
  edgeStep: 1.5,
  noCrease: ['marking_yellow'],
};

export function bossC2CoreLockedFrame(): { mesh: Mesh; decals: Decal[] } {
  const m = [
    ...coreFrameMesh(),
    ...shutterLeafMesh('left', -12.5, 12.2, 22),
    ...shutterLeafMesh('right', 0.3, 12.2, 22),
  ];
  return { mesh: m, decals: [] };
}

export function bossC2CoreBayFrame(): { mesh: Mesh; decals: Decal[] } {
  const m = [...coreFrameMesh(), ...coreTurbineInteriorMesh(false)];
  const decals: Decal[] = [
    { at: [0, 0, 9.8], on: 'core_amber', px: [[-1, -1, 'core_amber', 4], [0, -1, 'core_amber', 4], [-1, 0, 'core_amber', 4], [0, 0, 'core_amber', 4]] },
  ];
  return { mesh: m, decals };
}

export function bossC2CoreExposedFrame(): { mesh: Mesh; decals: Decal[] } {
  const m = [
    ...coreFrameMesh(),
    ...box(-12.5, -11.0, -9.8, 11.0, 4.5, 7.8, OLIVE_LT),
    ...box(9.8, -11.0, 12.5, 11.0, 4.5, 7.8, OLIVE_LT),
    ...coreTurbineInteriorMesh(true),
  ];
  const decals: Decal[] = [
    {
      at: [0, 0, 9.8],
      on: 'core_amber',
      px: [
        [-2, -1, 'core_amber', 4], [-1, -1, 'core_amber', 4], [0, -1, 'core_amber', 4], [1, -1, 'core_amber', 4],
        [-2, 0, 'core_amber', 4], [-1, 0, 'core_amber', 4], [0, 0, 'core_amber', 4], [1, 0, 'core_amber', 4],
        [-1, 1, 'core_amber', 4], [0, 1, 'core_amber', 4],
      ],
    },
  ];
  return { mesh: m, decals };
}

export function bossC2ShutterFrame(side: 'left' | 'right'): Mesh {
  return shutterLeafMesh(side, -6.0, 12.0, 22.5);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Animated Outer Caterpillar Treads (14x66, 2 phase frames)
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2TreadMesh(frame: 0 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-6.2, -32.5, -4.6, 32.5, 0, 2.8, STEEL));
  m.push(...box(4.6, -32.5, 6.2, 32.5, 0, 2.8, STEEL));
  const shift = frame * 2;
  for (let y = -32 + shift; y < 32; y += 4) {
    const y0 = Math.max(-32, y);
    const y1 = Math.min(32, y + 2.2);
    if (y1 - y0 < 0.8) continue;
    m.push(...box(-4.6, y0, 4.6, y1, 0.5, 3.6, { ...DARK, bias: 1, topScale: [0.92, 0.86] }));
    m.push(...box(-1.2, y0 + 0.3, 1.2, Math.min(y1, y0 + 1.6), 3.4, 4.4, STEEL_LT));
  }
  m.push(...box(-4.8, -32, 4.8, 32, 0, 1.0, DARK_DK));
  return m;
}

export const BOSS_C2_TREAD_SPEC: RenderSpec = {
  w: 14,
  h: 66,
  ax: 7,
  ay: 33,
  coverage: 7,
  castShadow: false,
  edgeStep: 1.8,
};

// ─────────────────────────────────────────────────────────────────────────────
// 7. Wrecked Turret Sockets (20x20, 2 variants) — jagged blasted craters + bent steel girders
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2TurretWreckMesh(variant: 0 | 1): { mesh: Mesh; decals: Decal[] } {
  const m: Mesh = [];
  // Irregular blasted armor pit (not a tidy circle!)
  const pit: P2[] =
    variant === 0
      ? [[-7.5, -5.0], [-2.0, -8.2], [5.5, -6.5], [8.0, -1.0], [6.2, 6.2], [0.5, 8.0], [-6.5, 5.5], [-8.2, 0.5]]
      : [[-6.2, -7.2], [1.5, -8.0], [7.5, -4.5], [7.8, 2.8], [3.2, 7.8], [-4.5, 7.2], [-8.2, 2.0], [-7.0, -3.5]];
  m.push(...prism(pit, 0, 2.6, { ...DARK, topScale: 0.82 }));
  const inner = pit.map(([x, y]): P2 => [x * 0.62, y * 0.62]);
  m.push(...prism(inner, 2.2, 3.2, DARK_DK));
  // Jagged torn armor flaps & twisted steel rebar across the crater
  const ang = variant === 0 ? 0.52 : -0.68;
  m.push(...rotZ(box(-7.8, -1.3, 6.8, 1.1, 3.0, 4.8, STEEL), ang));
  m.push(...rotZ(box(-5.2, -1.1, 6.4, 1.0, 3.2, 5.0, OLIVE_DK), ang + 1.25));
  // Jagged glowing ember fissure inside the crater
  const fissure: P2[] =
    variant === 0
      ? [[-3.2, -0.8], [0.5, -1.8], [3.0, 0.6], [1.2, 2.4], [-2.4, 1.5]]
      : [[-2.5, 1.2], [0.2, -2.5], [2.6, -1.0], [1.5, 2.2], [-1.8, 2.6]];
  m.push(...prism(fissure, 3.0, 4.2, AMBER));
  const decals: Decal[] = [
    { at: [0, 0, 4.2], on: 'core_amber', px: [[0, 0, 'core_amber', 4], [variant === 0 ? 1 : -1, 0, 'core_amber', 3]] },
  ];
  return { mesh: m, decals };
}

export const BOSS_C2_WRECK_SPEC: RenderSpec = {
  w: 20,
  h: 20,
  ax: 10,
  ay: 10,
  coverage: 7,
  edgeStep: 1.5,
  noCrease: ['core_amber'],
};

// ─────────────────────────────────────────────────────────────────────────────
// 8. Progressive Battle Scars (46x82, tiers 1..3 — placed at +-40,-16, mirrored R)
//    Irregular jagged armor tears, splintered steel ribs, and glowing hull fissures (NOT round dots!).
// ─────────────────────────────────────────────────────────────────────────────

function jaggedTear(cx: number, cy: number, rx: number, ry: number, rot: number, hot: boolean, zBase = 0): Mesh {
  const base: P2[] = [
    [-rx, -ry * 0.25],
    [-rx * 0.45, -ry * 0.85],
    [rx * 0.2, -ry * 0.6],
    [rx * 0.95, -ry * 0.35],
    [rx * 0.6, ry * 0.4],
    [rx * 0.1, ry * 0.95],
    [-rx * 0.65, ry * 0.7],
    [-rx * 0.85, ry * 0.15],
  ];
  const m: Mesh = [];
  // Bent steel rim lip on top-left of tear
  const lip = rotZ(box(-rx * 0.8, -ry * 0.95, rx * 0.5, -ry * 0.45, zBase + 2.0, zBase + 3.4, STEEL_LT), rot);
  for (const t of lip) m.push({ ...t, p: t.p.map(([x, y, z]): V3 => [x + cx, y + cy, z]) as [V3, V3, V3] });
  const outer = base.map(([x, y]): P2 => {
    const c = Math.cos(rot), s = Math.sin(rot);
    return [cx + x * c - y * s, cy + x * s + y * c];
  });
  m.push(...prism(outer, zBase, zBase + 2.2, DARK_DK));
  if (hot) {
    const core = base.map(([x, y]): P2 => {
      const c = Math.cos(rot), s = Math.sin(rot);
      return [cx + (x * c - y * s) * 0.48, cy + (x * s + y * c) * 0.48];
    });
    m.push(...prism(core, zBase + 2.1, zBase + 3.2, AMBER));
  }
  return m;
}

function jaggedCrack(pts: readonly P2[], width: number, z: number): Mesh {
  const m: Mesh = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * width * 0.5, ny = (dx / len) * width * 0.5;
    const poly: P2[] = [[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]];
    m.push(...prism(poly, z - 1.0, z, DARK_DK));
    // Bright torn-steel edge lip on one side
    const lip: P2[] = [[x0 - nx, y0 - ny], [x1 - nx, y1 - ny], [x1 - nx * 2.1, y1 - ny * 2.1], [x0 - nx * 2.1, y0 - ny * 2.1]];
    m.push(...prism(lip, z - 0.5, z + 0.5, STEEL));
  }
  return m;
}

export function bossC2ScarMesh(tier: 1 | 2 | 3): { mesh: Mesh; decals: Decal[] } {
  const m: Mesh = [];
  const decals: Decal[] = [];

  // Scar anchor sits at (-40, -16) on hull (left leg x=-78..-26, shoulder turret at local (-12, -14)).
  // Keep blast craters clear of the turret well (-12,-14) so both hull damage and turrets read crisply!

  // Tier 1: jagged armor breach + branching stress fracture across mid-leg machinery deck (local y=+14..+28)
  m.push(...jaggedTear(-8, 18, 6.0, 3.8, 0.32, false));
  m.push(...jaggedCrack([[-18, 14], [-10, 18], [-1, 16], [5, 22]], 1.8, 2.4));

  if (tier >= 2) {
    // Tier 2: upper-inner bridge flank breach + outer mid-leg deck tear with smouldering embers
    m.push(...jaggedTear(8, -28, 6.2, 4.0, -0.4, true));
    m.push(...jaggedCrack([[0, -32], [7, -28], [14, -30]], 1.7, 2.6));
    m.push(...jaggedTear(-14, 30, 6.4, 4.2, 0.45, true));
    m.push(...jaggedCrack([[-20, 26], [-12, 30], [-4, 28]], 1.7, 2.5));
    decals.push(
      { at: [8, -28, 3.2], on: 'core_amber', px: [[0, 0, 'core_amber', 4], [1, 0, 'core_amber', 3]] },
      { at: [-14, 30, 3.2], on: 'core_amber', px: [[0, 0, 'core_amber', 4], [1, 1, 'core_amber', 3]] },
    );
  }

  if (tier >= 3) {
    // Tier 3: catastrophic upper shoulder-edge tear + girder-flank hull rupture with blazing cracks
    m.push(...jaggedTear(9, 4, 6.8, 4.4, 0.25, true));
    m.push(...jaggedTear(-16, -34, 6.4, 4.2, -0.35, true));
    m.push(...jaggedCrack([[-20, 4], [-12, 7], [-3, 3], [8, 6]], 1.9, 2.8));
    m.push(...rotZ(box(2, 2, 12, 3.8, 2.6, 4.0, STEEL_LT), -0.35));
    decals.push(
      { at: [9, 4, 3.2], on: 'core_amber', px: [[-1, 0, 'core_amber', 4], [0, 0, 'core_amber', 4], [1, 0, 'core_amber', 3]] },
      { at: [-16, -34, 3.2], on: 'core_amber', px: [[0, 0, 'core_amber', 4], [1, 0, 'core_amber', 4]] },
    );
  }

  return { mesh: m, decals };
}

export const BOSS_C2_SCAR_SPEC: RenderSpec = {
  w: 46,
  h: 82,
  ax: 23,
  ay: 41,
  coverage: 7,
  castShadow: false,
  edgeStep: 1.5,
  noCrease: ['core_amber'],
};

// ─────────────────────────────────────────────────────────────────────────────
// 9. Split Blackened Defeat Hulk (92x86, anchor 46,43)
//    Richly sculpted ruined gantry halves: crushed drum stumps, broken tread cages,
//    scorched olive remnant armor, snapped girder lattice, jagged central chasm & slag fissures!
// ─────────────────────────────────────────────────────────────────────────────

export function bossC2HulkSplitMesh(): { mesh: Mesh; decals: Decal[] } {
  const m: Mesh = [];
  const decals: Decal[] = [];

  for (const side of [-1, 1] as const) {
    const S = (x: number) => side * x;
    const poly = (pts: readonly P2[]): P2[] => (side < 0 ? [...pts] : mirrorX(pts));

    // Charred shattered leg carcass with stepped outer silhouette
    const stump: P2[] = [
      [-43, -27], [-38, -32], [-17, -32], [-14, -27], [-14, 31], [-19, 39], [-38, 39], [-43, 33],
    ];
    m.push(...prism(poly(stump), 0, 5.2, { ...DARK, topScale: [0.92, 0.94] }));

    // Broken outer caterpillar tread cage along outer flank (adds unmistakable gantry identity!)
    for (let ty = -4; ty <= 28; ty += 6) {
      m.push(...box(Math.min(S(43.5), S(38.5)), ty, Math.max(S(43.5), S(38.5)), ty + 3.2, 1.5, 4.8, STEEL));
    }

    // Layered scorched olive armor deck remnants with jagged broken lower edge
    const rem: P2[] = [[-37, -25], [-19, -27], [-17, 10], [-25, 6], [-32, 14], [-38, 9]];
    m.push(...prism(poly(rem), 5.0, 7.2, { ...OLIVE_DK, topScale: [0.92, 0.92] }));
    // Asymmetric shattered bunker parapet corners (broken open on one side!)
    if (side < 0) {
      m.push(...prism([[-36, -24], [-21, -24], [-21, -17], [-30, -17], [-30, -9], [-36, -9]], 7.0, 9.0, STEEL));
    } else {
      m.push(...prism([[21, -24], [36, -24], [36, -12], [29, -12], [29, -18], [21, -18]], 7.0, 9.0, STEEL));
    }

    // Jagged collapsed bridge girder shard tearing inward toward the center split line
    const shard: P2[] = [
      [-16, -30], [-3, -33], [-7, -22], [-2, -13], [-8, -4], [-3, 6], [-15, 11],
    ];
    m.push(...prism(poly(shard), 1.8, 6.2, DARK));
    for (let ly = -28; ly <= -18; ly += 4) {
      m.push(...box(Math.min(S(15), S(6)), ly, Math.max(S(15), S(6)), ly + 1.4, 6.0, 7.2, STEEL));
    }

    // Crushed blackened rear piston drum stump at top with steel collar rings
    const dx0 = side < 0 ? -42 : 18;
    const dx1 = side < 0 ? -18 : 42;
    m.push(...box(dx0, -40, dx1, -31, 2.0, 7.6, { ...DARK, topScale: [0.94, 0.84] }));
    for (const cx of [dx0 + 2, (dx0 + dx1) * 0.5 - 1.5, dx1 - 5]) {
      m.push(...box(cx, -40.5, cx + 3.2, -30.5, 3.0, 8.6, STEEL));
    }

    // Snapped forward rail prong jutting down
    const prong: P2[] = [[-14, 15], [-9, 18], [-10, 29], [-14, 31]];
    m.push(...prism(poly(prong), 2.0, 7.0, STEEL));

    // Twisted snapped steel lattice girders hanging into the central chasm + lower fracture cracks
    const rx0 = side < 0 ? -13 : 2;
    const rx1 = side < 0 ? -2 : 13;
    m.push(...rotZ(box(rx0, -14, rx1, -11.8, 5.5, 7.2, STEEL_LT), side * 0.18));
    m.push(...rotZ(box(rx0, 0, rx1, 2.2, 5.5, 7.0, STEEL), -side * 0.22));
    m.push(...box(Math.min(S(34), S(20)), 18, Math.max(S(34), S(20)), 21, 5.0, 7.4, STEEL));
    m.push(...jaggedCrack([[S(38), 26], [S(28), 31], [S(20), 28]], 1.8, 6.2));
    m.push(...jaggedCrack([[S(35), -4], [S(25), 2], [S(18), -2]], 1.8, 7.8));

    // Irregular molten slag fissures burning THROUGH the upper ruined decks (zBase = 7.2 -> visible!)
    const ex = side < 0 ? -26 : 26;
    const ey = side < 0 ? -14 : 18;
    m.push(...jaggedTear(ex, ey, 6.2, 4.0, side * 0.45, true, 7.2));
    m.push(...jaggedTear(side < 0 ? -26 : 27, side < 0 ? 22 : -15, 5.2, 3.4, -side * 0.5, true, 7.2));
    decals.push(
      { at: [ex, ey, 10.4], on: 'core_amber', px: [[0, 0, 'core_amber', 4], [1, 0, 'core_amber', 3]] },
    );
  }

  return { mesh: m, decals };
}

export const BOSS_C2_HULK_SPEC: RenderSpec = {
  w: 92,
  h: 86,
  ax: 46,
  ay: 43,
  coverage: 7,
  edgeStep: 1.6,
  noCrease: ['core_amber'],
};
