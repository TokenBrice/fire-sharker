/**
 * Wave 2A — Toaplan Level Engine gates:
 *  - Deterministic integer piecewise-spline flight (exact `Angle1024` legs, `pause`, `fireActive` weapon gate,
 *    `speedBps`, authored ROM start coordinates, sector `'custom:N'` paths, clean off-screen exit)
 *  - Rear-ambush splines entering from below the bottom edge (417 px) instead of being culled on tick 1
 *  - Squadron-Wipe Bonus (+`SQUADRON_WIPE_BONUS_SCORE`, `formationBonusDrop`, `'squadron_wiped'`), no false trigger
 *    before the last member of a wave (or of a multi-event squadron) spawns, zero bonus once a single member escapes
 *    alive, and clean tracker release on pool exhaustion / segment cutoff
 *  - Scroll-Y-anchored `scroll_map` segments (exact `atScrollPx` triggers incl. `0`, `spacingTicks` trails, hand-over to boss)
 *  - Linked multi-turret heavy vehicles (zero-lag parent tracking in any slot order, individual destroyability,
 *    cascade on hull death, same-tick death-AoE settlement; every kill pays pure Score + Capacitor)
 *  - Schema round-trip (clone / serialize / deserialize / hash, `SIM_SCHEMA_VERSION = 6`) plus pre-field
 *    snapshot compatibility for the Wave 2A fields
 *  - Classic 10-stage campaign advancement through `resolveCampaignOrder` with the built-in 9-pause Refit cadence
 *    (odd stages Overhaul, even stages Module), campaign-aware finality and the Full-Clear Bonus
 *
 * v0.7: every world launches through `createV07WorldInit` / `createWorldFromV07Init` (weapon-bound aircraft with
 * resolved `combatStats`), combat systems receive the live Overhaul context, Score is pure (former Salvage yields
 * are Score) and Refit Bays resolve through the replay-safe `applyDraftCommandToWorld`.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_FLIGHT_PATHS, resolveFlightPath, type SplinePathDef } from '@content/flightPaths';
import { CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import type { WeaponId } from '@content/types';
import type { DraftCommand, RefitSlotKind } from '@content/v07SimTypes';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import {
  resolveCampaignOrder,
  resolveSectorDef,
  type BossDef,
  type BossId,
  type CampaignSectorId,
  type ClassicSectorId,
  type ContentRegistry,
  type EnemyDef,
  type ScrollSpawnEventDef,
  type SectorDef,
  type SectorId,
  type SectorTakeoffIntroDef,
  type SpawnEventDef,
} from '@content/types';
import {
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  FX_SCALE,
  HEAVY_KILL_HITSTOP_TICKS,
  MAX_ACTIVE_FORMATIONS,
  PLAYER_MAX_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SECTOR_CLEAR_GRACE_TICKS,
  SIM_SCHEMA_VERSION,
  SQUADRON_WIPE_BONUS_SCORE,
} from '@sim/constants';
import { divTrunc, fxCos, fxMul, fxSin, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { clearEvents, getEvents, type SimEvent } from '@sim/state/events';
import { OVERHAUL_MASK, TROPHY_MASK } from '@sim/state/pilotStats';
import { ENEMY_DEFAULTS, allocEnemyBullet, allocPlayerShot, freeSlot, type EnemySlot } from '@sim/state/pools';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  deserializeWorldState,
  restoreWorldState,
  serializeWorldState,
  type WorldState,
  type WorldRules,
} from '@sim/state/world';
import { spawnBoss, stepBossAI } from '@sim/systems/boss';
import { getLiveOverhaulContext, stepCollisionsShatterAndBeacons, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { computeSortieMultiplierBps, spawnPickup } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { SEGMENT_FLAG, WEAPON_BEHAVIORS } from '@sim/systems/weapons/index';
import { refitScheduleEntryFor } from '@sim/systems/progression';
import { buildOverhaulOffer, createEmptyRefitOfferState, installPilotModules } from '@sim/systems/refitOffer';
import { initSectorTimeline, registerFormationMember, recordFormationKill, spawnEnemyFromEvent, stepTimeline } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init, pickRefitOfferForBot } from './bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const { contentHash: _prodHash, ...PROD_BASE } = CONTENT_REGISTRY;
/** Production content minus the built-in Classic overlay, so local registries opt into it explicitly. */
const { classicSectors: _prodClassicSectors, classicSectorOrder: _prodClassicOrder, ...BASE_WITHOUT_CLASSIC } = PROD_BASE;
/**
 * Engine-contract fixtures pin authored spawn / cull ticks, so their enemies carry no v0.8 art extents (no spawn
 * lead-in, 40 px cull margins). The R1 lead-in and sprite-sized margins are covered by their own suite below.
 */
const CONTRACT_ENEMIES = Object.fromEntries(
  Object.entries(PROD_BASE.enemies).map(([id, def]) => {
    const { visHalfWFx: _w, visHalfHFx: _h, ...rest } = def;
    return [id, rest];
  }),
) as unknown as ContentRegistry['enemies'];

const T_SPLINE = 'sec_t_spline' as unknown as SectorId;
const T_FORMATION = 'sec_t_formation' as unknown as SectorId;
const T_SCROLL_MAP = 'sec_t_scroll_map' as unknown as SectorId;
const T_TURRETS = 'sec_t_turrets' as unknown as SectorId;
const T_ROUNDTRIP = 'sec_t_roundtrip' as unknown as SectorId;

// Strip Core S1's takeoffIntro from the synthetic test template so unit fixtures start straight in live combat.
const { takeoffIntro: _omitTemplateTakeoff, ...TEMPLATE }: SectorDef = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills;

/** 5-leg authored path exercising every `SplineStepDef` field against an exact integer trace. */
const ROM_PATH: SplinePathDef = {
  id: 'rom_dive',
  startXFx: 135 * FX_SCALE,
  startYFx: 80 * FX_SCALE,
  steps: [
    { angle1024: 0, durationTicks: 10, fireActive: true },
    { angle1024: 256, durationTicks: 8, fireActive: false },
    { angle1024: 960, durationTicks: 6, pause: true, fireActive: true },
    { angle1024: 768, durationTicks: 5, speedBps: 5_000 },
    { angle1024: 512, durationTicks: 4, speedBps: 25_000 },
  ],
};

/** On-screen hold: 100t weapons cold, then 100t weapons live, never moving. */
const GATE_PATH: SplinePathDef = {
  id: 'rom_gate',
  startXFx: 135 * FX_SCALE,
  startYFx: 128 * FX_SCALE,
  steps: [
    { angle1024: 256, durationTicks: 100, fireActive: false, pause: true },
    { angle1024: 256, durationTicks: 100, fireActive: true, pause: true },
  ],
};

/** Rear ambush: spawns 57 px below the playfield (ROM authored entries reach y = 417 px), climbs in, then leaves. */
const REAR_AMBUSH_PATH: SplinePathDef = {
  id: 'rom_rear_ambush',
  startXFx: 135 * FX_SCALE,
  startYFx: 417 * FX_SCALE,
  steps: [
    { angle1024: 768, durationTicks: 120, fireActive: true },
    { angle1024: 256, durationTicks: 120, fireActive: true },
  ],
};
/** Parks below the bottom edge for its whole (single) leg: nothing keeps it alive past the entry grace. */
const PARKED_BELOW_PATH: SplinePathDef = {
  id: 'rom_parked_below',
  startXFx: 200 * FX_SCALE,
  startYFx: 417 * FX_SCALE,
  steps: [{ angle1024: 768, durationTicks: 360, pause: true, fireActive: true }],
};
/** Long climb from below the bottom edge: exercises the bounded climbing grace. */
const LONG_CLIMB_PATH: SplinePathDef = {
  id: 'rom_long_climb',
  startXFx: 200 * FX_SCALE,
  startYFx: 417 * FX_SCALE,
  steps: [{ angle1024: 768, durationTicks: 360, fireActive: true }],
};
/** Final leg parks forever unless the engine resumes it after `durationTicks`. */
const HOLD_EXIT_PATH: SplinePathDef = {
  id: 'rom_hold_exit',
  startXFx: 135 * FX_SCALE,
  startYFx: 200 * FX_SCALE,
  steps: [{ angle1024: 256, durationTicks: 30, pause: true, fireActive: true }],
};
/** Final leg at zero speed: holds still for its duration, then must exit along its heading. */
const ZERO_SPEED_EXIT_PATH: SplinePathDef = {
  id: 'rom_zero_speed_exit',
  startXFx: 135 * FX_SCALE,
  startYFx: 200 * FX_SCALE,
  steps: [{ angle1024: 768, durationTicks: 20, speedBps: 0, fireActive: true }],
};
/** Authored start with one axis only. */
const X_ONLY_PATH: SplinePathDef = {
  id: 'rom_x_only',
  startXFx: 40 * FX_SCALE,
  steps: [{ angle1024: 256, durationTicks: 60 }],
};
const Y_ONLY_PATH: SplinePathDef = {
  id: 'rom_y_only',
  startYFx: 96 * FX_SCALE,
  steps: [{ angle1024: 256, durationTicks: 60 }],
};

const SCOUT_SPEED_FX = CONTENT_REGISTRY.enemies.enemy_scout_fighter.moveSpeedFx;

function wave(overrides: Partial<SpawnEventDef> & Pick<SpawnEventDef, 'enemyId'>): SpawnEventDef {
  return {
    atTick: 0,
    count: 1,
    spacingTicks: 0,
    xFracBps: 5_000,
    xStepBps: 0,
    entryOffsetFx: 0,
    hpScaleBps: 10_000,
    path: 'straight',
    ...overrides,
  };
}

function scrollWave(overrides: Partial<ScrollSpawnEventDef> & Pick<ScrollSpawnEventDef, 'enemyId'>): ScrollSpawnEventDef {
  return {
    atScrollPx: 0,
    count: 1,
    spacingTicks: 0,
    xFracBps: 5_000,
    xStepBps: 0,
    entryOffsetFx: 0,
    hpScaleBps: 10_000,
    path: 'straight',
    ...overrides,
  };
}

function sector(id: SectorId, segments: SectorDef['segments'], extra: Partial<SectorDef> = {}): SectorDef {
  return { ...TEMPLATE, id, index: 0, segments, ...extra };
}

interface RegistrySpec {
  readonly sectors: readonly SectorDef[];
  readonly sectorOrder: readonly SectorId[];
  readonly bosses?: Readonly<Partial<Record<BossId, BossDef>>>;
  /** Keep the v0.8 art extents (spawn lead-in, sprite-sized cull margins); off for engine-contract fixtures. */
  readonly artExtents?: boolean;
  readonly classic?: {
    readonly sectors: Readonly<Record<ClassicSectorId, SectorDef<ClassicSectorId>>>;
    readonly order: readonly ClassicSectorId[];
  };
}

/** v0.8 D6: steps through a pending hit-stop (whole-world frozen ticks); returns how many ticks it froze. */
function drainHitStop(world: WorldState, registry: ContentRegistry): number {
  let frozen = 0;
  while (world.hitStopTicks > 0) {
    stepWorld(world, 0, 0, registry);
    frozen += 1;
  }
  return frozen;
}

function buildRegistry(spec: RegistrySpec): ContentRegistry {
  const sectors = { ...PROD_BASE.sectors } as Record<string, SectorDef>;
  for (const def of spec.sectors) sectors[def.id] = def;
  const bosses = spec.bosses !== undefined ? ({ ...PROD_BASE.bosses, ...spec.bosses } as ContentRegistry['bosses']) : PROD_BASE.bosses;
  const base: Omit<ContentRegistry, 'contentHash'> = {
    ...BASE_WITHOUT_CLASSIC,
    enemies: spec.artExtents === true ? PROD_BASE.enemies : CONTRACT_ENEMIES,
    bosses,
    sectors: sectors as unknown as ContentRegistry['sectors'],
    sectorOrder: spec.sectorOrder,
    ...(spec.classic !== undefined ? { classicSectors: spec.classic.sectors, classicSectorOrder: spec.classic.order } : {}),
  };
  return { ...base, contentHash: computeContentHash(base) };
}

const SPLINE_SECTOR = sector(T_SPLINE, [{ kind: 'fixed_set_piece', index: 0, durationTicks: 600, scrollSpeedFx: 256, events: [] }], {
  customFlightPaths: [ROM_PATH, GATE_PATH, REAR_AMBUSH_PATH, PARKED_BELOW_PATH, LONG_CLIMB_PATH, HOLD_EXIT_PATH, ZERO_SPEED_EXIT_PATH, X_ONLY_PATH, Y_ONLY_PATH],
});
const SPLINE_REGISTRY = buildRegistry({ sectors: [SPLINE_SECTOR], sectorOrder: [T_SPLINE] });

/** Solo Cyan Shrike (`wpn_spread`): 1 shield, 1/2 bombs, 736 Fx move speed, Lv 1. */
const P1_WEAPON: WeaponId = 'wpn_spread';
const P1_START_BOMBS: number = WEAPON_PLANES.wpn_spread.startBombs;
const P1_MOVE_SPEED_FX: number = WEAPON_PLANES.wpn_spread.moveSpeedFx;

/** v0.7 world through the canonical launch path, its sector timeline entered at segment 0. */
function makeWorld(registry: ContentRegistry, sectorId: CampaignSectorId, rules: Partial<WorldRules> = {}): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId, registry, weapons: [P1_WEAPON, null], startWeaponLevel: 1, rules });
  return createWorldFromV07Init(init, registry);
}

/** Pure Score a non-coop-only enemy kill pays (`settleKills`): its base `score` plus its former Salvage yield (`scoreValue`). */
function killScore(def: EnemyDef): number {
  return def.score + def.bonusScore;
}

function activeEnemies(world: WorldState): EnemySlot[] {
  return world.pools.enemies.filter((e) => e.active && e.bossPartId === null);
}

function enemiesOf(world: WorldState, enemyId: string): EnemySlot[] {
  return activeEnemies(world).filter((e) => e.enemyId === enemyId);
}

function eventsOf(world: WorldState, type: SimEvent['type']): SimEvent[] {
  return getEvents(world.events).filter((e) => e.type === type);
}

function countActiveBullets(world: WorldState): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) {
    if (b.active) count += 1;
  }
  return count;
}

function activePickups(world: WorldState): { kind: string; x: number; y: number }[] {
  return world.pools.pickups.filter((p) => p.active).map((p) => ({ kind: p.kind, x: p.x, y: p.y }));
}

function formationOf(world: WorldState, id: number) {
  return world.timeline.formations.find((slot) => slot.id === id) ?? null;
}

/** Marks every normal enemy slot except the last `keepFree` as occupied by a dummy (`enemyId === null`). */
function fillPoolExcept(w: WorldState, keepFree: number): void {
  const pool = w.pools.enemies;
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length - keepFree; i++) pool[i]!.active = true;
}

function releaseDummies(w: WorldState): void {
  for (const slot of w.pools.enemies) {
    if (slot.active && slot.enemyId === null) slot.active = false;
  }
}

/** Settles every enemy whose hull is already at 0 HP as a player kill (no player shots in flight). */
function settleDeaths(world: WorldState, registry: ContentRegistry): void {
  stepPlayerDamageAndKills(world, registry, getLiveOverhaulContext(world, registry));
}

/** Advances pure motion / enemy AI by `ticks` steps (no timeline, no collisions). */
function stepMotion(world: WorldState, registry: ContentRegistry, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepMotionAndEnemyAI(world, registry, getLiveOverhaulContext(world, registry));
}

/** Advances the timeline by `ticks` steps (no motion, no collisions). */
function stepTimelineTicks(world: WorldState, registry: ContentRegistry, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepTimeline(world, registry);
}

/** Drives every active enemy bullet slot to inactive so a single tick's volley can be counted in isolation. */
function clearEnemyBullets(world: WorldState): void {
  for (let i = 0; i < world.pools.enemyBullets.length; i++) freeSlot(world.pools.enemyBullets, i);
}

/* ------------------------------------------------------------------ */
/* 1. Deterministic integer piecewise-spline flight                   */
/* ------------------------------------------------------------------ */

