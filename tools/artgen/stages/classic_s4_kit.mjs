#!/usr/bin/env node
// Classic Stage 4 terrain kit builder (task g4): cached PixelLab outputs -> cleaned, palette-locked 16x16 tiles.
//   node tools/artgen/stages/classic_s4_kit.mjs [--preview <path>]
// Writes assets/tiles/classic_s4/{kit.png,kit.json} in the exact index format read by tools/tilegen/stage/kit.mjs.
// Deterministic given the raw cache (agents/graphics-review/phase1/p1c/raw/g4).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G4_RAW } from './classic_s4_pixellab.mjs';

const PAL_PATH = 'assets/palettes/classic_s4.json';
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const SEA = P.sea;
const CHASM = P.chasm;
const PLATEAU = P.canyon.slice(0, 6); // P0..P5
const SCREE = P.canyon.slice(6, 10); // R0..R3
const SCRUB = P.canyon.slice(10, 14); // S0..S3

const uniq = (a) => [...new Set(a)];
const SUBS = {
  plateau: buildPaletteEntries([PLATEAU[1], PLATEAU[2], PLATEAU[3], PLATEAU[4], PLATEAU[5]]),
  mesa: buildPaletteEntries([PLATEAU[2], PLATEAU[3], PLATEAU[4], PLATEAU[5]]),
  scree: buildPaletteEntries([K, PLATEAU[0], PLATEAU[1], PLATEAU[2], ...SCREE]),
  scrub: buildPaletteEntries([K, PLATEAU[0], PLATEAU[2], PLATEAU[3], ...SCRUB]),
  chasm: buildPaletteEntries([K, ...CHASM.slice(0, 6)]),
  water_canyon: buildPaletteEntries(uniq([K, SEA[1], SEA[2], SEA[3], SEA[10], SEA[11], ...PLATEAU, CHASM[6], CHASM[7]])),
  chasm_canyon: buildPaletteEntries(uniq([K, ...CHASM, ...PLATEAU])),
  canyon_scree: buildPaletteEntries(uniq([K, ...PLATEAU, ...SCREE])),
  canyon_scrub: buildPaletteEntries(uniq([K, ...PLATEAU.slice(0, 5), ...SCRUB])),
  canyon_mesa: buildPaletteEntries(uniq([K, ...PLATEAU, CHASM[6], CHASM[7]])),
};

const raw = (rel) => readPng(join(G4_RAW, rel));
function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}
const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const maskCorners = (m) => ({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });

const hexAt = (img, x, y) => {
  const o = (y * img.width + x) * 4;
  return `#${[img.data[o], img.data[o + 1], img.data[o + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const put = (img, x, y, hex) => {
  const [r, g, b] = hexToRgb(hex);
  img.data.set([r, g, b, 255], (y * img.width + x) * 4);
};

function wangTiles(key) {
  const meta = JSON.parse(readFileSync(join(G4_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

const PLATEAU_SET = new Set([PLATEAU[2], PLATEAU[3], PLATEAU[4], PLATEAU[5]]);
/** Bake crisp lower-right cast shadow onto plateau pixels adjacent to an upper raised material. */
function bakeShadowLip(img, isUpper, { len = 2, lip = PLATEAU[0], shade = PLATEAU[1] } = {}) {
  const w = img.width, h = img.height;
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
  const src = { ...img, data: img.data.slice() };
  const upSrc = (x, y) => isUpper(hexAt(src, cl(x, w), cl(y, h)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const here = hexAt(src, x, y);
    if (isUpper(here) || !PLATEAU_SET.has(here)) continue;
    if (upSrc(x - 1, y - 1) || (upSrc(x, y - 1) && upSrc(x - 1, y))) { put(img, x, y, lip); continue; }
    for (let k = 2; k <= len; k++) if (upSrc(x - k, y - k)) { put(img, x, y, shade); break; }
  }
  return img;
}

const entries = [];
function pushClean({ id, material, variant = 0, kind = 'base', pair = null, mask = null, img, src, sub, seamless = true, blend = 1, orphans = 1, post = null }) {
  const res = cleanImage(img, { targetW: 16, targetH: 16, paletteEntries: SUBS[sub], seamless, seamBlendPx: seamless ? blend : 0, orphanPasses: orphans });
  let out = res.image;
  if (post) out = post(out);
  entries.push({
    id, material, variant, kind,
    transitionPair: pair,
    maskBits: mask,
    corners: mask === null ? null : maskCorners(mask),
    rawSource: src,
    img: out,
    report: res.report,
  });
}

const waterCanyon = wangTiles('g4_ts_water_canyon');
const chasmCanyon = wangTiles('g4_ts_chasm_canyon');
const canyonScree = wangTiles('g4_ts_canyon_scree');
const canyonScrub = wangTiles('g4_ts_canyon_scrub_v2');
const canyonMesa = wangTiles('g4_ts_canyon_mesa');
const rel = (t) => t.file.slice(t.file.indexOf('/g4/') + 4);

// ── 1. Base tiles ────────────────────────────────────────────────────────────────────────────────────────────────
// Plateau sandstone: all 4 variants share the exact Wang body tone P4 (#d6864d) so zero brightness patchwork
// appears across tile boundaries, with subtle P3/P5 sandstone strata and tiny weathered cracks from the patches.
const matchPlateauTone = (im) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const h = hexAt(im, x, y);
    if (h === PLATEAU[1]) put(im, x, y, PLATEAU[2]);
    else if (h === PLATEAU[2]) put(im, x, y, PLATEAU[3]);
    else if (h === PLATEAU[3]) put(im, x, y, PLATEAU[4]);
  }
  return im;
};
pushClean({ id: 'plateau_v0', material: 'plateau', variant: 0, img: readPng(chasmCanyon.get(15).file), src: rel(chasmCanyon.get(15)), sub: 'plateau', blend: 0, orphans: 0 });
pushClean({ id: 'plateau_v1', material: 'plateau', variant: 1, img: crop(raw('g4_patch_canyon_64/raw_1.png'), 16, 16, 16, 16), src: 'g4_patch_canyon_64/raw_1.png@(16,16)', sub: 'plateau', blend: 2, orphans: 1, post: matchPlateauTone });
pushClean({ id: 'plateau_v2', material: 'plateau', variant: 2, img: crop(raw('g4_patch_canyon_64/raw_1.png'), 32, 24, 16, 16), src: 'g4_patch_canyon_64/raw_1.png@(32,24)', sub: 'plateau', blend: 2, orphans: 1, post: matchPlateauTone });
pushClean({ id: 'plateau_v3', material: 'plateau', variant: 3, img: crop(raw('g4_patch_canyon_64/raw_0.png'), 24, 8, 16, 16), src: 'g4_patch_canyon_64/raw_0.png@(24,8)', sub: 'plateau', blend: 2, orphans: 1, post: matchPlateauTone });

// Raised sandstone mesa terrace (bright pale sunlit ochre)
pushClean({ id: 'mesa_v0', material: 'mesa', variant: 0, img: readPng(canyonMesa.get(15).file), src: rel(canyonMesa.get(15)), sub: 'mesa', blend: 1, orphans: 1 });
pushClean({ id: 'mesa_v1', material: 'mesa', variant: 1, img: crop(raw('g4_patch_canyon_64/raw_13.png'), 20, 20, 16, 16), src: 'g4_patch_canyon_64/raw_13.png@(20,20)', sub: 'mesa', blend: 2, orphans: 1 });

// Dark terracotta rocky scree & shale
pushClean({ id: 'scree_v0', material: 'scree', variant: 0, img: readPng(canyonScree.get(15).file), src: rel(canyonScree.get(15)), sub: 'scree', blend: 1, orphans: 1 });
pushClean({ id: 'scree_v1', material: 'scree', variant: 1, img: crop(raw('g4_patch_scree_64/raw_2.png'), 16, 16, 16, 16), src: 'g4_patch_scree_64/raw_2.png@(16,16)', sub: 'scree', blend: 2, orphans: 1 });
pushClean({ id: 'scree_v2', material: 'scree', variant: 2, img: crop(raw('g4_patch_scree_64/raw_5.png'), 24, 24, 16, 16), src: 'g4_patch_scree_64/raw_5.png@(24,24)', sub: 'scree', blend: 2, orphans: 1 });

// Dry canyon olive-sage scrub
pushClean({ id: 'scrub_v0', material: 'scrub', variant: 0, img: readPng(canyonScrub.get(15).file), src: rel(canyonScrub.get(15)), sub: 'scrub', blend: 1, orphans: 1 });

// Deep abyssal chasm floor: 60x60 PixelLab chasm patch quilted seamlessly to 48x48 (3x3 macro tiles) and
// rank-remapped into dark blue-black void (V0 dominant ~70%, V1 deep ledges ~17%, V2 faces ~9%, V3 faint rim ~4%)
// so the gorge reads as an organic, deep, low-contrast parallax abyss with zero geometric repetition.
function quilt48(img, ox, oy, n = 60) {
  const OV = n - 48;
  const at = (x, y) => (oy + y) * img.width + ox + x;
  const lumI = (i) => 0.3 * img.data[i * 4] + 0.59 * img.data[i * 4 + 1] + 0.11 * img.data[i * 4 + 2];
  const cut = (get, len) => {
    const cost = (x, y) => Math.abs(lumI(get(x, y, 0)) - lumI(get(x, y, 1)));
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = cost(x, 0);
    for (let y = 1; y < len; y++) for (let x = 0; x < OV; x++) {
      let best = Infinity, bd = 0;
      for (const d of [-1, 0, 1]) { const xx = x + d; if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; } }
      E[y][x] = best + cost(x, y); B[y][x] = bd;
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  const colCut = cut((x, y, k) => at(k ? x + 48 : x, y), n);
  const mid = new Int32Array(48 * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < 48; x++) mid[y * 48 + x] = x < colCut[y] ? at(x + 48, y) : at(x, y);
  const rowCut = cut((x, y, k) => mid[(k ? x + 48 : x) * 48 + y], 48);
  const out = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
  for (let x = 0; x < 48; x++) for (let y = 0; y < 48; y++) {
    const i = y < rowCut[x] ? mid[(y + 48) * 48 + x] : mid[y * 48 + x];
    out.data.set(img.data.subarray(i * 4, i * 4 + 4), (y * 48 + x) * 4);
  }
  return out;
}
function remapAbyssTone(im) {
  const lum = (o) => 0.3 * im.data[o] + 0.59 * im.data[o + 1] + 0.11 * im.data[o + 2];
  const n = im.width * im.height;
  const px = Array.from({ length: n }, (_, i) => i).sort((a, b) => lum(a * 4) - lum(b * 4) || a - b);
  const ramp = [CHASM[0], CHASM[1], CHASM[2], CHASM[3]];
  const shares = [0.70, 0.19, 0.08, 0.03];
  let k = 0, acc = shares[0];
  px.forEach((p, i) => {
    while (k < shares.length - 1 && i >= acc * n) { k++; acc += shares[k]; }
    put(im, p % im.width, Math.floor(p / im.width), ramp[k]);
  });
  return im;
}
{
  const src = raw('g4_patch_chasm_64/raw_5.png');
  const q = quilt48(src, 2, 2);
  const res = cleanImage(q, { targetW: 48, targetH: 48, paletteEntries: SUBS.chasm, seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  const block = remapAbyssTone(res.image);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    entries.push({
      id: `chasm_macro_r${r}c${c}`, material: 'chasm', variant: r * 3 + c, kind: 'macro',
      transitionPair: null, maskBits: null, corners: null,
      rawSource: `g4_patch_chasm_64/raw_5.png@(2,2) quilt48 r${r}c${c}`,
      img: crop(block, c * 16, r * 16, 16, 16),
      report: res.report,
    });
  }
}
pushClean({ id: 'chasm_v0', material: 'chasm', variant: 9, img: readPng(chasmCanyon.get(0).file), src: rel(chasmCanyon.get(0)), sub: 'chasm', blend: 1, orphans: 1 });

// ── 2. Wang corner transition sets ───────────────────────────────────────────────────────────────────────────────
const isScrub = (h) => SCRUB.includes(h) || h === K;

for (let m = 0; m < 16; m++) {
  const t = waterCanyon.get(m);
  pushClean({ id: `wang_water_canyon_m${String(m).padStart(2, '0')}`, material: 'water_canyon', variant: m, kind: 'transition', pair: 'water_canyon', mask: m, img: readPng(t.file), src: rel(t), sub: 'water_canyon', seamless: false, orphans: 0 });
}
for (let m = 0; m < 16; m++) {
  const t = chasmCanyon.get(m);
  pushClean({ id: `wang_chasm_canyon_m${String(m).padStart(2, '0')}`, material: 'chasm_canyon', variant: m, kind: 'transition', pair: 'chasm_canyon', mask: m, img: readPng(t.file), src: rel(t), sub: 'chasm_canyon', seamless: false, orphans: 1 });
}
for (let m = 0; m < 16; m++) {
  const t = canyonScree.get(m);
  pushClean({ id: `wang_canyon_scree_m${String(m).padStart(2, '0')}`, material: 'canyon_scree', variant: m, kind: 'transition', pair: 'canyon_scree', mask: m, img: readPng(t.file), src: rel(t), sub: 'canyon_scree', seamless: false, orphans: 1 });
}
for (let m = 0; m < 16; m++) {
  const t = canyonScrub.get(m);
  pushClean({
    id: `wang_canyon_scrub_m${String(m).padStart(2, '0')}`, material: 'canyon_scrub', variant: m, kind: 'transition', pair: 'canyon_scrub', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'canyon_scrub', seamless: false, orphans: 1,
    post: (im) => bakeShadowLip(im, isScrub, { len: 3, lip: PLATEAU[0], shade: PLATEAU[1] }),
  });
}
for (let m = 0; m < 16; m++) {
  const t = canyonMesa.get(m);
  pushClean({ id: `wang_canyon_mesa_m${String(m).padStart(2, '0')}`, material: 'canyon_mesa', variant: m, kind: 'transition', pair: 'canyon_mesa', mask: m, img: readPng(t.file), src: rel(t), sub: 'canyon_mesa', seamless: false, orphans: 1 });
}

// ── 3. Pack sheet + index JSON ───────────────────────────────────────────────────────────────────────────────────
const COLS = 16;
const ROWS = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const indexTiles = entries.map((e, i) => {
  const col = i % COLS, row = Math.floor(i / COLS);
  const ox = col * 16, oy = row * 16;
  for (let y = 0; y < 16; y++) {
    sheet.data.set(e.img.data.subarray(y * 16 * 4, (y + 1) * 16 * 4), ((oy + y) * sheet.width + ox) * 4);
  }
  return {
    id: e.id, x: ox, y: oy, w: 16, h: 16,
    material: e.material, variant: e.variant, kind: e.kind,
    transitionPair: e.transitionPair, maskBits: e.maskBits, corners: e.corners,
    rawSource: e.rawSource,
  };
});

const outDir = join(REPO_ROOT, 'assets/tiles/classic_s4');
mkdirSync(outDir, { recursive: true });
writePng(join(outDir, 'kit.png'), sheet);
writeFileSync(join(outDir, 'kit.json'), `${JSON.stringify({
  version: 1,
  generator: 'tools/artgen/stages/classic_s4_kit.mjs (PixelLab v2 Pro + clean.mjs)',
  stage: 'classic_s4',
  image: 'kit.png',
  palette: PAL_PATH,
  tileSize: 16,
  sheetCols: COLS,
  tileCount: indexTiles.length,
  tiles: indexTiles,
}, null, 2)}\n`);
console.log(`Wrote ${outDir}/kit.{png,json} (${indexTiles.length} tiles, ${sheet.width}x${sheet.height})`);

const pi = process.argv.indexOf('--preview');
if (pi >= 0 && process.argv[pi + 1]) writePng(process.argv[pi + 1], scaleNearest(sheet, 3));
