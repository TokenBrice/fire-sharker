// v0.8 Classic Stage 6 "Dunes Maze" terrain kit + landmark pack (roll-out task k6): pinned hashes and art rules for
// assets/palettes/classic_s6.json, assets/tiles/classic_s6/{kit,dunes}.{png,json} and
// assets/sprites/classic_s6-landmarks. Reads the committed files only; never runs tools/artgen/stages/classic_s6.mjs.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import { COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, applyColorMatrix, isInForbiddenBulletBand, type ColorMatrix } from '@render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): Buffer => readFileSync(resolve(ROOT, p));
const sha = (p: string): string => createHash('sha256').update(read(p)).digest('hex');
const json = <T>(p: string): T => JSON.parse(read(p).toString('utf8')) as T;

/** Update deliberately when the art changes (`node tools/artgen/stages/classic_s6_p2_kit.mjs`, dunes, landmarks). */
const PINNED: Record<string, string> = {
  'assets/palettes/classic_s6.json': 'd3a2ddc97413e656f885bd376e149cb5154ea3a25a06b14188b578d293efc798' /* p2: deeper shadows/reg/shale, sand <= 0.88 */,
  'assets/tiles/classic_s6/kit.png': '6abbb852df990aa97988dd10612de8a0e430239cfff0442aaf93f662f44ebca1',
  'assets/tiles/classic_s6/kit.json': 'c67adbeef1ce501a179c7e825acff3ef93127805e867e82345fe30ffbc05e75a',
  'assets/tiles/classic_s6/dunes.png': 'a7884f976f973a2adf8dac9ef244a3fb3c44f1d29b7acc802c84c17183f8a8c6',
  'assets/tiles/classic_s6/dunes.json': '5cfcbd1662598c28dc509159f766a4abc1a9d9cd5def0fb5fa7894cc80a9c14d',
  // pixellab-w3b: re-pinned classic_s6-landmarks (+4 desert landmarks = 11)
  'assets/sprites/classic_s6-landmarks/landmarks.png': '8128ac6cf5776c5ab21ce6e9b4afecb40a354141f51cdb575341ba4c0017dd8d',
  'assets/sprites/classic_s6-landmarks/manifest.json': '482c8e57fd7884bcac5c736f56676ceeeae7f26eaba92084f58ad49913f47e75',
  // end pixellab-w3b
};

interface Palette {
  shared: { black: string }; sand: string[]; ground: string[]; oasis: string[];
  structures: Record<string, string[]>; castShadow: Record<string, string>;
}
interface Tile {
  index: number; id: string; x: number; y: number; w: number; h: number; material: string; variant: number;
  kind: string; role?: string; transitionPair: string | null; maskBits: number | null; corners: Record<string, string> | null;
}
interface Kit { version: number; stage: string; image: string; tileSize: number; pixelScale: number; tileCount: number; tiles: Tile[] }
interface Stamp { id: string; kind: string; x: number; y: number; w: number; h: number }
interface Sprite { id: string; x: number; y: number; w: number; h: number; layer: string; pixelScale: number; tags: string[] }

const pal = json<Palette>('assets/palettes/classic_s6.json');
const kit = json<Kit>('assets/tiles/classic_s6/kit.json');
const kitImg = decodePng(read('assets/tiles/classic_s6/kit.png'));
const dunes = json<{ image: string; stamps: Stamp[] }>('assets/tiles/classic_s6/dunes.json');
const dunesImg = decodePng(read('assets/tiles/classic_s6/dunes.png'));
const pack = json<{ version: number; image: string; imageSha256: string; sprites: Sprite[] }>('assets/sprites/classic_s6-landmarks/manifest.json');
const packImg = decodePng(read('assets/sprites/classic_s6-landmarks/landmarks.png'));

const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const hsvV = (h: string): number => Math.max(...hexRgb(h)) / 255;
const terrain = [pal.shared.black, ...pal.sand, ...pal.ground, ...pal.oasis, ...Object.values(pal.structures).flat()].map((c) => c.toLowerCase());
const TERRAIN = new Set(terrain);
const px = (img: { width: number; data: Uint8Array }, x: number, y: number): [string, number] => {
  const o = (y * img.width + x) * 4;
  return [`#${[0, 1, 2].map((k) => img.data[o + k]!.toString(16).padStart(2, '0')).join('')}`, img.data[o + 3]!];
};

