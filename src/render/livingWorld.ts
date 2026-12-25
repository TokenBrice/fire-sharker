/**
 * Fire Sharker v0.3 — Headless Living World & Kinetic Aftermath System (Approach E).
 *
 * Pure read-only observer of `WorldState` and `SimEventRing` (zero PixiJS, zero DOM,
 * zero mutation of any simulation object). Every cosmetic random roll flows strictly
 * through the injected `VfxSystem.rng` sink — never `Math.random()` and never `world.rng`.
 *
 * Uses clean semantic effect kinds (`HuskKind`, `DebrisKind`, `WaterFxKind`, `SteamArcKind`)
 * so Wave 1 compiles and runs standalone without referencing Wave 2 `SpriteId`s.
 */
import { BOSSES } from '@content/bosses';
import { PLANE_HULLS } from '@content/planeHulls';
import type { AltitudeLayer, BossDef, BossId, EnemyId, EnemyPathKind } from '@content/types';
import {
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import type { SimEvent, SimEventSize } from '@sim/state/events';
import type { EnemySlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { BIOME_THEMES, biomeForSector } from './biomes';
import { BOSS_S1_CHAIN_BLAST_POINTS, getBossVisualSpec, type BossVisualSpec } from './bossVisuals';
import { computeBossScarTier, computeSplitHulkAlpha } from './bossVisualsCore/overlay';
import { FX, PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from './palette';
import { bankSideScale, type BankIdx } from './sprites/bakery/weaponPlanes';
import { v8JetAttachments } from './sprites/v8PlaneRigs';
import type {
  SurfaceKind,
  TerrainBridgeAnchor,
  TerrainCanopyStamp,
  TerrainSurfaceSampler,
} from './terrain/types';

// ─────────────────────────────────────────────────────────────────────────────
// Semantic Effect Kinds & Data Contracts
// ─────────────────────────────────────────────────────────────────────────────

export type HuskKind =
  | 'none'
  | 'husk_tank_light'
  | 'husk_tank_heavy'
  | 'husk_bunker'
  | 'husk_depot'
  | 'husk_convoy'
  | 'husk_coastal_battery'
  | 'husk_rail_car'
  | 'husk_heavy_crawler'
  | 'husk_desert_bunker'
  | 'husk_desert_convoy'
  | 'husk_radar_spire'
  | 'husk_turret_grid'
  | 'husk_citadel_flak'
  | 'husk_heavy_landship'
  | 'husk_destructible_hangar'
  | 'husk_destructible_bridge'
  | 'enemy_classic_heavy_tank_husk';

export type ActiveHuskKind = Exclude<HuskKind, 'none'>;

export type DebrisKind = 'girder' | 'armor_plate' | 'hull_shard' | 'turret_cap';

export type WaterFxKind = 'geyser' | 'ripple' | 'slag_splash' | 'splash_sm';

export type SteamArcKind = 'steam_jet' | 'electric_arc';

export type ShutterPose = 'closed' | 'half' | 'open';

export type PilotBankIndex = -2 | -1 | 0 | 1 | 2;

export type BossScarTier = 0 | 1 | 2 | 3;
export { computeBossScarTier, computeSplitHulkAlpha, SPLIT_HULK_FADE_START_AGE, SPLIT_HULK_FADE_END_AGE } from './bossVisualsCore/overlay';

export type BossWreckPhase = 'inactive' | 'seizure' | 'chain_detonation' | 'implosion' | 'split_hulk';

export interface HuskFx {
  active: boolean;
  /** `'none'` only for v0.8 per-enemy wrecks of enemies without a shared husk kind. */
  kind: HuskKind;
  /** v0.8: enemy that left the husk, for its own wreck sprite; `null` otherwise. */
  enemyId: string | null;
  /** v0.8: wreck going down in water (fades out, no smoke). */
  sinking: boolean;
  x: number;
  y: number;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
  smokePhase: number;
}

export interface DebrisFx {
  active: boolean;
  kind: DebrisKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  scale: number;
  color: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export interface SmokePuffFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  /** Strictly `<= 0.40` (Toaplan Palette Law / v0.3 ground smoke cap). */
  alpha: number;
  color: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export interface WaterFx {
  active: boolean;
  kind: WaterFxKind;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  height: number;
  maxHeight: number;
  color: number;
  foamColor: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export interface CasingFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  color: number;
  ageTicks: number;
  maxTicks: number;
}

export interface SteamArcFx {
  active: boolean;
  kind: SteamArcKind;
  x: number;
  y: number;
  endX: number;
  endY: number;
  vx: number;
  vy: number;
  width: number;
  color: number;
  coreColor: number;
  ageTicks: number;
  maxTicks: number;
}

export interface EnemyMuzzleFlashFx {
  active: boolean;
  x: number;
  y: number;
  /** Unit firing direction vector. */
  dirX: number;
  dirY: number;
  ageTicks: number;
  /** Strictly `<= 4` ticks (brief amber flash at barrel tip). */
  maxTicks: number;
  /** True for heavy salvos / heavy units (selects large v0.8 3-frame muzzle sprite). */
  large?: boolean;
}

export interface RecoilState {
  /** Unit recoil direction (`-normalizedBulletVelocity`). */
  dirX: number;
  dirY: number;
  /** Current pixel offset (starts at `4 px`, decays linearly over `6` ticks). */
  offsetX: number;
  offsetY: number;
  remainingTicks: number;
  maxTicks: number;
}

export interface ContrailNode {
  active: boolean;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  alpha: number;
}

export interface ContrailRibbon {
  readonly nodes: readonly ContrailNode[];
  head: number;
  activeCount: number;
}

export interface FreightTrainState {
  active: boolean;
  /** Logical X center in the Sector 1 dual-track rail corridor (`212..232`). */
  x: number;
  /** Locomotive world-Y coordinate (logical px). Screen Y = `scrollPx + PLAYFIELD_H - worldY`. */
  worldY: number;
  /** Consist count: 1 locomotive + 3 armored flatcars = 4. */
  cars: number;
  /** Continuous phase counter driving gentle locomotive steam puffs. */
  steamPhase: number;
}

export interface BossCoreLivingState {
  readonly corePartId: string;
  readonly armorGroup: number;
  armorBroken: boolean;
  /** Retraction progress `[0..1]` for this core's blast shutter. */
  shutterOpenT: number;
  shutterAnimRemainingTicks: number;
  alive: boolean;
  uid: number;
}

export interface BossLivingState {
  bossId: string | null;
  layer: AltitudeLayer;
  armorBroken: boolean;
  /** Primary core retraction progress `[0..1]`; animated over 24 ticks by `boss_armor_broken`, steady-state derived from `world.boss`. */
  shutterOpenT: number;
  shutterAnimRemainingTicks: number;
  scarTier: BossScarTier;
  /** Per-core live state supporting both single-core (S1–S3/S5–S6) and dual-core (S4) bosses. */
  readonly cores: BossCoreLivingState[];
  /** Variable-length set of destroyed non-core hardpoint part IDs. */
  readonly wreckedPartIds: Set<string>;
  /** Backwards-compatible 4-slot view synced to the first 4 parts in `spec.parts`. */
  readonly wreckedSockets: [boolean, boolean, boolean, boolean];
  /** Live non-core hardpoint part IDs currently protected by a closed blast shutter (e.g. S3 Ph2+ turrets). */
  readonly shutteredPartIds: Set<string>;
  /** True while an S1-style boss with `lungeExhaust` metadata is in its 48t pre-surge warning or surging forward (`vy > 96`). */
  lungeExhaustActive: boolean;
  /** Remaining ticks of S1 pre-surge lunge exhaust warning (48t on `'charge_warn'` / `'charge_lunge_warning'`). */
  lungeWarningTicks: number;
  /** Last signed S5 crosswind cue direction (`-1` left, `0` none, `+1` right) used as fallback during telegraph if `windForceFx === 0`. */
  lastWindCueSign: -1 | 0 | 1;
  /** Active S6 jet-mode / overdrive visual tier (`0` = standard, `1` = Jet-Mode Ph2, `2` = Overdrive Ph3). */
  jetOverdriveTier: 0 | 1 | 2;
  /** Active boss enrage variant mirrored from `world.boss.enrageVariant` (e.g. S4 twin survivor). */
  enrageVariant: number;
  aliveHardpoints: number;
}

export interface BossWreckState {
  active: boolean;
  bossId: string | null;
  layer: AltitudeLayer;
  phase: BossWreckPhase;
  /** Sequencer age `0..SECTOR_CLEAR_GRACE_TICKS-1`, clocked strictly from `SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks`. */
  ageTicks: number;
  baseX: number;
  baseY: number;
  /** Current rendered anchor including seizure tremble (`0..12`) or downward drift (`82..179`). */
  x: number;
  y: number;
  /** Root keel rotation (`bodyAng1024[0]`) captured on defeat so rotated bosses (e.g. S2 broadside) do not snap upright. */
  rootAng1024: number;
  trembleX: number;
  trembleY: number;
  /** Smooth downward drift driven solely by sequencer ticks during `82..179` (independent of frozen `scrollPx`). */
  driftY: number;
  /** True during ticks `82..179` to reveal the split blackened hulk. */
  showSplitHulk: boolean;
  /** Smooth split-hulk alpha fadeout (`1` across `82..125`, linearly `1 → 0` across `125..155`, `0` for `>= 155`) under the 180t Victory Dance. */
  splitHulkAlpha: number;
  /** Separation gap (px) between port and starboard split hulk halves during `82..179`. */
  splitGapPx: number;
  fullDismantled: boolean;
  readonly wreckedPartIds: Set<string>;
  readonly wreckedSockets: [boolean, boolean, boolean, boolean];
  detonationsFired: number;
  implosionFired: boolean;
}

export interface GroundDestroyedResult {
  readonly surface: SurfaceKind;
  readonly waterKill: boolean;
  readonly slagSplash: boolean;
  readonly spawnCrater: boolean;
  readonly huskKind: HuskKind;
  readonly collapsedBridgeId: number | null;
}

/** Minimal VFX sink implemented by `VfxSystem` (keeps `livingWorld.ts` cleanly acyclic). */
export interface LivingWorldVfxSink {
  rand(): number;
  spawnExplosion(
    stage: 'small' | 'medium' | 'large',
    x: number,
    y: number,
    delayTicks?: number,
    groundScrollPx?: number | null,
    sparkScale?: number,
  ): void;
  spawnSparks(
    x: number,
    y: number,
    count: number,
    speed: number,
    life: number,
    graze: boolean,
    color?: number,
    hotColor?: number,
  ): void;
  spawnDebris(
    kind: DebrisKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    vRot: number,
    maxTicks: number,
    color: number,
    groundScrollPx?: number | null,
    scale?: number,
  ): void;
  spawnSmokePuff(
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxRadius: number,
    alpha: number,
    color: number,
    maxTicks: number,
    groundScrollPx?: number | null,
  ): void;
  spawnWaterFx(
    kind: WaterFxKind,
    x: number,
    y: number,
    maxRadius: number,
    maxHeight: number,
    maxTicks: number,
    groundScrollPx?: number | null,
  ): void;
  spawnCasing(x: number, y: number, vx: number, vy: number, vRot: number, color: number, maxTicks: number): void;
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
  ): void;
  spawnEnemyMuzzle(x: number, y: number, dirX: number, dirY: number, maxTicks?: number, large?: boolean): void;
  spawnBossShockwaveRing(x: number, y: number, maxRadius: number, maxTicks: number, color: number, delayTicks?: number): void;
  spawnCallout(
    text: string,
    color: number,
    x: number,
    y: number,
    banner?: boolean,
    ticks?: number,
    layer?: 'L5_ExplosionsPickups' | 'L8_InWorldHUD',
  ): void;
  addShake(trauma: number): void;
  triggerControlledFlash(maxAlpha: number): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants & Tunables
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_HUSKS = 48;
export const HUSK_MAX_TICKS = 900;
export const HUSK_SMOKE_MAX_ALPHA = 0.7;
export const RECOIL_MAX_PX = 4;
export const RECOIL_DURATION_TICKS = 6;
export const ENEMY_MUZZLE_MAX_TICKS = 3; // strictly <= 4
export const BRIDGE_COLLAPSE_PAD_PX = 34;
export const CANOPY_CHAR_RADIUS_PX = 24;
export const OFFSCREEN_PRUNE_MARGIN_PX = 120;
export const CONTRAIL_NODES = 14;
export const CONTRAIL_DRIFT_PX = 1.15;
export const BANK_HYSTERESIS = 0.15;
export const BANK_SMOOTH_ALPHA = 0.35;
export const BOSS_SHUTTER_ANIM_TICKS = 24;
export const BOSS_LUNGE_WARNING_TICKS = 66;
export const BOSS_IMPLOSION_FLASH_CAP = 0.45;
export const BOSS_IMPLOSION_RING_INNER_R = 72;
export const BOSS_IMPLOSION_RING_OUTER_R = 110;

export const TRAIN_TRACK_X = 220;
export const TRAIN_CARS = 4;
const TRAIN_CAR_SPACING_PX = 28;
const TRAIN_WORLD_DRIFT_PER_TICK = 0.25;
/** World-Y offset past `railStartWorldY` where `railBlend >= 0.8` (`smoothstep(0, 48, 36) = 0.844`). */
const TRAIN_RAIL_ESTABLISHED_OFFSET_PX = 36;
/** Spawn lead past `railStartWorldY` so the locomotive stays on `railBlend >= 0.8` all the way off-screen. */
const TRAIN_RAIL_SPAWN_LEAD_PX = 144;

/** Fallback socket offsets used only when a defeated boss has no registered `BossVisualSpec`. */
const FALLBACK_ARC_OFFSETS: readonly (readonly [number, number])[] = [
  [-24, 14],
  [23, 14],
  [-24, -16],
  [23, -16],
];

/**
 * Default 14-point port→starboard sweeping multi-stage chain-detonation coordinates
 * (re-exported from `BOSS_S1_CHAIN_BLAST_POINTS` for backwards-compatible unit tests).
 */
export const BOSS_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = BOSS_S1_CHAIN_BLAST_POINTS;

// ─────────────────────────────────────────────────────────────────────────────
// Pure Helpers (Zero State, Exported for Renderer & Tests)
// ─────────────────────────────────────────────────────────────────────────────

/** Dry-turf no-op sampler used when no `TerrainSurfaceSampler` is injected. */
export const DEFAULT_TERRAIN_SAMPLER: TerrainSurfaceSampler = {
  sampleSurface(): SurfaceKind {
    return 'turf';
  },
  findBridgeNear(): TerrainBridgeAnchor | null {
    return null;
  },
  queryCanopiesNear(): number {
    return 0;
  },
  observeTimeline(): void {
    // no-op
  },
  reset(): void {
    // no-op
  },
};

/** Map a ground `EnemyId` (S1–S4+) to its semantic charred husk kind. */
export function huskKindForEnemyId(enemyId: EnemyId | (string & {}) | null): HuskKind {
  switch (enemyId) {
    case 'enemy_infantry_squad':
    case 'enemy_gunboat':
    case 'enemy_destroyer':
    case 'enemy_sea_convoy':
      return 'none';
    case 'enemy_light_tank':
      return 'husk_tank_light';
    case 'enemy_heavy_tank':
      return 'husk_tank_heavy';
    case 'enemy_aa_turret':
    case 'enemy_shutter_bunker':
      return 'husk_bunker';
    case 'enemy_fuel_depot':
    case 'enemy_bomb_depot':
      return 'husk_depot';
    case 'enemy_supply_convoy_truck':
      return 'husk_convoy';
    // Sector 2 land battery
    case 'enemy_coastal_battery':
      return 'husk_coastal_battery';
    // Sector 3 rail cars & foundry ground armor
    case 'enemy_rail_locomotive':
    case 'enemy_rail_flak_car':
    case 'enemy_rail_cannon_car':
      return 'husk_rail_car';
    case 'enemy_heavy_crawler':
    case 'enemy_slag_minelayer':
      return 'husk_heavy_crawler';
    // Sector 4 desert ground fortifications & convoys
    case 'enemy_desert_shutter_bunker':
    case 'enemy_rocket_battery':
      return 'husk_desert_bunker';
    case 'enemy_desert_convoy':
    case 'enemy_dune_skimmer':
      return 'husk_desert_convoy';
    // Sector 5 arctic perimeter ground emplacements
    case 'enemy_radar_spire':
      return 'husk_radar_spire';
    case 'enemy_turret_grid_node':
      return 'husk_turret_grid';
    // Sector 6 sky citadel deck emplacements
    case 'enemy_citadel_flak_turret':
      return 'husk_citadel_flak';
    // v0.6 Toaplan Heavy Set-Piece Vehicles & Destructible Landmarks
    case 'enemy_heavy_cruiser':
    case 'enemy_heavy_turret':
      return 'none';
    case 'enemy_heavy_landship':
      return 'husk_heavy_landship';
    case 'enemy_destructible_hangar':
      return 'husk_destructible_hangar';
    case 'enemy_destructible_bridge':
      return 'husk_destructible_bridge';
    case 'enemy_classic_heavy_tank':
      return 'enemy_classic_heavy_tank_husk';
    default:
      return 'none';
  }
}

/**
 * Core S7–S10 land enemies whose bespoke per-enemy `wreckOf` sprites live in `core-s{7,8,9,10}-units`
 * rather than legacy husk aliases. Explicitly excludes `enemy_infantry_squad` and `enemy_heavy_turret`
 * (and sea vessels routed via `surface === 'water'`) so no phantom smoke spawns without an authored wreck.
 */
const PER_ENEMY_WRECK_IDS: ReadonlySet<string> = new Set<string>([
  // Core S7 (5)
  'enemy_caldera_phalanx',
  'enemy_slag_burrower',
  'enemy_slag_valve',
  'enemy_ignis_drill_head',
  'enemy_ignis_drill_seg',
  // Core S8 (1 land rig structure)
  'enemy_aegis_rig_projector',
  // Core S9 (12)
  'enemy_rail_mortar_wagon',
  'enemy_rail_hound',
  'enemy_searchlight_tower',
  'enemy_conduit_relay',
  'enemy_bastion_aegis_projector',
  'enemy_blast_door_l',
  'enemy_blast_door_r',
  'enemy_ironwake_loco',
  'enemy_ironwake_armor',
  'enemy_ironwake_flak',
  'enemy_ironwake_cannon',
  'enemy_ironwake_coupler',
  // Core S10 (2)
  'enemy_sovereign_catapult_silo',
  'enemy_deck_supercannon',
]);

/** True when a land enemy has an authored per-enemy `wreckOf` sprite even when `huskKindForEnemyId` is `'none'`. */
export function hasPerEnemyWreck(enemyId: EnemyId | (string & {}) | null): boolean {
  return enemyId !== null && PER_ENEMY_WRECK_IDS.has(enemyId);
}

/** Fallback semantic husk kind for same-tick spawn+kill ground enemies (by `SimEventSize`). */
export function huskKindForFallbackSize(size: SimEventSize): HuskKind {
  switch (size) {
    case 'small':
      return 'none';
    case 'medium':
      return 'husk_tank_light';
    case 'large':
      return 'husk_tank_heavy';
  }
}

/**
 * 3-stage Shutter Bunker pose helper, symmetric around the 0 / 180 cooldown seam.
 * When `hasShutter` is true (enemy def declares an explicit sim `shutter` cadence),
 * pose follows `shutterOpen` directly so visuals always agree with sim damage eligibility.
 * Guards `undefined` (returns `'closed'`).
 */
export function shutterBunkerPose(
  attackTimer0: number | undefined,
  shutterOpen?: boolean,
  hasShutter = false,
): ShutterPose {
  if (hasShutter) return shutterOpen ? 'open' : 'closed';
  if (attackTimer0 === undefined || !Number.isFinite(attackTimer0)) return 'closed';
  if (attackTimer0 <= 24 || attackTimer0 >= 164) return 'open';
  if (attackTimer0 <= 38 || attackTimer0 >= 150) return 'half';
  return 'closed';
}

const BANK_T1 = 0.22;
const BANK_T2 = 0.62;

/**
 * Quantize smoothed lateral velocity `[-1, 1]` into 5 banking poses `{-2, -1, 0, +1, +2}`
 * with a `0.15` hysteresis deadband (`±0.075` around each threshold).
 */
export function quantizeBankIndex(
  value: number,
  prevIdx: PilotBankIndex = 0,
  hysteresis = BANK_HYSTERESIS,
): PilotBankIndex {
  const half = hysteresis * 0.5;
  let idx: PilotBankIndex = prevIdx;
  // Step up/down up to 4 times so sudden full reversals settle in one tick without overshoot.
  for (let iter = 0; iter < 4; iter++) {
    let next: PilotBankIndex = idx;
    if (idx === -2) {
      if (value >= -(BANK_T2 - half)) next = -1;
    } else if (idx === -1) {
      if (value <= -(BANK_T2 + half)) next = -2;
      else if (value >= -(BANK_T1 - half)) next = 0;
    } else if (idx === 0) {
      if (value <= -(BANK_T1 + half)) next = -1;
      else if (value >= BANK_T1 + half) next = 1;
    } else if (idx === 1) {
      if (value >= BANK_T2 + half) next = 2;
      else if (value <= BANK_T1 - half) next = 0;
    } else {
      // idx === 2
      if (value <= BANK_T2 - half) next = 1;
    }
    if (next === idx) break;
    idx = next;
  }
  return idx;
}

/**
 * Pure helper returning the quantized 5-angle banking index `{-2, -1, 0, +1, +2}`:
 * - Pass `(living, pilot)` to read the smoothed, hysteresis-stabilized index for pilot `0 | 1`.
 * - Pass `(player, prevIdx?)` to compute directly from a read-only `PlayerState` snapshot.
 */
export function pilotBankIndex(source: Readonly<LivingWorldSystem>, pilot: 0 | 1): PilotBankIndex;
export function pilotBankIndex(
  source: Readonly<Pick<PlayerState, 'x' | 'prevX' | 'combatStats'>>,
  prevIdx?: PilotBankIndex,
): PilotBankIndex;
export function pilotBankIndex(
  source: Readonly<LivingWorldSystem> | Readonly<Pick<PlayerState, 'x' | 'prevX' | 'combatStats'>>,
  pilotOrPrevIdx?: 0 | 1 | PilotBankIndex,
): PilotBankIndex {
  if ('pilotBankIndex' in source) {
    return source.pilotBankIndex((pilotOrPrevIdx ?? 0) as 0 | 1);
  }
  const denom = Math.max(256, source.combatStats.moveSpeedFx);
  const raw = Math.max(-1, Math.min(1, (source.x - source.prevX) / denom));
  return quantizeBankIndex(raw, (pilotOrPrevIdx ?? 0) as PilotBankIndex);
}

/** Pure accessor for a pilot's left & right 14-node wingtip contrail ring buffers. */
export function wingtipContrails(
  living: Readonly<LivingWorldSystem>,
  pilot: 0 | 1,
): readonly [Readonly<ContrailRibbon>, Readonly<ContrailRibbon>] {
  return living.wingtipContrails(pilot);
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal Zero-GC Scratch & Cache Structures
// ─────────────────────────────────────────────────────────────────────────────

/** Optional `BiomeTerrainField` / `Sector1TerrainField` extensions consumed cleanly. */
interface TerrainFieldExt extends TerrainSurfaceSampler {
  queryBridgesInWorldYRange?(min: number, max: number, out: TerrainBridgeAnchor[]): number;
  readonly hasDecorativeTrain?: boolean;
  setDestroyedBridges?(ids: ReadonlySet<number> | null): void;
  getRailStartWorldY?(): number | null;
  getApronStartWorldY?(): number | null;
  railBlendAt?(worldY: number): number;
}

interface CachedGroundSlot {
  active: boolean;
  consumed: boolean;
  uid: number;
  enemyId: EnemyId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  path: EnemyPathKind;
}

interface BulletGroupScratch {
  uid: number;
  sumVx: number;
  sumVy: number;
  sumX: number;
  sumY: number;
  count: number;
}

interface BossLiveSnapshot {
  valid: boolean;
  bossId: BossId | string | null;
  layer: AltitudeLayer;
  xPx: number;
  yPx: number;
  rootAng1024: number;
  wreckedPartIds: Set<string>;
  wreckedSockets: [boolean, boolean, boolean, boolean];
  fullDismantled: boolean;
}

function makeContrailRibbon(): ContrailRibbon {
  const nodes: ContrailNode[] = [];
  for (let i = 0; i < CONTRAIL_NODES; i++) {
    nodes.push({ active: false, x: 0, y: 0, ageTicks: 0, maxTicks: CONTRAIL_NODES, alpha: 0 });
  }
  return { nodes, head: CONTRAIL_NODES - 1, activeCount: 0 };
}

function clearContrailRibbon(ribbon: ContrailRibbon): void {
  for (const n of ribbon.nodes) {
    n.active = false;
    n.ageTicks = 0;
    n.alpha = 0;
  }
  ribbon.head = CONTRAIL_NODES - 1;
  ribbon.activeCount = 0;
}

function pushContrailNode(ribbon: ContrailRibbon, x: number, y: number, alpha: number): void {
  const nextHead = (ribbon.head + 1) % CONTRAIL_NODES;
  const node = ribbon.nodes[nextHead]!;
  if (!node.active) ribbon.activeCount++;
  node.active = true;
  node.x = x;
  node.y = y;
  node.ageTicks = 0;
  node.maxTicks = CONTRAIL_NODES;
  node.alpha = alpha;
  ribbon.head = nextHead;
}

function stepContrailRibbon(ribbon: ContrailRibbon): void {
  let active = 0;
  for (const n of ribbon.nodes) {
    if (!n.active) continue;
    n.ageTicks++;
    n.y += CONTRAIL_DRIFT_PX;
    if (n.ageTicks >= n.maxTicks) {
      n.active = false;
      n.alpha = 0;
    } else {
      n.alpha *= 0.88;
      active++;
    }
  }
  ribbon.activeCount = active;
}

// ─────────────────────────────────────────────────────────────────────────────
// LivingWorldSystem
// ─────────────────────────────────────────────────────────────────────────────

export class LivingWorldSystem {
  private readonly sink: LivingWorldVfxSink;
  private sampler: TerrainSurfaceSampler;

  /** Dedicated 48-slot charred ground husk ring buffer (never evicted by craters or tread ruts). */
  readonly husks: HuskFx[];
  private huskCursor = 0;

  /** Collapsed bridge anchor IDs (pruned once `worldY < scrollPx - 120`). */
  readonly destroyedBridgeIds = new Set<number>();
  private readonly destroyedBridgeWorldY = new Map<number, number>();

  /** Charred pine canopy stamp IDs (pruned once `worldY < scrollPx - 120`). */
  readonly charredCanopyIds = new Set<number>();
  private readonly charredCanopyWorldY = new Map<number, number>();

  /** Active barrel recoil offsets keyed by `sourceEnemyUid`. */
  readonly recoil = new Map<number, RecoilState>();
  private readonly recoilReturnScratch = { x: 0, y: 0 };

  /** Decorative Armored Freight Train state (Sector 1 Seg 5–6 rail corridor). */
  readonly train: FreightTrainState = {
    active: false,
    x: TRAIN_TRACK_X,
    worldY: 0,
    cars: TRAIN_CARS,
    steamPhase: 0,
  };

  /** Smoothed pilot lateral banking values `[-1, 1]` and quantized poses `{-2..+2}`. */
  readonly bankSmooth: [number, number] = [0, 0];
  readonly bankIdx: [PilotBankIndex, PilotBankIndex] = [0, 0];

  /** `2 × 14`-node zero-GC wingtip contrail ring buffers per pilot. */
  private readonly contrails: readonly [
    readonly [ContrailRibbon, ContrailRibbon],
    readonly [ContrailRibbon, ContrailRibbon],
  ];

  /** Live boss visual progression state (data-driven via `BossVisualSpec`). */
  readonly boss: BossLivingState = {
    bossId: null,
    layer: 'ground',
    armorBroken: false,
    shutterOpenT: 0,
    shutterAnimRemainingTicks: 0,
    scarTier: 0,
    cores: [],
    wreckedPartIds: new Set<string>(),
    wreckedSockets: [false, false, false, false],
    shutteredPartIds: new Set<string>(),
    lungeExhaustActive: false,
    lungeWarningTicks: 0,
    lastWindCueSign: 0,
    jetOverdriveTier: 0,
    enrageVariant: 0,
    aliveHardpoints: 0,
  };

  /** 0–179 tick Boss Wreck Actor & chain-detonation sequencer (with smooth split-hulk fadeout across 125..155). */
  readonly bossWreck: BossWreckState = {
    active: false,
    bossId: null,
    layer: 'ground',
    phase: 'inactive',
    ageTicks: 0,
    baseX: 0,
    baseY: 0,
    x: 0,
    y: 0,
    rootAng1024: 0,
    trembleX: 0,
    trembleY: 0,
    driftY: 0,
    showSplitHulk: false,
    splitHulkAlpha: 0,
    splitGapPx: 0,
    fullDismantled: false,
    wreckedPartIds: new Set<string>(),
    wreckedSockets: [false, false, false, false],
    detonationsFired: 0,
    implosionFired: false,
  };

  // Preallocated slot caches (zero per-tick allocations)
  private readonly groundCache: CachedGroundSlot[];
  private readonly seenInactiveSlotUid = new Int32Array(MAX_ENEMIES);
  private consumedDeadSlotTick = -1;
  private readonly consumedDeadSlotUids = new Set<number>();
  private readonly lastSeenBulletUid = new Int32Array(MAX_ENEMY_BULLETS);
  private readonly bulletGroupPool: BulletGroupScratch[];
  private readonly bulletGroupByUid = new Map<number, BulletGroupScratch>();
  private readonly canopyScratch: TerrainCanopyStamp[] = [];
  private readonly liveBossParts = new Map<string, Readonly<EnemySlot>>();
  private readonly prevShutteredPartIds = new Set<string>();

  private lastObservedTick = -1;
  private lastScrollPx = 0;
  private lastWreckAge = -1;
  private lungeExhaustLastEmitTick = -999;
  private fullDismantleBannerEmitted = false;
  private readonly lastLiveBoss: BossLiveSnapshot = {
    valid: false,
    bossId: null,
    layer: 'ground',
    xPx: PLAYFIELD_W * 0.5,
    yPx: 90,
    rootAng1024: 0,
    wreckedPartIds: new Set<string>(),
    wreckedSockets: [false, false, false, false],
    fullDismantled: false,
  };

  constructor(sink: LivingWorldVfxSink, sampler: TerrainSurfaceSampler = DEFAULT_TERRAIN_SAMPLER) {
    this.sink = sink;
    this.sampler = sampler;

    this.husks = [];
    for (let i = 0; i < MAX_HUSKS; i++) {
      this.husks.push({
        active: false,
        kind: 'husk_tank_light',
        enemyId: null,
        sinking: false,
        x: 0,
        y: 0,
        scrollAtSpawnPx: 0,
        ageTicks: 0,
        maxTicks: HUSK_MAX_TICKS,
        smokePhase: 0,
      });
    }

    this.groundCache = [];
    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.groundCache.push({
        active: false,
        consumed: false,
        uid: 0,
        enemyId: null,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        path: 'scroll_ground',
      });
    }

    this.bulletGroupPool = [];
    for (let i = 0; i < 64; i++) {
      this.bulletGroupPool.push({ uid: 0, sumVx: 0, sumVy: 0, sumX: 0, sumY: 0, count: 0 });
    }

    this.contrails = [
      [makeContrailRibbon(), makeContrailRibbon()],
      [makeContrailRibbon(), makeContrailRibbon()],
    ];

    this.syncDestroyedBridges();
  }

  /** Replace or restore the terrain surface sampler without dropping state. */
  setTerrainSampler(sampler: TerrainSurfaceSampler | null): void {
    this.sampler = sampler ?? DEFAULT_TERRAIN_SAMPLER;
    this.syncDestroyedBridges();
  }

  private syncDestroyedBridges(): void {
    (this.sampler as TerrainFieldExt).setDestroyedBridges?.(this.destroyedBridgeIds);
  }

  get terrainSampler(): TerrainSurfaceSampler {
    return this.sampler;
  }

  /** Sample ground surface through the injected `TerrainSurfaceSampler`. */
  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.sampler.sampleSurface(screenX, screenY, scrollPx);
  }

  /** Full reset: clears all slot caches, ring buffers, bridges, canopies, train, contrails, and boss state. */
  reset(): void {
    this.lastObservedTick = -1;
    this.lastScrollPx = 0;
    this.huskCursor = 0;
    for (const h of this.husks) {
      h.active = false;
      h.ageTicks = 0;
      h.smokePhase = 0;
    }
    for (const c of this.groundCache) {
      c.active = false;
      c.consumed = false;
      c.uid = 0;
      c.enemyId = null;
    }
    this.seenInactiveSlotUid.fill(0);
    this.consumedDeadSlotTick = -1;
    this.consumedDeadSlotUids.clear();
    this.lastSeenBulletUid.fill(0);
    this.recoil.clear();
    this.bulletGroupByUid.clear();
    this.destroyedBridgeIds.clear();
    this.destroyedBridgeWorldY.clear();
    this.syncDestroyedBridges();
    this.charredCanopyIds.clear();
    this.charredCanopyWorldY.clear();

    this.train.active = false;
    this.train.x = TRAIN_TRACK_X;
    this.train.worldY = 0;
    this.train.cars = TRAIN_CARS;
    this.train.steamPhase = 0;

    this.bankSmooth[0] = 0;
    this.bankSmooth[1] = 0;
    this.bankIdx[0] = 0;
    this.bankIdx[1] = 0;
    clearContrailRibbon(this.contrails[0][0]);
    clearContrailRibbon(this.contrails[0][1]);
    clearContrailRibbon(this.contrails[1][0]);
    clearContrailRibbon(this.contrails[1][1]);

    this.liveBossParts.clear();
    this.boss.bossId = null;
    this.boss.layer = 'ground';
    this.boss.armorBroken = false;
    this.boss.shutterOpenT = 0;
    this.boss.shutterAnimRemainingTicks = 0;
    this.boss.scarTier = 0;
    this.boss.cores.length = 0;
    this.boss.wreckedPartIds.clear();
    this.boss.wreckedSockets[0] = false;
    this.boss.wreckedSockets[1] = false;
    this.boss.wreckedSockets[2] = false;
    this.boss.wreckedSockets[3] = false;
    this.boss.shutteredPartIds.clear();
    this.prevShutteredPartIds.clear();
    this.boss.lungeExhaustActive = false;
    this.boss.lungeWarningTicks = 0;
    this.boss.lastWindCueSign = 0;
    this.lungeExhaustLastEmitTick = -999;
    this.boss.jetOverdriveTier = 0;
    this.boss.enrageVariant = 0;
    this.boss.aliveHardpoints = 0;

    this.resetBossWreck();
    this.lastLiveBoss.valid = false;
    this.lastLiveBoss.bossId = null;
    this.lastLiveBoss.layer = 'ground';
    this.lastLiveBoss.rootAng1024 = 0;
    this.lastLiveBoss.wreckedPartIds.clear();
    this.lastLiveBoss.wreckedSockets[0] = false;
    this.lastLiveBoss.wreckedSockets[1] = false;
    this.lastLiveBoss.wreckedSockets[2] = false;
    this.lastLiveBoss.wreckedSockets[3] = false;
    this.lastLiveBoss.fullDismantled = false;
  }

  /**
   * Purge all sector-scoped visual aftermath before swapping Sector Packs (PixiJS v8 teardown step c):
   * husks, bossWreck, freight train, destroyed bridges, charred canopies, enemy recoils & ground cache.
   */
  clearSectorAftermath(): void {
    this.huskCursor = 0;
    for (const h of this.husks) {
      h.active = false;
      h.ageTicks = 0;
      h.smokePhase = 0;
    }
    for (const c of this.groundCache) {
      c.active = false;
      c.consumed = false;
      c.uid = 0;
      c.enemyId = null;
    }
    this.seenInactiveSlotUid.fill(0);
    this.consumedDeadSlotUids.clear();
    this.recoil.clear();
    this.destroyedBridgeIds.clear();
    this.destroyedBridgeWorldY.clear();
    this.syncDestroyedBridges();
    this.charredCanopyIds.clear();
    this.charredCanopyWorldY.clear();

    this.train.active = false;
    this.train.steamPhase = 0;

    this.boss.bossId = null;
    this.boss.layer = 'ground';
    this.boss.armorBroken = false;
    this.boss.shutterOpenT = 0;
    this.boss.shutterAnimRemainingTicks = 0;
    this.boss.scarTier = 0;
    this.boss.cores.length = 0;
    this.boss.wreckedPartIds.clear();
    this.boss.wreckedSockets[0] = false;
    this.boss.wreckedSockets[1] = false;
    this.boss.wreckedSockets[2] = false;
    this.boss.wreckedSockets[3] = false;
    this.boss.shutteredPartIds.clear();
    this.prevShutteredPartIds.clear();
    this.boss.lungeExhaustActive = false;
    this.boss.lungeWarningTicks = 0;
    this.boss.lastWindCueSign = 0;
    this.lungeExhaustLastEmitTick = -999;
    this.boss.jetOverdriveTier = 0;
    this.boss.enrageVariant = 0;
    this.boss.aliveHardpoints = 0;

    this.resetBossWreck();
    this.lastLiveBoss.valid = false;
    this.lastLiveBoss.bossId = null;
    this.lastLiveBoss.layer = 'ground';
    this.lastLiveBoss.rootAng1024 = 0;
    this.lastLiveBoss.wreckedPartIds.clear();
    this.lastLiveBoss.wreckedSockets[0] = false;
    this.lastLiveBoss.wreckedSockets[1] = false;
    this.lastLiveBoss.wreckedSockets[2] = false;
    this.lastLiveBoss.wreckedSockets[3] = false;
    this.lastLiveBoss.fullDismantled = false;
  }

  private resetBossWreck(): void {
    this.bossWreck.active = false;
    this.bossWreck.bossId = null;
    this.bossWreck.layer = 'ground';
    this.bossWreck.phase = 'inactive';
    this.bossWreck.ageTicks = 0;
    this.bossWreck.baseX = 0;
    this.bossWreck.baseY = 0;
    this.bossWreck.x = 0;
    this.bossWreck.y = 0;
    this.bossWreck.rootAng1024 = 0;
    this.bossWreck.trembleX = 0;
    this.bossWreck.trembleY = 0;
    this.bossWreck.driftY = 0;
    this.bossWreck.showSplitHulk = false;
    this.bossWreck.splitHulkAlpha = 0;
    this.bossWreck.splitGapPx = 0;
    this.bossWreck.fullDismantled = false;
    this.bossWreck.wreckedPartIds.clear();
    this.bossWreck.wreckedSockets[0] = false;
    this.bossWreck.wreckedSockets[1] = false;
    this.bossWreck.wreckedSockets[2] = false;
    this.bossWreck.wreckedSockets[3] = false;
    this.bossWreck.detonationsFired = 0;
    this.bossWreck.implosionFired = false;
    this.lastWreckAge = -1;
    this.fullDismantleBannerEmitted = false;
  }

  /** Auto-reset whenever `world.tick < this.lastObservedTick` (restart / checkpoint rewind). */
  checkTickReset(world?: Readonly<WorldState>): void {
    if (world && this.lastObservedTick >= 0 && world.tick < this.lastObservedTick) {
      this.reset();
    }
  }

  // ── Public Accessors ───────────────────────────────────────────────────────

  pilotBankIndex(pilot: 0 | 1): PilotBankIndex {
    return this.bankIdx[pilot];
  }

  wingtipContrails(pilot: 0 | 1): readonly [Readonly<ContrailRibbon>, Readonly<ContrailRibbon>] {
    return this.contrails[pilot];
  }

  /** Directly emit a pair of wingtip contrail ribbon nodes (used by S6 Victory Dance salute & Mach climb). */
  emitWingtipContrail(
    pilot: 0 | 1,
    leftX: number,
    leftY: number,
    rightX: number,
    rightY: number,
    alpha = 0.62,
  ): void {
    const pair = this.contrails[pilot];
    pushContrailNode(pair[0], leftX, leftY, alpha);
    pushContrailNode(pair[1], rightX, rightY, alpha);
  }

  /** Current recoil pixel offset for an enemy/turret UID (zero-GC scratch object). */
  getRecoilOffset(uid: number): Readonly<{ x: number; y: number }> {
    const r = this.recoil.get(uid);
    if (!r) {
      this.recoilReturnScratch.x = 0;
      this.recoilReturnScratch.y = 0;
      return this.recoilReturnScratch;
    }
    this.recoilReturnScratch.x = r.offsetX;
    this.recoilReturnScratch.y = r.offsetY;
    return this.recoilReturnScratch;
  }

  private srand(): number {
    return this.sink.rand() * 2 - 1;
  }

  // ── Event Handlers (called from VfxSystem.ingestEvent) ─────────────────────

  /**
   * Handle `enemy_destroyed` for `e.kind === 'ground'`:
   * - Collapse any intact bridge within `34 px` & char canopies within `24 px`.
   * - Route surface through `sampler.sampleSurface()`: over `'water'`, suppress craters/husks
   *   and emit muted cyan-grey geyser + concentric ripple when `biome.waterKillGeysers`.
   * - Otherwise match newly inactive settled ground slot by exact fixed-point coordinates
   *   (consuming each match once, falling back by `e.size` on same-tick spawn+kill) and
   *   record the charred husk in the dedicated 48-slot ring buffer.
   */
  handleGroundDestroyed(
    e: Readonly<SimEvent>,
    world: Readonly<WorldState> | undefined,
    x: number,
    y: number,
    scrollPx: number,
  ): GroundDestroyedResult {
    const biome = world ? biomeForSector(world.timeline.sectorId) : BIOME_THEMES.emerald_foothills;
    const collapsedBridgeId = biome.hasDestructibleBridges
      ? this.tryCollapseBridgeNear(x, y, scrollPx, biome.waterMode)
      : null;
    this.charCanopiesNear(x, y, scrollPx);

    const surface = this.sampler.sampleSurface(x, y, scrollPx);
    if (surface === 'water') {
      this.emitWaterGeyserAndRipple(x, y, scrollPx);
      const enemyId = this.resolveDeadGroundEnemyId(e, world);
      if (enemyId) this.spawnHusk(huskKindForEnemyId(enemyId), x, y, scrollPx, enemyId, true);
      return {
        surface,
        waterKill: true,
        slagSplash: false,
        spawnCrater: false,
        huskKind: 'none',
        collapsedBridgeId,
      };
    }

    if (surface === 'slag') {
      this.emitSlagSplash(x, y, scrollPx);
      return {
        surface,
        waterKill: false,
        slagSplash: true,
        spawnCrater: false,
        huskKind: 'none',
        collapsedBridgeId,
      };
    }

    if (surface === 'cloud_abyss') {
      return {
        surface,
        waterKill: false,
        slagSplash: false,
        spawnCrater: false,
        huskKind: 'none',
        collapsedBridgeId,
      };
    }

    const deadEnemyId = this.resolveDeadGroundEnemyId(e, world);
    const huskKind = deadEnemyId !== undefined ? huskKindForEnemyId(deadEnemyId) : huskKindForFallbackSize(e.size);
    if (huskKind !== 'none' || (deadEnemyId != null && hasPerEnemyWreck(deadEnemyId))) {
      this.spawnHusk(huskKind, x, y, scrollPx, deadEnemyId ?? null);
    }
    return {
      surface,
      waterKill: false,
      slagSplash: false,
      spawnCrater: true,
      huskKind,
      collapsedBridgeId,
    };
  }

  /** Collapse nearby bridge (if biome allows) and char canopies within `24 px` on bombs. */
  handleBombBlast(x: number, y: number, scrollPx: number, world?: Readonly<WorldState>): void {
    const biome = world ? biomeForSector(world.timeline.sectorId) : BIOME_THEMES.emerald_foothills;
    if (biome.hasDestructibleBridges) {
      this.tryCollapseBridgeNear(x, y, scrollPx, biome.waterMode);
    }
    this.charCanopiesNear(x, y, scrollPx);
  }

  /** Char pine canopies within `24 px` of an explosion. */
  charCanopiesNear(x: number, y: number, scrollPx: number): number {
    this.canopyScratch.length = 0;
    const count = this.sampler.queryCanopiesNear(x, y, scrollPx, CANOPY_CHAR_RADIUS_PX, this.canopyScratch);
    let newlyCharred = 0;
    for (let i = 0; i < count; i++) {
      const stamp = this.canopyScratch[i];
      if (!stamp) continue;
      if (!this.charredCanopyIds.has(stamp.id)) {
        this.charredCanopyIds.add(stamp.id);
        this.charredCanopyWorldY.set(stamp.id, stamp.worldY);
        newlyCharred++;
      }
    }
    return newlyCharred;
  }

  /** Handle `boss_attack_cue` events (arms 48t pre-surge lunge exhaust on `'charge_warn'` / `'charge_lunge_warning'`). */
  handleBossAttackCue(e: Readonly<SimEvent>, world?: Readonly<WorldState>): void {
    if (e.kind === 'charge_warn' || e.kind === 'charge_lunge_warning') {
      const spec = getBossVisualSpec(world?.boss.bossId ?? this.boss.bossId);
      this.boss.lungeWarningTicks = spec?.lungeExhaust?.warningTicks ?? BOSS_LUNGE_WARNING_TICKS;
      this.boss.lungeExhaustActive = true;
    } else if (e.kind === 'charge_lunge') {
      // Keep 1-tick bridge into surge so `vy > 96` takes over with zero visual gap.
      this.boss.lungeWarningTicks = Math.min(this.boss.lungeWarningTicks, 1);
    }
  }

  /** Record the last signed S5 crosswind cue direction (`-1` left / `+1` right) as fallback during telegraph. */
  handleBossWindCue(e: Readonly<SimEvent>): void {
    if (e.value < 0 || e.kind === 'wind_left') {
      this.boss.lastWindCueSign = -1;
    } else if (e.value > 0 || e.kind === 'wind_right') {
      this.boss.lastWindCueSign = 1;
    }
  }

  /** Kick off the 24-tick sliding blast-shutter animation + twin horizontal pressurized steam jets. */
  handleBossArmorBroken(x: number, y: number, armorGroup?: number): void {
    this.boss.armorBroken = true;
    if (this.boss.cores.length > 0) {
      for (let i = 0; i < this.boss.cores.length; i++) {
        const c = this.boss.cores[i]!;
        if (armorGroup !== undefined && c.armorGroup !== armorGroup) continue;
        if (!c.armorBroken || c.shutterOpenT < 0.05) {
          c.armorBroken = true;
          c.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
          c.shutterOpenT = 0;
        }
      }
      const primary = this.boss.cores[0]!;
      this.boss.shutterAnimRemainingTicks = primary.shutterAnimRemainingTicks;
      this.boss.shutterOpenT = primary.shutterOpenT;
    } else {
      this.boss.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
      this.boss.shutterOpenT = 0;
    }
    // Twin horizontal pressurized steam jets venting from left & right shutter seams.
    this.sink.spawnSteamArc(
      'steam_jet',
      x - 10,
      y,
      x - 36,
      y,
      -1.8,
      -0.15,
      4,
      V03_LIVING.steamMid,
      V03_LIVING.steamLight,
      24,
    );
    this.sink.spawnSteamArc(
      'steam_jet',
      x + 10,
      y,
      x + 36,
      y,
      1.8,
      -0.15,
      4,
      V03_LIVING.steamMid,
      V03_LIVING.steamLight,
      24,
    );
  }

  /**
   * Handle `boss_defeated` event: replaces the legacy 4-burst handler so there are no
   * double explosions. Emits the conditional `FULL DISMANTLE!` banner and seeds the
   * 0–119 tick chain-detonation sequencer (which is clocked from `sectorClearGraceTicks`).
   */
  handleBossDefeated(e: Readonly<SimEvent>, world: Readonly<WorldState> | undefined, x: number, y: number): void {
    const full = e.kind === 'full_dismantle' || (world?.boss.fullDismantled ?? false);
    if (full && !this.fullDismantleBannerEmitted) {
      this.fullDismantleBannerEmitted = true;
      this.sink.spawnCallout('FULL DISMANTLE!', FX.fireYellow, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
    }
    // Capture coordinates immediately in case `world.boss` wasn't observed before defeat.
    if (!this.lastLiveBoss.valid) {
      this.lastLiveBoss.xPx = x;
      this.lastLiveBoss.yPx = y;
      this.lastLiveBoss.fullDismantled = full;
    } else {
      this.lastLiveBoss.fullDismantled = full || this.lastLiveBoss.fullDismantled;
    }
  }

  // ── Exact Settled-Slot Ground Husk Matching ────────────────────────────────

  /** Enemy id of the ground slot that died at `e` (`null` when its slot recorded none), or `undefined` when unmatched. */
  private resolveDeadGroundEnemyId(e: Readonly<SimEvent>, world?: Readonly<WorldState>): string | null | undefined {
    if (e.tick !== this.consumedDeadSlotTick) {
      this.consumedDeadSlotTick = e.tick;
      this.consumedDeadSlotUids.clear();
    }

    if (world) {
      const scrollSpeedFx = world.timeline.scrollSpeedFx;
      const enemies = world.pools.enemies;
      const limit = Math.min(this.groundCache.length, enemies.length);

      // Pass 1: exact moved fixed-point coordinates (`cached.x + cached.vx`, `cached.y + cached.vy + scrollSpeedFx`).
      for (let i = 0; i < limit; i++) {
        const cached = this.groundCache[i]!;
        if (!cached.active || cached.consumed) continue;
        const slot = enemies[i]!;
        // Must be newly inactive (or recycled with a different uid) this tick.
        if (slot.active && slot.uid === cached.uid) continue;
        const moveY = cached.path === 'scroll_ground' ? cached.vy + scrollSpeedFx : cached.vy;
        if (cached.x + cached.vx === e.xFx && cached.y + moveY === e.yFx) {
          cached.consumed = true;
          this.consumedDeadSlotUids.add(cached.uid);
          return cached.enemyId;
        }
      }

      // Pass 2: exact unmoved coordinates (covers kills on ticks where slot did not step before death).
      for (let i = 0; i < limit; i++) {
        const cached = this.groundCache[i]!;
        if (!cached.active || cached.consumed) continue;
        const slot = enemies[i]!;
        if (slot.active && slot.uid === cached.uid) continue;
        if (cached.x === e.xFx && cached.y === e.yFx) {
          cached.consumed = true;
          this.consumedDeadSlotUids.add(cached.uid);
          return cached.enemyId;
        }
      }

      // Pass 3: exact spawn-tick kills — `freeSlot()` retains `enemyId`, `uid`, `x`, `y`, `layer`
      // on newly inactive slots; match exact `(xFx, yFx)` once per slot UID per tick before size fallback.
      for (let i = 0; i < limit; i++) {
        const slot = enemies[i]!;
        if (
          slot.active ||
          slot.bossPartId !== null ||
          slot.layer !== 'ground' ||
          slot.uid <= 0 ||
          slot.enemyId === null
        ) {
          continue;
        }
        if (slot.uid === this.seenInactiveSlotUid[i] || this.consumedDeadSlotUids.has(slot.uid)) {
          continue;
        }
        if (slot.x === e.xFx && slot.y === e.yFx) {
          this.consumedDeadSlotUids.add(slot.uid);
          return slot.enemyId;
        }
      }
    }

    // Fallback when no live or newly inactive slot matches (e.g. recycled slot or synthetic event).
    return undefined;
  }

  private spawnHusk(kind: HuskKind, x: number, y: number, scrollPx: number, enemyId: string | null = null, sinking = false): void {
    const slot = this.husks[this.huskCursor]!;
    this.huskCursor = (this.huskCursor + 1) % MAX_HUSKS;
    slot.active = true;
    slot.kind = kind;
    slot.enemyId = enemyId;
    slot.sinking = sinking;
    slot.x = Math.round(x);
    slot.y = Math.round(y);
    slot.scrollAtSpawnPx = scrollPx;
    slot.ageTicks = 0;
    slot.maxTicks = HUSK_MAX_TICKS;
    slot.smokePhase = Math.floor(this.sink.rand() * 18);
  }

  // ── Bridges & Water Geysers ────────────────────────────────────────────────

  private readonly visibleBridges: TerrainBridgeAnchor[] = [];

  private tryCollapseBridgeNear(
    x: number,
    y: number,
    scrollPx: number,
    waterMode: 'river' | 'ocean' | 'slag' | 'oasis' | 'ice' | 'cloud_sea' = 'river',
  ): number | null {
    const bridge = this.sampler.findBridgeNear(x, y, scrollPx, BRIDGE_COLLAPSE_PAD_PX);
    if (!bridge || this.destroyedBridgeIds.has(bridge.id)) return null;

    // The analytic field also reports trusses suppressed by the authored tile span.
    // Only collapse bridges the terrain actually draws, once their centre is on screen.
    const field = this.sampler as TerrainFieldExt;
    const screenY = scrollPx + PLAYFIELD_H - bridge.worldY;
    if (bridge.kind === 'ice_truss') {
      if (screenY < 0 || screenY > PLAYFIELD_H) return null;
      if (field.queryBridgesInWorldYRange) {
        const count = field.queryBridgesInWorldYRange(bridge.worldY, bridge.worldY, this.visibleBridges);
        let i = 0;
        while (i < count && this.visibleBridges[i]!.id !== bridge.id) i++;
        if (i === count) return null;
      }
    }
    this.destroyedBridgeIds.add(bridge.id);
    this.destroyedBridgeWorldY.set(bridge.id, bridge.worldY);
    this.syncDestroyedBridges();

    const bx = bridge.centerX;

    // 4 spinning structural steel girders flying outward.
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + 0.35 + this.srand() * 0.25;
      const spd = 1.1 + this.sink.rand() * 1.1;
      this.sink.spawnDebris(
        'girder',
        bx + this.srand() * 8,
        screenY + this.srand() * 4,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 0.3,
        this.srand() * 0.26,
        34 + Math.round(this.sink.rand() * 12),
        V03_LIVING.bridgeLight,
        scrollPx,
        1,
      );
    }

    // Twin biome-matched liquid splashes flanking the collapsed span (water geysers or molten slag splashes).
    const halfSpan = Math.max(8, Math.min(18, Math.round(bridge.spanW * 0.25)));
    if (waterMode === 'slag' || bridge.kind === 'slag_gantry') {
      this.emitSlagSplash(bx - halfSpan, screenY, scrollPx);
      this.emitSlagSplash(bx + halfSpan, screenY, scrollPx);
    } else {
      this.emitWaterGeyserAndRipple(bx - halfSpan, screenY, scrollPx);
      this.emitWaterGeyserAndRipple(bx + halfSpan, screenY, scrollPx);
    }
    return bridge.id;
  }

  private emitWaterGeyserAndRipple(x: number, y: number, scrollPx: number): void {
    this.sink.spawnWaterFx('geyser', x, y, 7, 20 + Math.round(this.sink.rand() * 8), 22, scrollPx);
    this.sink.spawnWaterFx('ripple', x, y, 18 + Math.round(this.sink.rand() * 6), 0, 26, scrollPx);
  }

  private emitSlagSplash(x: number, y: number, scrollPx: number): void {
    this.sink.spawnWaterFx('slag_splash', x, y, 9, 16 + Math.round(this.sink.rand() * 6), 24, scrollPx);
  }

  // ── Per-Tick World Observation (strictly read-only) ────────────────────────

  observeWorld(world: Readonly<WorldState>): void {
    this.checkTickReset(world);
    const isFirstAttach = this.lastObservedTick === -1 && world.tick > 0;
    const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
    const tickAdvanced = world.tick > this.lastObservedTick;
    this.lastObservedTick = world.tick;
    this.lastScrollPx = scrollPx;

    this.sampler.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);
    this.syncDestroyedBridges();

    this.observeBulletSpawns(world, isFirstAttach);
    this.refreshGroundCache(world);
    this.observePilots(world, tickAdvanced);
    this.observeFreightTrain(world, scrollPx, tickAdvanced);
    this.observeBoss(world, isFirstAttach, tickAdvanced);
    this.pruneOffscreenDestroyed(scrollPx);
  }

  private observeBulletSpawns(world: Readonly<WorldState>, isFirstAttach: boolean): void {
    const bullets = world.pools.enemyBullets;
    const limit = Math.min(bullets.length, this.lastSeenBulletUid.length);
    const bossCoreUid = world.boss.coreUid;
    const bossCoreUids = world.boss.coreUids;

    // On mid-battle first attach, seed already-in-flight bullets (`ageTicks > 1`) so we do NOT
    // emit fake muzzle flashes/recoil/casings for old bullets (while preserving fresh shots `<= 1`).
    if (isFirstAttach) {
      for (let i = 0; i < limit; i++) {
        const b = bullets[i]!;
        if (b.active && b.ageTicks > 1) {
          this.lastSeenBulletUid[i] = b.uid;
        }
      }
    }

    this.bulletGroupByUid.clear();
    let groupCount = 0;

    for (let i = 0; i < limit; i++) {
      const b = bullets[i]!;
      if (!b.active) {
        this.lastSeenBulletUid[i] = 0;
        continue;
      }
      if (this.lastSeenBulletUid[i] === b.uid) continue;
      this.lastSeenBulletUid[i] = b.uid;

      if (b.sourceEnemyUid <= 0) continue;
      if (bossCoreUid > 0 && b.sourceEnemyUid === bossCoreUid) continue;
      if (bossCoreUids.length > 0 && bossCoreUids.includes(b.sourceEnemyUid)) continue;
      if (b.ordnanceKind !== 'none') continue;

      let grp = this.bulletGroupByUid.get(b.sourceEnemyUid);
      if (!grp) {
        if (groupCount >= this.bulletGroupPool.length) {
          this.bulletGroupPool.push({ uid: 0, sumVx: 0, sumVy: 0, sumX: 0, sumY: 0, count: 0 });
        }
        grp = this.bulletGroupPool[groupCount++]!;
        grp.uid = b.sourceEnemyUid;
        grp.sumVx = 0;
        grp.sumVy = 0;
        grp.sumX = 0;
        grp.sumY = 0;
        grp.count = 0;
        this.bulletGroupByUid.set(b.sourceEnemyUid, grp);
      }
      grp.sumVx += b.vx;
      grp.sumVy += b.vy;
      grp.sumX += b.x;
      grp.sumY += b.y;
      grp.count++;
    }

    for (let g = 0; g < groupCount; g++) {
      const grp = this.bulletGroupPool[g]!;
      const len = Math.hypot(grp.sumVx, grp.sumVy);
      const dirX = len > 1e-6 ? grp.sumVx / len : 0;
      const dirY = len > 1e-6 ? grp.sumVy / len : 1;

      const recoilDirX = -dirX;
      const recoilDirY = -dirY;
      let rec = this.recoil.get(grp.uid);
      if (!rec) {
        rec = {
          dirX: recoilDirX,
          dirY: recoilDirY,
          offsetX: recoilDirX * RECOIL_MAX_PX,
          offsetY: recoilDirY * RECOIL_MAX_PX,
          remainingTicks: RECOIL_DURATION_TICKS,
          maxTicks: RECOIL_DURATION_TICKS,
        };
        this.recoil.set(grp.uid, rec);
      } else {
        rec.dirX = recoilDirX;
        rec.dirY = recoilDirY;
        rec.offsetX = recoilDirX * RECOIL_MAX_PX;
        rec.offsetY = recoilDirY * RECOIL_MAX_PX;
        rec.remainingTicks = RECOIL_DURATION_TICKS;
        rec.maxTicks = RECOIL_DURATION_TICKS;
      }

      const originX = grp.sumX / grp.count / FX_SCALE;
      const originY = grp.sumY / grp.count / FX_SCALE;
      const tipX = originX + dirX * 6;
      const tipY = originY + dirY * 6;
      this.sink.spawnEnemyMuzzle(tipX, tipY, dirX, dirY, ENEMY_MUZZLE_MAX_TICKS, grp.count >= 3);

      // Emit 1–2 dark-brass casings ejecting laterally from the breech.
      const casingCount = this.sink.rand() < 0.5 ? 1 : 2;
      const sideSign = this.sink.rand() < 0.5 ? 1 : -1;
      const perpX = -dirY * sideSign;
      const perpY = dirX * sideSign;
      for (let c = 0; c < casingCount; c++) {
        const spd = 0.9 + this.sink.rand() * 0.9;
        const tone = this.sink.rand();
        const color =
          tone < 0.35 ? V03_LIVING.casingDark : tone < 0.8 ? V03_LIVING.casingMid : V03_LIVING.casingGlint;
        this.sink.spawnCasing(
          originX,
          originY,
          perpX * spd + this.srand() * 0.35,
          perpY * spd + this.srand() * 0.35,
          this.srand() * 0.4,
          color,
          18 + Math.round(this.sink.rand() * 8),
        );
      }
    }
  }

  private refreshGroundCache(world: Readonly<WorldState>): void {
    const enemies = world.pools.enemies;
    const limit = Math.min(this.groundCache.length, enemies.length);
    for (let i = 0; i < limit; i++) {
      const en = enemies[i]!;
      const cached = this.groundCache[i]!;
      if (en.active && en.bossPartId === null && en.layer === 'ground' && en.enemyId !== null) {
        cached.active = true;
        cached.consumed = false;
        cached.uid = en.uid;
        cached.enemyId = en.enemyId;
        cached.x = en.x;
        cached.y = en.y;
        cached.vx = en.vx;
        cached.vy = en.vy;
        cached.path = en.path;
      } else {
        cached.active = false;
        cached.consumed = false;
        cached.uid = 0;
        cached.enemyId = null;
      }
      this.seenInactiveSlotUid[i] = !en.active ? en.uid : 0;
    }
  }

  private observePilots(world: Readonly<WorldState>, tickAdvanced: boolean): void {
    for (let i = 0; i < 2; i++) {
      const p = world.players[i as 0 | 1];
      if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) {
        this.bankSmooth[i] = 0;
        this.bankIdx[i] = 0;
        continue;
      }
      const denom = Math.max(256, p.combatStats.moveSpeedFx);
      const raw = Math.max(-1, Math.min(1, (p.x - p.prevX) / denom));
      if (tickAdvanced) {
        let next = this.bankSmooth[i]! + (raw - this.bankSmooth[i]!) * BANK_SMOOTH_ALPHA;
        if (raw === 0 && Math.abs(next) < 0.002) next = 0;
        this.bankSmooth[i] = next;
        this.bankIdx[i] = quantizeBankIndex(next, this.bankIdx[i]!);

        // Emit muted cool-silver wingtip contrail nodes when banking hard or dashing.
        const hardBank = Math.abs(this.bankIdx[i]!) >= 2;
        const dashing = p.dashTicksRemaining > 0;
        if (hardBank || dashing) {
          const px = p.x / FX_SCALE;
          const py = p.y / FX_SCALE;
          const bank = this.bankIdx[i]! as BankIdx;
          const tips = v8JetAttachments(p.weaponId, bank);
          const nodeAlpha = dashing ? 0.52 : 0.36;
          const pair = this.contrails[i as 0 | 1];
          if (tips) {
            pushContrailNode(pair[0], px + tips.left[0], py + tips.left[1], nodeAlpha);
            pushContrailNode(pair[1], px + tips.right[0], py + tips.right[1], nodeAlpha);
          } else {
            const halfSpanPx = PLANE_HULLS[p.weaponId].halfSpanPx;
            pushContrailNode(pair[0], px - bankSideScale(-1, bank) * halfSpanPx, py + 4, nodeAlpha);
            pushContrailNode(pair[1], px + bankSideScale(1, bank) * halfSpanPx, py + 4, nodeAlpha);
          }
        }
      }
    }
  }

  private observeFreightTrain(world: Readonly<WorldState>, scrollPx: number, tickAdvanced: boolean): void {
    const biome = biomeForSector(world.timeline.sectorId);
    const ext = this.sampler as TerrainFieldExt;
    // Gate Sector 1's decorative freight train strictly on `field.hasDecorativeTrain` (or emerald_foothills default).
    const hasDecorativeTrain =
      ext.hasDecorativeTrain !== undefined ? ext.hasDecorativeTrain : biome.id === 'emerald_foothills';
    if (!hasDecorativeTrain) {
      this.train.active = false;
      return;
    }

    const seg = world.timeline.segmentIndex;
    const railStartWorldY = ext.getRailStartWorldY ? ext.getRailStartWorldY() : null;
    const apronStartWorldY = ext.getApronStartWorldY ? ext.getApronStartWorldY() : null;
    const minEstablishedRailY =
      railStartWorldY !== null ? railStartWorldY + TRAIN_RAIL_ESTABLISHED_OFFSET_PX : -Infinity;
    const minSpawnWorldY =
      railStartWorldY !== null ? railStartWorldY + TRAIN_RAIL_SPAWN_LEAD_PX : -Infinity;

    // Sector 1 Seg 5–6 (`segmentIndex` 4 & 5) strictly before Seg 7 Fortress Apron enters.
    const inCorridor =
      biome.hasRailCorridor &&
      !world.timeline.isBossSegment &&
      apronStartWorldY === null &&
      (seg === 4 || seg === 5 || (seg < 6 && this.sampler.sampleSurface(TRAIN_TRACK_X, PLAYFIELD_H * 0.5, scrollPx) === 'rail'));

    if (inCorridor) {
      if (!this.train.active) {
        this.train.active = true;
        this.train.x = TRAIN_TRACK_X;
        this.train.cars = TRAIN_CARS;
        this.train.steamPhase = 0;
        this.train.worldY = Math.max(scrollPx + PLAYFIELD_H + 24, minSpawnWorldY);
      }
      if (tickAdvanced && world.hitStopTicks === 0) {
        this.train.worldY = Math.max(minEstablishedRailY, this.train.worldY - TRAIN_WORLD_DRIFT_PER_TICK);
        this.train.steamPhase = (this.train.steamPhase + 1) % 360;
        const screenY = scrollPx + PLAYFIELD_H - this.train.worldY;
        const tailMargin = TRAIN_CARS * TRAIN_CAR_SPACING_PX + 36;
        if (screenY > PLAYFIELD_H + tailMargin) {
          this.train.worldY = Math.max(scrollPx + PLAYFIELD_H + 24, minSpawnWorldY);
        } else if (screenY >= -16 && screenY <= PLAYFIELD_H + 16 && this.train.steamPhase % 10 === 0) {
          this.sink.spawnSmokePuff(
            this.train.x + this.srand() * 2,
            screenY - 6,
            0.2 + this.sink.rand() * 0.25,
            -0.35 - this.sink.rand() * 0.2,
            7 + Math.round(this.sink.rand() * 3),
            0.3,
            V03_LIVING.steamMid,
            26,
            scrollPx,
          );
        }
      }
    } else if (this.train.active) {
      if (
        world.timeline.isBossSegment ||
        seg < 4 ||
        (apronStartWorldY !== null && this.train.worldY > apronStartWorldY)
      ) {
        this.train.active = false;
      } else if (tickAdvanced && world.hitStopTicks === 0) {
        this.train.worldY = Math.max(minEstablishedRailY, this.train.worldY - TRAIN_WORLD_DRIFT_PER_TICK);
        const screenY = scrollPx + PLAYFIELD_H - this.train.worldY;
        if (screenY > PLAYFIELD_H + TRAIN_CARS * TRAIN_CAR_SPACING_PX + 36 || screenY < -140) {
          this.train.active = false;
        }
      }
    }
  }

  private syncBossCoresFromSpec(spec: BossVisualSpec | null): void {
    const desiredCount = spec ? spec.cores.length : 0;
    const needsRebuild =
      this.boss.cores.length !== desiredCount ||
      (spec !== null &&
        spec.cores.some((c, idx) => this.boss.cores[idx]?.corePartId !== c.corePartId));
    if (!needsRebuild) return;

    this.boss.cores.length = 0;
    if (spec) {
      for (let i = 0; i < spec.cores.length; i++) {
        const c = spec.cores[i]!;
        this.boss.cores.push({
          corePartId: c.corePartId,
          armorGroup: c.armorGroup,
          armorBroken: false,
          shutterOpenT: 0,
          shutterAnimRemainingTicks: 0,
          alive: true,
          uid: -1,
        });
      }
    }
  }

  private observeBoss(world: Readonly<WorldState>, isFirstAttach: boolean, tickAdvanced: boolean): void {
    const b = world.boss;
    const spec = getBossVisualSpec(b.bossId);

    if (b.active && !b.defeated && !b.timedOut) {
      if (this.bossWreck.active) this.resetBossWreck();
      this.fullDismantleBannerEmitted = false;

      this.boss.bossId = b.bossId;
      this.boss.layer = spec?.layer ?? 'ground';
      this.syncBossCoresFromSpec(spec);

      // Scan live boss part slots `0..BOSS_RESERVED_SLOTS-1` once (zero heap allocations).
      let jetCoreHidden = false;
      this.liveBossParts.clear();
      const limit = Math.min(BOSS_RESERVED_SLOTS, world.pools.enemies.length);
      for (let i = 0; i < limit; i++) {
        const slot = world.pools.enemies[i]!;
        if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
        this.liveBossParts.set(slot.bossPartId, slot);
        if (spec?.jetOverdrive && slot.bossPartId === spec.cores[0]?.corePartId) {
          jetCoreHidden = slot.bossPresence === 1 || slot.bossPresence === 3;
        }
      }

      // Derive variable-length wreckedPartIds & backwards-compatible 4-slot wreckedSockets from `spec.parts`.
      // Dormant `activeFromPhase` staged parts (`activationPhase > b.phaseIndex`) are never marked wrecked.
      const contentBossDef: BossDef | undefined =
        b.bossId !== null && b.bossId in BOSSES ? BOSSES[b.bossId] : undefined;
      const partActivationPhase = (partId: string, specPhase: number | undefined): number => {
        if (specPhase !== undefined) return specPhase;
        if (contentBossDef !== undefined) {
          for (let j = 0; j < contentBossDef.parts.length; j++) {
            const pDef = contentBossDef.parts[j]!;
            if (pDef.id === partId) return pDef.activeFromPhase ?? 0;
          }
        }
        return 0;
      };

      this.boss.wreckedPartIds.clear();
      let aliveCount = 0;
      if (spec) {
        for (let k = 0; k < spec.parts.length; k++) {
          const partSpec = spec.parts[k]!;
          const isAlive = this.liveBossParts.has(partSpec.partId);
          const isDormant = !isAlive && partActivationPhase(partSpec.partId, partSpec.activeFromPhase) > b.phaseIndex;
          if (isAlive) {
            aliveCount++;
          } else if (!isDormant) {
            this.boss.wreckedPartIds.add(partSpec.partId);
          }
          if (k < 4) {
            this.boss.wreckedSockets[k] = !isAlive && !isDormant;
          }
        }
        for (let k = spec.parts.length; k < 4; k++) {
          this.boss.wreckedSockets[k] = false;
        }
      } else {
        for (let k = 0; k < 4; k++) this.boss.wreckedSockets[k] = false;
      }
      this.boss.aliveHardpoints = aliveCount;

      // Update per-core armor/shutter/alive states cleanly for single-core and multi-core bosses.
      const globalArmorBroken = b.totalHardpoints > 0 && b.destroyedHardpoints >= b.totalHardpoints;
      let anyCoreBroken = spec && this.boss.cores.length > 0 ? false : globalArmorBroken;
      if (spec && this.boss.cores.length > 0) {
        for (let c = 0; c < this.boss.cores.length; c++) {
          const coreState = this.boss.cores[c]!;
          const coreSpec = spec.cores[c]!;
          const liveUid = this.liveBossParts.get(coreSpec.corePartId)?.uid;
          if (liveUid !== undefined) {
            coreState.alive = true;
            coreState.uid = liveUid;
          } else if (spec.cores.length === 1 && b.coreHpSub > 0) {
            // Single-core bosses with a dormant core (e.g., S6 Otakebi Ph1–2) still have an
            // intact locked core that fires phase `coreAttacks` and emits pre-shot telegraphs.
            coreState.alive = true;
            coreState.uid = b.coreUid;
          } else {
            coreState.alive = false;
            coreState.uid = -1;
          }

          let groupParts = 0;
          let aliveGroupParts = 0;
          let dormantGroupParts = 0;
          let otherGroupParts = 0;
          for (let p = 0; p < spec.parts.length; p++) {
            const partSpec = spec.parts[p]!;
            if (partSpec.armorGroup !== coreSpec.armorGroup) {
              otherGroupParts++;
              continue;
            }
            const partAlive = this.liveBossParts.has(partSpec.partId);
            if (!partAlive && partActivationPhase(partSpec.partId, partSpec.activeFromPhase) > b.phaseIndex) {
              dormantGroupParts++;
              continue;
            }
            groupParts++;
            if (partAlive) aliveGroupParts++;
          }
          // Spawned cores are guarded only by their currently spawned group (sim tick-start rules).
          // A dormant core such as Otakebi still waits for its staged guards.
          const waitingForGuards = liveUid === undefined && dormantGroupParts > 0;
          const useGroup = groupParts > 0 && (liveUid !== undefined || otherGroupParts > 0 || b.totalHardpoints === 0);
          const coreBroken = !waitingForGuards && (useGroup ? aliveGroupParts === 0 : globalArmorBroken);

          const wasBroken = coreState.armorBroken;
          coreState.armorBroken = coreBroken;
          if (coreBroken) {
            anyCoreBroken = true;
            if (!wasBroken && !isFirstAttach && coreState.shutterAnimRemainingTicks === 0 && coreState.shutterOpenT < 0.01) {
              // Start shutter slide automatically on multi-core group break if event did not target this group
              coreState.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
              coreState.shutterOpenT = 0;
            }
            if (coreState.shutterAnimRemainingTicks > 0) {
              coreState.shutterOpenT = Math.min(1, 1 - coreState.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
            } else {
              coreState.shutterOpenT = 1;
            }
          } else {
            coreState.shutterAnimRemainingTicks = 0;
            coreState.shutterOpenT = 0;
          }
        }
      }

      // Derive top-level `boss.armorBroken` & `boss.shutterOpenT` cleanly from `cores[0]`
      // when per-core states exist (never clobbering `cores[0]` with another group's timer).
      this.boss.armorBroken = anyCoreBroken;
      if (this.boss.cores.length > 0) {
        const primary = this.boss.cores[0]!;
        this.boss.shutterAnimRemainingTicks = primary.shutterAnimRemainingTicks;
        this.boss.shutterOpenT = primary.shutterOpenT;
      } else if (anyCoreBroken) {
        if (this.boss.shutterAnimRemainingTicks > 0) {
          this.boss.shutterOpenT = Math.min(1, 1 - this.boss.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
        } else {
          this.boss.shutterOpenT = 1;
        }
      } else {
        this.boss.shutterAnimRemainingTicks = 0;
        this.boss.shutterOpenT = 0;
      }

      this.boss.scarTier = computeBossScarTier(b.coreHpSub, b.coreMaxHpSub);
      this.boss.enrageVariant = b.enrageVariant;
      if (b.windForceFx !== 0) {
        this.boss.lastWindCueSign = b.windForceFx < 0 ? -1 : 1;
      } else if (b.windTelegraphTicks === 0 && b.windActiveTicks === 0) {
        this.boss.lastWindCueSign = 0;
      }

      // v0.4 Boss visual cues: S3 turret shutter steam vents, S1 charge-lunge 48t warning + surge exhaust,
      // S5 cryo pylon mist aura & S6 jet-mode overdrive
      const bxPx = b.x / FX_SCALE;
      const byPx = b.y / FX_SCALE;
      this.boss.shutteredPartIds.clear();
      if (spec) {
        const shutterCue = spec.turretShutterCue;
        for (let k = 0; k < spec.parts.length; k++) {
          const pSpec = spec.parts[k]!;
          const slot = this.liveBossParts.get(pSpec.partId);
          const isShuttered = slot?.shutterOpen === false;
          if (isShuttered) {
            this.boss.shutteredPartIds.add(pSpec.partId);
          }
          if (
            shutterCue &&
            b.phaseIndex >= shutterCue.minPhaseIndex &&
            !isFirstAttach &&
            tickAdvanced &&
            world.hitStopTicks === 0 &&
            slot
          ) {
            const wasShuttered = this.prevShutteredPartIds.has(pSpec.partId);
            if (isShuttered !== wasShuttered) {
              const sideSign = pSpec.offsetX < 0 ? -1 : 1;
              const sx = slot.x / FX_SCALE;
              const sy = slot.y / FX_SCALE;
              this.sink.spawnSteamArc(
                'steam_jet',
                sx,
                sy,
                sx + sideSign * shutterCue.steamJetLengthPx,
                sy,
                sideSign * 1.1,
                -0.1,
                3,
                shutterCue.ventColor,
                V03_LIVING.steamLight,
                14,
              );
            }
          }
        }
        this.prevShutteredPartIds.clear();
        for (const pid of this.boss.shutteredPartIds) this.prevShutteredPartIds.add(pid);

        const lungeSpec = spec.lungeExhaust;
        const activePhaseDef = contentBossDef?.phases[b.phaseIndex];
        const inSimChargeWarn =
          activePhaseDef?.motion?.kind === 'charge_lunge' && b.motionState.waypointIndex === 1;
        const lungeActive = Boolean(
          lungeSpec &&
            b.phaseIndex >= lungeSpec.minPhaseIndex &&
            (this.boss.lungeWarningTicks > 0 || inSimChargeWarn || b.vy > 96),
        );
        this.boss.lungeExhaustActive = lungeActive;
        if (lungeActive && lungeSpec && tickAdvanced && world.hitStopTicks === 0) {
          if (world.tick % 3 === 0 || world.tick - this.lungeExhaustLastEmitTick >= 3) {
            this.lungeExhaustLastEmitTick = world.tick;
            for (let n = 0; n < lungeSpec.nozzleOffsets.length; n++) {
              const [ox, oy] = lungeSpec.nozzleOffsets[n]!;
              const nx = bxPx + ox;
              const ny = byPx + oy;
              this.sink.spawnSparks(nx, ny, 3, 1.8, 12, false, lungeSpec.glowColor, lungeSpec.coreColor);
              this.sink.spawnSmokePuff(
                nx,
                ny,
                this.srand() * 0.25,
                -0.85,
                7,
                0.32,
                V03_LIVING.smokeMid,
                20,
                null,
              );
            }
          }
        } else if (!lungeActive) {
          this.lungeExhaustLastEmitTick = -999;
        }

        const cryoAura = spec.cryoAura;
        if (cryoAura && tickAdvanced && world.hitStopTicks === 0 && world.tick % 6 === 0) {
          for (let eIdx = 0; eIdx < cryoAura.emitterPartIds.length; eIdx++) {
            const emitterPartId = cryoAura.emitterPartIds[eIdx]!;
            const emitter = this.liveBossParts.get(emitterPartId);
            if (!emitter) continue;
            const px = emitter.x / FX_SCALE;
            const py = emitter.y / FX_SCALE;
            const sideSign = emitter.x < b.x ? -1 : 1;
            this.sink.spawnSmokePuff(
              px + this.srand() * 3,
              py + this.srand() * 2,
              sideSign * 0.35 + this.srand() * 0.15,
              -0.45 - this.sink.rand() * 0.2,
              6,
              0.22,
              cryoAura.mistColor,
              18,
              null,
            );
            this.sink.spawnSparks(
              px,
              py,
              1,
              0.7,
              14,
              false,
              cryoAura.mistColor,
              cryoAura.windStreakColor,
            );
          }
        }

        const jetSpec = spec.jetOverdrive;
        const jetTier: 0 | 1 | 2 = jetSpec
          ? b.phaseIndex >= jetSpec.overdrivePhaseIndex
            ? 2
            : b.phaseIndex >= jetSpec.jetPhaseIndex
              ? 1
              : 0
          : 0;
        this.boss.jetOverdriveTier = jetTier;
        if (jetSpec && !jetCoreHidden && jetTier >= 1 && tickAdvanced && world.hitStopTicks === 0 && world.tick % (jetTier === 2 ? 3 : 5) === 0) {
          for (let n = 0; n < jetSpec.afterburnerOffsets.length; n++) {
            const [ox, oy] = jetSpec.afterburnerOffsets[n]!;
            this.sink.spawnSparks(
              bxPx + ox,
              byPx + oy,
              jetTier === 2 ? 3 : 2,
              2.1,
              10,
              false,
              V03_LIVING.arcOuter,
              V03_LIVING.arcCore,
            );
          }
        }
      } else {
        this.prevShutteredPartIds.clear();
        this.boss.lungeExhaustActive = false;
        this.boss.lungeWarningTicks = 0;
        this.lungeExhaustLastEmitTick = -999;
        this.boss.jetOverdriveTier = 0;
      }

      // Capture last live articulation snapshot for seamless defeat transition even if event dropped.
      this.lastLiveBoss.valid = true;
      this.lastLiveBoss.bossId = b.bossId;
      this.lastLiveBoss.layer = this.boss.layer;
      this.lastLiveBoss.xPx = bxPx;
      this.lastLiveBoss.yPx = byPx;
      this.lastLiveBoss.rootAng1024 = b.bodyAng1024?.[0] ?? 0;
      this.lastLiveBoss.wreckedPartIds.clear();
      for (const pid of this.boss.wreckedPartIds) this.lastLiveBoss.wreckedPartIds.add(pid);
      this.lastLiveBoss.wreckedSockets[0] = this.boss.wreckedSockets[0];
      this.lastLiveBoss.wreckedSockets[1] = this.boss.wreckedSockets[1];
      this.lastLiveBoss.wreckedSockets[2] = this.boss.wreckedSockets[2];
      this.lastLiveBoss.wreckedSockets[3] = this.boss.wreckedSockets[3];
      this.lastLiveBoss.fullDismantled = b.fullDismantled;
      return;
    }

    // Boss no longer active -> clear live lunge/wind cues cleanly.
    this.boss.lungeExhaustActive = false;
    this.boss.lungeWarningTicks = 0;
    this.boss.lastWindCueSign = 0;
    this.lungeExhaustLastEmitTick = -999;

    // Defeated boss → clock the 0–119 tick Boss Wreck Actor strictly from `sectorClearGraceTicks`.
    if (b.defeated && !b.timedOut && world.timeline.sectorClearGraceTicks > 0) {
      const age = Math.max(
        0,
        Math.min(SECTOR_CLEAR_GRACE_TICKS - 1, SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks),
      );
      if (!this.bossWreck.active) {
        const wreckBossId = this.lastLiveBoss.valid && this.lastLiveBoss.bossId ? this.lastLiveBoss.bossId : b.bossId;
        const wreckSpec = getBossVisualSpec(wreckBossId);
        const baseX = this.lastLiveBoss.valid ? this.lastLiveBoss.xPx : b.x / FX_SCALE;
        const baseY = this.lastLiveBoss.valid ? this.lastLiveBoss.yPx : b.y / FX_SCALE;
        const liveRootAng = b.bodyAng1024?.[0] ?? 0;
        const rootAng1024 =
          this.lastLiveBoss.valid && liveRootAng === 0 ? this.lastLiveBoss.rootAng1024 : liveRootAng;
        const fullDismantled = b.fullDismantled || this.lastLiveBoss.fullDismantled;
        this.bossWreck.active = true;
        this.bossWreck.bossId = wreckBossId;
        this.bossWreck.layer = wreckSpec?.layer ?? this.lastLiveBoss.layer;
        this.bossWreck.baseX = baseX;
        this.bossWreck.baseY = baseY;
        this.bossWreck.x = baseX;
        this.bossWreck.y = baseY;
        this.bossWreck.rootAng1024 = rootAng1024;
        this.bossWreck.fullDismantled = fullDismantled;
        this.bossWreck.wreckedPartIds.clear();
        if (fullDismantled && wreckSpec) {
          for (const p of wreckSpec.parts) this.bossWreck.wreckedPartIds.add(p.partId);
        } else {
          for (const pid of this.lastLiveBoss.wreckedPartIds) this.bossWreck.wreckedPartIds.add(pid);
        }
        for (let k = 0; k < 4; k++) {
          this.bossWreck.wreckedSockets[k] = fullDismantled ? true : this.lastLiveBoss.wreckedSockets[k]!;
        }
        const blastLen = wreckSpec && wreckSpec.chainBlastPoints.length > 0
          ? wreckSpec.chainBlastPoints.length
          : BOSS_CHAIN_BLAST_POINTS.length;
        if (isFirstAttach && age > 0) {
          this.bossWreck.detonationsFired =
            age < 12 ? 0 : Math.min(blastLen, Math.floor((age - 12) / 4) + 1);
          this.bossWreck.implosionFired = age >= 68;
          this.lastWreckAge = age;
          this.fullDismantleBannerEmitted = fullDismantled;
        } else {
          this.lastWreckAge = -1;
          if (fullDismantled && !this.fullDismantleBannerEmitted) {
            this.fullDismantleBannerEmitted = true;
            this.sink.spawnCallout('FULL DISMANTLE!', FX.fireYellow, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
          }
        }
      }

      this.advanceBossWreckToAge(age);
      return;
    }

    // Clear wreck state once boss is no longer defeated (e.g., advanced to next sector).
    if (!b.defeated && this.bossWreck.active) {
      this.resetBossWreck();
    }
  }

  private advanceBossWreckToAge(targetAge: number): void {
    const w = this.bossWreck;
    // Process any newly reached integer sequencer ages strictly once (hit-stop / pause safe!).
    for (let age = this.lastWreckAge + 1; age <= targetAge; age++) {
      this.triggerBossWreckTick(age);
    }
    if (targetAge > this.lastWreckAge) {
      this.lastWreckAge = targetAge;
    }

    w.ageTicks = targetAge;
    w.splitHulkAlpha = computeSplitHulkAlpha(targetAge);
    if (targetAge < 12) {
      w.phase = 'seizure';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      w.trembleX = (targetAge & 1) === 0 ? -1 : 1;
      w.trembleY = ((targetAge >> 1) & 1) === 0 ? -1 : 1;
      w.x = w.baseX + w.trembleX;
      w.y = w.baseY + w.trembleY;
    } else if (targetAge < 68) {
      w.phase = 'chain_detonation';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      const blastTick = (targetAge - 12) % 4 === 0 && targetAge <= 64;
      w.trembleX = blastTick ? ((targetAge & 4) === 0 ? -1 : 1) : 0;
      w.trembleY = blastTick ? -1 : 0;
      w.x = w.baseX + w.trembleX;
      w.y = w.baseY + w.trembleY;
    } else if (targetAge < 82) {
      w.phase = 'implosion';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      w.trembleX = 0;
      w.trembleY = 0;
      w.x = w.baseX;
      w.y = w.baseY;
    } else {
      const hulkTicks = targetAge - 82;
      w.phase = 'split_hulk';
      w.showSplitHulk = true;
      w.trembleX = 0;
      w.trembleY = 0;
      w.driftY = hulkTicks * 0.65;
      w.splitGapPx = Math.min(14, 2 + hulkTicks * 0.35);
      w.x = w.baseX;
      w.y = w.baseY + w.driftY;
    }
  }

  private triggerBossWreckTick(age: number): void {
    const w = this.bossWreck;
    const bx = w.baseX;
    const by = w.baseY;
    const spec = getBossVisualSpec(w.bossId);
    const arcOffsets =
      spec && spec.arcSocketOffsets.length > 0 ? spec.arcSocketOffsets : FALLBACK_ARC_OFFSETS;
    const blastPoints =
      spec && spec.chainBlastPoints.length > 0 ? spec.chainBlastPoints : BOSS_CHAIN_BLAST_POINTS;

    // Ticks 0–12: seizure tremble + blue electrical arcs across sockets.
    if (age < 12) {
      if (age % 2 === 0) {
        const len = arcOffsets.length;
        const sA = arcOffsets[(age >> 1) % len]!;
        const sB = arcOffsets[((age >> 1) + 1) % len]!;
        this.sink.spawnSteamArc(
          'electric_arc',
          bx + sA[0],
          by + sA[1],
          bx + sB[0],
          by + sB[1],
          0,
          0,
          2,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          6,
        );
        this.sink.spawnSteamArc(
          'electric_arc',
          bx,
          by,
          bx + sA[0],
          by + sA[1],
          0,
          0,
          2,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          5,
        );
        this.sink.addShake(0.06);
      }
      return;
    }

    // Ticks 12–68: 14-point port→starboard sweeping multi-stage detonations + armor plates + micro-shake.
    if (age < 68) {
      const offset = age - 12;
      if (offset % 4 === 0) {
        const blastIdx = offset / 4;
        const pt = blastPoints[blastIdx];
        if (pt) {
          const ex = bx + pt[0];
          const ey = by + pt[1];
          w.detonationsFired++;
          this.sink.spawnExplosion(blastIdx % 3 === 0 ? 'large' : 'medium', ex, ey, 0, null, 1);
          for (let d = 0; d < 2; d++) {
            const ang = this.sink.rand() * Math.PI * 2;
            const spd = 1.4 + this.sink.rand() * 1.4;
            this.sink.spawnDebris(
              'armor_plate',
              ex,
              ey,
              Math.cos(ang) * spd,
              Math.sin(ang) * spd,
              this.srand() * 0.3,
              32 + Math.round(this.sink.rand() * 14),
              V03_LIVING.huskRim,
              null,
              1,
            );
          }
          this.sink.spawnSmokePuff(
            ex,
            ey,
            this.srand() * 0.25,
            -0.3 - this.sink.rand() * 0.2,
            10 + Math.round(this.sink.rand() * 4),
            0.34,
            V03_LIVING.smokeMid,
            30,
            null,
          );
          this.sink.addShake(0.14);
        }
      }
      return;
    }

    // Ticks 68–82: white-gold reactor implosion + dual shockwave rings (72 px & 110 px) + controlled flash.
    if (age === 68 && !w.implosionFired) {
      w.implosionFired = true;
      this.sink.spawnExplosion('large', bx, by, 0, null, 1.5);
      this.sink.spawnSparks(bx, by, 24, 3.0, 26, false, FX.fireYellow, FX.flashCream);
      this.sink.spawnBossShockwaveRing(bx, by, BOSS_IMPLOSION_RING_INNER_R, 18, FX.flashCream, 0);
      this.sink.spawnBossShockwaveRing(bx, by, BOSS_IMPLOSION_RING_OUTER_R, 24, FX.ringWarm, 3);
      this.sink.triggerControlledFlash(BOSS_IMPLOSION_FLASH_CAP);
      this.sink.addShake(0.55);
      for (let d = 0; d < 6; d++) {
        const ang = (d * Math.PI) / 3 + this.srand() * 0.25;
        const spd = 1.8 + this.sink.rand() * 1.4;
        this.sink.spawnDebris(
          d % 2 === 0 ? 'armor_plate' : 'hull_shard',
          bx,
          by,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          this.srand() * 0.35,
          38 + Math.round(this.sink.rand() * 12),
          V03_LIVING.huskRim,
          null,
          1,
        );
      }
      return;
    }

    if (age > 68 && age < 82) {
      if (age % 3 === 0) {
        const s = arcOffsets[age % arcOffsets.length]!;
        this.sink.spawnSteamArc(
          'electric_arc',
          bx,
          by,
          bx + s[0] * 0.8,
          by + s[1] * 0.8,
          0,
          0,
          1.5,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          4,
        );
      }
      return;
    }

    // Ticks 82–138: split blackened hulk drifting smoothly downward, emitting lazy dark smoke
    // attenuated by `splitHulkAlpha` (stops cleanly before Mach fly-off at age 140..175!).
    if (age >= 82 && age < 138 && (age - 82) % 4 === 0) {
      const fadeAlpha = computeSplitHulkAlpha(age);
      if (fadeAlpha <= 0.05) return;
      const driftY = (age - 82) * 0.65;
      const gap = Math.min(14, 2 + (age - 82) * 0.35);
      const side = ((age - 82) & 4) === 0 ? -1 : 1;
      this.sink.spawnSmokePuff(
        bx + side * (gap + 8) + this.srand() * 4,
        by + driftY + this.srand() * 4,
        this.srand() * 0.2,
        -0.35 - this.sink.rand() * 0.2,
        10 + Math.round(this.sink.rand() * 4),
        Math.min(HUSK_SMOKE_MAX_ALPHA, 0.55 * fadeAlpha),
        V03_LIVING.smokeDeep,
        32,
        null,
      );
    }
  }

  private pruneOffscreenDestroyed(scrollPx: number): void {
    const cutoff = scrollPx - OFFSCREEN_PRUNE_MARGIN_PX;
    let bridgeChanged = false;
    for (const [id, wy] of this.destroyedBridgeWorldY) {
      if (wy < cutoff) {
        this.destroyedBridgeWorldY.delete(id);
        this.destroyedBridgeIds.delete(id);
        bridgeChanged = true;
      }
    }
    if (bridgeChanged) {
      this.syncDestroyedBridges();
    }
    for (const [id, wy] of this.charredCanopyWorldY) {
      if (wy < cutoff) {
        this.charredCanopyWorldY.delete(id);
        this.charredCanopyIds.delete(id);
      }
    }
  }

  // ── Cosmetic Step (never reads or writes WorldState) ───────────────────────

  step(): void {
    // 1. Decay enemy barrel recoil offsets over 6 ticks.
    for (const [uid, r] of this.recoil) {
      r.remainingTicks--;
      if (r.remainingTicks <= 0) {
        this.recoil.delete(uid);
      } else {
        const mag = RECOIL_MAX_PX * (r.remainingTicks / r.maxTicks);
        r.offsetX = r.dirX * mag;
        r.offsetY = r.dirY * mag;
      }
    }

    // 2. Advance 24-tick boss blast-shutter slide animation (per-core, then derive top-level).
    if (this.boss.cores.length > 0) {
      for (let i = 0; i < this.boss.cores.length; i++) {
        const c = this.boss.cores[i]!;
        if (c.shutterAnimRemainingTicks > 0) {
          c.shutterAnimRemainingTicks--;
          c.shutterOpenT = Math.min(1, 1 - c.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
        } else if (c.armorBroken) {
          c.shutterOpenT = 1;
        }
      }
      const primary = this.boss.cores[0]!;
      this.boss.shutterAnimRemainingTicks = primary.shutterAnimRemainingTicks;
      this.boss.shutterOpenT = primary.shutterOpenT;
    } else if (this.boss.shutterAnimRemainingTicks > 0) {
      this.boss.shutterAnimRemainingTicks--;
      this.boss.shutterOpenT = Math.min(1, 1 - this.boss.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
    } else if (this.boss.armorBroken) {
      this.boss.shutterOpenT = 1;
    }

    // 2b. Decay S1 pre-surge lunge exhaust warning countdown (48t).
    if (this.boss.lungeWarningTicks > 0) {
      this.boss.lungeWarningTicks--;
      if (this.boss.lungeWarningTicks === 0) {
        this.boss.lungeExhaustActive = false;
      }
    }

    // 3. Age charred ground husks & emit lazy dark smoke (alpha <= 0.70).
    for (const h of this.husks) {
      if (!h.active) continue;
      h.ageTicks++;
      if (h.ageTicks >= h.maxTicks) {
        h.active = false;
        continue;
      }
      const screenY = h.y + (this.lastScrollPx - h.scrollAtSpawnPx);
      if (screenY > PLAYFIELD_H + 40) {
        h.active = false;
        continue;
      }
      const smokeCadence = h.ageTicks < 240 ? 10 : 16;
      if (!h.sinking && (h.ageTicks + h.smokePhase) % smokeCadence === 0 && screenY >= -20) {
        this.sink.spawnSmokePuff(
          h.x + this.srand() * 3,
          h.y - 2,
          0.12 + this.srand() * 0.15,
          -0.3 - this.sink.rand() * 0.2,
          h.ageTicks < 240 ? 10 + Math.round(this.sink.rand() * 3) : 8 + Math.round(this.sink.rand() * 3),
          Math.min(HUSK_SMOKE_MAX_ALPHA, 0.45 + this.sink.rand() * 0.15),
          this.sink.rand() < 0.5 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
          32,
          h.scrollAtSpawnPx,
        );
      }
    }

    // 4. Advance wingtip contrail ribbons.
    stepContrailRibbon(this.contrails[0][0]);
    stepContrailRibbon(this.contrails[0][1]);
    stepContrailRibbon(this.contrails[1][0]);
    stepContrailRibbon(this.contrails[1][1]);
  }

  activeHuskCount(): number {
    let n = 0;
    for (const h of this.husks) if (h.active) n++;
    return n;
  }
}
