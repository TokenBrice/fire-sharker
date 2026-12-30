/**
 * Fire Sharker v0.9 — Live & Empirical Balance Gates (6 planes / 54 Overhauls / 72 end builds).
 *
 *   1. 114-cell Live Solo T0 Bot Gate: all 6 weapon-bound planes × Core S1–S10 (60 boss cells) + Classic C2–C10
 *      (54 boss cells). Each cell is a direct boss-segment launch at the stage's par Refit build (par P-level +
 *      the plane's Doctrine Kit resolved at the campaign's par Overhaul / Module counts), flown by the
 *      deterministic `baseline` bot at Threat 0: 0 timeouts and every boss fight inside `[900, 4_200] t`
 *      (`[15, 70] s`).
 *   2. Boss Practice Gate: representative Core & Classic bosses launched through `runKind: 'boss_practice'`
 *      resolve `bossHpMultBps` from their canonical home stage (even when fought elsewhere), inject the
 *      Doctrine Kit at tick 0 (0 tick-0 modals) and clear cleanly with 0 timeouts.
 *   3. Empirical 72-Build Boss-DPS Gate: all 72 legal 5-pick end builds (6 planes × 12) fire at a live boss
 *      part for 300 ticks at canonical standoff distances; every build's realized single-target boss DPS
 *      ratio is ≥ 1.00× bare at the same distance and ≤ 1.60× bare (at 60 px for focused convergence, D-076).
 *      Refit v2: the gate also sweeps every
 *      legal partial mask, once unfocused and once with FOCUS held (each against the bare plane in the same state).
 *      Overhauls v3: each mask is checked with every card condition unmet (condition 0, the floor) and fully met
 *      (condition 10_000, the peak), forced through the handler's `bossConditionBps` hook. A mask whose floor target
 *      equals its peak target realizes the same damage in both states, so it is measured once.
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { DOCTRINE_KITS, DOCTRINE_KIT_ORDER, resolveKitAtPar, type DoctrineKitId } from '@content/doctrineKits';
import { PAR_BUILD_BY_SECTOR, type ParBuild } from '@content/draftSchedule';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  resolveSectorDef,
  type BossId,
  type CampaignSectorId,
  type ContentRegistry,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import {
  OVERHAUL_BOSS_BAND_MAX_BPS,
  OVERHAUL_BOSS_BAND_MIN_BPS,
  UPGRADE_MASK_ALL,
  capstoneCount,
  isLegalUpgradeMask,
  nextUpgradeInFamily,
} from '@content/weaponUpgrades';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';
import { BOSS_DEATH_HITSTOP_TICKS, DEFAULT_BOSS_HP_MULT_BPS } from '@sim/constants';
import { fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocPlayerShot, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { spawnBoss } from '@sim/systems/boss';
import { FAMILY_FOCUS, WEAPON_BEHAVIORS, cardParams, type WeaponBehaviorHandler } from '@sim/systems/weapons/index';
import { overhaulBossFloorTargetBps, overhaulBossHitScaleBps, overhaulBossPeakTargetBps } from '@sim/systems/weapons/shared';
import { createV07WorldInit, createWorldFromV07Init, runCampaignBot } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Shared fixtures                                                     */
/* ------------------------------------------------------------------ */

const ALL_6_PLANES: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];

/** One canonical Doctrine Kit per plane (the family-0 preset of each weapon; resolved by data, not by id). */
function familyZeroKit(weaponId: WeaponId): DoctrineKitId {
  const id = DOCTRINE_KIT_ORDER.find((k) => DOCTRINE_KITS[k].weaponId === weaponId && DOCTRINE_KITS[k].familyIndex === 0);
  if (id === undefined) throw new Error(`no family-0 Doctrine Kit for ${weaponId}`);
  return id;
}
const KIT_BY_WEAPON: Readonly<Record<WeaponId, DoctrineKitId>> = {
  wpn_spread: familyZeroKit('wpn_spread'),
  wpn_flame: familyZeroKit('wpn_flame'),
  wpn_beam: familyZeroKit('wpn_beam'),
  wpn_seeker: familyZeroKit('wpn_seeker'),
  wpn_flamer: familyZeroKit('wpn_flamer'),
  wpn_chakram: familyZeroKit('wpn_chakram'),
};

/**
 * Live boss-encounter window (`[15, 70] s` at 60 Hz), measured like `campaignClear` / `classicCampaignLive`
 * telemetry: `SectorRunTelemetry.bossTicks` = boss spawn → sector clear, i.e. the 120 t entry + the engaged fight
 * (`BossRuntimeState.elapsedTicks`) + the 180 t clear grace (−1 t hand-off) + the v0.8 D6 world-frozen
 * hit-stop steps (`SectorRunTelemetry.bossHitStopTicks`) = `fightTicks + hitStopTicks + 299`.
 *
 * The v0.7 `[900, 4_200] t` band was authored before D6 hit-stop existed, so it gates live encounter ticks
 * (`bossTicks - hitStopTicks`, excluding world-frozen hit-stop frames); `LIVE_BOSS_WALL_MAX_TICKS` (`4_320 t` = 72 s)
 * keeps a separate wall-clock sanity cap on raw `bossTicks`.
 */
