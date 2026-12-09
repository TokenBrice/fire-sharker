// v09 m2 wave harness: plays a stage's timeline up to the boss (or MAXT ticks) with one plane at a FIXED weapon
// level + overhaul mask, and measures what the weapon actually clears.
//   bots: perfect = campaignBotInput('mastered') with bombs stripped; human = the same policy seen through a 12-tick
//         input delay and a smooth ±AIM px aim error (two-sine wander, seeded), bombs stripped.
//   GOD=1 (default): i-frame top-up so the bot plays the whole window; GOD=0: real hits, lives topped up, deaths counted.
// Env: EXP_OUT, TREE, STAGES, WEAPONS, LEVELS, MASKS (per weapon: 'bare' | 'par' | 'fam<f>r<r>'), BOTS, SEEDS, MAXT,
//      AIM (px, default 24), DELAY (ticks, default 12), CF (cf.ts), SEEKER_FIX=1 (mockfix.ts).
import { it, vi } from 'vitest';
vi.mock('@sim/systems/weapons/index', async (orig) => {
  const m: any = await orig();
  const { fixedSteer } = await import('@exp/mockfix');
  return { ...m, seekerSteerSpeedFx: fixedSteer(m.seekerSteerSpeedFx) };
});
import { appendFileSync, writeFileSync } from 'node:fs';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '@bots/campaignBots';
import { CONTENT_REGISTRY, INPUT_BIT, PLAYFIELD_H_FX, PLAYFIELD_W_FX, PX, ShotLedger, WEAPONS, maskLabel, maskOf, step } from '@exp/lib';
import { applyCf } from '@exp/cf';

const STAGES = (process.env.STAGES ?? 'sec_1_emerald_foothills,classic_s1').split(',');
const WLIST = (process.env.WEAPONS ?? WEAPONS.join(',')).split(',');
const LEVELS = (process.env.LEVELS ?? '1,2,3,4,5,6').split(',').map(Number);
const MASKS = (process.env.MASKS ?? 'bare').split(',');
const BOTS = (process.env.BOTS ?? 'perfect,human').split(',');
const SEEDS = (process.env.SEEDS ?? '1,2,3').split(',').map(Number);
const MAXT = Number(process.env.MAXT ?? 5_400);
const AIM = Number(process.env.AIM ?? 24);
const DELAY = Number(process.env.DELAY ?? 12);
const GOD = process.env.GOD !== '0';
const ECONOMY = new Set(['enemy_red_blimp', 'enemy_fuel_depot', 'enemy_bomb_depot', 'enemy_retrofit_zeppelin', 'enemy_supply_convoy_truck']);

/** Par-build overhaul mask used for 'par': the doctrine kit order's first N picks (kit 0 of each weapon). */
const KIT_ORDER: Record<string, number[]> = {
  // [F0R1, F0R2, F2R1, F0R3, F2R2] style orders from src/content/doctrineKits.ts (first kit per weapon).
  wpn_seeker: [0, 1, 6, 2, 7], wpn_beam: [0, 1, 6, 2, 7], wpn_spread: [0, 1, 6, 2, 7], wpn_flamer: [0, 1, 3, 2, 4], wpn_flame: [0, 1, 3, 2, 4],
};
function parMask(weapon: string, n: number): number {
  let m = 0;
  for (let i = 0; i < n; i++) m |= 1 << KIT_ORDER[weapon]![i]!;
  return m;
}
function resolveMask(weapon: string, spec: string, level: number): number {
  if (spec === 'bare') return 0;
  if (spec === 'par') return parMask(weapon, level <= 3 ? 0 : level === 4 ? 1 : level === 5 ? 2 : 4);
  const m = /^fam(\d)r(\d)$/.exec(spec);
  if (m) return maskOf(Number(m[1]), Number(m[2]));
  throw new Error(spec);
}

function aimErr(t: number, seed: number): number {
  return Math.round(AIM * PX * (0.6 * Math.sin((2 * Math.PI * t) / 157 + seed) + 0.4 * Math.sin((2 * Math.PI * t) / 61 + 2.1 * seed)));
}

interface Tr { id: string; layer: string; maxHp: number; spawn: number; end: number; killed: boolean; dmg: number; overkill: number; lastHp: number; slot: number; econ: boolean; firstHit: number }

