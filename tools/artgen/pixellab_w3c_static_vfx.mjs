#!/usr/bin/env node
// Lane W3C (P7) — PixelLab static VFX decals: ground craters, napalm scorches, water oil slicks and cumulus clouds.
//
// Twenty native-1× decals replace the code-painted stand-ins (all compiled into one compact RLE module):
//   v8_crater_{12,20,28,40}{,_b}   opaque 3-tone scorched blast craters (L1, 1×; `_b` = second variant per size)
//   v8_water_slick_{20,28,40}      dark oil slick + foam ripple + charred floating wreckage (L1, 1×)
//   napalm_scorch_{0,1,2}          24×24 dark desaturated burn marks, alpha <= 178 (L1, nearest ×2 into the 48×48 2× sprite)
//   cloud_wisp_{0..5}              64×48 cumulus, alpha <= 120 (L0, nearest ×2 into the 128×96 2× sprite)
//
// Modes (`--build` and `--check` never touch the PixelLab API or `agents/`):
//   --build (default)     assets/vfx/pl_decals/{manifest.json,*.png} -> src/render/sprites/bakery/plDecalsData.ts
//   --check               rebuilds plDecalsData.ts in memory and verifies the committed file byte-for-byte
//   --generate [keys...]  sequential cached `/generate-image-v2` calls into agents/pixellab-upgrade/w3c/ (lane cap 400,
//                         estCost 15 pre-call guard, subscription floor cost + 50, USD credit untouched, every usage
//                         record `type: "generations"`, job id persisted before polling), plus 4× contact sheets
//   --sheets [keys...]    rebuilds the candidate contact sheets from the raw cache
//   --curate [ids...]     cleans the picked raw candidates (CURATION) into assets/vfx/pl_decals/<id>.png + manifest.json
//   --preview             writes 4× before/after boards of all 20 decals over dark/grass/sand/water into agents/
//   --fix-exp-lg5         one-shot continuity fix of assets/vfx/nb3_sources/v8_fx_exp_lg_5.png (0 gens; see below)
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { buildPaletteEntries, isForbiddenMagenta, oklabDistSq, rgbToHex, rgbToHsv, rgbToOklab } from './clean.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');
const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w3c');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const LEDGER = join(RAW_DIR, 'usage-ledger.jsonl');
const SRC_DIR = join(REPO_ROOT, 'assets', 'vfx', 'pl_decals');
const MANIFEST = join(SRC_DIR, 'manifest.json');
const OUT_TS = join(REPO_ROOT, 'src', 'render', 'sprites', 'bakery', 'plDecalsData.ts');

const LANE_CAP = 400;
const EST_COST = 15;
const MIN_LEFT = 50;

// ── Palettes ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Craters keep the v8Fx.ts opaque 3-tone contract (tests/render/v8Fx.test.ts: 2–3 colours, ΔV >= 0.25 vs ground).
const CRATER_PIT = '#0b090e'; // V 0.055 deep black-charcoal blast pit
const CRATER_SOOT = '#1c1416'; // V 0.110 scorched soot basin & ragged rim
const CRATER_EMBER = '#3b1812'; // V 0.231 warm dark crimson-rust lip
const CRATER_FINAL = [CRATER_PIT, CRATER_SOOT, CRATER_EMBER];
// Napalm scorch: GROUND_FX scorch ramp (palette.ts), every tone S <= 0.45, V <= 0.35.
const SCORCH = ['#161412', '#221e1b', '#2c2622', '#36302b', '#4a3a2d'];
const SCORCH_ALPHA = { '#161412': 178, '#221e1b': 172, '#2c2622': 160, '#36302b': 146, '#4a3a2d': 178 };
// Water oil slick: v8Fx.ts outline/oil/sea-spray/foam + units.json steel & dark-metal debris + charred rust.
const SLICK = [
  '#0b0d1a', '#102042', '#1a3050', '#24414e', '#3a3048',
  '#63a0e8', '#bfe3f5',
  '#22262e', '#38445a', '#62728a', '#93a4b8', '#3b1812',
];
// Oil reads through to the sea (v8Fx.ts painted it at 185–215); foam at 200–230; wreckage opaque.
const SLICK_ALPHA = {
  '#0b0d1a': 220, '#102042': 200, '#1a3050': 196, '#24414e': 196, '#3a3048': 196,
  '#63a0e8': 200, '#bfe3f5': 228,
  '#22262e': 255, '#38445a': 255, '#62728a': 255, '#93a4b8': 255, '#3b1812': 255,
};
// Cumulus: cool white -> slate shadow (T.cloudWisp #d5dce0 / T.cloudWispShade #aab4ba are inside the ramp). The top
// stays below pure white: tests/render/regionalAir.test.ts bounds channel × tint (0x020820 blue 32) strictly < 32 × 255.
const CLOUD = ['#f7fafc', '#eef3f6', '#d5dce0', '#bcc6cc', '#aab4ba', '#8c98a2', '#707c88'];
// Peak cloud alpha stays at the code-painted wisp's 120 (tests/render/regionalAir.test.ts: C8 squall strength).
const CLOUD_BODY_ALPHA = 120;
const CLOUD_EDGE_ALPHA = 72;
const PALETTES = { CRATER: CRATER_FINAL, SCORCH, SLICK, CLOUD };

// ── PixelLab jobs (`/generate-image-v2`, sequential, cached) ─────────────────────────────────────────────────────────
const LOOK =
  'strictly overhead 90-degree top-down orthographic view, 16-bit Toaplan / Raiden DX military arcade shoot-em-up ' +
  'pixel art, single top-left key light, crisp hard chunky pixel clusters, no anti-aliasing, no text, ' +
  'isolated on a transparent background';
const CRATER_SUBJECT =
  'single bomb blast crater decal scorched flat into the ground: an irregular asymmetric ragged blackened soot splash ' +
  'with jagged blast teeth and a few loose soot specks around the rim, a dark warm crimson-rust scorched inner lip on ' +
  'the lower-right inner wall, a deep black pit slightly offset to the upper-left, not a perfect circle, not a ' +
  'starfish, no grass, no sand, no fire, no smoke';
