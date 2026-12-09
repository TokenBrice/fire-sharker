import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartVisualSpec,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from './shared';

// Stage 7 — Polished-Silver & Yellow Twin-Prop Heavy Bomber Squadron (`boss_c7_bomber_trio`, `boss_s7.png`).
// Lead command bomber 168×144 logical (336×288 2×) + two full 74×68 logical (148×136 2×) wing bombers
// weaving in V-formation at (±76, −22). Wingmen carry part-bound airplane shadows & prop discs and are
// hidden cleanly when shot down (zero floating mid-air craters).
//
// v0.8 b7 (`?v8art=1`, assets/sprites/c7-boss, tools/spritegen/buildC7Boss.ts): three maroon four-engine heavy
// bombers in one family, told apart by their identification colour (lead white, port wingman orange, starboard
// wingman yellow) on the tailplane, cowl rings, nose band and wing tips. Sim parts are unchanged: the lead carries the
// dorsal bomb-bay core and the two wing-root glove ball-turrets; each wingman is one sim part. The render-only
// overlay draws the lead (bank frames by the formation's lateral speed, damage tier by the core), every ground
// shadow, spinning props, dorsal and tail gunners traversing, navigation lamps, burning engines and smoke trails by
// each ship's own damage tier, and the break-ups: a shot-down wingman snaps a wing and spirals down onto the city;
// the lead breaks in three at the end. Wingmen are drawn as sim parts (hit flash), their frame chosen by the overlay.

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // Lead bomber twin propeller blur discs right on the spinners.
  {
    frames: ['boss_c7_thruster_0', 'boss_c7_thruster_1'],
    offsetX: -48,
    offsetY: 48,
    mirrorX: false,
    tickShift: 1,
    placement: 'over_hull',
  },
  {
    frames: ['boss_c7_thruster_1', 'boss_c7_thruster_0'],
    offsetX: 48,
    offsetY: 48,
    mirrorX: true,
    tickShift: 1,
    placement: 'over_hull',
  },
  // Wing bomber prop discs: bound to the weaving wingman's live position, hidden when it is shot down.
  {
    frames: ['boss_c7_thruster_2', 'boss_c7_thruster_3'],
    offsetX: -21,
    offsetY: 21,
    mirrorX: false,
    tickShift: 1,
    placement: 'over_hull',
    partId: 'boss_c7_bomber_trio_wing_l',
  },
  {
    frames: ['boss_c7_thruster_3', 'boss_c7_thruster_2'],
    offsetX: 21,
    offsetY: 21,
    mirrorX: true,
    tickShift: 1,
    placement: 'over_hull',
    partId: 'boss_c7_bomber_trio_wing_l',
  },
  {
    frames: ['boss_c7_thruster_3', 'boss_c7_thruster_2'],
    offsetX: -21,
    offsetY: 21,
    mirrorX: false,
    tickShift: 1,
    placement: 'over_hull',
    partId: 'boss_c7_bomber_trio_wing_r',
  },
  {
    frames: ['boss_c7_thruster_2', 'boss_c7_thruster_3'],
    offsetX: 21,
    offsetY: 21,
    mirrorX: true,
    tickShift: 1,
    placement: 'over_hull',
    partId: 'boss_c7_bomber_trio_wing_r',
  },
];

// Hull-masked mirrored half-hull strips (88×140 2×) over wing root, glove, nacelle & fuselage.
const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3'],
    offsetX: -24,
    offsetY: 4,
    mirrorX: true,
  },
  {
    tierSprites: ['boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3'],
    offsetX: 24,
    offsetY: 4,
    mirrorX: false,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c7_bomber_trio_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 6,
    lockedSpriteId: 'boss_c7_core_locked',
    baySpriteId: 'boss_c7_core_bay',
    exposedSpriteId: 'boss_c7_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c7_shutter_left',
      rightSpriteId: 'boss_c7_shutter_right',
      pocketHalfWPx: 11,
      maxVisibleH2x: 40,
      retractFactor: 0.78,
    },
    coreLightRgb: [1.0, 0.82, 0.28],
    coreLightRadius2x: 120,
    coreLightIntensity: 0.44,
    emitsTelegraph: true,
  },
];

