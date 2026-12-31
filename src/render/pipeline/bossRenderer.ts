/**
 * Data-driven boss pass: rig parts, overlay kit, armor-break flashes, dynamic shutter and hulk textures, wreck staging.
 */
import { Rectangle, type Sprite, Texture } from 'pixi.js';
import { BOSSES } from '@content/bosses';
import { RENDER_SCALE } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import {
  type BossOverlayLayer, type BossOverlayPartInfo, type BossOverlaySprite, type BossOverlayState, type BossVisualSpec,
  getBossVisualSpec, resolveBossPartVisualState, resolveBossThrusterTickShift,
} from '../bossVisuals';
import { drawSubmergedRippleCue } from '../hazardCues';
import { V03_LIVING } from '../palette';
import { type V8BossRuntimeRead, type V8EnemyPartRead, resolveBossHullPresence } from '../simGeometry';
import type { SpriteAtlas } from '../sprites/atlas';
import type { SpriteId } from '../sprites/proceduralBakery';
import { v8DirIndex } from '../sprites/v8Packs';
import { RUNTIME_COLORS } from '../vfx';
import {
  AIR_SHADOW_ALPHA, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, TWO_PI,
  fx, getDirFrameId, interpBossCoord, nearestPlayer, positionAlpha, resolveSubsurfaceCueMode, turretBarrelRotation,
} from './renderHelpers';
import {
  type SpritePool, clearGraphicsIfNonEmpty, overlayFlash, place, placeDir, placeShadow, shadowTexture,
  spritePixelScale,
} from './spritePool';
import type { PixiRenderer } from '../renderer';

/** Internal zero-GC scratch-writing variant of `resolveBossOverlaySpriteFrame` for the render loop. */
function resolveBossOverlaySpriteFrameInto(
  atlas: { has(id: string): boolean },
  o: Readonly<Pick<BossOverlaySprite, 'id' | 'rotation' | 'dir16Base' | 'dir8Base'>>,
  out: { id: SpriteId; rotation: number },
): boolean {
  const rawRot = o.rotation ?? 0;
  if (o.dir16Base) {
    const dirId = getDirFrameId(o.dir16Base, v8DirIndex(16, rawRot));
    if (atlas.has(dirId)) {
      out.id = dirId;
      out.rotation = 0;
      return true;
    }
  }
  if (o.dir8Base) {
    const dirId = getDirFrameId(o.dir8Base, v8DirIndex(8, rawRot));
    if (atlas.has(dirId)) {
      out.id = dirId;
      out.rotation = 0;
      return true;
    }
  }
  if (atlas.has(o.id)) {
    out.id = o.id;
    out.rotation = rawRot;
    return true;
  }
  return false;
}

/**
 * Resolve an overlay sprite's atlas frame & runtime rotation (D-081):
 * when `o.dir16Base` or `o.dir8Base` is set, looks up pre-lit `${base}_d${dd}` via `v8DirIndex(16 | 8, rotation ?? 0)`
 * and draws at `rotation = 0` to preserve NW key light; falls back to `o.id` + `rotation` when absent.
 */
export function resolveBossOverlaySpriteFrame(
  atlas: { has(id: string): boolean },
  o: Readonly<Pick<BossOverlaySprite, 'id' | 'rotation' | 'dir16Base' | 'dir8Base'>>,
): { readonly id: SpriteId; readonly rotation: number } | null {
  const rawRot = o.rotation ?? 0;
  if (o.dir16Base) {
    const dirId = getDirFrameId(o.dir16Base, v8DirIndex(16, rawRot));
    if (atlas.has(dirId)) return { id: dirId, rotation: 0 };
  }
  if (o.dir8Base) {
    const dirId = getDirFrameId(o.dir8Base, v8DirIndex(8, rawRot));
    if (atlas.has(dirId)) return { id: dirId, rotation: 0 };
  }
  if (atlas.has(o.id)) return { id: o.id, rotation: rawRot };
  return null;
}

/**
 * Logical X centers of the port and starboard halves of the split blackened Colossus hulk
 * (`boss_s1_hulk_split` is 116 logical px wide → `halfLogicalW = 58`). Separation between
 * halves widens strictly by `2 * splitGapPx`.
 */
export function bossSplitHalfPositions(
  wx: number,
  splitGapPx: number,
  halfLogicalW = 58,
): readonly [number, number] {
  return [wx - halfLogicalW / 2 - splitGapPx, wx + halfLogicalW / 2 + splitGapPx];
}

export interface BossCoreShutterSubTex {
  readonly leftSubTex: Texture;
  readonly rightSubTex: Texture;
}

/** Destroy & null all dynamic boss sub-textures (PixiJS v8 teardown step b — NEVER destroys shared atlas sources). */
export function destroyBossDynamicTextures(ctx: PixiRenderer): void {
  ctx.dreadnoughtWake.dispose();
  ctx.lastBossPartOffsets.clear();
  ctx.lastBossBodyPoses.length = 0;
  ctx.lastBossPartBossId = null;
  ctx.bossHulkLeftTex?.destroy(false);
  ctx.bossHulkLeftTex = null;
  ctx.bossHulkRightTex?.destroy(false);
  ctx.bossHulkRightTex = null;
  ctx.bossHulkLeftShadowTex?.destroy(false);
  ctx.bossHulkLeftShadowTex = null;
  ctx.bossHulkRightShadowTex?.destroy(false);
  ctx.bossHulkRightShadowTex = null;
  for (let i = 0; i < ctx.coreShutterSubTex.length; i++) {
    const pair = ctx.coreShutterSubTex[i];
    if (pair) {
      pair.leftSubTex.destroy(false);
      pair.rightSubTex.destroy(false);
    }
  }
  ctx.coreShutterSubTex.length = 0;
  ctx.dynamicTexBossId = null;
}

/** Pre-create atlas-local split-hulk half textures & per-core reusable 1:1 sliding shutter sub-textures from `BossVisualSpec`. */
export function initBossDynamicTextures(ctx: PixiRenderer, atlas: SpriteAtlas, spec: BossVisualSpec | null): void {
  destroyBossDynamicTextures(ctx);
  if (!spec) return;
  ctx.dynamicTexBossId = spec.bossId;
  if (spec.bossId === 'boss_s2_dreadnought') ctx.dreadnoughtWake.mount(atlas);

  // v0.8 b3: `hulkWhole` specs draw their hulk unsplit (no left/right halves), see the split-hulk pass in drawBoss.
  if (atlas.has(spec.splitHulkSpriteId) && !spec.hulkWhole) {
    const hulkEntry = atlas.entry(spec.splitHulkSpriteId);
    const hf = hulkEntry.texture.frame;
    const halfW = hf.width >> 1;
    ctx.bossHulkLeftTex = new Texture({
      source: hulkEntry.texture.source,
      frame: new Rectangle(hf.x, hf.y, halfW, hf.height),
      label: `${spec.splitHulkSpriteId}:left`,
    });
    ctx.bossHulkRightTex = new Texture({
      source: hulkEntry.texture.source,
      frame: new Rectangle(hf.x + halfW, hf.y, hf.width - halfW, hf.height),
      label: `${spec.splitHulkSpriteId}:right`,
    });

    const hulkSilhouette = atlas.silhouette?.(spec.splitHulkSpriteId) ?? null;
    if (hulkSilhouette) {
      const sf = hulkSilhouette.frame;
      const sHalfW = sf.width >> 1;
      ctx.bossHulkLeftShadowTex = new Texture({
        source: hulkSilhouette.source,
        frame: new Rectangle(sf.x, sf.y, sHalfW, sf.height),
        label: `shadow:${spec.splitHulkSpriteId}:left`,
      });
      ctx.bossHulkRightShadowTex = new Texture({
        source: hulkSilhouette.source,
        frame: new Rectangle(sf.x + sHalfW, sf.y, sf.width - sHalfW, sf.height),
        label: `shadow:${spec.splitHulkSpriteId}:right`,
      });
    }
  }

  for (let c = 0; c < spec.cores.length; c++) {
    const shutter = spec.cores[c]!.shutter;
    if (shutter && atlas.has(shutter.leftSpriteId) && atlas.has(shutter.rightSpriteId)) {
      const leftShutter = atlas.entry(shutter.leftSpriteId);
      const lsf = leftShutter.texture.frame;
      const leftSubTex = new Texture({
        source: leftShutter.texture.source,
        frame: new Rectangle(lsf.x, lsf.y, lsf.width, lsf.height),
        dynamic: true,
        label: `${shutter.leftSpriteId}:crop:${c}`,
      });
      const rightShutter = atlas.entry(shutter.rightSpriteId);
      const rsf = rightShutter.texture.frame;
      const rightSubTex = new Texture({
        source: rightShutter.texture.source,
        frame: new Rectangle(rsf.x, rsf.y, rsf.width, rsf.height),
        dynamic: true,
        label: `${shutter.rightSpriteId}:crop:${c}`,
      });
      ctx.coreShutterSubTex.push({ leftSubTex, rightSubTex });
    } else {
      ctx.coreShutterSubTex.push(null);
    }
  }
}

