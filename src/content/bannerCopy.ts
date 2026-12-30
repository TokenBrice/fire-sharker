// Arcade banner copy shared by the HUD (`src/app`) and the canvas banners (`src/render`).
//
// Presentation text only: never import this from `src/sim/` or bind it into `BASE_CONTENT` (it is not hashed).
import type { BossId, SectorId } from './types';

interface SectorBannerMeta {
  readonly kicker: string;
  readonly title: string;
  readonly clearTitle: string;
}

export const SECTOR_BANNER_META: Readonly<Record<string, SectorBannerMeta>> = {
  sec_1_emerald_foothills: {
    kicker: 'ACT I // SECTOR 01',
    title: 'EMERALD FOOTHILLS',
    clearTitle: 'SECTOR 01 CLEAR',
  },
  sec_2_azure_armada: {
    kicker: 'ACT I // SECTOR 02',
    title: 'AZURE ARMADA',
    clearTitle: 'SECTOR 02 CLEAR',
  },
  sec_3_foundry_rail: {
    kicker: 'ACT II // SECTOR 03',
    title: 'FOUNDRY RAIL',
    clearTitle: 'SECTOR 03 CLEAR',
  },
  sec_4_scorched_dune: {
    kicker: 'ACT II // SECTOR 04',
    title: 'SCORCHED DUNE',
    clearTitle: 'SECTOR 04 CLEAR',
  },
  sec_5_frostbound: {
    kicker: 'ACT III // SECTOR 05',
    title: 'FROSTBOUND PERIMETER',
    clearTitle: 'SECTOR 05 CLEAR',
  },
  sec_5_frostbound_perimeter: {
    kicker: 'ACT III // SECTOR 05',
    title: 'FROSTBOUND PERIMETER',
    clearTitle: 'SECTOR 05 CLEAR',
  },
  sec_6_sky_citadel: {
    kicker: 'ACT III // SECTOR 06',
    title: 'SKY CITADEL "OTAKEBI"',
    clearTitle: 'SECTOR 06 CLEAR',
  },
  sec_7_volcanic_caldera: {
    kicker: 'ACT IV // SECTOR 07',
    title: 'VOLCANIC CALDERA',
    clearTitle: 'SECTOR 07 CLEAR',
  },
  sec_8_tempest_trench: {
    kicker: 'ACT IV // SECTOR 08',
    title: 'TEMPEST TRENCH',
    clearTitle: 'SECTOR 08 CLEAR',
  },
  sec_9_iron_bastion: {
    kicker: 'ACT V // SECTOR 09',
    title: 'IRON BASTION',
    clearTitle: 'SECTOR 09 CLEAR',
  },
  sec_10_apex_overlord: {
    kicker: 'ACT V // SECTOR 10',
    title: 'APEX OVERLORD',
    clearTitle: 'SECTOR 10 CLEAR',
  },
  classic_s1: {
    kicker: 'CLASSIC // STAGE 01',
    title: 'AIRBASE ASSAULT',
    clearTitle: 'STAGE 01 CLEAR',
  },
  classic_s2: {
    kicker: 'CLASSIC // STAGE 02',
    title: 'SWAMP & HARBOR BASE',
    clearTitle: 'STAGE 02 CLEAR',
  },
  classic_s3: {
    kicker: 'CLASSIC // STAGE 03',
    title: 'AZURE ARCHIPELAGO',
    clearTitle: 'STAGE 03 CLEAR',
  },
  classic_s4: {
    kicker: 'CLASSIC // STAGE 04',
    title: 'CHASM & RAIL YARDS',
    clearTitle: 'STAGE 04 CLEAR',
  },
  classic_s5: {
    kicker: 'CLASSIC // STAGE 05',
    title: 'OLIVE MILITARY COMPLEX',
    clearTitle: 'STAGE 05 CLEAR',
  },
  classic_s6: {
    kicker: 'CLASSIC // STAGE 06',
    title: 'DUNES & TRENCH MAZE',
    clearTitle: 'STAGE 06 CLEAR',
  },
  classic_s7: {
    kicker: 'CLASSIC // STAGE 07',
    title: 'METROPOLIS & CANAL',
    clearTitle: 'STAGE 07 CLEAR',
  },
  classic_s8: {
    kicker: 'CLASSIC // STAGE 08',
    title: 'REEF ARMADA',
    clearTitle: 'STAGE 08 CLEAR',
  },
  classic_s9: {
    kicker: 'CLASSIC // STAGE 09',
    title: 'GLACIER & PIPELINES',
    clearTitle: 'STAGE 09 CLEAR',
  },
  classic_s10: {
    kicker: 'CLASSIC // STAGE 10',
    title: 'CITADEL STRONGHOLD',
    clearTitle: 'STAGE 10 CLEAR',
  },
};

