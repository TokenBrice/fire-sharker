/**
 * Core V2 Wave 0 — Boss Rig v2 (D-080): unit & anti-slop coverage for the six rig primitives.
 *   (a) multi-body + declarative pose (mount / joint / arc_limb / orbit / track_path / path / duel_ai),
 *   (b) `chain_follow` 256 × 2 px trail ring with recompaction,
 *   (c) `forms[]` sequential HP pools with hull swap,
 *   (d) `bossPresence` + per-part `layerOverride`,
 *   (e) `blocksShots` / `solid_wall` / `guard` (Rail Cannon pierces),
 *   (f) `tethers[]`, friendly-fire beams, `grab_ordnance` (3× mine feed), `escaped`, `partRegrowth`,
 * plus replay determinism of a rig fight. Every fixture lives in a test-only registry; the shipped
 * S1–S10 bosses stay byte-identical.
 */
import { describe, expect, it } from 'vitest';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { CONTENT_REGISTRY } from '@content/registry';
import { trophyBoonForBoss } from '@content/trophyBoons';
import type {
  BossDef,
  BossId,
  BossPartDef,
  BossPartId,
  BossPhaseDef,
  BossTetherAttackDef,
  ContentRegistry,
  EnemyAttackDef,
  EnemyId,
  SectorDef,
  WeaponId,
} from '@content/types';
import { BGM_BOSS_SECTOR } from '@content/types';
import {
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_HULL_SOURCE_UID,
  BOSS_PATH_MAX_STEP_FX,
  BOSS_RESERVED_SLOTS,
  BOSS_TRAIL_SAMPLES,
  BOSS_TRAIL_SAMPLE_FX,
  BPS_ONE,
  COOP_BOSS_HP_SCALE_BPS,
  FX_SCALE,
  GRAB_ORDNANCE_SHOT_MULT,
  INPUT_BIT,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SOLID_WALL_CORRIDOR_FX,
  SYS_FLAG,
  TICK_NEVER,
} from '@sim/constants';
import { clampInt, divTrunc, fxAimVelocity, fxCos, fxHypot, fxMul, fxSin, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { allocEnemyBullet, allocPlayerShot, enemyIntangible, enemyOnAirLayer, type EnemySlot, type PlayerShotSlot } from '@sim/state/pools';
import { BOSS_DUEL_STATE, cloneWorldState, computeStateHash, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossPartSurfacing, rescaleCoopBossForSoloSurvivor, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import { getLiveOverhaulContext, stepBombsAndDeathbombs, stepCollisionsShatterAndBeacons, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { spawnSolidWall, WALL_SPAWN_TELEGRAPH_TICKS } from '@sim/systems/stageMechanics';
import { WEAPON_BEHAVIORS, getOverhaulContext } from '@sim/systems/weapons/index';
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
const PATROL_MOTION = { kind: 'patrol_sine', amplitudeFx: 20_480, periodTicks: 360 } as const;
/** Cruises 20 px left of centre, then 112 px right and parks there forever. */
const CRUISE_THEN_PARK_MOTION = {
  kind: 'waypoints',
  speedFx: 384,
  points: [
    { xFx: 20_480, yFx: 23_040, dwellTicks: 1 },
    { xFx: 49_152, yFx: 23_040, dwellTicks: 1_000_000 },
  ],
} as const;

const pid = (id: string): BossPartId => id as BossPartId;

function part(id: string, extra: Partial<BossPartDef> = {}): BossPartDef {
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

function core(id = 'rig_core', extra: Partial<BossPartDef> = {}): BossPartDef {
  return part(id, { role: 'core', maxHpSub: 500_000, hitboxRadiusFx: 5_120, scoreReward: 100, capacitorValue: 60_000, ...extra });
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
    phases,
    pointBlankHazard: null,
    scoreReward: 100,
    timeoutScoreReward: 50,
    fullDismantleBonusScore: 10,
    phaseAddScoreCap: 0,
    ...extra,
  };
}

/** (a) Articulated arm, two breathing orbiters and (d) a breaching diver with an air-layer override.
 *  The diver is declared first among the hardpoints so a Smart Bomb's budget would reach it before any other. */
const RIG_POSE_IDS = ['rig_arm_base', 'rig_arm_mid', 'rig_arm_tip', 'rig_orbit_a', 'rig_orbit_b', 'rig_diver'];
const RIG_POSE = boss(
  'boss_rig_pose',
  [
    core(),
    part('rig_diver', {
      pose: { kind: 'mount', offsetXFx: -34_560, offsetYFx: 38_400 },
      presence: { surfaceTicks: 60, warningTicks: 20, submergedTicks: 90 },
      layerOverride: 'air',
    }),
    part('rig_arm_base', { pose: { kind: 'mount', offsetXFx: -8_192, offsetYFx: 2_048 } }),
    part('rig_arm_mid', { pose: { kind: 'joint', parentId: pid('rig_arm_base'), offsetXFx: 4_096, offsetYFx: 0, angle1024: 64 } }),
    part('rig_arm_tip', {
      pose: { kind: 'arc_limb', parentId: pid('rig_arm_mid'), offsetXFx: 4_096, offsetYFx: 0, bulgeAng: 96, bulgePeriodTicks: 60, bulgePhaseStepAng: 85 },
    }),
    part('rig_orbit_a', {
      pose: { kind: 'orbit', offsetXFx: 0, offsetYFx: 0, rxFx: 10_240, ryFx: 6_144, startAng: 0, periodTicks: 120, dir: 1, radiusAmpFx: 2_048, radiusPeriodTicks: 240 },
    }),
    part('rig_orbit_b', { pose: { kind: 'orbit', offsetXFx: 0, offsetYFx: 0, rxFx: 10_240, ryFx: 6_144, startAng: 512, periodTicks: 120, dir: -1 } }),
  ],
  [phase(10_000, RIG_POSE_IDS)],
  { motion: PATROL_MOTION },
);

/** (a) Two independent bodies (hunt / orbit) that detach on Phase 2; `rig_pod` rides body 1. */
const RIG_BODIES = boss(
  'boss_rig_bodies',
  [core(), part('rig_pod', { bodyIndex: 1, offsetXFx: 0, offsetYFx: 4_096 })],
  [phase(10_000), phase(5_000, [], { bodyDetach: [1, 2] })],
  {
    motion: PATROL_MOTION,
    bodies: [
      { offsetXFx: 8_192, offsetYFx: 0, turnRateAng: 16, speedFx: 512, mode: 'hunt' },
      { offsetXFx: -8_192, offsetYFx: 0, turnRateAng: 16, speedFx: 384, mode: 'orbit_root', orbitRxFx: 20_480, orbitRyFx: 8_192, orbitPeriodTicks: 240, orbitStartAng: 0 },
    ],
  },
);

/** (a) `path` charger (6 px per tick keyframes) and a `track_path` rail car behind a coupler.
 *  Keyframes: hold for one tick, dive 20 px/t for 20 ticks (demands 6 px/t), then demand 12 px/t for 10 ticks. */
const PATH_A_Y = 23_040;
const PATH_B_Y = PATH_A_Y + 20 * BOSS_PATH_MAX_STEP_FX;
const PATH_C_Y = PATH_B_Y + 10 * 3_072;
const RIG_PATH = boss(
  'boss_rig_path',
  [
    core(),
    part('rig_charger', {
      pose: {
        kind: 'path',
        offsetXFx: 0,
        offsetYFx: 0,
        keyframes: [
          { atTick: 0, xFx: 34_560, yFx: PATH_A_Y },
          { atTick: 1, xFx: 34_560, yFx: PATH_A_Y },
          { atTick: 21, xFx: 34_560, yFx: PATH_B_Y },
          { atTick: 31, xFx: 34_560, yFx: PATH_C_Y },
        ],
      },
    }),
    part('rig_coupler'),
    part('rig_car', {
      pose: {
        kind: 'track_path',
        offsetXFx: 0,
        offsetYFx: 0,
        parentId: pid('rig_coupler'),
        points: [
          { xFx: -20_480, yFx: 0 },
          { xFx: 20_480, yFx: 0 },
        ],
        speedFx: 512,
        trackOffsetFx: 0,
        runawaySpeedFx: 1_024,
      },
    }),
  ],
  [phase(10_000, ['rig_charger', 'rig_coupler', 'rig_car'])],
);

/** (b) Six `chain_follow` basalt links, 8 px apart, dragged behind a root that cruises and then parks. */
const RIG_CHAIN = boss(
  'boss_rig_chain',
  [
    core(),
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      part(`rig_link_${i}`, { pose: { kind: 'chain_follow', offsetXFx: 0, offsetYFx: 0, chainIndex: i, segmentLenFx: 2_048 } }),
    ),
  ],
  [phase(10_000, [0, 1, 2, 3, 4, 5].map((i) => `rig_link_${i}`))],
  { motion: CRUISE_THEN_PARK_MOTION },
);

/** (c) Two sequential forms with a hull swap. */
const RIG_FORMS = boss(
  'boss_rig_forms',
  [
    core('rig_core_a', { maxHpSub: 200_000 }),
    part('rig_turret_a', { offsetXFx: -10_240 }),
    core('rig_core_b', { maxHpSub: 300_000 }),
    part('rig_turret_b', { offsetXFx: 10_240 }),
    part('rig_turret_b2', { offsetXFx: 0, offsetYFx: 6_144 }),
  ],
  [phase(10_000, ['rig_turret_a']), phase(5_000, ['rig_turret_b', 'rig_turret_b2'])],
  {
    forms: [
      { phaseCount: 1, partIds: [pid('rig_core_a'), pid('rig_turret_a')] },
      { phaseCount: 1, partIds: [pid('rig_core_b'), pid('rig_turret_b'), pid('rig_turret_b2')] },
    ],
  },
);

/** (e) A thin shot-blocking plow below the core, stacked along the pilot's upward shot lane. */
const PLOW_HP = 2_000;
const RIG_GUARD = boss(
  'boss_rig_guard',
  [core(undefined, { offsetYFx: -4_096 }), part('rig_plow', { offsetYFx: 6_144, maxHpSub: PLOW_HP, blocksShots: true })],
  [phase(10_000, ['rig_plow'])],
);

const RIG_GUARD_ARCS = boss(
  'boss_rig_guard_arcs',
  [
    core(undefined, { offsetYFx: -6_144 }),
    part('rig_aegis', { pose: { kind: 'mount', offsetXFx: 0, offsetYFx: 5_120, angle1024: 256 }, guard: { kind: 'absorb', halfAngleAng: 128 } }),
  ],
  [phase(10_000, ['rig_aegis'])],
);

const RIG_REFLECT = boss(
  'boss_rig_reflect',
  [
    core(undefined, { offsetYFx: -6_144 }),
    part('rig_mirror', {
      pose: { kind: 'mount', offsetXFx: 0, offsetYFx: 5_120, angle1024: 256 },
      blocksShots: true,
      guard: { kind: 'reflect', halfAngleAng: 128, cooldownTicks: 60, counterAttack: atk({ bulletSpeedFx: 512, bulletRadiusFx: 256 }) },
    }),
  ],
  [phase(10_000, ['rig_mirror'])],
);

/** (f) Two tether edges, a mine-grappling claw and a regrowing mirror behind its pump. */
const TETHER_A: BossTetherAttackDef = { partAId: pid('rig_tether_l'), partBId: pid('rig_tether_r'), cooldownTicks: 60, damageSub: 150, widthFx: 512, telegraphTicks: 30, durationTicks: 45 };
const TETHER_B: BossTetherAttackDef = { partAId: pid('rig_tether_l'), partBId: pid('rig_core'), cooldownTicks: 45, damageSub: 150, widthFx: 512, telegraphTicks: 30, durationTicks: 45 };
const RIG_TETHERS = boss(
  'boss_rig_tethers',
  [core(), part('rig_tether_l', { offsetXFx: -8_192 }), part('rig_tether_r', { offsetXFx: 8_192 })],
  [phase(10_000, ['rig_tether_l', 'rig_tether_r'], { tetherAttack: TETHER_A, tethers: [TETHER_B] })],
);

const RIG_GRAB = boss(
  'boss_rig_grab',
  [
    core(undefined, { offsetYFx: -6_144 }),
    part('rig_claw', {
      offsetYFx: 5_120,
      grabOrdnance: { attack: atk({ ordnanceKind: 'mine', bulletRadiusFx: 1_024 }), damageSub: 5_000, holdTicks: 120, cooldownTicks: 30 },
    }),
  ],
  [phase(10_000, ['rig_claw'])],
  { motion: PATROL_MOTION },
);

const RIG_REGROW = boss(
  'boss_rig_regrow',
  [
    core(undefined, { offsetYFx: -6_144 }),
    part('rig_pump', { offsetXFx: -10_240 }),
    part('rig_regen', { offsetXFx: 10_240, regrow: { parentPartId: pid('rig_pump'), delayTicks: 60, hpBps: 5_000 }, blocksShots: true }),
  ],
  [phase(10_000, ['rig_pump', 'rig_regen'])],
);

/** (a) `duel_ai` rival. */
const MIRROR_SHOTS: Readonly<Partial<Record<WeaponId, EnemyAttackDef>>> = {
  wpn_spread: atk({ bulletCount: 5, spreadAng: 128 }),
  wpn_flame: atk({ bulletCount: 2, spreadAng: 64 }),
  wpn_beam: atk({ bulletCount: 1, bulletShape: 'needle' }),
  wpn_seeker: atk({ bulletCount: 4, spreadAng: 256 }),
  wpn_flamer: atk({ bulletCount: 3, spreadAng: 96 }),
};
const RIG_DUEL_D = {
  strafeSpeedFx: 512,
  lagTicks: 30,
  hoverYFx: 23_040,
  strafeTicks: 40,
  telegraphTicks: 20,
  dashSpeedFx: 1_024,
  dashTicks: 12,
  feintEvery: 2,
  feintAngleAng: 128,
  punishTicks: 20,
  punishDamageMult: 2,
  crescent: atk({ pattern: 'beam', isBeam: true, bindToSource: true, durationTicks: 30, telegraphTicks: 8, beamLengthFx: 24_576, bulletRadiusFx: 512 }),
  mirrorShots: MIRROR_SHOTS,
} as const;
const RIG_DUEL = boss(
  'boss_rig_duel',
  [core(undefined, { maxHpSub: 4_000_000 })],
  [phase(10_000, [], { duel: RIG_DUEL_D })],
  { motion: PATROL_MOTION },
);

/** (a) Council 2: a duel rival whose core mounts a Threat-4 crescent echo volley under a T5-tightened dash telegraph. */
const DUEL_ECHO_VOLLEY: EnemyAttackDef = atk({
  pattern: 'beam', isBeam: true, bindToSource: false, durationTicks: 60, telegraphTicks: 6, beamLengthFx: 20_480, beamAngVelAng: -2,
  bulletCount: 2, spreadAng: 341, cooldownTicks: 272, firstShotDelayTicks: 236, minThreatRank: 4,
});
const RIG_DUEL_ECHO = boss(
  'boss_rig_duel_echo',
  [core(undefined, { maxHpSub: 4_000_000, attacks: [DUEL_ECHO_VOLLEY] })],
  [phase(10_000, [], { duel: { ...RIG_DUEL_D, telegraphTicks: 30, threatTelegraph: { deltaTicks: 12 } } })],
  { motion: PATROL_MOTION },
);

function registryWith(bosses: readonly BossDef[]): ContentRegistry {
  const table: Record<string, BossDef> = { ...CONTENT_REGISTRY.bosses };
  for (const def of bosses) table[def.id] = def;
  return createTestRegistry({
    bosses: table as unknown as ContentRegistry['bosses'],
    sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
  });
}

interface WorldOpts {
  readonly weapon?: WeaponId;
  readonly threatRank?: number;
}

function makeWorld(registry: ContentRegistry, bossId: string, opts: WorldOpts = {}): WorldState {
  const weapon = opts.weapon ?? 'wpn_spread';
  const init = createV07WorldInit({
    seed: 1,
    sectorId: 'sec_1_emerald_foothills',
    registry,
    weapons: [weapon, null],
    threatRank: opts.threatRank,
  });
  const world = createWorldFromV07Init(init, registry);
  spawnBoss(world, bossId as BossId, registry);
  return world;
}

function tick(world: WorldState, registry: ContentRegistry, ticks: number, input = 0): void {
  for (let i = 0; i < ticks; i++) stepWorld(world, input, 0, registry);
}

/** Runs the boss entry (120 ticks) out so the rig tests start from the hover line. */
function settleEntry(world: WorldState, registry: ContentRegistry): void {
  while (world.boss.entryRemainingTicks > 0) tick(world, registry, 1);
}

/** A hardpoint break freezes the world for a few hit-stop ticks; run them out before counting rig ticks. */
function drainHitStop(world: WorldState, registry: ContentRegistry): void {
  while (world.hitStopTicks > 0) tick(world, registry, 1);
}

/** `boss.elapsedTicks` advances after the pose solve, so the latest solve used `elapsedTicks - 1`. */
function tickToSolveElapsed(world: WorldState, registry: ContentRegistry, solveElapsed: number): void {
  while (world.boss.elapsedTicks !== solveElapsed + 1) tick(world, registry, 1);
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

function p1(world: WorldState): WorldState['players'][0] {
  return at(world.players, 0);
}

interface ShotOpts {
  readonly pierce?: number;
  readonly bossPartPierce?: number;
  readonly coreArmorBypass?: boolean;
  readonly radiusFx?: number;
  readonly maxAgeTicks?: number;
}

function spawnShot(world: WorldState, x: number, y: number, vx: number, vy: number, damageSub: number, opts: ShotOpts = {}): PlayerShotSlot {
  const index = allocPlayerShot(world);
  expect(index).not.toBe(-1);
  const s = at(world.pools.playerShots, index);
  s.pilot = 0;
  s.weaponId = p1(world).weaponId;
  s.x = x;
  s.y = y;
  s.prevX = x;
  s.prevY = y;
  s.originX = x;
  s.originY = y;
  s.vx = vx;
  s.vy = vy;
  s.radiusFx = opts.radiusFx ?? 256;
  s.damageSub = damageSub;
  s.pierceRemaining = opts.pierce ?? 1;
  s.maxAgeTicks = opts.maxAgeTicks ?? 2;
  s.rangeFx = 65_536;
  s.spawnedTick = world.tick;
  s.bossPartPierce = opts.bossPartPierce ?? 0;
  s.coreArmorBypass = opts.coreArmorBypass ?? false;
  return s;
}

function spawnBeam(world: WorldState, x: number, y: number, angleAng: number, lengthFx: number, damageSub: number, sourceUid: number, friendlyFire: boolean): number {
  const index = allocEnemyBullet(world);
  expect(index).not.toBe(-1);
  const b = at(world.pools.enemyBullets, index);
  b.x = x;
  b.y = y;
  b.spawnXFx = x;
  b.spawnYFx = y;
  b.angleAng = angleAng;
  b.lengthFx = lengthFx;
  b.radiusFx = 384;
  b.damageSub = damageSub;
  b.shape = 'needle';
  b.grazeEligible = true;
  b.ordnanceKind = 'none';
  b.sourceEnemyUid = sourceUid;
  b.secondarySourceEnemyUid = -1;
  b.isBoss = true;
  b.isBeam = true;
  b.logicalBeamId = b.uid;
  b.telegraphTicks = 0;
  b.maxAgeTicks = 600;
  b.ageTicks = 1;
  b.friendlyFire = friendlyFire;
  return b.uid;
}

function liveBeamsBetween(world: WorldState, uidA: number, uidB: number): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) {
    if (!b.active || !b.isBeam) continue;
    const pair = [b.sourceEnemyUid, b.secondarySourceEnemyUid];
    if (pair.includes(uidA) && pair.includes(uidB)) count += 1;
  }
  return count;
}

/* ------------------------------------------------------------------ */
/* (a) Multi-body & declarative pose                                   */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (a) multi-body & declarative pose', () => {
  it('mount / joint / arc_limb solve parent-first: every link keeps its authored offset and accumulates the parent facing', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    for (let sample = 0; sample < 30; sample++) {
      const root = world.boss;
      const base = slotOf(world, 'rig_arm_base');
      const mid = slotOf(world, 'rig_arm_mid');
      const tip = slotOf(world, 'rig_arm_tip');
      // mount: the static offset from the root body (facing 0).
      expect(base.x).toBe(root.x - 8_192);
      expect(base.y).toBe(root.y + 2_048);
      expect(base.poseAngle1024).toBe(0);
      // joint: its offset rides the parent frame (the base faces 0), and it accumulates its own 64-unit bend
      // (22.5°) into the facing its children inherit.
      expect(mid.x).toBe(base.x + 4_096);
      expect(mid.y).toBe(base.y);
      expect(mid.poseAngle1024).toBe(64);
      // arc_limb: the same 16 px link, laid down the mid's facing, with its own bulge swing on top.
      expect(tip.x).toBe(mid.x + fxMul(4_096, fxCos(64)));
      expect(tip.y).toBe(mid.y + fxMul(4_096, fxSin(64)));
      const deviation = ((tip.poseAngle1024 - 64 + 512) & 1023) - 512;
      expect(deviation).toBeGreaterThanOrEqual(-96);
      expect(deviation).toBeLessThanOrEqual(96);
      tick(world, REG, 7);
    }
  });

  it('arc_limb bulge is a travelling integer sine: the tip sweeps its full ± bulge amplitude over one period', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    let min = 512;
    let max = -512;
    for (let t = 0; t < 120; t++) {
      const deviation = ((slotOf(world, 'rig_arm_tip').poseAngle1024 - 64 + 512) & 1023) - 512;
      min = Math.min(min, deviation);
      max = Math.max(max, deviation);
      tick(world, REG, 1);
    }
    // Peak-to-peak swing is exactly 2 × 96 (± LUT rounding).
    expect(max).toBeGreaterThanOrEqual(94);
    expect(min).toBeLessThanOrEqual(-94);
    expect(max - min).toBeGreaterThanOrEqual(188);
    expect(max - min).toBeLessThanOrEqual(192);
  });

  it('a broken link becomes a virtual parent that keeps solving its own pose: its children follow the live chain, never the death pose', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    const rootBefore = world.boss.x;
    tick(world, REG, 5);
    expect(world.boss.x).not.toBe(rootBefore);
    // The live chain tracks the moving root.
    const tipBefore = slotOf(world, 'rig_arm_tip').x;
    tick(world, REG, 5);
    expect(slotOf(world, 'rig_arm_tip').x).not.toBe(tipBefore);
    // Break the middle link: its parent (the base) still lives and still patrols with the root.
    slotOf(world, 'rig_arm_mid').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'rig_arm_mid')).toBe(false);
    drainHitStop(world, REG);
    expect(hasSlot(world, 'rig_arm_tip')).toBe(true);
    const midIndex = RIG_POSE.parts.findIndex((p) => p.id === pid('rig_arm_mid'));
    const base = () => slotOf(world, 'rig_arm_base');
    const rootAtBreak = world.boss.x;
    for (let t = 0; t < 40; t++) {
      tick(world, REG, 1);
      // Virtual mid = the live base + its 16 px joint offset along the base facing, keeping its 64-unit bend.
      const midX = base().x + 4_096;
      const midY = base().y;
      expect(at(world.boss.poseXFx, midIndex)).toBe(midX);
      expect(at(world.boss.poseYFx, midIndex)).toBe(midY);
      expect(at(world.boss.poseAngle1024, midIndex)).toBe(64);
      // The orphaned tip reads that live anchor: exactly the hinge geometry it had before the break.
      const tip = slotOf(world, 'rig_arm_tip');
      expect(tip.x).toBe(midX + fxMul(4_096, fxCos(64)));
      expect(tip.y).toBe(midY + fxMul(4_096, fxSin(64)));
    }
    // Root still patrols, base still follows it, and the tip travelled with them instead of freezing.
    expect(world.boss.x).not.toBe(rootAtBreak);
    expect(base().x).toBe(world.boss.x - 8_192);
    expect(hasSlot(world, 'rig_arm_mid')).toBe(false);
  });

  it('a dead grandparent keeps the whole articulated chain live: base → mid → tip all keep tracking the root', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    tick(world, REG, 10);
    slotOf(world, 'rig_arm_base').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'rig_arm_base')).toBe(false);
    drainHitStop(world, REG);
    expect(hasSlot(world, 'rig_arm_mid')).toBe(true);
    expect(hasSlot(world, 'rig_arm_tip')).toBe(true);
    const rootAtBreak = world.boss.x;
    for (let t = 0; t < 30; t++) {
      tick(world, REG, 1);
      const mid = slotOf(world, 'rig_arm_mid');
      const tip = slotOf(world, 'rig_arm_tip');
      // Virtual base = the root mount; the live mid hangs off it; the tip off the mid.
      expect(mid.x).toBe(world.boss.x - 8_192 + 4_096);
      expect(mid.y).toBe(world.boss.y + 2_048);
      expect(mid.poseAngle1024).toBe(64);
      expect(tip.x).toBe(mid.x + fxMul(4_096, fxCos(64)));
      expect(tip.y).toBe(mid.y + fxMul(4_096, fxSin(64)));
    }
    expect(world.boss.x).not.toBe(rootAtBreak);
  });

  it('orbit: ellipse radii, direction and breathing radius come from fxSin / fxCos on the encounter clock', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    const a = () => slotOf(world, 'rig_orbit_a');
    const b = () => slotOf(world, 'rig_orbit_b');
    // Solve tick 120 (one full lap): the forward orbiter sits on +X at rx, the counter-rotating twin on −X.
    tickToSolveElapsed(world, REG, 120);
    expect(a().x - world.boss.x).toBe(10_240);
    expect(a().y - world.boss.y).toBe(0);
    expect(b().x - world.boss.x).toBe(-10_240);
    expect(b().y - world.boss.y).toBe(0);
    // A quarter period on: +Y at ry for the forward orbiter (the radius sine still reads zero at +X).
    tickToSolveElapsed(world, REG, 150);
    expect(a().x - world.boss.x).toBe(0);
    expect(a().y - world.boss.y).toBe(6_144);
    // Solve tick 180 (−X): the radius sine is at its trough, rx − 2_048.
    tickToSolveElapsed(world, REG, 180);
    expect(a().x - world.boss.x).toBe(-(10_240 - 2_048));
    expect(a().y - world.boss.y).toBe(0);
    // Solve tick 300 (−X again, one radius period later): the sine peaks, rx + 2_048.
    tickToSolveElapsed(world, REG, 300);
    expect(a().x - world.boss.x).toBe(-(10_240 + 2_048));
    expect(a().y - world.boss.y).toBe(0);
    // The twin counter-rotates: at solve tick 390 it is on +Y (the forward orbiter is back on +X there).
    tickToSolveElapsed(world, REG, 390);
    expect(b().x - world.boss.x).toBe(0);
    expect(b().y - world.boss.y).toBe(6_144);
  });

  it('bodies ride the root while attached, then detach with a slew-limited turn (<= turnRate per tick, <= speed per tick)', () => {
    const REG = registryWith([RIG_BODIES]);
    const world = makeWorld(REG, 'boss_rig_bodies');
    settleEntry(world, REG);
    expect(world.boss.formCount).toBe(1);
    expect(world.boss.bodyXFx).toHaveLength(3);
    expect(world.boss.bodyDetachedMask).toBe(0);
    for (let i = 0; i < 10; i++) {
      expect(at(world.boss.bodyXFx, 1)).toBe(world.boss.x + 8_192);
      expect(at(world.boss.bodyYFx, 1)).toBe(world.boss.y);
      // The pod is mounted on body 1 and follows it exactly.
      const pod = slotOf(world, 'rig_pod');
      expect(pod.x).toBe(at(world.boss.bodyXFx, 1));
      expect(pod.y).toBe(at(world.boss.bodyYFx, 1) + 4_096);
      tick(world, REG, 1);
    }
    // Phase 2 detaches both bodies.
    const coreSlot = slotOf(world, 'rig_core');
    coreSlot.hpSub = scaleBps(coreSlot.maxHpSub, 4_000);
    tick(world, REG, 1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(world.boss.bodyDetachedMask).toBe(0b110);
    const pilot = p1(world);
    let lastDist = fxHypot(at(world.boss.bodyXFx, 1) - pilot.x, at(world.boss.bodyYFx, 1) - pilot.y);
    for (let i = 0; i < 90; i++) {
      const x0 = at(world.boss.bodyXFx, 1);
      const y0 = at(world.boss.bodyYFx, 1);
      const ang0 = at(world.boss.bodyAng1024, 1);
      const orbitX0 = at(world.boss.bodyXFx, 2);
      const orbitY0 = at(world.boss.bodyYFx, 2);
      tick(world, REG, 1);
      const x1 = at(world.boss.bodyXFx, 1);
      const y1 = at(world.boss.bodyYFx, 1);
      // Slew-limited turn and a capped cruise step.
      const turn = ((at(world.boss.bodyAng1024, 1) - ang0 + 512) & 1023) - 512;
      expect(turn).toBeGreaterThanOrEqual(-16);
      expect(turn).toBeLessThanOrEqual(16);
      expect(fxHypot(x1 - x0, y1 - y0)).toBeLessThanOrEqual(512 + 2); // Q8 sine-table rounding
      expect(x1).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(PLAYFIELD_W_FX);
      // Body 2 leaves its dock for the orbit at a capped slew (the orbit itself is proven in the orbit_root test).
      expect(fxHypot(at(world.boss.bodyXFx, 2) - orbitX0, at(world.boss.bodyYFx, 2) - orbitY0)).toBeLessThanOrEqual(512 + 2);
      expect(at(world.boss.bodyXFx, 2) !== orbitX0 || at(world.boss.bodyYFx, 2) !== orbitY0).toBe(true);
      lastDist = fxHypot(x1 - pilot.x, y1 - pilot.y);
    }
    // The hunting body closed in on the pilot.
    expect(lastDist).toBeLessThan(60_000);
  });

  it('orbit_root detach is continuous: the body slews off its dock toward the phase-relative orbit point at <= max(speedFx, 512) fx/t, then rides the ellipse', () => {
    const REG = registryWith([RIG_BODIES]);
    const world = makeWorld(REG, 'boss_rig_bodies');
    settleEntry(world, REG);
    // Body 2 docks 32 px left of the root; its orbit opens at angle 0 (80 px right of the root). The old
    // elapsed-clock solve snapped the body straight onto the ellipse on the first detached tick (a teleport).
    expect(at(world.boss.bodyXFx, 2) - world.boss.x).toBe(-8_192);
    const coreSlot = slotOf(world, 'rig_core');
    coreSlot.hpSub = scaleBps(coreSlot.maxHpSub, 4_000);
    tick(world, REG, 1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(world.boss.bodyDetachedMask).toBe(0b110);
    const slewCap = Math.max(384, 512);
    let prevX = at(world.boss.bodyXFx, 2);
    let prevY = at(world.boss.bodyYFx, 2);
    let maxDelta = 0;
    let caughtUpTick = -1;
    for (let t = 1; t <= 360; t++) {
      tick(world, REG, 1);
      const x = at(world.boss.bodyXFx, 2);
      const y = at(world.boss.bodyYFx, 2);
      const delta = fxHypot(x - prevX, y - prevY);
      expect(delta, `t${t} single-tick body delta`).toBeLessThanOrEqual(slewCap + 2);
      maxDelta = Math.max(maxDelta, delta);
      // The orbit target solved this tick: phase-relative angle on the 80 x 32 px ellipse.
      const a = divTrunc(world.boss.phaseTicks * 1024, 240) & 1023;
      const targetX = at(world.boss.bodyXFx, 0) + fxMul(fxCos(a), 20_480);
      const targetY = at(world.boss.bodyYFx, 0) + fxMul(fxSin(a), 8_192);
      const lag = fxHypot(targetX - x, targetY - y);
      if (caughtUpTick < 0 && lag <= slewCap) caughtUpTick = t;
      prevX = x;
      prevY = y;
    }
    // It really slewed (outrunning the root's own 1.5 px/t ride) and reached the orbit within its first period.
    expect(maxDelta).toBeGreaterThan(384);
    expect(maxDelta).toBeLessThanOrEqual(slewCap + 2);
    expect(caughtUpTick).toBeGreaterThan(0);
    expect(caughtUpTick).toBeLessThanOrEqual(240);
    // Riding the ellipse one period later: within one slew step of the orbit anchor and inside the radial band.
    const a = divTrunc(world.boss.phaseTicks * 1024, 240) & 1023;
    const targetX = at(world.boss.bodyXFx, 0) + fxMul(fxCos(a), 20_480);
    const targetY = at(world.boss.bodyYFx, 0) + fxMul(fxSin(a), 8_192);
    expect(fxHypot(targetX - prevX, targetY - prevY)).toBeLessThanOrEqual(slewCap);
    const radial = fxHypot(prevX - at(world.boss.bodyXFx, 0), prevY - at(world.boss.bodyYFx, 0));
    expect(radial).toBeGreaterThanOrEqual(8_192 - 64);
    expect(radial).toBeLessThanOrEqual(20_480 + 64);
    // Facing = direction of travel around the orbit, slewing in from the docked facing at turnRate per tick.
    const facing = at(world.boss.bodyAng1024, 2);
    const tangent = (a + 256) & 1023;
    expect(Math.abs(((facing - tangent + 512) & 1023) - 512)).toBeLessThanOrEqual(16);
  });

  it('path: phase-relative keyframes travel at the authored 6 px per tick (the 1.5 px slew cap no longer applies) and clamp there', () => {
    const REG = registryWith([RIG_PATH]);
    const world = makeWorld(REG, 'boss_rig_path');
    settleEntry(world, REG);
    expect(slotOf(world, 'rig_charger').y).toBe(PATH_A_Y);
    // First AI tick (phase tick 1): the charger snaps onto the keyframe it already sits on.
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_charger').y).toBe(PATH_A_Y);
    let previousY = PATH_A_Y;
    for (let i = 0; i < 20; i++) {
      tick(world, REG, 1);
      const y = slotOf(world, 'rig_charger').y;
      expect(y - previousY).toBe(BOSS_PATH_MAX_STEP_FX);
      previousY = y;
    }
    expect(previousY).toBe(PATH_B_Y);
    // The third keyframe demands 12 px/t: the solver clamps the step to 6 px/t and only lands on it afterwards.
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_charger').y - previousY).toBe(BOSS_PATH_MAX_STEP_FX);
    tick(world, REG, 30);
    expect(slotOf(world, 'rig_charger').y).toBe(PATH_C_Y);
  });

  it('track_path: a coupled car rides the rail behind its coupler, then runs away and escapes once the coupler breaks (forfeiting Full Dismantle)', () => {
    const REG = registryWith([RIG_PATH]);
    const world = makeWorld(REG, 'boss_rig_path');
    const railHalf = 20_480;
    const railLength = 2 * railHalf;
    // The car waits for the entry and then rolls the 160 px rail at 2 px per tick (80 ticks per lap).
    settleEntry(world, REG);
    const car = slotOf(world, 'rig_car');
    expect(car.trackRunaway).toBe(false);
    expect(car.x - world.boss.x).toBe(-railHalf);
    const lapsLeft = divTrunc(railLength - car.trackS, 512);
    tick(world, REG, lapsLeft - 1);
    expect(slotOf(world, 'rig_car').x - world.boss.x).toBe(railHalf - 512);
    tick(world, REG, 1);
    // Wrap: the car is back at the left end of the rail.
    expect(slotOf(world, 'rig_car').x - world.boss.x).toBe(-railHalf);
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_car').x - world.boss.x).toBe(-railHalf + 512);
    expect(world.boss.escaped).toBe(false);
    // Break the coupler: the car outspeeds its cruise and leaves the rail for good.
    slotOf(world, 'rig_coupler').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'rig_coupler')).toBe(false);
    drainHitStop(world, REG);
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_car').trackRunaway).toBe(true);
    const runawayX = slotOf(world, 'rig_car').x - world.boss.x;
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_car').x - world.boss.x - runawayX).toBe(1_024);
    for (let i = 0; i < 60 && hasSlot(world, 'rig_car'); i++) tick(world, REG, 1);
    expect(hasSlot(world, 'rig_car')).toBe(false);
    expect(world.boss.escaped).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* (a) duel_ai                                                         */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (a) duel_ai', () => {
  it('cycles strafe → telegraph → dash → punish → crescent → strafe; the dash outruns the 1.5 px slew cap', () => {
    const REG = registryWith([RIG_DUEL]);
    const world = makeWorld(REG, 'boss_rig_duel');
    settleEntry(world, REG);
    expect(world.boss.duelState).toBe(BOSS_DUEL_STATE.STRAFE);
    const visited: number[] = [world.boss.duelState];
    const dashSteps: number[] = [];
    let punishTicks = 0;
    for (let t = 0; t < 300; t++) {
      const state = world.boss.duelState;
      const x0 = world.boss.x;
      const y0 = world.boss.y;
      tick(world, REG, 1);
      if (world.boss.duelState !== state) visited.push(world.boss.duelState);
      if (state === BOSS_DUEL_STATE.DASH) dashSteps.push(fxHypot(world.boss.x - x0, world.boss.y - y0));
      if (world.boss.duelPunishTicks > 0) punishTicks += 1;
    }
    expect(visited.slice(0, 6)).toEqual([
      BOSS_DUEL_STATE.STRAFE,
      BOSS_DUEL_STATE.TELEGRAPH,
      BOSS_DUEL_STATE.DASH,
      BOSS_DUEL_STATE.PUNISH,
      BOSS_DUEL_STATE.CRESCENT,
      BOSS_DUEL_STATE.STRAFE,
    ]);
    // 4 px/t dashes (the legacy slew is capped at 384 fx/t); the closing dash tick may land short on a field edge.
    expect(Math.max(...dashSteps)).toBe(1_024);
    expect(dashSteps.every((step) => step <= 1_024)).toBe(true);
    // Two full cycles observed: the 20-tick punish window opens each time.
    expect(punishTicks).toBe(40);
    // Outside the window the multiplier rests at × 1.
    expect(world.boss.duelPunishMultBps).toBe(BPS_ONE);
  });

  it('lagged strafe: the ring holds the last `lagTicks` pilot positions and the oldest sample feeds the strafe target', () => {
    const REG = registryWith([RIG_DUEL]);
    const world = makeWorld(REG, 'boss_rig_duel');
    settleEntry(world, REG);
    const lag = world.boss.duelLagXFx;
    expect(lag).toHaveLength(30);
    const pilot = p1(world);
    // The ring starts filled with the pilot's spawn column; real samples push it out after `lagTicks` ticks.
    const spawnX = pilot.x;
    const history: number[] = [];
    for (let t = 0; t < 45; t++) {
      pilot.x = 8_192 + t * 1_024;
      history.push(pilot.x);
      tick(world, REG, 1);
      const head = world.boss.duelLagHead;
      // Newest sample = this tick's pilot x; the oldest = the sample 30 ticks ago (the spawn fill until then).
      expect(at(lag, head)).toBe(pilot.x);
      const oldest = at(lag, (head + 1) % lag.length);
      const expected = history.length >= 30 ? at(history, history.length - 30) : spawnX;
      expect(oldest).toBe(expected);
    }
  });

  it('dashed feint: every `feintEvery`-th dash locks a line offset by `feintAngleAng` from the true line', () => {
    const REG = registryWith([RIG_DUEL]);
    const world = makeWorld(REG, 'boss_rig_duel');
    settleEntry(world, REG);
    const pilot = p1(world);
    const locks: { combo: number; ang: number; trueAng: number }[] = [];
    for (let t = 0; t < 700 && locks.length < 4; t++) {
      pilot.x = 30_000 + t * 96;
      const before = world.boss.duelState;
      tick(world, REG, 1);
      if (before === BOSS_DUEL_STATE.STRAFE && world.boss.duelState === BOSS_DUEL_STATE.TELEGRAPH) {
        const trueAng = Math.round(Math.atan2(pilot.y - world.boss.y, pilot.x - world.boss.x) * 1024 / (2 * Math.PI)) & 1023;
        locks.push({ combo: world.boss.duelCombo, ang: world.boss.duelLockAng, trueAng });
      }
    }
    expect(locks).toHaveLength(4);
    for (const lock of locks) {
      const diff = ((lock.ang - lock.trueAng + 512) & 1023) - 512;
      const feint = lock.combo % 2 === 0;
      // Solid dashes lock the pilot's line; feints veer by exactly +128 units (± the 10-bit atan table).
      expect(Math.abs(diff - (feint ? 128 : 0)), `combo ${lock.combo}`).toBeLessThanOrEqual(2);
    }
  });

  it('punish window: boss parts take × 2 damage for the 20 ticks after a dash', () => {
    const REG = registryWith([RIG_DUEL]);
    const world = makeWorld(REG, 'boss_rig_duel');
    settleEntry(world, REG);
    const coreHp = () => slotOf(world, 'rig_core').hpSub;
    const hitFor = (): number => {
      const before = coreHp();
      spawnShot(world, world.boss.x, world.boss.y + 4_096, 0, 0, 10_000, { pierce: 0 });
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      return before - coreHp();
    };
    expect(world.boss.duelPunishTicks).toBe(0);
    expect(world.boss.duelPunishMultBps).toBe(BPS_ONE);
    expect(hitFor()).toBe(10_000);
    while (world.boss.duelPunishTicks <= 0) tick(world, REG, 1);
    expect(world.boss.duelPunishMultBps).toBe(20_000);
    expect(hitFor()).toBe(20_000);
  });

  it('crescent + MIRROR-SHOT: a 120° sweeping bound beam, then a volley keyed to the target pilot plane (5 variants)', () => {
    const REG = registryWith([RIG_DUEL]);
    const world = makeWorld(REG, 'boss_rig_duel', { weapon: 'wpn_flamer' });
    settleEntry(world, REG);
    while (world.boss.duelState !== BOSS_DUEL_STATE.CRESCENT) tick(world, REG, 1);
    const beams = world.pools.enemyBullets.filter((b) => b.active && b.isBeam && b.sourceEnemyUid === -2);
    expect(beams).toHaveLength(1);
    const crescent = beams[0]!;
    expect(crescent.beamAngVelAng).toBe(Math.trunc(341 / 30));
    expect(crescent.lengthFx).toBe(24_576);
    expect(crescent.bindToSource).toBe(true);
    expect(crescent.telegraphTicks).toBeGreaterThan(0);
    const ang0 = crescent.angleAng;
    tick(world, REG, 12);
    // Live and sweeping along its 120° arc.
    expect(crescent.active).toBe(true);
    expect(crescent.telegraphTicks).toBe(0);
    expect(crescent.angleAng).toBe((ang0 + 4 * Math.trunc(341 / 30)) & 1023);
    // MIRROR-SHOT: wpn_flamer's authored variant is a 3-way fan (never the 5-way spread default).
    const volley = world.pools.enemyBullets.filter((b) => b.active && !b.isBeam && b.sourceEnemyUid === -2);
    expect(volley).toHaveLength(3);
    expect(new Set(volley.map((b) => b.angleAng)).size).toBe(3);
  });

  it('every one of the 5 weapons gets its own mirror variant', () => {
    const weapons: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
    const counts = weapons.map((weapon) => (MIRROR_SHOTS[weapon] as EnemyAttackDef).bulletCount);
    expect(new Set(counts).size).toBe(5);
    for (const weapon of weapons) expect(MIRROR_SHOTS[weapon], weapon).toBeDefined();
  });
});