const LEGACY_PARTS: readonly BossPartVisualSpec[] = [
  {
    partId: 'boss_c7_bomber_trio_wing_l',
    armorGroup: 0,
    offsetX: -76,
    offsetY: -22,
    liveSpriteId: 'boss_c7_wing_l',
    wreckedSpriteId: 'boss_c7_turret_wreck',
    aimsAtPlayer: false,
    hideWhenWrecked: true,
  },
  {
    partId: 'boss_c7_bomber_trio_wing_r',
    armorGroup: 0,
    offsetX: 76,
    offsetY: -22,
    liveSpriteId: 'boss_c7_wing_r',
    wreckedSpriteId: 'boss_c7_turret_wreck_1',
    aimsAtPlayer: false,
    hideWhenWrecked: true,
  },
  {
    partId: 'boss_c7_bomber_trio_turret_l',
    armorGroup: 0,
    offsetX: -24,
    offsetY: 34,
    liveSpriteId: 'boss_c7_turret_l',
    wreckedSpriteId: 'boss_c7_turret_wreck_1',
    aimsAtPlayer: true,
  },
  {
    partId: 'boss_c7_bomber_trio_turret_r',
    armorGroup: 0,
    offsetX: 24,
    offsetY: 34,
    liveSpriteId: 'boss_c7_turret_r',
    wreckedSpriteId: 'boss_c7_turret_wreck',
    aimsAtPlayer: true,
  },
];

// Razor-sharp airplane shadows: lead hull + one per wing bomber tracking its live weave.
const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c7_hull', offsetX: 0, offsetY: 0, alphaScale: 0.84 },
  { spriteId: 'boss_c7_wing_l', offsetX: -76, offsetY: -22, alphaScale: 0.84, partId: 'boss_c7_bomber_trio_wing_l' },
  { spriteId: 'boss_c7_wing_r', offsetX: 76, offsetY: -22, alphaScale: 0.84, partId: 'boss_c7_bomber_trio_wing_r' },
];

const LEGACY_BLASTS = makeChainBlastPoints(80, 40);

/** v0.8 pack sprite ids (assets/sprites/c7-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 bomber-trio rig (geometry constants mirror tools/spritegen/units/bossC7/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

type Ship = 'lead' | 'wl' | 'wr';
const WING_L = 'boss_c7_bomber_trio_wing_l';
const WING_R = 'boss_c7_bomber_trio_wing_r';
const TURRET_L = 'boss_c7_bomber_trio_turret_l';
const TURRET_R = 'boss_c7_bomber_trio_turret_r';

/** Wingmen are this fraction of the lead (`WING_SCALE`). */
export const V8_C7_WING_SCALE = 0.54;
/** Ground shadow of the formation, 45° lower-right (`AIR_SHADOW`). */
export const V8_C7_AIR_SHADOW = [24, 26] as const;
/** Bank roll per ship (deg) and the roll axis height (`BANK_ROLL`, `ROLL_Z`). */
export const V8_C7_BANK_ROLL_DEG: Readonly<Record<Ship, number>> = { lead: 12, wl: 16, wr: 16 };
export const V8_C7_ROLL_Z = 11;
/** Engines (right side, lead units): [x, cowl front y] (`ENGINES`). Lead carries 4; wingmen carry index 0 (twin). */
export const V8_C7_ENGINES: readonly (readonly [number, number])[] = [[32, 37], [41.5, 31.5]];
/** Engines that burn out at tier 2 and tier 3 per ship, lead units (`DEAD_ENGINES`). */
export const V8_C7_DEAD_ENGINES: Readonly<Record<Ship, readonly [readonly [number, number], readonly [number, number]]>> = {
  lead: [[-41.5, 23.5], [32, 29]],
  wl: [[-32, 29], [32, 29]],
  wr: [[32, 29], [-32, 29]],
};
/** Render-only gunners (lead units): dorsal turret per ship and the tail gun (`DORSAL_TURRET`, `TAIL_TURRET`). */
export const V8_C7_DORSAL: Readonly<Record<Ship, readonly [number, number]>> = { lead: [0, -22], wl: [0, -2], wr: [0, -2] };
export const V8_C7_TAIL = [0, -49] as const;
/** Right wing-tip lamp (lead units, `TIP`). */
export const V8_C7_TIP = [45.5, 20] as const;
/** Break-up frames (`FALL_ANGLES`, `FALL_SCALES`). */
export const V8_C7_FALL_ANGLES = 8;
export const V8_C7_FALL_SCALES = 3;
export const V8_C7_TAIL_DIRS = 5;
/** Wingman break-up length in ticks (impact on the city at the end). */
export const V8_C7_FALL_TICKS = 108;
/** Lateral speed (px/tick) that banks a ship, and the speed below which it levels out again. */
const BANK_IN = 0.2;
const BANK_OUT = 0.11;
/** Split-hulk fade (renderer: 125..155) and the defeat sequence age when wingmen still flying go down. */
const HULK_AGE = 82;
const FADE_START = 125;
const FADE_END = 155;
const WING_DIE_AGE = 18;
/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
const ENTRY_TICKS = 120;

