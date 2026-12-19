/**
 * Fire Sharker v0.7 — Co-op Edge Regression Suite (Wave 3.2A).
 *
 *   - the 16-slot live-safe beam graze ring under 17+ simultaneous beams (overflow suppressed, never evicting
 *     a live entry, so the 30 t per-logical-beam cap holds 100%),
 *   - the atomic 8-bay inline SWAP: held `shieldCharges` / `bombs` clamp to the re-derived stats while every
 *     running cooldown is preserved,
 *   - Refit Bay eligibility: `DownedBeacon` (and `PendingDeathbomb`) participate; `SittingOut` / `Eliminated` /
 *     inactive pilots auto-confirm with an empty `slotQueue`,
 *   - Volt Wasp `no_bomb_bay`: bomb pickups pay Score + raw Capacitor and every `600_000` full-shield overflow pays
 *     a `+5,000` Score burst,
 *   - Cyan Shrike `close_air_support`: the killing shooter's non-boss air kill within 64 px doubles the raw kill Cap
 *     outside the rate-bonus cap,
 *   - Point-Defense Drone (`isInterceptor: true`): ordnance ONLY — 0 enemy / boss damage, 0 standard-bullet erasure.
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULES, type SystemModuleId } from '@content/systemModules';
import { BGM_BOSS_SECTOR, type ContentRegistry, type SectorDef, type WeaponId } from '@content/types';
import {
  WASP_BOMB_PICKUP_CAP_RAW,
  WASP_BOMB_PICKUP_SCORE,
  WASP_BOMB_PICKUP_SCORE_SHIELD_FULL,
  WASP_OVERFLOW_SCORE_BURST,
  WASP_OVERFLOW_SCORE_STEP_CAP,
  WEAPON_PLANES,
  SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX,
  SHRIKE_CLOSE_AIR_KILL_CAP_BPS,
  SHRIKE_CLOSE_AIR_RADIUS_FX,
} from '@content/weaponPlanes';
import {
  BEAM_GRAZE_COOLDOWN_TICKS,
  BEAM_GRAZE_RING_SLOTS,
  CAPACITOR_GRAZE_BASE,
  MAX_CAPACITOR_BONUS_BPS,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
} from '@sim/constants';
import { divTrunc } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, allocPlayerShot, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { hasSystemFlag } from '@sim/state/pilotStats';
import { createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { spawnBoss } from '@sim/systems/boss';
import {
  WASP_OVERFLOW_SCORE_BURST as SIM_WASP_OVERFLOW_SCORE_BURST,
  WASP_OVERFLOW_SCORE_STEP_CAP as SIM_WASP_OVERFLOW_STEP_CAP,
  creditCapacitor,
} from '@sim/systems/capacitor';
import { getLiveOverhaulContext, stepGrazeRing, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { NO_BAY_BOMB_CAPACITOR, NO_BAY_BOMB_SCORE, NO_BAY_BOMB_SCORE_SHIELD_FULL, spawnPickup, stepPickupsAndEconomy } from '@sim/systems/economy';
import { stepInputAndTimers } from '@sim/systems/input';
import { applyDraftCommandToWorld, openSectorRefitOffer } from '@sim/systems/progression';
import { MAX_MODULE_BAYS, installPilotModules, openImmediateCrateOffer, openRefitOffer } from '@sim/systems/refitOffer';
import { stepPlayerWeapons } from '@sim/systems/weapons';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

/** Sector 1 with every scripted spawn removed (boss included) for fully controlled combat setups. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const REGISTRY: ContentRegistry = createTestRegistry({
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
});

type Mode = 'solo' | 'coop';

interface WorldOpts {
  readonly p1Weapon?: WeaponId;
  readonly p2Weapon?: WeaponId;
  readonly mode?: Mode;
  readonly p1Modules?: readonly SystemModuleId[];
  readonly p2Modules?: readonly SystemModuleId[];
}

function makeWorld(opts: WorldOpts = {}): WorldState {
  const mode = opts.mode ?? 'solo';
  const p1Weapon = opts.p1Weapon ?? 'wpn_spread';
  const world = createWorldState(
    createV07WorldInit({
      seed: 99,
      sectorId: 'sec_1_emerald_foothills',
      registry: REGISTRY,
      weapons: [p1Weapon, mode === 'coop' ? (opts.p2Weapon ?? p1Weapon) : null],
      mode,
    }),
  );
  // Canonical installation through the Refit engine (Doctrine Kit path): re-derives stats and clamps resources.
  if (opts.p1Modules !== undefined && opts.p1Modules.length > 0) installPilotModules(world.players[0], opts.p1Modules, REGISTRY);
  if (opts.p2Modules !== undefined && opts.p2Modules.length > 0) installPilotModules(world.players[1], opts.p2Modules, REGISTRY);
  return world;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function p1(world: WorldState): PlayerState {
  return at(world.players, 0);
}

function tickEvents(world: WorldState) {
  return getEvents(world.events).slice(0, world.events.count);
}

function spawnBeam(world: WorldState, logicalBeamId: number, dxFx: number, dyFx: number): EnemyBulletSlot {
  const index = allocEnemyBullet(world);
  const b = at(world.pools.enemyBullets, index);
  b.x = p1(world).x + dxFx;
  b.y = p1(world).y + dyFx;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 0;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = true;
  b.isBeam = true;
  b.logicalBeamId = logicalBeamId;
  b.lengthFx = 0;
  return b;
}

function spawnStationaryBullet(world: WorldState, dxFx: number, dyFx: number, grazeEligible = false): EnemyBulletSlot {
  const index = allocEnemyBullet(world);
  const b = at(world.pools.enemyBullets, index);
  b.x = p1(world).x + dxFx;
  b.y = p1(world).y + dyFx;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 256;
  b.damageSub = 100;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = grazeEligible;
  return b;
}

/** Stationary destructible ordnance round shaped like `spawnEnemyAttack` (hp from the ordnance table). */
function spawnOrdnance(world: WorldState, kind: 'missile' | 'mine' | 'heavy_rocket', dxFx: number, dyFx: number): EnemyBulletSlot {
  const def = REGISTRY.ordnance[kind];
  if (def === undefined) throw new Error(`missing ordnance ${kind}`);
  const index = allocEnemyBullet(world);
  const b = at(world.pools.enemyBullets, index);
  b.x = p1(world).x + dxFx;
  b.y = p1(world).y + dyFx;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = def.hitboxRadiusFx;
  b.damageSub = def.contactDamageSub;
  b.shape = 'orb';
  b.ordnanceKind = kind;
  b.hpSub = def.hpSub;
  b.maxHpSub = def.hpSub;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = true;
  return b;
}

