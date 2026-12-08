// v0.8 Classic Stage 2 (plan §5.3, G1): committed tileset + visual map from tools/tilegen/s2/assemble.mjs and the
// decorative landmark pack from tools/artgen/build_s2_landmarks.mjs. Tests never run the generators: they check the
// committed assets and the runtime blit.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RENDER_W } from '@content/display';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { CLASSIC_STAGE_2 } from '@content/classic/classicStages1to5';
import type { ScrollSpawnEventDef } from '@content/types';
import { biomeForSector } from '@render/biomes';
import { isInForbiddenBulletBand } from '@render/palette';
import { getTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
import { AuthoredTileTerrainField } from '@render/terrain/authoredTileField';
import { MAP_COLS, SEA_FRAMES, SEA_ZONES, SPECIAL_BASE, SPECIAL_COUNT, locatePixel, resolveSea } from '@render/terrain/pilotS2/geometry';
import { PilotS2TileField, pilotS2Data, pilotS2TilesetRgbaBytes } from '@render/terrain/pilotS2/pilotS2Field';
import { landmarkSpriteId } from '@render/terrain/pilotS2/pilotS2Overlay';
import { decodePng } from '../../tools/gfx/png.mjs';
import tileset from '../../assets/tiles/classic_s2/tileset.json';
import visualMap from '../../assets/maps/classic_s2.json';
import palette from '../../assets/palettes/classic_s2.json';
import pack from '../../assets/sprites/pilot-landmarks/manifest.json';

const ROOT = new URL('../../', import.meta.url);
const sha = (p: string): string => createHash('sha256').update(readFileSync(new URL(p, ROOT))).digest('hex');
const b64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'));
const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const hsv = (r: number, g: number, b: number): [number, number, number] => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, mx ? d / mx : 0, mx / 255];
};

const SEM = CLASSIC_TILEMAPS.classic_s2;
const semKind = (r: number, c: number): number => Number(SEM.tiles[r * SEM.cols + c]) & 0x7f;
const semIsWater = (k: number): boolean => k === 0 || k === 1;
const COL_W = 270 / 20;
const tiles = b64(tileset.tiles);
const cells = new Uint16Array(b64(visualMap.cells).buffer);
const [W0, W1] = tileset.waterCodes as [number, number];
const codeAt = (x: number, worldY: number): number => {
  const { row, col, lx, ly } = locatePixel(x, worldY);
  return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
};
const [X0, X1] = tileset.seaSpecial as [number, number];
const waterAt = (x: number, worldY: number): boolean => {
  const c = codeAt(x, worldY);
  return (c >= W0 && c <= W1) || (c >= X0 && c <= X1);
};

