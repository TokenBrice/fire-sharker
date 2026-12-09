/**
 * Fire Sharker v0.9 (m1) — Human-Like Bot Measurement & Recording Suite (`humanBalance.test.ts`).
 *
 * Test-side ONLY (changes zero gameplay values and weakens/alters zero existing gates).
 *  - Default run: fast determinism & telemetry smoke across all 3 human presets (`novice`, `average`, `skilled`)
 *    recording compact metrics without asserting any new balance gate.
 *  - Opt-in sweep (`HUMAN_BALANCE_SWEEP=1`): runs multi-seed Classic vs Core recording tables and prints
 *    structured telemetry for human-calibrated balance verification.
 *  - v0.9 b1 gates: a default-on 2-seed Classic boss fight-length gate (~15 s), and opt-in Classic gates
 *    (`HUMAN_BALANCE_GATES=1`, ~15 min serial: clear-rate floors, parity spread, boss timeout headroom). The Core twin
 *    lives in `humanBalanceCore.test.ts` so the two opt-in halves run in parallel workers.
 *    Thresholds: measured on the v0.9 b1 tree (`agents/graphics-review/v09/b1/REPORT.md`) minus an explicit margin.
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import { ALL_PRESETS, ALL_WEAPONS, DEFAULT_SEEDS_12, runHumanTelemetry } from './bots/balanceHarness';
import { HUMAN_BOT_PRESETS } from './bots/humanBots';
import { bossFightStats, clearCount, gateSeeds, runGateCampaign } from './bots/humanGates';

describe('v0.9 m1 — human-like bot determinism & recording smoke', () => {
  it('exposes explicit numeric parameters for novice, average, and skilled presets', () => {
    for (const preset of ALL_PRESETS) {
      const p = HUMAN_BOT_PRESETS[preset];
      expect(p.preset).toBe(preset);
      expect(p.retargetDelayTicks).toBeGreaterThan(0);
      expect(p.maxTrackedBullets).toBeGreaterThan(0);
      expect(p.dodgeHorizonTicks).toBeGreaterThan(0);
    }
    // Skill monotonicity: skilled reacts faster and tracks more simultaneous bullets than average > novice.
    expect(HUMAN_BOT_PRESETS.skilled.retargetDelayTicks).toBeLessThan(HUMAN_BOT_PRESETS.average.retargetDelayTicks);
    expect(HUMAN_BOT_PRESETS.average.retargetDelayTicks).toBeLessThan(HUMAN_BOT_PRESETS.novice.retargetDelayTicks);
    expect(HUMAN_BOT_PRESETS.skilled.maxTrackedBullets).toBeGreaterThan(HUMAN_BOT_PRESETS.average.maxTrackedBullets);
    expect(HUMAN_BOT_PRESETS.average.maxTrackedBullets).toBeGreaterThan(HUMAN_BOT_PRESETS.novice.maxTrackedBullets);
  });

  it('is 100% deterministic given a seed (identical ticks, score, kills, and stage telemetry)', () => {
    const a = runHumanTelemetry({
      preset: 'average',
      seed: 101,
      startSectorId: 'classic_s1',
      maxSectorIndex: 0,
      p1WeaponId: 'wpn_flamer',
      maxTicks: 4_500,
    });
    const b = runHumanTelemetry({
      preset: 'average',
      seed: 101,
      startSectorId: 'classic_s1',
      maxSectorIndex: 0,
      p1WeaponId: 'wpn_flamer',
      maxTicks: 4_500,
    });
    expect(a.totalTicks).toBe(b.totalTicks);
    expect(a.score).toBe(b.score);
    expect(a.totalKills).toBe(b.totalKills);
    expect(a.outcome).toBe(b.outcome);
    expect(a.stages[0]?.enemiesKilled).toBe(b.stages[0]?.enemiesKilled);
    expect(a.stages[0]?.onScreenMean).toBe(b.stages[0]?.onScreenMean);
  });

  it('records a fast 1-seed Classic C1 & Core S1 telemetry snapshot across all 3 presets without failing', () => {
    const snapshots: string[] = [];
    for (const preset of ALL_PRESETS) {
      const classic = runHumanTelemetry({
        preset,
        seed: 101,
        startSectorId: 'classic_s1',
        maxSectorIndex: 0,
        p1WeaponId: 'wpn_flamer',
        maxTicks: 5_000,
      });
      const core = runHumanTelemetry({
        preset,
        seed: 101,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 0,
        p1WeaponId: 'wpn_beam',
        maxTicks: 8_000,
      });
      expect(Number.isFinite(classic.score)).toBe(true);
      expect(Number.isFinite(core.score)).toBe(true);
      snapshots.push(
        `[${preset}] C1(flamer): ${classic.outcome} k=${classic.stages[0]?.killedPct.toFixed(1)}% on=${classic.stages[0]?.onScreenMean.toFixed(2)} | S1(beam): ${core.outcome} k=${core.stages[0]?.killedPct.toFixed(1)}% on=${core.stages[0]?.onScreenMean.toFixed(2)}`,
      );
    }
    expect(snapshots).toHaveLength(3);
  });
});

if (process.env.HUMAN_BALANCE_SWEEP === '1') {
  describe('v0.9 m1 — opt-in 12-seed human balance recording sweep (HUMAN_BALANCE_SWEEP=1)', () => {
    it('records 12-seed continuous Classic & Core tables for all 5 weapons at average skill', { timeout: 600_000 }, () => {
      const records: Record<string, unknown>[] = [];
      for (const campaign of ['classic', 'core'] as const) {
        const startSectorId = campaign === 'classic' ? CLASSIC_SECTOR_ORDER[0]! : CONTENT_REGISTRY.sectorOrder[0]!;
        const maxSectorIndex = campaign === 'classic' ? CLASSIC_SECTOR_ORDER.length - 1 : CONTENT_REGISTRY.sectorOrder.length - 1;
        for (const weaponId of ALL_WEAPONS) {
          const runs = DEFAULT_SEEDS_12.map((seed) =>
            runHumanTelemetry({ preset: 'average', seed, startSectorId, maxSectorIndex, p1WeaponId: weaponId }),
          );
          const clears = runs.filter((r) => r.outcome === 'Victory').length;
          records.push({
            campaign,
            weaponId,
            clearRatePct: Math.round((clears / runs.length) * 1000) / 10,
            meanKills: Math.round(runs.reduce((a, r) => a + r.totalKills, 0) / runs.length),
            meanDurSec: Math.round(runs.reduce((a, r) => a + r.totalTicks / 60, 0) / runs.length),
          });
        }
      }
      console.log(JSON.stringify(records, null, 2));
      expect(records).toHaveLength(10);
    });
  });
}

/* ------------------------------------------------------------------ */
/* v0.9 b1 — Classic human-bot gates                                   */
/* ------------------------------------------------------------------ */

