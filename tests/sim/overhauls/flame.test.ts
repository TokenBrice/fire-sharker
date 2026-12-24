/**
 * Overhauls v4 — HG-9 Torch Bulwark (`wpn_flame`) Overhauls (docs/plans/overhauls-v4.md §3 on the v3 cards of
 * docs/plans/overhauls-v3.md §4), driven through the real `stepWorld` on a quiet Core S1 (no stage events):
 *
 *   LANCE     Jet Lance (focused cone / reach / pierce; unfocused = bare) · Heat Build +25% ramp that cools one step per
 *             60 t unfocused (a short release costs nothing), kept through Afterburner dashes and Strafe Rails, no
 *             unfocused cost · White Heat +200%, ignition, fireball bursts and their chain cap · heat is the boss
 *             condition (floor → peak).
 *   NAPALM    Scorched Earth 240 t / 28 px patches JAM ground (never air, never a boss core), full reach · Slag
 *             Anchors (12 t still or focused, sticks to the first unit in the jet, ×2 pulse; a slow focused strafe lays
 *             a trail) · Firewall links (50% slow field, air and ground ignition) and the walled-boss condition.
 *   BACKDRAFT Ordnance Cutter (thermal pulse, cut on touch + 24 px air burst) · Return to Sender (full-volley reflect + mine burst) ·
 *             Thermal Aegis Ring (56 px, JAM on touch, partner midpoint, ring-on-boss condition), full cone.
 *   Floor / peak boss band of every end build in both FOCUS states (floor ≥ 1.00×), `bossVolleyExpectation` (no cost
 *   left to model), condition blend, a downed pilot's heat / plant hold reset, two-run determinism.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId, type WeaponLevel } from '@content/types';
import { UPGRADE_MASK_ALL, WEAPON_UPGRADES, capstoneCount, declaredBossFloorDeltaBps, declaredBossPeakDeltaBps, isLegalUpgradeMask, nextUpgradeInFamily } from '@content/weaponUpgrades';
import { BPS_ONE, FX_SCALE } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents } from '@sim/state/events';
import {
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  enemyJammedAt,
  type EnemyBulletSlot,
  type EnemySlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type WorldState } from '@sim/state/world';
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
import { overhaulBossConditionDamageSub, overhaulBossFloorTargetBps, overhaulBossHitScaleBps, overhaulBossPeakTargetBps, overhaulBossTargetBps, rangeFalloffDamageSub } from '@sim/systems/weapons/shared';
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
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });
const TABLES: V07WeaponTables = QUIET;

/** LANCE heat steps a shot carries: the sim stamps heat as its condition level (`heat × 10_000 / maxHeat`). */
function heatOf(shot: PlayerShotSlot, maxHeat: number): number {
  return Math.ceil((shot.conditionBps * maxHeat) / BPS_ONE);
}
/** Stamps `steps` heat (of `maxHeat`) on `shot` exactly as the LANCE fire path does. */
function setHeat(shot: PlayerShotSlot, steps: number, maxHeat: number): void {
  shot.conditionBps = maxHeat === 0 ? 0 : Math.trunc((steps * BPS_ONE) / maxHeat);
}

/** Cumulative family ranks I..`rank` of family `fi` (0 LANCE, 1 NAPALM, 2 BACKDRAFT). */
const fam = (fi: number, rank: number): number => ((1 << rank) - 1) << (fi * 3);
const LANCE = 0;
const NAPALM = 1;
const BACKDRAFT = 2;
const PX = FX_SCALE;
const PLAYER_X_PX = 135;
const PLAYER_Y_PX = 346;
const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
/** Torch registers (`src/sim/systems/weapons/flame.ts`): heat steps, heat phase, plant-hold ticks. */
const REG_HEAT = 2;
const REG_HEAT_PHASE = 3;
const REG_PLANT_HOLD = 4;

function makeWorld(mask: number, level: WeaponLevel = 6, partner: WeaponId | null = null, partnerMask = 0): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flame', partner], startWeaponLevel: level, registry: QUIET });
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

/* ------------------------------------------------------------------ */
/* LANCE (FOCUS)                                                       */
/* ------------------------------------------------------------------ */

