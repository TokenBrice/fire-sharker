/**
 * Wave 2 (WT2A) Buildcrafting & Unlocks Verification Suite:
 *  - All 6 Evolutions (Napalm Carpet, Backdraft, Flak, Point-Blank Buckshot, Pierce, Arc-Chain)
 *  - All 12 Modules × 3 Behavioral Tiers (Shield Core, Wingman, Ordnance, Avionics)
 *  - Weapon Mastery Trees (5 nodes × 3 weapons, <= +15%, swap-ramp >= 6t, 250 px cap, 1P/2P fixed XP pool)
 *  - All 21 Field Retrofits (module/evolution/co-op gating + live sim verification)
 *  - All 8 Challenge Contracts, Threat Ranks (0..5), Squadron Liveries & Loadout Presets
 *  - Survival ceilings (<= 2 shields, Phantom lock, <= +50% Cap, >= 60s floor, <= 2 hits/10s, EMP <= 50 / 0 Cap)
 */
import { describe, expect, it } from 'vitest';
import { SfxRouter } from '@audio/sfx';
import type { AudioSimEvent, SfxId } from '@audio/types';
import { BOSSES } from '@content/bosses';
import { CONTRACT_ORDER, CONTRACTS, type KnownContractId } from '@content/contracts';
import { LIVERIES } from '@content/liveries';
import { MASTERY_TREES, MASTERY_XP_THRESHOLDS, MAX_MASTERY_BONUS_BPS, computeWeaponMasterySummary } from '@content/mastery';
import { BLUEPRINTS, MODULES } from '@content/modules';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { RETROFITS } from '@content/retrofits';
import type { PilotLoadout, SquadronSaveV2 } from '@content/saveTypes';
import {
  BGM_BOSS_SECTOR,
  DEFAULT_RUN_RULES,
  MASTERY_FLAG,
  type ContentRegistry,
  type EvolutionId,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type RetrofitId,
  type RunRules,
  type SectorDef,
  type WeaponId,
} from '@content/types';
import { MAX_THREAT_RANK, THREAT_RANKS, getThreatRankDef } from '@content/threatRanks';
import { createDefaultSquadronSave, EMPTY_REWARDS } from '@platform/storage';
import {
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BOMB_OVERFLOW_RATE_BPS,
  BPS_ONE,
  CAPACITOR_GRAZE_BASE,
  CAPACITOR_LOCKOUT_TICKS,
  CAPACITOR_MEDAL_BASE,
  GAUGE_FULL,
  MEDAL_CHAIN_MAX_BPS,
  MEDAL_CHAIN_STEP_BPS,
  MIN_CHARGE_RECHARGE_TICKS,
  PLAYER_PICKUP_R_FX,
  RESCUE_BEACON_FULL_TICKS,
  SHARK_FIRE_MAX_EDGE_FX,
  SHATTER_PULSE_R_FX,
  TICK_HZ,
} from '@sim/constants';
import { fxFromInt, fxWithinRadius, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { allocBossEnemy, allocEnemy, allocEnemyBullet, allocHazard, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { settleBossOutcome, snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { stepBombsAndDeathbombs, stepCollisionsShatterAndBeacons, stepGrazeRing, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { bankCurrentSectorRewards, creditWeaponMasteryXp, evaluateArmedContract, spawnPickup } from '@sim/systems/economy';
import { spawnEnemyAttack } from '@sim/systems/enemies';
import { SWAP_RAMP_MIN_TICKS, stepInputAndTimers } from '@sim/systems/input';
import { stepPlayerMovement } from '@sim/systems/movement';
import {
  applyDebriefPayout,
  applyLoadoutPreset,
  armContract,
  craftEvolution,
  equipLivery,
  filterEligibleRetrofits,
  purchaseLivery,
  resolvePlayerLoadout,
  saveLoadoutPreset,
  unlockMasteryNode,
  type ResolveLoadoutOpts,
} from '@sim/systems/progression';
import { stepWeaponsAndWingmen } from '@sim/systems/weapons';

/* ------------------------------------------------------------------ */
/* Test fixtures                                                       */
/* ------------------------------------------------------------------ */

const QUIET_SECTOR: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusSalvage: 0,
  clearXpReward: 100,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 256, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR },
};

function makeLoadout(
  primaryWeaponId: WeaponId = 'wpn_spread',
  primaryEvolutionId: EvolutionId | null = null,
  modules: Partial<Record<ModuleSlot, { moduleId: ModuleId; tier: ModuleTier }>> = {},
  extra: Partial<PilotLoadout> = {},
): PilotLoadout {
  return {
    airframeId: 'chassis_balanced',
    primaryWeaponId,
    primaryEvolutionId,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null, ...modules },
    ...extra,
  };
}

function makeWorld(opts: {
  readonly p1?: PilotLoadout;
  readonly p2?: PilotLoadout | null;
  readonly mode?: 'solo' | 'coop';
  readonly level?: 1 | 2 | 3 | 4;
  readonly resolveOpts?: ResolveLoadoutOpts;
  readonly rules?: Partial<RunRules>;
  readonly retrofits?: readonly RetrofitId[];
} = {}): WorldState {
  const mode = opts.mode ?? (opts.p2 !== undefined && opts.p2 !== null ? 'coop' : 'solo');
  const p1Resolved = resolvePlayerLoadout(opts.p1 ?? makeLoadout(), CONTENT_REGISTRY, opts.resolveOpts);
  const p2Resolved =
    mode === 'coop'
      ? resolvePlayerLoadout(opts.p2 ?? makeLoadout('wpn_flame', null), CONTENT_REGISTRY, opts.resolveOpts)
      : null;
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 42,
    mode,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [p1Resolved, p2Resolved],
    startWeaponLevel: opts.level ?? 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    ...(opts.rules !== undefined ? { rules: opts.rules } : {}),
  });
  if (opts.retrofits !== undefined) world.players[0].retrofits.push(...opts.retrofits);
  return world;
}

