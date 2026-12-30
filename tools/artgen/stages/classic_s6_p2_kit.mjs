#!/usr/bin/env node
// Wave 7 (p2) Classic Stage 6 terrain kit updater:
// 1. Remaps existing committed assets/tiles/classic_s6/kit.png to the deepened assets/palettes/classic_s6.json
//    (lowered sand <= V 0.88, deep D0/D1 cast shadows, dark basalt/ironstone R0..R3 reg, dark shale H0..H3).
// 2. Replaces the `reg` + `sand_reg` Wang set with cached PixelLab `p2_s6_ts_sand_darkreg` and the `hardpan` +
//    `sand_hardpan` Wang set with cached PixelLab `p2_s6_ts_sand_shale` (deleting the pale salt cobblestone look!).
// Idempotent; preserves kit.json schema and all 16-col tile indices.
// Usage: node tools/artgen/stages/classic_s6_p2_kit.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../../gfx/png.mjs';
import { oklabDistSq, rgbToOklab } from '../clean.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const K = PAL.shared.black.toLowerCase();
const [D0, D1, D2, D3, D4, D5, D6, D7, H0, H1, H2, H3] = PAL.sand.map((c) => c.toLowerCase());
const [R0, R1, R2, R3, W0, W1, W2, W3] = PAL.ground.map((c) => c.toLowerCase());

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbHex = (r, g, b) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;

// Old-to-new palette remap for preserved tiles (walls, overlays, wadi, oasis, sand bases, shadow strips, drifts)
const REMAP = new Map([
  ['#6e3f26', D0], ['#8c5232', D1], ['#b67b48', D2], ['#c99459', D3],
  ['#d8a866', D4], ['#dbb26c', D5], ['#e0be7c', D6], ['#e2c68a', D7],
  ['#9e8466', H0], ['#c2aa86', H1], ['#d2be9a', H2], ['#d9cbb0', H3],
  ['#3d2b25', R0], ['#5d4334', R1], ['#82634a', R2], ['#a6825c', R3],
  ['#5a3822', W0], ['#7b5233', W1], ['#9b6c42', W2], ['#b98b57', W3],
]);

const kitJsonPath = join(ROOT, 'assets/tiles/classic_s6/kit.json');
const kitPngPath = join(ROOT, 'assets/tiles/classic_s6/kit.png');

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const kit = JSON.parse(readFileSync(kitJsonPath, 'utf8'));
const img = readPng(kitPngPath);

// 1. Remap all existing pixels in kit.png to new palette
let remapped = 0;
for (let i = 0; i < img.width * img.height; i++) {
  const o = i * 4;
  if (img.data[o + 3] === 0) continue;
  const h = rgbHex(img.data[o], img.data[o + 1], img.data[o + 2]);
  const to = REMAP.get(h);
  if (to) {
    img.data.set(hexRgb(to), o);
    remapped++;
  }
}

// Extract the remapped sand_v0 tile so all Wang lower-corner sand pixels match seamlessly
const sandEntry = kit.tiles.find((t) => t.id === 'sand_v0');
const sandTile = new Array(256);
for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
  const o = ((sandEntry.y + y) * img.width + sandEntry.x + x) * 4;
  sandTile[y * 16 + x] = rgbHex(img.data[o], img.data[o + 1], img.data[o + 2]);
}

// 2. Load and clean PixelLab Wang sets (`p2_s6_ts_sand_darkreg`, `p2_s6_ts_sand_shale`)
const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const SAND_SET = new Set([D0, D1, D2, D3, D4, D5, D6, D7]);

function quantiseTile(tileImg, allowedHexes) {
  const entries = allowedHexes.map((h) => ({ h, lab: rgbToOklab(...hexRgb(h)) }));
  const set = new Set(allowedHexes);
  const out = new Array(256);
  for (let i = 0; i < 256; i++) {
    const o = i * 4;
    const h = rgbHex(tileImg.data[o], tileImg.data[o + 1], tileImg.data[o + 2]);
    if (set.has(h)) { out[i] = h; continue; }
    const lab = rgbToOklab(tileImg.data[o], tileImg.data[o + 1], tileImg.data[o + 2]);
    let best = entries[0].h, bd = Infinity;
    for (const e of entries) { const d = oklabDistSq(lab, e.lab, 1.15); if (d < bd) { bd = d; best = e.h; } }
    out[i] = best;
  }
  return out;
}