const SLICK_SUBJECT =
  'single floating crude oil slick decal on the sea surface after a ship was sunk: an irregular asymmetric spreading ' +
  'black-navy oil puddle with faint dull iridescent teal and violet sheen swirls, a broken thin ring of pale foam ' +
  'ripples hugging its edge, two or three small charred broken wooden planks and grey steel hull debris fragments ' +
  'floating in the oil, flat decal, no water background, no fire';
const SCORCH_SUBJECT =
  'single flat napalm burn scorch mark decal on the ground: an irregular blotchy charred black soot splatter with ' +
  'ragged splashed edges and a few drips, darker charred core, dusty grey-brown ash fringe, a few dull dark ember ' +
  'flecks, completely flat, no flames, no smoke, no crater rim';
const CLOUD_SUBJECT =
  'single fluffy white cumulus cloud seen from directly above from high altitude, puffy rounded billowing lobes, bright ' +
  'sunlit white tops on the upper-left and soft cool grey-blue shaded undersides on the lower-right, clean readable ' +
  'cloud silhouette, 16-bit arcade shmup sky cloud, no ground, no sky background';

const job = (cacheKey, kind, palKey, w, h, subject, seed, extra = '') => ({
  cacheKey, kind, palKey, w, h, seed,
  description: `${subject}${extra ? `, ${extra}` : ''}, ${LOOK}`,
});

// PixelLab fills ~75% of a `no_background` canvas, so each decal is generated on a ~1.3× larger canvas and its
// native-1× content is trimmed into the committed size (a crop, never a rescale). PixelLab rejects < 16 px canvases.
export const JOBS = [
  job('w3c_crater_16', 'crater', 'CRATER', 16, 16, CRATER_SUBJECT, 7301, 'very small compact crater'), // -> 12
  job('w3c_crater_24', 'crater', 'CRATER', 24, 24, CRATER_SUBJECT, 7302), // -> 20
  job('w3c_crater_40', 'crater', 'CRATER', 40, 40, CRATER_SUBJECT, 7304), // -> 28 (content 24–28 px)
  job('w3c_crater_52', 'crater', 'CRATER', 52, 52, CRATER_SUBJECT, 7305), // -> 40
  job('w3c_slick_24', 'slick', 'SLICK', 24, 24, SLICK_SUBJECT, 7311), // -> 20
  job('w3c_slick_36', 'slick', 'SLICK', 36, 36, SLICK_SUBJECT, 7312), // -> 28
  job('w3c_slick_52', 'slick', 'SLICK', 52, 52, SLICK_SUBJECT, 7313), // -> 40
  job('w3c_scorch_32', 'scorch', 'SCORCH', 32, 32, SCORCH_SUBJECT, 7321), // -> 24
  job('w3c_cloud_80', 'cloud', 'CLOUD', 80, 60, CLOUD_SUBJECT, 7331), // -> 64×48 (content 57–68 px wide)
  job('w3c_cloud_72', 'cloud', 'CLOUD', 72, 54, CLOUD_SUBJECT, 7333), // -> 64×48
  job('w3c_cloud_72_bank', 'cloud', 'CLOUD', 72, 54, CLOUD_SUBJECT, 7332,
    'a wide flat drifting cumulus bank made of several merged puffs, much wider than tall, ragged trailing wisps on one side'),
];

// ── Curation: picked raw candidates -> committed cleaned 1× sources (filled in after visual inspection) ─────────────
// `size` is the committed canvas: the cleaned content is re-centred into it (never rescaled).
const sq = (n) => ({ w: n, h: n });
export const CURATION = {
  // Craters: round blast pit with a rust crescent on the lower-right inner wall (base) vs a ragged splash (`_b`).
  v8_crater_12: { cacheKey: 'w3c_crater_16', index: 5, size: sq(12) },
  v8_crater_20: { cacheKey: 'w3c_crater_24', index: 2, size: sq(20) },
  v8_crater_28: { cacheKey: 'w3c_crater_40', index: 34, size: sq(28) },
  v8_crater_40: { cacheKey: 'w3c_crater_52', index: 3, size: sq(40) },
  v8_crater_12_b: { cacheKey: 'w3c_crater_16', index: 37, size: sq(12) },
  v8_crater_20_b: { cacheKey: 'w3c_crater_24', index: 23, size: sq(20) },
  v8_crater_28_b: { cacheKey: 'w3c_crater_40', index: 18, size: sq(28) },
  v8_crater_40_b: { cacheKey: 'w3c_crater_52', index: 6, size: sq(40) },
  // Oil slicks: translucent black-navy oil with teal sheen, broken foam ripple arcs and charred plank / steel wreckage.
  v8_water_slick_20: { cacheKey: 'w3c_slick_24', index: 54, size: sq(20) },
  v8_water_slick_28: { cacheKey: 'w3c_slick_36', index: 27, size: sq(28) },
  v8_water_slick_40: { cacheKey: 'w3c_slick_52', index: 13, size: sq(40) },
  // Napalm scorches: ragged splat with ash fringe / spray-speckled splat / oblong charred blot with an ash rim.
  napalm_scorch_0: { cacheKey: 'w3c_scorch_32', index: 9, size: sq(24) },
  napalm_scorch_1: { cacheKey: 'w3c_scorch_32', index: 36, size: sq(24) },
  napalm_scorch_2: { cacheKey: 'w3c_scorch_32', index: 22, size: sq(24) },
  // Cumulus (64×48): sunlit white tops on the upper-left, cool slate undersides on the lower-right.
  cloud_wisp_0: { cacheKey: 'w3c_cloud_80', index: 2, size: { w: 64, h: 48 } },
  cloud_wisp_1: { cacheKey: 'w3c_cloud_80', index: 1, size: { w: 64, h: 48 } },
  cloud_wisp_2: { cacheKey: 'w3c_cloud_80', index: 8, size: { w: 64, h: 48 } },
  // Wide drifting banks: trailing wisps / ragged trailing edge / flat-based bank.
  cloud_wisp_3: { cacheKey: 'w3c_cloud_72_bank', index: 0, size: { w: 64, h: 48 } },
  cloud_wisp_4: { cacheKey: 'w3c_cloud_72_bank', index: 15, size: { w: 64, h: 48 } },
  cloud_wisp_5: { cacheKey: 'w3c_cloud_72_bank', index: 6, size: { w: 64, h: 48 } },
};

