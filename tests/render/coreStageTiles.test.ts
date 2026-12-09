// v0.8 Core sector stage tile kits (plan §5.3, report G P1-3, task b1):
// Verifies the committed Core Sector 2 ("Azure Armada") tileset, chunk map, landmark pack, runtime chunk stitcher
// (`CoreStageTileField`), BiomeTerrainField query parity, legacy prop suppression, elastic-seam continuity, and
// 100% drawn water/solid agreement with `sampleSurface` across live stepped runs (multiple seeds & play styles)
// plus arbitrary segment-length combinations.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { isNonSolidSurface, screenYToWorldY, type TerrainBridgeAnchor, type TerrainStamp } from '@render/terrain/types';
import { SEA_FRAMES, SEA_ZONES, SPECIAL_BASE, SPECIAL_COUNT, resolveSea } from '@render/terrain/stageTiles/geometry';
import {
  STAGE_TILE_RAM_CAP,
  decodeStageTiles,
  loadStageTiles,
  registeredCoreStageTileKits,
  stageTileKit,
  stageTileKitPending,
  stageTileRamBytes,
  type CoreStageMapJson,
  type StageTilesetJson,
} from '@render/terrain/stageTiles/registry';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { landmarkSpriteId } from '@render/terrain/stageTiles/stageTileOverlay';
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
const PINNED_HASHES = {
  tilesetPng: '53233395475d5adec4545dd40c31a8450d610d585ed1131d668ba310290e2066',
  tilesetJson: '2ade4682f67dfe25465d0f2dc13eb9a1496cc1c994d6ecf17ca953f1e8d606af',
  mapJson: '39ff8e637805c711d32b950b132554f46c79f39def1c058365f0bd1b7887fd1f',
  lmPng: '50f2d94dfd21abaa64f6bd44d951c456396724bca3c68a877552dd8d5d49bf50',
  lmManifest: 'ea73c19077d151e36457046abc34938feaeba1ae25493e76ba7c0914dd967896',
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

      vi.stubGlobal('location', { search: '?v8art=1' });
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
    it('stays off when ?v8art=1 is off and activates behind the flag once decoded', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await stageTileKitPending(SECTOR_ID);
      expect(getTerrainFieldForSector(SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

      vi.unstubAllGlobals();
      expect(stageTileKitPending(SECTOR_ID)).toBeNull();
      const offField = getTerrainFieldForSector(SECTOR_ID);
      expect(offField).toBeInstanceOf(Sector2OceanField);
      expect(offField).not.toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector2OceanField while suppressing legacy baked props', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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

          field.observeTimeline(SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
        }
      }

      // 2x2 whole-logical-px blit check crossing Seg 1 island + open sea
      field.reset(SECTOR_ID);
      field.observeTimeline(SECTOR_ID, 1, 0);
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
    it('agrees 100% at every live ground/sea enemy spawn & path point across multiple seeds and play styles', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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

// q3: re-pinned Core S1 hashes after calmer meadow, warm sculpted rocks, E-W cross features & asymmetric boss arena
const S1_PINNED_HASHES = {
  tilesetPng: '44961e008c17435b8932e7e2c7a9762481d35741c711ed86eccf77b731c456d5',
  tilesetJson: 'a395f933d4f1ab1f30f3a93030ddf2adc301f4ee097eff627c936ff9af549882',
  mapJson: 'b5bfdd97b95a66ac55278f167d8b807e33d159c5e2748c004f6ec924ff28faf5',
  lmPng: '6767028235375637e45b42fcd0cb0f5061d2d051728ee56a9ac7f18f5f6bbe79',
  lmManifest: 'c3dc43e63eaf4ee9eea93288e5cc35c1535d57500c32884e352d5c2163bc5e84',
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

      vi.stubGlobal('location', { search: '?v8art=1' });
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
    });
  });

  describe('runtime CoreStageTileField, query parity & legacy prop suppression', () => {
    it('stays off when ?v8art=1 is off and activates behind the flag once decoded', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await stageTileKitPending(S1_SECTOR_ID);
      expect(getTerrainFieldForSector(S1_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

      vi.unstubAllGlobals();
      expect(stageTileKitPending(S1_SECTOR_ID)).toBeNull();
      const offField = getTerrainFieldForSector(S1_SECTOR_ID);
      expect(offField).toBeInstanceOf(Sector1TerrainField);
      expect(offField).not.toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector1TerrainField while suppressing legacy canopies', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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

          field.observeTimeline(S1_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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
  const S3_PINNED_HASHES = {
    tilesetPng: '6730d391335d8d0a526cb463ea6266857a3ec2caa209ad97635b01a79f40b8a9',
    tilesetJson: '09ebf5ecfdab7210d37420bf3abbee6b4082a38d10e085aec4177e47ed8d3ff7',
    mapJson: '10686fa4b97f97dbeca076693a223bfa6880f355eedce090db3230a98e54e2d8',
    lmPng: 'f3c3b2e883746570e30200646c6981e71b1bea44b255c82b88bcd2a9ff95562a',
    lmManifest: '4bd6b1cfa120b5fa8c672c89a45bcddae66e7943c4dfda4d97bb14efa61b5a73',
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

    vi.stubGlobal('location', { search: '?v8art=1' });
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

  it('honours ?v8art=1 flag, keeps BiomeTerrainField query parity, suppresses legacy props, and has zero seam popping', async () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    await stageTileKitPending(S3_SECTOR_ID);
    expect(getTerrainFieldForSector(S3_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

    vi.unstubAllGlobals();
    expect(stageTileKitPending(S3_SECTOR_ID)).toBeNull();
    expect(getTerrainFieldForSector(S3_SECTOR_ID)).toBeInstanceOf(Sector3FoundryField);

    vi.stubGlobal('location', { search: '?v8art=1' });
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

    // Zero visible row popping across arbitrary elastic segment-length crossings + 2x2 blit check
    const profiles: readonly (readonly number[])[] = [
      [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
      [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
    ];
    for (const scrolls of profiles) {
      wrapped.reset(S3_SECTOR_ID);
      wrapped.observeTimeline(S3_SECTOR_ID, 0, scrolls[0]!);
      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        const minWy = Math.floor(scrollPx);
        const maxWy = minWy + PLAYFIELD_H - 1;
        const before: Uint8Array[] = [];
        for (let wy = minWy; wy <= maxWy; wy++) before.push(wrapped.rowCodesAt(wy).slice());
        wrapped.observeTimeline(S3_SECTOR_ID, seg, scrollPx);
        for (let wy = minWy; wy <= maxWy; wy++) {
          expect(wrapped.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
        }
      }
    }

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
    vi.stubGlobal('location', { search: '?v8art=1' });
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
const S4_PINNED_HASHES = {
  tilesetPng: '9b1dbee937f3d6b14eec32a97008e3a1b9ac27f9b32b3f2c7ab225e412f878db',
  tilesetJson: '5f3bbb6d16520b1e0541b137459aff13dec23e708b0f8aa11b932748f097d6a0',
  mapJson: '66b6e3cdf5bf7610e71ab3cc22d7af8e2f6e8b3fe41239bb6b6d632c6ff70edc',
  lmPng: '7fa431458f35cd2dad680143d3398fda23dbf1f515569e5c363d4cadc1ef0b87',
  lmManifest: '5d39eeb721fdff9303d548383ab2d404dc02acd019afb878e1b9fda6c13bb114',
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

      vi.stubGlobal('location', { search: '?v8art=1' });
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
    it('stays off when ?v8art=1 is off and activates behind the flag once decoded', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await stageTileKitPending(S4_SECTOR_ID);
      expect(getTerrainFieldForSector(S4_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

      vi.unstubAllGlobals();
      expect(stageTileKitPending(S4_SECTOR_ID)).toBeNull();
      const offField = getTerrainFieldForSector(S4_SECTOR_ID);
      expect(offField).toBeInstanceOf(Sector4DuneField);
      expect(offField).not.toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector4DuneField while suppressing legacy baked props', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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

          field.observeTimeline(S4_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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

// q2: re-pinned Core S5 hashes (Frozen Sea pack-ice floes, dark arctic weave, colliding pressure ridges, tabular/spire icebergs)
const S5_PINNED_HASHES = {
  tilesetPng: '0301ec2122b75656190e26d0f20f518f6bd1558dbcd732b424eae9d99317c0aa',
  tilesetJson: 'd9a69274421458b73b9126d808ff01179d4beef6d8708cf1c0c682770604c22b',
  mapJson: 'ce7ab39fe616c6d6454c0a7f28e6ff371d38f267debdc90146b95c146da8c23e',
  lmPng: '029054be8b7e5f72116c679025d8c42a098d108e6b23b1461d4da11bb5e97568',
  lmManifest: 'c1de7ab812749c4d874645a873266e4553740905bb304b329ebce73d26febc3e',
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

      vi.stubGlobal('location', { search: '?v8art=1' });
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
    });
  });

  describe('runtime CoreStageTileField, query parity & legacy prop suppression', () => {
    it('stays off when ?v8art=1 is off and activates behind the flag once decoded', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await stageTileKitPending(S5_SECTOR_ID);
      expect(getTerrainFieldForSector(S5_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

      vi.unstubAllGlobals();
      expect(stageTileKitPending(S5_SECTOR_ID)).toBeNull();
      const offField = getTerrainFieldForSector(S5_SECTOR_ID);
      expect(offField).toBeInstanceOf(Sector5ArcticField);
      expect(offField).not.toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector5ArcticField while suppressing legacy baked props', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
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

          field.observeTimeline(S5_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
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
    it('agrees 100% at every live ground enemy & Cryo-Carrier tread point across multiple seeds and play styles', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      const data = (await loadStageTiles(S5_SECTOR_ID))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S5_SECTOR_ID);

      const runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
        { seed: 7, style: 'baseline' },
        { seed: 20260301, style: 'baseline' },
        { seed: 9091, style: 'mastered' },
        { seed: 5050, style: 'mastered' },
      ];

      let totalChecked = 0;
      let totalTreads = 0;
      for (const run of runs) {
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
      }
      expect(totalChecked).toBeGreaterThan(2_000);
      expect(totalTreads).toBeGreaterThan(500);
    });

    it('agrees 100% across synthetic segment-length combinations on central sea spine & ground spawn corridors', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
  tilesetPng: '712ac356b76dc9a10cb6c6d31ca2250bc83ace8e0d0f52fb838048a65d1ec105',
  tilesetJson: 'd8d20a278ea74574ef22ec09b6c3ed313cea30d7d52ffdd05fe392507ebf0c1a',
  mapJson: '1c6475adead900f139b5d1e73c25251ff751edd69aa737e83ea81be6090b4709',
  lmPng: '89d01a95c556b0fc7b74f7a74be36f5a454876b49dff9be39782d2103aca94a4',
  lmManifest: 'aebb29d6ed42caf199ac7ef8907b63b91817ae25fd3f22fefd0ad87b1f33dc0b',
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

      vi.stubGlobal('location', { search: '?v8art=1' });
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
    it('stays off when ?v8art=1 is off and activates behind the flag once decoded', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      await stageTileKitPending(S6_SECTOR_ID);
      expect(getTerrainFieldForSector(S6_SECTOR_ID)).toBeInstanceOf(CoreStageTileField);

      vi.unstubAllGlobals();
      expect(stageTileKitPending(S6_SECTOR_ID)).toBeNull();
      const offField = getTerrainFieldForSector(S6_SECTOR_ID);
      expect(offField).toBeInstanceOf(Sector6SkyField);
      expect(offField).not.toBeInstanceOf(CoreStageTileField);
    });

    it('keeps BiomeTerrainField query API 100% identical to analytic Sector6SkyField while suppressing legacy props', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
      vi.stubGlobal('location', { search: '?v8art=1' });
      const data = (await loadStageTiles(S6_SECTOR_ID))!;
      const field = new CoreStageTileField(new Sector6SkyField(S6_SECTOR_ID), data);
      const allowed = new Set(Array.from(data.palette32.slice(1)));
      const theme = biomeForSector(S6_SECTOR_ID);

      const profiles: readonly (readonly number[])[] = [
        [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
        [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
        [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250],
      ];
      for (const scrolls of profiles) {
        field.reset(S6_SECTOR_ID);
        field.observeTimeline(S6_SECTOR_ID, 0, scrolls[0]!);
        for (let seg = 1; seg <= 7; seg++) {
          const scrollPx = scrolls[seg]!;
          const minWy = Math.floor(scrollPx);
          const maxWy = minWy + PLAYFIELD_H - 1;
          const before: Uint8Array[] = [];
          for (let wy = minWy; wy <= maxWy; wy++) before.push(field.rowCodesAt(wy).slice());

          field.observeTimeline(S6_SECTOR_ID, seg, scrollPx);
          for (let wy = minWy; wy <= maxWy; wy++) {
            expect(field.rowCodesAt(wy), `visible row wy=${wy} popped on seg ${seg} seam`).toEqual(before[wy - minWy]);
          }
        }
      }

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
    it('agrees 100% at every live ground enemy spawn & path point across multiple seeds and play styles', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
      const data = (await loadStageTiles(S6_SECTOR_ID))!;
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(S6_SECTOR_ID);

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
      }
      expect(totalChecked).toBeGreaterThan(2_000);
    });

    it('agrees 100% across synthetic segment-length combinations on deck & cloud_abyss corridors', async () => {
      vi.stubGlobal('location', { search: '?v8art=1' });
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
