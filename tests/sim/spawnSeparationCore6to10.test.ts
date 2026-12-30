import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE, PLAYFIELD_H_FX } from '@sim/constants';
import { createWorldState, DEFAULT_WORLD_RULES } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { checkCoreStages } from './spawnSeparationScan';
import { initSectorTimeline } from '@sim/systems/timeline';

describe('Spawn separation invariants', () => {
  checkCoreStages(CONTENT_REGISTRY.sectorOrder.slice(5));

  it('Core S10 Reactor Trench (seg5) keeps every flyer hull clear of the narrowing lethal trench walls and keeps the closing pair cold through seg6', () => {
    for (const mode of ['solo', 'coop'] as const) {
      const world = createWorldState({
        mode,
        weapons: mode === 'coop' ? ['wpn_spread', 'wpn_flamer'] : ['wpn_spread', null],
        runSeed: 7,
        contentHash: CONTENT_HASH,
        sectorId: 'sec_10_apex_overlord',
        sectorIndex: 9,
        startWeaponLevel: 1,
        initialAutofire: [false, false],
        registry: CONTENT_REGISTRY,
        rules: { ...DEFAULT_WORLD_RULES, threatRank: 5 },
      });
      initSectorTimeline(world, 'sec_10_apex_overlord', 9, CONTENT_REGISTRY, 5);

      let minHullClearPx = Infinity;
      let worst = '';
      const coldExitUids = new Set<number>();
      let coldExitBullets = 0;
      for (let t = 0; t < 990; t++) {
        for (const p of world.players) {
          if (p.active) {
            p.iFrames = 999;
            p.x = 135 * FX_SCALE;
            p.y = 340 * FX_SCALE;
          }
        }
        if (world.timeline.isBossSegment) break;
        stepWorld(world, 0, 0, CONTENT_REGISTRY);

        for (const e of world.pools.enemies) {
          if (e.active && e.splinePathKey === 'custom:16') coldExitUids.add(e.uid);
        }
        for (const b of world.pools.enemyBullets) {
          if (b.active && coldExitUids.has(b.sourceEnemyUid)) coldExitBullets += 1;
        }

        if (world.timeline.segmentIndex !== 5) continue;
        let wallCount = 0;
        let leftWallEdge = -Infinity;
        let rightWallEdge = Infinity;
        for (const w of world.pools.hazards) {
          if (!w.active || w.kind !== 'trench_wall') continue;
          wallCount++;
          if (w.x < 135 * FX_SCALE) leftWallEdge = Math.max(leftWallEdge, (w.x + w.halfWFx) / FX_SCALE);
          if (w.x > 135 * FX_SCALE) rightWallEdge = Math.min(rightWallEdge, (w.x - w.halfWFx) / FX_SCALE);
        }
        if (wallCount < 2) continue;
        for (const e of world.pools.enemies) {
          if (!e.active || e.bossPartId !== null || e.enemyId === null || e.y < 0 || e.y > PLAYFIELD_H_FX) continue;
          const ex = e.x / FX_SCALE;
          const def = CONTENT_REGISTRY.enemies[e.enemyId];
          const r = (def.shotHitRadiusFx ?? def.hitboxRadiusFx) / FX_SCALE;
          const clearPx = Math.min(ex - leftWallEdge, rightWallEdge - ex) - r;
          if (clearPx < minHullClearPx) {
            minHullClearPx = clearPx;
            worst = `${mode} t=${t} ${e.enemyId} x=${ex.toFixed(1)} walls=[${leftWallEdge.toFixed(1)},${rightWallEdge.toFixed(1)}] r=${r.toFixed(1)}`;
          }
        }
      }
      expect(minHullClearPx, worst).toBeGreaterThanOrEqual(8);
      expect(coldExitUids.size, `${mode} closing trench pair observed`).toBe(2);
      expect(coldExitBullets, `${mode} closing trench pair stays cold through seg5+seg6`).toBe(0);
    }
  });
});
