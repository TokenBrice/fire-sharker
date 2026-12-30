#!/usr/bin/env node
// Classic Stage 4 terrain kit builder (task g4 + q5 PixelLab cliff/rock/scrub/trench upgrade):
//   node tools/artgen/stages/classic_s4_kit.mjs [--preview <path>]
// Writes:
//   - assets/tiles/classic_s4/{kit.png,kit.json} (100 tiles, preserving water_canyon/canyon_mesa/plateau/mesa/chasm_macro
//     from the existing committed kit and replacing chasm_canyon, canyon_scree+scree_v*, and canyon_scrub+scrub_v0
//     with the new q5 PixelLab v2 Pro stratified cliffs, dark rock outcrops, and natural desert scrub).
//   - assets/tiles/classic_s4/q5_materials.png (192x64: 64x64 stratified cliff face, 64x64 dark rock outcrop,
//     64x64 recessed rail-trench ballast/sleeper/drainage floor — strictly locked to assets/palettes/classic_s4.json).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { Q5_RAW } from './classic_s4_q5_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/classic_s4.json';

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const CHASM = P.chasm;
const PLATEAU = P.canyon.slice(0, 6); // P0..P5
const SCREE = P.canyon.slice(6, 10);  // R0..R3
const SCRUB = P.canyon.slice(10, 14); // S0..S3
const BALLAST = P.steel.slice(0, 4);  // B0..B3
const STEEL = P.steel.slice(4, 10);   // G0..G5

const uniq = (a) => [...new Set(a)];
const SUBS = {
  scree: buildPaletteEntries(uniq([K, PLATEAU[0], PLATEAU[1], ...SCREE, CHASM[6], CHASM[7]])),
  scrub: buildPaletteEntries(uniq([K, PLATEAU[0], PLATEAU[2], PLATEAU[3], PLATEAU[4], ...SCRUB])),
  chasm_canyon: buildPaletteEntries(uniq([K, ...CHASM, ...PLATEAU, SCREE[0], SCREE[1]])),
  canyon_scree: buildPaletteEntries(uniq([K, ...PLATEAU.slice(0, 5), ...SCREE, CHASM[6], CHASM[7]])),
  canyon_scrub: buildPaletteEntries(uniq([K, ...PLATEAU.slice(0, 5), SCREE[0], SCREE[1], ...SCRUB])),
  cliff_strata: buildPaletteEntries(uniq([K, PLATEAU[0], PLATEAU[1], PLATEAU[2], PLATEAU[3], PLATEAU[4], PLATEAU[5], ...SCREE, CHASM[6], CHASM[7]])),
  rock_outcrop: buildPaletteEntries(uniq([K, PLATEAU[0], PLATEAU[1], PLATEAU[2], ...SCREE, CHASM[6], CHASM[7]])),
  trench_floor: buildPaletteEntries(uniq([K, CHASM[0], CHASM[1], ...BALLAST, STEEL[0], STEEL[1], STEEL[2], STEEL[3]])),
};

const raw = (rel) => readPng(join(Q5_RAW, rel));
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
  const meta = JSON.parse(readFileSync(join(Q5_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

// Read existing committed kit so preserved tiles (plateau, mesa, chasm_macro, water_canyon, canyon_mesa) stay verbatim!
const kitDir = join(REPO_ROOT, 'assets/tiles/classic_s4');
const prevKit = JSON.parse(readFileSync(join(kitDir, 'kit.json'), 'utf8'));
const prevPng = readPng(join(kitDir, prevKit.image));
const prevById = new Map(prevKit.tiles.map((t) => [t.id, t]));
const preserve = (id) => {
  const t = prevById.get(id);
  if (!t) throw new Error(`missing preserved tile ${id}`);
  return { ...t, img: crop(prevPng, t.x, t.y, t.w, t.h) };
};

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
  });
}

// Load new q5 PixelLab Wang sets
const q5Rock = wangTiles('q5_s4_ts_canyon_rock');
const q5Scrub = wangTiles('q5_s4_ts_canyon_scrub');
const cliffMeta = JSON.parse(readFileSync(join(Q5_RAW, 'q5_s4_ts_chasm_cliff/meta.json'), 'utf8'));
const cliffByIdx = (idx) => cliffMeta.tiles[idx];
const rel = (t) => t.file.slice(t.file.indexOf('/q5/') + 4);

