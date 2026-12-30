/**
 * Refit v2 W5: Gold Rush lifts the sortie-multiplier cap by as much as it lifts the medal chain (×2.5 → ×4.0), so the
 * longer chain pays at every Threat rank instead of being clipped by the Threat cap.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { MEDAL_CHAIN_MAX_BPS, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { createWorldState, type WorldState } from '@sim/state/world';
import { computeSortieMultiplierBps, medalChainMaxBps } from '@sim/systems/economy';
import { applyDraftCommandToWorld, openSectorRefitOffer } from '@sim/systems/progression';
import { installPilotModules } from '@sim/systems/refitOffer';
import { createV07WorldInit } from './bots/campaignBots';

function worldAtChain(goldRush: boolean, chainBps: number): WorldState {
  const world = createWorldState(
    createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', registry: CONTENT_REGISTRY, weapons: ['wpn_spread', null], mode: 'solo' }),
  );
  if (goldRush) installPilotModules(world.players[0], ['sys_tac_gold_rush'], CONTENT_REGISTRY);
  world.economy.medalChainBps = chainBps;
  world.economy.grazeMomentumBps = 0;
  world.economy.shatterDebtBps = 0;
  return world;
}

describe('Refit v2 — Gold Rush sortie cap', () => {
  it('a full Gold Rush chain pays more than a full plain chain at Threat 0', () => {
    expect(worldAtChain(false, MEDAL_CHAIN_MAX_BPS).rules.threatRank).toBe(0);
    const plain = computeSortieMultiplierBps(worldAtChain(false, MEDAL_CHAIN_MAX_BPS), CONTENT_REGISTRY);
    const rush = computeSortieMultiplierBps(worldAtChain(true, SYSTEM_MODULE_PARAMS.goldRushChainMaxBps), CONTENT_REGISTRY);
    expect(rush - plain).toBe(SYSTEM_MODULE_PARAMS.goldRushChainMaxBps - MEDAL_CHAIN_MAX_BPS);
  });

  it('without Gold Rush the cap is unchanged', () => {
    const world = worldAtChain(false, MEDAL_CHAIN_MAX_BPS);
    world.economy.grazeMomentumBps = 50_000;
    const capped = computeSortieMultiplierBps(world, CONTENT_REGISTRY);
    world.economy.grazeMomentumBps = 60_000;
    expect(computeSortieMultiplierBps(world, CONTENT_REGISTRY)).toBe(capped);
  });

  it('swapping Gold Rush out settles the chain and the shatter debt under the new cap once the bay closes', () => {
    const rushCap = SYSTEM_MODULE_PARAMS.goldRushChainMaxBps;
    for (const keep of [true, false]) {
      const world = worldAtChain(true, rushCap);
      world.economy.shatterDebtBps = rushCap;
      expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
      if (!keep) installPilotModules(world.players[0], [], CONTENT_REGISTRY);
      for (let i = 0; i < 12 && world.phase === 'RefitOffer'; i++) {
        expect(world.economy.medalChainBps, 'untouched while the bay is open').toBe(rushCap);
        expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
      }
      expect(world.phase).toBe('Playing');
      const cap = keep ? rushCap : MEDAL_CHAIN_MAX_BPS;
      expect(medalChainMaxBps(world)).toBe(cap);
      expect([world.economy.medalChainBps, world.economy.shatterDebtBps]).toEqual([cap, cap]);
    }
  });
});
