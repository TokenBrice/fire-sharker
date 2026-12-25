/**
 * Roster v2 Wave 2A (`W2A-Wasp`) — VX-5 Volt Wasp (`wpn_seeker` — Volt Wing-Pods) test suite:
 *   - Base Volt Wing-Pods: pod count by level, trail ring buffer lag, unfocused counter-swivel,
 *     Option 1 Focus Lock (D-023), Phantom Echo translation, Lv 1–6 exact emitted DPS (204..1,170 HP/s),
 *     stationary bare Focused vs Unfocused parity, and zero passive enemy-homing.
 *   - All 9 Overhaul cards across `VECTOR` (0 FOCUS), `WHIP` (1 FLIGHT), and `ESCORT` (2 ROLE),
 *     including D-070 slow floors (>= 4_000 bps) & co-op slow-field budget, D-071 boss-core JAM immunity,
 *     and co-op Wingmate Link 2+2 partner escort.
 *   - Boss calibration (`bossVolleyExpectation`, `bossConditionBps`, `bossVolleyVariant`), all 12 legal
 *     5-pick end builds in `[1.00×, 1.60×]` bare (unfocused & focused, floor & peak), and 2-run determinism.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponLevel } from '@content/types';
import {
  WEAPON_UPGRADES,
  WEAPON_UPGRADES_BY_WEAPON,
  capstoneCount,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  nextUpgradeInFamily,
  type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import {
  BPS_ONE,
  MAX_WING_PODS,
  POD_TRAIL_SAMPLES,
  POD_TRAIL_STEP_FX,
  TICK_HZ,
} from '@sim/constants';
import { ANGLE_UP, divTrunc, fxAtan2, fxFromInt } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import {
  SLOW_FIELD_MIN_SCALE_BPS,
  allocEnemy,
  allocEnemyBullet,
  enemyJammedAt,
  slowFieldScaleAt,
  type EnemyBulletSlot,
  type EnemySlot,
} from '@sim/state/pools';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  createWorldState,
  initPilotPodTrail,
  restoreWorldState,
  type WorldState,
} from '@sim/state/world';
import { stepWorld } from '@sim/step';
import {
  SEEKER_BEHAVIOR,
  SHOT_BEHAVIOR,
  FLAMER_BEHAVIOR,
  getOverhaulContext,
  overhaulBossFloorTargetBps,
  overhaulBossHitScaleBps,
  overhaulBossPeakTargetBps,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from '@sim/systems/weapons/index';
import { SEEKER_REG, activeWaspPodCount } from '@sim/systems/weapons/seeker';
import { createV07WorldInit } from '../bots/campaignBots';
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

const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
/** Ranks I..`rank` of family `f` (`0` vector, `1` whip, `2` escort). */
const fam = (f: number, rank: number): number => ((1 << rank) - 1) << (f * 3);

function makeWorld(
  mask: number,
  opts: { coop?: boolean; partnerMask?: number; level?: WeaponLevel; xPx?: number; yPx?: number; partnerXPx?: number; partnerYPx?: number } = {},
): WorldState {
  const coop = opts.coop === true;
  const init = createV07WorldInit({
    seed: 7,
    sectorId: 'sec_1_emerald_foothills',
    mode: coop ? 'coop' : 'solo',
    weapons: coop ? ['wpn_seeker', 'wpn_seeker'] : ['wpn_seeker', null],
    startWeaponLevel: opts.level ?? 6,
    registry: QUIET,
  });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(opts.xPx ?? 135);
  p.y = p.prevY = fxFromInt(opts.yPx ?? 300);
  p.iFrames = 100_000;
  initPilotPodTrail(p);
  if (coop) {
    const q = world.players[1];
    q.upgradeMask = opts.partnerMask ?? 0;
    q.x = q.prevX = fxFromInt(opts.partnerXPx ?? 185);
    q.y = q.prevY = fxFromInt(opts.partnerYPx ?? 300);
    q.iFrames = 100_000;
    initPilotPodTrail(q);
  }
  return world;
}

function spawnEnemy(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: { layer?: 'air' | 'ground'; radiusPx?: number; bossPart?: boolean; bossCore?: boolean; armorBps?: number; hpSub?: number } = {},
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
  if (opts.bossPart === true || opts.bossCore === true) {
    e.bossPartId = opts.bossCore === true ? 'boss_s1_colossus_core' : 'boss_s1_colossus_turret_fl';
  }
  if (opts.bossCore === true) {
    world.boss.active = true;
    world.boss.coreUid = e.uid;
    world.boss.coreUids = [e.uid];
  }
  return e;
}

function spawnBullet(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: { ordnance?: 'missile' | 'none'; vx?: number; vy?: number; isBeam?: boolean } = {},
): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = opts.vx ?? 0;
  b.vy = opts.vy ?? 0;
  b.radiusFx = 768;
  b.maxAgeTicks = 100_000;
  b.ordnanceKind = opts.ordnance ?? 'missile';
  b.sourceEnemyUid = -1;
  b.hpSub = b.maxHpSub = 1_000_000;
  if (opts.isBeam === true) {
    b.isBeam = true;
    b.lengthFx = fxFromInt(60);
    b.ordnanceKind = 'none';
  }
  return b;
}

function ownShots(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return (world.pools.playerShots as unknown as V07ShotSlotView[]).filter((s) => s.active && s.pilot === pilot);
}

function ownPrimaries(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return ownShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.STANDARD && s.genDepth === 0);
}

function signedAngleDelta(ang: number, ref: number = ANGLE_UP): number {
  let d = (ang - ref) & 1023;
  if (d >= 512) d -= 1024;
  return d;
}

function legalEndBuilds(): number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let f = 0; f < 3; f++) {
      const card = nextUpgradeInFamily('wpn_seeker', f, mask);
      if (card === null || (card.isCapstone && capstoneCount(mask) >= 1)) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, 5);
  return [...out].sort((a, b) => a - b);
}

function withForcedCondition<T>(conditionBps: number, fn: () => T): T {
  const handler = SEEKER_BEHAVIOR as WeaponBehaviorHandler;
  const prev = handler.bossConditionBps;
  handler.bossConditionBps = () => conditionBps;
  try {
    return fn();
  } finally {
    if (prev !== undefined) handler.bossConditionBps = prev;
    else delete handler.bossConditionBps;
  }
}

