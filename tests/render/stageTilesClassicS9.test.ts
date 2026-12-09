// v0.8 Classic Stage 9 "Glacier Pipe" stage tiles (task w9): checks on the committed tileset + visual map from
// tools/tilegen/stage/configs/classic_s9.mjs that the shared stageTiles.test.ts does not cover: the pipeline network is
// drawn as continuous runs along the semantic pipeline cells, the chasm bands are the stage's dark mass while the snow
// stays a bright calm field, and the aqua player shot and magenta bullet keep a colour distance from every terrain
// colour that covers a real share of the stage. Never runs the generator (`build.mjs classic_s9 --check` does).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { MAP_COLS, locatePixel } from '@render/terrain/stageTiles/geometry';

const ROOT = new URL('../../', import.meta.url);
const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, ROOT), 'utf8')) as T;
const tileset = json<{ colors: string[]; tiles: string; waterCodes: [number, number] }>('assets/tiles/classic_s9/tileset.json');
const map = json<{ cells: string; rows: number }>('assets/maps/classic_s9.json');
const palette = json<{ water: string[]; ice: string[]; ground: string[]; pipeline: string[]; snowfx: string[]; pipecap: string[] }>('assets/palettes/classic_s9.json');
const tiles = Uint8Array.from(Buffer.from(tileset.tiles, 'base64'));
const cellsRaw = Uint8Array.from(Buffer.from(map.cells, 'base64'));
const cells = new Uint16Array(cellsRaw.buffer, 0, cellsRaw.length >> 1);
const SEM = CLASSIC_TILEMAPS.classic_s9;
const kind = (r: number, c: number): number => (r < 0 || r >= SEM.rows || c < 0 || c >= 20 ? -1 : Number(SEM.tiles[r * SEM.cols + c]) & 0x7f);
const COL_W = 270 / 20;
const PIPE = 24, CHASM = 20, SHEET = 13;

