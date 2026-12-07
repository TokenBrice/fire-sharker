/**
 * v0.1b-G1 Budget Gate — Vertical Power Budget Validator.
 *
 * Every DPS figure below is SIM-DELIVERED: a headless `stepWorld` fixture spawns a
 * stationary high-HP target directly ahead of P1 (point-blank 80 px / long-range 260 px),
 * fires for 600 ticks (10 s), drains in-flight projectiles and measures the SubHp
 * actually removed from the target.
 */
import { describe, expect, it } from 'vitest';
import { AIRFRAMES } from '@content/airframes';
import { BOONS, HAMMERS } from '@content/boons';
import { BOSSES } from '@content/bosses';
import { ENEMIES, ORDNANCE } from '@content/enemies';
import { MASTERY_TREES } from '@content/mastery';
import { BLUEPRINTS, MODULES } from '@content/modules';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { RETROFITS } from '@content/retrofits';
import { SECTOR_1 } from '@content/sectors/sector1';
import type { BankedRunRewards, PilotLoadout, SquadronSaveV2 } from '@content/saveTypes';
import {
  BGM_BOSS_SECTOR,
  DEFAULT_RUN_RULES,
  LOADOUT_FLAG,
  PAR_BUILD_BY_SECTOR,
  type AirframeId,
  type BlueprintId,
  type ContentRegistry,
  type EvolutionId,
  type HammerId,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type OrdnanceKind,
  type ResolvedPilotLoadout,
  type RetrofitId,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import {
  applyMilestoneUnlocks,
  moduleSlotCapacityForRank,
  practicePerksForRank,
  presetSlotsForRank,
  rankFromXp,
  rerollsForRank,
  sanitizeLoadout,
} from '@content/unlockRules';
import {
  BOMB_EMP_MAX_BULLETS,
  BPS_ONE,
  MAX_CAPACITOR_BONUS_BPS,
  MAX_PERM_DPS_BONUS_BPS,
  MAX_WEAPON_LEVEL,
  PROTO_REINFORCED_PENALTY_BPS,
  P_ICONS_FOR_NEXT_TIER,
  P_SUBSTEP_CAP_BPS,
  P_SUBSTEP_DMG_BONUS_BPS,
  SHARK_FIRE_MAX_EDGE_FX,
  TICK_HZ,
  substepBonusBps,
} from '@sim/constants';
import { divTrunc, fxFromInt, minInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import {
  applyDebriefPayout,
  computeLoadoutPowerBudget,
  craftEvolution,
  craftModuleTier,
  filterEligibleRetrofits,
  getPilotLoadoutTags,
  resolvePlayerLoadout,
  unlockAirframe,
  unlockBlueprintWithFragments,
} from '@sim/systems/progression';
import { EMPTY_REWARDS, createDefaultSquadronSave } from '@platform/storage';

/* ------------------------------------------------------------------ */
/* Fixture                                                             */
/* ------------------------------------------------------------------ */

const WINDOW_TICKS = 600; // 10 s @ 60 Hz
/** Point-blank distance (36 px) where every Spread/Flame/Beam emitter lands on a 16 px target. */
const PB_PX = 36;
/** Long-range distance (260 px): catches all Beam lanes and Spread center + inner pair. */
const LONG_PX = 260;
/** Shark Fire Lv 6 near-edge (216 px): inside the 260 px Lv 6 hard cap (65% close-sear falloff). */
const FLAME_NEAR_EDGE_PX = 216;
/** Strictly beyond Shark Fire's 260 px Lv 6 hard cap + 16 px target radius (292 - 16 = 276 > 260 px). */
const FLAME_BEYOND_CAP_PX = 292;
/** v0.5 per-tier Shark Fire hard range caps (px): grows 170 -> 190 -> 210 -> 228 -> 244 -> 260 px. */
const FLAME_TIER_CAPS_PX: readonly [number, number, number, number, number, number] = [170, 190, 210, 228, 244, 260];
/** 16 px target radius: catches all emitters at PB_PX (36 px), center + inner pair for Spread at LONG_PX (260 px). */
const TARGET_R_PX = 16;
const TARGET_HP_SUB = 2_000_000_000;
/** "Max Hangar Mastery": +15% (clamped by the resolver at MAX_PERM_DPS_BONUS_BPS). */
const MASTERY_MAX_BPS = 1_500;
const DRAIN_MAX_TICKS = 400;

const WEAPON_IDS: readonly WeaponId[] = ['wpn_beam', 'wpn_flame', 'wpn_spread'];
const ALL_5_WEAPON_IDS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
const LEVELS: readonly (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
const ALL_6_LEVELS: readonly WeaponLevel[] = [1, 2, 3, 4, 5, 6];

/** Sector 1 with every scripted spawn removed so only the fixture target exists. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusSalvage: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

function makeLoadout(
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  modules: Partial<Record<ModuleSlot, { moduleId: ModuleId; tier: ModuleTier }>> = {},
): PilotLoadout {
  return {
    airframeId: 'chassis_balanced',
    primaryWeaponId: weaponId,
    primaryEvolutionId: evolutionId,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null, ...modules },
  };
}

function makeSoloWorld(loadout: PilotLoadout, level: 1 | 2 | 3 | 4, masteryBps: number, wingman: boolean): WorldState {
  const resolved = resolvePlayerLoadout(loadout, CONTENT_REGISTRY, { masteryBps });
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: level,
    initialAutofire: [false, false],
    initialRerolls: [0, 0],
  });
  // Wingman bonus: the point-defense drone plus its in-run `rf_wingman_sync` retrofit.
  if (wingman) world.players[0].retrofits.push('rf_wingman_sync');
  return world;
}

/** Stationary (zero-velocity `straight` path), attack-less, high-HP target directly ahead of P1. */
function spawnStationaryTarget(world: WorldState, distancePx: number, radiusPx: number = TARGET_R_PX): EnemySlot {
  const p1 = world.players[0];
  const index = allocEnemy(world);
  const target = world.pools.enemies[index] as EnemySlot;
  target.enemyId = null;
  target.layer = 'ground';
  target.path = 'straight';
  target.x = p1.x;
  target.y = p1.y - fxFromInt(distancePx);
  target.spawnX = target.x;
  target.spawnY = target.y;
  target.hpSub = TARGET_HP_SUB;
  target.maxHpSub = TARGET_HP_SUB;
  target.radiusFx = fxFromInt(radiusPx);
  target.attackTimers.length = 0;
  return target;
}

interface DpsSample {
  /** SubHp removed from the target over the 10 s window plus the in-flight drain. */
  readonly removedSub: number;
  /** Burn (napalm) ticks actually applied to the target. */
  readonly burnTicksApplied: number;
}

function anyActiveShot(world: WorldState): boolean {
  for (const s of world.pools.playerShots) if (s.active) return true;
  return false;
}

/** One `stepWorld`; returns 1 when the step applied a burn tick to `target`. */
function stepCountingBurn(world: WorldState, target: EnemySlot, input: number): number {
  const burningBefore = target.burnTicks > 0;
  stepWorld(world, input, 0, QUIET_REGISTRY);
  // `stepHazardsAndBurn` runs after `stepShotsVsEnemies`, so ignition ticks burn immediately.
  return burningBefore || target.burnTicks > 0 ? 1 : 0;
}

function measureDps(opts: {
  readonly weaponId: WeaponId;
  readonly evolutionId: EvolutionId | null;
  readonly level: 1 | 2 | 3 | 4;
  readonly masteryBps: number;
  readonly wingman: boolean;
  readonly distancePx: number;
  readonly radiusPx?: number;
  readonly pProgress?: number;
  /** Extra in-run retrofits pushed onto P1 before the window. */
  readonly retrofits?: readonly RetrofitId[];
}): DpsSample {
  const world = makeSoloWorld(
    makeLoadout(opts.weaponId, opts.evolutionId, opts.wingman ? { wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' } } : {}),
    opts.level,
    opts.masteryBps,
    opts.wingman,
  );
  world.players[0].pProgress = opts.pProgress ?? 0;
  world.players[0].retrofits.push(...(opts.retrofits ?? []));
  const target = spawnStationaryTarget(world, opts.distancePx, opts.radiusPx ?? TARGET_R_PX);
  const hp0 = target.hpSub;
  let burnTicks = 0;
  for (let t = 0; t < WINDOW_TICKS; t++) burnTicks += stepCountingBurn(world, target, INPUT_BIT.FIRE);
  // Drain: volleys fired inside the window must still land; napalm burns out naturally.
  for (let t = 0; t < DRAIN_MAX_TICKS; t++) {
    if (!anyActiveShot(world) && target.burnTicks <= 0) break;
    burnTicks += stepCountingBurn(world, target, 0);
  }
  expect(target.hpSub).toBeGreaterThan(0);
  return { removedSub: hp0 - target.hpSub, burnTicksApplied: burnTicks };
}

const sampleCache = new Map<string, DpsSample>();
function baseSample(weaponId: WeaponId, level: 1 | 2 | 3 | 4, distancePx = PB_PX): DpsSample {
  const key = `base:${weaponId}:${level}:${distancePx}`;
  const hit = sampleCache.get(key);
  if (hit !== undefined) return hit;
  const value = measureDps({ weaponId, evolutionId: null, level, masteryBps: 0, wingman: false, distancePx });
  sampleCache.set(key, value);
  return value;
}
function maxedSample(weaponId: WeaponId, evolutionId: EvolutionId, level: 1 | 2 | 3 | 4): DpsSample {
  const key = `max:${weaponId}:${evolutionId}:${level}`;
  const hit = sampleCache.get(key);
  if (hit !== undefined) return hit;
  const value = measureDps({ weaponId, evolutionId, level, masteryBps: MASTERY_MAX_BPS, wingman: true, distancePx: PB_PX });
  sampleCache.set(key, value);
  return value;
}

/** SubHp/s delivered over the window. */
function subHpPerSecond(removedSub: number): number {
  return (removedSub * TICK_HZ) / WINDOW_TICKS;
}
/** HP/s (100 SubHp = 1 HP). */
function dps(removedSub: number): number {
  return subHpPerSecond(removedSub) / 100;
}

/** Analytic direct (emitter) damage over the window: Σ scaleBps(damage, dmgBps) × volleys. */
function analyticDirectSub(weaponId: WeaponId, level: WeaponLevel, dmgBps: number): number {
  const tier = CONTENT_REGISTRY.weapons[weaponId].tiers[level - 1]!;
  const volleys = divTrunc(WINDOW_TICKS, tier.cooldownTicks);
  let perVolley = 0;
  for (const emitter of tier.emitters) perVolley += scaleBps(emitter.damageSub, dmgBps) * emitter.count;
  return perVolley * volleys;
}

function evolutionsOf(weaponId: WeaponId): EvolutionId[] {
  return Object.values(CONTENT_REGISTRY.evolutions)
    .filter((e) => e.baseWeaponId === weaponId)
    .map((e) => e.id);
}

/** Expected maxed damage multiplier from content: mastery × the evolution's declared single-target factor. */
function maxedDmgBps(evolutionId: EvolutionId | null): number {
  const single = evolutionId === null ? BPS_ONE : CONTENT_REGISTRY.evolutions[evolutionId].singleTargetBps;
  return scaleBps(BPS_ONE + MASTERY_MAX_BPS, single);
}

function burnPerTickSub(level: 1 | 2 | 3 | 4): number {
  const behavior = CONTENT_REGISTRY.evolutions.evol_flame_napalm.behaviors[0];
  if (behavior === undefined || behavior.kind !== 'burn' || behavior.dpsSubByLevel === undefined) {
    throw new Error('evol_flame_napalm must declare a level-scaled burn behavior');
  }
  return divTrunc(behavior.dpsSubByLevel[level - 1]!, TICK_HZ);
}

/** Sim-delivered direct (emitter) damage of a sample: total minus napalm DoT. */
function directSub(sample: DpsSample, level: 1 | 2 | 3 | 4, evolutionId: EvolutionId | null): number {
  return sample.removedSub - (evolutionId === 'evol_flame_napalm' ? sample.burnTicksApplied * burnPerTickSub(level) : 0);
}

/* ------------------------------------------------------------------ */
/* Sim-delivered DPS at every tier                                     */
/* ------------------------------------------------------------------ */

describe('v0.1b-G1 Budget Gate — sim-delivered DPS at every tier', () => {
  it('Lv 4 wpn_beam delivers exactly 550.00 DPS (55_000 SubHp/s) at 36 px and 260 px (no falloff)', () => {
    for (const distancePx of [PB_PX, LONG_PX]) {
      const sample = measureDps({ weaponId: 'wpn_beam', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx });
      expect(sample.removedSub).toBe(550_000);
      expect(subHpPerSecond(sample.removedSub)).toBe(55_000);
      expect(dps(sample.removedSub)).toBe(550);
    }
  });

  it('Lv 4 wpn_flame delivers 636.00 close DPS, positive seared DPS near its 228 px cap, and 0 DPS beyond cap (Lv 6 cap = 260 px)', () => {
    expect(CONTENT_REGISTRY.weapons.wpn_flame.hardRangeCapFx).toBe(SHARK_FIRE_MAX_EDGE_FX);
    expect(SHARK_FIRE_MAX_EDGE_FX).toBe(260 * 256);
    const inRange = measureDps({ weaponId: 'wpn_flame', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx: PB_PX });
    expect(inRange.removedSub).toBe(636_000);
    expect(dps(inRange.removedSub)).toBe(636);
    const nearEdge = measureDps({ weaponId: 'wpn_flame', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx: FLAME_NEAR_EDGE_PX });
    expect(nearEdge.removedSub).toBeGreaterThan(100_000);
    expect(nearEdge.removedSub).toBeLessThan(inRange.removedSub);
    const beyond = measureDps({ weaponId: 'wpn_flame', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx: FLAME_BEYOND_CAP_PX });
    expect(beyond.removedSub).toBe(0);
    expect(dps(beyond.removedSub)).toBe(0);
  });

  it('wpn_beam: 176 / 280 / 400 / 550 DPS at Lv 1..4, identical at point-blank and long range', () => {
    const expected = [176_000, 280_000, 400_000, 550_000];
    for (const distancePx of [PB_PX, LONG_PX]) {
      for (const level of LEVELS) {
        const sample = baseSample('wpn_beam', level, distancePx);
        expect(sample.removedSub, `wpn_beam Lv${level} @${distancePx}px`).toBe(expected[level - 1]);
        expect(sample.removedSub).toBe(analyticDirectSub('wpn_beam', level, BPS_ONE));
      }
    }
  });

  it('wpn_flame: 200 / 320 / 456 / 636 close DPS at Lv 1..4 with tier-growing hard caps 170 -> 190 -> 210 -> 228 px', () => {
    const expected = [200_000, 320_000, 456_000, 636_000];
    for (const level of LEVELS) {
      const capPx = FLAME_TIER_CAPS_PX[level - 1]!;
      expect(CONTENT_REGISTRY.weapons.wpn_flame.tiers[level - 1]!.hardRangeCapFx).toBe(capPx * 256);
      const inRange = baseSample('wpn_flame', level);
      expect(inRange.removedSub, `wpn_flame Lv${level}`).toBe(expected[level - 1]);
      const nearEdge = baseSample('wpn_flame', level, capPx - 12);
      expect(nearEdge.removedSub, `wpn_flame Lv${level} @${capPx - 12}px`).toBeGreaterThan(0);
      const beyond = baseSample('wpn_flame', level, capPx + 32);
      expect(beyond.removedSub, `wpn_flame Lv${level} @${capPx + 32}px`).toBe(0);
    }
  });

  it('wpn_spread: exact point-blank 200 / 322 / 492 / 670.8 DPS and long-range falloff at Lv 1..4', () => {
    const expectedPb = [200_000, 322_000, 492_000, 670_800];
    for (const level of LEVELS) {
      const pb = baseSample('wpn_spread', level);
      expect(pb.removedSub, `wpn_spread Lv${level} PB`).toBe(expectedPb[level - 1]);
      expect(pb.removedSub).toBe(analyticDirectSub('wpn_spread', level, BPS_ONE));
      const long = baseSample('wpn_spread', level, LONG_PX);
      expect(long.removedSub, `wpn_spread Lv${level} long > 0`).toBeGreaterThan(0);
      expect(long.removedSub, `wpn_spread Lv${level} long < PB`).toBeLessThan(pb.removedSub);
    }
  });

  it('v0.5 proportional substep overdrive ([1, 2, 3, 4, 5], zero dead pips) leaves >= +15% jump from Lv 3++ to Lv 4', () => {
    expect(P_SUBSTEP_DMG_BONUS_BPS).toBe(400);
    expect(P_SUBSTEP_CAP_BPS).toBe(1_000);
    expect(P_ICONS_FOR_NEXT_TIER).toEqual([1, 2, 3, 4, 5]);
    // Proportional zero-dead-pip curve across all 5 advancing levels:
    expect(substepBonusBps(0, 1)).toBe(0);
    expect(substepBonusBps(1, 2)).toBe(500);
    expect([substepBonusBps(1, 3), substepBonusBps(2, 3)]).toEqual([333, 666]);
    expect([substepBonusBps(1, 4), substepBonusBps(2, 4), substepBonusBps(3, 4)]).toEqual([250, 500, 750]);
    expect([substepBonusBps(1, 5), substepBonusBps(2, 5), substepBonusBps(3, 5), substepBonusBps(4, 5)]).toEqual([
      200, 400, 600, 800,
    ]);
    for (const weaponId of WEAPON_IDS) {
      const lv3MaxPips = measureDps({
        weaponId,
        evolutionId: null,
        level: 3,
        masteryBps: 0,
        wingman: false,
        distancePx: PB_PX,
        pProgress: P_ICONS_FOR_NEXT_TIER[2] - 1,
      });
      const lv4 = baseSample(weaponId, 4, PB_PX);
      const jumpRatio = (lv4.removedSub - lv3MaxPips.removedSub) / lv3MaxPips.removedSub;
      expect(jumpRatio, `${weaponId} Lv3++ -> Lv4 jump`).toBeGreaterThanOrEqual(0.15);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Permanent single-target DPS budget — every weapon × evolution × tier */
/* ------------------------------------------------------------------ */

describe('v0.1b-G1 Budget Gate — permanent single-target DPS budget (max mastery + wingman)', () => {
  for (const weaponId of WEAPON_IDS) {
    for (const evolutionId of [null, ...evolutionsOf(weaponId)] as const) {
      for (const level of LEVELS) {
        const label = `${weaponId} + ${evolutionId ?? 'base'} Lv${level}`;
        const run = (): void => {
          const base = baseSample(weaponId, level);
          const maxed = evolutionId === null
            ? measureDps({ weaponId, evolutionId: null, level, masteryBps: MASTERY_MAX_BPS, wingman: true, distancePx: PB_PX })
            : maxedSample(weaponId, evolutionId, level);
          const direct = directSub(maxed, level, evolutionId);
          // Direct (emitter) damage equals the content formula exactly: mastery × singleTargetBps.
          expect(direct, `${label} direct`).toBe(analyticDirectSub(weaponId, level, maxedDmgBps(evolutionId)));
          // Total permanent unconditional single-target bonus <= +25% over the base weapon at this tier.
          const bonusBps = (direct * BPS_ONE) / base.removedSub - BPS_ONE;
          expect(bonusBps, `${label} bonus bps`).toBeLessThanOrEqual(MAX_PERM_DPS_BONUS_BPS);
          expect(MAX_PERM_DPS_BONUS_BPS).toBe(2_500);
          // Napalm's DoT stays inside the same budget on top of its direct damage.
          if (evolutionId === 'evol_flame_napalm') {
            const totalBonusBps = (maxed.removedSub * BPS_ONE) / base.removedSub - BPS_ONE;
            expect(totalBonusBps, `${label} direct+DoT bonus bps`).toBeLessThanOrEqual(MAX_PERM_DPS_BONUS_BPS);
          }
          // A maxed Lv 1 weapon never exceeds the BASE Lv 2 weapon of the same family.
          if (level === 1) {
            const baseLv2 = baseSample(weaponId, 2);
            expect(maxed.removedSub, `${label} vs base Lv2`).toBeLessThanOrEqual(baseLv2.removedSub);
          }
        };
        it(label, run);
      }
    }
  }

  it('the wingman drone adds exactly 0 single-target DPS (ordnance-only intercepts)', () => {
    const expected = analyticDirectSub('wpn_beam', 4, maxedDmgBps('evol_beam_pierce'));
    for (const wingman of [false, true]) {
      const sample = measureDps({ weaponId: 'wpn_beam', evolutionId: 'evol_beam_pierce', level: 4, masteryBps: MASTERY_MAX_BPS, wingman, distancePx: PB_PX });
      expect(sample.removedSub).toBe(expected);
    }
  });

  it('max mastery + Buckshot never exceeds the +25% permanent cap; a Retrofit weapon_bonus stacks AFTER the clamp', () => {
    const buckshot = CONTENT_REGISTRY.evolutions.evol_spread_buckshot;
    expect(buckshot.singleTargetBps).toBe(10_500); // +5%
    const permanentBps = minInt(scaleBps(BPS_ONE + MASTERY_MAX_BPS, buckshot.singleTargetBps), BPS_ONE + MAX_PERM_DPS_BONUS_BPS);
    expect(permanentBps).toBe(12_075); // 11_500 x 1.05 = +20.75%, inside the +25% ceiling
    expect(permanentBps - BPS_ONE).toBeLessThanOrEqual(MAX_PERM_DPS_BONUS_BPS);
    // The sim clamps the permanent multiplier first, then adds the in-run Retrofit (+15%) unclamped.
    const RETROFIT_BPS = 1_500;
    expect(RETROFITS.rf_spread_choke.effect).toEqual({ kind: 'weapon_bonus', weaponId: 'wpn_spread', bps: RETROFIT_BPS });
    for (const level of LEVELS) {
      const sample = measureDps({
        weaponId: 'wpn_spread',
        evolutionId: 'evol_spread_buckshot',
        level,
        masteryBps: MASTERY_MAX_BPS,
        wingman: false,
        distancePx: PB_PX,
        retrofits: ['rf_spread_choke'],
      });
      const base = baseSample('wpn_spread', level);
      expect(directSub(sample, level, 'evol_spread_buckshot')).toBe(analyticDirectSub('wpn_spread', level, permanentBps + RETROFIT_BPS));
      // Without the Retrofit the whole permanent bonus is <= +25% over the base weapon.
      const maxed = maxedSample('wpn_spread', 'evol_spread_buckshot', level);
      expect((directSub(maxed, level, 'evol_spread_buckshot') * BPS_ONE) / base.removedSub - BPS_ONE).toBeLessThanOrEqual(MAX_PERM_DPS_BONUS_BPS);
    }
  });

  it('resolvePlayerLoadout clamps Hangar mastery to the 15% mastery cap and reports the +25% budget', () => {
    const resolved = resolvePlayerLoadout(makeLoadout('wpn_spread', 'evol_spread_buckshot'), CONTENT_REGISTRY, { masteryBps: 99_999 });
    expect(resolved.weaponMasteryBps).toBe(MASTERY_MAX_BPS);
    expect(resolved.weaponMasteryBps).toBeLessThan(MAX_PERM_DPS_BONUS_BPS);
    expect(resolvePlayerLoadout(makeLoadout('wpn_spread', null), CONTENT_REGISTRY, { masteryBps: -5 }).weaponMasteryBps).toBe(0);
    const budget = computeLoadoutPowerBudget(resolved);
    expect(budget.dpsBonusBps).toBeLessThanOrEqual(budget.maxDpsBonusBps);
    expect(budget.maxDpsBonusBps).toBe(MAX_PERM_DPS_BONUS_BPS);
    expect(resolved.verticalDpsBonusBps).toBe(0);
  });

  it('a secondary weapon identical to the primary resolves to null (no duplicate hardpoint)', () => {
    const dup: PilotLoadout = {
      ...makeLoadout('wpn_spread', 'evol_spread_buckshot'),
      secondaryWeaponId: 'wpn_spread',
      secondaryEvolutionId: 'evol_spread_flak',
    };
    const resolved = resolvePlayerLoadout(dup, CONTENT_REGISTRY);
    expect(resolved.primaryWeaponId).toBe('wpn_spread');
    expect(resolved.primaryEvolutionId).toBe('evol_spread_buckshot');
    expect(resolved.secondaryWeaponId).toBeNull();
    expect(resolved.secondaryEvolutionId).toBeNull();
    const dupPilot = makeSoloWorld(dup, 1, 0, false).players[0];
    expect(dupPilot.loadout.secondaryWeaponId).toBeNull();
    expect(getPilotLoadoutTags(dupPilot, 'solo').has('has_secondary')).toBe(false);
    // A genuine secondary still resolves (and its evolution must bind to that weapon).
    const real: PilotLoadout = { ...dup, secondaryWeaponId: 'wpn_beam', secondaryEvolutionId: 'evol_beam_pierce' };
    const realResolved = resolvePlayerLoadout(real, CONTENT_REGISTRY);
    expect(realResolved.secondaryWeaponId).toBe('wpn_beam');
    expect(realResolved.secondaryEvolutionId).toBe('evol_beam_pierce');
    expect(getPilotLoadoutTags(makeSoloWorld(real, 1, 0, false).players[0], 'solo').has('has_secondary')).toBe(true);
  });

  it('a module equipped in a mismatched slot is ignored and resolves to null (no 4x Reinforced Cell stacking)', () => {
    const cell = { moduleId: 'mod_shield_reinforced_cell', tier: 'standard' } as const;
    const malformed: PilotLoadout = {
      ...makeLoadout('wpn_spread', null),
      modules: { shield_core: cell, wingman: cell, ordnance: cell, avionics: cell },
    };
    const resolved = resolvePlayerLoadout(malformed, CONTENT_REGISTRY);
    expect(resolved.shieldCore).toEqual(cell);
    expect(resolved.wingman).toBeNull();
    expect(resolved.ordnance).toBeNull();
    expect(resolved.avionics).toBeNull();
    expect((resolved.flags & LOADOUT_FLAG.POINT_DEFENSE) === 0).toBe(true);
    expect((resolved.flags & LOADOUT_FLAG.SALVAGE_EMP) === 0).toBe(true);
    expect(resolved.maxShieldCharges).toBe(AIRFRAMES.chassis_balanced.maxShieldCharges);
    expect(resolved.avionicsCooldownTicks).toBe(0);
    // Even a Prototype cell in the wrong slot contributes neither its drawback nor its flags.
    const protoCell = { moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' } as const;
    const stacked: PilotLoadout = {
      ...makeLoadout('wpn_spread', null),
      modules: { shield_core: protoCell, wingman: protoCell, ordnance: protoCell, avionics: protoCell },
    };
    const stackedResolved = resolvePlayerLoadout(stacked, CONTENT_REGISTRY);
    expect(stackedResolved.maxShieldCharges).toBe(AIRFRAMES.chassis_balanced.maxShieldCharges + 1);
    expect(stackedResolved.capacitorRateBonusBps).toBe(PROTO_REINFORCED_PENALTY_BPS);
    expect(stackedResolved.wingman).toBeNull();
    expect(stackedResolved.ordnance).toBeNull();
    expect(stackedResolved.avionics).toBeNull();
  });

  it('resolvePlayerLoadout wires the hard 50-bullet Salvage EMP cap across all 3 behavioral tiers', () => {
    expect(resolvePlayerLoadout(makeLoadout('wpn_spread', null), CONTENT_REGISTRY).empBulletCap).toBe(BOMB_EMP_MAX_BULLETS);
    const tiers: readonly (readonly [ModuleTier, number, number])[] = [
      ['standard', 1, 0],
      ['military', 1, 3],
      ['prototype', 2, 3],
    ];
    for (const [tier, salvagePerBullet, ordnanceSalvage] of tiers) {
      const resolved = resolvePlayerLoadout(makeLoadout('wpn_spread', null, { ordnance: { moduleId: 'mod_ord_salvage_emp', tier } }), CONTENT_REGISTRY);
      expect(resolved.empBulletCap, tier).toBe(50);
      expect(resolved.empSalvagePerBullet, tier).toBe(salvagePerBullet);
      expect(resolved.empOrdnanceSalvage, tier).toBe(ordnanceSalvage);
      expect((resolved.flags & LOADOUT_FLAG.SALVAGE_EMP) !== 0, tier).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Napalm ground DoT                                                   */
/* ------------------------------------------------------------------ */

describe('v0.1b-G1 Budget Gate — evol_flame_napalm ground DoT', () => {
  it('declares 1_800 / 2_400 / 3_600 / 4_800 / 6_000 / 7_200 SubHp/s for 3 s and the live sim delivers exactly that per tick', () => {
    const evo = CONTENT_REGISTRY.evolutions.evol_flame_napalm;
    expect(evo.singleTargetBps).toBe(9_000);
    const behavior = evo.behaviors[0];
    if (behavior === undefined || behavior.kind !== 'burn' || behavior.dpsSubByLevel === undefined) throw new Error('napalm must burn');
    const byLevel = behavior.dpsSubByLevel;
    expect(byLevel).toEqual([1_800, 2_400, 3_600, 4_800, 6_000, 7_200]);
    expect(behavior.durationTicks).toBe(180);
    for (const level of LEVELS) {
      const world = makeSoloWorld(makeLoadout('wpn_flame', 'evol_flame_napalm'), level, 0, false);
      const target = spawnStationaryTarget(world, PB_PX);
      // Fire a single volley and step until the plume ignites the target.
      stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      while (target.burnTicks === 0) stepWorld(world, 0, 0, QUIET_REGISTRY);
      // The ignition tick already burned once inside `stepPlayerDamageAndKills`.
      expect(target.burnTicks, `Lv${level} burn on ignition`).toBe(behavior.durationTicks - 1);
      // Drain the piercing plumes past the target so only pure burn remains.
      while (anyActiveShot(world)) stepWorld(world, 0, 0, QUIET_REGISTRY);
      const remainingAfterDrain = target.burnTicks;
      expect(remainingAfterDrain, `Lv${level} burn remaining`).toBeGreaterThan(0);
      // Steady-state burn: exactly dpsSub / 60 per tick.
      const hpBefore = target.hpSub;
      stepWorld(world, 0, 0, QUIET_REGISTRY);
      const perTick = hpBefore - target.hpSub;
      expect(perTick * TICK_HZ, `Lv${level} DoT SubHp/s`).toBe(byLevel[level - 1]!);
      expect(target.burnTicks).toBe(remainingAfterDrain - 1);
      // The rest of the burn deals exactly one perTick per remaining tick.
      const hpBurnStart = target.hpSub;
      let burnOutTicks = 0;
      while (target.burnTicks > 0) {
        stepWorld(world, 0, 0, QUIET_REGISTRY);
        burnOutTicks += 1;
      }
      expect(burnOutTicks).toBe(remainingAfterDrain - 1);
      expect(hpBurnStart - target.hpSub).toBe(burnOutTicks * perTick);
    }
  });

  it('DoT accounting is exact: sim HP removed = analytic direct damage + applied burn ticks × per-tick DoT', () => {
    for (const level of LEVELS) {
      const sample = maxedSample('wpn_flame', 'evol_flame_napalm', level);
      const dotSub = sample.removedSub - analyticDirectSub('wpn_flame', level, maxedDmgBps('evol_flame_napalm'));
      expect(dotSub).toBe(sample.burnTicksApplied * burnPerTickSub(level));
      expect(sample.burnTicksApplied).toBeGreaterThan(WINDOW_TICKS);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Destructible Ordnance: backdraft vs base flame, wingman point defense */
/* ------------------------------------------------------------------ */

const ORDNANCE_KINDS: readonly Exclude<OrdnanceKind, 'none'>[] = ['missile', 'mine', 'heavy_rocket'];

function spawnStationaryOrdnance(world: WorldState, kind: Exclude<OrdnanceKind, 'none'>, dxPx: number, dyPx: number): number {
  const p1 = world.players[0];
  const index = allocEnemyBullet(world);
  const def = ORDNANCE[kind];
  const b = world.pools.enemyBullets[index]!;
  b.x = p1.x + fxFromInt(dxPx);
  b.y = p1.y - fxFromInt(dyPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = def.hitboxRadiusFx;
  b.ordnanceKind = kind;
  b.hpSub = def.hpSub;
  b.maxHpSub = def.hpSub;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = false;
  return index;
}

function spawnStationaryBullet(world: WorldState, dxPx: number, dyPx: number): number {
  const p1 = world.players[0];
  const index = allocEnemyBullet(world);
  const b = world.pools.enemyBullets[index]!;
  b.x = p1.x + fxFromInt(dxPx);
  b.y = p1.y - fxFromInt(dyPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 448;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = false;
  return index;
}

describe('v0.1b-G1 Budget Gate — Destructible Ordnance intercepts', () => {
  it('evol_flame_backdraft destroys missile, mine and heavy_rocket in live sim', () => {
    expect(CONTENT_REGISTRY.evolutions.evol_flame_backdraft.behaviors).toEqual([{ kind: 'ordnance_breaker' }]);
    for (const kind of ORDNANCE_KINDS) {
      const world = makeSoloWorld(makeLoadout('wpn_flame', 'evol_flame_backdraft'), 4, 0, false);
      const index = spawnStationaryOrdnance(world, kind, 0, 60);
      const bullet = world.pools.enemyBullets[index]!;
      let destroyed = false;
      let destroyEvent = false;
      for (let t = 0; t < 120 && !destroyed; t++) {
        stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        for (const e of getEvents(world.events).slice(0, world.events.count)) {
          if (e.type === 'enemy_destroyed') destroyEvent = true;
        }
        destroyed = !bullet.active;
      }
      expect(destroyed, `${kind} destroyed`).toBe(true);
      expect(destroyEvent, `${kind} intercept event`).toBe(true);
      expect(world.pools.enemyBullets[index]!.active).toBe(false);
    }
  });

  it('base wpn_flame passes through Destructible Ordnance without damaging it', () => {
    for (const kind of ORDNANCE_KINDS) {
      const world = makeSoloWorld(makeLoadout('wpn_flame', null), 4, 0, false);
      const index = spawnStationaryOrdnance(world, kind, 0, 60);
      const bullet = world.pools.enemyBullets[index]!;
      for (let t = 0; t < 120; t++) stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      expect(bullet.active, `${kind} still airborne`).toBe(true);
      expect(bullet.hpSub, `${kind} untouched`).toBe(ORDNANCE[kind].hpSub);
    }
  });

  it('mod_wing_point_defense intercepts Destructible Ordnance ONLY (0 standard bullets erased)', () => {
    const world = makeSoloWorld(makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' } }), 1, 0, true);
    const p1 = world.players[0];
    expect((p1.loadout.flags & LOADOUT_FLAG.POINT_DEFENSE) !== 0).toBe(true);
    const ordnance = [-12, 0, 12].map((dx, i) => spawnStationaryOrdnance(world, ORDNANCE_KINDS[i]!, dx, 40));
    const standards = [-30, -15, 15, 30, 0].map((dx) => spawnStationaryBullet(world, dx, 30));
    for (let t = 0; t < 240; t++) stepWorld(world, 0, 0, QUIET_REGISTRY); // the weapon never fires
    for (const [i, index] of ordnance.entries()) {
      expect(world.pools.enemyBullets[index]!.active, `${ORDNANCE_KINDS[i]} intercepted`).toBe(false);
    }
    for (const index of standards) {
      const b = world.pools.enemyBullets[index]!;
      expect(b.active, 'standard bullet erased').toBe(true);
      expect(b.hpSub).toBe(0);
    }
    expect(p1.stats.kills).toBe(0);
  });

  it('without the wingman module the drone never launches', () => {
    const world = makeSoloWorld(makeLoadout('wpn_spread', null), 1, 0, false);
    const index = spawnStationaryOrdnance(world, 'missile', 0, 40);
    for (let t = 0; t < 240; t++) stepWorld(world, 0, 0, QUIET_REGISTRY);
    expect(world.pools.enemyBullets[index]!.active).toBe(true);
  });

  it('a point-defense dart passes over an intervening enemy hull to reach Destructible Ordnance (0 hull damage, never consumed)', () => {
    const world = makeSoloWorld(makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' } }), 1, 0, false);
    const p1 = world.players[0];
    // The hull sits squarely between P1 and the ordnance (dart path: 12 px/tick straight up).
    const hull = spawnStationaryTarget(world, 20);
    const index = spawnStationaryOrdnance(world, 'missile', 0, 40);
    const bullet = world.pools.enemyBullets[index]!;
    expect(ORDNANCE.missile.hpSub).toBeLessThanOrEqual(3_000); // one 3_000 SubHp dart suffices
    let hits = 0;
    let destroyed = 0;
    for (let t = 0; t < 240 && bullet.active; t++) {
      stepWorld(world, 0, 0, QUIET_REGISTRY);
      for (const e of tickEventList(world)) {
        if (e.type === 'enemy_hit') hits += 1;
        if (e.type === 'enemy_destroyed') destroyed += 1;
      }
    }
    expect(bullet.active, 'ordnance intercepted').toBe(false);
    expect(hull.hpSub, 'intervening hull untouched').toBe(TARGET_HP_SUB);
    expect(hits, 'no hull hit events').toBe(0);
    expect(p1.stats.kills).toBe(0);
    expect(world.pools.playerShots.filter((s) => s.active && s.isWingman)).toHaveLength(0); // darts spent on ordnance only
    expect(destroyed).toBe(1); // the intercepted ordnance, nothing else
  });

  it('the wingman drone keeps intercepting during a weapon swap ramp while the weapon itself stays locked', () => {
    const world = makeSoloWorld(makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' } }), 1, 0, false);
    const p1 = world.players[0];
    p1.swapRampTicksRemaining = p1.loadout.swapRampTicks;
    const index = spawnStationaryOrdnance(world, 'mine', 0, 40);
    const bullet = world.pools.enemyBullets[index]!;
    stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    // Tick 1 of the ramp: the weapon is locked but the dart already launched.
    expect(eventTypes(world)).not.toContain('player_shot_fired');
    expect(p1.swapRampTicksRemaining).toBe(p1.loadout.swapRampTicks - 1);
    expect(world.pools.playerShots.filter((s) => s.active && s.isWingman)).toHaveLength(1);
    for (let t = 0; t < 240 && bullet.active; t++) stepWorld(world, 0, 0, QUIET_REGISTRY);
    expect(bullet.active, 'ordnance intercepted mid-swap').toBe(false);
  });

  it('tier stats: Military / Prototype cooldowns (30 / 20 vs 45) and the Prototype 100 px reach', () => {
    expect(MODULES.mod_wing_point_defense.tiers.map((t) => t.behavior)).toEqual([
      { kind: 'point_defense', cooldownTicks: 45, rangeFx: 20_480 },
      { kind: 'point_defense', cooldownTicks: 30, rangeFx: 20_480 },
      { kind: 'point_defense', cooldownTicks: 20, rangeFx: 25_600 },
    ]);
    for (const [tier, cooldown] of [['standard', 45], ['military', 30], ['prototype', 20]] as const) {
      const world = makeSoloWorld(makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_point_defense', tier } }), 1, 0, false);
      const p1 = world.players[0];
      spawnStationaryOrdnance(world, 'missile', 0, 40);
      stepWorld(world, 0, 0, QUIET_REGISTRY);
      expect(p1.droneCooldownTicks, `${tier} cooldown`).toBe(cooldown);
    }
    // A 90 px ordnance is inside the Prototype 100 px reach but outside the 80 px Standard reach.
    const stillAirborneAfter = (tier: 'standard' | 'prototype'): boolean => {
      const world = makeSoloWorld(makeLoadout('wpn_spread', null, { wingman: { moduleId: 'mod_wing_point_defense', tier } }), 1, 0, false);
      const index = spawnStationaryOrdnance(world, 'missile', 0, 90);
      for (let t = 0; t < 240; t++) stepWorld(world, 0, 0, QUIET_REGISTRY);
      return world.pools.enemyBullets[index]!.active;
    };
    expect(stillAirborneAfter('standard')).toBe(true);
    expect(stillAirborneAfter('prototype')).toBe(false);
  });
});

function tickEventList(world: WorldState): ReturnType<typeof getEvents> {
  return getEvents(world.events).slice(0, world.events.count);
}

function eventTypes(world: WorldState): string[] {
  return tickEventList(world).map((e) => e.type);
}

/* ------------------------------------------------------------------ */
/* Survival & capacitor budget audit                                   */
/* ------------------------------------------------------------------ */

const AIRFRAME_IDS: readonly AirframeId[] = ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'];
const MODULE_IDS: readonly ModuleId[] = Object.keys(MODULES) as ModuleId[];
const TIERS: readonly ModuleTier[] = ['standard', 'military', 'prototype'];

function auditResolved(resolved: ResolvedPilotLoadout, label: string): void {
  const airframe = AIRFRAMES[resolved.airframeId];
  // Capacitor rate bonus <= +50%.
  expect(resolved.capacitorRateBonusBps, `${label} capacitor`).toBeLessThanOrEqual(MAX_CAPACITOR_BONUS_BPS);
  expect(MAX_CAPACITOR_BONUS_BPS).toBe(5_000);
  // Shield charges: strict v1.0 ceiling <= 2; reaching 2 requires Prototype Reinforced Cell (-4_000 bps drawback).
  expect(resolved.maxShieldCharges, `${label} charges`).toBeLessThanOrEqual(2);
  if (resolved.maxShieldCharges > 1) {
    expect(resolved.maxShieldCharges, `${label} charges`).toBe(2);
    expect(resolved.shieldCore, `${label} reinforced proto`).toEqual({ moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' });
    expect(resolved.capacitorRateBonusBps, `${label} drawback`).toBeLessThanOrEqual(airframe.capacitorRateBonusBps + PROTO_REINFORCED_PENALTY_BPS);
    expect(PROTO_REINFORCED_PENALTY_BPS).toBe(-4_000);
  }
  // Phantom lock: exactly one charge and no positive capacitor bonus (negative Prototype drawbacks still apply).
  if (resolved.airframeId === 'chassis_phantom') {
    expect(resolved.maxShieldCharges, `${label} phantom charges`).toBe(1);
    expect(resolved.capacitorRateBonusBps, `${label} phantom capacitor`).toBeLessThanOrEqual(0);
    expect((resolved.flags & LOADOUT_FLAG.PHANTOM_LOCK) !== 0).toBe(true);
  }
  // Permanent DPS bonus (mastery clamped) and capacitor budget reported by the resolver.
  const budget = computeLoadoutPowerBudget(resolved);
  expect(budget.dpsBonusBps, `${label} dps budget`).toBeLessThanOrEqual(MAX_PERM_DPS_BONUS_BPS);
  expect(budget.capacitorBonusBps, `${label} capacitor budget`).toBeLessThanOrEqual(MAX_CAPACITOR_BONUS_BPS);
  expect(resolved.weaponMasteryBps).toBeLessThanOrEqual(MAX_PERM_DPS_BONUS_BPS);
}

describe('v0.1b-G1 Budget Gate — survival & capacitor budget audit', () => {
  it('every Airframe × Module × Tier resolves within the capacitor (+50%) and shield-charge (<= 2) budgets', () => {
    for (const airframeId of AIRFRAME_IDS) {
      for (const moduleId of MODULE_IDS) {
        const slot = MODULES[moduleId].slot;
        for (const tier of TIERS) {
          const resolved = resolvePlayerLoadout(
            { ...makeLoadout('wpn_spread', null, { [slot]: { moduleId, tier } }), airframeId },
            CONTENT_REGISTRY,
            { masteryBps: 99_999 },
          );
          auditResolved(resolved, `${airframeId} + ${moduleId} ${tier}`);
        }
      }
    }
  });

  it('every Airframe with all four module slots filled (per tier) stays within budget', () => {
    for (const airframeId of AIRFRAME_IDS) {
      for (const tier of TIERS) {
        const modules: Partial<Record<ModuleSlot, { moduleId: ModuleId; tier: ModuleTier }>> = {};
        for (const moduleId of MODULE_IDS) modules[MODULES[moduleId].slot] = { moduleId, tier };
        const resolved = resolvePlayerLoadout({ ...makeLoadout('wpn_spread', null, modules), airframeId }, CONTENT_REGISTRY, {
          masteryBps: MASTERY_MAX_BPS,
        });
        auditResolved(resolved, `${airframeId} full ${tier}`);
      }
    }
  });

  it('Prototype Reinforced Cell: +1 charge paid for with exactly -4_000 bps capacitor recharge', () => {
    const cell = MODULES.mod_shield_reinforced_cell;
    expect(cell.tiers[2]!.tier).toBe('prototype');
    expect(cell.tiers[2]!.behavior).toEqual({
      kind: 'reinforced_cell',
      extraCharges: 1,
      shatterLockoutTicks: 180,
      clearsOrdnance: true,
      ramBoost: true,
    });
    expect(cell.drawbacks).toEqual([{ kind: 'capacitor_rate_bps', bps: -4_000 }]);
    for (const airframeId of AIRFRAME_IDS) {
      const airframe = AIRFRAMES[airframeId];
      const proto = resolvePlayerLoadout(
        { ...makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' } }), airframeId },
        CONTENT_REGISTRY,
      );
      const military = resolvePlayerLoadout(
        { ...makeLoadout('wpn_spread', null, { shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'military' } }), airframeId },
        CONTENT_REGISTRY,
      );
      expect(military.maxShieldCharges, `${airframeId} military charges`).toBe(airframe.maxShieldCharges);
      expect(military.capacitorRateBonusBps, `${airframeId} military capacitor`).toBe(airframe.capacitorRateBonusBps);
      if (airframeId === 'chassis_phantom') {
        expect(proto.maxShieldCharges).toBe(1);
        expect(proto.capacitorRateBonusBps).toBe(-4_000);
      } else {
        expect(proto.maxShieldCharges, `${airframeId} proto charges`).toBe(airframe.maxShieldCharges + 1);
        expect(proto.capacitorRateBonusBps, `${airframeId} proto capacitor`).toBe(airframe.capacitorRateBonusBps - 4_000);
        expect(proto.shieldCore).toEqual({ moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' });
      }
    }
  });

  it('chassis_phantom hard-locks maxShieldCharges === 1 and blocks positive capacitor bonuses while honoring Prototype drawbacks', () => {
    const resolved = resolvePlayerLoadout(
      {
        ...makeLoadout('wpn_beam', 'evol_beam_pierce', {
          shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' },
          wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' },
          ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'prototype' },
          avionics: { moduleId: 'mod_avio_power_retention', tier: 'prototype' },
        }),
        airframeId: 'chassis_phantom',
      },
      CONTENT_REGISTRY,
      { masteryBps: MASTERY_MAX_BPS },
    );
    expect(resolved.maxShieldCharges).toBe(1);
    expect(resolved.capacitorRateBonusBps).toBe(-5_000);
    expect((resolved.flags & LOADOUT_FLAG.PHANTOM_LOCK) !== 0).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Retrofit safety literals & eligibility                              */
/* ------------------------------------------------------------------ */

describe('v0.1b-G1 Budget Gate — retrofit safety & eligibility', () => {
  const RETROFIT_IDS = Object.keys(RETROFITS) as RetrofitId[];

  it('every retrofit carries all four safety literals as false (full 21-card v1.0 pool)', () => {
    expect(RETROFIT_IDS.length).toBe(21);
    for (const id of RETROFIT_IDS) {
      const def = RETROFITS[id];
      expect(def.grantsShieldCharge, id).toBe(false);
      expect(def.bypassesCapacitorFloor, id).toBe(false);
      expect(def.grantsExtraLife, id).toBe(false);
      expect(def.erasesStandardBullets, id).toBe(false);
      expect(def.maxStacks, id).toBe(1);
    }
  });

  function pilotWith(loadout: PilotLoadout, retrofits: RetrofitId[] = [], mode: 'solo' | 'coop' = 'solo'): PlayerState {
    const resolved = resolvePlayerLoadout(loadout, CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 3,
      mode,
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [resolved, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: [0, 0],
    });
    const p1 = world.players[0];
    p1.retrofits.push(...retrofits);
    return p1;
  }

  function hasModuleEquipped(p: PlayerState, modId: ModuleId): boolean {
    const lo = p.loadout;
    return (
      lo.shieldCore?.moduleId === modId ||
      lo.wingman?.moduleId === modId ||
      lo.ordnance?.moduleId === modId ||
      lo.avionics?.moduleId === modId
    );
  }

  function assertEligibility(p: PlayerState, mode: 'solo' | 'coop' = 'solo'): string[] {
    const eligible = filterEligibleRetrofits(p, mode, CONTENT_REGISTRY);
    const tags = getPilotLoadoutTags(p, mode);
    for (const id of RETROFIT_IDS) {
      const def = RETROFITS[id];
      const required = def.requires.every((tag) => tags.has(tag));
      const modOk = def.requiresModuleId === undefined || hasModuleEquipped(p, def.requiresModuleId);
      const owned = p.retrofits.includes(id);
      expect(eligible.includes(id), `${id} eligibility`).toBe(required && modOk && !owned);
    }
    return eligible;
  }

  it('filterEligibleRetrofits never leaks inapplicable retrofits (no secondary / no flame / no wingman)', () => {
    const bare = pilotWith(makeLoadout('wpn_spread', null));
    const eligible = assertEligibility(bare);
    expect(eligible).not.toContain('rf_swap_shockwave');
    expect(eligible).not.toContain('rf_swap_quickdraw');
    expect(eligible).not.toContain('rf_flame_cinder_burst');
    expect(eligible).not.toContain('rf_beam_harmonic');
    expect(eligible).not.toContain('rf_wingman_sync');
    expect(eligible).toContain('rf_spread_choke');
    expect(eligible).toContain('rf_armor_breaker');
  });

  it('flame + secondary + wingman unlock exactly their gated retrofits; owned picks are excluded', () => {
    const rich = pilotWith(
      makeLoadout('wpn_flame', 'evol_flame_backdraft', {
        wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' },
      }),
    );
    rich.loadout = { ...rich.loadout, secondaryWeaponId: 'wpn_beam' };
    const eligible = assertEligibility(rich);
    expect(eligible).toContain('rf_flame_cinder_burst');
    expect(eligible).toContain('rf_beam_harmonic');
    expect(eligible).toContain('rf_swap_shockwave');
    expect(eligible).toContain('rf_swap_quickdraw');
    expect(eligible).toContain('rf_wingman_sync');
    expect(eligible).not.toContain('rf_spread_choke');
    const owner = pilotWith(makeLoadout('wpn_spread', null), ['rf_armor_breaker', 'rf_spread_choke']);
    const afterPick = assertEligibility(owner);
    expect(afterPick).not.toContain('rf_armor_breaker');
    expect(afterPick).not.toContain('rf_spread_choke');
  });

  it('mode_coop tag is only present in co-op', () => {
    const loadout = makeLoadout('wpn_spread', null);
    expect(getPilotLoadoutTags(pilotWith(loadout), 'solo').has('mode_coop')).toBe(false);
    expect(getPilotLoadoutTags(pilotWith(loadout, [], 'coop'), 'coop').has('mode_coop')).toBe(true);
    assertEligibility(pilotWith(loadout, [], 'coop'), 'coop');
  });
});

/* ------------------------------------------------------------------ */
/* Fresh-save Run-1 craftability gate                                  */
/* ------------------------------------------------------------------ */

/** Solo Sector 1 fixed set-piece salvage at full kill (co-op-only waves excluded). */
function sector1FixedSetPieceSalvage(): number {
  let total = 0;
  for (const seg of SECTOR_1.segments) {
    if (seg.kind !== 'fixed_set_piece') continue;
    for (const ev of seg.events) {
      if (ev.coopOnly === true) continue;
      total += ev.count * ENEMIES[ev.enemyId].salvageValue;
    }
  }
  return total;
}

function craftBothAndAssert(paid: SquadronSaveV2, label: string): void {
  const afterEvolution = craftEvolution(paid, 'evol_flame_backdraft', CONTENT_REGISTRY);
  expect(afterEvolution, `${label} craft evolution`).not.toBeNull();
  const withEvolution = afterEvolution as SquadronSaveV2;
  expect(withEvolution.salvage).toBe(paid.salvage - 120);
  expect(withEvolution.unlockedEvolutions).toContain('evol_flame_backdraft');
  const afterModule = craftModuleTier(withEvolution, 'mod_shield_graze_siphon', 'standard', CONTENT_REGISTRY);
  expect(afterModule, `${label} craft module`).not.toBeNull();
  const withModule = afterModule as SquadronSaveV2;
  expect(withModule.salvage).toBe(paid.salvage - 220);
  expect(withModule.salvage, `${label} salvage left over`).toBeGreaterThan(0);
  expect(withModule.unlockedModules.mod_shield_graze_siphon).toEqual(['standard']);
  // Idempotent: a second craft of either item is rejected and costs nothing.
  expect(craftEvolution(withModule, 'evol_flame_backdraft', CONTENT_REGISTRY)).toBeNull();
  expect(craftModuleTier(withModule, 'mod_shield_graze_siphon', 'standard', CONTENT_REGISTRY)).toBeNull();
}

describe('v1.0 Budget Gate — fresh-save Run-1 craftability, Tech Tiers & unlockRules', () => {
  it('content costs: backdraft 120 Salvage (no blueprint), graze siphon 100 Salvage + blueprint', () => {
    const backdraft = CONTENT_REGISTRY.evolutions.evol_flame_backdraft;
    expect(backdraft.salvageCost).toBe(120);
    expect(backdraft.blueprintId).toBeNull();
    expect(backdraft.techTier).toBe(1);
    const siphon = MODULES.mod_shield_graze_siphon.tiers[0]!;
    expect(siphon.tier).toBe('standard');
    expect(siphon.techTier).toBe(1);
    expect(siphon.salvageCost).toBe(100);
    expect(siphon.blueprintId).toBe('bp_mod_shield_graze_siphon');
    expect(BLUEPRINTS.bp_mod_shield_graze_siphon.target).toEqual({ kind: 'module', moduleId: 'mod_shield_graze_siphon', tier: 'standard' });
    expect(BOSSES.boss_s1_colossus.firstClearBlueprintId).toBe('bp_mod_shield_graze_siphon');
  });

  it('a fresh save cannot craft either item', () => {
    const save = createDefaultSquadronSave();
    expect(save.salvage).toBe(0);
    expect(craftEvolution(save, 'evol_flame_backdraft', CONTENT_REGISTRY)).toBeNull();
    expect(craftModuleTier(save, 'mod_shield_graze_siphon', 'standard', CONTENT_REGISTRY)).toBeNull();
  });

  it('a single Sector 1 payout (>= 260 Salvage + guaranteed graze-siphon blueprint) crafts BOTH with Salvage left over', () => {
    const boss = BOSSES.boss_s1_colossus;
    const fixedSalvage = sector1FixedSetPieceSalvage();
    expect(fixedSalvage + boss.salvageReward).toBeGreaterThanOrEqual(260);
    const payouts: readonly [string, BankedRunRewards][] = [
      ['design floor (260 Salvage)', { ...EMPTY_REWARDS, salvage: 260, newBlueprints: [boss.firstClearBlueprintId] }],
      [
        'full fixed set pieces + boss core',
        {
          ...EMPTY_REWARDS,
          salvage: fixedSalvage + boss.salvageReward,
          newBlueprints: [boss.firstClearBlueprintId],
          clearedBossIds: ['boss_s1_colossus'],
          reachedBossIds: ['boss_s1_colossus'],
        },
      ],
    ];
    for (const [label, rewards] of payouts) {
      const paid = applyDebriefPayout(createDefaultSquadronSave(), rewards, {
        mode: 'solo',
        score: 0,
        sector1Ticks: 3_000,
        fullDismantled: false,
      });
      expect(paid.salvage, label).toBe(rewards.salvage);
      expect(paid.unlockedBlueprints, label).toContain('bp_mod_shield_graze_siphon');
      craftBothAndAssert(paid, label);
    }
  });

  it('the blueprint gate blocks mod_shield_graze_siphon and bp-gated evolutions without their blueprints', () => {
    const save: SquadronSaveV2 = { ...createDefaultSquadronSave(), salvage: 1_000, techTier: 2 };
    expect(craftModuleTier(save, 'mod_shield_graze_siphon', 'standard', CONTENT_REGISTRY)).toBeNull();
    expect(craftEvolution(save, 'evol_flame_napalm', CONTENT_REGISTRY)).toBeNull();
  });

  it('v1.0 Tech Tier & Mastery gates: T2 2nd evolutions require Tech Tier 2 + Blueprint + Node 2 Mastery; Prototypes require Tech Tier 3', () => {
    const t2Blueprints: readonly BlueprintId[] = [
      'bp_evol_flame_napalm',
      'bp_evol_spread_buckshot',
      'bp_evol_beam_arc',
      'bp_mod_ord_salvage_emp',
      'bp_mod_shield_reinforced_cell',
      'bp_mod_avio_afterburner',
      'bp_mod_avio_power_retention',
    ];
    const withMasteryNode2: SquadronSaveV2['weaponMastery'] = {
      wpn_spread: { xp: 300, unlockedNodeIds: [MASTERY_TREES.wpn_spread.nodes[0].id, MASTERY_TREES.wpn_spread.nodes[1].id] },
      wpn_flame: { xp: 300, unlockedNodeIds: [MASTERY_TREES.wpn_flame.nodes[0].id, MASTERY_TREES.wpn_flame.nodes[1].id] },
      wpn_beam: { xp: 300, unlockedNodeIds: [MASTERY_TREES.wpn_beam.nodes[0].id, MASTERY_TREES.wpn_beam.nodes[1].id] },
      wpn_seeker: { xp: 0, unlockedNodeIds: [] },
      wpn_flamer: { xp: 0, unlockedNodeIds: [] },
    };
    const t1Rich: SquadronSaveV2 = { ...createDefaultSquadronSave(), salvage: 10_000, techTier: 1, unlockedBlueprints: [...t2Blueprints] };
    for (const id of ['evol_flame_napalm', 'evol_spread_buckshot', 'evol_beam_arc'] as const) {
      expect(CONTENT_REGISTRY.evolutions[id].techTier, id).toBe(2);
      expect(craftEvolution(t1Rich, id, CONTENT_REGISTRY), `${id} blocked @ T1`).toBeNull();
      // Blocked at T2 without Node 2 Mastery prerequisite!
      expect(craftEvolution({ ...t1Rich, techTier: 2 }, id, CONTENT_REGISTRY), `${id} blocked without Mastery Node 2`).toBeNull();
      // Craftable at T2 once Node 2 Mastery + Blueprint + Salvage are satisfied.
      expect(
        craftEvolution({ ...t1Rich, techTier: 2, weaponMastery: withMasteryNode2 }, id, CONTENT_REGISTRY),
        `${id} craftable @ T2 + Mastery Node 2`,
      ).not.toBeNull();
    }
    for (const id of ['mod_ord_salvage_emp', 'mod_shield_reinforced_cell', 'mod_avio_afterburner', 'mod_avio_power_retention'] as const) {
      expect(craftModuleTier(t1Rich, id, 'standard', CONTENT_REGISTRY), `${id} blocked @ T1`).toBeNull();
      expect(craftModuleTier({ ...t1Rich, techTier: 2 }, id, 'standard', CONTENT_REGISTRY), `${id} craftable @ T2`).not.toBeNull();
    }
    expect(t1Rich.salvage).toBe(10_000); // rejections never charge
    expect(craftEvolution(t1Rich, 'evol_flame_backdraft', CONTENT_REGISTRY)).not.toBeNull();
    expect(craftEvolution(t1Rich, 'evol_spread_flak', CONTENT_REGISTRY)).not.toBeNull();
  });

  it('v1.0 craft gates: module tiers are a ladder and Prototype requires Tech Tier 3', () => {
    const t1: SquadronSaveV2 = {
      ...createDefaultSquadronSave(),
      salvage: 10_000,
      techTier: 1,
      unlockedBlueprints: ['bp_mod_wing_point_defense', 'bp_mod_shield_graze_siphon'],
    };
    expect(craftModuleTier(t1, 'mod_wing_point_defense', 'military', CONTENT_REGISTRY)).toBeNull();
    expect(craftModuleTier(t1, 'mod_wing_point_defense', 'prototype', CONTENT_REGISTRY)).toBeNull();
    const withStandard = craftModuleTier(t1, 'mod_wing_point_defense', 'standard', CONTENT_REGISTRY) as SquadronSaveV2;
    expect(withStandard.unlockedModules.mod_wing_point_defense).toEqual(['standard']);
    expect(craftModuleTier(withStandard, 'mod_wing_point_defense', 'prototype', CONTENT_REGISTRY)).toBeNull(); // military still locked
    const withMilitary = craftModuleTier(withStandard, 'mod_wing_point_defense', 'military', CONTENT_REGISTRY) as SquadronSaveV2;
    expect(withMilitary.unlockedModules.mod_wing_point_defense).toEqual(['standard', 'military']);
    // Prototype is locked at Tech Tier 1/2, AND requires its Tech Tier 3 Prototype blueprint at Tech Tier 3.
    expect(craftModuleTier(withMilitary, 'mod_wing_point_defense', 'prototype', CONTENT_REGISTRY)).toBeNull();
    expect(craftModuleTier({ ...withMilitary, techTier: 2 }, 'mod_wing_point_defense', 'prototype', CONTENT_REGISTRY)).toBeNull();
    expect(craftModuleTier({ ...withMilitary, techTier: 3 }, 'mod_wing_point_defense', 'prototype', CONTENT_REGISTRY)).toBeNull();
    const withPrototype = craftModuleTier(
      {
        ...withMilitary,
        techTier: 3,
        unlockedBlueprints: [...withMilitary.unlockedBlueprints, 'bp_proto_wing_point_defense'],
      },
      'mod_wing_point_defense',
      'prototype',
      CONTENT_REGISTRY,
    ) as SquadronSaveV2;
    expect(withPrototype.unlockedModules.mod_wing_point_defense).toEqual(['standard', 'military', 'prototype']);
    expect(withPrototype.salvage).toBe(10_000 - 100 - 240 - 420);
  });

  it('Blueprint Fragment exchange enforces Tech Tier and excludes airframe blueprints even at Tech Tier 3', () => {
    const t2Blueprints: readonly BlueprintId[] = [
      'bp_evol_flame_napalm',
      'bp_evol_spread_buckshot',
      'bp_evol_beam_arc',
      'bp_mod_ord_salvage_emp',
      'bp_mod_shield_reinforced_cell',
      'bp_mod_avio_afterburner',
      'bp_mod_avio_power_retention',
    ];
    const saveT1: SquadronSaveV2 = { ...createDefaultSquadronSave(), blueprintFragments: 9, techTier: 1 };
    for (const id of t2Blueprints) {
      expect(BLUEPRINTS[id].fragmentsRequired, id).toBe(3);
      expect(unlockBlueprintWithFragments(saveT1, id, CONTENT_REGISTRY), `${id} blocked @ T1`).toBeNull();
      expect(unlockBlueprintWithFragments({ ...saveT1, techTier: 2 }, id, CONTENT_REGISTRY), `${id} unlocked @ T2`).not.toBeNull();
    }
    // Airframe blueprints are strictly Campaign boss drops — never buyable with Fragments even at T3!
    const saveT3: SquadronSaveV2 = { ...saveT1, techTier: 3 };
    for (const id of ['bp_chassis_interceptor', 'bp_chassis_gunship', 'bp_chassis_phantom'] as const) {
      expect(unlockBlueprintWithFragments(saveT3, id, CONTENT_REGISTRY), `${id} blocked from Fragment Exchange`).toBeNull();
    }
    expect(saveT1.blueprintFragments).toBe(9);
    const wing = unlockBlueprintWithFragments(saveT1, 'bp_mod_wing_point_defense', CONTENT_REGISTRY) as SquadronSaveV2;
    expect(wing.blueprintFragments).toBe(6);
    expect(wing.unlockedBlueprints).toEqual(['bp_mod_wing_point_defense']);
    expect(unlockBlueprintWithFragments(wing, 'bp_mod_wing_point_defense', CONTENT_REGISTRY)).toBeNull(); // idempotent
    expect(unlockBlueprintWithFragments({ ...saveT1, blueprintFragments: 2 }, 'bp_mod_wing_point_defense', CONTENT_REGISTRY)).toBeNull();
    expect(unlockBlueprintWithFragments(saveT1, 'bp_mod_shield_graze_siphon', CONTENT_REGISTRY)).not.toBeNull();
  });

  it('v1.0 airframe unlocks require Act I/II/III boss blueprints + Tech Tier + Salvage (zero S1 auto-unlocks)', () => {
    const fresh = createDefaultSquadronSave();
    expect(fresh.unlockedAirframes).toEqual(['chassis_balanced']);
    // Starter cannot be unlocked again; missing blueprints reject even with huge Salvage.
    const richNoBp: SquadronSaveV2 = { ...fresh, salvage: 5_000, blueprintFragments: 10, techTier: 3 };
    expect(unlockAirframe(richNoBp, 'chassis_balanced')).toBeNull();
    expect(unlockAirframe(richNoBp, 'chassis_interceptor')).toBeNull();
    expect(unlockAirframe(richNoBp, 'chassis_gunship')).toBeNull();
    expect(unlockAirframe(richNoBp, 'chassis_phantom')).toBeNull();

    // Sector 1 clear + full dismantle no longer auto-unlocks Valkyrie or Phantom.
    const clearedS1 = applyDebriefPayout(
      fresh,
      { ...EMPTY_REWARDS, clearedBossIds: ['boss_s1_colossus'], reachedBossIds: ['boss_s1_colossus'] },
      { mode: 'solo', score: 1_000, sector1Ticks: 5_000, fullDismantled: true },
    );
    expect(clearedS1.unlockedAirframes).toEqual(['chassis_balanced']);

    // Tech Tier gate enforced even when boss blueprints + salvage are present.
    const withBlueprints: SquadronSaveV2 = {
      ...fresh,
      salvage: 1_650,
      techTier: 3,
      unlockedBlueprints: ['bp_chassis_interceptor', 'bp_chassis_gunship', 'bp_chassis_phantom'],
    };
    expect(unlockAirframe({ ...withBlueprints, techTier: 1 }, 'chassis_interceptor')).toBeNull();
    expect(unlockAirframe({ ...withBlueprints, techTier: 2 }, 'chassis_gunship')).toBeNull();
    expect(unlockAirframe({ ...withBlueprints, techTier: 2 }, 'chassis_phantom')).toBeNull();

    // With boss blueprints + matching Tech Tier owned, each chassis crafts for its v0.4 Salvage cost (300 / 500 / 800).
    const withValk = unlockAirframe(withBlueprints, 'chassis_interceptor') as SquadronSaveV2;
    expect(withValk.salvage).toBe(1_350);
    expect(withValk.unlockedAirframes).toContain('chassis_interceptor');
    expect(unlockAirframe(withValk, 'chassis_interceptor')).toBeNull(); // idempotent

    const withIron = unlockAirframe(withValk, 'chassis_gunship') as SquadronSaveV2;
    expect(withIron.salvage).toBe(850);
    expect(withIron.unlockedAirframes).toContain('chassis_gunship');

    const withPhantom = unlockAirframe(withIron, 'chassis_phantom') as SquadronSaveV2;
    expect(withPhantom.salvage).toBe(50);
    expect(withPhantom.unlockedAirframes).toContain('chassis_phantom');
  });

  it('unlockRules.ts: utility-only Squadron Rank tables, non-finite guards, reach-only milestones & loadout sanitization', () => {
    expect(rankFromXp(Number.POSITIVE_INFINITY)).toBe(1);
    expect(rankFromXp(Number.NEGATIVE_INFINITY)).toBe(1);
    expect(rankFromXp(Number.NaN)).toBe(1);
    expect(rankFromXp(0)).toBe(1);
    expect(rankFromXp(149)).toBe(1);
    expect(rankFromXp(150)).toBe(2);
    expect(rankFromXp(450)).toBe(3);
    expect(rankFromXp(1_000)).toBe(4);
    expect(rankFromXp(1_800)).toBe(5);
    expect(rankFromXp(3_000)).toBe(6);
    expect(rankFromXp(4_500)).toBe(7);

    expect(moduleSlotCapacityForRank(1)).toBe(2);
    expect(moduleSlotCapacityForRank(2)).toBe(2);
    expect(moduleSlotCapacityForRank(3)).toBe(3);
    expect(moduleSlotCapacityForRank(5)).toBe(3);
    expect(moduleSlotCapacityForRank(6)).toBe(4);

    expect(rerollsForRank(1)).toBe(0);
    expect(rerollsForRank(3)).toBe(0);
    expect(rerollsForRank(4)).toBe(1);
    expect(rerollsForRank(6)).toBe(1);

    expect(presetSlotsForRank(1)).toBe(0);
    expect(presetSlotsForRank(2)).toBe(2);
    expect(presetSlotsForRank(4)).toBe(2);
    expect(presetSlotsForRank(5)).toBe(4);

    expect(practicePerksForRank(1)).toEqual({ phaseSelect: false, level4Toggle: false });
    expect(practicePerksForRank(2)).toEqual({ phaseSelect: true, level4Toggle: false });
    expect(practicePerksForRank(4)).toEqual({ phaseSelect: true, level4Toggle: true });

    // Reach-only milestone derivation: reaching a boss unlocks Boss Practice + Tech Tier, never Campaign Ciphers/Threat Ranks.
    const reachedSave = applyMilestoneUnlocks({
      ...createDefaultSquadronSave(),
      squadronXp: 1_000,
      reachedBossIds: ['boss_s1_colossus'],
    });
    expect(reachedSave.squadronRank).toBe(4);
    expect(reachedSave.unlockedBossPractice).toContain('boss_s1_colossus');
    expect(reachedSave.unlockedActCiphers).toBe(0);
    expect(reachedSave.threatRankUnlocked).toBe(false);

    // sanitizeLoadout strips unowned airframes, evolutions, secondary hardpoint, and duplicate weapons.
    const base = createDefaultSquadronSave();
    const dirty: PilotLoadout = {
      airframeId: 'chassis_phantom',
      primaryWeaponId: 'wpn_spread',
      primaryEvolutionId: 'evol_spread_flak',
      secondaryWeaponId: 'wpn_spread',
      secondaryEvolutionId: 'evol_flame_backdraft',
      modules: {
        shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'standard' },
        wingman: null,
        ordnance: null,
        avionics: null,
      },
    };
    const cleaned = sanitizeLoadout(base, dirty);
    expect(cleaned.airframeId).toBe('chassis_balanced');
    expect(cleaned.primaryEvolutionId).toBeNull();
    expect(cleaned.secondaryWeaponId).toBeNull();
    expect(cleaned.secondaryEvolutionId).toBeNull();
    expect(cleaned.modules.shield_core).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Mandatory v1.0 Delivered-DPS Sweep (6 distances + S1 Boss Cluster)  */
/* ------------------------------------------------------------------ */

const SWEEP_DISTANCES_PX = [36, 72, 96, 144, 200, 260, 300] as const;
const SWEEP_WINDOW_TICKS = 600; // 10 s @ 60 Hz (canonical measurement window)
const SWEEP_DRAIN_TICKS = 240;

function fullMasteryFor(weaponId: WeaponId): SquadronSaveV2['weaponMastery'] {
  const tree = MASTERY_TREES[weaponId];
  const empty = { xp: 0, unlockedNodeIds: [] as string[] };
  return {
    wpn_spread: empty,
    wpn_flame: empty,
    wpn_beam: empty,
    wpn_seeker: empty,
    wpn_flamer: empty,
    [weaponId]: { xp: 1_500, unlockedNodeIds: tree.nodes.map((n) => n.id) },
  };
}

function measureDistanceSweepSub(
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  level: 1 | 2 | 3 | 4,
  distancePx: number,
  maxMastery: boolean,
): number {
  const loadout = makeLoadout(weaponId, evolutionId);
  const resolved = resolvePlayerLoadout(
    loadout,
    CONTENT_REGISTRY,
    maxMastery ? { weaponMastery: fullMasteryFor(weaponId) } : { masteryBps: 0 },
  );
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 11,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: level,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
  const target = spawnStationaryTarget(world, distancePx, TARGET_R_PX);
  const hp0 = target.hpSub;
  for (let t = 0; t < SWEEP_WINDOW_TICKS; t++) stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
  for (let t = 0; t < SWEEP_DRAIN_TICKS; t++) {
    if (!anyActiveShot(world) && target.burnTicks <= 0) break;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
  }
  return hp0 - target.hpSub;
}

describe('v1.0 Mandatory Delivered-DPS Sweep — 7 distances {36..300} px (<= 1.25x)', () => {
  it('every weapon × evolution × Lv (1..4) × max Mastery (+15% + horizontal nodes) stays <= 1.25x base at ALL 7 distances', { timeout: 60_000 }, () => {
    const violations: string[] = [];
    for (const weaponId of WEAPON_IDS) {
      const evos: readonly (EvolutionId | null)[] = [null, ...evolutionsOf(weaponId)];
      for (const level of LEVELS) {
        for (const distPx of SWEEP_DISTANCES_PX) {
          const baseSub = measureDistanceSweepSub(weaponId, null, level, distPx, false);
          for (const evoId of evos) {
            const maxedSub = measureDistanceSweepSub(weaponId, evoId, level, distPx, true);
            const label = `${weaponId} + ${evoId ?? 'base'} Lv${level} @${distPx}px`;
            if (baseSub === 0) {
              if (maxedSub !== 0) violations.push(`${label} beyond cap: ${maxedSub}`);
            } else {
              const ratio = maxedSub / baseSub;
              if (ratio > 1.25) violations.push(`${label} ratio=${ratio.toFixed(4)} (${maxedSub}/${baseSub})`);
            }
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* v0.4 W1 Exit Gate — 5 Weapons Lv 1->6, Par TTK & Hades DPS Caps     */
/* ------------------------------------------------------------------ */

/**
 * Point-blank (36 px) target radius that lets EVERY emitter lane of a weapon land on the target.
 * INPUT_BIT.FOCUS is the v0.6 Precision Dodge hold (zero weapon effect), so wide parallel lanes
 * (Beam outer prisms at +/-25 px) and the Flamer's sweeping flanks are measured against a
 * convergence target wide enough to catch them; Spread / Flame / Seeker converge on the 16 px target.
 */
const CONVERGENCE_RADIUS_PX: Readonly<Record<WeaponId, number>> = {
  wpn_spread: TARGET_R_PX,
  wpn_flame: TARGET_R_PX,
  wpn_beam: 32,
  wpn_seeker: TARGET_R_PX,
  wpn_flamer: 80,
};

function measureV04Dps(opts: {
  readonly weaponId: WeaponId;
  readonly level: WeaponLevel;
  readonly distancePx?: number;
  readonly radiusPx?: number;
  readonly pProgress?: number;
  readonly hammers?: readonly HammerId[];
  readonly boons?: readonly { readonly id: keyof typeof BOONS; readonly rarity: 'common' | 'rare' | 'heroic'; readonly rank: number }[];
  readonly isBossPart?: boolean;
  readonly focus?: boolean;
  readonly medalChainBps?: number;
  readonly steadyState?: boolean;
}): number {
  const resolved = resolvePlayerLoadout(makeLoadout(opts.weaponId, null), CONTENT_REGISTRY, { masteryBps: 0 });
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 17,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: opts.level,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules: { ...DEFAULT_RUN_RULES, maxWeaponLevel: 6 },
  });
  const p = world.players[0];
  p.pProgress = opts.pProgress ?? 0;
  if (opts.medalChainBps !== undefined) {
    world.economy.medalChainBps = opts.medalChainBps;
  }
  for (const hId of opts.hammers ?? []) {
    p.hammers.push({ weaponId: opts.weaponId, hammerId: hId });
  }
  for (const b of opts.boons ?? []) {
    p.boons.push({ boonId: b.id, rarity: b.rarity, rank: b.rank });
  }
  const target = spawnStationaryTarget(world, opts.distancePx ?? PB_PX, opts.radiusPx ?? TARGET_R_PX);
  if (opts.isBossPart) {
    target.bossPartId = 'boss_s1_colossus_core';
    target.layer = 'ground';
  }
  // INPUT_BIT.FOCUS is Precision Dodge only (zero weapon narrowing): FOCUS and UNFOC deliver identical volleys.
  const inputMask = INPUT_BIT.FIRE | (opts.focus ? INPUT_BIT.FOCUS : 0);
  if (opts.steadyState) {
    // Warm up 120t so in-flight missiles/seekers & per-second buckets reach steady state,
    // then measure an exact 600-tick (10.0 s) window without autonomous Swarm pods firing during idle drain.
    for (let t = 0; t < 120; t++) {
      stepWorld(world, inputMask, 0, QUIET_REGISTRY);
    }
    const hp0 = target.hpSub;
    for (let t = 0; t < WINDOW_TICKS; t++) {
      stepWorld(world, inputMask, 0, QUIET_REGISTRY);
    }
    expect(target.hpSub).toBeGreaterThan(0);
    return hp0 - target.hpSub;
  }
  const hp0 = target.hpSub;
  for (let t = 0; t < WINDOW_TICKS; t++) {
    stepWorld(world, inputMask, 0, QUIET_REGISTRY);
  }
  for (let t = 0; t < DRAIN_MAX_TICKS; t++) {
    if (!anyActiveShot(world) && target.burnTicks <= 0) break;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
  }
  expect(target.hpSub).toBeGreaterThan(0);
  return hp0 - target.hpSub;
}

describe('v0.6 W1 Exit Gate — 5 Weapons Lv 1->6, Tier Jumps, Par TTK & Like-for-Like Hades Caps', () => {
  /** Emitted (content) HP/s = Σ(damageSub × count) × (60 / cooldownTicks) / 100 at every tier. */
  const EXPECTED_V06_DPS: Readonly<Record<WeaponId, readonly [number, number, number, number, number, number]>> = {
    wpn_beam: [176, 280, 400, 550, 750, 980],
    wpn_flame: [200, 320, 456, 636, 876, 1_200],
    wpn_spread: [200, 322, 492, 670.8, 942.75, 1_236.75],
    wpn_seeker: [126, 201, 288, 387, 520.5, 687],
    wpn_flamer: [190, 300, 440, 600, 804, 1_080],
  };

  it('all 5 weapons define 6 tiers (MAX_WEAPON_LEVEL = 6), satisfy 600 % cooldownTicks === 0, and deliver exact v0.6 emitted DPS', () => {
    expect(MAX_WEAPON_LEVEL).toBe(6);
    for (const weaponId of ALL_5_WEAPON_IDS) {
      const def = CONTENT_REGISTRY.weapons[weaponId];
      expect(def.tiers).toHaveLength(6);
      for (const level of ALL_6_LEVELS) {
        const tier = def.tiers[level - 1]!;
        expect(tier.level).toBe(level);
        expect(WINDOW_TICKS % tier.cooldownTicks, `${weaponId} Lv${level} cd=${tier.cooldownTicks}`).toBe(0);
        // Analytic emitted DPS from content equals the frozen table exactly.
        expect(dps(analyticDirectSub(weaponId, level, BPS_ONE)), `${weaponId} Lv${level} analytic emitted`).toBe(EXPECTED_V06_DPS[weaponId][level - 1]);
        // Sim-delivered: every lane lands on the convergence target (Seeker homing needs ~110 px of flight).
        const distPx = weaponId === 'wpn_seeker' ? 110 : PB_PX;
        const removedSub = measureV04Dps({ weaponId, level, distancePx: distPx, radiusPx: CONVERGENCE_RADIUS_PX[weaponId] });
        const expectedSub = EXPECTED_V06_DPS[weaponId][level - 1]! * 1_000;
        expect(removedSub, `${weaponId} Lv${level} emitted`).toBe(expectedSub);
      }
    }
  });

  it('ALL 5 weapons pass ALL 25 post-pip tier jumps >= +15% in BOTH Unfocused and Precision Dodge (FOCUS) modes', () => {
    for (const focus of [false, true] as const) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const distPx = weaponId === 'wpn_seeker' ? 110 : PB_PX;
        for (let level = 1 as WeaponLevel; level < 6; level = (level + 1) as WeaponLevel) {
          const maxPipsBeforeLevelUp = P_ICONS_FOR_NEXT_TIER[level - 1]! - 1;
          const cappedSub = measureV04Dps({ weaponId, level, distancePx: distPx, pProgress: maxPipsBeforeLevelUp, focus });
          const nextSub = measureV04Dps({ weaponId, level: (level + 1) as WeaponLevel, distancePx: distPx, pProgress: 0, focus });
          const jumpRatio = (nextSub - cappedSub) / cappedSub;
          expect(
            jumpRatio,
            `${weaponId} [${focus ? 'FOCUS' : 'UNFOC'}] Lv${level}+${maxPipsBeforeLevelUp} -> Lv${level + 1} (${(jumpRatio * 100).toFixed(1)}%)`,
          ).toBeGreaterThanOrEqual(0.15);
        }
      }
    }
  });

  it('projected par TTK <= 70 s for ALL 5 weapons against v0.5 S1-S6 boss HP [6800..24800] in BOTH Unfocused and Precision Dodge (FOCUS) modes', () => {
    const V05_BOSS_HP = [6_800, 10_400, 14_400, 16_200, 20_400, 24_800] as const;
    const HAMMER_CREDIT = [1.0, 1.15, 1.2, 1.2, 1.35, 1.35] as const;
    for (const focus of [false, true] as const) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const distPx = weaponId === 'wpn_seeker' ? 110 : PB_PX;
        // Live boss uptime: ballistic weapons land roughly 31% of their point-blank DPS on a patrolling
        // boss, but the 100%-homing Volt-Seeker keeps ~44% uptime (empirically verified by
        // campaignClear.test.ts clearing all 6 bosses <= 75 s worst boss at 687 HP/s).
        const uptimeFactor = weaponId === 'wpn_seeker' ? 0.44 : 0.31;
        for (let s = 0; s < 6; s++) {
          const par = PAR_BUILD_BY_SECTOR[s]!;
          const removedSub = measureV04Dps({
            weaponId,
            level: par.parWeaponLevel,
            pProgress: par.parPips,
            distancePx: distPx,
            focus,
          });
          const measuredDps = dps(removedSub);
          const projectedTtkSec = V05_BOSS_HP[s]! / (measuredDps * uptimeFactor * HAMMER_CREDIT[s]!);
          expect(
            projectedTtkSec,
            `${weaponId} [${focus ? 'FOCUS' : 'UNFOC'}] S${s + 1} (Lv${par.parWeaponLevel}+${par.parPips}, ${measuredDps.toFixed(1)} DPS, TTK=${projectedTtkSec.toFixed(1)}s)`,
          ).toBeLessThanOrEqual(70);
        }
      }
    }
  });

  it('every Weapon Hammer #1 stays <= 1.35x single-target base DPS across ALL Lv 1-6 (like-for-like Unfocused AND Precision Dodge)', { timeout: 30_000 }, () => {
    const hammer1List = Object.values(HAMMERS).filter((h) => h.tier === 1);
    expect(hammer1List).toHaveLength(15);
    for (const focus of [false, true] as const) {
      for (const h of hammer1List) {
        const distPx = h.weaponId === 'wpn_seeker' ? 110 : PB_PX;
        for (const level of ALL_6_LEVELS) {
          const baseSub = measureV04Dps({ weaponId: h.weaponId, level, distancePx: distPx, focus });
          const hamSub = measureV04Dps({ weaponId: h.weaponId, level, distancePx: distPx, hammers: [h.id], focus });
          const ratio = hamSub / baseSub;
          const tag = `${h.id} [${focus ? 'FOCUS' : 'UNFOC'}] Lv${level}`;
          expect(ratio, `${tag} single-target ratio=${ratio.toFixed(4)}`).toBeLessThanOrEqual(1.35);
          expect(ratio, `${tag} non-degenerate`).toBeGreaterThanOrEqual(0.8);
        }
      }
    }
  });

  it('full Hades build (Hammer #1 + Hammer #2 + max-rank Heroic Boons + Duos) stays in [1.0x, 2.0x] base on boss target (like-for-like Unfocused AND Precision Dodge)', () => {
    const FULL_BUILD_BOONS = [
      { id: 'boon_volt_supercharge', rarity: 'heroic', rank: 5 },
      { id: 'boon_inferno_cinder_shots', rarity: 'heroic', rank: 5 },
      { id: 'boon_inferno_blazing_overdrive', rarity: 'heroic', rank: 5 },
      { id: 'boon_volt_static_arc', rarity: 'heroic', rank: 5 },
      { id: 'boon_ballistics_dismantle_payday', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_flank_turrets', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_micro_missile', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_wingman_sync', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_focus_overclock', rarity: 'heroic', rank: 5 },
      { id: 'duo_plasma_storm', rarity: 'heroic', rank: 1 },
      { id: 'duo_cinder_drones', rarity: 'heroic', rank: 1 },
      { id: 'duo_vanguard_breaker', rarity: 'heroic', rank: 1 },
    ] as const;
    const REPRESENTATIVE_HAMMERS: Readonly<Record<WeaponId, readonly [HammerId, HammerId]>> = {
      wpn_spread: ['ham1_spread_buckshot', 'ham2_spread_overpressure'],
      wpn_flame: ['ham1_flame_jet_lance', 'ham2_flame_wildfire'],
      wpn_beam: ['ham1_beam_railbeam', 'ham2_beam_resonance'],
      wpn_seeker: ['ham1_seeker_macross', 'ham2_seeker_focus_overclock'],
      wpn_flamer: ['ham1_flamer_twin_core', 'ham2_flamer_dragon_focus'],
    };
    for (const focus of [false, true] as const) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const distPx = weaponId === 'wpn_seeker' ? 110 : PB_PX;
        const baseSub = measureV04Dps({ weaponId, level: 6, distancePx: distPx, isBossPart: true, focus, steadyState: true });
        const emittedBaseSub = EXPECTED_V06_DPS[weaponId][5] * 1_000;
        const builtSub = measureV04Dps({
          weaponId,
          level: 6,
          distancePx: distPx,
          isBossPart: true,
          hammers: REPRESENTATIVE_HAMMERS[weaponId],
          boons: FULL_BUILD_BOONS,
          focus,
          medalChainBps: 5_000,
          steadyState: true,
        });
        // Precision Dodge (INPUT_BIT.FOCUS) has zero weapon effect: wide fans (Spread, Flamer sweeps) and
        // parallel prism lanes land baseSub < emittedBaseSub on the 16 px boss target while the sim caps
        // boss DPS against emittedBaseSub (`baseWeaponDpsSub` ceiling), so the denominator is always the max.
        const capDenom = Math.max(baseSub, emittedBaseSub);
        const ratioFloor = builtSub / baseSub;
        const ratioCeil = builtSub / capDenom;
        const tag = `${weaponId} [${focus ? 'FOCUS' : 'UNFOC'}]`;
        expect(ratioFloor, `${tag} full Hades build boss ratio=${ratioFloor.toFixed(4)} >= 1.0x`).toBeGreaterThanOrEqual(1.0);
        expect(ratioCeil, `${tag} full Hades build boss cap ratio=${ratioCeil.toFixed(4)} <= 2.0x`).toBeLessThanOrEqual(2.0);
      }
    }
  });

  it('all 5 Swarm Boons combined contribute strictly > 0% and <= 10% of base weapon boss-part damage (like-for-like Unfocused AND Precision Dodge)', () => {
    const ALL_SWARM_BOONS = [
      { id: 'boon_swarm_flank_turrets', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_micro_missile', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_point_defense', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_wingman_sync', rarity: 'heroic', rank: 5 },
      { id: 'boon_swarm_focus_overclock', rarity: 'heroic', rank: 5 },
    ] as const;
    for (const focus of [false, true] as const) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const distPx = weaponId === 'wpn_seeker' ? 110 : PB_PX;
        const baseSub = measureV04Dps({ weaponId, level: 6, distancePx: distPx, isBossPart: true, focus, steadyState: true });
        const emittedBaseSub = EXPECTED_V06_DPS[weaponId][5] * 1_000;
        const withSwarmSub = measureV04Dps({
          weaponId,
          level: 6,
          distancePx: distPx,
          isBossPart: true,
          boons: ALL_SWARM_BOONS,
          focus,
          steadyState: true,
        });
        // Precision Dodge has zero weapon narrowing: the Swarm boss cap denominator is always the emitted ceiling.
        const capDenom = Math.max(baseSub, emittedBaseSub);
        const addedRatio = (withSwarmSub - baseSub) / capDenom;
        const tag = `${weaponId} [${focus ? 'FOCUS' : 'UNFOC'}]`;
        expect(addedRatio, `${tag} all Swarm boons boss delta=${(addedRatio * 100).toFixed(2)}% > 0`).toBeGreaterThan(0);
        expect(addedRatio, `${tag} all Swarm boons boss delta=${(addedRatio * 100).toFixed(2)}% <= 10%`).toBeLessThanOrEqual(0.10);
      }
    }
  });
});