describe('wpn_flame LANCE — Jet Lance / Heat Build', () => {
  const sig = (shots: PlayerShotSlot[]) => shots.map((s) => [s.x, s.vx, s.vy, s.damageSub, s.pierceRemaining, s.maxAgeTicks, s.rangeFx, s.hardRangeCapFx].join(',')).sort();

  it('Shaped Charge: unfocused fire is the bare volley; focused fire halves the cone and adds +1 pierce with ZERO range extension (hard-capped <= 180 px)', () => {
    const bare = volleyAt(makeWorld(0), FIRE);
    expect(sig(volleyAt(makeWorld(fam(LANCE, 1)), FIRE))).toEqual(sig(bare));
    const bareFocused = volleyAt(makeWorld(0), FOCUS);
    expect(sig(bareFocused)).toEqual(sig(bare));

    const jet = volleyAt(makeWorld(fam(LANCE, 1)), FOCUS);
    expect(jet).toHaveLength(bare.length);
    const width = (shots: PlayerShotSlot[]) => Math.max(...shots.map((s) => Math.abs(s.vx)));
    expect(width(jet)).toBeLessThan(width(bare) * 0.6);
    expect(width(jet)).toBeGreaterThan(width(bare) * 0.4);
    const cap = bare[0]!.hardRangeCapFx;
    expect(cap).toBe(180 * PX);
    for (const s of jet) {
      expect(s.hardRangeCapFx).toBe(cap);
      expect(s.rangeFx).toBe(cap);
      expect(s.pierceRemaining).toBe(bare[0]!.pierceRemaining + 1);
      expect(s.maxAgeTicks * 2_560).toBeGreaterThanOrEqual(s.hardRangeCapFx - 2_560);
    }
    // Live: even with all 3 BREACH ranks and Focus held, zero damage lands past the 180 px wall.
    const beyond = bossDamageAt(fam(LANCE, 3), { aheadPx: 215, radiusPx: 20, input: () => FOCUS });
    expect(beyond).toBe(0);
  });

  it('Jet Lance and Sabot Core add one pierce each on focused primaries', () => {
    const world = makeWorld(fam(LANCE, 1));
    installPilotModules(world.players[0], ['sys_tac_sabot_core'], QUIET);
    const bare = volleyAt(makeWorld(0), FIRE);
    const jet = volleyAt(world, FOCUS);
    expect(jet.map((s) => s.pierceRemaining)).toEqual(bare.map((s) => s.pierceRemaining + 2));
  });

  it('Shaped Charge strips 35% of ordinary stage armor at any focused range inside the cap, never on guarded cores', () => {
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
      expect(hit(rank, FOCUS, 96 * PX)).toBe(7_400);
      const far = hit(rank, FOCUS, 160 * PX, null, 0);
      expect(far).toBeGreaterThan(0);
      expect(hit(rank, FOCUS, 160 * PX)).toBeCloseTo(far * 0.74, -1);
      expect(hit(rank, FIRE, 96 * PX)).toBe(6_000);
    }
    expect(hit(0, FOCUS, 96 * PX)).toBe(6_000);
    const unarmored = hit(1, FOCUS, 96 * PX, 'part', 0);
    expect(unarmored).toBeGreaterThan(0);
    expect(hit(1, FOCUS, 96 * PX, 'part')).toBeCloseTo(unarmored * 0.6, -1);
    expect(hit(1, FOCUS, 96 * PX, 'core')).toBeCloseTo(unarmored * 0.25, -1);
  });

  it('Heat Build keeps the Jet Lance geometry (no Pressure reach or pierce): the cone, reach and pierce never grow with heat', () => {
    const jet = volleyAt(makeWorld(fam(LANCE, 1)), FOCUS);
    const world = makeWorld(fam(LANCE, 2));
    step(world, FOCUS, 0, 200);
    const hot = volleyAt(world, FOCUS);
    expect(heatOf(hot[0]!, 4)).toBe(4);
    expect(sig(hot)).toEqual(sig(jet));
    const capstone = makeWorld(fam(LANCE, 3));
    step(capstone, FOCUS, 0, 300);
    const white = volleyAt(capstone, FOCUS);
    expect(heatOf(white[0]!, 8)).toBe(8);
    expect(sig(white)).toEqual(sig(jet));
  });

  it('Heat Build: every 30 t of held Focus stamps one more heat step on the jet (max 4); each 60 t unfocused cools one', () => {
    const world = makeWorld(fam(LANCE, 2));
    const heat = (shots: PlayerShotSlot[]) => [...new Set(shots.map((s) => heatOf(s, 4)))];
    expect(heat(volleyAt(world, FOCUS))).toEqual([0]);
    step(world, FOCUS, 0, 28);
    expect(heat(volleyAt(world, FOCUS))).toEqual([1]);
    expect(world.players[0].focusHeldTicks).toBe(30);
    step(world, FOCUS, 0, 29);
    expect(heat(volleyAt(world, FOCUS))).toEqual([2]);
    step(world, FOCUS, 0, 200);
    expect(heat(volleyAt(world, FOCUS))).toEqual([4]);
    // Releasing FOCUS no longer dumps heat: unfocused jets carry it, and it cools one step per 60 t unfocused.
    expect(heat(volleyAt(world, FIRE))).toEqual([4]);
    step(world, FIRE, 0, 58);
    expect(world.players[0].overhaulRegs[REG_HEAT]).toBe(4);
    expect(heat(volleyAt(world, FIRE))).toEqual([3]);
    step(world, 0, 0, 59);
    expect(heat(volleyAt(world, FIRE))).toEqual([2]);
    // Focus again: the net counter (cooling progress −59 → 0 after the cool) climbs from where heat was.
    expect(heat(volleyAt(world, FOCUS))).toEqual([2]);
    step(world, FOCUS, 0, 28);
    expect(heat(volleyAt(world, FOCUS))).toEqual([3]);
    // A long release cools all the way to 0 and stays there.
    step(world, FIRE, 0, 400);
    expect(heat(volleyAt(world, FIRE))).toEqual([0]);
    expect(world.players[0].overhaulRegs[REG_HEAT]).toBe(0);
    // Jet Lance alone never builds heat.
    const jet = makeWorld(fam(LANCE, 1));
    step(jet, FOCUS, 0, 200);
    expect(heat(volleyAt(jet, FOCUS))).toEqual([0]);
  });

  it('heat is stamped at fire time: a jet in flight keeps its heat after FOCUS is released', () => {
    const world = makeWorld(fam(LANCE, 2));
    step(world, FOCUS, 0, 200);
    const hot = volleyAt(world, FOCUS);
    step(world, 0);
    expect(world.players[0].focusHeldTicks).toBe(0);
    for (const s of hot) {
      expect(s.active).toBe(true);
      expect(heatOf(s, 4)).toBe(4);
    }
  });

  it('heat adds +25% per step vs non-boss targets (+100% at full Heat Build heat); boss parts follow the calibrated ramp', () => {
    const world = makeWorld(fam(LANCE, 2));
    const handler = WEAPON_BEHAVIORS.wpn_flame;
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const shot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    const air = spawnEnemy(world, 10, 10, 'air');
    for (const steps of [0, 1, 2, 3, 4]) {
      setHeat(shot, steps, 4);
      expect(handler.hitDamageSub(ctx, p, shot, air, 1_000)).toBe(1_000 + 250 * steps);
    }
    // Children / anchors / orbiters never carry heat.
    shot.genDepth = 1;
    expect(handler.hitDamageSub(ctx, p, shot, air, 1_000)).toBe(1_000);
  });

  it('live: a held-Focus Heat Build jet lands ~2× the Jet Lance damage on a non-boss target once heat is full', () => {
    const dealt = (mask: number): number => {
      const world = makeWorld(mask);
      const target = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 80, 'air', 2_000_000_000, 10);
      let measured = 0;
      for (let t = 0; t < 300; t++) {
        const before = target.hpSub;
        step(world, FOCUS);
        if (t >= 180) measured += before - target.hpSub;
        pin(target, PLAYER_X_PX, PLAYER_Y_PX - 80);
      }
      return measured;
    };
    const ratio = dealt(fam(LANCE, 2)) / dealt(fam(LANCE, 1));
    expect(ratio).toBeGreaterThan(1.95);
    expect(ratio).toBeLessThan(2.05);
  });

  it('no unfocused cost: Heat Build / White Heat jets fired without Focus deal the bare damage, and leftover heat adds to them', () => {
    const dmg = (shots: PlayerShotSlot[]) => shots.map((s) => s.damageSub).sort((a, b) => a - b);
    const bare = volleyAt(makeWorld(0), FIRE);
    for (const mask of [fam(LANCE, 1), fam(LANCE, 2), fam(LANCE, 3)]) {
      expect(dmg(volleyAt(makeWorld(mask), FIRE)), `${mask}`).toEqual(dmg(bare));
      expect(dmg(volleyAt(makeWorld(mask), FOCUS)), `${mask}`).toEqual(dmg(bare));
    }
    // Live: the never-focused Heat Build cone lands exactly the bare cone on a stage target; with heat built first
    // and Focus released, the unfocused cone still burns hotter than bare while the heat cools.
    const dealt = (mask: number, preFocusTicks: number): number => {
      const world = makeWorld(mask);
      step(world, FOCUS, 0, preFocusTicks);
      const target = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 80, 'air', 2_000_000_000, 10);
      let measured = 0;
      for (let t = 0; t < 60; t++) {
        const before = target.hpSub;
        step(world, FIRE);
        measured += before - target.hpSub;
        pin(target, PLAYER_X_PX, PLAYER_Y_PX - 80);
      }
      return measured;
    };
    expect(dealt(fam(LANCE, 2), 0) / dealt(0, 0)).toBeCloseTo(1, 3);
    expect(dealt(fam(LANCE, 2), 200) / dealt(0, 200)).toBeGreaterThan(1.5);
  });

  it('Afterburner: a dash with FOCUS held keeps the heat; a short dash without FOCUS costs nothing (under 30 t)', () => {
    const run = (dashInput: number): { dashed: boolean; heat: number } => {
      const world = makeWorld(fam(LANCE, 3));
      const p = world.players[0];
      installPilotModules(p, ['sys_active_afterburner'], QUIET);
      step(world, FOCUS, 0, 260);
      const x0 = p.x;
      step(world, dashInput | INPUT_BIT.ACTIVE | INPUT_BIT.LEFT);
      const dashed = p.dashTicksRemaining > 0;
      for (let t = 0; t < 10; t++) step(world, dashInput | INPUT_BIT.LEFT);
      expect(p.x).toBeLessThan(x0);
      return { dashed, heat: heatOf(volleyAt(world, FOCUS)[0]!, 8) };
    };
    expect(run(FOCUS)).toEqual({ dashed: true, heat: 8 });
    expect(run(FIRE)).toEqual({ dashed: true, heat: 8 });
  });

  it('White Heat: a 1 s unfocused dodge costs one step and 30 focused ticks rebuild it', () => {
    const world = makeWorld(fam(LANCE, 3));
    const p = world.players[0];
    step(world, FOCUS, 0, 260);
    expect(p.overhaulRegs[REG_HEAT]).toBe(8);
    step(world, FIRE | INPUT_BIT.LEFT, 0, 60);
    expect(p.overhaulRegs[REG_HEAT]).toBe(7);
    step(world, FOCUS, 0, 29);
    expect(p.overhaulRegs[REG_HEAT]).toBe(7);
    step(world, FOCUS);
    expect(p.overhaulRegs[REG_HEAT]).toBe(8);
  });

  it('a Focus tap every 30 t cannot stop the cooling: full White Heat still cools ~1 step per 67 t to 0 and stays there', () => {
    const world = makeWorld(fam(LANCE, 3));
    const regs = world.players[0].overhaulRegs;
    step(world, FOCUS, 0, 260);
    expect(regs[REG_HEAT]).toBe(8);
    const drops: number[] = [];
    let min = 8;
    let maxLate = 0;
    for (let t = 0; t < 1_200; t++) {
      const before = regs[REG_HEAT]!;
      step(world, t % 30 === 29 ? FOCUS : FIRE);
      if (regs[REG_HEAT]! < before) drops.push(t + 1);
      min = Math.min(min, regs[REG_HEAT]!);
      if (t >= 550) maxLate = Math.max(maxLate, regs[REG_HEAT]!);
    }
    // The restart counter held 8/8 forever here (min 8); the net counter loses 27 half-ticks every 30 ticks.
    expect(min).toBe(0);
    expect(maxLate).toBe(0);
    expect(drops).toHaveLength(8);
    expect(drops).toEqual([66, 132, 198, 264, 333, 399, 465, 531]);
    // No banking: 0 heat unfocused never stores cooling credit, so one Focus tick is one tick toward the next step.
    expect(regs[REG_HEAT_PHASE]).toBe(2);
  });

  it('a single unfocused tick costs half a focused tick and carries the remainder across steps', () => {
    const world = makeWorld(fam(LANCE, 2));
    const regs = world.players[0].overhaulRegs;
    step(world, FOCUS, 0, 15);
    expect([regs[REG_HEAT], regs[REG_HEAT_PHASE]]).toEqual([0, 30]);
    step(world, FIRE);
    expect(regs[REG_HEAT_PHASE]).toBe(29);
    let ticks = 0;
    while (regs[REG_HEAT] === 0) {
      step(world, FOCUS);
      ticks += 1;
    }
    // 16 more focused ticks (2 ticks over an unbroken 30 t hold); the restart counter needed a fresh 30.
    expect(ticks).toBe(16);
    expect(regs[REG_HEAT_PHASE]).toBe(1);
    step(world, FIRE);
    expect(regs[REG_HEAT_PHASE]).toBe(0);
    // No banking at full heat: held Focus past the cap stores nothing, so a release starts cooling at once.
    step(world, FOCUS, 0, 200);
    expect([regs[REG_HEAT], regs[REG_HEAT_PHASE]]).toEqual([4, 0]);
    step(world, FIRE, 0, 60);
    expect(regs[REG_HEAT]).toBe(3);
  });

  it('Strafe Rails: a focused full-speed strafe keeps the heat', () => {
    const world = makeWorld(fam(LANCE, 2));
    const p = world.players[0];
    installPilotModules(p, ['sys_focus_strafe_rails'], QUIET);
    step(world, FOCUS, 0, 130);
    for (let t = 0; t < 30; t++) {
      const x0 = p.x;
      step(world, FOCUS | INPUT_BIT.RIGHT | INPUT_BIT.UP);
      // Rails: full (unfocused) speed sideways, no vertical drift — and FOCUS is still held.
      expect(p.x - x0).toBe(p.combatStats.moveSpeedFx);
      expect(p.focused).toBe(true);
    }
    expect(heatOf(volleyAt(world, FOCUS | INPUT_BIT.LEFT)[0]!, 4)).toBe(4);
  });
});

/* ------------------------------------------------------------------ */
/* LANCE III — White Heat                                              */
/* ------------------------------------------------------------------ */

function fireballs(world: WorldState): { x: number; y: number }[] {
  return getEvents(world.events)
    .filter((ev) => ev.type === 'evolution_proc' && ev.kind === 'plasma_burst')
    .map((ev) => ({ x: ev.xFx, y: ev.yFx }));
}

/** Pins every listed enemy in place (they never drift between ticks). */
function holdAll(list: readonly EnemySlot[], xs: readonly number[], ys: readonly number[]): void {
  list.forEach((e, i) => pin(e, xs[i]!, ys[i]!));
}

