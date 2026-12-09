// v0.8 wave 4 task k3 — Core Sector 3 boss `boss_s3_rail_fortress` at the new art standard: the infernal foundry
// war-engine (assets/sprites/core-s3-boss, tools/spritegen/buildCoreS3Boss.ts, tools/spritegen/units/bossS3/*).
//
// A massive armoured smelter-locomotive in near-black iron and rust, nose to the south facing the player: ram plough
// with a glowing firebox grille and furnace-eye lamps, a rust-banded boiler, the great furnace amidships (the core:
// a round hatch whose two leaves slide apart), twin-cannon turrets forward and rocket pods aft on overhanging
// barbettes, the smelter at the north end with two open molten crucibles and two tall stacks, steam cylinders at the
// front corners, outboard drive wheels and slag chutes pouring over both flanks (asymmetric).
//
// The sim parts never move: the core sits at (0,0) and the turrets at (±28, ±20) exactly as src/content/bosses.ts
// puts them. Everything else is render-only. The boss keeps station while the ground scrolls under it, so the engine
// is drawn as driving along the rails: wheels roll, rods and pistons stroke, its slag trail and smoke drift astern.
//
// `installCoreS3V8Art(spec)` turns the art fields of the legacy S3 spec into getters that return the legacy data with
// the flag off (byte-identical) and this rig's data with `?v8art=1`. New fields are non-enumerable.

import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from '../bossVisualsClassic/shared';

/** v0.8 pack sprite ids (assets/sprites/core-s3-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;
const P = 'v8b_cs3_';

// ── Rig geometry (mirrors tools/spritegen/units/bossS3/*.ts; the art-bible test pins them) ─────────────────────────

export const V8_CS3_BOSS_ID = 'boss_s3_rail_fortress';
/** Hull ground shadow offset (screen px): crisp 45° lower-right cast shadow (`HULL_SHADOW`). */
export const V8_CS3_HULL_SHADOW = [15, 15] as const;
/** The tall works (stacks, crucibles, smelter) throw a longer 45° shadow (`TALL_SHADOW`). */
export const V8_CS3_TALL_SHADOW = [26, 26] as const;
/** Outboard drive-wheel plane x (`WHEEL_X`), frames per revolution and ticks per frame at the 1 px/tick ground speed. */
export const V8_CS3_WHEEL_X = 64;
export const V8_CS3_DRIVE_FRAMES = 8;
export const V8_CS3_TICKS_PER_DRIVE_FRAME = (2 * Math.PI * 11.5) / V8_CS3_DRIVE_FRAMES;
/** Sim sockets (`SOCKETS`) — identical to the sim part offsets. */
export const V8_CS3_TURRETS: readonly (readonly [string, number, number])[] = [
  ['boss_s3_rail_fortress_turret_fl', -28, 20],
  ['boss_s3_rail_fortress_turret_fr', 28, 20],
  ['boss_s3_rail_fortress_turret_rl', -28, -20],
  ['boss_s3_rail_fortress_turret_rr', 28, -20],
];
/** Stack mouths [x, y, r] (`STACKS`), crucibles [x, y, r] (`CRUCIBLES`), chute mouths [x, y, side] (`CHUTES`). */
export const V8_CS3_STACKS: readonly (readonly [number, number, number])[] = [[-8, -70, 7.5], [14, -64, 5.5]];
export const V8_CS3_CRUCIBLES: readonly (readonly [number, number, number])[] = [[-44, -50, 11], [42, -54, 9]];
export const V8_CS3_CHUTES: readonly (readonly [number, number, number])[] = [[-77, 25, -1], [80, -35, 1]];
const LAMPS: readonly (readonly [number, number])[] = [[-28, 71], [28, 71]];
const VENTS: readonly (readonly [number, number])[] = [[-22, -6], [22, -6], [-22, 8], [22, 8]];
const CYLINDERS: readonly (readonly [number, number])[] = [[-60, 50], [60, 50]];
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS3/damage.ts. */
export const V8_CS3_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-40, 40, 6, 1], [30, -64, 6, 1], [10, 58, 6, 1],
  [-22, -62, 7, 2], [40, 8, 7, 2], [-38, -4, 7, 2], [22, 78, 6, 2],
  [-6, 44, 9, 3], [2, -42, 7, 3], [-44, 58, 7, 3], [44, 46, 7, 3], [-48, -38, 7, 3],
];
/** Crucibles crack and spill at these tiers (`CRUCIBLE_CRACK_TIER`). */
const CRUCIBLE_CRACK_TIER = [2, 3] as const;