const BANK_SUFFIX = ['bm1', 'b0', 'bp1'] as const;
const shipScale = (s: Ship): number => (s === 'lead' ? 1 : V8_C7_WING_SCALE);
const frameId = (s: Ship, tier: number, bank: -1 | 0 | 1): string => `v8b_c7_${s}_t${tier}_${BANK_SUFFIX[bank + 1]}`;
const tierOfHp = (f: number): number => (f > 0.75 ? 0 : f > 0.5 ? 1 : f > 0.25 ? 2 : 3);

/** Screen offset of a lead-unit point on a ship banked by `bank` (roll about the spine, weak perspective). */
function proj(s: Ship, bank: -1 | 0 | 1, x: number, y: number, z: number): [number, number] {
  const k = shipScale(s);
  const r = (bank * V8_C7_BANK_ROLL_DEG[s] * Math.PI) / 180;
  const xx = x * k, zz = z * k, oz = V8_C7_ROLL_Z * k;
  const xr = xx * Math.cos(r) - (zz - oz) * Math.sin(r);
  const zr = oz + xx * Math.sin(r) + (zz - oz) * Math.cos(r);
  const p = 1 + zr * 0.006;
  return [xr * p, y * k * p];
}

// ── Per-ship render state (frame chosen by the overlay, read by the wingman part getters) ────────────────────────

interface ShipMemo {
  bank: -1 | 0 | 1;
  tier: number;
  /** Last live offset from the boss origin and the tick it was seen. */
  dx: number;
  dy: number;
  seenTick: number;
  vRel: number;
  alive: boolean;
  /** Overlay time when it was shot down (or -1). */
  deathTime: number;
  deathX: number;
  deathY: number;
}
const freshMemo = (dx: number, dy: number): ShipMemo => ({ bank: 0, tier: 0, dx, dy, seenTick: -1, vRel: 0, alive: true, deathTime: -1, deathX: dx, deathY: dy });
const MEMO: Record<'wl' | 'wr', ShipMemo> = { wl: freshMemo(-76, -22), wr: freshMemo(76, -22) };
let leadBank: -1 | 0 | 1 = 0;
let lastTime = -1;
function resetMemos(): void {
  MEMO.wl = freshMemo(-76, -22);
  MEMO.wr = freshMemo(76, -22);
  leadBank = 0;
}

function nextBank(cur: -1 | 0 | 1, v: number): -1 | 0 | 1 {
  if (cur !== 0 && Math.sign(v) === cur && Math.abs(v) > BANK_OUT) return cur;
  return Math.abs(v) > BANK_IN ? (v > 0 ? 1 : -1) : 0;
}

// ── Overlay output ──────────────────────────────────────────────────────────────────────────────────────────────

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

