// @vitest-environment jsdom
/**
 * Fire Sharker v1.0 — Wave 1 WT1B Render Generalization, Hybrid Core+Sector Atlas,
 * PixiJS v8 5-Step Teardown, `prepareSector`, `L3_AirBoss` Ordering & VRAM Budget Tests.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AbstractRenderer, GlUniformGroupSystem, Texture, RenderTexture, TexturePool, UniformGroup, type Application, type Container, type BufferImageSource, type Graphics, type Sprite } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { SYS_FLAG } from '@content/systemModules';
import { decodePng } from '../../tools/gfx/png.mjs';
import { BOSSES } from '@content/bosses';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import { PLANE_HULLS } from '@content/planeHulls';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { FX_SCALE, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { clearEvents, pushEvent } from '@sim/state/events';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { Sector7VolcanoField } from '@render/terrain/sector7Volcano';
import { stageTileKit, registerStageTileKit, type StageTilesetJson, type CoreStageMapJson } from '@render/terrain/stageTiles/registry';
import { spriteWriter } from '@render/bossVisualsCore/overlay';
import {
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S3_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S5_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  getBossVisualSpec,
  getBossVisualSpecForSector,
  getRegisteredBossVisualIds,
  registerBossVisualSpec,
  unregisterBossVisualSpec,
  type BossVisualSpec,
} from '@render/bossVisuals';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { effectiveGrazeRadiusFx, pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import { allocBossEnemy, allocEnemyBullet } from '@sim/state/pools';
import type { SectorId, WeaponId } from '@content/types';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { DEFAULT_RENDER_ACCESSIBILITY } from '@render/filters';
import { huskKindForEnemyId, shutterBunkerPose } from '@render/livingWorld';
import { RENDER_LAYERS } from '@render/palette';
import {
  PixiRenderer,
  SEA_WAKE_ENEMIES,
  computeCapsuleBeamEndpoints,
  enemyOverlaySprite,
  enemyStateSprite,
  hitFlashAreaScale,
  resolveBossWindDirection,
  turretBarrelRotation,
  wingtipPips,
} from '@render/renderer';
import { isV8NativeSpriteId } from '@render/v8LegacyAudit';
import { V8_UNIT_RIGS } from '@render/sprites/v8Packs';
import { MAX_DYNAMIC_LIGHTS, SharedLightBuffer, packDynamicLights } from '@render/shaders/atmosphereLightFilter';
import {
  ATLAS_VRAM_BUDGET_BYTES,
  SECTOR_ATLAS_VRAM_BUDGET_BYTES,
  TOTAL_VRAM_BUDGET_BYTES,
  createHybridSpriteAtlas,
  isRuntimeEmissiveSpriteId,
  needsSilhouetteSprite,
  type AtlasBakedInput,
  type SpriteManifestV1,
  type SpriteAtlas,
} from '@render/sprites/atlas';
import {
  loadV8StagePacks,
  resetV8PackCacheForTest,
  setV8PackLoaderForTest,
  setV8PackRetryDelayMsForTest,
  type V8LoadedPack,
} from '@render/sprites/v8Packs';
import { planeSpriteId } from '@render/sprites/bakery/weaponPlanes';
import { HITBOX_CALIBRATION_PULSE_TICKS, VfxSystem } from '@render/vfx';
import { bakeCoreSprites, type RawBakedSprite } from '@render/sprites/proceduralBakery';
import { isNonSolidSurface, type SurfaceKind } from '@render/terrain/types';

const MB = 1024 * 1024;
const SPRITE_ATLAS_VRAM_BUDGET_BYTES = ATLAS_VRAM_BUDGET_BYTES; // v0.8 §4: 64 MB
const TOTAL_RENDERER_VRAM_BUDGET_BYTES = TOTAL_VRAM_BUDGET_BYTES; // v0.8 §4: 128 MB

const BOSS_PACK_DIR_BY_SECTOR: Readonly<Record<string, string>> = {
  sec_1_emerald_foothills: 'core-s1-boss',
  sec_2_azure_armada: 'core-s2-boss',
  sec_3_foundry_rail: 'core-s3-boss',
  sec_4_scorched_dune: 'core-s4-boss',
  sec_5_frostbound_perimeter: 'core-s5-boss',
  sec_6_sky_citadel: 'core-s6-boss',
};

/**
 * Install a headless v0.8 stage-pack loader returning real `V8LoadedPack` bundles built from
 * `bakeStubBossPack(spec)` so `PixiRenderer` exercises the live v0.8 stage-pack mount/unmount
 * and 5-step teardown path without test-only procedural sector baker plumbing.
 */
function installStubV8BossPacks(entries: readonly (readonly [string, BossVisualSpec, (readonly string[])?])[]): () => void {
  const byDir = new Map<string, Map<string, RawBakedSprite>>();
  for (const [sectorId, spec, extraIds] of entries) {
    const dir = BOSS_PACK_DIR_BY_SECTOR[sectorId];
    if (dir) {
      const map = bakeStubBossPack(spec);
      if (extraIds) {
        const layer = spec.layer === 'air' ? 'L3_AirUnits' : 'L2_GroundUnits';
        for (const id of extraIds) {
          if (!map.has(id)) map.set(id, { id: id as never, width: 16, height: 16, anchorX: 0.5, anchorY: 0.5, layer, rgba: new Uint8ClampedArray(16 * 16 * 4).fill(255) });
        }
      }
      byDir.set(dir, map);
    }
  }
  const toLoadedPack = (dir: string, sprites: Map<string, RawBakedSprite>): V8LoadedPack => ({
    dir,
    manifest: {
      version: 1,
      generator: 'test',
      image: 'sheet.png',
      sprites: [...sprites.values()].map((s) => ({
        id: s.id,
        x: 0,
        y: 0,
        w: s.width,
        h: s.height,
        anchorX: Math.round(s.width * s.anchorX),
        anchorY: Math.round(s.height * s.anchorY),
        layer: s.layer,
        pixelScale: 1 as const,
        silhouette: true,
        tags: [],
      })),
    },
    sprites,
  });
  setV8PackRetryDelayMsForTest(0);
  setV8PackLoaderForTest(async (dir) => {
    const custom = byDir.get(dir);
    if (custom) return toLoadedPack(dir, custom);
    const stubId = `v8_stub_${dir}`;
    const stub = new Map<string, RawBakedSprite>([
      [
        stubId,
        {
          id: stubId,
          width: 4,
          height: 4,
          rgba: new Uint8ClampedArray(4 * 4 * 4).fill(255),
          anchorX: 0.5,
          anchorY: 0.5,
          layer: 'L2_GroundUnits',
          pixelScale: 1,
        },
      ],
    ]);
    return toLoadedPack(dir, stub);
  });
  return () => {
    setV8PackLoaderForTest(null);
    setV8PackRetryDelayMsForTest(null);
    resetV8PackCacheForTest();
  };
}

/** Build minimal opaque stub sprites for a BossVisualSpec so headless Node tests still exercise full drawBoss / split-hulk / silhouette / emissive wiring. */
function bakeStubBossPack(spec: BossVisualSpec): Map<string, RawBakedSprite> {
  const out = new Map<string, RawBakedSprite>();
  const layer = spec.layer === 'air' ? ('L3_AirUnits' as const) : ('L2_GroundUnits' as const);
  const add = (id: string | undefined, emissive = false, w = 16, h = 16): void => {
    if (!id || out.has(id)) return;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
    const sprite: RawBakedSprite = emissive
      ? {
          id,
          width: w,
          height: h,
          rgba,
          emissiveRgba: new Uint8ClampedArray(rgba),
          anchorX: 0.5,
          anchorY: 0.5,
          layer,
          pixelScale: 1,
        }
      : {
          id,
          width: w,
          height: h,
          rgba,
          anchorX: 0.5,
          anchorY: 0.5,
          layer,
          pixelScale: 1,
        };
    out.set(id, sprite);
  };
  add(spec.hullSpriteId, false, 32, 32);
  add(spec.splitHulkSpriteId, false, 32, 32);
  for (const s of spec.shadowParts ?? []) add(s.spriteId, false, 32, 32);
  for (const a of spec.animatedLayers ?? []) for (const f of a.frames) add(f, true, 12, 12);
  for (const c of spec.cores ?? []) {
    add(c.lockedSpriteId, false, 16, 16);
    add(c.baySpriteId, false, 16, 16);
    add(c.exposedSpriteId, true, 16, 16);
    if (c.shutter) {
      add(c.shutter.leftSpriteId, false, 16, 16);
      add(c.shutter.rightSpriteId, false, 16, 16);
    }
  }
  for (const p of spec.parts ?? []) {
    add(p.liveSpriteId, false, 16, 16);
    add(p.wreckedSpriteId, false, 16, 16);
  }
  // v0.8 overlay sprites exercised by shuttered S3 hood & S6 airborne flight shadow tests:
  if (spec.bossId === 'boss_s3_rail_fortress') {
    add('v8b_cs3_hood', false, 24, 24);
  } else if (spec.bossId === 'boss_s6_otakebi') {
    add('v8b_s6_hull', false, 64, 64);
    add('v8b_s6_wing_l_0', false, 32, 32);
    add('v8b_s6_wing_r_0', false, 32, 32);
    for (let i = 0; i < 4; i++) {
      add(`v8b_s6_shadow_${i}`, false, 96, 64);
      add(`v8b_s6_flame_cruise_${i}`, true, 12, 12);
      add(`v8b_s6_flame_jet_${i}`, true, 12, 16);
    }
  }
  return out;
}