function measureBossDamage(
  mask: number,
  distPx: number,
  focused: boolean,
  conditionBps: number,
  opts: { level?: WeaponLevel; dxPx?: number; radiusPx?: number; triggerGraze?: boolean } = {},
): number {
  return withForcedCondition(conditionBps, () => {
    const world = makeWorld(mask, { level: opts.level ?? 6, xPx: 135, yPx: 346 });
    const p = world.players[0];
    const px = p.x;
    const py = p.y;
    const part = spawnEnemy(world, 135 + (opts.dxPx ?? 0), 346 - distPx, {
      radiusPx: opts.radiusPx ?? 20,
      bossPart: true,
    });
    const ex = part.x;
    const ey = part.y;
    let measured = 0;
    const ctx = getOverhaulContext(world, TABLES);
    for (let t = 0; t < 360; t++) {
      if (opts.triggerGraze === true && t % 60 === 0) {
        const b = spawnBullet(world, 135, 346, { ordnance: 'none' });
        SEEKER_BEHAVIOR.onGraze(ctx, p, b);
        b.active = false;
      }
      const before = part.hpSub;
      stepWorld(world, focused ? FOCUS : FIRE, 0, QUIET);
      if (t >= 60) measured += before - part.hpSub;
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
  });
}

/* ------------------------------------------------------------------ */
/* Base Weapon: Volt Wing-Pods                                         */
/* ------------------------------------------------------------------ */

describe('VX-5 Volt Wasp base weapon — Volt Wing-Pods', () => {
  it('registers 9 Overhaul cards, 6 tiers, and activeWaspPodCount returns 1/2/3/4/4/4', () => {
    expect(WEAPON_UPGRADES_BY_WEAPON.wpn_seeker).toHaveLength(9);
    expect(CONTENT_REGISTRY.weapons.wpn_seeker.tiers).toHaveLength(6);
    expect(([1, 2, 3, 4, 5, 6] as const).map(activeWaspPodCount)).toEqual([1, 2, 3, 4, 4, 4]);
  });

  it('stationary Lv 1–6 delivers exact emitted DPS (240/384/540/720/930/1200 HP/s) and 100% identical Focused vs Unfocused volleys (D-023)', () => {
    const expectedDps = [240, 384, 540, 720, 930, 1_200] as const;
    for (let lv = 1; lv <= 6; lv++) {
      const level = lv as WeaponLevel;
      const tier = getWeaponTier(QUIET.weapons.wpn_seeker, level);
      const freeWorld = makeWorld(0, { level });
      const focusWorld = makeWorld(0, { level });
      stepWorld(freeWorld, FIRE, 0, QUIET);
      stepWorld(focusWorld, FOCUS, 0, QUIET);

      const freeShots = ownPrimaries(freeWorld);
      const focusShots = ownPrimaries(focusWorld);
      const expectedCount = 2 + activeWaspPodCount(level) * (level >= 5 ? 2 : 1);
      expect(freeShots, `Lv ${level} count`).toHaveLength(expectedCount);
      expect(focusShots, `Lv ${level} focused count`).toHaveLength(expectedCount);

      const volleySub = freeShots.reduce((s, sh) => s + sh.damageSub, 0);
      const emittedDpsHp = divTrunc(volleySub * TICK_HZ, tier.cooldownTicks) / 100;
      expect(emittedDpsHp, `Lv ${level} emitted DPS`).toBe(expectedDps[lv - 1]);
      expect(freeWorld.players[0].fireCooldownTicks).toBe(tier.cooldownTicks);
      expect(focusWorld.players[0].fireCooldownTicks).toBe(tier.cooldownTicks);

      // Every bolt matches identically in origin, velocity, angle, damage, pierce, and class.
      for (let i = 0; i < freeShots.length; i++) {
        const a = freeShots[i]!;
        const b = focusShots[i]!;
        expect([b.originX, b.originY, b.vx, b.vy, b.angleAng, b.damageSub, b.pierceRemaining, b.shotClass, b.tendrilIdx]).toEqual([
          a.originX,
          a.originY,
          a.vx,
          a.vy,
          a.angleAng,
          a.damageSub,
          a.pierceRemaining,
          a.shotClass,
          a.tendrilIdx,
        ]);
      }

      // Hull twin at ±6 px (±1_536 Fx); Lv 5–6 pod twin bolts at ±3 px (±768 Fx) laterally.
      const hull = freeShots.filter((s) => s.shotClass === 1);
      expect(hull.map((s) => s.originX - fxFromInt(135)).sort((x, y) => x - y)).toEqual([-1_536, 1_536]);
      if (level >= 5) {
        for (let k = 0; k < MAX_WING_PODS; k++) {
          const podBolts = freeShots.filter((s) => s.shotClass === 2 && s.tendrilIdx === k);
          expect(podBolts).toHaveLength(2);
          expect(podBolts.map((s) => s.originX - fxFromInt(135)).sort((x, y) => x - y)).toEqual([-768, 768]);
          expect(podBolts.every((s) => s.originY === fxFromInt(300) + (k + 1) * 3_072)).toBe(true);
        }
      }
    }
  });

  it('Lv 5–6 twin pod bolts both hit a 16 px target straight ahead', () => {
    const world = makeWorld(0, { level: 6, yPx: 300 });
    const foe = spawnEnemy(world, 135, 220, { radiusPx: 8 });
    const startHp = foe.hpSub;
    stepWorld(world, FIRE, 0, QUIET);
    for (let t = 0; t < 25; t++) {
      stepWorld(world, 0, 0, QUIET);
      foe.x = fxFromInt(135);
      foe.y = fxFromInt(220);
      foe.vx = 0;
      foe.vy = 0;
    }
    const tier6Volley = 2 * 1_000 + 8 * 750;
    expect(startHp - foe.hpSub).toBe(tier6Volley);
  });

  it('unfocused movement populates trail ring buffer with 12/24/36/48 px pod lag and counter-swivels up to ±25° (±72 Ang)', () => {
    const world = makeWorld(0, { level: 6, xPx: 60, yPx: 260 });
    const p = world.players[0];
    // Move right for 25 ticks (~68.75 px > 48 px full trail length, steerBps reaches +10_000).
    for (let t = 0; t < 25; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    expect(p.steerBps).toBe(10_000);
    // Pods trail strictly left of the pilot along y = 260 px at ~12, 24, 36, 48 px behind.
    for (let k = 0; k < MAX_WING_PODS; k++) {
      const expectedLagFx = (k + 1) * 3_072;
      const actualLagFx = p.x - p.podPosX[k]!;
      expect(p.podPosY[k]).toBe(fxFromInt(260));
      expect(actualLagFx).toBeGreaterThanOrEqual(expectedLagFx);
      expect(actualLagFx).toBeLessThan(expectedLagFx + POD_TRAIL_STEP_FX);
      // Strafing right counter-swivels left (-72 Ang from ANGLE_UP).
      expect(signedAngleDelta(p.podAimAng[k]!)).toBe(-72);
    }

    // Reversing left steers back to -10_000 and counter-swivels right (+72 Ang).
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.LEFT, 0, QUIET);
    expect(p.steerBps).toBe(-10_000);
    for (let k = 0; k < MAX_WING_PODS; k++) {
      expect(signedAngleDelta(p.podAimAng[k]!)).toBe(72);
    }

    // Huge single-tick teleport caps trail advance cleanly at POD_TRAIL_SAMPLES (16) steps.
    const tele = makeWorld(0, { level: 4, xPx: 40, yPx: 300 });
    const tp = tele.players[0];
    stepWorld(tele, 0, 0, QUIET);
    tp.prevX = tp.x;
    tp.prevY = tp.y;
    tp.x = fxFromInt(240);
    SEEKER_BEHAVIOR.stepPilot(getOverhaulContext(tele, TABLES), tp);
    expect(tp.podTrailX).toHaveLength(POD_TRAIL_SAMPLES);
    expect(tp.podPosX[0]!).toBeGreaterThan(fxFromInt(180));
  });

  it('Option 1 Focus Lock (D-023) freezes pod relative offsets and swivel angle without pushing trail samples', () => {
    const world = makeWorld(0, { level: 6, xPx: 60, yPx: 260 });
    const p = world.players[0];
    for (let t = 0; t < 20; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);

    const lockedRelX = p.podPosX.map((x) => x - p.x);
    const lockedRelY = p.podPosY.map((y) => y - p.y);
    const lockedAim = [...p.podAimAng];
    const headBefore = p.podTrailHead;
    const resBefore = p.podTrailResidualFx;
    expect(lockedRelX[3]).toBeLessThan(-10_000);
    expect(signedAngleDelta(lockedAim[0]!)).toBe(-72);

    // Hold Focus and micro-dodge up-left for 15 ticks: formation translates rigidly, trail does NOT advance.
    for (let t = 0; t < 15; t++) {
      stepWorld(world, INPUT_BIT.FOCUS | INPUT_BIT.LEFT | INPUT_BIT.UP, 0, QUIET);
      expect(p.podTrailHead).toBe(headBefore);
      expect(p.podTrailResidualFx).toBe(resBefore);
      for (let k = 0; k < MAX_WING_PODS; k++) {
        expect(p.podPosX[k]! - p.x).toBe(lockedRelX[k]);
        expect(p.podPosY[k]! - p.y).toBe(lockedRelY[k]);
        expect(p.podAimAng[k]).toBe(lockedAim[k]);
      }
    }

    // Releasing Focus while still does NOT snap pods back to the old pre-focus coordinates.
    const posBeforeRelease = [...p.podPosY];
    stepWorld(world, 0, 0, QUIET);
    expect(p.podPosY).toEqual(posBeforeRelease);
  });

  it('Phantom Echo shifts pod firing origins by (echo - lastReal) without corrupting podTrail', () => {
    const world = makeWorld(0, { level: 4, xPx: 80, yPx: 280 });
    const p = world.players[0];
    for (let t = 0; t < 12; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    const trailXBefore = [...p.podTrailX];
    const trailYBefore = [...p.podTrailY];
    const podRelX = p.podPosX.map((x) => x - p.x);
    const podRelY = p.podPosY.map((y) => y - p.y);

    p.echoTicks = 30;
    p.echoX = fxFromInt(200);
    p.echoY = fxFromInt(220);
    stepWorld(world, FIRE, 0, QUIET);

    const podShots = ownPrimaries(world).filter((s) => s.shotClass === 2);
    expect(podShots).toHaveLength(4);
    for (const s of podShots) {
      expect(s.originX).toBe(p.echoX + podRelX[s.tendrilIdx]!);
      expect(s.originY).toBe(p.echoY + podRelY[s.tendrilIdx]!);
    }
    expect(p.podTrailX).toEqual(trailXBefore);
    expect(p.podTrailY).toEqual(trailYBefore);
  });

  it('zero passive full-screen enemy-homing: bolts fly strictly ballistic regardless of off-axis enemies', () => {
    const world = makeWorld(0, { level: 6, xPx: 100, yPx: 300 });
    spawnEnemy(world, 180, 220);
    stepWorld(world, FIRE, 0, QUIET);
    const initial = ownPrimaries(world).map((s) => ({ uid: s.uid, vx: s.vx, vy: s.vy, ang: s.angleAng, turn: s.turnRateAng }));
    expect(initial.length).toBeGreaterThan(0);
    expect(initial.every((s) => s.turn === 0)).toBe(true);

    for (let t = 0; t < 20; t++) stepWorld(world, 0, 0, QUIET);
    for (const s of ownPrimaries(world)) {
      const initShot = initial.find((x) => x.uid === s.uid);
      if (!initShot) continue;
      expect(s.turnRateAng).toBe(0);
      expect(s.vx).toBe(initShot.vx);
      expect(s.vy).toBe(initShot.vy);
      expect(s.angleAng).toBe(initShot.ang);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Family 0: VECTOR (0 FOCUS)                                          */
/* ------------------------------------------------------------------ */

describe('VECTOR (0 FOCUS) — Pincer Lock / Crossfire Lattice / Focus Array', () => {
  it('Pincer Lock: focused pods aim directly at (p.x, p.y - 160 px) via fxAtan2 and gain +1 pierce (pod bolts only)', () => {
    const world = makeWorld(fam(0, 1), { level: 4, xPx: 70, yPx: 280 });
    const p = world.players[0];
    // Sculpt pods trailing to the left first.
    for (let t = 0; t < 20; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    stepWorld(world, FOCUS, 0, QUIET);

    const focusX = p.x;
    const focusY = p.y - 40_960;
    const shots = ownPrimaries(world);
    const hull = shots.filter((s) => s.shotClass === 1);
    const pods = shots.filter((s) => s.shotClass === 2);
    expect(hull.every((s) => s.pierceRemaining === 1)).toBe(true);
    expect(pods).toHaveLength(4);
    for (const s of pods) {
      const k = s.tendrilIdx;
      const expectedAng = fxAtan2(focusY - p.podPosY[k]!, focusX - p.podPosX[k]!) & 1023;
      expect(p.podAimAng[k]).toBe(expectedAng);
      expect(s.angleAng).toBe(expectedAng);
      expect(signedAngleDelta(s.angleAng)).toBeGreaterThan(0); // angled right toward focal point ahead of plane
      expect(s.pierceRemaining).toBe(2);
    }

    // Unfocused: no +1 pierce bonus on Lv 4 pod bolts (stays at base Lv 4 pierce = 1).
    const freeWorld = makeWorld(fam(0, 1), { level: 4, xPx: 135, yPx: 280 });
    stepWorld(freeWorld, FIRE, 0, QUIET);
    expect(ownPrimaries(freeWorld).filter((s) => s.shotClass === 2).every((s) => s.pierceRemaining === 1)).toBe(true);
  });

  it('Crossfire Lattice: focused outer pods cross-aim symmetrically across the focal zone, carry 40% armor pen, and shred stage armor once per tick per target (deterministic across in-place restoreWorldState)', () => {
    const world = makeWorld(fam(0, 2), { level: 6, xPx: 135, yPx: 300 });
    stepWorld(world, FOCUS, 0, QUIET);
    const podShots = ownPrimaries(world).filter((s) => s.shotClass === 2);
    expect(podShots).toHaveLength(8);
    expect(podShots.every((s) => s.armorPenBps === 4_000)).toBe(true);

    // Pods 0 & 1 converge dead center (0°), pod 2 aims slightly left, pod 3 mirrors symmetrically right.
    const angFor = (k: number): number => signedAngleDelta(podShots.find((s) => s.tendrilIdx === k)!.angleAng);
    expect(angFor(0)).toBe(0);
    expect(angFor(1)).toBe(0);
    expect(angFor(2)).toBeLessThan(0);
    expect(angFor(3)).toBe(-angFor(2));

    // Same-tick dedupe on stage armor shred; boss parts never shredded.
    const ctx = getOverhaulContext(world, TABLES);
    const p = world.players[0];
    const stageFoe = spawnEnemy(world, 135, 200, { armorBps: 5_000 });
    const bossPart = spawnEnemy(world, 135, 180, { bossPart: true, armorBps: 5_000 });
    SEEKER_BEHAVIOR.onShotHit(ctx, p, podShots[0]!, stageFoe, podShots[0]!.damageSub);
    SEEKER_BEHAVIOR.onShotHit(ctx, p, podShots[1]!, stageFoe, podShots[1]!.damageSub);
    expect(stageFoe.armorBps).toBe(3_000); // 5_000 * (1 - 0.4) = 3_000, shredded once
    world.tick += 1;
    SEEKER_BEHAVIOR.onShotHit(ctx, p, podShots[0]!, stageFoe, podShots[0]!.damageSub);
    expect(stageFoe.armorBps).toBe(1_800); // next tick shreds again
    SEEKER_BEHAVIOR.onShotHit(ctx, p, podShots[0]!, bossPart, podShots[0]!.damageSub);
    expect(bossPart.armorBps).toBe(5_000);

    // Regression (Review 1 Astra #1): in-place restoreWorldState into the SAME world immediately before shred
    // must replay with identical armor and identical state hash.
    const replayWorld = makeWorld(fam(0, 2), { level: 6, xPx: 135, yPx: 300 });
    const foe = spawnEnemy(replayWorld, 135, 240, { radiusPx: 14, armorBps: 5_000 });
    for (let t = 0; t < 5; t++) {
      foe.x = fxFromInt(135);
      foe.y = fxFromInt(240);
      stepWorld(replayWorld, FOCUS, 0, QUIET);
    }
    const snap = cloneWorldState(replayWorld);
    stepWorld(replayWorld, FOCUS, 0, QUIET);
    const firstHash = computeStateHash(replayWorld);
    const firstArmor = replayWorld.pools.enemies[0]!.armorBps;
    expect(firstArmor).toBeLessThan(5_000);
    restoreWorldState(replayWorld, snap);
    stepWorld(replayWorld, FOCUS, 0, QUIET);
    expect(replayWorld.pools.enemies[0]!.armorBps).toBe(firstArmor);
    expect(computeStateHash(replayWorld)).toBe(firstHash);

    // Unfocused: zero armorPenBps.
    const freeWorld = makeWorld(fam(0, 2), { level: 6 });
    stepWorld(freeWorld, FIRE, 0, QUIET);
    expect(ownPrimaries(freeWorld).every((s) => s.armorPenBps === 0)).toBe(true);
  });

  it('Focus Array: 45t Focus hold triggers 180t array that cuts ordnance, damages non-boss foes on cadence (0 boss damage), and raises boss condition to 10_000', () => {
    const world = makeWorld(fam(0, 3), { level: 6, xPx: 135, yPx: 300 });
    const p = world.players[0];
    for (let t = 0; t < 44; t++) stepWorld(world, INPUT_BIT.FOCUS, 0, QUIET);
    expect(p.overhaulRegs[SEEKER_REG.ARRAY_TICKS]).toBe(0);

    // 45th tick activates Focus Array (180t -> 179t after same-tick decrement).
    stepWorld(world, INPUT_BIT.FOCUS, 0, QUIET);
    expect(p.overhaulRegs[SEEKER_REG.ARRAY_TICKS]).toBe(179);
    expect(getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'focus_array')).toBe(true);

    // Fire a volley while array is live: boss condition reaches full peak (10_000).
    stepWorld(world, FOCUS, 0, QUIET);
    const liveShot = ownPrimaries(world)[0]!;
    expect(liveShot.conditionBps).toBe(BPS_ONE);
    // Clear the fired bolts so only Focus Array link damage is measured next.
    for (const s of world.pools.playerShots) s.active = false;

    // Array links damage non-boss foe ahead, never boss part, cut ordnance, never standard bullets.
    const stageFoe = spawnEnemy(world, 135, 220);
    const bossPart = spawnEnemy(world, 135, 210, { bossPart: true });
    const missile = spawnBullet(world, 135, 240, { ordnance: 'missile' });
    const stdBullet = spawnBullet(world, 135, 240, { ordnance: 'none' });
    const stageHp0 = stageFoe.hpSub;
    const bossHp0 = bossPart.hpSub;

    for (let t = 0; t < 15; t++) stepWorld(world, INPUT_BIT.FOCUS, 0, QUIET);
    expect(stageFoe.hpSub).toBeLessThan(stageHp0);
    expect(bossPart.hpSub).toBe(bossHp0);
    expect(missile.active).toBe(false);
    expect(stdBullet.active).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Family 1: WHIP (1 FLIGHT)                                           */
/* ------------------------------------------------------------------ */

describe('WHIP (1 FLIGHT) — Pendulum Whip / Brake Snap / Volt Overdrive', () => {
  it('Pendulum Whip: unfocused swivel reaches ±102 Ang (±36°) and bolt speed scales +15% in both focused and unfocused states', () => {
    const baseFree = makeWorld(0, { level: 6 });
    const whipFree = makeWorld(fam(1, 1), { level: 6, xPx: 60, yPx: 260 });
    const whipFocus = makeWorld(fam(1, 1), { level: 6 });
    stepWorld(baseFree, FIRE, 0, QUIET);
    stepWorld(whipFocus, FOCUS, 0, QUIET);

    const baseHullVy = Math.abs(ownPrimaries(baseFree).find((s) => s.shotClass === 1)!.vy);
    const basePodVy = Math.abs(ownPrimaries(baseFree).find((s) => s.shotClass === 2)!.vy);
    const whipFocusHullVy = Math.abs(ownPrimaries(whipFocus).find((s) => s.shotClass === 1)!.vy);
    const whipFocusPodVy = Math.abs(ownPrimaries(whipFocus).find((s) => s.shotClass === 2)!.vy);
    expect(whipFocusHullVy).toBe(Math.trunc((baseHullVy * 11_500) / BPS_ONE));
    expect(whipFocusPodVy).toBe(Math.trunc((basePodVy * 11_500) / BPS_ONE));

    for (let t = 0; t < 20; t++) stepWorld(whipFree, INPUT_BIT.RIGHT, 0, QUIET);
    expect(whipFree.players[0].steerBps).toBe(10_000);
    expect(signedAngleDelta(whipFree.players[0].podAimAng[0]!)).toBe(-102);

    stepWorld(whipFree, FIRE | INPUT_BIT.RIGHT, 0, QUIET);
    const whipFreeHullVy = Math.abs(ownPrimaries(whipFree).find((s) => s.shotClass === 1)!.vy);
    expect(whipFreeHullVy).toBe(whipFocusHullVy);
  });

  it('Brake Snap: move then stop 8t snaps pods forward, splashes non-boss only, and jams foes/turrets while respecting D-071 boss-core immunity', () => {
    const world = makeWorld(fam(1, 2), { level: 4, xPx: 100, yPx: 260 });
    const p = world.players[0];
    // Move for 5 ticks to arm Brake Snap.
    for (let t = 0; t < 5; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    expect(p.overhaulRegs[SEEKER_REG.BRAKE_ARMED]).toBe(1);
    const podYBeforeSnap = p.podPosY[0]!;

    // Place targets ahead of the plane where the vanguard snap lands.
    const snapX = Math.trunc(p.x / PX) - 10;
    const snapY = Math.trunc(p.y / PX) - 10;
    const stageFoe = spawnEnemy(world, snapX, snapY, { radiusPx: 8 });
    const bossTurret = spawnEnemy(world, snapX + 10, snapY, { radiusPx: 8, bossPart: true });
    const bossCore = spawnEnemy(world, snapX - 10, snapY, { radiusPx: 8, bossCore: true });
    const stageHp0 = stageFoe.hpSub;
    const turretHp0 = bossTurret.hpSub;
    const coreHp0 = bossCore.hpSub;

    // 7 ticks still: not triggered yet.
    for (let t = 0; t < 7; t++) stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[SEEKER_REG.BRAKE_ARMED]).toBe(1);
    expect(stageFoe.hpSub).toBe(stageHp0);

    // 8th tick still: triggers once and physically snaps trailing pods forward ahead of plane!
    stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[SEEKER_REG.BRAKE_ARMED]).toBe(0);
    expect(p.podPosY[0]!).toBeLessThan(podYBeforeSnap);
    expect(p.podPosY[0]!).toBeLessThan(p.y);
    expect(getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'brake_snap')).toBe(true);
    expect(stageFoe.hpSub).toBeLessThan(stageHp0);
    expect(bossTurret.hpSub).toBe(turretHp0);
    expect(bossCore.hpSub).toBe(coreHp0);
    // JAM checks (D-071): stage foe 60t, boss turret 37.5% (22t) + 120t immunity, boss core NEVER jammed.
    expect(enemyJammedAt(stageFoe, world.tick - 1)).toBe(true);
    expect(stageFoe.jamUntilTick - (world.tick - 1)).toBe(60);
    expect(enemyJammedAt(bossTurret, world.tick - 1)).toBe(true);
    expect(bossTurret.jamUntilTick - (world.tick - 1)).toBe(22);
    expect(bossTurret.jamImmuneUntilTick - bossTurret.jamUntilTick).toBe(120);
    expect(bossCore.jamUntilTick).toBe(0);

    // Staying still longer does NOT trigger again until pilot moves.
    const stageHpAfter = stageFoe.hpSub;
    for (let t = 0; t < 16; t++) stepWorld(world, 0, 0, QUIET);
    expect(stageFoe.hpSub).toBe(stageHpAfter);

    // Moving re-arms it.
    stepWorld(world, INPUT_BIT.LEFT, 0, QUIET);
    expect(p.overhaulRegs[SEEKER_REG.BRAKE_ARMED]).toBe(1);
  });

  it('Volt Overdrive: graze grants 120t +15% cadence and 12t non-boss volt arcs (0 boss arc damage) while staying inside D-076 boss band', () => {
    const world = makeWorld(fam(1, 3), { level: 6, xPx: 135, yPx: 300 });
    const p = world.players[0];
    const ctx = getOverhaulContext(world, TABLES);
    const grazeBullet = spawnBullet(world, 135, 300, { ordnance: 'none' });
    SEEKER_BEHAVIOR.onGraze(ctx, p, grazeBullet);
    grazeBullet.active = false;
    expect(p.overhaulRegs[SEEKER_REG.OVERDRIVE_TICKS]).toBe(120);

    const stageFoe = spawnEnemy(world, 135, 250);
    const bossPart = spawnEnemy(world, 135, 255, { bossPart: true });
    const stageHp0 = stageFoe.hpSub;
    const bossHp0 = bossPart.hpSub;

    // Step 36 ticks without firing weapons: arcs discharge every 12t on non-boss only.
    for (let t = 0; t < 36; t++) stepWorld(world, 0, 0, QUIET);
    expect(stageFoe.hpSub).toBeLessThan(stageHp0);
    expect(bossPart.hpSub).toBe(bossHp0);

    // Cadence bonus: firing for 120t during Overdrive emits ~15% more volleys than bare Lv 6 (30 volleys -> ~34-35).
    const countVolleys = (overdrive: boolean): number => {
      const w = makeWorld(overdrive ? fam(1, 3) : 0, { level: 6 });
      const c = getOverhaulContext(w, TABLES);
      if (overdrive) {
        const b = spawnBullet(w, 135, 300, { ordnance: 'none' });
        SEEKER_BEHAVIOR.onGraze(c, w.players[0], b);
        b.active = false;
      }
      for (let t = 0; t < 120; t++) stepWorld(w, FIRE, 0, QUIET);
      return w.players[0].volleyCounter;
    };
    const bareVolleys = countVolleys(false);
    const odVolleys = countVolleys(true);
    expect(bareVolleys).toBe(30);
    expect(odVolleys).toBeGreaterThanOrEqual(34);
    expect(odVolleys).toBeLessThanOrEqual(35);

    // Even with continuous Volt Overdrive active, realized boss DPS stays calibrated inside [1.00×, 1.60×] bare!
    const bareBoss = measureBossDamage(0, 140, false, BPS_ONE);
    const odBoss = measureBossDamage(fam(1, 3) | fam(0, 2), 140, true, BPS_ONE, { triggerGraze: true });
    const ratio = odBoss / bareBoss;
    expect(ratio).toBeGreaterThanOrEqual(1.0);
    expect(ratio).toBeLessThanOrEqual(1.6);
  });
});

/* ------------------------------------------------------------------ */
/* Family 2: ESCORT (2 ROLE)                                           */
/* ------------------------------------------------------------------ */

describe('ESCORT (2 ROLE) — Pod Cutters / Static Screen / Wingmate Link', () => {
  it('Pod Cutters: cuts ordnance within 56 px of active pods, leaves standard bullets intact, and zaps non-boss foes on 15t cadence', () => {
    const world = makeWorld(fam(2, 1), { level: 4, xPx: 135, yPx: 260 });
    const nearMissile = spawnBullet(world, 135 + 40, 260 + 12, { ordnance: 'missile' });
    const farMissile = spawnBullet(world, 135 + 80, 260 + 12, { ordnance: 'missile' });
    const stdBullet = spawnBullet(world, 135 + 20, 260 + 12, { ordnance: 'none' });
    const stageFoe = spawnEnemy(world, 135 + 30, 260 + 24);
    const bossPart = spawnEnemy(world, 135 + 20, 260 + 24, { bossPart: true });
    const stageHp0 = stageFoe.hpSub;
    const bossHp0 = bossPart.hpSub;

    for (let t = 0; t < 16; t++) stepWorld(world, 0, 0, QUIET);
    expect(nearMissile.active).toBe(false);
    expect(farMissile.active).toBe(true);
    expect(stdBullet.active).toBe(true);
    expect(stageFoe.hpSub).toBeLessThan(stageHp0);
    expect(bossPart.hpSub).toBe(bossHp0);
  });

  it('Static Screen: bridges pods with 55% slow segments (>= 40% D-070), cuts ordnance on links, never slows beams, and respects co-op slow slots', () => {
    const world = makeWorld(fam(2, 2), { level: 4, xPx: 135, yPx: 260 });
    const missileOnLink = spawnBullet(world, 135, 260 + 20, { ordnance: 'missile' });
    const beamOnLink = spawnBullet(world, 135, 260 + 20, { isBeam: true, vx: 0, vy: 512 });
    const beamY0 = beamOnLink.y;
    stepWorld(world, 0, 0, QUIET);

    expect(missileOnLink.active).toBe(false);
    // Slow field between plane (260) and pod 0 (272) slows bullets to 5_500 bps (>= 4_000 bps floor).
    const scale = slowFieldScaleAt(world.slowFields, fxFromInt(135), fxFromInt(266));
    expect(scale).toBe(5_500);
    expect(scale).toBeGreaterThanOrEqual(SLOW_FIELD_MIN_SCALE_BPS);
    // Beams are never slowed by slow fields.
    expect(beamOnLink.y - beamY0).toBe(512);

    // Co-op: both Wasps respect their 4-slot share of the 8-slot pool.
    const coop = makeWorld(fam(2, 2), { coop: true, partnerMask: fam(2, 2), level: 6, xPx: 90, yPx: 260, partnerXPx: 180, partnerYPx: 260 });
    stepWorld(coop, 0, 0, QUIET);
    const p1Fields = coop.slowFields.filter((f) => f.active && f.ownerPilot === 0);
    const p2Fields = coop.slowFields.filter((f) => f.active && f.ownerPilot === 1);
    expect(p1Fields.length).toBeLessThanOrEqual(4);
    expect(p2Fields.length).toBeLessThanOrEqual(4);
    expect(p1Fields.length).toBe(4);
    expect(p2Fields.length).toBe(4);
  });

  it('Wingmate Link: solo spawns 4 orbiters + 45% slow circle; co-op within 112 px splits 2+2 to Alive partner; orbiters cut ordnance and jam non-boss 40t', () => {
    // Solo mode: 4 orbiters ring self + 4_500 bps circular slow field.
    const solo = makeWorld(fam(2, 3), { level: 6, xPx: 135, yPx: 260 });
    stepWorld(solo, 0, 0, QUIET);
    const soloOrbiters = ownShots(solo).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(soloOrbiters).toHaveLength(4);
    expect(soloOrbiters.every((o) => o.orbitCenterPilot === -1)).toBe(true);
    const soloScale = slowFieldScaleAt(solo.slowFields, fxFromInt(135 + 25), fxFromInt(260));
    expect(soloScale).toBe(4_500);
    expect(soloScale).toBeGreaterThanOrEqual(SLOW_FIELD_MIN_SCALE_BPS);

    // Orbiter hits jam non-boss foes 40t, cut ordnance, and never damage boss parts.
    const foe = spawnEnemy(solo, 135 + 40, 260, { radiusPx: 12 });
    const bossPart = spawnEnemy(solo, 135 - 40, 260, { radiusPx: 12, bossPart: true });
    const missile = spawnBullet(solo, 135, 260 - 40, { ordnance: 'missile' });
    const bossHp0 = bossPart.hpSub;
    for (let t = 0; t < 25; t++) stepWorld(solo, 0, 0, QUIET);
    expect(enemyJammedAt(foe, solo.tick - 1)).toBe(true);
    expect(foe.jamUntilTick).toBeGreaterThan(solo.tick);
    expect(bossPart.hpSub).toBe(bossHp0);
    expect(missile.active).toBe(false);

    // Co-op within 112 px: 2 orbiters ring partner (pilot 1) and 2 ring self (-1).
    const coop = makeWorld(fam(2, 3), { coop: true, partnerMask: 0, xPx: 100, yPx: 260, partnerXPx: 180, partnerYPx: 260 });
    stepWorld(coop, 0, 0, QUIET);
    const coopOrbiters = ownShots(coop, 0).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(coopOrbiters).toHaveLength(4);
    expect(coopOrbiters.filter((o) => o.orbitCenterPilot === 1)).toHaveLength(2);
    expect(coopOrbiters.filter((o) => o.orbitCenterPilot === -1)).toHaveLength(2);

    // Partner moves beyond 112 px: all 4 orbiters snap back to self and solo slow circle returns.
    coop.players[1].x = coop.players[1].prevX = fxFromInt(240);
    stepWorld(coop, 0, 0, QUIET);
    const recalled = ownShots(coop, 0).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(recalled).toHaveLength(4);
    expect(recalled.every((o) => o.orbitCenterPilot === -1)).toBe(true);
    expect(slowFieldScaleAt(coop.slowFields, fxFromInt(100 + 25), fxFromInt(260))).toBe(4_500);
  });
});

/* ------------------------------------------------------------------ */
/* Boss Calibration, 12 End Builds & 2-Run Determinism                 */
/* ------------------------------------------------------------------ */

describe('boss condition, 12 legal end builds & 2-run determinism', () => {
  it('bossConditionBps weights VECTOR (focus + Focus Array) and WHIP (Volt Overdrive) by declared swing', () => {
    // VECTOR II (swing 1_500) + WHIP III (swing 1_500) -> 50/50 split.
    const mask = fam(0, 2) | fam(1, 3);
    const evalCond = (focused: boolean, overdrive: boolean): number => {
      const w = makeWorld(mask, { level: 6 });
      if (overdrive) w.players[0].overhaulRegs[SEEKER_REG.OVERDRIVE_TICKS] = 60;
      stepWorld(w, focused ? FOCUS : FIRE, 0, QUIET);
      const s = ownPrimaries(w)[0]!;
      const e = spawnEnemy(w, 135, 160, { bossPart: true });
      return SEEKER_BEHAVIOR.bossConditionBps!(getOverhaulContext(w, TABLES), w.players[0], s, e);
    };
    expect(evalCond(false, false)).toBe(0);
    expect(evalCond(true, false)).toBe(5_000);
    expect(evalCond(false, true)).toBe(5_000);
    expect(evalCond(true, true)).toBe(10_000);

    // VECTOR III (swing 1_000 + 500 + 1_700 = 3_200): focused alone = 1_500/3_200 = 4_687; focused + array = 10_000.
    const v3 = makeWorld(fam(0, 3), { level: 6 });
    stepWorld(v3, FOCUS, 0, QUIET);
    expect(ownPrimaries(v3)[0]!.conditionBps).toBe(4_687);
    const v3a = makeWorld(fam(0, 3), { level: 6 });
    v3a.players[0].overhaulRegs[SEEKER_REG.ARRAY_TICKS] = 60;
    stepWorld(v3a, FOCUS, 0, QUIET);
    expect(ownPrimaries(v3a)[0]!.conditionBps).toBe(10_000);

    // ESCORT-only has 0 swing -> always 10_000.
    const e3 = makeWorld(fam(2, 3), { level: 6 });
    stepWorld(e3, FIRE, 0, QUIET);
    expect(ownPrimaries(e3)[0]!.conditionBps).toBe(10_000);
  });

  it('bossVolleyExpectation(mask = 0) never depends on focused across Lv 1–6', () => {
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const tier = getWeaponTier(QUIET.weapons.wpn_seeker, level);
      for (const [dy, dx] of [
        [60, 0],
        [140, 0],
        [160, 10],
      ] as const) {
        const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135 + dx), ty: fxFromInt(346 - dy), tr: fxFromInt(20) };
        const eFree = SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tier, level, 0, geo, false);
        const eFocus = SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tier, level, 0, geo, true);
        expect(eFocus, `Lv ${level} dy=${dy} dx=${dx}`).toBe(eFree);
        expect(eFree, `Lv ${level} hits`).toBeGreaterThan(0);
      }
    }
  });

  it('all 12 legal 5-pick end builds declare floor 1.25× and peak <= 1.57× (unclipped) and realize [1.00×, 1.60×] bare in both focus states, floor & peak', () => {
    const builds = legalEndBuilds();
    expect(builds).toHaveLength(12);
    for (const mask of builds) {
      const floor = BPS_ONE + declaredBossFloorDeltaBps('wpn_seeker', mask);
      const peak = BPS_ONE + declaredBossPeakDeltaBps('wpn_seeker', mask);
      expect(floor).toBe(12_500);
      expect(peak).toBeGreaterThanOrEqual(12_500);
      expect(peak).toBeLessThanOrEqual(15_700);
      expect(overhaulBossFloorTargetBps(CONTENT_REGISTRY, 'wpn_seeker', mask)).toBe(floor);
      expect(overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_seeker', mask)).toBe(peak);
    }

    for (const focused of [false, true]) {
      const closeBare = measureBossDamage(0, 60, focused, BPS_ONE);
      for (const distPx of [60, 140, 160] as const) {
        const bare = distPx === 60 ? closeBare : measureBossDamage(0, distPx, focused, BPS_ONE);
        expect(bare).toBeGreaterThan(0);
        for (const mask of builds) {
          for (const cond of [0, BPS_ONE] as const) {
            const dmg = measureBossDamage(mask, distPx, focused, cond);
            const ratio = dmg / bare;
            const upperRatio = focused && (mask & bit('wu_seeker_vector_1')) !== 0 ? dmg / closeBare : ratio;
            const label = `0b${mask.toString(2)} @${distPx}px ${focused ? 'FOCUS' : 'free'} cond=${cond}`;
            expect(ratio, `${label} ratio=${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(1.0);
            expect(upperRatio, `${label} upper=${upperRatio.toFixed(3)}`).toBeLessThanOrEqual(1.6);
          }
        }
      }
    }
  }, 120_000);

  it('Review 1 Astra #2 regression: locked off-axis pod formations never exceed 1.60× bare (mask 248 after move left 21t / idle 15t / right 6t)', () => {
    const runLocked = (mask: number): number => {
      const world = makeWorld(mask, { level: 6, xPx: 135, yPx: 300 });
      const p = world.players[0];
      for (let t = 0; t < 21; t++) stepWorld(world, INPUT_BIT.LEFT, 0, QUIET);
      for (let t = 0; t < 15; t++) stepWorld(world, 0, 0, QUIET);
      for (let t = 0; t < 6; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
      const px = p.x;
      const py = p.y;
      const part = spawnEnemy(world, Math.trunc(px / PX), Math.trunc(py / PX) - 60, { radiusPx: 20, bossPart: true });
      const ex = px;
      const ey = py - fxFromInt(60);
      part.x = ex;
      part.y = ey;
      let total = 0;
      for (let t = 0; t < 360; t++) {
        const before = part.hpSub;
        stepWorld(world, FOCUS, 0, QUIET);
        if (t >= 60) total += before - part.hpSub;
        part.x = ex;
        part.y = ey;
        part.vx = 0;
        part.vy = 0;
        part.active = true;
        part.hpSub = 2_000_000_000;
        p.x = px;
        p.y = py;
      }
      return total;
    };
    const bareLocked = runLocked(0);
    const straightBare = measureBossDamage(0, 60, true, BPS_ONE);
    const mask248 = runLocked(0b011_111_000);
    expect(mask248 / bareLocked).toBeLessThanOrEqual(1.6);
    expect(mask248 / straightBare).toBeLessThanOrEqual(1.6);
  });

  it('two identical co-op runs exercising all 3 families hash identically across 240 ticks', () => {
    const run = (): number[] => {
      const world = makeWorld(fam(0, 3) | fam(1, 2), {
        coop: true,
        partnerMask: fam(2, 3) | fam(1, 1),
        xPx: 100,
        yPx: 280,
        partnerXPx: 170,
        partnerYPx: 280,
      });
      spawnEnemy(world, 120, 180, { armorBps: 4_000 });
      spawnEnemy(world, 170, 200);
      spawnBullet(world, 150, 240, { ordnance: 'missile' });
      const ctx = getOverhaulContext(world, TABLES);
      const hashes: number[] = [];
      for (let t = 0; t < 240; t++) {
        if (t === 90) {
          const b = spawnBullet(world, 100, 280, { ordnance: 'none' });
          SEEKER_BEHAVIOR.onGraze(ctx, world.players[0], b);
          b.active = false;
        }
        const a = t < 30 ? FIRE | INPUT_BIT.RIGHT : t < 90 ? FOCUS | INPUT_BIT.LEFT : t < 110 ? 0 : FOCUS;
        const b = t % 40 < 20 ? FIRE | INPUT_BIT.LEFT : FIRE | INPUT_BIT.RIGHT;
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

describe('v0.9.0 Phase 1 Volt Wasp regressions', () => {
  it('O03-1: Brake Snap rebuilds one continuous trail, so pods glide (never teleport) when flight resumes', () => {
    for (const level of [1, 2, 3, 4, 6] as const) {
      for (const dir of [INPUT_BIT.LEFT, INPUT_BIT.RIGHT, INPUT_BIT.UP, INPUT_BIT.DOWN]) {
        const world = makeWorld(fam(1, 2), { level, xPx: 100, yPx: 240 });
        const p = world.players[0];
        for (let t = 0; t < 14; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
        for (let t = 0; t < 8; t++) stepWorld(world, 0, 0, QUIET);
        expect(getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'brake_snap')).toBe(true);
        expect([p.podTrailX[p.podTrailHead], p.podTrailY[p.podTrailHead]]).toEqual([p.x, p.y]);

        // Longest gap between neighbouring trail samples, i.e. what a pod covers per 4 px flown.
        let maxGap = 0;
        for (let lag = 1; lag < POD_TRAIL_SAMPLES; lag++) {
          const a = (p.podTrailHead - lag) & (POD_TRAIL_SAMPLES - 1);
          const b = (p.podTrailHead - lag + 1) & (POD_TRAIL_SAMPLES - 1);
          maxGap = Math.max(maxGap, Math.hypot(p.podTrailX[a]! - p.podTrailX[b]!, p.podTrailY[a]! - p.podTrailY[b]!));
        }
        expect(maxGap, `Lv ${level} trail gap`).toBeLessThanOrEqual(14 * PX);

        const held = [...p.podPosX, ...p.podPosY];
        stepWorld(world, 0, 0, QUIET);
        expect([...p.podPosX, ...p.podPosY], 'formation holds while still').toEqual(held);

        let maxDelta = 0;
        for (let t = 0; t < 40; t++) {
          const x = [...p.podPosX];
          const y = [...p.podPosY];
          stepWorld(world, dir, 0, QUIET);
          for (let k = 0; k < activeWaspPodCount(level); k++) {
            maxDelta = Math.max(maxDelta, Math.hypot(p.podPosX[k]! - x[k]!, p.podPosY[k]! - y[k]!));
          }
        }
        // At most one 4 px sample per tick: a pod never covers more than one trail gap.
        expect(maxDelta, `Lv ${level} dir ${dir} pod step`).toBeLessThanOrEqual(maxGap + 2);
      }
    }
  });

  it('N13-2: Brake Snap never JAMs hidden or shuttered targets', () => {
    const cases = [
      { label: 'open turret', bossPart: true, jams: true },
      { label: 'closed turret', bossPart: true, shut: true, jams: false },
      { label: 'closed bunker', bossPart: false, shut: true, jams: false },
      { label: 'hidden part', bossPart: true, hidden: true, jams: false },
      { label: 'submerged unit', bossPart: false, submerged: true, jams: false },
    ];
    for (const c of cases) {
      const world = makeWorld(fam(1, 2), { level: 4, xPx: 100, yPx: 240 });
      const p = world.players[0];
      for (let t = 0; t < 5; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
      const foe = spawnEnemy(world, Math.trunc(p.x / PX), Math.trunc(p.y / PX) - 10, { radiusPx: 8, bossPart: c.bossPart });
      foe.shutterOpen = c.shut !== true;
      if (c.hidden === true) foe.bossPresence = 1;
      if (c.submerged === true) foe.submergedState = 1;
      p.stillTicks = 8;
      SEEKER_BEHAVIOR.stepPilot(getOverhaulContext(world, TABLES), p);
      expect(p.overhaulRegs[SEEKER_REG.BRAKE_ARMED], c.label).toBe(0);
      expect(enemyJammedAt(foe, world.tick), c.label).toBe(c.jams);
    }
  });

  it('N13-2: the runway and the victory lock disarm Brake Snap; it takes a fresh move and stop afterwards', () => {
    for (const lock of ['runway', 'victory'] as const) {
      const world = makeWorld(fam(1, 2), { level: 4, xPx: 100, yPx: 240 });
      const p = world.players[0];
      const ctx = getOverhaulContext(world, TABLES);
      const setLock = (on: boolean): void => {
        if (lock === 'runway') world.timeline.takeoffTicksRemaining = on ? 60 : 0;
        else world.timeline.sectorClearInvuln = on;
      };
      for (let t = 0; t < 5; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
      expect(p.overhaulRegs[SEEKER_REG.BRAKE_ARMED]).toBe(1);
      const before = [...p.podTrailX];
      p.stillTicks = 8;
      setLock(true);
      SEEKER_BEHAVIOR.stepPilot(ctx, p);
      expect(p.podTrailX, lock).toEqual(before);
      setLock(false);
      SEEKER_BEHAVIOR.stepPilot(ctx, p);
      expect(p.podTrailX, `${lock}: no late snap`).toEqual(before);
      p.stillTicks = 0;
      SEEKER_BEHAVIOR.stepPilot(ctx, p);
      p.stillTicks = 8;
      SEEKER_BEHAVIOR.stepPilot(ctx, p);
      expect(p.podTrailX, `${lock}: snaps again`).not.toEqual(before);
    }
  });

  it('O11-4: Brake Snap bursts ask for the volt_blast pulse', () => {
    const world = makeWorld(fam(1, 2), { level: 4 });
    const p = world.players[0];
    const kinds: unknown[] = [];
    const ctx = {
      ...getOverhaulContext(world, TABLES),
      nonBossSplash: (...args: unknown[]): number => {
        kinds.push(args[7]);
        return 0;
      },
    };
    p.overhaulRegs[SEEKER_REG.BRAKE_ARMED] = 1;
    p.stillTicks = 8;
    SEEKER_BEHAVIOR.stepPilot(ctx, p);
    expect(kinds).toEqual(['volt_blast', 'volt_blast', 'volt_blast', 'volt_blast']);
  });

  it('O03-6: focused strafing to a wall keeps Lv 6 pods and their bolts on-screen and restores the exact frozen offsets', () => {
    for (const [out, back, startX] of [
      [INPUT_BIT.LEFT, INPUT_BIT.RIGHT, 80],
      [INPUT_BIT.RIGHT, INPUT_BIT.LEFT, 190],
    ] as const) {
      const world = makeWorld(0, { level: 6, xPx: startX, yPx: 260 });
      const p = world.players[0];
      // Flying away from the wall trails the pods toward it.
      for (let t = 0; t < 20; t++) stepWorld(world, back, 0, QUIET);
      const rel = p.podPosX.map((x) => x - p.x);
      let clamped = false;
      for (let t = 0; t < 200; t++) {
        stepWorld(world, FOCUS | out, 0, QUIET);
        for (let k = 0; k < MAX_WING_PODS; k++) {
          expect(p.podPosX[k]).toBe(Math.min(68_096, Math.max(1_024, p.x + rel[k]!)));
          if (p.podPosX[k] !== p.x + rel[k]!) clamped = true;
        }
        for (const s of ownPrimaries(world)) {
          if (s.shotClass !== 2) continue;
          // Twin bolts leave ±3 px around the pod.
          expect(s.originX).toBeGreaterThanOrEqual(1_024 - 768);
          expect(s.originX).toBeLessThanOrEqual(68_096 + 768);
        }
      }
      expect(clamped).toBe(true);

      // Releasing Focus at the wall keeps the pods where they were drawn.
      const released = cloneWorldState(world);
      stepWorld(released, 0, 0, QUIET);
      expect(released.players[0].podPosX).toEqual(p.podPosX);

      for (let t = 0; t < 120; t++) stepWorld(world, INPUT_BIT.FOCUS | back, 0, QUIET);
      expect(p.podPosX.map((x) => x - p.x)).toEqual(rel);
    }
  });

  it('N13-8: a Focus toggle re-aims the pods on the very volley a Phantom Echo fires', () => {
    const run = (echo: boolean): number[] => {
      const world = makeWorld(fam(0, 1), { level: 4, xPx: 80, yPx: 280 });
      const p = world.players[0];
      for (let t = 0; t < 12; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
      if (echo) {
        p.echoTicks = 30;
        p.echoX = fxFromInt(180);
        p.echoY = fxFromInt(220);
      }
      stepWorld(world, FOCUS, 0, QUIET);
      const pods = ownPrimaries(world).filter((s) => s.shotClass === 2);
      expect(pods).toHaveLength(4);
      return pods.map((s) => s.angleAng);
    };
    const plain = run(false);
    expect(run(true)).toEqual(plain);
    expect(new Set(plain).size).toBeGreaterThan(1);
  });

  it('N13-5: escort pods clear their hit memory every 15 ticks, so heavies are hit again', () => {
    const world = makeWorld(fam(2, 3), { yPx: 240 });
    stepWorld(world, 0, 0, QUIET);
    const orbiter = ownShots(world).find((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT)!;
    let rearms = 0;
    for (let t = 0; t < 120; t++) {
      orbiter.hitUids.length = 0;
      orbiter.hitUids.push(-7);
      stepWorld(world, 0, 0, QUIET);
      if (!orbiter.hitUids.includes(-7)) rearms += 1;
    }
    expect(rearms).toBe(8);
  });

  it('N11-7: the takeoff rollout never accrues stillTicks', () => {
    const world = makeWorld(0);
    const p = world.players[0];
    world.timeline.takeoffTicksRemaining = 60;
    for (let t = 0; t < 40; t++) stepWorld(world, 0, 0, QUIET);
    expect(world.timeline.takeoffTicksRemaining).toBeGreaterThan(0);
    expect(p.stillTicks).toBe(0);
    world.timeline.takeoffTicksRemaining = 0;
    stepWorld(world, 0, 0, QUIET);
    expect(p.stillTicks).toBe(1);
  });
});

/* Shared sweep calibration (`overhaulBossHitScaleBps`), hosted here with the rest of the shared-weapon lane. */
describe('O04-5 Hydra Steering calibration beyond the plain sweep', () => {
  it('no build hit collapses past the bare reach or arc, and the volley stays <= 1.60x the bare sweep on that ray', () => {
    const mask = fam(1, 1);
    let cells = 0;
    let extraReach = 0;
    for (const level of [1, 3, 6] as const) {
      const init = createV07WorldInit({
        seed: 7,
        sectorId: 'sec_1_emerald_foothills',
        mode: 'solo',
        weapons: ['wpn_flamer', null],
        startWeaponLevel: level,
        registry: QUIET,
      });
      const world = createWorldState({ ...init, registry: QUIET });
      world.timeline.takeoffTicksRemaining = 0;
      const p = world.players[0];
      p.upgradeMask = mask;
      p.x = p.prevX = fxFromInt(135);
      p.y = p.prevY = fxFromInt(340);
      stepWorld(world, FIRE, 0, QUIET);
      const shot = ownShots(world).find((s) => s.shotClass === 2)!;
      const variant = FLAMER_BEHAVIOR.bossVolleyVariant!(shot);
      const tier = getWeaponTier(QUIET.weapons.wpn_flamer, level);
      const peak = overhaulBossPeakTargetBps(TABLES, 'wpn_flamer', mask);
      const cx = p.x;
      const cy = shot.originY;
      for (const radiusPx of [8, 20]) {
        const part = spawnEnemy(world, 135, 100, { radiusPx, bossPart: true });
        const volley = (m: number, tx: number, ty: number): number =>
          FLAMER_BEHAVIOR.bossVolleyExpectation(
            TABLES, tier, level, m, { cx, cy, tx, ty, tr: part.radiusFx }, false, shot.shotClass, m === 0 ? 0 : variant,
          );
        for (let ahead = 20; ahead <= 300; ahead += 20) {
          for (let off = -120; off <= 120; off += 12) {
            const dx = fxFromInt(off);
            const dy = -fxFromInt(ahead);
            part.x = cx + dx;
            part.y = cy + dy;
            const build = volley(mask, part.x, part.y);
            if (build <= 0 || volley(0, part.x, part.y) > 0) continue;
            cells += 1;
            const label = `Lv ${level} r${radiusPx} ${ahead} up ${off} off`;
            const scale = overhaulBossHitScaleBps(TABLES, FLAMER_BEHAVIOR, p, shot, part, false);
            // Was as low as 0.02x: one grazing lattice angle of the bare sweep over the build's whole arc.
            expect(scale / peak, label).toBeGreaterThanOrEqual(0.28);
            let bestBare = 0;
            for (let i = 0; i <= 40; i++) {
              bestBare = Math.max(bestBare, volley(0, cx + Math.trunc((dx * i) / 40), cy + Math.trunc((dy * i) / 40)));
            }
            expect((build * scale) / 10_000 / bestBare, label).toBeLessThanOrEqual(1.6);
            if (ahead > 205 && Math.abs(off) * 2 < ahead) {
              extraReach += 1;
              expect(scale / peak, `extra reach: ${label}`).toBeGreaterThanOrEqual(0.8);
            }
          }
        }
        part.active = false;
      }
    }
    expect(cells).toBeGreaterThan(100);
    expect(extraReach).toBeGreaterThan(20);
  });
});
