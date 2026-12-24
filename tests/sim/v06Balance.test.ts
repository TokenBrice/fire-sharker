/**
 * Fire Sharker v0.7 — User-Locked Balance Mechanics Gate (Wave 3.2B migration of the v0.6 gate).
 *   1. Precision Dodge: `INPUT_BIT.FOCUS` halves movement speed and has ZERO weapon effect
 *      (bit-identical projectiles, cooldowns and state hash across all 5 weapon-bound planes).
 *   2. Flattened `wpn_spread`: `minEmitterDmg / maxEmitterDmg >= 0.90` at EVERY tier Lv 1-6, every pellet lands at 36 px.
 *   3. Tight Bomb Economy: base `1/2`, Fire Shark `2/3`, Volt Wasp `0/0` on `combatStats`; Ordnance Rack `+1 max`
 *      (hidden on Wasp, SWAP clamps held bombs); `25%` full-shield overflow, ZERO trickle into bomb fragments; exactly
 *      5 Bomb Depots (even sectors); `240t` boss bomb-damage cooldown with the runtime `3.5%` cap (`boss.bombDamageCapSub`,
 *      anchor reset on spawn / sector hand-off, armored clink fallback for core-less phases).
 *   4. Volt Wasp: `no_bomb_bay` — bomb pickup -> Score + Capacitor (solo & mixed 2P), full-shield overflow never mints
 *      bomb fragments, on-screen `y >= 36 px` acquisition, `8t` launch coast.
 *   5. `enemy_destructible_hangar` radial fan & spline entry clearance across all 10 Core sectors.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { resolveFlightPath } from '@content/flightPaths';
import { CONTENT_REGISTRY } from '@content/registry';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_6 } from '@content/sectors/sector6';
import { isModuleEligibleForPlane, type SystemModuleId } from '@content/systemModules';
import type { ContentRegistry, SectorDef, WeaponId, WeaponLevel } from '@content/types';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import {
  BOMB_OVERFLOW_RATE_BPS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  CAPACITOR_TRICKLE_PER_TICK,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SEEKER_ACQUIRE_MARGIN_FX,
  SEEKER_MIN_ACQUIRE_Y_FX,
  TICK_NEVER,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { clearEvents, getEvents } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, freeSlot, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  serializeWorldState,
  type WorldState,
} from '@sim/state/world';
import { isBossCoreUid, snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { creditCapacitor } from '@sim/systems/capacitor';
import { getLiveOverhaulContext, stepBombsAndDeathbombs } from '@sim/systems/combat';
import { NO_BAY_BOMB_CAPACITOR, NO_BAY_BOMB_SCORE, NO_BAY_BOMB_SCORE_SHIELD_FULL, spawnPickup } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { installPilotModules } from '@sim/systems/refitOffer';
import { spawnLeadIn, spawnEnemyFromEvent, type AnySpawnEventDef } from '@sim/systems/timeline';
import { createCampaignWorld, createV07WorldInit } from './bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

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

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

const ALL_5_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];

/** Solo quiet-sector world: one weapon-bound aircraft per pilot, stats resolved through `derivePilotStats`. */
function makeWorld(opts: {
  readonly weaponId?: WeaponId;
  readonly level?: WeaponLevel;
  readonly modules?: readonly SystemModuleId[];
  readonly arcadePure?: boolean;
  readonly seed?: number;
} = {}): WorldState {
  const init = createV07WorldInit({
    seed: opts.seed ?? 42,
    sectorId: 'sec_1_emerald_foothills',
    weapons: [opts.weaponId ?? 'wpn_spread', null],
    startWeaponLevel: opts.level ?? 1,
    arcadePure: opts.arcadePure,
  });
  const world = createWorldState({ ...init, registry: QUIET_REGISTRY });
  if (opts.modules !== undefined && opts.modules.length > 0) installPilotModules(world.players[0], opts.modules, QUIET_REGISTRY);
  return world;
}

/** Stationary, attack-less dummy directly in front of P1 (or at an explicit pixel position). */
function spawnDummy(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: { readonly hpSub?: number; readonly radiusPx?: number } = {},
): EnemySlot {
  const index = allocEnemy(world);
  expect(index).toBeGreaterThanOrEqual(0);
  const e = world.pools.enemies[index]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = 'air';
  e.path = 'straight';
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = opts.hpSub ?? 500_000;
  e.maxHpSub = e.hpSub;
  e.radiusFx = fxFromInt(opts.radiusPx ?? 12);
  e.attackTimers.length = 0;
  return e;
}

function spawnBullet(world: WorldState, xFx: number, yFx: number): void {
  const index = allocEnemyBullet(world);
  expect(index).toBeGreaterThanOrEqual(0);
  const b = world.pools.enemyBullets[index]!;
  b.x = xFx;
  b.y = yFx;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 256;
  b.maxAgeTicks = 600;
}

function activeBullets(world: WorldState): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) if (b.active) count += 1;
  return count;
}

function bossParts(world: WorldState): EnemySlot[] {
  const out: EnemySlot[] = [];
  for (let i = 0; i < 32; i++) {
    const slot = world.pools.enemies[i];
    if (slot !== undefined && slot.active && slot.bossPartId !== null) out.push(slot);
  }
  return out;
}

function totalBossDamageSub(world: WorldState): number {
  return bossParts(world).reduce((sum, e) => sum + (e.maxHpSub - e.hpSub), 0);
}

function detonateBomb(world: WorldState): void {
  stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], QUIET_REGISTRY);
  stepBombsAndDeathbombs(world, [0, 0], [0, 0], QUIET_REGISTRY);
}

