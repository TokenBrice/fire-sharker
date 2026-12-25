/**
 * Fire Sharker — 18-Track Core + 8-Track Classic OST Catalog Registry.
 *
 * Maps all 10 Core sectors, all 10 Core bosses, all 10 Classic stages/bosses,
 * and all 26 canonical `TrackId`s cleanly. Every track is a dedicated YM2612
 * composition (no alias fallbacks).
 *
 * Pure data module (`AUDIO_WORKLET_PURE` compliant: zero DOM globals).
 * Runtime startup imports `catalog.ts` + `loader.ts` instead of this eager barrel.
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
import { seedTrackCache } from './loader';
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

export {
  ALL_TRACK_IDS,
  CLASSIC_TRACK_IDS,
  CORE_TRACK_IDS,
  trackForBoss,
  trackForSector,
  trackLoopMode,
  trackThenTrack,
} from './catalog';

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

seedTrackCache(TRACK_REGISTRY);

/** Look up the `FmTrackDef` for any canonical `TrackId` (never throws / never returns undefined). */
export function getTrackDef(trackId: TrackId): FmTrackDef {
  return TRACK_REGISTRY[trackId] ?? BGM_SECTOR1;
}
