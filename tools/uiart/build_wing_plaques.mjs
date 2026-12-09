#!/usr/bin/env node
// Fire Sharker v0.8 (Wave A3) — Deterministic Per-Aircraft Cabinet Wing Squadron Plaques Builder.
//
// Pipeline:
//   - Raw Nano Banana 3 artwork lives ONLY in gitignored `agents/graphics-review/nb3-raw/wA-wing-plaques/`.
//   - `--from-raw` decodes raw NB3 images via `tools/artgen/nb3.mjs` (`decodeImageAny` -> `floodKeyBackground`
//     -> `cropToAlpha` -> outer matte trim -> `chromaSalientSnap` to exact 144x56 locked to `assets/palettes/units.json`),
//     applies the uniform 1px `#0b0d1a` outer cabinet border, audits (`0` magenta, `0` semi-alpha), and saves
//     cleaned 1x sources to `assets/ui/sources/wing-plaque-wpn_*.png`.
//   - Default mode deterministically builds `assets/ui/wing-plaque-wpn_*.png` + `assets/ui/wing-plaques.manifest.json`
//     from the committed 1x sources.
//   - `--check` verifies committed final PNGs and manifest match the deterministic build byte-for-byte.
//
// Usage:
//   node tools/uiart/build_wing_plaques.mjs              # deterministic rebuild from committed 1x sources
//   node tools/uiart/build_wing_plaques.mjs --from-raw   # re-snap from gitignored raw NB3 images + rebuild + 2x contact sheet
//   node tools/uiart/build_wing_plaques.mjs --contact    # rebuild + write 2x contact sheet to gitignored nb3-raw dir
//   node tools/uiart/build_wing_plaques.mjs --check      # verify committed outputs + manifest match byte-for-byte

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  hexToRgb,
  loadPaletteFile,
  quantiseToPalette,
  selectPaletteColors,
} from '../artgen/clean.mjs';
import {
  auditAsset,
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  floodKeyBackground,
} from '../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UI_DIR = join(ROOT, 'assets/ui');
const SRC_DIR = join(UI_DIR, 'sources');
const MANIFEST_PATH = join(UI_DIR, 'wing-plaques.manifest.json');
const RAW_DIR = join(ROOT, 'agents/graphics-review/nb3-raw/wA-wing-plaques');
const CONTACT_PATH = join(RAW_DIR, 'contact_2x.png');

export const PLAQUE_W = 144;
export const PLAQUE_H = 56;

const PALETTE_JSON = loadPaletteFile(join(ROOT, 'assets/palettes/units.json'));

// Shared cabinet frame & livery ramps from assets/palettes/units.json + #1c222e cabinet base
const SHARED_SUB_PALETTES = [
  'steel',
  'crane_gunmetal',
  'brass_bronze',
  'livery_red',
  'glass',
  'canvas_cream',
  'marking_yellow',
];
const SHARED_EXTRA = ['#1c222e'];

export const PLAQUE_SPECS = [
  {
    weaponId: 'wpn_flamer',
    callsign: 'MK-I Fire Shark',
    accentSubPalettes: ['livery_orange', 'core_amber', 'pickup_gold', 'pickup_emerald'],
    extraColors: [],
    snap: { lWeight: 1.05, chromaWeight: 1.85, saliencyChroma: 48, saliencyLuma: 205, saliencyFrac: 0.2 },
  },
  {
    weaponId: 'wpn_spread',
    callsign: 'FS-2 Cyan Shrike',
    accentSubPalettes: ['jets_cyan', 'livery_teal', 'livery_amber', 'pickup_gold'],
    extraColors: [],
    snap: { lWeight: 1.05, chromaWeight: 1.9, saliencyChroma: 46, saliencyLuma: 205, saliencyFrac: 0.18 },
  },
  {
    weaponId: 'wpn_beam',
    callsign: 'PL-7 Prism Lancer',
    accentSubPalettes: ['jets_emerald', 'pickup_emerald', 'livery_amber', 'pickup_gold'],
    extraColors: [],
    snap: { lWeight: 1.05, chromaWeight: 1.9, saliencyChroma: 46, saliencyLuma: 205, saliencyFrac: 0.18 },
  },
  {
    weaponId: 'wpn_seeker',
    callsign: 'VX-5 Volt Wasp',
    accentSubPalettes: ['jets_volt', 'armor_khaki', 'livery_amber', 'pickup_gold', 'pickup_emerald'],
    extraColors: [],
    snap: { lWeight: 1.05, chromaWeight: 1.9, saliencyChroma: 46, saliencyLuma: 205, saliencyFrac: 0.18 },
  },
  {
    weaponId: 'wpn_flame',
    callsign: 'HG-9 Torch Bulwark',
    accentSubPalettes: ['livery_orange', 'core_amber', 'pickup_gold', 'livery_amber', 'livery_ivory'],
    extraColors: [],
    snap: { lWeight: 1.05, chromaWeight: 1.85, saliencyChroma: 48, saliencyLuma: 205, saliencyFrac: 0.2 },
  },
];

