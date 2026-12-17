#!/usr/bin/env node
// Core Sector 8 (Tempest Trench) landmarks: 8 PixelLab v2 storm-battered offshore rigs, signal masts and
// platforms (<= 48 px wide to fit inside the 54 px breakwater deck), AND 3 Nano Banana 3
// listing/sinking destroyer hulks (`sinking_hulk_0..2`) with unified `#0b0d1a @ 150` SE cast shadows.
//
// Usage:
//   node tools/spritegen/buildCoreS8Landmarks.ts --ingest  # process NB3 raw hulks -> committed 1x sources + sheet
//   node tools/spritegen/buildCoreS8Landmarks.ts           # deterministic offline rebuild from committed sources
//   node tools/spritegen/buildCoreS8Landmarks.ts --check   # verify committed landmarks.png + manifest.json

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  rgbToHex,
  rgbToHsv,
  rgbToOklab,
} from '../artgen/clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_RGB,
  recastSilhouetteShadow,
} from '../artgen/landmarkShadow.mjs';
import {
  NB3_RAW_ROOT,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
} from '../artgen/nb3.mjs';

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

const OUT_DIR = fileURLToPath(new URL('../../assets/sprites/core_s8-landmarks/', import.meta.url));
const SRC_DIR = join(OUT_DIR, 'sources');
const RAW_DIR = join(NB3_RAW_ROOT, 'core-s8/landmarks');
const QA_DIR = join(NB3_RAW_ROOT, 'core-s8/qa');

const OUTLINE = '#0b0d1a';
const OUTLINE_RGB = hexToRgb(OUTLINE) as [number, number, number];

// Strict <= 15-color weathered naval wreck palette (units.json ramps, zero forbidden bullet band, zero hazard yellow!)
const HULK_PALETTE = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull steel
  '#22262e', '#3c424e', '#5a6270',                       // dark_metal superstructure & breaches
  '#2e0c0e', '#6e1a1a', '#ac2e26',                       // ship_boot_red waterline keel
  '#57231a', '#8a3a22',                                  // weathered storm rust
  '#909ca8',                                             // weathered upper deck trim
];
const HULK_ENTRIES = buildPaletteEntries(HULK_PALETTE);

