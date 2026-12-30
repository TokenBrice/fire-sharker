// Campaign and catalog identity only. Persistence must be able to import these without loading game tables.
export const CAMPAIGN_MODES = ['core', 'classic'] as const;

/** Catalog order, distinct from Flight Deck display order. */
export const WEAPON_IDS = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'] as const;

export const CORE_SECTOR_ORDER = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
  'sec_7_volcanic_caldera',
  'sec_8_tempest_trench',
  'sec_9_iron_bastion',
  'sec_10_apex_overlord',
] as const;

export const CLASSIC_SECTOR_ORDER = [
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
] as const;

export const ALL_SECTOR_IDS = [...CORE_SECTOR_ORDER, ...CLASSIC_SECTOR_ORDER] as const;

/** The 10 Core bosses in canonical Sector order. */
export const CORE_BOSS_ORDER = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s7_magma_behemoth',
  'boss_s8_storm_kraken',
  'boss_s9_aegis_monolith',
  'boss_s10_crimson_sovereign',
] as const;
export type CoreBossId = (typeof CORE_BOSS_ORDER)[number];

/** The 9 unique Classic bosses in canonical Stage order (Classic Stage 1 has no end boss). */
export const CLASSIC_BOSS_ORDER = [
  'boss_c2_gantry',
  'boss_c3_battleship',
  'boss_c4_rail_dome',
  'boss_c5_hover_tank',
  'boss_c6_super_bomber',
  'boss_c7_bomber_trio',
  'boss_c8_carrier',
  'boss_c9_hovercraft_trio',
  'boss_c10_mega_fortress',
] as const;
export type ClassicBossId = (typeof CLASSIC_BOSS_ORDER)[number];

export const ALL_BOSS_ORDER = [...CORE_BOSS_ORDER, ...CLASSIC_BOSS_ORDER] as const;

export const CAMPAIGN_FINAL_BOSS_BY_MODE = {
  core: CORE_BOSS_ORDER[CORE_BOSS_ORDER.length - 1]!,
  classic: CLASSIC_BOSS_ORDER[CLASSIC_BOSS_ORDER.length - 1]!,
} as const;
