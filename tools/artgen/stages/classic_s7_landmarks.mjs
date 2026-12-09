#!/usr/bin/env node
// Classic Stage 7 (Metropolis & Canal) decorative landmark pack (task t7): ids v8p_lm_s7_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/classic_s7_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/classic_s7-landmarks/{manifest.json,landmarks.png}. Pure deterministic Node ESM.
//
// Processes the 7 cherry-picked PixelLab v2 Pro hero-building candidates (agents/graphics-review/phase1/p1c/raw/t7_lm_*)
// through tools/artgen/clean.mjs (OKLab palette-lock strictly <= 16 colours per sprite on the classic_s7 palette,
// orphan cleanup, selective top-left shadow-side outlining) and tools/artgen/landmarkShadow.mjs (unified #0b0d1a
// alpha-150 45-deg lower-right hard cast shadow, with extra-long tapering spire shadows on the clock tower,
// cathedral spire, and power station smokestacks so the metropolitan skyline reads unmistakably from above).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

// Cherry-picked best PixelLab v2 Pro candidate per hero landmark, its curated <= 16-colour ramp,
// and its height-tiered unified lower-right cast shadow parameters.
const SPECS = [
  {
    name: 'domed_hall',
    raw: 't7_lm_domed_hall/raw_5.png',
    colors: [K, ...CR, ST[0], ST[2], ST[4], ...VG, BR[2], BR[3]],
    shadowLen: 8,
    extraShadow: (w, h) => [{ cx: Math.round(w * 0.5), cy: Math.round(h * 0.48), r: 8, len: 13 }],
  },
  {
    name: 'stadium',
    raw: 't7_lm_stadium/raw_6.png',
    colors: [K, ...SN, ST[0], ST[2], ST[4], TF[1], TF[2], TF[3], TF[4], CR[1]],
    shadowLen: 7,
  },
  {
    name: 'clock_tower',
    raw: 't7_lm_clock_tower/raw_24.png',
    colors: [K, ...CR, ST[0], ST[2], VG[0], VG[1], VG[2], VG[3], BR[2], BR[3]],
    shadowLen: 9,
    // Very long dramatic tapering diagonal spire shadow (signature vertical skyscraper height cue!)
    spireShadow: (w, h) => ({ x0: Math.round(w * 0.5), y0: Math.round(h * 0.16), baseHalfW: 5, len: 42 }),
  },
  {
    name: 'rail_terminus',
    raw: 't7_lm_rail_terminus/raw_6.png',
    colors: [K, SN[0], SN[1], SN[3], ...TC, ST[0], ST[2], ST[4], ...GL],
    shadowLen: 8,
  },
  {
    name: 'power_station',
    raw: 't7_lm_power_station/raw_4.png',
    colors: [K, SN[0], SN[1], SN[3], ...TC, ST[0], ST[1], ST[2], ST[4], GL[0], GL[2]],
    shadowLen: 7,
    // Three parallel long diagonal chimney shadows projecting from the east smokestack row
    extraShadow: (w, h) => [
      { cx: Math.round(w * 0.84), cy: Math.round(h * 0.22), r: 3, len: 18 },
      { cx: Math.round(w * 0.84), cy: Math.round(h * 0.50), r: 3, len: 18 },
      { cx: Math.round(w * 0.84), cy: Math.round(h * 0.78), r: 3, len: 18 },
    ],
  },
  {
    name: 'cathedral_spire',
    raw: 't7_lm_cathedral_spire/raw_5.png',
    colors: [K, ...CR, ST[1], ST[2], ST[3], ST[4], VG[1], VG[3], VG[4], BR[3]],
    shadowLen: 8,
    // Soaring crossing needle spire casts a razor-sharp tapering diagonal shadow
    spireShadow: (w, h) => ({ x0: Math.round(w * 0.5), y0: Math.round(h * 0.36), baseHalfW: 4, len: 36 }),
  },
  {
    name: 'harbour_crane',
    raw: 't7_lm_harbour_crane/raw_9.png',
    colors: [K, SN[0], SN[2], SN[4], ...ST, ...TC, GL[0], GL[2], GL[3]],
    shadowLen: 9,
  },
];

