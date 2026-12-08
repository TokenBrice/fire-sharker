// v0.8 art-bible QA gate (IMPLEMENTATION_PLAN_V0.8.md §3.1, §5.2): mechanically checkable rules for every
// committed pilot sprite pack under assets/sprites/pilot-*/ (tracks L, S and P; absent packs are skipped).
// Never runs a generator; reads the committed PNG + manifest only.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RENDER_LAYERS } from '../../src/render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const SPRITES = resolve(ROOT, 'assets/sprites');

/** Pinned hashes of committed packs (update deliberately when the art changes). */
const PINNED: Readonly<Record<string, { manifest: string; image: string }>> = {
  'pilot-l': {
    manifest: 'b1446f4575c4eb2d98529ecd6ce12265fcde4b17ce2696ef3c7b312a6e973132',
    image: 'ee42cbfb8ab1937bf9b8fd7109d58dc9da40466163e910647ba1a106aa7ae5d9',
  },
};

interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  layer: string; pixelScale: number; silhouette: boolean; tags: string[];
}
interface Manifest { version: number; generator: string; image: string; imageSha256?: string; sprites: Entry[] }

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
const ALLOWED = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());

const REQUIRED_SUFFIXES = [
  ...['bm2', 'bm1', 'b0', 'bp1', 'bp2'].map((b) => `player_${b}`),
  'tank_light_hull',
  ...Array.from({ length: 16 }, (_, i) => `tank_light_turret_d${String(i).padStart(2, '0')}`),
  'tank_light_wreck',
  'gunboat_hull',
  ...Array.from({ length: 9 }, (_, i) => `gunboat_turret_d${String(i).padStart(2, '0')}`),
  'gunboat_wreck',
];

/** Opaque bounding-box size classes (plan §3.2 targets, with a small tolerance for outline and shape). */
const SIZE_CLASS: readonly [RegExp, [number, number], [number, number]][] = [
  [/^player_b0$/, [32, 36], [24, 38]],
  [/^player_b(m|p)[12]$/, [24, 36], [24, 38]],
  [/^tank_light_hull$/, [24, 30], [28, 34]],
  [/^tank_light_turret_d00$/, [12, 20], [16, 24]],
  [/^gunboat_hull$/, [20, 26], [40, 48]],
  [/_wreck$/, [16, 30], [20, 48]],
];

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}

interface Sprite { id: string; w: number; h: number; px: (x: number, y: number) => [number, number, number, number] }

function loadPacks(): { dir: string; letter: string; manifest: Manifest; png: Buffer; manifestRaw: Buffer; sprites: Sprite[] }[] {
  if (!existsSync(SPRITES)) return [];
  return readdirSync(SPRITES)
    .filter((d) => /^pilot-[a-z]$/.test(d) && existsSync(resolve(SPRITES, d, 'manifest.json')))
    .map((dir) => {
      const manifestRaw = readFileSync(resolve(SPRITES, dir, 'manifest.json'));
      const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
      const png = readFileSync(resolve(SPRITES, dir, manifest.image));
      const img = decodePng(png);
      const sprites = manifest.sprites.map((e): Sprite => ({
        id: e.id, w: e.w, h: e.h,
        px: (x, y) => {
          if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
          const i = ((e.y + y) * img.width + e.x + x) * 4;
          return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
        },
      }));
      return { dir, letter: dir.slice(-1), manifest, png, manifestRaw, sprites };
    });
}

function stats(s: Sprite) {
  const colours = new Set<string>();
  let orphans = 0, semi = 0, forbidden = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const [r, g, b, a] = s.px(x, y);
    if (a === 0) continue;
    if (a !== 255) semi++;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    colours.add(hex(r, g, b));
    const [h, sat, v] = hsv(r, g, b);
    if (h >= 280 && h <= 340 && sat > 0.55 && v > 0.55) forbidden++;
    let same = false;
    for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const q = s.px(x + ox, y + oy);
      if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same = true; break; }
    }
    if (!same) orphans++;
    const open = (dx: number, dy: number) => s.px(x + dx, y + dy)[3] === 0;
    const lit = open(-1, 0) || open(0, -1), shadow = open(1, 0) || open(0, 1);
    if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !shadow) { litN++; litV += v; }
    if (shadow && !lit) { shN++; shV += v; }
  }
  return {
    colours, orphans, semi, forbidden, darkEdgeFrac: edge ? darkEdge / edge : 0,
    litMean: litN ? litV / litN : 0, shadowMean: shN ? shV / shN : 0,
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as [number, number],
  };
}

const packs = loadPacks();