describe('wpn_flame LANCE III — White Heat', () => {
  it('heat climbs to 8 steps (+200% vs non-boss) over 4 s of unbroken Focus', () => {
    const world = makeWorld(fam(LANCE, 3));
    step(world, FOCUS, 0, 120);
    expect(heatOf(volleyAt(world, FOCUS)[0]!, 8)).toBe(4);
    step(world, FOCUS, 0, 120);
    const full = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    expect(heatOf(full, 8)).toBe(8);
    expect(full.conditionBps).toBe(BPS_ONE);
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const air = spawnEnemy(world, 10, 10, 'air');
    expect(WEAPON_BEHAVIORS.wpn_flame.hitDamageSub(ctx, world.players[0] as unknown as V07PilotWeaponView, full, air, 1_000)).toBe(3_000);
  });

  it('at full heat every LANCE hit ignites its non-boss target; below full heat (or at Heat Build) nothing burns', () => {
    const ignitedAfter = (mask: number, warmup: number): EnemySlot => {
      const world = makeWorld(mask);
      step(world, FOCUS, 0, warmup);
      const target = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 2_000_000_000, 10);
      for (let t = 0; t < 12; t++) {
        step(world, FOCUS);
        pin(target, PLAYER_X_PX, PLAYER_Y_PX - 60);
      }
      return target;
    };
    const lit = ignitedAfter(fam(LANCE, 3), 260);
    expect(lit.burnTicks).toBeGreaterThan(100);
    expect([lit.burnDpsSub, lit.burnPilot]).toEqual([4_800, 0]);
    expect(ignitedAfter(fam(LANCE, 3), 100).burnTicks).toBe(0);
    expect(ignitedAfter(fam(LANCE, 2), 260).burnTicks).toBe(0);
  });

  it('a full-heat jet never burns a boss part', () => {
    const world = makeWorld(fam(LANCE, 3));
    step(world, FOCUS, 0, 260);
    const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
    Object.assign(part, { enemyId: 'enemy_scout_fighter', layer: 'air', path: 'straight', bossPartId: 'boss_s1_colossus_turret_fl', shutterOpen: true, armorBps: 0 });
    part.attackTimers.length = 0;
    part.radiusFx = fxFromInt(20);
    part.hpSub = part.maxHpSub = 2_000_000_000;
    for (let t = 0; t < 20; t++) {
      step(world, FOCUS);
      pin(part, PLAYER_X_PX, PLAYER_Y_PX - 80);
    }
    expect(part.hpSub).toBeLessThan(2_000_000_000);
    expect([part.burnTicks, part.burnDpsSub]).toEqual([0, 0]);
  });

  it('Bunker Buster: a fractured unit the burn finishes detonates 34 px tungsten shrapnel against non-boss air & ground, never boss parts', () => {
    const world = makeWorld(fam(LANCE, 3));
    const xs = [100, 125, 100, 100, 100];
    const ys = [220, 220, 245, 290, 195];
    const victim = spawnEnemy(world, xs[0]!, ys[0]!, 'air', 1);
    victim.burnTicks = 60;
    victim.burnDpsSub = 600;
    victim.burnPilot = 0;
    const nearAir = spawnEnemy(world, xs[1]!, ys[1]!, 'air', 2_000_000);
    const nearGround = spawnEnemy(world, xs[2]!, ys[2]!, 'ground', 2_000_000);
    const farAir = spawnEnemy(world, xs[3]!, ys[3]!, 'air', 2_000_000);
    const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
    Object.assign(part, { enemyId: 'enemy_scout_fighter', layer: 'air', path: 'straight', bossPartId: 'boss_s1_colossus_turret_fl', shutterOpen: true, armorBps: 0, vx: 0, vy: 0 });
    part.attackTimers.length = 0;
    part.radiusFx = fxFromInt(4);
    part.hpSub = part.maxHpSub = 2_000_000;
    const all = [victim, nearAir, nearGround, farAir, part];
    holdAll(all, xs, ys);
    step(world, 0);
    expect(victim.active).toBe(false);
    expect(fireballs(world)).toEqual([{ x: fxFromInt(100), y: fxFromInt(220) }]);
    const expectedBlast = Math.trunc((tierTotal(6) * 5_000) / BPS_ONE);
    expect(nearAir.maxHpSub - nearAir.hpSub).toBe(expectedBlast);
    expect(nearGround.maxHpSub - nearGround.hpSub).toBe(expectedBlast);
    expect(farAir.hpSub).toBe(farAir.maxHpSub);
    expect(part.hpSub).toBe(part.maxHpSub);
  });

  it('Heat Build (rank II) never bursts', () => {
    const world = makeWorld(fam(LANCE, 2));
    const victim = spawnEnemy(world, 100, 100, 'air', 1);
    victim.burnTicks = 60;
    victim.burnDpsSub = 600;
    const near = spawnEnemy(world, 120, 100, 'air', 2_000_000);
    step(world, 0);
    expect(victim.active).toBe(false);
    expect(fireballs(world)).toEqual([]);
    expect(near.hpSub).toBe(near.maxHpSub);
  });

  it('a burning unit the jet kills bursts too, and so does any unit a full-heat jet ignites as it kills', () => {
    const shotKill = (burning: boolean, warmup: number): number => {
      const world = makeWorld(fam(LANCE, 3));
      step(world, FOCUS, 0, warmup);
      const target = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'air', 1, 10);
      if (burning) {
        target.burnTicks = 600;
        target.burnDpsSub = 60;
        target.hpSub = 2_000;
      }
      let bursts = 0;
      for (let t = 0; t < 12 && target.active; t++) {
        step(world, FOCUS);
        bursts += fireballs(world).length;
        if (target.active) pin(target, PLAYER_X_PX, PLAYER_Y_PX - 60);
      }
      expect(target.active).toBe(false);
      return bursts;
    };
    expect(shotKill(true, 0)).toBe(1);
    expect(shotKill(false, 260)).toBe(1);
    expect(shotKill(false, 0)).toBe(0);
  });

  it('burst kills of burning units chain in pool order, capped at 6 fireballs per pilot per tick', () => {
    const world = makeWorld(fam(LANCE, 3));
    const xs: number[] = [];
    const ys: number[] = [];
    const chain: EnemySlot[] = [];
    for (let i = 0; i < 10; i++) {
      xs.push(20 + 25 * i);
      ys.push(220);
      const e = spawnEnemy(world, xs[i]!, 220, 'air', i === 0 ? 1 : 1_000);
      e.burnTicks = 600;
      e.burnDpsSub = 60;
      e.burnPilot = 0;
      chain.push(e);
    }
    holdAll(chain, xs, ys);
    step(world, 0);
    expect(fireballs(world).map((f) => f.x)).toEqual([0, 1, 2, 3, 4, 5].map((i) => fxFromInt(20 + 25 * i)));
    // The 6th fireball still kills unit 6, but the cap stops its burst; units 7..9 survive.
    expect(chain.map((e) => e.active)).toEqual([false, false, false, false, false, false, false, true, true, true]);
    // Non-burning units the fireball kills never chain.
    const cold = makeWorld(fam(LANCE, 3));
    const a = spawnEnemy(cold, 100, 220, 'air', 1);
    a.burnTicks = 60;
    a.burnDpsSub = 600;
    const b = spawnEnemy(cold, 125, 220, 'air', 1_000);
    spawnEnemy(cold, 150, 220, 'air', 1_000);
    step(cold, 0);
    expect([a.active, b.active]).toEqual([false, false]);
    expect(fireballs(cold)).toHaveLength(1);
  });

  it('chain bursts are deterministic: two identical runs hash identically', () => {
    const run = (): number[] => {
      const world = makeWorld(fam(LANCE, 3) | fam(NAPALM, 2));
      const hashes: number[] = [];
      for (let t = 0; t < 360; t++) {
        if (t % 20 === 0) for (let i = 0; i < 4; i++) spawnEnemy(world, 100 + 20 * i, 120 + (t % 40), 'air', 3_000, 6);
        step(world, t % 90 < 80 ? FOCUS | (t & 32 ? INPUT_BIT.LEFT : INPUT_BIT.RIGHT) : FIRE);
        if (t % 60 === 59) hashes.push(computeStateHash(world));
      }
      return hashes;
    };
    const a = run();
    expect(a).toHaveLength(6);
    expect(run()).toEqual(a);
  });
});

/* ------------------------------------------------------------------ */
/* NAPALM (FLIGHT)                                                     */
/* ------------------------------------------------------------------ */

