/**
 * Core V2 Wave 0C — Threat 3–5 mechanical escalation hooks (D-084).
 *   T3  `BossPartDef.onBreakRevenge`     — the revenge volley fires where the part breaks at Threat >= `minThreatRank` (default 3);
 *   T4  `EnemyAttackDef.minThreatRank`   — phase-exclusive attack: below its rank it never fires and its clock never runs
 *                                          (boss core, boss part and non-boss emitters);
 *   T5  `EnemyAttackDef.threatTelegraph` — beam / rail / zone telegraphs tighten by `bps` from Threat 5 only, never below
 *                                          `MIN_TELEGRAPH_TICKS_T5` (the 24-tick fairness floor);
 *   Council 3 — the 48 px point-blank backstop on every break-revenge volley, and the Threat 5 chaining break:
 *                                          `onBreakRevenge` plus one telegraphed `mortar_zone` secondary burst at the break
 *                                          point `+30t` later (serialized hazard pool, 8-orb radial burst on detonation);
 * plus per-tick determinism of a fully hooked Threat 5 fight and a Threat 0 run that stays bit-identical to the same
 * boss without any hook. Every fixture lives in a test-only registry; the shipped S1–S10 bosses stay byte-identical.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type {
  BossDef,
  BossId,
  BossPartDef,
  BossPartId,
  BossPhaseDef,
  BossTetherAttackDef,
  BossWindEventDef,
  ContentRegistry,
  DuelAiDef,
  EnemyAttackDef,
  EnemyDef,
  EnemyId,
  OnBreakRevengeDef,
  SectorDef,
} from '@content/types';
import { BGM_BOSS_SECTOR } from '@content/types';
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_HULL_SOURCE_UID,
  BOSS_RESERVED_SLOTS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_SLOW_FX,
  INPUT_BIT,
  MIN_TELEGRAPH_TICKS_T5,
} from '@sim/constants';
import { ANGLE_DOWN, divTrunc, fxHypot } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { allocPlayerShot, type EnemyBulletSlot, type EnemySlot, type HazardSlot } from '@sim/state/pools';
import { BOSS_DUEL_STATE, computeStateHash, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { bossPartBreaksAtThreat, spawnBoss } from '@sim/systems/boss';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { resolveAttackTelegraphTicks, spawnEnemyAttack } from '@sim/systems/enemies';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

/** Parked at the spawn point for the whole test (single waypoint with an endless dwell). */
const STATIC_MOTION = { kind: 'waypoints', speedFx: 384, points: [{ xFx: 34_560, yFx: 23_040, dwellTicks: 1_000_000 }] } as const;

const RANKS: readonly number[] = [0, 1, 2, 3, 4, 5];
const T4_RANK = 4;

const pid = (id: string): BossPartId => id as BossPartId;

