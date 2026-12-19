/**
 * Overhauls v4 — VX-5 Volt Wasp (`wpn_seeker`) Overhauls (docs/plans/overhauls-v3.md §4 cards, overhauls-v4.md §3
 * changes): each card's bonus (focused vs unfocused where it matters), the removed v3 costs and lock-ins, the soft
 * rules (guided missiles home on past an empty reticle, the beacon is a preference within reach), the co-op partner
 * effects, the condition stamps, the declared floor / peak targets and the realized boss band (≥ 1.00×, ≤ 1.60×) in both
 * FOCUS states, and a two-run determinism check. Runs through the live
 * `stepWorld` pipeline on a quiet stage (no stage events, no scroll).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId, type WeaponLevel } from '@content/types';
import { UPGRADE_MASK_ALL, WEAPON_UPGRADES, isLegalUpgradeMask, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxAtan2, fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { SLOW_FIELD_KIND, allocEnemy, allocEnemyBullet, enemyJammedAt, slowFieldScaleAt, type EnemyBulletSlot, type EnemySlot, type PlayerShotSlot } from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { installPilotModules } from '@sim/systems/refitOffer';
import { stepPlayerWeapons } from '@sim/systems/weapons';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { SEEKER_BEHAVIOR, SHOT_BEHAVIOR, WASP_REG, WASP_ROLE, type V07ShotSlotView, type WeaponBehaviorHandler } from '@sim/systems/weapons/index';
import { SEEKER_BASE_TURN_ANG, overhaulBossFloorTargetBps, overhaulBossPeakTargetBps, spawnShotAt } from '@sim/systems/weapons/shared';
import { guidedArrivalAgeTicks, waspConditionBps } from '@sim/systems/weapons/seeker';
import { createV07WorldInit } from '../bots/campaignBots';
import { createTestRegistry } from '../helpers/testRegistry';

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
const REG: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });

const PX = 256;
/** Plane row (px): clear of the bottom clamp so the plane never moves inside a step. */
const PLANE_Y = 330;
const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
const G1 = bit('wu_seeker_guidance_1');
const G2 = bit('wu_seeker_guidance_2');
const G3 = bit('wu_seeker_guidance_3');
const S1 = bit('wu_seeker_static_1');
const S2 = bit('wu_seeker_static_2');
const S3 = bit('wu_seeker_static_3');
const E1 = bit('wu_seeker_escort_1');
const E2 = bit('wu_seeker_escort_2');
const E3 = bit('wu_seeker_escort_3');

interface Rig {
  readonly world: WorldState;
  readonly p: PlayerState;
  readonly partner: PlayerState;
  /** Pins every placed enemy / pilot back to its spot after each step (no drift, no deaths). */
  readonly step: (p1: number, p2?: number) => void;
  readonly pin: (e: EnemySlot) => EnemySlot;
  /** Damage `e` took during one step (its HP is restored afterwards). */
  readonly stepDamage: (e: EnemySlot, p1: number) => number;
}

function makeRig(mask: number, opts: { coop?: boolean; level?: WeaponLevel; x?: number; y?: number; partnerX?: number } = {}): Rig {
  const weapons: readonly [WeaponId, WeaponId | null] = opts.coop === true ? ['wpn_seeker', 'wpn_spread'] : ['wpn_seeker', null];
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons, startWeaponLevel: opts.level ?? 6, registry: REG });
  const world = createWorldState({ ...init, registry: REG });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  const partner = world.players[1];
  p.upgradeMask = mask;
  const px = fxFromInt(opts.x ?? 135);
  const py = fxFromInt(opts.y ?? PLANE_Y);
  p.x = px;
  p.y = py;
  const partnerX = fxFromInt(opts.partnerX ?? 175);
  if (opts.coop === true) {
    partner.x = partnerX;
    partner.y = py;
  }
  const pinned: { e: EnemySlot; x: number; y: number }[] = [];
  return {
    world,
    p,
    partner,
    step(p1, p2 = 0) {
      stepWorld(world, p1, p2, REG);
      for (const pin of pinned) {
        pin.e.x = pin.x;
        pin.e.y = pin.y;
        pin.e.vx = 0;
        pin.e.vy = 0;
        pin.e.active = true;
      }
      p.x = px;
      p.y = py;
      if (opts.coop === true) {
        partner.x = partnerX;
        partner.y = py;
      }
    },
    pin(e) {
      pinned.push({ e, x: e.x, y: e.y });
      return e;
    },
    stepDamage(e, p1) {
      const before = e.hpSub;
      this.step(p1);
      const dealt = before - e.hpSub;
      e.hpSub = before;
      return dealt;
    },
  };
}

function spawnEnemy(world: WorldState, xPx: number, yPx: number, opts: { bossPart?: boolean; armorBps?: number; radiusPx?: number } = {}): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = 'air';
  e.path = 'straight';
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = 2_000_000_000;
  e.maxHpSub = e.hpSub;
  e.radiusFx = fxFromInt(opts.radiusPx ?? 12);
  e.attackTimers.length = 0;
  e.bossPartId = opts.bossPart === true ? 'boss_s1_colossus_turret_fl' : null;
  e.shutterOpen = true;
  e.armorBps = opts.armorBps ?? 0;
  return e;
}

function spawnBullet(world: WorldState, xPx: number, yPx: number, sourceUid: number, ordnance: 'none' | 'missile' = 'none'): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 1_024;
  b.ageTicks = 0;
  b.maxAgeTicks = 100_000;
  b.telegraphTicks = 0;
  b.sourceEnemyUid = sourceUid;
  b.ordnanceKind = ordnance;
  if (ordnance !== 'none') {
    b.hpSub = 1_500;
    b.maxHpSub = 1_500;
  }
  return b;
}

/** Feeds one graze of a bullet fired by `sourceUid` to the handler (the bullet is removed again). */
function graze(ctx: ReturnType<typeof getLiveOverhaulContext>, rig: Rig, xPx: number, sourceUid: number): void {
  const b = spawnBullet(rig.world, xPx, PLANE_Y - 6, sourceUid);
  SEEKER_BEHAVIOR.onGraze(ctx, rig.p, b);
  b.active = false;
}

function waspShots(world: WorldState, pilot: 0 | 1 = 0): PlayerShotSlot[] {
  return world.pools.playerShots.filter((s) => s.active && s.pilot === pilot && s.weaponId === 'wpn_seeker');
}

function firedThisTick(world: WorldState): PlayerShotSlot[] {
  // `stepWorld` advances `world.tick` after the volley spawned.
  return waspShots(world).filter((s) => s.spawnedTick === world.tick - 1 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD);
}

function hasProc(world: WorldState, kind: string): boolean {
  for (let i = 0; i < world.events.count; i++) {
    const ev = world.events.events[i]!;
    if (ev.type === 'evolution_proc' && ev.kind === kind) return true;
  }
  return false;
}

const LV6_VOLLEY = getWeaponTier(CONTENT_REGISTRY.weapons.wpn_seeker, 6).emitters.reduce((n, em) => n + em.count, 0);
const TABLES = REG;

/** A live (not yet stepped) Wasp missile of `p` in `role`, for direct hook checks. */
function probeShot(rig: Rig, role: number, mask = rig.p.upgradeMask): V07ShotSlotView {
  const ctx = getLiveOverhaulContext(rig.world, REG);
  const shot = spawnShotAt(ctx, rig.p, rig.p.x, rig.p.y, 768, 1_920, 640, 1_000, 0, 60, 1_920 * 60)!;
  shot.upgradeMask = mask;
  shot.tendrilIdx = role;
  shot.conditionBps = role === WASP_ROLE.GUIDED ? 10_000 : 0;
  return shot;
}

/** Stage-enemy hit damage the handler applies to a 1_000 SubHp hit of `shot` on `e`. */
function hitDmg(rig: Rig, shot: V07ShotSlotView, e: EnemySlot): number {
  return SEEKER_BEHAVIOR.hitDamageSub(getLiveOverhaulContext(rig.world, REG), rig.p, shot, e, 1_000);
}

/* ------------------------------------------------------------------ */
/* GUIDANCE (Focus)                                                    */
/* ------------------------------------------------------------------ */

