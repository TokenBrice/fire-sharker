// Core Sector 6 ("Sky Citadel Otakebi", task g6) terrain tile kit builder:
// Cached PixelLab outputs -> cleaned, palette-locked 16x16 tiles + Wang corner sets + quilted 48x48 macro blocks.
//   node tools/artgen/stages/core_s6_kit.mjs
// Writes assets/tiles/core_s6/{kit.png,kit.json}. Deterministic given the raw cache
// (agents/graphics-review/phase1/p1c/raw/core_s6, gitignored; see core_s6_pixellab.mjs).
//
// EVERY tile in this kit represents Plane 1 (deep cerulean-indigo sky + faint distant land/sea patchwork)
// or Plane 2 (two-tier cumulus cloud banks with warm-cream sunlit tops & cool blue-grey shadowed undersides)
// and is strictly locked to the `sky` sub-palette (100% inside waterCodes = cloud_abyss).
// Plane 3 (the Sky Citadel flying fortress deck) is coded exact geometry in tools/artgen/stages/core_s6_deck.mjs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  buildPaletteEntries,
  cleanImage,
  hexToRgb,
  isForbiddenMagenta,
  quantiseToPalette,
  removeOrphanPixels,
} from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G6_RAW } from './core_s6_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/core_s6.json';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));

const SKY_VOID = P.sky.slice(0, 5);   // S0..S4 (#08122b .. #2452a6)
const SKY_LAND = P.sky.slice(5, 8);   // S5..S7 (#0f2438 .. #1f4452)
const CLOUD = P.sky.slice(8, 14);     // C0..C5 (#1d3564 .. #e2dac0)

const SUBS = {
  sky: buildPaletteEntries(SKY_VOID.slice(0, 4)),
  sky_land: buildPaletteEntries([SKY_VOID[0], SKY_VOID[1], SKY_VOID[2], SKY_LAND[0], SKY_LAND[1], SKY_LAND[2]]),
  cloud_lo: buildPaletteEntries([CLOUD[0], CLOUD[1], CLOUD[2], CLOUD[3]]),
  cloud_hi: buildPaletteEntries([CLOUD[1], CLOUD[2], CLOUD[3], CLOUD[4], CLOUD[5]]),
  sky_cloud: buildPaletteEntries([SKY_VOID[1], SKY_VOID[2], SKY_VOID[3], ...CLOUD]),
  sky_cloud_lo: buildPaletteEntries([SKY_VOID[1], SKY_VOID[2], SKY_VOID[3], CLOUD[0], CLOUD[1], CLOUD[2], CLOUD[3]]),
  cloud_lo_cloud_hi: buildPaletteEntries([...CLOUD]),
};

const raw = (rel) => readPng(join(G6_RAW, rel));

function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    const s = ((y + r) * img.width + x) * 4;
    data.set(img.data.subarray(s, s + w * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

/** Min-cut quilt a square image (>= 60x60) into a seamless 48x48 periodic macro block (zero wrap seams). */
function quilt48Rgba(src) {
  const n = Math.min(src.width, src.height);
  if (n < 56) throw new Error(`quilt48Rgba needs >= 56px image, got ${n}`);
  const OV = n - 48;
  const lum = (im, x, y) => {
    const o = (y * im.width + x) * 4;
    return 0.3 * im.data[o] + 0.59 * im.data[o + 1] + 0.11 * im.data[o + 2];
  };
  const cut = (getDiff, len) => {
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = getDiff(x, 0);
    for (let y = 1; y < len; y++) {
      for (let x = 0; x < OV; x++) {
        let best = Infinity, bd = 0;
        for (const d of [-1, 0, 1]) {
          const xx = x + d;
          if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; }
        }
        E[y][x] = best + getDiff(x, y);
        B[y][x] = bd;
      }
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  // Horizontal wrap cut
  const colCut = cut((x, y) => Math.abs(lum(src, x, y) - lum(src, x + 48, y)), n);
  const mid = { width: 48, height: n, data: new Uint8Array(48 * n * 4) };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 48; x++) {
      const sx = x < colCut[y] ? x + 48 : x;
      const so = (y * src.width + sx) * 4;
      mid.data.set(src.data.subarray(so, so + 4), (y * 48 + x) * 4);
    }
  }
  // Vertical wrap cut
  const rowCut = cut((y, x) => Math.abs(lum(mid, x, y) - lum(mid, x, y + 48)), 48);
  const out = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const sy = y < rowCut[x] ? y + 48 : y;
      const so = (sy * 48 + x) * 4;
      out.data.set(mid.data.subarray(so, so + 4), (y * 48 + x) * 4);
    }
  }
  return out;
}