/** Smoke trail streaming aft (up-screen) from (x, y): `n` puffs over `life` ticks, growing through 6 frames. */
function trail(prefix: string, x: number, y: number, time: number, n: number, life: number, seed: number, layer: BossOverlayLayer, alpha: number, speed: number): void {
  for (let i = 0; i < n; i++) {
    const t = time + (i * life) / n + seed * 5;
    const age = mod(t, life);
    const cyc = Math.floor(t / life);
    const k = Math.min(5, Math.floor((age / life) * 6));
    const j = h01(seed * 31 + i * 7 + cyc * 13);
    const fade = age > life * 0.7 ? 1 - (age - life * 0.7) / (life * 0.3) : 1;
    emit(`${prefix}_${k}`, Math.round(x + (j - 0.5) * 3 + age * 0.06), Math.round(y - age * speed), layer, alpha * fade);
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c7_glow_amber', x, y - 3, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c7_${big ? 'bigfire' : 'fire'}_${k}`, x, y + (big ? 4 : 3), layer);
}

function lamp(kind: 'red' | 'white' | 'green', x: number, y: number, on: boolean, layer: BossOverlayLayer, glow = 1): void {
  if (!on) {
    emit('v8b_c7_lamp_off', x, y, layer);
    return;
  }
  emit(`v8b_c7_lamp_${kind}_on`, x, y, layer);
  emit(kind === 'red' ? 'v8b_c7_glow_red' : 'v8b_c7_glow_lamp', x, y, layer, 0.45 * glow, true);
}

/** Direction frame (0 west .. 4 south .. 8 east) sweeping back and forth. */
function sweep9(t: number, period: number, phase: number, lo = 0, hi = 8): number {
  const a = 0.5 - 0.5 * Math.cos((t / period) * Math.PI * 2 + phase);
  return lo + Math.round(a * (hi - lo));
}

/** One flying ship's machinery: props, gunners, lamps, engine fires and smoke by tier. */
function shipLife(s: Ship, ox: number, oy: number, bank: -1 | 0 | 1, tier: number, t: number, tick: number, layer: BossOverlayLayer, entering: boolean, seed: number): void {
  const small = s !== 'lead';
  const [e2, e3] = V8_C7_DEAD_ENGINES[s];
  const dead2 = tier >= 2, dead3 = tier >= 3;
  // props: a disc spinning on every running engine, a feathered prop on the dead ones (lead 4, wingmen twin)
  const engCount = small ? 1 : V8_C7_ENGINES.length;
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < engCount; i++) {
      const [ex, ey] = V8_C7_ENGINES[i]!;
      const x = side * ex;
      const stopped = (dead2 && e2[0] === x) || (dead3 && e3[0] === x);
      const [px, py] = proj(s, bank, x, ey + 2.2, 4.2);
      const id = stopped ? (small ? 'v8b_c7_prop_s_stop' : 'v8b_c7_prop_stop') : `v8b_c7_prop${small ? '_s' : ''}_${(tick + i * 2 + (side > 0 ? 1 : 0) + seed) & 3}`;
      emit(id, ox + px, oy + py, layer, stopped ? 1 : 0.85);
    }
  }
  // gunners: the dorsal turret sweeps the sky ahead, the tail gun covers the aft arc
  const [dx, dy] = V8_C7_DORSAL[s];
  const [gx, gy] = proj(s, bank, dx, dy, 12.6);
  const dDir = s === 'lead' ? sweep9(t, 260, seed, 1, 7) : sweep9(t, 150, seed);
  emit(`v8b_c7_dorsal${small ? '_s' : ''}_d0${dDir}`, ox + gx, oy + gy, layer);
  const tailY = small ? -43 : V8_C7_TAIL[1];
  const [tx, ty] = proj(s, bank, V8_C7_TAIL[0], tailY, 3.4);
  emit(`v8b_c7_tail${small ? '_s' : ''}_d0${sweep9(t, 210, seed + 1.3, 0, V8_C7_TAIL_DIRS - 1)}`, ox + tx, oy + ty, layer);
  // navigation lamps: red port / green starboard tips; lead gets a crisp red dorsal beacon (no blurry white tail blob)
  const [rx, ry] = proj(s, bank, V8_C7_TIP[0], V8_C7_TIP[1], 4);
  const [lx, ly] = proj(s, bank, -V8_C7_TIP[0], V8_C7_TIP[1], 4);
  const blink = entering ? (t % 10) < 5 : (t + seed * 11) % 64 < 40;
  lamp('red', ox + rx, oy + ry, blink, layer, entering ? 1.1 : 0.45);
  lamp('green', ox + lx, oy + ly, entering ? !blink : blink, layer, entering ? 1.1 : 0.4);
  if (s === 'lead') {
    const [bx2, by2] = proj(s, bank, 0, -34, 12);
    lamp('red', ox + bx2, oy + by2, (t % 48) < 8, layer, 0.75);
  }
  // damage: tier 1 wisps from the engine that is failing, tier 2 it burns and trails soot, tier 3 a second one too
  if (tier >= 1) {
    const [ax, ay] = proj(s, bank, e2[0], e2[1], 8);
    if (tier === 1) trail('v8b_c7_smoke', ox + ax, oy + ay, t, 3, 30, seed + 3, layer, 0.6, 1.1);
    else {
      trail('v8b_c7_bigsoot', ox + ax, oy + ay - 2, t, 5, 44, seed + 5, layer, 0.85, 1.4);
      fire(ox + ax, oy + ay, t, seed + 7, dead3, layer);
    }
  }
  if (tier >= 3) {
    const [ax, ay] = proj(s, bank, e3[0], e3[1], 8);
    trail('v8b_c7_soot', ox + ax, oy + ay - 2, t, 4, 36, seed + 9, layer, 0.8, 1.3);
    fire(ox + ax, oy + ay, t, seed + 11, false, layer);
  }
}

