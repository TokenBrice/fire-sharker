// v0.8 stage tile kits (plan §5.3, G1): for every registered stage, the committed tileset + visual map from
// tools/tilegen/stage/build.mjs and its decorative landmark pack. Tests never run the generators: they check the
// committed assets and the runtime blit (`node tools/tilegen/stage/build.mjs <stage> --check` asserts regeneration).
// Adding a stage: register its kit (src/render/terrain/stageTiles/registry.ts) and add a row to STAGES below.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { settleBossOutcome } from '@sim/systems/boss';
import { stepWorld } from '@sim/step';
import { createWorldFromV07Init, createV07WorldInit } from '../sim/bots/campaignBots';
import { RENDER_W } from '@content/display';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { CLASSIC_SECTORS } from '@content/classic/index';
import type { ClassicSectorId, ScrollSpawnEventDef, SectorId } from '@content/types';
import { biomeForSector } from '@render/biomes';
import { isInForbiddenBulletBand } from '@render/palette';
import { getTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
import { AuthoredTileTerrainField } from '@render/terrain/authoredTileField';
import { MAP_COLS, SEA_FRAMES, SEA_RING_ROWS, SEA_ZONES, SPECIAL_BASE, SPECIAL_COUNT, forEachGlint, locatePixel, resolveSea } from '@render/terrain/stageTiles/geometry';
import {
  STAGE_TILE_RAM_CAP, consumeStageTileData, decodeStageTiles, decodedStageTileSector, loadStageTiles, peekStageTileData, prefetchStageTiles,
  registerStageTileKit, registeredCoreStageTileKits, registeredStageTileKits, releaseStageTileCaches,
  setStageTileRetryDelayMsForTest, stageTileKit, stageTileKitPending, stageTileRamBytes, unregisterStageTileKit, type StageLandmark, type StageMapJson, type StageTilesetJson,
} from '@render/terrain/stageTiles/registry';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { SeaLight } from '@render/terrain/stageTiles/seaLight';
import { StageTileField, stageRowAt } from '@render/terrain/stageTiles/stageTileField';
import { StageTileOverlay, landmarkSpriteId } from '@render/terrain/stageTiles/stageTileOverlay';
import { decodePng } from '../../tools/gfx/png.mjs';

interface StageExpect {
  readonly sectorId: ClassicSectorId;
  readonly palette: string;
  readonly subPalettes: readonly string[];
  readonly landmarkPack: string;
  /** sha256 of tileset.png, tileset.json, map json, landmark png, landmark manifest. This table is their only pin. */
  readonly hashes: readonly [string, string, string, string, string];
  readonly landmarks: { readonly min: number; readonly max: number; readonly types: number };
  /** worldRow2x of a 160-row band that crosses several materials (runtime blit test). */
  readonly blitRow2x: number;
  /** w1: pack sprite ids exempt from the enemy look-alike name check (reviewed decorative designs). */
  readonly lookAlikeOk?: RegExp;
  /** w1: pack sprite ids allowed a few hazard-yellow pixels (flagged to the pack owner for a recolour). */
  readonly hazardYellowOk?: RegExp;
  /** w3: landmark types that stand wholly on open water (on a shoal) instead of touching semantic land. */
  readonly seaLandmarks?: readonly string[];
}

const STAGES: readonly StageExpect[] = [
  {
    sectorId: 'classic_s2',
    palette: 'assets/palettes/classic_s2.json',
    subPalettes: ['sea', 'vegetation', 'ground'],
    landmarkPack: 'assets/sprites/pilot-landmarks',
    hashes: [ // pixellab-w3b: classic_s2 2 Wang sets + 3 apron/pad plates
      '92fa5df2af411d69755c34a36a6c5916b6faf10c876c4ad4b7165558a3b60dd5',
      'f4e18a81e551d1b492f9f9095e2d81016f915c6a1a5469612eeaeda4644b8a1f',
      '17c06de062df71433734cfa2a9357472b33106efc6c95b9c126ab21339668139',
      // q6: re-pinned pilot-landmarks (non-lookalike harbour gantry crane + selective outlines)
      '9a8d85bbf969f5b50b6cb92a094ee0b56fa9532bf9486152a3cf83a8b9385f45',
      '670013eaf8978526a10ca614eacee4fc095881e42802052d5aac58c0b6ef21dd',
      // end q6
    ],
    landmarks: { min: 10, max: 14, types: 6 },
    blitRow2x: 3200, // crosses the coast north of the forest
  },
  // w1 (append): Classic Stage 1 desert airbase (no water; its inert sea code is never drawn)
  {
    sectorId: 'classic_s1',
    palette: 'assets/palettes/classic_s1.json',
    subPalettes: ['desert', 'rock', 'hardstand'],
    landmarkPack: 'assets/sprites/classic_s1-landmarks',
    hashes: [ // P2-E (N03-6): stripped #e8c282 pad on s1_wreck, flipped middle runway crater, feathered tarmac_patch, softened nb3_s1_basalt contrast
      '5b9642a398f9ddfd00b7eef3c82f3c3bc7747b2e6b9ef17b144dbdd19258ce91',
      'd8ccd0b6ded834df57876926351f9716de90e42ad4784b67fc0d2a23f24bec28',
      'f95ad795e600c807c83c5f2a9a38c938c773793a92a79780f532dd6b44688cd3',
      '18580f18399f31b19d0cf221719b0c83a01258a4567522a4325c6bfd2cb9fbab',
      '1a7acdee4e2aa35d3fa33e986d559569195e4e932cad13a1528664f0a80ca3d4',
    ], // end P2-E
    landmarks: { min: 8, max: 14, types: 6 },
    blitRow2x: 3200, // canyon: rock mesas, a gun-port wall, sand
    // f3: no exemptions any more (hangar row renamed vault_sheds with muted brick bands; the transport's chocks recoloured)
  },
  // w3: Classic Stage 3 (tropical archipelago, tools/tilegen/stage/configs/classic_s3.mjs + seaLagoon.mjs)
  {
    sectorId: 'classic_s3',
    palette: 'assets/palettes/classic_s3.json',
    subPalettes: ['sea', 'vegetation', 'ground'],
    landmarkPack: 'assets/sprites/classic_s3-landmarks',
    hashes: [ // P2-E (N03-5): swapped start sandbar SEA_FOAM oval to REEF/SHELF + staggered D5 weave localY across sea variants
      'b1edcdde68bd5214d727ee373950327653e57aa631e3ed6f37146000306c2d4e',
      '108d24ed30386cf8f68224cd9892d77844dd6620b4fc1c68b5c6210ec1a34a1c',
      '37f4fdda9eb8ae0a098b1eba9898dc06534153633bf2bbf5b44d25a25f5c935d',
      'e8f63abb030fdcee50550453495f33aa7eff56d81d4bcc22c92317047a5d55b7',
      'b85f6ae4e2355c5cb9b62994013637f18d940b72957927920e4b7f7d8068b948',
    ],
    landmarks: { min: 10, max: 14, types: 6 },
    blitRow2x: 4060, // crosses the first island's south coast (lagoon, surf, beach, jungle)
    seaLandmarks: ['rock_stacks', 'lighthouse_rock', 'sea_fort_ruin', 'beached_wreck', 'atoll_palms', 'watchtower_cay', 'coral_arch_islet'], // end p3
  },
  // w6 (append): Classic Stage 6 "Dunes Maze" (no water; rampart maze painted by the config's landPass)
  {
    sectorId: 'classic_s6',
    palette: 'assets/palettes/classic_s6.json',
    subPalettes: ['sand', 'ground', 'oasis', 'walls', 'well'],
    landmarkPack: 'assets/sprites/classic_s6-landmarks',
    hashes: [ // pixellab-w3b: re-pinned classic_s6 after 2 calm sand patches + 4 new landmarks
      '0839c1bbd57429eb2c4e053c92dcaee2dfcb9946e50138bb7fb3413b2594abbe',
      '91654b062f67fb2b157da972af0f687804a1ba3209e3aafb0bbc3650edd39538',
      '5a89f3342087a8058d508be250be90e3b06a8cd540bf55f40bc6bef603d35d29',
      // pixellab-w3b: re-pinned classic_s6-landmarks (11 sprites)
      '8128ac6cf5776c5ab21ce6e9b4afecb40a354141f51cdb575341ba4c0017dd8d',
      '482c8e57fd7884bcac5c736f56676ceeeae7f26eaba92084f58ad49913f47e75',
      // end pixellab-w3b
    ],
    landmarks: { min: 11, max: 15, types: 6 },
    blitRow2x: 4300, // crosses the rampart maze (walls, court floor, cast shadows, sand)
  },
  // w9: Classic Stage 9 (Glacier Pipe): no semantic water; gorges, rock, lakes and pipelines on snow
  {
    sectorId: 'classic_s9',
    palette: 'assets/palettes/classic_s9.json',
    subPalettes: ['water', 'ice', 'ground', 'pipeline', 'snowfx', 'pipecap'], // f4: + snowfx (drift crest, cornice, crevasse void), pipecap
    landmarkPack: 'assets/sprites/classic_s9-landmarks',
    hashes: [ // v0.9.0 Phase 2: synced classic_s9 tileset/map with committed G4-C landmarks so tilegen --check passes 20/20
      '4f3d6902ec1067f8bbc6627aa0677f94807e6a29134e6ec87e3f68e178ecbae9',
      'be04a9d09f01f77445cf1146bb87555756161071655af560100b9124b9e667f1',
      'b625d0b1d54a33e5434cffc66c35d67ba95d574d06f79cdbd4fcd6786b961cbb',
      // G4-C: re-pinned classic_s9-landmarks (upgraded supply_huts, snowcat_wreck & mast shed/tank)
      '6abc0b4455700f12badcacd7edf7c3e8d01180ccbefa6a8f66968825c95df316',
      'd6c463cd0be7996905e3e7ec88f32dec810a780c99ba265ff056368dbc77c82e',
      // end G4-C
    ], // end w11-f2
    landmarks: { min: 10, max: 16, types: 6 },
    blitRow2x: 2400, // a gorge, rock outcrops and a bunker pad on snow
  },
  // a2 (append): Classic Stage 8 (Reef Armada): midnight-cobalt weave, turquoise coral reefs, coded sea-fort gun platforms
  // p4: Classic Stage 8 (Reef Armada) — own PixelLab kit (atolls, kelp, coral, wrecks, nets, floating docks, varied inset platforms)
  {
    sectorId: 'classic_s8',
    palette: 'assets/palettes/classic_s8.json',
    subPalettes: ['sea', 'ground'],
    landmarkPack: 'assets/sprites/classic_s8-landmarks',
    hashes: [ // P2-Fix-B (N04-6): separated Platform 1 helipad ring cleanly from AA pad at (62, 48)
      '4e2abec2c145d005df6fe960988dc630a24af68e718a9d399cbc81635e650a97',
      '76e42d754888657aab0a29679692b03c9e132cf3fbe78fb0a3435650614188de',
      'd5b46fe1a492798622966531c44f8d8015751904dc11c7429b3df5600fc9ddc6',
      'd2c452d25b08e59ff6afcbfed7e5eda343eb7dbb7c886e6756fdde9649c3ed94',
      'b34d02ea0857d86b462cd02e4a49fe0d13fc18ab8079ac39dbd4affd088aa216',
    ],
    landmarks: { min: 10, max: 14, types: 8 },
    blitRow2x: 4920, // crosses the mid-sea gun platforms, coral barrier reef, kelp beds and basalt sea-rocks
    seaLandmarks: ['wreck_hulk', 'wreck_funnel', 'wreck_bow', 'fishing_nets', 'net_pens', 'floating_dock', 'pontoon_slip', 'sea_fort_crane', 'sea_fort_oct', 'buoy_beacon', 'atoll_crescent', 'atoll_volcanic', 'reef_shoal_a', 'sea_stacks', 'wreck_tanker', 'work_barge'],
  },
  // end p4
  // t7 (append): Classic Stage 7 (Metropolis & Canal): steel-blue terraced blocks, turquoise canals, urban landmarks
  {
    sectorId: 'classic_s7',
    palette: 'assets/palettes/classic_s7.json',
    subPalettes: ['sea', 'city', 'accents'],
    landmarkPack: 'assets/sprites/classic_s7-landmarks',
    hashes: [ // G4-A: re-pinned classic_s7 (clean urban asphalt, 0-clip 1x rooftop modules, deduplicated shadows, limestone plazas)
      '67782430dcd63175857c0cc91c47b23b4aa099d9ffb03e7ba5e473f97e841f45',
      '35d53f1b248654b689d4e839cb51713df5af2339213e9a0fca82da9c532508a9',
      'd06a7eb351cd76f6f38cbe141b0dbff23671ebedd8a4a1ad6e1669b0f3948ae0',
      '96c80ed14f6303170d3ddb5bb5d3058ef251a1af7acbd31e16b66a4518bd8729',
      'f5f809079c9ace9141a0b477de8ccea961f2450ec6f8acbd7747df114b3bc96d',
    ],
    landmarks: { min: 10, max: 14, types: 8 },
    blitRow2x: 6880, // crosses the Grand Canal basin, waterfront warehouses, concrete piers and turquoise water
    seaLandmarks: ['cargo_barge', 'cargo_barge_timber'], // end q5
  },
  // end t7
  // t10 (append): Classic Stage 10 "Citadel Stronghold" — coded fortress ramparts, oily moats, furnace courts & keep forecourt
  {
    sectorId: 'classic_s10',
    palette: 'assets/palettes/classic_s10.json',
    subPalettes: ['sea', 'masonry', 'iron'],
    landmarkPack: 'assets/sprites/classic_s10-landmarks',
    hashes: [ // wave-d3: re-pinned Classic S10 hashes (late dark courtyard at3300 marshalling richness + landmarks)
      'ff11930e7cfda63ef7abf132c87990b9204b02314bf93756b02061fffd8f3a40',
      'd0961afcec0dbf6f2b7c6182159f413ca8c683db775a74b551575c99687529c4',
      '3d95502ad28abfa84f21b23346f5dc0fb71d5037c2eca75f911f602d9da24381',
      'c6497bb40c9cce9c079cfd878c4228100a0c6bde6057a625c387eacdd24af692',
      'd8027f144be7aae665a5b91046bbfe2d5acdf33134ee1b7831bbf2569cddb3eb',
    ], // end wave-d3
    landmarks: { min: 10, max: 14, types: 6 },
    blitRow2x: 3800, // crosses canal locks, stepped terracotta curtain walls, furnace trenches and dark inner court
  },
  // end t10
  // g4 (append): Classic Stage 4 "Chasm & Rail Yards" (abyssal gorge, steel rail trusses, riveted bastions)
  {
    sectorId: 'classic_s4',
    palette: 'assets/palettes/classic_s4.json',
    subPalettes: ['sea', 'chasm', 'canyon', 'steel'],
    landmarkPack: 'assets/sprites/classic_s4-landmarks',
    hashes: [ // P2-E (N03-7): cleaned canyon_scrub border dots, added depotSouth on yard_c, shifted r:218 crawler pad off rails, restricted water_tower to PLATEAU
      'cea9842ea49c087dfa720f3e461620a5cf74bc3f8202c49fdad94df9f3ba6fa3',
      '7e7f47b075d2c8234ff36e9a65ee60fc298fde8e45fec9d2bcfa3cc7c41e98b1',
      'fc24a40fff87b5adcb6cfa8f84bcb8b0d048be545621344eafb193773bb88c2b',
      '909173f5c4bda494e5ab6a0252833adfa19568a33d7f67f0a76bb7f9812d2d53',
      '1efbe392d2fc5afa4e17c1d6dfe8fb6181c0d0574120454e0d7bfc48a12a3665',
    ], // end P2-E
    landmarks: { min: 10, max: 14, types: 8 },
    blitRow2x: 4200, // crosses the dual-chasm viaducts, bastions, steel trusses, and canyon plateau
  },
  // end g4
  // g5 (append): Classic Stage 5 (Olive Military Complex): Mediterranean hill country, olive groves, moats & coded base
  {
    sectorId: 'classic_s5',
    palette: 'assets/palettes/classic_s5.json',
    subPalettes: ['sea', 'olive', 'earth', 'base'],
    landmarkPack: 'assets/sprites/classic_s5-landmarks',
    hashes: [ // P2-E (N03-3/N03-8): warm #6a7066 concrete shadows [C1,A2]/[C0,A2], concrete pads under hospital_tents, stripped obs_tower stray corner debris
      '8836ba27f4fdfbe5139d6b8c3e478255034ea24488a6548694ad1a9f8e75a31b',
      '71a3ab87024056300954163b51e560951170c5c4da9dea13cd8ef24deeaa8b9b',
      '041bc4f0b0540fb1ab48457e78544e7239fd771d9c0ae9f99b1d338f69cb77fc',
      '7d0b0aa92a1b086c0259d4da02f29a8502ab04cdba762ebdb68a6dd60046b69b',
      '58678e899e9e0869baf3e9e913c6b34521cad8f8f10a48b6295d2dc1ca9fb35d',
    ], // end P2-E
    landmarks: { min: 10, max: 14, types: 6 },
    blitRow2x: 2400, // crosses Moat Crossing #1, bridge, concrete quays, olive groves and dry grass
  },
  // end g5
];

const ROOT = new URL('../../', import.meta.url);
const read = (p: string): Buffer => readFileSync(new URL(p, ROOT));
const json = <T>(p: string): T => JSON.parse(read(p).toString('utf8')) as T;
const sha = (p: string): string => createHash('sha256').update(read(p)).digest('hex');
const b64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'));
const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const hsv = (r: number, g: number, b: number): [number, number, number] => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, mx ? d / mx : 0, mx / 255];
};
const semIsWater = (k: number): boolean => k === 0 || k === 1;
const COL_W = 270 / 20;

