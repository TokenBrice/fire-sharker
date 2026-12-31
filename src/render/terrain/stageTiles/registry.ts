/**
 * v0.8 stage tile kits (plan §5.3): the per-stage registry behind `StageTileField` and `CoreStageTileField`.
 *
 * A Classic stage switches from the legacy `AuthoredTileTerrainField` painter to the committed tile terrain by having
 * an entry here: its tileset + visual map (made by `tools/tilegen/stage/build.mjs <stage>`), an optional decorative
 * landmark pack, and render options. Stages without an entry keep the legacy terrain, and so does every stage with
 * the flag off.
 *
 * Loading is lazy and per stage: the JSON (a plain build asset) is fetched the first time the stage is prepared
 * (`stageTileKitPending`, awaited by `PixiRenderer.prepareSector`), with one decoded active kit and one optional upcoming kit.
 * Promoting the upcoming kit releases the outgoing registry reference.
 */
import type { SectorTilemapDef } from '@content/types';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { fetchAsset, withLoadTimeout } from '../../loadTimeout';
import {
  CORE_LINE_CACHE, GLINT_CELL, GLINT_CHANCE, GLINT_UNDO_ENTRIES, MAP_COLS, SEA_FRAMES, SEA_RING_ROWS, SEA_ZONES, SPECIAL_BASE,
  SPECIAL_COUNT, TILE, type SeaFx,
} from './geometry';
import { classicRowCacheBands } from './arenas';
import { stageSeaLightBytes } from './seaLight';

/** Committed `assets/tiles/<stage>/tileset.json` (fields the runtime reads). */
export interface StageTilesetJson {
  readonly tileSize?: number;
  readonly tileCount: number;
  readonly colors: readonly string[];
  /** base64, tileCount × 256 codes */
  readonly tiles: string;
  readonly waterCodes?: readonly [number, number]; // b1: Core water/solid classification
  /** `patterns` is base64, or '' when no tile uses a sea code (>= SPECIAL_BASE). */
  readonly sea: { readonly size: number; readonly variants: number; readonly patterns: string; readonly lut: readonly number[]; readonly glint: readonly number[] };
}

