/**
 * Core V2 Wave 0 — Stage & enemy mechanics (D-083): the seven reusable primitives of `stageMechanics.ts`,
 *   (1) Breach / Submerged enemy cycle, (2) Linked Fence, (3) Shield Relay, (4) Directional Armor / Reflector stance,
 *   (5) Returning / Split-on-Death ordnance, (6) Stage Vector / Vortex fields, (7) Acquisition cones, destructible
 *   `onDeathTrigger` props and the lethal S10 Reactor Trench,
 * plus stage blast doors and the replay determinism of a hazard schedule. Every fixture lives in a test-only
 * registry; the shipped S1–S10 stages stay byte-identical.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { BGM_BOSS_SECTOR } from '@content/types';
import type {
  BossDef,
  BossId,
  BossPartDef,
  BossPartId,
  ContentRegistry,
  EnemyAttackDef,
  EnemyDef,
  EnemyId,
  FixedSetPieceSegmentDef,
  SectorDef,
  StageHazardEventDef,
  TrenchDef,
} from '@content/types';
import {
  BPS_ONE,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_RESERVED_SLOTS,
  COOP_BOSS_HP_SCALE_BPS,
  GRAB_ORDNANCE_SHOT_MULT,
  INPUT_BIT,
  MAX_STAGE_WIND_FORCE_FX,
  MAX_VORTEX_FORCE_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  REFLECTOR_MIN_RANGE_FX,
  RESPAWN_IFRAMES_TICKS,
  SHIELD_RELAY_DR_MAX_BPS,
  SHIELD_RELAY_DR_MIN_BPS,
  SHIELD_RELAY_MAX_ALLIES,
  SOLID_WALL_CORRIDOR_FX,
  SPLIT_CHAIN_RADIUS_FX,
  SYS_FLAG,
  TICK_NEVER,
  VORTEX_MEDAL_MULT,
} from '@sim/constants';
import { divTrunc, fxAtan2, fxHypot, fxWithinRadius, minInt, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import {
  allocEnemyBullet,
  allocHazard,
  allocPlayerShot,
  enemyIntangible,
  enemyJammedAt,
  type EnemySlot,
  type HazardSlot,
} from '@sim/state/pools';
import { computeStateHash, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { spawnBoss, syncBoundBossBeams } from '@sim/systems/boss';
import { getLiveOverhaulContext, stepCollisionsShatterAndBeacons, stepGrazeRing, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { spawnPickup } from '@sim/systems/economy';
import { spawnEnemyAttack } from '@sim/systems/enemies';
import {
  clearSolidWalls,
  enemyIncomingDamageBps,
  reflectorAnswers,
  searchlightSweepAng,
  segmentHitsSolidWall,
  spawnSolidWall,
  stepStageMechanics,
  shotStoppedShortByWall,
  solidWallBlocksSegment,
  triggerStageOnDeath,
  trophyThermalSlowBpsAt,
  TRENCH_MIN_CORRIDOR_FX,
  WALL_SPAWN_TELEGRAPH_TICKS,
  wallExitThreatened,
} from '@sim/systems/stageMechanics';
import {
  initSectorTimeline,
  recordFormationKill,
  recordFormationSpawnDropped,
  registerFormationMember,
  spawnEnemyFromEvent,
  stepTimeline,
} from '@sim/systems/timeline';
import { bossBudgetSubPerWindow } from '@sim/systems/weapons/index';
import { createV07WorldInit, createWorldFromV07Init } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const SECTOR_ID = 'sec_1_emerald_foothills';

function segment(events: readonly StageHazardEventDef[] = [], extra: Partial<FixedSetPieceSegmentDef> = {}): FixedSetPieceSegmentDef {
  return { kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [], ...extra, hazardEvents: events };
}

function sector(segments: readonly FixedSetPieceSegmentDef[]): SectorDef {
  return {
    id: SECTOR_ID,
    index: 0,
    actIndex: 1,
    trackId: 'bgm_sector1',
    bossTrackId: BGM_BOSS_SECTOR,
    techTier: 1,
    bossId: null,
    clearNoHitBonusScore: 0,
    clearXpReward: 0,
    segments,
  } as unknown as SectorDef;
}

function enemy(id: string, extra: Partial<EnemyDef> = {}): EnemyDef {
  return {
    id: id as EnemyId,
    layer: 'air',
    maxHpSub: 20_000,
    armorBps: 0,
    hitboxRadiusFx: 2_048,
    moveSpeedFx: 0,
    contactDamageSub: 200,
    bonusScore: 0,
    capacitorValue: 0,
    score: 10,
    explosionSize: 'small',
    tags: [],
    attacks: [],
    ...extra,
  } as EnemyDef;
}

function atk(extra: Partial<EnemyAttackDef> = {}): EnemyAttackDef {
  return {
    pattern: 'aimed',
    cooldownTicks: 120,
    firstShotDelayTicks: 60,
    rangeFx: 92_160,
    bulletShape: 'orb',
    bulletDamageSub: 100,
    bulletSpeedFx: 384,
    bulletCount: 1,
    spreadAng: 0,
    bulletRadiusFx: 384,
    grazeEligible: true,
    ...extra,
  };
}

const FENCE_ATTACK: EnemyAttackDef = atk({
  pattern: 'beam',
  isBeam: true,
  bindToSource: true,
  linkFence: true,
  durationTicks: 600,
  telegraphTicks: 6,
  firstShotDelayTicks: 4,
  cooldownTicks: 600,
  beamLengthFx: 8_192,
  bulletRadiusFx: 256,
});

function registryWith(defs: readonly EnemyDef[], sec: SectorDef, bosses: readonly BossDef[] = []): ContentRegistry {
  const enemies: Record<string, EnemyDef> = { ...CONTENT_REGISTRY.enemies };
  for (const def of defs) enemies[def.id] = def;
  const bossTable: Record<string, BossDef> = { ...CONTENT_REGISTRY.bosses };
  for (const def of bosses) bossTable[def.id] = def;
  return createTestRegistry({
    enemies: enemies as unknown as ContentRegistry['enemies'],
    bosses: bossTable as unknown as ContentRegistry['bosses'],
    sectors: { ...CONTENT_REGISTRY.sectors, [SECTOR_ID]: sec },
  });
}

function makeWorld(registry: ContentRegistry, rules: { readonly threatRank?: number; readonly mode?: 'solo' | 'coop' } = {}): WorldState {
  const mode = rules.mode ?? 'solo';
  const init = createV07WorldInit({
    seed: 1,
    sectorId: SECTOR_ID,
    registry,
    weapons: ['wpn_spread', mode === 'coop' ? 'wpn_spread' : null],
    mode,
    ...(rules.threatRank === undefined ? {} : { rules: { threatRank: rules.threatRank } }),
  });
  return createWorldFromV07Init(init, registry);
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function tick(world: WorldState, registry: ContentRegistry, ticks: number, input = 0): void {
  for (let i = 0; i < ticks; i++) stepWorld(world, input, 0, registry);
}

function tickUntil(world: WorldState, registry: ContentRegistry, done: () => boolean, maxTicks: number): number {
  let ticks = 0;
  while (!done() && ticks < maxTicks) {
    tick(world, registry, 1);
    ticks += 1;
  }
  return ticks;
}

/** Spawns a fully arrived unit at an exact position through the canonical timeline spawner. */
function spawnUnit(world: WorldState, registry: ContentRegistry, enemyId: EnemyId, xFx: number, yFx: number): EnemySlot {
  const pool = world.pools.enemies;
  const before = new Set<number>();
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) if ((pool[i] as EnemySlot).active) before.add(i);
  spawnEnemyFromEvent(
    world,
    {
      atTick: 0,
      enemyId,
      count: 1,
      spacingTicks: 0,
      xFracBps: 5_000,
      xStepBps: 0,
      entryOffsetFx: 0,
      hpScaleBps: 10_000,
      path: registry.enemies[enemyId].layer === 'ground' ? 'scroll_ground' : 'straight',
    },
    0,
    registry,
  );
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) {
    const slot = pool[i] as EnemySlot;
    if (!slot.active || before.has(i) || slot.enemyId !== enemyId) continue;
    slot.x = xFx;
    slot.y = yFx;
    slot.spawnX = xFx;
    slot.spawnY = yFx;
    slot.vx = 0;
    slot.vy = 0;
    return slot;
  }
  throw new Error(`spawnUnit: ${enemyId} was not spawned`);
}

function activeBullets(world: WorldState): BulletSlot[] {
  return world.pools.enemyBullets.filter((b) => b.active);
}

function hazardsOfKind(world: WorldState, kind: string) {
  return world.pools.hazards.filter((h) => h.active && h.kind === kind);
}

function pilotOf(world: WorldState) {
  return world.players[0];
}

function placePilot(world: WorldState, xFx: number, yFx: number): void {
  const p = pilotOf(world);
  p.x = xFx;
  p.y = yFx;
  p.prevX = xFx;
  p.prevY = yFx;
}

type ShotSlot = WorldState['pools']['playerShots'][number];
type BulletSlot = WorldState['pools']['enemyBullets'][number];

/** Fires one stationary player shot at (`xFx`, `yFx`) and resolves it against units and ordnance. */
function fireShotAt(
  world: WorldState,
  registry: ContentRegistry,
  xFx: number,
  yFx: number,
  damageSub: number,
  opts: { readonly ordnanceBreaker?: boolean; readonly radiusFx?: number } = {},
): void {
  const index = world.pools.playerShots.findIndex((s) => !s.active);
  expect(index).toBeGreaterThanOrEqual(0);
  const shot = world.pools.playerShots[index] as ShotSlot;
  shot.active = true;
  shot.pilot = 0;
  shot.weaponId = pilotOf(world).weaponId;
  shot.x = xFx;
  shot.y = yFx;
  shot.prevX = xFx;
  shot.prevY = yFx;
  shot.originX = xFx;
  shot.originY = yFx;
  shot.vx = 0;
  shot.vy = 0;
  shot.radiusFx = opts.radiusFx ?? 256;
  shot.damageSub = damageSub;
  shot.pierceRemaining = 0;
  shot.maxAgeTicks = 2;
  shot.rangeFx = 65_536;
  shot.spawnedTick = world.tick;
  shot.ordnanceBreaker = opts.ordnanceBreaker === true;
  stepPlayerDamageAndKills(world, registry, getLiveOverhaulContext(world, registry));
}

/** Compresses a per-tick state sequence into runs of `(state, length)`. */
function runs<T>(values: readonly T[]): { readonly value: T; readonly length: number }[] {
  const out: { value: T; length: number }[] = [];
  for (const value of values) {
    const last = out[out.length - 1];
    if (last !== undefined && last.value === value) last.length += 1;
    else out.push({ value, length: 1 });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Test-only boss rigs (the shipped S1–S10 bosses stay untouched)      */
/* ------------------------------------------------------------------ */

const pid = (id: string): BossPartId => id as BossPartId;
/** Parked at the spawn point for the whole test (single waypoint with an endless dwell). */
const STATIC_MOTION = { kind: 'waypoints', speedFx: 384, points: [{ xFx: 34_560, yFx: 23_040, dwellTicks: 1_000_000 }] } as const;

function bossPart(id: string, extra: Partial<BossPartDef> = {}): BossPartDef {
  return {
    id: pid(id),
    role: 'turret',
    armorGroup: 0,
    maxHpSub: 100_000,
    armorBps: 0,
    hitboxRadiusFx: 3_072,
    offsetXFx: 0,
    offsetYFx: 0,
    contactDamageSub: 200,
    scoreReward: 4,
    capacitorValue: 30_000,
    attacks: [],
    ...extra,
  };
}

function bossCore(id = 'sm_core', extra: Partial<BossPartDef> = {}): BossPartDef {
  return bossPart(id, { role: 'core', maxHpSub: 500_000, hitboxRadiusFx: 5_120, scoreReward: 100, capacitorValue: 60_000, ...extra });
}

function rigBoss(id: string, parts: readonly BossPartDef[], activePartIds: readonly string[], extra: Partial<BossDef> = {}): BossDef {
  return {
    id: id as BossId,
    layer: 'ground',
    maxHpSub: 1_000_000,
    coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
    coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
    timeoutTicks: 7_200,
    bombDamageCapSub: 40_000,
    extendOnDefeat: false,
    motion: STATIC_MOTION,
    phaseTrigger: 'core_hp',
    entrySpeedFx: 384,
    hoverYFx: 23_040,
    contactDamageSub: 300,
    parts,
    phases: [{ hpThresholdBps: 10_000, coreAttacks: [], activePartIds: activePartIds.map(pid), spawnEvents: [] }],
    pointBlankHazard: null,
    scoreReward: 100,
    timeoutScoreReward: 50,
    fullDismantleBonusScore: 10,
    phaseAddScoreCap: 0,
    ...extra,
  };
}

/** A thick shot-blocking plow below the core, stacked along the pilot's upward shot lane. */
const PLOW_HP = 50_000;
const CORE_HP = 500_000;
const RIG_PLOW = rigBoss('boss_sm_plow', [bossCore(undefined, { offsetYFx: -4_096 }), bossPart('sm_plow', { offsetYFx: 6_144, maxHpSub: PLOW_HP, blocksShots: true })], ['sm_plow']);

/** A mine-grappling claw under the core. */
const RIG_CLAW = rigBoss(
  'boss_sm_claw',
  [bossCore(undefined, { offsetYFx: -6_144 }), bossPart('sm_claw', { offsetYFx: 5_120, grabOrdnance: { attack: atk({ ordnanceKind: 'mine', bulletRadiusFx: 1_024 }), damageSub: 5_000, holdTicks: 120, cooldownTicks: 30 } })],
  ['sm_claw'],
);

/** An airborne hull with a wide contact box and a core that dives on a short cycle (parked at 180 px). */
const RIG_DIVING_HULL = rigBoss(
  'boss_sm_diving_hull',
  [bossCore(undefined, { offsetXFx: -30_720, presence: { surfaceTicks: 30, warningTicks: 4, submergedTicks: 60 } })],
  [],
  {
    layer: 'air',
    hoverYFx: 46_080,
    hullContactBox: { halfW: 9_216, halfH: 4_096 },
    motion: { kind: 'waypoints', speedFx: 384, points: [{ xFx: 34_560, yFx: 46_080, dwellTicks: 1_000_000 }] },
  },
);

/** A grounded boss whose breached lance strikes on the air layer (`layerOverride`). */
const RIG_GROUND_LANCE = rigBoss(
  'boss_sm_ground_lance',
  [bossCore(undefined, { offsetYFx: -6_144 }), bossPart('sm_lance', { offsetXFx: 0, offsetYFx: 5_120, hitboxRadiusFx: 3_072, layerOverride: 'air' })],
  ['sm_lance'],
);

function bossSlot(world: WorldState, partId: string): EnemySlot {
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i) as EnemySlot;
    if (slot.active && slot.bossPartId === partId) return slot;
  }
  throw new Error(`live boss part ${partId} missing`);
}

function hasBossSlot(world: WorldState, partId: string): boolean {
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i) as EnemySlot;
    if (slot.active && slot.bossPartId === partId) return true;
  }
  return false;
}

/** Runs the boss entry (120 ticks) out so the rig tests start from the hover line. */
function settleEntry(world: WorldState, registry: ContentRegistry): void {
  while (world.boss.entryRemainingTicks > 0) tick(world, registry, 1);
}

interface ShotOpts {
  readonly pierce?: number;
  readonly bossPartPierce?: number;
  readonly coreArmorBypass?: boolean;
  readonly radiusFx?: number;
  readonly maxAgeTicks?: number;
  readonly vx?: number;
  readonly vy?: number;
  readonly fireOwnerX?: number;
  readonly fireOwnerY?: number;
}

/** A fresh (default-reset) player shot of P1 at (`x`, `y`). */
function spawnShot(world: WorldState, x: number, y: number, damageSub: number, opts: ShotOpts = {}): ShotSlot {
  const index = allocPlayerShot(world);
  expect(index).not.toBe(-1);
  const s = at(world.pools.playerShots, index) as ShotSlot;
  s.pilot = 0;
  s.weaponId = pilotOf(world).weaponId;
  s.weaponLevel = pilotOf(world).weaponLevel;
  s.x = x;
  s.y = y;
  s.prevX = x;
  s.prevY = y;
  s.originX = x;
  s.originY = y;
  s.vx = opts.vx ?? 0;
  s.vy = opts.vy ?? 0;
  s.radiusFx = opts.radiusFx ?? 256;
  s.damageSub = damageSub;
  s.pierceRemaining = opts.pierce ?? 0;
  s.maxAgeTicks = opts.maxAgeTicks ?? 2;
  s.rangeFx = 65_536;
  s.spawnedTick = world.tick;
  s.bossPartPierce = opts.bossPartPierce ?? 0;
  s.coreArmorBypass = opts.coreArmorBypass ?? false;
  if (opts.fireOwnerX !== undefined) s.fireOwnerX = opts.fireOwnerX;
  if (opts.fireOwnerY !== undefined) s.fireOwnerY = opts.fireOwnerY;
  return s;
}

function activeHazards(world: WorldState): HazardSlot[] {
  return world.pools.hazards.filter((h) => h.active) as HazardSlot[];
}

function solidWalls(world: WorldState): HazardSlot[] {
  return activeHazards(world)
    .filter((h) => h.kind === 'solid_wall')
    .sort((a, b) => a.x - b.x);
}

/** One stationary live enemy capsule beam from (`x`, `y`) along `angleAng`. */
function spawnBeam(world: WorldState, x: number, y: number, angleAng: number, lengthFx: number, damageSub: number): BulletSlot {
  const index = allocEnemyBullet(world);
  expect(index).not.toBe(-1);
  const b = at(world.pools.enemyBullets, index) as BulletSlot;
  b.x = x;
  b.y = y;
  b.spawnXFx = x;
  b.spawnYFx = y;
  b.angleAng = angleAng;
  b.lengthFx = lengthFx;
  b.radiusFx = 256;
  b.damageSub = damageSub;
  b.shape = 'needle';
  b.grazeEligible = true;
  b.isBeam = true;
  b.logicalBeamId = b.uid;
  b.telegraphTicks = 0;
  b.maxAgeTicks = 600;
  b.ageTicks = 1;
  return b;
}

