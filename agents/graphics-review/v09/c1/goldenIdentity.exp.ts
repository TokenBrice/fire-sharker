// c1 copy of b1/goldenIdentity.exp.ts with an optional CF (c1 cf.ts, e.g. sh44) applied to the stepped registry.
// b1 re-freeze check: replays every golden window (1,000 t, mastered Spread, golden seeds) exactly like
// `generateSectorGoldenReplay` and prints `computeStateHash` with `world.contentHash` forced to 0 at the end,
// so two trees can be compared for gameplay-state identity independent of CONTENT_HASH.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CONTENT_REGISTRY as BASE } from '@content/registry';
import { applyCf } from '@exp/cf';
const CONTENT_REGISTRY = applyCf(BASE as any, process.env.CF) as typeof BASE;
import type { CampaignSectorId } from '@content/types';
import { stepWorld } from '@sim/step';
import { campaignSectorIndexOf, computeStateHash } from '@sim/state/world';
import { campaignBotInput, createV07WorldInit, createWorldFromV07Init, goldenReplaySeedFor, pickRefitOfferForBot } from '../../../../tests/sim/bots/campaignBots';

it('golden identity', () => {
  const ids: CampaignSectorId[] = [...CONTENT_REGISTRY.sectorOrder, ...(CONTENT_REGISTRY.classicSectorOrder ?? [])];
  const out: Record<string, number> = {};
  for (const sectorId of ids) {
    const idx = campaignSectorIndexOf(CONTENT_REGISTRY, sectorId);
    const init = createV07WorldInit({ seed: goldenReplaySeedFor(sectorId) >>> 0, sectorId, weapons: ['wpn_spread', null], maxSectorIndex: idx });
    const world = createWorldFromV07Init(init);
    let bombs = 0; let sawBoss = false;
    for (;;) {
      if (world.phase === 'RefitOffer' && world.refitOffer.active) { if (pickRefitOfferForBot(world).length === 0) break; continue; }
      if (world.phase !== 'Playing' || world.tick >= 1_000) break;
      const mask = campaignBotInput('mastered', world, 0, bombs);
      stepWorld(world, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: idx });
      if (!sawBoss && world.boss.active) { sawBoss = true; bombs = world.players[0].stats.bombsUsed; }
    }
    world.contentHash = 0;
    out[sectorId] = computeStateHash(world);
  }
  appendFileSync(process.env.EXP_OUT!, JSON.stringify({ tree: process.env.TREE, contentHash: CONTENT_REGISTRY.contentHash, hashes: out }) + '\n');
});
