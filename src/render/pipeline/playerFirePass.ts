/**
 * L4 player fire: shots, muzzles, Dragon Core spine, the lazy group-alpha composite, Overhaul hooks and F3 coverage.
 */
import { type Application, Rectangle, RenderTexture, Texture } from 'pixi.js';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { OVERHAUL_BITS, isLiveFuse, isOrbiter, isPlantedAnchor } from '../overhaulVisuals';
import { drawWeaponOverhauls } from '../overhauls/index';
import { PLAYER_FIRE_GROUP_ALPHA, PLAYER_FIRE_OPACITY_RANGE, WEAPON } from '../palette';
import { fitActor } from '../slimProjection';
import type { SpriteAtlas } from '../sprites/atlas';
import {
  RUNTIME_COLORS, appendArcBoltSamples, appendMuzzleSamples, appendV8FlamerRibbonStitches, measurePlayerVfxCoverage,
  samplePlayerShots,
} from '../vfx';
import { MISSING_SPRITE_PLACEHOLDER_ID, pilotPoses } from './renderHelpers';
import { clearGraphicsIfNonEmpty, safeAtlasEntry, spritePixelScale } from './spritePool';
import type { PixiRenderer } from '../renderer';

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers (headless-testable)
// ─────────────────────────────────────────────────────────────────────────────

/** Clamp user-configured player-fire opacity multiplier into `[0.5, 1.0]` (default `1.0`). */
export function clampPlayerFireOpacity(opacity: number | undefined): number {
  if (opacity === undefined || !Number.isFinite(opacity)) return PLAYER_FIRE_OPACITY_RANGE.default;
  return Math.min(PLAYER_FIRE_OPACITY_RANGE.max, Math.max(PLAYER_FIRE_OPACITY_RANGE.min, opacity));
}

/**
 * Group alpha of the SINGLE shared player-fire composite. Both pilots' shots are
 * drawn at 1.0 into one offscreen RenderTexture, which is composited onto
 * L4_PlayerFire exactly once at this alpha (1.0 solo, 0.85 local 2P), multiplied
 * by the user's `playerFireOpacity` setting (50–100%).
 */
export function playerFireGroupAlpha(
  mode: WorldState['mode'],
  userOpacity: number | undefined = PLAYER_FIRE_OPACITY_RANGE.default,
): number {
  const base = mode === 'coop' ? PLAYER_FIRE_GROUP_ALPHA.coop2p : PLAYER_FIRE_GROUP_ALPHA.solo;
  return base * clampPlayerFireOpacity(userOpacity);
}

/**
 * Final on-screen opacity of player fire at a pixel covered by `overlappingShots`
 * opaque shot sprites (any mix of P1 / P2). Because every shot lands in the same
 * RenderTexture at full alpha, the RT pixel saturates at 1.0 and the one group
 * composite caps the result at `playerFireGroupAlpha(mode, userOpacity)`.
 */
export function compositedPlayerFireOpacity(
  mode: WorldState['mode'],
  overlappingShots: number,
  userOpacity: number | undefined = PLAYER_FIRE_OPACITY_RANGE.default,
): number {
  return overlappingShots > 0 ? playerFireGroupAlpha(mode, userOpacity) : 0;
}

/** Point-Blank Dragon Core (`ham2_flamer_dragon_focus`) white-hot inner spine cutoff: 120 px (`30_720 Fx`). */
export const FLAMER_DRAGON_CORE_RANGE_FX = 30_720;
const FLAMER_DRAGON_CORE_RANGE_PX = FLAMER_DRAGON_CORE_RANGE_FX / FX_SCALE;
const FLAMER_DRAGON_CORE_RANGE_SQ_FX = FLAMER_DRAGON_CORE_RANGE_FX * FLAMER_DRAGON_CORE_RANGE_FX;

/**
 * Pure v0.7 predicate for the Dragon Core Overhaul (`wu_flamer_dragon_1`, Point-Blank Dragon Core):
 * static center Flamer shots (`shotClass === 1`, standard primary, non-interceptor, non-shrapnel) whose
 * `upgradeMask` carries Dragon Core within `120 px` (`30_720 Fx`) of `(originX, originY)`
 * — strictly distance-gated (zero `focusHeld` requirement).
 */