function paletteForSpec(spec) {
  return selectPaletteColors(PALETTE_JSON, {
    subPalettes: [...SHARED_SUB_PALETTES, ...spec.accentSubPalettes],
    includeShared: true,
    extraColors: [...SHARED_EXTRA, ...spec.extraColors],
  });
}

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * Trim any uniform outer dark matte padding (e.g. a thick `#0b0d1a` rectangle outside the metal bevel)
 * so every plaque crops tightly to its exact outer gunmetal chassis edge.
 */
function trimDarkOuterMatte(img, { lumThreshold = 26, darkRowRatio = 0.92 } = {}) {
  const { width: w, height: h, data } = img;
  const isDarkPx = (x, y) => {
    const o = (y * w + x) * 4;
    if (data[o + 3] < 128) return true;
    const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    return lum <= lumThreshold;
  };
  const rowIsDark = (y) => {
    let dark = 0;
    for (let x = 0; x < w; x++) if (isDarkPx(x, y)) dark++;
    return dark / w >= darkRowRatio;
  };
  const colIsDark = (x, y0, y1) => {
    let dark = 0;
    const span = y1 - y0 + 1;
    for (let y = y0; y <= y1; y++) if (isDarkPx(x, y)) dark++;
    return dark / span >= darkRowRatio;
  };

  let top = 0;
  let bottom = h - 1;
  while (top < bottom - 16 && rowIsDark(top)) top++;
  while (bottom > top + 16 && rowIsDark(bottom)) bottom--;

  let left = 0;
  let right = w - 1;
  while (left < right - 16 && colIsDark(left, top, bottom)) left++;
  while (right > left + 16 && colIsDark(right, top, bottom)) right--;

  return cropRect(img, left, top, right - left + 1, bottom - top + 1);
}

/**
 * Enforce crisp, uniform outer 1px `#0b0d1a` border and clean top-left / bottom-right 1px steel bevel
 * on the 144x56 plaque so every aircraft plaque bolts identically into the arcade cabinet wing.
 */
function stampCabinetOuterBorder(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const outline = hexToRgb('#0b0d1a');
  const bevelHi = hexToRgb('#62728a');
  const bevelCornerHi = hexToRgb('#93a4b8');
  const bevelLo = hexToRgb('#1a2030');
  const set = (x, y, rgb) => {
    const o = (y * w + x) * 4;
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = 255;
  };

  // Fill any rare transparent interior pixel with dark gunmetal
  const fallback = hexToRgb('#1c222e');
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 255) {
      data[o] = fallback[0];
      data[o + 1] = fallback[1];
      data[o + 2] = fallback[2];
      data[o + 3] = 255;
    }
  }

  // Crisp 1px inner bevel rim (x=1..w-2, y=1..h-2)
  for (let x = 1; x < w - 1; x++) {
    set(x, 1, bevelHi);
    set(x, h - 2, bevelLo);
  }
  for (let y = 1; y < h - 1; y++) {
    set(1, y, bevelHi);
    set(w - 2, y, bevelLo);
  }
  set(1, 1, bevelCornerHi);
  set(w - 2, 1, hexToRgb('#38445a'));
  set(1, h - 2, hexToRgb('#38445a'));

  // Crisp 1px outer #0b0d1a border
  for (let x = 0; x < w; x++) {
    set(x, 0, outline);
    set(x, h - 1, outline);
  }
  for (let y = 0; y < h; y++) {
    set(0, y, outline);
    set(w - 1, y, outline);
  }
  return { width: w, height: h, data };
}