describe('Toaplan Level Engine — integer piecewise-spline flight', () => {
  it('spawns on the path start coordinates (xFracBps < 0 sentinel), flies exact Angle1024 legs, pauses, gates weapons and exits the field', () => {
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:0', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const enemy = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect(enemy.splinePathKey).toBe('custom:0');
    expect(enemy.splineStepIdx).toBe(0);
    expect(enemy.splineStepTicks).toBe(0);
    expect([enemy.x, enemy.y]).toEqual([135 * FX_SCALE, 80 * FX_SCALE]);
    // Leg 0 velocity comes from step 0 at the spawn tick: due right at the host cruise speed, weapons live.
    expect([enemy.vx, enemy.vy, enemy.splineFireActive]).toEqual([SCOUT_SPEED_FX, 0, true]);

    const step = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) stepMotionAndEnemyAI(world, SPLINE_REGISTRY, getLiveOverhaulContext(world, SPLINE_REGISTRY));
    };

    step(1);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y]).toEqual([0, 1, 135 * FX_SCALE + SCOUT_SPEED_FX, 80 * FX_SCALE]);
    step(9);
    // Leg 0 (angle 0, 10t): +384 Fx/tick due right.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y]).toEqual([0, 10, 38_400, 20_480]);

    step(1);
    // Leg 1 (angle 256, 8t, fireActive: false): due down, weapons held.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.vx, enemy.vy, enemy.splineFireActive]).toEqual([1, 1, 0, SCOUT_SPEED_FX, false]);
    step(7);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y]).toEqual([1, 8, 38_400, 23_552]);

    step(1);
    // Leg 2 (pause, 6t): dead still while the weapons stay live.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.vx, enemy.vy, enemy.splineFireActive]).toEqual([2, 1, 0, 0, true]);
    step(5);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y]).toEqual([2, 6, 38_400, 23_552]);

    step(1);
    // Leg 3 (angle 768, speedBps 5_000): straight up at 50% cruise = 192 Fx/tick.
    const halfSpeed = scaleBps(SCOUT_SPEED_FX, 5_000);
    expect([enemy.splineStepIdx, enemy.vx, enemy.vy]).toEqual([3, fxMul(fxCos(768), halfSpeed), fxMul(fxSin(768), halfSpeed)]);
    expect([enemy.vx, enemy.vy]).toEqual([0, -192]);
    step(4);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y]).toEqual([3, 5, 38_400, 23_552 - 5 * 192]);

    step(1);
    // Leg 4 (last leg, angle 512, speedBps 25_000): due left at 250% cruise = 960 Fx/tick.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.vx, enemy.vy]).toEqual([4, 1, -960, 0]);
    step(3);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y]).toEqual([4, 4, 38_400 - 4 * 960, 22_592]);

    // Past the last leg the unit keeps flying smoothly along it (index pinned, no snap) until it leaves the field.
    step(10);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.vx, enemy.vy, enemy.x]).toEqual([4, 14, -960, 0, 38_400 - 14 * 960]);
    expect(enemy.active).toBe(true);
    // x(step) = 38_400 - 960 * (step - 29): the side cull margin (-10_240 Fx) is crossed on step 80.
    step(36);
    expect([enemy.x, enemy.ageTicks]).toEqual([-9_600, 79]);
    expect(enemy.active).toBe(true);
    step(1);
    expect(enemy.active).toBe(false);
    expect(activeEnemies(world)).toHaveLength(0);
  });

  it('gates enemy weapon firing on splineFireActive: timers park at 1 on a cold leg and fire on the first live-leg tick', () => {
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:1', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const enemy = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    const firstShotDelay = CONTENT_REGISTRY.enemies.enemy_scout_fighter.attacks[0]!.firstShotDelayTicks;
    const step = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) stepMotionAndEnemyAI(world, SPLINE_REGISTRY, getLiveOverhaulContext(world, SPLINE_REGISTRY));
    };

    step(firstShotDelay + 10);
    expect([enemy.x, enemy.y]).toEqual([135 * FX_SCALE, 128 * FX_SCALE]);
    expect(enemy.splineFireActive).toBe(false);
    // The 60t first-shot timer expired long ago but the cold leg holds the volley.
    expect(enemy.attackTimers[0]).toBe(1);
    expect(countActiveBullets(world)).toBe(0);

    // Tick 101 enters the live leg: motion runs before attacks, so the volley goes out on this very tick.
    step(100 - firstShotDelay - 10 + 1);
    expect(enemy.splineFireActive).toBe(true);
    expect(countActiveBullets(world)).toBe(1);
    expect(enemy.attackTimers[0]).toBe(CONTENT_REGISTRY.enemies.enemy_scout_fighter.attacks[0]!.cooldownTicks);
  });

  it('resolves built-in library paths and per-leg speedBps, and staggers a flock in Fx around an authored start', () => {
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    const sweep = BUILTIN_FLIGHT_PATHS.sweep_right_wave;
    expect(resolveFlightPath('sweep_right_wave')).toBe(sweep);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'sweep_right_wave', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const leader = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    const spd = scaleBps(SCOUT_SPEED_FX, sweep.steps[0]!.speedBps!);
    expect([leader.x, leader.y]).toEqual([sweep.startXFx, sweep.startYFx]);
    expect([leader.vx, leader.vy]).toEqual([fxMul(fxCos(64), spd), fxMul(fxSin(64), spd)]);
    expect([leader.vx, leader.vy]).not.toEqual([SCOUT_SPEED_FX, 0]);

    // Flock: members trail the authored start by `xStepBps` Fx; `spacingTicks` spreads them over time.
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:0', xFracBps: -1, xStepBps: 512 }), 2, SPLINE_REGISTRY);
    const flock = enemiesOf(world, 'enemy_scout_fighter');
    expect(flock).toHaveLength(2);
    expect([flock[1]!.x, flock[1]!.y]).toEqual([ROM_PATH.startXFx! + 2 * 512, ROM_PATH.startYFx]);
    expect(flock[1]!.splinePathKey).toBe('custom:0');
  });

  it('falls back to a straight descent for unresolvable path references and keeps non-spline spawns on the spawner column', () => {
    const bare = buildRegistry({ sectors: [sector(T_SPLINE, SPLINE_SECTOR.segments)], sectorOrder: [T_SPLINE] });
    for (const splineId of ['custom:0', 'custom:9', 'not_a_path']) {
      const world = makeWorld(bare, T_SPLINE);
      spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId, xFracBps: 2_000 }), 0, bare);
      const enemy = enemiesOf(world, 'enemy_scout_fighter')[0]!;
      expect([enemy.splinePathKey, enemy.splineFireActive]).toEqual([splineId, true]);
      expect([enemy.x, enemy.y, enemy.vx, enemy.vy]).toEqual([scaleBps(PLAYFIELD_W_FX, 2_000), 0, 0, SCOUT_SPEED_FX]);
      stepMotionAndEnemyAI(world, bare, getLiveOverhaulContext(world, bare));
      expect(enemy.y).toBe(SCOUT_SPEED_FX);
    }
    for (const splineId of ['', 'custom:0']) {
      const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
      // Without the `xFracBps < 0` sentinel the spawner column/row win even when the path authors a start.
      spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId, xFracBps: 3_000, entryOffsetFx: 1_024 }), 0, SPLINE_REGISTRY);
      const enemy = enemiesOf(world, 'enemy_scout_fighter')[0]!;
      expect([enemy.x, enemy.y]).toEqual([scaleBps(PLAYFIELD_W_FX, 3_000), -1_024]);
    }
    const plain = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(plain, wave({ enemyId: 'enemy_scout_fighter', path: 'straight', xFracBps: 2_000 }), 1, SPLINE_REGISTRY);
    const enemy = enemiesOf(plain, 'enemy_scout_fighter')[0]!;
    expect([enemy.x, enemy.y, enemy.vx, enemy.vy, enemy.splinePathKey, enemy.splineFireActive]).toEqual([
      scaleBps(PLAYFIELD_W_FX, 2_000), 0, 0, SCOUT_SPEED_FX, '', true,
    ]);
  });

  it('is bit-identical across two independent spline runs (hash parity every tick)', () => {
    const run = (): WorldState => {
      const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
      spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:0', xFracBps: -1 }), 0, SPLINE_REGISTRY);
      spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_flank_interceptor', path: 'spline', splineId: 'sweep_left_wave', xFracBps: -1 }), 0, SPLINE_REGISTRY);
      return world;
    };
    const a = run();
    const b = run();
    for (let tick = 0; tick < 120; tick++) {
      stepMotionAndEnemyAI(a, SPLINE_REGISTRY, getLiveOverhaulContext(a, SPLINE_REGISTRY));
      stepMotionAndEnemyAI(b, SPLINE_REGISTRY, getLiveOverhaulContext(b, SPLINE_REGISTRY));
      expect(computeStateHash(a)).toBe(computeStateHash(b));
    }
    expect(serializeWorldState(a)).toEqual(serializeWorldState(b));
  });

  it('pushes an authored edge entry out so the whole hitbox clears the playfield edge, and leaves on-screen starts untouched', () => {
    const edge = sector(T_SPLINE, SPLINE_SECTOR.segments, {
      customFlightPaths: [
        { id: 'rom_shallow_left', startXFx: -8 * FX_SCALE, startYFx: 60 * FX_SCALE, steps: [{ angle1024: 0, durationTicks: 60 }] },
        { id: 'rom_shallow_right', startXFx: 278 * FX_SCALE, startYFx: 60 * FX_SCALE, steps: [{ angle1024: 512, durationTicks: 60 }] },
        { id: 'rom_shallow_top', startXFx: 135 * FX_SCALE, startYFx: -4 * FX_SCALE, steps: [{ angle1024: 256, durationTicks: 60 }] },
        { id: 'rom_shallow_bottom', startXFx: 135 * FX_SCALE, startYFx: 366 * FX_SCALE, steps: [{ angle1024: 768, durationTicks: 60 }] },
        { id: 'rom_deep_left', startXFx: -16 * FX_SCALE, startYFx: 60 * FX_SCALE, steps: [{ angle1024: 0, durationTicks: 60 }] },
      ],
    });
    const registry = buildRegistry({ sectors: [edge], sectorOrder: [T_SPLINE] });
    // v0.8 R2 (P2-3): spline edge clearance uses the body radius (scout 9 px); spawn lead-in clears the full drawn box.
    const radius = CONTENT_REGISTRY.enemies.enemy_scout_fighter.hitboxRadiusFx;
    const spawn = (splineId: string, xStepBps: number, index: number): readonly [number, number] => {
      const world = makeWorld(registry, T_SPLINE);
      spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId, xFracBps: -1, xStepBps }), index, registry);
      const e = enemiesOf(world, 'enemy_scout_fighter')[0]!;
      return [e.x, e.y];
    };
    // Each shallow start (8 px / 4 px past the edge) is pushed out to -(radius + 1 Fx) so the hitbox is strictly outside.
    expect(spawn('custom:0', 0, 0)).toEqual([-radius - 1, 60 * FX_SCALE]);
    expect(spawn('custom:1', 0, 0)).toEqual([PLAYFIELD_W_FX + radius + 1, 60 * FX_SCALE]);
    expect(spawn('custom:2', 0, 0)).toEqual([135 * FX_SCALE, -radius - 1]);
    expect(spawn('custom:3', 0, 0)).toEqual([135 * FX_SCALE, PLAYFIELD_H_FX + radius + 1]);
    // A start that already clears the edge keeps its exact authored coordinates.
    expect(spawn('custom:4', 0, 0)).toEqual([-16 * FX_SCALE, 60 * FX_SCALE]);
    // Staggered wingmen are guarded too: a positive xStepBps can no longer pull a trailing member onto the playfield,
    // while a wingman that already clears the edge keeps its exact staggered coordinates.
    expect(spawn('custom:0', 512, 1)).toEqual([-radius - 1, 60 * FX_SCALE]);
    expect(spawn('custom:0', -1_024, 1)).toEqual([-8 * FX_SCALE - 1_024, 60 * FX_SCALE]);
    // On-screen ROM starts are untouched.
    const onScreen = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(onScreen, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:0', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    expect([enemiesOf(onScreen, 'enemy_scout_fighter')[0]!.x, enemiesOf(onScreen, 'enemy_scout_fighter')[0]!.y]).toEqual([135 * FX_SCALE, 80 * FX_SCALE]);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Squadron-Wipe Bonus                                              */
/* ------------------------------------------------------------------ */

const FORMATION_EVENT = wave({
  enemyId: 'enemy_scout_fighter',
  count: 4,
  spacingTicks: 30,
  xFracBps: 2_000,
  xStepBps: 2_000,
  entryOffsetFx: 2_560,
  path: 'hover_then_leave',
  formationId: 7,
  formationBonusDrop: 'power',
});
const FORMATION_REGISTRY = buildRegistry({
  sectors: [sector(T_FORMATION, [{ kind: 'fixed_set_piece', index: 0, durationTicks: 900, scrollSpeedFx: 256, events: [FORMATION_EVENT] }])],
  sectorOrder: [T_FORMATION],
});

/** Steps the timeline until exactly `count` formation members are on the field. */
function spawnFormationMembers(world: WorldState, count: number): void {
  while (enemiesOf(world, 'enemy_scout_fighter').length < count) stepTimeline(world, FORMATION_REGISTRY);
}

describe('Toaplan Level Engine — Squadron-Wipe Bonus', () => {
  it('registers the whole wave at first spawn and never triggers before the last member has registered', () => {
    const world = makeWorld(FORMATION_REGISTRY, T_FORMATION);
    stepTimeline(world, FORMATION_REGISTRY);
    const first = enemiesOf(world, 'enemy_scout_fighter');
    expect(first).toHaveLength(1);
    expect(first[0]!.formationId).toBe(7);
    expect(first[0]!.formationDrop).toBe('power');
    expect(formationOf(world, 7)).toEqual({ id: 7, spawned: 1, remaining: 1, killedByPlayer: 0, totalExpected: 4 });

    // Member #1 dies before #2 spawns: 1 kill !== 4 expected, so no wipe and the tracker stays open.
    clearEvents(world.events);
    first[0]!.hpSub = 0;
    settleDeaths(world, FORMATION_REGISTRY);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(formationOf(world, 7)).toEqual({ id: 7, spawned: 1, remaining: 0, killedByPlayer: 1, totalExpected: 4 });
  });

  it('awards +1,500 score, the formationBonusDrop and a squadron_wiped event when ALL 4 members are destroyed', () => {
    const world = makeWorld(FORMATION_REGISTRY, T_FORMATION);
    spawnFormationMembers(world, 4);
    expect(formationOf(world, 7)).toEqual({ id: 7, spawned: 4, remaining: 4, killedByPlayer: 0, totalExpected: 4 });
    const members = enemiesOf(world, 'enemy_scout_fighter');
    const mult = computeSortieMultiplierBps(world, FORMATION_REGISTRY);
    const scoutScore = killScore(CONTENT_REGISTRY.enemies.enemy_scout_fighter); // score + former-Salvage yield, both pure Score

    for (let i = 0; i < 3; i++) {
      clearEvents(world.events);
      const before = world.economy.score;
      members[i]!.hpSub = 0;
      settleDeaths(world, FORMATION_REGISTRY);
      expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
      expect(world.economy.score).toBe(before + scaleBps(scoutScore, mult));
      expect(activePickups(world)).toHaveLength(0);
    }
    expect(formationOf(world, 7)).toEqual({ id: 7, spawned: 4, remaining: 1, killedByPlayer: 3, totalExpected: 4 });

    clearEvents(world.events);
    const before = world.economy.score;
    const last = members[3]!;
    last.hpSub = 0;
    settleDeaths(world, FORMATION_REGISTRY);
    expect(world.economy.score).toBe(before + scaleBps(scoutScore + SQUADRON_WIPE_BONUS_SCORE, mult));
    expect(SQUADRON_WIPE_BONUS_SCORE).toBe(1_500);
    const wiped = eventsOf(world, 'squadron_wiped');
    expect(wiped).toHaveLength(1);
    expect([wiped[0]!.xFx, wiped[0]!.yFx, wiped[0]!.value]).toEqual([last.x, last.y, SQUADRON_WIPE_BONUS_SCORE]);

    // The bonus drop lands on the last member's position and the tracker slot is released.
    expect(activePickups(world)).toEqual([{ kind: 'power', x: last.x, y: last.y }]);
    expect(formationOf(world, 7)).toBeNull();
    expect(activeEnemies(world)).toHaveLength(0);
  });

  it('awards ZERO squadron-wipe bonus when a single member escapes off-screen alive', () => {
    const world = makeWorld(FORMATION_REGISTRY, T_FORMATION);
    spawnFormationMembers(world, 4);
    const members = enemiesOf(world, 'enemy_scout_fighter');
    for (let i = 0; i < 3; i++) members[i]!.hpSub = 0;
    settleDeaths(world, FORMATION_REGISTRY);
    expect(formationOf(world, 7)).toEqual({ id: 7, spawned: 4, remaining: 1, killedByPlayer: 3, totalExpected: 4 });

    // The survivor drifts off the bottom edge alive: resolved WITHOUT a kill.
    const escapee = members[3]!;
    escapee.y = PLAYFIELD_H_FX + 30_000;
    escapee.ageTicks = 300;
    clearEvents(world.events);
    const before = world.economy.score;
    stepMotionAndEnemyAI(world, FORMATION_REGISTRY, getLiveOverhaulContext(world, FORMATION_REGISTRY));
    expect(escapee.active).toBe(false);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(world.economy.score).toBe(before);
    expect(activePickups(world)).toHaveLength(0);
    // Failed wave: fully resolved, so the slot is released for the next formation.
    expect(formationOf(world, 7)).toBeNull();

    // Escape-first ordering: the escape resolves before the remaining kills settle in the same tick.
    const late = makeWorld(FORMATION_REGISTRY, T_FORMATION);
    spawnFormationMembers(late, 4);
    const lateMembers = enemiesOf(late, 'enemy_scout_fighter');
    lateMembers[0]!.y = PLAYFIELD_H_FX + 30_000;
    lateMembers[0]!.ageTicks = 300;
    for (let i = 1; i < 4; i++) lateMembers[i]!.hpSub = 0;
    const lateBefore = late.economy.score;
    stepMotionAndEnemyAI(late, FORMATION_REGISTRY, getLiveOverhaulContext(late, FORMATION_REGISTRY));
    settleDeaths(late, FORMATION_REGISTRY);
    expect(eventsOf(late, 'squadron_wiped')).toHaveLength(0);
    expect(late.economy.score).toBe(lateBefore + 3 * scaleBps(killScore(CONTENT_REGISTRY.enemies.enemy_scout_fighter), computeSortieMultiplierBps(late, FORMATION_REGISTRY)));
    expect(formationOf(late, 7)).toBeNull();
  });

  it('defaults the bonus drop to a 5-medal cache when no formationBonusDrop is authored', () => {
    const registry = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 900,
            scrollSpeedFx: 256,
            events: [wave({ enemyId: 'enemy_scout_fighter', count: 2, formationId: 8, path: 'hover_then_leave' })],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    const world = makeWorld(registry, T_FORMATION);
    stepTimeline(world, registry);
    const members = enemiesOf(world, 'enemy_scout_fighter');
    expect(members).toHaveLength(2);
    expect(members[0]!.formationDrop).toBeNull();
    for (const m of members) m.hpSub = 0;
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(1);
    const pickups = activePickups(world);
    expect(pickups).toHaveLength(5);
    expect(pickups.every((p) => p.kind === 'medal')).toBe(true);
  });

  it('tracks at most MAX_ACTIVE_FORMATIONS squadrons, releases resolved slots for reuse, and clears on sector init', () => {
    const world = makeWorld(FORMATION_REGISTRY, T_FORMATION);
    const t = world.timeline;
    expect(t.formations).toHaveLength(MAX_ACTIVE_FORMATIONS);
    expect(MAX_ACTIVE_FORMATIONS).toBe(16);
    for (let id = 1; id <= MAX_ACTIVE_FORMATIONS; id++) {
      expect(registerFormationMember(t, id, 2, 0)).toBe(true);
    }
    expect(registerFormationMember(t, 999, 2, 0)).toBe(false);

    // An unresolved wave keeps its slot: one kill of two expected members is not a resolution.
    expect(recordFormationKill(t, 1)).toBe(false);
    expect(formationOf(world, 1)).toEqual({ id: 1, spawned: 1, remaining: 0, killedByPlayer: 1, totalExpected: 2 });
    expect(registerFormationMember(t, 999, 2, 0)).toBe(false);
    expect(registerFormationMember(t, 1, 2, 1)).toBe(true);
    expect(recordFormationKill(t, 1)).toBe(true);
    expect(formationOf(world, 1)).toBeNull();
    expect(registerFormationMember(t, 999, 2, 0)).toBe(true);
    expect(formationOf(world, 999)!.id).toBe(999);

    initSectorTimeline(world, T_FORMATION, 0, FORMATION_REGISTRY);
    expect(t.formations.every((slot) => slot.id === 0 && slot.spawned === 0 && slot.remaining === 0 && slot.killedByPlayer === 0 && slot.totalExpected === 0)).toBe(true);
  });

  it('drops a formation member that overflows the full tracker into untracked flight (no bonus, no crash)', () => {
    const world = makeWorld(FORMATION_REGISTRY, T_FORMATION);
    // 16 foreign squadrons (ids 100..115) exhaust the tracker before wave 7 spawns.
    for (let id = 100; id < 100 + MAX_ACTIVE_FORMATIONS; id++) registerFormationMember(world.timeline, id, 1, 0);
    stepTimeline(world, FORMATION_REGISTRY);
    const member = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect(member.formationId).toBe(0);
    member.hpSub = 0;
    clearEvents(world.events);
    settleDeaths(world, FORMATION_REGISTRY);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
  });

  it('does not leak a formation tracker when all 16 slots are full on member 0 and a slot frees before later members (distinct from enemy pool exhaustion)', () => {
    // 1) Single-event 2-member wave: tracker full on member 0, freed before member 1.
    const singleReg = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 300,
            scrollSpeedFx: 256,
            events: [wave({ enemyId: 'enemy_scout_fighter', count: 2, atTick: 0, spacingTicks: 10, formationId: 31, formationBonusDrop: 'power', path: 'hover_then_leave' })],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    const single = makeWorld(singleReg, T_FORMATION);
    for (let id = 100; id < 100 + MAX_ACTIVE_FORMATIONS; id++) registerFormationMember(single.timeline, id, 1, 0);
    stepTimelineTicks(single, singleReg, 1); // tick 0: member 0 spawns untracked
    const first = enemiesOf(single, 'enemy_scout_fighter');
    expect(first).toHaveLength(1);
    expect(first[0]!.formationId).toBe(0);
    expect(formationOf(single, 31)).toBeNull();

    // Free slot 100 before tick 10 (when member 1 dispatches).
    expect(recordFormationKill(single.timeline, 100)).toBe(true);
    expect(single.timeline.formations.filter((s) => s.id !== 0)).toHaveLength(MAX_ACTIVE_FORMATIONS - 1);

    stepTimelineTicks(single, singleReg, 10); // tick 10: member 1 dispatches
    const both = enemiesOf(single, 'enemy_scout_fighter');
    expect(both).toHaveLength(2);
    expect(both.every((e) => e.formationId === 0)).toBe(true);
    expect(formationOf(single, 31)).toBeNull();
    expect(single.timeline.formations.filter((s) => s.id !== 0)).toHaveLength(MAX_ACTIVE_FORMATIONS - 1);

    for (const e of both) e.hpSub = 0;
    clearEvents(single.events);
    settleDeaths(single, singleReg);
    expect(eventsOf(single, 'squadron_wiped')).toHaveLength(0);
    expect(formationOf(single, 31)).toBeNull();
    expect(single.timeline.formations.filter((s) => s.id !== 0)).toHaveLength(MAX_ACTIVE_FORMATIONS - 1);

    // 2) Multi-event formation (two count: 1 events sharing formationId): tracker full on event 0, freed before event 1.
    const multiReg = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 300,
            scrollSpeedFx: 256,
            events: [
              wave({ enemyId: 'enemy_scout_fighter', count: 1, atTick: 0, formationId: 32, formationBonusDrop: 'power', path: 'hover_then_leave' }),
              wave({ enemyId: 'enemy_scout_fighter', count: 1, atTick: 20, formationId: 32, formationBonusDrop: 'power', path: 'hover_then_leave' }),
            ],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    const multi = makeWorld(multiReg, T_FORMATION);
    for (let id = 100; id < 100 + MAX_ACTIVE_FORMATIONS; id++) registerFormationMember(multi.timeline, id, 1, 0);
    stepTimelineTicks(multi, multiReg, 1); // event 0 dispatches untracked
    expect(formationOf(multi, 32)).toBeNull();
    expect(recordFormationKill(multi.timeline, 100)).toBe(true);
    stepTimelineTicks(multi, multiReg, 20); // event 1 dispatches after slot freed: must NOT open a tracker
    expect(enemiesOf(multi, 'enemy_scout_fighter').every((e) => e.formationId === 0)).toBe(true);
    expect(formationOf(multi, 32)).toBeNull();
    expect(multi.timeline.formations.filter((s) => s.id !== 0)).toHaveLength(MAX_ACTIVE_FORMATIONS - 1);

    // 3) Out-of-order lead-in dispatch: event B (visHalfHFx lead-in at y = 0) dispatches BEFORE event A (already off-screen, 0 lead-in).
    const leadInReg = buildRegistry({
      artExtents: true,
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 300,
            scrollSpeedFx: 256,
            events: [
              wave({ enemyId: 'enemy_light_tank', count: 1, atTick: 10, entryOffsetFx: 40 * FX_SCALE, formationId: 33, path: 'scroll_ground' }),
              wave({ enemyId: 'enemy_scout_fighter', count: 1, atTick: 12, entryOffsetFx: 0, formationId: 33, path: 'hover_then_leave' }),
            ],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    // With a free slot: scout (lead-in shifts dispatch earlier than tick 10) opens the tracker and tank joins it.
    const oooOpen = makeWorld(leadInReg, T_FORMATION);
    stepTimelineTicks(oooOpen, leadInReg, 10);
    expect(enemiesOf(oooOpen, 'enemy_scout_fighter')).toHaveLength(1);
    expect(enemiesOf(oooOpen, 'enemy_light_tank')).toHaveLength(0);
    expect(formationOf(oooOpen, 33)).toEqual({ id: 33, spawned: 1, remaining: 1, killedByPlayer: 0, totalExpected: 2 });
    stepTimelineTicks(oooOpen, leadInReg, 1); // tick 10: tank joins
    expect(formationOf(oooOpen, 33)).toEqual({ id: 33, spawned: 2, remaining: 2, killedByPlayer: 0, totalExpected: 2 });

    // With all 16 slots full when the earlier lead-in scout dispatches, freeing a slot before tick 10 never opens a leaking tracker for the tank.
    const oooFull = makeWorld(leadInReg, T_FORMATION);
    for (let id = 100; id < 100 + MAX_ACTIVE_FORMATIONS; id++) registerFormationMember(oooFull.timeline, id, 1, 0);
    stepTimelineTicks(oooFull, leadInReg, 10);
    expect(enemiesOf(oooFull, 'enemy_scout_fighter')[0]!.formationId).toBe(0);
    expect(formationOf(oooFull, 33)).toBeNull();
    expect(recordFormationKill(oooFull.timeline, 100)).toBe(true);
    stepTimelineTicks(oooFull, leadInReg, 1); // tick 10: tank arrives after slot freed
    expect(enemiesOf(oooFull, 'enemy_light_tank')[0]!.formationId).toBe(0);
    expect(formationOf(oooFull, 33)).toBeNull();
  });

  it('keeps a multi-event squadron (count: 1 events sharing a formationId) open until every event has spawned', () => {
    const registry = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 400,
            scrollSpeedFx: 256,
            events: [
              wave({ enemyId: 'enemy_scout_fighter', count: 1, atTick: 0, formationId: 11, formationBonusDrop: 'power', path: 'hover_then_leave' }),
              wave({ enemyId: 'enemy_scout_fighter', count: 1, atTick: 100, formationId: 11, formationBonusDrop: 'power', path: 'hover_then_leave' }),
            ],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    const scout = CONTENT_REGISTRY.enemies.enemy_scout_fighter;

    // Killing #1 before #2 spawns pays NO premature bonus; wiping both pays exactly ONCE.
    const world = makeWorld(registry, T_FORMATION);
    stepTimelineTicks(world, registry, 1);
    expect(formationOf(world, 11)).toEqual({ id: 11, spawned: 1, remaining: 1, killedByPlayer: 0, totalExpected: 2 });
    const first = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    first.hpSub = 0;
    clearEvents(world.events);
    const mult = computeSortieMultiplierBps(world, FORMATION_REGISTRY);
    let before = world.economy.score;
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(world.economy.score).toBe(before + scaleBps(killScore(scout), mult));
    expect(formationOf(world, 11)).toEqual({ id: 11, spawned: 1, remaining: 0, killedByPlayer: 1, totalExpected: 2 });
    stepTimelineTicks(world, registry, 100);
    expect(formationOf(world, 11)).toEqual({ id: 11, spawned: 2, remaining: 1, killedByPlayer: 1, totalExpected: 2 });
    const second = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    second.hpSub = 0;
    clearEvents(world.events);
    before = world.economy.score;
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(1);
    expect(world.economy.score).toBe(before + scaleBps(killScore(scout) + SQUADRON_WIPE_BONUS_SCORE, mult));
    expect(activePickups(world)).toEqual([{ kind: 'power', x: second.x, y: second.y }]);
    expect(formationOf(world, 11)).toBeNull();

    // Member #1 escaping alive disqualifies the squadron even before #2 has spawned.
    const escaped = makeWorld(registry, T_FORMATION);
    stepTimelineTicks(escaped, registry, 1);
    const escapee = enemiesOf(escaped, 'enemy_scout_fighter')[0]!;
    escapee.y = PLAYFIELD_H_FX + 30_000;
    escapee.ageTicks = 300;
    stepMotionAndEnemyAI(escaped, registry, getLiveOverhaulContext(escaped, registry));
    expect(escapee.active).toBe(false);
    expect(formationOf(escaped, 11)).toEqual({ id: 11, spawned: 1, remaining: 0, killedByPlayer: 0, totalExpected: 2 });
    stepTimelineTicks(escaped, registry, 100);
    expect(formationOf(escaped, 11)).toEqual({ id: 11, spawned: 2, remaining: 1, killedByPlayer: 0, totalExpected: 2 });
    enemiesOf(escaped, 'enemy_scout_fighter')[0]!.hpSub = 0;
    clearEvents(escaped.events);
    before = escaped.economy.score;
    settleDeaths(escaped, registry);
    expect(eventsOf(escaped, 'squadron_wiped')).toHaveLength(0);
    expect(escaped.economy.score).toBe(before + scaleBps(killScore(scout), computeSortieMultiplierBps(escaped, FORMATION_REGISTRY)));
    expect(activePickups(escaped)).toHaveLength(0);
    expect(formationOf(escaped, 11)).toBeNull();
  });

  it('shrinks a squadron by the members the enemy pool could not spawn and never pays a wipe for it', () => {
    const registry = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 300,
            scrollSpeedFx: 256,
            events: [wave({ enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 10, formationId: 21, formationBonusDrop: 'power', path: 'hover_then_leave' })],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });

    // Exactly one free slot: member 0 (tick 0) spawns, members 1 (tick 10) and 2 (tick 20) are dropped by the pool.
    const world = makeWorld(registry, T_FORMATION);
    fillPoolExcept(world, 1);
    stepTimelineTicks(world, registry, 21);
    expect(enemiesOf(world, 'enemy_scout_fighter')).toHaveLength(1);
    const member = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect(member.formationId).toBe(21);
    expect(formationOf(world, 21)).toEqual({ id: 21, spawned: 1, remaining: 1, killedByPlayer: -1, totalExpected: 1 });
    releaseDummies(world);
    expect(activeEnemies(world)).toHaveLength(1);
    member.hpSub = 0;
    clearEvents(world.events);
    const before = world.economy.score;
    settleDeaths(world, registry);
    // The surviving member pays its own score only: no wipe bonus, no drop, slot released.
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(world.economy.score).toBe(before + scaleBps(killScore(CONTENT_REGISTRY.enemies.enemy_scout_fighter), computeSortieMultiplierBps(world, FORMATION_REGISTRY)));
    expect(formationOf(world, 21)).toBeNull();

    // Member 0 itself dropped (pool full on tick 0): N17-9 opens the truncated tracker slot on the first surviving
    // member so later members still track under formationId 21 without leaking or paying a wipe bonus.
    const tail = makeWorld(registry, T_FORMATION);
    fillPoolExcept(tail, 0);
    stepTimeline(tail, registry);
    expect(enemiesOf(tail, 'enemy_scout_fighter')).toHaveLength(0);
    expect(formationOf(tail, 21)).toEqual({ id: 21, spawned: 0, remaining: 0, killedByPlayer: -1, totalExpected: 2 });
    releaseDummies(tail);
    stepTimelineTicks(tail, registry, 20);
    const late = enemiesOf(tail, 'enemy_scout_fighter');
    expect(late).toHaveLength(2);
    expect(late.every((e) => e.formationId === 21)).toBe(true);
    expect(formationOf(tail, 21)).toEqual({ id: 21, spawned: 2, remaining: 2, killedByPlayer: -1, totalExpected: 2 });
  });

  it('keeps a mid-wave pool-exhaustion shrink when later members spawn: the truncated squadron resolves on its last kill and never pays', () => {
    const registry = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 300,
            scrollSpeedFx: 256,
            events: [wave({ enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 10, formationId: 23, formationBonusDrop: 'power', path: 'hover_then_leave' })],
          },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    const scout = CONTENT_REGISTRY.enemies.enemy_scout_fighter;

    // Tick 0: one free slot, so member 0 opens the squadron with the full count of 4.
    const world = makeWorld(registry, T_FORMATION);
    fillPoolExcept(world, 1);
    stepTimelineTicks(world, registry, 1);
    expect(enemiesOf(world, 'enemy_scout_fighter')).toHaveLength(1);
    expect(formationOf(world, 23)).toEqual({ id: 23, spawned: 1, remaining: 1, killedByPlayer: 0, totalExpected: 4 });

    // Tick 10: the pool is full, so member 1 is dropped and the squadron shrinks to 3 expected members.
    stepTimelineTicks(world, registry, 10);
    expect(enemiesOf(world, 'enemy_scout_fighter')).toHaveLength(1);
    expect(formationOf(world, 23)).toEqual({ id: 23, spawned: 1, remaining: 1, killedByPlayer: -1, totalExpected: 3 });

    // Ticks 20 & 30: the pool frees up and members 2 & 3 register. The shrink must survive their registration.
    releaseDummies(world);
    stepTimelineTicks(world, registry, 20);
    const members = enemiesOf(world, 'enemy_scout_fighter');
    expect(members).toHaveLength(3);
    expect(members.every((e) => e.formationId === 23)).toBe(true);
    expect(formationOf(world, 23)).toEqual({ id: 23, spawned: 3, remaining: 3, killedByPlayer: -1, totalExpected: 3 });

    // All 3 living members die: the truncated squadron resolves on the last kill (slot released, never stuck open)
    // and pays its own score only: no wipe bonus, no drop.
    const mult = computeSortieMultiplierBps(world, FORMATION_REGISTRY);
    const before = world.economy.score;
    for (const m of members) m.hpSub = 0;
    clearEvents(world.events);
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(world.economy.score).toBe(before + 3 * scaleBps(killScore(scout), mult));
    expect(activeEnemies(world)).toHaveLength(0);
    expect(formationOf(world, 23)).toBeNull();

    // The released slot is reusable straight away with a fresh announced total.
    expect(registerFormationMember(world.timeline, 23, 2, 0)).toBe(true);
    expect(formationOf(world, 23)).toEqual({ id: 23, spawned: 1, remaining: 1, killedByPlayer: 0, totalExpected: 2 });
  });

  it('truncates a wave still mid-spawn at its segment boundary and releases the slot without a partial wipe', () => {
    const registry = buildRegistry({
      sectors: [
        sector(T_FORMATION, [
          {
            kind: 'fixed_set_piece',
            index: 0,
            durationTicks: 10,
            scrollSpeedFx: 256,
            events: [wave({ enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 30, formationId: 22, formationBonusDrop: 'power', path: 'hover_then_leave' })],
          },
          { kind: 'fixed_set_piece', index: 1, durationTicks: 100, scrollSpeedFx: 256, events: [] },
        ]),
      ],
      sectorOrder: [T_FORMATION],
    });
    // Only member 1 of 4 spawned before the hand-over: the wave is clamped to what spawned and can never wipe.
    const world = makeWorld(registry, T_FORMATION);
    stepTimelineTicks(world, registry, 10);
    expect(world.timeline.segmentIndex).toBe(1);
    expect(formationOf(world, 22)).toEqual({ id: 22, spawned: 1, remaining: 1, killedByPlayer: -1, totalExpected: 1 });
    const member = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    member.hpSub = 0;
    clearEvents(world.events);
    const before = world.economy.score;
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(world.economy.score).toBe(before + scaleBps(killScore(CONTENT_REGISTRY.enemies.enemy_scout_fighter), computeSortieMultiplierBps(world, FORMATION_REGISTRY)));
    expect(formationOf(world, 22)).toBeNull();

    // A member already down when the boundary hits releases the slot on the spot.
    const early = makeWorld(registry, T_FORMATION);
    stepTimelineTicks(early, registry, 5);
    enemiesOf(early, 'enemy_scout_fighter')[0]!.hpSub = 0;
    settleDeaths(early, registry);
    expect(formationOf(early, 22)).toEqual({ id: 22, spawned: 1, remaining: 0, killedByPlayer: 1, totalExpected: 4 });
    stepTimelineTicks(early, registry, 5);
    expect(early.timeline.segmentIndex).toBe(1);
    expect(formationOf(early, 22)).toBeNull();
    expect(eventsOf(early, 'squadron_wiped')).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* 3. Scroll-Y-anchored continuous map segments                       */
/* ------------------------------------------------------------------ */

const SCROLL_SPEED_FX = 256; // 1 px per tick: `atScrollPx` maps 1:1 onto segment ticks.
const SCROLL_MAP_SECTOR = sector(T_SCROLL_MAP, [
  {
    kind: 'scroll_map',
    index: 0,
    totalScrollPx: 400,
    scrollSpeedFx: SCROLL_SPEED_FX,
    events: [
      scrollWave({ enemyId: 'enemy_light_tank', path: 'scroll_ground', xFracBps: 2_000 }),
      scrollWave({ enemyId: 'enemy_scout_fighter', atScrollPx: 100, count: 3, spacingTicks: 10, xFracBps: 5_000, xStepBps: 500, entryOffsetFx: 2_560 }),
      scrollWave({ enemyId: 'enemy_aa_turret', atScrollPx: 150, coopOnly: true }),
      scrollWave({ enemyId: 'enemy_scout_fighter', atScrollPx: 399, entryOffsetFx: 2_560 }),
    ],
  },
  { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 },
]);
const SCROLL_MAP_REGISTRY = buildRegistry({ sectors: [SCROLL_MAP_SECTOR], sectorOrder: [T_SCROLL_MAP] });

describe('Toaplan Level Engine — scroll_map segments', () => {
  it('fires every ScrollSpawnEventDef at its exact atScrollPx, trails spaced members and hands over to the boss at totalScrollPx', () => {
    const world = makeWorld(SCROLL_MAP_REGISTRY, T_SCROLL_MAP);
    const t = world.timeline;
    expect([t.segmentKind, t.segmentScrollPxFx, t.scrollSpawnCursor, t.scrollSpeedFx]).toEqual(['scroll_map', 0, 0, SCROLL_SPEED_FX]);
    const step = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) stepTimeline(world, SCROLL_MAP_REGISTRY);
    };
    const counts = (): [number, number, number] => [
      enemiesOf(world, 'enemy_light_tank').length,
      enemiesOf(world, 'enemy_scout_fighter').length,
      enemiesOf(world, 'enemy_aa_turret').length,
    ];

    step(1);
    // `atScrollPx: 0` spawns cleanly on entry (uniform window [0 px, 1 px)).
    expect(counts()).toEqual([1, 0, 0]);
    expect([t.segmentScrollPxFx, t.scrollSpawnCursor, t.totalScrollPxFx]).toEqual([SCROLL_SPEED_FX, 1, SCROLL_SPEED_FX]);
    step(99);
    // Scroll has reached 100 px, but the 100 px anchor only lies inside the NEXT window [100 px, 101 px).
    expect(counts()).toEqual([1, 0, 0]);
    expect(t.segmentScrollPxFx).toBe(100 * SCROLL_SPEED_FX);
    step(1);
    expect(counts()).toEqual([1, 1, 0]);
    const scouts = enemiesOf(world, 'enemy_scout_fighter');
    expect([scouts[0]!.x, scouts[0]!.y]).toEqual([scaleBps(PLAYFIELD_W_FX, 5_000), -2_560]);
    step(9);
    expect(counts()).toEqual([1, 1, 0]);
    step(1);
    expect(counts()).toEqual([1, 2, 0]);
    expect(enemiesOf(world, 'enemy_scout_fighter')[1]!.x).toBe(scaleBps(PLAYFIELD_W_FX, 5_500));
    step(10);
    expect(counts()).toEqual([1, 3, 0]);
    // coopOnly waves never spawn in solo.
    step(278);
    expect(counts()).toEqual([1, 3, 0]);
    expect([t.segmentIndex, t.segmentScrollPxFx, t.scrollSpawnCursor]).toEqual([0, 399 * SCROLL_SPEED_FX, 4]);
    step(1);
    // The 399 px anchor fires inside [399 px, 400 px): the wave spawns and totalScrollPx hands over on this very
    // tick, resetting the segment's scroll cursors.
    expect(counts()).toEqual([1, 4, 0]);
    expect([t.segmentIndex, t.segmentKind, t.isBossSegment, t.segmentScrollPxFx, t.scrollSpawnCursor]).toEqual([1, 'boss', true, 0, 0]);
    expect(t.totalScrollPxFx).toBe(400 * SCROLL_SPEED_FX);

    // First boss tick: warning cue + boss spawn request.
    clearEvents(world.events);
    expect(stepTimeline(world, SCROLL_MAP_REGISTRY).shouldSpawnBoss).toBe('boss_s1_colossus');
    expect(eventsOf(world, 'boss_warning')).toHaveLength(1);
  });

  it('advances immediately on an empty map (totalScrollPx === 0) without spawning late waves', () => {
    const registry = buildRegistry({
      sectors: [
        sector(T_SCROLL_MAP, [
          { kind: 'scroll_map', index: 0, totalScrollPx: 0, scrollSpeedFx: SCROLL_SPEED_FX, events: [scrollWave({ enemyId: 'enemy_light_tank', atScrollPx: 50 })] },
          { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 },
        ]),
      ],
      sectorOrder: [T_SCROLL_MAP],
    });
    const world = makeWorld(registry, T_SCROLL_MAP);
    stepTimeline(world, registry);
    expect([world.timeline.segmentIndex, activeEnemies(world).length]).toEqual([1, 0]);
  });

  it('hands over at once on totalScrollPx === 0 or scrollSpeedFx === 0 without spawning even an atScrollPx: 0 wave', () => {
    for (const dead of [{ totalScrollPx: 0, scrollSpeedFx: SCROLL_SPEED_FX }, { totalScrollPx: 400, scrollSpeedFx: 0 }]) {
      const registry = buildRegistry({
        sectors: [
          sector(T_SCROLL_MAP, [
            {
              kind: 'scroll_map',
              index: 0,
              ...dead,
              events: [scrollWave({ enemyId: 'enemy_light_tank', atScrollPx: 0 }), scrollWave({ enemyId: 'enemy_light_tank', atScrollPx: 50 })],
            },
            { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 },
          ]),
        ],
        sectorOrder: [T_SCROLL_MAP],
      });
      const world = makeWorld(registry, T_SCROLL_MAP);
      stepTimeline(world, registry);
      // No scroll is banked and no wave spawns: the segment hands over before its spawn loop runs.
      expect([world.timeline.segmentIndex, world.timeline.segmentKind, activeEnemies(world).length, world.timeline.totalScrollPxFx]).toEqual([
        1, 'boss', 0, 0,
      ]);
    }
  });

  it('fires an atScrollPx: 0 wave on the exact ticks 0, spacingTicks, 2*spacingTicks (uniform [prev, next) window)', () => {
    const spacedRegistry = (spacingTicks: number): ContentRegistry =>
      buildRegistry({
        sectors: [
          sector(T_SCROLL_MAP, [
            {
              kind: 'scroll_map',
              index: 0,
              totalScrollPx: 400,
              scrollSpeedFx: SCROLL_SPEED_FX,
              events: [scrollWave({ enemyId: 'enemy_scout_fighter', count: 3, spacingTicks, entryOffsetFx: 2_560 })],
            },
            { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 },
          ]),
        ],
        sectorOrder: [T_SCROLL_MAP],
      });
    /** Segment ticks (at step entry) on which a wave member actually spawned. */
    const spawnTicks = (registry: ContentRegistry): number[] => {
      const world = makeWorld(registry, T_SCROLL_MAP);
      const ticks: number[] = [];
      for (let call = 0; call < 30; call++) {
        const entryTick = world.timeline.segmentTick;
        const before = world.timeline.scrollSpawnCursor;
        stepTimeline(world, registry);
        for (let k = world.timeline.scrollSpawnCursor; k > before; k--) ticks.push(entryTick);
      }
      return ticks;
    };
    expect(spawnTicks(spacedRegistry(10))).toEqual([0, 10, 20]);
    expect(spawnTicks(spacedRegistry(1))).toEqual([0, 1, 2]);
    expect(spawnTicks(spacedRegistry(0))).toEqual([0, 0, 0]);
  });

  it('is bit-identical across two independent full-simulation runs through the boss hand-over', () => {
    const run = (): WorldState => makeWorld(SCROLL_MAP_REGISTRY, T_SCROLL_MAP);
    const a = run();
    const b = run();
    expect(SCROLL_MAP_REGISTRY.contentHash).not.toBe(CONTENT_REGISTRY.contentHash);
    for (let tick = 0; tick < 450; tick++) {
      stepWorld(a, 0, 0, SCROLL_MAP_REGISTRY);
      stepWorld(b, 0, 0, SCROLL_MAP_REGISTRY);
      if (tick % 25 === 0) expect(computeStateHash(a)).toBe(computeStateHash(b));
    }
    expect(a.timeline.segmentKind).toBe('boss');
    expect(a.boss.bossId).toBe('boss_s1_colossus');
    expect(computeStateHash(a)).toBe(computeStateHash(b));
    expect(serializeWorldState(a)).toEqual(serializeWorldState(b));
  });

  it('treats an omitted fireActive as a COLD leg for every built-in path (rear_climb_left: leg 0 cold, leg 1 live)', () => {
    const rear = BUILTIN_FLIGHT_PATHS.rear_climb_left;
    expect(rear.steps[0]!.fireActive).toBeUndefined();
    expect(rear.steps[1]!.fireActive).toBe(true);
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'rear_climb_left', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const enemy = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect([enemy.x, enemy.y, enemy.splineFireActive]).toEqual([rear.startXFx, rear.startYFx, false]);
    stepMotion(world, SPLINE_REGISTRY, 80);
    // Leg 0 runs for exactly its 80 authored ticks with the guns cold.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.splineFireActive]).toEqual([0, 80, false]);
    stepMotion(world, SPLINE_REGISTRY, 1);
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.splineFireActive]).toEqual([1, 1, true]);

    // The whole 28-path library gates exactly as authored: only an explicit `fireActive: true` opens the guns.
    const ids = Object.keys(BUILTIN_FLIGHT_PATHS) as (keyof typeof BUILTIN_FLIGHT_PATHS)[];
    expect(ids).toHaveLength(28);
    for (const id of ids) {
      const gate = makeWorld(SPLINE_REGISTRY, T_SPLINE);
      spawnEnemyFromEvent(gate, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: id, xFracBps: -1 }), 0, SPLINE_REGISTRY);
      expect(enemiesOf(gate, 'enemy_scout_fighter')[0]!.splineFireActive, id).toBe(BUILTIN_FLIGHT_PATHS[id].steps[0]!.fireActive === true);
    }
  });

  it('lets a rear-ambush spline spawn below the bottom edge (417 px) and climb into the playfield instead of being culled on tick 1', () => {
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:2', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const enemy = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    const bottomCullY = PLAYFIELD_H_FX + 10_240;
    expect(enemy.y).toBe(417 * FX_SCALE);
    expect(enemy.y).toBeGreaterThan(bottomCullY);
    expect(enemy.vy).toBe(-SCOUT_SPEED_FX);

    stepMotion(world, SPLINE_REGISTRY, 1);
    // Entry grace: a climber aged 1t survives below the edge (previously culled on this very tick).
    expect([enemy.active, enemy.ageTicks, enemy.y]).toEqual([true, 1, 417 * FX_SCALE - SCOUT_SPEED_FX]);
    stepMotion(world, SPLINE_REGISTRY, 38);
    expect([enemy.active, enemy.ageTicks]).toEqual([true, 39]);
    expect(enemy.y).toBeGreaterThan(0);
    expect(enemy.y).toBeLessThan(PLAYFIELD_H_FX);

    // Leg 1 (straight down) carries it back out: culled past the bottom margin on tick 229 (age > 60, no longer climbing).
    let ticks = 39;
    while (enemy.active && ticks < 600) {
      stepMotionAndEnemyAI(world, SPLINE_REGISTRY, getLiveOverhaulContext(world, SPLINE_REGISTRY));
      ticks += 1;
    }
    expect(ticks).toBe(229);
    expect(activeEnemies(world)).toHaveLength(0);
  });

  it('still culls a spline parked below the bottom edge after the entry grace, and bounds the climbing grace at 180t', () => {
    const parked = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(parked, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:3', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const still = enemiesOf(parked, 'enemy_scout_fighter')[0]!;
    expect([still.y, still.vy]).toEqual([417 * FX_SCALE, 0]);
    stepMotion(parked, SPLINE_REGISTRY, 60);
    expect([still.active, still.ageTicks]).toEqual([true, 60]);
    stepMotion(parked, SPLINE_REGISTRY, 1);
    expect(still.active).toBe(false);

    // A climber pinned below the edge outlives the 60t grace but is culled the moment age 180 passes.
    const pinned = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(pinned, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:4', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const climber = enemiesOf(pinned, 'enemy_scout_fighter')[0]!;
    for (let tick = 0; tick < 180; tick++) {
      climber.y = 417 * FX_SCALE;
      stepMotionAndEnemyAI(pinned, SPLINE_REGISTRY, getLiveOverhaulContext(pinned, SPLINE_REGISTRY));
    }
    expect([climber.active, climber.ageTicks, climber.vy < 0]).toEqual([true, 180, true]);
    climber.y = 417 * FX_SCALE;
    stepMotionAndEnemyAI(pinned, SPLINE_REGISTRY, getLiveOverhaulContext(pinned, SPLINE_REGISTRY));
    expect(climber.active).toBe(false);

    // Non-spline enemies keep the unconditional bottom-edge cull.
    const plain = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(plain, wave({ enemyId: 'enemy_scout_fighter', path: 'straight', entryOffsetFx: -417 * FX_SCALE }), 0, SPLINE_REGISTRY);
    const diver = enemiesOf(plain, 'enemy_scout_fighter')[0]!;
    expect(diver.y).toBe(417 * FX_SCALE);
    stepMotionAndEnemyAI(plain, SPLINE_REGISTRY, getLiveOverhaulContext(plain, SPLINE_REGISTRY));
    expect(diver.active).toBe(false);
  });

  it('resumes a final leg that parks (pause / speedBps <= 0) once its duration is spent, so every spline exits the field', () => {
    const held = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(held, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:5', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const enemy = enemiesOf(held, 'enemy_scout_fighter')[0]!;
    stepMotion(held, SPLINE_REGISTRY, 30);
    // Exactly `durationTicks` parked on the authored start, weapons live.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.x, enemy.y, enemy.vx, enemy.vy, enemy.splineFireActive]).toEqual([
      0, 30, 135 * FX_SCALE, 200 * FX_SCALE, 0, 0, true,
    ]);
    stepMotion(held, SPLINE_REGISTRY, 1);
    // Tick 31: resumes along the final heading (straight down) at the host cruise speed, gate unchanged.
    expect([enemy.splineStepIdx, enemy.splineStepTicks, enemy.vx, enemy.vy, enemy.y, enemy.splineFireActive]).toEqual([
      0, 31, 0, SCOUT_SPEED_FX, 200 * FX_SCALE + SCOUT_SPEED_FX, true,
    ]);
    let ticks = 31;
    while (enemy.active && ticks < 600) {
      stepMotionAndEnemyAI(held, SPLINE_REGISTRY, getLiveOverhaulContext(held, SPLINE_REGISTRY));
      ticks += 1;
    }
    expect(ticks).toBe(164);
    expect(activeEnemies(held)).toHaveLength(0);

    // `speedBps: 0` on the final leg: 20t frozen, then a clean exit upward along angle 768.
    const frozen = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(frozen, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:6', xFracBps: -1 }), 0, SPLINE_REGISTRY);
    const ice = enemiesOf(frozen, 'enemy_scout_fighter')[0]!;
    stepMotion(frozen, SPLINE_REGISTRY, 20);
    expect([ice.active, ice.splineStepTicks, ice.x, ice.y, ice.vx, ice.vy]).toEqual([true, 20, 135 * FX_SCALE, 200 * FX_SCALE, 0, 0]);
    stepMotion(frozen, SPLINE_REGISTRY, 1);
    expect([ice.splineStepTicks, ice.vx, ice.vy]).toEqual([21, 0, -SCOUT_SPEED_FX]);
    ticks = 21;
    while (ice.active && ticks < 600) {
      stepMotionAndEnemyAI(frozen, SPLINE_REGISTRY, getLiveOverhaulContext(frozen, SPLINE_REGISTRY));
      ticks += 1;
    }
    expect(ticks).toBe(181);
    expect(activeEnemies(frozen)).toHaveLength(0);
  });

  it('applies spline.startXFx and spline.startYFx independently when xFracBps < 0', () => {
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    // X only: the column comes from the path (staggered by xStepBps), the row from the spawner's entry offset.
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:7', xFracBps: -1, xStepBps: 512, entryOffsetFx: 1_024 }), 2, SPLINE_REGISTRY);
    const xOnly = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect([xOnly.x, xOnly.y]).toEqual([40 * FX_SCALE + 2 * 512, -1_024]);
    // Y only: the row comes from the path, the column from the (clamped) spawner fraction.
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'custom:8', xFracBps: -1, entryOffsetFx: 1_024 }), 0, SPLINE_REGISTRY);
    const yOnly = enemiesOf(world, 'enemy_scout_fighter')[1]!;
    expect([yOnly.x, yOnly.y]).toEqual([scaleBps(PLAYFIELD_W_FX, 500), 96 * FX_SCALE]);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Linked multi-turret heavy vehicles                               */
/* ------------------------------------------------------------------ */

const LANDSHIP_EVENT = wave({
  enemyId: 'enemy_heavy_landship',
  path: 'scroll_ground',
  linkedTurrets: [
    { offsetXFx: -6_144, offsetYFx: -20_480, hpScaleBps: 5_000 },
    { offsetXFx: 6_144, offsetYFx: 1_024 },
  ],
});
const TURRET_REGISTRY = buildRegistry({
  sectors: [sector(T_TURRETS, [{ kind: 'fixed_set_piece', index: 0, durationTicks: 2_000, scrollSpeedFx: 256, events: [] }])],
  sectorOrder: [T_TURRETS],
});
const LANDSHIP = CONTENT_REGISTRY.enemies.enemy_heavy_landship;
const TURRET = CONTENT_REGISTRY.enemies.enemy_heavy_turret;

function spawnLandship(world: WorldState): { parent: EnemySlot; turrets: EnemySlot[] } {
  spawnEnemyFromEvent(world, LANDSHIP_EVENT, 0, TURRET_REGISTRY);
  const parent = enemiesOf(world, 'enemy_heavy_landship')[0]!;
  const turrets = enemiesOf(world, 'enemy_heavy_turret');
  expect(turrets).toHaveLength(2);
  return { parent, turrets };
}

describe('Toaplan Level Engine — linked multi-turret heavy vehicles', () => {
  it('welds enemy_heavy_turret mounts to the hull at their authored offsets with per-mount hpScaleBps', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    expect(parent.parentEnemyUid).toBe(-1);
    expect(parent.hpSub).toBe(LANDSHIP.maxHpSub);
    expect([parent.x, parent.y]).toEqual([scaleBps(PLAYFIELD_W_FX, 5_000), 0]);
    for (const turret of turrets) {
      expect(turret.parentEnemyUid).toBe(parent.uid);
      expect([turret.layer, turret.path]).toEqual(['ground', 'scroll_ground']);
      expect(turret.splinePathKey).toBe('');
    }
    expect([turrets[0]!.mountOffsetXFx, turrets[0]!.mountOffsetYFx, turrets[0]!.x, turrets[0]!.y]).toEqual([-6_144, -20_480, parent.x - 6_144, parent.y - 20_480]);
    expect([turrets[1]!.mountOffsetXFx, turrets[1]!.mountOffsetYFx, turrets[1]!.x, turrets[1]!.y]).toEqual([6_144, 1_024, parent.x + 6_144, parent.y + 1_024]);
    // Mount hpScaleBps overrides the wave's; omitted falls back to the wave's 10_000.
    expect([turrets[0]!.maxHpSub, turrets[1]!.maxHpSub]).toEqual([scaleBps(TURRET.maxHpSub, 5_000), TURRET.maxHpSub]);
    expect([turrets[0]!.score, turrets[0]!.scoreValue, turrets[1]!.attackTimers[0]]).toEqual([TURRET.score, TURRET.bonusScore, TURRET.attacks[0]!.firstShotDelayTicks]);
  });

  it('locks every turret to the living hull each tick and never culls an off-screen mount while the hull is on the field', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    // Pin the terrain scroll so the hull parks at y = 0 with its high mount hovering above the top edge.
    world.timeline.scrollSpeedFx = 0;
    for (let tick = 0; tick < 120; tick++) {
      stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));
      for (const turret of turrets) {
        expect(turret.active).toBe(true);
        expect([turret.x, turret.y, turret.vx, turret.vy]).toEqual([parent.x + turret.mountOffsetXFx, parent.y + turret.mountOffsetYFx, parent.vx, parent.vy]);
      }
    }
    // A free-flying unit 80 px above the top edge would have been culled after 60t; the mount is welded instead.
    expect(turrets[0]!.y).toBe(-20_480);
    expect(turrets[0]!.ageTicks).toBe(120);
    expect(parent.y).toBe(0);
  });

  it('tracks a scrolling hull and drops its mounts on the very tick the hull leaves the field, whatever the slot order', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    for (let tick = 0; tick < 40; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));
    expect(parent.y).toBe(40 * 256);
    expect(turrets[1]!.y).toBe(parent.y + 1_024);

    // Put a mount at a LOWER pool index than its hull: the hull is culled later in the pass, so only the
    // order-independent orphan sweep can retire the mount on the same tick.
    const pool = world.pools.enemies;
    const parentIdx = pool.indexOf(parent);
    const turretIdx = pool.indexOf(turrets[1]!);
    expect(turretIdx).toBeGreaterThan(parentIdx);
    const high = pool[turretIdx]!;
    pool[turretIdx] = pool[parentIdx]!;
    pool[parentIdx] = high;
    expect(pool.indexOf(turrets[1]!)).toBeLessThan(pool.indexOf(parent));

    let ticks = 0;
    while (parent.active && ticks < 1_000) {
      stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));
      ticks += 1;
    }
    expect(parent.active).toBe(false);
    expect(turrets.every((turret) => !turret.active)).toBe(true);
    expect(enemiesOf(world, 'enemy_heavy_turret')).toHaveLength(0);
  });

  it('lets each turret be destroyed individually for its own Score and Capacitor while the hull keeps fighting', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    for (let tick = 0; tick < 40; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));

    clearEvents(world.events);
    const p = world.players[0]!;
    p.shieldCharges = 0; // capacitor room: the kill's Capacitor credit lands on the gauge
    const scoreBefore = world.economy.score;
    const gaugeBefore = p.capacitorGauge;
    turrets[0]!.hpSub = 0;
    settleDeaths(world, TURRET_REGISTRY);
    expect(turrets[0]!.active).toBe(false);
    expect([parent.active, turrets[1]!.active]).toEqual([true, true]);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(killScore(TURRET), computeSortieMultiplierBps(world, TURRET_REGISTRY)));
    expect(p.capacitorGauge).toBe(gaugeBefore + TURRET.capacitorValue);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    const destroyed = eventsOf(world, 'enemy_destroyed');
    expect(destroyed).toHaveLength(1);
    expect([destroyed[0]!.size, destroyed[0]!.kind]).toEqual([TURRET.explosionSize, 'ground']);
    expect(activePickups(world)).toHaveLength(TURRET.medalCount ?? 0);

    // The surviving mount stays welded to the hull afterwards.
    for (let tick = 0; tick < 10; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));
    expect([turrets[1]!.active, turrets[1]!.parentEnemyUid]).toEqual([true, parent.uid]);
    expect([turrets[1]!.x, turrets[1]!.y]).toEqual([parent.x + 6_144, parent.y + 1_024]);
  });

  it('cascade-destroys every living mount when the hull dies first (Score, Capacitor, drops, explosion; never double-counted)', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    for (let tick = 0; tick < 10; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));

    clearEvents(world.events);
    const p = world.players[0]!;
    p.shieldCharges = 0;
    const scoreBefore = world.economy.score;
    const gaugeBefore = p.capacitorGauge;
    parent.hpSub = 0;
    settleDeaths(world, TURRET_REGISTRY);
    expect([parent.active, ...turrets.map((turret) => turret.active)]).toEqual([false, false, false]);
    expect(activeEnemies(world)).toHaveLength(0);
    const mult = computeSortieMultiplierBps(world, TURRET_REGISTRY);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(killScore(LANDSHIP) + 2 * killScore(TURRET), mult));
    expect(p.capacitorGauge).toBe(gaugeBefore + LANDSHIP.capacitorValue + 2 * TURRET.capacitorValue);
    const destroyed = eventsOf(world, 'enemy_destroyed');
    expect(destroyed).toHaveLength(3);
    expect(destroyed.map((e) => e.size).sort()).toEqual(['large', 'medium', 'medium']);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(eventsOf(world, 'boss_hardpoint_destroyed')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength((LANDSHIP.medalCount ?? 0) + 2 * (TURRET.medalCount ?? 0));
    expect(world.boss.destroyedHardpoints).toBe(0);

    // Already-settled: a second pass pays nothing more.
    const scoreAfter = world.economy.score;
    const gaugeAfter = p.capacitorGauge;
    settleDeaths(world, TURRET_REGISTRY);
    expect([world.economy.score, p.capacitorGauge]).toEqual([scoreAfter, gaugeAfter]);
  });

  it('never double-pays a mount that dies in the same pass as its hull', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    // Bomb-style simultaneous kill: hull AND both mounts at 0 HP on the same tick.
    parent.hpSub = 0;
    for (const turret of turrets) turret.hpSub = 0;
    clearEvents(world.events);
    const scoreBefore = world.economy.score;
    settleDeaths(world, TURRET_REGISTRY);
    const mult = computeSortieMultiplierBps(world, TURRET_REGISTRY);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(killScore(LANDSHIP) + 2 * killScore(TURRET), mult));
    expect(eventsOf(world, 'enemy_destroyed')).toHaveLength(3);
  });

  it('tracks a lower-index mount with zero lag and never lets it fire on the tick its hull is culled', () => {
    // A high mount (80 px above the hull) is still on-screen when the hull crosses the bottom cull margin.
    const HIGH_MOUNT_EVENT = wave({
      enemyId: 'enemy_heavy_landship',
      path: 'scroll_ground',
      linkedTurrets: [{ offsetXFx: 0, offsetYFx: -80 * FX_SCALE }],
    });
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    spawnEnemyFromEvent(world, HIGH_MOUNT_EVENT, 0, TURRET_REGISTRY);
    const parent = enemiesOf(world, 'enemy_heavy_landship')[0]!;
    const turret = enemiesOf(world, 'enemy_heavy_turret')[0]!;
    expect(TURRET.attacks[0]!.rangeFx).toBeGreaterThan(0);
    // Put the mount at a LOWER pool index than its hull: a single ordered pass would lag it by one tick.
    const pool = world.pools.enemies;
    const parentIdx = pool.indexOf(parent);
    const turretIdx = pool.indexOf(turret);
    expect(turretIdx).toBeGreaterThan(parentIdx);
    const high = pool[turretIdx]!;
    pool[turretIdx] = pool[parentIdx]!;
    pool[parentIdx] = high;
    expect(pool.indexOf(turret)).toBeLessThan(pool.indexOf(parent));

    for (let tick = 0; tick < 400; tick++) {
      stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));
      expect([turret.active, parent.active]).toEqual([true, true]);
      // Zero lag: the mount sits on the hull's post-motion position on the very same tick.
      expect([turret.x, turret.y, turret.vx, turret.vy]).toEqual([parent.x, parent.y - 80 * FX_SCALE, parent.vx, parent.vy]);
    }
    expect([parent.y, turret.y]).toEqual([400 * FX_SCALE, 320 * FX_SCALE]);

    // Tick 401: the hull crosses the cull margin. The mount (321 px, on-screen, volley due) must retire with it
    // WITHOUT firing: all free flyers (and their culls) resolve before any mount is visited.
    clearEnemyBullets(world);
    turret.attackTimers[0] = 1;
    parent.attackTimers[0] = 99_999;
    stepMotionAndEnemyAI(world, TURRET_REGISTRY, getLiveOverhaulContext(world, TURRET_REGISTRY));
    expect([parent.active, turret.active]).toEqual([false, false]);
    expect(countActiveBullets(world)).toBe(0);
    expect(enemiesOf(world, 'enemy_heavy_turret')).toHaveLength(0);
  });

  it("propagates the hull's coopOnly pressure flag (zero former-Salvage Score / Capacitor) and its flight path onto every mount", () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_heavy_landship', path: 'scroll_ground', coopOnly: true, linkedTurrets: [{ offsetXFx: 6_144, offsetYFx: 1_024 }] }), 0, TURRET_REGISTRY);
    const parent = enemiesOf(world, 'enemy_heavy_landship')[0]!;
    const turret = enemiesOf(world, 'enemy_heavy_turret')[0]!;
    expect(parent.coopOnly).toBe(true);
    expect([turret.coopOnly, turret.scoreValue, turret.capacitorValue, turret.path]).toEqual([true, 0, 0, 'scroll_ground']);
    // A spline hull's mount inherits the spline path (its motion stays welded, never re-stepped).
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'sweep_right_wave', xFracBps: -1, linkedTurrets: [{ offsetXFx: 0, offsetYFx: 0 }] }), 0, TURRET_REGISTRY);
    const splineMount = enemiesOf(world, 'enemy_heavy_turret')[1]!;
    expect([splineMount.path, splineMount.layer]).toEqual(['spline', 'air']);

    // The pressure hull's cascade pays only the base `score` (never the former-Salvage yield) and zero Capacitor
    // for hull and mounts alike.
    const p = world.players[0]!;
    p.shieldCharges = 0;
    const gaugeBefore = p.capacitorGauge;
    const scoreBefore = world.economy.score;
    parent.hpSub = 0;
    settleDeaths(world, TURRET_REGISTRY);
    expect([parent.active, turret.active]).toEqual([false, false]);
    expect(p.capacitorGauge).toBe(gaugeBefore);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(LANDSHIP.score + TURRET.score, computeSortieMultiplierBps(world, TURRET_REGISTRY)));
  });

  it('never displaces a linked mount off its hull with a shielded ram', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    // An airborne hull flying a spline, with a light air mount 160 px below it.
    spawnEnemyFromEvent(
      world,
      wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'sweep_right_wave', xFracBps: -1, linkedTurrets: [{ offsetXFx: 0, offsetYFx: 160 * FX_SCALE, hpScaleBps: 5_000 }] }),
      0,
      TURRET_REGISTRY,
    );
    const parent = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    const turret = enemiesOf(world, 'enemy_heavy_turret')[0]!;
    expect([turret.layer, turret.maxHpSub, turret.parentEnemyUid]).toEqual(['air', scaleBps(TURRET.maxHpSub, 5_000), parent.uid]);
    const p = world.players[0]!;
    p.x = turret.x;
    p.y = turret.y;
    p.shieldCharges = 1;
    p.iFrames = 0;
    const before: [number, number, number] = [turret.x, turret.y, turret.hpSub];
    stepCollisionsShatterAndBeacons(world, TURRET_REGISTRY);
    // The shatter ram lands (2,500 SubHp, mount 7,000 -> 4,500) but the mount stays welded.
    expect(p.shieldCharges).toBe(0);
    expect([turret.x, turret.y]).toEqual([before[0], before[1]]);
    expect(turret.hpSub).toBe(before[2] - 2_500);
  });

  it('settles a lower-index hull killed by a same-tick BUCKSHOT splash off its dying burner, cascading its mounts (never a zombie)', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    // The dying burner spawns AFTER the hull, so a single ordered pass has already gone past the hull's index.
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'straight' }), 0, TURRET_REGISTRY);
    const burner = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect(world.pools.enemies.indexOf(burner)).toBeGreaterThan(world.pools.enemies.indexOf(parent));
    // Refit v2 W1 gates every Overhaul card to the bare tier, so this engine-ordering regression drives the same
    // 16 px non-boss splash off the dying burner through a test-local `onShotHit` built on `ctx.damageSegment`.
    const p = world.players[0]!;
    p.upgradeMask = 1 << WEAPON_UPGRADES.wu_spread_buckshot_1.bit;
    p.shieldCharges = 0;
    burner.x = p.x;
    burner.y = p.y - 20 * FX_SCALE; // inside the 72 px close-range window
    // The hull sits 30 px beside the burner: outside the pellet's own reach (2 px + its 22 px hitbox = 24 px)
    // but inside the 16 px splash ring around the burner (16 px + 22 px = 38 px).
    parent.x = burner.x + 30 * FX_SCALE;
    parent.y = burner.y;
    expect(parent.radiusFx + 512).toBeLessThan(30 * FX_SCALE);
    expect(16 * FX_SCALE + parent.radiusFx).toBeGreaterThan(30 * FX_SCALE);
    parent.hpSub = 1_000; // survives nothing of the 2,000 SubHp splash (2,500 x 80 % armor)
    const shotIdx = allocPlayerShot(world);
    const shot = world.pools.playerShots[shotIdx]!;
    shot.pilot = 0;
    shot.weaponId = 'wpn_spread';
    shot.weaponLevel = 3;
    shot.x = burner.x;
    shot.y = burner.y;
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.originX = p.x;
    shot.originY = p.y;
    shot.radiusFx = 512;
    shot.damageSub = 10_000;
    shot.pierceRemaining = 0;
    shot.maxAgeTicks = 10;
    shot.rangeFx = 92_160;
    shot.upgradeMask = p.upgradeMask;
    shot.spawnedTick = world.tick;
    clearEvents(world.events);
    const scoreBefore = world.economy.score;
    const gaugeBefore = p.capacitorGauge;
    const spread = WEAPON_BEHAVIORS.wpn_spread;
    const liveOnShotHit = spread.onShotHit;
    spread.onShotHit = (ctx, pilot, _shot, enemy) => {
      ctx.damageSegment(pilot, enemy.x, enemy.y, enemy.x, enemy.y, 16 * FX_SCALE, 2_500, SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND);
    };
    try {
      settleDeaths(world, TURRET_REGISTRY);
    } finally {
      spread.onShotHit = liveOnShotHit;
    }
    expect(activeEnemies(world)).toHaveLength(0);
    expect([parent.active, burner.active, ...turrets.map((t) => t.active)]).toEqual([false, false, false, false]);
    const mult = computeSortieMultiplierBps(world, TURRET_REGISTRY);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(killScore(LANDSHIP) + 2 * killScore(TURRET) + killScore(CONTENT_REGISTRY.enemies.enemy_scout_fighter), mult));
    // Cyan Shrike `close_air_support`: non-boss air and ground kills within 64 px double their raw kill Cap
    // (the burner and the ground hull are both within 64 px); cascaded mounts pay their plain Capacitor.
    expect(p.capacitorGauge).toBe(gaugeBefore + 2 * LANDSHIP.capacitorValue + 2 * TURRET.capacitorValue + 2 * CONTENT_REGISTRY.enemies.enemy_scout_fighter.capacitorValue);
    expect(eventsOf(world, 'enemy_destroyed').map((e) => e.size).sort()).toEqual(['large', 'medium', 'medium', 'small']);
    // Already-settled: a second pass pays nothing more.
    const scoreAfter = world.economy.score;
    settleDeaths(world, TURRET_REGISTRY);
    expect(world.economy.score).toBe(scoreAfter);
  });
});

