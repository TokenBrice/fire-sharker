import type { BossOverlayLayer, BossOverlaySprite } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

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
