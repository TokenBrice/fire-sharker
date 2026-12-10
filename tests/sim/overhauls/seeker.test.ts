/**
 * Refit v2 Wave 2 — VX-5 Volt Wasp (`wpn_seeker`) Overhauls (docs/plans/refit-v2.md §6): one behavior test per card
 * (focused vs unfocused where it matters), the co-op partner effects, the boss band in both FOCUS states and a two-run
 * determinism check. Runs through the live `stepWorld` pipeline on a quiet stage (no stage events, no scroll).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId, type WeaponLevel } from '@content/types';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxAtan2, fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, enemyJammedAt, type EnemyBulletSlot, type EnemySlot, type PlayerShotSlot } from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { SEEKER_BEHAVIOR, SHOT_BEHAVIOR, WASP_REG, WASP_ROLE } from '@sim/systems/weapons/index';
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

function makeRig(mask: number, opts: { coop?: boolean; level?: WeaponLevel; x?: number; partnerX?: number } = {}): Rig {
  const weapons: readonly [WeaponId, WeaponId | null] = opts.coop === true ? ['wpn_seeker', 'wpn_spread'] : ['wpn_seeker', null];
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons, startWeaponLevel: opts.level ?? 6, registry: REG });
  const world = createWorldState({ ...init, registry: REG });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  const partner = world.players[1];
  p.upgradeMask = mask;
  const px = fxFromInt(opts.x ?? 135);
  const py = fxFromInt(PLANE_Y);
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

/* ------------------------------------------------------------------ */
/* GUIDANCE (Focus)                                                    */
/* ------------------------------------------------------------------ */