/* ------------------------------------------------------------------ */
/* 5. Schema round-trip                                                */
/* ------------------------------------------------------------------ */

/** 9 `EnemySlot` fields + 3 `TimelineState` fields joined the v0.5 schema in Wave 2A. */
const NEW_ENEMY_FIELDS = [
  'splinePathKey',
  'splineStepIdx',
  'splineStepTicks',
  'splineFireActive',
  'formationId',
  'formationDrop',
  'parentEnemyUid',
  'mountOffsetXFx',
  'mountOffsetYFx',
] as const;

/** v0.8 re-freeze R1 `EnemySlot` fields (D5 body radius, spawn lead-in, emitter alternation), appended after Wave 2A. */
const R1_ENEMY_FIELDS = ['bodyRadiusFx', 'leadInTicks', 'leadInDxFx', 'leadInDyFx', 'emitterFlipMask'] as const;
/** Refit v2 (schema 7) JAM / MARK fields, appended after the R1 fields. */
const REFIT_V2_ENEMY_FIELDS = ['jamUntilTick', 'jamScaleBps', 'jamImmuneUntilTick', 'markMask', 'markUntilTick0', 'markUntilTick1'] as const;
/** Core V2 (schema 8) Boss Rig v2 / stage-mechanic fields, appended after the Refit v2 fields. */
const CORE_V2_ENEMY_FIELDS = [
  'bossPresence',
  'poseAngle1024',
  'damageOwnerUid',
  'submergedState',
  'shieldedByUid',
  'coneAngle1024',
  'linkPartnerEnemyUid',
  'layerOverride',
  'blocksShots',
  'trackS',
  'trackRunaway',
  'stanceTicks',
  'lastReflectTick',
  'grabCooldownTicks',
  'grabHeldBulletUid',
] as const;
const APPENDED_ENEMY_FIELDS = [...NEW_ENEMY_FIELDS, ...R1_ENEMY_FIELDS, ...REFIT_V2_ENEMY_FIELDS, ...CORE_V2_ENEMY_FIELDS];

