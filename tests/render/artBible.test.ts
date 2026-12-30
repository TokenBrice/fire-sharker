// v0.8 art-bible QA gate (IMPLEMENTATION_PLAN_V0.8.md §3.1, §5.2): mechanically checkable rules for every
// committed pilot sprite pack under assets/sprites/pilot-*/ (tracks L, S and P; absent packs are skipped).
// Never runs a generator; reads the committed PNG + manifest only.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '../../src/render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const SPRITES = resolve(ROOT, 'assets/sprites');

/** Pinned hashes of committed packs (update deliberately when the art changes). */
const PINNED: Readonly<Record<string, { manifest: string; image: string }>> = {
  // r2-w1b: re-pinned s2-small after NB3 glossy beveled pickups (32 frames)
  's2-small': {
    manifest: '575960bf85fd20a79c821d6b392c44383600e2c584c8e5966b157735fc6bdf5a',
    image: '30f1b9f7db880a97e2a9cbd2b4d5becf88ea236d231c2d72cc5c96ab2f323239',
  }, // end r2-w1b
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
const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];
/** Every colour + audit path (raw, CVD modes, high contrast) that lands in the enemy-bullet band. */
const bandLeaks = (colours: Iterable<string>): string[] => [...colours].flatMap((c) => {
  const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return AUDIT_PATHS.filter(([, m]) => {
    const [mr, mg, mb] = m ? applyColorMatrix(m, r, g, b) : [r, g, b];
    return isInForbiddenBulletBand(mr, mg, mb);
  }).map(([path]) => `${c} ${path}`);
});

function meanInteriorOklab(s: Sprite): readonly [number, number, number] {
  const toLin = (c: number) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  let L = 0, a = 0, b = 0, n = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const [r, g, bl, alpha] = s.px(x, y);
    if (!alpha || hex(r, g, bl) === OUTLINE) continue;
    const rl = toLin(r), gl = toLin(g), bll = toLin(bl);
    const l = Math.cbrt(0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bll);
    const m = Math.cbrt(0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bll);
    const sv = Math.cbrt(0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bll);
    L += 100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * sv);
    a += 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * sv);
    b += 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * sv);
    n++;
  }
  return [L / n, a / n, b / n];
}
const oklabDist = (x: readonly [number, number, number], y: readonly [number, number, number]) =>
  Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);

interface Sprite { id: string; w: number; h: number; px: (x: number, y: number) => [number, number, number, number] }

