/**
 * Combat passes: L5 hazards, FX, pickups, Overhaul and Module cues, then L6 enemy bullets, beams and telegraphs.
 */
import { type Graphics, Texture } from 'pixi.js';
import { BOSSES } from '@content/bosses';
import { RENDER_SCALE } from '@content/display';
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import { FUSE_MODE } from '@content/v07SimTypes';
import { FX_SCALE } from '@sim/constants';
import { fxWithinRadius, scaleBps } from '@sim/math/fixed';
import { trophyBoonMagnitude } from '@sim/state/pilotStats';
import {
  SLOW_FIELD_MIN_SCALE_BPS, enemyIntangible, enemyJammedAt, enemyMarkedByAt, nextLiveBullet, slowFieldScaleAt,
} from '@sim/state/poolQueries';
import type { EnemyBulletSlot, EnemySlot, HazardSlot, PickupKind } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { getBossVisualSpec } from '../bossVisuals';
import { V8_C1_ENEMY_ID } from '../bossVisualsClassic/c1MiniBoss';
import {
  drawBeamEdges, drawDamageZone, drawSearchlightCone, drawShieldRelayLink, drawStageHazard,
  isPointInsideSearchlightCone, isV8StageHazardKind, resolveSolidWallRectPx,
} from '../hazardCues';
import { drawModuleFx } from '../moduleFx';
import { isLiveFuse, isOrbiter, isPlantedAnchor } from '../overhaulVisuals';
import { setFireRingTrack } from '../overhauls/flamer';
import { drawJamSparks, drawMarkReticle, drawSlowedBulletUnderlay } from '../overhauls/index';
import { ENEMY_BULLET, FX, PLAYFIELD_H, PLAYFIELD_W, V04_PRESENTATION, WEAPON } from '../palette';
import { type V8EnemyPartRead, computeCapsuleBeamEndpoints } from '../simGeometry';
import type { SpriteAtlas } from '../sprites/atlas';
import { V8_FIRE_IDS, V8_ORDNANCE_IDS, V8_SHOCKWAVE_IDS } from '../sprites/bakery/v8Fx';
import { planeSpriteId } from '../sprites/bakery/weaponPlanes';
import type { SpriteId } from '../sprites/proceduralBakery';
import { v8SeekerTrailSpriteId } from '../v8BeamSeeker';
import { x2V8AnchorSpriteId } from '../v8OverhaulFx';
import {
  ORDNANCE_OUTLINE_ALPHA, ORDNANCE_OUTLINE_OFFSETS, RUNTIME_COLORS, type RingFx, VfxSystem, enemyDamageTier,
} from '../vfx';
import {
  AIR_SHADOW_ALPHA, ANCHOR_COLORS, ENEMY_SPRITES, MISSING_SPRITE_PLACEHOLDER_ID, QUARTER_TURN, TWO_PI, faceVelocity,
  fx, interpBossCoord, interpEnemyX, interpEnemyY, isDrawnPilot, pilotPoses, positionAlpha, quantize16,
  resolveAvailableEnemySprite,
} from './renderHelpers';
import {
  clearGraphicsIfNonEmpty, gfxFill, gfxStroke, gfxStrokeRound, place, placeDir, safeAtlasEntry, shadowTexture,
  spritePixelScale, textTexture,
} from './spritePool';
import type { PixiRenderer } from '../renderer';

const CHAKRAM_TRAIL_FILL = { color: 0, alpha: 0.62 };

/** Deterministic 4-frame enemy bullet strobe phase driven strictly by interpolated sim time (never `performance.now()`). */
export const ENEMY_BULLET_ANIM_TICKS_PER_FRAME = 3;
export const MEDIUM_ORB_RADIUS_FX = 512;

export function enemyBulletAnimFrame(worldTick: number, alpha: number, reducedFlash: boolean): 0 | 1 | 2 | 3 {
  if (reducedFlash) return 0;
  const simTime = Math.max(0, worldTick + alpha);
  return (Math.floor(simTime / ENEMY_BULLET_ANIM_TICKS_PER_FRAME) & 3) as 0 | 1 | 2 | 3;
}

export function enemyBulletSpriteId(
  shape: EnemyBulletSlot['shape'],
  radiusFx: number,
  highContrast: boolean,
  frame: 0 | 1 | 2 | 3,
): SpriteId {
  const key = shape === 'orb' && radiusFx >= MEDIUM_ORB_RADIUS_FX ? 'med' : shape;
  return BULLET_SPRITES[key][highContrast ? 1 : 0][frame];
}

const PICKUP_SPRITES: Readonly<Record<PickupKind, SpriteId>> = {
  power: 'pickup_p',
  medal: 'pickup_medal',
  bomb: 'pickup_bomb',
  retrofit_crate: 'pickup_blueprint',
  medal_cache: 'pickup_medal',
  // Refit v2 Salvage Rig cell: the P icon frame, tinted cyan and shrunk at draw time, until its bespoke sprite lands.
  shield_cell: 'pickup_p',
};

type BulletVisualKey = EnemyBulletSlot['shape'] | 'med';
type BulletFrameTuple = readonly [SpriteId, SpriteId, SpriteId, SpriteId];

const BULLET_SPRITES = {
  orb: [
    ['bullet_enemy_orb', 'bullet_enemy_orb_1', 'bullet_enemy_orb_2', 'bullet_enemy_orb_3'],
    ['bullet_enemy_orb_hc', 'bullet_enemy_orb_hc_1', 'bullet_enemy_orb_hc_2', 'bullet_enemy_orb_hc_3'],
  ],
  med: [
    ['bullet_enemy_med', 'bullet_enemy_med_1', 'bullet_enemy_med_2', 'bullet_enemy_med_3'],
    ['bullet_enemy_med_hc', 'bullet_enemy_med_hc_1', 'bullet_enemy_med_hc_2', 'bullet_enemy_med_hc_3'],
  ],
  diamond: [
    ['bullet_enemy_diamond', 'bullet_enemy_diamond_1', 'bullet_enemy_diamond_2', 'bullet_enemy_diamond_3'],
    ['bullet_enemy_diamond_hc', 'bullet_enemy_diamond_hc_1', 'bullet_enemy_diamond_hc_2', 'bullet_enemy_diamond_hc_3'],
  ],
  needle: [
    ['bullet_enemy_needle', 'bullet_enemy_needle_1', 'bullet_enemy_needle_2', 'bullet_enemy_needle_3'],
    ['bullet_enemy_needle_hc', 'bullet_enemy_needle_hc_1', 'bullet_enemy_needle_hc_2', 'bullet_enemy_needle_hc_3'],
  ],
} as const satisfies Record<BulletVisualKey, readonly [BulletFrameTuple, BulletFrameTuple]>;

/** N2 anchor hazards never exceed 40% alpha on L5 (keeps the L4 player-fire budget untouched). */
const ANCHOR_MAX_ALPHA = 0.4;

/** Thermal flak ring radii (logical px). */
export const FLAK_WARNING_RING_R = 38;
export const FLAK_BURN_RING_R = 24;
/** Attack-timer countdown threshold (ticks) that renders L6a_Telegraphs. */
export const TELEGRAPH_WINDOW_TICKS = 12;

const SOLID_WALL_SLAB_ID = 'v8b_s9_blast_wall_slab' as SpriteId;
const SOLID_WALL_SHADOW_ID = 'v8b_s9_blast_wall_shadow' as SpriteId;
const SOLID_WALL_SHADOW_OFFSET_X = 6;
const SOLID_WALL_SHADOW_OFFSET_Y = 8;

// Read-only mirror of stageMechanics.trophyThermalSlowBpsAt. Render cannot import sim systems.
function insideThermalZone(h: Readonly<HazardSlot>, x: number, y: number, pad = 0): boolean {
  return h.shape === 'rect'
    ? Math.abs(x - h.x) <= h.halfWFx + pad && Math.abs(y - h.y) <= h.halfHFx + pad
    : fxWithinRadius(x, y, h.x, h.y, h.radiusFx + pad);
}

function collectThermalZones(world: Readonly<WorldState>, zones: HazardSlot[], scales: number[]): void {
  zones.length = scales.length = 0;
  const kiln = CONTENT_REGISTRY.trophyBoons.trophy_kiln_heart;
  for (const p of world.players) {
    if (!p.active) continue;
    const value = trophyBoonMagnitude(p, kiln.bit, kiln);
    if (!value) continue;
    for (const h of world.pools.hazards) {
      if (!h.active || h.telegraphTicks > 0) continue;
      const own = h.kind === 'napalm' || h.kind === 'shatter_pulse';
      const slag = h.kind === 'slag_pool' || h.kind === 'slag_jet';
      if (own ? h.pilot !== p.pilot : !slag || !insideThermalZone(h, p.x, p.y, 96 * FX_SCALE)) continue;
      zones.push(h);
      scales.push(Math.max(SLOW_FIELD_MIN_SCALE_BPS, value));
    }
  }
}

const NO_SLOW_FIELDS: Readonly<WorldState>['slowFields'] = [];
/**
 * Boss thermal flak warning / burn ring, centred on the SAME interpolated, pixel-snapped
 * boss anchor as the hull (the sim keeps `hazardOriginX/Y` synced to the boss), and drawn
 * on shaken `L5` so screen shake can never decouple the ring from the boss.
 */
