/**
 * Fire Sharker v0.9 (b1) — Core-campaign human-bot balance gates (twin of the Classic gates in `humanBalance.test.ts`).
 *
 *  - Default run: one fast `skilled` Fire Shark Core clear (~10 s) with 0 boss timeouts and >= 35% timeout headroom.
 *  - Opt-in (`HUMAN_BALANCE_GATES=1`, ~10 min serial): `average` per-plane clear floors, 6-plane mean, parity spread,
 *    boss timeout headroom, and `skilled` floors. Thresholds: re-measured on the v0.9 c1 tree
 *    (`agents/graphics-review/v09/c1/REPORT.md`) minus 3 of 12 seeds (25 pp), clipped at 0.
 */
import { describe, expect, it } from 'vitest';
import type { WeaponId } from '@content/types';
import { ALL_WEAPONS } from './bots/balanceHarness';
import { bossFightStats, clearCount, gateSeeds, runGateCampaign } from './bots/humanGates';

/**
 * Core boss timeouts (7_200 t = 120 s, sized by v0.9 e3) keep >= 35% headroom over every plane's mean `average` fight.
 * v0.9 f1: Classic's ×1.4 rule does not hold on Core: the measured worst mean is Cyan Shrike S6 86.6 s (12 seeds; balance-v5: 86.8 s),
 * ×1.39 under the timeout, so the rule is tightened 1.25 -> 1.35 rather than raised to 1.4.
 */
const CORE_TIMEOUT_HEADROOM = 1.35;

describe('v0.9 b1 — Core human-bot smoke gate (skilled Fire Shark, 1 seed)', () => {
  it('skilled Fire Shark seed 101 clears S1→S6 with 0 boss timeouts and >= 35% timeout headroom on every boss', { timeout: 120_000 }, () => {
    const [run] = runGateCampaign('core', 'skilled', 'wpn_flamer', [101]);
    expect(run!.outcome).toBe('Victory');
    for (const st of bossFightStats([run!])) {
      expect(st.timeouts, st.bossId).toBe(0);
      expect(st.maxSec * CORE_TIMEOUT_HEADROOM, `${st.bossId} ${st.maxSec.toFixed(1)} s`).toBeLessThanOrEqual(st.timeoutTicks / 60);
    }
  });
});

/**
 * v0.9 c1 measured `average` 12-seed clears with the corrected human bot (stage targets >= 16 px ahead): Fire Shark 10 /
 * Lancer 10 / Shrike 7 / Wasp 11 / Torch 9 (mean 78%, spread 33 pp; 48 seeds FS 40 / Lancer 40 / Shrike 39, 24 seeds
 * Wasp 23 / Torch 20). Floors = measured −3 seeds, mean floor ≈ measured −18 pp, spread cap = measured +2 seeds.
 */