describe('classic_s2 tileset asset', () => {
  it('committed assets match their pinned hashes (regenerate with tools/artgen/build_s2_landmarks.mjs, tools/tilegen/s2/assemble.mjs)', () => {
    expect(sha('assets/tiles/classic_s2/tileset.png')).toBe('cc798ff6aae932e5c376a48894467aeea1d61ea23dcd65771149dd53ddddb8d1');
    expect(sha('assets/tiles/classic_s2/tileset.json')).toBe('f4e0f866a2d079651ed5ff5b77c79d465fc02fc33dff2aaa9639b5a75d7fcf34');
    expect(sha('assets/maps/classic_s2.json')).toBe('8c6a791afa57120e419a9ee2a353f9bdb39b416f2c9d5a92d5c721f2fd73edf8');
    expect(sha('assets/sprites/pilot-landmarks/landmarks.png')).toBe('1962518029760148faea9f75db9547829942f5871715d2fbdb7fe4ae3c10e2f2');
    expect(sha('assets/sprites/pilot-landmarks/manifest.json')).toBe('b960fe7d88bd8f4715dd03a84dc7109aabfabde32bea3d1517089cc509defd1f');
  });

  it('uses only the classic_s2 terrain palette and stays out of the enemy-bullet hue band', () => {
    const allowed = [palette.shared.black, ...palette.sea, ...palette.vegetation, ...palette.ground].map((c) => c.toLowerCase());
    expect(tileset.colors).toEqual(allowed);
    for (const c of allowed) expect(isInForbiddenBulletBand(...hexRgb(c)), c).toBe(false);
    for (const c of tiles) expect((c >= 1 && c <= allowed.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
    expect([W0, W1]).toEqual([2, 1 + palette.sea.length]);
    expect(tileset.seaSpecial).toEqual([SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1]);
  });

  it('PNG sheet is the exact render of the JSON tile codes (sea codes at frame 0, sheet position)', () => {
    const img = decodePng(readFileSync(new URL('assets/tiles/classic_s2/tileset.png', ROOT)));
    const sea = pilotS2Data().sea;
    for (let id = 0; id < tileset.tileCount; id++) {
      for (let q = 0; q < 256; q++) {
        const x = (id % tileset.sheetCols) * 16 + (q & 15);
        const y = Math.floor(id / tileset.sheetCols) * 16 + (q >> 4);
        const o = (y * img.width + x) * 4;
        const code = tiles[id * 256 + q]!;
        const pc = code >= SPECIAL_BASE ? resolveSea(sea, code, x, -y, 0) : code;
        expect([img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]]).toEqual([...hexRgb(tileset.colors[pc - 1]!), 255]);
      }
    }
  });

  it('no tile is more than 10% checkerboard-dithered pixels', () => {
    let worst = 0;
    for (let id = 0; id < tileset.tileCount; id++) {
      const t = (x: number, y: number): number => tiles[id * 256 + y * 16 + x]!;
      let dithered = 0;
      for (let y = 1; y < 15; y++) {
        for (let x = 1; x < 15; x++) {
          const p = t(x, y), n = t(x - 1, y);
          if (n === p || t(x + 1, y) !== n || t(x, y - 1) !== n || t(x, y + 1) !== n) continue;
          if (t(x - 1, y - 1) === p && t(x + 1, y + 1) === p && t(x - 1, y + 1) === p && t(x + 1, y - 1) === p) dithered++;
        }
      }
      worst = Math.max(worst, dithered / 256);
    }
    expect(worst).toBeLessThanOrEqual(0.1);
  });

  it('decoded tileset fits the 2 MB RAM budget', () => {
    expect(pilotS2TilesetRgbaBytes()).toBeLessThanOrEqual(2 * 1024 * 1024);
  });

  it('sea codes resolve to sea palette colours for every frame (patterns and lookup table)', () => {
    const sea = tileset.sea;
    const pat = b64(sea.patterns);
    expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * sea.size * sea.size);
    for (const c of pat) expect(c >= W0 && c <= W1).toBe(true);
    expect(sea.lut.length).toBe(SPECIAL_COUNT * 4);
    for (const v of sea.lut) expect(v > 0 ? v >= W0 && v <= W1 : -v - 1 < SEA_ZONES).toBe(true);
    for (const g of sea.glint) expect(g >= W0 && g <= W1).toBe(true);
  });
});