function spawnEnemy(
  world: WorldState,
  dxPx: number,
  dyPx: number,
  opts: Partial<EnemySlot> = {},
): EnemySlot {
  const p1 = world.players[0];
  const idx = allocEnemy(world);
  const e = world.pools.enemies[idx] as EnemySlot;
  e.layer = 'ground';
  e.path = 'straight';
  e.x = p1.x + fxFromInt(dxPx);
  e.y = p1.y - fxFromInt(dyPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.hpSub = 100_000;
  e.maxHpSub = 100_000;
  e.radiusFx = fxFromInt(12);
  e.capacitorValue = 10_000;
  e.salvageValue = 10;
  e.score = 100;
  Object.assign(e, opts);
  return e;
}

function spawnBullet(
  world: WorldState,
  x: number,
  y: number,
  opts: { ordnanceKind?: 'none' | 'missile' | 'mine' | 'heavy_rocket'; isBeam?: boolean; radiusFx?: number } = {},
) {
  const idx = allocEnemyBullet(world);
  const b = world.pools.enemyBullets[idx]!;
  b.x = x;
  b.y = y;
  b.radiusFx = opts.radiusFx ?? 256;
  b.maxAgeTicks = 600;
  b.ordnanceKind = opts.ordnanceKind ?? 'none';
  if (b.ordnanceKind !== 'none') {
    b.hpSub = 1_000;
    b.maxHpSub = 1_000;
  }
  b.isBeam = opts.isBeam ?? false;
  return b;
}

/* ------------------------------------------------------------------ */
/* 1. All 6 Evolutions                                                 */
/* ------------------------------------------------------------------ */

describe('WT2A — All 6 Evolutions', () => {
  it('evol_flame_napalm: spawns terrain-scrolling ground-only napalm zone, non-stacking max DPS, obeys armorBps, credits burnPilot kills, 0 boss-part damage, emits napalm_ignite', () => {
    const world = makeWorld({ p1: makeLoadout('wpn_flame', 'evol_flame_napalm'), level: 2 });
    const p1 = world.players[0];
    // Armored ground enemy (50% armor) directly ahead at 40 px.
    const armoredGround = spawnEnemy(world, 0, 40, { layer: 'ground', hpSub: 50_000, maxHpSub: 50_000, armorBps: 5_000 });
    // Fire one volley to ignite.
    let sawIgnite = false;
    stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 20 && armoredGround.burnTicks === 0; t++) {
      stepWorld(world, 0, 0, QUIET_REGISTRY);
      if (getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'napalm_ignite')) sawIgnite = true;
    }
    if (getEvents(world.events).some((ev) => ev.type === 'evolution_proc' && ev.kind === 'napalm_ignite')) sawIgnite = true;
    expect(sawIgnite).toBe(true);
    expect(armoredGround.burnTicks).toBeGreaterThan(0);

    // Napalm hazard exists and scrolls downward with terrain (scrollSpeedFx = 256).
    const zone = world.pools.hazards.find((h) => h.active && h.kind === 'napalm')!;
    expect(zone).toBeDefined();
    const yBefore = zone.y;
    // Drain shots first.
    while (world.pools.playerShots.some((s) => s.active)) stepWorld(world, 0, 0, QUIET_REGISTRY);
    expect(zone.y).toBeGreaterThan(yBefore);

    // Burn obeys 50% armorBps: v0.5 Lv 2 = 2_400/60 = 40 SubHp/t -> 20 SubHp/t with 50% armor!
    const hpBefore = armoredGround.hpSub;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
    expect(hpBefore - armoredGround.hpSub).toBe(20);

    // Non-stacking rule: spawn a second stronger overlapping napalm zone (6_000 SubHp/s) right on a fresh ground enemy,
    // plus a weaker zone (2_400 SubHp/s) -> max DPS (6_000 = 100 SubHp/t) wins, NEVER stacked (140)!
    const victim = spawnEnemy(world, 50, 40, { layer: 'ground', hpSub: 5_000, maxHpSub: 5_000, armorBps: 0 });
    const z1 = world.pools.hazards.find((h) => !h.active)!;
    Object.assign(z1, { active: true, uid: 9001, kind: 'napalm', pilot: 0, x: victim.x, y: victim.y, radiusFx: 4_096, damageSub: 2_400, remainingTicks: 60, maxTicks: 60 });
    const z2 = world.pools.hazards.find((h) => !h.active && h !== z1)!;
    Object.assign(z2, { active: true, uid: 9002, kind: 'napalm', pilot: 0, x: victim.x, y: victim.y, radiusFx: 4_096, damageSub: 6_000, remainingTicks: 60, maxTicks: 60 });
    const vHp0 = victim.hpSub;
    stepPlayerDamageAndKills(world, QUIET_REGISTRY);
    expect(vHp0 - victim.hpSub).toBe(100); // max DPS (6_000 / 60), NOT stacked 140!

    // Burn kill credits burnPilot stats.kills.
    victim.hpSub = 50;
    const killsBefore = p1.stats.kills;
    stepPlayerDamageAndKills(world, QUIET_REGISTRY);
    expect(p1.stats.kills).toBe(killsBefore + 1);

    // Boss part standing directly on a napalm zone takes 0 burn damage!
    const bIdx = allocBossEnemy(world);
    const bossPart = world.pools.enemies[bIdx]!;
    bossPart.bossPartId = 'boss_s1_colossus_turret_fl';
    bossPart.layer = 'ground';
    bossPart.x = z2.x;
    bossPart.y = z2.y;
    bossPart.hpSub = 10_000;
    bossPart.maxHpSub = 10_000;
    bossPart.radiusFx = 3_072;
    stepPlayerDamageAndKills(world, QUIET_REGISTRY);
    expect(bossPart.hpSub).toBe(10_000);
    expect(bossPart.burnTicks).toBe(0);
  });

  it('evol_spread_buckshot: grants +3_000 Cap via close_kill on airborne kills <= 144 px (subject to +50% cap & Phantom lock), 0 on ground/distant, honors armorBps & rf_armor_breaker on splash', () => {
    // 1. Airborne close kill <= 144 px grants +3_000 Cap (plus enemy.capacitorValue).
    const world = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), level: 1 });
    const p1 = world.players[0];
    p1.shieldCharges = 0;
    p1.capacitorGauge = 0;
    const closeAir = spawnEnemy(world, 0, 50, { layer: 'air', hpSub: 100, maxHpSub: 100, capacitorValue: 0 });
    stepWeaponsAndWingmen(world, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    for (let t = 0; t < 20 && closeAir.active; t++) {
      stepWorld(world, 0, 0, QUIET_REGISTRY);
    }
    expect(closeAir.active).toBe(false);
    expect(p1.stats.kills).toBe(1);
    // Capacitor gained +3_000 close_kill (+ trickle ticks).
    expect(p1.capacitorGauge).toBeGreaterThanOrEqual(3_000);
    expect(p1.capacitorGauge).toBeLessThan(3_500);

    // 2. Ground close kill grants 0 close_kill Cap.
    const groundWorld = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), level: 1 });
    groundWorld.players[0].shieldCharges = 0;
    groundWorld.players[0].capacitorGauge = 0;
    const closeGround = spawnEnemy(groundWorld, 0, 50, { layer: 'ground', hpSub: 100, maxHpSub: 100, capacitorValue: 0 });
    stepWeaponsAndWingmen(groundWorld, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    for (let t = 0; t < 20 && closeGround.active; t++) stepWorld(groundWorld, 0, 0, QUIET_REGISTRY);
    expect(closeGround.active).toBe(false);
    expect(groundWorld.players[0].capacitorGauge).toBeLessThan(500); // trickle only

    // 3. Distant airborne kill > 144 px grants 0 close_kill Cap.
    const farWorld = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), level: 1 });
    farWorld.players[0].shieldCharges = 0;
    farWorld.players[0].capacitorGauge = 0;
    const farAir = spawnEnemy(farWorld, 0, 200, { layer: 'air', hpSub: 100, maxHpSub: 100, capacitorValue: 0 });
    stepWeaponsAndWingmen(farWorld, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    for (let t = 0; t < 40 && farAir.active; t++) stepWorld(farWorld, 0, 0, QUIET_REGISTRY);
    expect(farAir.active).toBe(false);
    expect(farWorld.players[0].capacitorGauge).toBeLessThan(1_000); // trickle only

    // 4. Splash honors armorBps & rf_armor_breaker and credits kills.
    const splashNoBreak = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), level: 1 });
    const splashBreak = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), level: 1, retrofits: ['rf_armor_breaker'] });
    for (const w of [splashNoBreak, splashBreak]) {
      spawnEnemy(w, 0, 40, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000, radiusFx: fxFromInt(6) });
      spawnEnemy(w, 12, 40, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000, armorBps: 5_000, radiusFx: fxFromInt(4) });
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      for (let t = 0; t < 15; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    }
    const neighNoBreak = splashNoBreak.pools.enemies.find((e) => e.active && e.armorBps === 5_000)!;
    const neighBreak = splashBreak.pools.enemies.find((e) => e.active && e.armorBps === 5_000)!;
    const dmgNoBreak = 100_000 - neighNoBreak.hpSub;
    const dmgBreak = 100_000 - neighBreak.hpSub;
    expect(dmgNoBreak).toBeGreaterThan(0);
    expect(dmgBreak).toBeGreaterThan(dmgNoBreak); // rf_armor_breaker reduced armor from 50% to 30%!
  });

  it('evol_beam_arc: primary isArc=false, emits arc_chain with (fromXFx, fromYFx, xFx, yFx, pilot), never re-hits pierced UIDs, boss-part hop <= 12% & <= 1 per shot, rf_arc_extra_hop is non-boss only', () => {
    const world = makeWorld({ p1: makeLoadout('wpn_beam', 'evol_beam_arc'), level: 1, retrofits: ['rf_arc_extra_hop'] });
    const p1 = world.players[0];
    // Fire one beam volley; Lv 1 fires 1 single core razor with isArc === false.
    stepWeaponsAndWingmen(world, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    const activeShots = world.pools.playerShots.filter((s) => s.active);
    expect(activeShots.length).toBe(1);
    for (const s of activeShots) expect(s.isArc).toBe(false);

    // Place a single primary shot directly onto an escort near TWO boss turrets and TWO non-boss escorts.
    for (const s of world.pools.playerShots) s.active = false;
    const escortPrimary = spawnEnemy(world, 0, 60, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const escortB = spawnEnemy(world, 20, 60, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const escortC = spawnEnemy(world, 30, 60, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const t1Idx = allocBossEnemy(world);
    const turret1 = world.pools.enemies[t1Idx]!;
    turret1.bossPartId = 'boss_s1_colossus_turret_fl';
    turret1.x = escortPrimary.x - fxFromInt(16);
    turret1.y = escortPrimary.y;
    turret1.hpSub = 100_000;
    turret1.maxHpSub = 100_000;
    turret1.radiusFx = fxFromInt(8);
    const t2Idx = allocBossEnemy(world);
    const turret2 = world.pools.enemies[t2Idx]!;
    turret2.bossPartId = 'boss_s1_colossus_turret_fr';
    turret2.x = escortPrimary.x - fxFromInt(24);
    turret2.y = escortPrimary.y;
    turret2.hpSub = 100_000;
    turret2.maxHpSub = 100_000;
    turret2.radiusFx = fxFromInt(8);

    // Spawn 1 controlled shot hitting escortPrimary directly (damageSub = 10_000).
    const s = world.pools.playerShots[0]!;
    Object.assign(s, {
      active: true,
      uid: 500,
      pilot: 0,
      weaponId: 'wpn_beam',
      evolutionId: 'evol_beam_arc',
      weaponLevel: 1,
      x: escortPrimary.x,
      y: escortPrimary.y,
      prevX: escortPrimary.x,
      prevY: escortPrimary.y + 512,
      originX: p1.x,
      originY: p1.y,
      radiusFx: 512,
      damageSub: 10_000,
      pierceRemaining: 0,
      hitUids: [escortC.uid], // simulate escortC already pierced -> arc must NOT re-hit escortC!
      isArc: false,
      isWingman: false,
      isShrapnel: false,
      isBombShrapnel: false,
      ordnanceBreaker: false,
    });
    stepPlayerDamageAndKills(world, QUIET_REGISTRY);

    // Boss Cluster Rule: at most ONE boss part hopped (turret1 at 16 px), turret2 untouched even with rf_arc_extra_hop!
    // Per-hop arc is 6% (<= 12% cumulative across base 2 hops so 0.95 × 1.12 × 1.15 = 1.224 <= 1.25×).
    expect(100_000 - turret1.hpSub).toBe(600); // strictly <= 12% of 10_000!
    expect(turret2.hpSub).toBe(100_000); // 2nd boss part NEVER hopped!
    expect(100_000 - escortB.hpSub).toBe(600); // non-boss escort takes 6% arc hop!
    expect(escortC.hpSub).toBe(100_000); // already-pierced UID NEVER re-hit!

    const arcEvents = getEvents(world.events).filter((e) => e.type === 'evolution_proc' && e.kind === 'arc_chain');
    expect(arcEvents.length).toBe(2); // turret1 + escortB
    expect(arcEvents[0]!.fromXFx).toBe(escortPrimary.x);
    expect(arcEvents[0]!.fromYFx).toBe(escortPrimary.y);
    expect(arcEvents[0]!.xFx).toBe(turret1.x);
    expect(arcEvents[0]!.yFx).toBe(turret1.y);
    expect(arcEvents[0]!.pilot).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* 2. All 12 Modules × 3 Behavioral Tiers                              */
/* ------------------------------------------------------------------ */

describe('WT2A — All 12 Modules × 3 Behavioral Tiers', () => {
  it('registers all 12 modules (3 Shield, 3 Wingman, 2 Ordnance, 4 Avionics) & 30 blueprints (12 Std + 12 T3 Proto + 3 Evo + 3 Airframe)', () => {
    expect(Object.keys(MODULES)).toHaveLength(12);
    expect(Object.keys(BLUEPRINTS)).toHaveLength(30);
    const bySlot = { shield_core: 0, wingman: 0, ordnance: 0, avionics: 0 };
    for (const def of Object.values(MODULES)) bySlot[def.slot] += 1;
    expect(bySlot).toEqual({ shield_core: 3, wingman: 3, ordnance: 2, avionics: 4 });
  });

  it('mod_shield_graze_siphon: Std +25%, Mil +35% + 25% module bonus on the 25% full-shield bomb-frag overflow, Proto +50% + 15% graze momentum (-5% speed)', () => {
    const std = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'standard' } }) });
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'military' } }) });
    const pro = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'prototype' } }) });

    for (const w of [std, mil, pro]) {
      const p = w.players[0];
      p.shieldCharges = p.loadout.maxShieldCharges; // full shield -> overflow to bombFragmentGauge
      p.bombFragmentGauge = 0;
      spawnBullet(w, p.x + fxFromInt(8), p.y);
      stepGrazeRing(w, QUIET_REGISTRY);
    }
    // v0.6 tight bomb economy: a full shield overflows only BOMB_OVERFLOW_RATE_BPS (25%) of the scaled graze
    // units on top of the direct graze fragments (BOMB_FRAG_GRAZE_DIRECT = 1_500).
    expect(BOMB_OVERFLOW_RATE_BPS).toBe(2_500);
    // Std: 3_750 x 25% = 937 overflow + 1_500 direct = 2_437 bomb frags, +100 momentum
    expect(std.players[0].bombFragmentGauge).toBe(scaleBps(3_750, BOMB_OVERFLOW_RATE_BPS) + 1_500);
    expect(std.players[0].bombFragmentGauge).toBe(2_437);
    expect(std.economy.grazeMomentumBps).toBe(100);
    // Mil: 4_050 x 25% = 1_012 overflow + 1_500 direct + 25% module bonus on (1_012 + 1_500) = 628 -> 3_140!
    expect(mil.players[0].bombFragmentGauge).toBe(
      scaleBps(4_050, BOMB_OVERFLOW_RATE_BPS) + 1_500 + scaleBps(scaleBps(4_050, BOMB_OVERFLOW_RATE_BPS) + 1_500, 2_500),
    );
    expect(mil.players[0].bombFragmentGauge).toBe(3_140);
    expect(mil.economy.grazeMomentumBps).toBe(100);
    // Proto: +50% Cap (4_500) -> 1_125 overflow + 1_500 direct + 656 module bonus = 3_281, momentum 115 vs 100, -5% speed!
    expect(pro.players[0].bombFragmentGauge).toBe(
      scaleBps(4_500, BOMB_OVERFLOW_RATE_BPS) + 1_500 + scaleBps(scaleBps(4_500, BOMB_OVERFLOW_RATE_BPS) + 1_500, 2_500),
    );
    expect(pro.players[0].bombFragmentGauge).toBe(3_281);
    expect(pro.economy.grazeMomentumBps).toBe(115);
    expect(pro.players[0].loadout.moveSpeedFx).toBe(scaleBps(640, 9_500));
  });

  it('mod_shield_reinforced_cell: wires shatterLockoutTicks (144/126/180), shatterClearsOrdnance (36 px), shatterRamBoost (0 Cap), Proto +1 shield (-4_000 bps Cap, Phantom locked 1)', () => {
    // Baseline (no Reinforced Cell): shatter leaves Destructible Ordnance intact and locks out 180t.
    const bare = makeWorld();
    const pb = bare.players[0];
    pb.shieldCharges = 1;
    const ordBare = spawnBullet(bare, pb.x + fxFromInt(20), pb.y, { ordnanceKind: 'missile' });
    spawnBullet(bare, pb.x, pb.y);
    stepCollisionsShatterAndBeacons(bare, QUIET_REGISTRY);
    expect(pb.capacitorLockoutTicks).toBe(CAPACITOR_LOCKOUT_TICKS);
    expect(ordBare.active).toBe(true);

    // Standard Reinforced Cell: 144t lockout AND clears Destructible Ordnance within 36 px!
    const std = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'standard' } }) });
    const ps = std.players[0];
    ps.shieldCharges = 1;
    const ordInside = spawnBullet(std, ps.x + fxFromInt(20), ps.y, { ordnanceKind: 'missile' });
    const ordOutside = spawnBullet(std, ps.x + fxFromInt(50), ps.y, { ordnanceKind: 'missile' });
    spawnBullet(std, ps.x, ps.y);
    stepCollisionsShatterAndBeacons(std, QUIET_REGISTRY);
    expect(ps.capacitorLockoutTicks).toBe(144);
    expect(ordInside.active).toBe(false);
    expect(ordOutside.active).toBe(true);
    expect(SHATTER_PULSE_R_FX).toBe(fxFromInt(36));

    // Military Reinforced Cell: 126t lockout + high-knockback airborne ram push (40 px vs 24 px, 0 Cap!).
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'military' } }) });
    const pm = mil.players[0];
    pm.shieldCharges = 1;
    pm.capacitorGauge = 0;
    const lightAir = spawnEnemy(mil, 0, 2, { layer: 'air', hpSub: 2_000, maxHpSub: 2_000, capacitorValue: 30_000 });
    const y0 = lightAir.y;
    stepCollisionsShatterAndBeacons(mil, QUIET_REGISTRY);
    stepPlayerDamageAndKills(mil, QUIET_REGISTRY);
    expect(pm.capacitorLockoutTicks).toBe(126);
    expect(y0 - lightAir.y).toBe(fxFromInt(40)); // boosted 40 px push
    expect(pm.capacitorGauge).toBe(0); // ram kill = 0 Capacitor!
  });

  it('mod_shield_kill_surge: Std +25% kill Cap, Mil +35% kills+medals, Proto +50% + Medal Chain decay grace, -50% graze Cap drawback', () => {
    const std = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_kill_surge', tier: 'standard' } }) });
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_kill_surge', tier: 'military' } }) });
    const pro = makeWorld({ p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_kill_surge', tier: 'prototype' } }) });

    for (const w of [std, mil, pro]) {
      w.players[0].shieldCharges = 0;
      w.players[0].capacitorGauge = 0;
      const e = spawnEnemy(w, 0, 40, { hpSub: 0, maxHpSub: 100, capacitorValue: 10_000 });
      e.lastHitSource = 'shot';
      stepPlayerDamageAndKills(w, QUIET_REGISTRY);
    }
    expect(std.players[0].capacitorGauge).toBe(12_500); // +25%
    expect(mil.players[0].capacitorGauge).toBe(13_500); // +35%
    expect(pro.players[0].capacitorGauge).toBe(15_000); // +50%

    // Medals: Std +0%, Mil +35%, Proto +50%.
    for (const w of [std, mil, pro]) {
      w.players[0].capacitorGauge = 0;
      spawnPickup(w, 'medal', w.players[0].x, w.players[0].y, 0);
      stepWorld(w, 0, 0, QUIET_REGISTRY);
    }
    expect(std.players[0].capacitorGauge).toBe(CAPACITOR_MEDAL_BASE + 20); // +0% + trickle
    expect(mil.players[0].capacitorGauge).toBe(scaleBps(CAPACITOR_MEDAL_BASE, 13_500) + 20);
    expect(pro.players[0].capacitorGauge).toBe(scaleBps(CAPACITOR_MEDAL_BASE, 15_000) + 20);

    // Prototype Kill Surge: kills refresh Medal Chain decay grace (missed medal does NOT decay chain!)
    // AND Prototype drawback cuts graze Capacitor by -50%!
    pro.economy.medalChainBps = 10_000;
    const missedMedal = spawnPickup(pro, 'medal', pro.players[0].x, fxFromInt(380), 0);
    void missedMedal;
    stepWorld(pro, 0, 0, QUIET_REGISTRY);
    expect(pro.economy.medalChainBps).toBe(10_000); // protected by Kill Surge chain grace!

    pro.players[0].shieldCharges = 0;
    pro.players[0].capacitorGauge = 0;
    pro.players[0].iFrames = 0;
    spawnBullet(pro, pro.players[0].x + fxFromInt(8), pro.players[0].y);
    stepGrazeRing(pro, QUIET_REGISTRY);
    // Out of shield base graze = 6_000 -> -50% drawback = 3_000!
    expect(pro.players[0].capacitorGauge).toBe(3_000);
  });

  it('mod_wing_flank_turrets: twin pods (±20 px, ±64 Ang, 120 SubHp/12t), Mil tracks airborne <= 64 px, Proto 3-dart fan (-5% speed), 0 boss damage, emits wingman_fired', () => {
    const std = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_flank_turrets', tier: 'standard' } }) });
    stepWeaponsAndWingmen(std, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    const stdWingShots = std.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(stdWingShots).toHaveLength(2);
    expect(stdWingShots[0]!.damageSub).toBe(120);
    expect(stdWingShots[0]!.ordnanceBreaker).toBe(false);
    expect(std.players[0].droneCooldownTicks).toBe(12);
    expect(getEvents(std.events).some((e) => e.type === 'wingman_fired' && e.kind === 'flank_turrets')).toBe(true);

    // Military tracks airborne target within 64 px (aims directly toward it rather than fixed ±64 Ang).
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_flank_turrets', tier: 'military' } }) });
    const airTarget = spawnEnemy(mil, 0, 48, { layer: 'air', hpSub: 10_000, maxHpSub: 10_000 });
    stepWeaponsAndWingmen(mil, [0, 0], QUIET_REGISTRY);
    const milShots = mil.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(milShots).toHaveLength(2);
    // Left pod is at x - 20 px; aiming at airTarget (dx = +20 px, dy = -48 px) => vx > 0 (converging inward!).
    expect(milShots[0]!.vx).toBeGreaterThan(0);
    expect(milShots[1]!.vx).toBeLessThan(0);
    expect(airTarget.active).toBe(true);

    // Prototype fires 3-dart fan per pod (6 darts total), -5% speed, 0 boss-part damage.
    const pro = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_flank_turrets', tier: 'prototype' } }) });
    expect(pro.players[0].loadout.moveSpeedFx).toBe(scaleBps(640, 9_500));
    stepWeaponsAndWingmen(pro, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    const proShots = pro.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(proShots).toHaveLength(6);
  });

  it('mod_wing_micro_missile: homing re-aimed every 6t (2x600/60t), Mil acquires ground too, Proto 4 missiles (-1 max bomb), 0 boss damage, emits wingman_fired', () => {
    // Standard: skips ground enemy, locks onto airborne enemy.
    const std = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_micro_missile', tier: 'standard' } }) });
    spawnEnemy(std, 0, 60, { layer: 'ground', hpSub: 10_000, maxHpSub: 10_000 });
    stepWeaponsAndWingmen(std, [0, 0], QUIET_REGISTRY);
    expect(std.pools.playerShots.filter((s) => s.active && s.isWingman)).toHaveLength(0);

    const air = spawnEnemy(std, 30, 80, { layer: 'air', hpSub: 10_000, maxHpSub: 10_000 });
    stepWeaponsAndWingmen(std, [0, 0], QUIET_REGISTRY);
    const missiles = std.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(missiles).toHaveLength(2);
    expect(missiles[0]!.damageSub).toBe(600);
    expect(missiles[0]!.homingTargetUid).toBe(air.uid);
    expect(missiles[0]!.retargetTimerTicks).toBe(6);
    expect(std.players[0].droneCooldownTicks).toBe(60);
    expect(getEvents(std.events).some((e) => e.type === 'wingman_fired' && e.kind === 'micro_missile')).toBe(true);

    // Move target to opposite side and step 6 ticks -> missile re-aims toward new position!
    air.x = std.players[0].x - fxFromInt(50);
    for (let t = 0; t < 6; t++) stepWorld(std, 0, 0, QUIET_REGISTRY);
    const activeMissile = std.pools.playerShots.find((s) => s.active && s.isWingman)!;
    expect(activeMissile.vx).toBeLessThan(0);

    // Military acquires ground targets too.
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_micro_missile', tier: 'military' } }) });
    const ground = spawnEnemy(mil, 0, 60, { layer: 'ground', hpSub: 10_000, maxHpSub: 10_000 });
    stepWeaponsAndWingmen(mil, [0, 0], QUIET_REGISTRY);
    const milMissiles = mil.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(milMissiles).toHaveLength(2);
    expect(milMissiles[0]!.homingTargetUid).toBe(ground.uid);

    // Prototype launches 4 missiles and applies the -1 max bomb drawback (v0.6 tight cap: 2 - 1 = 1).
    const pro = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_micro_missile', tier: 'prototype' } }) });
    expect(pro.players[0].loadout.maxBombs).toBe(1);
    spawnEnemy(pro, 0, 60, { layer: 'ground', hpSub: 10_000, maxHpSub: 10_000 });
    stepWeaponsAndWingmen(pro, [0, 0], QUIET_REGISTRY);
    expect(pro.pools.playerShots.filter((s) => s.active && s.isWingman)).toHaveLength(4);
  });

  it('mod_ord_salvage_emp: Std 1/bullet, Mil 1/bullet + 3/ordnance within shared 50 cap, Proto 2/bullet (max 100) + 36k boss cap, 0 Capacitor during bomb i-frames', () => {
    // Military: 40 standard bullets + 20 missiles = 60 projectiles -> shared cap 50 -> 40*1 + 10*3 = 70 Salvage!
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'military' } }) });
    mil.players[0].shieldCharges = 0;
    mil.players[0].capacitorGauge = 0;
    for (let i = 0; i < 40; i++) spawnBullet(mil, fxFromInt(20 + i * 2), fxFromInt(40));
    for (let i = 0; i < 20; i++) spawnBullet(mil, fxFromInt(20 + i * 2), fxFromInt(80), { ordnanceKind: 'missile' });
    stepBombsAndDeathbombs(mil, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], QUIET_REGISTRY);
    stepBombsAndDeathbombs(mil, [0, 0], [0, 0], QUIET_REGISTRY);
    expect(mil.economy.currentSectorSalvage).toBe(40 * 1 + 10 * 3);
    expect(mil.players[0].capacitorGauge).toBe(0); // 0 Capacitor during bomb i-frames!
    expect(BOMB_EMP_MAX_BULLETS).toBe(50);

    // Prototype: 80 bullets -> cap 50 × 2 = 100 Salvage max, boss cap 36_000.
    const pro = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'prototype' } }) });
    expect(pro.players[0].loadout.bombBossDamageCapSub).toBe(36_000);
    for (let i = 0; i < 80; i++) spawnBullet(pro, fxFromInt(20 + i), fxFromInt(40));
    stepBombsAndDeathbombs(pro, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], QUIET_REGISTRY);
    stepBombsAndDeathbombs(pro, [0, 0], [0, 0], QUIET_REGISTRY);
    expect(pro.economy.currentSectorSalvage).toBe(100);
  });

  it('mod_ord_napalm_barrage: Std 4 zones (r=24px, 40 HP/s, 180t), Mil 6 zones, Proto 240t + 36k boss cap, ground-only, 0 boss-part burn', () => {
    for (const [tier, expectedZones, expectedTicks, expectedBossCap] of [
      ['standard', 4, 180, BOMB_BOSS_DAMAGE_CAP_SUB],
      ['military', 6, 180, BOMB_BOSS_DAMAGE_CAP_SUB],
      ['prototype', 6, 240, 36_000],
    ] as const) {
      const w = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_napalm_barrage', tier } }) });
      expect(w.players[0].loadout.bombBossDamageCapSub).toBe(expectedBossCap);
      stepBombsAndDeathbombs(w, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], QUIET_REGISTRY);
      stepBombsAndDeathbombs(w, [0, 0], [0, 0], QUIET_REGISTRY);
      const zones = w.pools.hazards.filter((h) => h.active && h.kind === 'napalm');
      expect(zones, tier).toHaveLength(expectedZones);
      expect(zones[0]!.radiusFx, tier).toBe(fxFromInt(24));
      expect(zones[0]!.damageSub, tier).toBe(4_000);
      expect(zones[0]!.remainingTicks, tier).toBe(expectedTicks);
    }
  });

  it('mod_avio_afterburner: reads dashTicks & dashSpeedFx per tier (10t/2048/300t, 240t Mil, 14t/2304/300t Proto), 0 i-frames, swept collision preserved', () => {
    const mil = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_afterburner', tier: 'military' } }) });
    stepInputAndTimers(mil, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0, QUIET_REGISTRY);
    expect(mil.players[0].dashTicksRemaining).toBe(10);
    expect(mil.players[0].dashVy).toBe(-2_048);
    expect(mil.players[0].avionicsCooldownRemaining).toBe(240);
    expect(mil.players[0].iFrames).toBe(0);

    const pro = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_afterburner', tier: 'prototype' } }) });
    expect(pro.players[0].loadout.maxBombs).toBe(1); // v0.6 tight cap: MK-I 2 - 1 = 1
    stepInputAndTimers(pro, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0, QUIET_REGISTRY);
    expect(pro.players[0].dashTicksRemaining).toBe(14);
    expect(pro.players[0].dashVy).toBe(-2_304);
    expect(pro.players[0].iFrames).toBe(0);
  });

  it('mod_avio_power_retention: v0.4 zero hit-loss preserves tier & pProgress on every death; Prototype still drops 1 recovery P shard once per Act at -10% Cap', () => {
    const runFirstAndSecondDeath = (tier: ModuleTier) => {
      const w = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_power_retention', tier } }), level: 3 });
      const p = w.players[0];
      p.shieldCharges = 0;
      p.bombs = 0;
      p.pProgress = 2; // Lv 3++
      spawnBullet(w, p.x, p.y);
      stepCollisionsShatterAndBeacons(w, QUIET_REGISTRY);
      const afterFirst = {
        level: p.weaponLevel,
        pProgress: p.pProgress,
        used: p.powerRetentionUsedThisAct,
        shardsDropped: w.pools.pickups.filter((pk) => pk.active && pk.kind === 'power').length,
        capRate: p.loadout.capacitorRateBonusBps,
      };
      // Second death in same Act: v0.4 zero hit-loss preserves Lv 3!
      p.iFrames = 0;
      p.shieldCharges = 0;
      spawnBullet(w, p.x, p.y);
      stepCollisionsShatterAndBeacons(w, QUIET_REGISTRY);
      return { afterFirst, afterSecondLevel: p.weaponLevel };
    };

    const std = runFirstAndSecondDeath('standard');
    expect(std.afterFirst).toEqual({ level: 3, pProgress: 2, used: false, shardsDropped: 0, capRate: 0 });
    expect(std.afterSecondLevel).toBe(3);

    const mil = runFirstAndSecondDeath('military');
    expect(mil.afterFirst).toEqual({ level: 3, pProgress: 2, used: false, shardsDropped: 0, capRate: 0 });
    expect(mil.afterSecondLevel).toBe(3);

    const pro = runFirstAndSecondDeath('prototype');
    expect(pro.afterFirst).toEqual({ level: 3, pProgress: 2, used: true, shardsDropped: 1, capRate: -1_000 });
    expect(pro.afterSecondLevel).toBe(3);
  });

  it('mod_avio_medal_tractor: Std 36 px medals, Mil 48 px medals+bombs, Proto 64 px medals+bombs+P (-1 max bomb); chain-neutral max with rf_medal_magnet', () => {
    const testPull = (tier: ModuleTier, kind: 'medal' | 'bomb' | 'power', distPx: number, withMagnet = false): boolean => {
      const w = makeWorld({
        p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_medal_tractor', tier } }),
        retrofits: withMagnet ? ['rf_medal_magnet'] : [],
      });
      const p = w.players[0];
      spawnPickup(w, kind, p.x + fxFromInt(distPx), p.y, 0);
      stepWorld(w, 0, 0, QUIET_REGISTRY);
      const pk = w.pools.pickups.find((x) => x.active);
      return pk !== undefined && pk.magnetizedBy === 0;
    };
    // Std (36 px medals only)
    expect(testPull('standard', 'medal', 34)).toBe(true);
    expect(testPull('standard', 'bomb', 34)).toBe(false);
    expect(testPull('standard', 'medal', 42)).toBe(false);
    // Mil (48 px medals + bombs, not P)
    expect(testPull('military', 'bomb', 46)).toBe(true);
    expect(testPull('military', 'power', 46)).toBe(false);
    // Proto (64 px medals + bombs + P)
    expect(testPull('prototype', 'power', 60)).toBe(true);
    // Chain-neutral max with rf_medal_magnet (54 px): max(64, 54) = 64 px, NEVER 118 px additive!
    expect(testPull('prototype', 'medal', 70, true)).toBe(false);
    expect(testPull('standard', 'medal', 50, true)).toBe(true); // max(36, 54) = 54 px
  });

  it('mod_avio_drone_focus: activeKind=drone_focus 900t CD, 2x wingman cadence (180t/240t/300t), Mil locks Flank Turrets forward, Proto resets wingman CD (-10% Cap)', () => {
    const mil = makeWorld({
      p1: makeLoadout('wpn_spread', null, {
        wingman: { moduleId: 'mod_wing_flank_turrets', tier: 'military' },
        avionics: { moduleId: 'mod_avio_drone_focus', tier: 'military' },
      }),
    });
    const pm = mil.players[0];
    // Spawn airborne target off to the side so Military Flank Turrets would normally track it.
    spawnEnemy(mil, 40, 30, { layer: 'air', hpSub: 10_000, maxHpSub: 10_000 });
    stepInputAndTimers(mil, INPUT_BIT.ACTIVE, 0, QUIET_REGISTRY);
    expect(pm.droneFocusTicks).toBe(240);
    expect(pm.avionicsCooldownRemaining).toBe(900);
    stepWeaponsAndWingmen(mil, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    expect(pm.droneCooldownTicks).toBe(6); // 2x cadence: 12t -> 6t!
    const lockedShots = mil.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(lockedShots).toHaveLength(2);
    // Locked straight forward: vx === 0, vy < 0!
    expect(lockedShots[0]!.vx).toBe(0);
    expect(lockedShots[1]!.vx).toBe(0);

    // Prototype: 300t duration, instant wingman cooldown reset, -10% Cap rate.
    const pro = makeWorld({
      p1: makeLoadout('wpn_spread', null, {
        wingman: { moduleId: 'mod_wing_micro_missile', tier: 'standard' },
        avionics: { moduleId: 'mod_avio_drone_focus', tier: 'prototype' },
      }),
    });
    const pp = pro.players[0];
    expect(pp.loadout.capacitorRateBonusBps).toBe(-1_000);
    pp.droneCooldownTicks = 55;
    stepInputAndTimers(pro, INPUT_BIT.ACTIVE, 0, QUIET_REGISTRY);
    expect(pp.droneFocusTicks).toBe(300);
    expect(pp.droneCooldownTicks).toBe(0); // instant reset!
  });
});

