import type { DebrisKind } from '../livingWorld';
import type { SpriteId } from '../sprites/proceduralBakery';
import {
  V8_CRATER_IDS,
  V8_DEBRIS_CAP_IDS,
  V8_DEBRIS_GIRDER_IDS,
  V8_DEBRIS_PLATE_IDS,
  V8_DEBRIS_SHARD_IDS,
  V8_EXP_LG_IDS,
  V8_EXP_MD_IDS,
  V8_EXP_SM_IDS,
  V8_WATER_SLICK_IDS,
} from '../sprites/bakery/v8fx/ids';

export type ExplosionStage = 'small' | 'medium' | 'large';

/** Enemies whose sprite turns to face its velocity (shared with `pipeline/unitRenderer.ts` so death silhouette flashes match). */
export const ROTATING_ENEMIES: ReadonlySet<string> = new Set<string>([
  'enemy_cinder_kamikaze',
  'enemy_light_tank',
  'enemy_heavy_tank',
  'enemy_supply_convoy_truck',
  'enemy_scout_fighter',
  'enemy_flank_interceptor',
  // Sector 2–6 mobile & air craft
  'enemy_gunboat',
  'enemy_torpedo_bomber',
  'enemy_carrier_ace',
  'enemy_heavy_crawler',
  'enemy_foundry_interceptor',
  'enemy_desert_convoy',
  'enemy_dune_skimmer',
  'enemy_mirage_ace',
  'enemy_cryo_interceptor',
  'enemy_aegis_ace',
]);

export interface ExplosionFx {
  active: boolean;
  x: number;
  y: number;
  stage: ExplosionStage;
  /** Render scale (1 or 2 for explosions; tier-scaled `0.68 + 0.08 * tier` for L5 impact coronas). */
  scale: number;
  delayTicks: number;
  ageTicks: number;
  ticksPerFrame: number;
  frames: readonly SpriteId[];
  /** Ground-origin explosions scroll with the terrain, locked to their crater decal. */
  groundAnchored: boolean;
  /** Terrain scroll (px) at spawn; only meaningful when `groundAnchored`. */
  scrollAtSpawnPx: number;
}

export interface SparkFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: number;
  size: 1 | 2;
  ageTicks: number;
}

export interface DecalFx {
  active: boolean;
  spriteId: SpriteId;
  x: number;
  y: number;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
  /** Remaining burning-fire duration on fresh v0.8 craters/slicks (`0` = no active fire). */
  burnTicks: number;
  /** True for persistent water-kill oil slicks + floating debris (no ground crater fire smoke). */
  isWater: boolean;
}