/** Every boss fight keeps >= 40% headroom under its timeout: `fight × 1.4 <= timeoutTicks / 60`. */
const TIMEOUT_HEADROOM = 1.4;
/**
 * Buffed C4–C9 band for `average` Fire Shark fights (s). Measured on 48 seeds: 41.3 / 50.4 / 46.9 / 46.8 / 53.7 / 53.7
 * (means), 38–66 (single fights).
 */
const CLASSIC_FS_C4_C9_BAND_SEC = { min: 35, max: 62 } as const;

describe('v0.9 b1 — Classic boss fight length gate (average Fire Shark, 2 seeds)', () => {
  it('seeds 404 / 505 reach C10: every Classic boss dies with >= 40% timeout headroom and C4–C9 sit in [35, 62] s', { timeout: 120_000 }, () => {
    // Seeds chosen because both runs fight all 9 bosses (measured: C2–C10 47–80 s, 0 timeouts).
    const runs = runGateCampaign('classic', 'average', 'wpn_flamer', [404, 505]);
    for (const run of runs) {
      expect(run.outcome, `seed ${run.seed}`).toBe('Victory');
      for (const st of run.stages) {
        if (st.bossId === null) continue;
        const label = `seed ${run.seed} ${st.sectorId} ${st.bossId}`;
        const sec = st.bossFightTicks / 60;
        const timeoutSec = CONTENT_REGISTRY.bosses[st.bossId].timeoutTicks / 60;
        expect(st.bossDefeated, label).toBe(true);
        expect(st.bossTimedOut, label).toBe(false);
        expect(sec * TIMEOUT_HEADROOM, `${label} ${sec.toFixed(1)} s vs ${timeoutSec} s timeout`).toBeLessThanOrEqual(timeoutSec);
        const stageIdx = CLASSIC_SECTOR_ORDER.indexOf(st.sectorId as (typeof CLASSIC_SECTOR_ORDER)[number]);
        if (stageIdx >= 3 && stageIdx <= 8) {
          expect(sec, `${label} buffed band`).toBeGreaterThanOrEqual(CLASSIC_FS_C4_C9_BAND_SEC.min);
          expect(sec, `${label} buffed band`).toBeLessThanOrEqual(CLASSIC_FS_C4_C9_BAND_SEC.max);
        }
      }
    }
  });
});