/** Stationary non-firing dummy; `air` bodies collide with the ship, `ground` bodies never do. */
function spawnDummy(world: WorldState, dxFx: number, dyFx: number, layer: 'air' | 'ground', hpSub = 1_000_000): EnemySlot {
  const p = p1(world);
  const index = allocEnemy(world);
  const e = at(world.pools.enemies, index);
  e.x = p.x + dxFx;
  e.y = p.y + dyFx;
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.radiusFx = 256;
  e.layer = layer;
  e.attackTimers.length = 0;
  return e;
}

/* ------------------------------------------------------------------ */
/* 1. 16-slot live-safe beam graze ring                                 */
/* ------------------------------------------------------------------ */

describe('v0.7 co-op edge — 16-slot live-safe beam graze ring', () => {
  it('pins the ring shape: 16 slots initialised free (-1 / 0) on every pilot', () => {
    expect(BEAM_GRAZE_RING_SLOTS).toBe(16);
    expect(BEAM_GRAZE_COOLDOWN_TICKS).toBe(30);
    for (const mode of ['solo', 'coop'] as const) {
      const world = makeWorld({ mode });
      for (const p of world.players) {
        expect(p.beamGrazeBeamIds).toHaveLength(16);
        expect(p.beamGrazeExpiresTicks).toHaveLength(16);
        expect(p.beamGrazeBeamIds.every((id) => id === -1)).toBe(true);
        expect(p.beamGrazeExpiresTicks.every((t) => t === 0)).toBe(true);
      }
    }
  });

  it('17+ simultaneous active beams fill the 16 slots; the overflow is suppressed (no credit) rather than evicting a live entry', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0; // route graze credit 1:1 into the gauge
    const beams: EnemyBulletSlot[] = [];
    for (let id = 1; id <= 20; id++) beams.push(spawnBeam(world, id, (id % 2 === 0 ? 8 : -8) * 256, 0));
    expect(beams.every((b) => b.active)).toBe(true);

    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(16);
    expect(p.capacitorGauge).toBe(16 * CAPACITOR_GRAZE_BASE * 2); // out of charges: 6_000 per graze
    expect(p.beamGrazeBeamIds.filter((id) => id !== -1)).toHaveLength(16);
    expect(new Set(p.beamGrazeBeamIds).size).toBe(16);
    expect(p.beamGrazeExpiresTicks.every((t) => t === BEAM_GRAZE_COOLDOWN_TICKS)).toBe(true);
    const idsAfterFirst = [...p.beamGrazeBeamIds];
    const expiresAfterFirst = [...p.beamGrazeExpiresTicks];
    // The 17th-20th beams never found a slot: they are credited nothing on this tick.
    const creditedIds = new Set(idsAfterFirst);
    expect(beams.filter((b) => !creditedIds.has(b.logicalBeamId))).toHaveLength(4);

    // Ticks 1..29: every live entry is still cooling down and the 4 overflow beams still find no free slot,
    // so nothing is credited and NO live entry is evicted.
    for (let t = 1; t < BEAM_GRAZE_COOLDOWN_TICKS; t++) {
      world.tick = t;
      stepGrazeRing(world, REGISTRY);
      expect(p.stats.grazes, `tick ${t}`).toBe(16);
      expect(p.beamGrazeBeamIds, `tick ${t}`).toEqual(idsAfterFirst);
      expect(p.beamGrazeExpiresTicks, `tick ${t}`).toEqual(expiresAfterFirst);
    }
    expect(p.capacitorGauge).toBe(16 * CAPACITOR_GRAZE_BASE * 2);

    // Tick 30: every entry expires, the ring refills and the 30 t cap restarts from this tick.
    world.tick = BEAM_GRAZE_COOLDOWN_TICKS;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(32);
    expect(p.capacitorGauge).toBe(32 * CAPACITOR_GRAZE_BASE * 2);
    expect(p.beamGrazeExpiresTicks.every((t) => t === 2 * BEAM_GRAZE_COOLDOWN_TICKS)).toBe(true);
    expect(p.beamGrazeBeamIds.filter((id) => id !== -1)).toHaveLength(16);
  });

  it('a suppressed beam claims a slot exactly once it frees up and then keeps its own 30 t cap (no live entry evicted)', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0;
    // 16 beams (ids 1..16) claim every slot on tick 0; beam 17 is suppressed.
    const first = spawnBeam(world, 1, -8 * 256, 0);
    for (let id = 2; id <= 16; id++) spawnBeam(world, id, -8 * 256, 0);
    const late = spawnBeam(world, 17, -8 * 256, 0);
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(16);
    expect(p.beamGrazeBeamIds.includes(17)).toBe(false);

    // Tick 15: beam 1 leaves the field and its slot expires; the freed slot goes to beam 17 exactly once.
    first.active = false;
    world.tick = 15;
    const slotOfBeam1 = p.beamGrazeBeamIds.indexOf(1);
    expect(slotOfBeam1).toBeGreaterThanOrEqual(0);
    p.beamGrazeExpiresTicks[slotOfBeam1] = 15; // expired at tick 15
    const idsBefore = [...p.beamGrazeBeamIds];
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(17);
    expect(p.beamGrazeBeamIds[slotOfBeam1]).toBe(17);
    expect(p.beamGrazeExpiresTicks[slotOfBeam1]).toBe(15 + BEAM_GRAZE_COOLDOWN_TICKS);
    for (let i = 0; i < 16; i++) {
      if (i === slotOfBeam1) continue;
      expect(p.beamGrazeBeamIds[i], `slot ${i}`).toBe(idsBefore[i]); // the other 15 live entries were never evicted
      expect(p.beamGrazeExpiresTicks[i], `slot ${i}`).toBe(BEAM_GRAZE_COOLDOWN_TICKS);
    }

    // Ticks 16..29: nothing new (beam 17 is live now too).
    for (let t = 16; t < BEAM_GRAZE_COOLDOWN_TICKS; t++) {
      world.tick = t;
      stepGrazeRing(world, REGISTRY);
    }
    expect(p.stats.grazes).toBe(17);
    // Tick 30: the 15 original entries refresh; beam 17 (credited at 15) stays on cooldown until 45.
    world.tick = 30;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(17 + 15);
    world.tick = 44;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(32);
    world.tick = 45;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(33);
    expect(late.active).toBe(true);
  });

  it('a full ring never blocks non-beam graze bullets, and the ring is per pilot', () => {
    const world = makeWorld({ mode: 'coop' });
    const a = world.players[0];
    const b = world.players[1];
    a.shieldCharges = 0;
    b.shieldCharges = 0;
    // 16 distinct beams 8 px left of P1 (32 px from P2: outside its 16 px ring) + one standard bullet inside P1's ring only.
    for (let id = 1; id <= 16; id++) spawnBeam(world, id, -8 * 256, 0);
    spawnStationaryBullet(world, -12 * 256, 0, true);
    stepGrazeRing(world, REGISTRY);
    expect(a.stats.grazes).toBe(17); // 16 beams + the standard bullet
    expect(b.stats.grazes).toBe(0);
    expect(b.beamGrazeBeamIds.every((id) => id === -1)).toBe(true);
    expect(a.capacitorGauge).toBe(17 * CAPACITOR_GRAZE_BASE * 2);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Atomic 6-bay SWAP clamps                                          */
/* ------------------------------------------------------------------ */

describe('v0.7 co-op edge — atomic 6-bay inline SWAP', () => {
  const SIX_BAYS: readonly SystemModuleId[] = [
    'sys_hull_heavy_plating',
    'sys_active_afterburner',
    'sys_focus_tractor',
    'sys_tac_gold_rush',
    'sys_hull_reactive_armor',
    'sys_focus_knife_edge',
  ];

  /** Opens an immediate crate bay and parks P1 in the inline SWAP on a non-Active card (all 6 bays full). */
  function enterSwap(world: WorldState, forceOption?: SystemModuleId): SystemModuleId {
    expect(openImmediateCrateOffer(world, 0, 0, false, REGISTRY)).toBe(true);
    world.phase = 'RefitOffer';
    const st = world.refitOffer.pilots[0];
    expect(st.slotQueue).toEqual(['crate_module']);
    expect(st.moduleOptions.length).toBeGreaterThanOrEqual(1);
    if (forceOption !== undefined) st.moduleOptions = [forceOption];
    const index = st.moduleOptions.findIndex((id) => SYSTEM_MODULES[id].category !== 'active');
    expect(index).toBeGreaterThanOrEqual(0);
    const picked = st.moduleOptions[index]!;
    const action = (['pick_0', 'pick_1', 'pick_2'] as const)[index]!;
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action }, REGISTRY)).toBe(true);
    expect(st.pendingSwapModuleId).toBe(picked);
    expect(world.phase).toBe('RefitOffer');
    return picked;
  }

  it('dropping sys_hull_heavy_plating clamps held shieldCharges 2 -> 1 and dropping sys_hull_reactive_armor restores the 180 t lockout; every cooldown is preserved', () => {
    expect(MAX_MODULE_BAYS).toBe(6);
    const world = makeWorld({ p1Modules: SIX_BAYS });
    const p = p1(world);
    expect(p.modules).toEqual([...SIX_BAYS]);
    expect(p.combatStats.maxShieldCharges).toBe(2); // Shrike 1 + Heavy Plating
    expect(p.combatStats.maxBombs).toBe(2);
    expect(p.combatStats.moveSpeedFx).toBe(706); // Shrike 784 − 10 %
    expect(p.combatStats.shatterLockoutTicks).toBe(120); // Reactive Armor
    p.shieldCharges = 2;
    p.bombs = 2;
    p.capacitorGauge = 123_456;
    p.bombFragmentGauge = 7_890;
    p.chargeMintCooldownTicks = 1_111;
    p.capacitorLockoutTicks = 77;
    p.iFrames = 33;
    p.activeCooldownTicks = 44;
    p.droneCooldownTicks = 55;
    p.fireCooldownTicks = 5;
    const p2Stats = { ...world.players[1].combatStats };

    // --- SWAP 1: out with Heavy Plating (bay index 0) ---
    const replacementA = enterSwap(world);
    expect(SIX_BAYS).not.toContain(replacementA);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_0' }, REGISTRY)).toBe(true);
    expect(p.modules).toHaveLength(6);
    expect(p.modules[0]).toBe(replacementA);
    expect(p.modules.includes('sys_hull_heavy_plating')).toBe(false);
    expect(p.combatStats.maxShieldCharges).toBe(1);
    expect(p.shieldCharges).toBe(1); // clamped atomically with the stat re-derivation
    expect(p.combatStats.moveSpeedFx).toBe(784); // the −10 % left with the Plating
    expect(p.bombs).toBe(2);
    expect(p.moduleMask & (1 << SYSTEM_MODULES.sys_hull_heavy_plating.ordinal)).toBe(0);
    expect(p.moduleMask & (1 << SYSTEM_MODULES[replacementA].ordinal)).not.toBe(0);
    // Every running cooldown, gauge and timer is preserved verbatim.
    expect(p.capacitorGauge).toBe(123_456);
    expect(p.bombFragmentGauge).toBe(7_890);
    expect(p.chargeMintCooldownTicks).toBe(1_111);
    expect(p.capacitorLockoutTicks).toBe(77);
    expect(p.iFrames).toBe(33);
    expect(p.activeCooldownTicks).toBe(44);
    expect(p.droneCooldownTicks).toBe(55);
    expect(p.fireCooldownTicks).toBe(5);
    // The bay auto-closed (solo P2 is benched) and the world resumed; P2's stats are untouched.
    expect(world.refitOffer.active).toBe(false);
    expect(world.phase).toBe('Playing');
    expect(world.players[1].combatStats).toEqual(p2Stats);

    // --- SWAP 2: out with Reactive Armor (bay index 4) ---
    const replacementB = enterSwap(world);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_4' }, REGISTRY)).toBe(true);
    expect(p.modules[4]).toBe(replacementB);
    expect(p.modules.includes('sys_hull_reactive_armor')).toBe(false);
    expect(p.combatStats.shatterLockoutTicks).toBe(180);
    expect(p.shieldCharges).toBe(1);
    expect(p.bombs).toBe(2);
    expect(p.capacitorGauge).toBe(123_456);
    expect(p.bombFragmentGauge).toBe(7_890);
    expect(p.chargeMintCooldownTicks).toBe(1_111);
    expect(p.capacitorLockoutTicks).toBe(77); // a running lockout is never re-timed by the swap
    expect(p.iFrames).toBe(33);
    expect(p.activeCooldownTicks).toBe(44);
    expect(p.droneCooldownTicks).toBe(55);
    expect(p.fireCooldownTicks).toBe(5);
    expect(world.phase).toBe('Playing');
  });

  it('swap_cancel and swap_skip leave the bays, the held resources and every cooldown untouched; stray swap commands are rejected without mutation', () => {
    const world = makeWorld({ p1Modules: SIX_BAYS });
    const p = p1(world);
    p.shieldCharges = 2;
    p.bombs = 2;
    p.capacitorLockoutTicks = 77;
    const before = [...p.modules];
    // Open a crate bay: while no SWAP is pending, swap_* / cancel / skip are all rejected without mutation.
    expect(openImmediateCrateOffer(world, 0, 0, false, REGISTRY)).toBe(true);
    world.phase = 'RefitOffer';
    for (const action of ['swap_0', 'swap_cancel', 'swap_skip'] as const) {
      expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action }, REGISTRY), action).toBe(false);
      expect(p.modules).toEqual(before);
      expect(p.shieldCharges).toBe(2);
    }
    // Enter the SWAP: an out-of-range bay index never mutates.
    const options = world.refitOffer.pilots[0].moduleOptions;
    const passive = (['pick_0', 'pick_1', 'pick_2'] as const)[options.findIndex((id) => SYSTEM_MODULES[id].category !== 'active')]!;
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: passive }, REGISTRY)).toBe(true);
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).not.toBeNull();
    for (const action of ['swap_6', 'swap_7', 'swap_8'] as const) {
      expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: action as never }, REGISTRY), action).toBe(false);
    }
    expect(p.modules).toEqual(before);
    expect(p.shieldCharges).toBe(2);
    expect(p.bombs).toBe(2);
    // Cancel: nothing changes.
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_cancel' }, REGISTRY)).toBe(true);
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).toBeNull();
    expect(p.modules).toEqual(before);
    expect(p.shieldCharges).toBe(2);
    expect(p.bombs).toBe(2);
    expect(p.capacitorLockoutTicks).toBe(77);

    // Re-enter and skip: the step resolves, the bays stay as they were and the world resumes.
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: passive }, REGISTRY)).toBe(true);
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).not.toBeNull();
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_skip' }, REGISTRY)).toBe(true);
    expect(p.modules).toEqual(before);
    expect(p.shieldCharges).toBe(2);
    expect(p.bombs).toBe(2);
    expect(p.capacitorLockoutTicks).toBe(77);
    expect(world.phase).toBe('Playing');
  });

  it('a SWAP that re-installs Heavy Plating restores the 2nd charge slot but never grants the charge', () => {
    const world = makeWorld({ p1Modules: SIX_BAYS });
    const p = p1(world);
    p.shieldCharges = 2;
    enterSwap(world);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_0' }, REGISTRY)).toBe(true);
    expect(p.shieldCharges).toBe(1);
    expect(p.combatStats.maxShieldCharges).toBe(1);
    // Swap Heavy Plating back in through a second bay (offer forced to the one card under test).
    enterSwap(world, 'sys_hull_heavy_plating');
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_2' }, REGISTRY)).toBe(true);
    expect(p.modules.includes('sys_hull_heavy_plating')).toBe(true);
    expect(p.combatStats.maxShieldCharges).toBe(2);
    expect(p.shieldCharges).toBe(1); // never granted: the new charge installs empty
    expect(p.combatStats.moveSpeedFx).toBe(706);
  });
});

