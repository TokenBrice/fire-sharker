// Committed Core tile kits, runtime stitching and parity with the analytic terrain fields.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { CONTENT_REGISTRY } from '@content/registry';
import { RENDER_W } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { biomeForSector } from '@render/biomes';
import { PLAYFIELD_H, PLAYFIELD_W, isInForbiddenBulletBand } from '@render/palette';
import { getTerrainFieldForSector, Sector1TerrainField } from '@render/terrain/sectorTerrainField';
import { Sector2OceanField } from '@render/terrain/sector2Ocean';
import { Sector3FoundryField } from '@render/terrain/sector3Foundry';
import { S4_OASIS_MAX_X, S4_OASIS_MIN_X, Sector4DuneField } from '@render/terrain/sector4Dune';
import { Sector5ArcticField } from '@render/terrain/sector5Arctic';
import { Sector6SkyField } from '@render/terrain/sector6Sky';
import { Sector7VolcanoField } from '@render/terrain/sector7Volcano';
import { Sector8TempestField } from '@render/terrain/sector8Tempest';
import { Sector9BastionField } from '@render/terrain/sector9Bastion';
import { Sector10ApexField } from '@render/terrain/sector10Apex';
import { isNonSolidSurface, screenYToWorldY, type BiomeTerrainField, type TerrainBridgeAnchor, type TerrainStamp } from '@render/terrain/types';
import { SEA_FRAMES, SEA_ZONES, SPECIAL_BASE, SPECIAL_COUNT, resolveSea } from '@render/terrain/stageTiles/geometry';
import {
  STAGE_TILE_RAM_CAP,
  decodeStageTiles,
  loadStageTiles,
  registerStageTileKit,
  registeredCoreStageTileKits,
  setStageTileRetryDelayMsForTest,
  stageJsonLoader,
  stageTileKit,
  stageTileKitPending,
  stageTileRamBytes,
  unregisterStageTileKit,
  type CoreStageMapJson,
  type StageTilesetJson,
  type StageLandmark,
} from '@render/terrain/stageTiles/registry';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { StageTileField } from '@render/terrain/stageTiles/stageTileField';
import { StageTileOverlay, landmarkSpriteId } from '@render/terrain/stageTiles/stageTileOverlay';
import { TerrainRibbon } from '@render/terrain/terrainRibbon';
import { decodePng } from '../../tools/gfx/png.mjs';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '../sim/bots/campaignBots';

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

interface TilesetFile extends StageTilesetJson {
  readonly sheetCols: number;
  readonly waterCodes: readonly [number, number];
  readonly seaSpecial: readonly [number, number];
}
interface PackFile {
  readonly version: number;
  readonly image: string;
  readonly imageSha256?: string;
  readonly sprites: readonly { id: string; x: number; y: number; w: number; h: number; pixelScale: number; silhouette: boolean }[];
}

const regular = [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420];
const fractional = [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210];
const short = [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250];
const long = [0, 1_260, 2_520, 3_330, 4_650, 5_490, 6_690, 7_800];
const valleyProfiles = [
  [0, 1_080, 1_540, 2_620, 3_190, 4_330, 4_910, 5_810],
  [0, 1_080, 1_895.5, 2_975.5, 3_710.25, 4_850.25, 5_640, 6_540],
  [0, 1_080, 1_360, 2_440, 2_880, 4_020, 4_480, 5_380],
];
const runs = [
  { seed: 7, style: 'baseline' },
  { seed: 20260301, style: 'baseline' },
  { seed: 9091, style: 'mastered' },
  { seed: 4242, style: 'mastered' },
] as const;