export function isFlamerDragonCoreShot(shot: Readonly<PlayerShotSlot>): boolean {
  if (
    !shot.active ||
    shot.isInterceptor ||
    shot.isShrapnel ||
    shot.genDepth !== 0 ||
    isLiveFuse(shot) ||
    isOrbiter(shot) ||
    isPlantedAnchor(shot) ||
    shot.weaponId !== 'wpn_flamer' ||
    shot.shotClass !== 1 ||
    (shot.upgradeMask & OVERHAUL_BITS.flamerDragonCore) === 0
  ) {
    return false;
  }
  const dx = shot.x - shot.originX;
  const dy = shot.y - shot.originY;
  return dx * dx + dy * dy <= FLAMER_DRAGON_CORE_RANGE_SQ_FX;
}

export interface CoverageReadout {
  readonly coveredPx: number;
  readonly coverageRatio: number;
}

/** Last measured L4 coverage (recomputed on demand when the F3 overlay is off). */
export function getLastCoverageStats(ctx: PixiRenderer): CoverageReadout {
  if (ctx.coverageDirty) {
    const s = measurePlayerVfxCoverage(ctx.shotSamples, ctx.bakedCore);
    ctx.lastCoverage = { coveredPx: s.coveredPx, coverageRatio: s.coverageRatio };
    ctx.coverageDirty = false;
  }
  return ctx.lastCoverage;
}

