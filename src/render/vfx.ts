/**
 * Cosmetic VFX state (ARCHITECTURE §3 "renderer.vfxRng", CORE_DESIGN §8.1).
 *
 * Everything here lives strictly OUTSIDE `WorldState` and is driven by its own isolated
 * `vfxRng` stream (`createRng(runSeed, VFX_RNG_SALT)`), so sparks, shake and explosion
 * jitter can never perturb the deterministic sim or a replay hash. The sim is only ever
 * READ (events ring + optional read-only world lookups).
 *
 * Zero PixiJS objects are constructed here: safe for headless Vitest.
 */
import {
  FX_SCALE,
  RESCUE_BEACON_FULL_TICKS,
  SHATTER_PULSE_R_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
} from '@sim/constants';
import { VFX_RNG_SALT, createRng, nextU32, type RngState } from '@sim/math/rng';
import type { SimEvent, SimEventRing, SimEventSize } from '@sim/state/events';
import { enemyIntangible } from '@sim/state/poolQueries';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PilotStatus, WorldState } from '@sim/state/world';
import { ArcadeBannerSystem, BOSS_WARNING_TICKS } from './arcadeBanners';
import { locateArmorBreak } from './combatReadability';
import { isCompactDroneShot, isOrbiter, isPlantedAnchor } from './overhaulVisuals';
import { getBombFlashMaxAlpha, getShakeMultiplier, type ScreenShakeMode } from './filters';
import { VictoryDanceController } from './victoryDance';
import { FX, PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from './palette';
import {
  ENEMY_MUZZLE_MAX_TICKS,
  HUSK_SMOKE_MAX_ALPHA,
  LivingWorldSystem,
  type CasingFx,
  type DebrisFx,
  type DebrisKind,
  type EnemyMuzzleFlashFx,
  type LivingWorldVfxSink,
  type SmokePuffFx,
  type SteamArcFx,
  type SteamArcKind,
  type WaterFx,
  type WaterFxKind,
} from './livingWorld';
import type { SpriteId } from './sprites/proceduralBakery';
import {
  V8_CRATER_IDS,
  V8_EXP_SM_IDS,
  V8_FLAMER_CROWN_LO_IDS,
  V8_HIT_FLASH_IDS,
  V8_CHAKRAM_CATCH_IDS,
  V8_CHAKRAM_SAW_IDS,
} from './sprites/bakery/v8fx/ids';
import type { TerrainSurfaceSampler } from './terrain/types';
import { isNonSolidSurface } from './terrain/types';
import { V8_BEAM_HIT_FRAMES, V8_SEEKER_HIT_FRAMES } from './v8BeamSeeker';
import { X2_V8_SPREAD_BURST_FRAMES, x2V8TorchScorchId } from './v8OverhaulFx';
import { RUNTIME_COLORS } from './vfx/runtimeColors';
import {
  type Tier,
  tierOf,
  type CalloutLayer,
  type CalloutFx,
  placeScoreCallout,
  type MuzzleKind,
  type MuzzleFx,
  MUZZLE_TICKS,
  dashTrailNozzles,
  type ArcBoltFx,
  MAX_ARC_BOLTS_PER_PILOT,
  ARC_BOLT_TTL_TICKS,
} from './vfx/playerFireSampler';
import {
  type ExplosionStage,
  type DecalFx,
  type ShockwaveFx,
  type DeathFlashFx,
  type ExplosionFx,
  type SparkFx,
  ROTATING_ENEMIES,
  resolveV8KillProfile,
  V8_SHOCKWAVE_TICKS,
  resolveV8CraterId,
  isV8LargeCraterId,
  resolveV8WaterSlickId,
  enemyDamageTier,
  KILL_SPARK_SCALE_BY_TIER,
  resolveExplosionSpec,
} from './vfx/killProfiles';

export * from './vfx/runtimeColors';
export * from './vfx/coverageMeasurer';
export * from './vfx/killProfiles';
export {
  type PlayerShotRenderSample,
  type ScreenRect,
  type MutableScreenRect,
  BEAM_WING_MAX_RADIUS_FX,
  BEAM_LV4_CORE_MIN_RADIUS_FX,
  type PilotRenderHint,
  playerShotSpriteId,
  V8_FLAMER_NOSE_CLEAR_EXTRA_PX,
  type CalloutLayer,
  type CalloutFx,
  placeScoreCallout,
  FLAMER_FLANK_ALPHA,
  FLAMER_FLANK_SPRITE_WIDTH_PX,
  flamerFlankWidthScale,
  type V8PlaneDrawnCheck,
  samplePlayerShots,
  appendV8FlamerRibbonStitches,
  type MuzzleKind,
  type MuzzleFx,
  MUZZLE_TICKS,
  MUZZLE_NOSE_DY,
  dashTrailNozzles,
  appendMuzzleSamples,
  type PlayerRingGeometry,
  computePlayerRingGeometry,
  type ArcBoltFx,
  MAX_ARC_BOLTS_PER_PILOT,
  ARC_BOLT_TTL_TICKS,
  appendArcBoltSamples,
  shotScreenRect,
  shotRenderRect,
  shotScreenRectInto,
} from './vfx/playerFireSampler';

export type {
  CasingFx,
  DebrisFx,
  DebrisKind,
  EnemyMuzzleFlashFx,
  SmokePuffFx,
  SteamArcFx,
  SteamArcKind,
  WaterFx,
  WaterFxKind,
};

// ─────────────────────────────────────────────────────────────────────────────
// Cosmetic VFX system
// ─────────────────────────────────────────────────────────────────────────────

export interface VfxSettings {
  screenShake: ScreenShakeMode;
  reducedFlash: boolean;
}

/** Duration of the L7 hitbox calibration pulse (ticks). */
export const HITBOX_CALIBRATION_PULSE_TICKS = 45;

/**
 * `power_step` (gold, P sub-step / surplus), `power_level` (weapon-tinted shockwave),
 * `power_max` (staggered MAX POWER rings), `power_aura` (90-tick pulsing gold ring that
 * follows its pilot), and `aoe_pulse` (crisp 8-tick non-boss blast ring) are all drawn on
 * shaken `L5`, strictly under `L6` enemy bullets.
 */
export type RingKind =
  | 'shatter'
  | 'bomb'
  | 'power_step'
  | 'power_level'
  | 'power_max'
  | 'power_aura'
  | 'boss_shockwave'
  | 'aoe_pulse';

export interface RingFx {
  active: boolean;
  kind: RingKind;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  /** Optional starting radius (px) for expanding shockwaves (`0` = expand from 0). */
  startRadius: number;
  maxRadius: number;
  /** Stagger before the ring starts expanding (not drawn while > 0). */
  delayTicks: number;
  color: number;
  /** Pilot the ring follows (`power_aura` / `power_step`), `-1` = world-fixed. */
  pilot: -1 | 0 | 1;
}

/** Pooled L5 Macross vapor contrail pip for Volt-Seeker missiles (zero L4 coverage cost, zero GC). */
export interface SeekerTrailFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  ageTicks: number;
  maxTicks: number;
  color: number;
}

export const HIT_FLASH_TICKS = 4;
export const SHATTER_RING_RADIUS_PX = SHATTER_PULSE_R_FX / FX_SCALE; // 36
export const SHATTER_RING_TICKS = 18;
export const BOMB_RING_RADIUS_PX = 190;
export const BOMB_RING_TICKS = 32;
export const BOMB_FLASH_TICKS = 18;
export const MAX_SHAKE_PX = 6;
export const SHAKE_DECAY_PER_TICK = 0.045;
export const CALLOUT_TICKS = 48;
export const BANNER_TICKS = 150;

// v0.2/v0.5 power escalation payoff (all cosmetic, all `vfxRng`).
/** Callouts rise from 28 px above the pilot. */
export const POWER_CALLOUT_DY = 28;
export const POWER_STEP_RING_R = 14;
export const POWER_STEP_RING_TICKS = 10;
export const POWER_STEP_CALLOUT_TICKS = 36;
export const POWER_STEP_SPARKS = 8;
export const POWER_SURPLUS_SPARKS = 10;
export const LEVEL_UP_RING_START_R = 10;
export const LEVEL_UP_RING_R = 44;
export const LEVEL_UP_RING_STEP_R = 6;
export const LEVEL_UP_RING_TICKS = 24;
export const LEVEL_UP_SPARKS = 14;
export const LEVEL_UP_CALLOUT_TICKS = 48;
export const LEVEL_UP_TRAUMA = 0.12;
export const MAX_POWER_RING_R = 64;
export const MAX_POWER_RING_TICKS = 26;
export const MAX_POWER_SPARKS = 28;
export const MAX_POWER_CALLOUT_TICKS = 54;
export const MAX_POWER_TRAUMA = 0.2;
/** Pulsing MAX aura: r = 18 px, clear of the r = 13/15 shield halo. */
export const MAX_AURA_RING_R = 18;
export const MAX_AURA_TICKS = 90;
export const LEVEL_DOWN_CALLOUT_TICKS = 36;
export const LEVEL_DOWN_SPARKS = 3;
/** Ship white-silhouette flash on level up (peak 0.9, 0.4 under reduced flash). */
export const LEVEL_FLASH_TICKS = 6;
/** Crisp L5 shock-ring duration for non-boss `aoe_pulse` detonations. */
export const AOE_PULSE_RING_TICKS = 8;
/** Hit sparks per weapon tier (Lv 1..6), capped at one burst per enemy per tick. */
export const HIT_SPARKS_BY_TIER: readonly [number, number, number, number, number, number] = [1, 2, 2, 3, 4, 5];
/** v0.8 directional streak sparks per hit (3–6 per hit across Lv 1..6). */
export const V8_HIT_SPARKS_BY_TIER: readonly [number, number, number, number, number, number] = [3, 4, 4, 5, 5, 6];
/** Shark Plasma Torch plumes at the range wall shed a spark roughly every 4 ticks. */
export const FLAME_EMBER_PERIOD = 4;
/** Throttle interval (ticks) per enemy uid for boiling Fire Shark Flamer boss-hull burn caps. */
export const FLAMER_BURN_CORONA_THROTTLE_TICKS = 4;

const MAX_EXPLOSIONS = 96;
const MAX_CORONAS = 64;
const MAX_SPARKS = 384;
const MAX_RINGS = 24;
const MAX_CALLOUTS = 16;
const MAX_DECALS = 48;
/** x2: one Torch range-wall scorch per pilot every 30 ticks, each lasting 240 ticks (<= 8 of the 48 decal slots per pilot). */
const X2_TORCH_SCORCH_PERIOD_TICKS = 30;
const X2_TORCH_SCORCH_TICKS = 240; // end x2
const MAX_SHOCKWAVES = 16;
const MAX_DEATH_FLASHES = 16;
const MAX_DEBRIS = 64;
const MAX_SMOKE_PUFFS = 64;
const MAX_WATER_FX = 32;
const MAX_CASINGS = 96;
const MAX_STEAM_ARCS = 32;
const MAX_ENEMY_MUZZLES = 32;
const MAX_SEEKER_TRAILS = 256;
const SHAKE_TRAUMA: Readonly<Record<ExplosionStage, number>> = { small: 0.06, medium: 0.16, large: 0.38 };
const SPARK_COUNT: Readonly<Record<ExplosionStage, number>> = { small: 4, medium: 8, large: 14 };

function makePool<T>(n: number, make: () => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(make());
  return out;
}

/** Claim an inactive slot, or recycle the oldest one (highest `ageTicks`). */
function claimSlot<T extends { active: boolean; ageTicks: number }>(pool: T[]): T {
  let oldest = pool[0] as T;
  for (const s of pool) {
    if (!s.active) return s;
    if (s.ageTicks > oldest.ageTicks) oldest = s;
  }
  return oldest;
}
function deactivatePool(pool: readonly { active: boolean }[]): void {
  for (const slot of pool) slot.active = false;
}

