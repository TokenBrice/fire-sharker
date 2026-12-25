// v0.8 Core sector stage tile kits (plan §5.3, report G P1-3, task b1):
// Verifies the committed Core Sector 2 ("Azure Armada") tileset, chunk map, landmark pack, runtime chunk stitcher
// (`CoreStageTileField`), BiomeTerrainField query parity, legacy prop suppression, elastic-seam continuity, and
// 100% drawn water/solid agreement with `sampleSurface` across live stepped runs (multiple seeds & play styles)
// plus arbitrary segment-length combinations.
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
import { getTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
// t1 (append): Core Sector 1 analytic field import
import { Sector1TerrainField } from '@render/terrain/sectorTerrainField';
// end t1
import { Sector2OceanField } from '@render/terrain/sector2Ocean';
// t3: Core Sector 3 analytic field import
import { Sector3FoundryField } from '@render/terrain/sector3Foundry';
// end t3
// t4 (append)
import { S4_OASIS_MAX_X, S4_OASIS_MIN_X, Sector4DuneField } from '@render/terrain/sector4Dune';
// end t4
// t5 (append)
import { Sector5ArcticField } from '@render/terrain/sector5Arctic';
// end t5
import { Sector6SkyField } from '@render/terrain/sector6Sky'; // g6
import { Sector7VolcanoField } from '@render/terrain/sector7Volcano';
import { Sector8TempestField } from '@render/terrain/sector8Tempest';
import { Sector9BastionField } from '@render/terrain/sector9Bastion';
import { Sector10ApexField } from '@render/terrain/sector10Apex';
import { isNonSolidSurface, screenYToWorldY, type TerrainBridgeAnchor, type TerrainStamp } from '@render/terrain/types';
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
  readonly sprites: readonly { id: string; x: number; y: number; w: number; h: number; pixelScale: number; silhouette: boolean }[];
}

const SECTOR_ID = 'sec_2_azure_armada' as const;
const STAGE = 'core_s2';
const LM_DIR = 'assets/sprites/core_s2-landmarks';
const PREFIX = 'v8p_lm_cs2_';

// p4: re-pinned Core S2 hashes after adding PixelLab open-ocean naval set-pieces & bright cobalt sea polish
const PINNED_HASHES = { // pixellab-w1c
  tilesetPng: '9fd8dbab254ac46ded091f7a273deb57d82b63d8c07e8470efddc91af7297c96',
  tilesetJson: '904833a1ca15aa993d8fdaf93ea10d5e1c7ea737922e114c50e5b413148b2702',
  mapJson: 'd9e0470c70ed6e00c89a316b1183618607a26198b80377d76ac4fb9bd2aca505',
  lmPng: '9baf0aa0db8ce86b86cfd6845e9a8dc124cf3117b93916bb8590d79082bbf7c8',
  lmManifest: '753a57b07a385abff1c286d6e6082886dbd124047f9a5ce3239e4c7c341511bb',
};
// end p4

