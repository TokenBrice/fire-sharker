import type { BossOverlayLayer, BossOverlaySprite } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { v8DirIndex, v8Frame } from '../sprites/v8Packs';

// Classic Stage 1 mini-boss `enemy_classic_heavy_tank` ("Heavy Super-Tank") — v0.8 roll-out task b1.
//
// The C1 "boss" is a rail-held elite ENEMY, not a `BossVisualSpec` boss, so it has no entry in the classic boss visual
// registry. With `?v8art=1` the pack assets/sprites/c1-boss replaces its hull (`enemy_classic_heavy_tank`) and husk,
// and the renderer's enemy path asks this module for a render-only overlay (renderer.ts, marked `b1`): rolling tread
// frames, damage overlays by HP tier, a turret that traverses toward the pilot through 16 direction frames (slewed, not
// snapped), main-gun recoil and muzzle blasts, exhaust smoke, blinking lamps, a pulsing weak point, fires and smoke.
//
// Sim truth (READ-ONLY, src/content/enemies.ts): one hitbox around the unit centre and every bullet spawns AT the unit
// centre, so the turret pivot sits exactly there. Nothing here is ever written back to the sim; the per-unit memory
// below (last attack timers, turret angle) is render-side only.

export const V8_C1_ENEMY_ID = 'enemy_classic_heavy_tank';

/** Hull damage spots, screen px from the unit centre: [x, y, radius, tier] (= tools/spritegen/units/bossC1/fx.ts). */
export const V8_C1_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-21, -12, 5, 1], [11, -35, 6, 1], [15, 27, 5, 1],
  [21, 2, 6, 2], [-12, -37, 7, 2], [-11, 28, 6, 2],
  [-30, 35, 5, 3], [31, -44, 5, 3], [0, -31, 6, 3], [21, 33, 5, 3],
];
/** Ground-shadow offset of the hull silhouette (the deck sits ~14 px up; light from the top-left). */
export const V8_C1_HULL_SHADOW: readonly [number, number] = [7, 9];
/** Turret + gun shadow cast onto the deck and the ground beyond it. */
const TURRET_SHADOW: readonly [number, number] = [6, 9];
/** Muzzle distance from the pivot along the gun, and the vent (weak point) on the turret roof, turret-local. */
const MUZZLE = 58;
const VENT: readonly [number, number] = [4.5, -4.6];
const STACKS: readonly (readonly [number, number])[] = [[-20, -47], [20, -47]];
const TREAD_PERIOD = 4;
/** HP fractions at which the damage tiers start. */
const TIER_HP = [0.7, 0.4, 0.15] as const;
/** Turret slew rate (rad per sim tick). */
const SLEW = 0.07;

export interface V8C1Input {
  readonly uid: number;
  /** Sim tick + interpolation alpha. */
  readonly time: number;
  readonly hpFrac: number;
  /** Sim attack timers (curtain = main gun, aimed = coaxial pair); a jump up means that attack just fired. */
  readonly attackTimers: readonly number[];
  /** Pixi rotation toward the nearest pilot (0 = south, clockwise), or null when nobody is drawn. */
  readonly aimRotation: number | null;
  /** Unit y in ground space (screen y minus the scroll): drives the rolling treads and the dust. */
  readonly groundY: number;
}

export interface V8C1Sprite extends BossOverlaySprite {
  /** Gets the unit's hit-flash silhouette on top. */
  flash: boolean;
}

interface Memory { timers: number[]; mainAt: number; coaxAt: number; angle: number; time: number }
const MEMORY = new Map<number, Memory>();

const sid = (id: string): SpriteId => id as SpriteId;
const POOL: V8C1Sprite[] = [];
let used = 0;
let target: V8C1Sprite[] = [];
function emit(id: string, x: number, y: number, layer: BossOverlayLayer, alpha = 1, additive = false, tint = 0xffffff, flash = false): void {
  let o = POOL[used];
  if (!o) {
    o = { id: sid(id), x, y, layer, alpha, additive, tint, flash };
    POOL.push(o);
  } else {
    o.id = sid(id); o.x = x; o.y = y; o.layer = layer; o.alpha = alpha; o.additive = additive; o.tint = tint; o.flash = flash;
  }
  used++;
  target.push(o);
}

