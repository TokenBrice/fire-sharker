#!/usr/bin/env node
// Rail-side fortifications and industrial yards (Core Sector 9 — Iron Bastion, NB3 + PixelLab W2C).
// Keep footprints <= 48 px wide so every footing sits cleanly inside a single inter-track plaza.
//
// Usage:
//   node tools/spritegen/buildCoreS9Landmarks.ts --from-raw   # snap raw NB3 plates -> nb3_sources/ + pack sheet
//   node tools/spritegen/buildCoreS9Landmarks.ts              # 100% offline deterministic rebuild
//   node tools/spritegen/buildCoreS9Landmarks.ts --check      # verify byte-identical offline rebuild & art-bible gates

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest } from '../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, isForbiddenMagenta, rgbToHex, rgbToHsv, rgbToOklab } from '../artgen/clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_RGB, recastSilhouetteShadow } from '../artgen/landmarkShadow.mjs';
import {
  auditAsset,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../artgen/nb3.mjs';

const DIR = fileURLToPath(new URL('../../assets/sprites/core_s9-landmarks/', import.meta.url));
const NB3_SRC_DIR = join(DIR, 'nb3_sources');
const PL_SRC_DIR = join(DIR, 'pl_sources');
const RAW_UNITS_DIR = join(NB3_RAW_ROOT, 'core-s9/units');
const RAW_BOSS_DIR = join(NB3_RAW_ROOT, 'core-s9/boss');
const QA_DIR = join(NB3_RAW_ROOT, 'core-s9/qa');

const OUTLINE = '#0b0d1a';

// Muted <=15-color fortress landmark palettes (ZERO hazard yellow, ZERO forbidden bullet band!)
const PAL_LM_SEARCHLIGHT = [
  '#0b0d1a',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal
  '#2a1210', '#57231a', '#8a3a22', '#b8602c',            // muted copper/rust trim
  '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',            // parabolic reflector glass
];

const PAL_LM_LASER_PYLON = [
  '#0b0d1a',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal
  '#2a1210', '#57231a', '#8a3a22', '#b8602c', '#e09048', // copper insulator fins (non-yellow!)
  '#0f242c', '#1c4752', '#4ca0a4', '#8ed4cc',            // gunship_teal laser crystal
];

const PAL_LM_CASEMATE = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel_iron
  '#252c39', '#414a5a', '#677284', '#a2adbb',            // crane_gunmetal
  '#2a1210', '#57231a', '#8a3a22', '#b8602c',            // rust reinforcement ribs
  '#4ca0a4',                                             // subtle teal sensor eye
];

interface Img {
  width: number;
  height: number;
  data: Uint8Array;
}

