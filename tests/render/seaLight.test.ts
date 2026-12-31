import { describe, expect, it, vi } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  applyColorMatrix, COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, CVD_SIMULATION,
  ENEMY_BULLET, hexToRgb, isInForbiddenBulletBand, type ColorBlindMode,
} from '@render/palette';
import { Sector2OceanField } from '@render/terrain/sector2Ocean';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { MAP_COLS, SEA_FRAMES, SEA_ZONE, SPECIAL_BASE, TILE, rowSouthWorldY, resolveSea } from '@render/terrain/stageTiles/geometry';
import { loadStageTiles, registeredStageTileKits } from '@render/terrain/stageTiles/registry';
import { AZURE_LIGHT, TEMPEST_LIGHT, SeaLight, stageSeaLight, stageSeaLightBytes } from '@render/terrain/stageTiles/seaLight';
import { StageTileOverlay } from '@render/terrain/stageTiles/stageTileOverlay';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { StageTileField } from '@render/terrain/stageTiles/stageTileField';
import { terrainPalette } from '@render/terrain/stageTiles/visibility';

const id = 'sec_2_azure_armada';
const data = (await loadStageTiles(id))!;
const width = MAP_COLS * TILE;
const light = new SeaLight(AZURE_LIGHT);
const deep = SPECIAL_BASE + SEA_ZONE.DEEP;
const dark = SPECIAL_BASE + SEA_ZONE.DARK;
const swatches = new Set<number>(AZURE_LIGHT.map(c => {
  const [r, g, b] = hexToRgb(c);
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}));

describe('Azure Armada sea light', () => {
  it('preserves every other committed code, including shore, shadow, foam and lap animation', () => {
    const codes = [...new Set(data.tiles)].filter(c => c !== deep && c !== dark);
    const line = Uint8Array.from({ length: width }, (_, x) => codes[x % codes.length]!);
    const actual = new Uint32Array(width);
    for (let frame = 0; frame < SEA_FRAMES; frame++) {
      for (const wy of [-17, 0, 367, 639, 640]) {
        light.paintRow(data.sea, data.palette32, line, wy, frame, actual, 0);
        const expected = Uint32Array.from(line, (c, x) =>
          c < SPECIAL_BASE ? 0 : data.palette32[resolveSea(data.sea, c, x, wy, frame)]!);
        expect(actual).toEqual(expected);
      }
    }
  });

  it.each([deep, dark])('breaks the 48px repeat on both axes while retaining animated crests on code %i', (code) => {
    const line = new Uint8Array(width).fill(code);
    const px = new Uint32Array(width * 640);
    let sameX = 0, sameY = 0, total = 0, changes = 0;
    const n = data.sea.size;
    for (let frame = 0; frame < SEA_FRAMES; frame++) {
      const previous = px.slice();
      for (let y = 0; y < 640; y++) light.paintRow(data.sea, data.palette32, line, y, frame, px, y * width);
      expect([...new Set(px)].every(c => swatches.has(c))).toBe(true);
      for (let y = 0; y < 640 - n; y++) {
        for (let x = 0; x < width - n; x++) {
          const i = y * width + x;
          if (px[i] === px[i + n]) sameX++;
          if (px[i] === px[i + n * width]) sameY++;
          if (frame && px[i] !== previous[i]) changes++;
          total++;
        }
      }
    }
    expect(Math.max(sameX, sameY) / total).toBeLessThan(0.4);
    expect(changes / total).toBeGreaterThan(0.001);
    expect(changes / total).toBeLessThan(0.02);
    expect(new Set(px).size).toBe(AZURE_LIGHT.length);
  });

  it('keeps the centre quieter than either side without following a pilot', () => {
    const luma = (c: number) => (c & 255) * 0.2126 + ((c >>> 8) & 255) * 0.7152 + ((c >>> 16) & 255) * 0.0722;
    const line = new Uint8Array(width).fill(deep);
    const px = new Uint32Array(width * 640);
    // Mean absolute change between vertically adjacent pixels in a 60px strip.
    const detail = (left: number) => {
      let sum = 0;
      for (let y = 1; y < 640; y++) {
        for (let x = left; x < left + 60; x++) {
          const i = y * width + x;
          sum += Math.abs(luma(px[i]!) - luma(px[i - width]!));
        }
      }
      return sum / (639 * 60);
    };
    for (let y = 0; y < 640; y++) light.paintRow(data.sea, data.palette32, line, y, 0, px, y * width);
    expect(detail(width / 2 - 30)).toBeLessThan(Math.min(detail(0), detail(width - 60)));
  });

  it('scrolls through the wrap identically to a fresh paint, including glints, with one logical texture', () => {
    const field = new CoreStageTileField(new Sector2OceanField(id), data);
    vi.spyOn(field, 'queryVisibleLandmarks').mockReturnValue(0);
    vi.spyOn(field, 'rowCodesAt').mockReturnValue(new Uint8Array(width).fill(deep));
    const overlay = new StageTileOverlay(field);
    try {
      const sources = overlay.getGpuSources();
      expect(sources).toHaveLength(1);
      const pixels = sources[0]!.resource as Uint8Array;
      expect(pixels.byteLength).toBe(width * 376 * 4);
      overlay.update(638, 0, null);
      overlay.update(641, 0, null);
      overlay.update(640, 0, null);
      const shifted = pixels.slice();
      const painted = new Set(new Uint32Array(shifted.buffer));
      for (const c of swatches) expect(painted.has(c)).toBe(true);
      for (const c of data.sea.glint) expect(painted.has(data.palette32[c]!)).toBe(true);
      overlay.update(0, 10, null);
      overlay.update(640, 0, null);
      expect(Buffer.from(pixels).equals(shifted)).toBe(true);
      const cpuBytes = Object.values(light).reduce((sum, v) => sum + (ArrayBuffer.isView(v) ? v.byteLength : 0), 0);
      expect(stageSeaLightBytes(id)).toBe(cpuBytes);
    } finally {
      overlay.destroy();
    }
  });
});