function resolveBodyPose(
  ctx: PixiRenderer,
  b: V8BossRuntimeRead | null,
  bodyIndex: number,
): readonly [number, number, number] | null {
  if (!b || bodyIndex < 0 || !b.bodyXFx || !b.bodyYFx) return null;
  if (bodyIndex >= b.bodyXFx.length || bodyIndex >= b.bodyYFx.length) return null;
  const dx = (b.bodyXFx[bodyIndex]! - ctx.bossOverlayOriginFx[0]) / FX_SCALE;
  const dy = (b.bodyYFx[bodyIndex]! - ctx.bossOverlayOriginFx[1]) / FX_SCALE;
  const ang = b.bodyAng1024?.[bodyIndex] ?? 0;
  const slot = ctx.v8BodyPoseScratch[bodyIndex];
  if (slot) {
    slot[0] = dx;
    slot[1] = dy;
    slot[2] = ang;
    return slot;
  }
  return [dx, dy, ang] as const;
}

// Freeze articulation in the owning body's local frame, then re-project via `bodyPose(bodyIndex)`
// so destroyed/detached parts ride their parent body cleanly even on multi-body bosses (N01-5).
// Callers consume the scratch result before the next lookup.
function bossPartOffset(ctx: PixiRenderer, id: string, fallbackAng1024: number, bossV8: V8BossRuntimeRead | null = ctx.v8BossOverlayRead) {
  const last = ctx.lastBossPartOffsets.get(id);
  if (!last) return undefined;
  if (last.bodyIndex > 0) {
    const bp = resolveBodyPose(ctx, bossV8, last.bodyIndex);
    if (!bp) {
      ctx.rotatedPartOffset.dx = last.worldDx;
      ctx.rotatedPartOffset.dy = last.worldDy;
      ctx.rotatedPartOffset.rot = last.worldAng1024 !== 0 ? (last.worldAng1024 / 1024) * TWO_PI : 0;
      return ctx.rotatedPartOffset;
    }
    const rot = bp[2] !== 0 ? (bp[2] / 1024) * TWO_PI : 0;
    if (rot === 0) {
      ctx.rotatedPartOffset.dx = bp[0] + last.localDx;
      ctx.rotatedPartOffset.dy = bp[1] + last.localDy;
      ctx.rotatedPartOffset.rot = 0;
    } else {
      const cos = Math.cos(rot), sin = Math.sin(rot);
      ctx.rotatedPartOffset.dx = bp[0] + last.localDx * cos - last.localDy * sin;
      ctx.rotatedPartOffset.dy = bp[1] + last.localDx * sin + last.localDy * cos;
      ctx.rotatedPartOffset.rot = rot;
    }
    return ctx.rotatedPartOffset;
  }
  const ang1024 = bossV8?.bodyAng1024?.[0] ?? fallbackAng1024;
  const rot = ang1024 !== 0 ? (ang1024 / 1024) * TWO_PI : 0;
  if (rot === 0) {
    ctx.rotatedPartOffset.dx = last.localDx;
    ctx.rotatedPartOffset.dy = last.localDy;
    ctx.rotatedPartOffset.rot = 0;
  } else {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    ctx.rotatedPartOffset.dx = last.localDx * cos - last.localDy * sin;
    ctx.rotatedPartOffset.dy = last.localDx * sin + last.localDy * cos;
    ctx.rotatedPartOffset.rot = rot;
  }
  return ctx.rotatedPartOffset;
}

function b7PartInfo(ctx: PixiRenderer, id: string): BossOverlayPartInfo | null {
  const en = ctx.b7Boss.live ? ctx.bossPartsScratch.get(id) : undefined;
  if (!en) return null;
  const o = ctx.b7PartScratch;
  o.dx = (en.x - ctx.b7Boss.x) / FX_SCALE;
  o.dy = (en.y - ctx.b7Boss.y) / FX_SCALE;
  o.hpFrac = en.maxHpSub > 0 ? Math.max(0, Math.min(1, en.hpSub / en.maxHpSub)) : 1;
  return o;
}

/** v0.8 boss overlay sprites for this frame (empty unless the spec carries an `overlay` hook). */
function collectBossOverlay(
  ctx: PixiRenderer,
  spec: BossVisualSpec, tick: number, time: number, phaseIndex: number, scarTier: number, entryTicksLeft: number, wreckAge: number, x: number,
  y = 0, // b9
  bossV8: V8BossRuntimeRead | null = null,
  hullPresence = 0,
): readonly BossOverlaySprite[] {
  ctx.bossPartFrames.clear();
  const out = ctx.bossOverlayOut;
  out.length = 0;
  if (!spec.overlay) return out;
  const st = ctx.bossOverlayState;
  st.tick = tick; st.time = time; st.phaseIndex = phaseIndex; st.scarTier = scarTier;
  st.entryTicksLeft = entryTicksLeft; st.wreckAge = wreckAge; st.x = x;
  st.y = y; // b9
  st.hullPresence = hullPresence;
  st.formIndex = bossV8?.formIndex ?? 0;
  st.formCount = Math.max(1, bossV8?.formCount ?? 1);
  st.phaseTicks = bossV8?.phaseTicks ?? 0;
  st.duelState = bossV8?.duelState ?? 0;
  ctx.v8BossOverlayRead = bossV8;
  spec.overlay(st, out);
  ctx.v8BossOverlayRead = null;
  return out;
}

function drawBossOverlay(
  ctx: PixiRenderer,
  list: readonly BossOverlaySprite[],
  layer: BossOverlayLayer,
  pool: SpritePool,
  shadowPool: SpritePool,
  atlas: SpriteAtlas,
  bx: number,
  by: number,
  alpha = 1,
  flashPool?: SpritePool,
): void {
  const resolved = ctx.bossOverlayFrameScratch;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.layer !== layer) continue;
    if (!resolveBossOverlaySpriteFrameInto(atlas, o, resolved)) continue;
    const sx = o.scaleX ?? 1;
    const sy = o.scaleY ?? 1;
    if (layer === 'shadow') {
      const t = shadowTexture(ctx, resolved.id);
      if (!t) continue;
      const sh = shadowPool.next(t);
      const e = atlas.entry(resolved.id);
      const sc = RENDER_SCALE / spritePixelScale(ctx, resolved.id);
      sh.anchor.set(e.anchorX, e.anchorY);
      sh.scale.set(sc * sx, sc * sy);
      sh.rotation = resolved.rotation;
      sh.position.set(Math.round((bx + o.x) * RENDER_SCALE), Math.round((by + o.y) * RENDER_SCALE));
      sh.tint = 0x000000;
      sh.alpha = AIR_SHADOW_ALPHA * o.alpha;
      continue;
    }
    if (layer === 'under' && Math.abs(resolved.rotation) < 1e-4 && ctx.dreadnoughtWake.draw(resolved.id, pool, bx, by, o.alpha, alpha)) continue;
    const s = place(ctx, pool, atlas, resolved.id, bx + o.x, by + o.y);
    if (sx !== 1 || sy !== 1) s.scale.set(s.scale.x * sx, s.scale.y * sy);
    s.rotation = resolved.rotation;
    s.alpha = o.alpha;
    s.tint = o.tint;
    if (o.additive) s.blendMode = 'add';
    if (o.flashPartId !== undefined && flashPool !== undefined) {
      const flashPart = ctx.bossPartsScratch.get(o.flashPartId);
      if (flashPart) overlayFlash(ctx, flashPool, resolved.id, s, flashPart.uid);
    }
  }
}

