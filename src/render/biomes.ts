/**
 * Fire Sharker v0.6 — 6-Core + 10-Classic BiomeThemeDef registry (Approach E).
 *
 * Pure data + lookup (zero PixiJS, zero DOM — safe for headless Vitest).
 * Every palette swatch across all 6 Core + 10 Classic biomes is audited by `tests/render/biomes.test.ts`
 * against:
 *  - `S <= 0.90`, `V <= 0.90` (v0.8 terrain colour law; only the bullet band is excluded)
 *  - `0` forbidden-band (`H 280°–340°, S > 0.55, V > 0.55`) hits raw AND across all
 *    4 accessibility ColorMatrix transforms (`deuteranopia`, `protanopia`,
 *    `tritanopia`, `high_contrast`).
 */
import type { ClassicSectorId, SectorId } from '@content/types';

export type CoreBiomeId =
  | 'emerald_foothills' // Sector 1: Emerald Foothills
  | 'ocean_fleet'       // Sector 2: Azure Armada
  | 'iron_rail'         // Sector 3: Foundry Rail Corridor
  | 'sun_canyon'        // Sector 4: Scorched Dune Bastion
  | 'arctic_citadel'    // Sector 5: Frostbound Perimeter
  | 'sky_armada'        // Sector 6: Sky Citadel "Otakebi"
  | 'volcanic_caldera'  // Sector 7: Volcanic Caldera
  | 'tempest_trench'    // Sector 8: Tempest Trench
  | 'iron_bastion'      // Sector 9: Iron Bastion
  | 'stratosphere_apex'; // Sector 10: Apex Overlord

export type ClassicBiomeId =
  | 'classic_airbase'       // Classic Stage 1: Home Desert Airbase & Rubble Canyon
  | 'classic_swamp_harbor'  // Classic Stage 2: Olive Swamp & Coastal Harbor
  | 'classic_archipelago'   // Classic Stage 3: Azure Ocean & Jungle Archipelago
  | 'classic_chasm_rail'    // Classic Stage 4: Abyssal Chasm & Railway Yards
  | 'classic_olive_complex' // Classic Stage 5: Olive Military Complex
  | 'classic_dunes_maze'    // Classic Stage 6: Golden Dunes & Trench Maze
  | 'classic_metropolis'    // Classic Stage 7: Steel-Blue Metropolis & Canal Basin
  | 'classic_reef_armada'   // Classic Stage 8: Cobalt Reef & Gun-Platform Armada
  | 'classic_glacier_pipe'  // Classic Stage 9: Cracked Glacier & Rust Pipelines
  | 'classic_citadel';      // Classic Stage 10: Rust-Brick & Gunmetal Citadel

export type BiomeId = CoreBiomeId | ClassicBiomeId;

export type WaterShaderMode = 'river' | 'ocean' | 'slag' | 'oasis' | 'ice' | 'cloud_sea';

export interface BiomePalette {
  // Primary ground ramp (L0c)
  readonly baseMid: number;
  readonly baseLight: number;
  readonly baseHi: number;
  // Elevated canopy / islands / decks / snowdrifts (L0d)
  readonly canopyHi: number;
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
  readonly displayName: string;
  readonly palette: BiomePalette;
  readonly waterMode: WaterShaderMode;
  readonly sunStrength: number;
  readonly cloudShadowAlpha: number;
  readonly hasRiverGorge: boolean;
  readonly hasRailCorridor: boolean;
  readonly hasDestructibleBridges: boolean;
}

