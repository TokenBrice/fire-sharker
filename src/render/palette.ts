/**
 * Toaplan Palette Law (CORE_DESIGN.md v1.2 §8.1, IMPLEMENTATION_PLAN_V0.1.md §5.1).
 *
 * Every procedural sprite colour lives here. The contract is testable headlessly
 * (`tests/render/paletteBakery.test.ts`):
 *  - The magenta/violet hue band is RESERVED for `L6_EnemyBullets`; every other layer
 *    must stay out of the forbidden buffer `H 280°–340°` for bullet-like pixels
 *    (`S > 0.55 && V > 0.55`), both raw and after each colour-blind ColorMatrix.
 *  - Terrain obeys `S <= 0.90, V <= 0.90` (v0.8 §4); readability comes from measured
 *    bullet separation (`tests/render/bulletContrast.test.ts`), not a dark world.
 *  - Destructible Ordnance (`L5`) is charcoal steel + ice-white warhead: never magenta,
 *    never amber (so it never reads as P2 Gold or Shark Fire).
 *
 * Pure data + math: no PixiJS, no DOM. Safe for headless Vitest.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Playfield & layer contract
// ─────────────────────────────────────────────────────────────────────────────

import { RENDER_H, RENDER_SCALE, RENDER_TILE_SIZE, RENDER_W } from '@content/display';

export { RENDER_H, RENDER_SCALE, RENDER_TILE_SIZE, RENDER_W };

export const PLAYFIELD_W = 270;
export const PLAYFIELD_H = 360;
export const TILE_SIZE = 30;
export const TILE_COLS = PLAYFIELD_W / TILE_SIZE; // 9
export const TILE_ROWS = PLAYFIELD_H / TILE_SIZE; // 12

/** Strict bottom→top draw order (CORE_DESIGN §8.1). */
export const RENDER_LAYERS = [
  'L0_Terrain',
  'L1_GroundFX',
  'L2_GroundUnits',
  'L3_AirUnits',
  'L4_PlayerFire',
  'L5_ExplosionsPickups',
  'L6_EnemyBullets',
  'L7_PlayerHitboxes',
  'L8_InWorldHUD',
] as const;
export type RenderLayerId = (typeof RENDER_LAYERS)[number];

/** Group-composited player-fire alpha (never per-sprite stacking), multiplied by user `playerFireOpacity`. */
export const PLAYER_FIRE_GROUP_ALPHA = { solo: 1.0, coop2p: 0.85 } as const;
/** User-configurable player-fire opacity multiplier range (50–100%, default 100%). */
export const PLAYER_FIRE_OPACITY_RANGE = { min: 0.5, max: 1.0, default: 1.0 } as const;
/** Max player-VFX playfield coverage: 50% of 270×360 = 48,600 px, measured on opaque core pixels only. */
export const PLAYER_FIRE_MAX_COVERAGE = 0.5;
export const PLAYER_FIRE_MAX_COVERAGE_PX = Math.floor(PLAYFIELD_W * PLAYFIELD_H * PLAYER_FIRE_MAX_COVERAGE);
/** Minimum alpha (0–255) for a pixel to count as part of the opaque weapon core in coverage measurement. */
export const PLAYER_FIRE_CORE_MIN_ALPHA = 224;
/** Napalm scorch decals on L1 never exceed 70% alpha (v0.8 §4). */
export const NAPALM_MAX_ALPHA = 0.7;

// ─────────────────────────────────────────────────────────────────────────────
// Hue bands
// ─────────────────────────────────────────────────────────────────────────────

/** Hue reserved for enemy bullets (degrees). */
export const ENEMY_BULLET_HUE_BAND = { min: 285, max: 335 } as const;
/** Forbidden buffer for bullet-like pixels outside L6 (degrees + S/V floor); wider than the bullet band by 5°. */
export const FORBIDDEN_BULLET_BAND = { hueMin: 280, hueMax: 340, minS: 0.55, minV: 0.55 } as const;
/** "Amber" band used to keep Destructible Ordnance distinct from P2 Gold / flame. */
export const AMBER_BAND = { hueMin: 15, hueMax: 65, minS: 0.3, minV: 0.3 } as const;
/** Terrain colour law (v0.8 §4): a sanity ceiling, no longer a darkening clamp. */
export const TERRAIN_LIMITS = { maxS: 0.9, maxV: 0.9 } as const;

