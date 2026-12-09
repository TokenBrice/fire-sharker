// d1 trace: per-tick dump of the ship, nearby enemies and enemy bullets for one seed (env WEAPON, SEED, T0, T1 in
// stage ticks, EXP_OUT). Used for the seed-101 S1 trace in REPORT.md §1.1.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { stepWorld } from '@sim/step';
import { createV07WorldInit, createWorldFromV07Init } from '../../../../tests/sim/bots/campaignBots';
import { HumanBotController, resolveHumanParams } from '../../../../tests/sim/bots/humanBots';
import { registryFromEnv } from './lib';
it('trace', () => {
  const reg: any = registryFromEnv();
  const seed = Number(process.env.SEED ?? 101);
  const init = createV07WorldInit({ seed, sectorId: reg.sectorOrder[0], registry: reg, weapons: [process.env.WEAPON as any, null], startWeaponLevel: 1, maxSectorIndex: 1, threatRank: 0 });
  const w: any = createWorldFromV07Init(init, reg);
  const bot: any = new HumanBotController(resolveHumanParams('average'), seed);
  const L: string[] = [];
  const t0 = Number(process.env.T0), t1 = Number(process.env.T1);
  let st = -1;
  while (w.tick < 20000 && w.phase === 'Playing') {
    if (st < 0) st = w.tick;
    const m = bot.nextInput(w, 0, reg);
    stepWorld(w, m, 0, reg, { maxSectorIndex: 1 } as any);
    const t = w.tick - st;
    if (t >= t0 && t <= t1) {
      const p = w.players[0];
      const en = w.pools.enemies.filter((e: any) => e.active && e.y > 150 * 256 && e.y < 360*256).map((e: any) => `${e.enemyId?.slice(6)}#${e.uid}(${(e.x / 256) | 0},${(e.y / 256) | 0},hp${(e.hpSub / 100) | 0})`).join(' ');
      const bu = w.pools.enemyBullets.filter((b: any) => b.active && Math.abs(b.x - p.x) < 60 * 256 && Math.abs(b.y - p.y) < 90 * 256).map((b: any) => `b${b.uid}<${b.sourceEnemyUid}(${(b.x / 256) | 0},${(b.y / 256) | 0},v${(b.vx / 256).toFixed(1)},${(b.vy / 256).toFixed(1)},a${b.ageTicks})`).join(' ');
      L.push(`t${t} m${m} P(${(p.x / 256) | 0},${(p.y / 256) | 0}) sh${p.stats.shatters} tgt${bot.lockedTargetUid} | ${en} | ${bu}`);
    }
    if (t > t1) break;
  }
  writeFileSync(process.env.EXP_OUT!, L.join('\n'));
});