export const BOSS_BANNER_SUBTITLES: Readonly<Record<BossId, string>> = {
  boss_s1_colossus: 'COLOSSUS // SIEGE CHARGER',
  boss_s2_dreadnought: 'AZURE DREADNOUGHT // BROADSIDE FLAGSHIP',
  boss_s3_rail_fortress: 'RAIL-FORTRESS // 4-CAR SIEGE TRAIN',
  boss_s4_twin_leviathan: 'TWIN-HULL LEVIATHAN // HAMMER & HARPOON',
  boss_s5_cryo_carrier: 'CRYO-CARRIER // FROST-MIRROR SPIRE',
  boss_s6_otakebi: 'OTAKEBI // TRANSFORMING SKY-FORTRESS',
  boss_s7_magma_behemoth: 'OBSIDIAN OUROBOROS // CALDERA DRILL-WYRM',
  boss_s8_storm_kraken: 'TEMPEST MAW // ABYSSAL KRAKEN',
  boss_s9_aegis_monolith: 'THE GATEKEEPER // IRON BASTION',
  boss_s10_crimson_sovereign: 'CRIMSON SOVEREIGN // APEX OVERLORD',
  boss_c2_gantry: 'HARBOR GANTRY CRAWLER',
  boss_c3_battleship: 'EMERALD DREADNOUGHT',
  boss_c4_rail_dome: 'RAIL SIEGE DOME FORTRESS',
  boss_c5_hover_tank: 'VANGUARD HOVER-TANK',
  boss_c6_super_bomber: 'DUNE CAMO SUPER-BOMBER',
  boss_c7_bomber_trio: 'SILVER HEAVY BOMBER WING',
  boss_c8_carrier: 'REEF SUPERCARRIER',
  boss_c9_hovercraft_trio: 'GLACIER HOVERCRAFT TRIO',
  boss_c10_mega_fortress: 'CITADEL MEGA FORTRESS',
};

const SECTOR_MINI_BOSS_BANNER_SUBTITLE: Readonly<Partial<Record<SectorId, string>>> = {
  sec_1_emerald_foothills: 'IRON VANGUARD GUNSHIP',
  sec_2_azure_armada: 'ARMADA COMMAND DESTROYER',
  sec_3_foundry_rail: 'ARMORED SIEGE LOCOMOTIVE',
  sec_4_scorched_dune: 'DUNE FORTRESS GUNSHIP',
  sec_5_frostbound_perimeter: 'PERMAFROST INTERCEPTOR',
  sec_6_sky_citadel: 'CITADEL ESCORT FRIGATE',
  sec_7_volcanic_caldera: 'CALDERA SIEGE LANDSHIP',
  sec_8_tempest_trench: 'TEMPEST COMMAND CRUISER',
  sec_9_iron_bastion: 'BASTION ARMORED LOCOMOTIVE',
  sec_10_apex_overlord: 'SOVEREIGN VANGUARD FRIGATE',
};

const MINI_BOSS_BANNER_SUBTITLE: Readonly<Record<string, string>> = {
  enemy_heavy_gunship: 'IRON VANGUARD GUNSHIP',
  enemy_destroyer: 'ARMADA COMMAND DESTROYER',
  enemy_rail_locomotive: 'ARMORED SIEGE LOCOMOTIVE',
  enemy_rocket_battery: 'DUNE ROCKET COMMAND',
  enemy_glacier_gunship: 'PERMAFROST INTERCEPTOR',
  enemy_sky_frigate: 'CITADEL ESCORT FRIGATE',
  enemy_classic_heavy_tank: 'HEAVY SUPER-TANK',
  enemy_heavy_cruiser: 'ARMADA HEAVY CRUISER',
  enemy_heavy_landship: 'SIEGE LANDSHIP',
  enemy_heavy_crawler: 'ARMORED HEAVY CRAWLER',
  enemy_super_bomber: 'STRATEGIC SUPER-BOMBER',
  enemy_torpedo_bomber: 'TORPEDO COMMAND BOMBER',
  enemy_foundry_gunship: 'FOUNDRY ASSAULT GUNSHIP',
  enemy_aegis_ace: 'AEGIS COMMAND ACE',
};

/**
 * Map a raw elite / mini-boss enemy id (e.g. `enemy_classic_heavy_tank`) to a proper arcade
 * callsign so banners never display raw code identifiers like `ENEMY CLASSIC HEAVY TANK`.
 */