function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}
const wrap = (a: number): number => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r <= -Math.PI) r += Math.PI * 2;
  return r;
};

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks, rising and drifting with the wind. */
function puffs(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const t = time + (i * life) / n + seed * 7;
    const age = ((t % life) + life) % life;
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor(t / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 3), Math.round(y - age * rise), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c1_glow_amber', x, y - 3, 'top', (big ? 0.36 : 0.24) + 0.1 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c1_fire_${k}`, x, y, 'top');
  if (big) emit(`v8b_c1_fire_${(k + 2) & 3}`, x + 4, y + 2, 'top');
}

function lamp(x: number, y: number, on: boolean, red: boolean): void {
  if (!on) {
    emit('v8b_c1_lamp_red_off', x, y, 'top');
    return;
  }
  emit(red ? 'v8b_c1_lamp_red_on' : 'v8b_c1_lamp_amber_on', x, y, 'top');
  emit(red ? 'v8b_c1_glow_red' : 'v8b_c1_glow_lamp', x, y, 'top', 0.4, true);
}

export function v8C1Tier(hpFrac: number): 0 | 1 | 2 | 3 {
  return hpFrac < TIER_HP[2] ? 3 : hpFrac < TIER_HP[1] ? 2 : hpFrac < TIER_HP[0] ? 1 : 0;
}

/** Drop all render-side memory (tests). Units that leave the field are dropped automatically after 240 ticks. */
export function v8C1Reset(): void {
  MEMORY.clear();
}

/**
 * Overlay sprites for one C1 tank this frame, positioned relative to the unit centre. Layers: `under` (before the
 * hull), `over` (treads, damage, turret shadow: after the hull) and `top` (gun, turret, glow, FX).
 */
