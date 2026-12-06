/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 6 Finale Boss: Otakebi Aerial Command Core (`280×180`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Strictly matches LOCKED dimensions, `L3_AirUnits` airborne layering & staged hardpoint sockets:
 *  - Hull & airborne split hulk: `280×180` 2× (= logical `140×90`), majestic winged airborne
 *    command dreadnought with swept battleship wings, twin jet nacelles & brass/gunmetal command bridge
 *  - Tight-cropped single-side animated jet-thruster plumes: `36×84` 2× (mirrored L/R `under_hull`)
 *  - Tight-cropped half-hull progressive battle scars: `96×148` 2× (mirrored L/R)
 *  - Ph1 (`activeFromPhase: 0`): 4 outer wing batteries at logical `(±52, 16)` & `(±50, -18)` →
 *    2× `(36, 122)`, `(244, 122)`, `(40, 54)`, `(240, 54)`
 *  - Ph2 (`activeFromPhase: 1`): 2 inner unfolding plasma pylons at logical `(±26, 6)` →
 *    2× `(88, 102)`, `(192, 102)`
 *  - Ph3: central Command Core shutter + blazing golden-cyan reactor core (with emissive!) at `(0, 0)` → 2× `(140, 90)`
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;

export const BOSS_S6_HULL_SIZE_2X = [280, 180] as const;
export const BOSS_S6_CORE_CENTER_2X = [140, 90] as const;
export const BOSS_S6_THRUSTER_SIZE_2X = [36, 84] as const;
export const BOSS_S6_SCAR_SIZE_2X = [96, 148] as const;

export const BOSS_S6_HARDPOINT_SOCKETS_2X = {
  wing_fl: [36, 122],
  wing_fr: [244, 122],
  wing_rl: [40, 54],
  wing_rr: [240, 54],
  pylon_l: [88, 102],
  pylon_r: [192, 102],
} as const;

// Audited Palette-Law & 4-CVD/HC-safe gilded gunmetal sky-dreadnought + golden-cyan reactor ramps
const CITADEL_ARMOR_RAMP: MaterialRamp = [0x202730, 0x313c48, 0x485666, 0x67788a, 0x91a3b5];
const WING_PLATE_RAMP: MaterialRamp = [0x283440, 0x3c4d5e, 0x556c82, 0x768fa6, 0x9eb7cc];
const BRASS_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const SHUTTER_RAMP: MaterialRamp = [0x242930, 0x3b424c, E.brassDark, E.brass, E.brassHi];
const OTAKEBI_CORE_RAMP: MaterialRamp = [0x145e70, 0x1e8fa6, 0x38c7db, 0x8ef2ff, 0xfff0b0, 0xffffff];
const PLUME_RAMP: MaterialRamp = [0x15779c, 0x26b4db, 0x6ee6ff, 0xe8fcff];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];