/* ------------------------------------------------------------------ */
/* (b) chain_follow                                                    */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (b) chain_follow trail ring', () => {
  it('256 × 2 px samples: links sit one segment apart behind the moving root, recompact when a link dies and never collapse while parked', () => {
    const REG = registryWith([RIG_CHAIN]);
    const world = makeWorld(REG, 'boss_rig_chain');
    settleEntry(world, REG);
    expect(world.boss.trailXFx).toHaveLength(BOSS_TRAIL_SAMPLES);
    expect(BOSS_TRAIL_SAMPLES * BOSS_TRAIL_SAMPLE_FX).toBe(131_072);
    const link = (i: number) => slotOf(world, `rig_link_${i}`);
    // Mid-cruise: link 0 trails 8 px behind the head, every further link another 8 px back along the trail.
    tick(world, REG, 100);
    expect(world.boss.vx).toBe(384);
    for (let i = 0; i < 6; i++) {
      const prev = i === 0 ? { x: world.boss.x, y: world.boss.y } : link(i - 1);
      const gap = fxHypot(link(i).x - prev.x, link(i).y - prev.y);
      expect(gap).toBeGreaterThanOrEqual(2_048 - 8);
      expect(gap).toBeLessThanOrEqual(2_048 + 8);
    }
    // The ring really is 256 samples of 2 px: the 510 px reach is the furthest any link can sit from the head.
    expect(BOSS_TRAIL_SAMPLE_FX * (BOSS_TRAIL_SAMPLES - 1)).toBe(130_560);
    // Recompaction: killing link 2 pulls link 3 forward by one segment while the tail shortens by a link.
    const l3x = link(3).x;
    link(2).hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'rig_link_2')).toBe(false);
    const moved = Math.abs(link(3).x - l3x);
    // The root moved 384 fx this tick; the re-indexed link 3 jumped ~one 2_048 segment toward the head.
    expect(moved).toBeGreaterThanOrEqual(2_048 - 384 - 8);
    expect(moved).toBeLessThanOrEqual(2_048 + 384 + 8);
    // Parked root: no new samples are recorded, so the tail keeps its shape instead of collapsing.
    tick(world, REG, 120);
    expect(world.boss.vx).toBe(0);
    expect(world.boss.vy).toBe(0);
    const parked = [0, 1, 3, 4, 5].map((i) => ({ x: link(i).x, y: link(i).y }));
    tick(world, REG, 30);
    [0, 1, 3, 4, 5].forEach((i, k) => {
      expect(link(i).x).toBe(parked[k]!.x);
      expect(link(i).y).toBe(parked[k]!.y);
    });
  });
});