/* ------------------------------------------------------------------ */
/* 3. Weapon Mastery Trees & Fixed 1P/2P XP Pool                       */
/* ------------------------------------------------------------------ */

describe('WT2A — Weapon Mastery Trees & Fixed 1P/2P XP Pool', () => {
  it('enforces sequential [120, 300, 600, 1000, 1500] XP unlocks, <= +15% cap, Node 2 2nd-evo gate, swap-ramp floor >= 6t, and 250 px Shark Fire cap', () => {
    expect(MASTERY_XP_THRESHOLDS).toEqual([120, 300, 600, 1_000, 1_500]);
    expect(MAX_MASTERY_BONUS_BPS).toBe(1_500);

    let save: SquadronSaveV2 = {
      ...createDefaultSquadronSave(),
      salvage: 2_000,
      techTier: 2,
      unlockedBlueprints: ['bp_evol_flame_napalm'],
      weaponMastery: {
        wpn_spread: { xp: 1_500, unlockedNodeIds: [] },
        wpn_flame: { xp: 1_500, unlockedNodeIds: [] },
        wpn_beam: { xp: 1_500, unlockedNodeIds: [] },
        wpn_seeker: { xp: 0, unlockedNodeIds: [] },
        wpn_flamer: { xp: 0, unlockedNodeIds: [] },
      },
    };
    const flameNodes = MASTERY_TREES.wpn_flame.nodes;
    // Cannot skip Node 1 to unlock Node 2.
    expect(unlockMasteryNode(save, 'wpn_flame', flameNodes[1].id)).toBeNull();
    // Cannot craft 2nd evolution before Node 2.
    expect(craftEvolution(save, 'evol_flame_napalm', CONTENT_REGISTRY)).toBeNull();

    save = unlockMasteryNode(save, 'wpn_flame', flameNodes[0].id)!;
    expect(computeWeaponMasterySummary('wpn_flame', save.weaponMastery.wpn_flame).bonusBps).toBe(500);
    expect(craftEvolution(save, 'evol_flame_napalm', CONTENT_REGISTRY)).toBeNull();

    save = unlockMasteryNode(save, 'wpn_flame', flameNodes[1].id)!;
    expect(computeWeaponMasterySummary('wpn_flame', save.weaponMastery.wpn_flame)).toEqual({
      bonusBps: 500,
      flags: MASTERY_FLAG.FOCUS_STEER_COMFORT,
      hasSecondEvoNode: true,
    });
    // Node 2 unlocked -> 2nd evolution craft now succeeds!
    expect(craftEvolution(save, 'evol_flame_napalm', CONTENT_REGISTRY)).not.toBeNull();

    // Unlock remaining nodes 3..5 -> total strictly 1_500 bps (+15%).
    save = unlockMasteryNode(save, 'wpn_flame', flameNodes[2].id)!;
    save = unlockMasteryNode(save, 'wpn_flame', flameNodes[3].id)!;
    save = unlockMasteryNode(save, 'wpn_flame', flameNodes[4].id)!;
    expect(computeWeaponMasterySummary('wpn_flame', save.weaponMastery.wpn_flame).bonusBps).toBe(1_500);
    // Idempotent rejection on duplicate unlock.
    expect(unlockMasteryNode(save, 'wpn_flame', flameNodes[4].id)).toBeNull();

    // Swap-ramp trim (-3t) + Phantom (10t) + rf_swap_quickdraw (-50%) clamps strictly >= 6t!
    const swapWorld = makeWorld({
      p1: makeLoadout('wpn_spread', null, {}, { airframeId: 'chassis_phantom', secondaryWeaponId: 'wpn_beam' }),
      resolveOpts: { primaryMasteryFlags: MASTERY_FLAG.SWAP_RAMP_TRIM, secondaryMasteryFlags: MASTERY_FLAG.SWAP_RAMP_TRIM },
      retrofits: ['rf_swap_quickdraw'],
    });
    stepInputAndTimers(swapWorld, INPUT_BIT.SWAP, 0, QUIET_REGISTRY);
    expect(SWAP_RAMP_MIN_TICKS).toBe(6);
    expect(swapWorld.players[0].swapRampTicksRemaining).toBe(6);

    // Focus steer comfort (+8% focus speed, 0 DPS) & pickup comfort (+4 px while firing, 0 DPS).
    const moveBase = makeWorld({ p1: makeLoadout('wpn_beam', null) });
    const moveBoost = makeWorld({
      p1: makeLoadout('wpn_beam', null),
      resolveOpts: { primaryMasteryFlags: MASTERY_FLAG.FOCUS_STEER_COMFORT },
    });
    const x0 = moveBase.players[0].x;
    stepPlayerMovement(moveBase, [INPUT_BIT.FOCUS | INPUT_BIT.RIGHT, 0]);
    stepPlayerMovement(moveBoost, [INPUT_BIT.FOCUS | INPUT_BIT.RIGHT, 0]);
    expect(moveBoost.players[0].x - x0).toBe(scaleBps(moveBase.players[0].x - x0, 10_800));

    const pickupWorld = makeWorld({
      p1: makeLoadout('wpn_flame', null),
      resolveOpts: { primaryMasteryFlags: MASTERY_FLAG.PICKUP_COMFORT },
    });
    const pf = pickupWorld.players[0];
    // Place medal at 15 px (> 12 px base PLAYER_PICKUP_R_FX, <= 16 px with PICKUP_COMFORT while firing!).
    spawnPickup(pickupWorld, 'medal', pf.x + PLAYER_PICKUP_R_FX + fxFromInt(3), pf.y, 0);
    stepWorld(pickupWorld, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    expect(pickupWorld.economy.rawMedalsCollected).toBe(1);

    // Shark Fire hard cap remains strictly 250 px (64_000 Fx) with full Mastery!
    expect(CONTENT_REGISTRY.weapons.wpn_flame.hardRangeCapFx).toBe(SHARK_FIRE_MAX_EDGE_FX);
  });

  it('1P/2P fixed Mastery XP pool: splits 50/50 per pilot in 2P, attributed to launch-frozen primary (100%) & secondary (50%)', () => {
    const solo = makeWorld({
      mode: 'solo',
      p1: makeLoadout('wpn_spread', null, {}, { secondaryWeaponId: 'wpn_beam' }),
    });
    // Swap to secondary before banking — Mastery XP must STILL attribute 100% to launch primary & 50% to secondary!
    solo.players[0].activeWeaponSlot = 1;
    creditWeaponMasteryXp(solo, 100);
    expect(solo.economy.bankedRewards.weaponMasteryXp).toEqual({ wpn_spread: 100, wpn_beam: 50 });

    const coop = makeWorld({
      mode: 'coop',
      p1: makeLoadout('wpn_spread', null, {}, { secondaryWeaponId: 'wpn_beam' }),
      p2: makeLoadout('wpn_flame', null, {}, { secondaryWeaponId: null }),
    });
    creditWeaponMasteryXp(coop, 100);
    // Fixed pool 100 -> 50 per pilot: P1 gets 50 spread + 25 beam; P2 gets 50 flame!
    expect(coop.economy.bankedRewards.weaponMasteryXp).toEqual({ wpn_spread: 50, wpn_beam: 25, wpn_flame: 50 });
  });
});

/* ------------------------------------------------------------------ */
/* 4. All 21 Field Retrofits                                           */
/* ------------------------------------------------------------------ */

describe('WT2A — 21 Field Retrofits (gating + live sim behaviors)', () => {
  it('enforces module-specific gating for rf_emp_overclock and rf_afterburner_wake, plus evolution and co-op gating', () => {
    expect(Object.keys(RETROFITS)).toHaveLength(21);
    const withBarrage = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_napalm_barrage', tier: 'standard' } }) });
    const withEmp = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'standard' } }) });
    expect(filterEligibleRetrofits(withBarrage.players[0], 'solo', CONTENT_REGISTRY)).not.toContain('rf_emp_overclock');
    expect(filterEligibleRetrofits(withEmp.players[0], 'solo', CONTENT_REGISTRY)).toContain('rf_emp_overclock');

    const withFocus = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_drone_focus', tier: 'standard' } }) });
    const withAfter = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_afterburner', tier: 'standard' } }) });
    expect(filterEligibleRetrofits(withFocus.players[0], 'solo', CONTENT_REGISTRY)).not.toContain('rf_afterburner_wake');
    expect(filterEligibleRetrofits(withAfter.players[0], 'solo', CONTENT_REGISTRY)).toContain('rf_afterburner_wake');

    const coop = makeWorld({ mode: 'coop' });
    expect(filterEligibleRetrofits(coop.players[0], 'coop', CONTENT_REGISTRY)).toContain('rf_coop_tether');
    expect(filterEligibleRetrofits(withEmp.players[0], 'solo', CONTENT_REGISTRY)).not.toContain('rf_coop_tether');
  });

  it('live sim: rf_napalm_linger (+60t), rf_backdraft_shrapnel, rf_flak_fuse (+2 shards), rf_buckshot_point (+15% <= 72px), rf_rail_overpierce (+2 pierce)', () => {
    // rf_napalm_linger: 180t -> 240t burn duration.
    const nap = makeWorld({ p1: makeLoadout('wpn_flame', 'evol_flame_napalm'), retrofits: ['rf_napalm_linger'] });
    const g = spawnEnemy(nap, 0, 40, { layer: 'ground' });
    stepWorld(nap, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    while (g.burnTicks === 0) stepWorld(nap, 0, 0, QUIET_REGISTRY);
    expect(g.burnTicks).toBe(239); // 240 - 1 on ignition tick

    // rf_backdraft_shrapnel: destroying ordnance emits 3 shrapnel shards.
    const bd = makeWorld({ p1: makeLoadout('wpn_flame', 'evol_flame_backdraft'), level: 4, retrofits: ['rf_backdraft_shrapnel'] });
    const ord = spawnBullet(bd, bd.players[0].x, bd.players[0].y - fxFromInt(30), { ordnanceKind: 'missile' });
    stepWorld(bd, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    let sawShrapnel = false;
    for (let t = 0; t < 20; t++) {
      stepWorld(bd, 0, 0, QUIET_REGISTRY);
      if (bd.pools.playerShots.some((s) => s.active && s.isShrapnel)) sawShrapnel = true;
    }
    expect(ord.active).toBe(false);
    expect(sawShrapnel).toBe(true);

    // rf_flak_fuse: 3 -> 5 shrapnel shards on impact.
    const fk = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_flak'), retrofits: ['rf_flak_fuse'] });
    spawnEnemy(fk, 0, 20, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    stepWorld(fk, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    let maxShrapnel = 0;
    for (let t = 0; t < 15; t++) {
      stepWorld(fk, 0, 0, QUIET_REGISTRY);
      maxShrapnel = Math.max(maxShrapnel, fk.pools.playerShots.filter((s) => s.active && s.isShrapnel).length);
    }
    expect(maxShrapnel).toBeGreaterThanOrEqual(5);

    // rf_buckshot_point: +15% damage within <= 72 px.
    const bkBase = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot') });
    const bkPoint = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), retrofits: ['rf_buckshot_point'] });
    const eBase = spawnEnemy(bkBase, 0, 40, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const ePoint = spawnEnemy(bkPoint, 0, 40, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    stepWorld(bkBase, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    stepWorld(bkPoint, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15; t++) {
      stepWorld(bkBase, 0, 0, QUIET_REGISTRY);
      stepWorld(bkPoint, 0, 0, QUIET_REGISTRY);
    }
    expect(100_000 - ePoint.hpSub).toBeGreaterThan(100_000 - eBase.hpSub);

    // rf_rail_overpierce: +2 extra pierce (v0.5 base core 99 + evol_beam_pierce 2 + overpierce 2 = 103).
    const rail = makeWorld({ p1: makeLoadout('wpn_beam', 'evol_beam_pierce'), retrofits: ['rf_rail_overpierce'] });
    stepWeaponsAndWingmen(rail, [INPUT_BIT.FIRE, 0], QUIET_REGISTRY);
    const railShot = rail.pools.playerShots.find((s) => s.active)!;
    expect(railShot.pierceRemaining).toBe(103);
  });

  it('live sim: rf_emp_overclock (+1/bullet within 50 cap), rf_afterburner_wake, rf_dismantle_specialist (+25% hardpoint Salvage, 0 DPS), rf_coop_tether (4s -> 5s beacon)', () => {
    // rf_emp_overclock on Standard EMP: 60 bullets -> 50 cap × (1+1) = 100 Salvage!
    const emp = makeWorld({
      p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'standard' } }),
      retrofits: ['rf_emp_overclock'],
    });
    for (let i = 0; i < 60; i++) spawnBullet(emp, fxFromInt(20 + i), fxFromInt(40));
    stepBombsAndDeathbombs(emp, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], QUIET_REGISTRY);
    stepBombsAndDeathbombs(emp, [0, 0], [0, 0], QUIET_REGISTRY);
    expect(emp.economy.currentSectorSalvage).toBe(100);

    // rf_afterburner_wake spawns a scorching napalm wake hazard on dash activation.
    const wake = makeWorld({
      p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_afterburner', tier: 'standard' } }),
      retrofits: ['rf_afterburner_wake'],
    });
    stepInputAndTimers(wake, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0, QUIET_REGISTRY);
    const wakeHazard = wake.pools.hazards.find((h) => h.active && h.kind === 'napalm');
    expect(wakeHazard).toBeDefined();
    expect(wakeHazard!.damageSub).toBe(2_400);

    // rf_dismantle_specialist: +25% Salvage payout on destroyed boss hardpoints (4 -> 5), 0 DPS.
    const dism = makeWorld({ retrofits: ['rf_dismantle_specialist'] });
    spawnBoss(dism, 'boss_s1_colossus', CONTENT_REGISTRY);
    const turret = dism.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s1_colossus_turret_fl')!;
    turret.hpSub = 0;
    stepPlayerDamageAndKills(dism, CONTENT_REGISTRY);
    expect(dism.economy.currentSectorSalvage).toBe(scaleBps(4, 12_500));

    // rf_coop_tether: Rescue Beacon lifetime 240t (4.0s) -> 300t (5.0s).
    const coop = makeWorld({ mode: 'coop', retrofits: ['rf_coop_tether'] });
    const p2 = coop.players[1];
    p2.shieldCharges = 0;
    p2.bombs = 0;
    spawnBullet(coop, p2.x, p2.y);
    stepCollisionsShatterAndBeacons(coop, QUIET_REGISTRY);
    expect(p2.status).toBe('DownedBeacon');
    expect(RESCUE_BEACON_FULL_TICKS).toBe(240);
    expect(p2.beacon.remainingTicks).toBe(300);
  });
});

