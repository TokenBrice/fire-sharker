/**
 * Overhauls v4 W10a — FS-2 Cyan Shrike (`wpn_spread`) Overhauls (docs/archive/plans/overhauls-v3.md §4, costs removed by
 * docs/archive/plans/overhauls-v4.md §3): one test per card for the bonus (focused vs unfocused where the card cares), one per
 * removed v3 cost proving it is gone (stage and boss), the soft Flak rules (a pellet airbursts once and flies on; the
 * Curtain plants where pellets cross 192 px), the two-state boss condition (stamp and hit-time refinement), the declared
 * floor / peak of every legal end build (floor ≥ 1.00×), the realized boss band on the live sim, co-op partner effects
 * and a two-run determinism check. Live `stepWorld` on a quiet S1 unless a hook is exercised directly.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponLevel } from '@content/types';
import {
  WEAPON_UPGRADES,
  capstoneCount,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  isLegalUpgradeMask,
  nextUpgradeInFamily,
  type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import { getWeaponTier } from '@content/types';
import { BPS_ONE, PLAYFIELD_W_FX } from '@sim/constants';
import { ANGLE_UP, fxAtan2, fxFromInt } from '@sim/math/fixed';
import { pushActiveSlowFields } from '@sim/systems/actives';
import { installPilotModules } from '@sim/systems/refitOffer';
import { stepWorld } from '@sim/step';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import {
  allocEnemy,
  allocEnemyBullet,
  allocPlayerShot,
  enemyJammedAt,
  slowFieldScaleAt,
  type EnemyBulletSlot,
  type EnemySlot,
} from '@sim/state/pools';
import { getEvents } from '@sim/state/events';
import { INPUT_BIT, cloneWorldState, computeStateHash, createWorldState, resetPilotOverhaulSectorState, restoreWorldState, type WorldState } from '@sim/state/world';
import {
  BREACH_SLUG_CLASS,
  SHOT_BEHAVIOR,
  SPREAD_BEHAVIOR,
  SPREAD_REG,
  fanVolleyExpectation,
  type V07ShotSlotView,
  type V07WeaponTables,
} from '@sim/systems/weapons/index';
import { FLAK_BURST_SPENT, resetSpreadStepScratch } from '@sim/systems/weapons/spread';
import { overhaulBossFloorTargetBps, overhaulBossPeakTargetBps, overhaulBossTargetBps } from '@sim/systems/weapons/shared';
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
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });
const TABLES = QUIET as unknown as V07WeaponTables;

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
/** Ranks I..`rank` of family `f` (`0` buckshot, `1` slipstream, `2` flak). */
const fam = (f: number, rank: number): number => ((1 << rank) - 1) << (f * 3);

const FIRE = INPUT_BIT.FIRE;
/** Lv 6 Shrike volley: 3 spears + 7 chevron / crescent pairs. */
const LV6_PELLETS = 17;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
const LV6 = getWeaponTier(QUIET.weapons.wpn_spread, 6);
const LV6_VOLLEY_SUB = LV6.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0);
/** A 20 px boss part 60 px straight ahead of the plane (boss-model queries). */
const GEO_60 = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135), ty: fxFromInt(346 - 60), tr: fxFromInt(20) };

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

/** Pins enemies in place after a tick. */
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

/** A hand-placed primary pellet of pilot 0 (hook tests). */
function makePellet(world: WorldState, xPx: number, yPx: number, opts: { focused?: boolean; moving?: boolean; slug?: boolean } = {}): V07ShotSlotView {
  const p = world.players[0];
  const shot = world.pools.playerShots[allocPlayerShot(world)]! as V07ShotSlotView;
  shot.active = true;
  shot.pilot = 0;
  shot.weaponId = 'wpn_spread';
  shot.weaponLevel = 6;
  shot.upgradeMask = p.upgradeMask;
  shot.shotBehavior = SHOT_BEHAVIOR.STANDARD;
  shot.genDepth = 0;
  shot.x = shot.prevX = shot.originX = fxFromInt(xPx);
  shot.y = shot.prevY = shot.originY = fxFromInt(yPx);
  shot.firedFocused = opts.focused === true;
  shot.conditionBps = opts.moving === false ? 0 : BPS_ONE;
  shot.ricochetRemaining = 2;
  shot.angleAng = ANGLE_UP;
  shot.damageSub = 500;
  shot.maxAgeTicks = 100;
  if (opts.slug === true) shot.shotClass = BREACH_SLUG_CLASS;
  return shot;
}

/* ------------------------------------------------------------------ */
/* BUCKSHOT (Focus)                                                    */
/* ------------------------------------------------------------------ */