function paintScorch(px: Px2x, cx: number, cy: number, r: number, seed: number, withEmber: boolean): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!px.inBounds(x, y)) continue;
      const u = Math.hypot(x - cx, y - cy) / Math.max(1, r) + (hash2d(x >> 1, y >> 1, seed) - 0.5) * 0.28;
      if (u > 1) continue;
      if (u < 0.22 && withEmber) {
        px.set(x, y, B.emberDim, 255, 0.34);
        if (u < 0.12) {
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
    const jx = i === steps ? 0 : (hash2d(i, seed, 91) - 0.5) * 8;
    const jy = i === steps ? 0 : (hash2d(seed, i, 92) - 0.5) * 8;
    const px1 = x0 + (x1 - x0) * t + jx;
    const py1 = y0 + (y1 - y0) * t + jy;
    px.line(px0 + 1, py0 + 1, px1 + 1, py1 + 1, E.brassHi, 220, 1);
    px.line(px0, py0, px1, py1, B.charDeep, 255, 2);
    if (ember && i >= 2 && i <= 4) {
      px.line(px0, py0, px1, py1, B.emberDim, 255, 1);
    }
    px0 = px1;
    py0 = py1;
  }
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(280, 180);

  // 1. Majestic swept-wing airborne battleship wingspan (facing DOWN +Y)
  const wings: Pt2[] = [
    [10, 48],
    [54, 24],
    [104, 18],
    [175, 18],
    [225, 24],
    [269, 48],
    [274, 118],
    [250, 142],
    [198, 134],
    [81, 134],
    [29, 142],
    [5, 118],
  ];
  px.shadePoly(wings, WING_PLATE_RAMP, { baseHeight: 0.72, specPower: 18, camberX: 0.36, camberY: 0.32 });

  // 2. Heavy gunmetal armored central command fuselage & forward battleship prow
  const fuselage: Pt2[] = [
    [84, 14],
    [195, 14],
    [206, 46],
    [202, 138],
    [174, 168],
    [140, 176],
    [105, 168],
    [77, 138],
    [73, 46],
  ];
  px.shadePoly(fuselage, CITADEL_ARMOR_RAMP, { baseHeight: 0.82, specPower: 20, camberX: 0.45, camberY: 0.25 });

  // 3. Twin massive stern jet-turbine engine nacelles (x = 76..108 & 172..204, y = 12..62)
  for (const nx of [78, 174]) {
    px.bevelPlate(nx, 12, 28, 52, STEEL_RAMP, 3, 0.86, 22);
    px.bevelPlate(nx + 4, 16, 20, 14, BRASS_RAMP, 2, 0.9, 22);
    // Glowing cyan intake ring on stern face
    px.rect(nx + 6, 12, 16, 4, 0x26b4db, 255, 0.92);
    px.setEmissive(nx + 13, 13, 0x6ee6ff, 220);
  }

  // 4. Gilded brass wing spars, armored leading edges & command crown
  px.bevelPlate(16, 108, 52, 26, BRASS_RAMP, 2, 0.84, 20);
  px.bevelPlate(212, 108, 52, 26, BRASS_RAMP, 2, 0.84, 20);
  px.bevelPlate(22, 42, 46, 24, BRASS_RAMP, 2, 0.82, 18);
  px.bevelPlate(212, 42, 46, 24, BRASS_RAMP, 2, 0.82, 18);
  // Wing panel ribs & rivets
  for (const wy of [74, 96]) {
    px.panelSeam(14, wy, 76, wy, 0x202730, 0x9eb7cc);
    px.panelSeam(204, wy, 265, wy, 0x202730, 0x9eb7cc);
  }
  for (let y = 36; y <= 146; y += 16) {
    px.rivet(82, y, E.rivet, 0x202730);
    px.rivet(196, y, E.rivet, 0x202730);
  }

  // 5. Elevated stern command bridge & forward bow ram sensor array
  px.bevelPlate(108, 22, 64, 26, STEEL_RAMP, 3, 0.9, 22);
  px.bevelPlate(116, 26, 48, 16, BRASS_RAMP, 2, 0.94, 24);
  px.bevelPlate(122, 34, 36, 5, [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi], 1, 0.96, 28);
  // Forward prow armored beak & glowing golden-white navigation beacons
  px.bevelPlate(112, 146, 56, 20, BRASS_RAMP, 2, 0.88, 22);
  px.bevelPlate(124, 152, 32, 16, STEEL_RAMP, 2, 0.92, 24);
  for (const lx of [102, 170]) {
    px.rect(lx, 154, 6, 4, FX.flashCream, 255, 0.95);
    px.setEmissive(lx + 2, 155, FX.flashCream, 225);
  }

  // 6. Phase 1 outer wing battery sockets (4) + Phase 2 concealed pylon hatches (2)
  for (const key of ['wing_fl', 'wing_fr', 'wing_rl', 'wing_rr'] as const) {
    const [sx, sy] = BOSS_S6_HARDPOINT_SOCKETS_2X[key];
    px.dome(sx, sy, 19, 19, [0x202730, E.steelDeep, E.steelDark, E.steel], 0.8, 18);
    for (let y = sy - 15; y <= sy + 15; y++) {
      for (let x = sx - 15; x <= sx + 15; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d <= 14.5) px.set(x, y, d > 12 ? 0x202730 : E.muzzle, 255, 0.2);
      }
    }
  }
  // Concealed armored wing-root hatches where Phase 2 plasma pylons unfold at (88, 102) & (192, 102)
  for (const key of ['pylon_l', 'pylon_r'] as const) {
    const [sx, sy] = BOSS_S6_HARDPOINT_SOCKETS_2X[key];
    px.bevelPlate(sx - 14, sy - 14, 28, 28, STEEL_RAMP, 2, 0.84, 18);
    px.panelSeam(sx - 12, sy, sx + 12, sy, 0x202730, E.brassHi);
    px.panelSeam(sx, sy - 12, sx, sy + 12, 0x202730, E.brassHi);
  }

  // 7. Central Command Core armored bay centered at (140, 90) — 60×52 bay
  px.bevelPlate(106, 60, 68, 60, BRASS_RAMP, 3, 0.88, 22);
  px.rect(110, 64, 60, 52, B.coreFrame, 255, 0.35);
  px.rect(112, 66, 56, 48, B.charDeep, 255, 0.18);

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s6_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeJetThrusterPlume(frame: 0 | 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [w, h] = BOSS_S6_THRUSTER_SIZE_2X; // 36×84 tight-cropped stern jet-thruster plume (flaring UP -Y)
  const px = new Px2x(w, h);
  const cx = w * 0.5;
  const pulse = 0.88 + 0.12 * Math.sin((frame / 4) * Math.PI * 2);
  const len = Math.round((h - 8) * pulse);
  for (let y = h - 1; y >= h - len; y--) {
    // progress = 0 at nozzle (bottom of plume sprite), 1 at feathered exhaust tip (top)
    const progress = (h - 1 - y) / Math.max(1, len);
    const halfW = (13.5 * (1 - progress * 0.72) + Math.sin(y * 0.45 + frame * 1.6) * 1.6);
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - cx) / Math.max(1, halfW);
      if (dx > 1) continue;
      const core = 1 - dx;
      const intensity = Math.max(0, Math.min(1, core * (1 - progress * 0.55)));
      const alpha = Math.round(intensity * (1 - progress * 0.65) * 235);
      if (alpha < 18) continue;
      const hex =
        intensity > 0.76
          ? PLUME_RAMP[3]!
          : intensity > 0.52
            ? PLUME_RAMP[2]!
            : intensity > 0.28
              ? PLUME_RAMP[1]!
              : PLUME_RAMP[0]!;
      px.set(x, y, hex, alpha, 0.5);
    }
  }
  return px.finalize(`boss_s6_thruster_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeScar(level: 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [sw, sh] = BOSS_S6_SCAR_SIZE_2X;
  const px = new Px2x(sw, sh);
  paintScorch(px, 34, 64, 14, 651, false);
  paintCrack(px, 16, 52, 58, 70, 61, false);
  if (level >= 2) {
    paintScorch(px, 64, 28, 15, 652, true);
    paintScorch(px, 54, 118, 15, 653, true);
    paintCrack(px, 14, 96, 52, 126, 62, true);
  }
  if (level >= 3) {
    paintScorch(px, 80, 92, 16, 654, true);
    paintScorch(px, 40, 108, 15, 655, true);
    paintCrack(px, 58, 44, 20, 18, 63, true);
    paintCrack(px, 56, 100, 18, 134, 64, true);
  }
  return px.finalize(`boss_s6_hull_scar_${level}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHulkSplit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(280, 180);
  // Broken blackened left & right swept wings + snapped command core fuselage
  const leftWing: Pt2[] = [
    [10, 50],
    [54, 26],
    [126, 20],
    [122, 160],
    [82, 138],
    [28, 142],
    [8, 118],
  ];
  const rightWing: Pt2[] = [
    [154, 20],
    [225, 26],
    [269, 50],
    [271, 118],
    [251, 142],
    [198, 138],
    [158, 160],
  ];
  px.shadePoly(leftWing, CHAR_RAMP, { baseHeight: 0.65, specPower: 10, camberX: 0.3, camberY: 0.25 });
  px.shadePoly(rightWing, CHAR_RAMP, { baseHeight: 0.65, specPower: 10, camberX: 0.3, camberY: 0.25 });
  // Scorched brass wing remnants
  px.bevelPlate(22, 108, 42, 22, [B.charDeep, E.brassDeep, E.brassDark], 2, 0.7, 10);
  px.bevelPlate(216, 108, 42, 22, [B.charDeep, E.brassDeep, E.brassDark], 2, 0.7, 10);
  // Jagged torn center fracture chasm
  for (let y = 18; y < 164; y++) {
    const xL = 122 + Math.round((hash2d(y >> 2, 1, 690) - 0.5) * 14);
    const xR = 158 + Math.round((hash2d(y >> 2, 2, 690) - 0.5) * 14);
    for (let x = xL; x <= xR; x++) {
      if (x === xL || x === xR) px.set(x, y, E.brass, 255, 0.75);
      else px.clear(x, y);
    }
  }
  for (const [x0, y0, x1, y1] of [
    [116, 52, 162, 60],
    [118, 92, 160, 86],
    [116, 128, 162, 120],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.brassLight, 255, 1);
  }
  for (const [sx, sy] of Object.values(BOSS_S6_HARDPOINT_SOCKETS_2X)) {
    paintScorch(px, sx, sy, 14, sx + sy, true);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s6_hulk_split', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeWingBattery(id: string, mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  const c = 17.5;
  // Twin heavy sky-battleship wing cannons pointing DOWN (+Y)
  for (const bx of [10, 20]) {
    px.cylinder(bx, 15, 4.6, 18, 'vertical', STEEL_RAMP, 0.82, 22);
    px.bevelPlate(bx - 0.5, 30, 5.6, 3, BRASS_RAMP, 1, 0.9, 24);
  }
  px.bevelPlate(6, 4, 24, 16, CITADEL_ARMOR_RAMP, 3, 0.88, 20);
  px.dome(c, 12, 9.0, 7.8, BRASS_RAMP, 0.92, 24);
  const opticX = mirror ? 22 : 12;
  px.bevelPlate(opticX - 2, 6, 6, 4, STEEL_RAMP, 1, 0.95, 20);
  px.rivet(8, 7, E.rivet, 0x202730);
  px.rivet(26, 7, E.rivet, 0x202730);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L3_AirUnits', 0.5, 0.45, 2, includeNormals);
}

function bakePlasmaPylon(id: string, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(30, 34);
  const cx = 14.5;
  const cy = 15.5;
  // Unfolded Phase 2 gilded plasma emitter pylon with twin forward prongs
  px.bevelPlate(4, 4, 22, 22, CITADEL_ARMOR_RAMP, 2, 0.86, 20);
  px.bevelPlate(6, 20, 6, 11, BRASS_RAMP, 1, 0.9, 22);
  px.bevelPlate(18, 20, 6, 11, BRASS_RAMP, 1, 0.9, 22);
  px.dome(cx, cy, 8.2, 8.2, BRASS_RAMP, 0.9, 22);
  px.dome(cx, cy, 5.2, 5.2, OTAKEBI_CORE_RAMP, 0.97, 28, 0x8ef2ff);
  px.rect(13, 21, 4, 9, 0x38c7db, 255, 0.94);
  px.setEmissive(14, 25, 0x8ef2ff, 235);
  px.outline(E.outline, 1, false);
  return px.finalize(id, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTurretWreck(variant: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 32);
  const c = 15.5;
  px.dome(c, c, 13.0, 13.0, CHAR_RAMP, 0.68, 12);
  paintScorch(px, c, c, 10.0, 670 + variant, true);
  px.line(7 + variant * 2, 10, 23, 20, E.brassLight, 255, 2);
  px.line(23, 9 + variant * 3, 9, 23, E.steelLight, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize(
    variant === 0 ? 'boss_s6_turret_wreck' : 'boss_s6_turret_wreck_1',
    'L3_AirUnits',
    0.5,
    0.5,
    2,
    includeNormals,
  );
}

function paintCoreFrame(px: Px2x): void {
  px.bevelPlate(0, 0, 60, 52, BRASS_RAMP, 3, 0.86, 20);
  px.rect(4, 4, 52, 44, B.charDeep, 255, 0.2);
  for (const [rx, ry] of [
    [2, 2],
    [55, 2],
    [2, 47],
    [55, 47],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.brassDeep);
  }
}

function paintOtakebiCore(px: Px2x): void {
  const cx = 29.5;
  const cy = 25.5;
  px.dome(cx, cy, 19.2, 17.6, BRASS_RAMP, 0.86, 22);
  for (let y = Math.floor(cy - 15); y <= Math.ceil(cy + 15); y++) {
    for (let x = Math.floor(cx - 17); x <= Math.ceil(cx + 17); x++) {
      const dx = (x - cx) / 16.5;
      const dy = (y - cy) / 14.5;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      // 8-fold imperial sunburst turbine core (blazing golden-cyan!)
      const rays = Math.cos(Math.atan2(dy, dx) * 8) * 0.13 * r;
      const heat = Math.max(0, Math.min(1, 1.06 - r * 0.9 + rays));
      const hex = pickRampHex(OTAKEBI_CORE_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.68 + nz * 0.32, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.48) * 255)));
    }
  }
  px.dome(cx - 1, cy - 1, 4.6, 4.0, [0x8ef2ff, 0xfff0b0, 0xffffff], 0.99, 28, 0xffffff);
}