describe('Volt Wasp GUIDANCE — Laser Guidance · Long Lock · Designator Beacon', () => {
  it('Laser Guidance: focused volleys fly straight at the reticle 120 px ahead; unfocused volleys home', () => {
    const rig = makeRig(G1);
    for (let t = 0; t < 9; t++) rig.step(FOCUS);
    const regs = rig.p.overhaulRegs;
    expect(regs[WASP_REG.RETICLE_DIST]).toBe(30_720);
    const guided = firedThisTick(rig.world);
    expect(guided).toHaveLength(LV6_VOLLEY);
    for (const s of guided) {
      expect(s.tendrilIdx).toBe(WASP_ROLE.GUIDED);
      expect(s.turnRateAng).toBe(0);
      expect(s.firedFocused).toBe(true);
      // Condition stamp (D-076): guided missiles meet GUIDANCE I/II.
      expect(s.conditionBps).toBe(10_000);
      expect(s.angleAng).toBe(fxAtan2(rig.p.y - 30_720 - s.originY, rig.p.x - s.originX) & 1023);
      // v4: each guided missile knows when it reaches the reticle point.
      expect(s.fuseTicksRemaining).toBe(guidedArrivalAgeTicks(s.originX, s.originY, rig.p.x, rig.p.y - 30_720, Math.hypot(s.vx, s.vy) | 0));
    }

    const free = makeRig(G1);
    for (let t = 0; t < 9; t++) free.step(FIRE);
    const homing = firedThisTick(free.world);
    expect(homing).toHaveLength(LV6_VOLLEY);
    for (const s of homing) {
      expect(s.tendrilIdx).toBe(WASP_ROLE.HOMING);
      expect(s.turnRateAng).toBeGreaterThan(0);
      expect(s.conditionBps).toBe(0);
    }
  });

  it('Laser Guidance v4: a guided missile that reaches an empty reticle resumes normal homing (plain, at the floor)', () => {
    // An empty sky ahead and a foe off to the side: v3 guided misses flew on blind; v4 they home on from the reticle.
    const rig = makeRig(G1);
    const side = rig.pin(spawnEnemy(rig.world, 40, 200));
    rig.step(FOCUS);
    const guided = firedThisTick(rig.world);
    expect(guided.length).toBe(LV6_VOLLEY);
    const probe = guided[0]!;
    const arrival = probe.fuseTicksRemaining;
    expect(arrival).toBeGreaterThan(1);
    while (probe.ageTicks < arrival - 1) {
      rig.step(FOCUS);
      // Still flying the lane: no homing before the reticle.
      expect(probe.tendrilIdx).toBe(WASP_ROLE.GUIDED);
      expect(probe.turnRateAng).toBe(0);
    }
    rig.step(FOCUS);
    expect(probe.active).toBe(true);
    expect(probe.tendrilIdx).toBe(WASP_ROLE.HOMING);
    expect(probe.turnRateAng).toBe(SEEKER_BASE_TURN_ANG);
    // Normal homing: the homing step acquires on the next tick (nothing preferred, so the only foe).
    rig.step(FOCUS);
    expect(probe.homingTargetUid).toBe(side.uid);
    // A plain missile now: the guided +30% and the GUIDANCE I/II boss condition stay with the lane.
    expect(probe.conditionBps).toBe(0);
    expect(hitDmg(rig, probe as V07ShotSlotView, side)).toBe(1_000);
    let dealt = 0;
    for (let t = 0; t < 120; t++) dealt += rig.stepDamage(side, FOCUS);
    expect(dealt).toBeGreaterThan(0);

    // A guided missile that struck something on its lane (a piercing one) does not re-home at the reticle.
    const pierce = makeRig(G1);
    pierce.step(FOCUS);
    const struck = firedThisTick(pierce.world)[0]!;
    struck.hitUids.push(123_456);
    while (struck.active && struck.ageTicks <= struck.fuseTicksRemaining + 2) pierce.step(FOCUS);
    expect(struck.tendrilIdx).toBe(WASP_ROLE.GUIDED);
  });

  it.each([
    [G1, 140],
    [G1 | G2, 140],
    [G1 | G2 | G3, 140],
    [G1, 80],
  ])('held Focus hands off the salvo before the top cull (mask %i, y %i)', (mask, y) => {
    const rig = makeRig(mask, { x: 135, y });
    const side = rig.pin(spawnEnemy(rig.world, 180, 60));
    for (let t = 0; t < 45; t++) rig.step(INPUT_BIT.FOCUS);
    rig.step(FOCUS);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBeLessThanOrEqual(rig.p.y);
    const salvo = firedThisTick(rig.world);
    expect(salvo).toHaveLength(LV6_VOLLEY);
    expect(salvo.every((s) => s.tendrilIdx === WASP_ROLE.GUIDED)).toBe(true);
    const arrival = Math.max(...salvo.map((s) => s.fuseTicksRemaining));
    for (let t = 0; t < arrival; t++) rig.step(INPUT_BIT.FOCUS);
    expect(salvo.every((s) => s.active && s.tendrilIdx === WASP_ROLE.HOMING && s.homingTargetUid === side.uid)).toBe(true);
    for (let t = 0; t < 30; t++) rig.step(INPUT_BIT.FOCUS);
    expect(side.hpSub).toBeLessThan(side.maxHpSub);
  });

  it('Laser Guidance: guided missiles strike what sits under the reticle for +30% (stage only); homing hits stay plain', () => {
    // A target 100 px straight ahead and a decoy off to the side: focused fire puts every hit on the target.
    const rig = makeRig(G1);
    const target = rig.pin(spawnEnemy(rig.world, 135, 246));
    const decoy = rig.pin(spawnEnemy(rig.world, 60, 300));
    let onTarget = 0;
    let onDecoy = 0;
    for (let t = 0; t < 120; t++) {
      const decoyHp = decoy.hpSub;
      onTarget += rig.stepDamage(target, FOCUS);
      onDecoy += decoyHp - decoy.hpSub;
    }
    expect(onTarget).toBeGreaterThan(0);
    expect(onDecoy).toBe(0);

    const part = spawnEnemy(rig.world, 135, 150, { bossPart: true, radiusPx: 20 });
    expect(hitDmg(rig, probeShot(rig, WASP_ROLE.GUIDED), target)).toBe(1_300);
    expect(hitDmg(rig, probeShot(rig, WASP_ROLE.HOMING), target)).toBe(1_000);
    // Boss parts take the card through the declared floor / peak, never through `hitDamageSub`.
    expect(hitDmg(rig, probeShot(rig, WASP_ROLE.GUIDED), part)).toBe(1_000);
  });

  it('Long Lock: held Focus pushes the reticle 120 → 240 px over 45 ticks; release snaps it back', () => {
    const rig = makeRig(G1 | G2);
    for (let t = 0; t < 15; t++) rig.step(FOCUS);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBe(30_720 + (30_720 * 15) / 45);
    for (let t = 0; t < 40; t++) rig.step(FOCUS);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBe(61_440);
    rig.step(FIRE);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBe(30_720);
  });

  it('Long Lock: guided hits stack armor penetration on the stage target they strike up to 50% (never a boss part); homing hits do not', () => {
    const run = (mask: number, input: number, opts: { core?: boolean; bossPart?: boolean } = {}) => {
      const rig = makeRig(mask);
      const foe = rig.pin(spawnEnemy(rig.world, 135, 246, { bossPart: opts.bossPart ?? false, armorBps: 6_000, radiusPx: 20 }));
      if (opts.core === true) rig.world.boss.coreUids.push(foe.uid);
      let late = 0;
      for (let t = 0; t < 120; t++) {
        const dealt = rig.stepDamage(foe, input);
        if (t >= 60) late += dealt;
      }
      return { packed: rig.p.overhaulRegs[WASP_REG.SHRED]!, uid: foe.uid, late, armor: foe.armorBps };
    };
    const shred = run(G1 | G2, FOCUS);
    expect(shred.packed).toBe((shred.uid + 1) * 16 + 5);
    // The target's own armor is untouched: the penetration rides on the guided shots.
    expect(shred.armor).toBe(6_000);
    expect(run(G1, FOCUS).packed).toBe(0);
    expect(run(G1 | G2, FIRE).packed).toBe(0);
    // Boss parts (cores included) take Long Lock through the calibrated share only (W8d).
    expect(run(G1 | G2, FOCUS, { bossPart: true }).packed).toBe(0);
    expect(run(G1 | G2, FOCUS, { bossPart: true, core: true }).packed).toBe(0);
    // On an armored stage turret, 50% penetration turns 60% armor into 30%: 0.7 / 0.4 = 1.75× the damage.
    const pierced = run(G1 | G2, FOCUS).late;
    const plain = run(G1, FOCUS).late;
    expect(pierced / plain).toBeCloseTo(1.75, 1);
  });

  it('aims at the normal reticle when the beacon shutter closes and resumes aiming at it when open', () => {
    const volley = (shutter: boolean | null) => {
      const rig = makeRig(G1 | G2 | G3);
      if (shutter !== null) {
        const part = rig.pin(spawnEnemy(rig.world, 210, 150, { bossPart: true }));
        part.shutterOpen = shutter;
        rig.p.overhaulRegs[WASP_REG.BEACON_UID] = part.uid + 1;
        rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 360;
      }
      rig.step(FOCUS);
      return firedThisTick(rig.world).map(s => s.vx);
    };
    const plain = volley(null);
    expect(plain.length).toBeGreaterThan(0);
    expect(volley(false)).toEqual(plain);
    expect(volley(true)).not.toEqual(plain);
  });

  it('Designator Beacon never locks hidden or submerged targets on the sight line', () => {
    const rig = makeRig(G1 | G2 | G3);
    rig.pin(spawnEnemy(rig.world, 135, 240, { bossPart: true })).bossPresence = 1;
    rig.pin(spawnEnemy(rig.world, 135, 260, { bossPart: true })).bossPresence = 3;
    for (let t = 0; t < 46; t++) rig.step(INPUT_BIT.FOCUS);
    expect(rig.p.overhaulRegs[WASP_REG.LOCK_UID]).toBe(0);
    expect(rig.p.overhaulRegs[WASP_REG.BEACON_UID]).toBe(0);
  });

  it('Designator Beacon: 45 ticks under the reticle plants a 360-tick beacon; every missile in reach locks it', () => {
    const run = (mask: number) => {
      const rig = makeRig(mask);
      const marked = rig.pin(spawnEnemy(rig.world, 135, 220));
      const near = rig.pin(spawnEnemy(rig.world, 80, 300));
      let planted = false;
      for (let t = 0; t < 46; t++) {
        rig.step(FOCUS);
        planted ||= hasProc(rig.world, 'breach_beacon');
      }
      const locks = new Set<number>();
      for (let t = 0; t < 40; t++) {
        rig.step(FIRE);
        for (const s of waspShots(rig.world)) if (s.turnRateAng > 0 && s.homingTargetUid >= 0) locks.add(s.homingTargetUid);
      }
      return { rig, marked, near, locks, planted };
    };
    const beacon = run(G1 | G2 | G3);
    const regs = beacon.rig.p.overhaulRegs;
    expect(beacon.planted).toBe(true);
    expect(regs[WASP_REG.BEACON_UID]).toBe(beacon.marked.uid + 1);
    expect([...beacon.locks]).toEqual([beacon.marked.uid]);
    // +40% to the beacon from every missile (stage); the other foe is plain.
    expect(hitDmg(beacon.rig, probeShot(beacon.rig, WASP_ROLE.HOMING), beacon.marked)).toBe(1_400);
    expect(hitDmg(beacon.rig, probeShot(beacon.rig, WASP_ROLE.HOMING), beacon.near)).toBe(1_000);
    // Without the Capstone the swarm round-robins across both targets.
    const plain = run(G1 | G2);
    expect(plain.planted).toBe(false);
    expect(plain.locks.has(plain.near.uid)).toBe(true);
    // The beacon expires 360 ticks after the hold ended.
    for (let t = 0; t < 360; t++) beacon.rig.step(FIRE);
    expect(regs[WASP_REG.BEACON_UID]).toBe(0);
  });

  it('Designator Beacon v4: a preference, not a lock-in: a missile that cannot reach the beacon homes normally', () => {
    const rig = makeRig(G1 | G2 | G3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const beacon = rig.pin(spawnEnemy(rig.world, 135, 60));
    const near = rig.pin(spawnEnemy(rig.world, 150, 300));
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = beacon.uid + 1;
    rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 1_000_000;
    // Probe missiles locked on the near foe: 7.5 px/t, 60 ticks of fuel (450 px) at launch; the beacon is 270 px away.
    const lockedOnNear = (ageTicks: number): V07ShotSlotView => {
      const shot = probeShot(rig, WASP_ROLE.HOMING);
      shot.turnRateAng = SEEKER_BASE_TURN_ANG;
      shot.homingTargetUid = near.uid;
      shot.ageTicks = ageTicks;
      return shot;
    };
    const fresh = lockedOnNear(0);
    const spent = lockedOnNear(30); // 30 ticks left: 225 px < 270 px
    SEEKER_BEHAVIOR.stepPilot(ctx, rig.p);
    expect(fresh.homingTargetUid).toBe(beacon.uid);
    expect(spent.homingTargetUid).toBe(near.uid);
    // Without the beacon nothing is preferred: the lock holds.
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = 0;
    const plain = lockedOnNear(0);
    SEEKER_BEHAVIOR.stepPilot(ctx, rig.p);
    expect(plain.homingTargetUid).toBe(near.uid);
  });

  it('Designator Beacon: your partner’s shots deal +40% to your beacon (co-op hook), and to nothing else', () => {
    const partnerDamage = (beaconOn: boolean): number => {
      const rig = makeRig(G1 | G2 | G3, { coop: true, x: 40, partnerX: 175 });
      const target = rig.pin(spawnEnemy(rig.world, 175, 280));
      if (beaconOn) {
        rig.p.overhaulRegs[WASP_REG.BEACON_UID] = target.uid + 1;
        rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 1_000_000;
      }
      let dealt = 0;
      for (let t = 0; t < 60; t++) {
        const before = target.hpSub;
        rig.step(0, FIRE);
        dealt += before - target.hpSub;
        target.hpSub = before;
      }
      return dealt;
    };
    const plain = partnerDamage(false);
    expect(plain).toBeGreaterThan(0);
    expect(partnerDamage(true) / plain).toBeCloseTo(1.4, 2);
    // The hook leaves a pilot without the Capstone alone.
    const rig = makeRig(G1 | G2, { coop: true });
    const e = spawnEnemy(rig.world, 175, 280);
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = e.uid + 1;
    rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 1_000_000;
    expect(SEEKER_BEHAVIOR.partnerHitDamageSub!(getLiveOverhaulContext(rig.world, REG), rig.p, probeShot(rig, WASP_ROLE.HOMING), e, 1_000)).toBe(1_000);
  });

  it('Designator Beacon: the partner +40% is stage-only and needs the Wasp Alive (W8d finding 1)', () => {
    // Live: the partner's fire on a beaconed boss part deals exactly what it deals on an unbeaconed one.
    const partnerOnPart = (beaconOn: boolean): number => {
      const rig = makeRig(G1 | G2 | G3, { coop: true, x: 40, partnerX: 175 });
      const part = rig.pin(spawnEnemy(rig.world, 175, 280, { bossPart: true, radiusPx: 20 }));
      if (beaconOn) {
        rig.p.overhaulRegs[WASP_REG.BEACON_UID] = part.uid + 1;
        rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 1_000_000;
      }
      let dealt = 0;
      for (let t = 0; t < 60; t++) {
        const before = part.hpSub;
        rig.step(0, FIRE);
        dealt += before - part.hpSub;
        part.hpSub = before;
      }
      return dealt;
    };
    const bare = partnerOnPart(false);
    expect(bare).toBeGreaterThan(0);
    expect(partnerOnPart(true)).toBe(bare);
    // Hook: a stage beacon takes +40% only while the Wasp is Alive; never a boss part.
    const rig = makeRig(G1 | G2 | G3, { coop: true });
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const foe = spawnEnemy(rig.world, 175, 280);
    const part = spawnEnemy(rig.world, 120, 200, { bossPart: true, radiusPx: 20 });
    const shot = probeShot(rig, WASP_ROLE.HOMING, 0);
    const hook = SEEKER_BEHAVIOR.partnerHitDamageSub!;
    rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 1_000_000;
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = part.uid + 1;
    expect(hook(ctx, rig.p, shot, part, 1_000)).toBe(1_000);
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = foe.uid + 1;
    expect(hook(ctx, rig.p, shot, foe, 1_000)).toBe(1_400);
    for (const status of ['DownedBeacon', 'SittingOut', 'Eliminated', 'PendingDeathbomb'] as const) {
      rig.p.status = status;
      expect(hook(ctx, rig.p, shot, foe, 1_000), status).toBe(1_000);
    }
  });

  it('boss condition: guided shots meet GUIDANCE I/II, a hit on your beacon meets GUIDANCE III (swing-weighted)', () => {
    const rig = makeRig(G1 | G2 | G3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const part = spawnEnemy(rig.world, 135, 200, { bossPart: true, radiusPx: 20 });
    const other = spawnEnemy(rig.world, 60, 200, { bossPart: true, radiusPx: 20 });
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = part.uid + 1;
    rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 1_000_000;
    // Swings: I 1_000, II 500, III 1_700 (total 3_200).
    expect(waspConditionBps(ctx, rig.p, probeShot(rig, WASP_ROLE.GUIDED), part)).toBe(10_000);
    expect(waspConditionBps(ctx, rig.p, probeShot(rig, WASP_ROLE.GUIDED), other)).toBe(Math.trunc((1_500 * 10_000) / 3_200));
    expect(waspConditionBps(ctx, rig.p, probeShot(rig, WASP_ROLE.HOMING), part)).toBe(Math.trunc((1_700 * 10_000) / 3_200));
    expect(waspConditionBps(ctx, rig.p, probeShot(rig, WASP_ROLE.HOMING), other)).toBe(0);
    // A mask with no conditional card sits at its (single) target.
    expect(waspConditionBps(ctx, rig.p, probeShot(rig, WASP_ROLE.HOMING, S1 | E1), other)).toBe(10_000);
  });
});

/* ------------------------------------------------------------------ */
/* STATIC (Flight)                                                     */
/* ------------------------------------------------------------------ */

describe('Volt Wasp STATIC — Graze Lock · Counter-Battery · Lightning Rod', () => {
  it('Graze Lock: a graze MARKs the shooter for 240 ticks; locked missiles switch to it and hit it for +25%', () => {
    const run = (grazed: boolean) => {
      const rig = makeRig(S1);
      const ctx = getLiveOverhaulContext(rig.world, REG);
      const near = rig.pin(spawnEnemy(rig.world, 135, 270));
      const shooter = rig.pin(spawnEnemy(rig.world, 220, 120));
      if (grazed) graze(ctx, rig, 140, shooter.uid);
      const marked = ctx.isMarkedBy(rig.p, shooter);
      const locks = new Set<number>();
      for (let t = 0; t < 40; t++) {
        rig.step(FIRE);
        for (const s of waspShots(rig.world)) if (s.turnRateAng > 0 && s.homingTargetUid >= 0) locks.add(s.homingTargetUid);
      }
      return { rig, ctx, marked, locks, near, shooter };
    };
    const lit = run(true);
    expect(lit.marked).toBe(true);
    expect([...lit.locks]).toEqual([lit.shooter.uid]);
    expect(hitDmg(lit.rig, probeShot(lit.rig, WASP_ROLE.HOMING), lit.shooter)).toBe(1_250);
    expect(hitDmg(lit.rig, probeShot(lit.rig, WASP_ROLE.HOMING), lit.near)).toBe(1_000);
    // The mark lasts 240 ticks from the graze.
    for (let t = 0; t < 200; t++) lit.rig.step(0);
    expect(lit.ctx.isMarkedBy(lit.rig.p, lit.shooter)).toBe(false);
    const plain = run(false);
    expect(plain.marked).toBe(false);
    expect(plain.locks.has(plain.near.uid)).toBe(true);
  });

  it('Counter-Battery: grazing a marked shooter’s bullet JAMs it for 60 ticks; a boss core is never jammed', () => {
    const rig = makeRig(S1 | S2);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const shooter = rig.pin(spawnEnemy(rig.world, 135, 150));
    graze(ctx, rig, 140, shooter.uid);
    expect(enemyJammedAt(shooter, rig.world.tick)).toBe(false);
    graze(ctx, rig, 130, shooter.uid);
    expect(enemyJammedAt(shooter, rig.world.tick)).toBe(true);
    expect(enemyJammedAt(shooter, rig.world.tick + 59)).toBe(true);
    expect(enemyJammedAt(shooter, rig.world.tick + 61)).toBe(false);

    const core = rig.pin(spawnEnemy(rig.world, 60, 150, { bossPart: true, radiusPx: 20 }));
    rig.world.boss.coreUids.push(core.uid);
    graze(ctx, rig, 140, core.uid);
    graze(ctx, rig, 130, core.uid);
    expect(enemyJammedAt(core, rig.world.tick)).toBe(false);

    // Graze Lock alone marks but never jams.
    const lock = makeRig(S1);
    const lctx = getLiveOverhaulContext(lock.world, REG);
    const e = lock.pin(spawnEnemy(lock.world, 135, 150));
    graze(lctx, lock, 140, e.uid);
    graze(lctx, lock, 130, e.uid);
    expect(enemyJammedAt(e, lock.world.tick)).toBe(false);
  });

  it('a boss graze leaves the same tick Lightning Rod micro available for a stage shooter', () => {
    const rig = makeRig(S1 | S2 | S3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const boss = spawnEnemy(rig.world, 110, 120, { bossPart: true });
    const stage = spawnEnemy(rig.world, 200, 150);
    graze(ctx, rig, 140, boss.uid);
    graze(ctx, rig, 130, stage.uid);
    expect(waspShots(rig.world).map(s => s.homingTargetUid)).toEqual([stage.uid]);
  });

  it('Lightning Rod: every graze fires a FREE micro at the shooter (one per 10 ticks) and builds graze heat', () => {
    const rig = makeRig(S1 | S2 | S3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const shooter = rig.pin(spawnEnemy(rig.world, 200, 150));
    const regs = rig.p.overhaulRegs;
    const before = waspShots(rig.world).length;
    graze(ctx, rig, 140, shooter.uid);
    const launched = waspShots(rig.world);
    expect(launched).toHaveLength(before + 1);
    const micro = launched[launched.length - 1]!;
    expect(micro.homingTargetUid).toBe(shooter.uid);
    expect(micro.turnRateAng).toBeGreaterThan(0);
    // Non-boss (W8d): the free micro never locks or damages a boss part.
    expect(micro.isShrapnel).toBe(true);
    expect(regs[WASP_REG.GRAZE_HEAT]).toBe(2_500);
    // A second graze inside the 10-tick gate only heats up.
    rig.world.tick += 5;
    graze(ctx, rig, 130, shooter.uid);
    expect(waspShots(rig.world)).toHaveLength(before + 1);
    expect(regs[WASP_REG.GRAZE_HEAT]).toBe(5_000);
    rig.world.tick += 5;
    graze(ctx, rig, 120, shooter.uid);
    const rods = waspShots(rig.world);
    expect(rods).toHaveLength(before + 2);
    // Free: the next salvo is the full volley.
    rig.step(FIRE);
    expect(firedThisTick(rig.world).filter((s) => !rods.includes(s))).toHaveLength(LV6_VOLLEY);
    // Heat cools by 40 bps per tick.
    const heat = regs[WASP_REG.GRAZE_HEAT]!;
    rig.step(0);
    expect(regs[WASP_REG.GRAZE_HEAT]).toBe(heat - 40);
  });

  it('Lightning Rod v4: unmarked foes still draw homing (marked-only homing removed); a mark still draws the swarm', () => {
    const locksOn = (mask: number, markIt: boolean) => {
      const rig = makeRig(mask);
      const ctx = getLiveOverhaulContext(rig.world, REG);
      const foe = rig.pin(spawnEnemy(rig.world, 220, 150, { radiusPx: 12 }));
      const other = rig.pin(spawnEnemy(rig.world, 60, 200, { radiusPx: 12 }));
      if (markIt) ctx.markEnemy(rig.p, foe, 100_000);
      let locked = 0;
      let lockedOther = 0;
      let blind = 0;
      for (let t = 0; t < 40; t++) {
        rig.step(FIRE);
        for (const s of waspShots(rig.world)) {
          if (s.turnRateAng > 0 && s.homingTargetUid === foe.uid) locked += 1;
          if (s.turnRateAng > 0 && s.homingTargetUid === other.uid) lockedOther += 1;
          if (s.turnRateAng === 0) blind += 1;
        }
      }
      return { locked, lockedOther, blind };
    };
    const unmarked = locksOn(S1 | S2 | S3, false);
    expect(unmarked.locked).toBeGreaterThan(0);
    expect(unmarked.lockedOther).toBeGreaterThan(0);
    expect(unmarked.blind).toBe(0);
    // Graze Lock's mark still draws the homing (a preference: the swarm switches to it).
    const marked = locksOn(S1 | S2 | S3, true);
    expect(marked.locked).toBeGreaterThan(0);
    expect(marked.lockedOther).toBe(0);
  });

  it('Graze Lock switches to the next nearest marked target when the cached mark is already pierced (pool-order independent)', () => {
    for (const cFirst of [true, false]) {
      const rig = makeRig(S1);
      installPilotModules(rig.p, ['sys_tac_sabot_core'], REG);
      const a = rig.pin(spawnEnemy(rig.world, 135, 225));
      const c = cFirst ? rig.pin(spawnEnemy(rig.world, 135, 100)) : null;
      const b = rig.pin(spawnEnemy(rig.world, 160, 130));
      if (!cFirst) rig.pin(spawnEnemy(rig.world, 135, 100));
      void c;
      const ctx = getLiveOverhaulContext(rig.world, REG);
      ctx.markEnemy(rig.p, a, 240);
      ctx.markEnemy(rig.p, b, 240);
      rig.step(FIRE);
      const salvo = firedThisTick(rig.world);
      const missile = salvo[0]!;
      for (const shot of salvo) if (shot !== missile) shot.active = false;
      for (let t = 0; t < 40 && !missile.hitUids.length; t++) rig.step(0);
      expect(missile.hitUids).toEqual([a.uid]);
      for (let t = 0; t < 5; t++) rig.step(0);
      expect(missile.homingTargetUid, `cFirst=${cFirst}`).toBe(b.uid);
    }
  });

  it('Sabot Core adds one primary pierce and homing skips a pierced target even with Graze Lock or a beacon', () => {
    for (const mask of [0, S1, G1 | G2 | G3]) {
      const rig = makeRig(mask);
      installPilotModules(rig.p, ['sys_tac_sabot_core'], REG);
      const first = rig.pin(spawnEnemy(rig.world, 135, 225));
      const second = rig.pin(spawnEnemy(rig.world, 135, 125));
      if (mask === S1) getLiveOverhaulContext(rig.world, REG).markEnemy(rig.p, first, 240);
      if (mask & G3) {
        rig.p.overhaulRegs[WASP_REG.BEACON_UID] = first.uid + 1;
        rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = 240;
      }
      rig.step(FIRE);
      const salvo = firedThisTick(rig.world);
      expect(salvo).toHaveLength(LV6_VOLLEY);
      for (const shot of salvo) expect(shot.pierceRemaining).toBe(1);
      const missile = salvo[0]!;
      for (const shot of salvo) if (shot !== missile) shot.active = false;
      for (let t = 0; t < 40 && !missile.hitUids.length; t++) rig.step(0);
      expect(missile.hitUids).toEqual([first.uid]);
      expect(missile.active).toBe(true);
      expect(missile.pierceRemaining).toBe(0);
      for (let t = 0; t < 5; t++) rig.step(0);
      expect(missile.homingTargetUid).toBe(second.uid);
      for (let t = 0; t < 30 && missile.active; t++) rig.step(0);
      expect(second.hpSub).toBeLessThan(second.maxHpSub);
      expect(missile.active).toBe(false);
    }
  });

  it('homing priority rotates over exposed targets, falls back to defended waves and preserves mixed boss order', () => {
    for (const mode of ['mixed', 'defended', 'plain', 'boss'] as const) {
      const rig = makeRig(0);
      rig.step(FIRE);
      const targets = [50, 90, 130, 170, 210].map(x => spawnEnemy(rig.world, x, 90));
      if (mode !== 'plain') {
        targets[0]!.shieldedByUid = targets[1]!.uid;
        targets[2]!.stanceTicks = 20;
        targets[4]!.armorBps = 5_000;
      }
      if (mode === 'defended') {
        targets[1]!.stanceTicks = 10;
        targets[3]!.armorBps = 8_000;
      }
      if (mode === 'boss') targets[3]!.bossPartId = 'boss_s1_colossus_turret_fl';
      const shots = waspShots(rig.world);
      expect(shots.length).toBeGreaterThan(5);
      rig.p.seekerRrIndex = 3;
      for (const s of shots) s.retargetTimerTicks = 1;
      stepMotionAndEnemyAI(rig.world, REG, getLiveOverhaulContext(rig.world, REG));
      const expected = mode === 'mixed' ? [targets[1]!, targets[3]!] : targets;
      expect(shots.map(s => s.homingTargetUid), mode).toEqual(shots.map((_, i) => expected[(3 + i) % expected.length]!.uid));
    }
  });

  it('homing eligibility applies at acquisition: no missile ever steers toward a foe the cards forbid (W8d finding 4)', () => {
    // Graze Lock (with Lightning Rod): a fresh missile's first turn is toward the marked foe, never the nearer unmarked one.
    {
      const rig = makeRig(S1 | S2 | S3);
      const ctx = getLiveOverhaulContext(rig.world, REG);
      const marked = rig.pin(spawnEnemy(rig.world, 220, 150));
      const other = rig.pin(spawnEnemy(rig.world, 40, 300));
      ctx.markEnemy(rig.p, marked, 100_000);
      const prevAng = new Map<PlayerShotSlot, { tick: number; ang: number }>();
      let firstTurns = 0;
      for (let t = 0; t < 40; t++) {
        rig.step(FIRE);
        for (const s of waspShots(rig.world)) {
          expect(s.homingTargetUid).not.toBe(other.uid);
          const seen = prevAng.get(s);
          if (seen === undefined || seen.tick !== s.spawnedTick) {
            prevAng.set(s, { tick: s.spawnedTick, ang: s.angleAng });
            continue;
          }
          if (seen.ang === s.angleAng || seen.ang < 0) continue;
          const desired = fxAtan2(marked.y - s.prevY, marked.x - s.prevX) & 1023;
          const signed = (a: number): number => (a >= 512 ? a - 1024 : a);
          const step = signed((s.angleAng - seen.ang) & 1023);
          expect(Math.sign(step), `missile t${s.spawnedTick}`).toBe(Math.sign(signed((desired - seen.ang) & 1023)));
          seen.ang = -1;
          firstTurns += 1;
        }
      }
      expect(firstTurns).toBeGreaterThan(10);
    }
    // Designator Beacon: a fresh missile's first turn is toward the beacon, never toward the nearer unmarked foe.
    {
      const rig = makeRig(G1 | G2 | G3);
      const beacon = rig.pin(spawnEnemy(rig.world, 135, 220));
      const other = rig.pin(spawnEnemy(rig.world, 40, 300));
      for (let t = 0; t < 46; t++) rig.step(FOCUS);
      expect(rig.p.overhaulRegs[WASP_REG.BEACON_UID]).toBe(beacon.uid + 1);
      const prevAng = new Map<PlayerShotSlot, { tick: number; ang: number }>();
      let firstTurns = 0;
      for (let t = 0; t < 40; t++) {
        rig.step(FIRE);
        for (const s of waspShots(rig.world)) {
          expect(s.homingTargetUid).not.toBe(other.uid);
          const seen = prevAng.get(s);
          if (seen === undefined || seen.tick !== s.spawnedTick) {
            prevAng.set(s, { tick: s.spawnedTick, ang: s.angleAng });
            continue;
          }
          if (seen.ang === s.angleAng || seen.ang < 0) continue;
          // First turn of this missile: it steered from (prevX, prevY) toward the beacon.
          const desired = fxAtan2(beacon.y - s.prevY, beacon.x - s.prevX) & 1023;
          const signed = (a: number): number => (a >= 512 ? a - 1024 : a);
          const step = signed((s.angleAng - seen.ang) & 1023);
          expect(Math.sign(step), `missile t${s.spawnedTick}`).toBe(Math.sign(signed((desired - seen.ang) & 1023)));
          seen.ang = -1;
          firstTurns += 1;
        }
      }
      expect(firstTurns).toBeGreaterThan(10);
    }
  });

  it('Lightning Rod boss condition: graze heat moves the build from its floor to its peak', () => {
    const rig = makeRig(S1 | S2 | S3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const part = spawnEnemy(rig.world, 135, 200, { bossPart: true, radiusPx: 20 });
    const shot = probeShot(rig, WASP_ROLE.HOMING);
    expect(waspConditionBps(ctx, rig.p, shot, part)).toBe(0);
    rig.p.overhaulRegs[WASP_REG.GRAZE_HEAT] = 5_000;
    expect(waspConditionBps(ctx, rig.p, shot, part)).toBe(5_000);
    rig.p.overhaulRegs[WASP_REG.GRAZE_HEAT] = 10_000;
    expect(waspConditionBps(ctx, rig.p, shot, part)).toBe(10_000);
    expect(SEEKER_BEHAVIOR.bossConditionBps!(ctx, rig.p, shot, part)).toBe(10_000);
  });
});

/* ------------------------------------------------------------------ */
/* ESCORT (Role)                                                       */
/* ------------------------------------------------------------------ */

function escortDrones(world: WorldState): PlayerShotSlot[] {
  return waspShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
}

function ringGaps(drones: PlayerShotSlot[]): number[] {
  const angles = drones.map((d) => d.orbitAngleAng).sort((a, b) => a - b);
  return angles.map((a, i) => (angles[(i + 1) % angles.length]! - a) & 1023).sort((a, b) => a - b);
}

describe('Volt Wasp ESCORT — Interceptor Micros · Picket Line · Escort Ring', () => {
  it('spare micros strike the nearest aircraft through a boss part as secondary hits without Sabot pierce', () => {
    const rig = makeRig(E1);
    installPilotModules(rig.p, ['sys_tac_sabot_core'], REG);
    const part = rig.pin(spawnEnemy(rig.world, 135, PLANE_Y - 52, { bossPart: true, radiusPx: 20 }));
    const farther = rig.pin(spawnEnemy(rig.world, 180, PLANE_Y - 140));
    const near = rig.pin(spawnEnemy(rig.world, 135, PLANE_Y - 110));
    rig.step(FIRE);
    const salvo = firedThisTick(rig.world);
    expect(salvo).toHaveLength(LV6_VOLLEY + 2);
    const micros = salvo.filter((s) => s.isShrapnel);
    expect(micros).toHaveLength(2);
    for (const s of micros) {
      expect(s.homingTargetUid).toBe(near.uid);
      expect(s.genDepth).toBe(1);
      expect(s.pierceRemaining).toBe(0);
    }
    for (const s of salvo) if (!s.isShrapnel) s.active = false;
    for (let t = 0; t < 24; t++) rig.step(0);
    expect(near.hpSub).toBeLessThan(near.maxHpSub);
    expect(near.lastHitSource).toBe('splash');
    expect(part.hpSub).toBe(part.maxHpSub);
    expect(farther.hpSub).toBe(farther.maxHpSub);
  });

  it('aircraft acquisition requires a live, visible air target in 160 px and skips prior hits', () => {
    const rig = makeRig(E1);
    const { world } = rig;
    spawnEnemy(world, 135, PLANE_Y - 161);
    spawnEnemy(world, 135, 260).layer = 'ground';
    spawnEnemy(world, 148, 260).layerOverride = 'ground';
    spawnEnemy(world, 165, 260).shutterOpen = false;
    spawnEnemy(world, 180, 260).leadInTicks = 10;
    spawnEnemy(world, 190, 260).submergedState = 1;
    spawnEnemy(world, 200, 260).hpSub = 0;
    spawnEnemy(world, -1, 260);
    spawnEnemy(world, 210, 260, { bossPart: true });
    // Fire directly because the stage's breach cycle resets the scout's submerged state before weapons run.
    stepPlayerWeapons(world, [FIRE, 0], REG, getLiveOverhaulContext(world, REG));
    expect(waspShots(world)).toHaveLength(LV6_VOLLEY);

    const clear = makeRig(E1);
    const edge = clear.pin(spawnEnemy(clear.world, 135, PLANE_Y - 160));
    clear.step(FIRE);
    const micro = firedThisTick(clear.world).find((s) => s.isShrapnel)!;
    expect(micro.homingTargetUid).toBe(edge.uid);
    micro.hitUids.push(edge.uid);
    clear.step(0);
    expect(micro.homingTargetUid).toBe(-1);
  });

  it('air hunters break off for new ordnance near the partner', () => {
    const rig = makeRig(E1, { coop: true, x: 40, partnerX: 230 });
    const foe = rig.pin(spawnEnemy(rig.world, 40, 200));
    rig.step(FIRE);
    const micro = firedThisTick(rig.world).find((s) => s.isShrapnel)!;
    expect(micro.homingTargetUid).toBe(foe.uid);
    const round = spawnBullet(rig.world, 230, 250, -1, 'missile');
    rig.step(0);
    expect(micro.tendrilIdx).toBe(WASP_ROLE.INTERCEPT);
    expect(micro.homingTargetUid).toBe(round.uid);
  });

  it('Picket Line fills its ten slots first, then sends spare micros after aircraft', () => {
    for (const mask of [E1 | E2, E1 | E2 | E3]) {
      const rig = makeRig(mask);
      const foe = rig.pin(spawnEnemy(rig.world, 215, 220));
      rig.step(FIRE);
      expect(firedThisTick(rig.world).filter((s) => s.tendrilIdx >= WASP_ROLE.PICKET)).toHaveLength(2);
      for (let t = 0; t < 40; t++) rig.step(FIRE);
      expect(waspShots(rig.world).filter((s) => s.tendrilIdx >= WASP_ROLE.PICKET)).toHaveLength(10);
      const spare = firedThisTick(rig.world).filter((s) => s.isShrapnel);
      expect(spare.map((s) => s.homingTargetUid)).toEqual([foe.uid, foe.uid]);
      expect(slowFieldScaleAt(rig.world.slowFields, rig.p.x, rig.p.y - 40 * PX)).toBe(6_000);
    }
  });

  it('Interceptor Micros: 2 micros per salvo hunt and cut ordnance near the PARTNER (co-op), not just near you', () => {
    const rig = makeRig(E1, { coop: true, x: 40, partnerX: 230 });
    rig.pin(spawnEnemy(rig.world, 40, 260));
    const roundA = spawnBullet(rig.world, 230, 236, -1, 'missile');
    const roundB = spawnBullet(rig.world, 210, 250, -1, 'missile');
    rig.step(FIRE);
    const interceptors = firedThisTick(rig.world).filter((s) => s.tendrilIdx === WASP_ROLE.INTERCEPT);
    expect(interceptors).toHaveLength(2);
    expect(new Set(interceptors.map((s) => s.homingTargetUid))).toEqual(new Set([roundA.uid, roundB.uid]));
    let cut = false;
    for (let t = 0; t < 90 && (roundA.active || roundB.active); t++) {
      rig.step(0);
      cut ||= hasProc(rig.world, 'ordnance_cut');
    }
    expect(roundA.active).toBe(false);
    expect(roundB.active).toBe(false);
    expect(cut).toBe(true);

    // Out of everyone's 160 px reach: no interceptor.
    const far = makeRig(E1, { coop: true, x: 40, partnerX: 230 });
    spawnBullet(far.world, 135, 30, -1, 'missile');
    far.step(FIRE);
    expect(firedThisTick(far.world).filter((s) => s.tendrilIdx === WASP_ROLE.INTERCEPT)).toHaveLength(0);
  });

  it('Interceptor Micros v4: the missiles −15% cost is gone (stage and boss)', () => {
    for (const mask of [E1, E1 | E2]) {
      const rig = makeRig(mask);
      const foe = spawnEnemy(rig.world, 135, 200);
      const part = spawnEnemy(rig.world, 60, 200, { bossPart: true, radiusPx: 20 });
      expect(hitDmg(rig, probeShot(rig, WASP_ROLE.HOMING), foe)).toBe(1_000);
      expect(hitDmg(rig, probeShot(rig, WASP_ROLE.HOMING), part)).toBe(1_000);
    }
    // Every Escort card floors at +500 on bosses (no cost in the declaration either).
    expect(floorOf(E1)).toBe(1.05);
    expect(floorOf(E1 | E2)).toBe(1.1);
  });

  it('Picket Line: with no ordnance 2 escort micros loiter 40 px ahead for 180 ticks (max 10), then dive a target', () => {
    const rig = makeRig(E1 | E2);
    rig.step(FIRE);
    const pickets = firedThisTick(rig.world).filter((s) => s.tendrilIdx >= WASP_ROLE.PICKET);
    expect(pickets).toHaveLength(2);
    const picket = pickets[0]!;
    expect(picket.turnRateAng).toBe(0);
    for (let t = 0; t < 40; t++) rig.step(FIRE);
    expect(picket.active).toBe(true);
    expect(picket.vx).toBe(0);
    expect(picket.vy).toBe(0);
    expect(picket.y).toBe(rig.p.y - 10_240);
    expect(Math.abs(picket.x - rig.p.x)).toBeLessThanOrEqual(8_192);
    // The screen holds at most 10 pickets.
    expect(waspShots(rig.world).filter((s) => s.tendrilIdx >= WASP_ROLE.PICKET).length).toBe(10);
    const target = rig.pin(spawnEnemy(rig.world, 135, 120));
    while (picket.ageTicks < 180) rig.step(0);
    rig.step(0);
    expect(picket.tendrilIdx).toBe(WASP_ROLE.HOMING);
    expect(picket.turnRateAng).toBeGreaterThan(0);
    expect(picket.homingTargetUid).toBe(target.uid);
  });

  it('Picket Line: the screen slows enemy bullets to 60% while a picket is on station', () => {
    const rig = makeRig(E1 | E2);
    for (let t = 0; t < 20; t++) rig.step(FIRE);
    const fields = rig.world.slowFields.filter((f) => f.active && f.ownerPilot === 0);
    expect(fields).toHaveLength(1);
    expect(fields[0]!.kind).toBe(SLOW_FIELD_KIND.SEGMENT);
    expect(fields[0]!.scaleBps).toBe(6_000);
    expect(slowFieldScaleAt(rig.world.slowFields, rig.p.x, rig.p.y - 10_240)).toBe(6_000);
    expect(slowFieldScaleAt(rig.world.slowFields, rig.p.x, rig.p.y - 30_000)).toBe(10_000);
    // Interceptor Micros alone: no screen.
    const plain = makeRig(E1);
    for (let t = 0; t < 20; t++) plain.step(FIRE);
    expect(plain.world.slowFields.filter((f) => f.active)).toHaveLength(0);
  });

  it('Picket Line: a loitering picket turns interceptor when ordnance enters range', () => {
    const rig = makeRig(E1 | E2);
    rig.step(FIRE);
    const picket = firedThisTick(rig.world).find((s) => s.tendrilIdx >= WASP_ROLE.PICKET)!;
    for (let t = 0; t < 30; t++) rig.step(0);
    const round = spawnBullet(rig.world, 100, 250, -1, 'missile');
    rig.step(0);
    expect(picket.tendrilIdx).toBe(WASP_ROLE.INTERCEPT);
    expect(picket.homingTargetUid).toBe(round.uid);
  });

  it('Escort Ring: 6 ordnance-cutting drones JAM the stage enemies they touch; 3 guard the partner within 96 px', () => {
    const rig = makeRig(E1 | E2 | E3, { coop: true, x: 120, partnerX: 180 });
    for (let t = 0; t < 10; t++) rig.step(FIRE);
    const drones = () => escortDrones(rig.world);
    expect(drones()).toHaveLength(6);
    for (const d of drones()) {
      expect(d.orbitRadiusFx).toBe(40 * PX);
      expect(d.ordnanceBreaker).toBe(true);
      expect(d.isShrapnel).toBe(true);
    }
    expect(drones().filter((d) => d.orbitCenterPilot === 1)).toHaveLength(3);
    // A foe parked on the ring gets jammed.
    const foe = rig.pin(spawnEnemy(rig.world, 120, PLANE_Y - 40, { radiusPx: 12 }));
    let jammed = false;
    for (let t = 0; t < 30 && !jammed; t++) {
      rig.step(0);
      jammed = enemyJammedAt(foe, rig.world.tick);
    }
    expect(jammed).toBe(true);

    // Partner beyond 96 px: the whole ring returns to you.
    const apart = makeRig(E1 | E2 | E3, { coop: true, x: 40, partnerX: 230 });
    for (let t = 0; t < 10; t++) apart.step(FIRE);
    expect(escortDrones(apart.world).filter((s) => s.orbitCenterPilot === 1)).toHaveLength(0);

    // Partner down: no drone orbits them.
    rig.partner.status = 'DownedBeacon';
    rig.step(FIRE);
    expect(drones().filter((d) => d.orbitCenterPilot === 1)).toHaveLength(0);
  });

  it.each([false, true])('Escort Ring: each slot keeps rotating through two full refreshes (coop=%s)', (coop) => {
    const rig = makeRig(E1 | E2 | E3, { coop });
    // The first salvo leaves holes earlier in the shot pool for the replacement drones.
    const slots = new Map<number, [number, number]>();
    for (let t = 1; t <= 1_210; t++) {
      rig.step(t === 1 ? FIRE : 0);
      const drones = escortDrones(rig.world);
      expect(drones, `tick ${t}`).toHaveLength(Math.min(t, 6));
      for (const d of drones) {
        const slot: [number, number] = [(d.orbitAngleAng - t * 12) & 1023, d.orbitCenterPilot];
        if (!slots.has(d.uid)) slots.set(d.uid, slot);
        expect(slot, `drone ${d.uid} tick ${t}`).toEqual(slots.get(d.uid));
      }
      if (t < 6) continue;
      expect(ringGaps(drones), `tick ${t}`).toEqual([170, 170, 171, 171, 171, 171]);
      if (coop) {
        for (const center of [-1, 1]) {
          expect(ringGaps(drones.filter((d) => d.orbitCenterPilot === center)), `pilot ${center} tick ${t}`).toEqual([341, 341, 342]);
        }
      }
    }
    expect(slots.size).toBe(18);
  });

  it('Escort Ring: a lost guard is replaced in its moving slot even when the pool reuses an earlier entry', () => {
    const rig = makeRig(E1 | E2 | E3, { coop: true });
    rig.step(FIRE);
    for (let t = 0; t < 100; t++) rig.step(0);
    const before = escortDrones(rig.world);
    const lost = before.filter((d) => d.orbitCenterPilot === 1)[1]!;
    const { uid, x, y, orbitAngleAng } = lost;
    lost.active = false;
    rig.step(0);
    const after = escortDrones(rig.world);
    expect(after).toHaveLength(6);
    const replacement = after[0]!;
    expect(replacement.uid).toBeGreaterThan(uid);
    expect(replacement.orbitCenterPilot).toBe(1);
    expect(replacement.orbitAngleAng).toBe((orbitAngleAng + 12) & 1023);
    expect([replacement.prevX, replacement.prevY]).toEqual([x, y]);
    expect(ringGaps(after)).toEqual([170, 170, 171, 171, 171, 171]);
  });

  it('Escort Ring: the same three guard slots split off after separation, partner revival and hit-stop', () => {
    const rig = makeRig(E1 | E2 | E3, { coop: true, x: 80, partnerX: 176 });
    for (let t = 0; t < 6; t++) rig.step(0);
    const drones = escortDrones(rig.world);
    const guards = () => drones.filter((d) => d.orbitCenterPilot === 1).map((d) => d.uid);
    const original = guards();
    expect(original).toHaveLength(3);
    const angles = drones.map((d) => d.orbitAngleAng);
    rig.partner.x += 1; // One Fx beyond 96 px. The rig restores the exact boundary after this step.
    rig.step(0);
    expect(guards()).toEqual([]);
    expect(ringGaps(drones)).toEqual([170, 170, 171, 171, 171, 171]);
    rig.step(0);
    expect(guards()).toEqual(original);
    rig.partner.status = 'DownedBeacon';
    rig.partner.beacon.remainingTicks = 100;
    rig.step(0);
    expect(guards()).toEqual([]);
    rig.world.hitStopTicks = 3;
    for (let t = 0; t < 3; t++) rig.step(0);
    rig.partner.status = 'Alive';
    rig.step(0);
    expect(guards()).toEqual(original);
    expect(drones.map((d) => d.orbitAngleAng)).toEqual(angles.map((a) => (a + 4 * 12) & 1023));
  });

  it('Escort Ring v4: the main salvo −30% cost is gone (stage and boss); the ring comes on top of the full salvo', () => {
    const rig = makeRig(E1 | E2 | E3);
    const foe = spawnEnemy(rig.world, 135, 200);
    const part = spawnEnemy(rig.world, 60, 200, { bossPart: true, radiusPx: 20 });
    expect(hitDmg(rig, probeShot(rig, WASP_ROLE.HOMING), foe)).toBe(1_000);
    expect(hitDmg(rig, probeShot(rig, WASP_ROLE.HOMING), part)).toBe(1_000);
    expect([floorOf(E1 | E2 | E3), peakOf(E1 | E2 | E3)]).toEqual([1.15, 1.15]);
    // Stage damage: the ring adds to the Picket Line salvo instead of cutting it.
    const salvo = (mask: number): number => {
      const r = makeRig(mask);
      const target = r.pin(spawnEnemy(r.world, 135, 240, { radiusPx: 20 }));
      let dealt = 0;
      for (let t = 0; t < 120; t++) dealt += r.stepDamage(target, FIRE);
      return dealt;
    };
    expect(salvo(E1 | E2 | E3)).toBeGreaterThanOrEqual(salvo(E1 | E2));
  });

  it('Escort Ring: a downed, benched or eliminated pilot loses the whole ring; no drone fights on or guards the partner', () => {
    for (const status of ['DownedBeacon', 'SittingOut', 'Eliminated'] as const) {
      const rig = makeRig(E1 | E2 | E3, { coop: true, x: 120, partnerX: 180 });
      for (let t = 0; t < 10; t++) rig.step(FIRE);
      const drones = () => escortDrones(rig.world);
      expect(drones()).toHaveLength(6);
      rig.p.status = status;
      rig.p.beacon.remainingTicks = 10_000;
      rig.p.deathbombWindowTicks = 10_000;
      const foe = rig.pin(spawnEnemy(rig.world, 180, PLANE_Y - 24, { radiusPx: 12 }));
      const dealt = rig.stepDamage(foe, 0);
      expect(drones(), status).toHaveLength(0);
      expect(dealt, status).toBe(0);
      rig.p.status = 'Alive';
      for (let t = 0; t < 6; t++) rig.step(0);
      expect(ringGaps(drones())).toEqual([170, 170, 171, 171, 171, 171]);
      expect(ringGaps(drones().filter((d) => d.orbitCenterPilot === 1))).toEqual([341, 341, 342]);
    }
  });

  it('Escort Ring: the 3-tick deathbomb window keeps the ring', () => {
    const rig = makeRig(E1 | E2 | E3, { coop: true, x: 120, partnerX: 180 });
    for (let t = 0; t < 10; t++) rig.step(FIRE);
    rig.p.status = 'PendingDeathbomb';
    rig.p.deathbombWindowTicks = 10_000;
    rig.step(FIRE);
    expect(ringGaps(escortDrones(rig.world))).toEqual([170, 170, 171, 171, 171, 171]);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band, calibration model and determinism                        */
/* ------------------------------------------------------------------ */

/** Realized boss-part damage over 300 ticks after a 60-tick warm-up (the v07Balance gate harness). */
function bossDamage(mask: number, distPx: number, focused: boolean, conditionBps: number | null = null): number {
  const handler = SEEKER_BEHAVIOR as WeaponBehaviorHandler;
  const own = handler.bossConditionBps;
  if (conditionBps !== null) handler.bossConditionBps = () => conditionBps;
  try {
    const rig = makeRig(mask);
    const part = spawnEnemy(rig.world, 135, PLANE_Y - distPx, { bossPart: true, radiusPx: 20 });
    rig.pin(part);
    let measured = 0;
    for (let t = 0; t < 360; t++) {
      const dealt = rig.stepDamage(part, focused ? FOCUS : FIRE);
      if (t >= 60) measured += dealt;
    }
    return measured;
  } finally {
    handler.bossConditionBps = own!;
  }
}

const peakOf = (mask: number): number => overhaulBossPeakTargetBps(TABLES, 'wpn_seeker', mask) / 10_000;
const floorOf = (mask: number): number => overhaulBossFloorTargetBps(TABLES, 'wpn_seeker', mask) / 10_000;

/** `bossDamage` with a weapon level, an armored part and optional heavy grazing (a graze from the part every tick). */
function bossDamageWith(mask: number, opts: { distPx?: number; focused?: boolean; level?: WeaponLevel; armorBps?: number; radiusPx?: number; grazing?: boolean }): number {
  const rig = makeRig(mask, { level: opts.level ?? 6 });
  const ctx = getLiveOverhaulContext(rig.world, REG);
  const part = rig.pin(spawnEnemy(rig.world, 135, PLANE_Y - (opts.distPx ?? 140), { bossPart: true, radiusPx: opts.radiusPx ?? 20, armorBps: opts.armorBps ?? 0 }));
  let measured = 0;
  for (let t = 0; t < 360; t++) {
    if (opts.grazing === true) graze(ctx, rig, 135 + ((t % 5) - 2) * 4, part.uid);
    const dealt = rig.stepDamage(part, opts.focused === true ? FOCUS : FIRE);
    if (t >= 60) measured += dealt;
  }
  return measured;
}

describe('Volt Wasp — boss band, calibration and determinism', () => {
  it('declares the Overhauls v4 targets: every card floors at +500 (≥ 0, TTK lift); Designator 1.25× → 1.57×, Lightning Rod → 1.55×', () => {
    const G = G1 | G2 | G3;
    const S = S1 | S2 | S3;
    const E = E1 | E2 | E3;
    expect([floorOf(G | S1 | S2), peakOf(G | S1 | S2)]).toEqual([1.25, 1.57]);
    expect([floorOf(S | G1 | G2), peakOf(S | G1 | G2)]).toEqual([1.25, 1.55]);
    expect([floorOf(S | E1 | E2), peakOf(S | E1 | E2)]).toEqual([1.25, 1.4]);
    expect([floorOf(E | S1 | S2), peakOf(E | S1 | S2)]).toEqual([1.25, 1.25]);
    // Every 3-pick build floors at 1.15× (the Classic S6/S7 70 s TTK cell needs ≥ 1.148×).
    for (const mask of [G, S, E, G1 | S1 | E1, G1 | G2 | S1, E1 | E2 | G1]) expect(floorOf(mask)).toBe(1.15);
  });

  it('representative end builds realize their floor and peak targets (±3%) in both FOCUS states', () => {
    const builds = [G1 | G2 | G3 | S1 | S2, S1 | S2 | S3 | G1 | G2, E1 | E2 | E3 | G1 | G2, G1 | S1 | E1 | G2 | S2];
    for (const focused of [false, true]) {
      for (const distPx of [60, 140]) {
        const bare = bossDamage(0, distPx, focused);
        for (const mask of builds) {
          for (const [state, c, target] of [
            ['floor', 0, floorOf(mask)],
            ['peak', 10_000, peakOf(mask)],
          ] as const) {
            const ratio = bossDamage(mask, distPx, focused, c) / bare;
            const label = `0b${mask.toString(2).padStart(9, '0')} @${distPx}px focused=${focused} ${state} ratio ${ratio.toFixed(3)} target ${target}`;
            expect(ratio, label).toBeGreaterThanOrEqual(Math.max(1.0, target * 0.97));
            expect(ratio, label).toBeLessThanOrEqual(Math.min(1.6, target * 1.03));
          }
        }
      }
    }
  });

  it('live condition: focused Designator fire on its beacon realizes the peak; unfocused, unbeaconed fire the floor', () => {
    const mask = G1 | G2 | G3 | S1 | S2;
    const bare = bossDamage(0, 140, true);
    // Focused 140 px straight ahead: the reticle (240 px) sits past the part, the hold plants the beacon on it.
    const focusedRatio = bossDamage(mask, 140, true) / bare;
    expect(focusedRatio).toBeGreaterThan(peakOf(mask) * 0.95);
    expect(focusedRatio).toBeLessThanOrEqual(1.6);
    const free = bossDamage(mask, 140, false) / bossDamage(0, 140, false);
    expect(free).toBeCloseTo(floorOf(mask), 1);
  });

  it('Lightning Rod under heavy grazing stays inside the band at Lv 1–6: its free micros are stage-only (W8d finding 2)', () => {
    const mask = S1 | S2 | S3 | G1 | G2;
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      for (const focused of [true, false]) {
        const bare = bossDamageWith(0, { level, focused });
        const ratio = bossDamageWith(mask, { level, focused, grazing: true }) / bare;
        const label = `Lv ${level} focused=${focused} ratio ${ratio.toFixed(3)}`;
        expect(ratio, label).toBeLessThanOrEqual(1.6);
        expect(ratio, label).toBeGreaterThanOrEqual(1.0);
      }
    }
    // A graze on a boss part's bullet heats the Rod but launches no micro; a stage shooter still gets one.
    const rig = makeRig(S1 | S2 | S3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const part = rig.pin(spawnEnemy(rig.world, 135, 150, { bossPart: true, radiusPx: 20 }));
    const before = waspShots(rig.world).length;
    graze(ctx, rig, 140, part.uid);
    expect(waspShots(rig.world)).toHaveLength(before);
    expect(rig.p.overhaulRegs[WASP_REG.GRAZE_HEAT]).toBe(2_500);
    const foe = rig.pin(spawnEnemy(rig.world, 200, 150));
    rig.world.tick += 20;
    graze(ctx, rig, 140, foe.uid);
    const micros = waspShots(rig.world);
    expect(micros).toHaveLength(before + 1);
    // …and that micro never damages a boss part it flies through.
    expect(micros[micros.length - 1]!.isShrapnel).toBe(true);
  });

  it('Long Lock shred never lifts an armored boss part past the band (Classic S10 bastion stats, W8d finding 3)', () => {
    const mask = G1 | G2 | G3 | S1 | E1;
    const ratioAt = (armorBps: number): number =>
      bossDamageWith(mask, { focused: true, armorBps, radiusPx: 12 }) / bossDamageWith(0, { focused: true, armorBps, radiusPx: 12 });
    const bare = ratioAt(0);
    const armored = ratioAt(500);
    expect(armored).toBeLessThanOrEqual(1.6);
    expect(armored).toBeCloseTo(bare, 2);
    // Stage targets still take the stacked shred.
    const rig = makeRig(G1 | G2);
    const foe = spawnEnemy(rig.world, 135, 200, { armorBps: 5_000 });
    rig.p.overhaulRegs[WASP_REG.SHRED] = (foe.uid + 1) * 16 + 5;
    const guided = probeShot(rig, WASP_ROLE.GUIDED);
    hitDmg(rig, guided, foe);
    expect(guided.armorPenBps).toBe(5_000);
    const part = spawnEnemy(rig.world, 135, 200, { bossPart: true, armorBps: 5_000 });
    rig.p.overhaulRegs[WASP_REG.SHRED] = (part.uid + 1) * 16 + 5;
    const onPart = probeShot(rig, WASP_ROLE.GUIDED);
    hitDmg(rig, onPart, part);
    expect(onPart.armorPenBps).toBe(0);
  });

  it('the calibration model: mask 0 ignores FOCUS; GUIDANCE changes only the focused volley', () => {
    const tierDef = getWeaponTier(REG.weapons.wpn_seeker, 6);
    const cx = fxFromInt(135);
    const cy = fxFromInt(PLANE_Y);
    const geo = { cx, cy, tx: cx + 20 * PX, ty: cy - 60 * PX, tr: 20 * PX };
    const bare = SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, 0, geo, false);
    expect(bare).toBeGreaterThan(0);
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, 0, geo, true)).toBe(bare);
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, G1 | G2, geo, false)).toBe(bare);
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, S1 | S2 | S3, geo, true)).toBe(bare);
    // Focused, every guided lane converging on the reticle lands on a part straight ahead.
    const ahead = { cx, cy, tx: cx, ty: cy - 60 * PX, tr: 20 * PX };
    const fullVolley = tierDef.emitters.reduce((n, em) => n + em.damageSub * em.count, 0) * 10_000;
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, G1, ahead, true)).toBe(fullVolley);
    // v4: a part well off the guided lanes still gets the swarm once it homes on from the reticle.
    const wide = { cx, cy, tx: cx - 80 * PX, ty: cy - 200 * PX, tr: 20 * PX };
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, G1, wide, true)).toBeGreaterThan(0);
  });

  it('Laser Guidance v4 off the lane: focused builds still realize their band when the guided lanes miss the part', () => {
    // The part sits 80 px left of the nose: guided lanes converge on the reticle and miss it, then home on (v3: 0 hits).
    const offAxis = (mask: number, distPx: number, conditionBps: number): number => {
      const handler = SEEKER_BEHAVIOR as WeaponBehaviorHandler;
      const own = handler.bossConditionBps;
      handler.bossConditionBps = () => conditionBps;
      try {
        const rig = makeRig(mask);
        const part = rig.pin(spawnEnemy(rig.world, 55, PLANE_Y - distPx, { bossPart: true, radiusPx: 20 }));
        // A 120-tick warm-up: a missile that turns back from the 240 px reticle flies ~80 ticks before it lands.
        let measured = 0;
        for (let t = 0; t < 420; t++) {
          const dealt = rig.stepDamage(part, FOCUS);
          if (t >= 120) measured += dealt;
        }
        return measured;
      } finally {
        handler.bossConditionBps = own!;
      }
    };
    for (const distPx of [140, 200]) {
      const bare = offAxis(0, distPx, 10_000);
      expect(bare).toBeGreaterThan(0);
      for (const mask of [G1, G1 | G2, G1 | G2 | S1 | S2 | E1]) {
        for (const [c, target] of [
          [0, floorOf(mask)],
          [10_000, peakOf(mask)],
        ] as const) {
          const ratio = offAxis(mask, distPx, c) / bare;
          const label = `0b${mask.toString(2)} @${distPx}px dx-80 c=${c} ratio ${ratio.toFixed(3)} target ${target}`;
          // The calibration model flies the same reticle hand-off, so the cell realizes its target.
          expect(ratio, label).toBeGreaterThanOrEqual(Math.max(1.0, target * 0.97));
          expect(ratio, label).toBeLessThanOrEqual(Math.min(1.6, target * 1.03));
        }
      }
    }
  });

  it('two identical co-op runs with every Wasp card family active stay hash-identical', () => {
    const run = (): number[] => {
      const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_seeker', 'wpn_seeker'], startWeaponLevel: 6 });
      const world = createWorldState(init);
      world.players[0].upgradeMask = G1 | G2 | G3 | S1 | S2;
      world.players[1].upgradeMask = S1 | S2 | S3 | E1 | E2;
      const hashes: number[] = [];
      for (let t = 0; t < 1_500; t++) {
        const phase = (t >> 6) & 3;
        const p1 = phase === 1 || phase === 2 ? FOCUS : FIRE | (phase === 3 ? INPUT_BIT.LEFT : 0);
        const p2 = FIRE | (phase === 0 ? INPUT_BIT.RIGHT : phase === 2 ? INPUT_BIT.FOCUS : 0);
        stepWorld(world, p1, p2, CONTENT_REGISTRY);
        if (t % 50 === 0) hashes.push(computeStateHash(world));
      }
      return hashes;
    };
    const a = run();
    expect(run()).toEqual(a);
  });
});