const NB3_HULK_SPECS = [
  { type: 'sinking_hulk_0', raw: 'sinking_hulk_0', w: 42, h: 56, shadow: 6 },
  { type: 'sinking_hulk_1', raw: 'sinking_hulk_1', w: 40, h: 52, shadow: 6 },
  { type: 'sinking_hulk_2', raw: 'sinking_hulk_2', w: 38, h: 54, shadow: 6 },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Storm-Battered Offshore Rig Landmarks — PixelLab v2 (Wave 2 lane W2C) committed cleaned 1x bodies in
// `pl_sources/pl_<type>.png` (tools/artgen/pixellab_w2c_s7_s10_landmarks.mjs). Final width incl. shadow <= 48 px
// so every footing fits the 54 px breakwater deck (S8_RIG_MIN_X..S8_RIG_MAX_X).
// ─────────────────────────────────────────────────────────────────────────────

const PL_DIR = join(OUT_DIR, 'pl_sources');
const RIG_MAX_W = 48;
const RIG_LANDMARKS: readonly { type: string; shadow: number }[] = [
  { type: 'oil_derrick', shadow: 8 },
  { type: 'radar_mast', shadow: 7 },
  { type: 'breakwater_crane', shadow: 6 },
  { type: 'storm_lighthouse', shadow: 9 },
  { type: 'helipad_deck', shadow: 4 },
  { type: 'mooring_buoy', shadow: 4 },
  { type: 'sonar_dome', shadow: 6 },
  { type: 'storm_silo', shadow: 7 },
];

// ─────────────────────────────────────────────────────────────────────────────
// NB3 Sinking Hulk Processing (1x palette-locked body + #0b0d1a @ 150 shadow)
// ─────────────────────────────────────────────────────────────────────────────

function nearestHulkEntry(r: number, g: number, b: number) {
  const lab = rgbToOklab(r, g, b);
  let best = HULK_ENTRIES[0]!;
  let bestD = Infinity;
  for (const e of HULK_ENTRIES) {
    const dL = (lab[0] - e.lab[0]) * 1.12;
    const dA = (lab[1] - e.lab[1]) * 1.45;
    const dB = (lab[2] - e.lab[2]) * 1.45;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function forceZeroOrphans(img: RgbaImg): RgbaImg {
  const cur = eliminateAllOrphans(img, { maxPasses: 8 }) as RgbaImg;
  const { width: w, height: h } = cur;
  const data = cur.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const keyAt = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 128) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < 24; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = keyAt(x, y);
      if (c < 0) continue;
      let same = 0;
      const counts = new Map<number, number>();
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nc = keyAt(nx, ny);
        if (nc < 0) continue;
        if (nc === c) same++;
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
      if (same === 0) {
        const o = (y * w + x) * 4;
        if (counts.size === 0) {
          data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
        } else {
          let bestCol = c, bestN = -1;
          for (const [k, n] of counts) if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
          data[o] = (bestCol >> 16) & 255; data[o + 1] = (bestCol >> 8) & 255; data[o + 2] = bestCol & 255; data[o + 3] = 255;
        }
        changed++;
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function snapHulkRaw(rawImg: RgbaImg, targetW: number, targetH: number): RgbaImg {
  const keyed = floodKeyBackground(rawImg, { tol: 38 }) as RgbaImg;
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 }) as RgbaImg;
  const innerW = targetW - 2, innerH = targetH - 2;
  const scale = Math.min(innerW / cropped.width, innerH / cropped.height);
  const fitW = Math.max(8, Math.min(innerW, Math.round(cropped.width * scale)));
  const fitH = Math.max(8, Math.min(innerH, Math.round(cropped.height * scale)));
  const ox = Math.floor((targetW - fitW) / 2);
  const oy = Math.floor((targetH - fitH) / 2);

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(HULK_ENTRIES.length);
  const outlineIdx = HULK_ENTRIES.findIndex((e) => e.hex === OUTLINE);
  const redAccents = new Set(['#6e1a1a', '#ac2e26', '#8a3a22']);

  for (let fy = 0; fy < fitH; fy++) {
    const sy0 = Math.floor((fy * cropped.height) / fitH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((fy + 1) * cropped.height) / fitH));
    const stepY = Math.max(1, Math.floor((sy1 - sy0) / 6));
    for (let fx = 0; fx < fitW; fx++) {
      const sx0 = Math.floor((fx * cropped.width) / fitW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((fx + 1) * cropped.width) / fitW));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 6));
      votes.fill(0);
      let opaque = 0, total = 0;
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          total++;
          const o = (sy * cropped.width + sx) * 4;
          if (cropped.data[o + 3]! < 128) continue;
          const r = cropped.data[o]!, g = cropped.data[o + 1]!, b = cropped.data[o + 2]!;
          if (r > 236 && g > 236 && b > 236) continue;
          opaque++;
          const e = nearestHulkEntry(r, g, b);
          const idx = HULK_ENTRIES.indexOf(e);
          votes[idx] += idx === outlineIdx ? 0.56 : redAccents.has(e.hex) ? 1.45 : 1.0;
        }
      }
      if (opaque === 0 || opaque / Math.max(1, total) < 0.34) continue;
      let bestI = 0, bestV = -1;
      for (let k = 0; k < HULK_ENTRIES.length; k++) if (votes[k]! > bestV) { bestV = votes[k]!; bestI = k; }
      const di = ((oy + fy) * targetW + (ox + fx)) * 4;
      out[di] = HULK_ENTRIES[bestI]!.rgb[0];
      out[di + 1] = HULK_ENTRIES[bestI]!.rgb[1];
      out[di + 2] = HULK_ENTRIES[bestI]!.rgb[2];
      out[di + 3] = 255;
    }
  }

  // Selective SE #0b0d1a outline
  const snap = out.slice();
  const isOp = (x: number, y: number) => x >= 0 && y >= 0 && x < targetW && y < targetH && snap[(y * targetW + x) * 4 + 3]! >= 128;
  for (let y = 0; y < targetH; y++) for (let x = 0; x < targetW; x++) {
    if (!isOp(x, y)) continue;
    const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
    const shad = !isOp(x + 1, y) || !isOp(x, y + 1);
    if (shad && !lit) {
      const o = (y * targetW + x) * 4;
      out[o] = OUTLINE_RGB[0]; out[o + 1] = OUTLINE_RGB[1]; out[o + 2] = OUTLINE_RGB[2];
    }
  }
  return forceZeroOrphans({ width: targetW, height: targetH, data: out });
}

function ingestNb3Hulks(): void {
  mkdirSync(SRC_DIR, { recursive: true });
  for (const spec of NB3_HULK_SPECS) {
    let rawPath = '';
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
      const p = join(RAW_DIR, `${spec.raw}${ext}`);
      if (existsSync(p)) { rawPath = p; break; }
    }
    if (!rawPath) throw new Error(`Missing raw NB3 sinking hulk ${spec.raw} in ${RAW_DIR}`);
    const raw = decodeImageAny(rawPath) as RgbaImg;
    const snapped = snapHulkRaw(raw, spec.w, spec.h);
    writePng(join(SRC_DIR, `nb3_${spec.type}.png`), snapped);
  }
  console.log(`[ingest] wrote ${NB3_HULK_SPECS.length} committed 1x NB3 sinking hulks to ${SRC_DIR}`);
}

