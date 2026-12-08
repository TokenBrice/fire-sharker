// v0.8 Phase 1 pilot (plan §5.3): committed Classic Stage 2 tileset + visual map from tools/tilegen.
// Tests never run the generator: they check the committed assets and the runtime blit.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RENDER_W } from '@content/display';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { biomeForSector } from '@render/biomes';
import { isInForbiddenBulletBand } from '@render/palette';
import { getTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
import { AuthoredTileTerrainField } from '@render/terrain/authoredTileField';
import {
  LATTICE_COLS,
  cellCorners,
  isWaterMaterial,
  locatePixel,
  topMaterialAt,
} from '@render/terrain/pilotS2/geometry';
import { PilotS2TileField, pilotS2Data, pilotS2TilesetRgbaBytes } from '@render/terrain/pilotS2/pilotS2Field';
import { decodePng } from '../../tools/gfx/png.mjs';
import tileset from '../../assets/tiles/pilot-g/classic_s2.json';
import visualMap from '../../assets/maps/pilot/classic_s2.json';
import palette from '../../assets/palettes/classic_s2.json';

const ROOT = new URL('../../', import.meta.url);
const sha = (p: string): string => createHash('sha256').update(readFileSync(new URL(p, ROOT))).digest('hex');
const b64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'));
const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

const SEM = CLASSIC_TILEMAPS.classic_s2;
const semKind = (r: number, c: number): number => Number(SEM.tiles[r * SEM.cols + c]) & 0x7f;
const semIsWater = (k: number): boolean => k === 0 || k === 1;
const COL_W = 270 / 20;

describe('pilot S2 tileset asset', () => {
  it('committed assets match their pinned hashes (regenerate with `node tools/tilegen/tilegen.mjs`)', () => {
    expect(sha('assets/tiles/pilot-g/classic_s2.png')).toBe('32547d5d4cbcd5030122d87c07b999747e3fb1a4f0831e551a6acefee8053113');
    expect(sha('assets/tiles/pilot-g/classic_s2.json')).toBe('2e45c4e1a79e713fdb30dcf57b3a2395b3cc046dae9831d88c47d33c10a6b221');
    expect(sha('assets/maps/pilot/classic_s2.json')).toBe('28cad24224227d3d8ea77b38d431b1c2fb140ffed0185cbafa3dce25c1e474a1');
  });

  it('uses only the classic_s2 pilot palette and stays out of the enemy-bullet hue band', () => {
    const allowed = [palette.shared.black, ...palette.sea, ...palette.vegetation, ...palette.ground].map((c) => c.toLowerCase());
    expect(tileset.colors.map((c) => c.toLowerCase().slice(0, 7))).toEqual(allowed);
    for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
  });

  it('PNG sheet is the exact render of the JSON tile codes', () => {
    const img = decodePng(readFileSync(new URL('assets/tiles/pilot-g/classic_s2.png', ROOT)));
    const tiles = b64(tileset.tiles);
    const { motif, shadow, shadowAlpha } = tileset.codes;
    for (let id = 0; id < tileset.tileCount; id++) {
      for (let q = 0; q < 64; q++) {
        const x = (id % tileset.sheetCols) * 8 + (q & 7);
        const y = Math.floor(id / tileset.sheetCols) * 8 + (q >> 3);
        const o = (y * img.width + x) * 4;
        const code = tiles[id * 64 + q]!;
        const px = [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]];
        if (code === 0 || code === motif) expect(px[3]).toBe(0);
        else if (code === shadow) expect(px).toEqual([...hexRgb(palette.shared.black), shadowAlpha]);
        else expect(px).toEqual([...hexRgb(tileset.colors[code - 1]!), 255]);
      }
    }
  });

  it('no tile is more than 10% checkerboard-dithered pixels', () => {
    const tiles = b64(tileset.tiles);
    let worst = 0;
    for (let id = 0; id < tileset.tileCount; id++) {
      const t = (x: number, y: number): number => tiles[id * 64 + y * 8 + x]!;
      let dithered = 0;
      for (let y = 1; y < 7; y++) {
        for (let x = 1; x < 7; x++) {
          const p = t(x, y);
          const n = t(x - 1, y);
          if (p === 0 || n === p || t(x + 1, y) !== n || t(x, y - 1) !== n || t(x, y + 1) !== n) continue;
          if (t(x - 1, y - 1) === p && t(x + 1, y + 1) === p && t(x - 1, y + 1) === p && t(x + 1, y - 1) === p) dithered++;
        }
      }
      worst = Math.max(worst, dithered / 64);
    }
    expect(worst).toBeLessThanOrEqual(0.1);
  });

  it('decoded tileset fits the 2 MB RAM budget', () => {
    expect(pilotS2TilesetRgbaBytes()).toBeLessThanOrEqual(2 * 1024 * 1024);
  });

  it('manifest sprites follow schema v1 and include the 4 landmark placeholders', () => {
    expect(tileset.version).toBe(1);
    const ids = tileset.sprites.map((s) => s.id).sort();
    expect(ids).toEqual(['v8_landmark_bunker', 'v8_landmark_hangar', 'v8_landmark_pier', 'v8_landmark_radar']);
    for (const s of tileset.sprites) {
      expect(s.pixelScale).toBe(1);
      expect(s.layer).toBe('L0_Terrain');
      expect(b64(tileset.landmarkPixels[s.id as keyof typeof tileset.landmarkPixels]).length).toBe(s.w * s.h);
    }
  });
});

