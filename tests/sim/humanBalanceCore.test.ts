/**
 * Fire Sharker v0.9 (b1) — Core-campaign human-bot balance gates (twin of the Classic gates in `humanBalance.test.ts`).
 *
 *  - Default run: one fast `skilled` Fire Shark Core clear (~10 s) with 0 boss timeouts and >= 25% timeout headroom.
 *  - Opt-in (`HUMAN_BALANCE_GATES=1`, ~10 min serial): `average` per-plane clear floors, 5-plane mean, parity spread,
 *    boss timeout headroom, and `skilled` floors. Thresholds: re-measured on the v0.9 c1 tree
 *    (`agents/graphics-review/v09/c1/REPORT.md`) minus 3 of 12 seeds (25 pp), clipped at 0.
 */
import { describe, expect, it } from 'vitest';
import { ALL_WEAPONS } from './bots/balanceHarness';
import { bossFightStats, clearCount, gateSeeds, runGateCampaign } from './bots/humanGates';

/** Core boss timeouts (7_200 t, sized by v0.9 e3) keep >= 25% headroom over every plane's mean `average` fight. */
const CORE_TIMEOUT_HEADROOM = 1.25;

describe('v0.9 b1 — Core human-bot smoke gate (skilled Fire Shark, 1 seed)', () => {
  it('skilled Fire Shark seed 101 clears S1→S6 with 0 boss timeouts and >= 25% timeout headroom on every boss', { timeout: 120_000 }, () => {
    const [run] = runGateCampaign('core', 'skilled', 'wpn_flamer', [101]);
    expect(run!.outcome).toBe('Victory');
    for (const st of bossFightStats([run!])) {
      expect(st.timeouts, st.bossId).toBe(0);
      expect(st.maxSec * CORE_TIMEOUT_HEADROOM, `${st.bossId} ${st.maxSec.toFixed(1)} s`).toBeLessThanOrEqual(st.timeoutTicks / 60);
    }
  });
});

/**
 * v0.9 c1 measured `average` 12-seed clears: Fire Shark 10 / Lancer 4 / Shrike 6 / Wasp 10 / Torch 9 (mean 65%, spread
 * 50 pp; 24 seeds: 18 / 10 / 11 / 20 / 18). The c1 Fire Shark boss fix ends the b1 Core S1 collapse, so the Fire Shark
 * floor (was 0), the Shrike floor (was 1, now after the c1 Lv1 fan change) and the spread cap (was 92 pp) are re-tightened
 * to measured −3 seeds / +2 seeds. The spread is now set by Lancer (pending the Lancer owner decision), not Fire Shark.
 */
const CORE_GATES = {
  averageFloor: { wpn_flamer: 7, wpn_beam: 1, wpn_spread: 3, wpn_seeker: 7, wpn_flame: 6 } as Record<string, number>,
  averageMeanMin: 0.45,
  averageSpreadMax: 0.67,
  /** `skilled` 6 seeds per plane, measured 6/6 on every plane (12/12 at 12 seeds). */
  skilledSeeds: 6,
  skilledFloor: 5,
} as const;

if (process.env.HUMAN_BALANCE_GATES === '1') {
  describe('v0.9 b1 — opt-in Core human-bot gates (HUMAN_BALANCE_GATES=1)', () => {
    const avg = new Map<string, ReturnType<typeof runGateCampaign>>();
    const averageRuns = (weaponId: (typeof ALL_WEAPONS)[number]) => {
      let runs = avg.get(weaponId);
      if (!runs) {
        runs = runGateCampaign('core', 'average', weaponId, gateSeeds(12));
        avg.set(weaponId, runs);
      }
      return runs;
    };

    it('average per-plane 12-seed clear floors (now including Volt Wasp), 5-plane mean >= 45%, parity spread <= 67 pp', { timeout: 1_800_000 }, () => {
      const rates: number[] = [];
      for (const weaponId of ALL_WEAPONS) {
        const clears = clearCount(averageRuns(weaponId));
        expect(clears, weaponId).toBeGreaterThanOrEqual(CORE_GATES.averageFloor[weaponId]!);
        rates.push(clears / 12);
      }
      expect(rates.reduce((a, r) => a + r, 0) / rates.length).toBeGreaterThanOrEqual(CORE_GATES.averageMeanMin);
      expect(Math.max(...rates) - Math.min(...rates)).toBeLessThanOrEqual(CORE_GATES.averageSpreadMax);
    });

    it('average: 0 boss timeouts and every plane mean fight keeps >= 25% timeout headroom', { timeout: 1_800_000 }, () => {
      for (const weaponId of ALL_WEAPONS) {
        for (const st of bossFightStats(averageRuns(weaponId))) {
          const label = `${weaponId} ${st.bossId} mean ${st.meanSec.toFixed(1)} s (n ${st.fights})`;
          expect(st.timeouts, label).toBe(0);
          expect(st.meanSec * CORE_TIMEOUT_HEADROOM, label).toBeLessThanOrEqual(st.timeoutTicks / 60);
        }
      }
    });

    it('skilled: every plane clears >= 5 / 6 seeds', { timeout: 1_800_000 }, () => {
      for (const weaponId of ALL_WEAPONS) {
        const runs = runGateCampaign('core', 'skilled', weaponId, gateSeeds(CORE_GATES.skilledSeeds));
        expect(clearCount(runs), weaponId).toBeGreaterThanOrEqual(CORE_GATES.skilledFloor);
      }
    });
  });
}
