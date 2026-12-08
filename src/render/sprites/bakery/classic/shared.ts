/**
 * Shared 5-Path CVD/High-Contrast Audited Material Ramps & 2× HD Pixel-Art Helpers
 * for Classic *Fire Shark* (1990) Boss & Mini-Boss Sprites.
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX, POWER, V03_LIVING, WEAPON, type RenderLayerId } from '../../../palette';
import { Px2x, hash2d, pickRampHex, type BakedSprite2x, type MaterialRamp } from '../px2x';

export const E = ENEMY;
export const B = BOSS_S1;
export const V = V03_LIVING;

export const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
export const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];
export const AMBER_CORE_RAMP: MaterialRamp = [B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot, B.coreWhite];
export const CYAN_CORE_RAMP: MaterialRamp = [0x0c445c, 0x15779c, 0x26b4db, 0x6ee6ff, 0xc8fbff, 0xffffff];
export const EMERALD_CORE_RAMP: MaterialRamp = [0x0a4a24, 0x148c42, 0x24d664, 0x7eff9e, 0xd4ffd4, 0xffffff];
export const COBALT_CORE_RAMP: MaterialRamp = [0x0b265c, 0x1656c8, 0x3088ff, 0x6cb8ff, 0xbce4ff, 0xffffff];
export const WAKE_RAMP: MaterialRamp = [V.geyserBase, V.geyserMid, V.geyserFoam];
export const GLASS_RAMP: MaterialRamp = [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];

// Stage 1 Super-Tank: bright warm olive-khaki armor
export const S1_KHAKI_OLIVE: MaterialRamp = [0x2b3016, 0x454d24, 0x677237, 0x8e9a50, 0xb8c474];

// Stage 2 Gantry-Crawler: dark olive-gunmetal & bronze-steel
export const C2_GANTRY_RAMP: MaterialRamp = [0x1c2017, 0x2e3426, 0x454e39, 0x636f52, 0x889673];
export const C2_TRIM_RAMP: MaterialRamp = [0x262922, 0x3c4136, 0x565d4e, 0x78806e, 0x9ca492];

// Stage 3 Emerald Battleship: rich naval emerald-jade & riveted copper deck walks
export const C3_EMERALD_RAMP: MaterialRamp = [0x112b1b, 0x1c472c, 0x2b6b42, 0x45945f, 0x72bd88];
export const C3_DECK_RAMP: MaterialRamp = [0x0d2115, 0x183825, 0x255437, 0x38754e, 0x569c6d];
export const C3_COPPER_RAMP: MaterialRamp = [0x472d18, 0x6b4528, 0x96633c, 0xbd8457];

// Stage 4 Domed Rail Fortress: heavy olive-brown iron & warm bronze-amber vents
export const C4_IRON_RAMP: MaterialRamp = [0x262317, 0x3d3824, 0x595236, 0x7a714b, 0xa3986a];
export const C4_BRONZE_RAMP: MaterialRamp = [0x4a2f14, 0x784c1e, 0xa86f2c, 0xd49642, 0xf2c26b];

// Stage 5 Hover-Tank: cool metallic silver-periwinkle / blue-slate (H ~220-232°, S <= 0.30 -> 0 forbidden magenta!)
export const C5_SILVER_BLUE_RAMP: MaterialRamp = [0x242c3b, 0x39455c, 0x586885, 0x8092b0, 0xb0c0db, 0xdce6f5];
export const C5_RAIL_OLIVE_RAMP: MaterialRamp = [0x24281e, 0x3b4031, 0x565c47, 0x787f64];

// Stage 6 Flying-Wing Super-Bomber: dark stealth olive-charcoal camo + rust tail
export const C6_CAMO_DARK: MaterialRamp = [0x181c14, 0x2a3022, 0x424a34, 0x5f684b, 0x848d68];
export const C6_CAMO_TAN: MaterialRamp = [0x3b3826, 0x59543a, 0x7a7350, 0x9e956b];
export const C6_RUST_TAIL: MaterialRamp = [0x381912, 0x57281c, 0x783a28, 0x9c5039];

// Stage 7 Silver-Gold Bomber Trio: polished aircraft silver + vivid gold squadron stripes
export const C7_SILVER_RAMP: MaterialRamp = [0x3b444f, 0x5d6978, 0x8694a3, 0xb5c2cf, 0xe1eaf2, 0xffffff];
export const C7_GOLD_RAMP: MaterialRamp = [POWER.goldDeep, 0xd49416, POWER.gold, POWER.goldHi, FX.flashWhite];

// Stage 8 Maroon-Charcoal Supercarrier: strictly warm rust-maroon (G > B, H ~8-14°, 100% CVD-safe!) + olive spine
export const C8_MAROON_RAMP: MaterialRamp = [0x24100d, 0x3d1b15, 0x5e2a20, 0x803c2e, 0xa65341];
export const C8_SPINE_RAMP: MaterialRamp = [0x2e3326, 0x474e3b, 0x677056, 0x8b9476, 0xb3bc9d];
export const C8_CHARCOAL_RAMP: MaterialRamp = [0x17181a, 0x26282b, 0x3a3d42, 0x52565c];

// Stage 9 Crimson-Emerald Ice-Hovercraft Trio: warm crimson + neon emerald plenum + amber deck + black rubber skirt
export const C9_CRIMSON_RAMP: MaterialRamp = [E.blimpRedDeep, E.blimpRedDark, E.blimpRed, E.blimpRedLight, E.blimpRedHi];
export const C9_EMERALD_RAMP: MaterialRamp = [0x0b4220, 0x14823a, 0x22cc58, 0x6eff96];
export const C9_SKIRT_RAMP: MaterialRamp = [0x111316, 0x1e2226, 0x31373d, 0x4b535c];

// Stage 10 Citadel Juggernaut Mega-Fortress: dark gunmetal citadel + crimson radiator trim + lime-yellow quad nozzles
export const C10_GUNMETAL_RAMP: MaterialRamp = [0x161a1f, 0x252b33, 0x39414d, 0x535e6e, 0x768496];
export const C10_CRIMSON_RAMP: MaterialRamp = [0x4e110c, 0x851e16, 0xc73024, 0xe85a46, 0xff947a];
export const C10_QUAD_GLOW_RAMP: MaterialRamp = [WEAPON.seeker.deep, WEAPON.seeker.dark, WEAPON.seeker.bright, WEAPON.seeker.core, WEAPON.seeker.hot];

// ─────────────────────────────────────────────────────────────────────────────
// Shared 2× HD Pixel-Art Helpers
// ─────────────────────────────────────────────────────────────────────────────

export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function paintScorch(px: Px2x, cx: number, cy: number, r: number, seed: number, withEmber: boolean): void {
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

export function paintCrack(
  px: Px2x,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  hiHex: number,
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
    px.line(px0, py0, px1, py1, B.charDeep, 255, 2);
    px.line(px0 + 2, py0 + 1, px1 + 2, py1 + 1, hiHex, 220, 1);
    if (ember && i >= 2 && i <= 4) {
      px.line(px0, py0, px1, py1, B.emberDim, 255, 1);
      px.setEmissive(Math.round(px0), Math.round(py0), B.coreDark, 170);
    }
    px0 = px1;
    py0 = py1;
  }
}

export function paintSocketWell(px: Px2x, sx: number, sy: number, r: number, ringRamp: MaterialRamp): void {
  px.dome(sx, sy, r + 3, r + 3, ringRamp, 0.76, 16);
  for (let y = Math.floor(sy - r); y <= Math.ceil(sy + r); y++) {
    for (let x = Math.floor(sx - r); x <= Math.ceil(sx + r); x++) {
      const d = Math.hypot(x - sx, y - sy);
      if (d <= r) {
        px.set(x, y, d > r - 2.5 ? ringRamp[0]! : E.muzzle, 255, 0.2);
      }
    }
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    px.rivet(sx + Math.cos(a) * (r + 1.5), sy + Math.sin(a) * (r + 1.5), E.rivet, ringRamp[0]!);
  }
}

export function bakeGenericScar(
  id: string,
  w: number,
  h: number,
  level: 1 | 2 | 3,
  hiHex: number,
  seedBase: number,
  layer: RenderLayerId,
  includeNormals: boolean,
): BakedSprite2x {
  const px = new Px2x(w, h, includeNormals);
  paintScorch(px, w * 0.36, h * 0.44, Math.min(w, h) * 0.16, seedBase + 1, false);
  paintCrack(px, w * 0.18, h * 0.36, w * 0.62, h * 0.48, seedBase + 11, hiHex, false);
  if (level >= 2) {
    paintScorch(px, w * 0.72, h * 0.22, Math.min(w, h) * 0.18, seedBase + 2, true);
    paintScorch(px, w * 0.58, h * 0.78, Math.min(w, h) * 0.18, seedBase + 3, true);
    paintCrack(px, w * 0.14, h * 0.68, w * 0.56, h * 0.88, seedBase + 12, hiHex, true);
  }
  if (level >= 3) {
    paintScorch(px, w * 0.82, h * 0.62, Math.min(w, h) * 0.2, seedBase + 4, true);
    paintScorch(px, w * 0.38, h * 0.74, Math.min(w, h) * 0.18, seedBase + 5, true);
    paintCrack(px, w * 0.6, h * 0.3, w * 0.2, h * 0.12, seedBase + 13, hiHex, true);
    paintCrack(px, w * 0.6, h * 0.68, w * 0.2, h * 0.92, seedBase + 14, hiHex, true);
  }
  return px.finalize(id, layer, 0.5, 0.5, 2, includeNormals);
}

export function bakeGenericTurretWreck(
  id: string,
  w: number,
  h: number,
  variant: 0 | 1,
  accentHex: number,
  seed: number,
  layer: RenderLayerId,
  includeNormals: boolean,
): BakedSprite2x {
  const px = new Px2x(w, h, includeNormals);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const rx = w * 0.4;
  const ry = h * 0.4;
  px.dome(cx, cy, rx, ry, CHAR_RAMP, 0.68, 12);
  paintScorch(px, cx, cy, Math.min(rx, ry) * 0.82, seed + variant * 13, true);
  if (variant === 0) {
    px.line(cx - rx * 0.65, cy - ry * 0.3, cx + rx * 0.55, cy + ry * 0.45, accentHex, 255, 2);
    px.line(cx + rx * 0.6, cy - ry * 0.45, cx - rx * 0.45, cy + ry * 0.55, E.steelLight, 255, 2);
  } else {
    px.line(cx - rx * 0.55, cy + ry * 0.45, cx + rx * 0.5, cy - ry * 0.4, accentHex, 255, 2);
    px.line(cx + rx * 0.45, cy + ry * 0.55, cx - rx * 0.4, cy - ry * 0.5, E.steelLight, 255, 2);
  }
  px.outline(E.outline, 1, false);
  return px.finalize(id, layer, 0.5, 0.5, 2, includeNormals);
}

export function bakeGenericSplitHulk(
  id: string,
  w: number,
  h: number,
  remnantRamp: MaterialRamp,
  seed: number,
  layer: RenderLayerId,
  includeNormals: boolean,
): BakedSprite2x {
  const px = new Px2x(w, h, includeNormals);
  const cx = Math.floor(w / 2);
  const gapHalf = Math.max(10, Math.floor(w * 0.065));
  const padX = Math.max(10, Math.floor(w * 0.06));
  const padY = Math.max(10, Math.floor(h * 0.08));
  const halfW = cx - gapHalf - padX;
  const bodyH = h - padY * 2;

  px.bevelPlate(padX, padY, halfW, bodyH, CHAR_RAMP, 3, 0.66, 10);
  px.bevelPlate(cx + gapHalf, padY, halfW, bodyH, CHAR_RAMP, 3, 0.66, 10);

  // Scorched original livery remnants along outer flanks
  const remW = Math.max(18, Math.floor(halfW * 0.34));
  px.bevelPlate(padX + 4, padY + 8, remW, bodyH - 16, [B.charDeep, remnantRamp[0]!, remnantRamp[1]!, remnantRamp[2]!], 2, 0.72, 10);
  px.bevelPlate(w - padX - 4 - remW, padY + 8, remW, bodyH - 16, [B.charDeep, remnantRamp[0]!, remnantRamp[1]!, remnantRamp[2]!], 2, 0.72, 10);

  // Jagged torn central chasm
  for (let y = padY; y < h - padY; y++) {
    const xL = cx - gapHalf + Math.round((hash2d(y >> 2, 1, seed) - 0.5) * 14);
    const xR = cx + gapHalf + Math.round((hash2d(y >> 2, 2, seed) - 0.5) * 14);
    for (let x = xL; x <= xR; x++) {
      if (x === xL || x === xR) px.set(x, y, E.steel, 255, 0.76);
      else px.clear(x, y);
    }
  }
  // Twisted broken steel cross-ribs
  for (let k = 1; k <= 3; k++) {
    const ry = Math.round(padY + (bodyH * k) / 4);
    px.line(cx - gapHalf - 8, ry - 4, cx + gapHalf + 8, ry + 5, E.steelDark, 255, 3);
    px.line(cx - gapHalf - 8, ry - 4, cx + gapHalf + 8, ry + 5, E.steelLight, 255, 1);
  }
  paintScorch(px, cx - gapHalf - 10, h * 0.5, 15, seed + 10, true);
  paintScorch(px, cx + gapHalf + 10, h * 0.5, 15, seed + 20, true);
  paintScorch(px, padX + halfW * 0.5, padY + bodyH * 0.3, 13, seed + 30, true);
  paintScorch(px, w - padX - halfW * 0.5, padY + bodyH * 0.7, 13, seed + 40, true);
  px.outline(E.outline, 1, false);
  return px.finalize(id, layer, 0.5, 0.5, 2, includeNormals);
}

export interface CoreSetOpts {
  readonly prefix: string;
  readonly w: number;
  readonly h: number;
  readonly shutterW: number;
  readonly shutterH: number;
  readonly frameRamp: MaterialRamp;
  readonly shutterRamp: MaterialRamp;
  readonly reactorRamp: MaterialRamp;
  readonly style: 'turbine' | 'winged_cyan' | 'domed_eye' | 'twin_gun_dome' | 'spiral' | 'diamond_cross' | 'dual_emerald_orange';
  readonly layer: RenderLayerId;
  readonly seed: number;
  readonly includeNormals: boolean;
}

export function paintShutterDoor(
  px: Px2x,
  ox: number,
  oy: number,
  side: 'left' | 'right',
  w: number,
  h: number,
  shutterRamp: MaterialRamp,
): void {
  px.bevelPlate(ox, oy, w, h, shutterRamp, 2, 0.86, 18);
  for (let y = 6; y < h - 8; y += 11) {
    if (side === 'left') {
      px.panelSeam(ox + 2, oy + y, ox + w - 6, oy + y + 5, shutterRamp[0]!, shutterRamp[shutterRamp.length - 1]!);
    } else {
      px.panelSeam(ox + w - 3, oy + y, ox + 5, oy + y + 5, shutterRamp[0]!, shutterRamp[shutterRamp.length - 1]!);
    }
  }
  const edgeX = side === 'left' ? ox + w - 4 : ox + 1;
  for (let y = 3; y < h - 3; y++) {
    for (let dx = 0; dx < 3; dx++) {
      const band = (((y + (side === 'left' ? dx : -dx)) >> 2) & 1) === 0;
      px.set(edgeX + dx, oy + y, band ? E.hazard : E.outline, 255, 0.88);
    }
  }
  px.rivet(ox + 3, oy + 3, E.rivet, shutterRamp[0]!);
  px.rivet(ox + w - 5, oy + h - 5, E.rivet, shutterRamp[0]!);
}

export function paintReactorInterior(px: Px2x, opts: CoreSetOpts): void {
  const { w, h, reactorRamp, style, seed } = opts;
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const rx = w * 0.32;
  const ry = h * 0.32;

  // 4 diagonal structural containment struts
  for (const [x0, y0, x1, y1] of [
    [5, 5, cx - rx * 0.6, cy - ry * 0.6],
    [w - 6, 5, cx + rx * 0.6, cy - ry * 0.6],
    [5, h - 6, cx - rx * 0.6, cy + ry * 0.6],
    [w - 6, h - 6, cx + rx * 0.6, cy + ry * 0.6],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelHi, 255, 1);
  }

  if (style === 'winged_cyan') {
    // Stage 3 iconic cyan horizontal energy wings flanking central circular reactor
    px.rect(4, Math.round(cy - 3), w - 8, 6, 0x26b4db, 255, 0.9);
    px.rect(6, Math.round(cy - 1), w - 12, 2, 0xc8fbff, 255, 0.98);
    for (let x = 6; x < w - 6; x++) px.setEmissive(x, Math.round(cy), 0x6ee6ff, 230);
  } else if (style === 'dual_emerald_orange') {
    // Stage 10 iconic blazing orange vertical ribs framing the emerald/orange core!
    for (let x = 6; x < w - 6; x += 4) {
      px.rect(x, h - 14, 2, 10, B.core, 255, 0.9);
      px.setEmissive(x, h - 10, B.coreLight, 215);
    }
    px.bevelPlate(5, 5, w - 10, 4, AMBER_CORE_RAMP, 1, 0.92, 22);
  } else if (style === 'diamond_cross') {
    // Stage 9 amber-framed square bay with glowing orange diagonals
    px.line(6, 6, w - 7, h - 7, B.core, 255, 2);
    px.line(w - 7, 6, 6, h - 7, B.core, 255, 2);
  }

  px.dome(cx, cy, rx + 3, ry + 3, STEEL_RAMP, 0.86, 22);
  px.dome(cx, cy, rx + 0.5, ry + 0.5, [B.charDeep, reactorRamp[0]!, reactorRamp[1]!], 0.5, 12);

  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / Math.max(1, rx);
      const dy = (y - cy) / Math.max(1, ry);
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const ang = Math.atan2(dy, dx);
      let pattern = Math.cos(ang * 6) * 0.12 * r;
      if (style === 'spiral') {
        pattern = Math.sin(ang * 3 + r * 9) * 0.18;
      } else if (style === 'dual_emerald_orange') {
        // Outer blazing orange ring + inner emerald jewel!
        if (r > 0.58) {
          const heat = Math.max(0, Math.min(1, 0.95 - (r - 0.58) * 1.4 + Math.cos(ang * 8) * 0.1));
          const hex = pickRampHex(AMBER_CORE_RAMP, heat, x, y, 0.2);
          px.set(x, y, hex, 255, 0.85);
          px.setEmissive(x, y, hex, 235);
          continue;
        }
        pattern = Math.cos(ang * 4) * 0.14;
      }
      const flick = (hash2d(x, y, seed) - 0.5) * 0.08;
      const heat = Math.max(0, Math.min(1, 1.04 - r * 0.9 + pattern + flick));
      const hex = pickRampHex(reactorRamp, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.68 + nz * 0.32, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.52) * 255)));
    }
  }
  const hotHex = reactorRamp[reactorRamp.length - 1] ?? FX.flashWhite;
  px.dome(cx - 1, cy - 1, 4.2, 4.0, [reactorRamp[reactorRamp.length - 2] ?? hotHex, hotHex], 0.98, 28, hotHex);
}

export function bakeCoreSet(opts: CoreSetOpts): BakedSprite2x[] {
  const { prefix, w, h, shutterW, shutterH, frameRamp, shutterRamp, style, layer, includeNormals } = opts;
  const paintFrame = (px: Px2x): void => {
    px.bevelPlate(0, 0, w, h, frameRamp, 3, 0.84, 18);
    px.rect(4, 4, w - 8, h - 8, B.charDeep, 255, 0.2);
    px.rivet(2, 2, E.rivet, frameRamp[0]!);
    px.rivet(w - 5, 2, E.rivet, frameRamp[0]!);
    px.rivet(2, h - 5, E.rivet, frameRamp[0]!);
    px.rivet(w - 5, h - 5, E.rivet, frameRamp[0]!);
  };

  // 1. Core bay (behind retracting shutters)
  const bay = new Px2x(w, h, includeNormals);
  paintFrame(bay);
  paintReactorInterior(bay, opts);

  // 2. Left & Right sliding shutter leaves
  const shL = new Px2x(shutterW, shutterH, includeNormals);
  paintShutterDoor(shL, 0, 0, 'left', shutterW, shutterH, shutterRamp);
  const shR = new Px2x(shutterW, shutterH, includeNormals);
  paintShutterDoor(shR, 0, 0, 'right', shutterW, shutterH, shutterRamp);

  // 3. Locked core (closed shutters + boss-specific armored cover detail)
  const locked = new Px2x(w, h, includeNormals);
  paintFrame(locked);
  const ox = Math.floor((w - shutterW * 2) / 2);
  const oy = Math.floor((h - shutterH) / 2);
  paintShutterDoor(locked, ox, oy, 'left', shutterW, shutterH, shutterRamp);
  paintShutterDoor(locked, ox + shutterW, oy, 'right', shutterW, shutterH, shutterRamp);
  locked.line(ox + shutterW - 1, oy, ox + shutterW - 1, oy + shutterH - 1, E.outline, 255, 2);

  if (style === 'twin_gun_dome') {
    // Stage 5 Hover-Tank iconic sloped dome with twin stubby forward cannons!
    const cx = (w - 1) * 0.5;
    const cy = (h - 1) * 0.5 - 3;
    locked.dome(cx, cy, 16, 15, C5_SILVER_BLUE_RAMP, 0.92, 24);
    locked.cylinder(cx - 8, cy + 4, 6, 19, 'vertical', C5_SILVER_BLUE_RAMP, 0.9, 24);
    locked.cylinder(cx + 2, cy + 4, 6, 19, 'vertical', C5_SILVER_BLUE_RAMP, 0.9, 24);
    locked.rect(cx - 7, cy + 20, 4, 3, E.muzzle, 255, 0.25);
    locked.rect(cx + 3, cy + 20, 4, 3, E.muzzle, 255, 0.25);
    locked.dome(cx, cy - 2, 5, 5, STEEL_RAMP, 0.96, 22);
  } else if (style === 'domed_eye') {
    // Stage 4 Rail Dome central armored circular turret cover with twin red sensor eyes
    const cx = (w - 1) * 0.5;
    const cy = (h - 1) * 0.5;
    locked.dome(cx, cy, 18, 18, C4_IRON_RAMP, 0.9, 20);
    locked.rect(cx - 10, cy - 3, 20, 6, B.charDeep, 255, 0.35);
    locked.rect(cx - 6, cy - 1, 3, 2, E.warnRed, 255, 0.9);
    locked.rect(cx + 3, cy - 1, 3, 2, E.warnRed, 255, 0.9);
  } else if (style === 'diamond_cross') {
    // Stage 9 Hovercraft amber square cross-hatch bay cover
    const cx = (w - 1) * 0.5;
    const cy = (h - 1) * 0.5;
    locked.bevelPlate(cx - 16, cy - 16, 32, 32, AMBER_CORE_RAMP, 2, 0.9, 20);
    locked.line(cx - 14, cy, cx + 14, cy, E.outline, 255, 2);
    locked.line(cx, cy - 14, cx, cy + 14, E.outline, 255, 2);
    locked.dome(cx, cy, 5, 5, C9_EMERALD_RAMP, 0.94, 20);
  }

  // 4. Exposed core (retracted shutter strips + blazing interior)
  const exposed = new Px2x(w, h, includeNormals);
  paintFrame(exposed);
  exposed.bevelPlate(4, 4, 5, h - 8, shutterRamp, 1, 0.88, 16);
  exposed.bevelPlate(w - 9, 4, 5, h - 8, shutterRamp, 1, 0.88, 16);
  paintReactorInterior(exposed, opts);

  return [
    bay.finalize(`${prefix}_core_bay`, layer, 0.5, 0.5, 2, includeNormals),
    shL.finalize(`${prefix}_shutter_left`, layer, 0.5, 0.5, 2, includeNormals),
    shR.finalize(`${prefix}_shutter_right`, layer, 0.5, 0.5, 2, includeNormals),
    locked.finalize(`${prefix}_core_locked`, layer, 0.5, 0.5, 2, includeNormals),
    exposed.finalize(`${prefix}_core_exposed`, layer, 0.5, 0.5, 2, includeNormals),
  ];
}

export function collectMap(sprites: readonly BakedSprite2x[]): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}