// ── Tiny 3x5 bitmap font + raster helpers ────────────────────────────────────────────────────────────────────────────
const FONT = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  A: '010101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '111100101101111', H: '101101111101101', I: '111010010010111', J: '001001001101111',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '111101101101101', O: '111101101101111',
  P: '111101111100100', Q: '111101101111001', R: '110101110101101', S: '111100111001111', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', _: '000000000000111', '-': '000000111000000', ':': '000010000010000', '.': '000000000000010',
  ' ': '000000000000000', '/': '001001010100100',
};
function drawText(img, text, x0, y0, s, rgb) {
  let cx = x0;
  for (const ch of String(text).toUpperCase()) {
    const g = FONT[ch] ?? FONT[' '];
    for (let i = 0; i < 15; i++) {
      if (g[i] !== '1') continue;
      const gx = i % 3, gy = (i / 3) | 0;
      for (let sy = 0; sy < s; sy++) for (let sx = 0; sx < s; sx++) {
        const x = cx + gx * s + sx, y = y0 + gy * s + sy;
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4);
      }
    }
    cx += 4 * s;
  }
}
const blank = (w, h, rgba = [0, 0, 0, 0]) => {
  const img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  for (let i = 0; i < w * h; i++) img.data.set(rgba, i * 4);
  return img;
};
const copyImg = (img) => ({ width: img.width, height: img.height, data: Uint8Array.from(img.data) });
/** Alpha-composite `src` over opaque `dst` at (dx, dy). */
function blitOver(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const so = (y * src.width + x) * 4;
    const a = src.data[so + 3];
    if (!a) continue;
    const tx = dx + x, ty = dy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    const d = (ty * dst.width + tx) * 4;
    for (let k = 0; k < 3; k++) dst.data[d + k] = Math.round((src.data[so + k] * a + dst.data[d + k] * (255 - a)) / 255);
    dst.data[d + 3] = 255;
  }
}
function fillRect(img, x0, y0, w, h, rgb) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
    img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4);
  }
}
function bbox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (!img.data[(y * img.width + x) * 4 + 3]) continue;
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** Copy `img` into a `w × h` canvas with the content bbox centred (top-left bias on odd slack). */
function recentre(img, w, h) {
  const b = bbox(img);
  const out = blank(w, h);
  if (!b) return out;
  if (b.w > w || b.h > h) throw new Error(`content ${b.w}x${b.h} does not fit ${w}x${h}`);
  const dx = Math.floor((w - b.w) / 2) - b.x, dy = Math.floor((h - b.h) / 2) - b.y;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const so = (y * img.width + x) * 4;
    if (!img.data[so + 3]) continue;
    const tx = x + dx, ty = y + dy;
    out.data.set(img.data.subarray(so, so + 4), (ty * w + tx) * 4);
  }
  return out;
}
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rawFiles = (cacheKey) => {
  const dir = join(RAW_DIR, cacheKey);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^raw(_\d+)?\.png$/.test(f))
    .sort((a, b) => parseInt(a.replace(/\D+/g, '') || '0', 10) - parseInt(b.replace(/\D+/g, '') || '0', 10));
};

// ── Cleaning ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function binaryAlpha(img) {
  const out = copyImg(img);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] >= 128) out.data[i + 3] = 255;
    else out.data[i] = out.data[i + 1] = out.data[i + 2] = out.data[i + 3] = 0;
  }
  return out;
}
function snapToPalette(img, hexes) {
  const entries = buildPaletteEntries(hexes);
  const out = copyImg(img);
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue;
    const lab = rgbToOklab(out.data[i], out.data[i + 1], out.data[i + 2]);
    let best = entries[0], bd = Infinity;
    for (const e of entries) { const d = oklabDistSq(lab, e.lab, 1.15); if (d < bd) { bd = d; best = e; } }
    out.data.set(best.rgb, i);
  }
  return out;
}
/** 8-connected opaque components, largest first. */
function components(img) {
  const { width: w, height: h, data } = img;
  const seen = new Uint8Array(w * h);
  const out = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !data[i * 4 + 3]) continue;
    const comp = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop();
      comp.push(k);
      const x = k % w, y = (k / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!seen[n] && data[n * 4 + 3]) { seen[n] = 1; stack.push(n); }
      }
    }
    out.push(comp);
  }
  return out.sort((a, b) => b.length - a.length || a[0] - b[0]);
}
function dropSpecks(img, minIsland) {
  const out = copyImg(img);
  components(out).forEach((c, i) => { if (i > 0 && c.length < minIsland) for (const k of c) out.data.fill(0, k * 4, k * 4 + 4); });
  return out;
}
/** Fill fully enclosed transparent holes with the most common opaque 4-neighbour colour (solid decals). */
function fillHoles(img) {
  const { width: w, height: h } = img;
  const out = copyImg(img);
  const outside = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) { stack.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { stack.push(y * w, y * w + w - 1); }
  while (stack.length) {
    const k = stack.pop();
    if (outside[k] || out.data[k * 4 + 3]) continue;
    outside[k] = 1;
    const x = k % w, y = (k / w) | 0;
    if (x > 0) stack.push(k - 1); if (x < w - 1) stack.push(k + 1);
    if (y > 0) stack.push(k - w); if (y < h - 1) stack.push(k + w);
  }
  for (let pass = 0; pass < 8; pass++) {
    let changed = 0;
    for (let k = 0; k < w * h; k++) {
      if (outside[k] || out.data[k * 4 + 3]) continue;
      const x = k % w, y = (k / w) | 0;
      const tally = new Map();
      for (const n of [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1]) {
        if (n < 0 || !out.data[n * 4 + 3]) continue;
        const key = rgbToHex(out.data[n * 4], out.data[n * 4 + 1], out.data[n * 4 + 2]);
        tally.set(key, (tally.get(key) ?? 0) + 1);
      }
      if (!tally.size) continue;
      const [best] = [...tally].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      out.data.set([...hexRgb(best), 255], k * 4);
      changed++;
    }
    if (!changed) break;
  }
  return out;
}
/**
 * Zero 4-connected orphans (matches tools/artgen/clean.mjs `countOrphanPixels`): a pixel with opaque orthogonal
 * neighbours but none of its own colour takes the most common neighbour colour. Iterates to a fixed point.
 */
