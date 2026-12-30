#!/usr/bin/env node
// Classic Stage 10 ("Citadel Stronghold") decorative landmark pack (task t10 + wave8 q4):
//   node tools/artgen/stages/classic_s10_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/classic_s10-landmarks/{manifest.json,landmarks.png}.
//
// Wave 8 q4 overhaul:
//   - Adds 4 monumental PixelLab set-pieces for the final 1,000 px Keep Forecourt & killing ground:
//     * `barbican_gate`   : twin-towered crenellated terracotta-and-iron barbican gatehouse with crimson banners
//     * `colossus_statue` : winged dark-iron & gilded-bronze fortress guardian statue with VERY LONG 22 px shadow
//     * `keep_pylon`      : stepped square masonry & iron ceremonial brazier pylon with VERY LONG 20 px shadow
//     * `rubble_ruin`     : shattered fortress wall rubble ruin for the outer killing ground
//   - Preserves clean existing static pieces (`searchlight_tower`, `flak_tower`, `smokestack`, `train_shed`,
//     `wrecked_siege`, `banner_masts`, `ammo_crane`) remapped to the refined terracotta masonry palette.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta, rgbToHsv, snapDownscale } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow, trimAlpha } from '../landmarkShadow.mjs';
import { Q4_C10_RAW } from './classic_s10_q4_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s10-landmarks');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s10.json'), 'utf8'));

const K = P.shared.black;
const [B0, B1, B2, B3, B4, B5, B6, E0, E1, E2, E3, G0, G1, G2, G3] = P.masonry;
const [F0, F1, F2, F3, F4, M0, M1, M2, M3, M4, M5, M6, R0, R1, R2] = P.iron;
const [BN0, BN1, BN2, BN3] = P.structures.banner;
const SHADOW_RGB = hexToRgb(LANDMARK_SHADOW_HEX);

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
// Snapshot existing committed sheet BEFORE overwriting so preserved sprites stay idempotent.
const prevManifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
const prevSheet = readPng(join(OUT, prevManifest.image));

const BRICK_REMAP = new Map(
  [
    ['#5c2a1e', B2],
    ['#823e2a', B3],
    ['#9a4c31', B4],
    ['#d49c74', B5],
    ['#bf8c6a', B5],
    ['#e6b88a', B6],
  ].map(([a, b]) => {
    const [r, g, bl] = hexToRgb(a);
    return [(r << 16) | (g << 8) | bl, hexToRgb(b)];
  }),
);

function extractPreserved(name) {
  const sp = prevManifest.sprites.find((s) => s.id === `v8p_lm_s10_${name}`);
  if (!sp) throw new Error(`Preserved sprite v8p_lm_s10_${name} missing from existing manifest`);
  const data = new Uint8Array(sp.w * sp.h * 4);
  for (let y = 0; y < sp.h; y++) {
    const srcOff = ((sp.y + y) * prevSheet.width + sp.x) * 4;
    data.set(prevSheet.data.subarray(srcOff, srcOff + sp.w * 4), y * sp.w * 4);
  }
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 255) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    const mapped = BRICK_REMAP.get(key);
    if (mapped) {
      data[i] = mapped[0];
      data[i + 1] = mapped[1];
      data[i + 2] = mapped[2];
    }
  }
  return { width: sp.w, height: sp.h, data };
}

function cleanQ4Landmark(relRawPath, allowedHexes, shadowLen, opts = {}) {
  let raw = trimAlpha(readPng(join(Q4_C10_RAW, relRawPath)));
  if (opts.targetW && opts.targetH && (raw.width > opts.targetW || raw.height > opts.targetH)) {
    raw = trimAlpha(snapDownscale(raw, opts.targetW, opts.targetH, { trimBBox: true, padPx: 0 }));
  }
  const entries = buildPaletteEntries(allowedHexes);
  const { image } = cleanImage(raw, {
    autoUnscale: false,
    trimBBox: true,
    padPx: 0,
    paletteEntries: entries,
    maxColors: 16,
    orphanPasses: opts.orphanPasses ?? 1,
    removeStraySpecks: opts.removeStraySpecks ?? true,
    selectiveOutline: true,
    outlineHex: K,
    shadowThreshold: 0.05,
  });
  return recastSilhouetteShadow(image, shadowLen);
}

const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });

// ── Curated 11-sprite Classic Stage 10 Landmark Pack ─────────────────────────────────────────────────────────────────
const ITEMS = [
  ['searchlight_tower', extractPreserved('searchlight_tower')],
  ['flak_tower', extractPreserved('flak_tower')],
  ['smokestack', extractPreserved('smokestack')],
  ['train_shed', extractPreserved('train_shed')],
  ['banner_masts', extractPreserved('banner_masts')],
  ['wrecked_siege', extractPreserved('wrecked_siege')],
  ['ammo_crane', extractPreserved('ammo_crane')],
  // Wave 8 q4 PixelLab hero set-pieces
  ['barbican_gate', cleanQ4Landmark(
    'q4_c10_lm_barbican_gate/raw_11.png',
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, BN2, R2],
    16,
    { targetW: 78, targetH: 48, orphanPasses: 0 },
  )],
  ['colossus_statue', cleanQ4Landmark(
    'q4_c10_lm_colossus_statue/raw_12.png',
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, R0, R1, R2],
    22, // VERY LONG dramatic lower-right shadow for colossal Keep Forecourt sentinels!
    { targetW: 44, targetH: 48, orphanPasses: 0 },
  )],
  ['keep_pylon', cleanQ4Landmark(
    'q4_c10_lm_keep_pylon/raw_14.png',
    [K, B0, B1, B2, B4, B5, M0, M1, M2, M3, M4, M5, R1, R2, G2, G3],
    20, // VERY LONG shadow for towering Keep obelisk pylons!
    { targetW: 40, targetH: 42, orphanPasses: 0 },
  )],
  ['rubble_ruin', cleanQ4Landmark(
    'q4_c10_lm_rubble_ruin/raw_4.png',
    [K, E0, E1, E2, E3, B0, B1, B2, B3, B4, M0, M1, M2, M3],
    LANDMARK_SHADOW_TIERS.low,
    { targetW: 50, targetH: 44, removeStraySpecks: false },
  )],
];

const PAD = 4;
const COLS = 4;
const colW = new Array(COLS).fill(0);
const rowH = new Array(Math.ceil(ITEMS.length / COLS)).fill(0);
ITEMS.forEach(([, im], i) => {
  const c = i % COLS, r = Math.floor(i / COLS);
  colW[c] = Math.max(colW[c], im.width);
  rowH[r] = Math.max(rowH[r], im.height);
});
const sheetW = colW.reduce((a, b) => a + b + PAD, PAD);
const sheetH = rowH.reduce((a, b) => a + b + PAD, PAD);
const sheet = canvas(sheetW, sheetH);
const sprites = [];

ITEMS.forEach(([name, im], i) => {
  const c = i % COLS, r = Math.floor(i / COLS);
  const ox = PAD + colW.slice(0, c).reduce((a, b) => a + b + PAD, 0);
  const oy = PAD + rowH.slice(0, r).reduce((a, b) => a + b + PAD, 0);
  const cols = new Set();
  for (let y = 0; y < im.height; y++) {
    for (let x = 0; x < im.width; x++) {
      const so = (y * im.width + x) * 4;
      const a = im.data[so + 3];
      if (a === 255) {
        const rr = im.data[so], gg = im.data[so + 1], bb = im.data[so + 2];
        cols.add((rr << 16) | (gg << 8) | bb);
        if (isForbiddenMagenta(rr, gg, bb)) throw new Error(`${name}: forbidden magenta`);
        const { h, s, v } = rgbToHsv(rr, gg, bb);
        if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${name}: hazard yellow`);
      }
      sheet.data.set(im.data.subarray(so, so + 4), ((oy + y) * sheetW + ox + x) * 4);
    }
  }
  if (cols.size > 16) throw new Error(`${name}: ${cols.size} opaque colours > 16`);
  sprites.push({
    id: `v8p_lm_s10_${name}`,
    x: ox,
    y: oy,
    w: im.width,
    h: im.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s10'],
  });
});

const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s10_landmarks.mjs@3',
  image: 'landmarks.png',
  sprites,
};

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'landmarks.png'), encodePng(sheet));
writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`classic_s10-landmarks: ${sprites.length} sprites, ${sheetW}x${sheetH}`);
for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h}`);

const pi = process.argv.indexOf('--preview');
const previewDir = pi >= 0 && process.argv[pi + 1] ? resolve(process.argv[pi + 1]) : '/tmp/q4-sheets';
mkdirSync(previewDir, { recursive: true });
const bg = canvas(sheetW, sheetH);
const [fr, fg, fb] = hexToRgb(F1);
for (let y = 0; y < sheetH; y++) {
  for (let x = 0; x < sheetW; x++) {
    const o = (y * sheetW + x) * 4;
    const a = sheet.data[o + 3] / 255;
    bg.data[o] = Math.round(fr * (1 - a) + sheet.data[o] * a);
    bg.data[o + 1] = Math.round(fg * (1 - a) + sheet.data[o + 1] * a);
    bg.data[o + 2] = Math.round(fb * (1 - a) + sheet.data[o + 2] * a);
    bg.data[o + 3] = 255;
  }
}
writePng(join(previewDir, 'classic_s10-landmarks-3x.png'), scaleNearest(bg, 3));
}
