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
import { describe, expect, it } from 'vitest';
import { CLASSIC_BOSSES, type ClassicBossId } from '@content/classic/classicBosses';
import type { AltitudeLayer, BossPartId, ClassicSectorId } from '@content/types';
import { FX_SCALE } from '@sim/constants';
import {
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S3_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S5_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  getBossVisualSpec,
  getBossVisualSpecForSector,
} from '@render/bossVisuals';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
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