function fixOrphans(img) {
  const out = copyImg(img);
  const { width: w, height: h, data } = out;
  const key = (o) => (data[o] << 24 | data[o + 1] << 16 | data[o + 2] << 8 | data[o + 3]) >>> 0;
  for (let pass = 0; pass < 16; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (!data[o + 3]) continue;
      const c = key(o);
      const tally = new Map();
      let same = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = (ny * w + nx) * 4;
        if (!data[q + 3]) continue;
        const k = key(q);
        if (k === c) same = true;
        tally.set(k, (tally.get(k) ?? 0) + 1);
      }
      if (same || !tally.size) continue;
      const [best] = [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      data[o] = best >>> 24; data[o + 1] = (best >>> 16) & 255; data[o + 2] = (best >>> 8) & 255; data[o + 3] = best & 255;
      changed++;
    }
    if (!changed) break;
  }
  return out;
}
/** 4-connected colour orphans (RGB; any alpha > 0 counts as present, so a cloud's soft alpha rim is not an orphan). */
function countOrphans(img) {
  const { width: w, height: h, data } = img;
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (!data[o + 3]) continue;
    let same = 0, opaque = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = (ny * w + nx) * 4;
      if (!data[q + 3]) continue;
      opaque++;
      if (data[q] === data[o] && data[q + 1] === data[o + 1] && data[q + 2] === data[o + 2]) same++;
    }
    if (opaque && !same) n++;
  }
  return n;
}
/** Apply a per-colour alpha table to an opaque palette-snapped image. */
function applyAlphaTable(img, table) {
  const out = copyImg(img);
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue;
    const a = table[rgbToHex(out.data[i], out.data[i + 1], out.data[i + 2])];
    if (a === undefined) throw new Error(`no alpha for ${rgbToHex(out.data[i], out.data[i + 1], out.data[i + 2])}`);
    out.data[i + 3] = a;
  }
  return out;
}
/** Clouds: body at CLOUD_BODY_ALPHA, the outermost silhouette ring (4-neighbour transparent) at CLOUD_EDGE_ALPHA. */
function cloudAlpha(img) {
  const out = copyImg(img);
  const { width: w, height: h } = img;
  const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && img.data[(y * w + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!op(x, y)) continue;
    const edge = !op(x - 1, y) || !op(x + 1, y) || !op(x, y - 1) || !op(x, y + 1);
    out.data[(y * w + x) * 4 + 3] = edge ? CLOUD_EDGE_ALPHA : CLOUD_BODY_ALPHA;
  }
  return out;
}

/** Kind-specific raw candidate -> clean 1× decal (deterministic). */
export function cleanCandidate(raw, kind, { size, minIsland = 3 } = {}) {
  let img = binaryAlpha(raw);
  if (kind === 'crater') {
    img = snapToPalette(img, CRATER_FINAL);
    img = dropSpecks(img, minIsland);
    img = fillHoles(img);
    img = fixOrphans(img);
  } else if (kind === 'scorch') {
    img = snapToPalette(img, SCORCH);
    img = dropSpecks(img, minIsland);
    img = fixOrphans(img);
    img = applyAlphaTable(img, SCORCH_ALPHA);
  } else if (kind === 'slick') {
    img = snapToPalette(img, SLICK);
    img = dropSpecks(img, minIsland);
    img = fixOrphans(img);
    img = applyAlphaTable(img, SLICK_ALPHA);
  } else if (kind === 'cloud') {
    img = snapToPalette(img, CLOUD);
    img = dropSpecks(img, minIsland);
    img = fillHoles(img);
    img = fixOrphans(img);
    img = cloudAlpha(img);
  } else throw new Error(`unknown kind ${kind}`);
  if (size) img = recentre(img, size.w, size.h);
  return img;
}

// ── Contracts (enforced by --curate, --build and --check) ───────────────────────────────────────────────────────────
const GROUND_V = [0.39, 0.6, 0.87]; // v8Fx.test.ts: Stage 2 tarmac / grass / sand values
export function decalStats(img) {
  const { width: w, height: h, data } = img;
  const rgba = new Set(), rgb = new Set();
  let n = 0, vSum = 0, magenta = 0, maxA = 0, maxS = 0, maxV = 0, semi = 0, maxChannel = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4, a = data[o + 3];
    if (!a) continue;
    n++;
    if (a < 255) semi++;
    const [r, g, b] = [data[o], data[o + 1], data[o + 2]];
    rgb.add(rgbToHex(r, g, b));
    rgba.add(`${rgbToHex(r, g, b)}${a.toString(16).padStart(2, '0')}`);
    const hsv = rgbToHsv(r, g, b);
    vSum += hsv.v; maxA = Math.max(maxA, a); maxS = Math.max(maxS, hsv.s); maxV = Math.max(maxV, hsv.v);
    maxChannel = Math.max(maxChannel, r, g, b);
    if (isForbiddenMagenta(r, g, b)) magenta++;
  }
  return { n, colours: rgb.size, entries: rgba.size, meanV: n ? vSum / n : 0, maxA, maxS, maxV, maxChannel, semi, magenta, orphans: countOrphans(img), bbox: bbox(img) };
}
export function assertContract(id, kind, img) {
  const s = decalStats(img);
  const fail = (m) => { throw new Error(`${id}: ${m} (${JSON.stringify(s)})`); };
  if (s.magenta) fail('forbidden magenta');
  if (s.entries > 15) fail('more than 15 RGBA palette entries');
  if (s.orphans) fail('4-connected orphan pixels');
  if (kind === 'crater') {
    if (s.semi) fail('crater must be fully opaque');
    if (s.colours < 2 || s.colours > 3) fail('crater must use 2–3 dark colours');
    if (s.n <= 30) fail('crater too small');
    for (const gv of GROUND_V) if (gv - s.meanV < 0.25) fail(`deltaV vs ground ${gv} < 0.25`);
  } else if (kind === 'scorch') {
    if (s.maxA > 178) fail('scorch alpha > 178 (NAPALM_MAX_ALPHA)');
    if (s.maxS > 0.45 || s.maxV > 0.35) fail('scorch must stay S <= 0.45, V <= 0.35');
  } else if (kind === 'slick') {
    if (s.colours < 3 || s.colours > 16) fail('slick must use 3–16 colours');
  } else if (kind === 'cloud') {
    if (s.maxA > CLOUD_BODY_ALPHA) fail(`cloud alpha > ${CLOUD_BODY_ALPHA}`);
    if (s.colours > 8) fail('cloud must use <= 8 value tones');
    if (s.maxChannel > 252) fail('cloud channel > 252 (regionalAir tinted-brightness bound)');
  }
  return s;
}

