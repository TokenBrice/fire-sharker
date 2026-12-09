// Throwaway: does each Core ground/sea unit sit on the right analytic surface? Live baseline-bot runs per sector.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY } from '@content/registry';
import { stepWorld } from '@sim/step';
import { FX_SCALE, PLAYFIELD_H } from '@sim/constants';
import { createTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
import { isNonSolidSurface } from '@render/terrain/types';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '@bots/campaignBots';
it('ground units on surface', () => {
  const out: string[] = [];
  for (const sid of CONTENT_REGISTRY.sectorOrder) {
    const idx = CONTENT_REGISTRY.sectorOrder.indexOf(sid);
    for (const seed of [7, 20260301, 1]) {
      const world = createCampaignWorld({ style: 'baseline', seed, startSectorId: sid, maxSectorIndex: idx, p1WeaponId: 'wpn_spread' } as any);
      const field: any = createTerrainFieldForSector(sid);
      const seen = new Set<number>();
      const bad: Record<string, number> = {}; const tot: Record<string, number> = {};
      while ((world.phase === 'Playing' || world.phase === 'RefitOffer') && world.tick < 30_000) {
        if (world.phase === 'RefitOffer') { if (pickRefitOfferForBot(world).length === 0) break; continue; }
        stepWorld(world, campaignBotInput('baseline', world, 0), 0, CONTENT_REGISTRY, { maxSectorIndex: idx } as any);
        const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
        field.observeTimeline?.(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);
        for (const e of world.pools.enemies) {
          if (!e.active || e.bossPartId !== null || e.enemyId === null || e.parentEnemyUid >= 0) continue;
          const def = CONTENT_REGISTRY.enemies[e.enemyId];
          if (def.layer !== 'ground') continue;
          const sy = e.y / FX_SCALE, sx = e.x / FX_SCALE;
          if (sy < 0 || sy > PLAYFIELD_H || e.leadInTicks > 0) continue;
          const key = `${e.enemyId}/${e.path}/seg${world.timeline.segmentIndex}`;
          const first = !seen.has(e.uid); seen.add(e.uid);
          if (!first) continue; // first on-screen tick only
          const surf = field.sampleSurface(sx, sy, scrollPx);
          const water = isNonSolidSurface(surf);
          const wantWater = e.path === 'sea_drift' || (def.tags ?? []).includes('naval');
          tot[key] = (tot[key] ?? 0) + 1;
          if (water !== wantWater) bad[`${key} on ${surf} @(${sx.toFixed(0)},${sy.toFixed(0)}) t${world.tick}`] = 1;
        }
      }
      out.push(`${sid} seed=${seed} phase=${world.phase} tick=${world.tick} units=${Object.values(tot).reduce((a, b) => a + b, 0)} wrongSurface=${Object.keys(bad).length}`);
      for (const k of Object.keys(bad)) out.push('   ' + k);
    }
  }
  writeFileSync(process.env.EXP_OUT ?? '/dev/stdout', out.join('\n') + '\n');
});