/* ------------------------------------------------------------------ */
/* (c) forms[]                                                         */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (c) sequential forms', () => {
  it('form pools swap hulls on core death; only the final form ends the fight and the bar spans every form', () => {
    const REG = registryWith([RIG_FORMS]);
    const world = makeWorld(REG, 'boss_rig_forms');
    settleEntry(world, REG);
    expect(world.boss.formIndex).toBe(0);
    expect(world.boss.formCount).toBe(2);
    expect(hasSlot(world, 'rig_core_a')).toBe(true);
    expect(hasSlot(world, 'rig_turret_a')).toBe(true);
    expect(hasSlot(world, 'rig_core_b')).toBe(false);
    expect(hasSlot(world, 'rig_turret_b')).toBe(false);
    // The slim bar spans both forms: form 0 cores + form 1 cores at full HP.
    const full = 200_000 + 300_000;
    expect(world.boss.coreMaxHpSub).toBe(full);
    expect(world.boss.coreHpSub).toBe(full);
    // Kill both form-0 parts (no hardpoint escapes).
    slotOf(world, 'rig_core_a').hpSub = 0;
    slotOf(world, 'rig_turret_a').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.defeated).toBe(false);
    drainHitStop(world, REG);
    expect(world.boss.defeated).toBe(false);
    expect(world.boss.active).toBe(true);
    expect(world.boss.formIndex).toBe(1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(hasSlot(world, 'rig_core_a')).toBe(false);
    expect(hasSlot(world, 'rig_turret_a')).toBe(false);
    expect(slotOf(world, 'rig_core_b').hpSub).toBe(300_000);
    expect(slotOf(world, 'rig_turret_b').hpSub).toBe(100_000);
    // Form 0's share of the bar is spent; form 1's cores stand at full HP.
    expect(world.boss.coreHpSub).toBe(300_000);
    expect(world.boss.escaped).toBe(false);
    // Final form: cores down ends the fight.
    slotOf(world, 'rig_core_b').hpSub = 0;
    slotOf(world, 'rig_turret_b').hpSub = 0;
    slotOf(world, 'rig_turret_b2').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
  });

  it('a hull swap that carries a live hardpoint off the field forfeits Full Dismantle (`escaped`)', () => {
    const REG = registryWith([RIG_FORMS]);
    const world = makeWorld(REG, 'boss_rig_forms');
    settleEntry(world, REG);
    slotOf(world, 'rig_core_a').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.formIndex).toBe(1);
    expect(world.boss.escaped).toBe(true);
    expect(hasSlot(world, 'rig_turret_a')).toBe(false);
    slotOf(world, 'rig_core_b').hpSub = 0;
    slotOf(world, 'rig_turret_b').hpSub = 0;
    slotOf(world, 'rig_turret_b2').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* (d) bossPresence + layerOverride                                    */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (d) bossPresence & layerOverride', () => {
  it('Otakebi unfolds live at phase tick zero and gives 54 full ticks of warning before diving', () => {
    // Fight clocks that would land in a dive warning, underwater, or in the surfacing sonar.
    for (const elapsed of [330, 400, 460]) {
      const world = makeWorld(CONTENT_REGISTRY, 'boss_s6_otakebi');
      settleEntry(world, CONTENT_REGISTRY);
      p1(world).iFrames = 1_000;
      world.boss.elapsedTicks = elapsed - 1;
      for (const phase of [1, 2]) {
        for (const part of bossSlots(world)) part.hpSub = 0;
        tick(world, CONTENT_REGISTRY, 1);
        drainHitStop(world, CONTENT_REGISTRY);
        expect(world.boss.phaseIndex).toBe(phase);
        expect(world.boss.phaseTicks).toBe(0);
      }
      const core = slotOf(world, 'boss_s6_otakebi_core');
      expect(core.bossPresence).toBe(0);
      // The dive clock rests while a Sky Lance holds the waypoint circuit, so count clock ticks, not world ticks.
      while (world.boss.phaseTicks < 327) tick(world, CONTENT_REGISTRY, 1);
      expect(core.bossPresence).toBe(0);
      world.boss.attackTimers.fill(1_000);
      for (const b of world.pools.enemyBullets) if (b.isBeam) b.active = false;
      for (let t = 0; t < 54; t++) {
        tick(world, CONTENT_REGISTRY, 1);
        expect(core.bossPresence).toBe(2);
      }
      const beam = spawnBeam(world, world.boss.x, world.boss.y, 256, 16_384, 100, BOSS_HULL_SOURCE_UID, false);
      // A sweeping beam never holds the circuit, so the dive arrives on time and cuts it.
      at(world.pools.enemyBullets.filter((b) => b.uid === beam), 0).beamAngVelAng = 1;
      tick(world, CONTENT_REGISTRY, 1);
      expect(core.bossPresence).toBe(3);
      expect(world.pools.enemyBullets.some((b) => b.active && b.uid === beam)).toBe(false);
      tick(world, CONTENT_REGISTRY, 60);
      expect(core.bossPresence).toBe(2);
      tick(world, CONTENT_REGISTRY, 54);
      expect(core.bossPresence).toBe(0);
    }
  });

  it('S4, S7 and S8 still dive on elapsed fight time even with a fresh phase clock', () => {
    for (const id of ['boss_s4_twin_leviathan', 'boss_s7_magma_behemoth', 'boss_s8_storm_kraken'] as const) {
      const world = makeWorld(CONTENT_REGISTRY, id);
      settleEntry(world, CONTENT_REGISTRY);
      const part = CONTENT_REGISTRY.bosses[id].parts.find((p) => p.presence && hasSlot(world, p.id))!;
      const cycle = part.presence!;
      world.boss.elapsedTicks = cycle.surfaceTicks + cycle.warningTicks;
      tick(world, CONTENT_REGISTRY, 1);
      expect(slotOf(world, part.id).bossPresence, id).toBe(3);
    }
  });

  it('keeps both S10 nacelles below the boss bar and outside the gun tracks for the full Form 0 heave', () => {
    const world = makeWorld(CONTENT_REGISTRY, 'boss_s10_crimson_sovereign');
    settleEntry(world, CONTENT_REGISTRY);
    p1(world).iFrames = 2_000;
    const pods = ['boss_s10_nacelle_l', 'boss_s10_nacelle_r'].map((id) => slotOf(world, id));
    const guns = bossSlots(world).filter((part) => part.bossPartId?.includes('broadside'));
    expect(guns).toHaveLength(4);
    // Manifest anchors: 44 × 72 px pod, 52 × 52 px gun. Follow all four waypoints back to the first.
    let reachedLast = false;
    for (let t = 0; t < 1_200; t++) {
      tick(world, CONTENT_REGISTRY, 1);
      for (const gun of guns) {
        if (gun.shutterOpen) expect(gun.y).toBeGreaterThanOrEqual(28 * FX_SCALE);
      }
      for (const pod of pods) {
        expect(pod.active).toBe(true);
        expect(pod.y - 36 * FX_SCALE).toBeGreaterThan(28 * FX_SCALE);
        expect(pod.x - 22 * FX_SCALE).toBeGreaterThanOrEqual(0);
        expect(pod.x + 22 * FX_SCALE).toBeLessThanOrEqual(PLAYFIELD_W_FX);
        for (const gun of guns) expect(Math.abs(pod.x - gun.x)).toBeGreaterThan((22 + 26) * FX_SCALE);
      }
      if (world.boss.motionState.waypointIndex === 3) reachedLast = true;
      if (reachedLast && world.boss.motionState.waypointIndex === 0) break;
    }
    expect(reachedLast).toBe(true);
    expect(world.boss.motionState.waypointIndex).toBe(0);
  });

  it('cycles live → warning → submerged → warning on the encounter clock', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    const seen: number[] = [0];
    let last = 0;
    while (world.boss.elapsedTicks < 300) {
      const presence = hasSlot(world, 'rig_diver') ? slotOf(world, 'rig_diver').bossPresence : -1;
      if (presence !== last) {
        seen.push(presence);
        last = presence;
      }
      tick(world, REG, 1);
    }
    // elapsed 0..59 live, 60..79 warning, 80..169 submerged, 170..189 warning, 190..249 live …
    expect(seen.slice(0, 7)).toEqual([0, 2, 3, 2, 0, 2, 3]);
  });

  it('a submerged part never absorbs shots, never collides on the air layer and wastes 0 bomb cap', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    const pilot = p1(world);
    const diver = () => slotOf(world, 'rig_diver');
    const arm = () => slotOf(world, 'rig_arm_base');
    // Park the pilot in the bottom-left corner: inside a 180 px blast of the diver, far from every other part.
    pilot.x = PLAYER_MIN_X_FX;
    pilot.y = PLAYER_MAX_Y_FX;
    while (!enemyIntangible(diver())) tick(world, REG, 1);
    const diveHp = diver().hpSub;
    expect(diver().bossPresence).toBe(3);
    expect(enemyOnAirLayer(diver())).toBe(false);
    expect(fxHypot(diver().x - pilot.x, diver().y - pilot.y)).toBeLessThan(46_080);
    // Shots pass straight through.
    for (let i = 0; i < 6; i++) {
      spawnShot(world, diver().x, diver().y, 0, 0, 5_000, { pierce: 0 });
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      tick(world, REG, 1);
      expect(enemyIntangible(diver())).toBe(true);
    }
    expect(diver().hpSub).toBe(diveHp);
    // A bomb spends none of its budget on the submerged diver even though it is declared first among the
    // hardpoints: the whole cap goes to the next tangible hardpoint instead.
    const armHp = arm().hpSub;
    pilot.bombs = 1;
    pilot.iFrames = 0;
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [0, 0], REG);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], REG);
    expect(pilot.bombs).toBe(0);
    expect(pilot.stats.bombsUsed).toBe(1);
    expect(diver().hpSub).toBe(diveHp);
    expect(arm().hpSub).toBe(armHp - world.boss.bombDamageCapSub);
    expect(world.boss.lastBombDamageTick).toBe(world.tick);
    // Surfaced (and past the shared boss bomb cooldown): the same bomb now lands on the diver, and the
    // air-layer override makes the part collide on the pilot's layer.
    while (diver().bossPresence !== 0 || world.tick - world.boss.lastBombDamageTick < BOSS_BOMB_DAMAGE_COOLDOWN_TICKS) tick(world, REG, 1);
    expect(enemyOnAirLayer(diver())).toBe(true);
    const armAfterFirstBomb = arm().hpSub;
    pilot.x = PLAYER_MIN_X_FX;
    pilot.y = PLAYER_MAX_Y_FX;
    pilot.bombs = 1;
    pilot.iFrames = 0;
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [0, 0], REG);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], REG);
    expect(pilot.bombs).toBe(0);
    expect(world.boss.lastBombDamageTick).toBe(world.tick);
    expect(diver().hpSub).toBe(diveHp - world.boss.bombDamageCapSub);
    expect(arm().hpSub).toBe(armAfterFirstBomb);
  });
});

