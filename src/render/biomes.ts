/**
 * Fire Sharker v0.3 — 6-Sector BiomeThemeDef registry (Approach E).
 *
 * Pure data + lookup (zero PixiJS, zero DOM — safe for headless Vitest).
 * Every palette swatch across all 6 biomes is audited by `tests/render/biomes.test.ts`
 * against:
 *  - `S <= 0.45`, `V <= 0.48` (strict figure-ground value compression)
 *  - `0` forbidden-band (`H 275°–345°, S > 0.25, V > 0.30`) hits raw AND across all
 *    4 accessibility ColorMatrix transforms (`deuteranopia`, `protanopia`,
 *    `tritanopia`, `high_contrast`).
 */
import type { ClassicSectorId, SectorId } from '@content/types';

export type BiomeId =
  | 'emerald_foothills' // Sector 1: Emerald Foothills
  | 'ocean_fleet'       // Sector 2: Azure Armada
  | 'iron_rail'         // Sector 3: Foundry Rail Corridor
  | 'sun_canyon'        // Sector 4: Scorched Dune Bastion
  | 'arctic_citadel'    // Sector 5: Frostbound Perimeter
  | 'sky_armada';       // Sector 6: Sky Citadel "Otakebi"

export type WaterShaderMode = 'river' | 'ocean' | 'slag' | 'oasis' | 'ice' | 'cloud_sea';

export type WaterPlaneKind = 'sunken_gorge' | 'surface_ocean' | 'lava_trough' | 'sky_abyss';

export interface BiomePalette {
  // Primary ground ramp (L0c)
  readonly baseDeep: number;
  readonly baseDark: number;
  readonly baseMid: number;
  readonly baseLight: number;
  readonly baseHi: number;
  // Elevated canopy / islands / decks / snowdrifts (L0d)
  readonly canopyFloor: number;
  readonly canopyDeep: number;
  readonly canopyMid: number;
  readonly canopyTop: number;
  readonly canopyHi: number;
  readonly canopyTip: number;
  // Cliffs / ridges / breakwaters (L0c)
  readonly cliffDark: number;
  readonly cliffMid: number;
  readonly cliffLight: number;
  readonly cliffHi: number;
  // Road / rail / tarmac / deck lanes (L0c)
  readonly roadDark: number;
  readonly roadMid: number;
  readonly roadLight: number;
  readonly roadMark: number;
  // Deep valley / water / slag / cloud abyss (L0a/L0b)
  readonly troughWater?: number;
  readonly deepWater: number;
  readonly midWater: number;
  readonly shallowWater: number;
  readonly waterLight: number;
  readonly waterFoam: number;
  // Bridges / piers / riveted structures (L0c/L0d)
  readonly structDark: number;
  readonly structMid: number;
  readonly structDeck: number;
  readonly structHi: number;
  readonly accentRust: number;
  // Atmosphere shader tints (still audited against S/V & forbidden band)
  readonly hazeTint: number;
  readonly sunTint: number;
}

export interface BiomeThemeDef {
  readonly id: BiomeId;
  readonly sectorNumber: 1 | 2 | 3 | 4 | 5 | 6;
  readonly displayName: string;
  readonly palette: BiomePalette;
  readonly waterPlane: WaterPlaneKind;
  /** Whether destroying a ground unit over `'water'` spawns a water geyser instead of a crater. */
  readonly waterKillGeysers: boolean;
  /** Parallax speed ratio of L0a deep backdrop/gorge relative to 1.00× sim ground scroll. */
  readonly deepBackdropParallaxRatio: number;
  /** Parallax speed ratio of L0b water/abyss and `WaterFilter` relative to 1.00× sim ground scroll. */
  readonly waterParallaxRatio: number;
  readonly waterMode: WaterShaderMode;
  readonly waterCurrentSpeed: number;
  /** Strictly <= 0.06 so water caustics never compete with L6 bullets. */
  readonly causticStrength: number;
  /** Normalized top-left directional sunlight vector. */
  readonly sunDir: readonly [number, number];
  readonly sunStrength: number;
  readonly hazeAlpha: number;
  readonly cloudShadowAlpha: number;
  readonly hasRiverGorge: boolean;
  readonly hasRailCorridor: boolean;
  readonly hasDestructibleBridges: boolean;
}

