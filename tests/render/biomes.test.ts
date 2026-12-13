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
    expect(biomeForSector('sec_7_volcanic_caldera').id).toBe('volcanic_caldera');
    expect(biomeForSector('sec_8_tempest_trench').id).toBe('tempest_trench');
    expect(biomeForSector('sec_9_iron_bastion').id).toBe('iron_bastion');
    expect(biomeForSector('sec_10_apex_overlord').id).toBe('stratosphere_apex');
    expect(BIOME_IDS).toHaveLength(10);
    expect(CLASSIC_BIOME_IDS).toHaveLength(10);
    expect(ALL_BIOME_IDS).toHaveLength(20);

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
      'sec_7_volcanic_caldera',
      'sec_8_tempest_trench',
      'sec_9_iron_bastion',
      'sec_10_apex_overlord',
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

  it('audits all 6 Core + 10 Classic BiomeThemeDef palettes: v0.8 terrain law S <= 0.90, V <= 0.90, 0 forbidden-band hits raw + all 4 CVD/HC matrices', () => {
    const violations: string[] = [];
    const matrices = [
      ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
      ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
    ];

    for (const biomeId of ALL_BIOME_IDS) {
      const theme = BIOME_THEMES[biomeId];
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

  it('v0.8 probe biomes (plan §6 step 0.4) use the new headroom: cobalt seas S >= 0.65, sunlit sand V 0.70–0.88, ivory snow V >= 0.72, own foam', () => {
    const hsvOf = (hex: number) => rgbToHsv(...unpackRgb(hex));
    // Open sea: Core S2 + Classic deep-water stages. Deep cobalt/Prussian base, saturated ramp, visibly lighter foam.
    for (const id of ['ocean_fleet', 'classic_archipelago', 'classic_reef_armada'] as const) {
      const pal = BIOME_THEMES[id].palette;
      for (const sw of ['troughWater', 'deepWater', 'midWater', 'shallowWater', 'waterLight'] as const) {
        const hsv = hsvOf(pal[sw]!);
        expect(hsv.s, `${id}.${sw} S`).toBeGreaterThanOrEqual(0.65);
        expect(hsv.h, `${id}.${sw} H (cobalt/Prussian/turquoise)`).toBeGreaterThanOrEqual(180);
        expect(hsv.h, `${id}.${sw} H (cobalt/Prussian/turquoise)`).toBeLessThanOrEqual(225);
      }
      expect(hsvOf(pal.deepWater).v, `${id} deep base`).toBeLessThanOrEqual(0.55);
      expect(hsvOf(pal.waterFoam).v - hsvOf(pal.shallowWater).v, `${id} foam lighter than shallows`).toBeGreaterThanOrEqual(0.15);
      // Materials >= 0.2 V apart at mid-tone (open water vs decks/structures)
      expect(Math.abs(hsvOf(pal.midWater).v - hsvOf(pal.structMid).v), `${id} water vs struct`).toBeGreaterThanOrEqual(0.2);
    }
    // Classic S6 desert: sunlit sand body V 0.70–0.88 with a dark slip-face shadow step (baseDeep),
    // warm hue shift (shadow redder, highlights yellower)
    const dunes = BIOME_THEMES.classic_dunes_maze.palette;
    const sand = [dunes.baseDark, dunes.baseMid, dunes.baseLight, dunes.baseHi].map(hsvOf);
    for (const hsv of sand) {
      expect(hsv.v).toBeGreaterThanOrEqual(0.7);
      expect(hsv.v).toBeLessThanOrEqual(0.88);
    }
    const slipShadow = hsvOf(dunes.baseDeep);
    expect(sand[0]!.v - slipShadow.v, 'slip-face shadow >= 0.2 V below the sand').toBeGreaterThanOrEqual(0.2);
    expect(sand[3]!.h).toBeGreaterThan(slipShadow.h);
    expect(Math.abs(sand[1]!.v - hsvOf(dunes.structMid).v), 'sand vs walls').toBeGreaterThanOrEqual(0.2);
    // Core S5 arctic: ivory snow (V >= 0.72, near-neutral); its blue shadows are audited in terrainField.test.ts
    const arctic = BIOME_THEMES.arctic_citadel.palette;
    for (const sw of ['baseDeep', 'baseDark', 'baseMid', 'baseLight', 'baseHi'] as const) {
      expect(hsvOf(arctic[sw]).v, `arctic_citadel.${sw} V`).toBeGreaterThanOrEqual(0.72);
      expect(hsvOf(arctic[sw]).s, `arctic_citadel.${sw} S`).toBeLessThanOrEqual(0.1);
    }
    expect(Math.abs(hsvOf(arctic.baseMid).v - hsvOf(arctic.cliffMid).v), 'snow vs cliffs').toBeGreaterThanOrEqual(0.2);
    // Each probe owns its foam: distinct from each other and from every non-probe biome's foam
    const probes = ['ocean_fleet', 'classic_archipelago', 'classic_reef_armada', 'classic_dunes_maze', 'arctic_citadel'] as const;
    const probeFoams = probes.map((id) => BIOME_THEMES[id].palette.waterFoam);
    expect(new Set(probeFoams).size).toBe(probes.length);
    for (const id of ALL_BIOME_IDS) {
      if ((probes as readonly string[]).includes(id)) continue;
      expect(probeFoams, `${id} foam not shared with a probe`).not.toContain(BIOME_THEMES[id].palette.waterFoam);
    }
  });
});

describe('flight atmosphere', () => {
  it('uses regional Classic accents and keeps every stage on a known pass', async () => {
    const { AIR_ACCENT, ALL_BIOME_IDS, biomeForSector } = await import('@render/biomes');
    expect(Object.keys(AIR_ACCENT).sort()).toEqual([...ALL_BIOME_IDS].sort());
    expect(AIR_ACCENT[biomeForSector('classic_s6').id]).toBe('dust');
    expect(AIR_ACCENT[biomeForSector('classic_s8').id]).toBe('spray');
    expect(AIR_ACCENT[biomeForSector('classic_s9').id]).toBe('snow');
  });

  it('eases the S5 deck and S6 cloud backgrounds down only during the boss entrance', async () => {
    const { bossBackdropTint } = await import('@render/biomes');
    for (const id of ['arctic_citadel', 'sky_armada'] as const) {
      expect(bossBackdropTint(id, 90)).toBe(0xffffff);
      expect(bossBackdropTint(id, 30)).toBeGreaterThan(bossBackdropTint(id, 0));
      expect(bossBackdropTint(id, 0)).toBeGreaterThanOrEqual(0xbfbfbf);
    }
    expect(bossBackdropTint('ocean_fleet', 0)).toBe(0xffffff);
  });
});
