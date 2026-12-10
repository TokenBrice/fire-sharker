/**
 * Refit v2 W5 (C4) — planted N2 anchors and N3 orbiters own their hits (anchor pulses, the orbiter stepper). The
 * generic shot-vs-enemy and ordnance-intercept passes skip them, so a contact never spends their pierce: Solar Flare's
 * 240-tick bomb anchor and an orbiting blade survive an enemy sitting on them.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponId } from '@content/types';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { ANCHOR_STATE, SHOT_BEHAVIOR, plantOrRefreshAnchor, spawnOrbiter, type V07ShotSlotView } from '@sim/systems/weapons/index';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss1',
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
const SOLAR_FLARE = bit('wu_flamer_nova_1') | bit('wu_flamer_nova_2') | bit('wu_flamer_nova_3');
const HP = 1_000_000;

function makeWorld(weaponId: WeaponId, mask: number): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: [weaponId, null], startWeaponLevel: 6, registry: QUIET });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(135);
  p.y = p.prevY = fxFromInt(300);
  p.iFrames = 100_000;
  return world;
}

function foeAt(world: WorldState, x: number, y: number): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = 'air';
  e.path = 'straight';
  e.x = e.spawnX = x;
  e.y = e.spawnY = y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = HP;
  e.radiusFx = fxFromInt(8);
  e.attackTimers.length = 0;
  e.shutterOpen = true;
  e.armorBps = 0;
  return e;
}

function planted(world: WorldState): V07ShotSlotView[] {
  return (world.pools.playerShots as V07ShotSlotView[]).filter(
    (s) => s.active && s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED,
  );
}

describe('planted anchors and orbiters own their hits', () => {
  it('Solar Flare: the bomb anchor survives a foe sitting on it and keeps pulsing for its full life', () => {
    const world = makeWorld('wpn_flamer', SOLAR_FLARE);
    world.players[0].bombs = 1;
    stepWorld(world, INPUT_BIT.BOMB, 0, QUIET);
    stepWorld(world, 0, 0, QUIET);
    const anchors = planted(world);
    expect(anchors).toHaveLength(1);
    const anchor = anchors[0]!;
    expect(anchor.pierceRemaining).toBe(0);
    const foe = foeAt(world, anchor.x, anchor.y);
    for (let t = 0; t < 120; t++) {
      stepWorld(world, 0, 0, QUIET);
      foe.x = foe.spawnX;
      foe.y = foe.spawnY;
      expect(anchor.active, `tick ${t}`).toBe(true);
    }
    expect(foe.hpSub).toBeLessThan(HP); // the pulses still land
  });

  it('the generic passes skip a planted anchor and an orbiter (no contact hit, no pierce spent)', () => {
    const world = makeWorld('wpn_spread', 0);
    const p = world.players[0];
    const ctx = getLiveOverhaulContext(world, QUIET);
    const anchor = plantOrRefreshAnchor(ctx, p, p.x, p.y - fxFromInt(80), 240, fxFromInt(20), 15, 500, 1, fxFromInt(8))!;
    const orbiter = spawnOrbiter(ctx, p, fxFromInt(24), 12, 500, 600, true, 0)!;
    const onAnchor = foeAt(world, anchor.x, anchor.y);
    const onOrbiter = foeAt(world, orbiter.x, orbiter.y);
    const missile = world.pools.enemyBullets[allocEnemyBullet(world)]!;
    missile.x = orbiter.x;
    missile.y = orbiter.y;
    missile.radiusFx = 512;
    missile.maxAgeTicks = 6_000;
    missile.ordnanceKind = 'missile';
    missile.hpSub = missile.maxHpSub = 1_000;
    world.tick += 1;
    stepPlayerDamageAndKills(world, QUIET, ctx);
    expect([anchor.active, orbiter.active]).toEqual([true, true]);
    expect([onAnchor.hpSub, onOrbiter.hpSub]).toEqual([HP, HP]);
    expect(missile.hpSub).toBe(1_000);
  });
});
