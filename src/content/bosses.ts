// Fire Sharker v0.5 — declarative boss content tables (10 unique Core boss archetypes + 9 Classic).
//
// HP and bomb caps are authored per boss. See tests/content/v07TtkEnvelope.test.ts for the pacing checks.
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