describe('WT1B — PixiRenderer Foundations, L3_AirBoss Ordering, 5-Step Teardown & VRAM Budgets', () => {
  it('preserves exact 9 root RENDER_LAYERS and prepends L3_AirBoss & L3_AirBossFlash as first children of L3_AirUnits', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      // Exact 9 canonical root layers
      const stageRoot = renderer.getLayer('L0_Terrain').parent!;
      expect(stageRoot.children.map((c) => c.label)).toEqual([...RENDER_LAYERS]);

      // L3_AirBoss & L3_AirBossFlash sit strictly BEFORE L3a_Contrails, L3b_AirUnits, L3c_AirFlash, L3d_Players
      const l3 = renderer.getLayer('L3_AirUnits');
      expect(l3.children.map((c) => c.label)).toEqual([
        'L3_AirBoss',
        'L3_AirBossFlash',
        'L3a_Contrails',
        'L3b_AirUnits',
        'L3c_AirFlash',
        'L3d_Players',
      ]);
      expect(renderer.getSubContainer('L3_AirBoss')).toBe(l3.children[0]);
      expect(renderer.getSubContainer('L3_AirBossFlash')).toBe(l3.children[1]);

      // L6 contains L6a_Telegraphs & L6b_EnemyBeams under unfiltered L6_EnemyBullets
      const l6 = renderer.getLayer('L6_EnemyBullets');
      expect(l6.children.map((c) => c.label)).toContain('L6a_Telegraphs');
      expect(l6.children.map((c) => c.label)).toContain('L6b_EnemyBeams');

      // Enabling lighting + deuteranopia keeps L2b_AirShadows & L6..L8 100% unfiltered & unlit
      renderer.initLightingFilters();
      renderer.setAccessibility({
        ...DEFAULT_RENDER_ACCESSIBILITY,
        colorBlindMode: 'deuteranopia',
        graphicsQuality: 'high',
      });
      const wire = renderer.inspectFilterWiring();
      expect(wire.L2b_AirShadows.count).toBe(0);
      expect(wire.L2b_AirShadows.hasFilteredAncestor).toBe(false);
      expect(wire.L6_EnemyBullets.count).toBe(0);
      expect(wire.L6_EnemyBullets.hasFilteredAncestor).toBe(false);
      expect(wire.L7_PlayerHitboxes.count).toBe(0);
      expect(wire.L8_InWorldHUD.count).toBe(0);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('queues prepareSector() before init/mount and applies pendingSectorId + initialScrollPx when mounting', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      expect(renderer.getPendingSectorPreparation()).toBeNull();

      // Call prepareSector BEFORE init()/mountRuntimeResources()
      renderer.prepareSector('sec_2_azure_armada', 144);
      expect(renderer.getPendingSectorPreparation()).toEqual({
        sectorId: 'sec_2_azure_armada',
        initialScrollPx: 144,
      });
      expect(renderer.currentSectorId).toBe('sec_2_azure_armada');

      // Mounting runtime resources consumes the pending sector & scroll cleanly
      renderer.mountRuntimeResources();
      expect(renderer.getPendingSectorPreparation()).toBeNull();
      expect(renderer.currentSectorId).toBe('sec_2_azure_armada');

      const hybrid = renderer.getHybridAtlas();
      expect(hybrid).not.toBeNull();
      expect(hybrid!.activeSectorId).toBe('sec_2_azure_armada');
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('executes strict 5-step PixiJS v8 teardown on prepareSector(), clears aftermath, pre-uploads new GPU sources, runs warmup draw, and honors VRAM budgets', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const initSourceCalls: BufferImageSource[] = [];
    const onWarmupDraw = vi.fn();

    const customS2BossId = 'boss_test_s2_air';
    const customS2Spec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: customS2BossId,
      sectorId: 'sec_2_azure_armada',
      layer: 'air',
    };
    registerBossVisualSpec(customS2Spec);
    const restorePacks = installStubV8BossPacks([
      ['sec_1_emerald_foothills', BOSS_S1_VISUAL_SPEC],
      ['sec_2_azure_armada', customS2Spec],
    ]);

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks('sec_1_emerald_foothills');
      renderer.initLightingFilters();
      renderer.mountRuntimeResources({
        initSource: (src) => {
          expect(src.destroyed, `initSource received destroyed source ${src.label}`).toBe(false);
          initSourceCalls.push(src);
        },
        onWarmupDraw,
      });

      const hybrid = renderer.getHybridAtlas()!;
      expect(hybrid).not.toBeNull();
      expect(renderer.currentSectorId).toBe('sec_1_emerald_foothills');

      // Capture S1 Core & Sector GPU sources BEFORE swap
      const coreSourcesBefore = hybrid.getCoreGpuSources();
      const s1SectorSources = hybrid.getSectorGpuSources();
      expect(coreSourcesBefore.length).toBeGreaterThanOrEqual(2);
      expect(s1SectorSources.length).toBeGreaterThanOrEqual(3);

      // Verify S1 VRAM metrics (add 2 RTs of 540×720×4 = 3,110,400 bytes to account for WebGL playerFireRT + sceneRT)
      const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
      const s1Vram = renderer.getVramMetrics();
      const s1Diag = renderer.getRenderDiagnostics(60);
      expect(s1Diag.atlasVramBytes).toBe(s1Vram.atlasVramBytes);
      expect(s1Diag.totalVramBytes).toBe(s1Vram.totalVramBytes);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
      expect(s1Vram.totalVramBytes + twoRtBytes).toBeLessThanOrEqual(TOTAL_RENDERER_VRAM_BUDGET_BYTES);

      // Populate sector-scoped aftermath before swapping to Sector 2
      renderer.vfx.spawnDecal('v8_fx_crater_lg', 120, 140, 0);
      renderer.vfx.living.husks[0]!.active = true;
      renderer.vfx.living.husks[0]!.kind = 'husk_tank_heavy';
      renderer.vfx.living.destroyedBridgeIds.add(42);
      renderer.vfx.living.train.active = true;
      expect(renderer.vfx.decals.some((d) => d.active)).toBe(true);
      expect(renderer.vfx.living.activeHuskCount()).toBe(1);

      initSourceCalls.length = 0;
      onWarmupDraw.mockClear();

      // Step 5-stage swap to Sector 2
      await renderer.prepareSector('sec_2_azure_armada', 120);

      // (c) All sector aftermath was purged
      expect(renderer.vfx.decals.some((d) => d.active)).toBe(false);
      expect(renderer.vfx.living.activeHuskCount()).toBe(0);
      expect(renderer.vfx.living.destroyedBridgeIds.size).toBe(0);
      expect(renderer.vfx.living.train.active).toBe(false);

      // (d) All old S1 Sector Pack BufferImageSources were destroyed(true), while Core remained 100% live!
      for (const src of s1SectorSources) {
        expect(src.destroyed, `old sector source ${src.label} must be destroyed`).toBe(true);
      }
      for (const src of coreSourcesBefore) {
        expect(src.destroyed, `core source ${src.label} must stay live`).toBe(false);
      }

      // (e) New Sector Pack + TerrainRibbon GPU sources were mounted & passed to initSource + 1 warmup draw
      expect(renderer.currentSectorId).toBe('sec_2_azure_armada');
      expect(hybrid.activeSectorId).toBe('sec_2_azure_armada');
      const s2SectorSources = hybrid.getSectorGpuSources();
      expect(s2SectorSources.length).toBeGreaterThanOrEqual(3);
      for (const src of s2SectorSources) {
        expect(src.destroyed).toBe(false);
        expect(initSourceCalls).toContain(src);
      }
      expect(onWarmupDraw).toHaveBeenCalledTimes(1);

      const s2Vram = renderer.getVramMetrics();
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
      expect(s2Vram.totalVramBytes + twoRtBytes).toBeLessThanOrEqual(TOTAL_RENDERER_VRAM_BUDGET_BYTES);

      // Clean dispose destroys every remaining Core & Sector BufferImageSource
      renderer.dispose();
      for (const src of coreSourcesBefore) expect(src.destroyed).toBe(true);
      for (const src of s2SectorSources) expect(src.destroyed).toBe(true);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      unregisterBossVisualSpec(customS2BossId);
      restorePacks();
    }
  });

  it('supports BossVisualSpec registry round-trip and preserves S1 default spec', () => {
    expect(getBossVisualSpec('boss_s1_colossus')).toBe(BOSS_S1_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_1_emerald_foothills')).toBe(BOSS_S1_VISUAL_SPEC);
    expect(getRegisteredBossVisualIds()).toContain('boss_s1_colossus');

    const testAirBoss: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: 'boss_s6_test_otakebi',
      sectorId: 'sec_6_sky_citadel',
      layer: 'air',
    };
    registerBossVisualSpec(testAirBoss);
    try {
      expect(getBossVisualSpec('boss_s6_test_otakebi')?.layer).toBe('air');
      expect(getBossVisualSpecForSector('sec_6_sky_citadel')?.bossId).toBe('boss_s6_test_otakebi');
    } finally {
      unregisterBossVisualSpec('boss_s6_test_otakebi');
    }
    expect(getBossVisualSpec('boss_s6_test_otakebi')).toBeNull();
  });

  it('computes oriented capsule-beam endpoints strictly from angleAng even when velocity differs', () => {
    // 1. Moving beam pointing straight down (angleAng = 256) with alpha interpolation
    const downward = computeCapsuleBeamEndpoints(
      {
        x: 135 * FX_SCALE,
        y: 120 * FX_SCALE,
        vx: 0,
        vy: 10 * FX_SCALE,
        angleAng: 256,
        lengthFx: 80 * FX_SCALE,
        radiusFx: 6 * FX_SCALE,
      },
      0.5,
    );
    expect(downward.x0).toBeCloseTo(135, 5);
    expect(downward.y0).toBeCloseTo(115, 5); // 120 - 10 * 0.5
    expect(downward.x1).toBeCloseTo(135, 5);
    expect(downward.y1).toBeCloseTo(195, 5); // 115 + 80
    expect(downward.radiusPx).toBeCloseTo(6, 5);

    // 2. Sweeping beam moving horizontally (+X) while oriented straight down (angleAng = 256):
    //    origin interpolates along vx, but endpoints align strictly with angleAng (matching sim!).
    const sweeping = computeCapsuleBeamEndpoints(
      {
        x: 140 * FX_SCALE,
        y: 80 * FX_SCALE,
        vx: 10 * FX_SCALE,
        vy: 0,
        angleAng: 256,
        lengthFx: 64 * FX_SCALE,
        radiusFx: 5 * FX_SCALE,
      },
      0.5,
    );
    expect(sweeping.x0).toBeCloseTo(135, 5);
    expect(sweeping.y0).toBeCloseTo(80, 5);
    expect(sweeping.x1).toBeCloseTo(135, 5);
    expect(sweeping.y1).toBeCloseTo(144, 5);
    expect(sweeping.radiusPx).toBeCloseTo(5, 5);

    // 3. Stationary beam aligned via 1024-step angleAng (512 = 180 deg = -X)
    const stationaryLeft = computeCapsuleBeamEndpoints(
      {
        x: 200 * FX_SCALE,
        y: 90 * FX_SCALE,
        vx: 0,
        vy: 0,
        angleAng: 512,
        lengthFx: 60 * FX_SCALE,
        radiusFx: 4 * FX_SCALE,
      },
      1,
    );
    expect(stationaryLeft.x0).toBeCloseTo(200, 5);
    expect(stationaryLeft.y0).toBeCloseTo(90, 5);
    expect(stationaryLeft.x1).toBeCloseTo(140, 5);
    expect(stationaryLeft.y1).toBeCloseTo(90, 5);
    expect(stationaryLeft.radiusPx).toBeCloseTo(4, 5);

    // 4. Minimum length (8 px) & radius (2 px) clamps
    const clamped = computeCapsuleBeamEndpoints(
      {
        x: 50 * FX_SCALE,
        y: 50 * FX_SCALE,
        vx: 1 * FX_SCALE,
        vy: 0,
        angleAng: 0,
        lengthFx: 0,
        radiusFx: 0,
      },
      1,
    );
    expect(clamped.x1 - clamped.x0).toBeCloseTo(8, 5);
    expect(clamped.radiusPx).toBe(2);
  });

  it('includes S1 freight train sprites in silhouette atlas while staying inside 512x512 silhouette and 64 MB atlas budgets', () => {
    const coreAManifest = JSON.parse(
      readFileSync(resolve(__dirname, '../../assets/sprites/core-a/manifest.json'), 'utf8'),
    ) as { sprites: { id: string; replaces?: string; w: number; h: number; layer: string; silhouette: boolean }[] };
    const trainEntries = coreAManifest.sprites.filter((s) => s.replaces?.startsWith('train_'));
    expect(trainEntries.length).toBeGreaterThan(0);

    const trainBaked = new Map<string, RawBakedSprite>();
    for (const e of trainEntries) {
      expect(e.silhouette, `train sprite ${e.id} (${e.replaces}) must declare silhouette: true`).toBe(true);
      const raw: RawBakedSprite = {
        id: e.replaces!,
        width: e.w,
        height: e.h,
        rgba: new Uint8ClampedArray(e.w * e.h * 4).fill(255),
        anchorX: 0.5,
        anchorY: 0.5,
        layer: 'L2_GroundUnits',
        pixelScale: 1,
      };
      expect(needsSilhouetteSprite(raw), `train sprite ${raw.id} must have a contact shadow silhouette`).toBe(true);
      trainBaked.set(raw.id, raw);
    }

    const hybrid = createHybridSpriteAtlas(bakeCoreSprites());
    try {
      hybrid.mountSectorPack('sec_1_emerald_foothills', trainBaked);
      for (const id of trainBaked.keys()) {
        expect(hybrid.silhouette(id), `${id} silhouette`).not.toBeNull();
      }
      const silSources = hybrid.getSectorGpuSources().filter((src) => src.label.includes('silhouette'));
      expect(silSources).toHaveLength(1);
      expect(silSources[0]!.width).toBeLessThanOrEqual(512);
      expect(silSources[0]!.height).toBeLessThanOrEqual(512);
      expect(silSources[0]!.width * silSources[0]!.height * 4).toBeLessThanOrEqual(1 * MB);
      expect(hybrid.atlasVramBytes).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
    } finally {
      hybrid.destroy();
    }
  });

  it('classifies liquid/abyss surfaces strictly via isNonSolidSurface() for crater/husk/napalm gating', () => {
    const nonSolid: readonly SurfaceKind[] = ['water', 'slag', 'cloud_abyss'];
    const solid: readonly SurfaceKind[] = ['sand', 'ice', 'deck', 'bridge', 'forest', 'rail', 'road', 'concrete', 'turf'];
    for (const s of nonSolid) expect(isNonSolidSurface(s), s).toBe(true);
    for (const s of solid) expect(isNonSolidSurface(s), s).toBe(false);
  });

  it('v0.7 retires the 8-livery LRU: no livery API, all 50 weapon-bound planes mapped in Core v0.8 packs & total VRAM <= 128 MB (v0.8 §4)', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.initLightingFilters();
      renderer.mountRuntimeResources();
      const r = renderer as unknown as Record<string, unknown>;
      for (const retired of ['setLiveries', 'getLiveries', 'isP2ContrastTrimActive', 'resolvePilotAirframeTexture']) {
        expect(r[retired], `retired renderer API ${retired}`).toBeUndefined();
      }
      const hybrid = renderer.getHybridAtlas()!;
      const h = hybrid as unknown as Record<string, unknown>;
      expect(h.liveryCacheSize).toBeUndefined();
      expect(h.liveryVramBytes).toBeUndefined();

      const root = resolve(__dirname, '../..');
      const replaced = new Set<string>();
      for (const dir of ['v7-planes-jets', 'v7-planes-props'] as const) {
        const m = JSON.parse(readFileSync(resolve(root, 'assets/sprites', dir, 'manifest.json'), 'utf8')) as {
          sprites: { replaces?: string }[];
        };
        for (const s of m.sprites) if (s.replaces) replaced.add(s.replaces);
      }
      for (const weaponId of WEAPON_PLANE_ORDER) {
        for (const pilot of [0, 1] as const) {
          for (const bank of [-2, -1, 0, 1, 2] as const) {
            const id = planeSpriteId(weaponId, pilot, bank);
            expect(replaced.has(id) || hybrid.has(id), id).toBe(true);
          }
        }
      }

      const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
      const vram = renderer.getVramMetrics();
      expect((vram as unknown as Record<string, unknown>).liveryAtlasVramBytes).toBeUndefined();
      expect(vram.coreAtlasVramBytes).toBe(6 * MB);
      expect(vram.atlasVramBytes).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
      expect(vram.totalVramBytes + twoRtBytes).toBeLessThanOrEqual(TOTAL_RENDERER_VRAM_BUDGET_BYTES);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('keeps a destroyed Dreadnought bow turret on its socket through turns and hull defeat', async () => {
    const sectorId = 'sec_2_azure_armada';
    const restorePacks = installStubV8BossPacks([[sectorId, BOSS_S2_VISUAL_SPEC]]);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks(sectorId);
      renderer.mountRuntimeResources({ initialSectorId: sectorId });
      const atlas = renderer.getHybridAtlas()!;
      const world = createWorldState(createV07WorldInit({
        contentHash: 0, seed: 37, mode: 'solo', sectorId, weapons: ['wpn_spread', null],
      }));
      const boss = world.boss;
      boss.active = true;
      boss.bossId = 'boss_s2_dreadnought';
      boss.x = 135 * FX_SCALE;
      boss.y = 90 * FX_SCALE;
      boss.bodyAng1024[0] = 0;
      const fl = world.pools.enemies[allocBossEnemy(world)]!;
      fl.bossPartId = 'boss_s2_dreadnought_turret_fl';
      fl.x = boss.x - 36 * FX_SCALE;
      fl.y = boss.y + 18 * FX_SCALE;
      fl.hpSub = fl.maxHpSub = 100_000;
      renderer['drawBoss'](world, 1, atlas);
      fl.active = false;
      const checkWreck = (dx: number, dy: number) => {
        renderer['drawBoss'](world, 1, atlas);
        const pool = renderer['bossPool'];
        const turret = pool['sprites'].slice(0, pool.count).find(s => s.texture === atlas.get('boss_s2_turret_wreck'));
        expect(turret?.x).toBe((135 + dx) * RENDER_SCALE);
        expect(turret?.y).toBe((90 + dy) * RENDER_SCALE);
      };
      checkWreck(-36, 18);
      boss.bodyAng1024[0] = 256;
      checkWreck(-18, -36);
      boss.active = false;
      Object.assign(renderer.vfx.living.bossWreck, {
        active: true, bossId: boss.bossId, x: 135, y: 90, rootAng1024: 768, ageTicks: 19,
      });
      checkWreck(18, 36);
    } finally {
      renderer.dispose();
      restorePacks();
    }
  });

  it('WT3B swaps S1 -> S2 -> S3 -> S4 -> S1 via prepareSector() within <= 64 MB Atlas / <= 128 MB Total VRAM and resolves all S2–S4 boss specs & enemy husks', async () => {
    // 1. Verify all 4 built-in BossVisualSpecs are registered & indexed by bossId + sectorId
    expect(getBossVisualSpec('boss_s2_dreadnought')).toBe(BOSS_S2_VISUAL_SPEC);
    expect(getBossVisualSpec('boss_s3_rail_fortress')).toBe(BOSS_S3_VISUAL_SPEC);
    expect(getBossVisualSpec('boss_s4_twin_leviathan')).toBe(BOSS_S4_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_2_azure_armada')).toBe(BOSS_S2_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_3_foundry_rail')).toBe(BOSS_S3_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_4_scorched_dune')).toBe(BOSS_S4_VISUAL_SPEC);
    expect(BOSS_S4_VISUAL_SPEC.cores).toHaveLength(2);
    expect(BOSS_S4_VISUAL_SPEC.cores[0]).toMatchObject({ corePartId: 'boss_s4_twin_leviathan_core_l', offsetX: -34, offsetY: 0, armorGroup: 0 });
    expect(BOSS_S4_VISUAL_SPEC.cores[1]).toMatchObject({ corePartId: 'boss_s4_twin_leviathan_core_r', offsetX: 34, offsetY: 0, armorGroup: 1 });

    // 2. Verify S2–S4 husk mapping & desert shutter bunker pose wiring
    expect(huskKindForEnemyId('enemy_gunboat')).toBe('none');
    expect(huskKindForEnemyId('enemy_destroyer')).toBe('none');
    expect(huskKindForEnemyId('enemy_sea_convoy')).toBe('none');
    expect(huskKindForEnemyId('enemy_coastal_battery')).toBe('husk_coastal_battery');
    expect(huskKindForEnemyId('enemy_rail_locomotive')).toBe('husk_rail_car');
    expect(huskKindForEnemyId('enemy_rail_flak_car')).toBe('husk_rail_car');
    expect(huskKindForEnemyId('enemy_rail_cannon_car')).toBe('husk_rail_car');
    expect(huskKindForEnemyId('enemy_heavy_crawler')).toBe('husk_heavy_crawler');
    expect(huskKindForEnemyId('enemy_desert_shutter_bunker')).toBe('husk_desert_bunker');
    expect(huskKindForEnemyId('enemy_rocket_battery')).toBe('husk_desert_bunker');
    expect(huskKindForEnemyId('enemy_desert_convoy')).toBe('husk_desert_convoy');
    expect(shutterBunkerPose(90, false, true)).toBe('closed');
    expect(shutterBunkerPose(90, true, true)).toBe('open');

    // 3. Full live prepareSector() swap chain S1 -> S2 -> S3 -> S4 -> S1
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sectorSpecs: readonly [SectorId, BossVisualSpec][] = [
      ['sec_1_emerald_foothills', BOSS_S1_VISUAL_SPEC],
      ['sec_2_azure_armada', BOSS_S2_VISUAL_SPEC],
      ['sec_3_foundry_rail', BOSS_S3_VISUAL_SPEC],
      ['sec_4_scorched_dune', BOSS_S4_VISUAL_SPEC],
    ];
    const restorePacks = installStubV8BossPacks(sectorSpecs);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks('sec_1_emerald_foothills');
      renderer.initLightingFilters();
      renderer.mountRuntimeResources();
      const hybrid = renderer.getHybridAtlas()!;
      const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
      const coreSources = hybrid.getCoreGpuSources();

      const chain = [
        'sec_2_azure_armada',
        'sec_3_foundry_rail',
        'sec_4_scorched_dune',
        'sec_1_emerald_foothills',
      ] as const;

      let prevSectorSources = hybrid.getSectorGpuSources();
      for (const nextSector of chain) {
        await renderer.prepareSector(nextSector, 120);
        // Previous sector sources cleanly destroyed; Core sources stay live
        for (const src of prevSectorSources) {
          expect(src.destroyed, `old source ${src.label} must be destroyed after swap to ${nextSector}`).toBe(true);
        }
        for (const src of coreSources) {
          expect(src.destroyed, `core source ${src.label} must stay live`).toBe(false);
        }
        expect(renderer.currentSectorId).toBe(nextSector);
        expect(hybrid.activeSectorId).toBe(nextSector);

        const vram = renderer.getVramMetrics();
        expect(vram.atlasVramBytes, `${nextSector} atlas VRAM <= 64 MB`).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
        expect(vram.totalVramBytes + twoRtBytes, `${nextSector} total VRAM <= 128 MB`).toBeLessThanOrEqual(
          TOTAL_RENDERER_VRAM_BUDGET_BYTES,
        );
        prevSectorSources = hybrid.getSectorGpuSources();
        expect(prevSectorSources).toHaveLength(3); // 1 Albedo + 1 Silhouette + 1 Emissive
      }
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      restorePacks();
    }
  });

  it('P0-5: S4 Boss twin_orbit sockets align with rendered catamaran hull', () => {
    // S4 Twin-Hull Leviathan uses twin_orbit and its sim part offsets match rendered catamaran hull sockets to the exact pixel
    expect(BOSSES.boss_s4_twin_leviathan.motion.kind).toBe('twin_orbit');
    for (const partSpec of BOSS_S4_VISUAL_SPEC.parts) {
      const defPart = BOSSES.boss_s4_twin_leviathan.parts.find((p) => p.id === partSpec.partId);
      expect(defPart, partSpec.partId).toBeDefined();
      expect(defPart!.offsetXFx / FX_SCALE, `${partSpec.partId} offsetX`).toBe(partSpec.offsetX);
      expect(defPart!.offsetYFx / FX_SCALE, `${partSpec.partId} offsetY`).toBe(partSpec.offsetY);
    }
    for (const coreSpec of BOSS_S4_VISUAL_SPEC.cores) {
      const defCore = BOSSES.boss_s4_twin_leviathan.parts.find((p) => p.id === coreSpec.corePartId);
      expect(defCore, coreSpec.corePartId).toBeDefined();
      expect(defCore!.offsetXFx / FX_SCALE, `${coreSpec.corePartId} offsetX`).toBe(coreSpec.offsetX);
      expect(defCore!.offsetYFx / FX_SCALE, `${coreSpec.corePartId} offsetY`).toBe(coreSpec.offsetY);
    }
  });

  it('WT4B S6 Airborne Otakebi Layering: live hull & airborne split-hulk render on L3_AirBoss (below contrails/players, above L2b_AirShadows & L2c_MidAirClouds) while casting non-overlapping shadows onto L2b_AirShadows', async () => {
    expect(BOSS_S5_VISUAL_SPEC.layer).toBe('ground');
    expect(BOSS_S6_VISUAL_SPEC.layer).toBe('air');
    expect(getBossVisualSpec('boss_s5_cryo_carrier')).toBe(BOSS_S5_VISUAL_SPEC);
    expect(getBossVisualSpec('boss_s6_otakebi')).toBe(BOSS_S6_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_5_frostbound_perimeter')).toBe(BOSS_S5_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_5_frostbound')).toBe(BOSS_S5_VISUAL_SPEC);
    expect(getBossVisualSpecForSector('sec_6_sky_citadel')).toBe(BOSS_S6_VISUAL_SPEC);

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const restorePacks = installStubV8BossPacks([['sec_6_sky_citadel', BOSS_S6_VISUAL_SPEC]]);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.initLightingFilters();
      renderer.mountRuntimeResources();
      await renderer.prepareSector('sec_6_sky_citadel', 0);

      // Verify exact L3_AirUnits child order: L3_AirBoss[0], L3_AirBossFlash[1] strictly BEFORE L3a_Contrails..L3d_Players
      const l3 = renderer.getLayer('L3_AirUnits');
      expect(l3.children[0]!.label).toBe('L3_AirBoss');
      expect(l3.children[1]!.label).toBe('L3_AirBossFlash');
      expect(l3.children.map((c) => c.label)).toEqual([
        'L3_AirBoss',
        'L3_AirBossFlash',
        'L3a_Contrails',
        'L3b_AirUnits',
        'L3c_AirFlash',
        'L3d_Players',
      ]);

      // L2b_AirShadows & L2c_MidAirClouds sit in L2_GroundUnits (strictly BELOW L3_AirUnits!)
      const stageRoot = l3.parent!;
      const l2Idx = stageRoot.children.indexOf(renderer.getLayer('L2_GroundUnits'));
      const l3Idx = stageRoot.children.indexOf(l3);
      expect(l2Idx).toBeGreaterThanOrEqual(0);
      expect(l3Idx).toBeGreaterThan(l2Idx);

      // 1. Live Airborne Otakebi draw pass
      const world: WorldState = createWorldState({
        ...createV07WorldInit({
          contentHash: 0,
          seed: 101,
          mode: 'solo',
          sectorId: 'sec_6_sky_citadel' as unknown as SectorId,
          weapons: ['wpn_spread', 'wpn_spread'],
          startWeaponLevel: 2,
          initialAutofire: [false, false],
        }),
        sectorIndex: 5,
      });
      world.tick = 120;
      world.timeline.segmentIndex = 7;
      world.boss.active = true;
      world.boss.bossId = 'boss_s6_otakebi' as unknown as typeof world.boss.bossId;
      world.boss.phaseIndex = 0;
      world.boss.x = 135 * FX_SCALE;
      world.boss.y = 84 * FX_SCALE;
      world.boss.totalHardpoints = 4;
      world.boss.destroyedHardpoints = 0;
      world.boss.coreHpSub = 840_000;
      world.boss.coreMaxHpSub = 840_000;

      // Spawn Ph1 wing batteries (Ph2 pylons remain dormant)
      for (const partId of [
        'boss_s6_otakebi_wing_fl',
        'boss_s6_otakebi_wing_fr',
        'boss_s6_otakebi_wing_rl',
        'boss_s6_otakebi_wing_rr',
      ]) {
        const idx = allocBossEnemy(world);
        const slot = world.pools.enemies[idx]!;
        slot.bossPartId = partId as unknown as typeof slot.bossPartId;
        slot.layer = 'air';
        slot.x = world.boss.x;
        slot.y = world.boss.y;
        slot.hpSub = 120_000;
        slot.maxHpSub = 120_000;
      }

      const priv = renderer as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        airBossPool: { readonly used: number };
        bossPool: { readonly used: number };
        airShadowPool: { begin(): void; end(): void; readonly used: number; readonly sprites: readonly { visible: boolean; tint: number }[] };
        contactShadowPool: { begin(): void; end(): void; readonly used: number };
        drawBoss(w: typeof world, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>): void;
      };

      renderer.vfx.observeWorld(world);
      priv.airShadowPool.begin();
      priv.contactShadowPool.begin();
      priv.drawBoss(world, 1, priv.atlas);
      priv.airShadowPool.end();
      priv.contactShadowPool.end();

      // Live Otakebi MUST render ONLY into L3_AirBoss (airBossPool) and NEVER ground bossPool!
      // 2 cruise flames + 2 swept wings + 2 wing-clamp overlays (Boss Rig v2) + 1 hull + 4 live wing batteries + 1 locked core = 12 visible sprites
      expect(priv.airBossPool.used).toBe(12);
      expect(priv.bossPool.used).toBe(0);
      // Casts unified airborne flight shadow silhouette (`v8b_s6_shadow_0` = hull + docked wings union, zero double-darkening) onto L2b_AirShadows, 0 onto ground contactShadowPool
      expect(priv.airShadowPool.used).toBe(1);
      expect(priv.contactShadowPool.used).toBe(0);
      expect(priv.airShadowPool.sprites[0]!.visible).toBe(true);
      expect(priv.airShadowPool.sprites[0]!.tint).toBe(0x000000);

      // 2. Airborne Split-Hulk Defeat Sequence draw pass (ticks 82..119)
      world.boss.active = false;
      world.boss.defeated = true;
      renderer.vfx.living.bossWreck.active = true;
      renderer.vfx.living.bossWreck.bossId = 'boss_s6_otakebi';
      renderer.vfx.living.bossWreck.layer = 'air';
      renderer.vfx.living.bossWreck.phase = 'split_hulk';
      renderer.vfx.living.bossWreck.showSplitHulk = true;
      renderer.vfx.living.bossWreck.x = 135;
      renderer.vfx.living.bossWreck.y = 88;
      renderer.vfx.living.bossWreck.ageTicks = 96;
      renderer.vfx.living.bossWreck.splitHulkAlpha = 1;
      renderer.vfx.living.bossWreck.splitGapPx = 12;

      priv.airShadowPool.begin();
      priv.contactShadowPool.begin();
      priv.drawBoss(world, 1, priv.atlas);
      priv.airShadowPool.end();
      priv.contactShadowPool.end();

      // Sculpted whole-hulk wreck (`hulkWhole = true`) MUST render on L3_AirBoss and cast shadow onto L2b_AirShadows!
      expect(BOSS_S6_VISUAL_SPEC.hulkWhole).toBe(true);
      expect(priv.airBossPool.used).toBe(1);
      expect(priv.bossPool.used).toBe(0);
      expect(priv.airShadowPool.used).toBe(1);
      expect(priv.contactShadowPool.used).toBe(0);

      // 3. Napalm scorch suppression over S6 open 'cloud_abyss' (0 decals!) vs active fortress 'deck' (1 decal)
      const gPriv = renderer as unknown as {
        terrainField: { observeTimeline(sectorId: string, seg: number, scrollPx: number): void; reset(sectorId: string): void };
        scrollPxScratch: number;
        groundFxPool: { readonly used: number };
        drawGroundFx(w: typeof world, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>): void;
      };
      const napalmSlot = world.pools.hazards[0]!;
      napalmSlot.active = true;
      napalmSlot.uid = 9001;
      napalmSlot.kind = 'napalm';
      napalmSlot.x = 135 * FX_SCALE;
      napalmSlot.y = 180 * FX_SCALE;
      napalmSlot.radiusFx = 24 * FX_SCALE;
      napalmSlot.remainingTicks = 120;
      napalmSlot.maxTicks = 180;

      gPriv.scrollPxScratch = 0;
      gPriv.terrainField.reset('sec_6_sky_citadel');
      gPriv.terrainField.observeTimeline('sec_6_sky_citadel', 7, 0); // cloud_abyss
      gPriv.drawGroundFx(world, 1, priv.atlas);
      expect(gPriv.groundFxPool.used).toBe(0);

      gPriv.terrainField.reset('sec_6_sky_citadel');
      gPriv.terrainField.observeTimeline('sec_6_sky_citadel', 3, 0); // fortress deck
      gPriv.drawGroundFx(world, 1, priv.atlas);
      expect(gPriv.groundFxPool.used).toBe(1);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      restorePacks();
    }
  });

  it('WT4B Full 6-Sector Swap Chain (S1 -> S2 -> S3 -> S4 -> S5 -> S6 -> S1): stays strictly <= 64 MB Sprite/Atlas VRAM and <= 128 MB Total Renderer VRAM with zero leaked sources', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const allSpecs: readonly [SectorId, BossVisualSpec][] = [
      ['sec_1_emerald_foothills', BOSS_S1_VISUAL_SPEC],
      ['sec_2_azure_armada', BOSS_S2_VISUAL_SPEC],
      ['sec_3_foundry_rail', BOSS_S3_VISUAL_SPEC],
      ['sec_4_scorched_dune', BOSS_S4_VISUAL_SPEC],
      ['sec_5_frostbound_perimeter', BOSS_S5_VISUAL_SPEC],
      ['sec_6_sky_citadel', BOSS_S6_VISUAL_SPEC],
    ];
    const restorePacks = installStubV8BossPacks(allSpecs);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks('sec_1_emerald_foothills');
      renderer.initLightingFilters();
      renderer.mountRuntimeResources();
      const hybrid = renderer.getHybridAtlas()!;
      const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
      const coreSources = hybrid.getCoreGpuSources();

      const fullChain = [
        'sec_2_azure_armada',
        'sec_3_foundry_rail',
        'sec_4_scorched_dune',
        'sec_5_frostbound_perimeter',
        'sec_6_sky_citadel',
        'sec_1_emerald_foothills',
      ] as const;

      let prevSectorSources = hybrid.getSectorGpuSources();
      for (const nextSector of fullChain) {
        await renderer.prepareSector(nextSector, 120);
        for (const src of prevSectorSources) {
          expect(src.destroyed, `old source ${src.label} must be destroyed after swap to ${nextSector}`).toBe(true);
        }
        for (const src of coreSources) {
          expect(src.destroyed, `core source ${src.label} must stay live`).toBe(false);
        }
        expect(renderer.currentSectorId).toBe(nextSector);
        expect(hybrid.activeSectorId).toBe(nextSector);

        const vram = renderer.getVramMetrics();
        expect(hybrid.sectorVramBytes, `${nextSector} sector pack VRAM <= 24 MB`).toBeLessThanOrEqual(
          SECTOR_ATLAS_VRAM_BUDGET_BYTES,
        );
        expect(vram.atlasVramBytes, `${nextSector} sprite/atlas VRAM <= 64 MB`).toBeLessThanOrEqual(
          SPRITE_ATLAS_VRAM_BUDGET_BYTES,
        );
        expect(vram.totalVramBytes + twoRtBytes, `${nextSector} total renderer VRAM <= 128 MB`).toBeLessThanOrEqual(
          TOTAL_RENDERER_VRAM_BUDGET_BYTES,
        );
        prevSectorSources = hybrid.getSectorGpuSources();
        expect(prevSectorSources).toHaveLength(3); // 1 Albedo + 1 Silhouette + 1 Emissive
      }
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      restorePacks();
    }
  });

  it('Astra P0-3: keeps Pixi TexturePool backing FBOs compact (540×720, NEVER 810×1024) and total VRAM <= 22.0 MiB at fractional 810×1080 + colorBlindMode + high quality on Sector 2 (v0.7: no livery cache)', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const fakeExternalRendererUid = 999_810;
    // Simulate fractional 1920×1080 display (`810×1080` backbuffer = 1.5× scale) registered on Pixi TexturePool!
    TexturePool.setScreenSize(fakeExternalRendererUid, 810, 1080, 1);
    const renderer = new PixiRenderer({
      latencyMarker: false,
      accessibility: {
        ...DEFAULT_RENDER_ACCESSIBILITY,
        graphicsQuality: 'high',
        colorBlindMode: 'deuteranopia',
        displayScaleMode: 'sharp_fit',
      },
    });
    try {
      renderer.initLightingFilters();
      renderer.mountRuntimeResources({ initialSectorId: 'sec_2_azure_armada' });
      renderer.setAccessibility({
        ...DEFAULT_RENDER_ACCESSIBILITY,
        graphicsQuality: 'high',
        colorBlindMode: 'deuteranopia',
        displayScaleMode: 'sharp_fit',
      });

      // Simulate active fractional present pass (`810×1080` backbuffer)
      const priv = renderer as unknown as {
        presentPassActive: boolean;
        l0LightFilter: { resolution: number | 'inherit' } | null;
        l2aLightFilter: { resolution: number | 'inherit' } | null;
        l3LightFilter: { resolution: number | 'inherit' } | null;
        a11y: { filter: { resolution: number | 'inherit' } | null };
      };
      priv.presentPassActive = true;

      // 1. Every post-chain filter explicitly pins `resolution === 1`!
      expect(priv.l0LightFilter?.resolution).toBe(1);
      expect(priv.l2aLightFilter?.resolution).toBe(1);
      expect(priv.l3LightFilter?.resolution).toBe(1);
      expect(priv.a11y.filter?.resolution).toBe(1);

      // 2. Pixi TexturePool resolves `540×720` playfield filter FBOs to exact `540×720` (NEVER `810×1024`!)
      const backing = TexturePool.getOptimalSize(RENDER_W, RENDER_H, 1);
      expect(backing).toEqual({ width: RENDER_W, height: RENDER_H });

      // 3. Honest total backing VRAM (including playerFireRT + sceneRT + color-blind + high on S2) <= 22.0 MiB!
      const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
      const vram = renderer.getVramMetrics();
      const totalWithRts = vram.totalVramBytes + twoRtBytes;
      expect(totalWithRts).toBeLessThanOrEqual(TOTAL_RENDERER_VRAM_BUDGET_BYTES);
      expect(totalWithRts / MB).toBeLessThanOrEqual(20.5);

      // Verify clean screen cleanup on dispose (without renderer's 540×720 registration, 810×1080 screen yields 810×1024!)
      renderer.dispose();
      expect(TexturePool.getOptimalSize(RENDER_W, RENDER_H, 1)).toEqual({ width: 810, height: 1024 });
    } finally {
      renderer.dispose();
      TexturePool.removeScreen(fakeExternalRendererUid);
      getContextSpy.mockRestore();
    }
  });

  it('WT2-Rem-Render: wires S3 closed-turret tint, S5 leftward wind telegraph streaks, S4 cooldown tether gate, splitHulkAlpha fade (age 140/155), S6 jet cadence & S4/S6 core light overrides', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const remSpecs: readonly [SectorId, BossVisualSpec][] = [
      ['sec_1_emerald_foothills', BOSS_S1_VISUAL_SPEC],
      ['sec_3_foundry_rail', BOSS_S3_VISUAL_SPEC],
      ['sec_4_scorched_dune', BOSS_S4_VISUAL_SPEC],
      ['sec_5_frostbound_perimeter', BOSS_S5_VISUAL_SPEC],
      ['sec_6_sky_citadel', BOSS_S6_VISUAL_SPEC],
    ];
    const restorePacks = installStubV8BossPacks(remSpecs);
    const renderer = new PixiRenderer({ latencyMarker: false });
    const makeWorld = (sectorId: SectorId): WorldState =>
      createWorldState({
        ...createV07WorldInit({
          contentHash: 1,
          seed: 4040,
          mode: 'solo',
          sectorId,
          weapons: ['wpn_spread', null],
          startWeaponLevel: 1,
          initialAutofire: [true, true],
        }),
        sectorIndex: 0,
      });

    try {
      await loadV8StagePacks('sec_3_foundry_rail');
      renderer.initLightingFilters();
      renderer.mountRuntimeResources({ initialSectorId: 'sec_3_foundry_rail' });
      const priv = renderer as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        vfx: {
          ingestEvents: (ring: WorldState['events'], world?: Readonly<WorldState>) => void;
          observeWorld: (world: Readonly<WorldState>) => void;
          living: {
            boss: { lastWindCueSign: -1 | 0 | 1 };
            bossWreck: {
              active: boolean;
              bossId: string | null;
              ageTicks: number;
              showSplitHulk: boolean;
              splitHulkAlpha: number;
              splitGapPx: number;
              x: number;
              y: number;
            };
          };
        };
        bossPool: { sprites: Sprite[]; used: number };
        airBossPool: { sprites: Sprite[]; used: number };
        contactShadowPool: { begin(): void; end(): void; sprites: Sprite[]; used: number };
        airShadowPool: { begin(): void; end(): void; sprites: Sprite[]; used: number };
        bossDamageGraphics: Graphics;
        flakGraphics: Graphics;
        windGraphics: Graphics;
        drawBoss: (w: Readonly<WorldState>, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>) => void;
        drawTerrain: (w: Readonly<WorldState>, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>) => void;
        drawThermalFlak: (w: Readonly<WorldState>, alpha: number) => void;
      };

      // 1. S3 Closed Turret Shutter Tint + armored plate during live turret draw
      const wS3 = makeWorld('sec_3_foundry_rail');
      wS3.tick = 10;
      wS3.boss.active = true;
      wS3.boss.bossId = 'boss_s3_rail_fortress';
      wS3.boss.phaseIndex = 1;
      wS3.boss.x = 135 * FX_SCALE;
      wS3.boss.y = 88 * FX_SCALE;
      const closedIdx = allocBossEnemy(wS3);
      const closedPart = wS3.pools.enemies[closedIdx]!;
      closedPart.bossPartId = 'boss_s3_rail_fortress_turret_fl';
      closedPart.hpSub = 100_000;
      closedPart.maxHpSub = 100_000;
      closedPart.shutterOpen = false;
      const openIdx = allocBossEnemy(wS3);
      const openPart = wS3.pools.enemies[openIdx]!;
      openPart.bossPartId = 'boss_s3_rail_fortress_turret_fr';
      openPart.hpSub = 100_000;
      openPart.maxHpSub = 100_000;
      openPart.shutterOpen = true;

      const dmgRoundRectSpy = vi.spyOn(priv.bossDamageGraphics, 'roundRect');
      priv.contactShadowPool.begin();
      priv.drawBoss(wS3, 1, priv.atlas);
      priv.contactShadowPool.end();

      const flTex = priv.atlas.get('boss_s3_turret_fl');
      const frTex = priv.atlas.get('boss_s3_turret_fr');
      const hoodTex = priv.atlas.get('v8b_cs3_hood');
      const usedBossSprites = priv.bossPool.sprites.slice(0, priv.bossPool.used);
      const flSprite = usedBossSprites.find((s) => s.texture === flTex);
      const frSprite = usedBossSprites.find((s) => s.texture === frTex);
      const hoodSprite = usedBossSprites.find((s) => s.texture === hoodTex);
      // v0.8 S3 uses `overlayDrawsShutteredParts = true`: shuttered FL turret hides bare barrel and draws armored `v8b_cs3_hood`.
      expect(BOSS_S3_VISUAL_SPEC.overlayDrawsShutteredParts).toBe(true);
      expect(flSprite).toBeUndefined();
      expect(hoodSprite).toBeDefined();
      expect(frSprite).toBeDefined();
      expect(frSprite!.tint).toBe(0xffffff);
      expect(dmgRoundRectSpy).toHaveBeenCalledTimes(0);
      dmgRoundRectSpy.mockRestore();

      // 2. S5 Crosswind Telegraph Direction: strictly leftward during windTelegraphTicks > 0
      //    both from world.boss.windForceFx = -90 AND from boss_wind_cue fallback when windForceFx === 0!
      await renderer.prepareSector('sec_5_frostbound_perimeter', 0);
      const wS5 = makeWorld('sec_5_frostbound_perimeter');
      wS5.tick = 15;
      wS5.boss.active = true;
      wS5.boss.bossId = 'boss_s5_cryo_carrier';
      wS5.boss.windTelegraphTicks = 48;
      wS5.boss.windActiveTicks = 0;
      wS5.boss.windForceFx = -90;

      expect(resolveBossWindDirection(wS5.boss, 0)).toBe(-1);
      const recordWindVectors = (): Array<{ dx: number }> => {
        const vecs: Array<{ dx: number }> = [];
        let lastX = 0;
        const moveSpy = vi.spyOn(priv.windGraphics, 'moveTo').mockImplementation((x: number, _y: number) => {
          lastX = x;
          return priv.windGraphics;
        });
        const lineSpy = vi.spyOn(priv.windGraphics, 'lineTo').mockImplementation((x: number, _y: number) => {
          vecs.push({ dx: x - lastX });
          return priv.windGraphics;
        });
        try {
          priv.drawTerrain(wS5, 1, priv.atlas);
        } finally {
          moveSpy.mockRestore();
          lineSpy.mockRestore();
        }
        return vecs;
      };

      const directLeftVecs = recordWindVectors();
      expect(directLeftVecs).toHaveLength(5); // telegraph streak count
      for (const v of directLeftVecs) expect(v.dx).toBeLessThan(0); // strictly LEFTWARD!

      // Fallback case: windForceFx === 0 during telegraph, signed direction preserved from boss_wind_cue
      wS5.boss.windForceFx = 0;
      const windEv = pushEvent(wS5.events, 'boss_wind_cue', wS5.tick, 0)!;
      windEv.kind = 'wind_left';
      windEv.value = -90;
      priv.vfx.ingestEvents(wS5.events, wS5);
      priv.vfx.observeWorld(wS5);
      expect(resolveBossWindDirection(wS5.boss, priv.vfx.living.boss.lastWindCueSign)).toBe(-1);
      const fallbackLeftVecs = recordWindVectors();
      expect(fallbackLeftVecs).toHaveLength(5);
      for (const v of fallbackLeftVecs) expect(v.dx).toBeLessThan(0);

      // 3. S4 Tether Glow Gate: strictly dark during safe cooldown, dimmer during telegraph, bright when active!
      await renderer.prepareSector('sec_4_scorched_dune', 0);
      const wS4 = makeWorld('sec_4_scorched_dune');
      wS4.tick = 20;
      wS4.boss.active = true;
      wS4.boss.bossId = 'boss_s4_twin_leviathan';
      wS4.boss.x = 135 * FX_SCALE;
      wS4.boss.y = 90 * FX_SCALE;
      const cLIdx = allocBossEnemy(wS4);
      const cL = wS4.pools.enemies[cLIdx]!;
      cL.bossPartId = 'boss_s4_twin_leviathan_core_l';
      cL.x = 101 * FX_SCALE;
      cL.y = 90 * FX_SCALE;
      cL.hpSub = 200_000;
      cL.maxHpSub = 200_000;
      const cRIdx = allocBossEnemy(wS4);
      const cR = wS4.pools.enemies[cRIdx]!;
      cR.bossPartId = 'boss_s4_twin_leviathan_core_r';
      cR.x = 169 * FX_SCALE;
      cR.y = 90 * FX_SCALE;
      cR.hpSub = 200_000;
      cR.maxHpSub = 200_000;
      wS4.boss.coreUids = [cL.uid, cR.uid];

      const captureFlakStrokes = (): Array<{ width: number; alpha: number }> => {
        const strokes: Array<{ width: number; alpha: number }> = [];
        const strokeSpy = vi.spyOn(priv.flakGraphics, 'stroke').mockImplementation((style: unknown) => {
          const st = style as { width?: number; alpha?: number };
          strokes.push({ width: st.width ?? 0, alpha: st.alpha ?? 0 });
          return priv.flakGraphics;
        });
        try {
          priv.drawThermalFlak(wS4, 1);
        } finally {
          strokeSpy.mockRestore();
        }
        return strokes;
      };

      // Cooldown (no active dual-source tether bullet): ZERO tether strokes!
      expect(captureFlakStrokes()).toHaveLength(0);

      // Active telegraph tether bullet -> dimmer, narrower warning glow
      const tIdx = allocEnemyBullet(wS4);
      const tBullet = wS4.pools.enemyBullets[tIdx]!;
      tBullet.active = true;
      tBullet.isBeam = true;
      tBullet.sourceEnemyUid = cL.uid;
      tBullet.secondarySourceEnemyUid = cR.uid;
      tBullet.telegraphTicks = 24;
      const teleStrokes = captureFlakStrokes();
      expect(teleStrokes).toHaveLength(2);

      // Active lethal tether bullet -> brighter, wider active glow
      tBullet.telegraphTicks = 0;
      const activeStrokes = captureFlakStrokes();
      expect(activeStrokes).toHaveLength(2);
      expect(activeStrokes[0]!.alpha).toBeGreaterThan(teleStrokes[0]!.alpha);
      expect(activeStrokes[0]!.width).toBeGreaterThan(teleStrokes[0]!.width);

      // 4. splitHulkAlpha applied to BOTH split-hulk wreck halves & their shadows (age 140 -> 0.5, age 155 -> 0)
      await renderer.prepareSector('sec_1_emerald_foothills', 0);
      const wWreck = makeWorld('sec_1_emerald_foothills');
      wWreck.tick = 1;
      wWreck.boss.active = true;
      wWreck.boss.bossId = 'boss_s1_colossus';
      wWreck.boss.x = 135 * FX_SCALE;
      wWreck.boss.y = 90 * FX_SCALE;
      priv.vfx.observeWorld(wWreck);
      wWreck.boss.active = false;
      wWreck.boss.defeated = true;

      // Age 125 -> splitHulkAlpha === 1.0 (capture full shadow alpha baseline)
      wWreck.tick = 2;
      wWreck.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 125;
      priv.vfx.observeWorld(wWreck);
      expect(priv.vfx.living.bossWreck.splitHulkAlpha).toBe(1);
      priv.contactShadowPool.begin();
      priv.drawBoss(wWreck, 1, priv.atlas);
      priv.contactShadowPool.end();
      const fullShadowAlpha = priv.contactShadowPool.sprites[0]!.alpha;
      expect(fullShadowAlpha).toBeGreaterThan(0.2);

      // Age 140 -> splitHulkAlpha === 0.5 (whole-hulk & shadow smoothly halved!)
      wWreck.tick = 3;
      wWreck.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 140;
      priv.vfx.observeWorld(wWreck);
      expect(priv.vfx.living.bossWreck.splitHulkAlpha).toBeCloseTo(0.5, 5);
      priv.contactShadowPool.begin();
      priv.drawBoss(wWreck, 1, priv.atlas);
      priv.contactShadowPool.end();
      expect(priv.bossPool.used).toBe(1);
      expect(priv.bossPool.sprites[0]!.alpha).toBeCloseTo(0.5, 5);
      expect(priv.contactShadowPool.used).toBe(1);
      expect(priv.contactShadowPool.sprites[0]!.alpha).toBeCloseTo(fullShadowAlpha * 0.5, 5);

      // Age 155 -> splitHulkAlpha === 0 (0 visible wreck sprites or shadows!)
      wWreck.tick = 4;
      wWreck.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 155;
      priv.vfx.observeWorld(wWreck);
      expect(priv.vfx.living.bossWreck.splitHulkAlpha).toBe(0);
      priv.contactShadowPool.begin();
      priv.drawBoss(wWreck, 1, priv.atlas);
      priv.contactShadowPool.end();
      expect(priv.bossPool.used).toBe(0);
      expect(priv.contactShadowPool.used).toBe(0);

      // 5. S6 jetOverdrive faster thruster animation cadence in drawBoss (Ph1 shift=1 vs Ph2 shift=0)
      await renderer.prepareSector('sec_6_sky_citadel', 0);
      const wS6 = makeWorld('sec_6_sky_citadel');
      wS6.boss.active = true;
      wS6.boss.bossId = 'boss_s6_otakebi';
      wS6.boss.x = 135 * FX_SCALE;
      wS6.boss.y = 84 * FX_SCALE;

      wS6.boss.phaseIndex = 0; // Cruise -> emits v8b_s6_flame_cruise_*
      wS6.tick = 0;
      priv.airShadowPool.begin();
      priv.drawBoss(wS6, 1, priv.atlas);
      priv.airShadowPool.end();
      const ph1Sprites0 = priv.airBossPool.sprites.slice(0, priv.airBossPool.used);
      expect(ph1Sprites0.some((s) => s.texture === priv.atlas.get('v8b_s6_flame_cruise_0'))).toBe(true);
      expect(ph1Sprites0.some((s) => s.texture === priv.atlas.get('v8b_s6_flame_jet_0'))).toBe(false);

      wS6.boss.phaseIndex = 1; // Jet-Mode -> switches to v8b_s6_flame_jet_* and advances EVERY tick!
      wS6.tick = 0;
      priv.airShadowPool.begin();
      priv.drawBoss(wS6, 1, priv.atlas);
      priv.airShadowPool.end();
      const ph2Sprites0 = priv.airBossPool.sprites.slice(0, priv.airBossPool.used);
      expect(ph2Sprites0.some((s) => s.texture === priv.atlas.get('v8b_s6_flame_jet_0'))).toBe(true);
      wS6.tick = 1;
      priv.airShadowPool.begin();
      priv.drawBoss(wS6, 1, priv.atlas);
      priv.airShadowPool.end();
      const ph2Sprites1 = priv.airBossPool.sprites.slice(0, priv.airBossPool.used);
      expect(ph2Sprites1.some((s) => s.texture === priv.atlas.get('v8b_s6_flame_jet_1'))).toBe(true);
      expect(ph2Sprites1.some((s) => s.texture === priv.atlas.get('v8b_s6_flame_jet_0'))).toBe(false);

      // 6. S4 survivor enragePalette & S6 Phase 2/3 jetOverdrive core light overrides in packDynamicLights
      const lightBuf = new SharedLightBuffer();
      wS4.boss.enrageVariant = 1; // Right survivor enraged
      const s4Count = packDynamicLights(lightBuf, {
        world: wS4,
        explosions: [],
        scrollPx: 0,
        vfxTick: 6,
        bossShutterOpenT: 1,
        bossCores: [
          { corePartId: 'boss_s4_twin_leviathan_core_l', armorGroup: 0, armorBroken: true, shutterOpenT: 1, shutterAnimRemainingTicks: 0, uid: cL.uid, alive: false },
          { corePartId: 'boss_s4_twin_leviathan_core_r', armorGroup: 1, armorBroken: true, shutterOpenT: 1, shutterAnimRemainingTicks: 0, uid: cR.uid, alive: true },
        ],
        alpha: 1,
        shakeXPx: 0,
        shakeYPx: 0,
        maxLights: MAX_DYNAMIC_LIGHTS,
        reducedFlash: false,
      });
      expect(s4Count).toBe(1);
      expect([lightBuf.colorInt[0], lightBuf.colorInt[1], lightBuf.colorInt[2]]).toEqual(
        BOSS_S4_VISUAL_SPEC.enragePalette!.rightSurvivorRgb.map((v) => expect.closeTo(v, 4)),
      );
      expect(lightBuf.colorInt[3]).toBeGreaterThan(BOSS_S4_VISUAL_SPEC.cores[1]!.coreLightIntensity * 1.1);

      wS6.boss.phaseIndex = 1; // S6 Phase 2 mid-shift
      wS6.boss.totalHardpoints = 4;
      wS6.boss.destroyedHardpoints = 4;
      const s6Ph2Count = packDynamicLights(lightBuf, {
        world: wS6,
        explosions: [],
        scrollPx: 0,
        vfxTick: 6,
        bossShutterOpenT: 1,
        alpha: 1,
        shakeXPx: 0,
        shakeYPx: 0,
        maxLights: MAX_DYNAMIC_LIGHTS,
        reducedFlash: false,
      });
      expect(s6Ph2Count).toBe(1);
      const ph2Intensity = lightBuf.colorInt[3]!;
      expect(ph2Intensity).toBeGreaterThan(BOSS_S6_VISUAL_SPEC.cores[0]!.coreLightIntensity);

      wS6.boss.phaseIndex = 2; // S6 Phase 3 full jetOverdrive
      const s6Ph3Count = packDynamicLights(lightBuf, {
        world: wS6,
        explosions: [],
        scrollPx: 0,
        vfxTick: 6,
        bossShutterOpenT: 1,
        alpha: 1,
        shakeXPx: 0,
        shakeYPx: 0,
        maxLights: MAX_DYNAMIC_LIGHTS,
        reducedFlash: false,
      });
      expect(s6Ph3Count).toBe(1);
      expect([lightBuf.colorInt[0], lightBuf.colorInt[1], lightBuf.colorInt[2]]).toEqual(
        BOSS_S6_VISUAL_SPEC.jetOverdrive!.overdriveLightRgb.map((v) => expect.closeTo(v, 4)),
      );
      expect(lightBuf.colorInt[3]).toBeGreaterThan(ph2Intensity);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      restorePacks();
    }
  });
});