function paintCitadelShutterLeaf(
  px: Px2x,
  ox: number,
  oy: number,
  side: 'left' | 'right',
  width: number,
  height: number,
): void {
  px.bevelPlate(ox, oy, width, height, SHUTTER_RAMP, 2, 0.88, 20);
  for (let y = oy + 5; y < oy + height - 5; y += 7) {
    px.panelSeam(ox + 3, y, ox + width - 4, y, 0x242930, E.brassHi);
  }
  const seamX = side === 'left' ? ox + width - 3 : ox + 1;
  px.rect(seamX, oy + 2, 2, height - 4, E.hazard, 255, 0.9);
  px.rivet(ox + 3, oy + 3, E.rivet, 0x242930);
  px.rivet(ox + width - 5, oy + height - 5, E.rivet, 0x242930);
}

function bakeCoreBay(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  paintCoreFrame(px);
  paintOtakebiCore(px);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s6_core_bay', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCoreLocked(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  paintCoreFrame(px);
  paintCitadelShutterLeaf(px, 4, 4, 'left', 26, 44);
  paintCitadelShutterLeaf(px, 30, 4, 'right', 26, 44);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s6_core_locked', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCoreExposed(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  paintCoreFrame(px);
  paintOtakebiCore(px);
  px.rect(4, 4, 4, 44, E.brassDark, 255, 0.8);
  px.rect(52, 4, 4, 44, E.brassDark, 255, 0.8);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s6_core_exposed', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeShutterLeaf(side: 'left' | 'right', includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 44);
  paintCitadelShutterLeaf(px, 0, 0, side, 26, 44);
  return px.finalize(
    side === 'left' ? 'boss_s6_shutter_left' : 'boss_s6_shutter_right',
    'L3_AirUnits',
    0.5,
    0.5,
    2,
    includeNormals,
  );
}

export function bakeBossS6Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals ?? true;
  const list: BakedSprite2x[] = [
    bakeHull(includeNormals),
    bakeJetThrusterPlume(0, includeNormals),
    bakeJetThrusterPlume(1, includeNormals),
    bakeJetThrusterPlume(2, includeNormals),
    bakeJetThrusterPlume(3, includeNormals),
    bakeScar(1, includeNormals),
    bakeScar(2, includeNormals),
    bakeScar(3, includeNormals),
    bakeHulkSplit(includeNormals),
    bakeWingBattery('boss_s6_wing_fl', false, includeNormals),
    bakeWingBattery('boss_s6_wing_fr', true, includeNormals),
    bakeWingBattery('boss_s6_wing_rl', false, includeNormals),
    bakeWingBattery('boss_s6_wing_rr', true, includeNormals),
    bakePlasmaPylon('boss_s6_pylon_l', includeNormals),
    bakePlasmaPylon('boss_s6_pylon_r', includeNormals),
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