/* ------------------------------------------------------------------ */
/* (1) Breach / Submerged enemy cycle                                  */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (1) Breach / Submerged enemy cycle', () => {
  const SURFACE = 30;
  const WARN = 10;
  const UNDER = 40;
  const CYCLE = SURFACE + WARN + UNDER + WARN;
  const expectedState = (age: number): number => {
    const t = ((age % CYCLE) + CYCLE) % CYCLE;
    if (t < SURFACE) return 0;
    if (t < SURFACE + WARN) return 2;
    if (t < SURFACE + WARN + UNDER) return 1;
    return 2;
  };

  it('runs surface → ripple warning → submerged (intangible, never fires) → surfacing sonar on the unit clock', () => {
    const REG = registryWith(
      [enemy('sm_breacher', { layer: 'ground', submerge: { surfaceTicks: SURFACE, telegraphTicks: WARN, submergedTicks: UNDER }, attacks: [atk({ firstShotDelayTicks: 5, cooldownTicks: 5 })] })],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_breacher' as EnemyId, 34_560, 25_600);
    const samples: { readonly age: number; readonly state: number; readonly fired: number; readonly intangible: boolean }[] = [];
    for (let t = 0; t < 2 * CYCLE + 7; t++) {
      const bulletsBefore = activeBullets(world).length;
      tick(world, REG, 1);
      samples.push({ age: unit.ageTicks, state: unit.submergedState, fired: activeBullets(world).length - bulletsBefore, intangible: enemyIntangible(unit) });
    }
    // `ageTicks` advances inside the same tick the cycle reads it: every sample fits the authored clock at one
    // constant offset, whatever that tick order is.
    const offsets = [0, 1].filter((k) => samples.every((s) => s.state === expectedState(s.age - k)));
    // `ageTicks` is read one tick ahead of the cycle state (step 3b runs before the unit's own step).
    expect(offsets).toEqual([1]);
    // Two full cycles: surface / warning / submerged / warning in the authored lengths.
    expect(runs(samples.map((s) => s.state)).map((r) => [r.value, r.length])).toEqual([
      [0, SURFACE],
      [2, WARN],
      [1, UNDER],
      [2, WARN],
      [0, SURFACE],
      [2, WARN],
      [1, UNDER],
      [2, WARN],
      [0, 7],
    ]);
    // Submerged = intangible, and nothing was ever launched from under the surface.
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i] as (typeof samples)[number];
      if (s.state === 1) expect(s.fired, `tick ${i} (submerged)`).toBeLessThanOrEqual(0);
      expect(s.intangible, `tick ${i}`).toBe(s.state === 1);    }
    expect(samples.some((s) => s.fired > 0)).toBe(true);
  });

  it('a submerged unit absorbs no shots; the same shots land once it surfaces', () => {
    const REG = registryWith([enemy('sm_diver', { submerge: { surfaceTicks: 10, telegraphTicks: 4, submergedTicks: 60 } })], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_diver' as EnemyId, 34_560, 25_600);
    const hp0 = unit.hpSub;
    tickUntil(world, REG, () => unit.submergedState === 1, 40);
    expect(enemyIntangible(unit)).toBe(true);
    fireShotAt(world, REG, unit.x, unit.y, 1_000);
    expect(unit.hpSub).toBe(hp0);
    tickUntil(world, REG, () => unit.submergedState === 0, 120);
    expect(enemyIntangible(unit)).toBe(false);
    fireShotAt(world, REG, unit.x, unit.y, 1_000);
    expect(unit.hpSub).toBeLessThan(hp0);
  });
});

/* ------------------------------------------------------------------ */
/* (2) Linked Fence                                                    */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (2) Linked Fence', () => {
  const FENCER = enemy('sm_fencer', { linkFence: { maxRangeFx: 40_960 }, attacks: [FENCE_ATTACK] });

  it.each([
    ['enemy_arc_link_pylon', 60],
    ['enemy_sovereign_prism_relay', 54],
  ] as const)('%s emits one mutual fence with the full warning and exactly 90 live ticks', (id, warning) => {
    const REG = registryWith([], sector([segment()]));
    const world = makeWorld(REG);
    pilotOf(world).iFrames = 999;
    const a = spawnUnit(world, REG, id, 20_480, 25_600);
    const b = spawnUnit(world, REG, id, 46_080, 25_600);
    // Pool order must not pick the emitter.
    [a.uid, b.uid] = [b.uid, a.uid];
    const attack = REG.enemies[id].attacks.find((x) => x.linkFence)!;
    tick(world, REG, attack.firstShotDelayTicks);
    const fences = () => activeBullets(world).filter((x) => x.secondarySourceEnemyUid >= 0);
    expect(fences().map((x) => [x.sourceEnemyUid, x.secondarySourceEnemyUid])).toEqual([[b.uid, a.uid]]);
    const beam = fences()[0]!;
    expect(beam.telegraphTicks).toBe(warning);
    tick(world, REG, warning - 1);
    expect(beam.telegraphTicks).toBe(1);
    let liveTicks = 0;
    for (let t = 0; beam.active && t < 160; t++) {
      tick(world, REG, 1);
      if (beam.active && beam.telegraphTicks === 0) liveTicks += 1;
    }
    expect(liveTicks).toBe(90);
    expect(fences()).toHaveLength(0);
  });

  it('a jammed lower uid remains a live endpoint and cannot duplicate the fence when it resumes', () => {
    const REG = registryWith([FENCER], sector([segment()]));
    const world = makeWorld(REG);
    const a = spawnUnit(world, REG, FENCER.id, 25_600, 25_600);
    const b = spawnUnit(world, REG, FENCER.id, 51_200, 25_600);
    a.jamUntilTick = world.tick + 5;
    a.jamScaleBps = 0;
    tick(world, REG, 4);
    expect(activeBullets(world).map((x) => [x.sourceEnemyUid, x.secondarySourceEnemyUid])).toEqual([[b.uid, a.uid]]);
    tick(world, REG, 6);
    expect(activeBullets(world)).toHaveLength(1);
  });

  it('passes over an offscreen neighbor and stops when the only visible partner dies', () => {
    const REG = registryWith([FENCER], sector([segment()]));
    const world = makeWorld(REG);
    spawnUnit(world, REG, FENCER.id, -256, 25_600);
    const a = spawnUnit(world, REG, FENCER.id, 5_120, 25_600);
    const b = spawnUnit(world, REG, FENCER.id, 25_600, 25_600);
    tick(world, REG, 4);
    expect(activeBullets(world).map((x) => [x.sourceEnemyUid, x.secondarySourceEnemyUid])).toEqual([[a.uid, b.uid]]);
    b.hpSub = 0;
    tick(world, REG, 1);
    expect(a.linkPartnerEnemyUid).toBe(-1);
    expect(activeBullets(world)).toHaveLength(0);
  });

  it('partners are the nearest same-type units in range (uid tie-break) and span one dual-source beam that tracks both ends', () => {
    const REG = registryWith([FENCER], sector([segment()]));
    const world = makeWorld(REG);
    const a = spawnUnit(world, REG, 'sm_fencer' as EnemyId, 25_600, 25_600);
    const b = spawnUnit(world, REG, 'sm_fencer' as EnemyId, 51_200, 25_600);
    // Same distance to A as B, but a higher uid: B wins the tie; out of range for everyone else.
    const c = spawnUnit(world, REG, 'sm_fencer' as EnemyId, 25_600, 51_200);
    const far = spawnUnit(world, REG, 'sm_fencer' as EnemyId, PLAYFIELD_W_FX - 2_048, 85_000);
    tick(world, REG, 1);
    expect(a.linkPartnerEnemyUid).toBe(b.uid);
    expect(b.linkPartnerEnemyUid).toBe(a.uid);
    expect(c.linkPartnerEnemyUid).toBe(a.uid);
    expect(far.linkPartnerEnemyUid).toBe(-1);
    // A and B share one beam. C's one-way link to A still fires.
    tick(world, REG, 3);
    const beams = activeBullets(world).filter((x) => x.isBeam);
    expect(beams).toHaveLength(2);
    const beam = beams.find((x) => x.sourceEnemyUid === a.uid)!;
    expect(beam).toBeDefined();
    expect([beam.sourceEnemyUid, beam.secondarySourceEnemyUid].sort()).toEqual([a.uid, b.uid].sort());
    expect(beams.find((x) => x.sourceEnemyUid === c.uid)?.secondarySourceEnemyUid).toBe(a.uid);
    expect(beams.find((x) => x.sourceEnemyUid === far.uid)).toBeUndefined();
    expect(beam.lengthFx).toBe(25_600);
    expect(beam.telegraphTicks).toBeGreaterThan(0);
    // The beam keeps spanning its two live emitters as they move.
    b.x += 10_240;
    tick(world, REG, 1);
    expect(beam.active).toBe(true);
    expect(beam.lengthFx).toBe(35_840);
    expect(beam.x).toBe(a.x);
    expect(beam.angleAng).toBe(0);
    // Losing an endpoint snaps every fence that touched it the same tick (never an orphaned beam).
    a.hpSub = 0;
    tick(world, REG, 1);
    expect(beam.active).toBe(false);
    expect(activeBullets(world).filter((x) => x.isBeam && (x.sourceEnemyUid === a.uid || x.secondarySourceEnemyUid === a.uid))).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* (3) Shield Relay                                                    */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (3) Shield Relay', () => {
  const RELAY = enemy('sm_relay', { shieldRelay: { drBps: 7_000, radiusFx: 60_000, maxAllies: 2, staggerTicks: 45 } });
  const ALLY = enemy('sm_ally');

  it('projects 65–80% DR onto the ≤ 2 nearest allies (distance, then uid) inside the radius and never onto boss parts', () => {
    const REG = registryWith([RELAY, ALLY], sector([segment()]));
    const world = makeWorld(REG);
    const projector = spawnUnit(world, REG, 'sm_relay' as EnemyId, 34_560, 25_600);
    const near = spawnUnit(world, REG, 'sm_ally' as EnemyId, 44_800, 25_600);
    const tieLow = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560 - 10_240, 25_600);
    const tieHigh = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560, 25_600 + 10_240);
    const far = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560, 25_600 + 65_536);
    tick(world, REG, 1);
    expect(near.shieldedByUid).toBe(projector.uid);
    // tieLow / tieHigh sit at the same distance: the lower uid takes the second slot.
    expect(tieLow.shieldedByUid).toBe(projector.uid);
    expect(tieHigh.shieldedByUid).toBe(-1);
    expect(far.shieldedByUid).toBe(-1);
    expect(near.shieldedByUid === tieLow.shieldedByUid).toBe(true);
    // The projection is a real damage reduction on the recipient, from every direction.
    expect(enemyIncomingDamageBps(world, REG, near, near.x + 5_120, near.y)).toBe(BPS_ONE - 7_000);
    expect(enemyIncomingDamageBps(world, REG, near, near.x, near.y - 5_120)).toBe(BPS_ONE - 7_000);
    expect(enemyIncomingDamageBps(world, REG, tieHigh, tieHigh.x, tieHigh.y + 5_120)).toBe(BPS_ONE);
    expect(enemyIncomingDamageBps(world, REG, far, far.x, far.y + 5_120)).toBe(BPS_ONE);
    // The relay band is clamped to 65–80%.
    const CLAMP = registryWith(
      [enemy('sm_relay_hi', { shieldRelay: { drBps: 9_999, radiusFx: 60_000, maxAllies: SHIELD_RELAY_MAX_ALLIES, staggerTicks: 10 } }), ALLY],
      sector([segment()]),
    );
    const worldHi = makeWorld(CLAMP);
    const hi = spawnUnit(worldHi, CLAMP, 'sm_relay_hi' as EnemyId, 34_560, 25_600);
    const shielded = spawnUnit(worldHi, CLAMP, 'sm_ally' as EnemyId, 34_560 + 2_048, 25_600);
    tick(worldHi, CLAMP, 1);
    expect(enemyIncomingDamageBps(worldHi, CLAMP, shielded, shielded.x, shielded.y + 5_120)).toBe(BPS_ONE - SHIELD_RELAY_DR_MAX_BPS);
    expect(hi.shieldedByUid).toBe(-1);
    // Boss parts are never shielded, even with the projector parked on top of them.
    const BOSS = registryWith([RELAY, ALLY], sector([segment()]));
    const bossWorld = makeWorld(BOSS);
    spawnBoss(bossWorld, 'boss_s1_colossus', BOSS);
    const onBoss = spawnUnit(bossWorld, BOSS, 'sm_relay' as EnemyId, 34_560, 23_040);
    tick(bossWorld, BOSS, 130);
    expect(onBoss.active).toBe(true);
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = bossWorld.pools.enemies[i] as EnemySlot;
      if (slot.active && slot.bossPartId !== null) expect(slot.shieldedByUid).toBe(-1);
    }
  });

  it('losing the projector drops every recipient shield and staggers them for 45 ticks', () => {
    const REG = registryWith([RELAY, ALLY], sector([segment()]));
    const world = makeWorld(REG);
    const projector = spawnUnit(world, REG, 'sm_relay' as EnemyId, 34_560, 25_600);
    const a = spawnUnit(world, REG, 'sm_ally' as EnemyId, 44_800, 25_600);
    const b = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560 + 20_480, 25_600);
    tick(world, REG, 1);
    expect([a.shieldedByUid, b.shieldedByUid]).toEqual([projector.uid, projector.uid]);
    // Shot down mid-projection (shields were handed out earlier this same tick): every recipient is staggered.
    fireShotAt(world, REG, projector.x, projector.y, 50_000);
    expect(projector.active).toBe(false);
    expect([a.shieldedByUid, b.shieldedByUid]).toEqual([-1, -1]);
    expect(enemyIncomingDamageBps(world, REG, a, a.x, a.y + 5_120)).toBe(BPS_ONE);
    expect(enemyJammedAt(a, world.tick)).toBe(true);
    expect(enemyJammedAt(b, world.tick)).toBe(true);
    for (let i = 0; i < 45; i++) tick(world, REG, 1);
    expect(enemyJammedAt(a, world.tick)).toBe(false);
    expect(enemyJammedAt(b, world.tick)).toBe(false);
    expect(SHIELD_RELAY_DR_MIN_BPS).toBeLessThanOrEqual(7_000);
  });
});

/* ------------------------------------------------------------------ */
/* (4) Directional Armor / Reflector stance                            */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (4) Directional Armor / Reflector stance', () => {
  it('frontal ±60° 80% DR unfolds on the charge, faces the nearest pilot and drops after the vent', () => {
    const REG = registryWith(
      [
        enemy('sm_bulwark', {
          directionalArmor: { drBps: 8_000, halfAngleAng: 171, stanceAttackIndex: 0, stanceLeadTicks: 20, stanceHoldTicks: 30 },
          attacks: [atk({ firstShotDelayTicks: 60, cooldownTicks: 600 })],
        }),
      ],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_bulwark' as EnemyId, 34_560, 25_600);
    placePilot(world, 34_560, 76_800);
    tick(world, REG, 10);
    expect(unit.stanceTicks).toBe(0);
    // Folded: every direction takes full damage.
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y + 5_120)).toBe(BPS_ONE);
    const openedAt = tickUntil(world, REG, () => unit.stanceTicks > 0, 80) + 10;
    // Unfolds `stanceLeadTicks` before the attack clock fires, facing the pilot straight below (+Y = 256).
    expect(openedAt).toBe(60 - 20);
    expect(unit.poseAngle1024).toBe(256);
    expect(unit.poseAngle1024).toBe(fxAtan2(pilotOf(world).y - unit.y, pilotOf(world).x - unit.x));
    // Open: frontal hits inside ±60° take 20%, everything outside the arc takes full damage.
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y + 5_120)).toBe(BPS_ONE - 8_000);
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 3_620, unit.y + 3_620)).toBe(BPS_ONE - 8_000); // +45°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x - 3_620, unit.y + 3_620)).toBe(BPS_ONE - 8_000); // −45°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 4_352, unit.y + 2_721)).toBe(BPS_ONE - 8_000); // +58°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x - 4_352, unit.y + 2_721)).toBe(BPS_ONE - 8_000); // −58°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 4_642, unit.y + 2_164)).toBe(BPS_ONE); // +65°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x - 4_642, unit.y + 2_164)).toBe(BPS_ONE); // −65°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y - 5_120)).toBe(BPS_ONE);
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 5_120, unit.y)).toBe(BPS_ONE);
    // Holds through the charge, then folds.
    for (let i = 0; i < 29; i++) tick(world, REG, 1);
    expect(unit.stanceTicks).toBe(1);
    tick(world, REG, 1);
    expect(unit.stanceTicks).toBe(0);
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y + 5_120)).toBe(BPS_ONE);
  });

  it('a reflector stance answers each frontal hit from ≥ 48 px with one rate-limited counter; closer or flanking hits get none', () => {
    const REG = registryWith(
      [
        enemy('sm_prism', {
          directionalArmor: {
            drBps: 0,
            halfAngleAng: 128,
            stanceAttackIndex: 0,
            stanceLeadTicks: 10,
            stanceHoldTicks: 40,
            reflector: true,
            reflectAttack: atk({ firstShotDelayTicks: 1, cooldownTicks: 30 }),
          },
          attacks: [atk({ firstShotDelayTicks: 40, cooldownTicks: 600 })],
        }),
      ],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_prism' as EnemyId, 34_560, 25_600);
    placePilot(world, 34_560, 76_800);
    tickUntil(world, REG, () => unit.stanceTicks > 0, 80);
    expect(unit.poseAngle1024).toBe(256);
    const armor = (REG.enemies['sm_prism' as EnemyId] as EnemyDef).directionalArmor?.reflectAttack ?? null;
    // Inside 48 px: suppressed. Exactly 48 px and beyond: the authored counter, once per cooldown.
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + REFLECTOR_MIN_RANGE_FX - 1)).toBeNull();
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + REFLECTOR_MIN_RANGE_FX)).toEqual(armor);
    expect(reflectorAnswers(world, REG, unit, unit.x + 10_240, unit.y + 10_240)).toBeNull();
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y - 20_480)).toBeNull();
    for (let i = 0; i < 30; i++) tick(world, REG, 1);
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + 20_480)).toBeNull();
    // Out of the stance: silent again.
    tickUntil(world, REG, () => unit.stanceTicks === 0, 60);
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + 20_480)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* (5) Returning / Split-on-Death ordnance                             */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (5) Returning / Split-on-Death ordnance', () => {
  it('a returning round flies out, then steers back toward its muzzle at its own speed', () => {
    const REG = registryWith([enemy('sm_ace')], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_ace' as EnemyId, 10_240, 10_240);
    placePilot(world, 60_000, 85_000);
    spawnEnemyAttack(
      world,
      unit.uid,
      unit.x,
      unit.y,
      atk({ firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 512, returnAfterTicks: 20, rangeFx: 200_000 }),
      false,
      REG,
    );
    const bullet = activeBullets(world)[0];
    expect(bullet).toBeDefined();
    const round = bullet as NonNullable<(typeof world.pools.enemyBullets)[number]>;
    expect(round.returnAfterTicks).toBe(20);
    const muzzleX = round.x;
    const muzzleY = round.y;
    const away = fxHypot(round.x - muzzleX, round.y - muzzleY);
    tick(world, REG, 10);
    const outDist = fxHypot(round.x - muzzleX, round.y - muzzleY);
    expect(away).toBe(0);
    // 10 ticks × 2 px/t along the Q8-quantized aim direction.
    expect(outDist).toBeGreaterThanOrEqual(5_050);
    expect(outDist).toBeLessThanOrEqual(5_120);
    // Homing leg: velocity points at the muzzle, speed kept (Q8 aim quantization may drop a unit or two).
    tickUntil(world, REG, () => round.ageTicks >= 20, 20);
    tick(world, REG, 2);
    expect(fxHypot(round.vx, round.vy)).toBeGreaterThanOrEqual(505);
    expect(fxHypot(round.vx, round.vy)).toBeLessThanOrEqual(512);
    const toMuzzleX = muzzleX - round.x;
    const toMuzzleY = muzzleY - round.y;
    expect(round.vx * toMuzzleX + round.vy * toMuzzleY).toBeGreaterThan(0);
    const beforeDist = fxHypot(toMuzzleX, toMuzzleY);
    tick(world, REG, 1);
    expect(fxHypot(muzzleX - round.x, muzzleY - round.y)).toBeLessThan(beforeDist);
  });

  it('split-on-death: braking cluster bomblets fan out of the wreck, arm over 12t and chain-detonate inside 44 px', () => {
    const SPLIT = {
      count: 4,
      spreadAng: 1024,
      speedFx: 384,
      brakeAfterTicks: 15,
      chainRadiusFx: SPLIT_CHAIN_RADIUS_FX,
      damageSub: 1_500,
      radiusFx: 512,
      maxAgeTicks: 400,
    };
    const make = (chainRadiusFx: number): { readonly world: WorldState; readonly REG: ContentRegistry } => {
      const REG = registryWith([enemy('sm_splitter', { splitOnDeath: { ...SPLIT, chainRadiusFx } })], sector([segment()]));
      const world = makeWorld(REG);
      const unit = spawnUnit(world, REG, 'sm_splitter' as EnemyId, 34_560, 25_600);
      placePilot(world, 34_560, PLAYER_MIN_Y_FX + 4_096);
      unit.hpSub = 0;
      tick(world, REG, 1);
      return { world, REG };
    };
    const { world, REG } = make(SPLIT_CHAIN_RADIUS_FX);
    let bomblets = activeBullets(world);
    expect(bomblets).toHaveLength(4);
    const uids = bomblets.map((b) => b.uid).sort((a, b) => a - b);
    for (const b of bomblets) {
      expect(b.ordnanceKind).toBe('mine');
      expect(b.telegraphTicks).toBe(12);
      expect(b.brakeAfterTicks).toBe(15);
      expect(b.chainRadiusFx).toBe(SPLIT_CHAIN_RADIUS_FX);
      expect(fxHypot(b.vx, b.vy)).toBe(384);
    }
    // The fan covers the four authored directions.
    expect(new Set(bomblets.map((b) => b.angleAng)).size).toBe(4);
    tickUntil(world, REG, () => bomblets.every((b) => fxHypot(b.vx, b.vy) === 0), 40);
    tickUntil(world, REG, () => bomblets.every((b) => b.telegraphTicks === 0), 20);
    bomblets = activeBullets(world);
    expect(bomblets).toHaveLength(4);
    // The pilot brushes one armed bomblet: its contact detonation wipes the whole cluster through the 44 px
    // chain, and the i-frames from the first blast keep the other three from hitting again.
    const target = bomblets[0]!;
    pilotOf(world).shieldCharges = 2;
    pilotOf(world).iFrames = 0;
    placePilot(world, target.x, target.y);
    tick(world, REG, 1);
    expect(activeBullets(world).filter((b) => uids.includes(b.uid))).toHaveLength(0);
    expect(pilotOf(world).shieldCharges).toBe(1);
    // Control: without the chain radius only the touched round goes up.
    const solo = make(0);
    tickUntil(solo.world, solo.REG, () => activeBullets(solo.world).every((b) => fxHypot(b.vx, b.vy) === 0 && b.telegraphTicks === 0), 60);
    const soloTarget = activeBullets(solo.world)[0]!;
    pilotOf(solo.world).shieldCharges = 2;
    pilotOf(solo.world).iFrames = 0;
    placePilot(solo.world, soloTarget.x, soloTarget.y);
    tick(solo.world, solo.REG, 1);
    expect(activeBullets(solo.world)).toHaveLength(3);
  });
});