describe('v0.7 — Dynamic L7 hitboxGraphics (true-scale core, calibration pulse, shield rings, dashed graze ring)', () => {
  const RS = 2; // RENDER_SCALE (2× native)

  const makeL7World = (p1: WeaponId, p2: WeaponId | null): WorldState => {
    const world = createWorldState({
      ...createV07WorldInit({
        contentHash: 1,
        seed: 0x1707,
        mode: p2 ? 'coop' : 'solo',
        sectorId: 'sec_1_emerald_foothills',
        weapons: [p1, p2],
        startWeaponLevel: 1,
        initialAutofire: [true, true],
      }),
      sectorIndex: 0,
    });
    world.timeline.takeoffTicksRemaining = 0;
    world.players.forEach((p, i) => {
      if (!p.active) return;
      p.status = 'Alive';
      p.x = p.prevX = (90 + i * 90) * FX_SCALE;
      p.y = p.prevY = 300 * FX_SCALE;
      p.prevInputMask = 0;
      p.iFrames = 0;
    });
    return world;
  };

  interface L7Priv {
    hitboxGraphics: Graphics;
    drawHitboxes(world: Readonly<WorldState>, alpha: number): void;
    settings: { alwaysShowHitbox: boolean };
  }

  const drawL7 = (renderer: PixiRenderer, world: WorldState) => {
    const priv = renderer as unknown as L7Priv;
    const g = priv.hitboxGraphics;
    const circle = vi.spyOn(g, 'circle');
    const arc = vi.spyOn(g, 'arc');
    const fill = vi.spyOn(g, 'fill');
    try {
      priv.drawHitboxes(world, 1);
      return {
        circles: circle.mock.calls.map(([x, y, r]) => ({ x, y, r })),
        arcs: arc.mock.calls.map(([x, y, r]) => ({ x, y, r })),
        fills: fill.mock.calls.length,
      };
    } finally {
      circle.mockRestore();
      arc.mockRestore();
      fill.mockRestore();
    }
  };

  it('is a dynamic Graphics on L7_PlayerHitboxes (no baked hitbox_p1/p2/graze_ring sprites)', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const priv = renderer as unknown as L7Priv & { layers: Record<string, { children: readonly unknown[] }> };
      expect(priv.hitboxGraphics.label).toBe('L7_halo');
      expect(priv.layers.L7_PlayerHitboxes!.children).toContain(priv.hitboxGraphics);
      for (const child of priv.layers.L7_PlayerHitboxes!.children) {
        const label = (child as { label?: string }).label ?? '';
        expect(label).not.toMatch(/hitbox_p[12]|graze_ring/);
      }
    } finally {
      renderer.dispose();
    }
  });

  it.each(WEAPON_PLANE_ORDER)('%s: true-scale core disc = pilotHitboxRadiusFx / 256 in 1.50..2.25 logical px (×2 render), drawn only when focus / pulse / alwaysShowHitbox', (weaponId) => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeL7World(weaponId, null);
      const p = world.players[0]!;
      p.shieldCharges = 0;
      const rLogical = pilotHitboxRadiusFx(p) / FX_SCALE;
      expect(rLogical).toBeGreaterThanOrEqual(1.5);
      expect(rLogical).toBeLessThanOrEqual(2.25);
      const rx = Math.round((p.x / FX_SCALE) * RS);
      const ry = Math.round((p.y / FX_SCALE) * RS);

      // Unfocused, no pulse, alwaysShowHitbox off → no core disc at all
      const idle = drawL7(renderer, world);
      expect(idle.circles).toEqual([]);
      expect(idle.fills).toBe(0);

      // alwaysShowHitbox → rim ring + filled true-scale core
      (renderer as unknown as L7Priv).settings.alwaysShowHitbox = true;
      const shown = drawL7(renderer, world);
      expect(shown.circles).toEqual([
        { x: rx, y: ry, r: rLogical * RS + RS * 0.5 },
        { x: rx, y: ry, r: rLogical * RS },
      ]);
      expect(shown.fills).toBe(1);
    } finally {
      renderer.dispose();
    }
  });

  it('turns the Cinder Kamikaze toward its velocity and switches S8 stance frames', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeL7World('wpn_beam', null);
      const en = world.pools.enemies[0]!;
      Object.assign(en, { active: true, enemyId: 'enemy_cinder_kamikaze', vx: FX_SCALE, vy: 0 });
      const atlas = { has: () => true, entry: () => ({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5 }) } as unknown as SpriteAtlas;
      const pool = renderer['airUnitPool'];
      renderer['drawEnemy'](world, en, 1, 0, atlas, false, pool, renderer['airFlashPool']);
      expect(pool['sprites'][0]!.rotation).toBeCloseTo(-Math.PI / 2);
      Object.assign(en, { enemyId: 'enemy_arc_link_pylon', linkPartnerEnemyUid: 8 });
      expect(enemyStateSprite(atlas, en, 0)).toBe('v8u_s8_arc_link_pylon_charged');
      Object.assign(en, { enemyId: 'enemy_abyssal_sub', submergedState: 2 });
      expect(enemyStateSprite(atlas, en, 0)).toBe('v8u_s8_abyssal_sub_surface');
      Object.assign(en, { enemyId: 'enemy_aegis_rig_projector', uid: 12 });
      expect(enemyStateSprite(atlas, en, 0, world.pools.enemies)).toBe('v8u_s8_aegis_rig_projector');
      Object.assign(world.pools.enemies[1]!, { active: true, shieldedByUid: 12 });
      expect(enemyStateSprite(atlas, en, 0, world.pools.enemies)).toBe('v8u_s8_aegis_rig_projector_active');
    } finally {
      renderer.dispose();
    }
  });

  it('interpolates Kiln-Heart projectiles at half speed with a matching cool underlay', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeL7World('wpn_beam', null);
      world.players[0].upgradeMask |= 1 << 11;
      const bullet = world.pools.enemyBullets[allocEnemyBullet(world)]!;
      Object.assign(bullet, { x: 80 * FX_SCALE, y: 60 * FX_SCALE, vy: 4 * FX_SCALE, radiusFx: 2 * FX_SCALE });
      Object.assign(world.pools.hazards[0]!, { active: true, kind: 'napalm', pilot: 0, shape: 'circle',
        x: bullet.x, y: bullet.y, radiusFx: 16 * FX_SCALE });
      const circle = vi.spyOn(renderer['fxGraphics'], 'circle');
      const atlas = { has: () => true, entry: () => ({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5 }) } as unknown as SpriteAtlas;
      renderer['drawEnemyBullets'](world, 0.5, atlas);
      expect(circle).toHaveBeenCalledWith(160, 118, 8);
      expect(renderer['bulletPool'].parent.children.at(-1)!.y).toBe(118);
    } finally {
      renderer.dispose();
    }
  });

  it('Bulwark (wpn_flame, 2 shield charges) draws a DOUBLE shield ring at max(13, halfSpan + 3) and +2; 1 charge draws one; 0 draws none', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeL7World('wpn_flame', 'wpn_seeker');
      const bulwark = world.players[0]!;
      const wasp = world.players[1]!;
      expect(bulwark.combatStats.maxShieldCharges).toBe(2);
      bulwark.shieldCharges = 2;
      wasp.shieldCharges = 1;
      const ring = (w: WeaponId) => Math.max(13, PLANE_HULLS[w].halfSpanPx + 3);
      expect(ring('wpn_flame')).toBe(17);
      expect(ring('wpn_seeker')).toBe(13);
      const at = (p: typeof bulwark) => ({ x: Math.round((p.x / FX_SCALE) * RS), y: Math.round((p.y / FX_SCALE) * RS) });

      const both = drawL7(renderer, world);
      expect(both.circles).toEqual([
        { ...at(bulwark), r: ring('wpn_flame') * RS },
        { ...at(bulwark), r: (ring('wpn_flame') + 2) * RS },
        { ...at(wasp), r: ring('wpn_seeker') * RS },
      ]);

      bulwark.shieldCharges = 1;
      wasp.shieldCharges = 0;
      expect(drawL7(renderer, world).circles).toEqual([{ ...at(bulwark), r: ring('wpn_flame') * RS }]);
    } finally {
      renderer.dispose();
    }
  });

  it('FOCUS held draws the dashed graze ring (16 arcs at effectiveGrazeRadiusFx / 256) + the core disc; hidden during takeoff and for non-drawn pilots', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeL7World('wpn_flame', 'wpn_beam');
      for (const p of world.players) {
        p.shieldCharges = 0;
        p.prevInputMask = INPUT_BIT.FOCUS;
      }
      const focused = drawL7(renderer, world);
      expect(focused.arcs).toHaveLength(2 * 16);
      for (const p of world.players) {
        const grazeR = (effectiveGrazeRadiusFx(p) / FX_SCALE) * RS;
        const rx = Math.round((p.x / FX_SCALE) * RS);
        const ry = Math.round((p.y / FX_SCALE) * RS);
        const mine = focused.arcs.filter((a) => a.x === rx && a.y === ry);
        expect(mine, `pilot ${p.pilot} graze dashes`).toHaveLength(16);
        for (const a of mine) expect(a.r).toBe(grazeR);
        const rPx = (pilotHitboxRadiusFx(p) / FX_SCALE) * RS;
        expect(focused.circles).toContainEqual({ x: rx, y: ry, r: rPx });
      }
      expect(focused.fills).toBe(2);
      world.players[0].combatStats.systemFlags |= SYS_FLAG.KNIFE_EDGE;
      expect(drawL7(renderer, world).arcs.slice(0, 16).every(a => a.r === 8 * RS)).toBe(true);
      world.players[0].combatStats.systemFlags &= ~SYS_FLAG.KNIFE_EDGE;

      // Runway takeoff rollout hides every L7 ring
      world.timeline.takeoffTicksRemaining = 30;
      const takeoff = drawL7(renderer, world);
      expect(takeoff.arcs).toEqual([]);
      expect(takeoff.circles).toEqual([]);
      world.timeline.takeoffTicksRemaining = 0;

      // Downed / sitting-out pilots draw nothing
      world.players[1]!.status = 'DownedBeacon';
      const downed = drawL7(renderer, world);
      expect(downed.arcs).toHaveLength(16);
      expect(downed.fills).toBe(1);
    } finally {
      renderer.dispose();
    }
  });

  it('45-tick calibration pulse fires strictly on the status -> Alive edge (launch, DownedBeacon respawn, sector_start) and NEVER on bomb iFrames or a PendingDeathbomb save', () => {
    const world = makeL7World('wpn_flame', 'wpn_flamer');
    const vfx = new VfxSystem(world.runSeed);
    const tick = () => {
      world.tick++;
      vfx.observeWorld(world);
      vfx.step();
    };
    expect(HITBOX_CALIBRATION_PULSE_TICKS).toBe(45);

    // Launch: first observation of an Alive pilot fires a full pulse for both pilots
    world.tick = 10;
    vfx.observeWorld(world);
    expect(vfx.hitboxCalibrationPulse(0)).toBe(1);
    expect(vfx.hitboxCalibrationPulse(1)).toBe(1);
    vfx.step();
    for (let i = 1; i < HITBOX_CALIBRATION_PULSE_TICKS; i++) {
      expect(vfx.hitboxCalibrationPulse(0)).toBeCloseTo((HITBOX_CALIBRATION_PULSE_TICKS - i) / HITBOX_CALIBRATION_PULSE_TICKS, 6);
      tick();
    }
    expect(vfx.hitboxCalibrationPulse(0)).toBe(0);
    expect(vfx.hitboxCalibrationPulse(1)).toBe(0);

    // Bomb: detonation event + long iFrames while staying Alive → never pulses
    const p0 = world.players[0]!;
    const bomb = pushEvent(world.events, 'bomb_detonated', world.tick + 1, 0)!;
    bomb.xFx = p0.x;
    bomb.yFx = p0.y;
    p0.iFrames = 120;
    for (let i = 0; i < 60; i++) {
      tick();
      vfx.ingestEvents(world.events, world);
      expect(vfx.hitboxCalibrationPulse(0), `bomb iFrames tick ${i}`).toBe(0);
    }
    clearEvents(world.events);
    p0.iFrames = 0;

    // Deathbomb save: PendingDeathbomb -> Alive is a bomb, not a respawn → no pulse
    p0.status = 'PendingDeathbomb';
    tick();
    p0.status = 'Alive';
    p0.iFrames = 90;
    tick();
    expect(vfx.hitboxCalibrationPulse(0)).toBe(0);
    p0.iFrames = 0;

    // Respawn: DownedBeacon -> Alive fires the pulse (pilot 0 only)
    p0.status = 'DownedBeacon';
    tick();
    expect(vfx.hitboxCalibrationPulse(0)).toBe(0);
    p0.status = 'Alive';
    world.tick++;
    vfx.observeWorld(world);
    expect(vfx.hitboxCalibrationPulse(0)).toBe(1);
    expect(vfx.hitboxCalibrationPulse(1)).toBe(0);
    for (let i = 0; i < HITBOX_CALIBRATION_PULSE_TICKS; i++) tick();
    expect(vfx.hitboxCalibrationPulse(0)).toBe(0);

    // sector_start pulses BOTH pilots
    pushEvent(world.events, 'sector_start', world.tick + 1, 0);
    vfx.ingestEvents(world.events, world);
    expect(vfx.hitboxCalibrationPulse(0)).toBe(1);
    expect(vfx.hitboxCalibrationPulse(1)).toBe(1);
    clearEvents(world.events);
  });

  it('renderer draws the expanding pulse rim ring (+2..12 px) collapsing onto the core while the pulse is active', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeL7World('wpn_spread', null);
      const p = world.players[0]!;
      p.shieldCharges = 0;
      const rPx = (pilotHitboxRadiusFx(p) / FX_SCALE) * RS;
      const rx = Math.round((p.x / FX_SCALE) * RS);
      const ry = Math.round((p.y / FX_SCALE) * RS);
      renderer.vfx.triggerHitboxCalibration(0);
      const full = drawL7(renderer, world);
      expect(full.circles).toEqual([
        { x: rx, y: ry, r: rPx + 12 * RS },
        { x: rx, y: ry, r: rPx + RS * 0.5 },
        { x: rx, y: ry, r: rPx },
      ]);
      for (let i = 0; i < HITBOX_CALIBRATION_PULSE_TICKS; i++) renderer.vfx.step();
      expect(drawL7(renderer, world).circles).toEqual([]);
    } finally {
      renderer.dispose();
    }
  });
});