// ── Contact sheets ───────────────────────────────────────────────────────────────────────────────────────────────────
const BG = {
  crater: [[60, 154, 62], [201, 165, 106], [82, 89, 100], [122, 90, 52]],
  scorch: [[60, 154, 62], [201, 165, 106], [82, 89, 100], [122, 90, 52]],
  slick: [[9, 57, 91], [14, 80, 114], [31, 74, 168], [3, 26, 53]],
  cloud: [[34, 103, 46], [9, 57, 91], [58, 63, 72], [201, 165, 106]],
};
function buildContactSheet(j, scale = 4) {
  const files = rawFiles(j.cacheKey);
  if (!files.length) return null;
  const cells = files.map((f) => {
    const raw = readPng(join(RAW_DIR, j.cacheKey, f));
    let img;
    try { img = cleanCandidate(raw, j.kind); } catch { img = binaryAlpha(raw); }
    return { f, img, b: bbox(img) };
  });
  // Clouds read over a dimmed preview: composite at 3x the in-game alpha so their shading is inspectable.
  const cw = j.w * scale + 12, ch = j.h * scale + 26;
  const cols = Math.min(j.w >= 40 ? 6 : 8, cells.length);
  const rows = Math.ceil(cells.length / cols);
  const sheet = blank(cols * cw, rows * ch + 24, [20, 24, 34, 255]);
  drawText(sheet, `${j.cacheKey} ${files.length}`, 6, 6, 2, [240, 244, 250]);
  const bgs = BG[j.kind];
  cells.forEach(({ f, img, b }, i) => {
    const x0 = (i % cols) * cw, y0 = 24 + ((i / cols) | 0) * ch;
    const bg = bgs[i % bgs.length];
    fillRect(sheet, x0, y0 + 18, cw, ch - 18, bg);
    drawText(sheet, `${f.replace(/\D+/g, '') || '0'} ${b ? `${b.w}X${b.h}` : '-'}`, x0 + 4, y0 + 4, 2, [245, 224, 150]);
    let show = img;
    if (j.kind === 'cloud') { show = copyImg(img); for (let k = 3; k < show.data.length; k += 4) show.data[k] = Math.min(255, show.data[k] * 2); }
    blitOver(sheet, scaleNearest(show, scale), x0 + 6, y0 + 22);
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const out = join(SHEETS_DIR, `${j.cacheKey}.png`);
  writePng(out, sheet);
  return out;
}

// ── Budget-guarded sequential runner (job id persisted before polling; resumes by id, never re-POSTs) ──────────────
function laneSpent() {
  if (!existsSync(LEDGER)) return 0;
  let total = 0;
  for (const line of readFileSync(LEDGER, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    if (rec.usage?.type !== 'generations') throw new Error(`ABORT: non-generation usage in ledger: ${JSON.stringify(rec)}`);
    total += rec.usage.generations ?? 0;
  }
  return total;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ledger = (cacheKey, endpoint, usage) => {
  mkdirSync(RAW_DIR, { recursive: true });
  appendFileSync(LEDGER, `${JSON.stringify({ ts: new Date().toISOString(), cacheKey, endpoint, usage })}\n`);
  if (usage?.type !== 'generations') throw new Error(`ABORT: usage type ${usage?.type} on ${cacheKey}`);
};

/** The shared client (unchanged on disk) with its private `apiFetch` / `pollBackgroundJob` exported in memory only. */
async function loadApi() {
  const { registerHooks } = await import('node:module');
  const target = new URL('./pixellab.mjs', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const r = nextLoad(url, context);
      if (url !== target) return r;
      return { ...r, source: `${String(r.source)}\nexport { apiFetch as __w3cApiFetch, pollBackgroundJob as __w3cPollBackgroundJob };\n` };
    },
  });
  return import('./pixellab.mjs');
}

async function recoverJob(api, j, jobId) {
  console.log(`    -> polling background job ${jobId} for ${j.cacheKey}`);
  const job = await api.__w3cPollBackgroundJob(jobId, { intervalMs: 5000, timeoutMs: 25 * 60 * 1000 });
  const dir = join(RAW_DIR, j.cacheKey);
  const usage = job.usage ? [job.usage] : [];
  for (const u of usage) ledger(j.cacheKey, '/generate-image-v2:job', u);
  const images = job.last_response?.images;
  if (!Array.isArray(images)) throw new Error(`ABORT: unexpected job response on ${j.cacheKey}: ${Object.keys(job.last_response ?? {})}`);
  const files = [];
  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    const p = join(dir, `raw_${i}.png`);
    const b64 = typeof item === 'string' ? (item.startsWith('http') ? null : item) : item?.base64;
    const url = typeof item === 'string' ? (item.startsWith('http') ? item : null) : item?.url;
    if (b64) writeFileSync(p, Buffer.from(b64.includes(',') ? b64.split(',').pop() : b64, 'base64'));
    else if (url) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download failed (${res.status}) for ${j.cacheKey}#${i}`);
      writeFileSync(p, Buffer.from(await res.arrayBuffer()));
    } else continue;
    files.push(p);
  }
  const meta = { cacheKey: j.cacheKey, endpoint: '/generate-image-v2', createdAt: new Date().toISOString(), usage, files, jobId };
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

async function runGenerate(keys) {
  const selected = keys.length ? JOBS.filter((j) => keys.includes(j.cacheKey)) : JOBS;
  if (keys.length && selected.length !== keys.length) throw new Error(`Unknown job key(s): ${keys.join(', ')}`);
  const api = await loadApi();
  if (!api.__w3cApiFetch || !api.__w3cPollBackgroundJob) throw new Error('ABORT: could not expose the PixelLab client internals');
  mkdirSync(RAW_DIR, { recursive: true });
  const start = await api.getBalance();
  const usd0 = start.credits?.usd;
  if (usd0 !== 10) throw new Error(`ABORT: USD credit is ${usd0}, expected 10`);
  console.log(`[w3c] start lane ${laneSpent()}/${LANE_CAP} | sub ${start.subscription?.generations} | usd ${usd0}`);
  for (const j of selected) {
    const dir = join(RAW_DIR, j.cacheKey);
    const jobPath = join(dir, 'job.json');
    if (existsSync(join(dir, 'meta.json'))) {
      console.log(`  [cache] ${j.cacheKey} -> ${buildContactSheet(j)}`);
      continue;
    }
    if (existsSync(jobPath)) {
      const meta = await recoverJob(api, j, JSON.parse(readFileSync(jobPath, 'utf8')).jobId);
      console.log(`    -> ${meta.files.length} candidates (resumed) | lane ${laneSpent()}/${LANE_CAP} -> ${buildContactSheet(j)}`);
      continue;
    }
    for (let attempt = 0; attempt <= 4; attempt++) {
      const spent = laneSpent();
      if (spent + EST_COST > LANE_CAP) throw new Error(`ABORT: lane cap (${spent} + ${EST_COST} > ${LANE_CAP}) before ${j.cacheKey}`);
      const bal = await api.getBalance();
      const left = Number(bal.subscription?.generations ?? 0);
      if (!(left >= EST_COST + MIN_LEFT)) throw new Error(`ABORT: subscription ${left} < ${EST_COST} + ${MIN_LEFT} before ${j.cacheKey}`);
      if (bal.credits?.usd !== usd0) throw new Error(`ABORT: USD credit changed (${usd0} -> ${bal.credits?.usd})`);
      console.log(`  [gen] ${j.cacheKey} ${j.w}x${j.h} | lane ${spent}/${LANE_CAP} | sub ${left.toFixed(1)} | usd ${bal.credits?.usd}`);
      try {
        const body = {
          description: j.description,
          image_size: { width: j.w, height: j.h },
          no_background: true,
          target_palette: { colors: PALETTES[j.palKey], max_colors: Math.min(16, PALETTES[j.palKey].length) },
          seed: j.seed,
        };
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: '/generate-image-v2', body }, null, 2));
        const initial = await api.__w3cApiFetch('/generate-image-v2', { method: 'POST', body });
        if (initial?.usage) ledger(j.cacheKey, '/generate-image-v2', initial.usage);
        if (!initial?.background_job_id) throw new Error(`ABORT: no background_job_id for ${j.cacheKey}`);
        writeFileSync(jobPath, JSON.stringify({ jobId: initial.background_job_id, postedAt: new Date().toISOString() }, null, 2));
        const meta = await recoverJob(api, j, initial.background_job_id);
        console.log(`    -> ${meta.files.length} candidates, usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP} -> ${buildContactSheet(j)}`);
        break;
      } catch (err) {
        if (existsSync(jobPath)) throw err; // accepted job: resume by id on the next run, never re-POST
        const status = err?.status ?? 0;
        const retryable = status === 429 || (status >= 500 && status < 600);
        if (!retryable || attempt === 4) throw err;
        const ms = 4000 * 2 ** attempt;
        console.log(`    -> HTTP ${status}, retry ${attempt + 1}/4 in ${ms} ms`);
        await sleep(ms);
      }
    }
  }
  const end = await api.getBalance();
  console.log(`[w3c] done lane ${laneSpent()}/${LANE_CAP} | sub ${end.subscription?.generations} | usd ${end.credits?.usd}`);
  if (end.credits?.usd !== usd0) throw new Error(`ABORT: USD credit changed (${usd0} -> ${end.credits?.usd})`);
}

