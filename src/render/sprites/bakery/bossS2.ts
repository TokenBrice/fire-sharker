/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 2 Boss: Azure Armada Dreadnought (`260×160`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Strictly matches LOCKED dimensions & hardpoint sockets:
 *  - Hull & split hulk: `260×160` 2× (= logical `130×80`)
 *  - Tight-cropped single-side animated bow-wake strips: `36×148` 2× (mirrored L/R under hull)
 *  - Tight-cropped half-hull progressive battle scars: `88×136` 2× (mirrored L/R)
 *  - 4 twin naval turrets at logical `(±36, 18)` & `(±38, -16)` → 2× `(58, 116)`, `(202, 116)`, `(54, 48)`, `(206, 48)`
 *  - 2 AA batteries at logical `(±18, -22)` → 2× `(94, 36)`, `(166, 36)`
 *  - Armored deck citadel shutter + glowing exposed naval reactor core (with emissive!) at `(0, 0)` → 2× `(130, 80)`
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX, V03_LIVING } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;
const V = V03_LIVING;

export const BOSS_S2_HULL_SIZE_2X = [260, 160] as const;
export const BOSS_S2_CORE_CENTER_2X = [130, 80] as const;
export const BOSS_S2_WAKE_SIZE_2X = [36, 148] as const;
export const BOSS_S2_SCAR_SIZE_2X = [88, 136] as const;

export const BOSS_S2_HARDPOINT_SOCKETS_2X = {
  turret_fl: [58, 116],
  turret_fr: [202, 116],
  turret_rl: [54, 48],
  turret_rr: [206, 48],
  aa_l: [94, 36],
  aa_r: [166, 36],
} as const;

// Audited Palette-Law & 4-CVD-safe naval armor + cool cyan-blue reactor ramps
const NAVAL_ARMOR_RAMP: MaterialRamp = [0x1a2630, 0x2a3b48, 0x3f5464, 0x5b7485, 0x829ba8];
const DECK_RAMP: MaterialRamp = [E.slateDeep, E.slateDark, E.slate, E.slateLight, E.slateHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const SHUTTER_RAMP: MaterialRamp = [E.slateDeep, B.coreFrame, B.shutter, B.shutterLight, B.shutterHi];
const REACTOR_CYAN_RAMP: MaterialRamp = [0x0c445c, 0x15779c, 0x26b4db, 0x6ee6ff, 0xc8fbff, 0xffffff];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];
const WAKE_RAMP: MaterialRamp = [V.geyserBase, V.geyserMid, V.geyserFoam];

