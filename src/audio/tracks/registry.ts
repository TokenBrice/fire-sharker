/**
 * Fire Sharker — 18-Track Core + 8-Track Classic OST Catalog Registry.
 *
 * Maps all 10 Core sectors, all 10 Core bosses, all 10 Classic stages/bosses,
 * and all 26 canonical `TrackId`s cleanly. Every track is a dedicated YM2612
 * composition (no alias fallbacks).
 *
 * Pure data module (`AUDIO_WORKLET_PURE` compliant: zero DOM globals).
 */
import type { FmTrackDef, TrackId } from '../types';
import { BGM_BOSS_ACT, BGM_BOSS_OTAKEBI, BGM_BOSS_SOVEREIGN } from './bosses';
import {
  BGM_CLASSIC_CLEAR,
  BGM_CLASSIC_GAMEOVER,
  BGM_CLASSIC_S1,
  BGM_CLASSIC_S2,
  BGM_CLASSIC_S3,
  BGM_CLASSIC_S4,
  BGM_CLASSIC_S5,
  BGM_CLASSIC_VICTORY,
} from './classic';
import { BGM_DEBRIEF } from './debrief';
import { BGM_BOSS1, BGM_SECTOR1 } from './sector1';
import { BGM_SECTOR2 } from './sector2';
import { BGM_SECTOR3 } from './sector3';
import { BGM_SECTOR4 } from './sector4';
import { BGM_SECTOR5 } from './sector5';
import { BGM_SECTOR6 } from './sector6';
import { BGM_SECTOR7 } from './sector7';
import { BGM_SECTOR8 } from './sector8';
import { BGM_SECTOR9 } from './sector9';
import { BGM_SECTOR10 } from './sector10';
import { BGM_GAMEOVER, BGM_TITLE, BGM_VICTORY } from './ui';

/** Core Fire Sharker 18-track YM2612 FM-rock OST. */
export const CORE_TRACK_IDS: readonly TrackId[] = [
  'bgm_title',
  'bgm_debrief',
  'bgm_sector1',
  'bgm_sector2',
  'bgm_sector3',
  'bgm_sector4',
  'bgm_sector5',
  'bgm_sector6',
  'bgm_sector7',
  'bgm_sector8',
  'bgm_sector9',
  'bgm_sector10',
  'bgm_boss1',
  'bgm_boss_act',
  'bgm_boss_otakebi',
  'bgm_boss_sovereign',
  'bgm_victory',
  'bgm_gameover',
];

/** Authentic 1990 Fire Shark (Mega Drive) 8-track YM2612 + SN76489 Classic OST. */
export const CLASSIC_TRACK_IDS: readonly TrackId[] = [
  'bgm_classic_s1',
  'bgm_classic_s2',
  'bgm_classic_s3',
  'bgm_classic_s4',
  'bgm_classic_s5',
  'bgm_classic_clear',
  'bgm_classic_victory',
  'bgm_classic_gameover',
];

export const ALL_TRACK_IDS: readonly TrackId[] = [...CORE_TRACK_IDS, ...CLASSIC_TRACK_IDS];

const SECTOR_TRACK_MAP: Readonly<Record<string, TrackId>> = {
  sec_1_emerald_foothills: 'bgm_sector1',
  sec_2_azure_armada: 'bgm_sector2',
  sec_3_foundry_rail: 'bgm_sector3',
  sec_4_scorched_dune: 'bgm_sector4',
  sec_5_frostbound_perimeter: 'bgm_sector5',
  sec_6_sky_citadel: 'bgm_sector6',
  sec_7_volcanic_caldera: 'bgm_sector7',
  sec_8_tempest_trench: 'bgm_sector8',
  sec_9_iron_bastion: 'bgm_sector9',
  sec_10_apex_overlord: 'bgm_sector10',
  classic_s1: 'bgm_classic_s1',
  classic_s2: 'bgm_classic_s2',
  classic_s3: 'bgm_classic_s3',
  classic_s4: 'bgm_classic_s4',
  classic_s5: 'bgm_classic_s5',
  classic_s6: 'bgm_classic_s1',
  classic_s7: 'bgm_classic_s2',
  classic_s8: 'bgm_classic_s3',
  classic_s9: 'bgm_classic_s4',
  classic_s10: 'bgm_classic_s5',
};