export function drawThermalFlak(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas | null = ctx.atlas): void {
  const g = ctx.flakGraphics;
  clearGraphicsIfNonEmpty(g);
  clearGraphicsIfNonEmpty(ctx.searchlightGraphics);
  ctx.hazardWallPool.begin();
  const useSolidWallSprite = atlas !== null && atlas.has(SOLID_WALL_SLAB_ID);
  const boss = world.boss;
  const pulse = ctx.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 14);

  // 1. Boss point-blank thermal flak ring
  if (boss.active && (boss.hazardState === 'warning' || boss.hazardState === 'burning')) {
    const bossDef = boss.bossId !== null ? BOSSES[boss.bossId] : undefined;
    if (!bossDef || bossDef.pointBlankHazard !== null) {
      const warningRadiusPx = bossDef?.pointBlankHazard ? fx(bossDef.pointBlankHazard.warningRadiusFx) : FLAK_WARNING_RING_R;
      const burnRadiusPx = bossDef?.pointBlankHazard ? fx(bossDef.pointBlankHazard.burnRadiusFx) : FLAK_BURN_RING_R;
      const hx = interpBossCoord(boss.x, boss.vx, alpha) * RENDER_SCALE;
      const hy = interpBossCoord(boss.y, boss.vy, alpha) * RENDER_SCALE;
      if (boss.hazardState === 'warning') {
        const hot = !ctx.settings.reducedFlash && ((world.tick >> 2) & 1) === 0;
        g.circle(hx, hy, warningRadiusPx * RENDER_SCALE).stroke(
          gfxStroke(2 * RENDER_SCALE, hot ? RUNTIME_COLORS.flakWarningHi.color : RUNTIME_COLORS.flakWarning.color, 0.9),
        );
      } else {
        g.circle(hx, hy, burnRadiusPx * RENDER_SCALE).fill(gfxFill(RUNTIME_COLORS.flakBurn.color, 0.16));
        g.circle(hx, hy, burnRadiusPx * RENDER_SCALE).stroke(gfxStroke(2 * RENDER_SCALE, RUNTIME_COLORS.flakBurn.color, 0.85));
      }
    }
  }

  // 2. v0.4 Boss Hazard Renderers (`mortar_zone`, `slag_pool`, `cryo_zone`) on shaken L5 (under L6 bullets!)
  const reducedMotion = ctx.settings.screenShake !== 'full';
  ctx.slagFragments.draw(g, world.tick, reducedMotion);
  ctx.solidWallScratch.length = 0;
  for (const h of world.pools.hazards) {
    if (h.active && h.kind === 'solid_wall' && h.telegraphTicks <= 0) {
      ctx.solidWallScratch.push(h);
    }
  }
  const hazards = world.pools.hazards;
  for (let hIdx = 0; hIdx < hazards.length; hIdx++) {
    const h = hazards[hIdx]!;
    if (!h.active) continue;
    if (h.kind === 'mortar_zone' || h.kind === 'slag_pool') {
      drawDamageZone(g, h, pulse, reducedMotion);
    } else if (h.kind === 'cryo_zone') {
      const hx = Math.round(fx(h.x) * RENDER_SCALE);
      const hy = Math.round(fx(h.y) * RENDER_SCALE);
      const rPx = Math.max(8, fx(h.radiusFx)) * RENDER_SCALE;
      // Unified 1 px frost perimeter (no inner ring, no crossing arcs over the player)
      const steps = 48;
      const stepAng = TWO_PI / steps;
      if (h.telegraphTicks > 0) {
        const teleAlpha = 0.42 + 0.14 * pulse;
        for (let i = 0; i < steps; i += 2) {
          const a0 = i * stepAng;
          const a1 = (i + 1) * stepAng;
          const am = a0 + stepAng * 0.5;
          const mx = hx + Math.cos(am) * rPx;
          const my = hy + Math.sin(am) * rPx;
          let covered = false;
          for (let j = 0; j < hazards.length; j++) {
            const o = hazards[j]!;
            if (!o.active || o.kind !== 'cryo_zone' || o === h) continue;
            if (o.telegraphTicks > 0 && j > hIdx) continue;
            const ox = Math.round(fx(o.x) * RENDER_SCALE);
            const oy = Math.round(fx(o.y) * RENDER_SCALE);
            const or = Math.max(8, fx(o.radiusFx)) * RENDER_SCALE - 0.5;
            const dx = mx - ox;
            const dy = my - oy;
            if (dx * dx + dy * dy < or * or) {
              covered = true;
              break;
            }
          }
          if (covered) continue;
          g.moveTo(hx + Math.cos(a0) * rPx, hy + Math.sin(a0) * rPx)
            .lineTo(hx + Math.cos(a1) * rPx, hy + Math.sin(a1) * rPx);
        }
        g.stroke(gfxStroke(RENDER_SCALE, RUNTIME_COLORS.cryoRing.color, teleAlpha));
      } else {
        const fade = Math.min(1, h.remainingTicks / Math.max(1, Math.min(24, h.maxTicks)));
        g.circle(hx, hy, rPx).fill(gfxFill(RUNTIME_COLORS.cryoFill.color, 0.08 * fade));
        for (let i = 0; i < steps; i++) {
          const a0 = i * stepAng;
          const a1 = (i + 1) * stepAng;
          const am = a0 + stepAng * 0.5;
          const mx = hx + Math.cos(am) * rPx;
          const my = hy + Math.sin(am) * rPx;
          let covered = false;
          for (let j = 0; j < hazards.length; j++) {
            const o = hazards[j]!;
            if (!o.active || o.kind !== 'cryo_zone' || o.telegraphTicks > 0 || o === h) continue;
            const ox = Math.round(fx(o.x) * RENDER_SCALE);
            const oy = Math.round(fx(o.y) * RENDER_SCALE);
            const or = Math.max(8, fx(o.radiusFx)) * RENDER_SCALE;
            const dx = mx - ox;
            const dy = my - oy;
            const d2 = dx * dx + dy * dy;
            const rLim = or - (j < hIdx ? -0.5 : 0.5);
            if (d2 < rLim * rLim) {
              covered = true;
              break;
            }
          }
          if (covered) continue;
          g.moveTo(hx + Math.cos(a0) * rPx, hy + Math.sin(a0) * rPx)
            .lineTo(hx + Math.cos(a1) * rPx, hy + Math.sin(a1) * rPx);
        }
        g.stroke(gfxStroke(RENDER_SCALE, RUNTIME_COLORS.cryoRing.color, 0.62 * fade));
      }
    } else if (h.kind === 'searchlight_cone') {
      let lockTicks = 30;
      if (h.ownerUid >= 0) {
        for (const en of world.pools.enemies) {
          if (en.active && en.uid === h.ownerUid) {
            const def = en.enemyId ? CONTENT_REGISTRY.enemies[en.enemyId] : undefined;
            if (def?.searchlight) lockTicks = Math.max(1, def.searchlight.lockTicks);
            break;
          }
        }
      }
      let lockProgressBps = 0;
      const spotTicksArr = world.stageMech.searchlightSpotTicks;
      for (const p of world.players) {
        if (!isDrawnPilot(p) || !isPointInsideSearchlightCone(h, p.x, p.y)) continue;
        const spotTicks = spotTicksArr[p.pilot] ?? 0;
        if (spotTicks > 0) {
          const bps = Math.min(10_000, Math.round((spotTicks / lockTicks) * 10_000));
          if (bps > lockProgressBps) lockProgressBps = bps;
        }
      }
      drawSearchlightCone(
        ctx.searchlightGraphics,
        h,
        world.tick,
        ctx.settings.reducedFlash,
        lockProgressBps,
        ctx.solidWallScratch,
      );
    } else if (isV8StageHazardKind(h.kind)) {
      drawStageHazard(g, h, world.tick, pulse, reducedMotion, ctx.settings.reducedFlash, useSolidWallSprite);
    }
  }

  // 2a. S9 Sliding Blast-Walls (`solid_wall`): composite NB3 shadow + slab sprites cleanly over L5_flak rails (strictly below L6_EnemyBullets).
  if (useSolidWallSprite && atlas && ctx.solidWallScratch.length > 0) {
    const slabEntry = atlas.entry(SOLID_WALL_SLAB_ID);
    const hasWallShadow = atlas.has(SOLID_WALL_SHADOW_ID);
    const shadowEntry = hasWallShadow ? atlas.entry(SOLID_WALL_SHADOW_ID) : slabEntry;
    const shadowTex = hasWallShadow
      ? (shadowTexture(ctx, SOLID_WALL_SHADOW_ID) ?? shadowEntry.texture)
      : shadowTexture(ctx, SOLID_WALL_SLAB_ID);
    if (shadowTex) {
      const shW = Math.max(1, shadowEntry.width);
      const shH = Math.max(1, shadowEntry.height);
      for (let i = 0; i < ctx.solidWallScratch.length; i++) {
        const rect = resolveSolidWallRectPx(ctx.solidWallScratch[i]!);
        ctx.wallRects[i] = rect;
        const sh = ctx.hazardWallPool.next(shadowTex);
        sh.anchor.set(shadowEntry.anchorX, shadowEntry.anchorY);
        sh.scale.set(rect.widthPx / shW, rect.heightPx / shH);
        sh.position.set(
          rect.cx + SOLID_WALL_SHADOW_OFFSET_X * RENDER_SCALE,
          rect.cy + SOLID_WALL_SHADOW_OFFSET_Y * RENDER_SCALE,
        );
        sh.tint = 0x000000;
        sh.alpha = AIR_SHADOW_ALPHA * 0.85;
      }
    }
    const slabW = Math.max(1, slabEntry.width);
    const slabH = Math.max(1, slabEntry.height);
    for (let i = 0; i < ctx.solidWallScratch.length; i++) {
      const rect = shadowTex ? ctx.wallRects[i]! : resolveSolidWallRectPx(ctx.solidWallScratch[i]!);
      const slab = ctx.hazardWallPool.next(slabEntry.texture);
      slab.anchor.set(slabEntry.anchorX, slabEntry.anchorY);
      slab.scale.set(rect.widthPx / slabW, rect.heightPx / slabH);
      slab.position.set(rect.cx, rect.cy);
    }
  }
  ctx.hazardWallPool.end();

  // 2b. Core V2 Shield Relay links (thin cyan/gold energy tether from projector `shieldedByUid` to shielded ally + hex aura)
  const enemiesForShield = world.pools.enemies;
  const scrollSpeedFx = world.timeline.scrollSpeedFx;
  for (let i = 0; i < enemiesForShield.length; i++) {
    const en = enemiesForShield[i]!;
    if (!en.active || en.hpSub <= 0) continue;
    const projUid = (en as Readonly<EnemySlot> & V8EnemyPartRead).shieldedByUid;
    if (projUid === undefined || projUid < 0) continue;
    const tMotion = ctx.enemyMotion.sample(en, world.tick);
    const tx = interpEnemyX(en, alpha, tMotion);
    const ty = interpEnemyY(en, scrollSpeedFx, alpha, tMotion);
    let proj: Readonly<EnemySlot> | null = null;
    for (let j = 0; j < enemiesForShield.length; j++) {
      const cand = enemiesForShield[j]!;
      if (cand.active && cand.hpSub > 0 && cand.uid === projUid) {
        proj = cand;
        break;
      }
    }
    if (proj) {
      const pMotion = ctx.enemyMotion.sample(proj, world.tick);
      const px = interpEnemyX(proj, alpha, pMotion);
      const py = interpEnemyY(proj, scrollSpeedFx, alpha, pMotion);
      drawShieldRelayLink(g, px, py, tx, ty, fx(en.radiusFx) || 10, ctx.vfx.vfxTick, ctx.settings.reducedFlash, true);
    } else {
      drawShieldRelayLink(g, tx, ty, tx, ty, fx(en.radiusFx) || 10, ctx.vfx.vfxTick, ctx.settings.reducedFlash, false);
    }
  }

  // Each live boss tether edge has its own L5 halo, including telegraphs.
  if (boss.active) {
    const bullets = world.pools.enemyBullets;
    for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
      const tetherBullet = bullets[i]!;
      if (tetherBullet.secondarySourceEnemyUid < 0) continue;
      let c0: Readonly<EnemySlot> | null = null;
      let c1: Readonly<EnemySlot> | null = null;
      for (const en of world.pools.enemies) {
        if (!en.active || en.hpSub <= 0) continue;
        if (en.uid === tetherBullet.sourceEnemyUid) c0 = en;
        else if (en.uid === tetherBullet.secondarySourceEnemyUid) c1 = en;
      }
      if (c0 && c1) {
        const isTelegraph = tetherBullet.telegraphTicks > 0;
        const x0 = Math.round(fx(c0.x) * RENDER_SCALE);
        const y0 = Math.round(fx(c0.y) * RENDER_SCALE);
        const x1 = Math.round(fx(c1.x) * RENDER_SCALE);
        const y1 = Math.round(fx(c1.y) * RENDER_SCALE);
        g.moveTo(x0, y0).lineTo(x1, y1).stroke(
          gfxStrokeRound(
            (isTelegraph ? 2.5 + pulse : 5 + 2 * pulse) * RENDER_SCALE,
            RUNTIME_COLORS.tetherOuter.color,
            isTelegraph ? 0.14 + 0.1 * pulse : 0.28 + 0.18 * pulse,
          ),
        );
        g.moveTo(x0, y0).lineTo(x1, y1).stroke(
          gfxStrokeRound(
            (isTelegraph ? 1 : 1.5) * RENDER_SCALE,
            RUNTIME_COLORS.tetherCore.color,
            isTelegraph ? 0.35 + 0.15 * pulse : 0.65 + 0.25 * pulse,
          ),
        );
        const tetherNodeR = (isTelegraph ? 3.5 + pulse : 6 + 2 * pulse) * RENDER_SCALE;
        g.circle(x0, y0, tetherNodeR)
          .circle(x1, y1, tetherNodeR)
          .fill(gfxFill(RUNTIME_COLORS.tetherOuter.color, isTelegraph ? 0.18 : 0.32));
      }
    }
  }
}

