import { describe, expect, it } from 'vitest';
import { paintC7 } from '@render/terrain/stageTiles/arenas/c7';
import { paintC9 } from '@render/terrain/stageTiles/arenas/c9';
import { MAP_COLS, SEA_FRAMES, SPECIAL_BASE, TILE, rowSouthWorldY } from '@render/terrain/stageTiles/geometry';
import { loadStageTiles } from '@render/terrain/stageTiles/registry';
import { composeStageRow, stageCode } from '@render/terrain/stageTiles/stageTileField';

const width = MAP_COLS * TILE;
const isSea = (code: number) => code >= SPECIAL_BASE;

async function arena(stage: string, paint: (line: Uint8Array, y: number) => void) {
  const data = (await loadStageTiles(stage))!;
  const terminal = new Uint8Array(width * TILE);
  composeStageRow(data, data.rows - 1, terminal);
  const row = (y: number) => {
    const start = (TILE - 1 - (y & 15)) * width;
    const line = terminal.slice(start, start + width);
    if (y >= 0) paint(line, y);
    return line;
  };
  return { data, row };
}

describe('Classic northern boss arenas', () => {
  it.each([
    ['classic_s7', paintC7, 768],
    ['classic_s9', paintC9, 960],
  ] as const)('%s paints a repeatable loop beyond the approach without a tile-height repeat', async (stage, paint, period) => {
    const { row } = await arena(stage, paint);
    const lines = new Set<string>();
    for (let y = 96; y < 96 + period; y++) {
      const current = Buffer.from(row(y));
      expect(current.equals(row(y + period)), `row ${y}`).toBe(true);
      lines.add(current.toString('base64'));
    }
    expect(lines.size).toBeGreaterThan(480);
    // Adjacent scanlines at the actual wrap should have matching silhouettes.
    const seam = stage === 'classic_s7' ? 96 + period : period;
    const before = row(seam - 1);
    expect(row(seam).filter((code, x) => code !== before[x]).length).toBeLessThan(width / 4);
  });

  it('continues both C7 channels, keeps the lock open and animates the water between the piers', async () => {
    const { data, row } = await arena('classic_s7', paintC7);
    expect(row(0).map(c => +isSea(c))).toEqual(row(-1).map(c => +isSea(c)));
    const used = new Set<number>();
    let changes = 0, locks = 0;
    for (let y = 0; y < 96 + 768; y++) {
      const line = row(y);
      expect(line.subarray(120, 152).every(isSea)).toBe(true);
      if (y >= 96 && !isSea(line[100]!) && !isSea(line[171]!)) locks++;
      const wy = rowSouthWorldY(data.rows) + y;
      for (let x = 0; x < width; x++) {
        const c = line[x]!;
        const first = stageCode(data, c, x, wy, 0);
        used.add(first);
        if (!isSea(c)) continue;
        for (let frame = 1; frame < SEA_FRAMES; frame++) {
          const next = stageCode(data, c, x, wy, frame);
          used.add(next);
          if (next !== first) changes++;
        }
      }
    }
    expect(locks).toBeGreaterThan(5);
    expect(locks).toBeLessThan(24);
    expect(changes).toBeGreaterThan(0);
    expect([...used].every(c => c > 0 && c < data.palette32.length)).toBe(true);
    expect(used.has(22) && used.has(42)).toBe(true); // blue and limestone window lights
  });

  it('feeds C9 pipes in from the edges and staggers two steel crossings over mostly open snow', async () => {
    const { data, row } = await arena('classic_s9', paintC9);
    const steel = (c: number) => c >= 40 && c <= 44;
    const pipe = (c: number) => steel(c) || (c >= 34 && c <= 36);
    const columns = [60, 136, 204];
    const crossings = columns.map(() => [] as number[]);
    let snow = 0, ravine = 0;
    expect(row(0).every(c => !pipe(c))).toBe(true);
    for (let y = 0; y < 96 + 960; y++) {
      const line = row(y);
      expect(line.every(c => c === 1 || (c >= 12 && c < data.palette32.length))).toBe(true);
      if (y < 96) continue;
      expect(line.subarray(0, 64).some(pipe) && line.subarray(208).some(pipe)).toBe(true);
      // Detect the dark steel body, excluding pale shadows and flanges.
      columns.forEach((x, i) => {
        if (line[x] === 41 && row(y - 1)[x] !== 41) crossings[i]!.push(y);
      });
      snow += line.subarray(96, 176).filter(c => c === 17).length;
      ravine += line.filter(c => c >= 47 && c <= 50).length;
    }
    for (const column of crossings) expect(column).toHaveLength(2);
    expect(crossings[0]![0]).toBeLessThan(crossings[2]![0]!);
    expect(crossings[0]![1]).toBeGreaterThan(crossings[2]![1]!);
    expect(snow / (80 * 960)).toBeGreaterThan(0.8);
    expect(ravine).toBeGreaterThan(4_000);
  });
});
