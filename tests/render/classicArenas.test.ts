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

it('Classic arena polish: C2 footing/quay, C4 abutment/buffer, C5 concrete shadow, C7 pier reflections, C9 ravine saddles', async () => {
  // C2: west quay recess <= 20 (x >= 20 stays concrete) and east footing at t=526 never stamps concrete SHADE (30) into jungle (>= 244)
  const c2Data = (await loadStageTiles('classic_s2'))!;
  const c2Field = new StageTileField('classic_s2', CLASSIC_TILEMAPS.classic_s2, c2Data);
  const c2Start = classicStageTotalScrollPx('classic_s2') + 8;
  const c2Recess = c2Field.rowCodesAt(c2Start + 180);
  expect(c2Recess[20]!).toBeLessThan(SPECIAL_BASE);
  const c2Foot = c2Field.rowCodesAt(c2Start + 526);
  for (let x = 244; x < 272; x++) expect(c2Foot[x]!).toBeLessThanOrEqual(22);

  // C4: south abutment masonry at y=10 (edge < 24 not open water) and x=44 rail buffer at y=14
  const c4Data = (await loadStageTiles('classic_s4'))!;
  const c4Field = new StageTileField('classic_s4', CLASSIC_TILEMAPS.classic_s4, c4Data);
  const c4Start = classicStageTotalScrollPx('classic_s4') + 8;
  const c4Abut = c4Field.rowCodesAt(c4Start + 10);
  expect(c4Abut[12]!).toBeLessThan(SPECIAL_BASE);
  const c4Buf = c4Field.rowCodesAt(c4Start + 14);
  expect(c4Buf[44]!).toBe(44);

  // C5: concrete apron beside parapet (x = 50 >= sand edge at t = 210) receives SEAM/PATCH shadow, never brown sand 27
  const c5Data = (await loadStageTiles('classic_s5'))!;
  const c5Field = new StageTileField('classic_s5', CLASSIC_TILEMAPS.classic_s5, c5Data);
  const c5Start = classicStageTotalScrollPx('classic_s5') + 8;
  const c5Row = c5Field.rowCodesAt(c5Start + 210);
  expect([39, 41]).toContain(c5Row[50]!);

  // C7: lock pier (phase=232) does not emit gold/blue window reflection codes 41/19 in canal water off pier tips
  const c7Data = (await loadStageTiles('classic_s7'))!;
  const c7Field = new StageTileField('classic_s7', CLASSIC_TILEMAPS.classic_s7, c7Data);
  const c7Start = classicStageTotalScrollPx('classic_s7') + 8 + 96;
  for (let p = 200; p < 264; p++) {
    const r = c7Field.rowCodesAt(c7Start + p);
    // Just outboard of west pier tip (edge = 48 + 22 = 70 -> water starts at x = 70)
    for (let x = 70; x < 82; x++) {
      expect(r[x] === 41 || r[x] === 19).toBe(false);
    }
  }

  // C9: trunk saddles never float over open ravine void at phase=128 (left trunk at x=26 over ravine 132)
  const c9Data = (await loadStageTiles('classic_s9'))!;
  const c9Field = new StageTileField('classic_s9', CLASSIC_TILEMAPS.classic_s9, c9Data);
  const c9Start = classicStageTotalScrollPx('classic_s9') + 8;
  const c9Rav = c9Field.rowCodesAt(c9Start + 960 + 128);
  // Support edge at x = 26 - 10 = 16 stays ravine void/wall, not concrete saddle 44/41
  expect(c9Rav[16] === 44 || c9Rav[16] === 41).toBe(false);
});

it('R2-Neon #1: C6 L-wall corners keep continuous masonry roof (no shadow/cliff/lip cutouts) and wrap drifts across t = 0/768', async () => {
  const c6Data = (await loadStageTiles('classic_s6'))!;
  const c6Field = new StageTileField('classic_s6', CLASSIC_TILEMAPS.classic_s6, c6Data);
  const c6Start = classicStageTotalScrollPx('classic_s6') + 8;

  // All 3 L-wall junctions: interior masonry roof spans across the horizontal+vertical overlap without
  // drop-shadow (2/3), south cliff (36-38), or horizontal top-lip (43) cutouts.
  const corners: readonly (readonly [string, number, number, number, number])[] = [
    ['east-south L (t=81..92)', 82, 92, 249, 257],
    ['west-mid L (t=331..346)', 332, 346, 37, 49],
    ['east-north L (t=637..652)', 638, 652, 211, 225],
  ];
  for (const [label, tLo, tHi, xLo, xHi] of corners) {
    let sawStone = false;
    for (let t = tLo; t <= tHi; t++) {
      const row = c6Field.rowCodesAt(c6Start + t);
      for (let x = xLo; x <= xHi; x++) {
        const code = row[x]!;
        expect([39, 41], `${label} t=${t} x=${x} got=${code}`).toContain(code);
        if (code === 41) sawStone = true;
      }
    }
    expect(sawStone, `${label} has stone roof code 41`).toBe(true);
  }

  // Loop wraps seamlessly across the t = 0 / 768 boundary (c6Start + 768 + k === c6Start + 1536 + k)
  // and preserves the t = 26 drift without stamping over masonry.
  for (const offset of [0, 1, 16, 26, 767]) {
    expect(c6Field.rowCodesAt(c6Start + 768 + offset)).toEqual(c6Field.rowCodesAt(c6Start + 1536 + offset));
  }
  const driftRow = c6Field.rowCodesAt(c6Start + 768 + 26);
  const driftSlope = driftRow.slice(180, 248).filter((c) => c === 4 || c === 5 || c === 7 || c === 8 || c === 9).length;
  expect(driftSlope).toBeGreaterThan(20);
});
