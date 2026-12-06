/**
 * Fire Sharker v1.0 — 13-Track OST Catalog Registry.
 *
 * Maps all 6 sectors, all 6 bosses, and all 13 canonical `TrackId`s cleanly.
 * Act I / Act II sector themes (`bgm_sector1..4`) and the shared Act climax boss theme
 * (`bgm_boss_act`) are dedicated YM2612 compositions. Tracks whose compositions land in W4C
 * (S5 / S6 / Otakebi / Title / Victory / GameOver stingers) fall back gracefully to existing
 * tracks with distinct `id`s (one-shot `loopMode: 'once'` + `thenTrack: 'bgm_hangar'` for the
 * stingers), guaranteeing zero missing-track crashes.
 *
 * Pure data module (`AUDIO_WORKLET_PURE` compliant: zero DOM globals).
 */
import { BGM_BOSS_SECTOR, type FmTrackDef, type TrackId } from '../types';
import { BGM_BOSS_ACT } from './bosses';
import { BGM_HANGAR } from './hangar';
import { BGM_BOSS1, BGM_SECTOR1 } from './sector1';
import { BGM_SECTOR2 } from './sector2';
import { BGM_SECTOR3 } from './sector3';
import { BGM_SECTOR4 } from './sector4';

export const ALL_TRACK_IDS: readonly TrackId[] = [
  'bgm_title',
  'bgm_hangar',
  'bgm_sector1',
  'bgm_sector2',
  'bgm_sector3',
  'bgm_sector4',
  'bgm_sector5',
  'bgm_sector6',
  'bgm_boss1',
  'bgm_boss_act',
  'bgm_boss_otakebi',
  'bgm_victory',
  'bgm_gameover',
];

const SECTOR_TRACK_MAP: Readonly<Record<string, TrackId>> = {
  sec_1_emerald_foothills: 'bgm_sector1',
  sec_2_azure_armada: 'bgm_sector2',
  sec_3_foundry_rail: 'bgm_sector3',
  sec_4_scorched_dune: 'bgm_sector4',
  sec_5_frostbound_perimeter: 'bgm_sector5',
  sec_6_sky_citadel: 'bgm_sector6',
};

const BOSS_TRACK_MAP: Readonly<Record<string, TrackId>> = {
  boss_s1_colossus: BGM_BOSS_SECTOR,
  boss_s2_dreadnought: 'bgm_boss_act',
  boss_s3_rail_fortress: BGM_BOSS_SECTOR,
  boss_s4_twin_leviathan: 'bgm_boss_act',
  boss_s5_cryo_carrier: BGM_BOSS_SECTOR,
  boss_s6_otakebi: 'bgm_boss_otakebi',
};

function aliasTrack(
  base: FmTrackDef,
  id: TrackId,
  extra?: Pick<FmTrackDef, 'loopMode' | 'thenTrack'>,
): FmTrackDef {
  return extra ? { ...base, id, ...extra } : { ...base, id };
}

export const TRACK_REGISTRY: Readonly<Record<TrackId, FmTrackDef>> = Object.freeze({
  bgm_title: aliasTrack(BGM_HANGAR, 'bgm_title'),
  bgm_hangar: BGM_HANGAR,
  bgm_sector1: BGM_SECTOR1,
  bgm_sector2: BGM_SECTOR2,
  bgm_sector3: BGM_SECTOR3,
  bgm_sector4: BGM_SECTOR4,
  bgm_sector5: aliasTrack(BGM_SECTOR1, 'bgm_sector5'),
  bgm_sector6: aliasTrack(BGM_SECTOR1, 'bgm_sector6'),
  bgm_boss1: BGM_BOSS1,
  bgm_boss_act: BGM_BOSS_ACT,
  bgm_boss_otakebi: aliasTrack(BGM_BOSS1, 'bgm_boss_otakebi'),
  bgm_victory: aliasTrack(BGM_HANGAR, 'bgm_victory', { loopMode: 'once', thenTrack: 'bgm_hangar' }),
  bgm_gameover: aliasTrack(BGM_HANGAR, 'bgm_gameover', { loopMode: 'once', thenTrack: 'bgm_hangar' }),
});

/** Resolve the stage `TrackId` for any campaign sector (defaults to `bgm_sector1`). */
export function trackForSector(sectorId: string): TrackId {
  return SECTOR_TRACK_MAP[sectorId] ?? 'bgm_sector1';
}

/** Resolve the boss `TrackId` for any campaign boss (defaults to `bgm_boss1`). */
export function trackForBoss(bossId: string): TrackId {
  return BOSS_TRACK_MAP[bossId] ?? BGM_BOSS_SECTOR;
}

/** Look up the `FmTrackDef` for any canonical `TrackId` (never throws / never returns undefined). */
export function getTrackDef(trackId: TrackId): FmTrackDef {
  return TRACK_REGISTRY[trackId] ?? BGM_SECTOR1;
}