describe('BUCKSHOT — Choke / Overpressure / Breach Cannon', () => {
  it('Choke: focus collapses the Lv 6 fan to 10° (28 Ang) for the full 360 px; unfocused keeps the full fan', () => {
    const world = makeWorld(fam(0, 1));
    expect(WEAPON_UPGRADES.wu_spread_buckshot_1.params.convergeRefBps).toBe(7_000);
    const focused = firstVolley(world, FOCUS);
    const free = firstVolley(makeWorld(bit('wu_spread_buckshot_1')), FIRE);
    expect(focused).toHaveLength(LV6_PELLETS);
    expect(free).toHaveLength(LV6_PELLETS);
    const spanF = Math.max(...focused.map(offsetAng)) - Math.min(...focused.map(offsetAng));
    const spanU = Math.max(...free.map(offsetAng)) - Math.min(...free.map(offsetAng));
    expect(spanF).toBeLessThanOrEqual(28);
    expect(spanF).toBeGreaterThanOrEqual(24);
    expect(spanU).toBe(162);
    for (const s of focused) {
      expect(s.firedFocused).toBe(true);
      expect(s.rangeFx).toBe(92_160);
      expect(s.maxAgeTicks * Math.hypot(s.vx, s.vy)).toBeGreaterThan(350 * PX);
    }
    for (const s of free) expect(s.rangeFx).toBe(92_160);
  });

  it('Choke: focused pellets ramp from +80% point-blank to +60% at 64 px of the hull and fade out by 120 px; unfocused pellets and boss parts are untouched', () => {
    const world = makeWorld(bit('wu_spread_buckshot_1'));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const shot = makePellet(world, 135, 330, { focused: true });
    const target = spawnEnemy(world, 135, 330 - 70, { radiusPx: 10 });
    // Hull distance (px) -> damage of a 1_000 hit: never below the pre-v5 +60% step inside 64 px.
    for (const [hullPx, dmg] of [
      [20, 1_800],
      [32, 1_800],
      [60, 1_625],
      [64, 1_600],
      [80, 1_428],
      [120, 1_000],
      [140, 1_000],
    ] as const) {
      target.y = fxFromInt(330 - 10 - hullPx);
      expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000), `${hullPx}px`).toBe(dmg);
    }
    target.y = fxFromInt(330 - 70);
    shot.firedFocused = false;
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000)).toBe(1_000);
    shot.firedFocused = true;
    const part = spawnEnemy(world, 135, 330 - 40, { radiusPx: 10, bossPart: true });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, part, 1_000), 'boss parts take the declared target instead').toBe(1_000);
  });

  it('Choke stays tight at 200 px with the same full-range boss model', () => {
    const mask = fam(0, 1);
    const world = makeWorld(mask);
    const part = spawnEnemy(world, 135, 130, { bossPart: true, radiusPx: 20 });
    const geo = { ...GEO_60, cy: 330 * PX, ty: part.y };
    const volley = firstVolley(world, FOCUS);
    expect(volley.every(s => Math.abs(offsetAng(s)) <= 14 && s.rangeFx === 360 * PX)).toBe(true);
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, mask, geo, true)).toBe(LV6_VOLLEY_SUB * BPS_ONE);
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, mask, geo, true, 1, 0)).toBe(LV6_VOLLEY_SUB * BPS_ONE);
  });

  it('Both focused and free pellets reach a lone target 150 px out', () => {
    for (const [input, reaches] of [
      [FOCUS, true],
      [FIRE, true],
    ] as const) {
      const world = makeWorld(bit('wu_spread_buckshot_1'));
      const e = spawnEnemy(world, 135, 330 - 150, { radiusPx: 6 });
      const hp = e.hpSub;
      for (let t = 0; t < 40; t++) {
        stepWorld(world, input, 0, QUIET);
        pin([e], [fxFromInt(135)], [fxFromInt(180)]);
      }
      expect(e.hpSub < hp, `input ${input}`).toBe(reaches);
    }
  });

  it('Overpressure: choked hits within 96 px JAM a stage enemy for 90 ticks and shove air back; unfocused hits never jam', () => {
    for (const [input, jams] of [
      [FOCUS, true],
      [FIRE, false],
    ] as const) {
      const world = makeWorld(fam(0, 2));
      const e = spawnEnemy(world, 135, 290, { radiusPx: 8 });
      const y0 = e.y;
      let jammedAt = -1;
      for (let t = 0; t < 12; t++) {
        stepWorld(world, input, 0, QUIET);
        if (jammedAt < 0 && enemyJammedAt(e, world.tick)) jammedAt = world.tick;
        e.vx = 0;
        e.vy = 0;
      }
      expect(jammedAt >= 0, `input ${input}`).toBe(jams);
      if (jams) {
        expect(e.jamUntilTick - jammedAt).toBeGreaterThanOrEqual(88);
        // Several choked volleys shove the unit up-screen (12 px per full volley), away from the plane.
        expect(y0 - e.y, 'shoved').toBeGreaterThanOrEqual(8 * PX);
      } else {
        expect(e.y).toBe(y0);
      }
    }
  });

  it('Overpressure gives focused pellets +2 pierce, JAM and 25% armor shred at 200 px without shove', () => {
    const world = makeWorld(fam(0, 2));
    const p = world.players[0];
    const ctx = getLiveOverhaulContext(world, QUIET);
    const shots = firstVolley(world, FOCUS);
    expect(shots.every(s => s.pierceRemaining === 2)).toBe(true);
    for (const bossPart of [false, true]) {
      const e = spawnEnemy(world, 135, 130, { bossPart });
      e.armorBps = 4_000;
      SPREAD_BEHAVIOR.onShotHit(ctx, p, shots[0]!, e, shots[0]!.damageSub);
      expect(e.jamUntilTick).toBeGreaterThan(world.tick);
      expect(e.armorBps).toBe(bossPart ? 4_000 : 3_000);
      expect(e.y).toBe(130 * PX);
    }
    expect(firstVolley(makeWorld(fam(0, 2)), FIRE).every(s => s.pierceRemaining === 0)).toBe(true);
  });

  it('Overpressure: ground units and boss parts are jammed by the JAM rule but never shoved', () => {
    const world = makeWorld(fam(0, 2));
    const ground = spawnEnemy(world, 135, 290, { radiusPx: 8, layer: 'ground' });
    const gy = ground.y;
    for (let t = 0; t < 12; t++) stepWorld(world, FOCUS, 0, QUIET);
    expect(ground.y).toBe(gy);
    expect(ground.jamUntilTick).toBeGreaterThan(world.tick);
    const boss = makeWorld(fam(0, 2));
    const part = spawnEnemy(boss, 135, 290, { radiusPx: 8, bossPart: true });
    const py = part.y;
    for (let t = 0; t < 12; t++) stepWorld(boss, FOCUS, 0, QUIET);
    expect(part.y).toBe(py);
    // Boss parts take 37.5% of the 90-tick JAM (34 ticks) and are not extended while jammed.
    expect(part.jamUntilTick - part.jamImmuneUntilTick).toBe(-120);
  });

  it('Breach Cannon keeps Overpressure: a slug hit anywhere inside its 96 px trigger JAMs and shoves (balance-v5: Overpressure reaches 96 px)', () => {
    for (const [distPx, jams] of [
      [40, true],
      [85, true],
    ] as const) {
      const world = makeWorld(fam(0, 3));
      const e = spawnEnemy(world, 135, 330 - distPx, { radiusPx: 8 });
      const y0 = e.y;
      let jammedAt = -1;
      for (let t = 0; t < 12; t++) {
        stepWorld(world, FOCUS, 0, QUIET);
        if (jammedAt < 0 && enemyJammedAt(e, world.tick)) jammedAt = world.tick;
        e.vx = 0;
        e.vy = 0;
      }
      expect(ownShots(world).some((s) => s.shotClass === BREACH_SLUG_CLASS), `${distPx}px fires slugs`).toBe(true);
      expect(jammedAt >= 0, `${distPx}px jam`).toBe(jams);
      if (jams) {
        expect(e.jamUntilTick - jammedAt).toBeGreaterThanOrEqual(88);
        // Every slug carries a full volley: 12 px per hit.
        expect(y0 - e.y, 'shoved').toBeGreaterThanOrEqual(12 * PX);
      } else {
        expect(e.y).toBe(y0);
      }
    }
  });

  it('Breach Cannon: with a target ahead within 96 px the focused volley fuses into one ×3 armor-breaking slug', () => {
    const world = makeWorld(fam(0, 3));
    spawnEnemy(world, 135, 250, { radiusPx: 10 });
    const volley = firstVolley(world, FOCUS);
    expect(volley).toHaveLength(1);
    const slug = volley[0]!;
    expect(slug.shotClass).toBe(BREACH_SLUG_CLASS);
    expect(slug.damageSub).toBe(Math.trunc((LV6_VOLLEY_SUB * 30_000) / BPS_ONE));
    expect(slug.armorPenBps).toBe(BPS_ONE);
    expect(slug.bossPartPierce).toBe(2);
    expect(slug.coreArmorBypass).toBe(false);
    expect(slug.rangeFx).toBe(30_720);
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

  it('Breach banks four focused volleys across release and climb, then resets and scales the shell by hull distance', () => {
    const world = makeWorld(fam(0, 3) | fam(1, 2));
    const p = world.players[0];
    const volley = (input: number) => {
      p.fireCooldownTicks = 0;
      const tick = world.tick;
      stepWorld(world, input, 0, QUIET);
      return ownPellets(world).filter(s => s.spawnedTick === tick);
    };
    for (let i = 0; i < 2; i++) expect(volley(FOCUS)).toHaveLength(LV6_PELLETS);
    for (let i = 0; i < 3; i++) expect(volley(FIRE | INPUT_BIT.UP)).toHaveLength(LV6_PELLETS);
    expect(p.overhaulRegs[0]).toBe((2 << 8) | 1);
    expect(volley(FOCUS)).toHaveLength(LV6_PELLETS);
    const fourth = volley(FOCUS);
    expect(fourth).toHaveLength(1);
    const shell = fourth[0]!;
    expect(shell.shotClass).toBe(BREACH_SLUG_CLASS);
    expect(shell.rangeFx).toBe(360 * PX);
    expect(p.overhaulRegs[0]).toBe(0);
    expect(volley(FOCUS)).toHaveLength(LV6_PELLETS);
    const ctx = getLiveOverhaulContext(world, QUIET);
    const target = spawnEnemy(world, 135, 100);
    for (const [distance, multiple] of [[64, 4], [96, 3], [360, 2.5]] as const) {
      target.y = shell.originY - target.radiusFx - distance * PX;
      const afterFalloff = distance === 360 ? Math.trunc(shell.damageSub * 0.9) : shell.damageSub;
      expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shell, target, afterFalloff)).toBe(multiple * LV6_VOLLEY_SUB);
    }
    target.bossPartId = 'boss_s1_colossus_turret_fl';
    expect(SPREAD_BEHAVIOR.bossConditionBps!(ctx, p, shell, target)).toBe(5_000);
    shell.upgradeMask = fam(0, 3);
    target.y = shell.originY - 64 * PX;
    expect(SPREAD_BEHAVIOR.bossConditionBps!(ctx, p, shell, target)).toBe(BPS_ONE);
    expect(p.overhaulRegs[0]).toBe(1 << 8);
    resetPilotOverhaulSectorState(p);
    expect(p.overhaulRegs[0]).toBe(0);
  });

  it('charged Breach targets a hull grazed by either outer pellet and prefers the innermost eligible hull', () => {
    // At 160 px forward the Lv 6 edge (81 Ang) runs about 87 px aside. A 10 px hull at 102 px
    // needs the outer pellet radius too. At 107 px even the pellet misses.
    const aim = (...offsets: number[]) => {
      const world = makeWorld(fam(0, 3));
      world.players[0].overhaulRegs[SPREAD_REG.CLIMBING] = 3 << 8;
      for (const dx of offsets) spawnEnemy(world, 135 + dx, 170, { layer: 'ground' });
      const [shell] = firstVolley(world, FOCUS);
      expect(shell!.shotClass).toBe(BREACH_SLUG_CLASS);
      return shell!.angleAng;
    };
    for (const sign of [-1, 1]) {
      expect(aim(sign * 102)).toBe(fxAtan2(-160 * PX, sign * 102 * PX));
      expect(aim(sign * 107)).toBe(ANGLE_UP);
    }
    expect(aim(-102, 98)).toBe(fxAtan2(-160 * PX, 98 * PX));
    expect(aim(40, -102)).toBe(fxAtan2(-160 * PX, 40 * PX));
    expect(aim(102, 0)).toBe(ANGLE_UP);
  });

  it('clamps a synthetic 12-volley Breach charge to the eight states of its counter', () => {
    const card = WEAPON_UPGRADES.wu_spread_buckshot_3;
    const registry = createTestRegistry({
      sectors: QUIET.sectors,
      weaponUpgrades: {
        ...WEAPON_UPGRADES,
        wu_spread_buckshot_3: { ...card, params: { ...card.params, everyNth: 12 } },
      },
    });
    const world = makeWorld(fam(0, 3));
    for (let i = 1; i <= 8; i++) {
      world.players[0].fireCooldownTicks = 0;
      const tick = world.tick;
      stepWorld(world, FOCUS, 0, registry);
      const shots = ownPellets(world).filter(s => s.spawnedTick === tick);
      expect(shots).toHaveLength(i === 8 ? 1 : LV6_PELLETS);
      if (i === 8) expect(shots[0]!.shotClass).toBe(BREACH_SLUG_CLASS);
    }
    expect(world.players[0].overhaulRegs[SPREAD_REG.CLIMBING]).toBe(0);
  });

  it('Breach Cannon keeps the fan when only hidden or submerged targets line up', () => {
    const world = makeWorld(fam(0, 3));
    spawnEnemy(world, 135, 250, { bossPart: true }).bossPresence = 1;
    spawnEnemy(world, 135, 270, { bossPart: true }).bossPresence = 3;
    expect(firstVolley(world, FOCUS)).toHaveLength(LV6_PELLETS);
  });

  it('Breach Cannon: the slug grazes a 12 px hull at 18 px offset and keeps the choked fan just outside that lane', () => {
    function volley(rank: number, dx: number) {
      const world = makeWorld(fam(0, rank));
      // Ground keeps the hull stationary even between pellets landing in the same tick (no Overpressure shove).
      const e = spawnEnemy(world, 135 + dx, 250, { radiusPx: 12, layer: 'ground' });
      const geo = { cx: world.players[0].x, cy: world.players[0].y, tx: e.x, ty: e.y, tr: e.radiusFx };
      const model = SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(0, rank), geo, true);
      const shots = firstVolley(world, FOCUS).length;
      for (let t = 1; t < 20; t++) {
        pin([e], [geo.tx], [geo.ty]);
        stepWorld(world, INPUT_BIT.FOCUS, 0, QUIET);
      }
      return { shots, model, damage: e.maxHpSub - e.hpSub };
    }
    for (const dx of [0, -18, 18]) {
      expect(volley(3, dx), `dx ${dx}`).toEqual({ shots: 1, model: 3 * LV6_VOLLEY_SUB * BPS_ONE, damage: 3 * LV6_VOLLEY_SUB });
    }
    for (const dx of [-23, -22, -21, -20, -19, 19, 20, 21, 22, 23]) {
      const choked = volley(2, dx);
      expect(choked.shots).toBe(LV6_PELLETS);
      if (dx === 20) expect(choked.damage).toBe(4_223);
      expect(choked.damage, `dx ${dx}`).toBeGreaterThan(0);
      expect(choked.model, `dx ${dx}`).toBeGreaterThan(0);
      expect(volley(3, dx), `dx ${dx}`).toEqual(choked);
    }
  });

  it('Breach Cannon: the 96 px trigger includes the hull edge but excludes the next pixel within slug reach', () => {
    for (const distance of [108, 109]) {
      const world = makeWorld(fam(0, 3));
      const e = spawnEnemy(world, 135, 330 - distance, { radiusPx: 12 });
      const geo = { cx: world.players[0].x, cy: world.players[0].y, tx: e.x, ty: e.y, tr: e.radiusFx };
      const model = SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(0, 3), geo, true);
      expect(model).toBe((distance === 108 ? 3 : 1) * LV6_VOLLEY_SUB * BPS_ONE);
      expect(firstVolley(world, FOCUS)).toHaveLength(distance === 108 ? 1 : LV6_PELLETS);
    }
  });

  it('Breach Cannon: a nearer off-axis unit or a unit behind the plane never hides an aligned target', () => {
    const world = makeWorld(fam(0, 3));
    spawnEnemy(world, 135, 360, { radiusPx: 10 });
    spawnEnemy(world, 155, 300, { radiusPx: 10 });
    spawnEnemy(world, 135, 270, { radiusPx: 10 });
    const volley = firstVolley(world, FOCUS);
    expect(volley).toHaveLength(1);
    expect(volley[0]!.shotClass).toBe(BREACH_SLUG_CLASS);
  });

  it('Breach Cannon (v4): the unfocused fan is the plain fan, on stage targets and on bosses', () => {
    const world = makeWorld(fam(0, 3));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const shot = makePellet(world, 135, 330);
    const target = spawnEnemy(world, 135, 180, { radiusPx: 10 });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, target, 1_000), 'no −30% free-fan cost').toBe(1_000);
    const part = spawnEnemy(world, 135, 180, { radiusPx: 10, bossPart: true });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, p, shot, part, 1_000)).toBe(1_000);
    // Boss: the unfocused fan sits at the floor, which is never below the plain weapon.
    for (const mask of [fam(0, 3), fam(0, 3) | fam(1, 2)]) expect(overhaulBossFloorTargetBps(TABLES, 'wpn_spread', mask)).toBeGreaterThanOrEqual(BPS_ONE);
    // The boss model of the unfocused volley is the plain fan (no −30% left in `E` to be calibrated back out).
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(0, 3), GEO_60, false)).toBe(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, 0, GEO_60, false));
    // The unfocused live volley is the full 17-pellet fan with the plain damage.
    const free = firstVolley(makeWorld(fam(0, 3)), FIRE);
    const bare = firstVolley(makeWorld(0), FIRE);
    expect(free.map((s) => s.damageSub)).toEqual(bare.map((s) => s.damageSub));
  });

  it('Breach Cannon: the slug ignores armor; damage a broken front part cannot absorb carries into the part behind', () => {
    const world = makeWorld(fam(0, 3));
    const front = spawnEnemy(world, 135, 270, { radiusPx: 10, bossPart: true });
    const back = spawnEnemy(world, 135, 230, { radiusPx: 10, bossPart: true });
    front.armorBps = 5_000;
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
  it('Kinetic Fan: an unfocused strafe leans the outer strafe-side wing up to 35° (100 Ang); the centre and trailing wing stay', () => {
    const volley = (input: number, xPx: number, dir: number): number[] => {
      const world = makeWorld(bit('wu_spread_slipstream_1'), { xPx });
      for (let t = 0; t < 16; t++) {
        stepWorld(world, input | dir, 0, QUIET);
        world.players[0].x = fxFromInt(xPx);
      }
      for (const s of world.pools.playerShots) s.active = false;
      world.players[0].fireCooldownTicks = 0;
      stepWorld(world, input | dir, 0, QUIET);
      return ownPellets(world)
        .map(offsetAng)
        .sort((a, b) => a - b);
    };
    const plain = firstVolley(makeWorld(0), FIRE)
      .map(offsetAng)
      .sort((a, b) => a - b);
    expect(plain).toEqual([-81, -70, -58, -46, -17, -15, -12, 0, 0, 0, 12, 15, 17, 46, 58, 70, 81]);
    // Right strafe: the 4 outer right lanes lean 25 / 50 / 75 / 100 Ang; the spears, chevrons and left wing keep their lanes.
    expect(volley(FIRE, 40, INPUT_BIT.RIGHT)).toEqual([-81, -70, -58, -46, -17, -15, -12, 0, 0, 0, 12, 15, 17, 71, 108, 145, 181]);
    expect(volley(FIRE, 230, INPUT_BIT.LEFT)).toEqual([-181, -145, -108, -71, -17, -15, -12, 0, 0, 0, 12, 15, 17, 46, 58, 70, 81]);
    expect(volley(FOCUS, 40, INPUT_BIT.RIGHT), 'focus never leans (the Choke cone)').toEqual(volley(FOCUS, 40, 0));
  });

  it('Kinetic Fan: the boss model follows the volley lean stamp (the lanes that flew), so the calibration stays exact', () => {
    const shots = (() => {
      const world = makeWorld(bit('wu_spread_slipstream_1'), { xPx: 40 });
      for (let t = 0; t < 16; t++) {
        stepWorld(world, FIRE | INPUT_BIT.RIGHT, 0, QUIET);
        world.players[0].x = fxFromInt(40);
      }
      return ownPellets(world).filter((s) => s.spawnedTick === world.tick);
    })();
    expect(shots.every((s) => s.orbitAngleAng === 100)).toBe(true);
    const mask = bit('wu_spread_slipstream_1');
    // A part 100 px ahead and 100 px right (45°): past the plain fan's 28° wing, inside the leaned one.
    const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(235), ty: fxFromInt(246), tr: fxFromInt(20) };
    const straight = SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, mask, geo, false);
    const leaned = SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, mask, geo, false, 0, 100);
    expect(straight).toBe(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, 0, geo, false));
    expect(straight).toBe(0);
    expect(leaned).toBeGreaterThan(0);
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, mask, geo, true, 0, 100), 'focused volleys never lean').toBe(straight);
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, 0, geo, false, 0, 100), 'the bare fan never leans').toBe(straight);
  });

  it('Kinetic Fan: climbing volleys fly 60% faster and reach 60% farther; level flight and focus do not', () => {
    const centreOf = (input: number, mask: number): V07ShotSlotView => {
      const world = makeWorld(mask);
      // UP and FIRE start together, with no warm-up movement tick.
      stepWorld(world, input, 0, QUIET);
      return ownPellets(world).find((s) => s.shotClass === 1)!;
    };
    const base = centreOf(FIRE | INPUT_BIT.UP, 0);
    const climb = centreOf(FIRE | INPUT_BIT.UP, bit('wu_spread_slipstream_1'));
    const level = centreOf(FIRE, bit('wu_spread_slipstream_1'));
    const focusClimb = centreOf(FOCUS | INPUT_BIT.UP, bit('wu_spread_slipstream_1'));
    expect(climb.vy).toBe(Math.trunc((base.vy * 16_000) / BPS_ONE));
    expect(climb.rangeFx).toBe(Math.trunc((base.rangeFx * 16_000) / BPS_ONE));
    expect(climb.maxAgeTicks * -climb.vy).toBeGreaterThan(base.maxAgeTicks * -base.vy * 1.5);
    expect(level.vy).toBe(base.vy);
    expect(focusClimb.vy).toBe(base.vy);
  });

  it('Kinetic Fan (v4): pellets stamp the moving condition at fire time; pellets fired standing still deal full damage', () => {
    const still = firstVolley(makeWorld(bit('wu_spread_slipstream_1')), FIRE);
    const moving = firstVolley(makeWorld(bit('wu_spread_slipstream_1')), FIRE | INPUT_BIT.RIGHT);
    expect(still.every((s) => s.conditionBps === 0)).toBe(true);
    expect(moving.every((s) => s.conditionBps === BPS_ONE)).toBe(true);
    const world = makeWorld(bit('wu_spread_slipstream_1'));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const e = spawnEnemy(world, 135, 200);
    const part = spawnEnemy(world, 135, 200, { bossPart: true });
    const shot = makePellet(world, 135, 330, { moving: false });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], shot, e, 1_000), 'no −25% still cost').toBe(1_000);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], shot, part, 1_000)).toBe(1_000);
    shot.conditionBps = BPS_ONE;
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], shot, e, 1_000)).toBe(1_000);
    // Boss: standing still (condition 0) is the floor, at or above the plain weapon.
    expect(overhaulBossTargetBps(TABLES, 'wpn_spread', bit('wu_spread_slipstream_1'), 0)).toBeGreaterThanOrEqual(BPS_ONE);
  });

  it('Kinetic Fan adds pierce to spears and inner chevrons on top of Sabot Core and Overpressure', () => {
    expect(firstVolley(makeWorld(0), FIRE).every(s => s.pierceRemaining === 0)).toBe(true);
    for (const input of [FIRE, FOCUS]) {
      const world = makeWorld(fam(0, 2) | fam(1, 1));
      installPilotModules(world.players[0], ['sys_tac_sabot_core'], QUIET);
      const shots = firstVolley(world, input);
      expect(new Set(shots.map(s => s.shotClass))).toEqual(new Set([1, 2, 3]));
      for (const s of shots) expect(s.pierceRemaining).toBe(1 + (input === FOCUS ? 2 : 0) + (s.shotClass === 3 ? 0 : 1));
    }
  });

  it('Wall-Bank: pellets bank twice off the side walls and deal +50% per bounce', () => {
    const world = makeWorld(fam(1, 2), { xPx: 250 });
    stepWorld(world, FIRE | INPUT_BIT.RIGHT, 0, QUIET);
    const pellets = ownPellets(world);
    expect(pellets.every((s) => s.ricochetRemaining === 2)).toBe(true);
    const outer = pellets.filter((s) => s.vx > 0).sort((a, b) => b.vx - a.vx)[0]!;
    const pierce = outer.pierceRemaining;
    for (let t = 0; t < 30 && outer.ricochetRemaining > 1; t++) stepWorld(world, 0, 0, QUIET);
    expect(outer.active).toBe(true);
    expect(outer.ricochetRemaining).toBe(1);
    expect(outer.pierceRemaining).toBe(pierce + 1);
    expect(outer.vx).toBeLessThan(0);
    expect(outer.x).toBeLessThan(PLAYFIELD_W_FX);
    const ctx = getLiveOverhaulContext(world, QUIET);
    const e = spawnEnemy(world, 200, 100);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], outer, e, 1_000)).toBe(1_500);
    outer.x = 4 * PX;
    stepWorld(world, 0, 0, QUIET);
    expect(outer.ricochetRemaining).toBe(0);
    expect(outer.pierceRemaining).toBe(pierce + 2);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], outer, e, 1_000)).toBe(2_000);
    const part = spawnEnemy(world, 200, 100, { bossPart: true });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], outer, part, 1_000)).toBe(1_000);
    const fresh = makeWorld(fam(1, 1), { xPx: 250 });
    stepWorld(fresh, FIRE, 0, QUIET);
    expect(ownPellets(fresh).every((s) => s.ricochetRemaining === 0)).toBe(true);
  });

  it('Slipstream Blades: 6 ordnance-cutting blades; the ring is 48 px still and widens toward 96 px with a 24 px lead', () => {
    const world = makeWorld(fam(1, 3), { xPx: 60 });
    for (let t = 0; t < 90; t++) stepWorld(world, 0, 0, QUIET);
    const blades = ownShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(blades).toHaveLength(6);
    expect(blades.every((b) => b.ordnanceBreaker && b.isShrapnel)).toBe(true);
    expect(world.players[0].overhaulRegs[SPREAD_REG.BLADE_RADIUS]).toBe(12_288);
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    const r = world.players[0].overhaulRegs[SPREAD_REG.BLADE_RADIUS]!;
    expect(r).toBeGreaterThan(24_000);
    expect(r).toBeLessThanOrEqual(24_576);
    const p = world.players[0];
    expect(blades.every(b => b.radiusFx === 8 * PX)).toBe(true);
    expect(blades.reduce((sum, b) => sum + b.x - p.x, 0) / (6 * PX)).toBeCloseTo(24, 0);
    const d = Math.hypot(blades[0]!.x - p.x - 24 * PX, blades[0]!.y - p.y);
    expect(Math.abs(d - r)).toBeLessThan(800);
    for (let t = 0; t < 45; t++) stepWorld(world, 0, 0, QUIET);
    expect(p.overhaulRegs[SPREAD_REG.BLADE_RADIUS]).toBe(12_288);
    const missile = spawnOrdnance(world, p.x / PX, p.y / PX - 48);
    const bullet = spawnOrdnance(world, p.x / PX + 48, p.y / PX, 'none');
    const bx = bullet.x;
    const by = bullet.y;
    for (let t = 0; t < 90 && missile.active; t++) {
      stepWorld(world, 0, 0, QUIET);
      bullet.x = bx;
      bullet.y = by;
      bullet.ageTicks = 0;
    }
    expect(missile.active).toBe(false);
    expect(bullet.active, 'standard bullets are never erased (D-070)').toBe(true);
  });

  it('Slipstream Blades: blades hit air and ground for ×1.5 still and ×3 at full speed, never boss parts', () => {
    const bladeDamage = (speedPx: number, layer: 'air' | 'ground', bossPart = false): number => {
      const world = makeWorld(fam(1, 3), { xPx: 135, yPx: 250 });
      for (let t = 0; t < 2; t++) stepWorld(world, 0, 0, QUIET);
      const p = world.players[0];
      // One unit covering the whole ring: each of the 6 blades lands exactly once.
      const e = spawnEnemy(world, 135, 250, { radiusPx: 90, layer, bossPart });
      const hp = e.hpSub;
      p.prevX = p.x - Math.trunc((QUIET.weaponPlanes.wpn_spread.moveSpeedFx * speedPx) / 100);
      SPREAD_BEHAVIOR.stepOrbiters(getLiveOverhaulContext(world, QUIET), p);
      return hp - e.hpSub;
    };
    const still = bladeDamage(0, 'air');
    expect(still).toBe(9 * LV6_VOLLEY_SUB);
    expect(bladeDamage(100, 'air')).toBe(2 * still);
    expect(bladeDamage(100, 'ground')).toBe(2 * still);
    expect(bladeDamage(100, 'air', true)).toBe(0);
  });

  it('moving Blades fire a stage-only piercing crescent every 18 ticks, straight up on a strafe', () => {
    const world = makeWorld(fam(1, 3));
    const children = () => ownShots(world).filter(s => s.genDepth === 1);
    stepWorld(world, 0, 0, QUIET);
    expect(children()).toHaveLength(0);
    for (let t = 1; t < 18; t++) stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    expect(children()).toHaveLength(0);
    stepWorld(world, INPUT_BIT.RIGHT, 0, QUIET);
    expect(children()).toHaveLength(1);
    const shot = children()[0]!;
    expect(shot).toMatchObject({ isShrapnel: true, shotBehavior: SHOT_BEHAVIOR.STANDARD, pierceRemaining: 2,
      angleAng: ANGLE_UP, vx: 0, rangeFx: 240 * PX, damageSub: Math.trunc(LV6_VOLLEY_SUB * 0.8) });
    const part = spawnEnemy(world, shot.x / PX, 190, { bossPart: true });
    const foe = spawnEnemy(world, shot.x / PX, 135, { layer: 'ground' });
    for (let t = 0; t < 17; t++) stepWorld(world, 0, 0, QUIET);
    expect(part.hpSub).toBe(part.maxHpSub);
    expect(foe.hpSub).toBeLessThan(foe.maxHpSub);
    expect(foe.lastHitSource).toBe('splash');
    stepWorld(world, INPUT_BIT.UP | INPUT_BIT.LEFT, 0, QUIET);
    const next = children().find(s => s.spawnedTick === 36)!;
    expect(next.vx).toBeLessThan(0);
    expect(next.vy).toBeLessThan(0);
  });

  it('Slipstream Blades rearm all six blades after 12 ticks', () => {
    const world = makeWorld(fam(1, 3));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const foe = spawnEnemy(world, 135, 330, { layer: 'ground', radiusPx: 50 });
    SPREAD_BEHAVIOR.stepPilot(ctx, p);
    for (let i = 0; i < 12; i++) SPREAD_BEHAVIOR.stepOrbiters(ctx, p);
    expect(foe.maxHpSub - foe.hpSub).toBe(9 * LV6_VOLLEY_SUB);
    SPREAD_BEHAVIOR.stepOrbiters(ctx, p);
    expect(foe.maxHpSub - foe.hpSub).toBe(18 * LV6_VOLLEY_SUB);
  });

  it('Slipstream Blades (v4): the main fan keeps full damage on stage targets and bosses; blades stay stage-only', () => {
    const world = makeWorld(fam(1, 3));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const shot = makePellet(world, 135, 330);
    const e = spawnEnemy(world, 135, 200);
    const part = spawnEnemy(world, 135, 200, { bossPart: true });
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], shot, e, 1_000), 'no −35% fan cost').toBe(1_000);
    expect(SPREAD_BEHAVIOR.hitDamageSub(ctx, world.players[0], shot, part, 1_000)).toBe(1_000);
    // Boss floor (still) and peak (moving) both at or above the plain weapon.
    expect(overhaulBossFloorTargetBps(TABLES, 'wpn_spread', fam(1, 3))).toBeGreaterThanOrEqual(BPS_ONE);
    expect(overhaulBossPeakTargetBps(TABLES, 'wpn_spread', fam(1, 3))).toBeGreaterThan(overhaulBossFloorTargetBps(TABLES, 'wpn_spread', fam(1, 3)));
  });
});

