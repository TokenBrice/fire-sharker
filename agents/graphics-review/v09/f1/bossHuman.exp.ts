// f1 copy of c1/bossHuman.exp.ts with per-family masks (MASKS also accepts 'fam<f>r<r>', e.g. fam0r1 = Hydra I).
// flown by the `average` (or PRESET) human bot with i-frame top-up and bombs stripped, boss timeout lifted, until
// the boss dies or MAXT. Measures fight seconds, boss-part HP/s, the share of part hits that came from Fire Shark
// flanks, and the mean pilot-to-boss vertical gap (px).
// Env: EXP_OUT, CF (c1/cf.ts), PAIRS=stage:lv,... (or STAGES × LEVELS), WEAPONS, LEVELS, MASKS ('bare' | 'par'), SEEDS, PRESET, MAXT, TAG.
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createV07WorldInit, createWorldFromV07Init } from '@bots/campaignBots';
import { HumanBotController, resolveHumanParams } from '@bots/humanBots';
import { CONTENT_REGISTRY, INPUT_BIT, ShotLedger, step } from '@exp/lib';
import { applyCf } from '@exp/cf';

const STAGES = (process.env.STAGES ?? 'classic_s2,classic_s3,classic_s4,classic_s10,sec_1_emerald_foothills,sec_2_azure_armada').split(',');
const WLIST = (process.env.WEAPONS ?? 'wpn_flamer').split(',');
const LEVELS = (process.env.LEVELS ?? '3,4,5,6').split(',').map(Number);
const MASKS = (process.env.MASKS ?? 'bare').split(',');
const SEEDS = (process.env.SEEDS ?? '1,2,3').split(',').map(Number);
const MAXT = Number(process.env.MAXT ?? 14_000);
const PRESET = (process.env.PRESET ?? 'average') as any;
const KIT_ORDER: Record<string, number[]> = { wpn_seeker: [0, 1, 6, 2, 7], wpn_beam: [0, 1, 6, 2, 7], wpn_spread: [0, 1, 6, 2, 7], wpn_flamer: [0, 1, 3, 2, 4], wpn_flame: [0, 1, 3, 2, 4] };
function resolveMask(weapon: string, spec: string, level: number): number {
  const fm = /^fam(\d)r(\d)$/.exec(spec);
  if (fm) { let mm = 0; for (let r = 1; r <= Number(fm[2]); r++) mm |= 1 << (Number(fm[1]) * 3 + r - 1); return mm; }
  if (spec === 'bare') return 0;
  const n = level <= 3 ? 0 : level === 4 ? 1 : level === 5 ? 2 : 4;
  let m = 0;
  for (let i = 0; i < n; i++) m |= 1 << KIT_ORDER[weapon]![i]!;
  return m;
}

function noTimeouts(reg: any): any {
  const bosses: any = {};
  for (const [k, b] of Object.entries(reg.bosses)) bosses[k] = { ...(b as any), timeoutTicks: 99_999 };
  return { ...reg, bosses };
}

export function runBossHuman(reg: any, stage: string, weapon: string, level: number, mask: number, seed: number): any {
  const def = reg.sectors[stage] ?? reg.classicSectors?.[stage];
  const segIdx = def.segments.length - 1;
  const order: string[] = stage.startsWith('classic') ? Object.keys(reg.classicSectors) : reg.sectorOrder;
  const world: any = createWorldFromV07Init(createV07WorldInit({ seed, sectorId: stage as any, registry: reg, weapons: [weapon as any, null], startWeaponLevel: level as any,
    maxSectorIndex: Math.max(0, order.indexOf(stage)), runKind: 'boss_practice', rules: { startSegmentIndex: segIdx } } as any), reg);
  const p = world.players[0];
  const bot = new HumanBotController(resolveHumanParams(PRESET), seed);
  const ledger = new ShotLedger(weapon);
  const last = new Map<number, number>();
  let partDmg = 0, bossTicks = 0, gapSum = 0, gapN = 0;
  const hitW: Record<string, number> = {};
  for (let t = 0; t < MAXT; t++) {
    if (world.phase !== 'Playing') break;
    p.weaponLevel = level; p.upgradeMask = mask; p.bombs = 0; p.iFrames = Math.max(p.iFrames, 2);
    const input = bot.nextInput(world, 0, reg) & ~INPUT_BIT.BOMB;
    step(world, input, reg);
    const engaged = world.boss.active && !world.boss.defeated;
    if (engaged) { bossTicks++; gapSum += (p.y - world.boss.y) / 256; gapN++; }
    const uids = new Set<number>();
    for (const e of world.pools.enemies) if (e.active && e.bossPartId !== null && e.bossPartId !== undefined) uids.add(e.uid);
    for (const u of last.keys()) uids.add(u);
    const hits = ledger.scan(world, engaged, uids);
    if (engaged) for (const h of hits) hitW[h.cat] = (hitW[h.cat] ?? 0) + h.s.damageSub;
    const seen = new Set<number>();
    for (const e of world.pools.enemies) {
      if (!e.active || e.bossPartId === null || e.bossPartId === undefined) continue;
      seen.add(e.uid);
      const L = last.get(e.uid);
      if (L !== undefined && e.hpSub < L) partDmg += L - Math.max(0, e.hpSub);
      last.set(e.uid, e.hpSub);
    }
    for (const [uid, L] of last) if (!seen.has(uid)) { if (L > 0) partDmg += L; last.delete(uid); }
    if (world.boss.defeated) break;
  }
  const sec = Math.max(1, bossTicks) / 60;
  const hw = Object.values(hitW).reduce((a, b) => a + b, 0) || 1;
  return { stage, weapon, level, mask, seed, bossSec: Math.round(sec * 10) / 10, defeated: !!world.boss.defeated,
    partDps: Math.round((partDmg / 100 / sec) * 10) / 10, flankHitPct: Math.round(((hitW.flank ?? 0) / hw) * 1000) / 10,
    gapPx: gapN ? Math.round(gapSum / gapN) : null };
}

it('bossHuman', () => {
  const reg = noTimeouts(applyCf(CONTENT_REGISTRY as any, process.env.CF));
  const outPath = process.env.EXP_OUT!;
  const pairs: [string, number][] = process.env.PAIRS ? process.env.PAIRS.split(',').map((x) => { const [st, lv] = x.split(':'); return [st!, Number(lv)]; }) : STAGES.flatMap((st) => LEVELS.map((lv) => [st, lv] as [string, number]));
  for (const [stage, level] of pairs) for (const weapon of WLIST) for (const ms of MASKS) {
    const mask = resolveMask(weapon, ms, level);
    if (ms !== 'bare' && mask === 0 && MASKS.includes('bare')) continue;
    for (const seed of SEEDS) {
      const r = runBossHuman(reg, stage, weapon, level, mask, seed);
      appendFileSync(outPath, JSON.stringify({ tag: process.env.TAG ?? '', cf: process.env.CF ?? null, preset: PRESET, ms, ...r }) + '\n');
    }
  }
});
