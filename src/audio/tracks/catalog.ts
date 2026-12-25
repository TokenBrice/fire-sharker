/**
 * Fire Sharker — Pure Track-ID Catalog & Sector/Boss Music Mapping.
 *
 * Lightweight metadata-only module (zero track-data imports, zero DOM globals)
 * so Flight Deck startup can resolve track IDs and loop/chaining rules without
 * bundling all 26 FM/stream compositions eagerly.
 */
import type { TrackId, TrackLoopMode } from '../types';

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

const ONCE_TRACKS: ReadonlySet<TrackId> = new Set<TrackId>([
  'bgm_victory',
  'bgm_gameover',
  'bgm_classic_victory',
  'bgm_classic_gameover',
]);

const THEN_TRACK_MAP: Readonly<Partial<Record<TrackId, TrackId>>> = {
  bgm_victory: 'bgm_debrief',
  bgm_gameover: 'bgm_debrief',
  bgm_classic_victory: 'bgm_debrief',
};

/** Resolve the stage `TrackId` for any campaign sector (defaults to `bgm_sector1`). */
export function trackForSector(sectorId: string): TrackId {
  return SECTOR_TRACK_MAP[sectorId] ?? 'bgm_sector1';
}

/** Resolve the boss `TrackId` for any campaign boss (defaults to `bgm_boss1`). */
export function trackForBoss(bossId: string): TrackId {
  return BOSS_TRACK_MAP[bossId] ?? 'bgm_boss1';
}

/** Loop mode metadata for any canonical `TrackId` without loading its full composition. */
export function trackLoopMode(trackId: TrackId): TrackLoopMode {
  return ONCE_TRACKS.has(trackId) ? 'once' : 'loop';
}

/** Follow-up `TrackId` played when a one-shot track ends, or `null` if none. */
export function trackThenTrack(trackId: TrackId): TrackId | null {
  return THEN_TRACK_MAP[trackId] ?? null;
}
