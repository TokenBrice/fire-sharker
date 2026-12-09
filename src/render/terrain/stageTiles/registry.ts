/**
 * v0.8 stage tile kits (plan §5.3, `?v8art=1` only): the per-stage registry behind `StageTileField`.
 *
 * A Classic stage switches from the legacy `AuthoredTileTerrainField` painter to the committed tile terrain by having
 * an entry here: its tileset + visual map (made by `tools/tilegen/stage/build.mjs <stage>`), an optional decorative
 * landmark pack, and render options. Stages without an entry keep the legacy terrain, and so does every stage with
 * the flag off.
 *
 * Loading is lazy and per stage: the JSON (a plain build asset) is fetched the first time the stage is prepared
 * (`stageTileKitPending`, awaited by `PixiRenderer.prepareSector`), and only the most recently loaded stage stays
 * decoded (≤ 2 MB decoded per active stage, plan §5.3). A field keeps its own reference, so the outgoing stage's
 * data lives exactly as long as its field.
 */
import type { SectorTilemapDef } from '@content/types';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { isV8ArtEnabled } from '../../v8art';
import { GLINT_CELL, GLINT_CHANCE, TILE, type SeaFx } from './geometry';

/** Committed `assets/tiles/<stage>/tileset.json` (fields the runtime reads). */
export interface StageTilesetJson {
  readonly tileCount: number;
  readonly colors: readonly string[];
  /** base64, tileCount × 256 codes */
  readonly tiles: string;
  readonly waterCodes?: readonly [number, number]; // b1: Core water/solid classification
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
  /** Legacy `WaterFilter` shader over the field (the tiles paint opaque authored water: normally off). */
  readonly legacyWaterFilter: boolean;
  /** Legacy L0 light filter sun gradient and cloud shadows (the tiles carry their own light: normally off). */
  readonly legacySunGradient: boolean;
  readonly legacyCloudShadows: boolean;
  /** Procedural canopy sprites on top (painted forest is part of the tiles: normally off). */
  readonly legacyCanopySprites: boolean;
}

export interface StageTileKitDef {
  readonly sectorId: string;
  /** b1: true for Core analytic-field chunk-map kits (registered separately from Classic `registeredStageTileKits`). */
  readonly core?: boolean;
  /** Lazy loader for the committed tileset + map JSON (`stageJsonLoader(new URL(...).href, ...)`: fetched on demand). */
  readonly load: () => Promise<StageTileSources>;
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
  legacyWaterFilter: false,
  legacySunGradient: false,
  legacyCloudShadows: false,
  legacyCanopySprites: false,
};

const def = <T>(m: { default: T }): T => m.default;

/**
 * Fetch a committed JSON asset by URL (`new URL(<path>, import.meta.url)` makes each stage's JSON its own build asset,
 * outside every chunk, so a stage is downloaded and parsed only when it is prepared). Node (tests) imports the file.
 */
