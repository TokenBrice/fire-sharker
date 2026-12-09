// Shared test-side helpers for the v09 m2 weapon diagnosis. Runs unchanged on v0.7 (5f37e53), the v0.8 bisect
// checkouts and main through the `@sim` / `@content` / `@bots` aliases (see vitest.exp.config.ts). Nothing here
// edits content: counterfactuals are registry copies (`withWeaponTiers`, `scaleWeaponDamage`, `scaleHp`).
import { CONTENT_REGISTRY } from '@content/registry';
import { INPUT_BIT, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createCampaignWorld } from '@bots/campaignBots';

export const WEAPONS = ['wpn_flamer', 'wpn_beam', 'wpn_spread', 'wpn_seeker', 'wpn_flame'] as const;
export type W = (typeof WEAPONS)[number];
export const SHORT: Record<string, string> = { wpn_flamer: 'FireShark', wpn_beam: 'Lancer', wpn_spread: 'Shrike', wpn_seeker: 'Wasp', wpn_flame: 'Torch' };
export const FAMILIES: Record<string, [string, string, string]> = {
  wpn_spread: ['flak', 'buckshot', 'ricochet'],
  wpn_flame: ['napalm', 'backdraft', 'lance'],
  wpn_beam: ['rail', 'arc', 'refr'],
  wpn_seeker: ['macross', 'breach', 'salvo'],
  wpn_flamer: ['hydra', 'nova', 'dragon'],
};
/** Overhaul mask: family f at rank r (ranks contiguous) = bits f*3 .. f*3+r-1. */
export function maskOf(family: number, rank: number): number {
  let m = 0;
  for (let r = 1; r <= rank; r++) m |= 1 << (family * 3 + r - 1);
  return m;
}
export function maskLabel(weapon: string, mask: number): string {
  if (mask === 0) return 'bare';
  const parts: string[] = [];
  for (let f = 0; f < 3; f++) {
    let r = 0;
    for (let k = 1; k <= 3; k++) if (mask & (1 << (f * 3 + k - 1))) r = k;
    if (r > 0) parts.push(`${FAMILIES[weapon]![f]}${r}`);
  }
  return parts.join('+');
}

export const PX = 256;
export const CX = PLAYFIELD_W_FX >> 1;
export const PLAYER_Y = 288 * PX;

/** Emitted HP/s straight from the tier table (Σ damageSub × count × 60 / cooldown / 100). */
export function tableDps(reg: any, weapon: string, level: number): number {
  const t = reg.weapons[weapon].tiers[level - 1];
  let s = 0;
  for (const e of t.emitters) s += e.damageSub * e.count;
  return (s * 60) / t.cooldownTicks / 100;
}

/** Bench world: solo pilot teleported to (x, y), takeoff skipped, level + mask forced, field cleared. */
export function benchWorld(reg: any, weapon: string, level: number, mask: number, seed = 1): any {
  const world: any = createCampaignWorld({ style: 'mastered', seed, startSectorId: 'sec_1_emerald_foothills', p1WeaponId: weapon as any, startWeaponLevel: level as any, registry: reg } as any);
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.x = CX;
  p.y = PLAYER_Y;
  p.weaponLevel = level;
  p.upgradeMask = mask;
  clearField(world, null);
  return world;
}

export function clearField(world: any, keep: any): void {
  for (const e of world.pools.enemies) if (e !== keep && e.active) e.active = false;
  for (const b of world.pools.enemyBullets) b.active = false;
  for (const k of world.pools.pickups) k.active = false;
}

export function spawnDummy(world: any, reg: any, enemyId: string, hpScaleBps = 10_000): any {
  spawnEnemyFromEvent(world, { atTick: 0, enemyId, count: 1, spacingTicks: 0, xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps, path: 'scroll_ground' } as any, 0, reg);
  let t: any = null;
  for (const e of world.pools.enemies) if (e.active && e.enemyId === enemyId) t = e;
  return t;
}

/** Shot category for damage attribution. */
export function shotCat(weapon: string, s: any, ownerX: number): string {
  if (s.isInterceptor) return 'drone';
  if ((s.genDepth ?? 0) > 0 || s.isShrapnel) return 'child';
  if ((s.shotBehavior ?? 0) !== 0 && s.shotBehavior !== 1) return 'special';
  switch (weapon) {
    case 'wpn_flamer':
      return s.shotClass === 1 ? 'core' : s.shotClass === 2 ? 'flank' : 'other';
    case 'wpn_beam':
      return s.shotClass === 1 ? 'core' : s.shotClass === 2 ? 'rail' : s.shotClass === 3 ? 'wing' : 'other';
    case 'wpn_spread':
      return s.shotClass === 1 ? 'spear' : s.shotClass === 2 ? 'mid' : s.shotClass === 3 ? 'crescent' : 'other';
    case 'wpn_seeker':
      return s.shotClass === 3 ? 'cruise' : 'micro';
    case 'wpn_flame': {
      // Torch has no shotClass: the 0-degree nozzle(s) are the core, every fanned nozzle a side.
      const a = ((s.angleAng ?? 768) - 768 + 1024) & 1023;
      const off = a > 512 ? 1024 - a : a;
      return off <= 2 && Math.abs((s.originX ?? ownerX) - ownerX) <= 8 * PX ? 'core' : 'side';
    }
  }
  return 'other';
}

