/**
 * Fire Sharker — On-Demand Audio Track Loader.
 *
 * Keeps `BGM_TITLE` eagerly available for instant Flight Deck audio while
 * dynamically importing sector, boss, debrief, and Classic FM tracks on demand
 * and caching them in memory. Pure ESM (`AUDIO_WORKLET_PURE` compliant: zero DOM globals).
 */
import type { FmTrackDef, TrackId } from '../types';
import { BGM_GAMEOVER, BGM_TITLE, BGM_VICTORY } from './ui';

export { BGM_TITLE } from './ui';

const loadedTracks = new Map<TrackId, FmTrackDef>([
  ['bgm_title', BGM_TITLE],
  ['bgm_victory', BGM_VICTORY],
  ['bgm_gameover', BGM_GAMEOVER],
]);
const inflightLoads = new Map<TrackId, Promise<FmTrackDef>>();

/** Synchronous cache lookup (always hits for `bgm_title` and any previously loaded/seeded track). */
export function peekLoadedTrack(id: TrackId): FmTrackDef | undefined {
  return loadedTracks.get(id);
}

/** Seed the cache from a synchronous registry (used by `registry.ts` for tests; unreferenced in production). */
export function seedTrackCache(tracks: Readonly<Record<TrackId, FmTrackDef>>): void {
  for (const key in tracks) {
    const id = key as TrackId;
    if (!loadedTracks.has(id)) loadedTracks.set(id, tracks[id]);
  }
}

function importTrackDef(id: TrackId): Promise<FmTrackDef> {
  switch (id) {
    case 'bgm_title':
      return Promise.resolve(BGM_TITLE);
    case 'bgm_victory':
      return Promise.resolve(BGM_VICTORY);
    case 'bgm_gameover':
      return Promise.resolve(BGM_GAMEOVER);
    case 'bgm_debrief':
      return import('./debrief').then((m) => m.BGM_DEBRIEF);
    case 'bgm_sector1':
      return import('./sector1').then((m) => m.BGM_SECTOR1);
    case 'bgm_boss1':
      return import('./sector1').then((m) => m.BGM_BOSS1);
    case 'bgm_sector2':
      return import('./sector2').then((m) => m.BGM_SECTOR2);
    case 'bgm_sector3':
      return import('./sector3').then((m) => m.BGM_SECTOR3);
    case 'bgm_sector4':
      return import('./sector4').then((m) => m.BGM_SECTOR4);
    case 'bgm_sector5':
      return import('./sector5').then((m) => m.BGM_SECTOR5);
    case 'bgm_sector6':
      return import('./sector6').then((m) => m.BGM_SECTOR6);
    case 'bgm_sector7':
      return import('./sector7').then((m) => m.BGM_SECTOR7);
    case 'bgm_sector8':
      return import('./sector8').then((m) => m.BGM_SECTOR8);
    case 'bgm_sector9':
      return import('./sector9').then((m) => m.BGM_SECTOR9);
    case 'bgm_sector10':
      return import('./sector10').then((m) => m.BGM_SECTOR10);
    case 'bgm_boss_act':
      return import('./bosses').then((m) => m.BGM_BOSS_ACT);
    case 'bgm_boss_otakebi':
      return import('./bosses').then((m) => m.BGM_BOSS_OTAKEBI);
    case 'bgm_boss_sovereign':
      return import('./bosses').then((m) => m.BGM_BOSS_SOVEREIGN);
    case 'bgm_classic_s1':
      return import('./classic/stage1').then((m) => m.BGM_CLASSIC_S1);
    case 'bgm_classic_s2':
      return import('./classic/stage2').then((m) => m.BGM_CLASSIC_S2);
    case 'bgm_classic_s3':
      return import('./classic/stage3').then((m) => m.BGM_CLASSIC_S3);
    case 'bgm_classic_s4':
      return import('./classic/stage4').then((m) => m.BGM_CLASSIC_S4);
    case 'bgm_classic_s5':
      return import('./classic/stage5').then((m) => m.BGM_CLASSIC_S5);
    case 'bgm_classic_clear':
      return import('./classic/endings').then((m) => m.BGM_CLASSIC_CLEAR);
    case 'bgm_classic_victory':
      return import('./classic/endings').then((m) => m.BGM_CLASSIC_VICTORY);
    case 'bgm_classic_gameover':
      return import('./classic/endings').then((m) => m.BGM_CLASSIC_GAMEOVER);
  }
}

/** Load and cache any canonical `FmTrackDef` on demand. */
export function loadTrackDef(id: TrackId): Promise<FmTrackDef> {
  const cached = loadedTracks.get(id);
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = inflightLoads.get(id);
  if (pending !== undefined) return pending;
  const req = importTrackDef(id).then(
    (def) => {
      loadedTracks.set(id, def);
      inflightLoads.delete(id);
      return def;
    },
    (err) => {
      inflightLoads.delete(id);
      throw err;
    },
  );
  inflightLoads.set(id, req);
  return req;
}
