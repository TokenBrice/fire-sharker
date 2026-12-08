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
 *    cascade on hull death, same-tick Inferno death-AoE settlement)
 *  - Schema round-trip (clone / serialize / deserialize / hash) plus pre-field v0.5 snapshot compatibility
 *  - Classic 10-stage campaign advancement through `resolveCampaignOrder` with Hammer #1 / #2 pacing, Act salvage
 *    scaling and campaign-aware finality / contracts
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_FLIGHT_PATHS, resolveFlightPath, type SplinePathDef } from '@content/flightPaths';
import { CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import {
  resolveCampaignOrder,
  resolveSectorDef,
  type BossDef,
  type BossId,
  type CampaignSectorId,
  type ClassicSectorId,
  type ContractId,
  type ContentRegistry,
  type ResolvedPilotLoadout,
  type RunRules,
  type ScrollSpawnEventDef,
  type SectorDef,
  type SectorId,
  type SectorTakeoffIntroDef,
  type SpawnEventDef,
} from '@content/types';
import {
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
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
import { ENEMY_DEFAULTS, allocEnemyBullet, freeSlot, type EnemySlot } from '@sim/state/pools';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  restoreWorldState,
  serializeWorldState,
  type WorldState,
} from '@sim/state/world';
import { spawnBoss, stepBossAI } from '@sim/systems/boss';
import { stepCollisionsShatterAndBeacons, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { bankCurrentSectorRewards, computeSortieMultiplierBps, evaluateArmedContract, spawnPickup } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { applyRetrofitCommand, postBossDraftKindForSector } from '@sim/systems/progression';
import { initSectorTimeline, registerFormationMember, recordFormationKill, spawnEnemyFromEvent, stepTimeline } from '@sim/systems/timeline';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const { contentHash: _prodHash, ...PROD_BASE } = CONTENT_REGISTRY;
/** Production content minus the built-in Classic overlay, so local registries opt into it explicitly. */
const { classicSectors: _prodClassicSectors, classicSectorOrder: _prodClassicOrder, ...BASE_WITHOUT_CLASSIC } = PROD_BASE;

const T_SPLINE = 'sec_t_spline' as unknown as SectorId;
const T_FORMATION = 'sec_t_formation' as unknown as SectorId;
const T_SCROLL_MAP = 'sec_t_scroll_map' as unknown as SectorId;
const T_TURRETS = 'sec_t_turrets' as unknown as SectorId;
const T_ROUNDTRIP = 'sec_t_roundtrip' as unknown as SectorId;

const TEMPLATE: SectorDef = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills;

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
  readonly classic?: {
    readonly sectors: Readonly<Record<ClassicSectorId, SectorDef<ClassicSectorId>>>;
    readonly order: readonly ClassicSectorId[];
  };
}

function buildRegistry(spec: RegistrySpec): ContentRegistry {
  const sectors = { ...PROD_BASE.sectors } as Record<string, SectorDef>;
  for (const def of spec.sectors) sectors[def.id] = def;
  const bosses = spec.bosses !== undefined ? ({ ...PROD_BASE.bosses, ...spec.bosses } as ContentRegistry['bosses']) : PROD_BASE.bosses;
  const base: Omit<ContentRegistry, 'contentHash'> = {
    ...BASE_WITHOUT_CLASSIC,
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

const LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  shieldCore: null,
  wingman: null,
  ordnance: null,
  avionics: null,
  weaponMasteryBps: 0,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 0,
  maxShieldCharges: 1,
  startingBombs: 1,
  maxBombs: 2,
  moveSpeedFx: 640,
  focusSpeedFx: 256,
  swapRampTicks: 15,
  avionicsCooldownTicks: 300,
  bombBossDamageCapSub: BOMB_BOSS_DAMAGE_CAP_SUB,
  empBulletCap: BOMB_EMP_MAX_BULLETS,
  flags: 0,
};

function makeWorld(registry: ContentRegistry, sectorId: CampaignSectorId, rules: Partial<RunRules> = {}): WorldState {
  const world = createWorldState({
    contentHash: registry.contentHash,
    runSeed: 7,
    mode: 'solo',
    sectorId,
    sectorIndex: 0,
    loadouts: [LOADOUT, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules,
  });
  initSectorTimeline(world, sectorId, 0, registry);
  return world;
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
  stepPlayerDamageAndKills(world, registry);
}

/** Advances pure motion / enemy AI by `ticks` steps (no timeline, no collisions). */
function stepMotion(world: WorldState, registry: ContentRegistry, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepMotionAndEnemyAI(world, registry);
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
      for (let i = 0; i < ticks; i++) stepMotionAndEnemyAI(world, SPLINE_REGISTRY);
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
      for (let i = 0; i < ticks; i++) stepMotionAndEnemyAI(world, SPLINE_REGISTRY);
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
      stepMotionAndEnemyAI(world, bare);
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
      stepMotionAndEnemyAI(a, SPLINE_REGISTRY);
      stepMotionAndEnemyAI(b, SPLINE_REGISTRY);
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
    const radius = CONTENT_REGISTRY.enemies.enemy_scout_fighter.hitboxRadiusFx; // 9 px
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
    expect(spawn('custom:0', -512, 1)).toEqual([-8 * FX_SCALE - 512, 60 * FX_SCALE]);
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
    const mult = computeSortieMultiplierBps(world);
    const scoutScore = CONTENT_REGISTRY.enemies.enemy_scout_fighter.score;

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
    stepMotionAndEnemyAI(world, FORMATION_REGISTRY);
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
    stepMotionAndEnemyAI(late, FORMATION_REGISTRY);
    settleDeaths(late, FORMATION_REGISTRY);
    expect(eventsOf(late, 'squadron_wiped')).toHaveLength(0);
    expect(late.economy.score).toBe(lateBefore + 3 * scaleBps(CONTENT_REGISTRY.enemies.enemy_scout_fighter.score, computeSortieMultiplierBps(late)));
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
    const mult = computeSortieMultiplierBps(world);
    let before = world.economy.score;
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(world.economy.score).toBe(before + scaleBps(scout.score, mult));
    expect(formationOf(world, 11)).toEqual({ id: 11, spawned: 1, remaining: 0, killedByPlayer: 1, totalExpected: 2 });
    stepTimelineTicks(world, registry, 100);
    expect(formationOf(world, 11)).toEqual({ id: 11, spawned: 2, remaining: 1, killedByPlayer: 1, totalExpected: 2 });
    const second = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    second.hpSub = 0;
    clearEvents(world.events);
    before = world.economy.score;
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(1);
    expect(world.economy.score).toBe(before + scaleBps(scout.score + SQUADRON_WIPE_BONUS_SCORE, mult));
    expect(activePickups(world)).toEqual([{ kind: 'power', x: second.x, y: second.y }]);
    expect(formationOf(world, 11)).toBeNull();

    // Member #1 escaping alive disqualifies the squadron even before #2 has spawned.
    const escaped = makeWorld(registry, T_FORMATION);
    stepTimelineTicks(escaped, registry, 1);
    const escapee = enemiesOf(escaped, 'enemy_scout_fighter')[0]!;
    escapee.y = PLAYFIELD_H_FX + 30_000;
    escapee.ageTicks = 300;
    stepMotionAndEnemyAI(escaped, registry);
    expect(escapee.active).toBe(false);
    expect(formationOf(escaped, 11)).toEqual({ id: 11, spawned: 1, remaining: 0, killedByPlayer: 0, totalExpected: 2 });
    stepTimelineTicks(escaped, registry, 100);
    expect(formationOf(escaped, 11)).toEqual({ id: 11, spawned: 2, remaining: 1, killedByPlayer: 0, totalExpected: 2 });
    enemiesOf(escaped, 'enemy_scout_fighter')[0]!.hpSub = 0;
    clearEvents(escaped.events);
    before = escaped.economy.score;
    settleDeaths(escaped, registry);
    expect(eventsOf(escaped, 'squadron_wiped')).toHaveLength(0);
    expect(escaped.economy.score).toBe(before + scaleBps(scout.score, computeSortieMultiplierBps(escaped)));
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
    expect(world.economy.score).toBe(before + scaleBps(CONTENT_REGISTRY.enemies.enemy_scout_fighter.score, computeSortieMultiplierBps(world)));
    expect(formationOf(world, 21)).toBeNull();

    // Member 0 itself dropped (pool full on tick 0): the later members never open a partial tail slot.
    const tail = makeWorld(registry, T_FORMATION);
    fillPoolExcept(tail, 0);
    stepTimeline(tail, registry);
    expect(enemiesOf(tail, 'enemy_scout_fighter')).toHaveLength(0);
    expect(formationOf(tail, 21)).toBeNull();
    releaseDummies(tail);
    stepTimelineTicks(tail, registry, 20);
    const late = enemiesOf(tail, 'enemy_scout_fighter');
    expect(late).toHaveLength(2);
    expect(late.every((e) => e.formationId === 0)).toBe(true);
    expect(formationOf(tail, 21)).toBeNull();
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
    const mult = computeSortieMultiplierBps(world);
    const before = world.economy.score;
    for (const m of members) m.hpSub = 0;
    clearEvents(world.events);
    settleDeaths(world, registry);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength(0);
    expect(world.economy.score).toBe(before + 3 * scaleBps(scout.score, mult));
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
    expect(world.economy.score).toBe(before + scaleBps(CONTENT_REGISTRY.enemies.enemy_scout_fighter.score, computeSortieMultiplierBps(world)));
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
      stepMotionAndEnemyAI(world, SPLINE_REGISTRY);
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
      stepMotionAndEnemyAI(pinned, SPLINE_REGISTRY);
    }
    expect([climber.active, climber.ageTicks, climber.vy < 0]).toEqual([true, 180, true]);
    climber.y = 417 * FX_SCALE;
    stepMotionAndEnemyAI(pinned, SPLINE_REGISTRY);
    expect(climber.active).toBe(false);

    // Non-spline enemies keep the unconditional bottom-edge cull.
    const plain = makeWorld(SPLINE_REGISTRY, T_SPLINE);
    spawnEnemyFromEvent(plain, wave({ enemyId: 'enemy_scout_fighter', path: 'straight', entryOffsetFx: -417 * FX_SCALE }), 0, SPLINE_REGISTRY);
    const diver = enemiesOf(plain, 'enemy_scout_fighter')[0]!;
    expect(diver.y).toBe(417 * FX_SCALE);
    stepMotionAndEnemyAI(plain, SPLINE_REGISTRY);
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
      stepMotionAndEnemyAI(held, SPLINE_REGISTRY);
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
      stepMotionAndEnemyAI(frozen, SPLINE_REGISTRY);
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
    expect([turrets[0]!.score, turrets[0]!.salvageValue, turrets[1]!.attackTimers[0]]).toEqual([TURRET.score, TURRET.salvageValue, TURRET.attacks[0]!.firstShotDelayTicks]);
  });

  it('locks every turret to the living hull each tick and never culls an off-screen mount while the hull is on the field', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    // Pin the terrain scroll so the hull parks at y = 0 with its high mount hovering above the top edge.
    world.timeline.scrollSpeedFx = 0;
    for (let tick = 0; tick < 120; tick++) {
      stepMotionAndEnemyAI(world, TURRET_REGISTRY);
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
    for (let tick = 0; tick < 40; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY);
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
      stepMotionAndEnemyAI(world, TURRET_REGISTRY);
      ticks += 1;
    }
    expect(parent.active).toBe(false);
    expect(turrets.every((turret) => !turret.active)).toBe(true);
    expect(enemiesOf(world, 'enemy_heavy_turret')).toHaveLength(0);
  });

  it('lets each turret be destroyed individually for its own score and Salvage while the hull keeps fighting', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    for (let tick = 0; tick < 40; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY);

    clearEvents(world.events);
    const scoreBefore = world.economy.score;
    const salvageBefore = world.economy.currentSectorSalvage;
    turrets[0]!.hpSub = 0;
    settleDeaths(world, TURRET_REGISTRY);
    expect(turrets[0]!.active).toBe(false);
    expect([parent.active, turrets[1]!.active]).toEqual([true, true]);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(TURRET.score, computeSortieMultiplierBps(world)));
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore + TURRET.salvageValue);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    const destroyed = eventsOf(world, 'enemy_destroyed');
    expect(destroyed).toHaveLength(1);
    expect([destroyed[0]!.size, destroyed[0]!.kind]).toEqual([TURRET.explosionSize, 'ground']);
    expect(activePickups(world)).toHaveLength(TURRET.medalCount ?? 0);

    // The surviving mount stays welded to the hull afterwards.
    for (let tick = 0; tick < 10; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY);
    expect([turrets[1]!.active, turrets[1]!.parentEnemyUid]).toEqual([true, parent.uid]);
    expect([turrets[1]!.x, turrets[1]!.y]).toEqual([parent.x + 6_144, parent.y + 1_024]);
  });

  it('cascade-destroys every living mount when the hull dies first (score, Salvage, drops, explosion; never double-counted)', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    for (let tick = 0; tick < 10; tick++) stepMotionAndEnemyAI(world, TURRET_REGISTRY);

    clearEvents(world.events);
    const scoreBefore = world.economy.score;
    const salvageBefore = world.economy.currentSectorSalvage;
    parent.hpSub = 0;
    settleDeaths(world, TURRET_REGISTRY);
    expect([parent.active, ...turrets.map((turret) => turret.active)]).toEqual([false, false, false]);
    expect(activeEnemies(world)).toHaveLength(0);
    const mult = computeSortieMultiplierBps(world);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(LANDSHIP.score + 2 * TURRET.score, mult));
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore + LANDSHIP.salvageValue + 2 * TURRET.salvageValue);
    const destroyed = eventsOf(world, 'enemy_destroyed');
    expect(destroyed).toHaveLength(3);
    expect(destroyed.map((e) => e.size).sort()).toEqual(['large', 'medium', 'medium']);
    expect(eventsOf(world, 'squadron_wiped')).toHaveLength(0);
    expect(eventsOf(world, 'boss_hardpoint_destroyed')).toHaveLength(0);
    expect(activePickups(world)).toHaveLength((LANDSHIP.medalCount ?? 0) + 2 * (TURRET.medalCount ?? 0));
    expect(world.boss.destroyedHardpoints).toBe(0);

    // Already-settled: a second pass pays nothing more.
    const scoreAfter = world.economy.score;
    settleDeaths(world, TURRET_REGISTRY);
    expect(world.economy.score).toBe(scoreAfter);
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
    const mult = computeSortieMultiplierBps(world);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(LANDSHIP.score + 2 * TURRET.score, mult));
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
      stepMotionAndEnemyAI(world, TURRET_REGISTRY);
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
    stepMotionAndEnemyAI(world, TURRET_REGISTRY);
    expect([parent.active, turret.active]).toEqual([false, false]);
    expect(countActiveBullets(world)).toBe(0);
    expect(enemiesOf(world, 'enemy_heavy_turret')).toHaveLength(0);
  });

  it("propagates the hull's coopOnly pressure flag (zero Salvage / Capacitor) and its flight path onto every mount", () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_heavy_landship', path: 'scroll_ground', coopOnly: true, linkedTurrets: [{ offsetXFx: 6_144, offsetYFx: 1_024 }] }), 0, TURRET_REGISTRY);
    const parent = enemiesOf(world, 'enemy_heavy_landship')[0]!;
    const turret = enemiesOf(world, 'enemy_heavy_turret')[0]!;
    expect(parent.coopOnly).toBe(true);
    expect([turret.coopOnly, turret.salvageValue, turret.capacitorValue, turret.path]).toEqual([true, 0, 0, 'scroll_ground']);
    // A spline hull's mount inherits the spline path (its motion stays welded, never re-stepped).
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'spline', splineId: 'sweep_right_wave', xFracBps: -1, linkedTurrets: [{ offsetXFx: 0, offsetYFx: 0 }] }), 0, TURRET_REGISTRY);
    const splineMount = enemiesOf(world, 'enemy_heavy_turret')[1]!;
    expect([splineMount.path, splineMount.layer]).toEqual(['spline', 'air']);

    // The pressure hull's cascade pays score but zero Salvage for hull and mounts alike.
    const salvageBefore = world.economy.currentSectorSalvage;
    const scoreBefore = world.economy.score;
    parent.hpSub = 0;
    settleDeaths(world, TURRET_REGISTRY);
    expect([parent.active, turret.active]).toEqual([false, false]);
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(LANDSHIP.score + TURRET.score, computeSortieMultiplierBps(world)));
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

  it('settles a lower-index hull killed by an Inferno death-AoE on the same tick, cascading its mounts (never a zombie)', () => {
    const world = makeWorld(TURRET_REGISTRY, T_TURRETS);
    const { parent, turrets } = spawnLandship(world);
    // The dying burner spawns AFTER the hull, so a single ordered pass has already gone past the hull's index.
    spawnEnemyFromEvent(world, wave({ enemyId: 'enemy_scout_fighter', path: 'straight' }), 0, TURRET_REGISTRY);
    const burner = enemiesOf(world, 'enemy_scout_fighter')[0]!;
    expect(world.pools.enemies.indexOf(burner)).toBeGreaterThan(world.pools.enemies.indexOf(parent));
    world.players[0]!.boons.push({ boonId: 'boon_inferno_scorched_detonation', rank: 1, rarity: 'common' });
    burner.x = parent.x;
    burner.y = parent.y;
    burner.burnTicks = 10;
    burner.hpSub = 0;
    // The hull survives the burner's own death but not the 1,800 SubHp blast (2,000 armor bps -> 1,440).
    parent.hpSub = 1_000;
    clearEvents(world.events);
    const scoreBefore = world.economy.score;
    const salvageBefore = world.economy.currentSectorSalvage;
    settleDeaths(world, TURRET_REGISTRY);
    expect(activeEnemies(world)).toHaveLength(0);
    expect([parent.active, burner.active, ...turrets.map((t) => t.active)]).toEqual([false, false, false, false]);
    const mult = computeSortieMultiplierBps(world);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(LANDSHIP.score + 2 * TURRET.score + CONTENT_REGISTRY.enemies.enemy_scout_fighter.score, mult));
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore + LANDSHIP.salvageValue + 2 * TURRET.salvageValue + CONTENT_REGISTRY.enemies.enemy_scout_fighter.salvageValue);
    expect(eventsOf(world, 'enemy_destroyed').map((e) => e.size).sort()).toEqual(['large', 'medium', 'medium', 'small']);
    expect(eventsOf(world, 'aoe_pulse')).toHaveLength(1);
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
  it('keeps SIM_SCHEMA_VERSION at 5 with every Wave 2A field defaulted and registered in the schema', () => {
    expect(SIM_SCHEMA_VERSION).toBe(5);
    for (const field of NEW_ENEMY_FIELDS) {
      expect(Object.prototype.hasOwnProperty.call(ENEMY_DEFAULTS, field)).toBe(true);
    }
    expect(Object.keys(ENEMY_DEFAULTS).slice(-NEW_ENEMY_FIELDS.length)).toEqual(NEW_ENEMY_FIELDS);
    const world = makeWorld(ROUNDTRIP_REGISTRY, T_ROUNDTRIP);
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

  it('restores pre-field v0.5 snapshots (schemaVersion 5, no Wave 2A fields) onto the declared defaults', () => {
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
      row[1] = row[1]!.slice(0, row[1]!.length - NEW_ENEMY_FIELDS.length);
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
    const run = createWorldState({
      contentHash: CLASSIC_REGISTRY.contentHash,
      runSeed: 11,
      mode: 'solo',
      sectorId: 'classic_s1',
      sectorIndex: 0,
      loadouts: [LOADOUT, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { maxWeaponLevel: 6 },
    });
    initSectorTimeline(run, 'classic_s1', 0, CLASSIC_REGISTRY);
    expect(run.timeline.sectorStartScrollPxFx).toBe(0);
    for (let guard = 0; guard < 5_000 && run.timeline.sectorIndex === 0; guard++) {
      if (run.boss.active) defeatActiveBoss(run, CLASSIC_REGISTRY);
      else stepWorld(run, 0, 0, CLASSIC_REGISTRY);
    }
    expect([run.timeline.sectorId, run.timeline.sectorIndex]).toEqual(['classic_s2', 1]);
    const stage2Start = run.timeline.sectorStartScrollPxFx;
    expect(stage2Start).toBeGreaterThan(0);
    expect(run.timeline.sectorStartScrollPxFx).toBe(run.timeline.totalScrollPxFx);
    const runHash = computeStateHash(run);
    const runRestored = deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(run))) as unknown);
    expect([runRestored.timeline.sectorStartScrollPxFx, computeStateHash(runRestored)]).toEqual([stage2Start, runHash]);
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

/** Classic Act I / II / III Salvage multipliers, mirroring `ACT_SALVAGE_BPS` in the Classic campaign builder. */
const CLASSIC_ACT_SALVAGE_BPS = [10_000, 13_000, 16_000] as const;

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
    actSalvageBps: CLASSIC_ACT_SALVAGE_BPS[actIndex - 1]!,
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

  it('paces post-boss drafts: core keeps Hammer #1 after S1 / Hammer #2 after S4; Classic lands them after Stage 2 / Stage 6', () => {
    const core = [0, 1, 2, 3, 4, 5].map((i) => postBossDraftKindForSector(i));
    expect(core).toEqual(['hammer_1', 'boon', 'boon', 'hammer_2', 'boon', 'boon']);
    const classic = CLASSIC_ORDER.map((_, i) => postBossDraftKindForSector(i, true));
    expect(classic).toEqual(['boon', 'hammer_1', 'boon', 'boon', 'boon', 'hammer_2', 'boon', 'boon', 'boon', 'boon']);
  });

  it('advances classic_s1 -> classic_s2 -> ... -> classic_s10 -> Victory through resolveCampaignOrder', () => {
    const world = createWorldState({
      contentHash: CLASSIC_REGISTRY.contentHash,
      runSeed: 11,
      mode: 'solo',
      sectorId: 'classic_s1',
      sectorIndex: 0,
      loadouts: [LOADOUT, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { maxWeaponLevel: 6 },
    });
    expect(world.timeline.sectorId).toBe('classic_s1');
    initSectorTimeline(world, 'classic_s1', 0, CLASSIC_REGISTRY);
    expect([world.timeline.segmentKind, world.timeline.isBossSegment]).toEqual(['boss', true]);

    const visited: string[] = [];
    const drafts: [string, string][] = [];
    let lastPlayingSector = world.timeline.sectorId;
    for (let guard = 0; guard < 20_000 && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
      if (world.phase === 'RetrofitOffer') {
        drafts.push([lastPlayingSector, world.retrofitOffer.draftKind]);
        const cmd: RetrofitCommand = { atTick: world.tick, pilot: 0, action: 'pick_0' };
        expect(applyRetrofitCommand(world, cmd, CLASSIC_REGISTRY)).toBe(true);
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
    expect(visited).toEqual(CLASSIC_ORDER);
    expect(drafts).toEqual([
      ['classic_s1', 'boon'],
      ['classic_s2', 'hammer_1'],
      ['classic_s3', 'boon'],
      ['classic_s4', 'boon'],
      ['classic_s5', 'boon'],
      ['classic_s6', 'hammer_2'],
      ['classic_s7', 'boon'],
      ['classic_s8', 'boon'],
      ['classic_s9', 'boon'],
    ]);
    expect(world.timeline.sectorIndex).toBe(9);
    expect(world.economy.trueClear).toBe(true);
    expect(world.players[0].hammers.some((h) => h.hammerId.startsWith('ham1_'))).toBe(true);
    expect(world.players[0].hammers.some((h) => h.hammerId.startsWith('ham2_'))).toBe(true);
    // 7 Boon drafts across the 10 stages: each pick adds exactly one rank (new Boon or upgrade).
    expect(world.players[0].boons.reduce((acc, b) => acc + b.rank, 0)).toBe(7);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
  });

  it('keeps core 6-sector finality intact: sector index 5 is still the final stage for core ids', () => {
    // The final-stage predicate is `index >= maxSectorIndex || index + 1 >= order.length`.
    expect(CONTENT_REGISTRY.sectorOrder).toHaveLength(6);
    expect(resolveCampaignOrder(CONTENT_REGISTRY, 'sec_6_sky_citadel')).toHaveLength(6);
    expect(resolveCampaignOrder(CLASSIC_REGISTRY, 'classic_s6')).toHaveLength(10);
  });

  it('banks Classic Act II (13_000) and Act III (16_000) actSalvageBps through resolveSectorDef (never the 1.0x fallback)', () => {
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'classic_s5').actSalvageBps).toBe(13_000);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'classic_s8').actSalvageBps).toBe(16_000);
    expect(resolveSectorDef(CLASSIC_AUTHENTIC_REGISTRY, 'sec_6_sky_citadel').actSalvageBps).toBe(16_000);
    const cases: readonly [CampaignSectorId, ContentRegistry, number][] = [
      ['classic_s1', CLASSIC_AUTHENTIC_REGISTRY, 10_000],
      ['classic_s5', CLASSIC_AUTHENTIC_REGISTRY, 13_000],
      ['classic_s8', CLASSIC_AUTHENTIC_REGISTRY, 16_000],
      ['sec_4_scorched_dune', CLASSIC_AUTHENTIC_REGISTRY, 13_000],
      ['sec_6_sky_citadel', CLASSIC_AUTHENTIC_REGISTRY, 16_000],
    ];
    for (const [sectorId, registry, bps] of cases) {
      const world = makeWorld(registry, sectorId);
      expect(resolveSectorDef(registry, sectorId).actSalvageBps).toBe(bps);
      world.economy.currentSectorSalvage = 2_000;
      world.economy.currentSectorXp = 500;
      bankCurrentSectorRewards(world, 0, registry);
      expect(world.economy.bankedRewards.salvage, sectorId).toBe(scaleBps(2_000, bps));
      expect(world.economy.bankedRewards.squadronXp).toBe(500);
      expect([world.economy.currentSectorSalvage, world.economy.currentSectorXp]).toEqual([0, 0]);
    }
  });

  it('Classic Stage 6 (Super-Bomber) neither ends the run nor unlocks Threat III Conqueror; Stage 10 (Citadel Mega-Fortress) does both', () => {
    expect(CLASSIC_STAGE_META[5]!.bossId).toBe('boss_c6_super_bomber');
    expect(CLASSIC_STAGE_META[9]!.bossId).toBe('boss_c10_mega_fortress');
    const registry = CLASSIC_AUTHENTIC_REGISTRY;

    // Contract evaluator: finality follows the active campaign order and Threat III Conqueror demands the
    // final campaign boss kill (Core S6 Otakebi or Classic S10 Mega-Fortress).
    const armed = (sectorId: CampaignSectorId, sectorIndex: number, cleared: readonly BossId[], contractId: ContractId): WorldState => {
      const w = makeWorld(registry, sectorId, { kind: 'campaign', armedContractId: contractId, threatRank: 3, mirrorDisabled: true });
      w.timeline.sectorIndex = sectorIndex;
      w.boss.defeated = true;
      w.boss.timedOut = false;
      w.economy.bossesCleared.push(...cleared);
      return w;
    };
    expect(evaluateArmedContract(armed('classic_s6', 5, ['boss_c6_super_bomber'], 'contract_threat3_conqueror'), 'boss_defeat', registry)).toBeNull();
    expect(evaluateArmedContract(armed('classic_s9', 8, ['boss_c10_mega_fortress'], 'contract_threat3_conqueror'), 'boss_defeat', registry)).toBeNull();
    expect(evaluateArmedContract(armed('classic_s10', 9, ['boss_c9_hovercraft_trio'], 'contract_threat3_conqueror'), 'boss_defeat', registry)).toBeNull();
    const slayer = armed('classic_s10', 9, ['boss_c10_mega_fortress'], 'contract_threat3_conqueror');
    expect(evaluateArmedContract(slayer, 'boss_defeat', registry)).toBe('contract_threat3_conqueror');
    expect(slayer.economy.completedContractIds).toEqual(['contract_threat3_conqueror']);
    const coreSlayer = armed('sec_6_sky_citadel', 5, ['boss_s6_otakebi'], 'contract_threat3_conqueror');
    expect(evaluateArmedContract(coreSlayer, 'boss_defeat', registry)).toBe('contract_threat3_conqueror');
    // Registry-less fallback (production `boss_defeat` call sites): Classic 10 / core 6 orders by sector id.
    expect(evaluateArmedContract(armed('classic_s6', 5, ['boss_c6_super_bomber'], 'contract_threat3_conqueror'), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(armed('classic_s10', 9, ['boss_c10_mega_fortress'], 'contract_threat3_conqueror'), 'boss_defeat')).toBe('contract_threat3_conqueror');
    // Purist Run rides the same finality: Stage 6 is not the end of the Classic arc.
    expect(evaluateArmedContract(armed('classic_s6', 5, ['boss_c6_super_bomber'], 'contract_purist_run'), 'boss_defeat', registry)).toBeNull();
    expect(evaluateArmedContract(armed('classic_s6', 5, ['boss_c6_super_bomber'], 'contract_purist_run'), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(armed('classic_s10', 9, ['boss_c10_mega_fortress'], 'contract_purist_run'), 'boss_defeat', registry)).toBe('contract_purist_run');

    // Live run: clearing Stage 6 redeploys into Stage 7 as an ordinary sector (no trueClear, no contract).
    const stage6 = createWorldState({
      contentHash: registry.contentHash,
      runSeed: 11,
      mode: 'solo',
      sectorId: 'classic_s6',
      sectorIndex: 5,
      loadouts: [LOADOUT, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { kind: 'campaign', armedContractId: 'contract_threat3_conqueror', threatRank: 3, maxWeaponLevel: 6 },
    });
    initSectorTimeline(stage6, 'classic_s6', 5, registry);
    let guard = 0;
    while (stage6.timeline.sectorId === ('classic_s6' as SectorId) && guard++ < 2_000) {
      if (stage6.boss.active) defeatActiveBoss(stage6, registry);
      else stepWorld(stage6, 0, 0, registry);
    }
    expect(stage6.economy.bossesCleared).toEqual(['boss_c6_super_bomber']);
    expect([stage6.timeline.sectorId, stage6.timeline.sectorIndex, stage6.phase]).toEqual(['classic_s7', 6, 'RetrofitOffer']);
    expect([stage6.economy.trueClear, stage6.economy.bankedRewards.trueClear]).toEqual([false, false]);
    expect(stage6.economy.completedContractIds).not.toContain('contract_threat3_conqueror');

    // Stage 10: the Citadel Mega-Fortress clear closes the arc with the Full-Clear Bonus and the contract.
    const stage10 = createWorldState({
      contentHash: registry.contentHash,
      runSeed: 11,
      mode: 'solo',
      sectorId: 'classic_s10',
      sectorIndex: 9,
      loadouts: [LOADOUT, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { kind: 'campaign', armedContractId: 'contract_threat3_conqueror', threatRank: 3, maxWeaponLevel: 6 },
    });
    initSectorTimeline(stage10, 'classic_s10', 9, registry);
    guard = 0;
    while (stage10.phase === 'Playing' && guard++ < 2_000) {
      if (stage10.boss.active) defeatActiveBoss(stage10, registry);
      else stepWorld(stage10, 0, 0, registry);
    }
    expect(stage10.phase).toBe('Victory');
    expect(stage10.timeline.sectorId).toBe('classic_s10');
    expect(stage10.economy.bossesCleared).toEqual(['boss_c10_mega_fortress']);
    expect([stage10.economy.trueClear, stage10.economy.bankedRewards.trueClear]).toEqual([true, true]);
    expect(stage10.economy.completedContractIds).toEqual(['contract_threat3_conqueror']);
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
      expect(p1.bombs).toBe(LOADOUT.startingBombs);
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
    expect(p1.x).toBe(startX - LOADOUT.moveSpeedFx);
    expect(countActivePlayerShots(world)).toBeGreaterThan(0);
    expect(p1.stats.bombsUsed).toBe(0);
    expect(p1.bombs).toBe(LOADOUT.startingBombs);
    expect(computeStateHash(midRestored!)).toBe(computeStateHash(world));

    // Releasing BOMB and pressing it fresh fires cleanly with exact deserialize parity.
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.FIRE, 0, registry);
    stepWorld(midRestored!, INPUT_BIT.LEFT | INPUT_BIT.FIRE, 0, registry);
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
    stepWorld(midRestored!, INPUT_BIT.LEFT | INPUT_BIT.FIRE | INPUT_BIT.BOMB, 0, registry);
    expect(p1.stats.bombsUsed).toBe(1);
    expect(p1.bombs).toBe(LOADOUT.startingBombs - 1);
    expect(computeStateHash(midRestored!)).toBe(computeStateHash(world));
  });

  it('P1-3: holding BOMB | ACTIVE | SWAP | AUTOFIRE_TOGGLE across takeoff rollout (0..totalTicks+10) fires 0 bombs, 0 dashes, 0 swaps, 0 autofire toggles, and accepts a fresh press after release', () => {
    const takeoffSectorId = 'sec_t_takeoff_edge' as unknown as SectorId;
    const takeoffSector = sector(
      takeoffSectorId,
      [{ kind: 'scroll_map', index: 0, totalScrollPx: 4_000, scrollSpeedFx: 256, events: [] }],
      { bossId: null, takeoffIntro: TAKEOFF_INTRO },
    );
    const registry = buildRegistry({ sectors: [takeoffSector], sectorOrder: [takeoffSectorId] });
    const edgeLoadout: ResolvedPilotLoadout = {
      ...LOADOUT,
      secondaryWeaponId: 'wpn_beam',
      activeKind: 'afterburner',
      startingBombs: 2,
      maxBombs: 3,
    };
    const world = createWorldState({
      contentHash: registry.contentHash,
      runSeed: 7,
      mode: 'solo',
      sectorId: takeoffSectorId,
      sectorIndex: 0,
      loadouts: [edgeLoadout, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    initSectorTimeline(world, takeoffSectorId, 0, registry);
    const p1 = world.players[0]!;
    const EDGE_BUTTONS = INPUT_BIT.BOMB | INPUT_BIT.ACTIVE | INPUT_BIT.SWAP | INPUT_BIT.AUTOFIRE_TOGGLE;

    // Hold all 4 edge-triggered buttons continuously from tick 0 through totalTicks + 10.
    for (let tick = 0; tick <= TAKEOFF_INTRO.totalTicks + 10; tick++) {
      stepWorld(world, EDGE_BUTTONS, 0, registry);
      expect(p1.stats.bombsUsed, `tick ${tick} bombsUsed`).toBe(0);
      expect(p1.bombs, `tick ${tick} bombs`).toBe(edgeLoadout.startingBombs);
      expect(p1.dashTicksRemaining, `tick ${tick} dashTicksRemaining`).toBe(0);
      expect(p1.avionicsCooldownRemaining, `tick ${tick} avionicsCd`).toBe(0);
      expect(eventsOf(world, 'avionics_activated'), `tick ${tick} avionics`).toHaveLength(0);
      expect(p1.activeWeaponSlot, `tick ${tick} activeWeaponSlot`).toBe(0);
      expect(eventsOf(world, 'weapon_swapped'), `tick ${tick} weapon_swapped`).toHaveLength(0);
      expect(p1.autofireEnabled, `tick ${tick} autofireEnabled`).toBe(false);
    }

    // Release for 1 tick: still zero triggers.
    stepWorld(world, 0, 0, registry);
    expect(p1.stats.bombsUsed).toBe(0);
    expect(p1.dashTicksRemaining).toBe(0);
    expect(p1.activeWeaponSlot).toBe(0);
    expect(p1.autofireEnabled).toBe(false);

    // Fresh press after release cleanly fires bomb, afterburner dash, weapon swap & autofire toggle.
    stepWorld(world, EDGE_BUTTONS, 0, registry);
    expect(p1.stats.bombsUsed).toBe(1);
    expect(p1.bombs).toBe(edgeLoadout.startingBombs - 1);
    expect(p1.dashTicksRemaining).toBeGreaterThan(0);
    expect(eventsOf(world, 'avionics_activated')).toHaveLength(1);
    expect(p1.activeWeaponSlot).toBe(1);
    expect(eventsOf(world, 'weapon_swapped')).toHaveLength(1);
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
      clearNoHitBonusSalvage: 15,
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

    // Destroy the mini-boss; settle its kill on the next tick.
    miniBoss.hpSub = 0;
    stepWorld(world, 0, 0, registry);
    expect(miniBoss.active).toBe(false);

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
    //   - Post-stage Hades draft queue opened as a boss-grade clear draft (`isBossDraft === true`, `'boon'`)
    //   - Pilot redeployed cleanly to canonical bottom launch coordinates `(135 px, 300 px)`
    //   - No-hit bonus + clear XP banked
    expect([world.timeline.sectorId, world.timeline.sectorIndex]).toEqual(['classic_s2', 1]);
    expect(world.timeline.noBossMiniBossWaitTicks).toBe(0);
    expect(world.phase).toBe('RetrofitOffer');
    expect(world.retrofitOffer.active).toBe(true);
    expect(world.retrofitOffer.isBossDraft).toBe(true);
    expect(world.retrofitOffer.draftKind).toBe('boon');
    expect([p1.x, p1.y]).toEqual([divTrunc(PLAYFIELD_W_FX, 2), 300 * FX_SCALE]);
    expect(world.economy.noHitSectors).toBe(1);
    expect(world.economy.bankedRewards.squadronXp).toBe(120);
    expect(world.economy.bankedRewards.salvage).toBeGreaterThanOrEqual(15);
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
          salvageReward: 18,
          fragmentProgress: 0,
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
          salvageReward: 2,
          fragmentProgress: 20,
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
          salvageReward: 2,
          fragmentProgress: 20,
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
      { bossId: null, clearNoHitBonusSalvage: 0, clearXpReward: 100 },
    );
    const registry = buildRegistry({ sectors: [finalNoBoss], sectorOrder: [finalNoBossId] });
    const world = makeWorld(registry, finalNoBossId, { kind: 'campaign', rewardsEnabled: true, fullClearEligible: true });

    for (let t = 0; t < 300 && world.phase === 'Playing'; t++) {
      stepWorld(world, 0, 0, registry);
    }
    expect(world.phase).toBe('Victory');
    expect(world.economy.trueClear).toBe(true);
    expect(world.economy.bankedRewards.trueClear).toBe(true);
    expect(world.economy.bankedRewards.salvage).toBe(500);
  });
});

