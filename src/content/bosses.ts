// Fire Sharker v0.5 — declarative boss content tables (10 unique Core boss archetypes + 9 Classic).
//
// Mathematically derived solo HP curve (3.5% bombDamageCapSub per boss):
//   S1 Colossus:           6,800 HP (4,200 core + 4 x 650)                -> bomb cap  23,800 SubHp
//   S2 Azure Dreadnought: 10,400 HP (5,800 core + 4 x 800 + 2 x 700)      -> bomb cap  36,400 SubHp
//   S3 Rail-Fortress:     14,400 HP (8,400 core + 4 x 1,500)              -> bomb cap  50,400 SubHp
//   S4 Twin Leviathan:    16,200 HP (2 x 5,100 cores + 4 x 1,500)         -> bomb cap  56,700 SubHp
//   S5 Cryo-Carrier:      20,400 HP (11,600 core + 4 x 1,400 + 2 x 1,600) -> bomb cap  71,400 SubHp
//   S6 Airborne Otakebi:  24,800 HP (12,400 core + 4 x 1,600 + 2 x 3,000) -> bomb cap  86,800 SubHp
//   S7 Caldera Behemoth:  26,400 HP (14,400 core + 4 x 3,000)             -> bomb cap  92,400 SubHp
//   S8 Tempest Supercarrier: 28,000 HP (14,800 core + 6 x 2,200)          -> bomb cap  98,000 SubHp
//   S9 Aegis Monolith:    29,600 HP (2 x 8,800 cores + 4 x 3,000)         -> bomb cap 103,600 SubHp
//
// Core V2 Wave 0 (D-079/D-080): the ten Core bosses live in per-sector modules so the Wave 2–3 sector lanes
// never share a file — `bosses/coreS1.ts` … `bosses/coreS10.ts`, one per sector. This barrel is
// the single `BASE_CONTENT.bosses` binding (key order and values are identical to the pre-split table).
import type { BossDef, BossId } from './types';
import { CLASSIC_BOSSES } from './classic/classicBosses';
import { BOSS_S1_COLOSSUS } from './bosses/coreS1';
import { BOSS_S2_DREADNOUGHT } from './bosses/coreS2';
import { BOSS_S3_RAIL_FORTRESS } from './bosses/coreS3';
import { BOSS_S4_TWIN_LEVIATHAN } from './bosses/coreS4';
import { BOSS_S5_CRYO_CARRIER } from './bosses/coreS5';
import { BOSS_S6_OTAKEBI } from './bosses/coreS6';
import { BOSS_S7_MAGMA_BEHEMOTH } from './bosses/coreS7';
import { BOSS_S8_STORM_KRAKEN } from './bosses/coreS8';
import { BOSS_S9_AEGIS_MONOLITH } from './bosses/coreS9';
import { BOSS_S10_CRIMSON_SOVEREIGN } from './bosses/coreS10';

export const BOSSES: Readonly<Record<BossId, BossDef>> = {
  boss_s1_colossus: BOSS_S1_COLOSSUS,
  boss_s2_dreadnought: BOSS_S2_DREADNOUGHT,
  boss_s3_rail_fortress: BOSS_S3_RAIL_FORTRESS,
  boss_s4_twin_leviathan: BOSS_S4_TWIN_LEVIATHAN,
  boss_s5_cryo_carrier: BOSS_S5_CRYO_CARRIER,
  boss_s6_otakebi: BOSS_S6_OTAKEBI,
  boss_s7_magma_behemoth: BOSS_S7_MAGMA_BEHEMOTH,
  boss_s8_storm_kraken: BOSS_S8_STORM_KRAKEN,
  boss_s9_aegis_monolith: BOSS_S9_AEGIS_MONOLITH,
  boss_s10_crimson_sovereign: BOSS_S10_CRIMSON_SOVEREIGN,
  ...CLASSIC_BOSSES,
};
