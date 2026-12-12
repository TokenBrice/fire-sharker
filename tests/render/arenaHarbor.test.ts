import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { paintC2 } from '@render/terrain/stageTiles/arenas/c2';
import { paintC5 } from '@render/terrain/stageTiles/arenas/c5';
import { MAP_COLS, SEA_ZONE, SPECIAL_BASE, TILE } from '@render/terrain/stageTiles/geometry';
import { decodeStageTiles, stageTileKit } from '@render/terrain/stageTiles/registry';
import { composeStageRow } from '@render/terrain/stageTiles/stageTileField';

const W = MAP_COLS * TILE;
const PERIOD = 768;

function arena(stage: string, paint: typeof paintC2) {
  const data = decodeStageTiles(stageTileKit(stage)!, {
    tileset: JSON.parse(readFileSync(`assets/tiles/${stage}/tileset.json`, 'utf8')),
    map: JSON.parse(readFileSync(`assets/maps/${stage}.json`, 'utf8')),
  });
  const tile = new Uint8Array(W * TILE);
  composeStageRow(data, data.rows - 1, tile);
  function terminal(y: number) {
    const start = (TILE - 1 - (y & 15)) * W;
    return tile.slice(start, start + W);
  }
  function sample(y: number) {
    const row = terminal(y);
    paint(row, y);
    return row;
  }
  return { sample, terminal, paletteSize: data.palette32.length - 1 };
}

const harbor = arena('classic_s2', paintC2);
const airfield = arena('classic_s5', paintC5);

describe('Classic boss approaches', () => {
  it('continues the harbor canal and meadow, and paves over the last bunker roofs', () => {
    expect(harbor.sample(0)).toEqual(harbor.terminal(0));
    expect(harbor.sample(24)).toContain(21);
    expect(airfield.terminal(0)).toContain(36);
    expect(new Set(airfield.sample(0))).toEqual(new Set([41, 42]));
    expect(airfield.sample(32)[136]).toBe(40);
  });

  for (const [name, field] of [['harbor', harbor], ['airfield', airfield]] as const) {
    it(`keeps the ${name} in palette and repeats a full two-screen pass after the approach`, () => {
      const codes = new Set<number>();
      const loopCodes = new Set<number>();
      const rows = new Set<string>();
      for (let y = 0; y < PERIOD + 96; y++) {
        const line = field.sample(y);
        for (const c of line) codes.add(c);
        if (y < 96) continue;
        for (const c of line) loopCodes.add(c);
        rows.add(Buffer.from(line).toString('base64'));
        const repeat = field.sample(y + PERIOD);
        expect(line.every((c, x) => c === repeat[x])).toBe(true);
      }
      expect(rows.size).toBeGreaterThan(480);
      if (field === harbor) {
        // Avoid the low-contrast greys, rust and bright crest codes beyond the approach.
        for (const c of [24, 33, 34, 200, 220]) expect(loopCodes.has(c)).toBe(false);
      }
      for (const c of codes) {
        if (field === harbor && c >= SPECIAL_BASE) {
          expect([200, 203, 204, 220]).toContain(c);
          continue;
        }
        expect(c).toBeGreaterThan(0);
        expect(c).toBeLessThanOrEqual(field.paletteSize);
      }
    });
  }

  it('keeps the rail trenches and runway edge stripes continuous when the loop wraps', () => {
    for (const y of [PERIOD - 1, PERIOD, PERIOD + 1]) {
      const crane = harbor.sample(y);
      const runway = airfield.sample(y);
      expect(crane[51]).toBe(29);
      expect(crane[211]).toBe(29);
      expect([28, 41]).toContain(runway[71]);
      expect([28, 41]).toContain(runway[200]);
    }
  });

  it('casts the diagonal truss across two anchored rails and retains animated water and canopy', () => {
    const open = harbor.sample(120);
    expect(open[12]).toBe(SPECIAL_BASE + SEA_ZONE.SHELF_SH);
    expect(open[55]).toBe(32);
    expect(open[215]).toBe(32);
    expect(open[260]).toBeLessThanOrEqual(22);
    for (let x = 100; x < 180; x++) expect([29, 30]).toContain(harbor.sample(200 - (x >> 2))[x]);
  });

  it('alternates taxiways and keeps camo and sand outside the runway', () => {
    expect(airfield.sample(256)[260]).toBe(41);
    expect(airfield.sample(596)[10]).toBe(41);
    expect(airfield.sample(104).subarray(0, 24)).toContain(44);
    expect(airfield.sample(380).subarray(24, 68)).toContain(21);
    for (let y = 32; y < PERIOD + 32; y++) {
      expect(airfield.sample(y).subarray(100, 172).every(c => c === 28 || (c >= 39 && c <= 41))).toBe(true);
    }
  });
});
