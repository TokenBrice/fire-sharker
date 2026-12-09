// Throwaway: the pacingInvariants live dead-air metric (mastered Lv6 Beam/Spread) over several seeds per sector.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY } from '@content/registry';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '@bots/campaignBots';
it('pacing', () => {
  const rows: string[] = [];
  const offsets = (process.env.OFFS ?? '0,1,2,3,4,5,6,7').split(',').map(Number);
  for (const weaponId of ['wpn_beam', 'wpn_spread'] as const) {
    CONTENT_REGISTRY.sectorOrder.forEach((sid, index) => {
      const vals: string[] = [];
      for (const off of offsets) {
        const world = createCampaignWorld({ style: 'mastered', seed: 20260410 + index + 100 * off, startSectorId: sid, maxSectorIndex: index, p1WeaponId: weaponId, startWeaponLevel: 6 } as any);
        let pre = 0, empty = 0, cur = 0, maxS = 0;
        for (let t = 0; t < 12_000; t++) {
          if (world.phase === 'RefitOffer' && world.refitOffer.active) { if (pickRefitOfferForBot(world, CONTENT_REGISTRY).length === 0) break; continue; }
          if (world.phase !== 'Playing' || world.timeline.isBossSegment || world.boss.active) break;
          stepWorld(world, campaignBotInput('mastered', world, 0, 0), 0, CONTENT_REGISTRY, { maxSectorIndex: index } as any);
          if (world.timeline.isBossSegment || world.boss.active) break;
          pre++;
          const vis = world.pools.enemies.some((e: any) => e.active && e.hpSub > 0 && e.x >= -2_048 && e.x <= PLAYFIELD_W_FX + 2_048 && e.y >= -4_096 && e.y <= PLAYFIELD_H_FX);
          if (vis) cur = 0; else { empty++; cur++; if (cur > maxS) maxS = cur; }
        }
        vals.push(`${(100 * empty / Math.max(1, pre)).toFixed(1)}/${maxS}`);
      }
      rows.push(`${weaponId} ${sid} ${vals.join(' ')}`);
    });
  }
  writeFileSync(process.env.EXP_OUT!, rows.join('\n') + '\n');
});