function paintScorch(px: Px2x, cx: number, cy: number, r: number, seed: number, withEmber: boolean): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!px.inBounds(x, y)) continue;
      const u = Math.hypot(x - cx, y - cy) / Math.max(1, r) + (hash2d(x >> 1, y >> 1, seed) - 0.5) * 0.28;
      if (u > 1) continue;
      if (u < 0.22 && withEmber) {
        px.set(x, y, B.emberDim, 255, 0.34);
        if (u < 0.12) {
          px.set(x, y, B.coreDark, 255, 0.4);
          px.setEmissive(x, y, B.core, 200);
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
    const jx = i === steps ? 0 : (hash2d(i, seed, 71) - 0.5) * 8;
    const jy = i === steps ? 0 : (hash2d(seed, i, 72) - 0.5) * 8;
    const px1 = x0 + (x1 - x0) * t + jx;
    const py1 = y0 + (y1 - y0) * t + jy;
    px.line(px0 + 1, py0 + 1, px1 + 1, py1 + 1, E.slateHi, 220, 1);
    px.line(px0, py0, px1, py1, B.charDeep, 255, 2);
    if (ember && i >= 2 && i <= 4) {
      px.line(px0, py0, px1, py1, B.emberDim, 255, 1);
    }
    px0 = px1;
    py0 = py1;
  }
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(260, 160);

  // Broad catamaran-outrigger dreadnought battleship hull silhouette (facing DOWN +Y)
  const hull: Pt2[] = [
    [32, 14],
    [227, 14],
    [244, 34],
    [246, 118],
    [222, 144],
    [164, 155],
    [95, 155],
    [37, 144],
    [13, 118],
    [15, 34],
  ];
  px.shadePoly(hull, NAVAL_ARMOR_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.42, camberY: 0.3 });

  // Armored upper flight/gun deck plating
  px.bevelPlate(28, 22, 204, 118, DECK_RAMP, 4, 0.78, 16);
  // Port & starboard heavy gun-sponson blisters
  px.bevelPlate(20, 32, 22, 98, NAVAL_ARMOR_RAMP, 3, 0.82, 18);
  px.bevelPlate(218, 32, 22, 98, NAVAL_ARMOR_RAMP, 3, 0.82, 18);

  // Longitudinal deck planks, expansion seams & riveted bulkheads
  for (let y = 34; y <= 130; y += 24) {
    px.panelSeam(32, y, 226, y, E.slateDeep, E.slateHi);
  }
  for (const bx of [82, 178]) {
    px.panelSeam(bx, 24, bx, 138, E.slateDeep, E.slateHi);
  }
  for (let y = 38; y <= 122; y += 14) {
    px.rivet(24, y, E.rivet, E.slateDeep);
    px.rivet(234, y, E.rivet, E.slateDeep);
  }

  // Stern pagoda bridge superstructure & twin heavy funnels (top rear y = 16..34)
  px.bevelPlate(74, 14, 112, 22, STEEL_RAMP, 3, 0.88, 20);
  px.bevelPlate(108, 16, 44, 14, NAVAL_ARMOR_RAMP, 2, 0.94, 22);
  px.bevelPlate(114, 24, 32, 4, [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi], 1, 0.96, 26);
  for (const fx of [88, 172]) {
    px.dome(fx, 24, 7.5, 6.5, STEEL_RAMP, 0.92, 22);
    px.dome(fx, 24, 4.2, 3.8, [B.charDeep, B.char], 0.4, 8);
  }

  // Forward armored ram-bow prow & hazard mooring stripes
  px.bevelPlate(76, 138, 108, 14, STEEL_RAMP, 2, 0.82, 20);
  for (let i = 0; i < 16; i++) {
    const col = ((i >> 1) & 1) === 0 ? E.hazard : E.outline;
    px.rect(82 + i * 2, 140, 2, 4, col, 255, 0.84);
    px.rect(176 - i * 2, 140, 2, 4, col, 255, 0.84);
  }
  // Twin bow searchlights
  for (const lx of [66, 186]) {
    px.bevelPlate(lx, 136, 8, 5, STEEL_RAMP, 1, 0.86, 18);
    px.rect(lx + 2, 137, 4, 3, FX.flashCream, 255, 0.94);
    px.setEmissive(lx + 3, 138, FX.flashCream, 220);
  }

  // 4 Main naval turret sockets + 2 AA sockets matching BOSS_S2_HARDPOINT_SOCKETS_2X
  for (const key of ['turret_fl', 'turret_fr', 'turret_rl', 'turret_rr'] as const) {
    const [sx, sy] = BOSS_S2_HARDPOINT_SOCKETS_2X[key];
    px.dome(sx, sy, 20, 20, [E.slateDeep, E.steelDeep, E.steelDark, E.steel], 0.78, 18);
    for (let y = sy - 16; y <= sy + 16; y++) {
      for (let x = sx - 16; x <= sx + 16; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d <= 15.5) px.set(x, y, d > 13 ? E.slateDeep : E.muzzle, 255, 0.2);
      }
    }
  }
  for (const key of ['aa_l', 'aa_r'] as const) {
    const [sx, sy] = BOSS_S2_HARDPOINT_SOCKETS_2X[key];
    px.dome(sx, sy, 14, 14, [E.slateDeep, E.steelDeep, E.steelDark, E.steel], 0.8, 16);
    for (let y = sy - 11; y <= sy + 11; y++) {
      for (let x = sx - 11; x <= sx + 11; x++) {
        if (Math.hypot(x - sx, y - sy) <= 10.5) px.set(x, y, E.muzzle, 255, 0.2);
      }
    }
  }

  // Central citadel core bay recess centered at (130, 80)
  px.bevelPlate(94, 48, 72, 64, STEEL_RAMP, 3, 0.86, 20);
  px.rect(98, 52, 64, 56, B.coreFrame, 255, 0.35);
  px.rect(100, 54, 60, 52, B.charDeep, 255, 0.18);

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s2_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBowWake(frame: 0 | 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [w, h] = BOSS_S2_WAKE_SIZE_2X; // 36×148 tight-cropped left-flank bow-wake strip
  const px = new Px2x(w, h);
  const phase = frame * 4;
  for (let y = 0; y < h; y++) {
    // Swept bow wave curves outward from bottom-right prow toward top-left stern
    const progress = (h - 1 - y) / h; // 0 at bow (bottom), 1 at stern (top)
    const crestX = w - 6 - progress * 22;
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - crestX);
      const ripple = Math.sin((y + phase) * 0.38 + x * 0.22);
      if (dx < 5.5) {
        const edge = 1 - dx / 5.5;
        const alpha = Math.round(edge * (150 + ripple * 45) * (0.45 + 0.55 * (1 - progress * 0.4)));
        if (alpha > 18) {
          const hex = dx < 1.8 ? WAKE_RAMP[2]! : dx < 3.6 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!;
          px.set(x, y, hex, alpha, 0.25);
        }
      } else if (x > crestX && x < w - 2 && ((y + phase) % 10) < 3 && hash2d(x >> 1, y >> 1, 220 + frame) > 0.6) {
        px.set(x, y, WAKE_RAMP[0]!, 96, 0.2);
      }
    }
  }
  return px.finalize(`boss_s2_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeScar(level: 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [sw, sh] = BOSS_S2_SCAR_SIZE_2X;
  const px = new Px2x(sw, sh);
  paintScorch(px, 30, 58, 13, 251, false);
  paintCrack(px, 16, 46, 52, 62, 21, false);
  if (level >= 2) {
    paintScorch(px, 60, 26, 14, 252, true);
    paintScorch(px, 50, 108, 15, 253, true);
    paintCrack(px, 12, 86, 46, 114, 22, true);
  }
  if (level >= 3) {
    paintScorch(px, 74, 86, 16, 254, true);
    paintScorch(px, 36, 98, 15, 255, true);
    paintCrack(px, 54, 42, 18, 18, 23, true);
    paintCrack(px, 52, 92, 16, 124, 24, true);
  }
  return px.finalize(`boss_s2_hull_scar_${level}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHulkSplit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(260, 160);
  px.bevelPlate(22, 18, 96, 126, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(142, 18, 96, 126, CHAR_RAMP, 3, 0.65, 10);
  // Scorched naval blue remnants on outer hull plates
  px.bevelPlate(26, 28, 26, 104, [B.charDeep, 0x1a2630, 0x2a3b48], 2, 0.7, 10);
  px.bevelPlate(208, 28, 26, 104, [B.charDeep, 0x1a2630, 0x2a3b48], 2, 0.7, 10);
  // Torn central keel fracture chasm
  for (let y = 18; y < 144; y++) {
    const xL = 114 + Math.round((hash2d(y >> 2, 1, 290) - 0.5) * 14);
    const xR = 146 + Math.round((hash2d(y >> 2, 2, 290) - 0.5) * 14);
    for (let x = xL; x <= xR; x++) {
      if (x === xL || x === xR) px.set(x, y, E.steel, 255, 0.75);
      else px.clear(x, y);
    }
  }
  for (const [x0, y0, x1, y1] of [
    [108, 48, 150, 56],
    [110, 82, 148, 76],
    [106, 114, 152, 106],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelLight, 255, 1);
  }
  for (const [sx, sy] of Object.values(BOSS_S2_HARDPOINT_SOCKETS_2X)) {
    paintScorch(px, sx, sy, 14, sx + sy, true);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s2_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeNavalTurret(id: string, mirror: boolean, heavy: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 38);
  const c = 17.5;
  // Twin heavy battleship 16-inch barrels pointing DOWN (+Y)
  for (const bx of heavy ? [10, 20] : [11, 19]) {
    px.cylinder(bx, 16, 4.6, 19, 'vertical', STEEL_RAMP, 0.8, 22);
    px.bevelPlate(bx - 0.5, 31, 5.6, 4, STEEL_RAMP, 1, 0.88, 24);
    px.rect(bx + 1, 35, 2, 2, E.muzzle, 255, 0.2);
  }
  // Armored turret gunhouse
  px.bevelPlate(6, 5, 24, 17, NAVAL_ARMOR_RAMP, 3, 0.88, 20);
  px.dome(c, 13, 9.5, 8.2, NAVAL_ARMOR_RAMP, 0.92, 22);
  const rangefinderX = mirror ? 22 : 12;
  px.bevelPlate(rangefinderX - 2, 7, 6, 4, STEEL_RAMP, 1, 0.95, 20);
  px.rivet(8, 8, E.rivet, E.slateDeep);
  px.rivet(26, 8, E.rivet, E.slateDeep);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L2_GroundUnits', 0.5, 0.45, 2, includeNormals);
}

function bakeNavalAa(id: string, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(28, 28);
  for (const bx of [8, 16]) {
    px.cylinder(bx, 13, 3.2, 13, 'vertical', STEEL_RAMP, 0.8, 20);
  }
  px.dome(13.5, 11.5, 9.5, 9.0, DECK_RAMP, 0.88, 20);
  px.dome(13.5, 11.5, 4.0, 3.8, STEEL_RAMP, 0.94, 22);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L2_GroundUnits', 0.5, 0.45, 2, includeNormals);
}

function bakeTurretWreck(variant: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(34, 34);
  const c = 16.5;
  px.dome(c, c, 13.5, 13.5, CHAR_RAMP, 0.68, 12);
  paintScorch(px, c, c, 10.5, 270 + variant, true);
  px.line(7 + variant * 2, 11, 24, 21, E.steelLight, 255, 2);
  px.line(24, 10 + variant * 3, 10, 24, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize(variant === 0 ? 'boss_s2_turret_wreck' : 'boss_s2_turret_wreck_1', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function paintCoreFrame(px: Px2x): void {
  px.bevelPlate(0, 0, 64, 56, STEEL_RAMP, 3, 0.82, 18);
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

function paintNavalCoreReactor(px: Px2x): void {
  const cx = 31.5;
  const cy = 27.5;
  for (const [x0, y0, x1, y1] of [
    [6, 6, 20, 18],
    [57, 6, 43, 18],
    [6, 49, 20, 37],
    [57, 49, 43, 37],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 4);
    px.line(x0, y0, x1, y1, E.steelHi, 255, 1);
  }
  px.dome(cx, cy, 20.5, 19.5, STEEL_RAMP, 0.84, 22);
  for (let y = Math.floor(cy - 16); y <= Math.ceil(cy + 16); y++) {
    for (let x = Math.floor(cx - 17); x <= Math.ceil(cx + 17); x++) {
      const dx = (x - cx) / 16.5;
      const dy = (y - cy) / 15.5;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const vane = Math.cos(Math.atan2(dy, dx) * 8) * 0.1 * r;
      const heat = Math.max(0, Math.min(1, 1.04 - r * 0.92 + vane));
      const hex = pickRampHex(REACTOR_CYAN_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.65 + nz * 0.35, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.55) * 255)));
    }
  }
  px.dome(cx - 1.5, cy - 1.5, 4.5, 4.0, [0x6ee6ff, 0xc8fbff, 0xffffff], 0.98, 28, 0xffffff);
}

function paintNavalShutterLeaf(px: Px2x, ox: number, oy: number, side: 'left' | 'right', width: number, height: number): void {
  px.bevelPlate(ox, oy, width, height, SHUTTER_RAMP, 3, 0.86, 18);
  const edgeX = side === 'left' ? ox + width - 5 : ox + 1;
  for (let y = 3; y < height - 3; y++) {
    for (let dx = 0; dx < 4; dx++) {
      const band = (((y + (side === 'left' ? dx : -dx)) >> 2) & 1) === 0;
      px.set(edgeX + dx, oy + y, band ? E.hazard : E.outline, 255, 0.88);
    }
  }
  const clampX = side === 'left' ? ox + width - 8 : ox;
  px.bevelPlate(clampX, oy + Math.floor(height / 2) - 5, 8, 10, NAVAL_ARMOR_RAMP, 1, 0.92, 20);
  px.rivet(ox + 3, oy + 3, E.rivet, E.slateDeep);
  px.rivet(ox + width - 6, oy + height - 6, E.rivet, E.slateDeep);
}

export function bakeBossS2Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const coreBay = new Px2x(64, 56);
  paintCoreFrame(coreBay);
  paintNavalCoreReactor(coreBay);

  const coreLocked = new Px2x(64, 56);
  paintCoreFrame(coreLocked);
  paintNavalShutterLeaf(coreLocked, 4, 4, 'left', 28, 48);
  paintNavalShutterLeaf(coreLocked, 32, 4, 'right', 28, 48);
  coreLocked.line(31, 4, 31, 51, E.outline, 255, 2);

  const coreExposed = new Px2x(64, 56);
  paintCoreFrame(coreExposed);
  coreExposed.bevelPlate(4, 4, 6, 48, SHUTTER_RAMP, 1, 0.88, 16);
  coreExposed.bevelPlate(54, 4, 6, 48, SHUTTER_RAMP, 1, 0.88, 16);
  paintNavalCoreReactor(coreExposed);

  const shL = new Px2x(28, 48);
  paintNavalShutterLeaf(shL, 0, 0, 'left', 28, 48);
  const shR = new Px2x(28, 48);
  paintNavalShutterLeaf(shR, 0, 0, 'right', 28, 48);

  const sprites: BakedSprite2x[] = [
    bakeHull(includeNormals),
    bakeBowWake(0, includeNormals),
    bakeBowWake(1, includeNormals),
    bakeBowWake(2, includeNormals),
    bakeBowWake(3, includeNormals),
    bakeScar(1, includeNormals),
    bakeScar(2, includeNormals),
    bakeScar(3, includeNormals),
    bakeHulkSplit(includeNormals),
    bakeNavalTurret('boss_s2_turret_fl', false, true, includeNormals),
    bakeNavalTurret('boss_s2_turret_fr', true, true, includeNormals),
    bakeNavalTurret('boss_s2_turret_rl', false, false, includeNormals),
    bakeNavalTurret('boss_s2_turret_rr', true, false, includeNormals),
    bakeNavalAa('boss_s2_aa_l', includeNormals),
    bakeNavalAa('boss_s2_aa_r', includeNormals),
    bakeTurretWreck(0, includeNormals),
    bakeTurretWreck(1, includeNormals),
    coreBay.finalize('boss_s2_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shL.finalize('boss_s2_shutter_left', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shR.finalize('boss_s2_shutter_right', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    coreLocked.finalize('boss_s2_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    coreExposed.finalize('boss_s2_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
  ];

  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}
