// Throwaway (wave12 diag CORE_S1_TTK): controlled Lv1 time-to-kill bench. One enemy pinned straight ahead of a
// stationary firing pilot (x = centre, y = 288 px) at a fixed gap; every other enemy / enemy bullet is removed each
// tick and the pilot is kept invulnerable. Reports ticks from the first trigger tick to the kill. Env: EXP_OUT.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY } from '@content/registry';
import { INPUT_BIT, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createCampaignWorld } from '@bots/campaignBots';

const WEAPONS = ['wpn_flamer', 'wpn_spread', 'wpn_beam', 'wpn_seeker', 'wpn_flame'] as const;
const ENEMIES = ['enemy_infantry_squad', 'enemy_light_tank', 'enemy_scout_fighter', 'enemy_flank_interceptor', 'enemy_aa_turret', 'enemy_missile_corvette'] as const;

function ttk(weapon: string, enemyId: string, hpScaleBps: number, gapPx: number, xOffPx: number): number {
  const reg: any = CONTENT_REGISTRY;
  const world: any = createCampaignWorld({ style: 'mastered', seed: 1, startSectorId: 'sec_1_emerald_foothills', p1WeaponId: weapon as any, startWeaponLevel: 1 } as any);
  const p = world.players[0];
  const clear = () => {
    for (const e of world.pools.enemies) e.active = false;
    for (const b of world.pools.enemyBullets) b.active = false;
  };
  clear();
  // Park the pilot at (centre, 288 px) without firing.
  for (let t = 0; t < 400; t++) {
    const ty = 288 * 256;
    let m = 0;
    if (p.x < (PLAYFIELD_W_FX >> 1) - 256) m |= INPUT_BIT.RIGHT; else if (p.x > (PLAYFIELD_W_FX >> 1) + 256) m |= INPUT_BIT.LEFT;
    if (p.y < ty - 256) m |= INPUT_BIT.DOWN; else if (p.y > ty + 256) m |= INPUT_BIT.UP;
    stepWorld(world, m, 0, reg, { maxSectorIndex: 0 } as any);
    clear();
    for (const s of world.pools.playerShots) s.active = false;
  }
  spawnEnemyFromEvent(world, { atTick: 0, enemyId: enemyId as any, count: 1, spacingTicks: 0, xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps, path: 'scroll_ground' } as any, 0, reg);
  const target = world.pools.enemies.find((e: any) => e.active && e.enemyId === enemyId);
  const tx = p.x + xOffPx * 256, ty = p.y - gapPx * 256;
  for (let t = 0; t < 1_200; t++) {
    target.x = tx; target.y = ty; target.vx = 0; target.vy = 0; target.leadInTicks = 0;
    p.iFrames = Math.max(p.iFrames, 2);
    stepWorld(world, INPUT_BIT.FIRE, 0, reg, { maxSectorIndex: 0 } as any);
    for (const e of world.pools.enemies) if (e !== target) e.active = false;
    for (const b of world.pools.enemyBullets) b.active = false;
    if (!target.active || target.hpSub <= 0 || target.enemyId !== enemyId) return t + 1;
  }
  return 9_999;
}

it('ttk', () => {
  const rows: string[] = ['weapon,enemy,hpScaleBps,gapPx,xOffPx,ticks'];
  for (const w of WEAPONS) for (const en of ENEMIES) for (const hp of [10_000, 6_000]) for (const gap of [100, 200]) for (const xo of [0, 12]) {
    rows.push(`${w},${en},${hp},${gap},${xo},${ttk(w, en, hp, gap, xo)}`);
  }
  writeFileSync(process.env.EXP_OUT!, rows.join('\n') + '\n');
});
