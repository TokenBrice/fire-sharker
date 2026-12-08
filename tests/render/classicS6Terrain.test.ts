// v0.8 wave 3 (w6): Classic Stage 6 "Dunes Maze" tile terrain specifics, on top of the generic stage-kit checks in
// stageTiles.test.ts. The committed tileset/map come from `node tools/tilegen/stage/build.mjs classic_s6` (config
// tools/tilegen/stage/configs/classic_s6.mjs, rampart painter tools/artgen/stages/classic_s6_walls.mjs); tests never
// run the generator.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { MAP_COLS, locatePixel } from '@render/terrain/stageTiles/geometry';

const ROOT = new URL('../../', import.meta.url);
const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, ROOT), 'utf8')) as T;
interface Palette { shared: { black: string }; sand: string[]; ground: string[]; oasis: string[]; walls: string[]; well: string[] }
const pal = json<Palette>('assets/palettes/classic_s6.json');
const tileset = json<{ colors: string[]; tiles: string; waterCodes: [number, number] }>('assets/tiles/classic_s6/tileset.json');
const map = json<{ cells: string }>('assets/maps/classic_s6.json');
const tiles = Uint8Array.from(Buffer.from(tileset.tiles, 'base64'));
const cellBytes = Uint8Array.from(Buffer.from(map.cells, 'base64'));
const cells = new Uint16Array(cellBytes.buffer, 0, cellBytes.length >> 1);
const SEM = CLASSIC_TILEMAPS.classic_s6;
const COL_W = 270 / 20;
const K_WALL = 16;

// codes: 1 black, then sand (12), ground (10), oasis (11), walls (13), well (1)
const code = (ramp: keyof Omit<Palette, 'shared'>, i: number): number => {
  const order = ['sand', 'ground', 'oasis', 'walls', 'well'] as const;
  let c = 2;
  for (const r of order) { if (r === ramp) return c + i; c += pal[r].length; }
  throw new Error(ramp);
};
const WALLS = new Set(pal.walls.map((_, i) => code('walls', i)));
// court floor: reg R0-R2, wadi W0-W2 and the oxide marking paint
const COURT = new Set([0, 1, 2, 4, 5, 6].map((i) => code('ground', i)));
const codeAt = (x: number, worldY: number): number => {
  const { row, col, lx, ly } = locatePixel(x, worldY);
  return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
};
const kindAt = (r: number, c: number): number => Number(SEM.tiles[r * SEM.cols + c]) & 0x7f;

const lab = (hex: string): [number, number, number] => {
  const lin = (v: number): number => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};
const dE = (a: string, b: string): number => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));

describe('classic_s6 dunes maze terrain', () => {
  it('stays within 48 authored terrain colours and never uses the reserved well (water) code', () => {
    expect(tileset.colors.length).toBeLessThanOrEqual(48);
    const well = code('well', 0);
    expect(tileset.waterCodes).toEqual([well, well]);
    expect(tiles.includes(well)).toBe(false);
  });

  it('draws the ramparts where the semantic grid has walls, and open ground where it has desert', () => {
    let wallBuilt = 0, wallTotal = 0, desertBuilt = 0, desertTotal = 0;
    for (let r = 0; r < SEM.rows; r++) {
      for (let c = 0; c < SEM.cols; c++) {
        const v = codeAt((c + 0.5) * COL_W, r * 16 + 8);
        if (kindAt(r, c) === K_WALL) { wallTotal++; if (WALLS.has(v) || COURT.has(v)) wallBuilt++; }
        else { desertTotal++; if (WALLS.has(v)) desertBuilt++; }
      }
    }
    expect(wallBuilt / wallTotal).toBeGreaterThanOrEqual(0.85);
    expect(desertBuilt / desertTotal).toBeLessThanOrEqual(0.05);
  });

  it('keeps magenta enemy bullets and aqua player shots far from every sand, ground and wall colour', () => {
    const terrain = [...pal.sand, ...pal.ground, ...pal.walls];
    for (const bullet of ['#d41ae8', '#ff38d4']) for (const t of terrain) expect(dE(bullet, t), `${bullet} on ${t}`).toBeGreaterThan(60);
    for (const t of terrain) expect(dE('#08e8dc', t), `shot on ${t}`).toBeGreaterThan(40);
  });
});