/* ------------------------------------------------------------------ */
/* (6) Stage Vector / Vortex fields, fissures, lightning, blast doors  */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (6) Stage Vector / Vortex fields', () => {
  const EVENTS: readonly StageHazardEventDef[] = [
    { atTick: 10, kind: 'wind', forceFx: 999, telegraphTicks: 20, durationTicks: 30, xFx: 0 },
    { atTick: 10, kind: 'slag_jet', forceFx: 0, xFx: 20_480, halfWFx: 5_120, damageSub: 300, telegraphTicks: 10, durationTicks: 40 },
    { atTick: 10, kind: 'lightning_column', forceFx: 0, xFx: 48_640, halfWFx: 2_560, damageSub: 300, telegraphTicks: 5, durationTicks: 20 },
    { atTick: 10, kind: 'vortex_field', forceFx: 500, xFx: 34_560, yFx: 46_080, radiusFx: 40_960, telegraphTicks: 5, durationTicks: 80 },
    { atTick: 60, kind: 'solid_wall', forceFx: 256, xFx: 34_560, yFx: 61_440, radiusFx: 4_096, halfWFx: 1_024, telegraphTicks: 0, durationTicks: 300 },
  ];

  it('a telegraphed crosswind (≤ 80 fx/t) curves loose ordnance and drifts the pilot, never bullets or beams', () => {
    const REG = registryWith([enemy('sm_ace')], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_ace' as EnemyId, 10_240, 10_240);
    placePilot(world, 10_240, 85_000);
    spawnEnemyAttack(world, unit.uid, unit.x, unit.y, atk({ ordnanceKind: 'mine', firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 0 }), false, REG);
    spawnEnemyAttack(world, unit.uid, unit.x + 2_560, unit.y, atk({ firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 0 }), false, REG);
    const [mine, orb] = activeBullets(world) as [NonNullable<(typeof world.pools.enemyBullets)[number]>, NonNullable<(typeof world.pools.enemyBullets)[number]>];
    expect(mine.ordnanceKind).toBe('mine');
    expect(orb.ordnanceKind).toBe('none');
    const mineX = mine.x;
    // Calm until the event fires (the cue rides the firing tick), then a 20-tick telegraph with no force.
    tickUntil(world, REG, () => getEvents(world.events).some((e) => e.kind === 'wind_right'), 30);
    expect(world.stageMech.windTelegraphTicks).toBeGreaterThan(0);
    expect(world.stageWindForceFx).toBe(0);
    expect(mine.x).toBe(mineX);
    tickUntil(world, REG, () => world.stageWindForceFx !== 0, 30);
    // Live: the authored 999 is capped at MAX_STAGE_WIND_FORCE_FX (80 fx/t). The tick the wind rises already
    // carried everything once, so the drift is measured from here.
    expect(world.stageWindForceFx).toBe(MAX_STAGE_WIND_FORCE_FX);
    expect(world.stageMech.windActiveTicks).toBeLessThanOrEqual(30);
    const mineX0 = mine.x;
    const orbX0 = orb.x;
    const pilotX0 = pilotOf(world).x;
    tick(world, REG, 10);
    expect(mine.x - mineX0).toBe(10 * MAX_STAGE_WIND_FORCE_FX);
    expect(orb.x).toBe(orbX0);
    expect(pilotOf(world).x - pilotX0).toBeGreaterThan(0);
    expect(pilotOf(world).x - pilotX0).toBeLessThanOrEqual(10 * (Math.max(MAX_STAGE_WIND_FORCE_FX, 90) + 2));
    // The wind dies after its duration.
    tickUntil(world, REG, () => world.stageWindForceFx === 0, 40);
    expect(world.stageMech.windActiveTicks).toBe(0);
    const settledX = mine.x;
    tick(world, REG, 5);
    expect(mine.x).toBe(settledX);
  });

  it('fissures and lightning columns telegraph, then hurt only the pilot inside the column', () => {
    const REG = registryWith([], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    placePilot(world, 20_480, 70_000);
    pilotOf(world).shieldCharges = 2;
    tickUntil(world, REG, () => hazardsOfKind(world, 'slag_jet').length === 1, 20);
    const jet = hazardsOfKind(world, 'slag_jet')[0]!;
    expect([jet.shape, jet.halfWFx, jet.halfHFx, jet.pilot]).toEqual(['rect', 5_120, PLAYFIELD_H_FX, -1]);
    expect(hazardsOfKind(world, 'lightning_column')[0]?.halfWFx).toBe(2_560);
    // Telegraph: standing in the fissure costs nothing until its last telegraph tick has run out.
    expect(jet.telegraphTicks).toBeGreaterThan(0);
    while (jet.telegraphTicks > 1) {
      pilotOf(world).iFrames = 0;
      placePilot(world, 20_480, 70_000);
      tick(world, REG, 1);
      expect(pilotOf(world).shieldCharges).toBe(2);
    }
    expect(jet.telegraphTicks).toBe(1);
    // Live column: one shield charge goes, then the pilot's i-frames carry them out.
    pilotOf(world).iFrames = 0;
    placePilot(world, 20_480, 70_000);
    tick(world, REG, 1);
    expect(pilotOf(world).shieldCharges).toBe(1);
    // Outside both columns (and after they burn out): untouched.
    pilotOf(world).iFrames = 0;
    pilotOf(world).shieldCharges = 2;
    placePilot(world, 34_560, 70_000);
    tick(world, REG, 1);
    expect(pilotOf(world).shieldCharges).toBe(2);
    tickUntil(world, REG, () => hazardsOfKind(world, 'slag_jet').length === 0, 80);
    expect(hazardsOfKind(world, 'lightning_column')).toHaveLength(0);
  });

  it('a vortex field (≤ 70 fx/t) pulls the pilot and loose medals to its centre and overcharges each medal exactly once', () => {
    const REG = registryWith([], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    tickUntil(world, REG, () => hazardsOfKind(world, 'vortex_field').length === 1, 20);
    const vortex = hazardsOfKind(world, 'vortex_field')[0]!;
    expect(vortex.forceFx).toBe(MAX_VORTEX_FORCE_FX);
    expect(vortex.radiusFx).toBe(40_960);
    spawnPickup(world, 'medal', 34_560 + 20_480, 46_080, 200);
    spawnPickup(world, 'medal', 34_560 - 5_120, 46_080 + 60_000, 200);
    const [inside, outside] = world.pools.pickups.filter((pk) => pk.active);
    expect(inside).toBeDefined();
    expect(outside).toBeDefined();
    // Telegraph: nothing moves yet.
    tick(world, REG, 3);
    expect(inside!.x).toBe(34_560 + 20_480);
    expect(inside!.value).toBe(200);
    placePilot(world, 34_560 + 30_720, 46_080);
    // The tick the telegraph runs out already pulls (the field is stepped after the hazard clock).
    tickUntil(world, REG, () => vortex.telegraphTicks === 0, 10);
    const medalDist0 = fxHypot(vortex.x - inside!.x, vortex.y - inside!.y);
    const pilotDist0 = fxHypot(vortex.x - pilotOf(world).x, vortex.y - pilotOf(world).y);
    const outsideY = outside!.y;
    tick(world, REG, 1);
    const medalPull = medalDist0 - fxHypot(vortex.x - inside!.x, vortex.y - inside!.y);
    const pilotPull = pilotDist0 - fxHypot(vortex.x - pilotOf(world).x, vortex.y - pilotOf(world).y);
    // Radial pull of at most 70 fx/t (the idle pilot closes by 66–70; the medal's own 160 fx/t drift cuts
    // its radial closing to a little less, never past the cap).
    expect(pilotPull).toBeGreaterThan(MAX_VORTEX_FORCE_FX - 4);
    expect(pilotPull).toBeLessThanOrEqual(MAX_VORTEX_FORCE_FX);
    expect(medalPull).toBeGreaterThan(MAX_VORTEX_FORCE_FX - 12);
    expect(medalPull).toBeLessThanOrEqual(MAX_VORTEX_FORCE_FX);
    // Overcharged ×2 once, never compounding; the medal outside the field only drifts.
    expect(inside!.value).toBe(200 * VORTEX_MEDAL_MULT);
    tick(world, REG, 30);
    expect(inside!.value).toBe(200 * VORTEX_MEDAL_MULT);
    expect(outside!.value).toBe(200);
    expect(outside!.x).toBe(34_560 - 5_120);
    expect(outside!.y).toBe(outsideY);
  });

  it('stage blast doors are solid walls; a shattered door frees the wall and drops its hidden Medal Cache', () => {
    const REG = registryWith([], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    tickUntil(world, REG, () => hazardsOfKind(world, 'solid_wall').length === 1, 80);
    const door = hazardsOfKind(world, 'solid_wall')[0]!;
    expect(door.ownerUid).toBe(-1);
    expect(door.vx).toBe(256);
    // The spawn tick already spent one telegraph tick.
    expect(door.telegraphTicks).toBe(WALL_SPAWN_TELEGRAPH_TICKS - 1);
    const medalsBefore = world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal').length;
    triggerStageOnDeath(world, 'shatter_door', 0, 0, 0);
    expect(door.active).toBe(false);
    expect(world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal').length).toBe(medalsBefore + 5);
    expect(getEvents(world.events).some((e) => e.kind === 'shatter_door')).toBe(true);
  });

  it('interval events repeat on the segment clock and a segment change clears every stage hazard and the wind', () => {
    const REG = registryWith([], sector([segment([...EVENTS, { atTick: 5, kind: 'lightning_column', forceFx: 0, xFx: 60_000, halfWFx: 1_024, damageSub: 100, telegraphTicks: 0, durationTicks: 4, intervalTicks: 25 }]), segment()]));
    const world = makeWorld(REG);
    const seen = new Set<number>();
    let lastCount = 0;
    for (let t = 0; t < 70; t++) {
      tick(world, REG, 1);
      const live = hazardsOfKind(world, 'lightning_column');
      if (live.length > lastCount) for (const h of live) seen.add(h.uid);
      lastCount = live.length;
    }
    // The repeating column fired three times on its authored clock (ticks 5, 30, 55) alongside the single-shot column.
    expect(seen.size).toBe(4);
    expect(hazardsOfKind(world, 'vortex_field').length + hazardsOfKind(world, 'solid_wall').length).toBeGreaterThan(0);
    world.timeline.segmentIndex = 1;
    world.timeline.segmentTick = 0;
    tick(world, REG, 1);
    expect(world.pools.hazards.filter((h) => h.active).length).toBe(0);
    expect(world.stageWindForceFx).toBe(0);
    expect(world.stageMech.eventTimers).toEqual([]);
  });

  it('a hazard schedule is deterministic: two identical sorties hash identically every tick', () => {
    const REG = registryWith([enemy('sm_breacher', { submerge: { surfaceTicks: 12, telegraphTicks: 4, submergedTicks: 20 }, attacks: [atk({ firstShotDelayTicks: 9, cooldownTicks: 40 })] })], sector([segment(EVENTS)]));
    const a = makeWorld(REG);
    const b = makeWorld(REG);
    for (const w of [a, b]) {
      spawnUnit(w, REG, 'sm_breacher' as EnemyId, 25_600, 25_600);
      spawnUnit(w, REG, 'sm_breacher' as EnemyId, 43_520, 25_600);
    }
    for (let t = 0; t < 400; t++) {
      const input = t % 29 < 8 ? INPUT_BIT.FIRE | INPUT_BIT.LEFT : t % 17 < 5 ? INPUT_BIT.UP : 0;
      stepWorld(a, input, 0, REG);
      stepWorld(b, input, 0, REG);
      expect(computeStateHash(a)).toBe(computeStateHash(b));
    }
  });
});

/* ------------------------------------------------------------------ */
/* (7) Acquisition cones, death triggers & the lethal Reactor Trench   */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (7) Searchlights, death triggers & the Reactor Trench', () => {
  const SPOTTER = enemy('sm_spotter', {
    searchlight: { halfAngleAng: 64, sweepAngVelAng: 4, sweepHalfAng: 16, lockTicks: 30, railAttackIndex: 0 },
    attacks: [atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 24, durationTicks: 18, beamLengthFx: 92_160, bulletRadiusFx: 256, firstShotDelayTicks: 9_999, cooldownTicks: 9_999 })],
  });

  it('the S9 tower cues one lock, warns for 36 ticks and fires for 18', () => {
    const REG = registryWith([], sector([segment()]));
    const world = makeWorld(REG);
    const tower = spawnUnit(world, REG, 'enemy_searchlight_tower', 34_560, 12_800);
    placePilot(world, tower.x, 61_440);
    pilotOf(world).iFrames = 500;
    tickUntil(world, REG, () => activeBullets(world).some((b) => b.isBeam), 200);
    const rail = activeBullets(world).find((b) => b.isBeam)!;
    expect(getEvents(world.events).filter((e) => e.kind === 'sniper_lock')).toHaveLength(1);
    const uid = rail.uid;
    for (let t = 0; t < 54; t++) {
      expect([rail.active, rail.uid, rail.telegraphTicks]).toEqual([true, uid, Math.max(0, 36 - t)]);
      tick(world, REG, 1);
    }
    expect(rail.active).toBe(false);
  });

  it('the searchlight sweeps a triangle wave around straight down, inside ± sweep half-angle', () => {
    expect(searchlightSweepAng(0, 4, 16)).toBe(256 - 16);
    expect(searchlightSweepAng(8, 4, 16)).toBe(256 + 16);
    expect(searchlightSweepAng(12, 4, 16)).toBe(256);
    expect(searchlightSweepAng(16, 4, 16)).toBe(256 - 16);
    expect(searchlightSweepAng(20, 4, 16)).toBe(256);
    expect(searchlightSweepAng(24, 4, 16)).toBe(256 + 16);
    expect(searchlightSweepAng(28, 4, 16)).toBe(256);
    expect(searchlightSweepAng(128, 4, 16)).toBe(256 - 16);
    let previous = searchlightSweepAng(0, 4, 16);
    for (let age = 1; age < 300; age++) {
      const ang = searchlightSweepAng(age, 4, 16);
      expect(ang).toBeGreaterThanOrEqual(256 - 16);
      expect(ang).toBeLessThanOrEqual(256 + 16);
      expect(Math.abs(ang - previous)).toBeLessThanOrEqual(4);
      previous = ang;
    }
  });

  it('a pilot held in the cone for `lockTicks` is sniped at their locked position, then cannot be re-locked for 150t', () => {
    const REG = registryWith([SPOTTER], sector([segment()]));
    const world = makeWorld(REG);
    const spotter = spawnUnit(world, REG, 'sm_spotter' as EnemyId, 34_560, 20_480);
    placePilot(world, 34_560, 20_480 + 40_960);
    pilotOf(world).iFrames = 9_999;
    tick(world, REG, 1);
    const cone = hazardsOfKind(world, 'searchlight_cone')[0];
    expect(cone?.ownerUid).toBe(spotter.uid);
    expect(cone?.forceFx).toBe(64);
    // 29 ticks in the cone: spotted, not yet locked.
    tick(world, REG, 28);
    expect(at(world.stageMech.searchlightSpotTicks, 0)).toBe(29);
    expect(activeBullets(world)).toHaveLength(0);
    tick(world, REG, 1);
    expect(at(world.stageMech.searchlightSpotTicks, 0)).toBe(0);
    expect(at(world.stageMech.searchlightCooldownTicks, 0)).toBe(150);
    expect(getEvents(world.events).filter((e) => e.kind === 'sniper_lock')).toHaveLength(1);
    const rail = activeBullets(world)[0];
    expect(rail?.isBeam).toBe(true);
    expect(rail?.sourceEnemyUid).toBe(spotter.uid);
    expect(rail?.telegraphTicks).toBeGreaterThanOrEqual(22);
    expect(rail?.telegraphTicks).toBeLessThanOrEqual(24);
    // The rail launches from the searchlight along the locked line (the pilot sat straight below it).
    expect(rail?.x).toBe(spotter.x);
    expect(rail?.y).toBe(spotter.y);
    expect(rail?.angleAng).toBe(256);
    // Still standing in the beam: no second lock until the re-lock cooldown has run out (the spot clock keeps
    // counting while the pilot stays in the cone; only the lock is gated).
    tick(world, REG, 120);
    expect(at(world.stageMech.searchlightCooldownTicks, 0)).toBe(30);
    expect(activeBullets(world).filter((b) => b.isBeam)).toHaveLength(0);
    tickUntil(world, REG, () => activeBullets(world).some((b) => b.isBeam), 80);
    expect(at(world.stageMech.searchlightCooldownTicks, 0)).toBe(150);
    // A pilot outside the cone is never spotted, and the cone dies with its searchlight.
    const OUT = registryWith([SPOTTER], sector([segment()]));
    const outWorld = makeWorld(OUT);
    const outSpotter = spawnUnit(outWorld, OUT, 'sm_spotter' as EnemyId, 34_560, 20_480);
    placePilot(outWorld, 4_096, 20_480);
    tick(outWorld, OUT, 120);
    expect(outWorld.stageMech.searchlightSpotTicks[0]).toBe(0);
    expect(activeBullets(outWorld)).toHaveLength(0);
    expect(hazardsOfKind(outWorld, 'searchlight_cone')).toHaveLength(1);
    outSpotter.hpSub = 0;
    tick(outWorld, OUT, 1);
    expect(hazardsOfKind(outWorld, 'searchlight_cone')).toHaveLength(0);
  });

  it('`onDeathTrigger`: a slag surge wipes the ground units in its column, an arc discharge chains through 4 units, props break doors', () => {
    const REG = registryWith(
      [
        enemy('sm_prop_surge', { layer: 'ground', onDeathTrigger: 'slag_surge' }),
        enemy('sm_prop_arc', { onDeathTrigger: 'arc_discharge' }),
        enemy('sm_grunt', { layer: 'ground', maxHpSub: 5_000 }),
        enemy('sm_flyer', { maxHpSub: 5_000 }),
      ],
      sector([segment([{ atTick: 200, kind: 'solid_wall', forceFx: 0, xFx: 34_560, yFx: 61_440, radiusFx: 4_096, halfWFx: 1_024, telegraphTicks: 0, durationTicks: 900 }])]),
    );
    const world = makeWorld(REG);
    placePilot(world, 34_560, 85_000);
    const prop = spawnUnit(world, REG, 'sm_prop_surge' as EnemyId, 20_480, 30_720);
    const gruntIn = spawnUnit(world, REG, 'sm_grunt' as EnemyId, 22_480, 35_000);
    const gruntOut = spawnUnit(world, REG, 'sm_grunt' as EnemyId, 20_480 + 12_288 + 4_096, 35_000);
    const flyerIn = spawnUnit(world, REG, 'sm_flyer' as EnemyId, 20_480, 35_000);
    prop.hpSub = 0;
    tick(world, REG, 1);
    expect(prop.active).toBe(false);
    const surge = hazardsOfKind(world, 'slag_jet')[0];
    expect(surge?.pilot).toBe(0);
    // 30-tick telegraph, then the surge wipes the ground unit in its column (not the flyer, not the unit outside).
    tick(world, REG, 29);
    expect(gruntIn.hpSub).toBe(5_000);
    expect(surge?.telegraphTicks).toBe(1);
    tickUntil(world, REG, () => !gruntIn.active, 20);
    expect(gruntIn.active).toBe(false);
    expect(gruntOut.active).toBe(true);
    expect(gruntOut.hpSub).toBe(5_000);
    expect(flyerIn.hpSub).toBe(5_000);
    expect(pilotOf(world).stats.kills).toBe(1);
    // Arc discharge: nearest-first chain through up to 4 units inside 160 px of the last strike.
    const arcProp = spawnUnit(world, REG, 'sm_prop_arc' as EnemyId, 30_720, 20_480);
    const chain: EnemySlot[] = [];
    for (let i = 0; i < 6; i++) chain.push(spawnUnit(world, REG, 'sm_flyer' as EnemyId, 30_720 + 6_144 * (i + 1), 20_480));
    arcProp.hpSub = 0;
    tick(world, REG, 1);
    for (let i = 0; i < 4; i++) expect(chain[i]!.hpSub, `chain ${i}`).toBe(5_000 - 12_000);
    for (let i = 4; i < 6; i++) expect(chain[i]!.hpSub, `chain ${i}`).toBe(5_000);
    expect(hazardsOfKind(world, 'lightning_column')).toHaveLength(4);
    // The stage door opens for a prop that shatters it.
    tickUntil(world, REG, () => hazardsOfKind(world, 'solid_wall').length === 1, 220);
    expect(hazardsOfKind(world, 'solid_wall')).toHaveLength(1);
    triggerStageOnDeath(world, 'shatter_door', 0, 0, 0);
    expect(hazardsOfKind(world, 'solid_wall')).toHaveLength(0);
  });

  it('the Reactor Trench opens smoothly from 240 px to its 120 px end width (≤ field width, ≥ 64 px corridor), telegraphs before turning lethal and kills on contact', () => {
    const TRENCH: TrenchDef = { startHalfWFx: 30_720, endHalfWFx: 15_360, rampTicks: 60, telegraphTicks: 20 };
    const REG = registryWith([], sector([segment([], { trench: TRENCH })]));
    const world = makeWorld(REG);
    tick(world, REG, 1);
    const walls = hazardsOfKind(world, 'trench_wall');
    expect(walls).toHaveLength(2);
    const [left, right] = walls as [typeof walls[number], typeof walls[number]];
    const corridor = (): number => right.x - right.halfWFx - (left.x + left.halfWFx);
    // One ramp tick in: the authored 240 px opening, narrowing tick by tick (never the old 174 px solid-wall cap).
    expect(corridor()).toBe(2 * (30_720 + divTrunc((15_360 - 30_720) * 1, 60)));
    tickUntil(world, REG, () => world.timeline.segmentTick >= 60, 70);
    expect(corridor()).toBe(2 * 15_360);
    expect(corridor()).toBeGreaterThanOrEqual(TRENCH_MIN_CORRIDOR_FX);
    expect(corridor()).toBeLessThanOrEqual(PLAYFIELD_W_FX);
    expect(TRENCH_MIN_CORRIDOR_FX).toBe(16_384);
    expect(left.damageSub).toBe(999_999);
    // Grace: the walls telegraph for 20 ticks before contact means anything.
    const GRACE = registryWith([], sector([segment([], { trench: { ...TRENCH, rampTicks: 1, telegraphTicks: 20 } })]));
    const graceWorld = makeWorld(GRACE);
    tick(graceWorld, GRACE, 1);
    const graceLeft = hazardsOfKind(graceWorld, 'trench_wall').find((h) => h.budgetRemainingSub < 0)!;
    // Grace: the walls telegraph for 20 ticks before contact means anything (the tick the telegraph runs out
    // is already lethal, so the pilot only stands inside while more than one telegraph tick is left).
    while (graceLeft.telegraphTicks > 1) {
      placePilot(graceWorld, 5_120, 60_000);
      pilotOf(graceWorld).iFrames = 0;
      tick(graceWorld, GRACE, 1);
      expect(pilotOf(graceWorld).shieldCharges).toBe(pilotOf(world).shieldCharges);
    }
    // Lethal after the grace: a shield charge absorbs one contact, a bare pilot dies.
    const shieldsBefore = pilotOf(graceWorld).shieldCharges;
    let waited = 0;
    while (pilotOf(graceWorld).shieldCharges === shieldsBefore && waited < 10) {
      pilotOf(graceWorld).iFrames = 0;
      placePilot(graceWorld, 5_120, 60_000);
      tick(graceWorld, GRACE, 1);
      waited += 1;
    }
    expect(waited).toBeLessThan(10);
    expect(pilotOf(graceWorld).shieldCharges).toBe(shieldsBefore - 1);
    const death = registryWith([], sector([segment([], { trench: { ...TRENCH, rampTicks: 1, telegraphTicks: 0 } })]));
    const deathWorld = makeWorld(death);
    tick(deathWorld, death, 1);
    const p = pilotOf(deathWorld);
    p.shieldCharges = 0;
    p.bombs = 0;
    p.lives = 1;
    p.iFrames = 0;
    placePilot(deathWorld, 5_120, 60_000);
    tick(deathWorld, death, 2);
    expect(p.status === 'Eliminated' || deathWorld.phase === 'GameOver').toBe(true);
    // The corridor never closes below 64 px, even with an over-narrow authored end width, and never opens past
    // the field width, even with an over-wide authored start.
    const NARROW = registryWith([], sector([segment([], { trench: { startHalfWFx: 34_560, endHalfWFx: 1_000, rampTicks: 30, telegraphTicks: 0 } })]));
    const narrowWorld = makeWorld(NARROW);
    tick(narrowWorld, NARROW, 40);
    const [narrowLeft, narrowRight] = hazardsOfKind(narrowWorld, 'trench_wall') as [typeof walls[number], typeof walls[number]];
    expect(narrowRight.x - narrowRight.halfWFx - (narrowLeft.x + narrowLeft.halfWFx)).toBe(TRENCH_MIN_CORRIDOR_FX);
    const WIDE = registryWith([], sector([segment([], { trench: { startHalfWFx: 40_000, endHalfWFx: 40_000, rampTicks: 60, telegraphTicks: 0 } })]));
    const wideWorld = makeWorld(WIDE);
    tick(wideWorld, WIDE, 5);
    const [wideLeft, wideRight] = hazardsOfKind(wideWorld, 'trench_wall') as [typeof walls[number], typeof walls[number]];
    expect(wideRight.x - wideRight.halfWFx - (wideLeft.x + wideLeft.halfWFx)).toBe(PLAYFIELD_W_FX);
    // Boss-owned blast walls are a different owner than the stage doors and trench.
    spawnSolidWall(world, { id: 9, xFx: 34_560, yFx: 46_080, halfWFx: 2_048, halfHFx: 1_024, vxFx: 0 }, -2);
    expect(hazardsOfKind(world, 'solid_wall')[0]?.ownerUid).toBe(-2);
  });
});

