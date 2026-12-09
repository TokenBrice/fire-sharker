// f1 item 8: why is Prism Lancer slow on Classic C10 (Mega Fortress)? Boss Practice at C10's boss segment, one plane
// at a fixed level + mask, flown by the `average` human bot (i-frames topped up, bombs stripped, timeout lifted).
// Per run: fight seconds, phase entry times, part death times, share of fight the core is armoured, share of fight
// the bot is locked on each part, and where the boss-part damage went (core armoured / core open / quad / bastions).
// Env: EXP_OUT, WEAPONS, LEVEL, MASKS ('bare' | 'par'), SEEDS, PRESET, MAXT, CF (c1/cf.ts), C10CF (see below).
//   C10CF=quadside   : move the quad turret off the core's column (x 0 -> 30 px)  [content counterfactual]
//   C10CF=noquadlock : the bot never locks the quad while the core is armoured     [bot counterfactual]
//   C10CF=hp19000    : C10 bossHpMultBps 22_300 -> 19_000                          [review's stop-gap]
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createV07WorldInit, createWorldFromV07Init } from '@bots/campaignBots';
import { HumanBotController, resolveHumanParams } from '@bots/humanBots';
import { CONTENT_REGISTRY, INPUT_BIT, step } from '@exp/lib';
import { applyCf } from '@exp/cf';
import { isBossCoreUid } from '@sim/systems/boss';

const WLIST = (process.env.WEAPONS ?? 'wpn_beam,wpn_flamer').split(',');
const LEVEL = Number(process.env.LEVEL ?? 6);
const MASKS = (process.env.MASKS ?? 'par').split(',');
const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,6').split(',').map(Number);
const MAXT = Number(process.env.MAXT ?? 20_000);
const PRESET = (process.env.PRESET ?? 'average') as any;
const C10CF = process.env.C10CF ?? '';
const STAGE = 'classic_s10';
const KIT_ORDER: Record<string, number[]> = { wpn_seeker: [0, 1, 6, 2, 7], wpn_beam: [0, 1, 6, 2, 7], wpn_spread: [0, 1, 6, 2, 7], wpn_flamer: [0, 1, 3, 2, 4], wpn_flame: [0, 1, 3, 2, 4] };
function resolveMask(weapon: string, spec: string, level: number): number {
  if (spec === 'bare') return 0;
  const n = level <= 3 ? 0 : level === 4 ? 1 : level === 5 ? 2 : 4;
  let m = 0;
  for (let i = 0; i < n; i++) m |= 1 << KIT_ORDER[weapon]![i]!;
  return m;
}
function patch(reg: any): any {
  const bosses: any = {};
  for (const [k, b] of Object.entries(reg.bosses)) bosses[k] = { ...(b as any), timeoutTicks: 99_999 };
  if (C10CF === 'quadside') {
    const b = bosses.boss_c10_mega_fortress;
    bosses.boss_c10_mega_fortress = { ...b, parts: b.parts.map((p: any) => (p.id === 'boss_c10_mega_fortress_quad' ? { ...p, offsetXFx: 30 * 256 } : p)) };
  }
  let out = { ...reg, bosses };
  if (C10CF === 'hp19000') {
    const cs = { ...out.classicSectors };
    cs[STAGE] = { ...cs[STAGE], bossHpMultBps: 19_000 };
    out = { ...out, classicSectors: cs };
  }
  return out;
}
const short = (id: string | null | undefined): string => (id ?? 'none').replace('boss_c10_mega_fortress_', '');

