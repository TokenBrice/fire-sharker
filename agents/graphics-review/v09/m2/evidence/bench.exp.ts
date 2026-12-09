// v09 m2 bench: one effectively-immortal dummy (scout fighter, HP 1e9) vs a stationary firing pilot at (135, 288) px.
// Scenarios: S_<gap>_<dx> = dummy pinned `gap` px ahead and `dx` px to the right; MOV = dummy sweeping x 40..230 px
// at 2 px/t, 150 px ahead, pilot static; MOVT = same, pilot tracking the dummy's x. 60 t warm-up, 600 t window.
// Writes one JSON line per run: emitted / delivered HP/s by shot category plus seeker missile telemetry.
// Env: EXP_OUT, TREE, SETS=profile,single (default both), WEAPONS=..., CF=<counterfactual name> (see cf.ts).
import { it, vi } from 'vitest';
vi.mock('@sim/systems/weapons/index', async (orig) => {
  const m: any = await orig();
  const { fixedSteer } = await import('@exp/mockfix');
  return { ...m, seekerSteerSpeedFx: fixedSteer(m.seekerSteerSpeedFx) };
});
import { appendFileSync, writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY, CX, INPUT_BIT, PX, ShotLedger, WEAPONS, benchWorld, clearField, maskLabel, maskOf, spawnDummy, step, tableDps } from '@exp/lib';
import { applyCf } from '@exp/cf';

const WARM = 60;
const WIN = Number(process.env.WIN ?? 600);
const SETS = (process.env.SETS ?? 'profile,single').split(',');
const WLIST = (process.env.WEAPONS ?? WEAPONS.join(',')).split(',');
const LEVELS = (process.env.LEVELS ?? '1,2,3,4,5,6').split(',').map(Number);

export function runBench(reg: any, weapon: string, level: number, mask: number, scen: string, enemyId = 'enemy_scout_fighter'): any {
  const world = benchWorld(reg, weapon, level, mask);
  const p = world.players[0];
  const tgt = spawnDummy(world, reg, enemyId);
  tgt.hpSub = 1_000_000_000;
  tgt.maxHpSub = 1_000_000_000;
  const ledger = new ShotLedger(weapon);
  const uids = new Set<number>([tgt.uid]);
  const deliv: Record<string, number> = {};
  let total = 0;
  let gap = 150, dx = 0;
  const m = /^S_(\d+)_(-?\d+)$/.exec(scen);
  if (m) { gap = Number(m[1]); dx = Number(m[2]); }
  let mx = 40 * PX, mdir = 1;
  for (let t = 0; t < WARM + WIN; t++) {
    const measuring = t >= WARM;
    let input = INPUT_BIT.FIRE;
    if (m) {
      tgt.x = CX + dx * PX;
      tgt.y = p.y - gap * PX;
    } else {
      mx += mdir * 2 * PX;
      if (mx > 230 * PX) mdir = -1;
      if (mx < 40 * PX) mdir = 1;
      tgt.x = mx;
      tgt.y = 288 * PX - 150 * PX;
      if (scen === 'MOVT') {
        if (p.x < tgt.x - 512) input |= INPUT_BIT.RIGHT; else if (p.x > tgt.x + 512) input |= INPUT_BIT.LEFT;
      } else p.x = CX;
      p.y = 288 * PX;
    }
    tgt.vx = 0; tgt.vy = 0;
    if ('leadInTicks' in tgt) tgt.leadInTicks = 0;
    p.iFrames = Math.max(p.iFrames, 2);
    p.weaponLevel = level;
    const hp0 = tgt.hpSub;
    step(world, input, reg);
    clearField(world, tgt);
    if (!tgt.active) throw new Error('dummy died');
    const dmg = hp0 - tgt.hpSub;
    const hits = ledger.scan(world, measuring, uids);
    if (!measuring) continue;
    total += dmg;
    if (dmg > 0) {
      let wsum = 0;
      for (const h of hits) wsum += h.s.damageSub;
      if (wsum > 0) for (const h of hits) deliv[h.cat] = (deliv[h.cat] ?? 0) + (dmg * h.s.damageSub) / wsum;
      else deliv.other = (deliv.other ?? 0) + dmg;
    }
  }
  const per = (x: number) => Math.round(((x / 100) * 60 * 10) / WIN) / 10;
  const emitted: Record<string, number> = {};
  for (const [k, v] of Object.entries(ledger.emitted)) emitted[k] = per(v);
  const delivered: Record<string, number> = {};
  for (const [k, v] of Object.entries(deliv)) delivered[k] = per(v);
  const out: any = { weapon, level, mask: maskLabel(weapon, mask), scen, gap, dx, table: tableDps(reg, weapon, level), emitted, emittedTotal: per(Object.values(ledger.emitted).reduce((a, b) => a + b, 0)), delivered, deliveredTotal: per(total) };
  if (weapon === 'wpn_seeker') {
    const e = ledger.ended;
    const n = e.length || 1;
    const hit = e.filter((x) => x.reason === 'hit');
    out.missiles = { perSec: Math.round((e.length / WIN) * 60 * 10) / 10, hitPct: Math.round((hit.length / n) * 1000) / 10,
      expiredPct: Math.round((e.filter((x) => x.reason === 'expired').length / n) * 1000) / 10,
      culledPct: Math.round((e.filter((x) => x.reason === 'culled').length / n) * 1000) / 10,
      hitAgeMean: hit.length ? Math.round((hit.reduce((a, b) => a + b.age, 0) / hit.length) * 10) / 10 : null,
      endSpdMean: Math.round((e.reduce((a, b) => a + b.spd, 0) / n) * 100) / 100,
      minSpdMean: Math.round((e.reduce((a, b) => a + b.minSpd, 0) / n) * 100) / 100,
      stalledPct: Math.round((e.filter((x) => x.minSpd < 2).length / n) * 1000) / 10 };
  }
  return out;
}

it('bench', () => {
  if (process.env.SKIP_MAIN === '1') return;
  const reg = applyCf(CONTENT_REGISTRY as any, process.env.CF);
  const outPath = process.env.EXP_OUT!;
  writeFileSync(outPath, '');
  const tree = process.env.TREE ?? 'main';
  for (const weapon of WLIST) {
    for (const level of LEVELS) {
      if (SETS.includes('profile')) {
        const masks = weapon === 'wpn_flamer' ? [0, maskOf(0, 1), maskOf(1, 1), maskOf(2, 1), maskOf(0, 3), maskOf(1, 3), maskOf(2, 3)] : [0];
        for (const mask of masks) for (const gap of [60, 120, 200]) for (const dx of [0, 20, 40, 60, 80, 100, 120]) {
          appendFileSync(outPath, JSON.stringify({ tree, cf: process.env.CF ?? null, set: 'profile', ...runBench(reg, weapon, level, mask, `S_${gap}_${dx}`) }) + '\n');
        }
      }
      if (SETS.includes('single')) {
        const masks = [0, maskOf(0, 1), maskOf(1, 1), maskOf(2, 1), maskOf(0, 3), maskOf(1, 3), maskOf(2, 3)];
        for (const mask of masks) for (const scen of ['S_120_0', 'MOV', 'MOVT']) {
          appendFileSync(outPath, JSON.stringify({ tree, cf: process.env.CF ?? null, set: 'single', ...runBench(reg, weapon, level, mask, scen) }) + '\n');
        }
      }
    }
  }
});