// ── Curate: raw candidates -> committed 1× sources + manifest ───────────────────────────────────────────────────────
function runCurate(ids) {
  const sel = ids.length ? ids : Object.keys(CURATION);
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { decals: [] };
  const byId = new Map(manifest.decals.map((d) => [d.id, d]));
  for (const id of sel) {
    const c = CURATION[id];
    if (!c) throw new Error(`no CURATION entry for ${id}`);
    const j = JOBS.find((x) => x.cacheKey === c.cacheKey);
    const raw = readPng(join(RAW_DIR, c.cacheKey, `raw_${c.index}.png`));
    const img = cleanCandidate(raw, j.kind, { size: c.size, minIsland: c.minIsland });
    const s = assertContract(id, j.kind, img);
    writePng(join(SRC_DIR, `${id}.png`), img);
    byId.set(id, { id, kind: j.kind, w: c.size.w, h: c.size.h, source: `${c.cacheKey}#${c.index}`, seed: j.seed });
    console.log(`  ${id} <- ${c.cacheKey}#${c.index} ${c.size.w}x${c.size.h} colours=${s.colours} entries=${s.entries} meanV=${s.meanV.toFixed(3)} maxA=${s.maxA} px=${s.n}`);
  }
  const order = Object.keys(CURATION);
  manifest.decals = [...byId.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  manifest.note = 'Lane W3C PixelLab static VFX decals: cleaned 1x RGBA sources compiled by tools/artgen/pixellab_w3c_static_vfx.mjs into src/render/sprites/bakery/plDecalsData.ts.';
  writeFileSync(MANIFEST, `${JSON.stringify({ note: manifest.note, decals: manifest.decals }, null, 2)}\n`);
}

// ── Build: committed sources -> plDecalsData.ts ─────────────────────────────────────────────────────────────────────
// Byte stream: each token is ((n << 4) | idx) with idx 0 = transparent, 1..15 = palette entry; n = 0..14 means a run
// of n + 1 pixels, n = 15 means a run of 16 + the following byte (16..271).
function encodeRle(indices) {
  const bytes = [];
  for (let i = 0; i < indices.length;) {
    const v = indices[i];
    let run = 1;
    while (run < 271 && i + run < indices.length && indices[i + run] === v) run++;
    if (run <= 15) bytes.push(((run - 1) << 4) | v);
    else bytes.push((15 << 4) | v, run - 16);
    i += run;
  }
  return Buffer.from(bytes).toString('base64');
}

export function generateDecalsTsSource() {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const entries = [];
  let pixels = 0;
  for (const d of manifest.decals) {
    const img = readPng(join(SRC_DIR, `${d.id}.png`));
    if (img.width !== d.w || img.height !== d.h) throw new Error(`${d.id}: ${img.width}x${img.height} !== manifest ${d.w}x${d.h}`);
    assertContract(d.id, d.kind, img);
    const pal = [];
    const idx = new Uint8Array(d.w * d.h);
    for (let i = 0; i < d.w * d.h; i++) {
      const o = i * 4;
      if (!img.data[o + 3]) continue;
      const v = ((img.data[o] << 24) | (img.data[o + 1] << 16) | (img.data[o + 2] << 8) | img.data[o + 3]) >>> 0;
      let k = pal.indexOf(v);
      if (k < 0) { pal.push(v); k = pal.length - 1; }
      idx[i] = k + 1;
    }
    pixels += d.w * d.h;
    const palSrc = pal.map((v) => `0x${v.toString(16).padStart(8, '0')}`).join(', ');
    entries.push(`  ${d.id}: { w: ${d.w}, h: ${d.h}, pal: [${palSrc}], rle: '${encodeRle(idx)}' },`);
  }
  return [
    '// AUTO-GENERATED by tools/artgen/pixellab_w3c_static_vfx.mjs — DO NOT EDIT BY HAND.',
    '// Source: assets/vfx/pl_decals/*.png (cleaned native-1x PixelLab decals; see manifest.json for provenance).',
    '// Verify deterministically with: node tools/artgen/pixellab_w3c_static_vfx.mjs --check',
    '',
    'export interface PlDecalData {',
    '  readonly w: number;',
    '  readonly h: number;',
    '  /** Straight RGBA8 palette packed as `0xRRGGBBAA` (index 1..15; 0 = transparent). */',
    '  readonly pal: readonly number[];',
    '  readonly rle: string;',
    '}',
    '',
    `/** ${manifest.decals.length} decals, ${pixels} px. */`,
    'export const PL_DECALS = {',
    ...entries,
    '} as const satisfies Record<string, PlDecalData>;',
    '',
    'export type PlDecalId = keyof typeof PL_DECALS;',
    '',
    "const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';",
    'const B64_LUT = new Int16Array(128).fill(-1);',
    'for (let i = 0; i < B64.length; i++) B64_LUT[B64.charCodeAt(i)] = i;',
    '',
    'function decodeBase64(b64: string): Uint8Array {',
    '  let len = b64.length;',
    '  while (len > 0 && b64.charCodeAt(len - 1) === 61) len--;',
    '  const outLen = (len * 3) >> 2;',
    '  const out = new Uint8Array(outLen);',
    '  let p = 0;',
    '  for (let i = 0; i < len; i += 4) {',
    '    const a = B64_LUT[b64.charCodeAt(i)]!;',
    '    const b = i + 1 < len ? B64_LUT[b64.charCodeAt(i + 1)]! : 0;',
    '    const c = i + 2 < len ? B64_LUT[b64.charCodeAt(i + 2)]! : 0;',
    '    const d = i + 3 < len ? B64_LUT[b64.charCodeAt(i + 3)]! : 0;',
    '    const n = (a << 18) | (b << 12) | (c << 6) | d;',
    '    if (p < outLen) out[p++] = (n >> 16) & 0xff;',
    '    if (p < outLen) out[p++] = (n >> 8) & 0xff;',
    '    if (p < outLen) out[p++] = n & 0xff;',
    '  }',
    '  return out;',
    '}',
    '',
    '/** Decode a decal into straight RGBA8 (`w * h * 4`). Pure and deterministic (no DOM / Node Buffer). */',
    'export function decodePlDecal(id: PlDecalId): Uint8ClampedArray {',
    '  const entry: PlDecalData = PL_DECALS[id];',
    '  const raw = decodeBase64(entry.rle);',
    '  const out = new Uint8ClampedArray(entry.w * entry.h * 4);',
    '  let pos = 0;',
    '  for (let i = 0; i < raw.length; i++) {',
    '    const byte = raw[i]!;',
    '    const idx = byte & 0x0f;',
    '    let run = (byte >> 4) + 1;',
    '    if (run === 16) run += raw[++i]!;',
    '    const v = idx === 0 ? 0 : entry.pal[idx - 1]!;',
    '    for (let k = 0; k < run; k++, pos += 4) {',
    '      out[pos] = v >>> 24;',
    '      out[pos + 1] = (v >>> 16) & 0xff;',
    '      out[pos + 2] = (v >>> 8) & 0xff;',
    '      out[pos + 3] = v & 0xff;',
    '    }',
    '  }',
    '  return out;',
    '}',
    '',
  ].join('\n');
}

// ── exp_lg_5 continuity fix (0 gens) ────────────────────────────────────────────────────────────────────────────────
// The committed frame 5 dropped its ember cracks and dark puff rims (fire energy 329 -> 56 -> 207 across f4..f6), so the
// large explosion visibly went out and re-ignited. Keep frame 5's own silhouette (it nests between f4 and f6), take the
// puff structure from f6 (then f4) inside it, push cracks one step hotter where f4 still burns, re-cut the dark
// lower-right rim, and clear 4-connected orphans. Palette stays NB3_EXP_PALETTE_HEX with binary alpha.
async function runFixExpLg5() {
  const { NB3_EXP_PALETTE_HEX } = await import('./vfx/build_nb3_explosions.mjs');
  const dir = join(REPO_ROOT, 'assets', 'vfx', 'nb3_sources');
  const L = (f) => readPng(join(dir, `v8_fx_exp_lg_${f}.png`));
  const f4 = L(4), f5 = L(5), f6 = L(6);
  const W = 72;
  const pal = NB3_EXP_PALETTE_HEX.map(hexRgb);
  const at = (img, i) => {
    if (!img.data[i * 4 + 3]) return 0;
    return pal.findIndex((p) => p[0] === img.data[i * 4] && p[1] === img.data[i * 4 + 1] && p[2] === img.data[i * 4 + 2]) + 1;
  };
  const fire = (img) => { let e = 0; for (let i = 0; i < W * W; i++) { const k = at(img, i); if (k >= 1 && k <= 6) e++; } return e; };
  if (fire(f5) > 400) throw new Error('v8_fx_exp_lg_5 already carries its ember cracks (fix applied?)');
  const HOT = new Set([3, 4, 5, 6]);
  const out = blank(W, W);
  for (let i = 0; i < W * W; i++) {
    const a5 = at(f5, i);
    if (!a5) continue;
    const a4 = at(f4, i), a6 = at(f6, i);
    let v = a6 || a4 || a5;
    const nb = [i - 1, i + 1, i - W, i + W].some((k) => k >= 0 && k < W * W && HOT.has(at(f4, k)));
    if (HOT.has(v) && (HOT.has(a4) || nb)) v = Math.max(3, v - 1);
    out.data.set([...pal[v - 1], 255], i * 4);
  }
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < W && f5.data[(y * W + x) * 4 + 3] > 0;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    if (op(x, y) && (!op(x + 1, y) || !op(x, y + 1))) out.data.set([...pal[9], 255], (y * W + x) * 4);
  }
  const fixed = fixOrphans(out);
  if (countOrphans(fixed)) throw new Error('exp_lg_5 fix left orphans');
  writePng(join(dir, 'v8_fx_exp_lg_5.png'), fixed);
  console.log(`[w3c] v8_fx_exp_lg_5 fire px ${fire(f5)} -> ${fire(fixed)} (f4 ${fire(f4)}, f6 ${fire(f6)})`);
}

