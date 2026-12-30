#!/usr/bin/env node
// Classic Stage 7 (Metropolis & Canal) decorative landmark pack (task t7 + q5 polish):
//   node tools/artgen/stages/classic_s7_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/classic_s7-landmarks/{manifest.json,landmarks.png}. Pure deterministic Node ESM.
//
// q5 polish:
//   - Removes the cruciform `cathedral_spire` landmark whose blue-grey silhouette read as a parked fighter jet.
//   - Preserves the 6 strong architectural landmarks (domed_hall, stadium, clock_tower, rail_terminus, power_station,
//     harbour_crane) from the existing committed sheet (idempotent) and adds 5 clearly civilian PixelLab v2 Pro
//     set-pieces: `civic_library` (courtyard museum), `art_deco_tower` (monumental ziggurat tower with 44 px spire
//     shadow), `waterfront_shed` (harbour warehouse + grain silos), and two unarmed merchant canal barges
//     (`cargo_barge`, `cargo_barge_timber`) to break up the Grand Canal pier comb.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  addHardCastShadow,
  applySelectiveOutline,
  buildPaletteEntries,
  isForbiddenMagenta,
  quantiseToPalette,
  removeOrphanPixels,
  rgbToHsv,
} from '../clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_RGB,
  trimAlpha,
} from '../landmarkShadow.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s7-landmarks');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s7.json'), 'utf8'));

const K = P.shared.black;
const ST = P.structures.steel;
const SN = P.structures.stone;
const CR = P.structures.cream;
const TC = P.structures.terracotta;
const VG = P.structures.verdigris;
const TF = P.structures.turf;
const GL = P.structures.glass;
const BR = P.structures.bronze;

// Existing committed landmarks preserved verbatim from landmarks.png (drops the jet-like cathedral_spire).
const KEEP_NAMES = ['domed_hall', 'stadium', 'clock_tower', 'rail_terminus', 'power_station', 'harbour_crane'];

// New clearly civilian q5 PixelLab v2 Pro landmarks.
const NEW_SPECS = [
  {
    name: 'civic_library',
    raw: 'q5/q5_s7_lm_civic_library/raw_1.png',
    colors: [K, ...CR, SN[1], SN[3], ...TF.slice(0, 4), VG[2], TC[1], TC[2]],
    shadowLen: 8,
  },
  {
    name: 'art_deco_tower',
    raw: 'q5/q5_s7_lm_art_deco_tower/raw_10.png',
    colors: [K, ...CR, SN[1], SN[2], SN[3], SN[4], ST[1], ST[2], ST[3], ST[4], BR[2]],
    shadowLen: 11,
    // Monumental stepped skyscraper casts a dramatic 42 px tapering shadow across surrounding avenues
    spireShadow: (w, h) => ({ x0: Math.round(w * 0.5), y0: Math.round(h * 0.48), baseHalfW: 11, len: 42 }),
  },
  {
    name: 'waterfront_shed',
    raw: 'q5/q5_s7_lm_waterfront_shed/raw_9.png',
    colors: [K, ...CR, ...SN, ST[0], ST[2], ST[4], BR[1], BR[2]],
    shadowLen: 7,
  },
  {
    name: 'cargo_barge',
    raw: 'q5/q5_s7_lm_cargo_barge/raw_0.png',
    colors: [K, ...TC, ...CR, SN[0], SN[2], SN[4], BR[0], BR[1], BR[2]],
    shadowLen: 5,
  },
  {
    name: 'cargo_barge_timber',
    raw: 'q5/q5_s7_lm_cargo_barge/raw_3.png',
    colors: [K, ...TC, ...CR, SN[0], SN[2], BR[0], BR[1], BR[2], BR[3]],
    shadowLen: 5,
  },
];

