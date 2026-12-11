import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY as registry } from '@content/registry';
import type { WeaponId } from '@content/types';
import { GAUGE_FULL } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { allocEnemy, type HitSource } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { stepPickupsAndEconomy } from '@sim/systems/economy';
import { installPilotModules } from '@sim/systems/refitOffer';
import { createV07WorldInit } from './bots/campaignBots';

function sortie(weapons: [WeaponId, WeaponId | null] = ['wpn_flamer', 'wpn_spread']): WorldState {
  const world = createWorldState(createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons }));
  for (const p of world.players) p.shieldCharges = 0;
  return world;
}

/** Settle a 10,000-unit air kill at exactly 64 px from P2, without trickle or pickup credit. */
function settle(world: WorldState, pilot: 0 | 1 | -1, source: HitSource = 'shot'): number[] {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.layer = 'air';
  e.x = world.players[1].x;
  e.y = world.players[1].y - fxFromInt(64);
  e.hpSub = 0;
  e.capacitorValue = 10_000;
  e.lastHitPilot = pilot;
  e.lastHitSource = source;
  stepPlayerDamageAndKills(world, registry, getLiveOverhaulContext(world, registry));
  expect(e.active).toBe(false);
  return world.players.map((p) => p.capacitorGauge);
}

describe('kill Capacitor settlement', () => {
  it('doubles only the killing Shrike’s share and applies the partner’s own chassis rate once', () => {
    const world = sortie(['wpn_beam', 'wpn_spread']);
    expect(settle(world, 1)).toEqual([12_500, 20_000]);
    expect(settle(world, 0)).toEqual([25_000, 30_000]);
  });

  it.each(['bomb', 'bomb_shrapnel', 'splash', 'arc', 'shockwave', 'burn'] as const)(
    'shares one %s kill even when its owner cannot bank credit',
    (source) => {
      const world = sortie();
      world.players[0].iFrames = 1;
      expect(settle(world, 0, source)).toEqual([0, 10_000]);
    },
  );

  it('shares an unattributed kill once without awarding a nearby Shrike a bonus', () => {
    expect(settle(sortie(), -1, 'none')).toEqual([10_000, 10_000]);
  });

  it.each(['PendingDeathbomb', 'DownedBeacon', 'SittingOut', 'Eliminated'] as const)(
    'excludes a %s partner without changing the shooter’s share',
    (status) => {
      const world = sortie();
      world.players[1].status = status;
      expect(settle(world, 0)).toEqual([10_000, 0]);
    },
  );

  it('leaves a solo pilot’s ordinary payout unchanged', () => {
    expect(settle(sortie(['wpn_flamer', null]), 0)).toEqual([10_000, 0]);
  });

  it('pays a Rig holder’s close kill as a single 1.5× cell without doubling the partner’s share', () => {
    const world = sortie();
    installPilotModules(world.players[1], ['sys_tac_salvage_rig'], registry);
    expect(settle(world, 1)).toEqual([10_000, 0]);
    const cells = world.pools.pickups.filter((pk) => pk.active && pk.kind === 'shield_cell');
    expect(cells.map((cell) => cell.value)).toEqual([15_000]);
  });

  it('lets a partner collect a cell from a pilot with both Salvage Rig and Graze Battery', () => {
    const world = sortie();
    const [partner, shrike] = world.players;
    installPilotModules(shrike, ['sys_tac_salvage_rig', 'sys_hull_graze_battery'], registry);
    expect(settle(world, 1)).toEqual([10_000, 0]);
    const cell = world.pools.pickups.find((pk) => pk.active && pk.kind === 'shield_cell')!;
    partner.x = cell.x;
    partner.y = cell.y;
    stepPickupsAndEconomy(world, registry);
    expect(partner.capacitorGauge).toBe(25_000);
    expect(settle(world, 0)).toEqual([35_000, 0]);
    expect(world.pools.pickups.some((pk) => pk.active && pk.kind === 'shield_cell')).toBe(false);
  });

  it('pays neither pilot on a ram, with or without a Rig', () => {
    const world = sortie();
    expect(settle(world, 1, 'ram')).toEqual([0, 0]);
    installPilotModules(world.players[1], ['sys_tac_salvage_rig'], registry);
    expect(settle(world, 1, 'ram')).toEqual([0, 0]);
    expect(world.pools.pickups.some((pk) => pk.active && pk.kind === 'shield_cell')).toBe(false);
  });

  it('routes full shields into one 25% bomb share and one Wasp score conversion', () => {
    const world = sortie(['wpn_flamer', 'wpn_seeker']);
    const [shark, wasp] = world.players;
    for (const p of world.players) p.shieldCharges = p.combatStats.maxShieldCharges;
    wasp.waspCapOverflowAccum = GAUGE_FULL - 10_000;
    expect(settle(world, 0)).toEqual([0, 0]);
    expect(shark.bombFragmentGauge).toBe(2_500);
    expect(wasp.waspCapOverflowAccum).toBe(0);
    expect(wasp.bombFragmentGauge).toBe(0);
    expect(world.economy.score).toBe(5_000);
  });
});