describe('Core Sector 2 ("Azure Armada") stage tile kit (b1)', () => {
  const tileset = json<TilesetFile>(`assets/tiles/${STAGE}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${STAGE}.json`);
  const palette = json<{ shared: { black: string }; sea: string[]; atoll: string[]; fort: string[] }>(`assets/palettes/${STAGE}.json`);
  const pack = json<PackFile>(`${LM_DIR}/manifest.json`);
  const tiles = b64(tileset.tiles);
  const [W0, W1] = tileset.waterCodes;

  afterEach(() => vi.unstubAllGlobals());

  it('registers sec_2_azure_armada as a Core stage tile kit without disturbing Classic registry list', () => {
    expect(registeredCoreStageTileKits()).toContain(SECTOR_ID);
    const kit = stageTileKit(SECTOR_ID);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(PREFIX);
  });

  describe('committed assets & palette law', () => {
    it('committed assets match pinned sha256 hashes', () => {
      expect(sha(`assets/tiles/${STAGE}/tileset.png`)).toBe(PINNED_HASHES.tilesetPng);
      expect(sha(`assets/tiles/${STAGE}/tileset.json`)).toBe(PINNED_HASHES.tilesetJson);
      expect(sha(`assets/maps/${STAGE}.json`)).toBe(PINNED_HASHES.mapJson);
      expect(sha(`${LM_DIR}/${pack.image}`)).toBe(PINNED_HASHES.lmPng);
      expect(sha(`${LM_DIR}/manifest.json`)).toBe(PINNED_HASHES.lmManifest);
    });

    it('uses <= 48 authored stage colours, stays out of enemy-bullet band, and matches PNG sheet byte-for-byte', () => {
      const allowed = [palette.shared.black, ...palette.sea, ...palette.atoll, ...palette.fort].map((c) => c.toLowerCase());
      expect(allowed.length).toBeLessThanOrEqual(48);
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);

      const img = decodePng(read(`assets/tiles/${STAGE}/tileset.png`));
      const kit = stageTileKit(SECTOR_ID)!;
      const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    it('no tile exceeds 10% checkerboard dither and decoded stage fits 2 MB RAM cap', async () => {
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

      const data = await loadStageTiles(SECTOR_ID);
      expect(data).not.toBeNull();
      expect(data!.core).toBeDefined();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('sea codes resolve to sea palette colours across all 4 frames', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);
      expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
      for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
    });

    it('landmark pack is listed in packs.json, follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
      const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
      expect(packs.packs).toContain('core_s2-landmarks');
      expect(pack.version).toBe(1);
      expect(pack.sprites.length).toBeGreaterThanOrEqual(4);
      const img = decodePng(read(`${LM_DIR}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(PREFIX)).toBe(true);
        expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
        expect(s.pixelScale).toBe(1);
        expect(s.silhouette).toBe(false);
        const colours = new Set<number>();
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const o = ((s.y + y) * img.width + s.x + x) * 4;
            if (img.data[o + 3]! < 255) continue;
            const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
            colours.add((r << 16) | (g << 8) | b);
            expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
            const [h, sat, v] = hsv(r, g, b);
            expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(16);
      }
      // Every chunk landmark id resolves to a pack sprite and sits on whole logical pixels
      for (const ch of Object.values(coreMap.chunks)) {
        for (const l of ch.landmarks) {
          const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, PREFIX));
          expect(sp, l.id).toBeDefined();
          expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
          expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        }
      }
    });
  });

  describe('runtime CoreStageTileField, query parity & legacy prop suppression', () => {
    it('activates CoreStageTileField once decoded', async () => {
      await stageTileKitPending(SECTOR_ID);
      expect(getTerrainFieldForSector(SECTOR_ID)).toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector2OceanField while suppressing legacy baked props', async () => {
      const data = (await loadStageTiles(SECTOR_ID))!;
      const raw = new Sector2OceanField(SECTOR_ID);
      const wrapped = new CoreStageTileField(new Sector2OceanField(SECTOR_ID), data);

      const timeline: readonly (readonly [number, number])[] = [
        [0, 0], [1, 610], [2, 1260], [3, 1845.5], [4, 2410], [5, 3120.25], [6, 3790], [7, 4520],
      ];
      for (const [seg, scrollPx] of timeline) {
        raw.observeTimeline(SECTOR_ID, seg, scrollPx);
        wrapped.observeTimeline(SECTOR_ID, seg, scrollPx);
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
          for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
            expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(raw.sampleSurface(sx, sy, scrollPx));
            expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(raw.findBridgeNear(sx, sy, scrollPx, 4));
            const a: TerrainStamp[] = [];
            const b: TerrainStamp[] = [];
            expect(wrapped.queryCanopiesNear(sx, sy, scrollPx, 24, a)).toBe(raw.queryCanopiesNear(sx, sy, scrollPx, 24, b));
            expect(a).toEqual(b);
          }
        }
        const ba: TerrainBridgeAnchor[] = [];
        const bb: TerrainBridgeAnchor[] = [];
        if (seg < 7) {
          expect(wrapped.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, ba)).toBe(
            raw.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, bb),
          );
          expect(ba).toEqual(bb);
        } else {
          // Seg 7 (boss_sea) suppresses floating bridge sprites over open boss ocean while findBridgeNear keeps parity
          expect(wrapped.queryBridgesInWorldYRange(scrollPx + PLAYFIELD_H, scrollPx + PLAYFIELD_H * 2, ba)).toBe(0);
        }

        // Legacy procedural terrain props (island_palm, prop_rock_0/1) must NOT draw on top of the new tiles/landmarks!
        const legacyDrawProps: TerrainStamp[] = [];
        expect(wrapped.queryCanopiesInWorldYRange(scrollPx - 36, scrollPx + PLAYFIELD_H + 36, legacyDrawProps)).toBe(0);
        expect(legacyDrawProps).toEqual([]);
      }
    });

    it('blits 2x2 palette blocks on whole logical px and has zero visible popping across segment seams', async () => {
      const data = (await loadStageTiles(SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector2OceanField(SECTOR_ID), data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const theme = biomeForSector(SECTOR_ID);

      // Step through several arbitrary elastic segment-length profiles and assert ZERO visible row changes on seam crossing
      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250],
      ];
      for (const scrolls of profiles) {
        field.reset(SECTOR_ID);
        field.observeTimeline(SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          const minWy = Math.floor(scrollPx);
          const maxWy = minWy + PLAYFIELD_H - 1;
          const before: Uint8Array[] = [];
          for (let wy = minWy; wy <= maxWy; wy++) before.push(field.rowCodesAt(wy).slice());
          const lmsBefore: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsBefore);

          field.observeTimeline(SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
          const lmsAfter: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
          expect(lmsAfter, `visible landmarks popped on S2 seg ${seg} seam`).toEqual(lmsBefore);
        }
      }

      // 2x2 whole-logical-px blit check crossing Seg 1 island + open sea (direct entry seeds island at +360)
      field.reset(SECTOR_ID);
      field.observeTimeline(SECTOR_ID, 1, 0);
      const h = 160;
      const out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 800, maxWorldRow2x: 800 + h - 1, theme });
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

  describe('100% drawn water/solid agreement with sampleSurface across seeds & segment lengths', () => {
    it('agrees 100% at every live ground/sea enemy spawn & path point across multiple seeds and play styles', async () => {
      const data = (await loadStageTiles(SECTOR_ID))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(SECTOR_ID);

      const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
        { seed: 7, style: 'baseline' },
        { seed: 20260301, style: 'baseline' },
        { seed: 9091, style: 'mastered' },
        { seed: 4242, style: 'mastered' },
      ];

      let totalChecked = 0;
      for (const run of runs) {
        const world = createCampaignWorld({
          style: run.style,
          seed: run.seed,
          startSectorId: SECTOR_ID,
          maxSectorIndex: startSectorIndex,
          p1WeaponId: 'wpn_spread',
        });
        const field = new CoreStageTileField(new Sector2OceanField(SECTOR_ID), data);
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
        }
        expect(mismatches, `seed=${run.seed} style=${run.style}`).toEqual([]);
      }
      expect(totalChecked).toBeGreaterThan(2_000);
    });

    it('agrees 100% across synthetic segment-length combinations on shipping lane & island spawn corridors', async () => {
      const data = (await loadStageTiles(SECTOR_ID))!;
      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 1_260, 2_520, 3_330, 4_650, 5_490, 6_690, 7_800],
        [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250],
      ];
      for (const scrolls of profiles) {
        const field = new CoreStageTileField(new Sector2OceanField(SECTOR_ID), data);
        field.observeTimeline(SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          field.observeTimeline(SECTOR_ID, seg, scrollPx);
          const transitionWy = scrollPx + PLAYFIELD_H;

          // Open shipping lane [88..182]: 100% drawn water matching sampleSurface
          for (let wyOff = 0; wyOff <= 320; wyOff += 16) {
            const wy = transitionWy + wyOff;
            for (let x = 88; x <= 182; x += 6) {
              expect(field.isDrawnWaterAt(x, wy), `lane seg=${seg} x=${x} wy=${wy}`).toBe(true);
            }
          }

          // Island spawn corridors [30..58] & [212..240] on segments 1, 3, 5: 100% drawn solid matching sampleSurface
          if (seg === 1 || seg === 3 || seg === 5) {
            for (let wyOff = 34; wyOff <= 230; wyOff += 12) {
              const wy = transitionWy + wyOff;
              for (const x of [30, 38, 44, 52, 58, 212, 220, 226, 234, 240]) {
                const surf = field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
                expect(field.isDrawnWaterAt(x, wy), `island seg=${seg} x=${x} wy=${wy}`).toBe(isNonSolidSurface(surf));
              }
            }
          }
        }
      }
    });
  });
});

// t1 (append): Core Sector 1 ("Emerald Foothills") stage tile kit verification
const S1_SECTOR_ID = 'sec_1_emerald_foothills' as const;
const S1_STAGE = 'core_s1';
const S1_LM_DIR = 'assets/sprites/core_s1-landmarks';
const S1_PREFIX = 'v8p_lm_cs1_';

// Core 10-sector quality overhaul: re-pinned Core S1 after runway hash fix, touchdown streaks, stone-wall/outcrop gate & Quonset bay
const S1_PINNED_HASHES = { // v0.9.0 Phase 2 (N01-6 boss_deck 1-px slit fix)
  tilesetPng: 'a4ad75db326a38243980c589c07320868ea897b36191ccb17fc96819528efe28',
  tilesetJson: '3fa74679fa21dd0b2618559700126ebb954f9a956f1ec5933653d4acd9e72417',
  mapJson: 'abc577d9102b59444e31f19ea8d44263afa30714154c3fb06d8a400414da4512',
  lmPng: '3329b0ac6675fec01ef30cfe145a9b98feac1933c1b47911c9da2c9060e55a33',
  lmManifest: '25fc78dee267048bd1b27d529e866f204d7af4aad421350c4fc8d799fc9cfde1',
};
// end q3

describe('Core Sector 1 ("Emerald Foothills") stage tile kit (t1)', () => {
  const tileset = json<TilesetFile>(`assets/tiles/${S1_STAGE}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${S1_STAGE}.json`);
  const palette = json<{ shared: { black: string }; sea: string[]; foliage: string[]; earth: string[] }>(`assets/palettes/${S1_STAGE}.json`);
  const pack = json<PackFile>(`${S1_LM_DIR}/manifest.json`);
  const tiles = b64(tileset.tiles);
  const [W0, W1] = tileset.waterCodes;

  afterEach(() => vi.unstubAllGlobals());

  it('registers sec_1_emerald_foothills as a Core stage tile kit without disturbing Classic registry list', () => {
    expect(registeredCoreStageTileKits()).toContain(S1_SECTOR_ID);
    const kit = stageTileKit(S1_SECTOR_ID);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(S1_PREFIX);
  });

  describe('committed assets & palette law', () => {
    it('committed assets match pinned sha256 hashes', () => {
      expect(sha(`assets/tiles/${S1_STAGE}/tileset.png`)).toBe(S1_PINNED_HASHES.tilesetPng);
      expect(sha(`assets/tiles/${S1_STAGE}/tileset.json`)).toBe(S1_PINNED_HASHES.tilesetJson);
      expect(sha(`assets/maps/${S1_STAGE}.json`)).toBe(S1_PINNED_HASHES.mapJson);
      expect(sha(`${S1_LM_DIR}/${pack.image}`)).toBe(S1_PINNED_HASHES.lmPng);
      expect(sha(`${S1_LM_DIR}/manifest.json`)).toBe(S1_PINNED_HASHES.lmManifest);
    });

    it('uses <= 48 authored stage colours, stays out of enemy-bullet band, and matches PNG sheet byte-for-byte', () => {
      const allowed = [palette.shared.black, ...palette.sea, ...palette.foliage, ...palette.earth].map((c) => c.toLowerCase());
      expect(allowed.length).toBeLessThanOrEqual(48);
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);

      const img = decodePng(read(`assets/tiles/${S1_STAGE}/tileset.png`));
      const kit = stageTileKit(S1_SECTOR_ID)!;
      const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    it('no tile exceeds 10% checkerboard dither and decoded stage fits 2 MB RAM cap', async () => {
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

      const data = await loadStageTiles(S1_SECTOR_ID);
      expect(data).not.toBeNull();
      expect(data!.core).toBeDefined();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('river weave codes resolve to sea palette colours across all 4 frames', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);
      expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
      for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
    });

    it('landmark pack is listed in packs.json, follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
      const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
      expect(packs.packs).toContain('core_s1-landmarks');
      expect(pack.version).toBe(1);
      expect(pack.sprites.length).toBeGreaterThanOrEqual(7);
      const img = decodePng(read(`${S1_LM_DIR}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(S1_PREFIX)).toBe(true);
        expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
        expect(s.pixelScale).toBe(1);
        expect(s.silhouette).toBe(false);
        const colours = new Set<number>();
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const o = ((s.y + y) * img.width + s.x + x) * 4;
            if (img.data[o + 3]! < 255) continue;
            const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
            colours.add((r << 16) | (g << 8) | b);
            expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
            const [h, sat, v] = hsv(r, g, b);
            expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(16);
      }
      // Every chunk landmark id resolves to a pack sprite and sits on whole logical pixels (8-12+ valley placements)
      const valleyLms = coreMap.chunks.valley_loop!.landmarks;
      expect(valleyLms.length).toBeGreaterThanOrEqual(8);
      expect(valleyLms.length).toBeLessThanOrEqual(12);
      for (const ch of Object.values(coreMap.chunks)) {
        for (const l of ch.landmarks) {
          const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, S1_PREFIX));
          expect(sp, l.id).toBeDefined();
          expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
          expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        }
      }

      // Wave 12 (2026-12-09): no decorative landmark art box in valley_loop may overlap any
      // Sector 1 opening-segment (seg0) ground-unit spawn position or its on-screen horizontal path.
      const seg0 = CONTENT_REGISTRY.sectors[S1_SECTOR_ID].segments[0]!;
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
  });

  describe('runtime CoreStageTileField, query parity & legacy prop suppression', () => {
    it('activates CoreStageTileField once decoded', async () => {
      await stageTileKitPending(S1_SECTOR_ID);
      expect(getTerrainFieldForSector(S1_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector1TerrainField while suppressing legacy canopies', async () => {
      const data = (await loadStageTiles(S1_SECTOR_ID))!;
      const raw = new Sector1TerrainField(S1_SECTOR_ID);
      const wrapped = new CoreStageTileField(new Sector1TerrainField(S1_SECTOR_ID), data);

      const timeline: readonly (readonly [number, number])[] = [
        [0, 0], [1, 1_080], [2, 1_640], [3, 2_720], [4, 3_360.5], [5, 4_500], [6, 5_180], [7, 6_080],
      ];
      for (const [seg, scrollPx] of timeline) {
        raw.observeTimeline(S1_SECTOR_ID, seg, scrollPx);
        wrapped.observeTimeline(S1_SECTOR_ID, seg, scrollPx);
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
          for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
            expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(raw.sampleSurface(sx, sy, scrollPx));
            expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(raw.findBridgeNear(sx, sy, scrollPx, 4));
            const a: TerrainStamp[] = [];
            const b: TerrainStamp[] = [];
            expect(wrapped.queryCanopiesNear(sx, sy, scrollPx, 24, a)).toBe(raw.queryCanopiesNear(sx, sy, scrollPx, 24, b));
            expect(a).toEqual(b);
          }
        }
        const ba: TerrainBridgeAnchor[] = [];
        const bb: TerrainBridgeAnchor[] = [];
        if (seg < 7) {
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

    it('blits 2x2 palette blocks on whole logical px and has zero visible popping across segment seams', async () => {
      const data = (await loadStageTiles(S1_SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector1TerrainField(S1_SECTOR_ID), data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const theme = biomeForSector(S1_SECTOR_ID);

      const profiles: readonly (readonly number[])[] = [
        [0, 1_080, 1_540, 2_620, 3_190, 4_330, 4_910, 5_810],
        [0, 1_080, 1_895.5, 2_975.5, 3_710.25, 4_850.25, 5_640, 6_540],
        [0, 1_080, 1_360, 2_440, 2_880, 4_020, 4_480, 5_380],
      ];
      for (const scrolls of profiles) {
        field.reset(S1_SECTOR_ID);
        field.observeTimeline(S1_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          const minWy = Math.floor(scrollPx);
          const maxWy = minWy + PLAYFIELD_H - 1;
          const before: Uint8Array[] = [];
          for (let wy = minWy; wy <= maxWy; wy++) before.push(field.rowCodesAt(wy).slice());
          const lmsBefore: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsBefore);

          field.observeTimeline(S1_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
          const lmsAfter: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
          expect(lmsAfter, `visible landmarks popped on S1 seg ${seg} seam`).toEqual(lmsBefore);
        }
      }

      field.reset(S1_SECTOR_ID);
      field.observeTimeline(S1_SECTOR_ID, 0, 0);
      const h = 160;
      const out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 80, maxWorldRow2x: 80 + h - 1, theme });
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

  describe('100% drawn water/solid agreement with sampleSurface across seeds & segment lengths', () => {
    it('agrees 100% at every live ground enemy spawn & path point across multiple seeds and play styles', async () => {
      const data = (await loadStageTiles(S1_SECTOR_ID))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S1_SECTOR_ID);

      const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
        { seed: 7, style: 'baseline' },
        { seed: 20260301, style: 'baseline' },
        { seed: 9091, style: 'mastered' },
        { seed: 4242, style: 'mastered' },
      ];

      let totalChecked = 0;
      for (const run of runs) {
        const world = createCampaignWorld({
          style: run.style,
          seed: run.seed,
          startSectorId: S1_SECTOR_ID,
          maxSectorIndex: startSectorIndex,
          p1WeaponId: 'wpn_spread',
        });
        const field = new CoreStageTileField(new Sector1TerrainField(S1_SECTOR_ID), data);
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
        }
        expect(mismatches, `seed=${run.seed} style=${run.style}`).toEqual([]);
      }
      expect(totalChecked).toBeGreaterThan(2_000);
    });

    it('agrees 100% across synthetic segment-length combinations on river core, valley ground spawns & fortress deck', async () => {
      const data = (await loadStageTiles(S1_SECTOR_ID))!;
      const profiles: readonly (readonly number[])[] = [
        [0, 1_080, 1_540, 2_620, 3_190, 4_330, 4_910, 5_810],
        [0, 1_080, 1_895.5, 2_975.5, 3_710.25, 4_850.25, 5_640, 6_540],
        [0, 1_080, 1_360, 2_440, 2_880, 4_020, 4_480, 5_380],
        [0, 1_080, 2_120, 3_200, 4_140, 5_280, 6_120, 7_020],
      ];
      for (const scrolls of profiles) {
        const field = new CoreStageTileField(new Sector1TerrainField(S1_SECTOR_ID), data);
        field.observeTimeline(S1_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          field.observeTimeline(S1_SECTOR_ID, seg, scrollPx);
          const transitionWy = scrollPx + PLAYFIELD_H;

          for (let wyOff = 0; wyOff <= 320; wyOff += 16) {
            const wy = transitionWy + wyOff;
            // Pre-apron valley ground spawn corridor [40.5..240]: 100% solid matching sampleSurface
            for (const x of [40.5, 54, 65, 135, 189, 205, 229.5]) {
              const surf = field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
              expect(field.isDrawnWaterAt(x, wy), `land seg=${seg} x=${x} wy=${wy}`).toBe(isNonSolidSurface(surf));
            }
            // River core x = 20 on segs 1..5 (away from bridges): 100% water matching sampleSurface
            if (seg <= 5) {
              const surf = field.sampleSurface(20, PLAYFIELD_H - (wy - scrollPx), scrollPx);
              if (surf === 'water') {
                expect(field.isDrawnWaterAt(20, wy), `river seg=${seg} wy=${wy}`).toBe(true);
              }
            }
            // Seg 6 (past 50 px apron transition) & Seg 7 boss deck: 100% solid across full width including x = 27!
            if (seg === 7 || (seg === 6 && wyOff >= 50)) {
              for (const x of [12, 27, 40.5, 135, 229.5, 256]) {
                const surf = field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
                expect(field.isDrawnWaterAt(x, wy), `deck seg=${seg} x=${x} wy=${wy}`).toBe(isNonSolidSurface(surf));
                expect(field.isDrawnWaterAt(x, wy)).toBe(false);
              }
            }
          }
        }
      }
    });
  });
});
// end t1
// t3 (append): Core Sector 3 ("Foundry Rail Corridor") stage tile kit verification
describe('Core Sector 3 ("Foundry Rail Corridor") stage tile kit (t3)', () => {
  const S3_SECTOR_ID = 'sec_3_foundry_rail' as const;
  const S3_STAGE = 'core_s3';
  const S3_LM_DIR = 'assets/sprites/core_s3-landmarks';
  const S3_PREFIX = 'v8p_lm_cs3_';

  // q3: re-pinned Core S3 hashes after dark-iron grates, multi-variant PixelLab lava, E-W bridges & asymmetric foundry
  const S3_PINNED_HASHES = { // v0.9.0 Phase 2 (N01-1 hood bulkheads & N01-7 blast_furnace east rail clearance)
    tilesetPng: '5590a7b4802ad98bf9912fa77b6db8d970442058745d2d5833ecbcb23ed681e2',
    tilesetJson: 'b05764ce5217630e8fc66e2a38fb668b6f1fb4600c710d13326326e598cff61e',
    mapJson: '06082f7ca898169d6d9b61073ab36f2f9eb4d2112bbfac5d99c7fabdab26f5b1',
    lmPng: 'c736c6ca76cd881ec516f6636b376891be23653831e8776741c2c2f1f380a8a3',
    lmManifest: '6fc36ec8a2e1b061131285e20817fb16f12e48247bd1155f166f38427e7c1135',
  };
  // end q3

  const tileset = json<TilesetFile>(`assets/tiles/${S3_STAGE}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${S3_STAGE}.json`);
  const palette = json<{ shared: { black: string }; sea: string[]; metal: string[]; trim: string[] }>(`assets/palettes/${S3_STAGE}.json`);
  const pack = json<PackFile>(`${S3_LM_DIR}/manifest.json`);
  const tiles = b64(tileset.tiles);
  const [W0, W1] = tileset.waterCodes;

  afterEach(() => vi.unstubAllGlobals());

  it('registers sec_3_foundry_rail as a Core stage tile kit', () => {
    expect(registeredCoreStageTileKits()).toContain(S3_SECTOR_ID);
    const kit = stageTileKit(S3_SECTOR_ID);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(S3_PREFIX);
  });

  it('committed assets match pinned sha256 hashes and obey palette/dither/RAM laws', async () => {
    expect(sha(`assets/tiles/${S3_STAGE}/tileset.png`)).toBe(S3_PINNED_HASHES.tilesetPng);
    expect(sha(`assets/tiles/${S3_STAGE}/tileset.json`)).toBe(S3_PINNED_HASHES.tilesetJson);
    expect(sha(`assets/maps/${S3_STAGE}.json`)).toBe(S3_PINNED_HASHES.mapJson);
    expect(sha(`${S3_LM_DIR}/${pack.image}`)).toBe(S3_PINNED_HASHES.lmPng);
    expect(sha(`${S3_LM_DIR}/manifest.json`)).toBe(S3_PINNED_HASHES.lmManifest);

    const allowed = [palette.shared.black, ...palette.sea, ...palette.metal, ...palette.trim].map((c) => c.toLowerCase());
    expect(allowed.length).toBeLessThanOrEqual(48);
    expect(tileset.colors).toEqual(allowed);
    for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
    for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
    expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);

    const img = decodePng(read(`assets/tiles/${S3_STAGE}/tileset.png`));
    const kit = stageTileKit(S3_SECTOR_ID)!;
    const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    const pat = b64(tileset.sea.patterns);
    expect(pat.length).toBe(SEA_ZONES * tileset.sea.variants * SEA_FRAMES * tileset.sea.size * tileset.sea.size);
    for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);

    const data = await loadStageTiles(S3_SECTOR_ID);
    expect(data).not.toBeNull();
    expect(data!.core).toBeDefined();
    expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
  });

  it('landmark pack follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
    const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
    expect(packs.packs).toContain('core_s3-landmarks');
    expect(pack.version).toBe(1);
    expect(pack.sprites.length).toBeGreaterThanOrEqual(6);
    const img = decodePng(read(`${S3_LM_DIR}/${pack.image}`));
    for (const s of pack.sprites) {
      expect(s.id.startsWith(S3_PREFIX)).toBe(true);
      expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
      expect(s.pixelScale).toBe(1);
      expect(s.silhouette).toBe(false);
      const colours = new Set<number>();
      for (let y = 0; y < s.h; y++) {
        for (let x = 0; x < s.w; x++) {
          const o = ((s.y + y) * img.width + s.x + x) * 4;
          if (img.data[o + 3]! < 255) continue;
          const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
          colours.add((r << 16) | (g << 8) | b);
          expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
          const [h, sat, v] = hsv(r, g, b);
          expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
        }
      }
      expect(colours.size, s.id).toBeLessThanOrEqual(16);
    }
    for (const ch of Object.values(coreMap.chunks)) {
      for (const l of ch.landmarks) {
        const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, S3_PREFIX));
        expect(sp, l.id).toBeDefined();
        expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
        expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
      }
    }
  });

  it('activates CoreStageTileField, keeps BiomeTerrainField query parity, suppresses legacy props, and has zero seam popping', async () => {
    await stageTileKitPending(S3_SECTOR_ID);
    expect(getTerrainFieldForSector(S3_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

    const data = (await loadStageTiles(S3_SECTOR_ID))!;
    const raw = new Sector3FoundryField(S3_SECTOR_ID);
    const wrapped = new CoreStageTileField(new Sector3FoundryField(S3_SECTOR_ID), data);

    const timeline: readonly (readonly [number, number])[] = [
      [0, 0], [1, 610], [2, 1260], [3, 1845.5], [4, 2410], [5, 3120.25], [6, 3790], [7, 4520],
    ];
    for (const [seg, scrollPx] of timeline) {
      raw.observeTimeline(S3_SECTOR_ID, seg, scrollPx);
      wrapped.observeTimeline(S3_SECTOR_ID, seg, scrollPx);
      for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
        for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
          expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(raw.sampleSurface(sx, sy, scrollPx));
          expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(raw.findBridgeNear(sx, sy, scrollPx, 4));
          const a: TerrainStamp[] = [];
          const b: TerrainStamp[] = [];
          expect(wrapped.queryCanopiesNear(sx, sy, scrollPx, 24, a)).toBe(raw.queryCanopiesNear(sx, sy, scrollPx, 24, b));
          expect(a).toEqual(b);
        }
      }
      const ba: TerrainBridgeAnchor[] = [];
      const bb: TerrainBridgeAnchor[] = [];
      if (seg < 7) {
        expect(wrapped.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, ba)).toBe(
          raw.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, bb),
        );
        expect(ba).toEqual(bb);
      } else {
        expect(wrapped.queryBridgesInWorldYRange(scrollPx + PLAYFIELD_H, scrollPx + PLAYFIELD_H * 2, ba)).toBe(0);
      }
      const legacyDrawProps: TerrainStamp[] = [];
      expect(wrapped.queryCanopiesInWorldYRange(scrollPx - 36, scrollPx + PLAYFIELD_H + 36, legacyDrawProps)).toBe(0);
    }

    // Zero visible row & landmark popping across arbitrary + straddling elastic segment-length crossings + 2x2 blit check
    const profiles: readonly (readonly number[])[] = [
      [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
      [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
      // Straddling profile: seg 2->3 and seg 5->6 land mid-landmark in act2_smelter & act3_fortress
      [0, 520, 1_180, 1_744, 2_276, 3_080, 3_644, 4_420],
    ];
    let sawS3StraddlingLandmark = false;
    for (const scrolls of profiles) {
      wrapped.reset(S3_SECTOR_ID);
      wrapped.observeTimeline(S3_SECTOR_ID, 0, scrolls[0]!);
      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        const minWy = Math.floor(scrollPx);
        const maxWy = minWy + PLAYFIELD_H - 1;
        const trWy = Math.round(scrollPx + PLAYFIELD_H);
        const before: Uint8Array[] = [];
        for (let wy = minWy; wy <= maxWy; wy++) before.push(wrapped.rowCodesAt(wy).slice());
        const lmsBefore: StageLandmark[] = [];
        wrapped.queryVisibleLandmarks(minWy, maxWy, lmsBefore);
        if (lmsBefore.some((l) => l.y - l.h + 1 < trWy && l.y >= trWy)) sawS3StraddlingLandmark = true;
        wrapped.observeTimeline(S3_SECTOR_ID, seg, scrollPx);
        for (let wy = minWy; wy <= maxWy; wy++) {
          expect(wrapped.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
        }
        const lmsAfter: StageLandmark[] = [];
        wrapped.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
        expect(lmsAfter, `visible landmarks popped on S3 seg ${seg} seam`).toEqual(lmsBefore);
      }
    }
    expect(sawS3StraddlingLandmark).toBe(true);

    const allowed = new Set(Array.from(data.palette32.slice(1)));
    const theme = biomeForSector(S3_SECTOR_ID);
    const h = 160;
    const out = new Uint8ClampedArray(RENDER_W * h * 4);
    wrapped.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 80, maxWorldRow2x: 80 + h - 1, theme });
    const u32 = new Uint32Array(out.buffer);
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < RENDER_W; x += 2) {
        const c = u32[y * RENDER_W + x]!;
        expect(allowed.has(c)).toBe(true);
        expect(u32[y * RENDER_W + x + 1]).toBe(c);
        expect(u32[(y + 1) * RENDER_W + x]).toBe(c);
        expect(u32[(y + 1) * RENDER_W + x + 1]).toBe(c);
      }
    }
  });

  it('agrees 100% between drawn slag/solid and sampleSurface across live stepped runs & synthetic segments', async () => {
    const data = (await loadStageTiles(S3_SECTOR_ID))!;
    const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S3_SECTOR_ID);

    const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
      { seed: 7, style: 'baseline' },
      { seed: 9091, style: 'mastered' },
    ];
    let totalChecked = 0;
    for (const run of runs) {
      const world = createCampaignWorld({
        style: run.style,
        seed: run.seed,
        startSectorId: S3_SECTOR_ID,
        maxSectorIndex: startSectorIndex,
        p1WeaponId: 'wpn_spread',
      });
      const field = new CoreStageTileField(new Sector3FoundryField(S3_SECTOR_ID), data);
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
              `seed=${run.seed} tick=${world.tick} seg=${world.timeline.segmentIndex} ${e.enemyId} (${sx.toFixed(1)},${sy.toFixed(1)}) analytic=${surf} drawnWater=${drawnWater}`,
            );
          }
        }
      }
      expect(mismatches, `seed=${run.seed} style=${run.style}`).toEqual([]);
    }
    expect(totalChecked).toBeGreaterThan(1_000);

    // Exhaustive cross-section check on troughs [0..34] & [236..270] vs solid rail/deck [35..235] across all segments
    const field = new CoreStageTileField(new Sector3FoundryField(S3_SECTOR_ID), data);
    const scrolls = [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420];
    field.observeTimeline(S3_SECTOR_ID, 0, scrolls[0]!);
    for (let seg = 1; seg <= 7; seg++) {
      field.observeTimeline(S3_SECTOR_ID, seg, scrolls[seg]!);
      const baseWy = scrolls[seg]! + PLAYFIELD_H;
      for (let dy = 0; dy <= 240; dy += 16) {
        for (const x of [0, 12, 34, 236, 250, 269]) expect(field.isDrawnWaterAt(x, baseWy + dy)).toBe(true);
        for (const x of [35, 44, 68, 100, 135, 170, 202, 226, 235]) expect(field.isDrawnWaterAt(x, baseWy + dy)).toBe(false);
      }
    }
  });
});
// end t3
// t4 (append)
const S4_SECTOR_ID = 'sec_4_scorched_dune' as const;
const S4_STAGE = 'core_s4';
const S4_LM_DIR = 'assets/sprites/core_s4-landmarks';
const S4_PREFIX = 'v8p_lm_cs4_';