/* ------------------------------------------------------------------ */
/* FLAK (Role)                                                         */
/* ------------------------------------------------------------------ */

describe('FLAK — Flak Screen / Flak Puffs / Flak Storm', () => {
  function flakRun(mask: number, xPx = 135, yPx = 200): { world: WorldState; missile: EnemyBulletSlot; bullet: EnemyBulletSlot; bursts: number } {
    const world = makeWorld(mask);
    const missile = spawnOrdnance(world, xPx, yPx);
    const bullet = spawnOrdnance(world, xPx + 30, yPx, 'none');
    let bursts = 0;
    for (let t = 0; t < 40 && missile.active; t++) {
      stepWorld(world, FIRE, 0, QUIET);
      for (const ev of getEvents(world.events)) if (ev.type === 'evolution_proc' && ev.kind === 'flak_burst') bursts += 1;
      missile.x = fxFromInt(xPx);
      missile.y = fxFromInt(yPx);
      bullet.x = fxFromInt(xPx + 30);
      bullet.y = fxFromInt(yPx);
      bullet.ageTicks = 0;
    }
    for (const s of ownPellets(world)) s.active = false;
    return { world, missile, bullet, bursts };
  }

  it('Flak Screen: a pellet within 24 px of ordnance airbursts and cuts it; standard bullets are never erased', () => {
    const { missile, bullet, bursts } = flakRun(bit('wu_spread_flak_1'));
    expect(missile.active).toBe(false);
    expect(bullet.active).toBe(true);
    expect(bursts).toBe(1);
    expect(flakRun(0).missile.active).toBe(true);
  });

  it('Flak Screen: the airburst blasts stage air within 24 px and ground for 60% of a volley', () => {
    const world = makeWorld(bit('wu_spread_flak_1'));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const missile = spawnOrdnance(world, 135, 200);
    makePellet(world, 135, 210);
    const air = spawnEnemy(world, 150, 200, { radiusPx: 4 });
    const ground = spawnEnemy(world, 120, 200, { radiusPx: 4, layer: 'ground' });
    const far = spawnEnemy(world, 135, 160, { radiusPx: 4 });
    const hp = air.hpSub;
    SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
    expect(missile.active).toBe(false);
    expect(hp - air.hpSub).toBe(Math.trunc((LV6_VOLLEY_SUB * 6_000) / BPS_ONE));
    expect(ground.hpSub).toBe(air.hpSub);
    expect(far.hpSub).toBe(hp);
  });

  it.each(['air', 'ground'] as const)('Flak Screen bursts once on a %s hull at 24 px with no ordnance', layer => {
    const world = makeWorld(fam(2, 1));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const s = makePellet(world, 135, 200);
    const part = spawnEnemy(world, 135, 200, { bossPart: true });
    const foe = spawnEnemy(world, 135, 171, { layer, radiusPx: 4 });
    SPREAD_BEHAVIOR.stepPilot(ctx, p);
    expect(s.fuseTicksRemaining).toBe(0);
    foe.y += PX;
    SPREAD_BEHAVIOR.stepPilot(ctx, p);
    SPREAD_BEHAVIOR.stepPilot(ctx, p);
    expect(s.active).toBe(true);
    expect(s.fuseTicksRemaining).toBe(FLAK_BURST_SPENT);
    // Enemy-triggered proximity bursts scale by the pellet's own damage (ordnance cuts still pay the volley-sized blast).
    expect(foe.maxHpSub - foe.hpSub).toBe(Math.trunc(s.damageSub * 0.6));
    expect(part.hpSub).toBe(part.maxHpSub);
  });

  it('Flak Screen cuts held ordnance through the holder detonation and JAM rule', () => {
    const world = makeWorld(fam(2, 1));
    const holder = spawnEnemy(world, 135, 200, { bossPart: true });
    const mine = spawnOrdnance(world, 135, 210);
    mine.ordnanceKind = 'mine';
    mine.grabDamageSub = 500;
    mine.heldByEnemyUid = holder.uid;
    holder.grabHeldBulletUid = mine.uid;
    const shot = makePellet(world, 135, 220);
    SPREAD_BEHAVIOR.stepPilot(getLiveOverhaulContext(world, QUIET), world.players[0]);
    expect(shot.fuseTicksRemaining).toBe(FLAK_BURST_SPENT);
    expect(mine.active).toBe(false);
    expect(holder.grabHeldBulletUid).toBe(-1);
    expect(holder.jamUntilTick).toBe(world.tick + 45);
    expect(holder.maxHpSub - holder.hpSub).toBe(500);
  });

  it('Flak Screen never airbursts the Breach slug: it flies on through ordnance to its target', () => {
    const world = makeWorld(fam(0, 3) | bit('wu_spread_flak_1'));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const missile = spawnOrdnance(world, 135, 290);
    const slug = makePellet(world, 135, 295, { focused: true, slug: true });
    const pellet = makePellet(world, 195, 295, { focused: true });
    const missile2 = spawnOrdnance(world, 195, 290);
    SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
    expect(slug.active).toBe(true);
    expect(missile.active).toBe(true);
    // A pellet beside it still airbursts (and flies on, marked spent).
    expect(pellet.active).toBe(true);
    expect(pellet.fuseTicksRemaining).toBe(FLAK_BURST_SPENT);
    expect(missile2.active).toBe(false);
    // Live: a slug fired at a unit with a rocket 40 px ahead of the plane deals its full damage.
    const live = (withRocket: boolean): number => {
      const w = makeWorld(fam(0, 3) | bit('wu_spread_flak_1'));
      const target = spawnEnemy(w, 135, 260, { radiusPx: 10 });
      if (withRocket) spawnOrdnance(w, 135, 290);
      const hp = target.hpSub;
      stepWorld(w, FOCUS, 0, QUIET);
      for (let t = 0; t < 10; t++) {
        stepWorld(w, 0, 0, QUIET);
        pin([target], [target.spawnX], [target.spawnY]);
      }
      return hp - target.hpSub;
    };
    expect(live(false)).toBeGreaterThan(0);
    expect(live(true)).toBe(live(false));
  });

  it('Flak Puffs: an airburst leaves a 90-tick puff that slows enemy bullets to 50% and burns air and ground', () => {
    const { world } = flakRun(fam(2, 2));
    const regs = world.players[0].overhaulRegs;
    const puff = regs.slice(SPREAD_REG.PUFF0, SPREAD_REG.PUFF0 + SPREAD_REG.PUFF_COUNT).find((v) => v !== 0)!;
    expect(puff).toBeDefined();
    expect(puff >> 18).toBeGreaterThan(80);
    const px = ((puff & 511) + 0.5) * PX;
    const py = (((puff >> 9) & 511) + 0.5) * PX;
    const air = spawnEnemy(world, px / PX - 4, py / PX, { radiusPx: 6 });
    const ground = spawnEnemy(world, px / PX + 4, py / PX + 2, { radiusPx: 6, layer: 'ground' });
    stepWorld(world, 0, 0, QUIET);
    expect(slowFieldScaleAt(world.slowFields, px, py)).toBe(5_000);
    expect(slowFieldScaleAt(world.slowFields, px + 40 * PX, py)).toBe(BPS_ONE);
    expect(air.burnTicks).toBeGreaterThan(0);
    expect(ground.burnTicks).toBeGreaterThan(0);
    for (let t = 0; t < 95; t++) stepWorld(world, 0, 0, QUIET);
    expect(regs.slice(SPREAD_REG.PUFF0, SPREAD_REG.PUFF0 + SPREAD_REG.PUFF_COUNT).every((v) => v === 0)).toBe(true);
  });

  it.each([fam(0, 3) | fam(2, 2), fam(1, 3) | fam(2, 2), fam(1, 2) | fam(2, 3)])(
    'keeps six 30 px puffs alongside the capstone for mask %i without extra registers', mask => {
      const world = makeWorld(mask);
      const ctx = getLiveOverhaulContext(world, QUIET);
      const p = world.players[0];
      const regs = p.overhaulRegs;
      const curtain = (mask & bit('wu_spread_flak_3')) !== 0;
      if (curtain) {
        regs[SPREAD_REG.CURTAIN] = (100 << 18) | (150 << 9) | 100;
        regs[SPREAD_REG.CURTAIN_X1] = 170;
      }
      if (mask & bit('wu_spread_buckshot_3')) regs[SPREAD_REG.CLIMBING] = 5 << 8;
      p.prevY = p.y + PX;
      for (let x = 30; x <= 230; x += 40) {
        spawnOrdnance(world, x, 200);
        makePellet(world, x, 200);
      }
      const air = spawnEnemy(world, 230, 230, { radiusPx: 1 });
      SPREAD_BEHAVIOR.stepPilot(ctx, p);
      expect(regs).toHaveLength(8);
      expect(world.slowFields.filter(f => f.active && f.radiusFx === 30 * PX)).toHaveLength(6);
      expect(air.burnDpsSub).toBe(Math.trunc(LV6_VOLLEY_SUB * 1.4));
      if (curtain) {
        expect(regs[SPREAD_REG.CURTAIN]! >> 18).toBe(99);
        expect(regs[SPREAD_REG.CURTAIN_X1]).toBe(170);
        expect(regs[SPREAD_REG.CLIMBING]! & 1).toBe(1);
      }
      if (mask & bit('wu_spread_buckshot_3')) expect(regs[SPREAD_REG.CLIMBING]).toBe(5 << 8);
      if (mask & bit('wu_spread_slipstream_3')) expect(regs[SPREAD_REG.BLADE_RADIUS]).toBeGreaterThan(0);
    },
  );

  it('splits slow fields equally between two Stasis bubbles, two Flak curtains and both pilots’ puffs', () => {
    const world = makeWorld(fam(2, 3), { coop: true, partnerMask: fam(2, 3) });
    const ctx = getLiveOverhaulContext(world, QUIET);
    for (const p of world.players) p.stasisActive = true;
    pushActiveSlowFields(world);
    for (const p of world.players) {
      const regs = p.overhaulRegs;
      regs[SPREAD_REG.CURTAIN] = (90 << 18) | (150 << 9) | 100;
      regs[SPREAD_REG.CURTAIN_X1] = 170;
      for (let i = 0; i < 3; i++) regs[SPREAD_REG.PUFF0 + i] = (90 << 18) | (200 << 9) | (30 + i * 40);
      SPREAD_BEHAVIOR.stepPilot(ctx, p);
    }
    for (const p of world.players) {
      const fields = world.slowFields.filter(f => f.active && f.ownerPilot === p.pilot);
      expect(fields).toHaveLength(4);
      expect(fields.filter(f => f.radiusFx === 30 * PX)).toHaveLength(2);
    }
  });

  it('co-op caps puff slows at three per pilot and overlapping puffs shred once per pulse', () => {
    const world = makeWorld(fam(2, 3), { coop: true, partnerMask: fam(2, 3) });
    const ctx = getLiveOverhaulContext(world, QUIET);
    const foe = spawnEnemy(world, 230, 200, { layer: 'ground' });
    const part = spawnEnemy(world, 230, 200, { bossPart: true });
    foe.armorBps = part.armorBps = 4_000;
    for (const p of world.players) {
      const y = p.pilot === 0 ? 200 : 100;
      p.overhaulRegs[6] = (100 << 18) | (150 << 9) | 100;
      p.overhaulRegs[7] = 170;
      for (let x = 30; x <= 230; x += 40) {
        spawnOrdnance(world, x, y);
        makePellet(world, x, y).pilot = p.pilot;
      }
      SPREAD_BEHAVIOR.stepPilot(ctx, p);
      const fields = world.slowFields.filter(f => f.active && f.ownerPilot === p.pilot);
      expect(fields).toHaveLength(4);
      expect(fields.filter(f => f.radiusFx === 30 * PX)).toHaveLength(3);
    }
    expect(foe.burnTicks).toBeGreaterThan(0);
    expect(foe.armorBps).toBe(3_000);
    expect(part.armorBps).toBe(4_000);
    world.tick = 29;
    SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
    expect(foe.armorBps).toBe(3_000);
    world.tick = 30;
    SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
    expect(foe.armorBps).toBe(2_250);
  });

  it('Flak Screen (v4): a pellet airbursts once and flies on; a second round in reach is left for the next pellet', () => {
    const world = makeWorld(bit('wu_spread_flak_1'));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const first = spawnOrdnance(world, 135, 205);
    const second = spawnOrdnance(world, 140, 210);
    const pellet = makePellet(world, 135, 210);
    expect(pellet.fuseTicksRemaining, 'a fresh pellet is unspent').toBe(0);
    SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
    expect([first.active, second.active].filter((a) => !a)).toHaveLength(1);
    expect(pellet.active).toBe(true);
    expect(pellet.fuseTicksRemaining).toBe(FLAK_BURST_SPENT);
    SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
    expect([first.active, second.active].filter((a) => !a), 'one airburst per pellet').toHaveLength(1);
    // Every freshly fired pellet starts unspent (`PLAYER_SHOT_DEFAULTS` resets the field on each claimed slot).
    expect(firstVolley(makeWorld(bit('wu_spread_flak_1')), FIRE).every((s) => s.fuseTicksRemaining === 0)).toBe(true);
  });

  it('Flak Screen (v4): ordnance no longer eats damage — a pellet that airbursts still hits the part behind the round', () => {
    const live = (withRocket: boolean): { dealt: number; bursts: number } => {
      const w = makeWorld(bit('wu_spread_flak_1') | fam(2, 2));
      const part = spawnEnemy(w, 135, 150, { radiusPx: 10, bossPart: true });
      const rocket = withRocket ? spawnOrdnance(w, 135, 290) : null;
      const hp = part.hpSub;
      let bursts = 0;
      stepWorld(w, FIRE, 0, QUIET);
      for (let t = 0; t < 40; t++) {
        stepWorld(w, 0, 0, QUIET);
        for (const ev of getEvents(w.events)) if (ev.type === 'evolution_proc' && ev.kind === 'flak_burst') bursts += 1;
        pin([part], [part.spawnX], [part.spawnY]);
      }
      if (rocket !== null) expect(rocket.active).toBe(false);
      return { dealt: hp - part.hpSub, bursts };
    };
    const clear = live(false);
    const screened = live(true);
    expect(clear.dealt).toBeGreaterThan(0);
    expect(screened.bursts).toBeGreaterThanOrEqual(1);
    expect(screened.dealt).toBe(clear.dealt);
  });

  it('Flak Puffs (v4): pellets keep their full 360 px reach (no −20% cut) with every FLAK rank', () => {
    for (const rank of [1, 2, 3]) {
      const pellets = firstVolley(makeWorld(fam(2, rank)), FIRE);
      expect(pellets.every((s) => s.rangeFx === 92_160), `rank ${rank}`).toBe(true);
      expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(2, rank), GEO_60, false)).toBe(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, 0, GEO_60, false));
    }
    const far = { ...GEO_60, ty: fxFromInt(346 - 300) };
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(2, 3), far, false), 'far parts are modelled as reached').toBe(
      SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, 0, far, false),
    );
  });

  it('Flak Storm: pellets crossing 192 px plant a 150-tick flak line across the fire width and fly on (cuts, slows to 40%, burns air)', () => {
    const world = makeWorld(fam(2, 3));
    stepWorld(world, FIRE, 0, QUIET);
    expect(ownPellets(world).every((s) => s.rangeFx === 92_160), 'full reach (v4)').toBe(true);
    for (let t = 0; t < 40; t++) stepWorld(world, FIRE, 0, QUIET);
    // The first volley's pellets planted the line and kept flying past it.
    expect(ownPellets(world).some((s) => s.originY - s.y > 250 * PX)).toBe(true);
    const regs = world.players[0].overhaulRegs;
    const v = regs[SPREAD_REG.CURTAIN]!;
    expect(v >> 18).toBeGreaterThan(0);
    const yPx = (v >> 9) & 511;
    const x0 = v & 511;
    const x1 = regs[SPREAD_REG.CURTAIN_X1]!;
    expect(330 - yPx).toBeGreaterThanOrEqual(180);
    expect(330 - yPx).toBeLessThanOrEqual(196);
    expect(x1 - x0, 'spans the Lv 6 fan width').toBeGreaterThan(120);
    for (const s of ownPellets(world)) s.active = false;
    const missile = spawnOrdnance(world, (x0 + x1) / 2 + 20, yPx);
    const air = spawnEnemy(world, x0 + 10, yPx, { radiusPx: 6 });
    stepWorld(world, 0, 0, QUIET);
    expect(missile.active).toBe(false);
    expect(slowFieldScaleAt(world.slowFields, ((x0 + x1) / 2) * PX, yPx * PX)).toBe(4_000);
    expect(air.burnTicks).toBeGreaterThan(0);
    for (let t = 0; t < 150; t++) stepWorld(world, 0, 0, QUIET);
    expect(regs[SPREAD_REG.CURTAIN]).toBe(0);
  });

  it('Flak Storm plants and refreshes without ordnance, pulsing both layers for 150 ticks', () => {
    const world = makeWorld(fam(2, 3));
    const p = world.players[0];
    const ctx = getLiveOverhaulContext(world, QUIET);
    const seed = makePellet(world, 135, 150);
    seed.vy = -8 * PX;
    seed.ageTicks = 24;
    const air = spawnEnemy(world, 120, 150);
    const ground = spawnEnemy(world, 150, 150, { layer: 'ground' });
    const boss = spawnEnemy(world, 135, 150, { bossPart: true });
    seed.fuseTicksRemaining = FLAK_BURST_SPENT;
    for (let t = 0; t < 160; t++) {
      world.tick = t;
      seed.active = t === 0 || t === 10;
      if (t === 10) seed.x = 170 * PX;
      SPREAD_BEHAVIOR.stepPilot(ctx, p);
      if (t === 10) expect(p.overhaulRegs[6]! & 511).toBe(135);
      expect(p.overhaulRegs[6]! >> 18).toBe(149 - (t < 10 ? t : t - 10));
      for (const e of [air, ground]) {
        expect(e.lastHitSource).toBe('splash');
        expect(e.maxHpSub - e.hpSub).toBe((1 + Math.floor(t / 30)) * Math.trunc(LV6_VOLLEY_SUB * 0.6));
      }
      expect(boss.hpSub).toBe(boss.maxHpSub);
    }
    expect(p.overhaulRegs[6]).toBe(0);
  });

  it('a downed Shrike loses its planted Flak (curtain and puffs) like its orbiters and anchors', () => {
    const build = (): WorldState => {
      const world = makeWorld(fam(2, 3));
      for (let t = 0; t < 41; t++) stepWorld(world, FIRE, 0, QUIET);
      expect(world.players[0].overhaulRegs[SPREAD_REG.CURTAIN]).not.toBe(0);
      return world;
    };
    const alive = build();
    stepWorld(alive, 0, 0, QUIET);
    expect(alive.players[0].overhaulRegs[SPREAD_REG.CURTAIN]).not.toBe(0);
    expect(alive.slowFields.some((f) => f.active && f.ownerPilot === 0)).toBe(true);
    const downed = build();
    downed.players[0].status = 'DownedBeacon';
    stepWorld(downed, 0, 0, QUIET);
    const regs = downed.players[0].overhaulRegs;
    expect(regs[SPREAD_REG.CURTAIN]).toBe(0);
    expect(regs.slice(SPREAD_REG.PUFF0, SPREAD_REG.PUFF0 + SPREAD_REG.PUFF_COUNT).every((v) => v === 0)).toBe(true);
    expect(downed.slowFields.some((f) => f.active && f.ownerPilot === 0)).toBe(false);
  });

  /** A partner (pilot 1) standard shot at (`xPx`, `yPx`) that moved up 6 px this tick. */
  const partnerShot = (world: WorldState, xPx: number, yPx: number): V07ShotSlotView => {
    const shot = world.pools.playerShots[allocPlayerShot(world)]! as V07ShotSlotView;
    shot.active = true;
    shot.pilot = 1;
    shot.weaponId = 'wpn_spread';
    shot.weaponLevel = 6;
    shot.shotBehavior = SHOT_BEHAVIOR.STANDARD;
    shot.damageSub = 1_000;
    shot.radiusFx = fxFromInt(2);
    shot.maxAgeTicks = 100;
    shot.rangeFx = fxFromInt(400);
    shot.x = shot.prevX = shot.originX = fxFromInt(xPx);
    shot.originY = fxFromInt(yPx + 6);
    shot.prevY = fxFromInt(yPx + 6);
    shot.y = fxFromInt(yPx);
    return shot;
  };
  const plantCurtain = (world: WorldState): void => {
    const regs = world.players[0].overhaulRegs;
    regs[SPREAD_REG.CURTAIN] = (100 << 18) | (150 << 9) | 100;
    regs[SPREAD_REG.CURTAIN_X1] = 170;
  };

  it('Flak Storm cuts, slows and burns at the planted row through its last tick', () => {
    const world = makeWorld(fam(2, 3));
    const regs = world.players[0].overhaulRegs;
    regs[SPREAD_REG.CURTAIN] = (1 << 18) | (150 << 9) | 100;
    regs[SPREAD_REG.CURTAIN_X1] = 170;
    const missile = spawnOrdnance(world, 135, 150);
    const top = spawnOrdnance(world, 135, 1);
    const air = spawnEnemy(world, 140, 150);
    stepWorld(world, 0, 0, QUIET);
    expect(regs[SPREAD_REG.CURTAIN]).toBe(0);
    expect(missile.active).toBe(false);
    expect(top.active).toBe(true);
    expect(slowFieldScaleAt(world.slowFields, 135 * PX, 150 * PX)).toBe(4_000);
    expect(air.burnTicks).toBeGreaterThan(0);
  });

  it('Flak Storm: a partner shot crossing the line is marked once (never its damage); the mark pays +30% on stage foes only', () => {
    const world = makeWorld(fam(2, 3), { coop: true });
    const ctx = getLiveOverhaulContext(world, QUIET);
    plantCurtain(world);
    const stage = spawnEnemy(world, 130, 100);
    const part = spawnEnemy(world, 130, 100, { bossPart: true });
    const shot = partnerShot(world, 130, 147);
    const owner = world.players[0];
    expect(SPREAD_BEHAVIOR.partnerHitDamageSub!(ctx, owner, shot, stage, 1_000), 'not crossed yet').toBe(1_000);
    SPREAD_BEHAVIOR.stepPilot(ctx, owner);
    expect(shot.damageSub, 'the crossing never touches the shot damage').toBe(1_000);
    expect(SPREAD_BEHAVIOR.partnerHitDamageSub!(ctx, owner, shot, stage, 1_000)).toBe(1_300);
    expect(SPREAD_BEHAVIOR.partnerHitDamageSub!(ctx, owner, shot, part, 1_000), 'boss parts: never').toBe(1_000);
    // A looping (homing) shot that dives back under the line and crosses it upward again still holds one bonus.
    for (let loop = 0; loop < 3; loop++) {
      shot.prevY = shot.y;
      shot.y = fxFromInt(156);
      SPREAD_BEHAVIOR.stepPilot(ctx, owner);
      shot.prevY = shot.y;
      shot.y = fxFromInt(146);
      SPREAD_BEHAVIOR.stepPilot(ctx, owner);
      expect(SPREAD_BEHAVIOR.partnerHitDamageSub!(ctx, owner, shot, stage, 1_000), `loop ${loop}`).toBe(1_300);
    }
    // The Shrike's own pellets never take its partner bonus.
    const own = makePellet(world, 130, 147);
    own.prevY = fxFromInt(153);
    SPREAD_BEHAVIOR.stepPilot(ctx, owner);
    expect(own.orbitCenterPilot).not.toBe(-2);
  });

  it('Flak Storm (W10d council): a shot marked before a boss spawns hits a boss turret for its plain damage', () => {
    const hit = (bossActive: boolean): number => {
      const world = makeWorld(fam(2, 3), { coop: true });
      const ctx = getLiveOverhaulContext(world, QUIET);
      plantCurtain(world);
      const shot = partnerShot(world, 130, 147);
      // The shot crosses the line with no boss on screen…
      SPREAD_BEHAVIOR.stepPilot(ctx, world.players[0]);
      // …then a boss spawns and its turret (or a stage ground unit, clear of the row) sits on its path.
      world.boss.active = bossActive;
      const target = spawnEnemy(world, 130, 110, { bossPart: bossActive, layer: 'ground' });
      shot.vx = 0;
      shot.vy = -37 * PX;
      shot.prevY = shot.y;
      stepWorld(world, 0, 0, QUIET);
      return 2_000_000_000 - target.hpSub;
    };
    const stage = hit(false);
    expect(stage, 'the partner shot landed').toBeGreaterThan(0);
    const turret = hit(true);
    expect(turret * 13_000, 'stage foes take +30%').toBe(stage * 10_000);
  });

  it('Flak Storm (W10d council): only an Alive Shrike marks or pays the bonus (PendingDeathbomb grants nothing)', () => {
    for (const status of ['PendingDeathbomb', 'Alive'] as const) {
      const world = makeWorld(fam(2, 3), { coop: true });
      const ctx = getLiveOverhaulContext(world, QUIET);
      plantCurtain(world);
      const owner = world.players[0];
      const stage = spawnEnemy(world, 130, 100);
      owner.status = status;
      const shot = partnerShot(world, 130, 147);
      SPREAD_BEHAVIOR.stepPilot(ctx, owner);
      expect(SPREAD_BEHAVIOR.partnerHitDamageSub!(ctx, owner, shot, stage, 1_000), status).toBe(status === 'Alive' ? 1_300 : 1_000);
      // A shot marked while the Shrike was Alive pays nothing once it is pending a deathbomb.
      owner.status = 'PendingDeathbomb';
      expect(SPREAD_BEHAVIOR.partnerHitDamageSub!(ctx, owner, shot, stage, 1_000)).toBe(1_000);
    }
  });

  it('co-op: my airbursts and puffs screen ordnance bearing down on my partner; partner registers stay untouched', () => {
    const world = makeWorld(fam(2, 2), { coop: true, partnerMask: 0 });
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
    spawnEnemy(world, 200, 245, { layer: 'ground' });
    for (let t = 0; t < 80; t++) stepWorld(world, FIRE, FOCUS, QUIET);
    expect(ownShots(world, 0).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT)).toHaveLength(6);
    expect(ownShots(world, 1).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT)).toHaveLength(0);
    const span = (pilot: 0 | 1): number => {
      const newest = Math.max(...ownPellets(world, pilot).map((s) => s.spawnedTick));
      const v = ownPellets(world, pilot).filter((s) => s.spawnedTick === newest).map(offsetAng);
      return Math.max(...v) - Math.min(...v);
    };
    expect(span(0)).toBe(162);
    expect(span(1)).toBeLessThanOrEqual(28);
  });
});