const CORE_GATES = {
  /**
   * v0.9 f1 (Wasp boss multiplier removed): Wasp measures 9/12 (20/24 on 24 seeds), so its floor is re-set 8 -> 9 − 3 = 6.
   * balance-v5 (D-078, T0 HP cut + plane parity on 6 sectors): FS 9 / Lancer 12 / Shrike 9 / Wasp 12 / Torch 11.
   * Core V2 (D-079..D-084, expanded 10-sector S1→S10 campaign w/ Boss Rig v2 & StageMechanics):
   * 24-seed `average` measured: FS 20/24 (83%), Lancer 20/24 (83%), Torch 17/24 (71%), Shrike 14/24 (58%),
   * Wasp 6/24 (25%, `no_bomb_bay` over 10 sectors; 6/6 = 100% on `skilled`); 12-seed measured: 10 / 9 / 8 / 6 / 1.
   * `skilled` 6 seeds per plane: 30/30 (100% across all 5 planes), 0 boss timeouts across all 150 campaigns.
   * post-pixelLab W5 (2026-12-18, D-085 Schedule B + P1–P7 + W5 Shrike floors/stage polish + Solar Flare 720t cap):
   * 48-seed `average` measured: 185/240 (77.1%, 0 timeouts) — FS 43/48, Lancer 42/48, Shrike 31/48, Wasp 26/48,
   * Torch 43/48; 12-seed measured: FS 10 / Lancer 11 / Shrike 8 / Wasp 9 / Torch 10 (48/60 = 80.0%, spread 25.0 pp).
   * plane-parity W0–W3 (2026-12-19, convergeRefBps + >=500 bps floors + T2 72 px revenge seal & secondary exemption +
   * Sabot Core #19 + Shrike/Fire Shark/Torch/Wasp overhauls; zero Lancer/Tesla nerfs):
   * 48-seed `average` measured: 202/240 (84.2%, 0 timeouts) — FS 43/48, Lancer 38/48, Shrike 44/48, Wasp 30/48,
   * Torch 47/48; 12-seed measured: FS 12 / Lancer 9 / Shrike 11 / Wasp 8 / Torch 11 (51/60 = 85.0%, spread 33.3 pp).
   * Raised Shrike/Torch/FS floors to measured −3 seeds (keeping Lancer 8, Wasp 6 non-lowered); mean floor 73% (−10 pp).
   * Core `skilled` 6 seeds: T0 30/30 (100%, 2 pre-existing Torch S6 timeouts: seeds 101/303), T2 30/30 (100%, 0 TO).
   * 2026-12-25 (D-097/D-100 6-plane roster, 12-seed `average` measured): Bastion 12 / Fire Shark 10 / Lancer 9 /
   * Shrike 12 / Wasp 8 / Glaive 12 (63/72 = 87.5%, spread 33.3 pp, 0 timeouts). Glaive floor = 12 − 3 = 9 (existing 5 floors untouched).
   */
  averageFloor: {
    wpn_flamer: 8,
    wpn_beam: 8,
    wpn_spread: 8,
    wpn_seeker: 6,
    wpn_flame: 9,
    wpn_chakram: 9,
  } satisfies Record<WeaponId, number>,
  averageMeanMin: 0.73,
  averageSpreadMax: 0.42,
  /** `skilled` 6 seeds per plane, measured 6/6 (100%) on every plane across all 10 Core sectors. */
  skilledSeeds: 6,
  skilledFloor: 5,
} as const;

if (process.env.HUMAN_BALANCE_GATES === '1') {
  describe('v0.9 b1 — opt-in Core human-bot gates (HUMAN_BALANCE_GATES=1)', () => {
    const avg = new Map<WeaponId, ReturnType<typeof runGateCampaign>>();
    const averageRuns = (weaponId: (typeof ALL_WEAPONS)[number]) => {
      let runs = avg.get(weaponId);
      if (!runs) {
        runs = runGateCampaign('core', 'average', weaponId, gateSeeds(12));
        avg.set(weaponId, runs);
      }
      return runs;
    };

    it(`average per-plane 12-seed clear floors (all ${ALL_WEAPONS.length} planes), ${ALL_WEAPONS.length}-plane mean >= ${Math.round(CORE_GATES.averageMeanMin * 100)}%, parity spread <= 42 pp`, { timeout: 1_800_000 }, () => {
      const rates: number[] = [];
      for (const weaponId of ALL_WEAPONS) {
        const clears = clearCount(averageRuns(weaponId));
        expect(clears, weaponId).toBeGreaterThanOrEqual(CORE_GATES.averageFloor[weaponId]);
        rates.push(clears / 12);
      }
      expect(rates.reduce((a, r) => a + r, 0) / rates.length).toBeGreaterThanOrEqual(CORE_GATES.averageMeanMin);
      expect(Math.max(...rates) - Math.min(...rates)).toBeLessThanOrEqual(CORE_GATES.averageSpreadMax);
    });

    it('average: 0 boss timeouts and every plane mean fight keeps >= 35% timeout headroom', { timeout: 1_800_000 }, () => {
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