describe('wpn_flame NAPALM — Scorched Earth / Slag Anchors / Firewall', () => {
  it('Scorched Earth: flames leave 240 t, 28 px burning-ground patches that burn both layers and JAM only ground', () => {
    const world = makeWorld(fam(NAPALM, 1));
    const cap = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    step(world, FIRE);
    const p = world.players[0];
    const patches = napalmPatches(world);
    expect(patches).toHaveLength(1);
    expect(patches[0]!.x).toBe(p.x);
    expect(patches[0]!.y).toBe(p.y - cap + fxFromInt(28));
    expect(patches[0]!.maxTicks).toBe(240);
    expect(patches[0]!.radiusFx).toBe(fxFromInt(28));
    const patchCenterYPx = patches[0]!.y / PX;
    const ground = spawnEnemy(world, PLAYER_X_PX, patchCenterYPx, 'ground');
    const air = spawnEnemy(world, PLAYER_X_PX + 2, patchCenterYPx, 'air');
    step(world, 0);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);
    expect(ground.jamScaleBps).toBe(0);
    expect(enemyJammedAt(air, world.tick)).toBe(false);
    expect(ground.burnTicks).toBeGreaterThan(0);
    // Air burn uses a short refresh window (20 t after tick) so brushing a patch never stretches White Heat to 4 s.
    expect(air.burnTicks).toBe(20);
    expect(air.burnTicks).toBeLessThan(ground.burnTicks);
    expect(air.burnDpsSub).toBe(2_400);
    expect(air.hpSub).toBeLessThan(air.maxHpSub);
    // Patches drop every 20 t while firing and expire after 240 t (cap 8 per pilot).
    step(world, FIRE, 0, 200);
    expect(napalmPatches(world).length).toBeGreaterThan(0);
    expect(napalmPatches(world).length).toBeLessThanOrEqual(8);
    // In-flight plumes may still refresh a patch on the turret; then nothing new burns for 240 t.
    step(world, 0, 0, 40 + 241);
    expect(napalmPatches(world)).toHaveLength(0);
    // Without the card the plain Torch leaves nothing.
    const plain = makeWorld(fam(LANCE, 1));
    step(plain, FIRE, 0, 30);
    expect(napalmPatches(plain)).toHaveLength(0);
  });

  it('Scorched Earth: a flame striking a ground unit sets the ground under it alight; a boss core never jams', () => {
    const world = makeWorld(fam(NAPALM, 1));
    const ground = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'ground');
    step(world, FIRE, 0, 15);
    expect(napalmPatches(world).some((h) => h.x === ground.x && h.y === ground.y)).toBe(true);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);

    const coreWorld = makeWorld(fam(NAPALM, 1));
    const core = coreWorld.pools.enemies[allocBossEnemy(coreWorld)]! as EnemySlot;
    core.bossPartId = 'boss_s1_colossus_core';
    core.layer = 'ground';
    core.x = fxFromInt(PLAYER_X_PX);
    core.y = fxFromInt(PLAYER_Y_PX - 180);
    core.hpSub = core.maxHpSub = 2_000_000_000;
    core.radiusFx = fxFromInt(20);
    core.shutterOpen = true;
    coreWorld.boss.coreUid = core.uid;
    step(coreWorld, FIRE, 0, 30);
    expect(enemyJammedAt(core, coreWorld.tick)).toBe(false);
  });

  it('Recoil Drive keeps the strict 180 px cap (focused and unfocused) and adds +15% fire rate while pushing UP without exceeding [1.00×, 1.60×] on bosses', () => {
    const cap = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    expect(cap).toBe(180 * PX);
    const caps = (shots: PlayerShotSlot[]) => [...new Set(shots.map((s) => s.hardRangeCapFx))];
    expect(caps(volleyAt(makeWorld(0), FIRE))).toEqual([cap]);
    expect(caps(volleyAt(makeWorld(fam(NAPALM, 1)), FIRE))).toEqual([cap]);
    expect(caps(volleyAt(makeWorld(fam(NAPALM, 3)), FOCUS))).toEqual([cap]);
    expect(caps(volleyAt(makeWorld(fam(LANCE, 1) | fam(NAPALM, 1)), FOCUS))).toEqual([cap]);
    // A unit near the end of the 180 px reach takes the same flak shells plus crater damage.
    const reachTest = (mask: number): number => {
      const world = makeWorld(mask);
      const target = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 170, 'air', 2_000_000_000, 4);
      for (let t = 0; t < 60; t++) {
        step(world, FIRE);
        pin(target, PLAYER_X_PX, PLAYER_Y_PX - 170);
      }
      return target.maxHpSub - target.hpSub;
    };
    expect(reachTest(0)).toBeGreaterThan(0);
    expect(reachTest(fam(NAPALM, 1))).toBeGreaterThan(reachTest(0));
    // Pushing UP with Recoil Drive boosts stage cadence by +15% and stamps bossVolleyVariant = 1.
    const countVolleys = (mask: number, input: number): number => {
      const world = makeWorld(mask);
      const p = world.players[0];
      for (let t = 0; t < 2_400; t++) {
        p.x = fxFromInt(PLAYER_X_PX);
        p.y = fxFromInt(PLAYER_Y_PX);
        step(world, input);
      }
      return p.volleyCounter;
    };
    const baseVolleys = countVolleys(fam(NAPALM, 1), FIRE);
    const upVolleys = countVolleys(fam(NAPALM, 1), FIRE | INPUT_BIT.UP);
    expect(upVolleys / baseVolleys).toBeCloseTo(1.15, 2);
    expect(countVolleys(0, FIRE | INPUT_BIT.UP)).toBe(baseVolleys);
    const upShot = volleyAt(makeWorld(fam(NAPALM, 1)), FIRE | INPUT_BIT.UP)[0]! as V07ShotSlotView;
    const stillShot = volleyAt(makeWorld(fam(NAPALM, 1)), FIRE)[0]! as V07ShotSlotView;
    expect(WEAPON_BEHAVIORS.wpn_flame.bossVolleyVariant!(upShot)).toBe(1);
    expect(WEAPON_BEHAVIORS.wpn_flame.bossVolleyVariant!(stillShot)).toBe(0);
    // Live boss calibration: holding UP with Recoil Drive (and full 5-pick builds) stays strictly inside [1.00×, 1.60×].
    const bareBoss = bossDamageAt(0, { aheadPx: 90, measureTicks: 1_200, input: () => FIRE });
    for (const mask of [fam(NAPALM, 1), fam(LANCE, 2) | fam(NAPALM, 3), fam(LANCE, 3) | fam(NAPALM, 2)]) {
      for (const focused of [false, true]) {
        const input = () => (focused ? FOCUS | INPUT_BIT.UP : FIRE | INPUT_BIT.UP);
        const target = overhaulBossPeakTargetBps(TABLES, 'wpn_flame', mask) / BPS_ONE;
        const dealt = withCondition(BPS_ONE, () => bossDamageAt(mask, { aheadPx: 90, measureTicks: 1_200, input }));
        const ratio = dealt / bareBoss;
        expect(ratio, `mask=${mask} focused=${focused} UP`).toBeGreaterThanOrEqual(1);
        expect(ratio, `mask=${mask} focused=${focused} UP`).toBeLessThanOrEqual(1.6);
        expect(Math.abs(ratio - target), `mask=${mask} focused=${focused} UP vs target ${target}`).toBeLessThan(0.01);
      }
    }
  });

  it('Slag Anchors: 12 t standing still plants one ×2-pulse anchor at the flame tip (refreshed while still); moving does not', () => {
    const world = makeWorld(fam(NAPALM, 2));
    world.players[0].y = fxFromInt(320); // Avoid a first-tick hull clamp counting as movement.
    step(world, FIRE, 0, 11);
    expect(world.players[0].stillTicks).toBe(11);
    expect(plantedAnchors(world)).toHaveLength(0);
    volleyAt(world, FIRE);
    const anchors = plantedAnchors(world);
    expect(anchors).toHaveLength(1);
    // The slag pulse is ×2 the shared anchor pulse (15% → 30% of the tier volley).
    expect(anchors[0]!.damageSub).toBe(Math.trunc((tierTotal(6) * 3_000) / BPS_ONE));
    const cap = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    expect(anchors[0]!.x).toBe(world.players[0].x);
    expect(anchors[0]!.y).toBe(world.players[0].y - cap + fxFromInt(20));
    expect(anchors[0]!.isShrapnel).toBe(true);
    // Staying put keeps one anchor (merge-refresh); a ground unit inside stays jammed.
    const ground = spawnEnemy(world, PLAYER_X_PX + 10, anchors[0]!.y / PX, 'ground');
    step(world, FIRE, 0, 120);
    expect(plantedAnchors(world)).toHaveLength(1);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);
    // Unfocused strafing never plants.
    const mover = makeWorld(fam(NAPALM, 2));
    for (let t = 0; t < 90; t++) step(mover, FIRE | ((t >> 3) & 1 ? INPUT_BIT.LEFT : INPUT_BIT.RIGHT));
    expect(plantedAnchors(mover)).toHaveLength(0);
  });

  it('refreshing slag every 12 ticks preserves the 15-tick pulse', () => {
    // Lv 1 cd = 12 matches the 12-tick plant/refresh cadence exactly.
    const world = makeWorld(fam(NAPALM, 2), 1);
    step(world, FIRE, 0, 13);
    const anchor = plantedAnchors(world)[0]!;
    expect(anchor.anchorPulseTimer).toBe(14);
    step(world, FIRE, 0, 12);
    expect(anchor.anchorPulseTimer).toBe(2);
    step(world, FIRE, 0, 2);
    expect(anchor.anchorPulseTimer).toBe(15);
  });

  it('Slag Anchors: holding Focus plants too, so a slow focused strafe lays a trail (cap 4); a moving release restarts the count', () => {
    const world = makeWorld(fam(NAPALM, 2));
    const p = world.players[0];
    // Start on the right so ~110 t of focused strafing left never reaches the wall.
    p.x = p.prevX = fxFromInt(250);
    step(world, FOCUS | INPUT_BIT.LEFT, 0, 11);
    expect(plantedAnchors(world)).toHaveLength(0);
    expect(p.stillTicks).toBe(0);
    volleyAt(world, FOCUS | INPUT_BIT.LEFT);
    expect(plantedAnchors(world)).toHaveLength(1);
    // Keep strafing focused: a fresh beacon every 12+ t (cd = 8 fires at ticks 27, 43, ...), each where the shot lands.
    step(world, FOCUS | INPUT_BIT.LEFT, 0, 32);
    const trail = plantedAnchors(world).sort((a, b) => a.spawnedTick - b.spawnedTick);
    expect(trail).toHaveLength(3);
    for (let i = 1; i < trail.length; i++) expect(trail[i]!.x).toBeLessThan(trail[i - 1]!.x);
    step(world, FOCUS | INPUT_BIT.LEFT, 0, 48);
    expect(plantedAnchors(world)).toHaveLength(4);
    expect(p.x).toBeGreaterThan(fxFromInt(60));
    // Moving without Focus drops the hold at once.
    step(world, FIRE | INPUT_BIT.LEFT);
    expect(p.overhaulRegs[REG_PLANT_HOLD]).toBe(0);
    // Iron Curtain links the focused trail: one slow-field segment per pair of consecutive beacons.
    const wall = makeWorld(fam(NAPALM, 3));
    step(wall, FOCUS | INPUT_BIT.RIGHT, 0, 52);
    expect(plantedAnchors(wall)).toHaveLength(3);
    expect(wall.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(2);
  });

  it('Slag passes over submerged guns and never jams them inside the anchor radius', () => {
    const world = makeWorld(fam(NAPALM, 2));
    const submerged = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 80, 'ground');
    submerged.bossPresence = 3;
    const exposed = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 90, 'ground', 2_000_000_000);
    step(world, FIRE, 0, 25);
    expect(plantedAnchors(world).map(a => a.y)).toEqual([exposed.y]);
    expect(enemyJammedAt(exposed, world.tick)).toBe(true);
    expect(submerged.jamUntilTick).toBe(0);
  });

  it('Slag Anchors: the slag sticks to the first unit in the centre jet (boss parts included), not past it', () => {
    const world = makeWorld(fam(NAPALM, 2));
    const near = spawnEnemy(world, PLAYER_X_PX + 3, PLAYER_Y_PX - 90, 'air', 2_000_000_000, 8);
    spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 150, 'air', 2_000_000_000, 8);
    spawnEnemy(world, PLAYER_X_PX + 40, PLAYER_Y_PX - 60, 'air', 2_000_000_000, 8);
    for (let t = 0; t < 30; t++) {
      step(world, FIRE);
      pin(near, PLAYER_X_PX + 3, PLAYER_Y_PX - 90);
    }
    const anchors = plantedAnchors(world);
    expect(anchors).toHaveLength(1);
    expect([anchors[0]!.x, anchors[0]!.y]).toEqual([world.players[0].x, near.y]);
  });

  it('Slag Anchors: stop-and-go plants a chain capped at 4 anchors', () => {
    const world = makeWorld(fam(NAPALM, 2));
    for (let k = 0; k < 6; k++) {
      step(world, FIRE, 0, 40);
      step(world, FIRE | INPUT_BIT.LEFT, 0, 8);
    }
    expect(plantedAnchors(world)).toHaveLength(4);
  });

  it('Slag Anchors: a hold broken without firing drops the old plant deadline (a fresh 12 t Focus strafe plants)', () => {
    const world = makeWorld(fam(NAPALM, 2));
    const p = world.players[0];
    p.x = p.prevX = fxFromInt(200);
    // Plant while still: the next plant waits for the hold count to pass the old deadline.
    step(world, FIRE, 0, 60);
    expect(plantedAnchors(world)).toHaveLength(1);
    // Move away without firing (no `fire` runs to see the hold break), then Focus-strafe 11 t and only then fire.
    step(world, INPUT_BIT.LEFT, 0, 30);
    expect(p.overhaulRegs[REG_PLANT_HOLD]).toBe(0);
    step(world, INPUT_BIT.FOCUS | INPUT_BIT.LEFT, 0, 11);
    p.fireCooldownTicks = 0;
    step(world, FOCUS | INPUT_BIT.LEFT);
    const anchors = plantedAnchors(world);
    expect(anchors).toHaveLength(2);
    expect(anchors.some((a) => a.x === p.x)).toBe(true);
  });

  it('Firewall: consecutive anchors link into 50% slow-field segments that ignite crossing air and ground foes', () => {
    const world = makeWorld(fam(NAPALM, 3));
    step(world, FIRE, 0, 40);
    step(world, FIRE | INPUT_BIT.RIGHT, 0, 12);
    step(world, FIRE, 0, 40);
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
    // An enemy bullet on the link moves at 50% speed; a standard bullet is never erased.
    const midX = Math.trunc((a.x + b.x) / 2);
    const bullet = spawnOrdnance(world, 0, 0, 'none');
    bullet.x = midX;
    bullet.y = a.y;
    bullet.vy = 1_000;
    const y0 = bullet.y;
    step(world, 0);
    expect(bullet.active).toBe(true);
    expect(bullet.y - y0).toBe(500);
    // Isolate link damage from the patch, anchor and primary effects.
    for (const h of napalmPatches(world)) h.active = false;
    world.tick += (15 - world.tick % 15) % 15;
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
    // Napalm II alone never links.
    const two = makeWorld(fam(NAPALM, 2));
    step(two, FIRE, 0, 40);
    step(two, FIRE | INPUT_BIT.RIGHT, 0, 12);
    step(two, FIRE, 0, 40);
    expect(plantedAnchors(two)).toHaveLength(2);
    expect(two.slowFields.filter((f) => f.active)).toHaveLength(0);
  });

  it('a downed Torch loses its planted anchors like its orbiters: no Firewall pulse, slow field or slag JAM fights on alone', () => {
    const build = (): { world: WorldState; a: PlayerShotSlot; b: PlayerShotSlot } => {
      const world = makeWorld(fam(NAPALM, 3), 6, 'wpn_spread');
      step(world, FIRE, 0, 40);
      step(world, FIRE | INPUT_BIT.RIGHT, 0, 12);
      step(world, FIRE, 0, 40);
      const [a, b] = plantedAnchors(world).sort((x, y) => x.spawnedTick - y.spawnedTick) as [PlayerShotSlot, PlayerShotSlot];
      return { world, a, b };
    };
    // Air on the link and a ground unit on the newest anchor, measured over the next 20 ticks.
    const watch = (world: WorldState, a: PlayerShotSlot, b: PlayerShotSlot, down: boolean) => {
      const p = world.players[0];
      if (down) {
        p.status = 'DownedBeacon';
        // Flames already in flight burn out; burning-ground patches are cleared so only the anchors could act.
        step(world, 0, 0, 30);
        for (const h of napalmPatches(world)) h.active = false;
        expect(liveShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.STANDARD)).toHaveLength(0);
      }
      const midX = Math.trunc((a.x + b.x) / 2) / PX;
      const air = spawnEnemy(world, midX, a.y / PX, 'air');
      const ground = spawnEnemy(world, b.x / PX, b.y / PX, 'ground');
      let jammed = false;
      for (let t = 0; t < 20; t++) {
        step(world, 0);
        pin(air, midX, a.y / PX);
        pin(ground, b.x / PX, b.y / PX);
        jammed ||= enemyJammedAt(ground, world.tick);
      }
      return {
        anchors: plantedAnchors(world).length,
        fields: world.slowFields.filter((f) => f.active && f.ownerPilot === 0).length,
        airHit: air.maxHpSub - air.hpSub,
        burning: air.burnTicks > 0,
        jammed,
      };
    };
    const alive = build();
    expect(watch(alive.world, alive.a, alive.b, false)).toMatchObject({ anchors: 2, fields: 1, burning: true, jammed: true });
    const downed = build();
    expect(watch(downed.world, downed.a, downed.b, true)).toEqual({ anchors: 0, fields: 0, airHit: 0, burning: false, jammed: false });
    // The partner flies on untouched.
    expect(downed.world.players[1].status).toBe('Alive');
  });

  it('a downed Torch drops its heat and plant hold; back Alive, both build again from 0', () => {
    const world = makeWorld(fam(LANCE, 3) | fam(NAPALM, 2), 6, 'wpn_spread');
    const p = world.players[0];
    step(world, FOCUS, 0, 250);
    expect(p.overhaulRegs[REG_HEAT]).toBe(8);
    expect(p.overhaulRegs[REG_PLANT_HOLD]).toBe(250);
    p.status = 'DownedBeacon';
    p.beacon.remainingTicks = 10_000;
    step(world, FOCUS);
    expect([p.overhaulRegs[REG_HEAT], p.overhaulRegs[REG_HEAT_PHASE], p.overhaulRegs[REG_PLANT_HOLD]]).toEqual([0, 0, 0]);
    step(world, FOCUS, 0, 40);
    expect([p.overhaulRegs[REG_HEAT], p.overhaulRegs[REG_PLANT_HOLD]]).toEqual([0, 0]);
    p.status = 'Alive';
    step(world, FOCUS, 0, 30);
    expect([p.overhaulRegs[REG_HEAT], p.overhaulRegs[REG_PLANT_HOLD]]).toEqual([1, 30]);
  });
});