// L5 ───────────────────────────────────────────────────────────────
export function drawFxAndPickups(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const pool = ctx.fxPool;
  const emissivePool = ctx.fxEmissivePool;
  const g = ctx.fxGraphics;
  pool.begin();
  emissivePool.begin();
  clearGraphicsIfNonEmpty(g);

  const fxAddAlpha = ctx.settings.reducedFlash ? 0.3 : 0.78;
  const scrollPx = ctx.scrollPxScratch;
  const explosions = ctx.vfx.explosions;
  for (let i = 0; i < explosions.length; i++) {
    const e = explosions[i]!;
    const frame = VfxSystem.explosionFrame(e);
    if (!frame) continue;
    const ey = VfxSystem.explosionScreenY(e, scrollPx);
    const s = place(ctx, pool, atlas, frame, e.x, ey);
    s.scale.set(s.scale.x * e.scale, s.scale.y * e.scale);
    const entry = safeAtlasEntry(ctx, atlas, frame);
    if (entry?.emissiveTexture) {
      const glow = emissivePool.next(entry.emissiveTexture);
      glow.anchor.copyFrom(s.anchor);
      glow.position.copyFrom(s.position);
      glow.scale.copyFrom(s.scale);
      glow.alpha = fxAddAlpha;
    }
  }
  // Isolated L5 weapon impact/burn coronas (never in `vfx.explosions`, never emit explosion lights).
  const coronas = ctx.vfx.coronas;
  for (let i = 0; i < coronas.length; i++) {
    const c = coronas[i]!;
    const frame = VfxSystem.explosionFrame(c);
    if (!frame) continue;
    const cy = VfxSystem.explosionScreenY(c, scrollPx);
    const s = place(ctx, pool, atlas, frame, c.x, cy);
    s.scale.set(s.scale.x * c.scale, s.scale.y * c.scale);
    const entry = safeAtlasEntry(ctx, atlas, frame);
    if (entry?.emissiveTexture) {
      const glow = emissivePool.next(entry.emissiveTexture);
      glow.anchor.copyFrom(s.anchor);
      glow.position.copyFrom(s.position);
      glow.scale.copyFrom(s.scale);
      glow.alpha = fxAddAlpha * 0.75;
    }
  }
  // L5 trail pips (Afterburner dash streaks, returning Kinetic Chakram trails & seeker ion/vapor pips).
  const seekerTrails = ctx.vfx.seekerTrails;
  for (let i = 0; i < seekerTrails.length; i++) {
    const st = seekerTrails[i]!;
    if (!st.active) continue;
    const v8TrailId = v8SeekerTrailSpriteId(st.color, st.ageTicks, st.maxTicks);
    if (v8TrailId !== null && atlas.has(v8TrailId)) {
      const ts = place(ctx, pool, atlas, v8TrailId, st.x, st.y);
      ts.alpha = Math.min(0.56, 0.72 * (1 - st.ageTicks / Math.max(1, st.maxTicks)));
    } else {
      const life = 1 - st.ageTicks / Math.max(1, st.maxTicks);
      const rx = st.x * RENDER_SCALE;
      const ry = st.y * RENDER_SCALE;
      CHAKRAM_TRAIL_FILL.color = st.color;
      CHAKRAM_TRAIL_FILL.alpha = (ctx.settings.reducedFlash ? 0.35 : 0.62) * life;
      g.circle(rx, ry, Math.max(1, st.radius * life) * RENDER_SCALE).fill(CHAKRAM_TRAIL_FILL);
    }
  }
  // Enemy Inferno burn embers (`e.burnTicks > 0`), <25% HP flames, Beam Resonance halos, and Seeker lock brackets on L5.
  drawEnemyStatusAndLockFx(ctx, world, alpha, atlas);
  x2DrawV8Anchors(ctx, world, atlas);
  drawOverhaulPrimitives(ctx, world, alpha);
  // Heavy-kill 10-tick sprite shockwave rings (5 frames × 2t)
  if (atlas.has(V8_SHOCKWAVE_IDS[0])) {
    const shockwaves = ctx.vfx.shockwaves;
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i]!;
      if (!sw.active) continue;
      const sy = sw.groundAnchored ? VfxSystem.groundAnchoredY(sw.y, sw.scrollAtSpawnPx, scrollPx) : sw.y;
      if (sy < -48 || sy > PLAYFIELD_H + 48) continue;
      const f = Math.min(4, Math.floor((sw.ageTicks / Math.max(1, sw.maxTicks)) * 5)) as 0 | 1 | 2 | 3 | 4;
      const swId = V8_SHOCKWAVE_IDS[f]!;
      const s = place(ctx, pool, atlas, swId, sw.x, sy);
      const entry = safeAtlasEntry(ctx, atlas, swId);
      if (entry?.emissiveTexture) {
        const glow = emissivePool.next(entry.emissiveTexture);
        glow.anchor.copyFrom(s.anchor);
        glow.position.copyFrom(s.position);
        glow.scale.copyFrom(s.scale);
        glow.alpha = fxAddAlpha * 0.72;
      }
    }
  }
  if (atlas.has('v8_fx_spark_sm')) {
    const sparks = ctx.vfx.sparks;
    for (let i = 0; i < sparks.length; i++) {
      const sp = sparks[i]!;
      if (!sp.active) continue;
      const sparkId: SpriteId = sp.size >= 2 ? 'v8_fx_spark_lg' : 'v8_fx_spark_sm';
      const s = place(ctx, pool, atlas, sparkId, sp.x, sp.y);
      if (sp.vx !== 0 || sp.vy !== 0) {
        s.rotation = Math.atan2(sp.vy, sp.vx) + QUARTER_TURN;
      }
      s.tint = sp.color;
      s.alpha = Math.min(1, (sp.life / sp.maxLife) * 1.8);
    }
  }
  const syScale = ctx.root.scale.y;
  pool.fitActors(syScale, 0);

  const pickups = world.pools.pickups;
  for (let i = 0; i < pickups.length; i++) {
    const pk = pickups[i]!;
    if (!pk.active) continue;
    const px = fx(pk.x - pk.vx * (1 - alpha));
    const py = fx(pk.y - pk.vy * (1 - alpha));
    const bob = ctx.vfx.powerPickupBob(pk.uid);
    let pid: SpriteId = PICKUP_SPRITES[pk.kind];
    if (pk.kind === 'medal' || pk.kind === 'medal_cache') {
      const mf = ((ctx.vfx.vfxTick >> 2) + pk.uid) % 6;
      const cand = `v8s_pickup_medal_${mf}` as SpriteId;
      if (atlas.has(cand)) pid = cand;
    } else if (pk.kind === 'power') {
      const pf = ((ctx.vfx.vfxTick >> 2) + pk.uid) & 3;
      const cand = `v8s_pickup_power_${pf}` as SpriteId;
      pid = atlas.has(cand) ? cand : ctx.vfx.powerPickupGlint(pk.uid) ? 'pickup_p_glint' : 'pickup_p';
    } else if (pk.kind === 'bomb' || pk.kind === 'retrofit_crate') {
      const base = pk.kind === 'bomb' ? 'v8s_pickup_bomb' : 'v8s_pickup_blueprint';
      const f4 = ((ctx.vfx.vfxTick >> 3) + pk.uid) & 3;
      const cand = `${base}_${f4}` as SpriteId;
      if (atlas.has(cand)) pid = cand;
    } else if (pk.kind === 'shield_cell') {
      const sf = ((ctx.vfx.vfxTick >> 3) + pk.uid) & 3;
      const cand = `v8s_pickup_fragment_${sf}` as SpriteId;
      if (atlas.has(cand)) pid = cand;
    }
    // Visibility plate: dark backing disc on bright terrain + pulsing ring on dark terrain or over player fire.
    let overlapsFire = false;
    for (let si = 0; si < ctx.shotSamples.length; si++) {
      const sm = ctx.shotSamples[si]!;
      if ((sm.alpha ?? 1) < 0.45) continue;
      if (Math.abs(px - sm.x) <= 13 && Math.abs(py + bob - sm.y) <= 18) {
        overlapsFire = true;
        break;
      }
    }
    const firstPickup = pool.count;
    if (pk.kind === 'medal') {
      if (overlapsFire && atlas.has('v8_fx_pickup_back')) {
        const bk = place(ctx, pool, atlas, 'v8_fx_pickup_back', px, py + bob);
        bk.scale.set(bk.scale.x * 0.56, bk.scale.y * 0.56);
        bk.alpha = 0.68;
        const rf = ((ctx.vfx.vfxTick >> 2) + pk.uid) & 3;
        const rg = place(ctx, pool, atlas, `v8_fx_pickup_ring_${rf}` as SpriteId, px, py + bob);
        rg.scale.set(rg.scale.x * 0.56, rg.scale.y * 0.56);
        rg.alpha = 0.48 + 0.24 * ((ctx.vfx.vfxTick >> 2) & 1);
      } else {
        const sh = place(ctx, pool, atlas, pid, px + 2, py + bob + 2);
        sh.tint = 0x000000;
        sh.alpha = 0.44;
      }
    } else if (atlas.has('v8_fx_pickup_back')) {
      place(ctx, pool, atlas, 'v8_fx_pickup_back', px, py + bob).alpha = overlapsFire ? 0.78 : 0.55;
      const rf = ((ctx.vfx.vfxTick >> 3) + pk.uid) & 3;
      place(ctx, pool, atlas, `v8_fx_pickup_ring_${rf}` as SpriteId, px, py + bob);
    }
    const icon = place(ctx, pool, atlas, pid, px, py + bob);
    if (pk.kind === 'shield_cell' && !pid.startsWith('v8s_pickup_fragment_')) {
      // Fallback when core pack fragments are absent in headless tests.
      icon.tint = RUNTIME_COLORS.salvageCell.color;
      icon.scale.set(icon.scale.x * 0.75, icon.scale.y * 0.75);
    }
    pool.fitActors(syScale, firstPickup, (py + bob) * RENDER_SCALE);
  }

  // Rescue Beacons: pulsing aura + countdown ring.
  const players = world.players;
  for (let pi = 0; pi < players.length; pi++) {
    const p = players[pi]!;
    const b = p.beacon;
    if (!b.active) continue;
    const bxLogical = fx(b.x);
    const byLogical = fx(b.y);
    const bx = Math.round(bxLogical * RENDER_SCALE);
    const by = Math.round(byLogical * RENDER_SCALE);
    const pulse = ctx.vfx.beaconPulse();
    g.circle(bx, by, (11 + Math.round(pulse * 3)) * RENDER_SCALE).stroke(
      gfxStroke(RENDER_SCALE, RUNTIME_COLORS.beaconRingDark.color, 0.35 + 0.35 * pulse),
    );
    const frac = VfxSystem.beaconFraction(b.remainingTicks);
    if (frac > 0) {
      const start = -QUARTER_TURN;
      const arcR = 14 * RENDER_SCALE;
      g.moveTo(bx + Math.cos(start) * arcR, by + Math.sin(start) * arcR)
        .arc(bx, by, arcR, start, start + frac * Math.PI * 2)
        .stroke(gfxStroke(2 * RENDER_SCALE, RUNTIME_COLORS.beaconRing.color, 0.9));
    }
    const firstBeacon = pool.count;
    place(ctx, pool, atlas, ((ctx.vfx.vfxTick >> 3) & 1) === 0 ? 'rescue_beacon_0' : 'rescue_beacon_1', bxLogical, byLogical);
    pool.fitActors(syScale, firstBeacon, byLogical * RENDER_SCALE);
  }

  // Destructible Ordnance (above player fire, ice-white warhead, never magenta/amber).
  // A dark 1 px silhouette outline (the sprite tinted dark at 4 cardinal offsets) goes down first so the light
  // gunmetal round reads over dark sea by its body and over pale ground by its contour (ordnanceContrast.test.ts).
  const enemyBullets = world.pools.enemyBullets;
  const firstBullet = nextLiveBullet(enemyBullets, 0);
  for (let bi = firstBullet; bi < enemyBullets.length; bi = nextLiveBullet(enemyBullets, bi + 1)) {
    const b = enemyBullets[bi]!;
    if (!b.active || b.ordnanceKind === 'none') continue;
    const id: SpriteId = V8_ORDNANCE_IDS[b.ordnanceKind];
    const x = fx(b.x - b.vx * (1 - alpha));
    const y = fx(b.y - b.vy * (1 - alpha));
    const moving = b.vx !== 0 || b.vy !== 0;
    const rot = b.ordnanceKind !== 'mine' && moving ? quantize16(faceVelocity(b.vx, b.vy)) : 0;
    const firstOrd = pool.count;
    for (let oi = 0; oi < ORDNANCE_OUTLINE_OFFSETS.length; oi++) {
      const off = ORDNANCE_OUTLINE_OFFSETS[oi]!;
      const o = place(ctx, pool, atlas, id, x + off[0], y + off[1]);
      o.rotation = rot;
      o.tint = RUNTIME_COLORS.ordnanceOutline.color;
      o.alpha = ORDNANCE_OUTLINE_ALPHA;
    }
    const s = place(ctx, pool, atlas, id, x, y);
    s.rotation = rot;
    // Pulsing warhead highlight at the nose (forward = sprite +y rotated); normalize height by pixelScale.
    const e = safeAtlasEntry(ctx, atlas, id);
    const logicalH = e ? e.height / spritePixelScale(ctx, atlas.has(id) ? id : MISSING_SPRITE_PLACEHOLDER_ID) : 16;
    const nose = b.ordnanceKind === 'mine' ? 0 : logicalH / 2 - 3;
    const fwd = s.rotation + QUARTER_TURN;
    const pulse = ctx.vfx.warheadPulse(b.uid);
    const w = pool.next(Texture.WHITE);
    w.anchor.set(0.5, 0.5);
    w.position.set(
      Math.round((x + Math.cos(fwd) * nose) * RENDER_SCALE),
      Math.round((y + Math.sin(fwd) * nose) * RENDER_SCALE),
    );
    w.width = 2 * RENDER_SCALE;
    w.height = 2 * RENDER_SCALE;
    w.tint = pulse > 0.75 ? RUNTIME_COLORS.warheadFlash.color : RUNTIME_COLORS.warheadPulse.color;
    w.alpha = 0.5 + 0.5 * pulse;
    pool.fitActors(syScale, firstOrd, y * RENDER_SCALE);
  }

  const rings = ctx.vfx.rings;
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i]!;
    if (!r.active) continue;
    if (r.kind === 'bomb' || r.kind === 'boss_shockwave') {
      if (r.delayTicks > 0) continue;
      const { radius, alpha: ra } = VfxSystem.ringState(r);
      const rx = Math.round(r.x * RENDER_SCALE);
      const ry = Math.round(r.y * RENDER_SCALE);
      const outerCol = r.kind === 'boss_shockwave' ? r.color : RUNTIME_COLORS.bombRingWarm.color;
      g.circle(rx, ry, radius * RENDER_SCALE).stroke(gfxStroke(3 * RENDER_SCALE, outerCol, ra * 0.65));
      g.circle(rx, ry, Math.max(1, radius - 3) * RENDER_SCALE).stroke(
        gfxStroke(RENDER_SCALE, RUNTIME_COLORS.bombRing.color, ra),
      );
    } else if (r.kind !== 'shatter') {
      drawPowerRing(ctx, r);
    }
  }

  // Power callouts (POWER +1!, LV n!, MAX POWER!, OVERCHARGE +1000!, POM OVERCHARGE!) live on L5: crisp 2× outline, never above L6 bullets.
  const firstCallout = pool.count;
  const callouts = ctx.vfx.callouts;
  for (let i = 0; i < callouts.length; i++) {
    const c = callouts[i]!;
    if (!c.active || c.layer !== 'L5_ExplosionsPickups') continue;
    const texScale: 1 | 2 = c.scale >= 2 ? 2 : 1;
    const s = pool.next(textTexture(ctx, c.text, c.color, texScale));
    const minY = world.boss.active ? 28 + Math.ceil(6 * c.scale) : 0;
    const cy = Math.max(minY, c.y); // a6 (end a6)
    s.position.set(Math.round(c.x * RENDER_SCALE), Math.round(cy * RENDER_SCALE));
    if (texScale === 1 && c.scale !== 1) {
      s.scale.set(c.scale, c.scale);
    }
    s.alpha = Math.min(1, ((c.maxTicks - c.ageTicks) / c.maxTicks) * 3);
  }
  pool.fitActors(syScale, firstCallout);
  emissivePool.fitActors(syScale);

  // Live-combat arcade banners (`sector_start`, `miniboss`, `boss_phase`, AND bullet-demoted `boss_warning`)
  // strictly on L5 (under L6 bullets!) with dedicated backdrop Graphics strictly BEFORE banner text sprites!
  clearGraphicsIfNonEmpty(ctx.l5BannerGraphics);
  ctx.l5BannerPool.begin();
  const hasLiveBullets = firstBullet < enemyBullets.length;
  const l5Banner = ctx.vfx.banners.getLayerBanner('L5_ExplosionsPickups', ctx.settings.reducedFlash, hasLiveBullets);
  if (l5Banner) {
    ctx.drawArcadeBanner(l5Banner, ctx.l5BannerGraphics, ctx.l5BannerPool);
  }
  ctx.l5BannerPool.end();
  pool.end();
  emissivePool.end();

  ctx.bombFlash.visible = ctx.vfx.bombFlashAlpha > 0;
  ctx.bombFlash.alpha = ctx.vfx.bombFlashAlpha;
}

