/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 4 Boss: Twin-Hull Desert Leviathan (`260×150`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Strictly matches LOCKED dimensions & dual-core / hardpoint sockets:
 *  - Hull & split hulk: `260×150` 2× (= logical `130×75`), twin desert catamaran sand-cruiser
 *    hulls joined by a heavy armored cross-bridge
 *  - Tight-cropped single-side animated sand-treads: `36×140` 2× (mirrored L/R under hulls)
 *  - Tight-cropped half-hull progressive battle scars: `88×130` 2× (mirrored L/R)
 *  - **Dual independent reactor cores** at logical `(-34, 0)` & `(+34, 0)` → 2× `(62, 75)` & `(198, 75)`
 *    using `52×48` core bay/locked/exposed (with emissive!) + `22×40` twin blast shutters
 *  - 4 desert heavy turrets at logical `(±46, ±18)` → 2× `(38, 111)`, `(38, 39)`, `(222, 111)`, `(222, 39)`
 */
import { BOSS_S1, ENEMY, FX, GROUND_FX } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp } from './px2x';

const E = ENEMY;
const B = BOSS_S1;

export const BOSS_S4_HULL_SIZE_2X = [260, 150] as const;
export const BOSS_S4_CORE_CENTERS_2X = {
  left: [62, 75],
  right: [198, 75],
} as const;
export const BOSS_S4_TREAD_SIZE_2X = [36, 140] as const;
export const BOSS_S4_SCAR_SIZE_2X = [88, 130] as const;

export const BOSS_S4_TURRET_SOCKETS_2X = {
  turret_fl: [38, 111],
  turret_rl: [38, 39],
  turret_fr: [222, 111],
  turret_rr: [222, 39],
} as const;

// Audited Palette-Law & 4-CVD-safe desert sand-cruiser bronze/ochre + solar-gold reactor ramps
const DESERT_HULL_RAMP: MaterialRamp = [0x453720, E.tanDark, E.tan, E.tanLight, E.tanHi];
const BRONZE_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const SHUTTER_RAMP: MaterialRamp = [0x3d301d, E.tanDark, E.brass, E.brassLight, E.brassHi];
const SOLAR_CORE_RAMP: MaterialRamp = [B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot, B.coreWhite];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function paintScorch(px: Px2x, cx: number, cy: number, r: number, seed: number, withEmber: boolean): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!px.inBounds(x, y)) continue;
      const u = Math.hypot(x - cx, y - cy) / Math.max(1, r) + (hash2d(x >> 1, y >> 1, seed) - 0.5) * 0.28;
      if (u > 1) continue;
      if (u < 0.24 && withEmber) {
        px.set(x, y, B.emberDim, 255, 0.35);
        if (u < 0.14) {
          px.set(x, y, B.coreDark, 255, 0.42);
          px.setEmissive(x, y, B.core, 210);
        }
      } else if (u < 0.52) {
        px.set(x, y, B.charDeep, 235, 0.28);
      } else if (u < 0.76) {
        px.set(x, y, B.char, 195, 0.36);
      } else {
        px.set(x, y, GROUND_FX.scorchAsh, 130, 0.44);
      }
    }
  }
}