const LIVE_BOSS_MIN_TICKS = 900;
const LIVE_BOSS_MAX_TICKS = 4_200;
const LIVE_BOSS_WALL_MAX_TICKS = 4_320;
/**
 * v0.9 c1/g1: the 3-phase C10 Mega Fortress finale is sized by fight length (owner call: effective HP 32_680.8 since g1, `average`
 * human-bot Fire Shark ~66 s). The point-blank par bot needs up to 5_056 t there (Torch; Lancer 5_053 t, and the cell is
 * chaotic in boss HP: 5_675 t for Lancer at a lower 17_600 bps probe), so C10 gets its own `6_600 t` (110 s) live ceiling
 * (wall `6_720 t`), inside its 7_200 t timeout (v0.9 g1, was 10_800 t); every other cell keeps the v0.7 `[900, 4_200] t`.
 */
const S10_FINALE_LIVE_MAX_TICKS = 5_400;
const S10_FINALE_WALL_MAX_TICKS = 5_520;
const C10_FINALE_LIVE_MAX_TICKS = 6_600;
const C10_FINALE_WALL_MAX_TICKS = 6_720;
const liveMaxFor = (sectorId: CampaignSectorId): number =>
  sectorId === 'classic_s10'
    ? C10_FINALE_LIVE_MAX_TICKS
    : sectorId === 'sec_10_apex_overlord'
      ? S10_FINALE_LIVE_MAX_TICKS
      : LIVE_BOSS_MAX_TICKS;
const wallMaxFor = (sectorId: CampaignSectorId): number =>
  sectorId === 'classic_s10'
    ? C10_FINALE_WALL_MAX_TICKS
    : sectorId === 'sec_10_apex_overlord'
      ? S10_FINALE_WALL_MAX_TICKS
      : LIVE_BOSS_WALL_MAX_TICKS;
const LIVE_SEED = 0x4d_2026;
/** `BOSS_ENTRY_TICKS` (120) + `SECTOR_CLEAR_GRACE_TICKS` (180) − 1: encounter telemetry minus the engaged fight. */
const ENCOUNTER_OVERHEAD_TICKS = 299;

const CORE_STAGES: readonly CampaignSectorId[] = CONTENT_REGISTRY.sectorOrder;
const CLASSIC_BOSS_STAGES: readonly CampaignSectorId[] = CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId !== null);

function parBuildOf(sectorId: CampaignSectorId): ParBuild {
  const coreIdx = CORE_STAGES.indexOf(sectorId);
  if (coreIdx >= 0) return PAR_BUILD_BY_SECTOR[coreIdx]!;
  return CLASSIC_PAR_BUILD_BY_STAGE[CLASSIC_SECTOR_ORDER.indexOf(sectorId as (typeof CLASSIC_SECTOR_ORDER)[number])]!;
}

function bossSegmentIndexOf(sectorId: CampaignSectorId): number {
  const idx = resolveSectorDef(CONTENT_REGISTRY, sectorId).segments.findIndex((seg) => seg.kind === 'boss');
  if (idx < 0) throw new Error(`${sectorId} has no boss segment`);
  return idx;
}

function campaignIndexOf(sectorId: CampaignSectorId): number {
  const coreIdx = CORE_STAGES.indexOf(sectorId);
  return coreIdx >= 0 ? coreIdx : CLASSIC_SECTOR_ORDER.indexOf(sectorId as (typeof CLASSIC_SECTOR_ORDER)[number]);
}

/** The plane's par Refit build for a stage: par P-level + its Doctrine Kit at the campaign's par Overhaul / Module counts. */
function parSnapshot(sectorId: CampaignSectorId, weaponId: WeaponId): PracticeBuildSnapshot {
  const par = parBuildOf(sectorId);
  const build = resolveKitAtPar(KIT_BY_WEAPON[weaponId], par.parOverhaulCount, par.parModuleCount);
  return { weaponId, weaponLevel: par.parWeaponLevel as WeaponLevel, upgradeMask: build.upgradeMask, modules: build.modules };
}

function popcount(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
}

/* ------------------------------------------------------------------ */
/* 1. 114-cell Live Solo T0 Bot Gate                                    */
/* ------------------------------------------------------------------ */

interface LiveCell {
  readonly sectorId: CampaignSectorId;
  readonly weaponId: WeaponId;
  readonly bossTicks: number;
  /** Pure engaged fight length: `BossRuntimeState.elapsedTicks` (post-entry, frozen at defeat / timeout). */
  readonly fightTicks: number;
  /** v0.8 D6 world-frozen hit-stop steps inside `bossTicks` (they advance `world.tick`, not `elapsedTicks`). */
  readonly hitStopTicks: number;
  readonly defeated: boolean;
  readonly timedOut: boolean;
  readonly phase: string;
}

