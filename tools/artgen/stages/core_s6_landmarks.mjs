#!/usr/bin/env node
// Core Sector 6 ("Sky Citadel Otakebi", task g6 + wave8 q4) decorative landmark pack: ids v8p_lm_cs6_*.
//   node tools/artgen/stages/core_s6_landmarks.mjs
// Writes assets/sprites/core_s6-landmarks/{manifest.json,landmarks.png}.
//
// Wave 8 q4 overhaul:
//   - Replaces cream/red enemy-blimp lookalike airships with tethered dark-slate & bronze cargo barges
//     moored to steel dock platforms (`moored_barge_a`, `moored_barge_b`) + floating `mooring_mast` stations
//     for the E-W sky tether line (crisp #0b0d1a shadow-side outline, zero red fins, zero cream-on-cream!).
//   - Adds 3 varied asymmetric rectangular deck modules (`sky_bridge_house`, `drydock_cradle`, `condenser_vault`)
//     and drops the circular `signal_beacon` orb so zero deck props resemble circular gun pads.
//   - Preserves clean existing static pieces (`floating_ruin`, `command_spire`, `citadel_keep`, `cargo_crane`,
//     `wind_turbine`) remapped cleanly to the updated cool silver-mist cloud tones.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  applySelectiveOutline,
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  quantiseToPalette,
  removeOrphanPixels,
  rgbToHsv,
  snapDownscale,
} from '../clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_RGB,
  LANDMARK_SHADOW_TIERS,
  recastSilhouetteShadow,
  trimAlpha,
} from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { Q4_CS6_RAW } from './core_s6_q4_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s6.json'), 'utf8'));
const K = P.shared.black;
const CLOUD = P.sky.slice(8, 14);
const STEEL = P.steel;
const BRASS = P.citadel.slice(0, 5);
const CRIMSON = P.citadel.slice(5, 9);
const AMBER = P.citadel.slice(9, 11);

const OUT_DIR = join(REPO_ROOT, 'assets/sprites/core_s6-landmarks');
const PREFIX = 'v8p_lm_cs6_';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
// Snapshot existing committed sheet BEFORE overwriting so preserved sprites stay 100% idempotent across reruns.
const prevManifest = JSON.parse(readFileSync(join(OUT_DIR, 'manifest.json'), 'utf8'));
const prevSheet = readPng(join(OUT_DIR, prevManifest.image));

const CLOUD_REMAP = new Map(
  [
    ['#5c789c', CLOUD[2]],
    ['#8ea0b2', CLOUD[3]],
    ['#bfb9a6', CLOUD[4]],
    ['#e2dac0', CLOUD[5]],
  ].map(([a, b]) => {
    const [r, g, bl] = hexToRgb(a);
    return [(r << 16) | (g << 8) | bl, hexToRgb(b)];
  }),
);

function extractPreserved(type) {
  const sp = prevManifest.sprites.find((s) => s.id === `${PREFIX}${type}`);
  if (!sp) throw new Error(`Preserved sprite ${PREFIX}${type} missing from existing manifest`);
  const data = new Uint8Array(sp.w * sp.h * 4);
  for (let y = 0; y < sp.h; y++) {
    const srcOff = ((sp.y + y) * prevSheet.width + sp.x) * 4;
    data.set(prevSheet.data.subarray(srcOff, srcOff + sp.w * 4), y * sp.w * 4);
  }
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 255) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    const mapped = CLOUD_REMAP.get(key);
    if (mapped) {
      data[i] = mapped[0];
      data[i + 1] = mapped[1];
      data[i + 2] = mapped[2];
    }
  }
  return { width: sp.w, height: sp.h, data };
}

/** Detached altitude shadow at (+dx, +dy) in unified LANDMARK_SHADOW_HEX @ LANDMARK_SHADOW_ALPHA (for floating sky pieces). */
function addDetachedAltitudeShadow(img, dx, dy) {
  const { width: w, height: h, data } = img;
  const outW = w + dx;
  const outH = h + dy;
  const out = new Uint8Array(outW * outH * 4);
  const [sr, sg, sb] = LANDMARK_SHADOW_RGB;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 255) continue;
      const di = ((y + dy) * outW + (x + dx)) * 4;
      out[di] = sr;
      out[di + 1] = sg;
      out[di + 2] = sb;
      out[di + 3] = LANDMARK_SHADOW_ALPHA;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      if (data[si + 3] < 255) continue;
      const di = (y * outW + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { width: outW, height: outH, data: out };
}