const auditPaths: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map(mode => [mode, COLOR_BLIND_MATRICES[mode]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];
function checkColour(hex: string, label: string): void {
  const rgb = hexRgb(hex);
  for (const [path, matrix] of auditPaths) {
    const [r, g, b] = matrix ? applyColorMatrix(matrix, ...rgb) : rgb;
    expect(isInForbiddenBulletBand(r, g, b), `${label} ${hex} ${path}`).toBe(false);
  }
}

describe('classic_s6 assets: pinned hashes', () => {
  it.each(Object.keys(PINNED))('%s matches its pinned hash', (p) => {
    expect(sha(p)).toBe(PINNED[p]);
  });

  it('the landmark manifest records the digest of the committed sheet', () => {
    expect(pack.imageSha256).toBe(sha('assets/sprites/classic_s6-landmarks/landmarks.png'));
  });
});

describe('classic_s6 palette', () => {
  it('stays within 48 authored colours, 3 terrain sub-palettes of <= 15, and out of the enemy-bullet band', () => {
    expect(new Set(terrain).size).toBe(terrain.length);
    expect(terrain.length).toBeLessThanOrEqual(48);
    for (const sub of [pal.sand, pal.ground, pal.oasis]) expect(sub.length).toBeLessThanOrEqual(15);
    for (const c of terrain) checkColour(c, 'terrain');
  });

  it('keeps the dune sand body bright (V 0.72-0.90) and every cast-shadow remap inside the palette and darker', () => {
    for (const c of pal.sand.slice(3, 6)) {
      expect(hsvV(c)).toBeGreaterThanOrEqual(0.72);
      expect(hsvV(c)).toBeLessThanOrEqual(0.9);
    }
    for (const [from, to] of Object.entries(pal.castShadow)) {
      expect(TERRAIN.has(from.toLowerCase()), from).toBe(true);
      expect(TERRAIN.has(to.toLowerCase()), to).toBe(true);
      expect(hsvV(to)).toBeLessThanOrEqual(hsvV(from));
    }
  });
});

describe('classic_s6 terrain kit', () => {
  it('index matches the sheet: 16x16 tiles on a 16-column grid, 1 art px = 1 logical px', () => {
    expect(kit.version).toBe(1);
    expect(kit.tileSize).toBe(16);
    expect(kit.pixelScale).toBe(1);
    expect(kit.tiles.length).toBe(kit.tileCount);
    expect(kitImg.width).toBe(256);
    expect(kitImg.height).toBe(Math.ceil(kit.tileCount / 16) * 16);
    kit.tiles.forEach((t, i) => {
      expect(t.index).toBe(i);
      expect([t.x, t.y, t.w, t.h]).toEqual([(i % 16) * 16, Math.floor(i / 16) * 16, 16, 16]);
    });
    expect(new Set(kit.tiles.map((t) => t.id)).size).toBe(kit.tiles.length);
  });

  it('every pixel is a palette colour; opaque kinds are fully opaque; overlays use only alpha 0 / 128 (shadow marker) / 255', () => {
    for (const t of kit.tiles) {
      const violations: string[] = [];
      const opaque = ['base', 'piece', 'transition', 'wall', 'shadow'].includes(t.kind);
      for (let y = t.y; y < t.y + 16; y++) for (let x = t.x; x < t.x + 16; x++) {
        const [hex, a] = px(kitImg, x, y);
        if (opaque ? a !== 255 : a !== 0 && a !== 128 && a !== 255) violations.push(`${t.id}@${x},${y} alpha=${a}`);
        if (a === 255 && !TERRAIN.has(hex)) violations.push(`${t.id}@${x},${y} off-palette ${hex}`);
        if (a === 128 && hex !== pal.shared.black) violations.push(`${t.id}@${x},${y} shadow ${hex}`);
      }
      expect(violations).toEqual([]);
    }
  });

  it('has the full vocabulary: bases, ridge pieces, five complete Wang corner sets, both wall styles, shadow strips, drifts', () => {
    const by = (f: (t: Tile) => boolean): Tile[] => kit.tiles.filter(f);
    for (const m of ['sand', 'hardpan', 'reg', 'wadi', 'grass', 'pool']) expect(by((t) => t.kind === 'base' && t.material === m).length).toBeGreaterThan(0);
    expect(by((t) => t.kind === 'base' && t.material === 'sand').length).toBe(4);
    expect(by((t) => t.material === 'ridge_crest').length).toBeGreaterThanOrEqual(4);
    expect(by((t) => t.material === 'slip_face').length).toBeGreaterThanOrEqual(1);
    for (const pair of ['sand_hardpan', 'sand_reg', 'wadi_sand', 'sand_grass', 'pool_grass']) {
      const set = by((t) => t.transitionPair === pair);
      expect(set.map((t) => t.maskBits).sort((a, b) => a! - b!)).toEqual([...Array(16).keys()]);
      for (const t of set) {
        const bits = (t.corners!.NW === 'upper' ? 1 : 0) | (t.corners!.NE === 'upper' ? 2 : 0) | (t.corners!.SW === 'upper' ? 4 : 0) | (t.corners!.SE === 'upper' ? 8 : 0);
        expect(bits).toBe(t.maskBits);
      }
    }
    for (const kind of ['wall', 'overlay']) {
      for (const style of ['rampart', 'trench']) {
        const wang = by((t) => t.kind === kind && t.material === style && t.role === 'wang');
        expect(wang.map((t) => t.maskBits).sort((a, b) => a! - b!)).toEqual([...Array(16).keys()]);
        for (const dir of ['n', 's', 'e', 'w']) expect(by((t) => t.kind === kind && t.material === style && t.role === `end_${dir}`).length).toBe(2);
        for (const axis of ['h', 'v']) expect(by((t) => t.kind === kind && t.material === style && t.role === `gate_${axis}`).length).toBe(4);
      }
      expect(by((t) => t.kind === kind && t.role === 'court').map((t) => t.maskBits).sort((a, b) => a! - b!)).toEqual([...Array(16).keys()].slice(1));
    }
    const strips = by((t) => t.kind === 'shadow');
    expect(new Set(strips.map((t) => t.variant))).toEqual(new Set([6, 8, 10]));
    expect(by((t) => t.material === 'sand_drift').length).toBeGreaterThanOrEqual(4);
  });

  it('raised ramparts cast a hard lower-right shadow onto the sand (rampart_m01 darkens the SE of its wall quadrant)', () => {
    const t = kit.tiles.find((e) => e.id === 'wall_rampart_m01')!;
    const sand = kit.tiles.find((e) => e.id === 'sand_v0')!;
    const [shadowed] = px(kitImg, t.x + 10, t.y + 10);
    const [open] = px(kitImg, sand.x + 10, sand.y + 10);
    expect(pal.castShadow[open]).toBe(shadowed);
  });

  it('no tile is more than 10% checkerboard-dithered pixels', () => {
    for (const t of kit.tiles) {
      const at = (x: number, y: number): string => px(kitImg, t.x + x, t.y + y).join();
      let n = 0;
      for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
        const p = at(x, y), q = at(x - 1, y);
        if (q === p || at(x + 1, y) !== q || at(x, y - 1) !== q || at(x, y + 1) !== q) continue;
        if (at(x - 1, y - 1) === p && at(x + 1, y + 1) === p && at(x - 1, y + 1) === p && at(x + 1, y - 1) === p) n++;
      }
      expect(n / 256, t.id).toBeLessThanOrEqual(0.1);
    }
  });
});

