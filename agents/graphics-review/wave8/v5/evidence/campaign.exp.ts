// Throwaway: full Core / Classic campaigns, baseline + mastered bots, 5 planes, several seeds. Counts hit-stop ticks
// (world frozen) so v0.7 (no hit-stop) and v0.8 compare on live ticks.
import { it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
const HS = { n: 0 };
vi.mock('@sim/step', async (orig) => {
  const m: any = await orig();
  return { ...m, stepWorld: (w: any, a: number, b: number, r: any, o: any) => { if (w.phase === 'Playing' && (w.hitStopTicks ?? 0) > 0) HS.n++; return m.stepWorld(w, a, b, r, o); } };
});
it('campaigns', async () => {
  const { runCampaignBot } = await import('@bots/campaignBots');
  const { CONTENT_REGISTRY: R } = await import('@content/registry');
  const rows: string[] = [];
  const seeds = (process.env.SEEDS ?? '20260301').split(',').map(Number);
  const styles = (process.env.STYLES ?? 'baseline').split(',');
  for (const camp of ['core', 'classic']) {
    const order: string[] = camp === 'core' ? [...R.sectorOrder] : [...(R as any).classicSectorOrder];
    for (const style of styles) for (const w of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']) for (const seed of seeds) {
      HS.n = 0;
      const res: any = runCampaignBot({ style, seed, startSectorId: order[0], maxSectorIndex: order.length - 1, p1WeaponId: w } as any);
      const p = res.world.players[0];
      const boss = res.sectors.map((s: any) => s.bossTicks - (s.bossHitStopTicks ?? 0)).join('/');
      const to = res.sectors.filter((s: any) => s.bossTimedOut).length;
      rows.push(`${camp} ${style} ${w} ${seed} phase=${res.world.phase} sectors=${res.sectors.length} clear=${res.clearTicks} hs=${HS.n} live=${res.clearTicks - HS.n} deaths=${p.stats.deaths} bombs=${p.stats.bombsUsed} timeouts=${to} bossLive=${boss}`);
    }
  }
  writeFileSync(process.env.EXP_OUT!, rows.join('\n') + '\n');
});
