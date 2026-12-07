/**
 * Fire Sharker v0.6 — User-Locked Balance Mechanics Gate.
 *   1. Precision Dodge: `INPUT_BIT.FOCUS` halves movement speed and has ZERO weapon effect
 *      (bit-identical projectile angles, widths, offsets, damage, cooldowns and targeting across all 5 weapons).
 *   2. Flattened `wpn_spread`: `minEmitterDmg / maxEmitterDmg >= 0.90` at EVERY tier Lv 1-6, every pellet lands at 36 px.
 *   3. Tight Bomb Economy: `1/2` standard & `2/3` Ironclad caps, Mirror Ordnance Bay R1 `+1 max` / R2 `+1 start`,
 *      `25%` full-shield overflow, ZERO trickle into bomb fragments, exactly 3 Bomb Depots (S2/S4/S6),
 *      `240t` boss bomb-damage cooldown with the `3.5%` cap.
 *   4. Volt-Seeker: `NO BOMBS · AUTO-SWARM` hard lock, bomb pickup -> Score + Salvage + Capacitor,
 *      on-screen `y >= 36 px` acquisition, `8t` launch coast.
 *   5. Redesigned 5 Hammers/Boons: Refraction Prism, Hunter-Killer Breach, Volley Overclock,
 *      Point-Blank Dragon Core, Swarm Overclock.
 */