// Data-driven Boss Renderer (`L2a_GroundAndBoss` for ground/sea bosses; `L3_AirBoss` + `L3_AirBossFlash` for air bosses)
export function drawBoss(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const motion = positionAlpha(ctx, world, alpha);
  ctx.bossPool.begin();
  clearGraphicsIfNonEmpty(ctx.bossDamageGraphics);
  ctx.airBossPool.begin();
  ctx.airBossFlashPool.begin();
  clearGraphicsIfNonEmpty(ctx.airBossDamageGraphics);

  const boss = world.boss;
  const livingBoss = ctx.vfx.living.boss;
  const wreck = ctx.vfx.living.bossWreck;

  if (boss.active && boss.bossId !== null) {
    const spec = getBossVisualSpec(boss.bossId);
    if (spec) {
      if (ctx.dynamicTexBossId !== spec.bossId) {
        ctx.bossPool.clearTextures();
        ctx.airBossPool.clearTextures();
        initBossDynamicTextures(ctx, atlas, spec);
      }
      const isAir = spec.layer === 'air';
      const pool = isAir ? ctx.airBossPool : ctx.bossPool;
      const flashPool = isAir ? ctx.airBossFlashPool : ctx.groundFlashPool;
      const dmg = isAir ? ctx.airBossDamageGraphics : ctx.bossDamageGraphics;
      const shadowPool = isAir ? ctx.airShadowPool : ctx.contactShadowPool;
      const defaultShadowDx = isAir ? AIR_SHADOW_OFFSET_X : CONTACT_SHADOW_OFFSET_X;
      const defaultShadowDy = isAir ? AIR_SHADOW_OFFSET_Y : CONTACT_SHADOW_OFFSET_Y;

      const bx = interpBossCoord(boss.x, boss.vx, motion);
      const by = interpBossCoord(boss.y, boss.vy, motion);

      const bossV8 = boss as Readonly<WorldState['boss']> & V8BossRuntimeRead;
      const rootAng1024 = bossV8.bodyAng1024?.[0] ?? 0;
      const contentBossDef = boss.bossId in BOSSES ? BOSSES[boss.bossId] : undefined;
      // Index active boss parts up front so part-bound animated layers & shadows track live movement & hide on death.
      if (ctx.lastBossPartBossId !== boss.bossId) {
        ctx.lastBossPartOffsets.clear();
        ctx.lastBossBodyPoses.length = 0;
        ctx.lastBossPartBossId = boss.bossId;
      }
      const parts = ctx.bossPartsScratch;
      parts.clear();
      const bodyCount = bossV8.bodyXFx ? Math.min(bossV8.bodyXFx.length, bossV8.bodyYFx?.length ?? 0) : 0;
      ctx.lastBossBodyPoses.length = bodyCount;
      for (let bi = 0; bi < bodyCount; bi++) {
        let slot = ctx.lastBossBodyPoses[bi];
        if (!slot) {
          slot = { dxFx: 0, dyFx: 0, ang1024: 0 };
          ctx.lastBossBodyPoses[bi] = slot;
        }
        slot.dxFx = bossV8.bodyXFx![bi]! - boss.x;
        slot.dyFx = bossV8.bodyYFx![bi]! - boss.y;
        slot.ang1024 = bossV8.bodyAng1024?.[bi] ?? rootAng1024;
      }
      for (const en of world.pools.enemies) {
        if (en.active && en.bossPartId !== null) {
          parts.set(en.bossPartId, en);
          let bodyIndex = 0;
          if (contentBossDef !== undefined) {
            for (let j = 0; j < contentBossDef.parts.length; j++) {
              const pDef = contentBossDef.parts[j]!;
              if (pDef.id === en.bossPartId) {
                bodyIndex = pDef.bodyIndex ?? 0;
                break;
              }
            }
          }
          if (bodyCount > 0) bodyIndex = Math.max(0, Math.min(bodyCount - 1, bodyIndex));
          else bodyIndex = 0;
          const bodyXFx = bodyIndex > 0 && bodyCount > 0 ? bossV8.bodyXFx![bodyIndex]! : boss.x;
          const bodyYFx = bodyIndex > 0 && bodyCount > 0 ? bossV8.bodyYFx![bodyIndex]! : boss.y;
          const bodyAng1024 = bossV8.bodyAng1024?.[bodyIndex] ?? rootAng1024;
          const wdx = (en.x - bodyXFx) / FX_SCALE;
          const wdy = (en.y - bodyYFx) / FX_SCALE;
          let localDx = wdx;
          let localDy = wdy;
          if (bodyAng1024 !== 0) {
            const a = (bodyAng1024 / 1024) * TWO_PI;
            const cos = Math.cos(a), sin = Math.sin(a);
            localDx = wdx * cos + wdy * sin;
            localDy = -wdx * sin + wdy * cos;
          }
          let pose = ctx.lastBossPartOffsets.get(en.bossPartId);
          if (!pose) {
            pose = { localDx: 0, localDy: 0, bodyIndex: 0, worldDx: 0, worldDy: 0, worldAng1024: 0 };
            ctx.lastBossPartOffsets.set(en.bossPartId, pose);
          }
          pose.localDx = localDx;
          pose.localDy = localDy;
          pose.bodyIndex = bodyIndex;
          pose.worldDx = (en.x - boss.x) / FX_SCALE;
          pose.worldDy = (en.y - boss.y) / FX_SCALE;
          pose.worldAng1024 = bodyAng1024;
        }
      }
      // v0.8 b10: nearest-pilot offset for overlays that track the player (C10 searchlights); only overlay hooks read it
      if (spec.overlay) {
        const ost = ctx.bossOverlayState;
        const found = nearestPlayer(ctx, world, bx, by);
        ost.targetDx = found ? ctx.aimX - bx : undefined;
        ost.targetDy = found ? ctx.aimY - by : undefined;
      }
      // v0.8 render-only overlay (machinery, smoke, fire, lamps, entrance cues); empty for specs without the hook
      const hullPresence = resolveBossHullPresence(bossV8, spec, parts);
      const dimHull = hullPresence === 3 && (spec.submergedHullAlpha ?? 0) > 0;
      const hideHull = hullPresence === 1 || (hullPresence === 3 && !dimHull);
      const genericCue = spec.subsurfaceCue !== false && !spec.overlayDrawsLiveParts;
      const cueMode = resolveSubsurfaceCueMode(world.timeline.sectorId);
      let drewSubsurfaceCue = false;

      ctx.b7Boss.x = boss.x; ctx.b7Boss.y = boss.y; ctx.b7Boss.vx = boss.vx; ctx.b7Boss.live = true; // b7
      ctx.bossOverlayOriginFx[0] = boss.x; ctx.bossOverlayOriginFx[1] = boss.y; // b9
      const overlay = collectBossOverlay(ctx, spec, world.tick, world.tick + alpha, boss.phaseIndex, livingBoss.scarTier, boss.entryRemainingTicks, -1, bx, by, bossV8, hullPresence);
      ctx.b7Boss.live = false; // b7
      drawBossOverlay(ctx, overlay, 'shadow', pool, shadowPool, atlas, bx, by);
      drawBossOverlay(ctx, overlay, 'under', pool, shadowPool, atlas, bx, by, alpha, flashPool);

      // 1. Under-hull animated layers (e.g. tight-cropped mirrored L/R treads, wakes, or S6 jet-mode thrusters)
      for (let i = 0; i < spec.animatedLayers.length; i++) {
        const anim = spec.animatedLayers[i]!;
        if (anim.placement === 'over_hull' || anim.frames.length === 0) continue;
        let ax = bx + anim.offsetX;
        let ay = by + anim.offsetY;
        if (anim.partId !== undefined) {
          const boundPart = parts.get(anim.partId);
          if (!boundPart) continue;
          const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
          if (bp === 1 || bp === 3) continue;
          ax = bx + (boundPart.x - boss.x) / FX_SCALE + anim.offsetX;
          ay = by + (boundPart.y - boss.y) / FX_SCALE + anim.offsetY;
        } else if (hideHull) {
          continue;
        }
        const shift = resolveBossThrusterTickShift(spec, anim.tickShift ?? 2, boss.phaseIndex);
        const frameId = anim.frames[(world.tick >> shift) % anim.frames.length]!;
        if (!atlas.has(frameId)) continue;
        const s = place(ctx, pool, atlas, frameId, ax, ay);
        if (anim.mirrorX) s.scale.x = -s.scale.x;
        if (dimHull && anim.partId === undefined) pool.dimSubmerged(pool.count - 1, spec, bx, by);
      }

      const rootRot = rootAng1024 !== 0 ? (rootAng1024 / 1024) * Math.PI * 2 : 0;
      const cosRoot = rootRot !== 0 ? Math.cos(rootRot) : 1;
      const sinRoot = rootRot !== 0 ? Math.sin(rootRot) : 0;
      let hasOverlayShadow = false;
      if (rootRot !== 0) {
        for (let i = 0; i < overlay.length; i++) {
          if (overlay[i]!.layer === 'shadow') {
            hasOverlayShadow = true;
            break;
          }
        }
      }

      // 2. Main hull (submerged visibility is opt-in)
      if (!hideHull && atlas.has(spec.hullSpriteId)) {
        const hx = rootRot !== 0 ? spec.hullOffsetX * cosRoot - spec.hullOffsetY * sinRoot : spec.hullOffsetX;
        const hy = rootRot !== 0 ? spec.hullOffsetX * sinRoot + spec.hullOffsetY * cosRoot : spec.hullOffsetY;
        const hullSpr = place(ctx, pool, atlas, spec.hullSpriteId, bx + hx, by + hy);
        if (rootRot !== 0) hullSpr.rotation = rootRot;
        if (dimHull) pool.dimSubmerged(pool.count - 1, spec, bx, by);
        if (hullPresence === 2 && spec.subsurfaceCue === false && !ctx.settings.reducedFlash) {
          hullSpr.alpha = 0.94 + 0.06 * Math.cos(ctx.vfx.vfxTick * TWO_PI / 24);
        }
      }

      // 3. Non-overlapping shadow silhouette pieces (ground -> L1 contactShadowPool; air -> L2b_AirShadows)
      for (let i = 0; i < spec.shadowParts.length; i++) {
        const sp = spec.shadowParts[i]!;
        let sx = bx + sp.offsetX;
        let sy = by + sp.offsetY;
        let rotateShadow = false;
        if (sp.partId !== undefined) {
          const boundPart = parts.get(sp.partId);
          if (!boundPart) continue;
          const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
          if (bp === 1 || bp === 3) continue;
          sx = bx + (boundPart.x - boss.x) / FX_SCALE;
          sy = by + (boundPart.y - boss.y) / FX_SCALE;
        } else {
          if (hullPresence === 1 || hullPresence === 3) continue;
          if (rootRot !== 0) {
            if (hasOverlayShadow) continue;
            sx = bx + (sp.offsetX * cosRoot - sp.offsetY * sinRoot);
            sy = by + (sp.offsetX * sinRoot + sp.offsetY * cosRoot);
            rotateShadow = true;
          }
        }
        const t = shadowTexture(ctx, sp.spriteId);
        if (!t) continue;
        const sh = shadowPool.next(t);
        const sc = RENDER_SCALE / spritePixelScale(ctx, sp.spriteId);
        const entry = atlas.has(sp.spriteId) ? atlas.entry(sp.spriteId) : null;
        sh.anchor.set(entry?.anchorX ?? 0.5, entry?.anchorY ?? 0.5);
        sh.scale.set(sp.mirrorX ? -sc : sc, sc);
        if (rotateShadow) sh.rotation = rootRot;
        const dx = sp.shadowDx ?? defaultShadowDx;
        const dy = sp.shadowDy ?? defaultShadowDy;
        sh.position.set(
          Math.round((sx + dx) * RENDER_SCALE),
          Math.round((sy + dy) * RENDER_SCALE),
        );
        sh.tint = 0x000000;
        sh.alpha = AIR_SHADOW_ALPHA * (sp.alphaScale ?? 0.9);
      }

      // 4. Over-hull animated layers (e.g. rotors / vents)
      for (let i = 0; i < spec.animatedLayers.length; i++) {
        const anim = spec.animatedLayers[i]!;
        if (anim.placement !== 'over_hull' || anim.frames.length === 0) continue;
        let ax = bx + anim.offsetX;
        let ay = by + anim.offsetY;
        if (anim.partId !== undefined) {
          const boundPart = parts.get(anim.partId);
          if (!boundPart) continue;
          const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
          if (bp === 1 || bp === 3) continue;
          ax = bx + (boundPart.x - boss.x) / FX_SCALE + anim.offsetX;
          ay = by + (boundPart.y - boss.y) / FX_SCALE + anim.offsetY;
        } else if (hideHull) {
          continue;
        }
        const shift = resolveBossThrusterTickShift(spec, anim.tickShift ?? 2, boss.phaseIndex);
        const frameId = anim.frames[(world.tick >> shift) % anim.frames.length]!;
        if (!atlas.has(frameId)) continue;
        const s = place(ctx, pool, atlas, frameId, ax, ay);
        if (anim.mirrorX) s.scale.x = -s.scale.x;
        if (dimHull && anim.partId === undefined) pool.dimSubmerged(pool.count - 1, spec, bx, by);
      }

      // 5. Progressive baked 2× battle scars (tier 1..3, supporting mirrored half-hull strips)
      if (!hideHull && livingBoss.scarTier >= 1) {
        const tierIdx = Math.min(2, livingBoss.scarTier - 1) as 0 | 1 | 2;
        for (let i = 0; i < spec.scarLayers.length; i++) {
          const scar = spec.scarLayers[i]!;
          const scarId = scar.tierSprites[tierIdx];
          if (!atlas.has(scarId)) continue;
          const scx = rootRot !== 0 ? scar.offsetX * cosRoot - scar.offsetY * sinRoot : scar.offsetX;
          const scy = rootRot !== 0 ? scar.offsetX * sinRoot + scar.offsetY * cosRoot : scar.offsetY;
          const s = place(ctx, pool, atlas, scarId, bx + scx, by + scy);
          if (scar.mirrorX) s.scale.x = -s.scale.x;
          if (dimHull) pool.dimSubmerged(pool.count - 1, spec, bx, by);
          if (rootRot !== 0) s.rotation = rootRot;
        }
      }
      drawBossOverlay(ctx, overlay, 'over', pool, shadowPool, atlas, bx, by, 1, flashPool);

      // 6. Variable-length hardpoints / turrets
      let hardpointsAlive = 0;
      for (let i = 0; i < spec.parts.length; i++) {
        const partSpec = spec.parts[i]!;
        const part = parts.get(partSpec.partId);
        if (part) {
          const liveDx = (part.x - boss.x) / FX_SCALE;
          const liveDy = (part.y - boss.y) / FX_SCALE;
          const tx = bx + liveDx;
          const ty = by + liveDy;
          hardpointsAlive++;
          const partPresence = (part as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
          if (partPresence === 2 || partPresence === 3) {
            drewSubsurfaceCue = true;
            if (genericCue) {
              drawSubmergedRippleCue(
                ctx.subsurfaceGraphics,
                tx,
                ty,
                Math.max(12, fx(part.radiusFx) || 16),
                partPresence === 2 ? 'warning' : 'submerged',
                cueMode,
                ctx.vfx.vfxTick,
                ctx.settings.reducedFlash,
              );
            }
          }
          if (partPresence === 1 || partPresence === 3) continue;
          const partVisual = resolveBossPartVisualState(
            spec,
            partSpec.partId,
            boss.phaseIndex,
            true,
            part.shutterOpen,
          );
          const isShuttered = partVisual.state === 'shuttered' || !part.shutterOpen;
          const liveId = ctx.bossPartFrames.get(partSpec.partId) ?? partSpec.liveSpriteId;
          if (!spec.overlayDrawsLiveParts && atlas.has(liveId) && (!isShuttered || !spec.overlayDrawsShutteredParts)) {
            const rec = ctx.vfx.living.getRecoilOffset(part.uid);
            const aims = !isShuttered && !partSpec.spinRadPerTick && partSpec.aimsAtPlayer !== false && nearestPlayer(ctx, world, tx, ty);
            const placed = placeDir(
              ctx,
              pool,
              atlas,
              liveId,
              tx + rec.x,
              ty + rec.y,
              aims ? turretBarrelRotation(
                ctx.aimX - tx, ctx.aimY - ty, ctx.v8Pack?.dirSets.get(liveId)?.count === 16,
              ) : rootRot,
            );
            const s = placed.s;
            if (isShuttered) {
              const closedTint =
                partVisual.state === 'shuttered'
                  ? partVisual.tint
                  : (spec.turretShutterCue?.closedTint ?? 0x6f757c);
              s.tint = closedTint;
              const rx = Math.round((tx + rec.x) * RENDER_SCALE);
              const ry = Math.round((ty + rec.y) * RENDER_SCALE);
              const half = 9 * RENDER_SCALE;
              dmg.roundRect(rx - half, ry - half, half * 2, half * 2, 3)
                .fill({ color: closedTint, alpha: 0.72 })
                .stroke({ width: 1.5 * RENDER_SCALE, color: V03_LIVING.huskDark, alpha: 0.92 });
              dmg.moveTo(rx - half + 2, ry)
                .lineTo(rx + half - 2, ry)
                .stroke({ width: RENDER_SCALE, color: V03_LIVING.huskDark, alpha: 0.9 });
            } else if (partSpec.spinRadPerTick) {
              s.rotation = (world.tick + alpha) * partSpec.spinRadPerTick;
            }
            overlayFlash(ctx, flashPool, placed.id, s, part.uid);
          }
          // Small brass corners on live, hittable guards. Never point at an optional
          // dismantle target, a dormant core's group or a closed shutter.
          if (!isShuttered) {
            for (const coreSpec of spec.cores) {
              const core = parts.get(coreSpec.corePartId);
              if (!core || !core.coreArmoredAtTickStart || core.stateParam !== part.stateParam) continue;
              const strength = ctx.armorResponse.intensity(core.uid);
              if (!strength) continue;
              const x = Math.round(tx * RENDER_SCALE);
              const y = Math.round(ty * RENDER_SCALE);
              const r = Math.round(Math.max(7, part.radiusFx / FX_SCALE) * RENDER_SCALE);
              const a = strength * (ctx.settings.reducedFlash ? 0.48 : 0.84);
              for (let sign = -1; sign <= 1; sign += 2) {
                const u = x + sign * r;
                const v = y + sign * r;
                dmg.moveTo(u - sign * 9, v).lineTo(u, v).lineTo(u, v - sign * 9)
                  .stroke({ width: 4, color: V03_LIVING.huskDark, alpha: a });
                dmg.moveTo(u - sign * 8, v).lineTo(u, v).lineTo(u, v - sign * 8)
                  .stroke({ width: 2, color: RUNTIME_COLORS.wingGoldHi.color, alpha: a });
              }
              break;
            }
          }
        } else {
          const last = bossPartOffset(ctx, partSpec.partId, rootAng1024, bossV8);
          const wx = last?.dx ?? (partSpec.offsetX * cosRoot - partSpec.offsetY * sinRoot);
          const wy = last?.dy ?? (partSpec.offsetX * sinRoot + partSpec.offsetY * cosRoot);
          const wrRot = last ? last.rot : rootRot;
          const tx = bx + wx;
          const ty = by + wy;
          let activationPhase = partSpec.activeFromPhase;
          if (activationPhase === undefined && contentBossDef !== undefined) {
            for (let j = 0; j < contentBossDef.parts.length; j++) {
              const pDef = contentBossDef.parts[j]!;
              if (pDef.id === partSpec.partId) {
                activationPhase = pDef.activeFromPhase ?? 0;
                break;
              }
            }
          }
          if (!hideHull && !partSpec.hideWhenWrecked && (activationPhase ?? 0) <= boss.phaseIndex && atlas.has(partSpec.wreckedSpriteId)) {
            const wr = place(ctx, pool, atlas, partSpec.wreckedSpriteId, tx, ty);
            if (wrRot !== 0) wr.rotation = wrRot;
            if (dimHull) pool.dimSubmerged(pool.count - 1, spec, bx, by);
          }
        }
      }

      // 7. Single- or multi-core reactor bays + retracting blast shutters + emissive glows
      const globalExposed =
        boss.totalHardpoints > 0 ? boss.destroyedHardpoints >= boss.totalHardpoints : hardpointsAlive === 0;
      const pulse = 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 24);
      for (let c = 0; c < spec.cores.length; c++) {
        const coreSpec = spec.cores[c]!;
        const liveCore = c < livingBoss.cores.length ? livingBoss.cores[c] : undefined;
        const coreAlive = !liveCore || liveCore.alive;
        const coreSlot = parts.get(coreSpec.corePartId);
        const pose = bossPartOffset(ctx, coreSpec.corePartId, rootAng1024, bossV8);
        const coreX = bx + (pose?.dx ?? (coreSpec.offsetX * cosRoot - coreSpec.offsetY * sinRoot));
        const coreY = by + (pose?.dy ?? (coreSpec.offsetX * sinRoot + coreSpec.offsetY * cosRoot));
        const corePresence = (coreSlot as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined)?.bossPresence ?? hullPresence;
        if (corePresence === 2 || corePresence === 3) {
          drewSubsurfaceCue = true;
          if (genericCue) {
            drawSubmergedRippleCue(
              ctx.subsurfaceGraphics,
              coreX,
              coreY,
              Math.max(18, coreSlot ? fx(coreSlot.radiusFx) || 20 : 22),
              corePresence === 2 ? 'warning' : 'submerged',
              cueMode,
              ctx.vfx.vfxTick,
              ctx.settings.reducedFlash,
            );
          }
        }
        if (corePresence === 1 || (corePresence === 3 && !dimHull)) continue;
        const firstCoreSprite = pool.count;
        const coreExposed = liveCore ? liveCore.armorBroken : globalExposed;
        const openT = liveCore
          ? coreExposed
            ? liveCore.shutterAnimRemainingTicks > 0
              ? liveCore.shutterOpenT
              : 1
            : liveCore.shutterOpenT
          : coreExposed
            ? livingBoss.shutterAnimRemainingTicks > 0
              ? livingBoss.shutterOpenT
              : 1
            : livingBoss.shutterOpenT;

        let coreSprite: Sprite | null = null;
        let coreFlashId: SpriteId = coreSpec.lockedSpriteId;

        if (openT <= 0.01) {
          coreFlashId = coreSpec.lockedSpriteId;
          if (atlas.has(coreFlashId)) {
            coreSprite = place(ctx, pool, atlas, coreFlashId, coreX, coreY);
            if (rootRot !== 0) coreSprite.rotation = rootRot;
          }
        } else if (openT < 0.99) {
          coreFlashId = coreSpec.baySpriteId;
          if (atlas.has(coreFlashId)) {
            coreSprite = place(ctx, pool, atlas, coreFlashId, coreX, coreY);
            if (rootRot !== 0) coreSprite.rotation = rootRot;
            if (coreAlive) {
              const coreEntry = atlas.entry(coreFlashId);
              const glow = pool.next(coreEntry.emissiveTexture ?? coreEntry.texture);
              const coreSc = RENDER_SCALE / spritePixelScale(ctx, coreFlashId);
              glow.anchor.set(coreEntry.anchorX, coreEntry.anchorY);
              glow.scale.set(coreSc, coreSc);
              glow.position.copyFrom(coreSprite.position);
              if (rootRot !== 0) glow.rotation = rootRot;
              glow.blendMode = 'add';
              glow.alpha = (0.22 + 0.34 * pulse) * Math.min(1, openT * 1.4);
            }
          }

          // Retract left & right blast shutters at 1:1 native pixels into bay pockets
          const shutterSpec = coreSpec.shutter;
          const subPair = ctx.coreShutterSubTex[c];
          if (
            shutterSpec &&
            subPair &&
            atlas.has(shutterSpec.leftSpriteId) &&
            atlas.has(shutterSpec.rightSpriteId)
          ) {
            const leftEntry = atlas.entry(shutterSpec.leftSpriteId);
            const rightEntry = atlas.entry(shutterSpec.rightSpriteId);
            const leftSub = subPair.leftSubTex;
            const rightSub = subPair.rightSubTex;

            const leftFrame = leftEntry.texture.frame;
            const leftScale = RENDER_SCALE / spritePixelScale(ctx, shutterSpec.leftSpriteId);
            const leftVisibleW = Math.max(1, Math.round(leftEntry.width * (1 - openT * shutterSpec.retractFactor)));
            const leftVisibleH = Math.min(leftEntry.height, Math.round(shutterSpec.maxVisibleH2x / leftScale));
            leftSub.frame.x = leftFrame.x + leftEntry.width - leftVisibleW;
            leftSub.frame.y = leftFrame.y + ((leftEntry.height - leftVisibleH) >> 1);
            leftSub.frame.width = leftVisibleW;
            leftSub.frame.height = leftVisibleH;
            leftSub.updateUvs();
            leftSub.emit('update', leftSub);
            const leftDoor = pool.next(leftSub);
            leftDoor.anchor.set(0.5, 0.5);
            leftDoor.scale.set(leftScale, leftScale);
            const leftLocalDx = -shutterSpec.pocketHalfWPx + (leftVisibleW * leftScale) / (2 * RENDER_SCALE);
            leftDoor.position.set(
              Math.round((coreX + leftLocalDx * cosRoot) * RENDER_SCALE),
              Math.round((coreY + leftLocalDx * sinRoot) * RENDER_SCALE),
            );
            if (rootRot !== 0) leftDoor.rotation = rootRot;

            const rightFrame = rightEntry.texture.frame;
            const rightScale = RENDER_SCALE / spritePixelScale(ctx, shutterSpec.rightSpriteId);
            const rightVisibleW = Math.max(1, Math.round(rightEntry.width * (1 - openT * shutterSpec.retractFactor)));
            const rightVisibleH = Math.min(rightEntry.height, Math.round(shutterSpec.maxVisibleH2x / rightScale));
            rightSub.frame.x = rightFrame.x;
            rightSub.frame.y = rightFrame.y + ((rightEntry.height - rightVisibleH) >> 1);
            rightSub.frame.width = rightVisibleW;
            rightSub.frame.height = rightVisibleH;
            rightSub.updateUvs();
            rightSub.emit('update', rightSub);
            const rightDoor = pool.next(rightSub);
            rightDoor.anchor.set(0.5, 0.5);
            rightDoor.scale.set(rightScale, rightScale);
            const rightLocalDx = shutterSpec.pocketHalfWPx - (rightVisibleW * rightScale) / (2 * RENDER_SCALE);
            rightDoor.position.set(
              Math.round((coreX + rightLocalDx * cosRoot) * RENDER_SCALE),
              Math.round((coreY + rightLocalDx * sinRoot) * RENDER_SCALE),
            );
            if (rootRot !== 0) rightDoor.rotation = rootRot;
          }
        } else if (coreAlive) {
          coreFlashId = coreSpec.exposedSpriteId;
          if (atlas.has(coreFlashId)) {
            coreSprite = place(ctx, pool, atlas, coreFlashId, coreX, coreY);
            if (rootRot !== 0) coreSprite.rotation = rootRot;
            const coreEntry = atlas.entry(coreFlashId);
            const glow = pool.next(coreEntry.emissiveTexture ?? coreEntry.texture);
            const coreSc = RENDER_SCALE / spritePixelScale(ctx, coreFlashId);
            glow.anchor.set(coreEntry.anchorX, coreEntry.anchorY);
            glow.scale.set(coreSc, coreSc);
            glow.position.copyFrom(coreSprite.position);
            if (rootRot !== 0) glow.rotation = rootRot;
            glow.blendMode = 'add';
            glow.alpha = 0.25 + 0.35 * pulse;
          }
        }

        const coreUid = liveCore && liveCore.uid > 0 ? liveCore.uid : c === 0 ? boss.coreUid : -1;
        if (corePresence === 3) {
          pool.dimSubmerged(firstCoreSprite, spec, bx, by);
        } else if (coreSprite && coreUid > 0) {
          overlayFlash(ctx, flashPool, coreFlashId, coreSprite, coreUid);
        }
      }
      if (genericCue && !drewSubsurfaceCue && (hullPresence === 2 || hullPresence === 3)) {
        drawSubmergedRippleCue(
          ctx.subsurfaceGraphics,
          bx,
          by,
          28,
          hullPresence === 2 ? 'warning' : 'submerged',
          cueMode,
          ctx.vfx.vfxTick,
          ctx.settings.reducedFlash,
        );
      }
      drawBossOverlay(ctx, overlay, 'top', pool, shadowPool, atlas, bx, by, 1, flashPool);

      parts.clear();
    }
  } else if (wreck.active) {
    // 0–119 tick data-driven Boss Chain-Detonation & Split Blackened Hulk aftermath actor
    const spec = getBossVisualSpec(wreck.bossId);
    if (spec) {
      if (ctx.dynamicTexBossId !== spec.bossId) {
        ctx.bossPool.clearTextures();
        ctx.airBossPool.clearTextures();
        initBossDynamicTextures(ctx, atlas, spec);
      }
      const isAir = spec.layer === 'air';
      const pool = isAir ? ctx.airBossPool : ctx.bossPool;
      const dmg = isAir ? ctx.airBossDamageGraphics : ctx.bossDamageGraphics;
      const shadowPool = isAir ? ctx.airShadowPool : ctx.contactShadowPool;
      const shadowDx = isAir ? AIR_SHADOW_OFFSET_X : CONTACT_SHADOW_OFFSET_X;
      const shadowDy = isAir ? AIR_SHADOW_OFFSET_Y : CONTACT_SHADOW_OFFSET_Y;

      const hasPoses = ctx.lastBossPartBossId === wreck.bossId;
      const wx = wreck.x;
      const wy = wreck.y;
      const wreckAng1024 = wreck.rootAng1024;
      const wreckRot = wreckAng1024 !== 0 ? (wreckAng1024 / 1024) * Math.PI * 2 : 0;
      const cosWreck = wreckRot !== 0 ? Math.cos(wreckRot) : 1;
      const sinWreck = wreckRot !== 0 ? Math.sin(wreckRot) : 0;
      const wxFx = Math.round(wx * FX_SCALE);
      const wyFx = Math.round(wy * FX_SCALE);
      ctx.bossOverlayOriginFx[0] = wxFx;
      ctx.bossOverlayOriginFx[1] = wyFx;
      const wreckV8 = ctx.wreckBossV8Scratch;
      const wreckBodyCount = Math.max(1, hasPoses ? ctx.lastBossBodyPoses.length : 0);
      wreckV8.bodyXFx.length = wreckBodyCount;
      wreckV8.bodyYFx.length = wreckBodyCount;
      wreckV8.bodyAng1024.length = wreckBodyCount;
      wreckV8.bodyXFx[0] = wxFx;
      wreckV8.bodyYFx[0] = wyFx;
      wreckV8.bodyAng1024[0] = wreckAng1024;
      for (let bi = 1; bi < wreckBodyCount; bi++) {
        const bp = ctx.lastBossBodyPoses[bi]!;
        wreckV8.bodyXFx[bi] = wxFx + bp.dxFx;
        wreckV8.bodyYFx[bi] = wyFx + bp.dyFx;
        wreckV8.bodyAng1024[bi] = bp.ang1024;
      }
      if (!wreck.showSplitHulk) {
        const wreckTint = wreck.phase === 'implosion' ? 0xfff0cc : 0xb8b2a8;
        const overlay = collectBossOverlay(ctx, spec, world.tick, world.tick + alpha, 0, 3, 0, wreck.ageTicks, wx, wy, wreckV8); // b9: + wy
        let hasWreckOverlayShadow = false;
        if (wreckRot !== 0) {
          for (let i = 0; i < overlay.length; i++) {
            if (overlay[i]!.layer === 'shadow') {
              hasWreckOverlayShadow = true;
              break;
            }
          }
        }
        drawBossOverlay(ctx, overlay, 'shadow', pool, shadowPool, atlas, wx, wy);
        drawBossOverlay(ctx, overlay, 'under', pool, shadowPool, atlas, wx, wy);
        for (let i = 0; i < spec.animatedLayers.length; i++) {
          const anim = spec.animatedLayers[i]!;
          if (anim.placement === 'over_hull' || anim.frames.length === 0) continue;
          if (anim.partId && (wreck.ageTicks >= 18 || wreck.wreckedPartIds.has(anim.partId))) continue;
          const frameId = anim.frames[0]!;
          if (!atlas.has(frameId)) continue;
          let localX = anim.offsetX;
          let localY = anim.offsetY;
          if (anim.partId) {
            const boundSpec = spec.parts.find((p) => p.partId === anim.partId);
            if (boundSpec) {
              localX += boundSpec.offsetX;
              localY += boundSpec.offsetY;
            }
          }
          const ax = wreckRot !== 0 ? localX * cosWreck - localY * sinWreck : localX;
          const ay = wreckRot !== 0 ? localX * sinWreck + localY * cosWreck : localY;
          const s = place(ctx, pool, atlas, frameId, wx + ax, wy + ay);
          if (anim.mirrorX) s.scale.x = -s.scale.x;
          if (wreckRot !== 0) s.rotation = wreckRot;
          s.tint = wreckTint;
        }
        if (atlas.has(spec.hullSpriteId)) {
          const hx = wreckRot !== 0 ? spec.hullOffsetX * cosWreck - spec.hullOffsetY * sinWreck : spec.hullOffsetX;
          const hy = wreckRot !== 0 ? spec.hullOffsetX * sinWreck + spec.hullOffsetY * cosWreck : spec.hullOffsetY;
          const hull = place(ctx, pool, atlas, spec.hullSpriteId, wx + hx, wy + hy);
          if (wreckRot !== 0) hull.rotation = wreckRot;
          hull.tint = wreckTint;
        }
        for (let i = 0; i < spec.shadowParts.length; i++) {
          const sp = spec.shadowParts[i]!;
          if (sp.partId && (wreck.ageTicks >= 18 || wreck.wreckedPartIds.has(sp.partId))) continue;
          if (!sp.partId && wreckRot !== 0 && hasWreckOverlayShadow) continue;
          const t = shadowTexture(ctx, sp.spriteId);
          if (!t) continue;
          const sh = shadowPool.next(t);
          const sc = RENDER_SCALE / spritePixelScale(ctx, sp.spriteId);
          const entry = atlas.has(sp.spriteId) ? atlas.entry(sp.spriteId) : null;
          sh.anchor.set(entry?.anchorX ?? 0.5, entry?.anchorY ?? 0.5);
          sh.scale.set(sp.mirrorX ? -sc : sc, sc);
          const ox = wreckRot !== 0 ? sp.offsetX * cosWreck - sp.offsetY * sinWreck : sp.offsetX;
          const oy = wreckRot !== 0 ? sp.offsetX * sinWreck + sp.offsetY * cosWreck : sp.offsetY;
          if (wreckRot !== 0) sh.rotation = wreckRot;
          sh.position.set(
            Math.round((wx + ox + (sp.shadowDx ?? shadowDx)) * RENDER_SCALE),
            Math.round((wy + oy + (sp.shadowDy ?? shadowDy)) * RENDER_SCALE),
          );
          sh.tint = 0x000000;
          sh.alpha = AIR_SHADOW_ALPHA * (sp.alphaScale ?? 0.8);
        }
        for (let i = 0; i < spec.scarLayers.length; i++) {
          const scar = spec.scarLayers[i]!;
          const scarId = scar.tierSprites[2];
          if (!atlas.has(scarId)) continue;
          const scx = wreckRot !== 0 ? scar.offsetX * cosWreck - scar.offsetY * sinWreck : scar.offsetX;
          const scy = wreckRot !== 0 ? scar.offsetX * sinWreck + scar.offsetY * cosWreck : scar.offsetY;
          const s = place(ctx, pool, atlas, scarId, wx + scx, wy + scy);
          if (scar.mirrorX) s.scale.x = -s.scale.x;
          if (wreckRot !== 0) s.rotation = wreckRot;
          s.tint = wreckTint;
        }
        drawBossOverlay(ctx, overlay, 'over', pool, shadowPool, atlas, wx, wy);
        for (let i = 0; i < spec.parts.length; i++) {
          const partSpec = spec.parts[i]!;
          const isWrecked = wreck.ageTicks >= 18 || wreck.wreckedPartIds.has(partSpec.partId);
          if (isWrecked && partSpec.hideWhenWrecked) continue;
          const partSpriteId = isWrecked ? partSpec.wreckedSpriteId : ctx.bossPartFrames.get(partSpec.partId) ?? partSpec.liveSpriteId;
          if (!atlas.has(partSpriteId)) continue;
          const pose = hasPoses ? bossPartOffset(ctx, partSpec.partId, wreckAng1024, wreckV8) : undefined;
          const px = pose?.dx ?? (partSpec.offsetX * cosWreck - partSpec.offsetY * sinWreck);
          const py = pose?.dy ?? (partSpec.offsetX * sinWreck + partSpec.offsetY * cosWreck);
          const partSprite = place(ctx, pool, atlas, partSpriteId, wx + px, wy + py);
          const partRot = pose ? pose.rot : wreckRot;
          if (partRot !== 0) partSprite.rotation = partRot;
          partSprite.tint = wreckTint;
        }
        for (let c = 0; c < spec.cores.length; c++) {
          const coreSpec = spec.cores[c]!;
          if (!atlas.has(coreSpec.exposedSpriteId)) continue;
          const pose = hasPoses ? bossPartOffset(ctx, coreSpec.corePartId, wreckAng1024, wreckV8) : undefined;
          const cx = pose?.dx ?? (coreSpec.offsetX * cosWreck - coreSpec.offsetY * sinWreck);
          const cy = pose?.dy ?? (coreSpec.offsetX * sinWreck + coreSpec.offsetY * cosWreck);
          const core = place(ctx, pool, atlas, coreSpec.exposedSpriteId, wx + cx, wy + cy);
          if (wreckRot !== 0) core.rotation = wreckRot;
          core.tint = wreckTint;
          core.alpha = 0.9;
        }
        drawBossOverlay(ctx, overlay, 'top', pool, shadowPool, atlas, wx, wy);
      } else if (atlas.has(spec.splitHulkSpriteId)) {
        // Baked 2× split blackened hulk drifting downward & splitting apart across ticks 82..154 (fading to 0 by age 155)
        const hulkAlpha = Math.max(0, Math.min(1, wreck.splitHulkAlpha));
        // v0.8 b3: `hulkWhole` specs keep their render-only overlay through the sinking pass (oil, fires, foam).
        const hulkOverlay = spec.hulkWhole ? collectBossOverlay(ctx, spec, world.tick, world.tick + alpha, 0, 3, 0, wreck.ageTicks, wx, wy, wreckV8) : null; // b9: + wy
        if (hulkOverlay) {
          drawBossOverlay(ctx, hulkOverlay, 'shadow', pool, shadowPool, atlas, wx, wy);
          drawBossOverlay(ctx, hulkOverlay, 'under', pool, shadowPool, atlas, wx, wy);
        }
        if (hulkAlpha > 0) {
          const hulkEntry = atlas.entry(spec.splitHulkSpriteId);
          const hulkScale = RENDER_SCALE / spritePixelScale(ctx, spec.splitHulkSpriteId);
          const halfLogicalW = (hulkEntry.width / spritePixelScale(ctx, spec.splitHulkSpriteId)) / 2;
          const hx = wreckRot !== 0 ? spec.hullOffsetX * cosWreck - spec.hullOffsetY * sinWreck : spec.hullOffsetX;
          const hy = wreckRot !== 0 ? spec.hullOffsetX * sinWreck + spec.hullOffsetY * cosWreck : spec.hullOffsetY;
          const hullX = wx + hx;
          const hullY = wy + hy;
          const [leftX, rightX] = bossSplitHalfPositions(hullX, wreck.splitGapPx, halfLogicalW);
          const ry = Math.round(hullY * RENDER_SCALE);
          const shadowOffX = Math.round(shadowDx * RENDER_SCALE);
          const shadowOffY = Math.round(shadowDy * RENDER_SCALE);
          if (ctx.bossHulkLeftTex && ctx.bossHulkRightTex) {
            const ldx = leftX - hullX;
            const rdx = rightX - hullX;
            const leftHalf = pool.next(ctx.bossHulkLeftTex);
            leftHalf.anchor.set(0.5, 0.5);
            leftHalf.scale.set(hulkScale, hulkScale);
            leftHalf.position.set(
              Math.round((hullX + ldx * cosWreck) * RENDER_SCALE),
              Math.round((hullY + ldx * sinWreck) * RENDER_SCALE),
            );
            if (wreckRot !== 0) leftHalf.rotation = wreckRot;
            leftHalf.alpha = hulkAlpha;
            if (!spec.hulkOverlayOwnsShadow && ctx.bossHulkLeftShadowTex) {
              const leftSh = shadowPool.next(ctx.bossHulkLeftShadowTex);
              leftSh.anchor.set(0.5, 0.5);
              leftSh.scale.set(hulkScale, hulkScale);
              leftSh.position.set(leftHalf.position.x + shadowOffX, leftHalf.position.y + shadowOffY);
              if (wreckRot !== 0) leftSh.rotation = wreckRot;
              leftSh.tint = 0x000000;
              leftSh.alpha = AIR_SHADOW_ALPHA * 0.78 * hulkAlpha;
            }

            const rightHalf = pool.next(ctx.bossHulkRightTex);
            rightHalf.anchor.set(0.5, 0.5);
            rightHalf.scale.set(hulkScale, hulkScale);
            rightHalf.position.set(
              Math.round((hullX + rdx * cosWreck) * RENDER_SCALE),
              Math.round((hullY + rdx * sinWreck) * RENDER_SCALE),
            );
            if (wreckRot !== 0) rightHalf.rotation = wreckRot;
            rightHalf.alpha = hulkAlpha;
            if (!spec.hulkOverlayOwnsShadow && ctx.bossHulkRightShadowTex) {
              const rightSh = shadowPool.next(ctx.bossHulkRightShadowTex);
              rightSh.anchor.set(0.5, 0.5);
              rightSh.scale.set(hulkScale, hulkScale);
              rightSh.position.set(rightHalf.position.x + shadowOffX, rightHalf.position.y + shadowOffY);
              if (wreckRot !== 0) rightSh.rotation = wreckRot;
              rightSh.tint = 0x000000;
              rightSh.alpha = AIR_SHADOW_ALPHA * 0.78 * hulkAlpha;
            }
          } else {
            const hulk = place(ctx, pool, atlas, spec.splitHulkSpriteId, hullX, hullY);
            if (wreckRot !== 0) hulk.rotation = wreckRot;
            hulk.alpha = hulkAlpha;
            if (!spec.hulkOverlayOwnsShadow) {
              placeShadow(ctx, shadowPool, spec.splitHulkSpriteId, hulk, shadowDx, shadowDy, 0.78 * hulkAlpha);
            }
          }
          if (hulkOverlay) {
            drawBossOverlay(ctx, hulkOverlay, 'over', pool, shadowPool, atlas, wx, wy);
            drawBossOverlay(ctx, hulkOverlay, 'top', pool, shadowPool, atlas, wx, wy);
          }
          // Subtle cooling molten slag embers pulsing down the torn central chasm (attenuated by hulkAlpha)
          const rx = Math.round(hullX * RENDER_SCALE);
          const cool = Math.max(0.15, 1 - (wreck.ageTicks - 82) / 45) * hulkAlpha;
          const pulse = 0.65 + 0.35 * Math.sin((ctx.vfx.vfxTick * Math.PI) / 6);
          dmg.circle(rx, ry - 4, 8).fill({ color: V03_LIVING.huskEmber, alpha: 0.48 * cool * pulse });
          dmg.circle(rx - 4, ry + 14, 5).fill({ color: V03_LIVING.huskEmber, alpha: 0.38 * cool });
        }
      }
    }
  }

  ctx.bossPool.end();
  ctx.airBossPool.end();
  ctx.airBossFlashPool.end();
  ctx.drawThermalFlak(world, motion, atlas);
}