export function runStage(reg: any, stage: string, weapon: string, level: number, mask: number, bot: string, seed: number): any {
  const world: any = createCampaignWorld({ style: 'mastered', seed, startSectorId: stage as any, p1WeaponId: weapon as any, startWeaponLevel: level as any, registry: reg } as any);
  const p = world.players[0];
  const ledger = new ShotLedger(weapon);
  const tracks = new Map<number, Tr>();
  const done: Tr[] = [];
  const queue: number[] = [];
  let ticks = 0, aliveSum = 0, aliveHpSum = 0, bulletSum = 0, alivePeak = 0, deaths = 0, shieldBreaks = 0, firing = 0, hitStop = 0;
  let missileHitsOther = 0, missileHitsLocked = 0;
  const startT = world.tick;
  for (let t = 0; t < MAXT; t++) {
    if (world.phase === 'RefitOffer') { pickRefitOfferForBot(world, reg); continue; }
    if (world.phase !== 'Playing') break;
    if (world.boss?.active) break;
    p.weaponLevel = level;
    p.upgradeMask = mask;
    p.bombs = 0; // the bot's bomb decision returns a pure BOMB mask; zero stock keeps it shooting (bombs are out of scope)
    if (GOD) p.iFrames = Math.max(p.iFrames, 2);
    else p.lives = Math.max(p.lives, 2);
    let input: number;
    if (bot === 'human') {
      const realX = p.x;
      p.x = Math.max(0, Math.min(PLAYFIELD_W_FX, p.x + aimErr(t, seed)));
      const raw = campaignBotInput('mastered', world, 0, 0, reg) & ~INPUT_BIT.BOMB;
      p.x = realX;
      queue.push(raw);
      input = queue.length > DELAY ? queue.shift()! : INPUT_BIT.FIRE;
      input |= INPUT_BIT.FIRE;
    } else input = campaignBotInput('mastered', world, 0, 0, reg) & ~INPUT_BIT.BOMB;
    if (world.hitStopTicks > 0) hitStop++;
    const enemies = world.pools.enemies;
    step(world, input, reg);
    ticks++;
    const ev = world.events;
    for (let i = 0; i < ev.count; i++) {
      const e = ev.events[i];
      if (e.type === 'player_death') deaths++;
      if (e.type === 'shield_shatter') shieldBreaks++;
    }
    // Seeker missile ledger + hits by locked/unlocked target (before enemies are scanned).
    const uids = new Set<number>();
    for (const e of enemies) if (e.active || tracks.has(e.uid)) uids.add(e.uid);
    for (const uid of tracks.keys()) uids.add(uid);
    const hits = ledger.scan(world, true, uids);
    for (const h of hits) if ((h.s.turnRateAng ?? 0) > 0 && (h.s.genDepth ?? 0) === 0) {
      if (h.s.homingTargetUid === h.uid) missileHitsLocked++; else missileHitsOther++;
    }
    let alive = 0, aliveHp = 0;
    const live = new Set<number>();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || (e.bossPartId !== null && e.bossPartId !== undefined)) continue;
      live.add(e.uid);
      let tr = tracks.get(e.uid);
      if (tr === undefined) {
        tr = { id: e.enemyId, layer: e.layer, maxHp: e.maxHpSub, spawn: world.tick, end: -1, killed: false, dmg: 0, overkill: 0, lastHp: e.hpSub, slot: i, econ: ECONOMY.has(e.enemyId), firstHit: -1 };
        tracks.set(e.uid, tr);
      }
      if (e.hpSub < tr.lastHp) { tr.dmg += tr.lastHp - Math.max(0, e.hpSub); if (tr.firstHit < 0) tr.firstHit = world.tick; }
      tr.lastHp = e.hpSub;
      const onScreen = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX && !((e.leadInTicks ?? 0) > 0);
      if (onScreen && !tr.econ) { alive++; aliveHp += Math.max(0, e.hpSub); }
    }
    let bullets = 0;
    for (const b of world.pools.enemyBullets) if (b.active) bullets++;
    aliveSum += alive; aliveHpSum += aliveHp; bulletSum += bullets; alivePeak = Math.max(alivePeak, alive);
    if ((input & INPUT_BIT.FIRE) !== 0) firing++;
    for (const [uid, tr] of tracks) {
      if (live.has(uid)) continue;
      const slot = enemies[tr.slot];
      tr.end = world.tick;
      const hpNow = slot.uid === uid ? slot.hpSub : tr.lastHp;
      tr.killed = hpNow <= 0;
      if (tr.killed) {
        if (tr.lastHp > 0) tr.dmg += tr.lastHp;
        tr.overkill = Math.max(0, -hpNow);
        if (tr.firstHit < 0) tr.firstHit = world.tick;
      }
      done.push(tr);
      tracks.delete(uid);
    }
  }
  for (const tr of tracks.values()) done.push(tr);
  const sec = ticks / 60;
  const ne = done.filter((d) => !d.econ);
  const hpIn = ne.reduce((a, d) => a + d.maxHp, 0) / 100;
  const hpKilled = ne.filter((d) => d.killed).reduce((a, d) => a + d.maxHp, 0) / 100;
  const dmg = done.reduce((a, d) => a + d.dmg, 0) / 100;
  const over = done.reduce((a, d) => a + d.overkill, 0) / 100;
  const leaked = ne.filter((d) => d.end >= 0 && !d.killed).length;
  const ttks = ne.filter((d) => d.killed && d.firstHit >= 0).map((d) => d.end - d.firstHit);
  const out: any = {
    stage, weapon, level, mask: maskLabel(weapon, mask), bot, seed, ticks, endTick: world.tick - startT, reachedBoss: !!world.boss?.active,
    spawned: ne.length, killed: ne.filter((d) => d.killed).length, leaked, killPct: Math.round((ne.filter((d) => d.killed).length / Math.max(1, ne.length)) * 1000) / 10,
    hpIn: Math.round(hpIn), hpInPerSec: Math.round((hpIn / sec) * 10) / 10, hpKillPct: Math.round((hpKilled / Math.max(1, hpIn)) * 1000) / 10,
    dmgPerSec: Math.round((dmg / sec) * 10) / 10, overkillPct: Math.round((over / Math.max(1e-9, dmg + over)) * 1000) / 10,
    emittedPerSec: Math.round((Object.values(ledger.emitted).reduce((a, b) => a + b, 0) / 100 / sec) * 10) / 10,
    meanAlive: Math.round((aliveSum / ticks) * 100) / 100, peakAlive: alivePeak, meanAliveHp: Math.round(aliveHpSum / ticks / 100), meanBullets: Math.round((bulletSum / ticks) * 10) / 10,
    medianHitToKill: ttks.length ? ttks.sort((a, b) => a - b)[ttks.length >> 1] : null, deaths, shieldBreaks, hitStop,
  };
  if (weapon === 'wpn_seeker') {
    const e = ledger.ended;
    const n = e.length || 1;
    out.missiles = { launchedPerSec: Math.round((e.length / sec) * 10) / 10, hitPct: Math.round((e.filter((x) => x.reason === 'hit').length / n) * 1000) / 10,
      expiredPct: Math.round((e.filter((x) => x.reason === 'expired').length / n) * 1000) / 10, culledPct: Math.round((e.filter((x) => x.reason === 'culled').length / n) * 1000) / 10,
      stalledPct: Math.round((e.filter((x) => x.minSpd < 2).length / n) * 1000) / 10, relockedPct: Math.round((e.filter((x) => x.locks > 1).length / n) * 1000) / 10,
      neverLockedPct: Math.round((e.filter((x) => x.locks === 0).length / n) * 1000) / 10,
      hitsOnOtherThanLockPct: Math.round((missileHitsOther / Math.max(1, missileHitsOther + missileHitsLocked)) * 1000) / 10 };
  }
  // Per enemy type (for TTK / kill-rate tables).
  const byType: Record<string, { n: number; k: number; hp: number }> = {};
  for (const d of ne) { const b = (byType[d.id] ??= { n: 0, k: 0, hp: d.maxHp / 100 }); b.n++; if (d.killed) b.k++; }
  out.byType = byType;
  return out;
}

it('waves', () => {
  const reg = applyCf(CONTENT_REGISTRY as any, process.env.CF);
  const outPath = process.env.EXP_OUT!;
  writeFileSync(outPath, '');
  for (const stage of STAGES) for (const weapon of WLIST) for (const level of LEVELS) for (const ms of MASKS) {
    const mask = resolveMask(weapon, ms, level);
    if (ms !== 'bare' && mask === 0 && MASKS.includes('bare')) continue;
    for (const bot of BOTS) for (const seed of SEEDS) {
      const r = runStage(reg, stage, weapon, level, mask, bot, seed);
      appendFileSync(outPath, JSON.stringify({ tree: process.env.TREE ?? 'main', cf: process.env.CF ?? null, fix: process.env.SEEKER_FIX === '1', god: GOD, ...r }) + '\n');
    }
  }
});