describe('Volt Wasp GUIDANCE — Laser Guidance · Long Lock · Designator Beacon', () => {
  it('Laser Guidance: focused volleys fly straight at the reticle 120 px ahead; unfocused volleys home', () => {
    const rig = makeRig(G1);
    for (let t = 0; t < 9; t++) rig.step(FOCUS);
    const regs = rig.p.overhaulRegs;
    expect(regs[WASP_REG.RETICLE_DIST]).toBe(30_720);
    expect(regs[WASP_REG.RETICLE_X]).toBe(rig.p.x);
    expect(regs[WASP_REG.RETICLE_Y]).toBe(rig.p.y - 30_720);
    const guided = firedThisTick(rig.world);
    expect(guided).toHaveLength(LV6_VOLLEY);
    for (const s of guided) {
      expect(s.tendrilIdx).toBe(WASP_ROLE.GUIDED);
      expect(s.turnRateAng).toBe(0);
      expect(s.firedFocused).toBe(true);
      expect(s.angleAng).toBe(fxAtan2(regs[WASP_REG.RETICLE_Y]! - s.originY, regs[WASP_REG.RETICLE_X]! - s.originX) & 1023);
    }

    const free = makeRig(G1);
    for (let t = 0; t < 9; t++) free.step(FIRE);
    const homing = firedThisTick(free.world);
    expect(homing).toHaveLength(LV6_VOLLEY);
    for (const s of homing) {
      expect(s.tendrilIdx).toBe(WASP_ROLE.HOMING);
      expect(s.turnRateAng).toBeGreaterThan(0);
    }
  });

  it('Laser Guidance: guided missiles strike what sits under the reticle', () => {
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
  });

  it('Long Lock: held Focus pushes the reticle 120 → 220 px over 60 ticks; release snaps it back', () => {
    const rig = makeRig(G1 | G2);
    for (let t = 0; t < 30; t++) rig.step(FOCUS);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBe(30_720 + (25_600 * 30) / 60);
    for (let t = 0; t < 40; t++) rig.step(FOCUS);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBe(56_320);
    rig.step(FIRE);
    expect(rig.p.overhaulRegs[WASP_REG.RETICLE_DIST]).toBe(30_720);
  });

  it('Long Lock: guided hits shred turret armor (never a core); homing hits do not', () => {
    const run = (mask: number, input: number, core: boolean): number => {
      const rig = makeRig(mask);
      const part = rig.pin(spawnEnemy(rig.world, 135, 246, { bossPart: true, armorBps: 1_000, radiusPx: 20 }));
      if (core) rig.world.boss.coreUids.push(part.uid);
      for (let t = 0; t < 60; t++) rig.step(input);
      return part.armorBps;
    };
    expect(run(G1 | G2, FOCUS, false)).toBeLessThan(1_000);
    expect(run(G1, FOCUS, false)).toBe(1_000);
    expect(run(G1 | G2, FIRE, false)).toBe(1_000);
    expect(run(G1 | G2, FOCUS, true)).toBe(1_000);
  });

  it('Designator Beacon: 60 ticks under the reticle plants a 300-tick beacon every homing missile prioritizes', () => {
    const run = (mask: number) => {
      const rig = makeRig(mask);
      const marked = rig.pin(spawnEnemy(rig.world, 135, 220));
      const near = rig.pin(spawnEnemy(rig.world, 80, 300));
      let planted = false;
      for (let t = 0; t < 61; t++) {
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
    // Without the Capstone the swarm round-robins across both targets.
    const plain = run(G1 | G2);
    expect(plain.planted).toBe(false);
    expect(plain.locks.has(plain.near.uid)).toBe(true);
    // The beacon expires 300 ticks after the hold ended.
    for (let t = 0; t < 300; t++) beacon.rig.step(FIRE);
    expect(regs[WASP_REG.BEACON_UID]).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* STATIC (Flight)                                                     */
/* ------------------------------------------------------------------ */

describe('Volt Wasp STATIC — Graze Lock · Counter-Battery · Lightning Rod', () => {
  it('Graze Lock: a graze MARKs the shooter for 180 ticks and locked missiles switch to it', () => {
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
      return { marked, locks, near, shooter };
    };
    const lit = run(true);
    expect(lit.marked).toBe(true);
    expect([...lit.locks]).toEqual([lit.shooter.uid]);
    const plain = run(false);
    expect(plain.marked).toBe(false);
    expect(plain.locks.has(plain.near.uid)).toBe(true);
  });

  it('Counter-Battery: grazing a marked shooter’s bullet JAMs it; a boss core is never jammed', () => {
    const rig = makeRig(S1 | S2);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const shooter = rig.pin(spawnEnemy(rig.world, 135, 150));
    graze(ctx, rig, 140, shooter.uid);
    expect(enemyJammedAt(shooter, rig.world.tick)).toBe(false);
    graze(ctx, rig, 130, shooter.uid);
    expect(enemyJammedAt(shooter, rig.world.tick)).toBe(true);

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

  it('Lightning Rod: each graze launches a micro at the shooter now and the next salvo fires one fewer (debt ≤ 2)', () => {
    const rig = makeRig(S1 | S2 | S3);
    const ctx = getLiveOverhaulContext(rig.world, REG);
    const shooter = rig.pin(spawnEnemy(rig.world, 200, 150));
    const regs = rig.p.overhaulRegs;
    const before = waspShots(rig.world).length;
    graze(ctx, rig, 140, shooter.uid);
    const launched = waspShots(rig.world);
    expect(launched).toHaveLength(before + 1);
    expect(launched[launched.length - 1]!.homingTargetUid).toBe(shooter.uid);
    expect(launched[launched.length - 1]!.turnRateAng).toBeGreaterThan(0);
    expect(launched[launched.length - 1]!.isShrapnel).toBe(false);
    expect(regs[WASP_REG.ROD_DEBT]).toBe(1);
    // One launch per tick; a second graze in the same tick only marks.
    graze(ctx, rig, 130, shooter.uid);
    expect(regs[WASP_REG.ROD_DEBT]).toBe(1);
    rig.world.tick += 1;
    graze(ctx, rig, 130, shooter.uid);
    expect(regs[WASP_REG.ROD_DEBT]).toBe(2);
    rig.world.tick += 1;
    graze(ctx, rig, 120, shooter.uid);
    expect(regs[WASP_REG.ROD_DEBT]).toBe(2);
    // The next two salvos repay the debt.
    rig.step(FIRE);
    expect(firedThisTick(rig.world)).toHaveLength(LV6_VOLLEY - 1);
    expect(regs[WASP_REG.ROD_DEBT]).toBe(1);
    for (let t = 0; t < 8; t++) rig.step(FIRE);
    expect(firedThisTick(rig.world)).toHaveLength(LV6_VOLLEY - 1);
    expect(regs[WASP_REG.ROD_DEBT]).toBe(0);
    for (let t = 0; t < 8; t++) rig.step(FIRE);
    expect(firedThisTick(rig.world)).toHaveLength(LV6_VOLLEY);
  });
});

/* ------------------------------------------------------------------ */
/* ESCORT (Role)                                                       */
/* ------------------------------------------------------------------ */

describe('Volt Wasp ESCORT — Interceptor Micros · Picket Line · Escort Ring', () => {
  it('Interceptor Micros: the first micro hunts and cuts ordnance near the PARTNER (co-op), not just near you', () => {
    const rig = makeRig(E1, { coop: true, x: 40, partnerX: 230 });
    const round = spawnBullet(rig.world, 230, 236, -1, 'missile');
    rig.step(FIRE);
    const interceptors = firedThisTick(rig.world).filter((s) => s.tendrilIdx === WASP_ROLE.INTERCEPT);
    expect(interceptors).toHaveLength(1);
    expect(interceptors[0]!.homingTargetUid).toBe(round.uid);
    let cut = false;
    for (let t = 0; t < 90 && round.active; t++) {
      rig.step(0);
      cut ||= hasProc(rig.world, 'ordnance_cut');
    }
    expect(round.active).toBe(false);
    expect(cut).toBe(true);

    // Out of everyone's 140 px reach: no interceptor.
    const far = makeRig(E1, { coop: true, x: 40, partnerX: 230 });
    spawnBullet(far.world, 135, 40, -1, 'missile');
    far.step(FIRE);
    expect(firedThisTick(far.world).filter((s) => s.tendrilIdx === WASP_ROLE.INTERCEPT)).toHaveLength(0);
  });

  it('Picket Line: with no ordnance the escort micro loiters 40 px ahead for 120 ticks, then dives a target', () => {
    const rig = makeRig(E1 | E2);
    rig.step(FIRE);
    const picket = firedThisTick(rig.world).find((s) => s.tendrilIdx >= WASP_ROLE.PICKET)!;
    expect(picket).toBeDefined();
    expect(picket.turnRateAng).toBe(0);
    for (let t = 0; t < 40; t++) rig.step(0);
    expect(picket.active).toBe(true);
    expect(picket.vx).toBe(0);
    expect(picket.vy).toBe(0);
    expect(picket.y).toBe(rig.p.y - 10_240);
    expect(Math.abs(picket.x - rig.p.x)).toBeLessThanOrEqual(8_192);
    const target = rig.pin(spawnEnemy(rig.world, 135, 120));
    while (picket.ageTicks < 120) rig.step(0);
    rig.step(0);
    expect(picket.tendrilIdx).toBe(WASP_ROLE.HOMING);
    expect(picket.turnRateAng).toBeGreaterThan(0);
    expect(picket.homingTargetUid).toBe(target.uid);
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

  it('Escort Ring: 6 ordnance-cutting drones; 3 guard the partner while they are Alive within 96 px', () => {
    const rig = makeRig(E1 | E2 | E3, { coop: true, x: 120, partnerX: 180 });
    for (let t = 0; t < 10; t++) rig.step(FIRE);
    const drones = () => rig.world.pools.playerShots.filter((s) => s.active && s.pilot === 0 && s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(drones()).toHaveLength(6);
    for (const d of drones()) {
      expect(d.ordnanceBreaker).toBe(true);
      expect(d.isShrapnel).toBe(true);
    }
    expect(drones().filter((d) => d.orbitCenterPilot === 1)).toHaveLength(3);

    // Partner beyond 96 px: the whole ring returns to you.
    const apart = makeRig(E1 | E2 | E3, { coop: true, x: 40, partnerX: 230 });
    for (let t = 0; t < 10; t++) apart.step(FIRE);
    expect(apart.world.pools.playerShots.filter((s) => s.active && s.pilot === 0 && s.shotBehavior === SHOT_BEHAVIOR.ORBIT && s.orbitCenterPilot === 1)).toHaveLength(0);

    // Partner down: no drone orbits them.
    rig.partner.status = 'DownedBeacon';
    rig.step(FIRE);
    expect(drones().filter((d) => d.orbitCenterPilot === 1)).toHaveLength(0);
  });

  it('Escort Ring: a downed, benched or eliminated pilot loses the whole ring; no drone fights on or guards the partner', () => {
    for (const status of ['DownedBeacon', 'SittingOut', 'Eliminated'] as const) {
      const rig = makeRig(E1 | E2 | E3, { coop: true, x: 120, partnerX: 180 });
      for (let t = 0; t < 10; t++) rig.step(FIRE);
      const drones = () => rig.world.pools.playerShots.filter((s) => s.active && s.pilot === 0 && s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
      expect(drones()).toHaveLength(6);
      rig.p.status = status;
      rig.p.beacon.remainingTicks = 10_000;
      rig.p.deathbombWindowTicks = 10_000;
      const foe = rig.pin(spawnEnemy(rig.world, 180, PLANE_Y - 24, { radiusPx: 12 }));
      const dealt = rig.stepDamage(foe, 0);
      expect(drones(), status).toHaveLength(0);
      expect(dealt, status).toBe(0);
    }
  });

  it('Escort Ring: the 3-tick deathbomb window keeps the ring', () => {
    const rig = makeRig(E1 | E2 | E3, { coop: true, x: 120, partnerX: 180 });
    for (let t = 0; t < 10; t++) rig.step(FIRE);
    rig.p.status = 'PendingDeathbomb';
    rig.p.deathbombWindowTicks = 10_000;
    rig.step(FIRE);
    expect(rig.world.pools.playerShots.filter((s) => s.active && s.pilot === 0 && s.shotBehavior === SHOT_BEHAVIOR.ORBIT)).toHaveLength(6);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band, calibration model and determinism                        */
/* ------------------------------------------------------------------ */

/** Realized boss-part damage over 300 ticks after a 60-tick warm-up (the v07Balance gate harness). */
function bossDamage(mask: number, distPx: number, focused: boolean): number {
  const rig = makeRig(mask);
  const part = spawnEnemy(rig.world, 135, PLANE_Y - distPx, { bossPart: true, radiusPx: 20 });
  rig.pin(part);
  let measured = 0;
  for (let t = 0; t < 360; t++) {
    const dealt = rig.stepDamage(part, focused ? FOCUS : FIRE);
    if (t >= 60) measured += dealt;
  }
  return measured;
}

describe('Volt Wasp — boss band, calibration and determinism', () => {
  it('representative builds realize [0.85×, 1.60×] (D-076) of the bare Wasp in both FOCUS states', () => {
    const builds = [G1 | G2 | G3 | S1 | S2, S1 | S2 | S3 | E1 | E2, E1 | E2 | E3 | G1 | G2, G1 | S1 | E1, E1 | E2];
    for (const focused of [false, true]) {
      for (const distPx of [60, 140]) {
        const bare = bossDamage(0, distPx, focused);
        for (const mask of builds) {
          const ratio = bossDamage(mask, distPx, focused) / bare;
          const label = `0b${mask.toString(2).padStart(9, '0')} @${distPx}px focused=${focused} ratio ${ratio.toFixed(3)}`;
          expect(ratio, label).toBeGreaterThanOrEqual(0.85);
          expect(ratio, label).toBeLessThanOrEqual(1.6);
        }
      }
    }
  });

  it('the calibration model: mask 0 ignores FOCUS; GUIDANCE changes only the focused volley', () => {
    const tables = REG;
    const tierDef = getWeaponTier(REG.weapons.wpn_seeker, 6);
    const cx = fxFromInt(135);
    const cy = fxFromInt(PLANE_Y);
    const geo = { cx, cy, tx: cx + 20 * PX, ty: cy - 60 * PX, tr: 20 * PX };
    const bare = SEEKER_BEHAVIOR.bossVolleyExpectation(tables, tierDef, 6, 0, geo, false);
    expect(bare).toBeGreaterThan(0);
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(tables, tierDef, 6, 0, geo, true)).toBe(bare);
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(tables, tierDef, 6, G1 | G2, geo, false)).toBe(bare);
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(tables, tierDef, 6, S1 | S2 | S3, geo, true)).toBe(bare);
    // Focused, every guided lane converging on the reticle lands on a part straight ahead.
    const ahead = { cx, cy, tx: cx, ty: cy - 60 * PX, tr: 20 * PX };
    const fullVolley = tierDef.emitters.reduce((n, em) => n + em.damageSub * em.count, 0) * 10_000;
    expect(SEEKER_BEHAVIOR.bossVolleyExpectation(tables, tierDef, 6, G1, ahead, true)).toBe(fullVolley);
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