function findRawFile(weaponId) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = join(RAW_DIR, `raw_${weaponId}${ext}`);
    if (existsSync(p)) return p;
  }
  throw new Error(`Missing raw NB3 image for ${weaponId} in ${RAW_DIR}`);
}

/** Process raw NB3 artwork into a cleaned 1x 144x56 source image. */
function cleanFromRaw(spec) {
  const rawPath = findRawFile(spec.weaponId);
  const raw = decodeImageAny(rawPath);
  const keyed = floodKeyBackground(raw, { tol: 40 });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const trimmed = trimDarkOuterMatte(cropped, { lumThreshold: 26, darkRowRatio: 0.92 });
  const palette = paletteForSpec(spec);

  // Snap interior into 142x54 (inside the crisp 1px #0b0d1a outer border), then wrap into exact 144x56
  const innerSnapped = chromaSalientSnap(trimmed, PLAQUE_W - 2, PLAQUE_H - 2, palette, {
    ...spec.snap,
    alphaThreshold: 128,
    alphaCoverage: 0.01,
    zeroOrphans: false,
  });

  const fullData = new Uint8Array(PLAQUE_W * PLAQUE_H * 4);
  for (let y = 0; y < PLAQUE_H - 2; y++) {
    const srcOff = y * (PLAQUE_W - 2) * 4;
    const dstOff = ((y + 1) * PLAQUE_W + 1) * 4;
    fullData.set(innerSnapped.data.subarray(srcOff, srcOff + (PLAQUE_W - 2) * 4), dstOff);
  }

  return stampCabinetOuterBorder({ width: PLAQUE_W, height: PLAQUE_H, data: fullData });
}

/** Deterministic final build pass from a committed 1x 144x56 source PNG. */
function buildFinalFromSource(srcImg, spec) {
  if (srcImg.width !== PLAQUE_W || srcImg.height !== PLAQUE_H) {
    throw new Error(`${spec.weaponId}: expected ${PLAQUE_W}x${PLAQUE_H} source, got ${srcImg.width}x${srcImg.height}`);
  }
  const palette = paletteForSpec(spec);
  const quantised = quantiseToPalette(srcImg, palette, { lWeight: 1.1 });
  return stampCabinetOuterBorder(quantised);
}

/** Write a 2x contact sheet stacking all 5 final plaques with dark cabinet backing for visual QA. */
function writeContactSheet(finalImages) {
  const scale = 2;
  const pad = 12;
  const pw = PLAQUE_W * scale;
  const ph = PLAQUE_H * scale;
  const W = pw + pad * 2;
  const H = finalImages.length * ph + (finalImages.length + 1) * pad;
  const out = new Uint8Array(W * H * 4);
  const bg = hexToRgb('#11151e');
  for (let i = 0; i < W * H; i++) {
    out[i * 4] = bg[0];
    out[i * 4 + 1] = bg[1];
    out[i * 4 + 2] = bg[2];
    out[i * 4 + 3] = 255;
  }
  finalImages.forEach((im, idx) => {
    const up = scaleNearest(im, scale);
    const y0 = pad + idx * (ph + pad);
    for (let y = 0; y < ph; y++) {
      const srcOff = y * pw * 4;
      const dstOff = ((y0 + y) * W + pad) * 4;
      out.set(up.data.subarray(srcOff, srcOff + pw * 4), dstOff);
    }
  });
  mkdirSync(dirname(CONTACT_PATH), { recursive: true });
  writePng(CONTACT_PATH, { width: W, height: H, data: out });
}