const cornerMask = (c) =>
  (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const maskCorners = (m) => ({
  NW: m & 1 ? 'upper' : 'lower',
  NE: m & 2 ? 'upper' : 'lower',
  SW: m & 4 ? 'upper' : 'lower',
  SE: m & 8 ? 'upper' : 'lower',
});

function wangTiles(key) {
  const meta = JSON.parse(readFileSync(join(G6_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

const entries = [];
function pushTile({ id, material, variant = 0, kind = 'base', pair = null, mask = null, img, src, sub, seamless = false, orphans = 1 }) {
  const res = cleanImage(img, {
    targetW: 16,
    targetH: 16,
    paletteEntries: SUBS[sub],
    seamless,
    seamBlendPx: seamless ? 1 : 0,
    orphanPasses: orphans,
  });
  const out = res.image;
  // Verify every pixel is opaque, in P.sky, and magenta-free
  const allowed = new Set(P.sky.map((h) => h.toLowerCase()));
  for (let p = 0; p < 256; p++) {
    const o = p * 4;
    const r = out.data[o], g = out.data[o + 1], b = out.data[o + 2];
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    if (!allowed.has(hex)) throw new Error(`${id}: colour ${hex} outside core_s6 sky palette`);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${id}: forbidden magenta`);
  }
  entries.push({
    id,
    material,
    variant,
    kind,
    transitionPair: pair,
    maskBits: mask,
    corners: mask === null ? null : maskCorners(mask),
    rawSource: src,
    img: out,
  });
}

// ── 1. Load curated Wang tilesets ──────────────────────────────────────────────────────────────────────────────
const tsSkyCloud = wangTiles('g6_ts_sky_cloud_a');
const tsSkyCloudLo = wangTiles('g6_ts_sky_cloud_lo');
const tsCloudHi = wangTiles('g6_ts_cloud_hi_a');

// Base flat tiles directly from the linked Wang endpoints (guarantees 100% seamless colour match with transitions!)
pushTile({
  id: 'sky_v0',
  material: 'sky',
  variant: 0,
  img: readPng(tsSkyCloud.get(0).file),
  src: 'g6_ts_sky_cloud_a/mask0',
  sub: 'sky',
  seamless: true,
  orphans: 1,
});
pushTile({
  id: 'cloud_lo_v0',
  material: 'cloud_lo',
  variant: 0,
  img: readPng(tsCloudHi.get(0).file),
  src: 'g6_ts_cloud_hi_a/mask0',
  sub: 'cloud_lo',
  seamless: true,
  orphans: 1,
});
pushTile({
  id: 'cloud_hi_v0',
  material: 'cloud_hi',
  variant: 0,
  img: readPng(tsSkyCloud.get(15).file),
  src: 'g6_ts_sky_cloud_a/mask15',
  sub: 'cloud_hi',
  seamless: true,
  orphans: 1,
});
pushTile({
  id: 'cloud_hi_v1',
  material: 'cloud_hi',
  variant: 1,
  img: readPng(tsCloudHi.get(15).file),
  src: 'g6_ts_cloud_hi_a/mask15',
  sub: 'cloud_hi',
  seamless: true,
  orphans: 1,
});

// ── 2. Quilted 48x48 (3x3) macro blocks from curated PixelLab 64x64 patches ─────────────────────────────────────
// 2A. Distant dark land/sea patchwork far below (deframed 60x60 -> quilted 48x48 -> locked to dark SKY_VOID + SKY_LAND)
{
  const srcImg = crop(raw('g6_patch_sky_land_b/raw_7.png'), 2, 2, 60, 60);
  let q = quilt48Rgba(srcImg);
  q = quantiseToPalette(q, SUBS.sky_land, { lWeight: 1.2 });
  q = removeOrphanPixels(q, { wrap: true, passes: 2 });
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      pushTile({
        id: `sky_land_${tx}_${ty}`,
        material: 'sky_land',
        variant: ty * 3 + tx,
        img: crop(q, tx * 16, ty * 16, 16, 16),
        src: `g6_patch_sky_land_b/raw_7.png[${tx},${ty}]`,
        sub: 'sky_land',
        seamless: false,
        orphans: 0,
      });
    }
  }
}

// 2B. Sculpted warm-cream sunlit cumulus billow macro block (deframed 60x60 -> quilted 48x48 -> locked to CLOUD[1..5])
{
  const srcImg = crop(raw('g6_patch_cloud_a/raw_2.png'), 2, 2, 60, 60);
  let q = quilt48Rgba(srcImg);
  q = quantiseToPalette(q, SUBS.cloud_hi, { lWeight: 1.15 });
  q = removeOrphanPixels(q, { wrap: true, passes: 2 });
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      pushTile({
        id: `cloud_macro_${tx}_${ty}`,
        material: 'cloud_macro',
        variant: ty * 3 + tx,
        img: crop(q, tx * 16, ty * 16, 16, 16),
        src: `g6_patch_cloud_a/raw_2.png[${tx},${ty}]`,
        sub: 'cloud_hi',
        seamless: false,
        orphans: 0,
      });
    }
  }
}

// 2C. Calm lower cool-slate cloud macro block (from g6_patch_cloud_b/raw_5.png, locked to CLOUD[0..3])
{
  const srcImg = crop(raw('g6_patch_cloud_b/raw_5.png'), 2, 2, 60, 60);
  let q = quilt48Rgba(srcImg);
  q = quantiseToPalette(q, SUBS.cloud_lo, { lWeight: 1.15 });
  q = removeOrphanPixels(q, { wrap: true, passes: 2 });
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      pushTile({
        id: `cloud_lo_macro_${tx}_${ty}`,
        material: 'cloud_lo_macro',
        variant: ty * 3 + tx,
        img: crop(q, tx * 16, ty * 16, 16, 16),
        src: `g6_patch_cloud_b/raw_5.png[${tx},${ty}]`,
        sub: 'cloud_lo',
        seamless: false,
        orphans: 0,
      });
    }
  }
}

// ── 3. Wang corner transitions (masks 1..14) ───────────────────────────────────────────────────────────────────
function pushWang(pair, byMask, srcKey, sub) {
  for (let m = 1; m < 15; m++) {
    const t = byMask.get(m);
    if (!t) throw new Error(`${srcKey}: missing mask ${m}`);
    pushTile({
      id: `wang_${pair}_m${String(m).padStart(2, '0')}`,
      material: pair,
      variant: m,
      kind: 'transition',
      pair,
      mask: m,
      img: readPng(t.file),
      src: `${srcKey}/mask${m}`,
      sub,
      seamless: false,
      orphans: 1,
    });
  }
}

pushWang('sky_cloud_hi', tsSkyCloud, 'g6_ts_sky_cloud_a', 'sky_cloud');
pushWang('sky_cloud_lo', tsSkyCloudLo, 'g6_ts_sky_cloud_lo', 'sky_cloud_lo');
pushWang('cloud_lo_cloud_hi', tsCloudHi, 'g6_ts_cloud_hi_a', 'cloud_lo_cloud_hi');

// ── 4. Write kit.png + kit.json ────────────────────────────────────────────────────────────────────────────────
const COLS = 16;
const ROWS = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const indexTiles = [];
entries.forEach((e, idx) => {
  const ox = (idx % COLS) * 16;
  const oy = Math.floor(idx / COLS) * 16;
  for (let y = 0; y < 16; y++) {
    const s = y * 16 * 4;
    sheet.data.set(e.img.data.subarray(s, s + 64), ((oy + y) * sheet.width + ox) * 4);
  }
  indexTiles.push({
    id: e.id,
    x: ox,
    y: oy,
    w: 16,
    h: 16,
    material: e.material,
    variant: e.variant,
    kind: e.kind,
    transitionPair: e.transitionPair,
    maskBits: e.maskBits,
    corners: e.corners,
    rawSource: e.rawSource,
  });
});

const OUT_DIR = join(REPO_ROOT, 'assets/tiles/core_s6');
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'kit.png'), encodePng(sheet));
writeFileSync(
  join(OUT_DIR, 'kit.json'),
  `${JSON.stringify({
    version: 1,
    stage: 'core_s6',
    image: 'kit.png',
    palette: PAL_PATH,
    tileSize: 16,
    sheetCols: COLS,
    tileCount: indexTiles.length,
    tiles: indexTiles,
  }, null, 1)}\n`,
);

// Preview sheet at 3x in /tmp/g6_inspect
mkdirSync('/tmp/g6_inspect', { recursive: true });
writePng('/tmp/g6_inspect/core_s6-kit-3x.png', scaleNearest(sheet, 3));
console.log(`Built core_s6 kit: ${indexTiles.length} tiles (${sheet.width}x${sheet.height})`);
}