export class VfxSystem implements LivingWorldVfxSink {
  /** Isolated cosmetic RNG (`VFX_RNG_SALT`); never touches `simRng` / `lootRng`. */
  readonly rng: RngState;
  /** Entity uid → remaining white-flash ticks (cosmetic only). */
  readonly hitFlashMap = new Map<number, number>();
  readonly explosions: ExplosionFx[];
  /** Dedicated zero-GC pool for L5 weapon impact/burn coronas (isolated from `explosions` & dynamic explosion lights). */
  readonly coronas: ExplosionFx[];
  readonly sparks: SparkFx[];
  readonly rings: RingFx[];
  readonly callouts: CalloutFx[];
  readonly decals: DecalFx[];
  readonly shockwaves: ShockwaveFx[];
  readonly deathFlashes: DeathFlashFx[];
  /** v0.3 semantic living-world pooled VFX. */
  readonly debris: DebrisFx[];
  readonly smokePuffs: SmokePuffFx[];
  readonly waterFx: WaterFx[];
  readonly casings: CasingFx[];
  readonly steamArcs: SteamArcFx[];
  readonly enemyMuzzles: EnemyMuzzleFlashFx[];
  /** L4 `fx_arc_bolt` chains partitioned strictly `6` slots per pilot (`0..5` P1, `6..11` P2). */
  readonly arcBolts: ArcBoltFx[];
  /** L5 curved Macross vapor contrail pips for Volt-Seeker missiles (zero L4 coverage cost, zero GC). */
  readonly seekerTrails: SeekerTrailFx[];
  /** Headless living-world & boss chain-detonation observer (seeded strictly by `this.rng`). */
  readonly living: LivingWorldSystem;
  /** v0.4 Headless Arcade Banners state machine (L5 combat alerts + L8 WARNING!/SECTOR CLEAR). */
  readonly banners: ArcadeBannerSystem;
  /** v0.4 Headless 180-tick Plane Victory Dance & S2–S6 bottom fly-in controller. */
  readonly victoryDance: VictoryDanceController;
  /** One muzzle flare per pilot (L4, refreshed by `player_shot_fired`). */
  readonly muzzles: readonly [MuzzleFx, MuzzleFx];
  /** Every pool as `[pool, sectorScoped]`; sector-scoped pools are also emptied on a sector swap. */
  private readonly pools: readonly (readonly [pool: readonly { active: boolean }[], sectorScoped: boolean])[];
  /** Per-pilot level-up white-silhouette flash (remaining ticks). */
  readonly pilotFlash: [number, number] = [0, 0];
  /** Remaining ticks of each pilot's 45-tick L7 hitbox calibration pulse (`status → 'Alive'` edge / `sector_start`). */
  private readonly hitboxPulse: [number, number] = [0, 0];
  /** Pilot status observed on the previous tick (`null` = inactive / not yet observed). */
  private readonly prevPilotStatus: [PilotStatus | null, PilotStatus | null] = [null, null];
  /** Sim tick of the event batch being ingested (per-tick caps reset when it changes). */
  private eventTick = -1;
  /** Last observed sim tick for automatic full VFX reset on tick rewind. */
  private lastObservedTick = -1;
  /** Current cosmetic RNG seed (used when auto-resetting on tick rewind). */
  private runSeed: number;
  /** Enemy uids that already produced a hit burst this tick. */
  private readonly hitBurstUids = new Set<number>();
  /** Per-enemy-uid throttle map (`uid -> last sim tick`) for boiling `fx_flamer_burn_0..2` caps (~4t). */
  private readonly flamerBurnLastTick = new Map<number, number>();
  /** Highest weapon tier that landed a hit this tick (kill bursts inherit it). */
  private tickHitTier = 0;
  /** Last observed terrain scroll (logical px) for offscreen decal pruning. */
  private lastScrollPx = 0;
  /** Cosmetic tick counter (advances once per `step()`). */
  vfxTick = 0;
  bombFlashAlpha = 0;
  shakeTrauma = 0;
  shakeX = 0;
  shakeY = 0;
  private settings: VfxSettings;