/* ------------------------------------------------------------------ */
/* Checkpoint Council 1 — P0/P1 runtime fixes (D-082 / D-083)          */
/* ------------------------------------------------------------------ */

describe('Council 1 — blast walls are real enemy cover (P0-1)', () => {
  const RIG_BAIT = rigBoss('boss_sm_bait', [bossCore('sm_bait_core', { offsetYFx: 7_680 })], []);
  const spotterWith = (id: string, friendlyFire: boolean, lockTicks = 30): EnemyDef =>
    enemy(id, {
      searchlight: { halfAngleAng: 32, sweepAngVelAng: 4, sweepHalfAng: 16, lockTicks, railAttackIndex: 0 },
      attacks: [
        atk({
          pattern: 'beam',
          isBeam: true,
          bindToSource: true,
          friendlyFire,
          telegraphTicks: 3,
          durationTicks: 3,
          beamLengthFx: 92_160,
          bulletRadiusFx: 256,
          bulletDamageSub: 2_000,
          firstShotDelayTicks: 9_999,
          cooldownTicks: 9_999,
        }),
      ],
    });

  it('a live blast wall between a searchlight and a pilot is cover: no spot build-up and no lock until the wall is gone', () => {
    const REG = registryWith([spotterWith('sm_spot_cover', false)], sector([segment()]));
    const world = makeWorld(REG);
    const spotter = spawnUnit(world, REG, 'sm_spot_cover' as EnemyId, 34_560, 20_480);
    placePilot(world, 34_560, 20_480 + 40_960);
    pilotOf(world).iFrames = 9_999;
    tick(world, REG, 1);
    const wall = spawnSolidWall(world, { id: 0, xFx: 34_560, yFx: 20_480 + 20_480, halfWFx: 8_192, halfHFx: 2_048, vxFx: 0, durationTicks: 600 }, -1);
    expect(wall).not.toBeNull();
    // While the door telegraphs (24t) the pilot is spotted, but 24 < lockTicks: no lock. Once it materializes
    // the spot resets and stays at zero.
    tick(world, REG, WALL_SPAWN_TELEGRAPH_TICKS + 34);
    expect(wall?.telegraphTicks).toBe(0);
    expect(at(world.stageMech.searchlightSpotTicks, 0)).toBe(0);
    expect(at(world.stageMech.searchlightCooldownTicks, 0)).toBe(0);
    expect(activeBullets(world)).toHaveLength(0);
    // The searchlight itself keeps sweeping its cone; only the pilot behind the wall is unspottable.
    expect(hazardsOfKind(world, 'searchlight_cone')).toHaveLength(1);
    expect(segmentHitsSolidWall(world, spotter.x, spotter.y, pilotOf(world).x, pilotOf(world).y)).toBe(true);
    // Shatter the door: the very same standing pilot locks after the authored 30 ticks.
    triggerStageOnDeath(world, 'shatter_door', 0, 0, 0);
    expect(segmentHitsSolidWall(world, spotter.x, spotter.y, pilotOf(world).x, pilotOf(world).y)).toBe(false);
    tickUntil(world, REG, () => at(world.stageMech.searchlightCooldownTicks, 0) > 0, 40);
    expect(at(world.stageMech.searchlightCooldownTicks, 0)).toBe(150);
    expect(activeBullets(world).some((b) => b.isBeam && b.sourceEnemyUid === spotter.uid)).toBe(true);
  });

  it('a blast wall at telegraphTicks === 1 blocks searchlight lock/rail on its materialization tick (44/45 spot boundary)', () => {
    const REG = registryWith([spotterWith('sm_spot_mat', false, 45)], sector([segment()]));

    // Case A: wall hits telegraphTicks === 1 on the exact 45th spot tick (spot was 44) -> covered, spot resets to 0, no lock/rail.
    const covered = makeWorld(REG);
    const spotterA = spawnUnit(covered, REG, 'sm_spot_mat' as EnemyId, 34_560, 20_480);
    placePilot(covered, 34_560, 20_480 + 40_960);
    pilotOf(covered).iFrames = 9_999;
    tick(covered, REG, 21);
    expect(at(covered.stageMech.searchlightSpotTicks, 0)).toBe(21);
    const wallA = spawnSolidWall(covered, { id: 0, xFx: 34_560, yFx: 20_480 + 20_480, halfWFx: 8_192, halfHFx: 2_048, vxFx: 0, durationTicks: 600 }, -1)!;
    expect(wallA.telegraphTicks).toBe(WALL_SPAWN_TELEGRAPH_TICKS); // 24
    // 23 ticks bring spot from 21 -> 44 while telegraphTicks drops from 24 -> 1.
    tick(covered, REG, WALL_SPAWN_TELEGRAPH_TICKS - 1);
    expect(at(covered.stageMech.searchlightSpotTicks, 0)).toBe(44);
    expect(wallA.telegraphTicks).toBe(1);
    expect(at(covered.stageMech.searchlightCooldownTicks, 0)).toBe(0);
    // Tick 45: wall is at telegraphTicks === 1 during Step 3b (materializes in Step 5), so cover is already active.
    tick(covered, REG, 1);
    expect(wallA.telegraphTicks).toBe(0);
    expect(at(covered.stageMech.searchlightSpotTicks, 0)).toBe(0);
    expect(at(covered.stageMech.searchlightCooldownTicks, 0)).toBe(0);
    expect(activeBullets(covered).some((b) => b.isBeam && b.sourceEnemyUid === spotterA.uid)).toBe(false);

    // Case B: wall is still at telegraphTicks === 2 on the 45th spot tick (spot was 44) -> not yet materialized, lock & rail fire.
    const exposed = makeWorld(REG);
    const spotterB = spawnUnit(exposed, REG, 'sm_spot_mat' as EnemyId, 34_560, 20_480);
    placePilot(exposed, 34_560, 20_480 + 40_960);
    pilotOf(exposed).iFrames = 9_999;
    tick(exposed, REG, 22);
    expect(at(exposed.stageMech.searchlightSpotTicks, 0)).toBe(22);
    const wallB = spawnSolidWall(exposed, { id: 0, xFx: 34_560, yFx: 20_480 + 20_480, halfWFx: 8_192, halfHFx: 2_048, vxFx: 0, durationTicks: 600 }, -1)!;
    tick(exposed, REG, WALL_SPAWN_TELEGRAPH_TICKS - 2);
    expect(at(exposed.stageMech.searchlightSpotTicks, 0)).toBe(44);
    expect(wallB.telegraphTicks).toBe(2);
    tick(exposed, REG, 1);
    expect(wallB.telegraphTicks).toBe(1);
    expect(at(exposed.stageMech.searchlightSpotTicks, 0)).toBe(0);
    expect(at(exposed.stageMech.searchlightCooldownTicks, 0)).toBe(150);
    expect(activeBullets(exposed).some((b) => b.isBeam && b.sourceEnemyUid === spotterB.uid)).toBe(true);
  });

  it('enemy point bullets die on a live blast wall; a beam through one neither hits nor grazes the pilot', () => {
    const REG = registryWith([], sector([segment()]));
    const y = 46_080;
    const fire = (w: WorldState): BulletSlot => {
      const orb = at(w.pools.enemyBullets, allocEnemyBullet(w)) as BulletSlot;
      orb.x = 20_480;
      orb.y = y;
      orb.vx = 1_024;
      orb.vy = 0;
      orb.radiusFx = 384;
      orb.maxAgeTicks = 600;
      return orb;
    };
    // Control: with no wall the bullet reaches the pilot.
    const open = makeWorld(REG);
    placePilot(open, 40_960, y);
    pilotOf(open).iFrames = 0;
    const openShields = pilotOf(open).shieldCharges;
    const openOrb = fire(open);
    tickUntil(open, REG, () => !openOrb.active, 30);
    expect(pilotOf(open).shieldCharges).toBe(openShields - 1);

    const world = makeWorld(REG);
    const p = pilotOf(world);
    placePilot(world, 40_960, y);
    tick(world, REG, 1);
    spawnSolidWall(world, { id: 0, xFx: 30_720, yFx: y, halfWFx: 2_048, halfHFx: 8_192, vxFx: 0, durationTicks: 900 }, -1);
    tick(world, REG, WALL_SPAWN_TELEGRAPH_TICKS + 1);
    const shields = p.shieldCharges;
    // The bullet dies exactly on the wall's left face (x = 28_672), never past it, and the pilot never sees it.
    const orb = fire(world);
    tickUntil(world, REG, () => !orb.active, 30);
    expect(orb.x).toBe(28_672);
    expect(p.shieldCharges).toBe(shields);
    expect(p.status).toBe('Alive');
    // A live hostile beam from the left through the wall: no contact and no graze credit.
    p.iFrames = 0;
    const grazes = p.stats.grazes;
    const beam = spawnBeam(world, 20_480, y, 0, 30_720, 100);
    stepCollisionsShatterAndBeacons(world, REG);
    stepGrazeRing(world, REG);
    expect(p.shieldCharges).toBe(shields);
    expect(p.stats.grazes).toBe(grazes);
    expect(segmentHitsSolidWall(world, beam.x, beam.y, p.x, p.y)).toBe(true);
    // The same beam once the wall is gone: a shatter, then (past the shatter i-frames) a graze.
    clearSolidWalls(world, -1);
    p.iFrames = 0;
    stepCollisionsShatterAndBeacons(world, REG);
    expect(p.shieldCharges).toBe(shields - 1);
    p.iFrames = 0;
    stepGrazeRing(world, REG);
    expect(p.stats.grazes).toBe(grazes + 1);
  });

  it('a `friendlyFire` spotlight rail baits boss parts: the searchlight emitter propagates every authored beam flag', () => {
    const REG = registryWith([spotterWith('sm_bait_spotter', true, 5)], sector([segment()]), [RIG_BAIT]);
    const world = makeWorld(REG);
    spawnBoss(world, 'boss_sm_bait' as BossId, REG);
    settleEntry(world, REG);
    const core = bossSlot(world, 'sm_bait_core');
    const spotter = spawnUnit(world, REG, 'sm_bait_spotter' as EnemyId, 34_560, 8_192);
    placePilot(world, 34_560, 61_440);
    pilotOf(world).iFrames = 9_999;
    const hp0 = core.hpSub;
    tickUntil(world, REG, () => activeBullets(world).some((b) => b.isBeam), 12);
    const rail = activeBullets(world).find((b) => b.isBeam)!;
    expect(rail.sourceEnemyUid).toBe(spotter.uid);
    expect(rail.friendlyFire).toBe(true);
    expect(rail.bindToSource).toBe(true);
    // The acquisition tick starts the full three-frame warning.
    expect(rail.telegraphTicks).toBe(3);
    expect(rail.maxAgeTicks).toBe(3);
    expect(core.hpSub).toBe(hp0);
    // Telegraph (3t), then live (3t): each live tick the rail crossing the core pays × 8 of its own damage as P1
    // player damage, inside P1's Overhaul budget rail (which bites a level-1 spread on a 2_000 SubHp rail).
    tickUntil(world, REG, () => activeBullets(world).every((b) => b.uid !== rail.uid), 10);
    expect(hp0 - core.hpSub).toBe(minInt(3 * 2_000 * 8, bossBudgetSubPerWindow(REG, pilotOf(world))));
    expect(core.lastHitPilot).toBe(0);
    expect(core.lastHitSource).toBe('shot');
    expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
    // Control: the same rail without `friendlyFire` never touches the boss.
    const PLAIN = registryWith([spotterWith('sm_bait_plain', false, 5)], sector([segment()]), [RIG_BAIT]);
    const control = makeWorld(PLAIN);
    spawnBoss(control, 'boss_sm_bait' as BossId, PLAIN);
    settleEntry(control, PLAIN);
    const controlCore = bossSlot(control, 'sm_bait_core');
    spawnUnit(control, PLAIN, 'sm_bait_plain' as EnemyId, 34_560, 8_192);
    placePilot(control, 34_560, 61_440);
    pilotOf(control).iFrames = 9_999;
    const controlHp = controlCore.hpSub;
    tickUntil(control, PLAIN, () => at(control.stageMech.searchlightCooldownTicks, 0) > 0, 12);
    tick(control, PLAIN, 8);
    expect(controlCore.hpSub).toBe(controlHp);
  });
});