describe('v0.8 art bible: pilot sprite packs', () => {
  it('finds the Track L pack', () => {
    expect(packs.map((p) => p.dir)).toContain('pilot-l');
  });

  for (const pack of packs) {
    const prefix = `v8${pack.letter}_`;
    describe(pack.dir, () => {
      it('manifest v1 schema, pixelScale 1, ids prefixed, frames inside the sheet', () => {
        const img = decodePng(pack.png);
        expect(pack.manifest.version).toBe(1);
        expect(typeof pack.manifest.generator).toBe('string');
        const ids = new Set<string>();
        for (const e of pack.manifest.sprites) {
          expect(e.id.startsWith(prefix), e.id).toBe(true);
          expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
          ids.add(e.id);
          expect(e.pixelScale).toBe(1);
          expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
          expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY)).toBe(true);
          expect(e.anchorX >= 0 && e.anchorX <= e.w && e.anchorY >= 0 && e.anchorY <= e.h, e.id).toBe(true);
          expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
          expect(typeof e.silhouette).toBe('boolean');
          expect(Array.isArray(e.tags)).toBe(true);
        }
      });

      it('frame sets are complete and same-size within a set', () => {
        const byId = new Map(pack.manifest.sprites.map((e) => [e.id.slice(prefix.length), e]));
        for (const s of REQUIRED_SUFFIXES) expect(byId.has(s), `${prefix}${s}`).toBe(true);
        for (const set of ['player_', 'tank_light_turret_d', 'gunboat_turret_d', 'tank_light_hull_d']) {
          const sizes = new Set([...byId].filter(([k]) => k.startsWith(set)).map(([, e]) => `${e.w}x${e.h}:${e.anchorX},${e.anchorY}`));
          expect(sizes.size <= 1, `${set}* frames differ in size/anchor: ${[...sizes].join(' ')}`).toBe(true);
        }
      });

      // The per-sprite style thresholds below were calibrated on the Track L generator. Tracks S and P are
      // Phase 1 shootout contenders judged by eye at the gate (hand-placed single-pixel highlights count as
      // "orphans" here); their thresholds are set once the owner picks the track per size class.
      const strictStyle = pack.dir === 'pilot-l';
      for (const s of strictStyle ? pack.sprites : []) {
        const short = s.id.slice(prefix.length);
        it(`${s.id}: size class, ≤16 ramp colours, no orphans/semi-alpha/bullet band, selective dark edge, top-left light`, () => {
          const st = stats(s);
          for (const [re, [wMin, wMax], [hMin, hMax]] of SIZE_CLASS) {
            if (!re.test(short)) continue;
            expect(st.bbox[0], `${s.id} width`).toBeGreaterThanOrEqual(wMin);
            expect(st.bbox[0], `${s.id} width`).toBeLessThanOrEqual(wMax);
            expect(st.bbox[1], `${s.id} height`).toBeGreaterThanOrEqual(hMin);
            expect(st.bbox[1], `${s.id} height`).toBeLessThanOrEqual(hMax);
          }
          expect(st.colours.size, `${s.id} colours`).toBeLessThanOrEqual(16);
          const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
          expect(strays, `${s.id} colours outside units.json ramps`).toEqual([]);
          expect(st.orphans, `${s.id} orphan pixels`).toBe(0);
          expect(st.semi, `${s.id} semi-transparent pixels`).toBe(0);
          expect(st.forbidden, `${s.id} bullet-band pixels`).toBe(0);
          expect(st.darkEdgeFrac, `${s.id} dark-edge fraction`).toBeGreaterThanOrEqual(0.35);
          expect(st.darkEdgeFrac, `${s.id} dark-edge fraction`).toBeLessThanOrEqual(0.85);
          // One key light, top-left, in every frame: edges facing up/left are brighter than edges facing down/right.
          expect(st.litMean - st.shadowMean, `${s.id} lit side`).toBeGreaterThan(0.12);
        });
      }

      it('direction frames keep the light on the same side (no rotated pixels)', () => {
        if (!strictStyle) return;
        for (const set of ['tank_light_turret_d', 'gunboat_turret_d', 'tank_light_hull_d']) {
          const frames = pack.sprites.filter((s) => s.id.slice(prefix.length).startsWith(set));
          if (!frames.length) continue;
          const deltas = frames.map((f) => { const st = stats(f); return st.litMean - st.shadowMean; });
          expect(Math.min(...deltas), `${set}* weakest lit-side contrast`).toBeGreaterThan(0.12);
        }
      });

      it('asset hashes', () => {
        const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
        if (pack.manifest.imageSha256 !== undefined) expect(sha(pack.png)).toBe(pack.manifest.imageSha256);
        const pin = PINNED[pack.dir];
        if (pin) {
          expect(sha(pack.manifestRaw), `${pack.dir}/manifest.json`).toBe(pin.manifest);
          expect(sha(pack.png), `${pack.dir}/${pack.manifest.image}`).toBe(pin.image);
        }
      });
    });
  }
});
