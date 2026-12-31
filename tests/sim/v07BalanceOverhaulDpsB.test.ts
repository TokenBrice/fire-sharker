import { describe, expect, it } from 'vitest';
import { capstoneCount } from '@content/weaponUpgrades';
import { popcount } from './bots/botMath';
import { ALL_6_PLANES } from './v07BalanceHarness';
import { describeOverhaulDps, legalEndBuilds } from './v07BalanceOverhaulDpsHarness';

describeOverhaulDps(ALL_6_PLANES.slice(3));

describe('v0.7 Phase 4D — legal end builds', () => {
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
});