describe('D-088 — bullet-aware blast-wall push', () => {
  const REG = registryWith([], sector([segment()]));
  const y = 46_080;

  function slidingWall(halfWFx = 2_048) {
    const world = makeWorld(REG);
    tick(world, REG, 1);
    const p = pilotOf(world);
    p.iFrames = 0;
    // Only the two horizontal exits fit. The wall slides left into the pilot this tick.
    const wall = spawnSolidWall(world, {
      id: 0, xFx: 34_816, yFx: y, halfWFx, halfHFx: 46_080, vxFx: -256,
    }, -1)!;
    wall.telegraphTicks = 0;
    const face = wall.x + wall.vx - wall.halfWFx;
    const pad = p.combatStats.hitboxRadiusFx + 1_024;
    placePilot(world, face - p.combatStats.hitboxRadiusFx + 128, y);
    return { world, p, left: face - pad, right: face + 2 * wall.halfWFx + pad };
  }

  function needle(world: WorldState, x: number, vy = 0): BulletSlot {
    const b = at(world.pools.enemyBullets, allocEnemyBullet(world));
    b.shape = 'needle';
    b.x = x;
    b.y = y - vy;
    b.vy = vy;
    b.radiusFx = 384;
    b.damageSub = 100;
    b.grazeEligible = true;
    b.maxAgeTicks = 600;
    return b;
  }

  it.each([0, 2_048])('avoids a needle at the nearest exit (vy = %i) without granting protection', (vy) => {
    const { world, p, left, right } = slidingWall();
    const shields = p.shieldCharges;
    needle(world, left, vy);
    needle(world, right).telegraphTicks = 6;
    tick(world, REG, 1);
    expect([p.x, p.y]).toEqual([right, y]);
    expect([p.iFrames, p.shieldCharges]).toEqual([0, shields]);
  });

  it('covers the nearest exit for exactly 15 ticks when needles block every valid exit, with no graze', () => {
    const { world, p, left, right } = slidingWall();
    const shields = p.shieldCharges;
    const grazes = p.stats.grazes;
    needle(world, left);
    needle(world, right);
    tick(world, REG, 1);
    expect([p.x, p.y, p.iFrames]).toEqual([left, y, 15]);
    solidWalls(world)[0]!.vx = 0;
    tick(world, REG, 14);
    expect([p.iFrames, p.shieldCharges, p.stats.grazes]).toEqual([1, shields, grazes]);
    tick(world, REG, 1);
    expect(p.shieldCharges).toBe(shields - 1);
  });

  it('avoids a live beam midpoint but respects wall cover on the far side', () => {
    const { world, p, left, right } = slidingWall();
    const source = spawnUnit(world, REG, 'enemy_arc_link_pylon', left - 8_192, y);
    const beam = spawnBeam(world, source.x, y, 0, 32_768, 100);
    beam.sourceEnemyUid = source.uid;
    tick(world, REG, 1);
    expect([p.x, p.iFrames]).toEqual([right, 0]);
  });

  it('avoids a bound beam sweeping onto the nearest exit on the push tick', () => {
    const { world, p, left, right } = slidingWall();
    const shields = p.shieldCharges;
    const source = spawnUnit(world, REG, 'enemy_arc_link_pylon', left - 16_384, y);
    const beam = spawnBeam(world, source.x, y, 992, 32_768, 100);
    beam.sourceEnemyUid = source.uid;
    beam.bindToSource = true;
    beam.beamAngVelAng = 32;
    tick(world, REG, 1);
    expect([beam.active, beam.angleAng]).toEqual([true, 0]);
    expect([p.x, p.iFrames, p.shieldCharges]).toEqual([right, 0, shields]);
  });

  it('allows for a moving fence endpoint on the last warning tick', () => {
    const { world, p, left, right } = slidingWall();
    const source = spawnUnit(world, REG, 'enemy_arc_link_pylon', left - 16_384, y - 1_536);
    const target = spawnUnit(world, REG, 'enemy_arc_link_pylon', left + 16_384, source.y);
    target.vy = 3_072;
    const beam = spawnBeam(world, source.x, source.y, 0, target.x - source.x, 100);
    beam.sourceEnemyUid = source.uid;
    beam.secondarySourceEnemyUid = target.uid;
    beam.bindToSource = true;
    beam.telegraphTicks = 1;
    tick(world, REG, 1);
    expect([beam.active, beam.telegraphTicks, target.y]).toEqual([true, 0, y + 1_536]);
    expect([p.x, p.iFrames]).toEqual([right, 0]);
  });

  it('avoids the blast of a mine whose fuse expires on the push tick outside contact range', () => {
    const { world, p, left, right } = slidingWall();
    const shields = p.shieldCharges;
    const mine = needle(world, left - 12 * 256);
    mine.ordnanceKind = 'mine';
    mine.radiusFx = REG.ordnance.mine!.hitboxRadiusFx;
    mine.ageTicks = mine.maxAgeTicks - 1;
    expect(mine.radiusFx + p.combatStats.hitboxRadiusFx).toBeLessThan(12 * 256);
    tick(world, REG, 1);
    expect([mine.active, mine.ageTicks]).toEqual([false, 600]);
    expect([p.x, p.iFrames, p.shieldCharges]).toEqual([right, 0, shields]);
  });

  it('grants protection when an expiring mine covers both exits through a thin wall', () => {
    const { world, p, left, right } = slidingWall(1_024);
    const mine = needle(world, right - 1_024);
    mine.ordnanceKind = 'mine';
    mine.ageTicks = mine.maxAgeTicks - 1;
    tick(world, REG, 1);
    expect(segmentHitsSolidWall(world, mine.x, mine.y, left, y)).toBe(true);
    expect([mine.active, p.x, p.iFrames]).toEqual([false, left, 15]);
  });

  it('avoids a mortar that finishes its warning on the push tick', () => {
    const { world, p, left, right } = slidingWall();
    const h = at(world.pools.hazards, allocHazard(world));
    h.kind = 'mortar_zone';
    h.shape = 'circle';
    h.x = left;
    h.y = y;
    h.radiusFx = 2_048;
    h.telegraphTicks = 1;
    h.remainingTicks = h.tickInterval = 12;
    tick(world, REG, 1);
    expect([p.x, p.iFrames]).toEqual([right, 0]);
  });

  it('preserves longer protection when all exits are blocked', () => {
    const { world, p, left, right } = slidingWall();
    p.iFrames = 42;
    needle(world, left);
    needle(world, right);
    tick(world, REG, 1);
    expect([p.x, p.iFrames]).toEqual([left, 41]);
  });

  it('cancels an Afterburner dash on a clear push with zero i-frames (D-051)', () => {
    const { world, p, left } = slidingWall();
    solidWalls(world)[0]!.telegraphTicks = 1;
    p.combatStats.systemFlags |= SYS_FLAG.AFTERBURNER_DASH;
    tick(world, REG, 1, INPUT_BIT.ACTIVE | INPUT_BIT.RIGHT);
    expect(p.activeCooldownTicks).toBeGreaterThan(0);
    expect([p.x, p.dashTicksRemaining, p.iFrames]).toEqual([left, 0, 0]);
  });

  it.each([true, false])('protects only a materializing wall overlap (already inside = %s)', (inside) => {
    const { world, p } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.vx = 0;
    wall.telegraphTicks = 1;
    const boundary = wall.x - wall.halfWFx - p.combatStats.hitboxRadiusFx;
    placePilot(world, boundary + (inside ? 100 : -100), y);
    const shields = p.shieldCharges;
    needle(world, boundary - 1_024).telegraphTicks = inside ? 1 : 2;
    needle(world, wall.x + wall.halfWFx + p.combatStats.hitboxRadiusFx + 1_024).telegraphTicks = inside ? 1 : 2;
    tick(world, REG, 1);
    expect([wall.telegraphTicks, wall.remainingTicks]).toEqual([0, wall.maxTicks]);
    if (!inside) {
      tick(world, REG, 1, INPUT_BIT.RIGHT);
      expect(p.shieldCharges).toBe(shields - 1);
    } else {
      expect([p.x, p.iFrames, p.shieldCharges]).toEqual([boundary - 1_024, 15, shields]);
    }
  });

  it('sweeps a player-initiated dash through a needle before stopping at the wall face', () => {
    const { world, p } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.vx = 0;
    wall.remainingTicks -= 10;
    const boundary = wall.x - wall.halfWFx - p.combatStats.hitboxRadiusFx;
    placePilot(world, boundary - 1_850, y);
    p.combatStats.systemFlags |= SYS_FLAG.AFTERBURNER_DASH;
    const bullet = needle(world, boundary - 925);
    const shields = p.shieldCharges;
    tick(world, REG, 1, INPUT_BIT.ACTIVE | INPUT_BIT.RIGHT);
    expect(p.x).toBe(boundary - 1);
    expect([p.dashTicksRemaining, bullet.active, p.shieldCharges]).toEqual([0, false, shields - 1]);
  });

  it('clips a diagonal dash on its original line instead of sliding along the face', () => {
    const { world, p } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.vx = 0;
    const boundary = wall.x - wall.halfWFx - p.combatStats.hitboxRadiusFx;
    placePilot(world, boundary - 800, y);
    p.combatStats.systemFlags |= SYS_FLAG.AFTERBURNER_DASH;
    tick(world, REG, 1, INPUT_BIT.ACTIVE | INPUT_BIT.RIGHT | INPUT_BIT.DOWN);
    expect([p.x, p.y, p.dashTicksRemaining]).toEqual([boundary - 1, y + 799, 0]);
  });

  it('does not grant i-frames when flying into a wall that is sliding toward the pilot', () => {
    const { world, p } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.remainingTicks = wall.maxTicks - 10;
    const hitR = p.combatStats.hitboxRadiusFx;
    const newFace = wall.x + wall.vx - wall.halfWFx;
    // Neither the slide alone nor the step alone reaches: only the pilot's own move closes the gap.
    placePilot(world, newFace - hitR - 600, y);
    const shields = p.shieldCharges;
    needle(world, newFace - hitR - 1_024);
    needle(world, newFace + 2 * wall.halfWFx + hitR + 1_024);
    tick(world, REG, 1, INPUT_BIT.RIGHT);
    expect(p.x).toBe(newFace - hitR - 1_024);
    expect(p.shieldCharges).toBe(shields - 1);
  });

  it('a wall materializing this tick already covers the exit behind it and stops bullets crossing it', () => {
    const { world, p } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.vx = 0;
    wall.telegraphTicks = 1;
    const pad = p.combatStats.hitboxRadiusFx + 1_024;
    const left = wall.x - wall.halfWFx - pad;
    placePilot(world, wall.x - wall.halfWFx, y);
    const source = spawnUnit(world, REG, 'enemy_arc_link_pylon', left - 8_192, y);
    const beam = spawnBeam(world, source.x, y, 0, 32_768, 100);
    beam.sourceEnemyUid = source.uid;
    tick(world, REG, 1);
    expect([p.x, p.iFrames]).toEqual([wall.x + wall.halfWFx + pad, 0]);

    for (const [telegraph, survives] of [[1, false], [3, true]] as const) {
      const lane = slidingWall();
      const cover = solidWalls(lane.world)[0]!;
      cover.vx = 0;
      cover.telegraphTicks = telegraph;
      placePilot(lane.world, 8_192, 85_000);
      const shot = needle(lane.world, cover.x - cover.halfWFx - 256);
      shot.vx = 1_024;
      tick(lane.world, REG, 1);
      expect(shot.active, `telegraph ${telegraph}`).toBe(survives);
    }
  });

  it('does not grant i-frames when walking into an already-materialized static wall (W2-F1)', () => {
    const { world, p, right } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.vx = 0;
    wall.remainingTicks = wall.maxTicks - 10;
    const face = wall.x - wall.halfWFx;
    const hitR = p.combatStats.hitboxRadiusFx;
    const nearLeft = face - hitR - 1_024;
    // Start 100 Fx shy of the face so the first RIGHT tick (736+ Fx/t) overlaps the wall directly.
    placePilot(world, face - hitR - 100, y);
    const shields = p.shieldCharges;
    needle(world, nearLeft);
    needle(world, right);
    tick(world, REG, 1, INPUT_BIT.RIGHT);
    expect(p.x).toBe(nearLeft);
    expect(p.shieldCharges).toBe(shields - 1);
  });

  it('does not phase to the far side when walking into a static wall with a near-only needle (W2-F1)', () => {
    const { world, p } = slidingWall();
    const wall = solidWalls(world)[0]!;
    wall.vx = 0;
    wall.remainingTicks = wall.maxTicks - 10;
    const face = wall.x - wall.halfWFx;
    const hitR = p.combatStats.hitboxRadiusFx;
    const nearLeft = face - hitR - 1_024;
    placePilot(world, face - hitR - 100, y);
    needle(world, nearLeft);
    tick(world, REG, 1, INPUT_BIT.RIGHT);
    expect(p.x).toBe(nearLeft);
    expect(p.x).toBeLessThan(wall.x);
  });
});

describe('Council 1 — blast-wall spacing, safe-push and trench geometry (P0-4, D-082)', () => {
  it('simultaneous walls always fit sum(2·halfW) + (count + 1)·corridor <= field width: a newcomer is narrowed to the room left, or refused', () => {
    const REG = registryWith([], sector([segment()]));
    const world = makeWorld(REG);
    const def = (id: number, xFx: number, vxFx: number) => ({ id, xFx, yFx: 30_720, halfWFx: 4_096, halfHFx: 2_048, vxFx, durationTicks: 900 });
    const a = spawnSolidWall(world, def(0, 16_384, 384), -2);
    const b = spawnSolidWall(world, def(1, 34_560, -512), -2);
    const c = spawnSolidWall(world, def(2, 53_248, 640), -2);
    // 2·4_096 + 2·4_096 + 2·4_096 walls + 4 corridors exceed the field: the third wall is narrowed to the 3_584
    // the first two leave, which makes the whole set fit exactly.
    expect([a?.halfWFx, b?.halfWFx, c?.halfWFx]).toEqual([4_096, 4_096, 1_792]);
    const fits = (): boolean => {
      const ws = solidWalls(world);
      return ws.reduce((sum, w) => sum + 2 * w.halfWFx, 0) + (ws.length + 1) * SOLID_WALL_CORRIDOR_FX <= PLAYFIELD_W_FX;
    };
    expect(fits()).toBe(true);
    expect(solidWalls(world).reduce((sum, w) => sum + 2 * w.halfWFx, 0) + 4 * SOLID_WALL_CORRIDOR_FX).toBe(PLAYFIELD_W_FX);
    // Nothing is left for a fourth wall, however thin: it is refused outright.
    expect(spawnSolidWall(world, { id: 3, xFx: 34_560, yFx: 30_720, halfWFx: 256, halfHFx: 2_048, vxFx: 0 }, -2)).toBeNull();
    expect(solidWalls(world)).toHaveLength(3);
    // The three walls slide and bounce off each other without ever breaking the invariant or overlapping a pilot.
    tick(world, REG, WALL_SPAWN_TELEGRAPH_TICKS + 1);
    for (let t = 0; t < 300; t++) {
      tick(world, REG, 1);
      const ws = solidWalls(world);
      expect(ws).toHaveLength(3);
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i]!;
        expect(w.x - w.halfWFx).toBeGreaterThanOrEqual(SOLID_WALL_CORRIDOR_FX);
        expect(PLAYFIELD_W_FX - (w.x + w.halfWFx)).toBeGreaterThanOrEqual(SOLID_WALL_CORRIDOR_FX);
        if (i > 0) expect(w.x - w.halfWFx - (ws[i - 1]!.x + ws[i - 1]!.halfWFx)).toBeGreaterThanOrEqual(SOLID_WALL_CORRIDOR_FX);
      }
    }
  });

  it('safe-push checks every pilot against both playfield edges and the live trench: a blast wall never shoves P1 or P2 into lethal terrain', () => {
    const TRENCH: TrenchDef = { startHalfWFx: 20_480, endHalfWFx: 20_480, rampTicks: 1, telegraphTicks: 0 };
    const REG = registryWith([], sector([segment([], { trench: TRENCH })]));
    const world = makeWorld(REG, { mode: 'coop' });
    const p1 = at(world.players, 0);
    const p2 = at(world.players, 1);
    expect([p1.active, p2.active]).toEqual([true, true]);
    const y = 46_080;
    // Lethal from tick 1: the open corridor spans x 14_080..55_040.
    tick(world, REG, 1);
    const [trenchL, trenchR] = hazardsOfKind(world, 'trench_wall') as [HazardSlot, HazardSlot];
    const corridorL = trenchL.x + trenchL.halfWFx;
    const corridorR = trenchR.x - trenchR.halfWFx;
    expect([corridorL, corridorR]).toEqual([14_080, 55_040]);
    // Each pilot hugs the face of a wall whose nearest exit (P1 left, P2 right) lies inside a trench wall.
    const wallL = spawnSolidWall(world, { id: 0, xFx: 17_048, yFx: y, halfWFx: 2_048, halfHFx: 2_048, vxFx: 0, durationTicks: 900 }, -2)!;
    spawnSolidWall(world, { id: 1, xFx: 52_072, yFx: y, halfWFx: 2_048, halfHFx: 2_048, vxFx: 0, durationTicks: 900 }, -2);
    placePilot(world, 15_100, y);
    p2.x = 54_020;
    p2.y = y;
    p2.prevX = p2.x;
    p2.prevY = p2.y;
    const shields = [p1.shieldCharges, p2.shieldCharges];
    expect(p1.x - p1.combatStats.hitboxRadiusFx).toBeGreaterThanOrEqual(corridorL);
    expect(p2.x + p2.combatStats.hitboxRadiusFx).toBeLessThanOrEqual(corridorR);
    // The walls materialize and push: both trench-side candidates are refused and both pilots go up instead.
    tickUntil(world, REG, () => wallL.telegraphTicks === 0, WALL_SPAWN_TELEGRAPH_TICKS + 2);
    tick(world, REG, 1);
    const lift = 2_048 + p1.combatStats.hitboxRadiusFx + 1_024;
    expect([p1.x, p1.y]).toEqual([15_100, y - lift]);
    expect([p2.x, p2.y]).toEqual([54_020, y - lift]);
    expect([p1.shieldCharges, p2.shieldCharges]).toEqual(shields);
    expect([p1.status, p2.status]).toEqual(['Alive', 'Alive']);
    for (const p of [p1, p2]) {
      const r = p.combatStats.hitboxRadiusFx;
      expect(p.x - r).toBeGreaterThanOrEqual(corridorL);
      expect(p.x + r).toBeLessThanOrEqual(corridorR);
      expect(p.x).toBeGreaterThanOrEqual(2_048);
      expect(p.x).toBeLessThanOrEqual(67_072);
    }
  });
});