/** Strong crisp 1 px shadow-side + outer dark outline for high-altitude sky props over bright clouds. */
function enforceSkyShadowOutline(img, outlineHex) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  const [or, og, ob] = hexToRgb(outlineHex);
  const opaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!opaque(x, y)) continue;
      // Outline the shadow-facing right, bottom, and lower-right silhouette edges in solid K!
      if (!opaque(x + 1, y) || !opaque(x, y + 1) || !opaque(x + 1, y + 1)) {
        const o = (y * w + x) * 4;
        out[o] = or; out[o + 1] = og; out[o + 2] = ob; out[o + 3] = 255;
      }
    }
  }
  return { width: w, height: h, data: out };
}

function cleanLandmark({ src, paletteHex, targetW, targetH, shadowMode, shadowLen, orphanPasses = 1, skyOutline = false }) {
  const rawImg = readPng(join(Q4_CS6_RAW, src));
  const pal = buildPaletteEntries(paletteHex);
  let img = trimAlpha(rawImg);
  if (targetW && targetH && (img.width > targetW || img.height > targetH)) {
    img = snapDownscale(img, targetW, targetH, { trimBBox: true, padPx: 0 });
    img = trimAlpha(img);
  }
  img = quantiseToPalette(img, pal, { maxColors: 16, lWeight: 1.15 });
  if (orphanPasses > 0) img = removeOrphanPixels(img, { wrap: false, passes: orphanPasses, removeStraySpecks: true });
  img = applySelectiveOutline(img, pal, { outlineHex: K, shadowThreshold: 0.06 });
  if (skyOutline) img = enforceSkyShadowOutline(img, K);
  img = quantiseToPalette(img, pal, { maxColors: 16, lWeight: 1.15 });
  img = trimAlpha(img);
  if (shadowMode === 'altitude') {
    img = addDetachedAltitudeShadow(img, shadowLen, shadowLen);
  } else {
    img = recastSilhouetteShadow(img, shadowLen);
  }
  return img;
}

const SPECS = [
  // New Wave 8 tethered dark-slate & bronze cargo barges (NOT cream/red enemy blimps!)
  {
    type: 'moored_barge_a',
    img: cleanLandmark({
      src: 'q4_cs6_lm_moored_barge/raw_5.png',
      paletteHex: [K, ...STEEL, ...BRASS, CLOUD[0], CLOUD[1]],
      targetW: 54,
      targetH: 56,
      shadowMode: 'altitude',
      shadowLen: 14,
      orphanPasses: 0,
      skyOutline: true,
    }),
  },
  {
    type: 'moored_barge_b',
    img: cleanLandmark({
      src: 'q4_cs6_lm_moored_barge/raw_6.png',
      paletteHex: [K, ...STEEL, ...BRASS, CLOUD[0], CLOUD[1]],
      targetW: 56,
      targetH: 54,
      shadowMode: 'altitude',
      shadowLen: 14,
      orphanPasses: 0,
      skyOutline: true,
    }),
  },
  // New Wave 8 floating mooring mast platforms for the E-W sky tether line
  {
    type: 'mooring_mast',
    img: cleanLandmark({
      src: 'q4_cs6_lm_mooring_mast/raw_10.png',
      paletteHex: [K, ...STEEL, ...BRASS, ...AMBER],
      targetW: 40,
      targetH: 40,
      shadowMode: 'altitude',
      shadowLen: 12,
      orphanPasses: 0,
      skyOutline: true,
    }),
  },
  {
    type: 'floating_ruin',
    img: extractPreserved('floating_ruin'),
  },
  // New Wave 8 varied rectangular deck superstructure set-pieces (NO circular turret lookalikes!)
  {
    type: 'sky_bridge_house',
    img: cleanLandmark({
      src: 'q4_cs6_lm_sky_bridge_house/raw_1.png',
      paletteHex: [K, ...STEEL, ...BRASS, ...CRIMSON],
      targetW: 48,
      targetH: 56,
      shadowMode: 'cast',
      shadowLen: LANDMARK_SHADOW_TIERS.tall,
      orphanPasses: 0,
    }),
  },
  {
    type: 'drydock_cradle',
    img: cleanLandmark({
      src: 'q4_cs6_lm_drydock_cradle/raw_2.png',
      paletteHex: [K, ...STEEL, ...BRASS, ...CRIMSON.slice(0, 3)],
      targetW: 46,
      targetH: 54,
      shadowMode: 'cast',
      shadowLen: LANDMARK_SHADOW_TIERS.medTall,
      orphanPasses: 0,
    }),
  },
  {
    type: 'condenser_vault',
    img: cleanLandmark({
      src: 'q4_cs6_lm_condenser_vault/raw_4.png',
      paletteHex: [K, ...STEEL, ...BRASS, ...AMBER],
      targetW: 46,
      targetH: 50,
      shadowMode: 'cast',
      shadowLen: LANDMARK_SHADOW_TIERS.medTall,
      orphanPasses: 0,
    }),
  },
  {
    type: 'command_spire',
    img: extractPreserved('command_spire'),
  },
  {
    type: 'citadel_keep',
    img: extractPreserved('citadel_keep'),
  },
  {
    type: 'cargo_crane',
    img: extractPreserved('cargo_crane'),
  },
];