/**
 * A shot-down ship's break-up, `a` ticks after the hit: a burst, the outer wing snapping away, the body spiralling
 * down and shrinking toward its converging shadow, a soot trail, then the impact on the city.
 */
function fallSequence(s: Ship, x0: number, y0: number, a: number, side: -1 | 1, seed: number, alphaK: number): void {
  const L = V8_C7_FALL_TICKS;
  if (a < 0 || a > L + 26) return;
  const k = shipScale(s);
  const pos = (u: number): [number, number] => [x0 - side * u * 0.14, y0 + u * 0.5 + u * u * 0.006];
  if (a <= L) {
    const u = a / L;
    const si = Math.min(V8_C7_FALL_SCALES - 1, Math.floor(u * V8_C7_FALL_SCALES));
    const ang = mod(Math.floor((a * side) / 6), V8_C7_FALL_ANGLES);
    const [x, y] = pos(a);
    const sh = 1 - u;
    emit(`v8b_c7_${s}_fall_s${si}_a${ang}`, x + V8_C7_AIR_SHADOW[0] * sh, y + V8_C7_AIR_SHADOW[1] * sh, 'shadow', alphaK * (0.6 + 0.4 * u));
    // soot trail along the path already flown
    for (let j = 1; j <= 6; j++) {
      const b = a - j * 5;
      if (b < 0) break;
      const [px, py] = pos(b);
      emit(`v8b_c7_${j < 3 ? 'bigsoot' : 'soot'}_${Math.min(5, j - 1)}`, Math.round(px - 2 * side), Math.round(py - 6 - j * 2), 'under', alphaK * 0.85 * (1 - j / 8));
    }
    emit(`v8b_c7_${s}_fall_s${si}_a${ang}`, x, y, 'under', alphaK);
    fire(Math.round(x - 3 * side * k), Math.round(y - 2), a, seed, si === 0, 'under');
    // the snapped outer wing tumbles off the other way and is gone by two thirds of the fall
    if (a < 72) {
      const ps = 'l';
      const pa = mod(Math.floor(a / 3) * (side < 0 ? 1 : -1), V8_C7_FALL_ANGLES);
      const px = x0 - side * (34 * k + a * 0.7), py = y0 + 12 * k + a * 0.9;
      const fa = alphaK * (a < 52 ? 1 : 1 - (a - 52) / 20);
      emit(`v8b_c7_${s}_piece_${ps}_a${pa}`, px + V8_C7_AIR_SHADOW[0] * (1 - a / 72), py + V8_C7_AIR_SHADOW[1] * (1 - a / 72), 'shadow', fa * 0.8);
      emit(`v8b_c7_${s}_piece_${ps}_a${pa}`, px, py, 'under', fa);
      if (a < 40) emit(`v8b_c7_soot_${Math.min(5, Math.floor(a / 7))}`, Math.round(px + 2), Math.round(py - 5), 'under', fa * 0.8);
    }
    // the burst when it is hit: flash, fire and shards thrown out
    if (a < 14) {
      emit('v8b_c7_glow_amber', x0, y0, 'top', alphaK * (1 - a / 14), true);
      emit(`v8b_c7_bigfire_${Math.floor(a / 3) & 3}`, x0 - 4 * side, y0 + 4, 'top', alphaK);
      for (let i = 0; i < 5; i++) {
        const ang2 = h01(seed * 9 + i) * Math.PI * 2;
        const r = 4 + a * (1.2 + h01(seed + i * 3));
        emit(`v8b_c7_shard_${i % 3}_${(Math.floor(a / 2) + i) & 3}`, Math.round(x0 + Math.cos(ang2) * r), Math.round(y0 + Math.sin(ang2) * r), 'top', alphaK);
      }
      if (a < 6) emit(`v8b_c7_spark_${a % 3}`, x0, y0, 'top', alphaK);
    }
  } else {
    // impact on the city far below: a fireball and a rising smoke column
    const b = a - L;
    const [x, y] = pos(L);
    emit('v8b_c7_glow_amber', x, y, 'under', alphaK * Math.max(0, 0.8 - b / 30), true);
    if (b < 16) emit(`v8b_c7_bigfire_${Math.floor(b / 3) & 3}`, x, y + 4, 'under', alphaK);
    emit(`v8b_c7_bigsoot_${Math.min(5, Math.floor(b / 5))}`, Math.round(x + 2), Math.round(y - 4 - b * 0.4), 'under', alphaK * (1 - b / 27));
  }
}

