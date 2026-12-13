// @vitest-environment jsdom
/**
 * Fire Sharker Core V2 — Lane 0B Articulated Boss Compositor, Stage Hazard VFX,
 * Multi-Form Boss Bar (D-045), Subsurface Presence & Refit Bay Trophy Strip Tests.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Graphics, Sprite, type Container } from 'pixi.js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RENDER_SCALE as S } from '@content/display';
import type { SectorId } from '@content/types';
import type { PilotRefitState, RefitOfferState } from '@content/v07SimTypes';
import { FX_SCALE as F } from '@sim/constants';
import { allocBossEnemy, allocEnemy, allocHazard } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import {
  BOSS_S1_VISUAL_SPEC,
  registerBossVisualSpec,
  unregisterBossVisualSpec,
  type BossOverlaySprite,
  type BossOverlayState,
  type BossVisualSpec,
} from '@render/bossVisuals';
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
  type V8HazardZoneRead,
} from '@render/hazardCues';
import {
  RENDER_LAYERS,
  applyColorMatrix,
  hexToRgb,
  isInForbiddenBulletBand,
} from '@render/palette';
import {
  BOSS_FORM_PIP_BAND_MAX_Y_LOGICAL,
  PixiRenderer,
  drawBossFormPips,
  resolveBossOverlaySpriteFrame,
  type V8BossRuntimeRead,
} from '@render/renderer';
import type { RawBakedSprite, SpriteId } from '@render/sprites/proceduralBakery';
import { v8DirIndex, v8Frame } from '@render/sprites/v8Packs';
import { DraftPickerOverlay, decodeBossTrophies } from '@ui/overlays/DraftPickerOverlay';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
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

  it('applies dir16Base, rotation, scaleX/scaleY, flashPartId and v8 BossOverlayState readers in PixiRenderer', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const dirBase = 'v8b_rig_seg';
    const sprites: RawBakedSprite[] = [
      makeSprite('test_hull', 32, 32),
      makeSprite('test_fallback', 16, 16),
      makeSprite('test_shadow_piece', 16, 16),
    ];
    for (let d = 0; d < 16; d++) sprites.push(makeSprite(`${dirBase}_d${v8Frame(d)}`, 16, 16));

    let capturedState: {
      angle: number;
      presence: number;
      formIndex: number;
      formCount: number;
      body0: readonly [number, number, number] | null;
      bodyOutOfRange: readonly [number, number, number] | null;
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
        capturedState = {
          angle: st.partAngle1024?.('seg_0') ?? -1,
          presence: st.partPresence?.('seg_0') ?? -1,
          formIndex: st.formIndex ?? -1,
          formCount: st.formCount ?? -1,
          body0: st.bodyPose ? st.bodyPose(0) : null,
          bodyOutOfRange: st.bodyPose ? st.bodyPose(3) : null,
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
          rotation: Math.PI / 2, // east -> d12 or d04 per v8DirIndex
          scaleX: -1.5,
          scaleY: 2,
          flashPartId: 'seg_0',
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
      });

      const expectedDirId = `${dirBase}_d${v8Frame(v8DirIndex(16, Math.PI / 2))}`;
      const bossContainer = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!;
      const drawn = visibleSprites(bossContainer);

      const dirSprite = drawn.find((sp) => sp.texture.label === expectedDirId);
      expect(dirSprite).toBeDefined();
      expect(dirSprite!.rotation).toBe(0);
      expect(dirSprite!.scale.x).toBeCloseTo(-1.5 * S, 4);
      expect(dirSprite!.scale.y).toBeCloseTo(2 * S, 4);
      expect(dirSprite!.x).toBe((135 + 12) * S);
      expect(dirSprite!.y).toBe((90 - 8) * S);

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

  it('draws multi-form boss HP segments strictly inside the slim D-045 top bar band with zero added height', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const g = new Graphics();
    drawBossFormPips(g, 0, 1, 1, false, 0);
    expect(collectDrawStyles(g)).toHaveLength(0);

    drawBossFormPips(g, 1, 3, 0.5, false, 12);
    const styles = collectDrawStyles(g);
    expect(styles.length).toBeGreaterThanOrEqual(6);
    for (const st of styles) assertZeroForbiddenMagenta(st.color, 'multi-form boss pip');
    expect(maxDrawY(g)).toBeLessThanOrEqual(BOSS_FORM_PIP_BAND_MAX_Y_LOGICAL * S);

    // Live PixiRenderer L8_InWorldHUD integration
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
      expect(collectDrawStyles(hudGfx).length).toBeGreaterThan(0);
      expect(maxDrawY(hudGfx)).toBeLessThanOrEqual(BOSS_FORM_PIP_BAND_MAX_Y_LOGICAL * S);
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
            drawSearchlightCone(g, baseZone(kind, { coneAngle1024: 256, lockProgressBps: telegraphTicks > 0 ? 0 : 8000 }), 17, reducedFlash, telegraphTicks === 0);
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

    // Searchlight cone shifts from pale gold (unlocked) to amber (pilot lock building)
    const coneUnlocked = new Graphics();
    const coneLocked = new Graphics();
    const cone = baseZone('searchlight_cone', { x: 135 * F, y: 40 * F, radiusFx: 140 * F, coneAngle1024: 256 });
    expect(isPointInsideSearchlightCone(cone, 135 * F, 120 * F)).toBe(true);
    expect(isPointInsideSearchlightCone(cone, 20 * F, 40 * F)).toBe(false);
    drawSearchlightCone(coneUnlocked, cone, 10, false, false);
    drawSearchlightCone(coneLocked, { ...cone, lockProgressBps: 9000 }, 10, false, true);
    const unlockedColors = new Set(collectDrawStyles(coneUnlocked).map((s) => s.color));
    const lockedColors = new Set(collectDrawStyles(coneLocked).map((s) => s.color));
    expect(unlockedColors.has(STAGE_HAZARD_PALETTE.searchlightGold)).toBe(true);
    expect(lockedColors.has(STAGE_HAZARD_PALETTE.searchlightLock) || lockedColors.has(STAGE_HAZARD_PALETTE.searchlightAmber)).toBe(true);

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
      // Spawn one of each new hazard kind + a Shield Relay pair
      for (const kind of V8_STAGE_HAZARD_KINDS) {
        const hIdx = allocHazard(world);
        Object.assign(world.pools.hazards[hIdx]!, {
          active: true,
          kind,
          x: 135 * F,
          y: 120 * F,
          radiusFx: 32 * F,
          halfWFx: 16 * F,
          halfHFx: 40 * F,
          remainingTicks: 30,
          maxTicks: 60,
          telegraphTicks: 0,
          shape: 'rect',
        });
      }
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
      expect(collectDrawStyles(searchGfx).length).toBeGreaterThan(2);
      for (const st of [...collectDrawStyles(flakGfx), ...collectDrawStyles(searchGfx)]) {
        assertZeroForbiddenMagenta(st.color, 'live L5 stage hazard');
      }
    } finally {
      renderer.dispose();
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
