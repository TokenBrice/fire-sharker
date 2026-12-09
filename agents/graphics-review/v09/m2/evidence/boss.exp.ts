// v09 m2 boss harness: Boss Practice launch at the boss segment of a stage, one plane at a FIXED weapon level +
// overhaul mask, campaign 'mastered' bot with bombs stripped and i-frame top-up, until the boss dies or MAXT.
// Measures fight length, DPS on boss parts vs adds, and (seeker) where the missiles go.
// Env: EXP_OUT, TREE, STAGES, WEAPONS, LEVELS, MASKS ('bare' | 'par' | 'fam<f>r<r>'), SEEDS, MAXT, CF, SEEKER_FIX.
import { it, vi } from 'vitest';
vi.mock('@sim/systems/weapons/index', async (orig) => {
  const m: any = await orig();
  const { fixedSteer } = await import('@exp/mockfix');
  return { ...m, seekerSteerSpeedFx: fixedSteer(m.seekerSteerSpeedFx) };
});
// SEEKER_FIX=2: swap the whole seeker module for the generated copy (live steer AND boss-calibration ghost fixed).
vi.mock('@sim/systems/weapons/seeker', async (orig) => (process.env.SEEKER_FIX === '2' ? await import('@exp/seeker.ghostfix') : await orig()));
import { appendFileSync, writeFileSync } from 'node:fs';
import { campaignBotInput, createV07WorldInit, createWorldFromV07Init } from '@bots/campaignBots';
import { CONTENT_REGISTRY, INPUT_BIT, ShotLedger, WEAPONS, maskLabel, maskOf, step } from '@exp/lib';
import { applyCf } from '@exp/cf';

const STAGES = (process.env.STAGES ?? 'classic_s2,classic_s3,classic_s4,sec_1_emerald_foothills,sec_2_azure_armada').split(',');
const WLIST = (process.env.WEAPONS ?? WEAPONS.join(',')).split(',');
const LEVELS = (process.env.LEVELS ?? '3,4,5,6').split(',').map(Number);
const MASKS = (process.env.MASKS ?? 'bare,par').split(',');
const SEEDS = (process.env.SEEDS ?? '1,2').split(',').map(Number);
const MAXT = Number(process.env.MAXT ?? 9_000);
const KIT_ORDER: Record<string, number[]> = { wpn_seeker: [0, 1, 6, 2, 7], wpn_beam: [0, 1, 6, 2, 7], wpn_spread: [0, 1, 6, 2, 7], wpn_flamer: [0, 1, 3, 2, 4], wpn_flame: [0, 1, 3, 2, 4] };
function resolveMask(weapon: string, spec: string, level: number): number {
  if (spec === 'bare') return 0;
  if (spec === 'par') { const n = level <= 3 ? 0 : level === 4 ? 1 : level === 5 ? 2 : 4; let m = 0; for (let i = 0; i < n; i++) m |= 1 << KIT_ORDER[weapon]![i]!; return m; }
  const mm = /^fam(\d)r(\d)$/.exec(spec);
  if (mm) return maskOf(Number(mm[1]), Number(mm[2]));
  throw new Error(spec);
}

function stageDef(reg: any, id: string): any { return reg.sectors[id] ?? reg.classicSectors?.[id]; }