/**
 * v0.7 Overhaul primitives on L5 (zero L4 coverage cost):
 *  - N2 `ANCHOR` hazards — Napalm Slag pools, Solar Flare anchors, Tesla Pylons (with electric arcs) and
 *    Breach Beacons — at `<= 40%` alpha with an expanding pulse ring timed to `anchorPulseTimer`.
 *  - N1 `FUSE` primaries in flight — glowing blinking fuse pips riding the shot (proximity fuses add a
 *    faint trigger ring).
 * N3 `ORBIT` satellites render as sprites in the shared L4 composite (`samplePlayerShots`).
 */
export function drawOverhaulPrimitives(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number): void {
  const g = ctx.fxGraphics;
  const reduced = ctx.settings.reducedFlash;
  const tick = ctx.vfx.vfxTick;
  const dancePoses = pilotPoses(ctx, world, alpha);
  const playerShots = world.pools.playerShots;
  for (let si = 0; si < playerShots.length; si++) {
    const s = playerShots[si]!;
    if (!s.active) continue;
    if (isPlantedAnchor(s)) {
      // `render/overhauls/chakram.ts` owns the single Slipstream Wake pass (O09-7).
      if (s.weaponId === 'wpn_chakram') continue;
      const ax = Math.round(fx(s.x) * RENDER_SCALE);
      const ay = Math.round(fx(s.y) * RENDER_SCALE);
      const r = Math.max(6, fx(s.anchorRadiusFx)) * RENDER_SCALE;
      const life = s.maxAgeTicks > 0 ? Math.min(1, s.anchorTicksRemaining / Math.min(30, s.maxAgeTicks)) : 1;
      const fade = Math.max(0.25, life);
      const [base, hot] = ANCHOR_COLORS[s.weaponId];
      // Pulse ring: expands to the full damage radius right after each pulse, then fades.
      const t = s.anchorPulseInterval > 0 ? 1 - s.anchorPulseTimer / s.anchorPulseInterval : 1;
      const ringR = r * (0.55 + 0.45 * (reduced ? 1 : 1 - t));
      g.circle(ax, ay, ringR).stroke(
        gfxStroke(RENDER_SCALE, hot, ANCHOR_MAX_ALPHA * (reduced ? 0.6 : 1 - 0.6 * t) * fade),
      );
      switch (s.weaponId) {
        case 'wpn_flame': {
          if (ctx.x2AnchorSprites) break; // x2: drawn as a v0.8 sprite
          // Napalm Slag pool: molten disc + bubbling crust ring
          g.circle(ax, ay, r).fill(gfxFill(base, 0.22 * fade));
          g.circle(ax, ay, r * 0.55).fill(gfxFill(hot, 0.16 * fade));
          break;
        }
        case 'wpn_flamer': {
          if (ctx.x2AnchorSprites) break; // x2: drawn as a v0.8 sprite
          // Solar Flare anchor: corona disc + 4 slowly rotating flare rays
          g.circle(ax, ay, r * 0.7).fill(gfxFill(base, 0.2 * fade));
          const rot = reduced ? 0 : tick * 0.05;
          for (let k = 0; k < 4; k++) {
            const ang = rot + k * QUARTER_TURN;
            g.moveTo(ax + Math.cos(ang) * r * 0.35, ay + Math.sin(ang) * r * 0.35).lineTo(ax + Math.cos(ang) * r, ay + Math.sin(ang) * r);
          }
          g.stroke(gfxStroke(RENDER_SCALE, hot, ANCHOR_MAX_ALPHA * fade));
          break;
        }
        case 'wpn_beam': {
          // Tesla Pylon: bright pylon core + 3 jagged electric arcs (deterministic cosmetic jitter)
          const core = 2 * RENDER_SCALE;
          g.rect(ax - core, ay - core, core * 2, core * 2).fill(gfxFill(hot, ANCHOR_MAX_ALPHA * fade));
          const frame = reduced ? 0 : tick >> 2;
          for (let k = 0; k < 3; k++) {
            const ang = ((s.uid * 37 + frame * 53 + k * 341) % 1024) * (TWO_PI / 1024);
            const ex = ax + Math.cos(ang) * r;
            const ey = ay + Math.sin(ang) * r;
            g.moveTo(ax, ay);
            for (let seg = 1; seg <= 3; seg++) {
              const f = seg / 4;
              const jit = (((s.uid + frame + k * 7 + seg * 13) % 5) - 2) * RENDER_SCALE;
              g.lineTo(ax + (ex - ax) * f - Math.sin(ang) * jit, ay + (ey - ay) * f + Math.cos(ang) * jit);
            }
            g.lineTo(ex, ey);
          }
          g.stroke(gfxStroke(RENDER_SCALE, base, ANCHOR_MAX_ALPHA * fade));
          break;
        }
        case 'wpn_seeker': {
          // Breach Beacon: strike crosshair + blinking centre light
          const arm = r * 0.45;
          g.moveTo(ax - r, ay).lineTo(ax - r + arm, ay).moveTo(ax + r - arm, ay).lineTo(ax + r, ay)
            .moveTo(ax, ay - r).lineTo(ax, ay - r + arm).moveTo(ax, ay + r - arm).lineTo(ax, ay + r)
            .stroke(gfxStroke(RENDER_SCALE, base, ANCHOR_MAX_ALPHA * fade));
          const blink = reduced || ((tick >> 3) & 1) === 0;
          g.circle(ax, ay, 2 * RENDER_SCALE).fill(gfxFill(hot, (blink ? ANCHOR_MAX_ALPHA : 0.18) * fade));
          break;
        }
        default: {
          g.circle(ax, ay, r).fill(gfxFill(base, 0.18 * fade));
          break;
        }
      }
    } else if (isLiveFuse(s)) {
      // N1 fuse pip (cluster munitions / MIRV / splitting orbs) riding the in-flight primary: a blinking
      // DIAMOND (never a square — squares are N2 pylons) with a short burning fuse spark trailing the shot.
      const px = Math.round(fx(s.x - s.vx * (1 - alpha)) * RENDER_SCALE);
      const py = Math.round(fx(s.y - s.vy * (1 - alpha)) * RENDER_SCALE);
      const [, hot] = ANCHOR_COLORS[s.weaponId];
      const lit = reduced || ((tick + s.uid) & 4) === 0;
      const pip = RENDER_SCALE * 1.5;
      const speed = Math.hypot(s.vx, s.vy);
      if (speed > 0) {
        const tail = 4 * RENDER_SCALE;
        g.moveTo(px, py)
          .lineTo(Math.round(px - (s.vx / speed) * tail), Math.round(py - (s.vy / speed) * tail))
          .stroke(gfxStroke(RENDER_SCALE, hot, 0.45));
      }
      g.moveTo(px, py - pip)
        .lineTo(px + pip, py)
        .lineTo(px, py + pip)
        .lineTo(px - pip, py)
        .closePath()
        .fill(gfxFill(lit ? 0xffffff : hot, lit ? 0.92 : 0.65));
      if ((s.fuseMode & FUSE_MODE.PROXY) !== 0 && s.fuseTriggerRadiusFx > 0) {
        g.circle(px, py, fx(s.fuseTriggerRadiusFx) * RENDER_SCALE).stroke(gfxStroke(RENDER_SCALE, hot, 0.16));
      }
    } else if (isOrbiter(s) && s.weaponId !== 'wpn_spread') {
      // Shrike already draws its live blade track in overhauls/spread.ts.
      const owner = world.players[s.pilot];
      if (!owner || dancePoses[s.pilot]?.hideHitboxAndRings) continue;
      if (s.weaponId === 'wpn_flamer') {
        const track = ctx.orbitTracks[s.pilot * 3 + s.pilot]!;
        if (track.radius === 0 && isDrawnPilot(owner)) {
          setFireRingTrack(track, owner, alpha);
          track.weapon = s.weaponId;
        }
        continue;
      }
      const target = s.orbitCenterPilot;
      const partner = world.players[s.pilot === 0 ? 1 : 0];
      const partnerAlive = partner.active && partner.status === 'Alive' && !dancePoses[partner.pilot]?.hideHitboxAndRings;
      const midpoint = target === 2 && partnerAlive && owner.status === 'Alive';
      const center = midpoint ? 2 : partnerAlive && target === partner.pilot ? target : s.pilot;
      if (center === 2 ? !isDrawnPilot(owner) || !isDrawnPilot(partner) : !isDrawnPilot(world.players[center]!)) continue;
      const track = ctx.orbitTracks[s.pilot * 3 + center]!;
      const p = center === 2 ? owner : world.players[center]!;
      let x = p.prevX + (p.x - p.prevX) * alpha;
      let y = p.prevY + (p.y - p.prevY) * alpha;
      if (midpoint) {
        x = (x + partner.prevX + (partner.x - partner.prevX) * alpha) / 2;
        y = (y + partner.prevY + (partner.y - partner.prevY) * alpha) / 2;
      }
      // Match the prev/current interpolation used for the actual L4 satellite.
      const dx = s.prevX + (s.x - s.prevX) * alpha - x;
      const dy = s.prevY + (s.y - s.prevY) * alpha - y;
      const radius = Math.hypot(dx, dy);
      if (radius > track.radius) {
        track.radius = radius;
        track.x = x;
        track.y = y;
        track.weapon = s.weaponId;
      }
    }
  }
  drawOrbitTracks(ctx);
}