describe('P1-3 restored: drawEnemies pass ordering on the v0.8 path', () => {
  it('draws a linked turret (parentEnemyUid >= 0) AFTER its parent hull even from a lower pool index', async () => {
    const mkEntry = (id: string, w: number, h: number): AtlasBakedInput => ({
      id,
      width: w,
      height: h,
      rgba: new Uint8ClampedArray(w * h * 4).fill(255),
      anchorX: 0.5,
      anchorY: 0.5,
      layer: 'L2_GroundUnits',
      pixelScale: 1,
    });
    const mkPack = (dir: string, ids: readonly (readonly [string, number, number])[]): V8LoadedPack => {
      const manifest: SpriteManifestV1 = {
        version: 1,
        generator: 'test',
        image: 'sheet.png',
        sprites: ids.map(([id, w, h]) => ({
          id,
          x: 0,
          y: 0,
          w,
          h,
          anchorX: w / 2,
          anchorY: h / 2,
          layer: 'L2_GroundUnits',
          pixelScale: 1,
          silhouette: false,
          tags: [],
        })),
      };
      return {
        dir,
        manifest,
        sprites: new Map(ids.map(([id, w, h]) => [id, mkEntry(id, w, h)])),
      };
    };
    setV8PackRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async (dir) =>
      dir === 's2-ground'
        ? mkPack(dir, [
            ['enemy_heavy_landship', 48, 64],
            ['enemy_heavy_turret', 16, 16],
          ])
        : mkPack(dir, [[`v8_stub_${dir}`, 4, 4]]),
    );
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      await renderer.prepareSector('classic_s1', 0);
      const world = createWorldState({
        ...createV07WorldInit({
          contentHash: 1,
          seed: 1,
          mode: 'solo',
          sectorId: 'sec_1_emerald_foothills',
          weapons: ['wpn_spread', null],
          startWeaponLevel: 1,
          initialAutofire: [true, true],
        }),
        sectorIndex: 0,
      });
      const turret = world.pools.enemies[0]!;
      const parent = world.pools.enemies[1]!;
      Object.assign(parent, {
        active: true,
        uid: 42,
        enemyId: 'enemy_heavy_landship',
        layer: 'ground',
        bossPartId: null,
        parentEnemyUid: -1,
        x: 135 * FX_SCALE,
        y: 140 * FX_SCALE,
        hpSub: 5000,
        maxHpSub: 5000,
      });
      Object.assign(turret, {
        active: true,
        uid: 43,
        enemyId: 'enemy_heavy_turret',
        layer: 'ground',
        bossPartId: null,
        parentEnemyUid: 42,
        x: 135 * FX_SCALE,
        y: 130 * FX_SCALE,
        hpSub: 1200,
        maxHpSub: 1200,
      });
      const priv = renderer as unknown as {
        atlas: ReturnType<PixiRenderer['getHybridAtlas']>;
        contactShadowPool: { begin(): void; end(): void };
        groundFlashPool: { begin(): void; end(): void };
        airShadowPool: { begin(): void; end(): void };
        groundUnitPool: { used: number; sprites: Sprite[] };
        drawEnemies(w: typeof world, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>): void;
      };
      const atlas = priv.atlas!;
      priv.contactShadowPool.begin();
      priv.groundFlashPool.begin();
      priv.airShadowPool.begin();
      priv.drawEnemies(world, 1, atlas);
      priv.contactShadowPool.end();
      priv.groundFlashPool.end();
      priv.airShadowPool.end();
      expect(priv.groundUnitPool.used).toBe(2);
      expect(priv.groundUnitPool.sprites[0]!.texture).toBe(atlas.get('enemy_heavy_landship' as never));
      expect(priv.groundUnitPool.sprites[1]!.texture).toBe(atlas.get('enemy_heavy_turret' as never));
    } finally {
      renderer.dispose();
      setV8PackLoaderForTest(null);
      setV8PackRetryDelayMsForTest(null);
      resetV8PackCacheForTest();
    }
  });
});
describe('presentation and context lifecycle', () => {
  it('refreshes the matrix cached by Pixi across portrait resizes and integer snap', () => {
    const host = document.createElement('div');
    const canvas = document.createElement('canvas');
    const renderer = new PixiRenderer({ host, latencyMarker: false });
    const scales: number[] = [];
    const app = { renderer: {
      render(opts: { container: Container; transform?: Container['localTransform'] }) {
        if (opts.container !== renderer['root']) return;
        if (!opts.transform) {
          opts.container.updateLocalTransform();
          opts.transform = opts.container.localTransform;
        }
        scales.push(opts.transform.d);
      },
    } } as unknown as Application;
    try {
      renderer['sceneRT'] = RenderTexture.create({ width: RENDER_W, height: RENDER_H });
      renderer['sharpBilinearFilter'] = { setSizes: vi.fn(), setSourceTexture: vi.fn(), destroy: vi.fn() } as unknown as NonNullable<PixiRenderer['sharpBilinearFilter']>;
      for (const [w, h] of [[675, 900], [540, 1080], [540, 1260], [675, 900]] as const) {
        host.dataset.slim = String(w === 540);
        renderer['applyCanvasPresentation'](canvas, w, h, 1);
        renderer['presentScene'](app);
      }
      expect(scales).toEqual([1, 1.5, 1.75, 1]);
      renderer['crtActive'] = true;
      renderer['applyCanvasPresentation'](canvas, RENDER_W, RENDER_H, 1);
      expect(renderer['crtActive']).toBe(false);
    } finally {
      renderer.dispose();
    }
  });

  it('completes a sector swap without GPU uploads or warm-up until context restoration', async () => {
    const canvas = document.createElement('canvas');
    const restorePacks = installStubV8BossPacks([
      ['sec_1_emerald_foothills', BOSS_S1_VISUAL_SPEC], ['sec_2_azure_armada', BOSS_S2_VISUAL_SPEC],
    ]);
    const renderer = new PixiRenderer({ latencyMarker: false });
    const initSource = vi.fn();
    const onWarmupDraw = vi.fn();
    try {
      renderer.mountRuntimeResources({ initSource, onWarmupDraw });
      renderer['attachContextListeners'](canvas);
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      await renderer.prepareSector('sec_2_azure_armada', 120);
      expect(renderer.getHybridAtlas()!.activeSectorId).toBe('sec_2_azure_armada');
      expect(initSource).not.toHaveBeenCalled();
      expect(onWarmupDraw).not.toHaveBeenCalled();
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      await renderer.prepareSector('sec_1_emerald_foothills', 0);
      expect(initSource).toHaveBeenCalled();
      expect(onWarmupDraw).toHaveBeenCalledOnce();
    } finally {
      renderer.dispose();
      restorePacks();
    }
  });

  it('prevents context loss, suspends drawing, refreshes on restoration and detaches on disposal', () => {
    const canvas = document.createElement('canvas');
    const paint = vi.fn();
    const listener = vi.fn();
    const renderer = new PixiRenderer({ requestPaint: paint });
    renderer['attachContextListeners'](canvas);
    renderer.setContextLossListener(listener);
    const lost = () => canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    try {
      expect(lost()).toBe(false);
      expect(renderer.isContextLost()).toBe(true);
      const draw = vi.fn();
      // Neither the frame nor the capture path may access the lost renderer.
      renderer['app'] = { render: draw } as unknown as Application;
      renderer['atlas'] = {} as SpriteAtlas;
      try {
        renderer.render({ get world(): never { throw new Error('read frame while lost'); }, alpha: 1 });
      } finally {
        renderer['app'] = null;
        renderer['atlas'] = null;
      }
      renderer['presentScene']({ render: draw } as unknown as Application);
      expect(draw).not.toHaveBeenCalled();
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      expect(renderer.isContextLost()).toBe(false);
      expect(paint).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls).toEqual([[true], [false]]);
    } finally {
      renderer.dispose();
    }
    expect(lost()).toBe(true);
    expect(renderer.isContextLost()).toBe(false);
  });
});

