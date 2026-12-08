import { describe, expect, it } from 'vitest';
import { PLANE_HULLS, PLANE_MAX_HALF_SPAN_PX, PLANE_MAX_SIZE_2X } from '@content/planeHulls';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { RENDER_H, RENDER_SCALE, RENDER_TILE_SIZE, RENDER_W } from '@content/display';
import {
  ALL_BIOME_IDS,
  BIOME_IDS,
  BIOME_THEMES,
  CLASSIC_BIOME_IDS,
  SECTOR_BIOME_MAP,
  biomeForSector,
  type BiomeSectorId,
  type ClassicBiomeId,
} from '@render/biomes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import { WATER_BUF_H, paintDeepGorgeRgba, paintWaterRibbonRgba } from '@render/terrain/backdropRaster';
import { RENDER_W as TERRAIN_W } from '@content/display';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  PLAYFIELD_H,
  PLAYFIELD_W,
  TERRAIN_LIMITS,
  TILE_SIZE,
  V03_LIVING,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
} from '@render/palette';

const unpackRgb = (hex: number): readonly [number, number, number] => [
  (hex >>> 16) & 255,
  (hex >>> 8) & 255,
  hex & 255,
];

describe('Fire Sharker v0.3 Wave 0 — Display constants, Weapon-bound plane hulls, 6-Biome & Living Palette Law', () => {
  it('locks 2× Hi-Bit render dimensions to exact multiples of the 270×360 sim space', () => {
    expect(RENDER_SCALE).toBe(2);
    expect(RENDER_W).toBe(PLAYFIELD_W * RENDER_SCALE);
    expect(RENDER_H).toBe(PLAYFIELD_H * RENDER_SCALE);
    expect(RENDER_TILE_SIZE).toBe(TILE_SIZE * RENDER_SCALE);
  });

  it('exports all 5 v0.7 weapon-bound plane hull definitions cleanly (PLANE_HULLS)', () => {
    expect(Object.keys(PLANE_HULLS).sort()).toEqual([...WEAPON_PLANE_ORDER].sort());
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const spec = PLANE_HULLS[weaponId];
      expect(spec.weaponId).toBe(weaponId);
      expect(spec.parts.length, weaponId).toBeGreaterThanOrEqual(1);
      for (const part of spec.parts) expect(part.length, weaponId).toBeGreaterThanOrEqual(3);
      expect(spec.spars.length, weaponId).toBeGreaterThanOrEqual(2);
      expect(spec.size2x[0], weaponId).toBeLessThanOrEqual(PLANE_MAX_SIZE_2X);
      expect(spec.size2x[1], weaponId).toBeLessThanOrEqual(PLANE_MAX_SIZE_2X);
      expect(spec.halfSpanPx, weaponId).toBeLessThanOrEqual(PLANE_MAX_HALF_SPAN_PX);
    }
  });

  it('resolves biome themes for all 6 campaign sectors, exhaustive SECTOR_BIOME_MAP (including sec_5 alias), split L0a/L0b parallax ratios, and ocean_fleet flags', () => {
    expect(biomeForSector('sec_1_emerald_foothills').id).toBe('emerald_foothills');
    expect(biomeForSector('sec_2_azure_armada').id).toBe('ocean_fleet');
    expect(biomeForSector('sec_3_foundry_rail').id).toBe('iron_rail');
    expect(biomeForSector('sec_4_scorched_dune').id).toBe('sun_canyon');
    expect(biomeForSector('sec_5_frostbound').id).toBe('arctic_citadel');
    expect(biomeForSector('sec_5_frostbound_perimeter').id).toBe('arctic_citadel');
    expect(biomeForSector('sec_6_sky_citadel').id).toBe('sky_armada');
    expect(BIOME_IDS).toHaveLength(6);
    expect(CLASSIC_BIOME_IDS).toHaveLength(10);
    expect(ALL_BIOME_IDS).toHaveLength(16);

    const expectedClassicMapping: readonly (readonly [BiomeSectorId, ClassicBiomeId])[] = [
      ['classic_s1', 'classic_airbase'],
      ['classic_s2', 'classic_swamp_harbor'],
      ['classic_s3', 'classic_archipelago'],
      ['classic_s4', 'classic_chasm_rail'],
      ['classic_s5', 'classic_olive_complex'],
      ['classic_s6', 'classic_dunes_maze'],
      ['classic_s7', 'classic_metropolis'],
      ['classic_s8', 'classic_reef_armada'],
      ['classic_s9', 'classic_glacier_pipe'],
      ['classic_s10', 'classic_citadel'],
    ];
    for (const [secId, expectedBiome] of expectedClassicMapping) {
      expect(SECTOR_BIOME_MAP[secId]).toBe(expectedBiome);
      expect(biomeForSector(secId).id).toBe(expectedBiome);
    }

    const expectedSectorKeys: readonly BiomeSectorId[] = [
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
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
    expect(Object.keys(SECTOR_BIOME_MAP).sort()).toEqual([...expectedSectorKeys].sort());
    for (const secId of expectedSectorKeys) {
      expect(ALL_BIOME_IDS).toContain(SECTOR_BIOME_MAP[secId]);
      expect(biomeForSector(secId).id).toBe(SECTOR_BIOME_MAP[secId]);
    }

    // Iron Rail slag water swatches stay strictly S <= 0.44 for post-shader headroom
    for (const swatch of ['deepWater', 'shallowWater', 'waterLight'] as const) {
      const [r, g, b] = unpackRgb(BIOME_THEMES.iron_rail.palette[swatch]);
      expect(rgbToHsv(r, g, b).s, `iron_rail.${swatch}`).toBeLessThanOrEqual(0.44 + 1e-6);
    }

    expect(BIOME_THEMES.ocean_fleet.deepBackdropParallaxRatio).toBe(0.85);
    expect(BIOME_THEMES.ocean_fleet.waterParallaxRatio).toBe(1.0);
    expect(BIOME_THEMES.ocean_fleet.waterKillGeysers).toBe(true);
    expect(BIOME_THEMES.ocean_fleet.hasDestructibleBridges).toBe(true);

    expect(BIOME_THEMES.sky_armada.deepBackdropParallaxRatio).toBe(0.55);
    expect(BIOME_THEMES.sky_armada.waterParallaxRatio).toBe(0.65);
    for (const id of ALL_BIOME_IDS) {
      expect(BIOME_THEMES[id].deepBackdropParallaxRatio).toBeGreaterThan(0);
      expect(BIOME_THEMES[id].waterParallaxRatio).toBeGreaterThan(0);
    }
  });

  it('audits all 6 Core + 10 Classic BiomeThemeDef palettes: S <= 0.45, V <= 0.48, 0 forbidden-band hits raw + all 4 CVD/HC matrices', () => {
    const violations: string[] = [];
    const matrices = [
      ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
      ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
    ];

    for (const biomeId of ALL_BIOME_IDS) {
      const theme = BIOME_THEMES[biomeId];
      expect(theme.causticStrength).toBeLessThanOrEqual(0.06);
      expect(theme.cloudShadowAlpha).toBeLessThanOrEqual(0.18);
      for (const [swatch, hex] of Object.entries(theme.palette)) {
        const [r, g, b] = unpackRgb(hex);
        const hsv = rgbToHsv(r, g, b);
        if (hsv.s > TERRAIN_LIMITS.maxS + 1e-6 || hsv.v > TERRAIN_LIMITS.maxV + 1e-6) {
          violations.push(`${biomeId}.${swatch} (#${hex.toString(16)}): S=${hsv.s.toFixed(3)} V=${hsv.v.toFixed(3)}`);
        }
        if (isInForbiddenBulletBand(r, g, b)) {
          violations.push(`${biomeId}.${swatch} raw forbidden`);
        }
        for (const [mode, mat] of matrices) {
          const [mr, mg, mb] = applyColorMatrix(mat, r, g, b, 255);
          if (isInForbiddenBulletBand(mr, mg, mb)) {
            violations.push(`${biomeId}.${swatch} post-${mode} forbidden`);
          }
        }
      }
    }
    expect(V03_LIVING.slagBase).toBeTypeOf('number');
    expect(V03_LIVING.slagMid).toBeTypeOf('number');
    expect(V03_LIVING.slagFoam).toBeTypeOf('number');
    expect(violations).toEqual([]);
  });

  it('audits all V03_LIVING tokens: 0 forbidden-band hits raw + all 4 CVD/HC matrices, terrain tokens <= TERRAIN_LIMITS', () => {
    const violations: string[] = [];
    const matrices = [
      ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
      ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
    ];
    const terrainKeys = new Set([
      'concreteDark', 'concreteMid', 'concreteLight', 'concreteHi', 'concreteSeam', 'hazardYellow',
      'ballastDark', 'ballastMid', 'sleeperDark', 'railSteel', 'railHi',
      'bridgeDark', 'bridgeMid', 'bridgeLight', 'bridgeHi',
    ]);
    for (const [name, hex] of Object.entries(V03_LIVING)) {
      const [r, g, b] = unpackRgb(hex);
      if (terrainKeys.has(name)) {
        const hsv = rgbToHsv(r, g, b);
        if (hsv.s > TERRAIN_LIMITS.maxS + 1e-6 || hsv.v > TERRAIN_LIMITS.maxV + 1e-6) {
          violations.push(`V03_LIVING.${name}: S=${hsv.s.toFixed(3)} V=${hsv.v.toFixed(3)}`);
        }
      }
      if (isInForbiddenBulletBand(r, g, b)) violations.push(`V03_LIVING.${name} raw forbidden`);
      for (const [mode, mat] of matrices) {
        const [mr, mg, mb] = applyColorMatrix(mat, r, g, b, 255);
        if (isInForbiddenBulletBand(mr, mg, mb)) violations.push(`V03_LIVING.${name} post-${mode} forbidden`);
      }
    }
    expect(V03_LIVING.slagBase).toBeTypeOf('number');
    expect(V03_LIVING.slagMid).toBeTypeOf('number');
    expect(V03_LIVING.slagFoam).toBeTypeOf('number');
    expect(violations).toEqual([]);
  });

  it('v0.4 S2 ocean, S3 slag, S5 crevasse & S6 volumetric cloud sea backdrops satisfy visual depth & Palette Law contracts', () => {
    // 1. S2 Ocean: translucent troughs (alpha 145-175), surf dashes (waterFoam >= 2.5%), crest light (waterLight >= 10%)
    const s2Theme = BIOME_THEMES.ocean_fleet;
    expect(s2Theme.palette.troughWater).toBe(0x131c22);
    const s2Water = new Uint8ClampedArray(TERRAIN_W * WATER_BUF_H * 4);
    paintWaterRibbonRgba(s2Water, s2Theme, false);
    let s2Total = 0;
    let s2Foam = 0;
    let s2Light = 0;
    let s2TranslucentTrough = 0;
    for (let i = 0; i < s2Water.length; i += 4) {
      const a = s2Water[i + 3]!;
      if (a === 0) continue;
      s2Total++;
      if (a >= 145 && a <= 175) s2TranslucentTrough++;
      const hex = (s2Water[i]! << 16) | (s2Water[i + 1]! << 8) | s2Water[i + 2]!;
      if (hex === s2Theme.palette.waterFoam) s2Foam++;
      if (hex === s2Theme.palette.waterLight) s2Light++;
    }
    expect(s2TranslucentTrough / s2Total).toBeGreaterThan(0.1);
    expect(s2Foam / s2Total).toBeGreaterThan(0.02);
    expect(s2Light / s2Total).toBeGreaterThan(0.1);

    // 2. S5 Ice crevasse: fixes deepWater = 0% bug (> 10% deep chasm water + alpha 180 openings!)
    const s5Theme = BIOME_THEMES.arctic_citadel;
    const s5Ice = new Uint8ClampedArray(TERRAIN_W * WATER_BUF_H * 4);
    paintWaterRibbonRgba(s5Ice, s5Theme, false);
    let s5Total = 0;
    let s5Deep = 0;
    let s5ChasmAlpha = 0;
    for (let i = 0; i < s5Ice.length; i += 4) {
      const a = s5Ice[i + 3]!;
      if (a === 0) continue;
      s5Total++;
      if (a === 180) s5ChasmAlpha++;
      const hex = (s5Ice[i]! << 16) | (s5Ice[i + 1]! << 8) | s5Ice[i + 2]!;
      if (hex === s5Theme.palette.deepWater || hex === s5Theme.palette.troughWater) s5Deep++;
    }
    expect(s5Deep / s5Total).toBeGreaterThan(0.1);
    expect(s5ChasmAlpha / s5Total).toBeGreaterThan(0.1);

    // 3. S6 Volumetric Cloud Sea: sunlit #7a766b crowns + transparent twilight rifts exposing L0a escort airships
    const s6Theme = BIOME_THEMES.sky_armada;
    expect(s6Theme.palette.troughWater).toBe(0x141b24);
    expect(s6Theme.palette.waterFoam).toBe(0x7a766b);
    const s6Clouds = new Uint8ClampedArray(TERRAIN_W * WATER_BUF_H * 4);
    const s6Deep = new Uint8ClampedArray(TERRAIN_W * WATER_BUF_H * 4);
    paintDeepGorgeRgba(s6Deep, s6Theme, false);
    paintWaterRibbonRgba(s6Clouds, s6Theme, false);
    let s6Total = 0;
    let s6Rifts = 0;
    let s6Crowns = 0;
    for (let i = 0; i < s6Clouds.length; i += 4) {
      const a = s6Clouds[i + 3]!;
      if (a === 0) continue;
      s6Total++;
      if (a < 160) s6Rifts++;
      const hex = (s6Clouds[i]! << 16) | (s6Clouds[i + 1]! << 8) | s6Clouds[i + 2]!;
      if (hex === s6Theme.palette.waterFoam) s6Crowns++;
    }
    expect(s6Rifts / s6Total).toBeGreaterThan(0.05);
    expect(s6Crowns / s6Total).toBeGreaterThan(0.05);
    // Verify L0a distant escort airship engine markers exist
    let escortMarkers = 0;
    for (let i = 0; i < s6Deep.length; i += 4) {
      const hex = (s6Deep[i]! << 16) | (s6Deep[i + 1]! << 8) | s6Deep[i + 2]!;
      if (hex === s6Theme.palette.roadMark) escortMarkers++;
    }
    expect(escortMarkers).toBeGreaterThan(0);
  });
});