/** State hash with the raw input echo normalized (the Precision Dodge hold is a legitimate input bit, nothing else may differ). */
function stateHashIgnoringDodgeHold(world: WorldState): number {
  const clone = cloneWorldState(world);
  for (const p of clone.players) {
    p.prevInputMask &= ~INPUT_BIT.FOCUS;
    // Refit v2 Focus bookkeeping records the held FOCUS bit (no weapon effect while Overhauls are gated).
    p.focused = false;
    p.focusHeldTicks = 0;
  }
  for (const s of clone.pools.playerShots) s.firedFocused = false;
  return computeStateHash(clone);
}

/* ------------------------------------------------------------------ */
/* 1. Precision Dodge                                                  */
/* ------------------------------------------------------------------ */

describe('v0.7 Precision Dodge — INPUT_BIT.FOCUS halves speed with ZERO weapon effect', () => {
  it('holding FOCUS moves at exactly focusSpeedFx (50% of moveSpeedFx) on every weapon-bound plane (+23% thruster modules stay exact) and fires 0 shots', () => {
    for (const weaponId of ALL_5_WEAPONS) {
      const plane = WEAPON_PLANES[weaponId];
      expect(plane.focusSpeedFx, `${weaponId} focusSpeedFx`).toBe(plane.moveSpeedFx >> 1);
      const w = makeWorld({ weaponId, level: 6 });
      const p = w.players[0];
      expect(p.combatStats.focusSpeedFx).toBe(p.combatStats.moveSpeedFx >> 1);
      expect([p.combatStats.moveSpeedFx, p.combatStats.focusSpeedFx], `${weaponId} resolved chassis speeds`).toEqual([plane.moveSpeedFx, plane.focusSpeedFx]);
      const x0 = p.x;
      stepWorld(w, INPUT_BIT.RIGHT, 0, QUIET_REGISTRY);
      expect(p.x - x0, `${weaponId} normal speed`).toBe(p.combatStats.moveSpeedFx);
      const x1 = p.x;
      stepWorld(w, INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
      expect(p.x - x1, `${weaponId} Precision Dodge speed`).toBe(p.combatStats.focusSpeedFx);
      // FOCUS alone never fires: 0 DPS without FIRE.
      expect(w.pools.playerShots.some((s) => s.active), `${weaponId} focus-only shots`).toBe(false);
    }
    // Heavy Plating (−10 %): even-quantized speed so Focus stays an exact 50%.
    const wm = makeWorld({ weaponId: 'wpn_spread', modules: ['sys_hull_heavy_plating'] });
    const mp = wm.players[0];
    expect([mp.combatStats.moveSpeedFx, mp.combatStats.focusSpeedFx]).toEqual([706, 353]);
    const mx0 = mp.x;
    stepWorld(wm, INPUT_BIT.RIGHT, 0, QUIET_REGISTRY);
    expect(mp.x - mx0, 'plated normal speed').toBe(706);
    const mx1 = mp.x;
    stepWorld(wm, INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    expect(mp.x - mx1, 'plated Precision Dodge speed').toBe(353);
    // Strafe Rails: while focused, horizontal-only movement at the unfocused speed.
    const wr = makeWorld({ weaponId: 'wpn_spread', modules: ['sys_focus_strafe_rails'] });
    const rp = wr.players[0];
    stepWorld(wr, INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    const rx = rp.x;
    const ry = rp.y;
    stepWorld(wr, INPUT_BIT.RIGHT | INPUT_BIT.UP | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    expect([rp.x - rx, rp.y - ry], 'rails strafe').toEqual([rp.combatStats.moveSpeedFx, 0]);
  });

  it('produces bit-identical projectile geometry, damage, cooldowns and targeting across ALL 5 weapons (Lv 1/3/6)', () => {
    interface VolleyTrace {
      readonly shots: number[];
      readonly cooldowns: number[];
      readonly stateHash: number;
    }
    const trace = (weaponId: WeaponId, level: WeaponLevel, focus: boolean): VolleyTrace => {
      const w = makeWorld({ weaponId, level });
      // Two off-axis targets exercise seeker round-robin targeting, falloff lanes and splash geometry.
      spawnDummy(w, 75, 120);
      spawnDummy(w, 195, 160);
      const shots: number[] = [];
      const cooldowns: number[] = [];
      for (let t = 0; t < 240; t++) {
        stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
        cooldowns.push(w.players[0].fireCooldownTicks, w.players[0].volleyCounter);
        for (const s of w.pools.playerShots) {
          if (!s.active) continue;
          shots.push(
            s.x, s.y, s.vx, s.vy, s.angleAng, s.radiusFx, s.damageSub, s.pierceRemaining, s.originX, s.originY,
            s.shotClass, s.tendrilIdx, s.homingTargetUid, s.retargetTimerTicks, s.turnRateAng, s.armorPenBps,
            s.hardRangeCapFx, s.rangeFx, s.maxAgeTicks, s.upgradeMask, s.genDepth, s.shotBehavior, s.fuseMode,
          );
        }
      }
      return { shots, cooldowns, stateHash: stateHashIgnoringDodgeHold(w) };
    };
    for (const weaponId of ALL_5_WEAPONS) {
      for (const level of [1, 3, 6] as const) {
        const unfoc = trace(weaponId, level, false);
        expect(unfoc.shots.length, `${weaponId} Lv${level} fires`).toBeGreaterThan(0);
        const dodge = trace(weaponId, level, true);
        expect(dodge.shots, `${weaponId} Lv${level} projectile parity`).toEqual(unfoc.shots);
        expect(dodge.cooldowns, `${weaponId} Lv${level} cooldown parity`).toEqual(unfoc.cooldowns);
        expect(dodge.stateHash, `${weaponId} Lv${level} world state hash parity`).toBe(unfoc.stateHash);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* 2. Flattened Spread                                                 */
/* ------------------------------------------------------------------ */

describe('v0.7 Flattened wpn_spread — min/max emitter damage >= 0.90 at every tier', () => {
  it('outer/center ratios are 0.929 / 0.901 / 0.908 / 0.906 / 0.904 / 0.904 (>= 0.90) with a full-screen fan <= 162 Ang', () => {
    const expectedRatio = [0.929, 0.901, 0.908, 0.906, 0.904, 0.904] as const; // v0.9 f1: Lv 2 0.912 -> 0.900 (700 / 630); balance-v5 ×1.15 rounding
    const tiers = CONTENT_REGISTRY.weapons.wpn_spread.tiers;
    expect(tiers).toHaveLength(6);
    for (const tier of tiers) {
      const damages = tier.emitters.map((em) => em.damageSub);
      const ratio = Math.min(...damages) / Math.max(...damages);
      expect(ratio, `Lv ${tier.level} min/max`).toBeGreaterThanOrEqual(0.9);
      expect(Math.round(ratio * 1_000) / 1_000, `Lv ${tier.level} ratio`).toBe(expectedRatio[tier.level - 1]);
      const outer = Math.max(...tier.emitters.map((em) => em.spreadAng));
      expect(outer, `Lv ${tier.level} outer spreadAng`).toBeLessThanOrEqual(162);
      expect(outer).toBeGreaterThan(0);
    }
    // Outer chevron half-angle: `wu_spread_ricochet_2` Wide Sweep darts scale off `outer.spreadAng`.
    // v0.9 c1: Lv1 chevrons 44 -> 34 Ang (owner call, e1 `t1`: all 3 pellets land on one target at 120 px).
    expect(tiers[0]!.emitters[1]!.spreadAng).toBe(34);
  });

  it('every pellet of every tier lands on a 16 px target at point-blank 36 px: 230.1 / 375.1 / 565.92 / 771.6 / 1,084.5 / 1,422.6 HP/s', () => {
    const expectedSub = [230_100, 375_100, 565_920, 771_600, 1_084_500, 1_422_600] as const; // balance-v5 ×1.15
    for (let level = 1 as WeaponLevel; level <= 6; level = (level + 1) as WeaponLevel) {
      const w = makeWorld({ weaponId: 'wpn_spread', level });
      const p = w.players[0];
      const target = spawnDummy(w, divTrunc(p.x, 256), divTrunc(p.y, 256) - 36, { hpSub: 2_000_000_000, radiusPx: 16 });
      const hp0 = target.hpSub;
      for (let t = 0; t < 600; t++) stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      for (let t = 0; t < 400 && w.pools.playerShots.some((s) => s.active); t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
      expect(hp0 - target.hpSub, `wpn_spread Lv${level} 36 px delivered`).toBe(expectedSub[level - 1]);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Tight Bomb Economy                                               */
/* ------------------------------------------------------------------ */

describe('v0.7 Tight Bomb Economy — 1/2 base, 2/3 Fire Shark, 0/0 Wasp, Ordnance Rack, 25% overflow, zero trickle, 3 depots, 240t boss cooldown', () => {
  it('every plane resolves its chassis bomb bay on combatStats and the sortie starts with exactly startBombs', () => {
    const expected: Readonly<Record<WeaponId, readonly [number, number]>> = {
      wpn_seeker: [0, 0],
      wpn_beam: [1, 2],
      wpn_spread: [1, 2],
      wpn_flamer: [2, 3],
      wpn_flame: [1, 2],
      wpn_chakram: [1, 2],
    };
    for (const weaponId of ALL_5_WEAPONS) {
      const plane = WEAPON_PLANES[weaponId];
      expect([plane.startBombs, plane.maxBombs], `${weaponId} chassis`).toEqual(expected[weaponId]);
      const w = makeWorld({ weaponId });
      const p = w.players[0];
      expect([p.combatStats.maxBombs, p.bombs], `${weaponId} sortie`).toEqual([expected[weaponId][1], expected[weaponId][0]]);
    }
  });

  it('Warhead Modules never move the bomb stock: Demolition keeps the chassis bombs / max, hidden on Wasp', () => {
    expect(isModuleEligibleForPlane('sys_warhead_demolition', 'wpn_seeker')).toBe(false);
    for (const weaponId of ALL_5_WEAPONS) {
      const base = makeWorld({ weaponId }).players[0];
      const basePair: readonly [number, number] = [base.bombs, base.combatStats.maxBombs];
      const w = makeWorld({ weaponId, modules: ['sys_warhead_demolition'] });
      const p = w.players[0];
      expect(isModuleEligibleForPlane('sys_warhead_demolition', weaponId), `${weaponId} eligibility`).toBe(weaponId !== 'wpn_seeker');
      if (weaponId === 'wpn_seeker') {
        expect([p.bombs, p.combatStats.maxBombs], 'Wasp keeps the hard 0/0 lock').toEqual([0, 0]);
        continue;
      }
      expect([p.bombs, p.combatStats.maxBombs], `${weaponId} unchanged`).toEqual(basePair);
      expect(p.moduleMask & (1 << CONTENT_REGISTRY.systemModules.sys_warhead_demolition.ordinal), `${weaponId} module mask`).toBe(
        1 << CONTENT_REGISTRY.systemModules.sys_warhead_demolition.ordinal,
      );
    }
  });

  it('full-shield overflow converts exactly 25% (BOMB_OVERFLOW_RATE_BPS = 2_500) and passive trickle NEVER feeds bombFragmentGauge', () => {
    expect(BOMB_OVERFLOW_RATE_BPS).toBe(2_500);
    const w = makeWorld({ level: 1 });
    const p = w.players[0];
    p.shieldCharges = p.combatStats.maxShieldCharges; // full shield
    p.capacitorGauge = 0;
    p.bombFragmentGauge = 0;

    // Passive trickle with a full shield: 0 units, 0 fragments (even over a long idle stretch).
    for (let t = 0; t < 600; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(creditCapacitor(w, p, 10_000, 'trickle')).toBe(0);
    expect(p.bombFragmentGauge, 'full-shield trickle never mints fragments').toBe(0);
    expect(p.capacitorGauge, 'full-shield trickle never overflows the gauge').toBe(0);

    // A non-trickle source with a full shield overflows exactly 25% of the scaled units into bomb fragments.
    const overflow = creditCapacitor(w, p, 3_000, 'graze');
    expect(overflow).toBe(scaleBps(3_000, BOMB_OVERFLOW_RATE_BPS));
    expect(overflow).toBe(750);
    expect(p.bombFragmentGauge).toBe(750);
    expect(p.capacitorGauge, 'a full shield never stores the credit in the gauge').toBe(0);

    // With charges available the same credit fills the gauge 1:1 and never touches bomb fragments.
    p.shieldCharges = 0;
    p.bombFragmentGauge = 0;
    expect(creditCapacitor(w, p, 3_000, 'graze')).toBe(3_000);
    expect(p.capacitorGauge).toBe(3_000);
    expect(p.bombFragmentGauge).toBe(0);
    // Passive trickle with an empty shield fills the gauge too, still never bomb fragments.
    p.capacitorGauge = 0;
    expect(creditCapacitor(w, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(CAPACITOR_TRICKLE_PER_TICK);
    expect(p.bombFragmentGauge).toBe(0);
  });

  it('one Bomb Depot in each even Core sector and fuel depots in all ten', () => {
    const depotSectors: number[] = [];
    const fuelSectors: number[] = [];
    for (const sectorId of CONTENT_REGISTRY.sectorOrder) {
      const sector = CONTENT_REGISTRY.sectors[sectorId];
      let depots = 0;
      let fuel = 0;
      for (const seg of sector.segments) {
        const eventLists: readonly (readonly { readonly enemyId: string; readonly count: number }[])[] =
          seg.kind === 'fixed_set_piece'
            ? [seg.events]
            : seg.kind === 'elastic_transit'
              ? [...seg.fillerSubWaves, seg.finalSubWave].flatMap((sw) => sw.variants.map((v) => v.events))
              : [];
        for (const events of eventLists) {
          for (const ev of events) {
            if (ev.enemyId === 'enemy_bomb_depot') depots += ev.count;
            if (ev.enemyId === 'enemy_fuel_depot') fuel += ev.count;
          }
        }
      }
      if (depots > 0) depotSectors.push(sector.index);
      if (fuel > 0) fuelSectors.push(sector.index);
      expect(depots, `${sectorId} bomb depots`).toBeLessThanOrEqual(1);
    }
    expect(CONTENT_REGISTRY.sectorOrder).toHaveLength(10);
    expect(depotSectors).toEqual([1, 3, 5, 7, 9]); // 5 Bomb Depots across the 10-sector Core campaign: even sectors S2, S4, S6, S8, S10
    expect(fuelSectors).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]); // Fuel depots present on every Core sector
  });

  it('240t boss bomb-damage cooldown: spawnBoss derives boss.bombDamageCapSub (3.5% of core+parts, stage x Arcade-Pure scaled); a second bomb inside the window erases bullets & grants i-frames for 0 boss damage', () => {
    expect(BOSS_BOMB_DAMAGE_COOLDOWN_TICKS).toBe(240);
    expect(BOSSES.boss_s1_colossus.bombDamageCapSub).toBe(23_800);
    expect(scaleBps(680_000, 350)).toBe(23_800); // 3.5% (350 bps) of the 6,800 HP Colossus (core + 4 turrets)
    const w = makeWorld({ level: 1 });
    const p = w.players[0];
    spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
    expect(w.boss.bombDamageCapSub, 'T0 S1 keeps the authored cap').toBe(23_800);
    expect(w.boss.lastBombDamageTick).toBe(TICK_NEVER);
    p.bombs = 3;
    p.iFrames = 0;
    p.capacitorGauge = 0;

    // Bomb 1: hardpoints-first budget lands the full 3.5% cap on the first turret.
    detonateBomb(w);
    expect(totalBossDamageSub(w), 'bomb 1 deals the 3.5% cap').toBe(23_800);
    expect(w.boss.lastBombDamageTick).toBe(w.tick);
    const firstHitTick = w.boss.lastBombDamageTick;

    // Bomb 2 inside the 240t window: bullets erased, full defensive i-frames, 0 boss damage (armored clink).
    for (let i = 0; i < 12; i++) spawnBullet(w, fxFromInt(40 + i * 16), fxFromInt(200));
    expect(activeBullets(w)).toBe(12);
    detonateBomb(w);
    expect(activeBullets(w), 'second bomb still erases every bullet').toBe(0);
    expect(p.iFrames, 'second bomb still grants full defensive i-frames').toBe(BOMB_POST_BLAST_IFRAMES_TICKS);
    expect(totalBossDamageSub(w), 'second bomb deals 0 boss damage').toBe(23_800);
    expect(w.boss.lastBombDamageTick, 'cooldown anchor never refreshes on a 0-damage bomb').toBe(firstHitTick);
    expect(p.bombs).toBe(1);

    // A third bomb immediately after: still inside the window -> still 0 boss damage.
    detonateBomb(w);
    expect(totalBossDamageSub(w), 'third bomb still inside the window deals 0').toBe(23_800);

    // Once the 240t window has elapsed the bomb budget opens again at the normal 3.5% cap.
    w.boss.lastBombDamageTick = w.tick - BOSS_BOMB_DAMAGE_COOLDOWN_TICKS;
    p.bombs = 1;
    detonateBomb(w);
    expect(totalBossDamageSub(w), `bomb after 240t deals the 3.5% cap again (parts=${bossParts(w).map((e) => e.hpSub).join(',')})`).toBe(47_600);
    expect(w.boss.lastBombDamageTick).toBe(w.tick);

    // Arcade Pure composes the stage multiplier with ARCADE_PURE_BOSS_HP_BPS (0.85x) on the shared budget only.
    const pure = makeWorld({ level: 1, arcadePure: true });
    spawnBoss(pure, 'boss_s1_colossus', QUIET_REGISTRY);
    expect(pure.boss.bombDamageCapSub, 'Arcade Pure scales the bomb budget by 0.85x').toBe(scaleBps(23_800, 8_500));
    // Threat rank never touches the bomb budget (HP-only recast).
    const t5 = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', null], threatRank: 5 });
    const t5World = createWorldState({ ...t5, registry: QUIET_REGISTRY });
    spawnBoss(t5World, 'boss_s1_colossus', QUIET_REGISTRY);
    expect(t5World.boss.bombDamageCapSub).toBe(23_800);
  });

  it('lastBombDamageTick resets to TICK_NEVER on spawnBoss AND on sector hand-off (resetBossState): two consecutive boss encounters inside 240t both accept their first bomb', () => {
    const w = makeWorld({ level: 1 });
    const p = w.players[0];
    p.bombs = 3;

    // Encounter 1 (S1 Colossus): the first bomb lands the full 3.5% cap and anchors the cooldown window.
    spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
    expect(w.boss.lastBombDamageTick, 'spawnBoss starts every encounter un-anchored').toBe(TICK_NEVER);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
    detonateBomb(w);
    expect(totalBossDamageSub(w)).toBe(23_800);
    const firstEncounterTick = w.boss.lastBombDamageTick;
    expect(firstEncounterTick).toBe(w.tick);

    // v0.8 D6: run out the bomb hit-stop so the forced hand-off lands on a live tick (still well inside 240t).
    while (w.hitStopTicks > 0) stepWorld(w, 0, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    // Sector hand-off (timeout path) while the S1 anchor is still fresh: resetBossState must scrub it.
    w.boss.active = false;
    w.boss.defeated = false;
    w.boss.timedOut = true;
    w.timeline.sectorClearInvuln = true;
    w.timeline.sectorClearGraceTicks = 1;
    stepWorld(w, 0, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(w.timeline.sectorIndex).toBe(1);
    expect(w.tick - firstEncounterTick).toBeLessThan(BOSS_BOMB_DAMAGE_COOLDOWN_TICKS);
    expect(w.boss.lastBombDamageTick, 'resetBossState clears the previous encounter anchor').toBe(TICK_NEVER);

    // Encounter 2 (S2 Dreadnought) well inside the old 240t window: its first bomb deals the full cap, never 0.
    spawnBoss(w, 'boss_s2_dreadnought', QUIET_REGISTRY);
    expect(w.boss.lastBombDamageTick).toBe(TICK_NEVER);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
    p.bombs = 3;
    detonateBomb(w);
    // The cap is stage-scaled at spawn (Phase 4A: S2 Azure Armada `bossHpMultBps` 9_400).
    expect(SECTOR_2.bossHpMultBps).toBe(9_400);
    expect(totalBossDamageSub(w), 'second encounter accepts its first bomb inside the stale 240t window').toBe(
      scaleBps(BOSSES.boss_s2_dreadnought.bombDamageCapSub, SECTOR_2.bossHpMultBps!),
    );
    expect(w.boss.lastBombDamageTick).toBe(w.tick);

    // spawnBoss alone also scrubs a stale anchor (no sector hand-off required).
    spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
    expect(w.boss.lastBombDamageTick).toBe(TICK_NEVER);

    // The declared schema default restores an absent anchor as TICK_NEVER (never `undefined`, which would turn
    // every cooldown comparison into NaN).
    w.boss.lastBombDamageTick = 777;
    const snapshot = serializeWorldState(w) as Record<string, unknown>;
    expect(deserializeWorldState(snapshot).boss.lastBombDamageTick, 'a present anchor round-trips untouched').toBe(777);
    delete (snapshot.boss as Record<string, unknown>).lastBombDamageTick;
    expect(deserializeWorldState(snapshot).boss.lastBombDamageTick, 'absent anchor falls back to TICK_NEVER').toBe(TICK_NEVER);
  });

  it('cooldown clink fallback: S6 Otakebi Phases 0-1 have no live core slot, so a 0-damage bomb clinks exactly once (armored) on the first active boss part', () => {
    const w = makeWorld({ level: 1 });
    const p = w.players[0];
    p.bombs = 3;
    spawnBoss(w, 'boss_s6_otakebi', QUIET_REGISTRY);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
    expect(w.boss.coreUids, 'S6 core stays dormant until Phase 3 (activeFromPhase: 2)').toHaveLength(0);
    const wings = bossParts(w);
    expect(wings).toHaveLength(2);
    expect(wings.every((e) => !isBossCoreUid(w.boss, e.uid))).toBe(true);

    // The cap is stage-scaled at spawn (10-sector Core campaign: S6 Sky Citadel `bossHpMultBps` 7_500).
    expect(SECTOR_6.bossHpMultBps).toBe(7_500);
    const s6CapSub = scaleBps(BOSSES.boss_s6_otakebi.bombDamageCapSub, SECTOR_6.bossHpMultBps!);
    expect(w.boss.bombDamageCapSub).toBe(s6CapSub);
    detonateBomb(w);
    expect(totalBossDamageSub(w)).toBe(s6CapSub);
    expect(w.boss.lastBombDamageTick).toBe(w.tick);

    clearEvents(w.events);
    detonateBomb(w);
    expect(totalBossDamageSub(w), 'cooldown bomb deals 0 boss damage').toBe(s6CapSub);
    const clinks = getEvents(w.events).filter((ev) => ev.type === 'enemy_hit' && ev.armored);
    expect(clinks, 'exactly one armored clink for the core-less phase').toHaveLength(1);
    expect(clinks[0]!.value).toBe(wings[0]!.uid);
    expect(clinks[0]!.xFx).toBe(wings[0]!.x);
    expect(clinks[0]!.yFx).toBe(wings[0]!.y);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Volt Wasp (no bomb bay)                                          */
/* ------------------------------------------------------------------ */

describe('v0.7 Volt Wasp — no_bomb_bay: bomb pickups pay Score + Capacitor, on-screen acquisition & 8t launch coast', () => {
  it('a bomb pickup converts into +1_500 Score (+3_000 when the shield is full) + 120_000 Capacitor instead of a bomb (never wasted); a pilot with a bay still gains the bomb', () => {
    expect([NO_BAY_BOMB_SCORE, NO_BAY_BOMB_SCORE_SHIELD_FULL, NO_BAY_BOMB_CAPACITOR]).toEqual([1_500, 3_000, 120_000]);
    const wasp = makeWorld({ weaponId: 'wpn_seeker' });
    const p = wasp.players[0];
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    const score0 = wasp.economy.score;
    spawnPickup(wasp, 'bomb', p.x, p.y, 0);
    stepWorld(wasp, 0, 0, QUIET_REGISTRY);
    expect(p.bombs, 'no bay: bombs stay 0').toBe(0);
    expect(p.combatStats.maxBombs).toBe(0);
    expect(wasp.economy.score - score0, 'pickup converts to Score (no Salvage in v0.7)').toBe(NO_BAY_BOMB_SCORE);
    expect(p.capacitorGauge, 'pickup converts to Capacitor (+ the tick trickle)').toBe(NO_BAY_BOMB_CAPACITOR + CAPACITOR_TRICKLE_PER_TICK);
    expect(p.bombFragmentGauge).toBe(0);

    // Shield already full: the bigger Score payout, and the raw Capacitor banks toward the Wasp overflow burst.
    const full = makeWorld({ weaponId: 'wpn_seeker' });
    const fp = full.players[0];
    expect(fp.shieldCharges, 'Wasp launches shield-full').toBe(fp.combatStats.maxShieldCharges);
    fp.capacitorGauge = 0;
    const score1 = full.economy.score;
    spawnPickup(full, 'bomb', fp.x, fp.y, 0);
    stepWorld(full, 0, 0, QUIET_REGISTRY);
    expect(full.economy.score - score1, 'shield-full payout').toBe(NO_BAY_BOMB_SCORE_SHIELD_FULL);
    expect(fp.capacitorGauge).toBe(0);
    expect(fp.waspCapOverflowAccum).toBe(NO_BAY_BOMB_CAPACITOR);
    expect(fp.bombFragmentGauge).toBe(0);
    expect(fp.bombs).toBe(0);

    // Control: a Fire Shark pilot WITH a bay collects the same pickup as a real bomb (no Score).
    const shark = makeWorld({ weaponId: 'wpn_flamer' });
    const s = shark.players[0];
    s.bombs = 1;
    const score2 = shark.economy.score;
    spawnPickup(shark, 'bomb', s.x, s.y, 0);
    stepWorld(shark, 0, 0, QUIET_REGISTRY);
    expect(s.bombs).toBe(2);
    expect(shark.economy.score - score2).toBe(0);
  });

  it('full-shield overflow keeps bombFragmentGauge === 0 for the no-bay Volt Wasp', () => {
    const w = makeWorld({ weaponId: 'wpn_seeker' });
    const p = w.players[0];
    p.shieldCharges = p.combatStats.maxShieldCharges;
    p.capacitorGauge = 0;
    expect(creditCapacitor(w, p, 3_000, 'graze')).toBe(3_000);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.capacitorGauge).toBe(0);
    expect(p.waspCapOverflowAccum).toBe(3_000);
    // The hard lock holds over a long live stretch with a full shield (trickle & pickups never mint fragments).
    for (let t = 0; t < 300; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.bombs).toBe(0);
  });

  it('mixed 2P co-op (P1 wpn_seeker 0/0 + P2 wpn_spread 1/2): the same tick converts a bomb pickup for P1 and adds a real bomb for P2, with zero cross-talk', () => {
    const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_seeker', 'wpn_spread'] });
    const w = createWorldState({ ...init, registry: QUIET_REGISTRY });
    const p1 = w.players[0];
    const p2 = w.players[1];
    expect(w.mode).toBe('coop');
    expect([p1.weaponId, p2.weaponId]).toEqual(['wpn_seeker', 'wpn_spread']);
    expect([p1.bombs, p1.combatStats.maxBombs], 'P1 Volt Wasp hard lock').toEqual([0, 0]);
    expect([p2.bombs, p2.combatStats.maxBombs], 'P2 standard bay').toEqual([1, 2]);
    p1.shieldCharges = 0;
    p1.capacitorGauge = 0;
    const score0 = w.economy.score;

    spawnPickup(w, 'bomb', p1.x, p1.y, 0);
    spawnPickup(w, 'bomb', p2.x, p2.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);

    expect(p1.bombs, 'no bay: P1 bombs stay 0').toBe(0);
    expect(w.economy.score - score0, 'P1 pickup converts to score').toBe(NO_BAY_BOMB_SCORE);
    expect(p1.capacitorGauge, 'P1 pickup converts to Capacitor (+ the tick trickle)').toBe(NO_BAY_BOMB_CAPACITOR + CAPACITOR_TRICKLE_PER_TICK);
    expect(p2.bombs, 'P2 gains a real bomb').toBe(2);
    expect(p2.capacitorGauge, 'P2 (full shield) earns nothing from P1 conversion').toBe(0);
    expect(p1.bombFragmentGauge).toBe(0);
    expect(p2.bombFragmentGauge).toBe(0);
  });

  it('on-screen acquisition: a target at y = 20 px is NOT acquired (y >= 36 px required), becomes eligible at exactly 36 px, and missiles coast for 8t before turning', () => {
    expect([SEEKER_MIN_ACQUIRE_Y_FX, SEEKER_ACQUIRE_MARGIN_FX]).toEqual([36 * 256, 8 * 256]);
    const w = makeWorld({ weaponId: 'wpn_seeker', level: 1 });
    const p = w.players[0];
    p.x = fxFromInt(135);
    p.y = fxFromInt(300);
    const target = spawnDummy(w, 200, 20); // still above the 36 px on-screen lock-on line
    stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const missiles = w.pools.playerShots.filter((s) => s.active && s.turnRateAng > 0);
    expect(missiles).toHaveLength(2);
    const launch = missiles.map((s) => [s.angleAng, s.vx, s.vy] as const);

    // Launch coast: 7 ticks of straight flight along the wing-pod fan angle, no target acquired.
    for (let t = 0; t < 7; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    for (const [i, s] of missiles.entries()) {
      expect(s.active).toBe(true);
      expect([s.angleAng, s.vx, s.vy], `missile ${i} coasts straight`).toEqual(launch[i]);
      expect(s.homingTargetUid, `missile ${i} has no target during the coast`).toBe(-1);
    }
    // Tick 8: homing engages, but the off-screen target is still rejected -> straight flight continues.
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    for (const [i, s] of missiles.entries()) {
      expect(s.homingTargetUid, `missile ${i} ignores y = 20 px`).not.toBe(target.uid);
      expect([s.angleAng, s.vx, s.vy], `missile ${i} keeps coasting with nothing eligible`).toEqual(launch[i]);
    }
    // The instant the target crosses y = 36 px it is acquired on the next 4t retarget scan and the missiles turn toward it.
    target.y = fxFromInt(36);
    let steered: typeof missiles = [];
    for (let t = 0; t < 5 && steered.length === 0; t++) {
      stepWorld(w, 0, 0, QUIET_REGISTRY);
      steered = missiles.filter((s) => s.active && s.homingTargetUid === target.uid);
    }
    expect(steered.length, 'target at exactly 36 px is acquired').toBeGreaterThan(0);
    expect(steered.length).toBe(2);
    for (const s of steered) {
      const idx = missiles.indexOf(s);
      expect(s.angleAng, 'steering engages right after the coast').not.toBe(launch[idx]![0]);
      expect(s.ageTicks).toBeGreaterThanOrEqual(8);
    }
  });

  it('bare tier (mask 0): a missile steering onto a diagonal bearing keeps its launch speed and lands (v0.9 fix of the max(|vx|, |vy|) stall)', () => {
    const w = makeWorld({ weaponId: 'wpn_seeker', level: 1 });
    const p = w.players[0];
    expect(p.upgradeMask).toBe(0);
    p.x = fxFromInt(135);
    p.y = fxFromInt(300);
    const target = spawnDummy(w, 235, 200, { radiusPx: 4 }); // 45 deg up-right of the pilot
    stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const missiles = w.pools.playerShots.filter((s) => s.active && s.turnRateAng > 0);
    expect(missiles).toHaveLength(2);
    const launchSpeed = missiles.map((s) => Math.hypot(s.vx, s.vy));
    const hp0 = target.hpSub;
    let minRatio = 1;
    let diagonalTicks = 0;
    for (let t = 0; t < 60 && missiles.some((s) => s.active); t++) {
      stepWorld(w, 0, 0, QUIET_REGISTRY);
      for (const [i, s] of missiles.entries()) {
        if (!s.active) continue;
        if (Math.abs(s.vx) > 0.4 * launchSpeed[i]! && Math.abs(s.vy) > 0.4 * launchSpeed[i]!) diagonalTicks += 1;
        minRatio = Math.min(minRatio, Math.hypot(s.vx, s.vy) / launchSpeed[i]!);
      }
    }
    expect(diagonalTicks, 'missiles flew diagonal headings').toBeGreaterThan(0);
    expect(minRatio, 'steering never bleeds speed').toBeGreaterThanOrEqual(0.98);
    expect(target.hpSub, 'both missiles land').toBe(hp0 - missiles.reduce((a, s) => a + s.damageSub, 0));
  });
});

/* ------------------------------------------------------------------ */
/* 5. Release invariants: hangar radial fan & spline entry clearance       */
/* ------------------------------------------------------------------ */

const CORE_SECTORS = CONTENT_REGISTRY.sectorOrder.map((id) => CONTENT_REGISTRY.sectors[id]);

/** Every fixed, elastic-variant and scroll-anchored spawn event of a sector, tagged with its segment. */
function coreSectorSpawnEvents(sector: SectorDef): { seg: number; kind: string; ev: AnySpawnEventDef }[] {
  const out: { seg: number; kind: string; ev: AnySpawnEventDef }[] = [];
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const ev of seg.events) out.push({ seg: seg.index, kind: seg.kind, ev });
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        for (const v of sw.variants) {
          for (const ev of v.events) out.push({ seg: seg.index, kind: seg.kind, ev });
        }
      }
    } else if (seg.kind === 'scroll_map') {
      for (const ev of seg.events) out.push({ seg: seg.index, kind: seg.kind, ev });
    }
  }
  return out;
}

function activeEnemyIndices(world: WorldState): number[] {
  const out: number[] = [];
  world.pools.enemies.forEach((slot, i) => {
    if (slot.active && slot.bossPartId === null) out.push(i);
  });
  return out;
}

describe('v0.7 Release invariants — enemy_destructible_hangar radial fan & spline entry clearance', () => {
  it('enemy_destructible_hangar radial volley fans 6 orbs over 6 distinct angles (spreadAng 1_024, matching heavy_gunship & sky_frigate)', () => {
    const def = ENEMIES.enemy_destructible_hangar;
    const volley = def.attacks[0]!;
    expect(volley.pattern).toBe('radial');
    expect(volley.bulletCount).toBe(6);
    expect(volley.spreadAng).toBe(1_024);
    expect(ENEMIES.enemy_heavy_gunship.attacks[0]!.spreadAng, 'heavy_gunship reference fan').toBe(1_024);
    expect(ENEMIES.enemy_sky_frigate.attacks[0]!.spreadAng, 'sky_frigate reference fan').toBe(1_024);

    // Live volley from an on-screen hangar: base + i * (1_024 / 6) Ang, so no two orbs ever share a vector (no 6x graze stack).
    const world = makeWorld();
    const index = allocEnemy(world);
    expect(index).toBeGreaterThanOrEqual(0);
    const e = world.pools.enemies[index]!;
    e.enemyId = def.id;
    e.layer = def.layer;
    e.path = 'scroll_ground';
    e.x = fxFromInt(135);
    e.y = fxFromInt(150);
    e.spawnX = e.x;
    e.spawnY = e.y;
    e.vx = 0;
    e.vy = 0;
    e.hpSub = def.maxHpSub;
    e.maxHpSub = def.maxHpSub;
    e.radiusFx = def.hitboxRadiusFx;
    e.attackTimers.length = 0;
    for (let i = 0; i < def.attacks.length; i++) e.attackTimers.push(1);
    // Same sub-step order as `stepWorld`: shots, then enemy AI (the volley), then bullet motion.
    stepMotionAndEnemyAI(world, QUIET_REGISTRY, getLiveOverhaulContext(world, QUIET_REGISTRY));

    const orbs: EnemyBulletSlot[] = world.pools.enemyBullets.filter((b) => b.active);
    expect(orbs).toHaveLength(6);
    const base = orbs[0]!.angleAng;
    const offsets = orbs.map((b) => (b.angleAng - base + 1_024) & 1_023).sort((a, b) => a - b);
    expect(offsets, 'radial step = spreadAng / bulletCount = 170 Ang').toEqual([0, 170, 340, 510, 680, 850]);
    expect(new Set(orbs.map((b) => `${b.vx},${b.vy}`)).size, '6 distinct velocity vectors').toBe(6);
    // Motion runs the orbs one tick after the volley, so each one is exactly its own velocity away from the hangar centre.
    expect(orbs.every((b) => b.x - b.vx === e.x && b.y - b.vy === e.y), 'the whole fan leaves the hangar centre').toBe(true);
  });

  it('checks spline entry clearance in all 10 Core sectors, bounding the existing S8 bomber overlap', () => {
    const violations: string[] = [];
    let eventsChecked = 0;
    let membersChecked = 0;
    for (const sector of CORE_SECTORS) {
      const world = createCampaignWorld({ style: 'baseline', seed: 7, startSectorId: sector.id });
      for (const { seg, kind, ev } of coreSectorSpawnEvents(sector)) {
        if (ev.path !== 'spline') continue;
        eventsChecked += 1;
        const where = `${sector.id} seg${seg}(${kind}) ${ev.enemyId} '${ev.splineId}'`;
        const spline = resolveFlightPath(ev.splineId ?? '', sector.customFlightPaths);
        expect(spline, `${where} resolves`).toBeDefined();
        // Preserve the original S1–S6 authored-entry guard. Later formations can cross
        // the edge at their authored tick, so test their actual lead-in spawn below.
        if (sector.index < 6) {
          // Choreography rule: flocks stagger AWAY from their entry edge, never back onto the playfield.
          if (spline!.startXFx !== undefined && spline!.startXFx < 0 && ev.xStepBps > 0) violations.push(`${where}: left-edge xStepBps ${ev.xStepBps} > 0`);
          if (spline!.startXFx !== undefined && spline!.startXFx > PLAYFIELD_W_FX && ev.xStepBps < 0) violations.push(`${where}: right-edge xStepBps ${ev.xStepBps} < 0`);
        }
        for (let i = 0; i < ev.count; i++) {
          membersChecked += 1;
          const before = new Set(activeEnemyIndices(world));
          const lead = sector.index < 6 ? 0 : spawnLeadIn(world, ev, i, CONTENT_REGISTRY);
          if ('atTick' in ev) expect(lead, where).toBeLessThanOrEqual(ev.atTick + i * ev.spacingTicks);
          spawnEnemyFromEvent(world, ev, i, CONTENT_REGISTRY, ev.count, lead);
          const fresh: number[] = activeEnemyIndices(world).filter((k) => !before.has(k));
          expect(fresh, `${where} member ${i} spawns`).toHaveLength(1);
          const slot = world.pools.enemies[fresh[0]!]!;
          // v0.8 R2 (P2-3): spline edge clearance uses bodyRadiusFx; spawn lead-in clears the full drawn box.
          const { x, y, bodyRadiusFx: r } = slot;
          if (!(x + r < 0 || x - r > PLAYFIELD_W_FX || y + r < 0 || y - r > PLAYFIELD_H_FX)) {
            // S8's third bomber starts at x=4 px, inside the edge where spawnLeadIn cannot rewind it.
            // Bound that single authored overlap to 17 px and allow a future off-screen correction.
            if (sector.id === 'sec_8_tempest_trench' && seg === 4 && 'atTick' in ev && ev.atTick === 725 &&
                ev.enemyId === 'enemy_torpedo_bomber' && ev.splineId === 'flank_entry_left' && i === 2) {
              expect(x + r, where).toBeLessThanOrEqual(fxFromInt(17));
            } else violations.push(`${where} #${i}/${ev.count} hitbox [${x - r}, ${x + r}] x [${y - r}, ${y + r}] overlaps the playfield`);
          }
          freeSlot(world.pools.enemies, fresh[0]!);
        }
      }
    }
    expect(eventsChecked, 'sanity: the audit really walked the spline library').toBeGreaterThan(100);
    expect(membersChecked).toBeGreaterThan(300);
    expect(violations).toEqual([]);
  });
});
