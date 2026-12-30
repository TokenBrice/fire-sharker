/**
 * Overhauls v4 — HG-9 Iron Bastion (`wpn_flame`) Overhauls (docs/archive/plans/playtest-v2-bastion-chakram-stasis.md §1),
 * driven through the real `stepWorld` on a quiet Core S1 (no stage events):
 *
 *   FLAK WALL (0 FOCUS)  I Airburst Wall (focused: +35% wider cone `13_500`, +1 pierce, 35% stage armor strip, 0 range
 *                        stretch) · II Concussion Shells (instant +35% stage damage focused, 24 px air shove safe
 *                        against welded mounts & mini-bosses, 36 t JAM respecting D-071, instant focused boss peak) ·
 *                        III Bunker Buster (+75% stage dmg, fracture kills detonate 38 px shrapnel chains clipped to
 *                        `wallY` cap 6/t, 48 t 30 px 50%-slow Flak Smoke clouds honoring D-022 & 2P slow budget).
 *   BARRAGE   (1 FLIGHT) I Recoil Strafe (+15% fire rate moving in any direction, ±18° unfocused strafe lean into
 *                        `steerBps`, 180 t 28 px craters) · II Drop Mines (auto-deploys 24 px pulsing Flak Mine every
 *                        60 t while moving & firing, cap 4, ×2 pulse, ground JAM) · III Rolling Barrage (50%-slow
 *                        Flak Curtain links, burn & pulse clipped to `wallY`, mine/link boss condition).
 *   BASTION   (2 ROLE)   I Flak Screen · II Counter-Battery · III Aegis Flak Ring (preserved untouched).
 *   Boss calibration: all 12 legal end builds inside `[1.00×, 1.60×]` in both focus states, stationary AND moving/strafing,
 *   floor AND peak, D-022 wall clip, two-run determinism.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId, type WeaponLevel } from '@content/types';
import {
  UPGRADE_MASK_ALL,
  WEAPON_UPGRADES,
  capstoneCount,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  isLegalUpgradeMask,
  nextUpgradeInFamily,
} from '@content/weaponUpgrades';
import { BPS_ONE, FX_SCALE } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents } from '@sim/state/events';
import {
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  allocPlayerShot,
  enemyJammedAt,
  type EnemyBulletSlot,
  type EnemySlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { INPUT_BIT, cloneWorldState, computeStateHash, createWorldState, restoreWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { installPilotModules } from '@sim/systems/refitOffer';
import {
  ANCHOR_STATE,
  ORBIT_CENTER,
  SHOT_BEHAVIOR,
  WEAPON_BEHAVIORS,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from '@sim/systems/weapons/index';
import { interceptBackdraft } from '@sim/systems/weapons/flame';
import {
  overhaulBossConditionDamageSub,
  overhaulBossFloorTargetBps,
  overhaulBossHitScaleBps,
  overhaulBossPeakTargetBps,
  overhaulBossTargetBps,
  rangeFalloffDamageSub,
} from '@sim/systems/weapons/shared';
import { createV07WorldInit } from '../helpers/worldInit';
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
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });
const TABLES: V07WeaponTables = QUIET;

/** Cumulative family ranks I..`rank` of family `fi` (0 FLAK WALL, 1 BARRAGE, 2 BASTION). */
const fam = (fi: number, rank: number): number => ((1 << rank) - 1) << (fi * 3);
const LANCE = 0;
const NAPALM = 1;
const BACKDRAFT = 2;
const PX = FX_SCALE;
const PLAYER_X_PX = 135;
const PLAYER_Y_PX = 344;
const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
/** Sim flame registers (`src/sim/systems/weapons/flame.ts`). */
const REG_MINE_CHARGE = 4;
const REG_MOVING = 7;

function makeWorld(mask: number, level: WeaponLevel = 6, partner: WeaponId | null = null, partnerMask = 0): WorldState {
  const init = createV07WorldInit({
    seed: 7,
    sectorId: 'sec_1_emerald_foothills',
    weapons: ['wpn_flame', partner],
    startWeaponLevel: level,
    registry: QUIET,
  });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(PLAYER_X_PX);
  p.y = p.prevY = fxFromInt(PLAYER_Y_PX);
  if (partner !== null) world.players[1].upgradeMask = partnerMask;
  return world;
}

function step(world: WorldState, p1: number, p2 = 0, n = 1): void {
  for (let i = 0; i < n; i++) stepWorld(world, p1, p2, QUIET);
}

function spawnEnemy(world: WorldState, xPx: number, yPx: number, layer: 'air' | 'ground', hpSub = 2_000_000, radiusPx = 4): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]! as EnemySlot;
  e.enemyId = layer === 'air' ? 'enemy_scout_fighter' : 'enemy_aa_turret';
  e.layer = layer;
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(xPx);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = hpSub;
  e.radiusFx = fxFromInt(radiusPx);
  e.attackTimers.length = 0;
  e.armorBps = 0;
  e.shutterOpen = true;
  return e;
}

function pin(e: EnemySlot, xPx: number, yPx: number): void {
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
}

function spawnOrdnance(world: WorldState, xPx: number, yPx: number, kind: 'missile' | 'mine' | 'heavy_rocket' | 'none', sourceUid = -1): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 1_536;
  b.maxAgeTicks = 10_000;
  b.ordnanceKind = kind;
  b.sourceEnemyUid = sourceUid;
  if (kind !== 'none') b.hpSub = b.maxHpSub = 3_000;
  return b;
}

function liveShots(world: WorldState, pilot: 0 | 1 = 0): PlayerShotSlot[] {
  return world.pools.playerShots.filter((s) => s.active && s.pilot === pilot);
}

/** Fires one volley at the given input after a cooldown reset; returns its primaries. */
function volleyAt(world: WorldState, input: number): PlayerShotSlot[] {
  world.players[0].fireCooldownTicks = 0;
  const tick = world.tick;
  step(world, input);
  return liveShots(world).filter((s) => s.spawnedTick === tick && s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD);
}

function napalmPatches(world: WorldState, pilot: 0 | 1 = 0) {
  return world.pools.hazards.filter((h) => h.active && h.kind === 'napalm' && h.pilot === pilot);
}

function smokeClouds(world: WorldState, pilot: 0 | 1 = 0) {
  return world.pools.hazards.filter((h) => h.active && h.kind === 'swap_shockwave' && h.pilot === pilot);
}

function plantedAnchors(world: WorldState, pilot: 0 | 1 = 0) {
  return liveShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED);
}

function orbiters(world: WorldState, pilot: 0 | 1 = 0) {
  return liveShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
}

function tierTotal(level: WeaponLevel): number {
  let total = 0;
  for (const em of getWeaponTier(QUIET.weapons.wpn_flame, level).emitters) total += em.damageSub * em.count;
  return total;
}

function fireballs(world: WorldState): { x: number; y: number }[] {
  return getEvents(world.events)
    .filter((ev) => ev.type === 'evolution_proc' && ev.kind === 'plasma_burst')
    .map((ev) => ({ x: ev.xFx, y: ev.yFx }));
}

function holdAll(list: readonly EnemySlot[], xs: readonly number[], ys: readonly number[]): void {
  list.forEach((e, i) => pin(e, xs[i]!, ys[i]!));
}

function bossPart(world: WorldState, xPx: number, yPx: number): EnemySlot {
  const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
  Object.assign(part, {
    enemyId: 'enemy_scout_fighter',
    layer: 'air',
    path: 'straight',
    bossPartId: 'boss_s1_colossus_turret_fl',
    shutterOpen: true,
    armorBps: 0,
    vx: 0,
    vy: 0,
  });
  part.attackTimers.length = 0;
  part.radiusFx = fxFromInt(20);
  part.hpSub = part.maxHpSub = 2_000_000_000;
  pin(part, xPx, yPx);
  return part;
}

/* ------------------------------------------------------------------ */
/* FLAK WALL (0 FOCUS) — Airburst Wall / Concussion / Bunker Buster    */
/* ------------------------------------------------------------------ */

