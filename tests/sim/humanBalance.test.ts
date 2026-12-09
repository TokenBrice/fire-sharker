/**
 * Fire Sharker v0.9 (m1) — Human-Like Bot Measurement & Recording Suite (`humanBalance.test.ts`).
 *
 * Test-side ONLY (changes zero gameplay values and weakens/alters zero existing gates).
 *  - Default run: fast determinism & telemetry smoke across all 3 human presets (`novice`, `average`, `skilled`)
 *    recording compact metrics without asserting any new balance gate.
 *  - Opt-in sweep (`HUMAN_BALANCE_SWEEP=1`): runs multi-seed Classic vs Core recording tables and prints
 *    structured telemetry for human-calibrated balance verification.
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import { ALL_PRESETS, ALL_WEAPONS, DEFAULT_SEEDS_12, runHumanTelemetry } from './bots/balanceHarness';
import { HUMAN_BOT_PRESETS } from './bots/humanBots';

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
