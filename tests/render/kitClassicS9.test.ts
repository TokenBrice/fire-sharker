// v0.8 Classic Stage 9 "Glacier Pipe" terrain kit + decorative landmark pack (task k9): palette rules, kit index
// schema and completeness (Wang sets, weave frames, pipeline pieces), palette lock, bullet-band ban, landmark rules
// (plan §3.1) and pinned hashes. Reads the committed files only; never runs tools/artgen/stages/classic_s9.mjs.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '../../src/render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const sha = (rel: string) => createHash('sha256').update(readFileSync(resolve(ROOT, rel))).digest('hex');

/** Update deliberately when the art changes (`node tools/artgen/stages/classic_s9.mjs build`). */
const PINNED = {
  palette: '2e1c2ef4b8c3d2f02259df0e588e6fd431edbc792989231d4f6a6a5332e751d1', // p3: dark blue-black basalt rock ramp
  kitImage: '249264b1be67eb953714a3211db85bc44a524137b9bba1e20a9b9ac0316cfbf6',
  kitIndex: 'cb20fc40d0b2769f584dd4a00e32dfe3ea230ac37d30df42cbcf2695397f6834',
  // g4-c: re-pinned classic_s9-landmarks (supply_huts, snowcat_wreck, mast shed+tank polish)
  lmImage: '6abc0b4455700f12badcacd7edf7c3e8d01180ccbefa6a8f66968825c95df316',
  lmManifest: 'd6c463cd0be7996905e3e7ec88f32dec810a780c99ba265ff056368dbc77c82e',
  // end g4-c
};
/** Translucent cast shadow tint baked into overlay pipe tiles; landmarks use unified #0b0d1a @ 150 (a5 #18). */
const SHADOW_SNOW = '#0b4378';
const SHADOW_LM = '#0b0d1a';
const SHADOW_WATER = '#03101a';

interface Palette { stage: string; shared: { black: string }; water: string[]; ice: string[]; ground: string[]; snowfx: string[]; structures: Record<string, string[]> }
interface Tile {
  index: number; id: string; x: number; y: number; w: number; h: number; material: string; variant: number; kind: string;
  transitionPair: string | null; maskBits: number | null; frame?: number; ground?: string; block?: { id: string; cols: number; rows: number; bx: number; by: number };
}
interface Kit { version: number; stage: string; palette: string; image: string; tileSize: number; pixelScale: number; tileCount: number; imageSha256: string; tiles: Tile[] }
interface Sprite { id: string; x: number; y: number; w: number; h: number; layer: string; pixelScale: number; silhouette: boolean; tags: string[]; shadowTint: string }
interface Manifest { version: number; image: string; imageSha256: string; sprites: Sprite[] }

const pal = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s9.json'), 'utf8')) as Palette;
const kit = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s9/kit.json'), 'utf8')) as Kit;
const kitImg = decodePng(readFileSync(resolve(ROOT, 'assets/tiles/classic_s9', kit.image)));
const LM_DIR = 'assets/sprites/classic_s9-landmarks';
const manifest = JSON.parse(readFileSync(resolve(ROOT, LM_DIR, 'manifest.json'), 'utf8')) as Manifest;
const lmImg = decodePng(readFileSync(resolve(ROOT, LM_DIR, manifest.image)));

const ALL = new Set<string>([pal.shared.black, ...pal.water, ...pal.ice, ...pal.ground, ...pal.snowfx /* f4: drift crest */, ...Object.values(pal.structures).flat()].map((c) => c.toLowerCase()));
const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
function hsv(h: string): [number, number, number] {
  const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hue = 0;
  if (d) hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hue * 60 + 360) % 360, mx ? d / mx : 0, mx];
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
function pixels(img: { width: number; data: Uint8Array }, x0: number, y0: number, w: number, h: number) {
  const out: { x: number; y: number; hex: string; a: number }[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y0 + y) * img.width + x0 + x) * 4;
    out.push({ x, y, hex: hex(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!), a: img.data[i + 3]! });
  }
  return out;
}