const CORE_STAGES = [
  {
    sectorId: 'sec_1_emerald_foothills', stage: 'core_s1', prefix: 'v8p_lm_cs1_',
    paletteKeys: ['sea', 'foliage', 'earth'], minSprites: 7, maxColours: 16,
    makeField: () => new Sector1TerrainField('sec_1_emerald_foothills'),
    seams: valleyProfiles,
    corridors: [...valleyProfiles, [0, 1_080, 2_120, 3_200, 4_140, 5_280, 6_120, 7_020]],
    runs, blitRow2x: 80, blitSegment: 0,
    hashes: {
      tilesetPng: 'a4ad75db326a38243980c589c07320868ea897b36191ccb17fc96819528efe28',
      tilesetJson: '3fa74679fa21dd0b2618559700126ebb954f9a956f1ec5933653d4acd9e72417',
      mapJson: 'abc577d9102b59444e31f19ea8d44263afa30714154c3fb06d8a400414da4512',
      lmPng: '3329b0ac6675fec01ef30cfe145a9b98feac1933c1b47911c9da2c9060e55a33',
      lmManifest: '25fc78dee267048bd1b27d529e866f204d7af4aad421350c4fc8d799fc9cfde1',
    },
  },
  {
    sectorId: 'sec_2_azure_armada', stage: 'core_s2', prefix: 'v8p_lm_cs2_',
    paletteKeys: ['sea', 'atoll', 'fort'], minSprites: 4, maxColours: 16,
    makeField: () => new Sector2OceanField('sec_2_azure_armada'),
    seams: [regular, fractional, short],
    corridors: [regular, fractional, long, short],
    runs, blitRow2x: 800, blitSegment: 1,
    hashes: {
      tilesetPng: '9fd8dbab254ac46ded091f7a273deb57d82b63d8c07e8470efddc91af7297c96',
      tilesetJson: '904833a1ca15aa993d8fdaf93ea10d5e1c7ea737922e114c50e5b413148b2702',
      mapJson: 'd9e0470c70ed6e00c89a316b1183618607a26198b80377d76ac4fb9bd2aca505',
      lmPng: '9baf0aa0db8ce86b86cfd6845e9a8dc124cf3117b93916bb8590d79082bbf7c8',
      lmManifest: '753a57b07a385abff1c286d6e6082886dbd124047f9a5ce3239e4c7c341511bb',
    },
  },
  {
    sectorId: 'sec_3_foundry_rail', stage: 'core_s3', prefix: 'v8p_lm_cs3_',
    paletteKeys: ['sea', 'metal', 'trim'], minSprites: 6, maxColours: 16,
    makeField: () => new Sector3FoundryField('sec_3_foundry_rail'),
    // Last profile straddles landmarks in act2_smelter and act3_fortress. Blit in that state.
    seams: [regular, fractional, [0, 520, 1_180, 1_744, 2_276, 3_080, 3_644, 4_420]],
    corridors: [regular],
    runs: [runs[0], runs[2]], blitRow2x: 80, blitSegment: null,
    hashes: {
      tilesetPng: '5590a7b4802ad98bf9912fa77b6db8d970442058745d2d5833ecbcb23ed681e2',
      tilesetJson: 'b05764ce5217630e8fc66e2a38fb668b6f1fb4600c710d13326326e598cff61e',
      mapJson: '06082f7ca898169d6d9b61073ab36f2f9eb4d2112bbfac5d99c7fabdab26f5b1',
      lmPng: 'c736c6ca76cd881ec516f6636b376891be23653831e8776741c2c2f1f380a8a3',
      lmManifest: '6fc36ec8a2e1b061131285e20817fb16f12e48247bd1155f166f38427e7c1135',
    },
  },
  {
    sectorId: 'sec_4_scorched_dune', stage: 'core_s4', prefix: 'v8p_lm_cs4_',
    paletteKeys: ['sea', 'canyon', 'bastion'], minSprites: 6, maxColours: 16,
    makeField: () => new Sector4DuneField('sec_4_scorched_dune'),
    seams: [regular, fractional, [0, 1_260, 2_120, 2_890, 3_600, 4_410, 5_100, 5_850]],
    corridors: [regular, fractional, long],
    runs, blitRow2x: 920, blitSegment: 0,
    hashes: {
      tilesetPng: '6329f7985f7d91dc93bb8781fd536aed190d31dd167c01c0f82f5139855aa8dc',
      tilesetJson: '62a168012614bb44db33798966a425e4098eb6d2e9f921a14b86e116571958d7',
      mapJson: '0c0214d4df0715d5f7002df81159a8ccf051b6ea72a5124621547053fb39126b',
      lmPng: '0b7b5d2637847088b220926e4b46ad5ee6f70778e4881c06ad06ad0ac05a768d',
      lmManifest: '0039598efb41ef553bbf20ea1b5288bfbac0900a24e9dff7e591a22b081318f8',
    },
  },
  {
    sectorId: 'sec_5_frostbound_perimeter', stage: 'core_s5', prefix: 'v8p_lm_cs5_',
    paletteKeys: ['sea', 'ice', 'fort'], minSprites: 6, maxColours: 16,
    makeField: () => new Sector5ArcticField('sec_5_frostbound_perimeter'),
    seams: [regular, fractional, short],
    corridors: [regular, fractional, long],
    runs: [runs[0], runs[1], runs[2], { seed: 5050, style: 'mastered' }],
    blitRow2x: 80, blitSegment: 0,
    hashes: {
      tilesetPng: '180b464f12136f82a081a2a31ca2f92ca4c56500b8d26a608994209342969754',
      tilesetJson: '9209822a97438e412b62c0796ecf88b43117a7f5fe558e454fa118c5bfb25a7b',
      mapJson: 'f4cd3e10ecb3dbf42e7d82b8a26ac7c57e07d3aa98114ef63bc4af49cfa4c325',
      lmPng: '007d9a55a254a8c64005ddd92cc812e6891878b24346398491ec4beffea67cd7',
      lmManifest: '0699b5b525df301bc76cfaf2b3b4a6277642a5e57fd54acf4eb43c4a76f89a56',
    },
  },
  {
    sectorId: 'sec_6_sky_citadel', stage: 'core_s6', prefix: 'v8p_lm_cs6_',
    paletteKeys: ['sky', 'steel', 'citadel'], minSprites: 6, maxColours: 16,
    makeField: () => new Sector6SkyField('sec_6_sky_citadel'),
    seams: [regular, fractional, short, [0, 520, 1_180, 1_818, 2_268, 2_718, 3_400, 4_100]],
    corridors: [
      [0, 520, 1_180, 2_530, 3_180, 4_620, 5_240, 6_500],
      [0, 845, 1_912, 3_262, 4_120, 5_560, 6_310, 7_570],
      [0, 390, 910, 2_260, 2_900, 4_340, 4_960, 6_220],
      [0, 1_260, 2_520, 3_870, 4_790, 6_230, 7_110, 8_370],
    ],
    runs, blitRow2x: 80, blitSegment: 3,
    hashes: {
      tilesetPng: 'acacd6259adc295381233703bf0beb5761c76e669176bb7e94d737439e21d3df',
      tilesetJson: '4dc79b880fbe45e3f9ffcc85a852761ef71e4cd6f4f4da8d42e2762cfe00fe7a',
      mapJson: 'e1d42317a3bc6d9a3df2afab2ccf658c86823f82b02ef57b1c211bec6179dbd2',
      lmPng: '7cd433ed2a273300bb773740e9343514f2b8444eb7bd9994e677140aab930d10',
      lmManifest: '67139349d41085c0087055307ec958372c9d467c73940d9ee5afd847990b618b',
    },
  },
  {
    sectorId: 'sec_7_volcanic_caldera', stage: 'core_s7', prefix: 'v8p_lm_cs7_',
    paletteKeys: ['sea', 'basalt', 'steel'], minSprites: 8, maxColours: 15,
    makeField: () => new Sector7VolcanoField('sec_7_volcanic_caldera'),
    hashes: { // pixellab-w1d
      tilesetPng: '906c881a4c45aa9f096a33b481729a1923a39e47272bc8150535155d778bdfd9',
      tilesetJson: '114470494f5b9e00bab434d308b38719636b5d3c3a82dc7d79479299e07b6927',
      mapJson: '25e22337f51963b6ffc2de30bd866da27e1209724a06d438223a6756a8b02e20',
      lmPng: 'de922693caa4f4766c64c0b456dbfb8271a2836a7a0dec27f03d75b4197153bf',
      lmManifest: '75106b652d263aac177547570f5e38f963bfc911eb16595fe20e9eba0dc352a2',
    },
  },
  {
    sectorId: 'sec_8_tempest_trench', stage: 'core_s8', prefix: 'v8p_lm_cs8_',
    paletteKeys: ['sea', 'steel', 'rig'], minSprites: 8, maxColours: 15,
    makeField: () => new Sector8TempestField('sec_8_tempest_trench'),
    hashes: {
      tilesetPng: '010fde3f9f6dbf778ab6a798aa65d626cc75716f6a3f42bf5e7beee1eb760bff',
      tilesetJson: '3566a4e73be52f84ada420177c8c72c7d571afb5e74d5277a64d0f98044a663d',
      mapJson: '991dad9a5bed36ca03328f3b2fbcb202eb03e85962e95c29b4912d433beb0ace',
      lmPng: '819cc0acaaf9e0f0e1419135994c8e657c6ffb59d98697066becdd83ff221679',
      lmManifest: 'f5a829b111717171256cd7ade515459c6708ff4e703f1d3461365913b3c0105d',
    },
  },
  {
    sectorId: 'sec_9_iron_bastion', stage: 'core_s9', prefix: 'v8p_lm_cs9_',
    paletteKeys: ['sea', 'metal', 'copper'], minSprites: 8, maxColours: 15,
    makeField: () => new Sector9BastionField('sec_9_iron_bastion'),
    hashes: {
      tilesetPng: 'e8e4dc019dc637467cc5a68f6c822c674a59a4f4e29d789a0e8fabaa1eec1557',
      tilesetJson: '53816849486008fa4ddce0723cdd2d026b4bcf81e955d6337f65fae1c4ae0226',
      mapJson: 'ee6c0f40d8415a05586b65b9b654f7bea1ff27313ddcfc555fc34dc1b03ffbda',
      lmPng: '4cd4609cc90eb9868eabe225f02974a3df9b211a78f3f683c862dfbbd50f61ef',
      lmManifest: 'e89454436079c42a346fa7286f1a593ae9b24a65e780f922abad2bac430c0a42',
    },
  },
  {
    sectorId: 'sec_10_apex_overlord', stage: 'core_s10', prefix: 'v8p_lm_cs10_',
    paletteKeys: ['sky', 'hull', 'brass'], minSprites: 8, maxColours: 15,
    makeField: () => new Sector10ApexField('sec_10_apex_overlord'),
    hashes: {
      tilesetPng: '349edaeda751edd3adbf7c3c5136327ed1247d7a18b9854a1c02307a8b360e9c',
      tilesetJson: '5952270d1a85fe3b15b60e73528293185f7e48c09365bdfb89f6663f0b0d6386',
      mapJson: '795004f079b29c92cf8d1018fa38d1d176d3588c8d7a5f6a697075c848660be7',
      lmPng: '088705d8a00f1d91e36cd1124cc42a541a02de8b8b85f34bff322ed0de8917f2',
      lmManifest: 'd25f2ea33cb6a1c1ba000df7af6c8687858e5d109e520e5f9806c53f8eb21f9b',
    },
  },
] as const;

function checkSeams(field: CoreStageTileField, sectorId: string, profiles: readonly (readonly number[])[]): boolean {
  let sawStraddling = false;
  for (const scrolls of profiles) {
    field.reset(sectorId);
    field.observeTimeline(sectorId, 0, scrolls[0]!);
    for (let seg = 1; seg < scrolls.length; seg++) {
      const scrollPx = scrolls[seg]!;
      const minWy = Math.floor(scrollPx);
      const maxWy = minWy + PLAYFIELD_H - 1;
      const trWy = Math.round(scrollPx + PLAYFIELD_H);
      const rowsBefore: Uint8Array[] = [];
      for (let wy = minWy; wy <= maxWy; wy++) rowsBefore.push(field.rowCodesAt(wy).slice());
      const lmsBefore: StageLandmark[] = [];
      field.queryVisibleLandmarks(minWy, maxWy, lmsBefore);
      if (lmsBefore.some((l) => l.y - l.h + 1 < trWy && l.y >= trWy)) sawStraddling = true;

      field.observeTimeline(sectorId, seg, scrollPx);
      for (let wy = minWy; wy <= maxWy; wy++) {
        const row = field.rowCodesAt(wy);
        const before = rowsBefore[wy - minWy]!;
        if (Buffer.compare(row, before) !== 0) {
          const x = row.findIndex((code, i) => code !== before[i]);
          expect.fail(`${sectorId} visible row wy=${wy} popped on seg ${seg} seam at x=${x}: ${before[x]} -> ${row[x]}`);
        }
      }
      const lmsAfter: StageLandmark[] = [];
      field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
      expect(lmsAfter, `${sectorId} visible landmarks popped on seg ${seg} seam`).toEqual(lmsBefore);
      // S4 replacement chunks must not receive filler landmarks.
      if (sectorId === 'sec_4_scorched_dune' && (seg === 1 || seg === 5)) {
        const lms: StageLandmark[] = [];
        field.queryVisibleLandmarks(trWy, trWy + 128, lms);
        for (const l of lms) {
          const foot = l.y - l.h + 1;
          expect(foot < trWy || foot >= trWy + 128, `landmark ${l.id} bled into seg ${seg} transition span`).toBe(true);
        }
      }
    }
  }
  return sawStraddling;
}

