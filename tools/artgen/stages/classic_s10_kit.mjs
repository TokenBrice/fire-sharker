#!/usr/bin/env node
// Clean & palette-lock Wave 8 (q4, Round 2) PixelLab organic scorched-earth / rubble Wang tileset +
// tone-matched quilted 48x48 organic earth & rubble macro patches into assets/tiles/classic_s10/kit.{png,json}.
//   node tools/artgen/stages/classic_s10_kit.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, quantiseToPalette, removeOrphanPixels } from '../clean.mjs';
import { Q4_C10_RAW } from './classic_s10_q4_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/tiles/classic_s10');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s10.json'), 'utf8'));

const K = PAL.shared.black;
const [, , , , , , , E0, E1, E2, E3] = PAL.masonry;
const [F0] = PAL.iron;
// Lock Wang transitions AND 48x48 macro blocks strictly to the cohesive dark-earth ramp [E0, E1, E2, E3]
// (lower = calm dark scorched soil E1 with subtle E0 fissures; upper = weathered fractured rubble E2 with E3 lit rims)
// so macro blocks match the Wang edges seamlessly with ZERO square 16 px tile borders!
const SUB_WANG = buildPaletteEntries([E0, E1, E2, E3]);
const SUB_EARTH = buildPaletteEntries([E0, E1]);
const SUB_RUBBLE = buildPaletteEntries([E0, E1, E2, E3]);

function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    const s = ((y + r) * img.width + x) * 4;
    data.set(img.data.subarray(s, s + w * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

/** Min-cut quilt a 60x60 deframed image into a seamless 48x48 periodic macro block. */
function quilt48Rgba(src) {
  const n = Math.min(src.width, src.height);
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
  const colCut = cut((x, y) => Math.abs(lum(src, x, y) - lum(src, x + 48, y)), n);
  const mid = { width: 48, height: n, data: new Uint8Array(48 * n * 4) };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 48; x++) {
      const sx = x < colCut[y] ? x + 48 : x;
      mid.data.set(src.data.subarray((y * src.width + sx) * 4, (y * src.width + sx) * 4 + 4), (y * 48 + x) * 4);
    }
  }
  const rowCut = cut((y, x) => Math.abs(lum(mid, x, y) - lum(mid, x, y + 48)), 48);
  const out = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const sy = y < rowCut[x] ? y + 48 : y;
      out.data.set(mid.data.subarray((sy * 48 + x) * 4, (sy * 48 + x) * 4 + 4), (y * 48 + x) * 4);
    }
  }
  return out;
}

const [e0r, e0g, e0b] = hexToRgb(E0);
const [e1r, e1g, e1b] = hexToRgb(E1);
const [e2r, e2g, e2b] = hexToRgb(E2);
const [e3r, e3g, e3b] = hexToRgb(E3);

// 1. Cleaned Wang tileset (q4_c10_ts_scorched_rubble) — strictly tone-locked to [E0, E1, E2, E3]
const wangDir = join(Q4_C10_RAW, 'q4_c10_ts_scorched_rubble');

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const meta = JSON.parse(readFileSync(join(wangDir, 'meta.json'), 'utf8'));
const byMask = new Map();
for (const entry of meta.tiles) {
  const c = entry.corners;
  const mask = (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
  const src = readPng(join(wangDir, `tile_${String(entry.index).padStart(2, '0')}.png`));
  let cleaned = quantiseToPalette(src, SUB_WANG, { lWeight: 1.25 });
  cleaned = removeOrphanPixels(cleaned, { wrap: mask === 0 || mask === 15, passes: 2 });
  if (mask === 0) {
    // Calm lower scorched-earth endpoint: mostly E1 with subtle E0 fissures
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      if (cleaned.data[o] > 0x38) {
        cleaned.data[o] = e1r; cleaned.data[o + 1] = e1g; cleaned.data[o + 2] = e1b;
      }
    }
  } else if (mask === 15) {
    // Calm upper fractured-rubble endpoint: mostly E2 with subtle E1 cracks & E3 highlights
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      if (cleaned.data[o] < 0x26) {
        cleaned.data[o] = e1r; cleaned.data[o + 1] = e1g; cleaned.data[o + 2] = e1b;
      }
    }
  }
  byMask.set(mask, cleaned);
}

