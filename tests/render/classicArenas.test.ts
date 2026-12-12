import { describe, expect, it } from 'vitest';
import { CLASSIC_TILEMAPS, classicStageTotalScrollPx } from '@content/classic/classicTilemaps';
import { RENDER_W } from '@content/display';
import { biomeForSector } from '@render/biomes';
import { SPECIAL_BASE, TILE, resolveSea } from '@render/terrain/stageTiles/geometry';
import { loadStageTiles, stageTileRamBytes, STAGE_TILE_RAM_CAP } from '@render/terrain/stageTiles/registry';
import { StageTileField, composeStageRow } from '@render/terrain/stageTiles/stageTileField';
import { stageSeaLight } from '@render/terrain/stageTiles/seaLight';
import { StageTileOverlay } from '@render/terrain/stageTiles/stageTileOverlay';

it('refreshes animated canal water and restores the exact production colors on a paused frame', async () => {
  const id = 'classic_s7';
  const data = (await loadStageTiles(id))!;
  const field = new StageTileField(id, CLASSIC_TILEMAPS[id], data);
  const overlay = new StageTileOverlay(field);
  try {
    const pixels = overlay.getGpuSources()[0]!.resource as Uint8Array;
    const draw = () => {
      overlay.update(classicStageTotalScrollPx(id), 0, null);
      return Buffer.from(pixels);
    };
    const base = draw();
    expect(field.setVision('deuteranopia')).toBe(true);
    expect(draw().equals(base)).toBe(false);
    expect(field.setVision('deuteranopia')).toBe(false);
    expect(field.setVision('off')).toBe(true);
    expect(draw().equals(base)).toBe(true);
    expect(field.displayPalette).toBe(data.palette32);
  } finally {
    overlay.destroy();
  }
});

const sectors = [
  'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5', 'classic_s6',
  'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10',
] as const;
describe.each(sectors)('%s boss arena', sector => {
  const distance = classicStageTotalScrollPx(sector);

  it('extends the final map band, preserves the approach and has detail beyond a 16 px repeat', async () => {
    const data = (await loadStageTiles(sector))!;
    const field = new StageTileField(sector, CLASSIC_TILEMAPS[sector], data);
    const terminal = new Uint8Array(272 * TILE);
    composeStageRow(data, data.rows - 1, terminal);
    const start = distance + 8;
    expect(field.rowCodesAt(start - 1)).toEqual(terminal.subarray(0, 272));

    const colors = new Set<number>(), lines = new Set<string>();
    const first = field.rowCodesAt(start + 361).slice();
    for (let y = 0; y < 2048; y++) {
      const codes = field.rowCodesAt(start + y);
      if (y < 1024) lines.add(Buffer.from(codes).toString('base64'));
      for (const code of codes) colors.add(code);
    }
    for (const code of colors) {
      if (code < SPECIAL_BASE) expect(data.palette32[code]! >>> 24, String(code)).toBe(255);
      else for (let f = 0; f < 4; f++) {
        const c = resolveSea(data.sea, code, 17, start, f);
        expect(data.palette32[c]! >>> 24, String(code)).toBe(255);
      }
    }
    expect(lines.size).toBeGreaterThan(64);
    expect(field.rowCodesAt(start + 361)).toEqual(first);
    expect(field.rowCodesAt(start - 1)).toEqual(terminal.subarray(0, 272));
    const light = stageSeaLight(sector, data.palette32);
    const extra = Object.values(light ?? {}).reduce<number>((s, v) => s + (ArrayBuffer.isView(v) ? v.byteLength : 0), 0);
    expect(stageTileRamBytes(data) + extra).toBeLessThan(STAGE_TILE_RAM_CAP);
  });

  it('matches continuous scroll in direct entry without moving the semantic map', async () => {
    const data = (await loadStageTiles(sector))!;
    const field = new StageTileField(sector, CLASSIC_TILEMAPS[sector], data);
    const origin = 5600;
    field.setScrollOriginPx(origin);
    const surface = field.sampleSurface(136, 100, origin + 300);
    const blit = (bottom: number) => {
      const h = 720, out = new Uint8ClampedArray(RENDER_W * h * 4);
      field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h,
        minWorldRow2x: bottom * 2, maxWorldRow2x: bottom * 2 + h - 1, theme: biomeForSector(sector) });
      return Buffer.from(out.buffer);
    };
    for (const t of [0, 300, 1200]) {
      const normal = origin + distance + t;
      field.alignBossOrigin(true, t, normal);
      const continuous = blit(normal);
      expect(field.alignBossOrigin(true, t, origin + t)).toBe(true);
      expect(field.alignBossOrigin(true, t, origin + t)).toBe(false);
      expect(field.originLogicalPx).toBe(origin - distance);
      expect(field.queryVisibleLandmarks(distance + t, distance + t + 360, [])).toBe(0);
      expect(blit(origin + t).equals(continuous)).toBe(true);
      expect(field.sampleSurface(136, 100, origin + 300)).toBe(surface);
    }
    expect(field.alignBossOrigin(false, 0, origin)).toBe(true);
    expect(field.originLogicalPx).toBe(origin);
  });
});