function stats(s: Sprite) {
  const colours = new Set<string>();
  let orphans = 0, semi = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const [r, g, b, a] = s.px(x, y);
    if (a === 0) continue;
    if (a !== 255) semi++;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    colours.add(hex(r, g, b));
    const v = hsv(r, g, b)[2];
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
    colours, orphans, semi, darkEdgeFrac: edge ? darkEdge / edge : 0,
    litMean: litN ? litV / litN : 0, shadowMean: shN ? shV / shN : 0,
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as [number, number],
  };
}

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
      expect(bandLeaks(st.colours), `${s.id} bullet-band colours`).toEqual([]);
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
      expect(bandLeaks(st.colours), `${s.id} bullet-band colours`).toEqual([]);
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
    // d100: re-pinned v7-planes-jets after per-plane signature P1 + high-contrast P2 liveries (40 frames)
    manifest: '93f793d057f369e5a3daaf3ab8dd5964fb8dabe93627147ecd727a5d2ff5ae45',
    image: '8f06e2b16e348743d3fd291e08e76910f511701f49254a72e472ba9bd8da226a',
    // end d100
  };
  const PLANES = { wasp: 'seeker', lancer: 'beam', shrike: 'spread', chakram: 'chakram' } as const;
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

  it('P2 is a pure livery recolour of P1 (identical alpha masks) and D-100 liveries separate P1 pairs and P1↔P2', () => {
    const keys = Object.keys(PLANES);
    for (const key of keys) for (const b of BANKS) {
      const a = sprite(byId.get(`v8s_jet_${key}_p1_${b}`)!), c = sprite(byId.get(`v8s_jet_${key}_p2_${b}`)!);
      let diff = 0;
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) if ((a.px(x, y)[3] > 0) !== (c.px(x, y)[3] > 0)) diff++;
      expect(diff, `${key} ${b}`).toBe(0);
    }
    const p1Labs = keys.map((k) => [k, meanInteriorOklab(sprite(byId.get(`v8s_jet_${k}_p1_b0`)!))] as const);
    for (const [k, lab1] of p1Labs) {
      const lab2 = meanInteriorOklab(sprite(byId.get(`v8s_jet_${k}_p2_b0`)!));
      expect(oklabDist(lab1, lab2), `${k} P1<->P2 OKLab dE`).toBeGreaterThanOrEqual(10);
    }
    for (let i = 0; i < p1Labs.length; i++) for (let j = i + 1; j < p1Labs.length; j++) {
      expect(
        oklabDist(p1Labs[i]![1], p1Labs[j]![1]),
        `${p1Labs[i]![0]} vs ${p1Labs[j]![0]} P1 OKLab dE`,
      ).toBeGreaterThanOrEqual(12);
    }
  });

  it('plan §3.2 sizes: Wasp smallest (28-30), Lancer long (<=24 x 36-38), Shrike wide (36-38 x <=28), Glaive agile forward-swept (28-34 x 18-24)', () => {
    const bb = (k: string) => stats(sprite(byId.get(`v8s_jet_${k}_p1_b0`)!)).bbox;
    const [ww, wh] = bb('wasp'), [lw, lh] = bb('lancer'), [sw, sh] = bb('shrike'), [cw, ch] = bb('chakram');
    expect(Math.max(ww, wh)).toBeGreaterThanOrEqual(28);
    expect(Math.max(ww, wh)).toBeLessThanOrEqual(30);
    expect(lw).toBeLessThanOrEqual(24);
    expect(lh).toBeGreaterThanOrEqual(36);
    expect(lh).toBeLessThanOrEqual(38);
    expect(sw).toBeGreaterThanOrEqual(36);
    expect(sw).toBeLessThanOrEqual(38);
    expect(sh).toBeLessThanOrEqual(28);
    expect(cw).toBeGreaterThanOrEqual(28);
    expect(cw).toBeLessThanOrEqual(34);
    expect(ch).toBeGreaterThanOrEqual(18);
    expect(ch).toBeLessThanOrEqual(24);
    expect(ww * wh).toBeLessThan(Math.min(lw * lh, sw * sh));
  });

  it('palette membership, <=16 colours, no semi-alpha, no bullet band; bank frames lit top-left', () => {
    for (const e of manifest.sprites) {
      const st = stats(sprite(e));
      expect(st.colours.size, `${e.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} colours outside units.json ramps`).toEqual([]);
      expect(st.semi, `${e.id} semi-transparent pixels`).toBe(0);
      expect(bandLeaks(st.colours), `${e.id} bullet-band colours`).toEqual([]);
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

  // d100: per-plane signature P1 + high-contrast P2 liveries (MK-I Fire Shark crimson/steel-cyan; HG-9 Iron Bastion gunmetal+brass/steel-teal)
  it('P1 and P2 share one alpha mask per frame; D-100 liveries preserve Fire Shark crimson, Iron Bastion 0-blue gunmetal+brass, and strong P1↔P2 separation', () => {
    for (const k of Object.keys(PLANES)) for (const b of BANKS) {
      const a = sprite(byId.get(`v8s_plane_${k}_p1_${b}`)!), c = sprite(byId.get(`v8s_plane_${k}_p2_${b}`)!);
      let diff = 0;
      let ironBastionBlue = 0;
      const hues: [number[], number[]] = [[], []];
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
        const p = a.px(x, y), q = c.px(x, y);
        if ((p[3] > 0) !== (q[3] > 0)) diff++;
        if (k === 'flame' && p[3] && p[2] > p[0] + 24 && p[2] > p[1] + 16) ironBastionBlue++;
        for (const [i, px] of [p, q].entries()) {
          const [h, sat, v] = hsv(px[0], px[1], px[2]);
          if (px[3] && sat > 0.5 && v > 0.45) hues[i]!.push(h);
        }
      }
      expect(diff, `${k} ${b} mask`).toBe(0);
      expect(ironBastionBlue, `${k} ${b} P1 zero blue`).toBe(0);
      if (k === 'flamer') {
        const median = (h: number[]) => h.sort((m, n) => m - n)[h.length >> 1]!;
        const red = median(hues[0]);
        expect(red < 12 || red > 348, `${k} ${b} P1 hue ${red}`).toBe(true);
        expect(median(hues[1]), `${k} ${b} P2 hue`).toBeGreaterThanOrEqual(180);
        expect(median(hues[1]), `${k} ${b} P2 hue`).toBeLessThanOrEqual(225);
      }
    }
    const flamer1 = meanInteriorOklab(sprite(byId.get('v8s_plane_flamer_p1_b0')!));
    const flamer2 = meanInteriorOklab(sprite(byId.get('v8s_plane_flamer_p2_b0')!));
    const flame1 = meanInteriorOklab(sprite(byId.get('v8s_plane_flame_p1_b0')!));
    const flame2 = meanInteriorOklab(sprite(byId.get('v8s_plane_flame_p2_b0')!));
    expect(oklabDist(flamer1, flamer2), 'flamer P1<->P2 OKLab dE').toBeGreaterThanOrEqual(15);
    expect(oklabDist(flame1, flame2), 'flame P1<->P2 OKLab dE').toBeGreaterThanOrEqual(14);
    expect(oklabDist(flamer1, flame1), 'flamer vs flame P1 OKLab dE').toBeGreaterThanOrEqual(12);

    // Cross-pack D-100 check: all 4 jet P1 hulls stay cleanly separated (OKLab ΔE >= 12) from both prop P1 hulls.
    const jetsManifest = JSON.parse(readFileSync(resolve(SPRITES, 'v7-planes-jets', 'manifest.json'), 'utf8')) as Manifest;
    const jetsImg = decodePng(readFileSync(resolve(SPRITES, 'v7-planes-jets', jetsManifest.image)));
    const jetById = new Map(jetsManifest.sprites.map((e) => [e.id, e]));
    const jetSprite = (e: Entry): Sprite => ({
      id: e.id, w: e.w, h: e.h,
      px: (x, y) => {
        if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
        const i = ((e.y + y) * jetsImg.width + e.x + x) * 4;
        return [jetsImg.data[i]!, jetsImg.data[i + 1]!, jetsImg.data[i + 2]!, jetsImg.data[i + 3]!];
      },
    });
    for (const jetKey of ['wasp', 'lancer', 'shrike', 'chakram'] as const) {
      const jetLab = meanInteriorOklab(jetSprite(jetById.get(`v8s_jet_${jetKey}_p1_b0`)!));
      expect(oklabDist(jetLab, flamer1), `${jetKey} vs flamer P1 OKLab dE`).toBeGreaterThanOrEqual(12);
      expect(oklabDist(jetLab, flame1), `${jetKey} vs flame P1 OKLab dE`).toBeGreaterThanOrEqual(12);
    }
  });
  // end d100

  it('every sprite: units.json ramps, <=16 colours, no semi-alpha, no bullet band; hulls lit top-left with a dark shadow edge', () => {
    for (const e of manifest.sprites) {
      const st = stats(sprite(e));
      expect(st.colours.size, `${e.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} colours outside units.json ramps`).toEqual([]);
      expect(st.semi, `${e.id} semi-transparent pixels`).toBe(0);
      expect(bandLeaks(st.colours), `${e.id} bullet-band colours`).toEqual([]);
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
// d100: re-pinned v7-planes-props after HG-9 Iron Bastion battleship gunmetal+brass P1 + pale-steel+teal P2 livery (20 frames)
const P2_PINNED = { manifest: '7f71bb9a6bdb1d6eb6c2a6329d636ff0dfced51dd4e83780ab0ff9da0962dfd3', image: '53f8e25b6ac45ed6fd7fff55897e7e758568488bfaecd9ceb8e5ddd59c621eda' };
// end d100
// end p2