/** 10-tick sprite-based ground/heavy-kill shockwave ring (`v8_fx_shockwave_0..4`, 2 ticks/frame). */
export interface ShockwaveFx {
  active: boolean;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

/** 1–2 tick white death-silhouette flash rendered before medium/large explosions. */
export interface DeathFlashFx {
  active: boolean;
  enemyId: string;
  x: number;
  y: number;
  rotation: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
}

export interface V8KillChainBlast {
  readonly stage: ExplosionStage;
  readonly dx: number;
  readonly dy: number;
  readonly delay: number;
}

export interface V8KillProfile {
  readonly mainStage: ExplosionStage;
  readonly deathFlashTicks: number;
  readonly chainBlasts: readonly V8KillChainBlast[];
  readonly extraTrauma: number;
  readonly debrisCount: number;
  readonly shockwave: boolean;
  readonly structureEruption: boolean;
}

const V8_KILL_PROFILES: Readonly<Partial<Record<string, V8KillProfile>>> = {
  // Medium ground/sea units (30–46 px bounds): 2-tick white death flash + medium 44 px blast + secondary puff
  enemy_light_tank: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [{ stage: 'small', dx: 6, dy: -4, delay: 5 }],
    extraTrauma: 0.04,
    debrisCount: 3,
    shockwave: false,
    structureEruption: false,
  },
  enemy_heavy_tank: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -8, dy: 6, delay: 5 },
      { stage: 'small', dx: 9, dy: -8, delay: 9 },
    ],
    extraTrauma: 0.12,
    debrisCount: 5,
    shockwave: true,
    structureEruption: false,
  },
  enemy_aa_turret: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [{ stage: 'small', dx: -6, dy: 5, delay: 5 }],
    extraTrauma: 0.05,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  enemy_rocket_battery: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'small', dx: -7, dy: -5, delay: 4 },
      { stage: 'small', dx: 7, dy: 6, delay: 8 },
    ],
    extraTrauma: 0.08,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  enemy_desert_convoy: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [{ stage: 'small', dx: 0, dy: -10, delay: 5 }],
    extraTrauma: 0.05,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  enemy_gunboat: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'small', dx: -5, dy: -10, delay: 5 },
      { stage: 'small', dx: 5, dy: 10, delay: 9 },
    ],
    extraTrauma: 0.08,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  // Destructible structures: dramatic multi-stage eruptions + shockwave + fiery debris!
  enemy_fuel_depot: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -11, dy: -8, delay: 4 },
      { stage: 'medium', dx: 11, dy: 9, delay: 8 },
      { stage: 'small', dx: 8, dy: -10, delay: 12 },
    ],
    extraTrauma: 0.16,
    debrisCount: 7,
    shockwave: true,
    structureEruption: true,
  },
  enemy_desert_shutter_bunker: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -9, dy: 7, delay: 5 },
      { stage: 'medium', dx: 10, dy: -6, delay: 10 },
    ],
    extraTrauma: 0.14,
    debrisCount: 6,
    shockwave: true,
    structureEruption: true,
  },
  enemy_destructible_hangar: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -16, dy: -6, delay: 4 },
      { stage: 'medium', dx: 16, dy: 6, delay: 8 },
      { stage: 'small', dx: 0, dy: -12, delay: 12 },
    ],
    extraTrauma: 0.18,
    debrisCount: 7,
    shockwave: true,
    structureEruption: true,
  },
  // Large air & ground command units (48–66 px bounds): 72 px main + 2–3 staggered chain blasts
  enemy_red_blimp: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -8, dy: -14, delay: 5 },
      { stage: 'medium', dx: 8, dy: 14, delay: 9 },
    ],
    extraTrauma: 0.10,
    debrisCount: 5,
    shockwave: true,
    structureEruption: false,
  },
  enemy_heavy_gunship: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -15, dy: 4, delay: 4 },
      { stage: 'medium', dx: 15, dy: -4, delay: 8 },
      { stage: 'small', dx: 0, dy: -14, delay: 12 },
    ],
    extraTrauma: 0.18,
    debrisCount: 6,
    shockwave: true,
    structureEruption: false,
  },
  enemy_heavy_landship: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -12, dy: -16, delay: 4 },
      { stage: 'medium', dx: 12, dy: 14, delay: 8 },
      { stage: 'medium', dx: 0, dy: -2, delay: 13 },
    ],
    extraTrauma: 0.20,
    debrisCount: 7,
    shockwave: true,
    structureEruption: false,
  },
  // Huge units (96–144 px bounds): 72 px main + 4 staggered blasts walking across the full wingspan/hull!
  enemy_super_bomber: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'large', dx: -26, dy: 4, delay: 4 },
      { stage: 'large', dx: 26, dy: -4, delay: 8 },
      { stage: 'medium', dx: -12, dy: -18, delay: 12 },
      { stage: 'medium', dx: 14, dy: 16, delay: 16 },
    ],
    extraTrauma: 0.24,
    debrisCount: 8,
    shockwave: true,
    structureEruption: false,
  },
  enemy_destroyer: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -4, dy: -28, delay: 4 },
      { stage: 'medium', dx: 5, dy: 26, delay: 8 },
      { stage: 'medium', dx: -6, dy: 8, delay: 12 },
      { stage: 'small', dx: 6, dy: -14, delay: 15 },
    ],
    extraTrauma: 0.20,
    debrisCount: 7,
    shockwave: true,
    structureEruption: false,
  },
  enemy_retrofit_zeppelin: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'large', dx: 0, dy: -28, delay: 4 },
      { stage: 'large', dx: 0, dy: 28, delay: 8 },
      { stage: 'medium', dx: -14, dy: 0, delay: 12 },
      { stage: 'medium', dx: 14, dy: 4, delay: 16 },
    ],
    extraTrauma: 0.22,
    debrisCount: 8,
    shockwave: true,
    structureEruption: false,
  },
  enemy_heavy_cruiser: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'large', dx: 0, dy: -42, delay: 4 },
      { stage: 'large', dx: 0, dy: 40, delay: 8 },
      { stage: 'medium', dx: -12, dy: -14, delay: 12 },
      { stage: 'medium', dx: 12, dy: 16, delay: 16 },
    ],
    extraTrauma: 0.26,
    debrisCount: 8,
    shockwave: true,
    structureEruption: false,
  },
};

/** Resolve v0.8 bounds-matched kill profile for an enemy id (pure helper; falls back cleanly by event size). */
export function resolveV8KillProfile(enemyId: string | undefined, fallbackStage: ExplosionStage): V8KillProfile {
  if (enemyId !== undefined) {
    const p = V8_KILL_PROFILES[enemyId];
    if (p) return p;
  }
  if (fallbackStage === 'large') {
    return {
      mainStage: 'large',
      deathFlashTicks: 2,
      chainBlasts: [
        { stage: 'medium', dx: -12, dy: -8, delay: 5 },
        { stage: 'medium', dx: 12, dy: 8, delay: 9 },
      ],
      extraTrauma: 0.14,
      debrisCount: 5,
      shockwave: true,
      structureEruption: false,
    };
  }
  if (fallbackStage === 'medium') {
    return {
      mainStage: 'medium',
      deathFlashTicks: 2,
      chainBlasts: [{ stage: 'small', dx: 6, dy: -5, delay: 5 }],
      extraTrauma: 0.05,
      debrisCount: 3,
      shockwave: false,
      structureEruption: false,
    };
  }
  return {
    mainStage: 'small',
    deathFlashTicks: 0,
    chainBlasts: [],
    extraTrauma: 0,
    debrisCount: 0,
    shockwave: false,
    structureEruption: false,
  };
}

