// Core Sector 6 ("Sky Citadel Otakebi", task g6) decorative landmark pack: ids v8p_lm_cs6_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/core_s6_landmarks.mjs
// Writes assets/sprites/core_s6-landmarks/{manifest.json,landmarks.png}. Deterministic given the raw cache
// (agents/graphics-review/phase1/p1c/raw/core_s6, gitignored; see core_s6_pixellab.mjs).
//
// Pieces (curated from PixelLab candidates, locked to assets/palettes/core_s6.json, <= 16 colours each,
// selective outline, unified #0b0d1a @ alpha 150 lower-right shadow pass):
//   - moored_airship_a / _b : moored cream-and-brass cargo dirigibles hovering over clouds (detached altitude shadow)
//   - floating_ruin         : shattered floating gun-platform ruin suspended over clouds (detached altitude shadow)
//   - signal_beacon         : octagonal brass-and-steel aerial signal beacon tower (connected cast shadow)
//   - wind_turbine          : high-altitude 8-blade brass-and-cream wind turbine spire (connected cast shadow)
//   - command_spire         : cathedral-like cruciform gothic brass-and-steel command spire (connected cast shadow)
//   - citadel_keep          : stepped square citadel cathedral tower (connected cast shadow)
//   - cargo_crane           : dockside brass-and-gunmetal overhead cargo gantry crane (connected cast shadow)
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
import { G6_RAW } from './core_s6_pixellab.mjs';

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s6.json'), 'utf8'));
const K = P.shared.black;
const CLOUD = P.sky.slice(8, 14);
const STEEL = P.steel;
const BRASS = P.citadel.slice(0, 5);
const CRIMSON = P.citadel.slice(5, 9);
const AMBER = P.citadel.slice(9, 11);

const OUT_DIR = join(REPO_ROOT, 'assets/sprites/core_s6-landmarks');
const PREFIX = 'v8p_lm_cs6_';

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

function cleanLandmark({ src, paletteHex, targetW, targetH, shadowMode, shadowLen, orphanPasses = 1 }) {
  const rawImg = readPng(join(G6_RAW, src));
  const pal = buildPaletteEntries(paletteHex);
  let img = trimAlpha(rawImg);
  if (targetW && targetH && (img.width > targetW || img.height > targetH)) {
    img = snapDownscale(img, targetW, targetH, { trimBBox: true, padPx: 0 });
    img = trimAlpha(img);
  }
  img = quantiseToPalette(img, pal, { maxColors: 16, lWeight: 1.15 });
  if (orphanPasses > 0) img = removeOrphanPixels(img, { wrap: false, passes: orphanPasses, removeStraySpecks: true });
  img = applySelectiveOutline(img, pal, { outlineHex: K, shadowThreshold: 0.08 });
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
  {
    type: 'moored_airship_a',
    src: 'g6_lm_airship/raw_0.png',
    paletteHex: [K, ...BRASS, ...CRIMSON.slice(0, 3), CLOUD[3], CLOUD[4], CLOUD[5], STEEL[1], STEEL[2]],
    targetW: null,
    targetH: null,
    shadowMode: 'altitude',
    shadowLen: 12,
    orphanPasses: 0,
  },
  {
    type: 'moored_airship_b',
    src: 'g6_lm_airship/raw_4.png',
    paletteHex: [K, ...BRASS, ...CRIMSON.slice(0, 3), CLOUD[3], CLOUD[4], CLOUD[5], STEEL[1], STEEL[2]],
    targetW: null,
    targetH: null,
    shadowMode: 'altitude',
    shadowLen: 12,
    orphanPasses: 0,
  },
  {
    type: 'floating_ruin',
    src: 'g6_lm_floating_ruin/raw_5.png',
    paletteHex: [K, ...STEEL, ...BRASS.slice(0, 4), CRIMSON[0], CRIMSON[1]],
    targetW: null,
    targetH: null,
    shadowMode: 'altitude',
    shadowLen: 10,
    orphanPasses: 0,
  },
  {
    type: 'signal_beacon',
    src: 'g6_lm_signal_beacon/raw_13.png',
    paletteHex: [K, ...STEEL, ...BRASS, ...AMBER],
    targetW: null,
    targetH: null,
    shadowMode: 'cast',
    shadowLen: LANDMARK_SHADOW_TIERS.medTall,
    orphanPasses: 0,
  },
  {
    type: 'wind_turbine',
    src: 'g6_lm_wind_turbine/raw_22.png',
    paletteHex: [K, ...STEEL.slice(0, 4), ...BRASS, CLOUD[4], CLOUD[5]],
    targetW: null,
    targetH: null,
    shadowMode: 'cast',
    shadowLen: LANDMARK_SHADOW_TIERS.tall,
    orphanPasses: 0,
  },
  {
    type: 'command_spire',
    src: 'g6_lm_command_spire/raw_7.png',
    paletteHex: [K, ...STEEL, ...BRASS, ...CRIMSON],
    targetW: 46,
    targetH: 46,
    shadowMode: 'cast',
    shadowLen: LANDMARK_SHADOW_TIERS.tall,
    orphanPasses: 0,
  },
  {
    type: 'citadel_keep',
    src: 'g6_lm_command_spire/raw_1.png',
    paletteHex: [K, ...STEEL, ...BRASS, ...CRIMSON],
    targetW: 46,
    targetH: 48,
    shadowMode: 'cast',
    shadowLen: LANDMARK_SHADOW_TIERS.tall,
    orphanPasses: 0,
  },
  {
    type: 'cargo_crane',
    src: 'g6_lm_cargo_crane/raw_13.png',
    paletteHex: [K, ...STEEL, ...BRASS, ...CRIMSON.slice(0, 3)],
    targetW: null,
    targetH: null,
    shadowMode: 'cast',
    shadowLen: LANDMARK_SHADOW_TIERS.medium,
    orphanPasses: 0,
  },
];

// Build + validate every sprite
const built = [];
for (const sp of SPECS) {
  const img = cleanLandmark(sp);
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
  built.push({ ...sp, img, colorCount: colours.size });
}

// Pack horizontally into a single tight PNG sheet (2 px padding)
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
  generator: 'tools/artgen/stages/core_s6_landmarks.mjs v1 (PixelLab + clean.mjs + landmarkShadow.mjs)',
  image: 'landmarks.png',
  imageSha256,
  note: `Decorative Core Sector 6 (Sky Citadel Otakebi) set-pieces, top-left anchored, unified hard shadow (${LANDMARK_SHADOW_HEX} @ ${LANDMARK_SHADOW_ALPHA}). Map anchors v8_landmark_<type> resolve to ${PREFIX}<type>.`,
  sprites,
};
writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);

// Also write a quick 3x preview over cloud + steel backdrop into /tmp/g6_inspect
const PREVIEW_DIR = '/tmp/g6_inspect';
mkdirSync(PREVIEW_DIR, { recursive: true });
const prev = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
const [cr, cg, cb] = hexToRgb(CLOUD[4]);
const [sr, sg, sb] = hexToRgb(STEEL[2]);
for (let y = 0; y < sheetH; y++) {
  for (let x = 0; x < sheetW; x++) {
    const isSkyPiece = x < (built[0].img.width + built[1].img.width + built[2].img.width + PAD * 4);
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
writePng(join(PREVIEW_DIR, 'landmarks-clean-3x.png'), scaleNearest(prev, 3));

console.log(`Built ${sprites.length} landmarks (${sheetW}x${sheetH}, sha256=${imageSha256.slice(0, 12)})`);
for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} cols`);
