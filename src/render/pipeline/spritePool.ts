/**
 * Reusable sprite pool plus the zero-allocation `Graphics` styles and sprite placement helpers built on it.
 */
import { BufferImageSource, type Container, type Graphics, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import type { BossVisualSpec } from '../bossVisuals';
import { rasterizeText } from '../pixelFont';
import { fitActor } from '../slimProjection';
import type { SpriteAtlas } from '../sprites/atlas';
import type { SpriteId } from '../sprites/proceduralBakery';
import { type V8UnitRig, v8DirIndex } from '../sprites/v8Packs';
import { resolveHitFlashStyle } from '../v8HitFlash';
import { RUNTIME_COLORS } from '../vfx';
import { AIR_SHADOW_ALPHA, type EnemyBank, MISSING_SPRITE_PLACEHOLDER_ID, enemyHullFrame, getDirFrameId } from './renderHelpers';
import type { PixiRenderer } from '../renderer';

const GFX_FILL = { color: 0, alpha: 1 };
const GFX_STROKE: { width: number; color: number; alpha: number } = { width: RENDER_SCALE, color: 0, alpha: 1 };
const GFX_STROKE_ROUND: { width: number; color: number; alpha: number; cap: 'round' } = {
  width: RENDER_SCALE,
  color: 0,
  alpha: 1,
  cap: 'round',
};

export function gfxFill(color: number, alpha: number) {
  GFX_FILL.color = color;
  GFX_FILL.alpha = alpha;
  return GFX_FILL;
}

export function gfxStroke(width: number, color: number, alpha: number) {
  GFX_STROKE.width = width;
  GFX_STROKE.color = color;
  GFX_STROKE.alpha = alpha;
  return GFX_STROKE;
}

export function gfxStrokeRound(width: number, color: number, alpha: number) {
  GFX_STROKE_ROUND.width = width;
  GFX_STROKE_ROUND.color = color;
  GFX_STROKE_ROUND.alpha = alpha;
  return GFX_STROKE_ROUND;
}

/** Skip `Graphics.clear()` when empty so idle Graphics never mark Pixi contexts dirty every frame. */
export function clearGraphicsIfNonEmpty(g: Graphics): void {
  if (g.context.instructions.length > 0) g.clear();
}

function premultiplied(src: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] ?? 0;
    out[i] = (((src[i] ?? 0) * a + 127) / 255) | 0;
    out[i + 1] = (((src[i + 1] ?? 0) * a + 127) / 255) | 0;
    out[i + 2] = (((src[i + 2] ?? 0) * a + 127) / 255) | 0;
    out[i + 3] = a;
  }
  return out;
}