export function v8C1Overlay(s: Readonly<V8C1Input>, out: V8C1Sprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  // ── render-side memory: fire events from the attack timers, the slewed turret angle
  for (const [uid, m] of MEMORY) if (t - m.time > 240 || m.time > t + 1) MEMORY.delete(uid); // gone, or a new run
  let mem = MEMORY.get(s.uid);
  if (!mem) {
    mem = { timers: [...s.attackTimers], mainAt: -1e9, coaxAt: -1e9, angle: s.aimRotation ?? 0, time: t };
    MEMORY.set(s.uid, mem);
  }
  const t0 = s.attackTimers[0], t1 = s.attackTimers[1];
  if (t0 !== undefined && mem.timers[0] !== undefined && t0 > mem.timers[0]) mem.mainAt = Math.floor(t);
  if (t1 !== undefined && mem.timers[1] !== undefined && t1 > mem.timers[1]) mem.coaxAt = Math.floor(t);
  mem.timers.length = 0;
  for (const v of s.attackTimers) mem.timers.push(v);
  const dt = Math.max(0, Math.min(8, t - mem.time));
  mem.time = t;
  if (s.aimRotation !== null) {
    const d = wrap(s.aimRotation - mem.angle);
    mem.angle = wrap(mem.angle + Math.max(-SLEW * dt, Math.min(SLEW * dt, d)));
  }
  const dir = v8DirIndex(16, mem.angle);
  const a = ((dir - 8) * Math.PI) / 8;
  const dx = -Math.sin(a), dy = Math.cos(a);
  const mainAge = t - mem.mainAt;
  const coaxAge = t - mem.coaxAt;
  const tier = v8C1Tier(s.hpFrac);

  // ── under the hull: track dust kicked up behind both tracks (more when the ground speed is high)
  const phase = Math.floor(((s.groundY % TREAD_PERIOD) + TREAD_PERIOD) % TREAD_PERIOD);
  for (const x of [-31, 31]) puffs('v8b_c1_dust', 5, x, -50, t, 2, 7, x > 0 ? 3 : 1, 'under', 0.42, 0.15, x * 0.004);

  // ── over the hull: rolling treads, cumulative damage, the turret + gun shadow on the deck and the ground
  if (phase > 0) emit(`v8b_c1_tread_${phase}`, 0, 0, 'over');
  if (tier > 0) emit(`v8b_c1_dmg_${tier}`, 0, 0, 'over');
  const recoil = mainAge < 10 ? Math.round(4 * (1 - mainAge / 10)) : coaxAge < 3 ? 1 : 0;
  const gunId = `v8b_c1_gun_d${v8Frame(dir)}`;
  const turretId = `${tier >= 2 ? 'v8b_c1_turretx' : 'v8b_c1_turret'}_d${v8Frame(dir)}`;
  const gx = Math.round(-dx * recoil) || 0, gy = Math.round(-dy * recoil) || 0; // `|| 0`: no -0
  const tk = mainAge < 4 ? 1 : 0;
  const tx = Math.round(-dx * tk) || 0, ty = Math.round(-dy * tk) || 0;
  emit(gunId, gx + TURRET_SHADOW[0], gy + TURRET_SHADOW[1], 'over', 0.42, false, 0x000000);
  emit(turretId, tx + TURRET_SHADOW[0], ty + TURRET_SHADOW[1], 'over', 0.42, false, 0x000000);

  // ── exhaust: idle grey puffs; a black blast when the main gun fires; soot once damaged
  const sooty = tier >= 2 || mainAge < 24;
  for (let i = 0; i < STACKS.length; i++) {
    const [x, y] = STACKS[i]!;
    puffs(sooty ? 'v8b_c1_soot' : 'v8b_c1_smoke', 6, x, y, t, sooty ? 3 : 2, sooty ? 6 : 8, i * 5 + 1, 'top', sooty ? 0.9 : 0.72, 0.3, 0.1);
  }

  // ── gun (under the turret so it slides into the mantlet on recoil), turret, weak point
  emit(gunId, gx, gy, 'top', 1, false, 0xffffff, true);
  emit(turretId, tx, ty, 'top', 1, false, 0xffffff, true);
  const vx = VENT[0] * Math.cos(a) - VENT[1] * Math.sin(a) + tx;
  const vy = VENT[0] * Math.sin(a) + VENT[1] * Math.cos(a) + ty;
  const beat = 0.5 + 0.5 * Math.sin((t * Math.PI) / (tier >= 3 ? 7 : tier >= 2 ? 11 : 18));
  const flicker = tier >= 3 && h01(Math.floor(t / 2)) < 0.25 ? 0.35 : 0;
  emit('v8b_c1_glow_amber', Math.round(vx), Math.round(vy), 'top', 0.2 + 0.18 * beat + 0.08 * tier + flicker, true);

  // ── muzzle: main-gun blast (3 frames) at the barrel tip, coaxial flicker beside the mantlet
  if (mainAge >= 0 && mainAge < 9) {
    const k = Math.min(2, Math.floor(mainAge / 3));
    const mx = Math.round(dx * (MUZZLE + 3) + gx), my = Math.round(dy * (MUZZLE + 3) + gy);
    emit(`v8b_c1_muzzle_${k}`, mx, my, 'top');
    emit('v8b_c1_glow_amber', mx, my, 'top', 0.55 - k * 0.15, true);
    if (mainAge < 6) emit('v8b_c1_glow_amber', 0, 0, 'top', 0.25, true);
  }
  if (coaxAge >= 0 && coaxAge < 5) {
    const k = Math.min(2, Math.floor(coaxAge / 2));
    const px = -dy * 7, py = dx * 7; // coaxial gun beside the mantlet
    emit(`v8b_c1_coax_${k}`, Math.round(dx * 21 + px), Math.round(dy * 21 + py), 'top');
  }

  // ── damage: steam from light hits, fires and black smoke from tier-2/3 holes, sparks near death
  for (let i = 0; i < V8_C1_DAMAGE_SPOTS.length; i++) {
    const [x, y, , k] = V8_C1_DAMAGE_SPOTS[i]!;
    if (k > tier) continue;
    // a few fires, never a bonfire: the tier-2 holes burn, plus the two biggest tier-3 holes near death
    const burns = k === 2 || (k === 3 && (i === 8 || i === 6));
    if (burns) fire(x, y, t, i, k === 2 && tier >= 3);
    if (k >= 2) puffs('v8b_c1_soot', 6, x + 2, y - 3, t, burns ? 2 : 1, 7, 20 + i, 'top', 0.8, 0.3, 0.14);
    else puffs('v8b_c1_steam', 4, x, y - 2, t, 1, 6, 40 + i, 'top', 0.5, 0.35, 0.1);
  }
  if (tier >= 3) {
    const cyc = Math.floor(t / 8);
    if (h01(cyc) < 0.6) {
      const spot = V8_C1_DAMAGE_SPOTS[(cyc % 4) + 6]!;
      emit(`v8b_c1_spark_${Math.floor(t / 3) % 3}`, spot[0] + Math.round((h01(cyc * 7) - 0.5) * 8), spot[1] - 3, 'top');
    }
  }

  // ── lamps: slow red beacons on the rear mudguards, amber headlights steady (they blink once damaged)
  const slow = t % 60 < 14;
  lamp(-31, -45, slow, true);
  lamp(31, -45, (t + 30) % 60 < 14, true);
  const lights = tier < 2 || t % 16 < 11;
  lamp(-20, 16, lights, false);
  lamp(20, 16, lights && (tier < 3 || t % 22 < 15), false);
  target = [];
}
