/**
 * Refit v2 Wave 2 — FS-2 Cyan Shrike (`wpn_spread`) Overhauls (docs/plans/refit-v2.md §6): one behavior test per card
 * (focused vs unfocused where the card cares), co-op partner effects, the boss band in both FOCUS states and a
 * two-run determinism check. Live `stepWorld` on a quiet S1 unless a hook is exercised directly.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponLevel } from '@content/types';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { getWeaponTier } from '@content/types';
import { BPS_ONE, PLAYFIELD_W_FX } from '@sim/constants';
import { ANGLE_UP, fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, allocPlayerShot, enemyJammedAt, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { getEvents } from '@sim/state/events';
import { INPUT_BIT, computeStateHash, createWorldState, type WorldState } from '@sim/state/world';
import {
  BREACH_SLUG_CLASS,
  SHOT_BEHAVIOR,
  SPREAD_BEHAVIOR,
  SPREAD_REG,
  getOverhaulContext,
  fanVolleyExpectation,
  type V07ShotSlotView,
  type V07WeaponTables,
} from '@sim/systems/weapons/index';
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
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });
const TABLES = QUIET as unknown as V07WeaponTables;

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
/** Ranks I..`rank` of family `f` (`0` buckshot, `1` slipstream, `2` flak). */
const fam = (f: number, rank: number): number => ((1 << rank) - 1) << (f * 3);

const FIRE = INPUT_BIT.FIRE;
/** Lv 6 Shrike volley: 3 spears + 7 chevron / crescent pairs. */
const LV6_PELLETS = 17;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;

function makeWorld(mask: number, opts: { coop?: boolean; partnerMask?: number; level?: WeaponLevel; xPx?: number; yPx?: number } = {}): WorldState {
  const coop = opts.coop === true;
  const init = createV07WorldInit({
    seed: 7,
    sectorId: 'sec_1_emerald_foothills',
    mode: coop ? 'coop' : 'solo',
    weapons: coop ? ['wpn_spread', 'wpn_spread'] : ['wpn_spread', null],
    startWeaponLevel: opts.level ?? 6,
    registry: QUIET,
  });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(opts.xPx ?? 135);
  p.y = p.prevY = fxFromInt(opts.yPx ?? 330);
  p.iFrames = 100_000;
  if (coop) {
    const q = world.players[1];
    q.upgradeMask = opts.partnerMask ?? 0;
    q.x = q.prevX = fxFromInt(200);
    q.y = q.prevY = fxFromInt(330);
    q.iFrames = 100_000;
  }
  return world;
}

function spawnEnemy(world: WorldState, xPx: number, yPx: number, opts: { layer?: 'air' | 'ground'; radiusPx?: number; bossPart?: boolean } = {}): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]! as EnemySlot;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = opts.layer ?? 'air';
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(xPx);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = 2_000_000_000;
  e.radiusFx = fxFromInt(opts.radiusPx ?? 10);
  e.attackTimers.length = 0;
  e.shutterOpen = true;
  e.armorBps = 0;
  if (opts.bossPart === true) e.bossPartId = 'boss_s1_colossus_turret_fl';
  return e;
}

function spawnOrdnance(world: WorldState, xPx: number, yPx: number, kind: 'missile' | 'none' = 'missile'): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 768;
  b.maxAgeTicks = 100_000;
  b.ordnanceKind = kind;
  b.sourceEnemyUid = -1;
  b.hpSub = b.maxHpSub = 1_000_000;
  return b;
}

/** Pins enemies (and their HP) and ordnance in place after a tick. */
function pin(enemies: readonly EnemySlot[], xs: readonly number[], ys: readonly number[]): void {
  enemies.forEach((e, i) => {
    e.x = xs[i]!;
    e.y = ys[i]!;
    e.vx = 0;
    e.vy = 0;
  });
}

function ownShots(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return (world.pools.playerShots as unknown as V07ShotSlotView[]).filter((s) => s.active && s.pilot === pilot);
}