// ── Spec data (flag on) ────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = []; // the wheels are overlay sprites (they roll with the ground)
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid(`${P}dmg_1`), sid(`${P}dmg_2`), sid(`${P}dmg_3`)], offsetX: 0, offsetY: 0 },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = []; // ground shadows are overlay sprites (hull, tall works, wheels)
const V8_BLASTS = makeChainBlastPoints(72, 150);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    // the furnace hatch leaves (aliased from the legacy shutter ids) slide fully into the hearth rim
    ...(c.shutter ? { shutter: { ...c.shutter, pocketHalfWPx: 18, maxVisibleH2x: 72, retractFactor: 0.94 } } : {}),
    coreLightRgb: [1.0, 0.5, 0.12] as const,
    coreLightRadius2x: 124,
    coreLightIntensity: 0.4,
  }));
}

// ── Overlay (render-only; pure function of the frame's boss state) ─────────────────────────────────────────────────

const POOL: BossOverlaySprite[] = [];
let used = 0;
let target: BossOverlaySprite[] = [];
function emit(id: string, x: number, y: number, layer: BossOverlayLayer, alpha = 1, additive = false, tint = 0xffffff): void {
  const existing = POOL[used];
  const o: BossOverlaySprite = existing ?? { id: sid(P + id), x, y, layer, alpha, additive, tint };
  if (existing) {
    o.id = sid(P + id); o.x = x; o.y = y; o.layer = layer; o.alpha = alpha; o.additive = additive; o.tint = tint;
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

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks; `vy` px/tick (negative = up), `vx` drift. */
function puffs(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, vy: number, vx: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * vx + (j - 0.5) * 4), Math.round(y + age * vy), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'over', alpha = 1): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('glow_amber', x, y - 4, layer, ((big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed)) * alpha, true);
  emit(`${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer, alpha);
}

/** Embers rising from (x, y): `n` specks drifting up-screen and east, cooling through 3 frames. */
function embers(x: number, y: number, time: number, n: number, seed: number, spread: number, alpha = 1): void {
  const life = 36;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 5, life);
    const cyc = Math.floor((time + (i * life) / n + seed * 5) / life);
    const j = h01(seed * 17 + i * 3 + cyc * 29), q = h01(seed * 13 + i * 7 + cyc * 31);
    emit(`ember_${Math.min(2, Math.floor(age / 12))}`, Math.round(x + (j - 0.5) * spread + age * (0.15 + q * 0.2)), Math.round(y - age * (0.6 + q * 0.5)), 'top', alpha);
  }
}

/** Furnace hatch is open (all four turrets down; the sim then breaks the core armour). */
function furnaceOpen(s: Readonly<BossOverlayState>): boolean {
  for (const [id] of V8_CS3_TURRETS) if (s.partAlive(id)) return false;
  return true;
}

export function v8CoreS3Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const hulk = dead && age >= 82;
  const fade = !dead || age < 125 ? 1 : Math.max(0, 1 - (age - 125) / 30);
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 20);
  const flicker = h01(Math.floor(t / 4) * 11);
  const entering = !dead && s.entryTicksLeft > 0;

  // ── Ground: long hard shadows (hull, tall works, wheels), the slag trail cooling astern, the wheels themselves
  if (!hulk) {
    const f = dead ? 0 : mod(Math.floor(t / V8_CS3_TICKS_PER_DRIVE_FRAME), V8_CS3_DRIVE_FRAMES);
    emit('tall_sil', V8_CS3_TALL_SHADOW[0], V8_CS3_TALL_SHADOW[1], 'shadow', 0.7);
    emit('hull', V8_CS3_HULL_SHADOW[0], V8_CS3_HULL_SHADOW[1], 'shadow', 0.95);
    for (const side of [-1, 1] as const) emit(`drive_${side < 0 ? 'l' : 'r'}_${f}`, side * V8_CS3_WHEEL_X + V8_CS3_HULL_SHADOW[0] - 4, V8_CS3_HULL_SHADOW[1] - 4, 'shadow', 0.8);
    for (const side of [-1, 1] as const) emit(`drive_${side < 0 ? 'l' : 'r'}_${f}`, side * V8_CS3_WHEEL_X, 0, 'under');
  } else {
    emit('wreck', V8_CS3_HULL_SHADOW[0] - 4, V8_CS3_HULL_SHADOW[1] - 6, 'shadow', 0.9 * fade);
    emit('slagpool', 6, 30, 'under', fade);
    emit('glow_furnace', 6, 30, 'under', 0.25 * fade * (0.8 + 0.2 * pulse), true);
  }
  if (!dead) {
    // slag droplets fall off both chutes and lie on the track, scrolling astern (the ground moves 1 px/tick) and cooling
    for (const [ci, [cx, cy, side]] of V8_CS3_CHUTES.entries()) {
      const every = 10, life = 48;
      for (let i = 0; i < life / every; i++) {
        const born = Math.floor((t - i * every) / every) * every;
        const a = t - born;
        if (a < 0 || a >= life) continue;
        const j = h01(born * 7 + ci * 101);
        emit(`drop_${Math.min(3, Math.floor(a / 12))}`, Math.round(cx + side * (2 + j * 5)), Math.round(cy + 18 + a), 'under', a > 36 ? 0.7 : 1);
      }
    }
  }

  // ── Molten slag pouring off the chutes (a hotter, heavier pour once the crucibles crack)
  if (!hulk) {
    for (const [ci, [cx, cy, side]] of V8_CS3_CHUTES.entries()) {
      const k = (Math.floor(t / 4) + ci * 2) & 3;
      emit(`pour_${k}`, cx + side * 2, cy + 2, 'over', dead ? 0.6 : 1);
      emit('glow_vent', cx + side * 2, cy + 18, 'over', (0.35 + 0.2 * flicker) * (dead ? 0.5 : 1), true);
    }
  }

  // ── Progressive damage: tier-1 hits smoulder, tier-2 holes pour soot, the big tier-3 hits burn
  for (let i = 0; i < V8_CS3_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_CS3_DAMAGE_SPOTS[i]!;
    if (k > tier || hulk) continue;
    if (k === 3 && (r >= 8 || i % 3 === 0)) fire(x, y, t, i, r >= 8);
    if (k >= 2) puffs('soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, -0.18, 0.14);
    else puffs('smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, -0.2, 0.1);
  }
  // cracked crucibles burn and throw embers; destroyed turrets burn in their barbettes
  if (!hulk) {
    for (const [ci, [cx, cy]] of V8_CS3_CRUCIBLES.entries()) {
      if (tier < CRUCIBLE_CRACK_TIER[ci]!) continue;
      fire(cx + 6, cy + 4, t, 50 + ci, ci === 0, 'top');
      puffs('bigsoot', 6, cx + 6, cy - 8, t, 3, 8, 54 + ci, 'top', 0.85, -0.3, 0.18);
    }
  }
  if (!dead) {
    for (let i = 0; i < V8_CS3_TURRETS.length; i++) {
      const [id, x, y] = V8_CS3_TURRETS[i]!;
      if (s.partAlive(id)) {
        // b8 hook: a live turret whose blast shutter is shut hides under its armoured hood
        if (s.partShutterOpen && !s.partShutterOpen(id)) emit('hood', x, y, 'top');
        continue;
      }
      fire(x - 1, y + 1, t, 60 + i, i < 2, 'top');
      puffs('bigsoot', 6, x + 3, y - 6, t, 2, 8, 70 + i, 'top', 0.85, -0.26, 0.16);
    }
  }

  // ── Furnace light: vents and crucibles pulse, the firebox grille and furnace-eye lamps glare at the player
  if (!hulk) {
    const heat = dead ? 0.6 : 1;
    for (let i = 0; i < VENTS.length; i++) {
      const [x, y] = VENTS[i]!;
      emit('glow_vent', x, y, 'top', (0.22 + 0.22 * pulse + 0.08 * h01(Math.floor(t / 3) + i)) * heat, true);
    }
    for (const [cx, cy] of V8_CS3_CRUCIBLES) emit('glow_amber', cx, cy, 'top', (0.28 + 0.14 * pulse) * heat, true);
    emit('glow_vent', 0, 74, 'top', (0.4 + 0.2 * pulse) * heat, true);
    for (const [x, y] of LAMPS) emit('glow_eye', x, y - 2, 'top', (entering ? 0.75 : 0.45 + 0.1 * flicker) * heat, true);
    // the hatch seam glows brighter as the furnace heats up phase by phase (the core sprite carries the hatch)
    if (!dead && !furnaceOpen(s)) emit('glow_vent', 0, 0, 'top', 0.12 + 0.08 * s.phaseIndex + 0.08 * pulse, true);
    if (!dead) {
      embers(V8_CS3_CRUCIBLES[0]![0], V8_CS3_CRUCIBLES[0]![1] - 4, t, 3, 1, 14);
      embers(V8_CS3_CRUCIBLES[1]![0], V8_CS3_CRUCIBLES[1]![1] - 4, t, 2, 2, 10);
      if (furnaceOpen(s)) embers(0, -6, t, 5, 3, 22);
    }
  }

  // ── Stacks: dark smoke trailing astern (the engine drives north as the ground scrolls), black and heavy with damage;
  //    the cylinders blow steam on every stroke in phase 2+
  if (!dead) {
    const heavy = tier >= 2;
    for (let i = 0; i < V8_CS3_STACKS.length; i++) {
      const [x, y] = V8_CS3_STACKS[i]!;
      puffs(heavy ? 'bigsoot' : 'bigsmoke', 6, x, y - 2, t, heavy ? 5 : 4, heavy ? 8 : 9, 1 + i, 'top', heavy ? 0.92 : 0.85, -0.12, 0.22);
      embers(x, y - 4, t, heavy ? 3 : 2, 9 + i, 6, 0.9);
    }
    if (s.phaseIndex >= 1) {
      const stroke = mod(Math.floor(t / V8_CS3_TICKS_PER_DRIVE_FRAME), 4) === 0;
      for (const [i, [x, y]] of CYLINDERS.entries()) if (stroke || (Math.floor(t / 40) + i) % 3 === 0) puffs('steam', 6, x + (x < 0 ? -6 : 6), y + 8, t, 2, 4, 9 + i, 'over', 0.7, 0.35, x < 0 ? -0.25 : 0.25);
    }
    // rail sparks under the wheels while the engine slides across to another track
    const vx = s.bossVx ? s.bossVx() : 0;
    if (Math.abs(vx) > 0.2) {
      const cyc = Math.floor(t / 3);
      for (const side of [-1, 1] as const) if (h01(cyc * 3 + side + 7) < 0.8) emit(`spark_${mod(cyc + side, 3)}`, side * V8_CS3_WHEEL_X + (vx > 0 ? -4 : 4), -36 + Math.round(h01(cyc + side * 5) * 60), 'top');
    }
  }

  // ── Defeat: fires across the engine, secondary blasts, black columns; the burst wreck keeps burning as it fades
  if (dead && fade > 0) {
    const spots: readonly (readonly [number, number])[] = !hulk
      ? [[-30, -50], [24, -20], [-4, 40], [-36, 30], [34, 50], [-40, -10], [10, -62], [40, -52]]
      : [[2, 44], [-24, -54], [28, -58], [-30, 24], [36, 30]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(x, y, t, 90 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) puffs('bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, -0.3, 0.18);
    }
    if (hulk) puffs('steam', 6, 4, 38, t, 3, 5, 120, 'top', 0.75 * fade, -0.45, 0.1); // the burst boiler vents
    embers(0, 30, t, 6, 130, 60, fade);
    if (!hulk) {
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.7) emit(`spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 130), Math.round((h01(cyc * 11) - 0.5) * 170), 'top', fade);
    }
  }
  target = [];
}