describe.each(CORE_STAGES)('$stage ($sectorId)', (spec) => {
  const { stage, sectorId, prefix, hashes, makeField } = spec;
  const lmDir = `assets/sprites/${stage}-landmarks`;
  const tileset = json<TilesetFile>(`assets/tiles/${stage}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${stage}.json`);
  const palette = json<Record<string, string[]> & { shared: { black: string } }>(`assets/palettes/${stage}.json`);
  const pack = json<PackFile>(`${lmDir}/manifest.json`);
  const tiles = b64(tileset.tiles);
  const [W0, W1] = tileset.waterCodes;

  it('registers the Core stage and matches the pinned asset hashes', () => {
    expect(registeredCoreStageTileKits()).toContain(sectorId);
    const kit = stageTileKit(sectorId);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(prefix);
    expect(sha(`assets/tiles/${stage}/tileset.png`)).toBe(hashes.tilesetPng);
    expect(sha(`assets/tiles/${stage}/tileset.json`)).toBe(hashes.tilesetJson);
    expect(sha(`assets/maps/${stage}.json`)).toBe(hashes.mapJson);
    expect(sha(`${lmDir}/${pack.image}`)).toBe(hashes.lmPng);
    expect(pack.imageSha256).toBe(hashes.lmPng);
    expect(sha(`${lmDir}/manifest.json`)).toBe(hashes.lmManifest);
    if (stage === 'core_s9') expect(tileset.tileCount).toBeGreaterThanOrEqual(1_100);
  });

  describe('committed assets & palette law', () => {
    it('uses <= 48 authored stage colours, stays out of enemy-bullet band, and matches PNG sheet byte-for-byte', () => {
      const allowed = [palette.shared.black, ...spec.paletteKeys.flatMap(k => palette[k]!)].map((c) => c.toLowerCase());
      expect(allowed.length).toBeLessThanOrEqual(48);
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      expect(tiles).toHaveLength(tileset.tileCount * 256);
      const bad = tiles.findIndex(c => !(c >= 1 && c <= allowed.length || c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT));
      expect(bad, `${sectorId} invalid tile code ${tiles[bad]} at byte ${bad}`).toBe(-1);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);

      const img = decodePng(read(`assets/tiles/${stage}/tileset.png`));
      const kit = stageTileKit(sectorId)!;
      const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    it('no tile exceeds 10% checkerboard dither and the live stage fits the RAM cap', async () => {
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

      const data = await loadStageTiles(sectorId);
      expect(data).not.toBeNull();
      expect(data!.core).toBeDefined();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('sea codes resolve to sea palette colours across all 4 frames', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      const bad = pat.findIndex(c => c < W0 || c > W1);
      expect(bad, `${sectorId} sea pattern code ${pat[bad]} at byte ${bad} outside ${W0}..${W1}`).toBe(-1);
      expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
      for (const g of sea.glint) expect(g >= W0 && g <= W1).toBe(true);
      for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
    });

    it('landmark pack is listed in packs.json, follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
      const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
      expect(packs.packs).toContain(`${stage}-landmarks`);
      expect(pack.version).toBe(1);
      expect(pack.sprites.length).toBeGreaterThanOrEqual(spec.minSprites);
      const img = decodePng(read(`${lmDir}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(prefix)).toBe(true);
        expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
        expect(s.pixelScale).toBe(1);
        expect(s.silhouette).toBe(false);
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
            expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(spec.maxColours);
      }
      // Every chunk landmark id resolves to a pack sprite and sits on whole logical pixels
      for (const ch of Object.values(coreMap.chunks)) {
        for (const l of ch.landmarks) {
          const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, prefix));
          expect(sp, l.id).toBeDefined();
          expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
          expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        }
      }
    });
  });

  it('activates CoreStageTileField once decoded', async () => {
    await stageTileKitPending(sectorId);
    const field = getTerrainFieldForSector(sectorId);
    expect(field).toBeInstanceOf(CoreStageTileField);
    expect(field.currentSectorId).toBe(sectorId);
  });

  // Late sectors use the common bridge-aware surface grid instead of the S1–S6 live runs.
  if (!('runs' in spec)) {
    it('matches the analytic surface across synthetic segments, including bridges', () => {
      const decoded = decodeStageTiles(stageTileKit(sectorId)!, { tileset, map: coreMap });
      expect(stageTileRamBytes(decoded)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
      const field = new CoreStageTileField(makeField(), decoded);
      const scrolls = [0, 540, 1_240, 2_580, 3_240, 4_680, 5_320, 6_600];
      field.observeTimeline(sectorId, 0, scrolls[0]!);
      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        field.observeTimeline(sectorId, seg, scrollPx);
        const transitionWy = scrollPx + PLAYFIELD_H;
        for (let wyOff = 0; wyOff <= 256; wyOff += 32) {
          const wy = transitionWy + wyOff;
          for (const x of [12, 48, 96, 135, 174, 222, 258]) {
            const surf = field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
            const expectedDrawnNonSolid = surf === 'bridge' ? true : isNonSolidSurface(surf);
            expect(field.isDrawnWaterAt(x, wy), `${stage} seg=${seg} x=${x} wy=${wy} surf=${surf}`).toBe(expectedDrawnNonSolid);
          }
        }
      }
    });
    return;
  }

  it('preserves analytic terrain queries while suppressing legacy props', async () => {
    const data = (await loadStageTiles(sectorId))!;
    const raw: BiomeTerrainField = makeField();
    const wrapped = new CoreStageTileField(makeField(), data);
    const timeline = stage === 'core_s1'
      ? [0, 1_080, 1_640, 2_720, 3_360.5, 4_500, 5_180, 6_080]
      : [0, 610, 1260, 1845.5, 2410, 3120.25, 3790, 4520];
    for (const [seg, scrollPx] of timeline.entries()) {
      raw.observeTimeline(sectorId, seg, scrollPx);
      wrapped.observeTimeline(sectorId, seg, scrollPx);
      for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
        for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
          const surface = raw.sampleSurface(sx, sy, scrollPx);
          const hidden = stage === 'core_s5';
          expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(hidden && surface === 'bridge' ? 'water' : surface);
          expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(hidden ? null : raw.findBridgeNear(sx, sy, scrollPx, 4));
        }
      }
      const ba: TerrainBridgeAnchor[] = [];
      const bb: TerrainBridgeAnchor[] = [];
      if (stage === 'core_s5') {
        // No legacy ice_truss sprites over the Frozen Sea.
        expect(wrapped.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, ba)).toBe(0);
        expect(wrapped.queryBridgesInWorldYRange(scrollPx + PLAYFIELD_H, scrollPx + PLAYFIELD_H * 2, ba)).toBe(0);
      } else if (seg < 7) {
        expect(wrapped.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, ba)).toBe(
          raw.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, bb),
        );
        expect(ba).toEqual(bb);
      } else {
        expect(wrapped.queryBridgesInWorldYRange(scrollPx + PLAYFIELD_H, scrollPx + PLAYFIELD_H * 2, ba)).toBe(0);
      }
      const legacyDrawProps: TerrainStamp[] = [];
      expect(wrapped.queryCanopiesInWorldYRange(scrollPx - 36, scrollPx + PLAYFIELD_H + 36, legacyDrawProps)).toBe(0);
      expect(legacyDrawProps).toEqual([]);
    }
  });

  it('preserves visible rows and landmarks at elastic seams and blits 2x2 palette blocks', async () => {
    const data = (await loadStageTiles(sectorId))!;
    const field = new CoreStageTileField(makeField(), data);
    const sawStraddling = checkSeams(field, sectorId, spec.seams);
    if (stage === 'core_s3' || stage === 'core_s6') expect(sawStraddling).toBe(true);

    const { blitSegment, blitRow2x } = spec;
    if (blitSegment !== null) {
      field.reset(sectorId);
      field.observeTimeline(sectorId, blitSegment, 0);
      if (stage === 'core_s4') field.observeTimeline(sectorId, 1, 100);
    }
    const allowed = new Set(data.palette32.slice(1));
    const theme = biomeForSector(sectorId);
    const h = 160;
    const out = new Uint8ClampedArray(RENDER_W * h * 4);
    field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: blitRow2x, maxWorldRow2x: blitRow2x + h - 1, theme });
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
    if (stage !== 'core_s3') expect(colours.size).toBeGreaterThan(8);
  });

  const liveRuns: readonly { seed: number; style: 'baseline' | 'mastered' }[] = spec.runs;
  it.each(liveRuns)('matches every live ground enemy path · $style, seed $seed', async (run) => {
    const data = (await loadStageTiles(sectorId))!;
    const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
    let totalChecked = 0;
    let totalTreads = 0;
    const world = createCampaignWorld({
      style: run.style,
      seed: run.seed,
      startSectorId: sectorId,
      maxSectorIndex: startSectorIndex,
      p1WeaponId: 'wpn_spread',
    });
    const field = new CoreStageTileField(makeField(), data);
    const mismatches: string[] = [];

    while ((world.phase === 'Playing' || world.phase === 'RefitOffer') && world.tick < 20_000) {
      if (world.phase === 'RefitOffer') {
        if (pickRefitOfferForBot(world).length === 0) throw new Error(`Refit Bay stuck at tick ${world.tick}`);
        continue;
      }
      const p1Input = campaignBotInput(run.style, world, 0);
      stepWorld(world, p1Input, 0, CONTENT_REGISTRY, { maxSectorIndex: startSectorIndex });

      const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
      field.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);

      for (let i = 0; i < world.pools.enemies.length; i++) {
        const e = world.pools.enemies[i]!;
        if (!e.active || e.bossPartId !== null || e.enemyId === null) continue;
        const def = CONTENT_REGISTRY.enemies[e.enemyId];
        if (def.layer !== 'ground') continue;
        const sx = e.x / FX_SCALE;
        const sy = e.y / FX_SCALE;
        if (sy < 0 || sy > PLAYFIELD_H) continue;

        totalChecked++;
        const surf = field.sampleSurface(sx, sy, scrollPx);
        const analyticWater = isNonSolidSurface(surf);
        const drawnWater = field.isDrawnWaterAt(sx, screenYToWorldY(sy, scrollPx));
        if (drawnWater !== analyticWater && mismatches.length < 10) {
          mismatches.push(
            `seed=${run.seed} style=${run.style} tick=${world.tick} seg=${world.timeline.segmentIndex} ` +
              `${e.enemyId} (${sx.toFixed(1)},${sy.toFixed(1)}) scroll=${scrollPx.toFixed(1)} ` +
              `analytic=${surf} drawnWater=${drawnWater}`,
          );
        }
      }

      if (world.boss.active && world.boss.bossId === 'boss_s5_cryo_carrier') {
        const bx = world.boss.x / FX_SCALE;
        const by = world.boss.y / FX_SCALE;
        for (const treadOff of [-48, 48] as const) {
          for (const dx of [-9, 0, 9] as const) {
            const tx = bx + treadOff + dx;
            if (by < 0 || by > PLAYFIELD_H) continue;
            totalTreads++;
            const wy = screenYToWorldY(by, scrollPx);
            if (field.isDrawnWaterAt(tx, wy) && mismatches.length < 10) {
              mismatches.push(`boss tread in water seed=${run.seed} tick=${world.tick} tx=${tx.toFixed(1)} wy=${wy.toFixed(1)}`);
            }
          }
        }
      }
    }
    expect(mismatches, `seed=${run.seed} style=${run.style}`).toEqual([]);
    // Per-seed floors also enforce the old aggregate minima (2,000 over four runs, 1,000 over two).
    expect(totalChecked).toBeGreaterThan(500);
    if (stage === 'core_s5') expect(totalTreads).toBeGreaterThan(125);
  });

  it('matches drawn water and solid corridors across synthetic segment lengths', async () => {
    const data = (await loadStageTiles(sectorId))!;
    for (const scrolls of spec.corridors) {
      const field = new CoreStageTileField(makeField(), data);
      field.observeTimeline(sectorId, 0, scrolls[0]!);
      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        field.observeTimeline(sectorId, seg, scrollPx);
        const transitionWy = scrollPx + PLAYFIELD_H;
        const check = (x: number, wy: number, water: boolean) => {
          const drawn = field.isDrawnWaterAt(x, wy);
          if (drawn !== water) expect(drawn, `${stage} seg=${seg} x=${x} wy=${wy}`).toBe(water);
        };
        const surface = (x: number, wy: number) => field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
        for (let offset = 0; offset <= 320; offset += 16) {
          const wy = transitionWy + offset;
          switch (stage) {
            case 'core_s1':
              for (const x of [40.5, 54, 65, 135, 189, 205, 229.5]) check(x, wy, isNonSolidSurface(surface(x, wy)));
              if (seg <= 5 && surface(20, wy) === 'water') check(20, wy, true);
              if (seg === 7 || (seg === 6 && offset >= 50)) {
                for (const x of [12, 27, 40.5, 135, 229.5, 256]) {
                  check(x, wy, isNonSolidSurface(surface(x, wy)));
                  check(x, wy, false);
                }
              }
              break;
            case 'core_s2':
              for (let x = 88; x <= 182; x += 6) check(x, wy, true);
              break;
            case 'core_s3':
              if (offset > 240) break;
              for (const x of [0, 12, 34, 236, 250, 269]) check(x, wy, true);
              for (const x of [35, 44, 68, 100, 135, 170, 202, 226, 235]) check(x, wy, false);
              break;
            case 'core_s4':
              for (const x of [28, 48, 68, 84, 98, S4_OASIS_MIN_X - 4, S4_OASIS_MAX_X + 4, 172, 186, 202, 222, 242]) check(x, wy, false);
              if (seg <= 4 && (seg !== 1 || offset >= 64)) {
                for (const x of [131, 135, 139]) check(x, wy, true);
              }
              if (seg >= 5 && (seg !== 5 || offset >= 48)) {
                for (let x = 28; x <= 242; x += 14) check(x, wy, false);
              }
              break;
            case 'core_s5':
              for (const x of [132, 135, 138]) check(x, wy, true);
              for (const x of [32, 48, 64, 80, 96, 174, 190, 206, 222, 238]) check(x, wy, false);
              break;
            case 'core_s6':
              for (const x of [6, 18, 26, 30, 48, 80, 135, 190, 222, 240, 244, 256, 264]) {
                check(x, wy, isNonSolidSurface(surface(x, wy)));
              }
              break;
          }
        }
        // S2 island spawn corridors use a separate 12 px grid.
        if (stage === 'core_s2' && (seg === 1 || seg === 3 || seg === 5)) {
          for (let offset = 34; offset <= 230; offset += 12) {
            const wy = transitionWy + offset;
            for (const x of [30, 38, 44, 52, 58, 212, 220, 226, 234, 240]) check(x, wy, isNonSolidSurface(surface(x, wy)));
          }
        }
      }
    }
  });

  if (stage === 'core_s1') {
    it('keeps valley landmarks clear of opening ground spawns and paths', () => {
      const valleyLms = coreMap.chunks.valley_loop!.landmarks;
      expect(valleyLms.length).toBeGreaterThanOrEqual(8);
      expect(valleyLms.length).toBeLessThanOrEqual(12);
      // Wave 12 (2026-12-09): no decorative landmark art box in valley_loop may overlap any
      // Sector 1 opening-segment (seg0) ground-unit spawn position or its on-screen horizontal path.
      const seg0 = CONTENT_REGISTRY.sectors[sectorId].segments[0]!;
      expect(seg0.kind).toBe('fixed_set_piece');
      const valleyH = coreMap.chunks.valley_loop!.rows * 16;
      if (seg0.kind === 'fixed_set_piece') {
        const scrollPxPerTick = seg0.scrollSpeedFx / FX_SCALE;
        for (const ev of seg0.events) {
          const def = CONTENT_REGISTRY.enemies[ev.enemyId];
          if (def.layer !== 'ground') continue;
          const vxPxPerTick = ev.path === 'scroll_ground' ? def.moveSpeedFx / FX_SCALE : 0;
          for (let i = 0; i < ev.count; i++) {
            const spawnX = ((ev.xFracBps + i * ev.xStepBps) * PLAYFIELD_W) / 10_000;
            const pathEndX = Math.min(PLAYFIELD_W, spawnX + vxPxPerTick * (PLAYFIELD_H / scrollPxPerTick));
            const spawnWy = (PLAYFIELD_H + (ev.atTick + i * ev.spacingTicks) * scrollPxPerTick) % valleyH;
            for (const l of valleyLms) {
              const yMin = l.y - l.h;
              const yMax = l.y;
              const overlapsSpawn = spawnX >= l.x && spawnX <= l.x + l.w && spawnWy >= yMin && spawnWy <= yMax;
              const overlapsPath = pathEndX >= l.x && spawnX <= l.x + l.w && spawnWy >= yMin && spawnWy <= yMax;
              expect(
                overlapsSpawn || overlapsPath,
                `seg0 ${ev.enemyId} (atTick=${ev.atTick}#${i} x=${spawnX.toFixed(1)}..${pathEndX.toFixed(1)} wy=${spawnWy.toFixed(1)}) overlaps ${l.id} (x=${l.x}..${l.x + l.w} wy=${yMin}..${yMax})`,
              ).toBe(false);
            }
          }
        }
      }
    });
  }

  if (stage === 'core_s5') {
    it('keeps ground structures clear of landmarks and opening spawns on solid snow', () => {
      // G1-D + R1-B + R1-B2: scroll-invariant ground-structure landmark clearance across pack_sea_loop,
      // gauntlet_loop, and citadel_loop. Segments 2/4/6 enter at arbitrary world scroll after elastic segments,
      // so every landmark in their chunks must clear the opaque hull X-span of every ground spawn across ALL Y.
      const BODY_HALF_W: Record<string, number> = {
        enemy_radar_spire: 19,
        enemy_destructible_hangar: 28,
        enemy_fuel_depot: 21,
        enemy_aa_turret: 18,
        enemy_heavy_landship: 28,
      };
      const segChunks: readonly (readonly [number, keyof typeof coreMap.chunks, boolean])[] = [
        [0, 'pack_sea_loop', false],
        [2, 'pack_sea_loop', true],
        [4, 'gauntlet_loop', true],
        [6, 'citadel_loop', true],
      ];
      let verifiedSeg4Hangar = false;
      for (const [segIdx, chunkKey, anyScroll] of segChunks) {
        const seg = CONTENT_REGISTRY.sectors[sectorId].segments[segIdx]!;
        expect(seg.kind, `seg${segIdx}`).toBe('fixed_set_piece');
        if (seg.kind !== 'fixed_set_piece') continue;
        const ch = coreMap.chunks[chunkKey]!;
        expect(ch.landmarks.length, `${chunkKey} keeps landmarks`).toBeGreaterThan(0);
        const loopH = ch.rows * 16;
        const scrollPxPerTick = seg.scrollSpeedFx / FX_SCALE;
        for (const ev of seg.events) {
          const def = CONTENT_REGISTRY.enemies[ev.enemyId];
          if (def.layer !== 'ground') continue;
          const bodyHalfW = BODY_HALF_W[ev.enemyId] ?? Math.ceil((def.visHalfWFx ?? def.hitboxRadiusFx) / FX_SCALE);
          const halfH = (def.visHalfHFx ?? def.hitboxRadiusFx) / FX_SCALE;
          const spawnX = (ev.xFracBps * PLAYFIELD_W) / 10_000;
          const spawnWy = (PLAYFIELD_H + ev.atTick * scrollPxPerTick) % loopH;
          if (segIdx === 4 && ev.atTick === 47 && ev.enemyId === 'enemy_destructible_hangar') {
            verifiedSeg4Hangar = true;
          }
          for (const l of ch.landmarks) {
            if (anyScroll) {
              // Scroll-invariant: zero X overlap at any world scroll offset
              const xOverlaps = spawnX + bodyHalfW > l.x && spawnX - bodyHalfW < l.x + l.w;
              expect(
                xOverlaps,
                `seg${segIdx} ${ev.enemyId} (x=${spawnX.toFixed(1)}±${bodyHalfW}) X-overlaps ${chunkKey}:${l.id} (x=${l.x}..${l.x + l.w})`,
              ).toBe(false);
            } else {
              for (const shift of [-loopH, 0, loopH] as const) {
                const wyS = spawnWy + shift;
                const overlaps =
                  spawnX + bodyHalfW > l.x && spawnX - bodyHalfW < l.x + l.w &&
                  wyS + halfH > l.y - l.h && wyS - halfH < l.y;
                expect(
                  overlaps,
                  `seg${segIdx} ${ev.enemyId} (atTick=${ev.atTick} x=${spawnX.toFixed(1)}±${bodyHalfW} wy=${spawnWy.toFixed(1)}±${halfH}) overlaps ${chunkKey}:${l.id} (x=${l.x}..${l.x + l.w} wy=${l.y - l.h}..${l.y})`,
                ).toBe(false);
              }
            }
          }
        }
      }
      expect(verifiedSeg4Hangar).toBe(true);

      const seg0 = CONTENT_REGISTRY.sectors[sectorId].segments[0]!;
      expect(seg0.kind).toBe('fixed_set_piece');
      const packChunk = coreMap.chunks.pack_sea_loop!;
      const packH = packChunk.rows * 16;
      const packCells = new Uint16Array(b64(packChunk.cells).buffer);
      const packCodeAt = (x: number, wy: number): number => {
        const wyi = ((Math.floor(wy) % packH) + packH) % packH;
        const row = Math.floor(wyi / 16);
        const col = Math.max(0, Math.min(16, Math.floor((Math.floor(x) + 1) / 16)));
        const lx = Math.max(0, Math.min(15, Math.floor(x) + 1 - col * 16));
        const ly = Math.max(0, Math.min(15, 15 - (wyi - row * 16)));
        return tiles[packCells[row * 17 + col]! * 256 + ly * 16 + lx]!;
      };
      // Palette order: black(1), sea(2..13), ice(14..28), fort(29..43) -> DK0..DK4 are 29..33
      const isDarkBlackIce = (c: number): boolean => c === 1 || (c >= 29 && c <= 33) || (c >= W0 && c <= W1) || c >= SPECIAL_BASE;
      if (seg0.kind === 'fixed_set_piece') {
        const scrollPxPerTick = seg0.scrollSpeedFx / FX_SCALE;
        for (const ev of seg0.events) {
          const def = CONTENT_REGISTRY.enemies[ev.enemyId];
          if (def.layer !== 'ground') continue;
          const spawnX = (ev.xFracBps * PLAYFIELD_W) / 10_000;
          const spawnWy = (PLAYFIELD_H + ev.atTick * scrollPxPerTick) % packH;
          // Every seg0 ground enemy core footprint rests on solid snow/ice floe, never water-like black ice DK0..DK4
          const padR = Math.round(def.hitboxRadiusFx / FX_SCALE);
          for (let dy = -padR; dy <= padR; dy += 2) {
            for (let dx = -padR; dx <= padR; dx += 2) {
              const c = packCodeAt(spawnX + dx, spawnWy + dy);
              if (isDarkBlackIce(c)) expect.fail(
                `seg0 ${ev.enemyId} at (${(spawnX + dx).toFixed(1)},${(spawnWy + dy).toFixed(1)}) sits on dark black-ice/sea code ${c}`,
              );
            }
          }
        }
      }
    });

    it('keeps live ground enemy bodies clear of visible landmarks across variable entry scroll (mastered seed 8, wpn_flamer)', async () => {
      const data = (await loadStageTiles(sectorId))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      const world = createCampaignWorld({
        style: 'mastered',
        seed: 8,
        startSectorId: sectorId,
        maxSectorIndex: startSectorIndex,
        p1WeaponId: 'wpn_flamer',
      });
      const field = new CoreStageTileField(makeField(), data);
      const BODY_HALF: Record<string, readonly [number, number]> = {
        enemy_radar_spire: [19, 27],
        enemy_destructible_hangar: [28, 23],
        enemy_fuel_depot: [21, 18],
        enemy_aa_turret: [18, 18],
        enemy_heavy_landship: [28, 32],
      };
      const overlaps: string[] = [];
      let sawSeg4Hangar = false;
      const visible: StageLandmark[] = [];
      for (let t = 0; t < 4_500 && world.phase !== 'Victory' && world.phase !== 'GameOver'; t++) {
        if (world.phase === 'RefitOffer') {
          if (pickRefitOfferForBot(world).length === 0) throw new Error(`Refit Bay stuck at tick ${world.tick}`);
          continue;
        }
        const p1Input = campaignBotInput('mastered', world, 0);
        stepWorld(world, p1Input, 0, CONTENT_REGISTRY, { maxSectorIndex: startSectorIndex });
        const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
        field.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);
        field.queryVisibleLandmarks(scrollPx, scrollPx + PLAYFIELD_H, visible);
        for (let i = 0; i < world.pools.enemies.length; i++) {
          const e = world.pools.enemies[i]!;
          if (!e.active || e.bossPartId !== null || e.enemyId === null) continue;
          const def = CONTENT_REGISTRY.enemies[e.enemyId];
          if (def.layer !== 'ground') continue;
          const sx = e.x / FX_SCALE;
          const sy = e.y / FX_SCALE;
          if (sy < 0 || sy > PLAYFIELD_H) continue;
          if (world.timeline.segmentIndex === 4 && e.enemyId === 'enemy_destructible_hangar') sawSeg4Hangar = true;
          const [hw, hh] = BODY_HALF[e.enemyId] ?? [18, 18];
          const wy = screenYToWorldY(sy, scrollPx);
          for (const l of visible) {
            if (sx + hw > l.x && sx - hw < l.x + l.w && wy + hh > l.y - l.h && wy - hh < l.y) {
              if (overlaps.length < 8) {
                overlaps.push(
                  `tick=${world.tick} seg=${world.timeline.segmentIndex} scroll=${scrollPx.toFixed(1)} ${e.enemyId}@(${sx.toFixed(1)},${wy.toFixed(1)}) vs ${l.id}@(${l.x}..${l.x + l.w},${l.y - l.h}..${l.y})`,
                );
              }
            }
          }
        }
      }
      expect(sawSeg4Hangar, 'expected live mastered seed-8 run to reach seg4 hangar').toBe(true);
      expect(overlaps).toEqual([]);
    });

    it('keeps composed pack_sea_loop -> gauntlet_loop seam (worldY 1859 vs 1860) free of abrupt ice-to-DK-ocean cuts (N01-2)', async () => {
      const data = (await loadStageTiles(sectorId))!;
      const field = new CoreStageTileField(makeField(), data);
      const packOnly = new CoreStageTileField(makeField(), data);
      packOnly.observeTimeline(sectorId, 0, 0);

      // Step seg 0 -> 1 -> 2 -> 3 so pack_sea_loop hands off to gauntlet_loop at transitionWorldY = 1_500 + 360 = 1_860
      field.observeTimeline(sectorId, 0, 0);
      field.observeTimeline(sectorId, 1, 500);
      field.observeTimeline(sectorId, 2, 1_000);
      field.observeTimeline(sectorId, 3, 1_500);

      // Palette order: black(1), sea(2..13), ice(14..28), fort(29..43) -> DK0..DK4 are 29..33
      const isIce = (c: number): boolean => c >= 14 && c <= 28;
      const isDkOcean = (c: number): boolean => c === 1 || (c >= 29 && c <= 33);

      const row1859 = field.rowCodesAt(1_859).slice();
      const row1860 = field.rowCodesAt(1_860).slice();
      const packRow1860 = packOnly.rowCodesAt(1_860).slice();

      // Exact row parity across the seam: gauntlet_loop at 1860 matches pack_sea_loop at 1860 (zero step cut at x=13..30 or anywhere!)
      expect(row1860).toEqual(packRow1860);

      // Explicit N01-2 check: ZERO seam-induced ice-to-DK-ocean step cuts (and no wide horizontal cliff at x=13..30)
      let seamInducedIceToDk = 0;
      let iceToDkAtFlank = 0;
      for (let x = 0; x < PLAYFIELD_W; x++) {
        const px = x + 1; // ORIGIN_X = -1
        const wasIce = isIce(row1859[px]!);
        const nowDk = isDkOcean(row1860[px]!);
        if (wasIce && nowDk && !isDkOcean(packRow1860[px]!)) seamInducedIceToDk++;
        if (x >= 13 && x <= 30 && wasIce && nowDk) iceToDkAtFlank++;
      }
      expect(seamInducedIceToDk, 'seam-induced ice-to-DK-ocean step cut on worldY 1859 -> 1860').toBe(0);
      expect(iceToDkAtFlank, 'wide ice-to-DK-ocean cliff at x=13..30 on worldY 1859 -> 1860').toBeLessThanOrEqual(2);
    });

    it('keeps citadel_loop landmark diversity (>= 2 types), grounded outer spires, and zero ungrounded pier overhangs (N01-3)', () => {
      const citChunk = coreMap.chunks.citadel_loop!;
      const citLms = citChunk.landmarks;
      const distinctIds = new Set(citLms.map((l) => l.id));
      expect(distinctIds.size, `citadel_loop landmarks: ${citLms.map((l) => l.id).join(', ')}`).toBeGreaterThanOrEqual(2);

      const img = decodePng(read(`${lmDir}/${pack.image}`));
      const citH = citChunk.rows * 16;
      const citCells = new Uint16Array(b64(citChunk.cells).buffer);
      const citCodeAt = (x: number, wy: number): number => {
        const wyi = ((Math.floor(wy) % citH) + citH) % citH;
        const row = Math.floor(wyi / 16);
        const col = Math.max(0, Math.min(16, Math.floor((Math.floor(x) + 1) / 16)));
        const lx = Math.max(0, Math.min(15, Math.floor(x) + 1 - col * 16));
        const ly = Math.max(0, Math.min(15, 15 - (wyi - row * 16)));
        return tiles[citCells[row * 17 + col]! * 256 + ly * 16 + lx]!;
      };
      // Palette order: black(1), sea(2..13), ice(14..28), DK0..DK4(29..33), BN0..BN5(34..39), AM0..AM3(40..43)
      const isDkOrWater = (c: number): boolean => (c >= 29 && c <= 33) || (c >= W0 && c <= W1) || c >= SPECIAL_BASE;
      const isIceFloe = (c: number): boolean => c >= 14 && c <= 28;
      const isPierSteel = (c: number): boolean => c === 1 || (c >= 34 && c <= 43);

      let pierStructCount = 0;
      let spireCount = 0;
      for (const l of citLms) {
        const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, prefix))!;
        const isSpire = l.id.includes('iceberg_spire');
        if (isSpire) spireCount++;
        else pierStructCount++;

        for (let y = 0; y < sp.h; y++) {
          for (let x = 0; x < sp.w; x++) {
            const alpha = img.data[((sp.y + y) * img.width + sp.x + x) * 4 + 3]!;
            if (alpha < 255) continue;
            const wx = l.x + x;
            const wy = l.y - y;
            const c = citCodeAt(wx, wy);
            if (isDkOrWater(c)) expect.fail(`${l.id} opaque px (${wx},${wy}) overhangs dark sea/water code ${c}`);
            if (isSpire) {
              if (wx >= 30 && wx <= 240) expect.fail(`${l.id} opaque px (${wx},${wy}) enters pier span [30..240]`);
              if (!isIceFloe(c)) expect.fail(`${l.id} opaque px (${wx},${wy}) not on pack-ice floe (code ${c})`);
            } else {
              if (!isPierSteel(c)) expect.fail(`${l.id} opaque px (${wx},${wy}) overhangs off armored pier steel (code ${c})`);
            }
          }
        }
      }
      expect(pierStructCount).toBeGreaterThanOrEqual(1);
      expect(spireCount).toBeGreaterThanOrEqual(1);
    });
  }
});