interface TilesetFile extends StageTilesetJson { readonly sheetCols: number; readonly waterCodes: [number, number]; readonly seaSpecial: [number, number] }
interface MapFile extends StageMapJson { readonly cols: number }
interface PackFile { readonly version: number; readonly image: string; readonly sprites: { id: string; x: number; y: number; w: number; h: number; pixelScale: number }[] }

describe('stage tile kit registry', () => {
  it('every expected stage is registered and every registered stage has expectations', () => {
    expect([...registeredStageTileKits()].sort()).toEqual(STAGES.map((s) => s.sectorId).sort());
  });

  it('loads lazily and keeps only the active stage decoded (two stages never decoded at once)', async () => {
    const s2 = STAGES[0]!.sectorId;
    const src = { tileset: json<StageTilesetJson>(`assets/tiles/${s2}/tileset.json`), map: json<StageMapJson>(`assets/maps/${s2}.json`) };
    const LAZY = 'test_lazy_stage'; // w9: not a built-in kit (classic_s9 now is)
    let loads = 0;
    registerStageTileKit({ sectorId: LAZY, load: async () => { loads++; return src; } });
    try {
      expect(peekStageTileData(LAZY)).toBeNull();
      await stageTileKitPending(LAZY);
      expect(loads).toBe(1);
      expect(decodedStageTileSector()).toBe(LAZY);
      expect(stageTileKitPending(LAZY)).toBeNull();
      await loadStageTiles(s2);
      expect(decodedStageTileSector()).toBe(s2);
      expect(peekStageTileData(LAZY)).toBeNull();
      expect(loads).toBe(1);
    } finally {
      unregisterStageTileKit(LAZY);
    }
  });

  it('a stage whose kit fails to load retries cleanly, does not cache failure, and falls back to neutral-ground terrain', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const builtin = stageTileKit('classic_s6')?.def; // w6: classic_s6 has a built-in kit now; restore it afterwards
    let attempts = 0;
    registerStageTileKit({
      sectorId: 'classic_s6',
      load: () => {
        attempts++;
        return Promise.reject(new Error('missing'));
      },
    });
    try {
      expect(await loadStageTiles('classic_s6')).toBeNull();
      expect(attempts).toBe(3);
      // Failure is never cached: a subsequent pending check re-attempts loading.
      const retry = stageTileKitPending('classic_s6');
      expect(retry).not.toBeNull();
      expect(await retry).toBeNull();
      expect(attempts).toBe(6);
      const field = getTerrainFieldForSector('classic_s6', CLASSIC_TILEMAPS.classic_s6);
      expect(field).not.toBeInstanceOf(StageTileField);
    } finally {
      unregisterStageTileKit('classic_s6');
      if (builtin) registerStageTileKit(builtin); // w6
      warn.mockRestore();
    }
  });

  it('stages without a kit keep the legacy terrain', () => {
    // t7: classic_s7 has a built-in kit now; temporarily unregister it to test the no-kit legacy fallback
    const builtin = stageTileKit('classic_s7')?.def;
    if (builtin) unregisterStageTileKit('classic_s7');
    try {
      const field = getTerrainFieldForSector('classic_s7', CLASSIC_TILEMAPS.classic_s7);
      expect(field).toBeInstanceOf(AuthoredTileTerrainField);
      expect(field).not.toBeInstanceOf(StageTileField);
    } finally {
      if (builtin) registerStageTileKit(builtin);
    }
    // end t7
  });
});