describe('wpn_flame FLAK WALL (0 FOCUS) — Airburst Wall / Concussion Shells', () => {
  const sig = (shots: PlayerShotSlot[]) =>
    shots.map((s) => [s.x, s.vx, s.vy, s.damageSub, s.pierceRemaining, s.maxAgeTicks, s.rangeFx, s.hardRangeCapFx].join(',')).sort();

  it('compressed range curve grows 150 -> 156 -> 162 -> 168 -> 174 -> 180 px and Lv 1 flank spreadAng is 28', () => {
    const caps = [150, 156, 162, 168, 174, 180] as const;
    for (let lv = 1 as WeaponLevel; lv <= 6; lv = (lv + 1) as WeaponLevel) {
      const tier = getWeaponTier(QUIET.weapons.wpn_flame, lv);
      expect(tier.hardRangeCapFx, `Lv ${lv} cap`).toBe(caps[lv - 1]! * PX);
      for (const em of tier.emitters) expect(em.rangeFx, `Lv ${lv} emitter range`).toBe(caps[lv - 1]! * PX);
    }
    expect(getWeaponTier(QUIET.weapons.wpn_flame, 1).emitters[1]!.spreadAng).toBe(28);
  });

  it('Airburst Wall: unfocused fire is bare; focused fire WIDENS the flak arc (+35%, coneBps 13_500) and adds +1 pierce with ZERO range stretch', () => {
    const bare = volleyAt(makeWorld(0), FIRE);
    expect(sig(volleyAt(makeWorld(fam(LANCE, 1)), FIRE))).toEqual(sig(bare));
    expect(sig(volleyAt(makeWorld(0), FOCUS))).toEqual(sig(bare));

    const wide = volleyAt(makeWorld(fam(LANCE, 1)), FOCUS);
    expect(wide).toHaveLength(bare.length);
    const width = (shots: PlayerShotSlot[]) => Math.max(...shots.map((s) => Math.abs(s.vx)));
    expect(width(wide)).toBeGreaterThan(width(bare) * 1.28);
    expect(width(wide)).toBeLessThan(width(bare) * 1.42);
    const cap = bare[0]!.hardRangeCapFx;
    expect(cap).toBe(180 * PX);
    for (const s of wide) {
      expect(s.hardRangeCapFx).toBe(cap);
      expect(s.rangeFx).toBe(cap);
      expect(s.pierceRemaining).toBe(bare[0]!.pierceRemaining + 1);
    }
    // Live: even with full FLAK WALL III and Focus held, zero damage lands past the 180 px wall.
    const beyond = bossDamageAt(fam(LANCE, 3), { aheadPx: 215, radiusPx: 20, input: () => FOCUS });
    expect(beyond).toBe(0);
  });

  it('Airburst Wall and Sabot Core add one pierce each on focused primaries', () => {
    const world = makeWorld(fam(LANCE, 1));
    installPilotModules(world.players[0], ['sys_tac_sabot_core'], QUIET);
    const bare = volleyAt(makeWorld(0), FIRE);
    const wide = volleyAt(world, FOCUS);
    expect(wide.map((s) => s.pierceRemaining)).toEqual(bare.map((s) => s.pierceRemaining + 2));
  });

  it('Airburst Wall strips 35% of ordinary stage armor at any focused range inside the cap, never on guarded cores', () => {
    const hit = (rank: number, input: number, distance: number, boss: 'part' | 'core' | null = null, armor = 4_000) => {
      const world = makeWorld(fam(LANCE, rank), 6);
      const shot = volleyAt(world, input).find((s) => s.vx === 0)!;
      const target = boss ? bossPart(world, PLAYER_X_PX, 200) : spawnEnemy(world, PLAYER_X_PX, 200, 'air');
      target.armorBps = armor;
      target.x = shot.originX;
      target.y = shot.originY - distance - target.radiusFx;
      shot.damageSub = 10_000;
      shot.y = shot.prevY = shot.originY - distance;
      if (boss === 'core') {
        world.boss.coreUids.push(target.uid);
        world.boss.coreUid = target.uid;
        target.coreArmoredAtTickStart = true;
      }
      stepPlayerDamageAndKills(world, QUIET, getLiveOverhaulContext(world, QUIET));
      expect(shot.armorPenBps).toBe(0);
      expect(shot.coreArmorBypass).toBe(false);
      return target.maxHpSub - target.hpSub;
    };
    for (const rank of [1, 2, 3]) {
      // Rank II (+35%) and Rank III (+75%) also boost stage damage when focused; Rank III adds 1 tick of fracture burn DoT (80 unarmored / 48 armored).
      const unarmored = hit(rank, FOCUS, 96 * PX, null, 0);
      const armored = hit(rank, FOCUS, 96 * PX, null, 4_000);
      const expectedArmored = rank === 1 ? 7_400 : rank === 2 ? 9_990 : 12_998;
      expect(armored, `rank ${rank}`).toBe(expectedArmored);
      expect(unarmored, `rank ${rank}`).toBe(rank === 1 ? 10_000 : rank === 2 ? 13_500 : 17_580);
      const farUnarmored = hit(rank, FOCUS, 160 * PX, null, 0);
      expect(farUnarmored).toBeGreaterThan(0);
      expect(hit(rank, FOCUS, 160 * PX, null, 4_000)).toBeCloseTo(farUnarmored * 0.74, -2);
      expect(hit(rank, FIRE, 96 * PX, null, 4_000)).toBe(6_000);
    }
    expect(hit(0, FOCUS, 96 * PX)).toBe(6_000);
    const unarmoredBoss = hit(1, FOCUS, 96 * PX, 'part', 0);
    expect(unarmoredBoss).toBeGreaterThan(0);
    expect(hit(1, FOCUS, 96 * PX, 'part')).toBeCloseTo(unarmoredBoss * 0.6, -1);
    expect(hit(1, FOCUS, 96 * PX, 'core')).toBeCloseTo(unarmoredBoss * 0.25, -1);
  });

  it('Concussion Shells: instant +35% stage damage on focused primaries (zero ramp-up), unfocused equals bare', () => {
    const handler = WEAPON_BEHAVIORS.wpn_flame;
    const world = makeWorld(fam(LANCE, 2));
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const air = spawnEnemy(world, 10, 10, 'air');
    const part = bossPart(world, 10, 10);

    const focusedShot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    expect(focusedShot.firedFocused).toBe(true);
    expect(focusedShot.conditionBps).toBe(BPS_ONE);
    expect(handler.hitDamageSub(ctx, p, focusedShot, air, 1_000)).toBe(1_350);
    expect(handler.hitDamageSub(ctx, p, focusedShot, part, 1_000)).toBe(1_000);

    const freeShot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    expect(freeShot.firedFocused).toBe(false);
    expect(freeShot.conditionBps).toBe(0);
    expect(handler.hitDamageSub(ctx, p, freeShot, air, 1_000)).toBe(1_000);

    // Children never receive the primary bonus.
    focusedShot.genDepth = 1;
    expect(handler.hitDamageSub(ctx, p, focusedShot, air, 1_000)).toBe(1_000);
  });

  it('Concussion Shells: focused shells shove non-boss air back 24 px (clamped, never welded mounts / mini-bosses / ground / bosses) and JAM 36 t respecting D-071', () => {
    const world = makeWorld(fam(LANCE, 2), 1);
    const center = () => {
      const shots = volleyAt(world, FOCUS);
      for (const s of shots) if (s.vx !== 0) s.active = false;
      return shots.find((s) => s.active)!;
    };

    // 1. Free-flying non-boss air unit shoves straight back 24 px (6_144 Fx) and jams 36 t.
    const air = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000, 8);
    const shot1 = center();
    shot1.y = shot1.prevY = air.y;
    const tick1 = world.tick;
    stepPlayerDamageAndKills(world, QUIET, getLiveOverhaulContext(world, QUIET));
    expect(air.y).toBe(fxFromInt(PLAYER_Y_PX - 60 - 24));
    expect(enemyJammedAt(air, tick1)).toBe(true);
    expect(air.jamUntilTick - tick1).toBe(36);
    expect(air.jamScaleBps).toBe(0);
    shot1.active = false;
    air.active = false;

    // 2. Welded mount (`parentEnemyUid >= 0`), mini-boss, and ground unit: JAMs cleanly, NEVER shoved!
    const parentHull = spawnEnemy(world, PLAYER_X_PX + 80, PLAYER_Y_PX - 60, 'ground', 2_000_000, 8);
    const welded = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000, 8);
    welded.parentEnemyUid = parentHull.uid;
    welded.mountOffsetXFx = -80 * PX;
    welded.mountOffsetYFx = 0;
    const mini = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 70, 'air', 2_000_000, 8);
    mini.isMiniBoss = true;
    const ground = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 80, 'ground', 2_000_000, 8);
    const ys0 = [welded.y, mini.y, ground.y];
    const shot2 = center();
    shot2.pierceRemaining = 5;
    shot2.prevY = PLAYER_Y_PX * PX;
    shot2.y = (PLAYER_Y_PX - 90) * PX;
    const tick2 = world.tick;
    stepPlayerDamageAndKills(world, QUIET, getLiveOverhaulContext(world, QUIET));
    expect([welded.y, mini.y, ground.y]).toEqual(ys0);
    expect(enemyJammedAt(welded, tick2)).toBe(true);
    expect(enemyJammedAt(ground, tick2)).toBe(true);
    expect(enemyJammedAt(mini, tick2)).toBe(true);
    // Mini-boss uses reduced boss-part JAM duration (37.5% of 36 t = 13 t) + 120 t immunity.
    expect(mini.jamUntilTick - tick2).toBe(13);
    expect(mini.jamImmuneUntilTick - mini.jamUntilTick).toBe(120);
    shot2.active = false;
    welded.active = false;
    mini.active = false;
    ground.active = false;
    parentHull.active = false;

    // 3. Boss hardpoint JAMs with D-071 reduction & immunity and is never shoved; boss core NEVER jams or shoves.
    const turret = bossPart(world, PLAYER_X_PX, PLAYER_Y_PX - 60);
    const core = bossPart(world, PLAYER_X_PX, PLAYER_Y_PX - 70);
    world.boss.coreUids.push(core.uid);
    world.boss.coreUid = core.uid;
    const ty0 = turret.y;
    const cy0 = core.y;
    const shot3 = center();
    shot3.y = shot3.prevY = turret.y;
    const tick3 = world.tick;
    stepPlayerDamageAndKills(world, QUIET, getLiveOverhaulContext(world, QUIET));
    expect(turret.y).toBe(ty0);
    expect(turret.jamUntilTick - tick3).toBe(13);
    expect(turret.jamImmuneUntilTick - turret.jamUntilTick).toBe(120);

    const shot4 = center();
    shot4.y = shot4.prevY = core.y;
    stepPlayerDamageAndKills(world, QUIET, getLiveOverhaulContext(world, QUIET));
    expect(core.y).toBe(cy0);
    expect(enemyJammedAt(core, world.tick)).toBe(false);

    // 4. Unfocused shells never shove or JAM.
    const airFree = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000, 8);
    const freeShot = volleyAt(world, FIRE).find((s) => s.vx === 0)!;
    freeShot.y = freeShot.prevY = airFree.y;
    stepPlayerDamageAndKills(world, QUIET, getLiveOverhaulContext(world, QUIET));
    expect(airFree.y).toBe(fxFromInt(PLAYER_Y_PX - 60));
    expect(enemyJammedAt(airFree, world.tick)).toBe(false);
  });

  it('in-place restoreWorldState before Concussion Shells shove tick replays identically (shove dedupe scratch reset)', () => {
    // R-Astra Blocker #1: Lv 1 mask 31 focused at air 60 px ahead, snapshot before tick 4, step, restore in place, replay.
    const world = makeWorld(31, 1);
    const air = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000, 8);
    step(world, FOCUS, 0, 4);
    const snap = cloneWorldState(world);
    const yBefore = air.y;
    step(world, FOCUS, 0, 1);
    const firstY = air.y;
    const firstHash = computeStateHash(world);
    expect(firstY, 'shove actually moved enemy upward on tick 4').toBeLessThan(yBefore);

    restoreWorldState(world, snap);
    step(world, FOCUS, 0, 1);
    expect(air.y).toBe(firstY);
    expect(computeStateHash(world)).toBe(firstHash);
  });
});

/* ------------------------------------------------------------------ */
/* FLAK WALL III — Bunker Buster                                       */
/* ------------------------------------------------------------------ */