const ROUNDTRIP_SECTOR = sector(T_ROUNDTRIP, [
  {
    kind: 'scroll_map',
    index: 0,
    totalScrollPx: 2_000,
    scrollSpeedFx: 256,
    events: [
      scrollWave({
        enemyId: 'enemy_scout_fighter',
        count: 4,
        spacingTicks: 20,
        xFracBps: -1,
        path: 'spline',
        splineId: 'custom:0',
        formationId: 3,
        formationBonusDrop: 'power',
      }),
      scrollWave({ enemyId: 'enemy_heavy_landship', atScrollPx: 10, path: 'scroll_ground', linkedTurrets: [{ offsetXFx: -6_144, offsetYFx: -1_024 }, { offsetXFx: 6_144, offsetYFx: 1_024 }] }),
    ],
  },
  { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 },
], { customFlightPaths: [ROM_PATH] });
const ROUNDTRIP_REGISTRY = buildRegistry({ sectors: [ROUNDTRIP_SECTOR], sectorOrder: [T_ROUNDTRIP] });

/** Runs a mixed world until it holds live splines mid-path, an open formation, a linked hull and scroll state. */
function populatedWorld(): WorldState {
  const world = makeWorld(ROUNDTRIP_REGISTRY, T_ROUNDTRIP);
  for (let tick = 0; tick < 75; tick++) stepWorld(world, 0, 0, ROUNDTRIP_REGISTRY);
  return world;
}