describe.each(STAGES)('$sectorId stage tile kit', (st) => {
  const { sectorId } = st;
  const SEM = CLASSIC_TILEMAPS[sectorId];
  const semKind = (r: number, c: number): number => Number(SEM.tiles[r * SEM.cols + c]) & 0x7f;
  const tileset = json<TilesetFile>(`assets/tiles/${sectorId}/tileset.json`);
  const visualMap = json<MapFile>(`assets/maps/${sectorId}.json`);
  const palette = json<Record<string, string[]> & { shared: { black: string } }>(st.palette);
  const pack = json<PackFile>(`${st.landmarkPack}/manifest.json`);
  const prefix = stageTileKit(sectorId)?.def.landmarks?.spritePrefix ?? 'v8p_lm_';
  const tiles = b64(tileset.tiles);
  const cells = new Uint16Array(b64(visualMap.cells).buffer);
  const [W0, W1] = tileset.waterCodes;
  const [X0, X1] = tileset.seaSpecial;
  const codeAt = (x: number, worldY: number): number => {
    const { row, col, lx, ly } = locatePixel(x, worldY);
    return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
  };
  const waterAt = (x: number, worldY: number): boolean => {
    const c = codeAt(x, worldY);
    return (c >= W0 && c <= W1) || (c >= X0 && c <= X1);
  };

  describe('tileset asset', () => {
    it('committed assets match their pinned hashes (regenerate: tools/tilegen/stage/build.mjs, landmark pack tool)', () => {
      const [png, ts, map, lmPng, lmManifest] = st.hashes;
      expect(sha(`assets/tiles/${sectorId}/tileset.png`)).toBe(png);
      expect(sha(`assets/tiles/${sectorId}/tileset.json`)).toBe(ts);
      expect(sha(`assets/maps/${sectorId}.json`)).toBe(map);
      expect(sha(`${st.landmarkPack}/${pack.image}`)).toBe(lmPng);
      expect(sha(`${st.landmarkPack}/manifest.json`)).toBe(lmManifest);
    });

    it('uses only the stage terrain palette and stays out of the enemy-bullet hue band', () => {
      const allowed = [palette.shared.black, ...st.subPalettes.flatMap((n) => palette[n]!)].map((c) => c.toLowerCase());
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      expect(tiles).toHaveLength(tileset.tileCount * 256);
      const bad = tiles.findIndex(c => !(c >= 1 && c <= allowed.length || c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT));
      expect(bad, `${sectorId} invalid tile code ${tiles[bad]} at byte ${bad}`).toBe(-1);
      expect(W0).toBeGreaterThanOrEqual(2);
      expect(W1).toBeLessThanOrEqual(allowed.length);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);
    });

    it('PNG sheet is the exact render of the JSON tile codes (sea codes at frame 0, sheet position)', () => {
      const img = decodePng(read(`assets/tiles/${sectorId}/tileset.png`));
      const kit = stageTileKit(sectorId)!;
      const sea = decodeStageTiles(kit, { tileset, map: visualMap }).sea;
      const colors = tileset.colors.map(hexRgb);
      for (let id = 0; id < tileset.tileCount; id++) {
        for (let q = 0; q < 256; q++) {
          const x = (id % tileset.sheetCols) * 16 + (q & 15);
          const y = Math.floor(id / tileset.sheetCols) * 16 + (q >> 4);
          const o = (y * img.width + x) * 4;
          const code = tiles[id * 256 + q]!;
          const pc = code >= SPECIAL_BASE ? resolveSea(sea, code, x, -y, 0) : code;
          const rgb = colors[pc - 1];
          if (!rgb || img.data[o] !== rgb[0] || img.data[o + 1] !== rgb[1] || img.data[o + 2] !== rgb[2] || img.data[o + 3] !== 255) {
            const at = `${sectorId} tile ${id} at (${x},${y}) code ${code} -> ${pc}`;
            expect(rgb, at).toBeDefined();
            expect([...img.data.subarray(o, o + 4)], at).toEqual([...rgb!, 255]);
          }
        }
      }
    });

    it('no tile is more than 10% checkerboard-dithered pixels', () => {
      let worst = 0;
      for (let id = 0; id < tileset.tileCount; id++) {
        const t = (x: number, y: number): number => tiles[id * 256 + y * 16 + x]!;
        let dithered = 0;
        for (let y = 1; y < 15; y++) {
          for (let x = 1; x < 15; x++) {
            const p = t(x, y), n = t(x - 1, y);
            if (n === p || t(x + 1, y) !== n || t(x, y - 1) !== n || t(x, y + 1) !== n) continue;
            if (t(x - 1, y - 1) === p && t(x + 1, y + 1) === p && t(x - 1, y + 1) === p && t(x + 1, y - 1) === p) dithered++;
          }
        }
        worst = Math.max(worst, dithered / 256);
      }
      expect(worst).toBeLessThanOrEqual(0.1);
    });

    it('live stage arrays fit the RAM budget', async () => {
      const data = await loadStageTiles(sectorId);
      expect(data).not.toBeNull();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('sea codes resolve to sea palette colours for every frame (patterns and lookup table)', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      const dry = ['classic_s1', 'classic_s6', 'classic_s9'].includes(sectorId);
      expect(tiles.some(c => c >= SPECIAL_BASE)).toBe(!dry);
      if (dry) expect(sea.patterns).toBe(''); // no sea code reads the weave, so none is shipped
      else expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      const bad = pat.findIndex(c => c < W0 || c > W1);
      expect(bad, `${sectorId} sea pattern code ${pat[bad]} at byte ${bad} outside ${W0}..${W1}`).toBe(-1);
      expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
      for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
      for (const g of sea.glint) expect(g >= W0 && g <= W1).toBe(true);
    });
  });

  describe('visual map vs semantic grid', () => {
    it('every map cell references a tile and the map covers the stage', () => {
      expect(visualMap.cols).toBe(MAP_COLS);
      expect(visualMap.rows).toBe(SEM.rows + 1);
      expect(cells.length).toBe(visualMap.rows * MAP_COLS);
      const badCell = cells.findIndex(c => c >= tileset.tileCount);
      expect(badCell, `${sectorId} tile ${cells[badCell]} at map cell ${badCell}`).toBe(-1);
    });

    it('every semantic cell centre keeps its water/solid class (100%, so every spawn and path cell)', () => {
      const bad: string[] = [];
      for (let r = 0; r < SEM.rows; r++) {
        for (let c = 0; c < SEM.cols; c++) {
          if (waterAt((c + 0.5) * COL_W, r * 16 + 8) !== semIsWater(semKind(r, c))) bad.push(`${r},${c}`);
        }
      }
      expect(bad).toEqual([]);
    });

    it('agrees with the semantic water/solid split on >= 90% of the area', () => {
      let agree = 0;
      let total = 0;
      for (let y = 0; y < SEM.rows * 16; y += 2) {
        for (let x = 0; x < 270; x += 2) {
          total++;
          if (waterAt(x, y) === semIsWater(semKind(y >> 4, Math.min(19, Math.floor(x / COL_W))))) agree++;
        }
      }
      expect(agree / total).toBeGreaterThanOrEqual(0.9);
    });
  });

  describe('decorative landmarks', () => {
    const lms = visualMap.landmarks;
    const sprite = (id: string) => pack.sprites.find((s) => s.id === landmarkSpriteId(id, prefix));

    it('pack follows schema v1, <= 16 colours per sprite, no bullet-band or hazard-yellow pixels', () => {
      expect(pack.version).toBe(1);
      const img = decodePng(read(`${st.landmarkPack}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(prefix)).toBe(true);
        // decorations never mimic the destructible structures (hangar, bunker, depot) of the stage
        if (!st.lookAlikeOk?.test(s.id)) expect(s.id, 'enemy look-alike').not.toMatch(/hangar|bunker|depot/);
        expect(s.pixelScale).toBe(1);
        const colours = new Set<number>();
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const o = ((s.y + y) * img.width + s.x + x) * 4;
            if (img.data[o + 3]! < 255) continue;
            const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
            const rgb = (r << 16) | (g << 8) | b;
            if (colours.has(rgb)) continue;
            colours.add(rgb);
            expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
            const [h, sat, v] = hsv(r, g, b);
            if (!st.hazardYellowOk?.test(s.id)) expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(16);
      }
    });

    it('places the expected number and variety of landmarks on whole logical px, every id resolving to a pack sprite', () => {
      expect(lms.length).toBeGreaterThanOrEqual(st.landmarks.min);
      expect(lms.length).toBeLessThanOrEqual(st.landmarks.max);
      expect(new Set(lms.map((l) => l.id)).size).toBeGreaterThanOrEqual(st.landmarks.types);
      for (const l of lms) {
        const s = sprite(l.id);
        expect(s, l.id).toBeDefined();
        expect([l.w, l.h]).toEqual([s!.w, s!.h]);
        expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        // some part of every set-piece stands on semantic land
        let land = false;
        for (let y = l.y - l.h + 1; y <= l.y; y += 2) for (let x = l.x; x < l.x + l.w; x += 2) {
          if (y >= 0 && y < SEM.rows * 16 && x >= 0 && x < 270) land ||= !semIsWater(semKind(y >> 4, Math.min(19, Math.floor(x / COL_W))));
        }
        // w3: sea set-pieces (rock stacks, lighthouse rock, ...) stand on open water instead
        if (!st.seaLandmarks?.includes(l.id.slice('v8_landmark_'.length))) expect(land, l.id).toBe(true);
      }
    });

    it('keeps a set-piece every 1-1.5 screens except over open sea', () => {
      const ys = lms.map((l) => l.y).sort((a, b) => a - b);
      expect(ys[0]).toBeLessThanOrEqual(540);
      for (let n = 1; n < ys.length; n++) {
        const a = ys[n - 1]!, b = ys[n]!;
        expect(b - a).toBeGreaterThan(160);
        if (b - a <= 540) continue;
        let openSeaRows = 0;
        for (let r = Math.ceil(a / 16); r < Math.floor((b - 63) / 16); r++) {
          let land = false;
          for (let c = 0; c < 20; c++) land ||= !semIsWater(semKind(r, c));
          if (!land) openSeaRows++;
        }
        expect(openSeaRows * 16, `gap ${a}..${b}`).toBeGreaterThanOrEqual(360);
      }
    });

    it('stays clear of the ground spawns of destructible structures (fuel depot, shutter bunker, hangar)', () => {
      const events: readonly ScrollSpawnEventDef[] = CLASSIC_SECTORS[sectorId].segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []));
      const structures = events.filter((e) => /fuel_depot|shutter_bunker|destructible_hangar/.test(e.enemyId));
      for (const e of structures) {
        const x = (e.xFracBps * 270) / 10_000;
        const y = e.atScrollPx + 360;
        for (const l of lms) {
          const dx = Math.max(l.x - x, 0, x - (l.x + l.w));
          const dy = Math.max(l.y - l.h - y, 0, y - l.y);
          expect(Math.hypot(dx, dy), `${l.id} near ${e.enemyId}`).toBeGreaterThan(20);
        }
      }
    });
  });

  describe('runtime field', () => {
    it('is used once the kit is decoded, for the built-in semantic grid only', async () => {
      await stageTileKitPending(sectorId);
      expect(getTerrainFieldForSector(sectorId, SEM)).toBeInstanceOf(StageTileField);
      expect(getTerrainFieldForSector(sectorId, { ...SEM })).not.toBeInstanceOf(StageTileField);
    });

    it('blits palette colours as 2x2 blocks on whole logical px', async () => {
      const data = (await loadStageTiles(sectorId))!;
      const field = new StageTileField(sectorId, SEM, data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const h = 160;
      const out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: st.blitRow2x, maxWorldRow2x: st.blitRow2x + h - 1, theme: biomeForSector(sectorId) });
      const u32 = new Uint32Array(out.buffer);
      const colours = new Set<number>();
      for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < RENDER_W; x += 2) {
          const i = y * RENDER_W + x;
          const c = u32[i]!;
          if (!allowed.has(c)) expect.fail(`${sectorId} off-palette colour ${c} at (${x},${y})`);
          if (u32[i + 1] !== c || u32[i + RENDER_W] !== c || u32[i + RENDER_W + 1] !== c) {
            expect([u32[i + 1], u32[i + RENDER_W], u32[i + RENDER_W + 1]], `${sectorId} block at (${x},${y})`).toEqual([c, c, c]);
          }
          colours.add(c);
        }
      }
      expect(colours.size).toBeGreaterThan(8);
    });
  });
});

it('paints no glints at zero chance, including hash byte zero', async () => {
  const data = (await loadStageTiles('classic_s2'))!;
  const sea = { ...data.sea, glintChance: 0 };
  const put = vi.fn();
  for (let step = 0; step < 8; step++) forEachGlint(sea, 0, 2048, 0, 2048, step, put);
  expect(put).not.toHaveBeenCalled();
});

it('grounds Classic S4 chasm-edge ground spawns (r26 c5, r32 c14, r104 c15) solidly on canyon plateau rock', () => {
  const tileset = json<TilesetFile>('assets/tiles/classic_s4/tileset.json');
  const visualMap = json<MapFile>('assets/maps/classic_s4.json');
  const tiles = b64(tileset.tiles);
  const cells = new Uint16Array(b64(visualMap.cells).buffer);
  const codeAt = (x: number, worldY: number): number => {
    const { row, col, lx, ly } = locatePixel(x, worldY);
    return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
  };
  // Palette order: black(1), sea(2..13), chasm V0..V7(14..21), canyon P0..P5(22..27), R0..R3(28..31)
  const isPlateauRock = (c: number): boolean => c >= 22 && c <= 27;
  const targets: readonly { readonly label: string; readonly x: number; readonly wy: number; readonly r: number }[] = [
    { label: 'r26 c5 enemy_aa_turret', x: 5.5 * COL_W, wy: 26 * 16 + 8, r: 12 },
    { label: 'r32 c14 enemy_light_tank', x: 14.5 * COL_W, wy: 32 * 16 + 8, r: 12 },
    { label: 'r104 c15 enemy_fuel_depot', x: 15.5 * COL_W, wy: 104 * 16 + 8, r: 14 },
  ];
  for (const t of targets) {
    for (let dy = -t.r; dy <= t.r; dy += 2) {
      for (let dx = -t.r; dx <= t.r; dx += 2) {
        const c = codeAt(t.x + dx, t.wy + dy);
        expect(isPlateauRock(c), `${t.label} at (${(t.x + dx).toFixed(1)},${t.wy + dy}) had non-plateau code ${c}`).toBe(true);
      }
    }
  }
});

it('separates Classic S8 Platform 1 AA pad (62,48) cleanly from its helipad ring with zero overwritten ring pixels (N04-6)', () => {
  const tileset = json<TilesetFile>('assets/tiles/classic_s8/tileset.json');
  const visualMap = json<MapFile>('assets/maps/classic_s8.json');
  const tiles = b64(tileset.tiles);
  const cells = new Uint16Array(b64(visualMap.cells).buffer);
  const codeAtPx = (px: number, wy: number): number => {
    const R = wy + 8;
    const row = Math.floor(R / 16);
    const col = Math.floor(px / 16);
    const lx = px - col * 16;
    const ly = 15 - (R - row * 16);
    return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
  };
  // Palette order: black(1), sea(2..29), ground S0..S1(30..31), K0..K3(32..35), C0..C5(36..41), W0..W2(42..44)
  const C5 = 41;
  const aaX = 62, aaLy = 48, aaR = 11.5;
  const heliX = 73, heliLy = 26, heliRIn = 9.3, heliROut = 10.8;
  expect(Math.hypot(heliX - aaX, heliLy - aaLy)).toBeGreaterThan(aaR + heliROut);

  let ringTotal = 0;
  let ringIntact = 0;
  let aaOverlap = 0;
  for (let ly = 0; ly < 80; ly++) {
    for (let px = 24; px < 96; px++) {
      const hd = Math.hypot(px - heliX, ly - heliLy);
      if (hd < heliRIn || hd > heliROut) continue;
      ringTotal++;
      if (Math.hypot(px - aaX, ly - aaLy) < aaR) aaOverlap++;
      if (codeAtPx(px, 3208 + ly) === C5) ringIntact++;
    }
  }
  expect(ringTotal).toBeGreaterThan(80);
  expect(aaOverlap).toBe(0);
  expect(ringIntact).toBe(ringTotal);
});

it('keeps the Classic S2 practice approach through the entire clear and forgets it on reset', async () => {
  const id = 'classic_s2';
  const field = new StageTileField(id, CLASSIC_TILEMAPS[id], (await loadStageTiles(id))!);
  const world = createWorldFromV07Init(createV07WorldInit({
    seed: 5, sectorId: id, runKind: 'boss_practice',
    rules: { startSegmentIndex: 1, practiceBossId: 'boss_c2_gantry' },
  }));
  const t = world.timeline;
  const sync = () => field.alignBossOrigin(t.isBossSegment, t.segmentTick, t.totalScrollPxFx / FX_SCALE,
    t.sectorClearGraceTicks > 0 || t.sectorClearInvuln);
  stepWorld(world, 0, 0, CONTENT_REGISTRY);
  sync();
  const approach = field.originLogicalPx;
  expect(approach).toBeLessThan(-4000);
  for (const slot of world.pools.enemies) if (slot.active && slot.bossPartId) slot.hpSub = 0;
  settleBossOutcome(world, CONTENT_REGISTRY);
  expect(world.boss.defeated).toBe(true);
  expect(t.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
  for (let i = 0; i < 300 && t.sectorClearGraceTicks > 0; i++) {
    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    sync();
    expect(field.originLogicalPx).toBe(approach);
  }
  expect(t.sectorClearGraceTicks).toBe(0);
  field.alignBossOrigin(false, 0, 0, true);
  expect(field.originLogicalPx).toBe(approach);
  field.reset();
  expect(field.originLogicalPx).toBe(0);
  expect(stageRowAt(-0.5, 256)).toEqual(stageRowAt(-1, 256));
});

it('rejects malformed RGB strings, out-of-range palette references and unresolved sea codes', async () => {
  const kit = stageTileKit('classic_s2')!;
  const { tileset, map } = await kit.def.load();
  const decode = (patch: Partial<StageTilesetJson>) => decodeStageTiles(kit, { tileset: { ...tileset, ...patch }, map });
  for (const color of ['#abc', 'abcdef', '#gg0000', '#112233ff']) {
    expect(() => decode({ colors: [color, ...tileset.colors.slice(1)] })).toThrow(/palette/);
  }
  const bytes = Buffer.from(tileset.tiles, 'base64');
  for (const code of [tileset.colors.length + 1, SPECIAL_BASE + SEA_ZONES, SPECIAL_BASE + SPECIAL_COUNT]) {
    bytes[0] = code;
    expect(() => decode({ tiles: bytes.toString('base64') })).toThrow(/tile code/);
  }
  for (const value of [0, tileset.colors.length + 1, -SEA_ZONES - 1, 65535]) {
    const lut = [...tileset.sea.lut];
    lut[SEA_FRAMES - 1] = value;
    expect(() => decode({ sea: { ...tileset.sea, lut } })).toThrow(/code/);
  }
  const patterns = Buffer.from(tileset.sea.patterns, 'base64');
  patterns[0] = tileset.colors.length + 1;
  expect(() => decode({ sea: { ...tileset.sea, patterns: patterns.toString('base64') } })).toThrow(/pattern/);
});

it('accepts empty sea patterns only on a stage without sea codes', async () => {
  const load = async (id: string) => {
    const kit = stageTileKit(id)!;
    const { tileset, map } = await kit.def.load();
    return { tileset, decode: (patch: Partial<StageTilesetJson>) => decodeStageTiles(kit, { tileset: { ...tileset, ...patch }, map }) };
  };
  const wet = await load('classic_s2'), dry = await load('classic_s1');
  expect(dry.decode({}).sea.patterns).toHaveLength(0);
  expect(() => wet.decode({ sea: { ...wet.tileset.sea, patterns: '' } })).toThrow('Missing sea patterns');
  const bytes = Buffer.from(dry.tileset.tiles, 'base64');
  bytes[bytes.length - 1] = SPECIAL_BASE;
  expect(() => dry.decode({ tiles: bytes.toString('base64') })).toThrow('Missing sea patterns');
  for (const patterns of ['AQEB', wet.tileset.sea.patterns.slice(4)]) {
    for (const { tileset, decode } of [wet, dry]) expect(() => decode({ sea: { ...tileset.sea, patterns } })).toThrow(/length/);
  }
  for (const patterns of [undefined, null]) expect(() => dry.decode({ sea: { ...dry.tileset.sea, patterns: patterns as never } })).toThrow(/length/);
});

it('rejects malformed dimensions, truncated data and out-of-range tile indices without caching', async () => {
  const kit = stageTileKit('classic_s2')!;
  const { tileset, map } = await kit.def.load();
  if (map.mode === 'core') throw new Error('expected Classic map');
  const bytes = Buffer.from(map.cells, 'base64');
  bytes.writeUInt16LE(tileset.tileCount, 0);
  const bad = { tileset, map: { ...map, cells: bytes.toString('base64') } };
  expect(() => decodeStageTiles(kit, bad)).toThrow(/index/);
  expect(() => decodeStageTiles(kit, { tileset, map: { ...map, rows: 0 } })).toThrow();
  expect(() => decodeStageTiles(kit, { tileset: { ...tileset, tiles: tileset.tiles.slice(4) }, map })).toThrow();
  expect(() => decodeStageTiles(stageTileKit('sec_3_foundry_rail')!, { tileset, map })).toThrow(/mode/);
  const id = 'invalid_tile_indices';
  registerStageTileKit({ sectorId: id, load: async () => bad });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStageTileRetryDelayMsForTest(0);
  try {
    expect(await loadStageTiles(id)).toBeNull();
    expect(peekStageTileData(id)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    setStageTileRetryDelayMsForTest(null);
    unregisterStageTileKit(id);
    warn.mockRestore();
  }
});

it.each(['classic_s1', 'classic_s2'] as const)('allocates sea resources only for animated water on %s', async id => {
  const field = new StageTileField(id, CLASSIC_TILEMAPS[id], (await loadStageTiles(id))!);
  const overlay = new StageTileOverlay(field);
  try {
    const wet = id === 'classic_s2';
    expect(overlay['seaSource'] !== null).toBe(wet);
    expect(overlay['seaPx'] !== null).toBe(wet);
    expect(overlay['glintUndoIdx'] !== null).toBe(wet);
    expect(overlay.getGpuSources()).toHaveLength(wet ? 1 : 0);
  } finally {
    overlay.destroy();
  }
});

describe('live terrain memory and row cache', () => {
  /** Distinct typed-array bytes reachable through plain data, arrays, maps and the sea light (not Pixi objects). */
  function liveBytes(...roots: object[]): number {
    const buffers = new Set<ArrayBufferLike>(), seen = new Set<unknown>();
    const visit = (v: unknown, root = false): void => {
      if (ArrayBuffer.isView(v)) { buffers.add(v.buffer); return; }
      if (v === null || typeof v !== 'object' || seen.has(v)) return;
      const plain = Array.isArray(v) || v instanceof Map || v instanceof SeaLight || Object.getPrototypeOf(v) === Object.prototype;
      if (!root && !plain) return;
      seen.add(v);
      for (const child of v instanceof Map ? v.values() : Object.values(v)) visit(child);
    };
    for (const r of roots) visit(r, true);
    // The semantic grids are content: all ten stay loaded whichever stage is active.
    for (const map of Object.values(CLASSIC_TILEMAPS)) if (ArrayBuffer.isView(map.tiles)) buffers.delete(map.tiles.buffer);
    return [...buffers].reduce((sum, b) => sum + b.byteLength, 0);
  }
  const all = [...registeredStageTileKits(), ...registeredCoreStageTileKits().filter(id => !registeredStageTileKits().includes(id))];

  it('covers all 20 stages', () => expect(all).toHaveLength(20));

  it.each(all)('%s: stageTileRamBytes equals the bytes a mounted field and overlay hold', async id => {
    const data = (await loadStageTiles(id))!;
    const field = data.core
      ? new CoreStageTileField(getTerrainFieldForSector(id as SectorId), data)
      : new StageTileField(id as ClassicSectorId, CLASSIC_TILEMAPS[id as ClassicSectorId], data);
    const overlay = new StageTileOverlay(field);
    try {
      for (let px = 0; px < 640; px += 40) overlay.update(px, px, null);
      expect(stageTileRamBytes(data)).toBe(liveBytes(data, field, overlay));
      expect(stageTileRamBytes(data)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    } finally {
      overlay.destroy();
    }
  });

  it.each(['classic_s5', 'classic_s10'] as const)('%s: a scrolling 376-row sweep keeps a row-cache hit rate >= 0.95', async id => {
    const data = (await loadStageTiles(id))!;
    const field = new StageTileField(id, CLASSIC_TILEMAPS[id], data);
    const keys = field['rowKeys'];
    const sweep = (top: number): number => {
      let hits = 0;
      for (let wy = top; wy < top + SEA_RING_ROWS; wy++) {
        const { row } = stageRowAt(wy, Infinity);
        if (keys[row % keys.length] === row) hits++;
        field.rowCodesAt(wy);
      }
      return hits / SEA_RING_ROWS;
    };
    sweep(0); // cold fill
    let worst = 1;
    for (let top = 1; top <= 640; top++) worst = Math.min(worst, sweep(top));
    expect(worst).toBeGreaterThanOrEqual(0.95);
  });

  it('keeps at most the active stage plus one prefetched stage', async () => {
    releaseStageTileCaches();
    const ids = ['classic_s6', 'classic_s10'] as const;
    const loads = ids.map(id => vi.spyOn(stageTileKit(id)!.def, 'load'));
    const prefetch = async (i: 0 | 1) => {
      prefetchStageTiles(ids[i]);
      await loads[i]!.mock.results.at(-1)!.value;
      await new Promise(done => setTimeout(done)); // let the decode land in the prefetch slot
    };
    try {
      const active = await loadStageTiles('classic_s5');
      await prefetch(0);
      await prefetch(0);
      expect(loads[0]).toHaveBeenCalledTimes(1); // resident
      await prefetch(1);
      await prefetch(0);
      expect(loads[0]).toHaveBeenCalledTimes(2); // S10 had evicted it
      expect(peekStageTileData('classic_s5')).toBe(active);
      expect(consumeStageTileData('classic_s6')).not.toBeNull();
      expect(loads[0]).toHaveBeenCalledTimes(2);
      expect([decodedStageTileSector(), peekStageTileData('classic_s5'), consumeStageTileData('classic_s10')]).toEqual(['classic_s6', null, null]);
    } finally {
      for (const l of loads) l.mockRestore();
      releaseStageTileCaches();
    }
  });

  it('culls landmarks by their real foot row, y - h + 1', async () => {
    const data = (await loadStageTiles('classic_s5'))!;
    const field = new StageTileField('classic_s5', CLASSIC_TILEMAPS.classic_s5, data);
    const l = data.landmarks[0]!, foot = l.y - l.h + 1;
    const visible = (min: number, max: number) => {
      const out: StageLandmark[] = [];
      field.queryVisibleLandmarks(min, max, out);
      return out.includes(l);
    };
    expect([visible(foot - 9, foot - 1), visible(foot - 9, foot)]).toEqual([false, true]);
    expect([visible(l.y, l.y + 9), visible(l.y + 1, l.y + 9)]).toEqual([true, false]);
  });
});
