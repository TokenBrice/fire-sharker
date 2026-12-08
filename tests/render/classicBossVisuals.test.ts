/**
 * Fire Sharker v0.6 — Wave 1 Seat 2 (`W1-Visuals-ClassicBossSprites`) Comprehensive Audit.
 *
 * Verifies:
 *  1. All 10 lazy Classic Sector Packs (`classic_s1`..`classic_s10`) bake cleanly, contain their
 *     expected unique Classic boss / Stage 1 Super-Tank mini-boss sprites, and shelf-pack into a
 *     single `1024×512` Albedo page, single `512×512` Silhouette page, and `<= 3,407,872 B` Sector
 *     VRAM with ZERO overflow (`createHybridSpriteAtlas`).
 *  2. All 9 Classic `BossVisualSpec` entries (`boss_c2_gantry`..`boss_c10_mega_fortress`) are
 *     registered in `getBossVisualSpec` & `getBossVisualSpecForSector`, have 100% distinct
 *     `hullSpriteId`s (ZERO reuse of Core `boss_s1..boss_s6` hulls), match the exact canonical
 *     part ID + logical `(offsetX, offsetY)` contract, and align with `CLASSIC_BOSSES[id]`.
 *  3. Stage 1 Heavy Olive Super-Tank mini-boss (`enemy_classic_heavy_tank` 112×128 + `_husk`)
 *     and all 9 Classic boss hulls match their locked native 2× dimensions, pass anti-flatness
 *     (`>= 4` brightness steps & `>= 0.12` value delta), are deterministic, and work through
 *     `bakeProceduralSprites({ includeClassic: true })`, `spriteSize()`, `spritePixelScale()`, and
 *     `spriteLayer()`.
 *  4. Full 5-path Palette Law / CVD / High-Contrast audit (raw, deuteranopia, protanopia,
 *     tritanopia, high_contrast): strictly ZERO forbidden magenta pixels (`H 275°–345°, S > 0.25,
 *     V > 0.30`) across EVERY baked Classic boss & mini-boss sprite!
 */