/** Overlay-hook state bound to one renderer: closures read live boss parts, poses and trails through its scratch fields. */
export function createBossOverlayState(ctx: PixiRenderer): BossOverlayState {
  return {
    setPartFrame: (id, frame) => ctx.bossPartFrames.set(id, frame),
    time: 0, tick: 0, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 0,
    partAlive: (id) => ctx.bossPartsScratch.has(id),
    partInfo: (id) => b7PartInfo(ctx, id), // b7
    bossVx: () => (ctx.b7Boss.live ? ctx.b7Boss.vx / FX_SCALE : 0), // b7
    partShutterOpen: (id) => ctx.bossPartsScratch.get(id)?.shutterOpen ?? false, // b8
    partHoldingMine: (id) => (ctx.bossPartsScratch.get(id)?.grabHeldBulletUid ?? -1) >= 0,
    // b9: live part poses for per-craft overlays (C9 hovercraft trio); `bossOverlayOriginFx` is the boss origin (fx).
    y: 0,
    partPose: (id, out) => {
      const en = ctx.bossPartsScratch.get(id);
      if (!en) return false;
      out.dx = (en.x - ctx.bossOverlayOriginFx[0]) / FX_SCALE;
      out.dy = (en.y - ctx.bossOverlayOriginFx[1]) / FX_SCALE;
      out.hpSub = en.hpSub;
      return true;
    },
    lastPartOffset: (id) => {
      const cached = bossPartOffset(ctx, id, ctx.v8BossOverlayRead?.bodyAng1024?.[0] ?? 0, ctx.v8BossOverlayRead);
      return cached ? [cached.dx, cached.dy] : null;
    },
    partAngle1024: (id) =>
      (ctx.bossPartsScratch.get(id) as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined)?.poseAngle1024 ?? 0,
    partPresence: (id) =>
      (ctx.bossPartsScratch.get(id) as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined)?.bossPresence ?? 0,
    formIndex: 0,
    formCount: 1,
    phaseTicks: 0,
    duelState: 0,
    bodyPose: (bodyIndex) => resolveBodyPose(ctx, ctx.v8BossOverlayRead, bodyIndex),
    trailPose: (sampleOffset, out) => {
      const b = ctx.v8BossOverlayRead;
      if (!b || !b.trailXFx || !b.trailYFx) return false;
      const n = Math.min(b.trailXFx.length, b.trailYFx.length);
      if (n <= 0 || !Number.isFinite(sampleOffset)) return false;
      const k = Math.trunc(sampleOffset);
      if (k < 0 || k >= n) return false;
      const head = (((b.trailHead ?? 0) % n) + n) % n;
      const idx = (((head - k) % n) + n) % n;
      out[0] = (b.trailXFx[idx]! - ctx.bossOverlayOriginFx[0]) / FX_SCALE;
      out[1] = (b.trailYFx[idx]! - ctx.bossOverlayOriginFx[1]) / FX_SCALE;
      return true;
    },
  };
}