function cropRgba(img, sx, sy, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcOff = ((sy + y) * img.width + sx) * 4;
    data.set(img.data.subarray(srcOff, srcOff + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

function addTallShadowExtras(img, spec, bodyW, bodyH) {
  if (!spec.spireShadow && !spec.extraShadow) return img;
  const [sr, sg, sb] = LANDMARK_SHADOW_RGB;
  const padX = spec.spireShadow ? 44 : 16;
  const padY = spec.spireShadow ? 44 : 16;
  const W = img.width + padX;
  const H = img.height + padY;
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < img.height; y++) {
    out.data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), y * W * 4);
  }
  const putSh = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 4;
    if (out.data[o + 3] === 0) out.data.set([sr, sg, sb, LANDMARK_SHADOW_ALPHA], o);
  };
  if (spec.spireShadow) {
    const { x0, y0, baseHalfW, len } = spec.spireShadow(bodyW, bodyH);
    for (let s = 1; s <= len; s++) {
      const t = s / len;
      const hw = Math.max(1.5, baseHalfW * (1 - t * 0.72));
      for (let w = -Math.ceil(hw); w <= Math.ceil(hw); w++) {
        if (Math.abs(w) <= hw) {
          putSh(x0 + s + w, y0 + s - w);
          putSh(x0 + s + w + 1, y0 + s - w);
        }
      }
    }
  }
  return trimAlpha(out);
}

function auditColors(name, img) {
  const cols = new Set();
  for (let p = 0; p < img.data.length; p += 4) {
    if (img.data[p + 3] < 255) continue;
    const r = img.data[p], g = img.data[p + 1], b = img.data[p + 2];
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${name}: forbidden magenta pixel`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${name}: hazard yellow pixel`);
    cols.add((r << 16) | (g << 8) | b);
  }
  if (cols.size > 16) throw new Error(`${name}: ${cols.size} opaque colours (cap 16)`);
  return cols.size;
}

function processNewLandmark(spec) {
  const raw = readPng(join(DEFAULT_RAW_DIR, spec.raw));
  const hard = { width: raw.width, height: raw.height, data: raw.data.slice() };
  for (let i = 0; i < hard.data.length; i += 4) {
    if (hard.data[i + 3] < 128) {
      hard.data[i] = hard.data[i + 1] = hard.data[i + 2] = hard.data[i + 3] = 0;
    } else {
      hard.data[i + 3] = 255;
    }
  }
  // Drop tiny disconnected floating pixel specks (< 24 px) before trimming & casting shadows
  {
    const W = hard.width, H = hard.height, seen = new Uint8Array(W * H);
    for (let p0 = 0; p0 < W * H; p0++) {
      if (seen[p0] || hard.data[p0 * 4 + 3] < 255) continue;
      const comp = [], st = [p0];
      seen[p0] = 1;
      while (st.length) {
        const q = st.pop();
        comp.push(q);
        const x = q % W, y = (q / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const np = ny * W + nx;
          if (!seen[np] && hard.data[np * 4 + 3] >= 255) { seen[np] = 1; st.push(np); }
        }
      }
      if (comp.length < 24) {
        for (const q of comp) { hard.data[q * 4] = hard.data[q * 4 + 1] = hard.data[q * 4 + 2] = hard.data[q * 4 + 3] = 0; }
      }
    }
  }
  const trimmed = trimAlpha(hard);
  const pal = buildPaletteEntries([...new Set(spec.colors)]);
  let img = quantiseToPalette(trimmed, pal, { lWeight: 1.2 });
  img = removeOrphanPixels(img, { wrap: false, passes: 1, removeStraySpecks: true });
  img = applySelectiveOutline(img, pal, { outlineHex: K, shadowThreshold: 0.08 });
  const bodyW = img.width, bodyH = img.height;

  img = addHardCastShadow(img, {
    dx: spec.shadowLen,
    dy: spec.shadowLen,
    shadowHex: LANDMARK_SHADOW_HEX,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });
  img = addTallShadowExtras(img, spec, bodyW, bodyH);
  const colors = auditColors(spec.name, img);
  return { name: spec.name, raw: `pixellab:${spec.raw}`, img, colors };
}

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
// Read kept sprites from existing committed landmarks.png + manifest.json
const prevManifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
const prevPng = readPng(join(OUT, prevManifest.image));
const kept = KEEP_NAMES.map((name) => {
  const id = `v8p_lm_s7_${name}`;
  const entry = prevManifest.sprites.find((s) => s.id === id);
  if (!entry) throw new Error(`missing kept sprite ${id} in existing manifest`);
  const img = cropRgba(prevPng, entry.x, entry.y, entry.w, entry.h);
  const colors = auditColors(name, img);
  return { name, raw: entry.rawSource ?? `preserved:${id}`, img, colors };
});

