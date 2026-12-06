/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 3 Boss: Armored Rail-Fortress (`240×170`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Strictly matches LOCKED dimensions & hardpoint sockets:
 *  - Hull & split hulk: `240×170` 2× (= logical `120×85`)
 *  - Tight-cropped single-side animated rail-bogie wheel strips: `30×156` 2× (mirrored L/R under hull)
 *  - Tight-cropped half-hull progressive battle scars: `84×144` 2× (mirrored L/R)
 *  - 4 rail-car turrets at logical `(±28, ±20)` → 2× `(64, 125)`, `(176, 125)`, `(64, 45)`, `(176, 45)`
 *  - Furnace-core shutter + glowing molten furnace core (with emissive!) at `(0, 0)` → 2× `(120, 85)`
 */
import { BOSS_S1, ENEMY, FX, GROUND_FX } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;

export const BOSS_S3_HULL_SIZE_2X = [240, 170] as const;
export const BOSS_S3_CORE_CENTER_2X = [120, 85] as const;
export const BOSS_S3_BOGIE_SIZE_2X = [30, 156] as const;
export const BOSS_S3_SCAR_SIZE_2X = [84, 144] as const;

export const BOSS_S3_TURRET_SOCKETS_2X = {
  turret_fl: [64, 125],
  turret_fr: [176, 125],
  turret_rl: [64, 45],
  turret_rr: [176, 45],
} as const;

// Audited Palette-Law & 4-CVD-safe foundry iron, copper-rust, brass & molten furnace ramps
const IRON_RAMP: MaterialRamp = [0x1c1b1a, 0x302d2a, 0x48433e, 0x655e57, 0x8a8278];
const RUST_RAMP: MaterialRamp = [0x3b2315, 0x5c3720, 0x804d2c, 0xa8693e, 0xcc8c5a];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const BRASS_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];
const SHUTTER_RAMP: MaterialRamp = [0x1c1b1a, B.coreFrame, B.shutter, B.shutterLight, B.shutterHi];
const FURNACE_RAMP: MaterialRamp = [B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot, B.coreWhite];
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
    const jx = i === steps ? 0 : (hash2d(i, seed, 81) - 0.5) * 8;
    const jy = i === steps ? 0 : (hash2d(seed, i, 82) - 0.5) * 8;
    const px1 = x0 + (x1 - x0) * t + jx;
    const py1 = y0 + (y1 - y0) * t + jy;
    px.line(px0 + 1, py0 + 1, px1 + 1, py1 + 1, E.steelHi, 220, 1);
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
  const px = new Px2x(240, 170);

  // Outer rail-bogie wheel cutouts stay transparent at x = 0..27 & 212..239 so animated
  // `boss_s3_bogie_{0..3}` draw cleanly under the iron fortress side aprons.
  px.bevelPlate(28, 10, 16, 150, RUST_RAMP, 3, 0.76, 14);
  px.bevelPlate(196, 10, 16, 150, RUST_RAMP, 3, 0.76, 14);
  for (let y = 16; y <= 152; y += 12) {
    px.rivet(32, y, E.rivet, E.steelDeep);
    px.rivet(206, y, E.rivet, E.steelDeep);
  }

  // Heavy riveted iron-fortress locomotive superstructure (x = 44..196, y = 12..156)
  px.bevelPlate(44, 12, 152, 144, IRON_RAMP, 4, 0.78, 16);

  // Twin armored longitudinal steam boilers flanking the furnace citadel
  px.cylinder(48, 22, 30, 124, 'vertical', STEEL_RAMP, 0.82, 20);
  px.cylinder(162, 22, 30, 124, 'vertical', STEEL_RAMP, 0.82, 20);
  // Brass boiler straps
  for (const by of [30, 68, 102, 138]) {
    px.bevelPlate(48, by, 30, 4, BRASS_RAMP, 1, 0.88, 22);
    px.bevelPlate(162, by, 30, 4, BRASS_RAMP, 1, 0.88, 22);
  }

  // Central heavy armored gantry bridge deck & smokestacks at top rear
  px.bevelPlate(78, 14, 84, 140, IRON_RAMP, 3, 0.82, 16);
  for (const sx of [96, 120, 144]) {
    px.dome(sx, 24, 7.5, 7.0, STEEL_RAMP, 0.9, 22);
    px.dome(sx, 24, 4.2, 4.0, [B.charDeep, B.coreDeep, B.coreDark], 0.45, 10);
  }

  // Massive V-shaped armored foundry cowcatcher ram at front (y = 152..168)
  const cowcatcher: Pt2[] = [
    [32, 152],
    [207, 152],
    [186, 167],
    [53, 167],
  ];
  px.shadePoly(cowcatcher, STEEL_RAMP, { baseHeight: 0.78, specPower: 22, camberX: 0.45, camberY: 0.45 });
  for (let x = 58; x < 182; x += 10) {
    px.panelSeam(x, 154, x, 165, E.steelDeep, E.steelHi);
  }
  // Caution hazard stripes & twin locomotive floodlights
  for (let i = 0; i < 14; i++) {
    const col = ((i >> 1) & 1) === 0 ? E.hazard : E.outline;
    px.rect(44 + i * 2, 148, 2, 4, col, 255, 0.84);
    px.rect(194 - i * 2, 148, 2, 4, col, 255, 0.84);
  }
  for (const lx of [86, 146]) {
    px.bevelPlate(lx, 146, 8, 5, STEEL_RAMP, 1, 0.88, 20);
    px.rect(lx + 2, 147, 4, 3, FX.flashCream, 255, 0.94);
    px.setEmissive(lx + 3, 148, FX.flashCream, 220);
  }

  // 4 Recessed rail-car turret sockets at BOSS_S3_TURRET_SOCKETS_2X
  for (const [sx, sy] of Object.values(BOSS_S3_TURRET_SOCKETS_2X)) {
    px.dome(sx, sy, 21, 21, [E.steelDeep, E.steelDark, E.steel, E.steelLight], 0.8, 18);
    for (let y = sy - 17; y <= sy + 17; y++) {
      for (let x = sx - 17; x <= sx + 17; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d <= 16.5) px.set(x, y, d > 14 ? E.steelDeep : E.muzzle, 255, 0.2);
      }
    }
  }

  // Central furnace core bay centered at (120, 85)
  px.bevelPlate(84, 53, 72, 64, RUST_RAMP, 3, 0.86, 18);
  px.rect(88, 57, 64, 56, B.coreFrame, 255, 0.35);
  px.rect(90, 59, 60, 52, B.charDeep, 255, 0.18);

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s3_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBogie(frame: 0 | 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [bw, bh] = BOSS_S3_BOGIE_SIZE_2X; // 30×156 tight-cropped steel rail-bogie wheel assembly
  const px = new Px2x(bw, bh);
  const phase = frame * 3;
  // Steel bogie side-frame rails
  px.bevelPlate(2, 2, 26, bh - 4, [E.steelDeep, E.steelDark, E.steel], 2, 0.55, 14);
  // 4 Heavy flanged locomotive drive wheels with rotating connecting-rod animation
  const wheelYs = [22, 60, 96, 134];
  for (const wy of wheelYs) {
    px.bevelPlate(4, wy - 14, 18, 28, STEEL_RAMP, 2, 0.78, 22);
    // Rotating spoke / counterweight notch
    const spokeY = wy - 10 + mod(phase, 20);
    px.rect(6, spokeY, 14, 3, E.steelHi, 255, 0.88);
    px.rect(6, wy - 10 + mod(phase + 10, 20), 14, 2, E.steelDeep, 255, 0.4);
  }
  // Reciprocating side drive rod linking all 4 bogie wheels
  const rodX = 10 + (frame === 1 ? 2 : frame === 3 ? -2 : 0);
  px.bevelPlate(rodX, 16, 6, bh - 32, BRASS_RAMP, 1, 0.9, 24);
  px.outline(E.outline, 1, false);
  return px.finalize(`boss_s3_bogie_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeScar(level: 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [sw, sh] = BOSS_S3_SCAR_SIZE_2X;
  const px = new Px2x(sw, sh);
  paintScorch(px, 28, 62, 13, 351, false);
  paintCrack(px, 14, 52, 48, 68, 31, false);
  if (level >= 2) {
    paintScorch(px, 56, 26, 15, 352, true);
    paintScorch(px, 48, 114, 15, 353, true);
    paintCrack(px, 10, 96, 46, 122, 32, true);
  }
  if (level >= 3) {
    paintScorch(px, 72, 92, 16, 354, true);
    paintScorch(px, 34, 106, 15, 355, true);
    paintCrack(px, 50, 44, 16, 16, 33, true);
    paintCrack(px, 50, 100, 14, 132, 34, true);
  }
  return px.finalize(`boss_s3_hull_scar_${level}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHulkSplit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(240, 170);
  px.bevelPlate(22, 14, 86, 142, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(132, 14, 86, 142, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(28, 22, 22, 126, [B.charDeep, 0x3b2315, 0x5c3720], 2, 0.7, 10);
  px.bevelPlate(190, 22, 22, 126, [B.charDeep, 0x3b2315, 0x5c3720], 2, 0.7, 10);
  for (let y = 14; y < 156; y++) {
    const xL = 104 + Math.round((hash2d(y >> 2, 1, 390) - 0.5) * 14);
    const xR = 136 + Math.round((hash2d(y >> 2, 2, 390) - 0.5) * 14);
    for (let x = xL; x <= xR; x++) {
      if (x === xL || x === xR) px.set(x, y, E.steel, 255, 0.75);
      else px.clear(x, y);
    }
  }
  for (const [x0, y0, x1, y1] of [
    [98, 48, 140, 56],
    [100, 86, 138, 80],
    [96, 122, 142, 114],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelLight, 255, 1);
  }
  for (const [sx, sy] of Object.values(BOSS_S3_TURRET_SOCKETS_2X)) {
    paintScorch(px, sx, sy, 15, sx + sy, true);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s3_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeRailTurret(id: string, railgun: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(38, 38);
  if (railgun) {
    // Heavy twin electromagnetic foundry railgun barrels pointing DOWN (+Y)
    for (const bx of [11, 21]) {
      px.cylinder(bx, 15, 5.0, 20, 'vertical', STEEL_RAMP, 0.84, 24);
      px.bevelPlate(bx - 0.5, 22, 6.0, 3, BRASS_RAMP, 1, 0.9, 24);
      px.bevelPlate(bx - 0.5, 29, 6.0, 3, BRASS_RAMP, 1, 0.9, 24);
    }
    px.bevelPlate(6, 4, 26, 17, IRON_RAMP, 3, 0.88, 18);
    px.bevelPlate(9, 7, 20, 10, RUST_RAMP, 2, 0.92, 18);
  } else {
    // Heavy multi-barrel foundry rotary siege turret
    for (const bx of [11, 16, 21]) {
      px.cylinder(bx, 16, 4.0, 19, 'vertical', STEEL_RAMP, 0.82, 22);
    }
    px.bevelPlate(10, 27, 17, 4, RUST_RAMP, 1, 0.88, 20);
    px.dome(18.5, 12.5, 11.5, 10.0, RUST_RAMP, 0.9, 20);
    px.dome(18.5, 12.5, 5.0, 4.5, STEEL_RAMP, 0.95, 24);
  }
  px.rivet(8, 7, E.rivet, E.steelDeep);
  px.rivet(28, 7, E.rivet, E.steelDeep);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L2_GroundUnits', 0.5, 0.45, 2, includeNormals);
}

function bakeTurretWreck(variant: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  const c = 17.5;
  px.dome(c, c, 14.5, 14.5, CHAR_RAMP, 0.68, 12);
  paintScorch(px, c, c, 11.5, 370 + variant, true);
  px.line(8 + variant * 2, 11, 26, 22, E.steelLight, 255, 2);
  px.line(26, 10 + variant * 3, 10, 26, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize(variant === 0 ? 'boss_s3_turret_wreck' : 'boss_s3_turret_wreck_1', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function paintCoreFrame(px: Px2x): void {
  px.bevelPlate(0, 0, 64, 56, IRON_RAMP, 3, 0.82, 18);
  px.rect(4, 4, 56, 48, B.charDeep, 255, 0.2);
  for (const [rx, ry] of [
    [2, 2],
    [59, 2],
    [2, 51],
    [59, 51],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }
}

function paintMoltenFurnaceCore(px: Px2x): void {
  const cx = 31.5;
  const cy = 27.5;
  // Iron crucible grate bars & glowing molten blast-furnace crucible
  px.dome(cx, cy, 21.0, 20.0, RUST_RAMP, 0.86, 20);
  for (let y = Math.floor(cy - 17); y <= Math.ceil(cy + 17); y++) {
    for (let x = Math.floor(cx - 18); x <= Math.ceil(cx + 18); x++) {
      const dx = (x - cx) / 17.0;
      const dy = (y - cy) / 16.0;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const swirl = Math.sin(Math.atan2(dy, dx) * 5 + r * 4) * 0.1 * r;
      const heat = Math.max(0, Math.min(1, 1.06 - r * 0.88 + swirl));
      const hex = pickRampHex(FURNACE_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.65 + nz * 0.35, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.5) * 255)));
    }
  }
  // Crossed iron furnace grate ribs over molten crucible
  px.rect(14, 26, 36, 3, IRON_RAMP[1]!, 255, 0.92);
  px.rect(30, 12, 3, 32, IRON_RAMP[1]!, 255, 0.92);
  px.dome(cx, cy, 5.2, 4.8, [B.coreLight, B.coreHot, B.coreWhite], 0.98, 28, B.coreWhite);
}

function paintFurnaceShutterLeaf(px: Px2x, ox: number, oy: number, side: 'left' | 'right', width: number, height: number): void {
  px.bevelPlate(ox, oy, width, height, SHUTTER_RAMP, 3, 0.86, 18);
  const edgeX = side === 'left' ? ox + width - 5 : ox + 1;
  for (let y = 3; y < height - 3; y++) {
    for (let dx = 0; dx < 4; dx++) {
      const band = (((y + (side === 'left' ? dx : -dx)) >> 2) & 1) === 0;
      px.set(edgeX + dx, oy + y, band ? E.hazard : E.outline, 255, 0.88);
    }
  }
  const clampX = side === 'left' ? ox + width - 8 : ox;
  px.bevelPlate(clampX, oy + Math.floor(height / 2) - 5, 8, 10, RUST_RAMP, 1, 0.92, 20);
  px.rivet(ox + 3, oy + 3, E.rivet, E.steelDeep);
  px.rivet(ox + width - 6, oy + height - 6, E.rivet, E.steelDeep);
}

export function bakeBossS3Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const coreBay = new Px2x(64, 56);
  paintCoreFrame(coreBay);
  paintMoltenFurnaceCore(coreBay);

  const coreLocked = new Px2x(64, 56);
  paintCoreFrame(coreLocked);
  paintFurnaceShutterLeaf(coreLocked, 4, 4, 'left', 28, 48);
  paintFurnaceShutterLeaf(coreLocked, 32, 4, 'right', 28, 48);
  coreLocked.line(31, 4, 31, 51, E.outline, 255, 2);

  const coreExposed = new Px2x(64, 56);
  paintCoreFrame(coreExposed);
  coreExposed.bevelPlate(4, 4, 6, 48, SHUTTER_RAMP, 1, 0.88, 16);
  coreExposed.bevelPlate(54, 4, 6, 48, SHUTTER_RAMP, 1, 0.88, 16);
  paintMoltenFurnaceCore(coreExposed);

  const shL = new Px2x(28, 48);
  paintFurnaceShutterLeaf(shL, 0, 0, 'left', 28, 48);
  const shR = new Px2x(28, 48);
  paintFurnaceShutterLeaf(shR, 0, 0, 'right', 28, 48);

  const sprites: BakedSprite2x[] = [
    bakeHull(includeNormals),
    bakeBogie(0, includeNormals),
    bakeBogie(1, includeNormals),
    bakeBogie(2, includeNormals),
    bakeBogie(3, includeNormals),
    bakeScar(1, includeNormals),
    bakeScar(2, includeNormals),
    bakeScar(3, includeNormals),
    bakeHulkSplit(includeNormals),
    bakeRailTurret('boss_s3_turret_fl', true, includeNormals),
    bakeRailTurret('boss_s3_turret_fr', true, includeNormals),
    bakeRailTurret('boss_s3_turret_rl', false, includeNormals),
    bakeRailTurret('boss_s3_turret_rr', false, includeNormals),
    bakeTurretWreck(0, includeNormals),
    bakeTurretWreck(1, includeNormals),
    coreBay.finalize('boss_s3_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shL.finalize('boss_s3_shutter_left', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shR.finalize('boss_s3_shutter_right', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    coreLocked.finalize('boss_s3_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    coreExposed.finalize('boss_s3_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
  ];

  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}