it('uses all sixteen bearings for full-circle boss turrets', () => {
  const bearings = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8);
  expect(new Set(bearings.map(a => turretBarrelRotation(Math.cos(a), Math.sin(a), true))).size).toBe(16);
});

it('keeps hard-right Prism Lancer pips on the actual P1 and P2 wing pixels', () => {
  const pack = resolve('assets/sprites/v7-planes-jets');
  const manifest = JSON.parse(readFileSync(resolve(pack, 'manifest.json'), 'utf8')) as SpriteManifestV1;
  const { data, width } = decodePng(readFileSync(resolve(pack, manifest.image)));
  for (const pilot of [1, 2]) {
    const frame = manifest.sprites.find(s => s.id === `v8s_jet_lancer_p${pilot}_bp2`)!;
    for (const level of [2, 3, 4, 5, 6]) {
      for (const pip of wingtipPips(level, 2, 'wpn_beam')) {
        const i = (frame.y + frame.anchorY + pip.dy) * width + frame.x + frame.anchorX + pip.dx;
        for (let x = 0; x < pip.w; x++) expect(data[(i + x) * 4 + 3]).toBe(255);
      }
    }
  }
});

it('installs the Pixi no-eval polyfills so the strict Tauri CSP cannot block startup', () => {
  expect(readFileSync(resolve('src/render/renderer.ts'), 'utf8')).toMatch(/^import 'pixi\.js\/unsafe-eval';$/m);

  // Emulate `script-src` without 'unsafe-eval': any code generation throws.
  const blocked = vi.fn(function () { throw new EvalError('blocked by CSP'); });
  vi.stubGlobal('Function', blocked);
  try {
    const abstractRenderer = AbstractRenderer.prototype as unknown as { _unsafeEvalCheck(): void };
    expect(() => abstractRenderer._unsafeEvalCheck()).not.toThrow();

    const uniformGroups = GlUniformGroupSystem.prototype as unknown as {
      _generateUniformsSync(
        group: UniformGroup,
        data: Record<string, { location: number; value: number }>,
      ): (data: Record<string, { location: number; value: number }>, values: Record<string, unknown>, renderer: unknown) => void;
    };
    const uniform1f = vi.fn();
    const group = new UniformGroup({ uGain: { value: 0.5, type: 'f32' } });
    const data = { uGain: { location: 7, value: 0 } };
    uniformGroups._generateUniformsSync(group, data)(data, group.uniforms, { gl: { uniform1f } });
    expect(uniform1f).toHaveBeenCalledWith(7, 0.5);
    expect(blocked).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('P2-A renderer polish, emissives, state sprites, pods, Victory Dance & boss hooks', () => {
  it('O10-1: attenuates overlayFlash alpha by sprite area (~0.15 on boss hulls, full ~0.36 on small units)', () => {
    expect(hitFlashAreaScale(16 * 16)).toBe(1);
    expect(hitFlashAreaScale(40 * 40)).toBe(1);
    expect(hitFlashAreaScale(120 * 90) * 0.36).toBeCloseTo(0.15, 3);
    expect(hitFlashAreaScale(64 * 64)).toBeGreaterThan(hitFlashAreaScale(120 * 90));
    expect(hitFlashAreaScale(64 * 64)).toBeLessThan(1);
  });

  it('O07-2 & legacy audit: whitelists v8_fx_spread_burst_* emissives and v8u_/v8p_ native prefixes', () => {
    for (let f = 0; f < 4; f++) {
      expect(isRuntimeEmissiveSpriteId(`v8_fx_spread_burst_${f}`)).toBe(true);
    }
    const atlas = createHybridSpriteAtlas(bakeCoreSprites());
    try {
      for (let f = 0; f < 4; f++) {
        expect(atlas.entry(`v8_fx_spread_burst_${f}`).emissiveTexture, `v8_fx_spread_burst_${f}`).not.toBeNull();
      }
    } finally {
      atlas.destroy();
    }
    expect(isV8NativeSpriteId('v8u_s7_slag_burrower_emerge')).toBe(true);
    expect(isV8NativeSpriteId('v8p_custom_prop')).toBe(true);
    expect(isV8NativeSpriteId('enemy_tank_light')).toBe(false);
  });

  it('N06-7: wires all 8 authored S7-S10 state/overlay sprites and surfaced S8 wakes', () => {
    const allIds = new Set([
      'v8u_s7_slag_burrower_emerge',
      'v8u_s7_slag_valve_open',
      'v8u_s8_abyssal_sub_submerged',
      'v8u_s8_hydro_carrier_submerged',
      'v8u_s9_bastille_drone_unlocked',
      'v8u_s9_rail_hound_hop',
      'v8u_s10_royal_guard_dash',
      'v8u_s10_triarchy_ace_binder_crest',
    ]);
    const stubAtlas: Pick<SpriteAtlas, 'has'> = { has: (id: string): id is string => allIds.has(id) };
    const world = createWorldState(createV07WorldInit({
      contentHash: 0, seed: 7, mode: 'solo', sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', null],
    }));
    const slot = world.pools.enemies[0]!;

    slot.enemyId = 'enemy_slag_burrower';
    slot.submergedState = 2;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s7_slag_burrower_emerge');

    slot.enemyId = 'enemy_slag_valve';
    slot.maxHpSub = 9_600;
    slot.hpSub = 4_800;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s7_slag_valve_open');

    slot.enemyId = 'enemy_abyssal_sub';
    slot.submergedState = 1;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s8_abyssal_sub_submerged');

    slot.enemyId = 'enemy_hydro_carrier';
    slot.submergedState = 1;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s8_hydro_carrier_submerged');

    slot.enemyId = 'enemy_bastille_drone';
    slot.stanceTicks = 0;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s9_bastille_drone_unlocked');

    slot.enemyId = 'enemy_rail_hound';
    slot.vx = 128;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s9_rail_hound_hop');

    slot.enemyId = 'enemy_sovereign_royal_guard';
    slot.vx = 0;
    slot.vy = 720;
    expect(enemyStateSprite(stubAtlas, slot, 0)).toBe('v8u_s10_royal_guard_dash');

    slot.enemyId = 'enemy_triarchy_ace';
    slot.splinePathKey = 'custom:11';
    expect(enemyOverlaySprite(stubAtlas, slot)).toBe('v8u_s10_triarchy_ace_binder_crest');

    expect(SEA_WAKE_ENEMIES.has('enemy_abyssal_sub')).toBe(true);
    expect(SEA_WAKE_ENEMIES.has('enemy_hydro_carrier')).toBe(true);
    expect(V8_UNIT_RIGS.enemy_abyssal_sub?.wakeY).toBeLessThan(0);
    expect(V8_UNIT_RIGS.enemy_hydro_carrier?.wakeY).toBeLessThan(0);
  });

  it('N05-3: smoothly interpolates Volt Wing-Pods (focused carries hull offset, unfocused lerps previous pose)', () => {
    const world = createWorldState(createV07WorldInit({
      contentHash: 0, seed: 9, mode: 'solo', sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_seeker', null],
    }));
    const p = world.players[0];
    p.weaponLevel = 1;
    p.x = p.prevX = 100 * FX_SCALE;
    p.y = p.prevY = 200 * FX_SCALE;
    p.podPosX[0] = 100 * FX_SCALE;
    p.podPosY[0] = 220 * FX_SCALE;

    const baked = bakeCoreSprites();
    const atlas = createHybridSpriteAtlas(baked);
    const renderer = new PixiRenderer({ baked, latencyMarker: false });
    try {
      const view = renderer as unknown as {
        playerPool: { sprites: Sprite[]; count: number };
        drawPlayers(state: typeof world, alpha: number, atlas: unknown): void;
      };
      // Tick 0: prime pod cache at (100, 220).
      renderer.onSimTick(world);
      view.drawPlayers(world, 1, atlas);
      // Tick 1 unfocused: pod moves to (110, 230); at alpha = 0.5 pod renders at (105, 225).
      world.tick = 1;
      p.focused = false;
      p.podPosX[0] = 110 * FX_SCALE;
      p.podPosY[0] = 230 * FX_SCALE;
      renderer.onSimTick(world);
      view.drawPlayers(world, 0.5, atlas);
      const unfoc = view.playerPool.sprites[view.playerPool.count - 1]!;
      expect(unfoc.x).toBe(105 * RENDER_SCALE);
      expect(unfoc.y).toBe(225 * RENDER_SCALE);

      // Tick 2 focused: hull moves from (100, 200) -> (120, 200), pod locks at (130, 230).
      // At alpha = 0.5 hull offset is -10 px, so focused pod renders at (120, 230).
      world.tick = 2;
      p.focused = true;
      p.prevX = 100 * FX_SCALE;
      p.x = 120 * FX_SCALE;
      p.podPosX[0] = 130 * FX_SCALE;
      p.podPosY[0] = 230 * FX_SCALE;
      renderer.onSimTick(world);
      view.drawPlayers(world, 0.5, atlas);
      const foc = view.playerPool.sprites[view.playerPool.count - 1]!;
      expect(foc.x).toBe(120 * RENDER_SCALE);
      expect(foc.y).toBe(230 * RENDER_SCALE);

      // Tick 3 & 4 focused edge clamp: interpX[k] clamps to [4, 266] matching overhauls/seeker.ts.
      world.tick = 3;
      p.prevX = 8 * FX_SCALE;
      p.x = 28 * FX_SCALE;
      p.podPosX[0] = 6 * FX_SCALE;
      renderer.onSimTick(world);
      view.drawPlayers(world, 0.5, atlas); // curX + hullDx = 6 - 10 = -4 -> clamped to 4
      expect(view.playerPool.sprites[view.playerPool.count - 1]!.x).toBe(4 * RENDER_SCALE);

      world.tick = 4;
      p.prevX = 264 * FX_SCALE;
      p.x = 244 * FX_SCALE;
      p.podPosX[0] = 264 * FX_SCALE;
      renderer.onSimTick(world);
      view.drawPlayers(world, 0.5, atlas); // curX + hullDx = 264 + 10 = 274 -> clamped to 266
      expect(view.playerPool.sprites[view.playerPool.count - 1]!.x).toBe(266 * RENDER_SCALE);

      p.focused = false;
      for (const [ticks, alpha] of [[2, 0.25], [3, 0.5]] as const) {
        for (let i = 0; i < ticks; i++) {
          world.tick++;
          p.podPosX[0] = (200 + world.tick * 4) * FX_SCALE;
          p.podPosY[0] = (210 + world.tick * 4) * FX_SCALE;
          renderer.onSimTick(world);
        }
        view.drawPlayers(world, alpha, atlas);
        const sprite = view.playerPool.sprites[view.playerPool.count - 1]!;
        const step = (world.tick - 1 + alpha) * 4;
        expect(sprite.x).toBe((200 + step) * RENDER_SCALE);
        expect(sprite.y).toBe((210 + step) * RENDER_SCALE);
        renderer['drawOverhaulHooks'](world, alpha);
        const pods = renderer['overhaulFrame']!.pods![0]!;
        expect(pods.x[0]).toBe(sprite.x / RENDER_SCALE);
        expect(pods.y[0]).toBe(sprite.y / RENDER_SCALE);
      }
    } finally {
      renderer.dispose();
      atlas.destroy();
    }
  });

  it('O09-1, N06-2, N06-5 & N06-8: hides hooks during Victory Dance, draws Afterburner trails, tints sparks, and clamps 2x callouts clear of boss strip', () => {
    const world = createWorldState(createV07WorldInit({
      contentHash: 0, seed: 11, mode: 'solo', sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', null],
    }));
    const baked = bakeCoreSprites();
    const atlas = createHybridSpriteAtlas(baked);
    const renderer = new PixiRenderer({ baked, latencyMarker: false });
    try {
      const view = renderer as unknown as {
        fxGraphics: Graphics;
        fxPool: { sprites: Sprite[]; count: number };
        hudPool: { sprites: Sprite[]; count: number };
        moduleFxGraphics: Graphics;
        overhaulFxGraphics: Graphics;
        drawFxAndPickups(state: typeof world, alpha: number, atlas: unknown): void;
        drawHud(frame: { world: typeof world; alpha: number }): void;
        drawOverhaulHooks(state: typeof world, alpha: number): void;
        drawModuleHooks(state: typeof world, alpha: number, atlas: unknown): void;
      };

      // Afterburner trail (non-Chakram color) + colored spark + 2x callout while boss active
      world.boss.active = true;
      renderer.vfx.spawnSeekerTrail(80, 120, 0, 0, 2.4, 0x3ad4f5, 12);
      const sp = renderer.vfx.sparks[0]!;
      sp.active = true;
      sp.x = 90;
      sp.y = 130;
      sp.vx = 0;
      sp.vy = -1;
      sp.size = 1;
      sp.life = 8;
      sp.maxLife = 10;
      sp.color = 0x55eeff;
      renderer.vfx.spawnCallout('MAX!', 0xffee88, 135, 10, false, 40, 'L5_ExplosionsPickups', 2);
      renderer.vfx.spawnCallout('CLEAR', 0xffee88, 135, 10, false, 40, 'L8_InWorldHUD', 2);

      const circleSpy = vi.spyOn(view.fxGraphics, 'circle');
      view.drawFxAndPickups(world, 1, atlas);
      expect(circleSpy).toHaveBeenCalled();
      const tintedSpark = view.fxPool.sprites.slice(0, view.fxPool.count).find((s) => s.tint === 0x55eeff);
      expect(tintedSpark).toBeDefined();
      const l5Callout = view.fxPool.sprites[view.fxPool.count - 1]!;
      expect(l5Callout.y).toBe((28 + Math.ceil(6 * 2)) * RENDER_SCALE);

      view.drawHud({ world, alpha: 1 });
      const l8Callout = view.hudPool.sprites[view.hudPool.count - 1]!;
      expect(l8Callout.y).toBe((28 + Math.ceil(6 * 2)) * RENDER_SCALE);

      // Victory Dance age >= 68 sets hideHitboxAndRings -> overhaul/module hooks clear & skip
      world.boss.active = false;
      world.boss.defeated = true;
      world.timeline.sectorClearInvuln = true;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 80;
      world.players[0].stasisActive = true;
      const modCircle = vi.spyOn(view.moduleFxGraphics, 'circle');
      view.drawModuleHooks(world, 1, atlas);
      expect(modCircle).not.toHaveBeenCalled();
      const ovCircle = vi.spyOn(view.overhaulFxGraphics, 'circle');
      view.drawOverhaulHooks(world, 1);
      expect(ovCircle).not.toHaveBeenCalled();
    } finally {
      renderer.dispose();
      atlas.destroy();
    }
  });

  it('N01-5 & N04-2: honors BossTrackRutSpec bodyIndex/partId/clampX, re-projects multi-body part wrecks via bodyPose, and respects hulkOverlayOwnsShadow', async () => {
    const customBossId = 'boss_test_multibody_ruts';
    const customSpec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: customBossId,
      sectorId: 'sec_1_emerald_foothills',
      hulkWhole: true,
      hulkOverlayOwnsShadow: true,
      trackRuts: [
        { offsetX: 10, startOffsetY: 12, widthPx: 14, maxLengthPx: 60, bodyIndex: 1, partId: 'boss_s1_turret_l', clampX: [40, 120] },
      ],
    };
    registerBossVisualSpec(customSpec);
    const restorePacks = installStubV8BossPacks([['sec_1_emerald_foothills', customSpec]]);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks('sec_1_emerald_foothills');
      renderer.mountRuntimeResources({ initialSectorId: 'sec_1_emerald_foothills' });
      const atlas = renderer.getHybridAtlas()!;
      const world = createWorldState(createV07WorldInit({
        contentHash: 0, seed: 13, mode: 'solo', sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', null],
      }));
      const boss = world.boss;
      boss.active = true;
      boss.bossId = customBossId as unknown as typeof boss.bossId;
      boss.x = 135 * FX_SCALE;
      boss.y = 90 * FX_SCALE;
      boss.bodyXFx = [135 * FX_SCALE, 180 * FX_SCALE];
      boss.bodyYFx = [90 * FX_SCALE, 90 * FX_SCALE];
      boss.bodyAng1024 = [0, 0];

      const view = renderer as unknown as {
        treadRutGraphics: Graphics;
        contactShadowPool: { begin(): void; end(): void; count: number };
        drawLivingGroundAftermath(state: typeof world, alpha: number, atlas: unknown): void;
        drawBoss(state: typeof world, alpha: number, atlas: unknown): void;
      };

      // Part missing -> rut gated off
      const rectSpy = vi.spyOn(view.treadRutGraphics, 'rect');
      view.drawLivingGroundAftermath(world, 1, atlas);
      expect(rectSpy).not.toHaveBeenCalled();

      // Part alive & surfaced (bossPresence = 0) on body 1 at x=180, +10 offset clamped to 120 -> leftX = 120*2 - 14
      const part = world.pools.enemies[allocBossEnemy(world)]!;
      part.bossPartId = 'boss_s1_turret_l' as unknown as typeof part.bossPartId;
      part.bossPresence = 0;
      part.x = 180 * FX_SCALE;
      part.y = 90 * FX_SCALE;
      part.hpSub = part.maxHpSub = 100_000;
      view.drawLivingGroundAftermath(world, 1, atlas);
      expect(rectSpy).toHaveBeenCalled();
      expect(rectSpy.mock.calls[0]![0]).toBe(120 * RENDER_SCALE - (14 * RENDER_SCALE) / 2);

      // Part submerged (bossPresence = 3) -> rut gated off again
      rectSpy.mockClear();
      part.bossPresence = 3;
      view.drawLivingGroundAftermath(world, 1, atlas);
      expect(rectSpy).not.toHaveBeenCalled();

      // Wreck pass (!liveSpec, !showSplitHulk): ignores partId gate; when lastBossBodyPoses is cached for bodyIndex 1,
      // anchors to wreck.x + lastBossBodyPoses[1].dx + offsetX (else wreck.x + offsetX), clamped to [40, 120].
      boss.bodyXFx = [135 * FX_SCALE, 150 * FX_SCALE];
      boss.bodyYFx = [90 * FX_SCALE, 90 * FX_SCALE];
      view.drawBoss(world, 1, atlas);
      boss.active = false;
      Object.assign(renderer.vfx.living.bossWreck, {
        active: true,
        bossId: customBossId,
        x: 90,
        y: 90,
        rootAng1024: 0,
        ageTicks: 10,
        showSplitHulk: false,
        splitHulkAlpha: 0,
        splitGapPx: 0,
      });
      rectSpy.mockClear();
      view.drawLivingGroundAftermath(world, 1, atlas);
      expect(rectSpy).toHaveBeenCalled();
      expect(rectSpy.mock.calls[0]![0]).toBe((90 + 15 + 10) * RENDER_SCALE - (14 * RENDER_SCALE) / 2);

      // N04-2: hulkOverlayOwnsShadow suppresses default split-hulk shadow
      Object.assign(renderer.vfx.living.bossWreck, {
        x: 135,
        ageTicks: 90,
        showSplitHulk: true,
        splitHulkAlpha: 1,
      });
      view.contactShadowPool.begin();
      view.drawBoss(world, 1, atlas);
      expect(view.contactShadowPool.count).toBe(0);
    } finally {
      renderer.dispose();
      unregisterBossVisualSpec(customBossId);
      restorePacks();
    }
  });

  it('R2-Opus #1 & #5: hides S6 wrecked wing guns and preserves bodyIndex > 0 poses in both live and pre-split wreck draws', async () => {
    const wingIds = [
      'boss_s6_otakebi_wing_fl',
      'boss_s6_otakebi_wing_fr',
      'boss_s6_otakebi_wing_rl',
      'boss_s6_otakebi_wing_rr',
    ] as const;
    for (const wid of wingIds) {
      expect(BOSS_S6_VISUAL_SPEC.parts.find((p) => p.partId === wid)?.hideWhenWrecked, wid).toBe(true);
    }

    // Temporarily reveal wing_fl's wrecked sprite on the real `boss_s6_otakebi` boss (bodyIndex === 1 in BOSSES)
    // to assert real sprite coordinates both live after body 1 moves/rotates and in the pre-split defeat wreck.
    const visibleWingWreckSpec: BossVisualSpec = {
      ...BOSS_S6_VISUAL_SPEC,
      overlay: undefined,
      parts: BOSS_S6_VISUAL_SPEC.parts.map((p) =>
        p.partId === 'boss_s6_otakebi_wing_fl' ? { ...p, hideWhenWrecked: false } : { ...p, hideWhenWrecked: true },
      ),
    };
    const restorePacks = installStubV8BossPacks([['sec_6_sky_citadel', visibleWingWreckSpec]]);
    registerBossVisualSpec(visibleWingWreckSpec);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks('sec_6_sky_citadel');
      renderer.mountRuntimeResources({ initialSectorId: 'sec_6_sky_citadel' });
      const atlas = renderer.getHybridAtlas()!;
      const world = createWorldState(createV07WorldInit({
        contentHash: 0, seed: 19, mode: 'solo', sectorId: 'sec_6_sky_citadel', weapons: ['wpn_spread', null],
      }));
      const boss = world.boss;
      boss.active = true;
      boss.bossId = 'boss_s6_otakebi';
      boss.phaseIndex = 1;
      boss.x = 135 * FX_SCALE;
      boss.y = 90 * FX_SCALE;
      boss.bodyXFx = [135 * FX_SCALE, 75 * FX_SCALE, 195 * FX_SCALE];
      boss.bodyYFx = [90 * FX_SCALE, 110 * FX_SCALE, 110 * FX_SCALE];
      boss.bodyAng1024 = [0, 0, 0];

      const view = renderer as unknown as {
        airBossPool: { sprites: Sprite[]; count: number };
        drawBoss(state: typeof world, alpha: number, atlas: unknown): void;
      };

      // Frame 1 (live): wing_fl alive on body 1 at local (+4, +12) -> world (79, 122).
      const wingIdx = allocBossEnemy(world);
      const wing = world.pools.enemies[wingIdx]!;
      wing.bossPartId = 'boss_s6_otakebi_wing_fl';
      wing.layer = 'air';
      wing.x = (75 + 4) * FX_SCALE;
      wing.y = (110 + 12) * FX_SCALE;
      wing.hpSub = wing.maxHpSub = 100_000;
      view.drawBoss(world, 1, atlas);

      // Frame 2 (live, wing_fl destroyed, body 1 moved to (55, 130) & rotated +90 deg / ang1024 = 256):
      // rotated local (+4, +12) -> (-12, +4), so world pos = (55 - 12, 130 + 4) = (43, 134).
      wing.active = false;
      boss.bodyXFx = [135 * FX_SCALE, 55 * FX_SCALE, 215 * FX_SCALE];
      boss.bodyYFx = [90 * FX_SCALE, 130 * FX_SCALE, 130 * FX_SCALE];
      boss.bodyAng1024 = [0, 256, 0];
      view.drawBoss(world, 1, atlas);
      const wreckTex = atlas.get(visibleWingWreckSpec.parts.find((p) => p.partId === 'boss_s6_otakebi_wing_fl')!.wreckedSpriteId);
      const liveWreckSprite = view.airBossPool.sprites.slice(0, view.airBossPool.count).find((s) => s.texture === wreckTex);
      expect(liveWreckSprite).toBeDefined();
      expect(liveWreckSprite!.x).toBe(43 * RENDER_SCALE);
      expect(liveWreckSprite!.y).toBe(134 * RENDER_SCALE);
      expect(liveWreckSprite!.rotation).toBeCloseTo(Math.PI / 2, 4);

      // Frame 3 (pre-split defeat wreck at (135, 90)): wreckV8 preserves body 1's last live pose (-80, +40, ang 256),
      // keeping the wing_fl wreck at (43, 134) instead of snapping to body 0 at (135 + 4, 90 + 12).
      boss.active = false;
      Object.assign(renderer.vfx.living.bossWreck, {
        active: true,
        bossId: 'boss_s6_otakebi',
        layer: 'air',
        x: 135,
        y: 90,
        rootAng1024: 0,
        ageTicks: 24,
        showSplitHulk: false,
        splitHulkAlpha: 0,
        splitGapPx: 0,
      });
      view.drawBoss(world, 1, atlas);
      const preSplitSprite = view.airBossPool.sprites.slice(0, view.airBossPool.count).find((s) => s.texture === wreckTex);
      expect(preSplitSprite).toBeDefined();
      expect(preSplitSprite!.x).toBe(43 * RENDER_SCALE);
      expect(preSplitSprite!.y).toBe(134 * RENDER_SCALE);
      expect(preSplitSprite!.rotation).toBeCloseTo(Math.PI / 2, 4);
    } finally {
      renderer.dispose();
      registerBossVisualSpec(BOSS_S6_VISUAL_SPEC);
      restorePacks();
    }
  });

  it('R2b-Opus #1 & #2: aligns S4 core_dead cover with displaced/rotated body-1 core_r and keeps S1 tender / S2 stern wreck hulls under body-1 parts during pre-split defeat', async () => {
    const restorePacks = installStubV8BossPacks([
      ['sec_4_scorched_dune', BOSS_S4_VISUAL_SPEC, ['v8b_s4_core_dead']],
      ['sec_1_emerald_foothills', BOSS_S1_VISUAL_SPEC],
      ['sec_2_azure_armada', BOSS_S2_VISUAL_SPEC],
    ]);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      // 1) S4 Twin Leviathan: Harpoon (body 1) displaced (+26, -14) and rotated 90 deg (ang 256) at defeat
      await loadV8StagePacks('sec_4_scorched_dune');
      renderer.mountRuntimeResources({ initialSectorId: 'sec_4_scorched_dune' });
      let atlas = renderer.getHybridAtlas()!;
      const view = renderer as unknown as {
        bossPool: { sprites: Sprite[]; count: number };
        drawBoss(state: WorldState, alpha: number, atlas: unknown): void;
      };
      const s4World = createWorldState(createV07WorldInit({
        contentHash: 0, seed: 41, mode: 'solo', sectorId: 'sec_4_scorched_dune', weapons: ['wpn_flamer', null],
      }));
      s4World.boss.active = true;
      s4World.boss.bossId = 'boss_s4_twin_leviathan';
      s4World.boss.x = 135 * FX_SCALE;
      s4World.boss.y = 100 * FX_SCALE;
      s4World.boss.bodyXFx = [135 * FX_SCALE, 161 * FX_SCALE];
      s4World.boss.bodyYFx = [100 * FX_SCALE, 86 * FX_SCALE];
      s4World.boss.bodyAng1024 = [0, 256];
      const coreR = s4World.pools.enemies[allocBossEnemy(s4World)]!;
      coreR.bossPartId = 'boss_s4_twin_leviathan_core_r';
      // Local (+34, +1) rotated 90 deg around body 1 (161, 86) -> (161 - 1, 86 + 34) = (160, 120)
      coreR.x = 160 * FX_SCALE;
      coreR.y = 120 * FX_SCALE;
      coreR.hpSub = coreR.maxHpSub = 100_000;
      view.drawBoss(s4World, 1, atlas);

      s4World.boss.active = false;
      Object.assign(renderer.vfx.living.bossWreck, {
        active: true,
        bossId: 'boss_s4_twin_leviathan',
        layer: 'ground',
        x: 135,
        y: 100,
        rootAng1024: 0,
        ageTicks: 20,
        showSplitHulk: false,
        splitHulkAlpha: 0,
        splitGapPx: 0,
      });
      view.drawBoss(s4World, 1, atlas);
      const s4Drawn = view.bossPool.sprites.slice(0, view.bossPool.count);
      const coreRSpec = BOSS_S4_VISUAL_SPEC.cores.find((c) => c.corePartId === 'boss_s4_twin_leviathan_core_r')!;
      const coreRTex = atlas.get(coreRSpec.exposedSpriteId);
      const coreDeadTex = atlas.get('v8b_s4_core_dead' as never);
      const coreRSpr = s4Drawn.find((s) => s.texture === coreRTex && Math.abs(s.x - 160 * RENDER_SCALE) <= 2);
      const deadCovers = s4Drawn.filter((s) => s.texture === coreDeadTex);
      expect(coreRSpr).toBeDefined();
      expect(deadCovers.some((s) => s.x === coreRSpr!.x && s.y === coreRSpr!.y)).toBe(true);

      // 2) S1 Colossus: detached body 1 tender draws `v8b_s1_tender_wreck` during pre-split defeat
      const s1Out: { id: string; x: number; y: number }[] = [];
      BOSS_S1_VISUAL_SPEC.overlay!(
        {
          time: 100, tick: 100, phaseIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: 20, x: 135,
          partAlive: () => false,
          bodyPose: (bi) => (bi === 1 ? [0, -78, 0] : [0, 0, 0]),
        },
        s1Out as never,
      );
      expect(s1Out.some((s) => s.id === 'v8b_s1_tender_wreck' && s.y === -78)).toBe(true);

      // 3) S2 Fortress: detached body 1 stern draws `v8b_cs2_stern_wreck` during pre-split defeat
      const s2Out: { id: string; x: number; y: number }[] = [];
      BOSS_S2_VISUAL_SPEC.overlay!(
        {
          time: 100, tick: 100, phaseIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: 20, x: 135,
          partAlive: () => false,
          bodyPose: (bi) => (bi === 1 ? [32, -64, 0] : [0, 0, 0]),
        },
        s2Out as never,
      );
      expect(s2Out.some((s) => s.id === 'v8b_cs2_stern_wreck' && s.x === 32 && s.y === -64)).toBe(true);
    } finally {
      renderer.dispose();
      restorePacks();
    }
  });

  it('frees playerFireRT on resetVfx() and on a sector swap, then allocates it again on demand', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'sec_1_emerald_foothills' });
      renderer.setAccessibility({ ...DEFAULT_RENDER_ACCESSIBILITY, playerFireOpacity: 0.7 });
      const world = createWorldState(createV07WorldInit({
        contentHash: 0, seed: 1, mode: 'solo', sectorId: 'sec_1_emerald_foothills',
        weapons: ['wpn_spread', 'wpn_spread'], startWeaponLevel: 1, initialAutofire: [false, false],
      }));
      const shot = world.pools.playerShots[0]!;
      Object.assign(shot, { active: true, weaponId: 'wpn_spread', weaponLevel: 1 });
      shot.x = shot.prevX = shot.originX = 135 * FX_SCALE;
      shot.y = shot.prevY = shot.originY = 200 * FX_SCALE;
      const priv = renderer as unknown as {
        playerFireRT: { source: { destroyed: boolean } } | null;
        playerFireSprite: { visible: boolean };
        atlas: unknown;
        drawPlayerFire(world: WorldState, alpha: number, atlas: unknown, app: unknown): void;
      };
      const allocate = () => {
        priv.drawPlayerFire(world, 1, priv.atlas, { renderer: { render: vi.fn() } });
        expect(priv.playerFireSprite.visible).toBe(true);
        return priv.playerFireRT!;
      };
      for (const release of [
        () => renderer.resetVfx(2),
        () => renderer.prepareSector('sec_2_azure_armada', 0),
      ]) {
        const { source } = allocate();
        expect(source.destroyed).toBe(false);
        await release();
        expect(source.destroyed).toBe(true);
        expect(priv.playerFireRT).toBeNull();
        expect(priv.playerFireSprite.visible).toBe(false);
      }
      expect(allocate().source.destroyed).toBe(false);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('Phase 5 perf contracts: Solo playerFireRT bypass + lazy RT alloc, additive pools, dead smokeGraphics removal, F3 throttle, spriteWriter pooling & prefetchSector', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'sec_1_emerald_foothills' });
      const priv = renderer as unknown as {
        playerFireComposite: { label: string; children: unknown[]; blendMode: string };
        playerFireContainer: { parent: unknown; visible: boolean };
        playerFireSprite: { visible: boolean; alpha: number };
        playerFireRT: unknown;
        playerFireEmissivePool: { defaultBlendMode: string };
        fxEmissivePool: { defaultBlendMode: string };
        drawPlayerFire(world: WorldState, alpha: number, atlas: unknown, app: { renderer: { render: ReturnType<typeof vi.fn> } }): void;
        drawHud(frame: { world: WorldState; alpha: number }): void;
        atlas: unknown;
        textTextures: Map<string, unknown>;
      };

      // 1. L4 layer contract & default Solo direct container (playerFireRT stays null)
      expect(renderer.getLayer('L4_PlayerFire').children.map((c) => c.label)).toEqual([
        'playerFireComposite',
        'L4b_PlayerMuzzles',
        'L4c_PlayerFireEmissive',
        'L4d_OverhaulFx',
      ]);
      expect(priv.playerFireComposite.blendMode).toBe('normal');
      expect(priv.playerFireRT).toBeNull();
      expect(priv.playerFireContainer.parent).toBe(priv.playerFireComposite);

      // 2. Additive-only pools default to 'add' and dead L1c_Smoke is removed
      expect(priv.playerFireEmissivePool.defaultBlendMode).toBe('add');
      expect(priv.fxEmissivePool.defaultBlendMode).toBe('add');
      expect(renderer.getSubContainer('L1c_GroundSmoke')?.children.some((c) => c.label === 'L1c_Smoke')).toBe(false);

      // 3. Solo 1.0 opacity bypasses playerFireRT; Co-op or dimmed opacity lazily allocates RT; returning to Solo reparents directly
      const fakeApp = { renderer: { render: vi.fn() } };
      const world = createWorldState(
        createV07WorldInit({
          contentHash: 0,
          seed: 1,
          mode: 'solo',
          sectorId: 'sec_1_emerald_foothills',
          weapons: ['wpn_spread', 'wpn_spread'],
          startWeaponLevel: 1,
          initialAutofire: [false, false],
        }),
      );
      const shot = world.pools.playerShots[0]!;
      shot.active = true;
      shot.weaponId = 'wpn_spread';
      shot.weaponLevel = 1;
      shot.x = shot.prevX = shot.originX = 135 * FX_SCALE;
      shot.y = shot.prevY = shot.originY = 200 * FX_SCALE;

      priv.drawPlayerFire(world, 1, priv.atlas, fakeApp);
      expect(priv.playerFireRT).toBeNull();
      expect(fakeApp.renderer.render).not.toHaveBeenCalled();
      expect(priv.playerFireContainer.parent).toBe(priv.playerFireComposite);
      expect(priv.playerFireContainer.visible).toBe(true);
      expect(priv.playerFireSprite.visible).toBe(false);

      // Dimmed solo (< 0.999) lazily allocates RT and renders off-tree
      renderer.setAccessibility({ ...DEFAULT_RENDER_ACCESSIBILITY, playerFireOpacity: 0.7 });
      priv.drawPlayerFire(world, 1, priv.atlas, fakeApp);
      expect(priv.playerFireRT).not.toBeNull();
      expect(fakeApp.renderer.render).toHaveBeenCalledTimes(1);
      expect(priv.playerFireContainer.parent).toBeNull();
      expect(priv.playerFireSprite.visible).toBe(true);
      expect(priv.playerFireSprite.alpha).toBeCloseTo(0.7, 5);

      // Restoring Solo 1.0 reparents directly under playerFireComposite and skips RT render
      renderer.setAccessibility({ ...DEFAULT_RENDER_ACCESSIBILITY, playerFireOpacity: 1.0 });
      priv.drawPlayerFire(world, 1, priv.atlas, fakeApp);
      expect(fakeApp.renderer.render).toHaveBeenCalledTimes(1);
      expect(priv.playerFireContainer.parent).toBe(priv.playerFireComposite);
      expect(priv.playerFireSprite.visible).toBe(false);

      // 4. F3 coverage HUD text texture refreshes at ~4 Hz (every 15 ticks)
      renderer.setCoverageOverlay(true);
      world.tick = 100;
      priv.drawHud({ world, alpha: 1 });
      const countAfterFirst = priv.textTextures.size;
      world.tick = 105;
      (renderer as unknown as { lastCoverage: { coveredPx: number; coverageRatio: number } }).lastCoverage = {
        coveredPx: 9999,
        coverageRatio: 0.123,
      };
      priv.drawHud({ world, alpha: 1 });
      expect(priv.textTextures.size).toBe(countAfterFirst); // throttled (only 5 ticks elapsed)
      world.tick = 115;
      priv.drawHud({ world, alpha: 1 });
      expect(priv.textTextures.size).toBe(countAfterFirst + 1); // refreshed at +15 ticks

      // 5. spriteWriter pools BossOverlaySprite entries and clears stale optional fields on reuse
      const pooledOut: { id: string; rotation?: number; scaleX?: number }[] = [];
      BOSS_S1_VISUAL_SPEC.overlay!(
        { time: 10, tick: 10, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true },
        pooledOut as never,
      );
      const firstRef = pooledOut[0];
      pooledOut.length = 0;
      BOSS_S1_VISUAL_SPEC.overlay!(
        { time: 11, tick: 11, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true },
        pooledOut as never,
      );
      expect(pooledOut[0]).toBe(firstRef);

      // R5-Neon #5: mid-frame truncation (out.length > 0) must NOT reset state.used or alias earlier entries.
      const writer = spriteWriter('v8b_test_');
      const truncOut: { id: string; x: number; y: number }[] = [];
      writer(truncOut as never, 'a', 10, 20, 'over');
      writer(truncOut as never, 'b', 30, 40, 'over');
      const entryA = truncOut[0]!;
      truncOut.length = 1; // mid-frame truncation without full clear
      writer(truncOut as never, 'c', 50, 60, 'over');
      expect(truncOut[0]).toBe(entryA);
      expect(truncOut[0]!.id).toBe('v8b_test_a');
      expect(truncOut[1]!.id).toBe('v8b_test_c');
      expect(truncOut[1]).not.toBe(truncOut[0]);
      // Full clear (out.length === 0) still reuses pooled slot 0 cleanly.
      truncOut.length = 0;
      writer(truncOut as never, 'd', 70, 80, 'over');
      expect(truncOut[0]).toBe(entryA);
      expect(truncOut[0]!.id).toBe('v8b_test_d');

      // 6. prefetchSector warms next sector without evicting or mutating active sector VRAM
      const hybridBefore = renderer.getHybridAtlas()!;
      const activeSourcesBefore = [...hybridBefore.getSectorGpuSources()];
      expect(hybridBefore.activeSectorId).toBe('sec_1_emerald_foothills');
      renderer.prefetchSector('sec_2_azure_armada');
      await new Promise((r) => setTimeout(r, 20));
      expect(hybridBefore.activeSectorId).toBe('sec_1_emerald_foothills');
      for (const src of activeSourcesBefore) expect(src.destroyed).toBe(false);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });
});