// Pinned Core Sector 4 asset hashes (re-pin after `node tools/tilegen/stage/build.mjs core_s4` or `core_s4_landmarks.mjs`)
// q2: re-pinned Core S4 hashes (dark green-teal oasis V<=0.40, warm ochre sand <=0.84, basalt/wadi, asymmetric red-rock cliffs)
const S4_PINNED_HASHES = { // v0.9.0 Phase 2 (N01-6 oasis canal abutments & weir)
  tilesetPng: '6329f7985f7d91dc93bb8781fd536aed190d31dd167c01c0f82f5139855aa8dc',
  tilesetJson: '62a168012614bb44db33798966a425e4098eb6d2e9f921a14b86e116571958d7',
  mapJson: '0c0214d4df0715d5f7002df81159a8ccf051b6ea72a5124621547053fb39126b',
  lmPng: '0b7b5d2637847088b220926e4b46ad5ee6f70778e4881c06ad06ad0ac05a768d',
  lmManifest: '0039598efb41ef553bbf20ea1b5288bfbac0900a24e9dff7e591a22b081318f8',
};
// end q2

describe('Core Sector 4 ("Scorched Dune Bastion") stage tile kit (t4)', () => {
  const tileset = json<TilesetFile>(`assets/tiles/${S4_STAGE}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${S4_STAGE}.json`);
  const palette = json<{ shared: { black: string }; sea: string[]; canyon: string[]; bastion: string[] }>(`assets/palettes/${S4_STAGE}.json`);
  const pack = json<PackFile>(`${S4_LM_DIR}/manifest.json`);
  const tiles = b64(tileset.tiles);
  const [W0, W1] = tileset.waterCodes;

  afterEach(() => vi.unstubAllGlobals());

  it('registers sec_4_scorched_dune as a Core stage tile kit', () => {
    expect(registeredCoreStageTileKits()).toContain(S4_SECTOR_ID);
    const kit = stageTileKit(S4_SECTOR_ID);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(S4_PREFIX);
  });

  describe('committed assets & palette law', () => {
    it('committed assets match pinned sha256 hashes', () => {
      expect(sha(`assets/tiles/${S4_STAGE}/tileset.png`)).toBe(S4_PINNED_HASHES.tilesetPng);
      expect(sha(`assets/tiles/${S4_STAGE}/tileset.json`)).toBe(S4_PINNED_HASHES.tilesetJson);
      expect(sha(`assets/maps/${S4_STAGE}.json`)).toBe(S4_PINNED_HASHES.mapJson);
      expect(sha(`${S4_LM_DIR}/${pack.image}`)).toBe(S4_PINNED_HASHES.lmPng);
      expect(sha(`${S4_LM_DIR}/manifest.json`)).toBe(S4_PINNED_HASHES.lmManifest);
    });

    it('uses <= 48 authored stage colours, stays out of enemy-bullet band, and matches PNG sheet byte-for-byte', () => {
      const allowed = [palette.shared.black, ...palette.sea, ...palette.canyon, ...palette.bastion].map((c) => c.toLowerCase());
      expect(allowed.length).toBeLessThanOrEqual(48);
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);

      const img = decodePng(read(`assets/tiles/${S4_STAGE}/tileset.png`));
      const kit = stageTileKit(S4_SECTOR_ID)!;
      const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    it('no tile exceeds 10% checkerboard dither and decoded stage fits 2 MB RAM cap', async () => {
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

      const data = await loadStageTiles(S4_SECTOR_ID);
      expect(data).not.toBeNull();
      expect(data!.core).toBeDefined();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('sea codes resolve to turquoise oasis palette colours across all 4 frames', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);
      expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
      for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
    });

    it('landmark pack is listed in packs.json, follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
      const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
      expect(packs.packs).toContain('core_s4-landmarks');
      expect(pack.version).toBe(1);
      expect(pack.sprites.length).toBeGreaterThanOrEqual(6);
      const img = decodePng(read(`${S4_LM_DIR}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(S4_PREFIX)).toBe(true);
        expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
        expect(s.pixelScale).toBe(1);
        expect(s.silhouette).toBe(false);
        const colours = new Set<number>();
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const o = ((s.y + y) * img.width + s.x + x) * 4;
            if (img.data[o + 3]! < 255) continue;
            const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
            colours.add((r << 16) | (g << 8) | b);
            expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
            const [h, sat, v] = hsv(r, g, b);
            expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(16);
      }
      for (const ch of Object.values(coreMap.chunks)) {
        for (const l of ch.landmarks) {
          const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, S4_PREFIX));
          expect(sp, l.id).toBeDefined();
          expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
          expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        }
      }
    });
  });

  describe('runtime CoreStageTileField, query parity & seam continuity', () => {
    it('activates CoreStageTileField once decoded', async () => {
      await stageTileKitPending(S4_SECTOR_ID);
      expect(getTerrainFieldForSector(S4_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector4DuneField while suppressing legacy baked props', async () => {
      const data = (await loadStageTiles(S4_SECTOR_ID))!;
      const raw = new Sector4DuneField(S4_SECTOR_ID);
      const wrapped = new CoreStageTileField(new Sector4DuneField(S4_SECTOR_ID), data);

      const timeline: readonly (readonly [number, number])[] = [
        [0, 0], [1, 610], [2, 1260], [3, 1845.5], [4, 2410], [5, 3120.25], [6, 3790], [7, 4520],
      ];
      for (const [seg, scrollPx] of timeline) {
        raw.observeTimeline(S4_SECTOR_ID, seg, scrollPx);
        wrapped.observeTimeline(S4_SECTOR_ID, seg, scrollPx);
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
          for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
            expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(raw.sampleSurface(sx, sy, scrollPx));
            expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(raw.findBridgeNear(sx, sy, scrollPx, 4));
            const a: TerrainStamp[] = [];
            const b: TerrainStamp[] = [];
            expect(wrapped.queryCanopiesNear(sx, sy, scrollPx, 24, a)).toBe(raw.queryCanopiesNear(sx, sy, scrollPx, 24, b));
            expect(a).toEqual(b);
          }
        }
        const ba: TerrainBridgeAnchor[] = [];
        const bb: TerrainBridgeAnchor[] = [];
        if (seg < 7) {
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

    it('blits 2x2 palette blocks, has zero popping across seams, and keeps filler landmarks out of replace-mode transition spans', async () => {
      const data = (await loadStageTiles(S4_SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector4DuneField(S4_SECTOR_ID), data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const theme = biomeForSector(S4_SECTOR_ID);

      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 1_260, 2_120, 2_890, 3_600, 4_410, 5_100, 5_850],
      ];
      for (const scrolls of profiles) {
        field.reset(S4_SECTOR_ID);
        field.observeTimeline(S4_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          const minWy = Math.floor(scrollPx);
          const maxWy = minWy + PLAYFIELD_H - 1;
          const before: Uint8Array[] = [];
          for (let wy = minWy; wy <= maxWy; wy++) before.push(field.rowCodesAt(wy).slice());
          const lmsBefore: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsBefore);

          field.observeTimeline(S4_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
          const lmsAfter: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
          expect(lmsAfter, `visible landmarks popped on S4 seg ${seg} seam`).toEqual(lmsBefore);
          // Replace-mode transition body chunks (`oasis_enter` seg 1, `bastion_enter` seg 5) must not receive filler landmarks
          if (seg === 1 || seg === 5) {
            const trWy = Math.round(scrollPx + PLAYFIELD_H);
            const lms: { id: string; x: number; y: number; w: number; h: number }[] = [];
            field.queryVisibleLandmarks(trWy, trWy + 128, lms);
            for (const l of lms) {
              const wyBot = l.y - l.h;
              expect(wyBot < trWy || wyBot >= trWy + 128, `landmark ${l.id} bled into seg ${seg} transition span`).toBe(true);
            }
          }
        }
      }

      // 2x2 whole-logical-px blit check crossing Seg 1 oasis springhead & turquoise river
      field.reset(S4_SECTOR_ID);
      field.observeTimeline(S4_SECTOR_ID, 0, 0);
      field.observeTimeline(S4_SECTOR_ID, 1, 100);
      const h = 160;
      const out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 920, maxWorldRow2x: 920 + h - 1, theme });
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

  describe('100% drawn water/solid agreement with sampleSurface across seeds & segment lengths', () => {
    it('agrees 100% at every live ground enemy spawn & path point across multiple seeds and play styles', async () => {
      const data = (await loadStageTiles(S4_SECTOR_ID))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S4_SECTOR_ID);

      const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
        { seed: 7, style: 'baseline' },
        { seed: 20260301, style: 'baseline' },
        { seed: 9091, style: 'mastered' },
        { seed: 4242, style: 'mastered' },
      ];

      let totalChecked = 0;
      for (const run of runs) {
        const world = createCampaignWorld({
          style: run.style,
          seed: run.seed,
          startSectorId: S4_SECTOR_ID,
          maxSectorIndex: startSectorIndex,
          p1WeaponId: 'wpn_spread',
        });
        const field = new CoreStageTileField(new Sector4DuneField(S4_SECTOR_ID), data);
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
        }
        expect(mismatches, `seed=${run.seed} style=${run.style}`).toEqual([]);
      }
      expect(totalChecked).toBeGreaterThan(1_000);
    });

    it('agrees 100% across synthetic segment-length combinations on dry spawn flanks, dry bastion segments, and oasis core', async () => {
      const data = (await loadStageTiles(S4_SECTOR_ID))!;
      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 1_260, 2_520, 3_330, 4_650, 5_490, 6_690, 7_800],
      ];
      for (const scrolls of profiles) {
        const field = new CoreStageTileField(new Sector4DuneField(S4_SECTOR_ID), data);
        field.observeTimeline(S4_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          field.observeTimeline(S4_SECTOR_ID, seg, scrollPx);
          const transitionWy = scrollPx + PLAYFIELD_H;

          // Ground-enemy spawn flanks [28..98] & [172..242] are 100% solid in every segment
          for (let wyOff = 0; wyOff <= 320; wyOff += 16) {
            const wy = transitionWy + wyOff;
            for (const x of [28, 48, 68, 84, 98, S4_OASIS_MIN_X - 4, S4_OASIS_MAX_X + 4, 172, 186, 202, 222, 242]) {
              expect(field.isDrawnWaterAt(x, wy), `flank seg=${seg} x=${x} wy=${wy}`).toBe(false);
            }
          }

          // Oasis core [131..139] is 100% drawn water once past oasis_enter (wyOff >= 64) on segs 1..4
          if (seg >= 1 && seg <= 4) {
            const minOff = seg === 1 ? 64 : 0;
            for (let wyOff = minOff; wyOff <= 320; wyOff += 16) {
              const wy = transitionWy + wyOff;
              for (const x of [131, 135, 139]) {
                expect(field.isDrawnWaterAt(x, wy), `oasis seg=${seg} x=${x} wy=${wy}`).toBe(true);
              }
            }
          }

          // Bastion segments 5..7 are 100% drawn solid once past the bastion_enter aqueduct entrance (wyOff >= 48 on seg 5)
          if (seg >= 5) {
            const minOff = seg === 5 ? 48 : 0;
            for (let wyOff = minOff; wyOff <= 320; wyOff += 16) {
              const wy = transitionWy + wyOff;
              for (let x = 28; x <= 242; x += 14) {
                expect(field.isDrawnWaterAt(x, wy), `bastion seg=${seg} x=${x} wy=${wy}`).toBe(false);
              }
            }
          }
        }
      }
    });
  });
});
// end t4
// t5 (append): Core Sector 5 ("Frostbound Perimeter") stage tile kit tests
const S5_SECTOR_ID = 'sec_5_frostbound_perimeter' as const;
const S5_STAGE = 'core_s5';
const S5_LM_DIR = 'assets/sprites/core_s5-landmarks';
const S5_PREFIX = 'v8p_lm_cs5_';

// P2-Fix-B: re-pinned Core S5 hashes (N01-2 shared pack_sea/gauntlet floes & N01-3 grounded citadel pier landmarks)
const S5_PINNED_HASHES = {
  tilesetPng: '180b464f12136f82a081a2a31ca2f92ca4c56500b8d26a608994209342969754',
  tilesetJson: '9209822a97438e412b62c0796ecf88b43117a7f5fe558e454fa118c5bfb25a7b',
  mapJson: 'f4cd3e10ecb3dbf42e7d82b8a26ac7c57e07d3aa98114ef63bc4af49cfa4c325',
  lmPng: '007d9a55a254a8c64005ddd92cc812e6891878b24346398491ec4beffea67cd7',
  lmManifest: '0699b5b525df301bc76cfaf2b3b4a6277642a5e57fd54acf4eb43c4a76f89a56',
};
// end q2

describe('Core Sector 5 ("Frostbound Perimeter") stage tile kit (t5)', () => {
  const tileset = json<TilesetFile>(`assets/tiles/${S5_STAGE}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${S5_STAGE}.json`);
  const palette = json<{ shared: { black: string }; sea: string[]; ice: string[]; fort: string[] }>(`assets/palettes/${S5_STAGE}.json`);
  const pack = json<PackFile>(`${S5_LM_DIR}/manifest.json`);
  const tiles = b64(tileset.tiles);
  const [W0, W1] = tileset.waterCodes;

  afterEach(() => vi.unstubAllGlobals());

  it('registers sec_5_frostbound_perimeter as a Core stage tile kit', () => {
    expect(registeredCoreStageTileKits()).toContain(S5_SECTOR_ID);
    const kit = stageTileKit(S5_SECTOR_ID);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(S5_PREFIX);
  });

  describe('committed assets & palette law', () => {
    it('committed assets match pinned sha256 hashes', () => {
      expect(sha(`assets/tiles/${S5_STAGE}/tileset.png`)).toBe(S5_PINNED_HASHES.tilesetPng);
      expect(sha(`assets/tiles/${S5_STAGE}/tileset.json`)).toBe(S5_PINNED_HASHES.tilesetJson);
      expect(sha(`assets/maps/${S5_STAGE}.json`)).toBe(S5_PINNED_HASHES.mapJson);
      expect(sha(`${S5_LM_DIR}/${pack.image}`)).toBe(S5_PINNED_HASHES.lmPng);
      expect(sha(`${S5_LM_DIR}/manifest.json`)).toBe(S5_PINNED_HASHES.lmManifest);
    });

    it('uses <= 48 authored stage colours, stays out of enemy-bullet band, and matches PNG sheet byte-for-byte', () => {
      const allowed = [palette.shared.black, ...palette.sea, ...palette.ice, ...palette.fort].map((c) => c.toLowerCase());
      expect(allowed.length).toBeLessThanOrEqual(48);
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
      expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);

      const img = decodePng(read(`assets/tiles/${S5_STAGE}/tileset.png`));
      const kit = stageTileKit(S5_SECTOR_ID)!;
      const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    it('no tile exceeds 10% checkerboard dither and decoded stage fits 2 MB RAM cap', async () => {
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

      const data = await loadStageTiles(S5_SECTOR_ID);
      expect(data).not.toBeNull();
      expect(data!.core).toBeDefined();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('sea codes resolve to sea palette colours across all 4 frames', () => {
      const sea = tileset.sea;
      const pat = b64(sea.patterns);
      expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
      for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);
      expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
      for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
    });

    it('landmark pack is listed in packs.json, follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
      const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
      expect(packs.packs).toContain('core_s5-landmarks');
      expect(pack.version).toBe(1);
      expect(pack.sprites.length).toBeGreaterThanOrEqual(6);
      const img = decodePng(read(`${S5_LM_DIR}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(S5_PREFIX)).toBe(true);
        expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
        expect(s.pixelScale).toBe(1);
        expect(s.silhouette).toBe(false);
        const colours = new Set<number>();
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const o = ((s.y + y) * img.width + s.x + x) * 4;
            if (img.data[o + 3]! < 255) continue;
            const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
            colours.add((r << 16) | (g << 8) | b);
            expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
            const [h, sat, v] = hsv(r, g, b);
            expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(16);
      }
      for (const ch of Object.values(coreMap.chunks)) {
        for (const l of ch.landmarks) {
          const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, S5_PREFIX));
          expect(sp, l.id).toBeDefined();
          expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
          expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        }
      }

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
        const seg = CONTENT_REGISTRY.sectors[S5_SECTOR_ID].segments[segIdx]!;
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

      const seg0 = CONTENT_REGISTRY.sectors[S5_SECTOR_ID].segments[0]!;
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
              expect(
                isDarkBlackIce(c),
                `seg0 ${ev.enemyId} at (${(spawnX + dx).toFixed(1)},${(spawnWy + dy).toFixed(1)}) sits on dark black-ice/sea code ${c}`,
              ).toBe(false);
            }
          }
        }
      }
    });
  });

  describe('runtime CoreStageTileField, query parity & legacy prop suppression', () => {
    it('activates CoreStageTileField once decoded', async () => {
      await stageTileKitPending(S5_SECTOR_ID);
      expect(getTerrainFieldForSector(S5_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector5ArcticField while suppressing legacy baked props', async () => {
      const data = (await loadStageTiles(S5_SECTOR_ID))!;
      const raw = new Sector5ArcticField(S5_SECTOR_ID);
      const wrapped = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);

      const timeline: readonly (readonly [number, number])[] = [
        [0, 0], [1, 610], [2, 1260], [3, 1845.5], [4, 2410], [5, 3120.25], [6, 3790], [7, 4520],
      ];
      for (const [seg, scrollPx] of timeline) {
        raw.observeTimeline(S5_SECTOR_ID, seg, scrollPx);
        wrapped.observeTimeline(S5_SECTOR_ID, seg, scrollPx);
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
          for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
            expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(raw.sampleSurface(sx, sy, scrollPx));
            expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(raw.findBridgeNear(sx, sy, scrollPx, 4));
            const a: TerrainStamp[] = [];
            const b: TerrainStamp[] = [];
            expect(wrapped.queryCanopiesNear(sx, sy, scrollPx, 24, a)).toBe(raw.queryCanopiesNear(sx, sy, scrollPx, 24, b));
            expect(a).toEqual(b);
          }
        }
        const ba: TerrainBridgeAnchor[] = [];
        // w11: legacy 2x procedural ice_truss bridge sprites are suppressed across Core 5's Frozen Sea
        // while `sampleSurface` and `findBridgeNear` gameplay queries remain 100% identical to `raw`.
        expect(wrapped.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, ba)).toBe(0);
        expect(wrapped.queryBridgesInWorldYRange(scrollPx + PLAYFIELD_H, scrollPx + PLAYFIELD_H * 2, ba)).toBe(0);

        const legacyDrawProps: TerrainStamp[] = [];
        expect(wrapped.queryCanopiesInWorldYRange(scrollPx - 36, scrollPx + PLAYFIELD_H + 36, legacyDrawProps)).toBe(0);
        expect(legacyDrawProps).toEqual([]);
      }
    });

    it('blits 2x2 palette blocks on whole logical px and has zero visible popping across segment seams', async () => {
      const data = (await loadStageTiles(S5_SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const theme = biomeForSector(S5_SECTOR_ID);

      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250],
      ];
      for (const scrolls of profiles) {
        field.reset(S5_SECTOR_ID);
        field.observeTimeline(S5_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          const minWy = Math.floor(scrollPx);
          const maxWy = minWy + PLAYFIELD_H - 1;
          const before: Uint8Array[] = [];
          for (let wy = minWy; wy <= maxWy; wy++) before.push(field.rowCodesAt(wy).slice());
          const lmsBefore: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsBefore);

          field.observeTimeline(S5_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
          const lmsAfter: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
          expect(lmsAfter, `visible landmarks popped on S5 seg ${seg} seam`).toEqual(lmsBefore);
        }
      }

      field.reset(S5_SECTOR_ID);
      field.observeTimeline(S5_SECTOR_ID, 0, 0);
      const h = 160;
      const out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 80, maxWorldRow2x: 80 + h - 1, theme });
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

  describe('100% drawn water/solid agreement with sampleSurface across seeds, ground spawns & Cryo-Carrier treads', () => {
    const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
      { seed: 7, style: 'baseline' },
      { seed: 20260301, style: 'baseline' },
      { seed: 9091, style: 'mastered' },
      { seed: 5050, style: 'mastered' },
    ];
    for (const run of runs) {
      it(`agrees 100% at every live ground enemy & Cryo-Carrier tread point · ${run.style}, seed ${run.seed}`, async () => {
        const data = (await loadStageTiles(S5_SECTOR_ID))!;
        const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S5_SECTOR_ID);
        let totalChecked = 0;
        let totalTreads = 0;
        const world = createCampaignWorld({
          style: run.style,
          seed: run.seed,
          startSectorId: S5_SECTOR_ID,
          maxSectorIndex: startSectorIndex,
          p1WeaponId: 'wpn_spread',
        });
        const field = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);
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
        expect(totalChecked).toBeGreaterThan(500);
        expect(totalTreads).toBeGreaterThan(125);
      });
    }

    it('keeps live ground enemy bodies clear of visible landmarks across variable entry scroll (mastered seed 8, wpn_flamer)', async () => {
      const data = (await loadStageTiles(S5_SECTOR_ID))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S5_SECTOR_ID);
      const world = createCampaignWorld({
        style: 'mastered',
        seed: 8,
        startSectorId: S5_SECTOR_ID,
        maxSectorIndex: startSectorIndex,
        p1WeaponId: 'wpn_flamer',
      });
      const field = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);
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

    it('agrees 100% across synthetic segment-length combinations on central sea spine & ground spawn corridors', async () => {
      const data = (await loadStageTiles(S5_SECTOR_ID))!;
      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 1_260, 2_520, 3_330, 4_650, 5_490, 6_690, 7_800],
      ];
      for (const scrolls of profiles) {
        const field = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);
        field.observeTimeline(S5_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          field.observeTimeline(S5_SECTOR_ID, seg, scrollPx);
          const transitionWy = scrollPx + PLAYFIELD_H;

          for (let wyOff = 0; wyOff <= 320; wyOff += 16) {
            const wy = transitionWy + wyOff;
            // Central water spine [132..138]: 100% drawn water
            for (const x of [132, 135, 138]) {
              expect(field.isDrawnWaterAt(x, wy), `sea spine seg=${seg} x=${x} wy=${wy}`).toBe(true);
            }
            // Ground spawn corridors [32..96] & [174..238]: 100% drawn solid
            for (const x of [32, 48, 64, 80, 96, 174, 190, 206, 222, 238]) {
              expect(field.isDrawnWaterAt(x, wy), `shelf seg=${seg} x=${x} wy=${wy}`).toBe(false);
            }
          }
        }
      }
    });

    it('keeps composed pack_sea_loop -> gauntlet_loop seam (worldY 1859 vs 1860) free of abrupt ice-to-DK-ocean cuts (N01-2)', async () => {
      const data = (await loadStageTiles(S5_SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);
      const packOnly = new CoreStageTileField(new Sector5ArcticField(S5_SECTOR_ID), data);
      packOnly.observeTimeline(S5_SECTOR_ID, 0, 0);

      // Step seg 0 -> 1 -> 2 -> 3 so pack_sea_loop hands off to gauntlet_loop at transitionWorldY = 1_500 + 360 = 1_860
      field.observeTimeline(S5_SECTOR_ID, 0, 0);
      field.observeTimeline(S5_SECTOR_ID, 1, 500);
      field.observeTimeline(S5_SECTOR_ID, 2, 1_000);
      field.observeTimeline(S5_SECTOR_ID, 3, 1_500);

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

      const img = decodePng(read(`${S5_LM_DIR}/${pack.image}`));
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
        const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, S5_PREFIX))!;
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
            expect(isDkOrWater(c), `${l.id} opaque px (${wx},${wy}) overhangs dark sea/water code ${c}`).toBe(false);
            if (isSpire) {
              expect(wx < 30 || wx > 240, `${l.id} opaque px (${wx},${wy}) enters pier span [30..240]`).toBe(true);
              expect(isIceFloe(c), `${l.id} opaque px (${wx},${wy}) not on pack-ice floe (code ${c})`).toBe(true);
            } else {
              expect(isPierSteel(c), `${l.id} opaque px (${wx},${wy}) overhangs off armored pier steel (code ${c})`).toBe(true);
            }
          }
        }
      }
      expect(pierStructCount).toBeGreaterThanOrEqual(1);
      expect(spireCount).toBeGreaterThanOrEqual(1);
    });
  });
});
// end t5
// g6 (append): Core Sector 6 ("Sky Citadel Otakebi") stage tile kit tests
const S6_SECTOR_ID = 'sec_6_sky_citadel' as const;
const S6_STAGE = 'core_s6';
const S6_LM_DIR = 'assets/sprites/core_s6-landmarks';
const S6_PREFIX = 'v8p_lm_cs6_';