function part(id: string, extra: Partial<BossPartDef> = {}): BossPartDef {
  return {
    id: pid(id),
    role: 'turret',
    armorGroup: 0,
    maxHpSub: 2_000_000,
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

function core(id = 'threat_core', extra: Partial<BossPartDef> = {}): BossPartDef {
  return part(id, { role: 'core', maxHpSub: 4_000_000, hitboxRadiusFx: 5_120, scoreReward: 100, capacitorValue: 60_000, ...extra });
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

function phase(hpThresholdBps: number, activePartIds: readonly string[] = [], extra: Partial<BossPhaseDef> = {}): BossPhaseDef {
  return { hpThresholdBps, coreAttacks: [], activePartIds: activePartIds.map(pid), spawnEvents: [], ...extra };
}

function boss(id: string, parts: readonly BossPartDef[], phases: readonly BossPhaseDef[], extra: Partial<BossDef> = {}): BossDef {
  return {
    id: id as BossId,
    layer: 'ground',
    maxHpSub: 4_000_000,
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
    phases,
    pointBlankHazard: null,
    scoreReward: 100,
    timeoutScoreReward: 50,
    fullDismantleBonusScore: 10,
    phaseAddScoreCap: 0,
    ...extra,
  };
}

function enemy(id: string, attacks: readonly EnemyAttackDef[]): EnemyDef {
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
    attacks,
  } as EnemyDef;
}

/* ---- Attacks (every volley carries a distinct damage so a run can be told apart by its bullets) ---- */

/** T3: an 8-way revenge ring fired where the part breaks. */
const REVENGE_VOLLEY: EnemyAttackDef = atk({
  pattern: 'radial',
  bulletCount: 8,
  spreadAng: 1024,
  bulletShape: 'needle',
  bulletDamageSub: 150,
  firstShotDelayTicks: 0,
  cooldownTicks: 600,
});

/** T4: core 6-fan and part 3-curtain gated at rank 4, plus an ungated 2-curtain sibling on the same part. */
const T4_CORE_ATK: EnemyAttackDef = atk({
  pattern: 'radial',
  bulletCount: 6,
  spreadAng: 1024,
  bulletShape: 'diamond',
  bulletDamageSub: 120,
  bulletSpeedFx: 512,
  minThreatRank: T4_RANK,
  firstShotDelayTicks: 40,
  cooldownTicks: 90,
});
const T4_PART_ATK: EnemyAttackDef = atk({
  pattern: 'curtain',
  bulletCount: 3,
  spreadAng: 128,
  bulletDamageSub: 110,
  bulletSpeedFx: 512,
  minThreatRank: T4_RANK,
  firstShotDelayTicks: 25,
  cooldownTicks: 60,
});
const UNGATED_PART_ATK: EnemyAttackDef = atk({
  pattern: 'curtain',
  bulletCount: 2,
  spreadAng: 64,
  bulletDamageSub: 100,
  bulletSpeedFx: 512,
  firstShotDelayTicks: 25,
  cooldownTicks: 60,
});
const T4_ENEMY_ATK: EnemyAttackDef = atk({
  pattern: 'radial',
  bulletCount: 5,
  spreadAng: 1024,
  bulletDamageSub: 105,
  bulletSpeedFx: 512,
  rangeFx: 131_072,
  minThreatRank: T4_RANK,
  firstShotDelayTicks: 15,
  cooldownTicks: 45,
});

/** T5: beam / rail / zone telegraphs. 60 t × 50% = 30 t; 600 t × 1% and 30 t × 1% both clamp to the 24-t floor. */
const T5_BEAM_ATK: EnemyAttackDef = atk({
  pattern: 'beam',
  isBeam: true,
  bindToSource: true,
  bulletShape: 'needle',
  bulletDamageSub: 130,
  telegraphTicks: 60,
  threatTelegraph: { bps: 5_000 },
  durationTicks: 40,
  beamLengthFx: 65_536,
  bulletRadiusFx: 512,
  firstShotDelayTicks: 20,
  cooldownTicks: 600,
});
const T5_RAIL_FLOOR_ATK: EnemyAttackDef = atk({
  pattern: 'rail_line',
  bulletShape: 'needle',
  bulletDamageSub: 130,
  telegraphTicks: 600,
  threatTelegraph: { bps: 100 },
  durationTicks: 30,
  bulletRadiusFx: 512,
  firstShotDelayTicks: 20,
  cooldownTicks: 600,
});
const T5_ZONE_ATK: EnemyAttackDef = atk({
  zoneKind: 'mortar_zone',
  bulletDamageSub: 140,
  zoneTelegraphTicks: 96,
  threatTelegraph: { bps: 5_000 },
  zoneDurationTicks: 10,
  firstShotDelayTicks: 20,
  cooldownTicks: 600,
});
const T5_ZONE_FLOOR_ATK: EnemyAttackDef = atk({
  zoneKind: 'mortar_zone',
  bulletDamageSub: 140,
  zoneTelegraphTicks: 30,
  threatTelegraph: { bps: 100 },
  zoneDurationTicks: 10,
  firstShotDelayTicks: 20,
  cooldownTicks: 600,
});

/** The same attack with its D-084 hooks removed (control fixture for the Threat 0 inertness proof). */
function withoutHooks({ minThreatRank, threatTelegraph, ...rest }: EnemyAttackDef): EnemyAttackDef {
  return rest;
}

/* ---- Bosses ---- */

function revengeBoss(id: string, onBreakRevenge: OnBreakRevengeDef): BossDef {
  return boss(id, [core(undefined, { offsetYFx: -6_144 }), part('threat_vengeful', { offsetXFx: -10_240, onBreakRevenge })], [phase(10_000, ['threat_vengeful'])]);
}

const REVENGE_DEFAULT = revengeBoss('boss_threat_revenge', { attack: REVENGE_VOLLEY });
const REVENGE_LOCKED_T5 = revengeBoss('boss_threat_revenge_t5', { minThreatRank: 5, attack: REVENGE_VOLLEY });
const REVENGE_LOCKED_T1 = revengeBoss('boss_threat_revenge_t1', { minThreatRank: 1, attack: REVENGE_VOLLEY });

/** T4 boss: a rank-4 gated core fan, plus a part carrying the gated curtain beside an ungated sibling. */
const T4_GATE_BOSS = boss(
  'boss_threat_gate',
  [core(undefined, { offsetYFx: -6_144 }), part('threat_gate', { offsetXFx: 10_240, attacks: [T4_PART_ATK, UNGATED_PART_ATK] })],
  [phase(10_000, ['threat_gate'], { coreAttacks: [T4_CORE_ATK] })],
);

interface SinkHooks {
  /** T3 revenge on the hardpoint. */
  readonly revenge: boolean;
  /** T4 `minThreatRank` on the core fan and the part curtain. */
  readonly gate: boolean;
  /** T5 `threatTelegraph` on the beam and the zone. */
  readonly tighten: boolean;
}

/** Every Threat 3–5 hook on one fight: T4 core fan + T5 beam + T5 zone, T4 part curtain + T3 revenge hardpoint. */
function kitchenSink(hooks: SinkHooks): BossDef {
  const coreAttacks = [hooks.gate ? T4_CORE_ATK : withoutHooks(T4_CORE_ATK), hooks.tighten ? T5_BEAM_ATK : withoutHooks(T5_BEAM_ATK), hooks.tighten ? T5_ZONE_ATK : withoutHooks(T5_ZONE_ATK)];
  const partAttacks = [hooks.gate ? T4_PART_ATK : withoutHooks(T4_PART_ATK), UNGATED_PART_ATK];
  return boss(
    'boss_threat_sink',
    [
      core(undefined, { offsetYFx: -6_144 }),
      part('threat_gate', { offsetXFx: 10_240, attacks: partAttacks }),
      part('threat_vengeful', { offsetXFx: -12_288, attacks: partAttacks, ...(hooks.revenge ? { onBreakRevenge: { attack: REVENGE_VOLLEY } } : {}) }),
    ],
    [phase(10_000, ['threat_gate', 'threat_vengeful'], { coreAttacks })],
  );
}

const KITCHEN_SINK = kitchenSink({ revenge: true, gate: true, tighten: true });
/** Same fight minus the hooks that must be inert at Threat 0 (the T4 gate is a suppressor and is kept). */
const KITCHEN_SINK_NO_INERT_HOOKS = kitchenSink({ revenge: false, gate: true, tighten: false });

const T4_ENEMY = enemy('enemy_threat_gate', [T4_ENEMY_ATK]);

/* ---- Council 1: tether / crosswind / duel telegraph tightening & unbound revenge beams ---- */

/** T5 tether: 60 t authored; 20 t shorter from Threat 5 (40 t), or floored at 24 t by an oversized delta. */
const T5_TETHER_BASE: BossTetherAttackDef = { partAId: pid('threat_tether_l'), partBId: pid('threat_tether_r'), cooldownTicks: 60, damageSub: 150, widthFx: 512, telegraphTicks: 60, durationTicks: 45 };
const T5_TETHER: BossTetherAttackDef = { ...T5_TETHER_BASE, threatTelegraph: { deltaTicks: 20 } };
const T5_TETHER_FLOOR: BossTetherAttackDef = { ...T5_TETHER_BASE, threatTelegraph: { deltaTicks: 400 } };
const T5_TETHER_EARLY: BossTetherAttackDef = { ...T5_TETHER_BASE, threatTelegraph: { deltaTicks: 20, fromThreatRank: 3 } };
/** `fromThreatRank: 1` is clamped up to 3, so Threat 1–2 keep the authored telegraph. */
const T5_TETHER_RANK1: BossTetherAttackDef = { ...T5_TETHER_BASE, threatTelegraph: { deltaTicks: 20, fromThreatRank: 1 } };

function tetherBoss(id: string, tether: BossTetherAttackDef): BossDef {
  return boss(
    id,
    [core(undefined, { offsetYFx: -6_144 }), part('threat_tether_l', { offsetXFx: -8_192 }), part('threat_tether_r', { offsetXFx: 8_192 })],
    [phase(10_000, ['threat_tether_l', 'threat_tether_r'], { tetherAttack: tether })],
  );
}

/** T5 crosswind: a 60 t telegraph ahead of a 40 t gust, every 400 t. */
const T5_WIND_BASE: BossWindEventDef = { intervalTicks: 400, telegraphTicks: 60, durationTicks: 40, forceFx: 512 };
const T5_WIND: BossWindEventDef = { ...T5_WIND_BASE, threatTelegraph: { deltaTicks: 20 } };
const T5_WIND_FLOOR: BossWindEventDef = { ...T5_WIND_BASE, threatTelegraph: { deltaTicks: 400 } };

function windBoss(id: string, windEvent: BossWindEventDef): BossDef {
  return boss(id, [core()], [phase(10_000, [], { windEvent })]);
}

/** T5 duel: a 40 t dash telegraph; 10 t shorter from Threat 5 (30 t), or floored at 24 t. */
const T5_DUEL_BASE: DuelAiDef = {
  strafeSpeedFx: 512,
  lagTicks: 30,
  hoverYFx: 23_040,
  strafeTicks: 40,
  telegraphTicks: 40,
  dashSpeedFx: 1_024,
  dashTicks: 12,
  feintEvery: 2,
  feintAngleAng: 128,
  punishTicks: 20,
  punishDamageMult: 2,
  crescent: atk({ pattern: 'beam', isBeam: true, bindToSource: true, durationTicks: 30, telegraphTicks: 8, beamLengthFx: 24_576, bulletRadiusFx: 512 }),
  mirrorShots: {},
};
const T5_DUEL: DuelAiDef = { ...T5_DUEL_BASE, threatTelegraph: { deltaTicks: 10 } };
const T5_DUEL_FLOOR: DuelAiDef = { ...T5_DUEL_BASE, threatTelegraph: { deltaTicks: 400 } };

function duelBoss(id: string, duel: DuelAiDef): BossDef {
  return boss(id, [core(undefined, { maxHpSub: 4_000_000 })], [phase(10_000, [], { duel })]);
}

/** T3 revenge beam (authored bound to its source): the volley must stay where the part broke. */
const REVENGE_BEAM: EnemyAttackDef = atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 60, durationTicks: 120, beamLengthFx: 16_384, bulletRadiusFx: 512, bulletSpeedFx: 0, bulletDamageSub: 160, bulletShape: 'needle' });
const PATROLLING_MOTION = { kind: 'patrol_sine', amplitudeFx: 20_480, periodTicks: 360 } as const;
const REVENGE_BEAM_BOSS = boss(
  'boss_threat_revenge_beam',
  [core(undefined, { offsetYFx: -6_144 }), part('threat_vengeful', { offsetXFx: -10_240, onBreakRevenge: { attack: REVENGE_BEAM } })],
  [phase(10_000, ['threat_vengeful'])],
  { motion: PATROLLING_MOTION },
);

