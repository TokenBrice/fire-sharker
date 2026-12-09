#!/usr/bin/env node
// Classic Stage 10 ("Citadel Stronghold") decorative landmark pack (task t10):
//   node tools/artgen/stages/classic_s10_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/classic_s10-landmarks/{manifest.json,landmarks.png}.
//
// Hybrid craft pipeline (plan G1 + lead update):
//   - 6 PixelLab static top-down hero structures (wrecked_siege, searchlight_tower, flak_tower,
//     smokestack, gatehouse, train_shed) cleaned through tools/artgen/clean.mjs (OKLab palette lock
//     to classic_s10.json <= 16 colours, orphan cleanup, selective #0b0d1a shadow-side outline) and
//     tools/artgen/landmarkShadow.mjs (unified #0b0d1a alpha-150 45-deg lower-right hard cast shadow).
//   - 2 crisp coded architectural set-pieces (banner_masts, ammo_crane) on the exact same palette
//     and unified shadow pass.
// None mimic destructible hangars/bunkers/depots or live enemy flak turrets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow, trimAlpha } from '../landmarkShadow.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s10-landmarks');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s10.json'), 'utf8'));

const K = P.shared.black;
const [B0, B1, B2, B3, B4, B5, B6, E0, E1, E2, E3, G0, G1, G2, G3] = P.masonry;
const [F0, F1, F2, F3, F4, M0, M1, M2, M3, M4, M5, M6, R0, R1, R2] = P.iron;
const [BN0, BN1, BN2, BN3] = P.structures.banner;