// q4: re-pinned Core S6 hashes (cool clouds, tethered barges, asymmetric deck, E-W bridges, deep deck shadow)
const S6_PINNED_HASHES = {
  tilesetPng: 'acacd6259adc295381233703bf0beb5761c76e669176bb7e94d737439e21d3df',
  tilesetJson: '4dc79b880fbe45e3f9ffcc85a852761ef71e4cd6f4f4da8d42e2762cfe00fe7a',
  mapJson: 'e1d42317a3bc6d9a3df2afab2ccf658c86823f82b02ef57b1c211bec6179dbd2',
  lmPng: '7cd433ed2a273300bb773740e9343514f2b8444eb7bd9994e677140aab930d10',
  lmManifest: '67139349d41085c0087055307ec958372c9d467c73940d9ee5afd847990b618b',
};
// end q4

describe('Core Sector 6 ("Sky Citadel Otakebi") stage tile kit (g6)', () => {
  const tileset = json<TilesetFile>(`assets/tiles/${S6_STAGE}/tileset.json`);
  const coreMap = json<CoreStageMapJson>(`assets/maps/${S6_STAGE}.json`);
  const palette = json<{ shared: { black: string }; sky: string[]; steel: string[]; citadel: string[] }>(`assets/palettes/${S6_STAGE}.json`);
  const pack = json<PackFile>(`${S6_LM_DIR}/manifest.json`);
  const tiles = b64(tileset.tiles);

  afterEach(() => vi.unstubAllGlobals());

  it('registers sec_6_sky_citadel as a Core stage tile kit', () => {
    expect(registeredCoreStageTileKits()).toContain(S6_SECTOR_ID);
    const kit = stageTileKit(S6_SECTOR_ID);
    expect(kit?.def.core).toBe(true);
    expect(kit?.def.landmarks?.spritePrefix).toBe(S6_PREFIX);
  });

  describe('committed assets & palette law', () => {
    it('committed assets match pinned sha256 hashes', () => {
      expect(sha(`assets/tiles/${S6_STAGE}/tileset.png`)).toBe(S6_PINNED_HASHES.tilesetPng);
      expect(sha(`assets/tiles/${S6_STAGE}/tileset.json`)).toBe(S6_PINNED_HASHES.tilesetJson);
      expect(sha(`assets/maps/${S6_STAGE}.json`)).toBe(S6_PINNED_HASHES.mapJson);
      expect(sha(`${S6_LM_DIR}/${pack.image}`)).toBe(S6_PINNED_HASHES.lmPng);
      expect(sha(`${S6_LM_DIR}/manifest.json`)).toBe(S6_PINNED_HASHES.lmManifest);
    });

    it('uses <= 48 authored stage colours, stays out of enemy-bullet band, and matches PNG sheet byte-for-byte', () => {
      const allowed = [palette.shared.black, ...palette.sky, ...palette.steel, ...palette.citadel].map((c) => c.toLowerCase());
      expect(allowed.length).toBeLessThanOrEqual(48);
      expect(tileset.colors).toEqual(allowed);
      for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
      for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);

      const img = decodePng(read(`assets/tiles/${S6_STAGE}/tileset.png`));
      const kit = stageTileKit(S6_SECTOR_ID)!;
      const sea = decodeStageTiles(kit, { tileset, map: coreMap }).sea;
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

    it('no tile exceeds 10% checkerboard dither and decoded stage fits 2 MB RAM cap', async () => {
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

      const data = await loadStageTiles(S6_SECTOR_ID);
      expect(data).not.toBeNull();
      expect(data!.core).toBeDefined();
      expect(stageTileRamBytes(data!)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
    });

    it('landmark pack is listed in packs.json, follows schema v1, <= 16 colours, no bullet-band or hazard yellow', () => {
      const packs = json<{ packs: string[] }>('assets/sprites/packs.json');
      expect(packs.packs).toContain('core_s6-landmarks');
      expect(pack.version).toBe(1);
      expect(pack.sprites.length).toBeGreaterThanOrEqual(6);
      const img = decodePng(read(`${S6_LM_DIR}/${pack.image}`));
      for (const s of pack.sprites) {
        expect(s.id.startsWith(S6_PREFIX)).toBe(true);
        expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
        expect(s.pixelScale).toBe(1);
        expect(s.silhouette).toBe(false);
        const colours = new Set<number>();
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const o = ((s.y + y) * img.width + s.x + x) * 4;
            if (img.data[o + 3]! < 255) continue;
            const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
            colours.add((r << 16) | (g << 8) | b);
            expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
            const [h, sat, v] = hsv(r, g, b);
            expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
          }
        }
        expect(colours.size, s.id).toBeLessThanOrEqual(16);
      }
      for (const ch of Object.values(coreMap.chunks)) {
        for (const l of ch.landmarks) {
          const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, S6_PREFIX));
          expect(sp, l.id).toBeDefined();
          expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
          expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
        }
      }
    });
  });

  describe('runtime CoreStageTileField, query parity & elastic seam continuity', () => {
    it('activates CoreStageTileField once decoded', async () => {
      await stageTileKitPending(S6_SECTOR_ID);
      expect(getTerrainFieldForSector(S6_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector6SkyField while suppressing legacy props', async () => {
      const data = (await loadStageTiles(S6_SECTOR_ID))!;
      const raw = new Sector6SkyField(S6_SECTOR_ID);
      const wrapped = new CoreStageTileField(new Sector6SkyField(S6_SECTOR_ID), data);

      const timeline: readonly (readonly [number, number])[] = [
        [0, 0], [1, 610], [2, 1260], [3, 1845.5], [4, 2410], [5, 3120.25], [6, 3790], [7, 4520],
      ];
      for (const [seg, scrollPx] of timeline) {
        raw.observeTimeline(S6_SECTOR_ID, seg, scrollPx);
        wrapped.observeTimeline(S6_SECTOR_ID, seg, scrollPx);
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 24) {
          for (let sx = 10; sx < PLAYFIELD_W; sx += 25) {
            expect(wrapped.sampleSurface(sx, sy, scrollPx)).toBe(raw.sampleSurface(sx, sy, scrollPx));
            expect(wrapped.findBridgeNear(sx, sy, scrollPx, 4)).toEqual(raw.findBridgeNear());
            const a: TerrainStamp[] = [];
            const b: TerrainStamp[] = [];
            expect(wrapped.queryCanopiesNear(sx, sy, scrollPx, 24, a)).toBe(raw.queryCanopiesNear(sx, sy, scrollPx, 24, b));
            expect(a).toEqual(b);
          }
        }
        const legacyDrawProps: TerrainStamp[] = [];
        expect(wrapped.queryCanopiesInWorldYRange(scrollPx - 36, scrollPx + PLAYFIELD_H + 36, legacyDrawProps)).toBe(0);
        expect(legacyDrawProps).toEqual([]);
      }
    });

    it('blits 2x2 palette blocks on whole logical px and has zero visible popping across segment seams', async () => {
      const data = (await loadStageTiles(S6_SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector6SkyField(S6_SECTOR_ID), data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const theme = biomeForSector(S6_SECTOR_ID);

      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250],
        // Straddling profile: looping deck overlays (`deck_outer`, `deck_superstructure`, `deck_command`) cross seg 3/4/5 seams mid-landmark
        [0, 520, 1_180, 1_818, 2_268, 2_718, 3_400, 4_100],
      ];
      let sawS6StraddlingLandmark = false;
      for (const scrolls of profiles) {
        field.reset(S6_SECTOR_ID);
        field.observeTimeline(S6_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          const minWy = Math.floor(scrollPx);
          const maxWy = minWy + PLAYFIELD_H - 1;
          const trWy = Math.round(scrollPx + PLAYFIELD_H);
          const before: Uint8Array[] = [];
          for (let wy = minWy; wy <= maxWy; wy++) before.push(field.rowCodesAt(wy).slice());
          const lmsBefore: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsBefore);
          if (lmsBefore.some((l) => l.y - l.h + 1 < trWy && l.y >= trWy)) sawS6StraddlingLandmark = true;

          field.observeTimeline(S6_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
          const lmsAfter: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
          expect(lmsAfter, `visible landmarks popped on S6 seg ${seg} seam`).toEqual(lmsBefore);
        }
      }
      expect(sawS6StraddlingLandmark).toBe(true);

      field.reset(S6_SECTOR_ID);
      field.observeTimeline(S6_SECTOR_ID, 3, 0);
      const h = 160;
      const out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 80, maxWorldRow2x: 80 + h - 1, theme });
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

  describe('100% drawn deck vs cloud_abyss agreement across seeds & segment lengths', () => {
    const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
      { seed: 7, style: 'baseline' },
      { seed: 20260301, style: 'baseline' },
      { seed: 9091, style: 'mastered' },
      { seed: 4242, style: 'mastered' },
    ];
    for (const run of runs) {
      it(`agrees 100% at every live ground enemy spawn & path point · ${run.style}, seed ${run.seed}`, async () => {
        const data = (await loadStageTiles(S6_SECTOR_ID))!;
        const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S6_SECTOR_ID);
        let totalChecked = 0;
        const world = createCampaignWorld({
          style: run.style,
          seed: run.seed,
          startSectorId: S6_SECTOR_ID,
          maxSectorIndex: startSectorIndex,
          p1WeaponId: 'wpn_spread',
        });
        const field = new CoreStageTileField(new Sector6SkyField(S6_SECTOR_ID), data);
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
            const analyticSky = isNonSolidSurface(surf);
            const drawnSky = field.isDrawnWaterAt(sx, screenYToWorldY(sy, scrollPx));
            if (drawnSky !== analyticSky && mismatches.length < 10) {
              mismatches.push(
                `seed=${run.seed} style=${run.style} tick=${world.tick} seg=${world.timeline.segmentIndex} ` +
                  `${e.enemyId} (${sx.toFixed(1)},${sy.toFixed(1)}) scroll=${scrollPx.toFixed(1)} ` +
                  `analytic=${surf} drawnSky=${drawnSky}`,
              );
            }
          }
        }
        expect(mismatches, `seed=${run.seed} style=${run.style}`).toEqual([]);
        expect(totalChecked).toBeGreaterThan(500);
      });
    }

    it('agrees 100% across synthetic segment-length combinations on deck & cloud_abyss corridors', async () => {
      const data = (await loadStageTiles(S6_SECTOR_ID))!;
      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 2_530, 3_180, 4_620, 5_240, 6_500],
        [0, 845, 1_912, 3_262, 4_120, 5_560, 6_310, 7_570],
        [0, 390, 910, 2_260, 2_900, 4_340, 4_960, 6_220],
        [0, 1_260, 2_520, 3_870, 4_790, 6_230, 7_110, 8_370],
      ];
      for (const scrolls of profiles) {
        const field = new CoreStageTileField(new Sector6SkyField(S6_SECTOR_ID), data);
        field.observeTimeline(S6_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          field.observeTimeline(S6_SECTOR_ID, seg, scrollPx);
          const transitionWy = scrollPx + PLAYFIELD_H;

          for (let wyOff = 0; wyOff <= 320; wyOff += 16) {
            const wy = transitionWy + wyOff;
            for (const x of [6, 18, 26, 30, 48, 80, 135, 190, 222, 240, 244, 256, 264]) {
              const surf = field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
              expect(field.isDrawnWaterAt(x, wy), `seg=${seg} x=${x} wy=${wy} surf=${surf}`).toBe(isNonSolidSurface(surf));
            }
          }
        }
      }
    });
  });
});
// end g6