/** Add extra tapering spire or tall-tower cast shadow in unified #0b0d1a @ alpha 150 (never overwrites opaque body). */
function addTallShadowExtras(img, spec, bodyW, bodyH) {
  if (!spec.spireShadow && !spec.extraShadow) return img;
  const [sr, sg, sb] = LANDMARK_SHADOW_RGB;
  const padX = spec.spireShadow ? 38 : 16;
  const padY = spec.spireShadow ? 38 : 16;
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
      const hw = Math.max(0.5, baseHalfW * (1 - t * 0.85));
      for (let w = -Math.ceil(hw); w <= Math.ceil(hw); w++) {
        if (Math.abs(w) <= hw) {
          putSh(x0 + s + w, y0 + s - w);
          putSh(x0 + s + w + 1, y0 + s - w);
        }
      }
    }
  }
  if (spec.extraShadow) {
    for (const c of spec.extraShadow(bodyW, bodyH)) {
      for (let s = 1; s <= c.len; s++) {
        for (let dy = -c.r; dy <= c.r; dy++) for (let dx = -c.r; dx <= c.r; dx++) {
          if (dx * dx + dy * dy <= c.r * c.r) putSh(c.cx + dx + s, c.cy + dy + s);
        }
      }
    }
  }
  return trimAlpha(out);
}

function processLandmark(spec) {
  const raw = readPng(join(DEFAULT_RAW_DIR, spec.raw));
  // Hard alpha threshold >= 128 so zero fuzzy anti-aliased fringe pixels survive
  const hard = { width: raw.width, height: raw.height, data: raw.data.slice() };
  for (let i = 0; i < hard.data.length; i += 4) {
    if (hard.data[i + 3] < 128) {
      hard.data[i] = hard.data[i + 1] = hard.data[i + 2] = hard.data[i + 3] = 0;
    } else {
      hard.data[i + 3] = 255;
    }
  }
  const trimmed = trimAlpha(hard);
  const pal = buildPaletteEntries(spec.colors);
  let img = quantiseToPalette(trimmed, pal, { lWeight: 1.2 });
  img = removeOrphanPixels(img, { wrap: false, passes: 1, removeStraySpecks: true });
  // Lift #0b0d1a off lit NW exterior edges while preserving crisp #0b0d1a on SE shadow edges!
  img = applySelectiveOutline(img, pal, { outlineHex: K, shadowThreshold: 0.08 });
  const bodyW = img.width, bodyH = img.height;

  // Unified #0b0d1a alpha-150 45-degree lower-right hard cast shadow
  img = addHardCastShadow(img, {
    dx: spec.shadowLen,
    dy: spec.shadowLen,
    shadowHex: LANDMARK_SHADOW_HEX,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });
  img = addTallShadowExtras(img, spec, bodyW, bodyH);

  // Strict QA audit: <= 16 opaque colours, zero forbidden bullet-band or hazard-yellow pixels
  const cols = new Set();
  for (let p = 0; p < img.data.length; p += 4) {
    if (img.data[p + 3] < 255) continue;
    const r = img.data[p], g = img.data[p + 1], b = img.data[p + 2];
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${spec.name}: forbidden magenta pixel`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${spec.name}: hazard yellow pixel`);
    cols.add((r << 16) | (g << 8) | b);
  }
  if (cols.size > 16) throw new Error(`${spec.name}: ${cols.size} opaque colours (cap 16)`);
  return { name: spec.name, raw: spec.raw, img, colors: cols.size };
}

const built = SPECS.map(processLandmark);

// Pack deterministically with 2 px gutter
const PAD = 2;
const ROW_W = 280;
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
  generator: 'tools/artgen/stages/classic_s7_landmarks.mjs (PixelLab v2 Pro + clean.mjs + landmarkShadow.mjs) t7@2',
  image: 'landmarks.png',
  note: 'Decorative Classic Stage 7 (Metropolis & Canal) hero-building landmarks, PixelLab v2 Pro cleaned & palette-locked to classic_s7.json, selective NW-lit outline, unified hard cast shadow (#0b0d1a, alpha 150) at 45 degrees lower-right. Map anchors v8_landmark_<type> resolve to v8p_lm_s7_<type>.',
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
    rawSource: `pixellab:${p.raw}`,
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
    bg.data[i * 4 + 0] = Math.round(86 * (1 - a) + sheet.data[i * 4 + 0] * a);
    bg.data[i * 4 + 1] = Math.round(104 * (1 - a) + sheet.data[i * 4 + 1] * a);
    bg.data[i * 4 + 2] = Math.round(126 * (1 - a) + sheet.data[i * 4 + 2] * a);
    bg.data[i * 4 + 3] = 255;
  }
  writeFileSync(join(dir, 'landmarks-1x.png'), encodePng(bg));
  writeFileSync(join(dir, 'landmarks-3x.png'), encodePng(scaleNearest(bg, 3)));
  console.log('preview ->', dir);
}