describe('wpn_flame FLAK WALL III — Bunker Buster', () => {
  it('focused shells deal instant +75% stage damage (replaces +35%) and immediately fracture stage targets, never boss parts', () => {
    const world = makeWorld(fam(LANCE, 3));
    const handler = WEAPON_BEHAVIORS.wpn_flame;
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const air = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000_000, 10);
    const focusedShot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    expect(focusedShot.conditionBps).toBe(BPS_ONE);
    expect(handler.hitDamageSub(ctx, p, focusedShot, air, 1_000)).toBe(1_750);

    // Live hit immediately fractures on tick 1 of Focus (zero warmup!).
    for (let t = 0; t < 12; t++) {
      step(world, FOCUS);
      pin(air, PLAYER_X_PX, PLAYER_Y_PX - 60);
    }
    expect(air.burnTicks).toBeGreaterThan(100);
    expect([air.burnDpsSub, air.burnPilot]).toEqual([4_800, 0]);

    // Unfocused never fractures and deals 1.0× damage.
    const freeWorld = makeWorld(fam(LANCE, 3));
    const cold = spawnEnemy(freeWorld, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000_000, 10);
    for (let t = 0; t < 12; t++) {
      step(freeWorld, FIRE);
      pin(cold, PLAYER_X_PX, PLAYER_Y_PX - 60);
    }
    expect(cold.burnTicks).toBe(0);

    // Boss parts never fracture.
    const bossWorld = makeWorld(fam(LANCE, 3));
    const part = bossPart(bossWorld, PLAYER_X_PX, PLAYER_Y_PX - 80);
    for (let t = 0; t < 20; t++) {
      step(bossWorld, FOCUS);
      pin(part, PLAYER_X_PX, PLAYER_Y_PX - 80);
    }
    expect(part.hpSub).toBeLessThan(part.maxHpSub);
    expect([part.burnTicks, part.burnDpsSub]).toEqual([0, 0]);
  });

  it('fractured kills detonate 38 px (9_728 Fx) tungsten shrapnel chains against stage air & ground, capped at 6/tick, clipped to wallY', () => {
    const world = makeWorld(fam(LANCE, 3));
    // 38 px shrapnel + 4 px target radius = 42 px edge: 39 px hits, 45 px misses.
    const xs = [100, 139, 100, 145, 100];
    const ys = [220, 220, 259, 220, 195];
    const victim = spawnEnemy(world, xs[0]!, ys[0]!, 'air', 1);
    victim.burnTicks = 60;
    victim.burnDpsSub = 600;
    victim.burnPilot = 0;
    const nearAir = spawnEnemy(world, xs[1]!, ys[1]!, 'air', 2_000_000);
    const nearGround = spawnEnemy(world, xs[2]!, ys[2]!, 'ground', 2_000_000);
    const farAir = spawnEnemy(world, xs[3]!, ys[3]!, 'air', 2_000_000);
    const part = bossPart(world, xs[4]!, ys[4]!);
    part.radiusFx = fxFromInt(4);
    holdAll([victim, nearAir, nearGround, farAir, part], xs, ys);
    step(world, 0);
    expect(victim.active).toBe(false);
    expect(fireballs(world)).toEqual([{ x: fxFromInt(100), y: fxFromInt(220) }]);
    const expectedBlast = Math.trunc((tierTotal(6) * 5_000) / BPS_ONE);
    expect(nearAir.maxHpSub - nearAir.hpSub).toBe(expectedBlast);
    expect(nearGround.maxHpSub - nearGround.hpSub).toBe(expectedBlast);
    expect(farAir.hpSub).toBe(farAir.maxHpSub);
    expect(part.hpSub).toBe(part.maxHpSub);

    // Chain cap 6 per pilot per tick, deterministic across in-place restoreWorldState (R-Astra Blocker #2).
    const chainWorld = makeWorld(fam(LANCE, 3));
    const chain: EnemySlot[] = [];
    for (let i = 0; i < 10; i++) {
      const e = spawnEnemy(chainWorld, 20 + 25 * i, 220, 'air', i === 0 ? 1 : 1_000);
      e.burnTicks = 600;
      e.burnDpsSub = 60;
      e.burnPilot = 0;
      chain.push(e);
    }
    const chainSnap = cloneWorldState(chainWorld);
    step(chainWorld, 0);
    const firstBursts = fireballs(chainWorld).map((f) => f.x);
    const firstActive = chain.map((e) => e.active);
    const firstChainHash = computeStateHash(chainWorld);
    expect(firstBursts).toEqual([0, 1, 2, 3, 4, 5].map((i) => fxFromInt(20 + 25 * i)));
    expect(firstActive).toEqual([false, false, false, false, false, false, false, true, true, true]);

    restoreWorldState(chainWorld, chainSnap);
    step(chainWorld, 0);
    expect(fireballs(chainWorld).map((f) => f.x)).toEqual(firstBursts);
    expect(chain.map((e) => e.active)).toEqual(firstActive);
    expect(computeStateHash(chainWorld)).toBe(firstChainHash);
  });

  it('solo collision death with instant respawn immediately clears live Flak Smoke clouds (R-Astra Major #6)', () => {
    const world = makeWorld(fam(LANCE, 3), 6);
    const p = world.players[0];
    p.lives = 3;
    p.bombs = 0;
    p.shieldCharges = 0;
    p.iFrames = 0;
    volleyAt(world, FOCUS);
    expect(smokeClouds(world)).toHaveLength(1);

    // Lethal collision in solo mode triggers instant respawn (status stays 'Alive', lives 3 -> 2).
    const killer = spawnOrdnance(world, 0, 0, 'none');
    killer.x = p.x;
    killer.y = p.y;
    step(world, 0);
    expect(p.status).toBe('Alive');
    expect(p.lives).toBe(2);
    expect(smokeClouds(world)).toHaveLength(0);

    // Next tick: zero slow fields remain for pilot 0.
    step(world, 0);
    expect(world.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(0);
  });

  it('focused volleys burst a 48 t, 30 px 50%-slow Flak Smoke cloud clamped at wallY + radiusFx, respecting 2P slow budget', () => {
    const world = makeWorld(fam(LANCE, 3), 6);
    const p = world.players[0];
    const capFx = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    const wallY = p.y - capFx;

    // Unfocused volley drops NO smoke.
    step(world, FIRE);
    expect(smokeClouds(world)).toHaveLength(0);

    // Focused volley drops 1 Flak Smoke cloud at exact wallY + 30 px, active for 48 t.
    volleyAt(world, FOCUS);
    const clouds = smokeClouds(world);
    expect(clouds).toHaveLength(1);
    const cloud = clouds[0]!;
    expect(cloud.radiusFx).toBe(7_680);
    expect(cloud.maxTicks).toBe(48);
    expect(cloud.y).toBe(wallY + 7_680);
    expect(cloud.y - cloud.radiusFx).toBeGreaterThanOrEqual(wallY);

    // Enemy bullet inside Flak Smoke slows to 50% (5_000 bps) and is never erased.
    const bullet = spawnOrdnance(world, 0, 0, 'none');
    bullet.x = cloud.x;
    bullet.y = cloud.y;
    bullet.vy = 1_000;
    const y0 = bullet.y;
    step(world, 0);
    expect(bullet.active).toBe(true);
    expect(bullet.y - y0).toBe(500);
    const sf = world.slowFields.find((f) => f.active && f.ownerPilot === 0 && f.kind === 0);
    expect(sf).toBeDefined();
    expect(sf!.scaleBps).toBe(5_000);
    expect(sf!.radiusFx).toBe(7_680);

    // Expires after 48 total ticks.
    step(world, 0, 0, 47);
    expect(smokeClouds(world)).toHaveLength(0);
    expect(world.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(0);

    // 2P slow budget: in co-op, P1 with 3 smoke clouds + Stasis never claims more than half (4) of the slow-field pool.
    const coop = makeWorld(fam(LANCE, 3), 6, 'wpn_spread', 0);
    const p1 = coop.players[0];
    p1.x = p1.prevX = fxFromInt(60);
    for (let k = 0; k < 4; k++) {
      p1.x = p1.prevX = fxFromInt(60 + k * 45);
      volleyAt(coop, FOCUS);
    }
    expect(smokeClouds(coop, 0).length).toBeLessThanOrEqual(3);
    expect(coop.slowFields.filter((f) => f.active && f.ownerPilot === 0).length).toBeLessThanOrEqual(4);

    // Downed pilot clears its smoke clouds so no slow field lingers.
    p1.status = 'DownedBeacon';
    step(coop, 0);
    expect(smokeClouds(coop, 0)).toHaveLength(0);
    expect(coop.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* BARRAGE (1 FLIGHT) — Recoil Strafe / Drop Mines / Rolling Barrage   */
/* ------------------------------------------------------------------ */

describe('wpn_flame BARRAGE (1 FLIGHT) — Recoil Strafe / Drop Mines / Rolling Barrage', () => {
  it('Recoil Strafe: moving in ANY direction adds +15% fire rate, unfocused strafing leans ONLY strafe-side flanks (center stays straight), and blocked-edge / opposing inputs activate neither cadence nor Drop Mines', () => {
    const countVolleys = (mask: number, input: number, startXPx = PLAYER_X_PX, startYPx = 300): number => {
      const world = makeWorld(mask);
      const p = world.players[0];
      for (let t = 0; t < 2_400; t++) {
        p.x = fxFromInt(startXPx);
        p.y = fxFromInt(startYPx);
        step(world, input);
      }
      return p.volleyCounter;
    };
    const stillVolleys = countVolleys(fam(NAPALM, 1), FIRE);
    for (const dir of [INPUT_BIT.UP, INPUT_BIT.DOWN, INPUT_BIT.LEFT, INPUT_BIT.RIGHT]) {
      const movingVolleys = countVolleys(fam(NAPALM, 1), FIRE | dir);
      expect(movingVolleys / stillVolleys, `dir=${dir}`).toBeCloseTo(1.15, 2);
      expect(countVolleys(0, FIRE | dir), `bare dir=${dir}`).toBe(stillVolleys);
    }

    // R-Astra Minor #10: blocked edge (holding RIGHT at right clamp) and opposing LEFT+RIGHT grant neither +15% cadence nor Drop Mines charge.
    const wEdge = makeWorld(fam(NAPALM, 2));
    const pEdge = wEdge.players[0];
    pEdge.x = pEdge.prevX = fxFromInt(265);
    pEdge.y = pEdge.prevY = fxFromInt(300);
    step(wEdge, INPUT_BIT.RIGHT, 0, 2); // settle against right playfield clamp
    const edgeStartVolleys = pEdge.volleyCounter;
    step(wEdge, FIRE | INPUT_BIT.RIGHT, 0, 2_400);
    expect(pEdge.volleyCounter - edgeStartVolleys, 'blocked edge cadence equals still').toBe(stillVolleys);
    expect(pEdge.overhaulRegs[REG_MOVING], 'blocked edge R_MOVING=0').toBe(0);
    expect(pEdge.overhaulRegs[REG_MINE_CHARGE], 'blocked edge Drop Mines charge=0').toBe(0);
    expect(plantedAnchors(wEdge), 'blocked edge plants 0 mines').toHaveLength(0);

    const wOpp = makeWorld(fam(NAPALM, 2));
    const pOpp = wOpp.players[0];
    pOpp.y = pOpp.prevY = fxFromInt(300);
    step(wOpp, FIRE | INPUT_BIT.LEFT | INPUT_BIT.RIGHT, 0, 2_400);
    expect(pOpp.volleyCounter, 'opposing LEFT+RIGHT cadence equals still').toBe(stillVolleys);
    expect(pOpp.overhaulRegs[REG_MOVING], 'opposing input R_MOVING=0').toBe(0);
    expect(pOpp.overhaulRegs[REG_MINE_CHARGE], 'opposing input Drop Mines charge=0').toBe(0);
    expect(plantedAnchors(wOpp), 'opposing input plants 0 mines').toHaveLength(0);

    // R-Astra Major #3: unfocused strafing keeps center core straight (768) & trailing flank unleaned while sweeping strafe-side flank up to ±51 Ang.
    const wRight = makeWorld(fam(NAPALM, 1), 1);
    const pR = wRight.players[0];
    pR.x = pR.prevX = fxFromInt(50);
    step(wRight, FIRE | INPUT_BIT.RIGHT, 0, 15);
    expect(pR.steerBps).toBe(10_000);
    const leaned = volleyAt(wRight, FIRE | INPUT_BIT.RIGHT);
    const centerRight = leaned.find((s) => s.damageSub === 2_480)!;
    const flanksRight = leaned.filter((s) => s.damageSub === 1_400).map((s) => s.angleAng).sort((a, b) => a - b);
    expect(centerRight.angleAng).toBe(768);
    expect(flanksRight).toEqual([(768 - 14) & 1023, (768 + 14 + 51) & 1023]);
    expect(WEAPON_BEHAVIORS.wpn_flame.bossVolleyVariant!(centerRight as V07ShotSlotView)).toBe((51 << 1) | 1);

    const wLeft = makeWorld(fam(NAPALM, 1), 1);
    const pL = wLeft.players[0];
    pL.x = pL.prevX = fxFromInt(220);
    step(wLeft, FIRE | INPUT_BIT.LEFT, 0, 15);
    expect(pL.steerBps).toBe(-10_000);
    const leanedL = volleyAt(wLeft, FIRE | INPUT_BIT.LEFT);
    const centerLeft = leanedL.find((s) => s.damageSub === 2_480)!;
    const flanksLeft = leanedL.filter((s) => s.damageSub === 1_400).map((s) => s.angleAng).sort((a, b) => a - b);
    expect(centerLeft.angleAng).toBe(768);
    expect(flanksLeft).toEqual([(768 - 14 - 51) & 1023, (768 + 14) & 1023]);
    expect(WEAPON_BEHAVIORS.wpn_flame.bossVolleyVariant!(centerLeft as V07ShotSlotView)).toBe((-51 << 1) | 1);

    // Focused strafing keeps the entire fan straight up (zero lean), while still keeping the +15% moving cadence.
    const wFoc = makeWorld(fam(NAPALM, 1), 1);
    wFoc.players[0].x = wFoc.players[0].prevX = fxFromInt(50);
    step(wFoc, FOCUS | INPUT_BIT.RIGHT, 0, 15);
    expect(wFoc.players[0].steerBps).toBe(0);
    const focVolley = volleyAt(wFoc, FOCUS | INPUT_BIT.RIGHT);
    const focCenter = focVolley.find((s) => s.damageSub === 2_480)!;
    expect(focCenter.angleAng).toBe(768);
    expect(WEAPON_BEHAVIORS.wpn_flame.bossVolleyVariant!(focCenter as V07ShotSlotView)).toBe(1);
    expect(wFoc.players[0].overhaulRegs[REG_MOVING]).toBe(1);
  });

  it('Recoil Strafe drops 180 t (3 s), 28 px shrapnel craters clamped to wallY + radiusFx that shred air/ground and jam ground guns', () => {
    const world = makeWorld(fam(NAPALM, 1));
    const cap = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    step(world, FIRE);
    const p = world.players[0];
    const patches = napalmPatches(world);
    expect(patches).toHaveLength(1);
    expect(patches[0]!.x).toBe(p.x);
    expect(patches[0]!.y).toBe(p.y - cap + fxFromInt(28));
    expect(patches[0]!.maxTicks).toBe(180);
    expect(patches[0]!.radiusFx).toBe(fxFromInt(28));

    const patchCenterYPx = patches[0]!.y / PX;
    const ground = spawnEnemy(world, PLAYER_X_PX, patchCenterYPx, 'ground');
    const air = spawnEnemy(world, PLAYER_X_PX + 2, patchCenterYPx, 'air');
    step(world, 0);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);
    expect(ground.jamScaleBps).toBe(0);
    expect(enemyJammedAt(air, world.tick)).toBe(false);
    expect(ground.burnTicks).toBeGreaterThan(0);
    expect(air.burnTicks).toBe(20);
    expect(air.burnDpsSub).toBe(2_400);

    // Expire cleanly after 180 t (cap 8 per pilot).
    step(world, FIRE, 0, 200);
    expect(napalmPatches(world).length).toBeGreaterThan(0);
    expect(napalmPatches(world).length).toBeLessThanOrEqual(8);
    step(world, 0, 0, 40 + 181);
    expect(napalmPatches(world)).toHaveLength(0);

    // Boss core never jams.
    const coreWorld = makeWorld(fam(NAPALM, 1));
    const core = bossPart(coreWorld, PLAYER_X_PX, PLAYER_Y_PX - 180);
    core.layer = 'ground';
    coreWorld.boss.coreUid = core.uid;
    step(coreWorld, FIRE, 0, 30);
    expect(enemyJammedAt(core, coreWorld.tick)).toBe(false);

    // Closed shutter bunkers never jam inside craters; opening the shutter lets the crater jam them.
    // Intangible air units (e.g. submerged/phased bossPresence = 3) are never burned by craters either.
    const bunkerWorld = makeWorld(fam(NAPALM, 1));
    step(bunkerWorld, FIRE);
    const crater = napalmPatches(bunkerWorld)[0]!;
    const closedBunker = spawnEnemy(bunkerWorld, crater.x / PX, crater.y / PX, 'ground');
    closedBunker.shutterOpen = false;
    const intangibleAir = spawnEnemy(bunkerWorld, crater.x / PX, crater.y / PX, 'air');
    intangibleAir.bossPresence = 3;
    step(bunkerWorld, 0);
    expect(enemyJammedAt(closedBunker, bunkerWorld.tick)).toBe(false);
    expect(intangibleAir.burnTicks).toBe(0);
    closedBunker.shutterOpen = true;
    step(bunkerWorld, 0);
    expect(enemyJammedAt(closedBunker, bunkerWorld.tick)).toBe(true);
  });

  it('Drop Mines: automatically deploys a 24 px pulsing Flak Mine every 60 t while moving & firing (cap 4, ×2 pulse, ground JAM); standing still never deploys', () => {
    // 1. Standing still never deploys a Drop Mine.
    const stillWorld = makeWorld(fam(NAPALM, 2));
    stillWorld.players[0].y = stillWorld.players[0].prevY = fxFromInt(320);
    step(stillWorld, FIRE, 0, 120);
    expect(plantedAnchors(stillWorld)).toHaveLength(0);
    expect(stillWorld.players[0].overhaulRegs[REG_MINE_CHARGE]).toBe(0);

    // 2. Moving without firing never deploys.
    const passiveWorld = makeWorld(fam(NAPALM, 2));
    passiveWorld.players[0].x = passiveWorld.players[0].prevX = fxFromInt(50);
    step(passiveWorld, INPUT_BIT.RIGHT, 0, 80);
    expect(plantedAnchors(passiveWorld)).toHaveLength(0);

    // 3. Moving AND firing deploys exact mine #1 on tick 60 (radius 24 px = 6_144 Fx, ×2 pulse, clamped >= wallY + 24 px).
    const moveWorld = makeWorld(fam(NAPALM, 2));
    const p = moveWorld.players[0];
    p.x = p.prevX = fxFromInt(40);
    p.y = p.prevY = fxFromInt(320);
    step(moveWorld, FIRE | INPUT_BIT.RIGHT, 0, 59);
    expect(plantedAnchors(moveWorld)).toHaveLength(0);
    expect(p.overhaulRegs[REG_MINE_CHARGE]).toBe(59);
    step(moveWorld, FIRE | INPUT_BIT.RIGHT, 0, 1);
    const anchors = plantedAnchors(moveWorld);
    expect(anchors).toHaveLength(1);
    const mine = anchors[0]!;
    const capFx = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    expect(mine.anchorRadiusFx).toBe(6_144);
    expect(mine.damageSub).toBe(Math.trunc((tierTotal(6) * 3_000) / BPS_ONE));
    expect(mine.x).toBe(p.x);
    expect(mine.y).toBe(p.y - capFx + 6_144);
    expect(mine.isShrapnel).toBe(true);
    expect(p.overhaulRegs[REG_MINE_CHARGE]).toBe(0);

    // Ground enemy inside mine stays jammed.
    const ground = spawnEnemy(moveWorld, mine.x / PX + 10, mine.y / PX, 'ground');
    step(moveWorld, 0);
    expect(enemyJammedAt(ground, moveWorld.tick)).toBe(true);

    // Flying along distinct waypoints while firing deploys a trail capped at 4 mines (5th recycles oldest).
    const legs = [INPUT_BIT.UP, INPUT_BIT.LEFT, INPUT_BIT.DOWN, INPUT_BIT.RIGHT, INPUT_BIT.UP] as const;
    for (const dir of legs) {
      step(moveWorld, FOCUS | dir, 0, 60);
    }
    expect(plantedAnchors(moveWorld)).toHaveLength(4);
  });

  it('Drop Mines sticks to the first non-submerged unit in the centre column, never submerged guns', () => {
    const world = makeWorld(fam(NAPALM, 2));
    const p = world.players[0];
    p.y = p.prevY = fxFromInt(320);
    // Charge to 59 ticks while moving vertically (so X stays aligned with targets).
    step(world, FIRE | INPUT_BIT.UP, 0, 59);
    const submerged = spawnEnemy(world, p.x / PX, p.y / PX - 80, 'ground');
    submerged.bossPresence = 3;
    const exposed = spawnEnemy(world, p.x / PX, p.y / PX - 90, 'ground', 2_000_000_000);
    step(world, FIRE | INPUT_BIT.UP, 0, 1);
    expect(plantedAnchors(world).map((a) => a.y)).toEqual([exposed.y]);
    expect(enemyJammedAt(exposed, world.tick)).toBe(true);
    expect(submerged.jamUntilTick).toBe(0);
  });

  it('Rolling Barrage: consecutive Drop Mines link into a 50% slow-field Flak Curtain that burns & pulses air/ground inside wallY', () => {
    const world = makeWorld(fam(NAPALM, 3));
    const p = world.players[0];
    p.x = p.prevX = fxFromInt(70);
    p.y = p.prevY = fxFromInt(344);
    // Strafe right 60 t -> Mine 1; strafe right 60 t -> Mine 2 (linked!).
    step(world, FOCUS | INPUT_BIT.RIGHT, 0, 120);
    const anchors = plantedAnchors(world).sort((a, b) => a.spawnedTick - b.spawnedTick);
    expect(anchors).toHaveLength(2);
    const [a, b] = anchors as [PlayerShotSlot, PlayerShotSlot];
    const fields = world.slowFields.filter((f) => f.active);
    expect(fields).toHaveLength(1);
    expect([fields[0]!.kind, fields[0]!.x0, fields[0]!.y0, fields[0]!.x1, fields[0]!.y1, fields[0]!.scaleBps, fields[0]!.ownerPilot]).toEqual([
      1,
      a.x,
      a.y,
      b.x,
      b.y,
      5_000,
      0,
    ]);

    // Enemy bullet on the curtain moves at 50% speed and is never erased.
    const midX = Math.trunc((a.x + b.x) / 2);
    const bullet = spawnOrdnance(world, 0, 0, 'none');
    bullet.x = midX;
    bullet.y = a.y;
    bullet.vy = 1_000;
    const y0 = bullet.y;
    step(world, 0);
    expect(bullet.active).toBe(true);
    expect(bullet.y - y0).toBe(500);

    // Isolate link damage on air & ground vs boss part.
    for (const h of napalmPatches(world)) h.active = false;
    world.tick += (15 - (world.tick % 15)) % 15;
    const air = spawnEnemy(world, midX / PX, a.y / PX, 'air');
    const ground = spawnEnemy(world, midX / PX, a.y / PX, 'ground');
    const part = bossPart(world, midX / PX, a.y / PX);
    WEAPON_BEHAVIORS.wpn_flame.stepPilot(getLiveOverhaulContext(world, QUIET), world.players[0]);
    for (const e of [air, ground]) {
      expect(e.burnTicks).toBe(90);
      expect(e.maxHpSub - e.hpSub).toBe(a.damageSub);
      expect(e.lastHitSource).toBe('splash');
    }
    expect(part.hpSub).toBe(part.maxHpSub);
    expect(part.burnTicks).toBe(0);

    // Drop Mines (rank II) alone never links.
    const two = makeWorld(fam(NAPALM, 2));
    two.players[0].x = two.players[0].prevX = fxFromInt(70);
    step(two, FOCUS | INPUT_BIT.RIGHT, 0, 120);
    expect(plantedAnchors(two)).toHaveLength(2);
    expect(two.slowFields.filter((f) => f.active)).toHaveLength(0);
  });

  it('a downed Iron Bastion drops its mine charge and planted mines: no Rolling Barrage fights on alone', () => {
    const world = makeWorld(fam(NAPALM, 3), 6, 'wpn_spread');
    const p = world.players[0];
    p.x = p.prevX = fxFromInt(70);
    step(world, FOCUS | INPUT_BIT.RIGHT, 0, 120);
    expect(plantedAnchors(world)).toHaveLength(2);
    p.status = 'DownedBeacon';
    p.beacon.remainingTicks = 10_000;
    step(world, 0, 0, 30);
    expect(plantedAnchors(world)).toHaveLength(0);
    expect(p.overhaulRegs[REG_MINE_CHARGE]).toBe(0);
    expect(world.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* BASTION (2 ROLE) — Flak Screen / Counter-Battery / Aegis Flak Ring  */
/* ------------------------------------------------------------------ */

describe('wpn_flame BASTION (2 ROLE) — Flak Screen / Counter-Battery / Aegis Flak Ring', () => {
  it.each([
    [1, 60, 6_000],
    [2, 45, 8_500],
    [3, 45, 8_500],
  ] as const)('Bastion %i pulses every %i ticks while firing with zero ordnance and never hurts boss parts', (rank, period, damageBps) => {
    const world = makeWorld(fam(BACKDRAFT, rank), 1);
    const plane = world.players[0];
    const air = spawnEnemy(world, PLAYER_X_PX + 90, PLAYER_Y_PX, 'air');
    const ground = spawnEnemy(world, PLAYER_X_PX - 90, PLAYER_Y_PX, 'ground');
    const outside = spawnEnemy(world, PLAYER_X_PX + 101, PLAYER_Y_PX, 'air');
    const part = bossPart(world, PLAYER_X_PX - 90, PLAYER_Y_PX);
    const damage = Math.trunc((tierTotal(1) * damageBps) / BPS_ONE);
    step(world, 0);
    expect(plane.overhaulRegs[6]).toBe(0);
    for (let t = 0; t <= period; t++) {
      step(world, FIRE);
      for (const e of [air, ground]) {
        expect(e.maxHpSub - e.hpSub).toBe(t === period ? 2 * damage : damage);
        expect(e.lastHitSource).toBe('shockwave');
      }
    }
    expect(plane.overhaulRegs[6]).toBe(1 + 2 * period);
    expect(outside.hpSub).toBe(outside.maxHpSub);
    expect(part.hpSub).toBe(part.maxHpSub);
    step(world, 0, 0, period);
    expect(air.maxHpSub - air.hpSub).toBe(2 * damage);
    plane.autofireEnabled = true;
    step(world, 0);
    expect(air.maxHpSub - air.hpSub).toBe(3 * damage);
  });

  it('suppresses a ready pulse while downed, taking off or clearing a sector', () => {
    const world = makeWorld(fam(BACKDRAFT, 1));
    const p = world.players[0];
    p.autofireEnabled = true;
    const ctx = getLiveOverhaulContext(world, QUIET);
    const check = () => {
      WEAPON_BEHAVIORS.wpn_flame.stepPilot(ctx, p);
      expect(p.overhaulRegs[6]).toBe(0);
    };
    p.status = 'DownedBeacon';
    check();
    p.status = 'Alive';
    world.timeline.takeoffTicksRemaining = 1;
    check();
    world.timeline.takeoffTicksRemaining = 0;
    world.timeline.sectorClearInvuln = true;
    check();
  });

  it.each([1, 2])('Bastion %i cuts ordnance off-axis and only rank II reflects rockets and missiles', (rank) => {
    const world = makeWorld(fam(BACKDRAFT, rank), 1);
    const rounds = (['mine', 'missile', 'heavy_rocket', 'none'] as const).map((kind, i) =>
      spawnOrdnance(world, PLAYER_X_PX + 80, PLAYER_Y_PX + i * 6, kind),
    );
    const outside = spawnOrdnance(world, PLAYER_X_PX - 110, PLAYER_Y_PX, 'missile');
    step(world, FIRE);
    expect(rounds.map((b) => b.active)).toEqual([false, false, false, true]);
    expect(outside.active).toBe(true);
    const returns = liveShots(world).filter((s) => s.genDepth > 0);
    expect(returns).toHaveLength(rank === 2 ? 2 : 0);
    for (const shot of returns) expect(shot).toMatchObject({ genDepth: 1, isShrapnel: true, damageSub: tierTotal(1) });
  });

  it('Flak Screen cuts ordnance on shell contact and bursts 24 px against air (never ground)', () => {
    const world = makeWorld(fam(BACKDRAFT, 1), 1);
    world.players[0].overhaulRegs[6] = 60;
    const missile = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile');
    missile.hpSub = missile.maxHpSub = 2_000_000_000;
    const air = spawnEnemy(world, PLAYER_X_PX - 20, PLAYER_Y_PX - 40, 'air');
    const farAir = spawnEnemy(world, PLAYER_X_PX - 60, PLAYER_Y_PX - 40, 'air');
    const ground = spawnEnemy(world, PLAYER_X_PX + 20, PLAYER_Y_PX - 40, 'ground');
    for (let t = 0; t < 20 && missile.active; t++) {
      step(world, FIRE);
      holdAll([air, farAir, ground], [PLAYER_X_PX - 20, PLAYER_X_PX - 60, PLAYER_X_PX + 20], [PLAYER_Y_PX - 40, PLAYER_Y_PX - 40, PLAYER_Y_PX - 40]);
    }
    expect(missile.active).toBe(false);
    expect(air.maxHpSub - air.hpSub).toBe(tierTotal(1) / 2);
    expect(farAir.hpSub).toBe(farAir.maxHpSub);
    expect(ground.hpSub).toBe(ground.maxHpSub);
  });

  it('a shell that meets a blast-wall corner first never cuts the mine beyond it', () => {
    // A corner at (cornerX, cornerY); the shell flies straight up 100 Fx left of it and stops on the wall at cornerY + radius.
    const cornerX = fxFromInt(120);
    const cornerY = fxFromInt(160);
    const cut = (mineDyFx: number, walled = true): boolean => {
      const world = makeWorld(fam(BACKDRAFT, 1), 1);
      if (walled) {
        Object.assign(world.pools.hazards[allocHazard(world)]!, {
          kind: 'solid_wall', shape: 'rect', x: cornerX - 6_144, y: cornerY - 2_816, halfWFx: 6_144, halfHFx: 2_816,
          vx: 0, telegraphTicks: 0, remainingTicks: 600, maxTicks: 600, ownerUid: -1,
        });
      }
      const mine = spawnOrdnance(world, 0, 0, 'mine');
      Object.assign(mine, { x: cornerX + 2_950, y: cornerY + mineDyFx, radiusFx: 2_048 });
      const shell = world.pools.playerShots[allocPlayerShot(world)]!;
      Object.assign(shell, {
        pilot: 0, weaponId: 'wpn_flame', x: cornerX - 100, prevX: cornerX - 100, prevY: cornerY + 1_500, y: cornerY - 1_572,
        radiusFx: 1_024, damageSub: 3_000, maxAgeTicks: 9, ordnanceBreaker: true, upgradeMask: world.players[0].upgradeMask,
      });
      WEAPON_BEHAVIORS.wpn_flame.stepPilot(getLiveOverhaulContext(world, QUIET), world.players[0]);
      return !mine.active;
    };
    expect(cut(-1_572, false), 'no wall').toBe(true);
    expect(cut(-1_572), 'the wall is hit first').toBe(false);
    expect(cut(1_200), 'in front of the wall').toBe(true);
  });

  it('Bunker Buster bursts once when a Counter-Battery pulse kills a fractured enemy', () => {
    const world = makeWorld(fam(LANCE, 3) | fam(BACKDRAFT, 2));
    const burning = spawnEnemy(world, PLAYER_X_PX + 80, PLAYER_Y_PX, 'air', 1);
    burning.burnTicks = 60;
    spawnEnemy(world, PLAYER_X_PX - 80, PLAYER_Y_PX, 'air', 1);
    step(world, FIRE);
    expect(fireballs(world)).toEqual([{ x: (PLAYER_X_PX + 80) * PX, y: PLAYER_Y_PX * PX }]);
  });

  it('Aegis Flak Ring: 6 shields at 56 px around pilot, midpoint-wider with partner, JAMs touching hardpoints & stage foes', () => {
    const world = makeWorld(fam(BACKDRAFT, 3), 6, 'wpn_spread');
    const p2 = world.players[1];
    const parkPartner = (dxPx: number) => {
      p2.x = p2.prevX = fxFromInt(PLAYER_X_PX + dxPx);
      p2.y = p2.prevY = fxFromInt(PLAYER_Y_PX);
    };
    parkPartner(150);
    step(world, FIRE, 0, 40);
    let ring = orbiters(world);
    expect(ring).toHaveLength(6);
    const p = world.players[0];
    const dist = (s: PlayerShotSlot, cx: number, cy: number) => Math.round(Math.hypot(s.x - cx, s.y - cy) / PX);
    expect(ring.every((s) => s.orbitCenterPilot === ORBIT_CENTER.OWNER)).toBe(true);
    for (const s of ring) expect(dist(s, p.x, p.y)).toBe(56);

    parkPartner(60);
    step(world, FIRE);
    ring = orbiters(world);
    expect(ring.every((s) => s.orbitCenterPilot === ORBIT_CENTER.MIDPOINT)).toBe(true);
    const mx = (p.x + p2.x) / 2;
    const my = (p.y + p2.y) / 2;
    for (const s of ring) expect(dist(s, mx, my)).toBe(56 + 30);

    // Hardpoint JAM + core immunity.
    const wJam = makeWorld(fam(BACKDRAFT, 3));
    step(wJam, FIRE);
    const ctx = getLiveOverhaulContext(wJam, QUIET);
    const cutter = orbiters(wJam)[0]!;
    cutter.orbitAngVelAng = 0;
    cutter.orbitAngleAng = 0;
    const gun = bossPart(wJam, PLAYER_X_PX + 56, PLAYER_Y_PX);
    const core = bossPart(wJam, PLAYER_X_PX + 56, PLAYER_Y_PX);
    wJam.boss.coreUids.push(core.uid);
    wJam.boss.coreUid = core.uid;
    const tick = wJam.tick;
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, wJam.players[0]);
    expect(gun.jamUntilTick).toBe(tick + 15);
    expect(gun.jamImmuneUntilTick).toBe(tick + 135);
    expect(enemyJammedAt(core, wJam.tick)).toBe(false);
  });

  it('N14-2: exported interceptBackdraft handles Rank I burst, Rank II reflection/mine-cut, and returns false when BASTION is unowned', () => {
    // Rank 0 (no BASTION): returns false without mutating ordnance.
    const w0 = makeWorld(fam(LANCE, 1), 1);
    const shot0 = volleyAt(w0, FIRE)[0]! as V07ShotSlotView;
    const b0 = spawnOrdnance(w0, PLAYER_X_PX, PLAYER_Y_PX - 60, 'missile');
    expect(interceptBackdraft(getLiveOverhaulContext(w0, QUIET), w0.players[0], b0, shot0)).toBe(false);
    expect(b0.active).toBe(true);

    // Rank I: cuts missile and triggers 24 px air burst inside shot wall.
    const w1 = makeWorld(fam(BACKDRAFT, 1), 1);
    const shot1 = volleyAt(w1, FIRE)[0]! as V07ShotSlotView;
    const b1 = spawnOrdnance(w1, PLAYER_X_PX, PLAYER_Y_PX - 60, 'missile');
    const air1 = spawnEnemy(w1, PLAYER_X_PX + 12, PLAYER_Y_PX - 60, 'air', 2_000_000, 4);
    expect(interceptBackdraft(getLiveOverhaulContext(w1, QUIET), w1.players[0], b1, shot1)).toBe(true);
    expect(b1.active).toBe(false);
    expect(air1.maxHpSub - air1.hpSub).toBe(Math.trunc((tierTotal(1) * 5_000) / BPS_ONE));

    // Rank II: reflects missile (capped to shot wall) and cuts+bursts mines.
    const w2 = makeWorld(fam(BACKDRAFT, 2), 1);
    const shot2 = volleyAt(w2, FIRE)[0]! as V07ShotSlotView;
    const launcher = spawnEnemy(w2, PLAYER_X_PX, PLAYER_Y_PX - 120, 'air', 2_000_000, 4);
    const b2 = spawnOrdnance(w2, PLAYER_X_PX, PLAYER_Y_PX - 60, 'missile', launcher.uid);
    expect(interceptBackdraft(getLiveOverhaulContext(w2, QUIET), w2.players[0], b2, shot2)).toBe(true);
    expect(b2.active).toBe(false);
    const reflected = liveShots(w2).filter((s) => s.genDepth > 0);
    expect(reflected).toHaveLength(1);
    expect(reflected[0]!.damageSub).toBe(tierTotal(1));

    const mine = spawnOrdnance(w2, PLAYER_X_PX, PLAYER_Y_PX - 60, 'mine');
    const air2 = spawnEnemy(w2, PLAYER_X_PX - 12, PLAYER_Y_PX - 60, 'air', 2_000_000, 4);
    expect(interceptBackdraft(getLiveOverhaulContext(w2, QUIET), w2.players[0], mine, shot2)).toBe(true);
    expect(mine.active).toBe(false);
    expect(air2.maxHpSub - air2.hpSub).toBe(Math.trunc((tierTotal(1) * 5_000) / BPS_ONE));
  });

  it('N14-4: Aegis Flak Ring refreshes expiry while firing without breaking 20 t rearm and updates shield damage on weapon level-up', () => {
    const world = makeWorld(fam(BACKDRAFT, 3), 1);
    const p = world.players[0];
    // Fire past the 600-tick initial lifetime: all 6 shields stay live continuously (never despawn simultaneously at 10 s).
    step(world, FIRE, 0, 650);
    const ring = orbiters(world);
    expect(ring).toHaveLength(6);
    const lv1ShieldDmg = Math.trunc((tierTotal(1) * 1_500) / BPS_ONE);
    for (const o of ring) {
      expect(o.ageTicks, 'ageTicks preserved across refreshes').toBeGreaterThan(600);
      expect(o.maxAgeTicks).toBeGreaterThan(o.ageTicks);
      expect(o.damageSub).toBe(lv1ShieldDmg);
    }

    // 20-tick rearm works even after repeated refreshes.
    const ctx = getLiveOverhaulContext(world, QUIET);
    const shield = ring[0]!;
    for (let i = 1; i < ring.length; i++) ring[i]!.active = false;
    shield.orbitAngVelAng = 0;
    shield.orbitAngleAng = 0;
    const foe = spawnEnemy(world, PLAYER_X_PX + 56, PLAYER_Y_PX, 'air', 2_000_000, 12);
    // Align to a rearm tick (`(ageTicks - 1) % 20 === 0` after increment), then run 20 more ticks.
    shield.ageTicks = 600;
    shield.maxAgeTicks = 1_200;
    shield.hitUids.length = 0;
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, p);
    expect(foe.maxHpSub - foe.hpSub).toBe(lv1ShieldDmg);
    for (let t = 0; t < 19; t++) WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, p);
    expect(foe.maxHpSub - foe.hpSub).toBe(lv1ShieldDmg);
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, p);
    expect(foe.maxHpSub - foe.hpSub).toBe(2 * lv1ShieldDmg);

    // Leveling up immediately updates live shield damage to the new tier without respawning shields.
    p.weaponLevel = 6;
    const lv6ShieldDmg = Math.trunc((tierTotal(6) * 1_500) / BPS_ONE);
    expect(lv6ShieldDmg).toBeGreaterThan(lv1ShieldDmg);
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, p);
    expect(shield.damageSub).toBe(lv6ShieldDmg);

    // Stopping fire lets shields expire after 600 ticks.
    const wExpire = makeWorld(fam(BACKDRAFT, 3), 6);
    step(wExpire, FIRE, 0, 1);
    expect(orbiters(wExpire)).toHaveLength(6);
    step(wExpire, 0, 0, 601);
    expect(orbiters(wExpire)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band, calibration model, D-022 wall clip, determinism          */
/* ------------------------------------------------------------------ */

interface BossProbe {
  level?: WeaponLevel;
  aheadPx: number;
  offPx?: number;
  radiusPx?: number;
  input: (t: number) => number;
  warmTicks?: number;
  measureTicks?: number;
}

function bossDamageAt(mask: number, probe: BossProbe): number {
  const { level = 6, aheadPx, offPx = 0, radiusPx = 20, input, warmTicks = 60, measureTicks = 300 } = probe;
  const world = makeWorld(mask, level);
  const p = world.players[0];
  const part = world.pools.enemies[allocEnemy(world)]! as EnemySlot;
  part.enemyId = 'enemy_scout_fighter';
  part.layer = 'air';
  part.path = 'straight';
  part.radiusFx = fxFromInt(radiusPx);
  part.attackTimers.length = 0;
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  part.shutterOpen = true;
  part.armorBps = 0;
  let measured = 0;
  for (let t = 0; t < warmTicks + measureTicks; t++) {
    part.x = fxFromInt(PLAYER_X_PX + offPx);
    part.y = fxFromInt(PLAYER_Y_PX - aheadPx);
    part.vx = part.vy = 0;
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = fxFromInt(PLAYER_X_PX);
    p.y = fxFromInt(PLAYER_Y_PX);
    step(world, input(t));
    if (t >= warmTicks) measured += 2_000_000_000 - part.hpSub;
  }
  return measured;
}

function withCondition<T>(conditionBps: number, measure: () => T): T {
  const handler = WEAPON_BEHAVIORS.wpn_flame as WeaponBehaviorHandler;
  const previous = handler.bossConditionBps!;
  handler.bossConditionBps = () => conditionBps;
  try {
    return measure();
  } finally {
    handler.bossConditionBps = previous;
  }
}

function endBuilds(): number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let family = 0; family < 3; family++) {
      const card = nextUpgradeInFamily('wpn_flame', family, mask);
      if (card === null || (card.isCapstone && capstoneCount(mask) >= 1)) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, 5);
  return [...out].sort((x, y) => x - y);
}

describe('wpn_flame boss band, D-076/D-077 calibration & D-022 wall clip', () => {
  const geo = { cx: fxFromInt(135), cy: fxFromInt(344), tx: fxFromInt(135), ty: fxFromInt(204), tr: fxFromInt(20) };
  const handler = WEAPON_BEHAVIORS.wpn_flame;

  it('uses native 96–180 px falloff (zero Focus stretch) and models widened Airburst Wall cone, moving cadence & unfocused lean', () => {
    const weapon = TABLES.weapons.wpn_flame;
    const tier = getWeaponTier(weapon, 6);
    const shell = tier.emitters[0]!;
    const single = { ...tier, emitters: [shell] };
    const target = { ...geo, ty: geo.cy - 160 * PX };
    const damage = rangeFalloffDamageSub(weapon.falloff, shell.damageSub, 130 * PX);
    for (const focused of [false, true]) {
      expect(handler.bossVolleyExpectation(TABLES, single, 6, fam(LANCE, 1), target, focused)).toBe(damage * BPS_ONE);
    }
    // Moving cadence bit (variant & 1) scales expectation by ×1.15.
    const baseE = handler.bossVolleyExpectation(TABLES, tier, 6, fam(NAPALM, 1), geo, false, 0, 0);
    const movingE = handler.bossVolleyExpectation(TABLES, tier, 6, fam(NAPALM, 1), geo, false, 0, 1);
    expect(movingE).toBe(Math.trunc((baseE * 11_500) / BPS_ONE));
    // Unfocused strafe lean shifts expectation to match the leaned fan.
    const leanedE = handler.bossVolleyExpectation(TABLES, tier, 6, fam(NAPALM, 1), geo, false, 0, (51 << 1) | 1);
    expect(leanedE).toBeGreaterThan(0);
    expect(leanedE).not.toBe(movingE);
  });

  it('every card adds at least 500 bps and five picks floor at 1.25×–1.30× with a 1.58× maximum peak', () => {
    expect(endBuilds()).toHaveLength(12);
    for (const card of Object.values(WEAPON_UPGRADES)) {
      if (card.weaponId !== 'wpn_flame') continue;
      expect(card.bossFloorDeltaBps, card.id).toBeGreaterThanOrEqual(500);
      expect(card.summary.length).toBeLessThanOrEqual(110);
      expect(card.bossPeakDeltaBps, card.id).toBeGreaterThanOrEqual(card.bossFloorDeltaBps);
    }
    for (let mask = 1; mask <= UPGRADE_MASK_ALL; mask++) {
      if (!isLegalUpgradeMask(mask)) continue;
      const floor = BPS_ONE + declaredBossFloorDeltaBps('wpn_flame', mask);
      const peak = BPS_ONE + declaredBossPeakDeltaBps('wpn_flame', mask);
      expect(floor, `${mask} floor`).toBeGreaterThanOrEqual(BPS_ONE);
      expect(peak, `${mask} peak`).toBeLessThanOrEqual(15_800);
      expect(overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask)).toBe(floor);
      expect(overhaulBossPeakTargetBps(TABLES, 'wpn_flame', mask)).toBe(peak);
    }
  });

  it('FLAK WALL II/III boss condition is instant: focused = peak (10_000), unfocused = floor (0), and blends additively with BARRAGE III', () => {
    const mask = fam(LANCE, 2) | fam(NAPALM, 3);
    const world = makeWorld(mask);
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const part = bossPart(world, 30, 40);
    const swingLance = 800;
    const swingNapalm = 2_500;

    const freeShot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    expect(handler.bossConditionBps!(ctx, p, freeShot, part)).toBe(0);
    expect(overhaulBossConditionDamageSub(ctx, handler, p, freeShot, part, 15_800)).toBe(12_500);

    const focShot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    const cFoc = handler.bossConditionBps!(ctx, p, focShot, part);
    expect(cFoc).toBe(Math.trunc((swingLance * BPS_ONE) / (swingLance + swingNapalm)));
    const tFoc = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, cFoc);
    expect(Math.abs(tFoc - (12_500 + swingLance))).toBeLessThanOrEqual(1);
  });

  it('Rolling Barrage earns 5_000 condition for a Drop Mine on the boss part and 10_000 for a curtain link across it', () => {
    const world = makeWorld(fam(NAPALM, 3) | fam(BACKDRAFT, 2));
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const shot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    const part = bossPart(world, 110, 200);
    part.bossPartId = 'boss_s6_otakebi_wing_fl';
    expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(0);

    // Move right and deploy Drop Mine #1 right onto the part.
    world.players[0].x = world.players[0].prevX = fxFromInt(60);
    for (let t = 0; t < 60; t++) {
      step(world, FOCUS | INPUT_BIT.RIGHT);
      pin(part, world.players[0].x / PX, 200);
    }
    const mine1 = plantedAnchors(world)[0]!;
    expect(mine1).toBeDefined();
    pin(part, mine1.x / PX, mine1.y / PX);
    expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(5_000);

    // Keep moving right 60 t -> Drop Mine #2 links across the midpoint -> 10_000.
    for (let t = 0; t < 60; t++) step(world, FOCUS | INPUT_BIT.RIGHT);
    const anchors = plantedAnchors(world);
    expect(anchors).toHaveLength(2);
    pin(part, Math.trunc((anchors[0]!.x + anchors[1]!.x) / 2) / PX, anchors[0]!.y / PX);
    expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(BPS_ONE);
    expect(handler.bossConditionBps!(ctx, p, shot, bossPart(world, 20, 40))).toBe(0);
  });

  it('ALL 12 legal 5-pick Iron Bastion builds sit strictly inside [1.00×, 1.60×] in BOTH focus states, stationary AND moving/strafing, floor AND peak', () => {
    const builds = endBuilds();
    expect(builds).toHaveLength(12);
    const bareByMode: Record<string, number> = {};
    for (const focused of [false, true]) {
      for (const moveMode of ['still', 'up', 'strafe'] as const) {
        const input = () => {
          const base = focused ? FOCUS : FIRE;
          if (moveMode === 'still') return base;
          if (moveMode === 'up') return base | INPUT_BIT.UP;
          return base | INPUT_BIT.RIGHT;
        };
        bareByMode[`${focused}:${moveMode}`] = bossDamageAt(0, { aheadPx: 90, measureTicks: 600, input });
      }
    }

    for (const mask of builds) {
      for (const [state, cond] of [
        ['floor', 0],
        ['peak', BPS_ONE],
      ] as const) {
        const target = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, cond) / BPS_ONE;
        for (const focused of [false, true]) {
          for (const moveMode of ['still', 'up', 'strafe'] as const) {
            const input = () => {
              const base = focused ? FOCUS : FIRE;
              if (moveMode === 'still') return base;
              if (moveMode === 'up') return base | INPUT_BIT.UP;
              return base | INPUT_BIT.RIGHT;
            };
            const bare = bareByMode[`${focused}:${moveMode}`]!;
            const dealt = withCondition(cond, () => bossDamageAt(mask, { aheadPx: 90, measureTicks: 600, input }));
            const ratio = dealt / bare;
            const tag = `mask=0b${mask.toString(2).padStart(9, '0')} ${state} focused=${focused} ${moveMode}`;
            expect(ratio, `${tag} >= 1.00`).toBeGreaterThanOrEqual(1);
            expect(ratio, `${tag} <= 1.60`).toBeLessThanOrEqual(1.6);
            expect(Math.abs(ratio - target), `${tag} ratio=${ratio.toFixed(4)} vs target=${target}`).toBeLessThan(0.015);
          }
        }
      }
    }

    // R-Astra Major #3 repro cases: holding RIGHT unfocused must NEVER drop below 1.00× or exceed 1.60× across all 12 builds.
    const astraStrafeCases: readonly { readonly label: string; readonly level: WeaponLevel; readonly aheadPx: number; readonly radiusPx: number; readonly offPx: number }[] = [
      { label: 'Lv1 r9 @60px dx0', level: 1, aheadPx: 60, radiusPx: 9, offPx: 0 },
      { label: 'Lv1 r20 @140px dx0', level: 1, aheadPx: 140, radiusPx: 20, offPx: 0 },
      { label: 'Lv6 r9 @140px dx-18', level: 6, aheadPx: 140, radiusPx: 9, offPx: -18 },
    ];
    for (const c of astraStrafeCases) {
      const bare = bossDamageAt(0, {
        level: c.level,
        aheadPx: c.aheadPx,
        radiusPx: c.radiusPx,
        offPx: c.offPx,
        measureTicks: 300,
        input: () => FIRE | INPUT_BIT.RIGHT,
      });
      expect(bare, `bare ${c.label}`).toBeGreaterThan(0);
      for (const mask of builds) {
        const dealt = bossDamageAt(mask, {
          level: c.level,
          aheadPx: c.aheadPx,
          radiusPx: c.radiusPx,
          offPx: c.offPx,
          measureTicks: 300,
          input: () => FIRE | INPUT_BIT.RIGHT,
        });
        const ratio = dealt / bare;
        expect(ratio, `mask=${mask} ${c.label} >= 1.00`).toBeGreaterThanOrEqual(1.0);
        expect(ratio, `mask=${mask} ${c.label} <= 1.60`).toBeLessThanOrEqual(1.6);
      }
    }
  }, 180_000);

  it('D-022 hard range wall clip: craters, Flak Smoke, Drop Mines, Rolling Barrage links, Bunker Buster shrapnel (incl. moving UP), and Counter-Battery reflections deal strictly 0 damage past the originating wall', () => {
    // 1. Craters & Drop Mines never damage past 180 px wall.
    for (const mask of [fam(NAPALM, 1), fam(NAPALM, 2)]) {
      const world = makeWorld(mask, 6);
      const p = world.players[0];
      p.x = p.prevX = fxFromInt(100);
      p.y = p.prevY = fxFromInt(344);
      const air = spawnEnemy(world, 135, 344 - 197, 'air', 2_000_000, 3);
      for (let t = 0; t < 180; t++) {
        step(world, FOCUS | (t % 40 < 20 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT));
        pin(air, p.x / PX, 344 - 197);
      }
      expect(air.maxHpSub - air.hpSub, `mask=${mask} air @197px dmg`).toBe(0);
      expect(air.burnTicks, `mask=${mask} air @197px burn`).toBe(0);
    }

    // 2. Bunker Buster focused kill at 178 px vs ground at 205 px = 0 shrapnel dmg past 180 px wall.
    const wBuster = makeWorld(fam(LANCE, 3), 6);
    const bp = wBuster.players[0];
    bp.y = bp.prevY = fxFromInt(344);
    const victim = spawnEnemy(wBuster, PLAYER_X_PX, 344 - 178, 'air', 1, 4);
    const beyondGround = spawnEnemy(wBuster, PLAYER_X_PX, 344 - 205, 'ground', 2_000_000, 4);
    for (let t = 0; t < 30; t++) {
      step(wBuster, FOCUS);
      if (victim.active) pin(victim, PLAYER_X_PX, 344 - 178);
      pin(beyondGround, PLAYER_X_PX, 344 - 205);
    }
    expect(victim.active).toBe(false);
    expect(beyondGround.maxHpSub - beyondGround.hpSub).toBe(0);
    // Flak Smoke cloud stays strictly inside wallY.
    const wallY = bp.y - getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    for (const c of smokeClouds(wBuster)) expect(c.y - c.radiusFx).toBeGreaterThanOrEqual(wallY);

    // 3. Rolling Barrage mines & curtain links stay strictly inside wallY.
    const wWall = makeWorld(fam(NAPALM, 3), 6);
    const wp = wWall.players[0];
    wp.x = wp.prevX = fxFromInt(80);
    wp.y = wp.prevY = fxFromInt(344);
    step(wWall, FOCUS | INPUT_BIT.RIGHT, 0, 120);
    const anchors = plantedAnchors(wWall);
    expect(anchors.length).toBeGreaterThanOrEqual(2);
    for (const a of anchors) expect(a.y - a.anchorRadiusFx).toBeGreaterThanOrEqual(wallY);
    const midXPx = Math.trunc((anchors[0]!.x + anchors[1]!.x) / 2) / PX;
    const beyondAir = spawnEnemy(wWall, midXPx, 344 - 186, 'air', 2_000_000, 3);
    const beyondGround2 = spawnEnemy(wWall, midXPx, 344 - 186, 'ground', 2_000_000, 3);
    for (let t = 0; t < 45; t++) {
      step(wWall, 0);
      pin(beyondAir, midXPx, 344 - 186);
      pin(beyondGround2, midXPx, 344 - 186);
    }
    expect(beyondAir.maxHpSub - beyondAir.hpSub).toBe(0);
    expect(beyondGround2.maxHpSub - beyondGround2.hpSub).toBe(0);
    expect(beyondAir.burnTicks).toBe(0);
    expect(beyondGround2.burnTicks).toBe(0);

    // 4. R-Astra Major #4 moving-UP repro: Lv 1 mask 199 fired from (135, 344) killing at (135, 201) while holding focused UP ->
    //    originating shot wall stays at 344 - 150 = 194 px, so r4 enemy at (150, 185) (bottom edge 189 < 194) takes 0 damage!
    const wMoveUp = makeWorld(199, 1);
    const upVictim = spawnEnemy(wMoveUp, PLAYER_X_PX, 201, 'air', 1, 4);
    const upBeyond = spawnEnemy(wMoveUp, 150, 185, 'air', 2_000_000, 4);
    // Fire one volley from (135, 344), then keep moving UP focused without firing a second volley.
    step(wMoveUp, FOCUS | INPUT_BIT.UP, 0, 1);
    for (let t = 0; t < 20 && upVictim.active; t++) {
      step(wMoveUp, INPUT_BIT.FOCUS | INPUT_BIT.UP, 0, 1);
      if (upVictim.active) pin(upVictim, PLAYER_X_PX, 201);
      pin(upBeyond, 150, 185);
    }
    expect(upVictim.active, 'victim at (135, 201) was killed by originating volley').toBe(false);
    expect(upBeyond.maxHpSub - upBeyond.hpSub, 'r4 enemy at (150, 185) past originating 194 px wall takes 0 damage').toBe(0);

    // 5. R-Astra Major #5 Counter-Battery reflection wall cap: Lv 1 mask 199 intercepting a missile 80 px ahead
    //    vs launcher 200 px ahead -> reflected shot caps at 150 px wall and deals 0 damage to the launcher!
    const wReflect = makeWorld(199, 1);
    const farLauncher = spawnEnemy(wReflect, PLAYER_X_PX, PLAYER_Y_PX - 200, 'air', 2_000_000, 8);
    const nearMissile = spawnOrdnance(wReflect, PLAYER_X_PX, PLAYER_Y_PX - 80, 'missile', farLauncher.uid);
    step(wReflect, FIRE, 0, 1);
    expect(nearMissile.active, 'missile 80 px ahead was intercepted').toBe(false);
    for (let t = 0; t < 40; t++) {
      step(wReflect, 0, 0, 1);
      pin(farLauncher, PLAYER_X_PX, PLAYER_Y_PX - 200);
    }
    expect(farLauncher.maxHpSub - farLauncher.hpSub, 'launcher 200 px ahead takes 0 reflected damage').toBe(0);

    // Launcher strictly inside the 150 px wall (e.g. 120 px ahead) still takes reflected damage.
    const wReflectNear = makeWorld(199, 1);
    const nearLauncher = spawnEnemy(wReflectNear, PLAYER_X_PX, PLAYER_Y_PX - 120, 'air', 2_000_000, 8);
    spawnOrdnance(wReflectNear, PLAYER_X_PX, PLAYER_Y_PX - 80, 'missile', nearLauncher.uid);
    step(wReflectNear, FIRE, 0, 1);
    for (let t = 0; t < 20; t++) {
      step(wReflectNear, 0, 0, 1);
      pin(nearLauncher, PLAYER_X_PX, PLAYER_Y_PX - 120);
    }
    expect(nearLauncher.maxHpSub - nearLauncher.hpSub, 'launcher inside 150 px wall takes reflected damage').toBeGreaterThan(0);

    // 6. O04-2 (D-098): Retreating in a non-scrolling arena moves a merged crater down to the new (x, y) so it never
    //    lingers burning/JAMming past the retreated D-098 wall.
    const wRetreat = makeWorld(fam(NAPALM, 1), 6);
    const rp = wRetreat.players[0];
    rp.x = rp.prevX = fxFromInt(PLAYER_X_PX);
    rp.y = rp.prevY = fxFromInt(324); // wallY = 144 px, crater center = 172 px (reaches 144..200 px)
    step(wRetreat, FIRE, 0, 1);
    expect(napalmPatches(wRetreat)).toHaveLength(1);
    expect(napalmPatches(wRetreat)[0]!.y).toBe(fxFromInt(172));
    // Wait out the 20 t crater cooldown, retreat 20 px down (new wallY = 164 px, new crater center = 192 px, within 28 px -> merges!).
    step(wRetreat, 0, 0, 20);
    rp.y = rp.prevY = fxFromInt(344);
    step(wRetreat, FIRE, 0, 1);
    const retreatedPatches = napalmPatches(wRetreat);
    expect(retreatedPatches).toHaveLength(1);
    expect(retreatedPatches[0]!.y).toBe(fxFromInt(192));
    expect(retreatedPatches[0]!.y - retreatedPatches[0]!.radiusFx).toBeGreaterThanOrEqual(fxFromInt(164));
    // Enemy at y=155 (r4 -> bottom edge 159 < 164 wall, inside old 144..200 crater) takes 0 burn & 0 JAM.
    const pastRetreatGround = spawnEnemy(wRetreat, PLAYER_X_PX, 155, 'ground', 2_000_000, 4);
    const pastRetreatAir = spawnEnemy(wRetreat, PLAYER_X_PX, 155, 'air', 2_000_000, 4);
    step(wRetreat, 0, 0, 2);
    expect(pastRetreatGround.burnTicks).toBe(0);
    expect(enemyJammedAt(pastRetreatGround, wRetreat.tick)).toBe(false);
    expect(pastRetreatAir.burnTicks).toBe(0);

    // 7. O04-3 + N14-3: Phantom-Echo-aware tierWallY clips Bunker Buster burn-kill shrapnel to Echo's wall even when
    //    the plane moves far above the Echo.
    const wEcho = makeWorld(fam(LANCE, 3), 6);
    const ep = wEcho.players[0];
    ep.echoTicks = 120;
    ep.echoX = fxFromInt(PLAYER_X_PX);
    ep.echoY = fxFromInt(344); // Echo wallY = 164 px
    ep.x = ep.prevX = fxFromInt(PLAYER_X_PX);
    ep.y = ep.prevY = fxFromInt(200); // Plane wallY would be 20 px if Echo were ignored
    const echoVictim = spawnEnemy(wEcho, PLAYER_X_PX, 170, 'air', 1, 4);
    echoVictim.burnTicks = 60;
    echoVictim.burnDpsSub = 600;
    echoVictim.burnPilot = 0;
    const pastEchoWall = spawnEnemy(wEcho, PLAYER_X_PX, 155, 'air', 2_000_000, 4); // bottom edge 159 < 164
    const insideEchoWall = spawnEnemy(wEcho, PLAYER_X_PX + 20, 170, 'air', 2_000_000, 4); // bottom edge 174 >= 164
    step(wEcho, 0, 0, 1);
    expect(echoVictim.active).toBe(false);
    expect(pastEchoWall.maxHpSub - pastEchoWall.hpSub, 'shrapnel clipped to Phantom Echo wall').toBe(0);
    expect(insideEchoWall.maxHpSub - insideEchoWall.hpSub, 'enemy inside Echo wall still hit').toBeGreaterThan(0);

    // 8. O04-3 + N14-3: Retreating below deployed Drop Mines / Rolling Barrage links preserves mine pulse burn and
    //    link burn/pulse damage, while advancing above them never leaks damage past the mines' originating wall.
    const wMineRetreat = makeWorld(fam(NAPALM, 3), 6);
    const mp = wMineRetreat.players[0];
    mp.x = mp.prevX = fxFromInt(70);
    mp.y = mp.prevY = fxFromInt(320); // deploy wallY = 140 px, mines at y = 164 px (radius 24 px)
    step(wMineRetreat, FOCUS | INPUT_BIT.RIGHT, 0, 120);
    const deployedMines = plantedAnchors(wMineRetreat).sort((a, b) => a.spawnedTick - b.spawnedTick);
    expect(deployedMines).toHaveLength(2);
    const [mA, mB] = deployedMines as [PlayerShotSlot, PlayerShotSlot];
    for (const h of napalmPatches(wMineRetreat)) h.active = false;
    // Retreat plane down to y = 390 (current tierWallY = 210 px > mine y 164 px).
    mp.y = mp.prevY = fxFromInt(390);
    const onMine = spawnEnemy(wMineRetreat, mA.x / PX, mA.y / PX, 'air', 2_000_000, 4);
    const onLink = spawnEnemy(wMineRetreat, Math.trunc((mA.x + mB.x) / 2) / PX, mA.y / PX, 'air', 2_000_000, 4);
    wMineRetreat.tick += (15 - (wMineRetreat.tick % 15)) % 15;
    const mCtx = getLiveOverhaulContext(wMineRetreat, QUIET);
    WEAPON_BEHAVIORS.wpn_flame.onAnchorPulse!(mCtx, mp, mA as V07ShotSlotView);
    WEAPON_BEHAVIORS.wpn_flame.stepPilot(mCtx, mp);
    expect(onMine.burnTicks, 'mine pulse still burns after retreating').toBeGreaterThan(0);
    expect(onLink.burnTicks, 'Rolling Barrage link still burns after retreating').toBeGreaterThan(0);
    expect(onLink.maxHpSub - onLink.hpSub, 'Rolling Barrage link still pulses damage after retreating').toBe(mA.damageSub);

    // Advancing plane above the mines (y = 200) still clips link & mine pulse burn to the mines' own wall (164 - 24 = 140 px).
    mp.y = mp.prevY = fxFromInt(200);
    const aboveMineWall = spawnEnemy(wMineRetreat, Math.trunc((mA.x + mB.x) / 2) / PX, 134, 'air', 2_000_000, 4); // bottom edge 138 < 140
    WEAPON_BEHAVIORS.wpn_flame.onAnchorPulse!(mCtx, mp, mA as V07ShotSlotView);
    WEAPON_BEHAVIORS.wpn_flame.stepPilot(mCtx, mp);
    expect(aboveMineWall.burnTicks).toBe(0);
    expect(aboveMineWall.maxHpSub - aboveMineWall.hpSub).toBe(0);
  });

  it('Bunker Buster holds the last calibrated boss scale beyond the 232 px padded edge', () => {
    const world = makeWorld(fam(LANCE, 3));
    const shot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    const part = spawnEnemy(world, PLAYER_X_PX, 20, 'air', 2_000_000, 20);
    part.bossPartId = 'boss_s1_colossus_turret_fl';
    const scaleAt = (dist: number): number => {
      part.y = shot.originY - fxFromInt(dist);
      return overhaulBossHitScaleBps(TABLES, WEAPON_BEHAVIORS.wpn_flame, world.players[0], shot, part, true);
    };
    const edge = scaleAt(232);
    const peak = overhaulBossPeakTargetBps(TABLES, 'wpn_flame', shot.upgradeMask);
    expect(edge).toBe(peak);
    for (let dist = 250; dist >= 232; dist--) {
      expect(scaleAt(dist), String(dist)).toBe(edge);
    }
    for (let dist = 231; dist >= 220; dist--) {
      const scale = scaleAt(dist);
      expect(scale, String(dist)).toBeGreaterThanOrEqual(peak);
      expect(scale, String(dist)).toBeLessThanOrEqual(peak * 4);
    }
  });

  it('every card id resolves to the flame weapon and grammar order', () => {
    expect(WEAPON_UPGRADES.wu_flame_lance_1.familyIndex).toBe(0);
    expect(WEAPON_UPGRADES.wu_flame_napalm_1.familyIndex).toBe(1);
    expect(WEAPON_UPGRADES.wu_flame_backdraft_1.familyIndex).toBe(2);
  });
});

describe('wpn_flame determinism', () => {
  function run(): number[] {
    const world = makeWorld(fam(LANCE, 2) | fam(NAPALM, 3), 6, 'wpn_flame', fam(BACKDRAFT, 2) | fam(LANCE, 3));
    world.players[1].x = world.players[1].prevX = fxFromInt(PLAYER_X_PX + 50);
    world.players[1].y = world.players[1].prevY = fxFromInt(PLAYER_Y_PX);
    const launcher = spawnEnemy(world, 60, 80, 'air', 500_000);
    spawnEnemy(world, 140, 120, 'ground', 500_000);
    spawnEnemy(world, 200, 90, 'air', 500_000);
    const hashes: number[] = [];
    for (let t = 0; t < 420; t++) {
      if (t % 30 === 0) spawnOrdnance(world, 120 + (t % 60), 200, t % 90 === 0 ? 'mine' : 'missile', launcher.uid);
      const phase = (t >> 5) & 3;
      const p1 = phase === 0 ? FOCUS | INPUT_BIT.RIGHT : phase === 1 ? FIRE | INPUT_BIT.LEFT : phase === 2 ? FIRE | INPUT_BIT.UP : FOCUS;
      const p2 = phase === 3 ? FOCUS | INPUT_BIT.RIGHT : FIRE | INPUT_BIT.LEFT;
      step(world, p1, p2);
      if (t % 60 === 59) hashes.push(computeStateHash(world));
    }
    return hashes;
  }

  it('two identical runs hash identically', () => {
    const a = run();
    expect(a).toHaveLength(7);
    expect(run()).toEqual(a);
  });
});

describe('wpn_flame — a solo death and solid walls', () => {
  it('an unshielded solo death retires every Drop Mine and Flak Ring shield on the respawn tick', () => {
    const world = makeWorld(fam(NAPALM, 2) | fam(BACKDRAFT, 3));
    const p = world.players[0];
    p.iFrames = 100_000;
    for (let t = 0; t < 240 && plantedAnchors(world).length < 2; t++) step(world, FIRE | (t % 40 < 20 ? INPUT_BIT.LEFT : INPUT_BIT.RIGHT));
    expect(plantedAnchors(world).length).toBeGreaterThanOrEqual(2);
    expect(orbiters(world).length).toBeGreaterThan(0);
    Object.assign(p, { lives: 3, bombs: 0, shieldCharges: 0, iFrames: 0 });
    const killer = spawnOrdnance(world, 0, 0, 'none');
    killer.x = p.x;
    killer.y = p.y;
    step(world, 0);
    expect([p.status, p.lives]).toEqual(['Alive', 2]);
    expect([plantedAnchors(world).length, orbiters(world).length]).toEqual([0, 0]);
  });

  it('Flak Screen shells never cut a mine behind a live solid wall; a warning wall and a round in front of it are no cover', () => {
    const cut = (telegraphTicks: number, mineYPx: number): boolean => {
      const world = makeWorld(fam(BACKDRAFT, 1));
      // The first live tick opens the segment, which clears every stage-owned wall.
      step(world, 0);
      world.players[0].overhaulRegs[6] = 10_000; // No BASTION pulse: only shell contact may cut.
      const mine = spawnOrdnance(world, PLAYER_X_PX, mineYPx, 'mine');
      const wall = world.pools.hazards[allocHazard(world)]!;
      Object.assign(wall, {
        kind: 'solid_wall', shape: 'rect', x: PLAYER_X_PX * PX, y: (PLAYER_Y_PX - 60) * PX, halfWFx: 60 * PX, halfHFx: 3 * PX,
        vx: 0, telegraphTicks, remainingTicks: 10_000, maxTicks: 10_000, ownerUid: -1,
      });
      for (let t = 0; t < 40 && mine.active; t++) step(world, FIRE);
      return !mine.active;
    };
    expect(cut(0, PLAYER_Y_PX - 80), 'behind the live wall').toBe(false);
    expect(cut(10_000, PLAYER_Y_PX - 80), 'wall still telegraphing').toBe(true);
    expect(cut(0, PLAYER_Y_PX - 40), 'in front of the wall').toBe(true);
  });
});