/* ------------------------------------------------------------------ */
/* (e) blocksShots / solid_wall / guard                                */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (e) blocksShots / solid_wall / guard', () => {
  it('a shot-blocking plow stops even a bossPartPierce slug; the Rail Cannon slug pierces the plow and the part behind it', () => {
    const REG = registryWith([RIG_GUARD]);
    const world = makeWorld(REG, 'boss_rig_guard');
    settleEntry(world, REG);
    const plow = () => slotOf(world, 'rig_plow');
    const coreSlot = () => slotOf(world, 'rig_core');
    // Lane: pilot below → plow → core, all on the boss column.
    const fireUp = (opts: ShotOpts, damageSub = 10_000) =>
      spawnShot(world, plow().x, plow().y + 2_560, 0, -1_024, damageSub, { maxAgeTicks: 40, ...opts });

    // Breach-style slug (bossPartPierce 1): the plow consumes it before the core.
    let shot = fireUp({ pierce: 3, bossPartPierce: 1 }, 1_000);
    tick(world, REG, 6);
    expect(plow().hpSub).toBe(PLOW_HP - 1_000);
    expect(shot.active).toBe(false);
    expect(coreSlot().hpSub).toBe(500_000);

    // Rail Cannon slug (`wu_beam_rail_3`: `coreArmorBypass`, 16 `bossPartPierce`): the blocker does not stop it.
    // Its one budget breaks the plow and the overkill lands on the armored core at full damage.
    shot = fireUp({ pierce: 1, bossPartPierce: 16, coreArmorBypass: true });
    tick(world, REG, 16);
    expect(hasSlot(world, 'rig_plow')).toBe(false);
    expect(shot.active).toBe(false);
    expect(coreSlot().hpSub).toBe(500_000 - (10_000 - (PLOW_HP - 1_000)));
  });

  it('a materialized solid blast wall stops ordinary shots; the Rail Cannon slug walks through it', () => {
    const REG = registryWith([RIG_GUARD]);
    const world = makeWorld(REG, 'boss_rig_guard');
    settleEntry(world, REG);
    const coreSlot = slotOf(world, 'rig_core');
    const plow = () => slotOf(world, 'rig_plow');
    const wallY = coreSlot.y + 6_144 + 12_288;
    spawnSolidWall(world, { id: 0, xFx: coreSlot.x, yFx: wallY, halfWFx: 8_192, halfHFx: 1_536, vxFx: 0, durationTicks: 600 }, -2);
    tick(world, REG, 30);
    // Ordinary shot fired from below the wall straight up at the plow above it.
    let shot = spawnShot(world, coreSlot.x, wallY + 6_144, 0, -1_024, 10_000, { pierce: 0, maxAgeTicks: 40 });
    tick(world, REG, 12);
    expect(shot.active).toBe(false);
    expect(plow().hpSub).toBe(PLOW_HP);
    // Rail slug through the same wall (the Rail Cannon's 16 `bossPartPierce` carries it on through the plow).
    shot = spawnShot(world, coreSlot.x, wallY + 6_144, 0, -1_024, 10_000, { pierce: 2, bossPartPierce: 16, coreArmorBypass: true, maxAgeTicks: 40 });
    tick(world, REG, 12);
    expect(hasSlot(world, 'rig_plow')).toBe(false);
  });

  it('sliding walls always keep a >= 48 px corridor, reverse at their bounds and push the pilot out without ever hurting them', () => {
    const REG = registryWith([RIG_GUARD]);
    const world = makeWorld(REG, 'boss_rig_guard');
    settleEntry(world, REG);
    const y = 51_200;
    spawnSolidWall(world, { id: 0, xFx: 13_824, yFx: y, halfWFx: 1_280, halfHFx: 20_480, vxFx: 384 }, -2);
    spawnSolidWall(world, { id: 1, xFx: 34_560, yFx: y, halfWFx: 1_280, halfHFx: 20_480, vxFx: -512 }, -2);
    spawnSolidWall(world, { id: 2, xFx: 55_296, yFx: y, halfWFx: 1_280, halfHFx: 20_480, vxFx: 640 }, -2);
    const pilot = p1(world);
    pilot.shieldCharges = 3;
    pilot.lives = 3;
    // Walls only solidify once their 24-tick spawn telegraph has run out.
    tick(world, REG, WALL_SPAWN_TELEGRAPH_TICKS + 1);
    let minCorridor = Number.MAX_SAFE_INTEGER;
    let reversed = false;
    let lastVx: number[] = [];
    for (let t = 0; t < 600; t++) {
      // Park the pilot inside the middle wall's lane every tick.
      pilot.x = 34_560;
      pilot.y = y;
      pilot.prevX = pilot.x;
      pilot.prevY = pilot.y;
      pilot.iFrames = 0;
      tick(world, REG, 1);
      const walls = world.pools.hazards.filter((h) => h.active && h.kind === 'solid_wall').sort((a, b) => a.x - b.x);
      expect(walls).toHaveLength(3);
      let leftEdge = 0;
      walls.forEach((wall, i) => {
        minCorridor = Math.min(minCorridor, wall.x - wall.halfWFx - leftEdge);
        leftEdge = wall.x + wall.halfWFx;
        const previous = lastVx[i];
        if (previous !== undefined && previous !== 0 && wall.vx === -previous) reversed = true;
        // Inside the wall body (its 160 px half-height covers the lane)? The pilot's own hitbox radius decides.
        const inside =
          Math.abs(pilot.x - wall.x) < wall.halfWFx + pilot.combatStats.hitboxRadiusFx &&
          Math.abs(pilot.y - wall.y) < wall.halfHFx + pilot.combatStats.hitboxRadiusFx;
        expect(inside, `t${t}`).toBe(false);
      });
      minCorridor = Math.min(minCorridor, PLAYFIELD_W_FX - leftEdge);
      lastVx = walls.map((wall) => wall.vx);
      // Never crushed, never lethal: shield charges and lives intact, inside the playfield.
      expect(pilot.status).toBe('Alive');
      expect(pilot.shieldCharges).toBe(3);
      expect(pilot.lives).toBe(3);
      expect(pilot.x).toBeGreaterThanOrEqual(PLAYER_MIN_X_FX);
    }
    expect(minCorridor).toBeGreaterThanOrEqual(SOLID_WALL_CORRIDOR_FX);
    expect(reversed).toBe(true);
  });

  it('guard `absorb`: frontal hits clink for 0 damage, flanking hits land in full', () => {
    const REG = registryWith([RIG_GUARD_ARCS]);
    const world = makeWorld(REG, 'boss_rig_guard_arcs');
    settleEntry(world, REG);
    const ctx = () => getLiveOverhaulContext(world, REG);
    const aegis = () => slotOf(world, 'rig_aegis');
    // The aegis faces the pilot's lane through its mount angle: 256 = +Y.
    expect(aegis().poseAngle1024).toBe(256);
    spawnShot(world, aegis().x, aegis().y + 2_560, 0, 0, 10_000, { pierce: 0 });
    stepPlayerDamageAndKills(world, REG, ctx());
    expect(aegis().hpSub).toBe(100_000);
    // From behind (above): outside the ±128-unit frontal arc.
    spawnShot(world, aegis().x, aegis().y - 2_560, 0, 0, 10_000, { pierce: 0 });
    stepPlayerDamageAndKills(world, REG, ctx());
    expect(aegis().hpSub).toBe(90_000);
  });

  it('guard `reflect`: a rate-limited counter shot answers each frontal volley', () => {
    const REG = registryWith([RIG_REFLECT]);
    const world = makeWorld(REG, 'boss_rig_reflect');
    settleEntry(world, REG);
    const mirror = () => slotOf(world, 'rig_mirror');
    const counters = (excludeUid: number) =>
      world.pools.enemyBullets.filter((b) => b.active && b.sourceEnemyUid === mirror().uid && b.uid !== excludeUid);
    expect(mirror().poseAngle1024).toBe(256);
    spawnShot(world, mirror().x, mirror().y + 2_560, 0, 0, 10_000, { pierce: 0 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    expect(mirror().hpSub).toBe(100_000);
    expect(counters(-1)).toHaveLength(1);
    const first = counters(-1)[0]!;
    // The counter flies back down the lane toward the shooter.
    expect(first.vy).toBeGreaterThan(0);
    // Inside the 60-tick rate limit a second frontal hit is eaten without another counter.
    spawnShot(world, mirror().x, mirror().y + 2_560, 0, 0, 10_000, { pierce: 0 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    expect(counters(first.uid)).toHaveLength(0);
    expect(mirror().hpSub).toBe(100_000);
    tick(world, REG, 61);
    spawnShot(world, mirror().x, mirror().y + 2_560, 0, 0, 10_000, { pierce: 0 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    expect(counters(first.uid)).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* (f) tethers, friendly fire, grab_ordnance, regrowth                 */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — (f) tethers / friendly fire / grab_ordnance / regrowth', () => {
  it('tethers[]: every edge spans its own live dual-source beam between its two parts', () => {
    const REG = registryWith([RIG_TETHERS]);
    const world = makeWorld(REG, 'boss_rig_tethers');
    settleEntry(world, REG);
    const lUid = () => slotOf(world, 'rig_tether_l').uid;
    const rUid = () => slotOf(world, 'rig_tether_r').uid;
    const coreUid = () => slotOf(world, 'rig_core').uid;
    // Every edge keeps its own clock: the 45-tick edge fires first (⌊45 / 3⌋ = 15 ticks), the 60-tick
    // legacy edge five ticks later (⌊60 / 3⌋ = 20 ticks) — neither waits on the other.
    tick(world, REG, 14);
    expect(liveBeamsBetween(world, lUid(), rUid())).toBe(0);
    expect(liveBeamsBetween(world, lUid(), coreUid())).toBe(0);
    tick(world, REG, 1);
    expect(liveBeamsBetween(world, lUid(), rUid())).toBe(0);
    expect(liveBeamsBetween(world, lUid(), coreUid())).toBe(1);
    tick(world, REG, 5);
    expect(liveBeamsBetween(world, lUid(), rUid())).toBe(1);
    expect(liveBeamsBetween(world, lUid(), coreUid())).toBe(1);
    const beams = world.pools.enemyBullets.filter((b) => b.active && b.isBeam);
    expect(beams).toHaveLength(2);
    for (const beam of beams) {
      expect(beam.telegraphTicks).toBeGreaterThan(0);
      expect(beam.bindToSource).toBe(true);
    }
    // Losing an endpoint snaps both edges that touched it (never an orphaned beam).
    slotOf(world, 'rig_tether_l').hpSub = 0;
    tick(world, REG, 1);
    expect(world.pools.enemyBullets.filter((b) => b.active && b.isBeam)).toHaveLength(0);
  });

  it('friendly-fire beams damage the boss parts they cross for × 8 (credited to the nearest pilot, outside the bomb cap) and are cut by a solid wall', () => {
    const REG = registryWith([RIG_TETHERS]);
    const world = makeWorld(REG, 'boss_rig_tethers');
    settleEntry(world, REG);
    const l = slotOf(world, 'rig_tether_l');
    const coreSlot = slotOf(world, 'rig_core');
    const r = slotOf(world, 'rig_tether_r');
    // A hostile rail crossing all three parts, emitted by the left turret.
    const uid = spawnBeam(world, l.x - 4_096, l.y, 0, 60_000, 1_000, l.uid, true);
    tick(world, REG, 1);
    expect(l.hpSub).toBe(100_000);
    // RAIL BAIT: the part pays × 8 of the beam's own damage; the armored core takes that through its core armor like
    // any player damage (25% while hardpoints live).
    const coreBeamDamage = scaleBps(1_000 * 8, BOSS_CORE_ARMOR_MULT_BPS);
    expect(coreBeamDamage).toBe(2_000);
    expect(coreSlot.hpSub).toBe(500_000 - coreBeamDamage);
    expect(r.hpSub).toBe(100_000 - 8_000);
    expect(coreSlot.lastHitPilot).toBe(0);
    expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
    // A blast wall between the left turret and the core shields the core (and everything behind it).
    spawnSolidWall(world, { id: 0, xFx: l.x + 8_192, yFx: l.y, halfWFx: 2_048, halfHFx: 6_144, vxFx: 0 }, -2);
    tick(world, REG, 30);
    for (const b of world.pools.enemyBullets) if (b.active && b.uid === uid) b.active = false;
    const coreHp = coreSlot.hpSub;
    const rHp = r.hpSub;
    spawnBeam(world, l.x - 4_096, l.y, 0, 60_000, 1_000, l.uid, true);
    tick(world, REG, 1);
    expect(coreSlot.hpSub).toBe(coreHp);
    expect(r.hpSub).toBe(rHp);
    // The same beam without the friendly-fire flag is inert against the boss.
    spawnBeam(world, l.x - 4_096, l.y, 0, 4_096, 1_000, l.uid, false);
    tick(world, REG, 1);
    expect(l.hpSub).toBe(100_000);
  });

  it.each(['live', 'standalone', 'direct'])('S8 held mine: Tesla cuts deal ×1 and direct shots ×3 (%s)', (mode) => {
    const reg = registryWith([]);
    const world = makeWorld(reg, 'boss_s8_storm_kraken', { weapon: 'wpn_beam' });
    settleEntry(world, reg);
    tick(world, reg, 1);
    const claw = slotOf(world, 'boss_s8_arm_grappler_l');
    const mine = world.pools.enemyBullets.find((b) => b.active && b.uid === claw.grabHeldBulletUid)!;
    expect(mine.grabDamageSub).toBe(30_000);
    const hp = claw.hpSub;
    const [p, partner] = world.players;
    p.weaponLevel = 6;
    const ctx = mode === 'standalone' ? getOverhaulContext(world, reg) : getLiveOverhaulContext(world, reg);
    if (mode === 'direct') {
      spawnShot(world, mine.x, mine.y, 0, 0, mine.hpSub, { pierce: 0 });
      stepPlayerDamageAndKills(world, reg, ctx);
    } else {
      p.upgradeMask = 1 << WEAPON_UPGRADES.wu_beam_arc_1.bit;
      partner.active = true;
      partner.status = 'Alive';
      p.y = partner.y = mine.y;
      p.x = mine.x - 8_192;
      partner.x = mine.x + 8_192;
      WEAPON_BEHAVIORS.wpn_beam.stepPilot(ctx, p);
    }
    const damage = mode === 'direct' ? 90_000 : 30_000;
    expect(mine.active).toBe(false);
    expect(claw.grabHeldBulletUid).toBe(-1);
    expect(hp - claw.hpSub).toBe(damage);
    expect(claw.jamUntilTick).toBe(world.tick + 45);
    expect(claw.jamScaleBps).toBe(0);
    expect(p.bossDpsWindowDmgSub).toBe(damage);
    const events = getEvents(world.events);
    expect(events.some((ev) => ev.type === 'enemy_hit' && ev.value === claw.uid && ev.chain === (mode === 'direct' ? 3 : 1))).toBe(true);
    expect(events.some((ev) => ev.type === 'enemy_destroyed' && ev.kind === 'ordnance')).toBe(true);
    if (mode !== 'direct') expect(events.some((ev) => ev.type === 'evolution_proc' && ev.kind === 'ordnance_cut')).toBe(true);
    expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
  });

  it('grab_ordnance: the claw carries its mine; shooting it deals 3× damage to the holder outside the bomb cap, a fuse detonation deals 1×', () => {
    const REG = registryWith([RIG_GRAB]);
    const world = makeWorld(REG, 'boss_rig_grab');
    settleEntry(world, REG);
    tick(world, REG, 1);
    const claw = () => slotOf(world, 'rig_claw');
    const held = () => world.pools.enemyBullets.find((b) => b.active && b.heldByEnemyUid === claw().uid);
    expect(held()).toBeDefined();
    expect(held()!.hpSub).toBe(2_500);
    // The mine rides the patrolling claw.
    tick(world, REG, 20);
    expect(held()!.x).toBe(claw().x);
    expect(held()!.y).toBe(claw().y);
    // Shot in the claw: 5_000 × 3, credited to the shooter, never through the bomb cap.
    const hp = claw().hpSub;
    spawnShot(world, claw().x, claw().y, 0, 0, 5_000, { pierce: 0, radiusFx: 1_024 });
    stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
    expect(claw().hpSub).toBe(hp - 5_000 * GRAB_ORDNANCE_SHOT_MULT);
    expect(claw().lastHitPilot).toBe(0);
    expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
    expect(held()).toBeUndefined();
    expect(claw().grabHeldBulletUid).toBe(-1);
    // A fresh mine is left to its 120-tick fuse: that detonation costs the holder only 1×.
    for (let t = 0; t < 100 && held() === undefined; t++) tick(world, REG, 1);
    expect(held()).toBeDefined();
    const fuseHp = claw().hpSub;
    for (let i = 0; i < 130 && held() !== undefined; i++) tick(world, REG, 1);
    expect(claw().hpSub).toBe(fuseHp - 5_000);
  });

  it('partRegrowth: a broken mirror returns at half HP while its pump lives, and never after the pump dies', () => {
    const REG = registryWith([RIG_REGROW]);
    const world = makeWorld(REG, 'boss_rig_regrow');
    settleEntry(world, REG);
    slotOf(world, 'rig_regen').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'rig_regen')).toBe(false);
    expect(at(world.boss.regrowTimers, 2)).toBe(60);
    drainHitStop(world, REG);
    for (let i = 0; i < 58; i++) tick(world, REG, 1);
    expect(hasSlot(world, 'rig_regen')).toBe(false);
    tick(world, REG, 3);
    expect(hasSlot(world, 'rig_regen')).toBe(true);
    expect(slotOf(world, 'rig_regen').hpSub).toBe(50_000);
    expect(slotOf(world, 'rig_regen').maxHpSub).toBe(100_000);
    expect(slotOf(world, 'rig_regen').blocksShots).toBe(true);
    // Pump first: no second life.
    slotOf(world, 'rig_pump').hpSub = 0;
    slotOf(world, 'rig_regen').hpSub = 0;
    tick(world, REG, 1);
    tick(world, REG, 200);
    expect(hasSlot(world, 'rig_regen')).toBe(false);
    expect(at(world.boss.regrowTimers, 2)).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Replay determinism                                                  */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — replay determinism', () => {
  it('two identical rig fights hash identically every tick, and a cloned world stays bit-identical', () => {
    const REG = registryWith([RIG_DUEL]);
    const a = makeWorld(REG, 'boss_rig_duel');
    const b = makeWorld(REG, 'boss_rig_duel');
    for (let t = 0; t < 400; t++) {
      const input = t % 37 < 12 ? INPUT_BIT.FIRE | (t % 2 === 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT) : t % 53 < 9 ? INPUT_BIT.UP : 0;
      stepWorld(a, input, 0, REG);
      stepWorld(b, input, 0, REG);
      expect(computeStateHash(a)).toBe(computeStateHash(b));
    }
    // Mid-fight snapshot (cloned through the schema round trip): the copy and the original stay bit-identical.
    expect(a.boss.active).toBe(true);
    const c = cloneWorldState(a);
    expect(computeStateHash(c)).toBe(computeStateHash(a));
    for (let t = 0; t < 60; t++) {
      const input = t % 11 < 5 ? INPUT_BIT.FIRE | INPUT_BIT.LEFT : t % 13 < 4 ? INPUT_BIT.DOWN : INPUT_BIT.FIRE;
      stepWorld(a, input, 0, REG);
      stepWorld(c, input, 0, REG);
      expect(computeStateHash(a)).toBe(computeStateHash(c));
    }
  });
});

/* ------------------------------------------------------------------ */
/* Checkpoint Council 1 — P0 / P1 / P2 engine regression fixes         */
/* ------------------------------------------------------------------ */

/** (b) Chain fixture with one long straight leg (31 px -> 312 px) so every link sits on the same line. */
const RIG_CHAIN_LINEAR = boss(
  'boss_rig_chain_linear',
  [
    core(),
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      part(`rig_link_${i}`, { pose: { kind: 'chain_follow', offsetXFx: 0, offsetYFx: 0, chainIndex: i, segmentLenFx: 2_048 } }),
    ),
  ],
  [phase(10_000, [0, 1, 2, 3, 4, 5].map((i) => `rig_link_${i}`))],
  { motion: { kind: 'waypoints', speedFx: 384, points: [{ xFx: 8_000, yFx: 23_040, dwellTicks: 1 }, { xFx: 80_000, yFx: 23_040, dwellTicks: 1_000_000 }] } },
);

/** (c) Form 1 owns phases 0–1, Form 2 phases 2–3. The bar spans both pools (500k), so Form 1 at 1 HP reads 60 %:
 *  inside Form 2's first threshold band (<= 60 %) and outside Form 1's. */
const RIG_FORM_LEAK = boss(
  'boss_rig_form_leak',
  [core('leak_core_a', { maxHpSub: 200_000 }), core('leak_core_b', { maxHpSub: 300_000 })],
  [phase(10_000), phase(8_000), phase(6_000), phase(2_000)],
  {
    forms: [
      { phaseCount: 2, partIds: [pid('leak_core_a')] },
      { phaseCount: 2, partIds: [pid('leak_core_b')] },
    ],
  },
);

/** (c) `parts_destroyed` twin: Form 1's stage gate must stop at its own last phase. */
const RIG_FORM_GATE_LEAK = boss(
  'boss_rig_form_gate_leak',
  [core('gate_core_a', { maxHpSub: 200_000 }), part('gate_pod_a'), core('gate_core_b', { maxHpSub: 300_000 }), part('gate_pod_b')],
  [phase(10_000, ['gate_pod_a']), phase(10_000, ['gate_pod_b'])],
  {
    phaseTrigger: 'parts_destroyed',
    forms: [
      { phaseCount: 1, partIds: [pid('gate_core_a'), pid('gate_pod_a')] },
      { phaseCount: 1, partIds: [pid('gate_core_b'), pid('gate_pod_b')] },
    ],
  },
);

/** (c) Form-swap cleanup: Form 1 owns a telegraphing hull beam, a blast wall, a mine claw and a burning thermal aura. */
const SWAP_HULL_BEAM = atk({
  pattern: 'beam',
  isBeam: true,
  bindToSource: true,
  telegraphTicks: 900,
  durationTicks: 900,
  beamLengthFx: 24_576,
  bulletRadiusFx: 512,
  bulletSpeedFx: 0,
  firstShotDelayTicks: 1,
  cooldownTicks: 900,
});
const RIG_FORM_SWAP = boss(
  'boss_rig_form_swap',
  [
    core('swap_core_a', { maxHpSub: 200_000 }),
    part('swap_claw', {
      offsetYFx: 5_120,
      grabOrdnance: { attack: atk({ ordnanceKind: 'mine', bulletRadiusFx: 1_024 }), damageSub: 5_000, holdTicks: 900, cooldownTicks: 900 },
    }),
    core('swap_core_b', { maxHpSub: 300_000 }),
    part('swap_turret_b'),
  ],
  [
    phase(10_000, ['swap_claw'], {
      coreAttacks: [SWAP_HULL_BEAM],
      solidWalls: [{ id: 0, xFx: 34_560, yFx: 51_200, halfWFx: 8_192, halfHFx: 1_536, vxFx: 0 }],
    }),
    phase(10_000, ['swap_turret_b'], { coreAttacks: [atk({ firstShotDelayTicks: 50, cooldownTicks: 600 })] }),
  ],
  {
    forms: [
      { phaseCount: 1, partIds: [pid('swap_core_a'), pid('swap_claw')] },
      { phaseCount: 1, partIds: [pid('swap_core_b'), pid('swap_turret_b')] },
    ],
    pointBlankHazard: {
      triggerRadiusFx: 24_000,
      warningRadiusFx: 28_000,
      burnRadiusFx: 24_000,
      warningTicks: 5,
      burnTicks: 900,
      orbCount: 4,
      orbDamageSub: 100,
      orbSpeedFx: 384,
      cooldownTicks: 900,
      grazeEligible: false,
    },
  },
);

/** (c) Three forms (200k / 300k / 500k) behind aggregate thresholds 100 % / 80 % / 30 %: Form 2 opens on its whole
 *  pool and Form 3's threshold lands at 60 % of its own HP. */
const PRACTICE_FORMS = boss(
  'boss_rig_practice_forms',
  [core('pf_core_a', { maxHpSub: 200_000 }), core('pf_core_b', { maxHpSub: 300_000 }), core('pf_core_c', { maxHpSub: 500_000 })],
  [phase(10_000), phase(8_000), phase(3_000)],
  {
    forms: [
      { phaseCount: 1, partIds: [pid('pf_core_a')] },
      { phaseCount: 1, partIds: [pid('pf_core_b')] },
      { phaseCount: 1, partIds: [pid('pf_core_c')] },
    ],
  },
);
const PRACTICE_SINGLE = boss('boss_rig_practice_single', [core('ps_core')], [phase(10_000), phase(5_000)]);

function makePracticeWorld(registry: ContentRegistry, bossId: string, practicePhase: 1 | 2 | 3, threatRank = 0): WorldState {
  const init = createV07WorldInit({
    seed: 1,
    sectorId: 'sec_1_emerald_foothills',
    registry,
    weapons: ['wpn_spread', null],
    runKind: 'boss_practice',
    rules: { practicePhase, threatRank },
  });
  const world = createWorldFromV07Init(init, registry);
  expect(world.rules.runKind).toBe('boss_practice');
  spawnBoss(world, bossId as BossId, registry);
  return world;
}

/** (S2) Root turn: 90° (`0 -> 256`) at 8 Ang/t, carrying a plain offset mount, a posed mount and an attached body. */
const ROOT_TURN_MOTION = { kind: 'patrol_sine', amplitudeFx: 0, periodTicks: 360, turnAngle1024: 256, turnSpeedAng: 8 } as const;
const RIG_ROOT_TURN = boss(
  'boss_rig_root_turn',
  [
    core(),
    part('turn_plain', { offsetXFx: -10_240, offsetYFx: 0 }),
    part('turn_mount', { pose: { kind: 'mount', offsetXFx: 0, offsetYFx: 6_144 } }),
    part('turn_pod', { bodyIndex: 1, offsetXFx: 0, offsetYFx: 4_096 }),
  ],
  [phase(10_000, ['turn_plain', 'turn_mount', 'turn_pod'])],
  { motion: ROOT_TURN_MOTION, bodies: [{ offsetXFx: 8_192, offsetYFx: 0, turnRateAng: 16, speedFx: 512, mode: 'hunt' }] },
);

/** (a) `path` keyframes whose first anchor only opens at phase tick 6: ticks 1–5 must hold, never extrapolate. */
const LATE_PATH_A_Y = 23_040;
const LATE_PATH_B_Y = LATE_PATH_A_Y + 20 * BOSS_PATH_MAX_STEP_FX;
const RIG_PATH_LATE = boss(
  'boss_rig_path_late',
  [
    core(),
    part('rig_late_charger', {
      pose: {
        kind: 'path',
        offsetXFx: 0,
        offsetYFx: 0,
        keyframes: [
          { atTick: 6, xFx: 34_560, yFx: LATE_PATH_A_Y },
          { atTick: 26, xFx: 34_560, yFx: LATE_PATH_B_Y },
        ],
      },
    }),
  ],
  [phase(10_000, ['rig_late_charger'])],
);

/** (a) Signed / oscillating rail cars and a junction-window coupler (`detachOnParentBreak: false`). */
const TRACK_RAIL = [{ xFx: -20_480, yFx: 0 }, { xFx: 20_480, yFx: 0 }] as const;
const RIG_TRACK_JUNCTION = boss(
  'boss_rig_track_junction',
  [
    core(),
    part('junction_coupler'),
    part('junction_car', {
      pose: { kind: 'track_path', offsetXFx: 0, offsetYFx: 0, parentId: pid('junction_coupler'), points: TRACK_RAIL, speedFx: 512, trackOffsetFx: 0, detachOnParentBreak: false },
    }),
    part('reverse_car', { pose: { kind: 'track_path', offsetXFx: 0, offsetYFx: 4_096, points: TRACK_RAIL, speedFx: -512, trackOffsetFx: 0 } }),
    part('pingpong_car', { pose: { kind: 'track_path', offsetXFx: 0, offsetYFx: 8_192, points: TRACK_RAIL, speedFx: 512, trackOffsetFx: 0, oscillate: true } }),
  ],
  [phase(10_000, ['junction_coupler', 'junction_car', 'reverse_car', 'pingpong_car'])],
);

/** (f) A regrowing mirror on an orbit, with a presence cycle that is almost entirely submerged. */
const RIG_REGROW_ORBIT = boss(
  'boss_rig_regrow_orbit',
  [
    core(undefined, { offsetYFx: -6_144 }),
    part('orbit_pump', { offsetXFx: -10_240 }),
    part('orbit_mirror', {
      pose: { kind: 'orbit', offsetXFx: 0, offsetYFx: 0, rxFx: 12_288, ryFx: 6_144, startAng: 0, periodTicks: 120, dir: 1 },
      presence: { surfaceTicks: 4, warningTicks: 2, submergedTicks: 400 },
      regrow: { parentPartId: pid('orbit_pump'), delayTicks: 60, hpBps: 5_000 },
    }),
  ],
  [phase(10_000, ['orbit_pump', 'orbit_mirror'])],
);

/** A summon-only phase: no core attack, spawn event or tether, so `attackTimers` stays empty all phase. */
const RIG_SUMMON_ONLY = boss(
  'boss_rig_summon_only',
  [core()],
  [
    phase(10_000, [], {
      summons: [{ enemyId: 'enemy_boss_drone' as EnemyId, count: 1, path: 'straight', hpScaleBps: 10_000, intervalTicks: 600, initialDelayTicks: 30, maxAlive: 2, phaseAddScoreCap: 0 }],
    }),
  ],
);

/** (a) `duel_ai` with a single-sample lag ring, parked in `strafe` for the whole test. */
const RIG_DUEL_LAG1 = boss(
  'boss_rig_duel_lag1',
  [core(undefined, { maxHpSub: 4_000_000 })],
  [phase(10_000, [], { duel: { ...RIG_DUEL_D, lagTicks: 1, strafeTicks: 600 } })],
  { motion: PATROL_MOTION },
);

/** (a) Co-op duel: the mirror volley is a single exact-velocity aimed shot so its target is unambiguous. */
const RIG_DUEL_COOP = boss(
  'boss_rig_duel_coop',
  [core(undefined, { maxHpSub: 4_000_000 })],
  [phase(10_000, [], { duel: { ...RIG_DUEL_D, mirrorShots: { wpn_spread: atk({ bulletCount: 1 }) } } })],
  { motion: PATROL_MOTION },
);

describe('Boss Rig v2 — Council 1 P0/P1/P2 fixes', () => {
  /* ---------------- (c) Form boundary isolation ---------------- */

  it('Form 1 at 1 HP never advances into a Form 2 phase: the aggregate bar is only compared inside the active form', () => {
    const REG = registryWith([RIG_FORM_LEAK]);
    const world = makeWorld(REG, 'boss_rig_form_leak');
    settleEntry(world, REG);
    expect(world.boss.formIndex).toBe(0);
    expect(world.boss.coreMaxHpSub).toBe(500_000);
    // Inside Form 1 the aggregate threshold still fires: 80 % of the bar = Form 1 at 100k.
    slotOf(world, 'leak_core_a').hpSub = 100_000;
    tick(world, REG, 1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(world.boss.formIndex).toBe(0);
    // Form 1 at 1 HP reads 60 % of the bar — exactly Form 2's first threshold band — but Form 1 still stands.
    slotOf(world, 'leak_core_a').hpSub = 1;
    tick(world, REG, 40);
    expect(world.boss.phaseIndex).toBe(1);
    expect(world.boss.formIndex).toBe(0);
    expect(hasSlot(world, 'leak_core_a')).toBe(true);
    expect(hasSlot(world, 'leak_core_b')).toBe(false);
    // Only the form swap crosses the boundary: Form 2 opens on its own first phase at full HP.
    slotOf(world, 'leak_core_a').hpSub = 0;
    tick(world, REG, 1);
    drainHitStop(world, REG);
    expect(world.boss.formIndex).toBe(1);
    expect(world.boss.phaseIndex).toBe(2);
    expect(hasSlot(world, 'leak_core_a')).toBe(false);
    expect(slotOf(world, 'leak_core_b').hpSub).toBe(300_000);
  });

  it('a parts_destroyed stage gate stops at the active form\'s last phase; only the form swap enters Form 2', () => {
    const REG = registryWith([RIG_FORM_GATE_LEAK]);
    const world = makeWorld(REG, 'boss_rig_form_gate_leak');
    settleEntry(world, REG);
    slotOf(world, 'gate_pod_a').hpSub = 0;
    tick(world, REG, 1);
    drainHitStop(world, REG);
    expect(hasSlot(world, 'gate_pod_a')).toBe(false);
    expect(world.boss.phaseIndex).toBe(0);
    expect(world.boss.formIndex).toBe(0);
    expect(hasSlot(world, 'gate_core_a')).toBe(true);
    expect(hasSlot(world, 'gate_pod_b')).toBe(false);
    slotOf(world, 'gate_core_a').hpSub = 0;
    tick(world, REG, 1);
    drainHitStop(world, REG);
    expect(world.boss.formIndex).toBe(1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(hasSlot(world, 'gate_pod_b')).toBe(true);
  });

  it('a form swap releases every hull / old-form beam, held mine, blast wall and thermal hazard, and arms the opening phase once', () => {
    const REG = registryWith([RIG_FORM_SWAP]);
    // Spawn after the first step so the tick-1 stage segment sync does not sweep the phase wall away.
    const init = createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: REG, weapons: ['wpn_spread', null] });
    const world = createWorldFromV07Init(init, REG);
    tick(world, REG, 1);
    spawnBoss(world, 'boss_rig_form_swap' as BossId, REG);
    const pilot = p1(world);
    pilot.x = 34_560;
    pilot.y = 33_280;
    pilot.iFrames = 1_000;
    const hullBeams = () => world.pools.enemyBullets.filter((b) => b.active && b.isBeam && b.sourceEnemyUid === BOSS_HULL_SOURCE_UID);
    const heldMines = () => world.pools.enemyBullets.filter((b) => b.active && b.heldByEnemyUid >= 0);
    const ownedHazards = () => world.pools.hazards.filter((h) => h.active && (h.kind === 'solid_wall' || h.kind === 'thermal_aura'));
    settleEntry(world, REG);
    expect(ownedHazards().some((h) => h.kind === 'solid_wall')).toBe(true);
    tick(world, REG, WALL_SPAWN_TELEGRAPH_TICKS + 1);
    expect(hullBeams()).toHaveLength(1);
    expect(hullBeams()[0]!.bindToSource).toBe(true);
    expect(heldMines()).toHaveLength(1);
    expect(ownedHazards().some((h) => h.kind === 'solid_wall')).toBe(true);
    while (world.boss.hazardState !== 'burning') {
      pilot.iFrames = 1_000;
      tick(world, REG, 1);
    }
    expect(ownedHazards().some((h) => h.kind === 'thermal_aura')).toBe(true);
    // The swap.
    slotOf(world, 'swap_core_a').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.formIndex).toBe(1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(hullBeams()).toHaveLength(0);
    expect(world.pools.enemyBullets.filter((b) => b.active && b.isBeam)).toHaveLength(0);
    expect(heldMines()).toHaveLength(0);
    expect(ownedHazards()).toHaveLength(0);
    expect(world.boss.hazardState).toBe('idle');
    expect(world.boss.phaseTicks).toBe(0);
    expect(slotOf(world, 'swap_core_b').hpSub).toBe(300_000);
    // Armed exactly once: the 50-tick opening clock counts down instead of re-seeding.
    expect(world.boss.attackTimers).toEqual([50]);
    drainHitStop(world, REG);
    tick(world, REG, 1);
    expect(world.boss.attackTimers).toEqual([49]);
  });

  it('Boss Practice converts the aggregate phase threshold into the active form\'s own HP (future pools set aside)', () => {
    const REG = registryWith([PRACTICE_FORMS, PRACTICE_SINGLE]);
    // Phase 2 opens when the bar reads 80 %, which is Form 2's whole pool: its cores start at 100 %, not 80 %.
    const p2 = makePracticeWorld(REG, 'boss_rig_practice_forms', 2);
    expect(p2.boss.formIndex).toBe(1);
    expect(p2.boss.phaseIndex).toBe(1);
    expect(hasSlot(p2, 'pf_core_a')).toBe(false);
    expect(hasSlot(p2, 'pf_core_c')).toBe(false);
    expect(slotOf(p2, 'pf_core_b').hpSub).toBe(300_000);
    expect(p2.boss.coreMaxHpSub).toBe(1_000_000);
    expect(p2.boss.coreHpSub).toBe(800_000);
    // Phase 3's 30 % bar threshold is 60 % of Form 3's own pool (the double-scaled read gave 30 %).
    const p3 = makePracticeWorld(REG, 'boss_rig_practice_forms', 3);
    expect(p3.boss.formIndex).toBe(2);
    expect(p3.boss.phaseIndex).toBe(2);
    expect(slotOf(p3, 'pf_core_c').hpSub).toBe(300_000);
    expect(p3.boss.coreHpSub).toBe(300_000);
    // Control: a single-form boss keeps the authored fraction verbatim.
    const single = makePracticeWorld(REG, 'boss_rig_practice_single', 2);
    expect(single.boss.formIndex).toBe(0);
    expect(slotOf(single, 'ps_core').hpSub).toBe(250_000);
  });

  /* ---------------- (b) chain_follow trail ---------------- */

  it('an authored 8 px gap stays 8.0 px: the trailing index subtracts the ring residual instead of adding it', () => {
    const REG = registryWith([RIG_CHAIN_LINEAR]);
    const world = makeWorld(REG, 'boss_rig_chain_linear');
    settleEntry(world, REG);
    // Every link sits on the long straight leg (the trail distance is a path length, not a straight line).
    tick(world, REG, 110);
    expect(world.boss.vx).toBe(384);
    expect(slotOf(world, 'rig_link_5').x).toBeGreaterThan(8_000 + 2_048);
    for (let t = 0; t < 50; t++) {
      const headGap = fxHypot(slotOf(world, 'rig_link_0').x - world.boss.x, slotOf(world, 'rig_link_0').y - world.boss.y);
      expect(Math.abs(headGap - 2_048)).toBeLessThanOrEqual(4);
      for (let i = 1; i < 6; i++) {
        const gap = fxHypot(slotOf(world, `rig_link_${i}`).x - slotOf(world, `rig_link_${i - 1}`).x, slotOf(world, `rig_link_${i}`).y - slotOf(world, `rig_link_${i - 1}`).y);
        expect(Math.abs(gap - 2_048)).toBeLessThanOrEqual(4);
      }
      tick(world, REG, 1);
    }
  });

  it('the trail ring is pre-seeded behind the spawn entry vector and records the entry glide, so links trail the head in', () => {
    const REG = registryWith([RIG_CHAIN]);
    const world = makeWorld(REG, 'boss_rig_chain');
    // Spawn: sample k sits k × 2 px up the entry line behind the head, never collapsed onto the spawn point.
    const head = world.boss.trailHead;
    expect(at(world.boss.trailYFx, head)).toBe(world.boss.y);
    expect(at(world.boss.trailXFx, head)).toBe(world.boss.x);
    const back10 = (head - 10 + BOSS_TRAIL_SAMPLES) % BOSS_TRAIL_SAMPLES;
    expect(at(world.boss.trailYFx, back10)).toBe(world.boss.y - 10 * BOSS_TRAIL_SAMPLE_FX);
    expect(at(world.boss.trailXFx, back10)).toBe(world.boss.x);
    // Mid-entry: the links trail the descending head along the entry column instead of piling up at the spawn line.
    tick(world, REG, 30);
    expect(world.boss.entryRemainingTicks).toBe(90);
    expect(world.boss.y).toBeGreaterThan(-12_288);
    for (let i = 0; i < 6; i++) {
      const link = slotOf(world, `rig_link_${i}`);
      expect(link.x).toBe(world.boss.x);
      expect(Math.abs(link.y - (world.boss.y - (i + 1) * 2_048))).toBeLessThanOrEqual(4);
      expect(link.y).toBeLessThan(world.boss.y);
    }
  });

  /* ---------------- (S2) root turn ---------------- */

  it('S2 root turn: the root facing slews 0 -> 256 and every mount on body 0 (plain, posed, attached body) rotates with it', () => {
    const REG = registryWith([RIG_ROOT_TURN]);
    const world = makeWorld(REG, 'boss_rig_root_turn');
    expect(at(world.boss.bodyAng1024, 0)).toBe(0);
    const plain = () => slotOf(world, 'turn_plain');
    const mount = () => slotOf(world, 'turn_mount');
    const pod = () => slotOf(world, 'turn_pod');
    const checkPose = (ang: number) => {
      expect(at(world.boss.bodyAng1024, 0)).toBe(ang);
      // Plain offset mount: rotated about the root, facing the root.
      expect(plain().x - world.boss.x).toBe(fxMul(-10_240, fxCos(ang)));
      expect(plain().y - world.boss.y).toBe(fxMul(-10_240, fxSin(ang)));
      expect(plain().poseAngle1024).toBe(ang);
      // Posed mount: its offset rotates by the parent (root) facing.
      expect(mount().x - world.boss.x).toBe(0 - fxMul(6_144, fxSin(ang)));
      expect(mount().y - world.boss.y).toBe(fxMul(6_144, fxCos(ang)));
      expect(mount().poseAngle1024).toBe(ang);
      // Attached body 1 rides the turned root frame, and the pod on it inherits that facing.
      expect(at(world.boss.bodyXFx, 1) - world.boss.x).toBe(fxMul(8_192, fxCos(ang)));
      expect(at(world.boss.bodyYFx, 1) - world.boss.y).toBe(fxMul(8_192, fxSin(ang)));
      expect(at(world.boss.bodyAng1024, 1)).toBe(ang);
      expect(pod().x - at(world.boss.bodyXFx, 1)).toBe(0 - fxMul(4_096, fxSin(ang)));
      expect(pod().y - at(world.boss.bodyYFx, 1)).toBe(fxMul(4_096, fxCos(ang)));
      expect(pod().poseAngle1024).toBe(ang);
    };
    // The root faces 0 at spawn; the turn starts on the first tick (posed mounts are first solved there too).
    expect(at(world.boss.bodyAng1024, 0)).toBe(0);
    for (let t = 1; t <= 32; t++) {
      tick(world, REG, 1);
      checkPose(Math.min(8 * t, 256));
    }
    // Bow-on -> broadside complete: the left flank mount now sits above the root.
    expect(fxCos(256)).toBe(0);
    expect(plain().x).toBe(world.boss.x);
    expect(plain().y).toBe(world.boss.y - 10_240);
    tick(world, REG, 20);
    checkPose(256);
  });

  it('without `turnAngle1024` the root keeps facing 0 (existing bosses unchanged)', () => {
    const REG = registryWith([RIG_POSE]);
    const world = makeWorld(REG, 'boss_rig_pose');
    settleEntry(world, REG);
    tick(world, REG, 40);
    expect(at(world.boss.bodyAng1024, 0)).toBe(0);
    expect(slotOf(world, 'rig_arm_base').x).toBe(world.boss.x - 8_192);
    expect(slotOf(world, 'rig_arm_base').poseAngle1024).toBe(0);
  });

  /* ---------------- (a) path / track_path ---------------- */

  it('path: before the first keyframe the anchor holds (no backward extrapolation on phase tick 1)', () => {
    const REG = registryWith([RIG_PATH_LATE]);
    const world = makeWorld(REG, 'boss_rig_path_late');
    settleEntry(world, REG);
    expect(slotOf(world, 'rig_late_charger').y).toBe(LATE_PATH_A_Y);
    // Phase ticks 1..5 precede the first keyframe (tick 6): the charger waits on its opening anchor.
    for (let t = 1; t <= 6; t++) {
      tick(world, REG, 1);
      expect(world.boss.phaseTicks).toBe(t);
      expect(slotOf(world, 'rig_late_charger').y).toBe(LATE_PATH_A_Y);
    }
    // Then it interpolates toward the second keyframe at the authored 6 px per tick.
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_late_charger').y).toBe(LATE_PATH_A_Y + BOSS_PATH_MAX_STEP_FX);
    tick(world, REG, 18);
    expect(slotOf(world, 'rig_late_charger').y).toBe(LATE_PATH_A_Y + 19 * BOSS_PATH_MAX_STEP_FX);
    tick(world, REG, 1);
    expect(slotOf(world, 'rig_late_charger').y).toBe(LATE_PATH_B_Y);
  });

  it('track_path: a negative `speedFx` runs the rail backward, re-entering at the far end', () => {
    const REG = registryWith([RIG_TRACK_JUNCTION]);
    const world = makeWorld(REG, 'boss_rig_track_junction');
    settleEntry(world, REG);
    const railHalf = 20_480;
    const car = () => slotOf(world, 'reverse_car');
    expect(car().x - world.boss.x).toBe(-railHalf);
    tick(world, REG, 1);
    expect(car().x - world.boss.x).toBe(railHalf - 512);
    tick(world, REG, 1);
    expect(car().x - world.boss.x).toBe(railHalf - 1_024);
    tick(world, REG, 3);
    expect(car().x - world.boss.x).toBe(railHalf - 2_560);
  });

  it('track_path: `oscillate` ping-pongs at the rail ends instead of lapping', () => {
    const REG = registryWith([RIG_TRACK_JUNCTION]);
    const world = makeWorld(REG, 'boss_rig_track_junction');
    settleEntry(world, REG);
    const railHalf = 20_480;
    const car = () => slotOf(world, 'pingpong_car');
    // Park the car one step before the far end.
    car().trackS = 2 * railHalf - 512;
    tick(world, REG, 1);
    expect(car().x - world.boss.x).toBe(railHalf);
    tick(world, REG, 1);
    // Reflected back along the rail rather than wrapped to the left end.
    expect(car().x - world.boss.x).toBe(railHalf - 512);
    tick(world, REG, 10);
    expect(car().x - world.boss.x).toBe(railHalf - 512 * 11);
  });

  it('track_path: `detachOnParentBreak: false` keeps the car coupled when its coupler breaks (junction window, no runaway)', () => {
    const REG = registryWith([RIG_TRACK_JUNCTION]);
    const world = makeWorld(REG, 'boss_rig_track_junction');
    settleEntry(world, REG);
    slotOf(world, 'junction_coupler').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'junction_coupler')).toBe(false);
    drainHitStop(world, REG);
    tick(world, REG, 1);
    expect(slotOf(world, 'junction_car').trackRunaway).toBe(false);
    const x0 = slotOf(world, 'junction_car').x - world.boss.x;
    tick(world, REG, 1);
    // Still cruising the rail at its coupled 2 px per tick.
    expect(slotOf(world, 'junction_car').x - world.boss.x - x0).toBe(512);
    tick(world, REG, 100);
    expect(hasSlot(world, 'junction_car')).toBe(true);
    expect(world.boss.escaped).toBe(false);
  });

  /* ---------------- (f) regrowth / summons / duel / trophies ---------------- */

  it('a regrown part is posed and given its presence on the regrow tick: the mirror reappears on its orbit, already submerged', () => {
    const REG = registryWith([RIG_REGROW_ORBIT]);
    const world = makeWorld(REG, 'boss_rig_regrow_orbit');
    settleEntry(world, REG);
    // Break the mirror at solve-elapsed 300; the 60-tick regrow lands near 362, deep inside the submerged window.
    tickToSolveElapsed(world, REG, 300);
    slotOf(world, 'orbit_mirror').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'orbit_mirror')).toBe(false);
    drainHitStop(world, REG);
    for (let i = 0; i < 120 && !hasSlot(world, 'orbit_mirror'); i++) tick(world, REG, 1);
    expect(hasSlot(world, 'orbit_mirror')).toBe(true);
    const mirror = slotOf(world, 'orbit_mirror');
    // The solve that spawned it read `elapsedTicks` before the settlement increment.
    const a = divTrunc((world.boss.elapsedTicks - 1) * 1024, 120) & 1023;
    expect(mirror.x).toBe(world.boss.x + fxMul(fxCos(a), 12_288));
    expect(mirror.y).toBe(world.boss.y + fxMul(fxSin(a), 6_144));
    expect(mirror.x).not.toBe(world.boss.x);
    expect(mirror.hpSub).toBe(50_000);
    // Presence solved at spawn: inside the submerged window the mirror is intangible from its first tick.
    expect(mirror.bossPresence).toBe(3);
    expect(enemyIntangible(mirror)).toBe(true);
  });

  it('a summon-only phase arms its clocks once: the countdown runs instead of being re-seeded every tick', () => {
    const REG = registryWith([RIG_SUMMON_ONLY]);
    const world = makeWorld(REG, 'boss_rig_summon_only');
    settleEntry(world, REG);
    const adds = () => world.pools.enemies.filter((e) => e.active && e.isBossAdd).length;
    // No core attack, spawn event or tether: the attack clock stays empty, which used to re-seed the summon
    // countdown every tick. Now it is armed on the first AI tick and then counts down.
    tick(world, REG, 1);
    expect(world.boss.attackTimers).toEqual([]);
    expect(world.boss.summonTimers).toEqual([29]);
    tick(world, REG, 9);
    expect(world.boss.summonTimers).toEqual([20]);
    expect(adds()).toBe(0);
    tick(world, REG, 19);
    expect(adds()).toBe(0);
    expect(world.boss.summonTimers).toEqual([1]);
    tick(world, REG, 1);
    expect(adds()).toBe(1);
    expect(world.boss.summonTimers).toEqual([600]);
  });

  it('duel lag: the strafe reads the oldest ring sample before this tick\'s write (lagTicks 1 = one tick ago, not zero)', () => {
    const REG = registryWith([RIG_DUEL_LAG1]);
    const world = makeWorld(REG, 'boss_rig_duel_lag1');
    settleEntry(world, REG);
    const pilot = p1(world);
    expect(world.boss.duelState).toBe(BOSS_DUEL_STATE.STRAFE);
    pilot.x = 8_192;
    pilot.y = 23_040;
    tick(world, REG, 1);
    expect(world.boss.duelLagXFx).toEqual([8_192]);
    // The pilot jumps far right: the strafe still steers at the left-hand sample from one tick ago.
    pilot.x = 60_000;
    const beforeX = world.boss.x;
    tick(world, REG, 1);
    expect(world.boss.duelLagXFx[0]).toBe(60_000);
    expect(world.boss.x).toBeLessThan(beforeX);
    expect(beforeX - world.boss.x).toBe(512);
  });

  it('co-op duel: the aimed mirror volley locks onto `duelTargetPilot`, never onto the nearer partner', () => {
    const REG = registryWith([RIG_DUEL_COOP]);
    const init = createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: REG, weapons: ['wpn_spread', 'wpn_spread'] });
    const world = createWorldFromV07Init(init, REG);
    expect(world.mode).toBe('coop');
    const locked = at(world.players, 0);
    const partner = at(world.players, 1);
    // Pilot 0 is the nearest pilot when the duel arms at spawn, so it takes the lock.
    locked.x = 34_560;
    locked.y = 70_000;
    partner.x = 8_192;
    partner.y = 70_000;
    spawnBoss(world, 'boss_rig_duel_coop' as BossId, REG);
    expect(world.boss.duelTargetPilot).toBe(0);
    // Then the partner closes to point-blank while pilot 0 holds the boss column.
    partner.iFrames = 1_000;
    settleEntry(world, REG);
    while (world.boss.duelState !== BOSS_DUEL_STATE.CRESCENT) {
      locked.x = world.boss.x;
      locked.y = 70_000;
      partner.x = world.boss.x + 6_000;
      partner.y = world.boss.y + 6_000;
      partner.iFrames = 1_000;
      tick(world, REG, 1);
    }
    expect(world.boss.duelTargetPilot).toBe(0);
    const volley = world.pools.enemyBullets.filter((b) => b.active && !b.isBeam && b.sourceEnemyUid === BOSS_HULL_SOURCE_UID);
    expect(volley).toHaveLength(1);
    // Straight down the boss column at the locked pilot; a shot aimed at the partner would carry sideways velocity.
    expect(volley[0]!.vx).toBe(0);
    expect(volley[0]!.vy).toBeGreaterThan(0);
    expect(fxAimVelocity(partner.x - world.boss.x, partner.y - world.boss.y, 384).vx).not.toBe(0);
  });

  it('Sovereign guard charges are strictly per boss fight: defeat and timeout both zero every pilot\'s trophyGuardUses', () => {
    const REG = registryWith([RIG_REGROW]);
    const defeated = makeWorld(REG, 'boss_rig_regrow');
    settleEntry(defeated, REG);
    for (const p of defeated.players) p.trophyGuardUses = 2;
    slotOf(defeated, 'rig_core').hpSub = 0;
    slotOf(defeated, 'rig_pump').hpSub = 0;
    slotOf(defeated, 'rig_regen').hpSub = 0;
    tick(defeated, REG, 1);
    expect(defeated.boss.defeated).toBe(true);
    expect(defeated.players.every((p) => p.trophyGuardUses === 0)).toBe(true);

    const timedOut = makeWorld(REG, 'boss_rig_regrow');
    settleEntry(timedOut, REG);
    for (const p of timedOut.players) p.trophyGuardUses = 1;
    timedOut.boss.elapsedTicks = 7_199;
    tick(timedOut, REG, 1);
    expect(timedOut.boss.timedOut).toBe(true);
    expect(timedOut.boss.defeated).toBe(false);
    expect(timedOut.players.every((p) => p.trophyGuardUses === 0)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Council 2 — S8 Mine-Feed access, S9 rail bait, S10 duel echo sync   */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — Council 2 P0/P1 fixes', () => {
  it('a claw-held mine soaks every non-beam shot across the whole 16 px grappler grip and staggers the claw for 45 ticks', () => {
    for (const weapon of ['wpn_spread', 'wpn_flame', 'wpn_seeker', 'wpn_flamer'] as const) {
      const REG = registryWith([RIG_GRAB]);
      const world = makeWorld(REG, 'boss_rig_grab', { weapon });
      settleEntry(world, REG);
      tick(world, REG, 1);
      const claw = slotOf(world, 'rig_claw');
      const held = world.pools.enemyBullets.find((b) => b.active && b.heldByEnemyUid === claw.uid)!;
      // The pilot-contact radius stays authored (4 px here, 3 px on S8); only the shot interception widens.
      expect(held.radiusFx, weapon).toBe(1_024);
      // 12 px off the mine's centre: outside the old mine-radius interception, inside the 16 px claw grip, and
      // inside the 12 px claw hull that used to absorb the shot for plain damage instead.
      const hp = claw.hpSub;
      spawnShot(world, claw.x + 3_072, claw.y, 0, 0, 5_000, { pierce: 0 });
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      expect(held.active, weapon).toBe(false);
      expect(claw.hpSub, weapon).toBe(hp - 5_000 * GRAB_ORDNANCE_SHOT_MULT);
      expect(claw.lastHitPilot, weapon).toBe(0);
      expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
      // MINE-FEED STAGGER: the claw's clock freezes for 45 ticks, then its grab cooldown resumes.
      expect(claw.jamUntilTick, weapon).toBe(world.tick + 45);
      expect(claw.jamScaleBps, weapon).toBe(0);
      const cooldown = claw.grabCooldownTicks;
      tick(world, REG, 45);
      expect(claw.grabCooldownTicks, weapon).toBe(cooldown);
      tick(world, REG, 1);
      expect(claw.grabCooldownTicks, weapon).toBe(cooldown - 1);
    }
  });

  it('a baited friendly-fire rail chews × 8 of its own damage out of every boss part it crosses (a 200 × 24 t rail = 38_400)', () => {
    const REG = registryWith([RIG_TETHERS]);
    const world = makeWorld(REG, 'boss_rig_tethers');
    settleEntry(world, REG);
    const coreSlot = slotOf(world, 'rig_core');
    const r = slotOf(world, 'rig_tether_r');
    // Emitted by the armoured core itself (an emitter never hits its own part), crossing only the right turret.
    spawnBeam(world, coreSlot.x, coreSlot.y, 0, 60_000, 200, coreSlot.uid, true);
    tick(world, REG, 24);
    expect(r.hpSub).toBe(100_000 - 200 * 8 * 24);
    expect(r.lastHitPilot).toBe(0);
    expect(r.lastHitSource).toBe('shot');
    expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
  });

  it('the T4 duel echo volley fires on every CRESCENT finisher transition, never off a drifting clock of its own', () => {
    const run = (threatRank: number): { crescents: number[]; echoes: number[] } => {
      const REG = registryWith([RIG_DUEL_ECHO]);
      const world = makeWorld(REG, 'boss_rig_duel_echo', { threatRank });
      settleEntry(world, REG);
      const core = slotOf(world, 'rig_core');
      const crescents: number[] = [];
      const echoes: number[] = [];
      const seen = new Set<number>();
      let prev = world.boss.duelState;
      for (let t = 0; t < 520; t++) {
        tick(world, REG, 1);
        if (world.boss.duelState === BOSS_DUEL_STATE.CRESCENT && prev !== BOSS_DUEL_STATE.CRESCENT) crescents.push(world.tick);
        prev = world.boss.duelState;
        for (const b of world.pools.enemyBullets) {
          if (b.active && b.isBeam && b.sourceEnemyUid === core.uid && !seen.has(b.uid)) {
            seen.add(b.uid);
            echoes.push(world.tick);
          }
        }
      }
      return { crescents, echoes };
    };
    // Below Threat 4 the echo volley is never armed.
    const t0 = run(0);
    expect(t0.crescents.length).toBeGreaterThanOrEqual(3);
    expect(t0.echoes).toEqual([]);
    // Threat 5 tightens the dash telegraph (30 t -> 24 t), so a free-running 272 t echo clock (further squeezed by the
    // Threat cooldown bps) would drift off the 132 t duel cycle; the synced echo lands its 2 blades on every single
    // crescent transition instead.
    const t5 = run(5);
    expect(t5.crescents.length).toBeGreaterThanOrEqual(3);
    expect(t5.echoes).toEqual(t5.crescents.flatMap((tick) => [tick, tick]));
  });
});

/* ------------------------------------------------------------------ */
/* Council 3 — virtual parents, detach continuity & accumulation,      */
/* skipped-phase blimps, regrowth tally hygiene                        */
/* ------------------------------------------------------------------ */

/** (a) S6 wing-drone geometry (Council 3 P0-2): a body-1 shoulder cannon with a shield hinged on it and a tip
 *  hinged on that, plus a plain leaf on the same body. Body 1 detaches (hunt) in Phase 2. */
const RIG_VIRTUAL_PARENT = boss(
  'boss_rig_virtual_parent',
  [
    core(undefined, { offsetYFx: -6_144 }),
    part('vp_cannon', { bodyIndex: 1, pose: { kind: 'mount', offsetXFx: 256, offsetYFx: -4_352 } }),
    part('vp_shield', { bodyIndex: 1, pose: { kind: 'joint', parentId: pid('vp_cannon'), offsetXFx: -512, offsetYFx: 8_704, angle1024: 0 } }),
    part('vp_shield_tip', { bodyIndex: 1, pose: { kind: 'joint', parentId: pid('vp_shield'), offsetXFx: 2_048, offsetYFx: 0, angle1024: 32 } }),
    part('vp_leaf', { bodyIndex: 1, offsetXFx: 0, offsetYFx: -8_192 }),
  ],
  [phase(10_000, ['vp_cannon', 'vp_shield', 'vp_shield_tip', 'vp_leaf']), phase(5_000, ['vp_cannon', 'vp_shield', 'vp_shield_tip', 'vp_leaf'], { bodyDetach: [1] })],
  { motion: PATROL_MOTION, bodies: [{ offsetXFx: 8_192, offsetYFx: 0, turnRateAng: 16, speedFx: 512, mode: 'hunt' }] },
);

/** (a) Council 3 P1-1: Phase 2 uncouples body 1; Phase 3 (Boss Practice entry or a burst skip) must uncouple it too. */
const RIG_DETACH_SKIP = boss(
  'boss_rig_detach_skip',
  [core(), part('ds_pod', { bodyIndex: 1, offsetXFx: 0, offsetYFx: 4_096 })],
  [phase(10_000), phase(6_000, [], { bodyDetach: [1] }), phase(3_000)],
  { motion: STATIC_MOTION, bodies: [{ offsetXFx: 8_192, offsetYFx: 0, turnRateAng: 16, speedFx: 512, mode: 'hunt' }] },
);

/** (c) Council 3 P1-1: a twin-core enrage whose first variant uncouples body 1 and whose second does not. */
const RIG_DETACH_ENRAGE = boss(
  'boss_rig_detach_enrage',
  [core('de_core_a'), core('de_core_b'), part('de_pod', { bodyIndex: 1 })],
  [phase(10_000, ['de_pod'])],
  {
    motion: STATIC_MOTION,
    bodies: [{ offsetXFx: 8_192, offsetYFx: 0, turnRateAng: 16, speedFx: 512, mode: 'hunt' }],
    enragePhases: [
      { survivingPartId: pid('de_core_a'), variantIndex: 1, hpThresholdBps: 10_000, bodyDetach: [1], coreAttacks: [], activePartIds: [pid('de_pod')], spawnEvents: [] },
      { survivingPartId: pid('de_core_b'), variantIndex: 2, hpThresholdBps: 10_000, coreAttacks: [], activePartIds: [pid('de_pod')], spawnEvents: [] },
    ],
  },
);

/** (c) Council 3 P1-5: three `parts_destroyed` gates; the middle one pays a recovery blimp on entry. Both pods are
 *  live from the start, so one burst can clear the first two gates in a single tick. */
const GATE_BLIMP_EVENT = { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0, xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave', guaranteedDrop: 'power' } as const;
const RIG_GATE_BLIMP = boss(
  'boss_rig_gate_blimp',
  [core('gb_core', { activeFromPhase: 2 }), part('gb_pod_a', { maxHpSub: 1_000 }), part('gb_pod_b', { maxHpSub: 1_000 })],
  [phase(10_000, ['gb_pod_a']), phase(10_000, ['gb_pod_b'], { spawnEvents: [GATE_BLIMP_EVENT] }), phase(10_000, [])],
  { phaseTrigger: 'parts_destroyed' },
);

describe('Boss Rig v2 — Council 3 P0/P1/P2 fixes', () => {
  /* ---------------- (a) virtual parent pose ---------------- */

  it('S6 wing-drone regression: a dead shoulder cannon keeps anchoring its hinged shield and tip on the detached body, never frozen', () => {
    const REG = registryWith([RIG_VIRTUAL_PARENT]);
    const world = makeWorld(REG, 'boss_rig_virtual_parent');
    settleEntry(world, REG);
    const cannonIndex = RIG_VIRTUAL_PARENT.parts.findIndex((p) => p.id === pid('vp_cannon'));
    const leafIndex = RIG_VIRTUAL_PARENT.parts.findIndex((p) => p.id === pid('vp_leaf'));
    const rot = (xFx: number, yFx: number, ang: number) => ({ x: fxMul(xFx, fxCos(ang)) - fxMul(yFx, fxSin(ang)), y: fxMul(xFx, fxSin(ang)) + fxMul(yFx, fxCos(ang)) });
    const body = () => ({ x: at(world.boss.bodyXFx, 1), y: at(world.boss.bodyYFx, 1), ang: at(world.boss.bodyAng1024, 1) });
    const virtualCannon = () => ({ x: at(world.boss.poseXFx, cannonIndex), y: at(world.boss.poseYFx, cannonIndex), ang: at(world.boss.poseAngle1024, cannonIndex) });
    // Every link hangs off the one before it: cannon on the body frame, shield on the cannon's hinge, tip on the shield.
    const checkChain = () => {
      const b = body();
      const c = rot(256, -4_352, b.ang);
      const cannonX = clampInt(b.x + c.x, 0, PLAYFIELD_W_FX);
      const cannonY = b.y + c.y;
      expect(virtualCannon().x).toBe(cannonX);
      expect(virtualCannon().y).toBe(cannonY);
      expect(virtualCannon().ang).toBe(b.ang);
      const h = rot(-512, 8_704, b.ang);
      const shield = slotOf(world, 'vp_shield');
      expect(shield.x).toBe(clampInt(cannonX + h.x, 0, PLAYFIELD_W_FX));
      expect(shield.y).toBe(cannonY + h.y);
      expect(shield.poseAngle1024).toBe(b.ang);
      const t = rot(2_048, 0, b.ang);
      const tip = slotOf(world, 'vp_shield_tip');
      expect(tip.x).toBe(clampInt(shield.x + t.x, 0, PLAYFIELD_W_FX));
      expect(tip.y).toBe(shield.y + t.y);
      expect(tip.poseAngle1024).toBe((b.ang + 32) & 1023);
    };
    // Phase 2 detaches body 1, which hunts the pilot at 2 px per tick.
    const coreSlot = slotOf(world, 'rig_core');
    coreSlot.hpSub = scaleBps(coreSlot.maxHpSub, 4_000);
    tick(world, REG, 1);
    expect(world.boss.phaseIndex).toBe(1);
    expect(world.boss.bodyDetachedMask).toBe(0b10);
    p1(world).iFrames = 1_000;
    tick(world, REG, 8);
    checkChain();
    const dockX = world.boss.x + 8_192;
    expect(at(world.boss.bodyXFx, 1)).not.toBe(dockX);
    // Break the cannon (and the childless leaf): the shield and its tip stay live.
    slotOf(world, 'vp_cannon').hpSub = 0;
    slotOf(world, 'vp_leaf').hpSub = 0;
    tick(world, REG, 1);
    expect(hasSlot(world, 'vp_cannon')).toBe(false);
    expect(hasSlot(world, 'vp_leaf')).toBe(false);
    expect(hasSlot(world, 'vp_shield')).toBe(true);
    expect(hasSlot(world, 'vp_shield_tip')).toBe(true);
    drainHitStop(world, REG);
    const shieldAtBreak = { x: slotOf(world, 'vp_shield').x, y: slotOf(world, 'vp_shield').y };
    const leafAtDeath = { x: at(world.boss.poseXFx, leafIndex), y: at(world.boss.poseYFx, leafIndex) };
    for (let t = 0; t < 30; t++) {
      p1(world).iFrames = 1_000;
      tick(world, REG, 1);
      checkChain();
    }
    // The dead cannon's virtual pose kept following the hunting body, so the shield travelled with it.
    const shield = slotOf(world, 'vp_shield');
    expect(shield.x !== shieldAtBreak.x || shield.y !== shieldAtBreak.y).toBe(true);
    expect(hasSlot(world, 'vp_cannon')).toBe(false);
    // A dead part nobody hinges on is never re-solved: its virtual pose stays at the death pose (zero extra work).
    expect(at(world.boss.poseXFx, leafIndex)).toBe(leafAtDeath.x);
    expect(at(world.boss.poseYFx, leafIndex)).toBe(leafAtDeath.y);
  });

  /* ---------------- (a) bodyDetach accumulation ---------------- */

  it('bodyDetach accumulates across skipped phases: Boss Practice P3 and a burst that jumps P1 → P3 both uncouple body 1', () => {
    const REG = registryWith([RIG_DETACH_SKIP]);
    // Control: Phase 1 keeps the body coupled to the root frame.
    const live = makeWorld(REG, 'boss_rig_detach_skip');
    settleEntry(live, REG);
    tick(live, REG, 1);
    expect(live.boss.phaseIndex).toBe(0);
    expect(live.boss.bodyDetachedMask).toBe(0);
    expect(at(live.boss.bodyXFx, 1)).toBe(live.boss.x + 8_192);
    expect(slotOf(live, 'ds_pod').x).toBe(at(live.boss.bodyXFx, 1));
    // Burst skip: Phase 1 straight to Phase 3 in one tick (a bomb burst past both thresholds).
    slotOf(live, 'rig_core').hpSub = scaleBps(slotOf(live, 'rig_core').maxHpSub, 2_000);
    tick(live, REG, 1);
    expect(live.boss.phaseIndex).toBe(2);
    expect(live.boss.bodyDetachedMask).toBe(0b10);
    const dockedX = at(live.boss.bodyXFx, 1);
    p1(live).iFrames = 1_000;
    tick(live, REG, 10);
    // Detached for real: the pod's body left the root frame to hunt the pilot, and the pod rides it at its offset.
    expect(at(live.boss.bodyXFx, 1)).not.toBe(dockedX);
    expect(hasSlot(live, 'ds_pod')).toBe(true);
    expect(Math.abs(fxHypot(slotOf(live, 'ds_pod').x - at(live.boss.bodyXFx, 1), slotOf(live, 'ds_pod').y - at(live.boss.bodyYFx, 1)) - 4_096)).toBeLessThanOrEqual(4);
    // Boss Practice P3 spawns straight into Phase 3: Phase 2's detach must already be in effect.
    const p3 = makePracticeWorld(REG, 'boss_rig_detach_skip', 3);
    expect(p3.boss.phaseIndex).toBe(2);
    expect(p3.boss.bodyDetachedMask).toBe(0b10);
    // Practice P2 (the phase that owns the detach) is unchanged.
    const p2 = makePracticeWorld(REG, 'boss_rig_detach_skip', 2);
    expect(p2.boss.phaseIndex).toBe(1);
    expect(p2.boss.bodyDetachedMask).toBe(0b10);
  });

  it('an enrage phase applies its own bodyDetach on top of the phases it was reached from, and only its own', () => {
    const REG = registryWith([RIG_DETACH_ENRAGE]);
    const overdrive = makeWorld(REG, 'boss_rig_detach_enrage');
    settleEntry(overdrive, REG);
    expect(overdrive.boss.bodyDetachedMask).toBe(0);
    slotOf(overdrive, 'de_core_b').hpSub = 0;
    tick(overdrive, REG, 1);
    drainHitStop(overdrive, REG);
    tick(overdrive, REG, 1);
    expect(overdrive.boss.enrageVariant).toBe(1);
    expect(overdrive.boss.bodyDetachedMask).toBe(0b10);
    // The other survivor's enrage authors no detach: the body stays coupled.
    const rampage = makeWorld(REG, 'boss_rig_detach_enrage');
    settleEntry(rampage, REG);
    slotOf(rampage, 'de_core_a').hpSub = 0;
    tick(rampage, REG, 1);
    drainHitStop(rampage, REG);
    tick(rampage, REG, 1);
    expect(rampage.boss.enrageVariant).toBe(2);
    expect(rampage.boss.bodyDetachedMask).toBe(0);
    expect(at(rampage.boss.bodyXFx, 1)).toBe(rampage.boss.x + 8_192);
  });

  /* ---------------- (c) skipped-phase power blimps ---------------- */

  it('a parts_destroyed gate that jumps several phases in one tick still pays the skipped phase\'s recovery blimp', () => {
    const REG = registryWith([RIG_GATE_BLIMP]);
    const blimps = (w: WorldState) => w.pools.enemies.filter((e) => e.active && e.isBossAdd && e.enemyId === 'enemy_red_blimp');
    // Control: the ordinary P1 → P2 walk pays the blimp once, on the tick the gate is entered.
    const walked = makeWorld(REG, 'boss_rig_gate_blimp');
    settleEntry(walked, REG);
    tick(walked, REG, 1);
    expect(walked.boss.phaseIndex).toBe(0);
    expect(hasSlot(walked, 'gb_core')).toBe(false);
    slotOf(walked, 'gb_pod_a').hpSub = 0;
    tick(walked, REG, 1);
    expect(walked.boss.phaseIndex).toBe(1);
    expect(blimps(walked)).toHaveLength(1);
    drainHitStop(walked, REG);
    slotOf(walked, 'gb_pod_b').hpSub = 0;
    tick(walked, REG, 1);
    expect(walked.boss.phaseIndex).toBe(2);
    expect(hasSlot(walked, 'gb_core')).toBe(true);
    expect(blimps(walked)).toHaveLength(1);
    // Skip: both pods die on one tick, so the gate walks P0 → P1 → P2 in a single step.
    const skipped = makeWorld(REG, 'boss_rig_gate_blimp');
    settleEntry(skipped, REG);
    tick(skipped, REG, 1);
    slotOf(skipped, 'gb_pod_a').hpSub = 0;
    slotOf(skipped, 'gb_pod_b').hpSub = 0;
    tick(skipped, REG, 1);
    expect(skipped.boss.phaseIndex).toBe(2);
    expect(hasSlot(skipped, 'gb_core')).toBe(true);
    const paid = blimps(skipped);
    expect(paid).toHaveLength(1);
    expect(paid[0]!.guaranteedDrop).toBe('power');
    expect(paid[0]!.x).toBe(scaleBps(PLAYFIELD_W_FX, 2_200));
    // Exactly once: the entered phase's own clocks never re-pay the skipped event.
    drainHitStop(skipped, REG);
    tick(skipped, REG, 5);
    expect(blimps(skipped)).toHaveLength(1);
  });

  /* ---------------- (f) regrowth tally hygiene ---------------- */

  it('regrowth hygiene: a regrown hardpoint un-destroys its tally slot instead of inflating totalHardpoints', () => {
    const REG = registryWith([RIG_REGROW]);
    const world = makeWorld(REG, 'boss_rig_regrow');
    settleEntry(world, REG);
    expect(world.boss.totalHardpoints).toBe(2);
    expect(world.boss.destroyedHardpoints).toBe(0);
    slotOf(world, 'rig_regen').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.totalHardpoints).toBe(2);
    expect(world.boss.destroyedHardpoints).toBe(1);
    drainHitStop(world, REG);
    for (let i = 0; i < 70 && !hasSlot(world, 'rig_regen'); i++) tick(world, REG, 1);
    expect(hasSlot(world, 'rig_regen')).toBe(true);
    expect(world.boss.totalHardpoints).toBe(2);
    expect(world.boss.destroyedHardpoints).toBe(0);
    // Broken a second time: one destroyed of the same two authored hardpoints.
    slotOf(world, 'rig_regen').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.totalHardpoints).toBe(2);
    expect(world.boss.destroyedHardpoints).toBe(1);
  });

  it('S5 Cryo Spire: a regrown frost mirror keeps the Phase 1 hardpoint tally pinned at 5 with 0 destroyed', () => {
    const REG = registryWith([]);
    const world = makeWorld(REG, 'boss_s5_cryo_carrier');
    settleEntry(world, REG);
    expect(world.boss.totalHardpoints).toBe(5);
    slotOf(world, 'boss_s5_cryo_carrier_turret_fl').hpSub = 0;
    tick(world, REG, 1);
    expect(world.boss.destroyedHardpoints).toBe(1);
    drainHitStop(world, REG);
    for (let i = 0; i < 600 && !hasSlot(world, 'boss_s5_cryo_carrier_turret_fl'); i++) {
      p1(world).iFrames = 1_000;
      tick(world, REG, 1);
    }
    expect(hasSlot(world, 'boss_s5_cryo_carrier_turret_fl')).toBe(true);
    expect(world.boss.totalHardpoints).toBe(5);
    expect(world.boss.destroyedHardpoints).toBe(0);
  });
});

describe('Core boss attack and payout timing', () => {
  const REG = registryWith([]);

  it('S10 P3 sweeps all three unbound crescent blades and both T4 echoes after warning', () => {
    const world = makePracticeWorld(REG, 'boss_s10_crimson_sovereign', 3, 4);
    settleEntry(world, REG);
    p1(world).iFrames = 1_000;
    for (let t = 0; t < 600 && world.boss.duelState !== BOSS_DUEL_STATE.CRESCENT; t++) tick(world, REG, 1);
    const blades = world.pools.enemyBullets.filter((b) => b.active && b.isBeam && b.beamAngVelAng !== 0);
    expect(blades.map((b) => b.beamAngVelAng).sort()).toEqual([-2, -2, 3, 3, 3]);
    const starts = blades.map((b) => [b.uid, b.x, b.y, b.angleAng, b.telegraphTicks] as const);
    for (let t = 1; t <= 48; t++) {
      tick(world, REG, 1);
      blades.forEach((b, i) => {
        const [uid, x, y, angle, warning] = at(starts, i);
        expect([b.active, b.uid, b.bindToSource, b.x, b.y]).toEqual([true, uid, false, x, y]);
        expect(b.angleAng).toBe((angle + Math.max(0, t - warning) * b.beamAngVelAng) & 1023);
      });
    }
  });

  it.each([
    ['boss_s3_rail_fortress', 1],
    ['boss_s3_rail_fortress', 2],
    ['boss_s9_aegis_monolith', 1],
    ['boss_s10_crimson_sovereign', 1],
  ] as const)('%s P%i energizes every tether across alternating shutters', (id, phase) => {
    const world = makePracticeWorld(REG, id, phase);
    settleEntry(world, REG);
    p1(world).iFrames = 2_000;
    const edges = REG.bosses[id].phases[phase - 1]!.tethers!;
    const pairs = edges.map((edge) => [slotOf(world, edge.partAId), slotOf(world, edge.partBId)] as const);
    const live = new Set<number>();
    for (let t = 0; t < 1_200 && live.size < pairs.length; t++) {
      tick(world, REG, 1);
      for (const b of world.pools.enemyBullets) {
        if (!b.active || !b.isBeam || b.secondarySourceEnemyUid < 0 || b.telegraphTicks > 0) continue;
        const index = pairs.findIndex(([a, c]) => a.uid === b.sourceEnemyUid && c.uid === b.secondarySourceEnemyUid);
        if (index < 0) continue;
        const [a, c] = at(pairs, index);
        expect([b.x, b.y, b.lengthFx]).toEqual([a.x, a.y, fxHypot(c.x - a.x, c.y - a.y)]);
        live.add(index);
      }
    }
    expect(live).toEqual(new Set(edges.map((_, i) => i)));
  });

  it('S8 pauses the 150-tick cooldown through the 240-tick hold and cancels hull beams on dive', () => {
    const world = makeWorld(REG, 'boss_s8_storm_kraken');
    settleEntry(world, REG);
    p1(world).iFrames = 1_000;
    const claw = slotOf(world, 'boss_s8_arm_grappler_l');
    tick(world, REG, 1);
    const mine = claw.grabHeldBulletUid;
    expect(mine).toBeGreaterThan(0);
    tick(world, REG, 239);
    expect([claw.grabHeldBulletUid, claw.grabCooldownTicks]).toEqual([mine, 150]);
    tick(world, REG, 1);
    expect(claw.grabHeldBulletUid).toBe(-1);
    // The fuse staggers the claw before the cooldown can run.
    expect(claw.grabCooldownTicks).toBe(150);
    tick(world, REG, 150);
    expect(claw.bossPresence).toBe(3);
    const beam = spawnBeam(world, world.boss.x, world.boss.y, 256, 16_384, 100, BOSS_HULL_SOURCE_UID, false);
    tick(world, REG, 1);
    expect(world.pools.enemyBullets.some((b) => b.active && b.uid === beam)).toBe(false);
    for (let t = 0; t < 90 && claw.grabHeldBulletUid < 0; t++) tick(world, REG, 1);
    expect(claw.grabHeldBulletUid).toBeGreaterThan(mine);
  });

  it('two overclocked Rail Feast shifts mint two Split Charges', () => {
    const world = makeWorld(REG, 'boss_s1_colossus');
    settleEntry(world, REG);
    const p = p1(world);
    p.bombs = 0;
    p.combatStats.systemFlags |= SYS_FLAG.SPLIT_CHARGES;
    p.upgradeMask |= (1 << REG.trophyBoons.trophy_rail_feast.bit) | (1 << 2);
    const core = bossSlots(world).find((e) => e.uid === world.boss.coreUid)!;
    for (const [phase, bps] of [[1, 6_000], [2, 3_000]] as const) {
      core.hpSub = scaleBps(core.maxHpSub, bps);
      tick(world, REG, 1);
      expect([world.boss.phaseIndex, p.bombs, p.bombFragmentGauge]).toEqual([phase, phase, 0]);
    }
  });

  it('caps the current and aggregate S10 cores when co-op scales down to a solo survivor', () => {
    const init = createV07WorldInit({ seed: 1, sectorId: 'sec_10_apex_overlord', registry: REG, weapons: ['wpn_spread', 'wpn_beam'], mode: 'coop' });
    const world = createWorldFromV07Init(init, REG);
    spawnBoss(world, 'boss_s10_crimson_sovereign', REG);
    const core = bossSlots(world).find((e) => e.uid === world.boss.coreUid)!;
    core.hpSub = core.maxHpSub + 2;
    world.players[1].status = 'SittingOut';
    expect(rescaleCoopBossForSoloSurvivor(world, REG)).toBe(true);
    expect(core.hpSub).toBe(core.maxHpSub);
    expect(world.boss.coreHpSub).toBeLessThanOrEqual(world.boss.coreMaxHpSub);
  });
});

/* ------------------------------------------------------------------ */
/* v0.9.0 Phase 1 — rig, dive-clock and payout fixes                   */
/* ------------------------------------------------------------------ */

describe('Boss Rig v2 — v0.9.0 Phase 1 fixes', () => {
  const REG = registryWith([]);

  /** Keeps every boss part full and the pilot safe, so a long run never changes phase. */
  function sustain(world: WorldState): void {
    p1(world).iFrames = 1_000;
    for (const slot of bossSlots(world)) slot.hpSub = slot.maxHpSub;
  }

  it.each([0, 5])('S6 P3 dives on the same leg every lap at Threat %i: Sky Lance holds pause the circuit and the dive clock together', (threat) => {
    const world = makePracticeWorld(REG, 'boss_s6_otakebi', 3, threat);
    settleEntry(world, REG);
    const dives: string[] = [];
    const surfacings: string[] = [];
    let held = 0;
    let last = 0;
    for (let t = 0; t < 4_000 && surfacings.length < 4; t++) {
      const clock = world.boss.phaseTicks;
      sustain(world);
      tick(world, REG, 1);
      const presence = slotOf(world, 'boss_s6_otakebi_core').bossPresence;
      if (world.boss.phaseTicks === clock) {
        held += 1;
        expect([world.boss.vx, world.boss.vy]).toEqual([0, 0]);
      }
      if (presence === 3 && last !== 3) dives.push(`${world.boss.x},${world.boss.y}`);
      if (presence === 0 && last === 2) surfacings.push(`${world.boss.x},${world.boss.y}`);
      last = presence;
    }
    expect(held).toBeGreaterThan(200);
    expect(surfacings).toHaveLength(4);
    expect(new Set(dives).size).toBe(1);
    expect(new Set(surfacings).size).toBe(1);
    // It goes under on the climb past the pilot and is live again on the hover line.
    expect(Number(at(dives, 0).split(',')[1])).toBeGreaterThan(40_960);
    expect(Number(at(surfacings, 0).split(',')[1])).toBeLessThanOrEqual(28_672);
  });

  it('S6 wing-drones eject onto their own flanks whenever the clamps break', () => {
    for (const elapsed of [100, 800, 2_400]) {
      const world = makeWorld(REG, 'boss_s6_otakebi');
      settleEntry(world, REG);
      world.boss.elapsedTicks = elapsed;
      for (const slot of bossSlots(world)) slot.hpSub = 0;
      tick(world, REG, 1);
      drainHitStop(world, REG);
      expect(world.boss.phaseIndex).toBe(1);
      for (let t = 0; t < 120; t++) {
        sustain(world);
        tick(world, REG, 1);
      }
      const rootX = at(world.boss.bodyXFx, 0);
      expect(at(world.boss.bodyXFx, 1), `port at ${elapsed}`).toBeLessThan(rootX - 17_000);
      expect(at(world.boss.bodyXFx, 2), `starboard at ${elapsed}`).toBeGreaterThan(rootX + 17_000);
    }
  });

  it('point-blank flak goes idle and drops its aura while every core is submerged', () => {
    const world = makeWorld(REG, 'boss_s8_storm_kraken');
    settleEntry(world, REG);
    const pilot = p1(world);
    const auras = () => world.pools.hazards.filter((h) => h.active && h.kind === 'thermal_aura').length;
    const camp = () => {
      pilot.iFrames = 1_000;
      pilot.x = world.boss.x;
      pilot.y = world.boss.y;
      tick(world, REG, 1);
    };
    for (let t = 0; t < 200 && world.boss.hazardState !== 'burning'; t++) camp();
    expect([world.boss.hazardState, auras()]).toEqual(['burning', 1]);
    const cycle = REG.bosses.boss_s8_storm_kraken.parts.find((p) => p.presence)!.presence!;
    world.boss.elapsedTicks = cycle.surfaceTicks + cycle.warningTicks;
    camp();
    camp();
    for (let t = 0; t < cycle.submergedTicks - 4; t++) {
      expect([world.boss.hazardState, auras()]).toEqual(['idle', 0]);
      camp();
    }
  });

  it('a due summon waits out the dive and launches on the tick its hull surfaces', () => {
    const summonRig = (requiresPart: boolean) => boss(
      'boss_rig_dive_summon',
      [core(undefined, { presence: { surfaceTicks: 40, warningTicks: 5, submergedTicks: 60 } }), part('rig_bay', { presence: { surfaceTicks: 40, warningTicks: 5, submergedTicks: 60 } })],
      [phase(10_000, ['rig_bay'], {
        summons: [{
          enemyId: 'enemy_boss_drone' as EnemyId, count: 1, path: 'straight', hpScaleBps: 10_000, intervalTicks: 600, initialDelayTicks: 60,
          maxAlive: 2, phaseAddScoreCap: 0, ...(requiresPart ? { requiresPartId: pid('rig_bay'), spawnFromPart: true } : {}),
        }],
      })],
    );
    for (const requiresPart of [false, true]) {
      const DIVE = registryWith([summonRig(requiresPart)]);
      const world = makeWorld(DIVE, 'boss_rig_dive_summon');
      settleEntry(world, DIVE);
      p1(world).iFrames = 1_000;
      const adds = () => world.pools.enemies.filter((e) => e.active && e.isBossAdd).length;
      const gate = () => slotOf(world, requiresPart ? 'rig_bay' : 'rig_core');
      while (!enemyIntangible(gate())) tick(world, DIVE, 1);
      for (let t = 0; t < 200 && enemyIntangible(gate()); t++) {
        expect(adds()).toBe(0);
        tick(world, DIVE, 1);
      }
      expect(enemyIntangible(gate())).toBe(false);
      expect(adds()).toBe(1);
      expect(world.boss.summonTimers).toEqual([600]);
    }
  });

  it.each([
    ['boss_s3_rail_fortress', 2, 1],
    ['boss_s3_rail_fortress', 2, 3],
    ['boss_s3_rail_fortress', 3, 5],
    ['boss_s7_magma_behemoth', 2, 0],
    ['boss_s7_magma_behemoth', 2, 5],
  ] as const)('%s P%i strictly alternates slag troughs at Threat %i', (id, practicePhase, threat) => {
    const world = makePracticeWorld(REG, id, practicePhase, threat);
    settleEntry(world, REG);
    const seen = new Set<number>();
    const sides: string[] = [];
    for (let t = 0; t < 2_400 && sides.length < 6; t++) {
      sustain(world);
      tick(world, REG, 1);
      for (const h of world.pools.hazards) {
        if (!h.active || h.kind !== 'slag_pool' || seen.has(h.uid)) continue;
        seen.add(h.uid);
        sides.push(h.x < PLAYFIELD_W_FX / 2 ? 'L' : 'R');
      }
    }
    expect(sides).toEqual(['L', 'R', 'L', 'R', 'L', 'R']);
  });

  it('an S4 core burst from Phase 1 still spawns the Phase 2 hardpoints and pays the recovery blimp', () => {
    for (const dead of ['core_l', 'core_r'] as const) {
      const world = makeWorld(REG, 'boss_s4_twin_leviathan');
      settleEntry(world, REG);
      p1(world).iFrames = 1_000;
      expect(world.boss.totalHardpoints).toBe(2);
      slotOf(world, `boss_s4_twin_leviathan_${dead}`).hpSub = 0;
      tick(world, REG, 1);
      expect(world.boss.enrageVariant).toBeGreaterThan(0);
      expect(world.boss.phaseIndex).toBe(1);
      expect(world.boss.totalHardpoints).toBe(4);
      expect(hasSlot(world, 'boss_s4_twin_leviathan_turret_rl')).toBe(true);
      expect(hasSlot(world, 'boss_s4_twin_leviathan_turret_rr')).toBe(true);
      expect(world.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_red_blimp')).toHaveLength(1);
      // The prow and gun alone are no longer a Full Dismantle.
      for (const slot of bossSlots(world)) {
        if (slot.bossPartId?.endsWith('_rl') !== true && slot.bossPartId?.endsWith('_rr') !== true) slot.hpSub = 0;
      }
      drainHitStop(world, REG);
      tick(world, REG, 1);
      expect([world.boss.defeated, world.boss.fullDismantled]).toEqual([true, false]);
    }
  });

  it('an S4 enrage from Phase 2 pays no second blimp and spawns no part twice', () => {
    const world = makePracticeWorld(REG, 'boss_s4_twin_leviathan', 2);
    settleEntry(world, REG);
    p1(world).iFrames = 1_000;
    tick(world, REG, 2);
    const blimps = () => world.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_red_blimp').length;
    const before = blimps();
    slotOf(world, 'boss_s4_twin_leviathan_core_l').hpSub = 0;
    tick(world, REG, 1);
    expect([world.boss.enrageVariant, world.boss.phaseIndex, world.boss.totalHardpoints, blimps()]).toEqual([1, 1, 4, before]);
  });

  it('Rail Feast pays live transitions only: a Phase 0 enrage mints fragments, a Boss Practice P2 / P3 spawn does not', () => {
    const feast = 1 << REG.trophyBoons.trophy_rail_feast.bit;
    const RIG = registryWith([RIG_DETACH_ENRAGE]);
    const enraged = makeWorld(RIG, 'boss_rig_detach_enrage');
    settleEntry(enraged, RIG);
    p1(enraged).bombs = 0;
    p1(enraged).upgradeMask |= feast;
    slotOf(enraged, 'de_core_b').hpSub = 0;
    tick(enraged, RIG, 1);
    expect([enraged.boss.enrageVariant, enraged.boss.phaseIndex]).toEqual([1, 0]);
    expect(p1(enraged).bombFragmentGauge).toBeGreaterThan(0);
    for (const phaseNumber of [2, 3] as const) {
      const world = createWorldFromV07Init(createV07WorldInit({
        seed: 1, sectorId: 'sec_1_emerald_foothills', registry: REG, weapons: ['wpn_spread', null],
        runKind: 'boss_practice', rules: { practicePhase: phaseNumber },
      }), REG);
      const pilot = p1(world);
      pilot.bombs = 0;
      pilot.upgradeMask |= feast;
      spawnBoss(world, 'boss_s1_colossus', REG);
      expect(world.boss.phaseIndex).toBe(phaseNumber - 1);
      expect([pilot.bombs, pilot.bombFragmentGauge]).toEqual([0, 0]);
    }
  });

  it('the duel crescent holds until a fixed-angle hull beam ends, then strafes', () => {
    const DUEL = registryWith([RIG_DUEL]);
    const world = makeWorld(DUEL, 'boss_rig_duel');
    settleEntry(world, DUEL);
    p1(world).iFrames = 10_000;
    while (world.boss.duelState !== BOSS_DUEL_STATE.CRESCENT) tick(world, DUEL, 1);
    const uid = spawnBeam(world, world.boss.x, world.boss.y, 256, 16_384, 100, BOSS_HULL_SOURCE_UID, false);
    const beam = world.pools.enemyBullets.find((b) => b.active && b.uid === uid)!;
    const x = world.boss.x;
    tick(world, DUEL, 90);
    expect([beam.active, world.boss.duelState, world.boss.x]).toEqual([true, BOSS_DUEL_STATE.CRESCENT, x]);
    beam.active = false;
    tick(world, DUEL, 1);
    expect(world.boss.duelState).toBe(BOSS_DUEL_STATE.STRAFE);
  });

  it('a form swap clears the spent form\'s detached bodies and regrow timers', () => {
    const SWAP = registryWith([RIG_FORM_SWAP]);
    const world = makeWorld(SWAP, 'boss_rig_form_swap');
    settleEntry(world, SWAP);
    p1(world).iFrames = 1_000;
    world.boss.bodyDetachedMask = 0b110;
    world.boss.regrowTimers.fill(500);
    slotOf(world, 'swap_core_a').hpSub = 0;
    tick(world, SWAP, 1);
    expect(world.boss.formIndex).toBe(1);
    expect(world.boss.bodyDetachedMask).toBe(0);
    expect(world.boss.regrowTimers.every((t) => t === 0)).toBe(true);
  });

  it('a bound beam ends when its muzzle leaves the field, even with the hull centre still on-screen', () => {
    const world = makeWorld(REG, 'boss_s1_colossus');
    settleEntry(world, REG);
    p1(world).iFrames = 1_000;
    const bound = (offsetXFx: number) => {
      const uid = spawnBeam(world, world.boss.x, world.boss.y, 256, 16_384, 100, BOSS_HULL_SOURCE_UID, false);
      const b = world.pools.enemyBullets.find((e) => e.active && e.uid === uid)!;
      b.bindToSource = true;
      b.bindOffsetXFx = offsetXFx;
      return b;
    };
    const inside = bound(-4_096);
    const outside = bound(-world.boss.x - 4_096);
    tick(world, REG, 1);
    expect([inside.active, inside.x]).toEqual([true, world.boss.x - 4_096]);
    expect(outside.active).toBe(false);
  });

  it('O05-4: S6 Phase 3 and S8 real presence cycles keep contact live during pre-dive ripples (0 -> 2 -> 3) and suppress it only while surfacing (3 -> 2 -> 0)', () => {
    // S6 Phase 3: airborne boss with hullContactBox and phase-relative presence cycle on the core.
    const s6 = makePracticeWorld(REG, 'boss_s6_otakebi', 3, 0);
    settleEntry(s6, REG);
    const s6Core = () => slotOf(s6, 'boss_s6_otakebi_core');
    let last = s6Core().bossPresence;
    let checkedDive = false;
    let checkedSurface = false;
    for (let t = 0; t < 2_000 && !(checkedDive && checkedSurface); t++) {
      sustain(s6);
      tick(s6, REG, 1);
      const core = s6Core();
      const pres = core.bossPresence;
      if (pres === 2 && last === 0 && !checkedDive) {
        checkedDive = true;
        expect(isBossPartSurfacing(s6, REG, core)).toBe(false);
        // Probe overlap on a cloned world so we do not perturb the live boss cycle: ship shatters and unshielded dies.
        const diveShatter = cloneWorldState(s6);
        const dp = p1(diveShatter);
        dp.iFrames = 0;
        dp.shieldCharges = 1;
        dp.x = diveShatter.boss.x;
        dp.y = diveShatter.boss.y;
        stepCollisionsShatterAndBeacons(diveShatter, REG);
        expect(dp.stats.shatters).toBe(1);

        const diveKill = cloneWorldState(s6);
        const kp = p1(diveKill);
        kp.iFrames = 0;
        kp.shieldCharges = 0;
        kp.bombs = 0;
        const livesBefore = kp.lives;
        kp.x = diveKill.boss.x;
        kp.y = diveKill.boss.y;
        stepCollisionsShatterAndBeacons(diveKill, REG);
        expect(kp.lives).toBe(livesBefore - 1);
      }
      if (pres === 2 && last === 3 && !checkedSurface) {
        checkedSurface = true;
        expect(isBossPartSurfacing(s6, REG, core)).toBe(true);
        const surfProbe = cloneWorldState(s6);
        const sp = p1(surfProbe);
        sp.iFrames = 0;
        sp.shieldCharges = 1;
        sp.x = surfProbe.boss.x;
        sp.y = surfProbe.boss.y;
        stepCollisionsShatterAndBeacons(surfProbe, REG);
        expect(sp.stats.shatters).toBe(0);
        expect([sp.x, sp.y]).toEqual([surfProbe.boss.x, surfProbe.boss.y]);
        // Surfacing core remains shootable.
        const surfCore = slotOf(surfProbe, 'boss_s6_otakebi_core');
        const hpBefore = surfCore.hpSub;
        spawnShot(surfProbe, surfCore.x, surfCore.y, 0, 0, 2_000);
        stepPlayerDamageAndKills(surfProbe, REG, getLiveOverhaulContext(surfProbe, REG));
        expect(surfCore.hpSub).toBeLessThan(hpBefore);
      }
      last = pres;
    }
    expect([checkedDive, checkedSurface]).toEqual([true, true]);

    // S8 Storm Kraken: ground boss whose `layerOverride: 'air'` lashers share an `elapsedTicks` presence cycle.
    const s8 = makeWorld(REG, 'boss_s8_storm_kraken');
    settleEntry(s8, REG);
    const s8Lasher = () => slotOf(s8, 'boss_s8_arm_lasher_l');
    let s8Last = s8Lasher().bossPresence;
    let s8Dive = false;
    let s8Surface = false;
    for (let t = 0; t < 1_000 && !(s8Dive && s8Surface); t++) {
      sustain(s8);
      tick(s8, REG, 1);
      const lasher = s8Lasher();
      const pres = lasher.bossPresence;
      if (pres === 2 && s8Last === 0 && !s8Dive) {
        s8Dive = true;
        expect(isBossPartSurfacing(s8, REG, lasher)).toBe(false);
        const probe = cloneWorldState(s8);
        const p = p1(probe);
        const partSlot = slotOf(probe, 'boss_s8_arm_lasher_l');
        p.iFrames = 0;
        p.shieldCharges = 1;
        p.x = partSlot.x;
        p.y = partSlot.y;
        stepCollisionsShatterAndBeacons(probe, REG);
        expect(p.stats.shatters).toBe(1);
      }
      if (pres === 2 && s8Last === 3 && !s8Surface) {
        s8Surface = true;
        expect(isBossPartSurfacing(s8, REG, lasher)).toBe(true);
        const probe = cloneWorldState(s8);
        const p = p1(probe);
        const partSlot = slotOf(probe, 'boss_s8_arm_lasher_l');
        p.iFrames = 0;
        p.shieldCharges = 1;
        p.x = partSlot.x;
        p.y = partSlot.y;
        stepCollisionsShatterAndBeacons(probe, REG);
        expect(p.stats.shatters).toBe(0);
        expect([p.x, p.y]).toEqual([partSlot.x, partSlot.y]);
      }
      s8Last = pres;
    }
    expect([s8Dive, s8Surface]).toEqual([true, true]);
  });

  it('boss timeout rescuing a PendingDeathbomb pilot always voids sectorNoHitValid, with or without a Sovereign guard', () => {
    for (const guardUses of [0, 1] as const) {
      const world = makeWorld(REG, 'boss_s1_colossus');
      settleEntry(world, REG);
      const p = p1(world);
      world.timeline.sectorNoHitValid = true;
      p.status = 'PendingDeathbomb';
      p.deathbombWindowTicks = 2;
      p.iFrames = 0;
      p.trophyGuardUses = guardUses;
      world.boss.elapsedTicks = REG.bosses.boss_s1_colossus.timeoutTicks - 1;
      tick(world, REG, 1);
      expect(world.boss.timedOut, `guard=${guardUses}`).toBe(true);
      expect(p.status, `guard=${guardUses}`).toBe('Alive');
      expect(p.deathbombWindowTicks, `guard=${guardUses}`).toBe(0);
      expect(p.iFrames, `guard=${guardUses}`).toBeGreaterThanOrEqual(RESPAWN_IFRAMES_TICKS);
      expect(p.trophyGuardUses, `guard=${guardUses}`).toBe(0);
      expect(world.timeline.sectorNoHitValid, `guard=${guardUses}`).toBe(false);
      const guards = getEvents(world.events).filter((e) => e.type === 'shield_shatter' && e.kind === 'sovereign_guard');
      expect(guards, `guard=${guardUses}`).toHaveLength(guardUses);
    }
  });
});

describe('Boss Rig v2 — form swaps, dismantle and cover', () => {
  it('S10: killing the Form 0 and Form 1 cores swaps the form cleanly, with no sub-core kill beat, and frees the core slot', () => {
    const REG = CONTENT_REGISTRY;
    const world = makeWorld(REG, 'boss_s10_crimson_sovereign');
    settleEntry(world, REG);
    const pilot = p1(world);
    pilot.autofireEnabled = false;
    const bossDef = REG.bosses.boss_s10_crimson_sovereign;
    for (const form of [0, 1]) {
      expect(world.boss.formIndex).toBe(form);
      // Clear the hardpoints first, so only the core's own death is measured.
      for (const slot of bossSlots(world)) if (!world.boss.coreUids.includes(slot.uid)) slot.active = false;
      drainHitStop(world, REG);
      pilot.iFrames = 0;
      pilot.shieldCharges = 0;
      pilot.capacitorLockoutTicks = 0;
      const coreIds = new Set(bossDef.parts.filter((p) => p.role === 'core').map((p) => p.id));
      const coreSlot = bossSlots(world).find((slot) => coreIds.has(slot.bossPartId!))!;
      const coreId = coreSlot.bossPartId;
      const spentUid = coreSlot.uid;
      const [gauge, pickups] = [pilot.capacitorGauge, world.pools.pickups.filter((p) => p.active).length];
      coreSlot.hpSub = 0;
      coreSlot.lastHitPilot = 0;
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      expect([world.hitStopTicks, pilot.capacitorGauge - gauge], `form ${form}: no kill beat`).toEqual([0, 0]);
      expect(world.pools.pickups.filter((p) => p.active)).toHaveLength(pickups);
      settleBossOutcome(world, REG);
      expect(world.boss.formIndex, `form ${form} swapped`).toBe(form + 1);
      expect(world.boss.defeated).toBe(false);
      expect(bossSlots(world).some((slot) => slot.uid === spentUid || slot.bossPartId === coreId), 'the spent core is gone').toBe(false);
      expect(bossSlots(world).some((slot) => world.boss.coreUids.includes(slot.uid)), 'the next core is up').toBe(true);
    }
  });

  it.each(['boss_s1_colossus', 'boss_s5_cryo_carrier'] as const)('%s: a Phase 0 burst kill with hardpoints still stowed is no Full Dismantle and grants no boon', (id) => {
    const burst = (unfold: boolean): WorldState => {
      const world = makeWorld(CONTENT_REGISTRY, id);
      world.boss.entryRemainingTicks = 0;
      if (unfold) {
        for (const slot of bossSlots(world)) if (world.boss.coreUids.includes(slot.uid)) slot.hpSub = 1;
        stepBossAI(world, CONTENT_REGISTRY);
      }
      for (const slot of bossSlots(world)) slot.hpSub = 0;
      stepPlayerDamageAndKills(world, CONTENT_REGISTRY, getLiveOverhaulContext(world, CONTENT_REGISTRY));
      settleBossOutcome(world, CONTENT_REGISTRY);
      expect(world.boss.defeated).toBe(true);
      return world;
    };
    const early = burst(false);
    expect(early.boss.phaseIndex).toBe(0);
    expect([early.boss.fullDismantled, early.economy.fullDismantles, p1(early).upgradeMask]).toEqual([false, 0, 0]);
    const full = burst(true);
    expect([full.boss.fullDismantled, full.economy.fullDismantles]).toEqual([true, 1]);
    expect(p1(full).upgradeMask).toBe(1 << (trophyBoonForBoss(id)?.bit ?? -1));
  });

  /** A returning Chakram disc that sweeps from `fromY` to `toY` on the boss column this tick. */
  function returningDisc(world: WorldState, x: number, fromY: number, toY: number, returnPhase = 2): PlayerShotSlot {
    const disc = spawnShot(world, x, toY, 0, toY - fromY, 10_000, { pierce: 99, radiusFx: 512, maxAgeTicks: 60 });
    return Object.assign(disc, { weaponId: 'wpn_chakram', prevY: fromY, originY: fromY, returnPhase, apexTicks: 3 });
  }

  it('a returning disc stops on a shot-blocking plow, a closed shutter and a frontal guard, sparing the core behind', () => {
    const settle = (world: WorldState, REG: ContentRegistry): void => stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));

    const plowReg = registryWith([RIG_GUARD]);
    for (const shutterOpen of [true, false]) {
      const world = makeWorld(plowReg, 'boss_rig_guard', { weapon: 'wpn_chakram' });
      settleEntry(world, plowReg);
      const plow = slotOf(world, 'rig_plow');
      const coreSlot = slotOf(world, 'rig_core');
      plow.hpSub = plow.maxHpSub = 1_000_000;
      plow.shutterOpen = shutterOpen;
      const disc = returningDisc(world, plow.x, plow.y + 6_000, coreSlot.y);
      settle(world, plowReg);
      expect([disc.active, coreSlot.hpSub], `shutterOpen=${shutterOpen}`).toEqual([false, 500_000]);
      expect(plow.hpSub < 1_000_000).toBe(shutterOpen);
    }

    const aegisReg = registryWith([RIG_GUARD_ARCS]);
    const world = makeWorld(aegisReg, 'boss_rig_guard_arcs', { weapon: 'wpn_chakram' });
    settleEntry(world, aegisReg);
    const aegis = slotOf(world, 'rig_aegis');
    const coreSlot = slotOf(world, 'rig_core');
    const disc = returningDisc(world, aegis.x, aegis.y + 6_000, coreSlot.y);
    settle(world, aegisReg);
    expect([disc.active, aegis.hpSub, coreSlot.hpSub]).toEqual([false, 100_000, 500_000]);
  });

  it('a hovering disc leaves a claw-held mine alone; the same disc on its return hits it', () => {
    for (const returnPhase of [1, 2]) {
      const REG = registryWith([RIG_GRAB]);
      const world = makeWorld(REG, 'boss_rig_grab', { weapon: 'wpn_chakram' });
      settleEntry(world, REG);
      tick(world, REG, 1);
      const claw = slotOf(world, 'rig_claw');
      const mine = world.pools.enemyBullets.find((b) => b.active && b.heldByEnemyUid === claw.uid)!;
      const hp = claw.hpSub;
      returningDisc(world, mine.x, mine.y, mine.y, returnPhase);
      stepPlayerDamageAndKills(world, REG, getLiveOverhaulContext(world, REG));
      expect(mine.active, `phase ${returnPhase}`).toBe(returnPhase === 1);
      expect(claw.hpSub === hp, `phase ${returnPhase}`).toBe(returnPhase === 1);
    }
  });
});