/* ------------------------------------------------------------------ */
/* W10d council fixes (Overhauls v4 review)                            */
/* ------------------------------------------------------------------ */

interface BossCell {
  readonly dxPx: number;
  readonly distPx: number;
  readonly radiusPx: number;
  readonly level: WeaponLevel;
  readonly focused: boolean;
  /** Forced Overhaul condition (bps); `null` = the live condition hook. */
  readonly conditionBps: number | null;
  readonly warmTicks: number;
  readonly measureTicks: number;
}

/** Realized boss-part damage of `mask` on a pinned part `dxPx` off the sight line and `distPx` ahead of a still pilot. */
function bossCellDamage(mask: number, cell: BossCell): number {
  const handler = SEEKER_BEHAVIOR as WeaponBehaviorHandler;
  const own = handler.bossConditionBps;
  const forced = cell.conditionBps;
  if (forced !== null) handler.bossConditionBps = () => forced;
  try {
    const rig = makeRig(mask, { level: cell.level });
    const part = rig.pin(spawnEnemy(rig.world, 135 + cell.dxPx, PLANE_Y - cell.distPx, { bossPart: true, radiusPx: cell.radiusPx }));
    let measured = 0;
    for (let t = 0; t < cell.warmTicks + cell.measureTicks; t++) {
      const dealt = rig.stepDamage(part, cell.focused ? FOCUS : FIRE);
      if (t >= cell.warmTicks) measured += dealt;
    }
    return measured;
  } finally {
    handler.bossConditionBps = own!;
  }
}