export async function fetchJsonAsset<T>(url: string): Promise<T> {
  if (url.startsWith('file:')) return def((await import(/* @vite-ignore */ url)) as { default: T });
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    const meta = comma >= 0 ? url.slice(5, comma) : '';
    const body = comma >= 0 ? url.slice(comma + 1) : '';
    const text = meta.includes(';base64') ? atob(body) : decodeURIComponent(body);
    return JSON.parse(text) as T;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Loader for `assets/tiles/<stage>/tileset.json` + `assets/maps/<stage>.json` given their URLs. */
export const stageJsonLoader = (tilesetUrl: string, mapUrl: string) => async (): Promise<StageTileSources> => {
  const [tileset, map] = await Promise.all([fetchJsonAsset<StageTilesetJson>(tilesetUrl), fetchJsonAsset<StageMapJson>(mapUrl)]);
  return { tileset, map };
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
];

/** A registered kit with its options resolved. */
export interface StageTileKit {
  readonly def: StageTileKitDef;
  readonly options: StageTileKitOptions;
}

const KITS = new Map<string, StageTileKit>();
/** The single decoded stage (the active one); loading another stage replaces it. */
let decoded: StageTileData | null = null;
const loading = new Map<string, Promise<StageTileData | null>>();
const failed = new Set<string>();

/** Register (or replace) a stage kit. Built-in kits are registered at module load; tests may add their own. */
export function registerStageTileKit(kitDef: StageTileKitDef): void {
  KITS.set(kitDef.sectorId, { def: kitDef, options: { ...DEFAULT_STAGE_TILE_OPTIONS, ...kitDef.options } });
  if (decoded?.sectorId === kitDef.sectorId) decoded = null;
  loading.delete(kitDef.sectorId);
  failed.delete(kitDef.sectorId);
}

export function unregisterStageTileKit(sectorId: string): void {
  KITS.delete(sectorId);
  if (decoded?.sectorId === sectorId) decoded = null;
  loading.delete(sectorId);
  failed.delete(sectorId);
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

/** True when a Core sector draws from its chunk-map tile kit: flag on and Core kit registered. */
export function coreStageTilesApply(sectorId: string): boolean {
  return Boolean(KITS.get(sectorId)?.def.core) && isV8ArtEnabled();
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

function b64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Decode one stage's committed JSON (pure; no caching). */
export function decodeStageTiles(kit: StageTileKit, src: StageTileSources): StageTileData {
  const { tileset, map } = src;
  const colors = tileset.colors;
  const palette32 = new Uint32Array(colors.length + 1);
  for (let i = 0; i < colors.length; i++) {
    const v = parseInt(colors[i]!.slice(1, 7), 16);
    palette32[i + 1] = (0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
  }
  const sj = tileset.sea;
  const o = kit.options;
  const sea: SeaFx = {
    size: sj.size, variants: sj.variants, patterns: b64(sj.patterns), lut: Int16Array.from(sj.lut), glint: sj.glint,
    glintCell: o.glintCell, glintChance: o.glintChance,
  };
  // b1: decode Core v4 chunk-map payload when present
  if ('mode' in map && map.mode === 'core') {
    const chunks = new Map<string, DecodedCoreChunk>();
    for (const [id, ch] of Object.entries(map.chunks)) {
      const cs = b64(ch.cells);
      chunks.set(id, {
        id,
        rows: ch.rows,
        loop: Boolean(ch.loop),
        worldOriginY: ch.worldOriginY ?? 0,
        cells: new Uint16Array(cs.buffer, 0, cs.length >> 1),
        landmarks: ch.landmarks,
      });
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
      tiles: b64(tileset.tiles),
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
  const cs = b64(map.cells);
  return {
    sectorId: kit.def.sectorId,
    kit,
    tiles: b64(tileset.tiles),
    tileCount: tileset.tileCount,
    palette32,
    rows: map.rows,
    cells: new Uint16Array(cs.buffer, 0, cs.length >> 1),
    sea,
    landmarks: map.landmarks,
  };
}

/**
 * Plan §5.3 RAM budget metric (≤ 2 MB per active stage): the tileset counted as if decoded to RGBA8 (conservative:
 * it stays 1-byte codes on the CPU) plus the map cells and the sea patterns, which are only ever read as codes.
 */
export const STAGE_TILE_RAM_CAP = 2 * 1024 * 1024;
export function stageTileRamBytes(data: StageTileData): number {
  let chunkBytes = 0; // b1: include decoded Core chunk cell buffers in the 2 MB active-stage cap
  if (data.core) for (const ch of data.core.chunks.values()) chunkBytes += ch.cells.byteLength;
  return data.tileCount * TILE * TILE * 4 + data.sea.patterns.length + data.cells.byteLength + chunkBytes;
}


/** Decoded data of `sectorId` if it is the currently decoded stage. */
export function peekStageTileData(sectorId: string): StageTileData | null {
  return decoded?.sectorId === sectorId ? decoded : null;
}

/** Sector id of the decoded stage, if any (tests / diagnostics). */
export function decodedStageTileSector(): string | null {
  return decoded?.sectorId ?? null;
}

/** Load and decode `sectorId`'s kit (dropping the previously decoded stage). Resolves null without a kit or on error. */
export function loadStageTiles(sectorId: string): Promise<StageTileData | null> {
  const hit = peekStageTileData(sectorId);
  if (hit) return Promise.resolve(hit);
  const kit = KITS.get(sectorId);
  if (!kit || failed.has(sectorId)) return Promise.resolve(null);
  let p = loading.get(sectorId);
  if (!p) {
    p = kit.def.load().then(
      (src) => {
        loading.delete(sectorId);
        if (KITS.get(sectorId) !== kit) return null; // re-registered while loading
        decoded = decodeStageTiles(kit, src);
        return decoded;
      },
      (err: unknown) => {
        loading.delete(sectorId);
        failed.add(sectorId);
        console.warn(`stage tile kit ${sectorId} failed to load; using the legacy terrain`, err);
        return null;
      },
    );
    loading.set(sectorId, p);
  }
  return p;
}

/** True when `sectorId` draws from its tile kit for this tilemap: flag on, kit registered, built-in semantic grid. */
export function stageTilesApply(sectorId: string, tilemap: SectorTilemapDef): boolean {
  return (
    KITS.has(sectorId) &&
    (CLASSIC_TILEMAPS as Readonly<Record<string, SectorTilemapDef | undefined>>)[sectorId] === tilemap &&
    isV8ArtEnabled()
  );
}

/**
 * Promise to await before building `sectorId`'s terrain field, or null when nothing needs loading (flag off, no kit,
 * already decoded, or a previous load failed).
 */
export function stageTileKitPending(sectorId: string): Promise<unknown> | null {
  if (!KITS.has(sectorId) || !isV8ArtEnabled() || peekStageTileData(sectorId) || failed.has(sectorId)) return null;
  return loadStageTiles(sectorId);
}