const hexToRgb = (hex) => {
  const v = parseInt(hex.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const SHADOW_RGB = hexToRgb(LANDMARK_SHADOW_HEX);

const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const inside = (im, x, y) => x >= 0 && y >= 0 && x < im.width && y < im.height;
function put(im, x, y, hex, a = 255) {
  x = Math.round(x);
  y = Math.round(y);
  if (!inside(im, x, y)) return;
  const [r, g, b] = hexToRgb(hex);
  im.data.set([r, g, b, a], (y * im.width + x) * 4);
}
const alphaAt = (im, x, y) => (inside(im, x, y) ? im.data[(y * im.width + x) * 4 + 3] : 0);
function shade(im, x, y) {
  x = Math.round(x);
  y = Math.round(y);
  if (inside(im, x, y) && alphaAt(im, x, y) === 0) {
    im.data.set([SHADOW_RGB[0], SHADOW_RGB[1], SHADOW_RGB[2], LANDMARK_SHADOW_ALPHA], (y * im.width + x) * 4);
  }
}
function rect(im, x0, y0, w, h, hex) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(im, x, y, hex);
}

function drawBlock(im, x0, y0, w, h, southH, pal) {
  const { roof, roofLit, roofMid, face, faceDark, faceEdge, mortar = false, rivets = false, outline = true } = pal;
  const yRoofEnd = y0 + h - southH;
  for (let y = yRoofEnd; y < y0 + h; y++) {
    const r = y - yRoofEnd;
    for (let x = x0; x < x0 + w; x++) {
      let c = r >= southH - 1 ? faceDark : face;
      if (mortar && southH >= 4) {
        if (r % 2 === 1) c = faceDark;
        else if (((x - x0) + (r >> 1) * 3) % 6 === 0) c = faceDark;
      }
      if (x === x0) c = faceEdge ?? face;
      if (outline && (x === x0 + w - 1 || y === y0 + h - 1)) c = K;
      put(im, x, y, c);
    }
  }
  for (let y = y0; y < yRoofEnd; y++) {
    for (let x = x0; x < x0 + w; x++) {
      let c = roof;
      if (mortar && y > y0 && x > x0 && y < yRoofEnd - 1 && x < x0 + w - 1) {
        const ly = y - y0, lx = x - x0;
        if (ly % 4 === 0 || (lx + ((ly >> 2) & 1) * 4) % 8 === 0) c = roofMid ?? face;
      }
      if (x === x0 || y === y0) c = roofLit;
      else if (x === x0 + w - 1 || y === yRoofEnd - 1) c = faceDark;
      if (outline && x === x0 + w - 1) c = K;
      if (rivets && (x === x0 + 2 || x === x0 + w - 3) && (y - y0) % 4 === 2 && y < yRoofEnd - 1) c = roofLit;
      put(im, x, y, c);
    }
  }
}

function castHeightShadow(im, H, k = 1.0) {
  const { width: W, height: Ht } = im;
  for (let y = 0; y < Ht; y++) {
    for (let x = 0; x < W; x++) {
      const h = H[y * W + x];
      if (!h) continue;
      const len = Math.max(1, Math.round(h * k));
      for (let s = 1; s <= len; s++) {
        shade(im, x + s, y + s);
        if (s <= Math.min(2, len)) {
          shade(im, x + s, y + s - 1);
          shade(im, x + s - 1, y + s);
        }
      }
    }
  }
}

function recordHeight(H, W, x0, y0, w, h, val) {
  for (let y = Math.max(0, y0); y < y0 + h; y++) {
    for (let x = Math.max(0, x0); x < x0 + w; x++) {
      const p = y * W + x;
      if (p < H.length && val > H[p]) H[p] = val;
    }
  }
}

// ── PixelLab static landmark cleaner + unified hard cast shadow pass ────────────────────────────────────────────────
function cleanPixelLabLandmark(relRawPath, allowedHexes, shadowLen, opts = {}) {
  const raw = readPng(join(DEFAULT_RAW_DIR, relRawPath));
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

// ── Coded architectural set-pieces (exact symmetry for banners & gantry crane) ──────────────────────────────────────
function makeBannerMasts() {
  const W = 48, Ht = 46;
  const im = canvas(W, Ht);
  const H = new Uint8Array(W * Ht);
  const masts = [[10, 18], [26, 24]];
  for (const [mx, my] of masts) {
    drawBlock(im, mx - 5, my, 11, 10, 4, {
      roof: B4, roofLit: B6, roofMid: B3, face: B2, faceDark: B0, faceEdge: B3,
    });
    drawBlock(im, mx - 3, my + 1, 7, 5, 1, {
      roof: M3, roofLit: M5, roofMid: M2, face: M1, faceDark: M1, outline: false,
    });
    recordHeight(H, W, mx - 5, my, 11, 10, 5);
    for (let y = my - 14; y <= my + 3; y++) { put(im, mx, y, M5); put(im, mx + 1, y, M2); }
    put(im, mx, my - 15, R2); put(im, mx + 1, my - 15, R1);
    for (let dx = 2; dx <= 12; dx++) {
      const wave = Math.round(Math.sin(dx * 0.55) * 1.1);
      const top = my - 13 + wave + (dx > 8 ? 1 : 0);
      const bot = my - 7 + wave - (dx > 10 ? 2 : dx > 7 ? 1 : 0);
      for (let y = top; y <= bot; y++) {
        let c = y === top ? BN3 : y === bot ? B0 : dx % 4 === 0 ? BN1 : BN2;
        if (dx >= 5 && dx <= 7 && y === top + 2) c = R2;
        put(im, mx + dx, y, c);
      }
      recordHeight(H, W, mx + dx, top, 1, bot - top + 1, 11);
    }
    recordHeight(H, W, mx, my - 15, 2, 18, 12);
  }
  castHeightShadow(im, H, 0.95);
  return trimAlpha(im);
}

function makeAmmoCrane() {
  const W = 60, Ht = 54;
  const im = canvas(W, Ht);
  const H = new Uint8Array(W * Ht);
  drawBlock(im, 4, 8, 34, 28, 6, {
    roof: B3, roofLit: B5, roofMid: B2, face: B2, faceDark: B0, faceEdge: B3, mortar: true,
  });
  recordHeight(H, W, 4, 8, 34, 28, 4);
  rect(im, 10, 12, 22, 14, M0);
  for (let x = 10; x < 32; x++) { put(im, x, 12, K); put(im, x, 25, M4); }
  for (let y = 12; y < 26; y++) { put(im, 10, y, K); put(im, 31, y, M4); }
  for (let sy = 15; sy <= 22; sy += 3) {
    for (let sx = 13; sx <= 26; sx += 4) {
      put(im, sx, sy, M4); put(im, sx + 1, sy, R2); put(im, sx + 2, sy, R0);
      put(im, sx, sy + 1, M2); put(im, sx + 1, sy + 1, M1); put(im, sx + 2, sy + 1, K);
    }
  }
  drawBlock(im, 2, 16, 38, 7, 2, {
    roof: M3, roofLit: M5, roofMid: M2, face: M1, faceDark: M0, rivets: true,
  });
  drawBlock(im, 16, 13, 10, 9, 3, {
    roof: R1, roofLit: R2, roofMid: R0, face: M2, faceDark: M0,
  });
  put(im, 19, 15, M5); put(im, 20, 15, M4);
  recordHeight(H, W, 2, 16, 38, 7, 10);
  recordHeight(H, W, 16, 13, 10, 9, 12);
  castHeightShadow(im, H, 0.95);
  return trimAlpha(im);
}

// ── Curated 8-sprite Classic Stage 10 Landmark Pack ─────────────────────────────────────────────────────────────────
const ITEMS = [
  ['searchlight_tower', cleanPixelLabLandmark(
    't10_lm_searchlight_tower/raw_7.png',
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, R1, R2],
    LANDMARK_SHADOW_TIERS.tall,
  )],
  ['flak_tower', cleanPixelLabLandmark(
    't10_lm_flak_tower_v2/raw_1.png',
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, R1, G2],
    LANDMARK_SHADOW_TIERS.tall,
  )],
  ['gatehouse', cleanPixelLabLandmark(
    't10_lm_gatehouse/raw_1.png',
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, R2, BN2],
    LANDMARK_SHADOW_TIERS.medTall,
  )],
  ['smokestack', cleanPixelLabLandmark(
    't10_lm_smokestack_v2/raw_23.png',
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, G1, G2, G3],
    LANDMARK_SHADOW_TIERS.tall,
  )],
  ['train_shed', cleanPixelLabLandmark(
    't10_lm_train_shed_v2/raw_4.png',
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, M6, G2],
    LANDMARK_SHADOW_TIERS.medTall,
  )],
  ['banner_masts', makeBannerMasts()],
  ['wrecked_siege', cleanPixelLabLandmark(
    't10_lm_wrecked_siege/raw_11.png',
    [K, E0, E1, E2, E3, M0, M1, M2, M3, M4, G1, G2, G3],
    LANDMARK_SHADOW_TIERS.low,
    { removeStraySpecks: false }, // preserve intentional scattered dirt rubble clumps around crater rim
  )],
  ['ammo_crane', makeAmmoCrane()],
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
      if (a === 255) cols.add((im.data[so] << 16) | (im.data[so + 1] << 8) | im.data[so + 2]);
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
  generator: 'tools/artgen/stages/classic_s10_landmarks.mjs@2',
  image: 'landmarks.png',
  sprites,
};

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'landmarks.png'), encodePng(sheet));
writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`classic_s10-landmarks: ${sprites.length} sprites, ${sheetW}x${sheetH}`);
for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h}`);

const pi = process.argv.indexOf('--preview');
if (pi >= 0 && process.argv[pi + 1]) {
  const dir = resolve(process.argv[pi + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'landmarks-1x.png'), sheet);
  writePng(join(dir, 'landmarks-3x.png'), scaleNearest(sheet, 3));
}