function deditherHex(t) {
  const src = t.slice();
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
    const p = src[y * 16 + x], n = src[y * 16 + x - 1];
    if (n === p || src[y * 16 + x + 1] !== n || src[(y - 1) * 16 + x] !== n || src[(y + 1) * 16 + x] !== n) continue;
    if (src[(y - 1) * 16 + x - 1] === p && src[(y + 1) * 16 + x + 1] === p && src[(y - 1) * 16 + x + 1] === p && src[(y + 1) * 16 + x - 1] === p) {
      t[y * 16 + x] = n;
    }
  }
  return t;
}

function trueSandMask(t, mask) {
  const seen = new Uint8Array(256);
  const stack = [];
  for (const [bit, x, y] of [[1, 0, 0], [2, 15, 0], [4, 0, 15], [8, 15, 15]]) {
    if (mask & bit) continue;
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const X = x === 0 ? dx : x - dx, Y = y === 0 ? dy : y - dy;
      if (SAND_SET.has(t[Y * 16 + X]) && !seen[Y * 16 + X]) { seen[Y * 16 + X] = 1; stack.push(Y * 16 + X); }
    }
  }
  while (stack.length) {
    const i = stack.pop(), x = i & 15, y = i >> 4;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || X >= 16 || Y < 0 || Y >= 16) continue;
      const j = Y * 16 + X;
      if (!seen[j] && SAND_SET.has(t[j])) { seen[j] = 1; stack.push(j); }
    }
  }
  return seen;
}

function loadCleanSet(cacheKey, allowedHexes, upperSet, fallbackUpper, castShadow) {
  const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, cacheKey, 'meta.json'), 'utf8'));
  const byMask = new Map();
  for (const t of meta.tiles) {
    const m = cornerMask(t.corners);
    if (byMask.has(m)) continue;
    const raw = readPng(join(DEFAULT_RAW_DIR, cacheKey, `tile_${String(t.index).padStart(2, '0')}.png`));
    const q = quantiseTile(raw, allowedHexes);
    const sm = trueSandMask(q, m);
    for (let i = 0; i < 256; i++) {
      if (sm[i]) q[i] = sandTile[i];
      else if (!upperSet.has(q[i])) q[i] = fallbackUpper;
    }
    deditherHex(q);
    if (castShadow && m !== 0 && m !== 15) {
      const src = q.slice();
      const px = (x, y) => src[Math.max(0, Math.min(15, y)) * 16 + Math.max(0, Math.min(15, x))];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = y * 16 + x;
        if (!SAND_SET.has(src[i])) continue;
        for (let k = 1; k <= 4; k++) {
          if (upperSet.has(px(x - k, y - k)) || (k <= 2 && (upperSet.has(px(x - k, y)) || upperSet.has(px(x, y - k))))) {
            q[i] = k <= 2 ? D0 : D1;
            break;
          }
        }
      }
    }
    byMask.set(m, q);
  }
  for (let m = 0; m < 16; m++) if (!byMask.has(m)) throw new Error(`${cacheKey}: missing mask ${m}`);
  return byMask;
}

const darkRegSet = loadCleanSet(
  'p2_s6_ts_sand_darkreg',
  [K, D0, D1, D2, D3, D4, D5, R0, R1, R2, R3],
  new Set([K, R0, R1, R2, R3]),
  R2,
  true,
);
const darkShaleSet = loadCleanSet(
  'p2_s6_ts_sand_shale',
  [K, D0, D1, D2, D3, D4, H0, H1, H2, H3, R0, R1],
  new Set([K, H0, H1, H2, H3, R0, R1]),
  H2,
  false,
);

function writeTileIntoSheet(entry, hexArr) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const o = ((entry.y + y) * img.width + entry.x + x) * 4;
    img.data.set([...hexRgb(hexArr[y * 16 + x]), 255], o);
  }
}

let replaced = 0;
for (const entry of kit.tiles) {
  if (entry.kind === 'base' && entry.material === 'reg') {
    writeTileIntoSheet(entry, darkRegSet.get(15));
    replaced++;
  } else if (entry.kind === 'transition' && entry.transitionPair === 'sand_reg') {
    writeTileIntoSheet(entry, darkRegSet.get(entry.maskBits));
    replaced++;
  } else if (entry.kind === 'base' && entry.material === 'hardpan') {
    writeTileIntoSheet(entry, darkShaleSet.get(15));
    replaced++;
  } else if (entry.kind === 'transition' && entry.transitionPair === 'sand_hardpan') {
    writeTileIntoSheet(entry, darkShaleSet.get(entry.maskBits));
    replaced++;
  }
}

writePng(kitPngPath, img);
console.log(`classic_s6 kit updated: remapped ${remapped} px, replaced ${replaced} darkreg/shale tiles`);
}