// L4 group-composited player fire + un-dimmed muzzles + additive emissive cores ────
export function drawPlayerFire(ctx: PixiRenderer, world: Readonly<WorldState>, shotAlpha: number, atlas: SpriteAtlas, app: Application): void {
  const dancePoses = pilotPoses(ctx, world, shotAlpha);
  const samples = samplePlayerShots(world.pools.playerShots, shotAlpha, ctx.shotSamples, world.players, true, ctx.isV8PlaneDrawn, dancePoses, ctx.shotCursor);
  appendV8FlamerRibbonStitches(world.pools.playerShots, world.players, shotAlpha, samples, ctx.shotCursor);
  appendArcBoltSamples(ctx.vfx, samples, true, ctx.shotCursor.count);
  const thermalPair = world.mode === 'coop' && (
    (world.players[0].weaponId === 'wpn_flame' && world.players[1].weaponId === 'wpn_flamer') ||
    (world.players[1].weaponId === 'wpn_flame' && world.players[0].weaponId === 'wpn_flamer')
  );
  if (thermalPair) ctx.thermalCrossings.markTorch(samples);
  // Muzzle flares move out of the dimmed L4 RT onto `L4b_PlayerMuzzles` + `L4c_PlayerFireEmissive`.
  ctx.muzzleCursor.count = 0;
  appendMuzzleSamples(ctx.vfx, world, shotAlpha, ctx.muzzleSamples, true, ctx.isV8PlaneDrawn, ctx.muzzleCursor);
  ctx.coverageDirty = true;

  const userOpacity = clampPlayerFireOpacity(ctx.settings.playerFireOpacity);
  const coreAddAlpha =
    (ctx.settings.reducedFlash ? 0.24 : world.mode === 'coop' ? 0.36 : 0.48) * userOpacity;
  const muzzleAddAlpha = (ctx.settings.reducedFlash ? 0.34 : 0.72) * userOpacity;

  const pool = ctx.playerShotPool;
  const muzzlePool = ctx.playerMuzzlePool;
  const emissivePool = ctx.playerFireEmissivePool;
  pool.begin();
  muzzlePool.begin();
  emissivePool.begin();

  const r = ctx.shotRectScratch;
  let minX: number = RENDER_W;
  let minY: number = RENDER_H;
  let maxX = 0;
  let maxY = 0;
  for (const sample of samples) {
    const e = safeAtlasEntry(ctx, atlas, sample.spriteId);
    if (!e) continue;
    const ps = spritePixelScale(ctx, atlas.has(sample.spriteId) ? sample.spriteId : MISSING_SPRITE_PLACEHOLDER_ID);
    const logicalW = e.width / ps;
    const logicalH = e.height / ps;
    const width = Math.max(1, Math.round(logicalW * sample.scaleX));
    let height = Math.max(1, Math.round(logicalH * sample.scaleY));
    // Fit the near end of beams and flamer ribbons to the projected nose.
    // Leave old segments and the far end of the shot where the sim put them.
    let maxBottom = sample.maxBottom;
    if (maxBottom !== null && ctx.root.scale.y !== 1 && ctx.shipDrawn[sample.pilot]) {
      const gap = ctx.shipY[sample.pilot]! - maxBottom;
      if (gap > 0 && gap <= 24) maxBottom += gap * (1 - 1 / ctx.root.scale.y);
    }
    const crossed = thermalPair && ctx.thermalCrossings.crosses(sample);
    const sa = (sample.alpha ?? 1) * (crossed && (sample.alpha ?? 1) < 1 ? 0.74 : 1);
    const glowAlpha = coreAddAlpha * sa * sa * (crossed ? 0.32 : 1);
    const rot = sample.rotation ?? 0;
    if (rot !== 0) {
      const cx = Math.round(sample.x * RENDER_SCALE);
      let cy = Math.round(sample.y * RENDER_SCALE);
      let rw = width * RENDER_SCALE;
      let rh = height * RENDER_SCALE;
      const cos = Math.abs(Math.cos(rot));
      const sin = Math.abs(Math.sin(rot));
      let boundY = (sin * rw + cos * rh) * 0.5;
      if (Number.isFinite(sample.minTop)) {
        const minTopPx = sample.minTop * RENDER_SCALE;
        if (cy - boundY < minTopPx) {
          const bottom = cy + boundY;
          const availH = bottom - minTopPx;
          if (availH <= 0) continue;
          const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
          rw = Math.max(1, rw * k);
          rh = Math.max(1, rh * k);
          boundY = (sin * rw + cos * rh) * 0.5;
          cy = Math.ceil(minTopPx + boundY);
        }
      }
      if (maxBottom !== null) {
        const maxBotPx = maxBottom * RENDER_SCALE;
        if (cy + boundY > maxBotPx) {
          const top = cy - boundY;
          const availH = maxBotPx - top;
          if (availH <= 0) continue;
          const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
          rw = Math.max(1, rw * k);
          rh = Math.max(1, rh * k);
          boundY = (sin * rw + cos * rh) * 0.5;
          cy = Math.floor(maxBotPx - boundY);
        }
      }
      const halfW = Math.ceil((cos * rw + sin * rh) * 0.5);
      const halfH = Math.ceil(boundY);
      if (cx - halfW < minX) minX = cx - halfW;
      if (cy - halfH < minY) minY = cy - halfH;
      if (cx + halfW > maxX) maxX = cx + halfW;
      if (cy + halfH > maxY) maxY = cy + halfH;
      const s = pool.next(e.texture);
      s.anchor.set(0.5, 0.5);
      s.position.set(cx, cy);
      s.rotation = rot;
      s.scale.set(rw / e.width, rh / e.height);
      s.alpha = sa; // p1
      if (e.emissiveTexture) {
        const glow = emissivePool.next(e.emissiveTexture);
        glow.anchor.set(0.5, 0.5);
        glow.position.set(cx, cy);
        glow.rotation = rot;
        glow.scale.set(rw / e.width, rh / e.height);
        glow.alpha = glowAlpha; // p1: scale additive glow with faded tail/side alpha
      }
      continue;
    }
    let top = Math.round(sample.y - e.anchorY * height);
    if (top < sample.minTop) {
      height = Math.max(1, top + height - sample.minTop);
      top = sample.minTop;
    }
    if (maxBottom !== null && top + height > maxBottom) {
      height = maxBottom - top;
    }
    if (width <= 0 || height <= 0) continue; // fully clipped behind the nose
    r.left = Math.round(sample.x - e.anchorX * width);
    r.top = top;
    r.width = width;
    r.height = height;
    const rx = Math.round(r.left * RENDER_SCALE);
    const ry = Math.round(r.top * RENDER_SCALE);
    const rw = Math.ceil(r.width * RENDER_SCALE);
    const rh = Math.ceil(r.height * RENDER_SCALE);
    if (rx < minX) minX = rx;
    if (ry < minY) minY = ry;
    if (rx + rw > maxX) maxX = rx + rw;
    if (ry + rh > maxY) maxY = ry + rh;
    const s = pool.next(e.texture);
    s.anchor.set(0, 0);
    s.position.set(rx, ry);
    s.scale.set((r.width * RENDER_SCALE) / e.width, (r.height * RENDER_SCALE) / e.height);
    s.alpha = sa; // p1
    if (e.emissiveTexture) {
      const glow = emissivePool.next(e.emissiveTexture);
      glow.anchor.set(0, 0);
      glow.position.set(rx, ry);
      glow.scale.set((r.width * RENDER_SCALE) / e.width, (r.height * RENDER_SCALE) / e.height);
      glow.alpha = glowAlpha; // p1
    }
  }

  // Muzzle flares render ABOVE the player-fire RT at full opacity (scaled by user opacity) + additive emissive core!
  const muzzleList = ctx.muzzleSamples;
  for (let mi = 0; mi < ctx.muzzleCursor.count; mi++) {
    const ms = muzzleList[mi]!;
    const e = safeAtlasEntry(ctx, atlas, ms.spriteId);
    if (!e) continue;
    const ps = spritePixelScale(ctx, atlas.has(ms.spriteId) ? ms.spriteId : MISSING_SPRITE_PLACEHOLDER_ID);
    const width = Math.max(1, Math.round((e.width / ps) * ms.scaleX));
    const height = Math.max(1, Math.round((e.height / ps) * ms.scaleY));
    const nose = ctx.jetMuzzles[ms.pilot]!;
    const atNose = ctx.shipDrawn[ms.pilot] && nose.active;
    const rx = Math.round(((atNose ? nose.x : ms.x) - e.anchorX * width) * RENDER_SCALE);
    const ry = Math.round(((atNose ? nose.y : ms.y) - e.anchorY * height) * RENDER_SCALE);
    const sx = (width * RENDER_SCALE) / e.width;
    const sy = (height * RENDER_SCALE) / e.height;
    const ma = ms.alpha ?? 1; // p1
    const muzzleAnchorY = (ctx.shipDrawn[ms.pilot] ? ctx.shipY[ms.pilot]! : ms.y) * RENDER_SCALE;
    const m = muzzlePool.next(e.texture);
    m.anchor.set(0, 0);
    m.position.set(rx, ry);
    m.scale.set(sx, sy);
    m.alpha = userOpacity * ma; // p1
    fitActor(m, ctx.root.scale.y, muzzleAnchorY);
    if (e.emissiveTexture) {
      const glow = emissivePool.next(e.emissiveTexture);
      glow.anchor.set(0, 0);
      glow.position.set(rx, ry);
      glow.scale.set(sx, sy);
      glow.alpha = muzzleAddAlpha * ma * ma; // p1
      fitActor(glow, ctx.root.scale.y, muzzleAnchorY);
    }
  }

  // v0.6 Point-Blank Dragon Core (`ham2_flamer_dragon_focus`): crisp white-hot inner spine on
  // static center Flamer shots within 120 px (`30_720 Fx`) of `(originX, originY)` (zero FOCUS gate,
  // stays strictly inside the Flamer ribbon silhouette so L4 coverage budget is untouched).
  let hasDragonCoreSpine = false;
  for (const shot of world.pools.playerShots) {
    if (!isFlamerDragonCoreShot(shot)) continue;
    const xFx = shot.x - shot.vx * (1 - shotAlpha);
    const yFx = shot.y - shot.vy * (1 - shotAlpha);
    const dxFx = xFx - shot.originX;
    const dyFx = yFx - shot.originY;
    const distSqFx = dxFx * dxFx + dyFx * dyFx;
    if (distSqFx > FLAMER_DRAGON_CORE_RANGE_SQ_FX) continue;
    const lx = xFx / FX_SCALE;
    const ly = yFx / FX_SCALE;
    const originYPx = shot.originY / FX_SCALE;
    const halfH = 12;
    const topPx = Math.max(originYPx - FLAMER_DRAGON_CORE_RANGE_PX, ly - halfH);
    const bottomPx = Math.min(originYPx, ly + halfH);
    const spineH = bottomPx - topPx;
    if (spineH <= 1) continue;
    const distFrac = Math.sqrt(distSqFx) / FLAMER_DRAGON_CORE_RANGE_FX;
    const intensity = 1 - 0.3 * distFrac * distFrac;
    const cx = Math.round(lx * RENDER_SCALE);
    const ty = Math.round(topPx * RENDER_SCALE);
    const rh = Math.max(RENDER_SCALE, Math.round(spineH * RENDER_SCALE));
    const haloW = 3 * RENDER_SCALE;
    const coreW = RENDER_SCALE;
    const halo = pool.next(Texture.WHITE);
    halo.anchor.set(0.5, 0);
    halo.position.set(cx, ty);
    halo.width = haloW;
    halo.height = rh;
    halo.tint = WEAPON.flamer.hot;
    halo.alpha = 0.72 * intensity;
    const spine = pool.next(Texture.WHITE);
    spine.anchor.set(0.5, 0);
    spine.position.set(cx, ty);
    spine.width = coreW;
    spine.height = rh;
    spine.tint = WEAPON.flamer.white;
    spine.alpha = 0.96 * intensity;
    const halfHalo = Math.ceil(haloW * 0.5);
    if (cx - halfHalo < minX) minX = cx - halfHalo;
    if (ty < minY) minY = ty;
    if (cx + halfHalo > maxX) maxX = cx + halfHalo;
    if (ty + rh > maxY) maxY = ty + rh;
    hasDragonCoreSpine = true;
  }
  pool.end();
  muzzlePool.end();
  emissivePool.end();

  // When groupAlpha >= 0.999 (default Solo at 1.0 opacity), bypass the offscreen playerFireRT FBO
  // and render `playerFireContainer` directly under `playerFireComposite`. Only lazily allocate
  // `playerFireRT` when groupAlpha < 0.999 (co-op or dimmed player fire) so overlapping plumes never stack.
  const bx0 = Math.max(0, minX - 2);
  const by0 = Math.max(0, minY - 2);
  const bx1 = Math.min(RENDER_W, maxX + 2);
  const by1 = Math.min(RENDER_H, maxY + 2);
  if ((samples.length === 0 && !hasDragonCoreSpine) || bx1 <= bx0 || by1 <= by0) {
    ctx.playerFireSprite.visible = false;
    ctx.playerFireContainer.visible = false;
  } else {
    const groupAlpha = playerFireGroupAlpha(world.mode, ctx.settings.playerFireOpacity);
    if (groupAlpha >= 0.999 || !app?.renderer) {
      if (ctx.playerFireContainer.parent !== ctx.playerFireComposite) {
        ctx.playerFireComposite.addChild(ctx.playerFireContainer);
      }
      ctx.playerFireContainer.alpha = app?.renderer ? 1 : groupAlpha;
      ctx.playerFireContainer.visible = true;
      ctx.playerFireSprite.visible = false;
    } else {
      const rt = ensurePlayerFireRT(ctx);
      if (ctx.playerFireContainer.parent === ctx.playerFireComposite) {
        ctx.playerFireComposite.removeChild(ctx.playerFireContainer);
      }
      ctx.playerFireContainer.alpha = 1;
      ctx.playerFireContainer.visible = true;
      ctx.playerFireSprite.visible = true;
      ctx.playerFireRenderOpts.target = rt;
      app.renderer.render(ctx.playerFireRenderOpts);
      if (ctx.playerFireCropTex) {
        ctx.playerFireCropTex.frame.set(bx0, by0, bx1 - bx0, by1 - by0);
        ctx.playerFireCropTex.update();
        ctx.playerFireSprite.position.set(bx0, by0);
      } else {
        ctx.playerFireSprite.position.set(0, 0);
      }
      ctx.playerFireSprite.alpha = groupAlpha;
    }
  }

  if (
    ctx.coverageOverlay &&
    (ctx.lastCoverageHudText === '' || world.tick < ctx.lastCoverageHudTick || world.tick - ctx.lastCoverageHudTick >= 15)
  ) {
    getLastCoverageStats(ctx);
  }
}