import { describe, expect, it, vi } from 'vitest';
import { CLASSIC_STAGE_META } from '@content/classic';
import { CLASSIC_BOSSES, type ClassicBossId } from '@content/classic/classicBosses';
import { RENDER_SCALE, RENDER_W } from '@content/display';
import { CONTENT_REGISTRY } from '@content/registry';
import type { AltitudeLayer, BossPartId, ClassicSectorId, EnemyId, ResolvedPilotLoadout } from '@content/types';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';
import { FX_SCALE, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { allocBossEnemy, allocEnemy, freeSlot } from '@sim/state/pools';
import { createWorldState } from '@sim/state/world';
import { ArcadeBannerSystem, BOSS_BANNER_SUBTITLES, SECTOR_BANNER_META } from '@render/arcadeBanners';
import { biomeForSector } from '@render/biomes';
import {
  BOSS_C3_VISUAL_SPEC,
  BOSS_C8_VISUAL_SPEC,
  BOSS_C9_VISUAL_SPEC,
  BOSS_C10_VISUAL_SPEC,
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S3_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S5_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  getBossVisualSpec,
  getBossVisualSpecForSector,
  resolveBossPartVisualState,
} from '@render/bossVisuals';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import { BOSS_SHUTTER_ANIM_TICKS, huskKindForEnemyId } from '@render/livingWorld';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import { hasGlyph, rasterizeText } from '@render/pixelFont';
import { ENEMY_SPLIT_TURRETS, ENEMY_SPRITES, PixiRenderer, resolveAvailableEnemySprite } from '@render/renderer';
import { MAX_DYNAMIC_LIGHTS, SharedLightBuffer, packDynamicLights } from '@render/shaders/atmosphereLightFilter';
import {
  EMISSIVE_PAGE_H,
  EMISSIVE_PAGE_W,
  SECTOR_ATLAS_PAGE_H,
  SECTOR_ATLAS_PAGE_W,
  SILHOUETTE_PAGE_H,
  SILHOUETTE_PAGE_W,
  createHybridSpriteAtlas,
} from '@render/sprites/atlas';
import {
  CLASSIC_BOSS_SPRITE_IDS,
  CLASSIC_C2_BOSS_SPRITE_IDS,
  CLASSIC_C3_BOSS_SPRITE_IDS,
  CLASSIC_C4_BOSS_SPRITE_IDS,
  CLASSIC_C5_BOSS_SPRITE_IDS,
  CLASSIC_C6_BOSS_SPRITE_IDS,
  CLASSIC_C7_BOSS_SPRITE_IDS,
  CLASSIC_C8_BOSS_SPRITE_IDS,
  CLASSIC_C9_BOSS_SPRITE_IDS,
  CLASSIC_C10_BOSS_SPRITE_IDS,
  CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  bakeAllClassicBossSprites2x,
  bakeCoreSprites,
  bakeProceduralSprites,
  bakeSectorPack,
  spriteLayer,
  spritePixelScale,
  spriteSize,
  type RawBakedSprite,
  type SpriteId,
} from '@render/sprites/proceduralBakery';
import {
  AuthoredTileTerrainField,
  TILEMAP_COLS,
  TILE_FLIP_H_BIT,
  TILE_W_2X,
} from '@render/terrain/authoredTileField';
import { VfxSystem } from '@render/vfx';
import { VictoryDanceController, isInBossVictoryGrace } from '@render/victoryDance';

const SECTOR_VRAM_CAP_BYTES = 3_407_872; // 1024×512 albedo + 512×512 silhouette + 256×256 emissive

const CLASSIC_STAGE_IDS: readonly ClassicSectorId[] = [
  'classic_s1',
  'classic_s2',
  'classic_s3',
  'classic_s4',
  'classic_s5',
  'classic_s6',
  'classic_s7',
  'classic_s8',
  'classic_s9',
  'classic_s10',
];

const EXPECTED_STAGE_SPRITE_GROUPS: Readonly<Record<ClassicSectorId, readonly SpriteId[]>> = {
  classic_s1: CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  classic_s2: CLASSIC_C2_BOSS_SPRITE_IDS,
  classic_s3: CLASSIC_C3_BOSS_SPRITE_IDS,
  classic_s4: CLASSIC_C4_BOSS_SPRITE_IDS,
  classic_s5: CLASSIC_C5_BOSS_SPRITE_IDS,
  classic_s6: CLASSIC_C6_BOSS_SPRITE_IDS,
  classic_s7: CLASSIC_C7_BOSS_SPRITE_IDS,
  classic_s8: CLASSIC_C8_BOSS_SPRITE_IDS,
  classic_s9: CLASSIC_C9_BOSS_SPRITE_IDS,
  classic_s10: CLASSIC_C10_BOSS_SPRITE_IDS,
};

interface CanonicalClassicBossContract {
  readonly bossId: ClassicBossId;
  readonly sectorId: ClassicSectorId;
  readonly layer: AltitudeLayer;
  readonly hullSize2x: readonly [number, number];
  readonly core: { readonly id: BossPartId; readonly offsetX: number; readonly offsetY: number };
  readonly parts: readonly { readonly id: BossPartId; readonly offsetX: number; readonly offsetY: number }[];
}

const CANONICAL_CLASSIC_BOSSES: readonly CanonicalClassicBossContract[] = [
  {
    bossId: 'boss_c2_gantry',
    sectorId: 'classic_s2',
    layer: 'ground',
    hullSize2x: [224, 176],
    core: { id: 'boss_c2_gantry_core', offsetX: 0, offsetY: -4 },
    parts: [
      { id: 'boss_c2_gantry_turret_l', offsetX: -32, offsetY: -16 },
      { id: 'boss_c2_gantry_turret_r', offsetX: 32, offsetY: -16 },
      { id: 'boss_c2_gantry_tread_l', offsetX: -40, offsetY: 20 },
      { id: 'boss_c2_gantry_tread_r', offsetX: 40, offsetY: 20 },
    ],
  },
  {
    bossId: 'boss_c3_battleship',
    sectorId: 'classic_s3',
    layer: 'ground',
    hullSize2x: [296, 208],
    core: { id: 'boss_c3_battleship_core', offsetX: 0, offsetY: 4 },
    parts: [
      { id: 'boss_c3_battleship_flak_fl', offsetX: -48, offsetY: 26 },
      { id: 'boss_c3_battleship_flak_fr', offsetX: 48, offsetY: 26 },
      { id: 'boss_c3_battleship_flak_rl', offsetX: -48, offsetY: -26 },
      { id: 'boss_c3_battleship_flak_rr', offsetX: 48, offsetY: -26 },
      { id: 'boss_c3_battleship_hatch', offsetX: 0, offsetY: -24 },
    ],
  },
  {
    bossId: 'boss_c4_rail_dome',
    sectorId: 'classic_s4',
    layer: 'ground',
    hullSize2x: [216, 184],
    core: { id: 'boss_c4_rail_dome_core', offsetX: 0, offsetY: -2 },
    parts: [
      { id: 'boss_c4_rail_dome_armor_l', offsetX: -34, offsetY: -14 },
      { id: 'boss_c4_rail_dome_armor_r', offsetX: 34, offsetY: -14 },
      { id: 'boss_c4_rail_dome_cannon_l', offsetX: -26, offsetY: 24 },
      { id: 'boss_c4_rail_dome_cannon_r', offsetX: 26, offsetY: 24 },
    ],
  },
  {
    bossId: 'boss_c5_hover_tank',
    sectorId: 'classic_s5',
    layer: 'ground',
    hullSize2x: [208, 168],
    core: { id: 'boss_c5_hover_tank_core', offsetX: 0, offsetY: 2 },
    parts: [
      { id: 'boss_c5_hover_tank_pod_l', offsetX: -28, offsetY: 4 },
      { id: 'boss_c5_hover_tank_pod_r', offsetX: 28, offsetY: 4 },
    ],
  },
  {
    bossId: 'boss_c6_super_bomber',
    sectorId: 'classic_s6',
    layer: 'air',
    hullSize2x: [448, 192],
    core: { id: 'boss_c6_super_bomber_core', offsetX: 0, offsetY: 6 },
    parts: [
      { id: 'boss_c6_super_bomber_wing_fl', offsetX: -74, offsetY: 14 },
      { id: 'boss_c6_super_bomber_wing_fr', offsetX: 74, offsetY: 14 },
      { id: 'boss_c6_super_bomber_wing_rl', offsetX: -42, offsetY: -16 },
      { id: 'boss_c6_super_bomber_wing_rr', offsetX: 42, offsetY: -16 },
    ],
  },
  {
    bossId: 'boss_c7_bomber_trio',
    sectorId: 'classic_s7',
    layer: 'air',
    hullSize2x: [328, 184],
    core: { id: 'boss_c7_bomber_trio_core', offsetX: 0, offsetY: 4 },
    parts: [
      { id: 'boss_c7_bomber_trio_wing_l', offsetX: -58, offsetY: -10 },
      { id: 'boss_c7_bomber_trio_wing_r', offsetX: 58, offsetY: -10 },
      { id: 'boss_c7_bomber_trio_turret_l', offsetX: -24, offsetY: 22 },
      { id: 'boss_c7_bomber_trio_turret_r', offsetX: 24, offsetY: 22 },
    ],
  },
  {
    bossId: 'boss_c8_carrier',
    sectorId: 'classic_s8',
    layer: 'ground',
    hullSize2x: [336, 216],
    core: { id: 'boss_c8_carrier_core', offsetX: 0, offsetY: 0 },
    parts: [
      { id: 'boss_c8_carrier_hatch_fl', offsetX: -46, offsetY: 26 },
      { id: 'boss_c8_carrier_hatch_fr', offsetX: 46, offsetY: 26 },
      { id: 'boss_c8_carrier_hatch_rl', offsetX: -46, offsetY: -26 },
      { id: 'boss_c8_carrier_hatch_rr', offsetX: 46, offsetY: -26 },
    ],
  },
  {
    bossId: 'boss_c9_hovercraft_trio',
    sectorId: 'classic_s9',
    layer: 'ground',
    hullSize2x: [256, 184],
    core: { id: 'boss_c9_hovercraft_trio_core', offsetX: 0, offsetY: 2 },
    parts: [
      { id: 'boss_c9_hovercraft_trio_escort_l', offsetX: -50, offsetY: 16 },
      { id: 'boss_c9_hovercraft_trio_escort_r', offsetX: 50, offsetY: 16 },
      { id: 'boss_c9_hovercraft_trio_gun_l', offsetX: -26, offsetY: -22 },
      { id: 'boss_c9_hovercraft_trio_gun_r', offsetX: 26, offsetY: -22 },
    ],
  },
  {
    bossId: 'boss_c10_mega_fortress',
    sectorId: 'classic_s10',
    layer: 'ground',
    hullSize2x: [360, 232],
    core: { id: 'boss_c10_mega_fortress_core', offsetX: 0, offsetY: 18 },
    parts: [
      { id: 'boss_c10_mega_fortress_quad', offsetX: 0, offsetY: -20 },
      { id: 'boss_c10_mega_fortress_fl', offsetX: -62, offsetY: 28 },
      { id: 'boss_c10_mega_fortress_fr', offsetX: 62, offsetY: 28 },
      { id: 'boss_c10_mega_fortress_rl', offsetX: -62, offsetY: -26 },
      { id: 'boss_c10_mega_fortress_rr', offsetX: 62, offsetY: -26 },
    ],
  },
];

const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

function tonalDepth(s: { readonly rgba: Uint8ClampedArray }): { readonly opaque: number; readonly steps: number; readonly delta: number } {
  const steps = new Set<number>();
  let opaque = 0;
  let minV = 1;
  let maxV = 0;
  for (let i = 0; i < s.rgba.length; i += 4) {
    if (s.rgba[i + 3]! === 0) continue;
    opaque++;
    const v = rgbToHsv(s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!).v;
    steps.add(Math.round(v * 100));
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return { opaque, steps: steps.size, delta: maxV - minV };
}

describe('Classic Fire Shark 10-Stage Boss & Mini-Boss 2× Visuals', () => {
  it('bakes all 10 lazy classic_s1..classic_s10 Sector Packs and packs EVERY pack cleanly inside 1024×512 Albedo + 512×512 Silhouette (<= 3,407,872 B, ZERO overflow)', () => {
    const core = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      for (const stageId of CLASSIC_STAGE_IDS) {
        const pack = bakeSectorPack(stageId, { includeNormals: false });
        expect(pack.size, `${stageId} non-empty pack`).toBeGreaterThan(0);

        for (const expectedId of EXPECTED_STAGE_SPRITE_GROUPS[stageId]) {
          expect(pack.has(expectedId), `${stageId} pack contains ${expectedId}`).toBe(true);
        }

        hybrid.mountSectorPack(stageId, pack);
        const sectorSources = hybrid.getSectorGpuSources();

        const albedoPages = sectorSources.filter((s) => s.label.includes('albedo'));
        expect(albedoPages, `${stageId} fits in exactly 1 albedo page`).toHaveLength(1);
        expect([albedoPages[0]!.width, albedoPages[0]!.height], `${stageId} 1024×512 albedo page`).toEqual([
          SECTOR_ATLAS_PAGE_W,
          SECTOR_ATLAS_PAGE_H,
        ]);

        const silhouettePages = sectorSources.filter((s) => s.label.includes('silhouette'));
        expect(silhouettePages, `${stageId} fits in exactly 1 silhouette page`).toHaveLength(1);
        expect([silhouettePages[0]!.width, silhouettePages[0]!.height], `${stageId} 512×512 silhouette page`).toEqual([
          SILHOUETTE_PAGE_W,
          SILHOUETTE_PAGE_H,
        ]);

        const emissivePages = sectorSources.filter((s) => s.label.includes('emissive'));
        if (stageId === 'classic_s1') {
          expect(emissivePages.length, 'classic_s1 has <= 1 emissive page').toBeLessThanOrEqual(1);
        } else {
          expect(emissivePages, `${stageId} fits in exactly 1 emissive page`).toHaveLength(1);
          expect([emissivePages[0]!.width, emissivePages[0]!.height], `${stageId} 256×256 emissive page`).toEqual([
            EMISSIVE_PAGE_W,
            EMISSIVE_PAGE_H,
          ]);
        }

        expect(hybrid.sectorVramBytes, `${stageId} sector VRAM <= 3,407,872 B`).toBeLessThanOrEqual(SECTOR_VRAM_CAP_BYTES);

        // Every BossVisualSpec sprite for classic_s2..classic_s10 resolves cleanly in the mounted atlas
        const spec = getBossVisualSpecForSector(stageId);
        if (stageId === 'classic_s1') {
          expect(spec).toBeNull();
          expect(hybrid.has('enemy_classic_heavy_tank')).toBe(true);
          expect(hybrid.has('enemy_classic_heavy_tank_husk')).toBe(true);
          expect(hybrid.silhouette('enemy_classic_heavy_tank')).not.toBeNull();
          expect(hybrid.silhouette('enemy_classic_heavy_tank_husk')).toBeNull();
        } else {
          expect(spec, `${stageId} visual spec`).not.toBeNull();
          expect(hybrid.has(spec!.hullSpriteId), `${stageId} hull`).toBe(true);
          expect(hybrid.has(spec!.splitHulkSpriteId), `${stageId} split hulk`).toBe(true);
          for (const anim of spec!.animatedLayers) {
            for (const f of anim.frames) expect(hybrid.has(f), `${stageId} anim ${f}`).toBe(true);
          }
          for (const scar of spec!.scarLayers) {
            for (const t of scar.tierSprites) expect(hybrid.has(t), `${stageId} scar ${t}`).toBe(true);
          }
          for (const part of spec!.parts) {
            expect(hybrid.has(part.liveSpriteId), `${stageId} part live ${part.liveSpriteId}`).toBe(true);
            expect(hybrid.has(part.wreckedSpriteId), `${stageId} part wrecked ${part.wreckedSpriteId}`).toBe(true);
          }
          for (const c of spec!.cores) {
            expect(hybrid.has(c.lockedSpriteId), `${stageId} core locked`).toBe(true);
            expect(hybrid.has(c.baySpriteId), `${stageId} core bay`).toBe(true);
            expect(hybrid.has(c.exposedSpriteId), `${stageId} core exposed`).toBe(true);
            if (c.shutter) {
              expect(hybrid.has(c.shutter.leftSpriteId), `${stageId} shutter L`).toBe(true);
              expect(hybrid.has(c.shutter.rightSpriteId), `${stageId} shutter R`).toBe(true);
            }
          }
        }

        hybrid.unmountSectorPack();
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('registers all 9 unique Classic BossVisualSpecs with distinct hulls (zero reuse of Core S1–S6) and exact canonical part IDs, offsets & CLASSIC_BOSSES parity', () => {
    const coreHulls = new Set<SpriteId>([
      BOSS_S1_VISUAL_SPEC.hullSpriteId,
      BOSS_S2_VISUAL_SPEC.hullSpriteId,
      BOSS_S3_VISUAL_SPEC.hullSpriteId,
      BOSS_S4_VISUAL_SPEC.hullSpriteId,
      BOSS_S5_VISUAL_SPEC.hullSpriteId,
      BOSS_S6_VISUAL_SPEC.hullSpriteId,
    ]);
    const classicHulls = new Set<SpriteId>();

    for (const contract of CANONICAL_CLASSIC_BOSSES) {
      const spec = getBossVisualSpec(contract.bossId);
      expect(spec, `${contract.bossId} registered`).not.toBeNull();
      expect(getBossVisualSpecForSector(contract.sectorId), `${contract.sectorId} lookup`).toBe(spec);
      expect(spec!.sectorId).toBe(contract.sectorId);
      expect(spec!.layer).toBe(contract.layer);

      // Distinct hullSpriteId — zero reuse of Core S1–S6 hulls or sibling Classic hulls!
      expect(coreHulls.has(spec!.hullSpriteId), `${contract.bossId} must not reuse Core hull`).toBe(false);
      expect(classicHulls.has(spec!.hullSpriteId), `${contract.bossId} unique Classic hull`).toBe(false);
      classicHulls.add(spec!.hullSpriteId);

      // Hull native 2× dimensions match canonical logical × 2 contract
      const hSize = spriteSize(spec!.hullSpriteId);
      expect([hSize.width, hSize.height], `${contract.bossId} hull 2× size`).toEqual([...contract.hullSize2x]);
      expect(spritePixelScale(spec!.hullSpriteId)).toBe(2);
      expect(spriteLayer(spec!.hullSpriteId)).toBe(contract.layer === 'air' ? 'L3_AirUnits' : 'L2_GroundUnits');

      // Core contract check
      expect(spec!.cores).toHaveLength(1);
      expect(spec!.cores[0]!.corePartId).toBe(contract.core.id);
      expect(spec!.cores[0]!.offsetX).toBe(contract.core.offsetX);
      expect(spec!.cores[0]!.offsetY).toBe(contract.core.offsetY);

      // Parts contract check (exact IDs & logical offsets)
      expect(spec!.parts.map((p) => ({ id: p.partId, offsetX: p.offsetX, offsetY: p.offsetY }))).toEqual(
        contract.parts,
      );

      // Parity against `CLASSIC_BOSSES[id]` in `src/content/classic/classicBosses.ts`
      const bossDef = CLASSIC_BOSSES[contract.bossId];
      expect(bossDef, `CLASSIC_BOSSES[${contract.bossId}]`).toBeDefined();
      expect(bossDef.layer, `${contract.bossId} layer parity`).toBe(spec!.layer);
      const defPartMap = new Map(bossDef.parts.map((p) => [p.id, p]));
      expect(defPartMap.has(spec!.cores[0]!.corePartId as BossPartId), `${contract.bossId} core in CLASSIC_BOSSES`).toBe(true);

      // When Seat 3's full multi-part Classic boss defs are merged (parts.length > 1), verify strict 1:1 parity!
      if (bossDef.parts.length > 1) {
        for (const p of spec!.parts) {
          const defPart = defPartMap.get(p.partId as BossPartId);
          expect(defPart, `${contract.bossId}: ${p.partId} in CLASSIC_BOSSES.parts`).toBeDefined();
          expect(defPart!.offsetXFx / FX_SCALE, `${p.partId} offsetX`).toBe(p.offsetX);
          expect(defPart!.offsetYFx / FX_SCALE, `${p.partId} offsetY`).toBe(p.offsetY);
        }
        const defCore = defPartMap.get(spec!.cores[0]!.corePartId as BossPartId)!;
        expect(defCore.offsetXFx / FX_SCALE, `${contract.core.id} offsetX`).toBe(contract.core.offsetX);
        expect(defCore.offsetYFx / FX_SCALE, `${contract.core.id} offsetY`).toBe(contract.core.offsetY);
      }
    }
    expect(classicHulls.size).toBe(9);
  });

  it('bakes Stage 1 Heavy Olive Super-Tank (112×128 + husk) and every Classic boss sprite deterministically with normals, emissives & tonal depth', () => {
    const allClassic = bakeAllClassicBossSprites2x({ includeNormals: true });
    expect(allClassic.size).toBe(CLASSIC_BOSS_SPRITE_IDS.length);

    // Stage 1 Heavy Olive Super-Tank exact locked dimensions & layers
    const tank = allClassic.get('enemy_classic_heavy_tank')!;
    const tankHusk = allClassic.get('enemy_classic_heavy_tank_husk')!;
    expect([tank.width, tank.height, tank.layer, tank.pixelScale]).toEqual([112, 128, 'L2_GroundUnits', 2]);
    expect([tankHusk.width, tankHusk.height, tankHusk.layer, tankHusk.pixelScale]).toEqual([112, 128, 'L1_GroundFX', 2]);
    expect(tank.emissiveRgba).toBeDefined();
    expect(tankHusk.emissiveRgba).toBeDefined();

    // Extended `bakeProceduralSprites({ includeClassic: true })` & metadata helpers work for every Classic SpriteId
    const extended = bakeProceduralSprites({ includeNormals: false, includeClassic: true });
    const again = bakeAllClassicBossSprites2x({ includeNormals: true });
    for (const id of CLASSIC_BOSS_SPRITE_IDS) {
      const s = allClassic.get(id)!;
      expect(s, id).toBeDefined();
      expect(extended.has(id), `${id} in extended bakeProceduralSprites`).toBe(true);
      expect(spriteSize(id), `${id} spriteSize`).toEqual({ width: s.width, height: s.height });
      expect(spritePixelScale(id), `${id} spritePixelScale`).toBe(2);
      expect(spriteLayer(id), `${id} spriteLayer`).toBe(s.layer);
      expect(s.normalRgba, `${id} normalRgba`).toBeDefined();
      expect(Buffer.from(again.get(id)!.rgba).equals(Buffer.from(s.rgba)), `${id} deterministic`).toBe(true);

      const { opaque, steps, delta } = tonalDepth(s);
      expect(opaque, `${id} non-empty`).toBeGreaterThan(20);
      if (!id.includes('_wake_') && !id.includes('_thruster_')) {
        expect(steps, `${id} >= 4 brightness steps`).toBeGreaterThanOrEqual(4);
        expect(delta, `${id} >= 0.12 value delta`).toBeGreaterThanOrEqual(0.12);
      }
      if (id.includes('_core_bay') || id.includes('_core_exposed')) {
        expect(s.emissiveRgba, `${id} reactor emissive mask`).toBeDefined();
      }
    }
  });

  it('passes full 5-path Palette Law / CVD / High-Contrast audit with ZERO forbidden magenta pixels across EVERY Classic boss & mini-boss sprite', () => {
    const allClassic = [...bakeAllClassicBossSprites2x({ includeNormals: false }).values()] as unknown as RawBakedSprite[];
    expect(allClassic).toHaveLength(CLASSIC_BOSS_SPRITE_IDS.length);

    for (const [pathName, mat] of AUDIT_PATHS) {
      const bad: string[] = [];
      for (const s of allClassic) {
        let count = 0;
        let sample = '';
        for (let i = 0; i < s.rgba.length; i += 4) {
          const a = s.rgba[i + 3]!;
          if (a === 0) continue;
          const r0 = s.rgba[i]!;
          const g0 = s.rgba[i + 1]!;
          const b0 = s.rgba[i + 2]!;
          const [r, g, b] = mat ? applyColorMatrix(mat, r0, g0, b0, a) : [r0, g0, b0];
          if (isInForbiddenBulletBand(r, g, b)) {
            count++;
            if (!sample) {
              const pxIdx = i >> 2;
              const { h, s: sat, v } = rgbToHsv(r, g, b);
              sample = ` (${pxIdx % s.width},${Math.floor(pxIdx / s.width)}) raw=(${r0},${g0},${b0}) out=(${r},${g},${b}) H=${h.toFixed(1)} S=${sat.toFixed(2)} V=${v.toFixed(2)}`;
            }
          }
        }
        if (count > 0) bad.push(`${s.id}[${pathName}]: ${count}px${sample}`);
      }
      expect(bad, `forbidden magenta leaks under ${pathName}`).toEqual([]);
    }
  });
});

function makeTestWorld(sectorId: ClassicSectorId = 'classic_s1') {
  const loadout: ResolvedPilotLoadout = {
    ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    primaryEvolutionId: null,
    secondaryWeaponId: 'wpn_beam',
    secondaryEvolutionId: null,
    shieldCore: null,
    wingman: null,
    ordnance: null,
    avionics: null,
    weaponMasteryBps: 0,
    verticalDpsBonusBps: 0,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 2,
    startingBombs: 1,
    maxBombs: 2,
    moveSpeedFx: 560,
    focusSpeedFx: 280,
    swapRampTicks: 24,
    avionicsCooldownTicks: 600,
    bombBossDamageCapSub: 60_000,
    empBulletCap: 50,
    shatterLockoutTicks: 180,
    flags: 0,
  };
  return createWorldState({
    contentHash: 1,
    runSeed: 9001,
    mode: 'solo',
    sectorId,
    sectorIndex: CLASSIC_STAGE_IDS.indexOf(sectorId),
    loadouts: [loadout, null],
    startWeaponLevel: 2,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
}

describe('Council Remediation Seat 0 — Classic Pack Completeness, Font, ArmorGroup, Tracking, Husks & Polish', () => {
  it('P1-1: EVERY enemy spawned across ALL 10 Classic stages resolves with ZERO fallbacks, ZERO missing split-turrets, ZERO missing husks, and <= 3,407,872 B sector VRAM', () => {
    const core = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      for (const stageId of CLASSIC_STAGE_IDS) {
        const classicSectors = CONTENT_REGISTRY.classicSectors;
        expect(classicSectors, 'CONTENT_REGISTRY.classicSectors').toBeDefined();
        const sector = classicSectors![stageId];
        expect(sector, `${stageId} sector def`).toBeDefined();

        const pack = bakeSectorPack(stageId, { includeNormals: false });
        hybrid.mountSectorPack(stageId, pack);
        expect(hybrid.sectorVramBytes, `${stageId} sector VRAM <= 3,407,872 B`).toBeLessThanOrEqual(
          SECTOR_VRAM_CAP_BYTES,
        );
        expect(hybrid.coreVramBytes + hybrid.sectorVramBytes, `${stageId} total atlas VRAM <= 10 MB`).toBeLessThanOrEqual(
          10 * 1024 * 1024,
        );

        // Gather every EnemyId emitted by stage segments AND boss summons/spawnEvents
        const spawnedIds = new Set<EnemyId>();
        for (const seg of sector.segments) {
          if (seg.kind === 'scroll_map' || seg.kind === 'fixed_set_piece') {
            for (const ev of seg.events) {
              spawnedIds.add(ev.enemyId);
              if ('linkedTurrets' in ev && ev.linkedTurrets && ev.linkedTurrets.length > 0) {
                spawnedIds.add('enemy_heavy_turret');
              }
            }
          } else if (seg.kind === 'elastic_transit') {
            for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
              for (const variant of sw.variants) {
                for (const ev of variant.events) spawnedIds.add(ev.enemyId);
              }
            }
          }
        }
        if (sector.bossId !== null) {
          const bossDef = CONTENT_REGISTRY.bosses[sector.bossId];
          expect(bossDef, `${stageId} bossDef ${sector.bossId}`).toBeDefined();
          for (const ph of bossDef.phases) {
            for (const ev of ph.spawnEvents) spawnedIds.add(ev.enemyId);
            for (const sum of ph.summons ?? []) spawnedIds.add(sum.enemyId);
          }
        }
        expect(spawnedIds.size, `${stageId} has spawned enemies`).toBeGreaterThan(0);

        for (const enemyId of spawnedIds) {
          const enemyDef = CONTENT_REGISTRY.enemies[enemyId];
          expect(enemyDef, `${stageId}: enemy def ${enemyId}`).toBeDefined();
          const ground = enemyDef.layer === 'ground';
          const primarySprite = ENEMY_SPRITES[enemyId];
          expect(primarySprite, `${stageId}: ENEMY_SPRITES[${enemyId}]`).toBeDefined();

          // ZERO fallback allowed!
          expect(hybrid.has(primarySprite!), `${stageId}: atlas has ${primarySprite} for ${enemyId}`).toBe(true);
          expect(
            resolveAvailableEnemySprite(hybrid, primarySprite!, enemyId, ground),
            `${stageId}: zero fallback for ${enemyId}`,
          ).toBe(primarySprite);

          // Multi-frame / multi-pose enemies must have ALL animation/pose frames present
          if (enemyId === 'enemy_infantry_squad') {
            expect(hybrid.has('enemy_infantry'), `${stageId}: enemy_infantry`).toBe(true);
            expect(hybrid.has('enemy_infantry_1'), `${stageId}: enemy_infantry_1`).toBe(true);
          } else if (enemyId === 'enemy_desert_shutter_bunker') {
            for (const pose of ['enemy_desert_bunker_closed', 'enemy_desert_bunker_half', 'enemy_desert_bunker_open'] as const) {
              expect(hybrid.has(pose), `${stageId}: ${pose}`).toBe(true);
            }
          } else if (enemyId === 'enemy_shutter_bunker') {
            for (const pose of ['enemy_bunker_closed', 'enemy_bunker_half', 'enemy_bunker_open'] as const) {
              expect(hybrid.has(pose), `${stageId}: ${pose}`).toBe(true);
            }
          }

          // Split turret sprite must be present whenever ENEMY_SPLIT_TURRETS declares one
          const splitTurret = ENEMY_SPLIT_TURRETS[enemyId];
          if (splitTurret) {
            expect(hybrid.has(splitTurret.id), `${stageId}: split turret ${splitTurret.id} for ${enemyId}`).toBe(true);
          }

          // Ground husk sprite must be present whenever huskKindForEnemyId returns an active husk
          const husk = huskKindForEnemyId(enemyId);
          if (husk !== 'none') {
            expect(hybrid.has(husk), `${stageId}: ground husk ${husk} for ${enemyId}`).toBe(true);
          }
        }

        hybrid.unmountSectorPack();
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('P1-3: pixelFont defines "&" and EVERY non-space character in CLASSIC_STAGE_META, arcadeBanners titles/kickers, and BOSS_BANNER_SUBTITLES (zero blank holes)', () => {
    expect(hasGlyph('&')).toBe(true);
    const ampRaster = rasterizeText('&', 0xffffff, 0x000000, 1);
    let ampInkPx = 0;
    for (let i = 0; i < ampRaster.rgba.length; i += 4) {
      if (ampRaster.rgba[i] === 255 && ampRaster.rgba[i + 1] === 255 && ampRaster.rgba[i + 2] === 255) ampInkPx++;
    }
    expect(ampInkPx).toBeGreaterThanOrEqual(12);

    const classicSectors = CONTENT_REGISTRY.classicSectors!;
    const stringsToAudit: readonly (readonly [string, string])[] = [
      ...CLASSIC_STAGE_META.map((m) => [`CLASSIC_STAGE_META[${m.sectorId}].displayName`, m.displayName] as const),
      ...CLASSIC_STAGE_IDS.flatMap((id) => {
        const s = classicSectors[id];
        return [
          [`classicSectors[${id}].displayName`, s.displayName ?? ''] as const,
          [`classicSectors[${id}].actLabel`, s.actLabel ?? ''] as const,
        ];
      }),
      ...Object.entries(SECTOR_BANNER_META).flatMap(([id, meta]) => [
        [`SECTOR_BANNER_META[${id}].kicker`, meta.kicker] as const,
        [`SECTOR_BANNER_META[${id}].title`, meta.title] as const,
        [`SECTOR_BANNER_META[${id}].clearTitle`, meta.clearTitle] as const,
      ]),
      ...Object.entries(BOSS_BANNER_SUBTITLES).map(([id, sub]) => [`BOSS_BANNER_SUBTITLES[${id}]`, sub] as const),
      ['clear_no_boss', 'AREA SECURED'] as const,
      ['clear_boss', 'TARGET DESTROYED'] as const,
      ['clear_timeout', 'TIME UP // TARGET ESCAPED'] as const,
      ['clear_bonus', 'FULL DISMANTLE! + NO-HIT BONUS'] as const,
      ['warning_kicker', 'WARNING! WARNING! WARNING!'] as const,
      ['miniboss', 'CAUTION // ELITE UNIT'] as const,
    ];

    const missing: string[] = [];
    for (const [label, text] of stringsToAudit) {
      for (const ch of text) {
        if (ch === ' ') continue;
        if (!hasGlyph(ch)) {
          missing.push(`${label}: '${ch}' in "${text}"`);
          continue;
        }
        const r = rasterizeText(ch, 0xffffff, 0x000000, 1);
        let ink = 0;
        for (let i = 0; i < r.rgba.length; i += 4) {
          if (r.rgba[i] === 255 && r.rgba[i + 1] === 255 && r.rgba[i + 2] === 255) ink++;
        }
        if (ink === 0) missing.push(`${label}: blank glyph '${ch}' in "${text}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('P1-4: matches armorGroup on C3 hatch & C10 quad (=1) and opens single-core shutter in livingWorld.ts as soon as armorGroup 0 parts die while armorGroup 1 stays alive', () => {
    const c3Hatch = BOSS_C3_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c3_battleship_hatch')!;
    const c10Quad = BOSS_C10_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c10_mega_fortress_quad')!;
    const c9EscortR = BOSS_C9_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c9_hovercraft_trio_escort_r')!;
    expect(c3Hatch.armorGroup).toBe(1);
    expect(c10Quad.armorGroup).toBe(1);
    expect(c9EscortR.armorGroup).toBe(0);

    // Exact armorGroup parity against CLASSIC_BOSSES for EVERY part & core across ALL 9 Classic bosses
    for (const bossDef of Object.values(CLASSIC_BOSSES)) {
      const visualSpec = getBossVisualSpec(bossDef.id)!;
      for (const coreSpec of visualSpec.cores) {
        const simCore = bossDef.parts.find((p) => p.id === coreSpec.corePartId)!;
        expect(coreSpec.armorGroup, `${bossDef.id} core ${coreSpec.corePartId} armorGroup`).toBe(simCore.armorGroup);
      }
      for (const partSpec of visualSpec.parts) {
        const simPart = bossDef.parts.find((p) => p.id === partSpec.partId)!;
        expect(partSpec.armorGroup, `${bossDef.id} part ${partSpec.partId} armorGroup`).toBe(simPart.armorGroup);
      }
    }

    // Verify single-core shutter opening on BOTH C3 Battleship and C10 Mega-Fortress while armorGroup 1 remains alive
    for (const [sectorId, spec] of [
      ['classic_s3', BOSS_C3_VISUAL_SPEC],
      ['classic_s10', BOSS_C10_VISUAL_SPEC],
    ] as const) {
      const world = makeTestWorld(sectorId);
      world.tick = 1;
      world.boss.active = true;
      world.boss.bossId = spec.bossId as typeof world.boss.bossId;
      world.boss.x = 135 * FX_SCALE;
      world.boss.y = 96 * FX_SCALE;
      world.boss.coreHpSub = 500_000;
      world.boss.coreMaxHpSub = 500_000;
      world.boss.totalHardpoints = spec.parts.length;
      world.boss.destroyedHardpoints = 0;

      const coreIdx = allocBossEnemy(world);
      const coreSlot = world.pools.enemies[coreIdx]!;
      coreSlot.bossPartId = spec.cores[0]!.corePartId as typeof coreSlot.bossPartId;
      coreSlot.x = world.boss.x + spec.cores[0]!.offsetX * FX_SCALE;
      coreSlot.y = world.boss.y + spec.cores[0]!.offsetY * FX_SCALE;
      coreSlot.hpSub = 500_000;
      coreSlot.maxHpSub = 500_000;
      world.boss.coreUid = coreSlot.uid;

      const group0Indices: number[] = [];
      for (const p of spec.parts) {
        const idx = allocBossEnemy(world);
        const slot = world.pools.enemies[idx]!;
        slot.bossPartId = p.partId as typeof slot.bossPartId;
        slot.x = world.boss.x + p.offsetX * FX_SCALE;
        slot.y = world.boss.y + p.offsetY * FX_SCALE;
        slot.hpSub = 60_000;
        slot.maxHpSub = 60_000;
        if (p.armorGroup === 0) group0Indices.push(idx);
      }

      const vfx = new VfxSystem(world.runSeed);
      vfx.observeWorld(world);
      expect(vfx.living.boss.cores[0]!.armorBroken, `${spec.bossId} sealed initially`).toBe(false);
      expect(vfx.living.boss.shutterOpenT, `${spec.bossId} shutter closed initially`).toBe(0);

      // Destroy ONLY armorGroup: 0 parts — leave the armorGroup: 1 hatch/quad ALIVE!
      for (const idx of group0Indices) freeSlot(world.pools.enemies, idx);
      world.boss.destroyedHardpoints = group0Indices.length; // 4 < 5 (globalArmorBroken is FALSE!)
      world.tick = 2;
      vfx.observeWorld(world);

      expect(vfx.living.boss.cores[0]!.armorBroken, `${spec.bossId} core opens with group 1 alive`).toBe(true);
      expect(vfx.living.boss.armorBroken, `${spec.bossId} top-level armorBroken`).toBe(true);
      for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS; t++) vfx.step();
      expect(vfx.living.boss.shutterOpenT, `${spec.bossId} shutter fully open`).toBe(1);
    }
  });

  it('P1-5 & P1-2 (render): tracks live boss-relative coordinates for sliding pod telegraphs, orbiting core sprite & core dynamic light', () => {
    // 1. Stage 5 sliding pod telegraph MUST track live ±54 px pod position, not static ±28 px!
    const r5 = new PixiRenderer({ latencyMarker: false });
    try {
      r5.mountRuntimeResources({ initialSectorId: 'classic_s5' });
      const priv5 = r5 as unknown as {
        shipDrawn: [boolean, boolean];
        telegraphGraphics: { circle(x: number, y: number, r: number): unknown };
        drawTelegraphs(w: ReturnType<typeof makeTestWorld>, alpha: number): void;
      };

      const w5 = makeTestWorld('classic_s5');
      w5.tick = 120;
      w5.players[0]!.x = 135 * FX_SCALE;
      w5.players[0]!.y = 280 * FX_SCALE;
      w5.boss.active = true;
      w5.boss.bossId = 'boss_c5_hover_tank';
      w5.boss.x = 135 * FX_SCALE;
      w5.boss.y = 90 * FX_SCALE;
      w5.boss.entryRemainingTicks = 0;
      w5.boss.attackTimers = [99];

      const podIdx = allocBossEnemy(w5);
      const podSlot = w5.pools.enemies[podIdx]!;
      podSlot.bossPartId = 'boss_c5_hover_tank_pod_l';
      podSlot.layer = 'ground';
      podSlot.x = (135 - 54) * FX_SCALE; // peak lateral extension!
      podSlot.y = (90 + 4) * FX_SCALE;
      podSlot.hpSub = 100_000;
      podSlot.maxHpSub = 100_000;
      podSlot.attackTimers = [6]; // inside TELEGRAPH_WINDOW_TICKS

      priv5.shipDrawn = [true, false];
      const circleCenters: [number, number][] = [];
      const origCircle = priv5.telegraphGraphics.circle.bind(priv5.telegraphGraphics);
      const circleSpy = vi.spyOn(priv5.telegraphGraphics, 'circle').mockImplementation((x: number, y: number, r: number) => {
        circleCenters.push([x, y]);
        return origCircle(x, y, r);
      });
      priv5.drawTelegraphs(w5, 1);
      circleSpy.mockRestore();

      const expectedPodX = (135 - 54) * RENDER_SCALE;
      const expectedPodY = (90 + 4) * RENDER_SCALE;
      const staticPodX = (135 - 28) * RENDER_SCALE;
      expect(circleCenters.some(([cx, cy]) => cx === expectedPodX && cy === expectedPodY)).toBe(true);
      expect(circleCenters.some(([cx]) => cx === staticPodX)).toBe(false);
    } finally {
      r5.dispose();
    }

    // 2. Stage 9 orbiting core sprite (`drawBoss`) AND core dynamic light (`packDynamicLights`) track live core slot!
    const r9 = new PixiRenderer({ latencyMarker: false });
    try {
      r9.mountRuntimeResources({ initialSectorId: 'classic_s9' });
      const priv9 = r9 as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        bossPool: { readonly used: number; readonly sprites: readonly { position: { x: number; y: number } }[] };
        contactShadowPool: { begin(): void; end(): void };
        drawBoss(w: ReturnType<typeof makeTestWorld>, alpha: number, atlas: unknown): void;
      };

      const w9 = makeTestWorld('classic_s9');
      w9.tick = 150;
      w9.boss.active = true;
      w9.boss.bossId = 'boss_c9_hovercraft_trio';
      w9.boss.x = 135 * FX_SCALE;
      w9.boss.y = 92 * FX_SCALE;
      w9.boss.totalHardpoints = 4;
      w9.boss.destroyedHardpoints = 4;
      w9.boss.coreHpSub = 500_000;
      w9.boss.coreMaxHpSub = 500_000;

      const coreIdx = allocBossEnemy(w9);
      const coreSlot = w9.pools.enemies[coreIdx]!;
      coreSlot.bossPartId = 'boss_c9_hovercraft_trio_core';
      coreSlot.layer = 'ground';
      coreSlot.x = (135 + 18) * FX_SCALE; // orbited +18 px X, -7 px Y from boss center
      coreSlot.y = (92 - 7) * FX_SCALE;
      coreSlot.hpSub = 500_000;
      coreSlot.maxHpSub = 500_000;
      w9.boss.coreUid = coreSlot.uid;

      const lightBuf = new SharedLightBuffer();
      const lightCount = packDynamicLights(lightBuf, {
        world: w9,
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
      expect(lightCount).toBe(1);
      expect(lightBuf.posRad[0]).toBe((135 + 18) * RENDER_SCALE);
      expect(lightBuf.posRad[1]).toBe((92 - 7) * RENDER_SCALE);

      // Verify drawBoss renders the core sprite at the live orbited coordinates
      r9.vfx.observeWorld(w9);
      priv9.contactShadowPool.begin();
      priv9.drawBoss(w9, 1, priv9.atlas);
      priv9.contactShadowPool.end();
      const coreDrawn = priv9.bossPool.sprites
        .slice(0, priv9.bossPool.used)
        .some((s) => s.position.x === (135 + 18) * RENDER_SCALE && s.position.y === (92 - 7) * RENDER_SCALE);
      expect(coreDrawn).toBe(true);

      // When core slot is dead/absent, packDynamicLights falls back cleanly to static coreSpec offset
      freeSlot(w9.pools.enemies, coreIdx);
      const fallbackCount = packDynamicLights(lightBuf, {
        world: w9,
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
      expect(fallbackCount).toBe(1);
      expect(lightBuf.posRad[0]).toBe((135 + BOSS_C9_VISUAL_SPEC.cores[0]!.offsetX) * RENDER_SCALE);
      expect(lightBuf.posRad[1]).toBe((92 + BOSS_C9_VISUAL_SPEC.cores[0]!.offsetY) * RENDER_SCALE);
    } finally {
      r9.dispose();
    }
  });

  it('P1-6: wires enemy_classic_heavy_tank_husk into livingWorld.ts and renders it in drawLivingGroundAftermath', () => {
    expect(huskKindForEnemyId('enemy_classic_heavy_tank')).toBe('enemy_classic_heavy_tank_husk');

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      const world = makeTestWorld('classic_s1');
      world.tick = 10;

      const idx = allocEnemy(world);
      const slot = world.pools.enemies[idx]!;
      slot.enemyId = 'enemy_classic_heavy_tank';
      slot.layer = 'ground';
      slot.path = 'rail';
      slot.x = 140 * FX_SCALE;
      slot.y = 120 * FX_SCALE;
      slot.vx = 0;
      slot.vy = 0;
      slot.hpSub = 100_000;
      slot.maxHpSub = 100_000;
      renderer.vfx.observeWorld(world);

      freeSlot(world.pools.enemies, idx);
      world.tick = 11;
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
      ev.xFx = 140 * FX_SCALE;
      ev.yFx = 120 * FX_SCALE;
      ev.kind = 'ground';
      ev.size = 'large';
      renderer.vfx.ingestEvents(world.events, world);

      const tankHusk = renderer.vfx.living.husks.find((h) => h.active && h.kind === 'enemy_classic_heavy_tank_husk');
      expect(tankHusk).toBeDefined();

      const priv = renderer as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        huskPool: { readonly used: number };
        drawLivingGroundAftermath(w: ReturnType<typeof makeTestWorld>, alpha: number, atlas: unknown): void;
      };
      priv.drawLivingGroundAftermath(world, 1, priv.atlas);
      expect(priv.huskPool.used).toBe(1);
    } finally {
      renderer.dispose();
    }
  });

  it('P1-7 & Seat 1 P1-2: activates Stage 1 no-end-boss Victory Dance fly-off and displays AREA SECURED clear banner', () => {
    const world = makeTestWorld('classic_s1');
    world.timeline.sectorClearInvuln = true;
    world.boss.bossId = null;
    world.boss.defeated = false;
    world.boss.timedOut = false;

    expect(isInBossVictoryGrace(world)).toBe(true);

    const dance = new VictoryDanceController();
    const banners = new ArcadeBannerSystem();

    // Phase A (age 24): AREA SECURED instead of TARGET DESTROYED
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 24;
    dance.observeWorld(world);
    banners.observeWorld(world);
    const phaseA = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(phaseA).not.toBeNull();
    expect(phaseA!.kind).toBe('sector_clear');
    expect(phaseA!.headline).toBe('AREA SECURED');

    // Phase B (age 101): STAGE 01 CLEAR + plane aligned in canonical formation
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 68;
    dance.observeWorld(world);
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 101;
    dance.observeWorld(world);
    banners.observeWorld(world);
    const [p0Align] = dance.sample(world, 0);
    expect(p0Align.overrideActive).toBe(true);
    expect(p0Align.phase).toBe('formation_align');
    const phaseB = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(phaseB).not.toBeNull();
    expect(phaseB!.headline).toBe('STAGE 01 CLEAR');

    // Mach climb off-screen at age 176 -> sky_breath
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 176;
    const [p0Exit] = dance.sample(world, 0);
    expect(p0Exit.phase).toBe('sky_breath');
    expect(p0Exit.visible).toBe(false);
  });

  it('P2-1, P2-4, P2-5: C8 carrier deck hatch shutter cue, C5 sliding pod zero-gap rail strut, and seamless H-flipped desert dunes', () => {
    // P2-1: BOSS_C8_VISUAL_SPEC turretShutterCue reports 'shuttered' & emits steam vents on Phase 1 hatch toggle
    expect(BOSS_C8_VISUAL_SPEC.turretShutterCue).toBeDefined();
    expect(resolveBossPartVisualState(BOSS_C8_VISUAL_SPEC, 'boss_c8_carrier_hatch_fl', 0, true, false)).toEqual({
      state: 'shuttered',
      tint: BOSS_C8_VISUAL_SPEC.turretShutterCue!.closedTint,
    });
    const w8 = makeTestWorld('classic_s8');
    w8.tick = 1;
    w8.boss.active = true;
    w8.boss.bossId = 'boss_c8_carrier';
    w8.boss.phaseIndex = 0;
    w8.boss.x = 135 * FX_SCALE;
    w8.boss.y = 96 * FX_SCALE;
    const hIdx = allocBossEnemy(w8);
    const hatch = w8.pools.enemies[hIdx]!;
    hatch.bossPartId = 'boss_c8_carrier_hatch_fl';
    hatch.hpSub = 50_000;
    hatch.maxHpSub = 50_000;
    hatch.shutterOpen = true;

    const vfx8 = new VfxSystem(w8.runSeed);
    vfx8.observeWorld(w8);
    expect(vfx8.living.boss.shutteredPartIds.has('boss_c8_carrier_hatch_fl')).toBe(false);
    hatch.shutterOpen = false;
    w8.tick = 2;
    vfx8.observeWorld(w8);
    expect(vfx8.living.boss.shutteredPartIds.has('boss_c8_carrier_hatch_fl')).toBe(true);
    expect(vfx8.steamArcs.some((a) => a.active && a.kind === 'steam_jet')).toBe(true);

    // P2-4: boss_c5_pod_l & boss_c5_pod_r inboard rail struts overlap hull crossbeam (±78 native 2× px) at peak ±54 logical px (±108 2× px)!
    const allClassic = bakeAllClassicBossSprites2x({ includeNormals: false });
    const c5Hull = allClassic.get('boss_c5_hull')!;
    const podL = allClassic.get('boss_c5_pod_l')!;
    const podR = allClassic.get('boss_c5_pod_r')!;
    const hullCenterX = c5Hull.width * 0.5;
    // Measure hull rail span at row y = 68 (inside rail beam y = 44..132)
    let hullMinX = c5Hull.width;
    let hullMaxX = -1;
    for (let x = 0; x < c5Hull.width; x++) {
      if (c5Hull.rgba[(68 * c5Hull.width + x) * 4 + 3]! > 0) {
        if (x < hullMinX) hullMinX = x;
        if (x > hullMaxX) hullMaxX = x;
      }
    }
    // Measure podL max opaque X & podR min opaque X along the upper rail strut row (y = 28)
    let podLMaxX = -1;
    for (let x = 0; x < podL.width; x++) {
      if (podL.rgba[(28 * podL.width + x) * 4 + 3]! > 0) podLMaxX = x;
    }
    let podRMinX = podR.width;
    for (let x = 0; x < podR.width; x++) {
      if (podR.rgba[(28 * podR.width + x) * 4 + 3]! > 0) {
        podRMinX = x;
        break;
      }
    }
    const peakOffset2x = 54 * RENDER_SCALE; // 108 native 2× px
    const podLInboardEdgeRel = -peakOffset2x + (podLMaxX - podL.width * podL.anchorX);
    const podRInboardEdgeRel = peakOffset2x + (podRMinX - podR.width * podR.anchorX);
    expect(podLInboardEdgeRel).toBeGreaterThanOrEqual(hullMinX - hullCenterX);
    expect(podRInboardEdgeRel).toBeLessThanOrEqual(hullMaxX - hullCenterX);

    // P2-5: Adjacent normal (12) + H-flipped (12 | 0x80) desert_sand tiles have continuous diagonal dune phase (zero harsh vertical seam!)
    const tilesNormal = new Uint8Array(TILEMAP_COLS * 4).fill(12);
    const tilesMixed = new Uint8Array(TILEMAP_COLS * 4).fill(12);
    for (let r = 0; r < 4; r++) tilesMixed[r * TILEMAP_COLS + 5] = 12 | TILE_FLIP_H_BIT;
    const theme = biomeForSector('classic_s6');
    const fNorm = new AuthoredTileTerrainField(
      'classic_s6',
      { cols: TILEMAP_COLS, rows: 4, tiles: tilesNormal, rowHeightPx: 16, biomeId: 'classic_s6' },
      theme,
    );
    const fMixed = new AuthoredTileTerrainField(
      'classic_s6',
      { cols: TILEMAP_COLS, rows: 4, tiles: tilesMixed, rowHeightPx: 16, biomeId: 'classic_s6' },
      theme,
    );
    const stripH = 32;
    const bufNorm = new Uint8ClampedArray(RENDER_W * stripH * 4);
    const bufMixed = new Uint8ClampedArray(RENDER_W * stripH * 4);
    fNorm.paintTerraceRows({ out: bufNorm, width: RENDER_W, bufferHeight: stripH, minWorldRow2x: 32, maxWorldRow2x: 63, theme });
    fMixed.paintTerraceRows({ out: bufMixed, width: RENDER_W, bufferHeight: stripH, minWorldRow2x: 32, maxWorldRow2x: 63, theme });

    // Compare average brightness jump across the col 4 | col 5 boundary (x = 5 * TILE_W_2X)
    const seamX = 5 * TILE_W_2X;
    let normBoundaryDelta = 0;
    let mixedBoundaryDelta = 0;
    for (let y = 0; y < stripH; y++) {
      const iL = (y * RENDER_W + seamX - 1) * 4;
      const iR = (y * RENDER_W + seamX) * 4;
      normBoundaryDelta += Math.abs(bufNorm[iR]! - bufNorm[iL]!);
      mixedBoundaryDelta += Math.abs(bufMixed[iR]! - bufMixed[iL]!);
    }
    // With continuous unflipped `lx`, the seam across normal|flipped stays just as smooth as normal|normal!
    expect(mixedBoundaryDelta / stripH).toBeLessThanOrEqual(normBoundaryDelta / stripH + 6);
  });
});
