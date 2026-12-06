/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Sector 1 Boss: Siege-Tank Colossus (`232×152`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * ALL Boss sprites belong to `'L2_GroundUnits'` at `pixelScale: 2` so player/enemy air shadows
 * on `L2b_AirShadows` visibly glide across the Colossus armor deck and weapon flashes.
 */
import { BOSS_S1, ENEMY, FX, GROUND_FX } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp } from './px2x';

const B = BOSS_S1;
const E = ENEMY;

/** Core bay center in `boss_s1_hull` (`232×152`) local 2× pixel space. */
export const BOSS_S1_CORE_CENTER_2X = [116, 76] as const;

/** Tight-cropped single-side animated tread strip dimensions (`34×144` native 2× px). */
export const BOSS_S1_TREAD_SIZE_2X = [34, 144] as const;

/** Tight-cropped half-hull progressive battle scar strip dimensions (`82×136` native 2× px). */
export const BOSS_S1_SCAR_SIZE_2X = [82, 136] as const;

/** 4 independent turret socket centers in `boss_s1_hull` (`232×152`) local 2× pixel space. */
export const BOSS_S1_TURRET_SOCKETS_2X = {
  fl: [68, 104],
  fr: [162, 104],
  rl: [68, 44],
  rr: [162, 44],
} as const;

