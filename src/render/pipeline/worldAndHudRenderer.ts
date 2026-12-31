/**
 * World and HUD passes: L0 terrain and air, L1 decals and aftermath, water, L7 hitboxes, L8 banners and HUD.
 */
import type { Graphics } from 'pixi.js';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import { PLANE_HULLS } from '@content/planeHulls';
import { SYSTEM_MODULE_PARAMS, SYS_FLAG } from '@content/systemModules';
import { FX_SCALE, INPUT_BIT } from '@sim/constants';
import { effectiveGrazeRadiusFx, hasSystemFlag, pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import { nextLiveBullet } from '@sim/state/poolQueries';
import type { EnemySlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import type { ActiveBannerView } from '../arcadeBanners';
import { biomeForSector, bossBackdropTint } from '../biomes';
import { getBossVisualSpec } from '../bossVisuals';
import { HUD, PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from '../palette';
import { type AirStamp, drawRegionalAir } from '../regionalAir';
import type { V8BossRuntimeRead, V8EnemyPartRead } from '../simGeometry';
import type { SpriteAtlas } from '../sprites/atlas';
import {
  V8_ENEMY_MUZZLE_LG_IDS, V8_ENEMY_MUZZLE_SM_IDS, V8_FIRE_IDS, V8_SMOKE_LG_IDS, V8_SMOKE_SM_IDS, V8_STEAM_JET_IDS,
  V8_WATER_RIPPLE_IDS, V8_WATER_SPLASH_LG_IDS, V8_WATER_SPLASH_SM_IDS,
} from '../sprites/bakery/v8Fx';
import { planeSpriteId } from '../sprites/bakery/weaponPlanes';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isNonSolidSurface } from '../terrain/types';
import { drawV8FloatBanner } from '../v8FloatBanner';
import {
  type PlayerRingGeometry, RUNTIME_COLORS, V8_WRECK_BURN_TICKS, VfxSystem, computePlayerRingGeometry,
  placeScoreCallout, v8DebrisSpriteId, v8WreckFireOffsets,
} from '../vfx';
import { QUARTER_TURN, type RenderFrameInput, TWO_PI, fx, interpBossCoord, isDrawnPilot, pilotPoses } from './renderHelpers';
import {
  type SpritePool, clearGraphicsIfNonEmpty, gfxFill, gfxStroke, gfxStrokeRound, place, spritePixelScale, textTexture,
} from './spritePool';
import type { PixiRenderer } from '../renderer';

/** Dash count of the L7 focus graze ring. */
const GRAZE_RING_DASHES = 16;
export const LATENCY_MARKER_SIZE = 16;
/** v0.8: ticks for a ship wreck to fade out as it sinks. */
const V8_SINK_TICKS = 240;
/** Mid-air cloud shadow alpha cap (never muddies ground contrast). */
export const CLOUD_SHADOW_MAX_ALPHA = 0.18;

/** Encloses the opaque corners of all three baked PixelLab scorch masks. */
export const NAPALM_SCORCH_RADIUS_PX = 15;

export interface NapalmDecalPlacement {
  x: number;
  y: number;
  r: number;
}

/**
 * True when placing a `napalm_scorch` decal of visual radius `r` at `(x, y)` does not overlap
 * any already-placed decal this frame (guaranteeing combined ground scorch alpha stays `<= 70%`).
 */
export function canPlaceNonOverlappingNapalmDecal(
  placed: readonly Readonly<NapalmDecalPlacement>[],
  count: number,
  x: number,
  y: number,
  r: number,
): boolean {
  for (let i = 0; i < count; i++) {
    const p = placed[i]!;
    const dx = x - p.x;
    const dy = y - p.y;
    const minDist = r + p.r;
    if (dx * dx + dy * dy < minDist * minDist) return false;
  }
  return true;
}

/** Resolve signed S5 Frost Crosswind direction (`-1` left, `+1` right) during telegraph & active gusts. */
export function resolveBossWindDirection(
  boss: Readonly<Pick<WorldState['boss'], 'windForceFx'>>,
  lastWindCueSign: -1 | 0 | 1 = 0,
): -1 | 1 {
  if (boss.windForceFx < 0) return -1;
  if (boss.windForceFx > 0) return 1;
  if (lastWindCueSign < 0) return -1;
  return 1;
}

// Borrowed by the draw pass until the next resolveWindCue call.
const windCue = { forceFx: 0, active: false };

/** Signed crosswind for both the streaks and regional rain. A queued gust is still a preview
 * on the last warning tick, when the sim has decremented the timer but applies zero force.
 * Returns a shared borrowed scratch object overwritten on the next call; do not retain references across calls. */
export function resolveWindCue(world: Readonly<WorldState>, lastWindCueSign: -1 | 0 | 1) {
  const { boss, stageMech, stageWindForceFx } = world;
  if (boss.active && (boss.windTelegraphTicks > 0 || boss.windActiveTicks > 0 || boss.windForceFx !== 0)) {
    windCue.forceFx = boss.windForceFx || resolveBossWindDirection(boss, lastWindCueSign) * 64;
    windCue.active = boss.windActiveTicks > 0 || (boss.windTelegraphTicks === 0 && boss.windForceFx !== 0);
  } else if (world.timeline.sectorClearGraceTicks > 0) {
    return null;
  } else if (stageWindForceFx !== 0) {
    windCue.forceFx = stageWindForceFx;
    windCue.active = true;
  } else if (stageMech.windTelegraphTicks > 0 || stageMech.windActiveTicks > 0) {
    windCue.forceFx = stageMech.windPendingFx;
    windCue.active = false;
  } else {
    return null;
  }
  return windCue;
}

export interface NapalmHazardTrack {
  readonly spawnScrollPx: number;
  readonly initialYFx: number;
  simMovesY: boolean;
  seenFrame: number;
}

/** Emit crisp gold L5 shock ring, burst sparks & floating callout on `'squadron_wiped'` sim events (zero L4 cost). */
export function handleSquadronWipedEvents(ctx: PixiRenderer, world: Readonly<WorldState>): void {
  const ring = world.events;
  const n = Math.min(ring.count, ring.events.length);
  for (let i = 0; i < n; i++) {
    const ev = ring.events[i];
    if (!ev || ev.type !== 'squadron_wiped') continue;
    const x = fx(ev.xFx);
    const y = fx(ev.yFx);
    const bonus = ev.value > 0 ? ev.value : 1500;
    const label = `SQUADRON CLEAR +${bonus}`;
    const pos = placeScoreCallout(x, y, label, world, ctx.vfx.callouts, 18, 1);
    ctx.vfx.spawnPowerRing('power_level', x, y, 28, 16, RUNTIME_COLORS.powerRing.color, 0, -1, 4);
    ctx.vfx.spawnSparks(
      x,
      y,
      ctx.settings.reducedFlash ? 5 : 8,
      2.1,
      14,
      false,
      RUNTIME_COLORS.powerRing.color,
      RUNTIME_COLORS.powerSpark.color,
    );
    ctx.vfx.spawnCallout(label, RUNTIME_COLORS.calloutPower.color, pos.x, pos.y, false, 44, 'L5_ExplosionsPickups', 1);
  }
}

/**
 * v0.8 ring geometry for the hull actually drawn for this pilot at bank 0: the pilot's plane id,
 * which resolves to a v0.8 pack frame when one `replaces` it (p2: the interim `v8s_player_*` stand-in is retired).
 */
function v8PlayerRingGeometry(ctx: PixiRenderer, p: Readonly<PlayerState>, atlas: SpriteAtlas | undefined): PlayerRingGeometry | null {
  const shipId: SpriteId = planeSpriteId(p.weaponId, p.pilot, 0);
  if (!atlas || !atlas.has(shipId)) return null;
  const e = atlas.entry(shipId);
  const ps = spritePixelScale(ctx, shipId);
  let geometry = ctx.ringGeometry.get(e);
  if (!geometry) {
    geometry = computePlayerRingGeometry(e.width / ps, e.height / ps);
    ctx.ringGeometry.set(e, geometry);
  }
  return geometry;
}

export function drawTerrain(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const scrollPx = ctx.scrollPxScratch;
  const biome = biomeForSector(world.timeline.sectorId);
  ctx.l0Terrace.tint = world.boss.bossId !== null ? bossBackdropTint(biome.id, world.boss.entryRemainingTicks) : 0xffffff;
  ctx.terrainHook?.update(world, scrollPx, alpha, atlas);

  const tick = world.tick + alpha;
  const wind = resolveWindCue(world, ctx.vfx.living.boss.lastWindCueSign);
  ctx.cloudPool.begin();
  drawRegionalAir(ctx.stampAir, biome.id, tick, scrollPx, ctx.settings, ctx.l0ShaderActive, world.boss.active, wind?.forceFx);
  ctx.cloudPool.end();

  // Boss and stage crosswinds share the lighter warning streaks on L2c_MidAirClouds.
  const wg = ctx.windGraphics;
  clearGraphicsIfNonEmpty(wg);
  const boss = world.boss;
  if (wind?.forceFx) {
    const dir = Math.sign(wind.forceFx);
    const bossSpec = boss.active && boss.bossId !== null ? getBossVisualSpec(boss.bossId) : null;
    const streakColor = bossSpec?.cryoAura?.windStreakColor ?? RUNTIME_COLORS.windStreak.color;
    const activeGust = wind.active;
    const streakCount = activeGust ? 10 : 5;
    const streakAlpha = activeGust ? 0.36 : 0.22;
    const speed = activeGust ? 7.5 : 3.2;
    for (let i = 0; i < streakCount; i++) {
      const len = (activeGust ? 34 + (i % 3) * 14 : 18) * RENDER_SCALE;
      const rawX = (i * 71 + tick * speed * dir) % (PLAYFIELD_W + 60);
      const lx = ((rawX + PLAYFIELD_W + 60) % (PLAYFIELD_W + 60)) - 30;
      const ly = 28 + ((i * 37) % (PLAYFIELD_H - 56));
      const rx = Math.round(lx * RENDER_SCALE);
      const ry = Math.round(ly * RENDER_SCALE);
      wg.moveTo(rx, ry).lineTo(rx + dir * len, ry + 4 * RENDER_SCALE);
    }
    wg.stroke(gfxStrokeRound((activeGust ? 1.5 : 1) * RENDER_SCALE, streakColor, streakAlpha));
  }
}

// L1 ───────────────────────────────────────────────────────────────
export function drawGroundFx(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const pool = ctx.groundFxPool;
  pool.begin();
  // Same interpolated scroll as L0_Terrain: craters & napalm scorches stay glued to solid ground.
  const scrollPx = ctx.scrollPxScratch;
  for (const d of ctx.vfx.decals) {
    if (!d.active) continue;
    const y = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
    if (y > PLAYFIELD_H + 32) continue;
    const s = place(ctx, pool, atlas, d.spriteId, d.x, y);
    s.alpha = 1.0; // v0.8 §4: craters are opaque
  }

  const frameSeq = ++ctx.napalmFrameSeq;
  const scrollSpeedFx = world.timeline.scrollSpeedFx;
  let placedNapalmCount = 0;
  for (const h of world.pools.hazards) {
    if (!h.active) continue;
    if (h.kind !== 'napalm' && h.kind !== 'bomb_blast') continue;

    let rec = ctx.napalmHazardScroll.get(h.uid);
    if (!rec) {
      rec = { spawnScrollPx: scrollPx, initialYFx: h.y, simMovesY: false, seenFrame: frameSeq };
      ctx.napalmHazardScroll.set(h.uid, rec);
    } else {
      rec.seenFrame = frameSeq;
      if (h.y !== rec.initialYFx) rec.simMovesY = true;
    }

    const hx = Math.round(fx(h.x) * RENDER_SCALE) / RENDER_SCALE;
    // Scroll napalm hazards cleanly with terrain (adapting automatically if sim already scrolls h.y).
    const rawY = rec.simMovesY
      ? fx(h.y - scrollSpeedFx * (1 - alpha))
      : VfxSystem.groundAnchoredY(fx(h.y), rec.spawnScrollPx, scrollPx);
    // Check spacing at the same pixel-snapped centres used by place().
    const hy = Math.round(rawY * RENDER_SCALE) / RENDER_SCALE;
    if (hy < -32 || hy > PLAYFIELD_H + 32) continue;

    // Gate scorch decals strictly to solid land/deck surfaces (never water, slag, or cloud_abyss).
    const surface = ctx.terrainField.sampleSurface(hx, hy, scrollPx);
    if (isNonSolidSurface(surface)) continue;

    // Enforce non-overlapping spacing so combined scorch alpha stays strictly <= 70% (`NAPALM_MAX_ALPHA`).
    const largeZone = fx(h.radiusFx) >= 20;
    const visualRadius = NAPALM_SCORCH_RADIUS_PX * (largeZone ? 2 : 1);
    if (!canPlaceNonOverlappingNapalmDecal(ctx.placedNapalmScratch, placedNapalmCount, hx, hy, visualRadius)) {
      continue;
    }
    let slot = ctx.placedNapalmScratch[placedNapalmCount];
    if (!slot) {
      slot = { x: hx, y: hy, r: visualRadius };
      ctx.placedNapalmScratch.push(slot);
    } else {
      slot.x = hx;
      slot.y = hy;
      slot.r = visualRadius;
    }
    placedNapalmCount++;

    const id = `napalm_scorch_${((h.uid % 3) + 3) % 3}` as SpriteId;
    const s = place(ctx, pool, atlas, id, hx, hy);
    const life = h.maxTicks > 0 ? Math.min(1, (h.remainingTicks / h.maxTicks) * 1.5) : 1;
    // `napalm_scorch_{0,1,2}` are already baked at <= NAPALM_MAX_ALPHA (alpha <= 178); never double-alpha!
    s.alpha = life;
    if (largeZone) s.scale.set(s.scale.x * 2, s.scale.y * 2);
  }
  // Prune expired napalm hazard records cleanly
  if (ctx.napalmHazardScroll.size > 0) {
    for (const [uid, rec] of ctx.napalmHazardScroll) {
      if (rec.seenFrame !== frameSeq) ctx.napalmHazardScroll.delete(uid);
    }
  }
  pool.end();
}

/** L1a tread ruts (data-driven via `BossVisualSpec.trackRuts`), L1b charred husks & L1c rising ground smoke. */
export function drawLivingGroundAftermath(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const scrollPx = ctx.scrollPxScratch;
  // 1. L1a — Dark ground scuff tread marks trailing BELOW (+Y) tracked bosses
  const ruts = ctx.treadRutGraphics;
  clearGraphicsIfNonEmpty(ruts);
  const boss = world.boss;
  const wreck = ctx.vfx.living.bossWreck;
  const liveSpec = boss.active && boss.bossId !== null ? getBossVisualSpec(boss.bossId) : null;
  const wreckSpec = !liveSpec && wreck.active && !wreck.showSplitHulk ? getBossVisualSpec(wreck.bossId) : null;
  const rutSpec = liveSpec ?? wreckSpec;
  if (rutSpec && rutSpec.trackRuts.length > 0) {
    const bx = liveSpec ? interpBossCoord(boss.x, boss.vx, alpha) : Math.round(wreck.x);
    const by = liveSpec ? interpBossCoord(boss.y, boss.vy, alpha) : Math.round(wreck.y);
    const bossV8 = liveSpec ? (boss as Readonly<WorldState['boss']> & V8BossRuntimeRead) : null;
    const cleatPitch = 12;
    const scrollMod = ((Math.round(scrollPx * RENDER_SCALE) % cleatPitch) + cleatPitch) % cleatPitch;
    for (let rIdx = 0; rIdx < rutSpec.trackRuts.length; rIdx++) {
      const track = rutSpec.trackRuts[rIdx]!;
      let anchorX = bx;
      let anchorY = by;
      if (track.partId !== undefined && liveSpec) {
        let boundPart: Readonly<EnemySlot> | null = null;
        for (let ei = 0; ei < world.pools.enemies.length; ei++) {
          const en = world.pools.enemies[ei]!;
          if (en.active && en.bossPartId === track.partId) {
            boundPart = en;
            break;
          }
        }
        if (!boundPart) continue;
        const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
        if (bp !== 0) continue;
        anchorX = bx + (boundPart.x - boss.x) / FX_SCALE;
        anchorY = by + (boundPart.y - boss.y) / FX_SCALE;
      }
      if (track.bodyIndex !== undefined) {
        const bi = track.bodyIndex;
        if (bi === 0) {
          anchorX = bx;
          anchorY = by;
        } else if (bossV8?.bodyXFx && bossV8.bodyYFx && bi > 0 && bi < bossV8.bodyXFx.length && bi < bossV8.bodyYFx.length) {
          anchorX = bx + (bossV8.bodyXFx[bi]! - boss.x) / FX_SCALE;
          anchorY = by + (bossV8.bodyYFx[bi]! - boss.y) / FX_SCALE;
        } else if (
          !bossV8 &&
          wreckSpec &&
          ctx.lastBossPartBossId === wreck.bossId &&
          bi > 0 &&
          bi < ctx.lastBossBodyPoses.length
        ) {
          const bp = ctx.lastBossBodyPoses[bi]!;
          anchorX = bx + bp.dxFx / FX_SCALE;
          anchorY = by + bp.dyFx / FX_SCALE;
        }
      }
      let centerLogicalX = anchorX + track.offsetX;
      if (track.clampX !== undefined) {
        centerLogicalX = Math.max(track.clampX[0], Math.min(track.clampX[1], centerLogicalX));
      }
      const treadW = track.widthPx * RENDER_SCALE;
      const leftX = Math.round(centerLogicalX * RENDER_SCALE) - treadW / 2;
      const startY = Math.round((anchorY + track.startOffsetY) * RENDER_SCALE);
      const maxLen = track.maxLengthPx * RENDER_SCALE;
      const endY = Math.min(RENDER_H + 24, startY + maxLen);
      if (endY <= startY) continue;
      const span = endY - startY;
      const segments = 9;
      const segH = span / segments;
      for (let i = 0; i < segments; i++) {
        const sy = Math.round(startY + i * segH);
        const nextY = Math.round(startY + (i + 1) * segH);
        const h = nextY - sy;
        if (h <= 0) continue;
        const t = (sy + h * 0.5 - startY) / maxLen;
        const fade = Math.max(0, 1 - t * t);
        const stripAlpha = 0.38 * fade;
        ruts.rect(leftX, sy, treadW, h).fill(gfxFill(V03_LIVING.concreteSeam, stripAlpha));
        const edgeAlpha = stripAlpha * 0.85;
        ruts.rect(leftX, sy, 3, h).fill(gfxFill(V03_LIVING.huskDark, edgeAlpha));
        ruts.rect(leftX + treadW - 3, sy, 3, h).fill(gfxFill(V03_LIVING.huskDark, edgeAlpha));
      }
      const startMod = ((startY % cleatPitch) + cleatPitch) % cleatPitch;
      const firstCleat = startY + ((scrollMod - startMod + cleatPitch) % cleatPitch);
      for (let y = firstCleat; y < endY - 2; y += cleatPitch) {
        const t = (y - startY) / maxLen;
        const fade = Math.max(0, 1 - t * t);
        const cleatAlpha = 0.34 * fade;
        if (cleatAlpha <= 0.02) continue;
        ruts.rect(leftX + 4, y, treadW - 8, 3).fill(gfxFill(V03_LIVING.huskDark, cleatAlpha));
      }
    }
  }

  // 2. L1b — Dedicated 48-slot baked charred ground husks (anchored to scrollPx)
  const syScale = ctx.root.scale.y;
  const hp = ctx.huskPool;
  const gsp = ctx.groundSmokePool;
  hp.begin();
  gsp.begin();
  const fireBaseTick = ctx.vfx.vfxTick >> 2;
  for (let hi = 0; hi < ctx.vfx.living.husks.length; hi++) {
    const h = ctx.vfx.living.husks[hi]!;
    if (!h.active) continue;
    const sy = VfxSystem.groundAnchoredY(h.y, h.scrollAtSpawnPx, scrollPx);
    if (sy < -40 || sy > PLAYFIELD_H + 40) continue;
    const huskId = (h.enemyId !== null ? ctx.v8Pack?.wrecks.get(h.enemyId) : undefined) ?? h.kind;
    if (!atlas.has(huskId)) continue;
    const s = place(ctx, hp, atlas, huskId, h.x, sy);
    s.alpha = h.sinking ? 0.96 * Math.max(0, 1 - h.ageTicks / V8_SINK_TICKS) : 0.96;
    // Burning wreck treatment: works with ANY wreck sprite supplied by unit packs (scales from actual bounds)
    if (!h.sinking && h.ageTicks < V8_WRECK_BURN_TICKS && atlas.has(V8_FIRE_IDS[0])) {
      const entry = atlas.entry(huskId);
      const ps = spritePixelScale(ctx, huskId);
      let offsets = ctx.wreckOffsets.get(entry);
      if (!offsets) {
        offsets = v8WreckFireOffsets(entry.width / ps, entry.height / ps);
        ctx.wreckOffsets.set(entry, offsets);
      }
      const fade = h.ageTicks > V8_WRECK_BURN_TICKS - 40 ? (V8_WRECK_BURN_TICKS - h.ageTicks) / 40 : 1;
      const firstFire = gsp.count;
      for (let oi = 0; oi < offsets.length; oi++) {
        const [ox, oy] = offsets[oi]!;
        const fireId = V8_FIRE_IDS[(fireBaseTick + hi + oi * 2) & 3]!;
        const f = place(ctx, gsp, atlas, fireId, h.x + ox, sy + oy);
        f.alpha = fade;
      }
      gsp.fitActors(syScale, firstFire, s.y);
    }
  }
  hp.fitActors(syScale);
  hp.end();

  // 3. L1c — Rising dark smoke plumes & fresh crater flames
  const smokeAndCraterStart = gsp.count;
  // Fresh burning craters (and large burning oil slicks) dance with 4-frame pixel fire
  if (atlas.has(V8_FIRE_IDS[0])) {
    for (let di = 0; di < ctx.vfx.decals.length; di++) {
      const d = ctx.vfx.decals[di]!;
      if (!d.active || d.burnTicks <= 0 || d.ageTicks >= d.burnTicks) continue;
      const dy = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
      if (dy < -32 || dy > PLAYFIELD_H + 32) continue;
      const fade = d.ageTicks > d.burnTicks - 36 ? (d.burnTicks - d.ageTicks) / 36 : 1;
      const isLg = d.spriteId === 'v8_crater_40' || d.spriteId === 'v8_crater_40_b' || d.spriteId === 'v8_water_slick_40';
      const fireId = V8_FIRE_IDS[(fireBaseTick + di) & 3]!;
      const f = place(ctx, gsp, atlas, fireId, d.x + (isLg ? -4 : 0), dy + 2);
      f.alpha = fade;
      if (isLg) {
        const f2 = place(ctx, gsp, atlas, V8_FIRE_IDS[(fireBaseTick + di + 2) & 3]!, d.x + 5, dy - 2);
        f2.alpha = fade * 0.92;
        f2.scale.set(f2.scale.x * 0.85, f2.scale.y * 0.85);
      }
    }
  }
  // 4-frame pixel-art smoke puffs (2 sizes)
  for (const sm of ctx.vfx.smokePuffs) {
    if (!sm.active) continue;
    const sy = sm.groundAnchored ? VfxSystem.groundAnchoredY(sm.y, sm.scrollAtSpawnPx, scrollPx) : sm.y;
    if (sy < -40 || sy > PLAYFIELD_H + 40) continue;
    const t = sm.ageTicks / Math.max(1, sm.maxTicks);
    const frame = Math.min(3, Math.floor(t * 4)) as 0 | 1 | 2 | 3;
    const smokeId = sm.maxRadius > 8 ? V8_SMOKE_LG_IDS[frame]! : V8_SMOKE_SM_IDS[frame]!;
    if (!atlas.has(smokeId)) continue;
    const p = place(ctx, gsp, atlas, smokeId, sm.x, sy);
    const life = 1 - t;
    p.alpha = Math.min(0.7, sm.alpha * (0.45 + 0.55 * life));
  }
  gsp.fitActors(syScale, smokeAndCraterStart);
  gsp.end();
}

/** L5a 2× water geysers/ripples, baked tumbling armor debris, dark-brass casings, steam jets/arcs, enemy muzzles. */
export function drawLivingWaterAndDebris(ctx: PixiRenderer, atlas: SpriteAtlas): void {
  const g = ctx.waterDebrisGraphics;
  const pool = ctx.waterDebrisPool;
  clearGraphicsIfNonEmpty(g);
  pool.begin();
  const scrollPx = ctx.scrollPxScratch;

  // 1. Water geysers, splashes, concentric ripples & muted amber-copper slag splashes
  const waterList = ctx.vfx.waterFx;
  for (let i = 0; i < waterList.length; i++) {
    const wf = waterList[i]!;
    if (!wf.active) continue;
    const sy = wf.groundAnchored ? VfxSystem.groundAnchoredY(wf.y, wf.scrollAtSpawnPx, scrollPx) : wf.y;
    if (sy < -48 || sy > PLAYFIELD_H + 48) continue;
    const t = wf.ageTicks / Math.max(1, wf.maxTicks);
    const fade = 1 - t;
    if (wf.kind === 'ripple') {
      if (atlas.has(V8_WATER_RIPPLE_IDS[0])) {
        const rFrame = Math.min(3, Math.floor(t * 4)) as 0 | 1 | 2 | 3;
        const rSp = place(ctx, pool, atlas, V8_WATER_RIPPLE_IDS[rFrame]!, wf.x, sy);
        rSp.alpha = 0.88 * Math.min(1, fade * 1.6);
      }
    } else if (wf.kind === 'splash_sm') {
      if (atlas.has(V8_WATER_SPLASH_SM_IDS[0])) {
        const sFrame = Math.min(3, Math.floor(t * 4)) as 0 | 1 | 2 | 3;
        const sp = place(ctx, pool, atlas, V8_WATER_SPLASH_SM_IDS[sFrame]!, wf.x, sy);
        sp.alpha = 0.95 * Math.min(1, fade * 1.8);
      }
    } else if (wf.kind === 'slag_splash') {
      const rx = Math.round(wf.x * RENDER_SCALE);
      const ry = Math.round(sy * RENDER_SCALE);
      const colH = Math.max(4, Math.round(wf.height * RENDER_SCALE));
      const baseR = Math.max(4, Math.round((4 + wf.radius * 0.65) * RENDER_SCALE));
      // Viscous muted amber-copper molten splash plume + ring + heavy droplets
      g.circle(rx, ry, baseR).stroke(gfxStroke(2, V03_LIVING.slagBase, 0.72 * fade));
      g.roundRect(rx - 5, ry - colH, 10, colH, 4).fill(gfxFill(wf.color, 0.82 * fade));
      g.circle(rx, ry - colH, 5 * fade + 2).fill(gfxFill(wf.foamColor, 0.85 * fade));
      const spread = Math.round((6 + t * 14) * RENDER_SCALE);
      const dropY = ry - Math.round(colH * 0.7) + Math.round(t * t * 14);
      g.circle(rx - spread, dropY, 3).fill(gfxFill(wf.foamColor, 0.8 * fade));
      g.circle(rx + spread, dropY, 3).fill(gfxFill(wf.color, 0.8 * fade));
    } else if (atlas.has(V8_WATER_SPLASH_LG_IDS[0])) {
      const frame = Math.min(5, Math.floor(t * 6)) as 0 | 1 | 2 | 3 | 4 | 5;
      const s = place(ctx, pool, atlas, V8_WATER_SPLASH_LG_IDS[frame]!, wf.x, sy);
      s.alpha = t > 0.75 ? Math.max(0.2, (1 - t) / 0.25) : 1.0;
    }
  }

  // 2. Tumbling debris shards (4 types × 4 tumbling frames)
  for (let i = 0; i < ctx.vfx.debris.length; i++) {
    const db = ctx.vfx.debris[i]!;
    if (!db.active) continue;
    const sy = db.groundAnchored ? VfxSystem.groundAnchoredY(db.y, db.scrollAtSpawnPx, scrollPx) : db.y;
    if (sy < -32 || sy > PLAYFIELD_H + 32) continue;
    const fade = Math.min(1, (1 - db.ageTicks / Math.max(1, db.maxTicks)) * 2);
    const shardId = v8DebrisSpriteId(db.kind, db.ageTicks, i);
    if (atlas.has(shardId)) {
      const s = place(ctx, pool, atlas, shardId, db.x, sy);
      if (db.scale !== 1) s.scale.set(s.scale.x * db.scale, s.scale.y * db.scale);
      s.alpha = fade;
    }
  }

  // 3. Dark tarnished brass casings
  const casings = ctx.vfx.casings;
  for (let i = 0; i < casings.length; i++) {
    const cs = casings[i]!;
    if (!cs.active) continue;
    const fade = 1 - cs.ageTicks / Math.max(1, cs.maxTicks);
    g.rect(Math.round(cs.x * RENDER_SCALE) - 2, Math.round(cs.y * RENDER_SCALE) - 1, 4, 3).fill(
      gfxFill(cs.color, 0.9 * fade),
    );
  }

  // 4. Pressurized 1× steam jets & blue electrical arcs
  const steamArcs = ctx.vfx.steamArcs;
  for (let i = 0; i < steamArcs.length; i++) {
    const sa = steamArcs[i]!;
    if (!sa.active) continue;
    const t = sa.ageTicks / Math.max(1, sa.maxTicks);
    const fade = 1 - t;
    if (sa.kind === 'electric_arc') {
      const rx = Math.round(sa.x * RENDER_SCALE);
      const ry = Math.round(sa.y * RENDER_SCALE);
      const ex = Math.round(sa.endX * RENDER_SCALE);
      const ey = Math.round(sa.endY * RENDER_SCALE);
      const mx = Math.round((rx + ex) * 0.5 + ((sa.ageTicks & 1) === 0 ? 4 : -4));
      const my = Math.round((ry + ey) * 0.5 + ((sa.ageTicks & 2) === 0 ? 4 : -4));
      g.moveTo(rx, ry).lineTo(mx, my).lineTo(ex, ey).stroke(
        gfxStroke(Math.max(2, sa.width * RENDER_SCALE), sa.color, 0.85 * fade),
      );
      g.moveTo(rx, ry).lineTo(mx, my).lineTo(ex, ey).stroke(gfxStroke(1.5, sa.coreColor, 0.95 * fade));
    } else {
      const steamIdx = Math.min(2, Math.floor(t * 3));
      const steamId: SpriteId = V8_STEAM_JET_IDS[steamIdx]!;
      if (!atlas.has(steamId)) continue;
      const s = place(ctx, pool, atlas, steamId, sa.x, sa.y);
      if (sa.vx !== 0 || sa.vy !== 0) s.rotation = Math.atan2(sa.vy, sa.vx);
      const sc = 0.7 + 0.55 * t;
      s.scale.set(s.scale.x * sc, s.scale.y * sc);
      s.alpha = 0.65 * fade;
    }
  }

  // 5. Brief <= 4-tick enemy muzzle flashes (3-frame oriented sprite in 2 sizes)
  const enemyMuzzles = ctx.vfx.enemyMuzzles;
  for (let i = 0; i < enemyMuzzles.length; i++) {
    const mf = enemyMuzzles[i]!;
    if (!mf.active) continue;
    if (atlas.has(V8_ENEMY_MUZZLE_SM_IDS[0])) {
      const f = Math.min(2, Math.floor((mf.ageTicks / Math.max(1, mf.maxTicks)) * 3)) as 0 | 1 | 2;
      const mId = mf.large ? V8_ENEMY_MUZZLE_LG_IDS[f]! : V8_ENEMY_MUZZLE_SM_IDS[f]!;
      const s = place(ctx, pool, atlas, mId, mf.x, mf.y);
      s.rotation = Math.atan2(mf.dirY, mf.dirX) + QUARTER_TURN;
    }
  }
  pool.fitActors(ctx.root.scale.y);
  pool.end();
}

// L7 (UNFILTERED, UNLIT) ───────────────────────────────────────────
/**
 * Dynamic L7 `Graphics` (IMPLEMENTATION_PLAN_V0.7 §3.2): true-scale hitbox core disc
 * (`pilotHitboxRadiusFx(p) / 256` = `1.50..2.25 px`) with crisp P1/P2 rim, the 45-tick calibration pulse
 * (driven by `VfxSystem` on the `status → 'Alive'` edge / `sector_start`, never by `iFrames`), Precision
 * Dodge Focus corner brackets at `r + 4 px`, dynamic shield rings (`max(13, halfSpanPx + 3)` and `+2` for
 * the second charge) and the dashed graze ring at `effectiveGrazeRadiusFx(p) / 256` (`16..24 px`).
 */
export function drawHitboxes(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const g = ctx.hitboxGraphics;
  clearGraphicsIfNonEmpty(g);
  const reduced = ctx.settings.reducedFlash;
  const dancePoses = pilotPoses(ctx, world, alpha);
  for (const p of world.players) {
    if (!isDrawnPilot(p)) continue;
    const pose = dancePoses[p.pilot]!;
    // Hide L7 hitboxes, graze rings & shield halos cleanly during Stage 1 runway takeoff rollout
    // (so the halo never bleeds over the foreground blast wall) and once Victory Dance implosion lock starts.
    if (pose.hideHitboxAndRings || world.timeline.takeoffTicksRemaining > 0) continue;
    const lx = pose.overrideActive ? pose.x : fx(p.prevX + (p.x - p.prevX) * alpha);
    const ly = pose.overrideActive ? pose.y : fx(p.prevY + (p.y - p.prevY) * alpha);
    const rx = Math.round(lx * RENDER_SCALE);
    const ry = Math.round(ly * RENDER_SCALE);
    const focus = (p.prevInputMask & INPUT_BIT.FOCUS) !== 0;
    const hull = PLANE_HULLS[p.weaponId];
    const v8Rings = v8PlayerRingGeometry(ctx, p, atlas);

    // Shield rings sized to the plane's wingspan (2-shield Bulwark / `sys_hull_heavy_plating` adds ring 2 at +2 px).
    // 1 vs 2 charges must read at a glance: ring 2 is near-full strength and a crisp charge-pip row sits on
    // the 12 o'clock apex of ring 1 (one pip per held charge, never confused with the graze dashes).
    if (p.shieldCharges > 0) {
      const ring1 = v8Rings ? Math.max(v8Rings.shieldRadius, hull.halfSpanPx + 3) : Math.max(13, hull.halfSpanPx + 3);
      const ring2 = ring1 + (v8Rings ? v8Rings.shieldOuterRadius - v8Rings.shieldRadius : 2);
      // p6: match P2's cool white/steel + cyan livery
      const shieldCol = v8Rings && p.pilot === 1 ? 0x3ad4f5 : RUNTIME_COLORS.shieldHalo.color;
      // end p6
      if (v8Rings) {
        const r1 = ring1 * RENDER_SCALE;
        const ha = v8Rings.shieldArcHalfAngle;
        g.moveTo(rx + Math.cos(-ha) * r1, ry + Math.sin(-ha) * r1)
          .arc(rx, ry, r1, -ha, ha)
          .moveTo(rx + Math.cos(Math.PI - ha) * r1, ry + Math.sin(Math.PI - ha) * r1)
          .arc(rx, ry, r1, Math.PI - ha, Math.PI + ha)
          .stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.6));
        const pipSize = 2 * RENDER_SCALE;
        const pipHalf = RENDER_SCALE;
        const dx1 = Math.cos(ha) * r1;
        const dy1 = Math.sin(ha) * r1;
        g.rect(Math.round(rx + dx1 - pipHalf), Math.round(ry - dy1 - pipHalf), pipSize, pipSize)
          .rect(Math.round(rx - dx1 - pipHalf), Math.round(ry - dy1 - pipHalf), pipSize, pipSize)
          .fill(gfxFill(shieldCol, 0.92));
        if (p.shieldCharges > 1) {
          const r2 = ring2 * RENDER_SCALE;
          const ha2 = v8Rings.shieldOuterArcHalfAngle;
          g.moveTo(rx + Math.cos(-ha2) * r2, ry + Math.sin(-ha2) * r2)
            .arc(rx, ry, r2, -ha2, ha2)
            .moveTo(rx + Math.cos(Math.PI - ha2) * r2, ry + Math.sin(Math.PI - ha2) * r2)
            .arc(rx, ry, r2, Math.PI - ha2, Math.PI + ha2)
            .stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.42));
          const dx2 = Math.cos(ha2) * r2;
          const dy2 = Math.sin(ha2) * r2;
          g.rect(Math.round(rx + dx2 - pipHalf), Math.round(ry - dy2 - pipHalf), pipSize, pipSize)
            .rect(Math.round(rx - dx2 - pipHalf), Math.round(ry - dy2 - pipHalf), pipSize, pipSize)
            .fill(gfxFill(shieldCol, 0.92));
        }
      } else {
        g.circle(rx, ry, ring1 * RENDER_SCALE).stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.6));
        if (p.shieldCharges > 1) {
          g.circle(rx, ry, ring2 * RENDER_SCALE).stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.42));
        }
        const pips = Math.min(2, p.shieldCharges);
        const pipY = ry - (pips > 1 ? ring2 : ring1) * RENDER_SCALE - RENDER_SCALE;
        for (let k = 0; k < pips; k++) {
          const pipX = rx + (pips > 1 ? (k === 0 ? -3 : 1) : -1) * RENDER_SCALE;
          g.rect(pipX, pipY, 2 * RENDER_SCALE, 2 * RENDER_SCALE);
        }
        g.fill(gfxFill(shieldCol, 0.92));
      }
    }

    const r = pilotHitboxRadiusFx(p) / FX_SCALE;
    const rPx = r * RENDER_SCALE;
    if (focus) {
      // Dashed graze ring at the pilot's effective graze radius (Graze Radar widens it)
      const radiusFx = hasSystemFlag(p, SYS_FLAG.KNIFE_EDGE) ? SYSTEM_MODULE_PARAMS.knifeEdgeGrazeRadiusFx : effectiveGrazeRadiusFx(p);
      const grazeR = (radiusFx / FX_SCALE) * RENDER_SCALE;
      // Dark under-track keeps the dashes legible over bright terrain / explosions.
      g.circle(rx, ry, grazeR).stroke(gfxStroke(2 * RENDER_SCALE, HUD.pipOutline, 0.26));
      const dashArc = TWO_PI / (GRAZE_RING_DASHES * 2);
      const spin = reduced ? 0 : (ctx.vfx.vfxTick * 0.02) % TWO_PI;
      for (let k = 0; k < GRAZE_RING_DASHES; k++) {
        const a0 = spin + k * 2 * dashArc;
        g.moveTo(rx + Math.cos(a0) * grazeR, ry + Math.sin(a0) * grazeR).arc(rx, ry, grazeR, a0, a0 + dashArc);
      }
      g.stroke(gfxStroke(RENDER_SCALE, HUD.graze, reduced ? 0.66 : 0.72));

      // Crisp 4-corner Precision Dodge brackets hugging the true hitbox at `r + 4 px`
      const br = Math.round((r + 4) * RENDER_SCALE);
      const arm = 2 * RENDER_SCALE;
      const bAlpha = reduced ? 0.72 : 0.86;
      // p6: match P2's cool cyan identity on focus brackets
      const bCol = v8Rings && p.pilot === 1 ? 0x58e4ff : RUNTIME_COLORS.focusBracket.color;
      // end p6
      g.moveTo(rx - br, ry - br + arm).lineTo(rx - br, ry - br).lineTo(rx - br + arm, ry - br)
        .moveTo(rx + br - arm, ry - br).lineTo(rx + br, ry - br).lineTo(rx + br, ry - br + arm)
        .moveTo(rx - br, ry + br - arm).lineTo(rx - br, ry + br).lineTo(rx - br + arm, ry + br)
        .moveTo(rx + br - arm, ry + br).lineTo(rx + br, ry + br).lineTo(rx + br, ry + br - arm)
        .stroke(gfxStroke(RENDER_SCALE, bCol, bAlpha));
    }

    // 45-tick calibration pulse (respawn / sector start): an expanding rim ring that collapses onto the core
    const pulse = ctx.vfx.hitboxCalibrationPulse(p.pilot);
    if (pulse > 0) {
      const ringR = rPx + (reduced ? 3 : 2 + 10 * pulse) * RENDER_SCALE;
      const pulseAlpha = reduced ? 0.6 : 0.35 + 0.55 * pulse;
      g.circle(rx, ry, ringR).stroke(gfxStroke(RENDER_SCALE, HUD.hitboxCore, pulseAlpha));
      // 4 calibration ticks converging on the true hitbox with the ring (pixel-snapped crosshair)
      const tIn = Math.round(ringR + RENDER_SCALE);
      const tOut = tIn + 2 * RENDER_SCALE;
      g.moveTo(rx - tOut, ry).lineTo(rx - tIn, ry)
        .moveTo(rx + tIn, ry).lineTo(rx + tOut, ry)
        .moveTo(rx, ry - tOut).lineTo(rx, ry - tIn)
        .moveTo(rx, ry + tIn).lineTo(rx, ry + tOut)
        .stroke(gfxStroke(RENDER_SCALE, HUD.hitboxCore, pulseAlpha));
    }

    if (focus || pulse > 0 || ctx.settings.alwaysShowHitbox) {
      // p6: cool deep teal hitbox rim for P2
      const rim = p.pilot === 0 ? HUD.hitboxP1Rim : v8Rings ? 0x0c4a62 : HUD.hitboxP2Rim;
      // end p6
      g.circle(rx, ry, rPx + RENDER_SCALE * 0.5).stroke(gfxStroke(RENDER_SCALE, rim, 1));
      g.circle(rx, ry, rPx).fill(gfxFill(HUD.hitboxCore, 1));
    }
  }
}