it('retries a rejected init, restores unmounted dimensions and disposes the unattached present sprite', async () => {
  const renderer = new PixiRenderer({ baked: new Map() });
  const init = vi.fn().mockRejectedValueOnce(new Error('context')).mockResolvedValueOnce(true);
  Object.assign(renderer, { doInit: init });
  try {
    await expect(renderer.init()).rejects.toThrow('context');
    await expect(renderer.init()).resolves.toBe(true);
    expect(init).toHaveBeenCalledTimes(2);
    renderer['onContextLost'](new Event('webglcontextlost'));
    renderer['onContextRestored']();
    expect([renderer['rendererBackW'], renderer['rendererBackH']]).toEqual([RENDER_W, RENDER_H]);
  } finally {
    renderer.dispose();
  }
  expect(renderer['presentSprite'].destroyed).toBe(true);
});

it('applies pre-mount Foundry origins and restores an explicit zero on reset chunk terrain', async () => {
  const id = 'sec_3_foundry_rail';
  const kit = stageTileKit(id)!.def;
  registerStageTileKit({ ...kit, load: async () => ({
    tileset: JSON.parse(readFileSync(resolve(__dirname, '../../assets/tiles/core_s3/tileset.json'), 'utf8')) as StageTilesetJson,
    map: JSON.parse(readFileSync(resolve(__dirname, '../../assets/maps/core_s3.json'), 'utf8')) as CoreStageMapJson,
  }) });
  const renderer = new PixiRenderer({ baked: bakeCoreSprites() });
  try {
    await renderer.prepareSector(id, 1850, 1200);
    expect((renderer.getTerrainField() as CoreStageTileField)['foundryOrigin']).toBe(1200);
    renderer.mountRuntimeResources();
    const field = renderer.getTerrainField();
    expect(field).toBeInstanceOf(CoreStageTileField);
    expect((field as CoreStageTileField)['foundryOrigin']).toBe(1200);
    const chunk = new Sector7VolcanoField();
    chunk.reset();
    expect(renderer['applyTerrainScrollOrigin'](chunk, 0)).toBe(true);
    expect(renderer['applyTerrainScrollOrigin'](chunk, 0)).toBe(false);
    chunk.observeTimeline(chunk.currentSectorId, 0, 80);
    expect(chunk.getTransitions()[0]!.transitionWorldY).toBe(0);
  } finally {
    renderer.dispose();
    registerStageTileKit(kit);
  }
});