export function runBoss(reg: any, stage: string, weapon: string, level: number, mask: number, seed: number): any {
  const def = stageDef(reg, stage);
  const segIdx = def.segments.length - 1;
  const order: string[] = stage.startsWith('classic') ? Object.keys(reg.classicSectors) : reg.sectorOrder;
  const world: any = createWorldFromV07Init(createV07WorldInit({ seed, sectorId: stage as any, registry: reg, weapons: [weapon as any, null], startWeaponLevel: level as any,
    maxSectorIndex: Math.max(0, order.indexOf(stage)), runKind: 'boss_practice', rules: { startSegmentIndex: segIdx } } as any), reg);
  const p = world.players[0];
  const ledger = new ShotLedger(weapon);
  const last = new Map<number, { hp: number; part: boolean; add: boolean }>();
  let partDmg = 0, addDmg = 0, otherDmg = 0, bossTicks = 0, ticks = 0, addOverkill = 0;
  let mHitPart = 0, mHitAdd = 0, mHitOther = 0;
  for (let t = 0; t < MAXT; t++) {
    if (world.phase !== 'Playing') break;
    p.weaponLevel = level; p.upgradeMask = mask; p.bombs = 0; p.iFrames = Math.max(p.iFrames, 2);
    const input = campaignBotInput('mastered', world, 0, 0, reg) & ~INPUT_BIT.BOMB;
    step(world, input, reg);
    ticks++;
    if (world.boss.active && !world.boss.defeated) bossTicks++;
    const uids = new Set<number>();
    for (const e of world.pools.enemies) if (e.active) uids.add(e.uid);
    for (const u of last.keys()) uids.add(u);
    const hits = ledger.scan(world, world.boss.active, uids);
    const seen = new Set<number>();
    for (const e of world.pools.enemies) {
      if (!e.active) continue;
      seen.add(e.uid);
      const isPart = e.bossPartId !== null && e.bossPartId !== undefined;
      const L = last.get(e.uid);
      if (L !== undefined && e.hpSub < L.hp) { const d = L.hp - Math.max(0, e.hpSub); if (isPart) partDmg += d; else if (e.isBossAdd) addDmg += d; else otherDmg += d; }
      last.set(e.uid, { hp: e.hpSub, part: isPart, add: !!e.isBossAdd });
    }
    for (const [uid, L] of last) {
      if (seen.has(uid)) continue;
      const slot = world.pools.enemies.find((e: any) => e.uid === uid);
      if (slot && slot.hpSub <= 0 && L.hp > 0) { if (L.part) partDmg += L.hp; else if (L.add) { addDmg += L.hp; addOverkill += -slot.hpSub; } else otherDmg += L.hp; }
      last.delete(uid);
    }
    for (const h of hits) {
      if (!((h.s.turnRateAng ?? 0) > 0 && (h.s.genDepth ?? 0) === 0)) continue;
      const e = world.pools.enemies.find((x: any) => x.uid === h.uid);
      if (e && e.bossPartId !== null && e.bossPartId !== undefined) mHitPart++; else if (e && e.isBossAdd) mHitAdd++; else mHitOther++;
    }
    if (world.boss.defeated) break;
  }
  const sec = Math.max(1, bossTicks) / 60;
  const out: any = { stage, bossId: def.bossId, weapon, level, mask: maskLabel(weapon, mask), seed, bossTicks, defeated: !!world.boss.defeated, timedOut: !!world.boss.timedOut,
    partDps: Math.round((partDmg / 100 / sec) * 10) / 10, addDps: Math.round((addDmg / 100 / sec) * 10) / 10, otherDps: Math.round((otherDmg / 100 / sec) * 10) / 10,
    emittedPerSec: Math.round((Object.values(ledger.emitted).reduce((a, b) => a + b, 0) / 100 / sec) * 10) / 10 };
  if (weapon === 'wpn_seeker') {
    const e = ledger.ended; const n = e.length || 1;
    out.missiles = { hitPct: Math.round((e.filter((x) => x.reason === 'hit').length / n) * 1000) / 10, expiredPct: Math.round((e.filter((x) => x.reason === 'expired').length / n) * 1000) / 10,
      stalledPct: Math.round((e.filter((x) => x.minSpd < 2).length / n) * 1000) / 10, hitsOnParts: mHitPart, hitsOnAdds: mHitAdd, hitsOther: mHitOther };
  }
  return out;
}

it('boss', () => {
  const reg = applyCf(CONTENT_REGISTRY as any, process.env.CF);
  const outPath = process.env.EXP_OUT!;
  writeFileSync(outPath, '');
  for (const stage of STAGES) for (const weapon of WLIST) for (const level of LEVELS) for (const ms of MASKS) {
    const mask = resolveMask(weapon, ms, level);
    if (ms !== 'bare' && mask === 0 && MASKS.includes('bare')) continue;
    for (const seed of SEEDS) {
      const r = runBoss(reg, stage, weapon, level, mask, seed);
      appendFileSync(outPath, JSON.stringify({ tree: process.env.TREE ?? 'main', cf: process.env.CF ?? null, fix: process.env.SEEKER_FIX ?? null, ...r }) + '\n');
    }
  }
});
