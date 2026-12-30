// @vitest-environment jsdom
/**
 * Fire Sharker Core V2 — Lane 0B Articulated Boss Compositor, Stage Hazard VFX,
 * Multi-Form Boss Bar (D-045), Subsurface Presence & Refit Bay Trophy Strip Tests.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Graphics, Sprite, type Container } from 'pixi.js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RENDER_SCALE as S } from '@content/display';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, EnemyId, SectorId } from '@content/types';
import type { PilotRefitState, RefitOfferState } from '@content/v07SimTypes';
import { FX_SCALE as F, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { allocBossEnemy, allocEnemy, allocEnemyBullet, allocHazard } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { stepStageMechanics } from '@sim/systems/stageMechanics';
import {
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  BOSS_S7_VISUAL_SPEC,
  BOSS_S8_VISUAL_SPEC,
  BOSS_S10_VISUAL_SPEC,
  getBossVisualSpec,
  registerBossVisualSpec,
  unregisterBossVisualSpec,
  type BossOverlaySprite,
  type BossOverlayState,
  type BossVisualSpec,
} from '@render/bossVisuals';
import { v8CoreS2Overlay } from '@render/bossVisualsCore/coreS2Fortress';
import { v8S1Overlay } from '@render/bossVisualsCore/s1Colossus';
import { v8CoreS3Overlay } from '@render/bossVisualsCore/s3FoundryEngine';
import { v8S6Overlay } from '@render/bossVisualsCore/s6Otakebi';
import {
  DEFAULT_RENDER_ACCESSIBILITY,
  getColorMatrixForMode,
  type ColorBlindMode,
} from '@render/filters';
import {
  STAGE_HAZARD_PALETTE,
  V8_STAGE_HAZARD_KINDS,
  drawSearchlightCone,
  drawShieldRelayLink,
  drawStageHazard,
  drawSubmergedRippleCue,
  isPointInsideSearchlightCone,
  resolveSearchlightAngleRad,
  resolveSearchlightHalfAngleRad,
  resolveSolidWallRectPx,
  type SearchlightOccluderBox,
  type V8HazardZoneRead,
} from '@render/hazardCues';
import {
  RENDER_LAYERS,
  applyColorMatrix,
  hexToRgb,
  isInForbiddenBulletBand,
} from '@render/palette';
import {
  AIR_SHADOW_ALPHA,
  BOSS_FORM_PIP_BAND_MAX_Y_LOGICAL,
  PixiRenderer,
  drawBossFormPips,
  resolveBossOverlaySpriteFrame,
  type V8BossRuntimeRead,
} from '@render/renderer';
import type { RawBakedSprite, SpriteId } from '@render/sprites/proceduralBakery';
import { setV8PackLoaderForTest, v8DirIndex, v8Frame } from '@render/sprites/v8Packs';
import { DraftPickerOverlay, decodeBossTrophies } from '@ui/overlays/DraftPickerOverlay';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
import { decodePng } from '../../tools/gfx/png.mjs';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const ALL_VISION_MODES: readonly ColorBlindMode[] = [
  'off',
  'deuteranopia',
  'protanopia',
  'tritanopia',
  'high_contrast',
];

function assertZeroForbiddenMagenta(hex: number, label: string): void {
  const [r, g, b] = hexToRgb(hex);
  for (const mode of ALL_VISION_MODES) {
    const mat = getColorMatrixForMode(mode);
    const [mr, mg, mb] = mat ? applyColorMatrix(mat, r, g, b, 255) : [r, g, b, 255];
    expect(
      isInForbiddenBulletBand(mr, mg, mb),
      `${label} (0x${hex.toString(16).padStart(6, '0')}) entered forbidden magenta band under mode '${mode}'`,
    ).toBe(false);
  }
}

interface DrawStyleSample {
  readonly action: 'fill' | 'stroke';
  readonly color: number;
  readonly alpha: number;
}

function collectDrawStyles(g: Graphics): DrawStyleSample[] {
  const out: DrawStyleSample[] = [];
  for (const ins of g.context.instructions) {
    if (ins.action !== 'fill' && ins.action !== 'stroke') continue;
    const style = (ins.data as { style?: { color?: number; alpha?: number } })?.style;
    if (style && typeof style.color === 'number') {
      out.push({ action: ins.action, color: style.color, alpha: style.alpha ?? 1 });
    }
  }
  return out;
}

interface PathLike {
  readonly instructions?: readonly { readonly action: string; readonly data: readonly unknown[] }[];
}

function collectPathLineTos(path: PathLike | undefined): [number, number][] {
  const out: [number, number][] = [];
  if (!path?.instructions) return out;
  for (const cmd of path.instructions) {
    if (cmd.action === 'lineTo') {
      out.push([Number(cmd.data[0] ?? 0), Number(cmd.data[1] ?? 0)]);
    } else if (cmd.action === 'addPath' || cmd.action === 'path') {
      out.push(...collectPathLineTos(cmd.data[0] as PathLike | undefined));
    }
  }
  return out;
}

function maxDrawY(g: Graphics): number {
  let maxY = -Infinity;
  for (const ins of g.context.instructions) {
    if (ins.action !== 'fill' && ins.action !== 'stroke') continue;
    const path = (ins.data as { path?: { instructions?: readonly { action: string; data: readonly number[] }[] } })?.path;
    if (!path?.instructions) continue;
    for (const cmd of path.instructions) {
      if (cmd.action === 'rect') {
        const y = cmd.data[1] ?? 0;
        const h = cmd.data[3] ?? 0;
        maxY = Math.max(maxY, y + h);
      } else if (cmd.action === 'moveTo' || cmd.action === 'lineTo') {
        maxY = Math.max(maxY, cmd.data[1] ?? 0);
      }
    }
  }
  return maxY;
}

function makeSprite(id: string, w = 16, h = 16, layer: 'L2_GroundUnits' | 'L3_AirUnits' = 'L2_GroundUnits'): RawBakedSprite {
  return {
    id,
    width: w,
    height: h,
    rgba: new Uint8ClampedArray(w * h * 4).fill(255),
    anchorX: 0.5,
    anchorY: 0.5,
    layer,
    pixelScale: 1,
  };
}

function paint(renderer: PixiRenderer, world: WorldState, alpha = 1): void {
  Object.assign(renderer, { app: { render() {} } });
  try {
    renderer.render({ world, alpha });
  } finally {
    Object.assign(renderer, { app: null });
  }
}

function visibleSprites(c: Container | null | undefined): Sprite[] {
  if (!c) return [];
  return c.children.filter((ch): ch is Sprite => ch instanceof Sprite && ch.visible);
}

function createHeadlessRenderer(
  sectorId: SectorId,
  extraSprites: readonly RawBakedSprite[],
  reducedFlash = false,
): PixiRenderer {
  const renderer = new PixiRenderer({
    latencyMarker: false,
    accessibility: { ...DEFAULT_RENDER_ACCESSIBILITY, reducedFlash },
  });
  renderer.setTerrainHook({ update() {} });
  renderer.mountRuntimeResources();
  const pack = new Map<string, RawBakedSprite>(extraSprites.map((s) => [s.id, s]));
  renderer.getHybridAtlas()!.mountSectorPack(sectorId, pack);
  return renderer;
}

// The headless renderer mounts its own sprites. Resolve background prefetches locally.
beforeAll(() => {
  setV8PackLoaderForTest(async (dir) => ({
    dir,
    manifest: { version: 1, generator: 'test', image: 'sheet.png', sprites: [] },
    sprites: new Map(),
  }));
  return () => setV8PackLoaderForTest(null);
});

describe('Core V2 Boss Rig Compositor (D-081)', () => {
  afterEach(() => {
    unregisterBossVisualSpec('boss_test_compositor');
    vi.restoreAllMocks();
  });

  it('resolves all 16 dir16Base directions with zero runtime rotation and falls back cleanly when missing', () => {
    const base = 'v8b_test_limb';
    const atlasIds = new Set<string>(['fallback_limb']);
    for (let d = 0; d < 16; d++) atlasIds.add(`${base}_d${v8Frame(d)}`);
    const fullAtlas = { has: (id: string) => atlasIds.has(id) };

    const seen = new Set<string>();
    for (let k = 0; k < 16; k++) {
      const rot = (k * Math.PI) / 8;
      const expectedDir = v8DirIndex(16, rot);
      const res = resolveBossOverlaySpriteFrame(fullAtlas, {
        id: 'fallback_limb' as SpriteId,
        dir16Base: base,
        rotation: rot,
      });
      expect(res).toEqual({ id: `${base}_d${v8Frame(expectedDir)}`, rotation: 0 });
      seen.add(res!.id);
    }
    expect(seen.size).toBe(16);

    // Partial atlas missing directional frame falls back to `o.id` + `o.rotation`
    const partialAtlas = { has: (id: string) => id === 'fallback_limb' };
    const fallback = resolveBossOverlaySpriteFrame(partialAtlas, {
      id: 'fallback_limb' as SpriteId,
      dir16Base: base,
      rotation: 0.75,
    });
    expect(fallback).toEqual({ id: 'fallback_limb', rotation: 0.75 });

    // Missing both directional and fallback id returns null
    expect(
      resolveBossOverlaySpriteFrame(
        { has: () => false },
        { id: 'missing_limb' as SpriteId, dir16Base: base, rotation: 0.5 },
      ),
    ).toBeNull();
  });

  it('resolves all 8 dir8Base directions with zero runtime rotation and falls back cleanly when missing', () => {
    const base = 'v8b_s10_ace';
    const atlasIds = new Set<string>(['fallback_ace']);
    for (let d = 0; d < 8; d++) atlasIds.add(`${base}_d${v8Frame(d)}`);
    const fullAtlas = { has: (id: string) => atlasIds.has(id) };

    const seen = new Set<string>();
    for (let k = 0; k < 8; k++) {
      const rot = (k * Math.PI) / 4;
      const expectedDir = v8DirIndex(8, rot);
      const res = resolveBossOverlaySpriteFrame(fullAtlas, {
        id: 'fallback_ace' as SpriteId,
        dir8Base: base,
        rotation: rot,
      });
      expect(res).toEqual({ id: `${base}_d${v8Frame(expectedDir)}`, rotation: 0 });
      seen.add(res!.id);
    }
    expect(seen.size).toBe(8);
    expect(
      resolveBossOverlaySpriteFrame(fullAtlas, {
        id: 'fallback_ace' as SpriteId,
        dir8Base: base,
        rotation: -Math.PI / 2,
      }),
    ).toEqual({ id: `${base}_d02`, rotation: 0 });

    const partialAtlas = { has: (id: string) => id === 'fallback_ace' };
    expect(
      resolveBossOverlaySpriteFrame(partialAtlas, {
        id: 'fallback_ace' as SpriteId,
        dir8Base: base,
        rotation: 0.5,
      }),
    ).toEqual({ id: 'fallback_ace', rotation: 0.5 });

    expect(
      resolveBossOverlaySpriteFrame(
        { has: () => false },
        { id: 'missing_ace' as SpriteId, dir8Base: base, rotation: 0.5 },
      ),
    ).toBeNull();
  });

  it('applies dir16Base, dir8Base, rotation, scaleX/scaleY, flashPartId, trailPose and v8 BossOverlayState readers in PixiRenderer', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const dirBase = 'v8b_rig_seg';
    const dir8Base = 'v8b_s10_ace';
    const sprites: RawBakedSprite[] = [
      makeSprite('test_hull', 32, 32),
      makeSprite('test_fallback', 16, 16),
      makeSprite('test_shadow_piece', 16, 16),
    ];
    for (let d = 0; d < 16; d++) sprites.push(makeSprite(`${dirBase}_d${v8Frame(d)}`, 16, 16));
    for (let d = 0; d < 8; d++) sprites.push(makeSprite(`${dir8Base}_d${v8Frame(d)}`, 16, 16));

    let capturedState: {
      angle: number;
      presence: number;
      formIndex: number;
      formCount: number;
      body0: readonly [number, number, number] | null;
      bodyOutOfRange: readonly [number, number, number] | null;
      trail0Ok: boolean;
      trail0: readonly [number, number];
      trailWrapOk: boolean;
      trailWrap: readonly [number, number];
      trailNegOk: boolean;
      trailOobOk: boolean;
    } | null = null;

    const spec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: 'boss_test_compositor',
      hullSpriteId: 'test_hull' as SpriteId,
      cores: [],
      parts: [],
      animatedLayers: [],
      scarLayers: [],
      shadowParts: [],
      overlay(st: Readonly<BossOverlayState>, out: BossOverlaySprite[]) {
        const t0: [number, number] = [0, 0];
        const tWrap: [number, number] = [0, 0];
        const tBad: [number, number] = [99, 99];
        const trail0Ok = st.trailPose?.(0, t0) ?? false;
        const trailWrapOk = st.trailPose?.(2, tWrap) ?? false;
        const trailNegOk = st.trailPose?.(-1, tBad) ?? false;
        const trailOobOk = st.trailPose?.(4, tBad) ?? false;
        capturedState = {
          angle: st.partAngle1024?.('seg_0') ?? -1,
          presence: st.partPresence?.('seg_0') ?? -1,
          formIndex: st.formIndex ?? -1,
          formCount: st.formCount ?? -1,
          body0: st.bodyPose ? st.bodyPose(0) : null,
          bodyOutOfRange: st.bodyPose ? st.bodyPose(3) : null,
          trail0Ok,
          trail0: [t0[0], t0[1]],
          trailWrapOk,
          trailWrap: [tWrap[0], tWrap[1]],
          trailNegOk,
          trailOobOk,
        };
        // 1. Pre-lit dir16Base sprite with scaleX/scaleY + flashPartId
        out.push({
          id: 'test_fallback' as SpriteId,
          dir16Base: dirBase,
          x: 12,
          y: -8,
          layer: 'over',
          alpha: 1,
          additive: false,
          tint: 0xffffff,
          rotation: Math.PI / 2, // west -> d12 per v8DirIndex
          scaleX: -1.5,
          scaleY: 2,
          flashPartId: 'seg_0',
        });
        // 1b. Pre-lit dir8Base sprite (S10 Ace Mech 8-dir)
        out.push({
          id: 'test_fallback' as SpriteId,
          dir8Base,
          x: 18,
          y: 14,
          layer: 'over',
          alpha: 1,
          additive: false,
          tint: 0xffffff,
          rotation: -Math.PI / 2, // east -> d02
        });
        // 2. Fallback sprite with explicit runtime rotation
        out.push({
          id: 'test_fallback' as SpriteId,
          dir16Base: 'v8b_missing_dirset',
          x: -10,
          y: 6,
          layer: 'top',
          alpha: 0.9,
          additive: false,
          tint: 0xffffff,
          rotation: 0.42,
          scaleX: 1,
          scaleY: 0.5,
        });
        // 3. Shadow sprite respecting rotation & scaleX/scaleY
        out.push({
          id: 'test_shadow_piece' as SpriteId,
          x: 4,
          y: 10,
          layer: 'shadow',
          alpha: 0.8,
          additive: false,
          tint: 0xffffff,
          rotation: 0.25,
          scaleX: 1.5,
          scaleY: 0.75,
        });
      },
    };
    registerBossVisualSpec(spec);

    const sectorId: SectorId = 'sec_1_emerald_foothills';
    const renderer = createHeadlessRenderer(sectorId, sprites);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 11, sectorId, weapons: ['wpn_flamer', null] }));
      Object.assign(world.boss, {
        active: true,
        bossId: 'boss_test_compositor',
        x: 135 * F,
        y: 90 * F,
        vx: 0,
        vy: 0,
        formIndex: 1,
        formCount: 3,
        bodyXFx: [155 * F],
        bodyYFx: [100 * F],
        bodyAng1024: [512],
        // 4-sample trail ring with head=1: offset 0 -> idx 1 (+10, -5), offset 2 -> idx 3 (-20, +15)
        trailXFx: [130 * F, 145 * F, 125 * F, 115 * F],
        trailYFx: [88 * F, 85 * F, 98 * F, 105 * F],
        trailHead: 1,
      });

      const segIdx = allocBossEnemy(world);
      const seg = world.pools.enemies[segIdx]!;
      Object.assign(seg, {
        active: true,
        bossPartId: 'seg_0',
        x: 147 * F,
        y: 82 * F,
        hpSub: 1000,
        maxHpSub: 1000,
        poseAngle1024: 256,
        bossPresence: 0,
      });

      // Activate hit-flash for seg_0
      renderer.vfx.hitFlashMap.set(seg.uid, 4);
      paint(renderer, world, 1);

      expect(capturedState).toEqual({
        angle: 256,
        presence: 0,
        formIndex: 1,
        formCount: 3,
        body0: [20, 10, 512],
        bodyOutOfRange: null,
        trail0Ok: true,
        trail0: [10, -5],
        trailWrapOk: true,
        trailWrap: [-20, 15],
        trailNegOk: false,
        trailOobOk: false,
      });

      const expectedDirId = `${dirBase}_d${v8Frame(v8DirIndex(16, Math.PI / 2))}`;
      const expectedDir8Id = `${dir8Base}_d${v8Frame(v8DirIndex(8, -Math.PI / 2))}`;
      const bossContainer = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!;
      const drawn = visibleSprites(bossContainer);

      const dirSprite = drawn.find((sp) => sp.texture.label === expectedDirId);
      expect(dirSprite).toBeDefined();
      expect(dirSprite!.rotation).toBe(0);
      expect(dirSprite!.scale.x).toBeCloseTo(-1.5 * S, 4);
      expect(dirSprite!.scale.y).toBeCloseTo(2 * S, 4);
      expect(dirSprite!.x).toBe((135 + 12) * S);
      expect(dirSprite!.y).toBe((90 - 8) * S);

      const dir8Sprite = drawn.find((sp) => sp.texture.label === expectedDir8Id);
      expect(dir8Sprite).toBeDefined();
      expect(dir8Sprite!.rotation).toBe(0);
      expect(dir8Sprite!.x).toBe((135 + 18) * S);
      expect(dir8Sprite!.y).toBe((90 + 14) * S);

      const fallbackSprite = drawn.find((sp) => sp.texture.label === 'test_fallback');
      expect(fallbackSprite).toBeDefined();
      expect(fallbackSprite!.rotation).toBeCloseTo(0.42, 5);
      expect(fallbackSprite!.scale.y).toBeCloseTo(0.5 * S, 4);

      // Flash silhouette composited on L2a_GroundFlash for flashPartId='seg_0'
      const flashes = visibleSprites(renderer.getSubContainer('L2a_GroundFlash'));
      expect(flashes.length).toBeGreaterThanOrEqual(1);
      const segFlash = flashes.find((sp) => sp.x === dirSprite!.x && sp.y === dirSprite!.y);
      expect(segFlash).toBeDefined();
      expect(segFlash!.scale.x).toBeCloseTo(dirSprite!.scale.x, 4);
      expect(segFlash!.rotation).toBe(0);

      // Shadow overlay respected rotation & scaleX/scaleY
      const shadows = visibleSprites(renderer.getSubContainer('L1a_ContactShadows'));
      const ovShadow = shadows.find((sp) => sp.x === (135 + 4) * S && sp.y === (90 + 10) * S);
      expect(ovShadow).toBeDefined();
      expect(ovShadow!.rotation).toBeCloseTo(0.25, 5);
      expect(ovShadow!.scale.x).toBeCloseTo(1.5 * S, 4);
      expect(ovShadow!.scale.y).toBeCloseTo(0.75 * S, 4);
    } finally {
      renderer.dispose();
    }
  });

  it('respects bossPresence (1=hidden, 2=warning, 3=submerged) and enemy submergedState', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorId: SectorId = 'sec_2_azure_armada';
    const spec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: 'boss_test_compositor',
      sectorId,
      hullSpriteId: 'sub_hull' as SpriteId,
      cores: [
        {
          corePartId: 'sub_core',
          armorGroup: 0,
          offsetX: 0,
          offsetY: 0,
          lockedSpriteId: 'sub_core_locked' as SpriteId,
          baySpriteId: 'sub_core_bay' as SpriteId,
          exposedSpriteId: 'sub_core_exposed' as SpriteId,
          coreLightRgb: [0.35, 0.88, 1.0],
          coreLightRadius2x: 96,
          coreLightIntensity: 0.4,
          emitsTelegraph: true,
        },
      ],
      parts: [
        {
          partId: 'sub_turret',
          armorGroup: 0,
          offsetX: -20,
          offsetY: 10,
          liveSpriteId: 'sub_turret_live' as SpriteId,
          wreckedSpriteId: 'sub_turret_wreck' as SpriteId,
        },
      ],
      animatedLayers: [],
      scarLayers: [],
      shadowParts: [],
      overlay: undefined,
    };
    registerBossVisualSpec(spec);

    const renderer = createHeadlessRenderer(sectorId, [
      makeSprite('sub_hull', 32, 32),
      makeSprite('sub_core_locked', 16, 16),
      makeSprite('sub_core_bay', 16, 16),
      makeSprite('sub_core_exposed', 16, 16),
      makeSprite('sub_turret_live', 16, 16),
      makeSprite('sub_turret_wreck', 16, 16),
      makeSprite('enemy_gunboat', 16, 16),
    ]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 12, sectorId, weapons: ['wpn_flamer', null] }));
      Object.assign(world.boss, {
        active: true,
        bossId: 'boss_test_compositor',
        x: 135 * F,
        y: 80 * F,
        vx: 0,
        vy: 0,
      });
      const coreIdx = allocBossEnemy(world);
      const core = world.pools.enemies[coreIdx]!;
      Object.assign(core, { active: true, bossPartId: 'sub_core', x: 135 * F, y: 80 * F, hpSub: 1000, maxHpSub: 1000 });
      const partIdx = allocBossEnemy(world);
      const part = world.pools.enemies[partIdx]!;
      Object.assign(part, { active: true, bossPartId: 'sub_turret', x: 115 * F, y: 90 * F, hpSub: 500, maxHpSub: 500 });

      const bossContainer = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!;
      const subGfx = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('L2a_SubsurfaceCues') as Graphics;

      // Presence 0 (live): hull, core, turret drawn; zero subsurface cues
      paint(renderer, world, 1);
      expect(visibleSprites(bossContainer).map((s) => s.texture.label)).toContain('sub_hull');
      expect(visibleSprites(bossContainer).map((s) => s.texture.label)).toContain('sub_turret_live');
      expect(collectDrawStyles(subGfx)).toHaveLength(0);

      // Presence 3 (submerged): solid hull/parts skipped, water-ripple cue drawn on L2a_SubsurfaceCues
      Object.assign(core, { bossPresence: 3 });
      Object.assign(part, { bossPresence: 3 });
      paint(renderer, world, 1);
      expect(visibleSprites(bossContainer)).toHaveLength(0);
      const subStyles = collectDrawStyles(subGfx);
      expect(subStyles.length).toBeGreaterThan(0);
      for (const st of subStyles) assertZeroForbiddenMagenta(st.color, 'boss submerged cue');

      // Presence 1 (hidden): solid hull/parts skipped, zero subsurface cues
      Object.assign(core, { bossPresence: 1 });
      Object.assign(part, { bossPresence: 1 });
      paint(renderer, world, 1);
      expect(visibleSprites(bossContainer)).toHaveLength(0);
      expect(collectDrawStyles(subGfx)).toHaveLength(0);

      // Presence 2 (warning): warning sonar cue drawn on L2a_SubsurfaceCues
      Object.assign(core, { bossPresence: 2 });
      Object.assign(part, { bossPresence: 2 });
      paint(renderer, world, 1);
      expect(collectDrawStyles(subGfx).length).toBeGreaterThan(0);

      // Regular enemy submergedState === 1 hides solid hull & draws subsurface ripple
      world.boss.active = false;
      const enIdx = allocEnemy(world);
      const subEnemy = world.pools.enemies[enIdx]!;
      Object.assign(subEnemy, {
        active: true,
        enemyId: 'enemy_gunboat',
        layer: 'ground',
        x: 90 * F,
        y: 160 * F,
        hpSub: 400,
        maxHpSub: 400,
        submergedState: 1,
      });
      paint(renderer, world, 1);
      const groundSprites = visibleSprites(renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('ground'));
      expect(groundSprites).toHaveLength(0);
      expect(collectDrawStyles(subGfx).length).toBeGreaterThan(0);

      // Regular enemy submergedState === 2 draws surfacing sonar telegraph AND reveals sprite
      Object.assign(subEnemy, { submergedState: 2 });
      paint(renderer, world, 1);
      expect(visibleSprites(renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('ground')).length).toBeGreaterThan(0);
      expect(collectDrawStyles(subGfx).length).toBeGreaterThan(0);
    } finally {
      renderer.dispose();
    }
  });

  it('keeps pure drawBossFormPips helper valid and removes occluded canvas pip rendering from L8_InWorldHUD', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const g = new Graphics();
    drawBossFormPips(g, 0, 1, 1, false, 0);
    expect(collectDrawStyles(g)).toHaveLength(0);

    drawBossFormPips(g, 1, 3, 0.5, false, 12);
    const styles = collectDrawStyles(g);
    expect(styles.length).toBeGreaterThanOrEqual(6);
    for (const st of styles) assertZeroForbiddenMagenta(st.color, 'multi-form boss pip');
    expect(maxDrawY(g)).toBeLessThanOrEqual(BOSS_FORM_PIP_BAND_MAX_Y_LOGICAL * S);

    // Live PixiRenderer L8_InWorldHUD must NOT draw occluded canvas form pips behind DOM .fs-boss-strip
    const sectorId: SectorId = 'sec_1_emerald_foothills';
    const renderer = createHeadlessRenderer(sectorId, [makeSprite('boss_s1_hull', 32, 32)]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 3, sectorId, weapons: ['wpn_flamer', null] }));
      Object.assign(world.boss, {
        active: true,
        bossId: BOSS_S1_VISUAL_SPEC.bossId,
        coreHpSub: 6000,
        coreMaxHpSub: 10000,
        formIndex: 0,
        formCount: 3,
      } as Partial<WorldState['boss']> & V8BossRuntimeRead);
      paint(renderer, world, 1);
      const hudGfx = renderer.getLayer('L8_InWorldHUD').getChildByLabel('L8_rings') as Graphics;
      expect(collectDrawStyles(hudGfx)).toHaveLength(0);
    } finally {
      renderer.dispose();
    }
  });

  it('honors overlayDrawsLiveParts: skips static live-part sprites & procedural submerged cues while preserving armor-guard reticles', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorId: SectorId = 'sec_2_azure_armada';
    const spec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: 'boss_test_compositor',
      sectorId,
      hullSpriteId: 'ov_hull' as SpriteId,
      overlayDrawsLiveParts: true,
      cores: [
        {
          corePartId: 'ov_core',
          armorGroup: 0,
          offsetX: 0,
          offsetY: 0,
          lockedSpriteId: 'ov_core_locked' as SpriteId,
          baySpriteId: 'ov_core_bay' as SpriteId,
          exposedSpriteId: 'ov_core_exposed' as SpriteId,
          coreLightRgb: [0.35, 0.88, 1.0],
          coreLightRadius2x: 96,
          coreLightIntensity: 0.4,
          emitsTelegraph: true,
        },
      ],
      parts: [
        {
          partId: 'ov_claw',
          armorGroup: 0,
          offsetX: -24,
          offsetY: 16,
          liveSpriteId: 'ov_claw_static' as SpriteId,
          wreckedSpriteId: 'ov_claw_wreck' as SpriteId,
        },
      ],
      animatedLayers: [],
      scarLayers: [],
      shadowParts: [],
      overlay(_st, out) {
        out.push({
          id: 'ov_claw_art' as SpriteId,
          x: -24,
          y: 16,
          layer: 'over',
          alpha: 1,
          additive: false,
          tint: 0xffffff,
          rotation: 0.35,
        });
      },
    };
    registerBossVisualSpec(spec);

    const renderer = createHeadlessRenderer(sectorId, [
      makeSprite('ov_hull', 32, 32),
      makeSprite('ov_core_locked', 16, 16),
      makeSprite('ov_core_bay', 16, 16),
      makeSprite('ov_core_exposed', 16, 16),
      makeSprite('ov_claw_static', 16, 16),
      makeSprite('ov_claw_wreck', 16, 16),
      makeSprite('ov_claw_art', 16, 16),
    ]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 21, sectorId, weapons: ['wpn_flamer', null] }));
      world.tick = 10;
      const coreIdx = allocBossEnemy(world);
      const core = world.pools.enemies[coreIdx]!;
      Object.assign(core, {
        active: true,
        bossPartId: 'ov_core',
        x: 135 * F,
        y: 80 * F,
        hpSub: 1000,
        maxHpSub: 1000,
        stateParam: 0,
        coreArmoredAtTickStart: true,
      });
      const clawIdx = allocBossEnemy(world);
      const claw = world.pools.enemies[clawIdx]!;
      Object.assign(claw, {
        active: true,
        bossPartId: 'ov_claw',
        x: 111 * F,
        y: 96 * F,
        radiusFx: 12 * F,
        hpSub: 500,
        maxHpSub: 500,
        stateParam: 0,
        shutterOpen: true,
      });
      Object.assign(world.boss, {
        active: true,
        bossId: 'boss_test_compositor',
        x: 135 * F,
        y: 80 * F,
        vx: 0,
        vy: 0,
        coreUid: core.uid,
        coreUids: [core.uid],
      });

      // Trigger ArmorResponse via an armored hit event on the boss core so armor-guard reticles activate.
      const hitEv = pushEvent(world.events, 'enemy_hit', world.tick);
      expect(hitEv).not.toBeNull();
      hitEv!.armored = true;
      hitEv!.value = core.uid;
      renderer.onSimTick(world);

      paint(renderer, world, 1);

      const bossContainer = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!;
      const drawnLabels = visibleSprites(bossContainer).map((s) => s.texture.label);
      // Overlay owns live part art; static partSpec.liveSpriteId MUST be skipped!
      expect(drawnLabels).toContain('ov_claw_art');
      expect(drawnLabels).not.toContain('ov_claw_static');

      // Decoupled brass armor-guard corner reticles MUST still draw on L2a_BossDamage!
      const dmgGfx = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('L2a_BossDamage') as Graphics;
      const reticleStyles = collectDrawStyles(dmgGfx);
      expect(reticleStyles.length).toBeGreaterThanOrEqual(4);

      // Submerged / warning boss with overlayDrawsLiveParts MUST skip redundant procedural drawSubmergedRippleCue.
      Object.assign(core, { bossPresence: 3 });
      Object.assign(claw, { bossPresence: 3 });
      paint(renderer, world, 1);
      const subGfx = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('L2a_SubsurfaceCues') as Graphics;
      expect(collectDrawStyles(subGfx)).toHaveLength(0);

      Object.assign(core, { bossPresence: 2 });
      Object.assign(claw, { bossPresence: 2 });
      paint(renderer, world, 1);
      expect(collectDrawStyles(subGfx)).toHaveLength(0);
    } finally {
      renderer.dispose();
    }
  });

  it('populates phaseTicks and duelState cleanly on BossOverlayState from world.boss', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let captured: { phaseTicks: number | undefined; duelState: number | undefined } | null = null;
    const spec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: 'boss_test_compositor',
      hullSpriteId: 's10_hull' as SpriteId,
      cores: [],
      parts: [],
      animatedLayers: [],
      scarLayers: [],
      shadowParts: [],
      overlay(st) {
        captured = { phaseTicks: st.phaseTicks, duelState: st.duelState };
      },
    };
    registerBossVisualSpec(spec);

    const sectorId: SectorId = 'sec_1_emerald_foothills';
    const renderer = createHeadlessRenderer(sectorId, [makeSprite('s10_hull', 32, 32)]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 22, sectorId, weapons: ['wpn_flamer', null] }));
      Object.assign(world.boss, {
        active: true,
        bossId: 'boss_test_compositor',
        x: 135 * F,
        y: 80 * F,
        formIndex: 1,
        formCount: 3,
        phaseTicks: 147,
        duelState: 3,
      });

      paint(renderer, world, 1);
      expect(captured).toEqual({ phaseTicks: 147, duelState: 3 });

      world.boss.phaseTicks = 289;
      world.boss.duelState = 5;
      paint(renderer, world, 1);
      expect(captured).toEqual({ phaseTicks: 289, duelState: 5 });
    } finally {
      renderer.dispose();
    }
  });

  it('guards off-screen air-unit shadows on L2b_AirShadows until the owning enemy enters top view', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorId: SectorId = 'sec_1_emerald_foothills';
    const renderer = createHeadlessRenderer(sectorId, [makeSprite('v8u_s8_arc_link_pylon', 20, 24, 'L3_AirUnits')]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 23, sectorId, weapons: ['wpn_flamer', null] }));
      // Keep players hidden/inactive so only the air enemy can cast onto L2b_AirShadows
      for (const p of world.players) p.status = 'Eliminated';
      const idx = allocEnemy(world);
      const pylon = world.pools.enemies[idx]!;
      Object.assign(pylon, {
        active: true,
        enemyId: 'enemy_arc_link_pylon',
        layer: 'air',
        x: 120 * F,
        y: -12 * F,
        radiusFx: 10 * F,
        hpSub: 400,
        maxHpSub: 400,
      });

      // Above the top playfield edge (`ey = -12 < -8`): zero floating shadow cast onto L2b_AirShadows
      paint(renderer, world, 1);
      expect(visibleSprites(renderer.getSubContainer('L2b_AirShadows'))).toHaveLength(0);

      // Once entering view (`ey = 4 >= -8`): casts its normal air shadow onto L2b_AirShadows
      pylon.y = 4 * F;
      paint(renderer, world, 1);
      expect(visibleSprites(renderer.getSubContainer('L2b_AirShadows')).length).toBeGreaterThanOrEqual(1);
    } finally {
      renderer.dispose();
    }
  });
});

describe('Core V2 Stage Hazard & Enemy Status VFX (D-002, D-048)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps every token in STAGE_HAZARD_PALETTE free of forbidden magenta across all 5 vision modes', () => {
    for (const [name, hex] of Object.entries(STAGE_HAZARD_PALETTE)) {
      assertZeroForbiddenMagenta(hex, `STAGE_HAZARD_PALETTE.${name}`);
    }
  });

  it('renders every new hazardCues kind strictly below L6_EnemyBullets with zero magenta and respects reducedFlash', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const baseZone = (kind: string, patch: Partial<V8HazardZoneRead> = {}): V8HazardZoneRead => ({
      active: true,
      uid: 42,
      kind,
      x: 135 * F,
      y: 160 * F,
      radiusFx: 36 * F,
      remainingTicks: 40,
      maxTicks: 60,
      tickInterval: 6,
      telegraphTicks: 0,
      shape: 'rect',
      halfWFx: 18 * F,
      halfHFx: 60 * F,
      ...patch,
    });

    for (const kind of V8_STAGE_HAZARD_KINDS) {
      for (const telegraphTicks of [24, 0]) {
        for (const reducedFlash of [false, true]) {
          const g = new Graphics();
          if (kind === 'searchlight_cone') {
            drawSearchlightCone(
              g,
              baseZone(kind, { angleAng: 256, forceFx: 60, ownerUid: 7 }),
              17,
              reducedFlash,
              telegraphTicks > 0 ? 0 : 8000,
            );
          } else {
            drawStageHazard(g, baseZone(kind, { telegraphTicks }), 17, 0.8, false, reducedFlash);
          }
          const styles = collectDrawStyles(g);
          expect(styles.length, `${kind} telegraph=${telegraphTicks} reduced=${reducedFlash}`).toBeGreaterThan(0);
          for (const st of styles) {
            assertZeroForbiddenMagenta(st.color, `${kind}(tele=${telegraphTicks},reduced=${reducedFlash})`);
          }
        }
      }
    }

    // Searchlight cone exact Sim↔Render alignment via real WorldState + stepStageMechanics (stepSearchlights)
    const simWorld = createWorldState(createV07WorldInit({ seed: 19, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', null] }));
    const baseEnemyDef = CONTENT_REGISTRY.enemies.enemy_light_tank;
    const spotterId = 'enemy_test_spotter' as EnemyId;
    const simRegistry: ContentRegistry = {
      ...CONTENT_REGISTRY,
      enemies: {
        ...CONTENT_REGISTRY.enemies,
        [spotterId]: {
          ...baseEnemyDef,
          id: spotterId,
          // At ageTicks=0: searchlightSweepAng(0, 128, 128) === 256 - 128 === 128 (45° SE off-axis!), halfAngleAng=60
          searchlight: { halfAngleAng: 60, sweepAngVelAng: 128, sweepHalfAng: 128, lockTicks: 30, railAttackIndex: 0 },
        },
      },
    };
    const spotterIdx = allocEnemy(simWorld);
    const spotter = simWorld.pools.enemies[spotterIdx]!;
    Object.assign(spotter, {
      active: true,
      enemyId: spotterId,
      layer: 'ground',
      x: 60 * F,
      y: 40 * F,
      hpSub: 500,
      maxHpSub: 500,
      ageTicks: 0,
    });
    // Place pilot far outside the 128±60 cone first
    simWorld.players[0]!.x = 20 * F;
    simWorld.players[0]!.y = 200 * F;
    stepStageMechanics(simWorld, simRegistry);

    const realCone = simWorld.pools.hazards.find((h) => h.active && h.kind === 'searchlight_cone');
    expect(realCone).toBeDefined();
    expect(realCone!.ownerUid).toBe(spotter.uid);
    expect(realCone!.angleAng).toBe(128);
    expect(realCone!.forceFx).toBe(60);

    const expectedHeadingRad = (128 / 1024) * Math.PI * 2;
    const expectedHalfRad = (60 / 1024) * Math.PI * 2;
    expect(resolveSearchlightAngleRad(realCone!)).toBeCloseTo(expectedHeadingRad, 6);
    expect(resolveSearchlightHalfAngleRad(realCone!)).toBeCloseTo(expectedHalfRad, 6);
    // Point along 128 (45° SE: +80, +80) is inside; point straight down (0, +100) is outside 128±60
    expect(isPointInsideSearchlightCone(realCone!, (60 + 80) * F, (40 + 80) * F)).toBe(true);
    expect(isPointInsideSearchlightCone(realCone!, 60 * F, 140 * F)).toBe(false);

    const coneUnlocked = new Graphics();
    drawSearchlightCone(coneUnlocked, realCone!, simWorld.tick, false, 0);
    // Extract the two boundary rays from the stroke instruction and assert exact sim heading & spread
    const strokeIns = coneUnlocked.context.instructions.find((ins) => ins.action === 'stroke');
    expect(strokeIns).toBeDefined();
    const strokePath = (strokeIns!.data as { path?: PathLike })?.path;
    const rayEndpoints = collectPathLineTos(strokePath);
    expect(rayEndpoints).toHaveLength(2);
    const oxPx = Math.round((realCone!.x / F) * S);
    const oyPx = Math.round((realCone!.y / F) * S);
    const rayAngles = rayEndpoints
      .map(([rx, ry]) => Math.atan2(ry - oyPx, rx - oxPx))
      .sort((a, b) => a - b);
    expect(rayAngles[0]!).toBeCloseTo(expectedHeadingRad - expectedHalfRad, 3);
    expect(rayAngles[1]!).toBeCloseTo(expectedHeadingRad + expectedHalfRad, 3);
    expect((rayAngles[0]! + rayAngles[1]!) / 2).toBeCloseTo(expectedHeadingRad, 3);
    expect((rayAngles[1]! - rayAngles[0]!) / 2).toBeCloseTo(expectedHalfRad, 3);

    // D-048 additive palette: unlocked body uses warm pale gold (`searchlightGoldMid`) + cream rim (`searchlightGold`)
    const unlockedStyles = collectDrawStyles(coneUnlocked);
    expect(unlockedStyles[0]).toMatchObject({ action: 'fill', color: STAGE_HAZARD_PALETTE.searchlightGoldMid });
    expect(unlockedStyles.some((st) => st.action === 'stroke' && st.color === STAGE_HAZARD_PALETTE.searchlightGold)).toBe(true);

    // Authoritative lockProgressBps shifts body fill to amber / lock orange
    const coneLocked = new Graphics();
    drawSearchlightCone(coneLocked, realCone!, simWorld.tick, false, 9000);
    const lockedStyles = collectDrawStyles(coneLocked);
    expect(lockedStyles[0]).toMatchObject({ action: 'fill', color: STAGE_HAZARD_PALETTE.searchlightLock });

    // Solid-wall occlusion: a live solid_wall across the 45° SE beam clips the rendered wedge & boundary rays
    const blockingWall: SearchlightOccluderBox = {
      x: (60 + 80) * F,
      y: (40 + 60) * F,
      halfWFx: 100 * F,
      halfHFx: 10 * F,
    };
    const coneClipped = new Graphics();
    drawSearchlightCone(coneClipped, realCone!, simWorld.tick, false, 0, [blockingWall]);
    const clippedFill = coneClipped.context.instructions.find((ins) => ins.action === 'fill');
    const clippedFillPts = collectPathLineTos((clippedFill!.data as { path?: PathLike })?.path);
    expect(clippedFillPts.length).toBeGreaterThanOrEqual(16);
    const clippedStroke = coneClipped.context.instructions.find((ins) => ins.action === 'stroke');
    const clippedPath = (clippedStroke!.data as { path?: PathLike })?.path;
    const clippedEnds = collectPathLineTos(clippedPath);
    expect(clippedEnds).toHaveLength(2);
    const unclippedMaxDist = Math.max(...rayEndpoints.map(([rx, ry]) => Math.hypot(rx - oxPx, ry - oyPx)));
    const clippedMaxDist = Math.max(...clippedEnds.map(([rx, ry]) => Math.hypot(rx - oxPx, ry - oyPx)));
    const clippedWedgeMaxDist = Math.max(...clippedFillPts.map(([rx, ry]) => Math.hypot(rx - oxPx, ry - oyPx)));
    expect(clippedMaxDist).toBeLessThan(unclippedMaxDist * 0.5);
    expect(clippedWedgeMaxDist).toBeLessThan(unclippedMaxDist * 0.5);

    // Shield Relay link tether + hexagonal aura ring
    for (const reducedFlash of [false, true]) {
      const g = new Graphics();
      drawShieldRelayLink(g, 80, 100, 160, 140, 14, 15, reducedFlash, true);
      const styles = collectDrawStyles(g);
      expect(styles.length).toBeGreaterThan(4);
      for (const st of styles) assertZeroForbiddenMagenta(st.color, `shieldRelay(reduced=${reducedFlash})`);
    }

    // Subsurface ripple/sonar & lava crack glow cues
    for (const mode of ['water', 'lava'] as const) {
      for (const state of ['submerged', 'warning'] as const) {
        const g = new Graphics();
        drawSubmergedRippleCue(g, 120, 150, 18, state, mode, 20, true);
        const styles = collectDrawStyles(g);
        expect(styles.length).toBeGreaterThan(1);
        for (const st of styles) assertZeroForbiddenMagenta(st.color, `subsurface(${mode},${state})`);
      }
    }

    // Layer order & live renderer dispatch: all stage hazards + searchlights + shield links stay strictly under L6_EnemyBullets
    const sectorId: SectorId = 'sec_1_emerald_foothills';
    const renderer = createHeadlessRenderer(sectorId, [makeSprite('enemy_tank_light', 16, 16)]);
    try {
      expect(RENDER_LAYERS.indexOf('L5_ExplosionsPickups')).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));
      const l5 = renderer.getLayer('L5_ExplosionsPickups');
      const l5Labels = l5.children.map((c) => c.label);
      expect(l5Labels[0]).toBe('L5_flak');
      expect(l5Labels[1]).toBe('L5_searchlight');
      const searchGfx = l5.getChildByLabel('L5_searchlight') as Graphics;
      expect(searchGfx.blendMode).toBe('add');

      const world = createWorldState(createV07WorldInit({ seed: 9, sectorId, weapons: ['wpn_flamer', null] }));
      // Spawn one of each new hazard kind + a Shield Relay pair + authoritative searchlight spot progress
      for (const kind of V8_STAGE_HAZARD_KINDS) {
        const hIdx = allocHazard(world);
        Object.assign(world.pools.hazards[hIdx]!, {
          active: true,
          kind,
          x: 135 * F,
          y: kind === 'searchlight_cone' ? 80 * F : 120 * F,
          radiusFx: kind === 'searchlight_cone' ? 220 * F : 32 * F,
          halfWFx: 16 * F,
          halfHFx: kind === 'solid_wall' ? 8 * F : 40 * F,
          angleAng: kind === 'searchlight_cone' ? 256 : 0,
          forceFx: kind === 'searchlight_cone' ? 64 : 0,
          remainingTicks: 30,
          maxTicks: 60,
          telegraphTicks: 0,
          shape: 'rect',
        });
      }
      world.players[0]!.x = 135 * F;
      world.players[0]!.y = 200 * F;
      world.stageMech.searchlightSpotTicks[0] = 24;
      const pIdx = allocEnemy(world);
      const tIdx = allocEnemy(world);
      const proj = world.pools.enemies[pIdx]!;
      const ally = world.pools.enemies[tIdx]!;
      Object.assign(proj, { active: true, enemyId: 'enemy_light_tank', x: 70 * F, y: 120 * F, hpSub: 300, maxHpSub: 300 });
      Object.assign(ally, {
        active: true,
        enemyId: 'enemy_light_tank',
        x: 160 * F,
        y: 140 * F,
        hpSub: 300,
        maxHpSub: 300,
        shieldedByUid: proj.uid,
      });

      paint(renderer, world, 1);
      const flakGfx = l5.getChildByLabel('L5_flak') as Graphics;
      expect(collectDrawStyles(flakGfx).length).toBeGreaterThan(10);
      const liveSearchStyles = collectDrawStyles(searchGfx);
      expect(liveSearchStyles.length).toBeGreaterThan(2);
      expect(liveSearchStyles[0]).toMatchObject({ action: 'fill', color: STAGE_HAZARD_PALETTE.searchlightLock });
      for (const st of [...collectDrawStyles(flakGfx), ...liveSearchStyles]) {
        assertZeroForbiddenMagenta(st.color, 'live L5 stage hazard');
      }
    } finally {
      renderer.dispose();
    }
  });

  it('composites S9 solid_wall with NB3 slab + SE shadow sprites at exact (2*halfW)x(2*halfH) and falls back cleanly when unmounted', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorId: SectorId = 'sec_1_emerald_foothills';

    // Pure geometry check: resolveSolidWallRectPx returns pixel-snapped center & (2 * halfW) x (2 * halfH)
    const rect = resolveSolidWallRectPx({ x: 135 * F, y: 128 * F, halfWFx: 28 * F, halfHFx: 10 * F });
    expect(rect).toEqual({ cx: 135 * S, cy: 128 * S, widthPx: 56 * S, heightPx: 20 * S });

    // 1. Mounted NB3 sprites: keeps floor rail track on L5_flak + composites shadow & slab on L5_hazardWalls
    const mountedRenderer = createHeadlessRenderer(sectorId, [
      makeSprite('v8b_s9_blast_wall_slab', 76, 36),
      makeSprite('v8b_s9_blast_wall_shadow', 76, 36),
    ]);
    try {
      const l5 = mountedRenderer.getLayer('L5_ExplosionsPickups');
      const l5Labels = l5.children.map((c) => c.label);
      expect(l5Labels[0]).toBe('L5_flak');
      expect(l5Labels[1]).toBe('L5_searchlight');
      expect(l5Labels.indexOf('L5_hazardWalls')).toBeGreaterThan(l5Labels.indexOf('L5_flak'));
      expect(RENDER_LAYERS.indexOf('L5_ExplosionsPickups')).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));

      const world = createWorldState(createV07WorldInit({ seed: 24, sectorId, weapons: ['wpn_flamer', null] }));
      const hIdx = allocHazard(world);
      const wall = world.pools.hazards[hIdx]!;
      Object.assign(wall, {
        active: true,
        kind: 'solid_wall',
        x: 135 * F,
        y: 128 * F,
        radiusFx: 28 * F,
        halfWFx: 28 * F,
        halfHFx: 10 * F,
        remainingTicks: 120,
        maxTicks: 120,
        telegraphTicks: 0,
        shape: 'rect',
      });

      paint(mountedRenderer, world, 1);
      const flakGfx = l5.getChildByLabel('L5_flak') as Graphics;
      const wallSprites = visibleSprites(mountedRenderer.getSubContainer('L5_hazardWalls'));
      // Rail track only (1 fill + 1 stroke = 2 styles) on L5_flak — procedural armor slab is skipped
      expect(collectDrawStyles(flakGfx)).toHaveLength(2);
      // Shadow + Slab composited on L5_hazardWalls
      expect(wallSprites).toHaveLength(2);
      const [shadowSp, slabSp] = wallSprites as [Sprite, Sprite];
      expect(shadowSp.x).toBe(135 * S + 6 * S);
      expect(shadowSp.y).toBe(128 * S + 8 * S);
      expect(shadowSp.tint).toBe(0x000000);
      expect(shadowSp.alpha).toBeCloseTo(AIR_SHADOW_ALPHA * 0.85, 5);
      expect(shadowSp.scale.x * 76).toBeCloseTo(56 * S, 4);
      expect(shadowSp.scale.y * 36).toBeCloseTo(20 * S, 4);

      expect(slabSp.texture.label).toBe('v8b_s9_blast_wall_slab');
      expect(slabSp.x).toBe(135 * S);
      expect(slabSp.y).toBe(128 * S);
      expect(slabSp.scale.x * 76).toBeCloseTo(56 * S, 4);
      expect(slabSp.scale.y * 36).toBeCloseTo(20 * S, 4);

      // Telegraphing solid_wall (telegraphTicks > 0): keeps crisp dashed telegraph outline, zero slab sprites
      wall.telegraphTicks = 18;
      paint(mountedRenderer, world, 1);
      expect(visibleSprites(mountedRenderer.getSubContainer('L5_hazardWalls'))).toHaveLength(0);
      expect(collectDrawStyles(flakGfx).length).toBeGreaterThan(2);
    } finally {
      mountedRenderer.dispose();
    }

    // 2. Unmounted fallback: procedural armor slab renders on L5_flak with zero slab sprites
    const fallbackRenderer = createHeadlessRenderer(sectorId, []);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 25, sectorId, weapons: ['wpn_flamer', null] }));
      const hIdx = allocHazard(world);
      Object.assign(world.pools.hazards[hIdx]!, {
        active: true,
        kind: 'solid_wall',
        x: 135 * F,
        y: 128 * F,
        radiusFx: 28 * F,
        halfWFx: 28 * F,
        halfHFx: 10 * F,
        remainingTicks: 120,
        maxTicks: 120,
        telegraphTicks: 0,
        shape: 'rect',
      });

      paint(fallbackRenderer, world, 1);
      const flakGfx = fallbackRenderer.getLayer('L5_ExplosionsPickups').getChildByLabel('L5_flak') as Graphics;
      expect(visibleSprites(fallbackRenderer.getSubContainer('L5_hazardWalls'))).toHaveLength(0);
      expect(collectDrawStyles(flakGfx).length).toBeGreaterThan(6);
    } finally {
      fallbackRenderer.dispose();
    }
  });
});

describe('Refit Bay Read-Only Boss Trophy Strip (D-083)', () => {
  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
  });

  function mountRefit(p1Mask: number, p2Mask: number | null = null) {
    const p1: RefitPilotInput = {
      weaponId: 'wpn_flamer',
      upgradeMask: p1Mask,
      modules: [],
      moduleMask: 0,
      moduleRerollsRemaining: 1,
      status: 'Alive',
      combatStats: previewPilotStats('wpn_flamer', []),
    };
    const p2: RefitPilotInput | null =
      p2Mask === null
        ? null
        : {
            weaponId: 'wpn_spread',
            upgradeMask: p2Mask,
            modules: [],
            moduleMask: 0,
            moduleRerollsRemaining: 1,
            status: 'Alive',
            combatStats: previewPilotStats('wpn_spread', []),
          };
    const step = (weaponId: 'wpn_flamer' | 'wpn_spread'): PilotRefitState => ({
      slotQueue: ['overhaul', 'module'],
      slotIndex: 0,
      overhaulOptions:
        weaponId === 'wpn_flamer'
          ? ['wu_flamer_dragon_1', 'wu_flamer_hydra_1', 'wu_flamer_nova_1']
          : ['wu_spread_buckshot_1', 'wu_spread_slipstream_1', 'wu_spread_flak_1'],
      moduleOptions: [],
      moduleRerollCount: 0,
      pendingSwapModuleId: null,
    });
    const offer: RefitOfferState = {
      active: true,
      deferredCrateCount: 0,
      sectorIndex: 6,
      pickIndex: 4,
      pilots: [step('wpn_flamer'), p2 ? step('wpn_spread') : { ...step('wpn_spread'), slotQueue: [] }],
    };
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        createElement(DraftPickerOverlay, {
          offer,
          pilots: [p1, p2],
          onDraftAction: vi.fn(),
        }),
      ),
    );
    return host;
  }

  it('decodes upgradeMask bits 9..14 cleanly and hides strip when no trophy bits are set', () => {
    expect(decodeBossTrophies(0)).toEqual([]);
    expect(decodeBossTrophies(0x1ff)).toEqual([]); // bits 0..8 (Overhauls) ignored
    expect(decodeBossTrophies((1 << 11) | (1 << 14)).map((t) => t.short)).toEqual(['KILN', 'SOV']);
    expect(decodeBossTrophies(0x3f << 9)).toHaveLength(6);

    const c = mountRefit(0x1ff);
    expect(c.querySelector('[data-testid="refit-trophies-p1"]')).toBeNull();
  });

  it('renders a compact read-only TROPHIES strip with zero added modal height and zero banned copy', () => {
    const trophyMask = (1 << 9) | (1 << 11) | (1 << 12) | (1 << 13) | (1 << 14);
    const c = mountRefit(trophyMask, 1 << 11);
    const p1Strip = c.querySelector('[data-testid="refit-trophies-p1"]')!;
    const p2Strip = c.querySelector('[data-testid="refit-trophies-p2"]')!;
    expect(p1Strip).not.toBeNull();
    expect(p2Strip).not.toBeNull();
    expect(p1Strip.textContent).toContain('TROPHIES');
    expect(p1Strip.textContent).toContain('KILN');
    expect(p1Strip.textContent).toContain('SOV');
    expect(p2Strip.textContent).toContain('KILN');
    // Strictly read-only (zero interactive buttons inside trophy strips)
    expect(p1Strip.querySelectorAll('button')).toHaveLength(0);
    // Preserves 2P height budget (<= 512 px, zero new modals)
    const modal = c.querySelector('[data-testid="refit-bay"]') as HTMLElement;
    expect(Number(modal.dataset.heightPx)).toBeLessThanOrEqual(512);
    // Preserves banned-legacy-copy contract
    expect(c.innerHTML).not.toMatch(/salvage(?![ _]rig)|hangar|\bpoms?\b|boon|hammer/i);
  });
});

describe('Core boss dive cues and sliding gun mounts (D-089, D-091)', () => {
  function overlayFrames(stage: number, spec: BossVisualSpec) {
    const path = resolve(__dirname, `../../assets/sprites/core-s${stage}-boss/manifest.json`);
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as { sprites: { id: string }[] };
    const ids = new Set(manifest.sprites.map((sprite) => sprite.id));
    const tints = new Set<number>();
    return (tick: number, state: Partial<BossOverlayState>) => {
      const out: BossOverlaySprite[] = [];
      spec.overlay!({
        tick, time: tick + 0.5, phaseIndex: 1, scarTier: 0, entryTicksLeft: 0, wreckAge: -1,
        x: 135, partAlive: () => true, ...state,
      }, out);
      const invalid = out.find((o) => !ids.has(o.id) || !(o.alpha >= 0 && o.alpha <= 1)
        || ![o.x, o.y, o.scaleX ?? 1, o.scaleY ?? 1, o.rotation ?? 0].every(Number.isFinite));
      expect(invalid, `S${stage} tick ${tick}`).toBeUndefined();
      for (const sprite of out) {
        if (!tints.has(sprite.tint)) assertZeroForbiddenMagenta(sprite.tint, sprite.id);
        tints.add(sprite.tint);
      }
      return out.filter((o) => o.alpha > 0);
    };
  }

  it('S6 closes the shadow on warning, then dims the hull and all attached effects without a ripple', () => {
    const spec = BOSS_S6_VISUAL_SPEC;
    expect(spec.subsurfaceCue).toBe(false);
    expect(spec.submergedHullAlpha).toBeGreaterThan(0);
    const draw = overlayFrames(6, spec);
    const frame = (hullPresence: number, wreckAge = -1) => draw(80, {
      hullPresence, phaseIndex: 2, phaseTicks: 30, y: 220, scarTier: 2, wreckAge,
      partAlive: (id) => wreckAge < 0 && id === 'boss_s6_otakebi_core',
    });
    const live = frame(0);
    const warning = frame(2);
    const dip = frame(3);
    const shadow = (sprites: BossOverlaySprite[]) => sprites.find((o) => o.layer === 'shadow' && o.id === 'v8b_s6_hull')!;
    expect(shadow(warning).y).toBeLessThan(shadow(live).y);
    expect(shadow(dip).y).toBeLessThan(shadow(warning).y);
    expect(shadow(dip).alpha).toBeLessThan(shadow(live).alpha);
    expect(live.some((o) => o.id.startsWith('v8b_s6_flame_'))).toBe(true);
    expect(dip.map((o) => o.id)).toEqual(live.map((o) => o.id));
    dip.forEach((o, i) => {
      expect(o.alpha).toBeLessThan(live[i]!.alpha);
      expect(o.tint).toBe(spec.submergedHullTint);
      expect(o.scaleX).toBeCloseTo((live[i]!.scaleX ?? 1) * spec.submergedHullScale!);
      if (o.layer !== 'shadow') {
        expect(o.x).toBe(Math.round(live[i]!.x * spec.submergedHullScale!));
        expect(o.y).toBe(Math.round(live[i]!.y * spec.submergedHullScale!));
      }
    });
    expect(frame(3, 96)).toEqual(frame(0, 96));
  });

  it('S4 keeps a fin, bow wave and churning sand visible for the whole dive with Harpoon dead', () => {
    const draw = overlayFrames(4, BOSS_S4_VISUAL_SPEC);
    for (let tick = 0; tick < 40; tick++) {
      const out = draw(tick, {
        partAlive: (id) => id.endsWith('_l') || id.endsWith('fl') || id.endsWith('rl'),
        partPresence: () => 3, bodyPose: (i) => i === 0 ? [tick, 10, 0] : null,
      });
      const fin = out.find((o) => o.id === 'v8b_s4_fin')!;
      expect(fin.alpha).toBe(1);
      expect(Math.abs(fin.x - (tick - 48))).toBeLessThanOrEqual(3);
      expect(out.some((o) => o.id.startsWith('v8b_s4_spray_') && o.x === fin.x && o.y === fin.y - 2)).toBe(true);
      expect(out.some((o) => o.id.startsWith('v8b_s4_bigdust_'))).toBe(true);
      expect(out.some((o) => o.layer === 'shadow' && o.x === fin.x + 24 && o.y === fin.y)).toBe(true);
    }
  });

  it('S7 tracks the submerged head and moving spine with continuous molten rings', () => {
    const draw = overlayFrames(7, BOSS_S7_VISUAL_SPEC);
    for (let tick = 0; tick < 90; tick++) {
      const out = draw(tick, {
        hullPresence: 3, partPresence: () => 3,
        partInfo: (id) => id === 'boss_s7_wyrm_seg_2' ? { dx: tick - 45, dy: -72, hpFrac: 1 } : null,
      });
      const rings = out.filter((o) => o.id.startsWith('v8b_s7_lava_breach_'));
      expect(rings.some((o) => o.x === 0 && o.y === 0)).toBe(true);
      expect(rings.some((o) => o.x === tick - 45 && o.y === -72)).toBe(true);
      expect(out.some((o) => o.id.startsWith('v8b_s7_fissure_'))).toBe(true);
      expect(out.filter((o) => o.id === 'v8b_s7_seg_armor_d08' && o.alpha < 0.5)).toHaveLength(8);
    }
  });

  it('S8 leaves a dim mantle below continuous sonar and foam through the whole dive', () => {
    const draw = overlayFrames(8, BOSS_S8_VISUAL_SPEC);
    for (let tick = 0; tick < 90; tick++) {
      const out = draw(tick, { hullPresence: 3, partPresence: () => 3 });
      expect(out.find((o) => o.id === 'v8b_s8_kraken_mantle')!.alpha).toBeLessThan(0.4);
      expect(out.some((o) => o.id.startsWith('v8b_s8_sonar_ring_') && o.x === 0 && o.y === 8)).toBe(true);
      expect(out.some((o) => o.id.startsWith('v8b_s8_surge_foam_'))).toBe(true);
      expect(out.some((o) => o.alpha === 1 || o.flashPartId)).toBe(false);
    }
  });

  it('S8 holds its jaws closed only while carrying a mine and lights the live eye', () => {
    const draw = overlayFrames(8, BOSS_S8_VISUAL_SPEC);
    for (const holding of [true, false]) {
      const state = {
        partHoldingMine: () => holding,
        partInfo: (id: string) => id.endsWith('_core') ? { dx: 3, dy: 0, hpFrac: 1 } : null,
      };
      const out = draw(100, state);
      const claws = out.filter((o) => o.layer === 'over' && o.id.startsWith('v8b_s8_claw_grappler'));
      expect(claws.length).toBeGreaterThan(0);
      expect(claws.every((o) => String(o.id) === 'v8b_s8_claw_grappler_' + (holding ? 'closed' : 'open'))).toBe(true);
      expect(out).toContainEqual(expect.objectContaining({ id: 'v8b_s8_glow_cyan', x: 3, y: 0, additive: true }));
    }
  });

  it('S10 seals closed ports and scars the deck according to the current bridge HP', () => {
    const draw = overlayFrames(10, BOSS_S10_VISUAL_SPEC);
    for (const [hpFrac, tier] of [[1, 0], [0.69, 1], [0.44, 2], [0.24, 3]] as const) {
      const out = draw(55, {
        phaseIndex: 0, formIndex: 0, scarTier: 0, targetDx: 40, targetDy: 180,
        partInfo: (id) => id === 'boss_s10_crimson_sovereign_core' ? { dx: 0, dy: 0, hpFrac } : null,
        partShutterOpen: (id) => id !== 'boss_s10_broadside_fl',
      });
      const turrets = out.filter((o) => o.dir16Base === 'v8b_s10_broadside_turret');
      expect(turrets).toHaveLength(3);
      expect(turrets.some((o) => o.flashPartId === 'boss_s10_broadside_fl')).toBe(false);
      const leaves = out.filter((o) => o.flashPartId === 'boss_s10_broadside_fl');
      expect(leaves.map(o => o.id)).toEqual(['v8b_s10_shutter_l', 'v8b_s10_shutter_r']);
      const bay = BOSS_S10_VISUAL_SPEC.parts.find(p => p.partId === 'boss_s10_broadside_fl')!;
      // With 13 opaque columns per leaf and 12 px between anchors the centre seam is covered.
      expect(leaves.map(o => [o.x - bay.offsetX, o.y - bay.offsetY, o.scaleX ?? 1]))
        .toEqual([[-6, 2, 1], [6, 2, 1]]);
      expect(out.filter((o) => o.id.startsWith('v8b_s10_dmg_')).map((o) => o.id)).toEqual(tier ? [`v8b_s10_dmg_${tier}`] : []);
    }
  });

  it('S10 keeps a deck plate and contact shadow beneath each sliding gun and its wreck', () => {
    const spec = BOSS_S10_VISUAL_SPEC;
    const draw = overlayFrames(10, spec);
    const guns = spec.parts.filter((p) => p.partId.startsWith('boss_s10_broadside_'));
    expect(guns).toHaveLength(4);
    for (const slide of [0, -20, 20]) {
      for (const live of [true, false]) {
        const out = draw(40, {
          phaseIndex: 0, formIndex: 0,
          partAlive: (id) => live || !guns.some((g) => g.partId === id),
          partInfo: (id) => {
            const gun = guns.find((g) => g.partId === id);
            return live && gun ? { dx: gun.offsetX, dy: gun.offsetY + slide, hpFrac: 1 } : null;
          },
          lastPartOffset: (id) => {
            const gun = guns.find((g) => g.partId === id);
            return !live && gun ? [gun.offsetX, gun.offsetY + slide] : null;
          },
        });
        for (const gun of guns) {
          const x = gun.offsetX;
          const y = gun.offsetY + slide + 2;
          const turret = live ? 'v8b_s10_broadside_turret_d08' : 'v8b_s10_broadside_turret_wreck';
          expect(out).toContainEqual(expect.objectContaining({ id: turret, layer: 'top', x, y }));
          expect(out).toContainEqual(expect.objectContaining({ id: 'v8b_s10_core_locked', layer: 'over', x, y }));
          expect(out.some((o) => o.layer === 'over' && o.tint === 0 && o.alpha < 1 && o.x === x + 2 && o.y === y + 3)).toBe(true);
        }
      }
    }
  });
});

describe('Council 3 Renderer & Core Boss Visual Fixes (Wave 3F)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function inspectArcPaths(g: Graphics): { arcCount: number; originChordHits: number } {
    let arcCount = 0;
    let originChordHits = 0;
    for (const ins of g.context.instructions) {
      if (ins.action !== 'stroke' && ins.action !== 'fill') continue;
      const path = (ins.data as {
        path?: {
          instructions?: readonly { action: string; data: readonly unknown[] }[];
          shapePath?: { shapePrimitives?: readonly { shape?: { points?: readonly number[] } }[] };
        };
      })?.path;
      const instrs = path?.instructions;
      if (!instrs) continue;
      let hasArc = false;
      for (let i = 0; i < instrs.length; i++) {
        if (instrs[i]!.action !== 'arc') continue;
        hasArc = true;
        arcCount++;
        const prev = i > 0 ? instrs[i - 1] : null;
        if (!prev || prev.action !== 'moveTo' || (Number(prev.data[0]) === 0 && Number(prev.data[1]) === 0)) {
          originChordHits++;
        }
      }
      if (hasArc && path?.shapePath?.shapePrimitives) {
        for (const prim of path.shapePath.shapePrimitives) {
          const pts = prim.shape?.points;
          if (!pts) continue;
          for (let k = 0; k + 1 < pts.length; k += 2) {
            if (pts[k] === 0 && pts[k + 1] === 0) originChordHits++;
          }
        }
      }
    }
    return { arcCount, originChordHits };
  }

  it('emits ZERO (0,0) origin chord segments on sweeping-beam telegraphs and rescue-beacon arcs', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorId: SectorId = 'sec_6_sky_citadel';
    const renderer = createHeadlessRenderer(sectorId, [makeSprite('rescue_beacon_0')]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 41, sectorId, weapons: ['wpn_flamer', null] }));
      // Spawn an active sweeping beam telegraph well away from (0, 0)
      const bIdx = allocEnemyBullet(world);
      const beam = world.pools.enemyBullets[bIdx]!;
      Object.assign(beam, {
        active: true,
        ordnanceKind: 'none',
        isBeam: true,
        telegraphTicks: 24,
        lengthFx: 96 * F,
        radiusFx: 6 * F,
        x: 135 * F,
        y: 96 * F,
        angleAng: 256,
        beamAngVelAng: 4,
      });
      // Activate rescue beacon well away from (0, 0) to cover renderer.ts:6629 arc guard too
      const beacon = world.players[0]!.beacon;
      Object.assign(beacon, {
        active: true,
        x: 120 * F,
        y: 220 * F,
        remainingTicks: 180,
      });

      paint(renderer, world, 1);

      const telegraphGfx = renderer.getLayer('L6_EnemyBullets').getChildByLabel('L6a_Telegraphs') as Graphics;
      const telegraphAudit = inspectArcPaths(telegraphGfx);
      expect(telegraphAudit.arcCount).toBeGreaterThanOrEqual(1);
      expect(telegraphAudit.originChordHits).toBe(0);

      const ringsGfx = renderer.getLayer('L5_ExplosionsPickups').getChildByLabel('L5_rings') as Graphics;
      const beaconAudit = inspectArcPaths(ringsGfx);
      expect(beaconAudit.arcCount).toBeGreaterThanOrEqual(1);
      expect(beaconAudit.originChordHits).toBe(0);
    } finally {
      renderer.dispose();
    }
  });

  it('preserves S2 bodyAng1024[0] rotation across boss death wreck (chain detonation and whole-hulk sinking)', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorId: SectorId = 'sec_2_azure_armada';
    const renderer = createHeadlessRenderer(sectorId, [
      makeSprite('boss_s2_hull', 192, 146),
      makeSprite('boss_s2_hulk_split', 224, 176),
      makeSprite('v8b_cs2_dmg_3', 192, 146),
      makeSprite('boss_s2_turret_wreck', 44, 44),
      makeSprite('v8b_cs2_battery_wreck', 30, 30),
      makeSprite('boss_s2_core_exposed', 36, 36),
    ]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 42, sectorId, weapons: ['wpn_flamer', null] }));
      world.tick = 100;
      Object.assign(world.boss, {
        active: true,
        defeated: false,
        timedOut: false,
        bossId: BOSS_S2_VISUAL_SPEC.bossId,
        x: 135 * F,
        y: 100 * F,
        vx: 0,
        vy: 0,
        bodyXFx: [135 * F],
        bodyYFx: [100 * F],
        bodyAng1024: [256], // 90 deg broadside
      });
      renderer.onSimTick(world);

      // Defeat S2 while rotated 90 deg broadside
      world.tick = 101;
      world.boss.active = false;
      world.boss.defeated = true;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 20;
      renderer.onSimTick(world);

      expect(renderer.vfx.living.bossWreck.active).toBe(true);
      expect(renderer.vfx.living.bossWreck.rootAng1024).toBe(256);

      // Chain-detonation wreck pass (age 20 < 82)
      paint(renderer, world, 1);
      const bossContainer = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!;
      const chainSprites = visibleSprites(bossContainer);
      const wreckHull = chainSprites.find((sp) => sp.texture.label === 'boss_s2_hull');
      const wreckScar = chainSprites.find((sp) => sp.texture.label === 'v8b_cs2_dmg_3');
      const wreckCore = chainSprites.find((sp) => sp.texture.label === 'boss_s2_core_exposed');
      expect(wreckHull).toBeDefined();
      expect(wreckHull!.rotation).toBeCloseTo(Math.PI / 2, 5);
      expect(wreckScar!.rotation).toBeCloseTo(Math.PI / 2, 5);
      expect(wreckCore!.rotation).toBeCloseTo(Math.PI / 2, 5);
      const contactShadows = visibleSprites(renderer.getSubContainer('L1a_ContactShadows'));
      expect(contactShadows.some((sh) => Math.abs(sh.rotation - Math.PI / 2) < 1e-4)).toBe(true);

      // Advance into whole-hulk sinking pass (age 95 >= 82)
      world.tick = 176;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 95;
      renderer.onSimTick(world);
      expect(renderer.vfx.living.bossWreck.showSplitHulk).toBe(true);

      paint(renderer, world, 1);
      const hulkSprites = visibleSprites(bossContainer);
      const hulkSp = hulkSprites.find((sp) => sp.texture.label === 'boss_s2_hulk_split');
      expect(hulkSp).toBeDefined();
      expect(hulkSp!.rotation).toBeCloseTo(Math.PI / 2, 5);
      const hulkShadows = visibleSprites(renderer.getSubContainer('L1a_ContactShadows'));
      expect(hulkShadows.some((sh) => Math.abs(sh.rotation - Math.PI / 2) < 1e-4)).toBe(true);
    } finally {
      renderer.dispose();
    }
  });

  it('S6 overlay: renders P1 docked wings, gates P2 detached drones on live wing parts with live flashPartId & bodyAng plumes, and hides ghost drones in P3', () => {
    const ID = 'boss_s6_otakebi';
    // 1. P1 (phaseIndex = 0) with activeFromPhase: 1 wings dormant -> docked intact wings & stowed turrets, zero destroyed fire
    const p1Out: BossOverlaySprite[] = [];
    v8S6Overlay(
      {
        time: 20.5,
        tick: 20,
        phaseIndex: 0,
        scarTier: 0,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        partAlive: (id) => id === `${ID}_pylon_l` || id === `${ID}_pylon_r`,
      },
      p1Out,
    );
    expect(p1Out.some((o) => o.id === 'v8b_s6_wing_l_0' && o.layer === 'under')).toBe(true);
    expect(p1Out.some((o) => o.id === 'v8b_s6_wing_r_0' && o.layer === 'under')).toBe(true);
    expect(p1Out.some((o) => o.id === 'v8b_s6_gunf_d08' && o.layer === 'over')).toBe(true);
    expect(p1Out.some((o) => o.id === 'v8b_s6_gunr_d08' && o.layer === 'over')).toBe(true);
    expect(p1Out.some((o) => (o.id as string).startsWith('v8b_s6_fire_'))).toBe(false);
    expect(p1Out.some((o) => (o.id as string).startsWith('v8b_s6_flame_cruise_'))).toBe(true);

    // 2. P2 (phaseIndex = 1): left wing live (wing_rl alive, wing_fl & pylon_l dead) flying north (ang1024 = 768); right wing dead
    const p2Out: BossOverlaySprite[] = [];
    v8S6Overlay(
      {
        time: 40.5,
        tick: 40,
        phaseIndex: 1,
        scarTier: 1,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        phaseTicks: 40,
        partAlive: (id) => id === `${ID}_wing_rl`,
        bodyPose: (idx) => (idx === 1 ? [-68, 24, 768] : idx === 2 ? [68, -24, 256] : null),
      },
      p2Out,
    );
    const leftDrone = p2Out.find((o) => (o.id as string).startsWith('v8b_s6_wing_l_') && o.layer === 'under');
    const rightDrone = p2Out.find((o) => (o.id as string).startsWith('v8b_s6_wing_r_') && o.layer === 'under');
    expect(leftDrone).toBeDefined();
    expect(leftDrone!.flashPartId).toBe(`${ID}_wing_rl`); // Live wing part, NEVER dead pylon!
    expect(rightDrone).toBeUndefined(); // Destroyed right wing-drone is NOT drawn!
    // Thruster plume oriented aft of ang1024 = 768 (north/-Y -> aft is south/+Y -> y > by = 24)
    const leftJet = p2Out.find((o) => (o.id as string).startsWith('v8b_s6_flame_jet_') && o.x === -68);
    expect(leftJet).toBeDefined();
    expect(leftJet!.y).toBeGreaterThan(24);

    // 3. P3 (phaseIndex = 2): stale detached bodyPose(1/2) & dead wings -> ZERO ghost wing-drones
    const p3Out: BossOverlaySprite[] = [];
    v8S6Overlay(
      {
        time: 80.5,
        tick: 80,
        phaseIndex: 2,
        scarTier: 2,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        y: 220,
        phaseTicks: 30,
        partAlive: (id) => id === `${ID}_core`,
        bodyPose: (idx) => (idx === 1 ? [-72, 18, 512] : idx === 2 ? [72, -18, 0] : null),
      },
      p3Out,
    );
    expect(p3Out.some((o) => (o.id as string).startsWith('v8b_s6_wing_'))).toBe(false);
  });

  it('S6 overlay shadows: emits ONE unified hull+wing shadow covering ±127 outer wings with zero overlap when docked, and independent P2 detached drone shadows', () => {
    const ID = 'boss_s6_otakebi';
    const shadowsOf = (st: BossOverlayState) => {
      const out: BossOverlaySprite[] = [];
      v8S6Overlay(st, out);
      return out.filter((o) => o.layer === 'shadow');
    };

    // Verify committed v8b_s6_shadow_0 mask reaches both outer wingtips (±127 px from hull origin)
    const packDir = resolve(__dirname, '../../assets/sprites/core-s6-boss');
    const manifest = JSON.parse(readFileSync(resolve(packDir, 'manifest.json'), 'utf8')) as {
      image: string;
      sprites: { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; silhouette: boolean }[];
    };
    const sheet = decodePng(readFileSync(resolve(packDir, manifest.image)));
    const sh0 = manifest.sprites.find((s) => s.id === 'v8b_s6_shadow_0')!;
    expect(sh0.silhouette).toBe(true);
    let minX = Infinity;
    let maxX = -Infinity;
    for (let y = 0; y < sh0.h; y++) {
      for (let x = 0; x < sh0.w; x++) {
        if (sheet.data[((sh0.y + y) * sheet.width + sh0.x + x) * 4 + 3]! > 0) {
          minX = Math.min(minX, x - sh0.anchorX);
          maxX = Math.max(maxX, x - sh0.anchorX);
        }
      }
    }
    expect(minX).toBeLessThanOrEqual(-127);
    expect(maxX).toBeGreaterThanOrEqual(127);

    // P1 docked: ONE unified shadow sprite covering hull + both outer wings at sweep 0 (zero overlapping shadow sprites)
    const p1Shadows = shadowsOf({
      time: 20.5,
      tick: 20,
      phaseIndex: 0,
      scarTier: 0,
      entryTicksLeft: 0,
      wreckAge: -1,
      x: 135,
      partAlive: (id) => id === `${ID}_pylon_l` || id === `${ID}_pylon_r`,
    });
    expect(p1Shadows.map((o) => o.id)).toEqual(['v8b_s6_shadow_0']);

    // Docked P2 (before detachment): ONE unified shadow sprite at matching sweep frame
    const p2DockedShadows = shadowsOf({
      time: 40.5,
      tick: 40,
      phaseIndex: 1,
      scarTier: 0,
      entryTicksLeft: 0,
      wreckAge: -1,
      x: 135,
      phaseTicks: 30,
      partAlive: () => true,
      bodyPose: () => [0, 0, 0],
    });
    expect(p2DockedShadows.map((o) => o.id)).toEqual(['v8b_s6_shadow_3']);

    // P3 folded with both wings intact: ONE unified shadow sprite at 1.0× hull scale (no 0.78×1.12 squash mismatch)
    const p3DockedShadows = shadowsOf({
      time: 80.5,
      tick: 80,
      phaseIndex: 2,
      scarTier: 2,
      entryTicksLeft: 0,
      wreckAge: -1,
      x: 135,
      phaseTicks: 24,
      partAlive: () => true,
    });
    expect(p3DockedShadows.map((o) => o.id)).toEqual(['v8b_s6_shadow_3']);
    expect(p3DockedShadows[0]!.scaleX ?? 1).toBe(1);
    expect(p3DockedShadows[0]!.scaleY ?? 1).toBe(1);

    // P3 with wings destroyed: bare hull shadow at 1.0× scale and outer afterburners aligned to ±84 px
    const p3BareOut: BossOverlaySprite[] = [];
    v8S6Overlay(
      {
        time: 80.5,
        tick: 80,
        phaseIndex: 2,
        scarTier: 2,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        phaseTicks: 24,
        partAlive: (id) => id === `${ID}_core`,
      },
      p3BareOut,
    );
    const p3BareShadows = p3BareOut.filter((o) => o.layer === 'shadow');
    expect(p3BareShadows.map((o) => o.id)).toEqual(['v8b_s6_hull']);
    expect(p3BareShadows[0]!.scaleX ?? 1).toBe(1);
    expect(p3BareShadows[0]!.scaleY ?? 1).toBe(1);
    const p3Jets = p3BareOut.filter((o) => o.additive && (o.id as string).startsWith('v8b_s6_flame_jet_'));
    expect(p3Jets.map((o) => o.x).sort((a, b) => a - b)).toEqual([-84, 0, 84]);

    // Asymmetric docked wing (left wing docked, right wing detached in P2): bare hull shadow + individual left wing shadow
    const p2AsymShadows = shadowsOf({
      time: 40.5,
      tick: 40,
      phaseIndex: 1,
      scarTier: 1,
      entryTicksLeft: 0,
      wreckAge: -1,
      x: 135,
      phaseTicks: 40,
      partAlive: (id) => id === `${ID}_wing_fl` || id === `${ID}_wing_fr`,
      bodyPose: (idx) => (idx === 1 ? [0, 0, 0] : idx === 2 ? [68, -24, 256] : null),
    });
    expect(p2AsymShadows.some((o) => o.id === 'v8b_s6_hull')).toBe(true);
    expect(p2AsymShadows.some((o) => o.id === 'v8b_s6_wing_l_3')).toBe(true);
    expect(p2AsymShadows.some((o) => o.id === 'v8b_s6_wing_r_3')).toBe(true);

    // Smooth UNDERPASS_DIP shadow transition across warning ticks 328..381 -> submerged 382
    const dipStart = shadowsOf({
      time: 328.5, tick: 328, phaseIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      phaseTicks: 328, hullPresence: 2, partAlive: (id) => id === `${ID}_core`,
    })[0]!;
    const dipMid = shadowsOf({
      time: 355.5, tick: 355, phaseIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      phaseTicks: 355, hullPresence: 2, partAlive: (id) => id === `${ID}_core`,
    })[0]!;
    const dipEnd = shadowsOf({
      time: 381.5, tick: 381, phaseIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      phaseTicks: 381, hullPresence: 2, partAlive: (id) => id === `${ID}_core`,
    })[0]!;
    const dipSub = shadowsOf({
      time: 382.5, tick: 382, phaseIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      phaseTicks: 382, hullPresence: 3, partAlive: (id) => id === `${ID}_core`,
    })[0]!;
    expect(dipMid.y).toBeLessThan(dipStart.y);
    expect(dipEnd.y).toBeLessThan(dipMid.y);
    expect(Math.abs(dipEnd.y - dipSub.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(dipEnd.alpha - dipSub.alpha)).toBeLessThan(0.05);

    // Pre-split wreck: ONE unified shadow sprite (wings remain docked on burning hull until split)
    const wreckShadows = shadowsOf({
      time: 100.5,
      tick: 100,
      phaseIndex: 2,
      scarTier: 3,
      entryTicksLeft: 0,
      wreckAge: 20,
      x: 135,
      partAlive: () => false,
    });
    expect(wreckShadows.map((o) => o.id)).toEqual(['v8b_s6_shadow_3']);

    // P2 detached wing-drones: bare hull shadow PLUS independent shadow for each live detached wing-drone
    const p2DetachedShadows = shadowsOf({
      time: 40.5,
      tick: 40,
      phaseIndex: 1,
      scarTier: 1,
      entryTicksLeft: 0,
      wreckAge: -1,
      x: 135,
      phaseTicks: 40,
      partAlive: (id) => id === `${ID}_wing_fl` || id === `${ID}_wing_fr`,
      bodyPose: (idx) => (idx === 1 ? [-68, 24, 768] : idx === 2 ? [68, -24, 256] : null),
    });
    expect(p2DetachedShadows.some((o) => o.id === 'v8b_s6_hull')).toBe(true);
    expect(p2DetachedShadows.some((o) => (o.id as string).startsWith('v8b_s6_wing_l_'))).toBe(true);
    expect(p2DetachedShadows.some((o) => (o.id as string).startsWith('v8b_s6_wing_r_'))).toBe(true);
  });

  it('S2 overlay: renders burning detached stern pontoon at bodyPose(1), turned shadow alpha 0.58 & downstream oil drift', () => {
    const out: BossOverlaySprite[] = [];
    v8CoreS2Overlay(
      {
        time: 50.5,
        tick: 50,
        phaseIndex: 2,
        scarTier: 2,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        partAlive: (id) => id === 'boss_s2_dreadnought_aa_l',
        bodyPose: (idx) => (idx === 0 ? [0, 0, 256] : idx === 1 ? [54, -20, 128] : null),
      },
      out,
    );
    const turnedShadow = out.find((o) => o.id === 'v8b_cs2_hull' && o.layer === 'shadow');
    expect(turnedShadow).toBeDefined();
    expect(turnedShadow!.alpha).toBeCloseTo(0.58, 5);

    const sternHull = out.find((o) => o.id === 'v8b_cs2_stern' && o.layer === 'under' && o.x === 54 && o.y === -20);
    const sternShadow = out.find((o) => o.id === 'v8b_cs2_stern' && o.layer === 'shadow');
    expect(sternHull).toBeDefined();
    expect(sternHull!.flashPartId).toBe('boss_s2_dreadnought_aa_l');
    expect(sternShadow).toBeDefined();
    expect(out.some((o) => (o.id as string).startsWith('v8b_cs2_splash_') && Math.hypot(o.x - 54, o.y - -20) < 48)).toBe(true);
    expect(out.some((o) => ((o.id as string).startsWith('v8b_cs2_fire_') || (o.id as string).startsWith('v8b_cs2_bigfire_')) && Math.hypot(o.x - 54, o.y - -20) < 28)).toBe(true);

    // Turned oil trail stays downstream of hull waterline (y >= 40), never clipping across upper deck
    const hullOil = out.filter((o) => (o.id as string).startsWith('v8b_cs2_oil_') && !(o.x === 54 && o.y === -10));
    expect(hullOil.length).toBeGreaterThan(0);
    for (const o of hullOil) expect(o.y).toBeGreaterThanOrEqual(40);
  });

  it('S1 tender stays detached in P2 when normAng wraps to 0, and S3 coupler breaks cleanly above 96 px separation', () => {
    // S1: phaseIndex = 1, dist = 41 <= 64, normAng = 0 -> must still render detached exhaust, never tow-cable links
    const s1Out: BossOverlaySprite[] = [];
    v8S1Overlay(
      {
        time: 32.5,
        tick: 32,
        phaseIndex: 1,
        scarTier: 1,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        partAlive: () => true,
        bodyPose: (idx) => (idx === 1 ? [40, -10, 0] : null),
      },
      s1Out,
    );
    expect(s1Out.some((o) => (o.id as string).startsWith('v8b_s1_exhaust_'))).toBe(true);
    expect(s1Out.some((o) => (o.id as string).startsWith('v8b_s1_debris_') && o.layer === 'under')).toBe(false);

    // S3: front-left car at (-64, 20) and rear-left car across opposing switch at (+64, -20) (dist > 96 px) -> uncouples cleanly
    const s3Out: BossOverlaySprite[] = [];
    const carPos: Record<string, { dx: number; dy: number; hpFrac: number }> = {
      boss_s3_rail_fortress_turret_fl: { dx: -64, dy: 20, hpFrac: 1 },
      boss_s3_rail_fortress_turret_rl: { dx: 64, dy: -20, hpFrac: 1 },
    };
    v8CoreS3Overlay(
      {
        time: 40.5,
        tick: 40,
        phaseIndex: 1,
        scarTier: 1,
        entryTicksLeft: 0,
        wreckAge: -1,
        x: 135,
        partAlive: (id) => id in carPos,
        partInfo: (id) => carPos[id] ?? null,
        partAngle1024: () => 0,
        partShutterOpen: () => true,
      },
      s3Out,
    );
    // Uncoupled alarm beacon at rear car (+64, -30) and zero coupler glow_vent nodes spanning the boiler centerline (|x| < 10, |y| < 15)
    expect(s3Out.some((o) => o.id === 'v8b_cs3_lamp_red_on' && o.x === 64 && o.y === -30)).toBe(true);
    expect(s3Out.some((o) => o.id === 'v8b_cs3_glow_vent' && o.layer === 'over' && Math.abs(o.x) < 10 && Math.abs(o.y) < 15)).toBe(false);
  });

  it('Core P2-D polish: S4 ruts bound/clamped, S5 orbiting mirror wrecks suppressed, S8 eye & knuckles aligned, S9 booms/core gated, S10 Form 1/2 bounds', () => {
    // S4 trackRuts bound to bodyIndex/partId and clamped inside canyon floor [38, 232]
    expect(BOSS_S4_VISUAL_SPEC.trackRuts).toEqual([
      expect.objectContaining({ bodyIndex: 0, partId: 'boss_s4_twin_leviathan_core_l', clampX: [38, 232] }),
      expect.objectContaining({ bodyIndex: 1, partId: 'boss_s4_twin_leviathan_core_r', clampX: [38, 232] }),
    ]);

    // S5 suppresses static burning fire/soot wrecks on its 3 orbiting Frost Mirrors
    const s5Spec = getBossVisualSpec('boss_s5_cryo_carrier')!;
    const s5Out: BossOverlaySprite[] = [];
    s5Spec.overlay!(
      {
        time: 120.5, tick: 120, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135,
        partAlive: (id) => id === 'boss_s5_cryo_carrier_turret_rr' || id === 'boss_s5_cryo_carrier_pylon_l',
        lastPartOffset: () => [56, 0],
      },
      s5Out,
    );
    expect(s5Out.some((o) => (o.id as string).startsWith('v8b_s5_fire_') || (o.id as string).startsWith('v8b_s5_bigsoot_'))).toBe(false);
    for (const key of ['turret_fl', 'turret_fr', 'turret_rl']) {
      expect(s5Spec.parts.find((p) => p.partId === `boss_s5_cryo_carrier_${key}`)!.hideWhenWrecked).toBe(true);
    }

    // S8 hullOffsetY = -22 aligns painted mantle eye to live (0, 0) sim core; grappler knuckles scaled & suppressed < 24 px
    expect(BOSS_S8_VISUAL_SPEC.hullOffsetY).toBe(-22);
    expect(BOSS_S8_VISUAL_SPEC.scarLayers[0]!.offsetY).toBe(-22);
    expect(BOSS_S8_VISUAL_SPEC.cores[0]!.offsetY).toBe(0);
    const s8ShortOut: BossOverlaySprite[] = [];
    BOSS_S8_VISUAL_SPEC.overlay!(
      {
        time: 50.5, tick: 50, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135,
        partAlive: (id) => id === 'boss_s8_arm_grappler_l' || id === 'boss_s8_storm_kraken_core',
        partInfo: (id) => (id === 'boss_s8_arm_grappler_l' ? { dx: -32, dy: 18, hpFrac: 1 } : { dx: 0, dy: 0, hpFrac: 1 }),
      },
      s8ShortOut,
    );
    const base = s8ShortOut.find((o) => o.id === 'v8b_s8_tentacle_base')!;
    expect(Math.abs(base.x)).toBeGreaterThanOrEqual(24);
    expect(Math.abs(base.x)).toBeLessThanOrEqual(30);
    expect(base.scaleX).toBeGreaterThanOrEqual(0.65);
    expect(base.scaleX).toBeLessThanOrEqual(0.75);
    expect(s8ShortOut.some((o) => o.id === 'v8b_s8_tentacle_knuckle')).toBe(false);

    // S9 empty static core sprite IDs, strict leavesAlive === 0 gating for piston_core_2, gantry booms & inboard rail sparks
    const s9Spec = getBossVisualSpec('boss_s9_aegis_monolith')!;
    expect(s9Spec.cores[0]!.lockedSpriteId).toBe('');
    expect(s9Spec.cores[0]!.baySpriteId).toBe('');
    expect(s9Spec.cores[0]!.exposedSpriteId).toBe('');
    expect(s9Spec.arcSocketOffsets).toContainEqual([-100, -30]);
    expect(s9Spec.arcSocketOffsets).toContainEqual([100, -30]);
    for (let tick = 0; tick < 80; tick += 4) {
      const armoredOut: BossOverlaySprite[] = [];
      s9Spec.overlay!(
        {
          time: tick + 0.5, tick, phaseIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: -1, x: 135,
          partAlive: (id) => id === 'boss_s9_aegis_monolith_core' || id === 'boss_s9_portcullis_c' || id === 'boss_s9_spotlight_l' || id === 'boss_s9_carriage_l',
          partInfo: (id) =>
            id === 'boss_s9_aegis_monolith_core' ? { dx: 0, dy: 0, hpFrac: 0.2 }
              : id === 'boss_s9_spotlight_l' ? { dx: -100, dy: -30, hpFrac: 1 }
                : id === 'boss_s9_carriage_l' ? { dx: -74, dy: 20, hpFrac: 1 }
                  : { dx: 0, dy: 46, hpFrac: 1 },
        },
        armoredOut,
      );
      expect(armoredOut.some((o) => o.id === 'v8b_s9_piston_core_2')).toBe(false);
      expect(armoredOut.some((o) => o.id === 'v8b_s9_blast_wall_slab' && o.layer === 'under')).toBe(true);
      const sparks = armoredOut.filter((o) => (o.id as string).startsWith('v8b_s9_rail_spark_'));
      for (const sp of sparks) expect(sp.x).toBe(-68); // px (-74) - (-1)*6 = -68 (inboard onto rail bed)
    }

    // S10 Form 1/2 afterburner & arc sockets anchored to compact Ace Mech bounds
    expect(BOSS_S10_VISUAL_SPEC.jetOverdrive!.afterburnerOffsets).toEqual([[0, -22]]);
    for (const [ax, ay] of BOSS_S10_VISUAL_SPEC.arcSocketOffsets) {
      expect(Math.abs(ax)).toBeLessThanOrEqual(24);
      expect(Math.abs(ay)).toBeLessThanOrEqual(24);
    }
  });

  it('R2-Neon #2: aligns S8 defeat storm_arc, hulk overlay chunks & splitHulkSpriteId placement with hullOffsetY (-22) at age >= 82', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const MANTLE_OFFSET_Y = BOSS_S8_VISUAL_SPEC.hullOffsetY;
    expect(MANTLE_OFFSET_Y).toBe(-22);

    // 1. Pre-hulk defeat storm_arc includes MANTLE_OFFSET_Y (-10 + -22 = -32)
    const preHulkOut: BossOverlaySprite[] = [];
    BOSS_S8_VISUAL_SPEC.overlay!(
      {
        time: 20.5, tick: 20, phaseIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: 20, x: 135,
        partAlive: () => false,
      },
      preHulkOut,
    );
    const stormArc = preHulkOut.find((o) => String(o.id).startsWith('v8b_s8_storm_arc_'));
    expect(stormArc).toBeDefined();
    expect(stormArc!.y).toBe(-10 + MANTLE_OFFSET_Y);

    // 2. Hulk breakup (age = 82, u = 0, drift = 0): scorch, foam, mantle halves & crown all include MANTLE_OFFSET_Y
    const hulkOut: BossOverlaySprite[] = [];
    BOSS_S8_VISUAL_SPEC.overlay!(
      {
        time: 82.5, tick: 82, phaseIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: 82, x: 135,
        partAlive: () => false,
      },
      hulkOut,
    );
    expect(hulkOut.find((o) => o.id === 'v8b_s8_scorch_0')?.y).toBe(12 + MANTLE_OFFSET_Y);
    expect(hulkOut.find((o) => o.id === 'v8b_s8_scorch_1')?.y).toBe(-14 + MANTLE_OFFSET_Y);
    expect(hulkOut.find((o) => String(o.id).startsWith('v8b_s8_surge_foam_'))?.y).toBe(44 + MANTLE_OFFSET_Y);
    expect(hulkOut.find((o) => o.id === 'v8b_s8_piece_mantle_l' && o.layer === 'under')?.y).toBe(14 + MANTLE_OFFSET_Y);
    expect(hulkOut.find((o) => o.id === 'v8b_s8_piece_mantle_r' && o.layer === 'under')?.y).toBe(10 + MANTLE_OFFSET_Y);
    expect(hulkOut.find((o) => o.id === 'v8b_s8_piece_crown' && o.layer === 'over')?.y).toBe(-44 + MANTLE_OFFSET_Y);

    // 3. PixiRenderer places whole-hulk `v8b_s8_wreck` with spec.hullOffsetY (-22) — zero +22 px snap at age 82
    const sectorId: SectorId = 'sec_8_tempest_trench';
    const renderer = createHeadlessRenderer(sectorId, [
      makeSprite('v8b_s8_kraken_mantle', 64, 64),
      makeSprite('v8b_s8_wreck', 64, 64),
    ]);
    try {
      const world = createWorldState(createV07WorldInit({ seed: 29, sectorId, weapons: ['wpn_flamer', null] }));
      const bossContainer = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!;
      world.boss.active = false;

      Object.assign(renderer.vfx.living.bossWreck, {
        active: true,
        bossId: 'boss_s8_storm_kraken',
        x: 135,
        y: 100,
        rootAng1024: 0,
        ageTicks: 81,
        showSplitHulk: false,
        splitHulkAlpha: 0,
        splitGapPx: 0,
      });
      paint(renderer, world, 1);
      const preHull = visibleSprites(bossContainer).find((sp) => sp.texture.label === 'v8b_s8_kraken_mantle');
      expect(preHull).toBeDefined();
      expect(preHull!.y).toBe((100 + MANTLE_OFFSET_Y) * S);

      Object.assign(renderer.vfx.living.bossWreck, {
        ageTicks: 82,
        showSplitHulk: true,
        splitHulkAlpha: 1,
        splitGapPx: 0,
      });
      paint(renderer, world, 1);
      const wholeHulk = visibleSprites(bossContainer).find((sp) => sp.texture.label === 'v8b_s8_wreck');
      expect(wholeHulk).toBeDefined();
      expect(wholeHulk!.x).toBe(135 * S);
      expect(wholeHulk!.y).toBe((100 + MANTLE_OFFSET_Y) * S);

      // 4. Split-halves spec with non-zero hullOffsetY (-22) rotated +90 deg (ang1024 = 256):
      //    offset (0, -22) rotates to (+22, 0), so left/right halves center on (135 + 22, 100) = (157, 100).
      const splitSpec: BossVisualSpec = {
        ...BOSS_S8_VISUAL_SPEC,
        bossId: 'boss_test_compositor',
        hulkWhole: false,
        overlay: undefined,
      };
      registerBossVisualSpec(splitSpec);
      Object.assign(renderer.vfx.living.bossWreck, {
        bossId: 'boss_test_compositor',
        x: 135,
        y: 100,
        rootAng1024: 256,
        ageTicks: 90,
        showSplitHulk: true,
        splitHulkAlpha: 1,
        splitGapPx: 0,
      });
      paint(renderer, world, 1);
      const halves = visibleSprites(bossContainer);
      expect(halves).toHaveLength(2);
      const avgX = (halves[0]!.x + halves[1]!.x) / 2;
      const avgY = (halves[0]!.y + halves[1]!.y) / 2;
      expect(avgX).toBeCloseTo((135 + 22) * S, 1);
      expect(avgY).toBeCloseTo(100 * S, 1);
    } finally {
      unregisterBossVisualSpec('boss_test_compositor');
      renderer.dispose();
    }
  });
});

it('draws both glow strokes and both endpoint nodes for every edge of a three-core tether', () => {
  const world = createWorldState(createV07WorldInit({ seed: 9, sectorId: 'sec_2_azure_armada' }));
  const renderer = new PixiRenderer({ baked: new Map() });
  try {
    world.boss.active = true;
    const parts = [50, 135, 220].map(x => {
      const slot = world.pools.enemies[allocBossEnemy(world)]!;
      Object.assign(slot, { x: x * F, y: 80 * F, hpSub: 10 });
      return slot;
    });
    for (const [i, index] of [0, 35, 2047].entries()) {
      Object.assign(world.pools.enemyBullets[index]!, {
        active: true, isBeam: true, telegraphTicks: i === 1 ? 12 : 0,
        sourceEnemyUid: parts[i]!.uid, secondarySourceEnemyUid: parts[(i + 1) % 3]!.uid,
      });
    }
    const strokes = vi.spyOn(renderer['flakGraphics'], 'stroke');
    const nodes = vi.spyOn(renderer['flakGraphics'], 'circle');
    renderer['drawThermalFlak'](world, 1);
    expect(strokes).toHaveBeenCalledTimes(6);
    expect(nodes.mock.calls.map(([x]) => x)).toEqual([50, 135, 135, 220, 220, 50].map(x => x * S));
  } finally {
    renderer.dispose();
  }
});
