// d1 bench (m2 bench method, m2/evidence/lib.ts helpers): pilot at (135, 288) px vs a 1e9-HP scout dummy.
// Scenarios: S_<gap>_<dx> pinned target; MOV = target sweeping x 40..230 px at 2 px/t, 150 px ahead, pilot static;
// MOVT = same, pilot tracking the target's x (2 px deadzone). 60 t warm-up, 600 t window, bare tier.
// Env: EXP_OUT, CF (d1 lib.ts grammar, applied to wpn_beam), WEAPONS, LEVELS, TAG.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CX, INPUT_BIT, PX, benchWorld, clearField, spawnDummy, step, tableDps } from '@exp/lib';
import { registryFromEnv } from './lib';

const WARM = 60, WIN = 600;
const WLIST = (process.env.WEAPONS ?? 'wpn_beam,wpn_flame,wpn_spread,wpn_seeker,wpn_flamer').split(',');
const LEVELS = (process.env.LEVELS ?? '1,2,3,4,5,6').split(',').map(Number);
const SCENS = (process.env.SCENS ?? 'S_120_0,S_120_10,S_120_20,S_120_40,S_200_0,S_200_20,MOV,MOVT').split(',');

function run(reg: any, weapon: string, level: number, scen: string): number {
  const world = benchWorld(reg, weapon, level, 0);
  const p = world.players[0];
  const tgt = spawnDummy(world, reg, 'enemy_scout_fighter');
  tgt.hpSub = 1_000_000_000; tgt.maxHpSub = 1_000_000_000;
  let total = 0;
  const m = /^S_(\d+)_(-?\d+)$/.exec(scen);
  const gap = m ? Number(m[1]) : 150, dx = m ? Number(m[2]) : 0;
  let mx = 40 * PX, mdir = 1;
  for (let t = 0; t < WARM + WIN; t++) {
    let input = INPUT_BIT.FIRE;
    if (m) { tgt.x = CX + dx * PX; tgt.y = p.y - gap * PX; }
    else {
      mx += mdir * 2 * PX; if (mx > 230 * PX) mdir = -1; if (mx < 40 * PX) mdir = 1;
      tgt.x = mx; tgt.y = 288 * PX - 150 * PX;
      if (scen === 'MOVT') { if (p.x < tgt.x - 512) input |= INPUT_BIT.RIGHT; else if (p.x > tgt.x + 512) input |= INPUT_BIT.LEFT; }
      else p.x = CX;
      p.y = 288 * PX;
    }
    tgt.vx = 0; tgt.vy = 0;
    if ('leadInTicks' in tgt) tgt.leadInTicks = 0;
    p.iFrames = Math.max(p.iFrames, 2);
    p.weaponLevel = level;
    const hp0 = tgt.hpSub;
    step(world, input, reg);
    clearField(world, tgt);
    if (t >= WARM) total += hp0 - tgt.hpSub;
  }
  return Math.round((total / 100) * 60 / WIN);
}

it('d1 bench', () => {
  const reg = registryFromEnv() as any;
  for (const w of WLIST) for (const lv of LEVELS) {
    const row: any = { tag: process.env.TAG ?? '', cf: process.env.CF ?? null, weapon: w, level: lv, table: Math.round(tableDps(reg, w, lv)) };
    for (const s of SCENS) row[s] = run(reg, w, lv, s);
    appendFileSync(process.env.EXP_OUT!, JSON.stringify(row) + '\n');
  }
});
