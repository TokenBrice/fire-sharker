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
    manifest: '0d72cbf570bb2596e8f8170e7506e89cc10804215346b29e2a8ac4dc75b5989b',
    image: '5991157a6fd1168db33316a9bb4462522501cca6192bfe0cf8af6b6eec012f04',
  },
  'pilot-s': {
    manifest: '16b06e7326f622cbe0204a732a27ad9190f48382db9f2937e327c44c60d841d1',
    image: 'c2b643936a195fad74ef4cc65bc8f2a97f30cb22a01fad59043e927533723d03',
  },
  // a1: re-pinned s2-small after #17 gold medal dark rim + cool-white glint ring/sparkle
  's2-small': {
    manifest: 'add989ed9c82b72fe50c4a64c3227a4827f5ddeea9e14874dc58f77ad8db0075',
    image: '9bb327a9c6050d7d5542ed4bdb7e976469ae82fb3ff485dbea6187204a283175',
  }, // end a1
  // u4: Classic small air pack (Track S); q2: re-pinned (cobalt carrier, slate aegis, frost cryo ramps)
  // f1: re-pinned (cryo spine/orange roots, gunmetal mine + crescent, carrier pale accents, aegis thrusters, foundry 45° creases)
  'c-small': {
    manifest: 'fc32238941b74f7f050545d17b8b8159803af4129bc9c7ba266bda410d23801d',
    image: 'c78486fd67d4745370d2c4c9789ebdff0047d42bc2b6d567ab150bf620480bba',
  }, // end f1
};