/* ------------------------------------------------------------------ */
/* Boss condition, declared builds, realized band & determinism        */
/* ------------------------------------------------------------------ */

describe('boss condition (D-076): fire-time stamp + hit-time refinement', () => {
  it('BUCKSHOT + SLIPSTREAM weigh their conditions by declared swing (1_000 point-blank focus, 300 moving)', () => {
    const world = makeWorld(fam(0, 1) | fam(1, 3));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const near = spawnEnemy(world, 135, 280, { radiusPx: 10, bossPart: true });
    const far = spawnEnemy(world, 135, 200, { radiusPx: 10, bossPart: true });
    const cond = (focused: boolean, moving: boolean, e: EnemySlot): number =>
      SPREAD_BEHAVIOR.bossConditionBps!(ctx, p, makePellet(world, 135, 330, { focused, moving }), e);
    expect(cond(true, true, near)).toBe(10_000);
    expect(cond(true, false, near)).toBe(7_692);
    expect(cond(false, true, near)).toBe(2_307);
    expect(cond(true, true, far)).toBe(2_307);
    expect(cond(false, false, far)).toBe(0);
  });

  it('the Breach slug counts as point-blank out to its 96 px trigger; FLAK has a flat target at every distance', () => {
    const world = makeWorld(fam(0, 3));
    const ctx = getLiveOverhaulContext(world, QUIET);
    const p = world.players[0];
    const part = spawnEnemy(world, 135, 330 - 100, { radiusPx: 10, bossPart: true });
    expect(SPREAD_BEHAVIOR.bossConditionBps!(ctx, p, makePellet(world, 135, 330, { focused: true, slug: true }), part)).toBe(10_000);
    // A plain focused pellet 90 px off the hull sits on the balance-v5 Choke ramp tail: (120 - 90) / (120 - 64).
    expect(SPREAD_BEHAVIOR.bossConditionBps!(ctx, p, makePellet(world, 135, 330, { focused: true }), part)).toBe(5_357);
    part.y = fxFromInt(330 - 130);
    expect(SPREAD_BEHAVIOR.bossConditionBps!(ctx, p, makePellet(world, 135, 330, { focused: true }), part)).toBe(0);
    const flak = makeWorld(fam(2, 3));
    const fctx = getLiveOverhaulContext(flak, QUIET);
    const near = spawnEnemy(flak, 135, 330 - 130, { radiusPx: 10, bossPart: true });
    const far = spawnEnemy(flak, 135, 330 - 150, { radiusPx: 10, bossPart: true });
    expect(SPREAD_BEHAVIOR.bossConditionBps!(fctx, flak.players[0], makePellet(flak, 135, 330), near)).toBe(10_000);
    expect(SPREAD_BEHAVIOR.bossConditionBps!(fctx, flak.players[0], makePellet(flak, 135, 330), far)).toBe(10_000);
    // Blades (non-primaries) never reach boss parts; they report the peak.
    const blade = makePellet(flak, 135, 330);
    blade.shotBehavior = SHOT_BEHAVIOR.ORBIT;
    expect(SPREAD_BEHAVIOR.bossConditionBps!(fctx, flak.players[0], blade, far)).toBe(10_000);
  });
});

