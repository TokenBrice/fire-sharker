import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { resolveSectorDef, type CampaignSectorId, type WeaponId } from '@content/types';
import { BOSS_DEATH_HITSTOP_TICKS } from '@sim/constants';
import { popcount } from './bots/botMath';
import { runCampaignBot } from './bots/campaignBots';
import { parBuildForSector, parSnapshot } from './helpers/parBuild';
import { createV07WorldInit, createWorldFromV07Init } from './helpers/worldInit';
import {
  ALL_6_PLANES,
  CLASSIC_BOSS_STAGES,
  CORE_STAGES,
  LIVE_BOSS_MAX_TICKS,
  LIVE_BOSS_MIN_TICKS,
  LIVE_BOSS_WALL_MAX_TICKS,
  LIVE_SEED,
  bossSegmentIndexOf,
  campaignIndexOf,
} from './v07BalanceHarness';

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
/** `BOSS_ENTRY_TICKS` (120) + `SECTOR_CLEAR_GRACE_TICKS` (180) − 1: encounter telemetry minus the engaged fight. */
const ENCOUNTER_OVERHEAD_TICKS = 299;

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

// The per-stage and aggregate checks read the same immutable measurements, in either order.
const liveTest = it.extend('liveSummary', { scope: 'file' }, () =>
  Object.freeze([...CORE_STAGES, ...CLASSIC_BOSS_STAGES].flatMap((sectorId) =>
    ALL_6_PLANES.map((weaponId) => Object.freeze(runLiveBossCell(sectorId, weaponId))),
  )),
);

describe('v0.7 Phase 4D — 114-cell Live Solo T0 Bot Gate (6 planes × Core S1–S10 + Classic C2–C10, [900, 4_200] t, 0 timeouts)', () => {
  it('enumerates 60 Core + 54 Classic boss cells with par builds injected at tick 0 (0 modals)', () => {
    expect(CORE_STAGES).toHaveLength(10);
    expect(CLASSIC_BOSS_STAGES).toHaveLength(9);
    expect((CORE_STAGES.length + CLASSIC_BOSS_STAGES.length) * ALL_6_PLANES.length).toBe(114);
    for (const sectorId of [...CORE_STAGES, ...CLASSIC_BOSS_STAGES]) {
      for (const weaponId of ALL_6_PLANES) {
        const snapshot = parSnapshot(sectorId, weaponId);
        const par = parBuildForSector(sectorId);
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
      liveTest(`${campaign} ${sectorId}: all 6 planes clear the boss at par in [${LIVE_BOSS_MIN_TICKS}, ${liveMaxFor(sectorId)}] t with 0 timeouts`, { timeout: 120_000 }, ({ liveSummary }) => {
        for (const cell of liveSummary.filter((c) => c.sectorId === sectorId)) {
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

  liveTest('aggregates exactly 114 live cells: 0 timeouts, every live boss fight inside [900, 4_200] t (wall <= 4_320 t; C10 finale <= 6_600 t)', { timeout: 240_000 }, ({ liveSummary }) => {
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
