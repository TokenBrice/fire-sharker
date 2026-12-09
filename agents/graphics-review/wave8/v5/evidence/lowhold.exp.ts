// Throwaway: lowHold Spread Colossus fight ticks (gate definition from tests/sim/determinism.test.ts) over many seeds.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Sector1BotDriver } from '@bots/sector1Bots';
it('lowhold sweep', () => {
  const seeds = (process.env.SEEDS ?? '777').split(',').map(Number);
  const w = (process.env.WEAPON ?? 'wpn_spread') as any;
  const rows: string[] = [];
  for (const seed of seeds) {
    const d = new Sector1BotDriver('lowHold', seed, w);
    let start = 0, def = 0;
    while (d.world.phase === 'Playing' || d.world.phase === 'RefitOffer') {
      if (!d.resolveOffer()) {
        d.step();
        if (start === 0 && d.world.boss.active) start = d.world.tick;
        if (def === 0 && d.world.boss.defeated) def = d.world.tick;
      }
      if (d.world.tick >= 20_000) break;
    }
    rows.push(`${seed} ${def > 0 ? def - start : -1} ${d.world.phase} ${d.world.players[0].stats.deaths}`);
  }
  writeFileSync(process.env.EXP_OUT!, rows.join('\n') + '\n');
});
