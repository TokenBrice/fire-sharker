// v0.8 art-bible + asset-hash QA gate for Classic Stage 2 large air units & boss (`assets/sprites/s2-air/`).
// Never runs a generator; reads the committed PNG, manifest, and palette ramps only.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { CLASSIC_C2_BOSS_SPRITE_IDS } from '@render/sprites/bakery/classic/c2Gantry';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/s2-air');

/** Pinned SHA-256 hashes of the committed s2-air pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '620d3774627acbbd356ad75f4b3e56f12a46e8840c6e97add2da3a18c2ea9eb3',
  image: '7082693c6816c54c4a0bc04ecff76b17104e3c4b9a434ab82b7f0769d0d76198',
} as const;

interface Entry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  layer: string;
  pixelScale: number;
  silhouette: boolean;
  tags: string[];
  replaces?: string;
  wreckOf?: string;
}
interface DirSet {
  base: string;
  count: 9 | 16;
  replaces: string;
}
interface Manifest {
  version: number;
  generator: string;
  image: string;
  imageSha256: string;
  dirSets: DirSet[];
  sprites: Entry[];
}

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
const ALLOWED = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());
}

const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}

const manifestRaw = readFileSync(resolve(PACK_DIR, 'manifest.json'));
const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
const pngRaw = readFileSync(resolve(PACK_DIR, manifest.image));
const sheet = decodePng(pngRaw);

interface SpriteView {
  entry: Entry;
  px: (x: number, y: number) => [number, number, number, number];
}

const sprites: SpriteView[] = manifest.sprites.map((entry) => ({
  entry,
  px: (x, y) => {
    if (x < 0 || y < 0 || x >= entry.w || y >= entry.h) return [0, 0, 0, 0];
    const i = ((entry.y + y) * sheet.width + entry.x + x) * 4;
    return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
  },
}));

function inspect(s: SpriteView) {
  const { w, h } = s.entry;
  const colours = new Set<string>();
  let orphans = 0;
  let semi = 0;
  let edge = 0;
  let darkEdge = 0;
  let litN = 0;
  let litV = 0;
  let shN = 0;
  let shV = 0;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = s.px(x, y);
      if (a === 0) continue;
      if (a !== 255) semi++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      colours.add(hex(r, g, b));
      const [, , v] = hsv(r, g, b);
      let same = false;
      for (let oy = -1; oy <= 1 && !same; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const q = s.px(x + ox, y + oy);
          if (q[3] && q[0] === r && q[1] === g && q[2] === b) {
            same = true;
            break;
          }
        }
      }
      if (!same) orphans++;
      const open = (dx: number, dy: number) => s.px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const sh = open(1, 0) || open(0, 1);
      if (lit || sh) {
        edge++;
        if (v < 0.3) darkEdge++;
      }
      if (lit && !sh) {
        litN++;
        litV += v;
      }
      if (sh && !lit) {
        shN++;
        shV += v;
      }
    }
  }
  return {
    colours,
    orphans,
    semi,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as [number, number],
  };
}

describe('v0.8 art bible: Stage 2 large air & boss pack (assets/sprites/s2-air)', () => {
  it('manifest schema v1, pixelScale 1, v8l_ prefix, valid layers, anchors & bounds', () => {
    expect(manifest.version).toBe(1);
    expect(typeof manifest.generator).toBe('string');
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8l_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY)).toBe(true);
      expect(e.anchorX >= 0 && e.anchorX <= e.w && e.anchorY >= 0 && e.anchorY <= e.h, e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(typeof e.silhouette).toBe('boolean');
      expect(Array.isArray(e.tags)).toBe(true);
    }
  });

  it('covers all 4 large air units, all 19 legacy Stage 2 boss sprites, bank/prop sets & 9-dir boss turret sets', () => {
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const legacyAir of ['blimp_red_carrier', 'zeppelin_retrofit', 'enemy_super_bomber', 'enemy_heavy_gunship']) {
      expect(replaced.has(legacyAir), `replaces ${legacyAir}`).toBe(true);
    }
    for (const bossId of CLASSIC_C2_BOSS_SPRITE_IDS) {
      expect(replaced.has(bossId), `replaces ${bossId}`).toBe(true);
    }

    const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
    for (const b of ['bm1', 'b0', 'bp1']) {
      expect(byId.has(`v8l_super_bomber_${b}`)).toBe(true);
      expect(byId.has(`v8l_heavy_gunship_${b}`)).toBe(true);
    }
    for (let f = 0; f < 4; f++) {
      expect(byId.has(`v8l_super_bomber_prop_${f}`)).toBe(true);
    }

    expect(manifest.dirSets).toEqual([
      { base: 'v8l_boss_c2_turret_l', count: 9, replaces: 'boss_c2_turret_l' },
      { base: 'v8l_boss_c2_turret_r', count: 9, replaces: 'boss_c2_turret_r' },
    ]);
    for (const ds of manifest.dirSets) {
      const sizes = new Set<string>();
      for (let d = 0; d < ds.count; d++) {
        const frame = byId.get(`${ds.base}_d${String(d).padStart(2, '0')}`);
        expect(frame, `${ds.base}_d${d}`).toBeDefined();
        sizes.add(`${frame!.w}x${frame!.h}:${frame!.anchorX},${frame!.anchorY}`);
      }
      expect(sizes.size, `${ds.base} uniform frame size/anchor`).toBe(1);
    }
  });

  it('meets size targets for all 4 air units and boss hull footprint', () => {
    const byId = new Map(sprites.map((s) => [s.entry.id, s]));
    const checkBox = (id: string, [wMin, wMax]: [number, number], [hMin, hMax]: [number, number]) => {
      const st = inspect(byId.get(id)!);
      expect(st.bbox[0], `${id} width`).toBeGreaterThanOrEqual(wMin);
      expect(st.bbox[0], `${id} width`).toBeLessThanOrEqual(wMax);
      expect(st.bbox[1], `${id} height`).toBeGreaterThanOrEqual(hMin);
      expect(st.bbox[1], `${id} height`).toBeLessThanOrEqual(hMax);
    };
    checkBox('v8l_blimp_red_carrier', [40, 56], [44, 58]);
    checkBox('v8l_zeppelin_retrofit', [52, 64], [80, 110]);
    checkBox('v8l_super_bomber_b0', [72, 100], [60, 72]);
    checkBox('v8l_heavy_gunship_b0', [48, 56], [42, 50]);
    checkBox('v8l_boss_c2_hull', [156, 160], [140, 144]);
  });

  it('every sprite passes colour cap (<=16, boss hull <=24), units.json ramp membership, 0 orphans, selective outline & top-left light', () => {
    for (const s of sprites) {
      const st = inspect(s);
      const id = s.entry.id;
      const cap = id === 'v8l_boss_c2_hull' ? 24 : 16;
      expect(st.colours.size, `${id} colour count`).toBeLessThanOrEqual(cap);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${id} colours outside units.json`).toEqual([]);
      expect(st.orphans, `${id} orphans`).toBe(0);
      expect(st.semi, `${id} semi-alpha`).toBe(0);
      expect(st.darkEdgeFrac, `${id} dark-edge frac`).toBeGreaterThanOrEqual(0.35);
      expect(st.darkEdgeFrac, `${id} dark-edge frac`).toBeLessThanOrEqual(0.85);
      expect(st.litDelta, `${id} top-left lit contrast`).toBeGreaterThan(0.12);
    }
  });

  it('passes 5-path CVD & High-Contrast forbidden bullet-band audit with ZERO leaks', () => {
    for (const [pathName, mat] of AUDIT_PATHS) {
      const bad: string[] = [];
      for (const s of sprites) {
        let count = 0;
        for (let y = 0; y < s.entry.h; y++) {
          for (let x = 0; x < s.entry.w; x++) {
            const [r0, g0, b0, a] = s.px(x, y);
            if (!a) continue;
            const [r, g, b] = mat ? applyColorMatrix(mat, r0, g0, b0, a) : [r0, g0, b0];
            if (isInForbiddenBulletBand(r, g, b)) count++;
          }
        }
        if (count > 0) bad.push(`${s.entry.id}[${pathName}]: ${count}px`);
      }
      expect(bad, `forbidden bullet-band leaks under ${pathName}`).toEqual([]);
    }
  });

  it('matches pinned manifest & sheet SHA-256 hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(pngRaw)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw), 's2-air/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 's2-air/sheet.png').toBe(PINNED.image);
  });
});