function x2DrawV8Anchors(ctx: PixiRenderer, world: Readonly<WorldState>, atlas: SpriteAtlas): void {
  ctx.x2AnchorSprites = atlas.has('v8_fx_torch_slag_0') && atlas.has('v8_fx_flamer_solar_0');
  if (!ctx.x2AnchorSprites) return;
  const tick = ctx.settings.reducedFlash ? 0 : ctx.vfx.vfxTick;
  const playerShots = world.pools.playerShots;
  for (let i = 0; i < playerShots.length; i++) {
    const s = playerShots[i]!;
    if (!s.active || !isPlantedAnchor(s)) continue;
    const id = x2V8AnchorSpriteId(s.weaponId, s.anchorRadiusFx, tick, s.uid);
    if (id === null) continue;
    const life = s.maxAgeTicks > 0 ? Math.min(1, s.anchorTicksRemaining / Math.min(30, s.maxAgeTicks)) : 1;
    const sp = place(ctx, ctx.fxPool, atlas, id, Math.round(fx(s.x)), Math.round(fx(s.y)));
    sp.alpha = ANCHOR_MAX_ALPHA * Math.max(0.25, life);
  }
}

/** N3 dashed tracks on L5 (zero L4 cost). */
function drawOrbitTracks(ctx: PixiRenderer): void {
  const g = ctx.fxGraphics;
  const reduced = ctx.settings.reducedFlash;
  for (const track of ctx.orbitTracks) {
    if (track.radius <= 0) continue;
    const cx = Math.round(fx(track.x) * RENDER_SCALE);
    const cy = Math.round(fx(track.y) * RENDER_SCALE);
    const r = fx(track.radius) * RENDER_SCALE;
    track.radius = 0;
    const [base] = ANCHOR_COLORS[track.weapon];
    const dashes = 12;
    const dashArc = TWO_PI / (dashes * 2);
    const spin = reduced ? 0 : -(ctx.vfx.vfxTick * 0.015) % TWO_PI;
    for (let d = 0; d < dashes; d++) {
      const a0 = spin + d * 2 * dashArc;
      g.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r).arc(cx, cy, r, a0, a0 + dashArc);
    }
    g.stroke(gfxStroke(RENDER_SCALE, base, 0.22));
  }
}