// Validate every sprite
const built = [];
for (const sp of SPECS) {
  const { img } = sp;
  const colours = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    if (a < 255) continue;
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    colours.add((r << 16) | (g << 8) | b);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${sp.type}: forbidden magenta pixel`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) {
      throw new Error(`${sp.type}: hazard yellow pixel rgb(${r},${g},${b})`);
    }
  }
  if (colours.size > 16) throw new Error(`${sp.type}: ${colours.size} colours > 16`);
  built.push({ ...sp, colorCount: colours.size });
}

const PAD = 2;
const sheetW = built.reduce((acc, b) => acc + b.img.width + PAD, PAD);
const sheetH = Math.max(...built.map((b) => b.img.height)) + PAD * 2;
const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };

const sprites = [];
let cursorX = PAD;
for (const b of built) {
  const { img } = b;
  for (let y = 0; y < img.height; y++) {
    const srcOff = y * img.width * 4;
    const dstOff = ((PAD + y) * sheetW + cursorX) * 4;
    sheet.data.set(img.data.subarray(srcOff, srcOff + img.width * 4), dstOff);
  }
  sprites.push({
    id: `${PREFIX}${b.type}`,
    x: cursorX,
    y: PAD,
    w: img.width,
    h: img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'core_s6', b.type],
    colors: b.colorCount,
  });
  cursorX += img.width + PAD;
}

mkdirSync(OUT_DIR, { recursive: true });
const pngBuf = encodePng(sheet);
writeFileSync(join(OUT_DIR, 'landmarks.png'), pngBuf);
const imageSha256 = createHash('sha256').update(pngBuf).digest('hex');

const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/core_s6_landmarks.mjs v2 (wave8 q4 PixelLab + clean.mjs + landmarkShadow.mjs)',
  image: 'landmarks.png',
  imageSha256,
  note: `Decorative Core Sector 6 (Sky Citadel Otakebi) set-pieces, top-left anchored, unified hard shadow (${LANDMARK_SHADOW_HEX} @ ${LANDMARK_SHADOW_ALPHA}). Map anchors v8_landmark_<type> resolve to ${PREFIX}<type>.`,
  sprites,
};
writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);

// 3x preview over cool cloud + steel backdrop
const PREVIEW_DIR = '/tmp/q4-sheets';
mkdirSync(PREVIEW_DIR, { recursive: true });
const prev = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
const [cr, cg, cb] = hexToRgb(CLOUD[4]);
const [sr, sg, sb] = hexToRgb(STEEL[2]);
const skyEndX = built.slice(0, 4).reduce((acc, b) => acc + b.img.width + PAD, PAD);
for (let y = 0; y < sheetH; y++) {
  for (let x = 0; x < sheetW; x++) {
    const isSkyPiece = x < skyEndX;
    const d = (y * sheetW + x) * 4;
    prev.data[d] = isSkyPiece ? cr : sr;
    prev.data[d + 1] = isSkyPiece ? cg : sg;
    prev.data[d + 2] = isSkyPiece ? cb : sb;
    prev.data[d + 3] = 255;
    const a = sheet.data[d + 3] / 255;
    if (a > 0) {
      for (let c = 0; c < 3; c++) prev.data[d + c] = Math.round(prev.data[d + c] * (1 - a) + sheet.data[d + c] * a);
    }
  }
}
writePng(join(PREVIEW_DIR, 'core_s6-landmarks-3x.png'), scaleNearest(prev, 3));

console.log(`Built ${sprites.length} core_s6 landmarks (${sheetW}x${sheetH}, sha256=${imageSha256.slice(0, 12)})`);
for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} cols`);
}