function paintCrack(px: Px2x, x0: number, y0: number, x1: number, y1: number, seed: number, ember = false): void {
  const steps = 6;
  let px0 = x0;
  let py0 = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const jx = i === steps ? 0 : (hash2d(i, seed, 61) - 0.5) * 8;
    const jy = i === steps ? 0 : (hash2d(seed, i, 62) - 0.5) * 8;
    const px1 = x0 + (x1 - x0) * t + jx;
    const py1 = y0 + (y1 - y0) * t + jy;
    px.line(px0 + 1, py0 + 1, px1 + 1, py1 + 1, E.tanHi, 220, 1);
    px.line(px0, py0, px1, py1, B.charDeep, 255, 2);
    if (ember && i >= 2 && i <= 4) {
      px.line(px0, py0, px1, py1, B.emberDim, 255, 1);
      px.setEmissive(Math.round(px0), Math.round(py0), B.coreDark, 180);
    }
    px0 = px1;
    py0 = py1;
  }
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(260, 150);

  // Twin catamaran desert sand-cruiser hulls (left: x = 22..98, right: x = 162..238)
  // Outer sand-tread wells stay open at x = 0..21 & 239..259 so animated `boss_s4_treads_{0..3}`
  // show cleanly beneath the flared desert fenders!
  for (const hx of [22, 162]) {
    px.bevelPlate(hx, 10, 76, 130, DESERT_HULL_RAMP, 4, 0.78, 16);
    // Flared outer bronze sand-skirt armor
    px.bevelPlate(hx + 3, 14, 70, 16, BRONZE_RAMP, 2, 0.84, 18);
    // Sloped front desert sand-plow prow
    px.bevelPlate(hx + 2, 134, 72, 12, STEEL_RAMP, 2, 0.82, 20);
    // Twin hull headlamps
    px.rect(hx + 12, 138, 5, 3, FX.flashCream, 255, 0.94);
    px.rect(hx + 59, 138, 5, 3, FX.flashCream, 255, 0.94);
    px.setEmissive(hx + 14, 139, FX.flashCream, 220);
    px.setEmissive(hx + 61, 139, FX.flashCream, 220);
    // Hazard stripes along inner prow
    for (let i = 0; i < 10; i++) {
      const col = ((i >> 1) & 1) === 0 ? E.hazard : E.outline;
      px.rect(hx + 24 + i * 3, 135, 3, 3, col, 255, 0.86);
    }
    // Panel seams & rivets
    px.panelSeam(hx + 4, 52, hx + 71, 52, E.tanDark, E.tanHi);
    px.panelSeam(hx + 4, 98, hx + 71, 98, E.tanDark, E.tanHi);
    for (let y = 18; y <= 126; y += 18) {
      px.rivet(hx + 5, y, E.rivet, E.tanDark);
      px.rivet(hx + 69, y, E.rivet, E.tanDark);
    }
  }

  // Heavy central armored catamaran cross-bridge spanning x = 96..164, y = 46..104
  px.bevelPlate(96, 46, 68, 58, STEEL_RAMP, 3, 0.84, 18);
  px.bevelPlate(104, 54, 52, 42, BRONZE_RAMP, 2, 0.88, 20);
  // Central solar-collector conduit ribs linking left & right reactors
  for (let y = 60; y <= 88; y += 7) {
    px.bevelPlate(98, y, 64, 3, STEEL_RAMP, 1, 0.9, 22);
  }
  px.dome(130, 75, 9.5, 9.5, DESERT_HULL_RAMP, 0.92, 22);
  px.dome(130, 75, 4.5, 4.5, STEEL_RAMP, 0.96, 24);

  // 4 Recessed desert heavy turret sockets at BOSS_S4_TURRET_SOCKETS_2X
  for (const [sx, sy] of Object.values(BOSS_S4_TURRET_SOCKETS_2X)) {
    px.dome(sx, sy, 20, 20, [E.tanDark, E.steelDeep, E.steelDark, E.steel], 0.8, 18);
    for (let y = sy - 16; y <= sy + 16; y++) {
      for (let x = sx - 16; x <= sx + 16; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d <= 15.5) px.set(x, y, d > 13 ? E.tanDark : E.muzzle, 255, 0.2);
      }
    }
  }

  // Dual recessed core bays centered at (62, 75) and (198, 75) — 52×48 bays
  for (const [cx, cy] of [BOSS_S4_CORE_CENTERS_2X.left, BOSS_S4_CORE_CENTERS_2X.right]) {
    px.bevelPlate(cx - 28, cy - 26, 56, 52, STEEL_RAMP, 3, 0.86, 18);
    px.rect(cx - 26, cy - 24, 52, 48, B.coreFrame, 255, 0.35);
    px.rect(cx - 24, cy - 22, 48, 44, B.charDeep, 255, 0.18);
  }

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s4_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeSandTreads(frame: 0 | 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [tw, th] = BOSS_S4_TREAD_SIZE_2X; // 36×140 wide desert sand-grouser treads
  const px = new Px2x(tw, th);
  const phase = frame * 2;
  for (let y = 0; y < th; y++) {
    const link = mod(y + phase, 8);
    const isCap = y === 0 || y === th - 1;
    for (let x = 0; x < tw; x++) {
      const isRail = x <= 2 || x >= tw - 3;
      let hex: number;
      if (isCap) {
        hex = E.outline;
      } else if (isRail) {
        hex = x === 0 || x === tw - 1 ? E.outline : E.tanDark;
      } else if (link === 0) {
        hex = E.tanLight;
      } else if (link === 1) {
        hex = E.tan;
      } else if (link === 2) {
        hex = E.steelDark;
      } else if (link <= 4) {
        hex = E.treadLight;
      } else {
        hex = E.tread;
      }
      px.set(x, y, hex, 255, link < 2 ? 0.78 : 0.42);
    }
  }
  return px.finalize(`boss_s4_treads_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeScar(level: 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [sw, sh] = BOSS_S4_SCAR_SIZE_2X;
  const px = new Px2x(sw, sh);
  paintScorch(px, 28, 56, 13, 451, false);
  paintCrack(px, 14, 48, 50, 62, 41, false);
  if (level >= 2) {
    paintScorch(px, 58, 22, 14, 452, true);
    paintScorch(px, 50, 102, 15, 453, true);
    paintCrack(px, 12, 88, 48, 114, 42, true);
  }
  if (level >= 3) {
    paintScorch(px, 72, 82, 15, 454, true);
    paintScorch(px, 34, 96, 15, 455, true);
    paintCrack(px, 52, 38, 16, 14, 43, true);
    paintCrack(px, 52, 90, 14, 120, 44, true);
  }
  return px.finalize(`boss_s4_hull_scar_${level}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHulkSplit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(260, 150);
  // Twin snapped-apart blackened catamaran hulls (cross-bridge sheared clean down x = 114..146!)
  px.bevelPlate(18, 12, 92, 126, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(150, 12, 92, 126, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(24, 20, 24, 108, [B.charDeep, 0x453720, E.tanDark], 2, 0.7, 10);
  px.bevelPlate(212, 20, 24, 108, [B.charDeep, 0x453720, E.tanDark], 2, 0.7, 10);
  // Broken cross-bridge girders jutting into the snapped center
  for (const [x0, y0, x1, y1] of [
    [106, 54, 124, 60],
    [136, 58, 154, 52],
    [104, 88, 122, 84],
    [138, 92, 154, 96],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelLight, 255, 1);
  }
  paintScorch(px, BOSS_S4_CORE_CENTERS_2X.left[0], BOSS_S4_CORE_CENTERS_2X.left[1], 16, 481, true);
  paintScorch(px, BOSS_S4_CORE_CENTERS_2X.right[0], BOSS_S4_CORE_CENTERS_2X.right[1], 16, 482, true);
  for (const [sx, sy] of Object.values(BOSS_S4_TURRET_SOCKETS_2X)) {
    paintScorch(px, sx, sy, 14, sx + sy, true);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s4_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDesertTurret(id: string, twinHeavy: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(38, 38);
  if (twinHeavy) {
    for (const bx of [11, 21]) {
      px.cylinder(bx, 16, 4.8, 19, 'vertical', STEEL_RAMP, 0.82, 22);
      px.bevelPlate(bx - 0.5, 31, 5.8, 4, BRONZE_RAMP, 1, 0.88, 22);
    }
    px.bevelPlate(6, 5, 26, 17, DESERT_HULL_RAMP, 3, 0.88, 18);
    px.dome(18.5, 13, 8.8, 7.6, BRONZE_RAMP, 0.92, 22);
  } else {
    // Solar-beam siege turret with brass focusing fins
    px.cylinder(15.5, 15, 6.8, 20, 'vertical', STEEL_RAMP, 0.84, 24);
    px.bevelPlate(12, 22, 14, 3, BRONZE_RAMP, 1, 0.9, 24);
    px.bevelPlate(12, 29, 14, 3, BRONZE_RAMP, 1, 0.9, 24);
    px.dome(18.5, 12.5, 11.2, 9.8, DESERT_HULL_RAMP, 0.9, 20);
    px.dome(18.5, 12.5, 4.8, 4.2, BRONZE_RAMP, 0.95, 24);
  }
  px.rivet(8, 8, E.rivet, E.tanDark);
  px.rivet(28, 8, E.rivet, E.tanDark);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L2_GroundUnits', 0.5, 0.45, 2, includeNormals);
}

function bakeTurretWreck(variant: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  const c = 17.5;
  px.dome(c, c, 14.0, 14.0, CHAR_RAMP, 0.68, 12);
  paintScorch(px, c, c, 11.0, 470 + variant, true);
  px.line(8 + variant * 2, 11, 26, 22, E.steelLight, 255, 2);
  px.line(25, 10 + variant * 3, 10, 26, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize(variant === 0 ? 'boss_s4_turret_wreck' : 'boss_s4_turret_wreck_1', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function paintCoreFrame(px: Px2x): void {
  px.bevelPlate(0, 0, 52, 48, STEEL_RAMP, 3, 0.82, 18);
  px.rect(4, 4, 44, 40, B.charDeep, 255, 0.2);
  for (const [rx, ry] of [
    [2, 2],
    [47, 2],
    [2, 43],
    [47, 43],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }
}

function paintSolarCore(px: Px2x): void {
  const cx = 25.5;
  const cy = 23.5;
  px.dome(cx, cy, 17.5, 16.5, BRONZE_RAMP, 0.84, 22);
  for (let y = Math.floor(cy - 14); y <= Math.ceil(cy + 14); y++) {
    for (let x = Math.floor(cx - 15); x <= Math.ceil(cx + 15); x++) {
      const dx = (x - cx) / 14.5;
      const dy = (y - cy) / 13.5;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const rays = Math.cos(Math.atan2(dy, dx) * 6) * 0.11 * r;
      const heat = Math.max(0, Math.min(1, 1.05 - r * 0.9 + rays));
      const hex = pickRampHex(SOLAR_CORE_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.65 + nz * 0.35, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.52) * 255)));
    }
  }
  px.dome(cx - 1, cy - 1, 4.0, 3.6, [B.coreLight, B.coreHot, B.coreWhite], 0.98, 28, B.coreWhite);
}

function paintDesertShutterLeaf(px: Px2x, ox: number, oy: number, side: 'left' | 'right', width: number, height: number): void {
  px.bevelPlate(ox, oy, width, height, SHUTTER_RAMP, 2, 0.86, 18);
  const edgeX = side === 'left' ? ox + width - 4 : ox + 1;
  for (let y = 3; y < height - 3; y++) {
    for (let dx = 0; dx < 3; dx++) {
      const band = (((y + (side === 'left' ? dx : -dx)) >> 2) & 1) === 0;
      px.set(edgeX + dx, oy + y, band ? E.hazard : E.outline, 255, 0.88);
    }
  }
  const clampX = side === 'left' ? ox + width - 6 : ox;
  px.bevelPlate(clampX, oy + Math.floor(height / 2) - 4, 6, 8, DESERT_HULL_RAMP, 1, 0.92, 20);
  px.rivet(ox + 3, oy + 3, E.rivet, E.tanDark);
  px.rivet(ox + width - 5, oy + height - 5, E.rivet, E.tanDark);
}

export function bakeBossS4Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const coreBay = new Px2x(52, 48);
  paintCoreFrame(coreBay);
  paintSolarCore(coreBay);

  const coreLocked = new Px2x(52, 48);
  paintCoreFrame(coreLocked);
  paintDesertShutterLeaf(coreLocked, 4, 4, 'left', 22, 40);
  paintDesertShutterLeaf(coreLocked, 26, 4, 'right', 22, 40);
  coreLocked.line(25, 4, 25, 43, E.outline, 255, 2);

  const coreExposed = new Px2x(52, 48);
  paintCoreFrame(coreExposed);
  coreExposed.bevelPlate(4, 4, 5, 40, SHUTTER_RAMP, 1, 0.88, 16);
  coreExposed.bevelPlate(43, 4, 5, 40, SHUTTER_RAMP, 1, 0.88, 16);
  paintSolarCore(coreExposed);

  const shL = new Px2x(22, 40);
  paintDesertShutterLeaf(shL, 0, 0, 'left', 22, 40);
  const shR = new Px2x(22, 40);
  paintDesertShutterLeaf(shR, 0, 0, 'right', 22, 40);

  const sprites: BakedSprite2x[] = [
    bakeHull(includeNormals),
    bakeSandTreads(0, includeNormals),
    bakeSandTreads(1, includeNormals),
    bakeSandTreads(2, includeNormals),
    bakeSandTreads(3, includeNormals),
    bakeScar(1, includeNormals),
    bakeScar(2, includeNormals),
    bakeScar(3, includeNormals),
    bakeHulkSplit(includeNormals),
    bakeDesertTurret('boss_s4_turret_fl', true, includeNormals),
    bakeDesertTurret('boss_s4_turret_fr', true, includeNormals),
    bakeDesertTurret('boss_s4_turret_rl', false, includeNormals),
    bakeDesertTurret('boss_s4_turret_rr', false, includeNormals),
    bakeTurretWreck(0, includeNormals),
    bakeTurretWreck(1, includeNormals),
    coreBay.finalize('boss_s4_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shL.finalize('boss_s4_shutter_left', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shR.finalize('boss_s4_shutter_right', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    coreLocked.finalize('boss_s4_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    coreExposed.finalize('boss_s4_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
  ];

  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}