const codeAt = (x: number, worldY: number): number => {
  const { row, col, lx, ly } = locatePixel(x, worldY);
  return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
};
const hexOf = (code: number): string => tileset.colors[code - 1]!;
// codes follow the config's palette order: water, ice, ground, pipeline
const pipelineCodes = new Set(palette.pipeline.map((_, i) => 2 + palette.water.length + palette.ice.length + palette.ground.length + i));
// f4: the capped pipe top tones (palette order ..., pipeline, snowfx, pipecap)
for (let i = 0; i < palette.pipecap.length; i++) pipelineCodes.add(2 + palette.water.length + palette.ice.length + palette.ground.length + palette.pipeline.length + palette.snowfx.length + i);
const isPipelineCode = (c: number): boolean => pipelineCodes.has(c) || c === 1; // pipe/steel ramps or the dark outline
const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const value = (h: string): number => Math.max(...rgb(h));
function oklab(h: string): [number, number, number] {
  const [r, g, b] = rgb(h).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const dE = (a: string, b: string): number => { const p = oklab(a), q = oklab(b); return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** Pipeline cells inside a fully-pipeline 4 x 4 window are concrete pads (the config's PAD rule). */
const pad = (r0: number, c0: number): boolean => {
  for (let r = r0 - 3; r <= r0; r++) for (let c = c0 - 3; c <= c0; c++) {
    let full = true;
    for (let y = r; y < r + 4 && full; y++) for (let x = c; x < c + 4 && full; x++) full = kind(y, x) === PIPE;
    if (full) return true;
  }
  return false;
};
const pipeCell = (r: number, c: number): boolean => kind(r, c) === PIPE && !pad(r, c);
const centre = (r: number, c: number): [number, number] => [(c + 0.5) * COL_W, r * 16 + 8];

describe('classic_s9 stage tiles (Glacier Pipe)', () => {
  it('has no water anywhere (the semantic grid has none) and fits the RAM budget tile count', () => {
    const [w0, w1] = tileset.waterCodes;
    for (const c of tiles) expect(c >= w0 && c <= w1).toBe(false);
    for (const c of tiles) expect(c).toBeLessThan(200);
    expect(tiles.length / 256).toBeLessThanOrEqual(1700);
  });

  it('draws a pipe at every thin pipeline cell centre and continuously between neighbours along long runs', () => {
    let centres = 0, onPipe = 0, mids = 0, midOnPipe = 0;
    for (let r = 0; r < SEM.rows; r++) for (let c = 0; c < 20; c++) {
      if (!pipeCell(r, c)) continue;
      centres++;
      const [x, y] = centre(r, c);
      if (isPipelineCode(codeAt(Math.floor(x), y))) onPipe++;
      // long horizontal / vertical runs: the midpoint to the next cell is pipe too
      const runH = [0, 1, 2, 3, 4].every((k) => pipeCell(r, c + k));
      const runV = [0, 1, 2, 3, 4].every((k) => pipeCell(r + k, c));
      for (const [ok, x2, y2] of [[runH, x + COL_W / 2, y], [runV, x, y + 8]] as const) {
        if (!ok) continue;
        mids++;
        if (isPipelineCode(codeAt(Math.floor(x2), y2))) midOnPipe++;
      }
    }
    expect(centres).toBeGreaterThan(200);
    expect(onPipe / centres).toBeGreaterThanOrEqual(0.97);
    expect(mids).toBeGreaterThan(50);
    expect(midOnPipe / mids).toBeGreaterThanOrEqual(0.97);
  });

  it('keeps pipe colours off the open snow (no stray pipeline pixels away from pipeline cells)', () => {
    let stray = 0, total = 0;
    for (let r = 2; r < SEM.rows - 2; r++) for (let c = 1; c < 19; c++) {
      let near = false;
      for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) near ||= kind(y, x) === PIPE;
      if (near) continue;
      const [x, y] = centre(r, c);
      total++;
      if (pipelineCodes.has(codeAt(Math.floor(x), y))) stray++;
    }
    // landmarks are sprites, not tiles: only the pipe painter could put these codes on open ground
    expect(stray / total).toBeLessThan(0.002);
  });

  it('reads the big chasm bands as the dark gorges and the ice sheet as a bright calm field', () => {
    let gorge = 0, gorgeDark = 0, gorgeDarkOrFace = 0, sheet = 0, sheetBright = 0;
    const face = new Set([...palette.ice.slice(6), ...palette.snowfx.slice(0, 2)].map((h) => h.toLowerCase()));
    for (let r = 0; r < SEM.rows; r++) for (let c = 0; c < 20; c++) {
      const k = kind(r, c);
      const [x, y] = centre(r, c);
      const v = value(hexOf(codeAt(Math.floor(x), y)));
      // band interiors: chasm cells with chasm on all four sides
      if (k === CHASM && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dr, dc]) => kind(r + dr!, c + dc!) === CHASM)) { gorge++; if (v < 0.6) gorgeDark++; if (v < 0.6 || face.has(hexOf(codeAt(Math.floor(x), y)))) gorgeDarkOrFace++; }
      // open ice sheet: sheet cells with sheet all round
      let open = k === SHEET;
      for (let yy = r - 1; yy <= r + 1 && open; yy++) for (let xx = c - 1; xx <= c + 1 && open; xx++) open = kind(yy, xx) === SHEET;
      if (open) { sheet++; if (v > 0.75) sheetBright++; }
    }
    expect(gorge).toBeGreaterThan(200);
    // f4: the north/west rims are lit, bevelled ice-cliff faces (bare-ice ramp + rim) that cover some centres of the
    // 3-cell bands; everything else in a band interior is the dark void
    expect(gorgeDark / gorge).toBeGreaterThanOrEqual(0.85);
    expect(gorgeDarkOrFace / gorge).toBeGreaterThanOrEqual(0.93);
    expect(sheet).toBeGreaterThan(1000);
    expect(sheetBright / sheet).toBeGreaterThanOrEqual(0.7);
  });

  it('aqua player shots and magenta bullets keep their colour distance from every common terrain colour', () => {
    const SHOT = '#08e8dc'; // v8Fx SPREAD_BODY
    const BULLET = '#d41ae8'; // enemy bullet body (palette.ts outerGlow)
    const area = new Map<number, number>();
    for (const id of cells) for (let q = 0; q < 256; q++) { const c = tiles[id * 256 + q]!; area.set(c, (area.get(c) ?? 0) + 1); }
    const total = cells.length * 256;
    for (const [code, n] of area) {
      if (n / total < 0.005) continue;
      const h = hexOf(code);
      expect(dE(SHOT, h), `shot vs ${h}`).toBeGreaterThanOrEqual(12);
      expect(dE(BULLET, h), `bullet vs ${h}`).toBeGreaterThanOrEqual(25);
    }
  });
});