const added = NEW_SPECS.map(processNewLandmark);
const built = [...kept, ...added];

// Pack deterministically with 2 px gutter
const PAD = 2;
const ROW_W = 320;
let curX = PAD, curY = PAD, rowH = 0, sheetW = 0;
const placed = [];
for (const b of built) {
  if (curX + b.img.width + PAD > ROW_W && curX > PAD) {
    curX = PAD;
    curY += rowH + PAD;
    rowH = 0;
  }
  placed.push({ ...b, x: curX, y: curY });
  curX += b.img.width + PAD;
  rowH = Math.max(rowH, b.img.height);
  sheetW = Math.max(sheetW, curX);
}
const sheetH = curY + rowH + PAD;
const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
for (const p of placed) {
  for (let y = 0; y < p.img.height; y++) {
    sheet.data.set(
      p.img.data.subarray(y * p.img.width * 4, (y + 1) * p.img.width * 4),
      ((p.y + y) * sheetW + p.x) * 4,
    );
  }
}

mkdirSync(OUT, { recursive: true });
writePng(join(OUT, 'landmarks.png'), sheet);
const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s7_landmarks.mjs (PixelLab v2 Pro + clean.mjs + landmarkShadow.mjs) q5@1',
  image: 'landmarks.png',
  note: 'Decorative Classic Stage 7 (Metropolis & Canal) hero-building and civilian canal landmarks, PixelLab v2 Pro cleaned & palette-locked to classic_s7.json, selective NW-lit outline, unified hard cast shadow (#0b0d1a, alpha 150) at 45 degrees lower-right. Map anchors v8_landmark_<type> resolve to v8p_lm_s7_<type>.',
  sprites: placed.map((p) => ({
    id: `v8p_lm_s7_${p.name}`,
    x: p.x,
    y: p.y,
    w: p.img.width,
    h: p.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s7', p.name],
    rawSource: p.raw,
    colors: p.colors,
  })),
};
writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(
  `classic_s7-landmarks (${sheetW}x${sheetH}):`,
  placed.map((p) => `${p.name}(${p.img.width}x${p.img.height}, ${p.colors}c)`).join(', '),
);

const prevIdx = process.argv.indexOf('--preview');
if (prevIdx !== -1 && process.argv[prevIdx + 1]) {
  const dir = resolve(process.argv[prevIdx + 1]);
  mkdirSync(dir, { recursive: true });
  const bg = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
  for (let i = 0; i < sheetW * sheetH; i++) {
    const a = sheet.data[i * 4 + 3] / 255;
    bg.data[i * 4 + 0] = Math.round(76 * (1 - a) + sheet.data[i * 4 + 0] * a);
    bg.data[i * 4 + 1] = Math.round(92 * (1 - a) + sheet.data[i * 4 + 1] * a);
    bg.data[i * 4 + 2] = Math.round(112 * (1 - a) + sheet.data[i * 4 + 2] * a);
    bg.data[i * 4 + 3] = 255;
  }
  writeFileSync(join(dir, 'landmarks-1x.png'), encodePng(bg));
  writeFileSync(join(dir, 'landmarks-3x.png'), encodePng(scaleNearest(bg, 3)));
  console.log('preview ->', dir);
}
}