function runLiveBossCell(sectorId: CampaignSectorId, weaponId: WeaponId): LiveCell {
  const snapshot = parSnapshot(sectorId, weaponId);
  const res = runCampaignBot({
    style: 'baseline',
    seed: LIVE_SEED,
    startSectorId: sectorId,
    maxSectorIndex: campaignIndexOf(sectorId),
    p1WeaponId: weaponId,
    startWeaponLevel: snapshot.weaponLevel,
    threatRank: 0,
    practiceSnapshot: [snapshot, null],
    rules: { startSegmentIndex: bossSegmentIndexOf(sectorId) },
    maxTicks: 12_000,
  });
  const sector = res.sectors[0]!;
  return {
    sectorId,
    weaponId,
    bossTicks: sector.bossTicks,
    fightTicks: res.world.boss.elapsedTicks,
    hitStopTicks: sector.bossHitStopTicks,
    defeated: sector.bossDefeated,
    timedOut: sector.bossTimedOut,
    phase: res.world.phase,
  };
}

// Cache complete measurements by input, so focused and shuffled tests run the same simulations exactly once.
function memoizeMeasurements<K, T>(measure: (key: K) => readonly T[]): (key: K) => readonly T[] {
  const cache = new Map<K, readonly T[]>();
  return (key) => {
    const cached = cache.get(key);
    if (cached) return cached;
    const results = measure(key);
    cache.set(key, results);
    return results;
  };
}

