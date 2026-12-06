/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 5 Boss: Cryo-Carrier Vanguard (`240×160`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Strictly matches LOCKED dimensions & hardpoint sockets:
 *  - Hull & split hulk: `240×160` 2× (= logical `120×80`), heavy arctic ice-crawler carrier hull
 *  - Tight-cropped single-side animated cryo-treads/skis: `34×148` 2× (mirrored L/R under hull)
 *  - Tight-cropped half-hull progressive battle scars: `82×136` 2× (mirrored L/R)
 *  - 4 cryo-turrets at logical `(±34, 18)` & `(±34, -18)` → 2× `(52, 116)`, `(188, 116)`, `(52, 44)`, `(188, 44)`
 *  - 2 cryo-emitter pylons at logical `(±18, -22)` → 2× `(84, 36)`, `(156, 36)`
 *  - Frost-shutter reactor bay + glowing cyan-ice core (with emissive!) at `(0, 0)` → 2× `(120, 80)`
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;

export const BOSS_S5_HULL_SIZE_2X = [240, 160] as const;
export const BOSS_S5_CORE_CENTER_2X = [120, 80] as const;
export const BOSS_S5_TREAD_SIZE_2X = [34, 148] as const;
export const BOSS_S5_SCAR_SIZE_2X = [82, 136] as const;

export const BOSS_S5_HARDPOINT_SOCKETS_2X = {
  turret_fl: [52, 116],
  turret_fr: [188, 116],
  turret_rl: [52, 44],
  turret_rr: [188, 44],
  pylon_l: [84, 36],
  pylon_r: [156, 36],
} as const;

// Audited Palette-Law & 4-CVD/HC-safe arctic ice-crawler + glowing cyan-ice reactor ramps
const ARCTIC_ARMOR_RAMP: MaterialRamp = [0x243340, 0x354a5c, 0x4b667d, 0x6b89a0, 0x9ab5c8];
const FROST_DECK_RAMP: MaterialRamp = [0x2e414d, 0x455e6e, 0x638294, 0x89a9ba, 0xb8d4e0];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const SHUTTER_RAMP: MaterialRamp = [0x202d38, 0x344959, 0x4e6a7e, 0x7394ab, 0xa2c0d4];
const CRYO_CORE_RAMP: MaterialRamp = [0x0c445c, 0x15779c, 0x26b4db, 0x6ee6ff, 0xc8fbff, 0xffffff];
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
      if (u < 0.22 && withEmber) {
        px.set(x, y, B.emberDim, 255, 0.34);
        if (u < 0.12) {
          px.set(x, y, 0x26b4db, 255, 0.42);
          px.setEmissive(x, y, 0x6ee6ff, 200);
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

function paintCrack(px: Px2x, x0: number, y0: number, x1: number, y1: number, seed: number, glow = false): void {
  const steps = 6;
  let px0 = x0;
  let py0 = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const jx = i === steps ? 0 : (hash2d(i, seed, 81) - 0.5) * 8;
    const jy = i === steps ? 0 : (hash2d(seed, i, 82) - 0.5) * 8;
    const px1 = x0 + (x1 - x0) * t + jx;
    const py1 = y0 + (y1 - y0) * t + jy;
    px.line(px0 + 1, py0 + 1, px1 + 1, py1 + 1, 0x9ab5c8, 220, 1);
    px.line(px0, py0, px1, py1, B.charDeep, 255, 2);
    if (glow && i >= 2 && i <= 4) {
      px.line(px0, py0, px1, py1, 0x26b4db, 255, 1);
    }
    px0 = px1;
    py0 = py1;
  }
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(240, 160);

  // Heavy icebreaker crawler carrier hull silhouette (open tread wells x = 0..21 & 219..239)
  const hull: Pt2[] = [
    [28, 12],
    [211, 12],
    [224, 28],
    [224, 126],
    [206, 146],
    [154, 155],
    [85, 155],
    [33, 146],
    [15, 126],
    [15, 28],
  ];
  px.shadePoly(hull, ARCTIC_ARMOR_RAMP, { baseHeight: 0.74, specPower: 18, camberX: 0.42, camberY: 0.3 });

  // Armored frosted upper glacis deck & flared snow-fender sponsons
  px.bevelPlate(24, 20, 192, 120, FROST_DECK_RAMP, 4, 0.8, 18);
  px.bevelPlate(18, 30, 18, 100, ARCTIC_ARMOR_RAMP, 3, 0.82, 18);
  px.bevelPlate(204, 30, 18, 100, ARCTIC_ARMOR_RAMP, 3, 0.82, 18);

  // Panel seams, coolant pipes & rivets
  for (let y = 34; y <= 128; y += 24) {
    px.panelSeam(28, y, 211, y, 0x243340, 0x9ab5c8);
  }
  for (const bx of [76, 164]) {
    px.panelSeam(bx, 22, bx, 138, 0x243340, 0x9ab5c8);
    // Frosted cryo-coolant manifold pipes feeding central reactor
    px.rect(bx - 1, 56, 3, 48, 0x26b4db, 255, 0.86);
  }
  for (let y = 36; y <= 122; y += 14) {
    px.rivet(22, y, E.rivet, 0x243340);
    px.rivet(216, y, E.rivet, 0x243340);
  }

  // Rear armored command bridge & heat-exchanger louvers (y = 14..32)
  px.bevelPlate(72, 14, 96, 18, STEEL_RAMP, 3, 0.88, 20);
  px.bevelPlate(100, 16, 40, 12, ARCTIC_ARMOR_RAMP, 2, 0.94, 22);
  px.bevelPlate(106, 23, 28, 4, [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi], 1, 0.96, 26);

  // Forward armored ice-plow ram prow & hazard chevron markings
  px.bevelPlate(68, 138, 104, 14, STEEL_RAMP, 2, 0.84, 20);
  for (let i = 0; i < 14; i++) {
    const col = ((i >> 1) & 1) === 0 ? E.hazard : E.outline;
    px.rect(74 + i * 2, 140, 2, 4, col, 255, 0.85);
    px.rect(164 - i * 2, 140, 2, 4, col, 255, 0.85);
  }
  for (const lx of [58, 174]) {
    px.bevelPlate(lx, 136, 8, 5, STEEL_RAMP, 1, 0.86, 18);
    px.rect(lx + 2, 137, 4, 3, FX.flashCream, 255, 0.94);
    px.setEmissive(lx + 3, 138, FX.flashCream, 220);
  }

  // 4 Cryo-Turret sockets + 2 Emitter Pylon sockets matching BOSS_S5_HARDPOINT_SOCKETS_2X
  for (const key of ['turret_fl', 'turret_fr', 'turret_rl', 'turret_rr'] as const) {
    const [sx, sy] = BOSS_S5_HARDPOINT_SOCKETS_2X[key];
    px.dome(sx, sy, 18.5, 18.5, [0x243340, E.steelDeep, E.steelDark, E.steel], 0.78, 18);
    for (let y = sy - 15; y <= sy + 15; y++) {
      for (let x = sx - 15; x <= sx + 15; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d <= 14.5) px.set(x, y, d > 12 ? 0x243340 : E.muzzle, 255, 0.2);
      }
    }
  }
  for (const key of ['pylon_l', 'pylon_r'] as const) {
    const [sx, sy] = BOSS_S5_HARDPOINT_SOCKETS_2X[key];
    px.dome(sx, sy, 14, 14, [0x243340, E.steelDeep, E.steelDark, E.steel], 0.8, 16);
    for (let y = sy - 11; y <= sy + 11; y++) {
      for (let x = sx - 11; x <= sx + 11; x++) {
        if (Math.hypot(x - sx, y - sy) <= 10.5) px.set(x, y, E.muzzle, 255, 0.2);
      }
    }
  }

  // Central frost-shutter reactor bay recess centered at (120, 80) — 60×52 bay
  px.bevelPlate(86, 50, 68, 60, STEEL_RAMP, 3, 0.86, 20);
  px.rect(90, 54, 60, 52, B.coreFrame, 255, 0.35);
  px.rect(92, 56, 56, 48, B.charDeep, 255, 0.18);

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s5_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCryoTreads(frame: 0 | 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [tw, th] = BOSS_S5_TREAD_SIZE_2X; // 34×148 spiked ice-crawler skis/treads
  const px = new Px2x(tw, th);
  const phase = frame * 2;
  for (let y = 0; y < th; y++) {
    const link = mod(y + phase, 8);
    const isCap = y === 0 || y === th - 1;
    for (let x = 0; x < tw; x++) {
      const isSkiRail = x <= 2 || x >= tw - 3;
      let hex: number;
      if (isCap) {
        hex = E.outline;
      } else if (isSkiRail) {
        hex = x === 0 || x === tw - 1 ? E.outline : 0x6b89a0;
      } else if (link === 0) {
        hex = 0x9ab5c8; // Frosted ice-cleat ridge
      } else if (link === 1) {
        hex = 0x4b667d;
      } else if (link === 2) {
        hex = E.steelDark;
      } else if (link <= 4) {
        hex = E.treadLight;
      } else {
        hex = E.tread;
      }
      px.set(x, y, hex, 255, link < 2 ? 0.8 : 0.42);
    }
  }
  return px.finalize(`boss_s5_treads_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeScar(level: 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [sw, sh] = BOSS_S5_SCAR_SIZE_2X;
  const px = new Px2x(sw, sh);
  paintScorch(px, 28, 56, 13, 551, false);
  paintCrack(px, 14, 46, 50, 62, 51, false);
  if (level >= 2) {
    paintScorch(px, 56, 24, 14, 552, true);
    paintScorch(px, 46, 106, 15, 553, true);
    paintCrack(px, 12, 86, 44, 114, 52, true);
  }
  if (level >= 3) {
    paintScorch(px, 68, 84, 15, 554, true);
    paintScorch(px, 34, 98, 14, 555, true);
    paintCrack(px, 50, 40, 16, 16, 53, true);
    paintCrack(px, 48, 90, 14, 122, 54, true);
  }
  return px.finalize(`boss_s5_hull_scar_${level}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHulkSplit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(240, 160);
  px.bevelPlate(18, 16, 88, 128, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(134, 16, 88, 128, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(22, 26, 22, 108, [B.charDeep, 0x243340, 0x354a5c], 2, 0.7, 10);
  px.bevelPlate(196, 26, 22, 108, [B.charDeep, 0x243340, 0x354a5c], 2, 0.7, 10);
  // Torn jagged cryo-chasm split down center
  for (let y = 16; y < 144; y++) {
    const xL = 104 + Math.round((hash2d(y >> 2, 1, 590) - 0.5) * 14);
    const xR = 136 + Math.round((hash2d(y >> 2, 2, 590) - 0.5) * 14);
    for (let x = xL; x <= xR; x++) {
      if (x === xL || x === xR) px.set(x, y, 0x6b89a0, 255, 0.75);
      else px.clear(x, y);
    }
  }
  for (const [x0, y0, x1, y1] of [
    [98, 48, 140, 56],
    [100, 82, 138, 76],
    [96, 114, 142, 106],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelLight, 255, 1);
  }
  for (const [sx, sy] of Object.values(BOSS_S5_HARDPOINT_SOCKETS_2X)) {
    paintScorch(px, sx, sy, 13, sx + sy, true);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s5_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCryoTurret(id: string, mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(34, 36);
  const c = 16.5;
  // Twin heavy cryo-cannon barrels pointing DOWN (+Y)
  for (const bx of [9.5, 19.5]) {
    px.cylinder(bx, 15, 4.4, 18, 'vertical', STEEL_RAMP, 0.82, 22);
    px.rect(bx + 1, 22, 2, 4, 0x6ee6ff, 255, 0.92);
    px.bevelPlate(bx - 0.5, 30, 5.4, 3, FROST_DECK_RAMP, 1, 0.88, 24);
  }
  px.bevelPlate(5, 4, 24, 16, ARCTIC_ARMOR_RAMP, 3, 0.88, 20);
  px.dome(c, 12, 8.8, 7.6, FROST_DECK_RAMP, 0.92, 22);
  const sensorX = mirror ? 21 : 11;
  px.bevelPlate(sensorX - 2, 6, 6, 4, STEEL_RAMP, 1, 0.95, 20);
  px.rivet(7, 7, E.rivet, 0x243340);
  px.rivet(25, 7, E.rivet, 0x243340);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L2_GroundUnits', 0.5, 0.45, 2, includeNormals);
}

function bakeCryoPylon(id: string, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(28, 28);
  const c = 13.5;
  // Crystalline cryo-field emitter pylon
  px.dome(c, c, 11.2, 11.2, ARCTIC_ARMOR_RAMP, 0.86, 20);
  px.bevelPlate(6, 6, 16, 16, FROST_DECK_RAMP, 2, 0.9, 22);
  px.dome(c, c, 6.2, 6.2, CRYO_CORE_RAMP, 0.96, 28, 0x6ee6ff);
  px.dome(c - 1, c - 1, 2.4, 2.4, [0xc8fbff, 0xffffff], 0.99, 28, 0xffffff);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTurretWreck(variant: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 32);
  const c = 15.5;
  px.dome(c, c, 13.0, 13.0, CHAR_RAMP, 0.68, 12);
  paintScorch(px, c, c, 10.0, 570 + variant, true);
  px.line(7 + variant * 2, 10, 23, 20, E.steelLight, 255, 2);
  px.line(23, 9 + variant * 3, 9, 23, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize(
    variant === 0 ? 'boss_s5_turret_wreck' : 'boss_s5_turret_wreck_1',
    'L2_GroundUnits',
    0.5,
    0.5,
    2,
    includeNormals,
  );
}

function paintCoreFrame(px: Px2x): void {
  px.bevelPlate(0, 0, 60, 52, STEEL_RAMP, 3, 0.82, 18);
  px.rect(4, 4, 52, 44, B.charDeep, 255, 0.2);
  for (const [rx, ry] of [
    [2, 2],
    [55, 2],
    [2, 47],
    [55, 47],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }
}

function paintCryoCore(px: Px2x): void {
  const cx = 29.5;
  const cy = 25.5;
  px.dome(cx, cy, 19.0, 17.5, FROST_DECK_RAMP, 0.84, 22);
  for (let y = Math.floor(cy - 15); y <= Math.ceil(cy + 15); y++) {
    for (let x = Math.floor(cx - 17); x <= Math.ceil(cx + 17); x++) {
      const dx = (x - cx) / 16.5;
      const dy = (y - cy) / 14.5;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      // 6-fold glacial snowflake crystal facet energy pattern
      const facet = Math.cos(Math.atan2(dy, dx) * 6) * 0.12 * r;
      const heat = Math.max(0, Math.min(1, 1.05 - r * 0.9 + facet));
      const hex = pickRampHex(CRYO_CORE_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.66 + nz * 0.34, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.5) * 255)));
    }
  }
  px.dome(cx - 1, cy - 1, 4.4, 3.8, [0x6ee6ff, 0xc8fbff, 0xffffff], 0.98, 28, 0xffffff);
}

function paintFrostShutterLeaf(
  px: Px2x,
  ox: number,
  oy: number,
  side: 'left' | 'right',
  width: number,
  height: number,
): void {
  px.bevelPlate(ox, oy, width, height, SHUTTER_RAMP, 2, 0.86, 18);
  for (let y = oy + 5; y < oy + height - 5; y += 7) {
    px.panelSeam(ox + 3, y, ox + width - 4, y, 0x202d38, 0xa2c0d4);
  }
  const seamX = side === 'left' ? ox + width - 3 : ox + 1;
  px.rect(seamX, oy + 2, 2, height - 4, 0x6ee6ff, 255, 0.9);
  px.rivet(ox + 3, oy + 3, E.rivet, 0x202d38);
  px.rivet(ox + width - 5, oy + height - 5, E.rivet, 0x202d38);
}

function bakeCoreBay(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  paintCoreFrame(px);
  paintCryoCore(px);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s5_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCoreLocked(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  paintCoreFrame(px);
  paintFrostShutterLeaf(px, 4, 4, 'left', 26, 44);
  paintFrostShutterLeaf(px, 30, 4, 'right', 26, 44);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s5_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCoreExposed(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  paintCoreFrame(px);
  paintCryoCore(px);
  px.rect(4, 4, 4, 44, 0x344959, 255, 0.8);
  px.rect(52, 4, 4, 44, 0x344959, 255, 0.8);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s5_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeShutterLeaf(side: 'left' | 'right', includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 44);
  paintFrostShutterLeaf(px, 0, 0, side, 26, 44);
  return px.finalize(
    side === 'left' ? 'boss_s5_shutter_left' : 'boss_s5_shutter_right',
    'L2_GroundUnits',
    0.5,
    0.5,
    2,
    includeNormals,
  );
}

export function bakeBossS5Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals ?? true;
  const list: BakedSprite2x[] = [
    bakeHull(includeNormals),
    bakeCryoTreads(0, includeNormals),
    bakeCryoTreads(1, includeNormals),
    bakeCryoTreads(2, includeNormals),
    bakeCryoTreads(3, includeNormals),
    bakeScar(1, includeNormals),
    bakeScar(2, includeNormals),
    bakeScar(3, includeNormals),
    bakeHulkSplit(includeNormals),
    bakeCryoTurret('boss_s5_turret_fl', false, includeNormals),
    bakeCryoTurret('boss_s5_turret_fr', true, includeNormals),
    bakeCryoTurret('boss_s5_turret_rl', false, includeNormals),
    bakeCryoTurret('boss_s5_turret_rr', true, includeNormals),
    bakeCryoPylon('boss_s5_pylon_l', includeNormals),
    bakeCryoPylon('boss_s5_pylon_r', includeNormals),
    bakeTurretWreck(0, includeNormals),
    bakeTurretWreck(1, includeNormals),
    bakeCoreBay(includeNormals),
    bakeShutterLeaf('left', includeNormals),
    bakeShutterLeaf('right', includeNormals),
    bakeCoreLocked(includeNormals),
    bakeCoreExposed(includeNormals),
  ];
  const map = new Map<string, BakedSprite2x>();
  for (const s of list) map.set(s.id, s);
  return map;
}