/* ------------------------------------------------------------------ */
/* 3. Refit Bay eligibility: DownedBeacon participates, benched auto-confirm */
/* ------------------------------------------------------------------ */

describe('v0.7 co-op edge — Refit Bay eligibility', () => {
  it('DownedBeacon and PendingDeathbomb pilots receive the full slot queue with populated options and pick their own cards', () => {
    for (const status of ['DownedBeacon', 'PendingDeathbomb'] as const) {
      const world = makeWorld({ mode: 'coop' });
      const p2 = world.players[1];
      p2.status = status;
      p2.beacon.active = status === 'DownedBeacon';
      world.refitOffer.deferredCrateCount = 1;
      expect(openRefitOffer(world, 0, 'core', 0, false, REGISTRY)).toBe(true);
      world.phase = 'RefitOffer';
      const st = world.refitOffer.pilots[1];
      expect(st.slotQueue, status).toEqual(['overhaul', 'crate_module']);
      expect(st.slotIndex).toBe(0);
      expect(st.overhaulOptions, status).toHaveLength(3);
      expect(world.refitOffer.pilots[0].slotQueue).toEqual(['overhaul', 'crate_module']);
      expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, REGISTRY)).toBe(true);
      expect(p2.upgradeMask, status).not.toBe(0);
      expect(world.refitOffer.pilots[1].slotIndex, status).toBe(1);
    }
  });

  it('SittingOut / Eliminated / inactive pilots auto-confirm with an empty slotQueue and zero options; every command for them is rejected', () => {
    for (const status of ['SittingOut', 'Eliminated'] as const) {
      const world = makeWorld({ mode: 'coop' });
      world.players[1].status = status;
      world.players[1].lives = 0;
      world.refitOffer.deferredCrateCount = 1;
      expect(openRefitOffer(world, 0, 'core', 0, false, REGISTRY)).toBe(true);
      world.phase = 'RefitOffer';
      const st = world.refitOffer.pilots[1];
      expect(st.slotQueue, status).toEqual([]);
      expect(st.slotIndex, status).toBe(0);
      expect(st.overhaulOptions, status).toEqual([]);
      expect(st.moduleOptions, status).toEqual([]);
      expect(st.pendingSwapModuleId, status).toBeNull();
      for (const action of ['pick_0', 'pick_2', 'reroll', 'swap_0', 'swap_cancel', 'swap_skip'] as const) {
        const maskBefore = world.players[1].upgradeMask;
        expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action }, REGISTRY), `${status} ${action}`).toBe(false);
        expect(world.players[1].upgradeMask).toBe(maskBefore);
      }
      // P1 alone closes the bay; nobody waits on the benched pilot.
      expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, REGISTRY)).toBe(true);
      expect(world.refitOffer.active).toBe(true);
      expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, REGISTRY)).toBe(true);
      expect(world.refitOffer.active).toBe(false);
    }
    // Inactive (solo P2) is benched the same way.
    const solo = makeWorld({ mode: 'solo' });
    expect(solo.players[1].active).toBe(false);
    expect(openRefitOffer(solo, 0, 'core', 0, false, REGISTRY)).toBe(true);
    expect(solo.refitOffer.pilots[1].slotQueue).toEqual([]);
    expect(solo.refitOffer.pilots[0].slotQueue).toEqual(['overhaul']);
  });

  it('a boss defeat while P2 is downed opens the post-boss bay with P2 eligible; a SittingOut P2 forfeits with an empty queue', () => {
    const downed = makeWorld({ mode: 'coop' });
    const d2 = downed.players[1];
    d2.status = 'DownedBeacon';
    d2.beacon.active = true;
    spawnBoss(downed, 'boss_s1_colossus', REGISTRY);
    for (let i = 0; i < 32; i++) {
      const slot = downed.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }
    downed.boss.entryRemainingTicks = 0;
    stepPlayerDamageAndKills(downed, REGISTRY, getLiveOverhaulContext(downed, REGISTRY));
    expect(openSectorRefitOffer(downed, REGISTRY, 0)).toBe(true);
    expect(downed.phase).toBe('RefitOffer');
    expect(downed.refitOffer.pilots[1].slotQueue).toEqual(['overhaul']);
    expect(d2.status).toBe('DownedBeacon');

    const sat = makeWorld({ mode: 'coop' });
    sat.players[1].status = 'SittingOut';
    sat.players[1].lives = 0;
    expect(openSectorRefitOffer(sat, REGISTRY, 0)).toBe(true);
    expect(sat.phase).toBe('RefitOffer');
    expect(sat.refitOffer.pilots[1].slotQueue).toEqual([]);
    expect(sat.refitOffer.pilots[0].slotQueue).toEqual(['overhaul']);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Volt Wasp `no_bomb_bay`                                          */
/* ------------------------------------------------------------------ */

describe('v0.7 co-op edge — Volt Wasp no bomb bay', () => {
  it('pins the content ↔ sim constants: 0/0 bombs, 1_500 / 3_000 Score, 120_000 raw Cap, 600_000 -> +5,000 burst', () => {
    const wasp = WEAPON_PLANES.wpn_seeker;
    expect(wasp.chassisRule).toBe('no_bomb_bay');
    expect(wasp.startBombs).toBe(0);
    expect(wasp.maxBombs).toBe(0);
    expect(WASP_BOMB_PICKUP_SCORE).toBe(NO_BAY_BOMB_SCORE);
    expect(WASP_BOMB_PICKUP_SCORE_SHIELD_FULL).toBe(NO_BAY_BOMB_SCORE_SHIELD_FULL);
    expect(WASP_BOMB_PICKUP_CAP_RAW).toBe(NO_BAY_BOMB_CAPACITOR);
    expect(WASP_OVERFLOW_SCORE_STEP_CAP).toBe(SIM_WASP_OVERFLOW_STEP_CAP);
    expect(WASP_OVERFLOW_SCORE_BURST).toBe(SIM_WASP_OVERFLOW_SCORE_BURST);
    expect(NO_BAY_BOMB_SCORE).toBe(1_500);
    expect(NO_BAY_BOMB_SCORE_SHIELD_FULL).toBe(3_000);
    expect(NO_BAY_BOMB_CAPACITOR).toBe(120_000);
    expect(SIM_WASP_OVERFLOW_STEP_CAP).toBe(600_000);
    expect(SIM_WASP_OVERFLOW_SCORE_BURST).toBe(5_000);
  });

  it('a bomb pickup pays +1,500 Score and +120,000 raw Capacitor when the shield is down (+3,000 Score and overflow when full)', () => {
    const world = makeWorld({ p1Weapon: 'wpn_seeker' });
    const p = p1(world);
    expect(p.combatStats.maxBombs).toBe(0);
    expect(p.bombs).toBe(0);
    expect(p.combatStats.capacitorRateBonusBps).toBe(0);

    // Shield down: Score + raw Cap into the gauge.
    p.shieldCharges = 0;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.economy.score).toBe(1_500);
    expect(p.capacitorGauge).toBe(NO_BAY_BOMB_CAPACITOR);
    expect(p.bombs).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    expect(tickEvents(world).some((e) => e.type === 'pickup_collected' && e.kind === 'bomb')).toBe(true);

    // Shield full: +3,000 Score and the raw Cap banks into the overflow accumulator (never bomb fragments).
    p.shieldCharges = p.combatStats.maxShieldCharges;
    p.capacitorGauge = 0;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.economy.score).toBe(1_500 + 3_000);
    expect(p.capacitorGauge).toBe(0);
    expect(p.waspCapOverflowAccum).toBe(NO_BAY_BOMB_CAPACITOR);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.bombs).toBe(0);
  });

  it('every 600_000 full-shield overflow pays exactly one +5,000 Score burst (0 DPS, 0 bombs); trickle never feeds it', () => {
    const world = makeWorld({ p1Weapon: 'wpn_seeker' });
    const p = p1(world);
    expect(p.shieldCharges).toBe(p.combatStats.maxShieldCharges); // launches full
    // Four bomb pickups bank 480_000: no burst yet, only the +3,000 pickup Score each.
    for (let i = 0; i < 4; i++) {
      spawnPickup(world, 'bomb', p.x, p.y, 0);
      stepPickupsAndEconomy(world, REGISTRY);
    }
    expect(p.waspCapOverflowAccum).toBe(480_000);
    expect(world.economy.score).toBe(4 * 3_000);
    // The fifth crosses 600_000: one burst, accumulator wraps to 0.
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(p.waspCapOverflowAccum).toBe(0);
    expect(world.economy.score).toBe(5 * 3_000 + WASP_OVERFLOW_SCORE_BURST);
    expect(world.economy.score).toBe(20_000);
    expect(p.bombs).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.stats.kills).toBe(0);
    // A direct 600_000 credit pays one burst; 1_199_999 pays exactly one (the remainder carries).
    expect(creditCapacitor(world, p, 600_000, 'medal')).toBe(600_000);
    expect(world.economy.score).toBe(25_000);
    expect(creditCapacitor(world, p, 1_199_999, 'kill')).toBe(1_199_999);
    expect(world.economy.score).toBe(30_000);
    expect(p.waspCapOverflowAccum).toBe(599_999);
    // Passive trickle never feeds the overflow accumulator at a full shield.
    expect(creditCapacitor(world, p, 20, 'trickle')).toBe(0);
    expect(p.waspCapOverflowAccum).toBe(599_999);
  });

  it('the raw Cap stays behind the normal i-frame / lockout gates while the pickup Score is always paid', () => {
    const world = makeWorld({ p1Weapon: 'wpn_seeker' });
    const p = p1(world);
    p.shieldCharges = 0;
    p.iFrames = 10;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.economy.score).toBe(1_500);
    expect(p.capacitorGauge).toBe(0);
    p.iFrames = 0;
    p.capacitorLockoutTicks = 10;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.economy.score).toBe(3_000);
    expect(p.capacitorGauge).toBe(0);
    p.capacitorLockoutTicks = 0;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.economy.score).toBe(4_500);
    expect(p.capacitorGauge).toBe(NO_BAY_BOMB_CAPACITOR);
    // Wasp is ineligible for every Warhead module (the bay never offers them: maxBombs === 0).
    for (const id of ['sys_warhead_carpet_run', 'sys_warhead_split_charges', 'sys_warhead_demolition'] as const) {
      expect(SYSTEM_MODULES[id].eligibility).toBe('requires_bomb_bay');
    }
  });
});