describe('Classic Stage 9 palette (assets/palettes/classic_s9.json)', () => {
  it('3 terrain sub-palettes of <= 15 colours + shared black, nothing in the bullet band', () => {
    expect(pal.stage).toBe('classic_s9');
    for (const sub of [pal.water, pal.ice, pal.ground]) expect(sub.length).toBeLessThanOrEqual(15);
    expect(bandLeaks(ALL)).toEqual([]);
  });
  it('snow body is a calm cool ice-grey-white (V 0.78-0.86, not blinding) and ice shadows stay out of hue 280-340', () => {
    const snow = pal.ice.slice(0, 6), ice = pal.ice.slice(6);
    // f4 (n1 #3): body S5 about V 0.83 (was #eae9de, V 0.92); the drift crest (snowfx[0]) stays <= V 0.90
    for (const c of snow.slice(4)) { const v = hsv(c)[2]; expect(v).toBeGreaterThanOrEqual(0.78); expect(v).toBeLessThanOrEqual(0.86); }
    expect(hsv(pal.snowfx[0]!)[2]).toBeLessThanOrEqual(0.9);
    for (const c of snow) expect(hsv(c)[1], c).toBeLessThan(0.55); // cool grey, not blue
    for (const c of [...snow.slice(0, 3), ...ice]) { const hu = hsv(c)[0]; expect(hu >= 280 && hu <= 340, c).toBe(false); expect(hu).toBeGreaterThan(185); }
  });
});

describe('Classic Stage 9 terrain kit (assets/tiles/classic_s9)', () => {
  it('index schema: v1, 16 px tiles at pixelScale 1, every tile inside the sheet on the 16 px grid', () => {
    expect(kit.version).toBe(1);
    expect(kit.stage).toBe('classic_s9');
    expect(kit.palette).toBe('assets/palettes/classic_s9.json');
    expect(kit.tileSize).toBe(16);
    expect(kit.pixelScale).toBe(1);
    expect(kit.tileCount).toBe(kit.tiles.length);
    expect(new Set(kit.tiles.map((t) => t.id)).size).toBe(kit.tiles.length);
    kit.tiles.forEach((t, i) => {
      expect(t.index).toBe(i);
      for (const v of [t.x, t.y, t.w, t.h]) expect(v % 16).toBe(0);
      expect(t.x + t.w).toBeLessThanOrEqual(kitImg.width);
      expect(t.y + t.h).toBeLessThanOrEqual(kitImg.height);
    });
  });
  it('organic base tiles: snow x4+, sastrugi, bare ice x3, crevasse blocks, rock, floes', () => {
    const count = (f: (t: Tile) => boolean) => kit.tiles.filter(f).length;
    expect(count((t) => t.kind === 'base' && t.material === 'snow')).toBeGreaterThanOrEqual(4);
    expect(count((t) => t.kind === 'base' && t.material === 'bare_ice')).toBeGreaterThanOrEqual(3);
    expect(count((t) => t.kind === 'base' && t.material === 'rock')).toBeGreaterThanOrEqual(1);
    expect(count((t) => t.block?.id.startsWith('sastrugi') === true)).toBeGreaterThanOrEqual(9);
    expect(count((t) => t.block?.id.startsWith('crevasse') === true)).toBeGreaterThanOrEqual(9);
    expect(count((t) => t.material === 'ice_floe')).toBeGreaterThanOrEqual(4);
    for (const t of kit.tiles.filter((x) => x.block)) {
      const parts = kit.tiles.filter((x) => x.block?.id === t.block!.id && (x.frame ?? 0) === (t.frame ?? 0));
      expect(parts.length).toBe(t.block!.cols * t.block!.rows);
    }
  });
  it('four complete Wang corner sets (16 masks each)', () => {
    for (const pair of ['ice_snow', 'snow_rock', 'water_snow', 'concrete_snow']) {
      const masks = kit.tiles.filter((t) => t.kind === 'transition' && t.transitionPair === pair).map((t) => t.maskBits).sort((a, b) => a! - b!);
      expect(masks, pair).toEqual([...Array(16).keys()]);
    }
  });
  it('fjord weave: 48 px pattern in 4 frames plus the dark zone', () => {
    for (let f = 0; f < 4; f++) expect(kit.tiles.filter((t) => t.block?.id === 'fjord_weave' && t.frame === f).length).toBe(9);
    expect(kit.tiles.filter((t) => t.block?.id === 'fjord_weave_dark').length).toBe(9);
  });
  it('coded pipelines (straight, corners, tees, caps, trestle, valve) on snow, concrete and as overlay; walkways', () => {
    for (const g of ['snow', 'concrete', 'overlay']) {
      for (const n of ['h', 'v', 'elbow_ne', 'elbow_nw', 'elbow_se', 'elbow_sw', 'tee_nes', 'tee_nws', 'tee_new', 'tee_sew', 'cross', 'cap_n', 'cap_e', 'cap_s', 'cap_w', 'h_trestle', 'v_trestle', 'h_valve', 'v_valve']) {
        expect(kit.tiles.some((t) => t.id === `pipe_${n}_${g}`), `pipe_${n}_${g}`).toBe(true);
      }
    }
    for (const g of ['snow', 'concrete']) for (const n of ['h', 'v', 'cross']) expect(kit.tiles.some((t) => t.id === `walkway_${n}_${g}`)).toBe(true);
  });
  it('palette-locked: opaque pixels are stage colours, translucent pixels only the baked overlay shadow, no bullet band', () => {
    const allowedAlpha = new Set([0, 255]);
    for (const t of kit.tiles) {
      const cols = new Set<string>();
      for (const p of pixels(kitImg, t.x, t.y, t.w, t.h)) {
        if (p.a === 255) { cols.add(p.hex); continue; }
        if (allowedAlpha.has(p.a)) continue;
        expect(t.ground === 'overlay', `${t.id} translucent`).toBe(true);
        expect([p.hex, p.a]).toEqual([SHADOW_SNOW, 178]);
      }
      expect([...cols].filter((c) => !ALL.has(c)), `${t.id} off-palette colours`).toEqual([]);
      expect(bandLeaks(cols), `${t.id} bullet band`).toEqual([]);
      if (t.kind !== 'decal' && t.ground !== 'overlay') expect(pixels(kitImg, t.x, t.y, t.w, t.h).every((p) => p.a === 255), `${t.id} opaque`).toBe(true);
    }
  });
  it('asset hashes', () => {
    expect(sha('assets/palettes/classic_s9.json')).toBe(PINNED.palette);
    expect(sha('assets/tiles/classic_s9/kit.png')).toBe(PINNED.kitImage);
    expect(kit.imageSha256).toBe(PINNED.kitImage);
    expect(sha('assets/tiles/classic_s9/kit.json')).toBe(PINNED.kitIndex);
  });
});