/** Duration of v0.8 heavy-kill ground shockwave sprite (5 frames × 2 ticks = 10 ticks). */
export const V8_SHOCKWAVE_TICKS = 10;
/** Default v0.8 burning duration (ticks) on fresh ground craters & wrecks (3–4.5 s @ 60 Hz). */
export const V8_WRECK_BURN_TICKS = 270;

/**
 * Pick one of the 4 opaque v0.8 crater sizes (`12, 20, 28, 40` px) by explosion stage & husk presence; an odd
 * `variant` selects that size's W3C `_b` PixelLab variant.
 */
export function resolveV8CraterId(stage: ExplosionStage, hasHusk: boolean, roll = 0.5, variant = 0): SpriteId {
  const size = stage === 'large' ? 3 : stage === 'medium' ? (hasHusk || roll >= 0.45 ? 2 : 1) : hasHusk || roll >= 0.5 ? 1 : 0;
  return V8_CRATER_IDS[(variant & 1) === 1 ? size + 4 : size]!; // 12 / 20 / 28 / 40 px
}

/** True for the 28 / 40 px craters (either variant) that puff larger smoke. */
export function isV8LargeCraterId(id: SpriteId): boolean {
  return id === 'v8_crater_40' || id === 'v8_crater_28' || id === 'v8_crater_40_b' || id === 'v8_crater_28_b';
}

/** Pick persistent v0.8 water aftermath oil slick + floating debris size by explosion stage. */
export function resolveV8WaterSlickId(stage: ExplosionStage): SpriteId {
  if (stage === 'large') return V8_WATER_SLICK_IDS[2]; // 40 px
  if (stage === 'medium') return V8_WATER_SLICK_IDS[1]; // 28 px
  return V8_WATER_SLICK_IDS[0]; // 20 px
}

/**
 * Pure damage-state classifier from sim HP snapshot:
 *  - `0`: healthy (`>= 50%` HP or full/dead)
 *  - `1`: damaged (`< 50%` HP -> smoke trail)
 *  - `2`: critical (`< 25%` HP -> dense smoke + small flames)
 */
export function enemyDamageTier(hpSub: number, maxHpSub: number): 0 | 1 | 2 {
  if (maxHpSub <= 0 || hpSub <= 0 || hpSub >= maxHpSub) return 0;
  const ratio = hpSub / maxHpSub;
  if (ratio < 0.25) return 2;
  if (ratio < 0.5) return 1;
  return 0;
}

/** Resolve one of 4 tumbling frames across the 4 v0.8 debris shard types (`plate`, `girder`, `shard`, `cap`). */
export function v8DebrisSpriteId(kind: DebrisKind, ageTicks: number, slotSeed = 0): SpriteId {
  const f = (((ageTicks >> 2) + slotSeed) & 3) as 0 | 1 | 2 | 3;
  switch (kind) {
    case 'girder':
      return V8_DEBRIS_GIRDER_IDS[f];
    case 'hull_shard':
      return V8_DEBRIS_SHARD_IDS[f];
    case 'turret_cap':
      return V8_DEBRIS_CAP_IDS[f];
    case 'armor_plate':
    default:
      return V8_DEBRIS_PLATE_IDS[f];
  }
}

/**
 * Compute burning-fire anchor offsets inside ANY wreck sprite's logical dimensions
 * (works automatically for legacy husks AND every unit-pack wreck sprite).
 */
export function v8WreckFireOffsets(logicalW: number, logicalH: number): readonly (readonly [number, number])[] {
  const span = Math.max(logicalW, logicalH);
  if (span >= 30) {
    const ox = Math.max(4, Math.round(logicalW * 0.18));
    const oy = Math.max(2, Math.round(logicalH * 0.14));
    return [
      [-ox, -oy],
      [ox, oy],
    ];
  }
  return [[0, -Math.max(1, Math.round(logicalH * 0.08))]];
}
/** Kill burst spark multiplier per weapon tier (Lv 1..6); `reducedFlash` clamps `<= 1.15`. */
export const KILL_SPARK_SCALE_BY_TIER: readonly [number, number, number, number, number, number] = [
  1.0, 1.1, 1.25, 1.45, 1.65, 1.85,
];

/** Resolve explosion frame sheet, scale, and cadence for v0.8 native 1× sheets (`24/44/72`, never 2×-upscaled). */
export function resolveExplosionSpec(
  stage: ExplosionStage,
): { readonly frames: readonly SpriteId[]; readonly scale: number; readonly ticksPerFrame: number } {
  if (stage === 'small') return { frames: V8_EXP_SM_IDS, scale: 1, ticksPerFrame: 2 };
  if (stage === 'medium') return { frames: V8_EXP_MD_IDS, scale: 1, ticksPerFrame: 2.4 };
  return { frames: V8_EXP_LG_IDS, scale: 1, ticksPerFrame: 3 };
}
