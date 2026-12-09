// Throwaway: does a destroyer with hull y = -10 px (bow muzzle +29 px on screen) fire WITHOUT the R2 O1 gate?
// Run with EXP_ROOT=<pre-R2 tree>: if no bullet spawns there, the pre-existing hull-centre onScreen check already
// blocked it and the R2 gate is unreachable.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY } from '@content/registry';
import { ENEMIES } from '@content/enemies';
import { SCROLL_BASE_FX } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { allocEnemy } from '@sim/state/pools';
import { stepWorld } from '@sim/step';
import { initSectorTimeline } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init } from '@bots/campaignBots';
it('o1', () => {
  const sid = 'sec_2_azure_armada' as const;
  const base: any = CONTENT_REGISTRY.sectors[sid];
  const quiet: any = { ...CONTENT_REGISTRY, sectors: { ...CONTENT_REGISTRY.sectors, [sid]: { ...base, segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 100_000, scrollSpeedFx: SCROLL_BASE_FX, events: [] }, ...base.segments.slice(1)] } } };
  const world: any = createWorldFromV07Init(createV07WorldInit({ seed: 404, sectorId: sid, weapons: ['wpn_beam', null], startWeaponLevel: 4 } as any));
  initSectorTimeline(world, sid, 1, quiet, 7);
  world.players[0].x = fxFromInt(135); world.players[0].y = fxFromInt(200);
  const out: string[] = [];
  for (const y of [-10, -1, 0, 5]) {
    for (const b of world.pools.enemyBullets) b.active = false;
    const d: any = world.pools.enemies[allocEnemy(world)];
    const def: any = ENEMIES.enemy_destroyer;
    Object.assign(d, { enemyId: 'enemy_destroyer', layer: def.layer, x: fxFromInt(135), y: fxFromInt(y), hpSub: def.maxHpSub, maxHpSub: def.maxHpSub, radiusFx: def.shotHitRadiusFx ?? def.hitboxRadiusFx, bodyRadiusFx: def.hitboxRadiusFx, path: 'sea_drift', shutterOpen: true, attackTimers: [1, 999] });
    d.spawnX = d.x; d.spawnY = d.y;
    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 1 } as any);
    const n = world.pools.enemyBullets.filter((b: any) => b.active && b.sourceEnemyUid === d.uid).length;
    out.push(`hull y=${y}px (after 1 step y=${(d.y / 256).toFixed(1)}) bullets=${n} timer=${d.attackTimers[0]}`);
    d.active = false;
  }
  writeFileSync(process.env.EXP_OUT!, out.join('\n') + '\n');
});