function eliminateOrphansSeq(img: Img, maxPasses = 24): Img {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const keyAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 255) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = keyAt(x, y);
      if (c < 0) continue;
      let same = 0;
      const counts = new Map<number, number>();
      for (const [dx, dy] of DIRS4) {
        const nc = keyAt(x + dx, y + dy);
        if (nc < 0) continue;
        if (nc === c) same++;
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
      if (same === 0 && counts.size > 0) {
        let bestCol = c, bestN = -1;
        for (const [k, n] of counts) {
          if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
        }
        const o = (y * w + x) * 4;
        data[o] = (bestCol >> 16) & 255;
        data[o + 1] = (bestCol >> 8) & 255;
        data[o + 2] = bestCol & 255;
        data[o + 3] = 255;
        changed++;
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function snapNb3LandmarkBody(rawImg: Img, targetW: number, targetH: number, palHexes: readonly string[], accentHexes: readonly string[]): Img {
  const keyed = floodKeyBackground(rawImg, { tol: 34, seedRgb: [255, 255, 255] });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const sw = cropped.width, sh = cropped.height;
  const sdata = cropped.data;
  const entries = buildPaletteEntries(palHexes as string[]);
  const outIdx = entries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set(accentHexes.map((c) => c.toLowerCase()));

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(entries.length);
  const cache = new Map<number, number>();
  const lookup = (r: number, g: number, b: number) => {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(k);
    if (idx === undefined) {
      // Desaturate any yellow raw stripes into warm copper/gunmetal BEFORE matching so zero hazard yellow leaks!
      const { h, s, v } = rgbToHsv(r, g, b);
      let rr = r, gg = g, bb = b;
      if (h >= 34 && h <= 68 && s > 0.42 && v > 0.45) {
        rr = Math.round(r * 0.62);
        gg = Math.round(g * 0.44);
        bb = Math.round(b * 0.36);
      }
      const lab = rgbToOklab(rr, gg, bb);
      let best = 0, bestD = Infinity;
      for (let i = 0; i < entries.length; i++) {
        const p = entries[i]!.lab;
        const d = (lab[0] - p[0]) ** 2 * 1.15 + (lab[1] - p[1]) ** 2 * 1.45 + (lab[2] - p[2]) ** 2 * 1.45;
        if (d < bestD) { bestD = d; best = i; }
      }
      cache.set(k, best);
      idx = best;
    }
    return idx;
  };

  for (let ty = 0; ty < targetH; ty++) {
    const y0 = Math.floor((ty * sh) / targetH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / targetH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 6));
    for (let tx = 0; tx < targetW; tx++) {
      const x0 = Math.floor((tx * sw) / targetW);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * sw) / targetW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 6));
      votes.fill(0);
      let op = 0, tot = 0;
      for (let sy = y0; sy < y1; sy += stepY) for (let sx = x0; sx < x1; sx += stepX) {
        tot++;
        const o = (sy * sw + sx) * 4;
        if (sdata[o + 3]! < 128) continue;
        const r = sdata[o]!, g = sdata[o + 1]!, b = sdata[o + 2]!;
        if (r > 236 && g > 236 && b > 236) continue;
        op++;
        const pi = lookup(r, g, b);
        const hx = entries[pi]!.hex;
        votes[pi] = votes[pi]! + (pi === outIdx ? 0.6 : accentSet.has(hx) ? 1.35 : 1.0);
      }
      if (op === 0 || op / Math.max(1, tot) < 0.36) continue;
      let bestI = 0, bestV = -1;
      for (let k = 0; k < entries.length; k++) if (votes[k]! > bestV) { bestV = votes[k]!; bestI = k; }
      const di = (ty * targetW + tx) * 4;
      out[di] = entries[bestI]!.rgb[0]!;
      out[di + 1] = entries[bestI]!.rgb[1]!;
      out[di + 2] = entries[bestI]!.rgb[2]!;
      out[di + 3] = 255;
    }
  }

  // Selective directional outline (#0b0d1a SE, crisp lit NW rim) + 0-orphan cleanup
  const isOp = (x: number, y: number) => x >= 0 && y >= 0 && x < targetW && y < targetH && out[(y * targetW + x) * 4 + 3] === 255;
  const outRgb = hexToRgb(OUTLINE);
  const nwRim = hexToRgb('#a2adbb');
  for (let y = 0; y < targetH; y++) for (let x = 0; x < targetW; x++) {
    if (!isOp(x, y)) continue;
    const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
    const shd = !isOp(x + 1, y) || !isOp(x, y + 1);
    const o = (y * targetW + x) * 4;
    if (shd && !lit) { out[o] = outRgb[0]!; out[o + 1] = outRgb[1]!; out[o + 2] = outRgb[2]!; }
    else if (lit && !shd && rgbToHsv(out[o]!, out[o + 1]!, out[o + 2]!).v < 0.34) {
      out[o] = nwRim[0]!; out[o + 1] = nwRim[1]!; out[o + 2] = nwRim[2]!;
    }
  }

  let res: Img = eliminateAllOrphans({ width: targetW, height: targetH, data: out }, { maxPasses: 12 });
  res = eliminateOrphansSeq(res, 24);
  return res;
}