describe('pilot S2 visual map vs semantic grid', () => {
  const lattice = b64(visualMap.lattice);
  const latRows = lattice.length / LATTICE_COLS;
  const lat = (i: number, j: number): number =>
    lattice[Math.max(0, Math.min(latRows - 1, j + 1)) * LATTICE_COLS + Math.max(0, Math.min(LATTICE_COLS - 1, i))]!;
  const topAt = (x: number, worldY: number): number => {
    const { i, j, lx, ly } = locatePixel(x, worldY);
    return topMaterialAt(cellCorners(lat, i, j), i, j, lx, ly, visualMap.cellRows);
  };

  it('every semantic cell centre keeps its water/solid class (100%)', () => {
    expect(SEM.rows * 2 + 1).toBe(visualMap.cellRows);
    const bad: string[] = [];
    for (let r = 0; r < SEM.rows; r++) {
      for (let c = 0; c < SEM.cols; c++) {
        const water = isWaterMaterial(topAt((c + 0.5) * COL_W, r * 16 + 8));
        if (water !== semIsWater(semKind(r, c))) bad.push(`${r},${c}`);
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
        if (isWaterMaterial(topAt(x, y)) === semIsWater(semKind(y >> 4, Math.min(19, Math.floor(x / COL_W))))) agree++;
      }
    }
    expect(agree / total).toBeGreaterThanOrEqual(0.9);
  });

  it('places 8-12 landmarks of >= 3 types on compatible cells, about one per 1-1.5 screens', () => {
    const lms = visualMap.landmarks;
    expect(lms.length).toBeGreaterThanOrEqual(8);
    expect(lms.length).toBeLessThanOrEqual(12);
    expect(new Set(lms.map((l) => l.id)).size).toBeGreaterThanOrEqual(3);
    for (const l of lms) {
      // centre (bunker/hangar/radar) or landward end (pier) sits on semantic land
      const cy = l.id === 'v8_landmark_pier' ? l.y - 2 : l.y - l.h / 2;
      const k = semKind(Math.floor(cy / 16), Math.floor((l.x + l.w / 2) / COL_W));
      expect(semIsWater(k), l.id).toBe(false);
    }
    // Gaps over 1.5 screens only where the stretch between is open sea with no land to build on.
    for (let n = 1; n < lms.length; n++) {
      const a = lms[n - 1]!.y;
      const b = lms[n]!.y;
      expect(b - a).toBeGreaterThan(200);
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
});

describe('pilot S2 runtime field', () => {
  it('is not used when ?v8art=1 is off', () => {
    const field = getTerrainFieldForSector('classic_s2', SEM);
    expect(field).toBeInstanceOf(AuthoredTileTerrainField);
    expect(field).not.toBeInstanceOf(PilotS2TileField);
  });

  it('blits palette colours as 2x2 blocks on whole logical px', () => {
    const field = new PilotS2TileField('classic_s2', SEM);
    const data = pilotS2Data();
    const allowed = new Set(Array.from(data.palette32.slice(1)));
    const h = 160;
    const out = new Uint8ClampedArray(RENDER_W * h * 4);
    // worldRow2x 3200..3359 crosses the coast north of the forest
    field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 3200, maxWorldRow2x: 3200 + h - 1, theme: biomeForSector('classic_s2') });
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