describe('Boss Rig v2 — clocks', () => {
  it('the duel punish window waits while nobody is left to duel', () => {
    const REG = registryWith([RIG_DUEL]);
    const world = makeWorld(REG, 'boss_rig_duel');
    settleEntry(world, REG);
    while (world.boss.duelPunishTicks <= 0) tick(world, REG, 1);
    const left = world.boss.duelPunishTicks;
    p1(world).status = 'PendingDeathbomb';
    for (let i = 0; i < 5; i++) stepBossAI(world, REG);
    expect(world.boss.duelPunishTicks).toBe(left);
    p1(world).status = 'Alive';
    stepBossAI(world, REG);
    expect(world.boss.duelPunishTicks).toBe(left - 1);
  });

  it('a chain link past the oldest trail sample faces along the chain, not across the ring seam', () => {
    // One link so far back that it always reads the oldest of the 256 samples.
    const RIG = boss(
      'boss_rig_long_chain',
      [core(), part('far_link', { pose: { kind: 'chain_follow', offsetXFx: 0, offsetYFx: 0, chainIndex: 0, segmentLenFx: BOSS_TRAIL_SAMPLES * BOSS_TRAIL_SAMPLE_FX * 2 } })],
      [phase(10_000, ['far_link'])],
      { motion: CRUISE_THEN_PARK_MOTION },
    );
    const REG = registryWith([RIG]);
    const world = makeWorld(REG, 'boss_rig_long_chain');
    settleEntry(world, REG);
    const boss_ = world.boss;
    // A straight vertical trail: newest sample at the head, each older one 2 px further up.
    for (let k = 0; k < BOSS_TRAIL_SAMPLES; k++) {
      const i = (boss_.trailHead - k + BOSS_TRAIL_SAMPLES) % BOSS_TRAIL_SAMPLES;
      boss_.trailXFx[i] = boss_.x + 40_000;
      boss_.trailYFx[i] = boss_.y - k * BOSS_TRAIL_SAMPLE_FX;
    }
    stepBossAI(world, REG);
    // Heading down the screen (+Y = 256): the head leads downwards.
    expect(slotOf(world, 'far_link').poseAngle1024).toBe(256);
  });

  it('S8 dives in Phase 1: sonar warning at elapsed 331, then 90 submerged ticks from 379', () => {
    const REG = CONTENT_REGISTRY;
    const world = makeWorld(REG, 'boss_s8_storm_kraken');
    settleEntry(world, REG);
    p1(world).autofireEnabled = false;
    p1(world).iFrames = 100_000;
    const diver = REG.bosses.boss_s8_storm_kraken.parts.find((p) => p.presence !== undefined && hasSlot(world, p.id))!;
    const seen = new Map<number, number>();
    while (world.boss.elapsedTicks < 480) {
      const solving = world.boss.elapsedTicks;
      tick(world, REG, 1);
      if (world.boss.elapsedTicks === solving + 1) seen.set(world.boss.elapsedTicks, slotOf(world, diver.id).bossPresence);
    }
    expect(world.boss.phaseIndex).toBe(0);
    const ticksIn = (presence: number): number[] => [...seen].filter(([t, v]) => v === presence && t < 470).map(([t]) => t);
    const under = ticksIn(3);
    expect(ticksIn(2)[0]).toBe(331);
    expect([under[0], under.length]).toEqual([379, 90]);
  });
});