function generateNb3LandmarkSources(): void {
  mkdirSync(NB3_SRC_DIR, { recursive: true });
  const slRaw = decodeImageAny(join(RAW_UNITS_DIR, 'u_searchlight_tower.jpg')) as Img;
  const pyRaw = decodeImageAny(join(RAW_UNITS_DIR, 'u_conduit_relay.jpg')) as Img;
  const csRaw = decodeImageAny(join(RAW_BOSS_DIR, 'boss_reactor_vault.jpg')) as Img;

  const sl = snapNb3LandmarkBody(slRaw, 34, 38, PAL_LM_SEARCHLIGHT, ['#d8f4ff', '#58a8d8', '#b8602c']);
  const py = snapNb3LandmarkBody(pyRaw, 32, 38, PAL_LM_LASER_PYLON, ['#8ed4cc', '#4ca0a4', '#e09048', '#b8602c']);
  const cs = snapNb3LandmarkBody(csRaw, 36, 36, PAL_LM_CASEMATE, ['#b4bfce', '#b8602c', '#4ca0a4']);

  writeFileSync(join(NB3_SRC_DIR, 'nb3_searchlight_tower.png'), encodePng(sl));
  writeFileSync(join(NB3_SRC_DIR, 'nb3_laser_gate_pylon.png'), encodePng(py));
  writeFileSync(join(NB3_SRC_DIR, 'nb3_armored_casemate.png'), encodePng(cs));
  console.log(`[from-raw] wrote 3 NB3 landmark bodies to ${NB3_SRC_DIR}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Track L Rail-Yard Fortifications
// ─────────────────────────────────────────────────────────────────────────────

// PixelLab v2 (Wave 2 lane W2C) rail-yard set-pieces: committed cleaned 1x bodies in `pl_sources/pl_<type>.png`
// (tools/artgen/pixellab_w2c_s7_s10_landmarks.mjs). They replace the 7 procedural Track L structures (same ids).
type LandmarkSpec =
  | { kind: 'pl'; type: string; shadow: number }
  | { kind: 'nb3'; type: string; shadow: number; srcFile: string };

const LANDMARKS: LandmarkSpec[] = [
  { kind: 'pl', type: 'signal_gantry', shadow: 6 },
  { kind: 'pl', type: 'armored_vent', shadow: 6 },
  { kind: 'pl', type: 'switch_house', shadow: 7 },
  { kind: 'pl', type: 'blast_pylon', shadow: 8 },
  { kind: 'pl', type: 'conduit_arch', shadow: 6 },
  { kind: 'pl', type: 'crane_hoist', shadow: 7 },
  { kind: 'pl', type: 'radar_array', shadow: 7 },
  { kind: 'nb3', type: 'searchlight_tower', shadow: 8, srcFile: 'nb3_searchlight_tower.png' },
  { kind: 'nb3', type: 'laser_gate_pylon', shadow: 9, srcFile: 'nb3_laser_gate_pylon.png' },
  { kind: 'nb3', type: 'armored_casemate', shadow: 8, srcFile: 'nb3_armored_casemate.png' },
];

function buildInMemory() {
  const images = LANDMARKS.map((spec) => {
    const p = spec.kind === 'pl' ? join(PL_SRC_DIR, `pl_${spec.type}.png`) : join(NB3_SRC_DIR, spec.srcFile);
    if (!existsSync(p)) throw new Error(`Missing committed landmark source: ${p}`);
    const bodyImg = readPng(p) as Img;

    const img = recastSilhouetteShadow(bodyImg, spec.shadow) as Img;
    const colors = new Set<number>();
    for (let p = 0; p < img.data.length; p += 4) {
      const a = img.data[p + 3]!;
      if (a === 0) continue;
      const r = img.data[p]!, g = img.data[p + 1]!, b = img.data[p + 2]!;
      if (a < 255) {
        if (a !== LANDMARK_SHADOW_ALPHA || r !== LANDMARK_SHADOW_RGB[0] || g !== LANDMARK_SHADOW_RGB[1] || b !== LANDMARK_SHADOW_RGB[2]) {
          throw new Error(`${spec.type}: invalid semi-alpha pixel rgba(${r},${g},${b},${a})`);
        }
        continue;
      }
      if (isForbiddenMagenta(r, g, b)) throw new Error(`${spec.type}: forbidden magenta`);
      const { h, s, v } = rgbToHsv(r, g, b);
      if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) {
        throw new Error(`${spec.type}: forbidden hazard yellow rgb(${r},${g},${b})`);
      }
      colors.add((r << 16) | (g << 8) | b);
    }
    if (colors.size > 15 || !colors.size) throw new Error(`${spec.type} has ${colors.size} colours (must be 1..15)`);
    if (img.width > 48) throw new Error(`${spec.type} width ${img.width} > 48 px inter-track plaza cap`);
    return { ...img, type: spec.type, colors: colors.size };
  });

  const width = images.reduce((w, i) => w + i.width + 2, 2);
  const height = Math.max(...images.map(i => i.height)) + 4;
  const sheet: Img = { width, height, data: new Uint8Array(width * height * 4) };
  let cursor = 2;
  const sprites = images.map(({ width: w, height: h, data, type, colors }) => {
    const x = cursor;
    cursor += w + 2;
    for (let j = 0; j < h; j++) {
      sheet.data.set(data.subarray(j * w * 4, (j + 1) * w * 4), ((2 + j) * width + x) * 4);
    }
    return {
      id: `v8p_lm_cs9_${type}`, x, y: 2, w, h, anchorX: 0, anchorY: 0,
      layer: 'L0_Terrain', pixelScale: 1, silhouette: false, colors,
      tags: ['landmark', 'decorative', 'core_s9', type],
    };
  });
  const png = encodePng(sheet);
  const sha = createHash('sha256').update(png).digest('hex');
  const manifestObj = {
    version: 1,
    generator: 'tools/spritegen/buildCoreS9Landmarks.ts v4 (NB3 + PixelLab W2C)',
    image: 'landmarks.png',
    imageSha256: sha,
    sprites,
  };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifestObj, null, 1)}\n`);
  return { sheet, png, manifestBytes, manifestObj };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--from-raw')) {
    generateNb3LandmarkSources();
  }
  const { sheet, png, manifestBytes, manifestObj } = buildInMemory();
  const imgPath = join(DIR, manifestObj.image);
  const manPath = join(DIR, 'manifest.json');

  if (args.includes('--check')) {
    const samePng = existsSync(imgPath) && Buffer.compare(readFileSync(imgPath), png) === 0;
    const sameMan = existsSync(manPath) && Buffer.compare(readFileSync(manPath), manifestBytes) === 0;
    console.log(`${samePng ? 'identical' : 'DIFFERS  '} assets/sprites/core_s9-landmarks/landmarks.png`);
    console.log(`${sameMan ? 'identical' : 'DIFFERS  '} assets/sprites/core_s9-landmarks/manifest.json`);
    process.exit(samePng && sameMan ? 0 : 1);
  }

  mkdirSync(DIR, { recursive: true });
  writeFileSync(imgPath, png);
  writeFileSync(manPath, manifestBytes);
  mkdirSync(QA_DIR, { recursive: true });
  writeFileSync(join(QA_DIR, 'core_s9_landmarks_4x.png'), encodePng(scaleNearest(sheet, 4)));
  console.log(`core_s9 ${manifestObj.sprites.length} landmarks ${sheet.width}x${sheet.height} sha256=${manifestObj.imageSha256}`);
  for (const s of manifestObj.sprites) console.log(`  ${s.id}: ${s.w}x${s.h} (${s.colors} colours)`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
