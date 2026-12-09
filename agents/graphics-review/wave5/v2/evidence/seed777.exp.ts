import { vi, it } from 'vitest';
import { readFileSync } from 'node:fs';
const VARIANT = process.env.VARIANT ?? 'pinned';
vi.mock('@content/enemyHitGeometry', async (importOriginal) => {
  const orig: any = await importOriginal();
  const regen = JSON.parse(readFileSync(__dirname + '/regen.json', 'utf8'));
  const t: any = { ...orig.ENEMY_ART_GEOMETRY };
  const only = (process.env.ROWS ?? '').split(',').filter(Boolean);
  const except = (process.env.EXCEPT ?? '').split(',').filter(Boolean);
  if (VARIANT === 'regen') for (const k of Object.keys(regen)) if (!except.includes(k)) t[k] = regen[k];
  if (VARIANT === 'rows') for (const k of only) t[k] = regen[k];
  if (VARIANT === 'body') for (const k of Object.keys(t)) if (t[k]) t[k] = { ...t[k], shotHitRadiusFx: undefined };
  return { ...orig, ENEMY_ART_GEOMETRY: t };
});
it('seed sweep', async () => {
  const { Sector1BotDriver } = await import('../../../../../tests/sim/bots/sector1Bots');
  const seeds = (process.env.SEEDS ?? '777').split(',').map(Number);
  const weapons = (process.env.WEAPONS ?? 'wpn_spread').split(',');
  for (const seed of seeds) for (const w of weapons) {
    const d = new Sector1BotDriver('lowHold', seed, w as any);
    let bossStart = 0, def = 0, lvl = -1, kills = 0, hs = 0, dronesKilled = 0;
    while (d.world.phase === 'Playing' || d.world.phase === 'RefitOffer') {
      if (!d.resolveOffer()) {
        const before = d.world.hitStopTicks;
        d.step();
        if (before > 0 && bossStart && !def) hs++;
        if (!bossStart && d.world.boss.active) { bossStart = d.world.tick; lvl = d.world.players[0].weaponLevel; kills = d.world.players[0].stats.kills; }
        if (bossStart && !def) for (const ev of (d.world.events as any).items ?? []) {}
        if (!def && d.world.boss.defeated) def = d.world.tick;
        if (process.env.TRACE && bossStart && !def) {
          const ph = d.world.boss.phaseIndex;
          if (ph !== (globalThis as any).__ph) { (globalThis as any).__ph = ph; console.log(`TRACE phase=${ph} t=${d.world.tick - bossStart} core=${d.world.boss.coreHpSub} hp=${d.world.players[0].lives} y=${d.world.players[0].y>>8}`); }
          if (process.env.TRACE2 && (d.world.tick - bossStart) % 50 === 0 && d.world.tick - bossStart > 2150 && d.world.tick - bossStart < 3150) console.log(`TRACE2 t=${d.world.tick - bossStart} px=${d.world.players[0].x>>8} py=${d.world.players[0].y>>8} bx=${d.world.boss.x>>8} by=${d.world.boss.y>>8} core=${d.world.boss.coreHpSub} parts=${d.world.pools.enemies.filter((e: any)=>e.active&&e.bossPartId!==null&&e.hpSub>0).length}`);
          const adds = d.world.pools.enemies.filter((e: any) => e.active && e.bossPartId === null && e.enemyId).map((e: any) => e.enemyId.replace('enemy_','')).join(',');
          if (adds !== (globalThis as any).__adds) { (globalThis as any).__adds = adds; console.log(`TRACE t=${d.world.tick - bossStart} adds=[${adds}] core=${d.world.boss.coreHpSub}`); }
        }
      }
      if (d.world.tick >= 20000) break;
    }
    console.log(`RESULT variant=${VARIANT} rows=${process.env.ROWS ?? ''} except=${process.env.EXCEPT ?? ''} seed=${seed} ${w} bossStart=${bossStart} lvl=${lvl} kills=${kills} fight=${def - bossStart} hsInFight=${hs} phase=${d.world.phase}`);
  }
});
