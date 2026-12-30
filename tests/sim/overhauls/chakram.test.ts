/**
 * Roster v2 Seat W2B — KX-6 Cobalt Glaive (`wpn_chakram`) comprehensive simulation & Overhaul suite:
 *   1. Value-level twin parity with `@content/weaponPlanes` (`CHAKRAM_CATCH_*`).
 *   2. Base weapon: two-phase boomerang flight (`0 → 1 → 2`), exact 45% / 55% split, cold Lv 1–6 delivered
 *      DPS (`180 / 280 / 414 / 576 / 780 / 1_056 HP/s`) & 5/5 Tempo ceiling (`248..1_452 HP/s`), D-023 focus
 *      invariance, zero enemy-homing, pure committed return to apex position, and `kinetic_catch` (Capacitor +
 *      Score + 12t cooldown + 120t Kinetic Tempo + D-049 i-frame gate).
 *   3. All 9 Overhaul cards across `SAWLANCE` (FOCUS), `SLINGSHOT` (FLIGHT) and `AEGIS` (ROLE).
 *   4. Boss calibration: declared floor / peak & live `stepWorld` realized boss DPS in `[1.00×, 1.60×]` for
 *      all 12 legal 5-pick end builds in both unfocused and focused states (floor & peak) plus strafing motion.
 *   5. Two-run co-op determinism check across every family.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId, type WeaponLevel } from '@content/types';
import {
  CHAKRAM_CATCH_CAP_RAW as CONTENT_CATCH_CAP_RAW,
  CHAKRAM_CATCH_COOLDOWN_TICKS as CONTENT_CATCH_COOLDOWN_TICKS,
  CHAKRAM_CATCH_RADIUS_FX as CONTENT_CATCH_RADIUS_FX,
  CHAKRAM_CATCH_SCORE as CONTENT_CATCH_SCORE,
  CHAKRAM_CATCH_SPEED_BPS as CONTENT_CATCH_SPEED_BPS,
  CHAKRAM_CATCH_SURGE_TICKS as CONTENT_CATCH_SURGE_TICKS,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS as CONTENT_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_DECAY_STEP_TICKS as CONTENT_TEMPO_DECAY_STEP_TICKS,
  CHAKRAM_TEMPO_DMG_PER_STACK_BPS as CONTENT_TEMPO_DMG_PER_STACK_BPS,
  CHAKRAM_TEMPO_MAX_STACKS as CONTENT_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_SPEED_PER_STACK_BPS as CONTENT_TEMPO_SPEED_PER_STACK_BPS,
} from '@content/weaponPlanes';
import {
  capstoneCount,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  isLegalUpgradeMask,
  nextUpgradeInFamily,
} from '@content/weaponUpgrades';
import {
  BPS_ONE,
  CHAKRAM_CATCH_CAP_RAW,
  CHAKRAM_CATCH_COOLDOWN_TICKS,
  CHAKRAM_CATCH_RADIUS_FX,
  CHAKRAM_CATCH_SCORE,
  CHAKRAM_CATCH_SPEED_BPS,
  CHAKRAM_CATCH_SURGE_TICKS,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_DECAY_STEP_TICKS,
  CHAKRAM_TEMPO_DMG_PER_STACK_BPS,
  CHAKRAM_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_SPEED_PER_STACK_BPS,
  SYS_FLAG,
} from '@sim/constants';
import { ANGLE_DOWN, ANGLE_UP, fxFromInt } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import {
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  allocPlayerShot,
  slowFieldScaleAt,
  type EnemyBulletSlot,
  type EnemySlot,
} from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { computeSortieMultiplierBps } from '@sim/systems/economy';
import {
  ANCHOR_STATE,
  FLAMER_BEHAVIOR,
  SHOT_BEHAVIOR,
  overhaulBossFloorTargetBps,
  overhaulBossHitScaleBps,
  overhaulBossPeakTargetBps,
  type V07ShotSlotView,
  type V07WeaponTables,
} from '@sim/systems/weapons/index';
import {
  CHAKRAM_BASE_RETURN_SPEED_FX,
  CHAKRAM_BASE_RETURN_TURN_ANG,
  CHAKRAM_BEHAVIOR,
  CHAKRAM_GUILLOTINE_CLASS,
  CHAKRAM_MIN_RETURN_CATCH_TICKS,
  CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS,
  CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS,
  CHAKRAM_OUTBOUND_DMG_BPS,
  CHAKRAM_REG,
  CHAKRAM_RETURN_COMMIT_DY_FX,
  CHAKRAM_RETURN_DMG_BPS,
  chakramTempoCadenceBps,
  chakramTempoDamageBps,
  computeReturnSpeedFx,
  isCoreDisc,
} from '@sim/systems/weapons/chakram';
import { createV07WorldInit } from '../helpers/worldInit';
import { createTestRegistry } from '../helpers/testRegistry';

const PX = 256;

const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss1',
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusScore: 100,
  clearXpReward: 50,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
const QUIET: ContentRegistry = createTestRegistry({
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
});
const TABLES = QUIET as unknown as V07WeaponTables;

/** Ranks I..`rank` of family `f` (`0` sawlance, `1` slingshot, `2` aegis). */
const fam = (f: number, rank: number): number => ((1 << rank) - 1) << (f * 3);

const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;

function makeWorld(
  mask: number,
  opts: {
    coop?: boolean;
    partnerWeapon?: WeaponId;
    partnerMask?: number;
    level?: WeaponLevel;
    xPx?: number;
    yPx?: number;
    partnerXPx?: number;
    partnerYPx?: number;
    iFrames?: number;
    shieldCharges?: number;
  } = {},
): WorldState {
  const coop = opts.coop === true;
  const init = createV07WorldInit({
    seed: 19,
    sectorId: 'sec_1_emerald_foothills',
    mode: coop ? 'coop' : 'solo',
    weapons: coop ? ['wpn_chakram', opts.partnerWeapon ?? 'wpn_chakram'] : ['wpn_chakram', null],
    startWeaponLevel: opts.level ?? 6,
    registry: QUIET,
  });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(opts.xPx ?? 135);
  p.y = p.prevY = fxFromInt(opts.yPx ?? 330);
  p.iFrames = opts.iFrames ?? 100_000;
  if (opts.shieldCharges !== undefined) p.shieldCharges = opts.shieldCharges;
  if (coop) {
    const q = world.players[1];
    q.upgradeMask = opts.partnerMask ?? 0;
    q.x = q.prevX = fxFromInt(opts.partnerXPx ?? 200);
    q.y = q.prevY = fxFromInt(opts.partnerYPx ?? 330);
    q.iFrames = opts.iFrames ?? 100_000;
    if (opts.shieldCharges !== undefined) q.shieldCharges = opts.shieldCharges;
  }
  return world;
}

function spawnEnemy(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: { layer?: 'air' | 'ground'; radiusPx?: number; bossPart?: boolean; armorBps?: number; hpSub?: number } = {},
): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]! as EnemySlot;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = opts.layer ?? 'air';
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(xPx);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = opts.hpSub ?? 2_000_000_000;
  e.radiusFx = fxFromInt(opts.radiusPx ?? 10);
  e.attackTimers.length = 0;
  e.shutterOpen = true;
  e.armorBps = opts.armorBps ?? 0;
  if (opts.bossPart === true) e.bossPartId = 'boss_s1_colossus_turret_fl';
  return e;
}

function spawnBullet(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: { kind?: 'missile' | 'none'; sourceEnemyUid?: number; vy?: number } = {},
): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = opts.vy ?? 0;
  b.radiusFx = 768;
  b.maxAgeTicks = 100_000;
  b.ordnanceKind = opts.kind ?? 'missile';
  b.sourceEnemyUid = opts.sourceEnemyUid ?? -1;
  b.hpSub = b.maxHpSub = 1_000_000;
  return b;
}

function ownShots(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return (world.pools.playerShots as unknown as V07ShotSlotView[]).filter((s) => s.active && s.pilot === pilot);
}

function ownDiscs(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return ownShots(world, pilot).filter(
    (s) => s.shotBehavior === SHOT_BEHAVIOR.STANDARD && s.genDepth === 0 && !s.isShrapnel && !s.isInterceptor,
  );
}

function ownAnchors(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return ownShots(world, pilot).filter(
    (s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED,
  );
}

function ownOrbiters(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return ownShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
}

function offsetAng(s: V07ShotSlotView): number {
  let d = (s.angleAng - ANGLE_UP) & 1023;
  if (d >= 512) d -= 1024;
  return d;
}

function makeReturningDisc(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: {
    pilot?: 0 | 1;
    mask?: number;
    damageSub?: number;
    radiusFx?: number;
    ricochetRemaining?: number;
    returnTicks?: number;
    madeContact?: boolean;
    shotClass?: number;
  } = {},
): V07ShotSlotView {
  const pilot = opts.pilot ?? 0;
  const p = world.players[pilot];
  const shot = world.pools.playerShots[allocPlayerShot(world)]! as V07ShotSlotView;
  shot.active = true;
  shot.pilot = pilot;
  shot.weaponId = 'wpn_chakram';
  shot.weaponLevel = p.weaponLevel;
  shot.upgradeMask = opts.mask ?? p.upgradeMask;
  shot.shotBehavior = SHOT_BEHAVIOR.STANDARD;
  shot.genDepth = 0;
  shot.shotClass = opts.shotClass ?? 1;
  shot.x = shot.prevX = shot.originX = fxFromInt(xPx);
  shot.y = shot.prevY = shot.originY = fxFromInt(yPx);
  shot.angleAng = ANGLE_DOWN;
  shot.vx = 0;
  shot.vy = CHAKRAM_BASE_RETURN_SPEED_FX;
  shot.radiusFx = opts.radiusFx ?? 1_792;
  shot.damageSub = opts.damageSub ?? 3_600;
  shot.pierceRemaining = opts.madeContact === false ? 99 : 98;
  shot.maxAgeTicks = 200;
  shot.returnPhase = 2;
  shot.apexTicks = opts.returnTicks ?? CHAKRAM_MIN_RETURN_CATCH_TICKS;
  shot.ricochetRemaining = opts.ricochetRemaining ?? 0;
  return shot;
}

function legalEndBuilds(): number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let f = 0; f < 3; f++) {
      const card = nextUpgradeInFamily('wpn_chakram', f, mask);
      if (card === null || (card.isCapstone && capstoneCount(mask) >= 1)) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, 5);
  return [...out];
}

/** Realized boss-part damage over 300 measured ticks (after 120 warmup ticks so hover & catches reach steady state). */
function bossDamage(
  mask: number,
  distPx: number,
  focused: boolean,
  opts: {
    dxPx?: number;
    level?: WeaponLevel;
    extraInput?: number;
    warmupTicks?: number;
    measureTicks?: number;
    maintainTempoStacks?: number;
  } = {},
): number {
  const dxPx = opts.dxPx ?? 0;
  const warmup = opts.warmupTicks ?? 120;
  const measure = opts.measureTicks ?? 300;
  const world = makeWorld(mask, { level: opts.level ?? 6, yPx: 346 });
  const p = world.players[0];
  const px = p.x;
  const py = p.y;
  const part = spawnEnemy(world, 135 + dxPx, 346 - distPx, { radiusPx: 20, bossPart: true });
  const ex = part.x;
  const ey = part.y;
  let measured = 0;
  const input = (focused ? FOCUS : FIRE) | (opts.extraInput ?? 0);
  for (let t = 0; t < warmup + measure; t++) {
    if (opts.maintainTempoStacks !== undefined) {
      p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = opts.maintainTempoStacks;
      p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = opts.maintainTempoStacks > 0 ? CHAKRAM_CATCH_SURGE_TICKS : 0;
    }
    const before = part.hpSub;
    stepWorld(world, input, 0, QUIET);
    if (t >= warmup) measured += before - part.hpSub;
    part.x = ex;
    part.y = ey;
    part.vx = 0;
    part.vy = 0;
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = px;
    p.y = py;
  }
  return measured;
}

/* ------------------------------------------------------------------ */
/* 1. Content & Value-Twin Parity                                      */
/* ------------------------------------------------------------------ */