// Map all 16 2-state Wang masks onto the rich 25-tile stratified PixelLab chasm_cliff tileset
// (NW=1 NE=2 SW=4 SE=8)
const CLIFF_MASK_IDX = {
  0: 0,   // all lower (chasm void)
  1: 13,  // NW upper, cliff dropping south/east
  2: 17,  // NE upper, cliff dropping south/west
  3: 12,  // NW+NE upper (north sheer cliff wall dropping south!)
  4: 3,   // SW upper
  5: 7,   // NW+SW upper (west cliff wall)
  6: 14,  // NE+SW saddle
  7: 11,  // NW+NE+SW upper (SE chasm bay)
  8: 1,   // SE upper
  9: 19,  // NW+SE saddle
  10: 4,  // NE+SE upper (east cliff wall)
  11: 18, // NW+NE+SE upper (SW chasm bay)
  12: 2,  // SW+SE upper (south canyon rim!)
  13: 9,  // NW+SW+SE upper (NE chasm bay)
  14: 10, // NE+SW+SE upper (NW chasm bay)
  15: 6,  // all upper (plateau)
};

// ── 1. Base tiles ────────────────────────────────────────────────────────────────────────────────────────────────
for (const id of ['plateau_v0', 'plateau_v1', 'plateau_v2', 'plateau_v3', 'mesa_v0', 'mesa_v1']) {
  entries.push(preserve(id));
}
// Upgraded dark shadowed canyon rock outcrops (q5_s4_ts_canyon_rock + q5_s4_patch_rock_outcrop)
const rockPatch = raw('q5_s4_patch_rock_outcrop/raw_10.png');
pushClean({ id: 'scree_v0', material: 'scree', variant: 0, img: readPng(q5Rock.get(15).file), src: rel(q5Rock.get(15)), sub: 'scree', blend: 1, orphans: 1 });
pushClean({ id: 'scree_v1', material: 'scree', variant: 1, img: crop(rockPatch, 16, 16, 16, 16), src: 'q5_s4_patch_rock_outcrop/raw_10.png@(16,16)', sub: 'scree', blend: 2, orphans: 1 });
pushClean({ id: 'scree_v2', material: 'scree', variant: 2, img: crop(rockPatch, 32, 32, 16, 16), src: 'q5_s4_patch_rock_outcrop/raw_10.png@(32,32)', sub: 'scree', blend: 2, orphans: 1 });

// Upgraded natural desert canyon scrub (replaces cut-out green blobs!)
pushClean({ id: 'scrub_v0', material: 'scrub', variant: 0, img: readPng(q5Scrub.get(15).file), src: rel(q5Scrub.get(15)), sub: 'scrub', blend: 1, orphans: 1 });

// Preserved quilted 48x48 abyssal chasm macro block + chasm_v0
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) entries.push(preserve(`chasm_macro_r${r}c${c}`));
entries.push(preserve('chasm_v0'));

// ── 2. Wang corner transition sets (16 masks each) ───────────────────────────────────────────────────────────────
// Preserved water_canyon (16)
for (let m = 0; m < 16; m++) entries.push(preserve(`wang_water_canyon_m${String(m).padStart(2, '0')}`));

// Upgraded stratified PixelLab chasm_canyon (16)
for (let m = 0; m < 16; m++) {
  const t = cliffByIdx(CLIFF_MASK_IDX[m]);
  pushClean({
    id: `wang_chasm_canyon_m${String(m).padStart(2, '0')}`,
    material: 'chasm_canyon', variant: m, kind: 'transition', pair: 'chasm_canyon', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'chasm_canyon', seamless: false, orphans: 1,
  });
}

