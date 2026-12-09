// d1 diagnosis: instrumented Core S1..S2 runs (Threat 0, solo, human bot), one JSON line per run.
// Mirrors balanceHarness.runHumanTelemetry's loop (same bot, same Refit picker, same stepWorld) and adds:
//  - per-hit attribution (bullet / body / hazard / hull; source enemy type and attack patterns; aimed geometry),
//    pilot position and lateral offsets at the hit, local bullet density, bot dodge state;
//  - per-stage pilot lateral travel, |dx| to the locked target, under-target share, on-screen enemies / bullets,
//    per-enemy-type on-screen life, bullets fired while alive, kill / leak, delivered damage per firing second.
// Env: WEAPON, PRESET (average), SEEDS, EXP_OUT, TAG, CF / PLANE_OVERRIDE (lib.ts), MAXSEC (default 1 = S1..S2),
//      BOT='{"aimErrorFx":0,...}' (HumanBotParams override).
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ENEMIES } from '@content/enemies';
import { INPUT_BIT, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { createV07WorldInit, createWorldFromV07Init } from '../../../../tests/sim/bots/campaignBots';
import { HumanBotController, pickRefitOfferForHuman, resolveHumanParams } from '../../../../tests/sim/bots/humanBots';
import { registryFromEnv } from './lib';
import { applyBotFix } from './botfix';

applyBotFix();

const PX = 256;
const weapon = (process.env.WEAPON ?? 'wpn_beam') as any;
const preset = (process.env.PRESET ?? 'average') as any;
const seeds = (process.env.SEEDS ?? '101,202,303,404,505,606,707,808,909,1010,1111,1212').split(',').map(Number);
const out = process.env.EXP_OUT!;
const tag = process.env.TAG ?? '';
const maxSec = Number(process.env.MAXSEC ?? 1);
const botOverride = process.env.BOT ? JSON.parse(process.env.BOT) : undefined;

function patterns(enemyId: string | null): string {
  if (!enemyId) return '?';
  const d: any = (ENEMIES as any)[enemyId];
  if (!d) return '?';
  return [...new Set(d.attacks.map((a: any) => a.pattern))].join('|') || 'none';
}

interface BulletInfo { src: string; srcUid: number; boss: boolean; aimErrDeg: number; spawnDx: number; spawnDy: number; pat: string }
interface EnemyLife { expo: number; expoClose: number; lastHp: number; id: string; vis: number; firstVis: number; lastVis: number; fired: number; dmg: number; hp0: number; firstHit: number; under: number }

function runOne(seed: number) {
  const registry = registryFromEnv() as any;
  const order = registry.sectorOrder;
  const init = createV07WorldInit({ seed, sectorId: order[0], registry, weapons: [weapon, null], startWeaponLevel: 1, maxSectorIndex: maxSec, threatRank: 0 });
  const world: any = createWorldFromV07Init(init, registry);
  const bot: any = new HumanBotController(resolveHumanParams(preset, botOverride), seed);
  const stepOpts = { maxSectorIndex: maxSec } as any;
  const maxTicks = (maxSec + 1) * 18_000;

  const bullets = new Map<number, BulletInfo>();
  const hits: any[] = [];
  const stages: any[] = [];
  let st: any = null;
  let lives: Map<number, EnemyLife> = new Map();
  const enemyUidToId = new Map<number, { id: string; boss: boolean }>();

  const open = () => {
    const p = world.players[0];
    st = { sec: world.timeline.sectorIndex + 1, arrLives: p.lives, arrShield: p.shieldCharges, arrBombs: p.bombs, arrLv: p.weaponLevel, ticks: 0, bossTicks: 0, bossSpawned: false,
      travelPx: 0, dxTgtSum: 0, dxTgtN: 0, underTgt: 0, underAny: 0, fireTicks: 0, dmgHp: 0, visSum: 0, bulSum: 0, bulNearSum: 0, lvSum: 0,
      hits: 0, bossHits: 0, deaths: 0, bombs: 0, types: {} as Record<string, any>, endLives: 0, died: false, yHist: [0, 0, 0, 0] };
    lives = new Map();
  };
  const flushLife = (uid: number, L: EnemyLife, killed: boolean) => {
    if (!st) return;
    const t = (st.types[L.id] ??= { expo: 0, expoClose: 0, n: 0, killed: 0, leaked: 0, visTicks: 0, fired: 0, killVisTicks: 0, killHitTicks: 0, kN: 0, under: 0 });
    t.n += 1; t.expo += L.expo; t.expoClose += L.expoClose; t.visTicks += L.vis; t.fired += L.fired; t.under += L.under;
    if (killed) { t.killed += 1; if (L.firstVis >= 0) { t.killVisTicks += L.lastVis - L.firstVis; t.kN += 1; } if (L.firstHit >= 0) t.killHitTicks += L.lastVis - L.firstHit; }
    else t.leaked += 1;
  };
  const close = (died: boolean) => {
    if (!st) return;
    for (const [uid, L] of lives) {
      const e = world.pools.enemies.find((x: any) => x.uid === uid);
      flushLife(uid, L, L.lastHp <= 0 || !!(e && e.hpSub <= 0));
    }
    st.endLives = world.players[0].lives;
    st.died = died;
    stages.push(st);
    st = null;
  };

  let bossSeen = false;
  while (world.tick < maxTicks) {
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      if (pickRefitOfferForHuman(world, seed, registry).length === 0) break;
      continue;
    }
    if (world.phase !== 'Playing') break;
    if (!st) { open(); bossSeen = false; }
    const p = world.players[0];
    const prevSec = world.timeline.sectorIndex;
    const prevSh = p.stats.shatters, prevDe = p.stats.deaths, prevStatus = p.status, prevX = p.x, prevBombs = p.stats.bombsUsed;
    const pre = new Map<number, number>();
    for (let i = 0; i < world.pools.enemyBullets.length; i++) { const b = world.pools.enemyBullets[i]; if (b.active) pre.set(i, b.uid); }
    const mask = bot.nextInput(world, 0, registry);
    const dodging = bot.dodgeCommitRemaining > 0 || bot.dodgeRecoveryRemaining > 0;
    const firing = (mask & INPUT_BIT.FIRE) !== 0;
    const hpBefore = new Map<number, number>();
    for (const e of world.pools.enemies) if (e.active && e.bossPartId === null && !e.isBossAdd) hpBefore.set(e.uid, e.hpSub);
    stepWorld(world, mask, 0, registry, stepOpts);
    const inBoss = world.boss.active || bossSeen;
    if (world.boss.active) bossSeen = true;

    // Register new bullets (first sight): source + aimed geometry.
    for (const b of world.pools.enemyBullets) {
      if (!b.active || bullets.has(b.uid)) continue;
      let src = '?', boss = b.isBoss, srcDx = 0, srcDy = 0;
      const k = enemyUidToId.get(b.sourceEnemyUid);
      if (k) { src = k.id; boss = boss || k.boss; }
      const se = world.pools.enemies.find((e: any) => e.active && e.uid === b.sourceEnemyUid);
      if (se) { srcDx = (se.x - p.x) / PX; srcDy = (p.y - se.y) / PX; if (src === '?') src = se.bossPartId ?? se.enemyId ?? '?'; }
      let aimErr = -1;
      if (!b.isBeam && (b.vx !== 0 || b.vy !== 0)) {
        const ax = p.x - b.x, ay = p.y - b.y;
        const a1 = Math.atan2(b.vy, b.vx), a2 = Math.atan2(ay, ax);
        let d = Math.abs(a1 - a2) * 180 / Math.PI; if (d > 180) d = 360 - d;
        aimErr = Math.round(d * 10) / 10;
      }
      bullets.set(b.uid, { src, srcUid: b.sourceEnemyUid, boss, aimErrDeg: aimErr, spawnDx: Math.round(srcDx), spawnDy: Math.round(srcDy), pat: b.isBeam ? 'beam' : patterns(k?.id ?? null) });
      if (st && !inBoss) { const L = lives.get(b.sourceEnemyUid); if (L) L.fired += 1; }
    }

    // Hit detection.
    const p2 = world.players[0];
    const newHit = p2.stats.shatters > prevSh || (prevStatus === 'Alive' && p2.status === 'PendingDeathbomb') || (prevStatus === 'Alive' && p2.stats.deaths > prevDe);
    if (newHit && st) {
      const hr = p2.combatStats.hitboxRadiusFx;
      let best: any = null, bestD = 1e18;
      for (const [i, uid] of pre) {
        const b = world.pools.enemyBullets[i];
        if (b.uid !== uid) continue;
        if (b.active && !b.isBeam) continue; // still flying: not the one that hit
        const d = Math.hypot(b.x - p2.x, b.y - p2.y) - (hr + b.radiusFx);
        if (d < bestD) { bestD = d; best = b; }
      }
      let kind = 'unknown', info: any = null;
      if (best && bestD < 6 * PX) { kind = best.isBeam ? 'beam' : best.ordnanceKind !== 'none' ? 'ordnance' : 'bullet'; info = bullets.get(best.uid); }
      else {
        for (const e of world.pools.enemies) {
          if (!e.active || e.layer !== 'air' || e.hpSub <= 0) continue;
          if (Math.hypot(e.x - p2.x, e.y - p2.y) <= hr + e.bodyRadiusFx + 4 * PX) { kind = 'body'; info = { src: e.bossPartId ?? e.enemyId, pat: 'body', aimErrDeg: -1, boss: e.bossPartId !== null }; break; }
        }
        if (kind === 'unknown' && world.boss.active) kind = 'boss_hull_or_hazard';
        if (kind === 'unknown') for (const h of world.pools.hazards) if (h.active && h.kind !== 'shatter_pulse') { kind = `hazard:${h.kind}`; break; }
      }
      // Offsets at the hit.
      const tgt = world.pools.enemies.find((e: any) => e.active && e.uid === bot.lockedTargetUid);
      let nearDx = 999, nearDy = 0, vis = 0, near72 = 0;
      for (const e of world.pools.enemies) {
        if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || e.y < 0 || e.y > PLAYFIELD_H_FX || e.x < 0 || e.x > PLAYFIELD_W_FX) continue;
        vis += 1;
        if (e.y < p2.y && Math.abs(e.x - p2.x) / PX < Math.abs(nearDx)) { nearDx = (e.x - p2.x) / PX; nearDy = (p2.y - e.y) / PX; }
      }
      for (const b of world.pools.enemyBullets) if (b.active && Math.hypot(b.x - p2.x, b.y - p2.y) <= 72 * PX) near72 += 1;
      const srcE = info ? world.pools.enemies.find((e: any) => e.active && e.uid === (best ? bullets.get(best.uid)?.srcUid : -2)) : null;
      hits.push({ sec: st.sec, boss: inBoss, t: st.ticks, kind, src: info?.src ?? '?', pat: info?.pat ?? '?', aimErr: info?.aimErrDeg ?? -1, bAge: best && kind !== 'body' ? best.ageTicks : -1,
        lv: p2.weaponLevel, x: Math.round(p2.x / PX), y: Math.round(p2.y / PX), tgtDx: tgt ? Math.round((tgt.x - p2.x) / PX) : null, tgtId: tgt ? tgt.bossPartId ?? tgt.enemyId : null,
        tgtIsSrc: tgt && best ? tgt.uid === bullets.get(best.uid)?.srcUid : false,
        srcDxNow: srcE ? Math.round((srcE.x - p2.x) / PX) : null, srcDxFire: info?.spawnDx ?? null, srcDyFire: info?.spawnDy ?? null, nearDx: Math.round(nearDx), nearDy: Math.round(nearDy), vis, near72, dodging,
        outcome: p2.stats.shatters > prevSh ? 'shatter' : p2.status === 'PendingDeathbomb' ? 'deathbomb_window' : 'death' });
      if (inBoss) st.bossHits += 1; else st.hits += 1;
    }
    if (st && p2.stats.deaths > prevDe) st.deaths += 1;
    if (st && p2.stats.bombsUsed > prevBombs) st.bombs += 1;

    // Per-tick stage stats (pre-boss only).
    if (st && !inBoss) {
      st.ticks += 1;
      st.lvSum += p2.weaponLevel;
      st.travelPx += Math.abs(p2.x - prevX) / PX;
      const yb = Math.min(3, Math.max(0, Math.floor((p2.y / PX - 180) / 45))); st.yHist[yb] += 1;
      if (firing) st.fireTicks += 1;
      let vis = 0, bul = 0, bulNear = 0, underAny = false;
      for (const e of world.pools.enemies) {
        if (!e.active) continue;
        if (!enemyUidToId.has(e.uid)) enemyUidToId.set(e.uid, { id: e.bossPartId ?? e.enemyId ?? '?', boss: e.bossPartId !== null || e.isBossAdd });
        if (e.bossPartId !== null || e.isBossAdd) continue;
        const isVis = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX && e.leadInTicks <= 0;
        let L = lives.get(e.uid);
        if (!L) { L = { expo: 0, expoClose: 0, lastHp: e.hpSub, id: e.enemyId ?? '?', vis: 0, firstVis: -1, lastVis: -1, fired: 0, dmg: 0, hp0: e.maxHpSub, firstHit: -1, under: 0 }; lives.set(e.uid, L); }
        const hb = hpBefore.get(e.uid);
        L.lastHp = e.hpSub;
        if (hb !== undefined && e.hpSub < hb) { st.dmgHp += (hb - Math.max(0, e.hpSub)) / 100; if (L.firstHit < 0) L.firstHit = world.tick; }
        if (isVis) {
          vis += 1; L.vis += 1; if (L.firstVis < 0) L.firstVis = world.tick; L.lastVis = world.tick;
          if (e.y < p2.y && Math.abs(e.x - p2.x) <= 16 * PX) { underAny = true; L.under += 1; if (p2.y - e.y <= 160 * PX) L.expo += 1; if (p2.y - e.y <= 80 * PX) L.expoClose += 1; }
        }
      }
      // Enemies that vanished this tick: killed (hp <= 0 or slot reused) or leaked.
      for (const [uid, L] of lives) {
        const e = world.pools.enemies.find((x: any) => x.uid === uid);
        if (e && e.active) continue;
        flushLife(uid, L, L.lastHp <= 0 || !!(e && e.hpSub <= 0));
        lives.delete(uid);
      }
      for (const b of world.pools.enemyBullets) { if (!b.active) continue; bul += 1; if (Math.hypot(b.x - p2.x, b.y - p2.y) <= 72 * PX) bulNear += 1; }
      st.visSum += vis; st.bulSum += bul; st.bulNearSum += bulNear; if (underAny) st.underAny += 1;
      const tgt = world.pools.enemies.find((e: any) => e.active && e.uid === bot.lockedTargetUid && e.bossPartId === null);
      if (tgt) { const d = Math.abs(tgt.x - p2.x) / PX; st.dxTgtSum += d; st.dxTgtN += 1; if (d <= 10) st.underTgt += 1; if (tgt.y >= p2.y - 8 * PX) st.tgtBelow = (st.tgtBelow ?? 0) + 1; }
      // Live shooters level with / below the pilot within 48 px laterally (forward weapons cannot reach them).
      for (const e of world.pools.enemies) if (e.active && e.hpSub > 0 && e.bossPartId === null && e.y >= p2.y - 8 * PX && e.y <= PLAYFIELD_H_FX && Math.abs(e.x - p2.x) <= 48 * PX && ((ENEMIES as any)[e.enemyId]?.attacks?.length ?? 0) > 0) { st.shooterBelow = (st.shooterBelow ?? 0) + 1; break; }
    } else if (st) st.bossTicks += 1;

    if (world.timeline.sectorIndex !== prevSec) close(false);
  }
  const outcome = world.phase === 'Victory' ? 'Victory' : world.phase === 'GameOver' ? 'GameOver' : 'Timeout';
  if (st) close(outcome === 'GameOver');
  return { outcome, stages, hits };
}

it(`d1 diag ${weapon} ${tag}`, () => {
  for (const seed of seeds) {
    const r = runOne(seed);
    appendFileSync(out, JSON.stringify({ tag, weapon, preset, seed, cf: process.env.CF ?? null, bot: botOverride ?? null, ...r }) + '\n');
  }
});