// ── Preview boards ──────────────────────────────────────────────────────────────────────────────────────────────────
/** 3× board: two decals per row, each over dark / grass / sand / water (clouds at 2× their in-game alpha). */
async function runPreview() {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const S = 3;
  const bgs = [[26, 29, 36], [60, 154, 62], [201, 165, 106], [9, 57, 91]];
  const cellW = 64 * S + 8, cellH = 48 * S + 8;
  const perRow = 2;
  const rows = Math.ceil(manifest.decals.length / perRow);
  const board = blank(perRow * bgs.length * cellW, rows * (cellH + 14) + 24, [16, 18, 24, 255]);
  drawText(board, 'W3C PIXELLAB DECALS 3X - DARK GRASS SAND WATER', 6, 6, 2, [240, 244, 250]);
  manifest.decals.forEach((d, i) => {
    const img = readPng(join(SRC_DIR, `${d.id}.png`));
    let show = img;
    if (d.kind === 'cloud') { show = copyImg(img); for (let k = 3; k < show.data.length; k += 4) show.data[k] = Math.min(255, show.data[k] * 2); }
    const big = scaleNearest(show, S);
    const ox = (i % perRow) * bgs.length * cellW, oy = 24 + ((i / perRow) | 0) * (cellH + 14);
    drawText(board, `${d.id} ${d.w}X${d.h}`, ox + 4, oy + 2, 2, [245, 224, 150]);
    bgs.forEach((bg, b) => {
      const x0 = ox + b * cellW, y0 = oy + 14;
      fillRect(board, x0, y0, cellW - 4, cellH - 4, bg);
      blitOver(board, big, x0 + ((cellW - 4 - big.width) >> 1), y0 + ((cellH - 4 - big.height) >> 1));
    });
  });
  mkdirSync(RAW_DIR, { recursive: true });
  const out = join(RAW_DIR, 'preview_decals_3x.png');
  writePng(out, board);
  console.log(`[w3c] preview -> ${out}`);
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode = '--build', ...rest] = process.argv.slice(2);
  if (mode === '--generate') {
    await runGenerate(rest);
  } else if (mode === '--sheets') {
    for (const j of JOBS.filter((x) => !rest.length || rest.includes(x.cacheKey))) console.log(`  ${j.cacheKey} -> ${buildContactSheet(j)}`);
  } else if (mode === '--curate') {
    runCurate(rest);
  } else if (mode === '--preview') {
    await runPreview();
  } else if (mode === '--fix-exp-lg5') {
    await runFixExpLg5();
  } else if (mode === '--check') {
    const want = generateDecalsTsSource();
    const have = existsSync(OUT_TS) ? readFileSync(OUT_TS, 'utf8') : '';
    if (want !== have) {
      console.error(`[FAIL] ${OUT_TS} is stale; run: node tools/artgen/pixellab_w3c_static_vfx.mjs --build`);
      process.exit(1);
    }
    console.log(`[OK] plDecalsData.ts matches ${JSON.parse(readFileSync(MANIFEST, 'utf8')).decals.length} committed 1x decals byte-for-byte (${Buffer.byteLength(have)} bytes).`);
  } else if (mode === '--build') {
    const src = generateDecalsTsSource();
    writeFileSync(OUT_TS, src);
    console.log(`[w3c] wrote ${OUT_TS} (${Buffer.byteLength(src)} bytes)`);
  } else {
    console.error('usage: pixellab_w3c_static_vfx.mjs [--build|--check|--generate [keys]|--sheets [keys]|--curate [ids]|--preview|--fix-exp-lg5]');
    process.exit(2);
  }
}