it('P0 regression: S8 places every seg0 coastal defense on solid deck in BOTH standalone (scroll=0) and continuous campaign S7->S8 (scroll=54,895)', async () => {
  const data = (await loadStageTiles('sec_8_tempest_trench'))!;
  const seg0 = CONTENT_REGISTRY.sectors.sec_8_tempest_trench.segments[0]!;
  expect(seg0.kind).toBe('fixed_set_piece');
  if (seg0.kind !== 'fixed_set_piece') return;

  const scrollPerTick = seg0.scrollSpeedFx / FX_SCALE;
  const coastalEvents = seg0.events.filter((ev) => {
    const def = CONTENT_REGISTRY.enemies[ev.enemyId];
    return def.layer === 'ground' && ev.path === 'scroll_ground';
  });
  expect(coastalEvents.length).toBeGreaterThanOrEqual(4);

  for (const scenario of [
    { label: 'standalone scroll=0', origin: 0, explicitOrigin: false },
    { label: 'campaign S7->S8 scroll=54895 (auto)', origin: 54_895, explicitOrigin: false },
    { label: 'campaign S7->S8 scroll=54895.75 (setScrollOriginPx)', origin: 54_895.75, explicitOrigin: true },
  ]) {
    const raw = new Sector8TempestField('sec_8_tempest_trench');
    const field = new CoreStageTileField(raw, data);
    if (scenario.explicitOrigin) {
      raw.setScrollOriginPx(scenario.origin);
      expect(raw.getScrollOriginPx()).toBe(scenario.origin);
    }
    field.observeTimeline('sec_8_tempest_trench', 0, scenario.origin);

    for (const ev of coastalEvents) {
      for (let i = 0; i < ev.count; i++) {
        const tick = ev.atTick + i * ev.spacingTicks;
        const scrollAtSpawn = scenario.origin + tick * scrollPerTick;
        field.observeTimeline('sec_8_tempest_trench', 0, scrollAtSpawn);
        const sx = ((ev.xFracBps + i * ev.xStepBps) * PLAYFIELD_W) / 10_000;
        // Check across the unit's full on-screen descent (sy = 0 top entry down to sy = 340 bottom)
        for (const sy of [0, 80, 180, 320]) {
          const scrollNow = scrollAtSpawn + sy;
          const surf = field.sampleSurface(sx, sy, scrollNow);
          const wy = screenYToWorldY(sy, scrollNow);
          expect(surf, `${scenario.label} ${ev.enemyId} t=${tick} sy=${sy} x=${sx.toFixed(1)} wy=${wy.toFixed(1)}`).toBe('deck');
          expect(field.isDrawnWaterAt(sx, wy), `${scenario.label} drawn solid ${ev.enemyId} t=${tick} sy=${sy}`).toBe(false);
        }
      }
    }
  }
});

