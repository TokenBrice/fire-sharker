// Keep the six full Core runs on the path used by pnpm test:campaign.
import { describe, expect, it } from 'vitest';
import { OVERHAUL_MASK } from '@sim/state/pilotStats';
import { MAX_EXTENDS_PER_SORTIE } from '@sim/constants';
import { runCampaignBot } from './bots/campaignBots';
import { popcount } from './bots/botMath';
import { ALL_SIX_WEAPONS, SEED } from './campaignClearHarness';

/** 10-sector Core V2 D-082 compressed cadence (~18–20 min wall-clock). */
const FULL_CAMPAIGN_MAX_TICKS = 105_000;

describe('WT4A Full 10-Sector Starter MK-I Campaign Gate (ALL 6 PLANES, ALL 10 Bosses, 0 Timeouts, <= 165,000t)', () => {
  for (const weaponId of ALL_SIX_WEAPONS) {
    it(`zero-unlock starter MK-I (${weaponId}) clears ALL 10 sectors S1..S10 in <= ${FULL_CAMPAIGN_MAX_TICKS} ticks with ZERO timeouts, worst boss <= 75s, Full-Clear & pure Score`, { timeout: 240_000 }, () => {
      const res = runCampaignBot({
        style: 'baseline',
        seed: SEED,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 9,
        p1WeaponId: weaponId,
        maxTicks: 180_000,
      });

      const sectorSummary = res.sectors
        .map((s) => `${s.sectorId}:${s.clearTicks}t(boss=${s.bossTicks}t,def=${s.bossDefeated},to=${s.bossTimedOut},score=${s.scoreAtEnd})`)
        .join(', ');
      expect(res.world.phase, `${weaponId} campaign [${sectorSummary}]`).toBe('Victory');
      expect(res.sectors, `${weaponId} 10 sectors`).toHaveLength(10);
      for (const s of res.sectors) {
        expect(s.bossDefeated, `${weaponId} ${s.sectorId} boss defeated`).toBe(true);
        expect(s.bossTimedOut, `${weaponId} ${s.sectorId} zero timeout`).toBe(false);
        expect(s.bossTicks, `${weaponId} ${s.sectorId} bossTicks=${s.bossTicks} <= 4500t (75s)`).toBeLessThanOrEqual(4_500);
      }
      expect(
        res.clearTicks,
        `${weaponId} total=${res.clearTicks}t score=${res.world.economy.score} [${sectorSummary}]`,
      ).toBeLessThanOrEqual(FULL_CAMPAIGN_MAX_TICKS);

      // Verify Full-Clear, all 10 bosses cleared and pure Score banked monotonically across every hand-over.
      const banked = res.world.economy.bankedRewards;
      expect(res.world.economy.trueClear).toBe(true);
      expect(banked.trueClear).toBe(true);
      expect(res.world.economy.score).toBeGreaterThan(0);
      let previousScore = 0;
      for (const s of res.sectors) {
        expect(s.scoreAtEnd, `${weaponId} ${s.sectorId} monotonic Score`).toBeGreaterThan(previousScore);
        previousScore = s.scoreAtEnd;
      }
      expect(res.world.economy.score, `${weaponId} final Score`).toBe(previousScore);
      expect(res.world.bulletHighWater, `${weaponId} campaign bulletHighWater < 1800`).toBeLessThan(1_800);
      expect(banked.clearedBossIds).toEqual([
        'boss_s1_colossus',
        'boss_s2_dreadnought',
        'boss_s3_rail_fortress',
        'boss_s4_twin_leviathan',
        'boss_s5_cryo_carrier',
        'boss_s6_otakebi',
        'boss_s7_magma_behemoth',
        'boss_s8_storm_kraken',
        'boss_s9_aegis_monolith',
        'boss_s10_crimson_sovereign',
      ]);
      expect(banked.reachedBossIds).toEqual(banked.clearedBossIds);
      expect(res.world.economy.extendsAwarded).toBeLessThanOrEqual(MAX_EXTENDS_PER_SORTIE);

      // Refit cadence: S1–S9 alternate odd Overhaul (5) / even Module (4) + up to 4 deferred Zeppelin crates (S1/S4/S6/S8).
      // Trophy Boons live in `upgradeMask` bits 9..14 (D-083): only bits 0..8 are Overhauls.
      expect(popcount(res.world.players[0].upgradeMask & OVERHAUL_MASK), `${weaponId} 5 post-boss Overhauls`).toBe(5);
      expect(res.world.players[0].modules.length, `${weaponId} modules`).toBeGreaterThanOrEqual(4);
      expect(res.world.players[0].modules.length, `${weaponId} modules`).toBeLessThanOrEqual(6);
      expect(res.draftCommands.length, `${weaponId} draft commands`).toBeGreaterThanOrEqual(9);
      expect(res.draftCommands.every((cmd) => cmd.pilot === 0 && (cmd.action === 'pick_0' || cmd.action === 'swap_0')), `${weaponId} picks`).toBe(true);
      expect(res.world.players[0].weaponId, `${weaponId} plane`).toBe(weaponId);
      expect(res.world.players[0].weaponLevel, `${weaponId} final level`).toBeLessThanOrEqual(6);
    });
  }
});