/** Realized boss damage of `mask` over the bare plane (mask 0) under the same inputs (same part, motion and level). */
function bossCellRatio(mask: number, cell: BossCell): number {
  return bossCellDamage(mask, cell) / bossCellDamage(0, { ...cell, conditionBps: null });
}

describe('Volt Wasp — W10d council fixes', () => {
  it('finding 1: missiles released from the reticle reach an off-axis part (Lv 6, 12 px turret 30 px aside, 120 px ahead)', () => {
    // Council scenario: GUIDANCE I + STATIC I–II + ESCORT I–II, Focus held. Guided missiles miss the part by 30 px at
    // the reticle; before W10d they circled it (turn radius 36 px > hit radius 14.5 px): 0.128× (floor 1.25×).
    const mask = G1 | S1 | S2 | E1 | E2;
    const cell: BossCell = { dxPx: 30, distPx: 120, radiusPx: 12, level: 6, focused: true, conditionBps: null, warmTicks: 60, measureTicks: 300 };
    const ratio = bossCellRatio(mask, cell);
    // Released missiles hit at the floor (they are no longer guided); the window is the v07Balance one.
    expect(ratio, `ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(floorOf(mask) * 0.97);
    expect(ratio, `ratio ${ratio.toFixed(3)}`).toBeLessThanOrEqual(1.6);
  });

  it('finding 1: GUIDANCE I–III with no beacon (part 250 px ahead, 30 px off the sight line) lands its swarm, and E knows it', () => {
    // Council scenario: 14 of 16 micros missed the reticle and orbited the part at 26–29 px while E counted all 16
    // (it assumed a beacon on the part): 0.41× against a 1.15× floor.
    const mask = G1 | G2 | G3;
    for (const radiusPx of [12, 20]) {
      const cell: BossCell = { dxPx: 30, distPx: 250, radiusPx, level: 6, focused: true, conditionBps: null, warmTicks: 120, measureTicks: 320 };
      const ratio = bossCellRatio(mask, cell);
      expect(ratio, `r${radiusPx} ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(floorOf(mask) * 0.97);
      expect(ratio, `r${radiusPx} ratio ${ratio.toFixed(3)}`).toBeLessThanOrEqual(1.6);
    }
    // No beacon can stand there (30 px > 12 + 8 px of sight line), so E flies the reticle hand-off like GUIDANCE I–II.
    const tierDef = getWeaponTier(REG.weapons.wpn_seeker, 6);
    const cx = fxFromInt(135);
    const cy = fxFromInt(PLANE_Y);
    const off = { cx, cy, tx: cx + 30 * PX, ty: cy - 250 * PX, tr: 12 * PX };
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, mask, off, true)).toBe(SEEKER_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, 6, G1 | G2, off, true));
    // A released missile turns straight onto the part at the hand-off.
    const rig = makeRig(mask);
    const part = rig.pin(spawnEnemy(rig.world, 165, PLANE_Y - 250, { bossPart: true, radiusPx: 12 }));
    // Hold Focus until Long Lock has pushed the reticle out to 240 px (10 px short of the part, 30 px aside).
    for (let t = 0; t < 60; t++) rig.step(FOCUS);
    rig.step(FOCUS);
    while (firedThisTick(rig.world).length === 0) rig.step(FOCUS);
    const missile = firedThisTick(rig.world)[5]!;
    while (missile.active && missile.tendrilIdx === WASP_ROLE.GUIDED) rig.step(FOCUS);
    expect(missile.active).toBe(true);
    expect(rig.p.overhaulRegs[WASP_REG.BEACON_UID]).toBe(0);
    expect(missile.homingTargetUid).toBe(part.uid);
    expect(missile.angleAng).toBe(fxAtan2(part.y - missile.y, part.x - missile.x) & 1023);
    for (let t = 0; t < 12 && missile.active; t++) rig.step(FOCUS);
    expect(missile.active, 'the released missile lands within 12 ticks').toBe(false);
  });

  describe('finding 1: every legal GUIDANCE mask realizes [1.00×, 1.60×] off-axis', () => {
    // Every legal mask owning GUIDANCE I, focused and unfocused, floor and peak, against the bare plane under the same
    // inputs. The window is 320 ticks (40 salvos of the Wasp's 8-tick cadence): a 300-tick window holds 37.5 salvos, so
    // a 2-missile Lv 1 salvo landing on either side of the window edge moves the reading by ±2.7% (the 1.57× Designator
    // peak reads 1.611× at Lv 1, 120 px, 30 px aside); an aligned window reads every cell within 0.3% of its target.
    const masks: number[] = [];
    for (let m = 1; m <= UPGRADE_MASK_ALL; m++) if ((m & G1) !== 0 && isLegalUpgradeMask(m)) masks.push(m);
    for (const level of [1, 6] as const) {
      for (const radiusPx of [12, 20]) {
        it(`Lv ${level}, ${radiusPx} px parts, both distances, offsets and Focus states`, () => {
          expect(masks.length).toBeGreaterThan(20);
          let cells = 0;
          for (const distPx of [120, 250]) {
            for (const dxPx of [30, 60]) {
              for (const focused of [true, false]) {
                const cell: BossCell = { dxPx, distPx, radiusPx, level, focused, conditionBps: null, warmTicks: 120, measureTicks: 320 };
                const bare = bossCellDamage(0, cell);
                expect(bare).toBeGreaterThan(0);
                for (const mask of masks) {
                  const twoState = floorOf(mask) !== peakOf(mask);
                  for (const conditionBps of twoState ? [0, 10_000] : [10_000]) {
                    const ratio = bossCellDamage(mask, { ...cell, conditionBps }) / bare;
                    const label = `Lv ${level} r${radiusPx} @${distPx}px dx${dxPx} ${focused ? 'FOCUS' : 'free'} 0b${mask.toString(2).padStart(9, '0')} c${conditionBps} ratio ${ratio.toFixed(3)}`;
                    expect(ratio, label).toBeGreaterThanOrEqual(1.0);
                    expect(ratio, label).toBeLessThanOrEqual(1.6);
                    cells += 1;
                  }
                }
              }
            }
          }
          // Each of the four level/radius pairs covers a quarter of the original matrix.
          expect(cells).toBeGreaterThan(1_000 / 4);
        }, 300_000);
      }
    }
  });

  it('finding 2: a beacon lock is released the moment the beacon leaves the missile’s reach, and the missile reacquires', () => {
    const rig = makeRig(G1 | G2 | G3);
    const beacon = rig.pin(spawnEnemy(rig.world, 135, 200));
    const other = rig.pin(spawnEnemy(rig.world, 230, 290));
    rig.p.overhaulRegs[WASP_REG.BEACON_UID] = beacon.uid + 1;
    rig.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = rig.world.tick + 300;
    const missile = probeShot(rig, WASP_ROLE.HOMING);
    missile.x = fxFromInt(220);
    missile.y = fxFromInt(310);
    missile.turnRateAng = SEEKER_BASE_TURN_ANG;
    missile.homingTargetUid = other.uid;
    // In reach: the preference switches the lock to the beacon.
    rig.step(0);
    expect(missile.homingTargetUid).toBe(beacon.uid);
    const roleOnBeacon = missile.tendrilIdx;
    // Fuel nearly spent (5 ticks ≈ 37 px of flight left): the beacon, ~130 px away, is out of reach.
    missile.ageTicks = missile.maxAgeTicks - 6;
    rig.step(0);
    expect(missile.homingTargetUid).toBe(other.uid);
    expect([roleOnBeacon, missile.tendrilIdx]).toEqual([WASP_ROLE.BEACON, WASP_ROLE.HOMING]);
    // A beacon that expires leaves a plain lock (no forced release).
    const rig2 = makeRig(G1 | G2 | G3);
    const b2 = rig2.pin(spawnEnemy(rig2.world, 135, 200));
    rig2.pin(spawnEnemy(rig2.world, 230, 290));
    rig2.p.overhaulRegs[WASP_REG.BEACON_UID] = b2.uid + 1;
    rig2.p.overhaulRegs[WASP_REG.BEACON_UNTIL] = rig2.world.tick + 1;
    const m2 = probeShot(rig2, WASP_ROLE.HOMING);
    m2.turnRateAng = SEEKER_BASE_TURN_ANG;
    m2.homingTargetUid = b2.uid;
    rig2.step(0);
    rig2.step(0);
    rig2.step(0);
    expect(m2.homingTargetUid).toBe(b2.uid);
    expect(m2.tendrilIdx).toBe(WASP_ROLE.HOMING);
  });

  it('finding 3: Interceptor Micros are 2 extra non-boss micros on top of the full salvo; ordnance never costs boss damage', () => {
    const volleyBossDamage = (withRocket: boolean): { dealt: number; fired: number; interceptors: PlayerShotSlot[] } => {
      const rig = makeRig(E1, { coop: true, x: 135, partnerX: 200 });
      const part = rig.pin(spawnEnemy(rig.world, 135, PLANE_Y - 140, { bossPart: true, radiusPx: 20 }));
      if (withRocket) spawnBullet(rig.world, 200, PLANE_Y - 30, -1, 'missile');
      let dealt = rig.stepDamage(part, FIRE);
      const fired = firedThisTick(rig.world);
      const interceptors = fired.filter((s) => s.tendrilIdx === WASP_ROLE.INTERCEPT);
      for (let t = 0; t < 90; t++) dealt += rig.stepDamage(part, 0);
      return { dealt, fired: fired.length, interceptors };
    };
    const plain = volleyBossDamage(false);
    const hunted = volleyBossDamage(true);
    expect(plain.fired).toBe(LV6_VOLLEY);
    expect(hunted.fired).toBe(LV6_VOLLEY + 2);
    expect(hunted.interceptors).toHaveLength(2);
    for (const s of hunted.interceptors) expect(s.isShrapnel).toBe(true);
    expect(plain.dealt).toBeGreaterThan(0);
    expect(hunted.dealt).toBe(plain.dealt);
  });

  it('finding 4: ESCORT pickets are extra micros, so a fresh part sees the full salvo from the first volley (Lv 1, first 4 s)', () => {
    const mask = E1 | E2 | E3;
    for (const distPx of [60, 140]) {
      const cell: BossCell = { dxPx: 0, distPx, radiusPx: 20, level: 1, focused: false, conditionBps: null, warmTicks: 0, measureTicks: 240 };
      const ratio = bossCellRatio(mask, cell);
      expect(ratio, `@${distPx}px ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(floorOf(mask) * 0.97);
      expect(ratio, `@${distPx}px ratio ${ratio.toFixed(3)}`).toBeLessThanOrEqual(1.6);
    }
    // The two pickets of a salvo come on top of it and never touch a boss part.
    const rig = makeRig(mask, { level: 1 });
    rig.step(FIRE);
    const fired = firedThisTick(rig.world);
    expect(fired).toHaveLength(4);
    const pickets = fired.filter((s) => s.tendrilIdx >= WASP_ROLE.PICKET);
    expect(pickets).toHaveLength(2);
    for (const s of pickets) expect(s.isShrapnel).toBe(true);
  });
});
