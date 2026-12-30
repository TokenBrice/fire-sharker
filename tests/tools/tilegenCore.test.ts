// Unit tests for the Core sector stage-pipeline front end (`tools/tilegen/stage/core.mjs`, task b1).
// Verifies deterministic regeneration of Core S2 (PNG pixels, JSON bytes), chunk-join seam cleanliness (loopable filler
// top/bottom join & non-loop island chunk open-sea seam boundaries), and 100% checkPoint agreement.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAP_COLS, SPECIAL_BASE, SEA_ZONE } from '@render/terrain/stageTiles/geometry';
import { pngPixelsEqual } from '../../tools/gfx/png.mjs';
import { assembleCoreStage, installTsHooks, type CoreStageConfigModule } from '../../tools/tilegen/stage/core.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const CODE_DEEP = SPECIAL_BASE + SEA_ZONE.DEEP;

describe('tools/tilegen/stage/core (Core analytic-field front end)', () => {
  it('regenerates core_s2 pixel- and JSON-identically to the committed tileset and chunk map', { timeout: 60_000 }, async () => {
    installTsHooks(ROOT);
    const url = pathToFileURL(resolve(ROOT, 'tools/tilegen/stage/configs/core_s2.mjs')).href;
    const mod = (await import(/* @vite-ignore */ url)) as CoreStageConfigModule;
    const { files, stats } = assembleCoreStage(ROOT, mod);
    expect((stats.agreement as { centreWaterSolid: number }).centreWaterSolid).toBe(1);
    for (const [rel, bytes] of Object.entries(files)) {
      const disk = readFileSync(resolve(ROOT, rel));
      if (rel.endsWith('.png')) expect(pngPixelsEqual(disk, Buffer.from(bytes)), rel).toEqual({ equal: true });
      else expect(Buffer.compare(disk, bytes), rel).toBe(0);
    }
  });

  it('keeps chunk join boundaries clean (pure open deep ocean along non-loop island chunk & loop wrap seams)', () => {
    const tileset = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/core_s2/tileset.json'), 'utf8')) as { tiles: string };
    const map = JSON.parse(readFileSync(resolve(ROOT, 'assets/maps/core_s2.json'), 'utf8')) as {
      chunks: Record<string, { rows: number; loop: boolean; cells: string }>;
    };
    const tiles = Uint8Array.from(Buffer.from(tileset.tiles, 'base64'));
    const rowLine = (cells: Uint16Array, row: number, ly: number): number[] => {
      const out: number[] = [];
      for (let i = 0; i < MAP_COLS; i++) {
        const tid = cells[row * MAP_COLS + i]!;
        for (let lx = 0; lx < 16; lx++) out.push(tiles[tid * 256 + ly * 16 + lx]!);
      }
      return out;
    };

    for (const [id, ch] of Object.entries(map.chunks)) {
      const cs = Uint8Array.from(Buffer.from(ch.cells, 'base64'));
      const cells = new Uint16Array(cs.buffer, cs.byteOffset, cs.byteLength >> 1);
      // Southmost pixel row (row 0, ly=15) and northmost pixel row (row rows-1, ly=0) must be pure CODE_DEEP
      // so runtime chunk stitching at any arbitrary transitionWorldY produces zero visible joins.
      const south = rowLine(cells, 0, 15);
      const north = rowLine(cells, ch.rows - 1, 0);
      expect(south.every((c) => c === CODE_DEEP), `${id} south seam`).toBe(true);
      expect(north.every((c) => c === CODE_DEEP), `${id} north seam`).toBe(true);
    }
  });
});