describe('Toaplan Level Engine — schema round-trip', () => {
  it('keeps SIM_SCHEMA_VERSION at 10 (Roster v2) with every Wave 2A field defaulted and registered in the schema', () => {
    expect(SIM_SCHEMA_VERSION).toBe(10);
    for (const field of NEW_ENEMY_FIELDS) {
      expect(Object.prototype.hasOwnProperty.call(ENEMY_DEFAULTS, field)).toBe(true);
    }
    for (const field of R1_ENEMY_FIELDS) expect(Object.prototype.hasOwnProperty.call(ENEMY_DEFAULTS, field)).toBe(true);
    for (const field of CORE_V2_ENEMY_FIELDS) expect(Object.prototype.hasOwnProperty.call(ENEMY_DEFAULTS, field)).toBe(true);
    expect(Object.keys(ENEMY_DEFAULTS).slice(-APPENDED_ENEMY_FIELDS.length)).toEqual(APPENDED_ENEMY_FIELDS);
    const world = makeWorld(ROUNDTRIP_REGISTRY, T_ROUNDTRIP);
    expect(world.schemaVersion).toBe(10);
    expect([world.timeline.segmentScrollPxFx, world.timeline.scrollSpawnCursor]).toEqual([0, 0]);
    expect(world.timeline.formations).toHaveLength(MAX_ACTIVE_FORMATIONS);
    expect(world.timeline.formations.every((slot) => slot.id === 0)).toBe(true);
  });

  it('clone / serialize / deserialize / restore / hash round-trip with active splines, formations, scroll_map and linked turrets', () => {
    const world = populatedWorld();
    const t = world.timeline;
    const spliners = activeEnemies(world).filter((e) => e.path === 'spline');
    const hull = enemiesOf(world, 'enemy_heavy_landship')[0]!;
    const mounts = enemiesOf(world, 'enemy_heavy_turret');
    expect(spliners.length).toBeGreaterThanOrEqual(2);
    expect(mounts).toHaveLength(2);
    expect(spliners.some((e) => e.splineStepIdx > 0 && e.splineStepTicks > 0)).toBe(true);
    expect(spliners.every((e) => e.splinePathKey === 'custom:0' && e.formationId === 3 && e.formationDrop === 'power')).toBe(true);
    expect(t.segmentScrollPxFx).toBe(75 * 256);
    expect(t.scrollSpawnCursor).toBe(5);
    expect(t.formations.some((slot) => slot.id === 3 && slot.spawned === 4 && slot.remaining === 4)).toBe(true);
    expect(mounts.every((m) => m.parentEnemyUid === hull.uid)).toBe(true);
    const hash = computeStateHash(world);
    const serialized = serializeWorldState(world);

    const clone = cloneWorldState(world);
    expect(computeStateHash(clone)).toBe(hash);
    expect(serializeWorldState(clone)).toEqual(serialized);
    expect(clone.pools.enemies[0]).not.toBe(world.pools.enemies[0]);

    const json = JSON.parse(JSON.stringify(serialized)) as unknown;
    const restored = deserializeWorldState(json);
    expect(computeStateHash(restored)).toBe(hash);
    expect(serializeWorldState(restored)).toEqual(serialized);

    const target = populatedWorld();
    const poolsRef = target.pools;
    restoreWorldState(target, clone);
    expect(target.pools).toBe(poolsRef);
    expect(computeStateHash(target)).toBe(hash);
    expect(serializeWorldState(target)).toEqual(serialized);

    // Every new field is authoritative: each mutation must move the hash, and restoring the snapshot heals it.
    const mutations: ((w: WorldState) => void)[] = [
      (w) => void (w.timeline.segmentScrollPxFx += 1),
      (w) => void (w.timeline.sectorStartScrollPxFx += 1),
      (w) => void (w.timeline.scrollSpawnCursor += 1),
      (w) => void (w.timeline.formations[0]!.spawned += 1),
      (w) => void (w.timeline.formations[0]!.remaining += 1),
      (w) => void (w.timeline.formations[0]!.killedByPlayer += 1),
      (w) => void (w.timeline.formations[0]!.totalExpected += 1),
      (w) => void (splinerOf(w).splineStepTicks += 1),
      (w) => void (splinerOf(w).splineFireActive = !splinerOf(w).splineFireActive),
      (w) => void (splinerOf(w).formationDrop = 'bomb'),
      (w) => void (mountOf(w).mountOffsetXFx += 1),
      (w) => void (mountOf(w).mountOffsetYFx += 1),
      (w) => void (splinerOf(w).bodyRadiusFx += 1),
      (w) => void (splinerOf(w).leadInTicks += 1),
      (w) => void (splinerOf(w).emitterFlipMask ^= 1),
    ];
    for (const mutate of mutations) {
      const scratch = cloneWorldState(world);
      mutate(scratch);
      expect(computeStateHash(scratch)).not.toBe(hash);
      restoreWorldState(scratch, clone);
      expect(computeStateHash(scratch)).toBe(hash);
    }
    // Distinct values hash distinctly (not just "different from base").
    const rekeyed = cloneWorldState(world);
    splinerOf(rekeyed).splinePathKey = 'custom:1';
    const retagged = cloneWorldState(world);
    retagged.pools.enemies.find((e) => e.active && e.parentEnemyUid >= 0)!.parentEnemyUid += 1;
    const reformed = cloneWorldState(world);
    splinerOf(reformed).formationId = 99;
    const hashSet = new Set([hash, computeStateHash(rekeyed), computeStateHash(retagged), computeStateHash(reformed)]);
    expect(hashSet.size).toBe(4);

    // Continuing the restored world is bit-identical to continuing the original.
    for (let tick = 0; tick < 90; tick++) {
      stepWorld(world, 0, 0, ROUNDTRIP_REGISTRY);
      stepWorld(target, 0, 0, ROUNDTRIP_REGISTRY);
    }
    expect(computeStateHash(target)).toBe(computeStateHash(world));
    expect(serializeWorldState(target)).toEqual(serializeWorldState(world));
  });

  it('restores pre-field snapshots (current schemaVersion, no Wave 2A fields) onto the declared defaults', () => {
    const world = populatedWorld();
    const snapshot = serializeWorldState(world) as Record<string, unknown>;
    const timeline = snapshot['timeline'] as Record<string, unknown>;
    delete timeline['segmentScrollPxFx'];
    delete timeline['scrollSpawnCursor'];
    delete timeline['formations'];
    const pools = snapshot['pools'] as Record<string, unknown[]>;
    const enemyRows = pools['enemies'] as [number, unknown[]][];
    expect(enemyRows.length).toBeGreaterThan(0);
    for (const row of enemyRows) {
      expect(row[1]!.length).toBe(Object.keys(ENEMY_DEFAULTS).length);
      row[1] = row[1]!.slice(0, row[1]!.length - APPENDED_ENEMY_FIELDS.length);
    }
    const restored = deserializeWorldState(snapshot);
    expect([restored.timeline.segmentScrollPxFx, restored.timeline.scrollSpawnCursor]).toEqual([0, 0]);
    expect(restored.timeline.formations).toHaveLength(MAX_ACTIVE_FORMATIONS);
    expect(restored.timeline.formations.every((slot) => slot.id === 0)).toBe(true);
    expect(restored.timeline.sectorId).toBe(T_ROUNDTRIP);
    expect(restored.timeline.totalScrollPxFx).toBe(world.timeline.totalScrollPxFx);
    for (const slot of restored.pools.enemies) {
      if (!slot.active) continue;
      expect([slot.splinePathKey, slot.splineStepIdx, slot.splineStepTicks, slot.splineFireActive]).toEqual(['', 0, 0, true]);
      expect([slot.formationId, slot.formationDrop, slot.parentEnemyUid, slot.mountOffsetXFx, slot.mountOffsetYFx]).toEqual([0, null, -1, 0, 0]);
      expect([slot.bodyRadiusFx, slot.leadInTicks, slot.leadInDxFx, slot.leadInDyFx, slot.emitterFlipMask]).toEqual([0, 0, 0, 0, 0]);
      // Pre-existing fields still round-trip untouched.
      const source = world.pools.enemies.find((e) => e.active && e.uid === slot.uid);
      expect([slot.x, slot.y, slot.enemyId, slot.path]).toEqual([source!.x, source!.y, source!.enemyId, source!.path]);
    }
    expect(restored.pools.enemies.find((e) => e.active && e.path === 'spline' && e.enemyId === 'enemy_scout_fighter')).toBeDefined();
  });

  it('records the stage-local terrain scroll origin on every sector start and keeps it across serialize / deserialize', () => {
    const world = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    expect(world.timeline.sectorStartScrollPxFx).toBe(0);
    // A later sector (or checkpoint) starts wherever the previous one stopped scrolling.
    world.timeline.totalScrollPxFx = 123_456;
    initSectorTimeline(world, T_SCROLL_MAP, 3, SCROLL_MAP_REGISTRY, 1);
    expect([world.timeline.sectorId, world.timeline.sectorIndex, world.timeline.segmentIndex, world.timeline.sectorStartScrollPxFx]).toEqual([
      T_SCROLL_MAP, 3, 1, 123_456,
    ]);
    const hash = computeStateHash(world);
    const restored = deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(world))) as unknown);
    expect(restored.timeline.sectorStartScrollPxFx).toBe(123_456);
    expect(computeStateHash(restored)).toBe(hash);

    // Live sector hand-off: the Classic run's Stage 2 opens at exactly the scroll Stage 1 ended on.
    const run = makeWorld(CLASSIC_REGISTRY, 'classic_s1', { maxWeaponLevel: 6 });
    expect(run.timeline.sectorStartScrollPxFx).toBe(0);
    for (let guard = 0; guard < 5_000 && run.timeline.sectorIndex === 0; guard++) {
      if (run.phase === 'RefitOffer') {
        expect(pickRefitOfferForBot(run, CLASSIC_REGISTRY).length).toBeGreaterThan(0);
      } else if (run.boss.active) defeatActiveBoss(run, CLASSIC_REGISTRY);
      else stepWorld(run, 0, 0, CLASSIC_REGISTRY);
    }
    expect([run.timeline.sectorId, run.timeline.sectorIndex, run.phase]).toEqual(['classic_s2', 1, 'RefitOffer']);
    // The hand-off opened Stage 1's (odd) single Overhaul slot for the pilot before Stage 2 resumes.
    expect([run.refitOffer.sectorIndex, run.refitOffer.pilots[0].slotQueue]).toEqual([0, ['overhaul']]);
    const stage2Start = run.timeline.sectorStartScrollPxFx;
    expect(stage2Start).toBeGreaterThan(0);
    expect(run.timeline.sectorStartScrollPxFx).toBe(run.timeline.totalScrollPxFx);
    const runHash = computeStateHash(run);
    const runRestored = deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(run))) as unknown);
    expect([runRestored.timeline.sectorStartScrollPxFx, computeStateHash(runRestored)]).toEqual([stage2Start, runHash]);
    expect(runRestored.refitOffer).toEqual(run.refitOffer);
  });
});

function splinerOf(world: WorldState): EnemySlot {
  return activeEnemies(world).find((e) => e.path === 'spline')!;
}

function mountOf(world: WorldState): EnemySlot {
  return activeEnemies(world).find((e) => e.parentEnemyUid >= 0)!;
}

/* ------------------------------------------------------------------ */
/* 6. Classic 10-stage campaign advancement                            */
/* ------------------------------------------------------------------ */

const CLASSIC_ORDER: readonly ClassicSectorId[] = [
  'classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5',
  'classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10',
];

function classicActIndex(stage: number): 1 | 2 | 3 {
  return stage <= 4 ? 1 : stage <= 7 ? 2 : 3;
}

function classicSector(index: number): SectorDef<ClassicSectorId> {
  const id = CLASSIC_ORDER[index]!;
  const stage = index + 1;
  const actIndex = classicActIndex(stage);
  return {
    ...TEMPLATE,
    id,
    index,
    actIndex,
    displayName: `STAGE ${stage}`,
    actLabel: `CLASSIC // STAGE ${String(stage).padStart(2, '0')}`,
    segments: [{ kind: 'boss', index: 0, bossId: 'boss_s1_colossus', entryTicks: 60 }],
  };
}

const CLASSIC_SECTORS = Object.fromEntries(CLASSIC_ORDER.map((id, index) => [id, classicSector(index)])) as Record<
  ClassicSectorId,
  SectorDef<ClassicSectorId>
>;
const CLASSIC_REGISTRY = buildRegistry({
  sectors: [],
  sectorOrder: PROD_BASE.sectorOrder,
  classic: { sectors: CLASSIC_SECTORS, order: CLASSIC_ORDER },
});

/** Same overlay, but every stage fields its authentic Classic boss (Stage 1 = no end boss, Stage 6 = Super-Bomber, Stage 10 = Citadel Mega-Fortress). */
const CLASSIC_AUTHENTIC_SECTORS = Object.fromEntries(
  CLASSIC_ORDER.map((id, index) => {
    const bossId = CLASSIC_STAGE_META[index]!.bossId;
    const segments =
      bossId === null
        ? [{ kind: 'fixed_set_piece' as const, index: 0, durationTicks: 10, scrollSpeedFx: 256, events: [] }]
        : [{ kind: 'boss' as const, index: 0, bossId, entryTicks: 60 }];
    return [id, { ...classicSector(index), bossId, segments }];
  }),
) as unknown as Record<ClassicSectorId, SectorDef<ClassicSectorId>>;
const CLASSIC_AUTHENTIC_REGISTRY = buildRegistry({
  sectors: [],
  sectorOrder: PROD_BASE.sectorOrder,
  classic: { sectors: CLASSIC_AUTHENTIC_SECTORS, order: CLASSIC_ORDER },
});

function defeatActiveBoss(world: WorldState, registry: ContentRegistry): void {
  world.boss.entryRemainingTicks = 0;
  // Stage through any `activeFromPhase > phaseIndex` parts so Full Dismantle resolves cleanly.
  const bossDef = world.boss.bossId !== null ? registry.bosses[world.boss.bossId] : undefined;
  const maxStagedPhase = bossDef
    ? bossDef.parts.reduce((m, p) => Math.max(m, p.activeFromPhase ?? 0), 0)
    : 0;
  if (world.boss.phaseIndex < maxStagedPhase && bossDef !== undefined) {
    const nextPhase = bossDef.phases[maxStagedPhase];
    const targetBps = nextPhase !== undefined ? Math.max(100, nextPhase.hpThresholdBps - 500) : 5_000;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (!slot.active || slot.bossPartId === null) continue;
      if (slot.uid === world.boss.coreUid) slot.hpSub = Math.floor((slot.maxHpSub * targetBps) / 10_000);
      else slot.hpSub = 0;
    }
    stepWorld(world, 0, 0, registry);
  }
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = world.pools.enemies[i]!;
    if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
  }
  stepWorld(world, 0, 0, registry);
}

