import { BOSS_C9_HOVERCRAFT_TRIO } from '@content/classic/bosses/c9HovercraftTrio';
import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartPose,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from './shared';

// Stage 9 — Glacier Ice-Hovercraft Squadron (`boss_c9_hovercraft_trio`, `$58` ×3, `boss_s9.png`):
// THREE separate ornate oval crimson / gold / emerald ice-hovercraft, ZERO connecting bridge.
//   Command hull `boss_c9_hull` 176×236 (2×) = 88×118 logical, centred on the boss.
//   Escorts `boss_c9_escort_l/r` 140×196 (2×) = 70×98 logical, independent live parts at (±72, +14)
//   gliding on opposing 2D raised-cosine hover arcs, each with its own part-bound wake & ground shadow.
//
// v0.8 (`?v8art=1`, assets/sprites/c9-boss, tools/spritegen/buildC9Boss.ts, task b9): the same sim parts carry three
// heavy arctic assault hovercraft of one family — dark navy hulls on black rubber skirts with a bright steel rim, big
// twin thrust fans at the stern, signal bands that name each craft (command red, port escort amber, starboard escort
// green) — plus a render-only overlay: detached hover shadows (bobbing), the air-cushion snow ring, a blown-snow plume
// trailing behind, spinning fans, skirt ripple, escort turret traverse, lamps, per-craft damage by tier (holes, torn
// skirt, a dead burning fan, smoke), and per-craft deaths (an escort spins out, slams into the ice and leaves a burning
// wreck that the glacier carries away; the command craft settles onto the ice and its crash wreck is drawn whole).
// Sim offsets, hit areas, phases and destruction order are unchanged.
const ESCORT_L = 'boss_c9_hovercraft_trio_escort_l';
const ESCORT_R = 'boss_c9_hovercraft_trio_escort_r';
const WAKE_FRAMES = ['boss_c9_wake_0', 'boss_c9_wake_1'] as const;

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // Command hovercraft snow-spray cushion wake hugging both flanks of the oval skirt
  { frames: WAKE_FRAMES, offsetX: -39, offsetY: 0, mirrorX: false, tickShift: 2, placement: 'under_hull' },
  { frames: WAKE_FRAMES, offsetX: 39, offsetY: 0, mirrorX: true, tickShift: 2, placement: 'under_hull' },
  // Escort hovercraft wakes ride their live gliding part & vanish when that escort is shot down
  { frames: WAKE_FRAMES, offsetX: -31, offsetY: 0, mirrorX: false, tickShift: 2, placement: 'under_hull', partId: ESCORT_L },
  { frames: WAKE_FRAMES, offsetX: 31, offsetY: 0, mirrorX: true, tickShift: 2, placement: 'under_hull', partId: ESCORT_L },
  { frames: WAKE_FRAMES, offsetX: -31, offsetY: 0, mirrorX: false, tickShift: 2, placement: 'under_hull', partId: ESCORT_R },
  { frames: WAKE_FRAMES, offsetX: 31, offsetY: 0, mirrorX: true, tickShift: 2, placement: 'under_hull', partId: ESCORT_R },
];

const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3'],
    offsetX: -18,
    offsetY: 2,
    mirrorX: false,
  },
  {
    tierSprites: ['boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3'],
    offsetX: 18,
    offsetY: 2,
    mirrorX: true,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c9_hovercraft_trio_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 6,
    lockedSpriteId: 'boss_c9_core_locked',
    baySpriteId: 'boss_c9_core_bay',
    exposedSpriteId: 'boss_c9_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c9_shutter_left',
      rightSpriteId: 'boss_c9_shutter_right',
      pocketHalfWPx: 12,
      maxVisibleH2x: 48,
      retractFactor: 0.78,
    },
    coreLightRgb: [1.0, 0.68, 0.2],
    coreLightRadius2x: 118,
    coreLightIntensity: 0.46,
    emitsTelegraph: true,
  },
];

const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c9_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 },
  { spriteId: 'boss_c9_escort_l', offsetX: -72, offsetY: 14, alphaScale: 0.84, partId: ESCORT_L },
  { spriteId: 'boss_c9_escort_r', offsetX: 72, offsetY: 14, alphaScale: 0.84, partId: ESCORT_R },
];

