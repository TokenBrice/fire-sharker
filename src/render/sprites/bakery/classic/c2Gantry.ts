import { FX } from '../../../palette';
import { Px2x, hash2d, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C2_GANTRY_RAMP,
  C2_TRIM_RAMP,
  C7_GOLD_RAMP,
  C9_CRIMSON_RAMP,
  C10_CRIMSON_RAMP,
  CHAR_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericTurretWreck,
  mod,
  paintCrack,
  paintScorch,
  paintSocketWell,
} from './shared';

export const CLASSIC_C2_BOSS_SPRITE_IDS = [
  'boss_c2_hull',
  'boss_c2_hulk_split',
  'boss_c2_treads_0',
  'boss_c2_treads_1',
  'boss_c2_hull_scar_1',
  'boss_c2_hull_scar_2',
  'boss_c2_hull_scar_3',
  'boss_c2_turret_l',
  'boss_c2_turret_r',
  'boss_c2_tread_armor_l',
  'boss_c2_tread_armor_r',
  'boss_c2_crawler',
  'boss_c2_turret_wreck',
  'boss_c2_turret_wreck_1',
  'boss_c2_core_bay',
  'boss_c2_shutter_left',
  'boss_c2_shutter_right',
  'boss_c2_core_locked',
  'boss_c2_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 2 Boss: `boss_c2_gantry` — Harbor Hollow-Arch Gantry-Crawler Fortress (320×288 2× / 160×144 logical)
// Ground-truth: `boss_s2.png` (1990 *Fire Shark* Mega Drive, Stage 2 harbor boss `$60` body + `$44` core).
//
// 2× hull sockets (logical offsets in parentheses, hull centre = (160,144)):
//   core      (160,112)  ( 0, -16)   — recessed amber turbine furnace on the louvered bridge deck
//   turret_l  ( 56, 84)  (-52, -30)  — rotary turret on the recessed square shoulder bunker
//   turret_r  (264, 84)  ( 52, -30)  — rotary turret in the circular riveted shoulder well
//   tread_l   ( 56,228)  (-52,  42)  — lower-leg rail-bunker pod
//   tread_r   (264,228)  ( 52,  42)  — lower-leg rail-bunker pod (above the checkerboard plate)
//   treads    ( 20,212) / (300,212) (∓70, 34) — animated caterpillar treads seen through outer leg slots
//   crawler   (160,288)  ( 0,  72)   — separate crimson missile-crawler patrolling the arch mouth
// ─────────────────────────────────────────────────────────────────────────────

const HULL_W = 320;
const HULL_H = 288;
const CX = 160;

/** Dark gunmetal piston-drum steel (cool slate, S <= 0.30 — palette-law safe). */
const DRUM_RAMP: MaterialRamp = [0x14171b, 0x22272d, 0x343b44, 0x4d5661, 0x6f7a86, 0x9aa5b0];
/** Glowing red-orange exhaust / laser heat ramp (warm, G > B). */
const HEAT_RAMP: MaterialRamp = [E.warnRedDark, E.warnRed, B.coreDark, B.core, B.coreLight];
/** Polished bronze-steel prong / rail trim. */
const RAIL_RAMP: MaterialRamp = [0x24261f, 0x3b3f34, 0x5a604f, 0x80876f, 0xa9b095];

const GROUND = 'L2_GroundUnits' as const;

function mirrorPts(pts: readonly Pt2[], w: number): Pt2[] {
  return pts.map(([x, y]) => [w - x, y] as const);
}

/** Hash-dithered grime: darkens opaque pixels inside a box, with density rising toward the bottom edge. */
function paintGrime(
  px: Px2x,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ramp: MaterialRamp,
  seed: number,
  topDensity: number,
  bottomDensity: number,
): void {
  for (let y = y0; y < y1; y++) {
    const t = (y - y0) / Math.max(1, y1 - y0 - 1);
    const density = topDensity + (bottomDensity - topDensity) * t;
    for (let x = x0; x < x1; x++) {
      if (px.alphaAt(x, y) === 0) continue;
      // Blotchy oil/soot clusters + thin vertical rain streaks, dithered so plates keep their volume.
      const blot = hash2d(x >> 3, (y + ((x >> 3) & 3) * 3) >> 3, seed);
      const streak = hash2d(x >> 1, 7, seed + 3) < density * 0.9 && hash2d(x >> 1, y >> 4, seed + 5) < 0.5;
      const fine = hash2d(x, y, seed + 11);
      if ((blot < density && fine < 0.6) || (streak && fine < 0.45)) {
        px.set(x, y, blot < density * 0.25 && fine < 0.2 ? ramp[0]! : ramp[1]!, 255, 0.42);
      }
    }
  }
}

/** Alternating black-and-cream checkerboard hazard plate. */
function paintChecker(px: Px2x, x: number, y: number, cols: number, rows: number, size: number): void {
  px.rect(x - 1, y - 1, cols * size + 2, rows * size + 2, E.outline, 255, 0.5);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cream = ((r + c) & 1) === 0;
      px.rect(x + c * size, y + r * size, size, size, cream ? FX.flashCream : E.outline, 255, cream ? 0.86 : 0.5);
      if (cream) px.rect(x + c * size, y + r * size + size - 1, size, 1, E.tanLight, 255, 0.7);
    }
  }
}

