/**
 * Fire Sharker v0.8 R2.2 — Multi-pickup cluster layout unit tests (must-fix 1).
 *
 * Verifies:
 *  - minimum centre spacing >= 10 px (2_560 Fx) across all cluster counts (no overlapping coins),
 *  - lateral bias >= 18 px (4_608 Fx) off the credited pilot's X at spawn time, choosing the side
 *    with more room inside [8, 262] px,
 *  - playfield clamp [8, 262] x [10, 350] px without wall pile-up,
 *  - co-op kill credit (`e.lastHitPilot`, including squadron wipes, combined cache+medalCount, and
 *    cascade-destroyed linked turrets),
 *  - strict determinism and zero RNG consumption.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  FX_SCALE,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_W_FX,
} from '@sim/constants';
import { allocEnemy } from '@sim/state/pools';
import { computeStateHash, createWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import {
  PICKUP_CLUSTER_LATERAL_BIAS_FX,
  PICKUP_CLUSTER_SPACING_FX,
  PICKUP_SPAWN_MAX_X_FX,
  PICKUP_SPAWN_MIN_X_FX,
  spawnPickupCluster,
} from '@sim/systems/economy';
import { registerFormationMember } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init } from './bots/campaignBots';

const MIN_SPACING_FX = 10 * FX_SCALE; // 2_560 Fx (10 px)
const MIN_SPACING_SQ = MIN_SPACING_FX * MIN_SPACING_FX;

function activePickups(world: WorldState) {
  return world.pools.pickups.filter((pk) => pk.active);
}

function minPairwiseDistSq(coords: readonly { x: number; y: number }[]): number {
  let minSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < coords.length; i++) {
    for (let j = i + 1; j < coords.length; j++) {
      const dx = coords[i]!.x - coords[j]!.x;
      const dy = coords[i]!.y - coords[j]!.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < minSq) minSq = dSq;
    }
  }
  return minSq;
}

function makeSoloWorld(pilotXPx = 135): WorldState {
  const world = createWorldState(
    createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', null] }),
  );
  world.players[0].x = pilotXPx * FX_SCALE;
  world.players[0].y = 300 * FX_SCALE;
  return world;
}

function makeCoopWorld(p1XPx: number, p2XPx: number): WorldState {
  const world = createWorldFromV07Init(
    createV07WorldInit({
      seed: 42,
      sectorId: 'sec_1_emerald_foothills',
      mode: 'coop',
      weapons: ['wpn_flamer', 'wpn_spread'],
    }),
  );
  world.players[0].x = p1XPx * FX_SCALE;
  world.players[0].y = 300 * FX_SCALE;
  world.players[1].x = p2XPx * FX_SCALE;
  world.players[1].y = 300 * FX_SCALE;
  return world;
}

describe('v0.8 R2.2 pickup cluster layout (must-fix 1)', () => {
  it('spaces every coin pair >= 10 px apart for cluster counts 2..10 without altering count, value or drift', () => {
    for (const count of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const world = makeSoloWorld(135);
      spawnPickupCluster(world, 'medal', count, 135 * FX_SCALE, 160 * FX_SCALE, 200, 0);
      const pks = activePickups(world);
      expect(pks, `count=${count}`).toHaveLength(count);
      for (const pk of pks) {
        expect(pk.kind).toBe('medal');
        expect(pk.value).toBe(200);
        expect(pk.vx).toBe(0);
        expect(pk.vy).toBe(160);
      }
      const minSq = minPairwiseDistSq(pks);
      expect(minSq, `count=${count} min pairwise spacing >= 10 px`).toBeGreaterThanOrEqual(MIN_SPACING_SQ);
      if (count === 5) {
        expect(minSq).toBeGreaterThanOrEqual(PICKUP_CLUSTER_SPACING_FX * PICKUP_CLUSTER_SPACING_FX);
      }
    }

    // Single-pickup events delegate directly to spawnPickup with no lateral shift.
    const solo = makeSoloWorld(135);
    spawnPickupCluster(solo, 'medal', 1, 135 * FX_SCALE, 160 * FX_SCALE, 200, 0);
    const single = activePickups(solo);
    expect(single).toHaveLength(1);
    expect(single[0]!.x).toBe(135 * FX_SCALE);
    expect(single[0]!.y).toBe(160 * FX_SCALE);
  });

  it('biases clusters >= 18 px laterally off the collecting pilot X toward the side with more room in [8, 262] px', () => {
    // Pilot left of centre (x = 90 px): roomRight = 172 > roomLeft = 82 -> cluster goes RIGHT.
    const leftWorld = makeSoloWorld(90);
    spawnPickupCluster(leftWorld, 'medal', 5, 90 * FX_SCALE, 160 * FX_SCALE, 0, 0);
    const leftPks = activePickups(leftWorld);
    expect(leftPks).toHaveLength(5);
    const leftMinX = Math.min(...leftPks.map((pk) => pk.x));
    expect(leftMinX).toBe(90 * FX_SCALE + PICKUP_CLUSTER_LATERAL_BIAS_FX);
    for (const pk of leftPks) {
      expect(pk.x - 90 * FX_SCALE).toBeGreaterThanOrEqual(PICKUP_CLUSTER_LATERAL_BIAS_FX);
    }

    // Pilot right of centre (x = 180 px): roomLeft = 172 > roomRight = 82 -> cluster goes LEFT.
    const rightWorld = makeSoloWorld(180);
    spawnPickupCluster(rightWorld, 'medal', 5, 180 * FX_SCALE, 160 * FX_SCALE, 0, 0);
    const rightPks = activePickups(rightWorld);
    expect(rightPks).toHaveLength(5);
    const rightMaxX = Math.max(...rightPks.map((pk) => pk.x));
    expect(rightMaxX).toBe(180 * FX_SCALE - PICKUP_CLUSTER_LATERAL_BIAS_FX);
    for (const pk of rightPks) {
      expect(180 * FX_SCALE - pk.x).toBeGreaterThanOrEqual(PICKUP_CLUSTER_LATERAL_BIAS_FX);
    }

    // Exact centre tie (x = 135 px, roomLeft === roomRight === 127 px): deterministic tie-break goes RIGHT.
    const midWorld = makeSoloWorld(135);
    spawnPickupCluster(midWorld, 'medal', 5, 135 * FX_SCALE, 160 * FX_SCALE, 0, 0);
    const midPks = activePickups(midWorld);
    expect(Math.min(...midPks.map((pk) => pk.x))).toBe(135 * FX_SCALE + PICKUP_CLUSTER_LATERAL_BIAS_FX);

    // Far-flank kill already clear of the shot column stays near the kill on that side when room permits.
    const flankWorld = makeSoloWorld(140);
    spawnPickupCluster(flankWorld, 'medal', 5, 220 * FX_SCALE, 160 * FX_SCALE, 0, 0);
    const flankPks = activePickups(flankWorld);
    expect(Math.min(...flankPks.map((pk) => pk.x))).toBeGreaterThanOrEqual(140 * FX_SCALE + PICKUP_CLUSTER_LATERAL_BIAS_FX);
    const flankMeanX = flankPks.reduce((s, pk) => s + pk.x, 0) / flankPks.length;
    expect(Math.abs(flankMeanX - 220 * FX_SCALE)).toBeLessThanOrEqual(2 * FX_SCALE);
  });

  it('keeps every coin inside [8, 262] x [10, 350] px without wall pile-up across extreme edges', () => {
    const pilotXs = [8, 15, 50, 135, 220, 255, 262];
    const spawnXs = [0, 8, 135, 262, 270];
    const spawnYs = [0, 10, 180, 350, 360];

    for (const count of [2, 5, 10]) {
      for (const pilotXPx of pilotXs) {
        for (const spawnXPx of spawnXs) {
          for (const spawnYPx of spawnYs) {
            const world = makeSoloWorld(pilotXPx);
            spawnPickupCluster(world, 'medal', count, spawnXPx * FX_SCALE, spawnYPx * FX_SCALE, 0, 0);
            const pks = activePickups(world);
            expect(pks).toHaveLength(count);
            for (const pk of pks) {
              expect(pk.x).toBeGreaterThanOrEqual(PICKUP_SPAWN_MIN_X_FX);
              expect(pk.x).toBeLessThanOrEqual(PICKUP_SPAWN_MAX_X_FX);
              expect(pk.y).toBeGreaterThanOrEqual(PLAYER_MIN_Y_FX);
              expect(pk.y).toBeLessThanOrEqual(PLAYER_MAX_Y_FX);
              expect(Math.abs(pk.x - pilotXPx * FX_SCALE)).toBeGreaterThanOrEqual(PICKUP_CLUSTER_LATERAL_BIAS_FX);
            }
            expect(minPairwiseDistSq(pks)).toBeGreaterThanOrEqual(MIN_SPACING_SQ);
          }
        }
      }
    }
  });

  it('credits the killing pilot in 2P co-op for squadron wipes, combined cache+medalCount, and linked turrets', () => {
    // 1. Direct cluster credit: P1 at x=70 (more room right), P2 at x=210 (more room left).
    const wP1 = makeCoopWorld(70, 210);
    spawnPickupCluster(wP1, 'medal', 5, 70 * FX_SCALE, 140 * FX_SCALE, 0, 0);
    const p1Pks = activePickups(wP1);
    expect(Math.min(...p1Pks.map((pk) => pk.x))).toBe(70 * FX_SCALE + PICKUP_CLUSTER_LATERAL_BIAS_FX);

    const wP2 = makeCoopWorld(70, 210);
    spawnPickupCluster(wP2, 'medal', 5, 210 * FX_SCALE, 140 * FX_SCALE, 0, 1);
    const p2Pks = activePickups(wP2);
    expect(Math.max(...p2Pks.map((pk) => pk.x))).toBe(210 * FX_SCALE - PICKUP_CLUSTER_LATERAL_BIAS_FX);

    // 2. End-to-end squadron wipe killed by P2 at P2's shot column (x=210 px).
    const wSquad = makeCoopWorld(70, 210);
    const idx = allocEnemy(wSquad);
    expect(idx).toBeGreaterThanOrEqual(0);
    const scout = wSquad.pools.enemies[idx]!;
    scout.enemyId = 'enemy_scout_fighter';
    scout.x = 210 * FX_SCALE;
    scout.y = 120 * FX_SCALE;
    scout.hpSub = 0;
    scout.lastHitPilot = 1;
    scout.formationId = 3;
    scout.formationDrop = 'medal_cache';
    registerFormationMember(wSquad.timeline, 3, 1, 0);
    stepPlayerDamageAndKills(wSquad, CONTENT_REGISTRY, getLiveOverhaulContext(wSquad, CONTENT_REGISTRY));
    const squadPks = activePickups(wSquad);
    expect(squadPks).toHaveLength(5);
    expect(Math.max(...squadPks.map((pk) => pk.x))).toBe(210 * FX_SCALE - PICKUP_CLUSTER_LATERAL_BIAS_FX);
    expect(minPairwiseDistSq(squadPks)).toBeGreaterThanOrEqual(MIN_SPACING_SQ);

    // 3. Combined guaranteedDrop ('medal_cache' = 5) + medalCount (5) on enemy_sea_convoy = 10 non-overlapping coins.
    const wConvoy = makeCoopWorld(70, 210);
    const cIdx = allocEnemy(wConvoy);
    const convoy = wConvoy.pools.enemies[cIdx]!;
    convoy.enemyId = 'enemy_sea_convoy';
    convoy.x = 210 * FX_SCALE;
    convoy.y = 150 * FX_SCALE;
    convoy.hpSub = 0;
    convoy.lastHitPilot = 1;
    convoy.guaranteedDrop = 'medal_cache';
    convoy.medalCount = 5;
    stepPlayerDamageAndKills(wConvoy, CONTENT_REGISTRY, getLiveOverhaulContext(wConvoy, CONTENT_REGISTRY));
    const convoyPks = activePickups(wConvoy);
    expect(convoyPks).toHaveLength(10);
    expect(Math.max(...convoyPks.map((pk) => pk.x))).toBe(210 * FX_SCALE - PICKUP_CLUSTER_LATERAL_BIAS_FX);
    expect(minPairwiseDistSq(convoyPks)).toBeGreaterThanOrEqual(MIN_SPACING_SQ);

    // 4. Cascade-destroyed linked turret inherits parent's lastHitPilot when turret.lastHitPilot === -1.
    const wCascade = makeCoopWorld(70, 210);
    const pIdx = allocEnemy(wCascade);
    const parent = wCascade.pools.enemies[pIdx]!;
    parent.enemyId = 'enemy_heavy_cruiser';
    parent.x = 210 * FX_SCALE;
    parent.y = 140 * FX_SCALE;
    parent.hpSub = 0;
    parent.lastHitPilot = 1;
    parent.medalCount = 0;
    const tIdx = allocEnemy(wCascade);
    const turret = wCascade.pools.enemies[tIdx]!;
    turret.enemyId = 'enemy_heavy_turret';
    turret.parentEnemyUid = parent.uid;
    turret.x = 210 * FX_SCALE;
    turret.y = 155 * FX_SCALE;
    turret.hpSub = 10_000;
    turret.lastHitPilot = -1;
    turret.medalCount = 3;
    stepPlayerDamageAndKills(wCascade, CONTENT_REGISTRY, getLiveOverhaulContext(wCascade, CONTENT_REGISTRY));
    const turretPks = activePickups(wCascade);
    expect(turretPks).toHaveLength(3);
    expect(Math.max(...turretPks.map((pk) => pk.x))).toBe(210 * FX_SCALE - PICKUP_CLUSTER_LATERAL_BIAS_FX);
    expect(minPairwiseDistSq(turretPks)).toBeGreaterThanOrEqual(MIN_SPACING_SQ);
  });

  it('is strictly deterministic and consumes zero PRNG draws', () => {
    const a = makeSoloWorld(110);
    const b = makeSoloWorld(110);
    const simBefore = a.simRng.state;
    const lootBefore = a.lootRng.state;

    spawnPickupCluster(a, 'medal', 5, 110 * FX_SCALE, 140 * FX_SCALE, 0, 0);
    spawnPickupCluster(b, 'medal', 5, 110 * FX_SCALE, 140 * FX_SCALE, 0, 0);

    expect(a.simRng.state).toBe(simBefore);
    expect(a.lootRng.state).toBe(lootBefore);
    expect(activePickups(a).map((pk) => [pk.x, pk.y])).toEqual(activePickups(b).map((pk) => [pk.x, pk.y]));
    expect(computeStateHash(a)).toBe(computeStateHash(b));
    expect(PLAYFIELD_W_FX - PICKUP_SPAWN_MAX_X_FX).toBe(PICKUP_SPAWN_MIN_X_FX);
  });
});