export interface StageLandmark {
  /** `v8_landmark_<type>`; the art is the pack sprite `<spritePrefix><type>`. */
  readonly id: string;
  /** Logical x of the sprite's left edge. */
  readonly x: number;
  /** Stage-local worldY of the sprite's top pixel row. */
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Committed `assets/maps/<stage>.json` (fields the runtime reads). */
export interface StageMapJson {
  readonly cols?: number;
  readonly mode?: 'classic'; // b1: discriminates Classic vs CoreStageMapJson
  readonly rows: number;
  /** base64 little-endian Uint16 tile ids, row-major, map row 0 = south */
  readonly cells: string;
  readonly landmarks: readonly StageLandmark[];
}

// b1: Core sector chunk-map schema (version 4, mode: 'core')
export interface CoreChunkJson {
  readonly rows: number;
  readonly loop?: boolean;
  readonly worldOriginY?: number;
  /** base64 little-endian Uint16 tile ids, row-major, chunk row 0 = south */
  readonly cells: string;
  readonly landmarks: readonly StageLandmark[];
}

export interface CoreSegmentStitchDef {
  readonly filler: string;
  readonly fillerMode?: 'world' | 'segment';
  readonly body?: string;
  readonly bodyMode?: 'replace' | 'overlay';
  readonly seam?: string;
  readonly suppressBridges?: boolean;
  // g6: optional non-looping overlay lead-in chunk + looping overlay body for flying-deck segments over continuous world sky
  readonly overlaySeam?: string;
  readonly overlayLoop?: boolean;
  // end g6
}

export interface CoreStageMapJson {
  readonly version: 4;
  readonly mode: 'core';
  readonly sectorId: string;
  readonly cols: number;
  readonly chunks: Readonly<Record<string, CoreChunkJson>>;
  readonly segments: readonly CoreSegmentStitchDef[];
  // g6: optional palette-code shadow remap when an overlay chunk casts shadow onto underlying world-anchored sky/cloud
  readonly overlayShadow?: { readonly code: number; readonly remap: Readonly<Record<string, number>> };
  // end g6
}

export interface DecodedCoreChunk {
  readonly id: string;
  readonly rows: number;
  readonly loop: boolean;
  readonly worldOriginY: number;
  readonly cells: Uint16Array;
  readonly landmarks: readonly StageLandmark[];
}

export interface CoreStageMapData {
  readonly chunks: ReadonlyMap<string, DecodedCoreChunk>;
  readonly segments: readonly CoreSegmentStitchDef[];
  readonly waterCodes: readonly [number, number];
  // g6
  readonly overlayShadow?: { readonly code: number; readonly remap: Uint8Array };
  // end g6
}
// end b1

export interface StageTileSources {
  readonly tileset: StageTilesetJson;
  readonly map: StageMapJson | CoreStageMapJson; // b1
}

export interface LandmarkPackManifest {
  readonly sprites: readonly { readonly id: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }[];
}

export interface StageTileKitOptions {
  /** Sim ticks per sea weave/foam frame (4 frames) and per glint twinkle step. */
  readonly seaTicksPerFrame: number;
  readonly glintTicksPerStep: number;
  /** Sparse sun glints over open water (cell px, chance /256); `glints: false` turns them off. */
  readonly glints: boolean;
  readonly glintCell: number;
  readonly glintChance: number;
  /** Animated sea layer above the strip (off: the strip's frame-0 sea stays static). */
  readonly animateSea: boolean;
}

export interface StageTileKitDef {
  readonly sectorId: string;
  /** b1: true for Core analytic-field chunk-map kits (registered separately from Classic `registeredStageTileKits`). */
  readonly core?: boolean;
  /** Lazy loader for the committed tileset + map JSON (`stageJsonLoader(new URL(...).href, ...)`: fetched on demand). */
  readonly load: (signal?: AbortSignal) => Promise<StageTileSources>;
  /** Decorative set-pieces: map anchors `v8_landmark_<type>` resolve to sprite `<spritePrefix><type>`. */
  readonly landmarks?: {
    readonly spritePrefix: string;
    /** The pack sheet, used when the sprite is not in the atlas (the v0.8 pack loader normally provides it). */
    readonly imageUrl: string;
    readonly manifest: () => Promise<LandmarkPackManifest>;
  };
  readonly options?: Partial<StageTileKitOptions>;
}

export const DEFAULT_STAGE_TILE_OPTIONS: StageTileKitOptions = {
  seaTicksPerFrame: 10,
  glintTicksPerStep: 14,
  glints: true,
  glintCell: GLINT_CELL,
  glintChance: GLINT_CHANCE,
  animateSea: true,
};

const def = <T>(m: { default: T }): T => m.default;

/**
 * Fetch a committed JSON asset by URL (`new URL(<path>, import.meta.url)` makes each stage's JSON its own build asset,
 * outside every chunk, so a stage is downloaded and parsed only when it is prepared). Node (tests) imports the file.
 */
export async function fetchJsonAsset<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (url.startsWith('file:')) return def((await import(/* @vite-ignore */ url)) as { default: T });
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    const meta = comma >= 0 ? url.slice(5, comma) : '';
    const body = comma >= 0 ? url.slice(comma + 1) : '';
    const text = meta.includes(';base64') ? atob(body) : decodeURIComponent(body);
    return JSON.parse(text) as T;
  }
  return fetchAsset(url, (response) => response.json() as Promise<T>, undefined, signal);
}

/** Loader for `assets/tiles/<stage>/tileset.json` + `assets/maps/<stage>.json` given their URLs. */
export const stageJsonLoader =
  (tilesetUrl: string, mapUrl: string) =>
  async (signal?: AbortSignal): Promise<StageTileSources> => {
    const pair = new AbortController();
    const abort = () => pair.abort(signal?.reason);
    signal?.throwIfAborted();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const [tileset, map] = await Promise.all([
        fetchJsonAsset<StageTilesetJson>(tilesetUrl, pair.signal),
        fetchJsonAsset<StageMapJson | CoreStageMapJson>(mapUrl, pair.signal),
      ]);
      return { tileset, map };
    } catch (err) {
      pair.abort(err);
      throw err;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  };