export function drawModuleHooks(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const g = ctx.moduleFxGraphics;
  clearGraphicsIfNonEmpty(g);
  ctx.moduleSpritePool.begin();
  const dancePoses = pilotPoses(ctx, world, alpha);
  const hide0 = dancePoses[0]!.hideHitboxAndRings;
  const hide1 = dancePoses[1]!.hideHitboxAndRings;
  if ((!world.players[0].active || hide0) && (!world.players[1].active || hide1)) {
    ctx.moduleSpritePool.end();
    return;
  }
  ctx.moduleAtlas = atlas;
  let f = ctx.moduleFrame;
  if (f === null) {
    f = {
      world,
      alpha,
      vfxTick: 0,
      g,
      scale: RENDER_SCALE,
      reducedFlash: false,
      reducedMotion: false,
      placePlane: (p, x, y) => {
        const a = ctx.moduleAtlas;
        return a ? place(ctx, ctx.moduleSpritePool, a, planeSpriteId(p.weaponId, p.pilot, 0), x, y) : null;
      },
      placeEnemy: (enemyId, x, y, rotation) => {
        const a = ctx.moduleAtlas;
        if (!a) return null;
        const id = resolveAvailableEnemySprite(a, ENEMY_SPRITES[enemyId] ?? 'enemy_tank_light');
        return placeDir(ctx, ctx.moduleSpritePool, a, id, x, y, rotation).s;
      },
    };
    ctx.moduleFrame = f;
  }
  f.world = world;
  f.alpha = alpha;
  f.vfxTick = ctx.vfx.vfxTick;
  f.reducedFlash = ctx.settings.reducedFlash;
  f.reducedMotion = ctx.settings.screenShake === 'off';
  drawModuleFx(f);
  ctx.moduleSpritePool.end();
}

function drawEnemyStatusAndLockFx(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas?: SpriteAtlas): void {
  const pool = ctx.fxPool;
  const g = ctx.fxGraphics;
  const scrollSpeedFx = world.timeline.scrollSpeedFx;
  const reduced = ctx.settings.reducedFlash;
  const tick = ctx.vfx.vfxTick;

  // 0. v0.8 damage-state small flames on critically damaged enemies (< 25% HP)
  if (atlas && atlas.has(V8_FIRE_IDS[0])) {
    const fireFrameBase = tick >> 2;
    for (const en of world.pools.enemies) {
      if (!en.active || en.hpSub <= 0 || enemyIntangible(en)) continue;
      if (enemyDamageTier(en.hpSub, en.maxHpSub) < 2) continue;
      if (en.enemyId === V8_C1_ENEMY_ID && ctx.v8Pack && atlas.has('v8b_c1_turret_d08')) continue; // b1: burns in its own overlay
      const motion = ctx.enemyMotion.sample(en, world.tick);
      const ex = interpEnemyX(en, alpha, motion);
      const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
      if (ex < -24 || ex > PLAYFIELD_W + 24 || ey < -24 || ey > PLAYFIELD_H + 24) continue;
      const fireId = V8_FIRE_IDS[(fireFrameBase + en.uid) & 3]!;
      const f = place(ctx, pool, atlas, fireId, ex, ey);
      const sc = fx(en.radiusFx) >= 14 ? 1.0 : 0.8;
      if (sc !== 1) f.scale.set(f.scale.x * sc, f.scale.y * sc);
      const entry = safeAtlasEntry(ctx, atlas, fireId);
      if (entry?.emissiveTexture) {
        const glow = ctx.fxEmissivePool.next(entry.emissiveTexture);
        glow.anchor.copyFrom(f.anchor);
        glow.position.copyFrom(f.position);
        glow.scale.copyFrom(f.scale);
        glow.alpha = reduced ? 0.28 : 0.65;
      }
    }
  }

  // 1. Flickering burn / fracture embers over any active burning enemy (`e.burnTicks > 0`),
  //    batched via `fxPool.next(Texture.WHITE)` BEFORE pickups/callouts (zero style objects, zero circle tessellation).
  //    Brass fracture sparks when `burnPilot` flies HG-9 Iron Bastion (`wpn_flame`); amber-orange embers for Fire Shark.
  for (const en of world.pools.enemies) {
    if (!en.active || en.hpSub <= 0 || enemyIntangible(en) || en.burnTicks <= 0) continue;
    const motion = ctx.enemyMotion.sample(en, world.tick);
    const ex = interpEnemyX(en, alpha, motion);
    const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
    if (ex < -24 || ex > PLAYFIELD_W + 24 || ey < -24 || ey > PLAYFIELD_H + 24) continue;
    const isFlakFracture = world.players[en.burnPilot]?.weaponId === 'wpn_flame';
    const emberTint = isFlakFracture ? WEAPON.flame.bright : RUNTIME_COLORS.burnEmber.color;
    const emberHotTint = isFlakFracture ? WEAPON.flame.core : RUNTIME_COLORS.burnEmberHot.color;
    const r = Math.max(6, Math.min(20, fx(en.radiusFx)));
    for (let k = 0; k < 4; k++) {
      const phase = (tick + en.uid * 7 + k * 4) % 14;
      const t = phase / 14;
      const ox = Math.sin(en.uid * 1.7 + k * 2.1 + t * 4) * (r * 0.68);
      const oy = r * 0.35 - t * (r * 1.15 + 4);
      const hot = !reduced && ((k + (tick >> 1)) & 1) === 0;
      const emSize = hot ? 4 : 3;
      const em = pool.next(Texture.WHITE);
      em.anchor.set(0.5, 0.5);
      em.position.set(Math.round((ex + ox) * RENDER_SCALE), Math.round((ey + oy) * RENDER_SCALE));
      em.width = emSize;
      em.height = emSize;
      em.tint = hot ? emberHotTint : emberTint;
      em.alpha = (1 - t) * (reduced ? 0.55 : 0.88);
    }
  }

  // 1b. Refit v2 status cues: sparking muzzle on jammed enemies, volt reticle on enemies a local pilot marked.
  const markTick = world.tick;
  const localMask = ctx.localPilotMask;
  for (const en of world.pools.enemies) {
    if (!en.active || en.hpSub <= 0 || enemyIntangible(en)) continue;
    const jammed = enemyJammedAt(en, markTick);
    const marked =
      ((localMask & 1) !== 0 && enemyMarkedByAt(en, 0, markTick)) || ((localMask & 2) !== 0 && enemyMarkedByAt(en, 1, markTick));
    if (!jammed && !marked) continue;
    const motion = ctx.enemyMotion.sample(en, world.tick);
    const ex = interpEnemyX(en, alpha, motion);
    const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
    if (ex < -24 || ex > PLAYFIELD_W + 24 || ey < -24 || ey > PLAYFIELD_H + 24) continue;
    const rx = Math.round(ex * RENDER_SCALE);
    const ry = Math.round(ey * RENDER_SCALE);
    const rPx = fx(en.radiusFx);
    if (jammed) drawJamSparks(g, rx, ry, rPx, RENDER_SCALE, tick, en.uid, reduced);
    if (marked) drawMarkReticle(g, rx, ry, rPx, RENDER_SCALE, tick, ctx.settings.screenShake === 'off');
  }
}