/** v0.8 pack sprite ids (assets/sprites/c9-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 hovercraft rig (geometry constants mirror tools/spritegen/units/bossC9/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Detached hover shadows (screen px, lower-right): command craft, escorts. */
export const V8_C9_CMD_SHADOW = [10, 13] as const;
export const V8_C9_ESC_SHADOW = [8, 11] as const;
/** Fan centres (screen px from each craft's origin) and the escort turret socket. */
export const V8_C9_CMD_FANS: readonly (readonly [number, number])[] = [[-20, 42], [20, 42]];
export const V8_C9_ESC_FANS: readonly (readonly [number, number])[] = [[-12, 27], [12, 27]];
export const V8_C9_ESC_TURRET = [0, -17] as const;
/** Damage spots [x, y, radius, tier] — identical to CMD_DAMAGE / ESC_DAMAGE in tools/spritegen/units/bossC9/damage.ts. */
export const V8_C9_CMD_DAMAGE: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-30, -12, 5, 1], [14, -44, 4, 1], [30, 20, 5, 1],
  [-12, 26, 7, 2], [33, -8, 6, 2], [-34, 32, 6, 2],
  [10, -14, 7, 3], [-24, -36, 6, 3], [26, 40, 6, 3],
];
export const V8_C9_ESC_DAMAGE: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-16, -4, 4, 1], [12, 12, 4, 1],
  [8, -26, 5, 2], [-14, 18, 5, 2],
  [16, -8, 6, 3], [-6, 4, 5, 3],
];
/** Frame counts (= `FRAMES` in tools/spritegen/buildC9Boss.ts). */
export const V8_C9_FRAMES = { fan: 6, cushion: 4, ripple: 4, snow: 6, fire: 4, smoke: 6, crash: 6, spin: 16, spark: 3 } as const;
/** Escort spin-out: ticks from death to the crash; final heading (rad, clockwise) = the wreck's slew. */
export const V8_C9_SPIN_TICKS = 40;
export const V8_C9_WRECK_SLEW = [-2.3 - Math.PI * 4, 2.0 + Math.PI * 4] as const;
/** Ground scroll during the boss segment (px per tick, `SCROLL_BASE_FX`): crashed wrecks ride the glacier away. */
const GROUND_PX_PER_TICK = 1;
/** Render-side delay before the defeat pass hides live escorts (`renderer.ts` wreck pass, `ageTicks >= 18`). */
const WRECK_PART_HIDE_AGE = 18;

interface Escort {
  readonly id: string;
  readonly key: 'a' | 'g';
  readonly side: -1 | 1;
  readonly nominal: readonly [number, number];
  readonly lamp: 'amber' | 'green';
  readonly maxHpSub: number;
}
const escortMaxHp = (id: string): number => BOSS_C9_HOVERCRAFT_TRIO.parts.find((p) => p.id === id)?.maxHpSub ?? 1;
const ESCORTS: readonly Escort[] = [
  { id: ESCORT_L, key: 'a', side: -1, nominal: [-72, 14], lamp: 'amber', maxHpSub: escortMaxHp(ESCORT_L) },
  { id: ESCORT_R, key: 'g', side: 1, nominal: [72, 14], lamp: 'green', maxHpSub: escortMaxHp(ESCORT_R) },
];
const GUNS = ['boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r'] as const;

/** Escort damage tier from its HP fraction (craft-local; the command craft uses the boss scar tier). */
export function v8C9EscortTier(hpSub: number, maxHpSub: number): 0 | 1 | 2 | 3 {
  const f = hpSub / Math.max(1, maxHpSub);
  return f > 0.7 ? 0 : f > 0.4 ? 1 : f > 0.15 ? 2 : 3;
}

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c9_dmg_1'), sid('v8b_c9_dmg_2'), sid('v8b_c9_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    shutter: { leftSpriteId: 'boss_c9_shutter_left', rightSpriteId: 'boss_c9_shutter_right', pocketHalfWPx: 14, maxVisibleH2x: 52, retractFactor: 0.82 },
    coreLightRgb: [1.0, 0.62, 0.18],
    coreLightRadius2x: 130,
    coreLightIntensity: 0.56,
  },
];
// Shadows are the overlay's (detached, bobbing, part-tracking); the renderer's silhouette shadows are not used.
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];

