import type { BossOverlayLayer, BossOverlaySprite } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Defeat-sequence age (ticks) at which the renderer swaps the hull for the split hulk. */
export const HULK_AGE = 82;
/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
export const ENTRY_TICKS = 120;

/** 14 port→starboard chain-detonation points scaled to a hull's half extents (logical px). */
export function makeChainBlastPoints(halfW: number, halfH: number): readonly (readonly [number, number])[] {
  const xs = [-0.82, -0.7, -0.58, -0.44, -0.32, -0.18, -0.06, 0.06, 0.18, 0.32, 0.44, 0.58, 0.7, 0.82];
  const ys = [-0.36, 0.44, -0.52, 0.38, -0.16, 0.46, -0.4, 0.34, -0.44, 0.46, -0.18, 0.42, -0.48, 0.32];
  return xs.map((fx, i) => [Math.round(fx * halfW), Math.round(ys[i]! * halfH)] as const);
}

/** Deterministic per-particle variation in [0, 1). */
export function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

export type SpriteExtra = Pick<BossOverlaySprite, 'rotation' | 'scaleX' | 'scaleY' | 'dir16Base' | 'dir8Base' | 'flashPartId'>;
export type SpriteOpts = SpriteExtra & Partial<Pick<BossOverlaySprite, 'alpha' | 'additive' | 'tint'>>;

interface WriterPoolState {
  readonly items: BossOverlaySprite[];
  used: number;
}

/** Bind the pack prefix once. Support both the positional and object styles used by the rigs. */
export function spriteWriter(prefix: string, opacity = clamp01, { round = true }: { round?: boolean } = {}) {
  const pools = new WeakMap<BossOverlaySprite[], WriterPoolState>();
  function pushSprite(
    out: BossOverlaySprite[], name: string, x: number, y: number, layer: BossOverlayLayer,
    options: SpriteOpts | number = 1, additive = false, tint = 0xffffff, extra?: SpriteExtra,
  ): void {
    let state = pools.get(out);
    if (!state) {
      state = { items: [], used: out.length };
      pools.set(out, state);
    } else if (out.length !== state.used) {
      state.used = out.length;
    }
    const opts = typeof options === 'number' ? extra : options;
    const id = (prefix + name) as SpriteId;
    const rx = round ? Math.round(x) : x;
    const ry = round ? Math.round(y) : y;
    const alpha = opacity(typeof options === 'number' ? options : options.alpha ?? 1);
    const isAdd = typeof options === 'number' ? additive : options.additive ?? false;
    const col = typeof options === 'number' ? tint : options.tint ?? 0xffffff;
    let sprite = state.items[state.used];
    if (!sprite) {
      sprite = { id, x: rx, y: ry, layer, alpha, additive: isAdd, tint: col };
      state.items[state.used] = sprite;
    } else {
      sprite.id = id;
      sprite.x = rx;
      sprite.y = ry;
      sprite.layer = layer;
      sprite.alpha = alpha;
      sprite.additive = isAdd;
      sprite.tint = col;
    }
    if (opts?.rotation !== undefined) sprite.rotation = opts.rotation;
    else if (sprite.rotation !== undefined) delete sprite.rotation;
    if (opts?.scaleX !== undefined) sprite.scaleX = opts.scaleX;
    else if (sprite.scaleX !== undefined) delete sprite.scaleX;
    if (opts?.scaleY !== undefined) sprite.scaleY = opts.scaleY;
    else if (sprite.scaleY !== undefined) delete sprite.scaleY;
    if (opts?.dir16Base !== undefined) sprite.dir16Base = opts.dir16Base;
    else if (sprite.dir16Base !== undefined) delete sprite.dir16Base;
    if (opts?.dir8Base !== undefined) sprite.dir8Base = opts.dir8Base;
    else if (sprite.dir8Base !== undefined) delete sprite.dir8Base;
    if (opts?.flashPartId !== undefined) sprite.flashPartId = opts.flashPartId;
    else if (sprite.flashPartId !== undefined) delete sprite.flashPartId;
    state.used++;
    out.push(sprite);
  }
  // Preserve any prefix already emitted by the caller.
  pushSprite.reset = (out: BossOverlaySprite[]): void => {
    const state = pools.get(out);
    if (state) state.used = out.length;
  };
  return pushSprite;
}

/** The positional form of a `spriteWriter` (or a rig's wrapper around one). */
export type OverlayWrite<S extends BossOverlaySprite = BossOverlaySprite> = (
  out: S[], name: string, x: number, y: number, layer: BossOverlayLayer, alpha?: number, additive?: boolean, tint?: number,
) => void;

/**
 * Puff columns: `n` puffs cycling through `frames` frames of `ticksPer` ticks, rising (`-y`) and drifting (`+x`) at a
 * per-tick rate, always on whole pixels. `sink` is the ground scroll subtracted from the rise, `jitter` the x spread,
 * `tail` the alpha factor of the last two frames; `falling` columns drop by `rise` instead (rigs driving north).
 */