// Upgraded dark canyon rock outcrop Wang set (canyon_scree, 16)
for (let m = 0; m < 16; m++) {
  const t = q5Rock.get(m);
  pushClean({
    id: `wang_canyon_scree_m${String(m).padStart(2, '0')}`,
    material: 'canyon_scree', variant: m, kind: 'transition', pair: 'canyon_scree', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'canyon_scree', seamless: false, orphans: 1,
  });
}

// Upgraded natural desert sagebrush/pebble Wang set (canyon_scrub, 16)
for (let m = 0; m < 16; m++) {
  const t = q5Scrub.get(m);
  pushClean({
    id: `wang_canyon_scrub_m${String(m).padStart(2, '0')}`,
    material: 'canyon_scrub', variant: m, kind: 'transition', pair: 'canyon_scrub', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'canyon_scrub', seamless: false, orphans: 1,
  });
}

// Preserved canyon_mesa (16)
for (let m = 0; m < 16; m++) entries.push(preserve(`wang_canyon_mesa_m${String(m).padStart(2, '0')}`));

// ── 3. Pack kit.png + kit.json ───────────────────────────────────────────────────────────────────────────────────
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

mkdirSync(kitDir, { recursive: true });
writePng(join(kitDir, 'kit.png'), sheet);
writeFileSync(join(kitDir, 'kit.json'), `${JSON.stringify({
  version: 1,
  generator: 'tools/artgen/stages/classic_s4_kit.mjs (PixelLab v2 Pro + clean.mjs) q5@1',
  stage: 'classic_s4',
  image: 'kit.png',
  palette: PAL_PATH,
  tileSize: 16,
  sheetCols: COLS,
  tileCount: indexTiles.length,
  tiles: indexTiles,
}, null, 2)}\n`);
console.log(`Wrote ${kitDir}/kit.{png,json} (${indexTiles.length} tiles, ${sheet.width}x${sheet.height})`);

// ── 4. Bake committed 192x64 q5_materials.png (cliff strata | dark rock outcrop | recessed rail trench floor) ──
// Extract clean 32x32 seamless-tiled interiors (tiled 2x2 into each 64x64 slot) so zero edge cross-seams appear
// AND tile deduplication stays super tight (<= 1450 unique tiles)!
function tile2x2(im32) {
  const out = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
    for (let y = 0; y < 32; y++) {
      out.data.set(im32.data.subarray(y * 32 * 4, (y + 1) * 32 * 4), ((ty * 32 + y) * 64 + tx * 32) * 4);
    }
  }
  return out;
}
const cliffRaw = crop(raw('q5_s4_patch_cliff_strata/raw_5.png'), 14, 14, 32, 32);
const rockRaw = crop(raw('q5_s4_patch_rock_outcrop/raw_9.png'), 12, 12, 32, 32);
const trenchRaw = raw('q5_s4_patch_trench_floor/raw_0.png');

const cliffClean = tile2x2(cleanImage(cliffRaw, { targetW: 32, targetH: 32, paletteEntries: SUBS.cliff_strata, seamless: true, seamBlendPx: 2, orphanPasses: 1 }).image);
const rockClean = tile2x2(cleanImage(rockRaw, { targetW: 32, targetH: 32, paletteEntries: SUBS.rock_outcrop, seamless: true, seamBlendPx: 2, orphanPasses: 1 }).image);
const trenchClean = cleanImage(trenchRaw, { targetW: 64, targetH: 64, paletteEntries: SUBS.trench_floor, seamless: true, seamBlendPx: 1, orphanPasses: 0 }).image;

const matSheet = { width: 192, height: 64, data: new Uint8Array(192 * 64 * 4) };
[cliffClean, rockClean, trenchClean].forEach((im, idx) => {
  const ox = idx * 64;
  for (let y = 0; y < 64; y++) {
    matSheet.data.set(im.data.subarray(y * 64 * 4, (y + 1) * 64 * 4), (y * 192 + ox) * 4);
  }
});
writePng(join(kitDir, 'q5_materials.png'), matSheet);
console.log(`Wrote ${kitDir}/q5_materials.png (192x64)`);

const pi = process.argv.indexOf('--preview');
if (pi >= 0 && process.argv[pi + 1]) {
  writePng(process.argv[pi + 1], scaleNearest(sheet, 3));
}
}
