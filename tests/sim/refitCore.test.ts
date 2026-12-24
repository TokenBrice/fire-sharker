/**
 * Fire Sharker Refit v2 Wave 1 (Seat F1b) — Overhaul core primitives (docs/plans/refit-v2.md §4,
 * docs/plans/refit-v2-w2-contract.md):
 *
 *   Focus / stillness / steer bookkeeping; JAM (non-boss freeze + half rate, boss-part reduced duration +
 *   immunity, cores immune, beams already firing finish); MARK expiry; per-tick slow fields (integration + floor);
 *   the inert decoy aim seam; every new context helper in BOTH the live (`combat.ts`) and standalone contexts;
 *   the orbit-centre / radius override; v9 schema round-trip + sector reset.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULES } from '@content/systemModules';
import type { EnemyAttackDef, WeaponId } from '@content/types';
import { V07_SIM_SCHEMA_VERSION } from '@content/v07SimTypes';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { BPS_ONE, SIM_SCHEMA_VERSION } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import {
  MAX_SLOW_FIELDS,
  SLOW_FIELD_KIND,
  SLOW_FIELD_MIN_SCALE_BPS,
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocPlayerShot,
  enemyJammedAt,
  enemyMarkedByAt,
  slowFieldScaleAt,
  type EnemyBulletSlot,
  type EnemySlot,
} from '@sim/state/pools';
import {
  INPUT_BIT,
  OVERHAUL_REG_COUNT,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  resetPilotOverhaulSectorState,
  serializeWorldState,
  type WorldState,
} from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { spawnEnemyAttack, stepMotionAndEnemyAI } from '@sim/systems/enemies';
import {
  JAM_BOSS_IMMUNE_TICKS,
  JAM_BOSS_PART_BPS,
  STEER_EASE_BPS_PER_TICK,
  STEER_MAX_BPS,
  clearSlowFields,
  isJamBossPart,
  isMarkedBy,
  jamEnemy,
  jamTimerAdvances,
  markEnemy,
  pushSlowField,
  stepFocusBookkeeping,
} from '@sim/systems/overhaulCore';
import {
  ORBIT_CENTER,
  REFLECT_SPEED_FX,
  SEGMENT_FLAG,
  WEAPON_BEHAVIORS,
  getOverhaulContext,
  spawnOrbiter,
  syncOrStepPilotOrbiters,
  type V07ShotEmitterContext,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from '@sim/systems/weapons/index';

const PX = 256;
const TABLES: V07WeaponTables = {
  weapons: CONTENT_REGISTRY.weapons,
  weaponPlanes: WEAPON_PLANES,
  weaponUpgrades: WEAPON_UPGRADES,
  systemModules: SYSTEM_MODULES,
  draftSchedule: { parBuildBySector: PAR_BUILD_BY_SECTOR },
};

function makeWorld(mode: 'solo' | 'coop' = 'solo', weapon: WeaponId = 'wpn_spread'): WorldState {
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 7,
    mode,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: [weapon, mode === 'coop' ? weapon : null],
    startWeaponLevel: 3,
    initialAutofire: [false, false],
  });
  world.timeline.takeoffTicksRemaining = 0;
  for (const p of world.players) {
    p.x = fxFromInt(135);
    p.y = fxFromInt(300);
    p.prevX = p.x;
    p.prevY = p.y;
  }
  return world;
}

function enemy(world: WorldState, xPx: number, yPx: number, layer: 'air' | 'ground' = 'air', hpSub = 100_000): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_infantry_squad';
  e.layer = layer;
  e.path = 'straight';
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.armorBps = 0;
  e.radiusFx = 2_048;
  e.shutterOpen = true;
  return e;
}

function bossPart(world: WorldState, xPx: number, yPx: number): EnemySlot {
  const e = world.pools.enemies[allocBossEnemy(world)]!;
  e.bossPartId = 'boss_s1_colossus_turret_fl';
  e.layer = 'ground';
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.hpSub = 1_000_000;
  e.maxHpSub = 1_000_000;
  e.armorBps = 0;
  e.radiusFx = 4_096;
  e.shutterOpen = true;
  return e;
}

function bullet(world: WorldState, xPx: number, yPx: number, ordnance: EnemyBulletSlot['ordnanceKind'] = 'none'): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 1_024;
  b.radiusFx = 512;
  b.maxAgeTicks = 600;
  b.ordnanceKind = ordnance;
  if (ordnance !== 'none') {
    b.hpSub = 1_000;
    b.maxHpSub = 1_000;
  }
  return b;
}

/* ------------------------------------------------------------------ */
/* Focus / movement bookkeeping                                        */
/* ------------------------------------------------------------------ */