function legalEndBuilds(): number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let f = 0; f < 3; f++) {
      const card = nextUpgradeInFamily('wpn_spread', f, mask);
      if (card === null || (card.isCapstone && capstoneCount(mask) >= 1)) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, 5);
  return [...out];
}

describe('declared boss floor → peak of every legal end build', () => {
  it('12 end builds: floor 1.25×–1.30×, peak ≤ 1.59× (the weapon ceiling), never clipped', () => {
    const builds = legalEndBuilds();
    expect(builds).toHaveLength(12);
    for (const mask of builds) {
      const floor = BPS_ONE + declaredBossFloorDeltaBps('wpn_spread', mask);
      const peak = BPS_ONE + declaredBossPeakDeltaBps('wpn_spread', mask);
      expect([12_500, 13_000]).toContain(floor);
      expect(peak, `0b${mask.toString(2)} peak`).toBeLessThanOrEqual(15_900);
      expect(floor).toBeLessThanOrEqual(peak);
      expect(overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_spread', mask)).toBe(peak);
      expect(overhaulBossFloorTargetBps(CONTENT_REGISTRY, 'wpn_spread', mask)).toBe(floor);
    }
  });

  it('each card adds at least 500 bps and rank I peaks at 1.15×', () => {
    for (const card of Object.values(WEAPON_UPGRADES).filter((c) => c.weaponId === 'wpn_spread')) {
      expect(card.bossFloorDeltaBps, card.id).toBeGreaterThanOrEqual(500);
      if (card.rank === 1) expect(card.bossPeakDeltaBps).toBeLessThanOrEqual(1_500);
      expect(card.summary.length).toBeLessThanOrEqual(110);
      expect(card.bossPeakDeltaBps, card.id).toBeGreaterThanOrEqual(card.bossFloorDeltaBps);
    }
  });

  it('Capstone targets: Breach and two picks 1.25× → 1.59×, Blades 1.20× → 1.23×, Storm 1.20×', () => {
    const target = (mask: number): [number, number] => [
      overhaulBossFloorTargetBps(CONTENT_REGISTRY, 'wpn_spread', mask),
      overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_spread', mask),
    ];
    expect(target(fam(0, 3) | fam(1, 2))).toEqual([12_500, 15_900]);
    expect(target(fam(0, 3) | fam(1, 1) | fam(2, 1))).toEqual([12_500, 15_900]);
    expect(target(fam(1, 3))).toEqual([12_000, 12_300]);
    expect(target(fam(2, 3))).toEqual([12_000, 12_000]);
  });
});

/**
 * Realized boss-part damage over 300 ticks of held fire at a pinned 20 px part (as in `v07Balance`). `add` pins a
 * stage air unit (`dxPx`, `distPx` ahead of the plane) that stays alive the whole run; only the part is measured.
 */
function bossDamage(mask: number, distPx: number, focused: boolean, dxPx = 0, add?: { dxPx: number; distPx: number }, extraInput = 0): number {
  const world = makeWorld(mask, { yPx: 346 });
  const p = world.players[0];
  const px = p.x;
  const py = p.y;
  const part = spawnEnemy(world, 135 + dxPx, 346 - distPx, { radiusPx: 20, bossPart: true });
  const stage = add === undefined ? null : spawnEnemy(world, 135 + add.dxPx, 346 - add.distPx, { radiusPx: 10 });
  const ex = part.x;
  const ey = part.y;
  let measured = 0;
  for (let t = 0; t < 360; t++) {
    const before = part.hpSub;
    stepWorld(world, (focused ? FOCUS : FIRE) | extraInput, 0, QUIET);
    if (t >= 60) measured += before - part.hpSub;
    pin([part], [ex], [ey]);
    part.active = true;
    part.hpSub = 2_000_000_000;
    if (stage !== null) {
      pin([stage], [stage.spawnX], [stage.spawnY]);
      stage.active = true;
      stage.hpSub = 2_000_000_000;
      stage.jamUntilTick = 0;
    }
    p.x = px;
    p.y = py;
  }
  return measured;
}

/**
 * Realized boss-part damage of an unfocused pilot in motion (council W10d): `weave` flies ±80 px across a 20 px part
 * `distPx` straight ahead, 1 s each way (real input at the plane's 165 px/s); `strafe` holds one strafe while pinned
 * on the part's axis. 60 warm-up ticks, then 360 measured ticks (three weave periods).
 */
function bossDamageInMotion(mask: number, distPx: number, motion: 'weave' | 'strafe'): number {
  if (motion === 'strafe') return bossDamage(mask, distPx, false, 0, undefined, INPUT_BIT.RIGHT);
  const world = makeWorld(mask, { yPx: 346 });
  const p = world.players[0];
  const py = p.y;
  const part = spawnEnemy(world, 135, 346 - distPx, { radiusPx: 20, bossPart: true });
  const ex = part.x;
  const ey = part.y;
  let measured = 0;
  for (let t = 0; t < 420; t++) {
    // On the axis heading right: 30 ticks out to +80 px, then 60 ticks each way.
    const dir = (t + 30) % 120 < 60 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT;
    const before = part.hpSub;
    stepWorld(world, FIRE | dir, 0, QUIET);
    if (t >= 60) measured += before - part.hpSub;
    pin([part], [ex], [ey]);
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.y = py;
  }
  return measured;
}

/** Every legal mask owning Kinetic Fan (SLIPSTREAM I). */
const KINETIC_MASKS: readonly number[] = Array.from({ length: 512 }, (_, m) => m).filter(
  (m) => isLegalUpgradeMask(m) && (m & bit('wu_spread_slipstream_1')) !== 0,
);

describe('Kinetic Fan in motion (W10d council): the lean never drops a strafing pilot under the plain Shrike', () => {
  it.each([60, 140])('weave ±80 px and a held strafe at %i px: every Kinetic Fan mask realizes [1.00×, 1.60×] of the bare Shrike', (dist) => {
    const outside: string[] = [];
    for (const motion of ['weave', 'strafe'] as const) {
      const bare = bossDamageInMotion(0, dist, motion);
      for (const mask of KINETIC_MASKS) {
        const ratio = bossDamageInMotion(mask, dist, motion) / bare;
        if (ratio < 1 || ratio > 1.6) outside.push(`mask 0b${mask.toString(2)} ${motion} @${dist}px ${ratio.toFixed(3)}×`);
      }
    }
    expect(outside).toEqual([]);
  }, 240_000);
});

describe('realized boss band (D-076) and determinism', () => {
  const CASES: readonly [string, number][] = [
    ['Breach Cannon + Wall-Bank', fam(0, 3) | fam(1, 2)],
    ['Blades + Overpressure', fam(1, 3) | fam(0, 2)],
    ['Flak Storm + Overpressure', fam(2, 3) | fam(0, 2)],
    ['Wall-Bank + Flak Puffs + Choke', fam(1, 2) | fam(2, 2) | fam(0, 1)],
  ];

  it.each(CASES)('%s meets the D-076 bounds in both FOCUS states (60 / 100 / 140 / 180 px, on and off axis)', (_label, mask) => {
    for (const focused of [false, true]) {
      const closeBare = bossDamage(0, 60, focused);
      for (const [dist, dx] of [
        [60, 0],
        [100, 25],
        [100, 27], // Just outside the 6 px slug + 20 px part corridor, still inside the choked fan.
        [140, 0],
        [180, -30],
      ] as const) {
        const bare = bossDamage(0, dist, focused, dx);
        const dmg = bossDamage(mask, dist, focused, dx);
        const ratio = dmg / bare;
        const label = `mask 0b${mask.toString(2)} @${dist}px dx${dx} ${focused ? 'FOCUS' : 'free'} ratio ${ratio.toFixed(3)}`;
        expect(ratio, label).toBeGreaterThanOrEqual(1);
        expect(focused ? dmg / closeBare : ratio, label).toBeLessThanOrEqual(1.6);
      }
    }
  }, 90_000);

  it('Breach + Wall-Bank at 60 px, held still: focused point-blank realizes 1.59×, unfocused the 1.25× floor', () => {
    const mask = fam(0, 3) | fam(1, 2);
    const focused = bossDamage(mask, 60, true) / bossDamage(0, 60, true);
    const free = bossDamage(mask, 60, false) / bossDamage(0, 60, false);
    expect(focused).toBeCloseTo(1.59, 2);
    expect(free).toBeCloseTo(1.25, 2);
    expect(free, 'the free fan is never under the plain weapon (no −30% cost)').toBeGreaterThanOrEqual(1);
  }, 30_000);

  it('mask 0 models the bare fan in both FOCUS states; unfocused BUCKSHOT masks model the bare fan too', () => {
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
        expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, tierDef, level, fam(0, 3), geo, false)).toBe(bare);
      }
    }
  });

  it('the Breach slug model is ×3 the tier volley on the centre lane inside 96 px; the choked fan beyond it', () => {
    const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135), ty: fxFromInt(346 - 60), tr: fxFromInt(20) };
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(0, 3), geo, true)).toBe(Math.trunc((LV6_VOLLEY_SUB * 30_000) / BPS_ONE) * BPS_ONE);
    geo.ty = fxFromInt(346 - 140);
    expect(SPREAD_BEHAVIOR.bossVolleyExpectation(TABLES, LV6, 6, fam(0, 3), geo, true)).toBe(LV6_VOLLEY_SUB * BPS_ONE);
  });

  it('Breach stays inside the boss band beyond the trigger with an aligned add (slug) or off-axis add (fan)', () => {
    // The part alone would draw a choked fan. Only an aligned add can trigger a piercing slug here.
    for (const mask of [fam(0, 3), fam(0, 3) | fam(1, 1), fam(0, 3) | fam(1, 2)]) {
      for (const [addDist, addDx, partDist] of [
        [50, 0, 120],
        [50, 30, 120],
        [60, -30, 130],
        [70, 30, 140],
        [55, -25, 125],
      ] as const) {
        const add = { dxPx: addDx, distPx: addDist };
        // Held still (the floor side) and strafing (SLIPSTREAM moving: the peak side; the plane is re-pinned each tick).
        for (const extra of [0, INPUT_BIT.RIGHT]) {
          // The aligned add intercepts the bare pellets, so measure the unobstructed baseline for the piercing slug.
          const bare = bossDamage(0, partDist, true, 0, addDx === 0 ? undefined : add, extra);
          const dmg = bossDamage(mask, partDist, true, 0, add, extra);
          const ratio = dmg / bare;
          const label = `mask 0b${mask.toString(2)} add @${addDist}px dx${addDx}, part @${partDist}px ${extra === 0 ? 'still' : 'moving'} ratio ${ratio.toFixed(3)}`;
          expect(dmg, label).toBeGreaterThan(0);
          expect(ratio, label).toBeGreaterThanOrEqual(1);
          expect(dmg / bossDamage(0, 60, true, 0, undefined, extra), label).toBeLessThanOrEqual(1.6);
        }
      }
    }
  }, 90_000);

  it('Flak Screen enemy-proximity burst scales per pellet (no 17x full-volley blowup)', () => {
    const measureStage = (mask: number, cluster: boolean): number => {
      const world = makeWorld(mask);
      const targets = cluster
        ? [spawnEnemy(world, 135, 180), spawnEnemy(world, 120, 180), spawnEnemy(world, 150, 180)]
        : [spawnEnemy(world, 135, 180)];
      for (const e of targets) e.hpSub = e.maxHpSub = 2_000_000;
      for (let t = 0; t < 180; t++) stepWorld(world, FIRE, 0, QUIET);
      return targets.reduce((sum, e) => sum + (e.maxHpSub - e.hpSub), 0);
    };
    const bare1 = measureStage(0, false);
    const flak1 = measureStage(bit('wu_spread_flak_1'), false);
    expect(flak1 / bare1).toBeGreaterThan(1.0);
    expect(flak1 / bare1).toBeLessThanOrEqual(3.0);
    const bare3 = measureStage(0, true);
    const flak3 = measureStage(bit('wu_spread_flak_1'), true);
    expect(flak3 / bare3).toBeGreaterThan(1.0);
    expect(flak3 / bare3).toBeLessThanOrEqual(4.5);
  });

  it('non-fighting co-op pilot Flak stops planting puffs, slow fields or burns after deathbomb closes', () => {
    const world = makeWorld(fam(2, 2), { coop: true, partnerMask: 0 });
    const p1 = world.players[0];
    stepWorld(world, FIRE, 0, QUIET);
    p1.status = 'SittingOut';
    const foe = spawnEnemy(world, 135, 180);
    foe.hpSub = foe.maxHpSub = 500_000;
    for (let t = 0; t < 40; t++) {
      stepWorld(world, 0, 0, QUIET);
      expect(world.slowFields.filter((f) => f.active).length, `tick ${t}`).toBe(0);
    }
    expect(foe.burnTicks).toBe(0);
  });

  it('Overpressure shreds armor at most once per tick per target when multiple focused pellets land together', () => {
    const world = makeWorld(fam(0, 2));
    const p = world.players[0];
    const shots = firstVolley(world, FIRE | FOCUS);
    expect(shots.length).toBeGreaterThanOrEqual(3);
    const e = spawnEnemy(world, 135, 130);
    e.armorBps = 4_000;
    const ctx = getLiveOverhaulContext(world, QUIET);
    SPREAD_BEHAVIOR.onShotHit(ctx, p, shots[0]!, e, shots[0]!.damageSub);
    SPREAD_BEHAVIOR.onShotHit(ctx, p, shots[1]!, e, shots[1]!.damageSub);
    SPREAD_BEHAVIOR.onShotHit(ctx, p, shots[2]!, e, shots[2]!.damageSub);
    expect(e.armorBps).toBe(3_000);
    world.tick += 1;
    SPREAD_BEHAVIOR.onShotHit(ctx, p, shots[1]!, e, shots[1]!.damageSub);
    expect(e.armorBps).toBe(2_250);
  });

  it('O01-3/O04-4/N14-1: resetSpreadStepScratch preserves in-place restoreWorldState replay determinism on Overpressure shred ticks', () => {
    // 1. Direct scratch reset check on the same (world, tick).
    const direct = makeWorld(fam(0, 2));
    const dp = direct.players[0];
    const dShots = firstVolley(direct, FOCUS);
    const de = spawnEnemy(direct, 135, 130);
    de.armorBps = 4_000;
    const dCtx = getLiveOverhaulContext(direct, QUIET);
    SPREAD_BEHAVIOR.onShotHit(dCtx, dp, dShots[0]!, de, dShots[0]!.damageSub);
    expect(de.armorBps).toBe(3_000);
    // Same tick dedupes second pellet:
    SPREAD_BEHAVIOR.onShotHit(dCtx, dp, dShots[1]!, de, dShots[1]!.damageSub);
    expect(de.armorBps).toBe(3_000);
    // Resetting scratch (as stepWorld does) allows same (world, tick) replay to shred identically:
    de.armorBps = 4_000;
    resetSpreadStepScratch();
    SPREAD_BEHAVIOR.onShotHit(dCtx, dp, dShots[0]!, de, dShots[0]!.damageSub);
    expect(de.armorBps).toBe(3_000);

    // 2. Live in-place restoreWorldState replay over the exact Overpressure shred tick.
    const world = makeWorld(fam(0, 2));
    const foe = spawnEnemy(world, 135, 290, { radiusPx: 10 });
    foe.armorBps = 4_000;
    // Advance until right before the first pellet lands and shreds armor.
    let snap = cloneWorldState(world);
    for (let t = 0; t < 20; t++) {
      snap = cloneWorldState(world);
      stepWorld(world, FOCUS, 0, QUIET);
      if (foe.armorBps < 4_000) break;
    }
    expect(foe.armorBps, 'Overpressure shredded armor on the captured tick').toBe(3_000);
    const firstArmor = foe.armorBps;
    const firstHash = computeStateHash(world);

    restoreWorldState(world, snap);
    resetSpreadStepScratch();
    stepWorld(world, FOCUS, 0, QUIET);
    expect(foe.armorBps).toBe(firstArmor);
    expect(computeStateHash(world)).toBe(firstHash);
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