function textureFromRgba(rgba: Uint8ClampedArray, width: number, height: number, label: string): Texture {
  const source = new BufferImageSource({
    resource: premultiplied(rgba),
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label,
  });
  return new Texture({ source, label });
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprite pooling
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Area-based hit-flash attenuation (O10-1): small enemies/turrets (<= 40×40 logical px) keep full 1.0
 * (~0.36 peak alpha), scaling smoothly down to ~0.417 (~0.15 peak alpha) on boss-hull-sized frames
 * (>= 96×96 logical px) so large boss hulls keep crisp internal shadow and surface detail when struck.
 */
export function hitFlashAreaScale(logicalAreaPx2: number): number {
  const smallArea = 1600;
  const largeArea = 9216;
  const minScale = 0.15 / 0.36;
  if (!(logicalAreaPx2 > smallArea)) return 1;
  if (logicalAreaPx2 >= largeArea) return minScale;
  const t = (logicalAreaPx2 - smallArea) / (largeArea - smallArea);
  return 1 - t * (1 - minScale);
}

export class SpritePool {
  private readonly sprites: Sprite[] = [];
  private used = 0;

  constructor(
    readonly parent: Container,
    private readonly defaultBlendMode: 'normal' | 'add' = 'normal',
  ) {}

  begin(): void {
    this.used = 0;
  }

  next(texture: Texture): Sprite {
    let s = this.sprites[this.used];
    if (!s) {
      s = new Sprite(texture);
      s.roundPixels = true;
      s.blendMode = this.defaultBlendMode;
      this.parent.addChild(s);
      this.sprites.push(s);
    } else {
      s.texture = texture;
    }
    this.used++;
    s.visible = true;
    s.alpha = 1;
    s.tint = 0xffffff;
    s.rotation = 0;
    if (s.skew.x !== 0 || s.skew.y !== 0) s.skew.set(0, 0);
    s.scale.set(1, 1);
    s.anchor.set(0.5, 0.5);
    if (s.blendMode !== this.defaultBlendMode) s.blendMode = this.defaultBlendMode;
    return s;
  }

  end(): void {
    for (let i = this.used; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (s) s.visible = false;
    }
  }

  get count(): number { return this.used; }

  /** Fit a submerged plate or multi-sprite bay around the boss origin, including its local offsets. */
  dimSubmerged(first: number, spec: BossVisualSpec, bx: number, by: number): void {
    const scale = spec.submergedHullScale ?? 1;
    const x = bx * RENDER_SCALE;
    const y = by * RENDER_SCALE;
    for (let i = first; i < this.used; i++) {
      const s = this.sprites[i]!;
      s.alpha *= spec.submergedHullAlpha ?? 0;
      if (spec.submergedHullTint !== undefined) s.tint = spec.submergedHullTint;
      s.scale.set(s.scale.x * scale, s.scale.y * scale);
      s.position.set(Math.round(x + (s.x - x) * scale), Math.round(y + (s.y - y) * scale));
    }
  }

  /** Positions are submitted in simulation space each frame, so scale never accumulates. */
  fitActors(scale: number, first = 0, anchorY?: number): void {
    if (scale === 1) return;
    for (let i = first; i < this.used; i++) {
      const s = this.sprites[i]!;
      fitActor(s, scale, anchorY ?? s.y);
    }
  }

  /** Keep mounts and wakes attached to a free unit before fitting the whole pool. */
  alignAttachments(scale: number, first: number, anchorY: number): void {
    for (let i = first; i < this.used; i++) {
      const s = this.sprites[i]!;
      s.y = anchorY + (s.y - anchorY) / scale;
    }
  }

  /** Detach every pooled sprite from its texture (PixiJS v8 safe teardown before destroying TextureSources). */
  clearTextures(): void {
    this.used = 0;
    for (const s of this.sprites) {
      s.texture = Texture.EMPTY;
      s.visible = false;
    }
  }
}

export function spritePixelScale(ctx: PixiRenderer, id: SpriteId): 1 | 2 {
  const entry = ctx.atlas?.entry(id) as ({ readonly pixelScale?: 1 | 2 } | undefined);
  return entry?.pixelScale ?? ctx.bakedCore.get(id)?.pixelScale ?? 1;
}

/**
 * `place()` for a sprite authored facing down and turned by `rotation`. A manifest direction set
 * for `id` picks the pre-lit frame instead of rotating pixels; 9-frame sets are relative to `hullRotation` and
 * follow the hull. Returns a shared scratch `{ s, id }` object overwritten on the next call.
 */
export function placeDir(
  ctx: PixiRenderer,
  pool: SpritePool,
  atlas: SpriteAtlas,
  id: SpriteId,
  x: number,
  y: number,
  rotation: number,
  hullRotation = 0,
  rig?: V8UnitRig,
  bank: EnemyBank = 0,
): { s: Sprite; id: SpriteId } {
  const set = ctx.v8Pack?.dirSets.get(id);
  if (set) {
    const frame = getDirFrameId(set.base, v8DirIndex(set.count, set.count === 9 ? rotation - hullRotation : rotation));
    if (atlas.has(frame)) {
      id = frame;
      rotation = set.count === 9 ? hullRotation : 0;
    }
  }
  // Select the canonical hull once, before placement, shadow, flash and prop overlay.
  if (rig?.bank && ctx.v8Pack) id = enemyHullFrame(id, ctx.v8Pack.aliases, rig, bank, atlas);
  const s = place(ctx, pool, atlas, id, x, y);
  s.rotation = rotation;
  ctx.placeDirScratch.s = s;
  ctx.placeDirScratch.id = id;
  return ctx.placeDirScratch;
}

export function warnMissingSpriteOnce(ctx: PixiRenderer, id: string): void {
  if (ctx.loggedMissingSpriteIds.has(id)) return;
  ctx.loggedMissingSpriteIds.add(id);
  console.warn(`PixiRenderer: missing sprite '${id}'; drawing hazard placeholder`);
}

export function safeAtlasEntry(ctx: PixiRenderer, atlas: SpriteAtlas, id: SpriteId): ReturnType<SpriteAtlas['entry']> | null {
  if (atlas.has(id)) return atlas.entry(id);
  warnMissingSpriteOnce(ctx, id);
  return atlas.has(MISSING_SPRITE_PLACEHOLDER_ID) ? atlas.entry(MISSING_SPRITE_PLACEHOLDER_ID) : null;
}

export function place(ctx: PixiRenderer, pool: SpritePool, atlas: SpriteAtlas, id: SpriteId, x: number, y: number): Sprite {
  let resolvedId: SpriteId = id;
  if (!atlas.has(id)) {
    warnMissingSpriteOnce(ctx, id);
    if (atlas.has(MISSING_SPRITE_PLACEHOLDER_ID)) {
      resolvedId = MISSING_SPRITE_PLACEHOLDER_ID;
    } else {
      const s = pool.next(Texture.WHITE);
      s.anchor.set(0.5, 0.5);
      s.width = 16 * RENDER_SCALE;
      s.height = 16 * RENDER_SCALE;
      s.tint = 0xd8a020;
      s.position.set(Math.round(x * RENDER_SCALE), Math.round(y * RENDER_SCALE));
      return s;
    }
  }
  const e = atlas.entry(resolvedId);
  const s = pool.next(e.texture);
  const sc = RENDER_SCALE / spritePixelScale(ctx, resolvedId);
  s.anchor.set(e.anchorX, e.anchorY);
  s.scale.set(sc, sc);
  s.position.set(Math.round(x * RENDER_SCALE), Math.round(y * RENDER_SCALE));
  return s;
}

export function flashTexture(ctx: PixiRenderer, id: SpriteId): Texture | null {
  return ctx.atlas?.silhouette?.(id) ?? null;
}

export function shadowTexture(ctx: PixiRenderer, id: SpriteId): Texture | null {
  return ctx.atlas?.silhouette?.(id) ?? null;
}

/** Overlay a premultiplied-alpha white silhouette matching `base` when the uid is flashing. */
export function overlayFlash(ctx: PixiRenderer, pool: SpritePool, id: SpriteId, base: Sprite, uid: number): void {
  const a = ctx.vfx.hitFlashAlpha(uid);
  if (a <= 0) return;
  const t = flashTexture(ctx, id);
  if (!t) return;
  const s = pool.next(t);
  s.anchor.copyFrom(base.anchor);
  s.position.copyFrom(base.position);
  s.rotation = base.rotation;
  s.scale.copyFrom(base.scale);
  const style = resolveHitFlashStyle(a, true, ctx.settings.reducedFlash);
  const logicalW = (t.width * Math.abs(base.scale.x)) / RENDER_SCALE;
  const logicalH = (t.height * Math.abs(base.scale.y)) / RENDER_SCALE;
  s.tint = style.tint;
  s.alpha = style.alpha * hitFlashAreaScale(logicalW * logicalH);
  // end a1
}

/**
 * Place a dark shadow using the shared premultiplied-alpha white `SilhouetteAtlas` with
 * explicit `tint = 0x000000` and `alpha = AIR_SHADOW_ALPHA * callerAlpha`.
 */
export function placeShadow(ctx: PixiRenderer, pool: SpritePool, id: SpriteId, base: Sprite, dxLogical: number, dyLogical: number, alpha = 1): void {
  const t = shadowTexture(ctx, id);
  if (!t) return;
  const sh = pool.next(t);
  sh.anchor.copyFrom(base.anchor);
  sh.position.set(
    base.position.x + Math.round(dxLogical * RENDER_SCALE),
    base.position.y + Math.round(dyLogical * RENDER_SCALE),
  );
  sh.rotation = base.rotation;
  sh.scale.copyFrom(base.scale);
  sh.tint = 0x000000;
  sh.alpha = AIR_SHADOW_ALPHA * alpha;
}

export function textTexture(ctx: PixiRenderer, text: string, color: number, scale: 1 | 2 = 1): Texture {
  const key = `${text}|${color}|${scale}`;
  let t = ctx.textTextures.get(key);
  if (!t) {
    const r = rasterizeText(text, color, RUNTIME_COLORS.calloutOutline.color, RENDER_SCALE * scale);
    t = textureFromRgba(r.rgba, r.width, r.height, `text:${text}`);
    ctx.textTextures.set(key, t);
  }
  return t;
}

export function flushTextTextures(ctx: PixiRenderer): void {
  ctx.hudPool.clearTextures();
  ctx.fxPool.clearTextures();
  ctx.l5BannerPool.clearTextures();
  for (const t of ctx.textTextures.values()) t.destroy(true);
  ctx.textTextures.clear();
}
