/**
 * Fire Sharker v0.6 — User-Locked Balance Mechanics Gate.
 *   1. Precision Dodge: `INPUT_BIT.FOCUS` halves movement speed and has ZERO weapon effect
 *      (bit-identical projectile angles, widths, offsets, damage, cooldowns and targeting across all 5 weapons).
 *   2. Flattened `wpn_spread`: `minEmitterDmg / maxEmitterDmg >= 0.90` at EVERY tier Lv 1-6, every pellet lands at 36 px.
 *   3. Tight Bomb Economy: `1/2` standard & `2/3` Ironclad caps, Mirror Ordnance Bay R1 `+1 max` / R2 `+1 start`,
 *      `25%` full-shield overflow, ZERO trickle into bomb fragments, exactly 3 Bomb Depots (S2/S4/S6),
 *      `240t` boss bomb-damage cooldown with the `3.5%` cap (anchor reset on every encounter, armored clink
 *      fallback for core-less phases, cooldown-guarded `duo_barrage_protocol` salvo).
 *   4. Volt-Seeker: `NO BOMBS · AUTO-SWARM` hard lock, bomb pickup -> Score + Salvage + Capacitor (solo & mixed 2P),
 *      on-screen `y >= 36 px` acquisition, `8t` launch coast.
 *   5. Redesigned 5 Hammers/Boons: Refraction Prism, Hunter-Killer Breach, Volley Overclock,
 *      Point-Blank Dragon Core (additive impact cap), firing-gated rank-scaling Swarm Overclock.
 */