export function v8C7Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const entering = !dead && s.entryTicksLeft > 0;
  if (t < lastTime - 2 || (!dead && s.entryTicksLeft >= ENTRY_TICKS - 1)) resetMemos();
  lastTime = t;

  // ── Wingmen: live position, lateral speed (bank), damage tier; shot down → break-up from where they were hit
  for (const [key, partId, side] of [['wl', WING_L, -1], ['wr', WING_R, 1]] as const) {
    const m = MEMO[key];
    const info = dead ? null : (s.partInfo?.(partId) ?? null);
    if (info) {
      if (!m.alive) Object.assign(m, freshMemo(info.dx, info.dy));
      if (tick > m.seenTick && m.seenTick >= 0 && tick - m.seenTick <= 4) m.vRel = (info.dx - m.dx) / (tick - m.seenTick);
      if (tick !== m.seenTick) { m.dx = info.dx; m.dy = info.dy; m.seenTick = tick; }
      m.tier = tierOfHp(info.hpFrac);
      m.bank = nextBank(m.bank, (s.bossVx?.() ?? 0) + m.vRel);
      wingFrame[key] = frameId(key, m.tier, m.bank);
      emit(wingFrame[key], m.dx + V8_C7_AIR_SHADOW[0], m.dy + V8_C7_AIR_SHADOW[1], 'shadow', 0.9);
      shipLife(key, m.dx, m.dy, m.bank, m.tier, t, tick, 'top', entering, key === 'wl' ? 3 : 5);
    } else if (!dead && !s.partAlive(partId)) {
      if (m.alive && m.seenTick >= 0) { m.alive = false; m.deathTime = t; m.deathX = m.dx; m.deathY = m.dy; }
      if (!m.alive && m.deathTime >= 0) fallSequence(key, m.deathX, m.deathY, t - m.deathTime, side, key === 'wl' ? 17 : 29, 1);
    } else if (dead) {
      // the defeat sequence: a wingman still flying goes down at age 18 from its station; one already down finishes
      const drift = age > HULK_AGE ? (age - HULK_AGE) * 0.65 : 0;
      if (m.alive) fallSequence(key, side * 76, -22 - drift, age - WING_DIE_AGE, side, key === 'wl' ? 17 : 29, 1);
      else if (m.deathTime >= 0) fallSequence(key, m.deathX, m.deathY - drift, t - m.deathTime, side, key === 'wl' ? 17 : 29, 1);
      if (m.alive && age < WING_DIE_AGE) emit(frameId(key, 3, 0), side * 76 + V8_C7_AIR_SHADOW[0], -22 + V8_C7_AIR_SHADOW[1], 'shadow', 0.9);
    }
  }

  // ── The lead: bank by the formation's lateral speed, damage tier by the core; its shadow far below
  if (!dead) {
    leadBank = nextBank(leadBank, s.bossVx?.() ?? 0);
    const tier = Math.min(3, s.scarTier);
    const id = frameId('lead', tier, leadBank);
    emit(id, V8_C7_AIR_SHADOW[0], V8_C7_AIR_SHADOW[1], 'shadow', 0.9);
    emit(id, 0, 0, 'over');
    // shot-out glove turrets: a blasted pit burning in the wing root
    for (const [pid, x, v] of [[TURRET_L, -24, 1], [TURRET_R, 24, 0]] as const) {
      if (s.partAlive(pid)) continue;
      const [px, py] = proj('lead', leadBank, x, 34, 6.6);
      emit(`v8b_c7_glove_wreck_${v}`, px, py, 'over');
      fire(px, py - 1, t, 50 + v, false, 'top');
      trail('v8b_c7_soot', px, py - 4, t, 3, 30, 60 + v, 'top', 0.75, 1.2);
    }
    shipLife('lead', 0, 0, leadBank, tier, t, tick, 'over', entering, 0);
    // the bomb bay glows through its door seams while it is still sealed
    if (s.partAlive(TURRET_L) || s.partAlive(TURRET_R)) emit('v8b_c7_glow_core', 0, 6, 'top', 0.08 + 0.1 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
  } else {
    // ── Defeat: the lead burns in place under the chain blasts, then breaks in three (age 82): the fuselage spirals
    //    down, the outer wings tumble away left and right, shadows converging on the city as they fall.
    const fade = age < FADE_START ? 1 : Math.max(0, 1 - (age - FADE_START) / (FADE_END - FADE_START));
    if (age < HULK_AGE) {
      const id = frameId('lead', 3, 0);
      emit(id, V8_C7_AIR_SHADOW[0], V8_C7_AIR_SHADOW[1], 'shadow', 0.9);
      emit(id, 0, 0, 'over');
      const spots: readonly (readonly [number, number])[] = [[-42, 23], [33, 29], [-33, 29], [42, 23], [0, -10], [-18, 20]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i < 4, 'top');
        if (i < 4) trail('v8b_c7_bigsoot', x, y - 3, t, 4, 40, 100 + i, 'top', 0.9, 1.4);
      }
    } else {
      const a = age - HULK_AGE;
      const u = Math.min(1, a / (FADE_END - HULK_AGE));
      const si = Math.min(V8_C7_FALL_SCALES - 1, Math.floor(u * 2.2));
      const ang = mod(Math.floor(a / 9), V8_C7_FALL_ANGLES);
      const sh = 1 - u;
      emit(`v8b_c7_lead_fall_s${si}_a${ang}`, V8_C7_AIR_SHADOW[0] * sh, V8_C7_AIR_SHADOW[1] * sh, 'shadow', fade * 0.9);
      emit(`v8b_c7_lead_fall_s${si}_a${ang}`, 0, 0, 'over', fade);
      fire(-3, -6, t, 120, true, 'top');
      fire(5, 14, t, 121, si < 2, 'top');
      trail('v8b_c7_bigsoot', 0, -10, t, 5, 40, 122, 'top', 0.9 * fade, 1.2);
      for (const sd of [-1, 1] as const) {
        const pa = mod(Math.floor(a / 3) * -sd, V8_C7_FALL_ANGLES);
        const px = sd * (46 + a * 0.9), py = 22 + a * 0.5;
        const pf = fade * (a < 50 ? 1 : Math.max(0, 1 - (a - 50) / 20));
        if (pf <= 0) continue;
        emit(`v8b_c7_lead_piece_${sd < 0 ? 'l' : 'r'}_a${pa}`, px + V8_C7_AIR_SHADOW[0] * (1 - a / 70), py + V8_C7_AIR_SHADOW[1] * (1 - a / 70), 'shadow', pf * 0.8);
        emit(`v8b_c7_lead_piece_${sd < 0 ? 'l' : 'r'}_a${pa}`, px, py, 'over', pf);
        if (a < 36) emit(`v8b_c7_bigsoot_${Math.min(5, Math.floor(a / 6))}`, Math.round(px), Math.round(py - 6), 'top', pf * 0.8);
      }
      if (a < 14) {
        for (const x of [-30, 30]) {
          emit('v8b_c7_glow_amber', x, 22, 'top', 1 - a / 14, true);
          emit(`v8b_c7_bigfire_${Math.floor(a / 3) & 3}`, x, 26, 'top');
        }
      }
    }
  }
  target = [];
}