/** Draw a floating stencil arcade banner (L5 combat alerts or L8 WARNING!/SECTOR CLEAR). */
export function drawArcadeBanner(ctx: PixiRenderer, view: ActiveBannerView, g: Graphics, pool: SpritePool): void {
  drawV8FloatBanner(view, g, pool, ctx.resolveTextTexture);
}

// L8 (UNFILTERED, UNSHAKEN) ────────────────────────────────────────
export function drawHud(ctx: PixiRenderer, frame: RenderFrameInput): void {
  const pool = ctx.hudPool;
  const g = ctx.hudGraphics;
  pool.begin();
  clearGraphicsIfNonEmpty(g);
  const rings = ctx.vfx.rings;
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i]!;
    if (!r.active || r.kind !== 'shatter') continue;
    const { radius, alpha: ra } = VfxSystem.ringState(r);
    const rx = Math.round(r.x * RENDER_SCALE);
    const ry = Math.round(r.y * RENDER_SCALE);
    g.circle(rx, ry, radius * RENDER_SCALE).stroke(
      gfxStroke(2 * RENDER_SCALE, RUNTIME_COLORS.shatterRing.color, ra * 0.8),
    );
    g.circle(rx, ry, Math.max(1, radius - 2) * RENDER_SCALE).stroke(
      gfxStroke(RENDER_SCALE, RUNTIME_COLORS.shatterCore.color, ra),
    );
  }
  // Zero-bullet ceremonial arcade banners (`boss_warning` ONLY when bullet-clear, `sector_clear`) on L8 upper-mid band
  const bullets = frame.world.pools.enemyBullets;
  const hasLiveBullets = nextLiveBullet(bullets, 0) < bullets.length;
  const l8Banner = ctx.vfx.banners.getLayerBanner('L8_InWorldHUD', ctx.settings.reducedFlash, hasLiveBullets);
  if (l8Banner) {
    drawArcadeBanner(ctx, l8Banner, g, pool);
  }
  const suppressLegacyBanner = l8Banner !== null || ctx.vfx.banners.isBossWarningActive();
  const callouts = ctx.vfx.callouts;
  for (let i = 0; i < callouts.length; i++) {
    const c = callouts[i]!;
    if (!c.active || c.layer !== 'L8_InWorldHUD') continue;
    if (c.banner && suppressLegacyBanner) continue;
    // Strictly respect `settings.reducedFlash` (zero unconditional blink!).
    if (c.banner && !ctx.settings.reducedFlash && ((c.ageTicks >> 3) & 1) === 1) continue;
    const texScale: 1 | 2 = c.scale >= 2 ? 2 : 1;
    const s = pool.next(textTexture(ctx, c.text, c.color, texScale));
    const minY = frame.world.boss.active ? 28 + Math.ceil(6 * c.scale) : 0;
    const cy = c.banner ? c.y : Math.max(minY, c.y); // a6 (end a6)
    s.position.set(Math.round(c.x * RENDER_SCALE), Math.round(cy * RENDER_SCALE));
    if (texScale === 1 && c.scale !== 1) {
      s.scale.set(c.scale, c.scale);
    }
    const fade = c.banner ? 1 : Math.min(1, ((c.maxTicks - c.ageTicks) / c.maxTicks) * 3);
    s.alpha = fade;
  }
  if (ctx.coverageOverlay) {
    // Throttle F3 coverage readout text texture refresh to ~4 Hz (every 15 ticks or on toggle)
    // so the 96-entry text cache does not thrash every frame.
    if (
      ctx.lastCoverageHudText === '' ||
      frame.world.tick < ctx.lastCoverageHudTick ||
      frame.world.tick - ctx.lastCoverageHudTick >= 15
    ) {
      ctx.lastCoverageHudTick = frame.world.tick;
      const cov = ctx.lastCoverage;
      ctx.lastCoverageHudText = `COV ${(cov.coverageRatio * 100).toFixed(1)}% ${cov.coveredPx}`;
    }
    const s = pool.next(textTexture(ctx, ctx.lastCoverageHudText, RUNTIME_COLORS.debugReadout.color));
    s.anchor.set(1, 0);
    s.position.set(RENDER_W - 2 * RENDER_SCALE, 2 * RENDER_SCALE);
  }
  ctx.latencyMarker.visible = ctx.latencyMarkerEnabled && frame.inputFrame === true;
  pool.end();
}

/** L0 regional air stamps stay below ground decals, hulls and unfiltered air shadows. */
export function createAirStamp(ctx: PixiRenderer): AirStamp {
  return (id, x, y, w, h, alpha, tint = 0xffffff) => {
    if (!ctx.atlas?.has(id)) return;
    const s = ctx.cloudPool.next(ctx.atlas.get(id));
    s.anchor.set(0);
    s.position.set(Math.round(x - w / 2) * RENDER_SCALE, Math.round(y - h / 2) * RENDER_SCALE);
    s.scale.set(w * RENDER_SCALE / s.texture.width, h * RENDER_SCALE / s.texture.height);
    s.alpha = Math.min(CLOUD_SHADOW_MAX_ALPHA, alpha);
    s.tint = tint;
  };
}