/**
 * Per-tick shot ledger: new primaries (emitted damage per category), finished missiles (seeker telemetry) and
 * new hits on a given set of enemy uids (for delivered-damage attribution).
 */
export class ShotLedger {
  seen = new Set<number>();
  emitted: Record<string, number> = {};
  hitSeen = new Set<string>();
  slotUid: number[] = [];
  live = new Map<number, { born: number; minSpd: number; locks: number; lastLock: number; cat: string; dmg: number; x0: number; y0: number }>();
  ended: { cat: string; reason: string; age: number; spd: number; minSpd: number; hitLocked: number; dmg: number; locks: number }[] = [];
  constructor(readonly weapon: string) {}

  /** Call after every stepWorld. Returns the shots that newly hit `uid` this tick. */
  scan(world: any, measuring: boolean, targetUids: Set<number> | null): { s: any; cat: string; uid: number }[] {
    const p = world.players[0];
    const shots = world.pools.playerShots;
    const newHits: { s: any; cat: string; uid: number }[] = [];
    const scanHits = (s: any) => {
      if (targetUids === null) return;
      for (const u of s.hitUids) {
        if (!targetUids.has(u)) continue;
        const k = `${s.uid}:${u}`;
        if (this.hitSeen.has(k)) continue;
        this.hitSeen.add(k);
        newHits.push({ s, cat: shotCat(this.weapon, s, p.x), uid: u });
      }
    };
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      const prevUid = this.slotUid[i];
      if (prevUid !== undefined && !s.active && s.uid === prevUid) scanHits(s);
      // A missile that was live in this slot has ended (freed, or the slot got re-claimed).
      if (prevUid !== undefined && (!s.active || s.uid !== prevUid)) {
        const L = this.live.get(prevUid);
        if (L !== undefined) {
          if (s.uid === prevUid) {
            const spd = Math.hypot(s.vx, s.vy) / PX;
            const hit = s.hitUids.length > 0;
            const out = s.x < 0 || s.x > PLAYFIELD_W_FX || s.y < 0 || s.y > PLAYFIELD_H_FX;
            const reason = hit ? 'hit' : s.ageTicks >= s.maxAgeTicks - 1 ? 'expired' : out ? 'culled' : 'other';
            const hitLocked = hit ? (s.hitUids.includes(s.homingTargetUid) ? 1 : 0) : 0;
            if (measuring) this.ended.push({ cat: L.cat, reason, age: s.ageTicks, spd, minSpd: Math.min(L.minSpd, spd), hitLocked, dmg: L.dmg, locks: L.locks });
          } else if (measuring) this.ended.push({ cat: L.cat, reason: 'unknown', age: -1, spd: -1, minSpd: L.minSpd, hitLocked: 0, dmg: L.dmg, locks: L.locks });
          this.live.delete(prevUid);
        }
        this.slotUid[i] = undefined as any;
      }
      if (!s.active) continue;
      if (!this.seen.has(s.uid)) {
        this.seen.add(s.uid);
        const cat = shotCat(this.weapon, s, p.x);
        if (measuring) this.emitted[cat] = (this.emitted[cat] ?? 0) + s.damageSub;
        if ((s.turnRateAng ?? 0) > 0 && (s.genDepth ?? 0) === 0) {
          this.live.set(s.uid, { born: world.tick, minSpd: Math.hypot(s.vx, s.vy) / PX, locks: 0, lastLock: -1, cat, dmg: s.damageSub, x0: s.x, y0: s.y });
        }
      }
      this.slotUid[i] = s.uid;
      const L = this.live.get(s.uid);
      if (L !== undefined) {
        L.minSpd = Math.min(L.minSpd, Math.hypot(s.vx, s.vy) / PX);
        if (s.homingTargetUid >= 0 && s.homingTargetUid !== L.lastLock) { L.locks++; L.lastLock = s.homingTargetUid; }
      }
      scanHits(s);
    }
    return newHits;
  }
}

/** Registry copy with `weapon`'s tiers replaced (counterfactual weapon numbers). */
export function withWeaponTiers(reg: any, weapon: string, tiers: any[]): any {
  return { ...reg, weapons: { ...reg.weapons, [weapon]: { ...reg.weapons[weapon], tiers } } };
}

/** Registry copy with every emitter damage of `weapons` scaled by `k`. */
export function scaleWeaponDamage(reg: any, weapons: readonly string[], k: number): any {
  const out = { ...reg, weapons: { ...reg.weapons } };
  for (const w of weapons) {
    const def = reg.weapons[w];
    out.weapons[w] = { ...def, tiers: def.tiers.map((t: any) => ({ ...t, emitters: t.emitters.map((e: any) => ({ ...e, damageSub: Math.round(e.damageSub * k) })) })) };
  }
  return out;
}

export function fireInput(): number {
  return INPUT_BIT.FIRE;
}

export function step(world: any, input: number, reg: any): void {
  stepWorld(world, input, 0, reg, { maxSectorIndex: world.rules?.maxSectorIndex ?? 0 } as any);
}

export { CONTENT_REGISTRY, INPUT_BIT, PLAYFIELD_W_FX, PLAYFIELD_H_FX };