describe('Council 1 — stage events, lifetimes and cleanup', () => {
  const TIMED: readonly StageHazardEventDef[] = [
    { atTick: 0, kind: 'vortex_field', forceFx: 300, xFx: 50_000, yFx: 20_000, radiusFx: 4_096, telegraphTicks: 0, durationTicks: 6 },
    { atTick: 5, kind: 'lightning_column', forceFx: 0, xFx: 20_480, halfWFx: 2_560, damageSub: 100, telegraphTicks: 3, durationTicks: 4 },
    { atTick: 12, kind: 'solid_wall', forceFx: 0, xFx: 34_560, yFx: 61_440, radiusFx: 2_048, halfWFx: 1_024, telegraphTicks: 0, durationTicks: 5 },
  ];

  it('events fire on their authored pre-increment tick (atTick 5 fires on tick 5) and hazards live exactly their duration after the telegraph', () => {
    const REG = registryWith([], sector([segment(TIMED)]));
    const world = makeWorld(REG);
    // atTick 0 already fires on the very first tick, the tick the timeline's own atTick-0 dispatch runs on.
    tick(world, REG, 1);
    expect(world.timeline.segmentTick).toBe(1);
    expect(hazardsOfKind(world, 'vortex_field')).toHaveLength(1);
    expect(hazardsOfKind(world, 'lightning_column')).toHaveLength(0);
    // Ticks 1..4 of the pre-increment clock: nothing. Tick 5: the column spawns.
    tick(world, REG, 4);
    expect(world.timeline.segmentTick).toBe(5);
    expect(hazardsOfKind(world, 'lightning_column')).toHaveLength(0);
    tick(world, REG, 1);
    expect(world.timeline.segmentTick).toBe(6);
    const bolt = hazardsOfKind(world, 'lightning_column')[0]!;
    // 3t warn + 4t live = 4 live ticks (never 7): count the ticks the column is live for collisions.
    let liveTicks = 0;
    let warnTicks = 0;
    for (let i = 0; i < 12 && hazardsOfKind(world, 'lightning_column').length > 0; i++) {
      if (bolt.telegraphTicks > 0) warnTicks += 1;
      else liveTicks += 1;
      tick(world, REG, 1);
    }
    expect([warnTicks, liveTicks]).toEqual([2, 4]);
    // The wall (atTick 12) materializes after its 24t spawn telegraph and then runs down exactly its 5-tick
    // lifetime (the materialization tick plus four more before the hazard clock frees it).
    tickUntil(world, REG, () => hazardsOfKind(world, 'solid_wall').length === 1, 20);
    expect(world.timeline.segmentTick).toBe(13);
    const door = hazardsOfKind(world, 'solid_wall')[0]!;
    expect(door.remainingTicks).toBe(5);
    expect(door.maxTicks).toBe(5);
    tickUntil(world, REG, () => door.telegraphTicks === 0, WALL_SPAWN_TELEGRAPH_TICKS + 2);
    let wallLiveTicks = 0;
    for (let i = 0; i < 10 && door.active; i++) {
      tick(world, REG, 1);
      if (door.active && door.telegraphTicks === 0) wallLiveTicks += 1;
    }
    expect(door.active).toBe(false);
    expect(wallLiveTicks).toBe(4);
  });

  it('a segment change clears only stage-owned walls (boss walls live on) and resets both pilots’ searchlight lock state', () => {
    const REG = registryWith(
      [enemy('sm_spot_cleanup', {
        searchlight: { halfAngleAng: 64, sweepAngVelAng: 4, sweepHalfAng: 16, lockTicks: 30, railAttackIndex: 0 },
        attacks: [atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 24, durationTicks: 18, beamLengthFx: 92_160, bulletRadiusFx: 256, firstShotDelayTicks: 9_999, cooldownTicks: 9_999 })],
      })],
      sector([segment(), segment()]),
    );
    const world = makeWorld(REG);
    spawnUnit(world, REG, 'sm_spot_cleanup' as EnemyId, 34_560, 20_480);
    placePilot(world, 34_560, 61_440);
    pilotOf(world).iFrames = 9_999;
    tick(world, REG, 1);
    spawnSolidWall(world, { id: 0, xFx: 10_240, yFx: 30_720, halfWFx: 2_048, halfHFx: 2_048, vxFx: 0, durationTicks: 900 }, -1);
    spawnSolidWall(world, { id: 1, xFx: 56_000, yFx: 30_720, halfWFx: 2_048, halfHFx: 2_048, vxFx: 0, durationTicks: 900 }, 77);
    tickUntil(world, REG, () => at(world.stageMech.searchlightCooldownTicks, 0) > 0, 40);
    expect(at(world.stageMech.searchlightCooldownTicks, 0)).toBe(150);
    // Still standing in the cone: the spot clock keeps counting behind the re-lock cooldown.
    tick(world, REG, 3);
    expect(at(world.stageMech.searchlightSpotTicks, 0)).toBe(3);
    expect(solidWalls(world)).toHaveLength(2);
    world.timeline.segmentIndex = 1;
    world.timeline.segmentTick = 0;
    tick(world, REG, 1);
    expect(solidWalls(world).map((h) => h.ownerUid)).toEqual([77]);
    expect(world.stageMech.searchlightCooldownTicks).toEqual([0, 0]);
    // The same tick's acquisition starts the spot clock fresh from 1 instead of continuing the old count.
    expect(world.stageMech.searchlightSpotTicks).toEqual([1, 0]);
  });
});

describe('Council 1 — reflector point-blank suppression reads the firing origin', () => {
  const PRISM = enemy('sm_c1_prism', {
    directionalArmor: {
      drBps: 0,
      halfAngleAng: 128,
      stanceAttackIndex: 0,
      stanceLeadTicks: 10,
      stanceHoldTicks: 40,
      reflector: true,
      reflectAttack: atk({ firstShotDelayTicks: 1, cooldownTicks: 30 }),
    },
    attacks: [atk({ firstShotDelayTicks: 40, cooldownTicks: 600 })],
  });

  function openStance(): { readonly REG: ContentRegistry; readonly world: WorldState; readonly unit: EnemySlot } {
    const REG = registryWith([PRISM], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_c1_prism' as EnemyId, 34_560, 25_600);
    placePilot(world, 34_560, 76_800);
    tickUntil(world, REG, () => unit.stanceTicks > 0, 80);
    return { REG, world, unit };
  }

  it('a shot arriving point-blank from a distant shooter is countered; a point-blank shooter is not; the frontal arc still reads the approach', () => {
    const armor = (REG: ContentRegistry): EnemyAttackDef | null => (REG.enemies['sm_c1_prism' as EnemyId] as EnemyDef).directionalArmor?.reflectAttack ?? null;
    // Direct: the approach sits 4 px under the reflector, the firing origin 160 px away.
    const far = openStance();
    expect(reflectorAnswers(far.world, far.REG, far.unit, far.unit.x, far.unit.y + 1_024, far.unit.x, far.unit.y + 40_960)).toEqual(armor(far.REG));
    // The same approach with the shooter inside 48 px: suppressed.
    const near = openStance();
    expect(reflectorAnswers(near.world, near.REG, near.unit, near.unit.x, near.unit.y + 1_024, near.unit.x, near.unit.y + REFLECTOR_MIN_RANGE_FX - 1)).toBeNull();
    // Through the combat pass: a shot parked on the reflector whose owner fired from afar draws a counter…
    const viaCombat = openStance();
    spawnShot(viaCombat.world, viaCombat.unit.x, viaCombat.unit.y + 1_024, 1_000, { fireOwnerX: viaCombat.unit.x, fireOwnerY: viaCombat.unit.y + 40_960 });
    stepPlayerDamageAndKills(viaCombat.world, viaCombat.REG, getLiveOverhaulContext(viaCombat.world, viaCombat.REG));
    const counters = activeBullets(viaCombat.world).filter((b) => b.sourceEnemyUid === viaCombat.unit.uid);
    expect(counters).toHaveLength(1);
    expect(counters[0]!.vy).toBeGreaterThan(0);
    // …while the same shot from a point-blank shooter draws none.
    const pointBlank = openStance();
    spawnShot(pointBlank.world, pointBlank.unit.x, pointBlank.unit.y + 1_024, 1_000, { fireOwnerX: pointBlank.unit.x, fireOwnerY: pointBlank.unit.y + 2_048 });
    stepPlayerDamageAndKills(pointBlank.world, pointBlank.REG, getLiveOverhaulContext(pointBlank.world, pointBlank.REG));
    expect(activeBullets(pointBlank.world).filter((b) => b.sourceEnemyUid === pointBlank.unit.uid)).toHaveLength(0);
    // No recorded origin: the pilot's own position (200 px away) is the fallback, so the counter fires.
    const fallback = openStance();
    spawnShot(fallback.world, fallback.unit.x, fallback.unit.y + 1_024, 1_000);
    stepPlayerDamageAndKills(fallback.world, fallback.REG, getLiveOverhaulContext(fallback.world, fallback.REG));
    expect(activeBullets(fallback.world).filter((b) => b.sourceEnemyUid === fallback.unit.uid)).toHaveLength(1);
  });
});

describe('Council 1 — returning ordnance resolves its arrival', () => {
  it('a returning round retires the moment one step reaches its muzzle instead of orbiting it', () => {
    const REG = registryWith([enemy('sm_ace')], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_ace' as EnemyId, 10_240, 10_240);
    placePilot(world, 60_000, 85_000);
    spawnEnemyAttack(
      world,
      unit.uid,
      unit.x,
      unit.y,
      atk({ firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 512, returnAfterTicks: 20, rangeFx: 200_000 }),
      false,
      REG,
    );
    const round = activeBullets(world)[0] as BulletSlot;
    expect(round).toBeDefined();
    const muzzleX = round.x;
    const muzzleY = round.y;
    let lastDist = Number.MAX_SAFE_INTEGER;
    let ticks = 0;
    while (round.active && ticks < 120) {
      tick(world, REG, 1);
      ticks += 1;
      if (round.active) lastDist = fxHypot(round.x - muzzleX, round.y - muzzleY);
    }
    expect(round.active).toBe(false);
    // Out for 20 ticks (40 px) and straight back: it never lingers circling the muzzle.
    expect(ticks).toBeLessThan(50);
    expect(lastDist).toBeLessThanOrEqual(512);
  });
});

describe('Council 1 — shield relays never shield a relay, read breach state first, and stagger silences every emitter', () => {
  const RELAY = enemy('sm_c1_relay', { shieldRelay: { drBps: 7_000, radiusFx: 60_000, maxAllies: 2, staggerTicks: 45 } });
  const SINGLE = enemy('sm_c1_single_relay', { shieldRelay: { drBps: 7_000, radiusFx: 60_000, maxAllies: 1, staggerTicks: 45 } });
  const ALLY = enemy('sm_c1_ally');
  const DIVE = { surfaceTicks: 5, telegraphTicks: 0, submergedTicks: 200 };
  const DIVING_RELAY = enemy('sm_c1_diving_relay', { shieldRelay: { drBps: 7_000, radiusFx: 60_000, maxAllies: 1, staggerTicks: 45 }, submerge: DIVE });
  const DIVING_ALLY = enemy('sm_c1_diving_ally', { submerge: DIVE });

  it('a relay is never shielded by another relay', () => {
    const REG = registryWith([RELAY, ALLY], sector([segment()]));
    const world = makeWorld(REG);
    const a = spawnUnit(world, REG, 'sm_c1_relay' as EnemyId, 30_720, 25_600);
    const b = spawnUnit(world, REG, 'sm_c1_relay' as EnemyId, 38_400, 25_600);
    const ally = spawnUnit(world, REG, 'sm_c1_ally' as EnemyId, 34_560, 25_600);
    tick(world, REG, 1);
    expect([a.shieldedByUid, b.shieldedByUid]).toEqual([-1, -1]);
    expect(ally.shieldedByUid).toBe(a.uid);
    expect(enemyIncomingDamageBps(world, REG, b, b.x, b.y + 5_120)).toBe(BPS_ONE);
  });

  it('breach / submerge state is resolved before relay targets are picked', () => {
    const REG = registryWith([SINGLE, DIVING_RELAY, DIVING_ALLY, ALLY], sector([segment()]));
    // A projector that goes under on this tick hands out no shield on that tick.
    const diving = makeWorld(REG);
    const projector = spawnUnit(diving, REG, 'sm_c1_diving_relay' as EnemyId, 34_560, 25_600);
    const nearAlly = spawnUnit(diving, REG, 'sm_c1_ally' as EnemyId, 36_000, 25_600);
    tickUntil(diving, REG, () => projector.submergedState === 1, 12);
    expect(nearAlly.shieldedByUid).toBe(-1);
    // A relay still up never wastes its only slot on an ally that submerged this same tick.
    const steady = makeWorld(REG);
    const projectorUp = spawnUnit(steady, REG, 'sm_c1_single_relay' as EnemyId, 34_560, 25_600);
    const divingAlly = spawnUnit(steady, REG, 'sm_c1_diving_ally' as EnemyId, 35_600, 25_600);
    const farAlly = spawnUnit(steady, REG, 'sm_c1_ally' as EnemyId, 40_000, 25_600);
    tickUntil(steady, REG, () => divingAlly.submergedState === 1, 12);
    expect(divingAlly.shieldedByUid).toBe(-1);
    expect(farAlly.shieldedByUid).toBe(projectorUp.uid);
  });

  it('a relay stagger freezes every emitter its recipients own: volleys, linked fences and searchlights stay silent until it ends', () => {
    const EMITTER = enemy('sm_c1_emitter', {
      linkFence: { maxRangeFx: 60_000 },
      searchlight: { halfAngleAng: 64, sweepAngVelAng: 4, sweepHalfAng: 16, lockTicks: 3, railAttackIndex: 2 },
      attacks: [
        atk({ firstShotDelayTicks: 20, cooldownTicks: 20 }),
        atk({ pattern: 'beam', isBeam: true, bindToSource: true, linkFence: true, durationTicks: 600, telegraphTicks: 6, firstShotDelayTicks: 6, cooldownTicks: 600, beamLengthFx: 8_192, bulletRadiusFx: 256 }),
        atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 4, durationTicks: 4, beamLengthFx: 92_160, bulletRadiusFx: 256, firstShotDelayTicks: 9_999, cooldownTicks: 9_999 }),
      ],
    });
    const REG = registryWith([EMITTER, RELAY], sector([segment()]));
    const world = makeWorld(REG);
    const projector = spawnUnit(world, REG, 'sm_c1_relay' as EnemyId, 34_560, 20_480);
    const x = spawnUnit(world, REG, 'sm_c1_emitter' as EnemyId, 30_720, 25_600);
    const y = spawnUnit(world, REG, 'sm_c1_emitter' as EnemyId, 38_400, 25_600);
    placePilot(world, 34_560, 76_800);
    pilotOf(world).iFrames = 9_999;
    tick(world, REG, 1);
    expect([x.shieldedByUid, y.shieldedByUid]).toEqual([projector.uid, projector.uid]);
    expect(hazardsOfKind(world, 'searchlight_cone')).toHaveLength(2);
    // Shot down: both recipients stagger with a frozen attack clock.
    fireShotAt(world, REG, projector.x, projector.y, 50_000);
    expect(projector.active).toBe(false);
    expect([enemyJammedAt(x, world.tick), enemyJammedAt(y, world.tick)]).toEqual([true, true]);
    const bulletsBefore = activeBullets(world).length;
    for (let i = 0; i < 44; i++) {
      tick(world, REG, 1);
      expect(hazardsOfKind(world, 'searchlight_cone'), `t${i}`).toHaveLength(0);
      expect(at(world.stageMech.searchlightSpotTicks, 0), `t${i}`).toBe(0);
      expect(activeBullets(world), `t${i}`).toHaveLength(bulletsBefore);
    }
    // The stagger ends: the cones return and the parked emitters resume.
    tickUntil(world, REG, () => hazardsOfKind(world, 'searchlight_cone').length === 2, 4);
    tickUntil(world, REG, () => activeBullets(world).length > bulletsBefore, 40);
  });
});