import { describe, expect, it } from 'vitest';
import { AIRFRAMES } from '@content/airframes';
import { BOONS, HAMMER_FLAG, HAMMERS, SPONSORS, getBoonEffectiveValue } from '@content/boons';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { resolveFlightPath } from '@content/flightPaths';
import { MASTERY_TREES } from '@content/mastery';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SECTOR_1 } from '@content/sectors/sector1';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_3 } from '@content/sectors/sector3';
import { SECTOR_4 } from '@content/sectors/sector4';
import { SECTOR_5 } from '@content/sectors/sector5';
import { SECTOR_6 } from '@content/sectors/sector6';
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
  PILOT_SENTINEL_ID,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SEEKER_ACQUIRE_MARGIN_FX,
  SEEKER_MIN_ACQUIRE_Y_FX,
  TICK_NEVER,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { clearEvents, getEvents } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, freeSlot, type EnemyBulletSlot, type EnemySlot, type PlayerShotSlot } from '@sim/state/pools';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  serializeWorldState,
  type PlayerState,
  type WorldState,
} from '@sim/state/world';
import { isBossCoreUid, snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { creditCapacitor } from '@sim/systems/capacitor';
import { stepBombsAndDeathbombs } from '@sim/systems/combat';
import { NO_BAY_BOMB_CAPACITOR, NO_BAY_BOMB_SALVAGE, NO_BAY_BOMB_SCORE, spawnPickup } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { resolvePilotLoadoutV3, resolvePlayerLoadout } from '@sim/systems/progression';
import { spawnEnemyFromEvent, type AnySpawnEventDef } from '@sim/systems/timeline';
import { createCampaignWorld } from './bots/campaignBots';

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

  it('lastBombDamageTick resets to TICK_NEVER on spawnBoss AND on sector hand-off (resetBossState): two consecutive boss encounters inside 240t both accept their first bomb', () => {
    const w = makeWorld({ level: 1 });
    const p = w.players[0]!;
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
    expect(totalBossDamageSub(w), 'second encounter accepts its first bomb inside the stale 240t window').toBe(
      BOSSES.boss_s2_dreadnought.bombDamageCapSub,
    );
    expect(w.boss.lastBombDamageTick).toBe(w.tick);

    // spawnBoss alone also scrubs a stale anchor (no sector hand-off required).
    spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
    expect(w.boss.lastBombDamageTick).toBe(TICK_NEVER);

    // Pre-field v0.5 snapshots share schemaVersion 5 but lack `lastBombDamageTick`: the declared schema default
    // restores as TICK_NEVER (never `undefined`, which would turn every cooldown comparison into NaN).
    w.boss.lastBombDamageTick = 777;
    const snapshot = serializeWorldState(w) as Record<string, unknown>;
    expect(deserializeWorldState(snapshot).boss.lastBombDamageTick, 'a present anchor round-trips untouched').toBe(777);
    delete (snapshot.boss as Record<string, unknown>).lastBombDamageTick;
    expect(deserializeWorldState(snapshot).boss.lastBombDamageTick, 'absent anchor falls back to TICK_NEVER').toBe(TICK_NEVER);
  });

  it('duo_barrage_protocol: a bomb inside the boss bomb-damage cooldown still launches its salvo, but those missiles deal 0 boss damage even after arriving while still seeking & damaging non-boss adds', () => {
    const w = makeWorld({ level: 1 });
    const p = w.players[0]!;
    addBoon(p, 'duo_barrage_protocol', 1);
    p.bombs = 3;
    spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
    const liveSalvo = () =>
      w.pools.playerShots.filter((s) => s.active && s.isWingman && (s.hammerFlags & HAMMER_FLAG.SWARM_BOON_SHOT) !== 0);
    const settleSalvo = (): void => {
      p.iFrames = 10_000;
      for (let t = 0; t < 150 && liveSalvo().length > 0; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
      expect(liveSalvo(), 'salvo fully resolves inside its 90t fuel').toHaveLength(0);
    };

    // Bomb 1 (outside the cooldown): full 3.5% cap and a boss-capable triple salvo.
    detonateBomb(w);
    expect(totalBossDamageSub(w), 'bomb 1 deals the 3.5% cap').toBe(23_800);
    const anchorTick = w.boss.lastBombDamageTick;
    expect(anchorTick).toBe(w.tick);
    expect(liveSalvo(), 'bomb 1 launches the triple Barrage Protocol salvo').toHaveLength(3);
    expect(liveSalvo().every((s) => !s.isShrapnel), 'bomb 1 salvo stays boss-capable').toBe(true);
    settleSalvo();
    const bossDamageAfterBomb1 = totalBossDamageSub(w);
    expect(w.tick - anchorTick, 'still inside the 240t window').toBeLessThan(BOSS_BOMB_DAMAGE_COOLDOWN_TICKS);

    // Bomb 2 inside the window: the blast AND its salvo are boss-damage-free.
    detonateBomb(w);
    expect(totalBossDamageSub(w), 'cooldown bomb blast deals 0 boss damage').toBe(bossDamageAfterBomb1);
    expect(w.boss.lastBombDamageTick, 'cooldown anchor never refreshes on a 0-damage bomb').toBe(anchorTick);
    expect(liveSalvo(), 'cooldown bomb still launches the triple salvo').toHaveLength(3);
    expect(liveSalvo().every((s) => s.isShrapnel), 'cooldown-guarded salvo is non-boss shrapnel').toBe(true);
    expect(liveSalvo().every((s) => s.homingTargetUid < 0), 'no boss part is ever assigned as the salvo target').toBe(true);

    // A fresh add spawns after the blast, so ONLY the salvo missiles can damage it.
    const add = spawnDummy(w, 135, 150, { hpSub: 500_000, radiusPx: 10 });
    settleSalvo();
    expect(totalBossDamageSub(w), 'salvo missiles deal 0 boss damage after arriving').toBe(bossDamageAfterBomb1);
    expect(500_000 - add.hpSub, 'salvo still seeks & damages non-boss adds (3 x 900)').toBe(2_700);
  });

  it('cooldown clink fallback: S6 Otakebi Phases 0-1 have no live core slot, so a 0-damage bomb clinks exactly once (armored) on the first active boss part', () => {
    const w = makeWorld({ level: 1 });
    const p = w.players[0]!;
    p.bombs = 3;
    spawnBoss(w, 'boss_s6_otakebi', QUIET_REGISTRY);
    w.boss.entryRemainingTicks = 0;
    snapshotBossArmorAtTickStart(w);
    expect(w.boss.coreUids, 'S6 core stays dormant until Phase 3 (activeFromPhase: 2)').toHaveLength(0);
    const wings = bossParts(w);
    expect(wings).toHaveLength(4);
    expect(wings.every((e) => !isBossCoreUid(w.boss, e.uid))).toBe(true);

    detonateBomb(w);
    expect(totalBossDamageSub(w)).toBe(BOSSES.boss_s6_otakebi.bombDamageCapSub);
    expect(w.boss.lastBombDamageTick).toBe(w.tick);

    clearEvents(w.events);
    detonateBomb(w);
    expect(totalBossDamageSub(w), 'cooldown bomb deals 0 boss damage').toBe(BOSSES.boss_s6_otakebi.bombDamageCapSub);
    const clinks = getEvents(w.events).filter((ev) => ev.type === 'enemy_hit' && ev.armored);
    expect(clinks, 'exactly one armored clink for the core-less phase').toHaveLength(1);
    expect(clinks[0]!.value).toBe(wings[0]!.uid);
    expect(clinks[0]!.xFx).toBe(wings[0]!.x);
    expect(clinks[0]!.yFx).toBe(wings[0]!.y);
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

  it('mixed 2P co-op (P1 wpn_seeker 0/0 + P2 wpn_spread 1/2): the same tick converts a bomb pickup for P1 and adds a real bomb for P2, with zero cross-talk', () => {
    const w = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 42,
      mode: 'coop',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [
        resolvePilotLoadoutV3(v3Loadout('wpn_seeker'), EMPTY_MIRROR, CONTENT_REGISTRY),
        resolvePilotLoadoutV3(v3Loadout('wpn_spread'), EMPTY_MIRROR, CONTENT_REGISTRY),
      ],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { ...DEFAULT_RUN_RULES, maxWeaponLevel: 6 },
    });
    const p1 = w.players[0]!;
    const p2 = w.players[1]!;
    expect(w.mode).toBe('coop');
    expect([p1.loadout.primaryWeaponId, p2.loadout.primaryWeaponId]).toEqual(['wpn_seeker', 'wpn_spread']);
    expect([p1.bombs, p1.loadout.maxBombs], 'P1 Volt-Seeker hard lock').toEqual([0, 0]);
    expect([p2.bombs, p2.loadout.maxBombs], 'P2 standard bay').toEqual([1, 2]);
    p1.shieldCharges = 0;
    p1.capacitorGauge = 0;
    const score0 = w.economy.score;
    const salvage0 = w.economy.currentSectorSalvage;

    spawnPickup(w, 'bomb', p1.x, p1.y, 0);
    spawnPickup(w, 'bomb', p2.x, p2.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);

    expect(p1.bombs, 'no bay: P1 bombs stay 0').toBe(0);
    expect(w.economy.score - score0, 'P1 pickup converts to score').toBe(NO_BAY_BOMB_SCORE);
    expect(w.economy.currentSectorSalvage - salvage0, 'P1 pickup converts to Salvage').toBe(NO_BAY_BOMB_SALVAGE);
    expect(p1.capacitorGauge, 'P1 pickup converts to Capacitor (+ the tick trickle)').toBe(NO_BAY_BOMB_CAPACITOR + CAPACITOR_TRICKLE_PER_TICK);
    expect(p2.bombs, 'P2 gains a real bomb').toBe(2);
    expect(p2.capacitorGauge, 'P2 (full shield) earns nothing from P1 conversion').toBe(0);
    expect(p1.bombFragmentGauge).toBe(0);
    expect(p2.bombFragmentGauge).toBe(0);
  });

  it('on-screen acquisition: a target at y = 20 px is NOT acquired (y >= 36 px required), becomes eligible at exactly 36 px, and missiles coast for 8t before turning', () => {
    expect([SEEKER_MIN_ACQUIRE_Y_FX, SEEKER_ACQUIRE_MARGIN_FX]).toEqual([36 * 256, 8 * 256]);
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
    expect(HAMMERS.ham2_seeker_focus_overclock.singleTargetBps).toBe(11_600); // +16% cadence metadata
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

  it('ham2_flamer_dragon_focus stacks ADDITIVELY into the shared impactBonusBps cap (<= +45%) instead of multiplying raw damage, and stays bounded by the Hades boss-part bucket', () => {
    // Synthetic stack on one static core stream: Dragon Focus (+22%) + Buckshot (+15%) + Wildfire (+18%) = 5_500 bps
    // -> capped at +45% (1_087), never the legacy multiplicative 1.22 * 1.15 * 1.18 (1_242) on raw damage.
    const stackedCoreHit = (): number => {
      const w = makeWorld({ weaponId: 'wpn_flamer', level: 2 });
      const p = w.players[0]!;
      addHammer(p, 'wpn_flamer', 'ham2_flamer_dragon_focus');
      const prey = spawnDummy(w, divTrunc(p.x, 256) - 5, divTrunc(p.y, 256) - 60, { radiusPx: 6 });
      prey.burnTicks = 60;
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      let core: PlayerShotSlot | null = null;
      for (const s of w.pools.playerShots) {
        if (!s.active) continue;
        if (s.tendrilIdx !== 0 || core !== null) {
          s.active = false; // isolate the left static core stream
        } else {
          core = s;
        }
      }
      expect(core, 'left static core stream spawned').not.toBeNull();
      core!.hammerFlags |= HAMMER_FLAG.SPREAD_BUCKSHOT | HAMMER_FLAG.FLAME_WILDFIRE;
      for (let t = 0; t < 120 && w.pools.playerShots.some((s) => s.active); t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
      return 500_000 - prey.hpSub;
    };
    const stacked = stackedCoreHit();
    expect(stacked).toBe(scaleBps(750, 14_500)); // 1_087: (2_200 + 1_500 + 1_800) capped at 4_500 bps
    expect(stacked).toBeLessThan(1_242);
    expect(scaleBps(750, 12_200), 'a lone Dragon hit keeps its full +22%').toBe(915);

    // Boss hardpoint (S1 front-left turret parked 60 px above the left static core stream): the +22% Dragon hit
    // is still clamped by the per-60t Hades boss-part bucket (Lv 2 Flamer 2x750 @ cd 3 -> 30_000 SubHp/s x 1.92 = 57_600).
    const hardpointDamage = (preloadUsed: number | null): number => {
      const w = makeWorld({ weaponId: 'wpn_flamer', level: 2 });
      const p = w.players[0]!;
      addHammer(p, 'wpn_flamer', 'ham2_flamer_dragon_focus');
      p.iFrames = 10_000;
      spawnBoss(w, 'boss_s1_colossus', QUIET_REGISTRY);
      w.boss.entryRemainingTicks = 0;
      const bossX = p.x - 1_280 + 6_144; // front-left turret offset (+6_144, +3_584) lands on the left core lane
      const bossY = p.y - fxFromInt(60) - 3_584;
      const pin = (): void => {
        w.boss.x = bossX;
        w.boss.y = bossY;
        w.boss.elapsedTicks = 0;
        w.boss.motionState.dwellTicks = 999;
      };
      pin();
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const turret = bossParts(w)[0]!;
      expect(turret.bossPartId).toBe('boss_s1_colossus_turret_fl');
      expect(Math.abs(turret.x - (p.x - 1_280)), 'turret parked on the left core lane').toBeLessThanOrEqual(1_024);
      expect(Math.abs(turret.y - (p.y - fxFromInt(60))), 'turret parked ~60 px above the muzzle').toBeLessThanOrEqual(1_024);
      if (preloadUsed !== null) {
        p.beamGrazeCooldowns.push(
          { beamId: PILOT_SENTINEL_ID.HADES_BOSS_WINDOW_START, expiresTick: w.tick },
          { beamId: PILOT_SENTINEL_ID.HADES_BOSS_WINDOW_DMG, expiresTick: preloadUsed },
        );
      }
      for (let t = 0; t < 12; t++) {
        pin();
        for (const e of bossParts(w)) e.attackTimers.length = 0;
        stepWorld(w, t === 0 ? INPUT_BIT.FIRE : 0, 0, QUIET_REGISTRY);
        for (const b of w.pools.enemyBullets) b.active = false;
      }
      return turret.maxHpSub - turret.hpSub;
    };
    expect(hardpointDamage(null), 'fresh bucket: both static cores land their +22% Dragon hit').toBe(2 * 915);
    expect(hardpointDamage(57_600 - 500), 'bucket preloaded to 500 remaining: Dragon hits clamp to the bucket').toBe(500);
  });

  it('boon_swarm_focus_overclock (Swarm Overclock): accelerates pods ONLY while firing (firing === false keeps base cadence) and scales monotonically R1 -> R5 inside <= 15_000', () => {
    expect(BOONS.boon_swarm_focus_overclock.description).toContain('while firing');
    expect(BOONS.boon_swarm_focus_overclock.description).toContain('no extra key');
    expect(SPONSORS.swarm.tagline).toContain('Swarm Overclock');
    expect(SPONSORS.swarm.tagline).not.toContain('Focus Overclock');

    // Rank ladder 1.20x -> 1.30x (Common) plus additive Rare +0.10x / Heroic +0.20x, hard-capped <= 1.50x.
    const ladder = [12_000, 12_250, 12_500, 12_750, 13_000] as const;
    for (const [rarity, add] of [['common', 0], ['rare', 1_000], ['heroic', 2_000]] as const) {
      let prev = 0;
      for (let rank = 1; rank <= 5; rank++) {
        const v = getBoonEffectiveValue('boon_swarm_focus_overclock', rank, rarity);
        expect(v, `${rarity} R${rank}`).toBe(Math.min(15_000, ladder[rank - 1]! + add));
        expect(v, `${rarity} R${rank} strictly monotonic`).toBeGreaterThan(prev);
        expect(v).toBeLessThanOrEqual(15_000);
        prev = v;
      }
    }
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'common'), 'R1 Common 1.20x').toBe(12_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'rare'), 'R1 Rare 1.30x').toBe(13_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'heroic'), 'R1 Heroic 1.40x').toBe(14_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'heroic'), 'R5 Heroic 1.50x hard cap').toBe(15_000);

    // Live cadence over 600t with an on-screen target: Flank Turrets (18t base) + Micro-Missile Pod (72t base).
    const volleys = (input: number, overclock: boolean): readonly [number, number] => {
      const w = makeWorld({ weaponId: 'wpn_spread', level: 1 });
      const p = w.players[0]!;
      addBoon(p, 'boon_swarm_flank_turrets', 1, 'common');
      addBoon(p, 'boon_swarm_micro_missile', 1, 'common');
      if (overclock) addBoon(p, 'boon_swarm_focus_overclock', 1, 'common');
      spawnDummy(w, 135, 120, { hpSub: 5_000_000, radiusPx: 24 });
      let flank = 0;
      let missiles = 0;
      for (let t = 0; t < 600; t++) {
        stepWorld(w, input, 0, QUIET_REGISTRY);
        for (const ev of getEvents(w.events)) {
          if (ev.type !== 'wingman_fired') continue;
          if (ev.kind === 'flank_turrets') flank += 1;
          else if (ev.kind === 'micro_missile') missiles += 1;
        }
      }
      return [flank, missiles];
    };
    const idleBase = volleys(0, false);
    expect(idleBase, 'idle pods ride the base cadence (600t / 18t, 600t / 72t)').toEqual([34, 9]);
    expect(volleys(0, true), 'firing === false: the boon never accelerates idle pods').toEqual(idleBase);
    expect(volleys(INPUT_BIT.FIRE, false), 'firing alone never changes pod cadence').toEqual(idleBase);
    const overclocked = volleys(INPUT_BIT.FIRE, true);
    expect(overclocked, 'firing === true: 1.20x cadence (600t / 15t, 600t / 60t)').toEqual([40, 10]);
    expect(volleys(INPUT_BIT.FIRE | INPUT_BIT.FOCUS, true), 'FOCUS never changes the Swarm Overclock').toEqual(overclocked);
    expect(overclocked[0] / idleBase[0]).toBeLessThanOrEqual(1.5);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Final Release Council Remediation                                */
/* ------------------------------------------------------------------ */

const CORE_SECTORS: readonly SectorDef[] = [SECTOR_1, SECTOR_2, SECTOR_3, SECTOR_4, SECTOR_5, SECTOR_6];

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

describe('v0.6 Final Release Council Remediation — hangar radial fan, zero spline pop-in & formation drop shrink', () => {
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
    stepMotionAndEnemyAI(world, QUIET_REGISTRY);

    const orbs: EnemyBulletSlot[] = world.pools.enemyBullets.filter((b) => b.active);
    expect(orbs).toHaveLength(6);
    const base = orbs[0]!.angleAng;
    const offsets = orbs.map((b) => (b.angleAng - base + 1_024) & 1_023).sort((a, b) => a - b);
    expect(offsets, 'radial step = spreadAng / bulletCount = 170 Ang').toEqual([0, 170, 340, 510, 680, 850]);
    expect(new Set(orbs.map((b) => `${b.vx},${b.vy}`)).size, '6 distinct velocity vectors').toBe(6);
    // Motion runs the orbs one tick after the volley, so each one is exactly its own velocity away from the hangar centre.
    expect(orbs.every((b) => b.x - b.vx === e.x && b.y - b.vy === e.y), 'the whole fan leaves the hangar centre').toBe(true);
  });

  it('every path: spline member of all 6 Core sectors spawns with its whole hitbox strictly outside the playfield (zero pop-in)', () => {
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
        // Choreography rule: flocks stagger AWAY from their entry edge, never back onto the playfield.
        if (spline!.startXFx !== undefined && spline!.startXFx < 0 && ev.xStepBps > 0) violations.push(`${where}: left-edge xStepBps ${ev.xStepBps} > 0`);
        if (spline!.startXFx !== undefined && spline!.startXFx > PLAYFIELD_W_FX && ev.xStepBps < 0) violations.push(`${where}: right-edge xStepBps ${ev.xStepBps} < 0`);
        for (let i = 0; i < ev.count; i++) {
          membersChecked += 1;
          const before = new Set(activeEnemyIndices(world));
          spawnEnemyFromEvent(world, ev, i, CONTENT_REGISTRY);
          const fresh: number[] = activeEnemyIndices(world).filter((k) => !before.has(k));
          expect(fresh, `${where} member ${i} spawns`).toHaveLength(1);
          const slot = world.pools.enemies[fresh[0]!]!;
          const { x, y, radiusFx: r } = slot;
          if (!(x + r < 0 || x - r > PLAYFIELD_W_FX || y + r < 0 || y - r > PLAYFIELD_H_FX)) {
            violations.push(`${where} #${i}/${ev.count} hitbox [${x - r}, ${x + r}] x [${y - r}, ${y + r}] overlaps the playfield`);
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