/** Gold `power_step`, weapon-tinted `power_level`, staggered `power_max`, `aoe_pulse`, and pilot-following MAX aura. */
function drawPowerRing(ctx: PixiRenderer, r: Readonly<RingFx>): void {
  if (r.delayTicks > 0) return;
  const g = ctx.fxGraphics;
  const reduced = ctx.settings.reducedFlash;
  if (r.kind === 'power_aura') {
    if (r.pilot === -1) return;
    const p: 0 | 1 = r.pilot;
    if (!ctx.shipDrawn[p]) return;
    const x = Math.round(ctx.shipX[p] * RENDER_SCALE);
    const y = Math.round(ctx.shipY[p] * RENDER_SCALE);
    const pulse = reduced ? 0.5 : ctx.vfx.auraPulse();
    const fade = Math.min(1, (r.maxTicks - r.ageTicks) / 15);
    const auraAlpha = reduced ? Math.min(0.42, (0.3 + 0.4 * pulse) * fade) : (0.3 + 0.4 * pulse) * fade;
    g.circle(x, y, (r.maxRadius + (!reduced && pulse > 0.75 ? 1 : 0)) * RENDER_SCALE).stroke(
      gfxStroke(RENDER_SCALE, r.color, auraAlpha),
    );
    return;
  }
  const { radius, alpha: ra } = VfxSystem.ringState(r);
  const followPilot = r.kind === 'power_step' && r.pilot !== -1 && ctx.shipDrawn[r.pilot];
  const x = Math.round((followPilot ? ctx.shipX[r.pilot as 0 | 1] : r.x) * RENDER_SCALE);
  const y = Math.round((followPilot ? ctx.shipY[r.pilot as 0 | 1] : r.y) * RENDER_SCALE);
  const maxAlpha = reduced ? 0.45 : 0.85;
  if (r.kind === 'aoe_pulse') {
    g.circle(x, y, radius * RENDER_SCALE).stroke(gfxStroke(2 * RENDER_SCALE, r.color, Math.min(maxAlpha, ra * 0.8)));
    if (radius > 4) {
      g.circle(x, y, Math.max(2, radius - 2) * RENDER_SCALE).stroke(
        gfxStroke(RENDER_SCALE, RUNTIME_COLORS.sparkHot.color, Math.min(maxAlpha * 0.7, ra * 0.45)),
      );
    }
    return;
  }
  const width = (r.kind === 'power_step' ? 1 : 2) * RENDER_SCALE;
  g.circle(x, y, radius * RENDER_SCALE).stroke(gfxStroke(width, r.color, Math.min(maxAlpha, ra * maxAlpha)));
  if (r.kind !== 'power_step') {
    const innerMax = reduced ? 0.3 : 0.5;
    g.circle(x, y, Math.max(1, radius - 3) * RENDER_SCALE).stroke(
      gfxStroke(RENDER_SCALE, RUNTIME_COLORS.powerRingHi.color, Math.min(innerMax, ra * innerMax)),
    );
  }
}

export function drawEnemyBullets(ctx: PixiRenderer, world: Readonly<WorldState>, timeAlpha: number, atlas: SpriteAtlas): void {
  const alpha = positionAlpha(ctx, world, timeAlpha);
  drawTelegraphs(ctx, world, alpha);
  const pool = ctx.bulletPool;
  const beamG = ctx.enemyBeamGraphics;
  pool.begin();
  clearGraphicsIfNonEmpty(beamG);
  const hc = ctx.a11y.useHighContrastBullets(ctx.settings.colorBlindMode) ? 1 : 0;
  // Hand-built test worlds may predate the v7 slow-field pool.
  const slowFields = (world.slowFields as Readonly<WorldState>['slowFields'] | undefined) ?? NO_SLOW_FIELDS;
  collectThermalZones(world, ctx.thermalZones, ctx.thermalScales);
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = bullets[i]!;
    if (!b.active || b.ordnanceKind !== 'none') continue;
    if (b.isBeam || b.lengthFx > 0) {
      // Telegraphed beams render their warning line in `drawTelegraphs`; active beams render oriented capsules + emitter muzzle orb here!
      if (b.telegraphTicks > 0) continue;
      const geom = computeCapsuleBeamEndpoints(b, alpha);
      const x0 = Math.round(geom.x0 * RENDER_SCALE);
      const y0 = Math.round(geom.y0 * RENDER_SCALE);
      const x1 = Math.round(geom.x1 * RENDER_SCALE);
      const y1 = Math.round(geom.y1 * RENDER_SCALE);
      const outerW = (geom.radiusPx * 2 + (hc ? 4 : 2)) * RENDER_SCALE;
      const bodyW = geom.radiusPx * 2 * RENDER_SCALE;
      const coreW = Math.max(2, geom.radiusPx * 0.9) * RENDER_SCALE;
      const beamPulse = ctx.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 10);
      beamG.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(outerW, ENEMY_BULLET.outline, 0.96));
      beamG.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(bodyW, ENEMY_BULLET.body, 1));
      beamG.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(coreW, ENEMY_BULLET.core, 1));
      // Origin-Readability Law: pulsing emitter muzzle core + converging charge halo at (x0, y0) during active fire
      const muzzleR = (geom.radiusPx + 3.5 + 1.5 * beamPulse) * RENDER_SCALE;
      beamG.circle(x0, y0, muzzleR + 2 * RENDER_SCALE).stroke(
        gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, 0.55 + 0.35 * beamPulse),
      );
      beamG.circle(x0, y0, muzzleR * 0.85).fill(gfxFill(ENEMY_BULLET.body, 0.95));
      beamG.circle(x0, y0, Math.max(2.5, geom.radiusPx * 0.75) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.core, 1));
      // Dual-source Energy Tether (S4 Twin-Hull): mirror emitter orb at (x1, y1)
      if (b.secondarySourceEnemyUid >= 0) {
        beamG.circle(x1, y1, muzzleR + 2 * RENDER_SCALE).stroke(
          gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, 0.55 + 0.35 * beamPulse),
        );
        beamG.circle(x1, y1, muzzleR * 0.85).fill(gfxFill(ENEMY_BULLET.body, 0.95));
        beamG.circle(x1, y1, Math.max(2.5, geom.radiusPx * 0.75) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.core, 1));
      }
      continue;
    }
    const animFrame = enemyBulletAnimFrame(world.tick, timeAlpha, ctx.settings.reducedFlash);
    const id = enemyBulletSpriteId(b.shape, b.radiusFx, hc === 1, animFrame);
    // Refit v2 slow fields: interpolate along the scaled step; a faint cool L5 underlay sits under the L6 sprite.
    let slowBps = b.telegraphTicks > 0 ? 10_000 : slowFieldScaleAt(slowFields, b.x, b.y);
    if (b.telegraphTicks <= 0) {
      for (let i = 0; i < ctx.thermalZones.length; i++) {
        if (insideThermalZone(ctx.thermalZones[i]!, b.x, b.y)) slowBps = Math.min(slowBps, ctx.thermalScales[i]!);
      }
    }
    const bx = fx(b.x - scaleBps(b.vx, slowBps) * (1 - alpha));
    const by = fx(b.y - scaleBps(b.vy, slowBps) * (1 - alpha));
    if (slowBps < 10_000) drawSlowedBulletUnderlay(ctx.fxGraphics, Math.round(bx * RENDER_SCALE), Math.round(by * RENDER_SCALE), fx(b.radiusFx), RENDER_SCALE);
    const s = place(ctx, pool, atlas, id, bx, by);
    if (b.shape === 'needle') {
      s.rotation = b.vx !== 0 || b.vy !== 0 ? faceVelocity(b.vx, b.vy * ctx.root.scale.y) : (b.angleAng / 1024) * Math.PI * 2 - QUARTER_TURN;
    }
    if (b.telegraphTicks > 0) {
      // Under `reducedFlash`, non-beam bullet telegraphs hold steady readable opacity instead of rapid blinking!
      s.alpha = ctx.settings.reducedFlash ? 0.55 : ((world.tick >> 1) & 1) === 0 ? 0.55 : 0.3;
    }
  }
  pool.end();
}

function isInRangeOfPilot(world: Readonly<WorldState>, oxFx: number, oyFx: number, rangeFx: number): boolean {
  const rSq = rangeFx * rangeFx;
  for (const p of world.players) {
    if (!isDrawnPilot(p)) continue;
    const dx = p.x - oxFx;
    const dy = p.y - oyFx;
    if (dx * dx + dy * dy <= rSq) return true;
  }
  return false;
}

function drawTelegraphRing(g: Graphics, lx: number, ly: number, timer: number, large: boolean): void {
  // Amber/white converging corner brackets + small charge pip (stays strictly outside the enemy-bullet magenta band).
  const progress = 1 - (timer - 1) / TELEGRAPH_WINDOW_TICKS;
  const rx = Math.round(lx * RENDER_SCALE);
  const ry = Math.round(ly * RENDER_SCALE);
  const minR = large ? 6 : 4;
  const spanR = large ? 8 : 5;
  const rad = Math.round((minR + (1 - progress) * spanR) * RENDER_SCALE);
  const arm = (large ? 4 : 3) * RENDER_SCALE;
  const bracketCol = timer <= 4 ? FX.flashWhite : V04_PRESENTATION.cautionAmber;
  const alpha = 0.4 + 0.5 * progress;
  g.moveTo(rx - rad, ry - rad + arm).lineTo(rx - rad, ry - rad).lineTo(rx - rad + arm, ry - rad)
    .moveTo(rx + rad - arm, ry - rad).lineTo(rx + rad, ry - rad).lineTo(rx + rad, ry - rad + arm)
    .moveTo(rx - rad, ry + rad - arm).lineTo(rx - rad, ry + rad).lineTo(rx - rad + arm, ry + rad)
    .moveTo(rx + rad - arm, ry + rad).lineTo(rx + rad, ry + rad).lineTo(rx + rad, ry + rad - arm)
    .stroke(gfxStroke(RENDER_SCALE, bracketCol, alpha));
  g.circle(rx, ry, (1.2 + progress * (large ? 1.8 : 1.0)) * RENDER_SCALE).fill(
    gfxFill(bracketCol, 0.45 + 0.45 * progress),
  );
}