/**
 * Opt-in (`HUMAN_BALANCE_GATES=1`) Classic gates, Threat 0 solo, continuous C1→C10.
 * Measured on the b1 tree (12 seeds = `DEFAULT_SEEDS_12` unless noted). Margin rule for per-plane floors: measured
 * minus 3 of 12 seeds (25 pp), because one content change re-rolls the chaotic runs by ±2–3 seeds.
 */
const CLASSIC_GATES = {
  /** Fire Shark `average` over 48 seeds: measured 30/48 (62.5%); the 192-seed estimate is 71.9%. */
  fireShark48Seeds: 48,
  fireShark48Floor: 24,
  /** `average` 12-seed clears, measured FS 7 / Lancer 11 / Shrike 8 / Wasp 11 / Torch 12. */
  averageFloor: { wpn_flamer: 4, wpn_beam: 8, wpn_spread: 5, wpn_seeker: 8, wpn_flame: 9 } as Record<string, number>,
  /** 5-plane `average` mean, measured 82%. */
  averageMeanBand: { min: 0.65, max: 0.95 },
  /** Max − min plane clear rate (`average`, 12 seeds), measured 42 pp. */
  averageSpreadMax: 0.59,
  /** `skilled` 6 seeds per plane, measured 6/6 on every plane (12/12 at 12 seeds). */
  skilledSeeds: 6,
  skilledFloor: 5,
} as const;

if (process.env.HUMAN_BALANCE_GATES === '1') {
  describe('v0.9 b1 — opt-in Classic human-bot gates (HUMAN_BALANCE_GATES=1)', () => {
    const avg = new Map<string, ReturnType<typeof runGateCampaign>>();
    const averageRuns = (weaponId: (typeof ALL_WEAPONS)[number]) => {
      let runs = avg.get(weaponId);
      if (!runs) {
        const n = weaponId === 'wpn_flamer' ? CLASSIC_GATES.fireShark48Seeds : 12;
        runs = runGateCampaign('classic', 'average', weaponId, gateSeeds(n));
        avg.set(weaponId, runs);
      }
      return runs;
    };

    it('average Fire Shark (the Classic plane) clears >= 24 / 48 seeds', { timeout: 1_800_000 }, () => {
      const runs = averageRuns('wpn_flamer');
      expect(clearCount(runs)).toBeGreaterThanOrEqual(CLASSIC_GATES.fireShark48Floor);
    });

    it('average per-plane 12-seed clear floors, 5-plane mean in [65%, 95%], parity spread <= 59 pp', { timeout: 1_800_000 }, () => {
      const rates: number[] = [];
      for (const weaponId of ALL_WEAPONS) {
        const clears = clearCount(averageRuns(weaponId).slice(0, 12));
        expect(clears, weaponId).toBeGreaterThanOrEqual(CLASSIC_GATES.averageFloor[weaponId]!);
        rates.push(clears / 12);
      }
      const mean = rates.reduce((a, r) => a + r, 0) / rates.length;
      expect(mean).toBeGreaterThanOrEqual(CLASSIC_GATES.averageMeanBand.min);
      expect(mean).toBeLessThanOrEqual(CLASSIC_GATES.averageMeanBand.max);
      expect(Math.max(...rates) - Math.min(...rates)).toBeLessThanOrEqual(CLASSIC_GATES.averageSpreadMax);
    });

    it('average: 0 boss timeouts, every plane mean fight keeps >= 40% timeout headroom, Fire Shark C4–C9 means in [35, 62] s', { timeout: 1_800_000 }, () => {
      for (const weaponId of ALL_WEAPONS) {
        for (const st of bossFightStats(averageRuns(weaponId))) {
          const label = `${weaponId} ${st.bossId} mean ${st.meanSec.toFixed(1)} s (n ${st.fights})`;
          expect(st.timeouts, label).toBe(0);
          expect(st.meanSec * TIMEOUT_HEADROOM, label).toBeLessThanOrEqual(st.timeoutTicks / 60);
          if (weaponId === 'wpn_flamer' && st.stageIndex >= 3 && st.stageIndex <= 8) {
            expect(st.meanSec, label).toBeGreaterThanOrEqual(CLASSIC_FS_C4_C9_BAND_SEC.min);
            expect(st.meanSec, label).toBeLessThanOrEqual(CLASSIC_FS_C4_C9_BAND_SEC.max);
          }
        }
      }
    });

    it('skilled: every plane clears >= 5 / 6 seeds', { timeout: 1_800_000 }, () => {
      for (const weaponId of ALL_WEAPONS) {
        const runs = runGateCampaign('classic', 'skilled', weaponId, gateSeeds(CLASSIC_GATES.skilledSeeds));
        expect(clearCount(runs), weaponId).toBeGreaterThanOrEqual(CLASSIC_GATES.skilledFloor);
      }
    });
  });
}