describe('classic_s6 dune stamps', () => {
  it('are large forms (60-140 px) drawn only in the dune sand ramp', () => {
    const sand = new Set(pal.sand.slice(0, 8).map((c) => c.toLowerCase()));
    expect(dunes.stamps.length).toBeGreaterThanOrEqual(6);
    for (const s of dunes.stamps) {
      expect(Math.max(s.w, s.h), s.id).toBeGreaterThanOrEqual(60);
      expect(Math.max(s.w, s.h), s.id).toBeLessThanOrEqual(140);
      expect(s.x + s.w).toBeLessThanOrEqual(dunesImg.width);
      expect(s.y + s.h).toBeLessThanOrEqual(dunesImg.height);
      let opaque = 0;
      for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) {
        const [hex, a] = px(dunesImg, x, y);
        if (a === 0) continue;
        if (a !== 255 || !sand.has(hex)) expect.fail(`${s.id}@${x},${y} expected opaque sand, got ${hex} alpha=${a}`);
        opaque++;
      }
      expect(opaque).toBeGreaterThan(400);
    }
  });
});

describe('classic_s6 landmark pack', () => {
  const units = json<Record<string, unknown>>('assets/palettes/units.json');
  const allowed = new Set(terrain);
  for (const v of Object.values(units)) if (Array.isArray(v)) for (const c of v as string[]) allowed.add(c.toLowerCase());

  it('holds the 11 decorative set-pieces under v8p_lm_s6_* ids, on L0 terrain at 1 px scale', () => {
    expect(pack.version).toBe(1);
    expect(pack.sprites.map((s) => s.id).sort()).toEqual(
      ['hoodoos', 'obelisk', 'palm_grove', 'radar_bastion', 'rock_arch', 'supply_dump', 'temple_ruin', 'tents', 'watchtower', 'well', 'wreck'].map((t) => `v8p_lm_s6_${t}`),
    );
    for (const s of pack.sprites) {
      expect(s.layer).toBe('L0_Terrain');
      expect(s.pixelScale).toBe(1);
      expect(s.tags).toContain('decorative');
      expect(s.x + s.w).toBeLessThanOrEqual(packImg.width);
      expect(s.y + s.h).toBeLessThanOrEqual(packImg.height);
    }
  });

  it('each sprite: <= 16 colours, palette-locked, no bullet-band pixels, baked hard shadow down-right', () => {
    for (const s of pack.sprites) {
      const colors = new Set<string>();
      let shadow = 0, shadowLowerRight = 0, n = 0;
      for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) {
        const [hex, a] = px(packImg, x, y);
        if (a === 255) {
          n++;
          if (colors.has(hex)) continue;
          colors.add(hex);
          expect(allowed.has(hex), `${s.id} ${hex}`).toBe(true);
          checkColour(hex, `${s.id}@${x},${y}`);
        } else if (a > 0) {
          if (a !== 150 || hex !== pal.shared.black) expect.fail(`${s.id}@${x},${y} shadow ${hex} alpha=${a}`);
          shadow++;
          if (x - s.x > s.w / 2 || y - s.y > s.h / 2) shadowLowerRight++;
        }
      }
      expect(colors.size, s.id).toBeLessThanOrEqual(16);
      expect(n, s.id).toBeGreaterThan(300);
      expect(shadow, s.id).toBeGreaterThan(60);
      expect(shadowLowerRight / shadow, s.id).toBeGreaterThan(0.6);
    }
  });
});
