// c1 Fire Shark sweep pulse: delivered DPS on a CENTRED dummy (dx 0) `gap` px ahead of a stationary firing pilot,
// binned over the 90-tick flank sweep cycle. One immortal scout dummy with its hit radius forced to R px
// (9 = scout fighter, 24 = a boss-core-sized part). 60 t warm-up, then 8 full cycles (720 t).
// Each record: per-bin delivered HP/s (core vs flank split by ShotLedger category), mean, min/max bin.
// Env: EXP_OUT, CF (c1 cf.ts), GAPS (default 120,185), RADII (default 9,24), BIN (ticks, default 6), LEVELS.
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { CONTENT_REGISTRY, CX, INPUT_BIT, PX, ShotLedger, benchWorld, clearField, spawnDummy, step } from '@exp/lib';
import { applyCf } from '@exp/cf';

const WARM = 60;
const CYC = 90;
const NCYC = 8;
const GAPS = (process.env.GAPS ?? '120,185').split(',').map(Number);
const RADII = (process.env.RADII ?? '9,24').split(',').map(Number);
const BIN = Number(process.env.BIN ?? 6);
const LEVELS = (process.env.LEVELS ?? '1,2,3,4,5,6').split(',').map(Number);

function run(reg: any, level: number, gap: number, rPx: number): any {
  const world = benchWorld(reg, 'wpn_flamer', level, 0);
  const p = world.players[0];
  const tgt = spawnDummy(world, reg, 'enemy_scout_fighter');
  tgt.hpSub = 1_000_000_000;
  tgt.maxHpSub = 1_000_000_000;
  tgt.radiusFx = rPx * 256;
  const ledger = new ShotLedger('wpn_flamer');
  const uids = new Set<number>([tgt.uid]);
  const nb = CYC / BIN;
  const binCore = new Array(nb).fill(0), binFlank = new Array(nb).fill(0);
  for (let t = 0; t < WARM + CYC * NCYC; t++) {
    const measuring = t >= WARM;
    tgt.x = CX;
    tgt.y = p.y - gap * PX;
    tgt.vx = 0; tgt.vy = 0;
    if ('leadInTicks' in tgt) tgt.leadInTicks = 0;
    p.iFrames = Math.max(p.iFrames, 2);
    p.weaponLevel = level;
    const hp0 = tgt.hpSub;
    step(world, INPUT_BIT.FIRE, reg);
    clearField(world, tgt);
    const dmg = hp0 - tgt.hpSub;
    const hits = ledger.scan(world, measuring, uids);
    if (!measuring || dmg <= 0) continue;
    const b = Math.floor(((t - WARM) % CYC) / BIN);
    let ws = 0, wf = 0;
    for (const h of hits) { ws += h.s.damageSub; if (h.cat !== 'core' && h.cat !== 'main') wf += h.s.damageSub; }
    const f = ws > 0 ? (dmg * wf) / ws : 0;
    binFlank[b] += f;
    binCore[b] += dmg - f;
  }
  // HP/s per bin: sum over NCYC cycles of BIN ticks each.
  const hps = (x: number) => Math.round(((x / 100) * 60 * 10) / (BIN * NCYC)) / 10;
  const core = binCore.map(hps), flank = binFlank.map(hps);
  const tot = core.map((c, i) => Math.round((c + flank[i]!) * 10) / 10);
  const mean = Math.round((tot.reduce((a, b) => a + b, 0) / nb) * 10) / 10;
  const cats = Object.keys(ledger.emitted);
  return { level, gap, rPx, bin: BIN, cats, core, flank, tot, mean, min: Math.min(...tot), max: Math.max(...tot),
    flankMean: Math.round((flank.reduce((a, b) => a + b, 0) / nb) * 10) / 10,
    flankOnBins: flank.filter((x) => x > 0).length, bins: nb };
}

it('pulse', () => {
  const reg = applyCf(CONTENT_REGISTRY as any, process.env.CF);
  for (const level of LEVELS) for (const gap of GAPS) for (const r of RADII)
    appendFileSync(process.env.EXP_OUT!, JSON.stringify({ cf: process.env.CF ?? '', ...run(reg, level, gap, r) }) + '\n');
});