/* ---- Registry & world helpers ---- */

function registryWith(bosses: readonly BossDef[] = [], enemies: readonly EnemyDef[] = []): ContentRegistry {
  const bossTable: Record<string, BossDef> = { ...CONTENT_REGISTRY.bosses };
  for (const def of bosses) bossTable[def.id] = def;
  const enemyTable: Record<string, EnemyDef> = { ...CONTENT_REGISTRY.enemies };
  for (const def of enemies) enemyTable[def.id] = def;
  return createTestRegistry({
    bosses: bossTable as unknown as ContentRegistry['bosses'],
    enemies: enemyTable as unknown as ContentRegistry['enemies'],
    sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
  });
}

function makeWorld(registry: ContentRegistry, bossId: string | null, threatRank: number): WorldState {
  const init = createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry, weapons: ['wpn_spread', null], threatRank });
  const world = createWorldFromV07Init(init, registry);
  if (bossId !== null) spawnBoss(world, bossId as BossId, registry);
  return world;
}

/** Runs the boss entry out so every fight starts from the hover line. */
function settleEntry(world: WorldState, registry: ContentRegistry): void {
  while (world.boss.entryRemainingTicks > 0) stepWorld(world, 0, 0, registry);
}

/** A hardpoint break freezes the world for a few hit-stop ticks; run them out before counting telegraph ticks. */
function drainHitStop(world: WorldState, registry: ContentRegistry): void {
  while (world.hitStopTicks > 0) stepWorld(world, 0, 0, registry);
}

/** Parks a pilot at an exact position (previous position aligned, so no swept motion this tick). */
function parkPilot(pilot: WorldState['players'][number], x: number, y: number): void {
  pilot.x = x;
  pilot.y = y;
  pilot.prevX = x;
  pilot.prevY = y;
}

const mortarZones = (world: WorldState): HazardSlot[] => world.pools.hazards.filter((h) => h.active && h.kind === 'mortar_zone');

interface SpawnedThisTick {
  /** Enemy bullets allocated on the step, in uid (emission) order. */
  readonly bullets: EnemyBulletSlot[];
  readonly hazards: HazardSlot[];
}

/** Steps one tick and returns what that step allocated. */
function stepOnce(world: WorldState, registry: ContentRegistry, input = 0): SpawnedThisTick {
  const uidBefore = world.nextUid;
  stepWorld(world, input, 0, registry);
  const bullets = world.pools.enemyBullets.filter((b) => b.active && b.uid >= uidBefore).sort((a, b) => a.uid - b.uid);
  const hazards = world.pools.hazards.filter((h) => h.active && h.uid >= uidBefore);
  return { bullets, hazards };
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function bossSlots(world: WorldState): EnemySlot[] {
  const out: EnemySlot[] = [];
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null) out.push(slot);
  }
  return out;
}

function slotOf(world: WorldState, partId: string): EnemySlot {
  for (const slot of bossSlots(world)) {
    if (slot.bossPartId === partId) return slot;
  }
  throw new Error(`live boss part ${partId} missing`);
}

function hasSlot(world: WorldState, partId: string): boolean {
  return bossSlots(world).some((slot) => slot.bossPartId === partId);
}

/** Zeroes the part's HP and steps once so `settleKills` breaks it on that very tick. */
function breakPart(world: WorldState, registry: ContentRegistry, partId: string): SpawnedThisTick {
  slotOf(world, partId).hpSub = 0;
  const spawned = stepOnce(world, registry);
  expect(hasSlot(world, partId), `${partId} retired on the break tick`).toBe(false);
  return spawned;
}