function auditLandmark(type: string, img: RgbaImg): number {
  const colors = new Set<string>();
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    const a = img.data[o + 3]!;
    if (a === 0) continue;
    const r = img.data[o]!, g = img.data[o + 1]!, b = img.data[o + 2]!;
    if (a < 255) {
      if (a !== LANDMARK_SHADOW_ALPHA || r !== LANDMARK_SHADOW_RGB[0] || g !== LANDMARK_SHADOW_RGB[1] || b !== LANDMARK_SHADOW_RGB[2]) {
        throw new Error(`${type}: illegal semi-alpha pixel rgba(${r},${g},${b},${a})`);
      }
      continue;
    }
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${type}: forbidden magenta`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${type}: hazard yellow ${rgbToHex(r, g, b)}`);
    colors.add(rgbToHex(r, g, b));
  }
  if (colors.size === 0 || colors.size > 15) {
    throw new Error(`${type}: opaque colors=${colors.size} (must be 1..15)`);
  }
  return colors.size;
}

function buildS8Landmarks({ checkOnly = false } = {}): void {
  const images: (RgbaImg & { type: string; colors: number; extraTags?: string[] })[] = [];

  // 1. 8 storm-battered offshore rig landmarks (PixelLab v2, <= 48 px wide for 54 px breakwater deck)
  for (const { type, shadow } of RIG_LANDMARKS) {
    const srcPath = join(PL_DIR, `pl_${type}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing committed PixelLab landmark source ${srcPath}`);
    const img = recastSilhouetteShadow(readPng(srcPath) as RgbaImg, shadow) as RgbaImg;
    if (img.width > RIG_MAX_W) throw new Error(`${type}: width ${img.width} > ${RIG_MAX_W} px breakwater deck cap`);
    const colors = auditLandmark(type, img);
    images.push({ ...img, type, colors });
  }

  // 2. 3 NB3 listing/sinking destroyer hulks with unified #0b0d1a @ 150 SE shadow
  for (const spec of NB3_HULK_SPECS) {
    const srcPath = join(SRC_DIR, `nb3_${spec.type}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing committed NB3 landmark source ${srcPath}. Run --ingest first.`);
    const body = readPng(srcPath) as RgbaImg;
    const img = recastSilhouetteShadow(body, spec.shadow) as RgbaImg;
    const colors = auditLandmark(spec.type, img);
    images.push({ ...img, type: spec.type, colors, extraTags: ['nb3', 'wreck_hulk'] });
  }

  const width = images.reduce((w, i) => w + i.width + 2, 2);
  const height = Math.max(...images.map((i) => i.height)) + 4;
  const sheet: RgbaImg = { width, height, data: new Uint8Array(width * height * 4) };
  let cursor = 2;
  const sprites = images.map(({ width: w, height: h, data, type, colors, extraTags }) => {
    const x = cursor;
    cursor += w + 2;
    for (let j = 0; j < h; j++) {
      sheet.data.set(data.subarray(j * w * 4, (j + 1) * w * 4), ((2 + j) * width + x) * 4);
    }
    return {
      id: `v8p_lm_cs8_${type}`,
      x,
      y: 2,
      w,
      h,
      anchorX: 0,
      anchorY: 0,
      layer: 'L0_Terrain',
      pixelScale: 1,
      silhouette: false,
      colors,
      tags: ['landmark', 'decorative', 'core_s8', type, ...(extraTags ?? [])],
    };
  });

  const png = encodePng(sheet);
  const sha = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/spritegen/buildCoreS8Landmarks.ts v4 (NB3 + PixelLab W2C)',
    image: 'landmarks.png',
    imageSha256: sha,
    sprites,
  };
  const manifestJson = JSON.stringify(manifest, null, 1) + '\n';

  if (checkOnly) {
    if (Buffer.compare(readFileSync(join(OUT_DIR, 'landmarks.png')), Buffer.from(png)) !== 0) {
      throw new Error(`core_s8-landmarks/landmarks.png drifted (expected sha ${sha})`);
    }
    if (readFileSync(join(OUT_DIR, 'manifest.json'), 'utf8') !== manifestJson) {
      throw new Error('core_s8-landmarks/manifest.json drifted');
    }
    console.log(`[check] core_s8-landmarks IDENTICAL (${sprites.length} landmarks, ${width}x${height}, sha256=${sha})`);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'landmarks.png'), png);
  writeFileSync(join(OUT_DIR, 'manifest.json'), manifestJson);
  mkdirSync(QA_DIR, { recursive: true });
  writePng(join(QA_DIR, 'core_s8-landmarks-3x.png'), scaleNearest(sheet, 3));

  console.log(`core_s8 ${sprites.length} landmarks ${width}x${height} sha256=${sha}`);
  for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h} (${s.colors} colours)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--ingest')) {
    ingestNb3Hulks();
    buildS8Landmarks({ checkOnly: false });
  } else if (args.has('--check')) {
    buildS8Landmarks({ checkOnly: true });
  } else {
    buildS8Landmarks({ checkOnly: false });
  }
}