function ownPellets(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return ownShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.STANDARD && s.genDepth === 0);
}

/** First volley: one tick with the given input on a fresh world; returns that tick's pellets. */
function firstVolley(world: WorldState, input: number): V07ShotSlotView[] {
  stepWorld(world, input, 0, QUIET);
  return ownPellets(world);
}

function offsetAng(s: V07ShotSlotView): number {
  let d = (s.angleAng - ANGLE_UP) & 1023;
  if (d >= 512) d -= 1024;
  return d;
}

/* ------------------------------------------------------------------ */
/* BUCKSHOT (Focus)                                                    */
/* ------------------------------------------------------------------ */

describe('BUCKSHOT — Choke / Overpressure / Breach Cannon', () => {
  it('Choke: focused volleys collapse the Lv 6 fan to 15° (43 Ang); unfocused volleys keep the full fan', () => {
    const focused = firstVolley(makeWorld(bit('wu_spread_buckshot_1')), FOCUS);
    const free = firstVolley(makeWorld(bit('wu_spread_buckshot_1')), FIRE);
    expect(focused).toHaveLength(LV6_PELLETS);
    expect(free).toHaveLength(LV6_PELLETS);
    const spanF = Math.max(...focused.map(offsetAng)) - Math.min(...focused.map(offsetAng));
    const spanU = Math.max(...free.map(offsetAng)) - Math.min(...free.map(offsetAng));
    expect(spanF).toBeLessThanOrEqual(43);
    expect(spanF).toBeGreaterThanOrEqual(40);
    expect(spanU).toBe(162);
    for (const s of focused) expect(s.firedFocused).toBe(true);
  });

  it('Choke: focused pellets deal +20% within 72 px of the hull, −20% beyond 160 px; unfocused pellets are untouched', () => {
    const world = makeWorld(bit('wu_spread_buckshot_1'));
    const ctx = getOverhaulContext(world, TABLES);
    const p = world.players[0];
    const shot = world.pools.playerShots[allocPlayerShot(world)]! as V07ShotSlotView;
    shot.active = true;
    shot.weaponId = 'wpn_spread';
    shot.upgradeMask = p.upgradeMask;
    shot.shotBehavior = SHOT_BEHAVIOR.STANDARD;
    shot.genDepth = 0;
    shot.originX = fxFromInt(135);
    shot.originY = fxFromInt(330);
    shot.firedFocused = true;
    const target = spawnEnemy(world, 135, 330 - 70, { radiusPx: 10 });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000)).toBe(1_200);
    target.y = fxFromInt(330 - 120);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000)).toBe(1_000);
    target.y = fxFromInt(330 - 200);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000)).toBe(800);
    shot.firedFocused = false;
    target.y = fxFromInt(330 - 70);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000)).toBe(1_000);
  });

  it('Overpressure: choked hits within 64 px JAM a non-boss enemy for 40 ticks; unfocused hits never jam', () => {
    for (const [input, jams] of [
      [FOCUS, true],
      [FIRE, false],
    ] as const) {
      const world = makeWorld(fam(0, 2));
      const e = spawnEnemy(world, 135, 290, { radiusPx: 8 });
      const ex = e.x;
      const ey = e.y;
      let jammedAt = -1;
      for (let t = 0; t < 12 && jammedAt < 0; t++) {
        stepWorld(world, input, 0, QUIET);
        pin([e], [ex], [ey]);
        if (enemyJammedAt(e, world.tick)) jammedAt = world.tick;
      }
      expect(jammedAt >= 0, `input ${input}`).toBe(jams);
      if (jams) expect(e.jamUntilTick - jammedAt).toBeGreaterThanOrEqual(38);
    }
  });

  it('Breach Cannon: with a target ahead within 96 px the focused volley fuses into one armor-piercing slug', () => {
    const world = makeWorld(fam(0, 3));
    spawnEnemy(world, 135, 260, { radiusPx: 10 });
    const volley = firstVolley(world, FOCUS);
    expect(volley).toHaveLength(1);
    const slug = volley[0]!;
    const tier = QUIET.weapons.wpn_spread.tiers[5]!;
    expect(slug.shotClass).toBe(BREACH_SLUG_CLASS);
    expect(slug.damageSub).toBe(tier.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0));
    expect(slug.armorPenBps).toBe(BPS_ONE);
    expect(slug.bossPartPierce).toBe(1);
    expect(slug.coreArmorBypass).toBe(false);
    expect(slug.vx).toBe(0);
    // Out of breach range, unfocused, or a target behind: the normal (choked / full) fan.
    const far = makeWorld(fam(0, 3));
    spawnEnemy(far, 135, 150);
    expect(firstVolley(far, FOCUS)).toHaveLength(LV6_PELLETS);
    const free = makeWorld(fam(0, 3));
    spawnEnemy(free, 135, 260);
    expect(firstVolley(free, FIRE)).toHaveLength(LV6_PELLETS);
    const behind = makeWorld(fam(0, 3));
    spawnEnemy(behind, 135, 350);
    expect(firstVolley(behind, FOCUS)).toHaveLength(LV6_PELLETS);
  });

  it('Breach Cannon: a unit just behind the plane never hides a target ahead within breach range', () => {
    const world = makeWorld(fam(0, 3));
    spawnEnemy(world, 135, 360, { radiusPx: 10 });
    spawnEnemy(world, 135, 270, { radiusPx: 10 });
    const volley = firstVolley(world, FOCUS);
    expect(volley).toHaveLength(1);
    expect(volley[0]!.shotClass).toBe(BREACH_SLUG_CLASS);
  });

  it('Breach Cannon: the slug ignores armor; damage a broken front part cannot absorb punches into the part behind', () => {
    const world = makeWorld(fam(0, 3));
    const front = spawnEnemy(world, 135, 270, { radiusPx: 10, bossPart: true });
    const back = spawnEnemy(world, 135, 200, { radiusPx: 10, bossPart: true });
    front.armorBps = 5_000;
    // Refit v2 W5 (council C8): only overkill carries on, so the front part must be breakable for the back to be hit.
    front.hpSub = 2_000;
    const xs = [front.x, back.x];
    const ys = [front.y, back.y];
    const hp0 = front.hpSub;
    const backHp0 = back.hpSub;
    for (let t = 0; t < 30; t++) {
      stepWorld(world, FOCUS, 0, QUIET);
      pin([front, back], xs, ys);
    }
    expect(hp0 - front.hpSub).toBeGreaterThan(0);
    expect(backHp0 - back.hpSub, 'the part behind the first takes slug hits').toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* SLIPSTREAM (Flight)                                                 */
/* ------------------------------------------------------------------ */

describe('SLIPSTREAM — Kinetic Fan / Wall-Bank / Slipstream Blades', () => {
  it('Kinetic Fan: an unfocused strafe leans the fan up to 20° (57 Ang) toward the strafe; focus straightens it', () => {
    const lean = (input: number): number => {
      const world = makeWorld(bit('wu_spread_slipstream_1'), { xPx: 40 });
      for (let t = 0; t < 16; t++) {
        stepWorld(world, input | INPUT_BIT.RIGHT, 0, QUIET);
        world.players[0].x = fxFromInt(40);
      }
      for (const s of world.pools.playerShots) s.active = false;
      world.players[0].fireCooldownTicks = 0;
      stepWorld(world, input | INPUT_BIT.RIGHT, 0, QUIET);
      const centre = ownPellets(world).find((s) => s.shotClass === 1)!;
      return offsetAng(centre);
    };
    expect(lean(FIRE)).toBe(57);
    expect(lean(FOCUS)).toBe(0);
    // Strafing left leans the other way.
    const world = makeWorld(bit('wu_spread_slipstream_1'), { xPx: 230 });
    for (let t = 0; t < 16; t++) {
      stepWorld(world, FIRE | INPUT_BIT.LEFT, 0, QUIET);
      world.players[0].x = fxFromInt(230);
    }
    const newest = ownPellets(world).filter((s) => s.shotClass === 1).sort((a, b) => b.spawnedTick - a.spawnedTick)[0]!;
    expect(offsetAng(newest)).toBe(-57);
  });

  it('Kinetic Fan: climbing volleys fly 25% faster and reach 25% farther; level flight and focus do not', () => {
    const centreOf = (input: number, mask: number): V07ShotSlotView => {
      const world = makeWorld(mask);
      stepWorld(world, input, 0, QUIET);
      for (const s of world.pools.playerShots) s.active = false;
      world.players[0].fireCooldownTicks = 0;
      stepWorld(world, input, 0, QUIET);
      return ownPellets(world).find((s) => s.shotClass === 1)!;
    };
    const base = centreOf(FIRE | INPUT_BIT.UP, 0);
    const climb = centreOf(FIRE | INPUT_BIT.UP, bit('wu_spread_slipstream_1'));
    const level = centreOf(FIRE, bit('wu_spread_slipstream_1'));
    const focusClimb = centreOf(FOCUS | INPUT_BIT.UP, bit('wu_spread_slipstream_1'));
    expect(climb.vy).toBe(Math.trunc((base.vy * 12_500) / BPS_ONE));
    expect(climb.rangeFx).toBe(Math.trunc((base.rangeFx * 12_500) / BPS_ONE));
    expect(climb.maxAgeTicks * -climb.vy).toBeGreaterThan(base.maxAgeTicks * -base.vy * 1.2);
    expect(level.vy).toBe(base.vy);
    expect(focusClimb.vy).toBe(base.vy);
  });

  it('Wall-Bank: pellets bank once off a side wall and deal +30% after the bounce', () => {
    const world = makeWorld(fam(1, 2), { xPx: 250 });
    stepWorld(world, FIRE, 0, QUIET);
    const pellets = ownPellets(world);
    expect(pellets.every((s) => s.ricochetRemaining === 1)).toBe(true);
    const outer = pellets.filter((s) => s.vx > 0).sort((a, b) => b.vx - a.vx)[0]!;
    for (let t = 0; t < 30 && outer.ricochetRemaining > 0; t++) stepWorld(world, 0, 0, QUIET);
    expect(outer.active).toBe(true);
    expect(outer.ricochetRemaining).toBe(0);
    expect(outer.vx).toBeLessThan(0);
    expect(outer.x).toBeLessThan(PLAYFIELD_W_FX);
    const ctx = getOverhaulContext(world, TABLES);
    const e = spawnEnemy(world, 200, 100);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], outer, e, 1_000)).toBe(1_300);
    const fresh = makeWorld(fam(1, 1), { xPx: 250 });
    stepWorld(fresh, FIRE, 0, QUIET);
    expect(ownPellets(fresh).every((s) => s.ricochetRemaining === 0)).toBe(true);
  });

  it('Slipstream Blades: up to 6 ordnance-cutting blades; the ring is 22 px when still and widens toward 48 px at speed', () => {
    const world = makeWorld(fam(1, 3), { xPx: 60 });
    for (let t = 0; t < 90; t++) stepWorld(world, 0, 0, QUIET);
    const blades = ownShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(blades).toHaveLength(6);
    expect(blades.every((b) => b.ordnanceBreaker && b.isShrapnel)).toBe(true);
    expect(world.players[0].overhaulRegs[SPREAD_REG.BLADE_RADIUS]).toBe(5_632);
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    const r = world.players[0].overhaulRegs[SPREAD_REG.BLADE_RADIUS]!;
    expect(r).toBeGreaterThan(11_000);
    expect(r).toBeLessThanOrEqual(12_288);
    const p = world.players[0];
    const d = Math.hypot(blades[0]!.x - p.x, blades[0]!.y - p.y);
    expect(Math.abs(d - r)).toBeLessThan(600);
    // Back to still: the ring eases back to 22 px. A missile parked on it is cut within one orbit; a standard bullet
    // on the ring is never erased (D-070).
    for (let t = 0; t < 30; t++) stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[SPREAD_REG.BLADE_RADIUS]).toBe(5_632);
    const missile = spawnOrdnance(world, p.x / PX, p.y / PX - 22);
    const bullet = spawnOrdnance(world, p.x / PX, p.y / PX + 22, 'none');
    const bx = bullet.x;
    const by = bullet.y;
    for (let t = 0; t < 90 && missile.active; t++) {
      stepWorld(world, 0, 0, QUIET);
      bullet.x = bx;
      bullet.y = by;
      bullet.ageTicks = 0;
    }
    expect(missile.active).toBe(false);
    expect(bullet.active).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* FLAK (Role)                                                         */
/* ------------------------------------------------------------------ */

describe('FLAK — Flak Screen / Flak Puffs / Flak Curtain', () => {
  function flakRun(mask: number, xPx = 135, yPx = 200): { world: WorldState; missile: EnemyBulletSlot; bullet: EnemyBulletSlot; bursts: number } {
    const world = makeWorld(mask);
    const missile = spawnOrdnance(world, xPx, yPx);
    const bullet = spawnOrdnance(world, xPx + 14, yPx, 'none');
    let bursts = 0;
    for (let t = 0; t < 40 && missile.active; t++) {
      stepWorld(world, FIRE, 0, QUIET);
      for (const ev of getEvents(world.events)) if (ev.type === 'evolution_proc' && ev.kind === 'flak_burst') bursts += 1;
      missile.x = fxFromInt(xPx);
      missile.y = fxFromInt(yPx);
      bullet.x = fxFromInt(xPx + 14);
      bullet.y = fxFromInt(yPx);
      bullet.ageTicks = 0;
    }
    // Clear the pellets still in flight so later checks see only the card's own effects.
    for (const s of ownPellets(world)) s.active = false;
    return { world, missile, bullet, bursts };
  }

  it('Flak Screen: a pellet within 18 px of ordnance airbursts and cuts it; standard bullets are never erased', () => {
    const { missile, bullet, bursts } = flakRun(bit('wu_spread_flak_1'));
    expect(missile.active).toBe(false);
    expect(bullet.active).toBe(true);
    expect(bursts).toBe(1);
    // Without the card the missile (1_000_000 HP) shrugs the pellets off.
    expect(flakRun(0).missile.active).toBe(true);
  });

  it('Flak Puffs: an airburst leaves a 40-tick puff that cuts ordnance and hits aircraft, never ground units', () => {
    const { world } = flakRun(fam(2, 2));
    const regs = world.players[0].overhaulRegs;
    const puff = regs.slice(SPREAD_REG.PUFF0, SPREAD_REG.PUFF0 + SPREAD_REG.PUFF_COUNT).find((v) => v !== 0)!;
    expect(puff).toBeDefined();
    expect(puff >> 18).toBeGreaterThan(30);
    const px = ((puff & 511) + 0.5) * PX;
    const py = (((puff >> 9) & 511) + 0.5) * PX;
    const late = spawnOrdnance(world, px / PX + 6, py / PX);
    const air = spawnEnemy(world, px / PX - 4, py / PX, { radiusPx: 6 });
    const ground = spawnEnemy(world, px / PX + 4, py / PX + 2, { radiusPx: 6, layer: 'ground' });
    const xs = [air.x, ground.x];
    const ys = [air.y, ground.y];
    const airHp = air.hpSub;
    const groundHp = ground.hpSub;
    for (let t = 0; t < 12; t++) {
      stepWorld(world, 0, 0, QUIET);
      pin([air, ground], xs, ys);
    }
    expect(late.active).toBe(false);
    expect(air.hpSub).toBeLessThan(airHp);
    expect(ground.hpSub).toBe(groundHp);
    for (let t = 0; t < 40; t++) stepWorld(world, 0, 0, QUIET);
    expect(regs.slice(SPREAD_REG.PUFF0, SPREAD_REG.PUFF0 + SPREAD_REG.PUFF_COUNT).every((v) => v === 0)).toBe(true);
  });

  it('Flak Curtain: pellets reaching 220 px hang a 60-tick flak line across the fire width (cuts ordnance, hits air)', () => {
    const world = makeWorld(fam(2, 3));
    for (let t = 0; t < 40; t++) stepWorld(world, FIRE, 0, QUIET);
    const regs = world.players[0].overhaulRegs;
    const v = regs[SPREAD_REG.CURTAIN]!;
    expect(v >> 18).toBeGreaterThan(0);
    const yPx = (v >> 9) & 511;
    const x0 = v & 511;
    const x1 = regs[SPREAD_REG.CURTAIN_X1]!;
    expect(330 - yPx).toBeGreaterThanOrEqual(190);
    expect(330 - yPx).toBeLessThanOrEqual(225);
    expect(x1 - x0, 'spans the Lv 6 fan width').toBeGreaterThan(150);
    // Stop firing: the line holds, cuts ordnance and damages aircraft on it, then expires.
    const missile = spawnOrdnance(world, (x0 + x1) / 2 + 20, yPx);
    const air = spawnEnemy(world, x0 + 10, yPx, { radiusPx: 6 });
    const hp = air.hpSub;
    const ax = air.x;
    const ay = air.y;
    for (let t = 0; t < 8; t++) {
      stepWorld(world, 0, 0, QUIET);
      pin([air], [ax], [ay]);
    }
    expect(missile.active).toBe(false);
    expect(air.hpSub).toBeLessThan(hp);
    for (let t = 0; t < 60; t++) stepWorld(world, 0, 0, QUIET);
    expect(regs[SPREAD_REG.CURTAIN]).toBe(0);
  });

  it('co-op: my airbursts and puffs screen ordnance bearing down on my partner; partner registers stay untouched', () => {
    const world = makeWorld(fam(2, 2), { coop: true, partnerMask: 0 });
    // A missile parked over the partner's head inside my fan's reach.
    const missile = spawnOrdnance(world, 180, 260);
    for (let t = 0; t < 40 && missile.active; t++) {
      stepWorld(world, FIRE | INPUT_BIT.RIGHT, 0, QUIET);
      world.players[0].x = fxFromInt(150);
      missile.x = fxFromInt(180);
      missile.y = fxFromInt(260);
    }
    expect(missile.active).toBe(false);
    expect(world.players[1].overhaulRegs.every((v) => v === 0)).toBe(true);
    expect(world.players[0].overhaulRegs.slice(SPREAD_REG.PUFF0, SPREAD_REG.PUFF0 + SPREAD_REG.PUFF_COUNT).some((v) => v !== 0)).toBe(true);
  });

  it('co-op: blades orbit their own pilot only, and each Shrike chokes on its own Focus', () => {
    const world = makeWorld(fam(1, 3) | fam(0, 1), { coop: true, partnerMask: fam(0, 1) });
    for (let t = 0; t < 80; t++) stepWorld(world, FIRE, FOCUS, QUIET);
    expect(ownShots(world, 0).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT)).toHaveLength(6);
    expect(ownShots(world, 1).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT)).toHaveLength(0);
    const p1Span = (pilot: 0 | 1): number => {
      const newest = Math.max(...ownPellets(world, pilot).map((s) => s.spawnedTick));
      const v = ownPellets(world, pilot).filter((s) => s.spawnedTick === newest).map(offsetAng);
      return Math.max(...v) - Math.min(...v);
    };
    expect(p1Span(0)).toBe(162);
    expect(p1Span(1)).toBeLessThanOrEqual(43);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band & determinism                                             */
/* ------------------------------------------------------------------ */

/** Realized boss-part damage over 300 ticks of held fire at a pinned 20 px part (as in `v07Balance`). */
function bossDamage(mask: number, distPx: number, focused: boolean, dxPx = 0): number {
  const world = makeWorld(mask, { yPx: 346 });
  const p = world.players[0];
  const px = p.x;
  const py = p.y;
  const part = spawnEnemy(world, 135 + dxPx, 346 - distPx, { radiusPx: 20, bossPart: true });
  const ex = part.x;
  const ey = part.y;
  let measured = 0;
  for (let t = 0; t < 360; t++) {
    const before = part.hpSub;
    stepWorld(world, focused ? FOCUS : FIRE, 0, QUIET);
    if (t >= 60) measured += before - part.hpSub;
    pin([part], [ex], [ey]);
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = px;
    p.y = py;
  }
  return measured;
}

describe('boss band (D-032) and determinism', () => {
  const CASES: readonly [string, number][] = [
    ['Choke', fam(0, 1)],
    ['Overpressure', fam(0, 2)],
    ['Breach Cannon + Wall-Bank', fam(0, 3) | fam(1, 2)],
    ['Wall-Bank + Flak Puffs', fam(1, 2) | fam(2, 2)],
    ['Slipstream Blades + Choke', fam(1, 3) | fam(0, 2)],
    ['Flak Curtain + Overpressure', fam(2, 3) | fam(0, 2)],
  ];

  it.each(CASES)('%s realizes [0.85×, 1.60×] (D-076) of the bare Shrike in both FOCUS states (60 / 100 / 140 / 200 px, on and off axis)', (_label, mask) => {
    for (const focused of [false, true]) {
      for (const [dist, dx] of [
        [60, 0],
        [100, 25],
        [140, 0],
        [200, -40],
      ] as const) {
        const bare = bossDamage(0, dist, focused, dx);
        const ratio = bossDamage(mask, dist, focused, dx) / bare;
        const label = `mask 0b${mask.toString(2)} @${dist}px dx${dx} ${focused ? 'FOCUS' : 'free'} ratio ${ratio.toFixed(3)}`;
        expect(ratio, label).toBeGreaterThanOrEqual(0.85);
        expect(ratio, label).toBeLessThanOrEqual(1.6);
      }
    }
  }, 60_000);

  it('mask 0 models the bare fan in both FOCUS states; unfocused Focus-family masks model the bare fan too', () => {
    for (const level of [1, 3, 6] as const) {
      const tierDef = getWeaponTier(QUIET.weapons.wpn_spread, level);
      for (const [dy, dx] of [
        [60, 0],
        [140, 30],
      ] as const) {
        const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135 + dx), ty: fxFromInt(346 - dy), tr: fxFromInt(20) };
        const bare = fanVolleyExpectation(tierDef, BPS_ONE, BPS_ONE, 0, geo);
        expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, level, 0, geo, false)).toBe(bare);
        expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, level, 0, geo, true)).toBe(bare);
        expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, level, fam(0, 3) | fam(2, 2), geo, false)).toBe(bare);
      }
    }
  });

  it('two identical co-op runs with every family in play hash identically', () => {
    const run = (): number[] => {
      const world = makeWorld(fam(0, 3) | fam(1, 2), { coop: true, partnerMask: fam(2, 3) | fam(1, 1) });
      spawnEnemy(world, 120, 240);
      spawnEnemy(world, 200, 120, { layer: 'ground' });
      spawnOrdnance(world, 180, 150);
      const hashes: number[] = [];
      for (let t = 0; t < 240; t++) {
        const a = t % 50 < 25 ? FOCUS | INPUT_BIT.LEFT : FIRE | INPUT_BIT.UP | INPUT_BIT.RIGHT;
        const b = t % 40 < 20 ? FIRE | INPUT_BIT.RIGHT : FIRE | INPUT_BIT.LEFT;
        stepWorld(world, a, b, QUIET);
        if (t % 20 === 19) hashes.push(computeStateHash(world));
      }
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});