/* ------------------------------------------------------------------ */
/* BACKDRAFT (ROLE)                                                    */
/* ------------------------------------------------------------------ */

describe('wpn_flame BACKDRAFT — Ordnance Cutter / Return to Sender / Thermal Aegis Ring', () => {
  it.each([[1, 60, 6_000], [2, 45, 8_500], [3, 45, 8_500]] as const)(
    'Backdraft %i pulses every %i ticks while firing with zero ordnance and never hurts boss parts',
    (rank, period, damageBps) => {
      const world = makeWorld(fam(BACKDRAFT, rank), 1);
      const plane = world.players[0];
      const air = spawnEnemy(world, PLAYER_X_PX + 90, PLAYER_Y_PX, 'air');
      const ground = spawnEnemy(world, PLAYER_X_PX - 90, PLAYER_Y_PX, 'ground');
      const outside = spawnEnemy(world, PLAYER_X_PX + 101, PLAYER_Y_PX, 'air');
      const part = bossPart(world, PLAYER_X_PX - 90, PLAYER_Y_PX);
      const damage = Math.trunc(tierTotal(1) * damageBps / BPS_ONE);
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
    },
  );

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

  it.each([1, 2])('Backdraft %i cuts ordnance off-axis and only rank II reflects rockets and missiles', (rank) => {
    const world = makeWorld(fam(BACKDRAFT, rank), 1);
    const rounds = (['mine', 'missile', 'heavy_rocket', 'none'] as const).map((kind, i) =>
      spawnOrdnance(world, PLAYER_X_PX + 80, PLAYER_Y_PX + i * 6, kind));
    const outside = spawnOrdnance(world, PLAYER_X_PX - 110, PLAYER_Y_PX, 'missile');
    step(world, FIRE);
    expect(rounds.map((b) => b.active)).toEqual([false, false, false, true]);
    expect(outside.active).toBe(true);
    const returns = liveShots(world).filter((s) => s.genDepth > 0);
    expect(returns).toHaveLength(rank === 2 ? 2 : 0);
    for (const shot of returns) expect(shot).toMatchObject({ genDepth: 1, isShrapnel: true, damageSub: tierTotal(1) });
  });

  it('Ordnance Cutter: flames destroy a missile; the plain Torch flames pass it; standard bullets are never cut', () => {
    const world = makeWorld(fam(BACKDRAFT, 1), 1);
    world.players[0].overhaulRegs[6] = 60; // Isolate contact cuts between pulses.
    const missile = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile');
    const bullet = spawnOrdnance(world, PLAYER_X_PX + 1, PLAYER_Y_PX - 60, 'none');
    step(world, FIRE, 0, 20);
    expect(missile.active).toBe(false);
    expect(bullet.active).toBe(true);
    const plain = makeWorld(0, 1);
    const kept = spawnOrdnance(plain, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile');
    step(plain, FIRE, 0, 20);
    expect(kept.active).toBe(true);
    expect(liveShots(world).some((s) => s.genDepth > 0)).toBe(false);
  });

  it('Ordnance Cutter: a touch cuts the round whatever its armor, and the cut round bursts 24 px against air (never ground)', () => {
    const world = makeWorld(fam(BACKDRAFT, 1), 1);
    world.players[0].overhaulRegs[6] = 60; // Isolate contact cuts between pulses.
    const missile = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile');
    missile.hpSub = missile.maxHpSub = 2_000_000_000;
    const air = spawnEnemy(world, PLAYER_X_PX - 20, PLAYER_Y_PX - 40, 'air');
    const farAir = spawnEnemy(world, PLAYER_X_PX - 60, PLAYER_Y_PX - 40, 'air');
    const ground = spawnEnemy(world, PLAYER_X_PX + 20, PLAYER_Y_PX - 40, 'ground');
    let cutTick = -1;
    for (let t = 0; t < 20 && missile.active; t++) {
      step(world, FIRE);
      holdAll([air, farAir, ground], [PLAYER_X_PX - 20, PLAYER_X_PX - 60, PLAYER_X_PX + 20], [PLAYER_Y_PX - 40, PLAYER_Y_PX - 40, PLAYER_Y_PX - 40]);
      if (!missile.active) cutTick = t;
    }
    expect(cutTick).toBeGreaterThanOrEqual(0);
    expect(air.maxHpSub - air.hpSub).toBe(tierTotal(1) / 2);
    expect(farAir.hpSub).toBe(farAir.maxHpSub);
    expect(ground.hpSub).toBe(ground.maxHpSub);
  });

  it('White Heat bursts once when a Return to Sender pulse kills a burning enemy', () => {
    const world = makeWorld(fam(LANCE, 3) | fam(BACKDRAFT, 2));
    const burning = spawnEnemy(world, PLAYER_X_PX + 80, PLAYER_Y_PX, 'air', 1);
    burning.burnTicks = 60;
    spawnEnemy(world, PLAYER_X_PX - 80, PLAYER_Y_PX, 'air', 1);
    step(world, FIRE);
    expect(fireballs(world)).toEqual([{ x: (PLAYER_X_PX + 80) * PX, y: PLAYER_Y_PX * PX }]);
  });

  it('Thermal Aegis reflects a missile first touched after the cutter moves', () => {
    const world = makeWorld(fam(BACKDRAFT, 3), 1);
    step(world, FIRE);
    const cutter = liveShots(world).find(s => s.shotBehavior === SHOT_BEHAVIOR.ORBIT)!;
    cutter.orbitAngleAng = (1024 - cutter.orbitAngVelAng) & 1023;
    cutter.x = world.players[0].x;
    cutter.y = world.players[0].y;
    const missile = spawnOrdnance(world, PLAYER_X_PX + 56, PLAYER_Y_PX, 'missile');
    const ctx = getLiveOverhaulContext(world, QUIET);
    WEAPON_BEHAVIORS.wpn_flame.stepPilot(ctx, world.players[0]);
    expect(missile.active).toBe(true);
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, world.players[0]);
    expect(missile.active).toBe(false);
    const reflected = liveShots(world).filter(s => s.genDepth === 1);
    expect(reflected).toHaveLength(1);
    expect(reflected[0]).toMatchObject({ damageSub: tierTotal(1), isShrapnel: true });
  });

  it('Return to Sender: a touched missile flies back at its launcher as a non-boss shot', () => {
    const world = makeWorld(fam(BACKDRAFT, 2), 1);
    world.players[0].overhaulRegs[6] = 60; // Isolate contact cuts between pulses.
    const launcher = spawnEnemy(world, PLAYER_X_PX + 80, PLAYER_Y_PX - 160, 'air');
    const missile = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile', launcher.uid);
    let reflected: PlayerShotSlot | undefined;
    for (let t = 0; t < 20 && reflected === undefined; t++) {
      step(world, FIRE);
      pin(launcher, PLAYER_X_PX + 80, PLAYER_Y_PX - 160);
      reflected = liveShots(world).find((s) => s.genDepth === 1);
    }
    expect(missile.active).toBe(false);
    expect(reflected).toBeDefined();
    expect(reflected!.isShrapnel).toBe(true);
    // A full tier volley rides back.
    expect(reflected!.damageSub).toBe(tierTotal(1));
    expect(reflected!.vx).toBeGreaterThan(0);
    expect(reflected!.vy).toBeLessThan(0);
    for (let t = 0; t < 60; t++) {
      step(world, 0);
      pin(launcher, PLAYER_X_PX + 80, PLAYER_Y_PX - 160);
    }
    expect(launcher.hpSub).toBeLessThan(launcher.maxHpSub);
  });

  it('Return to Sender: a cut mine bursts against air beside it, never ground', () => {
    const world = makeWorld(fam(BACKDRAFT, 2), 1);
    world.players[0].overhaulRegs[6] = 60; // Isolate contact cuts between pulses.
    const mine = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'mine');
    const air = spawnEnemy(world, PLAYER_X_PX - 18, PLAYER_Y_PX - 40, 'air');
    const ground = spawnEnemy(world, PLAYER_X_PX + 18, PLAYER_Y_PX - 40, 'ground');
    for (let t = 0; t < 20 && mine.active; t++) step(world, FIRE);
    expect(mine.active).toBe(false);
    expect(air.maxHpSub - air.hpSub).toBe(tierTotal(1) / 2);
    expect(ground.hpSub).toBe(ground.maxHpSub);
  });

  it('Thermal Aegis Ring: 6 cutters at 56 px around the pilot; with the partner within 96 px they circle the midpoint, wider', () => {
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
    // A downed partner drops the link.
    p2.status = 'DownedBeacon';
    step(world, FIRE);
    expect(orbiters(world).every((s) => s.orbitCenterPilot === ORBIT_CENTER.OWNER)).toBe(true);
  });

  it('Thermal Aegis Ring: a cutter touching a stage enemy burns it and JAMs it fully for 40 t', () => {
    const world = makeWorld(fam(BACKDRAFT, 3));
    step(world, FIRE, 0, 2);
    // Park beside the pilot, out of the forward cone and inside the playfield.
    const gun = spawnEnemy(world, PLAYER_X_PX + 56, PLAYER_Y_PX, 'air', 2_000_000_000, 6);
    let jammedAt = -1;
    for (let t = 0; t < 80 && jammedAt < 0; t++) {
      step(world, FIRE);
      pin(gun, PLAYER_X_PX + 56, PLAYER_Y_PX);
      if (enemyJammedAt(gun, world.tick)) jammedAt = world.tick;
    }
    expect(jammedAt).toBeGreaterThan(0);
    expect(gun.burnDpsSub).toBe(6_000);
    expect(gun.jamScaleBps).toBe(0);
    expect(gun.jamUntilTick - jammedAt).toBeGreaterThan(30);
    expect(gun.jamUntilTick - jammedAt).toBeLessThanOrEqual(40);
  });

  it('Thermal Aegis rearms a cutter after 20 ticks', () => {
    const world = makeWorld(fam(BACKDRAFT, 3));
    step(world, FIRE);
    const ctx = getLiveOverhaulContext(world, QUIET);
    const cutter = orbiters(world)[0]!;
    cutter.ageTicks = 0;
    for (const orb of orbiters(world)) orb.orbitAngVelAng = 0;
    const gun = spawnEnemy(world, cutter.x / PX, cutter.y / PX, 'air');
    const stepRing = () => WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, world.players[0]);
    for (let i = 0; i < 20; i++) stepRing();
    expect(cutter.hitUids).toContain(gun.uid);
    expect(gun.maxHpSub - gun.hpSub).toBe(cutter.damageSub);
    const hp = gun.hpSub;
    stepRing();
    expect(hp - gun.hpSub).toBe(cutter.damageSub);
  });

  it('Thermal Aegis spends no JAM immunity until a touching hardpoint opens its shutter', () => {
    const world = makeWorld(fam(BACKDRAFT, 3));
    step(world, FIRE);
    const ctx = getLiveOverhaulContext(world, QUIET);
    const cutter = orbiters(world)[0]!;
    cutter.orbitAngVelAng = 0;
    cutter.orbitAngleAng = 0;
    const gun = bossPart(world, PLAYER_X_PX + 56, PLAYER_Y_PX);
    gun.shutterOpen = false;
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, world.players[0]);
    expect(gun.jamUntilTick).toBe(0);
    expect(gun.jamImmuneUntilTick).toBe(0);
    world.tick += 1;
    gun.shutterOpen = true;
    WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, world.players[0]);
    expect(gun.jamUntilTick).toBe(world.tick + 15);
    expect(gun.jamImmuneUntilTick).toBe(world.tick + 135);
  });

  it('Thermal Aegis only JAMs touching hardpoints, respects immunity and never burns or damages a boss', () => {
    const world = makeWorld(fam(BACKDRAFT, 3));
    step(world, FIRE);
    const ctx = getLiveOverhaulContext(world, QUIET);
    const cutter = orbiters(world)[0]!;
    cutter.orbitAngVelAng = 0;
    cutter.orbitAngleAng = 0;
    const gun = bossPart(world, PLAYER_X_PX + 56, PLAYER_Y_PX);
    const core = bossPart(world, PLAYER_X_PX + 56, PLAYER_Y_PX);
    world.boss.coreUids.push(core.uid);
    world.boss.coreUid = core.uid;
    const outside = bossPart(world, PLAYER_X_PX + 80, PLAYER_Y_PX);
    const tick = world.tick;
    const stepRing = () => WEAPON_BEHAVIORS.wpn_flame.stepOrbiters(ctx, world.players[0]);
    stepRing();
    expect(gun.jamUntilTick).toBe(tick + 15);
    expect(gun.jamImmuneUntilTick).toBe(tick + 135);
    world.tick += 20;
    stepRing();
    expect(enemyJammedAt(gun, world.tick)).toBe(false);
    world.tick = tick + 135;
    stepRing();
    expect(enemyJammedAt(gun, world.tick)).toBe(true);
    for (const e of [gun, core, outside]) {
      expect(e.hpSub).toBe(e.maxHpSub);
      expect(e.burnTicks).toBe(0);
    }
    expect(enemyJammedAt(core, world.tick)).toBe(false);
    expect(enemyJammedAt(outside, world.tick)).toBe(false);
  });

  it('Thermal Aegis keeps the full forward cone: every jet deals the bare damage, focused and unfocused', () => {
    const dmg = (shots: PlayerShotSlot[]) => shots.map((s) => s.damageSub).sort((a, b) => a - b);
    const bare = dmg(volleyAt(makeWorld(0), FIRE));
    expect(dmg(volleyAt(makeWorld(fam(BACKDRAFT, 3)), FIRE))).toEqual(bare);
    expect(dmg(volleyAt(makeWorld(fam(BACKDRAFT, 3)), FOCUS))).toEqual(bare);
    expect(dmg(volleyAt(makeWorld(fam(BACKDRAFT, 3) | fam(LANCE, 2)), FIRE))).toEqual(bare);
    // Live: the Aegis Torch's forward cone lands exactly the bare cone on a stage target out of the ring's reach.
    const dealt = (mask: number): number => {
      const world = makeWorld(mask);
      const target = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 120, 'air', 2_000_000_000, 10);
      let measured = 0;
      for (let t = 0; t < 90; t++) {
        const before = target.hpSub;
        step(world, FIRE);
        measured += before - target.hpSub;
        pin(target, PLAYER_X_PX, PLAYER_Y_PX - 120);
      }
      return measured;
    };
    expect(dealt(fam(BACKDRAFT, 3))).toBe(dealt(0));
  });
});

