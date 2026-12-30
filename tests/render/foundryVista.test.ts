import { describe, expect, it } from 'vitest';
import { RENDER_H, RENDER_W } from '@content/display';
import { biomeForSector } from '@render/biomes';
import { PLAYFIELD_H, PLAYFIELD_W } from '@render/palette';
import { S3_RAIL_TRACK_CENTERS, Sector3FoundryField } from '@render/terrain/sector3Foundry';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { MAP_COLS, ORIGIN_X, SPECIAL_BASE, SPECIAL_COUNT, TILE } from '@render/terrain/stageTiles/geometry';
import { loadStageTiles, stageTileRamBytes, STAGE_TILE_RAM_CAP } from '@render/terrain/stageTiles/registry';

const id = 'sec_3_foundry_rail';
const data = (await loadStageTiles(id))!;
const yard = data.core!.chunks.get('act1_yard')!;
const height = yard.rows * TILE;
const centreY = height + 384;
const field = () => new CoreStageTileField(new Sector3FoundryField(), data);

// Read from the committed map independently of the row composer.
function original(chunk: typeof yard, x: number, y: number): number {
  const i = x - ORIGIN_X;
  const tile = chunk.cells[Math.floor(y / TILE) * MAP_COLS + Math.floor(i / TILE)]!;
  return data.tiles[tile * TILE * TILE + (TILE - 1 - y % TILE) * TILE + i % TILE]!;
}

function screen(view: CoreStageTileField, bottom: number): Uint32Array {
  const out = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
  view.paintTerraceRows({
    out, width: RENDER_W, bufferHeight: RENDER_H, theme: biomeForSector(id),
    minWorldRow2x: 2 * bottom, maxWorldRow2x: 2 * bottom + RENDER_H - 1,
  });
  return new Uint32Array(out.buffer);
}

describe('Foundry Rail Corridor yard passes', () => {
  it('reads the authored second scanline after both cold start and a ledger revision', () => {
    const view = field();
    const authored = (c: number, i: number) => c === original(yard, i + ORIGIN_X, 1);
    expect(view.rowCodesAt(1).every(authored)).toBe(true);
    view.rowCodesAt(centreY + 1); // same cache slot, different artwork
    view.observeTimeline(id, 0, 0);
    expect(view.rowCodesAt(1).every(authored)).toBe(true);
  });

  it('reveals the casting wheel on the second pass at the same yard offset, under all three tracks', () => {
    const view = field();
    const bottom = centreY - PLAYFIELD_H / 2;
    const first = screen(view, bottom - height);
    const second = screen(view, bottom);
    const third = screen(view, bottom + height);
    let changed = 0;
    for (let y = 0; y < PLAYFIELD_H; y++) {
      for (let x = 35; x < 236; x++) {
        const i = 2 * (y * RENDER_W + x);
        if (second[i] !== first[i] && second[i] !== third[i]) changed++;
      }
    }
    expect(changed).toBeGreaterThan(PLAYFIELD_W * PLAYFIELD_H / 4);
    for (let dy = -97; dy <= 97; dy++) {
      const row = view.rowCodesAt(centreY + dy);
      for (const x of S3_RAIL_TRACK_CENTERS) {
        for (const head of [x - 4, x + 4]) expect(row[head - ORIGIN_X]).toBe(original(yard, head, 384 + dy));
      }
    }
  });

  it('casts the two diagonal girders in opposite directions across the first and third passes', () => {
    const view = field();
    for (const pass of [0, 2]) {
      for (const x of [64, 131, 198]) {
        for (const girder of [-25, 25]) {
          const y = 384 + Math.floor((pass === 0 ? -1 : 1) * (x - 135) / 2) + girder;
          expect(view.drawnCodeAt(x, pass * height + y)).toBeLessThan(original(yard, x, y));
        }
      }
    }
  });

  it('reuses the bounded row cache and preserves the slag boundaries and palette throughout the yard', () => {
    const view = field();
    const rows = new Set<Uint8Array>();
    const pixels = data.tiles.slice();
    for (let y = 0; y < 3 * height; y++) {
      const row = view.rowCodesAt(y);
      rows.add(row);
      for (let i = 0; i < row.length; i++) {
        const code = row[i]!;
        const slag = i + ORIGIN_X <= 34 || i + ORIGIN_X >= 236;
        if (slag ? code < SPECIAL_BASE || code >= SPECIAL_BASE + SPECIAL_COUNT :
          code !== 1 && (code < 14 || code >= data.palette32.length)) {
          throw new Error(`Invalid foundry code ${code} at column ${i}, worldY ${y}`);
        }
      }
    }
    expect(rows.size).toBeLessThanOrEqual(384);
    expect(stageTileRamBytes(data) + rows.size * MAP_COLS * TILE).toBeLessThan(STAGE_TILE_RAM_CAP);
    expect(Buffer.from(data.tiles).equals(pixels)).toBe(true);
  });

  it('keeps the same world rows through transit, direct entry and the smelter handoff', () => {
    for (const scroll of [512.25, 792.75, 1260, 1560.5]) {
      const view = field();
      view.observeTimeline(id, 0, 0);
      // Straddle the transition, so resetting the yard phase at the seam fails.
      const bottom = Math.round(scroll) + PLAYFIELD_H / 2;
      const before = screen(view, bottom);
      view.observeTimeline(id, 1, scroll);
      const direct = field();
      direct.observeTimeline(id, 1, scroll);
      expect(screen(view, bottom).every((c, i) => c === before[i])).toBe(true);
      expect(screen(direct, bottom).every((c, i) => c === before[i])).toBe(true);
      const exit = scroll + 900.75;
      const seamY = Math.round(exit) + PLAYFIELD_H;
      const visible = screen(view, seamY - PLAYFIELD_H);
      view.observeTimeline(id, 2, exit);
      expect(screen(view, seamY - PLAYFIELD_H).every((c, i) => c === visible[i])).toBe(true);
      const seam = data.core!.chunks.get('seam_to_smelter')!;
      for (let y = 0; y < seam.rows * TILE; y++) {
        expect(view.rowCodesAt(seamY + y).every((c, i) => c === original(seam, i + ORIGIN_X, y))).toBe(true);
      }
      const smelter = data.core!.chunks.get('act2_smelter')!;
      const next = seamY + seam.rows * TILE;
      for (const y of [0, 384, 646]) {
        expect(view.rowCodesAt(next + y).every((c, i) => c === original(smelter, i + ORIGIN_X, y))).toBe(true);
      }
    }
  });
});

it('reanchors the yard after a rewind inside the analytic field', () => {
  const view = field();
  view.observeTimeline(id, 0, 4700);
  view.observeTimeline(id, 1, 5500);
  view.observeTimeline(id, 0, 100);
  expect(view['foundryOrigin']).toBe(100);
  const fresh = field();
  fresh.observeTimeline(id, 0, 100);
  expect(view.rowCodesAt(centreY + 100)).toEqual(fresh.rowCodesAt(centreY + 100));
});