// Bullet separation (plan §3.3 test 7) against this stage's terrain palette, same method as bulletContrast.test.ts.
type Rgb = readonly [number, number, number];
const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
type Path = 'raw' | ColorBlindMode | 'high_contrast';
/** Apply the terrain filter before simulating perception. L6 bullets bypass the filter. */
function perceive(hex: number, path: Path, filtered = false): Rgb {
  let [r, g, bl] = hexToRgb(hex);
  if (filtered && path !== 'raw') {
    const out = applyColorMatrix(path === 'high_contrast' ? HIGH_CONTRAST_MATRIX : COLOR_BLIND_MATRICES[path], r, g, bl, 255);
    [r, g, bl] = [out[0]!, out[1]!, out[2]!];
  }
  const v: Rgb = [lin(r), lin(g), lin(bl)];
  if (path === 'raw' || path === 'high_contrast') return oklab(v);
  const m = CVD_SIMULATION[path];
  const channel = (i: number) => Math.min(1, Math.max(0, m[i]! * v[0] + m[i + 1]! * v[1] + m[i + 2]! * v[2]));
  return oklab([channel(0), channel(3), channel(6)]);
}

const rgbHex = (c: number) => ((c & 255) << 16) | (c & 0xff00) | ((c >>> 16) & 255);
describe.each([
  ['sec_2_azure_armada', AZURE_LIGHT],
  ['sec_8_tempest_trench', TEMPEST_LIGHT],
] as const)('open water palette (%s)', (sector, ramp) => {
  it('fits the stage colour budget without using bullet hues', async () => {
    const { palette32 } = (await loadStageTiles(sector))!;
    expect(new Set([...Array.from(palette32.slice(1), rgbHex), ...ramp]).size).toBeLessThanOrEqual(48);
    for (const c of ramp) expect(isInForbiddenBulletBand(...hexToRgb(c))).toBe(false);
  });

  for (const path of ['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
    it(`keeps enemy bullets at least 12 OKLab units from every new swatch (${path})`, () => {
      for (const c of ramp) {
        const a = perceive(c, path, true);
        for (const body of [ENEMY_BULLET.outerGlow, ENEMY_BULLET.body]) {
          const b = perceive(body, path);
          expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), c.toString(16)).toBeGreaterThanOrEqual(12);
        }
      }
    });
  }
});