// ─────────────────────────────────────────────────────────────────────────────
// Colour math
// ─────────────────────────────────────────────────────────────────────────────

export interface Hsv {
  /** Hue in degrees `[0, 360)`. */
  readonly h: number;
  /** Saturation `[0, 1]`. */
  readonly s: number;
  /** Value `[0, 1]`. */
  readonly v: number;
}

/** RGB bytes (0–255) → HSV (h in degrees, s/v in 0–1). */
export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hexToRgb(hex: number): readonly [number, number, number] {
  return [(hex >>> 16) & 0xff, (hex >>> 8) & 0xff, hex & 0xff];
}

export function hexToHsv(hex: number): Hsv {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHsv(r, g, b);
}

/** True if the pixel sits in the forbidden magenta/violet buffer reserved for enemy bullets. */
export function isInForbiddenBulletBand(r: number, g: number, b: number): boolean {
  const { h, s, v } = rgbToHsv(r, g, b);
  return (
    h >= FORBIDDEN_BULLET_BAND.hueMin &&
    h <= FORBIDDEN_BULLET_BAND.hueMax &&
    s > FORBIDDEN_BULLET_BAND.minS &&
    v > FORBIDDEN_BULLET_BAND.minV
  );
}

/** True if the pixel is a saturated amber/orange/gold (Ordnance must have none). */
export function isInAmberBand(r: number, g: number, b: number): boolean {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= AMBER_BAND.hueMin && h <= AMBER_BAND.hueMax && s >= AMBER_BAND.minS && v >= AMBER_BAND.minV;
}

/** True if the pixel obeys the terrain colour law. */
export function isTerrainSafe(r: number, g: number, b: number): boolean {
  const { s, v } = rgbToHsv(r, g, b);
  return s <= TERRAIN_LIMITS.maxS + 1e-9 && v <= TERRAIN_LIMITS.maxV + 1e-9;
}

// ─────────────────────────────────────────────────────────────────────────────
// L6 — Enemy bullets (EXCLUSIVE magenta + white core + dark outline)
// ─────────────────────────────────────────────────────────────────────────────

