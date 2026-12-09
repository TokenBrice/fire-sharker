// e3 diagnostic: Core S1 only, human presets. Per P-carrier (enemy spawned with guaranteedDrop 'power'):
// killed or not; plus P icons collected (weapon_level_up + power_pickup events). One JSON line per run.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getEvents } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import { createV07WorldInit, createWorldFromV07Init } from '../../../../tests/sim/bots/campaignBots';
import { HumanBotController, pickRefitOfferForHuman, resolveHumanParams } from '../../../../tests/sim/bots/humanBots';
import { DEFAULT_SEEDS_12 } from '../../../../tests/sim/bots/balanceHarness';

const SECTOR = (process.env.SECTOR ?? 'sec_1_emerald_foothills') as 'sec_1_emerald_foothills';
const START_LV = Number(process.env.START_LV ?? 1) as 1;
it('p diag', () => {
  for (const preset of ['average', 'skilled'] as const) for (const weapon of ['wpn_flamer', 'wpn_beam', 'wpn_spread', 'wpn_flame'] as const) for (const seed of DEFAULT_SEEDS_12) {
    const idx = CONTENT_REGISTRY.sectorOrder.indexOf(SECTOR);
    const world = createWorldFromV07Init(createV07WorldInit({ seed, sectorId: SECTOR, weapons: [weapon, null], startWeaponLevel: START_LV, maxSectorIndex: idx, threatRank: 0 }), CONTENT_REGISTRY);
    const bot = new HumanBotController(resolveHumanParams(preset), seed);
    const carriers = new Map<number, { id: string; seg: number; hp: number; x: number; y: number; gone: boolean; dropped: boolean }>();
    let collected = 0, pSpawned = 0;
    const spSeg: number[] = [], colSeg: number[] = [];
    const pActive = new Set<number>();
    while (world.tick < 18_000) {
      if (world.phase === 'RefitOffer' && world.refitOffer.active) { if (pickRefitOfferForHuman(world, seed, CONTENT_REGISTRY).length === 0) break; continue; }
      if (world.phase !== 'Playing') break;
      stepWorld(world, bot.nextInput(world, 0, CONTENT_REGISTRY), 0, CONTENT_REGISTRY, { maxSectorIndex: idx });
      const live = new Set<number>();
      for (const e of world.pools.enemies) {
        if (!e.active || e.guaranteedDrop !== 'power') continue;
        live.add(e.uid);
        const c = carriers.get(e.uid) ?? { id: e.enemyId, seg: world.timeline.segmentIndex, hp: 0, x: 0, y: 0, gone: false, dropped: false };
        c.hp = Math.round((100 * e.hpSub) / Math.max(1, e.maxHpSub)); c.x = e.x >> 8; c.y = e.y >> 8;
        carriers.set(e.uid, c);
      }
      let newP = 0;
      world.pools.pickups.forEach((pk, i) => {
        if (pk.active && pk.kind === 'power') { if (!pActive.has(i)) { pActive.add(i); pSpawned++; newP++; spSeg.push(world.timeline.segmentIndex); } } else pActive.delete(i);
      });
      for (const [uid, c] of carriers) if (!live.has(uid) && !c.gone) { c.gone = true; if (newP > 0) { c.dropped = true; newP--; } }
      for (const ev of getEvents(world.events)) if ((ev.type === 'weapon_level_up' || ev.type === 'power_pickup') && ev.pilot === 0) { collected++; colSeg.push(world.timeline.segmentIndex); }
    }
    appendFileSync(process.env.EXP_OUT!, JSON.stringify({ preset, weapon, seed, phase: world.phase, lv: world.players[0].weaponLevel, pInTier: world.players[0].pIconsInTier, collected, pSpawned, spSeg, colSeg, carriers: [...carriers.values()].map((c) => `${c.id.replace('enemy_', '')}@s${c.seg}:${c.dropped ? 'K' : 'x'}`) }) + '\n');
  }
});