/* ------------------------------------------------------------------ */
/* Boss band, calibration model, determinism                           */
/* ------------------------------------------------------------------ */

/** Realized boss-part damage over 300 t of held FIRE (+ FOCUS) against a pinned 20 px turret (as `v07Balance`). */
function bossDamage(mask: number, distPx: number, focused: boolean): number {
  return bossDamageAt(mask, { aheadPx: distPx, input: () => (focused ? FOCUS : FIRE) });
}

interface BossProbe {
  level?: WeaponLevel;
  aheadPx: number;
  offPx?: number;
  radiusPx?: number;
  /** Input of tick `t` (0-based over warm-up + measure). */
  input: (t: number) => number;
  warmTicks?: number;
  measureTicks?: number;
}

/**
 * Realized boss-part damage against a pinned part `aheadPx` ahead of a still pilot and `offPx` to its right, over
 * `measureTicks` after `warmTicks` of the same input script (`v07Balance` geometry by default: Lv 6, 20 px, on axis).
 */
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

/** Runs `measure` with every `wpn_flame` boss hit forced to condition `conditionBps` (as `v07Balance` does). */
function withCondition<T>(conditionBps: number, measure: () => T): T {
  const handler = WEAPON_BEHAVIORS.wpn_flame as WeaponBehaviorHandler;
  // The Torch handler always defines the hook (heat / slag / ring blend).
  const previous = handler.bossConditionBps!;
  handler.bossConditionBps = () => conditionBps;
  try {
    return measure();
  } finally {
    handler.bossConditionBps = previous;
  }
}

/** Every legal 5-pick Torch end build (≤ 1 Capstone). */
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

/** A pinned 20 px boss turret for the hit-time condition probes. */
function bossPart(world: WorldState, xPx: number, yPx: number): EnemySlot {
  const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
  Object.assign(part, { enemyId: 'enemy_scout_fighter', layer: 'air', path: 'straight', bossPartId: 'boss_s1_colossus_turret_fl', shutterOpen: true, armorBps: 0, vx: 0, vy: 0 });
  part.attackTimers.length = 0;
  part.radiusFx = fxFromInt(20);
  part.hpSub = part.maxHpSub = 2_000_000_000;
  pin(part, xPx, yPx);
  return part;
}

