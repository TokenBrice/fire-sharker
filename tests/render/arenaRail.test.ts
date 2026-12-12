import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { paintC4 } from '@render/terrain/stageTiles/arenas/c4';
import { paintC6 } from '@render/terrain/stageTiles/arenas/c6';
import { MAP_COLS, SPECIAL_BASE, SPECIAL_COUNT, TILE } from '@render/terrain/stageTiles/geometry';
import { decodeStageTiles, stageTileKit } from '@render/terrain/stageTiles/registry';
import { composeStageRow } from '@render/terrain/stageTiles/stageTileField';

const WIDTH = MAP_COLS * TILE;
const LOOP = 768;

// Supply the same south-to-north scanlines the field reads from the last
// authored tile row, without depending on the arena dispatch or row cache.
function arena(stage: 'classic_s4' | 'classic_s6', paint: typeof paintC4) {
  const data = decodeStageTiles(stageTileKit(stage)!, {
    tileset: JSON.parse(readFileSync(`assets/tiles/${stage}/tileset.json`, 'utf8')),
    map: JSON.parse(readFileSync(`assets/maps/${stage}.json`, 'utf8')),
  });
  const terminal = new Uint8Array(WIDTH * TILE);
  composeStageRow(data, data.rows - 1, terminal);
  return (y: number) => {
    const start = (TILE - 1 - (y & 15)) * WIDTH;
    const row = terminal.slice(start, start + WIDTH);
    if (y >= 0) paint(row, y);
    return row;
  };
}

const rail = arena('classic_s4', paintC4);
const dunes = arena('classic_s6', paintC6);

describe('Classic rail yard and dune arena rows', () => {
  for (const [name, sample] of [['rail yard', rail], ['dunes', dunes]] as const) {
    it(`${name} uses legal palette codes and varies over a full 768 px loop`, () => {
      const band = Buffer.alloc(LOOP * WIDTH);
      for (let y = 0; y < LOOP; y++) {
        const row = sample(y);
        const valid = row.every(c => (c > 0 && c <= 48)
          || (sample === rail && c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT));
        expect(valid, `palette at y=${y}`).toBe(true);
        band.set(sample(y + LOOP), y * WIDTH);
      }
      // Read backwards across the wrap to exercise random-access sampling.
      for (let y = LOOP - 1; y >= 0; y--) {
        const expected = band.subarray(y * WIDTH, (y + 1) * WIDTH);
        expect(expected.equals(sample(y + 2 * LOOP)), `repeat at y=${y}`).toBe(true);
      }
      for (const period of [16, 192, 256, 384]) {
        expect(band.subarray(period * WIDTH).equals(band.subarray(0, -period * WIDTH))).toBe(false);
      }
    });
  }

  it('continues the three approach gauges and merges the diagonal into the west main', () => {
    const pair = (y: number, x: number) => [rail(y)[x - 4], rail(y)[x + 4]];
    for (const x of [44, 68, 115]) {
      expect(pair(-8, x)).toEqual([45, 45]); // last sleeper before the service road
      expect(pair(0, x)).toEqual(pair(-8, x));
    }
    expect(pair(56, 91)).toEqual([45, 45]);
    expect(pair(112, 68)).toEqual([45, 45]);
    for (const y of [192, 300, 767, 768, 1200]) {
      const row = rail(y);
      expect(row.subarray(1, 24).some(c => c >= SPECIAL_BASE)).toBe(true);
      expect(row.subarray(248, 271).some(c => c >= SPECIAL_BASE)).toBe(true);
      expect(row.subarray(100, 172).every(c => c >= 40 && c <= 43)).toBe(true);
    }
  });

  it('carries the maze walls into staggered caps and keeps the flats clear between hangars', () => {
    for (const [x, end] of [[40, 28], [120, 52]] as const) {
      expect(dunes(-1)[x]).toBe(44);
      expect(dunes(0)[x]).toBe(44);
      expect(dunes(end - 1)[x]).toBe(44);
      expect(dunes(end + 12)[x]).toBeLessThan(10);
    }
    expect(dunes(155).subarray(1, 50)).toContain(35);
    expect(dunes(529).subarray(206, 270)).toContain(35);
    for (let y = 64; y < LOOP; y++) {
      expect(dunes(y).subarray(90, 182).every(c => (c >= 4 && c <= 9) || (c >= 39 && c <= 41))).toBe(true);
    }
  });
});
