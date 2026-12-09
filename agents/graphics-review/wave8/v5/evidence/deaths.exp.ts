// Throwaway: where do baseline-bot deaths happen (sector, boss or stage, killer nearby)?
import { it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
const LOG: string[] = [];
vi.mock('@sim/step', async (orig) => {
  const m: any = await orig();
  return { ...m, stepWorld: (w: any, a: number, b: number, r: any, o: any) => {
    if ((globalThis as any).__seg !== `${w.timeline.sectorId}/${w.timeline.segmentIndex}`) { (globalThis as any).__seg = `${w.timeline.sectorId}/${w.timeline.segmentIndex}`; (globalThis as any).__segStart = w.tick; }
    const prevB = w.pools.enemyBullets.filter((b: any) => b.active && Math.abs(b.x - w.players[0].x) < 16 * 256 && Math.abs(b.y - w.players[0].y) < 16 * 256).map((b: any) => { const src = w.pools.enemies.find((e: any) => e.uid === b.sourceEnemyUid); return (src?.enemyId ?? 'gone').replace('enemy_', '') + (b.isBeam ? '(beam)' : ''); });
    const d0 = w.players[0].stats.deaths; const sh0 = w.players[0].shieldCharges;
    m.stepWorld(w, a, b, r, o);
    if (w.players[0].stats.deaths > d0) {
      const near = w.pools.enemies.filter((e: any) => e.active && e.enemyId && Math.abs(e.x - w.players[0].x) < 60 * 256 && Math.abs(e.y - w.players[0].y) < 120 * 256).map((e: any) => e.enemyId.replace('enemy_', '') + (e.bossPartId !== null ? '(part)' : ''));
      LOG.push(`${(globalThis as any).__run} death sector=${w.timeline.sectorId} seg=${w.timeline.segmentIndex} boss=${w.boss.active} tick=${w.tick} p=(${w.players[0].x >> 8},${w.players[0].y >> 8}) near=[${[...new Set(near)].join(',')}] segTick=${w.tick - (globalThis as any).__segStart} bulletsNear=[${prevB.join(',')}]`);
    }
  } };
});
it('deaths', async () => {
  const { runCampaignBot } = await import('@bots/campaignBots');
  const { CONTENT_REGISTRY: R } = await import('@content/registry');
  for (const camp of (process.env.CAMPS ?? 'classic,core').split(',')) for (const seed of [20260301, 7, 1]) {
    const order: string[] = camp === 'core' ? [...R.sectorOrder] : [...(R as any).classicSectorOrder];
    (globalThis as any).__run = `${camp} seeker ${seed}`;
    runCampaignBot({ style: 'baseline', seed, startSectorId: order[0], maxSectorIndex: order.length - 1, p1WeaponId: 'wpn_seeker' } as any);
  }
  writeFileSync(process.env.EXP_OUT!, LOG.join('\n') + '\n');
});
