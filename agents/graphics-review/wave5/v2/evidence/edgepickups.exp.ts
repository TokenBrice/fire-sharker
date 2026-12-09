import { it } from 'vitest';
import { Sector1BotDriver } from '../../../../../tests/sim/bots/sector1Bots';
it('edge pickups', () => {
  let total = 0, edge6 = 0, edge5 = 0; const kinds: Record<string, number> = {};
  for (const style of ['baseline', 'mastered'] as const) for (const w of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'] as const) for (let seed = 1; seed <= 8; seed++) {
    const d = new Sector1BotDriver(style, seed, w as any); const seen = new Set<number>();
    while ((d.world.phase === 'Playing' || d.world.phase === 'RefitOffer') && d.world.tick < 20000) {
      if (!d.resolveOffer()) d.step();
      for (const pk of d.world.pools.pickups as any[]) if (pk.active && !seen.has(pk.uid)) { seen.add(pk.uid); total++; const px = pk.x / 256; if (px < 6 || px > 264) { edge6++; kinds[pk.kind] = (kinds[pk.kind] ?? 0) + 1; } if (px < 5 || px > 265) edge5++; }
    }
  }
  console.log(`EDGE total=${total} x<6|>264=${edge6} x<5|>265=${edge5} kinds=${JSON.stringify(kinds)}`);
});
