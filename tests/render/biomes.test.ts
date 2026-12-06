import { describe, expect, it } from 'vitest';
import { AIRFRAME_HULLS } from '@content/airframeHulls';
import { RENDER_H, RENDER_SCALE, RENDER_TILE_SIZE, RENDER_W } from '@content/display';
import { BIOME_IDS, BIOME_THEMES, SECTOR_BIOME_MAP, biomeForSector, type BiomeSectorId } from '@render/biomes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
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

describe('Fire Sharker v0.3 Wave 0 — Display constants, Airframe hulls, 6-Biome & Living Palette Law', () => {
  it('locks 2× Hi-Bit render dimensions to exact multiples of the 270×360 sim space', () => {
    expect(RENDER_SCALE).toBe(2);
    expect(RENDER_W).toBe(PLAYFIELD_W * RENDER_SCALE);
    expect(RENDER_H).toBe(PLAYFIELD_H * RENDER_SCALE);
    expect(RENDER_TILE_SIZE).toBe(TILE_SIZE * RENDER_SCALE);
  });

  it('exports all 4 Hangar airframe hull definitions cleanly', () => {
    expect(Object.keys(AIRFRAME_HULLS).sort()).toEqual([
      'chassis_balanced',
      'chassis_gunship',
      'chassis_interceptor',
      'chassis_phantom',
    ]);
    for (const spec of Object.values(AIRFRAME_HULLS)) {
      expect(spec.half.length).toBeGreaterThanOrEqual(6);
      expect(spec.spars.length).toBeGreaterThanOrEqual(2);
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

    const expectedSectorKeys: readonly BiomeSectorId[] = [
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
    ];
    expect(Object.keys(SECTOR_BIOME_MAP).sort()).toEqual([...expectedSectorKeys].sort());
    for (const secId of expectedSectorKeys) {
      expect(BIOME_IDS).toContain(SECTOR_BIOME_MAP[secId]);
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
    for (const id of BIOME_IDS) {
      expect(BIOME_THEMES[id].deepBackdropParallaxRatio).toBeGreaterThan(0);
      expect(BIOME_THEMES[id].waterParallaxRatio).toBeGreaterThan(0);
    }
  });

  it('audits all 6 BiomeThemeDef palettes: S <= 0.45, V <= 0.48, 0 forbidden-band hits raw + all 4 CVD/HC matrices', () => {
    const violations: string[] = [];
    const matrices = [
      ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
      ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
    ];

    for (const biomeId of BIOME_IDS) {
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
});