/** Spawns a fully arrived, stationary unit at an exact position through the canonical timeline spawner. */
function spawnUnit(world: WorldState, registry: ContentRegistry, enemyId: EnemyId, xFx: number, yFx: number): EnemySlot {
  const before = new Set<number>();
  for (let i = BOSS_RESERVED_SLOTS; i < world.pools.enemies.length; i++) if (at(world.pools.enemies, i).active) before.add(i);
  spawnEnemyFromEvent(
    world,
    { atTick: 0, enemyId, count: 1, spacingTicks: 0, xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'straight' },
    0,
    registry,
  );
  for (let i = BOSS_RESERVED_SLOTS; i < world.pools.enemies.length; i++) {
    const slot = at(world.pools.enemies, i);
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

/** `radial` emission angles (`fireAttack`): `spreadAng / count` steps from +X. */
function radialAngles(count: number, spreadAng: number): number[] {
  const step = divTrunc(spreadAng, count);
  return Array.from({ length: count }, (_, i) => step * i);
}

/** `curtain` emission angles (`emitFan` about ANGLE_DOWN): `spreadAng / (count - 1)` steps. */
function curtainAngles(count: number, spreadAng: number): number[] {
  const half = divTrunc(spreadAng, 2);
  const step = count > 1 ? divTrunc(spreadAng, count - 1) : 0;
  return Array.from({ length: count }, (_, i) => ANGLE_DOWN - half + step * i);
}

/* ------------------------------------------------------------------ */
/* Threat 2 — stage kill revenge                                        */
/* ------------------------------------------------------------------ */

describe('D-078 Threat 2 — stage kill revenge', () => {
  const prey = enemy('enemy_threat_revenge', []);
  const registry = registryWith([], [prey]);

  function killAt(distancePx: number, source: 'shot' | 'splash' | 'burn' | 'shockwave' | 'shrapnel' | 'child') {
    const world = makeWorld(registry, null, 2);
    const p = world.players[0];
    const e = spawnUnit(world, registry, prey.id, p.x, p.y - distancePx * 256);
    if (source === 'shot' || source === 'shrapnel' || source === 'child') {
      const shot = world.pools.playerShots[allocPlayerShot(world)]!;
      shot.x = shot.prevX = e.x;
      shot.y = shot.prevY = shot.originY = e.y;
      shot.damageSub = e.hpSub * 2;
      shot.isShrapnel = source === 'shrapnel';
      shot.genDepth = source === 'child' ? 1 : 0;
      shot.spawnedTick = world.tick - 1;
    } else {
      e.lastHitSource = source;
      e.lastHitPilot = 0;
      e.hpSub = 0;
    }
    stepPlayerDamageAndKills(world, registry, getLiveOverhaulContext(world, registry));
    expect(e.active).toBe(false);
    return world.pools.enemyBullets.filter((b) => b.active);
  }

  it('suppresses primary kills strictly inside 72 px', () => {
    expect(killAt(71, 'shot')).toHaveLength(0);
    expect(killAt(72, 'shot')).toHaveLength(1);
    expect(killAt(100, 'shot')).toHaveLength(1);
  });

  it.each(['splash', 'burn', 'shockwave', 'shrapnel', 'child'] as const)('suppresses a %s kill even at 100 px', (source) => {
    expect(killAt(100, source)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Threat 3 — part-break revenge                                       */
/* ------------------------------------------------------------------ */

describe('D-084 Threat 3 — part-break revenge (`onBreakRevenge`)', () => {
  const REG = registryWith([REVENGE_DEFAULT, REVENGE_LOCKED_T5, REVENGE_LOCKED_T1]);

  it('destroying the part emits zero revenge bullets at Threat 0–2 and the exact 8-way ring at the break point at Threat 3–5', () => {
    const vengefulDef = at(REG.bosses[REVENGE_DEFAULT.id].parts, 1);
    for (const rank of RANKS) {
      const world = makeWorld(REG, REVENGE_DEFAULT.id, rank);
      settleEntry(world, REG);
      expect(world.pools.enemyBullets.some((b) => b.active), `T${rank} quiet before the break`).toBe(false);
      expect(bossPartBreaksAtThreat(world, vengefulDef), `T${rank} predicate`).toBe(rank >= 3);

      const part = slotOf(world, 'threat_vengeful');
      const breakX = part.x;
      const breakY = part.y;
      const spawned = breakPart(world, REG, 'threat_vengeful');
      expect(world.boss.destroyedHardpoints, `T${rank} hardpoint credit`).toBe(1);

      if (rank < 3) {
        expect(spawned.bullets, `T${rank} revenge bullets`).toHaveLength(0);
        expect(spawned.hazards, `T${rank} hazards`).toHaveLength(0);
        expect(world.pools.enemyBullets.some((b) => b.active), `T${rank} field stays empty`).toBe(false);
        continue;
      }
      expect(spawned.bullets, `T${rank} revenge ring size`).toHaveLength(REVENGE_VOLLEY.bulletCount);
      expect(spawned.bullets.map((b) => b.angleAng), `T${rank} ring angles`).toEqual(radialAngles(8, 1024));
      for (const b of spawned.bullets) {
        expect(b.isBoss).toBe(true);
        expect(b.isBeam).toBe(false);
        expect(b.sourceEnemyUid).toBe(BOSS_HULL_SOURCE_UID);
        expect(b.shape).toBe('needle');
        expect(b.damageSub).toBe(REVENGE_VOLLEY.bulletDamageSub);
        expect(b.x).toBe(breakX);
        expect(b.y).toBe(breakY);
      }
    }
  });

  it('`onBreakRevenge.minThreatRank` overrides the default rank-3 gate: a rank-5 lock fires only at Threat 5, a rank-1 lock from Threat 1', () => {
    const cases: readonly { readonly boss: BossDef; readonly from: number }[] = [
      { boss: REVENGE_LOCKED_T5, from: 5 },
      { boss: REVENGE_LOCKED_T1, from: 1 },
    ];
    for (const { boss: def, from } of cases) {
      const vengefulDef = at(def.parts, 1);
      for (const rank of RANKS) {
        const world = makeWorld(REG, def.id, rank);
        settleEntry(world, REG);
        expect(bossPartBreaksAtThreat(world, vengefulDef), `${def.id} T${rank} predicate`).toBe(rank >= from);
        const spawned = breakPart(world, REG, 'threat_vengeful');
        expect(spawned.bullets.length, `${def.id} T${rank} revenge bullets`).toBe(rank >= from ? 8 : 0);
      }
    }
  });

  it('a beam revenge fires unbound from the break point: it never snaps back to the (moving) hull centre', () => {
    const REG = registryWith([REVENGE_BEAM_BOSS]);
    for (const rank of [0, 3, 5]) {
      const world = makeWorld(REG, REVENGE_BEAM_BOSS.id, rank);
      settleEntry(world, REG);
      const part = slotOf(world, 'threat_vengeful');
      const breakX = part.x;
      const breakY = part.y;
      const spawned = breakPart(world, REG, 'threat_vengeful');
      const beams = spawned.bullets.filter((b) => b.isBeam);
      expect(beams.length, `T${rank} revenge beam`).toBe(rank >= 3 ? 1 : 0);
      if (rank < 3) continue;
      const beam = beams[0]!;
      expect(beam.sourceEnemyUid).toBe(BOSS_HULL_SOURCE_UID);
      expect(beam.bindToSource).toBe(false);
      expect(beam.x).toBe(breakX);
      expect(beam.y).toBe(breakY);
      expect(beam.telegraphTicks).toBe(REVENGE_BEAM.telegraphTicks);
      // The hull patrols on; the telegraphing beam stays where the part broke instead of following it.
      for (let t = 0; t < 10; t++) stepOnce(world, REG);
      expect(beam.active).toBe(true);
      expect(world.boss.x).not.toBe(breakX + 10_240);
      expect(beam.x).toBe(breakX);
      expect(beam.y).toBe(breakY);
    }
  });

  /* ---- Council 3: 48 px point-blank backstop + Threat 5 chaining break ---- */

  it('Council 3: a break with an alive pilot inside 48 px answers with nothing at Threat 3–5 (volley and chain burst alike); exactly 48 px still fires', () => {
    for (const rank of [3, 4, 5]) {
      // 24 px left of the break point: inside the backstop, clear of the part's 12 px hull and of the core.
      const world = makeWorld(REG, REVENGE_DEFAULT.id, rank);
      settleEntry(world, REG);
      const part = slotOf(world, 'threat_vengeful');
      const pilot = at(world.players, 0);
      parkPilot(pilot, part.x - 6_144, part.y);
      pilot.iFrames = 1_000;
      const spawned = breakPart(world, REG, 'threat_vengeful');
      expect(pilot.status, `T${rank} pilot unharmed by the break`).toBe('Alive');
      expect(world.boss.destroyedHardpoints, `T${rank} the break itself still settles`).toBe(1);
      expect(spawned.bullets, `T${rank} point-blank volley`).toHaveLength(0);
      expect(spawned.hazards, `T${rank} point-blank chain burst`).toHaveLength(0);
      // Nothing detonates later either.
      drainHitStop(world, REG);
      for (let t = 0; t < 40; t++) expect(stepOnce(world, REG).bullets, `T${rank} t${t}`).toHaveLength(0);
      // Exactly 48 px away: outside the strict `r < 48 px` backstop, so the ring fires from the break point.
      const edge = makeWorld(REG, REVENGE_DEFAULT.id, rank);
      settleEntry(edge, REG);
      const edgePart = slotOf(edge, 'threat_vengeful');
      parkPilot(at(edge.players, 0), edgePart.x - 12_288, edgePart.y);
      const edgeSpawned = breakPart(edge, REG, 'threat_vengeful');
      expect(edgeSpawned.bullets, `T${rank} 48 px volley`).toHaveLength(8);
      for (const b of edgeSpawned.bullets) expect(fxHypot(b.x - at(edge.players, 0).x, b.y - at(edge.players, 0).y)).toBe(12_288);
    }
  });

  it('the backstop counts every alive pilot (a point-blank co-op partner suppresses the volley) and ignores an inactive seat', () => {
    // Solo: the P2 seat sits inside the backstop but is inactive, so the volley fires.
    const solo = makeWorld(REG, REVENGE_DEFAULT.id, 3);
    settleEntry(solo, REG);
    const part = slotOf(solo, 'threat_vengeful');
    parkPilot(at(solo.players, 1), part.x - 2_048, part.y);
    expect(at(solo.players, 1).active).toBe(false);
    expect(breakPart(solo, REG, 'threat_vengeful').bullets).toHaveLength(8);
    // Co-op: pilot 0 is far away, the partner is point-blank -> suppressed.
    const init = createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: REG, weapons: ['wpn_spread', 'wpn_spread'], threatRank: 3 });
    const coop = createWorldFromV07Init(init, REG);
    spawnBoss(coop, REVENGE_DEFAULT.id as BossId, REG);
    settleEntry(coop, REG);
    expect(coop.mode).toBe('coop');
    const coopPart = slotOf(coop, 'threat_vengeful');
    parkPilot(at(coop.players, 0), 8_192, 80_000);
    parkPilot(at(coop.players, 1), coopPart.x - 6_144, coopPart.y);
    at(coop.players, 1).iFrames = 1_000;
    expect(breakPart(coop, REG, 'threat_vengeful').bullets).toHaveLength(0);
  });

  it('Council 3: Threat 5 chains every break into one telegraphed secondary burst 30 t later at the break point (never at Threat 3–4)', () => {
    for (const rank of [3, 4, 5]) {
      const world = makeWorld(REG, REVENGE_DEFAULT.id, rank);
      settleEntry(world, REG);
      const part = slotOf(world, 'threat_vengeful');
      const breakX = part.x;
      const breakY = part.y;
      const spawned = breakPart(world, REG, 'threat_vengeful');
      expect(spawned.bullets, `T${rank} immediate volley`).toHaveLength(8);
      const zones = spawned.hazards.filter((h) => h.kind === 'mortar_zone');
      const cues = getEvents(world.events).filter((e) => e.type === 'boss_attack_cue' && e.kind === 'break_chain');
      if (rank < 5) {
        expect(zones, `T${rank} no chain burst`).toHaveLength(0);
        expect(cues, `T${rank} no chain cue`).toHaveLength(0);
        continue;
      }
      expect(zones).toHaveLength(1);
      expect(cues).toHaveLength(1);
      expect(cues[0]!.xFx).toBe(breakX);
      expect(cues[0]!.yFx).toBe(breakY);
      expect(cues[0]!.value).toBe(30);
      const zone = zones[0]!;
      // The ring sits on the break point: 24 px detonation radius, 30 t telegraph, the 8-orb burst as its budget.
      expect(zone.x).toBe(breakX);
      expect(zone.y).toBe(breakY);
      expect(zone.telegraphTicks).toBe(30);
      expect(zone.maxTicks).toBe(30);
      expect(zone.radiusFx).toBe(6_144);
      expect(zone.shape).toBe('circle');
      expect(zone.pilot).toBe(-1);
      expect(zone.tickInterval).toBe(12);
      expect(zone.remainingTicks).toBe(12);
      expect(zone.damageSub).toBe(REVENGE_VOLLEY.bulletDamageSub);
      expect(zone.budgetRemainingSub).toBe(8);
      // Hit-stop freezes the world first; then 29 stepped ticks of telegraph with nothing spawned.
      drainHitStop(world, REG);
      expect(zone.telegraphTicks).toBe(30);
      for (let t = 0; t < 29; t++) {
        const s = stepOnce(world, REG);
        expect(s.bullets, `t${t}`).toHaveLength(0);
        expect(s.hazards, `t${t}`).toHaveLength(0);
      }
      expect(zone.active).toBe(true);
      expect(zone.telegraphTicks).toBe(1);
      // Tick 30: the ring detonates into the 8-orb radial burst at the break point, with the impact cue.
      const boom = stepOnce(world, REG);
      expect(zone.telegraphTicks).toBe(0);
      expect(zone.budgetRemainingSub).toBe(0);
      expect(getEvents(world.events).some((e) => e.type === 'boss_attack_cue' && e.kind === 'mortar_impact')).toBe(true);
      expect(boom.bullets).toHaveLength(8);
      expect(boom.bullets.map((b) => b.angleAng)).toEqual(radialAngles(8, 1024));
      for (const b of boom.bullets) {
        expect(b.isBoss).toBe(true);
        expect(b.isBeam).toBe(false);
        expect(b.shape).toBe('orb');
        expect(b.sourceEnemyUid).toBe(BOSS_HULL_SOURCE_UID);
        expect(b.x).toBe(breakX);
        expect(b.y).toBe(breakY);
        expect(fxHypot(b.vx, b.vy)).toBeGreaterThanOrEqual(ENEMY_BULLET_SLOW_FX - 2);
        expect(fxHypot(b.vx, b.vy)).toBeLessThanOrEqual(ENEMY_BULLET_SLOW_FX + 2);
      }
      // One burst only: the spent ring lingers as fragments for its 12-tick window, then frees.
      for (let t = 0; t < 11; t++) {
        stepOnce(world, REG);
        expect(zone.active).toBe(true);
      }
      stepOnce(world, REG);
      expect(zone.active).toBe(false);
      expect(mortarZones(world)).toHaveLength(0);
    }
  });

  it('a boss defeat retires a pending chain burst with the fight (the arena cleanup sweeps the ring)', () => {
    const world = makeWorld(REG, REVENGE_DEFAULT.id, 5);
    settleEntry(world, REG);
    breakPart(world, REG, 'threat_vengeful');
    expect(mortarZones(world)).toHaveLength(1);
    drainHitStop(world, REG);
    for (let t = 0; t < 10; t++) stepOnce(world, REG);
    expect(mortarZones(world)[0]!.telegraphTicks).toBe(20);
    slotOf(world, 'threat_core').hpSub = 0;
    stepOnce(world, REG);
    expect(world.boss.defeated).toBe(true);
    expect(mortarZones(world)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Threat 4 — phase-exclusive attacks                                  */
/* ------------------------------------------------------------------ */

describe('D-084 Threat 4 — phase-exclusive attacks (`minThreatRank: 4`)', () => {
  const REG = registryWith([T4_GATE_BOSS], [T4_ENEMY]);

  it('boss core and part attacks gated at rank 4 never fire at Threat 0–3 and their clocks never run, while the ungated sibling keeps cycling', () => {
    for (const rank of [0, 1, 2, 3]) {
      const world = makeWorld(REG, T4_GATE_BOSS.id, rank);
      settleEntry(world, REG);
      const gate = () => slotOf(world, 'threat_gate');
      const ungatedClock = new Set<number>();
      let gatedBullets = 0;
      let ungatedBullets = 0;
      for (let t = 0; t < 240; t++) {
        for (const b of stepOnce(world, REG).bullets) {
          if (b.damageSub === T4_CORE_ATK.bulletDamageSub || b.damageSub === T4_PART_ATK.bulletDamageSub) gatedBullets += 1;
          if (b.damageSub === UNGATED_PART_ATK.bulletDamageSub) ungatedBullets += 1;
        }
        ungatedClock.add(gate().attackTimers[1] ?? -1);
      }
      expect(gatedBullets, `T${rank} gated volleys`).toBe(0);
      expect(ungatedBullets, `T${rank} ungated sibling still fires`).toBeGreaterThan(0);
      expect(world.boss.attackTimers[0], `T${rank} core gate clock parked`).toBe(T4_CORE_ATK.firstShotDelayTicks);
      expect(gate().attackTimers[0], `T${rank} part gate clock parked`).toBe(T4_PART_ATK.firstShotDelayTicks);
      expect(ungatedClock.size, `T${rank} ungated clock runs`).toBeGreaterThan(1);
    }
  });

  it('at Threat 4 and 5 both gated volleys fire exactly `firstShotDelayTicks` after entry with identical geometry', () => {
    const signatures: string[] = [];
    for (const rank of [4, 5]) {
      const world = makeWorld(REG, T4_GATE_BOSS.id, rank);
      settleEntry(world, REG);
      const entryEnd = world.tick;
      let coreFirstTick = -1;
      let partFirstTick = -1;
      let coreVolleys = 0;
      let partVolleys = 0;
      let coreGeometry: number[][] = [];
      let partGeometry: number[][] = [];
      for (let t = 0; t < 200; t++) {
        const fresh = stepOnce(world, REG).bullets;
        const core = fresh.filter((b) => b.damageSub === T4_CORE_ATK.bulletDamageSub).map((b) => b.angleAng);
        const part = fresh.filter((b) => b.damageSub === T4_PART_ATK.bulletDamageSub).map((b) => b.angleAng).sort((a, b) => a - b);
        if (core.length > 0) {
          if (coreFirstTick < 0) coreFirstTick = world.tick - entryEnd;
          coreVolleys += 1;
          coreGeometry.push(core);
        }
        if (part.length > 0) {
          if (partFirstTick < 0) partFirstTick = world.tick - entryEnd;
          partVolleys += 1;
          partGeometry.push(part);
        }
      }
      expect(coreFirstTick, `T${rank} core first volley`).toBe(T4_CORE_ATK.firstShotDelayTicks);
      expect(partFirstTick, `T${rank} part first volley`).toBe(T4_PART_ATK.firstShotDelayTicks);
      expect(coreVolleys, `T${rank} core volleys`).toBeGreaterThanOrEqual(2);
      expect(partVolleys, `T${rank} part volleys`).toBeGreaterThanOrEqual(2);
      for (const volley of coreGeometry) expect(volley, `T${rank} core fan`).toEqual(radialAngles(6, 1024));
      for (const volley of partGeometry) expect(volley, `T${rank} part curtain`).toEqual(curtainAngles(3, 128));
      signatures.push(JSON.stringify([coreGeometry[0], partGeometry[0]]));
    }
    expect(signatures[0]).toBe(signatures[1]);
  });

  it('a non-boss emitter honours the same gate: parked clock and no volley at Threat 0–3, first volley on schedule at Threat 4–5', () => {
    for (const rank of RANKS) {
      const world = makeWorld(REG, null, rank);
      const pilot = at(world.players, 0);
      const unit = spawnUnit(world, REG, T4_ENEMY.id, pilot.x, pilot.y - 30_720);
      const spawnTick = world.tick;
      let total = 0;
      let firstTick = -1;
      for (let t = 0; t < 120; t++) {
        const fresh = stepOnce(world, REG).bullets;
        total += fresh.length;
        if (fresh.length > 0 && firstTick < 0) firstTick = world.tick - spawnTick;
      }
      expect(unit.active, `T${rank} unit stays on the field`).toBe(true);
      if (rank < T4_RANK) {
        expect(total, `T${rank} volleys`).toBe(0);
        expect(unit.attackTimers[0], `T${rank} parked clock`).toBe(T4_ENEMY_ATK.firstShotDelayTicks);
        continue;
      }
      expect(firstTick, `T${rank} first volley`).toBe(T4_ENEMY_ATK.firstShotDelayTicks);
      expect(total % T4_ENEMY_ATK.bulletCount, `T${rank} whole volleys only`).toBe(0);
      expect(total, `T${rank} repeat volleys`).toBeGreaterThanOrEqual(2 * T4_ENEMY_ATK.bulletCount);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Threat 5 — telegraph tightening                                     */
/* ------------------------------------------------------------------ */

describe('D-084 Threat 5 — telegraph tightening (`threatTelegraph`)', () => {
  it('pins the 24-tick fairness floor (D-084)', () => {
    expect(MIN_TELEGRAPH_TICKS_T5).toBe(24);
  });

  it('`resolveAttackTelegraphTicks` tightens only from `fromThreatRank` (default 5), never below 24 ticks, and leaves untagged attacks alone', () => {
    const REG = registryWith();
    const half = atk({ threatTelegraph: { bps: 5_000 } });
    const early = atk({ threatTelegraph: { fromThreatRank: 3, bps: 5_000 } });
    const floored = atk({ threatTelegraph: { bps: 100 } });
    const untagged = atk();
    for (const rank of RANKS) {
      const world = makeWorld(REG, null, rank);
      expect(resolveAttackTelegraphTicks(world, half, 60), `T${rank} ×50%`).toBe(rank >= 5 ? 30 : 60);
      expect(resolveAttackTelegraphTicks(world, half, 48), `T${rank} exactly the floor`).toBe(rank >= 5 ? 24 : 48);
      expect(resolveAttackTelegraphTicks(world, early, 60), `T${rank} from rank 3`).toBe(rank >= 3 ? 30 : 60);
      expect(resolveAttackTelegraphTicks(world, floored, 600), `T${rank} clamped`).toBe(rank >= 5 ? 24 : 600);
      expect(resolveAttackTelegraphTicks(world, untagged, 60), `T${rank} untagged`).toBe(60);
    }
  });

  it('a boss beam keeps its authored telegraph through Threat 4 and tightens only at Threat 5; geometry, damage and lifetime stay authored', () => {
    const REG = registryWith([boss('boss_threat_beam', [core()], [phase(10_000, [], { coreAttacks: [T5_BEAM_ATK] })])]);
    for (const rank of [0, 4, 5]) {
      const world = makeWorld(REG, 'boss_threat_beam', rank);
      settleEntry(world, REG);
      let beam: EnemyBulletSlot | undefined;
      for (let t = 0; t < 30 && beam === undefined; t++) beam = stepOnce(world, REG).bullets.find((b) => b.isBeam);
      expect(beam, `T${rank} beam spawned`).toBeDefined();
      expect(beam!.telegraphTicks, `T${rank} telegraph`).toBe(rank >= 5 ? 30 : T5_BEAM_ATK.telegraphTicks);
      expect(beam!.sourceEnemyUid).toBe(BOSS_HULL_SOURCE_UID);
      expect(beam!.lengthFx).toBe(T5_BEAM_ATK.beamLengthFx);
      expect(beam!.radiusFx).toBe(T5_BEAM_ATK.bulletRadiusFx);
      expect(beam!.damageSub).toBe(T5_BEAM_ATK.bulletDamageSub);
      expect(beam!.maxAgeTicks).toBe(T5_BEAM_ATK.durationTicks);
    }
  });

  it('an oversized tightening clamps a boss rail beam to the 24-tick floor at Threat 5 (600 t authored, 1% scale)', () => {
    const REG = registryWith([boss('boss_threat_rail', [core()], [phase(10_000, [], { coreAttacks: [T5_RAIL_FLOOR_ATK] })])]);
    for (const rank of [4, 5]) {
      const world = makeWorld(REG, 'boss_threat_rail', rank);
      settleEntry(world, REG);
      let beam: EnemyBulletSlot | undefined;
      for (let t = 0; t < 30 && beam === undefined; t++) beam = stepOnce(world, REG).bullets.find((b) => b.isBeam);
      expect(beam, `T${rank} rail spawned`).toBeDefined();
      expect(beam!.telegraphTicks, `T${rank} rail telegraph`).toBe(rank >= 5 ? MIN_TELEGRAPH_TICKS_T5 : T5_RAIL_FLOOR_ATK.telegraphTicks);
    }
  });

  it('a boss mortar zone keeps its authored (legacy 48-t floored) telegraph below Threat 5 and tightens only at Threat 5, clamped to 24 ticks', () => {
    const REG = registryWith([
      boss('boss_threat_zone', [core()], [phase(10_000, [], { coreAttacks: [T5_ZONE_ATK] })]),
      boss('boss_threat_zone_floor', [core()], [phase(10_000, [], { coreAttacks: [T5_ZONE_FLOOR_ATK] })]),
    ]);
    const cases: readonly { readonly bossId: string; readonly expected: readonly [number, number] }[] = [
      // [below rank 5, at rank 5]: the legacy `max(48, authored)` floor, then the tightening floored at 24.
      { bossId: 'boss_threat_zone', expected: [96, 48] },
      { bossId: 'boss_threat_zone_floor', expected: [48, 24] },
    ];
    for (const { bossId, expected } of cases) {
      for (const rank of [0, 4, 5]) {
        const world = makeWorld(REG, bossId, rank);
        settleEntry(world, REG);
        let zone: HazardSlot | undefined;
        for (let t = 0; t < 30 && zone === undefined; t++) zone = stepOnce(world, REG).hazards.find((h) => h.kind === 'mortar_zone');
        expect(zone, `${bossId} T${rank} zone spawned`).toBeDefined();
        expect(zone!.telegraphTicks, `${bossId} T${rank} zone telegraph`).toBe(rank >= 5 ? expected[1] : expected[0]);
      }
    }
  });

  it('non-boss beams resolve the same Threat-5 tightening through `spawnEnemyAttack`', () => {
    const REG = registryWith([], [T4_ENEMY]);
    const attack = atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 60, threatTelegraph: { bps: 5_000 }, durationTicks: 40, beamLengthFx: 16_384, bulletSpeedFx: 0 });
    for (const rank of [4, 5]) {
      const world = makeWorld(REG, null, rank);
      const pilot = at(world.players, 0);
      const unit = spawnUnit(world, REG, T4_ENEMY.id, pilot.x, pilot.y - 30_720);
      spawnEnemyAttack(world, unit.uid, unit.x, unit.y, attack, false, REG);
      const beam = world.pools.enemyBullets.find((b) => b.active && b.isBeam);
      expect(beam, `T${rank} beam spawned`).toBeDefined();
      expect(beam!.telegraphTicks, `T${rank} telegraph`).toBe(rank >= 5 ? 30 : 60);
      expect(beam!.sourceEnemyUid).toBe(unit.uid);
    }
  });

  it('tether telegraphs tighten by `deltaTicks` from `fromThreatRank` (default 5, clamped to >= 3), floored at 24 ticks', () => {
    const REG = registryWith([
      tetherBoss('boss_threat_tether', T5_TETHER),
      tetherBoss('boss_threat_tether_floor', T5_TETHER_FLOOR),
      tetherBoss('boss_threat_tether_early', T5_TETHER_EARLY),
      tetherBoss('boss_threat_tether_rank1', T5_TETHER_RANK1),
    ]);
    // [below the gate, at / above the gate]
    const cases: readonly { readonly bossId: string; readonly from: number; readonly expected: readonly [number, number] }[] = [
      { bossId: 'boss_threat_tether', from: 5, expected: [60, 40] },
      { bossId: 'boss_threat_tether_floor', from: 5, expected: [60, 24] },
      { bossId: 'boss_threat_tether_early', from: 3, expected: [60, 40] },
      { bossId: 'boss_threat_tether_rank1', from: 3, expected: [60, 40] },
    ];
    for (const { bossId, from, expected } of cases) {
      for (const rank of RANKS) {
        const world = makeWorld(REG, bossId, rank);
        settleEntry(world, REG);
        let beam: EnemyBulletSlot | undefined;
        for (let t = 0; t < 60 && beam === undefined; t++) {
          beam = stepOnce(world, REG).bullets.find((b) => b.isBeam && b.secondarySourceEnemyUid >= 0);
        }
        expect(beam, `${bossId} T${rank} tether spawned`).toBeDefined();
        expect(beam!.telegraphTicks, `${bossId} T${rank} tether telegraph`).toBe(rank >= from ? expected[1] : expected[0]);
        expect(beam!.maxAgeTicks).toBe(T5_TETHER_BASE.durationTicks);
      }
    }
  });

  it('crosswind telegraphs tighten by `deltaTicks` from Threat 5 (the gust itself keeps its authored length)', () => {
    const REG = registryWith([windBoss('boss_threat_wind', T5_WIND), windBoss('boss_threat_wind_floor', T5_WIND_FLOOR)]);
    const cases: readonly { readonly bossId: string; readonly tightened: number }[] = [
      { bossId: 'boss_threat_wind', tightened: 40 },
      { bossId: 'boss_threat_wind_floor', tightened: MIN_TELEGRAPH_TICKS_T5 },
    ];
    for (const { bossId, tightened } of cases) {
      for (const rank of [4, 5]) {
        const world = makeWorld(REG, bossId, rank);
        settleEntry(world, REG);
        let telegraphPeak = 0;
        let activePeak = 0;
        for (let t = 0; t < 400; t++) {
          stepOnce(world, REG);
          telegraphPeak = Math.max(telegraphPeak, world.boss.windTelegraphTicks);
          activePeak = Math.max(activePeak, world.boss.windActiveTicks);
        }
        expect(telegraphPeak, `${bossId} T${rank} crosswind telegraph`).toBe(rank >= 5 ? tightened : T5_WIND_BASE.telegraphTicks);
        expect(activePeak, `${bossId} T${rank} gust length`).toBe(T5_WIND_BASE.durationTicks);
      }
    }
  });

  it('duel dash telegraphs tighten by `deltaTicks` from Threat 5, floored at 24 ticks', () => {
    const REG = registryWith([duelBoss('boss_threat_duel', T5_DUEL), duelBoss('boss_threat_duel_floor', T5_DUEL_FLOOR)]);
    const cases: readonly { readonly bossId: string; readonly tightened: number }[] = [
      { bossId: 'boss_threat_duel', tightened: 30 },
      { bossId: 'boss_threat_duel_floor', tightened: MIN_TELEGRAPH_TICKS_T5 },
    ];
    for (const { bossId, tightened } of cases) {
      for (const rank of [4, 5]) {
        const world = makeWorld(REG, bossId, rank);
        settleEntry(world, REG);
        let telegraphTicks = 0;
        let telegraphEntries = 0;
        let previous = world.boss.duelState;
        for (let t = 0; t < 400; t++) {
          stepOnce(world, REG);
          if (world.boss.duelState === BOSS_DUEL_STATE.TELEGRAPH) {
            telegraphTicks += 1;
            if (previous !== BOSS_DUEL_STATE.TELEGRAPH) telegraphEntries += 1;
          }
          previous = world.boss.duelState;
        }
        expect(telegraphEntries, `${bossId} T${rank} telegraph windows`).toBeGreaterThan(1);
        expect(telegraphTicks / telegraphEntries, `${bossId} T${rank} telegraph length`).toBe(rank >= 5 ? tightened : T5_DUEL_BASE.telegraphTicks);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Determinism & zero-regression                                       */
/* ------------------------------------------------------------------ */

describe('D-084 — determinism & zero-regression', () => {
  const REG = registryWith([KITCHEN_SINK]);
  const REG_NO_INERT_HOOKS = registryWith([KITCHEN_SINK_NO_INERT_HOOKS]);
  const SCRIPT_TICKS = 420;
  const BREAK_AT = 90;

  /** Same scripted pilot every run: fire bursts with lateral weaves, a few climbs, a break at `BREAK_AT`. */
  function scriptInput(t: number): number {
    return t % 37 < 12 ? INPUT_BIT.FIRE | (t % 2 === 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT) : t % 53 < 9 ? INPUT_BIT.UP : 0;
  }

  interface HookTrace {
    revengeBullets: number;
    gatedCoreVolleys: number;
    gatedPartVolleys: number;
    tightenedBeams: number;
    tightenedZones: number;
    authoredBeams: number;
    authoredZones: number;
    /** Council 3: Threat 5 chaining-break rings scheduled on a part break. */
    chainZones: number;
  }

  /**
   * Runs the scripted fight, breaking `threat_vengeful` on tick `BREAK_AT`, and returns which hooks fired.
   * `afterTick` sees the world right after every step (same loop index in every run, hit-stop included).
   */
  function runScript(world: WorldState, registry: ContentRegistry, afterTick?: (world: WorldState, t: number) => void): HookTrace {
    settleEntry(world, registry);
    const trace: HookTrace = { revengeBullets: 0, gatedCoreVolleys: 0, gatedPartVolleys: 0, tightenedBeams: 0, tightenedZones: 0, authoredBeams: 0, authoredZones: 0, chainZones: 0 };
    for (let t = 0; t < SCRIPT_TICKS; t++) {
      if (t === BREAK_AT) slotOf(world, 'threat_vengeful').hpSub = 0;
      const spawned = stepOnce(world, registry, scriptInput(t));
      for (const b of spawned.bullets) {
        if (b.damageSub === REVENGE_VOLLEY.bulletDamageSub) trace.revengeBullets += 1;
        if (b.damageSub === T4_CORE_ATK.bulletDamageSub) trace.gatedCoreVolleys += 1;
        if (b.damageSub === T4_PART_ATK.bulletDamageSub) trace.gatedPartVolleys += 1;
        if (b.isBeam && b.damageSub === T5_BEAM_ATK.bulletDamageSub) {
          if (b.telegraphTicks === 30) trace.tightenedBeams += 1;
          if (b.telegraphTicks === T5_BEAM_ATK.telegraphTicks) trace.authoredBeams += 1;
        }
      }
      for (const h of spawned.hazards) {
        if (h.kind !== 'mortar_zone') continue;
        if (h.telegraphTicks === 48) trace.tightenedZones += 1;
        if (h.telegraphTicks === T5_ZONE_ATK.zoneTelegraphTicks) trace.authoredZones += 1;
        if (h.telegraphTicks === 30) trace.chainZones += 1;
      }
      afterTick?.(world, t);
    }
    return trace;
  }

  /** Per-tick hashes of a full scripted run (the baseline a second run must reproduce). */
  function hashTrace(world: WorldState, registry: ContentRegistry): number[] {
    const hashes: number[] = [];
    runScript(world, registry, (w) => hashes.push(computeStateHash(w)));
    return hashes;
  }

  it('two Threat 5 runs of the fully hooked fight hash identically every tick, and every hook is observed', () => {
    const baseline = hashTrace(makeWorld(REG, KITCHEN_SINK.id, 5), REG);
    const repeat = makeWorld(REG, KITCHEN_SINK.id, 5);
    const trace = runScript(repeat, REG, (world, t) => expect(computeStateHash(world), `t=${t}`).toBe(baseline[t]));
    expect(baseline).toHaveLength(SCRIPT_TICKS);
    expect(trace.revengeBullets).toBe(8);
    expect(trace.gatedCoreVolleys).toBeGreaterThanOrEqual(6);
    expect(trace.gatedPartVolleys).toBeGreaterThanOrEqual(3);
    expect(trace.tightenedBeams).toBe(1);
    expect(trace.tightenedZones).toBe(1);
    expect(trace.authoredBeams).toBe(0);
    expect(trace.authoredZones).toBe(0);
    // Council 3: the Threat 5 break also chained exactly one telegraphed secondary burst.
    expect(trace.chainZones).toBe(1);
  });

  it('at Threat 0 no Threat 3–5 hook fires: no revenge, gated clocks parked, authored telegraphs', () => {
    const world = makeWorld(REG, KITCHEN_SINK.id, 0);
    const trace = runScript(world, REG);
    expect(trace.revengeBullets).toBe(0);
    expect(trace.gatedCoreVolleys).toBe(0);
    expect(trace.gatedPartVolleys).toBe(0);
    expect(trace.tightenedBeams).toBe(0);
    expect(trace.tightenedZones).toBe(0);
    expect(trace.authoredBeams).toBe(1);
    expect(trace.authoredZones).toBe(1);
    expect(trace.chainZones).toBe(0);
    expect(world.boss.destroyedHardpoints, 'the part still broke').toBe(1);
    expect(world.boss.attackTimers[0], 'core gate clock parked').toBe(T4_CORE_ATK.firstShotDelayTicks);
    expect(at(slotOf(world, 'threat_gate').attackTimers, 0), 'part gate clock parked').toBe(T4_PART_ATK.firstShotDelayTicks);
  });

  it('at Threat 0 the T3 revenge and T5 tightening hooks are inert: the fight is bit-identical to the same boss without them', () => {
    // (`minThreatRank` is a suppressor, not an inert field, so both fixtures keep the T4 gate; its zero-regression
    // is the parked clock proven above.)
    const control = makeWorld(REG_NO_INERT_HOOKS, KITCHEN_SINK_NO_INERT_HOOKS.id, 0);
    const hooked = makeWorld(REG, KITCHEN_SINK.id, 0);
    // The two registries differ only in the inert hook fields; align the recorded content hash so the
    // state hash compares the simulation itself.
    control.contentHash = hooked.contentHash;
    const baseline = hashTrace(control, REG_NO_INERT_HOOKS);
    runScript(hooked, REG, (world, t) => expect(computeStateHash(world), `t=${t}`).toBe(baseline[t]));
  });
});