import { describe, expect, it } from 'vitest';
import { AIRFRAMES } from '@content/airframes';
import { BOONS, HAMMER_FLAG, HAMMERS, getBoonEffectiveValue } from '@content/boons';
import { BOSSES } from '@content/bosses';
import { MASTERY_TREES } from '@content/mastery';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { PilotLoadout, PilotLoadoutV3 } from '@content/saveTypes';
import {
  BGM_BOSS_SECTOR,
  DEFAULT_RUN_RULES,
  MASTERY_FLAG,
  type AirframeId,
  type BoonId,
  type ContentRegistry,
  type HammerId,
  type MirrorNodeId,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import {
  BASE_MAX_BOMBS,
  BASE_STARTING_BOMBS,
  BOMB_OVERFLOW_RATE_BPS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  CAPACITOR_TRICKLE_PER_TICK,
  TICK_NEVER,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, cloneWorldState, computeStateHash, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { creditCapacitor } from '@sim/systems/capacitor';
import { stepBombsAndDeathbombs } from '@sim/systems/combat';
import { NO_BAY_BOMB_CAPACITOR, NO_BAY_BOMB_SALVAGE, NO_BAY_BOMB_SCORE, spawnPickup } from '@sim/systems/economy';
import { resolvePilotLoadoutV3, resolvePlayerLoadout } from '@sim/systems/progression';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusSalvage: 100,
  clearXpReward: 50,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

const ALL_5_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
const ALL_4_AIRFRAMES: readonly AirframeId[] = ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'];

const EMPTY_MIRROR: Readonly<Record<MirrorNodeId, number>> = createDefaultMirrorRanks();

function v3Loadout(weaponId: WeaponId, airframeId: AirframeId = 'chassis_balanced'): PilotLoadoutV3 {
  return { airframeId, primaryWeaponId: weaponId, secondaryWeaponId: null };
}

function legacyLoadout(weaponId: WeaponId, airframeId: AirframeId = 'chassis_balanced'): PilotLoadout {
  return {
    airframeId,
    primaryWeaponId: weaponId,
    primaryEvolutionId: null,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
  };
}

/** Solo quiet-sector world from a V3 loadout (Mirror ranks honored; Hades rules). */
function makeWorld(opts: {
  readonly weaponId?: WeaponId;
  readonly airframeId?: AirframeId;
  readonly level?: WeaponLevel;
  readonly mirrorRanks?: Partial<Record<MirrorNodeId, number>>;
  readonly mirrorDisabled?: boolean;
  readonly seed?: number;
} = {}): WorldState {
  const weaponId = opts.weaponId ?? 'wpn_spread';
  const ranks: Readonly<Record<MirrorNodeId, number>> = { ...EMPTY_MIRROR, ...(opts.mirrorRanks ?? {}) };
  const resolved = resolvePilotLoadoutV3(v3Loadout(weaponId, opts.airframeId), ranks, CONTENT_REGISTRY, {
    mirrorDisabled: opts.mirrorDisabled === true,
  });
  return createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: opts.seed ?? 42,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: opts.level ?? 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules: { ...DEFAULT_RUN_RULES, maxWeaponLevel: 6, mirrorDisabled: opts.mirrorDisabled === true },
  });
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
  for (let i = 0; i < 16; i++) {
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
  for (const p of clone.players) p.prevInputMask &= ~INPUT_BIT.FOCUS;
  return computeStateHash(clone);
}

function addHammer(p: PlayerState, weaponId: WeaponId, hammerId: HammerId): void {
  p.hammers.push({ weaponId, hammerId });
}

function addBoon(p: PlayerState, boonId: BoonId, rank = 1, rarity: 'common' | 'rare' | 'heroic' = 'common'): void {
  p.boons.push({ boonId, rank, rarity });
}

/* ------------------------------------------------------------------ */
/* 1. Precision Dodge                                                  */
/* ------------------------------------------------------------------ */

describe('v0.6 Precision Dodge — INPUT_BIT.FOCUS halves speed with ZERO weapon effect', () => {
  it('holding FOCUS moves at exactly focusSpeedFx (50% of moveSpeedFx) on every airframe, +8% comfort with FOCUS_STEER_COMFORT, and 0 DPS', () => {
    for (const airframeId of ALL_4_AIRFRAMES) {
      const def = AIRFRAMES[airframeId];
      expect(def.focusSpeedFx, `${airframeId} focusSpeedFx`).toBe(divTrunc(def.moveSpeedFx, 2));
      const w = makeWorld({ airframeId, level: 6 });
      const p = w.players[0];
      expect(p.loadout.focusSpeedFx).toBe(p.loadout.moveSpeedFx >> 1);
      const x0 = p.x;
      stepWorld(w, INPUT_BIT.RIGHT, 0, QUIET_REGISTRY);
      expect(p.x - x0, `${airframeId} normal speed`).toBe(p.loadout.moveSpeedFx);
      const x1 = p.x;
      stepWorld(w, INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
      expect(p.x - x1, `${airframeId} Precision Dodge speed`).toBe(p.loadout.focusSpeedFx);
    }
    // Mastery comfort (`FOCUS_STEER_COMFORT` on the Shark Fire tree): +8% on the dodge speed only, never on normal speed.
    const tree = MASTERY_TREES.wpn_flame;
    const mastery = resolvePlayerLoadout(legacyLoadout('wpn_flame', 'chassis_balanced'), CONTENT_REGISTRY, {
      weaponMastery: {
        wpn_spread: { xp: 0, unlockedNodeIds: [] },
        wpn_flame: { xp: 1_500, unlockedNodeIds: tree.nodes.map((n) => n.id) },
        wpn_beam: { xp: 0, unlockedNodeIds: [] },
        wpn_seeker: { xp: 0, unlockedNodeIds: [] },
        wpn_flamer: { xp: 0, unlockedNodeIds: [] },
      },
    });
    expect((mastery.primaryMasteryFlags & MASTERY_FLAG.FOCUS_STEER_COMFORT) !== 0).toBe(true);
    const wm = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 7,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [mastery, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    const mp = wm.players[0]!;
    const mx0 = mp.x;
    stepWorld(wm, INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    expect(mp.x - mx0, 'FOCUS_STEER_COMFORT dodge speed').toBe(scaleBps(mp.loadout.focusSpeedFx, 10_800));
    const mx1 = mp.x;
    stepWorld(wm, INPUT_BIT.RIGHT, 0, QUIET_REGISTRY);
    expect(mx1 === mp.x || mp.x - mx1 === mp.loadout.moveSpeedFx, 'comfort never touches normal speed').toBe(true);
    expect(mp.x - mx1).toBe(mp.loadout.moveSpeedFx);
  });

  it('produces bit-identical projectile angles, widths, offsets, damage, cooldowns and targeting across ALL 5 weapons (Lv 1/3/6)', () => {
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
        cooldowns.push(w.players[0]!.fireCooldownTicks, w.players[0]!.flamerTick);
        for (const s of w.pools.playerShots) {
          if (!s.active) continue;
          shots.push(
            s.x, s.y, s.vx, s.vy, s.angleAng, s.radiusFx, s.damageSub, s.pierceRemaining, s.originX, s.originY,
            s.shotClass, s.tendrilIdx, s.homingTargetUid, s.retargetTimerTicks, s.turnRateAng, s.armorPenBps, s.hammerFlags,
            s.hardRangeCapFx, s.rangeFx, s.maxAgeTicks,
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

describe('v0.6 Flattened wpn_spread — min/max emitter damage >= 0.90 at every tier', () => {
  it('outer/center ratios are 0.929 / 0.912 / 0.907 / 0.907 / 0.903 / 0.903 (>= 0.90) with a full-screen fan <= 162 Ang', () => {
    const expectedRatio = [0.929, 0.912, 0.907, 0.907, 0.903, 0.903] as const;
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
    expect(tiers[0]!.emitters[1]!.spreadAng).toBe(44); // keeps `ham1_spread_ricochet` (>= 44) armed on the outer chevrons
  });

  it('every pellet of every tier lands on a 16 px target at point-blank 36 px: 200 / 322 / 492 / 670.8 / 942.75 / 1,236.75 HP/s', () => {
    const expectedSub = [200_000, 322_000, 492_000, 670_800, 942_750, 1_236_750] as const;
    for (let level = 1 as WeaponLevel; level <= 6; level = (level + 1) as WeaponLevel) {
      const w = makeWorld({ weaponId: 'wpn_spread', level });
      const p = w.players[0]!;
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

describe('v0.6 Tight Bomb Economy — 1/2, 2/3, Mirror Ordnance Bay, 25% overflow, zero trickle, 3 depots, 240t boss cooldown', () => {
  it('BASE caps are 1 starting / 2 max: every standard airframe resolves 1/2 and Ironclad 2/3 (legacy + V3), and the sortie starts with exactly startingBombs', () => {
    expect(BASE_STARTING_BOMBS).toBe(1);
    expect(BASE_MAX_BOMBS).toBe(2);
    for (const airframeId of ALL_4_AIRFRAMES) {
      const ironclad = airframeId === 'chassis_gunship';
      const legacy = resolvePlayerLoadout(legacyLoadout('wpn_spread', airframeId), CONTENT_REGISTRY);
      const v3 = resolvePilotLoadoutV3(v3Loadout('wpn_spread', airframeId), EMPTY_MIRROR, CONTENT_REGISTRY);
      for (const [label, resolved] of [['legacy', legacy], ['v3', v3]] as const) {
        expect(resolved.startingBombs, `${airframeId} ${label} starting`).toBe(ironclad ? 2 : 1);
        expect(resolved.maxBombs, `${airframeId} ${label} max`).toBe(ironclad ? 3 : 2);
      }
      const w = makeWorld({ airframeId });
      expect(w.players[0]!.bombs, `${airframeId} sortie bombs`).toBe(ironclad ? 2 : 1);
      expect(w.players[0]!.loadout.maxBombs).toBe(ironclad ? 3 : 2);
    }
  });

  it('Mirror Expanded Ordnance Bay: R1 +1 max (3/1 standard, 4/2 Ironclad), R2 +1 start (3/2 standard, 4/3 Ironclad); hard cap <= 3 / <= 4; purist & mirrorDisabled keep the base caps', () => {
    for (const airframeId of ALL_4_AIRFRAMES) {
      const ironclad = airframeId === 'chassis_gunship';
      const base = ironclad ? [2, 3] as const : [1, 2] as const;
      const r1 = resolvePilotLoadoutV3(v3Loadout('wpn_spread', airframeId), { ...EMPTY_MIRROR, mirror_ordnance_bay: 1 }, CONTENT_REGISTRY);
      expect([r1.startingBombs, r1.maxBombs], `${airframeId} R1`).toEqual([base[0], base[1] + 1]);
      const r2 = resolvePilotLoadoutV3(v3Loadout('wpn_spread', airframeId), { ...EMPTY_MIRROR, mirror_ordnance_bay: 2 }, CONTENT_REGISTRY);
      expect([r2.startingBombs, r2.maxBombs], `${airframeId} R2 (+1 start, +1 max)`).toEqual([base[0] + 1, base[1] + 1]);
      expect(r2.maxBombs).toBe(ironclad ? 4 : 3);
      expect(r2.maxBombs).toBeLessThanOrEqual(ironclad ? 4 : 3);
      const purist = resolvePilotLoadoutV3(v3Loadout('wpn_spread', airframeId), { ...EMPTY_MIRROR, mirror_ordnance_bay: 2 }, CONTENT_REGISTRY, {
        mirrorDisabled: true,
      });
      expect([purist.startingBombs, purist.maxBombs], `${airframeId} mirrorDisabled`).toEqual(base);
      const w = makeWorld({ airframeId, mirrorRanks: { mirror_ordnance_bay: 2 } });
      expect(w.players[0]!.bombs, `${airframeId} R2 sortie bombs`).toBe(base[0] + 1);
    }
  });

  it('full-shield overflow converts exactly 25% (BOMB_OVERFLOW_RATE_BPS = 2_500) and passive trickle NEVER feeds bombFragmentGauge', () => {
    expect(BOMB_OVERFLOW_RATE_BPS).toBe(2_500);
    const w = makeWorld({ level: 1 });
    const p = w.players[0]!;
    p.shieldCharges = p.loadout.maxShieldCharges; // full shield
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

  it('exactly 3 Bomb Depots across S1-S6 (Sectors 2, 4 and 6 only); every sector carries fuel depots, so S1, S3 and S5 never spawn a bomb bay', () => {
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
    expect(CONTENT_REGISTRY.sectorOrder).toHaveLength(6);
    expect(depotSectors).toEqual([1, 3, 5]); // 3 Bomb Depots per campaign: S2, S4, S6 only
    expect(fuelSectors).toEqual([0, 1, 2, 3, 4, 5]); // S1, S3 and S5 fuel depots replace their old bomb depots
  });

  it('240t boss bomb-damage cooldown: a second bomb inside the window erases bullets & grants i-frames for 0 boss damage; after 240t the 3.5% cap (23_800) applies again', () => {
    expect(BOSS_BOMB_DAMAGE_COOLDOWN_TICKS).toBe(240);
    expect(BOSSES.boss_s1_colossus.bombDamageCapSub).toBe(23_800);
    expect(scaleBps(680_000, 350)).toBe(23_800); // 3.5% (350 bps) of the 6,800 HP Colossus
    const w = makeWorld({ level: 1 });
    const p = w.players[0]!;
    spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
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
  });
});

/* ------------------------------------------------------------------ */
/* 4. Volt-Seeker                                                      */
/* ------------------------------------------------------------------ */

describe('v0.6 Volt-Seeker — NO BOMBS · AUTO-SWARM, on-screen acquisition & 8t launch coast', () => {
  it('hard-locks startingBombs === 0 && maxBombs === 0 (legacy + V3) on every airframe incl. Ironclad and with Mirror Ordnance Bay R2', () => {
    for (const airframeId of ALL_4_AIRFRAMES) {
      const legacy = resolvePlayerLoadout(legacyLoadout('wpn_seeker', airframeId), CONTENT_REGISTRY);
      expect([legacy.startingBombs, legacy.maxBombs], `${airframeId} legacy`).toEqual([0, 0]);
      const ranks = { ...EMPTY_MIRROR, mirror_ordnance_bay: 2 } as const;
      const v3 = resolvePilotLoadoutV3(v3Loadout('wpn_seeker', airframeId), ranks, CONTENT_REGISTRY);
      expect([v3.startingBombs, v3.maxBombs], `${airframeId} V3 + Ordnance Bay R2`).toEqual([0, 0]);
      const w = makeWorld({ weaponId: 'wpn_seeker', airframeId, mirrorRanks: { mirror_ordnance_bay: 2 } });
      expect(w.players[0]!.bombs).toBe(0);
      expect(w.players[0]!.loadout.maxBombs).toBe(0);
    }
  });

  it('a bomb pickup converts into +1_500 Score + 25 Salvage + 120_000 Capacitor instead of a bomb (never wasted); a pilot with a bay still gains the bomb', () => {
    expect([NO_BAY_BOMB_SCORE, NO_BAY_BOMB_SALVAGE, NO_BAY_BOMB_CAPACITOR]).toEqual([1_500, 25, 120_000]);
    const seeker = makeWorld({ weaponId: 'wpn_seeker', airframeId: 'chassis_gunship' });
    const p = seeker.players[0]!;
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    const score0 = seeker.economy.score;
    const salvage0 = seeker.economy.currentSectorSalvage;
    spawnPickup(seeker, 'bomb', p.x, p.y, 0);
    stepWorld(seeker, 0, 0, QUIET_REGISTRY);
    expect(p.bombs, 'no bay: bombs stay 0').toBe(0);
    expect(seeker.economy.score - score0).toBe(NO_BAY_BOMB_SCORE);
    expect(seeker.economy.currentSectorSalvage - salvage0).toBe(NO_BAY_BOMB_SALVAGE);
    expect(p.capacitorGauge).toBe(NO_BAY_BOMB_CAPACITOR + CAPACITOR_TRICKLE_PER_TICK); // +20% shield charge (+ the tick's trickle)

    // Control: an Ironclad pilot WITH a bay collects the same pickup as a real bomb.
    const gunner = makeWorld({ weaponId: 'wpn_spread', airframeId: 'chassis_gunship' });
    const g = gunner.players[0]!;
    g.bombs = 1;
    const gs0 = gunner.economy.score;
    spawnPickup(gunner, 'bomb', g.x, g.y, 0);
    stepWorld(gunner, 0, 0, QUIET_REGISTRY);
    expect(g.bombs).toBe(2);
    expect(gunner.economy.score - gs0).toBe(0);
  });

  it('full-shield overflow keeps bombFragmentGauge === 0 for the no-bay Volt-Seeker', () => {
    const w = makeWorld({ weaponId: 'wpn_seeker' });
    const p = w.players[0]!;
    p.shieldCharges = p.loadout.maxShieldCharges;
    p.capacitorGauge = 0;
    expect(creditCapacitor(w, p, 3_000, 'graze')).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.capacitorGauge).toBe(0);
    // The hard lock holds over a long live stretch with a full shield (trickle & pickups never mint fragments).
    for (let t = 0; t < 300; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.bombs).toBe(0);
  });

  it('on-screen acquisition: a target at y = 20 px is NOT acquired (y >= 36 px required), becomes eligible at exactly 36 px, and missiles coast for 8t before turning', () => {
    expect(36 * 256).toBe(9_216);
    const w = makeWorld({ weaponId: 'wpn_seeker', level: 1 });
    const p = w.players[0]!;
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
});

/* ------------------------------------------------------------------ */
/* 5. Redesigned 5 Hammers/Boons                                       */
/* ------------------------------------------------------------------ */

describe('v0.6 Redesigned 5 FOCUS-Coupled Hammers & Boons (IDs preserved, zero FOCUS toggle)', () => {
  it('ham1_beam_refraction: two slim fixed +/-7 deg (40 Ang) flanking prism beams, always active, identical under Precision Dodge', () => {
    expect(HAMMERS.ham1_beam_refraction.singleTargetBps).toBe(10_500);
    expect(HAMMERS.ham1_beam_refraction.description).toContain('always active');
    for (const focus of [false, true] as const) {
      const w = makeWorld({ weaponId: 'wpn_beam', level: 3 });
      addHammer(w.players[0]!, 'wpn_beam', 'ham1_beam_refraction');
      stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
      const prisms = w.pools.playerShots.filter((s) => s.active && s.shotClass === 3);
      expect(prisms, `FOCUS=${focus} prism count`).toHaveLength(2);
      expect(prisms.map((s) => (s.angleAng - 768 + 1_024) & 1_023).sort((a, b) => a - b)).toEqual([20, 1_004]); // +/-20 Ang = +/-7 deg
      for (const s of prisms) {
        expect(s.originX - w.players[0]!.x).toBe(0);
        expect(s.radiusFx).toBe(512); // slim
        expect(s.damageSub).toBe(scaleBps(scaleBps(2_000, 1_000), HAMMERS.ham1_beam_refraction.singleTargetBps)); // 10% of the Lv 3 volley
      }
    }
  });

  it('ham1_seeker_breach: Heavy Cruise Seekers (and every Lv 1-2 seeker) shred 25% armor and splash 18 px on non-boss impact; Lv 3+ micro-seekers stay clean', () => {
    expect(HAMMERS.ham1_seeker_breach.singleTargetBps).toBe(11_500);
    for (const level of [1, 2, 3, 6] as const) {
      const w = makeWorld({ weaponId: 'wpn_seeker', level });
      addHammer(w.players[0]!, 'wpn_seeker', 'ham1_seeker_breach');
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const shots = w.pools.playerShots.filter((s) => s.active);
      for (const s of shots) {
        const breach = s.shotClass === 3 || level <= 2;
        expect(s.armorPenBps, `Lv${level} shotClass ${s.shotClass} armor pen`).toBe(breach ? 2_500 : 0);
        expect((s.hammerFlags & HAMMER_FLAG.SEEKER_BREACH) !== 0, `Lv${level} SEEKER_BREACH flag`).toBe(true);
      }
    }
    // Live splash: a cruise seeker hitting one of two adjacent non-boss foes splashes the other within 18 px.
    const w = makeWorld({ weaponId: 'wpn_seeker', level: 3 });
    addHammer(w.players[0]!, 'wpn_seeker', 'ham1_seeker_breach');
    const p = w.players[0]!;
    const victim = spawnDummy(w, 130, 90, { radiusPx: 6 });
    const neighbour = spawnDummy(w, 146, 90, { radiusPx: 6 }); // 16 px away, inside the 18 px splash
    p.iFrames = 600;
    let sawBreach = false;
    for (let t = 0; t < 240 && !sawBreach; t++) {
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      sawBreach = getEvents(w.events).some((ev) => ev.type === 'aoe_pulse' && ev.kind === 'breach_blast');
    }
    expect(sawBreach, 'breach_blast splash fires on non-boss impact').toBe(true);
    expect(victim.hpSub).toBeLessThan(500_000);
    expect(neighbour.hpSub, 'neighbour inside 18 px takes splash').toBeLessThan(500_000);
  });

  it('ham2_seeker_focus_overclock (Volley Overclock): passive +16% fire cadence with no FOCUS hold, inside the <= 1.35x Hammer cap', () => {
    expect(HAMMERS.ham2_seeker_focus_overclock.singleTargetBps).toBe(12_000);
    const volleys = (focus: boolean, overclock: boolean): number => {
      const w = makeWorld({ weaponId: 'wpn_seeker', level: 1 });
      if (overclock) addHammer(w.players[0]!, 'wpn_seeker', 'ham2_seeker_focus_overclock');
      let count = 0;
      for (let t = 0; t < 720; t++) {
        stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
        if (getEvents(w.events).some((ev) => ev.type === 'player_shot_fired')) count += 1;
      }
      return count;
    };
    const base = volleys(false, false);
    expect(base).toBe(720 / 8); // 90 volleys at the flat cd = 8
    const overclocked = volleys(false, true);
    expect(volleys(true, true), 'FOCUS never changes the passive overclock').toBe(overclocked);
    const ratio = overclocked / base;
    expect(ratio, `overclock cadence ratio ${ratio.toFixed(3)}`).toBeGreaterThan(1.12);
    expect(ratio).toBeLessThan(1.2);
    expect(HAMMERS.ham2_seeker_focus_overclock.singleTargetBps).toBeLessThanOrEqual(13_500);
  });

  it('ham2_flamer_dragon_focus (Point-Blank Dragon Core): static center flames deal +22% within 120 px and +0% beyond, with or without FOCUS', () => {
    expect(HAMMERS.ham2_flamer_dragon_focus.singleTargetBps).toBe(12_200);
    const coreHit = (distancePx: number, focus: boolean): number => {
      const w = makeWorld({ weaponId: 'wpn_flamer', level: 2 });
      addHammer(w.players[0]!, 'wpn_flamer', 'ham2_flamer_dragon_focus');
      const p = w.players[0]!;
      const prey = spawnDummy(w, divTrunc(p.x, 256) - 5, divTrunc(p.y, 256) - distancePx, { radiusPx: 6 });
      stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
      for (const s of w.pools.playerShots) {
        if (s.active && s.tendrilIdx !== 0) s.active = false; // isolate the left static core stream
      }
      expect(w.pools.playerShots.find((s) => s.active)!.damageSub).toBe(750);
      for (let t = 0; t < 120 && w.pools.playerShots.some((s) => s.active); t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
      return 500_000 - prey.hpSub;
    };
    expect(coreHit(60, false)).toBe(scaleBps(750, 12_200)); // 915
    expect(coreHit(119, false)).toBe(scaleBps(750, 12_200));
    expect(coreHit(121, false)).toBe(750);
    expect(coreHit(200, false)).toBe(750);
    expect(coreHit(60, true)).toBe(scaleBps(750, 12_200));
    expect(coreHit(200, true)).toBe(750);
  });

  it('boon_swarm_focus_overclock (Swarm Overclock): passively boosts active Swarm pod cadence while firing (no FOCUS), Heroic R5 capped at 1.40x <= 1.50x, strictly under the 10% Swarm boss ceiling', () => {
    expect(BOONS.boon_swarm_focus_overclock.description).toContain('no extra key');
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'common')).toBe(12_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 3, 'rare')).toBe(13_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'heroic')).toBe(14_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'heroic')).toBeLessThanOrEqual(15_000);
    const flankVolleys = (focus: boolean, overclock: boolean): number => {
      const w = makeWorld({ weaponId: 'wpn_spread', level: 1 });
      const p = w.players[0]!;
      addBoon(p, 'boon_swarm_flank_turrets', 1, 'common');
      if (overclock) addBoon(p, 'boon_swarm_focus_overclock', 1, 'common');
      spawnDummy(w, 135, 120, { hpSub: 5_000_000, radiusPx: 24 });
      let count = 0;
      for (let t = 0; t < 600; t++) {
        stepWorld(w, focus ? INPUT_BIT.FIRE | INPUT_BIT.FOCUS : INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        count += getEvents(w.events).filter((ev) => ev.type === 'wingman_fired' && ev.kind === 'flank_turrets').length;
      }
      return count;
    };
    const base = flankVolleys(false, false);
    expect(base).toBe(34); // 600t / 18t base cadence
    const overclocked = flankVolleys(false, true);
    expect(overclocked, 'passive 1.20x cadence with no FOCUS hold').toBe(40); // 600t / 15t
    expect(flankVolleys(true, true), 'FOCUS never changes the passive Swarm Overclock').toBe(overclocked);
    expect(overclocked / base).toBeLessThanOrEqual(1.5);
  });
});