describe('value-level twin parity with @content/weaponPlanes and @sim/constants', () => {
  it('matches every CHAKRAM_CATCH_* and CHAKRAM_TEMPO_* tuning constant across the @sim/constants and @content/weaponPlanes twins', () => {
    expect(CHAKRAM_CATCH_RADIUS_FX).toBe(4_608);
    expect(CHAKRAM_CATCH_RADIUS_FX).toBe(CONTENT_CATCH_RADIUS_FX);
    expect(CHAKRAM_CATCH_CAP_RAW).toBe(CONTENT_CATCH_CAP_RAW);
    expect(CHAKRAM_CATCH_SCORE).toBe(CONTENT_CATCH_SCORE);
    expect(CHAKRAM_CATCH_COOLDOWN_TICKS).toBe(CONTENT_CATCH_COOLDOWN_TICKS);
    expect(CHAKRAM_CATCH_SURGE_TICKS).toBe(120);
    expect(CHAKRAM_CATCH_SURGE_TICKS).toBe(CONTENT_CATCH_SURGE_TICKS);
    expect(CHAKRAM_CATCH_SPEED_BPS).toBe(CONTENT_CATCH_SPEED_BPS);
    expect(CHAKRAM_TEMPO_MAX_STACKS).toBe(CONTENT_TEMPO_MAX_STACKS);
    expect(CHAKRAM_TEMPO_DMG_PER_STACK_BPS).toBe(500);
    expect(CHAKRAM_TEMPO_DMG_PER_STACK_BPS).toBe(CONTENT_TEMPO_DMG_PER_STACK_BPS);
    expect(CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS).toBe(200);
    expect(CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS).toBe(CONTENT_TEMPO_CADENCE_PER_STACK_BPS);
    expect(CHAKRAM_TEMPO_SPEED_PER_STACK_BPS).toBe(CONTENT_TEMPO_SPEED_PER_STACK_BPS);
    expect(CHAKRAM_TEMPO_DECAY_STEP_TICKS).toBe(24);
    expect(CHAKRAM_TEMPO_DECAY_STEP_TICKS).toBe(CONTENT_TEMPO_DECAY_STEP_TICKS);
    expect(CHAKRAM_BASE_RETURN_TURN_ANG).toBe(0);
    expect(CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS).toBe(18);
    expect(CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS).toBe(30);
    expect(CHAKRAM_OUTBOUND_DMG_BPS + CHAKRAM_RETURN_DMG_BPS).toBe(BPS_ONE);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Base Weapon: Committed Return, 45/55 DPS & Strict Kinetic Tempo  */
/* ------------------------------------------------------------------ */

describe('base wpn_chakram — pure committed return, 45/55 DPS, zero homing, core-only Kinetic Tempo', () => {
  it('D-023: base focused and unfocused volleys are identical and mask=0 bossVolleyExpectation ignores focused', () => {
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const wFree = makeWorld(0, { level });
      const wFocus = makeWorld(0, { level });
      stepWorld(wFree, FIRE, 0, QUIET);
      stepWorld(wFocus, FOCUS, 0, QUIET);
      const free = ownDiscs(wFree);
      const foc = ownDiscs(wFocus);
      expect(foc.length).toBe(free.length);
      for (let i = 0; i < free.length; i++) {
        expect(foc[i]!.angleAng).toBe(free[i]!.angleAng);
        expect(foc[i]!.vx).toBe(free[i]!.vx);
        expect(foc[i]!.vy).toBe(free[i]!.vy);
        expect(foc[i]!.damageSub).toBe(free[i]!.damageSub);
      }
      const tierDef = getWeaponTier(QUIET.weapons.wpn_chakram, level);
      const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135), ty: fxFromInt(346 - 80), tr: fxFromInt(20) };
      const eFree = CHAKRAM_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, level, 0, geo, false);
      const eFocus = CHAKRAM_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, level, 0, geo, true);
      expect(eFree).toBeGreaterThan(0);
      expect(eFocus).toBe(eFree);
    }
  });

  it('cold 0/5 Tempo delivers exact 180..1,056 HP/s; holding a tight lane catches returning core blades cleanly up to 5/5 Tempo (1.375× = 248..1,452 HP/s)', () => {
    const expectedColdHpPerSec: Record<WeaponLevel, number> = {
      1: 180,
      2: 280,
      3: 414,
      4: 576,
      5: 780,
      6: 1_056,
    };

    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const tierDef = getWeaponTier(QUIET.weapons.wpn_chakram, level);
      // 1. Verify exact integer 45% + 55% = 100% per emitter at 0/5 cold Tempo via hitDamageSub.
      const wUnit = makeWorld(0, { level });
      const ctx = getLiveOverhaulContext(wUnit, QUIET);
      const p = wUnit.players[0];
      const dummy = spawnEnemy(wUnit, 135, 250);
      let volleyDeliveredSub = 0;
      for (const em of tierDef.emitters) {
        const disc = makeReturningDisc(wUnit, 135, 250, { damageSub: em.damageSub, shotClass: em.shotClass ?? 1 });
        disc.returnPhase = 0;
        const outDmg = CHAKRAM_BEHAVIOR.hitDamageSub(ctx, p, disc, dummy, em.damageSub);
        disc.returnPhase = 2;
        const retDmg = CHAKRAM_BEHAVIOR.hitDamageSub(ctx, p, disc, dummy, em.damageSub);
        expect(outDmg + retDmg, `Lv${level} emitter exact sum`).toBe(em.damageSub);
        volleyDeliveredSub += (outDmg + retDmg) * em.count;
      }
      const coldDpsHp = (volleyDeliveredSub * 60) / (tierDef.cooldownTicks * 100);
      expect(coldDpsHp, `Lv${level} cold analytical DPS`).toBe(expectedColdHpPerSec[level]);

      // 2. Cold 0/5 live DPS check (pinned cold): matches exact 180..1,056 HP/s at every tier.
      const coldDealt5s = bossDamage(0, 45, false, { level, warmupTicks: 180, measureTicks: 300, maintainTempoStacks: 0 });
      expect(Math.abs(coldDealt5s / 500 - expectedColdHpPerSec[level]) / expectedColdHpPerSec[level], `Lv${level} cold live DPS`).toBeLessThan(0.04);

      // 3. Tight-lane hold: pilot fires on lane with zero cheats -> returning core blades fly straight back to
      //    the apex position, get caught cleanly, climb from 0/5 to 5/5 Tempo, and sustain 1.375× DPS!
      const wHold = makeWorld(0, { level, xPx: 135, yPx: 330 });
      const hp = wHold.players[0];
      const hTarget = spawnEnemy(wHold, 135, 100, { radiusPx: 120, bossPart: true });
      const hEx = hTarget.x;
      const hEy = hTarget.y;
      let holdMeasured = 0;
      let maxTempoSeen = 0;
      let holdCatches = 0;
      for (let t = 0; t < 480; t++) {
        const before = hTarget.hpSub;
        stepWorld(wHold, FIRE, 0, QUIET);
        if (getEvents(wHold.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'chakram_catch')) {
          holdCatches += 1;
        }
        maxTempoSeen = Math.max(maxTempoSeen, hp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]!);
        if (t >= 180) holdMeasured += before - hTarget.hpSub;
        hTarget.x = hEx;
        hTarget.y = hEy;
        hTarget.vx = 0;
        hTarget.vy = 0;
        hTarget.active = true;
        hTarget.hpSub = 2_000_000_000;
      }
      expect(holdCatches, `Lv${level} tight lane catches core blades`).toBeGreaterThanOrEqual(20);
      expect(maxTempoSeen, `Lv${level} tight lane climbs to 5/5 Tempo`).toBe(5);
      const hotDpsHp = holdMeasured / 500;
      const expectedHot = (expectedColdHpPerSec[level] * chakramTempoDamageBps(5) * (BPS_ONE + chakramTempoCadenceBps(5))) / (BPS_ONE * BPS_ONE);
      expect(Math.abs(hotDpsHp - expectedHot) / expectedHot, `Lv${level} 5/5 Tempo near 1.375× (${hotDpsHp.toFixed(1)} vs ${expectedHot.toFixed(1)})`).toBeLessThan(0.05);
      if (level === 6) {
        // Lv 6 5/5 Tempo (~1,452 HP/s) outperforms every other full-screen plane (Spread 1,422.6).
        expect(hotDpsHp).toBeGreaterThan(1_423);
      }
    }
  });

  it('committed return locks straight onto (plane.x, plane.y) at apex (0 px off-axis offset), leaves podAimAng untouched, and big lateral dodges drop Tempo while slicing enemies behind the pilot', () => {
    // 1. Live apex lock across center, left/right walls, and active strafing: return line always projects straight to planeXAtTurn!
    const launchAndMeasureReturnX = (xPx: number, steerInput: number): { returnTargetX: number; planeXAtTurn: number } => {
      const w = makeWorld(0, { level: 1, xPx, yPx: 330 });
      const p = w.players[0];
      expect(p.podAimAng[0]).toBe(ANGLE_UP);
      stepWorld(w, FIRE | steerInput, 0, QUIET);
      const disc = ownDiscs(w)[0]!;
      let planeXAtTurn = p.x;
      for (let t = 0; t < 40 && disc.returnPhase < 2; t++) {
        p.x = fxFromInt(xPx); // hold plane X pinned while building steerBps
        stepWorld(w, steerInput, 0, QUIET);
        if (disc.returnPhase === 2) planeXAtTurn = p.x;
      }
      expect(disc.returnPhase).toBe(2);
      expect(p.podAimAng[0]).toBe(ANGLE_UP);
      const dy = p.y - disc.y;
      const projectedX = disc.x + Math.round((disc.vx * dy) / Math.max(1, disc.vy));
      return { returnTargetX: projectedX, planeXAtTurn };
    };

    for (const [xPx, steer] of [
      [135, 0],
      [135, INPUT_BIT.RIGHT],
      [135, INPUT_BIT.LEFT],
      [30, INPUT_BIT.LEFT],
      [240, INPUT_BIT.RIGHT],
    ] as const) {
      const res = launchAndMeasureReturnX(xPx, steer);
      expect(Math.abs(res.returnTargetX - res.planeXAtTurn), `x=${xPx} steer=${steer}`).toBeLessThanOrEqual(2 * PX);
    }

    // 2. Emergent backward-slice tech: fire straight up, wait until apex locks onto x=135, then dodge hard RIGHT
    //    (> 28 px away) -> returning disc misses pilot (-1 Tempo), sails straight through (135, 330), and slices an
    //    enemy behind the pilot at (135, 352)!
    const wBack = makeWorld(0, { level: 1, xPx: 135, yPx: 310, iFrames: 0, shieldCharges: 0 });
    const bp = wBack.players[0];
    bp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 2;
    bp.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = CHAKRAM_CATCH_SURGE_TICKS;
    const behindEnemy = spawnEnemy(wBack, 135, 344, { radiusPx: 10, hpSub: 100_000 });
    stepWorld(wBack, FIRE, 0, QUIET);
    const bDisc = ownDiscs(wBack)[0]!;
    for (let t = 0; t < 40 && bDisc.returnPhase < 2; t++) {
      behindEnemy.x = fxFromInt(135);
      behindEnemy.y = fxFromInt(344);
      stepWorld(wBack, 0, 0, QUIET);
    }
    expect(bDisc.returnPhase).toBe(2);
    for (let t = 0; t < 80 && bDisc.active; t++) {
      behindEnemy.x = fxFromInt(135);
      behindEnemy.y = fxFromInt(344);
      stepWorld(wBack, INPUT_BIT.RIGHT, 0, QUIET);
    }
    expect(bDisc.active).toBe(false);
    expect(behindEnemy.hpSub, 'uncaught returning disc slices enemy behind pilot').toBeLessThan(100_000);
    expect(bp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], 'big lateral dodge drops Tempo 2 -> 1').toBe(1);
  });

  it('one-pass pure ballistic return (0 Ang/t base homing, zero U-turns) drops missed core blades and immediately penalizes -1 Tempo', () => {
    const world = makeWorld(0, { level: 1, xPx: 135, yPx: 330, iFrames: 0, shieldCharges: 0 });
    const p = world.players[0];
    p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
    p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = CHAKRAM_CATCH_SURGE_TICKS;

    stepWorld(world, FIRE, 0, QUIET);
    const disc = ownDiscs(world)[0]!;

    for (let t = 0; t < 40 && disc.returnPhase < 2; t++) {
      stepWorld(world, 0, 0, QUIET);
    }
    expect(disc.returnPhase).toBe(2);

    const lockedVx = disc.vx;
    const lockedVy = disc.vy;
    let sawMissProc = false;
    // Dodge left while disc returns -> base has 0 Ang/t homing, so vx/vy stay 100% locked across the entire return!
    for (let t = 0; t < 120 && disc.active; t++) {
      stepWorld(world, INPUT_BIT.LEFT, 0, QUIET);
      if (disc.active) {
        expect(disc.vy).toBeGreaterThan(0);
        expect(disc.vx).toBe(lockedVx);
        expect(disc.vy).toBe(lockedVy);
      }
      if (getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'chakram_miss')) {
        sawMissProc = true;
      }
    }
    expect(disc.active).toBe(false);
    expect(sawMissProc).toBe(true);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(2);
  });

  it('flies outbound (0) → apex hover (1) → committed return (2) → caught on lane, with ZERO enemy-homing', () => {
    const world = makeWorld(0, { level: 1, xPx: 135, yPx: 330, iFrames: 0, shieldCharges: 0 });
    const p = world.players[0];
    // Place an enemy 75 px to the right; disc must NEVER steer toward it on outbound OR return!
    const flankEnemy = spawnEnemy(world, 210, 220, { radiusPx: 10 });
    stepWorld(world, FIRE, 0, QUIET);
    const disc = ownDiscs(world)[0]!;
    expect(disc.returnPhase).toBe(0);
    expect(disc.vx).toBe(0);
    expect(disc.vy).toBe(-2_816);

    let sawApex = false;
    let sawReturn = false;
    let caught = false;
    for (let t = 0; t < 120; t++) {
      flankEnemy.x = fxFromInt(210);
      flankEnemy.y = fxFromInt(220);
      stepWorld(world, 0, 0, QUIET);
      if (disc.active) {
        expect(disc.x).toBeLessThan(fxFromInt(150));
        if (disc.returnPhase === 1) sawApex = true;
        if (disc.returnPhase === 2) sawReturn = true;
      } else {
        caught = true;
        break;
      }
    }
    expect(sawApex).toBe(true);
    expect(sawReturn).toBe(true);
    expect(caught).toBe(true);
    expect(flankEnemy.hpSub).toBe(flankEnemy.maxHpSub);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(1);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(CHAKRAM_CATCH_SURGE_TICKS);
  });

  it('core-only Tempo discipline: flank catches pay Cap/Score without granting/refreshing Tempo, flank drops never penalize Tempo, 18 px wingspan ring, 18t base grace & 30t Catch Chain grace', () => {
    const world = makeWorld(0, { level: 6, xPx: 135, yPx: 330, iFrames: 0, shieldCharges: 0 });
    const p = world.players[0];
    p.capacitorGauge = 0;
    const score0 = world.economy.score;

    // 1. Flank catch (shotClass = 2) within 18 px: deactivates, pays Cap + Score, but Tempo stays 0!
    const flank = makeReturningDisc(world, 135, 322, { shotClass: 2, madeContact: true });
    expect(isCoreDisc(flank)).toBe(false);
    stepWorld(world, 0, 0, QUIET);
    expect(flank.active).toBe(false);
    expect(world.economy.score - score0).toBe(CHAKRAM_CATCH_SCORE);
    expect(p.capacitorGauge).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(0);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(0);

    // 2. Flank catch does NOT refresh an existing Tempo hold timer either!
    p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
    p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 40;
    const flank3 = makeReturningDisc(world, 135, 322, { shotClass: 3, madeContact: false });
    stepWorld(world, 0, 0, QUIET);
    expect(flank3.active).toBe(false);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(3);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(39);

    // 3. Dropped flank disc (shotClass = 2) offscreen does NOT deduct Tempo!
    const droppedFlank = makeReturningDisc(world, 135, 370, { shotClass: 2 });
    stepWorld(world, 0, 0, QUIET);
    expect(droppedFlank.active).toBe(false);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(3);

    // 4. Wingspan-honest 18 px catch ring (4_608 Fx): 20 px away is NOT caught; 16 px away IS caught!
    const outsideRing = makeReturningDisc(world, 135 + 20, 322, { shotClass: 1 });
    stepWorld(world, 0, 0, QUIET);
    expect(outsideRing.active).toBe(true);
    outsideRing.active = false;

    const insideWing = makeReturningDisc(world, 135 + 16, 322, { shotClass: 1 });
    expect(isCoreDisc(insideWing)).toBe(true);
    stepWorld(world, 0, 0, QUIET);
    expect(insideWing.active).toBe(false);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(4);

    // 5. Base drop grace is 18t (0.3 s): drop at +10t is buffered; drop past 18t loses -1 (Twin Core rate-limited to 10t)!
    for (let t = 0; t < 10; t++) stepWorld(world, 0, 0, QUIET);
    makeReturningDisc(world, 135, 370, { shotClass: 1 });
    stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], 'Base 18t grace buffers drop at +11t').toBe(4);
    for (let t = 0; t < 7; t++) stepWorld(world, 0, 0, QUIET);
    // Drop Twin Core (2 core blades on the same tick at +19t): loses -1, rate-limited to 10t (NOT -2)!
    makeReturningDisc(world, 130, 370, { shotClass: 1 });
    makeReturningDisc(world, 140, 370, { shotClass: 1 });
    stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], 'Base grace expires at >= 18t and rate-limits Twin Core to -1').toBe(3);

    // 6. Catch Chain (SLINGSHOT II) grants 30t (0.5 s) drop grace: core drop at +25t is buffered, drop past 30t costs -1!
    const wChain = makeWorld(fam(1, 2), { level: 6, xPx: 135, yPx: 330, iFrames: 0, shieldCharges: 0 });
    const cp = wChain.players[0];
    cp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
    cp.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 180;
    makeReturningDisc(wChain, 135, 322, { shotClass: 1, mask: fam(1, 2) });
    stepWorld(wChain, 0, 0, QUIET);
    expect(cp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(4);
    for (let t = 0; t < 24; t++) stepWorld(wChain, 0, 0, QUIET);
    makeReturningDisc(wChain, 135, 370, { shotClass: 1, mask: fam(1, 2) });
    stepWorld(wChain, 0, 0, QUIET);
    expect(cp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], 'Catch Chain 30t grace buffers drop at +25t').toBe(4);
    for (let t = 0; t < 5; t++) stepWorld(wChain, 0, 0, QUIET);
    makeReturningDisc(wChain, 135, 370, { shotClass: 1, mask: fam(1, 2) });
    stepWorld(wChain, 0, 0, QUIET);
    expect(cp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], 'Catch Chain grace expires past 30t').toBe(3);
  });

  it('kinetic_catch: stacks Kinetic Tempo (0..5), pays Capacitor + Score on hit-discs, respects cooldowns & i-frame gate, and boosts throw speed/dmg', () => {
    const world = makeWorld(0, { level: 1, xPx: 135, yPx: 330, iFrames: 0, shieldCharges: 0 });
    const p = world.players[0];
    p.capacitorGauge = 0;
    const scoreBefore = world.economy.score;

    // 1st catch: pays Capacitor (+6_000) and Score (+250), sets Tempo 1/5 and 120t hold timer.
    makeReturningDisc(world, 135, 320);
    stepWorld(world, 0, 0, QUIET);
    expect(ownDiscs(world)).toHaveLength(0);
    expect(world.economy.score - scoreBefore).toBe(CHAKRAM_CATCH_SCORE);
    expect(p.capacitorGauge).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(1);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(CHAKRAM_CATCH_SURGE_TICKS);
    expect(getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'chakram_catch')).toBe(true);

    // At 1/5 Tempo, next throw launches at 104% speed (scaleBps(2_816, 10_400) = 2_928).
    stepWorld(world, FIRE, 0, QUIET);
    const disc1 = ownDiscs(world)[0]!;
    expect(disc1.vy).toBe(-2_928);
    disc1.active = false;

    // 2nd catch inside 10t/12t cooldown: refreshes hold timer, does NOT double-pay Score/Capacitor or double-stack Tempo!
    const scoreMid = world.economy.score;
    const capMid = p.capacitorGauge;
    makeReturningDisc(world, 135, 325);
    stepWorld(world, 0, 0, QUIET);
    expect(world.economy.score).toBe(scoreMid);
    expect(p.capacitorGauge - capMid).toBeLessThan(CHAKRAM_CATCH_CAP_RAW);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(1);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(CHAKRAM_CATCH_SURGE_TICKS);

    // Catch 4 more times spaced 12t apart -> climbs to 5/5 Tempo (max +20% outbound throw speed = 3_379)!
    for (let k = 0; k < 4; k++) {
      for (let t = 0; t < CHAKRAM_CATCH_COOLDOWN_TICKS; t++) stepWorld(world, 0, 0, QUIET);
      const scoreBeforeK = world.economy.score;
      const capBeforeK = p.capacitorGauge;
      makeReturningDisc(world, 135, 325);
      stepWorld(world, 0, 0, QUIET);
      expect(world.economy.score - scoreBeforeK).toBe(CHAKRAM_CATCH_SCORE);
      expect(p.capacitorGauge - capBeforeK).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);
    }
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(5);
    stepWorld(world, FIRE, 0, QUIET);
    const surgedDisc = ownDiscs(world)[0]!;
    expect(surgedDisc.vy).toBe(-3_379);

    // D-049: iFrames > 0 blocks Capacitor credit while still catching the disc.
    const wIFrame = makeWorld(0, { level: 1, xPx: 135, yPx: 330, iFrames: 30, shieldCharges: 0 });
    wIFrame.players[0].capacitorGauge = 0;
    makeReturningDisc(wIFrame, 135, 325);
    stepWorld(wIFrame, 0, 0, QUIET);
    expect(wIFrame.players[0].capacitorGauge).toBe(0);

    // Empty-air catches (madeContact === false) build Kinetic Tempo without farming Score or Capacitor!
    const wEmpty = makeWorld(0, { level: 1, xPx: 135, yPx: 330, iFrames: 0, shieldCharges: 0 });
    wEmpty.players[0].capacitorGauge = 0;
    const emptyScore0 = wEmpty.economy.score;
    makeReturningDisc(wEmpty, 135, 325, { madeContact: false });
    stepWorld(wEmpty, 0, 0, QUIET);
    expect(wEmpty.economy.score).toBe(emptyScore0);
    expect(wEmpty.players[0].capacitorGauge).toBeLessThan(CHAKRAM_CATCH_CAP_RAW);
    expect(wEmpty.players[0].overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(1);
    expect(wEmpty.players[0].overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(CHAKRAM_CATCH_SURGE_TICKS);
  });

  it('returning disc flies straight without curving when pilot is not Alive', () => {
    const world = makeWorld(0, { level: 1, xPx: 135, yPx: 330 });
    const disc = makeReturningDisc(world, 180, 200);
    disc.angleAng = 0; // flying straight right
    disc.vx = 2_816;
    disc.vy = 0;
    world.players[0].status = 'DownedBeacon';
    stepWorld(world, 0, 0, QUIET);
    expect(disc.active).toBe(true);
    expect(disc.angleAng).toBe(0);
    expect(disc.vx).toBe(2_816);
    expect(disc.vy).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* 3. SAWLANCE (0 FOCUS)                                               */
/* ------------------------------------------------------------------ */

describe('SAWLANCE (0 FOCUS) — Return Lance / Apex Saw / Glaive Guillotine', () => {
  it('Return Lance (R1): focus halves fan cone and boosts return speed +15%; unfocused keeps wide fan', () => {
    const wFoc = makeWorld(fam(0, 1), { level: 6 });
    const wFree = makeWorld(fam(0, 1), { level: 6 });
    stepWorld(wFoc, FOCUS, 0, QUIET);
    stepWorld(wFree, FIRE, 0, QUIET);
    const focSpan = Math.max(...ownDiscs(wFoc).map(offsetAng)) - Math.min(...ownDiscs(wFoc).map(offsetAng));
    const freeSpan = Math.max(...ownDiscs(wFree).map(offsetAng)) - Math.min(...ownDiscs(wFree).map(offsetAng));
    expect(freeSpan).toBe(136);
    expect(focSpan).toBe(68);

    // Return speed comparison: focused Return Lance returns at scaleBps(2_176, 11_500) = 2_502 Fx/t vs 2_176.
    const wRet = makeWorld(fam(0, 1), { level: 1, xPx: 135, yPx: 330 });
    const dFoc = makeReturningDisc(wRet, 135, 180, { mask: fam(0, 1) });
    dFoc.firedFocused = true;
    const dFree = makeReturningDisc(wRet, 135, 150, { mask: fam(0, 1) });
    dFree.firedFocused = false;
    for (const d of [dFoc, dFree]) {
      d.returnPhase = 1; // last hover tick: the turnaround sets the return speed
      d.apexTicks = 1;
    }
    stepWorld(wRet, 0, 0, QUIET);
    expect(dFoc.vy).toBe(2_502);
    expect(dFree.vy).toBe(2_176);
  });

  it('Apex Saw (R2): focused discs hover 21t at apex, saw non-bosses & shred 40% armor, never saw boss parts', () => {
    const world = makeWorld(fam(0, 2), { level: 1, xPx: 135, yPx: 330 });
    // Place an armored non-boss enemy right at the Lv 1 apex (~110 px) so the disc hovers on top of it.
    const foe = spawnEnemy(world, 135, 110, { radiusPx: 12, armorBps: 5_000, hpSub: 5_000_000 });
    stepWorld(world, FOCUS, 0, QUIET);
    const disc = ownDiscs(world)[0]!;

    let hoverTicksObserved = 0;
    let sawTicksObserved = 0;
    for (let t = 0; t < 60; t++) {
      foe.x = fxFromInt(135);
      foe.y = fxFromInt(110);
      stepWorld(world, 0, 0, QUIET);
      if (disc.returnPhase === 1) hoverTicksObserved += 1;
      if (getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'apex_saw')) {
        sawTicksObserved += 1;
      }
      if (disc.returnPhase === 2) break;
    }
    expect(hoverTicksObserved).toBeGreaterThanOrEqual(20);
    expect(sawTicksObserved).toBeGreaterThanOrEqual(3);
    // Armor was shredded from 5_000 down by repeated 40% shreds!
    expect(foe.armorBps).toBeLessThan(2_000);

    // Boss part: outbound turnaround sets 21t hover, but apex saw ticks NEVER deal secondary saw damage to boss parts.
    const wBoss = makeWorld(fam(0, 2), { level: 1, xPx: 135, yPx: 330 });
    const part = spawnEnemy(wBoss, 135, 250, { radiusPx: 16, bossPart: true, hpSub: 5_000_000 });
    stepWorld(wBoss, FOCUS, 0, QUIET);
    const bDisc = ownDiscs(wBoss)[0]!;
    // Advance until outbound hit triggers Phase 1.
    for (let t = 0; t < 20 && bDisc.returnPhase === 0; t++) {
      part.x = fxFromInt(135);
      part.y = fxFromInt(250);
      stepWorld(wBoss, 0, 0, QUIET);
    }
    expect(bDisc.returnPhase).toBe(1);
    expect(bDisc.apexTicks).toBe(21);
    const hpAfterOutbound = part.hpSub;
    // During hover (before returnPhase === 2), boss HP stays untouched (no saw ticks on boss parts).
    for (let t = 0; t < 18; t++) {
      part.x = fxFromInt(135);
      part.y = fxFromInt(250);
      stepWorld(wBoss, 0, 0, QUIET);
    }
    expect(bDisc.returnPhase).toBe(1);
    expect(part.hpSub).toBe(hpAfterOutbound);
  });

  it('Glaive Guillotine (R3): every 3rd focused throw hurls a 12 px Grand Glaive (310 px reach, 85% return bite) at peak SAWLANCE condition', () => {
    const world = makeWorld(fam(0, 3), { level: 6, xPx: 135, yPx: 330 });
    const p = world.players[0];
    const seenClasses: number[][] = [];
    for (let t = 0; t < 35; t++) {
      const beforeCount = p.volleyCounter;
      stepWorld(world, FOCUS, 0, QUIET);
      if (p.volleyCounter > beforeCount) {
        const fresh = ownDiscs(world).filter((s) => s.spawnedTick === world.tick - 1);
        seenClasses.push(fresh.map((s) => s.shotClass));
      }
    }
    // Throws 1 & 2 have normal core classes (1, 1, 2, 2, 3, 3); throw 3 has Grand Glaive (4) + flanks (2, 2, 3, 3)!
    expect(seenClasses.length).toBeGreaterThanOrEqual(3);
    expect(seenClasses[0]).not.toContain(CHAKRAM_GUILLOTINE_CLASS);
    expect(seenClasses[1]).not.toContain(CHAKRAM_GUILLOTINE_CLASS);
    expect(seenClasses[2]).toContain(CHAKRAM_GUILLOTINE_CLASS);

    const glaive = ownDiscs(world).find((s) => s.shotClass === CHAKRAM_GUILLOTINE_CLASS)!;
    expect(glaive.radiusFx).toBe(3_072);
    expect(glaive.rangeFx).toBe(79_360);
    expect(glaive.pierceRemaining).toBe(99);
    // Heavy return bite: 45% outbound vs 85% return!
    const ctx = getLiveOverhaulContext(world, QUIET);
    const foe = spawnEnemy(world, 135, 200);
    glaive.returnPhase = 0;
    expect(CHAKRAM_BEHAVIOR.hitDamageSub(ctx, p, glaive, foe, 9_000)).toBe(4_050);
    glaive.returnPhase = 2;
    expect(CHAKRAM_BEHAVIOR.hitDamageSub(ctx, p, glaive, foe, 9_000)).toBe(7_650);
    // Full SAWLANCE boss condition!
    const part = spawnEnemy(world, 135, 200, { bossPart: true });
    expect(CHAKRAM_BEHAVIOR.bossConditionBps!(ctx, p, glaive, part)).toBe(BPS_ONE);
  });
});

/* ------------------------------------------------------------------ */
/* 4. SLINGSHOT (1 FLIGHT)                                             */
/* ------------------------------------------------------------------ */

describe('SLINGSHOT (1 FLIGHT) — Curve Pull / Catch Chain / Ricochet Slingshot', () => {
  it('Curve Pull (R1): unfocused strafe bends flank throws (cores stay on-axis), focus ignores lean, and upper-half return turn rate gains +4 Ang/t (base 0 Ang/t, zero U-turns)', () => {
    const world = makeWorld(fam(1, 1), { level: 6, xPx: 135, yPx: 330 });
    // Build full rightward steerBps without firing.
    for (let t = 0; t < 15; t++) {
      world.players[0].x = fxFromInt(135);
      stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    }
    expect(world.players[0].steerBps).toBe(BPS_ONE);
    stepWorld(world, FIRE | INPUT_BIT.RIGHT, 0, QUIET);
    const discs = ownDiscs(world);
    const cores = discs.filter((d) => d.shotClass === 1);
    const outerRight = Math.max(...discs.map(offsetAng));
    // Core blades stay dead straight (0 offset), while strafe-side outer blade bends +128 Ang past base +68 = +196!
    for (const c of cores) expect(offsetAng(c)).toBe(0);
    expect(outerRight).toBe(68 + 128);

    // Upper-half return steering comparison: Curve Pull turns 4 Ang/t vs base 0 Ang/t (strictly above commit line, downward only).
    const wBase = makeWorld(0, { level: 1, xPx: 135, yPx: 330 });
    const wCurve = makeWorld(fam(1, 1), { level: 1, xPx: 135, yPx: 330 });
    const bDisc = makeReturningDisc(wBase, 180, 140, { mask: 0 });
    const cDisc = makeReturningDisc(wCurve, 180, 140, { mask: fam(1, 1) });
    bDisc.angleAng = ANGLE_DOWN; // 256 (straight down), pilot is down-left (> 256)
    cDisc.angleAng = ANGLE_DOWN;
    stepWorld(wBase, 0, 0, QUIET);
    stepWorld(wCurve, 0, 0, QUIET);
    expect(bDisc.angleAng).toBe(ANGLE_DOWN);
    expect(cDisc.angleAng).toBe(ANGLE_DOWN + 4);

    // Below commit line (`plane.y - CHAKRAM_RETURN_COMMIT_DY_FX`), even Curve Pull stops curving (zero U-turns).
    const cCommitted = makeReturningDisc(wCurve, 180, 330 - (CHAKRAM_RETURN_COMMIT_DY_FX >> 8) + 4, { mask: fam(1, 1) });
    cCommitted.angleAng = ANGLE_DOWN;
    stepWorld(wCurve, 0, 0, QUIET);
    expect(cCommitted.angleAng).toBe(ANGLE_DOWN);
  });

  it('Catch Chain (R2): holds Kinetic Tempo for 180t (3.0 s), boosts speed to 13,000 bps & adds +1,200 bps extra cadence, decays smoothly every 24t after expiry', () => {
    const world = makeWorld(fam(1, 2), { level: 6, xPx: 135, yPx: 330 });
    const p = world.players[0];
    // Catch 5 returning core discs spaced 10t apart -> reaches 5/5 Tempo with 180t Catch Chain hold window.
    for (let i = 0; i < 5; i++) {
      if (i > 0) for (let t = 0; t < 10; t++) stepWorld(world, 0, 0, QUIET);
      makeReturningDisc(world, 135, 325, { shotClass: 1 });
      stepWorld(world, 0, 0, QUIET);
    }
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(5);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(180);

    // Throw speed reaches 13_000 bps (scaleBps(2_816, 13_000) = 3_660) and cooldown drops below 10t!
    stepWorld(world, FIRE, 0, QUIET);
    const core = ownDiscs(world).find((d) => d.shotClass === 1)!;
    expect(core.vy).toBe(-3_660);
    expect(p.fireCooldownTicks).toBeLessThanOrEqual(9);

    // Boss expectation models Catch Chain's relative cadence gain OVER base Kinetic Tempo: (11_000 + 1_200) / 11_000!
    const tierDef = getWeaponTier(QUIET.weapons.wpn_chakram, 6);
    const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135), ty: fxFromInt(346 - 60), tr: fxFromInt(20) };
    const e0 = CHAKRAM_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, fam(1, 2), geo, false, 1, 0);
    const e5 = CHAKRAM_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, fam(1, 2), geo, false, 1, CHAKRAM_BEHAVIOR.bossVolleyVariant!(core));
    expect(e5).toBe(Math.trunc((e0 * (11_000 + 1_200)) / 11_000));

    // Retire in-flight discs, then advance past 180t hold + 4 × 24t decay steps -> stacks bleed cleanly to 0.
    for (const d of ownDiscs(world)) d.active = false;
    for (let t = 0; t < 181; t++) stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(4);
    for (let t = 0; t < 100; t++) stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(0);
    expect(p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(0);
  });

  it('Ricochet Slingshot (R3): banks off side walls for +35% stage damage, +20% return speed, and peak SLINGSHOT boss condition', () => {
    // Fire near the left wall so the left outer disc bounces immediately!
    const world = makeWorld(fam(1, 3), { level: 6, xPx: 20, yPx: 330 });
    stepWorld(world, FIRE, 0, QUIET);
    const leftOuter = ownDiscs(world).reduce((a, b) => (a.vx < b.vx ? a : b));
    expect(leftOuter.ricochetRemaining).toBe(2);
    expect(leftOuter.vx).toBeLessThan(0);

    for (let t = 0; t < 15 && leftOuter.ricochetRemaining === 2; t++) {
      stepWorld(world, 0, 0, QUIET);
    }
    expect(leftOuter.ricochetRemaining).toBe(1);
    expect(leftOuter.vx).toBeGreaterThan(0);

    // +35% stage damage on non-boss enemies, untouched on boss parts; boss condition peaks at 10_000.
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const stageFoe = spawnEnemy(world, 100, 200);
    const bossPart = spawnEnemy(world, 100, 200, { bossPart: true });
    leftOuter.returnPhase = 0;
    const baseOut = Math.trunc((2_500 * 4_500) / BPS_ONE); // 1_125
    expect(CHAKRAM_BEHAVIOR.hitDamageSub(ctx, p, leftOuter, stageFoe, 2_500)).toBe(Math.trunc((baseOut * 13_500) / BPS_ONE));
    expect(CHAKRAM_BEHAVIOR.hitDamageSub(ctx, p, leftOuter, bossPart, 2_500)).toBe(baseOut);
    expect(CHAKRAM_BEHAVIOR.bossConditionBps!(ctx, p, leftOuter, bossPart)).toBe(BPS_ONE);

    // Return speed bonus (+20% = scaleBps(2_176, 12_000) = 2_611 Fx/t) on a banked returning disc.
    const wRet = makeWorld(fam(1, 3), { level: 1, xPx: 135, yPx: 330 });
    const bankedRet = makeReturningDisc(wRet, 135, 180, { mask: fam(1, 3), ricochetRemaining: 1 });
    stepWorld(wRet, 0, 0, QUIET);
    expect(bankedRet.vy).toBe(2_611);
  });
});