/** Current wingman frames (set by the overlay each frame, read by the part getters below). */
const wingFrame: Record<'wl' | 'wr', string> = { wl: frameId('wl', 0, 0), wr: frameId('wr', 0, 0) };

// ── v0.8 spec data ──────────────────────────────────────────────────────────────────────────────────────────────

/** Not in any atlas: the v0.8 lead is drawn by the overlay, so the renderer's hull pass draws nothing. */
const V8_HULL_NONE = sid('v8b_c7_none');
/** A 1×1 transparent sprite: keeps the renderer's whole-hulk pass (and its overlay calls) running. */
const V8_BLANK = sid('v8b_c7_blank');
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    shutter: { leftSpriteId: 'boss_c7_shutter_left', rightSpriteId: 'boss_c7_shutter_right', pocketHalfWPx: 11, maxVisibleH2x: 46, retractFactor: 0.8 },
    coreLightRgb: [1.0, 0.66, 0.2],
    coreLightRadius2x: 110,
    coreLightIntensity: 0.5,
  },
];
const V8_PARTS: readonly BossPartVisualSpec[] = [
  {
    ...LEGACY_PARTS[0]!,
    get liveSpriteId(): SpriteId { return sid(wingFrame.wl); },
  },
  {
    ...LEGACY_PARTS[1]!,
    get liveSpriteId(): SpriteId { return sid(wingFrame.wr); },
  },
  // glove turrets resolve through the 9-direction set; their wreck is drawn (and burns) in the overlay
  { ...LEGACY_PARTS[2]!, hideWhenWrecked: true },
  { ...LEGACY_PARTS[3]!, hideWhenWrecked: true },
];
const V8_BLASTS = makeChainBlastPoints(58, 36);