const entries = [];
const order = [0, 15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
for (const mask of order) {
  const im = byMask.get(mask);
  if (!im) throw new Error(`missing mask ${mask}`);
  if (mask === 0) entries.push({ id: 'scorched_v0', material: 'scorched', variant: 0, kind: 'base', im });
  else if (mask === 15) entries.push({ id: 'rubble_v0', material: 'rubble', variant: 0, kind: 'base', im });
  else entries.push({
    id: `wang_scorched_rubble_m${String(mask).padStart(2, '0')}`,
    material: 'scorched_rubble',
    variant: 0,
    kind: 'transition',
    transitionPair: 'scorched_rubble',
    maskBits: mask,
    im,
  });
}

// 2. Quilted 48x48 (3x3) calm dark scorched earth macro block (raw_4.png cracked scorched earth -> tone-locked to [E0, E1]!)
// Matches mask-0 lower scorched earth seamlessly with zero 16 px tile seams!
{
  const src = crop(readPng(join(Q4_C10_RAW, 'q4_c10_patch_earth_64/raw_4.png')), 2, 2, 60, 60);
  let q = quilt48Rgba(src);
  q = quantiseToPalette(q, SUB_EARTH, { lWeight: 1.2 });
  q = removeOrphanPixels(q, { wrap: true, passes: 2 });
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      entries.push({
        id: `earth_macro_${tx}_${ty}`,
        material: 'earth_macro',
        variant: ty * 3 + tx,
        kind: 'base',
        im: crop(q, tx * 16, ty * 16, 16, 16),
      });
    }
  }
}

// 3. Quilted 48x48 (3x3) fractured stone rubble macro block (raw_0.png uniform organic flagstones -> tone-locked to [E1, E2, E3]!)
// Seamless across 48x48 wraps and matches mask-15 upper rubble with zero bright/dark inversion at tile boundaries!
{
  const src = crop(readPng(join(Q4_C10_RAW, 'q4_c10_patch_rubble_64/raw_0.png')), 2, 2, 60, 60);
  let q = quilt48Rgba(src);
  q = quantiseToPalette(q, SUB_RUBBLE, { lWeight: 1.15 });
  // Lift deepest pitch cracks inside rubble slabs from E0 to E1 so slabs read as a cohesive warm-mid rubble plateau!
  for (let i = 0; i < q.data.length; i += 4) {
    if (q.data[i] === e0r && q.data[i + 1] === e0g && q.data[i + 2] === e0b) {
      q.data[i] = e1r; q.data[i + 1] = e1g; q.data[i + 2] = e1b;
    }
  }
  q = removeOrphanPixels(q, { wrap: true, passes: 2 });
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      entries.push({
        id: `rubble_macro_${tx}_${ty}`,
        material: 'rubble_macro',
        variant: ty * 3 + tx,
        kind: 'base',
        im: crop(q, tx * 16, ty * 16, 16, 16),
      });
    }
  }
}

const COLS = 8;
const ROWS = Math.ceil(entries.length / COLS);
const W = COLS * 16, H = ROWS * 16;
const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };
const indexTiles = [];
entries.forEach((e, idx) => {
  const ox = (idx % COLS) * 16, oy = Math.floor(idx / COLS) * 16;
  for (let y = 0; y < 16; y++) {
    sheet.data.set(e.im.data.subarray(y * 16 * 4, (y + 1) * 16 * 4), ((oy + y) * W + ox) * 4);
  }
  indexTiles.push({
    id: e.id,
    x: ox, y: oy, w: 16, h: 16,
    material: e.material,
    variant: e.variant,
    kind: e.kind,
    ...(e.transitionPair ? { transitionPair: e.transitionPair, maskBits: e.maskBits } : {}),
  });
});

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'kit.png'), encodePng(sheet));
writeFileSync(join(OUT, 'kit.json'), `${JSON.stringify({
  version: 1,
  generator: 'tools/artgen/stages/classic_s10_kit.mjs@3',
  source: 'Wave 8 q4 R2 PixelLab Wang set + tone-matched 48x48 cracked earth & fractured stone slabs locked to classic_s10.json',
  image: 'kit.png',
  tileSize: 16,
  tiles: indexTiles,
}, null, 2)}\n`);
mkdirSync('/tmp/q4-sheets', { recursive: true });
writePng('/tmp/q4-sheets/c10-kit-r2-3x.png', scaleNearest(sheet, 3));
console.log(`classic_s10 kit R2: ${indexTiles.length} organic tiles (${W}x${H})`);
}