  constructor(runSeed: number, settings: Partial<VfxSettings> = {}, terrainSampler?: TerrainSurfaceSampler) {
    this.runSeed = runSeed;
    this.rng = createRng(runSeed, VFX_RNG_SALT);
    this.settings = { screenShake: settings.screenShake ?? 'full', reducedFlash: settings.reducedFlash ?? false };
    this.explosions = makePool(MAX_EXPLOSIONS, () => ({
      active: false,
      x: 0,
      y: 0,
      stage: 'small' as ExplosionStage,
      scale: 1,
      delayTicks: 0,
      ageTicks: 0,
      ticksPerFrame: 3,
      frames: V8_EXP_SM_IDS,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.coronas = makePool(MAX_CORONAS, () => ({
      active: false,
      x: 0,
      y: 0,
      stage: 'small' as ExplosionStage,
      scale: 1,
      delayTicks: 0,
      ageTicks: 0,
      ticksPerFrame: 2,
      frames: V8_BEAM_HIT_FRAMES,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.sparks = makePool(MAX_SPARKS, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: FX.spark, size: 1 as 1 | 2, ageTicks: 0 }));
    this.rings = makePool(MAX_RINGS, () => ({
      active: false,
      kind: 'shatter' as RingKind,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: 1,
      startRadius: 0,
      maxRadius: 0,
      delayTicks: 0,
      color: FX.ring,
      pilot: -1 as -1 | 0 | 1,
    }));
    this.callouts = makePool(MAX_CALLOUTS, () => ({
      active: false,
      text: '',
      color: 0xffffff,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: 1,
      banner: false,
      layer: 'L8_InWorldHUD' as CalloutLayer,
      scale: 1,
    }));
    this.muzzles = [
      { active: false, pilot: 0, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 },
      { active: false, pilot: 1, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 },
    ];
    this.decals = makePool(MAX_DECALS, () => ({
      active: false,
      spriteId: V8_CRATER_IDS[0],
      x: 0,
      y: 0,
      scrollAtSpawnPx: 0,
      ageTicks: 0,
      maxTicks: 1,
      burnTicks: 0,
      isWater: false,
    }));
    this.shockwaves = makePool(MAX_SHOCKWAVES, () => ({
      active: false,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: V8_SHOCKWAVE_TICKS,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.deathFlashes = makePool(MAX_DEATH_FLASHES, () => ({
      active: false,
      enemyId: '',
      x: 0,
      y: 0,
      rotation: 0,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
      ageTicks: 0,
      maxTicks: 2,
    }));
    this.debris = makePool(MAX_DEBRIS, () => ({
      active: false,
      kind: 'armor_plate' as DebrisKind,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      scale: 1,
      color: V03_LIVING.huskRim,
      ageTicks: 0,
      maxTicks: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.smokePuffs = makePool(MAX_SMOKE_PUFFS, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 2,
      maxRadius: 8,
      alpha: 0.3,
      color: V03_LIVING.smokeMid,
      ageTicks: 0,
      maxTicks: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.waterFx = makePool(MAX_WATER_FX, () => ({
      active: false,
      kind: 'geyser' as WaterFxKind,
      x: 0,
      y: 0,
      radius: 2,
      maxRadius: 16,
      height: 0,
      maxHeight: 20,
      color: V03_LIVING.geyserMid,
      foamColor: V03_LIVING.geyserFoam,
      ageTicks: 0,
      maxTicks: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.casings = makePool(MAX_CASINGS, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      color: V03_LIVING.casingMid,
      ageTicks: 0,
      maxTicks: 1,
    }));
    this.steamArcs = makePool(MAX_STEAM_ARCS, () => ({
      active: false,
      kind: 'steam_jet' as SteamArcKind,
      x: 0,
      y: 0,
      endX: 0,
      endY: 0,
      vx: 0,
      vy: 0,
      width: 2,
      color: V03_LIVING.steamMid,
      coreColor: V03_LIVING.steamLight,
      ageTicks: 0,
      maxTicks: 1,
    }));
    this.enemyMuzzles = makePool(MAX_ENEMY_MUZZLES, () => ({
      active: false,
      x: 0,
      y: 0,
      dirX: 0,
      dirY: 1,
      ageTicks: 0,
      maxTicks: ENEMY_MUZZLE_MAX_TICKS,
    }));
    this.arcBolts = makePool(MAX_ARC_BOLTS_PER_PILOT * 2, () => ({
      active: false,
      pilot: 0 as 0 | 1,
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
      ageTicks: 0,
      maxTicks: ARC_BOLT_TTL_TICKS,
      flip: false,
    }));
    this.seekerTrails = makePool(MAX_SEEKER_TRAILS, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 1.5,
      ageTicks: 0,
      maxTicks: 9,
      color: RUNTIME_COLORS.seekerVapor.color,
    }));
    this.pools = [
      [this.explosions, false],
      [this.coronas, true],
      [this.sparks, false],
      [this.rings, false],
      [this.callouts, false],
      [this.decals, true],
      [this.shockwaves, true],
      [this.deathFlashes, true],
      [this.muzzles, false],
      [this.debris, true],
      [this.smokePuffs, true],
      [this.waterFx, true],
      [this.casings, true],
      [this.steamArcs, true],
      [this.enemyMuzzles, true],
      [this.arcBolts, true],
      [this.seekerTrails, true],
    ];
    this.living = new LivingWorldSystem(this, terrainSampler);
    this.banners = new ArcadeBannerSystem();
    this.victoryDance = new VictoryDanceController();
  }

  /** Attach or clear the `TerrainSurfaceSampler` used by `LivingWorldSystem`. */
  setTerrainSampler(sampler: TerrainSurfaceSampler | null): void {
    this.living.setTerrainSampler(sampler);
  }

  /** Reset every cosmetic effect and reseed (new sortie / checkpoint restore). */
  reset(runSeed: number): void {
    this.runSeed = runSeed;
    const fresh = createRng(runSeed, VFX_RNG_SALT);
    this.rng.state = fresh.state;
    this.hitFlashMap.clear();
    for (const [pool] of this.pools) deactivatePool(pool);
    this.pilotFlash[0] = 0;
    this.pilotFlash[1] = 0;
    this.hitboxPulse[0] = 0;
    this.hitboxPulse[1] = 0;
    this.prevPilotStatus[0] = null;
    this.prevPilotStatus[1] = null;
    this.eventTick = -1;
    this.lastObservedTick = -1;
    this.hitBurstUids.clear();
    this.flamerBurnLastTick.clear();
    this.x2ScorchTick.fill(-9999);
    this.tickHitTier = 0;
    this.vfxTick = 0;
    this.lastScrollPx = 0;
    this.bombFlashAlpha = 0;
    this.shakeTrauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.living.reset();
    this.banners.reset();
    this.victoryDance.reset();
    this.lastVictoryContrailAge = -1;
  }

  /**
   * Clear sector-scoped decals & living-world aftermath on sector swap (PixiJS v8 teardown step c)
   * without resetting run RNG or pilot contrails/hit-flash timers.
   */
  clearSectorAftermath(): void {
    for (const [pool, sectorScoped] of this.pools) if (sectorScoped) deactivatePool(pool);
    this.flamerBurnLastTick.clear();
    this.x2ScorchTick.fill(-9999);
    this.living.clearSectorAftermath();
    this.banners.clearSector();
    this.victoryDance.reset();
    this.lastVictoryContrailAge = -1;
  }

  /** Trigger a full VFX + living-world reset whenever `world.tick` rewinds (e.g. sortie restart). */
  private checkTickRewind(world?: Readonly<WorldState>): void {
    if (!world) return;
    if (this.lastObservedTick >= 0 && world.tick < this.lastObservedTick) {
      this.reset(this.runSeed);
    }
    this.lastObservedTick = world.tick;
  }

  setSettings(next: Partial<VfxSettings>): void {
    this.settings = { ...this.settings, ...next };
    if (this.bombFlashAlpha > getBombFlashMaxAlpha(this.settings.reducedFlash)) {
      this.bombFlashAlpha = getBombFlashMaxAlpha(this.settings.reducedFlash);
    }
  }

  /** Uniform `[0, 1)` from the isolated VFX stream. */
  rand(): number {
    return nextU32(this.rng) / 0x1_0000_0000;
  }

  /** Signed `[-1, 1)`. */
  private srand(): number {
    return this.rand() * 2 - 1;
  }

  /** Current hit-flash strength `[0, 1]` for an entity uid (reduced-flash aware). */
  hitFlashAlpha(uid: number): number {
    const t = this.hitFlashMap.get(uid) ?? 0;
    if (t <= 0) return 0;
    const peak = this.settings.reducedFlash ? 0.4 : 0.9;
    return (peak * t) / HIT_FLASH_TICKS;
  }

  /** Level-up white-silhouette flash strength `[0, 1]` for a pilot (reduced-flash aware). */
  pilotFlashAlpha(pilot: 0 | 1): number {
    const t = this.pilotFlash[pilot];
    if (t <= 0) return 0;
    const peak = this.settings.reducedFlash ? 0.4 : 0.9;
    return (peak * t) / LEVEL_FLASH_TICKS;
  }

  /**
   * L7 hitbox calibration pulse strength `[0, 1]` (1 on the trigger tick, linearly fading over
   * `HITBOX_CALIBRATION_PULSE_TICKS`). Triggered strictly on a pilot's `status → 'Alive'` edge (respawn /
   * launch, excluding a deathbomb save) or `sector_start` — never by `iFrames`, so bombs never misfire it.
   */
  hitboxCalibrationPulse(pilot: 0 | 1): number {
    const t = this.hitboxPulse[pilot];
    return t > 0 ? t / HITBOX_CALIBRATION_PULSE_TICKS : 0;
  }

  /** Start (or restart) a pilot's 45-tick hitbox calibration pulse. */
  triggerHitboxCalibration(pilot: 0 | 1): void {
    this.hitboxPulse[pilot] = HITBOX_CALIBRATION_PULSE_TICKS;
  }

  /** MAX aura pulse `[0, 1]` (cosmetic clock). */
  auraPulse(): number {
    return 0.5 + 0.5 * Math.sin((this.vfxTick * 2 * Math.PI) / 20);
  }

  /** `P` badge: subtle ±1 px bob. */
  powerPickupBob(uid: number): number {
    return Math.round(Math.sin(((this.vfxTick + uid * 11) * 2 * Math.PI) / 40));
  }

  /** `P` badge: 2-frame gold glint (6 of every 24 ticks). */
  powerPickupGlint(uid: number): boolean {
    return (this.vfxTick + uid * 5) % 24 < 6;
  }

  /** Rescue Beacon aura pulse `[0, 1]` (cosmetic clock). */
  beaconPulse(): number {
    return 0.5 + 0.5 * Math.sin((this.vfxTick * 2 * Math.PI) / 30);
  }

  /** Ordnance warhead pulse `[0, 1]`. */
  warheadPulse(uid: number): number {
    return 0.5 + 0.5 * Math.sin(((this.vfxTick + uid * 7) * 2 * Math.PI) / 16);
  }

  /** Fraction of a beacon countdown remaining (for the ring countdown arc). */
  static beaconFraction(remainingTicks: number): number {
    return Math.min(1, Math.max(0, remainingTicks / RESCUE_BEACON_FULL_TICKS));
  }

  addShake(trauma: number): void {
    this.shakeTrauma = Math.min(1, this.shakeTrauma + trauma);
  }

  /**
   * `groundScrollPx`: terrain scroll at spawn for a ground-origin blast (it then scrolls
   * with the terrain, exactly like its crater decal); `null` for air / screen-space blasts.
   */
  spawnExplosion(stage: ExplosionStage, x: number, y: number, delayTicks = 0, groundScrollPx: number | null = null, sparkScale = 1): void {
    const spec = resolveExplosionSpec(stage);
    const groundAnchored = groundScrollPx !== null;
    const scrollAtSpawnPx = groundScrollPx ?? 0;
    const e = claimSlot(this.explosions);
    e.active = true;
    e.x = x;
    e.y = y;
    e.stage = stage;
    e.delayTicks = delayTicks;
    e.ageTicks = 0;
    e.frames = spec.frames;
    e.scale = spec.scale;
    e.ticksPerFrame = spec.ticksPerFrame;
    e.groundAnchored = groundAnchored;
    e.scrollAtSpawnPx = scrollAtSpawnPx;
    this.spawnSparks(x, y, Math.round(SPARK_COUNT[stage] * sparkScale), stage === 'large' ? 2.6 : 1.8, stage === 'large' ? 26 : 18, false);
    if (stage === 'large') {
      const satSpec = resolveExplosionSpec('small');
      const spreadX = 20;
      const spreadY = 16;
      for (let i = 0; i < 3; i++) {
        const sat = claimSlot(this.explosions);
        sat.active = true;
        sat.x = x + Math.round(this.srand() * spreadX);
        sat.y = y + Math.round(this.srand() * spreadY);
        sat.stage = 'small';
        sat.delayTicks = delayTicks + 4 + i * 4;
        sat.ageTicks = 0;
        sat.frames = satSpec.frames;
        sat.scale = satSpec.scale;
        sat.ticksPerFrame = satSpec.ticksPerFrame;
        sat.groundAnchored = groundAnchored;
        sat.scrollAtSpawnPx = scrollAtSpawnPx;
      }
    }
    this.addShake(SHAKE_TRAUMA[stage]);
  }

  /** `color`: fixed spark tint (weapon-tinted hits, power gold); default = warm explosion mix. */
  spawnSparks(x: number, y: number, count: number, speed: number, life: number, graze: boolean, color = -1, hotColor = -1): void {
    for (let i = 0; i < count; i++) {
      const s = claimSlot(this.sparks);
      const ang = this.rand() * Math.PI * 2;
      const v = speed * (0.45 + 0.55 * this.rand());
      const roll = this.rand();
      s.active = true;
      s.ageTicks = 0;
      s.x = x;
      s.y = y;
      s.vx = Math.cos(ang) * v;
      s.vy = Math.sin(ang) * v;
      s.maxLife = Math.max(4, Math.round(life * (0.6 + 0.4 * this.rand())));
      s.life = s.maxLife;
      s.color = graze
        ? RUNTIME_COLORS.grazeSpark.color
        : color >= 0
          ? hotColor >= 0 && roll < 0.35
            ? hotColor
            : color
          : roll < 0.35
            ? RUNTIME_COLORS.sparkHot.color
            : roll < 0.75
              ? RUNTIME_COLORS.spark.color
              : RUNTIME_COLORS.sparkEmber.color;
      s.size = !graze && roll < 0.25 ? 2 : 1;
    }
  }

  /** Crisp brass-white flak airburst sparks & mini shock puff at the 115–180 px hard flak wall. */
  spawnFlakAirburst(x: number, y: number): void {
    this.spawnSparks(x, y, 3, 1.8, 8, false, RUNTIME_COLORS.sparkTorch.color, RUNTIME_COLORS.sparkTorchCrest.color);
    this.spawnPowerRing('power_step', x, y, 7, 6, RUNTIME_COLORS.torchRing.color, 0, -1, 2);
  }

  /** Short sprite-frame effect (weapon impact/burn coronas) on L5, isolated in `this.coronas` (no explosion lights / sparks / shake). */
  spawnFrames(frames: readonly SpriteId[], x: number, y: number, ticksPerFrame: number, scale = 1): void {
    const e = claimSlot(this.coronas);
    e.active = true;
    e.x = Math.round(x);
    e.y = Math.round(y);
    e.stage = 'small';
    e.delayTicks = 0;
    e.ageTicks = 0;
    e.frames = frames;
    e.scale = scale;
    e.ticksPerFrame = ticksPerFrame;
    e.groundAnchored = false;
    e.scrollAtSpawnPx = 0;
  }

  /** Power escalation ring (`power_*` kinds); `pilot` makes it follow that ship. */
  spawnPowerRing(
    kind: Exclude<RingKind, 'shatter' | 'bomb' | 'boss_shockwave' | 'aoe_pulse'>,
    x: number,
    y: number,
    radius: number,
    ticks: number,
    color: number,
    delayTicks = 0,
    pilot: -1 | 0 | 1 = -1,
    startRadius = 0,
  ): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = ticks;
    r.startRadius = startRadius;
    r.maxRadius = radius;
    r.delayTicks = delayTicks;
    r.color = color;
    r.pilot = pilot;
  }

  /** Crisp 8-tick L5 shock-ring for non-boss `aoe_pulse` detonations. */
  spawnAoePulseRing(x: number, y: number, radiusPx: number, color: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = 'aoe_pulse';
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = AOE_PULSE_RING_TICKS;
    r.startRadius = 4;
    r.maxRadius = Math.max(10, radiusPx);
    r.delayTicks = 0;
    r.color = color;
    r.pilot = -1;
  }

  /** Pooled L5 vapor contrail pip for Volt-Seeker missiles (zero L4 coverage cost, zero GC). */
  spawnSeekerTrail(x: number, y: number, vx: number, vy: number, radius: number, color: number, maxTicks = 9): void {
    const p = claimSlot(this.seekerTrails);
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.radius = radius;
    p.ageTicks = 0;
    p.maxTicks = maxTicks;
    p.color = color;
  }

  /** Expanding shockwave ring emitted by the Boss Colossus reactor implosion. */
  spawnBossShockwaveRing(x: number, y: number, maxRadius: number, maxTicks: number, color: number, delayTicks = 0): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = 'boss_shockwave';
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = maxTicks;
    r.startRadius = 0;
    r.maxRadius = maxRadius;
    r.delayTicks = delayTicks;
    r.color = color;
    r.pilot = -1;
  }

  spawnDebris(
    kind: DebrisKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    vRot: number,
    maxTicks: number,
    color: number,
    groundScrollPx: number | null = null,
    scale = 1,
  ): void {
    const d = claimSlot(this.debris);
    d.active = true;
    d.kind = kind;
    d.x = x;
    d.y = y;
    d.vx = vx;
    d.vy = vy;
    d.rotation = this.rand() * Math.PI * 2;
    d.vRot = vRot;
    d.scale = scale;
    d.color = color;
    d.ageTicks = 0;
    d.maxTicks = Math.max(1, maxTicks);
    d.groundAnchored = groundScrollPx !== null;
    d.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  spawnSmokePuff(
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxRadius: number,
    alpha: number,
    color: number,
    maxTicks: number,
    groundScrollPx: number | null = null,
  ): void {
    const s = claimSlot(this.smokePuffs);
    s.active = true;
    s.x = x;
    s.y = y;
    s.vx = vx;
    s.vy = vy;
    s.radius = Math.max(2, maxRadius * 0.35);
    s.maxRadius = maxRadius;
    s.alpha = Math.min(HUSK_SMOKE_MAX_ALPHA, Math.max(0, alpha));
    s.color = color;
    s.ageTicks = 0;
    s.maxTicks = Math.max(1, maxTicks);
    s.groundAnchored = groundScrollPx !== null;
    s.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  spawnWaterFx(
    kind: WaterFxKind,
    x: number,
    y: number,
    maxRadius: number,
    maxHeight: number,
    maxTicks: number,
    groundScrollPx: number | null = null,
  ): void {
    const w = claimSlot(this.waterFx);
    w.active = true;
    w.kind = kind;
    w.x = x;
    w.y = y;
    w.radius = 2;
    w.maxRadius = maxRadius;
    w.height = 0;
    w.maxHeight = maxHeight;
    w.color = kind === 'slag_splash' ? RUNTIME_COLORS.slagMid.color : RUNTIME_COLORS.geyserMid.color;
    w.foamColor = kind === 'slag_splash' ? RUNTIME_COLORS.slagFoam.color : RUNTIME_COLORS.geyserFoam.color;
    w.ageTicks = 0;
    w.maxTicks = Math.max(1, maxTicks);
    w.groundAnchored = groundScrollPx !== null;
    w.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  spawnCasing(x: number, y: number, vx: number, vy: number, vRot: number, color: number, maxTicks: number): void {
    const c = claimSlot(this.casings);
    c.active = true;
    c.x = x;
    c.y = y;
    c.vx = vx;
    c.vy = vy;
    c.rotation = this.rand() * Math.PI * 2;
    c.vRot = vRot;
    c.color = color;
    c.ageTicks = 0;
    c.maxTicks = Math.max(1, maxTicks);
  }

  spawnSteamArc(
    kind: SteamArcKind,
    x: number,
    y: number,
    endX: number,
    endY: number,
    vx: number,
    vy: number,
    width: number,
    color: number,
    coreColor: number,
    maxTicks: number,
  ): void {
    const a = claimSlot(this.steamArcs);
    a.active = true;
    a.kind = kind;
    a.x = x;
    a.y = y;
    a.endX = endX;
    a.endY = endY;
    a.vx = vx;
    a.vy = vy;
    a.width = width;
    a.color = color;
    a.coreColor = coreColor;
    a.ageTicks = 0;
    a.maxTicks = Math.max(1, maxTicks);
  }

  spawnEnemyMuzzle(x: number, y: number, dirX: number, dirY: number, maxTicks = ENEMY_MUZZLE_MAX_TICKS, large = false): void {
    const m = claimSlot(this.enemyMuzzles);
    m.active = true;
    m.x = x;
    m.y = y;
    m.dirX = dirX;
    m.dirY = dirY;
    m.ageTicks = 0;
    m.maxTicks = Math.min(4, Math.max(1, maxTicks));
    m.large = large;
  }

  /** Spawn a 10-tick v0.8 heavy-kill ground/blast shockwave ring sprite. */
  spawnShockwave(x: number, y: number, groundScrollPx: number | null = null): void {
    const sw = claimSlot(this.shockwaves);
    sw.active = true;
    sw.x = Math.round(x);
    sw.y = Math.round(y);
    sw.ageTicks = 0;
    sw.maxTicks = V8_SHOCKWAVE_TICKS;
    sw.groundAnchored = groundScrollPx !== null;
    sw.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  /** Spawn an L4 `fx_arc_bolt` jagged electric chain (`<= 6` active per pilot, `4t` TTL). */
  spawnArcBolt(pilot: 0 | 1, fromX: number, fromY: number, toX: number, toY: number): void {
    const start = pilot === 0 ? 0 : MAX_ARC_BOLTS_PER_PILOT;
    const end = start + MAX_ARC_BOLTS_PER_PILOT;
    let slot = this.arcBolts[start]!;
    for (let i = start; i < end; i++) {
      const candidate = this.arcBolts[i]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
      if (candidate.ageTicks > slot.ageTicks) slot = candidate;
    }
    slot.active = true;
    slot.pilot = pilot;
    slot.fromX = fromX;
    slot.fromY = fromY;
    slot.toX = toX;
    slot.toY = toY;
    slot.ageTicks = 0;
    slot.maxTicks = ARC_BOLT_TTL_TICKS;
    slot.flip = this.rand() < 0.5;
  }

  /** Trigger a flash clamped by both `maxAlpha` and `reducedFlash` accessibility cap. */
  triggerControlledFlash(maxAlpha: number): void {
    const cap = Math.min(maxAlpha, getBombFlashMaxAlpha(this.settings.reducedFlash));
    if (cap > this.bombFlashAlpha) this.bombFlashAlpha = cap;
  }

  /** Refresh a pilot's tiered muzzle flare (L4, all 5 weapons; persists `weaponLevel` & `pProgress`). */
  triggerMuzzle(pilot: 0 | 1, weapon: string, weaponLevel = 1, pProgress = 0): void {
    const kind = weaponToMuzzleKind(weapon);
    const m = this.muzzles[pilot];
    m.active = true;
    m.kind = kind;
    m.ticks = MUZZLE_TICKS[kind];
    m.weaponLevel = weaponLevel >= 1 ? weaponLevel : 1;
    m.pProgress = pProgress >= 0 ? pProgress : 0;
  }

  private lastVictoryContrailAge = -1;

  /**
   * Per-tick pilot edge tracking: fires the L7 calibration pulse on the `status → 'Alive'` edge (respawn /
   * launch; a `PendingDeathbomb → Alive` deathbomb save is a bomb and never pulses), and sheds the
   * Afterburner dash trail while `dashTicksRemaining > 0`.
   */
  private observePilotEdges(world: Readonly<WorldState>): void {
    for (let i = 0; i < 2; i++) {
      const pilot = i as 0 | 1;
      const p = world.players[i];
      const status: PilotStatus | null = p && p.active ? p.status : null;
      const prev = this.prevPilotStatus[pilot];
      if (status === 'Alive' && prev !== 'Alive' && prev !== 'PendingDeathbomb') this.triggerHitboxCalibration(pilot);
      this.prevPilotStatus[pilot] = status;
      if (p && status === 'Alive' && p.dashTicksRemaining > 0 && world.hitStopTicks === 0) {
        const px = p.x / FX_SCALE;
        const py = p.y / FX_SCALE;
        const speed = Math.hypot(p.dashVx, p.dashVy);
        const dirX = speed > 1 ? p.dashVx / speed : 0;
        const dirY = speed > 1 ? p.dashVy / speed : -1;
        // Twin hot-cyan streak puffs anchored on the plane's real exhaust (jet nozzles, or the tail socket
        // just aft of a prop plane), trailing the dash vector (L5, zero L4 coverage cost).
        const [n0, n1] = dashTrailNozzles(p.weaponId, this.living.pilotBankIndex(pilot));
        for (let side = 0; side < 2; side++) {
          const [nx, ny] = side === 0 ? n0 : n1;
          this.spawnSeekerTrail(
            px + nx - dirX * 2,
            py + ny - dirY * 2,
            -dirX * 0.35,
            -dirY * 0.35,
            2.4,
            side === 0 ? RUNTIME_COLORS.aegisCobaltHi.color : RUNTIME_COLORS.sparkHot.color,
            12,
          );
        }
      }
    }
  }

  /** Weapon-tinted burst for a v0.7 Overhaul primitive proc (`evolution_proc` kinds emitted by the sim). */
  private spawnOverhaulProc(e: Readonly<SimEvent>, x: number, y: number): void {
    const weapon = OVERHAUL_PROC_WEAPON[e.kind] ?? e.weapon;
    const [hue, hot] = weaponAccentColors(weapon);
    // v0.8 fireball pop for the Plasma Bolt ring burst and the Supernova split.
    if (e.kind === 'plasma_burst' || e.kind === 'supernova_split') this.spawnFrames(V8_EXP_SM_IDS, x, y, 1, 1);
    // v0.8 slag / solar anchors are drawn as sprites; a (re)plant only spits 2 sparks instead of a ring.
    if (e.kind === 'slag_anchor' || e.kind === 'solar_flare') {
      this.spawnSparks(x, y, 2, 1.4, 10, false, hue, hot);
      return;
    }
    switch (e.kind) {
      // N1 FUSE detonations (splitting orbs / plasma plumes / kill shard rings)
      case 'supernova_split':
      case 'plasma_burst':
      case 'cinder_burst':
      case 'crown_nova':
        this.spawnAoePulseRing(x, y, 14, hue);
        this.spawnSparks(x, y, 6, 2.1, 11, false, hue, hot);
        break;
      // N2 ANCHOR plants (Tesla nodes; slag / solar anchors return above)
      case 'tesla_node':
        this.spawnPowerRing('power_step', x, y, 18, 12, hue);
        this.spawnSparks(x, y, 5, 1.6, 12, false, hue, hot);
        break;
      // N3 orbiter / interceptor ordnance cuts
      case 'ordnance_cut':
        this.spawnSparks(x, y, 4, 1.8, 9, false, RUNTIME_COLORS.aegisCobaltHi.color, RUNTIME_COLORS.sparkHot.color);
        break;
      case 'prism_refract':
      case 'rail_slug':
      case 'pod_cutter':
        this.spawnSparks(x, y, 3, 1.5, 9, false, hue, hot);
        break;
      // Roster v2 VX-5 Volt Wasp (Volt Wing-Pods) procs
      case 'focus_array':
        this.spawnPowerRing('power_step', x, y, 20, 12, hue, 0, e.pilot);
        this.spawnSparks(x, y, 6, 1.9, 11, false, hue, hot);
        break;
      case 'brake_snap':
        this.spawnAoePulseRing(x, y, 22, hue);
        this.spawnSparks(x, y, 7, 2.2, 11, false, hue, hot);
        break;
      case 'volt_overdrive':
        this.spawnPowerRing('power_step', x, y, 18, 12, hue, 0, e.pilot);
        this.spawnSparks(x, y, 5, 1.8, 10, false, hue, hot);
        break;
      // Roster v2 KX-6 Cobalt Glaive (Kinetic Chakram) procs
      case 'glaive_guillotine':
        this.spawnPowerRing('power_step', x, y, 18, 10, hue);
        this.spawnSparks(x, y, 6, 2.1, 11, false, hue, hot);
        break;
      case 'apex_saw':
        this.spawnFrames(V8_CHAKRAM_SAW_IDS, x, y, 2, 1);
        this.spawnSparks(x, y, 4, 1.9, 9, false, hue, hot);
        break;
      case 'chakram_catch':
        this.spawnFrames(V8_CHAKRAM_CATCH_IDS, x, y, 2, 1);
        this.spawnSparks(x, y, 5, 1.7, 9, false, hue, hot);
        break;
      case 'chakram_relay':
        this.spawnFrames(V8_CHAKRAM_CATCH_IDS, x, y, 2, 1);
        this.spawnPowerRing('power_step', x, y, 16, 10, hue);
        this.spawnSparks(x, y, 6, 1.9, 10, false, hue, hot);
        break;
      case 'chakram_miss':
        this.spawnSparks(x, y, 3, 1.2, 8, false, hue, hue);
        break;
      default:
        break;
    }
  }

  /**
   * Per-tick read-only world observation (after `ingestEvents`):
   *  - Shark Plasma Torch plumes at their hard range wall shed cobalt+gold sparks every ~4 ticks.
   *  - Volt-Seeker missiles leave curved Macross vapor contrail pips on L5 (`0` L4 coverage cost).
   */
  observeWorld(world: Readonly<WorldState>): void {
    this.checkTickRewind(world);
    this.lastScrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
    this.observePilotEdges(world);
    this.living.observeWorld(world);
    this.banners.observeWorld(world);
    this.victoryDance.observeWorld(world);
    const poses = this.victoryDance.sample(world, 0);
    if (this.victoryDance.pendingMachRing) {
      this.victoryDance.pendingMachRing = false;
      for (let i = 0; i < 2; i++) {
        const p = world.players[i];
        if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
        this.spawnBossShockwaveRing(poses[i]!.x, poses[i]!.y + 12, 38, 16, RUNTIME_COLORS.machRing.color);
      }
    }
    // Emit golden wingtip contrail ribbon nodes during S6 360° Barrel-Roll Salute (age 102..139) & Mach Climb (age 148..175)
    const danceAge = poses[0]!.ageTicks;
    if (danceAge < 0) {
      this.lastVictoryContrailAge = -1;
    } else if (danceAge !== this.lastVictoryContrailAge && world.hitStopTicks === 0) {
      this.lastVictoryContrailAge = danceAge;
      for (let i = 0; i < 2; i++) {
        const p = world.players[i];
        if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
        const pose = poses[i]!;
        if (!pose.visible || !pose.goldenContrails) continue;
        if (pose.phase !== 'wing_salute' && pose.phase !== 'mach_climb') continue;
        this.living.emitWingtipContrail(
          i as 0 | 1,
          pose.leftWingtipX,
          pose.leftWingtipY,
          pose.rightWingtipX,
          pose.rightWingtipY,
          0.62,
        );
      }
    }
    {
      const scrollPx = this.lastScrollPx;
      // 1. Damaged-enemy smoke trail (<50% HP steady smoke, <25% HP denser dark smoke)
      for (const en of world.pools.enemies) {
        if (!en.active || en.hpSub <= 0 || enemyIntangible(en)) continue;
        const dmgTier = enemyDamageTier(en.hpSub, en.maxHpSub);
        if (dmgTier === 0) continue;
        const period = dmgTier === 2 ? 5 : 9;
        if ((this.vfxTick + en.uid * 3) % period !== 0) continue;
        const ex = en.x / FX_SCALE;
        const ey = en.y / FX_SCALE;
        if (ex < -16 || ex > PLAYFIELD_W + 16 || ey < -16 || ey > PLAYFIELD_H + 16) continue;
        const isGround = en.layer === 'ground';
        this.spawnSmokePuff(
          ex + this.srand() * 3,
          ey + this.srand() * 2,
          this.srand() * 0.16,
          isGround ? -0.35 - this.rand() * 0.2 : 0.25 + this.rand() * 0.2,
          dmgTier === 2 ? 9 : 6,
          dmgTier === 2 ? 0.62 : 0.48,
          dmgTier === 2 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
          dmgTier === 2 ? 26 : 20,
          isGround ? scrollPx : null,
        );
      }
      // 2. Fresh burning craters emit rising pixel-art smoke puffs for a few seconds
      for (const d of this.decals) {
        if (!d.active) continue;
        const sy = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
        if (sy > PLAYFIELD_H + 48) {
          d.active = false;
          continue;
        }
        if (!d.isWater && d.burnTicks > 0 && d.ageTicks < d.burnTicks && sy >= -20) {
          if ((this.vfxTick + d.x * 3 + d.y) % 16 === 0) {
            const isLg = isV8LargeCraterId(d.spriteId);
            this.spawnSmokePuff(
              d.x + this.srand() * (isLg ? 5 : 2),
              d.y - 2,
              0.1 + this.srand() * 0.15,
              -0.32 - this.rand() * 0.2,
              isLg ? 11 : 7,
              0.56,
              this.rand() < 0.5 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
              28,
              d.scrollAtSpawnPx,
            );
          }
        }
      }
    }
    for (const s of world.pools.playerShots) {
      if (!s.active || isCompactDroneShot(s) || isOrbiter(s) || isPlantedAnchor(s)) continue;
      if (s.weaponId === 'wpn_flame' && !s.isShrapnel && s.hardRangeCapFx > 0) {
        const reachFx = s.originY - s.y + s.radiusFx;
        const speedFx = Math.abs(s.vy) + Math.abs(s.vx);
        if (reachFx >= s.hardRangeCapFx - speedFx * 2 && (this.vfxTick + s.uid) % FLAME_EMBER_PERIOD === 0) {
          this.spawnFlakAirburst(s.x / FX_SCALE, (s.originY - s.hardRangeCapFx) / FX_SCALE);
          this.x2TorchWallScorch(s);
        }
      } else if (s.weaponId === 'wpn_chakram') {
        const sx = s.x / FX_SCALE;
        const sy = s.y / FX_SCALE;
        if (s.returnPhase === 1) {
          // High-RPM apex hover grind sparks on L5 (zero L4 coverage cost).
          if ((this.vfxTick + s.uid) % 3 === 0) {
            this.spawnSparks(sx, sy, 2, 1.7, 7, false, RUNTIME_COLORS.sparkChakram.color, RUNTIME_COLORS.sparkChakramHot.color);
          }
          if ((this.vfxTick + s.uid) % 6 === 0) {
            this.spawnFrames(V8_CHAKRAM_SAW_IDS, sx, sy, 1, 1);
          }
        } else if (s.returnPhase === 2) {
          // Bright returning cyan-white trail pips every tick on L5 for crisp, tightly spaced streaks (zero L4 coverage cost).
          const speed = Math.hypot(s.vx, s.vy);
          const dirX = speed > 1 ? s.vx / speed : 0;
          const dirY = speed > 1 ? s.vy / speed : 1;
          this.spawnSeekerTrail(
            sx - dirX * 3,
            sy - dirY * 3,
            -dirX * 0.2,
            -dirY * 0.2,
            1.6,
            RUNTIME_COLORS.sparkChakramHot.color,
            5,
          );
        }
      }
    }
  }

  spawnRing(kind: 'shatter' | 'bomb', x: number, y: number, radiusPx?: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = kind === 'shatter' ? SHATTER_RING_TICKS : BOMB_RING_TICKS;
    r.startRadius = 0;
    r.maxRadius = radiusPx ?? (kind === 'shatter' ? SHATTER_RING_RADIUS_PX : BOMB_RING_RADIUS_PX);
    r.delayTicks = 0;
    r.color = kind === 'shatter' ? RUNTIME_COLORS.shatterRing.color : RUNTIME_COLORS.bombRing.color;
    r.pilot = -1;
  }

  spawnCallout(
    text: string,
    color: number,
    x: number,
    y: number,
    banner = false,
    ticks = 0,
    layer: CalloutLayer = 'L8_InWorldHUD',
    scale = 1,
  ): void {
    const c = claimSlot(this.callouts);
    c.active = true;
    c.text = text;
    c.color = color;
    c.x = Math.round(x);
    c.y = Math.round(y);
    c.ageTicks = 0;
    c.maxTicks = ticks > 0 ? ticks : banner ? BANNER_TICKS : CALLOUT_TICKS;
    c.banner = banner;
    c.layer = layer;
    c.scale = scale;
  }

  /** Crisp outlined L5 power callout, clamped so the whole scaled word stays on the playfield. */
  private spawnPowerCallout(text: string, color: number, x: number, y: number, ticks: number, scale = 1): void {
    const halfW = Math.ceil(((text.length * 6 + 1) * scale) / 2) + 1;
    const cx = Math.min(PLAYFIELD_W - halfW, Math.max(halfW, x));
    const cy = Math.max(Math.ceil(8 * scale), y - POWER_CALLOUT_DY);
    this.spawnCallout(text, color, cx, cy, false, ticks, 'L5_ExplosionsPickups', scale);
  }

  /** Weapon tier of an event: `chain` (sim v0.2 payload) or the pilot's live level. */
  private eventTier(e: Readonly<SimEvent>, world?: Readonly<WorldState>): Tier {
    if (e.chain >= 1) return tierOf(e.chain);
    return tierOf(world?.players[e.pilot]?.weaponLevel ?? 1);
  }

  /** Spawn a 1–2 frame incandescent white death-silhouette flash for a dying medium/large enemy. */
  spawnDeathFlash(
    enemyId: string,
    x: number,
    y: number,
    rotation: number,
    groundScrollPx: number | null,
    maxTicks = 2,
  ): void {
    if (maxTicks <= 0 || !enemyId) return;
    const f = claimSlot(this.deathFlashes);
    f.active = true;
    f.enemyId = enemyId;
    f.x = x;
    f.y = y;
    f.rotation = rotation;
    f.groundAnchored = groundScrollPx !== null;
    f.scrollAtSpawnPx = groundScrollPx ?? 0;
    f.ageTicks = 0;
    f.maxTicks = maxTicks;
  }

  // x2 BEGIN: opaque napalm scorch where a v0.8 Torch gout bursts at its range wall over solid ground
  private readonly x2ScorchTick: [number, number] = [-9999, -9999];
  private x2TorchWallScorch(s: Readonly<PlayerShotSlot>): void {
    const k = s.pilot === 1 ? 1 : 0;
    if (this.vfxTick - this.x2ScorchTick[k]! < X2_TORCH_SCORCH_PERIOD_TICKS) return;
    const x = s.x / FX_SCALE;
    const y = (s.originY - s.hardRangeCapFx) / FX_SCALE + 4;
    if (x < 4 || x > PLAYFIELD_W - 4 || y < 4) return;
    if (isNonSolidSurface(this.living.sampleSurface(x, y, this.lastScrollPx))) return;
    this.x2ScorchTick[k] = this.vfxTick;
    this.spawnDecal(x2V8TorchScorchId(s.uid), x, y, this.lastScrollPx, 0, false, X2_TORCH_SCORCH_TICKS);
  }
  // x2 END

  spawnDecal(
    spriteId: SpriteId,
    x: number,
    y: number,
    scrollPx: number,
    burnTicks = 0,
    isWater = false,
    maxTicks = 900,
  ): void {
    const d = claimSlot(this.decals);
    d.active = true;
    d.spriteId = spriteId;
    d.x = Math.round(x);
    d.y = Math.round(y);
    d.scrollAtSpawnPx = scrollPx;
    d.ageTicks = 0;
    d.maxTicks = maxTicks;
    d.burnTicks = burnTicks;
    d.isWater = isWater;
  }

  triggerBombFlash(): void {
    this.bombFlashAlpha = getBombFlashMaxAlpha(this.settings.reducedFlash);
  }

  /**
   * Consume this tick's sim events (read-only). `world` is optional and only READ, for
   * scroll-anchored decals and the hit-flash fallback lookup.
   *
   * Event conventions: `enemy_hit.value` carries the hit entity uid (falls back to the
   * nearest active enemy within 24 px of the event when `value <= 0`); `enemy_destroyed`
   * with `kind === 'ground'` leaves a crater decal; `boss_defeated` with
   * `kind === 'full_dismantle'` (or `world.boss.fullDismantled`) shows `FULL DISMANTLE!`.
   */
  ingestEvents(ring: Readonly<SimEventRing>, world?: Readonly<WorldState>): void {
    this.checkTickRewind(world);
    const n = Math.min(ring.count, ring.events.length);
    for (let i = 0; i < n; i++) {
      const e = ring.events[i];
      if (e) this.ingestEvent(e, world);
    }
  }

  ingestEvent(e: Readonly<SimEvent>, world?: Readonly<WorldState>): void {
    if (world && e.type === 'boss_armor_broken') e = locateArmorBreak(e, world);
    const x = e.xFx / FX_SCALE;
    const y = e.yFx / FX_SCALE;
    const scrollPx = world ? world.timeline.totalScrollPxFx / FX_SCALE : 0;
    if (e.tick !== this.eventTick) {
      this.eventTick = e.tick;
      if (this.flamerBurnLastTick.size >= 64) {
        for (const [uid, tick] of this.flamerBurnLastTick) {
          if (e.tick - tick >= FLAMER_BURN_CORONA_THROTTLE_TICKS) this.flamerBurnLastTick.delete(uid);
        }
      }
      this.hitBurstUids.clear();
      this.tickHitTier = 0;
    }
    this.banners.ingestEvent(e, world);
    switch (e.type) {
      case 'player_shot_fired': {
        // Phantom Echo volleys leave from the hologram, so the plane's nozzles stay dark.
        if (e.kind === 'echo') break;
        const level = e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 1);
        const pProgress = world?.players[e.pilot]?.pIconsInTier ?? 0;
        this.triggerMuzzle(e.pilot, e.weapon, level, pProgress);
        break;
      }
      case 'enemy_hit': {
        const uid = e.value > 0 ? e.value : world ? nearestEnemyUid(world, e.xFx, e.yFx) : -1;
        if (uid > 0) this.hitFlashMap.set(uid, HIT_FLASH_TICKS);
        const tier = this.eventTier(e, world);
        if (tier > this.tickHitTier) this.tickHitTier = tier;
        // Cap: one weapon-tinted burst per enemy per tick (multi-lane beams hit many times).
        if (uid > 0) {
          if (this.hitBurstUids.has(uid)) break;
          this.hitBurstUids.add(uid);
        }
        if (e.armored) {
          this.spawnSparks(
            x,
            y,
            Math.max(2, (HIT_SPARKS_BY_TIER[tier - 1] ?? 1) + 1),
            1.8 + 0.25 * tier,
            10,
            false,
            RUNTIME_COLORS.ricochetSpark.color,
            RUNTIME_COLORS.ricochetHot.color,
          );
          break;
        }
        const isFlamer = e.weapon.includes('flamer');
        const isBeam = !isFlamer && e.weapon.includes('beam');
        const isFlame = !isFlamer && e.weapon.includes('flame');
        const isSeeker = e.weapon.includes('seeker');
        const isChakram = e.weapon.includes('chakram');
        const isSpread = e.weapon.includes('spread');
        const [color, hot] = isFlamer
          ? [RUNTIME_COLORS.sparkFlamer.color, RUNTIME_COLORS.sparkFlamerHot.color]
          : isBeam
            ? [RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color]
            : isFlame
              ? [RUNTIME_COLORS.sparkTorch.color, RUNTIME_COLORS.sparkTorchCrest.color]
              : isSeeker
                ? [RUNTIME_COLORS.sparkSeeker.color, RUNTIME_COLORS.sparkSeekerHot.color]
                : isChakram
                  ? [RUNTIME_COLORS.sparkChakram.color, RUNTIME_COLORS.sparkChakramHot.color]
                  : isSpread
                    ? [RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.spark.color]
                    : [-1, -1];
        const hitSparkCount = V8_HIT_SPARKS_BY_TIER[tier - 1] ?? 3;
        this.spawnSparks(x, y, hitSparkCount, 1.6 + 0.2 * tier, 8, false, color, hot);
        if (e.kind === 'ground' && this.living.sampleSurface(x, y, scrollPx) === 'water' && (e.tick + Math.round(x)) % 3 === 0) {
          this.spawnWaterFx('splash_sm', x + this.srand() * 4, y + this.srand() * 3, 6, 8, 12, scrollPx);
        }
        // Weapon-specific L5 impact/burn corona scaled by tier (zero L4 cost); compact hit-sparks never compete with L6 bullets.
        const tierScale = 0.68 + 0.08 * tier;
        if (isFlamer) {
          const lastTick = uid > 0 ? this.flamerBurnLastTick.get(uid) : undefined;
          if (lastTick === undefined || e.tick - lastTick >= FLAMER_BURN_CORONA_THROTTLE_TICKS) {
            if (uid > 0) {
              this.flamerBurnLastTick.set(uid, e.tick);
            }
            this.spawnFrames(V8_FLAMER_CROWN_LO_IDS, x, y, 2, Math.min(1, tierScale));
          }
        } else if (isBeam) {
          this.spawnFrames(V8_BEAM_HIT_FRAMES, x, y, 2, 1);
        } else if (isFlame) {
          this.spawnFrames(V8_HIT_FLASH_IDS, x, y, 2, 1);
        } else if (isSpread) {
          this.spawnFrames(V8_HIT_FLASH_IDS, x, y, 2, 1);
        } else if (isSeeker) {
          this.spawnFrames(V8_SEEKER_HIT_FRAMES, x, y, 2, 1);
        } else if (isChakram) {
          this.spawnFrames(V8_CHAKRAM_SAW_IDS, x, y, 2, 1);
        }
        break;
      }
      case 'enemy_destroyed': {
        const fallbackStage = sizeToStage(e.size);
        const ground = e.kind === 'ground';
        const killTier = Math.max(e.chain, this.tickHitTier);
        const rawScale = killTier >= 1 ? (KILL_SPARK_SCALE_BY_TIER[tierOf(killTier) - 1] ?? 1) : 1;
        const sparkScale = this.settings.reducedFlash ? Math.min(1.15, rawScale) : rawScale;
        const groundScroll = ground ? scrollPx : null;
        const dead = this.living.resolveDeadEnemy(e, world);
        const profile = resolveV8KillProfile(dead?.enemyId, fallbackStage);
        const stage = profile.mainStage;
        const blastDelay = profile.deathFlashTicks;
        if (blastDelay > 0 && dead) {
          const rot =
            ROTATING_ENEMIES.has(dead.enemyId) && (dead.vx !== 0 || dead.vy !== 0)
              ? Math.atan2(dead.vy, dead.vx) - Math.PI * 0.5
              : 0;
          this.spawnDeathFlash(dead.enemyId, x, y, rot, groundScroll, blastDelay);
        }
        // Primary bounds-matched explosion (starts right after the 1–2 tick death silhouette flash)
        this.spawnExplosion(stage, x, y, blastDelay, groundScroll, sparkScale);
        // Staggered chain blasts across medium/large/huge unit bounds & destructible structures
        for (const cb of profile.chainBlasts) {
          const cSpec = resolveExplosionSpec(cb.stage);
          const ce = claimSlot(this.explosions);
          ce.active = true;
          ce.x = x + cb.dx + Math.round(this.srand() * 3);
          ce.y = y + cb.dy + Math.round(this.srand() * 3);
          ce.stage = cb.stage;
          ce.delayTicks = blastDelay + cb.delay;
          ce.ageTicks = 0;
          ce.frames = cSpec.frames;
          ce.scale = cSpec.scale;
          ce.ticksPerFrame = cSpec.ticksPerFrame;
          ce.groundAnchored = ground;
          ce.scrollAtSpawnPx = scrollPx;
        }
        if (profile.extraTrauma > 0) {
          this.addShake(profile.extraTrauma);
        }
        if (ground) {
          const res = this.living.handleGroundDestroyed(e, world, x, y, scrollPx, dead);
          if (res.spawnCrater) {
            // Deterministic variant by kill position parity (no extra RNG draw, so later VFX rolls stay unchanged).
            const craterId = resolveV8CraterId(stage, res.huskKind !== 'none', this.rand(), Math.round(x) + Math.round(y));
            const burn = profile.structureEruption ? 300 : stage === 'large' ? 240 : stage === 'medium' ? 200 : 140;
            this.spawnDecal(craterId, x, y, scrollPx, burn, false, 3600);
          } else if (res.surface === 'water') {
            const slickId = resolveV8WaterSlickId(stage);
            this.spawnDecal(slickId, x, y, scrollPx, stage === 'large' ? 120 : 0, true, 3600);
          }
        }
        if (profile.debrisCount > 0) {
          const shardKinds: readonly DebrisKind[] = ['armor_plate', 'girder', 'hull_shard', 'turret_cap'];
          for (let i = 0; i < profile.debrisCount; i++) {
            const ang = (i / profile.debrisCount) * Math.PI * 2 + this.srand() * 0.45;
            const spd = (stage === 'large' ? 1.65 : 1.15) + this.rand() * 1.4;
            this.spawnDebris(
              shardKinds[i % shardKinds.length]!,
              x + this.srand() * (profile.structureEruption ? 8 : 4),
              y + this.srand() * (profile.structureEruption ? 8 : 4),
              Math.cos(ang) * spd,
              Math.sin(ang) * spd - (profile.structureEruption ? 0.55 : 0.35),
              this.srand() * 0.25,
              28 + Math.round(this.rand() * 16),
              V03_LIVING.huskRim,
              groundScroll,
              1,
            );
          }
        }
        if (profile.shockwave) {
          this.spawnShockwave(x, y, groundScroll);
        }
        if (profile.structureEruption) {
          // Extra fiery plume smoke & hot embers erupting from destroyed fuel depots, bunkers, and hangars
          this.spawnSparks(x, y, Math.round(14 * sparkScale), 2.8, 28, false);
          for (let si = 0; si < 3; si++) {
            this.spawnSmokePuff(
              x + this.srand() * 10,
              y + this.srand() * 8,
              this.srand() * 0.22,
              -0.45 - this.rand() * 0.25,
              12,
              0.65,
              si === 0 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
              34,
              scrollPx,
            );
          }
        }
        if (e.value > 0) {
          const label = `+${e.value}`;
          const pos = placeScoreCallout(x, y, label, world, this.callouts, 10, 1);
          this.spawnCallout(label, RUNTIME_COLORS.calloutScore.color, pos.x, pos.y);
        }
        break;
      }
      case 'boss_hardpoint_destroyed': {
        this.spawnExplosion('large', x, y);
        const shardKinds: readonly DebrisKind[] = ['armor_plate', 'girder', 'hull_shard', 'turret_cap'];
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + this.srand() * 0.35;
          const spd = 1.6 + this.rand() * 1.4;
          this.spawnDebris(
            shardKinds[i % shardKinds.length]!,
            x,
            y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd - 0.3,
            this.srand() * 0.3,
            32 + Math.round(this.rand() * 14),
            V03_LIVING.huskRim,
            null,
            1,
          );
        }
        this.spawnShockwave(x, y, null);
        if (e.value > 0) {
          const label = `+${e.value}`;
          const pos = placeScoreCallout(x, y, label, world, this.callouts, 14, 1);
          this.spawnCallout(label, RUNTIME_COLORS.calloutScore.color, pos.x, pos.y);
        }
        break;
      }
      case 'boss_armor_broken':
        this.spawnExplosion('medium', x, y);
        this.addShake(0.3);
        this.living.handleBossArmorBroken(x, y, e.value);
        break;
      case 'boss_defeated': {
        this.living.handleBossDefeated(e, world, x, y);
        break;
      }
      case 'boss_attack_cue':
        this.living.handleBossAttackCue(e, world);
        break;
      case 'boss_wind_cue':
        this.living.handleBossWindCue(e);
        break;
      case 'boss_warning':
        // Live entry timing is owned solely by ArcadeBannerSystem. Bound the event-only fallback too.
        if (!world?.boss.active) {
          this.spawnCallout('BOSS WARNING', RUNTIME_COLORS.calloutWarning.color, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 20, true, BOSS_WARNING_TICKS);
        }
        break;
      case 'shield_shatter':
        this.spawnRing('shatter', x, y, ((world?.players[e.pilot]?.combatStats.systemFlags ?? 0) & SYS_FLAG.REACTIVE_ARMOR)
          ? SYSTEM_MODULE_PARAMS.reactiveArmorRadiusFx / FX_SCALE : SHATTER_RING_RADIUS_PX);
        this.spawnSparks(x, y, 10, 2.4, 14, true);
        this.addShake(0.22);
        break;
      case 'shield_ready':
        this.spawnCallout('SHIELD READY', RUNTIME_COLORS.calloutShield.color, x, y - 18);
        break;
      case 'extend_awarded':
        this.spawnCallout('EXTEND!', RUNTIME_COLORS.calloutExtend.color, x || PLAYFIELD_W / 2, (y || PLAYFIELD_H / 2) - 20);
        break;
      // A deathbomb also emits bomb_detonated with the actual charge type and position.
      case 'bomb_detonated': {
        // The sim emits `standard`, `split` (a half-charge) or `carpet` (a Carpet Run, whose blasts arrive as
        // `aoe_pulse` `carpet_blast`).
        if (e.kind !== 'carpet') {
          this.spawnRing('bomb', x, y, e.kind === 'split' ? SYSTEM_MODULE_PARAMS.splitBlastRadiusFx / FX_SCALE : BOMB_RING_RADIUS_PX);
        }
        this.triggerBombFlash();
        this.addShake(0.55);
        this.living.handleBombBlast(x, y, scrollPx, world);
        break;
      }
      case 'evolution_proc': {
        if (e.kind === 'arc_chain') {
          const hasFrom = e.fromXFx !== 0 || e.fromYFx !== 0;
          const fromX = hasFrom ? e.fromXFx / FX_SCALE : x;
          const fromY = hasFrom ? e.fromYFx / FX_SCALE : Math.max(0, y - 18);
          this.spawnArcBolt(e.pilot, fromX, fromY, x, y);
          this.spawnSparks(x, y, 2, 1.5, 8, false, RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color);
        } else if (e.kind === 'flak_burst') {
          this.spawnFrames(X2_V8_SPREAD_BURST_FRAMES, x, y, 2, 1);
          this.spawnSparks(x, y, 2, 2.0, 10, false, RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.sparkHot.color);
        } else {
          this.spawnOverhaulProc(e, x, y);
        }
        break;
      }
      case 'sector_start':
        this.triggerHitboxCalibration(0);
        this.triggerHitboxCalibration(1);
        break;
      case 'avionics_activated': {
        const reduced = this.settings.reducedFlash;
        if (e.kind === 'afterburner') {
          this.spawnPowerRing('power_step', x, y, 14, 8, RUNTIME_COLORS.aegisCobaltHi.color, 0, e.pilot);
          this.spawnSparks(x, y + 8, reduced ? 3 : 6, 2.2, 10, false, RUNTIME_COLORS.aegisCobaltHi.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'stasis') {
          const r = SYSTEM_MODULE_PARAMS.stasisRadiusFx / FX_SCALE;
          this.spawnPowerRing('power_step', x, y, r, 12, RUNTIME_COLORS.stasisRing.color, 0, e.pilot, 6);
          this.spawnSparks(x, y, reduced ? 4 : 8, 2.0, 12, false, RUNTIME_COLORS.stasisRing.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'echo') {
          this.spawnPowerRing('power_step', x, y, 18, 10, RUNTIME_COLORS.echoHologram.color, 0, -1, 4);
          this.spawnSparks(x, y, reduced ? 3 : 6, 1.8, 10, false, RUNTIME_COLORS.echoHologram.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'hijack') {
          this.spawnPowerRing('power_step', x, y, 16, 10, RUNTIME_COLORS.hijackTether.color, 0, -1, 4);
          this.spawnSparks(x, y, reduced ? 4 : 7, 2.0, 11, false, RUNTIME_COLORS.hijackTether.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'hijack_ram') {
          this.spawnPowerRing('power_step', x, y, 22, 10, RUNTIME_COLORS.hijackTether.color, 0, -1, 5);
          this.spawnSparks(x, y, reduced ? 4 : 8, 2.4, 12, false, RUNTIME_COLORS.hijackTether.color, RUNTIME_COLORS.sparkHot.color);
        }
        break;
      }
      case 'wingman_fired':
        if (e.kind === 'point_defense') {
          this.spawnSparks(x, y + 16, 2, 1.2, 6, false, RUNTIME_COLORS.droneFocusGlow.color, RUNTIME_COLORS.sparkHot.color);
        }
        break;
      case 'aoe_pulse': {
        const radiusPx = e.kind === 'carpet_blast' ? SYSTEM_MODULE_PARAMS.carpetRadiusFx / FX_SCALE : e.value > 0 ? e.value : 24;
        let ringColor: number = RUNTIME_COLORS.flamerRing.color;
        let sparkColor: number = RUNTIME_COLORS.sparkFlamer.color;
        let sparkHot: number = RUNTIME_COLORS.sparkFlamerHot.color;
        let sparkCount = 5;
        if (e.kind === 'volt_blast') {
          ringColor = RUNTIME_COLORS.sparkSpread.color;
          sparkColor = RUNTIME_COLORS.sparkSpread.color;
          sparkHot = RUNTIME_COLORS.sparkHot.color;
          sparkCount = 5;
        } else if (e.kind === 'carpet_blast') {
          // Carpet Run blast: one ring per step, including the first blast.
          ringColor = RUNTIME_COLORS.bombRing.color;
          sparkColor = RUNTIME_COLORS.bombRingWarm.color;
          sparkHot = RUNTIME_COLORS.sparkHot.color;
          sparkCount = 6;
          this.addShake(0.12);
        }
        this.spawnAoePulseRing(x, y, radiusPx, ringColor);
        this.spawnSparks(x, y, sparkCount, 2.0, 10, false, sparkColor, sparkHot);
        break;
      }
      case 'graze':
        this.spawnSparks(x, y, 3, 1.6, 9, true);
        break;
      case 'player_death':
        this.spawnExplosion('large', x, y);
        this.addShake(0.5);
        break;
      case 'pickup_collected':
        if (e.kind === 'medal' && e.value > 0) {
          const label = `+${e.value}`;
          const pos = placeScoreCallout(x, y, label, world, this.callouts, 8, 1);
          this.spawnCallout(label, RUNTIME_COLORS.calloutScore.color, pos.x, pos.y);
        }
        break;
      case 'power_pickup': {
        const surplus = e.kind === 'surplus';
        if (surplus) {
          this.spawnPowerRing('power_step', x, y, 18, 12, RUNTIME_COLORS.powerRing.color, 0, e.pilot);
          this.spawnSparks(x, y, POWER_SURPLUS_SPARKS, 2.0, 14, false, RUNTIME_COLORS.powerRing.color, RUNTIME_COLORS.powerSpark.color);
          const pts = e.value > 0 ? e.value : 1000;
          this.spawnPowerCallout(`OVERCHARGE +${pts}!`, RUNTIME_COLORS.calloutPower.color, x, y, POWER_STEP_CALLOUT_TICKS, 1.25);
        } else {
          const ringColor = e.kind === 'substep_near' ? RUNTIME_COLORS.powerRingHi.color : RUNTIME_COLORS.powerRing.color;
          this.spawnPowerRing('power_step', x, y, POWER_STEP_RING_R, POWER_STEP_RING_TICKS, ringColor, 0, e.pilot);
          this.spawnSparks(x, y, POWER_STEP_SPARKS, 1.8, 12, false, RUNTIME_COLORS.powerRing.color, RUNTIME_COLORS.powerSpark.color);
          this.spawnPowerCallout('POWER +1!', RUNTIME_COLORS.calloutPower.color, x, y, POWER_STEP_CALLOUT_TICKS, 1);
        }
        break;
      }
      case 'weapon_level_up': {
        const level = tierOf(e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 2));
        const maxLvl = world?.rules.maxWeaponLevel ?? 6;
        const max = e.kind === 'max' || level >= maxLvl;
        const weaponStr = e.weapon || world?.players[e.pilot]?.weaponId || '';
        const [weaponHue, weaponHot] = weaponAccentColors(weaponStr);
        if (max) {
          this.spawnPowerRing('power_max', x, y, MAX_POWER_RING_R, MAX_POWER_RING_TICKS, weaponHue, 0, -1, LEVEL_UP_RING_START_R);
          this.spawnPowerRing(
            'power_max',
            x,
            y,
            MAX_POWER_RING_R + 6,
            MAX_POWER_RING_TICKS,
            RUNTIME_COLORS.powerRing.color,
            6,
            -1,
            LEVEL_UP_RING_START_R,
          );
          this.spawnPowerRing('power_aura', x, y, MAX_AURA_RING_R, MAX_AURA_TICKS, RUNTIME_COLORS.maxAura.color, 0, e.pilot);
          const halfSparks = MAX_POWER_SPARKS >> 1;
          this.spawnSparks(x, y, halfSparks, 2.7, 22, false, weaponHue, weaponHot);
          this.spawnSparks(
            x,
            y,
            MAX_POWER_SPARKS - halfSparks,
            2.4,
            20,
            false,
            RUNTIME_COLORS.powerRing.color,
            RUNTIME_COLORS.powerSpark.color,
          );
          this.spawnPowerCallout('MAX POWER!', RUNTIME_COLORS.calloutMax.color, x, y, MAX_POWER_CALLOUT_TICKS, 2);
          this.addShake(MAX_POWER_TRAUMA);
        } else {
          const lvIdx = Math.max(0, level - 2);
          const ringR = LEVEL_UP_RING_R + LEVEL_UP_RING_STEP_R * lvIdx;
          const sparkCount = LEVEL_UP_SPARKS + 4 * lvIdx;
          this.spawnPowerRing('power_level', x, y, ringR, LEVEL_UP_RING_TICKS, weaponHue, 0, -1, LEVEL_UP_RING_START_R);
          this.spawnPowerRing(
            'power_level',
            x,
            y,
            ringR - 6,
            LEVEL_UP_RING_TICKS,
            RUNTIME_COLORS.powerRing.color,
            3,
            -1,
            LEVEL_UP_RING_START_R,
          );
          this.spawnSparks(x, y, sparkCount, 2.2 + 0.12 * lvIdx, 18, false, weaponHue, weaponHot);
          this.spawnPowerCallout(`LV ${level}!`, RUNTIME_COLORS.calloutLevel.color, x, y, LEVEL_UP_CALLOUT_TICKS, 1.5);
          this.addShake(LEVEL_UP_TRAUMA);
        }
        this.pilotFlash[e.pilot] = LEVEL_FLASH_TICKS;
        break;
      }
      case 'weapon_level_down': {
        const level = tierOf(e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 1));
        this.spawnPowerCallout(`LV ${level}`, RUNTIME_COLORS.calloutDown.color, x, y, LEVEL_DOWN_CALLOUT_TICKS);
        for (let i = 0; i < LEVEL_DOWN_SPARKS; i++) {
          const sp = claimSlot(this.sparks);
          sp.active = true;
          sp.ageTicks = 0;
          sp.x = x + (i - 1) * 4;
          sp.y = y;
          sp.vx = this.srand() * 0.4;
          sp.vy = 0.8 + this.rand() * 0.6;
          sp.maxLife = 14;
          sp.life = sp.maxLife;
          sp.color = RUNTIME_COLORS.powerDownSpark.color;
          sp.size = 1;
        }
        break;
      }
      case 'victory_flyoff':
        // Per-pilot tail Mach shock ring is owned exclusively by `VictoryDanceController` on `139 → 140`;
        // never spawn a duplicate center-screen shock ring here!
        this.spawnSparks(x || PLAYFIELD_W / 2, y || 248, 12, 2.4, 16, false, RUNTIME_COLORS.machRing.color, RUNTIME_COLORS.victoryGoldHot.color);
        break;
      case 'beam_cancelled':
        this.spawnSparks(x, y, 5, 1.5, 10, false, RUNTIME_COLORS.aegisCobaltHi.color, RUNTIME_COLORS.sparkHot.color);
        break;
      case 'player_chilled':
        this.spawnSparks(x, y, 6, 1.4, 12, false, RUNTIME_COLORS.cryoRing.color, RUNTIME_COLORS.cryoFrost.color);
        break;
      default:
        break;
    }
  }

  /** Advance every cosmetic effect by one sim tick. Never reads or writes `WorldState`. */
  step(): void {
    this.vfxTick++;
    const muzzles = this.muzzles;
    for (let i = 0; i < muzzles.length; i++) {
      const m = muzzles[i]!;
      if (!m.active) continue;
      m.ticks--;
      if (m.ticks <= 0) m.active = false;
    }
    if (this.pilotFlash[0] > 0) this.pilotFlash[0]--;
    if (this.pilotFlash[1] > 0) this.pilotFlash[1]--;
    if (this.hitboxPulse[0] > 0) this.hitboxPulse[0]--;
    if (this.hitboxPulse[1] > 0) this.hitboxPulse[1]--;
    if (this.hitFlashMap.size > 0) {
      for (const [uid, t] of this.hitFlashMap) {
        if (t <= 1) this.hitFlashMap.delete(uid);
        else this.hitFlashMap.set(uid, t - 1);
      }
    }
    const explosions = this.explosions;
    for (let i = 0; i < explosions.length; i++) {
      const e = explosions[i]!;
      if (!e.active) continue;
      if (e.delayTicks > 0) {
        e.delayTicks--;
        continue;
      }
      e.ageTicks++;
      if (e.ageTicks >= e.frames.length * e.ticksPerFrame) e.active = false;
    }
    const coronas = this.coronas;
    for (let i = 0; i < coronas.length; i++) {
      const c = coronas[i]!;
      if (!c.active) continue;
      if (c.delayTicks > 0) {
        c.delayTicks--;
        continue;
      }
      c.ageTicks++;
      if (c.ageTicks >= c.frames.length * c.ticksPerFrame) c.active = false;
    }
    const sparks = this.sparks;
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i]!;
      if (!s.active) continue;
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.9;
      s.vy *= 0.9;
      s.life--;
      s.ageTicks++;
      if (s.life <= 0) s.active = false;
    }
    const rings = this.rings;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      if (!r.active) continue;
      if (r.delayTicks > 0) {
        r.delayTicks--;
        continue;
      }
      r.ageTicks++;
      if (r.ageTicks >= r.maxTicks) r.active = false;
    }
    const callouts = this.callouts;
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i]!;
      if (!c.active) continue;
      c.ageTicks++;
      if (!c.banner && (c.ageTicks & 1) === 0) c.y -= 1;
      if (c.ageTicks >= c.maxTicks) c.active = false;
    }
    const decals = this.decals;
    for (let i = 0; i < decals.length; i++) {
      const d = decals[i]!;
      if (!d.active) continue;
      d.ageTicks++;
      if (d.ageTicks >= d.maxTicks) d.active = false;
    }
    const shockwaves = this.shockwaves;
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i]!;
      if (!sw.active) continue;
      sw.ageTicks++;
      if (sw.ageTicks >= sw.maxTicks) sw.active = false;
    }
    const deathFlashes = this.deathFlashes;
    for (let i = 0; i < deathFlashes.length; i++) {
      const df = deathFlashes[i]!;
      if (!df.active) continue;
      df.ageTicks++;
      if (df.ageTicks >= df.maxTicks) df.active = false;
    }
    const debris = this.debris;
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i]!;
      if (!d.active) continue;
      d.x += d.vx;
      d.y += d.vy;
      d.vx *= 0.96;
      d.vy = d.vy * 0.96 + 0.04;
      d.rotation += d.vRot;
      d.ageTicks++;
      if (d.ageTicks >= d.maxTicks) d.active = false;
    }
    const smokePuffs = this.smokePuffs;
    for (let i = 0; i < smokePuffs.length; i++) {
      const p = smokePuffs[i]!;
      if (!p.active) continue;
      p.x += p.vx;
      p.y += p.vy;
      p.ageTicks++;
      const t = p.ageTicks / p.maxTicks;
      p.radius = p.maxRadius * (0.35 + 0.65 * Math.min(1, t));
      if (p.ageTicks >= p.maxTicks) p.active = false;
    }
    const waterFx = this.waterFx;
    for (let i = 0; i < waterFx.length; i++) {
      const w = waterFx[i]!;
      if (!w.active) continue;
      w.ageTicks++;
      const t = Math.min(1, w.ageTicks / w.maxTicks);
      if (w.kind === 'geyser') {
        // Rise briskly to peak height, then collapse back into spray.
        const arc = Math.sin(t * Math.PI);
        w.height = w.maxHeight * arc;
        w.radius = w.maxRadius * (0.4 + 0.6 * t);
      } else {
        const eased = 1 - (1 - t) * (1 - t);
        w.radius = Math.max(2, w.maxRadius * eased);
      }
      if (w.ageTicks >= w.maxTicks) w.active = false;
    }
    const casings = this.casings;
    for (let i = 0; i < casings.length; i++) {
      const c = casings[i]!;
      if (!c.active) continue;
      c.x += c.vx;
      c.y += c.vy;
      c.vx *= 0.94;
      c.vy = c.vy * 0.94 + 0.06;
      c.rotation += c.vRot;
      c.ageTicks++;
      if (c.ageTicks >= c.maxTicks) c.active = false;
    }
    const steamArcs = this.steamArcs;
    for (let i = 0; i < steamArcs.length; i++) {
      const a = steamArcs[i]!;
      if (!a.active) continue;
      if (a.kind === 'steam_jet') {
        a.x += a.vx * 0.25;
        a.y += a.vy * 0.25;
        a.endX += a.vx;
        a.endY += a.vy;
      }
      a.ageTicks++;
      if (a.ageTicks >= a.maxTicks) a.active = false;
    }
    const enemyMuzzles = this.enemyMuzzles;
    for (let i = 0; i < enemyMuzzles.length; i++) {
      const m = enemyMuzzles[i]!;
      if (!m.active) continue;
      m.ageTicks++;
      if (m.ageTicks >= m.maxTicks) m.active = false;
    }
    const arcBolts = this.arcBolts;
    for (let i = 0; i < arcBolts.length; i++) {
      const b = arcBolts[i]!;
      if (!b.active) continue;
      b.ageTicks++;
      if (b.ageTicks >= b.maxTicks) b.active = false;
    }
    const seekerTrails = this.seekerTrails;
    for (let i = 0; i < seekerTrails.length; i++) {
      const st = seekerTrails[i]!;
      if (!st.active) continue;
      st.x += st.vx;
      st.y += st.vy;
      st.ageTicks++;
      if (st.ageTicks >= st.maxTicks) st.active = false;
    }
    this.living.step();
    this.banners.step();
    if (this.bombFlashAlpha > 0) {
      const max = getBombFlashMaxAlpha(this.settings.reducedFlash);
      this.bombFlashAlpha = Math.max(0, this.bombFlashAlpha - max / BOMB_FLASH_TICKS);
    }
    // Shake: always draw two VFX samples so the stream is independent of the shake setting.
    const jx = this.srand();
    const jy = this.srand();
    const amp = MAX_SHAKE_PX * this.shakeTrauma * this.shakeTrauma * getShakeMultiplier(this.settings.screenShake);
    this.shakeX = Math.round(jx * amp) || 0; // normalize -0
    this.shakeY = Math.round(jy * amp) || 0;
    this.shakeTrauma = Math.max(0, this.shakeTrauma - SHAKE_DECAY_PER_TICK);
  }

  /** Current explosion frame sprite (null while delayed). */
  static explosionFrame(e: Readonly<ExplosionFx>): SpriteId | null {
    if (!e.active || e.delayTicks > 0) return null;
    const i = Math.min(e.frames.length - 1, Math.floor(e.ageTicks / e.ticksPerFrame));
    return e.frames[i] ?? null;
  }

  /**
   * On-screen y of a terrain-locked effect (crater decal / ground explosion) spawned at
   * `y` when the terrain had scrolled `scrollAtSpawnPx`, drawn at interpolated terrain
   * scroll `scrollPx` (the SAME value `L0_Terrain` uses this frame).
   */
  static groundAnchoredY(y: number, scrollAtSpawnPx: number, scrollPx: number): number {
    return y + (scrollPx - scrollAtSpawnPx);
  }

  /** On-screen y of an explosion at interpolated terrain scroll `scrollPx`. */
  static explosionScreenY(e: Readonly<ExplosionFx>, scrollPx: number): number {
    return e.groundAnchored ? VfxSystem.groundAnchoredY(e.y, e.scrollAtSpawnPx, scrollPx) : e.y;
  }

  /** Ring radius / alpha at its current age. */
  static ringState(r: Readonly<RingFx>): { radius: number; alpha: number } {
    const t = Math.min(1, r.ageTicks / r.maxTicks);
    const eased = 1 - (1 - t) * (1 - t);
    const startR = r.startRadius > 0 ? r.startRadius : 0;
    return { radius: Math.max(2, Math.round(startR + (r.maxRadius - startR) * eased)), alpha: 1 - t * t };
  }

  activeCount(): number {
    let n = this.hitFlashMap.size + this.living.activeHuskCount();
    for (const [pool] of this.pools) for (const slot of pool) if (slot.active) n++;
    return n;
  }
}

function weaponToMuzzleKind(weapon: string): MuzzleKind {
  if (weapon.includes('flamer')) return 'flamer';
  if (weapon.includes('beam')) return 'beam';
  if (weapon.includes('flame')) return 'flame';
  if (weapon.includes('seeker')) return 'seeker';
  if (weapon.includes('chakram')) return 'chakram';
  return 'spread';
}

/** Owning weapon of each v0.7/Roster v2 `evolution_proc` kind (tints the burst when `e.weapon` is empty). */
const OVERHAUL_PROC_WEAPON: Readonly<Record<string, string>> = {
  flak_burst: 'wpn_spread',
  cinder_burst: 'wpn_flame',
  slag_anchor: 'wpn_flame',
  plasma_burst: 'wpn_flame',
  rail_slug: 'wpn_beam',
  tesla_node: 'wpn_beam',
  prism_refract: 'wpn_beam',
  crown_nova: 'wpn_flamer',
  supernova_split: 'wpn_flamer',
  solar_flare: 'wpn_flamer',
  focus_array: 'wpn_seeker',
  brake_snap: 'wpn_seeker',
  volt_overdrive: 'wpn_seeker',
  pod_cutter: 'wpn_seeker',
  glaive_guillotine: 'wpn_chakram',
  apex_saw: 'wpn_chakram',
  chakram_catch: 'wpn_chakram',
  chakram_relay: 'wpn_chakram',
  chakram_miss: 'wpn_chakram',
};

function weaponAccentColors(weapon: string): readonly [number, number] {
  if (weapon.includes('flamer')) return [RUNTIME_COLORS.flamerRing.color, RUNTIME_COLORS.sparkFlamerHot.color];
  if (weapon.includes('beam')) return [RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color];
  if (weapon.includes('flame')) return [RUNTIME_COLORS.torchRing.color, RUNTIME_COLORS.sparkTorchCrest.color];
  if (weapon.includes('seeker')) return [RUNTIME_COLORS.sparkSeeker.color, RUNTIME_COLORS.sparkSeekerHot.color];
  if (weapon.includes('chakram')) return [RUNTIME_COLORS.sparkChakram.color, RUNTIME_COLORS.sparkChakramHot.color];
  if (weapon.includes('spread')) return [RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.sparkHot.color];
  return [RUNTIME_COLORS.levelRingEmerald.color, RUNTIME_COLORS.powerSpark.color];
}

function sizeToStage(size: SimEventSize): ExplosionStage {
  return size;
}

function nearestEnemyUid(world: Readonly<WorldState>, xFx: number, yFx: number): number {
  const maxD = 24 * FX_SCALE;
  let best = -1;
  let bestD = maxD * maxD;
  for (const en of world.pools.enemies) {
    if (!en.active) continue;
    const dx = en.x - xFx;
    const dy = en.y - yFx;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = en.uid;
    }
  }
  return best;
}