interface DirSetEntry { base: string; count: number; replaces: string }
interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  layer: string; pixelScale: number; silhouette: boolean; tags: string[];
  replaces?: string; wreckOf?: string;
}
interface Manifest {
  version: number; generator: string; image: string; imageSha256?: string;
  dirSets?: DirSetEntry[]; sprites: Entry[];
}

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
        for (const set of ['player_b', 'player_prop_', 'tank_light_turret_d', 'gunboat_turret_d', 'tank_light_hull_d']) {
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

describe('v0.8 art bible: Stage 2 small pack (s2-small)', () => {
  const dir = 's2-small';
  const manifestPath = resolve(SPRITES, dir, 'manifest.json');
  const manifestRaw = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
  const png = readFileSync(resolve(SPRITES, dir, manifest.image));
  const img = decodePng(png);
  const sprites: Sprite[] = manifest.sprites.map((e) => ({
    id: e.id, w: e.w, h: e.h,
    px: (x, y) => {
      if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
      const i = ((e.y + y) * img.width + e.x + x) * 4;
      return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
    },
  }));

  it('manifest v1 schema, pixelScale 1, v8s_ ids, frames in bounds, valid dirSets', () => {
    expect(manifest.version).toBe(1);
    expect(typeof manifest.generator).toBe('string');
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8s_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY)).toBe(true);
      expect(e.anchorX >= 0 && e.anchorX <= e.w && e.anchorY >= 0 && e.anchorY <= e.h, e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
      expect(typeof e.silhouette).toBe('boolean');
      expect(Array.isArray(e.tags)).toBe(true);
      if (e.replaces !== undefined) expect(typeof e.replaces === 'string' && e.replaces.length > 0).toBe(true);
      if (e.wreckOf !== undefined) expect(typeof e.wreckOf === 'string' && e.wreckOf.length > 0).toBe(true);
    }
    expect(Array.isArray(manifest.dirSets)).toBe(true);
    for (const ds of manifest.dirSets ?? []) {
      expect([9, 16]).toContain(ds.count);
      expect(ds.base.startsWith('v8s_')).toBe(true);
      expect(typeof ds.replaces === 'string' && ds.replaces.length > 0).toBe(true);
      for (let i = 0; i < ds.count; i++) {
        expect(ids.has(`${ds.base}_d${String(i).padStart(2, '0')}`), `${ds.base}_d${i}`).toBe(true);
      }
    }
  });

  it('roster, direction sets, and pickup animation sets are complete and same-size within each set', () => {
    const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
    const requiredSets: readonly [string, number][] = [
      ['v8s_scout_fighter_d', 16],
      ['v8s_flank_interceptor_d', 16],
      ['v8s_mirage_ace_d', 16],
      ['v8s_dune_skimmer_d', 16],
    ];
    for (const [prefix, n] of requiredSets) {
      const sizes = new Set<string>();
      for (let i = 0; i < n; i++) {
        const id = `${prefix}${String(i).padStart(2, '0')}`;
        const e = byId.get(id);
        expect(e, id).toBeDefined();
        sizes.add(`${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`);
      }
      expect(sizes.size, `${prefix}* size/anchor consistency`).toBe(1);
    }
    const animSets: readonly [string, number][] = [
      ['v8s_infantry_', 2],
      ['v8s_infantry_squad_', 2],
      ['v8s_pickup_power_', 4],
      ['v8s_pickup_bomb_', 4],
      ['v8s_pickup_medal_', 6],
      ['v8s_pickup_1up_', 4],
      ['v8s_pickup_salvage_', 4],
      ['v8s_pickup_fragment_', 4],
      ['v8s_pickup_blueprint_', 4],
      ['v8s_rescue_beacon_', 2],
    ];
    for (const [prefix, n] of animSets) {
      const sizes = new Set<string>();
      for (let i = 0; i < n; i++) {
        const id = `${prefix}${i}`;
        const e = byId.get(id);
        expect(e, id).toBeDefined();
        sizes.add(`${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`);
      }
      expect(sizes.size, `${prefix}* size/anchor consistency`).toBe(1);
    }
    expect(byId.has('v8s_dune_skimmer_wreck')).toBe(true);
  });

  it('every sprite passes palette membership, <=16 colours, zero semi-alpha, and bullet-band exclusion', () => {
    for (const s of sprites) {
      const st = stats(s);
      expect(st.colours.size, `${s.id} colours`).toBeLessThanOrEqual(16);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${s.id} colours outside units.json ramps`).toEqual([]);
      expect(st.semi, `${s.id} semi-transparent pixels`).toBe(0);
      expect(st.forbidden, `${s.id} bullet-band pixels`).toBe(0);
    }
  });

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    if (manifest.imageSha256 !== undefined) expect(sha(png)).toBe(manifest.imageSha256);
    const pin = PINNED[dir]!;
    expect(sha(manifestRaw), `${dir}/manifest.json`).toBe(pin.manifest);
    expect(sha(png), `${dir}/${manifest.image}`).toBe(pin.image);
  });
});

// ── u4: Classic small air pack (c-small, Track S) — same rules as s2-small ───────────────────────────────────────────
describe('v0.8 art bible: Classic small air pack (c-small) [u4]', () => {
  const dir = 'c-small';
  const manifestRaw = readFileSync(resolve(SPRITES, dir, 'manifest.json'));
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
  const png = readFileSync(resolve(SPRITES, dir, manifest.image));
  const img = decodePng(png);
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  const sprites: Sprite[] = manifest.sprites.map((e) => ({
    id: e.id, w: e.w, h: e.h,
    px: (x, y) => {
      if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
      const i = ((e.y + y) * img.width + e.x + x) * 4;
      return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
    },
  }));

  it('manifest v1 schema, pixelScale 1, v8s_ ids, frames in bounds, complete dirSets onto the legacy ids', () => {
    expect(manifest.version).toBe(1);
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8s_'), e.id).toBe(true);
      expect(e.pixelScale).toBe(1);
      expect(e.layer).toBe('L3_AirUnits');
      expect(e.silhouette).toBe(true);
      expect(e.anchorX >= 0 && e.anchorX <= e.w && e.anchorY >= 0 && e.anchorY <= e.h, e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
    }
    expect(byId.size).toBe(manifest.sprites.length);
    const expected: Record<string, string> = {
      v8s_carrier_ace: 'enemy_carrier_ace',
      v8s_aegis_ace: 'enemy_aegis_ace',
      v8s_cryo_interceptor: 'enemy_cryo_interceptor',
      v8s_foundry_interceptor: 'enemy_foundry_interceptor',
    };
    expect(Object.fromEntries((manifest.dirSets ?? []).map((d) => [d.base, d.replaces]))).toEqual(expected);
    for (const ds of manifest.dirSets ?? []) {
      expect(ds.count).toBe(16);
      const sizes = new Set<string>();
      for (let i = 0; i < 16; i++) {
        const e = byId.get(`${ds.base}_d${String(i).padStart(2, '0')}`);
        expect(e, `${ds.base}_d${i}`).toBeDefined();
        sizes.add(`${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`);
      }
      expect(sizes.size, `${ds.base} size/anchor consistency`).toBe(1);
    }
    const pulse = [0, 1, 2, 3].map((i) => byId.get(`v8s_cryo_mine_drone_${i}`));
    expect(pulse.every(Boolean)).toBe(true);
    expect(new Set(pulse.map((e) => `${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`)).size).toBe(1);
    expect(pulse[0]!.replaces).toBe('enemy_cryo_mine_drone');
    expect(manifest.sprites.some((e) => e.id.includes('_m0')), 'authoring masks are not packed').toBe(false);
  });

  it('opaque sizes: fighters 24-28 px, mine drone 16-20 px', () => {
    for (const s of sprites) {
      const [bw, bh] = stats(s).bbox;
      const [lo, hi] = s.id.startsWith('v8s_cryo_mine_drone') ? [16, 20] : [20, 28];
      expect(Math.max(bw, bh), `${s.id} ${bw}x${bh}`).toBeGreaterThanOrEqual(lo);
      expect(Math.max(bw, bh), `${s.id} ${bw}x${bh}`).toBeLessThanOrEqual(hi);
    }
  });

  it('every sprite passes palette membership, <=16 colours, zero semi-alpha, bullet-band exclusion, dark shadow edge', () => {
    for (const s of sprites) {
      const st = stats(s);
      expect(st.colours.size, `${s.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${s.id} colours outside units.json ramps`).toEqual([]);
      expect(st.semi, `${s.id} semi-transparent pixels`).toBe(0);
      expect(st.forbidden, `${s.id} bullet-band pixels`).toBe(0);
      expect(st.litMean, `${s.id} lit edge brighter than shadow edge`).toBeGreaterThan(st.shadowMean);
    }
  });

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(png)).toBe(manifest.imageSha256);
    const pin = PINNED[dir]!;
    expect(sha(manifestRaw), `${dir}/manifest.json`).toBe(pin.manifest);
    expect(sha(png), `${dir}/${manifest.image}`).toBe(pin.image);
  });
});

// ── p1 (wave 4): v0.7 jets pack (v7-planes-jets, Track S): Volt Wasp / Prism Lancer / Cyan Shrike, P1 + P2 ─────────
describe('v0.8 art bible: v0.7 jets pack (v7-planes-jets) [p1]', () => {
  const dir = 'v7-planes-jets';
  const PIN = {
    // p6: re-pinned after P2 white/pale-steel + cyan livery recolour
    manifest: '39e92886972cc481dc17a5f9b7e34e56970378d8f0225565ee6d64c0f84c5aa4',
    image: 'f6390fad6cb899620e4221f4d87ed99f8b8e902d614e25c456dabfeddce749e1',
    // end p6
  };
  const PLANES = { wasp: 'seeker', lancer: 'beam', shrike: 'spread' } as const;
  const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'] as const;
  const manifestRaw = readFileSync(resolve(SPRITES, dir, 'manifest.json'));
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
  const png = readFileSync(resolve(SPRITES, dir, manifest.image));
  const img = decodePng(png);
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  const sprite = (e: Entry): Sprite => ({
    id: e.id, w: e.w, h: e.h,
    px: (x, y) => {
      if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
      const i = ((e.y + y) * img.width + e.x + x) * 4;
      return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
    },
  });

  it('manifest v1, pixelScale 1, v8s_jet_ ids in bounds; every legacy jet id replaced once, same canvas per plane', () => {
    expect(manifest.version).toBe(1);
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8s_jet_'), e.id).toBe(true);
      expect(e.pixelScale).toBe(1);
      expect(e.layer).toBe('L3_AirUnits');
      expect(e.silhouette, e.id).toBe(!e.id.includes('exhaust'));
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
    }
    const replaced = manifest.sprites.filter((e) => e.replaces).map((e) => e.replaces).sort();
    const legacy = Object.values(PLANES).flatMap((k) => [1, 2].flatMap((p) => BANKS.map((b) => `plane_${k}_p${p}_${b}`))).sort();
    expect(replaced).toEqual(legacy);
    for (const [key, legacyKey] of Object.entries(PLANES)) {
      const shapes = new Set<string>();
      for (const p of [1, 2]) for (const b of BANKS) {
        const e = byId.get(`v8s_jet_${key}_p${p}_${b}`);
        expect(e?.replaces, `${key} p${p} ${b}`).toBe(`plane_${legacyKey}_p${p}_${b}`);
        shapes.add(`${e!.w}x${e!.h}@${e!.anchorX},${e!.anchorY}`);
      }
      expect(shapes.size, `${key} canvas/anchor`).toBe(1);
      const ex = [0, 1, 2, 3].map((n) => byId.get(`v8s_jet_${key}_exhaust_${n}`));
      expect(ex.every(Boolean), `${key} exhaust frames`).toBe(true);
      expect(new Set(ex.map((e) => `${e!.w}x${e!.h}@${e!.anchorX},${e!.anchorY}`)).size).toBe(1);
    }
  });

  it('P2 is a pure livery recolour of P1 (identical alpha masks)', () => {
    for (const key of Object.keys(PLANES)) for (const b of BANKS) {
      const a = sprite(byId.get(`v8s_jet_${key}_p1_${b}`)!), c = sprite(byId.get(`v8s_jet_${key}_p2_${b}`)!);
      let diff = 0;
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) if ((a.px(x, y)[3] > 0) !== (c.px(x, y)[3] > 0)) diff++;
      expect(diff, `${key} ${b}`).toBe(0);
    }
  });

  it('plan §3.2 sizes: Wasp smallest (28-30), Lancer long (<=24 x 36-38), Shrike wide (36-38 x <=28)', () => {
    const bb = (k: string) => stats(sprite(byId.get(`v8s_jet_${k}_p1_b0`)!)).bbox;
    const [ww, wh] = bb('wasp'), [lw, lh] = bb('lancer'), [sw, sh] = bb('shrike');
    expect(Math.max(ww, wh)).toBeGreaterThanOrEqual(28);
    expect(Math.max(ww, wh)).toBeLessThanOrEqual(30);
    expect(lw).toBeLessThanOrEqual(24);
    expect(lh).toBeGreaterThanOrEqual(36);
    expect(lh).toBeLessThanOrEqual(38);
    expect(sw).toBeGreaterThanOrEqual(36);
    expect(sw).toBeLessThanOrEqual(38);
    expect(sh).toBeLessThanOrEqual(28);
    expect(ww * wh).toBeLessThan(Math.min(lw * lh, sw * sh));
  });

  it('palette membership, <=16 colours, no semi-alpha, no bullet band; bank frames lit top-left', () => {
    for (const e of manifest.sprites) {
      const st = stats(sprite(e));
      expect(st.colours.size, `${e.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} colours outside units.json ramps`).toEqual([]);
      expect(st.semi, `${e.id} semi-transparent pixels`).toBe(0);
      expect(st.forbidden, `${e.id} bullet-band pixels`).toBe(0);
      if (e.silhouette) {
        expect(st.litMean, `${e.id} lit edge brighter than shadow edge`).toBeGreaterThan(st.shadowMean);
        expect(st.darkEdgeFrac, `${e.id} selective dark edge`).toBeGreaterThan(0.3);
        expect(st.darkEdgeFrac, `${e.id} selective dark edge`).toBeLessThan(0.8);
      }
    }
  });

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(png)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw), `${dir}/manifest.json`).toBe(PIN.manifest);
    expect(sha(png), `${dir}/${manifest.image}`).toBe(PIN.image);
  });
}); // end p1
// p2 (wave 4): v7-planes-props pack (Track S): MK-I Fire Shark + HG-9 Torch Bulwark, P1 Crimson / P2 Amber.
describe('v0.8 art bible: prop planes pack (v7-planes-props) [p2]', () => {
  const dir = 'v7-planes-props';
  const manifestRaw = readFileSync(resolve(SPRITES, dir, 'manifest.json'));
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
  const png = readFileSync(resolve(SPRITES, dir, manifest.image));
  const img = decodePng(png);
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  const sprite = (e: Entry): Sprite => ({
    id: e.id, w: e.w, h: e.h,
    px: (x, y) => {
      if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
      const i = ((e.y + y) * img.width + e.x + x) * 4;
      return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
    },
  });
  const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];
  const PLANES: Record<string, [number, number]> = { flamer: [32, 36], flame: [40, 44] };

  it('manifest v1, v8s_plane_ ids, frames in bounds, `replaces` covers exactly the 20 legacy prop-plane ids', () => {
    expect(manifest.version).toBe(1);
    const replaced: string[] = [];
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8s_plane_'), e.id).toBe(true);
      expect(e.pixelScale).toBe(1);
      expect(e.layer).toBe('L3_AirUnits');
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
      if (e.replaces) replaced.push(e.replaces);
    }
    const expected = Object.keys(PLANES).flatMap((k) => ['p1', 'p2'].flatMap((p) => BANKS.map((b) => `plane_${k}_${p}_${b}`)));
    expect(replaced.sort()).toEqual(expected.sort());
    for (const k of Object.keys(PLANES)) {
      const hulls = ['p1', 'p2'].flatMap((p) => BANKS.map((b) => byId.get(`v8s_plane_${k}_${p}_${b}`)!));
      expect(new Set(hulls.map((e) => `${e.w}x${e.h}:${e.anchorX},${e.anchorY}`)).size, `${k} hull frames`).toBe(1);
      expect(hulls.every((e) => e.silhouette)).toBe(true);
      const props = [0, 1, 2, 3].map((n) => byId.get(`v8s_plane_${k}_prop_${n}`));
      expect(props.every(Boolean), `${k} 4 prop frames`).toBe(true);
      expect(new Set(props.map((e) => `${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`)).size).toBe(1);
    }
  });

  it('hull widths (Fire Shark 32-36, Torch Bulwark 40-44 px at b0), real roll narrows the banked frames', () => {
    for (const [k, [lo, hi]] of Object.entries(PLANES)) {
      const w = (b: string) => stats(sprite(byId.get(`v8s_plane_${k}_p1_${b}`)!)).bbox[0];
      expect(w('b0'), `${k} b0`).toBeGreaterThanOrEqual(lo);
      expect(w('b0'), `${k} b0`).toBeLessThanOrEqual(hi);
      expect(w('bm2')).toBeLessThan(w('b0'));
      expect(w('bp2')).toBeLessThan(w('b0'));
    }
  });

  // p6: P2 recoloured from amber to cool white / pale steel + cyan-teal trim
  it('P1 and P2 share one alpha mask per frame; P1 is crimson, P2 cool cyan/teal-trimmed steel', () => {
    for (const k of Object.keys(PLANES)) for (const b of BANKS) {
      const a = sprite(byId.get(`v8s_plane_${k}_p1_${b}`)!), c = sprite(byId.get(`v8s_plane_${k}_p2_${b}`)!);
      let diff = 0;
      const hues: [number[], number[]] = [[], []];
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
        const p = a.px(x, y), q = c.px(x, y);
        if ((p[3] > 0) !== (q[3] > 0)) diff++;
        for (const [i, px] of [p, q].entries()) {
          const [h, sat, v] = hsv(px[0], px[1], px[2]);
          if (px[3] && sat > 0.5 && v > 0.45) hues[i]!.push(h);
        }
      }
      expect(diff, `${k} ${b} mask`).toBe(0);
      const median = (h: number[]) => h.sort((m, n) => m - n)[h.length >> 1]!;
      const red = median(hues[0]);
      expect(red < 12 || red > 348, `${k} ${b} P1 hue ${red}`).toBe(true);
      expect(median(hues[1]), `${k} ${b} P2 hue`).toBeGreaterThanOrEqual(180);
      expect(median(hues[1]), `${k} ${b} P2 hue`).toBeLessThanOrEqual(225);
    }
  });
  // end p6

  it('every sprite: units.json ramps, <=16 colours, no semi-alpha, no bullet band; hulls lit top-left with a dark shadow edge', () => {
    for (const e of manifest.sprites) {
      const st = stats(sprite(e));
      expect(st.colours.size, `${e.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} colours outside units.json ramps`).toEqual([]);
      expect(st.semi, `${e.id} semi-transparent pixels`).toBe(0);
      expect(st.forbidden, `${e.id} bullet-band pixels`).toBe(0);
      if (e.id.includes('_prop_')) continue;
      expect(st.litMean, `${e.id} lit edge brighter than shadow edge`).toBeGreaterThan(st.shadowMean);
      expect(st.darkEdgeFrac, `${e.id} dark-edge fraction`).toBeGreaterThanOrEqual(0.3);
    }
  });

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(png)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw), `${dir}/manifest.json`).toBe(P2_PINNED.manifest);
    expect(sha(png), `${dir}/${manifest.image}`).toBe(P2_PINNED.image);
  });
});
// p6: re-pinned after P2 white/pale-steel + cyan livery recolour
const P2_PINNED = { manifest: 'f7db6d78df98522ad057dc7b3f0059f612b38767bdd8d25db8099ecd780f9ff0', image: '282fba592952a3c9aac211f43171fe08884b27298b4937118969fdee6261a86e' };
// end p6
// end p2