const ARMOR_RAMP: MaterialRamp = [B.armorDeep, B.armorDark, B.armor, B.armorLight, B.armorHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const SHUTTER_RAMP: MaterialRamp = [E.steelDeep, B.coreFrame, B.shutter, B.shutterLight, B.shutterHi];
const REACTOR_RAMP: MaterialRamp = [B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot, B.coreWhite];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Colossus Hull (`232×152`)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(232, 152);

  // Outer track cutouts (x = 0..31 and x = 200..231) stay 100% transparent so animated
  // `boss_s1_treads_{0..3}` draw cleanly UNDER `boss_s1_hull` while sponsons & dozer sit ON TOP.
  // Inner structural tread wells stay tucked strictly behind sponsons (x = 33..39 / 192..198).
  px.rect(33, 8, 7, 136, E.tread, 255, 0.25);
  px.rect(192, 8, 7, 136, E.tread, 255, 0.25);

  // Heavy beveled armored side sponsons (x = 33..47, x = 184..198; crisp 1px outline lands at 32 & 199)
  px.bevelPlate(33, 8, 15, 136, ARMOR_RAMP, 3, 0.72, 14);
  px.bevelPlate(184, 8, 15, 136, ARMOR_RAMP, 3, 0.72, 14);
  for (let y = 14; y <= 136; y += 10) {
    px.rivet(36, y, E.rivet, B.armorDeep);
    px.rivet(43, y + 4, E.rivet, B.armorDeep);
    px.rivet(188, y, E.rivet, B.armorDeep);
    px.rivet(195, y + 4, E.rivet, B.armorDeep);
  }

  // Main dreadnought armored hull body (x = 48..184, y = 12..140)
  px.bevelPlate(48, 12, 136, 128, ARMOR_RAMP, 4, 0.7, 14);

  // Multi-tier modular beveled armor deck plates with recessed panel seams & corner rivets
  const deckPlates: readonly (readonly [number, number, number, number])[] = [
    [50, 14, 65, 28],
    [117, 14, 65, 28],
    [50, 44, 34, 88],
    [148, 44, 34, 88],
    [86, 108, 60, 24],
  ];
  for (const [x, y, w, h] of deckPlates) {
    px.bevelPlate(x, y, w, h, ARMOR_RAMP, 3, 0.76, 16);
    px.panelSeam(x, y + h - 1, x + w - 1, y + h - 1, B.plateSeam, B.armorHi);
    px.panelSeam(x + w - 1, y, x + w - 1, y + h - 1, B.plateSeam, B.armorHi);
    px.rivet(x + 4, y + 4, E.rivet, B.armorDeep);
    px.rivet(x + w - 7, y + 4, E.rivet, B.armorDeep);
    px.rivet(x + 4, y + h - 7, E.rivet, B.armorDeep);
    px.rivet(x + w - 7, y + h - 7, E.rivet, B.armorDeep);
  }

  // Subtle battle-weathered armor micro-grain across deck plates
  for (let y = 16; y < 134; y += 2) {
    for (let x = 52; x < 180; x += 2) {
      const n = hash2d(x, y, 404);
      if (n > 0.94) px.set(x, y, B.armorDark, 255, 0.7);
      else if (n < 0.04) px.set(x, y, B.armorLight, 255, 0.78);
    }
  }

  // Rear engine deck: recessed radiator exhaust louvers + twin heavy circular exhaust stacks
  for (let x = 58; x < 174; x += 6) {
    if (x >= 100 && x <= 130) continue;
    px.rect(x, 19, 2, 16, B.plateSeam, 255, 0.3);
    px.rect(x + 2, 19, 2, 16, B.armorLight, 255, 0.72);
  }
  for (const ex of [109, 123]) {
    px.dome(ex, 27, 6.8, 6.8, STEEL_RAMP, 0.85, 22);
    px.dome(ex, 27, 4.2, 4.2, [B.charDeep, B.char, B.charLight], 0.4, 8);
  }

  // Sloped front glacis (y = 132..142) + massive riveted gunmetal dozer blade (y = 141..150)
  px.bevelPlate(44, 132, 144, 10, [B.armorDeep, B.armorDark, B.armor, B.armorLight], 2, 0.65, 16);
  px.bevelPlate(36, 141, 160, 10, STEEL_RAMP, 2, 0.76, 20);
  for (let x = 42; x < 192; x += 12) {
    px.panelSeam(x, 142, x, 149, E.steelDeep, E.steelHi);
    px.rivet(x + 4, 144, E.rivet, E.steelDeep);
  }

  // Hazard corner warning chevrons on front glacis flanks
  for (let i = 0; i < 12; i++) {
    const col = ((i >> 1) & 1) === 0 ? E.hazard : E.outline;
    px.rect(48 + i, 132 - Math.floor(i * 0.5), 2, 4, col, 255, 0.78);
    px.rect(182 - i, 132 - Math.floor(i * 0.5), 2, 4, col, 255, 0.78);
  }

  // Twin armored floodlights on front glacis (with emissive lens glow)
  for (const hx of [60, 166]) {
    px.bevelPlate(hx, 135, 8, 5, STEEL_RAMP, 1, 0.82, 18);
    px.rect(hx + 2, 136, 4, 3, FX.flashCream, 255, 0.92);
    px.setEmissive(hx + 3, 137, FX.flashCream, 230);
    px.setEmissive(hx + 4, 137, FX.flashWhite, 240);
  }

  // 4 dark recessed armored turret socket bays at BOSS_S1_TURRET_SOCKETS_2X
  for (const [sx, sy] of Object.values(BOSS_S1_TURRET_SOCKETS_2X)) {
    px.dome(sx, sy, 22, 22, [B.plateSeam, E.steelDeep, E.steelDark, E.steel], 0.74, 16);
    for (let y = sy - 18; y <= sy + 18; y++) {
      for (let x = sx - 18; x <= sx + 18; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d <= 17.5) {
          px.set(x, y, d > 15 ? B.armorDeep : E.muzzle, 255, 0.22);
        }
      }
    }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      px.rivet(sx + Math.cos(a) * 19.5, sy + Math.sin(a) * 19.5, E.rivet, E.steelDeep);
    }
  }

  // Central recessed core bay frame centered at BOSS_S1_CORE_CENTER_2X = [116, 76]
  // Bay interior: 64×56 -> x = 84..148, y = 48..104
  px.bevelPlate(80, 44, 72, 64, STEEL_RAMP, 3, 0.84, 18);
  px.rect(84, 48, 64, 56, B.coreFrame, 255, 0.35);
  px.rect(86, 50, 60, 52, B.charDeep, 255, 0.18);
  for (const [rx, ry] of [
    [82, 46],
    [148, 46],
    [82, 104],
    [148, 104],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s1_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4-Phase Tight-Cropped Single-Side Articulated Tread Strip (`34×144`, drawn L & mirrored R)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossTreads(frame: 0 | 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  const [tw, th] = BOSS_S1_TREAD_SIZE_2X; // 34×144 (maps identically to x=0..33 / 198..231, y=4..147)
  const px = new Px2x(tw, th);
  const phase = frame * 2; // 4 phases over 8px cleat pitch

  for (let yLocal = 0; yLocal < th; yLocal++) {
    const y = yLocal + 4;
    const link = mod(y + phase, 8);
    const isEndCap = yLocal === 0 || yLocal === th - 1;
    for (let lx = 0; lx < tw; lx++) {
      const isRail = lx <= 2 || lx >= 31;
      const isGuide = (lx >= 9 && lx <= 12) || (lx >= 21 && lx <= 24);
      let hex: number;
      let hVal = 0.45;
      let ny = 0;

      if (isEndCap) {
        hex = E.outline;
        hVal = 0.2;
      } else if (isRail) {
        hex = lx === 0 || lx === 33 ? E.outline : lx === 1 || lx === 32 ? E.steelDark : E.steelDeep;
        hVal = 0.55;
      } else if (link === 0) {
        // Sunlit top bevel of raised track cleat
        hex = isGuide ? E.steelHi : E.steelLight;
        hVal = 0.8;
        ny = -0.7;
      } else if (link === 1) {
        // Flat crown of cleat
        hex = isGuide ? E.steelLight : E.steel;
        hVal = 0.78;
        ny = -0.15;
      } else if (link === 2) {
        // Shaded underside of cleat
        hex = E.steelDark;
        hVal = 0.62;
        ny = 0.65;
      } else if (link === 3 || link === 4) {
        // Mid-plate steel pad with recessed bolt groove
        hex = lx > 4 && lx < 29 && lx % 5 === 0 ? E.steelDeep : E.treadLight;
        hVal = 0.5;
      } else if (link === 5) {
        hex = E.tread;
        hVal = 0.35;
      } else {
        // Deep link hinge trough
        hex = link === 6 ? E.outline : E.tread;
        hVal = 0.2;
        ny = 0.4;
      }

      // Subtle cylindrical wrap shading near front/rear track rollers
      if (!isEndCap && (yLocal < 10 || yLocal > th - 11)) {
        if (hex === E.steelLight) hex = E.steel;
        else if (hex === E.steel) hex = E.steelDark;
        else if (hex === E.treadLight) hex = E.tread;
      }

      px.set(lx, yLocal, hex, 255, hVal, 0, ny, Math.sqrt(Math.max(0.2, 1 - ny * ny)));
    }
  }
  return px.finalize(`boss_s1_treads_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Progressive Tight-Cropped Half-Hull Damage Scar Strip (`82×136`, drawn L & mirrored R)
// ─────────────────────────────────────────────────────────────────────────────

function paintScorchBlast(px: Px2x, cx: number, cy: number, r: number, seed: number, withEmber: boolean): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!px.inBounds(x, y)) continue;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) / Math.max(1, r);
      const jitter = (hash2d(x >> 1, y >> 1, seed) - 0.5) * 0.28;
      const u = d + jitter;
      if (u > 1) continue;
      if (u < 0.25 && withEmber) {
        px.set(x, y, B.emberDim, 255, 0.35);
        if (u < 0.14) {
          px.set(x, y, B.coreDark, 255, 0.4);
          px.setEmissive(x, y, B.core, 210);
        }
      } else if (u < 0.5) {
        px.set(x, y, B.charDeep, 235, 0.28);
      } else if (u < 0.75) {
        px.set(x, y, B.char, 195, 0.36);
      } else {
        px.set(x, y, GROUND_FX.scorchAsh, 130, 0.44);
      }
    }
  }
}

function paintArmorCrack(
  px: Px2x,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  ember = false,
): void {
  const steps = 6;
  let px0 = x0;
  let py0 = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const jx = i === steps ? 0 : (hash2d(i, seed, 91) - 0.5) * 8;
    const jy = i === steps ? 0 : (hash2d(seed, i, 92) - 0.5) * 8;
    const px1 = x0 + (x1 - x0) * t + jx;
    const py1 = y0 + (y1 - y0) * t + jy;
    px.line(px0 + 1, py0 + 1, px1 + 1, py1 + 1, B.armorHi, 220, 1);
    px.line(px0, py0, px1, py1, B.charDeep, 255, 2);
    if (ember && i >= 2 && i <= 4) {
      px.line(px0, py0, px1, py1, B.emberDim, 255, 1);
      px.setEmissive(Math.round(px0), Math.round(py0), B.coreDark, 180);
    }
    px0 = px1;
    py0 = py1;
  }
}

function bakeBossHullScar(level: 1 | 2 | 3, includeNormals: boolean): BakedSprite2x {
  // Tight-cropped left half-hull scar strip (`82×136`, covering hull x=34..115, y=10..145;
  // placed at logical `(-20.5, +1)` and mirrored `(+20.5, +1)` via `BOSS_S1_VISUAL_SPEC`).
  const [sw, sh] = BOSS_S1_SCAR_SIZE_2X;
  const px = new Px2x(sw, sh);

  // Stage 1: initial scorch blasts & cracked glacis/sponson seams
  paintScorchBlast(px, 32, 62, 13, 101, false);
  paintArmorCrack(px, 18, 52, 48, 64, 11, false);
  paintArmorCrack(px, 44, 108, 72, 124, 12, false);

  if (level >= 2) {
    // Stage 2: deeper hull breaches across rear radiator & front glacis + dim embers
    paintScorchBlast(px, 64, 20, 15, 201, true);
    paintScorchBlast(px, 52, 116, 15, 202, true);
    paintArmorCrack(px, 8, 30, 40, 48, 21, true);
    paintArmorCrack(px, 50, 106, 78, 130, 23, true);
  }

  if (level >= 3) {
    // Stage 3: catastrophic structural fractures & hot ember fissures radiating from core bay
    paintScorchBlast(px, 76, 108, 16, 301, true);
    paintScorchBlast(px, 42, 112, 15, 302, true);
    paintScorchBlast(px, 34, 38, 15, 303, true);
    paintArmorCrack(px, 50, 38, 16, 10, 31, true);
    paintArmorCrack(px, 50, 94, 14, 128, 33, true);
  }

  return px.finalize(`boss_s1_hull_scar_${level}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Split Blackened Smoldering Aftermath Wreck (`232×152`)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossHulkSplit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(232, 152);

  // Buckled charred left & right outer treads
  for (const tx of [2, 192]) {
    for (let y = 8; y < 144; y++) {
      const buckle = Math.round(Math.sin(y * 0.08 + tx) * 2);
      for (let x = tx; x < tx + 38; x++) {
        const xx = x + buckle;
        if (!px.inBounds(xx, y)) continue;
        const link = y % 8;
        const hex = link < 2 ? B.charLight : link < 5 ? B.char : B.charDeep;
        px.set(xx, y, hex, 255, 0.35 + (link < 2 ? 0.2 : 0));
      }
    }
  }

  // Split port & starboard blackened hull halves (torn apart down x = 104..128)
  px.bevelPlate(36, 12, 68, 128, CHAR_RAMP, 3, 0.65, 10);
  px.bevelPlate(128, 12, 68, 128, CHAR_RAMP, 3, 0.65, 10);

  // Scorched olive remnants clinging to outer sponsons
  px.bevelPlate(38, 20, 24, 108, [B.charDeep, B.armorDeep, B.armorDark, B.armor], 2, 0.7, 10);
  px.bevelPlate(170, 20, 24, 108, [B.charDeep, B.armorDeep, B.armorDark, B.armor], 2, 0.7, 10);

  // Broken split dozer blade halves
  px.bevelPlate(38, 138, 62, 10, CHAR_RAMP, 2, 0.68, 14);
  px.bevelPlate(132, 138, 62, 10, CHAR_RAMP, 2, 0.68, 14);

  // Jagged central blast chasm with twisted girders & glowing smoldering reactor slag
  for (let y = 14; y < 140; y++) {
    const jL = Math.round((hash2d(y >> 2, 1, 505) - 0.5) * 14);
    const jR = Math.round((hash2d(y >> 2, 2, 505) - 0.5) * 14);
    const xL = 102 + jL;
    const xR = 130 + jR;
    for (let x = xL; x <= xR; x++) {
      if (x === xL || x === xR) {
        px.set(x, y, E.steel, 255, 0.75);
      } else if (x === xL + 1 || x === xR - 1) {
        px.set(x, y, B.charLight, 255, 0.5);
      } else {
        px.clear(x, y);
      }
    }
  }

  // Twisted broken steel ribs bridging across the blown-out reactor cavity
  for (const [x0, y0, x1, y1] of [
    [94, 46, 136, 56],
    [98, 72, 134, 68],
    [96, 98, 138, 88],
    [100, 118, 130, 124],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelLight, 255, 1);
  }

  // Smoldering ember pools inside the destroyed core & turret rings
  paintScorchBlast(px, 102, 76, 16, 601, true);
  paintScorchBlast(px, 130, 76, 16, 602, true);
  for (const [sx, sy] of Object.values(BOSS_S1_TURRET_SOCKETS_2X)) {
    paintScorchBlast(px, sx, sy, 15, sx + sy, true);
  }

  px.outline(E.outline, 1, false);
  return px.finalize('boss_s1_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4 Independent Articulated Boss Turrets + 2 Wrecked Sockets
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossTurretTwin(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  const c = 17.5;
  // Twin heavy autocannon barrels pointing down (+Y) with cooling collars & muzzle brakes
  for (const bx of [11, 20]) {
    px.cylinder(bx, 18, 4.5, 15, 'vertical', STEEL_RAMP, 0.76, 20);
    px.bevelPlate(bx - 0.5, 29, 5.5, 4, STEEL_RAMP, 1, 0.84, 22);
    px.rect(bx + 1, 33, 2, 2, E.muzzle, 255, 0.2);
  }
  // Armored gun mantlet bar
  px.bevelPlate(9, 19, 18, 5, ARMOR_RAMP, 1, 0.82, 16);
  // Heavy domed cast-armor turret cupola
  px.dome(c, c - 2, 13.5, 13.0, ARMOR_RAMP, 0.86, 20);
  // Commander cupola hatch (mirrored left vs right)
  const hx = mirror ? 22.5 : 12.5;
  px.dome(hx, 11.5, 3.6, 3.6, [B.armorDeep, B.armorDark, B.armorLight, B.armorHi], 0.94, 18);
  // Radial bolt flange ring
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.35;
    px.rivet(c + Math.cos(a) * 10.5, c - 2 + Math.sin(a) * 10.5, E.rivet, B.armorDeep);
  }
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_s1_turret_fr' : 'boss_s1_turret_fl', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossTurretRocket(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40);
  // Heavy beveled square armored 9-tube rocket pod housing
  px.bevelPlate(4, 4, 32, 30, ARMOR_RAMP, 3, 0.82, 16);
  // Recessed dark launcher bay
  px.rect(7, 7, 26, 24, E.steelDeep, 255, 0.4);
  // 3×3 array of 9 armored rocket launch tubes with warhead tips
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const tx = 11.5 + col * 8;
      const ty = 11.5 + row * 7.5;
      px.dome(tx, ty, 3.4, 3.2, STEEL_RAMP, 0.84, 18);
      px.dome(tx, ty, 1.8, 1.8, [E.muzzle, E.steelDeep, E.steelLight], 0.35, 10);
      px.set(tx - 0.5, ty - 0.5, E.warnRed, 255, 0.72);
    }
  }
  // Forward armored blast deflector lip
  px.bevelPlate(7, 33, 26, 4, STEEL_RAMP, 1, 0.86, 18);
  for (const [rx, ry] of [
    [6, 6],
    [32, 6],
    [6, 31],
    [32, 31],
  ] as const) {
    px.rivet(rx, ry, E.rivet, B.armorDeep);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s1_turret_rl', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossTurretGatling(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40);
  const cx = 19.5;
  // 5-barrel rotary gatling cluster pointing down (+Y)
  for (const bx of [13, 15.5, 18, 20.5, 23]) {
    px.cylinder(bx, 18, 2.6, 19, 'vertical', STEEL_RAMP, 0.76, 22);
  }
  // Twin rotary barrel clamping rings
  px.bevelPlate(12, 23, 15, 3, STEEL_RAMP, 1, 0.86, 22);
  px.bevelPlate(12, 32, 15, 3, STEEL_RAMP, 1, 0.86, 22);
  // Side armored ammo feed drum
  px.cylinder(27, 9, 8, 14, 'vertical', ARMOR_RAMP, 0.8, 16);
  px.panelSeam(28, 15, 34, 15, B.armorDeep, B.armorHi);
  // Heavy cylindrical gun housing & rotating cupola dome
  px.bevelPlate(8, 6, 21, 15, ARMOR_RAMP, 3, 0.84, 18);
  px.dome(cx - 1, 13, 8.2, 7.6, STEEL_RAMP, 0.9, 22);
  px.rivet(10, 8, E.rivet, B.armorDeep);
  px.rivet(26, 8, E.rivet, B.armorDeep);
  px.rivet(10, 18, E.rivet, B.armorDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_s1_turret_rr', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossTurretWreck(variant: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  const c = 17.5;
  // Shattered charred steel turret ring
  px.dome(c, c, 14.5, 14.5, CHAR_RAMP, 0.7, 12);
  // Blown-out blackened interior socket pit
  for (let y = 5; y < 31; y++) {
    for (let x = 5; x < 31; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d < 10.5) {
        const n = hash2d(x, y, variant === 0 ? 701 : 702);
        px.set(x, y, n < 0.14 ? B.emberDim : n < 0.55 ? B.charDeep : B.char, 255, 0.25);
        if (n < 0.05 && d < 6) {
          px.set(x, y, B.coreDark, 255, 0.35);
          px.setEmissive(x, y, B.core, 210);
        }
      }
    }
  }
  // Jagged bent steel rebar & broken armor shards
  if (variant === 0) {
    px.line(8, 12, 16, 17, E.steelLight, 255, 2);
    px.line(27, 10, 20, 18, E.steel, 255, 2);
    px.line(12, 26, 19, 20, E.steelLight, 255, 2);
    px.bevelPlate(6, 20, 7, 6, CHAR_RAMP, 1, 0.75, 10);
  } else {
    px.line(9, 24, 17, 15, E.steelLight, 255, 2);
    px.line(25, 25, 19, 17, E.steel, 255, 2);
    px.line(16, 8, 22, 14, E.steelLight, 255, 2);
    px.bevelPlate(21, 7, 8, 6, CHAR_RAMP, 1, 0.75, 10);
  }
  px.outline(E.outline, 1, false);
  return px.finalize(variant === 0 ? 'boss_s1_turret_wreck' : 'boss_s1_turret_wreck_1', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Recessed Glowing Reactor Core & Independent Sliding Blast Shutters
// ─────────────────────────────────────────────────────────────────────────────

function paintCoreFrame(px: Px2x): void {
  px.bevelPlate(0, 0, 64, 56, STEEL_RAMP, 3, 0.8, 16);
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

function paintGlowingReactor(px: Px2x): void {
  const cx = 31.5;
  const cy = 27.5;
  // 4 heavy diagonal containment power conduits
  for (const [x0, y0, x1, y1] of [
    [6, 6, 20, 18],
    [57, 6, 43, 18],
    [6, 49, 20, 37],
    [57, 49, 43, 37],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 4);
    px.line(x0, y0, x1, y1, E.steelHi, 255, 1);
  }
  // Armored circular turbine containment ring
  px.dome(cx, cy, 20.5, 19.5, STEEL_RAMP, 0.84, 22);
  px.dome(cx, cy, 17.5, 16.5, [B.charDeep, B.coreDeep, B.coreDark], 0.5, 12);

  // Glowing radial molten amber-gold reactor turbine with rotating vane shading + emissive mask!
  for (let y = Math.floor(cy - 16); y <= Math.ceil(cy + 16); y++) {
    for (let x = Math.floor(cx - 17); x <= Math.ceil(cx + 17); x++) {
      const dx = (x - cx) / 16.5;
      const dy = (y - cy) / 15.5;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const ang = Math.atan2(dy, dx);
      const vane = Math.cos(ang * 6) * 0.12 * r;
      const flick = (hash2d(x, y, 606) - 0.5) * 0.08;
      const heat = Math.max(0, Math.min(1, 1.05 - r * 0.92 + vane + flick));
      const hex = pickRampHex(REACTOR_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.65 + nz * 0.35, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.55) * 255)));
    }
  }
  // White-hot inner specular core jewel
  px.dome(cx - 1.5, cy - 1.5, 4.5, 4.0, [B.coreLight, B.coreHot, B.coreWhite], 0.98, 28, B.coreWhite);
}

function paintShutterLeaf(
  px: Px2x,
  ox: number,
  oy: number,
  side: 'left' | 'right',
  width: number,
  height: number,
): void {
  px.bevelPlate(ox, oy, width, height, SHUTTER_RAMP, 3, 0.86, 18);
  // Diagonal structural armor reinforcement ribs
  for (let y = 6; y < height - 10; y += 12) {
    if (side === 'left') {
      px.panelSeam(ox + 3, oy + y, ox + width - 7, oy + y + 6, E.steelDeep, B.shutterHi);
    } else {
      px.panelSeam(ox + width - 4, oy + y, ox + 6, oy + y + 6, E.steelDeep, B.shutterHi);
    }
  }
  // Yellow-black hazard warning chevron strip along the meeting edge
  const edgeX = side === 'left' ? ox + width - 5 : ox + 1;
  for (let y = 3; y < height - 3; y++) {
    for (let dx = 0; dx < 4; dx++) {
      const band = (((y + (side === 'left' ? dx : -dx)) >> 2) & 1) === 0;
      px.set(edgeX + dx, oy + y, band ? E.hazard : E.outline, 255, 0.88);
    }
  }
  // Heavy locking clamp latch on meeting seam
  const clampX = side === 'left' ? ox + width - 8 : ox;
  px.bevelPlate(clampX, oy + Math.floor(height / 2) - 5, 8, 10, STEEL_RAMP, 1, 0.92, 20);
  // Corner rivets
  px.rivet(ox + 3, oy + 3, E.rivet, E.steelDeep);
  px.rivet(ox + width - 6, oy + 3, E.rivet, E.steelDeep);
  px.rivet(ox + 3, oy + height - 6, E.rivet, E.steelDeep);
  px.rivet(ox + width - 6, oy + height - 6, E.rivet, E.steelDeep);
}

function bakeBossCoreBay(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 56);
  paintCoreFrame(px);
  paintGlowingReactor(px);
  return px.finalize('boss_s1_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossShutter(side: 'left' | 'right', includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(28, 48);
  paintShutterLeaf(px, 0, 0, side, 28, 48);
  return px.finalize(`boss_s1_shutter_${side}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossCoreLocked(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 56);
  paintCoreFrame(px);
  // Closed 28×48 left & right shutter doors inside the 56×48 frame interior (x=4..59, y=4..51)
  paintShutterLeaf(px, 4, 4, 'left', 28, 48);
  paintShutterLeaf(px, 32, 4, 'right', 28, 48);
  // Central dark locking seam
  px.line(31, 4, 31, 51, E.outline, 255, 2);
  return px.finalize('boss_s1_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossCoreExposed(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 56);
  paintCoreFrame(px);
  // Retracted shutter edges tucked into left/right bay pockets
  px.bevelPlate(4, 4, 6, 48, SHUTTER_RAMP, 1, 0.88, 16);
  px.bevelPlate(54, 4, 6, 48, SHUTTER_RAMP, 1, 0.88, 16);
  paintGlowingReactor(px);
  return px.finalize('boss_s1_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry point
// ─────────────────────────────────────────────────────────────────────────────

/** Bake all 20 native 2× Sector 1 Boss Siege-Tank Colossus sprites (`L2_GroundUnits`). */
export function bakeBossS1Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const sprites: BakedSprite2x[] = [
    bakeBossHull(includeNormals),
    bakeBossTreads(0, includeNormals),
    bakeBossTreads(1, includeNormals),
    bakeBossTreads(2, includeNormals),
    bakeBossTreads(3, includeNormals),
    bakeBossHullScar(1, includeNormals),
    bakeBossHullScar(2, includeNormals),
    bakeBossHullScar(3, includeNormals),
    bakeBossHulkSplit(includeNormals),
    bakeBossTurretTwin(false, includeNormals),
    bakeBossTurretTwin(true, includeNormals),
    bakeBossTurretRocket(includeNormals),
    bakeBossTurretGatling(includeNormals),
    bakeBossTurretWreck(0, includeNormals),
    bakeBossTurretWreck(1, includeNormals),
    bakeBossCoreBay(includeNormals),
    bakeBossShutter('left', includeNormals),
    bakeBossShutter('right', includeNormals),
    bakeBossCoreLocked(includeNormals),
    bakeBossCoreExposed(includeNormals),
  ];

  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}