export function puffWriter<S extends BossOverlaySprite>(
  write: OverlayWrite<S>, { sink = 0, jitter = 4, tail = 0.7, falling = false } = {},
) {
  return (
    out: S[], prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number,
    seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number, tint = 0xffffff,
  ): void => {
    const life = frames * ticksPer;
    const climb = falling ? -rise : rise;
    for (let i = 0; i < n; i++) {
      const raw = time + (i * life) / n + seed * 7;
      const age = mod(raw, life);
      const k = Math.min(frames - 1, Math.floor(age / ticksPer));
      const j = h01(seed * 31 + i + Math.floor(raw / life) * 13);
      const px = Math.round(x + age * drift + (j - 0.5) * jitter);
      const py = Math.round(y - age * climb + age * sink);
      write(out, `${prefix}_${k}`, px, py, layer, alpha * (k >= frames - 2 ? tail : 1), false, tint);
    }
  };
}

export interface FireStyle {
  /** Sprite prefix ahead of `glow_amber`, `fire_*` and the big-flame sheet. */
  readonly id?: string;
  readonly layer?: BossOverlayLayer;
  /** Fixed glow layer (default: the flame's own layer). */
  readonly glowLayer?: BossOverlayLayer;
  /** Glow height above the flame and its `[big, small, flicker]` alphas. */
  readonly glowDy?: number;
  readonly glow?: readonly [big: number, small: number, flicker: number];
  /** Big-flame sheet, or the offset of a second small flame for packs without one. */
  readonly big?: string | readonly [dx: number, dy: number];
  /** Small-flame frame count. */
  readonly frames?: number;
  /** `[big, small]` flame drop below the socket. */
  readonly drop?: readonly [big: number, small: number];
  /** Emit nothing once the caller has faded the flame out. */
  readonly skipHidden?: boolean;
}

/** Looping flame with its additive amber glow (3 ticks per frame). */
export function fireWriter<S extends BossOverlaySprite>(write: OverlayWrite<S>, style: FireStyle = {}) {
  const { id = '', glowLayer, glowDy = 4, big: bigSheet = 'bigfire', frames = 4, drop = [0, 0], skipHidden = false } = style;
  const [bigGlow, smallGlow, flicker] = style.glow ?? [0.5, 0.34, 0.12];
  const twin = typeof bigSheet === 'string' ? null : bigSheet;
  return (
    out: S[], x: number, y: number, time: number, seed: number, big: boolean,
    layer: BossOverlayLayer = style.layer ?? 'over', alpha = 1,
  ): void => {
    if (skipHidden && alpha <= 0) return;
    const step = Math.floor(time / 3);
    const sheet = big && !twin;
    const k = mod(step + seed, sheet ? 4 : frames);
    const glow = (big ? bigGlow : smallGlow) + flicker * h01(step * 7 + seed);
    write(out, `${id}glow_amber`, x, y - glowDy, glowLayer ?? layer, glow * alpha, true);
    write(out, `${id}${sheet ? bigSheet as string : 'fire'}_${k}`, x, y + drop[big ? 0 : 1], layer, alpha);
    if (big && twin) write(out, `${id}fire_${(k + 2) & 3}`, x + twin[0], y + twin[1], layer, alpha);
  };
}

/** Signal lamp: `off` sprite, or the lit lens plus its additive glow. `glows` maps each colour to `[sprite, alpha]`. */
export function lampWriter<S extends BossOverlaySprite, C extends string>(
  write: OverlayWrite<S>,
  glows: Readonly<Record<C, readonly [sprite: string, alpha: number]>>,
  { id = '', on: suffix = '_on', off = 'lamp_off' } = {},
) {
  return (
    out: S[], color: C, x: number, y: number, on: boolean, glow = 1, alpha = 1, layer: BossOverlayLayer = 'top',
  ): void => {
    if (!on) {
      write(out, id + off, x, y, layer, alpha);
      return;
    }
    const [sprite, strength] = glows[color];
    write(out, `${id}lamp_${color}${suffix}`, x, y, layer, alpha);
    write(out, id + sprite, x, y, layer, strength * glow * alpha, true);
  };
}

export const SPLIT_HULK_FADE_START_AGE = 125;
export const SPLIT_HULK_FADE_END_AGE = 155;

/** Compute structural hull scar tier `0..3` from live boss core HP ratio. */
export function computeBossScarTier(coreHpSub: number, coreMaxHpSub: number): 0 | 1 | 2 | 3 {
  if (coreMaxHpSub <= 0) return 0;
  const ratio = coreHpSub / coreMaxHpSub;
  if (ratio < 0.25) return 3;
  if (ratio < 0.45) return 2;
  if (ratio < 0.7) return 1;
  return 0;
}

/**
 * Compute smooth split-hulk alpha across the 180-tick Victory Dance grace window:
 *  - `age < 82`: `0` (pre-split phases)
 *  - `82 <= age <= 125`: `1` (full visibility during early drift & formation align)
 *  - `125 < age < 155`: smooth linear fade `1 → 0` so the plane fly-off (`140..175`) reads crystal-clear
 *  - `age >= 155`: `0`
 */
export function computeSplitHulkAlpha(ageTicks: number): number {
  if (ageTicks < 82) return 0;
  if (ageTicks <= SPLIT_HULK_FADE_START_AGE) return 1;
  if (ageTicks >= SPLIT_HULK_FADE_END_AGE) return 0;
  return (SPLIT_HULK_FADE_END_AGE - ageTicks) / (SPLIT_HULK_FADE_END_AGE - SPLIT_HULK_FADE_START_AGE);
}