function run(reg: any, weapon: string, mask: number, seed: number): any {
  const def = reg.classicSectors[STAGE];
  const order: string[] = Object.keys(reg.classicSectors);
  const world: any = createWorldFromV07Init(createV07WorldInit({ seed, sectorId: STAGE as any, registry: reg, weapons: [weapon as any, null], startWeaponLevel: LEVEL as any,
    maxSectorIndex: Math.max(0, order.indexOf(STAGE)), runKind: 'boss_practice', rules: { startSegmentIndex: def.segments.length - 1 } } as any), reg);
  const p = world.players[0];
  const bot: any = new HumanBotController(resolveHumanParams(PRESET), seed);
  const last = new Map<number, { id: string; hp: number; core: boolean }>();
  const dmg: Record<string, number> = {};
  const lockTicks: Record<string, number> = {};
  const deaths: Record<string, number> = {};
  const phaseAt: number[] = [];
  let bossTicks = 0, armTicks = 0, dxSum = 0, dxN = 0, fireTicks = 0;
  for (let t = 0; t < MAXT; t++) {
    if (world.phase !== 'Playing') break;
    p.weaponLevel = LEVEL; p.upgradeMask = mask; p.bombs = 0; p.iFrames = Math.max(p.iFrames, 2);
    if (C10CF === 'noquadlock' && world.boss.active) {
      const lk = world.pools.enemies.find((e: any) => e.active && e.uid === bot.lockedTargetUid);
      const core = world.pools.enemies.find((e: any) => e.active && isBossCoreUid(world.boss, e.uid));
      if (lk && lk.bossPartId === 'boss_c10_mega_fortress_quad' && core && core.coreArmoredAtTickStart) bot.lockedTargetUid = -1;
    }
    const input = bot.nextInput(world, 0, reg) & ~INPUT_BIT.BOMB;
    step(world, input, reg);
    const engaged = world.boss.active && !world.boss.defeated;
    if (!engaged) { if (world.boss.defeated) break; continue; }
    bossTicks++;
    if ((input & INPUT_BIT.FIRE) !== 0) fireTicks++;
    while (phaseAt.length <= world.boss.phaseIndex) phaseAt.push(Math.round((bossTicks / 60) * 10) / 10);
    let coreArmored = false;
    const seen = new Set<number>();
    for (const e of world.pools.enemies) {
      if (!e.active || e.bossPartId === null || e.bossPartId === undefined) continue;
      const isCore = isBossCoreUid(world.boss, e.uid);
      if (isCore && e.coreArmoredAtTickStart) coreArmored = true;
      seen.add(e.uid);
      const L = last.get(e.uid);
      if (L && e.hpSub < L.hp) {
        const key = isCore ? (e.coreArmoredAtTickStart ? 'core_armored' : 'core_open') : short(e.bossPartId);
        dmg[key] = (dmg[key] ?? 0) + (L.hp - Math.max(0, e.hpSub));
      }
      last.set(e.uid, { id: e.bossPartId, hp: e.hpSub, core: isCore });
      if (e.uid === bot.lockedTargetUid) {
        lockTicks[isCore ? 'core' : short(e.bossPartId)] = (lockTicks[isCore ? 'core' : short(e.bossPartId)] ?? 0) + 1;
        dxSum += Math.abs(p.x - e.x) / 256; dxN++;
      }
    }
    if (![...world.pools.enemies].some((e: any) => e.active && e.uid === bot.lockedTargetUid)) lockTicks.none = (lockTicks.none ?? 0) + 1;
    for (const [uid, L] of last) if (!seen.has(uid)) {
      if (L.hp > 0) { const key = L.core ? 'core_open' : short(L.id); dmg[key] = (dmg[key] ?? 0) + L.hp; }
      if (!L.core) deaths[short(L.id)] = Math.round((bossTicks / 60) * 10) / 10;
      last.delete(uid);
    }
    if (coreArmored) armTicks++;
    if (world.boss.defeated) break;
  }
  const sec = bossTicks / 60;
  const pct = (x: number) => Math.round((x / Math.max(1, bossTicks)) * 1000) / 10;
  const d = Object.fromEntries(Object.entries(dmg).map(([k, v]) => [k, Math.round(v / 100)]));
  return { weapon, seed, mask, cf: C10CF, bossSec: Math.round(sec * 10) / 10, defeated: !!world.boss.defeated, phaseAt, deaths,
    coreArmoredPct: pct(armTicks), firePct: pct(fireTicks), lockPct: Object.fromEntries(Object.entries(lockTicks).map(([k, v]) => [k, pct(v)])),
    dmgHp: d, dmgHpPerSec: Math.round(Object.values(dmg).reduce((a, b) => a + b, 0) / 100 / Math.max(1e-9, sec)), meanLockDxPx: dxN ? Math.round(dxSum / dxN) : null };
}

it('c10diag', () => {
  const reg = patch(applyCf(CONTENT_REGISTRY as any, process.env.CF));
  for (const w of WLIST) for (const ms of MASKS) for (const s of SEEDS) {
    appendFileSync(process.env.EXP_OUT!, JSON.stringify({ preset: PRESET, level: LEVEL, ms, ...run(reg, w, resolveMask(w, ms, LEVEL), s) }) + '\n');
  }
});