// ── Overlay (render-only) ───────────────────────────────────────────────────────────────────────────────────────

const POOL: BossOverlaySprite[] = [];
let used = 0;
let target: BossOverlaySprite[] = [];
function emit(id: string, x: number, y: number, layer: BossOverlayLayer, alpha = 1, additive = false): void {
  const existing = POOL[used];
  const a = Math.max(0, Math.min(1, alpha));
  const o: BossOverlaySprite = existing ?? { id: sid(id), x, y, layer, alpha: a, additive, tint: 0xffffff };
  if (existing) {
    o.id = sid(id); o.x = x; o.y = y; o.layer = layer; o.alpha = a; o.additive = additive; o.tint = 0xffffff;
  } else {
    POOL.push(o);
  }
  used++;
  target.push(o);
}

/** Small deterministic integer hash in [0, 1). */
function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const pad = (n: number): string => String(n).padStart(2, '0');

/** Smoke column: `n` puffs cycling through 6 frames of `ticksPer` ticks, rising and blown aft (down-right). */
function puffs(prefix: string, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number): void {
  const life = 6 * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(5, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * 0.16 + (j - 0.5) * 4), Math.round(y - age * 0.25 + age * 0.55), layer, alpha * (k >= 4 ? 0.75 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c9_glow_amber', x, y - 4, layer, (big ? 0.42 : 0.3) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c9_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(color: 'red' | 'white' | 'amber' | 'green', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c9_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c9_lamp_${color}`, x, y, 'top');
  emit(color === 'red' ? 'v8b_c9_glow_red' : 'v8b_c9_glow_lamp', x, y, 'top', 0.38 * glow, true);
}

/**
 * Blown-snow plume behind a craft at (cx, cy): puffs leave the stern skirt and the rear flanks, spraying outward and
 * aft (down-screen, toward the player) as they grow and break up. `sz` scales the craft (command 1, escorts 0.68).
 */
function plume(cx: number, cy: number, sz: number, time: number, seed: number, strength: number): void {
  const N = 10, life = 30;
  for (let i = 0; i < N; i++) {
    const cyc = Math.floor((time + (i * life) / N + seed * 11) / life);
    const age = mod(time + (i * life) / N + seed * 11, life);
    const j = h01(seed * 97 + i * 13 + cyc * 7);
    if (j > strength + 0.15) continue;
    const side = i % 2 === 0 ? -1 : 1;
    // emission point round the rear half of the skirt: stern (j small) to the rear flank (j large)
    const a = (0.15 + j * 0.85) * (Math.PI / 2);
    const ex = side * Math.sin(a) * 44 * sz, ey = (Math.cos(a) * 54 + 6) * sz;
    const out = 0.35 + 0.5 * Math.sin(a);
    const x = cx + ex + side * age * out * sz * 1.2;
    const y = cy + ey + age * (1.25 - 0.4 * Math.sin(a)) * (0.8 + 0.2 * sz);
    const k = Math.min(V8_C9_FRAMES.snow - 1, Math.floor((age / life) * V8_C9_FRAMES.snow));
    emit(`v8b_c9_snow_${k}`, Math.round(x), Math.round(y), 'under', 0.95);
  }
}

/** Fan rotor at (x, y): spinning (fast or idling) or stopped and burning. */
function fan(prefix: 'fan' | 'efan', x: number, y: number, tick: number, mode: 'fast' | 'slow' | 'dead', layer: BossOverlayLayer, seed: number): void {
  if (mode === 'dead') {
    emit(`v8b_c9_${prefix}_dead`, x, y, layer);
    return;
  }
  const f = mode === 'fast' ? tick + seed : (tick >> 2) + seed;
  emit(`v8b_c9_${prefix}_${mod(f, V8_C9_FRAMES.fan)}`, x, y, layer);
}

// Per-escort memory of the last live pose and the moment it went down (render-only; reset on a new fight).
interface EscortMemo { alive: boolean; dx: number; dy: number; deathT: number; wx: number; wy: number }
const MEMO: EscortMemo[] = ESCORTS.map(() => ({ alive: false, dx: 0, dy: 0, deathT: Number.NaN, wx: 0, wy: 0 }));
const POSE: BossPartPose = { dx: 0, dy: 0, hpSub: 0 };

/** Test/QA hook: forget remembered escort poses and deaths. */
export function resetV8C9OverlayMemo(): void {
  for (const m of MEMO) { m.alive = false; m.deathT = Number.NaN; m.dx = 0; m.dy = 0; m.wx = 0; m.wy = 0; }
}

const ease = (u: number): number => 1 - (1 - u) * (1 - u);

/** A downed escort: spin-out, crash into the ice, then a burning wreck the glacier carries away. */
function downedEscort(e: Escort, m: EscortMemo, s: Readonly<BossOverlayState>, t: number): void {
  const u = t - m.deathT;
  if (!(u >= 0)) return;
  const by = s.y ?? 0;
  const T = V8_C9_SPIN_TICKS;
  const p = Math.min(1, u / T);
  const slew = V8_C9_WRECK_SLEW[e.side < 0 ? 0 : 1];
  // momentum: the craft slews outward and decelerates from the formation's glide to the ground's scroll
  const drift = u < T ? (u * u) / (2 * T) * GROUND_PX_PER_TICK : T / 2 + (u - T) * GROUND_PX_PER_TICK;
  const x = Math.round(m.wx - s.x + e.side * 22 * ease(p));
  const y = Math.round(m.wy - by + drift + 6 * ease(p));
  if (y > 420) return;
  if (u < T) {
    const ang = slew * ease(p);
    const r = mod(Math.round(ang / (Math.PI / 8)), V8_C9_FRAMES.spin);
    const id = `v8b_c9_spin_${e.key}_r${pad(r)}`;
    // the shadow closes in under the craft as it loses its air cushion
    const sh = 1 - p;
    emit(id, x + Math.round(2 + 6 * sh), y + Math.round(3 + 8 * sh), 'shadow', 0.75);
    emit(id, x, y, 'top');
    fire(x + 2, y + 2, t, 140 + e.side, true, 'top');
    puffs('v8b_c9_bigsoot', x + 4, y - 6, t, 3, 4, 150 + e.side, 'top', 0.9);
    if (h01(Math.floor(t / 3) + e.side * 5) < 0.6) emit(`v8b_c9_spark_${mod(Math.floor(t / 3), V8_C9_FRAMES.spark)}`, x + Math.round((h01(Math.floor(t / 3)) - 0.5) * 30), y + Math.round((h01(Math.floor(t / 3) + 9) - 0.5) * 30), 'top');
    return;
  }
  // crashed: scorched crater, the wreck, a fire that dies down, a soot column, the impact burst
  const w = u - T;
  emit('v8b_c9_scar_esc', x, y, 'under', 0.9);
  emit(`v8b_c9_ewreck_${e.key}`, x, y, 'under');
  if (w < 240) {
    fire(x - 4, y + 2, t, 160 + e.side, w < 120, 'over');
    fire(x + 8, y - 6, t, 170 + e.side, false, 'over');
  }
  puffs(w < 160 ? 'v8b_c9_bigsoot' : 'v8b_c9_soot', x + 2, y - 10, t, 4, 7, 180 + e.side, 'top', w < 300 ? 0.9 : 0.6);
  if (w < V8_C9_FRAMES.crash * 3) emit(`v8b_c9_crash_${Math.floor(w / 3)}`, x, y, 'top');
}

export function v8C9Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const by = s.y ?? 0;

  // ── Escort bookkeeping: live poses, the moment each one goes down (memory resets with a new fight)
  const pose: (BossPartPose | null)[] = [];
  for (let i = 0; i < ESCORTS.length; i++) {
    const e = ESCORTS[i]!;
    const m = MEMO[i]!;
    if (s.entryTicksLeft > 0 || t < m.deathT - 2) { m.alive = false; m.deathT = Number.NaN; }
    let live: BossPartPose | null = null;
    if (!dead && s.partAlive(e.id)) {
      live = { dx: e.nominal[0], dy: e.nominal[1], hpSub: e.maxHpSub };
      if (s.partPose && s.partPose(e.id, POSE)) { live.dx = POSE.dx; live.dy = POSE.dy; live.hpSub = POSE.hpSub; }
      m.alive = true; m.dx = live.dx; m.dy = live.dy; m.deathT = Number.NaN;
    } else if (m.alive) {
      m.alive = false;
      if (dead) {
        // alive at the core's death: the renderer holds it at its socket until `WRECK_PART_HIDE_AGE`, then it spins out
        m.deathT = t - (age - WRECK_PART_HIDE_AGE);
        m.wx = s.x + e.nominal[0]; m.wy = by + e.nominal[1];
      } else {
        m.deathT = t;
        m.wx = s.x + m.dx; m.wy = by + m.dy;
      }
    }
    pose.push(live);
  }

  // ── Ground: crashed escorts first (they lie on the ice under everything else)
  for (let i = 0; i < ESCORTS.length; i++) {
    const m = MEMO[i]!;
    if (!Number.isNaN(m.deathT) && t - m.deathT >= V8_C9_SPIN_TICKS) downedEscort(ESCORTS[i]!, m, s, t);
  }

  // ── Command craft
  const hulk = dead && age >= 82;
  if (!dead) {
    const bob = Math.round(Math.sin(t / 19));
    emit('v8b_c9_shadow_cmd', V8_C9_CMD_SHADOW[0], V8_C9_CMD_SHADOW[1] + bob, 'under', 0.5);
    plume(0, 0, 1, t, 1, 1);
    emit(`v8b_c9_cushion_cmd_${(tick >> 2) % V8_C9_FRAMES.cushion}`, 0, 0, 'under');
    emit(`v8b_c9_ripple_cmd_${(tick >> 1) % V8_C9_FRAMES.ripple}`, 0, 0, 'over');
  } else if (!hulk) {
    // settling: the cushion dies and the shadow closes in as the hull drops onto the ice
    const p = Math.min(1, age / 70);
    emit('v8b_c9_shadow_cmd', Math.round(V8_C9_CMD_SHADOW[0] - 7 * p), Math.round(V8_C9_CMD_SHADOW[1] - 9 * p), 'under', 0.5);
    if (age < 30) plume(0, 0, 1, t, 1, 1 - age / 30);
  } else {
    emit('v8b_c9_scar_cmd', 0, 4, 'under', 0.9);
    emit('v8b_c9_shadow_cmd', 3, 4, 'under', 0.45);
  }

  // ── Live escorts: shadow, cushion and plume under; skirt ripple, damage, fans, turret and lamps on top of the part
  for (let i = 0; i < ESCORTS.length; i++) {
    const p = pose[i];
    if (!p) continue;
    const x = Math.round(p.dx), y = Math.round(p.dy);
    const bob = Math.round(Math.sin(t / 17 + i * 2.1));
    emit('v8b_c9_shadow_esc', x + V8_C9_ESC_SHADOW[0], y + V8_C9_ESC_SHADOW[1] + bob, 'under', 0.5);
    plume(x, y, 0.68, t, 3 + i, 0.85);
    emit(`v8b_c9_cushion_esc_${((tick >> 2) + i * 2) % V8_C9_FRAMES.cushion}`, x, y, 'under');
  }
  // (the command fans and damage go 'over' the command hull; escort furniture goes 'top', over the escort parts)
  if (!dead || !hulk) {
    for (let k = 0; k < V8_C9_CMD_FANS.length; k++) {
      const [fx, fy] = V8_C9_CMD_FANS[k]!;
      const mode = dead ? 'dead' : tier >= 3 && k === 0 ? 'dead' : tier >= 3 ? 'slow' : 'fast';
      fan('fan', fx, fy, tick, mode, 'over', k * 3);
    }
  }
  for (let k = 0; k < V8_C9_CMD_DAMAGE.length && !hulk; k++) {
    const [x, y, r, sp] = V8_C9_CMD_DAMAGE[k]!;
    if (sp > tier) continue;
    if (sp === 3) fire(x, y, t, k, r >= 7, 'over');
    if (sp >= 2) puffs('v8b_c9_soot', x + 2, y - 4, t, 2, 7, 20 + k, 'top', 0.8);
    else puffs('v8b_c9_smoke', x, y - 2, t, 2, 6, 40 + k, 'over', 0.55);
  }
  if (!dead && tier >= 2) {
    // the port fan pours smoke from tier 2 and burns from tier 3
    const [fx, fy] = V8_C9_CMD_FANS[0]!;
    if (tier >= 3) fire(fx, fy + 2, t, 60, true, 'top');
    puffs(tier >= 3 ? 'v8b_c9_bigsoot' : 'v8b_c9_soot', fx + 3, fy - 4, t, 3, 7, 61, 'top', 0.9);
  }
  if (!dead) {
    for (let g = 0; g < GUNS.length; g++) {
      if (s.partAlive(GUNS[g]!)) continue;
      const x = g === 0 ? -22 : 22;
      fire(x - 1, -29, t, 70 + g, false, 'top');
      puffs('v8b_c9_soot', x + 3, -36, t, 2, 7, 72 + g, 'top', 0.85);
    }
  }

  for (let i = 0; i < ESCORTS.length; i++) {
    const e = ESCORTS[i]!;
    const p = pose[i];
    if (!p) continue;
    const x = Math.round(p.dx), y = Math.round(p.dy);
    const et = v8C9EscortTier(p.hpSub, e.maxHpSub);
    emit(`v8b_c9_ripple_esc_${((tick >> 1) + i) % V8_C9_FRAMES.ripple}`, x, y, 'top');
    if (et > 0) emit(`v8b_c9_edmg_${e.key}_${et}`, x, y, 'top');
    for (let k = 0; k < V8_C9_ESC_FANS.length; k++) {
      const [fx, fy] = V8_C9_ESC_FANS[k]!;
      // the outboard fan is the one that dies first
      const outboard = (k === 0) === (e.side < 0);
      fan('efan', x + fx, y + fy, tick, et >= 3 && outboard ? 'dead' : et >= 3 ? 'slow' : 'fast', 'top', i * 2 + k);
    }
    // forward turret: a slow render-only traverse across the southern arc (it lays the V-sweep fans)
    const d = 8 + Math.round(2.4 * Math.sin(t / 47 + i * 2.3));
    emit(`v8b_c9_eturret_${e.key}_d${pad(d)}`, x + V8_C9_ESC_TURRET[0], y + V8_C9_ESC_TURRET[1], 'top');
    for (let k = 0; k < V8_C9_ESC_DAMAGE.length; k++) {
      const [sx, sy, r, sp] = V8_C9_ESC_DAMAGE[k]!;
      if (sp > et) continue;
      if (sp === 3) fire(x + sx, y + sy, t, 90 + i * 10 + k, r >= 6, 'top');
      else if (sp === 2) puffs('v8b_c9_soot', x + sx + 2, y + sy - 4, t, 2, 7, 100 + i * 10 + k, 'top', 0.8);
      else puffs('v8b_c9_smoke', x + sx, y + sy - 2, t, 2, 6, 110 + i * 10 + k, 'top', 0.55);
    }
    if (et >= 3) {
      const [fx, fy] = V8_C9_ESC_FANS[e.side < 0 ? 0 : 1]!;
      fire(x + fx, y + fy + 1, t, 120 + i, true, 'top');
      puffs('v8b_c9_bigsoot', x + fx + 3, y + fy - 4, t, 3, 7, 125 + i, 'top', 0.9);
    }
    lamp(e.lamp, x, y - 6, (t + i * 23) % 50 < 12);
  }

  // ── Spinning-out escorts (airborne, over everything)
  for (let i = 0; i < ESCORTS.length; i++) {
    const m = MEMO[i]!;
    if (!Number.isNaN(m.deathT) && t - m.deathT < V8_C9_SPIN_TICKS) downedEscort(ESCORTS[i]!, m, s, t);
  }

  // ── Command lamps and the core glowing through its iris while the escorts and guns still guard it
  if (!dead) {
    lamp('red', 0, -42, (t % 60) < 14);
    if (entering) {
      const fast = (t % 10) < 5;
      lamp('white', -10, -55, fast, 1.6);
      lamp('white', 10, -55, !fast, 1.6);
    } else {
      lamp('white', -10, -55, true, 0.6);
      lamp('white', 10, -55, true, 0.6);
    }
    let armour = false;
    for (const e of ESCORTS) if (s.partAlive(e.id)) armour = true;
    for (const g of GUNS) if (s.partAlive(g)) armour = true;
    if (armour) emit('v8b_c9_glow_core', 0, 6, 'top', 0.08 + 0.1 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
  }

  // ── Defeat: fires over the settling hull, then the crash (impact burst as the wreck appears) and a burning hulk
  if (dead) {
    const fade = age < 82 ? 1 : Math.max(0, 1 - (age - 82) / 70);
    const spots: readonly (readonly [number, number])[] = age < 82
      ? [[-24, -30], [20, -10], [-6, 14], [24, 30], [-30, 20], [10, -40], [-20, 40]]
      : [[-10, -6], [18, 14], [-22, 30], [4, -30]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(x, y, t, 200 + i, i % 2 === 0, 'top');
      if (i % 2 === 0) puffs('v8b_c9_bigsoot', x + 4, y - 10, t, 2, 7, 210 + i, 'top', 0.9 * fade);
    }
    if (age >= 82 && age < 82 + V8_C9_FRAMES.crash * 3) emit(`v8b_c9_crash_${Math.floor((age - 82) / 3)}`, 0, 8, 'top');
    if (age < 82) {
      const cyc = Math.floor(t / 4);
      if (h01(cyc + 77) < 0.6) emit(`v8b_c9_spark_${mod(Math.floor(t / 3), V8_C9_FRAMES.spark)}`, Math.round((h01(cyc * 9) - 0.5) * 70), Math.round((h01(cyc * 11) - 0.5) * 90), 'top');
    }
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), hovercraft data with `?v8art=1` ─────────────────────────

export const BOSS_C9_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c9_hovercraft_trio',
  sectorId: 'classic_s9',
  layer: 'ground',
  hullSpriteId: 'boss_c9_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c9_hulk_split',
  get animatedLayers(): readonly BossAnimatedLayerSpec[] {
    return isV8ArtEnabled() ? V8_ANIMATED : LEGACY_ANIMATED;
  },
  get scarLayers(): readonly BossScarLayerSpec[] {
    return isV8ArtEnabled() ? V8_SCARS : LEGACY_SCARS;
  },
  get cores(): readonly BossCoreVisualSpec[] {
    return isV8ArtEnabled() ? V8_CORES : LEGACY_CORES;
  },
  parts: [
    {
      partId: ESCORT_L,
      armorGroup: 0,
      offsetX: -72,
      offsetY: 14,
      liveSpriteId: 'boss_c9_escort_l',
      wreckedSpriteId: 'boss_c9_turret_wreck',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
    {
      partId: ESCORT_R,
      armorGroup: 0,
      offsetX: 72,
      offsetY: 14,
      liveSpriteId: 'boss_c9_escort_r',
      wreckedSpriteId: 'boss_c9_turret_wreck_1',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
    {
      partId: 'boss_c9_hovercraft_trio_gun_l',
      armorGroup: 0,
      offsetX: -22,
      offsetY: -30,
      liveSpriteId: 'boss_c9_gun_l',
      wreckedSpriteId: 'boss_c9_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c9_hovercraft_trio_gun_r',
      armorGroup: 0,
      offsetX: 22,
      offsetY: -30,
      liveSpriteId: 'boss_c9_gun_r',
      wreckedSpriteId: 'boss_c9_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  get shadowParts(): readonly BossShadowPartSpec[] {
    return isV8ArtEnabled() ? V8_SHADOWS : LEGACY_SHADOWS;
  },
  trackRuts: [],
  arcSocketOffsets: [
    [-72, 14],
    [72, 14],
    [-22, -30],
    [22, -30],
  ],
  chainBlastPoints: makeChainBlastPoints(40, 52),
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C9Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
