import { describe, expect, it } from 'vitest';
import { runCampaignBot } from './bots/campaignBots';
import { ALL_SIX_WEAPONS, SEED } from './campaignClearHarness';

describe('v0.7 Peak Build TTK Floor, PAR_BUILD_BY_SECTOR Clears & Co-op SittingOut Rescale', () => {
  it('D3 pure Score sanity: S1-only clears bank positive Score (baseline & mastered across all 6 planes) and mastered Threat-0 full clears bank >= 100k Score with < 1,800 bulletHighWater', { timeout: 240_000 }, () => {
    for (const weaponId of ALL_SIX_WEAPONS) {
      for (const style of ['baseline', 'mastered'] as const) {
        const s1 = runCampaignBot({
          style,
          seed: SEED,
          startSectorId: 'sec_1_emerald_foothills',
          maxSectorIndex: 0,
          p1WeaponId: weaponId,
        });
        expect(s1.world.phase, `S1 ${style} ${weaponId}`).toBe('Victory');
        const score = s1.sectors[0]!.scoreAtEnd;
        expect(score, `S1 ${style} ${weaponId} score=${score} > 0`).toBeGreaterThan(0);
        expect(score, `S1 ${style} ${weaponId} score=${score}`).toBe(s1.world.economy.score);
        expect(s1.world.economy.bankedRewards.clearedBossIds, `S1 ${style} ${weaponId}`).toEqual(['boss_s1_colossus']);
      }

      // Mastered full S1–S10 Threat-0 campaign clears also bank a six-figure Score with < 1,800 bulletHighWater.
      const full = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 9,
        p1WeaponId: weaponId,
        maxTicks: 180_000,
      });
      expect(full.world.phase, `Mastered T0 full ${weaponId}`).toBe('Victory');
      expect(full.world.economy.trueClear, `Mastered T0 full ${weaponId} trueClear`).toBe(true);
      expect(full.world.economy.score, `Mastered T0 full ${weaponId} score`).toBeGreaterThanOrEqual(100_000);
      expect(full.world.bulletHighWater, `Mastered T0 full ${weaponId} bulletHighWater < 1800`).toBeLessThan(1_800);
    }
  });
});