export const ENEMY_BULLET = {
  outline: 0x160520,
  outerGlow: 0xd41ae8,
  body: 0xff38d4,
  core: 0xffffff,
  telegraph: 0xe82cff,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L0 — Sector 1 "Emerald Foothills" earthy military terrain (S ≤ 0.45, V ≤ 0.48)
// ─────────────────────────────────────────────────────────────────────────────

export const TERRAIN_S1 = {
  // olive turf
  grassDeep: 0x222d1b,
  grassDark: 0x2b3a22,
  grassMid: 0x3d4f2e,
  grassLight: 0x51633b,
  grassHi: 0x667649,
  // lush dark forest canopy
  forestFloor: 0x141d13,
  forestDeep: 0x1d2b1b,
  forestMid: 0x283d25,
  forestCanopy: 0x365232,
  forestHi: 0x4b6a41,
  forestTip: 0x5f7a4f,
  // ridges & rock
  rockDark: 0x34342b,
  rock: 0x4a4a3d,
  rockLight: 0x5f5e4e,
  rockHi: 0x76735f,
  // dirt shoulder & mud
  dirtDark: 0x3e3326,
  dirt: 0x564631,
  dirtLight: 0x6c5b43,
  mud: 0x463b2a,
  // coastal highway tarmac
  tarmacDark: 0x25282a,
  tarmac: 0x34383a,
  tarmacLight: 0x43474a,
  tarmacCrack: 0x1c1e1f,
  laneMark: 0x7a7660,
  // creek water
  waterDeep: 0x1b2c31,
  water: 0x23383d,
  waterMid: 0x2c4549,
  waterLight: 0x3d5859,
  waterFoam: 0x687a78,
  // riveted bridge
  girderDark: 0x262924,
  girder: 0x3a3e39,
  deck: 0x4b4f4a,
  deckLight: 0x5a5e58,
  rivet: 0x6e726b,
  rust: 0x574333,
  deckShadow: 0x101614,
  // cloud shadows / wisps (L0 overlay)
  cloudShadow: 0x0d110b,
  cloudWisp: 0xd5dce0,
  cloudWispShade: 0xaab4ba,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L1 — Ground FX (dark craters, dark desaturated napalm scorch, alpha ≤ 0.70)
// ─────────────────────────────────────────────────────────────────────────────

export const GROUND_FX = {
  craterPit: 0x110f0c,
  craterDeep: 0x1b1712,
  craterWall: 0x2a231b,
  craterWallLit: 0x3d3326,
  craterRim: 0x4f4231,
  craterRimLit: 0x655640,
  craterDebris: 0x2e2820,
  scorchCore: 0x161412,
  scorch: 0x221e1b,
  scorchAsh: 0x36302b,
  scorchEmber: 0x4a3a2d,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L2/L3 — Enemies & Boss (military olive drab, riveted steel, tan convoy, red blimp)
// ─────────────────────────────────────────────────────────────────────────────

export const ENEMY = {
  outline: 0x101210,
  oliveDeep: 0x262d18,
  oliveDark: 0x394223,
  olive: 0x515c32,
  oliveLight: 0x6d7a45,
  oliveHi: 0x8c9a5d,
  steelDeep: 0x22272d,
  steelDark: 0x363d45,
  steel: 0x535c66,
  steelLight: 0x7a8591,
  steelHi: 0xa5b0ba,
  rivet: 0xc8d0d6,
  concreteDark: 0x45473d,
  concrete: 0x63655a,
  concreteLight: 0x82847a,
  tanDark: 0x5e4d30,
  tan: 0x8a7550,
  tanLight: 0xae9870,
  tanHi: 0xcbb68c,
  tread: 0x1c1d1a,
  treadLight: 0x3a3b36,
  barrel: 0x2a2e31,
  muzzle: 0x0c0d0e,
  glass: 0x1e3a4c,
  glassHi: 0x5a8fa8,
  hazard: 0xc9a227,
  warnRed: 0xd8321e,
  warnRedDark: 0x7a1a10,
  // Red Carrier Blimp
  blimpRed: 0xc43227,
  blimpRedDark: 0x7f1d16,
  blimpRedDeep: 0x4e110c,
  blimpRedLight: 0xe05a48,
  blimpRedHi: 0xf3907a,
  // Armored Zeppelin (brass + slate)
  brassDeep: 0x4a3814,
  brassDark: 0x6e5520,
  brass: 0xa5843a,
  brassLight: 0xcfae5e,
  brassHi: 0xeed894,
  slateDeep: 0x262c33,
  slateDark: 0x3a434d,
  slate: 0x4f5a66,
  slateLight: 0x6c7885,
  slateHi: 0x909ca8,
} as const;

export const BOSS_S1 = {
  armorDeep: 0x1e2318,
  armorDark: 0x2f3624,
  armor: 0x465034,
  armorLight: 0x5f6b46,
  armorHi: 0x7c895b,
  plateSeam: 0x15180f,
  coreFrame: 0x2b3036,
  shutter: 0x4a535c,
  shutterLight: 0x6f7a85,
  shutterHi: 0x9aa6b1,
  // exposed orange-gold reactor core
  coreDeep: 0x7a3206,
  coreDark: 0xc25e0a,
  core: 0xff9a1f,
  coreLight: 0xffc94a,
  coreHot: 0xfff1b0,
  coreWhite: 0xffffff,
  // charred wreck
  charDeep: 0x121110,
  char: 0x1f1c19,
  charLight: 0x34302b,
  emberDim: 0x5c3a22,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Destructible Ordnance (charcoal steel + flashing ice-white/silver warhead)
// ─────────────────────────────────────────────────────────────────────────────

export const ORDNANCE = {
  outline: 0x14181d,
  steelDeep: 0x2a3038,
  steelDark: 0x3e4752,
  steel: 0x616e7d,
  steelLight: 0x8693a1,
  warhead: 0xdce8f5,
  warheadFlash: 0xffffff,
  warheadShade: 0xa9b8c8,
  exhaust: 0xbfd4e8,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L3 — Players (P1 Crimson, P2 Gold/Amber)
// ─────────────────────────────────────────────────────────────────────────────

export interface PilotRamp {
  readonly outline: number;
  readonly deep: number;
  readonly dark: number;
  readonly main: number;
  readonly light: number;
  readonly hi: number;
  readonly stripe: number;
}

export const PLAYER: { readonly p1: PilotRamp; readonly p2: PilotRamp } = {
  p1: {
    outline: 0x1c0605,
    deep: 0x5e0f0e,
    dark: 0x931c1b,
    main: 0xd92b2b,
    light: 0xf2584a,
    hi: 0xff9c84,
    stripe: 0xf4ead2,
  },
  p2: {
    outline: 0x1e1203,
    deep: 0x5c3406,
    dark: 0x9c5e0e,
    main: 0xe89b1c,
    light: 0xf8c04a,
    hi: 0xffe596,
    stripe: 0x2a2f3a,
  },
};

export const AIRFRAME = {
  cowl: 0x4c5560,
  cowlLight: 0x7f8a96,
  cowlHi: 0xb9c3cc,
  canopy: 0x1d3a52,
  canopyHi: 0x6fb0d0,
  glint: 0xffffff,
  prop: 0xc7cdd2,
  strut: 0x2e3338,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L4 — Five-Weapon Arsenal Palette (v0.5, 5-Path CVD & High-Contrast Audited)
// ─────────────────────────────────────────────────────────────────────────────

export const WEAPON = {
  /** Cyan Storm Fan; `deep` is the heavy-tier chevron outline. */
  spread: { deep: 0x0b5a73, dark: 0x15a6cc, bright: 0x6ef2ff, core: 0xe4fdff },
  /**
   * Shark Plasma Torch (v0.8 D10): White-hot gold/orange ramp (crimson → orange → yellow → white core,
   * 5-path CVD & High-Contrast audited; `deep` stays `0x520b05` V <= 0.27 under HIGH_CONTRAST_MATRIX).
   * `cobalt` / `cobaltHi` aliases are retained for the `bakery/weaponPlanes.ts` afterburners (`fx_afterburner_0..2`).
   */
  flame: {
    deep: 0x520b05,
    outer: 0xc4280c,
    mid: 0xf25c19,
    bright: 0xff9a1f,
    core: 0xffe066,
    hot: 0xffffff,
    crest: 0xfff4c8,
    ring: 0xff8c1c,
    cobalt: 0x3088ff,
    cobaltHi: 0x6cb8ff,
  },
  /**
   * Backdraft Hammer sear: blazing solar-gold rim (`0xffd652`, `0xfff2a6`)
   * framing the white-hot crimson-orange plasma core.
   */
  backdraft: {
    rim: 0xffd652,
    rimDark: 0xc96c0e,
    outer: 0xc4280c,
    mid: 0xf25c19,
    core: 0xfff2a6,
    white: 0xffffff,
  },
  /**
   * Emerald Prism Beam: crisp dark forest-emerald 1 px `edge` rim so the column pops over
   * Sector 1 olive grass, then `dark → mid → core → hot` toward the `#E8FFF0` centre.
   */
  beam: { edge: 0x0a5a2a, dark: 0x12a850, mid: 0x24eb74, core: 0xb8ffd4, hot: 0xe8fff0 },
  /**
   * Volt-Seeker Swarm (v0.4/v0.5/w11): 5-path CVD-verified saturated Volt-Lime ramp (H ~78°, S = 1.00 on body,
   * measured ΔE2000 ≥ 25 on bright snow & sand, ≥ 33 on grass, ≥ 78 on sea/city, ≥ 95 vs magenta bullets).
   */
  seeker: {
    deep: 0x223604,
    dark: 0x529206,
    bright: 0xa8f000,
    core: 0xd2ff38,
    hot: 0xeeff96,
  },
  /**
   * 1989 Toaplan Fire Shark Flamer (v0.5, replaces the retired rail cannon): Scarlet-Crimson-Orange-Gold ramp.
   * CRITICAL High-Contrast safety: `crust` MUST stay `0x520b05` (V <= 0.27 < 0.30 under `HIGH_CONTRAST_MATRIX`).
   */
  flamer: {
    crust: 0x520b05,
    deep: 0x9e240e,
    outer: 0xc4280c,
    mid: 0xee4c16,
    core: 0xff8c1c,
    hot: 0xffd652,
    white: 0xfff6d4,
    ring: 0xf25c19,
  },
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// v0.4 — Arcade Banners, Boss Hazards & Aegis In-World Tokens (5-Path CVD-Safe)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Audited v0.4 presentation & hazard tokens (zero forbidden magenta/violet in-world;
 * Aegis in-world VFX stays strictly Electric Cobalt H <= 225°).
 */
export const V04_PRESENTATION = {
  // Arcade WARNING! & Caution banners (vermilion H ~6.5°, amber H ~45.6°)
  bannerBg: 0x140d0a,
  bannerBorder: 0x2a1a12,
  warningVermilion: 0xd8321e,
  warningVermilionDark: 0x8a1e12,
  warningAmber: 0xf0be26,
  warningText: 0xfff4d6,
  cautionAmber: 0xf0be26,
  cautionDark: 0x1c1710,
  sectorCyan: 0x6ef2ff,
  sectorGold: 0xffd24a,
  phaseAmber: 0xff9a1f,
  clearGold: 0xffd24a,
  clearCream: 0xfff4c8,
  pomGold: 0xffd75a,
  pomLime: 0xb8f024,
  // Boss hazards (S1 Mortar, S3 Slag Lane, S4 Energy Tether, S5 Cryo & Frost Crosswind)
  mortarRing: 0xe87a1e,
  mortarCore: 0xffc94a,
  mortarFill: 0xd9481a,
  slagWarning: 0xf0be26,
  slagGlow: 0xff7a1a,
  slagHot: 0xffd24a,
  cryoRing: 0x52c8e8,
  cryoFill: 0x2b8fb0,
  cryoFrost: 0xc8f4ff,
  tetherOuter: 0x3b88f5,
  tetherCore: 0xe8f4ff,
  windStreak: 0xb8dce8,
  // Aegis in-world Electric Cobalt (H ~215° <= 225°; violet strictly UI-chrome only!)
  aegisCobalt: 0x3b88f5,
  aegisCobaltHi: 0x82bfff,
  // S6 Victory Barrel-Roll golden contrails & Mach shock-ring
  victoryGold: 0xffd75a,
  victoryGoldHot: 0xfff4c8,
  machRing: 0xc8f4ff,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L3/L5 — Power escalation (wingtip pips, shockwave rings, callouts)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Powerup / level-up payoff colours. Gold + emerald only (never magenta, never violet):
 * audited raw and after every colour-blind matrix by `paletteBakery.test.ts`.
 */
export const POWER = {
  /** Lv 2–3 wingtip energy pips (L3): ice-mint core + white glint. */
  pip: 0x9dfbe0,
  pipHi: 0xffffff,
  /** Lv 4 "bright gold wings". */
  gold: 0xffc933,
  goldHi: 0xfff1a8,
  goldDeep: 0xb7790f,
  /** Level-up shockwave partner ring. */
  emerald: 0x2fe08a,
  emeraldHi: 0xb8ffd4,
  /** Callouts (L5, outlined): amber `POWER +1!`, gold `LEVEL UP!`, white-gold `MAX POWER!`, grey `LV 1`. */
  calloutPower: 0xffb53a,
  calloutLevel: 0xffe066,
  calloutMax: 0xfff4c8,
  calloutDown: 0x9aa3ab,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Explosions & Pickups
// ─────────────────────────────────────────────────────────────────────────────

export const FX = {
  flashWhite: 0xffffff,
  flashCream: 0xfff3c0,
  fireYellow: 0xffd24a,
  fireOrange: 0xff8a1e,
  fireRed: 0xd9481a,
  fireDeep: 0x8a2e14,
  smoke: 0x4c4642,
  smokeDark: 0x2e2a28,
  smokeLight: 0x6b6460,
  spark: 0xffe9a0,
  ring: 0xfff8e0,
  ringWarm: 0xffc05a,
} as const;

export const PICKUP = {
  outline: 0x0b0e14,
  badgeDeep: 0x10255c,
  badge: 0x1d48a8,
  badgeLight: 0x3a74d8,
  rimGold: 0xf2c23a,
  rimGoldDark: 0x9c6c12,
  letter: 0xffffff,
  medalDeep: 0x7a4e08,
  medalDark: 0xb87a10,
  medal: 0xe8b021,
  medalLight: 0xffd75a,
  medalHi: 0xfff4c0,
  bolt: 0xc4271c,
  bombBadge: 0x2c5a2a,
  bombBadgeLight: 0x4c8a40,
  bombBody: 0x1a1d1f,
  bombHi: 0x7f8a92,
  fuse: 0xff5a1e,
  scrapDark: 0x4a535c,
  schematic: 0x1f5f9e,
  schematicDark: 0x123a66,
  schematicLine: 0xcfe8ff,
  fragment: 0x2b8fb0,
  fragmentLight: 0x7fd4ec,
  beaconRing: 0x2fe08a,
  beaconRingDark: 0x15804c,
  beaconCore: 0xffffff,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// L7/L8 — Hitboxes & in-world HUD
// ─────────────────────────────────────────────────────────────────────────────

export const HUD = {
  hitboxCore: 0xffffff,
  hitboxP1Rim: 0x3c0807,
  hitboxP2Rim: 0x3d2604,
  graze: 0xc8f4ff,
  shatter: 0xbfe6ff,
  shatterCore: 0xffffff,
  pipAlive: 0xffb02e,
  pipAliveHi: 0xfff0b0,
  pipDead: 0x4a4f55,
  pipDeadX: 0x23272b,
  pipOutline: 0x0c0d0f,
} as const;

/**
 * Fire Sharker v0.3 living-world & industrial set-piece palette tokens (Approach E).
 * Audited against the Palette Law raw and across all 4 accessibility matrices:
 *  - Concrete apron & rail steel respect terrain value ceilings (`S <= 0.45, V <= 0.48`).
 *  - Geyser foam is muted cyan-grey (never pure white, so it never reads as bullet cores).
 *  - Brass casings are dark tarnished brass (never bright gold, so they never read as medals).
 */
export const V03_LIVING = {
  // Fortress concrete apron (L0c, S <= 0.45, V <= 0.48)
  concreteDark: 0x2e3233,
  concreteMid: 0x414647,
  concreteLight: 0x555b5c,
  concreteHi: 0x676d6e,
  concreteSeam: 0x212426,
  hazardYellow: 0x766742,
  // Dual-track rail corridor & bridge steel (L0c/L0d, S <= 0.45, V <= 0.48)
  ballastDark: 0x2a2724,
  ballastMid: 0x3d3833,
  sleeperDark: 0x30261e,
  railSteel: 0x61696e,
  railHi: 0x71787a,
  bridgeDark: 0x242829,
  bridgeMid: 0x393f40,
  bridgeLight: 0x505859,
  bridgeHi: 0x697273,
  // Charred husks, tread ruts & dark smoke (L1/L5)
  huskDark: 0x161819,
  huskMid: 0x26292b,
  huskRim: 0x3d4042,
  huskEmber: 0x6e3a1e,
  rutDark: 0x1c2115,
  rutEdge: 0x2c3321,
  smokeDeep: 0x181c1f,
  smokeMid: 0x2b3136,
  smokeSoft: 0x424a50,
  // Muted cyan-grey water geysers & ripples (never pure white)
  geyserBase: 0x3b5861,
  geyserMid: 0x5d7e85,
  geyserFoam: 0x8ea8ab,
  // Muted amber-copper slag splashes for Sector 3 foundry troughs (never pure white)
  slagBase: 0x573b2b,
  slagMid: 0x7d573c,
  slagFoam: 0xa67c56,
  // Dark tarnished brass casings (never medal-bright gold)
  casingDark: 0x4d3c1e,
  casingMid: 0x785f30,
  casingGlint: 0x997d42,
  // Electrical arcs & pressurized steam (L5/L2)
  arcOuter: 0x2bb8d6,
  arcCore: 0xc2f2fa,
  steamShadow: 0x6d7980,
  steamMid: 0x96a3aa,
  steamLight: 0xbac5ca,
  // Wingtip contrails (L3a, muted cool silver)
  contrail: 0xc8d2d6,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// Colour-blind ColorMatrix filters (PixiJS 4×5 row-major, offsets in column 5)
// ─────────────────────────────────────────────────────────────────────────────

/** PixiJS `ColorMatrix` layout: 4 rows (R, G, B, A) × 5 columns (r, g, b, a, offset). */
export type ColorMatrix = readonly [
  number, number, number, number, number,
  number, number, number, number, number,
  number, number, number, number, number,
  number, number, number, number, number,
];

export type ColorBlindMode = 'deuteranopia' | 'protanopia' | 'tritanopia';
type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** Machado, Oliveira & Fernandes (2009) dichromat simulation, severity 1.0 (linear RGB approx.). */
export const CVD_SIMULATION: Readonly<Record<ColorBlindMode, Mat3>> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.953881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

/**
 * Daltonisation error redistribution, hand-tuned for the Palette Law.
 *
 * The only linear moves that can drag a non-bullet colour into H 280–340 are "add blue
 * to a red" (crimson/flame → violet) and "add red to a blue" (pickup badge/glass →
 * violet). These shifts never do either: lost red/green information is re-injected along
 * the teal↔amber axis (blue += green error only), and tritan blue/yellow error moves into
 * green (blue → cyan), never into red. `paletteBakery.test.ts` enforces 0 forbidden-band
 * pixels on every non-bullet sprite after each matrix (measured margin ≥ 17° of hue).
 */
const CVD_ERROR_SHIFT: Readonly<Record<ColorBlindMode, Mat3>> = {
  protanopia: [0, 0, 0, 0.55, 1, 0, 0, 0.7, 0],
  deuteranopia: [0, 0, 0, 0.55, 1, 0, 0, 0.7, 0],
  tritanopia: [0, 0, 0, 0, 0.6, 0.5, 0, 0, 0],
};

function mul3(a: Mat3, b: Mat3): Mat3 {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) sum += (a[r * 3 + k] ?? 0) * (b[k * 3 + c] ?? 0);
      out.push(sum);
    }
  }
  return out as unknown as Mat3;
}

/** M = I + Shift · (I − Sim): keep what the viewer sees, re-inject what they lose. */
function daltonize(mode: ColorBlindMode): ColorMatrix {
  const sim = CVD_SIMULATION[mode];
  const identity: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const err = identity.map((v, i) => v - (sim[i] ?? 0)) as unknown as Mat3;
  const shifted = mul3(CVD_ERROR_SHIFT[mode], err);
  const m = identity.map((v, i) => Math.round((v + (shifted[i] ?? 0)) * 1e6) / 1e6);
  const [a, b, c, d, e, f, g, h, i] = m as unknown as Mat3;
  return [a, b, c, 0, 0, d, e, f, 0, 0, g, h, i, 0, 0, 0, 0, 0, 1, 0];
}

export const COLOR_BLIND_MATRICES: Readonly<Record<ColorBlindMode, ColorMatrix>> = {
  deuteranopia: daltonize('deuteranopia'),
  protanopia: daltonize('protanopia'),
  tritanopia: daltonize('tritanopia'),
};

export const COLOR_BLIND_MODES: readonly ColorBlindMode[] = ['deuteranopia', 'protanopia', 'tritanopia'];

/** Apply a 4×5 ColorMatrix to straight RGBA bytes (offset column is normalized 0–1, like PixiJS). */
export function applyColorMatrix(
  m: ColorMatrix,
  r: number,
  g: number,
  b: number,
  a = 255,
): readonly [number, number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const an = a / 255;
  const ch = (row: number): number => {
    const o = row * 5;
    const v = m[o]! * rn + m[o + 1]! * gn + m[o + 2]! * bn + m[o + 3]! * an + m[o + 4]!;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  };
  return [ch(0), ch(1), ch(2), ch(3)];
}