/** Red-and-black diagonal warning chevrons inside a box. */
function paintChevrons(px: Px2x, x: number, y: number, w: number, h: number, hiHex: number): void {
  px.rect(x - 1, y - 1, w + 2, h + 2, E.outline, 255, 0.5);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const band = (((xx + (yy < h / 2 ? yy : h - 1 - yy)) >> 2) & 1) === 0;
      px.set(x + xx, y + yy, band ? hiHex : E.outline, 255, band ? 0.84 : 0.45);
    }
  }
}

/** Horizontal heat-sink louver slats (dark gap + lit lip) inside a recessed bay. */
function paintLouvers(px: Px2x, x: number, y: number, w: number, h: number, ramp: MaterialRamp, step: number): void {
  px.rect(x, y, w, h, ramp[0]!, 255, 0.22);
  for (let yy = y + 1; yy < y + h - 1; yy += step) {
    px.rect(x + 1, yy, w - 2, 1, ramp[ramp.length - 1]!, 255, 0.82);
    px.rect(x + 1, yy + 1, w - 2, step - 2, ramp[2]!, 255, 0.62);
    px.rect(x + 1, yy + step - 1, w - 2, 1, B.charDeep, 255, 0.2);
  }
}

/** Heavy horizontal piston drum with riveted collars and a glowing red exhaust end-cap. */
function paintDrum(px: Px2x, x: number, y: number, w: number, h: number, capOnLeft: boolean): void {
  px.cylinder(x, y, w, h, 'horizontal', DRUM_RAMP, 0.86, 22);
  // Segment seams along the drum
  for (let sx = x + 10; sx < x + w - 6; sx += 9) {
    px.line(sx, y + 3, sx, y + h - 4, DRUM_RAMP[0]!, 255, 1, 0.3);
    px.line(sx + 1, y + 4, sx + 1, y + h - 5, DRUM_RAMP[3]!, 200, 1, 0.7);
  }
  // Riveted collars (outer, middle, inner)
  const collars = capOnLeft ? [x, x + Math.floor(w / 2) - 3, x + w - 8] : [x + w - 8, x + Math.floor(w / 2) - 3, x];
  for (const cx of collars) {
    px.cylinder(cx, y - 3, 8, h + 6, 'horizontal', STEEL_RAMP, 0.92, 24);
    px.line(cx, y - 3, cx, y + h + 2, E.outline, 255, 1, 0.3);
    for (let ry = y; ry < y + h; ry += 6) px.rivet(cx + 3, ry, E.rivet, E.steelDeep);
  }
  // Glowing exhaust end-cap ring
  const ex = capOnLeft ? x - 3 : x + w + 2;
  const ey = y + (h - 1) / 2;
  const rx = 6;
  const ry = h / 2 + 1;
  for (let yy = Math.floor(ey - ry); yy <= Math.ceil(ey + ry); yy++) {
    for (let xx = Math.floor(ex - rx); xx <= Math.ceil(ex + rx); xx++) {
      const dx = (xx - ex) / rx;
      const dy = (yy - ey) / ry;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      if (r > 0.72) {
        const hex = r > 0.9 ? E.warnRedDark : yy < ey ? B.coreLight : B.core;
        px.set(xx, yy, hex, 255, 0.8);
        px.setEmissive(xx, yy, hex, 230);
      } else if (r > 0.5) {
        px.set(xx, yy, E.warnRed, 255, 0.5);
        px.setEmissive(xx, yy, E.warnRed, 200);
      } else {
        px.set(xx, yy, r < 0.25 ? B.charDeep : E.warnRedDark, 255, 0.15);
        if (r >= 0.25) px.setEmissive(xx, yy, E.warnRedDark, 150);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main hull — tall walking hollow-arch gantry
// ─────────────────────────────────────────────────────────────────────────────

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(HULL_W, HULL_H, includeNormals);
  const G = C2_GANTRY_RAMP;
  const T = C2_TRIM_RAMP;

  // 1. Bridge deck slab spanning both legs (its lower edge is carved into the arch below).
  px.bevelPlate(70, 22, 180, 200, G, 4, 0.7, 14);

  // 2. Twin octagonal-chamfered walking leg pylons.
  const legL: Pt2[] = [
    [4, 42], [16, 26], [100, 26], [108, 34], [108, 270], [98, 283], [16, 283], [4, 270],
  ];
  px.shadePoly(legL, G, { baseHeight: 0.82, specPower: 16, camberX: 0.62, camberY: 0.18 });
  px.shadePoly(mirrorPts(legL, HULL_W), G, { baseHeight: 0.82, specPower: 16, camberX: 0.62, camberY: 0.18 });
  // Pylon spine ridges (catch-light + crease)
  for (const sx of [10, HULL_W - 11]) {
    px.line(sx, 44, sx, 268, G[4]!, 255, 1, 0.86);
  }
  for (const sx of [105, HULL_W - 106]) {
    px.line(sx, 36, sx, 268, G[0]!, 255, 1, 0.3);
  }

  // 3. Grime gradients on the legs & lower deck (painted before crisp details sit on top).
  paintGrime(px, 4, 120, 108, 284, G, 2301, 0.02, 0.2);
  paintGrime(px, 212, 120, 316, 284, G, 2302, 0.02, 0.2);
  paintGrime(px, 108, 140, 212, 222, G, 2303, 0.0, 0.12);

  // 4. Upper-left recessed square armored bunker superstructure (turret_l socket at (56,84)).
  px.bevelPlate(15, 42, 82, 84, T, 4, 0.88, 18);
  px.rect(22, 49, 68, 70, G[0]!, 255, 0.2);
  // Frustum walls (sloped inner faces) — lit top/left, shaded bottom/right
  px.fillPoly([[22, 49], [90, 49], [82, 57], [30, 57]], G[3]!, 255, 0.6);
  px.fillPoly([[22, 49], [30, 57], [30, 111], [22, 119]], G[2]!, 255, 0.55);
  px.fillPoly([[90, 49], [90, 119], [82, 111], [82, 57]], G[1]!, 255, 0.45);
  px.fillPoly([[22, 119], [30, 111], [82, 111], [90, 119]], G[0]!, 255, 0.35);
  px.bevelPlate(30, 57, 52, 54, G, 3, 0.9, 20);
  for (const [rx, ry] of [[19, 46], [91, 46], [19, 121], [91, 121], [33, 60], [77, 60], [33, 106], [77, 106]] as const) {
    px.rivet(rx, ry, E.rivet, G[0]!);
  }
  paintSocketWell(px, 56, 84, 14, G);

  // 5. Upper-right circular riveted turret well (turret_r socket at (264,84)).
  px.bevelPlate(223, 42, 82, 84, G, 4, 0.8, 16);
  px.dome(264, 84, 36, 36, T, 0.82, 18);
  px.dome(264, 84, 30, 30, [B.charDeep, G[0]!, G[1]!, G[2]!], 0.5, 10);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    px.rivet(264 + Math.cos(a) * 33, 84 + Math.sin(a) * 33, E.rivet, G[0]!);
  }
  paintSocketWell(px, 264, 84, 14, T);

  // 6. Twin massive cylindrical rear piston drums protruding ABOVE the bridge rim.
  paintDrum(px, 14, 4, 86, 32, true);
  paintDrum(px, HULL_W - 14 - 86, 4, 86, 32, false);

  // 7. Louvered central heat-sink bridge deck.
  px.bevelPlate(110, 26, 100, 52, T, 3, 0.84, 18);
  paintLouvers(px, 116, 31, 88, 42, G, 5);
  px.rect(158, 31, 4, 42, T[1]!, 255, 0.5);
  px.line(160, 31, 160, 72, T[4]!, 255, 1, 0.8);
  for (const rx of [113, 205]) {
    for (let ry = 30; ry < 74; ry += 8) px.rivet(rx, ry, E.rivet, T[0]!);
  }

  // 8. Recessed core furnace frame (core socket at (160,112), 60×56 core sprite).
  px.bevelPlate(122, 80, 76, 64, STEEL_RAMP, 3, 0.88, 20);
  px.rect(128, 83, 64, 58, B.charDeep, 255, 0.18);
  for (const [rx, ry] of [[124, 82], [194, 82], [124, 140], [194, 140]] as const) px.rivet(rx, ry, E.rivet, E.steelDeep);
  // Side coolant conduits feeding the furnace
  for (const sx of [113, 201]) {
    px.cylinder(sx, 82, 6, 60, 'vertical', DRUM_RAMP, 0.8, 18);
    for (let ry = 86; ry < 140; ry += 10) px.rect(sx, ry, 6, 2, E.steelDeep, 255, 0.3);
  }

  // 9. Lower bridge catwalk girder + hazard band above the arch crown.
  px.bevelPlate(108, 148, 104, 14, STEEL_RAMP, 2, 0.82, 18);
  for (let gx = 112; gx < 208; gx += 12) {
    px.line(gx, 150, gx + 8, 159, E.steelDark, 255, 1, 0.4);
    px.rivet(gx, 152, E.rivet, E.steelDeep);
  }
  for (let hx = 110; hx < 210; hx++) {
    for (let hy = 164; hy < 170; hy++) {
      const band = (((hx + hy) >> 2) & 1) === 0;
      px.set(hx, hy, band ? E.hazard : E.outline, 255, band ? 0.8 : 0.4);
    }
  }
  // Warning lamps at the deck corners
  for (const lx of [116, 204]) {
    px.dome(lx, 176, 3, 3, HEAT_RAMP, 0.9, 20, E.warnRed);
  }

  // 10. Lower leg detail: panel seams, rivet columns, rail-bunker pod recesses.
  for (const side of [0, 1] as const) {
    const fx = (x: number): number => (side === 0 ? x : HULL_W - 1 - x);
    // Horizontal plate seams
    for (const sy of [132, 196]) px.panelSeam(fx(14), sy, fx(102), sy, G[0]!, G[3]!);
    // Vertical seam
    px.panelSeam(fx(40), 134, fx(40), 194, G[0]!, G[3]!);
    px.panelSeam(fx(76), 134, fx(76), 194, G[0]!, G[3]!);
    // Rivet columns
    for (let ry = 138; ry < 192; ry += 9) {
      px.rivet(fx(44), ry, E.rivet, G[0]!);
      px.rivet(fx(98), ry, E.rivet, G[0]!);
    }
    // Pod recess with twin guide rails (pod socket (56/264, 228))
    const rx0 = Math.min(fx(34), fx(100));
    px.rect(rx0, 200, 67, 56, G[0]!, 255, 0.2);
    px.cylinder(Math.min(fx(36), fx(39)), 200, 4, 56, 'vertical', RAIL_RAMP, 0.8, 20);
    px.cylinder(Math.min(fx(94), fx(97)), 200, 4, 56, 'vertical', RAIL_RAMP, 0.8, 20);
    for (let ry = 204; ry < 254; ry += 8) px.rect(rx0 + 8, ry, 51, 1, G[1]!, 255, 0.3);

    // Outer tread slot frame (the animated tread layer shows through from under the hull)
    const sx0 = Math.min(fx(6), fx(33));
    px.bevelPlate(sx0, 146, 28, 134, STEEL_RAMP, 2, 0.78, 16);
  }
  // Iconic black-and-cream checkerboard hazard plate on the lower right leg + red chevrons on the left leg.
  paintChecker(px, 226, 262, 9, 3, 6);
  paintChevrons(px, 36, 262, 60, 16, E.warnRed);

  // 11. Twin protruding forward armored rail-prongs from the inner arch corners.
  const prongL: Pt2[] = [[106, 206], [124, 218], [124, 266], [115, 287], [106, 287]];
  px.shadePoly(prongL, RAIL_RAMP, { baseHeight: 0.9, specPower: 22, camberX: 0.7, camberY: 0.2 });
  px.shadePoly(mirrorPts(prongL, HULL_W), RAIL_RAMP, { baseHeight: 0.9, specPower: 22, camberX: 0.7, camberY: 0.2 });
  for (const sx of [0, 1] as const) {
    const fx = (x: number): number => (sx === 0 ? x : HULL_W - x);
    px.panelSeam(fx(108), 232, fx(122), 232, RAIL_RAMP[0]!, RAIL_RAMP[4]!);
    px.panelSeam(fx(108), 258, fx(122), 258, RAIL_RAMP[0]!, RAIL_RAMP[4]!);
    px.rivet(fx(113), 224, E.rivet, RAIL_RAMP[0]!);
    px.rivet(fx(113), 244, E.rivet, RAIL_RAMP[0]!);
  }

  // 12. Carve the TRUE open hollow archway (transparent — harbor terrain scrolls visibly beneath).
  const archL = 108;
  const archR = 212;
  const crownCY = 214;
  const crownRX = 52;
  const crownRY = 38;
  const inArch = (x: number, y: number): boolean => {
    if (x < archL || x >= archR) return false;
    if (y >= crownCY) return true;
    const dx = (x + 0.5 - CX) / crownRX;
    const dy = (y + 0.5 - crownCY) / crownRY;
    return dx * dx + dy * dy <= 1;
  };
  for (let y = 170; y < HULL_H; y++) {
    for (let x = archL; x < archR; x++) {
      if (inArch(x, y)) px.clear(x, y);
    }
  }
  // Re-paint the prongs over the arch edge (they jut INTO the arch throat) and add the arch lip.
  px.shadePoly(prongL, RAIL_RAMP, { baseHeight: 0.9, specPower: 22, camberX: 0.7, camberY: 0.2 });
  px.shadePoly(mirrorPts(prongL, HULL_W), RAIL_RAMP, { baseHeight: 0.9, specPower: 22, camberX: 0.7, camberY: 0.2 });
  for (let y = 172; y < crownCY + 8; y++) {
    for (let x = archL; x < archR; x++) {
      if (inArch(x, y) || px.alphaAt(x, y) === 0) continue;
      if (inArch(x, y + 1) || inArch(x, y + 2)) {
        px.set(x, y, inArch(x, y + 1) ? G[0]! : T[4]!, 255, inArch(x, y + 1) ? 0.3 : 0.84);
      }
    }
  }

  // 13. Thin glowing crimson-orange sensor/laser bridge bar spanning the arch throat.
  for (let x = 124; x <= 196; x++) {
    px.set(x, 249, E.warnRed, 255, 0.6);
    px.set(x, 250, B.coreLight, 255, 0.7);
    px.set(x, 251, E.warnRed, 255, 0.6);
    px.setEmissive(x, 249, E.warnRed, 170);
    px.setEmissive(x, 250, B.coreHot, 240);
    px.setEmissive(x, 251, E.warnRed, 170);
  }
  for (const nx of [122, 198]) {
    px.dome(nx, 250, 4, 4, AMBER_CORE_RAMP, 0.92, 24, B.core);
  }

  px.outline(E.outline, 1, false);

  // 14. Punch the outer tread slots AFTER outlining so the animated tread layer shows cleanly.
  for (const side of [0, 1] as const) {
    const x0 = side === 0 ? 11 : HULL_W - 11 - 18;
    for (let y = 150; y < 276; y++) {
      for (let x = x0; x < x0 + 18; x++) px.clear(x, y);
    }
    // Dark inner lip so the tread reads as recessed
    for (let y = 150; y < 276; y++) {
      px.set(x0 - 1, y, E.outline, 255, 0.2);
      px.set(x0 + 18, y, E.outline, 255, 0.2);
    }
    for (let x = x0 - 1; x <= x0 + 18; x++) {
      px.set(x, 149, E.outline, 255, 0.2);
      px.set(x, 276, E.outline, 255, 0.2);
    }
  }

  return px.finalize('boss_c2_hull', GROUND, 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Animated outer caterpillar treads (2 frames, mirrored L/R, tight-cropped 28×132)
// ─────────────────────────────────────────────────────────────────────────────

function bakeTreads(includeNormals: boolean): BakedSprite2x[] {
  const W = 28;
  const H = 132;
  return ([0, 1] as const).map((frame) => {
    const px = new Px2x(W, H, includeNormals);
    const phase = frame * 4;
    for (let y = 0; y < H; y++) {
      const link = mod(y + phase, 8);
      for (let x = 0; x < W; x++) {
        let hex: number;
        let h = 0.4;
        if (x === 0 || x === W - 1 || y === 0 || y === H - 1) {
          hex = E.outline;
        } else if (x <= 3 || x >= W - 4) {
          // Side guide plates with bolt heads
          hex = link === 2 ? E.steelLight : x === 1 || x === W - 2 ? E.steelDeep : E.steelDark;
          h = 0.55;
        } else if (x >= 12 && x <= 15 && link >= 3 && link <= 5) {
          // Centre guide horns
          hex = link === 3 ? E.steelHi : link === 4 ? E.steelLight : E.steel;
          h = 0.85;
        } else if (link === 0) {
          hex = E.steelLight;
          h = 0.78;
        } else if (link === 1) {
          hex = E.steel;
          h = 0.66;
        } else if (link <= 4) {
          hex = E.treadLight;
          h = 0.45;
        } else {
          hex = link === 7 ? E.muzzle : E.tread;
          h = 0.3;
        }
        px.set(x, y, hex, 255, h);
      }
    }
    return px.finalize(`boss_c2_treads_${frame}`, GROUND, 0.5, 0.5, 2, includeNormals);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Upper shoulder twin-barrel rotary turrets (40×40, barrels point down = rotation 0)
// ─────────────────────────────────────────────────────────────────────────────

function bakeTurret(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40, includeNormals);
  const G = C2_GANTRY_RAMP;
  // Riveted traverse ring
  px.dome(19.5, 15.5, 16, 15, DRUM_RAMP, 0.7, 16);
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    px.rivet(19.5 + Math.cos(a) * 13.5, 15.5 + Math.sin(a) * 12.5, E.steelLight, E.steelDeep);
  }
  // Long twin barrels with muzzle brakes
  for (const bx of [13, 22]) {
    px.cylinder(bx, 18, 5, 21, 'vertical', STEEL_RAMP, 0.86, 22);
    px.cylinder(bx - 1, 31, 7, 4, 'vertical', DRUM_RAMP, 0.9, 22);
    px.rect(bx + 1, 37, 3, 2, E.muzzle, 255, 0.15);
  }
  // Gun mantlet block
  px.bevelPlate(10, 17, 20, 7, STEEL_RAMP, 2, 0.9, 20);
  // Faceted octagonal turret house + raised roof plate
  const house: Pt2[] = [[13, 3], [26, 3], [31, 8], [31, 16], [26, 21], [13, 21], [8, 16], [8, 8]];
  px.shadePoly(house, G, { baseHeight: 0.9, specPower: 20, camberX: 0.42, camberY: 0.36 });
  px.bevelPlate(13, 6, 14, 11, C2_TRIM_RAMP, 2, 0.95, 22);
  px.line(13, 3, 8, 8, G[4]!, 255, 1, 0.9);
  px.line(26, 21, 31, 16, G[0]!, 255, 1, 0.3);
  // Off-centre commander cupola + red sensor lamp (mirrored L/R)
  px.dome(mirror ? 14.5 : 24.5, 11, 3.5, 3.5, STEEL_RAMP, 0.98, 26);
  const lx = mirror ? 24 : 13;
  px.rect(lx, 13, 3, 2, E.warnRed, 255, 0.9);
  px.setEmissive(lx + 1, 13, E.warnRed, 220);
  for (const [rx, ry] of [[10, 15], [28, 15], [14, 5], [24, 5]] as const) px.rivet(rx, ry, E.rivet, G[0]!);
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_c2_turret_r' : 'boss_c2_turret_l', GROUND, 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Lower-leg armored rail-bunker pods (44×56, twin straight-down muzzles)
// ─────────────────────────────────────────────────────────────────────────────

function bakeRailPod(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 56, includeNormals);
  const G = C2_GANTRY_RAMP;
  // Rail runner shoes
  px.cylinder(1, 6, 4, 40, 'vertical', RAIL_RAMP, 0.82, 20);
  px.cylinder(39, 6, 4, 40, 'vertical', RAIL_RAMP, 0.82, 20);
  // Twin straight-down muzzles
  for (const bx of [12, 26]) {
    px.cylinder(bx, 38, 6, 16, 'vertical', STEEL_RAMP, 0.86, 22);
    px.rect(bx + 1, 52, 4, 2, E.muzzle, 255, 0.15);
  }
  // Armored octagonal pod body
  const body: Pt2[] = [[10, 2], [34, 2], [40, 8], [40, 38], [34, 44], [10, 44], [4, 38], [4, 8]];
  px.shadePoly(body, G, { baseHeight: 0.88, specPower: 18, camberX: 0.66, camberY: 0.4 });
  // Raised armored face with heat-sink louvers
  px.bevelPlate(11, 8, 22, 20, STEEL_RAMP, 2, 0.92, 22);
  for (let ly = 11; ly < 26; ly += 4) {
    px.rect(14, ly, 16, 1, E.steelDeep, 255, 0.3);
    px.rect(14, ly + 1, 16, 1, E.steelHi, 255, 0.8);
  }
  // Vent lamp
  px.dome(22, 34, 4, 3, HEAT_RAMP, 0.8, 18, B.coreDark);
  // Outer hazard stripe
  const hx = mirror ? 35 : 6;
  for (let y = 10; y < 36; y++) {
    for (let x = 0; x < 3; x++) {
      const band = (((y + x) >> 2) & 1) === 0;
      px.set(hx + x, y, band ? E.hazard : E.outline, 255, band ? 0.86 : 0.4);
    }
  }
  for (const [rx, ry] of [[9, 5], [33, 5], [9, 40], [33, 40]] as const) px.rivet(rx, ry, E.rivet, G[0]!);
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_c2_tread_armor_r' : 'boss_c2_tread_armor_l', GROUND, 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Forward crimson armored tracked missile-crawler (76×72, wedge bow points down toward the player)
// ─────────────────────────────────────────────────────────────────────────────

function bakeCrawler(includeNormals: boolean): BakedSprite2x {
  const W = 76;
  const H = 72;
  const px = new Px2x(W, H, includeNormals);
  const RED = C9_CRIMSON_RAMP;
  const RED_HI = C10_CRIMSON_RAMP;

  // Twin dark armored caterpillar tracks (left & right)
  for (const tx of [2, W - 17]) {
    for (let y = 6; y < 62; y++) {
      const taper = y > 54 ? y - 54 : 0;
      for (let x = tx + (tx < 10 ? taper : 0); x < tx + 15 - (tx < 10 ? 0 : taper); x++) {
        const link = mod(y, 5);
        const edge = x === tx || x === tx + 14;
        const hex = edge ? E.steelDeep : link === 0 ? E.steelLight : link === 1 ? E.steel : link === 4 ? E.muzzle : E.tread;
        px.set(x, y, hex, 255, link <= 1 ? 0.7 : 0.35);
      }
    }
    // Outer fender lip
    const fx = tx < 10 ? tx : tx + 14;
    px.line(fx, 6, fx, 54, E.steelDark, 255, 1, 0.5);
  }

  // Main wedge hull (pointed bow toward +y)
  const hull: Pt2[] = [[18, 3], [58, 3], [63, 10], [62, 46], [38, 71], [14, 46], [13, 10]];
  px.shadePoly(hull, RED, { baseHeight: 0.8, specPower: 18, camberX: 0.62, camberY: 0.32 });
  // Layered sloped upper glacis plate
  const glacis: Pt2[] = [[21, 9], [55, 9], [58, 38], [38, 58], [18, 38]];
  px.shadePoly(glacis, RED_HI, { baseHeight: 0.9, specPower: 24, camberX: 0.7, camberY: 0.42 });
  px.line(21, 9, 18, 38, RED[1]!, 255, 1, 0.4);
  px.line(18, 38, 38, 58, RED[0]!, 255, 1, 0.35);
  px.line(58, 38, 38, 58, RED[0]!, 255, 1, 0.35);
  px.line(22, 10, 54, 10, RED[4]!, 255, 1, 0.9);
  // Side skirt panel seams
  px.panelSeam(16, 14, 16, 42, RED[0]!, RED[3]!);
  px.panelSeam(59, 14, 59, 42, RED[0]!, RED[3]!);

  // Rear engine grille + twin exhaust stubs
  px.rect(24, 4, 28, 5, B.charDeep, 255, 0.2);
  for (let gx = 25; gx < 51; gx += 3) px.rect(gx, 5, 2, 3, E.steelDark, 255, 0.5);
  for (const ex of [26, 46]) {
    px.cylinder(ex, 0, 5, 5, 'vertical', DRUM_RAMP, 0.8, 18);
    px.set(ex + 2, 0, B.coreDark, 255, 0.4);
    px.setEmissive(ex + 2, 0, B.core, 160);
  }

  // Glowing gold sensor eye in a dark armored ring
  px.dome(38, 27, 9, 9, DRUM_RAMP, 0.85, 20);
  px.dome(38, 27, 6.5, 6.5, [B.charDeep, E.steelDeep, E.steelDark], 0.4, 8);
  px.dome(38, 27, 4.5, 4.5, C7_GOLD_RAMP, 0.98, 28, FX.flashCream);
  px.set(36, 25, FX.flashWhite, 255, 1);

  // Layered side sponson plates over the track fronts + armored spine ridge
  for (const side of [0, 1] as const) {
    const m = (pts: readonly Pt2[]): Pt2[] => (side === 0 ? [...pts] : mirrorPts(pts, W - 1));
    px.shadePoly(m([[13, 40], [21, 44], [30, 60], [24, 62], [12, 50]]), RED, { baseHeight: 0.84, specPower: 18, camberX: 0.5 });
    px.line(side === 0 ? 14 : W - 15, 41, side === 0 ? 25 : W - 26, 61, RED[4]!, 255, 1, 0.9);
    // Side intake vents
    for (let vy = 16; vy < 34; vy += 4) px.rect(side === 0 ? 17 : W - 21, vy, 4, 2, RED[0]!, 255, 0.3);
  }
  px.line(38, 37, 38, 57, RED_HI[4]!, 255, 1, 0.92);
  px.line(39, 37, 39, 56, RED[1]!, 255, 1, 0.4);
  px.panelSeam(24, 15, 52, 15, RED[0]!, RED_HI[3]!);

  // Twin amber missile ports flanking the bow
  for (const mx of [27, 45]) {
    px.rect(mx, 38, 5, 9, B.charDeep, 255, 0.15);
    px.rect(mx + 1, 39, 3, 2, B.coreLight, 255, 0.85);
    px.rect(mx + 1, 41, 3, 3, B.core, 255, 0.75);
    px.rect(mx + 1, 44, 3, 2, B.coreDark, 255, 0.6);
    px.setEmissive(mx + 2, 40, B.coreLight, 230);
    px.setEmissive(mx + 2, 42, B.core, 200);
  }

  // Steel ram blade on the bow tip
  px.shadePoly([[33, 60], [43, 60], [38, 70]], STEEL_RAMP, { baseHeight: 0.92, specPower: 24 });
  for (const [rx, ry] of [[17, 8], [58, 8], [16, 42], [59, 42], [30, 52], [45, 52]] as const) {
    px.rivet(rx, ry, RED[4]!, RED[0]!);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c2_crawler', GROUND, 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Compact split hulk (184×172) — broken twin leg stumps + collapsed bridge shards
// ─────────────────────────────────────────────────────────────────────────────

function bakeHulk(includeNormals: boolean): BakedSprite2x {
  const W = 184;
  const H = 172;
  const px = new Px2x(W, H, includeNormals);
  const remnant: MaterialRamp = [B.charDeep, C2_GANTRY_RAMP[0]!, C2_GANTRY_RAMP[1]!, C2_GANTRY_RAMP[2]!, C2_GANTRY_RAMP[3]!];
  for (const side of [0, 1] as const) {
    const m = (pts: readonly Pt2[]): Pt2[] => (side === 0 ? [...pts] : mirrorPts(pts, W));
    // Broken leg stump
    px.shadePoly(m([[6, 30], [14, 22], [58, 22], [64, 30], [64, 150], [58, 166], [14, 166], [6, 156]]), CHAR_RAMP, {
      baseHeight: 0.7,
      specPower: 10,
      camberX: 0.6,
    });
    // Scorched olive livery remnant panel
    px.shadePoly(m([[12, 40], [52, 36], [56, 110], [16, 118]]), remnant, { baseHeight: 0.74, specPower: 12 });
    // Collapsed bridge shard (jagged inner edge)
    px.shadePoly(m([[60, 26], [86, 20], [80, 40], [88, 58], [78, 76], [84, 96], [62, 104]]), CHAR_RAMP, {
      baseHeight: 0.66,
      specPower: 10,
    });
    // Toppled drum stump
    const dx = side === 0 ? 8 : W - 8 - 48;
    px.cylinder(dx, 6, 48, 20, 'horizontal', [B.charDeep, B.char, B.charLight, E.steelDark, E.steel], 0.7, 14);
    px.line(dx + (side === 0 ? 40 : 2), 6, dx + (side === 0 ? 46 : 8), 25, B.charDeep, 255, 2);
    // Snapped rail prong
    px.shadePoly(m([[64, 112], [74, 118], [72, 140], [64, 144]]), RAIL_RAMP, { baseHeight: 0.8, specPower: 16 });
    // Twisted rebar
    const rx = side === 0 ? 70 : W - 70;
    px.line(rx, 58, rx + (side === 0 ? 14 : -14), 50, E.steelDark, 255, 2);
    px.line(rx, 58, rx + (side === 0 ? 14 : -14), 50, E.steelLight, 255, 1);
    px.line(rx - (side === 0 ? 4 : -4), 84, rx + (side === 0 ? 12 : -12), 92, E.steelLight, 255, 1);
    // Leg seams & rivets
    for (let ry = 50; ry < 160; ry += 22) {
      px.panelSeam(side === 0 ? 10 : W - 60, ry, side === 0 ? 60 : W - 10, ry, B.charDeep, E.steelDark);
      px.rivet(side === 0 ? 10 : W - 12, ry + 6, E.steelLight, B.charDeep);
    }
  }
  paintScorch(px, 36, 70, 18, 2401, true);
  paintScorch(px, W - 36, 120, 18, 2402, true);
  paintScorch(px, 72, 40, 12, 2403, true);
  paintScorch(px, W - 72, 80, 12, 2404, true);
  paintCrack(px, 14, 130, 56, 152, 2405, E.steel, true);
  paintCrack(px, W - 14, 46, W - 52, 70, 2406, E.steel, true);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c2_hulk_split', GROUND, 0.5, 0.5, 2, includeNormals);
}

export function bakeBossC2Gantry(includeNormals: boolean): BakedSprite2x[] {
  const scarHi = C2_GANTRY_RAMP[4]!;
  return [
    bakeHull(includeNormals),
    bakeHulk(includeNormals),
    ...bakeTreads(includeNormals),
    bakeGenericScar('boss_c2_hull_scar_1', 92, 164, 1, scarHi, 210, GROUND, includeNormals),
    bakeGenericScar('boss_c2_hull_scar_2', 92, 164, 2, scarHi, 210, GROUND, includeNormals),
    bakeGenericScar('boss_c2_hull_scar_3', 92, 164, 3, scarHi, 210, GROUND, includeNormals),
    bakeTurret(false, includeNormals),
    bakeTurret(true, includeNormals),
    bakeRailPod(false, includeNormals),
    bakeRailPod(true, includeNormals),
    bakeCrawler(includeNormals),
    bakeGenericTurretWreck('boss_c2_turret_wreck', 38, 38, 0, scarHi, 220, GROUND, includeNormals),
    bakeGenericTurretWreck('boss_c2_turret_wreck_1', 38, 38, 1, scarHi, 221, GROUND, includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c2',
      w: 60,
      h: 56,
      shutterW: 26,
      shutterH: 48,
      frameRamp: STEEL_RAMP,
      shutterRamp: C2_TRIM_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: GROUND,
      seed: 230,
      includeNormals,
    }),
  ];
}