/* ------------------------------------------------------------------ */
/* 5. AEGIS (2 ROLE)                                                   */
/* ------------------------------------------------------------------ */

describe('AEGIS (2 ROLE) — Blade Parry / Slipstream Wake / Wingmate Relay', () => {
  it('Blade Parry (R1): returning discs reflect destructible ordnance at launchers and never erase standard bullets', () => {
    const world = makeWorld(fam(2, 1), { level: 1, xPx: 135, yPx: 330 });
    const launcher = spawnEnemy(world, 135, 80);
    const missile = spawnBullet(world, 135, 220, { kind: 'missile', sourceEnemyUid: launcher.uid });
    const stdBullet = spawnBullet(world, 135, 220, { kind: 'none', sourceEnemyUid: launcher.uid });
    makeReturningDisc(world, 135, 210, { mask: fam(2, 1), damageSub: 4_200 });

    stepWorld(world, 0, 0, QUIET);
    expect(missile.active).toBe(false);
    expect(stdBullet.active).toBe(true);
    // Reflected child shot spawned flying upward toward launcher!
    const reflected = ownShots(world).find((s) => s.genDepth === 1 && s.isShrapnel);
    expect(reflected).toBeDefined();
    expect(reflected!.vy).toBeLessThan(0);
    expect(reflected!.damageSub).toBe(2_100);
  });

  it('Slipstream Wake (R2): apex turns plant N2 vortices that cut ordnance, deal non-boss pulse damage, and slow bullets to 50%', () => {
    const world = makeWorld(fam(2, 2), { level: 1, xPx: 135, yPx: 330 });
    stepWorld(world, FIRE, 0, QUIET);
    // Wait until disc hits apex and plants an N2 anchor.
    for (let t = 0; t < 25 && ownAnchors(world).length === 0; t++) {
      stepWorld(world, 0, 0, QUIET);
    }
    const anchors = ownAnchors(world);
    expect(anchors.length).toBe(1);
    const anchor = anchors[0]!;
    expect(anchor.anchorRadiusFx).toBe(7_168);

    // Slow field active at 5_000 bps (50% speed, D-070 >= 4_000 bps).
    expect(slowFieldScaleAt(world.slowFields, anchor.x, anchor.y)).toBe(5_000);

    // Retire the hovering disc so only the planted anchor pulse interacts with enemies below.
    for (const d of ownDiscs(world)) d.active = false;

    // Place a non-boss enemy, a boss part, and a missile inside the vortex and step 20t for a pulse!
    const foe = spawnEnemy(world, anchor.x >> 8, anchor.y >> 8, { hpSub: 100_000 });
    const boss = spawnEnemy(world, anchor.x >> 8, anchor.y >> 8, { bossPart: true, hpSub: 100_000 });
    const rocket = spawnBullet(world, anchor.x >> 8, anchor.y >> 8, { kind: 'missile' });
    for (let t = 0; t < 22; t++) {
      foe.x = anchor.x;
      foe.y = anchor.y;
      boss.x = anchor.x;
      boss.y = anchor.y;
      rocket.x = anchor.x;
      rocket.y = anchor.y;
      stepWorld(world, 0, 0, QUIET);
    }
    expect(rocket.active).toBe(false);
    expect(foe.hpSub).toBeLessThan(100_000);
    expect(boss.hpSub).toBe(100_000);

    // Boss-part outbound turnaround also plants a Slipstream Wake anchor at the impact point.
    const wBossTurn = makeWorld(fam(2, 2), { level: 1, xPx: 135, yPx: 330 });
    const bossPart = spawnEnemy(wBossTurn, 135, 240, { radiusPx: 16, bossPart: true });
    stepWorld(wBossTurn, FIRE, 0, QUIET);
    for (let t = 0; t < 15 && ownAnchors(wBossTurn).length === 0; t++) {
      bossPart.x = fxFromInt(135);
      bossPart.y = fxFromInt(240);
      stepWorld(wBossTurn, 0, 0, QUIET);
    }
    expect(ownAnchors(wBossTurn)).toHaveLength(1);

    // Co-op: respects availablePilotSlowFields (<= half of pool) and stops pushing slow fields when downed.
    const wCoop = makeWorld(fam(2, 2), { coop: true, level: 1, xPx: 100, yPx: 330, partnerXPx: 180, partnerYPx: 330 });
    stepWorld(wCoop, FIRE, 0, QUIET);
    for (let t = 0; t < 25 && ownAnchors(wCoop, 0).length === 0; t++) stepWorld(wCoop, 0, 0, QUIET);
    expect(ownAnchors(wCoop, 0).length).toBeGreaterThanOrEqual(1);
    expect(wCoop.slowFields.filter((f) => f.active && f.ownerPilot === 0).length).toBeLessThanOrEqual(wCoop.slowFields.length >> 1);
    wCoop.players[0].status = 'SittingOut';
    stepWorld(wCoop, 0, 0, QUIET);
    expect(ownAnchors(wCoop, 0)).toHaveLength(0);
    expect(wCoop.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(0);
  });

  it('Wingmate Relay (R3): co-op relay catch credits both pilots, and guard blades split 2+2 in range / 4 solo', () => {
    // Solo: 4 guard blades orbiting self (orbitCenterPilot === -1), cutting ordnance and hitting non-bosses.
    const wSolo = makeWorld(fam(2, 3), { level: 3, xPx: 135, yPx: 330 });
    stepWorld(wSolo, 0, 0, QUIET);
    const soloBlades = ownOrbiters(wSolo);
    expect(soloBlades).toHaveLength(4);
    for (const b of soloBlades) {
      expect(b.orbitCenterPilot).toBe(-1);
      expect(b.orbitRadiusFx).toBe(11_264);
      expect(b.ordnanceBreaker).toBe(true);
    }

    // Co-op within 128 px: 2 guard blades orbit partner (pilot 1) + 2 orbit self (-1).
    const wCoop = makeWorld(fam(2, 3), {
      coop: true,
      level: 3,
      xPx: 110,
      yPx: 330,
      partnerXPx: 180,
      partnerYPx: 330,
      iFrames: 0,
      shieldCharges: 0,
    });
    wCoop.players[0].capacitorGauge = 0;
    wCoop.players[1].capacitorGauge = 0;
    stepWorld(wCoop, 0, 0, QUIET);
    const coopBlades = ownOrbiters(wCoop, 0);
    expect(coopBlades).toHaveLength(4);
    expect(coopBlades.filter((b) => b.orbitCenterPilot === 1)).toHaveLength(2);
    expect(coopBlades.filter((b) => b.orbitCenterPilot === -1)).toHaveLength(2);

    // Move partner beyond 128 px -> all 4 blades return to self!
    wCoop.players[1].x = fxFromInt(260);
    wCoop.players[1].y = fxFromInt(100);
    stepWorld(wCoop, 0, 0, QUIET);
    expect(ownOrbiters(wCoop, 0).every((b) => b.orbitCenterPilot === -1)).toBe(true);

    // Returning disc passes within 18 px of Alive partner -> triggers Wingmate Relay Catch ONCE without
    // consuming the disc so it keeps returning home to its owner (D-077 zero stage DPS loss).
    wCoop.players[0].capacitorGauge = 0;
    wCoop.players[1].capacitorGauge = 0;
    const scoreBefore = wCoop.economy.score;
    const relayDisc = makeReturningDisc(wCoop, 260, 95, { pilot: 0, mask: fam(2, 3) });
    stepWorld(wCoop, 0, 0, QUIET);
    expect(relayDisc.active, 'Wingmate Relay never consumes the disc (D-077)').toBe(true);
    expect(wCoop.players[0].capacitorGauge).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);
    expect(wCoop.players[1].capacitorGauge).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);
    expect(wCoop.economy.score - scoreBefore).toBe(CHAKRAM_CATCH_SCORE);
    expect(wCoop.players[0].overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(CHAKRAM_CATCH_SURGE_TICKS);
    expect(getEvents(wCoop.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'chakram_relay')).toBe(true);

    // Review 1 Astra #6: simultaneous reciprocal Relay catches credit each pilot at most once per 12t cooldown.
    const wRecip = makeWorld(fam(2, 3), {
      coop: true,
      partnerMask: fam(2, 3),
      level: 1,
      xPx: 110,
      yPx: 300,
      partnerXPx: 160,
      partnerYPx: 300,
      iFrames: 0,
      shieldCharges: 0,
    });
    wRecip.players[0].capacitorGauge = 0;
    wRecip.players[1].capacitorGauge = 0;
    makeReturningDisc(wRecip, 160, 296, { pilot: 0, mask: fam(2, 3) });
    makeReturningDisc(wRecip, 110, 296, { pilot: 1, mask: fam(2, 3) });
    stepWorld(wRecip, 0, 0, QUIET);
    expect(wRecip.players[0].capacitorGauge).toBeLessThan(CHAKRAM_CATCH_CAP_RAW * 2);
    expect(wRecip.players[1].capacitorGauge).toBeLessThan(CHAKRAM_CATCH_CAP_RAW * 2);

    // Review 1 Opus minor #5: downed owner earns 0 Score/surge when an Alive partner triggers Relay.
    const wDown = makeWorld(fam(2, 3), {
      coop: true,
      level: 1,
      xPx: 110,
      yPx: 300,
      partnerXPx: 160,
      partnerYPx: 300,
      iFrames: 0,
      shieldCharges: 0,
    });
    wDown.players[0].status = 'DownedBeacon';
    wDown.players[1].capacitorGauge = 0;
    const scoreDown0 = wDown.economy.score;
    makeReturningDisc(wDown, 160, 296, { pilot: 0, mask: fam(2, 3) });
    stepWorld(wDown, 0, 0, QUIET);
    expect(wDown.economy.score).toBe(scoreDown0);
    expect(wDown.players[0].overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(0);
    expect(wDown.players[1].capacitorGauge).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);

    // Discs with < CHAKRAM_MIN_RETURN_CATCH_TICKS (3) return ticks do not trigger catch yet.
    const wShort = makeWorld(0, { level: 1, xPx: 135, yPx: 300, iFrames: 0, shieldCharges: 0 });
    wShort.players[0].capacitorGauge = 0;
    const youngDisc = makeReturningDisc(wShort, 135, 296, { pilot: 0, mask: 0, returnTicks: 1 });
    stepWorld(wShort, 0, 0, QUIET);
    expect(youngDisc.active).toBe(true);
    expect(wShort.players[0].overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS]).toBe(0);
  });

  it('Review 1 cover & apex regressions: zero penetration behind solid blast walls/closed shutters, clean 45%+55% at apex tip, and <= 1.60× near side wall', () => {
    // 1. Solid blast wall blocks Chakram cleanly: 0 damage behind wall (D-083).
    const wWall = makeWorld(0, { level: 6, xPx: 135, yPx: 330 });
    stepWorld(wWall, 0, 0, QUIET); // settle initial segment sync so stage-owned hazard isn't cleared at tick 0
    const h = wWall.pools.hazards[allocHazard(wWall)]!;
    h.kind = 'solid_wall';
    h.shape = 'rect';
    h.ownerUid = 1;
    h.x = fxFromInt(135);
    h.y = fxFromInt(240);
    h.halfWFx = fxFromInt(80);
    h.halfHFx = fxFromInt(10);
    h.radiusFx = fxFromInt(80);
    h.telegraphTicks = 0;
    h.remainingTicks = 600;
    h.maxTicks = 600;
    const behindWall = spawnEnemy(wWall, 135, 200, { radiusPx: 12, hpSub: 100_000 });
    for (let t = 0; t < 80; t++) {
      behindWall.x = fxFromInt(135);
      behindWall.y = fxFromInt(200);
      stepWorld(wWall, FIRE, 0, QUIET);
    }
    expect(h.active, 'solid wall remained active').toBe(true);
    expect(behindWall.hpSub, '0 damage behind solid blast wall').toBe(100_000);

    // 2. Closed shutter deflects cleanly: 0 damage to a target behind the shutter (D-083).
    const wShutter = makeWorld(0, { level: 1, xPx: 135, yPx: 330 });
    const shutter = spawnEnemy(wShutter, 135, 240, { radiusPx: 9, hpSub: 100_000 });
    shutter.shutterOpen = false;
    const behindShutter = spawnEnemy(wShutter, 135, 215, { radiusPx: 9, bossPart: true, hpSub: 100_000 });
    for (let t = 0; t < 60; t++) {
      shutter.x = fxFromInt(135);
      shutter.y = fxFromInt(240);
      behindShutter.x = fxFromInt(135);
      behindShutter.y = fxFromInt(215);
      stepWorld(wShutter, FIRE, 0, QUIET);
    }
    expect(behindShutter.hpSub, '0 damage behind closed shutter').toBe(100_000);

    // 2b. Frontal boss guard arc deflects cleanly: 0 damage to guarded part or target behind it (D-083).
    const wGuard = makeWorld(0, { level: 1, xPx: 135, yPx: 330 });
    wGuard.boss.bossId = 'boss_s2_dreadnought';
    const guarded = spawnEnemy(wGuard, 135, 240, { radiusPx: 12, bossPart: true, hpSub: 100_000 });
    guarded.bossPartId = 'boss_s2_dreadnought_core';
    guarded.poseAngle1024 = 256; // facing straight down toward pilot
    const behindGuard = spawnEnemy(wGuard, 135, 200, { radiusPx: 10, bossPart: true, hpSub: 100_000 });
    for (let t = 0; t < 60; t++) {
      guarded.x = fxFromInt(135);
      guarded.y = fxFromInt(240);
      behindGuard.x = fxFromInt(135);
      behindGuard.y = fxFromInt(200);
      stepWorld(wGuard, FIRE, 0, QUIET);
    }
    expect(guarded.hpSub, '0 damage to frontal-guarded part').toBe(100_000);
    expect(behindGuard.hpSub, '0 damage behind frontal guard arc').toBe(100_000);

    // 3. Apex-tip boss hit (230 px Lv 1 & 285 px Lv 6 mask 59): resolves final outbound segment as 45% + 55% return.
    const wTip = makeWorld(0, { level: 1, xPx: 135, yPx: 330 });
    const tipBoss = spawnEnemy(wTip, 135, 100, { radiusPx: 9, bossPart: true, hpSub: 100_000 });
    stepWorld(wTip, FIRE, 0, QUIET);
    for (let t = 0; t < 60; t++) {
      tipBoss.x = fxFromInt(135);
      tipBoss.y = fxFromInt(100);
      stepWorld(wTip, 0, 0, QUIET);
    }
    expect(100_000 - tipBoss.hpSub, 'Lv 1 disc at exact 230 px apex pays full 45% + 55% = 3_600').toBe(3_600);

    // 4. Astra #5: Lv 6 mask 59 (SAWLANCE I-II + SLINGSHOT I-III) at 285 px / r9 stays inside [1.00×, 1.60×].
    const runAt = (mask: number, xPx: number, distPx: number, radiusPx: number, warmup: number, measure: number): number => {
      const w = makeWorld(mask, { level: 6, xPx, yPx: 346 });
      const p = w.players[0];
      const part = spawnEnemy(w, xPx, 346 - distPx, { radiusPx, bossPart: true });
      const px = fxFromInt(xPx);
      const py = fxFromInt(346);
      const ex = px;
      const ey = fxFromInt(346 - distPx);
      let dmg = 0;
      for (let t = 0; t < warmup + measure; t++) {
        const before = part.hpSub;
        stepWorld(w, FIRE, 0, QUIET);
        if (t >= warmup) dmg += before - part.hpSub;
        part.x = ex;
        part.y = ey;
        part.vx = 0;
        part.vy = 0;
        part.active = true;
        part.hpSub = 2_000_000_000;
        p.x = px;
        p.y = py;
      }
      return dmg;
    };
    const bare285 = runAt(0, 135, 285, 9, 120, 300);
    const mask59_285 = runAt(59, 135, 285, 9, 120, 300);
    expect(mask59_285 / bare285, 'mask 59 @285px/r9').toBeGreaterThanOrEqual(1.0);
    expect(mask59_285 / bare285, 'mask 59 @285px/r9').toBeLessThanOrEqual(1.6);

    // 5. Astra #3: Lv 6 mask 59 near left wall (x=35, y=346, dist=210, r=20, 1500t after 180t warmup) <= 1.60×.
    const bareWall = runAt(0, 35, 210, 20, 180, 1_500);
    const mask59Wall = runAt(59, 35, 210, 20, 180, 1_500);
    expect(mask59Wall / bareWall, 'mask 59 @x35/210px wall bank').toBeGreaterThanOrEqual(1.0);
    expect(mask59Wall / bareWall, 'mask 59 @x35/210px wall bank').toBeLessThanOrEqual(1.6);

    // 6. Closed shutter deflection aims straight back at the pilot's deflection-time position (zero penetration
    //    behind cover), and dodging off-lane misses the returning disc (0 Tempo).
    const wCover = makeWorld(0, { level: 1, xPx: 135, yPx: 330 });
    const closedShutter = spawnEnemy(wCover, 135, 180, { radiusPx: 9, hpSub: 100_000 });
    closedShutter.shutterOpen = false;
    stepWorld(wCover, FIRE, 0, QUIET);
    const covDisc = ownDiscs(wCover)[0]!;
    for (let t = 0; t < 20 && covDisc.returnPhase < 2; t++) {
      closedShutter.x = fxFromInt(135);
      closedShutter.y = fxFromInt(180);
      stepWorld(wCover, 0, 0, QUIET);
    }
    expect(covDisc.returnPhase).toBe(2);
    expect(covDisc.vy).toBeGreaterThan(0);
    expect(covDisc.vx).toBe(0);
    for (let t = 0; t < 60 && covDisc.active; t++) {
      closedShutter.x = fxFromInt(135);
      closedShutter.y = fxFromInt(180);
      stepWorld(wCover, INPUT_BIT.LEFT, 0, QUIET);
    }
    expect(covDisc.active).toBe(false);
    expect(wCover.players[0].overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(0);

    // 7. R-Astra Catch Chain reach: Lv 6 mask 59 at Tempo 1 stationary FIRE vs r9 boss 300 px ahead from (135, 346)
    //    preserves exact 290 px outbound reach (never floored short) and deals >= bare (never zero).
    const runAtTempo = (mask: number, tempoStacks: number): number => {
      const w = makeWorld(mask, { level: 6, xPx: 135, yPx: 346 });
      const p = w.players[0];
      const part = spawnEnemy(w, 135, 346 - 300, { radiusPx: 9, bossPart: true });
      const px = fxFromInt(135);
      const py = fxFromInt(346);
      const ex = px;
      const ey = fxFromInt(346 - 300);
      let dmg = 0;
      for (let t = 0; t < 120 + 300; t++) {
        p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = tempoStacks;
        p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = tempoStacks > 0 ? CHAKRAM_CATCH_SURGE_TICKS : 0;
        const before = part.hpSub;
        stepWorld(w, FIRE, 0, QUIET);
        if (t >= 120) dmg += before - part.hpSub;
        part.x = ex;
        part.y = ey;
        part.vx = 0;
        part.vy = 0;
        part.active = true;
        part.hpSub = 2_000_000_000;
        p.x = px;
        p.y = py;
      }
      return dmg;
    };
    const bare300 = runAtTempo(0, 0);
    const mask59T1_300 = runAtTempo(59, 1);
    expect(bare300, 'bare Lv 6 @300px hits').toBeGreaterThan(0);
    expect(mask59T1_300, 'mask 59 Tempo 1 @300px deals >= bare (never 0)').toBeGreaterThanOrEqual(bare300);

    // 8. R-Astra top-border miss penalty: Lv 1 mask 3, Tempo 3 at (135, 95), r9 boss at (135, 80),
    //    fire focused once, fly UP past the hovering Apex Saw so turnaround aims upward, then Afterburner-dash RIGHT
    //    off the lane -> core exits top border (y < -8 px), emits chakram_miss, and drops Tempo 3 -> 2.
    const wTop = makeWorld(3, { level: 1, xPx: 135, yPx: 95 });
    const tp = wTop.players[0];
    tp.combatStats.systemFlags |= SYS_FLAG.AFTERBURNER_DASH;
    tp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
    tp.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = CHAKRAM_CATCH_SURGE_TICKS;
    const topBoss = spawnEnemy(wTop, 135, 80, { radiusPx: 9, bossPart: true, hpSub: 2_000_000 });
    stepWorld(wTop, FOCUS, 0, QUIET);
    const topDisc = ownDiscs(wTop)[0]!;
    let sawTopMiss = false;
    for (let t = 0; t < 80; t++) {
      topBoss.x = fxFromInt(135);
      topBoss.y = fxFromInt(80);
      const inp = topDisc.returnPhase === 2 ? INPUT_BIT.RIGHT | INPUT_BIT.ACTIVE : INPUT_BIT.UP;
      stepWorld(wTop, inp, 0, QUIET);
      if (getEvents(wTop.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'chakram_miss')) {
        sawTopMiss = true;
        break;
      }
    }
    expect(sawTopMiss, 'top border exit emits chakram_miss').toBe(true);
    expect(tp.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], 'top border exit drops Tempo 3 -> 2').toBe(2);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Boss Calibration: All 12 Legal End Builds & Determinism          */
/* ------------------------------------------------------------------ */

describe('declared & realized boss band [1.00×, 1.60×] across all 12 legal 5-pick end builds', () => {
  it('all 12 legal end builds floor at 1.25× and peak inside [1.28×, 1.51×] (SAWLANCE III + SLINGSHOT II = 1.50×, never clipped)', () => {
    const builds = legalEndBuilds();
    expect(builds).toHaveLength(12);
    for (const mask of builds) {
      expect(isLegalUpgradeMask(mask)).toBe(true);
      const floor = BPS_ONE + declaredBossFloorDeltaBps('wpn_chakram', mask);
      const peak = BPS_ONE + declaredBossPeakDeltaBps('wpn_chakram', mask);
      expect(floor, `0b${mask.toString(2)} floor`).toBe(12_500);
      expect(peak, `0b${mask.toString(2)} peak`).toBeGreaterThanOrEqual(12_800);
      expect(peak, `0b${mask.toString(2)} peak`).toBeLessThanOrEqual(15_100);
      expect(overhaulBossFloorTargetBps(CONTENT_REGISTRY, 'wpn_chakram', mask)).toBe(floor);
      expect(overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_chakram', mask)).toBe(peak);
    }
    expect(overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_chakram', fam(0, 3) | fam(1, 2))).toBe(15_000);
  });

  it('all 12 legal end builds realize live boss DPS in [1.00×, 1.60×] bare in BOTH unfocused and focused states at BOTH 0/5 cold and 5/5 active Tempo (60 px & 140 px)', () => {
    const builds = legalEndBuilds();
    const outside: string[] = [];
    for (const tempoStacks of [0, 5] as const) {
      const tempoOpts = { maintainTempoStacks: tempoStacks };
      const closeBareFree = bossDamage(0, 60, false, tempoOpts);
      const closeBareFocus = bossDamage(0, 60, true, tempoOpts);
      const midBareFree = bossDamage(0, 140, false, tempoOpts);
      const midBareFocus = bossDamage(0, 140, true, tempoOpts);
      expect(closeBareFocus).toBe(closeBareFree);
      expect(midBareFocus).toBe(midBareFree);

      for (const mask of builds) {
        for (const focused of [false, true]) {
          const closeBare = focused ? closeBareFocus : closeBareFree;
          for (const [dist, bare] of [
            [60, closeBare],
            [140, focused ? midBareFocus : midBareFree],
          ] as const) {
            const dmg = bossDamage(mask, dist, focused, tempoOpts);
            const ratio = dmg / bare;
            const capRatio = focused ? dmg / closeBare : ratio;
            if (ratio < 1.0 || capRatio > 1.601) {
              outside.push(`T${tempoStacks} mask 0b${mask.toString(2)} @${dist}px ${focused ? 'FOCUS' : 'free'} ratio=${ratio.toFixed(3)} cap=${capRatio.toFixed(3)}`);
            }
          }
        }
      }
    }
    expect(outside).toEqual([]);
  }, 120_000);

  it('every legal partial mask (1..4 picks) and off-axis / Lv 1 & Lv 3 targets stay inside [1.00×, 1.60×]', () => {
    const partialMasks = Array.from({ length: 512 }, (_, m) => m).filter(
      (m) => m !== 0 && isLegalUpgradeMask(m) && (m.toString(2).match(/1/g)?.length ?? 0) <= 4,
    );
    expect(partialMasks.length).toBeGreaterThan(20);
    const bare60 = bossDamage(0, 60, false);
    const bareOffAxis = bossDamage(0, 100, false, { dxPx: 25 });
    const bareLv1 = bossDamage(0, 60, false, { level: 1 });
    const bareLv3 = bossDamage(0, 60, false, { level: 3 });

    const outside: string[] = [];
    for (const mask of partialMasks) {
      const floor = overhaulBossFloorTargetBps(CONTENT_REGISTRY, 'wpn_chakram', mask);
      const peak = overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_chakram', mask);
      if (floor < 10_000 || peak > 16_000 || floor > peak) {
        outside.push(`declared 0b${mask.toString(2)} floor=${floor} peak=${peak}`);
      }
      for (const focused of [false, true]) {
        const r = bossDamage(mask, 60, focused) / bare60;
        if (r < 1.0 || r > 1.601) outside.push(`partial 0b${mask.toString(2)} @60 ${focused ? 'F' : 'U'} r=${r.toFixed(3)}`);
      }
    }
    // Off-axis and Lv 1 / Lv 3 spot checks across all 3 capstones.
    for (const mask of [fam(0, 3) | fam(1, 2), fam(1, 3) | fam(0, 2), fam(2, 3) | fam(0, 2)]) {
      for (const focused of [false, true]) {
        const rOff = bossDamage(mask, 100, focused, { dxPx: 25 }) / bareOffAxis;
        const rOffCap = focused ? bossDamage(mask, 100, focused, { dxPx: 25 }) / bare60 : rOff;
        if (rOff < 1.0 || rOffCap > 1.601) outside.push(`offAxis 0b${mask.toString(2)} ${focused ? 'F' : 'U'} r=${rOff.toFixed(3)} cap=${rOffCap.toFixed(3)}`);
        const r1 = bossDamage(mask, 60, focused, { level: 1 }) / bareLv1;
        const r3 = bossDamage(mask, 60, focused, { level: 3 }) / bareLv3;
        if (r1 < 1.0 || r1 > 1.601) outside.push(`Lv1 0b${mask.toString(2)} ${focused ? 'F' : 'U'} r=${r1.toFixed(3)}`);
        if (r3 < 1.0 || r3 > 1.601) outside.push(`Lv3 0b${mask.toString(2)} ${focused ? 'F' : 'U'} r=${r3.toFixed(3)}`);
      }
    }
    expect(outside).toEqual([]);
  }, 120_000);

  it('SAWLANCE III + SLINGSHOT II at 60 px realizes floor unfocused (1.25× cold / 1.28× w/ 5/5 Tempo) and exact peak focused (1.50×)', () => {
    const mask = fam(0, 3) | fam(1, 2);
    const bareCold = bossDamage(0, 60, false, { maintainTempoStacks: 0 });
    const freeColdRatio = bossDamage(mask, 60, false, { maintainTempoStacks: 0 }) / bareCold;
    expect(freeColdRatio).toBeGreaterThanOrEqual(1.23);
    expect(freeColdRatio).toBeLessThanOrEqual(1.27);

    const bareHot = bossDamage(0, 60, false, { maintainTempoStacks: 5 });
    const freeHotRatio = bossDamage(mask, 60, false, { maintainTempoStacks: 5 }) / bareHot;
    const focusHotRatio = bossDamage(mask, 60, true, { maintainTempoStacks: 5 }) / bareHot;
    expect(freeHotRatio).toBeGreaterThanOrEqual(1.25);
    expect(freeHotRatio).toBeLessThanOrEqual(1.31);
    expect(focusHotRatio).toBeGreaterThanOrEqual(1.47);
    expect(focusHotRatio).toBeLessThanOrEqual(1.53);
  });

  it('Curve Pull strafing while unfocused stays inside [1.00×, 1.60×] bare', () => {
    const bareStrafe60 = bossDamage(0, 60, false, { extraInput: INPUT_BIT.RIGHT });
    const bareStrafe140 = bossDamage(0, 140, false, { extraInput: INPUT_BIT.RIGHT });
    for (const mask of [fam(1, 1), fam(1, 3), fam(1, 3) | fam(0, 2), fam(1, 3) | fam(2, 2)]) {
      const r60 = bossDamage(mask, 60, false, { extraInput: INPUT_BIT.RIGHT }) / bareStrafe60;
      const r140 = bossDamage(mask, 140, false, { extraInput: INPUT_BIT.RIGHT }) / bareStrafe140;
      expect(r60, `0b${mask.toString(2)} @60 strafe`).toBeGreaterThanOrEqual(1.0);
      expect(r60, `0b${mask.toString(2)} @60 strafe`).toBeLessThanOrEqual(1.601);
      expect(r140, `0b${mask.toString(2)} @140 strafe`).toBeGreaterThanOrEqual(1.0);
      expect(r140, `0b${mask.toString(2)} @140 strafe`).toBeLessThanOrEqual(1.601);
    }
  });

  it('R-Astra wall boss calibration: all 12 legal Chakram builds at (35, 346) vs r9 boss 60 px ahead stay in [1.00×, 1.60×] stationary & weaving, cold & Tempo 5', () => {
    const builds = legalEndBuilds();
    const runWallProbe = (mask: number, weaving: boolean, tempoStacks: number): number => {
      const w = makeWorld(mask, { level: 6, xPx: 35, yPx: 346 });
      const p = w.players[0];
      const part = spawnEnemy(w, 35, 346 - 60, { radiusPx: 9, bossPart: true });
      const ex = fxFromInt(35);
      const ey = fxFromInt(346 - 60);
      let measured = 0;
      for (let t = 0; t < 240 + 1_800; t++) {
        p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = tempoStacks;
        p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = tempoStacks > 0 ? CHAKRAM_CATCH_SURGE_TICKS : 0;
        const moveBit = weaving ? ((t + 6) % 24 < 12 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT) : 0;
        const before = part.hpSub;
        stepWorld(w, FOCUS | moveBit, 0, QUIET);
        if (t >= 240) measured += before - part.hpSub;
        part.x = ex;
        part.y = ey;
        part.vx = 0;
        part.vy = 0;
        part.active = true;
        part.hpSub = 2_000_000_000;
        if (!weaving) {
          p.x = fxFromInt(35);
          p.y = fxFromInt(346);
        }
      }
      return measured;
    };

    const outside: string[] = [];
    for (const weaving of [false, true]) {
      for (const tempoStacks of [0, 5]) {
        const bare = runWallProbe(0, weaving, tempoStacks);
        expect(bare, `bare weaving=${weaving} T${tempoStacks}`).toBeGreaterThan(0);
        for (const mask of builds) {
          const dmg = runWallProbe(mask, weaving, tempoStacks);
          const ratio = dmg / bare;
          if (ratio < 1.0 || ratio > 1.601) {
            outside.push(`mask=${mask} weaving=${weaving} T${tempoStacks} ratio=${ratio.toFixed(4)}`);
          }
        }
      }
    }
    expect(outside).toEqual([]);
  }, 180_000);

  it('two identical co-op runs exercising all 3 families hash identically across every tick sample', () => {
    const run = (): number[] => {
      const world = makeWorld(fam(0, 3) | fam(1, 2), {
        coop: true,
        partnerMask: fam(2, 3) | fam(1, 1),
        xPx: 110,
        yPx: 330,
        partnerXPx: 170,
        partnerYPx: 330,
        iFrames: 0,
        shieldCharges: 0,
      });
      spawnEnemy(world, 120, 190, { armorBps: 4_000, hpSub: 500_000 });
      spawnEnemy(world, 175, 140, { layer: 'ground', hpSub: 500_000 });
      spawnEnemy(world, 135, 90, { radiusPx: 20, bossPart: true, hpSub: 5_000_000 });
      spawnBullet(world, 140, 210, { kind: 'missile' });
      const hashes: number[] = [];
      for (let t = 0; t < 240; t++) {
        const a = t % 60 < 30 ? FOCUS | INPUT_BIT.LEFT : FIRE | INPUT_BIT.RIGHT;
        const b = t % 50 < 25 ? FIRE | INPUT_BIT.RIGHT : FIRE | INPUT_BIT.LEFT;
        stepWorld(world, a, b, QUIET);
        if (t % 20 === 19) hashes.push(computeStateHash(world));
      }
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});

/* ------------------------------------------------------------------ */
/* v0.9.0 Phase 1 regressions                                          */
/* ------------------------------------------------------------------ */

describe('v0.9.0 Phase 1 Cobalt Glaive regressions', () => {
  /** Throws one volley and returns whether a catch paid Capacitor / Score before every disc was gone. */
  function throwAndCatch(world: WorldState, each: () => void = () => {}): { paid: boolean; caught: boolean } {
    stepWorld(world, FIRE, 0, QUIET);
    expect(ownDiscs(world)).toHaveLength(1);
    let caught = false;
    for (let t = 0; t < 120 && ownDiscs(world).length > 0; t++) {
      each();
      stepWorld(world, 0, 0, QUIET);
      if (getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'chakram_catch')) caught = true;
    }
    return { paid: world.players[0].overhaulRegs[CHAKRAM_REG.LAST_CATCH_PAY_TICK]! > 0, caught };
  }

  it('N12-1: a disc that only struck a boss part pays Capacitor and Score on catch', () => {
    const world = makeWorld(0, { level: 1, iFrames: 0, shieldCharges: 0 });
    const part = spawnEnemy(world, 135, 200, { radiusPx: 12, bossPart: true });
    const cap0 = world.players[0].capacitorGauge;
    const score0 = world.economy.score;
    const res = throwAndCatch(world, () => {
      part.x = fxFromInt(135);
      part.y = fxFromInt(200);
    });
    expect(part.hpSub).toBeLessThan(part.maxHpSub);
    expect(res).toEqual({ paid: true, caught: true });
    expect(world.economy.score - score0).toBeGreaterThanOrEqual(CHAKRAM_CATCH_SCORE);
    expect(world.players[0].capacitorGauge - cap0).toBeGreaterThanOrEqual(CHAKRAM_CATCH_CAP_RAW);
  });

  it('N13-1: one single-target hit pays on catch with and without Sabot Core; an empty throw never pays', () => {
    for (const sabot of [false, true]) {
      for (const hit of [true, false]) {
        const world = makeWorld(0, { level: 1, iFrames: 0, shieldCharges: 0 });
        if (sabot) world.players[0].combatStats.systemFlags |= SYS_FLAG.SABOT_CORE;
        // Dies to the outbound pass, so the disc lands exactly one hit.
        const foe = hit ? spawnEnemy(world, 135, 220, { radiusPx: 10, hpSub: 100 }) : null;
        const res = throwAndCatch(world);
        if (foe !== null) expect(foe.hpSub).toBeLessThanOrEqual(0);
        expect(res, `sabot ${sabot} hit ${hit}`).toEqual({ paid: hit, caught: true });
      }
    }
  });

  it('O03-2: a point-blank deflection is caught on the way back; an apex turnaround still waits 3 ticks', () => {
    for (const aheadPx of [22, 30, 45]) {
      const world = makeWorld(0, { level: 1 });
      const wall = spawnEnemy(world, 135, 330 - aheadPx, { radiusPx: 9 });
      wall.shutterOpen = false;
      const res = throwAndCatch(world, () => {
        wall.x = fxFromInt(135);
        wall.y = fxFromInt(330 - aheadPx);
      });
      expect(res.caught, `${aheadPx} px`).toBe(true);
      expect(world.players[0].overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], `${aheadPx} px`).toBe(1);
    }

    const world = makeWorld(0, { level: 1 });
    const disc = makeReturningDisc(world, 135, 330);
    disc.returnPhase = 1;
    disc.apexTicks = 1;
    stepWorld(world, 0, 0, QUIET); // turnaround tick
    expect(disc.returnPhase).toBe(2);
    for (let t = 1; t < CHAKRAM_MIN_RETURN_CATCH_TICKS; t++) {
      disc.x = world.players[0].x;
      disc.y = world.players[0].y;
      stepWorld(world, 0, 0, QUIET);
      expect(disc.active, `return tick ${t}`).toBe(true);
    }
    disc.x = world.players[0].x;
    disc.y = world.players[0].y;
    stepWorld(world, 0, 0, QUIET);
    expect(disc.active).toBe(false);
  });

  it('N13-7: a straight committed return never snaps speed mid-air; Curve Pull still steers at the return speed', () => {
    const world = makeWorld(0, { level: 1 });
    const disc = makeReturningDisc(world, 135, 100);
    disc.vy = 2_816;
    for (let t = 0; t < 10; t++) {
      stepWorld(world, 0, 0, QUIET);
      expect([disc.vx, disc.vy]).toEqual([0, 2_816]);
    }
    const curve = makeReturningDisc(world, 100, 100, { mask: fam(1, 1) });
    stepWorld(world, 0, 0, QUIET);
    expect(curve.vx).toBeGreaterThan(0);
    expect(computeReturnSpeedFx(TABLES, curve)).toBe(CHAKRAM_BASE_RETURN_SPEED_FX);
    curve.firedFocused = true;
    curve.upgradeMask = fam(0, 1);
    expect(computeReturnSpeedFx(TABLES, curve)).toBe(2_502);
  });

  it('O03-3: a disc that turns around off-screen flies home; only an outward exit counts as a miss', () => {
    let returned = 0;
    for (let xPx = 25; xPx <= 100; xPx += 5) {
      for (const side of [xPx, 270 - xPx]) {
        const world = makeWorld(0, { level: 6, xPx: side });
        stepWorld(world, FIRE, 0, QUIET);
        const discs = ownDiscs(world);
        const outside = new Set<V07ShotSlotView>();
        for (let t = 0; t < 120; t++) {
          const inbound = discs.filter((d) => d.active && d.returnPhase === 2 && (d.x < 0 ? d.vx > 0 : d.x > 270 * PX && d.vx < 0));
          stepWorld(world, 0, 0, QUIET);
          for (const d of inbound) {
            if (d.x < -8 * PX || d.x > 278 * PX) outside.add(d);
            expect(d.active, `x ${side}: inbound disc dropped at ${d.x / PX}`).toBe(true);
          }
          for (const d of [...outside]) {
            if (d.x >= 0 && d.x <= 270 * PX) {
              outside.delete(d);
              returned += 1;
            }
          }
        }
        expect(outside.size).toBe(0);
      }
    }
    expect(returned).toBeGreaterThan(0);

    const world = makeWorld(0, { level: 6 });
    const p = world.players[0];
    p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
    p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = CHAKRAM_CATCH_SURGE_TICKS;
    const out = makeReturningDisc(world, -10, 200);
    out.vx = -512;
    stepWorld(world, 0, 0, QUIET);
    expect(out.active).toBe(false);
    expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(2);
  });

  it('N13-6: a disc relayed to the wingmate never costs Tempo when it sails off-screen', () => {
    for (const relay of [true, false]) {
      const world = makeWorld(fam(2, 3), { coop: true, xPx: 30, yPx: 330, partnerXPx: relay ? 200 : 100, partnerYPx: 120 });
      const p = world.players[0];
      p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
      p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = CHAKRAM_CATCH_SURGE_TICKS;
      const disc = makeReturningDisc(world, 200, 110);
      let relayed = false;
      let missed = false;
      for (let t = 0; t < 60 && disc.active; t++) {
        stepWorld(world, 0, 0, QUIET);
        for (const ev of getEvents(world.events)) {
          if (ev.type !== 'evolution_proc') continue;
          if (ev.kind === 'chakram_relay') relayed = true;
          if (ev.kind === 'chakram_miss') missed = true;
        }
      }
      expect(disc.active).toBe(false);
      expect({ relayed, missed }).toEqual({ relayed: relay, missed: !relay });
      expect(p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]).toBe(relay ? 4 : 2);
    }
  });

  it('N13-4: the Lv 2 Grand Glaive calibrates around the plane, symmetric left and right', () => {
    const world = makeWorld(fam(0, 3), { level: 2 });
    const p = world.players[0];
    let glaive: V07ShotSlotView | undefined;
    for (let t = 0; t < 200 && glaive === undefined; t++) {
      stepWorld(world, FOCUS, 0, QUIET);
      glaive = ownDiscs(world).find((s) => s.shotClass === CHAKRAM_GUILLOTINE_CLASS);
    }
    expect(glaive!.originX).toBe(p.x);
    const part = spawnEnemy(world, 135, 200, { radiusPx: 9, bossPart: true });
    const scaleAt = (dxPx: number): number => {
      part.x = p.x + fxFromInt(dxPx);
      return overhaulBossHitScaleBps(TABLES, CHAKRAM_BEHAVIOR, p, glaive!, part, true);
    };
    for (let dx = 1; dx <= 24; dx++) expect(scaleAt(dx), `±${dx} px`).toBe(scaleAt(-dx));
  });

  it('N13-5: guard blades re-arm on a heavy enemy every 15 ticks', () => {
    const world = makeWorld(fam(2, 3));
    const p = world.players[0];
    // Covers the whole 44 px ring, so every blade touches it on every tick.
    const heavy = spawnEnemy(world, 135, 330, { radiusPx: 60 });
    let hits = 0;
    for (let t = 0; t < 120; t++) {
      const before = heavy.hpSub;
      stepWorld(world, 0, 0, QUIET);
      if (heavy.hpSub < before) hits += 1;
      heavy.x = p.x;
      heavy.y = p.y;
    }
    expect(ownOrbiters(world)).toHaveLength(4);
    expect(hits).toBeGreaterThanOrEqual(7);
    expect(hits).toBeLessThanOrEqual(9);
  });

  it('R1-Major-3: co-op Wingmate Relay + Fire Shark Solar Flare pays relay once, preserves Solar Flare +50% boost, and exits offscreen with zero Tempo loss', () => {
    // P1 Cobalt Glaive (AEGIS III Wingmate Relay) + P2 Fire Shark (NOVA III Solar Flare).
    const world = makeWorld(fam(2, 3), {
      coop: true,
      partnerWeapon: 'wpn_flamer',
      partnerMask: fam(2, 3),
      level: 6,
      xPx: 30,
      yPx: 330,
      partnerXPx: 190,
      partnerYPx: 200,
      iFrames: 0,
      shieldCharges: 0,
    });
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.capacitorGauge = 0;
    p2.capacitorGauge = 0;
    p1.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
    p1.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = CHAKRAM_CATCH_SURGE_TICKS;

    // Plant P2's Solar Flare anchor directly on P2's lane (190, 200) so the returning disc crosses both P2 and the sun.
    FLAMER_BEHAVIOR.onBomb(getLiveOverhaulContext(world, QUIET), p2, fxFromInt(190), fxFromInt(200));
    const solarAnchor = (world.pools.playerShots as V07ShotSlotView[]).find(
      (s) => s.active && s.pilot === 1 && s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED,
    );
    expect(solarAnchor).toBeDefined();

    // Place a returning core disc just above P2 & the Solar Flare anchor, moving slowly downward through both,
    // plus a stage enemy strictly outside the 40 px Solar Flare anchor radius (200 + 40 + 10 = 250 px) so only the
    // disc's Solar-Flare-boosted hit damages it.
    const disc = makeReturningDisc(world, 190, 192, { pilot: 0, mask: fam(2, 3), damageSub: 2_000 });
    disc.vy = fxFromInt(3);
    const foe = spawnEnemy(world, 190, 265, { radiusPx: 10, hpSub: 100_000 });
    let relayProcs = 0;
    let missProcs = 0;
    let hitSolarBoosted = false;
    const score0 = world.economy.score;

    // Let the disc spend multiple ticks inside P2's 18 px catch radius & Solar Flare anchor, hit the foe, then exit offscreen.
    for (let t = 0; t < 80 && disc.active; t++) {
      const hpBefore = foe.hpSub;
      stepWorld(world, 0, 0, QUIET);
      foe.x = fxFromInt(190);
      foe.y = fxFromInt(265);
      if (foe.hpSub < hpBefore) {
        // Expected boosted return hit: base return (55% of 2_000 = 1_100) + Solar Flare +50% of 2_000 (+1_000) = 2_100.
        const dealt = hpBefore - foe.hpSub;
        expect(dealt).toBeGreaterThan(1_800);
        hitSolarBoosted = true;
      }
      for (const ev of getEvents(world.events)) {
        if (ev.type !== 'evolution_proc') continue;
        if (ev.kind === 'chakram_relay') relayProcs += 1;
        if (ev.kind === 'chakram_miss') missProcs += 1;
      }
    }
    expect(disc.active).toBe(false);
    expect(relayProcs, 'Wingmate Relay triggers exactly once even after Solar Flare stamps orbitCenterPilot').toBe(1);
    expect(missProcs, 'relayed disc never triggers chakram_miss offscreen').toBe(0);
    expect(hitSolarBoosted, 'disc preserves Solar Flare +50% boost on stage hit').toBe(true);
    expect(world.economy.score - score0).toBeGreaterThanOrEqual(CHAKRAM_CATCH_SCORE);
    expect(p1.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS], '3 -> 4 on relay catch, zero loss on offscreen exit').toBe(4);
  });
});

describe('KX-6 catch pay and drop grace', () => {
  it('a kinetic catch pays its Score through the sortie multiplier: +250 becomes +625 at ×2.5', () => {
    const world = makeWorld(0);
    world.economy.medalChainBps = 15_000;
    expect(computeSortieMultiplierBps(world, QUIET)).toBe(25_000);
    const p = world.players[0];
    makeReturningDisc(world, p.x / PX, p.y / PX - 20);
    const before = world.economy.score;
    for (let t = 0; t < 12 && world.economy.score === before; t++) stepWorld(world, 0, 0, QUIET);
    expect(CHAKRAM_CATCH_SCORE).toBe(250);
    expect(world.economy.score - before).toBe(625);
  });

  it.each([
    ['base', 0, CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS],
    ['Catch Chain', fam(1, 2), CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS],
  ] as const)('the %s drop grace lasts its full live ticks across 4 t + 2 t of hit-stop', (_label, mask, grace) => {
    /** Tempo left after a core disc leaves the field `liveTicks` live ticks after a catch. */
    const tempoAfterDrop = (liveTicks: number, hitStop: boolean): number => {
      const world = makeWorld(mask);
      const p = world.players[0];
      p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 3;
      p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 1_000;
      p.overhaulRegs[CHAKRAM_REG.LAST_CATCH_ANY_TICK] = world.tick + 1;
      for (let live = 0; live < liveTicks; live++) {
        if (hitStop && (live === 3 || live === 9)) {
          const freeze = live === 3 ? 4 : 2;
          world.hitStopTicks = freeze;
          for (let i = 0; i < freeze; i++) stepWorld(world, FOCUS, 0, QUIET);
        }
        stepWorld(world, 0, 0, QUIET);
      }
      // Past the left edge and still flying outward: a drop on the very next live tick.
      const disc = makeReturningDisc(world, -10, 200, { mask });
      disc.vx = -512;
      stepWorld(world, 0, 0, QUIET);
      expect(disc.active, 'the disc left the field').toBe(false);
      return p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS]!;
    };
    for (const hitStop of [false, true]) {
      expect(tempoAfterDrop(grace - 1, hitStop), `last grace tick, hitStop=${hitStop}`).toBe(3);
      expect(tempoAfterDrop(grace, hitStop), `first tick past it, hitStop=${hitStop}`).toBe(2);
    }
  });
});
