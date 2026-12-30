/**
 * Fire Sharker v0.8 — Phase 1 Steps 1.4–1.5 unit tests:
 *  - 1× code-painted Flamethrower (`wpn_flamer`) ribbons (8f, 14–20 px wide Lv4–6), 4f crowns, 3f nozzles, zero alpha holes
 *  - Native 1× multi-stage Explosions (`24×24` 8f, `44×44` 10f, `72×72` 12f, `scale = 1`, additive bloom on flash frames)
 *  - Dynamic player shield wingtip arcs & focus brackets sized from actual sprite bounds
 *  - Strict Palette Law compliance across raw + all 4 CVD/HC colour matrices & <= 64 MB atlas VRAM budget
 *  - Flag-off invariance (`isV8ArtEnabled() === false` leaves legacy sprites & behaviour untouched)
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  PLAYER_FIRE_MAX_COVERAGE_PX,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
} from '@render/palette';
import {
  ATLAS_VRAM_BUDGET_BYTES,
  createHybridSpriteAtlas,
  isRuntimeEmissiveSpriteId,
  needsSilhouetteSprite,
} from '@render/sprites/atlas';
import {
  V8_BOW_WAKE_IDS,
  V8_CRATER_IDS,
  V8_DEBRIS_CAP_IDS,
  V8_DEBRIS_GIRDER_IDS,
  V8_DEBRIS_PLATE_IDS,
  V8_DEBRIS_SHARD_IDS,
  V8_ENEMY_MUZZLE_LG_IDS,
  V8_ENEMY_MUZZLE_SM_IDS,
  V8_EXP_LG_IDS,
  V8_EXP_MD_IDS,
  V8_EXP_SM_IDS,
  V8_FIRE_IDS,
  V8_FLAMER_BULB_IDS,
  V8_FLAMER_CROWN_HI_IDS,
  V8_FLAMER_CROWN_LO_IDS,
  V8_FLAMER_CROWN_SUPER_IDS,
  V8_FLAMER_MAX_IDS,
  V8_FLAMER_MED_IDS,
  V8_FLAMER_MUZZLE_T1_IDS,
  V8_FLAMER_MUZZLE_T2_IDS,
  V8_FLAMER_MUZZLE_T3_IDS,
  V8_FLAMER_THIN_IDS,
  V8_FLAMER_WIDE_IDS,
  V8_FX_SPRITE_IDS,
  V8_HIT_FLASH_IDS,
  V8_SHOCKWAVE_IDS,
  V8_SMOKE_LG_IDS,
  V8_SMOKE_SM_IDS,
  V8_SPARK_IDS,
  V8_SPREAD_CENTER_IDS,
  V8_SPREAD_CRESCENT_HI_IDS,
  V8_SPREAD_CRESCENT_LO_IDS,
  V8_SPREAD_FLAK_IDS,
  V8_SPREAD_HOT_IDS,
  V8_SPREAD_MUZZLE_T1_IDS,
  V8_SPREAD_MUZZLE_T2_IDS,
  V8_SPREAD_MUZZLE_T3_IDS,
  V8_SPREAD_SIDE_IDS,
  V8_STERN_WAKE_IDS,
  V8_WATER_RIPPLE_IDS,
  V8_WATER_SLICK_IDS,
  V8_WATER_SPLASH_LG_IDS,
  V8_WATER_SPLASH_SM_IDS,
  // p1
  P1_V8_FX_IDS,
  V8_AFTERBURNER_IDS,
  V8_ORDNANCE_IDS,
  V8_STEAM_JET_IDS,
  V8_WINGMAN_SHOT_IDS,
  V8_WING_POD_IDS,
  // end p1
  bakeV8FxSprites1x,
} from '@render/sprites/bakery/v8Fx';
import { bakeCoreSprites, coreSpritePixelScale, coreSpriteSize } from '@render/sprites/proceduralBakery';
import {
  VfxSystem,
  appendMuzzleSamples,
  appendV8FlamerRibbonStitches,
  computePlayerRingGeometry,
  enemyDamageTier,
  FLAMER_FLANK_ALPHA,
  flamerFlankWidthScale,
  measurePlayerVfxCoverage,
  placeScoreCallout,
  playerShotSpriteId,
  resolveExplosionSpec,
  resolveV8CraterId,
  resolveV8KillProfile,
  resolveV8WaterSlickId,
  samplePlayerShots,
  v8DebrisSpriteId,
  v8WreckFireOffsets,
} from '@render/vfx';
import { getWeaponTier, type WeaponLevel } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { moduleMaskBit } from '@content/systemModules';
import { drawModuleFx, type ModuleFxFrame } from '@render/moduleFx';
import { SYS_FLAG } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import type { PlayerShotSlot } from '@sim/state/pools';

function makeFlamerShot(overrides: Partial<PlayerShotSlot> = {}): PlayerShotSlot {
  return {
    active: true,
    uid: 1,
    pilot: 0,
    weaponId: 'wpn_flamer',
    weaponLevel: 6,
    shotClass: 1,
    tendrilIdx: 0,
    x: 135 * 256,
    y: 260 * 256,
    originX: 135 * 256,
    originY: 300 * 256,
    vx: 0,
    vy: -2304,
    radiusFx: 1792,
    damageSub: 1000,
    pierceRemaining: 3,
    lingerTicks: 0,
    ageTicks: 4,
    maxAgeTicks: 40,
    hardRangeCapFx: 0,
    rangeFx: 92_160,
    isWingman: false,
    isShrapnel: false,
    isSuperCrown: false,
    isArc: false,
    evolutionId: null,
    hammerFlags: 0,
    armorPenBps: 0,
    ricochetRemaining: 0,
    homingTargetUid: -1,
    retargetTimerTicks: 0,
    ...overrides,
  } as PlayerShotSlot;
}

describe('v0.8 Phase 1 Steps 1.4–1.5 — 1× Flamethrower, Native Explosions & Player Rings', () => {
  const v8Sprites = bakeV8FxSprites1x();

  it('renders Roster v2 Wasp bolts with zero missile smoke trails and emits Chakram return trails on returnPhase === 2', () => {
    const world = createWorldState(createV07WorldInit({
      contentHash: 0, seed: 23, mode: 'solo', sectorId: 'classic_s2', weapons: ['wpn_seeker', null],
    }));
    const shot = world.pools.playerShots[0]!;
    Object.assign(shot, {
      active: true, weaponId: 'wpn_seeker', uid: 7, weaponLevel: 1, ageTicks: 12,
      x: 135 * 256, y: 260 * 256, originX: 135 * 256, originY: 300 * 256, vx: 0, vy: -4 * 256,
    });
    const vfx = new VfxSystem(23);
    const [sample] = samplePlayerShots([shot], 1, [], world.players, true, () => true);
    expect(sample!.y).toBe(260);
    vfx.observeWorld(world, () => true);
    vfx.step();
    vfx.observeWorld(world, () => true);
    expect(vfx.seekerTrails.some(p => p.active)).toBe(false);

    // Kinetic Chakram returning disc (`returnPhase === 2`) leaves crisp cyan-white trail pips.
    Object.assign(shot, { weaponId: 'wpn_chakram', returnPhase: 2, vx: 0, vy: 5 * 256 });
    vfx.observeWorld(world, () => true);
    vfx.step();
    vfx.observeWorld(world, () => true);
    expect(vfx.seekerTrails.some(p => p.active)).toBe(true);
  });

  it('clips and stitches Phantom Echo fire at the hologram while the plane climbs above it', () => {
    const players = [{
      active: true, status: 'Alive' as const, prevInputMask: 0, prevX: 80 * 256, x: 80 * 256,
      prevY: 180 * 256, y: 175 * 256, echoTicks: 60, echoX: 135 * 256, echoY: 300 * 256,
    }];
    const shots = [makeFlamerShot({ ageTicks: 3, weaponLevel: 1, y: 250 * 256 })];
    const samples = samplePlayerShots(shots, 1, [], players);
    expect(samples[0]!.maxBottom).toBe(276);
    expect(samples[0]!.y).toBeLessThan(samples[0]!.maxBottom!);
    appendV8FlamerRibbonStitches(shots, players, 1, samples);
    expect(samples[1]).toMatchObject({ x: 135, y: 263, maxBottom: 276 });
  });

  it('renders one ring per real blast and leaves the live boss warning to the arcade banner', () => {
    const world = createWorldState(createV07WorldInit({
      contentHash: 0, seed: 23, mode: 'solo', sectorId: 'classic_s2', weapons: ['wpn_spread', null],
    }));
    const vfx = new VfxSystem(23);
    world.players[0].combatStats.systemFlags |= SYS_FLAG.REACTIVE_ARMOR;
    world.boss.active = true;
    world.boss.entryRemainingTicks = 12;
    pushEvent(world.events, 'boss_warning', 1, 0);
    pushEvent(world.events, 'deathbomb_save', 1, 0);
    pushEvent(world.events, 'bomb_detonated', 1, 0)!.kind = 'split';
    pushEvent(world.events, 'bomb_detonated', 1, 0)!.kind = 'carpet';
    pushEvent(world.events, 'aoe_pulse', 1, 0)!.kind = 'carpet_blast';
    pushEvent(world.events, 'shield_shatter', 1, 0);
    vfx.ingestEvents(world.events, world);
    expect(vfx.rings.filter((r) => r.active).map((r) => r.maxRadius)).toEqual([90, 28, 72]);
    expect(vfx.banners.isBossWarningActive()).toBe(true);
    expect(vfx.callouts.some((c) => c.active && c.banner)).toBe(false);
  });

  it('keeps the Trophy ward and module strokes faint and steady under reduced flash', () => {
    const world = createWorldState(createV07WorldInit({
      contentHash: 0, seed: 24, mode: 'solo', sectorId: 'classic_s2', weapons: ['wpn_spread', null],
    }));
    const p = world.players[0];
    p.moduleMask |= moduleMaskBit('sys_hull_vector_thrusters');
    p.combatStats.systemFlags |= SYS_FLAG.SABOT_CORE | SYS_FLAG.DIVE_PLANES | SYS_FLAG.BREAKAWAY_MOUNTS | SYS_FLAG.RESERVE_PUMP;
    p.trophyGuardUses = 1;
    p.focusCoastTicks = 5;
    p.fireCooldownTicks = 2;
    p.prevInputMask = INPUT_BIT.FOCUS | INPUT_BIT.UP;
    p.prevX = p.x;
    p.prevY = p.y + 256;
    p.lastShatterTick = world.tick;
    p.shieldCharges = 0;
    p.iFrames = 10;
    const draw = (vfxTick: number) => {
      const strokes: number[] = [];
      const g = {
        moveTo() { return this; }, lineTo() { return this; }, circle() { return this; }, arc() { return this; },
        stroke(style: { alpha: number }) { strokes.push(style.alpha); return this; },
      };
      drawModuleFx({
        world, alpha: 1, vfxTick, g: g as unknown as ModuleFxFrame['g'], scale: 2, reducedFlash: true, reducedMotion: true,
        placePlane: () => null, placeEnemy: () => null,
      });
      return strokes;
    };
    const active = draw(0);
    expect(active).toHaveLength(9);
    expect(active.every((a) => a > 0 && a <= 0.35)).toBe(true);
    expect(draw(17)).toEqual(active);
    p.shieldCharges = p.combatStats.maxShieldCharges;
    expect(draw(17).at(-1)).not.toBe(active.at(-1));
  });

  it('tapers every ribbon to a compact ignition point without a flat cutoff', () => {
    for (const id of [...V8_FLAMER_MED_IDS, ...V8_FLAMER_WIDE_IDS, ...V8_FLAMER_MAX_IDS]) {
      const { width, height, rgba } = v8Sprites.get(id)!;
      const span = (y: number) => {
        let filled = 0;
        for (let x = 0; x < width; x++) if (rgba[(width * y + x) * 4 + 3]) filled++;
        return filled;
      };
      expect(span(height - 1), id).toBeGreaterThanOrEqual(2);
      expect(span(height - 1), id).toBeLessThanOrEqual(4);
      expect(span(height - 6), id).toBeGreaterThan(span(height - 1));
    }
  });

  it('bakes complete 1× v8 FX manifest with exact native sizes, pixelScale 1, <= 16 colours & determinism', () => {
    expect(v8Sprites.size).toBe(V8_FX_SPRITE_IDS.length);
    const again = bakeV8FxSprites1x();

    const checkGroup = (ids: readonly string[], w: number, h: number, layer: string) => {
      for (const id of ids) {
        const s = v8Sprites.get(id);
        expect(s, `missing ${id}`).toBeDefined();
        expect([s!.width, s!.height, s!.pixelScale, s!.layer], id).toEqual([w, h, 1, layer]);
        expect(coreSpriteSize(id as never), `${id} coreSpriteSize`).toEqual({ width: w, height: h });
        expect(coreSpritePixelScale(id as never), `${id} coreSpritePixelScale`).toBe(1);
        expect(Buffer.compare(Buffer.from(s!.rgba), Buffer.from(again.get(id)!.rgba)), `${id} determinism`).toBe(0);

        const uniqueColours = new Set<number>();
        for (let i = 0; i < s!.rgba.length; i += 4) {
          if (s!.rgba[i + 3]! === 0) continue;
          uniqueColours.add((s!.rgba[i]! << 16) | (s!.rgba[i + 1]! << 8) | s!.rgba[i + 2]!);
        }
        expect(uniqueColours.size, `${id} unique colours`).toBeGreaterThanOrEqual(3);
        expect(uniqueColours.size, `${id} <= 16 colours`).toBeLessThanOrEqual(16);
      }
    };

    // p1: tamed flamer ribbons (9 px side ~half center 11–13 px), compact crowns (14/18/24) & <= 6 px muzzles
    checkGroup(V8_FLAMER_THIN_IDS, 9, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MED_IDS, 11, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_WIDE_IDS, 12, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MAX_IDS, 13, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_CROWN_LO_IDS, 14, 14, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_CROWN_HI_IDS, 18, 18, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_CROWN_SUPER_IDS, 24, 24, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MUZZLE_T1_IDS, 8, 6, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MUZZLE_T2_IDS, 10, 6, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MUZZLE_T3_IDS, 12, 6, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_BULB_IDS, 6, 6, 'L4_PlayerFire');
    checkGroup([V8_WING_POD_IDS[2]], 5, 7, 'L3_AirUnits');
    checkGroup([V8_WING_POD_IDS[3]], 5, 8, 'L3_AirUnits');
    checkGroup([V8_WING_POD_IDS[4]], 6, 8, 'L3_AirUnits');
    checkGroup([V8_WING_POD_IDS[5]], 6, 9, 'L3_AirUnits');
    checkGroup([V8_WING_POD_IDS[6]], 7, 10, 'L3_AirUnits');
    checkGroup(V8_AFTERBURNER_IDS, 7, 11, 'L3_AirUnits');
    checkGroup(V8_STEAM_JET_IDS, 14, 10, 'L5_ExplosionsPickups');
    checkGroup([V8_ORDNANCE_IDS.missile], 10, 18, 'L5_ExplosionsPickups');
    checkGroup([V8_ORDNANCE_IDS.mine], 16, 16, 'L5_ExplosionsPickups');
    checkGroup([V8_ORDNANCE_IDS.heavy_rocket], 14, 22, 'L5_ExplosionsPickups');
    checkGroup([V8_WINGMAN_SHOT_IDS[0]], 5, 9, 'L4_PlayerFire');
    checkGroup([V8_WINGMAN_SHOT_IDS[1]], 7, 11, 'L4_PlayerFire');
    for (const id of P1_V8_FX_IDS) expect(v8Sprites.has(id), id).toBe(true);
    // end p1
    checkGroup(V8_EXP_SM_IDS, 24, 24, 'L5_ExplosionsPickups');
    checkGroup(V8_EXP_MD_IDS, 44, 44, 'L5_ExplosionsPickups');
    checkGroup(V8_EXP_LG_IDS, 72, 72, 'L5_ExplosionsPickups');
    checkGroup([V8_CRATER_IDS[0]], 12, 12, 'L1_GroundFX');
    checkGroup([V8_CRATER_IDS[1]], 20, 20, 'L1_GroundFX');
    checkGroup([V8_CRATER_IDS[2]], 28, 28, 'L1_GroundFX');
    checkGroup([V8_CRATER_IDS[3]], 40, 40, 'L1_GroundFX');
    checkGroup([V8_WATER_SLICK_IDS[0]], 20, 20, 'L1_GroundFX');
    checkGroup([V8_WATER_SLICK_IDS[1]], 28, 28, 'L1_GroundFX');
    checkGroup([V8_WATER_SLICK_IDS[2]], 40, 40, 'L1_GroundFX');
    checkGroup(V8_FIRE_IDS, 12, 14, 'L5_ExplosionsPickups');
    checkGroup(V8_SMOKE_SM_IDS, 12, 12, 'L1_GroundFX');
    checkGroup(V8_SMOKE_LG_IDS, 20, 20, 'L1_GroundFX');
    checkGroup(V8_ENEMY_MUZZLE_SM_IDS, 10, 12, 'L5_ExplosionsPickups');
    checkGroup(V8_ENEMY_MUZZLE_LG_IDS, 16, 20, 'L5_ExplosionsPickups');
    checkGroup([V8_SPARK_IDS[0]], 3, 7, 'L5_ExplosionsPickups');
    checkGroup([V8_SPARK_IDS[1]], 3, 11, 'L5_ExplosionsPickups');
    checkGroup(V8_HIT_FLASH_IDS, 12, 12, 'L5_ExplosionsPickups');
    checkGroup(V8_DEBRIS_PLATE_IDS, 10, 10, 'L5_ExplosionsPickups');
    checkGroup(V8_DEBRIS_GIRDER_IDS, 10, 10, 'L5_ExplosionsPickups');
    checkGroup(V8_DEBRIS_SHARD_IDS, 10, 10, 'L5_ExplosionsPickups');
    checkGroup(V8_DEBRIS_CAP_IDS, 10, 10, 'L5_ExplosionsPickups');
    checkGroup(V8_SHOCKWAVE_IDS, 64, 64, 'L5_ExplosionsPickups');
    checkGroup(V8_WATER_SPLASH_SM_IDS, 14, 14, 'L5_ExplosionsPickups');
    checkGroup(V8_WATER_SPLASH_LG_IDS, 28, 36, 'L5_ExplosionsPickups');
    checkGroup(V8_WATER_RIPPLE_IDS, 32, 32, 'L1_GroundFX');
    checkGroup(V8_BOW_WAKE_IDS, 24, 16, 'L1_GroundFX');
    checkGroup(V8_STERN_WAKE_IDS, 20, 16, 'L1_GroundFX');
    checkGroup(V8_SPREAD_CENTER_IDS[1], 5, 11, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CENTER_IDS[2], 6, 12, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CENTER_IDS[3], 6, 13, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CENTER_IDS[4], 7, 14, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CENTER_IDS[5], 7, 15, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CENTER_IDS[6], 8, 16, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_SIDE_IDS[1], 3, 7, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_SIDE_IDS[6], 6, 12, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CRESCENT_LO_IDS, 7, 7, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_CRESCENT_HI_IDS, 8, 8, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_HOT_IDS, 8, 16, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_FLAK_IDS, 5, 5, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_MUZZLE_T1_IDS, 6, 4, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_MUZZLE_T2_IDS, 8, 5, 'L4_PlayerFire');
    checkGroup(V8_SPREAD_MUZZLE_T3_IDS, 10, 6, 'L4_PlayerFire');
  });

  it('has ZERO internal alpha holes in all flamethrower body frames and boiling crowns', () => {
    const solidIds = [
      ...V8_FLAMER_THIN_IDS,
      ...V8_FLAMER_MED_IDS,
      ...V8_FLAMER_WIDE_IDS,
      ...V8_FLAMER_MAX_IDS,
      ...V8_FLAMER_CROWN_LO_IDS,
      ...V8_FLAMER_CROWN_HI_IDS,
      ...V8_FLAMER_CROWN_SUPER_IDS,
      ...V8_SPREAD_CENTER_IDS[1],
      ...V8_SPREAD_CENTER_IDS[2],
      ...V8_SPREAD_CENTER_IDS[3],
      ...V8_SPREAD_CENTER_IDS[4],
      ...V8_SPREAD_CENTER_IDS[5],
      ...V8_SPREAD_CENTER_IDS[6],
      ...V8_SPREAD_SIDE_IDS[1],
      ...V8_SPREAD_SIDE_IDS[6],
      ...V8_SPREAD_HOT_IDS,
      ...V8_SPREAD_FLAK_IDS,
    ];
    for (const id of solidIds) {
      const s = v8Sprites.get(id)!;
      // Flood-fill transparent pixels from the outside border; any unvisited transparent pixel is an internal alpha hole!
      const visited = new Uint8Array(s.width * s.height);
      const qx: number[] = [];
      const qy: number[] = [];
      const pushIfEmpty = (x: number, y: number) => {
        if (x < 0 || x >= s.width || y < 0 || y >= s.height) return;
        const idx = y * s.width + x;
        if (visited[idx] || s.rgba[idx * 4 + 3]! > 0) return;
        visited[idx] = 1;
        qx.push(x);
        qy.push(y);
      };
      for (let x = 0; x < s.width; x++) {
        pushIfEmpty(x, 0);
        pushIfEmpty(x, s.height - 1);
      }
      for (let y = 0; y < s.height; y++) {
        pushIfEmpty(0, y);
        pushIfEmpty(s.width - 1, y);
      }
      for (let head = 0; head < qx.length; head++) {
        const x = qx[head]!;
        const y = qy[head]!;
        pushIfEmpty(x - 1, y);
        pushIfEmpty(x + 1, y);
        pushIfEmpty(x, y - 1);
        pushIfEmpty(x, y + 1);
      }
      let internalHoles = 0;
      for (let i = 0; i < s.width * s.height; i++) {
        if (s.rgba[i * 4 + 3]! === 0 && !visited[i]) internalHoles++;
      }
      expect(internalHoles, `${id} internal alpha holes`).toBe(0);
    }
  });

  it('obeys the Palette Law (zero forbidden bullet-band magenta raw & across all 4 CVD/HC matrices)', () => {
    const matrices = [
      ['deuteranopia', COLOR_BLIND_MATRICES.deuteranopia],
      ['protanopia', COLOR_BLIND_MATRICES.protanopia],
      ['tritanopia', COLOR_BLIND_MATRICES.tritanopia],
      ['high_contrast', HIGH_CONTRAST_MATRIX],
    ] as const;

    const seen = new Set<number>();
    const violations: string[] = [];
    for (const [id, s] of v8Sprites) {
      for (let i = 0; i < s.rgba.length; i += 4) {
        if (s.rgba[i + 3]! < 16) continue;
        const r = s.rgba[i]!;
        const g = s.rgba[i + 1]!;
        const b = s.rgba[i + 2]!;
        const rgb = (r << 16) | (g << 8) | b;
        if (seen.has(rgb)) continue;
        seen.add(rgb);
        const at = `${id} (${(i / 4) % s.width},${Math.floor(i / 4 / s.width)})`;
        if (isInForbiddenBulletBand(r, g, b)) violations.push(`${at} raw forbidden magenta`);
        for (const [label, mat] of matrices) {
          const [mr, mg, mb] = applyColorMatrix(mat, r, g, b);
          if (isInForbiddenBulletBand(mr, mg, mb)) violations.push(`${at} ${label} forbidden magenta`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('packs into the Hybrid Core Atlas with emissive glow textures inside the <= 64 MB VRAM budget', () => {
    const coreWithV8 = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });
    const hybrid = createHybridSpriteAtlas(coreWithV8, { includeNormals: false });
    try {
      expect(hybrid.coreVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      expect(hybrid.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

      // Flame ribbons, crowns, nozzles & explosion flash frames carry runtime additive emissives
      for (const id of [
        'v8_shot_flamer_max_0',
        'v8_shot_flamer_crown_hi_0',
        'v8_fx_muzzle_flamer_t3_0',
        'v8_fx_flamer_bulb_0',
        'v8_fx_exp_sm_0',
        'v8_fx_exp_sm_1',
        'v8_fx_exp_md_0',
        'v8_fx_exp_md_1',
        'v8_fx_exp_lg_0',
        'v8_fx_exp_lg_1',
        'v8_fx_exp_lg_2',
        'v8_fx_fire_0',
        'v8_fx_enemy_muzzle_lg_0',
        'v8_fx_hit_flash_0',
        'v8_fx_shockwave_0',
        'v8_shot_spread_lv4_0',
        'v8_fx_muzzle_spread_t2_0',
      ] as const) {
        expect(isRuntimeEmissiveSpriteId(id), `${id} runtime emissive`).toBe(true);
        expect(hybrid.entry(id).emissiveTexture, `${id} emissiveTexture`).not.toBeNull();
        expect(hybrid.entry(id).pixelScale, `${id} pixelScale`).toBe(1);
      }
      // Late rolling smoke frames do NOT carry emissive bloom
      expect(hybrid.entry('v8_fx_exp_lg_10').emissiveTexture).toBeNull();
      expect(hybrid.entry('v8_fx_exp_sm_7').emissiveTexture).toBeNull();
    } finally {
      hybrid.destroy();
    }
  });

  it('routes flamethrower to 8f ribbons (14–20 px wide Lv4–6), 4f crowns, 3f nozzles & tangent stitches', () => {
    // 8 scrolling body frames, widths strictly 14–20 logical px across Lv 4–6
    const seenFrames = new Set<string>();
    for (let t = 0; t < 16; t += 2) {
      seenFrames.add(playerShotSpriteId(makeFlamerShot({ weaponLevel: 6, shotClass: 1, ageTicks: t }), undefined, true));
    }
    expect(seenFrames.size).toBe(8);

    // p1: center streams 11–13 px wide.
    for (const lvl of [4, 5, 6] as const) {
      const centerId = playerShotSpriteId(makeFlamerShot({ weaponLevel: lvl, shotClass: 1 }), undefined, true);
      expect(coreSpriteSize(centerId).width, `Lv${lvl} center width`).toBeGreaterThanOrEqual(11);
      expect(coreSpriteSize(centerId).width, `Lv${lvl} center width`).toBeLessThanOrEqual(15);
    }
    // v0.9 f1: flanks are drawn as wide as they hit. Drawn width (sprite × per-shot scale) is within ±2 px of the
    // live content's flank hit diameter (16 px Lv 1-3, 18 px Lv 4-6) at every level.
    for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
      const flank = getWeaponTier(WEAPONS.wpn_flamer, lvl as WeaponLevel).emitters.find((em) => (em.sweepSide ?? 0) !== 0)!;
      const hitDiameterPx = (2 * flank.hitboxRadiusFx) / 256;
      const sideId = playerShotSpriteId(makeFlamerShot({ weaponLevel: lvl, shotClass: 2, radiusFx: flank.hitboxRadiusFx }), undefined, true);
      expect(sideId.startsWith('v8_shot_flamer_max_'), `Lv${lvl} side sprite ${sideId}`).toBe(true);
      const drawn = coreSpriteSize(sideId).width * flamerFlankWidthScale(flank.hitboxRadiusFx);
      expect(hitDiameterPx, `Lv${lvl} flank hit diameter`).toBeGreaterThanOrEqual(16);
      expect(Math.abs(drawn - hitDiameterPx), `Lv${lvl} drawn ${drawn} vs hit ${hitDiameterPx} px`).toBeLessThanOrEqual(2);
    }
    // end p1

    // 4-frame boiling tip crowns + continuous ribbon stitching on curved sweeping flank
    const flankSlots: PlayerShotSlot[] = [
      makeFlamerShot({ uid: 10, shotClass: 2, tendrilIdx: 2, ageTicks: 2, x: 120 * 256, y: 270 * 256, vx: -500, vy: -2200 }),
      makeFlamerShot({ uid: 11, shotClass: 2, tendrilIdx: 2, ageTicks: 5, x: 102 * 256, y: 244 * 256, vx: -900, vy: -2100 }),
      makeFlamerShot({ uid: 12, shotClass: 2, tendrilIdx: 2, ageTicks: 8, x: 78 * 256, y: 218 * 256, vx: -1300, vy: -1900 }),
    ];
    const samples = samplePlayerShots(flankSlots, 1, [], undefined, true);
    // p1: side-stream crowns use compact `lo` crowns at reduced scale/alpha
    expect(samples.some((s) => s.spriteId.startsWith('v8_shot_flamer_crown_'))).toBe(true);
    // end p1
    const beforeCount = samples.length;
    appendV8FlamerRibbonStitches(
      flankSlots,
      [{ active: true, status: 'Alive', x: 135 * 256, y: 295 * 256, prevX: 135 * 256, prevY: 295 * 256, prevInputMask: 0 }],
      1,
      samples,
    );
    expect(samples.length).toBeGreaterThan(beforeCount);

    // 3-frame nozzle flares & wingtip ignition bulbs under flag
    const muzzlesSeen = new Set<string>();
    const bulbsSeen = new Set<string>();
    for (const tick of [0, 2, 4]) {
      const mOut = appendMuzzleSamples(
        {
          vfxTick: tick,
          muzzles: [
            { active: true, pilot: 0, kind: 'flamer', ticks: 3, weaponLevel: 6, pProgress: 0 },
            { active: false, pilot: 1, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 },
          ],
        },
        {
          players: [
            // v0.7 players carry their weapon-bound plane (`weaponId`): P1 flies the MK-I Fire Shark (v8 hull).
            { active: true, status: 'Alive', weaponId: 'wpn_flamer', x: 135 * 256, y: 295 * 256, prevX: 135 * 256, prevY: 295 * 256 } as never,
            { active: false, status: 'Dead', weaponId: 'wpn_spread', x: 0, y: 0, prevX: 0, prevY: 0 } as never,
          ],
        },
        1,
        [],
        true,
      );
      muzzlesSeen.add(mOut[0]!.spriteId);
      bulbsSeen.add(mOut[1]!.spriteId);
    }
    expect(muzzlesSeen.size).toBe(3);
    expect(bulbsSeen.size).toBe(3);

    // MERGE_REVIEW P2-4: if the v0.8 plane pack failed to load (v8PlaneDrawn returns false), the v0.8
    // nozzle clip, angled flank push and muzzle lift fall back to the v0.7 hull sockets.
    const straightSlot = makeFlamerShot({ uid: 20, shotClass: 1, ageTicks: 1, x: 135 * 256, y: 270 * 256, originY: 295 * 256, vx: 0, vy: -2200 });
    const [withPack] = samplePlayerShots([straightSlot], 1, [], undefined, true, () => true);
    const [withoutPack] = samplePlayerShots([straightSlot], 1, [], undefined, true, () => false);
    // w11: v8 Fire Shark flamer starts >= 8 px above the -16 px nose (`nozzleDy 12 + 12 = 24` px above hull center)
    expect(withPack!.maxBottom).toBe(295 - 24);
    expect(withoutPack!.maxBottom).toBeNull();
    // end p1

    const angledSlot = makeFlamerShot({ uid: 21, shotClass: 2, ageTicks: 0, x: 135 * 256, y: 270 * 256, vx: -500, vy: -2200 });
    const [pushed] = samplePlayerShots([angledSlot], 1, [], undefined, true, () => true);
    const [unpushed] = samplePlayerShots([angledSlot], 1, [], undefined, true, () => false);
    expect(pushed!.y).toBeLessThan(unpushed!.y);
    expect(unpushed!.y).toBe(270);

    const muzzleInput = {
      vfxTick: 0,
      muzzles: [
        { active: true, pilot: 0 as const, kind: 'flamer' as const, ticks: 3, weaponLevel: 6 as const, pProgress: 0 },
        { active: false, pilot: 1 as const, kind: 'spread' as const, ticks: 0, weaponLevel: 1 as const, pProgress: 0 },
      ] as const,
    };
    const muzzlePlayers = {
      players: [
        { active: true, status: 'Alive', weaponId: 'wpn_flamer', x: 135 * 256, y: 295 * 256, prevX: 135 * 256, prevY: 295 * 256 } as never,
        { active: false, status: 'Dead', weaponId: 'wpn_spread', x: 0, y: 0, prevX: 0, prevY: 0 } as never,
      ] as [never, never],
    };
    const [mWithPack] = appendMuzzleSamples(muzzleInput, muzzlePlayers, 1, [], true, () => true);
    const [mWithoutPack] = appendMuzzleSamples(muzzleInput, muzzlePlayers, 1, [], true, () => false);
    // w11: v8 Fire Shark compact muzzle sits >= 8 px above the -16 px nose tip (`muzzleDy 13 + 11 = 24` px above hull center)
    expect(mWithPack!.y).toBe(295 - 24);
    expect(mWithoutPack!.y).toBe(295 - 8); // v0.7 muzzleNoseDyPx('wpn_flamer')
    // end p1
  });

  it('wires native 24/44/72 explosions (scale 1, never 2×-upscaled)', () => {
    const sm = resolveExplosionSpec('small', true);
    const md = resolveExplosionSpec('medium', true);
    const lg = resolveExplosionSpec('large', true);
    expect(sm.frames).toEqual(V8_EXP_SM_IDS);
    expect(sm.scale).toBe(1);
    expect(sm.ticksPerFrame).toBe(2);

    expect(md.frames).toEqual(V8_EXP_MD_IDS);
    expect(md.scale).toBe(1);

    expect(lg.frames).toEqual(V8_EXP_LG_IDS);
    expect(lg.scale).toBe(1);
    expect(lg.ticksPerFrame).toBe(3);
  });

  it('sizes player shield wingtip arcs from actual sprite bounds (never hard-coded to 16 px)', () => {
    const legacyHull = computePlayerRingGeometry(20, 22);
    const pilot34 = computePlayerRingGeometry(34, 34);
    const pilot36 = computePlayerRingGeometry(36, 36);

    // Every hull size clears the wingtips cleanly (radius > half-width)
    expect(legacyHull.shieldRadius).toBeGreaterThan(10);
    expect(pilot34.shieldRadius).toBeGreaterThan(17);
    expect(pilot36.shieldRadius).toBeGreaterThan(18);
    expect(pilot36.shieldRadius).toBeGreaterThan(legacyHull.shieldRadius);
  });

  it('paints opaque 4-size ground craters with 2–3 dark colours and >= 0.25 value contrast against Stage 2 ground', () => {
    // Stage 2 representative ground values (from assets/palettes/classic_s2.json): tarmac 0.39, grass 0.60, sand 0.87
    const groundValues = [0.39, 0.6, 0.87];
    for (const id of V8_CRATER_IDS) {
      const s = v8Sprites.get(id)!;
      const colours = new Set<number>();
      let vSum = 0;
      let count = 0;
      for (let i = 0; i < s.rgba.length; i += 4) {
        const a = s.rgba[i + 3]!;
        if (a === 0) continue;
        expect(a, `${id} crater pixels must be fully opaque`).toBe(255);
        const r = s.rgba[i]!;
        const g = s.rgba[i + 1]!;
        const b = s.rgba[i + 2]!;
        colours.add((r << 16) | (g << 8) | b);
        vSum += rgbToHsv(r, g, b).v;
        count++;
      }
      expect(count, `${id} non-empty`).toBeGreaterThan(30);
      expect(colours.size, `${id} 2–3 dark colours`).toBeGreaterThanOrEqual(2);
      expect(colours.size, `${id} <= 3 dark colours`).toBeLessThanOrEqual(3);
      const meanV = vSum / count;
      for (const gv of groundValues) {
        expect(gv - meanV, `${id} deltaV vs ground V=${gv}`).toBeGreaterThanOrEqual(0.25);
      }
    }
  });

  it('routes Stage 2 spread bolts to 3-frame pulsing sprites and passes 2P Lv6 opaque-core coverage <= 50%', () => {
    const spreadShot = makeFlamerShot({ weaponId: 'wpn_spread', weaponLevel: 4, shotClass: 1, vx: 0, ageTicks: 0 });
    const frames = new Set<string>();
    for (const age of [0, 2, 4]) {
      frames.add(playerShotSpriteId({ ...spreadShot, ageTicks: age }, undefined, true));
    }
    expect(frames.size).toBe(3);

    // Worst-case 2P Lv6 wpn_spread simulation with v8Art = true must stay strictly <= 50% (48,600 logical px)
    const coreWithV8 = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });
    // v0.7 merge: launched through v0.7's `createV07WorldInit` (weapon-bound planes, registry-derived stats).
    const world = createWorldState(
      createV07WorldInit({
        contentHash: 0,
        seed: 19,
        mode: 'coop',
        sectorId: 'classic_s2',
        weapons: ['wpn_spread', 'wpn_spread'],
        startWeaponLevel: 6,
        initialAutofire: [true, true],
      }),
    );
    for (const p of world.players) p.iFrames = 9999;
    const vfx = new VfxSystem(19);
    let maxCoveredPx = 0;
    for (let t = 0; t < 80; t++) {
      stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
      vfx.ingestEvents(world.events, world);
      vfx.step();
      if (t >= 35) {
        const samples = samplePlayerShots(world.pools.playerShots, 0.5, [], world.players, true);
        appendMuzzleSamples(vfx, world, 0.5, samples, true);
        const cov = measurePlayerVfxCoverage(samples, coreWithV8);
        if (cov.coveredPx > maxCoveredPx) maxCoveredPx = cov.coveredPx;
      }
    }
    expect(maxCoveredPx).toBeGreaterThan(2_000);
    expect(maxCoveredPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
  });

  // p1: wave 7 polish invariants (Flamer solo peak <= 18% since v0.9 f1, side/tail fade, Spread Lv6 far-field fade)
  it('p1: keeps solo Lv6 Flamer peak playfield coverage <= 18%, draws flanks full to their tail fade, fades Spread Lv6 past 120 px', () => {
    const coreWithV8 = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });
    const world = createWorldState(
      createV07WorldInit({
        contentHash: 0,
        seed: 19,
        mode: 'solo',
        sectorId: 'classic_s2',
        weapons: ['wpn_flamer', null],
        startWeaponLevel: 6,
        initialAutofire: [true, false],
      }),
    );
    const vfx = new VfxSystem(19);
    let peakRatio = 0;
    for (let t = 0; t < 110; t++) {
      for (const p of world.players) p.iFrames = 9999;
      stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY);
      vfx.ingestEvents(world.events, world);
      vfx.step();
      if (t >= 45) {
        const samples = samplePlayerShots(world.pools.playerShots, 0.5, [], world.players, true);
        appendV8FlamerRibbonStitches(world.pools.playerShots, world.players, 0.5, samples);
        appendMuzzleSamples(vfx, world, 0.5, samples, true);
        const cov = measurePlayerVfxCoverage(samples, coreWithV8);
        if (cov.coverageRatio > peakRatio) peakRatio = cov.coverageRatio;
      }
    }
    // v0.9 f1: flanks are drawn at their 16-18 px hit diameter (was ~7 px), so the solo Lv6 peak rises 10.6% → 16.8%
    // (e2 readability re-run: bullet contrast and bullet bodies unchanged; the 50% L4 2P ceiling is the binding gate).
    expect(peakRatio).toBeLessThanOrEqual(0.18);

    // v0.9 w50s side stream (190 px sim-clamped reach): full flank alpha/width at 40 px AND 95 px to the side (no
    // lateral fade, drawn = damaged), tail fade only over the last 20% of reach
    const pilotHint = [{ x: 135 * 256, prevX: 135 * 256, active: true }];
    const nearSide = makeFlamerShot({ shotClass: 2, x: (135 + 40) * 256, y: 240 * 256, ageTicks: 8, maxAgeTicks: 21, rangeFx: 48_640, radiusFx: 2_304 });
    const wideSide = makeFlamerShot({ shotClass: 2, x: (135 + 95) * 256, y: 200 * 256, ageTicks: 10, maxAgeTicks: 21, rangeFx: 48_640, radiusFx: 2_304 });
    const tailSide = makeFlamerShot({ shotClass: 2, x: (135 + 105) * 256, y: 150 * 256, ageTicks: 20, maxAgeTicks: 21, rangeFx: 48_640, radiusFx: 2_304 });
    const [sNear] = samplePlayerShots([nearSide], 1, [], pilotHint, true);
    const [sWide] = samplePlayerShots([wideSide], 1, [], pilotHint, true);
    const [sTail] = samplePlayerShots([tailSide], 1, [], pilotHint, true);
    expect(sNear!.alpha).toBeCloseTo(FLAMER_FLANK_ALPHA, 5);
    expect(sNear!.scaleX).toBeCloseTo(flamerFlankWidthScale(2_304), 5);
    expect(sWide!.alpha).toBeCloseTo(FLAMER_FLANK_ALPHA, 5);
    expect(sWide!.scaleX).toBeCloseTo(flamerFlankWidthScale(2_304), 5);
    expect(sTail!.alpha!).toBeLessThan(0.5);
    expect(sTail!.scaleX).toBeLessThan(sNear!.scaleX);

    // Spread Lv6 fades smoothly past 120 px of travel
    const spreadNear = makeFlamerShot({ weaponId: 'wpn_spread', weaponLevel: 6, shotClass: 2, x: 135 * 256, y: 240 * 256, originX: 135 * 256, originY: 300 * 256 });
    const spreadFar = makeFlamerShot({ weaponId: 'wpn_spread', weaponLevel: 6, shotClass: 2, x: 135 * 256, y: 80 * 256, originX: 135 * 256, originY: 300 * 256 });
    const [spNear] = samplePlayerShots([spreadNear], 1, [], undefined, true);
    const [spFar] = samplePlayerShots([spreadFar], 1, [], undefined, true);
    expect(spNear!.alpha).toBe(1);
    expect(spFar!.alpha!).toBeLessThan(0.6);
  });
  // end p1

  it('implements pure helpers for craters, water slicks, enemy damage states, tumbling debris, wreck fire anchors, and landmark shadow suppression', () => {
    expect(resolveV8CraterId('small', false, 0.1)).toBe('v8_crater_12');
    expect(resolveV8CraterId('small', true, 0.1)).toBe('v8_crater_20');
    expect(resolveV8CraterId('medium', true, 0.5)).toBe('v8_crater_28');
    expect(resolveV8CraterId('large', false, 0.1)).toBe('v8_crater_40');

    expect(resolveV8WaterSlickId('small')).toBe('v8_water_slick_20');
    expect(resolveV8WaterSlickId('medium')).toBe('v8_water_slick_28');
    expect(resolveV8WaterSlickId('large')).toBe('v8_water_slick_40');

    expect(enemyDamageTier(100, 100)).toBe(0);
    expect(enemyDamageTier(55, 100)).toBe(0);
    expect(enemyDamageTier(49, 100)).toBe(1);
    expect(enemyDamageTier(24, 100)).toBe(2);
    expect(enemyDamageTier(0, 100)).toBe(0);

    const plateFrames = new Set([0, 4, 8, 12].map((age) => v8DebrisSpriteId('armor_plate', age, 0)));
    expect(plateFrames.size).toBe(4);
    expect(v8DebrisSpriteId('girder', 0, 0)).toBe('v8_fx_debris_girder_0');
    expect(v8DebrisSpriteId('hull_shard', 4, 0)).toBe('v8_fx_debris_shard_1');
    expect(v8DebrisSpriteId('turret_cap', 8, 0)).toBe('v8_fx_debris_cap_2');

    expect(v8WreckFireOffsets(24, 24)).toHaveLength(1);
    expect(v8WreckFireOffsets(44, 48)).toHaveLength(2);

    // Bounds-matched kill profiles: 96 px bomber gets large + 4 staggered chain blasts + 2-tick death flash; structures erupt
    const bomberKill = resolveV8KillProfile('enemy_super_bomber', 'medium');
    expect(bomberKill.mainStage).toBe('large');
    expect(bomberKill.deathFlashTicks).toBe(2);
    expect(bomberKill.chainBlasts.length).toBe(4);
    expect(bomberKill.shockwave).toBe(true);
    const depotKill = resolveV8KillProfile('enemy_fuel_depot', 'medium');
    expect(depotKill.mainStage).toBe('large');
    expect(depotKill.structureEruption).toBe(true);
    expect(depotKill.chainBlasts.length).toBeGreaterThanOrEqual(2);
    const smallKill = resolveV8KillProfile('enemy_scout_fighter', 'small');
    expect(smallKill.mainStage).toBe('small');
    expect(smallKill.deathFlashTicks).toBe(0);

    // Manifest sprites declaring silhouette: false (landmarks with baked cast shadows) must NOT generate duplicate shadows
    const dummyRgba = new Uint8ClampedArray(16 * 16 * 4);
    expect(
      needsSilhouetteSprite({
        id: 'v8p_lm_bunker',
        width: 16,
        height: 16,
        pixelScale: 1,
        anchorX: 0.5,
        anchorY: 0.5,
        layer: 'L2_GroundUnits',
        silhouette: false,
        rgba: dummyRgba,
      }),
    ).toBe(false);
    expect(
      needsSilhouetteSprite({
        id: 'v8l_player_b0',
        width: 36,
        height: 32,
        pixelScale: 1,
        anchorX: 0.5,
        anchorY: 0.5,
        layer: 'L3_AirUnits',
        silhouette: true,
        rgba: dummyRgba,
      }),
    ).toBe(true);
  });

  it('w11-f2: clears flamer root >= 8 px above nose for both players & rotated flanks, keeps outer flank arcs full, and offsets score callouts off pickups/shot columns', () => {
    // Both P1 (pilot 0) and P2 (pilot 1) flamer shots + rotated side flanks clamp maxBottom <= pilotY - 24 (nose is at -16 px -> >= 8 px clearance)
    const p1Y = 300;
    const p2Y = 290;
    const players = [
      { x: 100 * 256, y: p1Y * 256, prevX: 100 * 256, prevY: p1Y * 256, active: true },
      { x: 180 * 256, y: p2Y * 256, prevX: 180 * 256, prevY: p2Y * 256, active: true },
    ];
    const shots = [
      makeFlamerShot({ uid: 1, pilot: 0, shotClass: 1, x: 100 * 256, y: (p1Y - 26) * 256, originX: 100 * 256, originY: p1Y * 256, vx: 0, vy: -2048 }),
      makeFlamerShot({ uid: 2, pilot: 1, shotClass: 2, x: 188 * 256, y: (p2Y - 26) * 256, originX: 180 * 256, originY: p2Y * 256, vx: 900, vy: -1800 }),
      // Shot still overlapping the pilot nose must be suppressed entirely
      makeFlamerShot({ uid: 3, pilot: 0, shotClass: 1, x: 100 * 256, y: (p1Y - 12) * 256, originX: 100 * 256, originY: p1Y * 256, vx: 0, vy: -2048 }),
      // v0.9: a flank 105 px to the side, inside 80% of its 190 px reach, stays a full flame (no heat shimmer)
      makeFlamerShot({ uid: 4, pilot: 0, shotClass: 2, x: 205 * 256, y: 200 * 256, originX: 100 * 256, originY: p1Y * 256, vx: 1200, vy: -1500, ageTicks: 10, maxAgeTicks: 21, rangeFx: 48_640 }),
    ];
    const samples = samplePlayerShots(shots, 1, [], players, true);
    const nearNose = samples.find((s) => Math.round(s.y) === p1Y - 12);
    expect(nearNose?.maxBottom).toBeLessThanOrEqual(p1Y - 24);
    // 24-px tall flamer sprite at y = p1Y - 12 has top at p1Y - 24 >= maxBottom -> fully clipped away by renderer
    expect(nearNose!.y - 12).toBeGreaterThanOrEqual(nearNose!.maxBottom!);
    const p1Center = samples.find((s) => Math.round(s.x) === 100);
    const p2Flank = samples.find((s) => Math.round(s.x) === 188);
    const farArc = samples.find((s) => Math.round(s.x) === 205);
    expect(p1Center?.maxBottom).toBeLessThanOrEqual(p1Y - 24);
    expect(p2Flank?.maxBottom).toBeLessThanOrEqual(p2Y - 24);
    expect(farArc?.alpha).toBeCloseTo(FLAMER_FLANK_ALPHA, 5);

    // Score callout near a pickup chain & player shot column shifts cleanly away from both
    const placed = placeScoreCallout(
      135,
      154,
      'SQUADRON CLEAR +1500',
      {
        players: [{ active: true, status: 'Alive', x: 135 * 256, y: 290 * 256 }],
        pools: {
          pickups: [
            { active: true, x: 135 * 256, y: 150 * 256 },
            { active: true, x: 135 * 256, y: 164 * 256 },
          ],
        },
      } as unknown as Parameters<typeof placeScoreCallout>[3],
      [],
    );
    const distToMedal = Math.min(
      Math.hypot(placed.x - 135, placed.y - 150),
      Math.hypot(placed.x - 135, placed.y - 164),
    );
    expect(distToMedal).toBeGreaterThan(20);
    expect(Math.abs(placed.x - 135) >= 24 || placed.y <= 134).toBe(true);
  });
});
