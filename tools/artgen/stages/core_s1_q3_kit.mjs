#!/usr/bin/env node
// Wave 8 (q3) Core Sector 1 ("Emerald Foothills") kit rebuilder:
//   1. Remaps existing committed non-rock tiles (meadow, pine, bank, dirt + their Wang sets & 3x3 pine macro)
//      exact index-for-index from wave6 core_s1 palette -> wave8 calmer meadow + warm stone core_s1 palette.
//   2. Replaces rock_v0, 3x3 rock_macro_r*c*, and wang_meadow_rock_m00..m15 with fresh PixelLab
//      q3_cs1_ts_meadow_rock + q3_cs1_patch_rock_64 (warm-lit sculpted limestone outcrops, zero smoke-cloud look!).
// Run: `node tools/artgen/stages/core_s1_q3_kit.mjs [--preview <dir>]`
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { CS1_Q3_RAW } from './core_s1_q3_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/core_s1.json';

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const PINE = P.foliage.slice(0, 6);
const MEADOW = P.foliage.slice(6, 11);
const MEADOW_LIT = [MEADOW[1], MEADOW[2], MEADOW[3]]; // F[7], F[8], F[9]
const DIRT = P.earth.slice(0, 6);
const ROCK = P.earth.slice(6, 13);

// Exact wave6 -> wave8 palette hex remap table for existing kit.png non-rock tiles
const OLD_TO_NEW_HEX = new Map([
  ['#0b0d1a', K],
  // sea (unchanged)
  ['#041822', P.sea[0]], ['#072a36', P.sea[1]], ['#0a3c4c', P.sea[2]], ['#0f5262', P.sea[3]],
  ['#166b78', P.sea[4]], ['#2e929c', P.sea[5]], ['#78cdd0', P.sea[6]], ['#15747c', P.sea[7]],
  ['#269696', P.sea[8]], ['#4eb8ae', P.sea[9]], ['#a6e4dc', P.sea[10]], ['#def2ec', P.sea[11]],
  // pine (unchanged)
  ['#061c1a', PINE[0]], ['#0b302a', PINE[1]], ['#11463a', PINE[2]],
  ['#1b5f4a', PINE[3]], ['#2b7c5a', PINE[4]], ['#469c6c', PINE[5]],
  // meadow (shifted ~15% lower saturation -> calmer Toaplan emerald meadow)
  ['#265c2e', MEADOW[0]], ['#3c7a38', MEADOW[1]], ['#589a42', MEADOW[2]],
  ['#7eb84c', MEADOW[3]], ['#a8cf5c', MEADOW[4]],
  // dirt / bank (slightly calmer golden ochre)
  ['#4a321e', DIRT[0]], ['#704c2c', DIRT[1]], ['#966c3c', DIRT[2]],
  ['#be904e', DIRT[3]], ['#d9b26a', DIRT[4]], ['#e6cc8a', DIRT[5]],
  // rock / stone (warmed lit limestone tops)
  ['#1c222e', ROCK[0]], ['#313946', ROCK[1]], ['#4b5462', ROCK[2]],
  ['#6a737f', ROCK[3]], ['#8e969e', ROCK[4]], ['#b2b8bc', ROCK[5]], ['#d2d6d4', ROCK[6]],
  // iron/sleeper
  ['#683828', P.earth[13]], ['#a46238', P.earth[14]],
]);

const SUBS = {
  rock: buildPaletteEntries([K, ...ROCK]),
  meadow_rock: buildPaletteEntries([K, ...MEADOW_LIT, ...ROCK]),
};

function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