describe('Classic maritime lighting', () => {
  it('updates the C1 field without an arena and restores its unmodified palette', async () => {
    const id = 'classic_s1';
    const kit = (await loadStageTiles(id))!;
    const field = new StageTileField(id, CLASSIC_TILEMAPS[id], kit);
    expect(field.setVision('tritanopia')).toBe(true);
    expect(field.displayPalette).not.toEqual(kit.palette32);
    expect(field.setVision('off')).toBe(true);
    expect(field.displayPalette).toBe(kit.palette32);
  });

  it.each(['classic_s4', 'classic_s5', 'classic_s7'] as const)('grades the %s arena approach without a full-width flash', async id => {
    const kit = (await loadStageTiles(id))!;
    const field = new StageTileField(id, CLASSIC_TILEMAPS[id], kit);
    const start = rowSouthWorldY(kit.rows);
    let previous = 0;
    for (let y = -1; y <= 32; y++) {
      const wy = start + y;
      const luma = field.rowCodesAt(wy).reduce((sum, code, x) => {
        const c = kit.palette32[code >= SPECIAL_BASE ? resolveSea(kit.sea, code, x, wy, 0) : code]!;
        return sum + 0.2126 * (c & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * ((c >>> 16) & 255);
      }, 0) / width;
      if (y >= 0) expect(Math.abs(luma - previous), `row ${y}`).toBeLessThan(25);
      previous = luma;
    }
  });

  it.each(registeredStageTileKits())('separates bullets from every %s terrain swatch in all five modes', async sector => {
    const { palette32 } = (await loadStageTiles(sector))!;
    const source = palette32.slice();
    for (const path of ['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
      const adjusted = terrainPalette(palette32, path === 'raw' ? 'off' : path);
      if (path === 'raw' || path === 'high_contrast') expect(adjusted).toBe(palette32);
      for (const c of adjusted.subarray(1)) {
        const rgb = ((c & 255) << 16) | (c & 0xff00) | ((c >>> 16) & 255);
        const a = perceive(rgb, path, true);
        for (const body of [ENEMY_BULLET.outerGlow, ENEMY_BULLET.body]) {
          const b = perceive(body, path);
          expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), path + ' ' + rgb.toString(16)).toBeGreaterThanOrEqual(12);
        }
      }
    }
    expect(palette32).toEqual(source);
  });

  it.each(['classic_s2', 'classic_s3', 'classic_s5', 'classic_s8'])('stays inside the %s palette and preserves shore pixels', async sector => {
    const kit = (await loadStageTiles(sector))!;
    const ocean = stageSeaLight(sector, kit.palette32)!;
    const palette = new Set(kit.palette32.slice(1));
    const codes = Uint8Array.from({ length: width }, (_, i) => SPECIAL_BASE + i % 8);
    const px = new Uint32Array(width);
    let changed = 0;
    for (let frame = 0; frame < SEA_FRAMES; frame++) {
      const wy = frame * 257 - 28;
      ocean.paintRow(kit.sea, kit.palette32, codes, wy, frame, px, 0);
      for (let i = 0; i < width; i++) {
        const original = kit.palette32[resolveSea(kit.sea, codes[i]!, i, wy, frame)];
        if (codes[i]! > dark) expect(px[i]).toBe(original);
        else if (px[i] !== original) changed++;
        expect(palette.has(px[i]!)).toBe(true);
      }
    }
    expect(changed).toBeGreaterThan(0);
    const cpuBytes = Object.values(ocean).reduce<number>((sum, v) => sum + (ArrayBuffer.isView(v) ? v.byteLength : 0), 0);
    expect(stageSeaLightBytes(sector)).toBe(cpuBytes);
  });

  it('leaves molten slag and arctic ice alone', () => {
    expect(stageSeaLight('sec_3_foundry_rail', data.palette32)).toBeNull();
    expect(stageSeaLight('classic_s9', data.palette32)).toBeNull();
    expect(stageSeaLightBytes('sec_3_foundry_rail') + stageSeaLightBytes('classic_s9')).toBe(0);
  });
});

it('updates a sea ramp in place without rebuilding the swell or changing painted colours', () => {
  const reused = new SeaLight(AZURE_LIGHT);
  const levels = reused['levels'];
  reused.setRamp(TEMPEST_LIGHT);
  expect(reused['levels']).toBe(levels);
  const fresh = new SeaLight(TEMPEST_LIGHT);
  expect(reused['colours']).toEqual(fresh['colours']);
  expect(stageSeaLight(id, data.palette32, light)).toBe(light);
});