export const BIOME_THEMES: Readonly<Record<BiomeId, BiomeThemeDef>> = {
  emerald_foothills: {
    id: 'emerald_foothills',
    displayName: 'Emerald Foothills',
    palette: {
      baseMid: 0x3d4f2e,
      baseLight: 0x51633b,
      baseHi: 0x667649,
      canopyHi: 0x4b6a41,
      cliffDark: 0x34342b,
      cliffMid: 0x4a4a3d,
      cliffLight: 0x5f5e4e,
      cliffHi: 0x76735f,
      roadDark: 0x25282a,
      roadMid: 0x34383a,
      roadLight: 0x43474a,
      roadMark: 0x7a7660,
      structDark: 0x262924,
      structMid: 0x3a3e39,
      structDeck: 0x4b4f4a,
      structHi: 0x6e726b,
      accentRust: 0x574333,
      hazeTint: 0x24343b,
      sunTint: 0x786e56,
    },
    waterMode: 'river',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: true,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  ocean_fleet: {
    id: 'ocean_fleet',
    displayName: 'Azure Armada',
    palette: {
      baseMid: 0x30454f,
      baseLight: 0x3e5661,
      baseHi: 0x4f6872,
      canopyHi: 0x4f674e,
      cliffDark: 0x2c3234,
      cliffMid: 0x40484a,
      cliffLight: 0x565f60,
      cliffHi: 0x6c7574,
      roadDark: 0x272c30,
      roadMid: 0x363d42,
      roadLight: 0x475056,
      roadMark: 0x737976,
      structDark: 0x252b30,
      structMid: 0x39424a,
      structDeck: 0x4b555e,
      structHi: 0x67727a,
      accentRust: 0x5c4738,
      hazeTint: 0x22323c,
      sunTint: 0x767262,
    },
    waterMode: 'ocean',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.16,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  iron_rail: {
    id: 'iron_rail',
    displayName: 'Foundry Rail Corridor',
    palette: {
      baseMid: 0x433d36,
      baseLight: 0x564e44,
      baseHi: 0x6b6054,
      canopyHi: 0x5d564e,
      cliffDark: 0x2c2927,
      cliffMid: 0x403b38,
      cliffLight: 0x56504b,
      cliffHi: 0x6e665f,
      roadDark: 0x202224,
      roadMid: 0x2e3134,
      roadLight: 0x3f4347,
      roadMark: 0x766c55,
      structDark: 0x25272a,
      structMid: 0x383c40,
      structDeck: 0x4c5157,
      structHi: 0x6b7178,
      accentRust: 0x664939,
      hazeTint: 0x2e2a26,
      sunTint: 0x786852,
    },
    waterMode: 'slag',
    sunStrength: 0.11,
    cloudShadowAlpha: 0.14,
    hasRiverGorge: false,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  sun_canyon: {
    id: 'sun_canyon',
    displayName: 'Scorched Dune Bastion',
    palette: {
      baseMid: 0x5a4a35,
      baseLight: 0x6d5a41,
      baseHi: 0x7a664b,
      canopyHi: 0x6f6045,
      cliffDark: 0x3a2b22,
      cliffMid: 0x503b2e,
      cliffLight: 0x664c3b,
      cliffHi: 0x785c48,
      roadDark: 0x332b24,
      roadMid: 0x463c32,
      roadLight: 0x5a4e42,
      roadMark: 0x7a705b,
      structDark: 0x2f2d29,
      structMid: 0x45413b,
      structDeck: 0x59554d,
      structHi: 0x747066,
      accentRust: 0x664a3a,
      hazeTint: 0x3b3226,
      sunTint: 0x7a6a4e,
    },
    waterMode: 'oasis',
    sunStrength: 0.13,
    cloudShadowAlpha: 0.12,
    hasRiverGorge: true,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  arctic_citadel: {
    id: 'arctic_citadel',
    displayName: 'Frostbound Perimeter',
    palette: {
      baseMid: 0xd0d6d8,
      baseLight: 0xd5d8d2,
      baseHi: 0xddded6,
      canopyHi: 0x516a73,
      cliffDark: 0x262f38,
      cliffMid: 0x384450,
      cliffLight: 0x4d5b69,
      cliffHi: 0x61707a,
      roadDark: 0x232a30,
      roadMid: 0x323b42,
      roadLight: 0x434e57,
      roadMark: 0x6c777a,
      structDark: 0x262d33,
      structMid: 0x3a434b,
      structDeck: 0x4f5a63,
      structHi: 0x6a747a,
      accentRust: 0x5a4c42,
      hazeTint: 0x253440,
      sunTint: 0x6b757a,
    },
    waterMode: 'ice',
    sunStrength: 0.1,
    cloudShadowAlpha: 0.16,
    hasRiverGorge: true,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  sky_armada: {
    id: 'sky_armada',
    displayName: 'Sky Citadel "Otakebi"',
    palette: {
      baseMid: 0x3a4d61,
      baseLight: 0x4b6175,
      baseHi: 0x5b707a,
      canopyHi: 0x63747a,
      cliffDark: 0x252b32,
      cliffMid: 0x38404a,
      cliffLight: 0x4e5863,
      cliffHi: 0x66707a,
      roadDark: 0x21272e,
      roadMid: 0x303840,
      roadLight: 0x424c57,
      roadMark: 0x757463,
      structDark: 0x282d33,
      structMid: 0x3c434a,
      structDeck: 0x525a61,
      structHi: 0x6a727a,
      accentRust: 0x634b3b,
      hazeTint: 0x263442,
      sunTint: 0x787260,
    },
    waterMode: 'cloud_sea',
    sunStrength: 0.14,
    cloudShadowAlpha: 0.18,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: false,
  },
  volcanic_caldera: {
    id: 'volcanic_caldera',
    displayName: 'Volcanic Caldera',
    palette: {
      baseMid: 0x3e3530,
      baseLight: 0x52463f,
      baseHi: 0x67574d,
      canopyHi: 0x5c4d43,
      cliffDark: 0x292422,
      cliffMid: 0x3d3531,
      cliffLight: 0x544842,
      cliffHi: 0x6c5c53,
      roadDark: 0x212325,
      roadMid: 0x303336,
      roadLight: 0x42464a,
      roadMark: 0x796950,
      structDark: 0x242629,
      structMid: 0x383b40,
      structDeck: 0x4c5056,
      structHi: 0x686d74,
      accentRust: 0x6d4734,
      hazeTint: 0x332620,
      sunTint: 0x7a654b,
    },
    waterMode: 'slag',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.14,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  tempest_trench: {
    id: 'tempest_trench',
    displayName: 'Tempest Trench',
    palette: {
      baseMid: 0x2f4450,
      baseLight: 0x3f5662,
      baseHi: 0x516872,
      canopyHi: 0x4b6657,
      cliffDark: 0x252d30,
      cliffMid: 0x374247,
      cliffLight: 0x4d5a60,
      cliffHi: 0x647074,
      roadDark: 0x22282d,
      roadMid: 0x323b42,
      roadLight: 0x445059,
      roadMark: 0x74776a,
      structDark: 0x242b31,
      structMid: 0x37414a,
      structDeck: 0x4b5762,
      structHi: 0x677278,
      accentRust: 0x5c4738,
      hazeTint: 0x1f2d38,
      sunTint: 0x727466,
    },
    waterMode: 'ocean',
    sunStrength: 0.11,
    cloudShadowAlpha: 0.17,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: false,
  },
  iron_bastion: {
    id: 'iron_bastion',
    displayName: 'Iron Bastion',
    palette: {
      baseMid: 0x404448,
      baseLight: 0x53575c,
      baseHi: 0x686c70,
      canopyHi: 0x56685c,
      cliffDark: 0x28292b,
      cliffMid: 0x3b3d40,
      cliffLight: 0x515458,
      cliffHi: 0x686c70,
      roadDark: 0x1f2224,
      roadMid: 0x2d3134,
      roadLight: 0x3f4448,
      roadMark: 0x7a6e54,
      structDark: 0x24282d,
      structMid: 0x373d44,
      structDeck: 0x4c535c,
      structHi: 0x697078,
      accentRust: 0x684a36,
      hazeTint: 0x2a2c2e,
      sunTint: 0x766c58,
    },
    waterMode: 'ocean',
    sunStrength: 0.11,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: false,
    hasRailCorridor: true,
    hasDestructibleBridges: false,
  },
  stratosphere_apex: {
    id: 'stratosphere_apex',
    displayName: 'Apex Overlord',
    palette: {
      baseMid: 0x384354,
      baseLight: 0x495668,
      baseHi: 0x5d6a78,
      canopyHi: 0x5f6d7a,
      cliffDark: 0x242830,
      cliffMid: 0x363c47,
      cliffLight: 0x4b5360,
      cliffHi: 0x636b78,
      roadDark: 0x1e222a,
      roadMid: 0x2c323d,
      roadLight: 0x3e4654,
      roadMark: 0x7a6e52,
      structDark: 0x262a32,
      structMid: 0x393f4a,
      structDeck: 0x4f5663,
      structHi: 0x68707a,
      accentRust: 0x6b3e33,
      hazeTint: 0x242b38,
      sunTint: 0x7a6d56,
    },
    waterMode: 'cloud_sea',
    sunStrength: 0.14,
    cloudShadowAlpha: 0.18,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: false,
  },
  // ───────────────────────────────────────────────────────────────────────────
  // Fire Shark (1990) 10-Stage Classic Campaign Biomes (harmonized CRAM ramps)
  // ───────────────────────────────────────────────────────────────────────────
  classic_airbase: {
    id: 'classic_airbase',
    displayName: 'Classic Airbase',
    palette: {
      baseMid: 0x584432,
      baseLight: 0x6b543c,
      baseHi: 0x796146,
      canopyHi: 0x49683d,
      cliffDark: 0x303233,
      cliffMid: 0x454749,
      cliffLight: 0x5b5e60,
      cliffHi: 0x727578,
      roadDark: 0x2a2d2f,
      roadMid: 0x3d4144,
      roadLight: 0x52575a,
      roadMark: 0x786246,
      structDark: 0x242f36,
      structMid: 0x364752,
      structDeck: 0x495c68,
      structHi: 0x667479,
      accentRust: 0x5e4535,
      hazeTint: 0x362f26,
      sunTint: 0x786850,
    },
    waterMode: 'oasis',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.13,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_swamp_harbor: {
    id: 'classic_swamp_harbor',
    displayName: 'Classic Swamp Harbor',
    palette: {
      baseMid: 0x494e2c,
      baseLight: 0x5c6138,
      baseHi: 0x6f7344,
      canopyHi: 0x406142,
      cliffDark: 0x32332a,
      cliffMid: 0x48493c,
      cliffLight: 0x5d5e4e,
      cliffHi: 0x727360,
      roadDark: 0x2c2e25,
      roadMid: 0x3e4134,
      roadLight: 0x525544,
      roadMark: 0x76755a,
      structDark: 0x2a2d26,
      structMid: 0x3e4238,
      structDeck: 0x53574a,
      structHi: 0x6d7062,
      accentRust: 0x5c4635,
      hazeTint: 0x233236,
      sunTint: 0x757056,
    },
    waterMode: 'ocean',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_archipelago: {
    id: 'classic_archipelago',
    displayName: 'Classic Archipelago',
    palette: {
      baseMid: 0x31502e,
      baseLight: 0x41643b,
      baseHi: 0x537649,
      canopyHi: 0x3e6740,
      cliffDark: 0x3b3226,
      cliffMid: 0x524535,
      cliffLight: 0x675743,
      cliffHi: 0x796851,
      roadDark: 0x292d2f,
      roadMid: 0x3b4043,
      roadLight: 0x4f5559,
      roadMark: 0x78725c,
      structDark: 0x262d32,
      structMid: 0x3a444c,
      structDeck: 0x4e5a63,
      structHi: 0x697379,
      accentRust: 0x5c4636,
      hazeTint: 0x243640,
      sunTint: 0x78715c,
    },
    waterMode: 'ocean',
    sunStrength: 0.13,
    cloudShadowAlpha: 0.16,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_chasm_rail: {
    id: 'classic_chasm_rail',
    displayName: 'Classic Chasm Rail',
    palette: {
      baseMid: 0x574631,
      baseLight: 0x6a563c,
      baseHi: 0x796344,
      canopyHi: 0x49693b,
      cliffDark: 0x2b2722,
      cliffMid: 0x403931,
      cliffLight: 0x564c41,
      cliffHi: 0x6e6253,
      roadDark: 0x262420,
      roadMid: 0x38342e,
      roadLight: 0x4b463e,
      roadMark: 0x776a52,
      structDark: 0x272a24,
      structMid: 0x3b3f36,
      structDeck: 0x4f5448,
      structHi: 0x6a6e60,
      accentRust: 0x634938,
      hazeTint: 0x332c22,
      sunTint: 0x786a50,
    },
    waterMode: 'river',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.14,
    hasRiverGorge: false,
    hasRailCorridor: true,
    hasDestructibleBridges: true,
  },
  classic_olive_complex: {
    id: 'classic_olive_complex',
    displayName: 'Classic Olive Complex',
    palette: {
      baseMid: 0x45492b,
      baseLight: 0x585c37,
      baseHi: 0x6c7044,
      canopyHi: 0x47613f,
      cliffDark: 0x2c2e24,
      cliffMid: 0x414436,
      cliffLight: 0x575b48,
      cliffHi: 0x6e725b,
      roadDark: 0x2b2c22,
      roadMid: 0x3d3f30,
      roadLight: 0x515340,
      roadMark: 0x787556,
      structDark: 0x282b29,
      structMid: 0x3d413e,
      structDeck: 0x525753,
      structHi: 0x6c726d,
      accentRust: 0x5e4736,
      hazeTint: 0x283028,
      sunTint: 0x757054,
    },
    waterMode: 'river',
    sunStrength: 0.11,
    cloudShadowAlpha: 0.14,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_dunes_maze: {
    id: 'classic_dunes_maze',
    displayName: 'Classic Dunes Maze',
    palette: {
      baseMid: 0xdbb462,
      baseLight: 0xdfba6c,
      baseHi: 0xe0be72,
      canopyHi: 0x676b46,
      cliffDark: 0x302b1f,
      cliffMid: 0x453e2d,
      cliffLight: 0x5c533c,
      cliffHi: 0x72684c,
      roadDark: 0x2e2a20,
      roadMid: 0x423c2e,
      roadLight: 0x564f3d,
      roadMark: 0x797054,
      structDark: 0x282820,
      structMid: 0x3d3d31,
      structDeck: 0x525243,
      structHi: 0x6c6c5a,
      accentRust: 0x644c38,
      hazeTint: 0x383224,
      sunTint: 0x796f4f,
    },
    waterMode: 'oasis',
    sunStrength: 0.13,
    cloudShadowAlpha: 0.12,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_metropolis: {
    id: 'classic_metropolis',
    displayName: 'Classic Metropolis',
    palette: {
      baseMid: 0x3f4c5c,
      baseLight: 0x4f5f70,
      baseHi: 0x606f79,
      canopyHi: 0x4e676d,
      cliffDark: 0x262d36,
      cliffMid: 0x38424f,
      cliffLight: 0x4d5969,
      cliffHi: 0x626e79,
      roadDark: 0x252b34,
      roadMid: 0x363f4c,
      roadLight: 0x495566,
      roadMark: 0x6c7379,
      structDark: 0x252b32,
      structMid: 0x39424c,
      structDeck: 0x4e5966,
      structHi: 0x677179,
      accentRust: 0x58483c,
      hazeTint: 0x222e3b,
      sunTint: 0x6c7379,
    },
    waterMode: 'ocean',
    sunStrength: 0.11,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_reef_armada: {
    id: 'classic_reef_armada',
    displayName: 'Classic Reef Armada',
    palette: {
      baseMid: 0x464b35,
      baseLight: 0x585e44,
      baseHi: 0x6b7054,
      canopyHi: 0x4c7072,
      cliffDark: 0x2a2f2b,
      cliffMid: 0x3e4540,
      cliffLight: 0x545c56,
      cliffHi: 0x6a726c,
      roadDark: 0x272a28,
      roadMid: 0x393e3b,
      roadLight: 0x4d5350,
      roadMark: 0x737668,
      structDark: 0x272b26,
      structMid: 0x3b4139,
      structDeck: 0x50574d,
      structHi: 0x6a7166,
      accentRust: 0x5e4838,
      hazeTint: 0x23333d,
      sunTint: 0x727464,
    },
    waterMode: 'ocean',
    sunStrength: 0.12,
    cloudShadowAlpha: 0.16,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_glacier_pipe: {
    id: 'classic_glacier_pipe',
    displayName: 'Classic Glacier Pipe',
    palette: {
      baseMid: 0x4b5e6e,
      baseLight: 0x5b6e79,
      baseHi: 0x6a7779,
      canopyHi: 0x536c79,
      cliffDark: 0x283440,
      cliffMid: 0x3b4c5c,
      cliffLight: 0x506475,
      cliffHi: 0x647379,
      roadDark: 0x252d34,
      roadMid: 0x35404a,
      roadLight: 0x485663,
      roadMark: 0x6d7679,
      structDark: 0x2c2826,
      structMid: 0x423a36,
      structDeck: 0x584d46,
      structHi: 0x6e645c,
      accentRust: 0x69493b,
      hazeTint: 0x273644,
      sunTint: 0x6b7479,
    },
    waterMode: 'ice',
    sunStrength: 0.1,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
  classic_citadel: {
    id: 'classic_citadel',
    displayName: 'Classic Citadel',
    palette: {
      baseMid: 0x503730,
      baseLight: 0x63453c,
      baseHi: 0x75544a,
      canopyHi: 0x626745,
      cliffDark: 0x2a2321,
      cliffMid: 0x3e3431,
      cliffLight: 0x544743,
      cliffHi: 0x6b5c57,
      roadDark: 0x232526,
      roadMid: 0x343739,
      roadLight: 0x484c4f,
      roadMark: 0x746d58,
      structDark: 0x292b22,
      structMid: 0x3e4133,
      structDeck: 0x535744,
      structHi: 0x6c705a,
      accentRust: 0x66453a,
      hazeTint: 0x2e2624,
      sunTint: 0x766856,
    },
    waterMode: 'river',
    sunStrength: 0.11,
    cloudShadowAlpha: 0.15,
    hasRiverGorge: false,
    hasRailCorridor: false,
    hasDestructibleBridges: true,
  },
};

export const BIOME_IDS: readonly CoreBiomeId[] = [
  'emerald_foothills',
  'ocean_fleet',
  'iron_rail',
  'sun_canyon',
  'arctic_citadel',
  'sky_armada',
  'volcanic_caldera',
  'tempest_trench',
  'iron_bastion',
  'stratosphere_apex',
];

export const CLASSIC_BIOME_IDS: readonly ClassicBiomeId[] = [
  'classic_airbase',
  'classic_swamp_harbor',
  'classic_archipelago',
  'classic_chasm_rail',
  'classic_olive_complex',
  'classic_dunes_maze',
  'classic_metropolis',
  'classic_reef_armada',
  'classic_glacier_pipe',
  'classic_citadel',
];

export const ALL_BIOME_IDS: readonly BiomeId[] = [...BIOME_IDS, ...CLASSIC_BIOME_IDS];

export type BiomeSectorId =
  | SectorId
  | ClassicSectorId
  | 'sec_2_azure_armada'
  | 'sec_3_foundry_rail'
  | 'sec_4_scorched_dune'
  | 'sec_5_frostbound'
  | 'sec_5_frostbound_perimeter'
  | 'sec_6_sky_citadel'
  | 'sec_7_volcanic_caldera'
  | 'sec_8_tempest_trench'
  | 'sec_9_iron_bastion'
  | 'sec_10_apex_overlord';

export const SECTOR_BIOME_MAP: Readonly<Record<BiomeSectorId, BiomeId>> = {
  sec_1_emerald_foothills: 'emerald_foothills',
  sec_2_azure_armada: 'ocean_fleet',
  sec_3_foundry_rail: 'iron_rail',
  sec_4_scorched_dune: 'sun_canyon',
  sec_5_frostbound: 'arctic_citadel',
  sec_5_frostbound_perimeter: 'arctic_citadel',
  sec_6_sky_citadel: 'sky_armada',
  sec_7_volcanic_caldera: 'volcanic_caldera',
  sec_8_tempest_trench: 'tempest_trench',
  sec_9_iron_bastion: 'iron_bastion',
  sec_10_apex_overlord: 'stratosphere_apex',
  classic_s1: 'classic_airbase',
  classic_s2: 'classic_swamp_harbor',
  classic_s3: 'classic_archipelago',
  classic_s4: 'classic_chasm_rail',
  classic_s5: 'classic_olive_complex',
  classic_s6: 'classic_dunes_maze',
  classic_s7: 'classic_metropolis',
  classic_s8: 'classic_reef_armada',
  classic_s9: 'classic_glacier_pipe',
  classic_s10: 'classic_citadel',
};

/** Resolve active `BiomeThemeDef` for any campaign `BiomeSectorId` (falls back to Sector 1). */
export function biomeForSector(sectorId: BiomeSectorId | (string & {})): BiomeThemeDef {
  const biomeId =
    (SECTOR_BIOME_MAP as Readonly<Record<string, BiomeId | undefined>>)[sectorId] ??
    'emerald_foothills';
  return BIOME_THEMES[biomeId];
}

/** Mid-air accents are independent of the terrain material. Port cities and island
 * approaches share spray, while the rail chasm and citadel carry drifting embers. */
export type AirAccent = 'spray' | 'ember' | 'dust' | 'snow' | 'cirrus' | 'wisp';
export const AIR_ACCENT: Readonly<Record<BiomeId, AirAccent>> = {
  emerald_foothills: 'wisp',
  ocean_fleet: 'spray',
  iron_rail: 'ember',
  sun_canyon: 'dust',
  arctic_citadel: 'snow',
  sky_armada: 'cirrus',
  volcanic_caldera: 'ember',
  tempest_trench: 'spray',
  iron_bastion: 'wisp',
  stratosphere_apex: 'cirrus',
  classic_airbase: 'dust',
  classic_swamp_harbor: 'spray',
  classic_archipelago: 'spray',
  classic_chasm_rail: 'ember',
  classic_olive_complex: 'wisp',
  classic_dunes_maze: 'dust',
  classic_metropolis: 'wisp',
  classic_reef_armada: 'spray',
  classic_glacier_pipe: 'snow',
  classic_citadel: 'ember',
};

/** Keep the boss hull at full contrast against steel runway panels and sunlit
 * clouds. Only the L0 terrace recedes, over the last second of the entrance. */
export function bossBackdropTint(biome: BiomeId, entryTicksLeft: number): number {
  const t = 1 - Math.min(60, Math.max(0, entryTicksLeft)) / 60;
  if (biome === 'arctic_citadel') {
    return ((255 - Math.round(64 * t)) << 16) | ((255 - Math.round(46 * t)) << 8) | (255 - Math.round(28 * t));
  }
  if (biome === 'sky_armada') {
    return ((255 - Math.round(35 * t)) << 16) | ((255 - Math.round(22 * t)) << 8) | 255;
  }
  if (biome === 'stratosphere_apex') {
    return ((255 - Math.round(48 * t)) << 16) | ((255 - Math.round(38 * t)) << 8) | (255 - Math.round(16 * t));
  }
  return 0xffffff;
}