const BOSS_TRACK_MAP: Readonly<Record<string, TrackId>> = {
  boss_s1_colossus: 'bgm_boss1',
  boss_s2_dreadnought: 'bgm_boss_act',
  boss_s3_rail_fortress: 'bgm_boss1',
  boss_s4_twin_leviathan: 'bgm_boss_act',
  boss_s5_cryo_carrier: 'bgm_boss1',
  boss_s6_otakebi: 'bgm_boss_otakebi',
  boss_s7_magma_behemoth: 'bgm_boss_act',
  boss_s8_storm_kraken: 'bgm_boss_act',
  boss_s9_aegis_monolith: 'bgm_boss_otakebi',
  boss_s10_crimson_sovereign: 'bgm_boss_sovereign',
  // Authentic 1990 Fire Shark Classic: bosses stay on uninterrupted stage music (no separate boss theme).
  boss_c2_gantry: 'bgm_classic_s2',
  boss_c3_battleship: 'bgm_classic_s3',
  boss_c4_rail_dome: 'bgm_classic_s4',
  boss_c5_hover_tank: 'bgm_classic_s5',
  boss_c6_super_bomber: 'bgm_classic_s1',
  boss_c7_bomber_trio: 'bgm_classic_s2',
  boss_c8_carrier: 'bgm_classic_s3',
  boss_c9_hovercraft_trio: 'bgm_classic_s4',
  boss_c10_mega_fortress: 'bgm_classic_s5',
};

export const TRACK_REGISTRY: Readonly<Record<TrackId, FmTrackDef>> = Object.freeze({
  bgm_title: BGM_TITLE,
  bgm_debrief: BGM_DEBRIEF,
  bgm_sector1: BGM_SECTOR1,
  bgm_sector2: BGM_SECTOR2,
  bgm_sector3: BGM_SECTOR3,
  bgm_sector4: BGM_SECTOR4,
  bgm_sector5: BGM_SECTOR5,
  bgm_sector6: BGM_SECTOR6,
  bgm_sector7: BGM_SECTOR7,
  bgm_sector8: BGM_SECTOR8,
  bgm_sector9: BGM_SECTOR9,
  bgm_sector10: BGM_SECTOR10,
  bgm_boss1: BGM_BOSS1,
  bgm_boss_act: BGM_BOSS_ACT,
  bgm_boss_otakebi: BGM_BOSS_OTAKEBI,
  bgm_boss_sovereign: BGM_BOSS_SOVEREIGN,
  bgm_victory: BGM_VICTORY,
  bgm_gameover: BGM_GAMEOVER,
  bgm_classic_s1: BGM_CLASSIC_S1,
  bgm_classic_s2: BGM_CLASSIC_S2,
  bgm_classic_s3: BGM_CLASSIC_S3,
  bgm_classic_s4: BGM_CLASSIC_S4,
  bgm_classic_s5: BGM_CLASSIC_S5,
  bgm_classic_clear: BGM_CLASSIC_CLEAR,
  bgm_classic_victory: BGM_CLASSIC_VICTORY,
  bgm_classic_gameover: BGM_CLASSIC_GAMEOVER,
});

/** Resolve the stage `TrackId` for any campaign sector (defaults to `bgm_sector1`). */
export function trackForSector(sectorId: string): TrackId {
  return SECTOR_TRACK_MAP[sectorId] ?? 'bgm_sector1';
}

/** Resolve the boss `TrackId` for any campaign boss (defaults to `bgm_boss1`). */
export function trackForBoss(bossId: string): TrackId {
  return BOSS_TRACK_MAP[bossId] ?? 'bgm_boss1';
}

/** Look up the `FmTrackDef` for any canonical `TrackId` (never throws / never returns undefined). */
export function getTrackDef(trackId: TrackId): FmTrackDef {
  return TRACK_REGISTRY[trackId] ?? BGM_SECTOR1;
}
