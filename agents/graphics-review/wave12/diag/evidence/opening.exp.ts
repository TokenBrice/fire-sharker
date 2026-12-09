// Throwaway (wave12 diag CORE_S1_TTK): plays the first 90 s of Core Sector 1 and Classic Stage 1 at weapon Lv1 with
// every plane, two bot styles and 8 seeds, and records per-enemy visibility / tangibility / kill telemetry.
// Env: EXP_OUT (jsonl path), TREE (label), HP_SWAP=1 (counterfactual registry: Core S1 non-economy events at 6_000
// bps, Classic S1 H_S1 events at 10_000 bps), BOMBS=1 keeps the tracking bot's bombs (default: stripped),
// CF=seg0_hp|lanes|both rewrites Core S1 seg0 (see registryFor), STAGES=comma list,
// GOD=0 disables the per-tick i-frame top-up (default on, so both bots play the full window).
// Visible box = main's v0.8 sprite extents (ENEMY_ART_GEOMETRY, imported by relative path so v0.7 uses the same box).
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY } from '@content/registry';
import { INPUT_BIT, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '@bots/campaignBots';
import { ENEMY_ART_GEOMETRY } from '../../../../../src/content/enemyHitGeometry';

const TICKS = 5_400;
const WEAPONS = ['wpn_flamer', 'wpn_spread', 'wpn_beam', 'wpn_seeker', 'wpn_flame'] as const;
const STAGES = (process.env.STAGES ?? 'sec_1_emerald_foothills,classic_s1').split(',');
const BOTS = ['track', 'centre'] as const;
const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const ECONOMY = new Set(['enemy_red_blimp', 'enemy_fuel_depot', 'enemy_bomb_depot', 'enemy_retrofit_zeppelin', 'enemy_supply_convoy_truck']);

function rewriteHp(node: any, from: number, to: number, skipEconomy: boolean): any {
  if (Array.isArray(node)) return node.map((n) => rewriteHp(n, from, to, skipEconomy));
  if (node === null || typeof node !== 'object') return node;
  const out: any = {};
  for (const [k, v] of Object.entries(node)) out[k] = rewriteHp(v, from, to, skipEconomy);
  if (typeof node.hpScaleBps === 'number' && node.hpScaleBps === from && !(skipEconomy && ECONOMY.has(node.enemyId))) out.hpScaleBps = to;
  return out;
}

function registryFor(): any {
  const R0: any = CONTENT_REGISTRY;
  if (process.env.CF === 'seg0_hp' || process.env.CF === 'lanes' || process.env.CF === 'both') {
    // Counterfactuals on Core S1 seg0 only: 'seg0_hp' = non-economy events at 6_000 bps; 'lanes' = ground lanes
    // clamped to 25..75 % (x 68..203 px); 'both' = both.
    const s1 = R0.sectors.sec_1_emerald_foothills;
    const seg0 = s1.segments[0];
    const events = seg0.events.map((ev: any) => {
      let out = { ...ev };
      if (process.env.CF !== 'lanes' && ev.hpScaleBps === 10_000 && !ECONOMY.has(ev.enemyId)) out.hpScaleBps = 6_000;
      if (process.env.CF !== 'seg0_hp' && ev.path === 'scroll_ground' && ev.xFracBps >= 0) {
        const lo = Math.min(ev.xFracBps, ev.xFracBps + (ev.count - 1) * ev.xStepBps);
        const hi = Math.max(ev.xFracBps, ev.xFracBps + (ev.count - 1) * ev.xStepBps);
        const span = hi - lo;
        const nlo = Math.max(2_500, Math.min(lo, 7_500 - span));
        out.xFracBps = ev.xFracBps - lo + nlo;
        if (hi - lo > 5_000) out.xStepBps = Math.trunc(ev.xStepBps * 5_000 / (hi - lo)), out.xFracBps = ev.xStepBps >= 0 ? 2_500 : 7_500;
      }
      return out;
    });
    return { ...R0, sectors: { ...R0.sectors, sec_1_emerald_foothills: { ...s1, segments: [{ ...seg0, events }, ...s1.segments.slice(1)] } } };
  }
  if (process.env.HP_SWAP !== '1') return CONTENT_REGISTRY;
  const R: any = CONTENT_REGISTRY;
  return {
    ...R,
    sectors: { ...R.sectors, sec_1_emerald_foothills: rewriteHp(R.sectors.sec_1_emerald_foothills, 10_000, 6_000, true) },
    classicSectors: { ...R.classicSectors, classic_s1: rewriteHp(R.classicSectors.classic_s1, 6_000, 10_000, true) },
  };
}

function centreInput(world: any): number {
  const p = world.players[0];
  const tx = PLAYFIELD_W_FX >> 1;
  const ty = Math.trunc(PLAYFIELD_H_FX * 0.8);
  let m = INPUT_BIT.FIRE;
  if (p.x < tx - 512) m |= INPUT_BIT.RIGHT; else if (p.x > tx + 512) m |= INPUT_BIT.LEFT;
  if (p.y < ty - 512) m |= INPUT_BIT.DOWN; else if (p.y > ty + 512) m |= INPUT_BIT.UP;
  return m;
}

interface Track {
  id: string; layer: string; maxHp: number; spawnTick: number; visTick: number; hitTick: number; ctrOnTick: number; endTick: number;
  killed: boolean; dmg: number; visIntangible: number; visClosed: number; shotsIntangible: number; shotsClosed: number; shotsBoxOnly: number;
  lastHp: number; slot: number; leadIn0: number; x0: number; xHit: number;
}

function runOne(reg: any, stage: string, weapon: string, bot: string, seed: number): any {
  const world: any = createCampaignWorld({ style: 'mastered', seed, startSectorId: stage as any, p1WeaponId: weapon as any, startWeaponLevel: 1, registry: reg } as any);
  const tracks = new Map<number, Track>();
  const done: Track[] = [];
  const powerTicks: number[] = [];
  const levelUps: number[] = [];
  let hitStop = 0, deaths = 0, shotsFired = 0;
  const shotGen: number[] = [];
  const shotWasActive: boolean[] = [];
  const shotSeen = new Set<string>();
  const W = PLAYFIELD_W_FX, H = PLAYFIELD_H_FX;
  for (let t = 0; t < TICKS; t++) {
    if (world.phase === 'RefitOffer') { pickRefitOfferForBot(world, reg); continue; }
    if (world.phase !== 'Playing') break;
    let input = bot === 'track' ? campaignBotInput('mastered', world, 0, 0, reg) : centreInput(world);
    if (process.env.BOMBS !== '1') input &= ~INPUT_BIT.BOMB;
    const lvBefore = world.players[0].weaponLevel;
    // God mode (test-side) so a dying bot keeps measuring the whole window; deaths are still counted via events.
    if (process.env.GOD !== '0') { world.players[0].iFrames = Math.max(world.players[0].iFrames, 2); }
    if (world.hitStopTicks > 0) hitStop++;
    stepWorld(world, input, 0, reg, { maxSectorIndex: 0 } as any);
    const ev = world.events;
    for (let i = 0; i < ev.count; i++) {
      const e = ev.items ? ev.items[i] : ev.events?.[i] ?? ev.ring?.[i];
      if (!e) continue;
      if (e.type === 'pickup_collected' && e.kind === 'power') powerTicks.push(world.tick);
      if (e.type === 'player_death') deaths++;
    }
    if (world.players[0].weaponLevel > lvBefore) levelUps.push(world.tick);
    // Shots: count unique shot instances per slot activation.
    const shots = world.pools.playerShots;
    for (let s = 0; s < shots.length; s++) {
      const sh = shots[s];
      if (sh.active && !shotWasActive[s]) { shotGen[s] = (shotGen[s] ?? 0) + 1; shotsFired++; }
      shotWasActive[s] = sh.active;
    }
    // Enemies.
    const enemies = world.pools.enemies;
    const live = new Set<number>();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || e.bossPartId !== null && e.bossPartId !== undefined) continue;
      live.add(e.uid);
      let tr = tracks.get(e.uid);
      if (tr === undefined) {
        tr = { id: e.enemyId, layer: e.layer, maxHp: e.maxHpSub, spawnTick: world.tick, visTick: -1, hitTick: -1, ctrOnTick: -1, endTick: -1, killed: false, dmg: 0,
          visIntangible: 0, visClosed: 0, shotsIntangible: 0, shotsClosed: 0, shotsBoxOnly: 0, lastHp: e.hpSub, slot: i, leadIn0: e.leadInTicks ?? 0, x0: Math.round(e.x / 256), xHit: -999 };
        tracks.set(e.uid, tr);
      }
      if (e.hpSub < tr.lastHp) tr.dmg += tr.lastHp - Math.max(0, e.hpSub);
      tr.lastHp = e.hpSub;
      const g: any = (ENEMY_ART_GEOMETRY as any)[e.enemyId];
      const hw = g ? g.visHalfWFx : e.radiusFx, hh = g ? g.visHalfHFx : e.radiusFx;
      const vis = e.x + hw > 0 && e.x - hw < W && e.y + hh > 0 && e.y - hh < H;
      const ctrOn = e.x >= 0 && e.x <= W && e.y >= 0 && e.y <= H;
      const intang = (e.leadInTicks ?? 0) > 0;
      const closed = e.shutterOpen === false;
      if (vis && tr.visTick < 0) tr.visTick = world.tick;
      if (ctrOn && tr.ctrOnTick < 0) tr.ctrOnTick = world.tick;
      if (vis && !intang && !closed && tr.hitTick < 0) { tr.hitTick = world.tick; tr.xHit = Math.round(e.x / 256); }
      if (vis && intang) tr.visIntangible++;
      if (vis && closed) tr.visClosed++;
      if (vis) {
        for (let s = 0; s < shots.length; s++) {
          const sh = shots[s];
          if (!sh.active) continue;
          if (Math.abs(sh.x - e.x) > hw || Math.abs(sh.y - e.y) > hh) continue;
          const key = `${e.uid}:${s}:${shotGen[s]}`;
          if (shotSeen.has(key)) continue;
          if (intang) { shotSeen.add(key); tr.shotsIntangible++; }
          else if (closed) { shotSeen.add(key); tr.shotsClosed++; }
          else {
            const dx = sh.x - e.x, dy = sh.y - e.y, r = e.radiusFx + (sh.radiusFx ?? 0);
            if (dx * dx + dy * dy > r * r) { shotSeen.add(key); tr.shotsBoxOnly++; }
          }
        }
      }
    }
    for (const [uid, tr] of tracks) {
      if (live.has(uid)) continue;
      tr.endTick = world.tick;
      const slot = enemies[tr.slot];
      tr.killed = tr.lastHp <= 0 || (slot.uid === uid && slot.hpSub <= 0);
      if (tr.killed && tr.lastHp > 0) tr.dmg += tr.lastHp;
      done.push(tr);
      tracks.delete(uid);
    }
  }
  for (const tr of tracks.values()) done.push(tr); // still alive at window end (endTick -1)
  const p = world.players[0];
  return { stage, weapon, bot, seed, ticks: world.tick, hitStop, deaths, shotsFired, finalLevel: p.weaponLevel, pIcons: p.pIconsInTier, powerTicks, levelUps, enemies: done };
}

it('opening', () => {
  const reg = registryFor();
  const lines: string[] = [];
  for (const stage of STAGES) for (const weapon of WEAPONS) for (const bot of BOTS) for (const seed of SEEDS) {
    const r = runOne(reg, stage, weapon, bot, seed);
    lines.push(JSON.stringify({ tree: process.env.TREE ?? 'main', hpSwap: process.env.HP_SWAP === '1', ...r }));
  }
  writeFileSync(process.env.EXP_OUT!, lines.join('\n') + '\n');
});