const BUILTIN_KITS: readonly StageTileKitDef[] = [
  {
    sectorId: 'classic_s2',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s2/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s2.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_',
      imageUrl: new URL('../../../../assets/sprites/pilot-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/pilot-landmarks/manifest.json')),
    },
  },
  // w1 (append): Classic Stage 1 desert airbase (no water: the sea layer and glints stay off)
  {
    sectorId: 'classic_s1',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s1/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s1.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_',
      imageUrl: new URL('../../../../assets/sprites/classic_s1-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s1-landmarks/manifest.json')),
    },
    options: { animateSea: false, glints: false },
  },
  // w3: Classic Stage 3 (tropical archipelago): woven sea with the lagoon layers (tools/tilegen/stage/seaLagoon.mjs);
  // the animated sea overlay repaints every water pixel (weave crest drift, lagoon ripple, surf lap) and keeps glints.
  {
    sectorId: 'classic_s3',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s3/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s3.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s3_',
      imageUrl: new URL('../../../../assets/sprites/classic_s3-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s3-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 10, glints: true, glintCell: 44, glintChance: 36 },
  },
  // w6 (append): Classic Stage 6 "Dunes Maze" — no open water, so the sea layer and glints are off
  {
    sectorId: 'classic_s6',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s6/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s6.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_',
      imageUrl: new URL('../../../../assets/sprites/classic_s6-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s6-landmarks/manifest.json')),
    },
    options: { glints: false, animateSea: false },
  },
  // w9: Classic Stage 9 (Glacier Pipe): no semantic water, so no sea layer or glints
  {
    sectorId: 'classic_s9',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s9/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s9.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s9_',
      imageUrl: new URL('../../../../assets/sprites/classic_s9-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s9-landmarks/manifest.json')),
    },
    options: { glints: false, animateSea: false },
  },
  // a2 (append): Classic Stage 8 (Reef Armada): midnight-cobalt weave + turquoise coral shallows + sea-fort gun platforms
  {
    sectorId: 'classic_s8',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s8/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s8.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s8_',
      imageUrl: new URL('../../../../assets/sprites/classic_s8-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s8-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 10, glints: true, glintCell: 44, glintChance: 34 },
  },
  // end a2
  // b1 (append): Core Sector 2 "Azure Armada" — chunk-map tileset rasterised from Sector2OceanField
  {
    sectorId: 'sec_2_azure_armada',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s2/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s2.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs2_',
      imageUrl: new URL('../../../../assets/sprites/core_s2-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s2-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 10, glints: true, glintCell: 42, glintChance: 40 },
  },
  // end b1
  // t1 (append): Core Sector 1 "Emerald Foothills" — chunk-map tileset rasterised from Sector1TerrainField
  {
    sectorId: 'sec_1_emerald_foothills',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s1/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s1.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs1_',
      imageUrl: new URL('../../../../assets/sprites/core_s1-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s1-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 8, glints: true, glintCell: 28, glintChance: 30 },
  },
  // end t1
  // t3 (append): Core Sector 3 "Foundry Rail Corridor" — coded chunk-map tileset + slow animated molten slag
  {
    sectorId: 'sec_3_foundry_rail',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s3/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s3.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs3_',
      imageUrl: new URL('../../../../assets/sprites/core_s3-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s3-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 22, glints: true, glintCell: 52, glintChance: 26, glintTicksPerStep: 20 },
  },
  // end t3
  // t4 (append): Core Sector 4 "Scorched Dune Bastion" — chunk-map tileset rasterised from Sector4DuneField
  {
    sectorId: 'sec_4_scorched_dune',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s4/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s4.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs4_',
      imageUrl: new URL('../../../../assets/sprites/core_s4-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s4-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 10, glints: true, glintCell: 40, glintChance: 38 },
  },
  // end t4
  // t5 (append): Core Sector 5 "Frostbound Perimeter" — frozen arctic sea & fortress chunk-map tileset
  {
    sectorId: 'sec_5_frostbound_perimeter',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s5/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s5.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs5_',
      imageUrl: new URL('../../../../assets/sprites/core_s5-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s5-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 12, glints: true, glintCell: 48, glintChance: 28 },
  },
  // end t5
  // t7 (append): Classic Stage 7 (Metropolis & Canal): steel-blue terraced blocks, turquoise woven canals, urban landmarks
  {
    sectorId: 'classic_s7',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s7/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s7.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s7_',
      imageUrl: new URL('../../../../assets/sprites/classic_s7-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s7-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 10, glints: true, glintCell: 46, glintChance: 32 },
  },
  // end t7
  // t10 (append): Classic Stage 10 "Citadel Stronghold" — coded terracotta brick & gunmetal fortress, oily green-black moats
  {
    sectorId: 'classic_s10',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s10/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s10.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s10_',
      imageUrl: new URL('../../../../assets/sprites/classic_s10-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s10-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 12, glints: true, glintCell: 56, glintChance: 16 },
  },
  // end t10
  // g4 (append): Classic Stage 4 "Chasm & Rail Yards" — rust-ochre canyon plateau, blue-black chasm, steel rail trusses
  {
    sectorId: 'classic_s4',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s4/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s4.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s4_',
      imageUrl: new URL('../../../../assets/sprites/classic_s4-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s4-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 12, glints: false },
  },
  // end g4
  // g5 (append): Classic Stage 5 "Olive Military Complex" — Mediterranean hill country, olive groves, moats & coded base
  {
    sectorId: 'classic_s5',
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/classic_s5/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/classic_s5.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_s5_',
      imageUrl: new URL('../../../../assets/sprites/classic_s5-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/classic_s5-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 10, glints: true, glintCell: 44, glintChance: 28 },
  },
  // end g5
  // g6 (append): Core Sector 6 "Sky Citadel Otakebi" — 3-plane sky/cloud/flying-fortress chunk-map tileset
  {
    sectorId: 'sec_6_sky_citadel',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s6/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s6.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs6_',
      imageUrl: new URL('../../../../assets/sprites/core_s6-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s6-landmarks/manifest.json')),
    },
    options: { animateSea: false, glints: false },
  },
  // end g6
  // Core Sector 7 "Volcanic Caldera" — obsidian plateau, molten slag channels & smelter furnace deck
  {
    sectorId: 'sec_7_volcanic_caldera',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s7/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s7.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs7_',
      imageUrl: new URL('../../../../assets/sprites/core_s7-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s7-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 22, glints: true, glintCell: 52, glintChance: 24, glintTicksPerStep: 20 },
  },
  // Core Sector 8 "Tempest Trench" — storm sea & twin armored breakwater rigs
  {
    sectorId: 'sec_8_tempest_trench',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s8/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s8.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs8_',
      imageUrl: new URL('../../../../assets/sprites/core_s8-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s8-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 9, glints: true, glintCell: 42, glintChance: 38 },
  },
  // Core Sector 9 "Iron Bastion" — tri-track rail fortress & armored perimeter moats
  {
    sectorId: 'sec_9_iron_bastion',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s9/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s9.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs9_',
      imageUrl: new URL('../../../../assets/sprites/core_s9-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s9-landmarks/manifest.json')),
    },
    options: { animateSea: true, seaTicksPerFrame: 12, glints: true, glintCell: 56, glintChance: 16 },
  },
  // Core Sector 10 "Apex Overlord" — twilight stratosphere clouds & Crimson Sovereign flagship deck
  {
    sectorId: 'sec_10_apex_overlord',
    core: true,
    load: stageJsonLoader(
      new URL('../../../../assets/tiles/core_s10/tileset.json', import.meta.url).href,
      new URL('../../../../assets/maps/core_s10.json', import.meta.url).href,
    ),
    landmarks: {
      spritePrefix: 'v8p_lm_cs10_',
      imageUrl: new URL('../../../../assets/sprites/core_s10-landmarks/landmarks.png', import.meta.url).href,
      manifest: async () => def(await import('../../../../assets/sprites/core_s10-landmarks/manifest.json')),
    },
    options: { animateSea: false, glints: false },
  },
];

/** A registered kit with its options resolved. */
export interface StageTileKit {
  readonly def: StageTileKitDef;
  readonly options: StageTileKitOptions;
}

const KITS = new Map<string, StageTileKit>();
/** The single decoded stage (the active one); loading another stage replaces it. */
let decoded: StageTileData | null = null;
let latestTileRequestSeq = 0;
const tileLatestReqSeq = new Map<string, number>();
const loading = new Map<string, Promise<StageTileData | null>>();
let prefetched: StageTileData | null = null;
let prefetch: { sectorId: string; promise: Promise<StageTileData | null> } | null = null;

export function releaseStageTileCaches(): void {
  latestTileRequestSeq++;
  tileLatestReqSeq.clear();
  loading.clear();
  decoded = null;
  prefetched = null;
  prefetch = null;
}

function invalidateKit(sectorId: string): void {
  if (decoded?.sectorId === sectorId) decoded = null;
  if (prefetched?.sectorId === sectorId) prefetched = null;
  if (prefetch?.sectorId === sectorId) prefetch = null;
  loading.delete(sectorId);
  tileLatestReqSeq.delete(sectorId);
}

/** Bounded retry attempts for transient tile-kit load failures (total attempts = 1 + STAGE_TILE_MAX_RETRIES). */
export const STAGE_TILE_MAX_RETRIES = 2;
const DEFAULT_STAGE_TILE_RETRY_BASE_MS = 100;
let tileRetryBaseDelayMs = DEFAULT_STAGE_TILE_RETRY_BASE_MS;

/** Test-only helper to override tile-kit retry backoff delay in ms (pass `null` to restore). */
export function setStageTileRetryDelayMsForTest(delayMs: number | null): void {
  tileRetryBaseDelayMs = delayMs ?? DEFAULT_STAGE_TILE_RETRY_BASE_MS;
}

async function tileDelayMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** Register (or replace) a stage kit. Built-in kits are registered at module load; tests may add their own. */
export function registerStageTileKit(kitDef: StageTileKitDef): void {
  KITS.set(kitDef.sectorId, { def: kitDef, options: { ...DEFAULT_STAGE_TILE_OPTIONS, ...kitDef.options } });
  invalidateKit(kitDef.sectorId);
}

export function unregisterStageTileKit(sectorId: string): void {
  KITS.delete(sectorId);
  invalidateKit(sectorId);
}

for (const k of BUILTIN_KITS) registerStageTileKit(k);

export function stageTileKit(sectorId: string): StageTileKit | null {
  return KITS.get(sectorId) ?? null;
}

export function registeredStageTileKits(): readonly string[] {
  return [...KITS.values()].filter((k) => !k.def.core).map((k) => k.def.sectorId); // b1: keep Classic list unchanged
}

// b1: Core stage tile kit registry helpers
export function registeredCoreStageTileKits(): readonly string[] {
  return [...KITS.values()].filter((k) => Boolean(k.def.core)).map((k) => k.def.sectorId);
}

/** True when a Core sector draws from its chunk-map tile kit: Core kit registered. */
export function coreStageTilesApply(sectorId: string): boolean {
  return Boolean(KITS.get(sectorId)?.def.core);
}
// end b1

/** Decoded tileset + map of one stage (~0.4 MB for Classic Stage 2). */
export interface StageTileData {
  readonly sectorId: string;
  readonly kit: StageTileKit;
  readonly tiles: Uint8Array; // tileCount × 256 codes (palette codes, or sea codes >= SPECIAL_BASE)
  readonly tileCount: number;
  /** Opaque ABGR (little-endian RGBA) per palette code; code 0 unused. */
  readonly palette32: Uint32Array;
  readonly rows: number;
  /** Tile id per map cell, row-major, map row 0 = south. */
  readonly cells: Uint16Array;
  readonly sea: SeaFx;
  readonly landmarks: readonly StageLandmark[];
  /** b1: decoded Core chunk-map payload (undefined for Classic fixed-length stages). */
  readonly core?: CoreStageMapData;
}

function b64(s: string, bytes: number): Uint8Array {
  if (typeof s !== 'string' || s.length !== 4 * Math.ceil(bytes / 3)) throw new Error('Invalid tile base64 length');
  const bin = atob(s);
  if (bin.length !== bytes) throw new Error('Invalid tile byte length');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Decode one stage's committed JSON (pure; no caching). */
export function decodeStageTiles(kit: StageTileKit, src: StageTileSources): StageTileData {
  const { tileset, map } = src;
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  if ((map.mode ?? 'classic') !== (kit.def.core ? 'core' : 'classic')) throw new Error('Invalid stage map mode');
  if (!positive(tileset.tileCount) || tileset.tileCount > 65536 ||
      (tileset.tileSize !== undefined && tileset.tileSize !== TILE) ||
      (map.cols !== undefined && map.cols !== MAP_COLS) ||
      !positive(tileset.sea.size) || !positive(tileset.sea.variants)) throw new Error('Invalid stage dimensions');
  const tiles = b64(tileset.tiles, tileset.tileCount * TILE * TILE);
  const cellsFor = (chunk: CoreChunkJson | StageMapJson) => {
    if (!positive(chunk.rows) || !Array.isArray(chunk.landmarks)) throw new Error('Invalid stage rows or landmarks');
    const bytes = b64(chunk.cells, chunk.rows * MAP_COLS * 2);
    const cells = new Uint16Array(bytes.buffer);
    for (const id of cells) if (id >= tileset.tileCount) throw new Error('Stage tile index out of bounds');
    return cells;
  };
  const colors = tileset.colors;
  if (!Array.isArray(colors) || !colors.length || colors.length >= SPECIAL_BASE) throw new Error('Invalid stage palette');
  for (const color of colors) {
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Invalid stage palette color');
  }
  const palette32 = new Uint32Array(colors.length + 1);
  for (let i = 0; i < colors.length; i++) {
    const v = parseInt(colors[i]!.slice(1, 7), 16);
    palette32[i + 1] = (0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
  }
  const sj = tileset.sea;
  // Dry stages ship no weave. Any other length is an error, and so is a sea code with nothing to resolve against.
  if (sj.patterns === '' && tiles.some(code => code >= SPECIAL_BASE)) throw new Error('Missing sea patterns for sea tile codes');
  const patterns = sj.patterns === '' ? new Uint8Array(0) : b64(sj.patterns, sj.size * sj.size * sj.variants * SEA_FRAMES * SEA_ZONES);
  if (!Array.isArray(sj.lut) || sj.lut.length !== SPECIAL_COUNT * SEA_FRAMES) throw new Error('Invalid sea lookup length');
  // resolveSea reads a direct palette index or -(zone + 1) for every frame. Zero marks unused slots.
  const validCodes = new Uint8Array(256);
  validCodes.fill(1, 1, colors.length + 1);
  for (let slot = 0; slot < SPECIAL_COUNT; slot++) {
    let used = true;
    for (let frame = 0; frame < SEA_FRAMES; frame++) {
      const v = sj.lut[slot * SEA_FRAMES + frame]!;
      if (!Number.isInteger(v) || v < -SEA_ZONES || v > colors.length) throw new Error('Invalid sea lookup code');
      if (v === 0) used = false;
    }
    if (used) validCodes[SPECIAL_BASE + slot] = 1;
  }
  for (const code of tiles) if (!validCodes[code]) throw new Error('Invalid stage tile code');
  for (const code of patterns) if (!code || code > colors.length) throw new Error('Invalid sea pattern code');
  const o = kit.options;
  const sea: SeaFx = {
    size: sj.size, variants: sj.variants, patterns, lut: Int16Array.from(sj.lut), glint: sj.glint,
    glintCell: o.glintCell, glintChance: o.glintChance,
  };
  // b1: decode Core v4 chunk-map payload when present
  if ('mode' in map && map.mode === 'core') {
    const chunks = new Map<string, DecodedCoreChunk>();
    for (const [id, ch] of Object.entries(map.chunks)) {
      chunks.set(id, {
        id,
        rows: ch.rows,
        loop: Boolean(ch.loop),
        worldOriginY: ch.worldOriginY ?? 0,
        cells: cellsFor(ch),
        landmarks: ch.landmarks,
      });
    }
    if (map.version !== 4 || map.cols !== MAP_COLS || !Array.isArray(map.segments) || !map.segments.length) {
      throw new Error('Invalid Core stage map');
    }
    for (const segment of map.segments) {
      if (!chunks.has(segment.filler)) throw new Error('Missing filler chunk');
      for (const ref of [segment.body, segment.seam, segment.overlaySeam]) {
        if (ref !== undefined && !chunks.has(ref)) throw new Error('Missing stage chunk');
      }
    }
    // g6: decode optional overlayShadow remap into a 256-entry LUT
    let overlayShadow: CoreStageMapData['overlayShadow'];
    if (map.overlayShadow) {
      const remap = new Uint8Array(256);
      for (const [k, v] of Object.entries(map.overlayShadow.remap)) remap[Number(k) & 255] = v & 255;
      overlayShadow = { code: map.overlayShadow.code, remap };
    }
    // end g6
    return {
      sectorId: kit.def.sectorId,
      kit,
      tiles,
      tileCount: tileset.tileCount,
      palette32,
      rows: 0,
      cells: new Uint16Array(0),
      sea,
      landmarks: [],
      core: {
        chunks,
        segments: map.segments,
        waterCodes: tileset.waterCodes ?? [2, 13],
        ...(overlayShadow ? { overlayShadow } : {}), // g6
      },
    };
  }
  // end b1
  return {
    sectorId: kit.def.sectorId,
    kit,
    tiles,
    tileCount: tileset.tileCount,
    palette32,
    rows: map.rows,
    cells: cellsFor(map),
    sea,
    landmarks: map.landmarks,
  };
}

/** RAM budget per active stage. The largest stage (Classic S5) holds about 1.27 MiB. */
export const STAGE_TILE_RAM_CAP = Math.floor(1.31 * 1024 * 1024);

/**
 * CPU typed-array bytes an active stage holds: the decoded kit, the field's composed-row cache and, for animated seas,
 * the overlay's RGBA ring, glint undo log and light map. Excludes the semantic tilemaps, which `content/` keeps loaded for
 * every stage.
 */
export function stageTileRamBytes(data: StageTileData): number {
  const { core, sea } = data;
  const rowBytes = MAP_COLS * TILE;
  let bytes = data.tiles.byteLength + data.palette32.byteLength + data.cells.byteLength + sea.patterns.byteLength + sea.lut.byteLength;
  if (core) {
    for (const ch of core.chunks.values()) bytes += ch.cells.byteLength;
    bytes += (core.overlayShadow?.remap.byteLength ?? 0) + CORE_LINE_CACHE * (rowBytes + 4) + rowBytes;
  } else {
    bytes += classicRowCacheBands(data.sectorId) * (rowBytes * TILE + 4);
  }
  if (data.kit.options.animateSea) {
    bytes += SEA_RING_ROWS * rowBytes * 4 + GLINT_UNDO_ENTRIES * 12 + stageSeaLightBytes(data.sectorId);
  }
  return bytes;
}

/** Decoded data of `sectorId` if it is the currently decoded stage. */
export function peekStageTileData(sectorId: string): StageTileData | null {
  return decoded?.sectorId === sectorId ? decoded : null;
}

/** Sector id of the decoded stage, if any (tests / diagnostics). */
export function decodedStageTileSector(): string | null {
  return decoded?.sectorId ?? null;
}

/** Warm one upcoming stage without displacing the active stage. */
export function prefetchStageTiles(sectorId: string): void {
  const kit = KITS.get(sectorId);
  if (!kit || decoded?.sectorId === sectorId || prefetched?.sectorId === sectorId ||
      prefetch?.sectorId === sectorId || loading.has(sectorId)) return;
  prefetched = null;
  const promise = withLoadTimeout(signal => kit.def.load(signal))
    .then(src => KITS.get(sectorId) === kit ? decodeStageTiles(kit, src) : null)
    .catch(() => null)
    .then(data => {
      if (prefetch?.promise === promise) {
        prefetched = data;
        prefetch = null;
      }
      return data;
    });
  prefetch = { sectorId, promise };
}

export function consumeStageTileData(sectorId: string): StageTileData | null {
  if (prefetched?.sectorId === sectorId) {
    decoded = prefetched;
    prefetched = null;
  }
  if (decoded?.sectorId !== sectorId) return null;
  tileLatestReqSeq.set(sectorId, ++latestTileRequestSeq);
  return decoded;
}

/** Load and decode a registered stage. Only the latest request can replace the active kit. */
export function loadStageTiles(sectorId: string): Promise<StageTileData | null> {
  const kit = KITS.get(sectorId);
  if (!kit) return Promise.resolve(null);
  const hit = consumeStageTileData(sectorId);
  if (hit) return Promise.resolve(hit);
  tileLatestReqSeq.set(sectorId, ++latestTileRequestSeq);
  let p = loading.get(sectorId);
  if (!p) {
    const warm = prefetch?.sectorId === sectorId ? prefetch.promise : null;
    if (warm) prefetch = null;
    const current = () => KITS.get(sectorId) === kit && tileLatestReqSeq.get(sectorId) === latestTileRequestSeq &&
      loading.get(sectorId) === req;
    const req: Promise<StageTileData | null> = (async (): Promise<StageTileData | null> => {
      if (warm) {
        const data = await warm;
        if (!current()) return data;
        if (data) {
          decoded = data;
          return data;
        }
      }
      let lastErr: unknown;
      const maxAttempts = STAGE_TILE_MAX_RETRIES + 1;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (KITS.get(sectorId) !== kit) return null; // re-registered while loading
        if (attempt > 0) {
          if (!current()) return null;
          await tileDelayMs(tileRetryBaseDelayMs * (1 << (attempt - 1)));
          if (!current()) return null;
        }
        try {
          const src = await withLoadTimeout((signal) => kit.def.load(signal));
          if (KITS.get(sectorId) !== kit) return null;
          const data = decodeStageTiles(kit, src);
          // Only commit to the module-global decoded slot for the latest requested stage so an older, slower
          // load finishing last cannot overwrite a newer stage's decoded tile data.
          if (current()) {
            decoded = data;
          }
          return data;
        } catch (err: unknown) {
          lastErr = err;
        }
      }
      console.warn(
        `stage tile kit ${sectorId} failed to load after ${maxAttempts} attempts; using neutral ground fallback`,
        lastErr,
      );
      return null;
    })().finally(() => {
      if (loading.get(sectorId) === req) loading.delete(sectorId);
    });
    loading.set(sectorId, req);
    p = req;
  }
  return p;
}

/** True when `sectorId` draws from its tile kit for this tilemap: kit registered and built-in semantic grid. */
export function stageTilesApply(sectorId: string, tilemap: SectorTilemapDef): boolean {
  return (
    KITS.has(sectorId) &&
    (CLASSIC_TILEMAPS as Readonly<Record<string, SectorTilemapDef | undefined>>)[sectorId] === tilemap
  );
}

/**
 * Promise to await before building `sectorId`'s terrain field, or null when nothing needs loading (no kit
 * or already decoded). Failed loads are never cached, so a subsequent retry or re-entry attempts again.
 */
export function stageTileKitPending(sectorId: string): Promise<StageTileData | null> | null {
  if (!KITS.has(sectorId) || consumeStageTileData(sectorId)) return null;
  return loadStageTiles(sectorId);
}