describe('Toaplan Level Engine — Classic 10-stage campaign advancement', () => {
  it('resolves sector defs and campaign orders for BOTH core and classic ids', () => {
    expect(resolveSectorDef(CLASSIC_REGISTRY, 'classic_s3')).toBe(CLASSIC_SECTORS['classic_s3']);
    expect(resolveSectorDef(CLASSIC_REGISTRY, 'classic_s3').displayName).toBe('STAGE 3');
    expect(resolveSectorDef(CLASSIC_REGISTRY, 'sec_4_scorched_dune')).toBe(CONTENT_REGISTRY.sectors.sec_4_scorched_dune);
    expect(resolveCampaignOrder(CLASSIC_REGISTRY, 'classic_s1')).toEqual(CLASSIC_ORDER);
    expect(resolveCampaignOrder(CLASSIC_REGISTRY, 'sec_1_emerald_foothills')).toEqual(CONTENT_REGISTRY.sectorOrder);
    // A registry without the overlay falls back to its own Core campaign for every Classic id.
    expect(resolveCampaignOrder(SPLINE_REGISTRY, 'classic_s10')).toEqual(SPLINE_REGISTRY.sectorOrder);
    expect(resolveSectorDef(SPLINE_REGISTRY, 'classic_s10')).toBe(SPLINE_REGISTRY.sectors.sec_1_emerald_foothills);
    // The production registry carries the built-in 10-stage Classic campaign next to the Core sectors.
    expect(resolveCampaignOrder(CONTENT_REGISTRY, 'classic_s1')).toEqual(CLASSIC_SECTOR_ORDER);
    expect(resolveCampaignOrder(CONTENT_REGISTRY, 'sec_1_emerald_foothills')).toEqual(CONTENT_REGISTRY.sectorOrder);
    expect(resolveSectorDef(CONTENT_REGISTRY, 'classic_s10').bossId).toBe(CLASSIC_STAGE_META[9]!.bossId);
    expect(resolveSectorDef(SPLINE_REGISTRY, T_SPLINE)).toBe(SPLINE_SECTOR);
  });

  it('paces post-stage Refit Bays: Core Schedule B has 8 pauses, Classic keeps 9 alternating pauses', () => {
    const core = CONTENT_REGISTRY.draftSchedule.core;
    expect(core.map((e) => e.sectorIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(core.map((e) => e.postBossSlots)).toEqual([
      ['overhaul'], ['module'], ['overhaul'], ['module'], ['overhaul', 'overhaul'], ['module'], ['overhaul'], ['module'], [], [],
    ]);
    expect(core.map((e) => e.deferCrateToPostBoss)).toEqual([true, true, true, true, true, true, true, true, false, false]);
    expect(core.slice(0, 8).every((e) => e.refitTrigger === 'boss_defeat' && e.hasEndBoss)).toBe(true);
    for (const entry of core.slice(8)) {
      expect(entry).toMatchObject({ refitTrigger: 'none', hasEndBoss: true, zeppelinAuthored: true, zeppelinCrateModule: false });
    }
    // The sim's lookup resolves the same entries for every index.
    for (const e of core) expect(refitScheduleEntryFor(CONTENT_REGISTRY, 'core', e.sectorIndex)).toBe(e);
    expect(refitScheduleEntryFor(CONTENT_REGISTRY, 'core', 10)).toBeNull();

    const classic = CONTENT_REGISTRY.draftSchedule.classic;
    expect(classic.map((e) => e.postBossSlots)).toEqual([
      ['overhaul'], ['module'], ['overhaul'], ['module'], ['overhaul'], ['module'], ['overhaul'], ['module'], ['overhaul'], [],
    ]);
    expect(classic.map((e) => e.deferCrateToPostBoss)).toEqual([true, true, true, true, true, true, true, true, true, false]);
    expect(classic.map((e) => e.refitTrigger)).toEqual([
      'stage_cleared_cleanly', 'boss_defeat', 'boss_defeat', 'boss_defeat', 'boss_defeat', 'boss_defeat', 'boss_defeat', 'boss_defeat', 'boss_defeat', 'none',
    ]);
    expect(classic.map((e) => e.hasEndBoss)).toEqual([false, true, true, true, true, true, true, true, true, true]);
    expect(classic.map((e) => e.sectorId)).toEqual([...CLASSIC_SECTOR_ORDER]);
    for (const e of classic) expect(refitScheduleEntryFor(CONTENT_REGISTRY, 'classic', e.sectorIndex)).toBe(e);
    // Zeppelins are authored on Classic C1, C2, C5, C6 and C8.
    expect(classic.filter((e) => e.zeppelinAuthored).map((e) => e.sectorId)).toEqual(['classic_s1', 'classic_s2', 'classic_s5', 'classic_s6', 'classic_s8']);
  });

  it('advances classic_s1 -> classic_s2 -> ... -> classic_s10 -> Victory through resolveCampaignOrder with 9 alternating Refit pauses', () => {
    const world = makeWorld(CLASSIC_REGISTRY, 'classic_s1', { maxWeaponLevel: 6 });
    expect(world.timeline.sectorId).toBe('classic_s1');
    expect([world.rules.campaignMode, world.rules.runKind, world.timeline.segmentKind, world.timeline.isBossSegment]).toEqual(['classic', 'campaign', 'boss', true]);
    expect(world.refitOffer).toEqual(createEmptyRefitOfferState());

    const visited: string[] = [];
    const bays: [string, RefitSlotKind[]][] = [];
    const applied: DraftCommand[] = [];
    let lastPlayingSector: CampaignSectorId = world.timeline.sectorId;
    for (let guard = 0; guard < 20_000 && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
      if (world.phase === 'RefitOffer') {
        bays.push([lastPlayingSector, [...world.refitOffer.pilots[0].slotQueue]]);
        expect(world.refitOffer.sectorIndex).toBe(CLASSIC_ORDER.indexOf(lastPlayingSector as ClassicSectorId));
        expect(world.refitOffer.deferredCrateCount).toBe(0); // this synthetic overlay authors no Zeppelin
        // The world is frozen while the bay waits: a step is a no-op until the pilot resolves it.
        const frozenHash = computeStateHash(world);
        stepWorld(world, INPUT_BIT.FIRE, 0, CLASSIC_REGISTRY);
        expect(computeStateHash(world)).toBe(frozenHash);
        const picks = pickRefitOfferForBot(world, CLASSIC_REGISTRY);
        expect(picks.length).toBeGreaterThan(0);
        applied.push(...picks);
        expect(world.phase).toBe('Playing');
        continue;
      }
      lastPlayingSector = world.timeline.sectorId;
      if (visited[visited.length - 1] !== lastPlayingSector) visited.push(lastPlayingSector);
      expect(resolveCampaignOrder(CLASSIC_REGISTRY, lastPlayingSector)).toEqual(CLASSIC_ORDER);
      expect(resolveSectorDef(CLASSIC_REGISTRY, lastPlayingSector).id).toBe(lastPlayingSector);
      if (world.boss.active) {
        defeatActiveBoss(world, CLASSIC_REGISTRY);
      } else {
        stepWorld(world, 0, 0, CLASSIC_REGISTRY);
      }
    }

    expect(world.phase).toBe('Victory');
    expect(visited).toEqual([...CLASSIC_ORDER]);
    expect(bays).toEqual([
      ['classic_s1', ['overhaul']],
      ['classic_s2', ['module']],
      ['classic_s3', ['overhaul']],
      ['classic_s4', ['module']],
      ['classic_s5', ['overhaul']],
      ['classic_s6', ['module']],
      ['classic_s7', ['overhaul']],
      ['classic_s8', ['module']],
      ['classic_s9', ['overhaul']],
    ]);
    expect(applied).toHaveLength(9);
    expect(applied.every((c) => c.pilot === 0 && c.action === 'pick_0')).toBe(true);
    expect([world.refitOffer.pickIndex, world.refitOffer.active]).toEqual([9, false]);
    // 5 Overhaul picks (odd stages): family 0 ranks I→III (one Capstone), then family 1 ranks I→II → bits 0..4.
    // Every synthetic stage fields the S1 boss, so its Full Dismantle also auto-grants the IRON GRIT Trophy (bit 9).
    expect(world.players[0].upgradeMask & OVERHAUL_MASK).toBe(0b11111);
    expect(world.players[0].upgradeMask & TROPHY_MASK).toBe(1 << 9);
    // With the 23-module pool the four seeded card-0 picks are one Active followed by three passives.
    expect(world.players[0].modules).toEqual([
      'sys_active_hijack', 'sys_focus_strafe_rails', 'sys_focus_knife_edge', 'sys_hull_vector_thrusters',
    ]);
    expect(world.players[0].modules.filter((id) => id.startsWith('sys_active_'))).toHaveLength(1);
    expect(world.timeline.sectorIndex).toBe(9);
    expect([world.economy.trueClear, world.economy.bankedRewards.trueClear]).toEqual([true, true]);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']); // every synthetic stage fields the S1 boss
  });

  it('keeps core 10-sector finality intact: sector index 9 is the final stage for core ids', () => {
    // The final-stage predicate is `index >= maxSectorIndex || index + 1 >= order.length`.
    expect(CONTENT_REGISTRY.sectorOrder).toHaveLength(10);
    expect(resolveCampaignOrder(CONTENT_REGISTRY, 'sec_10_apex_overlord')).toHaveLength(10);
    expect(resolveCampaignOrder(CLASSIC_REGISTRY, 'classic_s6')).toHaveLength(10);
  });

  it('Core S1 fixed_set_piece runway takeoff intro scrolls terrain, lifts the fighter off, and holds spawns until takeoff completes', () => {
    const s1 = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills;
    expect(s1.takeoffIntro).toBeDefined();
    const intro = s1.takeoffIntro!;
    const world = makeWorld(CONTENT_REGISTRY, 'sec_1_emerald_foothills', { maxWeaponLevel: 6 });
    expect(world.timeline.takeoffTicksRemaining).toBe(intro.totalTicks);
    expect(world.players[0].y).toBe(intro.startYFx);
    const startScroll = world.timeline.totalScrollPxFx;
    for (let t = 0; t < intro.totalTicks; t++) {
      stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.UP, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
      expect(world.pools.enemies.some((e) => e.active), `tick ${t}: zero enemies during runway takeoff`).toBe(false);
      expect(world.pools.playerShots.some((s) => s.active), `tick ${t}: weapons locked during runway takeoff`).toBe(false);
    }
    expect(world.timeline.takeoffTicksRemaining).toBe(0);
    expect(world.timeline.totalScrollPxFx).toBeGreaterThan(startScroll);
    expect(world.players[0].y).toBe(intro.endYFx);
    expect(world.timeline.segmentTick).toBe(0);
    // First post-takeoff tick starts advancing segmentTick and allows live player fire.
    stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect(world.timeline.segmentTick).toBe(1);
    expect(world.pools.playerShots.some((s) => s.active)).toBe(true);
  });

  it('resolves the Classic Act I/II/III structure through resolveSectorDef and freezes campaignMode into the launch rules (never an act Salvage multiplier)', () => {
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'classic_s4').actIndex).toBe(1);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'classic_s5').actIndex).toBe(2);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'classic_s8').actIndex).toBe(3);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'sec_2_azure_armada').actIndex).toBe(1);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'sec_6_sky_citadel').actIndex).toBe(3);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'sec_10_apex_overlord').actIndex).toBe(5);
    for (const [sectorId, campaignMode, sectorIndex] of [
      ['classic_s5', 'classic', 4],
      ['sec_5_frostbound_perimeter', 'core', 4],
    ] as const) {
      const world = makeWorld(CLASSIC_AUTHENTIC_REGISTRY, sectorId);
      expect([world.rules.campaignMode, world.rules.runKind, world.timeline.sectorId, world.timeline.sectorIndex]).toEqual([
        campaignMode, 'campaign', sectorId, sectorIndex,
      ]);
      // At index 4 only Core has two consecutive Overhaul picks.
      expect(refitScheduleEntryFor(CLASSIC_AUTHENTIC_REGISTRY, world.rules.campaignMode, world.timeline.sectorIndex)?.postBossSlots).toEqual(
        campaignMode === 'core' ? ['overhaul', 'overhaul'] : ['overhaul'],
      );
      // Pure Score: no Salvage / XP purse exists on the economy any more.
      expect(Object.keys(world.economy)).not.toContain('currentSectorSalvage');
      expect(Object.keys(world.economy)).not.toContain('currentSectorXp');
      expect(Object.keys(world.economy.bankedRewards).sort()).toEqual(['clearedBossIds', 'reachedBossIds', 'trueClear']);
    }
  });

  it('Classic Stage 6 (Super-Bomber) neither ends the run nor banks a Full Clear; Stage 10 (Citadel Mega-Fortress) closes the arc with the Full-Clear Bonus & trueClear', () => {
    expect(CLASSIC_STAGE_META[5]!.bossId).toBe('boss_c6_super_bomber');
    expect(CLASSIC_STAGE_META[9]!.bossId).toBe('boss_c10_mega_fortress');
    const registry = CLASSIC_AUTHENTIC_REGISTRY;

    // Live run: clearing Stage 6 redeploys into Stage 7 as an ordinary sector (no trueClear) and opens Stage 6's
    // even-stage Module bay before Stage 7 resumes.
    const stage6 = makeWorld(registry, 'classic_s6', { runKind: 'campaign', threatRank: 3, maxWeaponLevel: 6 });
    expect([stage6.timeline.sectorIndex, stage6.rules.campaignMode, stage6.rules.threatRank]).toEqual([5, 'classic', 3]);
    let guard = 0;
    while (stage6.timeline.sectorId === 'classic_s6' && guard++ < 2_000) {
      if (stage6.boss.active) defeatActiveBoss(stage6, registry);
      else stepWorld(stage6, 0, 0, registry);
    }
    expect(stage6.economy.bankedRewards).toEqual({
      clearedBossIds: ['boss_c6_super_bomber'],
      reachedBossIds: ['boss_c6_super_bomber'],
      trueClear: false,
    });
    expect([stage6.timeline.sectorId, stage6.timeline.sectorIndex, stage6.phase]).toEqual(['classic_s7', 6, 'RefitOffer']);
    expect([stage6.refitOffer.sectorIndex, stage6.refitOffer.pilots[0].slotQueue]).toEqual([5, ['module']]);
    expect([stage6.economy.trueClear, stage6.economy.bankedRewards.trueClear]).toEqual([false, false]);
    expect(pickRefitOfferForBot(stage6, registry)).toHaveLength(1);
    expect([stage6.phase, stage6.players[0].modules.length]).toEqual(['Playing', 1]);

    // Stage 10: the Citadel Mega-Fortress clear closes the arc with the Full-Clear Bonus; C10 opens no bay.
    const stage10 = makeWorld(registry, 'classic_s10', { runKind: 'campaign', threatRank: 3, maxWeaponLevel: 6 });
    expect([stage10.timeline.sectorIndex, stage10.refitOffer.active, stage10.refitOffer.pickIndex]).toEqual([9, false, 0]);
    const scoreBefore = stage10.economy.score;
    guard = 0;
    while (stage10.phase === 'Playing' && guard++ < 2_000) {
      if (stage10.boss.active) defeatActiveBoss(stage10, registry);
      else stepWorld(stage10, 0, 0, registry);
    }
    expect(stage10.phase).toBe('Victory');
    expect(stage10.timeline.sectorId).toBe('classic_s10');
    expect(stage10.economy.bankedRewards).toEqual({
      clearedBossIds: ['boss_c10_mega_fortress'],
      reachedBossIds: ['boss_c10_mega_fortress'],
      trueClear: true,
    });
    expect(stage10.economy.trueClear).toBe(true);
    expect([stage10.refitOffer.pickIndex, stage10.refitOffer.active]).toEqual([0, false]);
    // The +500 Full-Clear Bonus is pure Score (boss rewards + no-hit bonus + bonus all credit through the one multiplier).
    expect(stage10.economy.score).toBeGreaterThanOrEqual(scoreBefore + 500);
  });

  it('ships the canonical built-in 10-stage CLASSIC_STAGE_META (boss arc, biome, track) matching the production sector defs', () => {
    expect(CLASSIC_STAGE_META.map((m) => m.sectorId)).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(CONTENT_REGISTRY.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(CLASSIC_STAGE_META.map((m) => m.bossId)).toEqual([
      null, 'boss_c2_gantry', 'boss_c3_battleship', 'boss_c4_rail_dome', 'boss_c5_hover_tank',
      'boss_c6_super_bomber', 'boss_c7_bomber_trio', 'boss_c8_carrier', 'boss_c9_hovercraft_trio', 'boss_c10_mega_fortress',
    ]);
    for (const [index, meta] of CLASSIC_STAGE_META.entries()) {
      const def = resolveSectorDef(CONTENT_REGISTRY, meta.sectorId);
      expect([def.id, def.index, def.displayName, def.bossId, def.trackId], meta.sectorId).toEqual([
        meta.sectorId, index, meta.displayName, meta.bossId, meta.trackId,
      ]);
      // Every Classic stage maps cleanly to its own dedicated Classic biome id.
      expect(meta.biomeId).toBe(meta.sectorId);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 7. Step A Classic 1:1 capabilities (isolated synthetic fixtures)    */
/* ------------------------------------------------------------------ */

describe('Toaplan Level Engine — Step A Classic 1:1 capabilities (takeoff, no-end-boss clear, sliding boss pods)', () => {
  const TAKEOFF_INTRO: SectorTakeoffIntroDef = {
    totalTicks: 120,
    scrollStartTick: 40,
    liftoffStartTick: 70,
    liftoffEndTick: 100,
    startYFx: 372 * FX_SCALE, // 95_232 Fx — tucked below PLAYER_MAX_Y_FX (89_600 Fx)
    endYFx: 270 * FX_SCALE,   // 69_120 Fx — cruise altitude
  };

  function countActivePlayerShots(world: WorldState): number {
    let count = 0;
    for (const shot of world.pools.playerShots) {
      if (shot.active) count += 1;
    }
    return count;
  }

  function injectLiveEnemyBullet(world: WorldState, xFx: number, yFx: number): void {
    const idx = allocEnemyBullet(world);
    expect(idx).toBeGreaterThanOrEqual(0);
    const b = world.pools.enemyBullets[idx]!;
    b.x = xFx;
    b.y = yFx;
    b.vx = 0;
    b.vy = 0;
    b.radiusFx = 512;
    b.damageSub = 100;
    b.maxAgeTicks = 300;
  }

  it('runs a deterministic runway takeoff sequence (takeoffIntro): below-clamp spawn, input/weapon/bomb lock, scroll delay, smooth climb, single sector_start, invulnerability, clean handoff & mid-takeoff serialize/deserialize parity', () => {
    const takeoffSectorId = 'sec_t_takeoff' as unknown as SectorId;
    const takeoffSector = sector(
      takeoffSectorId,
      [{ kind: 'scroll_map', index: 0, totalScrollPx: 4_000, scrollSpeedFx: 256, events: [] }],
      { bossId: null, takeoffIntro: TAKEOFF_INTRO },
    );
    const registry = buildRegistry({ sectors: [takeoffSector], sectorOrder: [takeoffSectorId] });
    const world = makeWorld(registry, takeoffSectorId);
    const p1 = world.players[0]!;
    const startX = p1.x;

    // Spawn state: pilot tucked below normal clamp, scroll held at 0, takeoff counters & iFrames primed.
    expect(TAKEOFF_INTRO.startYFx).toBeGreaterThan(PLAYER_MAX_Y_FX);
    expect([p1.y, p1.prevY]).toEqual([TAKEOFF_INTRO.startYFx, TAKEOFF_INTRO.startYFx]);
    expect([world.timeline.takeoffTotalTicks, world.timeline.takeoffTicksRemaining]).toEqual([120, 120]);
    expect([world.timeline.scrollSpeedFx, world.timeline.totalScrollPxFx]).toEqual([0, 0]);
    expect(p1.iFrames).toBeGreaterThanOrEqual(TAKEOFF_INTRO.totalTicks);

    const ALL_INPUTS = INPUT_BIT.LEFT | INPUT_BIT.UP | INPUT_BIT.FIRE | INPUT_BIT.BOMB;
    const sectorStartTicks: number[] = [];
    let midRestored: WorldState | null = null;
    let prevY = p1.y;

    for (let elapsed = 0; elapsed < TAKEOFF_INTRO.totalTicks; elapsed++) {
      // Drop a live enemy bullet directly on the pilot during taxi to prove full takeoff invulnerability.
      if (elapsed === 35) {
        injectLiveEnemyBullet(world, p1.x, p1.y);
      }

      stepWorld(world, ALL_INPUTS, 0, registry);
      if (midRestored !== null) {
        stepWorld(midRestored, ALL_INPUTS, 0, registry);
        expect(computeStateHash(midRestored)).toBe(computeStateHash(world));
      }

      for (const ev of eventsOf(world, 'sector_start')) {
        sectorStartTicks.push(ev.tick);
      }

      // Movement, weapons, and bombs remain strictly locked across the entire takeoff sequence.
      expect(p1.x).toBe(startX);
      expect(countActivePlayerShots(world)).toBe(0);
      expect(p1.bombs).toBe(P1_START_BOMBS);
      expect(p1.stats.bombsUsed).toBe(0);

      // Invulnerability stays active throughout takeoff (zero shatter/death from the tick-35 bullet).
      expect(p1.status).toBe('Alive');
      expect(p1.lives).toBe(3);
      expect(p1.shieldCharges).toBe(1);
      expect([p1.stats.shatters, p1.stats.deaths]).toEqual([0, 0]);
      expect(p1.iFrames).toBeGreaterThan(0);

      // Smooth deterministic integer climb from startYFx to endYFx by liftoffEndTick, then steady cruise.
      const nextElapsed = elapsed + 1;
      const progress = Math.min(nextElapsed, TAKEOFF_INTRO.liftoffEndTick);
      const expectedY =
        TAKEOFF_INTRO.startYFx +
        divTrunc((TAKEOFF_INTRO.endYFx - TAKEOFF_INTRO.startYFx) * progress, TAKEOFF_INTRO.liftoffEndTick);
      expect(p1.y).toBe(expectedY);
      if (nextElapsed <= TAKEOFF_INTRO.liftoffEndTick) {
        expect(p1.y).toBeLessThan(prevY);
      } else {
        expect(p1.y).toBe(TAKEOFF_INTRO.endYFx);
      }
      prevY = p1.y;

      // Scroll holds at 0 strictly for elapsed < scrollStartTick and engages at exact elapsed === scrollStartTick.
      if (elapsed < TAKEOFF_INTRO.scrollStartTick) {
        expect(world.timeline.scrollSpeedFx).toBe(0);
        expect(world.timeline.totalScrollPxFx).toBe(0);
      } else {
        expect(world.timeline.scrollSpeedFx).toBe(256);
        expect(world.timeline.totalScrollPxFx).toBe((elapsed - TAKEOFF_INTRO.scrollStartTick + 1) * 256);
      }

      // Mid-takeoff serialize -> deserialize round-trip must preserve exact takeoff fields and bit-identical hash.
      if (elapsed === 50) {
        expect([world.timeline.takeoffTicksRemaining, world.timeline.takeoffTotalTicks]).toEqual([69, 120]);
        const midHash = computeStateHash(world);
        const serialized = serializeWorldState(world);
        const restored = deserializeWorldState(JSON.parse(JSON.stringify(serialized)) as unknown);
        expect(computeStateHash(restored)).toBe(midHash);
        expect(serializeWorldState(restored)).toEqual(serialized);
        expect([restored.timeline.takeoffTicksRemaining, restored.timeline.takeoffTotalTicks]).toEqual([69, 120]);

        // Both takeoff counters are authoritative in the FNV-1a state hash.
        const mutRem = cloneWorldState(world);
        mutRem.timeline.takeoffTicksRemaining += 1;
        expect(computeStateHash(mutRem)).not.toBe(midHash);
        const mutTotal = cloneWorldState(world);
        mutTotal.timeline.takeoffTotalTicks += 1;
        expect(computeStateHash(mutTotal)).not.toBe(midHash);

        midRestored = restored;
      }
    }

    // `sector_start` fired strictly ONCE at tick 0; takeoff is now complete at cruise altitude.
    expect(sectorStartTicks).toEqual([0]);
    expect(world.timeline.takeoffTicksRemaining).toBe(0);
    expect(p1.y).toBe(TAKEOFF_INTRO.endYFx);
    expect(midRestored).not.toBeNull();

    // Exact control handoff at elapsed === totalTicks: level-held movement & weapons engage immediately,
    // while edge-triggered BOMB held across takeoff does NOT spurious-fire until released and pressed fresh.
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
    stepWorld(midRestored!, INPUT_BIT.LEFT | INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
    expect(p1.x).toBe(startX - P1_MOVE_SPEED_FX);
    expect(countActivePlayerShots(world)).toBeGreaterThan(0);
    expect(p1.stats.bombsUsed).toBe(0);
    expect(p1.bombs).toBe(P1_START_BOMBS);
    expect(computeStateHash(midRestored!)).toBe(computeStateHash(world));

    // Releasing BOMB and pressing it fresh fires cleanly with exact deserialize parity.
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.FIRE, 0, registry);
    stepWorld(midRestored!, INPUT_BIT.LEFT | INPUT_BIT.FIRE, 0, registry);
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
    stepWorld(midRestored!, INPUT_BIT.LEFT | INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
    expect(p1.stats.bombsUsed).toBe(1);
    expect(p1.bombs).toBe(P1_START_BOMBS - 1);
    expect(computeStateHash(midRestored!)).toBe(computeStateHash(world));
  });

  it('P1-3: holding BOMB | ACTIVE | SWAP | AUTOFIRE_TOGGLE across takeoff rollout (0..totalTicks+10) fires 0 bombs, 0 dashes, 0 autofire toggles (SWAP is a retired no-op), and accepts a fresh press after release', () => {
    const takeoffSectorId = 'sec_t_takeoff_edge' as unknown as SectorId;
    const takeoffSector = sector(
      takeoffSectorId,
      [{ kind: 'scroll_map', index: 0, totalScrollPx: 4_000, scrollSpeedFx: 256, events: [] }],
      { bossId: null, takeoffIntro: TAKEOFF_INTRO },
    );
    const registry = buildRegistry({ sectors: [takeoffSector], sectorOrder: [takeoffSectorId] });
    const world = makeWorld(registry, takeoffSectorId);
    const p1 = world.players[0]!;
    // Afterburner Thrusters: the ACTIVE module (System Module bay 0), stats re-derived from the chassis + module.
    installPilotModules(p1, ['sys_active_afterburner'], CONTENT_REGISTRY);
    expect(p1.modules).toEqual(['sys_active_afterburner']);
    expect(p1.combatStats.moveSpeedFx).toBe(P1_MOVE_SPEED_FX); // +10 % Vector Thrusters is a different module
    const startBombs = p1.bombs;
    expect(startBombs).toBe(P1_START_BOMBS);
    const EDGE_BUTTONS = INPUT_BIT.BOMB | INPUT_BIT.ACTIVE | INPUT_BIT.SWAP | INPUT_BIT.AUTOFIRE_TOGGLE;

    // Hold all 4 edge-triggered buttons continuously from tick 0 through totalTicks + 10.
    for (let tick = 0; tick <= TAKEOFF_INTRO.totalTicks + 10; tick++) {
      stepWorld(world, EDGE_BUTTONS, 0, registry);
      expect(p1.stats.bombsUsed, `tick ${tick} bombsUsed`).toBe(0);
      expect(p1.bombs, `tick ${tick} bombs`).toBe(startBombs);
      expect(p1.dashTicksRemaining, `tick ${tick} dashTicksRemaining`).toBe(0);
      expect(p1.activeCooldownTicks, `tick ${tick} activeCd`).toBe(0);
      expect(eventsOf(world, 'avionics_activated'), `tick ${tick} avionics`).toHaveLength(0);
      expect(p1.weaponId, `tick ${tick} weaponId`).toBe('wpn_spread'); // weapon swap is retired with secondary weapons
      expect(eventsOf(world, 'weapon_swapped'), `tick ${tick} weapon_swapped`).toHaveLength(0);
      expect(p1.autofireEnabled, `tick ${tick} autofireEnabled`).toBe(false);
    }

    // Release for 1 tick: still zero triggers.
    stepWorld(world, 0, 0, registry);
    expect(p1.stats.bombsUsed).toBe(0);
    expect(p1.dashTicksRemaining).toBe(0);
    expect(p1.weaponId).toBe('wpn_spread');
    expect(p1.autofireEnabled).toBe(false);

    // Fresh press after release cleanly fires the bomb, the afterburner dash & the autofire toggle.
    stepWorld(world, EDGE_BUTTONS, 0, registry);
    expect(p1.stats.bombsUsed).toBe(1);
    expect(p1.bombs).toBe(startBombs - 1);
    expect(p1.dashTicksRemaining).toBeGreaterThan(0);
    expect(eventsOf(world, 'avionics_activated')).toHaveLength(1);
    expect(p1.weaponId).toBe('wpn_spread');
    expect(eventsOf(world, 'weapon_swapped')).toHaveLength(0);
    expect(p1.autofireEnabled).toBe(true);
  });

  function buildNoBossClassicRegistry(withMiniBoss: boolean): ContentRegistry {
    const holdPath: SplinePathDef = {
      id: 'hold_miniboss',
      startXFx: 135 * FX_SCALE,
      startYFx: 96 * FX_SCALE,
      steps: [{ angle1024: 256, durationTicks: 900, pause: true, fireActive: false }],
    };
    const stage1Events: readonly ScrollSpawnEventDef[] = withMiniBoss
      ? [
          scrollWave({
            atScrollPx: 16,
            enemyId: 'enemy_classic_heavy_tank',
            xFracBps: -1,
            path: 'spline',
            splineId: 'custom:0',
            isMiniBoss: true,
          }),
        ]
      : [];
    const s1: SectorDef<'classic_s1'> = {
      ...classicSector(0),
      id: 'classic_s1',
      index: 0,
      bossId: null,
      clearNoHitBonusScore: 15,
      clearXpReward: 120,
      segments: [{ kind: 'scroll_map', index: 0, totalScrollPx: 64, scrollSpeedFx: 256, events: stage1Events }],
      customFlightPaths: [holdPath],
    };
    const s2: SectorDef<'classic_s2'> = {
      ...classicSector(1),
      id: 'classic_s2',
      index: 1,
      bossId: 'boss_c2_gantry',
      segments: [{ kind: 'scroll_map', index: 0, totalScrollPx: 256, scrollSpeedFx: 256, events: [] }],
    };
    const sectors = { ...CLASSIC_SECTORS, classic_s1: s1, classic_s2: s2 };
    return buildRegistry({
      sectors: [],
      sectorOrder: PROD_BASE.sectorOrder,
      classic: { sectors, order: CLASSIC_ORDER },
    });
  }

  it('holds a no-end-boss scroll_map stage for a live mini-boss, then enters 180t victory grace (bullet cancel, weapon/bomb lock, pickup vacuum, victory_flyoff at tick 40) and advances cleanly to Stage 2 with draft & bottom redeploy', () => {
    const registry = buildNoBossClassicRegistry(true);
    const world = makeWorld(registry, 'classic_s1', { maxWeaponLevel: 6 });
    const p1 = world.players[0]!;
    // Move pilot away from the canonical bottom redeploy line so we can prove clean Stage 2 redeploy.
    p1.x = 50 * FX_SCALE;
    p1.y = 200 * FX_SCALE;
    p1.prevX = p1.x;
    p1.prevY = p1.y;

    let miniBossWarnKind = '';
    for (let t = 0; t < 64; t++) {
      stepWorld(world, 0, 0, registry);
      for (const ev of eventsOf(world, 'miniboss_warning')) miniBossWarnKind = ev.kind;
    }

    // Scroll reached totalScrollPx (64 px) with the mini-boss still alive: scroll holds cleanly at 0.
    const miniBoss = enemiesOf(world, 'enemy_classic_heavy_tank')[0]!;
    expect(miniBoss).toBeDefined();
    expect(miniBoss.isMiniBoss).toBe(true);
    expect(miniBossWarnKind).toBe('enemy_classic_heavy_tank');
    expect(world.timeline.segmentScrollPxFx).toBe(64 * FX_SCALE);
    expect(world.timeline.totalScrollPxFx).toBe(64 * FX_SCALE);
    expect(world.timeline.scrollSpeedFx).toBe(0);
    expect(world.timeline.segmentIndex).toBe(0);
    expect(world.timeline.noBossMiniBossWaitTicks).toBe(0);
    expect(world.timeline.sectorClearGraceTicks).toBe(0);

    // Hold for 25 ticks while mini-boss survives: scroll stays pinned and wait counter climbs deterministically.
    for (let hold = 1; hold <= 25; hold++) {
      stepWorld(world, 0, 0, registry);
      expect(world.timeline.segmentScrollPxFx).toBe(64 * FX_SCALE);
      expect(world.timeline.totalScrollPxFx).toBe(64 * FX_SCALE);
      expect(world.timeline.scrollSpeedFx).toBe(0);
      expect(world.timeline.noBossMiniBossWaitTicks).toBe(hold);
      expect(world.timeline.sectorClearGraceTicks).toBe(0);
    }

    // Mid-hold serialization round-trip preserves `noBossMiniBossWaitTicks` and state hash.
    const holdHash = computeStateHash(world);
    const restoredHold = deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(world))) as unknown);
    expect(restoredHold.timeline.noBossMiniBossWaitTicks).toBe(25);
    expect(computeStateHash(restoredHold)).toBe(holdHash);

    // Destroy the mini-boss; settle its kill on the next tick (a heavy kill: v0.8 D6 2-tick hit-stop follows).
    miniBoss.hpSub = 0;
    stepWorld(world, 0, 0, registry);
    expect(miniBoss.active).toBe(false);
    expect(drainHitStop(world, registry)).toBe(HEAVY_KILL_HITSTOP_TICKS);

    // Seed a stray active enemy bullet AND a distant medal pickup far from the pilot before Stage Clear begins.
    injectLiveEnemyBullet(world, 200 * FX_SCALE, 100 * FX_SCALE);
    expect(countActiveBullets(world)).toBe(1);
    spawnPickup(world, 'medal', 20 * FX_SCALE, 40 * FX_SCALE, 200);
    expect(activePickups(world).length).toBeGreaterThanOrEqual(1);

    // Step 1 tick for stepScrollMap to advance past seg 0, then 1 tick for stepTimeline to enter 180t victory grace.
    stepWorld(world, 0, 0, registry);
    expect(world.timeline.segmentIndex).toBe(1);
    stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);

    expect(world.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(SECTOR_CLEAR_GRACE_TICKS).toBe(180);
    expect(world.timeline.sectorClearInvuln).toBe(true);
    expect(eventsOf(world, 'sector_cleared')).toHaveLength(1);
    // Active enemy bullets are cancelled immediately, weapons & bombs are locked, and pickups start vacuuming.
    expect(countActiveBullets(world)).toBe(0);
    expect(countActivePlayerShots(world)).toBe(0);
    expect(p1.stats.bombsUsed).toBe(0);
    expect(world.pools.pickups.filter((pk) => pk.active).every((pk) => pk.magnetizedBy === 0)).toBe(true);

    // Step through all 180 grace ticks while hammering fire + bomb; track exact `victory_flyoff` grace tick.
    const flyoffGraceTicks: number[] = [];
    for (let g = 0; g < SECTOR_CLEAR_GRACE_TICKS; g++) {
      const graceBefore = world.timeline.sectorClearGraceTicks;
      stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
      expect(countActivePlayerShots(world)).toBe(0);
      expect(p1.stats.bombsUsed).toBe(0);
      if (eventsOf(world, 'victory_flyoff').length > 0) {
        flyoffGraceTicks.push(graceBefore);
      }
    }

    // `victory_flyoff` emitted strictly ONCE at grace tick 40 remaining.
    expect(flyoffGraceTicks).toEqual([40]);
    // Distant pickups were auto-vacuumed and collected during the grace window.
    expect(world.economy.rawMedalsCollected).toBeGreaterThanOrEqual(1);
    expect(activePickups(world)).toHaveLength(0);

    // Stage 1 advanced cleanly to Stage 2 with `stageClearedCleanly === true`:
    //   - Post-stage Refit Bay opened for the no-end-boss stage (odd Classic stage → single Overhaul slot)
    //   - Pilot redeployed cleanly to canonical bottom launch coordinates `(135 px, 300 px)`
    //   - No-hit bonus paid as pure Score (no XP / Salvage purse exists any more)
    expect([world.timeline.sectorId, world.timeline.sectorIndex]).toEqual(['classic_s2', 1]);
    expect(world.timeline.noBossMiniBossWaitTicks).toBe(0);
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.active).toBe(true);
    expect([world.refitOffer.sectorIndex, world.refitOffer.deferredCrateCount, world.refitOffer.pickIndex]).toEqual([0, 0, 1]);
    expect(world.refitOffer.pilots[0].slotQueue).toEqual(['overhaul']);
    expect(world.refitOffer.pilots[0].overhaulOptions).toEqual(buildOverhaulOffer('wpn_spread', 0, CONTENT_REGISTRY));
    expect([p1.x, p1.y]).toEqual([divTrunc(PLAYFIELD_W_FX, 2), 300 * FX_SCALE]);
    expect(world.economy.noHitSectors).toBe(1);
    expect(world.economy.score).toBeGreaterThanOrEqual(15); // s1 clearNoHitBonusScore (+ the vacuumed medal)
    expect(world.economy.bankedRewards).toEqual({ clearedBossIds: [], reachedBossIds: [], trueClear: false });
    // Resolving the bay installs the Overhaul and resumes Stage 2.
    expect(pickRefitOfferForBot(world, registry)).toHaveLength(1);
    expect([world.phase, world.players[0].upgradeMask]).toEqual(['Playing', 1]);
  });

  it('releases a no-end-boss mini-boss hold at the exact 600-tick safety cap and never holds when no mini-boss survives', () => {
    // 1. Live mini-boss exceeds the 600t safety cap: holds through 599, releases at exact 600.
    const cappedRegistry = buildNoBossClassicRegistry(true);
    const capped = makeWorld(cappedRegistry, 'classic_s1', { maxWeaponLevel: 6 });
    for (let t = 0; t < 64; t++) stepWorld(capped, 0, 0, cappedRegistry);
    expect(enemiesOf(capped, 'enemy_classic_heavy_tank')).toHaveLength(1);
    expect(capped.timeline.segmentIndex).toBe(0);

    for (let hold = 1; hold < 600; hold++) {
      stepWorld(capped, 0, 0, cappedRegistry);
    }
    expect(capped.timeline.segmentIndex).toBe(0);
    expect(capped.timeline.scrollSpeedFx).toBe(0);
    expect(capped.timeline.noBossMiniBossWaitTicks).toBe(599);
    expect(capped.timeline.sectorClearGraceTicks).toBe(0);
    expect(enemiesOf(capped, 'enemy_classic_heavy_tank')).toHaveLength(1);

    // 600th hold tick releases the finish-line hold; next tick enters 180t Stage Clear grace.
    stepWorld(capped, 0, 0, cappedRegistry);
    expect(capped.timeline.noBossMiniBossWaitTicks).toBe(600);
    expect(capped.timeline.segmentIndex).toBe(1);
    stepWorld(capped, 0, 0, cappedRegistry);
    expect(capped.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(capped.timeline.sectorClearInvuln).toBe(true);
    expect(eventsOf(capped, 'sector_cleared')).toHaveLength(1);

    // 2. No-end-boss stage with zero surviving mini-bosses transitions immediately at totalScrollPx (0 hold ticks),
    //    and P2-2 freezes `scrollSpeedFx` to 0 so surviving ground units do not slide during Stage Clear grace.
    const immediateRegistry = buildNoBossClassicRegistry(false);
    const immediate = makeWorld(immediateRegistry, 'classic_s1', { maxWeaponLevel: 6 });
    for (let t = 0; t < 64; t++) stepWorld(immediate, 0, 0, immediateRegistry);
    expect(immediate.timeline.segmentIndex).toBe(1);
    expect(immediate.timeline.noBossMiniBossWaitTicks).toBe(0);
    // Spawn a stationary ground unit just before clear grace to prove zero ground slide across frozen terrain.
    spawnEnemyFromEvent(immediate, wave({ enemyId: 'enemy_aa_turret', path: 'scroll_ground', xFracBps: 5_000 }), 0, immediateRegistry);
    const groundUnit = enemiesOf(immediate, 'enemy_aa_turret')[0]!;
    groundUnit.y = 120 * FX_SCALE;
    stepWorld(immediate, 0, 0, immediateRegistry);
    expect(immediate.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(immediate.timeline.scrollSpeedFx).toBe(0);
    expect(groundUnit.y).toBe(120 * FX_SCALE);
    expect(eventsOf(immediate, 'sector_cleared')).toHaveLength(1);
    stepWorld(immediate, 0, 0, immediateRegistry);
    expect(immediate.timeline.scrollSpeedFx).toBe(0);
    expect(groundUnit.y).toBe(120 * FX_SCALE);
  });

  it('oscillates sliding boss weapon pods along an exact fixed-point raised cosine (offsetXFx -> offsetXFx + slideOffsetXFx at half-period -> offsetXFx at full period)', () => {
    const SLIDE_OFFSET_X_FX = -26 * FX_SCALE;
    const SLIDE_PERIOD_TICKS = 240;
    const LEFT_BASE_X_FX = -28 * FX_SCALE;
    const RIGHT_BASE_X_FX = 28 * FX_SCALE;

    // Stationary, non-firing synthetic boss isolating `slideOffsetXFx` / `slidePeriodTicks` math.
    const baseC5 = CONTENT_REGISTRY.bosses.boss_c5_hover_tank;
    const syntheticSlideBoss: BossDef = {
      ...baseC5,
      motion: { kind: 'patrol_sine', amplitudeFx: 0, periodTicks: SLIDE_PERIOD_TICKS },
      parts: [
        {
          id: 'boss_c5_hover_tank_core',
          role: 'core',
          armorGroup: 0,
          maxHpSub: 500_000,
          armorBps: 0,
          hitboxRadiusFx: 16 * FX_SCALE,
          offsetXFx: 0,
          offsetYFx: 0,
          contactDamageSub: 300,
          scoreReward: 18,
          capacitorValue: 70_000,
          attacks: [],
        },
        {
          id: 'boss_c5_hover_tank_pod_l',
          role: 'turret',
          armorGroup: 0,
          maxHpSub: 100_000,
          armorBps: 0,
          hitboxRadiusFx: 12 * FX_SCALE,
          offsetXFx: LEFT_BASE_X_FX,
          offsetYFx: 4 * FX_SCALE,
          slideOffsetXFx: SLIDE_OFFSET_X_FX,
          slidePeriodTicks: SLIDE_PERIOD_TICKS,
          contactDamageSub: 200,
          scoreReward: 2,
          capacitorValue: 24_000,
          attacks: [],
        },
        {
          id: 'boss_c5_hover_tank_pod_r',
          role: 'turret',
          armorGroup: 0,
          maxHpSub: 100_000,
          armorBps: 0,
          hitboxRadiusFx: 12 * FX_SCALE,
          offsetXFx: RIGHT_BASE_X_FX,
          offsetYFx: 4 * FX_SCALE,
          slideOffsetXFx: -SLIDE_OFFSET_X_FX,
          slidePeriodTicks: SLIDE_PERIOD_TICKS,
          contactDamageSub: 200,
          scoreReward: 2,
          capacitorValue: 24_000,
          attacks: [],
        },
      ],
      phases: [
        {
          hpThresholdBps: 10_000,
          coreAttacks: [],
          activePartIds: ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r'],
          spawnEvents: [],
        },
      ],
    };

    const slideSectorId = 'sec_t_slide_boss' as unknown as SectorId;
    const slideSector = sector(
      slideSectorId,
      [{ kind: 'boss', index: 0, bossId: 'boss_c5_hover_tank', entryTicks: 60 }],
      { bossId: 'boss_c5_hover_tank' },
    );
    const registry = buildRegistry({
      sectors: [slideSector],
      sectorOrder: [slideSectorId],
      bosses: { boss_c5_hover_tank: syntheticSlideBoss },
    });

    const runTrace = (): readonly { readonly elapsed: number; readonly leftX: number; readonly rightX: number }[] => {
      const world = makeWorld(registry, slideSectorId);
      spawnBoss(world, 'boss_c5_hover_tank', registry);
      world.boss.entryRemainingTicks = 0;
      world.boss.y = syntheticSlideBoss.hoverYFx;
      const bossX = world.boss.x;

      const podL = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c5_hover_tank_pod_l')!;
      const podR = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c5_hover_tank_pod_r')!;
      expect(podL).toBeDefined();
      expect(podR).toBeDefined();

      // Immediately upon spawn (elapsedTicks === 0): pods sit flush at exact offsetXFx.
      expect(world.boss.elapsedTicks).toBe(0);
      expect([podL.x, podR.x]).toEqual([bossX + LEFT_BASE_X_FX, bossX + RIGHT_BASE_X_FX]);

      const trace: { elapsed: number; leftX: number; rightX: number }[] = [];
      let prevLeftX = podL.x;
      let prevRightX = podR.x;

      for (let elapsed = 0; elapsed <= SLIDE_PERIOD_TICKS; elapsed++) {
        // stepWorld runs stepBossAI (syncing pods for current `elapsedTicks`), then increments `elapsedTicks`.
        expect(world.boss.elapsedTicks).toBe(elapsed);
        stepWorld(world, 0, 0, registry);
        expect(world.boss.x).toBe(bossX);

        const angle = divTrunc((elapsed % SLIDE_PERIOD_TICKS) * 1024, SLIDE_PERIOD_TICKS) & 1023;
        const factorFx = divTrunc(FX_SCALE - fxCos(angle), 2);
        const expectedLeftX = bossX + LEFT_BASE_X_FX + fxMul(SLIDE_OFFSET_X_FX, factorFx);
        const expectedRightX = bossX + RIGHT_BASE_X_FX + fxMul(-SLIDE_OFFSET_X_FX, factorFx);
        expect(podL.x).toBe(expectedLeftX);
        expect(podR.x).toBe(expectedRightX);

        // Monotonic outward glide on [0..120], monotonic retraction on [120..240].
        if (elapsed >= 1 && elapsed <= 120) {
          expect(podL.x).toBeLessThanOrEqual(prevLeftX);
          expect(podR.x).toBeGreaterThanOrEqual(prevRightX);
        } else if (elapsed > 120) {
          expect(podL.x).toBeGreaterThanOrEqual(prevLeftX);
          expect(podR.x).toBeLessThanOrEqual(prevRightX);
        }
        prevLeftX = podL.x;
        prevRightX = podR.x;
        trace.push({ elapsed, leftX: podL.x, rightX: podR.x });
      }

      // Direct `stepBossAI` verification at exact landmark `elapsedTicks` (0, 60, 120, 180, 240).
      for (const [tick, expectedDelta] of [
        [0, 0],
        [60, divTrunc(SLIDE_OFFSET_X_FX, 2)],
        [120, SLIDE_OFFSET_X_FX],
        [180, divTrunc(SLIDE_OFFSET_X_FX, 2)],
        [240, 0],
      ] as const) {
        world.boss.elapsedTicks = tick;
        stepBossAI(world, registry);
        expect(podL.x).toBe(bossX + LEFT_BASE_X_FX + expectedDelta);
        expect(podR.x).toBe(bossX + RIGHT_BASE_X_FX - expectedDelta);
      }

      return trace;
    };

    const traceA = runTrace();
    const traceB = runTrace();
    const centerX = divTrunc(PLAYFIELD_W_FX, 2);

    // Key landmarks: exact base at 0, exact midpoint at 60, exact full extension at 120, exact retraction at 240.
    expect(traceA[0]).toEqual({ elapsed: 0, leftX: centerX + LEFT_BASE_X_FX, rightX: centerX + RIGHT_BASE_X_FX });
    expect(traceA[60]).toEqual({
      elapsed: 60,
      leftX: centerX + LEFT_BASE_X_FX + divTrunc(SLIDE_OFFSET_X_FX, 2),
      rightX: centerX + RIGHT_BASE_X_FX - divTrunc(SLIDE_OFFSET_X_FX, 2),
    });
    expect(traceA[120]).toEqual({
      elapsed: 120,
      leftX: centerX + LEFT_BASE_X_FX + SLIDE_OFFSET_X_FX,
      rightX: centerX + RIGHT_BASE_X_FX - SLIDE_OFFSET_X_FX,
    });
    expect(traceA[240]).toEqual({ elapsed: 240, leftX: centerX + LEFT_BASE_X_FX, rightX: centerX + RIGHT_BASE_X_FX });
    // Pure deterministic fixed-point parity across independent runs.
    expect(traceA).toEqual(traceB);
  });

  it('P1-1: boss_c9_hovercraft_trio keeps core & hull guns 100% locked to hull sockets (separationFx=0, all parts armorGroup=0) while escorts glide in opposing 2D glacial hover arcs over 240t', () => {
    const c9Def = CONTENT_REGISTRY.bosses.boss_c9_hovercraft_trio;
    expect(c9Def.motion.kind).toBe('twin_orbit');
    if (c9Def.motion.kind === 'twin_orbit') {
      expect(c9Def.motion.separationFx).toBe(0);
    }
    for (const part of c9Def.parts) {
      expect(part.armorGroup, part.id).toBe(0);
    }
    const escortLDef = c9Def.parts.find((p) => p.id === 'boss_c9_hovercraft_trio_escort_l')!;
    const escortRDef = c9Def.parts.find((p) => p.id === 'boss_c9_hovercraft_trio_escort_r')!;
    expect([escortLDef.slideOffsetXFx, escortLDef.slideOffsetYFx, escortLDef.slidePeriodTicks]).toEqual([
      -18 * FX_SCALE,
      18 * FX_SCALE,
      240,
    ]);
    expect([
      escortRDef.slideOffsetXFx,
      escortRDef.slideOffsetYFx,
      escortRDef.slidePeriodTicks,
      escortRDef.slidePhaseOffsetTicks,
    ]).toEqual([18 * FX_SCALE, 18 * FX_SCALE, 240, 120]);

    const c9SectorId = 'sec_t_c9' as unknown as SectorId;
    const c9Sector = sector(c9SectorId, [{ kind: 'boss', index: 0, bossId: 'boss_c9_hovercraft_trio', entryTicks: 60 }], {
      bossId: 'boss_c9_hovercraft_trio',
    });
    const registry = buildRegistry({ sectors: [c9Sector], sectorOrder: [c9SectorId] });
    const world = makeWorld(registry, c9SectorId);
    spawnBoss(world, 'boss_c9_hovercraft_trio', registry);
    world.boss.entryRemainingTicks = 0;
    world.boss.y = c9Def.hoverYFx;

    const core = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_core')!;
    const gunL = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_gun_l')!;
    const gunR = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_gun_r')!;
    const escortL = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_escort_l')!;
    const escortR = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_escort_r')!;

    // Step across a full 240-tick opposing 2D glacial hover arc (half-period 120 swaps extended/retracted escorts).
    for (let t = 0; t <= 240; t++) {
      world.boss.elapsedTicks = t;
      stepBossAI(world, registry);
      expect([core.x - world.boss.x, core.y - world.boss.y], `core drift at t=${t}`).toEqual([0, 6 * FX_SCALE]);
      expect([gunL.x - world.boss.x, gunL.y - world.boss.y], `gunL drift at t=${t}`).toEqual([-22 * FX_SCALE, -30 * FX_SCALE]);
      expect([gunR.x - world.boss.x, gunR.y - world.boss.y], `gunR drift at t=${t}`).toEqual([22 * FX_SCALE, -30 * FX_SCALE]);
      if (t === 120) {
        expect([escortL.x - world.boss.x, escortL.y - world.boss.y]).toEqual([-90 * FX_SCALE, 32 * FX_SCALE]);
        expect([escortR.x - world.boss.x, escortR.y - world.boss.y]).toEqual([72 * FX_SCALE, 14 * FX_SCALE]);
      } else if (t === 240) {
        expect([escortL.x - world.boss.x, escortL.y - world.boss.y]).toEqual([-72 * FX_SCALE, 14 * FX_SCALE]);
        expect([escortR.x - world.boss.x, escortR.y - world.boss.y]).toEqual([90 * FX_SCALE, 32 * FX_SCALE]);
      }
    }

    // Phase 2 transition keeps core & hull guns locked with ZERO 1-tick snap.
    core.hpSub = divTrunc(core.maxHpSub, 4);
    stepBossAI(world, registry);
    expect(world.boss.phaseIndex).toBe(1);
    expect([core.x - world.boss.x, core.y - world.boss.y]).toEqual([0, 6 * FX_SCALE]);
    expect([gunL.x - world.boss.x, gunL.y - world.boss.y]).toEqual([-22 * FX_SCALE, -30 * FX_SCALE]);
    expect([gunR.x - world.boss.x, gunR.y - world.boss.y]).toEqual([22 * FX_SCALE, -30 * FX_SCALE]);
  });

  it('Council P1-boss-entry: vertically-sliding parts (C4 gun_car, C7 wings, C9 escorts) stay locked to their hull during fly-in (never pinned at y=0) & negative phase offsets normalize cleanly', () => {
    for (const [bossId, partId] of [
      ['boss_c4_rail_dome', 'boss_c4_rail_dome_gun_car'],
      ['boss_c7_bomber_trio', 'boss_c7_bomber_trio_wing_l'],
      ['boss_c7_bomber_trio', 'boss_c7_bomber_trio_wing_r'],
      ['boss_c9_hovercraft_trio', 'boss_c9_hovercraft_trio_escort_l'],
      ['boss_c9_hovercraft_trio', 'boss_c9_hovercraft_trio_escort_r'],
    ] as const) {
      const secId = `sec_t_entry_${bossId}_${partId}` as unknown as SectorId;
      const reg = buildRegistry({
        sectors: [sector(secId, [{ kind: 'boss', index: 0, bossId, entryTicks: 60 }], { bossId })],
        sectorOrder: [secId],
      });
      const world = makeWorld(reg, secId);
      spawnBoss(world, bossId, reg);
      const bossDef = reg.bosses[bossId];
      const partDef = bossDef.parts.find((p) => p.id === partId)!;
      const partSlot = world.pools.enemies.find((e) => e.active && e.bossPartId === partId)!;

      // On tick 1 of entry (boss starts at y = -48 px), vertically-sliding parts stay above y=0 with their hull!
      stepBossAI(world, reg);
      expect(world.boss.y, `${bossId} boss still entering`).toBeLessThan(0);
      expect(partSlot.y, `${bossId}/${partId} not pinned at y=0 during entry`).toBeLessThan(0);
      // Compute exact expected Y offset at elapsedTicks === 0
      const period = partDef.slidePeriodTicks!;
      const phase = (((partDef.slidePhaseOffsetTicks ?? 0) % period) + period) % period;
      const expectedDy = partDef.offsetYFx + (phase === period / 2 ? (partDef.slideOffsetYFx ?? 0) : 0);
      expect(partSlot.y - world.boss.y, `${bossId}/${partId} exact entry relative Y`).toBe(expectedDy);
    }

    // Negative slidePhaseOffsetTicks normalizes identically to equivalent positive phase offset.
    const baseC9 = CONTENT_REGISTRY.bosses.boss_c9_hovercraft_trio;
    const negBoss: BossDef = {
      ...baseC9,
      id: 'boss_t_phase_neg' as BossId,
      parts: baseC9.parts.map((p) =>
        p.id === 'boss_c9_hovercraft_trio_escort_l' ? { ...p, slidePhaseOffsetTicks: -60 } : p,
      ),
    };
    const equivBoss: BossDef = {
      ...baseC9,
      id: 'boss_t_phase_eq' as BossId,
      parts: baseC9.parts.map((p) =>
        p.id === 'boss_c9_hovercraft_trio_escort_l' ? { ...p, slidePhaseOffsetTicks: 180 } : p,
      ),
    };
    const secNeg = 'sec_t_phase_neg' as unknown as SectorId;
    const secEq = 'sec_t_phase_eq' as unknown as SectorId;
    const reg = buildRegistry({
      bosses: { [negBoss.id]: negBoss, [equivBoss.id]: equivBoss },
      sectors: [
        sector(secNeg, [{ kind: 'boss', index: 0, bossId: negBoss.id, entryTicks: 60 }], { bossId: negBoss.id }),
        sector(secEq, [{ kind: 'boss', index: 0, bossId: equivBoss.id, entryTicks: 60 }], { bossId: equivBoss.id }),
      ],
      sectorOrder: [secNeg, secEq],
    });
    const wNeg = makeWorld(reg, secNeg);
    const wEq = makeWorld(reg, secEq);
    spawnBoss(wNeg, negBoss.id, reg);
    spawnBoss(wEq, equivBoss.id, reg);
    wNeg.boss.entryRemainingTicks = 0;
    wEq.boss.entryRemainingTicks = 0;
    wNeg.boss.y = negBoss.hoverYFx;
    wEq.boss.y = equivBoss.hoverYFx;
    const pNeg = wNeg.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_escort_l')!;
    const pEq = wEq.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_c9_hovercraft_trio_escort_l')!;
    for (let t = 0; t <= 240; t += 15) {
      wNeg.boss.elapsedTicks = t;
      wEq.boss.elapsedTicks = t;
      stepBossAI(wNeg, reg);
      stepBossAI(wEq, reg);
      expect([pNeg.x, pNeg.y], `phase parity at t=${t}`).toEqual([pEq.x, pEq.y]);
    }
  });

  it('P2-1: boss_armor_broken only emits when the cleared armorGroup actually guards a core part (C3 hatch / C10 quad in armorGroup 1 stay silent)', () => {
    for (const [bossId, group1PartId] of [
      ['boss_c3_battleship', 'boss_c3_battleship_hatch'],
      ['boss_c10_mega_fortress', 'boss_c10_mega_fortress_quad'],
    ] as const) {
      const secId = `sec_t_p21_${bossId}` as unknown as SectorId;
      const reg = buildRegistry({
        sectors: [sector(secId, [{ kind: 'boss', index: 0, bossId, entryTicks: 60 }], { bossId })],
        sectorOrder: [secId],
      });
      const world = makeWorld(reg, secId);
      spawnBoss(world, bossId, reg);

      // Destroy standalone armorGroup: 1 part while armorGroup: 0 core guards are still alive -> ZERO boss_armor_broken!
      const g1Part = world.pools.enemies.find((e) => e.active && e.bossPartId === group1PartId)!;
      expect(g1Part).toBeDefined();
      expect(g1Part.stateParam).toBe(1);
      g1Part.hpSub = 0;
      clearEvents(world.events);
      settleDeaths(world, reg);
      expect(eventsOf(world, 'boss_hardpoint_destroyed')).toHaveLength(1);
      expect(eventsOf(world, 'boss_armor_broken'), `${bossId} armorGroup 1 should not emit boss_armor_broken`).toHaveLength(0);

      // Destroy all armorGroup: 0 hardpoints -> emits boss_armor_broken strictly once for group 0!
      for (const e of world.pools.enemies) {
        if (e.active && e.bossPartId !== null && e.stateParam === 0 && e.uid !== world.boss.coreUid) {
          e.hpSub = 0;
        }
      }
      clearEvents(world.events);
      settleDeaths(world, reg);
      const broken = eventsOf(world, 'boss_armor_broken');
      expect(broken, `${bossId} armorGroup 0 emits boss_armor_broken`).toHaveLength(1);
      expect(broken[0]!.value).toBe(0);
    }
  });

  it('P2-4: clearing a final no-end-boss campaign stage awards Full-Clear Bonus & sets trueClear = true', () => {
    const finalNoBossId = 'sec_t_final_noboss' as unknown as SectorId;
    const finalNoBoss = sector(
      finalNoBossId,
      [{ kind: 'scroll_map', index: 0, totalScrollPx: 16, scrollSpeedFx: 256, events: [] }],
      { bossId: null, clearNoHitBonusScore: 0, clearXpReward: 100 },
    );
    const registry = buildRegistry({ sectors: [finalNoBoss], sectorOrder: [finalNoBossId] });
    const world = makeWorld(registry, finalNoBossId, { runKind: 'campaign', rewardsEnabled: true, fullClearEligible: true });

    for (let t = 0; t < 300 && world.phase === 'Playing'; t++) {
      stepWorld(world, 0, 0, registry);
    }
    expect(world.phase).toBe('Victory');
    expect([world.economy.trueClear, world.economy.bankedRewards.trueClear]).toEqual([true, true]);
    expect(world.economy.bankedRewards).toEqual({ clearedBossIds: [], reachedBossIds: [], trueClear: true });
    // The Full-Clear Bonus is pure Score through the sortie multiplier (no banked Salvage purse).
    expect(computeSortieMultiplierBps(world, registry)).toBe(BPS_ONE);
    expect(world.economy.score).toBe(500);
    expect(world.refitOffer).toEqual(createEmptyRefitOfferState());
  });
});


/* ------------------------------------------------------------------ */
/* v0.8 re-freeze R1: spawn lead-in, sprite-sized cull margins, emitters */
/* ------------------------------------------------------------------ */

describe('v0.8 R1 — spawn lead-in, sprite-sized cull margins & per-emitter origins', () => {
  const T_LEAD = 'sec_3_foundry_rail' as SectorId;
  const AUTHORED_TICK = 300;
  function leadRegistry(artExtents: boolean, events: readonly SpawnEventDef[]): ContentRegistry {
    return buildRegistry({
      sectors: [sector(T_LEAD, [{ kind: 'fixed_set_piece', index: 0, durationTicks: 900, scrollSpeedFx: 256, events }])],
      sectorOrder: [T_LEAD],
      artExtents,
    });
  }
  const destroyerWave = [wave({ enemyId: 'enemy_destroyer', atTick: AUTHORED_TICK, xFracBps: 5_000, path: 'sea_drift' })];

  it('dispatches a large hull early from fully off-screen and lands it on the authored point and tick unchanged', () => {
    const art = leadRegistry(true, destroyerWave);
    const plain = leadRegistry(false, destroyerWave);
    const def = art.enemies.enemy_destroyer;
    const a = makeWorld(art, T_LEAD);
    const b = makeWorld(plain, T_LEAD);
    let firstSeen = -1;
    for (let t = 0; t < AUTHORED_TICK + 120; t++) {
      stepWorld(a, 0, 0, art);
      stepWorld(b, 0, 0, plain);
      const ea = enemiesOf(a, 'enemy_destroyer')[0];
      if (ea !== undefined && firstSeen < 0) {
        firstSeen = a.tick;
        // Dispatched with its whole drawn box (sprite + shadow) above the top edge (it has slid once this tick).
        expect(ea.y - ea.leadInDyFx + def.visHalfHFx!).toBeLessThan(0);
        expect(a.tick - 1 + ea.leadInTicks + 1).toBe(AUTHORED_TICK);
        expect(ea.leadInTicks).toBeGreaterThan(0);
        expect(ea.ageTicks).toBe(0);
      }
      const eb = enemiesOf(b, 'enemy_destroyer')[0];
      if (eb !== undefined) {
        // From the authored spawn on, the lead-in hull is in exactly the state of a plain spawn.
        expect(ea, `tick ${a.tick}`).toBeDefined();
        expect([ea!.x, ea!.y, ea!.vx, ea!.vy, ea!.ageTicks, ea!.leadInTicks, [...ea!.attackTimers]]).toEqual([eb.x, eb.y, eb.vx, eb.vy, eb.ageTicks, 0, [...eb.attackTimers]]);
      }
    }
    expect(firstSeen).toBeGreaterThan(0);
    expect(firstSeen).toBeLessThan(AUTHORED_TICK);
  });

  it('keeps a large hull alive until its whole drawn box has left the field (no pop-out)', () => {
    const registry = leadRegistry(true, []);
    const world = makeWorld(registry, T_LEAD);
    const def = registry.enemies.enemy_heavy_cruiser;
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_heavy_cruiser', path: 'sea_drift' }), 0, registry);
    const e = enemiesOf(world, 'enemy_heavy_cruiser')[0]!;
    e.ageTicks = 300;
    // 41 px past the bottom edge: the old fixed 40 px margin would cull it, its 100+ px stern is still on screen.
    e.y = PLAYFIELD_H_FX + 41 * FX_SCALE;
    e.vy = 0;
    world.timeline.scrollSpeedFx = 0;
    stepMotionAndEnemyAI(world, registry, getLiveOverhaulContext(world, registry));
    expect(e.active).toBe(true);
    e.y = PLAYFIELD_H_FX + def.visHalfHFx! + 3 * FX_SCALE;
    stepMotionAndEnemyAI(world, registry, getLiveOverhaulContext(world, registry));
    expect(e.active).toBe(false);
  });

  it('fires each volley from a drawn muzzle, alternating between two, with an on-screen hull-centre fallback', () => {
    const registry = leadRegistry(false, []);
    const world = makeWorld(registry, T_LEAD);
    const def = registry.enemies.enemy_sky_frigate;
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_sky_frigate', path: 'hover_then_leave' }), 0, registry);
    const e = enemiesOf(world, 'enemy_sky_frigate')[0]!;
    world.players[0]!.y = PLAYFIELD_H_FX - 20 * FX_SCALE;
    const origins: [number, number][] = [];
    for (let volley = 0; volley < 3; volley++) {
      e.x = 135 * FX_SCALE;
      e.y = 120 * FX_SCALE;
      e.vx = 0;
      e.vy = 0;
      e.ageTicks = 10;
      e.attackTimers[0] = 999;
      e.attackTimers[1] = 1;
      for (const b of world.pools.enemyBullets) b.active = false;
      stepMotionAndEnemyAI(world, registry, getLiveOverhaulContext(world, registry));
      const rocket = world.pools.enemyBullets.find((b) => b.active);
      expect(rocket, `volley ${volley}`).toBeDefined();
      origins.push([rocket!.x - rocket!.vx - e.x, rocket!.y - rocket!.vy - e.y]);
    }
    const sockets = def.attacks[1]!.emitters!.map((m) => [m.xFx, m.yFx]);
    expect(origins).toEqual([sockets[0], sockets[1], sockets[0]]);
  });
});