describe('Classic Stage 9 landmark pack (assets/sprites/classic_s9-landmarks)', () => {
  const TYPES = ['silo_a', 'silo_b', 'pump_station', 'derrick', 'mast', 'supply_huts', 'snowcat_wreck', 'nunatak']; // f4: icebreaker dropped (no water)
  it('is listed in packs.json; manifest v1, decorative L0 sprites at pixelScale 1, v8p_lm_s9_ ids', () => {
    const packs = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] };
    expect(packs.packs).toContain('classic_s9-landmarks');
    expect(manifest.version).toBe(1);
    expect(manifest.sprites.map((s) => s.id).sort()).toEqual(TYPES.map((t) => `v8p_lm_s9_${t}`).sort());
    for (const s of manifest.sprites) {
      expect(s.layer).toBe('L0_Terrain');
      expect(s.pixelScale).toBe(1);
      expect(s.silhouette).toBe(false);
      expect(s.tags).toEqual(expect.arrayContaining(['landmark', 'decorative', 'classic_s9']));
      expect(s.x + s.w).toBeLessThanOrEqual(lmImg.width);
      expect(s.y + s.h).toBeLessThanOrEqual(lmImg.height);
    }
  });
  for (const s of manifest.sprites) {
    it(`${s.id}: <= 16 stage colours, hard shadow baked lower-right, nothing in the bullet band`, () => {
      const px = pixels(lmImg, s.x, s.y, s.w, s.h);
      const opaque = px.filter((p) => p.a === 255);
      const cols = new Set(opaque.map((p) => p.hex));
      expect(cols.size).toBeLessThanOrEqual(15); // f4: <= 16 counting the baked shadow tint
      for (const c of cols) expect(ALL.has(c), `${s.id} ${c}`).toBe(true);
      expect(bandLeaks(cols), `${s.id} bullet band`).toEqual([]);
      const shadow = px.filter((p) => p.a > 0 && p.a < 255);
      const tint = s.shadowTint === 'water' ? SHADOW_WATER : SHADOW_LM;
      for (const p of shadow) { expect(p.hex).toBe(tint); expect(p.a).toBe(150); }
      expect(shadow.length).toBeGreaterThan(opaque.length * 0.05);
      // the shadow sits lower-right of the body: its centroid is right of and below the opaque centroid
      const c = (a: typeof px): [number, number] => [a.reduce((t, p) => t + p.x, 0) / a.length, a.reduce((t, p) => t + p.y, 0) / a.length];
      const [ox, oy] = c(opaque), [sx, sy] = c(shadow);
      expect(sx).toBeGreaterThan(ox);
      expect(sy).toBeGreaterThan(oy);
    });
  }
  it('asset hashes', () => {
    expect(sha(`${LM_DIR}/landmarks.png`)).toBe(PINNED.lmImage);
    expect(manifest.imageSha256).toBe(PINNED.lmImage);
    expect(sha(`${LM_DIR}/manifest.json`)).toBe(PINNED.lmManifest);
  });
});
