import type { EnemyId, EnemyPathKind } from '@content/types';
import { MAX_ENEMIES } from '@sim/constants';
import type { SimEvent, SimEventSize } from '@sim/state/events';
import type { WorldState } from '@sim/state/world';
import { BIOME_THEMES, biomeForSector } from '../biomes';
import { PLAYFIELD_H, V03_LIVING } from '../palette';
import type { SurfaceKind, TerrainBridgeAnchor, TerrainSurfaceSampler } from '../terrain/types';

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

export interface GroundDestroyedResult {
  readonly surface: SurfaceKind;
  readonly waterKill: boolean;
  readonly spawnCrater: boolean;
  readonly huskKind: HuskKind;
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

export const MAX_HUSKS = 48;
export const HUSK_MAX_TICKS = 900;
export const HUSK_SMOKE_MAX_ALPHA = 0.7;
export const BRIDGE_COLLAPSE_PAD_PX = 34;
export const OFFSCREEN_PRUNE_MARGIN_PX = 120;
export const TRAIN_TRACK_X = 220;
export const TRAIN_CARS = 4;
const TRAIN_CAR_SPACING_PX = 28;
const TRAIN_WORLD_DRIFT_PER_TICK = 0.25;
/** World-Y offset past `railStartWorldY` where `railBlend >= 0.8` (`smoothstep(0, 48, 36) = 0.844`). */
const TRAIN_RAIL_ESTABLISHED_OFFSET_PX = 36;
/** Spawn lead past `railStartWorldY` so the locomotive stays on `railBlend >= 0.8` all the way off-screen. */
const TRAIN_RAIL_SPAWN_LEAD_PX = 144;

/** Dry-turf no-op sampler used when no `TerrainSurfaceSampler` is injected. */
export const DEFAULT_TERRAIN_SAMPLER: TerrainSurfaceSampler = {
  sampleSurface(): SurfaceKind {
    return 'turf';
  },
  findBridgeNear(): TerrainBridgeAnchor | null {
    return null;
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

/** Optional `BiomeTerrainField` / `Sector1TerrainField` extensions consumed cleanly. */
interface TerrainFieldExt extends TerrainSurfaceSampler {
  readonly hasDecorativeTrain?: boolean;
  setDestroyedBridges?(ids: ReadonlySet<number> | null): void;
  getRailStartWorldY?(): number | null;
  getApronStartWorldY?(): number | null;
  railBlendAt?(worldY: number): number;
}

export interface DeadEnemy {
  readonly uid: number;
  readonly enemyId: EnemyId;
  readonly vx: number;
  readonly vy: number;
}

interface CachedEnemySlot {
  layer: 'ground' | 'air';
  active: boolean;
  uid: number;
  enemyId: EnemyId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  path: EnemyPathKind;
}

/** Sector-local ground effects and the enemy snapshots used to resolve kills. */
export class GroundAftermath {
  private readonly sink: LivingWorldVfxSink;
  private sampler: TerrainSurfaceSampler;

  /** Dedicated 48-slot charred ground husk ring buffer (never evicted by craters or tread ruts). */
  readonly husks: HuskFx[];
  private huskCursor = 0;

  /** Collapsed bridge anchor IDs (pruned once `worldY < scrollPx - 120`). */
  readonly destroyedBridgeIds = new Set<number>();
  private readonly destroyedBridgeWorldY = new Map<number, number>();

  /** Decorative Armored Freight Train state (Sector 1 Seg 5–6 rail corridor). */
  readonly train: FreightTrainState = {
    active: false,
    x: TRAIN_TRACK_X,
    worldY: 0,
    cars: TRAIN_CARS,
    steamPhase: 0,
  };

  // Preallocated slot caches (zero per-tick allocations)
  private readonly enemyCache: CachedEnemySlot[];
  private readonly seenInactiveSlotUid = new Int32Array(MAX_ENEMIES);
  private consumedDeadSlotTick = -1;
  private readonly consumedDeadSlotUids = new Set<number>();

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

    this.enemyCache = [];
    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.enemyCache.push({
        layer: 'ground',
        active: false,
        uid: 0,
        enemyId: null,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        path: 'scroll_ground',
      });
    }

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

  private srand(): number {
    return this.sink.rand() * 2 - 1;
  }

  resetTrain(): void {
    this.train.x = TRAIN_TRACK_X;
    this.train.worldY = 0;
    this.train.cars = TRAIN_CARS;
  }

  clearSectorAftermath(): void {
    this.huskCursor = 0;
    for (const h of this.husks) {
      h.active = false;
      h.ageTicks = 0;
      h.smokePhase = 0;
    }
    for (const c of this.enemyCache) {
      c.active = false;
      c.uid = 0;
      c.enemyId = null;
    }
    this.seenInactiveSlotUid.fill(0);
    this.consumedDeadSlotTick = -1;
    this.consumedDeadSlotUids.clear();
    this.destroyedBridgeIds.clear();
    this.destroyedBridgeWorldY.clear();
    this.syncDestroyedBridges();

    this.train.active = false;
    this.train.steamPhase = 0;
  }

  observeTimeline(world: Readonly<WorldState>, scrollPx: number): void {
    this.sampler.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);
    this.syncDestroyedBridges();
  }

  /**
   * Handle `enemy_destroyed` for `e.kind === 'ground'`:
   * - Collapse any intact bridge within `34 px`.
   * - Route surface through `sampler.sampleSurface()`: over `'water'`, suppress craters/husks
   *   and emit muted cyan-grey geyser + concentric ripple.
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
    dead: DeadEnemy | null = this.resolveDeadEnemy(e, world),
  ): GroundDestroyedResult {
    const biome = world ? biomeForSector(world.timeline.sectorId) : BIOME_THEMES.emerald_foothills;
    if (biome.hasDestructibleBridges) this.tryCollapseBridgeNear(x, y, scrollPx, biome.waterMode);

    const surface = this.sampler.sampleSurface(x, y, scrollPx);
    if (surface === 'water') {
      this.emitWaterGeyserAndRipple(x, y, scrollPx);
      const enemyId = dead?.enemyId;
      if (enemyId) this.spawnHusk(huskKindForEnemyId(enemyId), x, y, scrollPx, enemyId, true);
      return {
        surface,
        waterKill: true,
        spawnCrater: false,
        huskKind: 'none',
      };
    }

    if (surface === 'slag') {
      this.emitSlagSplash(x, y, scrollPx);
      return {
        surface,
        waterKill: false,
        spawnCrater: false,
        huskKind: 'none',
      };
    }

    if (surface === 'cloud_abyss') {
      return {
        surface,
        waterKill: false,
        spawnCrater: false,
        huskKind: 'none',
      };
    }

    const deadEnemyId = dead?.enemyId;
    const huskKind = deadEnemyId !== undefined ? huskKindForEnemyId(deadEnemyId) : huskKindForFallbackSize(e.size);
    if (huskKind !== 'none' || (deadEnemyId != null && hasPerEnemyWreck(deadEnemyId))) {
      this.spawnHusk(huskKind, x, y, scrollPx, deadEnemyId ?? null);
    }
    return {
      surface,
      waterKill: false,
      spawnCrater: true,
      huskKind,
    };
  }

  /** Collapse a nearby bridge on bombs (if the biome allows). */
  handleBombBlast(x: number, y: number, scrollPx: number, world?: Readonly<WorldState>): void {
    const biome = world ? biomeForSector(world.timeline.sectorId) : BIOME_THEMES.emerald_foothills;
    if (biome.hasDestructibleBridges) {
      this.tryCollapseBridgeNear(x, y, scrollPx, biome.waterMode);
    }
  }

  /** Resolve a kill once, before the explosion and ground aftermath are emitted. */
  resolveDeadEnemy(e: Readonly<SimEvent>, world?: Readonly<WorldState>): DeadEnemy | null {
    if (!world || (e.kind !== 'ground' && e.kind !== 'air')) return null;
    if (e.tick !== this.consumedDeadSlotTick) {
      this.consumedDeadSlotTick = e.tick;
      this.consumedDeadSlotUids.clear();
    }
    const enemies = world.pools.enemies;
    const limit = Math.min(this.enemyCache.length, enemies.length);
    // freeSlot preserves the final position, including path changes and same-tick spawns.
    for (let i = 0; i < limit; i++) {
      const slot = enemies[i]!;
      if (slot.active || slot.bossPartId !== null || slot.layer !== e.kind || slot.enemyId === null ||
          slot.uid <= 0 || slot.uid === this.seenInactiveSlotUid[i] || this.consumedDeadSlotUids.has(slot.uid)) continue;
      if (slot.x === e.xFx && slot.y === e.yFx) {
        this.consumedDeadSlotUids.add(slot.uid);
        return slot as DeadEnemy;
      }
    }

    // A recycled slot may have lost its final position. Try its predicted pose, then its last observed pose.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < limit; i++) {
        const cached = this.enemyCache[i]!;
        if (!cached.active || cached.layer !== e.kind || this.consumedDeadSlotUids.has(cached.uid)) continue;
        const slot = enemies[i]!;
        if (slot.active && slot.uid === cached.uid) continue;
        const dy = cached.vy + (cached.path === 'scroll_ground' ? world.timeline.scrollSpeedFx : 0);
        if (cached.x + (pass ? 0 : cached.vx) !== e.xFx || cached.y + (pass ? 0 : dy) !== e.yFx) continue;
        this.consumedDeadSlotUids.add(cached.uid);
        return cached as DeadEnemy;
      }
    }
    return null;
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