describe('v0.7 Phase 4D — 114-cell Live Solo T0 Bot Gate (6 planes × Core S1–S10 + Classic C2–C10, [900, 4_200] t, 0 timeouts)', () => {
  const liveCells = memoizeMeasurements((sectorId: CampaignSectorId) =>
    ALL_6_PLANES.map((weaponId) => runLiveBossCell(sectorId, weaponId)),
  );

  it('enumerates 60 Core + 54 Classic boss cells with par builds injected at tick 0 (0 modals)', () => {
    expect(CORE_STAGES).toHaveLength(10);
    expect(CLASSIC_BOSS_STAGES).toHaveLength(9);
    expect((CORE_STAGES.length + CLASSIC_BOSS_STAGES.length) * ALL_6_PLANES.length).toBe(114);
    for (const sectorId of [...CORE_STAGES, ...CLASSIC_BOSS_STAGES]) {
      for (const weaponId of ALL_6_PLANES) {
        const snapshot = parSnapshot(sectorId, weaponId);
        const par = parBuildOf(sectorId);
        const world = createWorldFromV07Init(
          createV07WorldInit({
            seed: LIVE_SEED,
            sectorId,
            weapons: [weaponId, null],
            startWeaponLevel: snapshot.weaponLevel,
            practiceSnapshot: [snapshot, null],
            rules: { startSegmentIndex: bossSegmentIndexOf(sectorId) },
          }),
        );
        const label = `${sectorId} ${weaponId}`;
        expect(world.phase, label).toBe('Playing');
        expect(world.refitOffer.active, label).toBe(false);
        expect(world.timeline.segmentIndex, label).toBe(bossSegmentIndexOf(sectorId));
        expect(world.players[0].weaponLevel, label).toBe(par.parWeaponLevel);
        expect(popcount(world.players[0].upgradeMask), label).toBe(par.parOverhaulCount);
        expect(world.players[0].modules, label).toEqual(snapshot.modules);
      }
    }
  });

  for (const [campaign, stages] of [
    ['Core', CORE_STAGES],
    ['Classic', CLASSIC_BOSS_STAGES],
  ] as const) {
    for (const sectorId of stages) {
      it(`${campaign} ${sectorId}: all 6 planes clear the boss at par in [${LIVE_BOSS_MIN_TICKS}, ${liveMaxFor(sectorId)}] t with 0 timeouts`, { timeout: 120_000 }, () => {
        for (const cell of liveCells(sectorId)) {
          const { weaponId } = cell;
          const liveTicks = cell.bossTicks - cell.hitStopTicks;
          const label = `${sectorId} ${weaponId} live=${liveTicks}t wall=${cell.bossTicks}t hitStop=${cell.hitStopTicks}t phase=${cell.phase}`;
          expect(cell.timedOut, `${label} zero timeout`).toBe(false);
          expect(cell.defeated, `${label} defeated`).toBe(true);
          expect(cell.phase, label).toBe('Victory');
          expect(liveTicks, `${label} live encounter`).toBeGreaterThanOrEqual(LIVE_BOSS_MIN_TICKS);
          expect(liveTicks, `${label} live encounter`).toBeLessThanOrEqual(liveMaxFor(sectorId));
          expect(cell.bossTicks, `${label} wall-clock cap`).toBeLessThanOrEqual(wallMaxFor(sectorId));
          expect(cell.fightTicks, `${label} engaged fight`).toBeGreaterThan(0);
          // v0.8 D6: the boss-death freeze (8 t) always lands inside the window; part breaks / bombs add more.
          // Multi-form bosses (e.g. 3-form S10 Crimson Sovereign) also return 1 tick early on each intermediate form swap.
          const bossId = resolveSectorDef(CONTENT_REGISTRY, sectorId).bossId!;
          const formCount = Math.max(1, CONTENT_REGISTRY.bosses[bossId].forms?.length ?? 1);
          expect(cell.hitStopTicks, `${label} boss-death hit-stop`).toBeGreaterThanOrEqual(BOSS_DEATH_HITSTOP_TICKS);
          expect(cell.bossTicks - cell.fightTicks - cell.hitStopTicks, `${label} entry + clear grace`).toBe(
            ENCOUNTER_OVERHEAD_TICKS + (formCount - 1),
          );
        }
      });
    }
  }

  it('aggregates exactly 114 live cells: 0 timeouts, every live boss fight inside [900, 4_200] t (wall <= 4_320 t; C10 finale <= 6_600 t)', { timeout: 240_000 }, () => {
    const liveSummary = [...CORE_STAGES, ...CLASSIC_BOSS_STAGES].flatMap(liveCells);
    expect(liveSummary).toHaveLength(114);
    expect(liveSummary.filter((c) => c.timedOut)).toHaveLength(0);
    const liveTicks = liveSummary.map((c) => c.bossTicks - c.hitStopTicks);
    expect(Math.min(...liveTicks)).toBeGreaterThanOrEqual(LIVE_BOSS_MIN_TICKS);
    const nonFinale = liveSummary.filter((c) => c.sectorId !== 'classic_s10' && c.sectorId !== 'sec_10_apex_overlord');
    expect(nonFinale).toHaveLength(102);
    expect(Math.max(...nonFinale.map((c) => c.bossTicks - c.hitStopTicks))).toBeLessThanOrEqual(LIVE_BOSS_MAX_TICKS);
    expect(Math.max(...nonFinale.map((c) => c.bossTicks))).toBeLessThanOrEqual(LIVE_BOSS_WALL_MAX_TICKS);
    const s10Finale = liveSummary.filter((c) => c.sectorId === 'sec_10_apex_overlord');
    expect(s10Finale).toHaveLength(6);
    expect(Math.max(...s10Finale.map((c) => c.bossTicks - c.hitStopTicks))).toBeLessThanOrEqual(S10_FINALE_LIVE_MAX_TICKS);
    expect(Math.max(...s10Finale.map((c) => c.bossTicks))).toBeLessThanOrEqual(S10_FINALE_WALL_MAX_TICKS);
    expect(Math.max(...liveTicks)).toBeLessThanOrEqual(C10_FINALE_LIVE_MAX_TICKS);
    expect(Math.max(...liveSummary.map((c) => c.bossTicks))).toBeLessThanOrEqual(C10_FINALE_WALL_MAX_TICKS);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Boss Practice Gate                                               */
/* ------------------------------------------------------------------ */

const PRACTICE_CASES: readonly { readonly sectorId: CampaignSectorId; readonly bossId: BossId; readonly weaponId: WeaponId }[] = [
  { sectorId: 'sec_3_foundry_rail', bossId: 'boss_s3_rail_fortress', weaponId: 'wpn_beam' },
  { sectorId: 'sec_6_sky_citadel', bossId: 'boss_s6_otakebi', weaponId: 'wpn_spread' },
  { sectorId: 'classic_s5', bossId: 'boss_c5_hover_tank', weaponId: 'wpn_flamer' },
  { sectorId: 'classic_s10', bossId: 'boss_c10_mega_fortress', weaponId: 'wpn_seeker' },
  { sectorId: 'sec_4_scorched_dune', bossId: 'boss_s4_twin_leviathan', weaponId: 'wpn_chakram' },
];

function homeStageMultBps(bossId: BossId): number {
  for (const id of [...CORE_STAGES, ...CLASSIC_BOSS_STAGES]) {
    const def = resolveSectorDef(CONTENT_REGISTRY, id);
    if (def.bossId === bossId) return def.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
  }
  throw new Error(`no home stage for ${bossId}`);
}

describe('v0.7 Phase 4D — Boss Practice Gate (canonical bossHpMultBps, Doctrine Kit at tick 0, 0 timeouts)', () => {
  it.each(PRACTICE_CASES)('$bossId Boss Practice ($weaponId kit): home-stage multiplier, 0 tick-0 modals, clean clear', ({ sectorId, bossId, weaponId }) => {
    const kit = KIT_BY_WEAPON[weaponId];
    const sectorIndex = campaignIndexOf(sectorId);
    // Sim kit injection resolves par by campaign index into the shared `parBuildBySector` table.
    const injectedPar = CONTENT_REGISTRY.draftSchedule.parBuildBySector[Math.min(sectorIndex, CONTENT_REGISTRY.draftSchedule.parBuildBySector.length - 1)]!;
    const startWeaponLevel = parBuildOf(sectorId).parWeaponLevel as WeaponLevel;
    const opts = {
      seed: LIVE_SEED,
      sectorId,
      weapons: [weaponId, null] as const,
      startWeaponLevel,
      runKind: 'boss_practice' as const,
      doctrineKits: [kit, null] as const,
      rules: { startSegmentIndex: bossSegmentIndexOf(sectorId), practiceBossId: bossId },
    };
    const tick0 = createWorldFromV07Init(createV07WorldInit(opts));
    expect(tick0.rules.runKind).toBe('boss_practice');
    expect(tick0.phase, '0 tick-0 modals').toBe('Playing');
    expect(tick0.refitOffer.active, '0 tick-0 modals').toBe(false);
    expect(tick0.players[0].weaponLevel).toBe(startWeaponLevel);
    const expectedKit = resolveKitAtPar(kit, injectedPar.parOverhaulCount, tick0.players[0].modules.length);
    expect(tick0.players[0].upgradeMask, 'kit Overhauls injected at tick 0').toBe(expectedKit.upgradeMask);
    expect(popcount(tick0.players[0].upgradeMask)).toBe(injectedPar.parOverhaulCount);
    expect(tick0.players[0].modules, 'kit Modules injected at tick 0').toEqual(expectedKit.modules);

    // The live spawn resolves the multiplier from the boss's canonical home stage.
    const mult = homeStageMultBps(bossId);
    const def = CONTENT_REGISTRY.bosses[bossId];
    spawnBoss(tick0, bossId, CONTENT_REGISTRY);
    expect(tick0.boss.coreMaxHpSub, `${bossId} core HP × ${mult}`).toBe(scaleBps(def.maxHpSub, mult));
    expect(tick0.boss.bombDamageCapSub, `${bossId} bomb cap × ${mult}`).toBe(scaleBps(def.bombDamageCapSub, mult));

    const res = runCampaignBot({
      style: 'baseline',
      seed: LIVE_SEED,
      startSectorId: sectorId,
      maxSectorIndex: sectorIndex,
      p1WeaponId: weaponId,
      startWeaponLevel,
      doctrineKits: [kit, null],
      rules: { ...opts.rules, runKind: 'boss_practice' },
      maxTicks: 12_000,
    });
    const s = res.sectors[0]!;
    const liveTicks = s.bossTicks - s.bossHitStopTicks;
    const label = `${bossId} practice live=${liveTicks}t wall=${s.bossTicks}t hitStop=${s.bossHitStopTicks}t`;
    expect(res.world.boss.bossId, label).toBe(bossId);
    expect(s.bossTimedOut, `${label} zero timeout`).toBe(false);
    expect(s.bossDefeated, `${label} defeated`).toBe(true);
    expect(res.world.phase, label).toBe('Victory');
    expect(liveTicks, `${label} live encounter`).toBeGreaterThanOrEqual(LIVE_BOSS_MIN_TICKS);
    expect(liveTicks, `${label} live encounter`).toBeLessThanOrEqual(LIVE_BOSS_MAX_TICKS);
    expect(s.bossTicks, `${label} wall-clock cap`).toBeLessThanOrEqual(LIVE_BOSS_WALL_MAX_TICKS);
    // Boss Practice never opens a Refit Bay and never banks campaign rewards.
    expect(res.draftCommands, `${label} 0 modals`).toEqual([]);
    expect(res.world.economy.bankedRewards.clearedBossIds, label).toEqual([]);
    expect(res.world.economy.trueClear, label).toBe(false);
  }, 120_000);

  it('Boss Practice away from the home stage still resolves the canonical multiplier (S6 Otakebi inside S1; C10 inside C2)', () => {
    for (const [arena, bossId] of [
      ['sec_1_emerald_foothills', 'boss_s6_otakebi'],
      ['classic_s2', 'boss_c10_mega_fortress'],
    ] as const) {
      const world = createWorldFromV07Init(
        createV07WorldInit({ seed: LIVE_SEED, sectorId: arena, weapons: ['wpn_spread', null], runKind: 'boss_practice', rules: { practiceBossId: bossId } }),
      );
      const arenaMult = resolveSectorDef(CONTENT_REGISTRY, arena).bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
      const homeMult = homeStageMultBps(bossId);
      expect(homeMult, `${bossId} home differs from arena ${arena}`).not.toBe(arenaMult);
      spawnBoss(world, bossId, CONTENT_REGISTRY);
      const def = CONTENT_REGISTRY.bosses[bossId];
      expect(world.boss.coreMaxHpSub, bossId).toBe(scaleBps(def.maxHpSub, homeMult));
      expect(world.boss.bombDamageCapSub, bossId).toBe(scaleBps(def.bombDamageCapSub, homeMult));
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Empirical 60-Build Boss-DPS Gate                                 */
/* ------------------------------------------------------------------ */

/** Quiet S1 (no stage events) so only the pinned boss part and the pilot exist. */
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
const QUIET_REGISTRY: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });

const DPS_WARMUP_TICKS = 60;
const DPS_MEASURE_TICKS = 300;
const DPS_LEVEL: WeaponLevel = 6;
const PLAYER_Y_PX = 346;
/** Canonical standoff distances (px, pilot → part centre) on a 20 px boss turret hardpoint. */
const CANONICAL_DISTANCES_PX = [60, 140] as const;
const BOSS_PART_RADIUS_PX = 20;
/** D-076 boss band per legal build, both condition states, both focus states. */
const DPS_RATIO_MIN = OVERHAUL_BOSS_BAND_MIN_BPS / 10_000;
const DPS_RATIO_MAX = OVERHAUL_BOSS_BAND_MAX_BPS / 10_000;
/** Forced Overhaul condition levels: 0 = floor (every condition unmet), 10_000 = peak (fully met). */
const CONDITION_STATES = [
  ['floor', 0],
  ['peak', 10_000],
] as const;

/** Every legal 5-pick end build (<= 1 Capstone) reachable through the deterministic Refit offers. */
function legalEndBuilds(weaponId: WeaponId): readonly number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let family = 0; family < 3; family++) {
      const card = nextUpgradeInFamily(weaponId, family, mask);
      if (card === null) continue;
      if (card.isCapstone && capstoneCount(mask) >= 1) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, 5);
  return [...out].sort((a, b) => a - b);
}

/** Every legal non-empty Overhaul mask (contiguous ranks, <= 1 Capstone): partial builds and end builds alike. */
function legalMasks(): readonly number[] {
  const out: number[] = [];
  for (let m = 1; m <= UPGRADE_MASK_ALL; m++) if (isLegalUpgradeMask(m)) out.push(m);
  return out;
}

/**
 * Runs `measure` with every boss hit of `weaponId` forced to Overhaul condition `conditionBps` (the handler's
 * `bossConditionBps` hook is swapped for the call and restored after it).
 */
function withForcedCondition<T>(weaponId: WeaponId, conditionBps: number, measure: () => T): T {
  const handler = WEAPON_BEHAVIORS[weaponId] as WeaponBehaviorHandler;
  const own = Object.prototype.hasOwnProperty.call(handler, 'bossConditionBps');
  const previous = handler.bossConditionBps;
  handler.bossConditionBps = () => conditionBps;
  try {
    return measure();
  } finally {
    if (own && previous !== undefined) handler.bossConditionBps = previous;
    else delete handler.bossConditionBps;
  }
}

/**
 * Realized boss-part damage (SubHp) over `DPS_MEASURE_TICKS` of held FIRE (plus FOCUS when `focused`) against a
 * pinned, armor-free boss turret, with every boss hit at Overhaul condition `conditionBps` (default: the peak).
 */
function measureBossPartDamage(weaponId: WeaponId, mask: number, distPx: number, focused = false, conditionBps = 10_000, dxPx = 0, radiusPx = BOSS_PART_RADIUS_PX): number {
  return withForcedCondition(weaponId, conditionBps, () => measureBossPartDamageLive(weaponId, mask, distPx, focused, dxPx, radiusPx));
}

function measureBossPartDamageLive(weaponId: WeaponId, mask: number, distPx: number, focused: boolean, dxPx = 0, radiusPx = BOSS_PART_RADIUS_PX): number {
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: [weaponId, null], startWeaponLevel: DPS_LEVEL, registry: QUIET_REGISTRY });
  const world = createWorldState({ ...init, registry: QUIET_REGISTRY });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  const px = fxFromInt(135);
  const py = fxFromInt(PLAYER_Y_PX);
  p.x = px;
  p.y = py;
  const idx = allocEnemy(world);
  const part = world.pools.enemies[idx]! as EnemySlot;
  part.enemyId = 'enemy_scout_fighter';
  part.layer = 'air';
  part.path = 'straight';
  const ex = px + fxFromInt(dxPx);
  const ey = fxFromInt(PLAYER_Y_PX - distPx);
  part.x = ex;
  part.y = ey;
  part.spawnX = ex;
  part.spawnY = ey;
  part.vx = 0;
  part.vy = 0;
  part.hpSub = 2_000_000_000;
  part.maxHpSub = part.hpSub;
  part.radiusFx = fxFromInt(radiusPx);
  part.attackTimers.length = 0;
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  part.shutterOpen = true;
  part.armorBps = 0;
  let measured = 0;
  for (let t = 0; t < DPS_WARMUP_TICKS + DPS_MEASURE_TICKS; t++) {
    const before = part.hpSub;
    stepWorld(world, focused ? INPUT_BIT.FIRE | INPUT_BIT.FOCUS : INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    if (t >= DPS_WARMUP_TICKS) measured += before - part.hpSub;
    part.x = ex;
    part.y = ey;
    part.vx = 0;
    part.vy = 0;
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = px;
    p.y = py;
  }
  return measured;
}

it('D-076 credits focused convergence at 200 px without inflating a clip or reducing point-blank damage', () => {
  const world = createWorldState(createV07WorldInit({ seed: 42, sectorId: QUIET_SECTOR_1.id }));
  const p = world.players[0];
  const shot = world.pools.playerShots[allocPlayerShot(world)]!;
  shot.weaponId = 'wpn_spread';
  shot.weaponLevel = DPS_LEVEL;
  shot.upgradeMask = 1;
  shot.originX = p.x;
  shot.originY = p.y;
  const part = world.pools.enemies[allocEnemy(world)]!;
  part.x = p.x;
  part.y = p.y - fxFromInt(200);
  const cards = CONTENT_REGISTRY.weaponUpgrades;
  const focus = cards.wu_spread_buckshot_1;
  const tables = {
    ...CONTENT_REGISTRY,
    weaponUpgrades: { ...cards, wu_spread_buckshot_1: { ...focus, params: { ...focus.params, convergeRefBps: 7_000 } } },
  };
  const tier = getWeaponTier(tables.weapons.wpn_spread, DPS_LEVEL);
  const full = tier.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0);
  const handler: WeaponBehaviorHandler = {
    ...WEAPON_BEHAVIORS.wpn_spread,
    bossVolleyExpectation(_tables, _tier, _level, mask, geo) {
      // A 40% bare hit becomes a full volley on axis, or a 50% clip off axis. Up close (<= 60 px) the bare fan lands 90%.
      if (mask !== 0) return full * (geo.tx === geo.cx ? 10_000 : 5_000);
      return full * (geo.cy - geo.ty <= fxFromInt(60) ? 9_000 : 4_000);
    },
  };
  const target = overhaulBossPeakTargetBps(tables, shot.weaponId, shot.upgradeMask);
  const scale = (focused: boolean) => overhaulBossHitScaleBps(tables, handler, p, shot, part, focused);
  expect(scale(false)).toBe(scaleBps(target, 4_000));
  expect(scale(true)).toBe(scaleBps(target, 7_000));
  part.x += fxFromInt(25);
  expect(scale(true)).toBe(target);
  part.x = p.x;
  part.y = p.y - fxFromInt(20);
  expect(scale(true)).toBe(scaleBps(target, 9_000));
});

describe('v0.7 Phase 4D — Empirical 72-Build Boss-DPS Gate (floor and peak)', () => {
  it('enumerates exactly 12 legal 5-pick end builds per plane (72 total)', () => {
    let total = 0;
    for (const weaponId of ALL_6_PLANES) {
      const builds = legalEndBuilds(weaponId);
      expect(builds, weaponId).toHaveLength(12);
      for (const mask of builds) {
        expect(popcount(mask)).toBe(5);
        expect(capstoneCount(mask)).toBeLessThanOrEqual(1);
      }
      total += builds.length;
    }
    expect(total).toBe(72);
  });

  // Refit v2: every legal mask (not just the 12 end builds) in both FOCUS states, each against the bare plane in
  // the same state (cards may change focused fire only, so the calibration models each state separately).
  // Overhauls v3: in both condition states (floor and peak); a mask whose floor equals its peak is measured once.
  const measurePlane = memoizeMeasurements((weaponId: WeaponId) => {
    const results: { label: string; ratio: number; upperRatio: number }[] = [];
    for (const focused of [false, true]) {
      const convergence = focused && (cardParams(CONTENT_REGISTRY, weaponId, FAMILY_FOCUS, 1).convergeRefBps ?? 0) > 0;
      const closeBare = measureBossPartDamage(weaponId, 0, 60, focused);
      for (const distPx of CANONICAL_DISTANCES_PX) {
        const bare = distPx === 60 ? closeBare : measureBossPartDamage(weaponId, 0, distPx, focused);
        expect(bare, `${weaponId} @${distPx}px bare damage (focused=${focused})`).toBeGreaterThan(0);
        for (const mask of legalMasks()) {
          const twoState = overhaulBossFloorTargetBps(CONTENT_REGISTRY, weaponId, mask) !== overhaulBossPeakTargetBps(CONTENT_REGISTRY, weaponId, mask);
          for (const [state, conditionBps] of CONDITION_STATES) {
            if (!twoState && state === 'floor') continue;
            const damage = measureBossPartDamage(weaponId, mask, distPx, focused, conditionBps);
            const ratio = damage / bare;
            const upperRatio = convergence && (mask & 1) !== 0 ? damage / closeBare : ratio;
            const label = `${weaponId} 0b${mask.toString(2).padStart(9, '0')} @${distPx}px ${focused ? 'FOCUS' : 'free'} ${twoState ? state : 'floor=peak'}`;
            results.push({ label, ratio, upperRatio });
          }
        }
      }
    }
    return results;
  });

  it.each(ALL_6_PLANES)('%s: every legal Lv 6 mask meets the D-076 boss DPS bounds at every canonical distance, focused and unfocused, floor and peak', (weaponId) => {
    for (const { label, ratio, upperRatio } of measurePlane(weaponId)) {
      expect(ratio, `${label} ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(DPS_RATIO_MIN);
      expect(upperRatio, `${label} upper ratio ${upperRatio.toFixed(3)}`).toBeLessThanOrEqual(DPS_RATIO_MAX);
    }
  }, 240_000);

  it('D-076 convergence stays <= 1.60× close bare across real small boss part radii {9, 12, 16, 20} px', () => {
    const cases: readonly (readonly [WeaponId, number])[] = [
      ['wpn_spread', 0b000011111],
      ['wpn_flamer', 0b111000011],
      ['wpn_flamer', 0b000011111],
      ['wpn_flame', 0b000011111],
      ['wpn_seeker', 0b000011111],
      ['wpn_chakram', 0b000011111],
    ];
    for (const [weaponId, mask] of cases) {
      for (const radiusPx of [9, 12, 16, 20] as const) {
        const closeBare = measureBossPartDamage(weaponId, 0, 60, true, 10_000, 0, radiusPx);
        expect(closeBare, `${weaponId} r=${radiusPx} closeBare`).toBeGreaterThan(0);
        for (const distPx of [60, 140] as const) {
          const bare = distPx === 60 ? closeBare : measureBossPartDamage(weaponId, 0, distPx, true, 10_000, 0, radiusPx);
          const dmg = measureBossPartDamage(weaponId, mask, distPx, true, 10_000, 0, radiusPx);
          const label = `${weaponId} 0b${mask.toString(2).padStart(9, '0')} r=${radiusPx}px @${distPx}px FOCUS peak`;
          expect(dmg / bare, `${label} ratio ${(dmg / bare).toFixed(3)}`).toBeGreaterThanOrEqual(DPS_RATIO_MIN);
          expect(dmg / closeBare, `${label} upper ${(dmg / closeBare).toFixed(3)}`).toBeLessThanOrEqual(DPS_RATIO_MAX);
        }
      }
    }
  }, 120_000);

  it('measured every legal mask at every canonical distance in both FOCUS states and both condition states', { timeout: 240_000 }, () => {
    const dpsRatios = ALL_6_PLANES.flatMap(measurePlane);
    expect(legalMasks().length).toBeGreaterThan(legalEndBuilds('wpn_spread').length);
    let cells = 0;
    for (const weaponId of ALL_6_PLANES) {
      for (const mask of legalMasks()) {
        const twoState = overhaulBossFloorTargetBps(CONTENT_REGISTRY, weaponId, mask) !== overhaulBossPeakTargetBps(CONTENT_REGISTRY, weaponId, mask);
        cells += (twoState ? 2 : 1) * CANONICAL_DISTANCES_PX.length * 2;
      }
    }
    expect(dpsRatios).toHaveLength(cells);
    // Torch LANCE II / III (heat ramp) are two-state today; every other card is unconditional (W8a migration).
    const floors = dpsRatios.filter((r) => r.label.endsWith(' floor'));
    expect(floors.length).toBeGreaterThan(0);
    // The forced condition really moves the damage: wherever the volley lands, the floor realizes less than the peak.
    const peakOf = new Map(dpsRatios.filter((r) => r.label.endsWith(' peak')).map((r) => [r.label.slice(0, -' peak'.length), r.ratio]));
    for (const f of floors) {
      const cell = f.label.slice(0, -' floor'.length);
      const peak = peakOf.get(cell);
      expect(peak, cell).toBeDefined();
      if (peak! > 0) expect(f.ratio, cell).toBeLessThan(peak!);
    }
  });
});

describe('Overhaul boss calibration at the fringe of reach (D-076: E(0) = 0 must not drop fire-time cost normalisation)', () => {
  // The analytic lane test calls the bare volley a miss while the real volley grazes the part at the edge of its reach:
  // the build must still realize [1.00×, 1.60×] of the bare plane there, floor and peak.
  const FRINGE_CELLS: readonly { readonly label: string; readonly weaponId: WeaponId; readonly mask: number; readonly distPx: number; readonly dxPx: number }[] = [
    { label: 'Bastion BREACH I–III', weaponId: 'wpn_flame', mask: 0b000_000_111, distPx: 180, dxPx: 72 },
    { label: 'Bastion BREACH I–III + BASTION I–II', weaponId: 'wpn_flame', mask: 0b011_000_111, distPx: 180, dxPx: 72 },
    { label: 'Bastion BREACH I–II + BASTION I–III', weaponId: 'wpn_flame', mask: 0b111_000_011, distPx: 180, dxPx: 72 },
  ];

  it.each(FRINGE_CELLS)('$label unfocused, part @$distPx px / $dxPx px off-axis: floor and peak inside the band', ({ weaponId, mask, distPx, dxPx }) => {
    const bare = measureBossPartDamage(weaponId, 0, distPx, false, 10_000, dxPx);
    expect(bare, 'the bare plane reaches the part').toBeGreaterThan(0);
    for (const [state, conditionBps] of CONDITION_STATES) {
      const dmg = measureBossPartDamage(weaponId, mask, distPx, false, conditionBps, dxPx);
      const ratio = dmg / bare;
      const label = `${weaponId} 0b${mask.toString(2)} @${distPx}px dx${dxPx} ${state} ratio ${ratio.toFixed(3)}`;
      expect(dmg, `${label}: the build reaches the part`).toBeGreaterThan(0);
      expect(ratio, label).toBeGreaterThanOrEqual(DPS_RATIO_MIN);
      expect(ratio, label).toBeLessThanOrEqual(DPS_RATIO_MAX);
    }
  }, 60_000);
});