describe('classic_s2 visual map vs semantic grid', () => {
  it('every map cell references a tile and the map covers the stage', () => {
    expect(visualMap.cols).toBe(MAP_COLS);
    expect(visualMap.rows).toBe(SEM.rows + 1);
    expect(cells.length).toBe(visualMap.rows * MAP_COLS);
    for (const c of cells) expect(c).toBeLessThan(tileset.tileCount);
  });

  it('every semantic cell centre keeps its water/solid class (100%)', () => {
    const bad: string[] = [];
    for (let r = 0; r < SEM.rows; r++) {
      for (let c = 0; c < SEM.cols; c++) {
        if (waterAt((c + 0.5) * COL_W, r * 16 + 8) !== semIsWater(semKind(r, c))) bad.push(`${r},${c}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('agrees with the semantic water/solid split on >= 90% of the area', () => {
    let agree = 0;
    let total = 0;
    for (let y = 0; y < SEM.rows * 16; y += 2) {
      for (let x = 0; x < 270; x += 2) {
        total++;
        if (waterAt(x, y) === semIsWater(semKind(y >> 4, Math.min(19, Math.floor(x / COL_W))))) agree++;
      }
    }
    expect(agree / total).toBeGreaterThanOrEqual(0.9);
  });
});

describe('classic_s2 decorative landmarks', () => {
  const lms = visualMap.landmarks;
  const sprite = (id: string) => pack.sprites.find((s) => s.id === landmarkSpriteId(id));

  it('pack follows schema v1, <= 16 colours per sprite, no bullet-band or hazard-yellow pixels', () => {
    expect(pack.version).toBe(1);
    const img = decodePng(readFileSync(new URL(`assets/sprites/pilot-landmarks/${pack.image}`, ROOT)));
    for (const s of pack.sprites) {
      expect(s.id.startsWith('v8p_lm_')).toBe(true);
      // decorations never mimic the destructible structures (hangar, bunker, depot) of the stage
      expect(s.id, 'enemy look-alike').not.toMatch(/hangar|bunker|depot/);
      expect(s.pixelScale).toBe(1);
      const colours = new Set<number>();
      for (let y = 0; y < s.h; y++) {
        for (let x = 0; x < s.w; x++) {
          const o = ((s.y + y) * img.width + s.x + x) * 4;
          if (img.data[o + 3]! < 255) continue;
          const [r, g, b] = [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
          colours.add((r << 16) | (g << 8) | b);
          expect(isInForbiddenBulletBand(r, g, b), s.id).toBe(false);
          const [h, sat, v] = hsv(r, g, b);
          expect(h >= 40 && h <= 62 && sat > 0.6 && v > 0.7, `${s.id} hazard yellow`).toBe(false);
        }
      }
      expect(colours.size, s.id).toBeLessThanOrEqual(16);
    }
  });

  it('places 10-14 landmarks of >= 6 types on whole logical px, every id resolving to a pack sprite', () => {
    expect(lms.length).toBeGreaterThanOrEqual(10);
    expect(lms.length).toBeLessThanOrEqual(14);
    expect(new Set(lms.map((l) => l.id)).size).toBeGreaterThanOrEqual(6);
    for (const l of lms) {
      const s = sprite(l.id);
      expect(s, l.id).toBeDefined();
      expect([l.w, l.h]).toEqual([s!.w, s!.h]);
      expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true);
      // some part of every set-piece stands on semantic land
      let land = false;
      for (let y = l.y - l.h + 1; y <= l.y; y += 2) for (let x = l.x; x < l.x + l.w; x += 2) {
        if (y >= 0 && y < SEM.rows * 16 && x >= 0 && x < 270) land ||= !semIsWater(semKind(y >> 4, Math.min(19, Math.floor(x / COL_W))));
      }
      expect(land, l.id).toBe(true);
    }
  });

  it('keeps a set-piece every 1-1.5 screens except over open sea', () => {
    const ys = lms.map((l) => l.y).sort((a, b) => a - b);
    expect(ys[0]).toBeLessThanOrEqual(540);
    for (let n = 1; n < ys.length; n++) {
      const a = ys[n - 1]!, b = ys[n]!;
      expect(b - a).toBeGreaterThan(160);
      if (b - a <= 540) continue;
      let openSeaRows = 0;
      for (let r = Math.ceil(a / 16); r < Math.floor((b - 63) / 16); r++) {
        let land = false;
        for (let c = 0; c < 20; c++) land ||= !semIsWater(semKind(r, c));
        if (!land) openSeaRows++;
      }
      expect(openSeaRows * 16, `gap ${a}..${b}`).toBeGreaterThanOrEqual(360);
    }
  });

  it('stays clear of the ground spawns of destructible structures (fuel depot, shutter bunker, hangar)', () => {
    const events: readonly ScrollSpawnEventDef[] = CLASSIC_STAGE_2.segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []));
    const structures = events.filter((e) => /fuel_depot|shutter_bunker|destructible_hangar/.test(e.enemyId));
    expect(structures.length).toBeGreaterThan(0);
    for (const e of structures) {
      const x = (e.xFracBps * 270) / 10_000;
      const y = e.atScrollPx + 360;
      for (const l of lms) {
        const dx = Math.max(l.x - x, 0, x - (l.x + l.w));
        const dy = Math.max(l.y - l.h - y, 0, y - l.y);
        expect(Math.hypot(dx, dy), `${l.id} near ${e.enemyId}`).toBeGreaterThan(20);
      }
    }
  });
});

describe('classic_s2 runtime field', () => {
  it('is not used when ?v8art=1 is off', () => {
    const field = getTerrainFieldForSector('classic_s2', SEM);
    expect(field).toBeInstanceOf(AuthoredTileTerrainField);
    expect(field).not.toBeInstanceOf(PilotS2TileField);
  });

  it('blits palette colours as 2x2 blocks on whole logical px', () => {
    const field = new PilotS2TileField('classic_s2', SEM);
    const data = pilotS2Data();
    const allowed = new Set(Array.from(data.palette32.slice(1)));
    const h = 160;
    const out = new Uint8ClampedArray(RENDER_W * h * 4);
    // worldRow2x 3200..3359 crosses the coast north of the forest
    field.paintTerraceRows({ out, width: RENDER_W, bufferHeight: h, minWorldRow2x: 3200, maxWorldRow2x: 3200 + h - 1, theme: biomeForSector('classic_s2') });
    const u32 = new Uint32Array(out.buffer);
    const colours = new Set<number>();
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < RENDER_W; x += 2) {
        const c = u32[y * RENDER_W + x]!;
        expect(allowed.has(c)).toBe(true);
        expect(u32[y * RENDER_W + x + 1]).toBe(c);
        expect(u32[(y + 1) * RENDER_W + x]).toBe(c);
        expect(u32[(y + 1) * RENDER_W + x + 1]).toBe(c);
        colours.add(c);
      }
    }
    expect(colours.size).toBeGreaterThan(8);
  });
});