// Core Sectors 7–10 ("Volcanic Caldera", "Tempest Trench", "Iron Bastion", "Apex Overlord") stage tile kits
const S7_TO_S10_STAGE_SPECS = [
  {
    sectorId: 'sec_7_volcanic_caldera' as const,
    stage: 'core_s7',
    lmDir: 'assets/sprites/core_s7-landmarks',
    prefix: 'v8p_lm_cs7_',
    paletteKeys: ['sea', 'basalt', 'steel'] as const,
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
    sectorId: 'sec_8_tempest_trench' as const,
    stage: 'core_s8',
    lmDir: 'assets/sprites/core_s8-landmarks',
    prefix: 'v8p_lm_cs8_',
    paletteKeys: ['sea', 'steel', 'rig'] as const,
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
    sectorId: 'sec_9_iron_bastion' as const,
    stage: 'core_s9',
    lmDir: 'assets/sprites/core_s9-landmarks',
    prefix: 'v8p_lm_cs9_',
    paletteKeys: ['sea', 'metal', 'copper'] as const,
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
    sectorId: 'sec_10_apex_overlord' as const,
    stage: 'core_s10',
    lmDir: 'assets/sprites/core_s10-landmarks',
    prefix: 'v8p_lm_cs10_',
    paletteKeys: ['sky', 'hull', 'brass'] as const,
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

describe('Core Sectors 7–10 stage tile kits (Volcanic Caldera, Tempest Trench, Iron Bastion, Apex Overlord)', () => {
  afterEach(() => vi.unstubAllGlobals());

  for (const spec of S7_TO_S10_STAGE_SPECS) {
    describe(`${spec.stage} (${spec.sectorId})`, () => {
      const tileset = json<TilesetFile>(`assets/tiles/${spec.stage}/tileset.json`);
      const coreMap = json<CoreStageMapJson>(`assets/maps/${spec.stage}.json`);
      const palette = json<Record<string, unknown>>(`assets/palettes/${spec.stage}.json`);
      const pack = json<PackFile>(`${spec.lmDir}/manifest.json`);

      it('registers as a Core stage tile kit and matches pinned sha256 hashes', () => {
        expect(registeredCoreStageTileKits()).toContain(spec.sectorId);
        const kit = stageTileKit(spec.sectorId);
        expect(kit?.def.core).toBe(true);
        expect(kit?.def.landmarks?.spritePrefix).toBe(spec.prefix);
        expect(sha(`assets/tiles/${spec.stage}/tileset.png`)).toBe(spec.hashes.tilesetPng);
        expect(sha(`assets/tiles/${spec.stage}/tileset.json`)).toBe(spec.hashes.tilesetJson);
        expect(sha(`assets/maps/${spec.stage}.json`)).toBe(spec.hashes.mapJson);
        expect(sha(`${spec.lmDir}/${pack.image}`)).toBe(spec.hashes.lmPng);
        expect(sha(`${spec.lmDir}/manifest.json`)).toBe(spec.hashes.lmManifest);
        expect(pack.sprites.length).toBeGreaterThanOrEqual(8);

        // Verify landmark pack colour law (<= 15 opaque colours, zero forbidden bullet band or hazard yellow)
        const img = decodePng(read(`${spec.lmDir}/${pack.image}`));
        for (const s of pack.sprites) {
          expect(s.id.startsWith(spec.prefix)).toBe(true);
          expect(s.id).not.toMatch(/hangar|bunker|depot|battery/);
          expect(s.pixelScale).toBe(1);
          expect(s.silhouette).toBe(false);
          const colours = new Set<number>();
          for (let y = 0; y < s.h; y++) {
            for (let x = 0; x < s.w; x++) {
              const o = ((s.y + y) * img.width + s.x + x) * 4;
              if (img.data[o + 3]! < 255) continue;
              const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
              colours.add((r << 16) | (g << 8) | b);
              expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
              const [h, sat, v] = hsv(r, g, b);
              expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
            }
          }
          expect(colours.size, s.id).toBeLessThanOrEqual(15);
        }
        for (const ch of Object.values(coreMap.chunks)) {
          for (const l of ch.landmarks) {
            const sp = pack.sprites.find((s) => s.id === landmarkSpriteId(l.id, spec.prefix));
            expect(sp, l.id).toBeDefined();
            expect([l.w, l.h]).toEqual([sp!.w, sp!.h]);
            expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
          }
        }
      });

      it('stays <= 48 authored colours, avoids enemy-bullet band, stays under RAM cap, and aligns 100% with analytic sampleSurface', async () => {
        const sharedBlack = (palette.shared as { black: string }).black;
        const allowed = [sharedBlack, ...spec.paletteKeys.flatMap((k) => palette[k] as string[])].map((c) => c.toLowerCase());
        expect(allowed.length).toBeLessThanOrEqual(48);
        expect(tileset.colors).toEqual(allowed);
        for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), `${spec.stage} ${c}`).toBe(false);

        const decoded = decodeStageTiles(stageTileKit(spec.sectorId)!, { tileset, map: coreMap });
        expect(stageTileRamBytes(decoded)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
        if (spec.stage === 'core_s9') expect(tileset.tileCount).toBeGreaterThanOrEqual(1_100);

        const field = new CoreStageTileField(spec.makeField(), decoded);
        const scrolls = [0, 540, 1_240, 2_580, 3_240, 4_680, 5_320, 6_600];
        field.observeTimeline(spec.sectorId, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          field.observeTimeline(spec.sectorId, seg, scrollPx);
          const transitionWy = scrollPx + PLAYFIELD_H;
          for (let wyOff = 0; wyOff <= 256; wyOff += 32) {
            const wy = transitionWy + wyOff;
            for (const x of [12, 48, 96, 135, 174, 222, 258]) {
              const surf = field.sampleSurface(x, PLAYFIELD_H - (wy - scrollPx), scrollPx);
              const expectedDrawnNonSolid = surf === 'bridge' ? true : isNonSolidSurface(surf);
              expect(field.isDrawnWaterAt(x, wy), `${spec.stage} seg=${seg} x=${x} wy=${wy} surf=${surf}`).toBe(expectedDrawnNonSolid);
            }
          }
        }
        expect(getTerrainFieldForSector(spec.sectorId).currentSectorId).toBe(spec.sectorId);
      });
    });
  }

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
});

describe('landmark visibility at stitched segment boundaries', () => {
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
      let sawStraddling = false;
      for (const scrolls of c.profiles) {
        field.reset(c.sectorId);
        field.observeTimeline(c.sectorId, 0, scrolls[0]!);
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

          field.observeTimeline(c.sectorId, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `${c.sectorId} visible row wy=${wy} popped on seg ${seg} seam`).toEqual(rowsBefore[wy - minWy]);
          }
          const lmsAfter: StageLandmark[] = [];
          field.queryVisibleLandmarks(minWy, maxWy, lmsAfter);
          expect(lmsAfter, `${c.sectorId} visible landmarks popped on seg ${seg} seam`).toEqual(lmsBefore);
        }
      }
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
