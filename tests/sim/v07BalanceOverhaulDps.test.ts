import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import { UPGRADE_MASK_ALL, capstoneCount, isLegalUpgradeMask, nextUpgradeInFamily } from '@content/weaponUpgrades';
import { FAMILY_FOCUS, cardParams } from '@sim/systems/weapons/index';
import { overhaulBossFloorTargetBps, overhaulBossPeakTargetBps } from '@sim/systems/weapons/shared';
import { popcount } from './bots/botMath';
import { ALL_6_PLANES, CONDITION_STATES, DPS_RATIO_MAX, DPS_RATIO_MIN, measureBossPartDamage } from './v07BalanceHarness';

/** Canonical standoff distances (px, pilot → part centre) on a 20 px boss turret hardpoint. */
const CANONICAL_DISTANCES_PX = [60, 140] as const;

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

// Refit v2: every legal mask (not just the 12 end builds) in both FOCUS states, each against the bare plane in
// the same state (cards may change focused fire only, so the calibration models each state separately).
// Overhauls v3: in both condition states (floor and peak); a mask whose floor equals its peak is measured once.
function measurePlane(weaponId: WeaponId) {
  const results: { weaponId: WeaponId; label: string; ratio: number; upperRatio: number }[] = [];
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
          results.push(Object.freeze({ weaponId, label, ratio, upperRatio }));
        }
      }
    }
  }
  return results;
}

// Build the complete matrix once for both the per-plane bounds and the independent cell count.
const dpsTest = it.extend('dpsRatios', { scope: 'file' }, () => Object.freeze(ALL_6_PLANES.flatMap(measurePlane)));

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

  dpsTest.for(ALL_6_PLANES)('%s: every legal Lv 6 mask meets the D-076 boss DPS bounds at every canonical distance, focused and unfocused, floor and peak', { timeout: 240_000 }, (weaponId, { dpsRatios }) => {
    for (const { label, ratio, upperRatio } of dpsRatios.filter((r) => r.weaponId === weaponId)) {
      expect(ratio, `${label} ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(DPS_RATIO_MIN);
      expect(upperRatio, `${label} upper ratio ${upperRatio.toFixed(3)}`).toBeLessThanOrEqual(DPS_RATIO_MAX);
    }
  });

  dpsTest('measured every legal mask at every canonical distance in both FOCUS states and both condition states', { timeout: 240_000 }, ({ dpsRatios }) => {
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