const hexAt = (img, x, y) => {
  const o = (y * img.width + x) * 4;
  return `#${[img.data[o], img.data[o + 1], img.data[o + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const put = (img, x, y, hex) => {
  const [r, g, b] = hexToRgb(hex);
  img.data.set([r, g, b, 255], (y * img.width + x) * 4);
};

function remapTile(img) {
  const out = { width: img.width, height: img.height, data: new Uint8Array(img.data.length) };
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const h = hexAt(img, x, y);
      const nh = OLD_TO_NEW_HEX.get(h);
      if (!nh) throw new Error(`unmapped legacy hex ${h} in orig_kit.png`);
      put(out, x, y, nh);
    }
  }
  return out;
}

const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const maskCorners = (m) => ({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });

/** Hard 45-deg lower-right cast shadow lip + warm lit upper-left bevel + speck removal inside meadow_rock Wang tiles. */
function polishRockWang(img) {
  const isRockHex = (h) => ROCK.includes(h) || h === K;
  const isDarkRockHex = (h) => h === K || h === ROCK[0] || h === ROCK[1];
  const isMeadowHex = (h) => MEADOW.includes(h);
  const w = img.width;
  const h = img.height;
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v));

  // Step 1: remove tiny floating rock specks (<= 4 px connected components) isolated in meadow
  const seen = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (seen[idx] || !isRockHex(hexAt(img, x, y))) continue;
      const comp = [];
      const st = [[x, y]];
      seen[idx] = 1;
      let touchesBorder = false;
      while (st.length) {
        const [cx, cy] = st.pop();
        comp.push([cx, cy]);
        if (cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1) touchesBorder = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (!seen[ni] && isRockHex(hexAt(img, nx, ny))) { seen[ni] = 1; st.push([nx, ny]); }
        }
      }
      if (!touchesBorder && comp.length <= 5) {
        for (const [cx, cy] of comp) put(img, cx, cy, MEADOW[2]);
      }
    }
  }

  // Step 2: crisp warm sunlit NW bevel + dark SE cliff outline + hard 4-px SE cast shadow
  const src = { ...img, data: img.data.slice() };
  const isR = (x, y) => isRockHex(hexAt(src, cl(x, w), cl(y, h)));
  const isM = (x, y) => isMeadowHex(hexAt(src, cl(x, w), cl(y, h)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const here = hexAt(src, x, y);
      if (isRockHex(here)) {
        const touchSE = (x < w - 1 && isM(x + 1, y)) || (y < h - 1 && isM(x, y + 1)) || (x < w - 1 && y < h - 1 && isM(x + 1, y + 1));
        const touchNW = (x > 0 && isM(x - 1, y)) || (y > 0 && isM(x, y - 1));
        if (touchSE) {
          put(img, x, y, K);
        } else if (touchNW && !isDarkRockHex(here)) {
          put(img, x, y, ROCK[6]);
        }
        continue;
      }
      if (!isMeadowHex(here)) continue;
      if (isR(x - 1, y - 1) || isR(x - 2, y - 2) || (isR(x, y - 1) && isR(x - 1, y))) {
        put(img, x, y, PINE[1]);
      } else if (isR(x - 3, y - 3) || isR(x - 4, y - 4) || isR(x - 2, y - 1) || isR(x - 1, y - 2)) {
        put(img, x, y, MEADOW[0]);
      }
    }
  }
  return img;
}

/** Luminance min-cut quilt of a 60x60 interior patch into an exact 48x48 seamless 3x3 macro block. */
function quilt48(img, ox = 2, oy = 2, n = 60) {
  const OV = n - 48;
  const at = (x, y) => (oy + y) * img.width + ox + x;
  const lumI = (i) => 0.3 * img.data[i * 4] + 0.59 * img.data[i * 4 + 1] + 0.11 * img.data[i * 4 + 2];
  const cut = (get, len) => {
    const cost = (x, y) => Math.abs(lumI(get(x, y, 0)) - lumI(get(x, y, 1)));
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = cost(x, 0);
    for (let y = 1; y < len; y++) {
      for (let x = 0; x < OV; x++) {
        let best = Infinity;
        let bd = 0;
        for (const d of [-1, 0, 1]) {
          const xx = x + d;
          if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; }
        }
        E[y][x] = best + cost(x, y);
        B[y][x] = bd;
      }
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  const colCut = cut((x, y, k) => at(k ? x + 48 : x, y), n);
  const mid = new Int32Array(48 * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 48; x++) mid[y * 48 + x] = x < colCut[y] ? at(x + 48, y) : at(x, y);
  }
  const rowCut = cut((x, y, k) => mid[(k ? x + 48 : x) * 48 + y], 48);
  const out = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
  for (let x = 0; x < 48; x++) {
    for (let y = 0; y < 48; y++) {
      const i = y < rowCut[x] ? mid[(y + 48) * 48 + x] : mid[y * 48 + x];
      out.data.set(img.data.subarray(i * 4, i * 4 + 4), (y * 48 + x) * 4);
    }
  }
  return out;
}

// Load original kit and fresh PixelLab meadow_rock + rock plateau patch
const origImg = readPng(join(CS1_Q3_RAW, 'orig_kit.png'));
const origMeta = JSON.parse(readFileSync(join(CS1_Q3_RAW, 'orig_kit.json'), 'utf8'));
const rockTsMeta = JSON.parse(readFileSync(join(CS1_Q3_RAW, 'q3_cs1_ts_meadow_rock', 'meta.json'), 'utf8'));
const rockWangByMask = new Map();
for (const t of rockTsMeta.tiles) rockWangByMask.set(cornerMask(t.corners), t);

// Also clean pure rock tile from Wang tileset
const rockV0Cleaned = cleanImage(readPng(rockWangByMask.get(15).file), {
  targetW: 16,
  targetH: 16,
  paletteEntries: SUBS.rock,
  seamless: true,
  seamBlendPx: 1,
  orphanPasses: 1,
}).image;

// Build cohesive, NON-REPEATING 48x48 sculpted warm-lit limestone plateau macro block from PixelLab raw_0.png
// (cropping its crisp sunlit cracked limestone plateau top, clamping any abyssal holes to mid-slate crevices!)
const rockPatchMeta = JSON.parse(readFileSync(join(CS1_Q3_RAW, 'q3_cs1_patch_rock_64', 'meta.json'), 'utf8'));
const rockCandIdx = 0;
const rockPatchRaw = readPng(rockPatchMeta.files[rockCandIdx]);
// Extract upper-left 48x48 sunlit limestone plateau from raw_0 (avoiding the right-edge black drop-off)
const rockCrop = crop(rockPatchRaw, 2, 2, 48, 48);
const rockCleanedRaw = cleanImage(rockCrop, {
  targetW: 48,
  targetH: 48,
  paletteEntries: SUBS.rock,
  seamless: true,
  seamBlendPx: 2,
  orphanPasses: 1,
}).image;
const rockMacroCleaned = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
for (let y = 0; y < 48; y++) {
  for (let x = 0; x < 48; x++) {
    let h = hexAt(rockCleanedRaw, x, y);
    // Lift any deep abyss black/dark-slate corner from raw_0 into solid warm mid-stone crevices & stepped ledges!
    if (h === K || h === ROCK[0]) h = ROCK[2];
    else if (h === ROCK[1]) h = ROCK[3];
    // Sculpt an organic broken stepped warm-limestone ledge (multi-harmonic rocky crag wobble, never a ruler line!)
    const wob = Math.sin(x * 0.26 + 0.5) * 3.8 + Math.cos(y * 0.31 - x * 0.13) * 2.4;
    const s = ((x * 0.7 + y * 0.75 + wob) % 48 + 48) % 48;
    const broken = Math.sin(x * 0.13 - y * 0.13) > -0.25;
    if (broken && Math.abs(s - 22) < 1.1) h = ROCK[2];
    else if (broken && s >= 19.6 && s < 20.9) h = ROCK[6];
    put(rockMacroCleaned, x, y, h);
  }
}

// Build final entries matching exact kit.json layout
const entries = [];
for (const t of origMeta.tiles) {
  if (t.id === 'rock_v0') {
    entries.push({ ...t, rawSource: 'q3_cs1_ts_meadow_rock/pure_upper', img: rockV0Cleaned });
  } else if (t.id.startsWith('rock_macro_r')) {
    const m = t.id.match(/rock_macro_r(\d)c(\d)/);
    const r = Number(m[1]), c = Number(m[2]);
    entries.push({
      ...t,
      rawSource: `q3_cs1_patch_rock_64/raw_${rockCandIdx}.png quilt48 r${r}c${c}`,
      img: crop(rockMacroCleaned, c * 16, r * 16, 16, 16),
    });
  } else if (t.id.startsWith('wang_meadow_rock_m')) {
    const mask = t.maskBits;
    const srcT = rockWangByMask.get(mask);
    const cleaned = cleanImage(readPng(srcT.file), {
      targetW: 16,
      targetH: 16,
      paletteEntries: SUBS.meadow_rock,
      seamless: false,
      seamBlendPx: 0,
      orphanPasses: 1,
    }).image;
    entries.push({
      ...t,
      rawSource: `q3_cs1_ts_meadow_rock/mask_${mask}`,
      img: polishRockWang(cleaned),
    });
  } else {
    entries.push({ ...t, img: remapTile(crop(origImg, t.x, t.y, t.w, t.h)) });
  }
}

const COLS = 16;
const ROWS = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const allowed = new Set([K, ...P.sea, ...P.foliage, ...P.earth].map((c) => c.toLowerCase()));

const tilesMeta = entries.map((e, idx) => {
  const ox = (idx % COLS) * 16;
  const oy = Math.floor(idx / COLS) * 16;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const so = (y * 16 + x) * 4;
      const r = e.img.data[so], g = e.img.data[so + 1], b = e.img.data[so + 2];
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      if (!allowed.has(hex)) throw new Error(`${e.id}: colour ${hex} not in core_s1 palette!`);
      if (isForbiddenMagenta(r, g, b)) throw new Error(`${e.id}: forbidden magenta ${hex}!`);
      sheet.data.set([r, g, b, 255], ((oy + y) * sheet.width + ox + x) * 4);
    }
  }
  return {
    id: e.id,
    x: ox,
    y: oy,
    w: 16,
    h: 16,
    material: e.material,
    variant: e.variant,
    kind: e.kind,
    ...(e.transitionPair ? { transitionPair: e.transitionPair, maskBits: e.maskBits, corners: maskCorners(e.maskBits) } : {}),
    rawSource: e.rawSource,
  };
});

const OUT_DIR = join(REPO_ROOT, 'assets/tiles/core_s1');
mkdirSync(OUT_DIR, { recursive: true });
writePng(join(OUT_DIR, 'kit.png'), sheet);
writeFileSync(
  join(OUT_DIR, 'kit.json'),
  `${JSON.stringify({
    version: 1,
    stage: 'core_s1',
    palette: PAL_PATH,
    image: 'kit.png',
    tileWidth: 16,
    tileHeight: 16,
    tileCount: tilesMeta.length,
    tiles: tilesMeta,
  }, null, 2)}\n`,
);
console.log(`Updated assets/tiles/core_s1/kit.{png,json}: ${tilesMeta.length} tiles (rockCand=${rockCandIdx})`);

const previewIdx = process.argv.indexOf('--preview');
if (previewIdx >= 0 && process.argv[previewIdx + 1]) {
  const dir = process.argv[previewIdx + 1];
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'core_s1-kit-q3-4x.png'), scaleNearest(sheet, 4));
}
}