describe('landmark visibility at stitched segment boundaries', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps both halves of one world-anchored yard visible across the transit seam', async () => {
    const id = 'sec_3_foundry_rail';
    const field = new CoreStageTileField(new Sector3FoundryField(), (await loadStageTiles(id))!);
    field.observeTimeline(id, 0, 0);
    const landmarks: StageLandmark[] = [];
    field.queryVisibleLandmarks(300, 740, landmarks);
    const before = landmarks.slice();
    expect(before.map(l => l.y)).toEqual([341, 498, 722]);
    field.observeTimeline(id, 1, 40); // split the 768 px loop at y=400
    field.queryVisibleLandmarks(300, 740, landmarks);
    expect(landmarks).toEqual(before);
    field.queryVisibleLandmarks(401, 740, landmarks);
    expect(landmarks).toEqual(before.slice(1));
  });

  it('shows the second-pass casting wheel after a continuous campaign entry', async () => {
    const id = 'sec_3_foundry_rail';
    const kit = (await loadStageTiles(id))!;
    const yard = (origin: number) => {
      const field = new CoreStageTileField(new Sector3FoundryField(), kit);
      field.observeTimeline(id, 0, origin);
      return field.rowCodesAt(origin + 768 + 384).slice(50, 220);
    };
    expect(yard(768 * 17)).toEqual(yard(0));
  });

  it('keeps the casting pit clear of yard buildings at a non-periodic S3 entry', async () => {
    const id = 'sec_3_foundry_rail';
    const kit = (await loadStageTiles(id))!;
    const field = new CoreStageTileField(new Sector3FoundryField(), kit);
    const reference = new CoreStageTileField(new Sector3FoundryField(), kit);
    field.observeTimeline(id, 0, 13_356); // phase 300, after variable S1 and S2 boss scroll
    reference.observeTimeline(id, 0, 0);
    const centre = 18 * 768 + 384;
    for (const dy of [-76, 0, 76]) {
      expect(field.rowCodesAt(centre + dy)).toEqual(reference.rowCodesAt(768 + 384 + dy));
    }
    const landmarks: StageLandmark[] = [];
    field.queryVisibleLandmarks(centre - 384, centre + 383, landmarks);
    // The overhead gantry spans the rim. Neither ground building may cover the pit.
    const buildings = landmarks.filter(l => l.id.endsWith('_ore_hopper') || l.id.endsWith('_control_cabin'));
    expect(buildings).toHaveLength(2);
    const dir = 'assets/sprites/core_s3-landmarks';
    const pack = json<PackFile>(dir + '/manifest.json');
    const sheet = decodePng(read(dir + '/' + pack.image));
    for (const building of buildings) {
      const sprite = pack.sprites.find(s => s.id === building.id.replace('v8_landmark_', 'v8p_lm_cs3_'))!;
      let overlap = 0;
      for (let y = 0; y < sprite.h; y++) {
        for (let x = 0; x < sprite.w; x++) {
          const alpha = sheet.data[((sprite.y + y) * sheet.width + sprite.x + x) * 4 + 3];
          if (alpha === 255 && Math.hypot(building.x + x - 135, building.y - y - centre) < 98) overlap++;
        }
      }
      expect(overlap, building.id).toBe(0);
    }
  });

  it('clips unbuilt S8 derricks to the surviving deck while retaining the visible roof at the seam', async () => {
    const id = 'sec_8_tempest_trench';
    const field = new CoreStageTileField(new Sector8TempestField(), (await loadStageTiles(id))!);
    field.observeTimeline(id, 0, 0);
    field.observeTimeline(id, 1, 220); // next span starts at 580, just above the lighthouse foot
    const landmarks: StageLandmark[] = [];
    field.queryVisibleLandmarks(560, 1200, landmarks);
    expect(landmarks.some(l => l.id === 'v8_landmark_storm_lighthouse')).toBe(true);
    for (const l of landmarks) {
      if (l.id.includes('sinking_hulk') || l.id.includes('buoy')) continue;
      expect(field.isDrawnWaterAt(l.x + (l.w >> 1), l.y - l.h)).toBe(false);
    }
    field.queryVisibleLandmarks(581, 720, landmarks);
    expect(landmarks.some(l => l.id === 'v8_landmark_storm_lighthouse')).toBe(true);
  });

  it('keeps zero visible row or landmark vanishing across S9 and S10 seams with real segment lengths and straddling landmarks', async () => {
    const buildRealScrollProfile = (sectorId: 'sec_9_iron_bastion' | 'sec_10_apex_overlord', elasticLen: number): number[] => {
      const segs = CONTENT_REGISTRY.sectors[sectorId].segments;
      const out = [0];
      let cur = 0;
      for (let i = 0; i < segs.length - 1; i++) {
        const s = segs[i]!;
        const len = s.kind === 'fixed_set_piece' ? s.durationTicks * (s.scrollSpeedFx / FX_SCALE) : elasticLen;
        cur += len;
        out.push(cur);
      }
      return out;
    };

    const cases = [
      {
        sectorId: 'sec_9_iron_bastion' as const,
        makeField: () => new Sector9BastionField('sec_9_iron_bastion'),
        profiles: [
          buildRealScrollProfile('sec_9_iron_bastion', 520),
          buildRealScrollProfile('sec_9_iron_bastion', 622),
          // Straddling seg 2->3 (`transformers` armored_casemate foot=567..top=610) & seg 4->5 (`armour`)
          [0, 520, 1_180, 1_802, 2_424, 3_046, 3_668, 4_290],
        ],
      },
      {
        sectorId: 'sec_10_apex_overlord' as const,
        makeField: () => new Sector10ApexField('sec_10_apex_overlord'),
        profiles: [
          buildRealScrollProfile('sec_10_apex_overlord', 520),
          buildRealScrollProfile('sec_10_apex_overlord', 594),
          // Straddling seg 2->3 (`flight_line` solar_vane foot=509..top=549) & seg 5->6 (`inner_reactor_trench`)
          [0, 520, 1_180, 1_774, 2_304, 2_924, 3_710, 4_300],
        ],
      },
    ];

    for (const c of cases) {
      const data = (await loadStageTiles(c.sectorId))!;
      const field = new CoreStageTileField(c.makeField(), data);
      const sawStraddling = checkSeams(field, c.sectorId, c.profiles);
      expect(sawStraddling, `${c.sectorId} tested at least one straddling landmark`).toBe(true);
    }
  });

  it('uses baseSpans[0] (not the boss/last span) when rowCodesAt queries below the lower bound', async () => {
    const id = 'sec_3_foundry_rail';
    const data = (await loadStageTiles(id))!;
    const field = new CoreStageTileField(new Sector3FoundryField(id), data);
    // Direct entry to seg 2 places baseSpans[0] (`seam_to_smelter`) starting at anchorWy = 1000 - 360 = 640
    field.observeTimeline(id, 2, 1_000);
    // Add boss segment later so baseSpans[last] is `boss_arena`
    field.observeTimeline(id, 7, 4_000);

    const anchorWy = 1_000 - PLAYFIELD_H;
    const belowRow = field.rowCodesAt(anchorWy - 8).slice();
    const firstSpanRow = field.rowCodesAt(anchorWy).slice();
    expect(belowRow).toEqual(firstSpanRow);
  });

  it('clears underlying Core S2 ocean_loop solid piers/caissons/atolls inside island overlay spans', async () => {
    const id = 'sec_2_azure_armada';
    const data = (await loadStageTiles(id))!;
    const field = new CoreStageTileField(new Sector2OceanField(id), data);
    field.observeTimeline(id, 0, 0);
    // Transition to seg 3 (`seg3_drydock`) so the overlay covers [786, 1074), overlapping:
    //  - slot 1 bridge pier/caisson at worldY = 810 (caisson x in [187..195], pier x in [221..268])
    //  - slot 2 west atoll at worldY = 1020 (x in [6..52]) and east jetty (x in [224..266])
    field.observeTimeline(id, 3, 420); // trWy = 780 -> overlay [786, 1074)
    // Open water gaps beside the drydock where `ocean_loop` had a caisson (190, 810), pier (266, 810), and jetty (266, 1020)
    expect(field.isDrawnWaterAt(190, 810)).toBe(true);
    expect(field.isDrawnWaterAt(266, 810)).toBe(true);
    expect(field.isDrawnWaterAt(266, 1020)).toBe(true);
    // Drydock island deck itself remains solid at (x=44, wy=860) and (x=226, wy=860)
    expect(field.isDrawnWaterAt(44, 860)).toBe(false);
    expect(field.isDrawnWaterAt(226, 860)).toBe(false);
  });

  it('StageTileOverlay.invalidate() forces sea repaint and TerrainRibbon.invalidate() forwards to it', async () => {
    const id = 'sec_3_foundry_rail';
    const data = (await loadStageTiles(id))!;
    const field = new CoreStageTileField(new Sector3FoundryField(id), data);
    field.observeTimeline(id, 0, 0);
    const parent = new Container({ label: 'L0_test_invalidate' });
    const ribbon = new TerrainRibbon(parent, field, biomeForSector(id));
    try {
      ribbon.update({ scrollPx: 0, animTick: 0 });
      const overlay = (ribbon as unknown as { pilotOverlay: StageTileOverlay }).pilotOverlay;
      const seaSource = overlay.getGpuSources()[0]!;
      const updateSpy = vi.spyOn(seaSource, 'update');

      // Same scroll/tick/ledgerRev is a no-op before invalidate()
      ribbon.update({ scrollPx: 0, animTick: 0 });
      expect(updateSpy).not.toHaveBeenCalled();

      // invalidate() forces a full sea repaint on the very next update()
      ribbon.invalidate();
      ribbon.update({ scrollPx: 0, animTick: 0 });
      expect(updateSpy).toHaveBeenCalledTimes(1);
    } finally {
      ribbon.destroy();
    }
  });

  it('StageTileOverlay retries fallback pack after failure/timeout and destroys seaSprite.texture & packSource on destroy()', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const id = 'sec_2_azure_armada';
    const data = (await loadStageTiles(id))!;
    const field = new CoreStageTileField(new Sector2OceanField(id), data);
    field.observeTimeline(id, 0, 0);

    const fetchMock = vi
      .fn()
      // Attempt 1: stall until timeout
      .mockImplementationOnce((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}))
      // Attempt 2: succeed with a minimal blob
      .mockResolvedValueOnce({ ok: true, blob: async () => new Blob([new Uint8Array(4)], { type: 'image/png' }) });
    vi.stubGlobal('fetch', fetchMock);
    const closeSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 2, height: 2, close: closeSpy })));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        width: number;
        height: number;
        constructor(w: number, h: number) {
          this.width = w;
          this.height = h;
        }
        getContext() {
          return {
            drawImage: () => {},
            getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4).fill(255) }),
          };
        }
      },
    );

    const overlay = new StageTileOverlay(field);
    const priv = overlay as unknown as {
      seaSprite: { texture: { destroyed: boolean } };
      packLoading: boolean;
      packTextures: Map<string, { destroyed: boolean }> | null;
      packSource: { destroyed: boolean } | null;
    };
    const seaTexture = priv.seaSprite.texture;
    try {
      // Trigger fallback load (atlas = null) -> attempt 1 stalls and times out
      overlay.update(0, 0, null);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(priv.packLoading).toBe(true);

      await vi.advanceTimersByTimeAsync(6_000);
      await Promise.resolve();
      await Promise.resolve();
      expect(priv.packLoading).toBe(false);
      expect(fetchMock.mock.calls[0]![1].signal.aborted).toBe(true);

      // Subsequent update retries cleanly and succeeds
      vi.useRealTimers();
      overlay.update(0, 0, null);
      await vi.waitFor(() => {
        expect(priv.packSource).not.toBeNull();
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(priv.packTextures?.size).toBeGreaterThan(0);

      const packSource = priv.packSource!;
      const firstFrame = [...priv.packTextures!.values()][0]!;
      const seaSource = overlay.getGpuSources()[0]!;
      overlay.destroy();

      expect(seaTexture.destroyed).toBe(true);
      expect(seaSource.destroyed).toBe(true);
      expect(packSource.destroyed).toBe(true);
      expect(firstFrame.destroyed).toBe(true);
    } finally {
      overlay.destroy();
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('threads AbortSignal from loadStageTiles timeout into stageJsonLoader fetches', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const testId = 'test_abort_thread_kit';
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal);
        return new Promise<Response>(() => {});
      }),
    );
    setStageTileRetryDelayMsForTest(0);
    registerStageTileKit({
      sectorId: testId,
      load: stageJsonLoader('https://example.test/tileset.json', 'https://example.test/map.json'),
    });
    try {
      const pending = loadStageTiles(testId);
      await vi.advanceTimersByTimeAsync(18_500);
      await expect(pending).resolves.toBeNull();
      // 3 attempts × 2 JSON files = 6 fetches, every single one genuinely aborted on timeout
      expect(signals).toHaveLength(6);
      expect(signals.every((s) => s.aborted)).toBe(true);
    } finally {
      unregisterStageTileKit(testId);
      setStageTileRetryDelayMsForTest(null);
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Phase 5 StageTileOverlay: skips glint repaints when !glints, restamps glint-only pixels identically, uploads partial scroll rows, and pools Core landmarks on reuse=true', async () => {
    // 1. Glint-only restamp & partial toroidal scroll upload match fresh full paint byte-for-byte on sec_2_azure_armada
    const s2Data = (await loadStageTiles('sec_2_azure_armada'))!;
    const s2Field = new CoreStageTileField(new Sector2OceanField('sec_2_azure_armada'), s2Data);
    s2Field.observeTimeline('sec_2_azure_armada', 0, 0);
    const overlay = new StageTileOverlay(s2Field);
    try {
      const seaSource = overlay.getGpuSources()[0]!;
      const pixels = seaSource.resource as Uint8Array;
      const updateSpy = vi.spyOn(seaSource, 'update');

      // Initial full paint at top=100, tick=0 (frame=0, glint=0)
      overlay.update(100, 0, null);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      updateSpy.mockClear();

      // Scroll by 2 rows (same frame=0, glint=0) -> partial texel range upload (strictly < full buffer)
      overlay.update(102, 0, null);
      expect(updateSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
      for (const call of updateSpy.mock.calls) {
        const [start, end] = call as [number?, number?];
        expect(start).toBeDefined();
        expect(end).toBeDefined();
        expect((end ?? 0) - (start ?? 0)).toBeLessThanOrEqual(2 * 272);
      }
      updateSpy.mockClear();

      // Advance to a glint-only step (same waveFrame=0: tick=40 -> frame 0, glint=2 vs tick=0 -> frame 0, glint=0)
      // At tick=40, frame = Math.floor(40/10) & 3 = 0, glint = Math.floor(40/14) = 2!
      const paintBaseSpy = vi.spyOn(overlay as unknown as { paintBaseWorldRows(): void }, 'paintBaseWorldRows');
      overlay.update(102, 40, null);
      expect(paintBaseSpy).not.toHaveBeenCalled(); // zero base sea rows repainted on glint-only step!
      const glintStepped = Buffer.from(pixels);

      // Compare byte-for-byte against a fresh full repaint at (102, 40)
      overlay.invalidate();
      overlay.update(102, 40, null);
      expect(Buffer.from(pixels).equals(glintStepped)).toBe(true);
    } finally {
      overlay.destroy();
    }

    // 2. When !glints (classic_s4), glint-step ticks do NOT trigger sea repaint or GPU upload
    const s4Data = (await loadStageTiles('classic_s4'))!;
    const s4Field = new StageTileField('classic_s4', CLASSIC_TILEMAPS.classic_s4, s4Data);
    const s4Overlay = new StageTileOverlay(s4Field);
    try {
      const seaSource = s4Overlay.getGpuSources()[0]!;
      const updateSpy = vi.spyOn(seaSource, 'update');
      s4Overlay.update(200, 0, null); // frame=0 (seaTicksPerFrame=12)
      updateSpy.mockClear();
      // tick=48 -> frame = (48/12)&3 = 0, glint step would have changed (48/14=3 vs 0), must be a complete no-op!
      s4Overlay.update(200, 48, null);
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      s4Overlay.destroy();
    }

    // 3. CoreStageTileField.queryVisibleLandmarks reuses pooled entries when reuse=true and preserves snapshots when reuse=false
    const s3Data = (await loadStageTiles('sec_3_foundry_rail'))!;
    const s3Field = new CoreStageTileField(new Sector3FoundryField(), s3Data);
    s3Field.observeTimeline('sec_3_foundry_rail', 0, 0);
    const pooled: StageLandmark[] = [];
    s3Field.queryVisibleLandmarks(300, 740, pooled, true);
    expect(pooled.length).toBeGreaterThan(0);
    const firstPooledObj = pooled[0];
    s3Field.queryVisibleLandmarks(300, 740, pooled, true);
    expect(pooled[0]).toBe(firstPooledObj);
  });
});

