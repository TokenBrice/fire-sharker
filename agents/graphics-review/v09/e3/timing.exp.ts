// e3: clear ticks of the baseline/mastered single-sector timing gates (determinism S1, sectors2to4 S2–S4,
// campaignClear S5/S6) so each floor/ceiling can be re-based on measured values. One line per cell.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { runCampaignBot } from '../../../../tests/sim/bots/campaignBots';
import { GOLDEN_REPLAY_SEED, runBaselineBot, runMasteredBot } from '../../../../tests/sim/bots/sector1Bots';

const TRI = ['wpn_spread', 'wpn_flame', 'wpn_beam'] as const;
it('timing', () => {
  const rows: string[] = [];
  for (const seed of [GOLDEN_REPLAY_SEED, 1, 777]) for (const w of TRI) {
    const b = runBaselineBot(seed, w); const m = runMasteredBot(seed, w);
    rows.push(`S1 ${w} seed=${seed} baseline=${b.clearTicks} phase=${b.world.phase} mastered=${m.clearTicks}`);
  }
  for (const sid of ['sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune'] as const) for (const w of TRI) {
    const b = runCampaignBot({ style: 'baseline', seed: 20260301, startSectorId: sid, p1WeaponId: w });
    const m = runCampaignBot({ style: 'mastered', seed: 20260301, startSectorId: sid, p1WeaponId: w });
    rows.push(`${sid} ${w} baseline=${b.clearTicks} phase=${b.world.phase} timedOut=${b.sectors[0]!.bossTimedOut} mastered=${m.clearTicks}`);
  }
  for (const sid of ['sec_5_frostbound_perimeter', 'sec_6_sky_citadel'] as const) for (const seed of sid === 'sec_6_sky_citadel' ? [20260301, 1] : [20260301]) for (const w of TRI) {
    const b = runCampaignBot({ style: 'baseline', seed, startSectorId: sid, p1WeaponId: w, startWeaponLevel: 4 });
    rows.push(`${sid} ${w} seed=${seed} baseline=${b.clearTicks} phase=${b.world.phase} timedOut=${b.sectors[0]!.bossTimedOut}`);
  }
  writeFileSync(process.env.EXP_OUT!, rows.join('\n') + '\n');
});