export const BIOME_THEMES: Readonly<Record<BiomeId, BiomeThemeDef>> = {
  emerald_foothills: {
    id: 'emerald_foothills',
    sectorNumber: 1,
    displayName: 'Emerald Foothills',
    palette: {
      baseDeep: 0x222d1b,
      baseDark: 0x2b3a22,
      baseMid: 0x3d4f2e,
      baseLight: 0x51633b,
      baseHi: 0x667649,
      canopyFloor: 0x141d13,
      canopyDeep: 0x1d2b1b,
      canopyMid: 0x283d25,
      canopyTop: 0x365232,
      canopyHi: 0x4b6a41,
      canopyTip: 0x5f7a4f,
      cliffDark: 0x34342b,
      cliffMid: 0x4a4a3d,
      cliffLight: 0x5f5e4e,
      cliffHi: 0x76735f,
      roadDark: 0x25282a,
      roadMid: 0x34383a,
      roadLight: 0x43474a,
      roadMark: 0x7a7660,
      deepWater: 0x1b2c31,
      midWater: 0x23383d,
      shallowWater: 0x2c4549,
      waterLight: 0x3d5859,
      waterFoam: 0x687a78,
      structDark: 0x262924,
      structMid: 0x3a3e39,
      structDeck: 0x4b4f4a,
      structHi: 0x6e726b,
      accentRust: 0x574333,
      hazeTint: 0x24343b,
      sunTint: 0x786e56,
    },
    waterPlane: 'sunken_gorge',
    waterKillGeysers: true,
    deepBackdropParallaxRatio: 0.78,
    waterParallaxRatio: 0.78,
    waterMode: 'river',
    waterCurrentSpeed: 1.4,
    causticStrength: 0.055,
    sunDir: [-0.64, -0.77],
    sunStrength: 0.12,
    hazeAlpha: 0.09,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: true,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  ocean_fleet: {
    id: 'ocean_fleet',
    sectorNumber: 2,
    displayName: 'Azure Armada',
    palette: {
      baseDeep: 0x1c282e,
      baseDark: 0x25353d,
      baseMid: 0x30454f,
      baseLight: 0x3e5661,
      baseHi: 0x4f6872,
      canopyFloor: 0x16221b,
      canopyDeep: 0x203125,
      canopyMid: 0x2d4332,
      canopyTop: 0x3d543f,
      canopyHi: 0x4f674e,
      canopyTip: 0x61785e,
      cliffDark: 0x2c3234,
      cliffMid: 0x40484a,
      cliffLight: 0x565f60,
      cliffHi: 0x6c7574,
      roadDark: 0x272c30,
      roadMid: 0x363d42,
      roadLight: 0x475056,
      roadMark: 0x737976,
      troughWater: 0x131c22,
      deepWater: 0x1d2b34,
      midWater: 0x2a3f4c,
      shallowWater: 0x385764,
      waterLight: 0x456f79,
      waterFoam: 0x6d7a7a,
      structDark: 0x252b30,
      structMid: 0x39424a,
      structDeck: 0x4b555e,
      structHi: 0x67727a,
      accentRust: 0x5c4738,
      hazeTint: 0x22323c,
      sunTint: 0x767262,
    },
    waterPlane: 'surface_ocean',
    waterKillGeysers: true,
    deepBackdropParallaxRatio: 0.85,
    waterParallaxRatio: 1.0,
    waterMode: 'ocean',
    waterCurrentSpeed: 1.1,
    causticStrength: 0.05,
    sunDir: [-0.6, -0.8],
    sunStrength: 0.12,
    hazeAlpha: 0.1,
    cloudShadowAlpha: 0.16,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  iron_rail: {
    id: 'iron_rail',
    sectorNumber: 3,
    displayName: 'Foundry Rail Corridor',
    palette: {
      baseDeep: 0x242220,
      baseDark: 0x322e2a,
      baseMid: 0x433d36,
      baseLight: 0x564e44,
      baseHi: 0x6b6054,
      canopyFloor: 0x1b1a19,
      canopyDeep: 0x272523,
      canopyMid: 0x373430,
      canopyTop: 0x49443e,
      canopyHi: 0x5d564e,
      canopyTip: 0x70685e,
      cliffDark: 0x2c2927,
      cliffMid: 0x403b38,
      cliffLight: 0x56504b,
      cliffHi: 0x6e665f,
      roadDark: 0x202224,
      roadMid: 0x2e3134,
      roadLight: 0x3f4347,
      roadMark: 0x766c55,
      troughWater: 0x1a1716,
      deepWater: 0x221b18,
      midWater: 0x3b2c23,
      shallowWater: 0x4f3a2d,
      waterLight: 0x644939,
      waterFoam: 0x785a47,
      structDark: 0x25272a,
      structMid: 0x383c40,
      structDeck: 0x4c5157,
      structHi: 0x6b7178,
      accentRust: 0x664939,
      hazeTint: 0x2e2a26,
      sunTint: 0x786852,
    },
    waterPlane: 'lava_trough',
    waterKillGeysers: false,
    deepBackdropParallaxRatio: 0.8,
    waterParallaxRatio: 0.8,
    waterMode: 'slag',
    waterCurrentSpeed: 0.7,
    causticStrength: 0.045,
    sunDir: [-0.68, -0.73],
    sunStrength: 0.11,
    hazeAlpha: 0.08,
    cloudShadowAlpha: 0.14,
    hasRiverGorge: false,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  sun_canyon: {
    id: 'sun_canyon',
    sectorNumber: 4,
    displayName: 'Scorched Dune Bastion',
    palette: {
      baseDeep: 0x362c20,
      baseDark: 0x473a29,
      baseMid: 0x5a4a35,
      baseLight: 0x6d5a41,
      baseHi: 0x7a664b,
      canopyFloor: 0x2b251c,
      canopyDeep: 0x3b3224,
      canopyMid: 0x4c412e,
      canopyTop: 0x5e5139,
      canopyHi: 0x6f6045,
      canopyTip: 0x7a6b4f,
      cliffDark: 0x3a2b22,
      cliffMid: 0x503b2e,
      cliffLight: 0x664c3b,
      cliffHi: 0x785c48,
      roadDark: 0x332b24,
      roadMid: 0x463c32,
      roadLight: 0x5a4e42,
      roadMark: 0x7a705b,
      deepWater: 0x212c2b,
      midWater: 0x2c3c3a,
      shallowWater: 0x394d4a,
      waterLight: 0x4c615d,
      waterFoam: 0x6b7a74,
      structDark: 0x2f2d29,
      structMid: 0x45413b,
      structDeck: 0x59554d,
      structHi: 0x747066,
      accentRust: 0x664a3a,
      hazeTint: 0x3b3226,
      sunTint: 0x7a6a4e,
    },
    waterPlane: 'sunken_gorge',
    waterKillGeysers: true,
    deepBackdropParallaxRatio: 0.76,
    waterParallaxRatio: 0.76,
    waterMode: 'oasis',
    waterCurrentSpeed: 0.9,
    causticStrength: 0.045,
    sunDir: [-0.72, -0.69],
    sunStrength: 0.13,
    hazeAlpha: 0.1,
    cloudShadowAlpha: 0.12,
    hasRiverGorge: true,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  arctic_citadel: {
    id: 'arctic_citadel',
    sectorNumber: 5,
    displayName: 'Frostbound Perimeter',
    palette: {
      baseDeep: 0x2b3640,
      baseDark: 0x384652,
      baseMid: 0x475866,
      baseLight: 0x586b7a,
      baseHi: 0x68777a,
      canopyFloor: 0x1a262c,
      canopyDeep: 0x24343b,
      canopyMid: 0x30454d,
      canopyTop: 0x3f5760,
      canopyHi: 0x516a73,
      canopyTip: 0x63767a,
      cliffDark: 0x262f38,
      cliffMid: 0x384450,
      cliffLight: 0x4d5b69,
      cliffHi: 0x61707a,
      roadDark: 0x232a30,
      roadMid: 0x323b42,
      roadLight: 0x434e57,
      roadMark: 0x6c777a,
      troughWater: 0x141b22,
      deepWater: 0x1b2630,
      midWater: 0x253542,
      shallowWater: 0x304554,
      waterLight: 0x3f596b,
      waterFoam: 0x61757a,
      structDark: 0x262d33,
      structMid: 0x3a434b,
      structDeck: 0x4f5a63,
      structHi: 0x6a747a,
      accentRust: 0x5a4c42,
      hazeTint: 0x253440,
      sunTint: 0x6b757a,
    },
    waterPlane: 'sunken_gorge',
    waterKillGeysers: true,
    deepBackdropParallaxRatio: 0.76,
    waterParallaxRatio: 0.76,
    waterMode: 'ice',
    waterCurrentSpeed: 0.8,
    causticStrength: 0.04,
    sunDir: [-0.58, -0.81],
    sunStrength: 0.1,
    hazeAlpha: 0.11,
    cloudShadowAlpha: 0.16,
    hasRiverGorge: true,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  sky_armada: {
    id: 'sky_armada',
    sectorNumber: 6,
    displayName: 'Sky Citadel "Otakebi"',
    palette: {
      baseDeep: 0x222d3b,
      baseDark: 0x2d3c4d,
      baseMid: 0x3a4d61,
      baseLight: 0x4b6175,
      baseHi: 0x5b707a,
      canopyFloor: 0x293642,
      canopyDeep: 0x364654,
      canopyMid: 0x455869,
      canopyTop: 0x566b7a,
      canopyHi: 0x63747a,
      canopyTip: 0x6e787a,
      cliffDark: 0x252b32,
      cliffMid: 0x38404a,
      cliffLight: 0x4e5863,
      cliffHi: 0x66707a,
      roadDark: 0x21272e,
      roadMid: 0x303840,
      roadLight: 0x424c57,
      roadMark: 0x757463,
      troughWater: 0x141b24,
      deepWater: 0x1d2734,
      midWater: 0x2c3b4d,
      shallowWater: 0x425161,
      waterLight: 0x5f666c,
      waterFoam: 0x7a766b,
      structDark: 0x282d33,
      structMid: 0x3c434a,
      structDeck: 0x525a61,
      structHi: 0x6a727a,
      accentRust: 0x634b3b,
      hazeTint: 0x263442,
      sunTint: 0x787260,
    },
    waterPlane: 'sky_abyss',
    waterKillGeysers: false,
    deepBackdropParallaxRatio: 0.55,
    waterParallaxRatio: 0.65,
    waterMode: 'cloud_sea',
    waterCurrentSpeed: 1.6,
    causticStrength: 0.035,
    sunDir: [-0.64, -0.77],
    sunStrength: 0.14,
    hazeAlpha: 0.12,
    cloudShadowAlpha: 0.18,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: false,
  },
};

export const BIOME_IDS: readonly BiomeId[] = [
  'emerald_foothills',
  'ocean_fleet',
  'iron_rail',
  'sun_canyon',
  'arctic_citadel',
  'sky_armada',
];

export type BiomeSectorId =
  | SectorId
  | ClassicSectorId
  | 'sec_2_azure_armada'
  | 'sec_3_foundry_rail'
  | 'sec_4_scorched_dune'
  | 'sec_5_frostbound'
  | 'sec_5_frostbound_perimeter'
  | 'sec_6_sky_citadel';

export const SECTOR_BIOME_MAP: Readonly<Record<BiomeSectorId, BiomeId>> = {
  sec_1_emerald_foothills: 'emerald_foothills',
  sec_2_azure_armada: 'ocean_fleet',
  sec_3_foundry_rail: 'iron_rail',
  sec_4_scorched_dune: 'sun_canyon',
  sec_5_frostbound: 'arctic_citadel',
  sec_5_frostbound_perimeter: 'arctic_citadel',
  sec_6_sky_citadel: 'sky_armada',
  classic_s1: 'emerald_foothills',
  classic_s2: 'sun_canyon',
  classic_s3: 'ocean_fleet',
  classic_s4: 'iron_rail',
  classic_s5: 'emerald_foothills',
  classic_s6: 'ocean_fleet',
  classic_s7: 'arctic_citadel',
  classic_s8: 'iron_rail',
  classic_s9: 'ocean_fleet',
  classic_s10: 'sky_armada',
};

/** Resolve active `BiomeThemeDef` for any campaign `BiomeSectorId` (falls back to Sector 1). */
export function biomeForSector(sectorId: BiomeSectorId | (string & {})): BiomeThemeDef {
  const biomeId =
    (SECTOR_BIOME_MAP as Readonly<Record<string, BiomeId | undefined>>)[sectorId] ??
    'emerald_foothills';
  return BIOME_THEMES[biomeId];
}
