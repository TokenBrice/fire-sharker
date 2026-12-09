// e3: mastered Lv 6 dead-air check (same loop as tests/sim/pacingInvariants.test.ts live gate). Prints, per
// (weapon, sector), the worst pre-boss dead-air ratio over 8 seeds in three modes: full S1 exclusion (seg0 + 285t of
// seg1), seg0-only exclusion, and no exclusion; plus the worst empty streak.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '../../../../tests/sim/bots/campaignBots';

it('dead air', () => {
  const rows: string[] = [];
  for (const weaponId of ['wpn_beam', 'wpn_spread'] as const) {
    for (const sid of CONTENT_REGISTRY.sectorOrder) {
      const sector = CONTENT_REGISTRY.sectors[sid];
      const worst = { full: 0, seg0: 0, none: 0, streak: 0 };
      for (let offset = 0; offset < 8; offset++) {
        const seed = 20260410 + sector.index + 100 * offset;
        const world = createCampaignWorld({ style: 'mastered', seed, startSectorId: sector.id, maxSectorIndex: sector.index, p1WeaponId: weaponId, startWeaponLevel: 6 });
        const acc = { full: [0, 0], seg0: [0, 0], none: [0, 0] };
        let seg1 = 0, cur = 0, maxS = 0;
        for (let t = 0; t < 12_000; t++) {
          if (world.phase === 'RefitOffer' && world.refitOffer.active) { if (pickRefitOfferForBot(world, CONTENT_REGISTRY).length === 0) break; continue; }
          if (world.phase !== 'Playing' || world.timeline.isBossSegment || world.boss.active) break;
          stepWorld(world, campaignBotInput('mastered', world, 0, 0), 0, CONTENT_REGISTRY, { maxSectorIndex: sector.index });
          if (world.timeline.isBossSegment || world.boss.active) break;
          let vis = false;
          for (const e of world.pools.enemies) if (e.active && e.hpSub > 0 && e.x >= -2_048 && e.x <= PLAYFIELD_W_FX + 2_048 && e.y >= -4_096 && e.y <= PLAYFIELD_H_FX) { vis = true; break; }
          if (vis) cur = 0; else { cur++; if (cur > maxS) maxS = cur; }
          const s1 = sector.index === 0, si = world.timeline.segmentIndex;
          let exFull = false;
          if (s1 && si === 0) exFull = true; else if (s1 && si === 1) { if (seg1 < 285) exFull = true; seg1++; }
          const ex = { full: exFull, seg0: s1 && si === 0, none: false };
          for (const k of ['full', 'seg0', 'none'] as const) if (!ex[k]) { acc[k][0]++; if (!vis) acc[k][1]++; }
        }
        for (const k of ['full', 'seg0', 'none'] as const) worst[k] = Math.max(worst[k], acc[k][1] / Math.max(1, acc[k][0]));
        worst.streak = Math.max(worst.streak, maxS);
      }
      rows.push(`${weaponId} ${sid} full=${(worst.full * 100).toFixed(2)}% seg0only=${(worst.seg0 * 100).toFixed(2)}% none=${(worst.none * 100).toFixed(2)}% streak=${worst.streak}`);
    }
  }
  writeFileSync(process.env.EXP_OUT!, rows.join('\n') + '\n');
});