/**
 * Pre-shot converging magenta telegraphs on `L6a_Telegraphs` (using `ENEMY_BULLET.telegraph`
 * directly, never `RUNTIME_COLORS`) for on-screen enemies & active Boss Colossus parts whose
 * `attackTimers` are <= `TELEGRAPH_WINDOW_TICKS` (12 ticks) while a drawn pilot is in range.
 */
export function drawTelegraphs(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number): void {
  const g = ctx.telegraphGraphics;
  clearGraphicsIfNonEmpty(g);

  // Origin-Readability Law: oriented beam telegraphs, pulsing emitter muzzle/charge halos & sweep-arc indicators
  // ALWAYS render ABOVE `!shipDrawn` so players never miss a charging beam during respawn or death!
  const chargePulse = ctx.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 10);
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = bullets[i]!;
    if (!b.active || b.ordnanceKind !== 'none' || b.telegraphTicks <= 0) continue;
    if (!b.isBeam && b.lengthFx <= 0) continue;
    const geom = computeCapsuleBeamEndpoints(b, alpha);
    const x0 = Math.round(geom.x0 * RENDER_SCALE);
    const y0 = Math.round(geom.y0 * RENDER_SCALE);
    const x1 = Math.round(geom.x1 * RENDER_SCALE);
    const y1 = Math.round(geom.y1 * RENDER_SCALE);
    const pulse = ctx.settings.reducedFlash ? 0.72 : ((world.tick >> 1) & 1) === 0 ? 0.8 : 0.45;
    const urgent = b.telegraphTicks <= 4;
    drawBeamEdges(g, x0, y0, x1, y1, geom.radiusPx * RENDER_SCALE);
    g.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(2 * RENDER_SCALE, ENEMY_BULLET.telegraph, urgent ? 0.92 : pulse));
    // Pulsing emitter muzzle core + converging charge halo at (x0, y0)
    const chargeR = (4 + Math.min(10, b.telegraphTicks * 0.45) + 1.5 * chargePulse) * RENDER_SCALE;
    g.circle(x0, y0, chargeR).stroke(
      gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, urgent ? 0.95 : 0.55 + 0.35 * chargePulse),
    );
    g.circle(x0, y0, (urgent ? 4.5 : 3.5) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.body, urgent ? 0.95 : 0.78));
    g.circle(x0, y0, (urgent ? 2.5 : 1.8) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.core, 0.95));
    // Explicit sweep-arc indicator when `beamAngVelAng !== 0`
    if (b.beamAngVelAng !== 0) {
      const baseRad = (b.angleAng / 1024) * TWO_PI;
      const sweepDir = b.beamAngVelAng > 0 ? 1 : -1;
      const sweepSpan = Math.min(Math.PI * 0.5, Math.max(0.28, (Math.abs(b.beamAngVelAng) * 32 * TWO_PI) / 1024));
      const endRad = baseRad + sweepDir * sweepSpan;
      const arcR = Math.min(54, Math.max(22, Math.hypot(geom.x1 - geom.x0, geom.y1 - geom.y0) * 0.35)) * RENDER_SCALE;
      const startA = sweepDir > 0 ? baseRad : endRad;
      const endA = sweepDir > 0 ? endRad : baseRad;
      g.moveTo(x0 + Math.cos(startA) * arcR, y0 + Math.sin(startA) * arcR)
        .arc(x0, y0, arcR, startA, endA)
        .stroke(gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, 0.78));
      // Directional arrow tip at sweep end
      const tipX = x0 + Math.cos(endRad) * arcR;
      const tipY = y0 + Math.sin(endRad) * arcR;
      const tang = endRad + sweepDir * (Math.PI * 0.5);
      g.moveTo(tipX, tipY)
        .lineTo(tipX - Math.cos(tang - 0.55) * 6 * RENDER_SCALE, tipY - Math.sin(tang - 0.55) * 6 * RENDER_SCALE)
        .moveTo(tipX, tipY)
        .lineTo(tipX - Math.cos(tang + 0.55) * 6 * RENDER_SCALE, tipY - Math.sin(tang + 0.55) * 6 * RENDER_SCALE)
        .stroke(gfxStrokeRound(1.5 * RENDER_SCALE, ENEMY_BULLET.core, 0.9));
    }
  }

  if (!ctx.shipDrawn[0] && !ctx.shipDrawn[1]) return;

  // Regular on-screen enemies
  const scrollSpeedFx = world.timeline.scrollSpeedFx;
  for (const en of world.pools.enemies) {
    if (!en.active || en.bossPartId !== null || en.enemyId === null) continue;
    const def = ENEMIES[en.enemyId];
    if (!def || def.attacks.length === 0) continue;
    const motion = ctx.enemyMotion.sample(en, world.tick);
    const ex = interpEnemyX(en, alpha, motion);
    const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
    if (ex < -8 || ex > PLAYFIELD_W + 8 || ey < -8 || ey > PLAYFIELD_H + 8) continue;
    let soonest = TELEGRAPH_WINDOW_TICKS + 1;
    for (let i = 0; i < def.attacks.length; i++) {
      const t = en.attackTimers[i];
      const atk = def.attacks[i];
      if (t === undefined || atk === undefined || t <= 0 || t > TELEGRAPH_WINDOW_TICKS) continue;
      if (t < soonest && isInRangeOfPilot(world, en.x, en.y, atk.rangeFx)) soonest = t;
    }
    if (soonest <= TELEGRAPH_WINDOW_TICKS) drawTelegraphRing(g, ex, ey, soonest, false);
  }

  // Active Boss core(s) & parts (data-driven via `BossVisualSpec`, only once entry is complete)
  const boss = world.boss;
  if (boss.active && !boss.defeated && !boss.timedOut && boss.entryRemainingTicks === 0 && boss.bossId !== null) {
    const bossDef = BOSSES[boss.bossId];
    if (!bossDef) return;
    const bossSpec = getBossVisualSpec(boss.bossId);
    const bx = interpBossCoord(boss.x, boss.vx, alpha);
    const by = interpBossCoord(boss.y, boss.vy, alpha);
    const phase = bossDef.phases[boss.phaseIndex];
    if (phase) {
      let soonestCore = TELEGRAPH_WINDOW_TICKS + 1;
      for (let i = 0; i < phase.coreAttacks.length; i++) {
        const t = boss.attackTimers[i];
        const atk = phase.coreAttacks[i];
        if (t === undefined || atk === undefined || t <= 0 || t > TELEGRAPH_WINDOW_TICKS) continue;
        if (t < soonestCore && isInRangeOfPilot(world, boss.x, boss.y, atk.rangeFx)) soonestCore = t;
      }
      if (soonestCore <= TELEGRAPH_WINDOW_TICKS) {
        if (bossSpec && bossSpec.cores.length > 0) {
          const dormantSingleCore = bossSpec.cores.length === 1 && boss.coreUid === -1 && boss.coreHpSub > 0;
          for (let c = 0; c < bossSpec.cores.length; c++) {
            const coreSpec = bossSpec.cores[c]!;
            const liveCore = ctx.vfx.living.boss.cores[c];
            if (!coreSpec.emitsTelegraph || (liveCore && !liveCore.alive && !dormantSingleCore)) continue;
            let cx = bx + coreSpec.offsetX;
            let cy = by + coreSpec.offsetY;
            for (let ei = 0; ei < world.pools.enemies.length; ei++) {
              const slot = world.pools.enemies[ei]!;
              if (slot.active && slot.bossPartId === coreSpec.corePartId) {
                cx = bx + (slot.x - boss.x) / FX_SCALE;
                cy = by + (slot.y - boss.y) / FX_SCALE;
                break;
              }
            }
            drawTelegraphRing(g, cx, cy, soonestCore, true);
          }
        } else {
          drawTelegraphRing(g, bx, by, soonestCore, true);
        }
      }
    }

    for (const en of world.pools.enemies) {
      if (!en.active || en.bossPartId === null) continue;
      if (en.uid === boss.coreUid || boss.coreUids.includes(en.uid)) continue;
      let partDef = null;
      for (let p = 0; p < bossDef.parts.length; p++) {
        const candidate = bossDef.parts[p];
        if (candidate && candidate.id === en.bossPartId) {
          partDef = candidate;
          break;
        }
      }
      if (!partDef || partDef.attacks.length === 0) continue;
      let soonestPart = TELEGRAPH_WINDOW_TICKS + 1;
      for (let i = 0; i < partDef.attacks.length; i++) {
        const t = en.attackTimers[i];
        const atk = partDef.attacks[i];
        if (t === undefined || atk === undefined || t <= 0 || t > TELEGRAPH_WINDOW_TICKS) continue;
        if (t < soonestPart && isInRangeOfPilot(world, en.x, en.y, atk.rangeFx)) soonestPart = t;
      }
      if (soonestPart <= TELEGRAPH_WINDOW_TICKS) {
        const tx = bx + (en.x - boss.x) / FX_SCALE;
        const ty = by + (en.y - boss.y) / FX_SCALE;
        drawTelegraphRing(g, tx, ty, soonestPart, false);
      }
    }
  }
}