it.each([
  ['sec_2_azure_armada', new Sector2OceanField(), 'water'],
  ['sec_3_foundry_rail', new Sector3FoundryField(), 'slag'],
  ['sec_5_frostbound_perimeter', new Sector5ArcticField(), 'water'],
] as const)('suppresses bridge geometry and surface consistently in %s', async (id, inner, surface) => {
  const field = new CoreStageTileField(inner, (await loadStageTiles(id))!);
  field.observeTimeline(id, 7, 0);
  const anchors: TerrainBridgeAnchor[] = [];
  expect(inner.queryBridgesInWorldYRange(200, 5000, anchors)).toBeGreaterThan(0);
  const { centerX, worldY } = anchors[0]!;
  const scroll = worldY - 180;
  expect(inner.findBridgeNear(centerX, 180, scroll)).not.toBeNull();
  // S2's analytic surface already knows about the ocean, but still returns a causeway anchor.
  expect(inner.sampleSurface(centerX, 180, scroll)).toBe(id === 'sec_2_azure_armada' ? 'water' : 'bridge');
  expect(field.sampleSurface(centerX, 180, scroll)).toBe(surface);
  expect(field.findBridgeNear(centerX, 180, scroll)).toBeNull();
  expect(field.queryBridgesInWorldYRange(200, 5000, anchors)).toBe(0);
  if (id === 'sec_5_frostbound_perimeter') expect(field.supportedBridgeKinds).toEqual([]);
});