/** Lazily allocate the shared 540×720 offscreen RT for dimmed or co-op player fire compositing. */
function ensurePlayerFireRT(ctx: PixiRenderer): RenderTexture {
  if (!ctx.playerFireRT) {
    ctx.playerFireRT = RenderTexture.create({
      width: RENDER_W,
      height: RENDER_H,
      resolution: 1,
      scaleMode: 'nearest',
      antialias: false,
      label: 'playerFireRT',
    });
    ctx.playerFireCropTex = new Texture({
      source: ctx.playerFireRT.source,
      frame: new Rectangle(0, 0, RENDER_W, RENDER_H),
      dynamic: true,
      label: 'playerFireComposite:crop',
    });
    ctx.playerFireSprite.texture = ctx.playerFireCropTex;
  }
  return ctx.playerFireRT;
}

/** Refit v2: clears the L4d overhaul layer and runs every weapon seat's draw hook once. */
export function drawOverhaulHooks(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number): void {
  const g = ctx.overhaulFxGraphics;
  clearGraphicsIfNonEmpty(g);
  const dancePoses = pilotPoses(ctx, world, alpha);
  const hide0 = dancePoses[0]!.hideHitboxAndRings;
  const hide1 = dancePoses[1]!.hideHitboxAndRings;
  if ((!world.players[0].active || hide0) && (!world.players[1].active || hide1)) return;
  let f = ctx.overhaulFrame;
  if (f === null) {
    f = {
      world,
      alpha,
      vfxTick: 0,
      g,
      scale: RENDER_SCALE,
      colors: RUNTIME_COLORS,
      reducedFlash: false,
      reducedMotion: false,
      localPilotMask: 0b11,
      pods: ctx.framePods,
    };
    ctx.overhaulFrame = f;
  }
  f.world = world;
  f.alpha = alpha;
  f.vfxTick = ctx.vfx.vfxTick;
  f.reducedFlash = ctx.settings.reducedFlash;
  f.reducedMotion = ctx.settings.screenShake === 'off';
  f.localPilotMask = ctx.localPilotMask & (hide0 ? ~1 : ~0) & (hide1 ? ~2 : ~0);
  drawWeaponOverhauls(f);
}