describe('Council 1 — claw-held mines detonate once and retire with their holder', () => {
  function grabbed(): { readonly world: WorldState; readonly REG: ContentRegistry; readonly claw: EnemySlot; readonly mine: BulletSlot } {
    const REG = registryWith([], sector([segment()]), [RIG_CLAW]);
    const world = makeWorld(REG);
    spawnBoss(world, 'boss_sm_claw' as BossId, REG);
    settleEntry(world, REG);
    const claw = bossSlot(world, 'sm_claw');
    let mine: BulletSlot | undefined;
    for (let i = 0; i < 10 && mine === undefined; i++) {
      tick(world, REG, 1);
      mine = world.pools.enemyBullets.find((b) => b.active && b.heldByEnemyUid === claw.uid) as BulletSlot | undefined;
    }
    if (mine === undefined) throw new Error('claw never grabbed a mine');
    return { world, REG, claw, mine };
  }
  const ordnanceBlasts = (world: WorldState): number =>
    getEvents(world.events).filter((e) => e.type === 'enemy_destroyed' && e.kind === 'ordnance').length;

  it('two piercing shots crossing one held mine on the same tick detonate it exactly once (× 3 on the holder)', () => {
    const { world, REG, claw } = grabbed();
    const hp = claw.hpSub;
    expect(claw.grabHeldBulletUid).toBeGreaterThanOrEqual(0);
    spawnShot(world, claw.x, claw.y, 5_000, { pierce: 3, radiusFx: 1_024 });
    spawnShot(world, claw.x, claw.y, 5_000, { pierce: 3, radiusFx: 1_024 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    // One detonation event, one × 3 holder hit; the rest of the drop is the two shots' own direct hits.
    expect(ordnanceBlasts(world)).toBe(1);
    expect(getEvents(world.events).filter((e) => e.type === 'enemy_hit' && e.chain === GRAB_ORDNANCE_SHOT_MULT)).toHaveLength(1);
    expect(hp - claw.hpSub).toBe(5_000 * GRAB_ORDNANCE_SHOT_MULT + 2 * 5_000);
    expect(claw.grabHeldBulletUid).toBe(-1);
    expect(world.pools.enemyBullets.filter((b) => b.active && b.heldByEnemyUid === claw.uid)).toHaveLength(0);
  });

  it('a held mine is retired without a blast when its holder dies, despawns or submerges', () => {
    // Dies: the kill settlement retires the mine in the very same pass (the pilot parked on it is untouched).
    const dead = grabbed();
    placePilot(dead.world, dead.mine.x, dead.mine.y);
    pilotOf(dead.world).iFrames = 0;
    const deadShields = pilotOf(dead.world).shieldCharges;
    dead.claw.hpSub = 0;
    stepPlayerDamageAndKills(dead.world, dead.REG, getLiveOverhaulContext(dead.world, dead.REG));
    expect(hasBossSlot(dead.world, 'sm_claw')).toBe(false);
    expect(dead.mine.active).toBe(false);
    expect(ordnanceBlasts(dead.world)).toBe(0);
    expect(pilotOf(dead.world).shieldCharges).toBe(deadShields);
    expect(pilotOf(dead.world).status).toBe('Alive');
    // Submerges: the claw drops the mine before it can touch the ship, and may grapple a fresh one later.
    const diving = grabbed();
    placePilot(diving.world, diving.mine.x, diving.mine.y);
    pilotOf(diving.world).iFrames = 0;
    const divingShields = pilotOf(diving.world).shieldCharges;
    diving.claw.bossPresence = 3;
    stepCollisionsShatterAndBeacons(diving.world, diving.REG);
    expect(diving.mine.active).toBe(false);
    expect(diving.claw.grabHeldBulletUid).toBe(-1);
    expect(hasBossSlot(diving.world, 'sm_claw')).toBe(true);
    expect(ordnanceBlasts(diving.world)).toBe(0);
    expect(pilotOf(diving.world).shieldCharges).toBe(divingShields);
    // Despawns (form swap / field exit): the orphaned mine goes with it.
    const gone = grabbed();
    placePilot(gone.world, gone.mine.x, gone.mine.y);
    pilotOf(gone.world).iFrames = 0;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = at(gone.world.pools.enemies, i);
      if (slot.active && slot.bossPartId === gone.claw.bossPartId) slot.active = false;
    }
    stepCollisionsShatterAndBeacons(gone.world, gone.REG);
    expect(gone.mine.active).toBe(false);
    expect(ordnanceBlasts(gone.world)).toBe(0);
    expect(pilotOf(gone.world).status).toBe('Alive');
    expect(pilotOf(gone.world).shieldCharges).toBeGreaterThan(0);
  });
});

describe('Council 1 — Rail Cannon slug pierces a surviving shot-blocking part (D-072 / D-083)', () => {
  it('the slug damages the core behind a living plow at full budget (bypassing core armor); an ordinary piercing shot still stops at the plow', () => {
    const REG = registryWith([], sector([segment()]), [RIG_PLOW]);
    const world = makeWorld(REG);
    spawnBoss(world, 'boss_sm_plow' as BossId, REG);
    settleEntry(world, REG);
    const plow = () => bossSlot(world, 'sm_plow');
    const core = () => bossSlot(world, 'sm_core');
    // D-032 one budget for everyone else: a piercing non-bypass shot dies on the surviving plow.
    const plain = spawnShot(world, plow().x, plow().y + 2_560, 1_000, { pierce: 3, maxAgeTicks: 10, vx: 0, vy: -1_024 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    expect(plow().hpSub).toBe(PLOW_HP - 1_000);
    expect(plain.active).toBe(false);
    tick(world, REG, 60); // a fresh boss-damage window for the slug
    const coreHp = core().hpSub;
    expect(coreHp).toBe(CORE_HP);
    // Rail Cannon slug: the plow survives the hit, the slug walks on, and the core takes the full hit.
    const slug = spawnShot(world, plow().x, plow().y + 2_560, 10_000, { pierce: 1, bossPartPierce: 16, coreArmorBypass: true, maxAgeTicks: 10, vx: 0, vy: -1_024 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    expect(plow().hpSub).toBe(PLOW_HP - 1_000 - 10_000);
    expect(plow().active).toBe(true);
    expect(slug.active).toBe(true);
    expect(core().hpSub).toBe(coreHp);
    tickUntil(world, REG, () => core().hpSub < coreHp, 8);
    expect(core().hpSub).toBe(coreHp - 10_000);
    expect(core().lastHitPilot).toBe(0);
    expect(plow().hpSub).toBe(PLOW_HP - 11_000);
    // The same core armor that shrinks an ordinary hit to 25% never applies to the slug.
    expect(CORE_HP - core().hpSub).toBe(10_000);
    expect(scaleBps(10_000, BOSS_CORE_ARMOR_MULT_BPS)).toBe(2_500);
  });
});

describe('Council 1 — submerged intangibility on every damage path, and breached ground parts eject', () => {
  const DIVER = enemy('sm_thermal_diver', { layer: 'ground', maxHpSub: 50_000, submerge: { surfaceTicks: 0, telegraphTicks: 0, submergedTicks: 1_000_000 } });
  const GRUNT = enemy('sm_thermal_grunt', { layer: 'ground', maxHpSub: 50_000 });

  it('napalm, burn, slag surges, arc discharge and Reactive Armor never touch a submerged unit', () => {
    const REG = registryWith([DIVER, GRUNT], sector([segment()]));
    const world = makeWorld(REG);
    placePilot(world, 34_560, 85_000);
    const diver = spawnUnit(world, REG, 'sm_thermal_diver' as EnemyId, 30_720, 40_000);
    const grunt = spawnUnit(world, REG, 'sm_thermal_grunt' as EnemyId, 38_400, 40_000);
    tick(world, REG, 1);
    expect([enemyIntangible(diver), enemyIntangible(grunt)]).toEqual([true, false]);
    const damage = (): void => stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    // Napalm: the surfaced grunt ignites, the diver beside it never does.
    const napalm = at(world.pools.hazards, allocHazard(world)) as HazardSlot;
    napalm.kind = 'napalm';
    napalm.pilot = 0;
    napalm.x = 34_560;
    napalm.y = 40_000;
    napalm.radiusFx = 20_480;
    napalm.damageSub = 3_000;
    napalm.remainingTicks = 240;
    napalm.maxTicks = 240;
    damage();
    expect(diver.burnTicks).toBe(0);
    expect(grunt.burnTicks).toBeGreaterThan(0);
    // Burn ticks on the grunt only.
    const gruntHp = grunt.hpSub;
    const diverHp = diver.hpSub;
    damage();
    expect(grunt.hpSub).toBe(gruntHp - divTrunc(3_000, 60));
    expect(diver.hpSub).toBe(diverHp);
    // A unit that surfaces inside the patch catches fire; diving again puts it out without a single tick of damage.
    diver.submergedState = 0;
    damage();
    expect(diver.burnTicks).toBeGreaterThan(0);
    diver.submergedState = 1;
    const diverHpLit = diver.hpSub;
    damage();
    expect(diver.hpSub).toBe(diverHpLit);
    expect(diver.burnTicks).toBe(0);
    // Reactive Armor: the shatter blast hits the grunt and skips the diver.
    const p = pilotOf(world);
    p.combatStats.systemFlags |= SYS_FLAG.REACTIVE_ARMOR;
    placePilot(world, 34_560, 40_000);
    p.shieldCharges = 2;
    p.iFrames = 0;
    diver.submergedState = 1;
    const dHp = diver.hpSub;
    const gHp = grunt.hpSub;
    const bullet = at(world.pools.enemyBullets, allocEnemyBullet(world)) as BulletSlot;
    bullet.x = p.x;
    bullet.y = p.y;
    bullet.radiusFx = 256;
    bullet.maxAgeTicks = 600;
    stepCollisionsShatterAndBeacons(world, REG);
    expect(p.shieldCharges).toBe(1);
    expect(diver.hpSub).toBe(dHp);
    expect(grunt.hpSub).toBe(gHp - 4_000);
    // Slag surge: the live jet wipes the surfaced grunt in its column, never the diver in the same column.
    triggerStageOnDeath(world, 'slag_surge', 34_560, 40_000, 0);
    const surge = hazardsOfKind(world, 'slag_jet')[0]!;
    surge.telegraphTicks = 0;
    const dHp2 = diver.hpSub;
    const gHp2 = grunt.hpSub;
    stepStageMechanics(world, REG);
    expect(grunt.hpSub).toBe(gHp2 - 2_000);
    expect(diver.hpSub).toBe(dHp2);
    // Arc discharge from the diver's own position hops past it to the surfaced grunt.
    triggerStageOnDeath(world, 'arc_discharge', diver.x, diver.y, 0);
    expect(diver.hpSub).toBe(dHp2);
    expect(grunt.hpSub).toBe(gHp2 - 2_000 - 12_000);
  });

  it('the boss hull is intangible while every core is submerged; a breached air-layer ground part still ejects a pilot who shatters on it', () => {
    const REG = registryWith([], sector([segment()]), [RIG_DIVING_HULL, RIG_GROUND_LANCE]);
    const world = makeWorld(REG);
    spawnBoss(world, 'boss_sm_diving_hull' as BossId, REG);
    settleEntry(world, REG);
    const p = pilotOf(world);
    const core = bossSlot(world, 'sm_core');
    tickUntil(world, REG, () => core.bossPresence === 3, 200);
    expect(core.bossPresence).toBe(3);
    // Parked in the middle of the 72 × 32 px hull contact box while the only core is under: no contact at all.
    const shields = p.shieldCharges;
    for (let i = 0; i < 10 && core.bossPresence === 3; i++) {
      p.iFrames = 0;
      p.x = world.boss.x;
      p.y = world.boss.y;
      p.prevX = p.x;
      p.prevY = p.y;
      tick(world, REG, 1);
      expect(p.shieldCharges).toBe(shields);
    }
    // Surfaced: the very same position is ordinary hull contact.
    tickUntil(world, REG, () => core.bossPresence === 0, 200);
    p.iFrames = 0;
    p.x = world.boss.x;
    p.y = world.boss.y;
    p.prevX = p.x;
    p.prevY = p.y;
    tick(world, REG, 1);
    expect(p.shieldCharges).toBe(shields - 1);
    // A grounded boss whose lance strikes on the air layer: the pilot shatters on it and is ejected clear.
    const lance = makeWorld(REG);
    spawnBoss(lance, 'boss_sm_ground_lance' as BossId, REG);
    settleEntry(lance, REG);
    const part = bossSlot(lance, 'sm_lance');
    const q = pilotOf(lance);
    placePilot(lance, part.x, part.y);
    const qShields = q.shieldCharges;
    tick(lance, REG, 1);
    expect(q.shieldCharges).toBe(qShields - 1);
    expect(q.status).toBe('Alive');
    expect(fxWithinRadius(q.x, q.y, part.x, part.y, q.combatStats.hitboxRadiusFx + part.bodyRadiusFx)).toBe(false);
  });
});

describe('Enemy entry and linked hull settlement', () => {
  const hull = {
    atTick: 48, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
    xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground',
    linkedTurrets: [{ offsetXFx: -6_144, offsetYFx: 0 }, { offsetXFx: 6_144, offsetYFx: 0 }],
  } as const;

  it('a bomb released at tick 47 cannot kill the tick-48 hull or its mounts', () => {
    const REG = registryWith([], sector([segment([], { scrollSpeedFx: 256, events: [hull] })]));
    const world = makeWorld(REG);
    tick(world, REG, 46);
    tick(world, REG, 1, INPUT_BIT.BOMB);
    const units = world.pools.enemies.filter((e) => e.active);
    expect(units).toHaveLength(3);
    for (const e of units) e.hpSub = 1;
    tick(world, REG, 1);
    expect(getEvents(world.events).some((e) => e.type === 'bomb_detonated')).toBe(true);
    for (const e of units) expect([e.active, e.ageTicks, e.hpSub, e.leadInTicks]).toEqual([true, 0, 1, 1]);
    tick(world, REG, world.hitStopTicks + 1);
    for (const e of units) expect([e.active, e.ageTicks, e.leadInTicks]).toEqual([true, 1, 0]);
  });

  it('Backdraft pays the same hull and mount cascade as a primary shot, without a final turret volley', () => {
    const REG = registryWith([], sector([segment()]));
    function kill(backdraft: boolean) {
      const world = createWorldFromV07Init(createV07WorldInit({ seed: 1, sectorId: SECTOR_ID, registry: REG, weapons: ['wpn_flame', null] }), REG);
      spawnEnemyFromEvent(world, { ...hull, entryOffsetFx: -40_960 }, 0, REG);
      const parent = world.pools.enemies.find((e) => e.active && e.enemyId === hull.enemyId)!;
      parent.hpSub = 1;
      placePilot(world, parent.x, parent.y + 16_384);
      for (const e of world.pools.enemies) {
        if (!e.active || e.parentEnemyUid !== parent.uid) continue;
        e.guaranteedDrop = 'medal_cache';
        if (backdraft) e.attackTimers.fill(1);
      }
      if (backdraft) pilotOf(world).upgradeMask |= 1 << 6;
      else spawnShot(world, parent.x, parent.y, 10_000);
      tick(world, REG, 1, backdraft ? INPUT_BIT.FIRE : 0);
      expect(activeBullets(world)).toHaveLength(0);
      const explosions = getEvents(world.events).filter((e) => e.type === 'enemy_destroyed').map((e) => [e.xFx, e.yFx, e.size]);
      expect(explosions).toHaveLength(3);
      const drops = world.pools.pickups.filter((pk) => pk.active).map((pk) => [pk.kind, pk.x, pk.y]);
      expect(drops.length).toBeGreaterThan(1);
      return { score: world.economy.score, drops, explosions };
    }
    expect(kill(true)).toEqual(kill(false));
  });
});

/* ------------------------------------------------------------------ */
/* v0.9.0 Phase 1 — enemy, stage and timeline fixes                    */
/* ------------------------------------------------------------------ */

describe('v0.9.0 Phase 1 — hover, beam and spline flight', () => {
  const HOVER_Y = 20_480;
  const REG = registryWith([], sector([segment()]));

  function hoverUnit(id: EnemyId, yFx: number) {
    const world = makeWorld(REG);
    tick(world, REG, 1);
    placePilot(world, 34_560, 80_000);
    const e = spawnUnit(world, REG, id, 34_560, yFx);
    e.path = 'hover_then_leave';
    return { world, e };
  }

  it('a hovering unit shoved up the screen flies back down to its hover line', () => {
    const { world, e } = hoverUnit('enemy_scout_fighter', HOVER_Y);
    e.attackTimers.fill(10_000);
    tick(world, REG, 1);
    expect([e.y, e.vy]).toEqual([HOVER_Y, 0]);
    e.y -= 6_144; // Concussion Shells: 24 px
    const speed = REG.enemies.enemy_scout_fighter.moveSpeedFx;
    tick(world, REG, 1);
    expect([e.y, e.vy]).toEqual([HOVER_Y - 6_144 + speed, speed]);
    tick(world, REG, 60);
    expect([e.y, e.vy]).toEqual([HOVER_Y, 0]);
  });

  it('a Glacier Gunship that fired on the way in resumes its descent once the beams end', () => {
    const { world, e } = hoverUnit('enemy_glacier_gunship', 14_000);
    pilotOf(world).iFrames = 1_000;
    e.vy = REG.enemies.enemy_glacier_gunship.moveSpeedFx;
    e.attackTimers = [1];
    tick(world, REG, 1);
    const beams = () => activeBullets(world).filter((b) => b.isBeam && b.sourceEnemyUid === e.uid).length;
    expect(beams()).toBe(2);
    const heldY = e.y;
    while (beams() > 0) {
      expect(e.y).toBe(heldY);
      tick(world, REG, 1);
    }
    expect(heldY).toBeLessThan(HOVER_Y);
    tick(world, REG, 40);
    expect([e.y, e.vy]).toEqual([HOVER_Y, 0]);
  });

  it('a single beam muzzle outside the beam band falls back to the hull centre', () => {
    const lancer = enemy('sm_lancer', {
      attacks: [atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 10, durationTicks: 10, bulletSpeedFx: 0, emitters: [{ xFx: 512, yFx: -1_024 }] })],
    });
    const LANCE = registryWith([lancer], sector([segment()]));
    for (const [yFx, offset] of [[2_560, [0, 0]], [20_480, [512, -1_024]]] as const) {
      const world = makeWorld(LANCE);
      tick(world, LANCE, 1);
      const e = spawnUnit(world, LANCE, 'sm_lancer' as EnemyId, 34_560, yFx);
      e.attackTimers = [1];
      tick(world, LANCE, 1);
      const beam = activeBullets(world).find((b) => b.isBeam)!;
      expect([beam.bindOffsetXFx, beam.bindOffsetYFx], `y ${yFx}`).toEqual(offset);
    }
  });

  it('a spline unit only opens a beam it can finish before its authored flight ends', () => {
    const lancer = enemy('sm_spliner', {
      moveSpeedFx: 64,
      attacks: [atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 30, durationTicks: 30, bulletSpeedFx: 0 })],
    });
    const steps = [{ angle1024: 256, durationTicks: 40, fireActive: true }, { angle1024: 0, durationTicks: 100, fireActive: true }];
    const sec = { ...sector([segment()]), customFlightPaths: [{ id: 'custom:0', steps }] } as unknown as SectorDef;
    const SPLINE = registryWith([lancer], sec);
    for (const [stepIdx, stepTicks, fires] of [[0, 0, true], [1, 20, true], [1, 60, false]] as const) {
      const world = makeWorld(SPLINE);
      tick(world, SPLINE, 1);
      const e = spawnUnit(world, SPLINE, 'sm_spliner' as EnemyId, 20_480, 30_720);
      e.path = 'spline';
      e.splinePathKey = 'custom:0';
      e.splineStepIdx = stepIdx;
      e.splineStepTicks = stepTicks;
      e.attackTimers = [1];
      tick(world, SPLINE, 1);
      expect(activeBullets(world).some((b) => b.isBeam), `leg ${stepIdx} + ${stepTicks}`).toBe(fires);
    }
  });
});

describe('v0.9.0 Phase 1 — stage mechanics', () => {
  it('a breach-cycle unit authored to start submerged slides in submerged', () => {
    const diver = enemy('sm_leadin_diver', { layer: 'ground', submerge: { surfaceTicks: 100, telegraphTicks: 20, submergedTicks: 60, phaseOffsetTicks: 130 } });
    const REG = registryWith([diver], sector([segment()]));
    const world = makeWorld(REG);
    tick(world, REG, 1);
    const e = spawnUnit(world, REG, 'sm_leadin_diver' as EnemyId, 34_560, 20_480);
    e.leadInTicks = 10;
    tick(world, REG, 1);
    expect([e.leadInTicks, e.ageTicks, e.submergedState]).toEqual([9, 0, 1]);
  });

  it('a slag surge and an arc discharge spare units outside the field, and arcs spare closed shutters', () => {
    const REG = registryWith([enemy('sm_g', { layer: 'ground', maxHpSub: 50_000 }), enemy('sm_a', { maxHpSub: 50_000 })], sector([segment()]));
    const world = makeWorld(REG);
    tick(world, REG, 1);
    placePilot(world, 60_000, 85_000);
    const above = spawnUnit(world, REG, 'sm_g' as EnemyId, 20_480, -3_000);
    const edge = spawnUnit(world, REG, 'sm_g' as EnemyId, 20_480, -1_000);
    const below = spawnUnit(world, REG, 'sm_g' as EnemyId, 20_480, PLAYFIELD_H_FX + 2_100);
    triggerStageOnDeath(world, 'slag_surge', 20_480, 30_720, 0);
    tick(world, REG, 34);
    expect(edge.hpSub).toBeLessThan(50_000);
    expect([above.hpSub, below.hpSub]).toEqual([50_000, 50_000]);

    const open = spawnUnit(world, REG, 'sm_a' as EnemyId, 34_560, 2_048);
    const shut = spawnUnit(world, REG, 'sm_a' as EnemyId, 36_000, 2_048);
    const off = spawnUnit(world, REG, 'sm_a' as EnemyId, 34_560, -512);
    shut.shutterOpen = false;
    triggerStageOnDeath(world, 'arc_discharge', 34_560, 1_024, 0);
    expect(open.hpSub).toBeLessThan(50_000);
    expect([shut.hpSub, off.hpSub]).toEqual([50_000, 50_000]);
  });

  it('Kiln-Heart slows bullets in stage slag only while its owner is Alive', () => {
    const REG = registryWith([], sector([segment()]));
    const world = makeWorld(REG);
    const p = pilotOf(world);
    p.upgradeMask |= 1 << REG.trophyBoons.trophy_kiln_heart.bit;
    placePilot(world, 34_560, 61_440);
    const h = at(world.pools.hazards, allocHazard(world));
    Object.assign(h, { kind: 'slag_pool', shape: 'rect', pilot: -1, x: p.x, y: p.y, halfWFx: 6_144, halfHFx: 6_144, telegraphTicks: 0, remainingTicks: 60, maxTicks: 60 });
    expect(trophyThermalSlowBpsAt(world, REG, p.x, p.y)).toBeLessThan(BPS_ONE);
    for (const status of ['PendingDeathbomb', 'SittingOut'] as const) {
      p.status = status;
      expect(trophyThermalSlowBpsAt(world, REG, p.x, p.y), status).toBe(BPS_ONE);
    }
  });
});

describe('v0.9.0 Phase 1 — timeline', () => {
  it('a no-end-boss clear returns a pilot in the deathbomb window to Alive', () => {
    const REG = registryWith([], sector([segment()]));
    const world = makeWorld(REG);
    const p = pilotOf(world);
    p.status = 'PendingDeathbomb';
    p.deathbombWindowTicks = 2;
    p.iFrames = 0;
    world.timeline.segmentIndex = 1;
    stepTimeline(world, REG);
    expect(world.timeline.sectorClearInvuln).toBe(true);
    expect([p.status, p.deathbombWindowTicks, p.iFrames]).toEqual(['Alive', 0, RESPAWN_IFRAMES_TICKS]);
  });

  it('the takeoff intro lines the pod trail up behind the runway start', () => {
    const intro = { totalTicks: 180, startYFx: 80_000, endYFx: 60_000, scrollStartTick: 70, liftoffEndTick: 150 };
    const REG = registryWith([], { ...sector([segment()]), takeoffIntro: intro } as unknown as SectorDef);
    const world = makeWorld(REG);
    const p = pilotOf(world);
    placePilot(world, 34_560, 20_000);
    p.podTrailY.fill(20_000);
    initSectorTimeline(world, SECTOR_ID, 0, REG);
    expect([p.y, p.podTrailY[0]]).toEqual([80_000, 80_000]);
    expect(p.podTrailY.every((v) => v >= 80_000)).toBe(true);
    expect(p.podPosY.every((v) => v > 80_000)).toBe(true);
  });

  it('a formation opens on whichever member arrives first and never leaks its slot', () => {
    const REG = registryWith([], sector([segment()]));
    const t = makeWorld(REG).timeline;
    const slot = (id: number) => t.formations.find((f) => f.id === id);
    // Members dispatched out of order still make one full squadron.
    for (const index of [1, 0, 2]) expect(registerFormationMember(t, 5, 3, index)).toBe(true);
    expect(slot(5)).toMatchObject({ spawned: 3, totalExpected: 3 });
    expect([recordFormationKill(t, 5), recordFormationKill(t, 5), recordFormationKill(t, 5)]).toEqual([false, false, true]);
    expect(slot(5)).toBeUndefined();
    // The pool dropped member 0: the rest register against the shrunken total, resolve and never pay.
    recordFormationSpawnDropped(t, 6, 3);
    expect(registerFormationMember(t, 6, 3, 1)).toBe(true);
    expect(registerFormationMember(t, 6, 3, 2)).toBe(true);
    expect([recordFormationKill(t, 6), recordFormationKill(t, 6)]).toEqual([false, false]);
    expect(slot(6)).toBeUndefined();
    // Every member dropped: nothing is left open.
    recordFormationSpawnDropped(t, 7, 2);
    recordFormationSpawnDropped(t, 7, 2);
    expect(slot(7)).toBeUndefined();
    // Non-first dispatch (`allowOpen = false`) never opens a fresh tracker slot after earlier exhaustion.
    expect(registerFormationMember(t, 8, 2, 1, false)).toBe(false);
    expect(slot(8)).toBeUndefined();
    recordFormationSpawnDropped(t, 8, 2, false);
    expect(slot(8)).toBeUndefined();
  });
});

describe('blast-wall exits are judged as Step 7 will see them', () => {
  const REG = registryWith([], sector([segment()]));
  const EXIT = { x: 30_000, y: 40_000 } as const;
  const HIT_R = 512;

  function quiet(): WorldState {
    const world = makeWorld(REG);
    tick(world, REG, 1);
    placePilot(world, 10_000, 100_000);
    return world;
  }

  function wall(world: WorldState, x: number, y: number, halfWFx: number, halfHFx: number, extra: Partial<HazardSlot> = {}): HazardSlot {
    const h = at(world.pools.hazards, allocHazard(world));
    return Object.assign(h, {
      kind: 'solid_wall', shape: 'rect', x, y, halfWFx, halfHFx, vx: 0, vy: 0, telegraphTicks: 0, remainingTicks: 600, maxTicks: 600, ownerUid: -1, ...extra,
    });
  }

  function round(world: WorldState, x: number, y: number, vx: number, vy: number, extra: Partial<BulletSlot> = {}): BulletSlot {
    const b = at(world.pools.enemyBullets, allocEnemyBullet(world));
    return Object.assign(b, { x, y, vx, vy, radiusFx: 256, damageSub: 100, maxAgeTicks: 600, ...extra });
  }

  const threatened = (world: WorldState): boolean => wallExitThreatened(world, EXIT.x, EXIT.y, HIT_R, REG);

  it('a bullet that clears the wall corner during the push tick threatens the exit behind it', () => {
    const world = quiet();
    // The wall hides the exit from where the round is now, not from where it ends its step.
    wall(world, 26_000, 41_950, 512, 1_000);
    const b = round(world, 22_000, 42_000, 8_000, -2_600);
    expect(segmentHitsSolidWall(world, b.x, b.y, EXIT.x, EXIT.y), 'covered at the start of the step').toBe(true);
    expect(segmentHitsSolidWall(world, b.x, b.y, b.x + b.vx, b.y + b.vy), 'the flight itself clears the wall').toBe(false);
    expect(threatened(world)).toBe(true);
    // The same round flying into the wall is stopped by it.
    b.vy = -2_000;
    expect(segmentHitsSolidWall(world, b.x, b.y, b.x + b.vx, b.y + b.vy)).toBe(true);
    expect(threatened(world)).toBe(false);
  });

  it('a wall on its last live tick is gone by the collision step and covers nothing', () => {
    for (const [remainingTicks, exposed] of [[1, true], [2, false]] as const) {
      const world = quiet();
      wall(world, EXIT.x - 2_000, EXIT.y, 256, 8_000, { remainingTicks });
      round(world, EXIT.x - 4_000, EXIT.y, 3_800, 0);
      expect(threatened(world), `remainingTicks ${remainingTicks}`).toBe(exposed);
    }
  });

  it('a Stasis-slowed expiring mine that stops short of the wall still reaches the exit with its blast', () => {
    const world = quiet();
    wall(world, EXIT.x, EXIT.y - 6_000, 8_000, 256);
    // At full speed it dies on the wall; slowed it goes off in front of it, inside blast range of the exit.
    const mine = round(world, EXIT.x, EXIT.y - 3_000, 0, -4_000, { ordnanceKind: 'mine', maxAgeTicks: 600, ageTicks: 599 });
    expect(REG.ordnance.mine!.blastRadiusFx).toBeGreaterThan(3_000);
    expect(segmentHitsSolidWall(world, mine.x, mine.y, mine.x, mine.y + mine.vy)).toBe(true);
    expect(threatened(world), 'nothing slows it').toBe(false);
    pilotOf(world).stasisActive = true;
    expect(threatened(world), 'Stasis bubble live').toBe(true);
  });
});

describe('blast-wall exits covered from a bound rail', () => {
  const REG = registryWith([enemy('sm_rail_tower', {})], sector([segment()]));

  /** S9 wall and rail dimensions: the wall catches the pilot while a rail fires over its right-hand exit. */
  function pushUnderRail(stepXFx: number): { world: WorldState; exit: readonly [number, number]; iFrames: number } {
    const world = makeWorld(REG);
    tick(world, REG, 1);
    placePilot(world, 24_552, 51_230);
    const p = pilotOf(world);
    p.combatStats.hitboxRadiusFx = 448;
    p.shieldCharges = 1;
    p.iFrames = 0;
    Object.assign(at(world.pools.hazards, allocHazard(world)), {
      kind: 'solid_wall', shape: 'rect', x: 18_432, y: 51_200, halfWFx: 6_144, halfHFx: 2_816, vx: 0, telegraphTicks: 0, remainingTicks: 600, maxTicks: 600, ownerUid: -1,
    });
    const tower = spawnUnit(world, REG, 'sm_rail_tower' as EnemyId, 7_360, 15_360);
    tower.vx = stepXFx;
    tower.vy = 0;
    const rail = at(world.pools.enemyBullets, allocEnemyBullet(world));
    Object.assign(rail, {
      x: 7_360, y: 15_360, vx: 0, vy: 0, angleAng: 178, lengthFx: 69_120, radiusFx: 1_024, damageSub: 100, isBeam: true, bindToSource: true,
      sourceEnemyUid: tower.uid, telegraphTicks: 0, ageTicks: 10, maxAgeTicks: 600,
    });
    expect(segmentHitsSolidWall(world, rail.x, rail.y, 26_048, 51_230), 'covered from the old muzzle').toBe(true);
    stepStageMechanics(world, REG);
    const exit = [p.x, p.y] as const;
    const iFrames = p.iFrames;
    tower.x += stepXFx;
    syncBoundBossBeams(world);
    expect(rail.x).toBe(7_360 + stepXFx);
    stepCollisionsShatterAndBeacons(world, REG);
    return { world, exit, iFrames };
  }

  it('a rail whose muzzle steps out of the wall shadow this tick never costs the pushed pilot a shield', () => {
    const { world, exit, iFrames } = pushUnderRail(192);
    expect(segmentHitsSolidWall(world, 7_552, 15_360, 26_048, 51_230), 'the new muzzle sees the near exit').toBe(false);
    expect(pilotOf(world).shieldCharges).toBe(1);
    // Safe by another exit, or by the D-088 grace.
    expect(exit[0] !== 26_048 || exit[1] !== 51_230 || iFrames > 0).toBe(true);
  });

  it('a standing rail leaves the covered exit alone: nearest side, no grace', () => {
    const { world, exit, iFrames } = pushUnderRail(0);
    expect([exit, iFrames]).toEqual([[26_048, 51_230], 0]);
    expect(pilotOf(world).shieldCharges).toBe(1);
  });
});

describe('solid walls against fast shots', () => {
  const REG = registryWith([], sector([segment()]));
  const X = 34_560;
  const Y = 40_000;

  function walled(halfWFx: number, halfHFx: number): WorldState {
    const world = makeWorld(REG);
    tick(world, REG, 1);
    const h = at(world.pools.hazards, allocHazard(world));
    Object.assign(h, { kind: 'solid_wall', shape: 'rect', x: X, y: Y, halfWFx, halfHFx, vx: 0, telegraphTicks: 0, remainingTicks: 600, maxTicks: 600, ownerUid: -1 });
    return world;
  }

  it('a 1 px wall stops a shot of any speed, whatever its length or phase', () => {
    const world = walled(8_192, 128);
    for (const length of [2_000, 20_000, 90_000, 400_000]) {
      for (const phase of [1, 517, 1_023, 1_999]) {
        expect(solidWallBlocksSegment(world, X, Y + phase, X, Y + phase - length, 0), `length ${length} phase ${phase}`).toBe(true);
        expect(solidWallBlocksSegment(world, X, Y + 200 + phase, X, Y + 200 + phase + length, 0), 'flying away').toBe(false);
      }
    }
  });

  it('a diagonal shot grazing a corner is judged by true distance: inside its radius hits, outside passes', () => {
    const world = walled(2_048, 2_048);
    const corner = { x: X + 2_048, y: Y + 2_048 };
    // A 45° line whose closest approach to the corner is `gap` px-Fx away along the diagonal.
    const crosses = (gap: number, radiusFx: number): boolean => {
      const cx = corner.x + gap;
      const cy = corner.y + gap;
      return solidWallBlocksSegment(world, cx - 6_000, cy + 6_000, cx + 6_000, cy - 6_000, radiusFx);
    };
    // gap 400 on each axis = 566 away.
    expect(crosses(400, 560)).toBe(false);
    expect(crosses(400, 570)).toBe(true);
    expect(crosses(0, 0)).toBe(true);
    // The square corner of an inflated box would have counted this one.
    expect(crosses(400, 420)).toBe(false);
  });

  it('a primary ordnance breaker cuts what stands in front of the wall, never what it hides; a Rail slug ignores it', () => {
    const cut = (mineY: number, coreArmorBypass = false): boolean => {
      const world = walled(8_192, 256);
      const mine = at(world.pools.enemyBullets, allocEnemyBullet(world));
      Object.assign(mine, { x: X, y: mineY, vx: 0, vy: 0, radiusFx: 768, ordnanceKind: 'mine', hpSub: 100, maxHpSub: 100, maxAgeTicks: 600 });
      const shot = at(world.pools.playerShots, allocPlayerShot(world)) as ShotSlot;
      const from = Y + 4_000;
      Object.assign(shot, {
        pilot: 0, weaponId: 'wpn_spread', x: X, y: Y - 4_000, prevX: X, prevY: from, originX: X, originY: from, vx: 0, vy: -8_000,
        radiusFx: 256, damageSub: 5_000, pierceRemaining: 0, maxAgeTicks: 9, rangeFx: 200_000, ordnanceBreaker: true, coreArmorBypass,
      });
      expect(shotStoppedShortByWall(world, shot, mine.x, mine.y, mine.radiusFx)).toBe(mineY < Y && !coreArmorBypass);
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      return !mine.active;
    };
    expect(cut(Y + 2_000), 'in front').toBe(true);
    expect(cut(Y - 2_500), 'behind').toBe(false);
    expect(cut(Y - 2_500, true), 'behind, Rail slug').toBe(true);
  });

  it.each([
    ['a drone dart', 1_024, 2_950],
    ['a normal breaker', 256, 2_150],
  ])('%s that strikes a wall corner first never cuts the mine it would reach later in the step', (_who, radiusFx, mineDx) => {
    const corner = { x: X + 6_144, y: Y + 2_816 };
    const cut = (extra: Partial<ShotSlot> = {}, mineDy = -1_572, wallUp = true): boolean => {
      const world = walled(6_144, 2_816);
      if (!wallUp) clearSolidWalls(world);
      const mine = at(world.pools.enemyBullets, allocEnemyBullet(world));
      Object.assign(mine, { x: corner.x + mineDx, y: corner.y + mineDy, vx: 0, vy: 0, radiusFx: 2_048, ordnanceKind: 'mine', hpSub: 2_500, maxHpSub: 2_500, maxAgeTicks: 600 });
      const shot = at(world.pools.playerShots, allocPlayerShot(world)) as ShotSlot;
      Object.assign(shot, {
        pilot: 0, weaponId: 'wpn_spread', x: corner.x - 100, prevX: corner.x - 100, prevY: corner.y + 1_500, y: corner.y - 1_572,
        originX: corner.x - 100, originY: corner.y + 1_500, vx: 0, vy: -3_072, radiusFx, damageSub: 3_000, pierceRemaining: 0,
        maxAgeTicks: 9, rangeFx: 200_000, ordnanceBreaker: true, ...extra,
      });
      if (wallUp) expect(solidWallBlocksSegment(world, shot.prevX, shot.prevY, shot.x, shot.y, radiusFx)).toBe(true);
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      return !mine.active;
    };
    expect(cut({}, undefined, false), 'no wall').toBe(true);
    expect(cut(), 'the wall is struck first').toBe(false);
    expect(cut({ coreArmorBypass: true }), 'Rail slug').toBe(true);
    // Level with the start of the step, the mine is touched before the wall.
    expect(cut({}, 1_500), 'in front').toBe(true);
  });

  it('orders the two contacts exactly: one Fx decides, and a tie belongs to the wall', () => {
    const world = walled(8_192, 256);
    const shot = at(world.pools.playerShots, allocPlayerShot(world)) as ShotSlot;
    Object.assign(shot, { x: X, prevX: X, prevY: Y + 4_000, y: Y - 4_000, radiusFx: 200, coreArmorBypass: false });
    // The shot stops at Y + 456; it touches a radius-300 round on its path 500 Fx before the round's centre.
    const stopped = (yFx: number, xFx = X, radiusFx = 300): boolean => shotStoppedShortByWall(world, shot, xFx, yFx, radiusFx);
    expect([stopped(Y - 43), stopped(Y - 44), stopped(Y - 45)]).toEqual([false, true, true]);
    // 3-4-5 offset: 300 aside, contact 400 before the centre. Then an irrational one just either side of the wall.
    expect([stopped(Y + 57, X + 300), stopped(Y + 56, X + 300)]).toEqual([false, true]);
    expect([stopped(Y + 157, X + 401), stopped(Y + 158, X + 401)]).toEqual([true, false]);
    // A diagonal path past the corner compares two irrational contacts.
    const cx = X + 8_192;
    const cy = Y + 256;
    Object.assign(shot, { prevX: cx + 3_000, prevY: cy + 3_100, x: cx - 3_000, y: cy - 2_900 });
    expect([stopped(cy + 1, cx + 1, 0), stopped(cy, cx, 0), stopped(cy, cx, 1)]).toEqual([false, true, false]);
  });
});

describe('split mines, relay shields and reflector range', () => {
  it('a split mine lives exactly `maxAgeTicks` live ticks after its arming telegraph', () => {
    const maxAgeTicks = 40;
    const split = { count: 2, spreadAng: 512, speedFx: 256, brakeAfterTicks: 4, chainRadiusFx: 0, damageSub: 100, radiusFx: 512, maxAgeTicks };
    const REG = registryWith([enemy('sm_split_clock', { splitOnDeath: split })], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_split_clock' as EnemyId, 34_560, 25_600);
    placePilot(world, 34_560, 110_000);
    pilotOf(world).iFrames = 100_000;
    unit.hpSub = 0;
    tick(world, REG, 1);
    const mines = activeBullets(world);
    expect(mines).toHaveLength(2);
    tickUntil(world, REG, () => world.hitStopTicks === 0 && mines.every((b) => b.telegraphTicks === 0), 60);
    const age = mines[0]!.ageTicks;
    let live = 0;
    while (mines[0]!.active && live < 500) {
      const frozen = world.hitStopTicks > 0;
      tick(world, REG, 1);
      if (!frozen) live += 1;
    }
    // `age` is what the clock already read on the arming tick (0 or 1).
    expect(age).toBeLessThanOrEqual(1);
    expect(live + age).toBe(maxAgeTicks);
  });

  it('a relay shield scales direct shots only: splash and burn bypass it on purpose', () => {
    const REG = registryWith(
      [
        enemy('sm_relay_doc', { shieldRelay: { drBps: 7_000, radiusFx: 20_480, maxAllies: 2, staggerTicks: 45 }, maxHpSub: 1_000_000 }),
        enemy('sm_ally_doc', { maxHpSub: 1_000_000 }),
      ],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    spawnUnit(world, REG, 'sm_relay_doc' as EnemyId, 34_560, 25_600);
    const ally = spawnUnit(world, REG, 'sm_ally_doc' as EnemyId, 44_800, 25_600);
    tick(world, REG, 1);
    expect(ally.shieldedByUid).toBeGreaterThan(0);
    let hp = ally.hpSub;
    fireShotAt(world, REG, ally.x, ally.y, 10_000);
    expect(hp - ally.hpSub, 'direct shot').toBe(3_000);
    hp = ally.hpSub;
    const ctx = getLiveOverhaulContext(world, REG);
    ctx.damageEnemy(pilotOf(world), ally, 10_000, 'splash');
    expect(hp - ally.hpSub, 'splash').toBe(10_000);
    hp = ally.hpSub;
    ctx.applyBurn(ally, 0, 6_000, 30);
    stepPlayerDamageAndKills(world, REG, ctx);
    expect(hp - ally.hpSub, 'one burn tick').toBe(100);
  });

  it('the reflector minimum range comes from the authored stance, not a twin constant', () => {
    const authored = CONTENT_REGISTRY.enemies.enemy_mirror_escort;
    const range = 20_000;
    const REG = registryWith([{ ...authored, directionalArmor: { ...authored.directionalArmor!, reflectorMinRangeFx: range } }], sector([segment()]));
    const answers = (registry: ContentRegistry, distance: number): boolean => {
      const world = makeWorld(registry);
      const unit = spawnUnit(world, registry, authored.id, 34_560, 25_600);
      unit.stanceTicks = 10;
      unit.poseAngle1024 = 256;
      return reflectorAnswers(world, registry, unit, unit.x, unit.y + distance) !== null;
    };
    const shipped = authored.directionalArmor!.reflectorMinRangeFx!;
    expect(shipped).toBeLessThan(range);
    expect([answers(CONTENT_REGISTRY, shipped - 1), answers(CONTENT_REGISTRY, shipped)]).toEqual([false, true]);
    expect([answers(REG, range - 1), answers(REG, range)]).toEqual([false, true]);
  });
});