  private tryCollapseBridgeNear(
    x: number,
    y: number,
    scrollPx: number,
    waterMode: 'river' | 'ocean' | 'slag' | 'oasis' | 'ice' | 'cloud_sea' = 'river',
  ): number | null {
    const bridge = this.sampler.findBridgeNear(x, y, scrollPx, BRIDGE_COLLAPSE_PAD_PX);
    if (!bridge || this.destroyedBridgeIds.has(bridge.id)) return null;

    const screenY = scrollPx + PLAYFIELD_H - bridge.worldY;
    if (screenY < 0 || screenY > PLAYFIELD_H) return null;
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

  refreshEnemyCache(world: Readonly<WorldState>): void {
    const enemies = world.pools.enemies;
    const limit = Math.min(this.enemyCache.length, enemies.length);
    for (let i = 0; i < limit; i++) {
      const en = enemies[i]!;
      const cached = this.enemyCache[i]!;
      if (en.active && en.bossPartId === null && en.enemyId !== null) {
        cached.layer = en.layer;
        cached.active = true;
        cached.uid = en.uid;
        cached.enemyId = en.enemyId;
        cached.x = en.x;
        cached.y = en.y;
        cached.vx = en.vx;
        cached.vy = en.vy;
        cached.path = en.path;
      } else {
        cached.active = false;
        cached.uid = 0;
        cached.enemyId = null;
      }
      this.seenInactiveSlotUid[i] = !en.active ? en.uid : 0;
    }
  }

  observeFreightTrain(world: Readonly<WorldState>, scrollPx: number, tickAdvanced: boolean): void {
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

  pruneOffscreenDestroyed(scrollPx: number): void {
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
  }

  step(scrollPx: number): void {
    // Age charred ground husks & emit lazy dark smoke (alpha <= 0.70).
    for (const h of this.husks) {
      if (!h.active) continue;
      h.ageTicks++;
      if (h.ageTicks >= h.maxTicks) {
        h.active = false;
        continue;
      }
      const screenY = h.y + (scrollPx - h.scrollAtSpawnPx);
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
  }

  activeHuskCount(): number {
    let n = 0;
    for (const h of this.husks) if (h.active) n++;
    return n;
  }
}
