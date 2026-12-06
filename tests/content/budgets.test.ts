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
  LOADOUT_FLAG,
  type AirframeId,
  type BlueprintId,
  type BossId,
  type ContentRegistry,
  type EvolutionId,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type OrdnanceKind,
  type ResolvedPilotLoadout,
  type RetrofitId,
  type SectorDef,
  type WeaponId,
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
  PLAYFIELD_W_FX,
  PROTO_REINFORCED_PENALTY_BPS,
  P_SUBSTEP_DMG_BONUS_BPS,
  SHARK_FIRE_MAX_EDGE_FX,
  TICK_HZ,
} from '@sim/constants';
import { divTrunc, fxFromInt, fxWithinRadius, minInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents } from '@sim/state/events';
import { allocBossEnemy, allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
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
/** Shark Fire near-edge (240 px): inside the 250 px hard cap (75% close-sear falloff). */
const FLAME_NEAR_EDGE_PX = 240;
/** Strictly beyond Shark Fire's 250 px hard cap + 16 px target radius (280 - 16 = 264 > 250 px). */
const FLAME_BEYOND_CAP_PX = 280;
/** 16 px target radius: catches all emitters at PB_PX (36 px), center + inner pair for Spread at LONG_PX (260 px). */
const TARGET_R_PX = 16;
const TARGET_HP_SUB = 2_000_000_000;
/** "Max Hangar Mastery": +15% (clamped by the resolver at MAX_PERM_DPS_BONUS_BPS). */
const MASTERY_MAX_BPS = 1_500;
const DRAIN_MAX_TICKS = 400;

const WEAPON_IDS: readonly WeaponId[] = ['wpn_beam', 'wpn_flame', 'wpn_spread'];
const LEVELS: readonly (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];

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
function analyticDirectSub(weaponId: WeaponId, level: 1 | 2 | 3 | 4, dmgBps: number): number {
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

  it('Lv 4 wpn_flame delivers 684.00 close DPS, positive seared DPS near the 250 px edge, and 0 DPS beyond 250 px', () => {
    expect(CONTENT_REGISTRY.weapons.wpn_flame.hardRangeCapFx).toBe(SHARK_FIRE_MAX_EDGE_FX);
    expect(SHARK_FIRE_MAX_EDGE_FX).toBe(250 * 256);
    const inRange = measureDps({ weaponId: 'wpn_flame', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx: PB_PX });
    expect(inRange.removedSub).toBe(684_000);
    expect(dps(inRange.removedSub)).toBe(684);
    const nearEdge = measureDps({ weaponId: 'wpn_flame', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx: FLAME_NEAR_EDGE_PX });
    expect(nearEdge.removedSub).toBeGreaterThan(200_000);
    expect(nearEdge.removedSub).toBeLessThan(inRange.removedSub);
    const beyond = measureDps({ weaponId: 'wpn_flame', evolutionId: null, level: 4, masteryBps: 0, wingman: false, distancePx: FLAME_BEYOND_CAP_PX });
    expect(beyond.removedSub).toBe(0);
    expect(dps(beyond.removedSub)).toBe(0);
  });

  it('wpn_beam: 260 / 380 / 430 / 550 DPS at every tier, identical at point-blank and long range', () => {
    const expected = [260_000, 380_000, 430_000, 550_000];
    for (const distancePx of [PB_PX, LONG_PX]) {
      for (const level of LEVELS) {
        const sample = baseSample('wpn_beam', level, distancePx);
        expect(sample.removedSub, `wpn_beam Lv${level} @${distancePx}px`).toBe(expected[level - 1]);
        expect(sample.removedSub).toBe(analyticDirectSub('wpn_beam', level, BPS_ONE));
      }
    }
  });

  it('wpn_flame: 276 / 408 / 528 / 684 close DPS, active at 240 px near-edge, and 0 beyond the 250 px hard cap', () => {
    const expected = [276_000, 408_000, 528_000, 684_000];
    for (const level of LEVELS) {
      const inRange = baseSample('wpn_flame', level);
      expect(inRange.removedSub, `wpn_flame Lv${level}`).toBe(expected[level - 1]);
      const nearEdge = baseSample('wpn_flame', level, FLAME_NEAR_EDGE_PX);
      expect(nearEdge.removedSub, `wpn_flame Lv${level} @${FLAME_NEAR_EDGE_PX}px`).toBeGreaterThan(0);
      const beyond = baseSample('wpn_flame', level, FLAME_BEYOND_CAP_PX);
      expect(beyond.removedSub, `wpn_flame Lv${level} @${FLAME_BEYOND_CAP_PX}px`).toBe(0);
    }
  });

  it('wpn_spread: exact point-blank 260 / 420 / 570 / 732 DPS and long-range falloff 144 / 297 / 342 / 421.2 DPS', () => {
    const expectedPb = [260_000, 420_000, 570_000, 732_000];
    // Exact integer scaling at farBps = 9_000 across center + inner pair at 260 px.
    const expectedLong = [144_000, 297_000, 342_000, 421_200];
    for (const level of LEVELS) {
      const pb = baseSample('wpn_spread', level);
      expect(pb.removedSub, `wpn_spread Lv${level} PB`).toBe(expectedPb[level - 1]);
      expect(pb.removedSub).toBe(analyticDirectSub('wpn_spread', level, BPS_ONE));
      const long = baseSample('wpn_spread', level, LONG_PX);
      expect(long.removedSub, `wpn_spread Lv${level} long`).toBe(expectedLong[level - 1]);
    }
  });

  it('sub-step overdrive (+5% per pip) always leaves a >= +15% jump from Lv 3++ to Lv 4 across all 3 weapons', () => {
    expect(P_SUBSTEP_DMG_BONUS_BPS).toBe(500);
    for (const weaponId of WEAPON_IDS) {
      const lv3PlusPlus = measureDps({
        weaponId,
        evolutionId: null,
        level: 3,
        masteryBps: 0,
        wingman: false,
        distancePx: PB_PX,
        pProgress: 2,
      });
      const lv4 = baseSample(weaponId, 4, PB_PX);
      const jumpRatio = (lv4.removedSub - lv3PlusPlus.removedSub) / lv3PlusPlus.removedSub;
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
  it('declares 2_400 / 3_600 / 4_800 / 6_000 SubHp/s for 3 s and the live sim delivers exactly that per tick', () => {
    const evo = CONTENT_REGISTRY.evolutions.evol_flame_napalm;
    expect(evo.singleTargetBps).toBe(9_000);
    const behavior = evo.behaviors[0];
    if (behavior === undefined || behavior.kind !== 'burn' || behavior.dpsSubByLevel === undefined) throw new Error('napalm must burn');
    const byLevel = behavior.dpsSubByLevel;
    expect(byLevel).toEqual([2_400, 3_600, 4_800, 6_000]);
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
    expect(fixedSalvage).toBeGreaterThanOrEqual(260);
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

  it('every boss in CONTENT_REGISTRY.bosses has timeoutTicks in 4_500..5_400 (75..90s)', () => {
    const bosses = Object.values(CONTENT_REGISTRY.bosses);
    expect(bosses.length).toBeGreaterThan(0);
    for (const boss of bosses) {
      expect(boss.timeoutTicks, boss.id).toBeGreaterThanOrEqual(4_500);
      expect(boss.timeoutTicks, boss.id).toBeLessThanOrEqual(5_400);
    }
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
      salvage: 1_100,
      techTier: 3,
      unlockedBlueprints: ['bp_chassis_interceptor', 'bp_chassis_gunship', 'bp_chassis_phantom'],
    };
    expect(unlockAirframe({ ...withBlueprints, techTier: 1 }, 'chassis_interceptor')).toBeNull();
    expect(unlockAirframe({ ...withBlueprints, techTier: 2 }, 'chassis_gunship')).toBeNull();
    expect(unlockAirframe({ ...withBlueprints, techTier: 2 }, 'chassis_phantom')).toBeNull();

    // With boss blueprints + matching Tech Tier owned, each chassis crafts for its exact Salvage cost (300 / 350 / 400).
    const withValk = unlockAirframe(withBlueprints, 'chassis_interceptor') as SquadronSaveV2;
    expect(withValk.salvage).toBe(800);
    expect(withValk.unlockedAirframes).toContain('chassis_interceptor');
    expect(unlockAirframe(withValk, 'chassis_interceptor')).toBeNull(); // idempotent

    const withIron = unlockAirframe(withValk, 'chassis_gunship') as SquadronSaveV2;
    expect(withIron.salvage).toBe(450);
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

interface BossClusterSample {
  readonly bossSub: number;
  readonly escortSub: number;
  readonly totalSub: number;
}

interface BossClusterConfig {
  readonly label: string;
  readonly bossId: BossId;
  readonly phaseIndex?: 0 | 1 | 2;
  readonly aimOffsetsPx: readonly number[];
  readonly escortAimOffsetsPx: readonly number[];
  readonly escortOffsets: readonly (readonly [number, number, 'air' | 'ground'])[];
}

const BOSS_CLUSTER_CONFIGS: readonly BossClusterConfig[] = [
  {
    label: 'boss_s1_colossus',
    bossId: 'boss_s1_colossus',
    aimOffsetsPx: [-56, -24, -10, 0, 10, 23, 55],
    escortAimOffsetsPx: [-56, 55],
    escortOffsets: [
      [-56, 14, 'air'],
      [55, 14, 'air'],
      [0, 42, 'ground'],
    ],
  },
  {
    label: 'boss_s2_dreadnought',
    bossId: 'boss_s2_dreadnought',
    aimOffsetsPx: [-66, -36, -20, -10, 0, 10, 20, 36, 66],
    escortAimOffsetsPx: [-66, 66],
    escortOffsets: [
      [-66, 18, 'air'],
      [66, 18, 'air'],
      [0, -44, 'ground'],
    ],
  },
  {
    label: 'boss_s3_rail_fortress',
    bossId: 'boss_s3_rail_fortress',
    aimOffsetsPx: [-58, -28, -20, -10, 0, 10, 20, 28, 58],
    escortAimOffsetsPx: [-58, 58],
    escortOffsets: [
      [-58, 20, 'air'],
      [58, 20, 'air'],
      [0, 44, 'ground'],
    ],
  },
  {
    label: 'boss_s4_twin_leviathan',
    bossId: 'boss_s4_twin_leviathan',
    aimOffsetsPx: [-72, -46, -34, -20, -10, 0, 10, 20, 34, 46, 72],
    escortAimOffsetsPx: [-72, -34, 72],
    escortOffsets: [
      [-72, 18, 'air'],
      [-34, 14, 'air'],
      [72, 18, 'air'],
      [0, -40, 'ground'],
    ],
  },
  {
    label: 'boss_s5_cryo_carrier',
    bossId: 'boss_s5_cryo_carrier',
    aimOffsetsPx: [-64, -34, -20, -18, -10, 0, 10, 18, 20, 34, 64],
    escortAimOffsetsPx: [-64, 34, 64],
    escortOffsets: [
      [-64, 18, 'air'],
      [64, 18, 'air'],
      [0, 42, 'ground'],
      // WT4-Rem P0-1: 2-escort column aligned with front-right turret (+34, +18) within 56 px.
      [34, 44, 'air'],
      [34, 70, 'air'],
    ],
  },
  // WT4-Rem P0-1: Exercise S6 Airborne Otakebi strictly one phase at a time (Ph1 wings, Ph2 pylons, Ph3 core).
  {
    label: 'boss_s6_otakebi (Phase 1 wings)',
    bossId: 'boss_s6_otakebi',
    phaseIndex: 0,
    aimOffsetsPx: [-76, -52, -26, -20, -10, 0, 10, 20, 26, 52, 76],
    escortAimOffsetsPx: [-76, 52, 76],
    escortOffsets: [
      [-76, 16, 'air'],
      [76, 16, 'air'],
      // WT4-Rem P0-1: 2-escort column aligned with front-right wing battery (+52, +16) within 56 px.
      [52, 44, 'air'],
      [52, 70, 'air'],
    ],
  },
  {
    label: 'boss_s6_otakebi (Phase 2 pylons)',
    bossId: 'boss_s6_otakebi',
    phaseIndex: 1,
    aimOffsetsPx: [-52, -26, -20, -10, 0, 10, 20, 26, 52],
    escortAimOffsetsPx: [-52, 26, 52],
    escortOffsets: [
      [-52, 16, 'air'],
      [52, 16, 'air'],
      [26, 34, 'air'],
      [26, 58, 'air'],
    ],
  },
  {
    label: 'boss_s6_otakebi (Phase 3 core)',
    bossId: 'boss_s6_otakebi',
    phaseIndex: 2,
    aimOffsetsPx: [-30, -20, -10, 0, 10, 14, 20, 30],
    escortAimOffsetsPx: [-30, 14, 30],
    escortOffsets: [
      [-30, 12, 'air'],
      [30, 12, 'air'],
      // Offset column at x=+14 px (within 56 px of core) so aim=0 hits core directly while aim=+14 stresses 2-escort pierce into core.
      [14, 28, 'air'],
      [14, 52, 'air'],
    ],
  },
];

/**
 * Spawns any real boss's part layout (exact offsets & radii) at its runtime hover position
 * `(PLAYFIELD_W_FX / 2, bossDef.hoverYFx)` with P1 anchored `120 px` below PLUS nearby
 * high-HP escorts within 56 px of boss parts during Step 9 collision so Arc-Chain, Buckshot
 * Splash, Flak Shrapnel, Piercing Railbeam, Napalm zones, and Wingmen are all stressed simultaneously.
 */
function measureBossClusterSub(
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  level: 1 | 2 | 3 | 4,
  maxMastery: boolean,
  aimOffsetPx: number,
  wingmanMod?: { moduleId: ModuleId; tier: ModuleTier },
  clusterCfg: BossClusterConfig = BOSS_CLUSTER_CONFIGS[0]!,
): BossClusterSample {
  const loadout = makeLoadout(weaponId, evolutionId, wingmanMod !== undefined ? { wingman: wingmanMod } : {});
  const resolved = resolvePlayerLoadout(
    loadout,
    CONTENT_REGISTRY,
    maxMastery ? { weaponMastery: fullMasteryFor(weaponId) } : { masteryBps: 0 },
  );
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 22,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: level,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
  const p1 = world.players[0];
  const bossDef = BOSSES[clusterCfg.bossId];
  const bossX = divTrunc(PLAYFIELD_W_FX, 2);
  const bossY = bossDef.hoverYFx;
  p1.x = bossX + fxFromInt(aimOffsetPx);
  p1.y = bossY + fxFromInt(120);
  p1.prevX = p1.x;
  p1.prevY = p1.y;

  // Mount real boss part layout in boss-reserved slots (filtered by phaseIndex when staged).
  const activeParts =
    clusterCfg.phaseIndex === undefined
      ? bossDef.parts
      : bossDef.parts.filter((part) => (part.activeFromPhase ?? 0) === clusterCfg.phaseIndex);
  const partSlots: EnemySlot[] = [];
  let hardpointCount = 0;
  for (const part of activeParts) {
    const idx = allocBossEnemy(world);
    const slot = world.pools.enemies[idx] as EnemySlot;
    slot.bossPartId = part.id;
    slot.layer = bossDef.layer;
    slot.x = bossX + part.offsetXFx;
    slot.y = bossY + part.offsetYFx;
    slot.spawnX = slot.x;
    slot.spawnY = slot.y;
    slot.hpSub = TARGET_HP_SUB;
    slot.maxHpSub = TARGET_HP_SUB;
    slot.armorBps = part.armorBps;
    slot.radiusFx = part.hitboxRadiusFx;
    slot.path = 'straight';
    slot.stateParam = part.armorGroup;
    slot.shutterOpen = true;
    slot.attackTimers.length = 0;
    if (part.role === 'core') {
      if (world.boss.coreUid < 0) world.boss.coreUid = slot.uid;
      world.boss.coreUids.push(slot.uid);
    } else {
      hardpointCount += 1;
    }
    partSlots.push(slot);
  }
  world.boss.active = true;
  world.boss.bossId = bossDef.id;
  world.boss.phaseIndex = clusterCfg.phaseIndex ?? 0;
  world.boss.x = bossX;
  world.boss.y = bossY;
  world.boss.entryRemainingTicks = 0;
  world.boss.totalHardpoints = hardpointCount;

  const escortSlots: EnemySlot[] = [];
  for (const [dxPx, dyPx, layer] of clusterCfg.escortOffsets) {
    const idx = allocEnemy(world);
    const escort = world.pools.enemies[idx] as EnemySlot;
    escort.layer = layer;
    escort.path = 'straight';
    escort.x = bossX + fxFromInt(dxPx);
    escort.y = bossY + fxFromInt(dyPx);
    escort.spawnX = escort.x;
    escort.spawnY = escort.y;
    escort.hpSub = TARGET_HP_SUB;
    escort.maxHpSub = TARGET_HP_SUB;
    escort.radiusFx = fxFromInt(12);
    escort.attackTimers.length = 0;
    escortSlots.push(escort);
  }

  const bossHpBefore = partSlots.reduce((sum, s) => sum + s.hpSub, 0);
  const escortHpBefore = escortSlots.reduce((sum, s) => sum + s.hpSub, 0);
  const arcRangeFx = fxFromInt(56);
  // Keep boss stationary at `(bossX, bossY)` during the full Step 4+5+9 pipeline.
  for (let t = 0; t < SWEEP_WINDOW_TICKS; t++) {
    world.boss.x = bossX;
    world.boss.y = bossY;
    world.boss.elapsedTicks = 0;
    world.boss.motionState.waypointIndex = 0;
    world.boss.motionState.dwellTicks = 999;
    world.boss.motionState.phaseAng = 0;
    stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    if (t === 0) {
      expect(world.boss.y).toBe(bossY);
      expect(p1.y - world.boss.y).toBe(fxFromInt(120));
      for (const escort of escortSlots) {
        const within56 = partSlots.some((part) => fxWithinRadius(escort.x, escort.y, part.x, part.y, arcRangeFx));
        expect(within56, `${clusterCfg.label} escort anchored within 56 px of boss part during runtime collision`).toBe(true);
      }
    }
    for (let k = 0; k < partSlots.length; k++) {
      const slot = partSlots[k]!;
      slot.attackTimers.length = 0;
    }
    for (const b of world.pools.enemyBullets) b.active = false;
  }
  for (let t = 0; t < 180; t++) {
    const anyNapalm = world.pools.hazards.some((h) => h.active && h.kind === 'napalm');
    if (
      !anyActiveShot(world) &&
      !anyNapalm &&
      partSlots.every((p) => p.burnTicks <= 0) &&
      escortSlots.every((e) => e.burnTicks <= 0)
    ) {
      break;
    }
    world.boss.x = bossX;
    world.boss.y = bossY;
    world.boss.elapsedTicks = 0;
    world.boss.motionState.dwellTicks = 999;
    world.boss.motionState.phaseAng = 0;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
    for (const b of world.pools.enemyBullets) b.active = false;
  }
  const bossSub = bossHpBefore - partSlots.reduce((sum, s) => sum + s.hpSub, 0);
  const escortSub = escortHpBefore - escortSlots.reduce((sum, s) => sum + s.hpSub, 0);
  return { bossSub, escortSub, totalSub: bossSub + escortSub };
}

describe('v1.0 Mandatory Delivered-DPS Sweep — 7 distances {36..300} px + S1–S6 Boss Clusters (<= 1.25x)', () => {
  it('every weapon × evolution × Lv (1..4) × max Mastery (+15% + horizontal nodes) stays <= 1.25x base at ALL 7 distances', () => {
    for (const weaponId of WEAPON_IDS) {
      const evos: readonly (EvolutionId | null)[] = [null, ...evolutionsOf(weaponId)];
      for (const level of LEVELS) {
        for (const distPx of SWEEP_DISTANCES_PX) {
          const baseSub = measureDistanceSweepSub(weaponId, null, level, distPx, false);
          for (const evoId of evos) {
            const maxedSub = measureDistanceSweepSub(weaponId, evoId, level, distPx, true);
            const label = `${weaponId} + ${evoId ?? 'base'} Lv${level} @${distPx}px`;
            if (baseSub === 0) {
              // e.g., wpn_flame @ 260/300 px (beyond 250 px hard cap): maxed must also deliver 0!
              expect(maxedSub, `${label} beyond cap`).toBe(0);
            } else {
              const ratio = maxedSub / baseSub;
              expect(ratio, `${label} ratio=${ratio.toFixed(4)} (${maxedSub}/${baseSub})`).toBeLessThanOrEqual(1.25);
            }
          }
        }
      }
    }
  });

  for (const clusterCfg of BOSS_CLUSTER_CONFIGS) {
    it(`every weapon × evolution × Lv (1..4) × max Mastery stays <= 1.25x base against ${clusterCfg.label} runtime layout + <=56px escorts`, () => {
      const violations: string[] = [];
      for (const weaponId of WEAPON_IDS) {
        const evos: readonly (EvolutionId | null)[] = [null, ...evolutionsOf(weaponId)];
        for (const level of LEVELS) {
          const baseSamples = new Map<number, BossClusterSample>();
          let peakBaseBoss = 0;
          for (const aimOffsetPx of clusterCfg.aimOffsetsPx) {
            const base = measureBossClusterSub(weaponId, null, level, false, aimOffsetPx, undefined, clusterCfg);
            baseSamples.set(aimOffsetPx, base);
            if (base.bossSub > peakBaseBoss) peakBaseBoss = base.bossSub;
          }
          expect(peakBaseBoss, `${clusterCfg.label} base ${weaponId} Lv${level} peak boss hit`).toBeGreaterThan(0);

          for (const evoId of evos) {
            let peakEvoBoss = 0;
            for (const aimOffsetPx of clusterCfg.aimOffsetsPx) {
              const base = baseSamples.get(aimOffsetPx)!;
              const maxed = measureBossClusterSub(weaponId, evoId, level, true, aimOffsetPx, undefined, clusterCfg);
              if (maxed.bossSub > peakEvoBoss) peakEvoBoss = maxed.bossSub;

              if (base.bossSub >= peakBaseBoss * 0.5) {
                const bossRatio = maxed.bossSub / base.bossSub;
                if (bossRatio > 1.25) {
                  violations.push(
                    `boss ${weaponId}+${evoId ?? 'base'} Lv${level} aim=${aimOffsetPx}px ratio=${bossRatio.toFixed(4)} (${maxed.bossSub}/${base.bossSub})`,
                  );
                }
              }

              // P0-4 Tightened Sweep: at EVERY sampled aim offset (boss AND escort-facing),
              // compare total cluster delivered damage `(boss + escorts)` directly against
              // SAME-POSITION base weapon delivered damage whenever `base.totalSub > 0`!
              if (base.totalSub > 0) {
                const totalRatio = maxed.totalSub / base.totalSub;
                if (totalRatio > 1.25) {
                  violations.push(
                    `total ${weaponId}+${evoId ?? 'base'} Lv${level} aim=${aimOffsetPx}px ratio=${totalRatio.toFixed(4)} (${maxed.totalSub}/${base.totalSub})`,
                  );
                }
              }
            }
            const peakRatio = peakEvoBoss / peakBaseBoss;
            if (peakRatio > 1.25) {
              violations.push(
                `peak ${weaponId}+${evoId ?? 'base'} Lv${level} ratio=${peakRatio.toFixed(4)} (${peakEvoBoss}/${peakBaseBoss})`,
              );
            }
          }
        }
      }
      expect(violations, `${clusterCfg.label} cluster DPS violations`).toEqual([]);
    }, 60_000);
  }

  it('WT4-Rem P0-1: evol_beam_pierce stays strictly inside [0.80x, 1.25x] single-target and 2-escort column multi-target (unmastered & maxed)', () => {
    const s5Cfg = BOSS_CLUSTER_CONFIGS.find((c) => c.bossId === 'boss_s5_cryo_carrier')!;
    const s6Ph1Cfg = BOSS_CLUSTER_CONFIGS.find((c) => c.bossId === 'boss_s6_otakebi' && c.phaseIndex === 0)!;
    for (const level of LEVELS) {
      const baseSingle = measureDistanceSweepSub('wpn_beam', null, level, 144, false);
      const railSingleBase = measureDistanceSweepSub('wpn_beam', 'evol_beam_pierce', level, 144, false);
      const railSingleMax = measureDistanceSweepSub('wpn_beam', 'evol_beam_pierce', level, 144, true);
      expect(railSingleBase / baseSingle).toBeGreaterThanOrEqual(0.8);
      expect(railSingleBase / baseSingle).toBeLessThanOrEqual(1.25);
      expect(railSingleMax / baseSingle).toBeGreaterThanOrEqual(0.8);
      expect(railSingleMax / baseSingle).toBeLessThanOrEqual(1.25);

      for (const [cfg, aimPx] of [
        [s5Cfg, 34],
        [s6Ph1Cfg, 52],
      ] as const) {
        const baseCol = measureBossClusterSub('wpn_beam', null, level, false, aimPx, undefined, cfg);
        const railColBase = measureBossClusterSub('wpn_beam', 'evol_beam_pierce', level, false, aimPx, undefined, cfg);
        const railColMax = measureBossClusterSub('wpn_beam', 'evol_beam_pierce', level, true, aimPx, undefined, cfg);
        expect(railColBase.bossSub, `${cfg.label} Lv${level} pierces through escorts to hit boss`).toBeGreaterThan(0);
        expect(railColBase.totalSub / baseCol.totalSub).toBeGreaterThanOrEqual(0.8);
        expect(railColBase.totalSub / baseCol.totalSub).toBeLessThanOrEqual(1.25);
        expect(railColMax.totalSub / baseCol.totalSub).toBeGreaterThanOrEqual(0.8);
        expect(railColMax.totalSub / baseCol.totalSub).toBeLessThanOrEqual(1.25);
      }
    }
  });

  it('Prototype Flank Turrets and Prototype Micro-Missiles add strictly 0 boss-part DPS across S1–S6 boss clusters', () => {
    for (const clusterCfg of BOSS_CLUSTER_CONFIGS) {
      const aimX =
        clusterCfg.bossId === 'boss_s4_twin_leviathan'
          ? -34
          : clusterCfg.bossId === 'boss_s6_otakebi' && clusterCfg.phaseIndex === 0
            ? 52
            : clusterCfg.bossId === 'boss_s6_otakebi' && clusterCfg.phaseIndex === 1
              ? 26
              : 0;
      const baseSub = measureBossClusterSub('wpn_beam', 'evol_beam_arc', 4, true, aimX, undefined, clusterCfg).bossSub;
      const withFlank = measureBossClusterSub(
        'wpn_beam',
        'evol_beam_arc',
        4,
        true,
        aimX,
        { moduleId: 'mod_wing_flank_turrets', tier: 'prototype' },
        clusterCfg,
      ).bossSub;
      const withMissiles = measureBossClusterSub(
        'wpn_beam',
        'evol_beam_arc',
        4,
        true,
        aimX,
        { moduleId: 'mod_wing_micro_missile', tier: 'prototype' },
        clusterCfg,
      ).bossSub;
      expect(withFlank, `${clusterCfg.label} flank turrets`).toBe(baseSub);
      expect(withMissiles, `${clusterCfg.label} micro-missiles`).toBe(baseSub);
    }
  });
});