describe('Refit v2 focus / stillness / steer bookkeeping', () => {
  it('steer eases 800 bps/tick toward ±10_000 while unfocused and strafing, and back to 0 otherwise', () => {
    const world = makeWorld();
    const p = world.players[0];
    expect([p.steerBps, p.moveDirX, p.focused, p.focusHeldTicks, p.stillTicks]).toEqual([0, 0, false, 0, 0]);
    for (let t = 1; t <= 13; t++) {
      stepFocusBookkeeping(world, [INPUT_BIT.RIGHT, 0]);
      expect(p.moveDirX).toBe(1);
      expect(p.steerBps).toBe(Math.min(STEER_MAX_BPS, t * STEER_EASE_BPS_PER_TICK));
    }
    expect(p.steerBps).toBe(STEER_MAX_BPS);
    // FOCUS cancels the lean even while strafing.
    stepFocusBookkeeping(world, [INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, 0]);
    expect(p.steerBps).toBe(STEER_MAX_BPS - STEER_EASE_BPS_PER_TICK);
    // Opposite strafe crosses zero at the same rate; LEFT + RIGHT cancel to 0 direction.
    for (let t = 0; t < 30; t++) stepFocusBookkeeping(world, [INPUT_BIT.LEFT, 0]);
    expect([p.moveDirX, p.steerBps]).toEqual([-1, -STEER_MAX_BPS]);
    stepFocusBookkeeping(world, [INPUT_BIT.LEFT | INPUT_BIT.RIGHT, 0]);
    expect([p.moveDirX, p.steerBps]).toEqual([0, -STEER_MAX_BPS + STEER_EASE_BPS_PER_TICK]);
  });

  it('counts consecutive FOCUS ticks and consecutive still ticks; non-Alive pilots reset', () => {
    const world = makeWorld();
    const p = world.players[0];
    for (let t = 1; t <= 5; t++) {
      stepFocusBookkeeping(world, [INPUT_BIT.FOCUS, 0]);
      expect([p.focused, p.focusHeldTicks, p.stillTicks]).toEqual([true, t, t]);
    }
    p.x += PX; // moved this tick (prevX still holds the previous position)
    stepFocusBookkeeping(world, [INPUT_BIT.FOCUS, 0]);
    expect([p.focusHeldTicks, p.stillTicks]).toEqual([6, 0]);
    p.prevX = p.x;
    stepFocusBookkeeping(world, [0, 0]);
    expect([p.focused, p.focusHeldTicks, p.stillTicks]).toEqual([false, 0, 1]);
    p.status = 'SittingOut';
    stepFocusBookkeeping(world, [INPUT_BIT.FOCUS | INPUT_BIT.RIGHT, 0]);
    expect([p.focused, p.focusHeldTicks, p.stillTicks, p.moveDirX]).toEqual([false, 0, 0, 0]);
  });

  it('the live step publishes FOCUS on the pilot view before weapons fire', async () => {
    const { stepWorld } = await import('@sim/step');
    const world = makeWorld();
    stepWorld(world, INPUT_BIT.FOCUS | INPUT_BIT.FIRE, 0, CONTENT_REGISTRY);
    expect(world.players[0].focused).toBe(true);
    expect(world.players[0].focusHeldTicks).toBe(1);
    const shots = world.pools.playerShots.filter((s) => s.active);
    expect(shots.length).toBeGreaterThan(0);
    for (const s of shots) expect(s.firedFocused).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* JAM                                                                 */
/* ------------------------------------------------------------------ */

describe('Refit v2 JAM', () => {
  function stepEnemies(world: WorldState, ticks: number): void {
    const ctx = getLiveOverhaulContext(world, CONTENT_REGISTRY);
    for (let t = 0; t < ticks; t++) {
      stepMotionAndEnemyAI(world, CONTENT_REGISTRY, ctx);
      world.tick += 1;
    }
  }

  it('freezes a non-boss hull at scale 0, halves it at 5_000, and resumes on expiry', () => {
    const world = makeWorld();
    const e = enemy(world, 135, 120);
    e.attackTimers = [1_000];
    expect(jamTimerAdvances(world, e)).toBe(true);
    expect(isJamBossPart(e)).toBe(false);
    expect(getLiveOverhaulContext(world, CONTENT_REGISTRY).jamEnemy(world.players[0], e, 10, 0)).toBe(true);
    stepEnemies(world, 10);
    expect(e.attackTimers[0]).toBe(1_000);
    expect(enemyJammedAt(e, world.tick)).toBe(false);
    stepEnemies(world, 4);
    expect(e.attackTimers[0]).toBe(996);
    jamEnemy(world, e, 20, 5_000);
    stepEnemies(world, 20);
    expect(e.attackTimers[0]).toBe(986);
  });

  it('a live non-boss jam refreshes to the later expiry and keeps the lowest scale', () => {
    const world = makeWorld();
    const e = enemy(world, 135, 120);
    jamEnemy(world, e, 30, 5_000);
    jamEnemy(world, e, 10, 0);
    expect([e.jamUntilTick, e.jamScaleBps]).toEqual([world.tick + 30, 0]);
    jamEnemy(world, e, 60, 8_000);
    expect([e.jamUntilTick, e.jamScaleBps]).toEqual([world.tick + 60, 0]);
  });

  it('boss parts and mini-bosses keep 37.5% of the duration, are never extended and turn immune for 2 s', () => {
    const world = makeWorld();
    const part = bossPart(world, 135, 80);
    expect(isJamBossPart(part)).toBe(true);
    expect(jamEnemy(world, part, 160, 5_000)).toBe(true);
    const until = world.tick + (160 * JAM_BOSS_PART_BPS) / BPS_ONE;
    expect(part.jamUntilTick).toBe(until);
    expect(part.jamImmuneUntilTick).toBe(until + JAM_BOSS_IMMUNE_TICKS);
    // While jammed: no extension, only a lower scale sticks.
    expect(jamEnemy(world, part, 600, 5_000)).toBe(false);
    expect(jamEnemy(world, part, 600, 0)).toBe(true);
    expect([part.jamUntilTick, part.jamScaleBps]).toEqual([until, 0]);
    expect(jamTimerAdvances(world, part)).toBe(false);
    // After expiry: immune for JAM_BOSS_IMMUNE_TICKS, then jammable again.
    world.tick = until;
    expect(jamTimerAdvances(world, part)).toBe(true);
    expect(jamEnemy(world, part, 160, 0)).toBe(false);
    world.tick = until + JAM_BOSS_IMMUNE_TICKS;
    expect(jamEnemy(world, part, 160, 0)).toBe(true);
    const mini = enemy(world, 60, 60);
    mini.isMiniBoss = true;
    expect(isJamBossPart(mini)).toBe(true);
    jamEnemy(world, mini, 80, 0);
    expect(mini.jamUntilTick - world.tick).toBe(30);
  });

  it('boss cores are never jammed', () => {
    const world = makeWorld();
    const core = bossPart(world, 135, 60);
    world.boss.coreUid = core.uid;
    world.boss.coreUids = [core.uid];
    expect(jamEnemy(world, core, 120, 0)).toBe(false);
    expect(enemyJammedAt(core, world.tick)).toBe(false);
    expect(getOverhaulContext(world, TABLES).jamEnemy(world.players[0], core, 120, 0)).toBe(false);
  });

  it('beams already firing finish while their source is jammed', () => {
    const world = makeWorld();
    const e = enemy(world, 135, 120);
    const beam = bullet(world, 135, 130);
    beam.isBeam = true;
    beam.sourceEnemyUid = e.uid;
    beam.bindToSource = true;
    beam.maxAgeTicks = 12;
    jamEnemy(world, e, 120, 0);
    stepEnemies(world, 6);
    expect(beam.active).toBe(true);
    expect(beam.ageTicks).toBe(6);
    stepEnemies(world, 8);
    expect(beam.active).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* MARK                                                                */
/* ------------------------------------------------------------------ */

describe('Refit v2 MARK', () => {
  it('marks per pilot, keeps the later expiry and expires on time', () => {
    const world = makeWorld('coop');
    const e = enemy(world, 135, 120);
    markEnemy(world, e, 0, 30);
    expect([isMarkedBy(world, e, 0), isMarkedBy(world, e, 1)]).toEqual([true, false]);
    markEnemy(world, e, 1, 10);
    markEnemy(world, e, 0, 5);
    expect([e.markUntilTick0, e.markUntilTick1]).toEqual([world.tick + 30, world.tick + 10]);
    world.tick += 10;
    expect([isMarkedBy(world, e, 0), enemyMarkedByAt(e, 1, world.tick)]).toEqual([true, false]);
    world.tick += 20;
    expect(isMarkedBy(world, e, 0)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Slow fields                                                         */
/* ------------------------------------------------------------------ */

describe('Refit v2 slow fields', () => {
  const spread = WEAPON_BEHAVIORS.wpn_spread as WeaponBehaviorHandler;
  const original = spread.stepPilot;
  afterEach(() => {
    spread.stepPilot = original;
  });

  it('clamps to the 4_000 floor, keeps the lowest covering scale and drops the 9th field', () => {
    const world = makeWorld();
    expect(world.slowFields).toHaveLength(MAX_SLOW_FIELDS);
    expect(pushSlowField(world, SLOW_FIELD_KIND.CIRCLE, fxFromInt(100), fxFromInt(100), 0, 0, fxFromInt(20), 1_000, 0)).toBe(true);
    expect(world.slowFields[0]!.scaleBps).toBe(SLOW_FIELD_MIN_SCALE_BPS);
    pushSlowField(world, SLOW_FIELD_KIND.SEGMENT, fxFromInt(0), fxFromInt(200), fxFromInt(270), fxFromInt(200), fxFromInt(4), 7_000, 0);
    expect(slowFieldScaleAt(world.slowFields, fxFromInt(100), fxFromInt(110))).toBe(SLOW_FIELD_MIN_SCALE_BPS);
    expect(slowFieldScaleAt(world.slowFields, fxFromInt(200), fxFromInt(203))).toBe(7_000);
    expect(slowFieldScaleAt(world.slowFields, fxFromInt(200), fxFromInt(150))).toBe(BPS_ONE);
    for (let i = 2; i < MAX_SLOW_FIELDS; i++) expect(pushSlowField(world, 0, 0, 0, 0, 0, 256, 9_000, 0)).toBe(true);
    expect(pushSlowField(world, 0, 0, 0, 0, 0, 256, 9_000, 0)).toBe(false);
    clearSlowFields(world);
    expect(world.slowFields.every((f) => !f.active)).toBe(true);
  });

  it('fields registered in stepPilot slow standard + ordnance bullets (never beams) and are rebuilt every tick', () => {
    const world = makeWorld();
    const ctx = getLiveOverhaulContext(world, CONTENT_REGISTRY);
    let register = true;
    spread.stepPilot = (c: V07ShotEmitterContext) => {
      if (register) pushSlowField(c.world, SLOW_FIELD_KIND.CIRCLE, fxFromInt(135), fxFromInt(150), 0, 0, fxFromInt(40), 5_000, 0);
    };
    const inside = bullet(world, 135, 150);
    const ord = bullet(world, 140, 150, 'missile');
    const outside = bullet(world, 30, 150);
    const beam = bullet(world, 130, 150);
    beam.isBeam = true;
    const y0 = [inside.y, ord.y, outside.y, beam.y];
    stepMotionAndEnemyAI(world, CONTENT_REGISTRY, ctx);
    expect([inside.y - y0[0]!, ord.y - y0[1]!, outside.y - y0[2]!, beam.y - y0[3]!]).toEqual([512, 512, 1_024, 1_024]);
    register = false;
    stepMotionAndEnemyAI(world, CONTENT_REGISTRY, ctx);
    expect(inside.y - y0[0]!).toBe(512 + 1_024);
    expect(world.slowFields.every((f) => !f.active)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Decoy seam                                                          */
/* ------------------------------------------------------------------ */

describe('Refit v2 decoy aim seam', () => {
  const AIMED: EnemyAttackDef = {
    pattern: 'aimed',
    cooldownTicks: 60,
    firstShotDelayTicks: 0,
    rangeFx: fxFromInt(400),
    bulletShape: 'needle',
    bulletDamageSub: 100,
    bulletSpeedFx: 512,
    bulletCount: 1,
    spreadAng: 0,
    bulletRadiusFx: 384,
    grazeEligible: true,
  };

  function aimVx(world: WorldState, isBoss: boolean, isBossAdd: boolean): number {
    for (const b of world.pools.enemyBullets) b.active = false;
    spawnEnemyAttack(world, 1, fxFromInt(100), fxFromInt(100), AIMED, isBoss, CONTENT_REGISTRY, isBossAdd);
    const b = world.pools.enemyBullets.find((x) => x.active);
    expect(b).toBeDefined();
    return b!.vx;
  }

  it('is inert without an echo (W1) and only redirects non-boss, non-boss-add aimed volleys to a closer echo', () => {
    const world = makeWorld();
    const p = world.players[0];
    p.x = fxFromInt(200);
    p.y = fxFromInt(300);
    expect(p.echoTicks).toBe(0);
    expect(aimVx(world, false, false)).toBeGreaterThan(0);
    p.echoTicks = 30;
    p.echoX = fxFromInt(100);
    p.echoY = fxFromInt(250);
    expect(aimVx(world, false, false)).toBe(0);
    expect(aimVx(world, true, false)).toBeGreaterThan(0);
    expect(aimVx(world, false, true)).toBeGreaterThan(0);
    // An echo farther from the muzzle than the pilot is ignored.
    p.echoX = fxFromInt(300);
    p.echoY = fxFromInt(400);
    expect(aimVx(world, false, false)).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* Context helpers (live + standalone)                                 */
/* ------------------------------------------------------------------ */

const CONTEXTS: readonly (readonly [string, (w: WorldState) => V07ShotEmitterContext])[] = [
  ['live', (w) => getLiveOverhaulContext(w, CONTENT_REGISTRY)],
  ['standalone', (w) => getOverhaulContext(w, TABLES)],
];

describe.each(CONTEXTS)('Refit v2 context helpers (%s context)', (_label, makeCtx) => {
  it('jamEnemy / markEnemy / isMarkedBy route to the shared JAM and MARK state', () => {
    const world = makeWorld('coop');
    const ctx = makeCtx(world);
    const [p0, p1] = world.players;
    const e = enemy(world, 135, 120);
    expect(ctx.jamEnemy(p0, e, 30, 0)).toBe(true);
    expect([enemyJammedAt(e, world.tick), e.jamScaleBps]).toEqual([true, 0]);
    ctx.markEnemy(p1, e, 20);
    expect([ctx.isMarkedBy(p0, e), ctx.isMarkedBy(p1, e)]).toEqual([false, true]);
    world.tick += 20;
    expect(ctx.isMarkedBy(p1, e)).toBe(false);
  });

  it('reflectOrdnance cuts the round and fires a non-boss child back at its live launcher', () => {
    const world = makeWorld();
    const ctx = makeCtx(world);
    const p = world.players[0];
    const launcher = enemy(world, 135, 60);
    const b = bullet(world, 135, 200, 'missile');
    b.sourceEnemyUid = launcher.uid;
    const shot = ctx.reflectOrdnance(p, b, 900)!;
    expect(shot).not.toBeNull();
    expect(b.active).toBe(false);
    expect([shot.genDepth, shot.isShrapnel, shot.damageSub]).toEqual([1, true, 900]);
    expect(shot.vx).toBe(0);
    expect(shot.vy).toBe(-REFLECT_SPEED_FX);
    expect(ctx.reflectOrdnance(p, bullet(world, 10, 10, 'none'), 900)).toBeNull();
    const orphan = bullet(world, 200, 200, 'mine');
    orphan.sourceEnemyUid = 999_999;
    expect(ctx.reflectOrdnance(p, orphan, 900)!.vy).toBe(-REFLECT_SPEED_FX);
  });

  it('damageSegment hits each flagged target once along the segment and cuts ordnance on ORDNANCE', () => {
    const world = makeWorld();
    const ctx = makeCtx(world);
    const p = world.players[0];
    const air = enemy(world, 135, 100, 'air');
    const ground = enemy(world, 135, 140, 'ground');
    const off = enemy(world, 200, 120, 'air');
    const part = bossPart(world, 135, 60);
    const ord = bullet(world, 136, 180, 'missile');
    const std = bullet(world, 134, 170, 'none');
    const x0 = fxFromInt(135);
    const hits = ctx.damageSegment(p, x0, fxFromInt(300), x0, fxFromInt(40), 1_024, 500, SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND | SEGMENT_FLAG.ORDNANCE);
    expect(hits).toBe(2);
    expect([air.hpSub, ground.hpSub, off.hpSub, part.hpSub]).toEqual([99_500, 99_500, 100_000, 1_000_000]);
    expect([ord.active, std.active]).toEqual([false, true]);
    expect(ctx.damageSegment(p, x0, fxFromInt(300), x0, fxFromInt(40), 1_024, 500, SEGMENT_FLAG.AIR)).toBe(1);
    expect(ctx.damageSegment(p, x0, fxFromInt(300), x0, fxFromInt(40), 1_024, 500, SEGMENT_FLAG.BOSS_PARTS)).toBe(1);
    expect(part.hpSub).toBeLessThan(1_000_000);
  });

  it('findEnemyNear returns the nearest live target (boss parts only on request); nearestOrdnanceToAnyPilot scans Alive pilots', () => {
    const world = makeWorld();
    const ctx = makeCtx(world);
    const part = bossPart(world, 135, 100);
    const far = enemy(world, 135, 40);
    expect(ctx.findEnemyNear(fxFromInt(135), fxFromInt(110), 0, false)).toBe(far);
    expect(ctx.findEnemyNear(fxFromInt(135), fxFromInt(110), 0, true)).toBe(part);
    expect(ctx.findEnemyNear(fxFromInt(135), fxFromInt(110), fxFromInt(20), false)).toBeNull();
    const near = bullet(world, 135, 280, 'mine');
    bullet(world, 135, 100, 'missile');
    bullet(world, 135, 295, 'none');
    expect(ctx.nearestOrdnanceToAnyPilot(fxFromInt(40))).toBe(near);
    expect(ctx.nearestOrdnanceToAnyPilot(fxFromInt(10))).toBeNull();
    world.players[0].status = 'SittingOut';
    expect(ctx.nearestOrdnanceToAnyPilot(fxFromInt(40))).toBeNull();
  });

  it('orbiters can circle another pilot or the pilots’ midpoint at a per-tick radius override', () => {
    const world = makeWorld('coop');
    const ctx = makeCtx(world);
    const [p0, p1] = world.players;
    p0.x = fxFromInt(100);
    p1.x = fxFromInt(200);
    const orb = spawnOrbiter(ctx, p0, fxFromInt(24), 16, 300, 600, false, 0)!;
    expect(orb.orbitCenterPilot).toBe(ORBIT_CENTER.OWNER);
    const dist = (cx: number, cy: number): number => Math.round(Math.hypot(orb.x - cx, orb.y - cy) / PX);
    syncOrStepPilotOrbiters(ctx, p0, null);
    expect(dist(p0.x, p0.y)).toBe(24);
    orb.orbitCenterPilot = ORBIT_CENTER.MIDPOINT;
    syncOrStepPilotOrbiters(ctx, p0, null, fxFromInt(40));
    expect(dist(fxFromInt(150), p0.y)).toBe(40);
    orb.orbitCenterPilot = 1;
    syncOrStepPilotOrbiters(ctx, p0, null);
    expect(dist(p1.x, p1.y)).toBe(24);
    p1.status = 'SittingOut';
    syncOrStepPilotOrbiters(ctx, p0, null);
    expect(dist(p0.x, p0.y)).toBe(24);
  });
});

/* ------------------------------------------------------------------ */
/* Schema v10                                                          */
/* ------------------------------------------------------------------ */

describe('Roster v2 sim schema v10 (Wing-Pods & Chakram)', () => {
  it('bumps both schema versions to 10 with inert defaults', () => {
    expect(SIM_SCHEMA_VERSION).toBe(10);
    expect(V07_SIM_SCHEMA_VERSION).toBe(10);
    const world = makeWorld();
    expect(world.schemaVersion).toBe(10);
    const p = world.players[0];
    expect([p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([0, 0]);
    expect(p.overhaulRegs).toEqual(new Array(OVERHAUL_REG_COUNT).fill(0));
    expect([p.echoTicks, p.stasisGauge, p.stasisActive, p.wingmanActive, p.wingmanEnemyId, p.hijackCooldownTicks]).toEqual([0, 0, false, false, '', 0]);
    const e = world.pools.enemies[0]!;
    expect([e.jamUntilTick, e.jamScaleBps, e.jamImmuneUntilTick, e.markMask, e.markUntilTick0, e.markUntilTick1]).toEqual([0, BPS_ONE, 0, 0, 0, 0]);
    expect(world.slowFields.every((f) => !f.active)).toBe(true);
  });

  it('round-trips every new field through serialize / deserialize and folds each into the state hash', () => {
    const world = makeWorld('coop');
    const p = world.players[1];
    p.focused = true;
    p.focusHeldTicks = 12;
    p.focusPhysicalStreakTicks = 12;
    world.players[0].focusCoastTicks = 5;
    p.stillTicks = 4;
    p.moveDirX = -1;
    p.steerBps = -2_400;
    p.overhaulRegs[3] = 77;
    p.echoX = 1;
    p.echoY = 2;
    p.echoTicks = 3;
    p.echoCooldownTicks = 4;
    p.stasisGauge = 5;
    p.stasisActive = true;
    p.wingmanActive = true;
    p.wingmanEnemyId = 'enemy_infantry_squad';
    p.wingmanX = 6;
    p.wingmanY = 7;
    p.wingmanTicks = 8;
    p.wingmanFireTimer = 9;
    p.wingmanPhase = 10;
    p.hijackCooldownTicks = 11;
    const e = enemy(world, 100, 100);
    jamEnemy(world, e, 40, 5_000);
    markEnemy(world, e, 1, 50);
    pushSlowField(world, SLOW_FIELD_KIND.SEGMENT, 1, 2, 3, 4, 5, 6_000, 1);
    const shotIdx = allocPlayerShot(world);
    world.pools.playerShots[shotIdx]!.firedFocused = true;
    world.pools.playerShots[shotIdx]!.orbitCenterPilot = 2;
    const hash = computeStateHash(world);
    const copy = deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(world))));
    expect(computeStateHash(copy)).toBe(hash);
    expect(copy.players[1]).toEqual(world.players[1]);
    expect(copy.pools.enemies[world.pools.enemies.indexOf(e)]).toEqual(e);
    expect(copy.slowFields).toEqual(world.slowFields);
    expect(copy.pools.playerShots[shotIdx]!.firedFocused).toBe(true);
    expect(copy.pools.playerShots[shotIdx]!.orbitCenterPilot).toBe(2);
    for (const mutate of [
      (w: WorldState) => (w.players[1].focusPhysicalStreakTicks += 1),
      (w: WorldState) => (w.players[0].focusCoastTicks += 1),
      (w: WorldState) => (w.players[1].overhaulRegs[3] = 78),
      (w: WorldState) => (w.players[1].steerBps += 1),
      (w: WorldState) => (w.players[1].wingmanEnemyId = 'enemy_light_tank'),
      (w: WorldState) => (w.pools.enemies[world.pools.enemies.indexOf(e)]!.markUntilTick1 += 1),
      (w: WorldState) => (w.slowFields[0]!.scaleBps += 1),
      (w: WorldState) => (w.pools.playerShots[shotIdx]!.firedFocused = false),
      (w: WorldState) => (w.pools.playerShots[shotIdx]!.orbitCenterPilot = 1),
    ]) {
      const m = deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(world))));
      mutate(m);
      expect(computeStateHash(m)).not.toBe(hash);
    }
  });

  it('sector reset clears per-sector Overhaul state but keeps the run build', () => {
    const world = makeWorld();
    const p = world.players[0];
    p.upgradeMask = 0b11;
    p.overhaulRegs[0] = 5;
    p.focusHeldTicks = 9;
    p.focusPhysicalStreakTicks = 9;
    p.focusCoastTicks = 5;
    p.stillTicks = 9;
    p.steerBps = 4_000;
    p.echoTicks = 30;
    p.wingmanActive = true;
    p.wingmanEnemyId = 'enemy_infantry_squad';
    p.stasisActive = true;
    resetPilotOverhaulSectorState(p);
    expect([p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([0, 0]);
    expect(p.overhaulRegs).toEqual(new Array(OVERHAUL_REG_COUNT).fill(0));
    expect([p.focusHeldTicks, p.stillTicks, p.steerBps, p.echoTicks, p.wingmanActive, p.wingmanEnemyId, p.stasisActive]).toEqual([
      0, 0, 0, 0, false, '', false,
    ]);
    expect(p.upgradeMask).toBe(0b11);
  });
});