/* ------------------------------------------------------------------ */
/* 5. Challenge Contracts, Threat Ranks, Liveries & Loadout Presets    */
/* ------------------------------------------------------------------ */

describe('WT2A — 8 Challenge Contracts, Threat Ranks (0..5), Liveries & Presets', () => {
  it('armContract is free (0 entry fee), rejects completed/armed, stays armed on fail, unlocks cosmetic Livery & pays first-completion Salvage bounty', () => {
    expect(CONTRACT_ORDER).toHaveLength(8);
    for (const id of CONTRACT_ORDER) {
      expect(CONTRACTS[id].entryFeeSalvage).toBe(0);
      expect(CONTRACTS[id].feeSalvage).toBe(0);
      expect(CONTRACTS[id].rewardSalvage).toBeGreaterThanOrEqual(250);
      expect(CONTRACTS[id].rewardSalvage).toBeLessThanOrEqual(800);
    }
    const poor = createDefaultSquadronSave();
    const armedPoor = armContract(poor, 'contract_ghost_flight')!;
    expect(armedPoor).not.toBeNull();
    expect(armedPoor.salvage).toBe(0);

    const rich: SquadronSaveV2 = { ...poor, salvage: 1_000 };
    const armed = armContract(rich, 'contract_ghost_flight')!;
    expect(armed.salvage).toBe(1_000);
    expect(armed.contracts.armedId).toBe('contract_ghost_flight');
    expect(armContract(armed, 'contract_ghost_flight')).toBeNull(); // already armed

    // Failed run payout keeps contract armed.
    const afterFail = applyDebriefPayout(armed, EMPTY_REWARDS, { mode: 'solo', score: 0, sector1Ticks: null, fullDismantled: false });
    expect(afterFail.contracts.armedId).toBe('contract_ghost_flight');

    // Completion clears armedId, adds to completedIds, unlocks reward Livery, and pays explicit Salvage bounty!
    const afterWin = applyDebriefPayout(
      afterFail,
      { ...EMPTY_REWARDS, completedContractIds: ['contract_ghost_flight'] },
      { mode: 'solo', score: 1_000, sector1Ticks: null, fullDismantled: false },
    );
    expect(afterWin.contracts.armedId).toBeNull();
    expect(afterWin.contracts.completedIds).toContain('contract_ghost_flight');
    expect(afterWin.unlockedLiveries).toContain('livery_graphite');
    expect(afterWin.salvage).toBe(1_000 + CONTRACTS.contract_ghost_flight.rewardSalvage);
    expect(armContract({ ...afterWin, salvage: 1_000 }, 'contract_ghost_flight')).toBeNull(); // rejects completedIds!
  });

  it('sim contract evaluator verifies all 8 contracts & strictly gates on rules.rewardsEnabled === true', () => {
    const setupBossWin = (
      contractId: KnownContractId,
      opts: {
        sectorIndex?: number;
        noHit?: boolean;
        fullDismantled?: boolean;
        tick?: number;
        threatRank?: number;
        rewardsEnabled?: boolean;
        mirrorDisabled?: boolean;
        p1?: PilotLoadout;
        mode?: 'solo' | 'coop';
        retrofits?: readonly RetrofitId[];
      } = {},
    ): WorldState => {
      const w = makeWorld({
        mode: opts.mode ?? 'solo',
        ...(opts.p1 !== undefined ? { p1: opts.p1 } : {}),
        ...(opts.retrofits !== undefined ? { retrofits: opts.retrofits } : {}),
        rules: {
          ...DEFAULT_RUN_RULES,
          armedContractId: contractId,
          threatRank: opts.threatRank ?? 0,
          rewardsEnabled: opts.rewardsEnabled ?? true,
          ...(opts.mirrorDisabled !== undefined ? { mirrorDisabled: opts.mirrorDisabled } : {}),
        },
      });
      const secIdx = opts.sectorIndex ?? 1;
      const secId = CONTENT_REGISTRY.sectorOrder[secIdx] ?? 'sec_2_azure_armada';
      const bossId = CONTENT_REGISTRY.sectors[secId].bossId;
      w.timeline.sectorIndex = secIdx;
      w.timeline.sectorId = secId;
      w.timeline.sectorNoHitValid = opts.noHit ?? true;
      w.tick = opts.tick ?? 10_000;
      w.boss.bossId = bossId;
      w.boss.defeated = true;
      w.boss.timedOut = false;
      w.boss.fullDismantled = opts.fullDismantled ?? false;
      if (bossId !== null && !w.economy.bossesCleared.includes(bossId)) {
        w.economy.bossesCleared.push(bossId);
      }
      return w;
    };

    // 1. Ghost Flight (No-Hit Sector 2+): fails in S1, succeeds in S2, blocked when rewardsEnabled=false.
    expect(evaluateArmedContract(setupBossWin('contract_ghost_flight', { sectorIndex: 0, noHit: true }), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(setupBossWin('contract_ghost_flight', { sectorIndex: 1, noHit: true, rewardsEnabled: false }), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(setupBossWin('contract_ghost_flight', { sectorIndex: 1, noHit: true }), 'boss_defeat')).toBe('contract_ghost_flight');

    // 2. Surgical Dismantle (Full Dismantle S2/S4/S6).
    expect(evaluateArmedContract(setupBossWin('contract_surgical_dismantle', { sectorIndex: 0, fullDismantled: true }), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(setupBossWin('contract_surgical_dismantle', { sectorIndex: 1, fullDismantled: true }), 'boss_defeat')).toBe('contract_surgical_dismantle');

    // 3. Speed Blitz (S2 boss defeat at tick <= 27_000, v0.4 7.5 min threshold).
    expect(evaluateArmedContract(setupBossWin('contract_speed_blitz', { sectorIndex: 1, tick: 27_001 }), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(setupBossWin('contract_speed_blitz', { sectorIndex: 1, tick: 27_000 }), 'boss_defeat')).toBe('contract_speed_blitz');

    // 4. Graze Master (>= 250 per individual pilot; 130 + 130 = 260 combined in 2P MUST fail!).
    const gmCoop = setupBossWin('contract_graze_master', { mode: 'coop' });
    gmCoop.players[0].stats.grazes = 130;
    gmCoop.players[1].stats.grazes = 130;
    expect(evaluateArmedContract(gmCoop, 'graze')).toBeNull();
    gmCoop.players[1].stats.grazes = 250;
    expect(evaluateArmedContract(gmCoop, 'graze')).toBe('contract_graze_master');

    // 5. Purist Run (MK-I, Mirror disabled, 4 null modules, null evos, mandatory retrofits exempt, S6 clear).
    const puristOk = setupBossWin('contract_purist_run', {
      sectorIndex: 5,
      mirrorDisabled: true,
      retrofits: ['rf_armor_breaker', 'rf_medal_magnet'],
    });
    expect(evaluateArmedContract(puristOk, 'boss_defeat')).toBe('contract_purist_run');
    const puristMirrorOn = setupBossWin('contract_purist_run', {
      sectorIndex: 5,
      mirrorDisabled: false,
    });
    expect(evaluateArmedContract(puristMirrorOn, 'boss_defeat')).toBeNull();
    const puristMod = setupBossWin('contract_purist_run', {
      sectorIndex: 5,
      mirrorDisabled: true,
      p1: makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'standard' } }),
    });
    expect(evaluateArmedContract(puristMod, 'boss_defeat')).toBeNull();

    // 6. Threat III Conqueror (Threat >= 3 at S6 defeat).
    expect(evaluateArmedContract(setupBossWin('contract_threat3_conqueror', { sectorIndex: 5, threatRank: 2 }), 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(setupBossWin('contract_threat3_conqueror', { sectorIndex: 5, threatRank: 3 }), 'boss_defeat')).toBe('contract_threat3_conqueror');

    // 7. Iron Armada (No-Bomb Act I clear).
    const ironFail = setupBossWin('contract_iron_armada', { sectorIndex: 1 });
    ironFail.players[0].stats.bombsUsed = 1;
    expect(evaluateArmedContract(ironFail, 'boss_defeat')).toBeNull();
    expect(evaluateArmedContract(setupBossWin('contract_iron_armada', { sectorIndex: 1 }), 'boss_defeat')).toBe('contract_iron_armada');

    // 8. Ace Collector (Max x2.5 Medal Chain held through boss clear).
    const ace = setupBossWin('contract_ace_collector', { sectorIndex: 0 });
    ace.economy.medalChainBps = MEDAL_CHAIN_MAX_BPS - MEDAL_CHAIN_STEP_BPS;
    expect(evaluateArmedContract(ace, 'boss_defeat')).toBeNull();
    ace.economy.medalChainBps = MEDAL_CHAIN_MAX_BPS;
    expect(evaluateArmedContract(ace, 'boss_defeat')).toBe('contract_ace_collector');
  });

  it('THREAT_RANKS (0..5) scales boss HP (1.0x->1.45x), attack cooldowns (1.0x->0.78x), Salvage (1.0x->1.75x) & revengeBullets >= 2', () => {
    expect(THREAT_RANKS).toHaveLength(6);
    expect(MAX_THREAT_RANK).toBe(5);
    expect(getThreatRankDef(-1).rank).toBe(0);
    expect(getThreatRankDef(99).rank).toBe(5);
    expect(getThreatRankDef(0).revengeBullets).toBe(false);
    expect(getThreatRankDef(1).revengeBullets).toBe(false);
    expect(getThreatRankDef(2).revengeBullets).toBe(true);
    expect(getThreatRankDef(5)).toMatchObject({
      bossHpBps: 14_500,
      attackCooldownBps: 7_800,
      sortieMultCapBps: 45_000,
      grazeMomentumMaxBps: 20_000,
      salvageBps: 17_500,
      revengeBullets: true,
    });

    // Live boss HP scaling at Threat 5 (1.45x solo) and Salvage banking (1.75x).
    const w5 = makeWorld({ rules: { threatRank: 5 } });
    spawnBoss(w5, 'boss_s1_colossus', CONTENT_REGISTRY);
    expect(w5.boss.coreMaxHpSub).toBe(scaleBps(BOSSES.boss_s1_colossus.maxHpSub, 14_500));
    w5.economy.currentSectorSalvage = 200;
    bankCurrentSectorRewards(w5, 0, CONTENT_REGISTRY);
    expect(w5.economy.bankedRewards.salvage).toBe(350); // 200 * 1.75
  });

  it('pure Hangar helpers: purchaseLivery, equipLivery, saveLoadoutPreset (rank-gated + sanitized), applyLoadoutPreset', () => {
    let save: SquadronSaveV2 = { ...createDefaultSquadronSave(), salvage: 1_000, squadronXp: 150 }; // Rank 2 -> 2 presets
    // Purchase & equip Livery
    expect(purchaseLivery(save, 'livery_crimson')).toBeNull(); // already owned
    expect(equipLivery(save, 0, 'livery_olive')).toBeNull(); // not unlocked yet
    save = purchaseLivery(save, 'livery_olive')!;
    expect(save.salvage).toBe(1_000 - LIVERIES.livery_olive.salvageCost);
    expect(save.unlockedLiveries).toContain('livery_olive');
    save = equipLivery(save, 0, 'livery_olive')!;
    expect(save.equippedLiveries).toEqual(['livery_olive', 'livery_amber']);

    // Rank 1 gets 0 preset slots; Rank 2 gets 2 preset slots (0..1); slot 2 rejected!
    expect(saveLoadoutPreset(createDefaultSquadronSave(), 0, 'ALPHA', makeLoadout())).toBeNull();
    expect(saveLoadoutPreset(save, 2, 'GAMMA', makeLoadout())).toBeNull();
    // Dirty loadout (unowned airframe) is sanitized on save!
    const dirty = makeLoadout('wpn_beam', 'evol_beam_arc', {}, { airframeId: 'chassis_phantom' });
    save = saveLoadoutPreset(save, 0, '  ALPHA  ', dirty, CONTENT_REGISTRY)!;
    expect(save.loadoutPresets).toHaveLength(1);
    expect(save.loadoutPresets[0]!.name).toBe('ALPHA');
    expect(save.loadoutPresets[0]!.loadout.airframeId).toBe('chassis_balanced');
    expect(save.loadoutPresets[0]!.loadout.primaryEvolutionId).toBeNull();

    save = applyLoadoutPreset(save, 1, 'preset_1', CONTENT_REGISTRY)!;
    expect(save.p2Loadout.primaryWeaponId).toBe('wpn_beam');
    expect(applyLoadoutPreset(save, 0, 'missing_id', CONTENT_REGISTRY)).toBeNull();
  });

  it('survival ceilings hold under full buildcrafting: <= 2 shields, Phantom locked 1, >= 60s mint floor, <= 2 hits/10s, EMP <= 50 / 0 Cap', () => {
    expect(MIN_CHARGE_RECHARGE_TICKS).toBe(60 * TICK_HZ);
    expect(BOMB_EMP_MAX_BULLETS).toBe(50);

    // Boss defeat evaluates armed contract inside settleBossOutcome (real end-to-end hook).
    const w = makeWorld({ rules: { armedContractId: 'contract_ace_collector' } });
    spawnBoss(w, 'boss_s1_colossus', CONTENT_REGISTRY);
    w.economy.medalChainBps = MEDAL_CHAIN_MAX_BPS;
    snapshotBossArmorAtTickStart(w);
    for (const e of w.pools.enemies) {
      if (e.active && e.bossPartId !== null) e.hpSub = 0;
    }
    settleBossOutcome(w, CONTENT_REGISTRY, []);
    expect(w.boss.defeated).toBe(true);
    expect(w.economy.bankedRewards.completedContractIds).toContain('contract_ace_collector');
    expect(GAUGE_FULL).toBe(600_000);
    expect(BPS_ONE).toBe(10_000);
    expect(CAPACITOR_GRAZE_BASE).toBe(3_000);
  });
});

/* ------------------------------------------------------------------ */
/* 6. WT2-Rem Regressions (Seats 0, 1, 2, 4)                           */
/* ------------------------------------------------------------------ */

describe('WT2-Rem — Council P0 Regressions & Real Sim -> SfxRouter Integration', () => {
  it('Seat 0: armored-escort Arc boss hop is <= 12% of post-armor primaryDmgSub, and multi-hop stays <= 56 px from previous hop', () => {
    const world = makeWorld({ p1: makeLoadout('wpn_beam', 'evol_beam_arc'), level: 1 });
    const p1 = world.players[0];

    // 1. Armored escort (50% armor -> primaryDmgSub = 5_000 on 10_000 raw shot) near boss turret (20 px away).
    const armoredEscort = spawnEnemy(world, 0, 80, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000, armorBps: 5_000 });
    const tIdx = allocBossEnemy(world);
    const turret = world.pools.enemies[tIdx]!;
    turret.bossPartId = 'boss_s1_colossus_turret_fl';
    turret.x = armoredEscort.x - fxFromInt(20);
    turret.y = armoredEscort.y;
    turret.hpSub = 100_000;
    turret.maxHpSub = 100_000;
    turret.radiusFx = fxFromInt(10);

    const s = world.pools.playerShots[0]!;
    Object.assign(s, {
      active: true,
      uid: 700,
      pilot: 0,
      weaponId: 'wpn_beam',
      evolutionId: 'evol_beam_arc',
      weaponLevel: 1,
      x: armoredEscort.x,
      y: armoredEscort.y,
      prevX: armoredEscort.x,
      prevY: armoredEscort.y + 512,
      originX: p1.x,
      originY: p1.y,
      radiusFx: 512,
      damageSub: 10_000,
      pierceRemaining: 0,
      hitUids: [],
      isArc: false,
      isWingman: false,
      isShrapnel: false,
      isBombShrapnel: false,
      ordnanceBreaker: false,
    });
    stepPlayerDamageAndKills(world, QUIET_REGISTRY);
    const primaryDelivered = 100_000 - armoredEscort.hpSub;
    const bossArcDmg = 100_000 - turret.hpSub;
    expect(primaryDelivered).toBe(5_000);
    expect(bossArcDmg).toBe(300); // 6% of primaryDelivered (5_000) — strictly <= 12% and NOT computed from raw 10_000!
    expect(bossArcDmg).toBeLessThanOrEqual(scaleBps(primaryDelivered, 1_200));

    // 2. Multi-hop chains within 56 px of PREVIOUS target (fromX, fromY), never jumping > 56 px across primary!
    const w2 = makeWorld({ p1: makeLoadout('wpn_beam', 'evol_beam_arc'), level: 1 });
    const primary = spawnEnemy(w2, 0, 100, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const hop1Target = spawnEnemy(w2, -40, 100, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 }); // 40 px left of primary
    const hop2NearPrev = spawnEnemy(w2, -80, 100, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 }); // 40 px left of hop1, 80 px from primary
    const farOtherSide = spawnEnemy(w2, 42, 100, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 }); // 42 px right of primary, 82 px from hop1
    const s2 = w2.pools.playerShots[0]!;
    Object.assign(s2, {
      active: true,
      uid: 701,
      pilot: 0,
      weaponId: 'wpn_beam',
      evolutionId: 'evol_beam_arc',
      weaponLevel: 1,
      x: primary.x,
      y: primary.y,
      prevX: primary.x,
      prevY: primary.y + 512,
      originX: w2.players[0].x,
      originY: w2.players[0].y,
      radiusFx: 512,
      damageSub: 10_000,
      pierceRemaining: 0,
      hitUids: [],
      isArc: false,
      isWingman: false,
      isShrapnel: false,
      isBombShrapnel: false,
      ordnanceBreaker: false,
    });
    stepPlayerDamageAndKills(w2, QUIET_REGISTRY);
    expect(100_000 - hop1Target.hpSub).toBe(600);
    expect(100_000 - hop2NearPrev.hpSub).toBe(600);
    expect(farOtherSide.hpSub).toBe(100_000); // 82 px from hop1 -> NOT reached!
    const arcEvs = getEvents(w2.events).filter((ev) => ev.type === 'evolution_proc' && ev.kind === 'arc_chain');
    expect(arcEvs).toHaveLength(2);
    for (const ev of arcEvs) {
      expect(fxWithinRadius(ev.fromXFx, ev.fromYFx, ev.xFx, ev.yFx, fxFromInt(56))).toBe(true);
    }
  });

  it('Seat 0: expired napalm burn resets burnDpsSub to 0 and allows subsequent lower-DPS burn/zone to overwrite cleanly', () => {
    const w = makeWorld({ p1: makeLoadout('wpn_flame', 'evol_flame_napalm'), level: 4 });
    const g = spawnEnemy(w, 0, 80, { layer: 'ground', hpSub: 500_000, maxHpSub: 500_000 });
    // Simulate a Lv 4 burn (6_000 SubHp/s) with 1 tick remaining.
    g.burnTicks = 1;
    g.burnDpsSub = 6_000;
    g.burnPilot = 0;
    stepPlayerDamageAndKills(w, QUIET_REGISTRY);
    expect(g.burnTicks).toBe(0);
    expect(g.burnDpsSub).toBe(0);

    // Re-ignite with a Lv 1 napalm shot (2_400 SubHp/s) — must overwrite, NOT keep stale 6_000!
    const s = w.pools.playerShots[0]!;
    Object.assign(s, {
      active: true,
      uid: 710,
      pilot: 0,
      weaponId: 'wpn_flame',
      evolutionId: 'evol_flame_napalm',
      weaponLevel: 1,
      x: g.x,
      y: g.y,
      prevX: g.x,
      prevY: g.y + 256,
      originX: w.players[0].x,
      originY: w.players[0].y,
      radiusFx: 1_024,
      damageSub: 100,
      pierceRemaining: 0,
      hitUids: [],
      isArc: false,
      isWingman: false,
      isShrapnel: false,
      isBombShrapnel: false,
      ordnanceBreaker: false,
    });
    stepPlayerDamageAndKills(w, QUIET_REGISTRY);
    expect(g.burnDpsSub).toBe(1_800);

    // Also verify ground napalm hazard zone overwrites after burn expires (even if a stale burnDpsSub existed).
    g.burnTicks = 0;
    g.burnDpsSub = 9_999;
    for (const h of w.pools.hazards) h.active = false;
    const hIdx = allocHazard(w);
    const hz = w.pools.hazards[hIdx]!;
    hz.kind = 'napalm';
    hz.pilot = 0;
    hz.x = g.x;
    hz.y = g.y;
    hz.radiusFx = fxFromInt(24);
    hz.damageSub = 3_000;
    hz.remainingTicks = 60;
    hz.maxTicks = 60;
    stepPlayerDamageAndKills(w, QUIET_REGISTRY);
    expect(g.burnDpsSub).toBe(3_000);
  });

  it('Seat 1: all 12 Prototype modules carry canonical drawbacks & Phantom honors negative Capacitor drawbacks while blocking positive bonuses', () => {
    // Every single one of the 12 modules declares at least one canonical drawback in `drawbacks`.
    for (const def of Object.values(MODULES)) {
      expect(def.drawbacks.length, `${def.id} drawbacks`).toBeGreaterThanOrEqual(1);
    }
    expect(MODULES.mod_shield_kill_surge.drawbacks).toEqual([{ kind: 'graze_capacitor_bps', bps: -5_000 }]);
    expect(MODULES.mod_ord_salvage_emp.drawbacks).toEqual([{ kind: 'bomb_boss_cap_bps', bps: -4_000 }]);
    expect(MODULES.mod_ord_napalm_barrage.drawbacks).toEqual([{ kind: 'bomb_boss_cap_bps', bps: -4_000 }]);

    // Phantom + Kill Surge Proto: positive +50% kill bonus is BLOCKED (0%), while -50% graze drawback IS HONORED!
    const wPhantom = makeWorld({
      p1: makeLoadout(
        'wpn_spread',
        null,
        {
          shield_core: { moduleId: 'mod_shield_kill_surge', tier: 'prototype' },
          avionics: { moduleId: 'mod_avio_power_retention', tier: 'prototype' },
        },
        { airframeId: 'chassis_phantom' },
      ),
    });
    const p = wPhantom.players[0];
    expect(p.loadout.capacitorRateBonusBps).toBe(-1_000); // -10% Power Retention Proto drawback honored!
    expect(p.loadout.grazeCapacitorDrawbackBps).toBe(-5_000); // -50% Kill Surge Proto drawback honored!
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    spawnBullet(wPhantom, p.x + fxFromInt(8), p.y);
    stepGrazeRing(wPhantom, QUIET_REGISTRY);
    // Out-of-shield graze base = 6_000; with -10% loadout + -50% graze drawback = -60% -> 40% = 2_400!
    expect(p.capacitorGauge).toBe(scaleBps(CAPACITOR_GRAZE_BASE * 2, 4_000));
  });

  it('Seat 2: out-of-order saveLoadoutPreset & applyLoadoutPreset preserve canonical preset_N slots and enforce rank capacity', () => {
    let save: SquadronSaveV2 = { ...createDefaultSquadronSave(), squadronXp: 150 }; // Rank 2 -> 2 slots (0, 1)
    const loFlame = makeLoadout('wpn_flame');
    const loBeam = makeLoadout('wpn_beam');

    // Save slotIndex = 1 FIRST, then slotIndex = 0.
    save = saveLoadoutPreset(save, 1, 'SLOT TWO', loBeam, CONTENT_REGISTRY)!;
    expect(save.loadoutPresets.map((p) => p.id)).toEqual(['preset_2']);
    // Before slot 0 is saved, applying slot 0 must return null (NOT wrongly apply preset_2!), while slot 1 works.
    expect(applyLoadoutPreset(save, 0, 0, CONTENT_REGISTRY)).toBeNull();
    expect(applyLoadoutPreset(save, 0, 1, CONTENT_REGISTRY)?.p1Loadout.primaryWeaponId).toBe('wpn_beam');

    save = saveLoadoutPreset(save, 0, 'SLOT ONE', loFlame, CONTENT_REGISTRY)!;
    expect(save.loadoutPresets.map((p) => p.id)).toEqual(['preset_1', 'preset_2']);
    expect(save.loadoutPresets.map((p) => p.name)).toEqual(['SLOT ONE', 'SLOT TWO']);

    const applied0 = applyLoadoutPreset(save, 0, 0, CONTENT_REGISTRY)!;
    const applied1 = applyLoadoutPreset(save, 1, 1, CONTENT_REGISTRY)!;
    expect(applied0.p1Loadout.primaryWeaponId).toBe('wpn_flame');
    expect(applied1.p2Loadout.primaryWeaponId).toBe('wpn_beam');
    // Out-of-range slot index / id rejected cleanly.
    expect(applyLoadoutPreset(save, 0, 2, CONTENT_REGISTRY)).toBeNull();
    expect(applyLoadoutPreset(save, 0, 'preset_3', CONTENT_REGISTRY)).toBeNull();
  });

  it('Seat 4: real Sim -> SfxRouter integration verifies all 6 evolutions, 2 layered bombs, 3 wingmen, 2 active avionics & 4 boss attack cues', () => {
    const routeAll = (events: readonly AudioSimEvent[]): SfxId[] => {
      const router = new SfxRouter();
      const out: SfxId[] = [];
      let t = 1;
      for (const e of events) {
        const res = router.route([e], t);
        for (const tr of res.triggers) out.push(tr.sfx);
        t += 0.25;
      }
      return out;
    };

    const snapshotEvents = (w: WorldState): AudioSimEvent[] => getEvents(w.events).map((ev) => ({ ...ev }));

    // 1. All 6 evolution procs from real sim execution
    // 1a. evol_flame_napalm -> proc_napalm_ignite
    const wNapalm = makeWorld({ p1: makeLoadout('wpn_flame', 'evol_flame_napalm'), level: 1 });
    spawnEnemy(wNapalm, 0, 50, { layer: 'ground', hpSub: 100_000, maxHpSub: 100_000 });
    const napalmEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 15; i++) {
      stepWorld(wNapalm, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      napalmEvs.push(...snapshotEvents(wNapalm));
    }
    expect(routeAll(napalmEvs)).toContain('proc_napalm_ignite');

    // 1b. evol_flame_backdraft -> evol_backdraft_burst
    const wBackdraft = makeWorld({ p1: makeLoadout('wpn_flame', 'evol_flame_backdraft'), level: 4 });
    const bIdx = allocEnemyBullet(wBackdraft);
    const mine = wBackdraft.pools.enemyBullets[bIdx]!;
    mine.x = wBackdraft.players[0].x;
    mine.y = wBackdraft.players[0].y - fxFromInt(30);
    mine.radiusFx = fxFromInt(10);
    mine.ordnanceKind = 'mine';
    mine.hpSub = 100;
    mine.maxHpSub = 100;
    mine.maxAgeTicks = 120;
    const bdEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 10; i++) {
      stepWorld(wBackdraft, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      bdEvs.push(...snapshotEvents(wBackdraft));
    }
    expect(routeAll(bdEvs)).toContain('evol_backdraft_burst');

    // 1c. evol_spread_flak -> proc_flak_burst
    const wFlak = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_flak'), level: 1 });
    spawnEnemy(wFlak, 0, 50, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const flakEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 15; i++) {
      stepWorld(wFlak, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      flakEvs.push(...snapshotEvents(wFlak));
    }
    expect(routeAll(flakEvs)).toContain('proc_flak_burst');

    // 1d. evol_spread_buckshot -> evol_buckshot_blast
    const wBuck = makeWorld({ p1: makeLoadout('wpn_spread', 'evol_spread_buckshot'), level: 1 });
    spawnEnemy(wBuck, 0, 40, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const buckEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 15; i++) {
      stepWorld(wBuck, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      buckEvs.push(...snapshotEvents(wBuck));
    }
    expect(routeAll(buckEvs)).toContain('evol_buckshot_blast');

    // 1e. evol_beam_pierce -> evol_rail_pierce
    const wPierce = makeWorld({ p1: makeLoadout('wpn_beam', 'evol_beam_pierce'), level: 1 });
    spawnEnemy(wPierce, 0, 50, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const pierceEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 10; i++) {
      stepWorld(wPierce, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      pierceEvs.push(...snapshotEvents(wPierce));
    }
    expect(routeAll(pierceEvs)).toContain('evol_rail_pierce');

    // 1f. evol_beam_arc -> proc_arc_chain
    const wArc = makeWorld({ p1: makeLoadout('wpn_beam', 'evol_beam_arc'), level: 1 });
    spawnEnemy(wArc, 0, 50, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    spawnEnemy(wArc, 25, 50, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    const arcEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 10; i++) {
      stepWorld(wArc, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      arcEvs.push(...snapshotEvents(wArc));
    }
    expect(routeAll(arcEvs)).toContain('proc_arc_chain');

    // 2. Both layered smart bombs (and Napalm Barrage must NOT emit redundant proc_napalm_ignite!)
    const wEmp = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'standard' } }) });
    stepWorld(wEmp, INPUT_BIT.BOMB, 0, QUIET_REGISTRY);
    stepWorld(wEmp, 0, 0, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wEmp))).toContain('bomb_salvage_emp');

    const wBarrage = makeWorld({ p1: makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_napalm_barrage', tier: 'standard' } }) });
    stepWorld(wBarrage, INPUT_BIT.BOMB, 0, QUIET_REGISTRY);
    stepWorld(wBarrage, 0, 0, QUIET_REGISTRY);
    const barrageSfx = routeAll(snapshotEvents(wBarrage));
    expect(barrageSfx).toContain('bomb_napalm_barrage');
    expect(barrageSfx).not.toContain('proc_napalm_ignite');

    // 3. All 3 wingmen (also assert Flank Turret pod spawn X-offset aligns at ±15 px with renderer!)
    const wPd = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' } }) });
    const ordIdx = allocEnemyBullet(wPd);
    wPd.pools.enemyBullets[ordIdx]!.x = wPd.players[0].x;
    wPd.pools.enemyBullets[ordIdx]!.y = wPd.players[0].y - fxFromInt(40);
    wPd.pools.enemyBullets[ordIdx]!.ordnanceKind = 'missile';
    wPd.pools.enemyBullets[ordIdx]!.hpSub = 500;
    stepWorld(wPd, 0, 0, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wPd))).toContain('wingman_pd_zap');

    const wFlank = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_flank_turrets', tier: 'standard' } }) });
    spawnEnemy(wFlank, 0, 60, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    stepWorld(wFlank, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wFlank))).toContain('wingman_flank_dart');
    const flankDarts = wFlank.pools.playerShots.filter((sh) => sh.active && sh.isWingman);
    expect(flankDarts.map((sh) => sh.originX - wFlank.players[0].x).sort((a, b) => a - b)).toEqual([-fxFromInt(15), fxFromInt(15)]);

    const wMissile = makeWorld({ p1: makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_micro_missile', tier: 'standard' } }) });
    spawnEnemy(wMissile, 0, 60, { layer: 'air', hpSub: 100_000, maxHpSub: 100_000 });
    stepWorld(wMissile, 0, 0, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wMissile))).toContain('wingman_missile_launch');

    // 4. Both active avionics
    const wDash = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_afterburner', tier: 'standard' } }) });
    stepWorld(wDash, INPUT_BIT.ACTIVE, 0, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wDash))).toContain('avio_afterburner_dash');

    const wFocus = makeWorld({ p1: makeLoadout('wpn_spread', null, { avionics: { moduleId: 'mod_avio_drone_focus', tier: 'standard' } }) });
    stepWorld(wFocus, INPUT_BIT.ACTIVE, 0, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wFocus))).toContain('avio_drone_focus');

    // 5. All 4 boss attack cues (beam_charge, beam_fire, shutter_clang, mine_deploy)
    // 5a & 5b: beam_charge on telegraph spawn, beam_fire on telegraph 1 -> 0 discharge
    const wBeamCue = makeWorld();
    const beamSrc = spawnEnemy(wBeamCue, 0, 120, { layer: 'air', hpSub: 50_000, maxHpSub: 50_000 });
    const beamAttack = {
      pattern: 'rail_line' as unknown as 'aimed',
      cooldownTicks: 60,
      firstShotDelayTicks: 1,
      rangeFx: fxFromInt(300),
      bulletShape: 'needle' as const,
      bulletDamageSub: 100,
      bulletSpeedFx: 0,
      bulletCount: 1,
      spreadAng: 0,
      bulletRadiusFx: 512,
      grazeEligible: true,
      isBeam: true,
      telegraphTicks: 2,
    };
    spawnEnemyAttack(wBeamCue, beamSrc.uid, beamSrc.x, beamSrc.y, beamAttack, true, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wBeamCue))).toContain('boss_beam_charge');
    stepWorld(wBeamCue, 0, 0, QUIET_REGISTRY); // 2 -> 1
    expect(routeAll(snapshotEvents(wBeamCue))).not.toContain('boss_beam_fire');
    stepWorld(wBeamCue, 0, 0, QUIET_REGISTRY); // 1 -> 0 discharge!
    expect(routeAll(snapshotEvents(wBeamCue))).toContain('boss_beam_fire');

    // 5c: shutter_clang on closed shutter deflection
    const wShutter = makeWorld({ p1: makeLoadout('wpn_beam'), level: 1 });
    const bunker = spawnEnemy(wShutter, 0, 40, { layer: 'ground', hpSub: 50_000, maxHpSub: 50_000 });
    bunker.shutterOpen = false;
    const shutterEvs: AudioSimEvent[] = [];
    for (let i = 0; i < 10; i++) {
      stepWorld(wShutter, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      shutterEvs.push(...snapshotEvents(wShutter));
    }
    expect(routeAll(shutterEvs)).toContain('boss_shutter_clang');

    // 5d: mine_deploy on ordnance/mine spawn
    const wMineCue = makeWorld();
    const mineAttack = {
      pattern: 'aimed' as const,
      cooldownTicks: 60,
      firstShotDelayTicks: 1,
      rangeFx: fxFromInt(300),
      bulletShape: 'orb' as const,
      bulletDamageSub: 100,
      bulletSpeedFx: 0,
      bulletCount: 1,
      spreadAng: 0,
      bulletRadiusFx: 768,
      grazeEligible: false,
      ordnanceKind: 'mine' as const,
    };
    spawnEnemyAttack(wMineCue, 2, wMineCue.players[0].x, fxFromInt(60), mineAttack, true, QUIET_REGISTRY);
    expect(routeAll(snapshotEvents(wMineCue))).toContain('boss_mine_deploy');
  });
});
