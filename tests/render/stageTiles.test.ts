// v0.8 stage tile kits (plan §5.3, G1): for every registered stage, the committed tileset + visual map from
// tools/tilegen/stage/build.mjs and its decorative landmark pack. Tests never run the generators: they check the
// committed assets and the runtime blit (`node tools/tilegen/stage/build.mjs <stage> --check` asserts regeneration).
// Adding a stage: register its kit (src/render/terrain/stageTiles/registry.ts) and add a row to STAGES below.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RENDER_W } from '@content/display';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { CLASSIC_SECTORS } from '@content/classic/index';
import type { ClassicSectorId, ScrollSpawnEventDef } from '@content/types';
import { biomeForSector } from '@render/biomes';
import { isInForbiddenBulletBand } from '@render/palette';
import { getTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
import { AuthoredTileTerrainField } from '@render/terrain/authoredTileField';
import { MAP_COLS, SEA_FRAMES, SEA_ZONES, SPECIAL_BASE, SPECIAL_COUNT, locatePixel, resolveSea } from '@render/terrain/stageTiles/geometry';
import {
  STAGE_TILE_RAM_CAP, decodeStageTiles, decodedStageTileSector, loadStageTiles, peekStageTileData, registerStageTileKit, registeredStageTileKits,
  stageTileKit, stageTileKitPending, stageTileRamBytes, unregisterStageTileKit, type StageMapJson, type StageTilesetJson,
} from '@render/terrain/stageTiles/registry';
import { StageTileField } from '@render/terrain/stageTiles/stageTileField';
import { landmarkSpriteId } from '@render/terrain/stageTiles/stageTileOverlay';
import { decodePng } from '../../tools/gfx/png.mjs';

interface StageExpect {
  readonly sectorId: ClassicSectorId;
  readonly palette: string;
  readonly subPalettes: readonly string[];
  readonly landmarkPack: string;
  /** sha256 of tileset.png, tileset.json, map json, landmark png, landmark manifest */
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
    hashes: [
      'cc798ff6aae932e5c376a48894467aeea1d61ea23dcd65771149dd53ddddb8d1',
      'f4e0f866a2d079651ed5ff5b77c79d465fc02fc33dff2aaa9639b5a75d7fcf34',
      '8c6a791afa57120e419a9ee2a353f9bdb39b416f2c9d5a92d5c721f2fd73edf8',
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
    hashes: [ // p2: re-pinned
      '6250f6cc62bb7421233d9ecbeb258088456bc24d120859b5ec659ddfbb758151',
      '96290b9ca291287eb632c58a5966601832c3c832c00fd29e143794eff249bfda',
      '77ccc058bacf97d7baf8bf916c8e9aecd48423ebd6be45877d3397ecf44ed667',
      '1a3f588cfe6013e0177ae6a0817a26f0ee0dd40c4651316b4b6ff129ec0a8811',
      '0bc57c8c6f40d3bf57d5ea4e4f1a4ffd9118d410ae23c8ffac16443e21bfabd6',
    ], // end p2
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
    hashes: [ // p3: re-pinned
      '2e9114a128b65d34064a29257bc9c2da96a629638891d4112b361697110795c2',
      'f2a5fa3f674bd7270db0f429a132edef69e646930ea9bfb24e44e89d2438e4e3',
      '1dd963ad8dbe3275c54fea4cf2aef184d4b809168c051d72e43ae584c87f3506',
      'e93e07273bfc4d6941a1cb63a58e3ebb17fbcdcf63ce0c940e6a2d563068aa07',
      '3bf495fc84ec242d0464c51b7b11298a1523709013f5252deff3c4482b26bfbd',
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
    hashes: [ // p2: re-pinned
      'eb556cb5202bdd86acc0ec8adb784a17d0d473721d726548eeb174f67221502e',
      'b316f1f23cac42684a5de328f6bc0947de238ad3628143ed7a8a553536b5f073',
      '723559a3c7932b66591f1de016511b1dced8dcb5d65069e0c1ac466239bfb5e6',
      // q6: re-pinned classic_s6-landmarks (desert wind-catcher replaces turret-ring radar_bastion)
      'a82b4586f42c8b4bd0afcc57ace1a00c39f4bab19f8affd1ebd61119725025f2',
      '8679079fe8f7f55a466a5f2dc1e9bb551b9ef688eb31513a9a98c0886935607a',
      // end q6
    ], // end p2
    landmarks: { min: 11, max: 15, types: 6 },
    blitRow2x: 4300, // crosses the rampart maze (walls, court floor, cast shadows, sand)
  },
  // w9: Classic Stage 9 (Glacier Pipe): no semantic water; gorges, rock, lakes and pipelines on snow
  {
    sectorId: 'classic_s9',
    palette: 'assets/palettes/classic_s9.json',
    subPalettes: ['water', 'ice', 'ground', 'pipeline', 'snowfx', 'pipecap'], // f4: + snowfx (drift crest, cornice, crevasse void), pipecap
    landmarkPack: 'assets/sprites/classic_s9-landmarks',
    hashes: [ // p3: re-pinned
      'c7b059377c1493713cbeb72bfa5a2f75af375c610727970593b4d033af7d5a44',
      'e2e998d20b3f2f5296608a7b8c6c534a83a6ef9a7934d2b7b3639384a309bf82',
      'bcf325d632abefd9fa7def7dd6360cac2ece3f6f70704b440e3abd4cf30499ff',
      // q6: re-pinned classic_s9-landmarks (broken snow-buried slate snowcat_wreck)
      'a505dc08c84c093bfa808bd03b5d9241f0271c798994ef9f96abb53390931fdc',
      '408346e6419c97fee8a9d2fb2c4861a4cbf1ef7e18b079e089d2ffd4c16754af',
      // end q6
    ], // end p3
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
    hashes: [
      'ac4074f4b8845f3f58f2493bd44f445930bc5ea6d9513c972456d729d089e713',
      '2455230b91a41852830096c0685e06bca0456caf3774bc2bfb8b4953cd269baa',
      'f97db3f7e3462cc50734a07f284a146d6cb15dbe6ab94488a85f5140841e06ec',
      // q6: re-pinned classic_s8-landmarks (wooden channel marker raft replaces red-ring buoy_beacon)
      '70c410d79a5f1aa7ef1dc301ea25003ba1c25b6fa3f7388dfbe1de99df9367c6',
      '8a273509aa3b4967376dbdaa28849ce94ad92feb7bc871e6d2f4f9c31aa19257',
      // end q6
    ],
    landmarks: { min: 10, max: 14, types: 8 },
    blitRow2x: 4920, // crosses the mid-sea gun platforms, coral barrier reef, kelp beds and basalt sea-rocks
    seaLandmarks: ['wreck_hulk', 'wreck_funnel', 'wreck_bow', 'fishing_nets', 'net_pens', 'floating_dock', 'pontoon_slip', 'sea_fort_crane', 'sea_fort_oct', 'buoy_beacon'],
  },
  // end p4
  // t7 (append): Classic Stage 7 (Metropolis & Canal): steel-blue terraced blocks, turquoise canals, urban landmarks
  {
    sectorId: 'classic_s7',
    palette: 'assets/palettes/classic_s7.json',
    subPalettes: ['sea', 'city', 'accents'],
    landmarkPack: 'assets/sprites/classic_s7-landmarks',
    hashes: [ // q5: re-pinned
      '4a7d023cb06600aafd786e1fea79dd2de0f8423f3ee5d6fa8f08666d8774cac6',
      '147e4abd0c293f956cbde6596895228f68cf2a64e0178cc0a37a59795b3cd875',
      '331bc039ce8b7d85f05e8da0446adaa4501617ad2591ad2e0b5827dca9f614a8',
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
    hashes: [ // q4: re-pinned Classic S10 hashes (fewer bolts, inert corner bastions, chamfered diagonals, Keep Forecourt)
      '31d4bbdcab8bdd148a4fc2b7e57c2e5e92aa39e0d5093c37d60ad2a6ab63de0e',
      'c007110cf6858df7487ab6f1b491777595244c22c77337c4bf7b2e8cdc395bbf',
      '36f19bc53ebdde8d41f1f84de8f17267aad23d8deac01aef86cfefc42d30ace0',
      'cf33ffaf090ec8281967edad2462cf73200a242098bff26221f4f2bbf289c787',
      'd8027f144be7aae665a5b91046bbfe2d5acdf33134ee1b7831bbf2569cddb3eb',
    ], // end q4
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
    hashes: [ // q5: re-pinned
      'b550181f4a4f831e88deba2a7efcaeceb21d4b2048425827e11fa7cad1d31fb7',
      '345d96151b79936955310d952d3ae00c002b750065b9065c4d7ed29bd4548867',
      '798dada322bdec7fd00efdf88d6f8f088a69fe26c55109eab858d44674367b75',
      '909173f5c4bda494e5ab6a0252833adfa19568a33d7f67f0a76bb7f9812d2d53',
      '1efbe392d2fc5afa4e17c1d6dfe8fb6181c0d0574120454e0d7bfc48a12a3665',
    ], // end q5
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
    hashes: [ // q6: re-pinned classic_s5 tileset, map & landmarks
      '25a3bce51d9a59b32d4b6885c2e952e1dfdf464bb811f5c723394d24a47240dd',
      '1acb43a772bbe26e13cff0dd0036614910b949362c986a002675ef3e42c3b845',
      'a81890a70492dc950902f0b8b4c7fdb420bc7447fe0915f3685e76974d731ff7',
      'c9ff9d876f65f741bde76a66297d4bd6f29565e09a570216b8c240cf42aefc38',
      '6c3318cc0592290654d63dd3e671d5075d82a33dd8860bf25cf8558d68ddaab0',
    ], // end q6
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
  afterEach(() => vi.unstubAllGlobals());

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
      // flag off: nothing to load, legacy field
      expect(stageTileKitPending(LAZY)).toBeNull();
      vi.stubGlobal('location', { search: '?v8art=1' });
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

  it('a stage whose kit fails to load falls back to the legacy terrain', async () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const builtin = stageTileKit('classic_s6')?.def; // w6: classic_s6 has a built-in kit now; restore it afterwards
    registerStageTileKit({ sectorId: 'classic_s6', load: () => Promise.reject(new Error('missing')) });
    try {
      expect(await loadStageTiles('classic_s6')).toBeNull();
      expect(stageTileKitPending('classic_s6')).toBeNull();
      const field = getTerrainFieldForSector('classic_s6', CLASSIC_TILEMAPS.classic_s6);
      expect(field).not.toBeInstanceOf(StageTileField);
    } finally {
      unregisterStageTileKit('classic_s6');
      if (builtin) registerStageTileKit(builtin); // w6
      warn.mockRestore();
    }
  });

  it('stages without a kit keep the legacy terrain with the flag on', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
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
      for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
      expect(W0).toBeGreaterThanOrEqual(2);
      expect(W1).toBeLessThanOrEqual(allowed.length);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);
    });

    it('PNG sheet is the exact render of the JSON tile codes (sea codes at frame 0, sheet position)', () => {
      const img = decodePng(read(`assets/tiles/${sectorId}/tileset.png`));
      const kit = stageTileKit(sectorId)!;
      const sea = decodeStageTiles(kit, { tileset, map: visualMap }).sea;
      for (let id = 0; id < tileset.tileCount; id++) {
        for (let q = 0; q < 256; q++) {
          const x = (id % tileset.sheetCols) * 16 + (q & 15);
          const y = Math.floor(id / tileset.sheetCols) * 16 + (q >> 4);
          const o = (y * img.width + x) * 4;
          const code = tiles[id * 256 + q]!;
          const pc = code >= SPECIAL_BASE ? resolveSea(sea, code, x, -y, 0) : code;
          expect([img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]]).toEqual([...hexRgb(tileset.colors[pc - 1]!), 255]);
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

    it('decoded stage fits the 2 MB RAM budget', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      try {
        const data = await loadStageTiles(sectorId);
        expect(data).not.toBeNull();
        expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('sea codes resolve to sea palette colours for every frame (patterns and lookup table)', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);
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
      for (const c of cells) expect(c).toBeLessThan(tileset.tileCount);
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
            colours.add((r << 16) | (g << 8) | b);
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
    afterEach(() => vi.unstubAllGlobals());

    it('is not used when ?v8art=1 is off (even once decoded)', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await loadStageTiles(sectorId);
      vi.unstubAllGlobals();
      expect(stageTileKitPending(sectorId)).toBeNull();
      const field = getTerrainFieldForSector(sectorId, SEM);
      expect(field).toBeInstanceOf(AuthoredTileTerrainField);
      expect(field).not.toBeInstanceOf(StageTileField);
    });

    it('is used with ?v8art=1 once the kit is decoded, for the built-in semantic grid only', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await stageTileKitPending(sectorId);
      expect(getTerrainFieldForSector(sectorId, SEM)).toBeInstanceOf(StageTileField);
      expect(getTerrainFieldForSector(sectorId, { ...SEM })).not.toBeInstanceOf(StageTileField);
    });

    it('blits palette colours as 2x2 blocks on whole logical px', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
          const c = u32[y * RENDER_W + x]!;
          expect(allowed.has(c)).toBe(true);
          expect(u32[y * RENDER_W + x + 1]).toBe(c);
          expect(u32[(y + 1) * RENDER_W + x]).toBe(c);
          expect(u32[(y + 1) * RENDER_W + x + 1]).toBe(c);
          colours.add(c);
        }
      }
      expect(colours.size).toBeGreaterThan(8);
    });
  });
});
