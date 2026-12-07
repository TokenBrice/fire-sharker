/**
 * Wave 2A — Toaplan Level Engine gates:
 *  - Deterministic integer piecewise-spline flight (exact `Angle1024` legs, `pause`, `fireActive` weapon gate,
 *    `speedBps`, authored ROM start coordinates, sector `'custom:N'` paths, clean off-screen exit)
 *  - Squadron-Wipe Bonus (+`SQUADRON_WIPE_BONUS_SCORE`, `formationBonusDrop`, `'squadron_wiped'`), no false trigger
 *    before the last member of a wave spawns, and zero bonus once a single member escapes alive
 *  - Scroll-Y-anchored `scroll_map` segments (exact `atScrollPx` triggers, `spacingTicks` trails, hand-over to boss)
 *  - Linked multi-turret heavy vehicles (parent tracking, individual destroyability, cascade on hull death)
 *  - Schema round-trip (clone / serialize / deserialize / hash) plus pre-field v0.5 snapshot compatibility
 *  - Classic 10-stage campaign advancement through `resolveCampaignOrder` with Hammer #1 / #2 pacing
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_FLIGHT_PATHS, resolveFlightPath, type SplinePathDef } from '@content/flightPaths';
import { CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import {
  resolveCampaignOrder,
  resolveSectorDef,
  type ClassicSectorId,
  type ContentRegistry,
  type ResolvedPilotLoadout,
  type RunRules,
  type ScrollSpawnEventDef,
  type SectorDef,
  type SectorId,
  type SpawnEventDef,
} from '@content/types';
import {
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
  MAX_ACTIVE_FORMATIONS,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SIM_SCHEMA_VERSION,
  SQUADRON_WIPE_BONUS_SCORE,
} from '@sim/constants';
import { fxCos, fxMul, fxSin, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { clearEvents, getEvents, type SimEvent } from '@sim/state/events';
import { ENEMY_DEFAULTS, type EnemySlot } from '@sim/state/pools';
import {
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  restoreWorldState,
  serializeWorldState,
  type WorldState,
} from '@sim/state/world';
import { stepPlayerDamageAndKills } from '@sim/systems/combat';
import { computeSortieMultiplierBps } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { applyRetrofitCommand, postBossDraftKindForSector } from '@sim/systems/progression';
import { initSectorTimeline, registerFormationMember, recordFormationKill, spawnEnemyFromEvent, stepTimeline } from '@sim/systems/timeline';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const { contentHash: _prodHash, ...PROD_BASE } = CONTENT_REGISTRY;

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
    { angle1024: 0, durationTicks: 10 },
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
  readonly classic?: {
    readonly sectors: Readonly<Record<ClassicSectorId, SectorDef<ClassicSectorId>>>;
    readonly order: readonly ClassicSectorId[];
  };
}

function buildRegistry(spec: RegistrySpec): ContentRegistry {
  const sectors = { ...PROD_BASE.sectors } as Record<string, SectorDef>;
  for (const def of spec.sectors) sectors[def.id] = def;
  const base: Omit<ContentRegistry, 'contentHash'> = {
    ...PROD_BASE,
    sectors: sectors as unknown as ContentRegistry['sectors'],
    sectorOrder: spec.sectorOrder,
    ...(spec.classic !== undefined ? { classicSectors: spec.classic.sectors, classicSectorOrder: spec.classic.order } : {}),
  };
  return { ...base, contentHash: computeContentHash(base) };
}

const SPLINE_SECTOR = sector(T_SPLINE, [{ kind: 'fixed_set_piece', index: 0, durationTicks: 600, scrollSpeedFx: 256, events: [] }], {
  customFlightPaths: [ROM_PATH, GATE_PATH],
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

function makeWorld(registry: ContentRegistry, sectorId: SectorId, rules: Partial<RunRules> = {}): WorldState {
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

/** Settles every enemy whose hull is already at 0 HP as a player kill (no player shots in flight). */
function settleDeaths(world: WorldState, registry: ContentRegistry): void {
  stepPlayerDamageAndKills(world, registry);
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
    // `atScrollPx: 0` spawns cleanly on entry.
    expect(counts()).toEqual([1, 0, 0]);
    expect([t.segmentScrollPxFx, t.scrollSpawnCursor, t.totalScrollPxFx]).toEqual([SCROLL_SPEED_FX, 1, SCROLL_SPEED_FX]);
    step(98);
    expect(counts()).toEqual([1, 0, 0]);
    expect(t.segmentScrollPxFx).toBe(99 * SCROLL_SPEED_FX);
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
    expect([t.segmentIndex, t.segmentScrollPxFx]).toEqual([0, 398 * SCROLL_SPEED_FX]);
    step(1);
    expect(counts()).toEqual([1, 4, 0]);
    expect(t.scrollSpawnCursor).toBe(5);
    step(1);
    // totalScrollPx reached: the segment hands over on this very tick and resets its scroll cursors.
    expect([t.segmentIndex, t.segmentKind, t.isBossSegment, t.segmentScrollPxFx, t.scrollSpawnCursor]).toEqual([1, 'boss', true, 0, 0]);
    expect(t.totalScrollPxFx).toBe(400 * SCROLL_SPEED_FX);
    expect(counts()).toEqual([1, 4, 0]);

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

function classicSector(index: number): SectorDef<ClassicSectorId> {
  const id = CLASSIC_ORDER[index]!;
  const stage = index + 1;
  return {
    ...TEMPLATE,
    id,
    index,
    actIndex: stage <= 4 ? 1 : stage <= 7 ? 2 : 3,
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
    // A registry without the overlay falls back to the core 6-sector campaign for every id.
    expect(resolveCampaignOrder(CONTENT_REGISTRY, 'classic_s10')).toEqual(CONTENT_REGISTRY.sectorOrder);
    expect(resolveSectorDef(CONTENT_REGISTRY, 'classic_s10')).toBe(CONTENT_REGISTRY.sectors.sec_1_emerald_foothills);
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
});