export function miniBossBannerSubtitle(kind: string, sectorId?: SectorId | string): string {
  const trimmed = kind.trim();
  const sectorKey = sectorId as SectorId | undefined;
  if (sectorKey !== undefined && trimmed === 'enemy_heavy_gunship') {
    const bySector = SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorKey];
    if (bySector !== undefined) return bySector;
  }
  if (trimmed.length === 0) {
    if (sectorKey !== undefined && SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorKey] !== undefined) {
      return SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorKey]!;
    }
    return 'ARMORED COMMANDER';
  }
  const mapped = MINI_BOSS_BANNER_SUBTITLE[trimmed];
  if (mapped !== undefined) return mapped;
  // Already a human callsign (not an `enemy_*` id): preserve uppercase.
  if (!trimmed.startsWith('enemy_')) {
    return trimmed.toUpperCase();
  }
  const humanized = trimmed.replace(/^enemy_/, '').replace(/_/g, ' ').toUpperCase();
  return humanized.length > 0 ? humanized : 'ARMORED COMMANDER';
}

/** Banner copy for a Core or Classic sector (Sector 01 for an unknown id). */
export function sectorBannerMeta(sectorId: string): SectorBannerMeta {
  return (
    SECTOR_BANNER_META[sectorId] ?? {
      kicker: 'SORTIE // SECTOR 01',
      title: 'EMERALD FOOTHILLS',
      clearTitle: 'SECTOR 01 CLEAR',
    }
  );
}

export function bossBannerSubtitle(bossId: BossId | null): string {
  if (bossId !== null && bossId in BOSS_BANNER_SUBTITLES) {
    return BOSS_BANNER_SUBTITLES[bossId];
  }
  return 'HOSTILE COMMAND UNIT';
}

export function bossPhaseBannerHeadline(
  bossId: BossId | null,
  phaseIndex: number,
  enrageVariant: number,
  kind: string,
): string {
  if (kind === 'harpoon_overdrive' || kind === 'solar_lance' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 1)) {
    return 'HARPOON OVERDRIVE';
  }
  if (kind === 'hammer_rampage' || kind === 'sandstorm' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 2)) {
    return 'HAMMER RAMPAGE';
  }
  if (bossId === 'boss_s1_colossus') {
    if (phaseIndex === 1) return 'PHASE 2 // TENDER DETACH';
    if (phaseIndex >= 2) return 'PHASE 3 // SIEGE CHARGE';
  }
  if (bossId === 'boss_s2_dreadnought') {
    if (phaseIndex === 1) return 'PHASE 2 // 90° STARBOARD BROADSIDE';
    if (phaseIndex >= 2) return 'PHASE 3 // PORT COUNTER-TURN';
  }
  if (bossId === 'boss_s3_rail_fortress') {
    if (phaseIndex === 1) return 'PHASE 2 // SWITCHBACK REVERSAL';
    if (phaseIndex >= 2) return 'PHASE 3 // RUNAWAY BOILER';
  }
  if (bossId === 'boss_s4_twin_leviathan' && phaseIndex >= 1) {
    return 'PHASE 2 // HARPOON BREAKAWAY';
  }
  if (bossId === 'boss_s5_cryo_carrier') {
    if (phaseIndex === 1) return 'PHASE 2 // ARCTIC GALE';
    if (phaseIndex >= 2) return 'PHASE 3 // BLIZZARD OVERDRIVE';
  }
  if (bossId === 'boss_s6_otakebi') {
    if (phaseIndex === 1) return 'PHASE 2 // WING-DRONE SEPARATION';
    if (phaseIndex >= 2) return 'PHASE 3 // BELOW OVERTAKE';
  }
  if (bossId === 'boss_s7_magma_behemoth') {
    if (phaseIndex === 1) return 'PHASE 2 // TECTONIC WEAVE';
    if (phaseIndex >= 2) return 'PHASE 3 // OUROBOROS RING';
  }
  if (bossId === 'boss_s8_storm_kraken') {
    if (phaseIndex === 1) return 'PHASE 2 // SONAR DIVE';
    if (phaseIndex >= 2) return 'PHASE 3 // MAELSTROM EYE';
  }
  if (bossId === 'boss_s9_aegis_monolith') {
    if (phaseIndex === 1) return 'PHASE 2 // PORTCULLIS BREACH';
    if (phaseIndex >= 2) return 'PHASE 3 // VAULT OVERPRESSURE';
  }
  if (bossId === 'boss_s10_crimson_sovereign') {
    if (phaseIndex === 1) return 'PHASE 2 // AEGIS PRISM CORE';
    if (phaseIndex >= 2) return 'PHASE 3 // SOVEREIGN DUEL';
  }
  return `PHASE ${Math.max(2, phaseIndex + 1)} ENGAGED`;
}