it('matches tether, ordnance, beam, and telegraph draw commands with and without the live bitmap', () => {
  const world = createWorldState(createV07WorldInit({ seed: 2, sectorId: 'sec_1_emerald_foothills' }));
  world.boss.active = true;
  const from = world.pools.enemies[allocBossEnemy(world)]!;
  const to = world.pools.enemies[allocBossEnemy(world)]!;
  Object.assign(from, { x: 20 * FX_SCALE, y: 60 * FX_SCALE, hpSub: 1 });
  Object.assign(to, { x: 200 * FX_SCALE, y: 60 * FX_SCALE, hpSub: 1 });
  const bullets = world.pools.enemyBullets;
  for (const i of [31, 65, 2047]) {
    Object.assign(bullets[i]!, {
      active: true, x: 100 * FX_SCALE, y: 80 * FX_SCALE, radiusFx: 3 * FX_SCALE,
      isBeam: i !== 65, lengthFx: i === 65 ? 0 : 80 * FX_SCALE, telegraphTicks: i === 2047 ? 6 : 0,
      ordnanceKind: i === 65 ? 'mine' : 'none', sourceEnemyUid: from.uid, secondarySourceEnemyUid: i === 31 ? to.uid : -1,
    });
  }
  const renderer = new PixiRenderer({ latencyMarker: false });
  const atlas = { has: () => true, entry: () => ({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5 }) } as unknown as SpriteAtlas;
  const flak = vi.spyOn(renderer['flakGraphics'], 'lineTo');
  const beams = vi.spyOn(renderer['enemyBeamGraphics'], 'lineTo');
  const warnings = vi.spyOn(renderer['telegraphGraphics'], 'lineTo');
  const draw = () => {
    flak.mockClear();
    beams.mockClear();
    warnings.mockClear();
    renderer['drawThermalFlak'](world, 0.5, atlas);
    renderer['drawFxAndPickups'](world, 0.5, atlas);
    renderer['drawEnemyBullets'](world, 0.5, atlas);
    const mines = renderer['fxPool'].parent.children.filter(s => s.visible && 'texture' in s).map(s => [s.x, s.y]);
    return [flak.mock.calls, beams.mock.calls, warnings.mock.calls, mines];
  };
  try {
    const plain = bullets.slice();
    const active = new Set([31, 65, 2047]);
    Object.assign(world.pools, { enemyBullets: new Proxy(bullets, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key) && !active.has(Number(key))) throw new Error('inactive read');
        return Reflect.get(target, key, receiver);
      },
    }) });
    const bitmap = draw();
    expect(bitmap.every(commands => commands.length > 0)).toBe(true);
    Object.assign(world.pools, { enemyBullets: plain });
    expect(draw()).toEqual(bitmap);
  } finally {
    renderer.dispose();
  }
});
