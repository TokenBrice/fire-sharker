/**
 * Fire Sharker v0.6 — Native 2× Hi-Bit Classic *Fire Shark* (1990) Boss & Mini-Boss Bakery.
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Bakes 100% bespoke 2× HD pixel-art sprites for:
 *  - Stage 1 Mini-Boss: Heavy Olive Super-Tank (`enemy_classic_heavy_tank` 112×128 + `_husk`)
 *  - Stage 2 Boss: `boss_c2_gantry` (Gantry-Crawler Fortress, 224×176, L2)
 *  - Stage 3 Boss: `boss_c3_battleship` (Emerald Multi-Turret Dreadnought Battleship, 296×208, L2)
 *  - Stage 4 Boss: `boss_c4_rail_dome` (Domed Olive-Brown Rail Cannon Fortress, 216×184, L2)
 *  - Stage 5 Boss: `boss_c5_hover_tank` (Silver-Periwinkle Angular Hover-Tank w/ Sliding Pods, 208×168, L2)
 *  - Stage 6 Boss: `boss_c6_super_bomber` (Playfield-Wide Camo Flying-Wing Super-Bomber, 448×192, L3 air)
 *  - Stage 7 Boss: `boss_c7_bomber_trio` (Silver-and-Gold Heavy Bomber Command Wing Trio, 328×184, L3 air)
 *  - Stage 8 Boss: `boss_c8_carrier` (Maroon-and-Charcoal Twin-Runway Supercarrier, 336×216, L2)
 *  - Stage 9 Boss: `boss_c9_hovercraft_trio` (Crimson-and-Emerald Ice-Hovercraft Command Trio, 256×184, L2)
 *  - Stage 10 Boss: `boss_c10_mega_fortress` (Gunmetal-and-Crimson Citadel Juggernaut w/ Quad-Rotor, 360×232, L2)
 *
 * Palette Law & 5-Path CVD/HC discipline:
 *  - Every single custom ramp is engineered for 0 forbidden magenta pixels (`H 275°–345°, S > 0.25, V > 0.30`)
 *    across raw RGBA AND all 4 ColorMatrix filters (`deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`).
 *  - Naming strictly honors `atlas.ts` silhouette & emissive selectors (`_core_` → 256×256 emissive;
 *    `_hull_scar_`, `_treads_`, `_wake_`, `_bogie_`, `_thruster_`, `_turret_wreck`, `L1_GroundFX` husks → 0 B silhouette).
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX, POWER, V03_LIVING, WEAPON, type RenderLayerId } from '../../palette';
import { Px2x, hash2d, pickRampHex, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;
const V = V03_LIVING;

// ─────────────────────────────────────────────────────────────────────────────
// Per-stage Classic Sprite ID manifests
// ─────────────────────────────────────────────────────────────────────────────

export const CLASSIC_S1_MINIBOSS_SPRITE_IDS = [
  'enemy_classic_heavy_tank',
  'enemy_classic_heavy_tank_husk',
] as const;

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
  'boss_c2_turret_wreck',
  'boss_c2_turret_wreck_1',
  'boss_c2_core_bay',
  'boss_c2_shutter_left',
  'boss_c2_shutter_right',
  'boss_c2_core_locked',
  'boss_c2_core_exposed',
] as const;

export const CLASSIC_C3_BOSS_SPRITE_IDS = [
  'boss_c3_hull',
  'boss_c3_hulk_split',
  'boss_c3_wake_0',
  'boss_c3_wake_1',
  'boss_c3_hull_scar_1',
  'boss_c3_hull_scar_2',
  'boss_c3_hull_scar_3',
  'boss_c3_flak_l',
  'boss_c3_flak_r',
  'boss_c3_hatch',
  'boss_c3_turret_wreck',
  'boss_c3_turret_wreck_1',
  'boss_c3_core_bay',
  'boss_c3_shutter_left',
  'boss_c3_shutter_right',
  'boss_c3_core_locked',
  'boss_c3_core_exposed',
] as const;

export const CLASSIC_C4_BOSS_SPRITE_IDS = [
  'boss_c4_hull',
  'boss_c4_hulk_split',
  'boss_c4_bogie_0',
  'boss_c4_bogie_1',
  'boss_c4_hull_scar_1',
  'boss_c4_hull_scar_2',
  'boss_c4_hull_scar_3',
  'boss_c4_armor_l',
  'boss_c4_armor_r',
  'boss_c4_cannon_l',
  'boss_c4_cannon_r',
  'boss_c4_turret_wreck',
  'boss_c4_turret_wreck_1',
  'boss_c4_core_bay',
  'boss_c4_shutter_left',
  'boss_c4_shutter_right',
  'boss_c4_core_locked',
  'boss_c4_core_exposed',
] as const;

export const CLASSIC_C5_BOSS_SPRITE_IDS = [
  'boss_c5_hull',
  'boss_c5_hulk_split',
  'boss_c5_thruster_0',
  'boss_c5_thruster_1',
  'boss_c5_hull_scar_1',
  'boss_c5_hull_scar_2',
  'boss_c5_hull_scar_3',
  'boss_c5_pod_l',
  'boss_c5_pod_r',
  'boss_c5_turret_wreck',
  'boss_c5_turret_wreck_1',
  'boss_c5_core_bay',
  'boss_c5_shutter_left',
  'boss_c5_shutter_right',
  'boss_c5_core_locked',
  'boss_c5_core_exposed',
] as const;

export const CLASSIC_C6_BOSS_SPRITE_IDS = [
  'boss_c6_hull',
  'boss_c6_hulk_split',
  'boss_c6_thruster_0',
  'boss_c6_thruster_1',
  'boss_c6_hull_scar_1',
  'boss_c6_hull_scar_2',
  'boss_c6_hull_scar_3',
  'boss_c6_wing_gun_f',
  'boss_c6_wing_gun_r',
  'boss_c6_turret_wreck',
  'boss_c6_turret_wreck_1',
  'boss_c6_core_bay',
  'boss_c6_shutter_left',
  'boss_c6_shutter_right',
  'boss_c6_core_locked',
  'boss_c6_core_exposed',
] as const;

export const CLASSIC_C7_BOSS_SPRITE_IDS = [
  'boss_c7_hull',
  'boss_c7_hulk_split',
  'boss_c7_thruster_0',
  'boss_c7_thruster_1',
  'boss_c7_hull_scar_1',
  'boss_c7_hull_scar_2',
  'boss_c7_hull_scar_3',
  'boss_c7_wing_l',
  'boss_c7_wing_r',
  'boss_c7_turret_l',
  'boss_c7_turret_r',
  'boss_c7_turret_wreck',
  'boss_c7_turret_wreck_1',
  'boss_c7_core_bay',
  'boss_c7_shutter_left',
  'boss_c7_shutter_right',
  'boss_c7_core_locked',
  'boss_c7_core_exposed',
] as const;

export const CLASSIC_C8_BOSS_SPRITE_IDS = [
  'boss_c8_hull',
  'boss_c8_hulk_split',
  'boss_c8_wake_0',
  'boss_c8_wake_1',
  'boss_c8_hull_scar_1',
  'boss_c8_hull_scar_2',
  'boss_c8_hull_scar_3',
  'boss_c8_hatch_l',
  'boss_c8_hatch_r',
  'boss_c8_turret_wreck',
  'boss_c8_turret_wreck_1',
  'boss_c8_core_bay',
  'boss_c8_shutter_left',
  'boss_c8_shutter_right',
  'boss_c8_core_locked',
  'boss_c8_core_exposed',
] as const;

export const CLASSIC_C9_BOSS_SPRITE_IDS = [
  'boss_c9_hull',
  'boss_c9_hulk_split',
  'boss_c9_wake_0',
  'boss_c9_wake_1',
  'boss_c9_hull_scar_1',
  'boss_c9_hull_scar_2',
  'boss_c9_hull_scar_3',
  'boss_c9_escort_l',
  'boss_c9_escort_r',
  'boss_c9_gun_l',
  'boss_c9_gun_r',
  'boss_c9_turret_wreck',
  'boss_c9_turret_wreck_1',
  'boss_c9_core_bay',
  'boss_c9_shutter_left',
  'boss_c9_shutter_right',
  'boss_c9_core_locked',
  'boss_c9_core_exposed',
] as const;

export const CLASSIC_C10_BOSS_SPRITE_IDS = [
  'boss_c10_hull',
  'boss_c10_hulk_split',
  'boss_c10_thruster_0',
  'boss_c10_thruster_1',
  'boss_c10_hull_scar_1',
  'boss_c10_hull_scar_2',
  'boss_c10_hull_scar_3',
  'boss_c10_quad',
  'boss_c10_bastion_f',
  'boss_c10_bastion_r',
  'boss_c10_turret_wreck',
  'boss_c10_turret_wreck_1',
  'boss_c10_core_bay',
  'boss_c10_shutter_left',
  'boss_c10_shutter_right',
  'boss_c10_core_locked',
  'boss_c10_core_exposed',
] as const;

export const CLASSIC_BOSS_SPRITE_IDS = [
  ...CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  ...CLASSIC_C2_BOSS_SPRITE_IDS,
  ...CLASSIC_C3_BOSS_SPRITE_IDS,
  ...CLASSIC_C4_BOSS_SPRITE_IDS,
  ...CLASSIC_C5_BOSS_SPRITE_IDS,
  ...CLASSIC_C6_BOSS_SPRITE_IDS,
  ...CLASSIC_C7_BOSS_SPRITE_IDS,
  ...CLASSIC_C8_BOSS_SPRITE_IDS,
  ...CLASSIC_C9_BOSS_SPRITE_IDS,
  ...CLASSIC_C10_BOSS_SPRITE_IDS,
] as const;

export type ClassicBossSpriteId = (typeof CLASSIC_BOSS_SPRITE_IDS)[number];

// ─────────────────────────────────────────────────────────────────────────────
// 5-Path CVD / High-Contrast Audited Material Ramps
// ─────────────────────────────────────────────────────────────────────────────

const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];
const AMBER_CORE_RAMP: MaterialRamp = [B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot, B.coreWhite];
const CYAN_CORE_RAMP: MaterialRamp = [0x0c445c, 0x15779c, 0x26b4db, 0x6ee6ff, 0xc8fbff, 0xffffff];
const EMERALD_CORE_RAMP: MaterialRamp = [0x0a4a24, 0x148c42, 0x24d664, 0x7eff9e, 0xd4ffd4, 0xffffff];
const COBALT_CORE_RAMP: MaterialRamp = [0x0b265c, 0x1656c8, 0x3088ff, 0x6cb8ff, 0xbce4ff, 0xffffff];
const WAKE_RAMP: MaterialRamp = [V.geyserBase, V.geyserMid, V.geyserFoam];
const GLASS_RAMP: MaterialRamp = [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];

// Stage 1 Super-Tank: bright warm olive-khaki armor
const S1_KHAKI_OLIVE: MaterialRamp = [0x2b3016, 0x454d24, 0x677237, 0x8e9a50, 0xb8c474];

// Stage 2 Gantry-Crawler: dark olive-gunmetal & bronze-steel
const C2_GANTRY_RAMP: MaterialRamp = [0x1c2017, 0x2e3426, 0x454e39, 0x636f52, 0x889673];
const C2_TRIM_RAMP: MaterialRamp = [0x262922, 0x3c4136, 0x565d4e, 0x78806e, 0x9ca492];

// Stage 3 Emerald Battleship: rich naval emerald-jade & riveted copper deck walks
const C3_EMERALD_RAMP: MaterialRamp = [0x112b1b, 0x1c472c, 0x2b6b42, 0x45945f, 0x72bd88];
const C3_DECK_RAMP: MaterialRamp = [0x0d2115, 0x183825, 0x255437, 0x38754e, 0x569c6d];
const C3_COPPER_RAMP: MaterialRamp = [0x472d18, 0x6b4528, 0x96633c, 0xbd8457];

// Stage 4 Domed Rail Fortress: heavy olive-brown iron & warm bronze-amber vents
const C4_IRON_RAMP: MaterialRamp = [0x262317, 0x3d3824, 0x595236, 0x7a714b, 0xa3986a];
const C4_BRONZE_RAMP: MaterialRamp = [0x4a2f14, 0x784c1e, 0xa86f2c, 0xd49642, 0xf2c26b];

// Stage 5 Hover-Tank: cool metallic silver-periwinkle / blue-slate (H ~220-232°, S <= 0.30 -> 0 forbidden magenta!)
const C5_SILVER_BLUE_RAMP: MaterialRamp = [0x242c3b, 0x39455c, 0x586885, 0x8092b0, 0xb0c0db, 0xdce6f5];
const C5_RAIL_OLIVE_RAMP: MaterialRamp = [0x24281e, 0x3b4031, 0x565c47, 0x787f64];

// Stage 6 Flying-Wing Super-Bomber: dark stealth olive-charcoal camo + rust tail
const C6_CAMO_DARK: MaterialRamp = [0x181c14, 0x2a3022, 0x424a34, 0x5f684b, 0x848d68];
const C6_CAMO_TAN: MaterialRamp = [0x3b3826, 0x59543a, 0x7a7350, 0x9e956b];
const C6_RUST_TAIL: MaterialRamp = [0x381912, 0x57281c, 0x783a28, 0x9c5039];

// Stage 7 Silver-Gold Bomber Trio: polished aircraft silver + vivid gold squadron stripes
const C7_SILVER_RAMP: MaterialRamp = [0x3b444f, 0x5d6978, 0x8694a3, 0xb5c2cf, 0xe1eaf2, 0xffffff];
const C7_GOLD_RAMP: MaterialRamp = [POWER.goldDeep, 0xd49416, POWER.gold, POWER.goldHi, FX.flashWhite];

// Stage 8 Maroon-Charcoal Supercarrier: strictly warm rust-maroon (G > B, H ~8-14°, 100% CVD-safe!) + olive spine
const C8_MAROON_RAMP: MaterialRamp = [0x24100d, 0x3d1b15, 0x5e2a20, 0x803c2e, 0xa65341];
const C8_SPINE_RAMP: MaterialRamp = [0x2e3326, 0x474e3b, 0x677056, 0x8b9476, 0xb3bc9d];
const C8_CHARCOAL_RAMP: MaterialRamp = [0x17181a, 0x26282b, 0x3a3d42, 0x52565c];

// Stage 9 Crimson-Emerald Ice-Hovercraft Trio: warm crimson + neon emerald plenum + amber deck + black rubber skirt
const C9_CRIMSON_RAMP: MaterialRamp = [E.blimpRedDeep, E.blimpRedDark, E.blimpRed, E.blimpRedLight, E.blimpRedHi];
const C9_EMERALD_RAMP: MaterialRamp = [0x0b4220, 0x14823a, 0x22cc58, 0x6eff96];
const C9_SKIRT_RAMP: MaterialRamp = [0x111316, 0x1e2226, 0x31373d, 0x4b535c];

// Stage 10 Citadel Juggernaut Mega-Fortress: dark gunmetal citadel + crimson radiator trim + lime-yellow quad nozzles
const C10_GUNMETAL_RAMP: MaterialRamp = [0x161a1f, 0x252b33, 0x39414d, 0x535e6e, 0x768496];
const C10_CRIMSON_RAMP: MaterialRamp = [0x4e110c, 0x851e16, 0xc73024, 0xe85a46, 0xff947a];
const C10_QUAD_GLOW_RAMP: MaterialRamp = [WEAPON.seeker.deep, WEAPON.seeker.dark, WEAPON.seeker.bright, WEAPON.seeker.core, WEAPON.seeker.hot];

// ─────────────────────────────────────────────────────────────────────────────
// Shared 2× HD Pixel-Art Helpers
// ─────────────────────────────────────────────────────────────────────────────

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

function paintCrack(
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

function paintSocketWell(px: Px2x, sx: number, sy: number, r: number, ringRamp: MaterialRamp): void {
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

function bakeGenericScar(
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

function bakeGenericTurretWreck(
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

function bakeGenericSplitHulk(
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

interface CoreSetOpts {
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

function paintShutterDoor(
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

function paintReactorInterior(px: Px2x, opts: CoreSetOpts): void {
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

function bakeCoreSet(opts: CoreSetOpts): BakedSprite2x[] {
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

// ─────────────────────────────────────────────────────────────────────────────
// Stage 1 Mini-Boss: Heavy Olive Super-Tank (`112×128` 2× = `56×64` logical)
// Ground-truth: `boss_s1_mb1.png`
// ─────────────────────────────────────────────────────────────────────────────

function bakeHeavyOliveSuperTank(includeNormals: boolean): BakedSprite2x[] {
  const px = new Px2x(112, 128, includeNormals);

  // Twin heavy black/dark-steel armored tracks (left x=6..20, right x=92..106)
  for (const tx of [6, 92]) {
    px.rect(tx, 10, 14, 108, E.tread, 255, 0.35);
    for (let y = 10; y < 118; y++) {
      const m = (y - 10) % 6;
      for (let x = tx; x < tx + 14; x++) {
        if (x === tx || x === tx + 13) {
          px.set(x, y, E.steelDeep, 255, 0.45);
        } else if (m === 0) {
          px.set(x, y, E.steelLight, 255, 0.72, 0, -0.6, 0.8);
        } else if (m === 1) {
          px.set(x, y, E.steel, 255, 0.62);
        } else if (m === 2) {
          px.set(x, y, E.treadLight, 255, 0.48);
        }
      }
    }
    px.bevelPlate(tx + 1, 8, 12, 5, STEEL_RAMP, 1, 0.76, 18);
    px.bevelPlate(tx + 1, 115, 12, 5, STEEL_RAMP, 1, 0.72, 18);
  }

  // Main sloped olive-khaki armored chassis (x=18..94, y=6..118)
  px.bevelPlate(18, 8, 76, 108, S1_KHAKI_OLIVE, 4, 0.74, 16);
  // Heavy side armored shoulder fenders (mid-front flanking treads)
  px.bevelPlate(12, 62, 16, 42, S1_KHAKI_OLIVE, 2, 0.82, 18);
  px.bevelPlate(84, 62, 16, 42, S1_KHAKI_OLIVE, 2, 0.82, 18);
  px.panelSeam(14, 82, 26, 82, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[4]!);
  px.panelSeam(86, 82, 98, 82, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[4]!);

  // Upper deck armor block & rear exhaust grilles (y=10..66)
  px.bevelPlate(24, 12, 64, 54, S1_KHAKI_OLIVE, 3, 0.82, 18);
  // Iconic rear top lamps + twin red/white triangular caution emblems (`boss_s1_mb1.png`)
  for (const lx of [16, 90]) {
    px.rect(lx, 10, 6, 5, E.warnRed, 255, 0.86);
    px.setEmissive(lx + 2, 12, E.warnRed, 190);
  }
  for (const triCx of [40, 72]) {
    const tri: Pt2[] = [
      [triCx, 15],
      [triCx - 7, 23],
      [triCx + 7, 23],
    ];
    px.fillPoly(tri, FX.flashCream, 255, 0.88);
    const innerTri: Pt2[] = [
      [triCx, 17],
      [triCx - 4, 22],
      [triCx + 4, 22],
    ];
    px.fillPoly(innerTri, E.warnRed, 255, 0.9);
  }
  // Rear engine vent slots between lamps
  for (let x = 49; x <= 63; x += 4) {
    px.rect(x, 12, 2, 8, S1_KHAKI_OLIVE[0]!, 255, 0.35);
  }

  // Iconic central circular rotating twin-barrel diagonal gun dome (`cx=56, cy=45, r=20`)
  px.dome(56, 45, 20.5, 20.5, [S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[1]!, S1_KHAKI_OLIVE[2]!, S1_KHAKI_OLIVE[3]!, S1_KHAKI_OLIVE[4]!], 0.9, 20);
  // Recessed circular turret ring + diagonal gun twin-housing bar
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    px.rivet(56 + Math.cos(a) * 16.5, 45 + Math.sin(a) * 16.5, E.rivet, S1_KHAKI_OLIVE[0]!);
  }
  px.line(45, 56, 67, 34, S1_KHAKI_OLIVE[0]!, 255, 9);
  px.line(46, 55, 66, 35, S1_KHAKI_OLIVE[3]!, 255, 5);
  // Twin diagonal gun muzzles & central glowing red targeting pip
  for (const [gx, gy] of [
    [47, 54],
    [65, 36],
  ] as const) {
    px.dome(gx, gy, 5.2, 5.2, STEEL_RAMP, 0.94, 22);
    px.dome(gx, gy, 2.5, 2.5, [E.muzzle, E.steelDeep], 0.3, 8);
  }
  px.dome(56, 45, 2.6, 2.6, [E.warnRedDark, E.warnRed, FX.flashCream], 0.96, 22, E.warnRed);

  // Lower forward glacis turret superstructure + TRIPLE heavy forward cannons (`boss_s1_mb1.png`)
  px.bevelPlate(30, 68, 52, 34, S1_KHAKI_OLIVE, 3, 0.86, 18);
  px.bevelPlate(42, 66, 28, 16, S1_KHAKI_OLIVE, 2, 0.92, 20);
  px.panelSeam(46, 74, 66, 74, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[4]!);

  // 3 heavy forward cannon pods pointing DOWN (+Y) with dark recessed muzzles & red inner glow
  for (const [bx, by] of [
    [36, 92],
    [56, 94],
    [76, 92],
  ] as const) {
    px.cylinder(bx - 6, by - 4, 12, 20, 'vertical', S1_KHAKI_OLIVE, 0.9, 20);
    px.dome(bx, by + 13, 6.2, 5.6, STEEL_RAMP, 0.94, 24);
    px.dome(bx, by + 13, 3.6, 3.2, [E.muzzle, E.steelDeep], 0.25, 8);
    px.set(bx, by + 13, E.warnRed, 255, 0.82);
    px.setEmissive(bx, by + 13, E.warnRed, 210);
  }

  // Forward armored tow hooks & rivets
  for (const hx of [46, 66]) {
    px.rect(hx - 2, 114, 4, 8, E.steelDark, 255, 0.65);
    px.rect(hx - 1, 118, 2, 4, E.steelLight, 255, 0.72);
  }
  for (let y = 26; y <= 104; y += 16) {
    px.rivet(22, y, E.rivet, S1_KHAKI_OLIVE[0]!);
    px.rivet(88, y, E.rivet, S1_KHAKI_OLIVE[0]!);
  }

  px.outline(E.outline, 1, false);
  const live = px.finalize('enemy_classic_heavy_tank', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);

  // Scorched cratered wreck (`enemy_classic_heavy_tank_husk` on L1_GroundFX -> 0 B silhouette VRAM!)
  const husk = new Px2x(112, 128, includeNormals);
  for (const tx of [7, 91]) {
    husk.bevelPlate(tx, 12, 14, 102, CHAR_RAMP, 1, 0.42, 8);
  }
  husk.bevelPlate(20, 10, 72, 104, CHAR_RAMP, 3, 0.55, 10);
  husk.bevelPlate(24, 16, 22, 86, [B.charDeep, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[1]!], 2, 0.6, 8);
  husk.bevelPlate(66, 16, 22, 86, [B.charDeep, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[1]!], 2, 0.6, 8);
  paintScorch(husk, 56, 46, 24, 111, true);
  paintScorch(husk, 56, 94, 22, 112, true);
  husk.line(34, 34, 78, 58, E.steel, 255, 2);
  husk.line(74, 36, 38, 60, E.steelLight, 255, 2);
  husk.line(38, 92, 48, 116, E.steelDark, 255, 3);
  husk.line(72, 92, 62, 114, E.steelDark, 255, 3);
  husk.outline(E.outline, 1, false);
  const dead = husk.finalize('enemy_classic_heavy_tank_husk', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);

  return [live, dead];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 2 Boss: `boss_c2_gantry` — Twin-Legged Gantry-Crawler Fortress (224×176)
// Ground-truth: `boss_s2.png`
// Sockets: core(112,80), turret_l(48,56), turret_r(176,56), tread_l(32,128), tread_r(192,128)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC2Gantry(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(224, 176, includeNormals);

  // Massive outer track-leg gantry pylons (left x=14..56, right x=168..210, y=18..170)
  hull.bevelPlate(14, 18, 42, 152, C2_GANTRY_RAMP, 3, 0.78, 16);
  hull.bevelPlate(168, 18, 42, 152, C2_GANTRY_RAMP, 3, 0.78, 16);

  // Heavy stepped upper bridge beam spanning both legs (x=36..188, y=18..116)
  hull.bevelPlate(36, 18, 152, 98, C2_GANTRY_RAMP, 4, 0.76, 16);
  hull.bevelPlate(46, 24, 132, 86, C2_TRIM_RAMP, 3, 0.82, 18);

  // Iconic open under-gantry archway bay (x=58..166, y=118..176) with lower steel tie-beam girder
  hull.rect(56, 120, 112, 6, C2_GANTRY_RAMP[0]!, 255, 0.45);
  hull.rect(58, 144, 108, 5, E.steelDark, 255, 0.6);
  hull.rect(58, 145, 108, 2, E.warnRed, 255, 0.7);
  for (let x = 64; x < 160; x += 12) {
    hull.rect(x, 143, 4, 7, E.steel, 255, 0.72);
  }

  // Iconic hazard checkerboard strip on right lower gantry leg & warning triangles (`boss_s2.png`)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 8; col++) {
      const bright = ((row + col) & 1) === 0;
      hull.rect(172 + col * 4, 142 + row * 4, 4, 4, bright ? FX.flashCream : E.outline, 255, 0.82);
    }
  }
  for (const tx of [35, 189]) {
    hull.fillPoly(
      [
        [tx, 114],
        [tx - 6, 122],
        [tx + 6, 122],
      ],
      E.warnRed,
      255,
      0.86,
    );
  }

  // Upper radiator cooling louvers across the gantry brow
  for (let x = 62; x <= 160; x += 6) {
    hull.rect(x, 22, 3, 14, C2_GANTRY_RAMP[0]!, 255, 0.35);
    hull.rect(x + 3, 22, 2, 14, C2_GANTRY_RAMP[4]!, 255, 0.76);
  }
  // Upper rear twin dark armored turret bolster arches (`boss_s2.png`)
  for (const sx of [48, 176]) {
    hull.bevelPlate(sx - 20, 8, 40, 18, STEEL_RAMP, 2, 0.86, 20);
    hull.panelSeam(sx - 16, 16, sx + 16, 16, E.steelDeep, E.steelHi);
  }

  // Panel seams & rivets along leg pylons
  for (let y = 32; y <= 156; y += 18) {
    hull.rivet(18, y, E.rivet, C2_GANTRY_RAMP[0]!);
    hull.rivet(202, y, E.rivet, C2_GANTRY_RAMP[0]!);
  }

  // Hardpoint sockets: turret_l(48,56), turret_r(176,56), tread_l(32,128), tread_r(192,128)
  paintSocketWell(hull, 48, 56, 16, C2_GANTRY_RAMP);
  paintSocketWell(hull, 176, 56, 16, C2_GANTRY_RAMP);
  hull.bevelPlate(18, 108, 28, 40, STEEL_RAMP, 2, 0.72, 16);
  hull.bevelPlate(178, 108, 28, 40, STEEL_RAMP, 2, 0.72, 16);

  // Recessed central square amber core bay at (112, 80) — 56×52
  hull.bevelPlate(80, 50, 64, 60, STEEL_RAMP, 3, 0.86, 20);
  hull.rect(84, 54, 56, 52, B.charDeep, 255, 0.22);

  hull.outline(E.outline, 1, false);

  // 2-frame tight-cropped single-side animated crawler treads (`28×148`, mirrored L/R)
  const treads = ([0, 1] as const).map((frame) => {
    const px = new Px2x(28, 148, includeNormals);
    const phase = frame * 4;
    for (let y = 0; y < 148; y++) {
      const link = mod(y + phase, 8);
      for (let x = 0; x < 28; x++) {
        const edge = x === 0 || x === 27 || y === 0 || y === 147;
        const hex = edge
          ? E.outline
          : x <= 2 || x >= 25
            ? E.steelDark
            : link === 0
              ? E.steelLight
              : link <= 2
                ? E.steel
                : link <= 4
                  ? E.treadLight
                  : E.tread;
        px.set(x, y, hex, 255, link <= 1 ? 0.76 : 0.4);
      }
    }
    return px.finalize(`boss_c2_treads_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Upper twin-barrel gantry sponson turrets (`36×36`)
  const turrets = ([false, true] as const).map((mirror) => {
    const px = new Px2x(36, 36, includeNormals);
    for (const bx of [10, 20]) {
      px.cylinder(bx, 18, 5, 16, 'vertical', STEEL_RAMP, 0.82, 20);
      px.rect(bx + 1, 32, 3, 2, E.muzzle, 255, 0.2);
    }
    px.bevelPlate(6, 5, 24, 18, C2_GANTRY_RAMP, 3, 0.88, 18);
    px.dome(17.5, 14, 10, 9, C2_TRIM_RAMP, 0.92, 20);
    px.rect(mirror ? 21 : 10, 8, 5, 4, E.warnRed, 255, 0.92);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c2_turret_r' : 'boss_c2_turret_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Lower crawler leg armored gun pods (`34×48`)
  const legArmor = ([false, true] as const).map((mirror) => {
    const px = new Px2x(34, 48, includeNormals);
    px.bevelPlate(3, 3, 28, 42, C2_GANTRY_RAMP, 3, 0.86, 18);
    px.bevelPlate(7, 8, 20, 22, STEEL_RAMP, 2, 0.9, 20);
    // Recessed dual rotary vents & lower leg muzzle
    px.dome(16.5, 19, 7, 7, [B.charDeep, C2_GANTRY_RAMP[1]!, C2_GANTRY_RAMP[3]!], 0.8, 16);
    px.rect(12, 34, 10, 10, E.steelDark, 255, 0.72);
    px.rect(14, 38, 6, 5, E.muzzle, 255, 0.25);
    // Side hazard stripe
    for (let y = 10; y < 34; y += 6) {
      px.rect(mirror ? 26 : 5, y, 3, 3, E.hazard, 255, 0.88);
    }
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c2_tread_armor_r' : 'boss_c2_tread_armor_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c2_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c2_hulk_split', 224, 176, C2_GANTRY_RAMP, 202, 'L2_GroundUnits', includeNormals),
    ...treads,
    bakeGenericScar('boss_c2_hull_scar_1', 80, 140, 1, C2_GANTRY_RAMP[4]!, 210, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c2_hull_scar_2', 80, 140, 2, C2_GANTRY_RAMP[4]!, 210, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c2_hull_scar_3', 80, 140, 3, C2_GANTRY_RAMP[4]!, 210, 'L2_GroundUnits', includeNormals),
    ...turrets,
    ...legArmor,
    bakeGenericTurretWreck('boss_c2_turret_wreck', 34, 34, 0, C2_GANTRY_RAMP[4]!, 220, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c2_turret_wreck_1', 34, 34, 1, C2_GANTRY_RAMP[4]!, 221, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c2',
      w: 56,
      h: 52,
      shutterW: 24,
      shutterH: 44,
      frameRamp: STEEL_RAMP,
      shutterRamp: C2_TRIM_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L2_GroundUnits',
      seed: 230,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 3 Boss: `boss_c3_battleship` — Emerald Multi-Turret Dreadnought (296×208)
// Ground-truth: `boss_s3.png`
// Sockets: core(148,112), flak_fl(52,156), flak_fr(244,156), flak_rl(52,52), flak_rr(244,52), hatch(148,56)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC3Battleship(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(296, 208, includeNormals);

  // Massive broad emerald-green battleship hull silhouette (`boss_s3.png`)
  const body: Pt2[] = [
    [22, 10],
    [273, 10],
    [288, 36],
    [288, 174],
    [268, 198],
    [186, 204],
    [109, 204],
    [27, 198],
    [7, 174],
    [7, 36],
  ];
  hull.shadePoly(body, C3_EMERALD_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.35, camberY: 0.25 });

  // Inner recessed gun deck + iconic warm bronze/copper riveted deck runners (`boss_s3.png`)
  hull.bevelPlate(20, 18, 256, 172, C3_DECK_RAMP, 4, 0.78, 16);
  hull.bevelPlate(74, 22, 16, 164, C3_COPPER_RAMP, 2, 0.82, 16);
  hull.bevelPlate(206, 22, 16, 164, C3_COPPER_RAMP, 2, 0.82, 16);
  for (let y = 28; y <= 180; y += 14) {
    hull.rivet(81, y, E.rivet, C3_COPPER_RAMP[0]!);
    hull.rivet(213, y, E.rivet, C3_COPPER_RAMP[0]!);
  }

  // Scalloped semicircular deck armor blisters along inner edges (`boss_s3.png`)
  for (let y = 40; y <= 170; y += 26) {
    hull.dome(96, y, 10, 11, C3_EMERALD_RAMP, 0.86, 18);
    hull.dome(200, y, 10, 11, C3_EMERALD_RAMP, 0.86, 18);
  }
  // Tiny secondary twin broadside casemates along port & starboard flanks
  for (let y = 84; y <= 126; y += 14) {
    hull.bevelPlate(12, y - 4, 18, 8, C3_EMERALD_RAMP, 1, 0.84, 16);
    hull.bevelPlate(266, y - 4, 18, 8, C3_EMERALD_RAMP, 1, 0.84, 16);
  }

  // Stepped central emerald command superstructure spine & bow bridge
  hull.bevelPlate(104, 16, 88, 176, C3_EMERALD_RAMP, 3, 0.84, 18);
  hull.bevelPlate(116, 152, 64, 38, C3_EMERALD_RAMP, 3, 0.9, 20);
  hull.dome(148, 170, 22, 16, C3_DECK_RAMP, 0.86, 18);
  hull.panelSeam(108, 86, 188, 86, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[4]!);

  // 4 huge corner circular rotary flak nest wells
  for (const [sx, sy] of [
    [52, 156],
    [244, 156],
    [52, 52],
    [244, 52],
  ] as const) {
    paintSocketWell(hull, sx, sy, 20, C3_EMERALD_RAMP);
  }
  // Central deck hatch socket at (148, 56)
  hull.bevelPlate(122, 34, 52, 44, C3_DECK_RAMP, 2, 0.82, 16);
  // Central cyan reactor bay frame at (148, 112)
  hull.bevelPlate(116, 82, 64, 60, C3_EMERALD_RAMP, 3, 0.88, 20);
  hull.rect(120, 86, 56, 52, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame tight-cropped sea wake strips (`32×188`, mirrored L/R)
  const wakes = ([0, 1] as const).map((frame) => {
    const px = new Px2x(32, 188, includeNormals);
    const phase = frame * 6;
    for (let y = 0; y < 188; y++) {
      const p = (187 - y) / 188;
      const crestX = 26 - p * 18;
      for (let x = 0; x < 32; x++) {
        const dx = Math.abs(x - crestX);
        const ripple = Math.sin((y + phase) * 0.4 + x * 0.25);
        if (dx < 5.5) {
          const a = Math.round((1 - dx / 5.5) * (155 + ripple * 45) * (0.45 + 0.55 * (1 - p * 0.35)));
          if (a > 18) px.set(x, y, dx < 2 ? WAKE_RAMP[2]! : dx < 3.8 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!, a, 0.25);
        }
      }
    }
    return px.finalize(`boss_c3_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Iconic circular spoked cross-bar emerald rotary flak nests (`40×40`)
  const flaks = ([false, true] as const).map((mirror) => {
    const px = new Px2x(40, 40, includeNormals);
    const c = 19.5;
    px.dome(c, c, 17.5, 17.5, C3_EMERALD_RAMP, 0.86, 18);
    px.dome(c, c, 13.5, 13.5, [B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[1]!], 0.45, 10);
    // Iconic rotary spoked cross-bar + twin flak barrels pointing DOWN (+Y)
    px.rect(5, 17, 30, 6, C3_EMERALD_RAMP[2]!, 255, 0.86);
    px.rect(17, 5, 6, 30, C3_EMERALD_RAMP[3]!, 255, 0.88);
    for (const bx of [13, 23]) {
      px.cylinder(bx, 18, 4.2, 18, 'vertical', STEEL_RAMP, 0.9, 22);
    }
    px.dome(c, c, 6.2, 6.2, C3_EMERALD_RAMP, 0.94, 22);
    px.set(mirror ? 22 : 17, 16, 0x6ee6ff, 255, 0.96);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c3_flak_r' : 'boss_c3_flak_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Central deck hatch (`44×38`, dark oval armored hatch + twin bridge guns)
  const hatch = new Px2x(44, 38, includeNormals);
  hatch.bevelPlate(3, 3, 38, 32, C3_EMERALD_RAMP, 3, 0.86, 18);
  hatch.dome(21.5, 18.5, 13, 10, [B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[2]!], 0.6, 12);
  for (let y = 12; y <= 24; y += 4) {
    hatch.line(12, y, 31, y, C3_EMERALD_RAMP[4]!, 255, 1);
  }
  for (const bx of [12, 28]) {
    hatch.cylinder(bx, 24, 4, 12, 'vertical', STEEL_RAMP, 0.88, 20);
  }
  hatch.outline(E.outline, 1, false);

  return [
    hull.finalize('boss_c3_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c3_hulk_split', 264, 184, C3_EMERALD_RAMP, 303, 'L2_GroundUnits', includeNormals),
    ...wakes,
    bakeGenericScar('boss_c3_hull_scar_1', 96, 160, 1, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c3_hull_scar_2', 96, 160, 2, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c3_hull_scar_3', 96, 160, 3, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    ...flaks,
    hatch.finalize('boss_c3_hatch', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericTurretWreck('boss_c3_turret_wreck', 38, 38, 0, C3_EMERALD_RAMP[4]!, 320, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c3_turret_wreck_1', 38, 38, 1, C3_EMERALD_RAMP[4]!, 321, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c3',
      w: 56,
      h: 52,
      shutterW: 24,
      shutterH: 44,
      frameRamp: C3_EMERALD_RAMP,
      shutterRamp: C3_DECK_RAMP,
      reactorRamp: CYAN_CORE_RAMP,
      style: 'winged_cyan',
      layer: 'L2_GroundUnits',
      seed: 330,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 4 Boss: `boss_c4_rail_dome` — Domed Olive-Brown Rail Cannon Fortress (216×184)
// Ground-truth: `boss_s4.png`
// Sockets: core(108,88), armor_l(40,64), armor_r(176,64), cannon_l(56,140), cannon_r(160,140)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC4RailDome(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(216, 184, includeNormals);

  // Top arched ribbed rail-car exhaust cowling (`boss_s4.png`)
  const cowl: Pt2[] = [
    [48, 8],
    [167, 8],
    [186, 26],
    [194, 152],
    [172, 174],
    [43, 174],
    [21, 152],
    [29, 26],
  ];
  hull.shadePoly(cowl, C4_IRON_RAMP, { baseHeight: 0.74, specPower: 16, camberX: 0.45, camberY: 0.3 });

  // Ribbed top exhaust fins
  for (let x = 52; x <= 162; x += 7) {
    hull.rect(x, 11, 3, 14, C4_IRON_RAMP[0]!, 255, 0.35);
    hull.rect(x + 3, 11, 2, 14, C4_IRON_RAMP[4]!, 255, 0.8);
  }

  // Heavy domed octagonal central carapace
  hull.bevelPlate(36, 28, 144, 118, C4_IRON_RAMP, 4, 0.82, 18);
  hull.dome(108, 86, 46, 44, C4_IRON_RAMP, 0.88, 20);
  // Lower heavy rail-bumper cowcatcher & twin cannon bolsters
  hull.bevelPlate(32, 126, 152, 42, C4_IRON_RAMP, 3, 0.8, 18);
  hull.bevelPlate(74, 146, 68, 24, STEEL_RAMP, 2, 0.84, 20);
  // Glowing red rail sensor light below central dome (`boss_s4.png`)
  hull.rect(86, 134, 44, 8, B.charDeep, 255, 0.4);
  hull.dome(108, 138, 4.5, 4.0, [E.warnRedDark, E.warnRed, FX.flashCream], 0.94, 24, E.warnRed);

  // Side armor mounting brackets (40,64) & (176,64)
  hull.bevelPlate(24, 38, 30, 52, STEEL_RAMP, 2, 0.76, 16);
  hull.bevelPlate(162, 38, 30, 52, STEEL_RAMP, 2, 0.76, 16);
  // Forward cannon sockets (56,140) & (160,140)
  paintSocketWell(hull, 56, 140, 18, C4_IRON_RAMP);
  paintSocketWell(hull, 160, 140, 18, C4_IRON_RAMP);

  // Central circular dome core well at (108, 88) — 60×60
  hull.bevelPlate(74, 54, 68, 68, STEEL_RAMP, 3, 0.88, 20);
  hull.rect(78, 58, 60, 60, B.charDeep, 255, 0.22);

  hull.outline(E.outline, 1, false);

  // 2-frame rail wheel bogies (`26×164`, under_hull mirrored L/R)
  const bogies = ([0, 1] as const).map((frame) => {
    const px = new Px2x(26, 164, includeNormals);
    px.rect(5, 4, 16, 156, E.steelDeep, 255, 0.45);
    for (let y = 12 + frame * 8; y < 152; y += 20) {
      px.bevelPlate(2, y, 22, 12, STEEL_RAMP, 2, 0.78, 20);
      px.rect(10, y + 4, 6, 4, E.hazard, 255, 0.86);
    }
    px.outline(E.outline, 1, false);
    return px.finalize(`boss_c4_bogie_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Flanking slatted amber/olive side armor plates (`30×52`, `boss_s4.png` vertical slatted vents!)
  const armors = ([false, true] as const).map((mirror) => {
    const px = new Px2x(30, 52, includeNormals);
    px.bevelPlate(3, 3, 24, 46, C4_IRON_RAMP, 2, 0.86, 18);
    px.rect(7, 7, 16, 38, B.charDeep, 255, 0.35);
    for (let y = 9; y <= 41; y += 4) {
      px.rect(8, y, 14, 2, C4_BRONZE_RAMP[3]!, 255, 0.86);
      px.set(mirror ? 9 : 20, y, C4_BRONZE_RAMP[4]!, 255, 0.92);
    }
    px.rivet(5, 5, E.rivet, C4_IRON_RAMP[0]!);
    px.rivet(23, 45, E.rivet, C4_IRON_RAMP[0]!);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c4_armor_r' : 'boss_c4_armor_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Heavy forward rail cannon turrets (`38×40`, recessed circular crimson-lit bores)
  const cannons = ([false, true] as const).map((mirror) => {
    const px = new Px2x(38, 40, includeNormals);
    px.cylinder(12, 18, 14, 18, 'vertical', C4_IRON_RAMP, 0.88, 20);
    px.bevelPlate(10, 31, 18, 5, STEEL_RAMP, 1, 0.92, 22);
    px.dome(18.5, 16, 13, 12, C4_IRON_RAMP, 0.9, 20);
    px.dome(18.5, 16, 7, 7, [B.charDeep, E.warnRedDark, E.warnRed], 0.72, 16);
    px.rivet(mirror ? 26 : 10, 10, E.rivet, C4_IRON_RAMP[0]!);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c4_cannon_r' : 'boss_c4_cannon_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c4_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c4_hulk_split', 216, 184, C4_IRON_RAMP, 404, 'L2_GroundUnits', includeNormals),
    ...bogies,
    bakeGenericScar('boss_c4_hull_scar_1', 76, 144, 1, C4_IRON_RAMP[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c4_hull_scar_2', 76, 144, 2, C4_IRON_RAMP[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c4_hull_scar_3', 76, 144, 3, C4_IRON_RAMP[4]!, 410, 'L2_GroundUnits', includeNormals),
    ...armors,
    ...cannons,
    bakeGenericTurretWreck('boss_c4_turret_wreck', 34, 34, 0, C4_IRON_RAMP[4]!, 420, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c4_turret_wreck_1', 34, 34, 1, C4_IRON_RAMP[4]!, 421, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c4',
      w: 60,
      h: 60,
      shutterW: 26,
      shutterH: 50,
      frameRamp: C4_IRON_RAMP,
      shutterRamp: STEEL_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'domed_eye',
      layer: 'L2_GroundUnits',
      seed: 430,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 5 Boss: `boss_c5_hover_tank` — Silver-Periwinkle Angular Hover-Tank (208×168)
// Ground-truth: `boss_s5.png` — ZERO forbidden magenta (uses cool silver-periwinkle H ~220-232°, S <= 0.30!)
// Sockets: core(104,88), sliding pods pod_l(48,92) & pod_r(160,92) sliding out to ±54 logical px!
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC5HoverTank(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(208, 168, includeNormals);

  // Horizontal heavy mechanical slide-rail crossbeam tucked cleanly behind closed pods (x=26..182),
  // revealed dramatically with twin recessed weapon/thruster sockets as pods slide out to ±54 logical px!
  hull.bevelPlate(26, 44, 156, 88, C5_RAIL_OLIVE_RAMP, 3, 0.56, 12);
  for (const ry of [56, 86, 114]) {
    hull.bevelPlate(28, ry, 152, 7, STEEL_RAMP, 1, 0.7, 18);
  }
  // Twin recessed circular weapon/thruster sockets tucked on left & right interior gaps (`boss_s5.png`)
  for (const sx of [40, 168]) {
    for (const sy of [72, 104]) {
      hull.dome(sx, sy, 9.5, 9.5, STEEL_RAMP, 0.72, 18);
      hull.dome(sx, sy, 5.5, 5.5, [0x0f1a2b, 0x1c355c, 0x3b659e], 0.45, 14);
    }
  }

  // Rear dark olive ribbed hover-skirt undercarriage & twin landing struts (`y = 122..162`, `boss_s5.png`)
  hull.bevelPlate(52, 120, 104, 34, C5_RAIL_OLIVE_RAMP, 3, 0.68, 14);
  for (let y = 126; y <= 148; y += 6) {
    hull.panelSeam(56, y, 152, y, C5_RAIL_OLIVE_RAMP[0]!, C5_RAIL_OLIVE_RAMP[3]!);
  }
  for (const sx of [58, 146]) {
    hull.rect(sx, 134, 4, 28, E.steel, 255, 0.78);
    hull.rect(sx - 2, 158, 8, 4, E.steelDark, 255, 0.72);
  }

  // Iconic sleek angular silver-periwinkle central hover-tank hull (`boss_s5.png`!)
  const nose: Pt2[] = [
    [60, 14],
    [147, 14],
    [156, 36],
    [156, 126],
    [134, 138],
    [73, 138],
    [51, 126],
    [51, 36],
  ];
  hull.shadePoly(nose, C5_SILVER_BLUE_RAMP, { baseHeight: 0.82, specPower: 22, camberX: 0.5, camberY: 0.3 });

  // Sloped upper faceted pentagonal hood ridge (`boss_s5.png`)
  const hood: Pt2[] = [
    [88, 22],
    [119, 22],
    [144, 66],
    [140, 118],
    [104, 132],
    [67, 118],
    [63, 66],
  ];
  hull.shadePoly(hood, C5_SILVER_BLUE_RAMP, { baseHeight: 0.9, specPower: 26, camberX: 0.46, camberY: 0.34 });

  // Upper twin hydraulic bumper bar & specular bevel seams
  hull.bevelPlate(62, 10, 84, 12, STEEL_RAMP, 2, 0.88, 22);
  hull.panelSeam(60, 44, 147, 44, C5_SILVER_BLUE_RAMP[0]!, C5_SILVER_BLUE_RAMP[5]!);
  for (let y = 34; y <= 118; y += 16) {
    hull.rivet(56, y, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    hull.rivet(150, y, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
  }

  // Central core dome recess at (104, 88) — 56×56
  hull.bevelPlate(72, 56, 64, 64, C5_SILVER_BLUE_RAMP, 3, 0.9, 24);
  hull.rect(76, 60, 56, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame hover-jet undercarriage glow plumes (`44×28`, under_hull mirrored L/R)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(44, 28, includeNormals);
    const len = frame === 0 ? 22 : 26;
    for (let y = 0; y < len; y++) {
      const p = y / len;
      const halfW = 16 * (1 - p * 0.55);
      for (let x = 0; x < 44; x++) {
        const dx = Math.abs(x - 21.5) / Math.max(1, halfW);
        if (dx > 1) continue;
        const lum = (1 - dx) * (1 - p * 0.6);
        const a = Math.round(lum * 220);
        if (a < 18) continue;
        const hex = lum > 0.68 ? COBALT_CORE_RAMP[4]! : lum > 0.38 ? COBALT_CORE_RAMP[3]! : COBALT_CORE_RAMP[2]!;
        px.set(x, y, hex, a, 0.5);
      }
    }
    return px.finalize(`boss_c5_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Iconic chunky curved silver-periwinkle SLIDING ARMORED SIDE WEAPON PODS (`68×104`, `boss_s5.png`!)
  // Extended inboard telescoping steel rail struts (+9 native 2× px) maintain solid overlap with the hull
  // crossbeam (`±78` native 2× px) even at peak `±54` logical px (`±108` 2× px) lateral extension!
  const pods = ([false, true] as const).map((isRight) => {
    const px = new Px2x(68, 104, includeNormals);
    // Extended inner telescoping slide-rail strut bars (protruding inward toward hull crossbeam)
    const railX = isRight ? 1 : 48;
    px.bevelPlate(railX, 22, 19, 12, STEEL_RAMP, 1, 0.72, 18);
    px.panelSeam(railX + 1, 28, railX + 17, 28, STEEL_RAMP[0]!, STEEL_RAMP[4]!);
    px.bevelPlate(railX, 68, 19, 12, STEEL_RAMP, 1, 0.72, 18);
    px.panelSeam(railX + 1, 74, railX + 17, 74, STEEL_RAMP[0]!, STEEL_RAMP[4]!);

    // Chunky rounded-rectangular armored side pod shell (centered at identical hitbox offset as 48×104)
    const ox = isRight ? 16 : 14;
    const podPoly: Pt2[] = [
      [ox + 6, 4],
      [ox + 32, 4],
      [ox + 38, 14],
      [ox + 38, 88],
      [ox + 32, 98],
      [ox + 6, 98],
      [ox, 88],
      [ox, 14],
    ];
    px.shadePoly(podPoly, C5_SILVER_BLUE_RAMP, { baseHeight: 0.88, specPower: 26, camberX: 0.62, camberY: 0.28 });
    px.bevelPlate(ox + 6, 14, 26, 74, C5_SILVER_BLUE_RAMP, 3, 0.92, 26);

    // Horizontal recessed sensor ribs & specular panel bands (`boss_s5.png`)
    for (const ry of [30, 50, 70]) {
      px.panelSeam(ox + 4, ry, ox + 34, ry, C5_SILVER_BLUE_RAMP[0]!, C5_SILVER_BLUE_RAMP[5]!);
    }
    px.rect(ox + 12, 36, 14, 5, C5_SILVER_BLUE_RAMP[5]!, 255, 0.96);
    px.rect(ox + 12, 58, 14, 5, C5_SILVER_BLUE_RAMP[5]!, 255, 0.96);
    // Forward twin muzzle ports at pod front edge
    for (const bx of [ox + 10, ox + 24]) {
      px.rect(bx, 93, 6, 8, STEEL_RAMP[1]!, 255, 0.84);
      px.rect(bx + 1, 97, 4, 4, E.muzzle, 255, 0.25);
    }
    px.rivet(ox + 8, 18, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    px.rivet(ox + 28, 18, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    px.rivet(ox + 8, 82, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    px.rivet(ox + 28, 82, E.rivet, C5_SILVER_BLUE_RAMP[0]!);

    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c5_pod_r' : 'boss_c5_pod_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c5_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c5_hulk_split', 208, 168, C5_SILVER_BLUE_RAMP, 505, 'L2_GroundUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c5_hull_scar_1', 76, 136, 1, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c5_hull_scar_2', 76, 136, 2, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c5_hull_scar_3', 76, 136, 3, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    ...pods,
    bakeGenericTurretWreck('boss_c5_turret_wreck', 44, 88, 0, C5_SILVER_BLUE_RAMP[4]!, 520, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c5_turret_wreck_1', 44, 88, 1, C5_SILVER_BLUE_RAMP[4]!, 521, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c5',
      w: 56,
      h: 56,
      shutterW: 24,
      shutterH: 48,
      frameRamp: C5_SILVER_BLUE_RAMP,
      shutterRamp: STEEL_RAMP,
      reactorRamp: COBALT_CORE_RAMP,
      style: 'twin_gun_dome',
      layer: 'L2_GroundUnits',
      seed: 530,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 6 Boss: `boss_c6_super_bomber` — Playfield-Wide Camo Flying-Wing Bomber (448×192, L3 air)
// Ground-truth: `boss_s6.png`
// Sockets: core(224,108), wing_fl(76,124), wing_fr(372,124), wing_rl(140,64), wing_rr(308,64)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC6SuperBomber(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(448, 192, includeNormals);

  // Massive playfield-wide swept flying-wing silhouette (`448×192` 2×, facing DOWN +Y toward player!)
  const wings: Pt2[] = [
    [6, 66],
    [36, 56],
    [136, 48],
    [186, 36],
    [261, 36],
    [311, 48],
    [411, 56],
    [441, 66],
    [443, 126],
    [408, 140],
    [320, 146],
    [276, 152],
    [171, 152],
    [127, 146],
    [39, 140],
    [4, 126],
  ];
  hull.shadePoly(wings, C6_CAMO_DARK, { baseHeight: 0.72, specPower: 14, camberX: 0.25, camberY: 0.36 });

  // Angular military olive-tan stealth camouflage patches across wings (`boss_s6.png`)
  const camoPatches: readonly (readonly Pt2[])[] = [
    [[26, 68], [72, 62], [82, 88], [56, 104], [22, 92]],
    [[96, 56], [148, 52], [156, 78], [122, 86], [92, 74]],
    [[118, 106], [166, 98], [174, 134], [134, 140], [112, 124]],
    [[422, 68], [376, 62], [366, 88], [392, 104], [426, 92]],
    [[352, 56], [300, 52], [292, 78], [326, 86], [356, 74]],
    [[330, 106], [282, 98], [274, 134], [314, 140], [336, 124]],
  ];
  for (const patch of camoPatches) {
    hull.shadePoly(patch, C6_CAMO_TAN, { baseHeight: 0.75, specPower: 10, camberX: 0.2, camberY: 0.25 });
  }
  // 4 Armored wing-engine exhaust cowlings along the trailing wing edge (aligned with `boss_c6_thruster_*` at ±64,-26!)
  for (const ex of [72, 118, 330, 376]) {
    hull.bevelPlate(ex - 9, 44, 18, 16, STEEL_RAMP, 2, 0.84, 18);
    hull.rect(ex - 5, 44, 10, 4, B.charDeep, 255, 0.3);
  }

  // Wing armor panel ribs, recessed engine nacelles & red-amber wingtip beacons
  for (const wx of [44, 106, 162, 286, 342, 404]) {
    hull.panelSeam(wx, 54, wx, 138, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]!);
  }
  hull.panelSeam(12, 96, 184, 96, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]!);
  hull.panelSeam(264, 96, 436, 96, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]!);
  for (const tx of [14, 426]) {
    hull.rect(tx, 90, 8, 5, E.warnRed, 255, 0.9);
    hull.setEmissive(tx + 3, 92, E.warnRed, 210);
  }

  // Long central dark-olive bomber fuselage + rust-crimson rear spine & armored cockpit nose (`boss_s6.png`)
  const fuse: Pt2[] = [
    [194, 6],
    [253, 6],
    [264, 34],
    [266, 148],
    [248, 178],
    [224, 188],
    [199, 178],
    [181, 148],
    [183, 34],
  ];
  hull.shadePoly(fuse, C6_CAMO_DARK, { baseHeight: 0.84, specPower: 18, camberX: 0.48, camberY: 0.22 });
  // Rust-brown dorsal rear fuselage deck (-Y tail)
  hull.bevelPlate(204, 12, 40, 52, C6_RUST_TAIL, 2, 0.86, 14);
  hull.bevelPlate(212, 18, 24, 18, C6_CAMO_DARK, 2, 0.9, 16);
  // Twin flanking fuselage radiator intake pods
  hull.bevelPlate(170, 52, 16, 26, STEEL_RAMP, 2, 0.84, 18);
  hull.bevelPlate(262, 52, 16, 26, STEEL_RAMP, 2, 0.84, 18);
  // Slatted armored bomber cockpit canopy on forward nose (+Y)
  hull.bevelPlate(204, 146, 40, 26, C6_CAMO_TAN, 2, 0.9, 18);
  hull.bevelPlate(208, 158, 32, 8, GLASS_RAMP, 1, 0.96, 28);
  for (let x = 214; x <= 234; x += 6) {
    hull.rect(x, 158, 2, 8, C6_CAMO_DARK[0]!, 255, 0.92);
  }

  // 4 Wing Gun Hardpoint Sockets
  for (const [sx, sy] of [
    [76, 124],
    [372, 124],
    [140, 64],
    [308, 64],
  ] as const) {
    paintSocketWell(hull, sx, sy, 15, C6_CAMO_DARK);
  }

  // Central fuselage belly reactor core bay at (224, 108) — 52×48
  hull.bevelPlate(194, 80, 60, 56, STEEL_RAMP, 3, 0.88, 20);
  hull.rect(198, 84, 52, 48, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame twin-engine wing exhaust plumes (`92×34`, under_hull mirrored L/R)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(92, 34, includeNormals);
    for (const nx of [22, 68]) {
      const len = frame === 0 ? 26 : 32;
      for (let y = 33; y >= 34 - len; y--) {
        const p = (33 - y) / len;
        const hw = 10 * (1 - p * 0.72);
        for (let x = nx - 12; x <= nx + 12; x++) {
          const dx = Math.abs(x - nx) / Math.max(1, hw);
          if (dx > 1) continue;
          const lum = (1 - dx) * (1 - p * 0.55);
          const a = Math.round(lum * 230);
          if (a < 18) continue;
          const hex = lum > 0.72 ? FX.flashCream : lum > 0.45 ? FX.fireYellow : FX.fireOrange;
          px.set(x, y, hex, a, 0.5);
        }
      }
    }
    return px.finalize(`boss_c6_thruster_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Forward & Rear Camo Wing Gun Pods (`32×32`, L3_AirUnits)
  const gunF = new Px2x(32, 32, includeNormals);
  for (const bx of [9, 19]) {
    gunF.cylinder(bx, 16, 4, 14, 'vertical', STEEL_RAMP, 0.84, 22);
  }
  gunF.bevelPlate(6, 5, 20, 16, C6_CAMO_DARK, 2, 0.88, 18);
  gunF.dome(15.5, 13, 8, 7, C6_CAMO_TAN, 0.92, 18);
  gunF.outline(E.outline, 1, false);

  const gunR = new Px2x(32, 32, includeNormals);
  gunR.cylinder(13, 15, 6, 15, 'vertical', STEEL_RAMP, 0.86, 22);
  gunR.dome(15.5, 12, 10, 9, C6_CAMO_DARK, 0.9, 18);
  gunR.bevelPlate(10, 8, 11, 6, C6_RUST_TAIL, 1, 0.94, 18);
  gunR.outline(E.outline, 1, false);

  return [
    hull.finalize('boss_c6_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c6_hulk_split', 344, 168, C6_CAMO_DARK, 606, 'L3_AirUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c6_hull_scar_1', 136, 140, 1, C6_CAMO_TAN[3]!, 610, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c6_hull_scar_2', 136, 140, 2, C6_CAMO_TAN[3]!, 610, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c6_hull_scar_3', 136, 140, 3, C6_CAMO_TAN[3]!, 610, 'L3_AirUnits', includeNormals),
    gunF.finalize('boss_c6_wing_gun_f', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals),
    gunR.finalize('boss_c6_wing_gun_r', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals),
    bakeGenericTurretWreck('boss_c6_turret_wreck', 30, 30, 0, C6_CAMO_TAN[3]!, 620, 'L3_AirUnits', includeNormals),
    bakeGenericTurretWreck('boss_c6_turret_wreck_1', 30, 30, 1, C6_CAMO_TAN[3]!, 621, 'L3_AirUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c6',
      w: 52,
      h: 48,
      shutterW: 22,
      shutterH: 40,
      frameRamp: C6_CAMO_DARK,
      shutterRamp: C6_CAMO_TAN,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L3_AirUnits',
      seed: 630,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 7 Boss: `boss_c7_bomber_trio` — Silver-and-Gold Heavy Bomber Command Wing (328×184, L3 air)
// Ground-truth: `boss_s7.png`
// Sockets: core(164,100), wing_l(48,72), wing_r(280,72), turret_l(116,136), turret_r(212,136)
// ─────────────────────────────────────────────────────────────────────────────

function paintSilverGoldBomberUnit(
  px: Px2x,
  cx: number,
  topY: number,
  wingSpan: number,
  fuselageLen: number,
  isCommand: boolean,
): void {
  const halfW = wingSpan * 0.5;
  const wingY = topY + fuselageLen * 0.54;
  const wingChord = isCommand ? 52 : 24;

  // Straight-tapered silver bomber main wings (`boss_s7.png`)
  const wing: Pt2[] = [
    [cx - halfW, wingY - wingChord * 0.36],
    [cx + halfW, wingY - wingChord * 0.36],
    [cx + halfW - 6, wingY + wingChord * 0.56],
    [cx - halfW + 6, wingY + wingChord * 0.56],
  ];
  px.shadePoly(wing, C7_SILVER_RAMP, { baseHeight: 0.78, specPower: 26, camberX: 0.25, camberY: 0.42 });

  // Bold iconic vivid gold/yellow squadron wing bands & golden wingtips (`boss_s7.png`)
  const bandOff = isCommand ? [0.34, 0.74] : [0.42, 0.82];
  const bandW = isCommand ? 14 : 6;
  for (const frac of bandOff) {
    for (const sgn of [-1, 1] as const) {
      const bx = Math.round(cx + sgn * halfW * frac - bandW * 0.5);
      px.bevelPlate(bx, Math.round(wingY - wingChord * 0.34), bandW, Math.round(wingChord * 0.88), C7_GOLD_RAMP, 1, 0.82, 22);
    }
  }
  // Golden rounded wingtips
  px.dome(cx - halfW + 3, wingY + 3, isCommand ? 8 : 4, wingChord * 0.42, C7_GOLD_RAMP, 0.82, 24);
  px.dome(cx + halfW - 3, wingY + 3, isCommand ? 8 : 4, wingChord * 0.42, C7_GOLD_RAMP, 0.82, 24);

  // Horizontal rear tailplane (`-Y` top of sprite) with gold stripe
  const tailW = halfW * 0.48;
  const tailY = topY + (isCommand ? 22 : 11);
  px.bevelPlate(cx - tailW, tailY - (isCommand ? 10 : 5), tailW * 2, isCommand ? 20 : 10, C7_SILVER_RAMP, 2, 0.8, 22);
  px.bevelPlate(cx - tailW * 0.65, tailY - (isCommand ? 9 : 4), isCommand ? 10 : 5, isCommand ? 18 : 8, C7_GOLD_RAMP, 1, 0.84, 22);
  px.bevelPlate(cx + tailW * 0.65 - (isCommand ? 10 : 5), tailY - (isCommand ? 9 : 4), isCommand ? 10 : 5, isCommand ? 18 : 8, C7_GOLD_RAMP, 1, 0.84, 22);

  // Sleek cylindrical silver fuselage (`boss_s7.png`)
  const fW = isCommand ? 44 : 18;
  px.cylinder(cx - fW * 0.5, topY + 6, fW, fuselageLen - 12, 'vertical', C7_SILVER_RAMP, 0.88, 28);
  px.dome(cx, topY + fuselageLen - 10, fW * 0.5, isCommand ? 16 : 8, C7_SILVER_RAMP, 0.9, 28);
  // Gold fuselage band behind wings
  px.bevelPlate(cx - fW * 0.48, topY + (isCommand ? 42 : 20), fW * 0.96, isCommand ? 10 : 5, C7_GOLD_RAMP, 1, 0.9, 24);
  // Vertical tail fin spine
  px.bevelPlate(cx - (isCommand ? 4 : 2), topY + 2, isCommand ? 8 : 4, isCommand ? 34 : 16, C7_SILVER_RAMP, 1, 0.94, 26);

  // Twin protruding silver engine nacelles with golden cowls & spinning prop arcs!
  const engOff = isCommand ? 48 : 16;
  const engW = isCommand ? 16 : 8;
  const engH = isCommand ? 42 : 20;
  for (const sgn of [-1, 1] as const) {
    const ex = cx + sgn * engOff - engW * 0.5;
    const ey = wingY - (isCommand ? 6 : 2);
    px.cylinder(ex, ey, engW, engH, 'vertical', C7_SILVER_RAMP, 0.9, 26);
    px.bevelPlate(ex, ey + engH - (isCommand ? 8 : 4), engW, isCommand ? 6 : 3, C7_GOLD_RAMP, 1, 0.92, 24);
    // Crisp prop blur bar ahead of engine nose
    px.rect(ex - (isCommand ? 8 : 4), ey + engH + 1, engW + (isCommand ? 16 : 8), isCommand ? 3 : 2, AIRFRAME.prop, 210, 0.92);
  }

  // Glazed greenhouse nose cockpit facing DOWN (+Y)
  const capW = isCommand ? 26 : 10;
  const capH = isCommand ? 16 : 8;
  px.bevelPlate(cx - capW * 0.5, topY + fuselageLen - (isCommand ? 32 : 16), capW, capH, GLASS_RAMP, 1, 0.96, 28);
  px.line(cx, topY + fuselageLen - (isCommand ? 32 : 16), cx, topY + fuselageLen - (isCommand ? 16 : 8), C7_SILVER_RAMP[1]!, 255, 1);
}

function bakeBossC7BomberTrio(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(328, 184, includeNormals);

  // Central silver-and-gold Command Heavy Bomber (`196px` wingspan so flanking escort bombers at `±58, -10`
  // fly cleanly in an unmistakable 3-plane V-echelon Bomber Command Wing formation like `boss_s7.png`!)
  paintSilverGoldBomberUnit(hull, 164, 8, 196, 168, true);

  // Turret sockets at turret_l(116,136) & turret_r(212,136)
  paintSocketWell(hull, 116, 136, 13, C7_SILVER_RAMP);
  paintSocketWell(hull, 212, 136, 13, C7_SILVER_RAMP);

  // Central command reactor core bay at (164, 100) — 52×48
  hull.bevelPlate(134, 72, 60, 56, C7_GOLD_RAMP, 3, 0.9, 24);
  hull.rect(138, 76, 52, 48, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame twin-engine contrail / exhaust streaks (`48×32`, under_hull mirrored L/R)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(48, 32, includeNormals);
    const len = frame === 0 ? 24 : 30;
    for (let y = 31; y >= 32 - len; y--) {
      const p = (31 - y) / len;
      const hw = 10 * (1 - p * 0.65);
      for (let x = 0; x < 48; x++) {
        const dx = Math.abs(x - 23.5) / Math.max(1, hw);
        if (dx > 1) continue;
        const a = Math.round((1 - dx) * (1 - p * 0.55) * 210);
        if (a < 18) continue;
        px.set(x, y, dx < 0.35 ? FX.flashWhite : POWER.goldHi, a, 0.5);
      }
    }
    return px.finalize(`boss_c7_thruster_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin flanking silver-and-gold escort heavy bombers (`72×92` 2×, `boss_s7.png`!)
  const wings = ([false, true] as const).map((isRight) => {
    const px = new Px2x(72, 92, includeNormals);
    paintSilverGoldBomberUnit(px, 35.5, 6, 66, 80, false);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c7_wing_r' : 'boss_c7_wing_l', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin nose/belly silver ball turrets (`30×30`)
  const turrets = ([false, true] as const).map((isRight) => {
    const px = new Px2x(30, 30, includeNormals);
    for (const bx of [9, 17]) {
      px.cylinder(bx, 15, 4, 13, 'vertical', STEEL_RAMP, 0.86, 24);
    }
    px.dome(14.5, 12.5, 10.5, 10, C7_SILVER_RAMP, 0.92, 26);
    px.bevelPlate(9, 7, 12, 4, C7_GOLD_RAMP, 1, 0.95, 24);
    px.set(isRight ? 18 : 11, 13, GLASS_RAMP[3]!, 255, 0.98);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c7_turret_r' : 'boss_c7_turret_l', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c7_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c7_hulk_split', 280, 160, C7_SILVER_RAMP, 707, 'L3_AirUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c7_hull_scar_1', 100, 136, 1, C7_GOLD_RAMP[3]!, 710, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c7_hull_scar_2', 100, 136, 2, C7_GOLD_RAMP[3]!, 710, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c7_hull_scar_3', 100, 136, 3, C7_GOLD_RAMP[3]!, 710, 'L3_AirUnits', includeNormals),
    ...wings,
    ...turrets,
    bakeGenericTurretWreck('boss_c7_turret_wreck', 34, 34, 0, C7_GOLD_RAMP[2]!, 720, 'L3_AirUnits', includeNormals),
    bakeGenericTurretWreck('boss_c7_turret_wreck_1', 34, 34, 1, C7_SILVER_RAMP[4]!, 721, 'L3_AirUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c7',
      w: 52,
      h: 48,
      shutterW: 22,
      shutterH: 40,
      frameRamp: C7_GOLD_RAMP,
      shutterRamp: C7_SILVER_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L3_AirUnits',
      seed: 730,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 8 Boss: `boss_c8_carrier` — Maroon & Charcoal Twin-Runway Supercarrier (336×216)
// Ground-truth: `boss_s8.png`
// Sockets: core(168,108), hatch_fl(76,160), hatch_fr(260,160), hatch_rl(76,56), hatch_rr(260,56)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC8Carrier(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(336, 216, includeNormals);

  // Massive broad maroon-and-charcoal twin-runway supercarrier flight deck (`boss_s8.png`)
  const deck: Pt2[] = [
    [16, 12],
    [319, 12],
    [328, 30],
    [328, 186],
    [310, 204],
    [25, 204],
    [7, 186],
    [7, 30],
  ];
  hull.shadePoly(deck, C8_MAROON_RAMP, { baseHeight: 0.72, specPower: 14, camberX: 0.25, camberY: 0.22 });

  // Corrugated lengthwise maroon & charcoal runway grooves on left & right flight decks (`boss_s8.png`)
  for (let x = 22; x <= 312; x += 6) {
    if (x >= 114 && x <= 220) continue;
    hull.rect(x, 18, 2, 180, C8_CHARCOAL_RAMP[0]!, 255, 0.36);
    hull.rect(x + 2, 18, 2, 180, C8_MAROON_RAMP[3]!, 255, 0.76);
  }
  // Dashed pale khaki runway centerlines on port & starboard runways (`boss_s8.png`)
  for (const rx of [64, 270]) {
    for (let y = 22; y <= 186; y += 18) {
      hull.rect(rx, y, 4, 10, C8_SPINE_RAMP[4]!, 255, 0.84);
    }
  }
  // Outer armored khaki-olive gunwale catwalks
  hull.bevelPlate(10, 20, 10, 176, C8_SPINE_RAMP, 1, 0.82, 16);
  hull.bevelPlate(316, 20, 10, 176, C8_SPINE_RAMP, 1, 0.82, 16);

  // Central olive-khaki armored island spine with diagonal chevron markings (`boss_s8.png`)
  const spine: Pt2[] = [
    [118, 8],
    [217, 8],
    [224, 24],
    [224, 188],
    [194, 206],
    [141, 206],
    [111, 188],
    [111, 24],
  ];
  hull.shadePoly(spine, C8_SPINE_RAMP, { baseHeight: 0.84, specPower: 18, camberX: 0.35, camberY: 0.25 });
  for (let y = 20; y <= 184; y += 16) {
    hull.line(120, y, 134, y + 10, C8_SPINE_RAMP[0]!, 255, 2);
    hull.line(215, y, 201, y + 10, C8_SPINE_RAMP[0]!, 255, 2);
  }
  // Armored grille blast deflectors at bow & stern of spine
  for (const gy of [18, 182]) {
    hull.rect(144, gy, 48, 14, B.charDeep, 255, 0.35);
    for (let x = 148; x < 190; x += 5) {
      hull.rect(x, gy + 2, 2, 10, C8_SPINE_RAMP[3]!, 255, 0.78);
    }
  }

  // 4 Circular pop-up deck turret hatch wells at (±46, ±26) -> (76,160), (260,160), (76,56), (260,56)
  for (const [sx, sy] of [
    [76, 160],
    [260, 160],
    [76, 56],
    [260, 56],
  ] as const) {
    paintSocketWell(hull, sx, sy, 19, C8_SPINE_RAMP);
  }

  // Central spiral core bay at (168, 108) — 60×56
  hull.bevelPlate(134, 76, 68, 64, C8_CHARCOAL_RAMP, 3, 0.88, 18);
  hull.rect(138, 80, 60, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame ocean supercarrier wake strips (`30×196`, under_hull mirrored L/R)
  const wakes = ([0, 1] as const).map((frame) => {
    const px = new Px2x(30, 196, includeNormals);
    const phase = frame * 6;
    for (let y = 0; y < 196; y++) {
      const p = (195 - y) / 196;
      const cx = 24 - p * 16;
      for (let x = 0; x < 30; x++) {
        const dx = Math.abs(x - cx);
        if (dx < 5.2) {
          const a = Math.round((1 - dx / 5.2) * (150 + Math.sin((y + phase) * 0.38) * 40) * (0.45 + 0.55 * (1 - p * 0.35)));
          if (a > 18) px.set(x, y, dx < 2 ? WAKE_RAMP[2]! : dx < 3.5 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!, a, 0.25);
        }
      }
    }
    return px.finalize(`boss_c8_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Circular shuttered pop-up carrier deck hatches (`40×40`, `boss_s8.png`)
  const hatches = ([false, true] as const).map((mirror) => {
    const px = new Px2x(40, 40, includeNormals);
    const c = 19.5;
    px.dome(c, c, 17.5, 17.5, C8_SPINE_RAMP, 0.86, 18);
    px.dome(c, c, 13.5, 13.5, C3_EMERALD_RAMP, 0.88, 20);
    for (const bx of [13, 23]) {
      px.cylinder(bx, 18, 4.2, 18, 'vertical', STEEL_RAMP, 0.9, 22);
    }
    px.dome(c, 16, 7.5, 7, C8_MAROON_RAMP, 0.94, 20);
    px.set(mirror ? 22 : 16, 14, FX.flashCream, 255, 0.96);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c8_hatch_r' : 'boss_c8_hatch_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c8_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c8_hulk_split', 296, 188, C8_MAROON_RAMP, 808, 'L2_GroundUnits', includeNormals),
    ...wakes,
    bakeGenericScar('boss_c8_hull_scar_1', 104, 168, 1, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c8_hull_scar_2', 104, 168, 2, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c8_hull_scar_3', 104, 168, 3, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    ...hatches,
    bakeGenericTurretWreck('boss_c8_turret_wreck', 36, 36, 0, C8_MAROON_RAMP[4]!, 820, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c8_turret_wreck_1', 36, 36, 1, C8_SPINE_RAMP[4]!, 821, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c8',
      w: 60,
      h: 56,
      shutterW: 26,
      shutterH: 48,
      frameRamp: C8_SPINE_RAMP,
      shutterRamp: C8_CHARCOAL_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'spiral',
      layer: 'L2_GroundUnits',
      seed: 830,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 9 Boss: `boss_c9_hovercraft_trio` — Crimson & Emerald Ice-Hovercraft Trio (256×184)
// Ground-truth: `boss_s9.png`
// Sockets: core(128,96), escort_l(28,124), escort_r(228,124), gun_l(76,48), gun_r(180,48)
// ─────────────────────────────────────────────────────────────────────────────

function paintHovercraftBody(
  px: Px2x,
  x: number,
  y: number,
  w: number,
  h: number,
  isEscort: boolean,
): void {
  const pad = isEscort ? 3 : 6;
  // 1. Chunky black segmented rubber hovercraft skirt (`boss_s9.png`)
  const skirt: Pt2[] = [
    [x + 14, y],
    [x + w - 14, y],
    [x + w, y + 14],
    [x + w, y + h - 14],
    [x + w - 14, y + h],
    [x + 14, y + h],
    [x, y + h - 14],
    [x, y + 14],
  ];
  px.shadePoly(skirt, C9_SKIRT_RAMP, { baseHeight: 0.62, specPower: 12, camberX: 0.4, camberY: 0.3 });

  // 2. Iconic glowing neon emerald-green & amber-gold segmented air-cushion plenum ring (`boss_s9.png`!)
  const ring: Pt2[] = [
    [x + 14, y + pad],
    [x + w - 14, y + pad],
    [x + w - pad, y + 14],
    [x + w - pad, y + h - 14],
    [x + w - 14, y + h - pad],
    [x + 14, y + h - pad],
    [x + pad, y + h - 14],
    [x + pad, y + 14],
  ];
  px.shadePoly(ring, C9_EMERALD_RAMP, { baseHeight: 0.78, specPower: 20, camberX: 0.35, camberY: 0.35 });
  // Amber-gold radial cushion ribs around the emerald ring
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rx = x + w * 0.5 + Math.cos(a) * (w * 0.42);
    const ry = y + h * 0.5 + Math.sin(a) * (h * 0.42);
    px.rect(rx - 2, ry - 2, 4, 4, POWER.gold, 255, 0.86);
  }

  // 3. Stepped bold crimson-scarlet armored superstructure (`boss_s9.png`!)
  const inX = x + (isEscort ? 9 : 18);
  const inY = y + (isEscort ? 10 : 18);
  const inW = w - (isEscort ? 18 : 36);
  const inH = h - (isEscort ? 20 : 36);
  px.bevelPlate(inX, inY, inW, inH, C9_CRIMSON_RAMP, isEscort ? 2 : 3, 0.88, 20);
  // Twin armored amber-trimmed intake prows fore & aft
  const prowW = isEscort ? 6 : 12;
  for (const pxOff of [inX + 4, inX + inW - 4 - prowW]) {
    px.bevelPlate(pxOff, y + 2, prowW, isEscort ? 14 : 22, C9_CRIMSON_RAMP, 1, 0.9, 18);
    px.bevelPlate(pxOff, y + h - (isEscort ? 16 : 24), prowW, isEscort ? 14 : 22, C9_CRIMSON_RAMP, 1, 0.9, 18);
    px.rect(pxOff + 2, y + h - 8, prowW - 4, 6, POWER.gold, 255, 0.92);
  }
  // Lateral radiator ribs
  for (let ry = inY + 8; ry < inY + inH - 8; ry += isEscort ? 8 : 12) {
    px.rect(inX - 4, ry, 6, 4, C9_CRIMSON_RAMP[3]!, 255, 0.86);
    px.rect(inX + inW - 2, ry, 6, 4, C9_CRIMSON_RAMP[3]!, 255, 0.86);
  }
}

function bakeBossC9HovercraftTrio(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(256, 184, includeNormals);

  // Structural armored wing-bridge arms linking central command hovercraft to escort hovercraft at (28,124) & (228,124)
  hull.bevelPlate(16, 102, 224, 34, C9_SKIRT_RAMP, 2, 0.66, 14);
  hull.bevelPlate(20, 108, 216, 20, C9_CRIMSON_RAMP, 2, 0.78, 18);
  for (const x of [36, 52, 200, 216]) {
    hull.rect(x, 112, 8, 12, C9_EMERALD_RAMP[2]!, 255, 0.84);
  }

  // Central Command Hovercraft (`x=52..204, y=8..176`, `152×168` 2×)
  paintHovercraftBody(hull, 52, 8, 152, 168, false);

  // Twin upper deck gun sockets at gun_l(76,48) & gun_r(180,48)
  paintSocketWell(hull, 76, 48, 14, C9_CRIMSON_RAMP);
  paintSocketWell(hull, 180, 48, 14, C9_CRIMSON_RAMP);

  // Central iconic amber-orange framed square core bay at (128, 96) — 56×56
  hull.bevelPlate(96, 64, 64, 64, AMBER_CORE_RAMP, 3, 0.9, 20);
  hull.rect(100, 68, 56, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame glacial snow-spray & hover cushion downdraft (`34×156`, under_hull mirrored L/R)
  const wakes = ([0, 1] as const).map((frame) => {
    const px = new Px2x(34, 156, includeNormals);
    const phase = frame * 5;
    for (let y = 0; y < 156; y++) {
      const ripple = Math.sin((y + phase) * 0.45);
      for (let x = 0; x < 34; x++) {
        const edge = 1 - Math.abs(x - 18) / 14;
        if (edge <= 0) continue;
        const a = Math.round(edge * (110 + ripple * 45));
        if (a < 20) continue;
        px.set(x, y, edge > 0.6 ? 0xc8f4ff : 0x6ee6ff, a, 0.25);
      }
    }
    return px.finalize(`boss_c9_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Flanking crimson-and-emerald armored Escort Hovercraft wings (`56×88` 2×, `boss_s9.png`!)
  const escorts = ([false, true] as const).map((isRight) => {
    const px = new Px2x(56, 88, includeNormals);
    paintHovercraftBody(px, 2, 2, 52, 84, true);
    // Mini amber cross-hatch deck turret core on each escort
    px.bevelPlate(16, 30, 24, 26, AMBER_CORE_RAMP, 2, 0.92, 20);
    px.dome(27.5, 43, 6, 6, C9_EMERALD_RAMP, 0.96, 22);
    px.line(18, 43, 37, 43, E.outline, 255, 1);
    px.line(27, 32, 27, 54, E.outline, 255, 1);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c9_escort_r' : 'boss_c9_escort_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin crimson-and-amber deck guns (`32×32`)
  const guns = ([false, true] as const).map((isRight) => {
    const px = new Px2x(32, 32, includeNormals);
    for (const bx of [9, 19]) {
      px.cylinder(bx, 16, 4.5, 14, 'vertical', STEEL_RAMP, 0.86, 22);
    }
    px.dome(15.5, 13, 11, 10, C9_CRIMSON_RAMP, 0.92, 22);
    px.dome(isRight ? 18 : 13, 11, 4, 4, C9_EMERALD_RAMP, 0.96, 24);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c9_gun_r' : 'boss_c9_gun_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c9_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c9_hulk_split', 240, 172, C9_CRIMSON_RAMP, 909, 'L2_GroundUnits', includeNormals),
    ...wakes,
    bakeGenericScar('boss_c9_hull_scar_1', 86, 144, 1, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c9_hull_scar_2', 86, 144, 2, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c9_hull_scar_3', 86, 144, 3, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    ...escorts,
    ...guns,
    bakeGenericTurretWreck('boss_c9_turret_wreck', 38, 38, 0, C9_CRIMSON_RAMP[4]!, 920, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c9_turret_wreck_1', 38, 38, 1, C9_EMERALD_RAMP[2]!, 921, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c9',
      w: 56,
      h: 56,
      shutterW: 24,
      shutterH: 48,
      frameRamp: AMBER_CORE_RAMP,
      shutterRamp: C9_CRIMSON_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'diamond_cross',
      layer: 'L2_GroundUnits',
      seed: 930,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage 10 Finale Boss: `boss_c10_mega_fortress` — Citadel Juggernaut (360×232)
// Ground-truth: `boss_s10.png`
// Sockets: core(180,152), quad(180,76), fl(56,172), fr(304,172), rl(56,64), rr(304,64)
// ─────────────────────────────────────────────────────────────────────────────

function bakeBossC10MegaFortress(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(360, 232, includeNormals);

  // Towering gunmetal octagonal Citadel Mega-Fortress hull (`360×232` 2×, `boss_s10.png`!)
  const citadel: Pt2[] = [
    [68, 8],
    [291, 8],
    [336, 40],
    [352, 86],
    [352, 188],
    [326, 222],
    [33, 222],
    [7, 188],
    [7, 86],
    [23, 40],
  ];
  hull.shadePoly(citadel, C10_GUNMETAL_RAMP, { baseHeight: 0.76, specPower: 18, camberX: 0.35, camberY: 0.25 });

  // Stepped inner gunmetal bastion tiers & armor bevel ribs
  hull.bevelPlate(36, 22, 288, 186, C10_GUNMETAL_RAMP, 4, 0.82, 20);
  hull.bevelPlate(88, 28, 184, 174, C10_GUNMETAL_RAMP, 3, 0.86, 20);

  // Iconic vertical crimson-slatted radiator cooling banks flanking left & right (`boss_s10.png`!)
  for (const rx of [96, 246]) {
    hull.rect(rx, 36, 18, 146, B.charDeep, 255, 0.35);
    for (let y = 40; y <= 176; y += 5) {
      hull.rect(rx + 2, y, 14, 3, C10_CRIMSON_RAMP[2]!, 255, 0.86);
      hull.rect(rx + 4, y, 6, 2, C10_CRIMSON_RAMP[3]!, 255, 0.92);
    }
    // Thin emerald-steel edge piping next to crimson vents
    hull.rect(rx === 96 ? rx - 4 : rx + 20, 36, 3, 146, C3_EMERALD_RAMP[2]!, 255, 0.78);
  }

  // Upper caution hazard diagonal chevrons flanking the quad-rotor well (`boss_s10.png`)
  for (const hx of [122, 214]) {
    for (let i = 0; i < 16; i += 4) {
      hull.line(hx + i, 30, hx + i + 8, 42, E.hazard, 255, 2);
      hull.line(hx + i + 2, 30, hx + i + 10, 42, E.outline, 255, 2);
    }
  }

  // Lower heavy louvered armored exhaust decks flanking bow (`y = 188..214`, `boss_s10.png`)
  for (const lx of [104, 196]) {
    hull.bevelPlate(lx, 186, 60, 28, STEEL_RAMP, 2, 0.84, 18);
    for (let y = 190; y <= 208; y += 4) {
      hull.rect(lx + 4, y, 52, 2, B.charDeep, 255, 0.35);
    }
  }

  // 4 heavy corner artillery bastion sockets: fl(56,172), fr(304,172), rl(56,64), rr(304,64)
  for (const [sx, sy] of [
    [56, 172],
    [304, 172],
    [56, 64],
    [304, 64],
  ] as const) {
    paintSocketWell(hull, sx, sy, 20, C10_GUNMETAL_RAMP);
  }

  // Upper center circular quad-rotor turret well at (180, 76)
  paintSocketWell(hull, 180, 76, 28, C10_GUNMETAL_RAMP);

  // Lower center blazing orange-framed vertical-ribbed reactor alcove at (180, 152) — 60×56 (`boss_s10.png`!)
  hull.bevelPlate(144, 118, 72, 68, AMBER_CORE_RAMP, 3, 0.9, 22);
  hull.rect(150, 124, 60, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame animated quad-rotor plasma halo (`64×64`, over_hull at `0, -20` right beneath the rotating quad-rotor!)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(64, 64, includeNormals);
    const c = 31.5;
    const rot = frame === 0 ? 0 : Math.PI / 4;
    for (let k = 0; k < 4; k++) {
      const a = rot + (k * Math.PI) / 2;
      const nx = c + Math.cos(a) * 24;
      const ny = c + Math.sin(a) * 24;
      px.dome(nx, ny, 7, 7, C10_QUAD_GLOW_RAMP, 0.92, 24);
    }
    // Glowing inner plasma ring
    for (let y = 8; y < 56; y++) {
      for (let x = 8; x < 56; x++) {
        const d = Math.hypot(x - c, y - c);
        if (d > 19 && d < 24) {
          const hex = frame === 0 ? WEAPON.seeker.bright : WEAPON.seeker.core;
          px.set(x, y, hex, 180, 0.82);
        }
      }
    }
    return px.finalize(`boss_c10_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Iconic 4-nozzle quad-rotor central turret (`58×58`, `boss_s10.png`!)
  const quad = new Px2x(58, 58, includeNormals);
  const qc = 28.5;
  quad.dome(qc, qc, 24, 24, C10_GUNMETAL_RAMP, 0.86, 20);
  quad.dome(qc, qc, 19, 19, [B.charDeep, C10_GUNMETAL_RAMP[0]!, C10_GUNMETAL_RAMP[1]!], 0.45, 10);
  // 4 cardinal armored plasma barrels with blazing lime-yellow tips (`boss_s10.png`)
  quad.cylinder(qc - 5, 4, 10, 50, 'vertical', STEEL_RAMP, 0.9, 24);
  quad.cylinder(4, qc - 5, 50, 10, 'horizontal', STEEL_RAMP, 0.9, 24);
  for (const [nx, ny] of [
    [qc, 6],
    [qc, 51],
    [6, qc],
    [51, qc],
  ] as const) {
    quad.dome(nx, ny, 5.2, 5.2, C10_QUAD_GLOW_RAMP, 0.98, 28, WEAPON.seeker.core);
  }
  // Central amber X-hub (`boss_s10.png`)
  quad.dome(qc, qc, 9.5, 9.5, C4_BRONZE_RAMP, 0.94, 24);
  quad.line(qc - 6, qc - 6, qc + 6, qc + 6, B.charDeep, 255, 2);
  quad.line(qc + 6, qc - 6, qc - 6, qc + 6, B.charDeep, 255, 2);
  quad.outline(E.outline, 1, false);

  // Heavy lower crimson-rotary artillery bastion (`40×40`)
  const bastionF = new Px2x(40, 40, includeNormals);
  for (const bx of [11, 23]) {
    bastionF.cylinder(bx, 18, 5.5, 18, 'vertical', STEEL_RAMP, 0.88, 24);
    bastionF.bevelPlate(bx - 0.5, 32, 6.5, 4, C10_CRIMSON_RAMP, 1, 0.92, 22);
  }
  bastionF.dome(19.5, 16, 14, 13, C10_GUNMETAL_RAMP, 0.9, 22);
  bastionF.dome(19.5, 16, 8.5, 8.5, C10_CRIMSON_RAMP, 0.94, 24);
  bastionF.dome(19.5, 16, 3.5, 3.5, AMBER_CORE_RAMP, 0.98, 26);
  bastionF.outline(E.outline, 1, false);

  // Heavy upper gunmetal-and-crimson twin-cannon artillery sponson (`40×40`)
  const bastionR = new Px2x(40, 40, includeNormals);
  for (const bx of [10, 24]) {
    bastionR.cylinder(bx, 18, 5, 18, 'vertical', STEEL_RAMP, 0.88, 24);
  }
  bastionR.bevelPlate(5, 5, 30, 20, C10_GUNMETAL_RAMP, 3, 0.88, 20);
  bastionR.bevelPlate(9, 8, 22, 12, C10_CRIMSON_RAMP, 2, 0.94, 22);
  bastionR.rect(14, 12, 12, 4, POWER.gold, 255, 0.96);
  bastionR.rivet(7, 7, E.rivet, C10_GUNMETAL_RAMP[0]!);
  bastionR.rivet(31, 7, E.rivet, C10_GUNMETAL_RAMP[0]!);
  bastionR.outline(E.outline, 1, false);

  return [
    hull.finalize('boss_c10_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c10_hulk_split', 308, 188, C10_CRIMSON_RAMP, 1010, 'L2_GroundUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c10_hull_scar_1', 108, 172, 1, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c10_hull_scar_2', 108, 172, 2, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c10_hull_scar_3', 108, 172, 3, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    quad.finalize('boss_c10_quad', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bastionF.finalize('boss_c10_bastion_f', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bastionR.finalize('boss_c10_bastion_r', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericTurretWreck('boss_c10_turret_wreck', 38, 38, 0, C10_CRIMSON_RAMP[3]!, 1020, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c10_turret_wreck_1', 38, 38, 1, AMBER_CORE_RAMP[3]!, 1021, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c10',
      w: 60,
      h: 56,
      shutterW: 26,
      shutterH: 48,
      frameRamp: AMBER_CORE_RAMP,
      shutterRamp: C10_GUNMETAL_RAMP,
      reactorRamp: EMERALD_CORE_RAMP,
      style: 'dual_emerald_orange',
      layer: 'L2_GroundUnits',
      seed: 1030,
      includeNormals,
    }),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-stage & aggregate entry points
// ─────────────────────────────────────────────────────────────────────────────

function collectMap(sprites: readonly BakedSprite2x[]): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}

export function bakeClassicS1MiniBossSprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeHeavyOliveSuperTank(opts?.includeNormals !== false));
}
export function bakeClassicBossC2Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC2Gantry(opts?.includeNormals !== false));
}
export function bakeClassicBossC3Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC3Battleship(opts?.includeNormals !== false));
}
export function bakeClassicBossC4Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC4RailDome(opts?.includeNormals !== false));
}
export function bakeClassicBossC5Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC5HoverTank(opts?.includeNormals !== false));
}
export function bakeClassicBossC6Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC6SuperBomber(opts?.includeNormals !== false));
}
export function bakeClassicBossC7Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC7BomberTrio(opts?.includeNormals !== false));
}
export function bakeClassicBossC8Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC8Carrier(opts?.includeNormals !== false));
}
export function bakeClassicBossC9Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC9HovercraftTrio(opts?.includeNormals !== false));
}
export function bakeClassicBossC10Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC10MegaFortress(opts?.includeNormals !== false));
}

/** Bake Stage 1 Heavy Olive Super-Tank mini-boss + all 9 unique Classic *Fire Shark* bosses (C2–C10). */
export function bakeAllClassicBossSprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const sprites: BakedSprite2x[] = [
    ...bakeHeavyOliveSuperTank(includeNormals),
    ...bakeBossC2Gantry(includeNormals),
    ...bakeBossC3Battleship(includeNormals),
    ...bakeBossC4RailDome(includeNormals),
    ...bakeBossC5HoverTank(includeNormals),
    ...bakeBossC6SuperBomber(includeNormals),
    ...bakeBossC7BomberTrio(includeNormals),
    ...bakeBossC8Carrier(includeNormals),
    ...bakeBossC9HovercraftTrio(includeNormals),
    ...bakeBossC10MegaFortress(includeNormals),
  ];
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) {
    if (opts?.onlyIds && !opts.onlyIds.has(s.id)) continue;
    if (opts?.excludeIds && opts.excludeIds.has(s.id)) continue;
    out.set(s.id, s);
  }
  return out;
}