function main() {
  const args = new Set(process.argv.slice(2));
  const fromRaw = args.has('--from-raw');
  const checkMode = args.has('--check');
  const makeContact = args.has('--contact') || fromRaw;

  if (fromRaw && checkMode) {
    throw new Error('Cannot combine --from-raw and --check');
  }

  mkdirSync(SRC_DIR, { recursive: true });

  const manifestEntries = [];
  const finalImages = [];
  const mismatches = [];

  for (const spec of PLAQUE_SPECS) {
    const fileName = `wing-plaque-${spec.weaponId}.png`;
    const srcPath = join(SRC_DIR, fileName);
    const outPath = join(UI_DIR, fileName);

    let srcImg;
    if (fromRaw) {
      srcImg = cleanFromRaw(spec);
      const srcAudit = auditAsset(srcImg);
      if (srcAudit.forbiddenMagenta !== 0 || srcAudit.semiAlphaPixels !== 0) {
        throw new Error(`Raw clean audit failed for ${spec.weaponId}: ${JSON.stringify(srcAudit)}`);
      }
      writePng(srcPath, srcImg);
    } else {
      if (!existsSync(srcPath)) {
        throw new Error(`Missing committed 1x source: ${srcPath}`);
      }
      srcImg = readPng(srcPath);
    }

    const srcBuf = encodePng(srcImg);
    const finalImg = buildFinalFromSource(srcImg, spec);
    const audit = auditAsset(finalImg);

    if (audit.width !== PLAQUE_W || audit.height !== PLAQUE_H) {
      throw new Error(`${fileName}: wrong dimensions ${audit.width}x${audit.height}`);
    }
    if (audit.forbiddenMagenta !== 0) {
      throw new Error(`${fileName}: found ${audit.forbiddenMagenta} forbidden magenta pixels`);
    }
    if (audit.semiAlphaPixels !== 0) {
      throw new Error(`${fileName}: found ${audit.semiAlphaPixels} semi-transparent pixels`);
    }
    if (audit.opaquePixels !== PLAQUE_W * PLAQUE_H) {
      throw new Error(`${fileName}: expected full opaque ${PLAQUE_W * PLAQUE_H} px, got ${audit.opaquePixels}`);
    }

    const outBuf = encodePng(finalImg);
    finalImages.push(finalImg);

    if (checkMode) {
      if (!existsSync(outPath)) {
        mismatches.push(`Missing output: ${outPath}`);
      } else {
        const diskBuf = readFileSync(outPath);
        if (!diskBuf.equals(outBuf)) {
          mismatches.push(`Output differs from deterministic build: ${outPath}`);
        }
      }
    } else {
      writeFileSync(outPath, outBuf);
    }

    manifestEntries.push({
      weaponId: spec.weaponId,
      callsign: spec.callsign,
      source: `assets/ui/sources/${fileName}`,
      output: `assets/ui/${fileName}`,
      width: audit.width,
      height: audit.height,
      uniqueColors: audit.uniqueColors,
      forbiddenMagenta: audit.forbiddenMagenta,
      semiAlphaPixels: audit.semiAlphaPixels,
      opaquePixels: audit.opaquePixels,
      sourceSha256: sha256Buf(srcBuf),
      outputSha256: sha256Buf(outBuf),
    });
  }

  const manifest = {
    version: 1,
    dimensions: { width: PLAQUE_W, height: PLAQUE_H },
    paletteSource: 'assets/palettes/units.json',
    plaques: manifestEntries,
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;

  if (checkMode) {
    if (!existsSync(MANIFEST_PATH)) {
      mismatches.push(`Missing manifest: ${MANIFEST_PATH}`);
    } else {
      const diskManifest = readFileSync(MANIFEST_PATH, 'utf8');
      if (diskManifest !== manifestText) {
        mismatches.push(`Manifest differs from deterministic build: ${MANIFEST_PATH}`);
      }
    }
    if (mismatches.length > 0) {
      for (const m of mismatches) console.error(`ERROR: ${m}`);
      process.exit(1);
    }
    console.log(`wing-plaques --check OK (${manifestEntries.length} plaques verified, 0 magenta, 0 semi-alpha)`);
  } else {
    writeFileSync(MANIFEST_PATH, manifestText, 'utf8');
    if (makeContact) {
      writeContactSheet(finalImages);
      console.log(`Wrote 2x contact sheet: ${CONTACT_PATH}`);
    }
    for (const e of manifestEntries) {
      console.log(
        `Built ${e.output} (${e.width}x${e.height}, ${e.uniqueColors} cols, magenta=${e.forbiddenMagenta}, semiAlpha=${e.semiAlphaPixels}, sha256=${e.outputSha256.slice(0, 12)})`,
      );
    }
  }
}

main();