// ── Install: legacy data with the flag off (byte-identical), foundry war-engine data with `?v8art=1` ────────────────

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Turn `spec`'s art fields into flag-gated getters (idempotent). The legacy values are captured unchanged. */
export function installCoreS3V8Art(spec: BossVisualSpec): void {
  const s = spec as Mutable<BossVisualSpec> & { __k3?: true };
  if (s.__k3) return;
  const legacy = {
    animatedLayers: spec.animatedLayers,
    scarLayers: spec.scarLayers,
    cores: spec.cores,
    shadowParts: spec.shadowParts,
    chainBlastPoints: spec.chainBlastPoints,
  };
  const v8 = {
    animatedLayers: V8_ANIMATED,
    scarLayers: V8_SCARS,
    cores: v8Cores(spec.cores),
    shadowParts: V8_SHADOWS,
    chainBlastPoints: V8_BLASTS,
  };
  for (const key of Object.keys(legacy) as (keyof typeof legacy)[]) {
    Object.defineProperty(s, key, { enumerable: true, configurable: true, get: () => (isV8ArtEnabled() ? v8[key] : legacy[key]) });
  }
  const hidden = (key: string, get: () => unknown) => Object.defineProperty(s, key, { enumerable: false, configurable: true, get });
  hidden('overlay', () => (isV8ArtEnabled() ? v8CoreS3Overlay : undefined));
  hidden('hulkWhole', () => (isV8ArtEnabled() ? true : undefined));
  hidden('overlayDrawsShutteredParts', () => (isV8ArtEnabled() ? true : undefined));
  hidden('__k3', () => true);
}