// ── Spec: legacy data with the flag off (byte-identical), bomber-trio data with `?v8art=1` ─────────────────────────

export const BOSS_C7_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c7_bomber_trio',
  sectorId: 'classic_s7',
  layer: 'air',
  get hullSpriteId(): SpriteId {
    return isV8ArtEnabled() ? V8_HULL_NONE : 'boss_c7_hull';
  },
  hullOffsetX: 0,
  hullOffsetY: 0,
  get splitHulkSpriteId(): SpriteId {
    return isV8ArtEnabled() ? V8_BLANK : 'boss_c7_hulk_split';
  },
  get animatedLayers(): readonly BossAnimatedLayerSpec[] {
    return isV8ArtEnabled() ? [] : LEGACY_ANIMATED;
  },
  get scarLayers(): readonly BossScarLayerSpec[] {
    return isV8ArtEnabled() ? [] : LEGACY_SCARS;
  },
  get cores(): readonly BossCoreVisualSpec[] {
    return isV8ArtEnabled() ? V8_CORES : LEGACY_CORES;
  },
  get parts(): readonly BossPartVisualSpec[] {
    return isV8ArtEnabled() ? V8_PARTS : LEGACY_PARTS;
  },
  get shadowParts(): readonly BossShadowPartSpec[] {
    return isV8ArtEnabled() ? [] : LEGACY_SHADOWS;
  },
  trackRuts: [],
  arcSocketOffsets: [
    [-76, -22],
    [76, -22],
    [-24, 34],
    [24, 34],
  ],
  get chainBlastPoints(): readonly (readonly [number, number])[] {
    return isV8ArtEnabled() ? V8_BLASTS : LEGACY_BLASTS;
  },
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C7Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