it('clips skipped S2 atoll overlays at the boss sea without inverted spans', async () => {
  const id = 'sec_2_azure_armada';
  const data = (await loadStageTiles(id))!;
  const field = new CoreStageTileField(new Sector2OceanField(), data);
  field.observeTimeline(id, 0, 0);
  field.observeTimeline(id, 7, 0);
  const spans = [...field['baseSpans'], ...field['overlaySpans']];
  expect(spans.every(span => span.startWy < span.endWy)).toBe(true);
  const boss = spans.find(span => span.chunk.id === 'boss_sea')!;
  expect(field['overlaySpans'].every(span => span.endWy <= boss.startWy)).toBe(true);
  const landmarks: StageLandmark[] = [];
  field.queryVisibleLandmarks(boss.startWy + 1, boss.startWy + 360, landmarks);
  expect(landmarks).toEqual([]);
  const src = await data.kit.def.load();
  if (src.map.mode !== 'core') throw new Error('expected Core map');
  expect(() => decodeStageTiles(data.kit, {
    tileset: src.tileset, map: { ...src.map, segments: [{ filler: 'missing' }] } as CoreStageMapJson,
  })).toThrow(/chunk/);
});

it('keeps static sky tile codes without an animated sea texture', async () => {
  const data = (await loadStageTiles('sec_6_sky_citadel'))!;
  const overlay = new StageTileOverlay(new CoreStageTileField(new Sector6SkyField(), data));
  try {
    expect(overlay['seaSource']).toBeNull();
    expect(overlay.getGpuSources()).toEqual([]);
    expect(data.sea.patterns.length).toBeGreaterThan(0);
  } finally {
    overlay.destroy();
  }
});

it('culls Core landmarks by their real foot row, y - h + 1', async () => {
  const id = 'sec_1_emerald_foothills';
  const field = new CoreStageTileField(getTerrainFieldForSector(id), (await loadStageTiles(id))!);
  const query = (min: number, max: number): StageLandmark[] => {
    const out: StageLandmark[] = [];
    field.queryVisibleLandmarks(min, max, out);
    return out.map((l) => ({ ...l }));
  };
  const all = query(0, 2000);
  expect(all.length).toBeGreaterThan(0);
  for (const l of all) {
    const foot = l.y - l.h + 1;
    const has = (min: number, max: number) => query(min, max).some((o) => o.id === l.id && o.x === l.x && o.y === l.y);
    expect([has(foot - 9, foot - 1), has(foot - 9, foot), has(l.y, l.y + 9), has(l.y + 1, l.y + 9)]).toEqual([false, true, true, false]);
  }
});