describe('wpn_flame boss band and calibration model', () => {
  const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135), ty: fxFromInt(206), tr: fxFromInt(20) };
  const handler = WEAPON_BEHAVIORS.wpn_flame;

  it('uses the 80% convergence reference and native 96–180 px falloff (zero Focus stretch)', () => {
    expect(WEAPON_UPGRADES.wu_flame_lance_1.params.convergeRefBps).toBe(8_000);
    // One straight Lv 6 shell (r = 10.5 px, speed = 10 px/t) meets a 20 px turret at 160 px on tick 13 (130 px).
    const weapon = TABLES.weapons.wpn_flame;
    const tier = getWeaponTier(weapon, 6);
    const shell = tier.emitters[0]!;
    const single = { ...tier, emitters: [shell] };
    const target = { ...geo, ty: geo.cy - 160 * PX };
    const damage = rangeFalloffDamageSub(weapon.falloff, shell.damageSub, 130 * PX, 0);
    for (const focused of [false, true]) {
      expect(handler.bossVolleyExpectation(TABLES, single, 6, fam(LANCE, 1), target, focused)).toBe(damage * BPS_ONE);
    }
  });

  it('bossVolleyExpectation: mask 0 is the bare fan in both FOCUS states; only the focused jet is modeled (no costs left)', () => {
    // A wide part at 60 px that every lane of every tier reaches (so the model is the plain per-lane damage sum).
    const wide = { ...geo, ty: fxFromInt(286), tr: fxFromInt(120) };
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const tier = getWeaponTier(QUIET.weapons.wpn_flame, level);
      const bare = handler.bossVolleyExpectation(TABLES, tier, level, 0, wide, false);
      expect(bare).toBeGreaterThan(0);
      expect(handler.bossVolleyExpectation(TABLES, tier, level, 0, wide, true)).toBe(bare);
      // Per-jet damage cost (truncated per lane exactly like the fire path) on a fan that otherwise hits like bare.
      const costed = (bps: number): number => {
        let e = 0;
        for (const em of tier.emitters) e += Math.trunc((em.damageSub * bps) / BPS_ONE) * em.count * BPS_ONE;
        return e;
      };
      expect(bare).toBe(costed(BPS_ONE));
      // A part at the edge of the 180 px reach (Recoil Drive never shortens it) and a near one.
      const far = { ...geo, ty: fxFromInt(346 - 170), tr: fxFromInt(12) };
      for (let mask = 1; mask <= UPGRADE_MASK_ALL; mask++) {
        if (!isLegalUpgradeMask(mask)) continue;
        // Unfocused, every card fires the bare fan: no damage scale, no reach cut.
        expect(handler.bossVolleyExpectation(TABLES, tier, level, mask, wide, false), `${mask} Lv${level}`).toBe(costed(BPS_ONE));
        for (const g of [geo, far]) {
          expect(handler.bossVolleyExpectation(TABLES, tier, level, mask, g, false), `${mask} Lv${level}`).toBe(handler.bossVolleyExpectation(TABLES, tier, level, 0, g, false));
        }
        if ((mask & fam(LANCE, 1)) === 0) {
          expect(handler.bossVolleyExpectation(TABLES, tier, level, mask, wide, true), `${mask} Lv${level}`).toBe(costed(BPS_ONE));
          expect(handler.bossVolleyExpectation(TABLES, tier, level, mask, far, true), `${mask} Lv${level}`).toBe(handler.bossVolleyExpectation(TABLES, tier, level, 0, far, true));
        }
      }
      // Heat is a damage ramp, not geometry: every LANCE rank models the same focused jet.
      const jet = handler.bossVolleyExpectation(TABLES, tier, level, fam(LANCE, 1), geo, true);
      // The halved cone lands every bare lane on this part; its steeper lanes touch it a hair farther out, so the
      // falloff-weighted model may read a fraction under bare (the calibration T × E0 / E1 absorbs it).
      expect(jet).toBeGreaterThanOrEqual(handler.bossVolleyExpectation(TABLES, tier, level, 0, geo, false) * 0.99);
      expect(handler.bossVolleyExpectation(TABLES, tier, level, fam(LANCE, 2), geo, true)).toBe(jet);
      expect(handler.bossVolleyExpectation(TABLES, tier, level, fam(LANCE, 3), geo, true)).toBe(jet);
    }
  });

  it('every card adds at least 500 bps and five picks floor at 1.25×–1.30× with a 1.58× maximum peak', () => {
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
      expect(floor, `${mask}`).toBeLessThanOrEqual(peak);
      expect(overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask), `${mask} live floor`).toBe(floor);
      expect(overhaulBossPeakTargetBps(TABLES, 'wpn_flame', mask), `${mask} live peak`).toBe(peak);
    }
    const capstones = (family: number) => endBuilds().filter((m) => (m & fam(family, 3)) === fam(family, 3));
    const range = (masks: number[], f: (m: number) => number) => [Math.min(...masks.map(f)), Math.max(...masks.map(f))];
    const fl = (m: number) => BPS_ONE + declaredBossFloorDeltaBps('wpn_flame', m);
    const pk = (m: number) => BPS_ONE + declaredBossPeakDeltaBps('wpn_flame', m);
    expect(range(endBuilds(), fl)).toEqual([12_500, 13_000]);
    expect([range(capstones(LANCE), fl), range(capstones(LANCE), pk)]).toEqual([[12_500, 12_500], [15_600, 15_600]]);
    expect([range(capstones(NAPALM), fl), range(capstones(NAPALM), pk)]).toEqual([[12_500, 12_500], [15_000, 15_800]]);
    expect([range(capstones(BACKDRAFT), fl), range(capstones(BACKDRAFT), pk)]).toEqual([[13_000, 13_000], [13_300, 14_100]]);
  });

  it('LANCE condition: heat is stamped at fire time and the boss ramp runs floor → peak with it (no hit-time refinement)', () => {
    const world = makeWorld(0);
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const part = bossPart(world, 300, 20);
    world.players[0].upgradeMask = fam(LANCE, 3) | fam(NAPALM, 1);
    const shot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    const cases: [number, number][] = [
      [fam(LANCE, 1), 0],
      [fam(LANCE, 2), 4],
      [fam(LANCE, 3) | fam(NAPALM, 2), 8],
      [fam(LANCE, 2) | fam(BACKDRAFT, 2), 4],
      [fam(LANCE, 3) | fam(BACKDRAFT, 2), 8],
    ];
    for (const [mask, maxHeat] of cases) {
      shot.upgradeMask = mask;
      const floor = overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask);
      const peak = overhaulBossPeakTargetBps(TABLES, 'wpn_flame', mask);
      expect(floor === peak, `${mask}`).toBe(maxHeat === 0);
      for (let heat = 0; heat <= Math.max(1, maxHeat); heat++) {
        setHeat(shot, heat, maxHeat);
        // The stamp passes straight through (the part is nowhere near any slag or ring).
        expect(handler.bossConditionBps!(ctx, p, shot, part), `${mask} heat ${heat}`).toBe(maxHeat === 0 ? BPS_ONE : shot.conditionBps);
        const level = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, maxHeat === 0 ? BPS_ONE : shot.conditionBps);
        // Heat never touches boss damage in `hitDamageSub`; the shared condition step applies it.
        expect(handler.hitDamageSub(ctx, p, shot, part, 12_200), `${mask} heat ${heat}`).toBe(12_200);
        expect(overhaulBossConditionDamageSub(ctx, handler, p, shot, part, 12_200), `${mask} heat ${heat}`).toBe(Math.trunc((12_200 * level) / peak));
      }
      // Full heat is exactly the peak; children always sit at the peak.
      setHeat(shot, maxHeat, maxHeat);
      expect(overhaulBossConditionDamageSub(ctx, handler, p, shot, part, 12_200)).toBe(12_200);
      shot.conditionBps = 0;
      shot.genDepth = 1;
      expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(BPS_ONE);
      shot.genDepth = 0;
    }
  });

  it.each(['boss_s6_otakebi_wing_fl', 'boss_s10_crimson_sovereign_wing_fl'] as const)(
    'NAPALM III on airborne %s earns half the swing for an anchor and the full swing for a link', (partId) => {
      const world = makeWorld(fam(NAPALM, 3) | fam(BACKDRAFT, 2));
      const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
      const p = world.players[0] as unknown as V07PilotWeaponView;
      const shot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
      const part = bossPart(world, PLAYER_X_PX + 20, 200);
      part.bossPartId = partId;
      expect(part.layer).toBe('air');
      expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(0);
      // Plant on the part: standing still under it sticks the beacon to the part (one anchor = half the swing).
      for (let t = 0; t < 30; t++) {
        step(world, FIRE);
        pin(part, PLAYER_X_PX + 20, 200);
      }
      expect(plantedAnchors(world)).toHaveLength(1);
      expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(5_000);
      // Shift right, plant again: the link between the two anchors crosses the part.
      for (let t = 0; t < 14; t++) {
        step(world, FIRE | INPUT_BIT.RIGHT);
        pin(part, PLAYER_X_PX + 20, 200);
      }
      for (let t = 0; t < 30; t++) {
        step(world, FIRE);
        pin(part, PLAYER_X_PX + 20, 200);
      }
      expect(plantedAnchors(world)).toHaveLength(2);
      expect(handler.bossConditionBps!(ctx, p, shot, part)).toBe(BPS_ONE);
      // A part far from the wall stays on the floor.
      expect(handler.bossConditionBps!(ctx, p, shot, bossPart(world, 30, 40))).toBe(0);
    },
  );

  it('BACKDRAFT III condition: the Aegis ring reaching the part is the peak; a part out of the ring sits on the floor', () => {
    const world = makeWorld(fam(BACKDRAFT, 3) | fam(NAPALM, 2));
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const shot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    // Ring 56 px + part 20 px + cutter 3 px.
    expect(handler.bossConditionBps!(ctx, p, shot, bossPart(world, p.x / PX, p.y / PX - 79))).toBe(BPS_ONE);
    expect(handler.bossConditionBps!(ctx, p, shot, bossPart(world, p.x / PX, p.y / PX - 80))).toBe(0);
  });

  it('two conditional families blend by their declared swings (Heat Build + Firewall), so the target stays additive', () => {
    const mask = fam(LANCE, 2) | fam(NAPALM, 3);
    const world = makeWorld(mask);
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const shot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    const part = bossPart(world, 30, 40);
    const swingLance = 800;
    const swingNapalm = 2_500;
    for (const heat of [0, 2, 4]) {
      setHeat(shot, heat, 4);
      const c = handler.bossConditionBps!(ctx, p, shot, part);
      expect(c, `heat ${heat}`).toBe(Math.trunc((swingLance * shot.conditionBps) / (swingLance + swingNapalm)));
      // T(c) = floor + heat share of the Heat Build swing (no slag on the part).
      const t = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, c);
      expect(Math.abs(t - (overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask) + Math.trunc((swingLance * heat) / 4))), `heat ${heat}`).toBeLessThanOrEqual(1);
    }
  });

  it('Bunker Buster holds the last calibrated boss scale beyond the 232 px padded edge (180 px cap + 20 px part + 32 px pad)', () => {
    const world = makeWorld(fam(LANCE, 3));
    const shot = volleyAt(world, FOCUS)[0]! as V07ShotSlotView;
    const part = spawnEnemy(world, PLAYER_X_PX, 20, 'air', 2_000_000, 20);
    part.bossPartId = 'boss_s1_colossus_turret_fl';
    const scaleAt = (dist: number): number => {
      part.y = shot.originY - fxFromInt(dist);
      return overhaulBossHitScaleBps(TABLES, WEAPON_BEHAVIORS.wpn_flame, world.players[0], shot, part, true);
    };
    const edge = scaleAt(232);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThanOrEqual(overhaulBossPeakTargetBps(TABLES, 'wpn_flame', shot.upgradeMask));
    for (let dist = 250; dist >= 220; dist--) {
      const scale = scaleAt(dist);
      if (dist >= 232) expect(scale, String(dist)).toBe(edge);
      else expect(Math.abs(scale - edge), String(dist)).toBeLessThan(edge * 0.2);
    }
  });

  it('live boss ramp: never-focused (heat 0) LANCE II / III land their floor (>= 1.00×, no cost); held Focus climbs to the peak', () => {
    for (const mask of [fam(LANCE, 2), fam(LANCE, 3)]) {
      const free = bossDamage(mask, 140, false) / bossDamage(0, 140, false);
      expect(overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask)).toBe(mask === fam(LANCE, 2) ? 11_000 : 11_500);
      expect(free, `${mask}`).toBeCloseTo(overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask) / BPS_ONE, 2);
    }
    const jet = bossDamage(fam(LANCE, 1), 140, true);
    expect(bossDamage(fam(LANCE, 3), 140, true)).toBeGreaterThan(jet * 1.15);
  }, 30_000);

  it('boss: an unfocused jet fired while heat cools carries that heat to the boss ramp (the release is not a reset)', () => {
    const mask = fam(LANCE, 3);
    const world = makeWorld(mask);
    const ctx = { world, tables: TABLES } as unknown as V07ShotEmitterContext;
    const p = world.players[0] as unknown as V07PilotWeaponView;
    const part = bossPart(world, 300, 20);
    step(world, FOCUS, 0, 260);
    const hot = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    expect(hot.conditionBps).toBe(BPS_ONE);
    expect(overhaulBossConditionDamageSub(ctx, handler, p, hot, part, 12_200)).toBe(12_200);
    step(world, FIRE, 0, 60);
    const cooler = volleyAt(world, FIRE)[0]! as V07ShotSlotView;
    expect(heatOf(cooler, 8)).toBe(7);
    const level = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, cooler.conditionBps);
    expect(level).toBeGreaterThan(overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask));
    expect(overhaulBossConditionDamageSub(ctx, handler, p, cooler, part, 12_200)).toBe(Math.trunc((12_200 * level) / overhaulBossPeakTargetBps(TABLES, 'wpn_flame', mask)));
  });

  it.each([
    ['White Heat + Napalm II', fam(LANCE, 3) | fam(NAPALM, 2)],
    ['White Heat + Backdraft II', fam(LANCE, 3) | fam(BACKDRAFT, 2)],
    ['Heat Build + Firewall', fam(LANCE, 2) | fam(NAPALM, 3)],
    ['Firewall + Backdraft II', fam(NAPALM, 3) | fam(BACKDRAFT, 2)],
    ['Aegis + Heat Build', fam(BACKDRAFT, 3) | fam(LANCE, 2)],
    ['Aegis + Napalm II', fam(BACKDRAFT, 3) | fam(NAPALM, 2)],
    ['Scorched Earth + Ordnance Cutter', fam(NAPALM, 1) | fam(BACKDRAFT, 1)],
  ])('%s realizes its declared floor and peak with the D-076 convergence reference in both FOCUS states', (_label, mask) => {
    for (const [state, condition] of [
      ['floor', 0],
      ['peak', BPS_ONE],
    ] as const) {
      const target = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, condition) / BPS_ONE;
      for (const focused of [false, true]) {
        for (const dist of [60, 140]) {
          const damage = withCondition(condition, () => bossDamage(mask, dist, focused));
          const bare = bossDamage(0, dist, focused);
          const converging = focused && (mask & 1) !== 0;
          const close = converging ? bossDamage(0, 60, focused) : bare;
          const reference = converging ? Math.max(bare, close * 0.8) : bare;
          const tag = `${state} focused=${focused} @${dist}px`;
          expect(damage / bare, tag).toBeGreaterThanOrEqual(1);
          expect(damage / close, tag).toBeLessThanOrEqual(1.6);
          expect(Math.abs(damage / reference - target), tag).toBeLessThan(0.003);
        }
      }
    }
  }, 120_000);

  it('Shaped Charge off-axis (40 px part 115–180 px ahead, 24–50 px aside) credits only the lanes that converge', () => {
    const cells = [
      { level: 1, aheadPx: 115, offPx: 24 },
      { level: 3, aheadPx: 141, offPx: 40 },
      { level: 3, aheadPx: 120, offPx: 36 },
      { level: 6, aheadPx: 180, offPx: 50 },
      { level: 6, aheadPx: 140, offPx: 45 },
    ] as const;
    const masks: number[] = [];
    for (let mask = 1; mask <= UPGRADE_MASK_ALL; mask++) if (isLegalUpgradeMask(mask) && (mask & fam(LANCE, 1)) !== 0) masks.push(mask);
    for (const cell of cells) {
      for (const focused of [true, false]) {
        const input = () => (focused ? FOCUS : FIRE);
        const bare = bossDamageAt(0, { ...cell, radiusPx: 40, input });
        expect(bare, `bare ${JSON.stringify(cell)}`).toBeGreaterThan(0);
        // The Torch hull clamps the 346 px launch position to 344 px before the first shot.
        const part = { ...geo, cy: fxFromInt(344), tx: geo.cx + cell.offPx * PX, ty: geo.cy - cell.aheadPx * PX, tr: 40 * PX };
        const tier = getWeaponTier(TABLES.weapons.wpn_flame, cell.level);
        const plain = handler.bossVolleyExpectation(TABLES, tier, cell.level, 0, part, false);
        const lance = handler.bossVolleyExpectation(TABLES, tier, cell.level, fam(LANCE, 1), part, focused);
        const reference = focused ? Math.max(plain, Math.min(lance, tierTotal(cell.level) * 8_000)) : plain;
        const close = bossDamageAt(0, { level: cell.level, aheadPx: 60, radiusPx: 40, input });
        for (const mask of focused ? masks : [fam(LANCE, 3)]) {
          for (const condition of [0, BPS_ONE]) {
            const ratio = withCondition(condition, () => bossDamageAt(mask, { ...cell, radiusPx: 40, input }) / bare);
            const target = overhaulBossTargetBps(TABLES, 'wpn_flame', mask, condition) / BPS_ONE;
            const tag = `${mask} Lv${cell.level} ${cell.aheadPx}/${cell.offPx} focused=${focused} c=${condition}: ${ratio.toFixed(4)}`;
            expect(ratio, tag).toBeGreaterThanOrEqual(1);
            expect(ratio * bare / close, tag).toBeLessThanOrEqual(1.6);
            expect(Math.abs(ratio * plain / reference - target), tag).toBeLessThan(0.01);
          }
        }
      }
    }
  }, 300_000);

  it('boss: a Focus tap every 30 t no longer pins White Heat on the full unfocused cone (it cools to the floor)', () => {
    // 29 unfocused + 1 focused tick, repeated, after full heat. On the restart counter heat never left 8/8, so the
    // ~97%-mobile pilot kept the full boss peak (and full-heat ignition) on the bare cone.
    const tap = (t: number) => (t < 260 ? FOCUS : (t - 260) % 30 === 29 ? FOCUS : FIRE);
    const probe = { aheadPx: 60, input: tap, warmTicks: 840, measureTicks: 600 };
    const mask = fam(LANCE, 3);
    const ratio = bossDamageAt(mask, probe) / bossDamageAt(0, probe);
    const floor = overhaulBossFloorTargetBps(TABLES, 'wpn_flame', mask) / BPS_ONE;
    expect(ratio).toBeGreaterThanOrEqual(1);
    expect(Math.abs(ratio - floor), `tap ratio ${ratio.toFixed(4)} vs floor ${floor}`).toBeLessThan(0.01);
  }, 30_000);

  it('D-022 hard range wall clip: craters, beacons, Firewall links, and Bunker Buster shrapnel deal strictly 0 damage past the 180 px cap', () => {
    // 1. Lv 6 stationary Focus vs r3 air at 197 px with mask 8 (Scorched Earth) and mask 24 (+ Flak Beacon) = 0 dmg.
    for (const mask of [fam(NAPALM, 1), fam(NAPALM, 2)]) {
      const world = makeWorld(mask, 6);
      const p = world.players[0];
      p.y = p.prevY = fxFromInt(344);
      const air = spawnEnemy(world, PLAYER_X_PX, 344 - 197, 'air', 2_000_000, 3);
      for (let t = 0; t < 180; t++) {
        step(world, FOCUS);
        pin(air, PLAYER_X_PX, 344 - 197);
      }
      expect(air.maxHpSub - air.hpSub, `mask=${mask} r3 air @197px dmg`).toBe(0);
      expect(air.burnTicks, `mask=${mask} r3 air @197px burn`).toBe(0);
    }

    // 2. Mask 7 (Bunker Buster) full-pressure kill at 178 px vs ground at 205 px = 0 shrapnel dmg past 180 px wall.
    const wBuster = makeWorld(fam(LANCE, 3), 6);
    const bp = wBuster.players[0];
    bp.y = bp.prevY = fxFromInt(344);
    step(wBuster, FOCUS, 0, 260);
    expect(bp.overhaulRegs[REG_HEAT]).toBe(8);
    const victim = spawnEnemy(wBuster, PLAYER_X_PX, 344 - 178, 'air', 1, 4);
    const beyondGround = spawnEnemy(wBuster, PLAYER_X_PX, 344 - 205, 'ground', 2_000_000, 4);
    for (let t = 0; t < 30; t++) {
      step(wBuster, FOCUS);
      if (victim.active) pin(victim, PLAYER_X_PX, 344 - 178);
      pin(beyondGround, PLAYER_X_PX, 344 - 205);
    }
    expect(victim.active, 'victim at 178 px killed').toBe(false);
    expect(beyondGround.maxHpSub - beyondGround.hpSub, 'ground at 205 px takes 0 Bunker Buster shrapnel').toBe(0);

    // 3. Firewall link (mask 56 = NAPALM I-III) deals 0 damage and 0 burn beyond the 180 px wall.
    const wWall = makeWorld(fam(NAPALM, 3), 6);
    const wp = wWall.players[0];
    wp.x = wp.prevX = fxFromInt(110);
    wp.y = wp.prevY = fxFromInt(344);
    step(wWall, FOCUS | INPUT_BIT.RIGHT, 0, 60);
    const anchors = plantedAnchors(wWall);
    expect(anchors.length).toBeGreaterThanOrEqual(2);
    const wallY = wp.y - getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    for (const a of anchors) {
      expect(a.y - a.anchorRadiusFx).toBeGreaterThanOrEqual(wallY);
    }
    const midXPx = Math.trunc((anchors[0]!.x + anchors[1]!.x) / 2) / PX;
    const beyondAir = spawnEnemy(wWall, midXPx, 344 - 186, 'air', 2_000_000, 3);
    const beyondGround2 = spawnEnemy(wWall, midXPx, 344 - 186, 'ground', 2_000_000, 3);
    for (let t = 0; t < 45; t++) {
      step(wWall, 0);
      pin(beyondAir, midXPx, 344 - 186);
      pin(beyondGround2, midXPx, 344 - 186);
    }
    expect(beyondAir.maxHpSub - beyondAir.hpSub, 'Firewall air beyond 180 px = 0 dmg').toBe(0);
    expect(beyondGround2.maxHpSub - beyondGround2.hpSub, 'Firewall ground beyond 180 px = 0 dmg').toBe(0);
    expect(beyondAir.burnTicks).toBe(0);
    expect(beyondGround2.burnTicks).toBe(0);
  });

  it('pinned flak shell at the 180 px wall evaluates exact 80% far falloff on an r3 enemy at 183 px (near edge 180 px)', () => {
    const world = makeWorld(0, 6);
    const p = world.players[0];
    p.y = p.prevY = fxFromInt(344);
    const centerEmitter = getWeaponTier(QUIET.weapons.wpn_flame, 6).emitters[0]!;
    const expectedFarSub = Math.trunc((centerEmitter.damageSub * 8_000) / BPS_ONE);
    // Enemy at 183 px ahead with r = 3 px -> nearest edge sits at exact 180 px hard cap.
    const target = spawnEnemy(world, PLAYER_X_PX, 344 - 183, 'air', 2_000_000, 3);
    const volley = volleyAt(world, FIRE);
    // Keep only the center shell to isolate exact single-shell falloff.
    for (const s of volley) {
      if (s.vx !== 0) s.active = false;
    }
    for (let t = 0; t < 25; t++) {
      step(world, 0);
      pin(target, PLAYER_X_PX, 344 - 183);
    }
    expect(target.maxHpSub - target.hpSub).toBe(expectedFarSub);
    // Analytic `bossVolleyExpectation` matches exact 80% far falloff on the same pinned shell.
    const tier = getWeaponTier(TABLES.weapons.wpn_flame, 6);
    const single = { ...tier, emitters: [centerEmitter] };
    const pinnedGeo = { cx: p.x, cy: p.y, tx: p.x, ty: p.y - 183 * PX, tr: 3 * PX };
    expect(WEAPON_BEHAVIORS.wpn_flame.bossVolleyExpectation(TABLES, single, 6, 0, pinnedGeo, false)).toBe(expectedFarSub * BPS_ONE);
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
      const p1 = phase === 0 ? FOCUS : phase === 1 ? FIRE : phase === 2 ? FIRE | INPUT_BIT.LEFT : FIRE;
      const p2 = phase === 3 ? FIRE | INPUT_BIT.RIGHT : FIRE;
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