/* ------------------------------------------------------------------ */
/* 5. Cyan Shrike `close_air_support`                                   */
/* ------------------------------------------------------------------ */

describe('v0.7 co-op edge — Cyan Shrike close air support', () => {
  const KILL_CAP = ENEMIES.enemy_scout_fighter.capacitorValue;

  /** Air non-boss prey carrying the scout archetype's Capacitor value. */
  function spawnAirPrey(world: WorldState, dxFx: number, dyFx: number): EnemySlot {
    const e = spawnDummy(world, dxFx, dyFx, 'air', 10);
    e.capacitorValue = KILL_CAP;
    return e;
  }

  /** Marks `e` as shot dead by `pilot` and settles the kill, returning [P1 gauge delta, P2 gauge delta]. */
  function settleShotKill(world: WorldState, e: EnemySlot, pilot: 0 | 1): [number, number] {
    const a = world.players[0];
    const b = world.players[1];
    for (const p of world.players) {
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
    }
    e.lastHitSource = 'shot';
    e.lastHitPilot = pilot;
    e.hpSub = 0;
    const before: [number, number] = [a.capacitorGauge, b.capacitorGauge];
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(e.active).toBe(false);
    return [a.capacitorGauge - before[0], b.capacitorGauge - before[1]];
  }

  it("doubles the killing shooter's raw kill Capacitor within 64 px and pays ×1.5 within 144 px (air + ground)", () => {
    expect(WEAPON_PLANES.wpn_spread.chassisRule).toBe('close_air_support');
    expect(SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX).toBe(16_384); // 64 px
    expect(SHRIKE_CLOSE_AIR_KILL_CAP_BPS).toBe(15_000); // ×1.5 outer band (must match combat.ts)
    expect(SHRIKE_CLOSE_AIR_RADIUS_FX).toBe(36_864); // 144 px
    expect(divTrunc(SHRIKE_CLOSE_AIR_RADIUS_FX, 256)).toBe(144);
    // The close-air multiplier applies to the RAW value at the generic rate (Refit v2 has no kill-rate Module).
    const world = makeWorld({ p1Weapon: 'wpn_spread' });
    const a = p1(world);
    expect(a.combatStats.killCapBonusBps).toBe(0);
    expect(KILL_CAP).toBe(3_500);

    const closeAir = spawnAirPrey(world, 0, -20 * 256);
    expect(settleShotKill(world, closeAir, 0)[0]).toBe(KILL_CAP * 2); // 7_000 raw (<= 64 px)
    expect(settleShotKill(world, spawnAirPrey(world, 0, -90 * 256), 0)[0]).toBe(divTrunc(KILL_CAP * 3, 2)); // 5_250 raw (<= 144 px)
    expect(settleShotKill(world, spawnAirPrey(world, 0, -160 * 256), 0)[0]).toBe(KILL_CAP); // plain kill (> 144 px)
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(5_000);
  });

  it('respects the 64 px (×2) and 144 px (×1.5) inclusive boundaries for air and ground non-boss kills by the Shrike', () => {
    const world = makeWorld({ p1Weapon: 'wpn_spread' });
    const a = p1(world);
    // Exactly 64 px above the shooter: doubled.
    const edge64 = spawnAirPrey(world, 0, -SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX);
    expect(settleShotKill(world, edge64, 0)[0]).toBe(KILL_CAP * 2);
    // 64 px + 1 Fx: drops to ×1.5 outer band.
    const outer = spawnAirPrey(world, 0, -(SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX + 1));
    expect(settleShotKill(world, outer, 0)[0]).toBe(divTrunc(KILL_CAP * 3, 2));
    // Exactly 144 px: ×1.5.
    const edge144 = spawnAirPrey(world, 0, -SHRIKE_CLOSE_AIR_RADIUS_FX);
    expect(settleShotKill(world, edge144, 0)[0]).toBe(divTrunc(KILL_CAP * 3, 2));
    // 144 px + 1 Fx: plain credit.
    const beyond = spawnAirPrey(world, 0, -(SHRIKE_CLOSE_AIR_RADIUS_FX + 1));
    expect(settleShotKill(world, beyond, 0)[0]).toBe(KILL_CAP);
    // Ground kill inside 64 px: also doubled.
    const ground = spawnDummy(world, 0, -20 * 256, 'ground', 10);
    ground.capacitorValue = KILL_CAP;
    expect(settleShotKill(world, ground, 0)[0]).toBe(KILL_CAP * 2);
    // Ground kill at 90 px: ×1.5.
    const groundOuter = spawnDummy(world, 0, -90 * 256, 'ground', 10);
    groundOuter.capacitorValue = KILL_CAP;
    expect(settleShotKill(world, groundOuter, 0)[0]).toBe(divTrunc(KILL_CAP * 3, 2));
    // A non-Shrike killer gets no bonus even with the target right on top of a Shrike (Fire Shark: 0 bps chassis rate).
    const shark = makeWorld({ p1Weapon: 'wpn_flamer' });
    const nearShark = spawnAirPrey(shark, 0, -20 * 256);
    expect(settleShotKill(shark, nearShark, 0)[0]).toBe(KILL_CAP);
    expect(a.combatStats.grazeRadiusFx).toBe(WEAPON_PLANES.wpn_spread.grazeRadiusFx);
  });

  it('in 2P the partner still receives the plain team kill credit and the shooter exactly twice the raw credit', () => {
    const world = makeWorld({ mode: 'coop', p2Weapon: 'wpn_flamer' });
    const b = world.players[1];
    expect(b.combatStats.killCapBonusBps).toBe(0);
    const closeAir = spawnAirPrey(world, 0, -20 * 256);
    const [d1, d2] = settleShotKill(world, closeAir, 0);
    expect(d2).toBe(KILL_CAP); // the partner's shared team credit is never doubled
    expect(d1).toBe(KILL_CAP * 2);
    // A non-Shrike partner's kill right beside the Shrike doubles nobody: both pilots only bank team credit.
    const nearShrike = spawnAirPrey(world, 0, -20 * 256);
    const [e1, e2] = settleShotKill(world, nearShrike, 1);
    expect(e1).toBeGreaterThanOrEqual(KILL_CAP);
    expect(e2).toBeGreaterThanOrEqual(KILL_CAP);
  });

  it('never applies to boss parts (hardpoints keep their plain capacitor credit)', () => {
    const world = makeWorld({ p1Weapon: 'wpn_spread' });
    const a = p1(world);
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    const turret = world.pools.enemies.find((e) => e.active && e.bossPartId !== null && e.uid !== world.boss.coreUid);
    expect(turret).toBeDefined();
    if (turret === undefined) return;
    a.x = turret.x;
    a.y = turret.y + 10 * 256;
    a.shieldCharges = 0;
    a.capacitorGauge = 0;
    a.iFrames = 0;
    turret.hpSub = 0;
    turret.lastHitSource = 'shot';
    turret.lastHitPilot = 0;
    const before = a.capacitorGauge;
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(turret.active).toBe(false);
    expect(a.capacitorGauge - before).toBe(turret.capacitorValue); // plain hardpoint credit, no 2x
    expect(world.boss.destroyedHardpoints).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Point-Defense Drone: ordnance-only interceptor                    */
/* ------------------------------------------------------------------ */

describe('v0.7 co-op edge — Point-Defense Drone interceptor purity', () => {
  /** One drone tick without `stepWorld`: timers (drone cooldown), weapons, shot motion, then the damage pass. */
  function droneTick(world: WorldState): void {
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    stepInputAndTimers(world, 0, 0);
    stepPlayerWeapons(world, [0, 0], REGISTRY, ctx);
    stepMotionAndEnemyAI(world, REGISTRY, ctx);
    stepPlayerDamageAndKills(world, REGISTRY, ctx);
    world.tick += 1;
  }

  it('live: darts intercept a missile and a mine within 96 px across the 24 t cooldown; standard bullets, enemies and the pilot stay untouched', () => {
    const world = makeWorld({ p1Modules: ['sys_tac_point_defense'] });
    const p = p1(world);
    expect(hasSystemFlag(p, SYS_FLAG.POINT_DEFENSE_DRONE)).toBe(true);
    expect(SYSTEM_MODULE_PARAMS.pointDefenseCooldownTicks).toBe(24); // v0.9 g1: was 36
    expect(SYSTEM_MODULE_PARAMS.pointDefenseRangeFx).toBe(24_576); // v0.9 g1: was 20_480 (80 px)
    const missile = spawnOrdnance(world, 'missile', 0, -16 * 256);
    const mine = spawnOrdnance(world, 'mine', 12 * 256, -12 * 256);
    // Standard bullets: beside the dart's flight path, right on top of the ordnance, and one farther out (70 px).
    const bystanders = [
      spawnStationaryBullet(world, 20 * 256, 0),
      spawnStationaryBullet(world, 256, -16 * 256),
      spawnStationaryBullet(world, -256, -12 * 256),
      spawnStationaryBullet(world, 0, -70 * 256),
    ];
    const groundDummy = spawnDummy(world, 0, -24 * 256, 'ground');
    const airDummy = spawnDummy(world, 48 * 256, 0, 'air');
    const airDummyHp = airDummy.hpSub;
    const shieldBefore = p.shieldCharges;

    let ticks = 0;
    while ((missile.active || mine.active) && ticks < 120) {
      droneTick(world);
      ticks += 1;
    }
    expect(missile.active).toBe(false);
    expect(mine.active).toBe(false);
    expect(ticks).toBeGreaterThanOrEqual(SYSTEM_MODULE_PARAMS.pointDefenseCooldownTicks); // one dart per 24 t: two rounds need the cooldown
    expect(tickEvents(world).filter((e) => e.type === 'wingman_fired' && e.kind === 'point_defense')).toHaveLength(2);
    expect(tickEvents(world).filter((e) => e.type === 'enemy_destroyed')).toHaveLength(2);
    for (const b of bystanders) expect(b.active).toBe(true);
    expect(groundDummy.hpSub).toBe(1_000_000);
    expect(airDummy.hpSub).toBe(airDummyHp);
    expect(p.stats.kills).toBe(0);
    expect(p.shieldCharges).toBe(shieldBefore);
    expect(p.stats.shatters).toBe(0);
    expect(p.bombs).toBe(WEAPON_PLANES.wpn_spread.startBombs);
    expect(world.pools.playerShots.filter((s) => s.active && s.isInterceptor).length).toBeLessThanOrEqual(1);
  });

  it('every drone dart is an ordnance-only interceptor: isInterceptor + ordnanceBreaker, 0 enemy damage by construction', () => {
    const world = makeWorld({ p1Modules: ['sys_tac_point_defense'] });
    spawnOrdnance(world, 'heavy_rocket', 0, -10 * 256);
    stepInputAndTimers(world, 0, 0);
    stepPlayerWeapons(world, [0, 0], REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const dart = world.pools.playerShots.find((s) => s.active);
    expect(dart).toBeDefined();
    if (dart === undefined) return;
    expect(dart.isInterceptor).toBe(true);
    expect(dart.ordnanceBreaker).toBe(true);
    expect(dart.isShrapnel).toBe(false);
    expect(dart.pilot).toBe(0);
    expect(dart.maxAgeTicks).toBe(30);
    expect(SYSTEM_MODULES.sys_tac_point_defense.weaponDamageBps).toBe(0);
  });

  it('an interceptor shot overlapping a boss core, a hardpoint and a non-boss enemy deals 0 damage and is never consumed', () => {
    const world = makeWorld();
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    const parts = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null);
    // Core + 2 Phase-0 front plows (rear tender turrets unfold at Phase 2).
    expect(parts).toHaveLength(3);
    const core = parts.find((e) => e.uid === world.boss.coreUid)!;
    const turret = parts.find((e) => e.uid !== world.boss.coreUid)!;
    const dummy = spawnDummy(world, core.x - p1(world).x + 256, core.y - p1(world).y, 'ground', 500_000);
    const hpBefore = new Map<number, number>([...parts, dummy].map((e) => [e.uid, e.hpSub]));

    const index = allocPlayerShot(world);
    const shot = world.pools.playerShots[index];
    if (shot === undefined) return;
    shot.pilot = 0;
    shot.isInterceptor = true;
    shot.ordnanceBreaker = true;
    shot.damageSub = 3_000;
    shot.x = core.x + 256;
    shot.y = core.y;
    shot.prevX = turret.x;
    shot.prevY = turret.y;
    shot.radiusFx = 8_192;
    shot.spawnedTick = world.tick - 1;
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    for (const e of [...parts, dummy]) expect(e.hpSub, `${e.bossPartId ?? 'dummy'}`).toBe(hpBefore.get(e.uid));
    expect(shot.active).toBe(true);
    expect(p1(world).stats.kills).toBe(0);
    expect(world.boss.destroyedHardpoints).toBe(0);
  });
});
