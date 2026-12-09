// Classic Stage 4 ("Chasm & Rail Yards", task g4) per-stage terrain & rail-alignment tests.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAGE_4 } from '@content/classic/classicStages1to5';
import type { ScrollSpawnEventDef } from '@content/types';
import { isInForbiddenBulletBand } from '@render/palette';
import { MAP_COLS, locatePixel } from '@render/terrain/stageTiles/geometry';
import type { StageMapJson, StageTilesetJson } from '@render/terrain/stageTiles/registry';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p: string): Buffer => readFileSync(new URL(p, ROOT));
const json = <T>(p: string): T => JSON.parse(read(p).toString('utf8')) as T;
const b64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'));
const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

interface PaletteJson {
  readonly order: readonly string[];
  readonly shared: { readonly black: string };
  readonly [k: string]: unknown;
}
interface KitJson {
  readonly tileCount: number;
  readonly tiles: readonly { readonly id: string; readonly kind: string; readonly transitionPair: string | null; readonly maskBits: number | null }[];
}
interface PackJson {
  readonly image: string;
  readonly sprites: readonly { readonly id: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }[];
}

describe('classic_s4 terrain kit & rail alignment (g4)', () => {
  const palette = json<PaletteJson>('assets/palettes/classic_s4.json');
  const kit = json<KitJson>('assets/tiles/classic_s4/kit.json');
  const tileset = json<StageTilesetJson>('assets/tiles/classic_s4/tileset.json');
  const map = json<StageMapJson>('assets/maps/classic_s4.json');
  const pack = json<PackJson>('assets/sprites/classic_s4-landmarks/manifest.json');
  const tiles = b64(tileset.tiles);
  const cells = new Uint16Array(b64(map.cells).buffer);

  const codeAt = (x: number, worldY: number): number => {
    const { row, col, lx, ly } = locatePixel(x, worldY);
    const r = Math.max(0, Math.min(map.rows - 1, row));
    const c = Math.max(0, Math.min(MAP_COLS - 1, col));
    return tiles[cells[r * MAP_COLS + c]! * 256 + ly * 16 + lx]!;
  };

  it('palette has <= 48 unique terrain colours, each sub-palette <= 15, zero forbidden bullet-band hits', () => {
    const subCols = palette.order.flatMap((k) => {
      const arr = palette[k] as string[];
      expect(arr.length, k).toBeLessThanOrEqual(15);
      return arr;
    });
    const all = [palette.shared.black, ...subCols].map((c) => c.toLowerCase());
    expect(all.length).toBeLessThanOrEqual(48);
    expect(new Set(all).size).toBe(all.length);
    for (const c of all) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
  });

  it('kit includes all 5 Wang transition sets (16 masks each) and the 3x3 chasm abyss macro block', () => {
    for (const pair of ['water_canyon', 'chasm_canyon', 'canyon_scree', 'canyon_scrub', 'canyon_mesa']) {
      const masks = new Set(kit.tiles.filter((t) => t.transitionPair === pair).map((t) => t.maskBits));
      expect(masks.size, pair).toBe(16);
    }
    const macro = kit.tiles.filter((t) => t.id.startsWith('chasm_macro_r'));
    expect(macro.length).toBe(9);
  });

  it('landmark pack contains all 8 required set-pieces with unified #0b0d1a @ 150 hard cast shadows', () => {
    const required = [
      'signal_box', 'water_tower', 'mine_headframe', 'engine_shed',
      'ore_hoppers', 'miners_huts', 'wrecked_wagon', 'rope_bridge_ruin',
    ];
    const ids = new Set(pack.sprites.map((s) => s.id));
    for (const r of required) expect(ids.has(`v8p_lm_s4_${r}`), r).toBe(true);

    const img = decodePng(read(`assets/sprites/classic_s4-landmarks/${pack.image}`));
    let shadowPx = 0;
    for (const s of pack.sprites) {
      let spShadow = 0;
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const o = ((s.y + y) * img.width + s.x + x) * 4;
        const a = img.data[o + 3]!;
        if (a > 0 && a < 255) {
          expect([img.data[o], img.data[o + 1], img.data[o + 2], a], s.id).toEqual([0x0b, 0x0d, 0x1a, 150]);
          spShadow++;
        }
      }
      expect(spShadow, `${s.id} cast shadow`).toBeGreaterThan(20);
      shadowPx += spShadow;
    }
    expect(shadowPx).toBeGreaterThan(500);
    expect(map.landmarks.length).toBeGreaterThanOrEqual(10);
    expect(map.landmarks.length).toBeLessThanOrEqual(14);
    expect(new Set(map.landmarks.map((l) => l.id)).size).toBe(8);
  });

  it('every rail enemy in classic_s4 sits on drawn steel rail track along its full eastward travel path', () => {
    const steelStart = 1 + (palette.sea as string[]).length + (palette.chasm as string[]).length + (palette.canyon as string[]).length;
    const railHeadCode = steelStart + 9 + 1; // G5 (#b8c6d1) is index 9 in steel ramp (1-based palette codes)
    expect(tileset.colors[railHeadCode - 1]).toBe('#b8c6d1');

    const events: readonly ScrollSpawnEventDef[] = CLASSIC_STAGE_4.segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []));
    const railEvents = events.filter((e) => /^enemy_rail_/.test(e.enemyId));
    expect(railEvents.length).toBe(10);

    for (const ev of railEvents) {
      for (let i = 0; i < ev.count; i++) {
        const x0 = ((ev.xFracBps + i * ev.xStepBps) * 270) / 10_000;
        const y = ev.atScrollPx + 360;
        // At spawn: N-S track has two parallel rail heads within ±6 px horizontally
        let spawnHits = 0;
        for (let dx = -6; dx <= 6; dx++) {
          if (codeAt(x0 + dx, y) === railHeadCode) spawnHits++;
        }
        expect(spawnHits, `${ev.enemyId}[${i}] spawn @ (${x0.toFixed(1)}, ${y})`).toBeGreaterThanOrEqual(2);
        // Across full eastward scroll_ground drift (+68 px): every car wheelset (±2 px horizontally, ±6 px vertically)
        // sits directly on drawn gleaming steel rail heads (G5 #b8c6d1) along the E-W transfer spurs and diamond crossings
        for (let step = 0; step <= 68; step += 4) {
          const x = Math.min(266, x0 + step);
          let railHits = 0;
          for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -6; dy <= 6; dy++) {
              if (codeAt(x + dx, y + dy) === railHeadCode) railHits++;
            }
          }
          expect(railHits, `${ev.enemyId}[${i}] path +${step}px @ (${x.toFixed(1)}, ${y})`).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });
});
